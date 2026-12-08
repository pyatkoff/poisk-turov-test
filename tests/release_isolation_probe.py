#!/usr/bin/env python3
"""Read only named file metadata and a bounded set of procfs observations."""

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
import time

APP = Path("/var/www/anytoour/data/www/app.anytoour.ru")
PRIVATE = APP.parent / "max-search-bot-private-logs"
OPS = APP.parents[1] / "channel-post-operations"
PRICE = APP.parent / "anytoour.ru/data/monitor-price-hook.php"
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
EXPECTED_PRICE = "5f36af7994f125a0484827d54a9f79e3315de5aae5879887805f16227758cff5"


def key(info):
    return os.major(info.st_dev), os.minor(info.st_dev), info.st_ino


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



def price_runtime_pins(package):
    pin_line = re.search(rb'^const HOOK_RUNTIME_PINS_B64="([A-Za-z0-9+/=]+)";
    try:
        before = PRICE.lstat()
        if PRICE.resolve(strict=True) != PRICE or not stat.S_ISREG(before.st_mode) or before.st_size > 8_000_000:
            return "untrusted_path"
        with os.fdopen(os.open(PRICE, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
            observed = os.fstat(stream.fileno())
            if key(observed) != key(before) or observed.st_size != before.st_size:
                return "changed"
            raw = stream.read(before.st_size + 1)
            final = os.fstat(stream.fileno())
        last = PRICE.lstat()
        if len(raw) != before.st_size or final.st_ctime_ns != before.st_ctime_ns or key(last) != key(before):
            return "changed"
        if hashlib.sha256(raw).hexdigest() != EXPECTED_PRICE:
            return "different"
        return {"sha256": "expected", "runtime_pins": price_runtime_pins(raw)}
    except (OSError, ValueError, subprocess.SubprocessError):
        return "unavailable"


def snapshot(sequence):
    initial = time.monotonic()
    head = read_head()
    before = {name: lock_stat(file) for name, file in LOCKS.items()}
    roles, fds, visibility = proc_inventory()
    proc_status, observed = locks_snapshot(before, roles, fds)
    seal = price_seal()
    after = {name: lock_stat(file) for name, file in LOCKS.items()}
    end_head = read_head()
    stable = bool(head and head == end_head and before == after)
    return {
        "sequence": sequence, "utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "elapsed_ms": round((time.monotonic() - initial) * 1000),
        "app_sha": head, "same_snapshot": stable,
        "price_package": seal, "proc_locks": proc_status, "visibility": visibility,
        "process_roles": {role: list(roles.values()).count(role) for role in sorted(set(roles.values()))},
        "locks": {name: dict(before[name], **observed[name]) for name in LOCKS},
        "production_writes": 0, "provider_calls": 0, "acquired_locks": 0,
    }


for number in range(1, 7):
    print("APP_LOCK_SHADOW " + json.dumps(snapshot(number), separators=(",", ":")), flush=True)
    if number < 6:
        time.sleep(2)
, package, re.M)
    ancestor = re.search(rb'^const HOOK_ACCEPTED_BASE="([0-9a-f]{40})";
    try:
        before = PRICE.lstat()
        if PRICE.resolve(strict=True) != PRICE or not stat.S_ISREG(before.st_mode) or before.st_size > 8_000_000:
            return "untrusted_path"
        with os.fdopen(os.open(PRICE, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
            observed = os.fstat(stream.fileno())
            if key(observed) != key(before) or observed.st_size != before.st_size:
                return "changed"
            raw = stream.read(before.st_size + 1)
            final = os.fstat(stream.fileno())
        last = PRICE.lstat()
        if len(raw) != before.st_size or final.st_ctime_ns != before.st_ctime_ns or key(last) != key(before):
            return "changed"
        if hashlib.sha256(raw).hexdigest() != EXPECTED_PRICE:
            return "different"
        return {"sha256": "expected", "runtime_pins": price_runtime_pins(raw)}
    except OSError:
        return "unavailable"


def snapshot(sequence):
    initial = time.monotonic()
    head = read_head()
    before = {name: lock_stat(file) for name, file in LOCKS.items()}
    roles, fds, visibility = proc_inventory()
    proc_status, observed = locks_snapshot(before, roles, fds)
    seal = price_seal()
    after = {name: lock_stat(file) for name, file in LOCKS.items()}
    end_head = read_head()
    stable = bool(head and head == end_head and before == after)
    return {
        "sequence": sequence, "utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "elapsed_ms": round((time.monotonic() - initial) * 1000),
        "app_sha": head, "same_snapshot": stable,
        "price_package": seal, "proc_locks": proc_status, "visibility": visibility,
        "process_roles": {role: list(roles.values()).count(role) for role in sorted(set(roles.values()))},
        "locks": {name: dict(before[name], **observed[name]) for name in LOCKS},
        "production_writes": 0, "provider_calls": 0, "acquired_locks": 0,
    }


for number in range(1, 7):
    print("APP_LOCK_SHADOW " + json.dumps(snapshot(number), separators=(",", ":")), flush=True)
    if number < 6:
        time.sleep(2)
, package, re.M)
    if not pin_line or not ancestor:
        return {"state": "unavailable"}
    pins = json.loads(base64.b64decode(pin_line[1], validate=True))
    if not isinstance(pins, dict) or len(pins) != 23:
        return {"state": "unavailable"}
    if subprocess.run(["git", "-c", "core.fsmonitor=false", "-C", str(APP), "merge-base",
                       "--is-ancestor", ancestor[1].decode(), "HEAD"],
                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                      env={k: v for k, v in os.environ.items() if not k.startswith("GIT_")},
                      timeout=4).returncode:
        return {"state": "accepted_base_unconfirmed"}
    checked = 0
    for name, digest in pins.items():
        if not re.fullmatch(r"[a-zA-Z0-9_.-]+(?:/[a-zA-Z0-9_.-]+)*", name) or "." in name.split("/") or ".." in name.split("/"):
            return {"state": "unavailable"}
        if not re.fullmatch(r"[a-f0-9]{40}", digest):
            return {"state": "unavailable"}
        file = APP / name
        before = file.lstat()
        if file.resolve(strict=True) != file or not stat.S_ISREG(before.st_mode) or before.st_size > 4_000_000:
            return {"state": "changed", "matched": checked}
        with os.fdopen(os.open(file, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
            observed = os.fstat(stream.fileno())
            if key(observed) != key(before) or observed.st_size != before.st_size:
                return {"state": "changed", "matched": checked}
            raw = stream.read(before.st_size + 1)
            final = os.fstat(stream.fileno())
        last = file.lstat()
        if len(raw) != before.st_size or final.st_ctime_ns != before.st_ctime_ns or key(last) != key(before):
            return {"state": "changed", "matched": checked}
        if hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest() != digest:
            return {"state": "changed", "matched": checked}
        checked += 1
    return {"state": "matched", "matched": checked}

def price_seal():
    try:
        before = PRICE.lstat()
        if PRICE.resolve(strict=True) != PRICE or not stat.S_ISREG(before.st_mode) or before.st_size > 8_000_000:
            return "untrusted_path"
        with os.fdopen(os.open(PRICE, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
            observed = os.fstat(stream.fileno())
            if key(observed) != key(before) or observed.st_size != before.st_size:
                return "changed"
            raw = stream.read(before.st_size + 1)
            final = os.fstat(stream.fileno())
        last = PRICE.lstat()
        if len(raw) != before.st_size or final.st_ctime_ns != before.st_ctime_ns or key(last) != key(before):
            return "changed"
        if hashlib.sha256(raw).hexdigest() != EXPECTED_PRICE:
            return "different"
        return {"sha256": "expected", "runtime_pins": price_runtime_pins(raw)}
    except OSError:
        return "unavailable"


def snapshot(sequence):
    initial = time.monotonic()
    head = read_head()
    before = {name: lock_stat(file) for name, file in LOCKS.items()}
    roles, fds, visibility = proc_inventory()
    proc_status, observed = locks_snapshot(before, roles, fds)
    seal = price_seal()
    after = {name: lock_stat(file) for name, file in LOCKS.items()}
    end_head = read_head()
    stable = bool(head and head == end_head and before == after)
    return {
        "sequence": sequence, "utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "elapsed_ms": round((time.monotonic() - initial) * 1000),
        "app_sha": head, "same_snapshot": stable,
        "price_package": seal, "proc_locks": proc_status, "visibility": visibility,
        "process_roles": {role: list(roles.values()).count(role) for role in sorted(set(roles.values()))},
        "locks": {name: dict(before[name], **observed[name]) for name in LOCKS},
        "production_writes": 0, "provider_calls": 0, "acquired_locks": 0,
    }


for number in range(1, 7):
    print("APP_LOCK_SHADOW " + json.dumps(snapshot(number), separators=(",", ":")), flush=True)
    if number < 6:
        time.sleep(2)
