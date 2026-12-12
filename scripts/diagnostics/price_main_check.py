"""Observe PRICE before advancing POISK main. Run with the full reviewed base SHA.

    python3 scripts/diagnostics/price_main_check.py <base-sha>

Uses authenticated gh GETs only. 1 = writer seen, 2 = incomplete or main moved,
0 = no active writer seen. No exit status grants permission to merge. Check prior
receipts and coordinate with the PRICE owner in #4709. The snapshot cannot
reserve main or exclude a new run after the last read.
"""
import argparse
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


def inspect_page(page, status, writers, recent):
    runs = page["workflow_runs"]
    count = page["total_count"]
    if type(count) is not int or count < 0 or not isinstance(runs, list):
        raise ValueError
    # Active queries must be exhaustive. The final unfiltered page is only
    # a cross-check for transitions and a sample completed run, not proof of a receipt.
    complete = len(runs) <= 100 and len(runs) == (count if status else min(count, 100))
    seen = set()
    for run in runs:
        try:
            rid, attempt = run["id"], run["run_attempt"]
            event, state = run["event"], run["status"]
            if (type(rid) is not int or rid < 1 or type(attempt) is not int or attempt < 1
                    or run["workflow_id"] != WORKFLOW or run["path"] != PATH
                    or run["repository"]["full_name"] != REPO
                    or not re.fullmatch("[0-9a-f]{40}", run["head_sha"])
                    or event not in WRITERS | VALIDATION_ONLY
                    or state not in (*ACTIVE, "completed")
                    or (run["conclusion"] not in TERMINAL if state == "completed"
                        else run["conclusion"] is not None)):
                raise ValueError
        except (KeyError, TypeError, ValueError):
            complete = False
            continue
        if rid in seen or (status and status != state):
            complete = False
        seen.add(rid)
        if event in WRITERS:
            item = {k: run[k] for k in ("id", "run_attempt", "event", "head_sha", "status")}
            if state != "completed":
                writers[rid, attempt] = item
            elif not status and not recent:
                recent.update(item, conclusion=run["conclusion"])
    if not complete:
        raise ValueError


def observe(expected, get=read):
    writers, recent, errors = {}, {}, []
    report = {"started_at": timestamp(), "expected_main": expected}
    # Look for queueing first. Keep even transient sightings, including on
    # older SHAs. A newer main does not prove the previous writer stopped.
    for step in ("before", *ACTIVE, "latest", "after"):
        try:
            if step in ("before", "after"):
                report[step] = main_sha(get(MAIN))
                if report[step] != expected:
                    errors.append(step + "_main_differs")
            else:
                status = None if step == "latest" else step
                url = RUNS + ("&status=" + status if status else "")
                inspect_page(get(url), status, writers, recent)
        except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError):
            errors.append(step + "_unknown")
    report.update(finished_at=timestamp(), writers_seen=list(writers.values()),
                  sample_completed_run=recent or None, problems=errors,
                  scope="observation_only_check_receipts_and_coordinate_in_4709")
    return report, 2 if errors else 1 if writers else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base")
    args = parser.parse_args()
    if not re.fullmatch("[0-9a-f]{40}", args.base):
        parser.error("expected full reviewed POISK main SHA")
    result, code = observe(args.base)
    print(json.dumps(result, ensure_ascii=False))
    raise SystemExit(code)
