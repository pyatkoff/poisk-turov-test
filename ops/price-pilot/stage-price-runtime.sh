#!/usr/bin/env bash
set -euo pipefail
umask 077
release="$1"
[[ "$release" =~ ^[0-9a-f]{40}$ ]]
test "$(id -un)" = anytoour
test "$HOME" = "$(getent passwd anytoour | cut -d: -f6)"
state="$HOME/.anytour-price-result"
[[ -d "$state" && ! -L "$state" && -O "$state" ]]
[[ -f "$state/return_ed25519" && ! -L "$state/return_ed25519" ]]
test "$(stat -c %a "$state/return_ed25519")" = 600
test ! -L "$state/dispatch.lock"
exec 9>"$state/dispatch.lock"
flock -w 10 9
[[ ! -e "$state/active-release" && ! -L "$state/active-release" ]]
[[ ! -e "$state/publication-pending" && ! -L "$state/publication-pending" ]]
files=(rolling-publication.py rolling-digest.php apply-rolling-result.php return-vps-host-key.pub)
for file in "${files[@]}" dispatch-rolling-price.sh; do
    [[ -s "$file" && ! -L "$file" ]]
done
php -l rolling-digest.php
php -l apply-rolling-result.php
python3 -m py_compile rolling-publication.py
bash -n dispatch-rolling-price.sh
test ! -L "$state/releases"
if ! test -d "$state/releases"; then mkdir -m 700 "$state/releases"; fi
test -O "$state/releases"
test ! -L "$state/dispatch-rolling-price.sh"
if test -e "$state/dispatch-rolling-price.sh" &&
    ! cmp -s dispatch-rolling-price.sh "$state/dispatch-rolling-price.sh"; then
    # Exact dispatcher staged and activated by PRICE release 83f83d59.
    printf '%s  %s\n' f7ce6209f6abff9ca7ce5b1583d43a796143a0ba212d5f11b17aa1c1b36e4079 "$state/dispatch-rolling-price.sh" |
        sha256sum --check --status
fi
target="$state/releases/$release"
test ! -L "$target"
if test -d "$target"; then
    for file in "${files[@]}"; do cmp -s "$file" "$target/$file"; done
else
    incoming="$(mktemp -d "$state/releases/.incoming.XXXXXX")"
    trap 'rm -rf -- "$incoming"' EXIT
    install -m 600 -- "${files[@]}" "$incoming"
    mv -T -- "$incoming" "$target"
fi
if ! cmp -s dispatch-rolling-price.sh "$state/dispatch-rolling-price.sh"; then
    staged_dispatch="$(mktemp "$state/.dispatch.XXXXXX")"
    install -m 600 dispatch-rolling-price.sh "$staged_dispatch"
    mv -T -- "$staged_dispatch" "$state/dispatch-rolling-price.sh"
fi
echo "PRICE_RUNTIME_STAGED release=$release active_state=absent"
