#!/usr/bin/env python3
"""Read only named file metadata and a bounded set of procfs observations."""

import argparse
import base64
import datetime
import errno
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import time

APP = Path("/var/www/anytoour/data/www/app.anytoour.ru")
PRIVATE = APP.parent / "max-search-bot-private-logs"
OPS = APP.parents[1] / "channel-post-operations"
PRICE = APP.parent / "anytoour.ru/data/monitor-price-hook.php"
WRITER_STATE = PRIVATE / "app-writer-state.json"
RECEIPT_FIELDS = {"schema", "app_sha", "pending", "checksum_mismatch", "dependencies_sha256"}
MAX_RECEIPT_BYTES = 512 * 1024
MAX_DEPENDENCIES = 2048
LOCKS = {
    "journal": OPS / "monitor-price-after-collection-v1.jsonl",
    "catalogue": PRIVATE / "hotel-catalogue-releases/operation.lock",
}
ROLES = {
    b"monitor-price-hook.php": "price_hook",
    b"monitor-price-after-collection.php": "price_monitor",
    b"hotel_catalogue_release.js": "hotel_catalogue",
    b"appleservice39_catalogue_release.js": "apple_catalogue",
    b"manager2_style_release.js": "manager2_style",
    b"conversation_db.php": "conversation_db",
    b"hotel_retirement_ops.php": "hotel_migration_or_retirement",
    b"structured_runtime_log_smoke.php": "runtime_log_smoke",
}
EXPECTED_PRICE = "7ef9ab94482470655f3ef1a0d1ac3c99bc83ae3b862ba1646af91bda16ed32d5"
UPDATED_PRICE = "add77da5702a16c16227a50f5c49e28a40b382d0a0d579192675bb1eaf516adf"
# Exact promoted-tail pins verified by the installer for both approved packages.
PRICE_PROMOTED_PINS = {
    "services/PromotedHotelPriceMaintenance.php": "d317d34587c69c0d24b07d2d2478ca61a3c5e37e",
    "services/PromotedHotelPriceWriter.php": "3f0eab4a96af1396bf45b4df6174c9514f9d4537",
    "tools/prepare_promoted_hotel_prices.py": "15c9e8fd248d46ffe1c84a5bb28d0ef4c2e331ea",
    "config/promoted_hotel_price_targets.json": "f8872646c7304d74ebf0fe6bcf4fe5f9698ee093",
}


def key(info):
    return os.major(info.st_dev), os.minor(info.st_dev), info.st_ino

def file_version(info):
    return key(info), info.st_size, info.st_ctime_ns


def sealed_read(path, limit, required_mode=None):
    info = path.lstat()
    if (path.resolve(strict=True) != path or not stat.S_ISREG(info.st_mode)
            or info.st_size > limit
            or (required_mode is not None and stat.S_IMODE(info.st_mode) != required_mode)):
        raise ValueError("untrusted file")
    version = file_version(info)
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
        if file_version(os.fstat(stream.fileno())) != version:
            raise ValueError("file changed before reading")
        data = stream.read(info.st_size + 1)
        if file_version(os.fstat(stream.fileno())) != version:
            raise ValueError("file changed during reading")
    if len(data) != info.st_size or file_version(path.lstat()) != version:
        raise ValueError("file changed after reading")
    return data, version


def unique_object(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError("duplicate key")
        result[key] = value
    return result


CONTENT_DEPENDENCY_FILES = frozenset({"hotel-posts-telegram-main19.php"})


def dependency_path(name):
    return name in CONTENT_DEPENDENCY_FILES or bool(re.fullmatch(r"[a-zA-Z0-9_.-]+(?:/[a-zA-Z0-9_.-]+)+", name)
                and not {"..", "."}.intersection(name.split("/")))


def read_writer_receipt(expected_app, path=WRITER_STATE):
    try:
        raw, version = sealed_read(path, MAX_RECEIPT_BYTES, required_mode=0o600)
        receipt = json.loads(raw.decode("ascii"), object_pairs_hook=unique_object)
        if (not isinstance(receipt, dict) or set(receipt) != RECEIPT_FIELDS
                or receipt["schema"] != "anytour.app-writer-state.v1"
                or not isinstance(receipt["app_sha"], str)
                or not re.fullmatch(r"[0-9a-f]{40}", receipt["app_sha"])
                or type(receipt["pending"]) is not int or receipt["pending"] < 0
                or type(receipt["checksum_mismatch"]) is not int or receipt["checksum_mismatch"] < 0):
            return {"status": "invalid"}, None, version
        if not expected_app or receipt["app_sha"] != expected_app:
            return {"status": "stale"}, None, version
        if receipt["pending"] or receipt["checksum_mismatch"]:
            return {"status": "migration_unconfirmed"}, None, version
        pins = receipt["dependencies_sha256"]
        if (not isinstance(pins, dict) or not 1 <= len(pins) <= MAX_DEPENDENCIES
                or not all(dependency_path(k) and isinstance(v, str) and re.fullmatch(r"[0-9a-f]{64}", v)
                           for k, v in pins.items())):
            return {"status": "invalid"}, None, version
        return {"status": "matched", "sha256": hashlib.sha256(raw).hexdigest(),
                "dependency_count": len(pins)}, pins, version
    except FileNotFoundError:
        return {"status": "missing"}, None, None
    except OSError:
        return {"status": "unavailable"}, None, None
    except (ValueError, RecursionError):
        return {"status": "invalid"}, None, None


def receipt_consistent(version, path=WRITER_STATE):
    try:
        return file_version(path.lstat()) == version
    except FileNotFoundError:
        return version is None
    except OSError:
        return False


def lock_stat(path):
    try:
        info = path.lstat()
        if path.resolve(strict=True) != path or not stat.S_ISREG(info.st_mode):
            return {"state": "not_canonical_regular"}
        return {"state": "observed", "identity": key(info)}
    except OSError as error:
        return {"state": "absent" if error.errno == errno.ENOENT else "unavailable"}


def proc_inventory():
    roles, fds = {}, {}
    inaccessible = 0
    pids = sorted((p for p in Path("/proc").iterdir() if p.name.isdigit()), key=lambda p: int(p.name))
    for process in pids[:4096]:
        try:
            with (process / "cmdline").open("rb") as stream:
                argv = stream.read(4096).split(b"\0")
        except OSError:
            inaccessible += 1
            continue
        pid = int(process.name)
        for arg in argv:
            name = os.path.basename(arg)
            if name in ROLES:
                roles[pid] = ROLES[name]
                break
        if not argv or not argv[0]:
            continue
        for fd in (8, 9):
            try:
                fds[(pid, fd)] = key((process / "fd" / str(fd)).stat())
            except OSError:
                continue
    return roles, fds, {"scanned": min(len(pids), 4096), "truncated": len(pids) > 4096,
                        "cmdline_unavailable": inaccessible}


def locks_snapshot(before, roles, fds):
    for (pid, fd), identity in fds.items():
        name = "journal" if fd == 9 else "catalogue"
        if identity == tuple(before[name].get("identity", ())):
            roles.setdefault(pid, "matching_checkout_fd")
    state = {name: {"holders": [], "waiters": []} for name in LOCKS}
    try:
        with open("/proc/locks", encoding="ascii") as lock_file:
            for index, line in enumerate(lock_file):
                if index >= 8192:
                    return "truncated", state
                pieces = line.split()
                waiting = len(pieces) > 1 and pieces[1] == "->"
                if waiting:
                    del pieces[1]
                if len(pieces) < 6 or pieces[1] != "FLOCK":
                    continue
                try:
                    major, minor, inode = pieces[5].split(":")
                    identity = (int(major, 16), int(minor, 16), int(inode))
                    owner_pid = int(pieces[4])
                except ValueError:
                    continue
                for name in LOCKS:
                    if identity == tuple(before[name].get("identity", ())):
                        field = "waiters" if waiting else "holders"
                        state[name][field].append({
                            "role": roles.get(owner_pid, "unidentified"),
                            "mode": pieces[3],
                        })
        return "observed", state
    except OSError:
        return "unavailable", state


def read_head():
    if APP.resolve() != APP:
        return None
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env["GIT_OPTIONAL_LOCKS"] = "0"
    try:
        run = subprocess.run(
            ["git", "-c", "core.fsmonitor=false", "-C", str(APP), "rev-parse", "--show-toplevel", "HEAD"],
            env=env, capture_output=True, text=True, timeout=4, check=True,
        )
        root, revision = run.stdout.splitlines()
        return revision if root == str(APP) and re.fullmatch(r"[a-f0-9]{40}", revision) else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None



def price_runtime_pins(package, receipt_pins, promoted_pins, *, candidate=False):
    header = package.split(b"\n", 12)[:12]
    pin_values = [m[1] for line in header
                  if (m := re.fullmatch(rb'const HOOK_RUNTIME_PINS_B64="([A-Za-z0-9+/=]+)";', line))]
    bases = [m[1] for line in header
             if (m := re.fullmatch(rb'const HOOK_ACCEPTED_BASE="([0-9a-f]{40})";', line))]
    if len(pin_values) != 1 or len(bases) != 1:
        return {"state": "unavailable"}
    pins = json.loads(base64.b64decode(pin_values[0], validate=True), object_pairs_hook=unique_object)
    if not isinstance(pins, dict) or len(pins) != 23 or pins.keys() & promoted_pins.keys():
        return {"state": "unavailable"}
    if candidate:
        registry = "services/ChannelPostRegistryService.php"
        if pins.get(registry) != "a8a968feec5f16b30f73a7a0f6c00e7eeb8014cd":
            return {"state": "unavailable"}
        pins[registry] = "d155b5ec7a1c16bd2532c0f0f1c280a3f0cbfee3"
    pins.update(promoted_pins)
    git = subprocess.run(
        ["git", "-c", "core.fsmonitor=false", "-C", str(APP), "merge-base", "--is-ancestor",
         bases[0].decode(), "HEAD"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        env={k: v for k, v in os.environ.items() if not k.startswith("GIT_")},
        timeout=4,
    )
    if git.returncode:
        return {"state": "accepted_base_unconfirmed"}
    checked = 0
    receipt_matches = 0
    changed = []
    unreadable = []
    for name, digest in pins.items():
        if not dependency_path(name) or not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{40}", digest):
            return {"state": "unavailable"}
        try:
            raw, _ = sealed_read(APP / name, 4_000_000)
        except (OSError, ValueError):
            unreadable.append(name)
            continue
        if hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest() != digest:
            changed.append(name)
            continue
        checked += 1
        if receipt_pins is not None and receipt_pins.get(name) == hashlib.sha256(raw).hexdigest():
            receipt_matches += 1
    if changed or unreadable:
        return {"state": "changed", "matched": checked, "changed_files": sorted(changed),
                "unreadable_files": sorted(unreadable)}
    result = {"state": "matched", "matched": checked}
    if receipt_pins is not None:
        result["receipt_matched"] = receipt_matches
    return result


def price_seal(receipt_pins, expected_price):
    try:
        raw, _ = sealed_read(PRICE, 8_000_000)
        if hashlib.sha256(raw).hexdigest() != expected_price:
            return "different"
        if expected_price not in (EXPECTED_PRICE, UPDATED_PRICE):
            return {"sha256": "expected", "runtime_pins": {"state": "unbound_promoted_profile"}}
        result = {"sha256": "expected", "runtime_pins": price_runtime_pins(raw, receipt_pins, PRICE_PROMOTED_PINS)}
        if expected_price == EXPECTED_PRICE:
            result["candidate_runtime_pins"] = price_runtime_pins(raw, receipt_pins, PRICE_PROMOTED_PINS, candidate=True)
        return result
    except (OSError, ValueError, RecursionError, subprocess.SubprocessError):
        return "unavailable"


def approved_content_pins(encoded):
    if not encoded or len(encoded) > 32768:
        raise ValueError("unbound CONTENT pin manifest")
    pins = json.loads(base64.b64decode(encoded, validate=True).decode("ascii"),
                      object_pairs_hook=unique_object)
    if (not isinstance(pins, dict) or not 1 <= len(pins) <= 128
            or not all(dependency_path(k) and (k in CONTENT_DEPENDENCY_FILES or k.startswith(
                ("config/", "integrations/", "migrations/", "services/", "tools/")))
                       and isinstance(v, str) and re.fullmatch(r"[0-9a-f]{64}", v)
                       for k, v in pins.items())):
        raise ValueError("invalid CONTENT pin manifest")
    return pins


def content_contract(approved_pins, receipt_pins):
    if approved_pins is None:
        return {"status": "no_bound_content_manifest"}
    if receipt_pins is None:
        return {"status": "receipt_unavailable"}
    receipt_matches = sum(receipt_pins.get(name) == digest for name, digest in approved_pins.items())
    matched = 0
    for name, expected in approved_pins.items():
        try:
            raw, _ = sealed_read(APP / name, 8_000_000)
        except (OSError, ValueError):
            return {"status": "installed_file_unavailable"}
        if hashlib.sha256(raw).hexdigest() == expected:
            matched += 1
    total = len(approved_pins)
    return {"status": "matched" if matched == receipt_matches == total else "changed",
            "installed_matched": matched, "receipt_matched": receipt_matches, "expected": total}


def shadow_writer_admission(observation, lane, authority=None):
    """Classify a receipt observation without granting a write permit."""
    if lane not in ("PRICE", "CONTENT"):
        raise ValueError("unknown shadow writer")
    journal = observation["locks"]["journal"]
    if (not observation["same_snapshot"] or not observation["same_lock_observation"]
            or journal["state"] != "observed"):
        return "lock_observation_unconfirmed"
    if journal["holders"]:
        return "journal_busy"

    receipt_status = observation["writer_receipt"]["status"]
    if receipt_status == "migration_unconfirmed":
        return "migration_unconfirmed"
    if receipt_status != "matched":
        return "receipt_unconfirmed"

    if lane == "PRICE":
        package = observation["price_package"]
        pins = package.get("runtime_pins", {}) if isinstance(package, dict) else {}
        if package == "different" or pins.get("state") == "changed":
            return "contract_changed"
        if not isinstance(package, dict) or package.get("sha256") != "expected" or pins.get("state") != "matched":
            return "contract_unconfirmed"
        if pins.get("matched") != 27 or pins.get("receipt_matched") != 27:
            return "contract_changed"
    else:
        status = observation["content_contract"]["status"]
        if status == "changed":
            return "contract_changed"
        if status != "matched":
            return "contract_unconfirmed"

    if authority == "revoked":
        return "authority_revoked"
    if authority != "confirmed":
        return "authority_unconfirmed"
    return "eligible_in_shadow"


def snapshot(sequence, expected_price, content_pins):
    initial = time.monotonic()
    head = read_head()
    before = {name: lock_stat(file) for name, file in LOCKS.items()}
    roles, fds, visibility = proc_inventory()
    proc_status, observed = locks_snapshot(before, roles, fds)
    receipt, pins, receipt_version = read_writer_receipt(head)
    seal = price_seal(pins, expected_price)
    content = content_contract(content_pins, pins)
    after = {name: lock_stat(file) for name, file in LOCKS.items()}
    final_proc_status, final_observed = locks_snapshot(after, roles, fds)
    end_head = read_head()
    stable = bool(head and head == end_head and before == after)
    same_locks = proc_status == final_proc_status == "observed" and observed == final_observed
    if not stable or not same_locks or not receipt_consistent(receipt_version):
        receipt = {"status": "snapshot_changed"}
        content = {"status": "snapshot_changed"}
        if isinstance(seal, dict):
            seal["runtime_pins"].pop("receipt_matched", None)
            seal.get("candidate_runtime_pins", {}).pop("receipt_matched", None)
    result = {
        "sequence": sequence, "utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "elapsed_ms": round((time.monotonic() - initial) * 1000),
        "app_sha": head, "same_snapshot": stable,

        "writer_receipt": receipt, "same_lock_observation": same_locks,
        "content_contract": content,
        "price_package": seal, "proc_locks": proc_status, "visibility": visibility,
        "process_roles": {role: list(roles.values()).count(role) for role in sorted(set(roles.values()))},
        "locks": {name: dict(before[name], **observed[name]) for name in LOCKS},
        "production_writes": 0, "provider_calls": 0, "acquired_locks": 0,
    }
    result["shadow_admission"] = {lane: shadow_writer_admission(result, lane) for lane in ("PRICE", "CONTENT")}
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--price-sha256", default=EXPECTED_PRICE)
    parser.add_argument("--content-pins-b64")
    args = parser.parse_args()
    if not re.fullmatch(r"[0-9a-f]{64}", args.price_sha256):
        sys.exit("invalid PRICE package digest")
    try:
        content_pins = approved_content_pins(args.content_pins_b64) if args.content_pins_b64 is not None else None
    except (ValueError, RecursionError):
        sys.exit("invalid CONTENT pin manifest")
    for number in range(1, 7):
        record = snapshot(number, args.price_sha256, content_pins)
        print("APP_LOCK_SHADOW " + json.dumps(record, separators=(",", ":")), flush=True)
        if number < 6:
            time.sleep(2)
