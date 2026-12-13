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


if __name__ == "__main__":
    unittest.main()
