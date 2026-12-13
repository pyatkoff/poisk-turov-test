"""Time one standalone PRICE pass offline, without making a release decision.

Pipe one JSON object into python3 scripts/diagnostics/price_cycle_timing.py.
Use the NATIVE_SLOT_TERMINAL payload as "observer" and MONITOR_POST_FEED_RESULT
as "publisher". Supply both original payloads from trusted, reviewed attempts.
Alternatively, use --job-logs and pipe the two timestamped GitHub job logs
into stdin. Only selected root stage counters are reported. They may overlap.
Matching the receipt checks consistency, not authenticity or public delivery.
Exit 0 means measured (including failed and late passes), 2 means unknown.
"""
from datetime import datetime, timezone
import hashlib
import json
import re
import sys

LIMIT = 1800


def nonnegative_int(value):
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
            or nonnegative_int(observer["duration_seconds"]) != finish - start):
        raise ValueError

    # Only monitor_hook_standalone_receipt preserves collection_deadline
    # and sets a second deadline relative to PHP writer entry. A shared
    # window uses the same run_policy but cannot give us that entry time.
    deadline = nonnegative_int(receipt["collection_deadline"])
    writer = nonnegative_int(receipt["deadline"]) - LIMIT
    if (deadline != start + LIMIT or timestamp(observer["cycle_deadline"]) != deadline
            or finish >= deadline - 300 or not finish <= writer < finish + 600):
        raise ValueError

    # Use root duration, including recovery and promoted posts. The nested
    # nightly cycle can start later or refer to a previous recovery.
    duration = nonnegative_int(publisher["duration_seconds"])
    end = writer + duration
    status = publisher["result_status"]
    if (nonnegative_int(publisher["budget_seconds"]) != LIMIT
            or ("budget_overrun_seconds" in publisher
                and nonnegative_int(publisher["budget_overrun_seconds"]) != max(0, duration - LIMIT))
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


LOG_LINE_LIMIT = 2 * 1024 * 1024
LOG_TIME = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,9})?Z")
STAGES = (
    "runtime_validation", "journal_prepared_read", "journal_read", "writer_permit",
    "publication_order_read", "preflight_batch", "monitor_read", "route_feeds",
    "post_context", "route_provider", "post_edit", "feed_prepare", "feed_write",
    "feed_readback", "recovery_feed_readback", "promoted_posts",
)


def invalid_constant(_):
    raise ValueError


def job_logs(stream):
    records = {}
    logged = {}
    while raw := stream.readline(LOG_LINE_LIMIT + 1):
        if len(raw) > LOG_LINE_LIMIT:
            raise ValueError
        stamp, _, message = raw.decode("utf-8").partition(" ")
        for marker, role in (("NATIVE_SLOT_TERMINAL ", "observer"),
                             ("MONITOR_POST_FEED_RESULT=", "publisher")):
            if not message.startswith(marker):
                continue
            if role in records or not LOG_TIME.fullmatch(stamp):
                raise ValueError
            instant = datetime.strptime(stamp[:19], "%Y-%m-%dT%H:%M:%S")
            logged[role] = int(instant.replace(tzinfo=timezone.utc).timestamp())
            records[role] = json.loads(message[len(marker):], object_pairs_hook=unique,
                                       parse_constant=invalid_constant)

    publisher = records["publisher"]
    result = measure(records["observer"], publisher)
    # Treat even clock skew as unknown. Never infer durations from log timestamps.
    start = timestamp(records["observer"]["started_at"])
    finish = start + result["collection_seconds"]
    # The writer reads the observer line before it can start.
    if (not finish <= logged["observer"] <= finish + result["handoff_seconds"]
            or logged["publisher"] < start + result["processing_seconds"]):
        raise ValueError
    result["cycle_margin_at_writer_start_seconds"] = (
        LIMIT - result["collection_seconds"] - result["handoff_seconds"]
    )
    timings = publisher.get("timings_ms", {})
    if not isinstance(timings, dict):
        raise ValueError
    # Never sum these with phase_timings_ms, which can cover the same work.
    result["publisher_stages_ms"] = {
        name: nonnegative_int(timings[name]) for name in STAGES if name in timings
    } or None
    return result


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--job-logs"]:
            result = job_logs(sys.stdin.buffer)
        elif len(sys.argv) == 1:
            pair = json.load(sys.stdin, object_pairs_hook=unique, parse_constant=invalid_constant)
            result = measure(pair["observer"], pair["publisher"])
        else:
            raise ValueError
    except (KeyError, TypeError, ValueError, OverflowError, RecursionError):
        print("Missing or inconsistent standalone PRICE timing evidence", file=sys.stderr)
        sys.exit(2)
    print(json.dumps(result))
