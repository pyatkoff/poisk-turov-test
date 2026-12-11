#!/usr/bin/env bash
set -euo pipefail
umask 077

data_dir="$1"
mode="$2"
days="$3"
state="$HOME/.anytour-price-result"
case "$mode" in
    coarse|both) ;;
    *) echo PRICE_DISPATCH_MODE_INVALID >&2; exit 2 ;;
esac
[[ "$days" =~ ^[0-9]{1,2}$ ]] && (( 10#$days >= 1 && 10#$days <= 31 )) || {
    echo PRICE_DISPATCH_WINDOW_INVALID >&2
    exit 2
}
test "$data_dir" = "$HOME/www/anytoour.ru/data"
[[ -d "$state" && -O "$state" && ! -L "$state" ]]
test ! -L "$state/dispatch.lock"
exec 9>"$state/dispatch.lock"
flock -w 300 9

pending="$state/publication-pending"
if test -e "$pending" || test -L "$pending"; then
    echo "PRICE_DISPATCH_RECONCILIATION_REQUIRED caller=$mode" >&2
    exit 75
fi
if test -s "$state/active-release"; then
    read -r release < "$state/active-release"
    [[ "$release" =~ ^[0-9a-f]{40}$ ]]
    package="$state/releases/$release"
    operation="$release $mode $(date -u +%FT%TZ)"
    printf '%s\n' "$operation" > "$pending"
    if test -r "$package/rolling-publication.py" &&
        time -p timeout 480 python3 "$package/rolling-publication.py" apply; then
        rm -- "$pending"
        echo "PRICE_DISPATCH_REMOTE_OK release=$release caller=$mode"
        exit 0
    else
        status=$?
    fi
    # Exit 76 acknowledges a remote manifest read failure before any day could
    # reach the writer. Clear only this invocation's marker under the same lock.
    if [[ "$status" == 76 && -f "$pending" && -O "$pending" && ! -L "$pending" ]] &&
        cmp -s -- "$pending" <(printf '%s\n' "$operation"); then
        rm -- "$pending"
        echo "PRICE_DISPATCH_MANIFEST_READ_FAILED_NO_WRITES release=$release caller=$mode" >&2
        exit 76
    fi
    echo "PRICE_DISPATCH_RECONCILIATION_REQUIRED release=$release caller=$mode" >&2
    exit 75
fi

php "$data_dir/rollup-price-daily-v1.php" "--days=$days"
if test "$mode" = both; then
    php "$data_dir/rollup-price-daily-exact-v1.php" "--days=$days"
fi
