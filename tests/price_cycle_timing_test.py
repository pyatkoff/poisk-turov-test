"""Synthetic receipts only. No network, permissions or production input required."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import unittest

CLI = Path(__file__).resolve().parents[1] / "scripts/diagnostics/price_cycle_timing.py"
START = 1735688400  # 23:40 UTC, crosses midnight


def utc(t):
    return datetime.fromtimestamp(t, timezone.utc).isoformat()


def sample(collection=1200, handoff=90, duration=510, status="completed"):
    finish = START + collection
    identity = "native-top500:" + hashlib.sha256(utc(START).encode()).hexdigest()
    return {
        "observer": {
            "started_at": utc(START), "finished_at": utc(finish),
            "cycle_deadline": utc(START + 1800), "duration_seconds": collection,
            "collector_run_id": identity, "original_sha256": "a" * 64, "state": "collected",
        },
        "publisher": {
            "mode": "existing_monitor_post_feed_hook", "run_policy": "native_timer_saved_monitor",
            "ok": status != "blocked", "result_status": status, "duration_seconds": duration,
            "budget_seconds": 1800, "budget_overrun_seconds": max(0, duration - 1800),
            "native_receipt": {
                "collection_started_at": utc(START), "finished_at": utc(finish),
                "collection_deadline": START + 1800, "deadline": finish + handoff + 1800,
                "collector_run_id": identity, "receipt_sha256": "a" * 64,
            },
        },
    }


class TimingTest(unittest.TestCase):
    def check_cli(self, pair, expected=0):
        data = pair if isinstance(pair, str) else json.dumps(pair)
        proc = subprocess.run([sys.executable, str(CLI)], input=data, capture_output=True,
                              text=True, timeout=5)
        self.assertEqual(proc.returncode, expected, proc.stderr)
        self.assertNotIn("PRIVATE", proc.stdout + proc.stderr)
        if expected:
            self.assertEqual(proc.stdout, "")
            self.assertNotIn("Traceback", proc.stderr)
        else:
            self.assertEqual(proc.stderr, "")
            return json.loads(proc.stdout)

    def test_distinct_deadlines(self):
        for delta in (-1, 0, 1):
            with self.subTest(delta=delta):
                result = self.check_cli(sample(duration=510 + delta))
                self.assertEqual(result["processing_seconds"], 1800 + delta)
                self.assertEqual(result["processing_overrun_seconds"], max(0, delta))
                self.assertEqual(result["publisher_overrun_seconds"], 0)
                self.assertIsNone(result["public_availability_at"])

    def test_status_and_root_duration(self):
        for status in ("blocked", "skipped", "partial", "completed"):
            with self.subTest(status=status):
                pair = sample(duration=1801, status=status)
                pair["observer"]["state"] = "partial"
                pair["publisher"]["nightly_cycle"] = {"duration_seconds": 1, "label": "PRIVATE"}
                self.assertEqual(self.check_cli(pair), {
                    "collection_status": "partial", "publisher_status": status,
                    "collection_seconds": 1200, "handoff_seconds": 90, "publisher_seconds": 1801,
                    "publisher_overrun_seconds": 1, "processing_seconds": 3091,
                    "processing_overrun_seconds": 1291, "public_availability_at": None,
                })

    def test_early_skip_without_budget_summary(self):
        pair = sample(duration=0, status="skipped")
        del pair["publisher"]["budget_overrun_seconds"]
        result = self.check_cli(pair)
        self.assertEqual(result["publisher_status"], "skipped")
        self.assertEqual(result["processing_seconds"], 1290)
        self.assertIsNone(result["public_availability_at"])

    def test_strict_windows(self):
        for collection, handoff, code in ((1499, 599, 0), (1500, 0, 2), (1200, -1, 2),
                                           (1200, 600, 2), (0, 0, 0)):
            with self.subTest(collection=collection, handoff=handoff):
                self.check_cli(sample(collection, handoff), code)

    def test_mismatched_receipts(self):
        for part, key, bad in (
            ("observer", "state", "failed"), ("observer", "original_sha256", "b" * 64),
            ("observer", "duration_seconds", 1199), ("observer", "collector_run_id", "wrong"),
            ("observer", "cycle_deadline", utc(START + 1801)),
            ("receipt", "collection_deadline", START + 1799), ("receipt", "collector_run_id", "wrong"),
            ("receipt", "collection_started_at", utc(START - 1)),
            ("receipt", "finished_at", utc(START + 1201)),
            ("publisher", "mode", "read_only_hook_inspection"), ("publisher", "run_policy", "other"),
            ("publisher", "ok", False), ("publisher", "ok", 1), ("publisher", "result_status", "unknown"),
            ("publisher", "budget_seconds", 480), ("publisher", "budget_overrun_seconds", 1),
        ):
            with self.subTest(part=part, key=key, value=bad):
                pair = sample()
                obj = pair["publisher"]["native_receipt"] if part == "receipt" else pair[part]
                obj[key] = bad
                self.check_cli(pair, 2)

    def test_reject_shared_window_and_forged_identity(self):
        pair = sample()
        del pair["publisher"]["native_receipt"]["collection_deadline"]
        self.check_cli(pair, 2)
        pair = sample()
        for obj in (pair["publisher"]["native_receipt"], pair["observer"]):
            obj["collector_run_id"] = "native-top500:" + "c" * 64
        self.check_cli(pair, 2)

    def test_reject_ambiguous_time(self):
        for bad in (utc(START + 1800).replace("+00:00", suffix)
                    for suffix in ("Z", "", ".500000+00:00", "+01:00")):
            pair = sample()
            pair["observer"]["cycle_deadline"] = bad
            self.check_cli(pair, 2)
        for bad in (-1, 1.0, True, None, "510", float("nan")):
            pair = sample()
            pair["publisher"]["duration_seconds"] = bad
            self.check_cli(pair, 2)

    def test_invalid_json_and_duplicates(self):
        for raw in ("PRIVATE", "[]", json.dumps(sample()).replace(
                '"ok": true', '"ok": "PRIVATE", "ok": true')):
            self.check_cli(raw, 2)

    def log_cli(self, raw, expected=0, *, profile=False, readback=False, budget=False):
        data = raw.encode() if isinstance(raw, str) else raw
        mode = "--job-profile" if profile else "--job-logs"
        if budget:
            mode = "--job-budget"
        if readback:
            mode = "--job-readback"
        proc = subprocess.run([sys.executable, str(CLI), mode], input=data,
                              capture_output=True, timeout=5)
        self.assertEqual(proc.returncode, expected, proc.stderr)
        self.assertNotIn(b"PRIVATE", proc.stdout + proc.stderr)
        if expected:
            self.assertEqual(proc.stdout, b"")
            self.assertNotIn(b"Traceback", proc.stderr)
        else:
            self.assertEqual(proc.stderr, b"")
            return json.loads(proc.stdout)

    @staticmethod
    def logs(pair):
        observer_end = START + pair["observer"]["duration_seconds"]
        writer = pair["publisher"]["native_receipt"]["deadline"] - 1800
        publisher_end = writer + pair["publisher"]["duration_seconds"]
        return (utc(observer_end + 3)[:19] + ".0143021Z NATIVE_SLOT_TERMINAL "
                + json.dumps(pair["observer"]) + "\r\n"
                + utc(publisher_end + 2)[:19] + "Z MONITOR_POST_FEED_RESULT="
                + json.dumps(pair["publisher"]) + "\n")

    def test_budget_isolates_one_stage_and_keeps_failed_work_visible(self):
        pair = sample(collection=1200, handoff=75, duration=800, status="blocked")
        pair["observer"]["state"] = "partial"
        pair["publisher"].update(timings_ms={"post_edit": 630001, "monitor_read": 300000,
                                              "promoted_posts": 95000, "PRIVATE": 400000},
                                 phase_timings_ms={"primary": {"provider_edit_ms": 630001},
                                                   "promoted": {"total_ms": 95000, "admission_check_ms": 40000}})
        raw = self.logs(pair)
        report = self.log_cli(raw, budget=True)
        self.assertEqual(report.pop("budget"), {
            "limit_seconds": 1800,
            "margin_without_handoff_seconds": -200,
            "available_after_collection_ms": 600000,
            "margin_after_collection_and_post_edit_ms": -30001,
        })
        self.assertEqual(report, self.log_cli(raw, profile=True))
        self.assertIsNone(report["public_availability_at"])

    def test_budget_exact_limit_and_unknown_edit_time(self):
        pair = sample(duration=600)
        for timing, margin in (({}, None), ({"post_edit": 0}, None),
                               ({"post_edit": 599999}, 1), ({"post_edit": 600000}, 0)):
            pair["publisher"]["timings_ms"] = timing
            result = self.log_cli(self.logs(pair), budget=True)
            self.assertEqual(result["budget"]["margin_without_handoff_seconds"], 0)
            self.assertEqual(result["budget"]["margin_after_collection_and_post_edit_ms"], margin)
            self.assertEqual(result["processing_overrun_seconds"], 90)

    def test_budget_accepts_rounded_last_millisecond(self):
        pair = sample(duration=0)
        pair["publisher"].update(timings_ms={"post_edit": 1000})
        result = self.log_cli(self.logs(pair), budget=True)
        self.assertEqual(result["budget"]["margin_after_collection_and_post_edit_ms"], 599000)

    def test_budget_rejects_mismatch_and_out_of_range_edit_time(self):
        for amount, primary in ((511001, 511001), (True, 1), (500, 501), (1, True), (None, 40)):
            pair = sample()
            pair["publisher"].update(timings_ms={} if amount is None else {"post_edit": amount},
                                     phase_timings_ms={"primary": {"provider_edit_ms": primary}})
            self.log_cli(self.logs(pair), 2, budget=True)
        pair = sample()
        pair["observer"]["original_sha256"] = "b" * 64
        self.log_cli(self.logs(pair), 2, budget=True)

    def test_job_logs_distinguish_writer_and_collection_clocks(self):
        pair = sample(duration=680, status="blocked")
        pair["publisher"].update(private="PRIVATE" * 50000,
                                 timings_ms={"post_edit": 370100, "monitor_read": 114020,
                                             "writer_permit": 115040, "PRIVATE": 5},
                                 phase_timings_ms={"primary": {"provider_edit_ms": 370100}})
        header = "2025-01-01T00:00:02Z \x1b[36;1m  prefix='MONITOR_POST_FEED_RESULT='\x1b[0m\n"
        report = self.log_cli(header + self.logs(pair))
        expected = self.check_cli(pair)
        expected.update(cycle_margin_at_writer_start_seconds=510,
                        publisher_stages_ms={"post_edit": 370100, "monitor_read": 114020,
                                             "writer_permit": 115040})
        self.assertEqual(report, expected)
        self.assertEqual(report["processing_overrun_seconds"], 170)
        self.assertEqual(report["publisher_overrun_seconds"], 0)

    def test_job_logs_late_start_and_unknown_stages(self):
        result = self.log_cli(self.logs(sample(collection=1499, handoff=310, duration=0)))
        self.assertEqual(result["cycle_margin_at_writer_start_seconds"], -9)
        self.assertIsNone(result["publisher_stages_ms"])
        self.assertIsNone(result["public_availability_at"])

    def test_profile_distinguishes_promoted_admission_from_root_permit(self):
        pair = sample(status="blocked")
        pair["publisher"].update(
            timings_ms={"writer_permit": 400, "promoted_posts": 1000, "post_edit": 2000},
            phase_timings_ms={"primary": {"admission_check_ms": 400},
                              "promoted": {"total_ms": 1000, "admission_check_ms": 780,
                                           "provider_edit_ms": None, "preflight_batch_ms": 0,
                                           "feed_write_and_verify_ms": 0, "PRIVATE": "PRIVATE"}},
            snapshot_reads=4, provider_confirmed_pairs=3, feed_write_batches=1, verified_feed_batches=0,
            updates=["PRIVATE"])
        raw = self.logs(pair)
        original = self.log_cli(raw)
        report = self.log_cli(raw, profile=True)
        self.assertEqual(report.pop("promoted_stages_ms"), {"admission_check_ms": 780})
        self.assertEqual(report.pop("publisher_counts"), {
            "snapshot_reads": 4, "provider_confirmed_pairs": 3,
            "feed_write_batches": 1, "verified_feed_batches": 0})
        self.assertEqual(report, original)

    def test_profile_absent_data_is_unknown(self):
        pair = sample()
        for promoted in (None, 0):
            if promoted is not None:
                pair["publisher"]["timings_ms"] = {"promoted_posts": promoted}
            report = self.log_cli(self.logs(pair), profile=True)
            self.assertIsNone(report["publisher_counts"])
            self.assertIsNone(report["promoted_stages_ms"])
            self.assertIsNone(report["public_availability_at"])

    def test_profile_does_not_infer_duration_from_default_zeros(self):
        pair = sample()
        pair["publisher"].update(
            timings_ms={"promoted_posts": 500},
            phase_timings_ms={"promoted": {"total_ms": 500, "admission_check_ms": 0,
                                           "preflight_batch_ms": 0, "feed_write_and_verify_ms": 0}})
        self.assertIsNone(self.log_cli(self.logs(pair), profile=True)["promoted_stages_ms"])

    def test_profile_distinguishes_cache_lookup_from_full_journal_read(self):
        pair = sample(duration=540, status="blocked")
        publisher = pair["publisher"]
        publisher.update(journal_preparation="miss", timings_ms={"journal_prepared_read": 9, "journal_read": 12150},
                         journal_read={"sha256": "e" * 64, "bytes": 6000000000, "lines": 30000, "state": "PRIVATE"})
        raw = self.logs(pair)
        report = self.log_cli(raw, profile=True)
        self.assertEqual(report["journal"], {
            "lookup": "miss", "bytes": 6000000000, "lines": 30000,
            "estimated_overrun_without_full_read_ms": 17850,
        })
        self.assertEqual(report["processing_overrun_seconds"], 30)
        self.assertIsNone(report["public_availability_at"])
        self.assertNotIn("journal", self.log_cli(raw))
        publisher["journal_preparation"] = "hit"
        del publisher["timings_ms"]["journal_read"]
        self.assertEqual(self.log_cli(self.logs(pair), profile=True)["journal"], {
            "lookup": "hit", "bytes": 6000000000, "lines": 30000,
            "estimated_overrun_without_full_read_ms": None,
        })

    def test_profile_does_not_guess_lookup_or_complete_a_failed_read(self):
        pair = sample(status="blocked")
        publisher = pair["publisher"]
        publisher.update(timings_ms={"journal_prepared_read": 1, "journal_read": 18})
        self.assertNotIn("journal", self.log_cli(self.logs(pair), profile=True))
        publisher["journal_preparation"] = "miss"
        self.assertEqual(self.log_cli(self.logs(pair), profile=True)["journal"], {
            "lookup": "miss", "bytes": None, "lines": None, "estimated_overrun_without_full_read_ms": None,
        })
        publisher["journal_read"] = {"sha256": "c" * 64, "bytes": 10, "lines": 1}
        journal = self.log_cli(self.logs(pair), profile=True)["journal"]
        self.assertEqual(journal["estimated_overrun_without_full_read_ms"], 0)

    def test_profile_rejects_conflicting_lookup_and_timing_evidence(self):
        for lookup, timings in (("PRIVATE", {}), ("miss", {"journal_read": 2}),
                                ("miss", {"journal_prepared_read": 1}),
                                ("hit", {"journal_prepared_read": 0, "journal_read": 0}),
                                ("miss", {"journal_prepared_read": 1, "journal_read": 512000})):
            pair = sample()
            pair["publisher"].update(journal_preparation=lookup, timings_ms=timings,
                                     journal_read={"sha256": "f" * 64, "bytes": 10, "lines": 1})
            self.log_cli(self.logs(pair), 2, profile=True)

    def test_profile_rejects_inconsistent_journal_pin(self):
        for change in ({"bytes": True}, {"lines": 11}, {"lines": 0}, {"bytes": -1}, {"sha256": "PRIVATE"}):
            pair = sample()
            pair["publisher"].update(journal_preparation="hit", timings_ms={"journal_prepared_read": 0},
                                     journal_read={"sha256": "a" * 64, "bytes": 10, "lines": 1} | change)
            self.log_cli(self.logs(pair), 2, profile=True)

    def test_profile_distinguishes_empty_history_from_missing_pin(self):
        pair = sample()
        publisher = pair["publisher"]
        publisher.update(journal_preparation="miss", timings_ms={"journal_prepared_read": 0, "journal_read": 0})
        self.log_cli(self.logs(pair), 2, profile=True)
        publisher["journal_read"] = {"bytes": 0, "lines": 0, "sha256": "b" * 64}
        self.log_cli(self.logs(pair), 2, profile=True)
        publisher["journal_read"]["sha256"] = hashlib.sha256(b"").hexdigest()
        journal = self.log_cli(self.logs(pair), profile=True)["journal"]
        self.assertEqual((journal["bytes"], journal["lines"]), (0, 0))

    def test_profile_checks_nested_parent_and_counts(self):
        for bad in ({"total_ms": 401}, {"total_ms": 400, "admission_check_ms": False},
                    {"admission_check_ms": 2}, {"total_ms": 400, "preflight_batch_ms": -1},
                    "PRIVATE", None):
            pair = sample()
            pair["publisher"].update(timings_ms={"promoted_posts": 400},
                                     phase_timings_ms={"promoted": bad})
            self.log_cli(self.logs(pair), 2, profile=True)
        pair = sample()
        pair["publisher"]["phase_timings_ms"] = {"promoted": {"total_ms": 0}}
        self.log_cli(self.logs(pair), 2, profile=True)
        for count in (True, -1, 2.5, "PRIVATE"):
            pair = sample()
            pair["publisher"]["snapshot_reads"] = count
            self.log_cli(self.logs(pair), 2, profile=True)

    @staticmethod
    def blocked_pair():
        pair = sample(status="blocked")
        pair["publisher"].update(
            error="hook_promoted_original_readback_required",
            promoted_posts={
                "status": "requires_original_receipt", "reported_posts": 3, "window_stop": "PRIVATE",
                "outcomes": {"already_current": 1, "unknown_after_write": 1, "window_closed_before_write": 1},
                "rows": [
                    {"hotel": 1, "publication": 10, "platform": "max",
                     "result": "already_current", "public_verified": True},
                    {"hotel": 1, "publication": 11, "platform": "telegram",
                     "result": "unknown_after_write", "url": "PRIVATE"},
                    {"hotel": 2, "publication": 12, "platform": "max", "reason": "PRIVATE",
                     "result": "window_closed_before_write", "pending_result": "provider_verified_public_pending"},
                ],
            })
        return pair

    def test_readback_keeps_prior_pending_at_window_stop(self):
        logs = self.logs(self.blocked_pair())
        report = self.log_cli(logs, readback=True)
        self.assertEqual(report.pop("promoted_readback_required"), [
            {"hotel": 1, "publication": 11, "platform": "telegram", "result": "unknown_after_write"},
            {"hotel": 2, "publication": 12, "platform": "max", "result": "window_closed_before_write",
             "pending_result": "provider_verified_public_pending"},
        ])
        self.assertIsNone(report["public_availability_at"])
        self.assertEqual(report, self.log_cli(logs))

    def test_readback_rejects_invalid_pending_even_with_another_hold(self):
        pair = self.blocked_pair()
        last = pair["publisher"]["promoted_posts"]["rows"][-1]
        for invalid in (None, "PRIVATE", "updated", "unknown_after_write", [], True):
            last["pending_result"] = invalid
            self.log_cli(self.logs(pair), 2, readback=True)

    def test_readback_direct_and_reconciled_results(self):
        pair = self.blocked_pair()
        posts = pair["publisher"]["promoted_posts"]
        posts.update(window_stop=None, reported_posts=4, outcomes={
            "previous_edit_reconciled": 1, "provider_verified_public_pending": 2, "held_before_write": 1,
        })
        posts["rows"][0]["result"] = "previous_edit_reconciled"
        posts["rows"][1].update(result="provider_verified_public_pending", public_verified=False)
        # An exception during original verification can omit public_verified.
        posts["rows"][2] = {"hotel": 2, "publication": 12, "platform": "max",
                            "result": "provider_verified_public_pending", "reason": "PRIVATE"}
        posts["rows"].append({"hotel": 2, "publication": 13, "platform": "telegram",
                              "result": "held_before_write"})
        report = self.log_cli(self.logs(pair), readback=True)
        self.assertEqual([row["publication"] for row in report["promoted_readback_required"]], [11, 12])
        posts["rows"][1]["public_verified"] = True
        self.log_cli(self.logs(pair), 2, readback=True)

    def test_readback_checks_all_rows_and_stop_boundary(self):
        for index, change in (
            (0, {"public_verified": 1}), (0, {"pending_result": "unknown_after_write"}),
            (1, {"publication": 10}), (1, {"platform": "max"}), (1, {"hotel": True}),
            (1, {"publication": 0}), (1, {"platform": "PRIVATE"}), (1, {"public_verified": False}),
            (2, {"reason": "different"}), (2, {"result": "held_before_write"}),
        ):
            with self.subTest(index=index, change=change):
                pair = self.blocked_pair()
                pair["publisher"]["promoted_posts"]["rows"][index].update(change)
                self.log_cli(self.logs(pair), 2, readback=True)
        pair = self.blocked_pair()
        pair["publisher"]["promoted_posts"]["rows"].reverse()
        self.log_cli(self.logs(pair), 2, readback=True)

    def test_readback_requires_matching_totals_and_unresolved_rows(self):
        pair = self.blocked_pair()
        posts = pair["publisher"]["promoted_posts"]
        for change in ({"reported_posts": 4}, {"status": "partial"}, {"window_stop": None},
                       {"outcomes": {}}, {"outcomes": posts["outcomes"] | {"already_current": True}},
                       {"outcomes": posts["outcomes"] | {"unknown_after_write": 2}},
                       {"outcomes": posts["outcomes"] | {"PRIVATE": 0}}):
            check = self.blocked_pair()
            check["publisher"]["promoted_posts"].update(change)
            self.log_cli(self.logs(check), 2, readback=True)
        posts["rows"][1]["result"] = "held_before_write"
        del posts["outcomes"]["unknown_after_write"]
        posts["outcomes"]["held_before_write"] = 1
        self.assertEqual(len(self.log_cli(self.logs(pair), readback=True)["promoted_readback_required"]), 1)
        del posts["rows"][2]["pending_result"]
        self.log_cli(self.logs(pair), 2, readback=True)

    def test_readback_requires_paired_receipt_and_matching_hook_error(self):
        for change in ({"error": "PRIVATE"}, {"result_status": "completed", "ok": True},
                       {"promoted_posts": None}):
            pair = self.blocked_pair()
            pair["publisher"].update(change)
            self.log_cli(self.logs(pair), 2, readback=True)
        pair = self.blocked_pair()
        pair["publisher"]["native_receipt"]["receipt_sha256"] = "b" * 64
        self.log_cli(self.logs(pair), 2, readback=True)
        logs = self.logs(self.blocked_pair())
        self.log_cli(logs + logs, 2, readback=True)
        self.log_cli(logs.replace('"hotel": 2', '"hotel": 2, "hotel": 3'), 2, readback=True)

    def test_job_logs_reject_ambiguous_or_inconsistent_input(self):
        raw = self.logs(sample())
        first, second = raw.splitlines(keepends=True)
        for bad in (first, second, first + raw, raw + second, raw + second.replace('2025-01', '2025-99'),
                    first.replace('2025-01-01T00:00:03', '2024-12-31T23:59:59', 1) + second,
                    first.replace("00:00:03.", "00:09:59.", 1) + second,
                    first + second.replace('00:10:02Z', '00:09:59Z', 1),
                    raw.replace('2025-01', '2025-02', 1).replace('02-01T', '02-31T', 1),
                    raw.replace('"ok": true', '"ok": true, "ok": false'),
                    raw.replace('"ok": true', '"ok": true, "extra": NaN'),
                    raw.replace('a' * 64, 'b' * 64, 1),
                    raw.rstrip() + " PRIVATE", raw.encode().replace(b'"ok"', b'"\xffPRIVATE"'),
                    raw + "PRIVATE" * 320000):
            self.log_cli(bad, 2)
        for value in (False, -1, 1.5, "PRIVATE"):
            pair = sample()
            pair["publisher"]["timings_ms"] = {"post_edit": value}
            self.log_cli(self.logs(pair), 2)


def startup_sample():
    def stamp(delta):
        return utc(START + 1190 + delta).replace("+00:00", "Z")

    run = dict(id=42, workflow_id=346454799, event="workflow_run", run_attempt=1,
               head_sha="b" * 40, head_branch="main", created_at=stamp(0),
               path=".github/workflows/collect-anytour-tours.yml")

    def step(name, start, end):
        return dict(name=name, started_at=stamp(start), completed_at=stamp(end) if end else None,
                    status="completed" if end else "in_progress", conclusion="success" if end else None)

    common = dict(run_id=42, run_attempt=1, head_sha=run["head_sha"])
    validate = dict(common, id=13, name="validate", created_at=stamp(1), started_at=stamp(3),
                    completed_at=stamp(48), status="completed", conclusion="success",
                    steps=[
                        step("Set up job", 4, 8),
                        step("Read the original validation of this exact main revision", 8, 46),
                        step("Run actions/checkout@v4", 46, 46),
                        step("Exact reviewed LOCAL observation hook", 46, 46),
                        step("Validate the installed LOCAL and PRICE observation contract", 46, 46),
                        step("Exact existing post and feed publisher callback", 46, 46),
                        step("Validate daily freshness and full-month TOP500 coverage", 46, 46),
                    ])
    production = dict(common, id=14, name="collect-production", created_at=stamp(50),
                      started_at=stamp(53), status="in_progress", conclusion=None, completed_at=None,
                      steps=[
                          step("Set up job", 54, 58),
                          step("Select a current PRICE receipt", 58, 58),
                          step("Exact existing post and feed publisher callback", 58, 58),
                          step("Bundle the reviewed existing publisher callback", 58, 58),
                          step("Prepare unchanged server connection and host pin", 58, 58),
                          step("Publish only from the verified native TOP500 receipt", 59, None),
                      ])
    for job in (production, validate):
        for number, item in enumerate(job["steps"], 1):
            item["number"] = number
    return dict(run=run, total_count=2, jobs=[production, validate])


class StartupTest(unittest.TestCase):
    def report(self, data, expected=0, *, detailed=False):
        mode = "--startup-steps" if detailed else "--startup"
        result = subprocess.run([sys.executable, str(CLI), mode], input=json.dumps(data),
                                capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, expected, result.stderr)
        self.assertNotIn("PRIVATE", result.stdout + result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        if expected:
            self.assertEqual(result.stdout, "")
        else:
            return json.loads(result.stdout)

    def test_queue_and_dispatch_are_distinct_and_steps_are_nested(self):
        data = startup_sample()
        expected = dict(run_id=42, run_attempt=1, validate_job_id=13, production_job_id=14,
                        before_validate_job_seconds=1, validate_queue_seconds=2, validate_seconds=45,
                        between_jobs_seconds=2, production_queue_seconds=3, preparation_seconds=6,
                        run_to_publish_step_seconds=59, longest_validate_step_seconds=38,
                        longest_preparation_step_seconds=4, public_availability_at=None)
        self.assertEqual(self.report(data), expected)
        production = data["jobs"][0]
        production.update(status="completed", conclusion="failure", completed_at=utc(START + 1500).replace("+00:00", "Z"))
        production["steps"][-1].update(status="completed", conclusion="failure",
                                      completed_at=production["completed_at"])
        self.assertEqual(self.report(data), expected)

    def test_detailed_startup_separates_two_checkouts_and_unattributed_time(self):
        data = startup_sample()
        validation = data["jobs"][1]
        # Seconds 4–8, 8–46, 46–47. A gap at each end of the job stays unassigned.
        validation["steps"][2]["completed_at"] = utc(START + 1190 + 47).replace("+00:00", "Z")
        for step in validation["steps"][3:]:
            step["started_at"] = step["completed_at"] = validation["steps"][2]["completed_at"]
        detail = self.report(data, detailed=True)
        validate = detail.pop("validate_step_seconds")
        prepare = detail.pop("preparation_step_seconds")
        self.assertEqual(detail, self.report(data))
        self.assertEqual(validate, dict(setup=4, reuse_lookup=38, main_checkout=1, local_checkout=0,
                                       local_contract=0, callback_checkout=0, top500_validation=0, other_and_gaps=2))
        self.assertEqual(prepare, dict(setup=4, receipt_selection=0, callback_checkout=0, bundle=0,
                                      connection_setup=0, other_and_gaps=2))
        self.assertEqual(sum(validate.values()), detail["validate_seconds"])
        self.assertEqual(sum(prepare.values()), detail["preparation_seconds"])
        self.assertEqual(detail["run_to_publish_step_seconds"], 59)

    def test_post_checkout_stays_in_remainder_and_duplicate_checkout_is_rejected(self):
        data = startup_sample()
        validation = data["jobs"][1]
        checkout = validation["steps"][5]
        cleanup = dict(checkout, name="Post " + checkout["name"], number=12, completed_at=validation["completed_at"])
        validation["steps"].append(cleanup)
        detail = self.report(data, detailed=True)
        self.assertEqual(detail["validate_step_seconds"]["callback_checkout"], 0)
        self.assertEqual(detail["validate_step_seconds"]["other_and_gaps"], 3)
        cleanup["name"] = checkout["name"]
        self.report(data, 2, detailed=True)

    def test_skipped_validation_is_not_zero_second_execution(self):
        data = startup_sample()
        for step in data["jobs"][1]["steps"][2:]:
            step.update(conclusion="skipped", started_at=None, completed_at=None)
        detail = self.report(data, detailed=True)
        steps = detail["validate_step_seconds"]
        self.assertEqual([name for name, seconds in steps.items() if seconds is None],
                         ["main_checkout", "local_checkout", "local_contract", "callback_checkout", "top500_validation"])
        self.assertEqual(detail["preparation_step_seconds"]["callback_checkout"], 0)

    def test_detailed_startup_does_not_attribute_changed_or_reordered_steps(self):
        for job, index in ((0, 1), (1, 4)):
            data = startup_sample()
            steps = data["jobs"][job]["steps"]
            steps[index]["name"] = "PRIVATE"
            self.report(data, 2, detailed=True)
            self.assertEqual(self.report(data)["validate_seconds"], 45)
        data = startup_sample()
        steps = data["jobs"][1]["steps"]
        steps[3]["name"], steps[5]["name"] = steps[5]["name"], steps[3]["name"]
        self.report(data, 2, detailed=True)

    def test_missing_and_skipped_steps(self):
        data = startup_sample()
        steps = data["jobs"][1]["steps"]
        for step in steps[2:]:
            step.update(conclusion="skipped", started_at=None, completed_at=None)
        self.assertEqual(self.report(data)["validate_seconds"], 45)
        steps.pop()
        self.report(data, 2)
        data = startup_sample()
        data["jobs"][1]["steps"][2].update(conclusion="skipped")
        self.report(data, 2)
        data = startup_sample()
        data["jobs"][0]["steps"][4].update(conclusion="skipped", started_at=None, completed_at=None)
        self.report(data, 2)
        data = startup_sample()
        job = data["jobs"][0]
        job.update(status="completed", conclusion="skipped", completed_at=job["started_at"])
        self.report(data, 2)

    def test_reject_inconsistent_publish_status_or_time(self):
        for updates in (dict(status="completed", conclusion=None),
                        dict(status="in_progress", conclusion="failure"),
                        dict(status="completed", conclusion="success", completed_at=utc(START).replace("+00:00", "Z")),
                        dict(status="completed", conclusion="cancelled")):
            data = startup_sample()
            data["jobs"][0]["steps"][-1].update(updates)
            self.report(data, 2)
        for updates in (dict(status="queued"), dict(completed_at=utc(START).replace("+00:00", "Z")),
                        dict(status="completed", conclusion="success")):
            data = startup_sample()
            data["jobs"][0].update(updates)
            self.report(data, 2)

    def test_reject_mixed_attempts_heads_missing_steps_and_overlap(self):
        for changes in ({"run_id": 43}, {"run_attempt": 2}, {"head_sha": "c" * 40},
                        {"id": 13}, {"started_at": None}, {"steps": []}, {"name": "validate"}):
            data = startup_sample()
            data["jobs"][0].update(changes)
            self.report(data, 2)
        for field, value in (("event", "push"), ("workflow_id", 1), ("head_branch", "other"),
                             ("run_attempt", 2), ("created_at", "PRIVATE")):
            data = startup_sample()
            data["run"][field] = value
            self.report(data, 2)
        for case in ("page", "duplicate", "skipped", "overlap", "late", "failed", "unknown"):
            data = startup_sample()
            production, validation = data["jobs"]
            prep, publish = production["steps"][0], production["steps"][-1]
            if case == "page":
                data["total_count"] = 3
            elif case == "duplicate":
                production["steps"].append(publish)
            elif case == "skipped":
                publish.update(status="completed", conclusion="skipped")
            elif case == "overlap":
                validation["completed_at"] = production["started_at"]
            elif case == "late":
                prep["completed_at"] = utc(START + 1400).replace("+00:00", "Z")
            elif case == "failed":
                validation["conclusion"] = "failure"
            else:
                publish["started_at"] = None
            self.report(data, 2)


if __name__ == "__main__":
    unittest.main()
