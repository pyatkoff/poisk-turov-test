"""Time one standalone PRICE pass offline, without making a release decision.

Pipe one JSON object into python3 scripts/diagnostics/price_cycle_timing.py.
Use the NATIVE_SLOT_TERMINAL payload as "observer" and MONITOR_POST_FEED_RESULT
as "publisher". Supply both original payloads from trusted, reviewed attempts.
Matching the receipt checks consistency, not authenticity or public delivery.
Exit 0 means measured (including failed and late passes), 2 means unknown.
"""
from datetime import datetime
import hashlib
import json
import re
import sys

LIMIT = 1800


def seconds(value):
    if type(value) is not int or value < 0:
        raise ValueError
    return value


def timestamp(value):
    instant = datetime.fromisoformat(value)
    if not value.endswith("+00:00") or instant.microsecond or instant.isoformat() != value:
        raise ValueError
    return int(instant.timestamp())


def measure(observer, publisher):
    if (publisher["mode"] != "existing_monitor_post_feed_hook"
            or publisher["run_policy"] != "native_timer_saved_monitor"):
        raise ValueError
    receipt = publisher["native_receipt"]
    start = timestamp(observer["started_at"])
    finish = timestamp(observer["finished_at"])
    identity = "native-top500:" + hashlib.sha256(observer["started_at"].encode()).hexdigest()
    digest = observer["original_sha256"]
    if (not re.fullmatch("[a-f0-9]{64}", digest) or receipt["receipt_sha256"] != digest
            or observer["collector_run_id"] != identity or receipt["collector_run_id"] != identity
            or observer["state"] not in ("collected", "partial")
            or receipt["collection_started_at"] != observer["started_at"]
            or receipt["finished_at"] != observer["finished_at"]
            or seconds(observer["duration_seconds"]) != finish - start):
        raise ValueError

    # Only monitor_hook_standalone_receipt preserves collection_deadline
    # and sets a second deadline relative to PHP writer entry. A shared
    # window uses the same run_policy but cannot give us that entry time.
    deadline = seconds(receipt["collection_deadline"])
    writer = seconds(receipt["deadline"]) - LIMIT
    if (deadline != start + LIMIT or timestamp(observer["cycle_deadline"]) != deadline
            or finish >= deadline - 300 or not finish <= writer < finish + 600):
        raise ValueError

    # Use root duration, including recovery and promoted posts. The nested
    # nightly cycle can start later or refer to a previous recovery.
    duration = seconds(publisher["duration_seconds"])
    end = writer + duration
    status = publisher["result_status"]
    if (seconds(publisher["budget_seconds"]) != LIMIT
            or ("budget_overrun_seconds" in publisher
                and seconds(publisher["budget_overrun_seconds"]) != max(0, duration - LIMIT))
            or status not in ("completed", "blocked", "partial", "skipped")
            or publisher["ok"] is not (status != "blocked")):
        raise ValueError
    return {
        "collection_status": observer["state"],
        "publisher_status": status,
        "collection_seconds": finish - start,
        "handoff_seconds": writer - finish,
        "publisher_seconds": duration,
        "publisher_overrun_seconds": max(0, duration - LIMIT),
        "processing_seconds": end - start,
        "processing_overrun_seconds": max(0, end - deadline),
        "public_availability_at": None,
    }


def unique(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError
    return obj


if __name__ == "__main__":
    try:
        pair = json.load(sys.stdin, object_pairs_hook=unique)
        result = measure(pair["observer"], pair["publisher"])
    except (KeyError, TypeError, ValueError, OverflowError, RecursionError):
        print("Missing or inconsistent standalone PRICE timing evidence", file=sys.stderr)
        sys.exit(2)
    print(json.dumps(result))
