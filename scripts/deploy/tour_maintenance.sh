# Sourced only in the tour job after checking its route and the scheduled handoff.
set -euo pipefail
[[ "$GITHUB_JOB" == tour-maintenance ]] || exit 65
case "$tour_event" in
  schedule|workflow_dispatch) ;;
  *) exit 65 ;;
esac
# Tour-only transfers cannot delay or retry the scheduled calculation.
transfer_failed() {
  if (( price_status != 0 )); then exit "$price_status"; fi
  exit "$1"
}
ssh "${opts[@]}" "$remote" 'mkdir -p "$HOME/www/anytoour.ru/app/integrations"' || transfer_failed $?
scp "${opts[@]}" app/integrations/anex-search-mapping-registry.php "$remote:~/www/anytoour.ru/app/integrations/" || transfer_failed $?
backfill_files=()
if [[ "$tour_event" == workflow_dispatch ]]; then
  backfill_files=(v2/data/scheduled-collector-v1.php v2/data/matrix-collector-v1.php)
fi
scp "${opts[@]}" \
  local-tv-source/v2/data/tourvisor-client-v1.php \
  local-tv-source/v2/data/hotel-details-v1.php \
  local-tv-source/v2/data/local-tv-catalog-v1.php \
  v2/data/migrate-hotel-media-v1.php \
  v2/data/migrate-collection-attempts-v1.php \
  v2/data/migrate-matrix-collection-v1.php \
  v2/data/top-hotels-v1.php \
  v2/data/top500-anex-priority-v1.php \
  v2/data/published-hotels-monitor-v1.php \
  v2/data/sync-priority-hotels-v1.php \
  v2/data/top500-coverage-v1.php \
  v2/data/top500-daily-plan-v1.php \
  v2/data/top500-monthly-plan-v1.php \
  v2/data/seasonal-page-gap-plan-v1.php \
  v2/data/top500-daily-collector-v1.php \
  "${backfill_files[@]}" \
  v2/data/build-seo-offer-snapshots-v1.php \
  "$remote:$remote_dir/" || transfer_failed $?
if [[ "$tour_event" == schedule ]]; then
  migration=''
  calculation=''
fi
ssh "${opts[@]}" "$remote" "$check_install
  price_status=$price_status
  prepare_tour_history() {
    php -l \"\$root/sync-priority-hotels-v1.php\" >/dev/null || return \$?
    php -l \"\$root/top500-daily-plan-v1.php\" >/dev/null || return \$?
    php -l \"\$root/top500-monthly-plan-v1.php\" >/dev/null || return \$?
    php -l \"\$root/seasonal-page-gap-plan-v1.php\" >/dev/null || return \$?
    php -l \"\$root/top500-daily-collector-v1.php\" >/dev/null || return \$?
    php \"\$root/migrate-collection-attempts-v1.php\" || return \$?
    php \"\$root/migrate-matrix-collection-v1.php\"
  }
  if [ '$tour_event' = 'workflow_dispatch' ]; then
    prepare_tour_history
  fi
  $migration
  sync_priority_catalog() {
    reconcile_status=0
    php \"\$root/sync-priority-hotels-v1.php\" --limit=500 || reconcile_status=\$?
    if [ \"\$reconcile_status\" -ne 0 ]; then echo \"PRIORITY_HOTEL_SYNC_WARNING status=\$reconcile_status\"; fi
  }
  # Ordinary TOP500 is owned by the server timer. An explicit backfill still
  # runs the original bounded collectors and preserves failures after rollup.
  collector_status=0
  if [ '$tour_event' = 'workflow_dispatch' ]; then
    php \"\$root/migrate-hotel-media-v1.php\"
    sync_priority_catalog
    php \"\$root/top500-coverage-v1.php\"
    php \"\$root/top500-daily-collector-v1.php\" --preferred-departure-id=1 --months='$MATRIX_MONTHS_VALUE' --budget='$MONTHLY_BUDGET_VALUE' --max-seconds=1500 --only-month='$TARGET_MONTH_VALUE' --only-country='$TARGET_COUNTRY_VALUE' || {
      collector_status=\$?
      echo \"BACKFILL_FAILED stage=top500 status=\$collector_status\"
    }
    php \"\$root/scheduled-collector-v1.php\" --scheduled-search-budget='$BUDGET_VALUE' || {
      collector_status=\$?
      echo \"BACKFILL_FAILED stage=scheduled status=\$collector_status\"
    }
    php \"\$root/matrix-collector-v1.php\" --budget='$MATRIX_BUDGET_VALUE' --months='$MATRIX_MONTHS_VALUE' || {
      collector_status=\$?
      echo \"BACKFILL_FAILED stage=matrix status=\$collector_status\"
    }
    php \"\$root/top500-coverage-v1.php\"
  fi
  $calculation
  stop_after_price() {
    local stage=\"\$1\" status=\"\$2\"
    echo \"\${stage}_FAILED status=\$status price_status=\$price_status\" >&2 || :
    if [ \"\$price_status\" -ne 0 ]; then exit \"\$price_status\"; fi
    exit \"\$status\"
  }
  # The scheduled coverage report reads tour history after PRICE calculation.
  if [ '$tour_event' = 'schedule' ]; then
    prepare_tour_history || stop_after_price TOUR_HISTORY \$?
    php \"\$root/migrate-hotel-media-v1.php\" || stop_after_price HOTEL_MEDIA \$?
    sync_priority_catalog
    php \"\$root/top500-coverage-v1.php\" || stop_after_price TOP500_COVERAGE \$?
  fi
  php \"\$root/build-seo-offer-snapshots-v1.php\" --fresh-hours=72 --expires-hours=72 --offers-per-page=10 || stop_after_price SEO_SNAPSHOT \$?
  if [ \"\$price_status\" -ne 0 ]; then exit \"\$price_status\"; fi
  exit \"\$collector_status\"
"
