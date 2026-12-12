"""Observe PRICE before advancing POISK main. Run with the full reviewed base SHA.

    python3 scripts/diagnostics/price_main_check.py <base-sha> [--follow ID ATTEMPT SHA EVENT]

Repeat --follow for writers_seen from a prior report. Each unique ID gets
one current run lookup, even if it disappeared from the latest page. A changed
attempt, contradictory observations or a non-success outcome returns 2.
A successful workflow does not prove delivery to either channel or XML.

Eight GETs plus one per followed ID. A truncated latest page costs four
more status GETs. At most two requests run concurrently. With consistent
status lists this covers a continuously active writer changing state once.
Repeated moves and delayed API updates can escape.
Uses authenticated gh GETs only. 1 = writer seen, 2 = incomplete or main moved,
0 = no active writer seen. No exit status grants permission to merge. Check prior
receipts and coordinate with the PRICE owner in #4709. The snapshot cannot
reserve main or exclude a new run after the last read.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
import re
import subprocess

REPO = "pyatkoff/poisk-turov-test"
WORKFLOW = 346454799
PATH = ".github/workflows/collect-anytour-tours.yml"
RUNS = f"actions/workflows/{WORKFLOW}/runs?per_page=100"
MAIN = "git/ref/heads/main"
ACTIVE = ("requested", "waiting", "pending", "queued", "in_progress")
WRITERS = {"schedule", "workflow_dispatch", "workflow_run"}
TERMINAL = {"success", "failure", "cancelled", "timed_out", "skipped", "neutral",
            "action_required", "stale", "startup_failure"}
VALIDATION_ONLY = {"push", "pull_request"}
READ_ERRORS = (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError)


def timestamp():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def read(endpoint):
    result = subprocess.run(
        ["gh", "api", "--hostname", "github.com", "--method", "GET",
         f"repos/{REPO}/{endpoint}"], capture_output=True, check=True, timeout=12)
    return json.loads(result.stdout)


def main_sha(data):
    obj = data["object"]
    if (data["ref"] != "refs/heads/main" or obj["type"] != "commit"
            or not re.fullmatch("[0-9a-f]{40}", obj["sha"])):
        raise ValueError
    return obj["sha"]


def summary(run):
    rid, attempt = run["id"], run["run_attempt"]
    event, state = run["event"], run["status"]
    if (type(rid) is not int or rid < 1 or type(attempt) is not int or attempt < 1
            or type(run["workflow_id"]) is not int or run["workflow_id"] != WORKFLOW or run["path"] != PATH
            or run["repository"]["full_name"] != REPO
            or not re.fullmatch("[0-9a-f]{40}", run["head_sha"])
            or event not in WRITERS | VALIDATION_ONLY
            or state not in (*ACTIVE, "completed")
            or (run["conclusion"] not in TERMINAL if state == "completed"
                else run["conclusion"] is not None)):
        raise ValueError
    return {key: run[key] for key in ("id", "run_attempt", "event", "head_sha", "status", "conclusion")}


def identity(item):
    return item["id"], item["run_attempt"], item["head_sha"], item["event"]


def remember_writer(item, writers):
    rid, attempt, _, event = identity(item)
    previous = writers.get((rid, attempt))
    if previous and identity(previous) != identity(item):
        raise ValueError
    if event in WRITERS and item["status"] != "completed":
        writers[rid, attempt] = {k: v for k, v in item.items() if k != "conclusion"}


def inspect_page(page, status, writers, recent, history=None):
    runs = page["workflow_runs"]
    count = page["total_count"]
    if type(count) is not int or count < 0 or not isinstance(runs, list):
        raise ValueError
    # Active queries must be exhaustive. The unfiltered page is only
    # a cross-check for transitions and a sample completed run, not proof of a receipt.
    complete = len(runs) <= 100 and len(runs) == (count if status else min(count, 100))
    seen = set()
    for run in runs:
        try:
            item = summary(run)
            remember_writer(item, writers)
            rid, _, _, event = identity(item)
            state = item["status"]
        except (KeyError, TypeError, ValueError):
            complete = False
            continue
        if rid in seen or (status and status != state):
            complete = False
        seen.add(rid)
        if history and rid in history:
            history[rid].append(item)
        if event in WRITERS and state == "completed" and not status and not recent:
            recent.update(item)
    if not complete:
        raise ValueError


def observe_pages(get, writers, recent, history, errors):
    # Only GETs run in parallel. Drain every result before the middle read,
    # and keep the first wave's sightings and errors across the second.
    with ThreadPoolExecutor(max_workers=2) as pool:
        def scan(prefix):
            pages = [(status, pool.submit(get, RUNS + "&status=" + status))
                     for status in ACTIVE[:-1]]
            for status, future in pages:
                try:
                    inspect_page(future.result(), status, writers, recent, history)
                except READ_ERRORS:
                    errors.append(prefix + status + "_unknown")

        scan("")
        try:
            inspect_page(get(RUNS + "&status=in_progress"), "in_progress", writers, recent, history)
        except READ_ERRORS:
            errors.append("in_progress_unknown")
        try:
            latest = get(RUNS)
            inspect_page(latest, None, writers, recent, history)
            if latest["total_count"] == len(latest["workflow_runs"]):
                return
        except READ_ERRORS:
            errors.append("latest_unknown")
            return  # Do not amplify a failed or rate-limited request.
        # A run outside the latest page might have moved from an unread
        # state to one already checked. If it moved before the middle
        # read, its new state must appear there or in this second wave.
        scan("repeat_")


def observe(expected, get=read, *, follow=()):
    tracked = {}
    for rid, attempt, sha, event in follow:
        if (type(rid) is not int or rid < 1 or type(attempt) is not int or attempt < 1
                or not isinstance(sha, str) or not re.fullmatch("[0-9a-f]{40}", sha)
                or not isinstance(event, str) or event not in WRITERS):
            raise ValueError
        ref = (rid, attempt, sha, event)
        if tracked.setdefault(rid, ref) != ref:
            raise ValueError
    history = {rid: [] for rid in tracked}
    writers, recent, errors = {}, {}, []
    report = {"started_at": timestamp(), "expected_main": expected}
    # Look for queueing first. Keep even transient sightings, including on
    # older SHAs. A newer main does not prove the previous writer stopped.
    if tracked:
        report["followed"] = []
    for step in ("before", "pages", *tracked, "after"):
        try:
            if step in tracked:
                # Query the current run, not /attempts/N which hides later reruns.
                item = summary(get(f"actions/runs/{step}"))
                if item["id"] != step or item["event"] not in WRITERS:
                    raise ValueError
                report["followed"].append(item)
                remember_writer(item, writers)
                if identity(item) != tracked[step] or any(
                        identity(old) != tracked[step] or (old["status"] == "completed" and old != item)
                        for old in history[step]):
                    errors.append(f"run_{step}_changed")
                elif item["status"] == "completed" and item["conclusion"] != "success":
                    errors.append(f"run_{step}_not_successful")
            elif step in ("before", "after"):
                report[step] = main_sha(get(MAIN))
                if report[step] != expected:
                    errors.append(step + "_main_differs")
            else:
                try:
                    observe_pages(get, writers, recent, history, errors)
                except RuntimeError:
                    # A worker may fail to start. Still follow known IDs and read main.
                    errors.append("pages_unknown")
        except READ_ERRORS:
            errors.append(f"run_{step}_unknown" if step in tracked else step + "_unknown")
    report.update(finished_at=timestamp(), writers_seen=list(writers.values()),
                  sample_completed_run=recent or None, problems=errors,
                  scope="observation_only_check_receipts_and_coordinate_in_4709")
    return report, 2 if errors else 1 if writers else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base")
    parser.add_argument("--follow", nargs=4, action="append", default=[],
                        metavar=("ID", "ATTEMPT", "SHA", "EVENT"))
    args = parser.parse_args()
    if not re.fullmatch("[0-9a-f]{40}", args.base):
        parser.error("expected full reviewed POISK main SHA")
    try:
        refs = [(int(rid), int(attempt), sha, event) for rid, attempt, sha, event in args.follow]
        result, code = observe(args.base, follow=refs)
    except ValueError:
        parser.error("expected consistent writer IDs, attempts, full SHAs and events")
    print(json.dumps(result, ensure_ascii=False))
    raise SystemExit(code)
