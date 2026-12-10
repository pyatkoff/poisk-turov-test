import copy
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from compare_writer_admission import (
    EXPECTED_REASON,
    SCENARIOS,
    bind_original_logs,
    collect_original_pairs,
    compare_pairs,
    main,
    unique_fields,
    verify_app_ci_overlap,
)


def fixture_pairs():
    pairs = []
    for writer in ("PRICE", "CONTENT"):
        for scenario, (mode, old_decision, new_decision) in SCENARIOS.items():
            shared = {
                "writer": writer,
                "scenario": scenario,
                "mode": mode,
                "read_only": True,
                "source": {"kind": "native_admission", "run_id": 1, "job_id": 2},
                "snapshot": {
                    "app_sha": "a" * 40,
                    "app_receipt_sha256": "b" * 64,
                    "permit_input_sha256": "c" * 64,
                    "lock_snapshot_sha256": "d" * 64,
                    "dependency_input_sha256": "e" * 64,
                },
                "effects": {"production_writes": 0, "provider_calls": 0, "permit_consumptions": 0},
            }
            reason = EXPECTED_REASON.get(scenario)
            if old_decision is None:
                shared["unrelated_app_ci_run_id"] = 3
                if writer == "PRICE":
                    old_decision, reason = "wait", "unrelated_app_actions"
                else:
                    old_decision = "allow"
            pairs.append({
                "writer": writer,
                "scenario": scenario,
                "old": {**copy.deepcopy(shared), "decision": old_decision,
                        "reason": reason,
                        "phases_ms": {"app_actions_wait_ms": 35 if old_decision == "wait" else 0,
                                      "admission_check_ms": 200}},
                "receipt": {**copy.deepcopy(shared), "decision": new_decision,
                            "reason": EXPECTED_REASON.get(scenario) if new_decision == "deny" else None,
                            "phases_ms": {"app_actions_wait_ms": 0, "admission_check_ms": 10}},
            })
    return pairs


class CompareWriterAdmissionTest(unittest.TestCase):
    def test_complete_native_shape_has_twelve_paired_decisions(self):
        result = compare_pairs(fixture_pairs())
        self.assertEqual(len(result), 12)
        contention = [row for row in result if row["scenario"] == "unrelated_app_ci"]
        self.assertEqual({row["writer"]: row["old_ms"]["app_actions_wait_ms"]
                          for row in contention}, {"PRICE": 35, "CONTENT": 0})
        self.assertTrue(all(row["receipt_ms"]["app_actions_wait_ms"] == 0 for row in contention))

    def test_missing_and_duplicate_pairs_are_refused(self):
        pairs = fixture_pairs()
        for bad in (pairs[:-1], [*pairs, pairs[0]]):
            with self.assertRaisesRegex(ValueError, "missing_or_duplicate_scenario"):
                compare_pairs(bad)

    def test_old_and_new_must_share_snapshot_and_preserve_protective_denial(self):
        pairs = fixture_pairs()
        pairs[0]["receipt"]["snapshot"]["permit_input_sha256"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "decision_inputs_differ"):
            compare_pairs(pairs)
        pairs = fixture_pairs()
        pairs[1]["receipt"]["decision"] = "allow"
        with self.assertRaisesRegex(ValueError, "unexpected_decision"):
            compare_pairs(pairs)
        pairs = fixture_pairs()
        pairs[1]["receipt"]["reason"] = "migration"
        with self.assertRaisesRegex(ValueError, "protective_reason_mismatch"):
            compare_pairs(pairs)

    def test_passive_observer_and_side_effects_do_not_prove_a_pair(self):
        pairs = fixture_pairs()
        pairs[0]["receipt"]["source"]["kind"] = "passive_observer"
        with self.assertRaisesRegex(ValueError, "native_origin_unconfirmed"):
            compare_pairs(pairs)
        pairs = fixture_pairs()
        pairs[0]["old"]["effects"]["permit_consumptions"] = 1
        with self.assertRaisesRegex(ValueError, "side_effects_unconfirmed"):
            compare_pairs(pairs)

    def test_unrelated_workflow_wait_has_to_disappear(self):
        pairs = fixture_pairs()
        pairs[5]["receipt"]["phases_ms"]["app_actions_wait_ms"] = 10
        with self.assertRaisesRegex(ValueError, "unrelated_wait_not_removed"):
            compare_pairs(pairs)

    def test_different_unrelated_app_run_is_refused(self):
        pairs = fixture_pairs()
        pairs[5]["receipt"]["unrelated_app_ci_run_id"] = 4
        with self.assertRaisesRegex(ValueError, "unrelated_ci_unconfirmed"):
            compare_pairs(pairs)

    def test_duplicate_fields_are_refused(self):
        with self.assertRaisesRegex(ValueError, "duplicate_field"):
            unique_fields([("decision", "deny"), ("decision", "allow")])



class OriginalEvidenceTest(unittest.TestCase):
    def setUp(self):
        self.pairs = fixture_pairs()
        self.pins = []
        self.api = {}
        for writer, run_id, job_id in (("PRICE", 7, 8), ("CONTENT", 9, 10)):
            pin = dict(writer=writer, repository="pyatkoff/max-search-bot", run_id=run_id, job_id=job_id,
                       workflow_path=f".github/workflows/{writer.lower()}-admission.yml",
                       head_sha="a" * 40, event="workflow_dispatch", job_name="admission", owner_id=50)
            self.pins.append(pin)
            repo = {"full_name": pin["repository"]}
            owner = {"id": pin["owner_id"]}
            run = dict(id=run_id, path=pin["workflow_path"], event=pin["event"], head_sha=pin["head_sha"],
                       status="completed", conclusion="success", run_attempt=1,
                       repository=repo, head_repository=repo, actor=owner, triggering_actor=owner)
            jobs = dict(total_count=1, jobs=[dict(id=job_id, run_id=run_id, run_attempt=1,
                       head_sha=pin["head_sha"], name=pin["job_name"], status="completed", conclusion="success")])
            root = f'repos/{pin["repository"]}/actions'
            self.api[f"{root}/runs/{run_id}"] = json.dumps(run)
            self.api[f"{root}/runs/{run_id}/attempts/1/jobs?per_page=100"] = json.dumps(jobs)
            lines = []
            for pair in self.pairs:
                if pair["writer"] != writer:
                    continue
                for side in ("old", "receipt"):
                    decision = pair[side]
                    decision["source"].update(run_id=run_id, job_id=job_id)
                    lines.append("2026-12-10T00:00:00.1Z WRITER_ADMISSION_DECISION "
                                 + json.dumps(dict(side=side, decision=decision)))
            self.api[f"{root}/jobs/{job_id}/logs"] = "\n".join(lines)

    def test_exact_original_logs(self):
        self.assertEqual(len(compare_pairs(self.pairs)), 12)
        bind_original_logs(self.pairs, self.pins, self.api.__getitem__)

    def test_comparator_input_cannot_substitute_a_native_decision(self):
        self.pairs[0]["old"]["phases_ms"]["admission_check_ms"] += 1
        self.assertEqual(len(compare_pairs(self.pairs)), 12)
        with self.assertRaisesRegex(ValueError, "native_decision_not_exact"):
            bind_original_logs(self.pairs, self.pins, self.api.__getitem__)

    def test_second_attempt_or_wrong_owner_are_refused(self):
        path = "repos/pyatkoff/max-search-bot/actions/runs/7"
        original = self.api[path]
        for extra in ({"run_attempt": 2}, {"triggering_actor": {"id": 99}}):
            self.api[path] = json.dumps({**json.loads(original), **extra})
            with self.assertRaisesRegex(ValueError, "native_run_identity"):
                bind_original_logs(self.pairs, self.pins, self.api.__getitem__)

    def test_log_with_a_missing_or_duplicate_frame_is_refused(self):
        path = "repos/pyatkoff/max-search-bot/actions/jobs/8/logs"
        lines = self.api[path].splitlines()
        for invalid, reason in ((lines[:-1], "native_decisions_missing"),
                                (lines + [lines[0]], "native_decision_not_exact")):
            self.api[path] = "\n".join(invalid)
            with self.assertRaisesRegex(ValueError, reason):
                bind_original_logs(self.pairs, self.pins, self.api.__getitem__)

    def test_pins_are_independent_and_required_for_every_job(self):
        with self.assertRaisesRegex(ValueError, "native_pins_missing"):
            bind_original_logs(self.pairs, self.pins[:1], self.api.__getitem__)

    def test_collection_compares_all_twelve_pairs_without_saved_input(self):
        collected, origins = collect_original_pairs(self.pins[::-1], self.api.__getitem__)
        self.assertEqual(compare_pairs(collected), compare_pairs(self.pairs))
        self.assertEqual(len(origins), 24)
        self.assertEqual(origins, bind_original_logs(self.pairs, self.pins, self.api.__getitem__))

    def test_collection_records_exact_original_timestamps_independently_per_side(self):
        path = "repos/pyatkoff/max-search-bot/actions/jobs/8/logs"
        lines = self.api[path].splitlines()
        lines[0] = lines[0].replace("00:00:00.1Z", "00:00:00.1234567Z", 1)
        self.api[path] = "\n".join(lines)
        _, origins = collect_original_pairs(self.pins, self.api.__getitem__)
        self.assertEqual(origins["PRICE", "free_lock", "old"],
                         {**self.pins[0], "logged_at": "2026-12-10T00:00:00.1234567Z"})
        self.assertEqual(origins["PRICE", "free_lock", "receipt"]["logged_at"],
                         "2026-12-10T00:00:00.1Z")
        first = compare_pairs(self.pairs)[0]
        self.assertEqual(first["snapshot"], self.pairs[0]["old"]["snapshot"])

    def test_native_cli_reports_both_sources_and_no_release_authority(self):
        gathered, origins = collect_original_pairs(self.pins, self.api.__getitem__)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            (path / "pins.json").write_text(json.dumps(self.pins))
            (path / "pairs.json").write_text(json.dumps(gathered))
            for mode in ("--collect-native", str(path / "pairs.json")):
                # Inject the same verified fixtures without making a network request.
                args = ["compare_writer_admission", mode, "--native-origin-pins", str(path / "pins.json")]
                with patch("sys.argv", args), patch("sys.stdout", new_callable=io.StringIO) as stdout, \
                        patch("compare_writer_admission.read_native_job",
                              side_effect=lambda pin, _: self.api[
                                  f'repos/{pin["repository"]}/actions/jobs/{pin["job_id"]}/logs']):
                    main()
                report = json.loads(stdout.getvalue())
                self.assertIs(report["release_authority"], False)
                self.assertIs(report["original_logs_checked"], True)
                self.assertEqual(len(report["pairs"]), 12)
                for row in report["pairs"]:
                    for side in ("old", "receipt"):
                        self.assertEqual(row["original_evidence"][side],
                                         origins[row["writer"], row["scenario"], side])

    def test_collection_refuses_a_decision_from_a_different_job(self):
        path = "repos/pyatkoff/max-search-bot/actions/jobs/8/logs"
        self.api[path] = self.api[path].replace('"job_id": 8', '"job_id": 99', 1)
        with self.assertRaisesRegex(ValueError, "native_decision_origin"):
            collect_original_pairs(self.pins, self.api.__getitem__)

    def test_collection_refuses_a_missing_side(self):
        path = "repos/pyatkoff/max-search-bot/actions/jobs/8/logs"
        self.api[path] = "\n".join(self.api[path].splitlines()[:-1])
        with self.assertRaisesRegex(ValueError, "native_decisions_missing"):
            collect_original_pairs(self.pins, self.api.__getitem__)

    def test_collection_refuses_two_jobs_claiming_the_same_side(self):
        root = "repos/pyatkoff/max-search-bot/actions"
        extra = {**self.pins[0], "run_id": 17, "job_id": 18}
        self.api[f"{root}/runs/17"] = json.dumps({**json.loads(self.api[f"{root}/runs/7"]), "id": 17})
        original = json.loads(self.api[f"{root}/runs/7/attempts/1/jobs?per_page=100"])
        original["jobs"][0].update(id=18, run_id=17)
        self.api[f"{root}/runs/17/attempts/1/jobs?per_page=100"] = json.dumps(original)
        line = self.api[f"{root}/jobs/8/logs"].splitlines()[0]
        self.api[f"{root}/jobs/18/logs"] = line.replace('"job_id": 8', '"job_id": 18').replace('"run_id": 7', '"run_id": 17')
        with self.assertRaisesRegex(ValueError, "native_decision_not_exact"):
            collect_original_pairs([*self.pins, extra], self.api.__getitem__)

    def app_ci_overlap_fixture(self):
        repository = "pyatkoff/max-search-bot"
        root = f"repos/{repository}/actions/runs/3"
        run = dict(id=3, event="pull_request", run_attempt=1, status="completed",
                   path=".github/workflows/workspace-v2-visual-qa.yml", head_sha="f" * 40,
                   repository={"full_name": repository}, head_repository={"full_name": repository})
        job = dict(id=42, name="WebKit", run_id=3, run_attempt=1, head_sha=run["head_sha"],
                   status="completed", conclusion="success",
                   started_at="2026-12-09T23:59:59Z", completed_at="2026-12-10T00:00:01Z")
        self.api[root] = json.dumps(run)
        self.api[root + "/attempts/1/jobs?per_page=100"] = json.dumps(
            dict(total_count=2, jobs=[job, {**job, "id": 43, "conclusion": "skipped"}]))
        pairs, evidence = collect_original_pairs(self.pins, self.api.__getitem__)
        evidence["PRICE", "unrelated_app_ci", "old"]["logged_at"] = job["completed_at"]
        return root, job, compare_pairs(pairs), evidence

    def test_overlap_uses_original_job_and_receipt_timestamp(self):
        _, job, rows, evidence = self.app_ci_overlap_fixture()
        verify_app_ci_overlap(rows, evidence, self.api.__getitem__)
        overlaps = {row["writer"]: row["original_app_pr_overlap"]
                    for row in rows if row["scenario"] == "unrelated_app_ci"}
        self.assertEqual(len(overlaps), 2)
        self.assertEqual(overlaps["PRICE"]["old"]["jobs"], [])
        self.assertEqual(overlaps["PRICE"]["receipt"]["decision_logged_at"],
                         "2026-12-10T00:00:00.1Z")
        self.assertEqual([x["id"] for x in overlaps["PRICE"]["receipt"]["jobs"]], [job["id"]])

    def test_overlap_refuses_unrelated_run_without_active_original_job(self):
        root, job, rows, evidence = self.app_ci_overlap_fixture()
        path = root + "/attempts/1/jobs?per_page=100"
        self.api[path] = json.dumps(dict(total_count=1, jobs=[{**job, "completed_at": "2026-12-10T00:00:00Z"}]))
        with self.assertRaisesRegex(ValueError, "receipt_decision_did_not_overlap_app_pr_job"):
            verify_app_ci_overlap(rows, evidence, self.api.__getitem__)

    def test_overlap_refuses_rerun_and_incomplete_original_job_list(self):
        root, job, rows, evidence = self.app_ci_overlap_fixture()
        initial = self.api[root]
        self.api[root] = json.dumps({**json.loads(initial), "run_attempt": 2})
        with self.assertRaisesRegex(ValueError, "app_pr_ci_run_unconfirmed"):
            verify_app_ci_overlap(rows, evidence, self.api.__getitem__)
        self.api[root] = initial
        self.api[root + "/attempts/1/jobs?per_page=100"] = json.dumps(dict(total_count=2, jobs=[job]))
        with self.assertRaisesRegex(ValueError, "app_pr_ci_jobs_unconfirmed"):
            verify_app_ci_overlap(rows, evidence, self.api.__getitem__)

    def test_overlap_cli_requires_original_admission_logs(self):
        args = ["compare_writer_admission", "saved-pairs.json", "--verify-app-ci-overlap"]
        with patch("sys.argv", args), patch("sys.stderr", new_callable=io.StringIO) as stderr, \
                self.assertRaises(SystemExit) as result:
            main()
        self.assertEqual(result.exception.code, 2)
        self.assertIn("requires --native-origin-pins", stderr.getvalue())

    def test_native_cli_reports_original_app_pr_overlap(self):
        self.app_ci_overlap_fixture()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "pins.json"
            path.write_text(json.dumps(self.pins))
            args = ["compare_writer_admission", "--collect-native", "--native-origin-pins",
                    str(path), "--verify-app-ci-overlap"]
            with patch("sys.argv", args), patch("sys.stdout", new_callable=io.StringIO) as stdout, \
                    patch("compare_writer_admission.gh_get", side_effect=self.api.__getitem__), \
                    patch("compare_writer_admission.read_native_job", side_effect=lambda pin, _: self.api[
                        f'repos/{pin["repository"]}/actions/jobs/{pin["job_id"]}/logs']):
                main()
            report = json.loads(stdout.getvalue())
        self.assertIs(report["release_authority"], False)
        self.assertEqual(sum("original_app_pr_overlap" in row for row in report["pairs"]), 2)


if __name__ == "__main__":
    unittest.main()
