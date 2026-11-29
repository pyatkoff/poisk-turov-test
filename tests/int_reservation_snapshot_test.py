import hashlib
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock


SCRIPT = Path(__file__).resolve().parents[1] / "scripts/diagnostics/int_reservation_snapshot.py"
SPEC = importlib.util.spec_from_file_location("int_reservation_snapshot", SCRIPT)
observer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(observer)

SOURCE_SHA = "a9" * 20
INT_OPERATION = "int-andromeda-snapshot-fixture-20261129-v1"
MATCH_OPERATION = "hotel-match-current-coverage-1971-20260923-v1"
PRIVATE_VALUE = "private fixture payload"


def put_json(path, value):
    raw = json.dumps(value, sort_keys=True, separators=(",", ":")).encode("utf-8")
    path.write_bytes(raw)
    path.chmod(0o600)
    return raw


class ReservationSnapshotTest(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory(prefix="int-reservation-fixture-")
        self.addCleanup(root.cleanup)
        self.home = Path(root.name)
        (self.home / "www" / "anytoour.ru").mkdir(parents=True, mode=0o700)
        self.int_root = self.home / ".anytoour-int-executor"
        self.match_root = self.home / ".anytoour-match" / "operations"
        self.int_root.mkdir(mode=0o700)
        self.match_root.parent.mkdir(mode=0o700)
        self.match_root.mkdir(mode=0o700)

    def int_operation(self, operation=INT_OPERATION, status="complete", **result_fields):
        directory = self.int_root / operation
        directory.mkdir(mode=0o700)
        identity = {"operation_id": operation, "source_sha": SOURCE_SHA, "mode": "local-readback"}
        put_json(directory / "reservation.json", {**identity, "reserved_at": 1795958957})
        if status is not None:
            put_json(directory / "result.json", {
                **identity,
                "schema_version": 1,
                "status": status,
                "private_value": PRIVATE_VALUE,
                **result_fields,
            })
        return directory

    def match_operation(self, *, receipt=True, result_digest=None):
        directory = self.match_root / MATCH_OPERATION
        directory.mkdir(mode=0o700)
        put_json(directory / "reservation.json", {
            "operation": MATCH_OPERATION,
            "state": "reserved_before_db_read",
            "source_sha": SOURCE_SHA,
        })
        result = put_json(directory / "result.json", {
            "operation": MATCH_OPERATION,
            "state": "completed_read_only_coverage",
            "private_value": PRIVATE_VALUE,
        })
        if receipt:
            put_json(directory / "receipt.json", {
                "operation": MATCH_OPERATION,
                "state": "completed_read_only_coverage",
                "no_replay": True,
                "result_sha256": result_digest or hashlib.sha256(result).hexdigest(),
            })
        return directory

    def observed_files(self):
        return {
            str(item.relative_to(self.home)): (item.read_bytes(), item.stat().st_mtime_ns)
            for item in self.home.rglob("*")
            if item.is_file()
        }

    def assert_counts(self, result, ledger, **expected):
        counts = result["ledgers"][ledger]
        for name, value in expected.items():
            self.assertEqual(counts[name], value, (ledger, name, result))

    def test_empty_ledgers_are_observed_and_missing_ledger_is_incomplete(self):
        result = observer.snapshot(self.home)
        self.assertEqual(result["coverage"], "complete", result)
        for ledger in ("int", "match"):
            self.assert_counts(result, ledger, entries=0, terminal=0, unknown=0, reservation_only=0, unverified=0)
        self.match_root.rmdir()
        missing = observer.snapshot(self.home)
        self.assertEqual(missing["coverage"], "incomplete", missing)

    def test_terminal_records_are_stable_private_and_read_only(self):
        self.int_operation()
        self.match_operation()
        original = self.observed_files()
        first = observer.snapshot(self.home)
        second = observer.snapshot(self.home)
        self.assertEqual(first["coverage"], "complete", first)
        self.assertEqual(second["coverage"], "complete", second)
        for ledger in ("int", "match"):
            self.assert_counts(first, ledger, entries=1, terminal=1, unknown=0, reservation_only=0, unverified=0)
        self.assertRegex(first["snapshot_sha256"], r"^[0-9a-f]{64}$")
        self.assertEqual(first["snapshot_sha256"], second["snapshot_sha256"])
        self.assertEqual(self.observed_files(), original)
        serialized = json.dumps(first)
        for private in (str(self.home), SOURCE_SHA, INT_OPERATION, MATCH_OPERATION, PRIVATE_VALUE):
            self.assertNotIn(private, serialized)

    def test_reservations_and_unknown_results_are_distinct_from_terminal(self):
        self.int_operation(status=None)
        self.int_operation(operation="int-andromeda-snapshot-failure-20261129-v1", status="unknown_no_replay")
        result = observer.snapshot(self.home)
        self.assert_counts(result, "int", entries=2, terminal=0, reservation_only=1, unknown=1, unverified=0)

    def test_ambiguous_replay_receipt_remains_unverified(self):
        self.int_operation(status="blocked", reason="operation_exists_no_replay")
        result = observer.snapshot(self.home)
        self.assert_counts(result, "int", entries=1, terminal=0, unverified=1)

    def test_int_identity_mismatch_remains_unverified(self):
        self.int_operation(source_sha="a" * 40)
        result = observer.snapshot(self.home)
        self.assert_counts(result, "int", entries=1, terminal=0, unverified=1)

    def test_match_receipt_hash_mismatch_remains_unverified(self):
        self.match_operation(result_digest="a" * 64)
        result = observer.snapshot(self.home)
        self.assert_counts(result, "match", entries=1, terminal=0, unverified=1)

    def test_result_symlink_is_not_accepted(self):
        directory = self.int_operation()
        result_file = directory / "result.json"
        external_file = self.home / "external-result.json"
        result_file.rename(external_file)
        original = external_file.read_bytes()
        result_file.symlink_to(external_file)
        result = observer.snapshot(self.home)
        self.assert_counts(result, "int", entries=1, terminal=0, unverified=1)
        self.assertTrue(result_file.is_symlink())
        self.assertEqual(external_file.read_bytes(), original)

    def test_result_with_multiple_links_is_not_accepted(self):
        directory = self.int_operation()
        result_file = directory / "result.json"
        alias = self.home / "secondary-result-name.json"
        alias.hardlink_to(result_file)
        result = observer.snapshot(self.home)
        self.assert_counts(result, "int", entries=1, terminal=0, unverified=1)
        self.assertEqual(result_file.stat().st_nlink, 2)
        self.assertEqual(alias.read_bytes(), result_file.read_bytes())

    def test_malformed_result_does_not_convert_a_reservation_to_terminal(self):
        directory = self.int_operation()
        result_file = directory / "result.json"
        result_file.write_bytes(b'{"status":"complete",')
        result = observer.snapshot(self.home)
        self.assert_counts(result, "int", entries=1, terminal=0, unverified=1)

    def test_entry_limit_cannot_report_full_coverage(self):
        self.int_operation()
        self.int_operation(operation="int-andromeda-snapshot-extra-20261129-v1")
        result = observer.snapshot(self.home, entry_limit=1)
        self.assertEqual(result["coverage"], "incomplete", result)

    def test_mutation_between_scans_suppresses_digest(self):
        directory = self.int_operation()
        result_file = directory / "result.json"
        initial = json.loads(result_file.read_text())
        original_scan = observer.scan
        scan_count = 0

        def scan_with_external_change(*args, **kwargs):
            nonlocal scan_count
            data = original_scan(*args, **kwargs)
            scan_count += 1
            if scan_count == 1:
                put_json(result_file, {**initial, "status": "unknown_no_replay"})
            return data

        with mock.patch.object(observer, "scan", side_effect=scan_with_external_change):
            result = observer.snapshot(self.home)
        self.assertEqual(scan_count, 2)
        self.assertEqual(result["coverage"], "drift", result)
        self.assertIsNone(result["snapshot_sha256"])


if __name__ == "__main__":
    unittest.main()
