# Sourced only by the calculation worker or the explicit manual backfill.
[[ "$GITHUB_RUN_ID" =~ ^[1-9][0-9]*$ && "$GITHUB_RUN_ATTEMPT" == 1 ]] || exit 65
[[ "$GITHUB_JOB:$GITHUB_EVENT_NAME" == price-calculation:schedule ||
   "$GITHUB_JOB:$GITHUB_EVENT_NAME" == tour-maintenance:workflow_dispatch ]] || exit 65
# Shared helpers keep their identity when the delivered bytes already match.
source scripts/deploy/collect_anytour_shared_helpers.sh
deliver_shared_helpers \
  v2/data/db-v1.php \
  v2/data/price-segment-v1.php \
  v2/data/price-confidence-v1.php \
  v2/data/price-intelligence-v1.php \
  v2/data/hotel-monitor-prices-v1.php \
  v2/data/hotel-monitor-prices-read-v1.php
scp "${opts[@]}" \
  local-tv-source/v2/data/price-observer-v1.php \
  v2/data/migrate-price-daily-exact-v1.php \
  v2/data/rollup-price-daily-exact-v1.php \
  v2/data/rollup-price-daily-v1.php \
  "$remote:$remote_dir/"
migration="
  php \"\$root/migrate-price-daily-exact-v1.php\"
"
calculation="
  price_route=direct
  if [ -s \"\$HOME/.anytour-price-result/dispatch-rolling-price.sh\" ] || [ -s \"\$HOME/.anytour-price-result/active-release\" ]; then
    price_route=dispatch
  fi
  price_status=0
  exec 3>&1
  price_result=\$(bash -s -- \"\$root\" \"\$price_route\" '${GITHUB_RUN_ID}' '${GITHUB_RUN_ATTEMPT}' '$daily_sha' '$exact_sha' <<'PRICE_STAGE_END'
$price_stage
PRICE_STAGE_END
  ) || price_status=\$?
  exec 3>&-
  if [ \"\$price_result\" != \"v1:${GITHUB_RUN_ID}:${GITHUB_RUN_ATTEMPT}:\$price_route:$daily_sha:$exact_sha:\$price_status\" ]; then
    echo PRICE_CALCULATION_RESULT_REFUSED >&2
    if [ \"\$price_status\" -ne 0 ]; then exit \"\$price_status\"; fi
    exit 65
  fi
  # Diagnostic only. The publisher still requires its own original receipt and permit.
  printf 'PRICE_CALCULATION_RECORD %s\n' \"\$price_result\" || {
    echo \"PRICE_CALCULATION_RECORD_FAILED price_status=\$price_status\" >&2 || :
    if [ \"\$price_status\" -ne 0 ]; then exit \"\$price_status\"; fi
    exit 74
  }
  if [ \"\$price_status\" -ne 0 ]; then
    if [ \"\$price_route\" = direct ]; then exit \"\$price_status\"; fi
    echo \"ROLLING_PRICE_FAILED status=\$price_status\"
    if [ \"\$price_status\" -ne 75 ]; then exit \"\$price_status\"; fi
  fi
"
price_status=0
if [[ "$GITHUB_EVENT_NAME" == schedule ]]; then
  # The locked runner forwards diagnostics, retaining only the final line.
  shopt -s lastpipe
  record=''
  calculation_record=''
  records=0
  handoffs=0
  ssh "${opts[@]}" "$remote" "$check_install$migration$calculation
    printf 'PRICE_FOLLOWUP %s\n' \"\$price_result\"
  " | while IFS= read -r line; do
    printf '%s\n' "$line"
    case "$line" in
      "PRICE_CALCULATION_RECORD "*) records=$((records+1)); calculation_record="${line#* }" ;;
      "PRICE_FOLLOWUP "*) handoffs=$((handoffs+1)) ;;
    esac
    record="$line"
  done
  if [[ "$records" != 1 || "$handoffs" != 1 || "$record" != "PRICE_FOLLOWUP $calculation_record" ]]; then
    echo PRICE_FOLLOWUP_REFUSED >&2
    exit 65
  fi
fi
