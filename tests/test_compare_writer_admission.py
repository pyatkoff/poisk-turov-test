import copy
import unittest

from compare_writer_admission import EXPECTED_REASON, SCENARIOS, compare_pairs, unique_fields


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


if __name__ == "__main__":
    unittest.main()
