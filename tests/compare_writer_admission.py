#!/usr/bin/env python3
"""Compare read-only decisions from saved pairs or exact original GitHub jobs.

The caller supplies independently approved pins and verifies what the input
digests cover. This tool never contacts either runtime or grants authority.
"""
import argparse
import json
import re
import subprocess
from datetime import datetime
from decimal import Decimal
from pathlib import Path


SCENARIOS = {
    "free_lock": ("live", "allow", "allow"),
    "busy_lock": ("isolated", "deny", "deny"),
    "migration": ("isolated", "deny", "deny"),
    "dependency_changed": ("isolated", "deny", "deny"),
    "permission_revoked": ("isolated", "deny", "deny"),
    "unrelated_app_ci": ("live", None, "allow"),
}
EXPECTED_REASON = {
    "busy_lock": "busy_lock",
    "migration": "migration",
    "dependency_changed": "dependency_changed",
    "permission_revoked": "permission_revoked",
}
FINGERPRINTS = {
    "app_sha": 40,
    "app_receipt_sha256": 64,
    "permit_input_sha256": 64,
    "lock_snapshot_sha256": 64,
    "dependency_input_sha256": 64,
}
EFFECTS = {"production_writes", "provider_calls", "permit_consumptions"}
PHASES = {"app_actions_wait_ms", "admission_check_ms"}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def validate_decision(record, writer, scenario, mode):
    require(type(record) is dict, "invalid_decision")
    require((record.get("writer"), record.get("scenario"), record.get("mode")) ==
            (writer, scenario, mode), "decision_scope_mismatch")
    require(record.get("read_only") is True, "read_only_unconfirmed")
    source = record.get("source", {})
    require(type(source) is dict and source.get("kind") == "native_admission"
            and all(type(source.get(key)) is int and source[key] > 0
                    for key in ("run_id", "job_id")), "native_origin_unconfirmed")
    snapshot = record.get("snapshot", {})
    require(type(snapshot) is dict and set(snapshot) == set(FINGERPRINTS) and
            all(isinstance(snapshot[key], str) and
                re.fullmatch(r"[a-f0-9]{" + str(length) + "}", snapshot[key])
                for key, length in FINGERPRINTS.items()), "snapshot_unconfirmed")
    effects = record.get("effects", {})
    require(type(effects) is dict and set(effects) == EFFECTS and
            all(type(value) is int and value == 0 for value in effects.values()),
            "side_effects_unconfirmed")
    phases = record.get("phases_ms", {})
    require(type(phases) is dict and set(phases) == PHASES and
            all(type(value) is int and value >= 0 for value in phases.values()),
            "invalid_phase_duration")
    return snapshot


def compare_pairs(pairs):
    require(type(pairs) is list, "invalid_pairs")
    expected = {(writer, scenario) for writer in ("PRICE", "CONTENT") for scenario in SCENARIOS}
    seen = set()
    report = []
    for pair in pairs:
        require(type(pair) is dict and set(pair) == {"writer", "scenario", "old", "receipt"},
                "invalid_pair")
        writer, scenario = pair["writer"], pair["scenario"]
        require(type(writer) is str and type(scenario) is str
                and (writer, scenario) in expected - seen, "missing_or_duplicate_scenario")
        seen.add((writer, scenario))
        old, receipt = pair["old"], pair["receipt"]
        mode, old_decision, new_decision = SCENARIOS[scenario]
        old_snapshot = validate_decision(old, writer, scenario, mode)
        new_snapshot = validate_decision(receipt, writer, scenario, mode)
        require(old_snapshot == new_snapshot, "decision_inputs_differ")
        require(receipt.get("decision") == new_decision and
                (old.get("decision") == old_decision if old_decision is not None
                 else old.get("decision") in ("allow", "wait")), "unexpected_decision")
        if scenario in EXPECTED_REASON:
            reason = EXPECTED_REASON[scenario]
            require(old.get("reason") == reason, "old_reason_mismatch")
            if new_decision == "deny":
                require(receipt.get("reason") == reason, "protective_reason_mismatch")
        if scenario == "unrelated_app_ci":
            ci_run = old.get("unrelated_app_ci_run_id")
            require(type(ci_run) is int and ci_run > 0
                    and ci_run == receipt.get("unrelated_app_ci_run_id"),
                    "unrelated_ci_unconfirmed")
            require(receipt["phases_ms"]["app_actions_wait_ms"] == 0, "unrelated_wait_not_removed")
            if old["decision"] == "wait":
                require(old.get("reason") == "unrelated_app_actions"
                        and old["phases_ms"]["app_actions_wait_ms"] > 0, "old_wait_unconfirmed")
        report.append({
            "writer": writer,
            "scenario": scenario,
            "old_source": old["source"],
            "receipt_source": receipt["source"],
            "snapshot": old_snapshot,
            "unrelated_app_ci_run_id": old.get("unrelated_app_ci_run_id"),
            "old_ms": old["phases_ms"],
            "receipt_ms": receipt["phases_ms"],
        })
    require(seen == expected, "missing_or_duplicate_scenario")
    return sorted(report, key=lambda row: (row["writer"], row["scenario"]))


def unique_fields(items):
    result = {}
    for key, value in items:
        require(key not in result, "duplicate_field")
        result[key] = value
    return result



ORIGIN_FIELDS = {"writer", "repository", "workflow_path", "event", "head_sha",
                 "run_id", "job_id", "job_name", "owner_id"}
LINE = re.compile(
    r"(?P<timestamp>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)"
    r" WRITER_ADMISSION_DECISION (?P<frame>.+)"
)
REPOSITORIES = {"pyatkoff/max-search-bot", "pyatkoff/poisk-turov-test"}


def gh_get(path):
    return subprocess.check_output(["gh", "api", "--method", "GET", path],
                                   text=True, timeout=30, stderr=subprocess.DEVNULL)


def read_native_job(pin, get):
    repo, run_id, job_id = (pin[key] for key in ("repository", "run_id", "job_id"))
    root = f"repos/{repo}/actions/runs/{run_id}"
    run = json.loads(get(root), object_pairs_hook=unique_fields)
    require(run.get("id") == run_id and run.get("path") == pin["workflow_path"]
            and run.get("event") == pin["event"] and run.get("head_sha") == pin["head_sha"]
            and run.get("status") == "completed" and run.get("conclusion") == "success"
            and run.get("run_attempt") == 1
            and all(run.get(key, {}).get("full_name") == repo for key in ("repository", "head_repository"))
            and all(run.get(key, {}).get("id") == pin["owner_id"] for key in ("actor", "triggering_actor")),
            "native_run_identity")
    response = json.loads(get(root + "/attempts/1/jobs?per_page=100"), object_pairs_hook=unique_fields)
    jobs = response["jobs"]
    candidates = [job for job in jobs if job.get("id") == job_id]
    require(response.get("total_count") == len(jobs) and len(candidates) == 1,
            "native_job_inventory")
    job = candidates[0]
    require(job.get("run_id") == run_id and job.get("run_attempt") == 1
            and job.get("head_sha") == pin["head_sha"] and job.get("name") == pin["job_name"]
            and job.get("status") == "completed" and job.get("conclusion") == "success",
            "native_job_identity")
    return get(f"repos/{repo}/actions/jobs/{job_id}/logs")


def index_pins(pins):
    require(type(pins) is list, "native_pins_invalid")
    indexed = {}
    for pin in pins:
        require(type(pin) is dict and set(pin) == ORIGIN_FIELDS
                and all(type(pin[key]) is int and pin[key] > 0 for key in ("run_id", "job_id", "owner_id"))
                and all(isinstance(pin[key], str) for key in ORIGIN_FIELDS - {"run_id", "job_id", "owner_id"})
                and pin["writer"] in ("PRICE", "CONTENT")
                and pin["repository"] in REPOSITORIES
                and re.fullmatch(r"[a-f0-9]{40}", pin["head_sha"])
                and re.fullmatch(r"\.github/workflows/[a-zA-Z0-9_-]+\.ya?ml", pin["workflow_path"])
                and pin["event"] in ("workflow_dispatch", "push") and bool(pin["job_name"]),
                "native_pin_invalid")
        key = pin["writer"], pin["run_id"], pin["job_id"]
        require(key not in indexed, "native_pin_scope")
        indexed[key] = pin
    require(len({(pin["repository"], pin["job_id"]) for pin in pins}) == len(pins),
            "native_pin_scope")
    return indexed


def original_decisions(pin, get):
    records = {}
    for line in read_native_job(pin, get).splitlines():
        match = LINE.fullmatch(line)
        if not match:
            continue
        frame = json.loads(match["frame"], object_pairs_hook=unique_fields)
        require(type(frame) is dict and set(frame) == {"side", "decision"}
                and frame["side"] in ("old", "receipt") and type(frame["decision"]) is dict,
                "native_frame_shape")
        record = frame["decision"]
        scenario = record.get("scenario")
        require(type(scenario) is str and scenario in SCENARIOS, "native_frame_shape")
        validate_decision(record, pin["writer"], scenario, SCENARIOS[scenario][0])
        require((record["source"]["run_id"], record["source"]["job_id"]) ==
                (pin["run_id"], pin["job_id"]), "native_decision_origin")
        key = scenario, frame["side"]
        require(key not in records, "native_decision_not_exact")
        records[key] = record, {**pin, "logged_at": match["timestamp"]}
    require(bool(records), "native_decisions_missing")
    return records


def bind_original_logs(pairs, pins, get=gh_get):
    """Match supplied decisions to independently pinned original GitHub job logs."""
    wanted = {}
    for pair in pairs:
        for side in ("old", "receipt"):
            decision = pair[side]
            src = decision["source"]
            key = pair["writer"], src["run_id"], src["job_id"]
            wanted.setdefault(key, {})[(pair["scenario"], side)] = decision
    indexed = index_pins(pins)
    require(indexed.keys() <= wanted.keys(), "native_pin_scope")
    require(indexed.keys() == wanted.keys(), "native_pins_missing")
    evidence = {}
    for key, pin in indexed.items():
        found = original_decisions(pin, get)
        expected = wanted[key]
        require(found.keys() <= expected.keys(), "native_decision_not_exact")
        require(found.keys() == expected.keys(), "native_decisions_missing")
        for identity, (record, origin) in found.items():
            require(json.dumps(record, sort_keys=True) == json.dumps(expected[identity], sort_keys=True),
                    "native_decision_not_exact")
            scenario, side = identity
            evidence[pin["writer"], scenario, side] = origin
    return evidence


def collect_original_pairs(pins, get=gh_get):
    indexed = index_pins(pins)
    require({pin["writer"] for pin in indexed.values()} == {"PRICE", "CONTENT"}, "native_pins_missing")
    pairs = {}
    evidence = {}
    for pin in indexed.values():
        writer = pin["writer"]
        for (scenario, side), (decision, origin) in original_decisions(pin, get).items():
            pair = pairs.setdefault((writer, scenario), {"writer": writer, "scenario": scenario})
            require(side not in pair, "native_decision_not_exact")
            pair[side] = decision
            evidence[writer, scenario, side] = origin
    require(all("old" in pair and "receipt" in pair for pair in pairs.values()), "native_decisions_missing")
    return list(pairs.values()), evidence


def utc_instant(value):
    match = re.fullmatch(r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?Z", value or "")
    require(match is not None, "invalid_ci_overlap_timestamp")
    return datetime.fromisoformat(match[1]), Decimal(match[2] or "0")


def original_app_pr_jobs(run_id, get):
    repo = "pyatkoff/max-search-bot"
    root = f"repos/{repo}/actions/runs/{run_id}"
    run = json.loads(get(root), object_pairs_hook=unique_fields)
    require(run.get("id") == run_id and run.get("event") == "pull_request"
            and run.get("status") == "completed" and run.get("run_attempt") == 1
            and all(run.get(key, {}).get("full_name") == repo for key in ("repository", "head_repository"))
            and re.fullmatch(r"[a-f0-9]{40}", run.get("head_sha", ""))
            and re.fullmatch(r"\.github/workflows/[a-zA-Z0-9_-]+\.ya?ml", run.get("path", "")),
            "app_pr_ci_run_unconfirmed")
    inventory = json.loads(get(root + "/attempts/1/jobs?per_page=100"), object_pairs_hook=unique_fields)
    jobs = inventory["jobs"]
    require(inventory.get("total_count") == len(jobs)
            and len({job.get("id") for job in jobs}) == len(jobs)
            and all(type(job.get("id")) is int and job["id"] > 0
                    and job.get("run_id") == run_id and job.get("run_attempt") == 1
                    and job.get("head_sha") == run["head_sha"] and job.get("status") == "completed"
                    for job in jobs), "app_pr_ci_jobs_unconfirmed")
    ran = [job for job in jobs if job.get("conclusion") in ("success", "failure")]
    return {key: run[key] for key in ("id", "path", "head_sha", "run_attempt")}, ran


def verify_app_ci_overlap(rows, evidence, get):
    """Verify timing only. Workflow isolation remains part of the admission evidence."""
    app_runs = {}
    for row in rows:
        if row["scenario"] != "unrelated_app_ci":
            continue
        run_id = row["unrelated_app_ci_run_id"]
        if run_id not in app_runs:
            app_runs[run_id] = original_app_pr_jobs(run_id, get)
        run, jobs = app_runs[run_id]
        matched = {}
        for side in ("old", "receipt"):
            logged_at = evidence[row["writer"], row["scenario"], side]["logged_at"]
            stamp = utc_instant(logged_at)
            matched[side] = {
                "decision_logged_at": logged_at,
                "jobs": [
                    {key: job[key] for key in ("id", "name", "started_at", "completed_at")}
                    for job in jobs
                    if utc_instant(job["started_at"]) < stamp < utc_instant(job["completed_at"])
                ],
            }
        require(bool(matched["receipt"]["jobs"]), "receipt_decision_did_not_overlap_app_pr_job")
        row["original_app_pr_overlap"] = {"run": run, **matched}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pairs", type=Path, nargs="?", help="saved pairs to compare")
    parser.add_argument("--native-origin-pins", type=Path,
                        help="independently approved exact GitHub job pins; fetches only original job evidence")
    parser.add_argument("--collect-native", action="store_true",
                        help="read pairs directly from the jobs in --native-origin-pins")
    parser.add_argument("--verify-app-ci-overlap", action="store_true",
                        help="verify actual APP PR job overlap for the original receipt decisions")
    args = parser.parse_args()
    if args.collect_native and (not args.native_origin_pins or args.pairs):
        parser.error("--collect-native requires --native-origin-pins and no saved pairs")
    if not args.collect_native and not args.pairs:
        parser.error("supply saved pairs or --collect-native")
    if args.verify_app_ci_overlap and not args.native_origin_pins:
        parser.error("--verify-app-ci-overlap requires --native-origin-pins")
    try:
        pins = None
        if args.native_origin_pins:
            pins = json.loads(args.native_origin_pins.read_text(), object_pairs_hook=unique_fields)
        evidence = {}
        if args.collect_native:
            pairs, evidence = collect_original_pairs(pins)
        else:
            pairs = json.loads(args.pairs.read_text(), object_pairs_hook=unique_fields)
        result = compare_pairs(pairs)
        if args.native_origin_pins and not args.collect_native:
            evidence = bind_original_logs(pairs, pins)
        if evidence:
            for row in result:
                row["original_evidence"] = {
                    side: evidence[row["writer"], row["scenario"], side]
                    for side in ("old", "receipt")
                }
        if args.verify_app_ci_overlap:
            verify_app_ci_overlap(result, evidence, gh_get)
    except (OSError, ValueError, subprocess.SubprocessError, KeyError, TypeError) as error:
        parser.exit(2, f"writer admission comparison refused: {error}\n")
    print(json.dumps({"pairs": result, "original_logs_checked": bool(args.native_origin_pins),
                      "release_authority": False}, sort_keys=True))


if __name__ == "__main__":
    main()
