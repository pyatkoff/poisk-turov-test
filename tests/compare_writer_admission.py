#!/usr/bin/env python3
"""Compare saved native read-only decisions without granting authority.

The caller authenticates each original run and verifies what its input digests
cover. This tool compares exported evidence without contacting either runtime.
"""
import argparse
import json
import re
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pairs", type=Path)
    args = parser.parse_args()
    try:
        pairs = json.loads(args.pairs.read_text(), object_pairs_hook=unique_fields)
        result = compare_pairs(pairs)
    except (OSError, ValueError) as error:
        parser.exit(2, f"writer admission comparison refused: {error}\n")
    print(json.dumps({"pairs": result, "release_authority": False}, sort_keys=True))


if __name__ == "__main__":
    main()
