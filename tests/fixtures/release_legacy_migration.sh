#!/usr/bin/env bash
# Prefix the checkout-sync script with this file in the SAME remote bash process.
# FD 9 stays open until that entire script exits; running this as a child would
# release the lock before git reset. The monitor holds the same journal flock
# from its first state read through post edits, feed publication and final receipt.
set -euo pipefail

deploy_monitor_journal="$FIXTURE_JOURNAL"
# Bound deployment waiting, without interrupting a running 1800-second price
# pass or changing its budget. Leave 300 seconds for its final operation to exit.
deploy_monitor_wait_seconds=3

deploy_monitor_lock_fail() {
  printf 'ERROR: monitor journal lock: %s\n' "$1" >&2
  exit 1
}

deploy_monitor_check_inode() {
  [[ -f "$deploy_monitor_journal" && ! -L "$deploy_monitor_journal" ]] ||
    deploy_monitor_lock_fail 'existing regular journal required'
  local named_inode open_inode
  named_inode="$(stat -Lc '%d:%i' -- "$deploy_monitor_journal")" ||
    deploy_monitor_lock_fail 'cannot stat journal path'
  open_inode="$(stat -Lc '%d:%i' -- "/proc/$$/fd/9")" ||
    deploy_monitor_lock_fail 'cannot stat open journal descriptor'
  [[ "$named_inode" == "$open_inode" ]] ||
    deploy_monitor_lock_fail 'journal inode changed; checkout untouched'
}

[[ -f "$deploy_monitor_journal" && ! -L "$deploy_monitor_journal" ]] ||
  deploy_monitor_lock_fail 'existing regular journal required'
# Read-only open: never create, truncate, append, rotate or reconcile the journal.
exec 9< "$deploy_monitor_journal"
deploy_monitor_check_inode
printf 'monitor_journal_lock=waiting timeout_seconds=%s\n' "$deploy_monitor_wait_seconds"
if flock --exclusive --timeout "$deploy_monitor_wait_seconds" --conflict-exit-code 75 9; then
  :
else
  deploy_monitor_lock_status=$?
  printf 'ERROR: monitor journal lock unavailable (exit %s); checkout untouched\n' "$deploy_monitor_lock_status" >&2
  exit "$deploy_monitor_lock_status"
fi
# A waiter must not reset the checkout after locking a replaced/rotated inode.
deploy_monitor_check_inode
# This is a mutex only. A pending receipt does not forbid installing code needed
# for its recovery, and is neither interpreted nor changed by deployment.
printf 'monitor_journal_lock=acquired\n'

#!/usr/bin/env bash
# Source in the checkout-sync shell. FD 8 holds the catalogue publishers'
# operation lock through the checkout switch. Shell exit also releases it.
deploy_appleservice39_catalogue_guard() (
  set -o pipefail
  local releases="$1" candidate="$2" pointer="$1/current"
  if [[ -e "$releases/pending.json" || -L "$releases/pending.json" ]]; then
    printf '%s\n' appleservice39_catalogue_guard=release_pending >&2
    return 1
  fi
  [[ -e "$pointer" || -L "$pointer" ]] || return 0
  local target version data_pin reader_pin actual_data incoming_reader incoming_catalogue bundled
  target="$(readlink -- "$pointer")" || return
  version="${target##*/}"
  [[ "$version" =~ ^([a-f0-9]{64})-([a-f0-9]{64})$ ]] || return 1
  data_pin="${BASH_REMATCH[1]}" reader_pin="${BASH_REMATCH[2]}"
  [[ "$target" == "$releases/$version" && "$(realpath -e -- "$target")" == "$target" &&
     -f "$target/catalogue.json" && ! -L "$target/catalogue.json" ]] || return 1
  actual_data="$(sha256sum -- "$target/catalogue.json")" || return
  incoming_reader="$(git show "$candidate:services/AppleService39PilotCatalog.php" | sha256sum)" || return
  incoming_catalogue="$(git show "$candidate:resources/appleservice39-pilot-entries.json" | sha256sum)" || return
  bundled="$(sha256sum -- resources/appleservice39-pilot-entries.json)" || return
  if [[ "${actual_data%% *}" != "$data_pin" || "${incoming_reader%% *}" != "$reader_pin" ||
        "${incoming_catalogue%% *}" != "${bundled%% *}" ]]; then
    printf '%s\n' appleservice39_catalogue_guard=incompatible_release >&2
    return 1
  fi
  printf '%s\n' appleservice39_catalogue_guard=compatible
)

deploy_manager2_style_guard() (
  set -o pipefail
  local releases="$1" candidate="$2" pointer="$1/current"
  if [[ -e "$releases/pending.json" || -L "$releases/pending.json" ]]; then
    printf '%s\n' manager2_style_guard=release_pending >&2
    return 1
  fi
  [[ -e "$pointer" || -L "$pointer" ]] || return 0
  local target version expected_css expected_contract actual_css incoming_contract paths file pin
  target="$(readlink -- "$pointer")" || return
  version="${target##*/}"
  [[ "$version" =~ ^([a-f0-9]{64})-([a-f0-9]{64})$ ]] || return 1
  expected_css="${BASH_REMATCH[1]}" expected_contract="${BASH_REMATCH[2]}"
  [[ "$target" == "$releases/$version" && "$(realpath -e -- "$target")" == "$target" &&
     -f "$target/style.css" && ! -L "$target/style.css" ]] || return 1
  actual_css="$(sha256sum -- "$target/style.css")" || return
  paths="$(php -r 'require "services/Manager2WorkspaceStyle.php"; echo implode("\n", Manager2WorkspaceStyle::CONTRACT_FILES);')" || return
  [[ -n "$paths" ]] || return 1
  incoming_contract="$(
    while IFS= read -r file; do
      pin="$(git show "$candidate:$file" | sha256sum)" || exit 1
      printf '%s:%s\n' "$file" "${pin%% *}"
    done <<< "$paths" | sha256sum
  )" || return
  if [[ "${actual_css%% *}" != "$expected_css" || "${incoming_contract%% *}" != "$expected_contract" ]]; then
    printf '%s\n' manager2_style_guard=incompatible_release >&2
    return 1
  fi
  printf '%s\n' manager2_style_guard=compatible
)

deploy_hotel_catalogue_guard() {
  local app="$1" candidate="$2"
  local private_root="${app%/*}/max-search-bot-private-logs"
  local releases="$private_root/hotel-catalogue-releases"
  local lock="$releases/operation.lock"

  [[ "$candidate" =~ ^[0-9a-f]{40}$ && "$(pwd -P)" == "$app" ]] ||
    { printf '%s\n' 'hotel_catalogue_guard=invalid_checkout' >&2; return 1; }
  [[ -d "$private_root" && "$(realpath -e -- "$private_root")" == "$private_root" ]] ||
    { printf '%s\n' 'hotel_catalogue_guard=invalid_private_directory' >&2; return 1; }
  mkdir -p -m 0700 -- "$releases" || return
  [[ "$(realpath -e -- "$releases")" == "$releases" ]] ||
    { printf '%s\n' 'hotel_catalogue_guard=invalid_release_directory' >&2; return 1; }

  if [[ ! -e "$lock" && ! -L "$lock" ]]; then
    (umask 077; set -C; : > "$lock") 2>/dev/null || true
  fi
  [[ -f "$lock" && ! -L "$lock" ]] ||
    { printf '%s\n' 'hotel_catalogue_guard=invalid_lock' >&2; return 1; }
  exec 8< "$lock" || return
  flock --exclusive --timeout 15 --conflict-exit-code 75 8 ||
    { printf '%s\n' 'hotel_catalogue_guard=lock_unavailable' >&2; return 1; }
  local named_inode open_inode
  named_inode="$(stat -Lc '%d:%i' -- "$lock")" || return
  open_inode="$(stat -Lc '%d:%i' -- "/proc/$$/fd/8")" || return
  [[ -f "$lock" && ! -L "$lock" && "$named_inode" == "$open_inode" ]] ||
    { printf '%s\n' 'hotel_catalogue_guard=lock_replaced' >&2; return 1; }

  deploy_appleservice39_catalogue_guard "$private_root/appleservice39-catalogue-releases" "$candidate" ||
    { printf '%s\n' 'appleservice39_catalogue_guard=refused' >&2; return 1; }
  deploy_manager2_style_guard "$private_root/manager2-style-releases" "$candidate" ||
    { printf '%s\n' 'manager2_style_guard=refused' >&2; return 1; }
  if [[ -e "$releases/pending.json" || -L "$releases/pending.json" ]]; then
    printf '%s\n' 'hotel_catalogue_guard=release_pending' >&2
    return 1
  fi
  if [[ ! -e "$releases/current" && ! -L "$releases/current" ]]; then
    printf '%s\n' 'hotel_catalogue_guard=bundled'
    return
  fi

  (
    local incoming
    incoming="$(mktemp)" || exit
    trap 'rm -f -- "$incoming"' EXIT
    git show "$candidate:services/ManagerHotelKnowledge.php" > "$incoming" || exit
    php tools/hotel_catalogue_compatibility.php "$app" "$incoming"
  )
}

#!/usr/bin/env bash
# Defined in the existing checkout script and executed by its lock-owning shell.

deploy_check_locked_migration_inodes() {
  deploy_monitor_check_inode
  local catalogue_lock="$(dirname -- "$(pwd -P)")/max-search-bot-private-logs/hotel-catalogue-releases/operation.lock"
  local named opened
  [[ -f "$catalogue_lock" && ! -L "$catalogue_lock" ]] || return 1
  named="$(stat -Lc '%d:%i' -- "$catalogue_lock")" || return 1
  opened="$(stat -Lc '%d:%i' -- "/proc/$$/fd/8")" || return 1
  [[ "$named" == "$opened" ]]
}

deploy_invalidate_writer_state() {
  deploy_check_locked_migration_inodes
  local private_root="$(dirname -- "$(pwd -P)")/max-search-bot-private-logs"
  local receipt="$private_root/app-writer-state.json"
  [[ -d "$private_root" && "$(realpath -e -- "$private_root")" == "$private_root" ]] || return 1
  [[ ! -L "$receipt" && ( ! -e "$receipt" || -f "$receipt" ) ]] || return 1
  rm -f -- "$receipt"
}

deploy_locked_hotel_op() {
  local rc=0
  php tools/hotel_retirement_ops.php "$1" || rc=$?
  if [[ "$rc" -eq 3 && "$(id -u)" -ne 0 ]] && command -v sudo >/dev/null 2>&1; then
    sudo -n -- php tools/hotel_retirement_ops.php "$1"
  else
    return "$rc"
  fi
}

deploy_locked_migrations() {
  local expected_sha="$1" gate
  [[ "$expected_sha" =~ ^[0-9a-f]{40}$ ]]
  deploy_check_locked_migration_inodes
  printf 'app_migration_gate_ready=%s\n' "$expected_sha"
  IFS= read -r -t 60 gate && [[ "$gate" == "public_log_fence_ok=$expected_sha" ]] ||
    { echo 'Missing verified runner public log fence' >&2; return 1; }
  deploy_check_locked_migration_inodes
  deploy_locked_hotel_op migrate083
  php tools/conversation_db.php migrate
  deploy_locked_hotel_op retire-old
  local schema_status
  if ! schema_status="$(php tools/conversation_db.php migration-status --require-clean)"; then
    printf '%s\n' "$schema_status" >&2
    return 1
  fi
  printf '%s\n' "$schema_status"
  test "$(git rev-parse HEAD)" = "$expected_sha"
  deploy_check_locked_migration_inodes
  printf '%s\n' "$schema_status" | python3 -B tools/deploy_app_writer_state.py "$expected_sha"
  printf 'app_migration_pending_zero=%s\n' "$expected_sha"
}

# Only the database and PHP exit points are stubbed. All file locks are native.
php() {
  case "$*" in
    "tools/hotel_retirement_ops.php migrate083") return 0 ;;
    "tools/hotel_retirement_ops.php retire-old") return 0 ;;
    "tools/conversation_db.php migrate") return 0 ;;
    "tools/conversation_db.php migration-status --require-clean")
      : > "$FIXTURE_READY"
      for ((step = 0; step < 300; step += 1)); do
        if [[ -f "$FIXTURE_PROCEED" ]]; then
          printf 'PENDING: 1\nCHECKSUM_MISMATCH: 0\n'
          return 1
        fi
        sleep 0.02
      done
      return 99 ;;
    *) return 98 ;;
  esac
}

deploy_hotel_catalogue_guard "$(pwd -P)" "$FIXTURE_APP_SHA"
deploy_invalidate_writer_state
deploy_locked_migrations "$FIXTURE_APP_SHA" <<< "public_log_fence_ok=$FIXTURE_APP_SHA"
