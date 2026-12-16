# Loaded by the sole lock owner. No collection, publication or retries.
run_price_rollup() {
  local data_dir="$1" route="$2" status=0
  case "$route" in
    direct|dispatch) ;;
    *) return 64 ;;
  esac
  printf 'PRICE_ROLLUP_START route=%s\n' "$route"
  if [ "$route" = dispatch ]; then
    bash "$HOME/.anytour-price-result/dispatch-rolling-price.sh" "$data_dir" both 31 || status=$?
  else
    php "$data_dir/rollup-price-daily-v1.php" --days=31 || status=$?
    if [ "$status" -eq 0 ]; then
      php "$data_dir/rollup-price-daily-exact-v1.php" --days=31 || status=$?
    fi
  fi
  printf 'PRICE_ROLLUP_END route=%s status=%s\n' "$route" "$status"
  return "$status"
}

# One invocation in the original locked session. Only consume the supplied files.
set -euo pipefail
[[ $# == 6 && "$3" =~ ^[1-9][0-9]*$ && "$4" == 1 ]] || exit 64
[[ "$5" =~ ^[0-9a-f]{64}$ && "$6" =~ ^[0-9a-f]{64}$ ]] || exit 64
daily="$1/rollup-price-daily-v1.php"
exact="$1/rollup-price-daily-exact-v1.php"
[[ -f "$daily" && ! -L "$daily" && -f "$exact" && ! -L "$exact" ]] || exit 65
printf '%s  %s\n' "$5" "$daily" "$6" "$exact" | sha256sum --check --strict --status || exit 65
# Only the parent lock owner reads this result. Child output stays on the log stream.
status=0
run_price_rollup "$1" "$2" </dev/null >&3 3>&- || status=$?
printf 'v1:%s:%s:%s:%s:%s:%s\n' "$3" "$4" "$2" "$5" "$6" "$status"
exit "$status"
