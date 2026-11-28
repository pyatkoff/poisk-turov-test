#!/usr/bin/env bash
set -euo pipefail
umask 077

action="$1"
release="$2"
proof_sha="$3"
[[ "$release" =~ ^[0-9a-f]{40}$ ]]
[[ "$proof_sha" =~ ^[0-9a-f]{64}$ ]]
test "$(id -un)" = anytoour
test "$HOME" = "$(getent passwd anytoour | cut -d: -f6)"
state="$HOME/.anytour-price-result"
[[ -d "$state" && ! -L "$state" && -O "$state" ]]
test ! -L "$state/dispatch.lock"
exec 9>"$state/dispatch.lock"
flock -w 10 9

marker="$state/active-release"
journal="$state/publication.json"
pending="$state/publication-pending"
for file in "$marker" "$journal" "$pending"; do
    test ! -L "$file"
    if test -e "$file"; then
        [[ -f "$file" && -O "$file" && "$(stat -c %a "$file")" = 600 ]]
    fi
done

check_legacy_idle() {
    local processes
    processes="$(ps -u "$(id -u)" -o args=)"
    if grep -Eq '^([^ ]*/)?php([0-9.]+)? .*rollup-price-daily(-exact)?-v1[.]php([[:space:]]|$)' <<< "$processes"; then
        echo PRICE_RUNTIME_LEGACY_ACTIVE >&2
        return 1
    fi
}

case "$action" in
    activate)
        [[ ! -e "$marker" && ! -e "$pending" ]]
        check_legacy_idle
        cmp --silent dispatch-rolling-price.sh "$state/dispatch-rolling-price.sh"
        printf '%s  %s\n' "$proof_sha" rolling-baseline-manifest.json | sha256sum --check --status
        package="$state/releases/$release"
        [[ -d "$package" && -O "$package" && ! -L "$package" ]]
        for file in rolling-publication.py rolling-digest.php apply-rolling-result.php return-vps-host-key.pub; do
            cmp --silent "$file" "$package/$file"
        done
        end_day="$(date -u +%F)"
        activation_area="$(mktemp -d "$state/.activation.XXXXXX")"
        trap 'rm -rf -- "$activation_area"' EXIT
        printf '%s\n' "$release" > "$activation_area/active-release"
        chmod 600 rolling-baseline-manifest.json
        timeout 260 python3 "$package/rolling-publication.py" initialize --resume-initialize --baseline-manifest "$PWD/rolling-baseline-manifest.json" |
            tee "$activation_area/receipt"
        grep -qx 'PRICE_PUBLICATION_INITIALIZED dates=31' "$activation_area/receipt"
        [[ -s "$journal" && "$(date -u +%F)" = "$end_day" ]]
        check_legacy_idle
        ln -T -- "$activation_area/active-release" "$marker"
        echo "PRICE_RUNTIME_ACTIVE release=$release dates=31"
        ;;
    rollback)
        if test -e "$pending"; then
            echo PRICE_RUNTIME_RECONCILIATION_REQUIRED >&2
            exit 75
        fi
        grep -qx "$release" "$marker"
        printf '%s  %s\n' "$proof_sha" "$journal" | sha256sum --check --status
        evidence="$(mktemp -d "$state/rollback.XXXXXX")"
        mv -T -- "$marker" "$evidence/active-release"
        echo "PRICE_RUNTIME_ROLLED_BACK release=$release"
        ;;
    *)
        echo PRICE_RUNTIME_ACTION_INVALID >&2
        exit 2
        ;;
esac
