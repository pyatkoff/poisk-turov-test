"""Summarize existing executor reservations without writing to either ledger."""

from collections import Counter
from contextlib import contextmanager
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import pwd
import re
import stat
import sys
import time

LEDGERS = {
    "int": (".anytoour-int-executor",),
    "match": (".anytoour-match", "operations"),
}
ENTRY_LIMIT = 5_000
FILE_LIMIT = 16 * 1024 * 1024
SCAN_LIMIT = 256 * 1024 * 1024
DURATION_LIMIT = 25
OPERATION = re.compile(r"[a-z0-9][a-z0-9_-]{0,159}")
INT_OPERATION = re.compile(r"int-(?:anex|andromeda)-[a-z0-9-]{8,80}-v[1-9][0-9]*")
SHA = re.compile(r"[a-f0-9]{40}")
GROUPS = ("terminal", "reservation_only", "unknown", "unverified")
INT_TERMINAL = {"complete", "installed", "preflight_complete", "reconciled_read_only", "rolled_back"}
MATCH_TERMINAL = {
    "completed_read_only",
    "completed_read_only_common4_gap_matrix",
    "completed_read_only_coverage",
    "completed_read_only_current_audit",
    "completed_read_only_mass_current",
    "completed_read_only_samo_live30_persistence_reconcile",
    "completed_read_only_secondary_audit",
    "committed_verified",
    "terminal_day_changed_no_replay",
    "terminal_quota_stop_no_replay",
    "terminal_wrapper_timeout_salvaged_no_replay",
}
UNKNOWN = {"unknown", "unknown_no_replay", "rollback_failed_no_replay",
           "incomplete", "terminal_nonzero_no_replay"}


class ScanLimit(Exception):
    pass


class ScanBudget:
    def __init__(self):
        self.remaining = SCAN_LIMIT
        self.deadline = time.monotonic() + DURATION_LIMIT

    def check(self, size=0):
        if size > self.remaining or time.monotonic() > self.deadline:
            raise ScanLimit
        self.remaining -= size


def signature(info):
    return (info.st_dev, info.st_ino, info.st_mode, info.st_uid, info.st_nlink,
            info.st_size, info.st_mtime_ns, info.st_ctime_ns)


def owned(info):
    return info.st_uid == os.geteuid() and not info.st_mode & 0o022


@contextmanager
def directory(name, parent=None, *, private=True):
    fd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
    try:
        if private and not owned(os.fstat(fd)):
            raise ValueError("directory ownership")
        yield fd
    finally:
        os.close(fd)


def unique_fields(pairs):
    value = dict(pairs)
    if len(value) != len(pairs):
        raise ValueError("duplicate fields")
    return value


def document(folder, name, budget):
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=folder)
    except FileNotFoundError:
        return None, None
    with os.fdopen(fd, "rb") as stream:
        before = os.fstat(stream.fileno())
        if (not stat.S_ISREG(before.st_mode) or not owned(before)
                or before.st_nlink != 1 or not 0 < before.st_size <= FILE_LIMIT):
            raise ValueError("unsafe receipt")
        budget.check(before.st_size)
        raw = stream.read(before.st_size + 1)
        after = os.fstat(stream.fileno())
        if len(raw) != before.st_size or signature(before) != signature(after):
            raise ValueError("changed receipt")
    value = json.loads(raw, object_pairs_hook=unique_fields)
    if not isinstance(value, dict):
        raise ValueError("receipt schema")
    return value, (signature(before), hashlib.sha256(raw).hexdigest())


def int_status(operation, reservation, result):
    if (reservation.get("operation_id") != operation
            or not isinstance(reservation.get("source_sha"), str)
            or not SHA.fullmatch(reservation["source_sha"])
            or not isinstance(reservation.get("mode"), str) or not reservation["mode"]
            or type(reservation.get("reserved_at")) is not int or reservation["reserved_at"] < 1):
        return "unverified"
    if result is None:
        return "reservation_only"
    if any(result.get(k) != reservation[k] for k in ("operation_id", "source_sha", "mode")):
        return "unverified"
    return result_status(result.get("status"), INT_TERMINAL)


def result_status(state, terminal):
    if isinstance(state, str):
        if state in terminal:
            return "terminal"
        if state in UNKNOWN:
            return "unknown"
        if state.startswith("reserved"):
            return "reservation_only"
    return "unverified"


def match_status(operation, reservation, result, receipt, result_hash):
    state = reservation.get("state")
    if reservation.get("operation") != operation or not isinstance(state, str) or not state.startswith("reserved"):
        return "unverified"
    if result is None:
        return "reservation_only" if receipt is None else "unverified"
    identity = result.get("operation", result.get("operation_id"))
    if (identity != operation or receipt is None
            or receipt.get("result_sha256") != result_hash
            or ("operation" in receipt and receipt["operation"] != operation)):
        return "unverified"
    if "source_sha" in result and "source_sha" in reservation and result["source_sha"] != reservation["source_sha"]:
        return "unverified"
    return result_status(result.get("state"), MATCH_TERMINAL)


def operation(root, name, ledger, budget):
    pattern = INT_OPERATION if ledger == "int" else OPERATION
    if not pattern.fullmatch(name):
        return ("unverified",)
    try:
        with directory(name, root) as entry:
            before = signature(os.fstat(entry))
            reservation, reserve_proof = document(entry, "reservation.json", budget)
            result, result_proof = document(entry, "result.json", budget)
            if reservation is None:
                status = "unverified"
                receipt_proof = None
            elif ledger == "int":
                status = int_status(name, reservation, result)
                receipt_proof = None
            else:
                receipt, receipt_proof = document(entry, "receipt.json", budget)
                status = match_status(name, reservation, result, receipt, result_proof[1] if result_proof else None)
            if signature(os.fstat(entry)) != before:
                status = "unverified"
            return status, before, reserve_proof, result_proof, receipt_proof
    except (OSError, ValueError, RecursionError):
        return ("unverified",)


def scan_ledger(root, ledger, budget, entry_limit):
    before = signature(os.fstat(root))
    rows = {}
    limited = False
    try:
        with os.scandir(root) as entries:
            names = []
            for entry in entries:
                budget.check()
                # The signing directory has its own lifecycle and contains no INT operation receipt.
                if ledger == "int" and entry.name == "search3-signing":
                    continue
                if len(names) >= entry_limit:
                    raise ScanLimit
                names.append(entry.name)
        for name in sorted(names):
            budget.check()
            rows[name] = operation(root, name, ledger, budget)
    except ScanLimit:
        limited = True
    return True, limited or signature(os.fstat(root)) != before, before, rows


def read_ledger(home, ledger, budget, entry_limit):
    try:
        parts = LEDGERS[ledger]
        with directory(parts[0], home) as first:
            if len(parts) == 1:
                return scan_ledger(first, ledger, budget, entry_limit)
            with directory(parts[1], first) as root:
                return scan_ledger(root, ledger, budget, entry_limit)
    except (OSError, ValueError):
        return False, False, None, {}


def scan(home, entry_limit):
    budget = ScanBudget()
    try:
        with directory(home, private=False) as root:
            with directory("www", root, private=False) as www:
                with directory("anytoour.ru", www, private=False):
                    pass
            return {key: read_ledger(root, key, budget, entry_limit) for key in LEDGERS}
    except OSError:
        return {key: (False, False, None, {}) for key in LEDGERS}


def snapshot(home: Path, *, entry_limit=ENTRY_LIMIT):
    first = scan(home, entry_limit)
    second = scan(home, entry_limit)
    ledgers = {}
    for key, (available, limited, _, rows) in second.items():
        counts = Counter(row[0] for row in rows.values())
        ledgers[key] = {"available": available, "limited": limited, "entries": len(rows),
                        **{group: counts[group] for group in GROUPS}}
    coverage = "complete"
    if first != second:
        coverage = "drift"
    elif any(not v["available"] or v["limited"] or v["unverified"] for v in ledgers.values()):
        coverage = "incomplete"
    digest = None
    if coverage == "complete":
        encoded = json.dumps(second, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()
        digest = hashlib.sha256(encoded).hexdigest()
    return {"schema_version": 1, "coverage": coverage, "snapshot_sha256": digest, "ledgers": ledgers}


def main():
    if len(sys.argv) != 1:
        print("This command uses the authenticated executor account's fixed paths.", file=sys.stderr)
        return 2
    try:
        home = Path(pwd.getpwuid(os.geteuid()).pw_dir)
        report = snapshot(home)
    except KeyError:
        report = {"schema_version": 1, "coverage": "incomplete", "snapshot_sha256": None, "ledgers": {}}
    report["observed_at_utc"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    print(json.dumps(report, sort_keys=True))
    return 0 if report["coverage"] == "complete" else 2


if __name__ == "__main__":
    sys.exit(main())
