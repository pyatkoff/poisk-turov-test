"""Time one standalone PRICE pass offline, without making a release decision.

Pipe one JSON object into python3 scripts/diagnostics/price_cycle_timing.py.
Use the NATIVE_SLOT_TERMINAL payload as "observer" and MONITOR_POST_FEED_RESULT
as "publisher". Supply both original payloads from trusted, reviewed attempts.
Alternatively, use --job-logs and pipe the two timestamped GitHub job logs
into stdin. Only selected root stage counters are reported. They may overlap.
Use --job-profile on the same logs for workload counts and the breakdown
inside promoted_posts. Missing counters are unknown, not zero. The promoted
breakdown is already included in the parent, never add it to root stages.
The hook defaults missing nested timers to zero, so only positive nested
durations are shown. Counts describe work, not unique edits, retries or proof of delivery.
When the hook reports a journal lookup, --job-profile includes its outcome.
For a completed fallback read the estimate subtracts only that read from
processing time, holding all other work fixed. It cannot identify the cause
of a miss or predict delivery. Root times have one-second granularity.
Use --job-budget for the same profile plus two optimistic, signed margins.
One omits handoff only. The other retains only collection and the primary
post_edit timer (including failed attempts), omitting all remaining work.
A missing or zero edit timer gives null. Margins use reported, rounded
durations. Positive headroom cannot establish feasibility or availability.
Use --job-readback only for a blocked promoted original readback. It lists
the publication and hotel IDs, platform and unresolved outcomes from that
attempt. It cannot verify delivery, identify a sent version or authorize edits.
For --startup, merge the first attempt REST jobs page with its run object
under "run". Measures job creation to start as queue time, regardless of cause.
--startup-steps also partitions validation and preparation by known workflow
steps. Skipped steps are null. Other steps and gaps stay in the job remainder.
The Publish step starts before writer entry. These nested timings must not
be added to the handoff. No observer or publisher is inferred from this page.
Matching the receipt checks consistency, not authenticity or public delivery.
Exit 0 means measured (including failed and late passes), 2 means unknown.
"""
from collections import Counter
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


def journal_profile(publisher, timings, processing_seconds):
    # Native lookup and fallback are sequential. The lookup describes the
    # writer's current cache, never the earlier preparation process or its exit.
    lookup = publisher["journal_preparation"]
    if lookup not in ("hit", "miss") or (lookup == "miss") != ("journal_read" in timings):
        raise ValueError
    lookup_ms = nonnegative_int(timings["journal_prepared_read"])
    full_ms = nonnegative_int(timings.get("journal_read", 0))
    # The root clock uses whole seconds. Individual timers round milliseconds.
    if lookup_ms + full_ms > (publisher["duration_seconds"] + 1) * 1000:
        raise ValueError
    report = {"lookup": lookup, "bytes": None, "lines": None, "estimated_overrun_without_full_read_ms": None}
    # A failing read also records its timer in finally, before a pin exists.
    if "journal_read" not in publisher:
        if publisher["result_status"] != "blocked":
            raise ValueError
        return report
    pin = publisher["journal_read"]
    size, lines = nonnegative_int(pin["bytes"]), nonnegative_int(pin["lines"])
    if (not re.fullmatch("[a-f0-9]{64}", pin["sha256"]) or lines > size or bool(size) != bool(lines)
            or (not size and pin["sha256"] != hashlib.sha256(b"").hexdigest())):
        raise ValueError
    report.update(bytes=size, lines=lines)
    if lookup == "miss":
        report["estimated_overrun_without_full_read_ms"] = max(0, (processing_seconds - LIMIT) * 1000 - full_ms)
    return report


def publisher_profile(publisher, timings):
    counts = {key: nonnegative_int(publisher[key])
              for key in ("snapshot_reads", "provider_confirmed_pairs",
                          "feed_write_batches", "verified_feed_batches")
              if key in publisher}
    phases = publisher.get("phase_timings_ms", {})
    if not isinstance(phases, dict):
        raise ValueError
    nested = {}
    if "promoted" in phases:
        promoted = phases["promoted"]
        if (not isinstance(promoted, dict)
                or nonnegative_int(promoted["total_ms"]) != timings["promoted_posts"]):
            raise ValueError
        # This hook combines provider write and readback. Do not infer an edit
        # duration from the remainder or copy the primary provider timer.
        # hook_phase_metrics also emits zero for uninstrumented stages.
        for key in ("preflight_batch_ms", "admission_check_ms", "feed_write_and_verify_ms"):
            if key in promoted and nonnegative_int(promoted[key]) > 0:
                nested[key] = promoted[key]
    return {"publisher_counts": counts or None, "promoted_stages_ms": nested or None}


def promoted_readback(publisher):
    """Select unresolved originals from one blocked hook. Never infer a retry."""
    posts = publisher["promoted_posts"]
    rows = posts["rows"]
    if (publisher["result_status"] != "blocked"
            or publisher["error"] != "hook_promoted_original_readback_required"
            or posts["status"] != "requires_original_receipt"
            or not isinstance(rows, list) or nonnegative_int(posts["reported_posts"]) != len(rows)):
        raise ValueError

    # The hook counts the outer result only. A window stop can mask a prior
    # unresolved edit, which the writer records separately on the last row.
    pending = "provider_verified_public_pending"
    unresolved = ("unknown_after_write", pending)
    verified = ("updated", "already_current", "previous_edit_reconciled")
    closed = "window_closed_before_write"
    publications, targets = set(), set()
    fields = ("hotel", "publication", "platform", "result", "pending_result")
    required = []
    counts = Counter()
    for index, row in enumerate(rows):
        publication = nonnegative_int(row["publication"])
        hotel, platform = nonnegative_int(row["hotel"]), row["platform"]
        target = (hotel, platform)
        if (not publication or not hotel or platform not in ("max", "telegram")
                or publication in publications or target in targets):
            raise ValueError
        publications.add(publication)
        targets.add(target)
        result = row["result"]
        if result not in verified + unresolved + ("held_before_write", closed):
            raise ValueError
        counts[result] += 1
        if result in verified:
            if row["public_verified"] is not True:
                raise ValueError
        elif "public_verified" in row and (
                result != pending or row["public_verified"] is not False):
            raise ValueError
        if result == closed and index != len(rows) - 1:
            raise ValueError
        # A prior unknown write stops immediately, before any window check.
        if "pending_result" in row and (result != closed or row["pending_result"] != pending):
            raise ValueError
        if result in unresolved or "pending_result" in row:
            required.append({key: row[key] for key in fields if key in row})

    outcomes = posts["outcomes"]
    stop = posts["window_stop"]
    if (not required or not isinstance(outcomes, dict)
            or any(not nonnegative_int(value) for value in outcomes.values()) or outcomes != counts
            or (closed in counts and (not isinstance(stop, str) or not stop or rows[-1]["reason"] != stop))
            or (closed not in counts and stop is not None)):
        raise ValueError
    return required


def cycle_budget(result, publisher, timings):
    # The collector completes before entry to this standalone writer. Compare
    # it with ONE root stage only. The primary phase repeats the same timer.
    available = LIMIT - result["collection_seconds"]
    primary = publisher.get("phase_timings_ms", {}).get("primary", {})
    if not isinstance(primary, dict):
        raise ValueError
    edit = nonnegative_int(timings.get("post_edit", 0))
    if "provider_edit_ms" in primary and nonnegative_int(primary["provider_edit_ms"]) != edit:
        raise ValueError
    # Root duration is recorded in whole seconds, stage samples in rounded ms.
    if edit > (result["publisher_seconds"] + 1) * 1000:
        raise ValueError
    return {
        "limit_seconds": LIMIT,
        "margin_without_handoff_seconds": available - result["publisher_seconds"],
        "available_after_collection_ms": available * 1000,
        "margin_after_collection_and_post_edit_ms": available * 1000 - edit if edit else None,
    }


def job_logs(stream, *, profile=False, readback=False, budget=False):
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
    if readback:
        result["promoted_readback_required"] = promoted_readback(publisher)
    if profile or budget:
        result.update(publisher_profile(publisher, timings))
        if "journal_preparation" in publisher:
            result["journal"] = journal_profile(publisher, timings, result["processing_seconds"])
    if budget:
        result["budget"] = cycle_budget(result, publisher, timings)
    return result


def github_time(value):
    if not isinstance(value, str) or not value.endswith("Z"):
        raise ValueError
    return timestamp(value[:-1] + "+00:00")


def checked_prefix(steps, size):
    # Post-action numbers can jump. Only the workflow prefix is contiguous.
    numbers = [nonnegative_int(step["number"]) for step in steps]
    if numbers[:size] != list(range(1, size + 1)) or numbers != sorted(set(numbers)):
        raise ValueError


def check_running_or_finished(item, start):
    if item["status"] == "in_progress" and item["conclusion"] is None and item["completed_at"] is None:
        return None
    if item["status"] == "completed" and item["conclusion"] in ("success", "failure", "timed_out"):
        end = github_time(item["completed_at"])
        if end >= start:
            return end
    raise ValueError


def longest_step(steps, start, end):
    # GitHub lists steps in execution order. Exclude setup gaps from each
    # duration but leave them in the enclosing job's elapsed time.
    longest = None
    for step in steps:
        if step["status"] != "completed":
            raise ValueError
        if step["conclusion"] == "skipped":
            continue
        begin = github_time(step["started_at"])
        finish = github_time(step["completed_at"])
        if step["conclusion"] != "success" or not start <= begin <= finish <= end:
            raise ValueError
        start = finish
        longest = max(longest or 0, finish - begin)
    if longest is None:
        raise ValueError
    return longest


# Report only known roles, never arbitrary step names from a job log.
VALIDATE = {
    "setup": "Set up job",
    "reuse_lookup": "Read the original validation of this exact main revision",
    "main_checkout": "Run actions/checkout@v4",
    "local_checkout": "Exact reviewed LOCAL observation hook",
    "local_contract": "Validate the installed LOCAL and PRICE observation contract",
    "callback_checkout": "Exact existing post and feed publisher callback",
    "top500_validation": "Validate daily freshness and full-month TOP500 coverage",
}
PREPARE = {
    "setup": "Set up job",
    "receipt_selection": "Select a current PRICE receipt",
    "callback_checkout": "Exact existing post and feed publisher callback",
    "bundle": "Bundle the reviewed existing publisher callback",
    "connection_setup": "Prepare unchanged server connection and host pin",
}


def breakdown(steps, roles, elapsed):
    # startup() has already checked step numbers, status, order and time bounds.
    names = [step["name"] for step in steps]
    if names[:len(roles)] != list(roles.values()) or any(name in roles.values() for name in names[len(roles):]):
        raise ValueError
    seconds = {}
    for role, step in zip(roles, steps):
        seconds[role] = (None if step["conclusion"] == "skipped" else
                         github_time(step["completed_at"]) - github_time(step["started_at"]))
    seconds["other_and_gaps"] = elapsed - sum(value for value in seconds.values() if value is not None)
    return seconds


def startup(data, *, detailed=False):
    run, jobs = data["run"], data["jobs"]
    if (run["event"] != "workflow_run" or run["head_branch"] != "main"
            or nonnegative_int(run["workflow_id"]) != 346454799
            or run["path"] != ".github/workflows/collect-anytour-tours.yml"
            or not re.fullmatch("[0-9a-f]{40}", run["head_sha"])
            or not nonnegative_int(run["id"]) or nonnegative_int(run["run_attempt"]) != 1
            or nonnegative_int(data["total_count"]) != 2 or len(jobs) != 2):
        raise ValueError
    by_name = {}
    for job in jobs:
        if (nonnegative_int(job["run_id"]) != run["id"] or not nonnegative_int(job["id"])
                or nonnegative_int(job["run_attempt"]) != run["run_attempt"]
                or job["head_sha"] != run["head_sha"] or not isinstance(job["steps"], list)):
            raise ValueError
        by_name[job["name"]] = job
    check, production = by_name["validate"], by_name["collect-production"]
    if (check["id"] == production["id"] or check["status"] != "completed"
            or check["conclusion"] != "success"):
        raise ValueError
    checked_prefix(check["steps"], 7)
    # Validation steps 3–7 share the same reuse condition. A partial
    # group cannot establish the longest step for this workflow.
    if len({s["conclusion"] for s in check["steps"][2:7]}) != 1:
        raise ValueError
    if any(s["conclusion"] != "success" for s in check["steps"][:2]):
        raise ValueError
    steps = production["steps"]
    checked_prefix(steps, 6)
    index, = (i for i, step in enumerate(steps)
              if step["name"] == "Publish only from the verified native TOP500 receipt")
    publish = steps[index]
    if index != 5 or any(s["conclusion"] != "success" for s in steps[:index]):
        raise ValueError

    created = github_time(run["created_at"])
    queued = github_time(check["created_at"])
    start = github_time(check["started_at"])
    end = github_time(check["completed_at"])
    next_queued = github_time(production["created_at"])
    next_start = github_time(production["started_at"])
    boundary = github_time(publish["started_at"])
    if not created <= queued <= start <= end <= next_queued <= next_start <= boundary:
        raise ValueError
    publish_end = check_running_or_finished(publish, boundary)
    job_end = check_running_or_finished(production, next_start)
    if job_end is not None and (publish_end is None or publish_end > job_end):
        raise ValueError
    report = {
        "run_id": run["id"], "run_attempt": run["run_attempt"],
        "validate_job_id": check["id"], "production_job_id": production["id"],
        "before_validate_job_seconds": queued - created,
        "validate_queue_seconds": start - queued,
        "validate_seconds": end - start,
        "between_jobs_seconds": next_queued - end,
        "production_queue_seconds": next_start - next_queued,
        "preparation_seconds": boundary - next_start,
        "run_to_publish_step_seconds": boundary - created,
        "longest_validate_step_seconds": longest_step(check["steps"], start, end),
        "longest_preparation_step_seconds": longest_step(steps[:index], next_start, boundary),
        "public_availability_at": None,
    }
    if detailed:
        report["validate_step_seconds"] = breakdown(check["steps"], VALIDATE, end - start)
        report["preparation_step_seconds"] = breakdown(steps[:index], PREPARE, boundary - next_start)
    return report


if __name__ == "__main__":
    try:
        if sys.argv[1:] in (["--job-logs"], ["--job-profile"], ["--job-budget"], ["--job-readback"]):
            result = job_logs(sys.stdin.buffer, profile=sys.argv[1] == "--job-profile",
                              readback=sys.argv[1] == "--job-readback", budget=sys.argv[1] == "--job-budget")
        elif sys.argv[1:] in (["--startup"], ["--startup-steps"]):
            data = json.load(sys.stdin, object_pairs_hook=unique, parse_constant=invalid_constant)
            result = startup(data, detailed=sys.argv[1] == "--startup-steps")
        elif len(sys.argv) == 1:
            pair = json.load(sys.stdin, object_pairs_hook=unique, parse_constant=invalid_constant)
            result = measure(pair["observer"], pair["publisher"])
        else:
            raise ValueError
    except (KeyError, TypeError, ValueError, OverflowError, RecursionError):
        print("Missing or inconsistent standalone PRICE timing evidence", file=sys.stderr)
        sys.exit(2)
    print(json.dumps(result))
