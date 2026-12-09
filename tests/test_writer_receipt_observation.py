#!/usr/bin/env python3
"""Exercise the receipt observer on isolated files, with no server access."""

import base64
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import release_isolation_probe as probe


class WriterReceiptObservation(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory()
        self.addCleanup(self.scratch.cleanup)
        self.root = Path(self.scratch.name)
        self.path = self.root / "app-writer-state.json"
        self.app = "a" * 40
        self.record = {
            "schema": "anytour.app-writer-state.v1", "app_sha": self.app, "pending": 0,
            "checksum_mismatch": 0,
            "dependencies_sha256": {"services/example.php": "b" * 64, "hotel-posts-telegram-main19.php": "c" * 64},
        }

    def write(self, payload):
        self.path.write_text(payload, encoding="ascii")
        self.path.chmod(0o600)

    def test_receipt_is_bound_to_the_installed_app_and_snapshot(self):
        self.write(json.dumps(self.record))
        result, pins, version = probe.read_writer_receipt(self.app, self.path)
        self.assertEqual(result["status"], "matched")
        self.assertEqual(result["sha256"], hashlib.sha256(self.path.read_bytes()).hexdigest())
        self.assertEqual(pins, self.record["dependencies_sha256"])
        self.assertTrue(probe.receipt_consistent(version, self.path))
        self.assertEqual(probe.read_writer_receipt("b" * 40, self.path)[0]["status"], "stale")
        self.path.unlink()
        self.write(json.dumps(self.record))
        self.assertFalse(probe.receipt_consistent(version, self.path))

    def test_missing_pending_mismatch_and_untrusted_inputs(self):
        self.assertEqual(probe.read_writer_receipt(self.app, self.path)[0]["status"], "missing")
        for field in ("pending", "checksum_mismatch"):
            with self.subTest(field=field):
                self.write(json.dumps({**self.record, field: 1}))
                self.assertEqual(probe.read_writer_receipt(self.app, self.path)[0]["status"], "migration_unconfirmed")
        for invalid in (
            json.dumps({**self.record, "pending": False}),
            '{"schema":"duplicate",' + json.dumps(self.record)[1:],
            json.dumps({**self.record, "dependencies_sha256": {"services/../config.php": "b" * 64}}),
        ):
            self.write(invalid)
            self.assertEqual(probe.read_writer_receipt(self.app, self.path)[0]["status"], "invalid")
        self.write(json.dumps(self.record))
        self.path.chmod(0o640)
        self.assertEqual(probe.read_writer_receipt(self.app, self.path)[0]["status"], "invalid")
        other = self.root / "other.json"
        self.path.rename(other)
        self.path.symlink_to(other)
        self.assertEqual(probe.read_writer_receipt(self.app, self.path)[0]["status"], "invalid")

    def test_price_matches_runtime_and_promoted_tail_pins(self):
        app = self.root / "app"
        (app / "services").mkdir(parents=True)
        legacy_pins = {}
        receipt_pins = {}
        for i in range(23):
            name = f"services/{i}.php"
            data = f"<?php /* fixture {i} */".encode()
            (app / name).write_bytes(data)
            legacy_pins[name] = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
            receipt_pins[name] = hashlib.sha256(data).hexdigest()
        promoted_pins = {}
        for name in probe.PRICE_PROMOTED_PINS:
            path = app / name
            path.parent.mkdir(parents=True, exist_ok=True)
            data = name.encode()
            path.write_bytes(data)
            promoted_pins[name] = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
            receipt_pins[name] = hashlib.sha256(data).hexdigest()
        encoded = base64.b64encode(json.dumps(legacy_pins).encode())
        package = (b'<?php\nconst HOOK_RUNTIME_PINS_B64="' + encoded +
                   b'";\nconst HOOK_ACCEPTED_BASE="' + self.app.encode() + b'";\n')
        with patch.object(probe, "APP", app), patch.object(probe.subprocess, "run") as git:
            git.return_value.returncode = 0
            self.assertEqual(probe.price_runtime_pins(package, receipt_pins, promoted_pins),
                             {"state": "matched", "matched": 27, "receipt_matched": 27})
            name = next(iter(promoted_pins))
            receipt_pins[name] = "0" * 64
            self.assertEqual(probe.price_runtime_pins(package, receipt_pins, promoted_pins),
                             {"state": "matched", "matched": 27, "receipt_matched": 26})
            (app / name).write_bytes(b"changed")
            self.assertEqual(probe.price_runtime_pins(package, receipt_pins, promoted_pins),
                             {"state": "changed", "matched": 23})
            overlap = {**promoted_pins, "services/0.php": legacy_pins["services/0.php"]}
            self.assertEqual(probe.price_runtime_pins(package, receipt_pins, overlap),
                             {"state": "unavailable"})

    def test_content_requires_independent_approved_pins(self):
        app = self.root / "app"
        (app / "services").mkdir(parents=True)
        dependency = "services/example.php"
        (app / dependency).write_bytes(b"approved source")
        digest = hashlib.sha256(b"approved source").hexdigest()
        feed_reader = app / "hotel-posts-telegram-main19.php"
        feed_reader.write_bytes(b"approved feed reader")
        pins = {dependency: digest, feed_reader.name: hashlib.sha256(feed_reader.read_bytes()).hexdigest()}
        manifest = base64.b64encode(json.dumps(pins).encode())
        approved = probe.approved_content_pins(manifest)
        with patch.object(probe, "APP", app):
            self.assertEqual(probe.content_contract(None, approved)["status"], "no_bound_content_manifest")
            self.assertEqual(probe.content_contract(approved, None)["status"], "receipt_unavailable")
            self.assertEqual(probe.content_contract(approved, approved)["status"], "matched")
            self.assertEqual(probe.content_contract(approved, {})["status"], "changed")
            feed_reader.write_bytes(b"wrong source")
            self.assertEqual(probe.content_contract(approved, approved)["status"], "changed")
        for name in ("services/../config.php", "config.php"):
            with self.subTest(name=name):
                invalid = base64.b64encode(json.dumps({name: digest}).encode())
                with self.assertRaises(ValueError):
                    probe.approved_content_pins(invalid)


if __name__ == "__main__":
    unittest.main()
