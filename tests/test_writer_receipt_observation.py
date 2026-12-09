#!/usr/bin/env python3
"""Exercise the receipt observer on isolated files, with no server access."""

import base64
import fcntl
import hashlib
import json
from pathlib import Path
import re
import subprocess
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
                             {"state": "changed", "matched": 26, "changed_files": [name],
                              "unreadable_files": []})
            overlap = {**promoted_pins, "services/0.php": legacy_pins["services/0.php"]}
            self.assertEqual(probe.price_runtime_pins(package, receipt_pins, overlap),
                             {"state": "unavailable"})

    def test_updated_price_uses_its_installed_pins_without_a_candidate_override(self):
        package = b"sealed fixture"
        digest = hashlib.sha256(package).hexdigest()
        pins = self.record["dependencies_sha256"]
        matched = {"state": "matched", "matched": 27, "receipt_matched": 27}
        with patch.object(probe, "UPDATED_PRICE", digest), patch.object(probe, "sealed_read", return_value=(package, None)), \
                patch.object(probe, "price_runtime_pins", return_value=matched) as compare:
            self.assertEqual(probe.price_seal(pins, digest), {"sha256": "expected", "runtime_pins": matched})
            compare.assert_called_once_with(package, pins, probe.PRICE_PROMOTED_PINS)
        with patch.object(probe, "sealed_read", return_value=(package, None)):
            self.assertEqual(probe.price_seal(pins, digest), {
                "sha256": "expected", "runtime_pins": {"state": "unbound_promoted_profile"},
            })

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


    def test_candidate_agrees_with_existing_exclusive_flock_on_busy_journal(self):
        journal = self.root / "writer.jsonl"
        catalogue = self.root / "catalogue.lock"
        journal.touch()
        catalogue.touch()
        paths = {"journal": journal, "catalogue": catalogue}
        before = {name: probe.lock_stat(path) for name, path in paths.items()}
        with patch.object(probe, "LOCKS", paths), journal.open("rb") as owner, journal.open("rb") as contender:
            fcntl.flock(owner, fcntl.LOCK_EX | fcntl.LOCK_NB)
            with self.assertRaises(BlockingIOError):
                fcntl.flock(contender, fcntl.LOCK_EX | fcntl.LOCK_NB)
            status, state = probe.locks_snapshot(before, {}, {})
            self.assertEqual(status, "observed")
            snapshot = {"same_snapshot": True, "same_lock_observation": True,
                        "locks": {name: dict(before[name], **state[name]) for name in paths}}
            for lane in ("PRICE", "CONTENT"):
                with self.subTest(lane=lane):
                    self.assertEqual(probe.shadow_writer_admission(snapshot, lane), "journal_busy")

    def test_shadow_refuses_migrations_changed_contract_and_revoked_permission(self):
        self.write(json.dumps({**self.record, "pending": 1}))
        pending, _, _ = probe.read_writer_receipt(self.app, self.path)
        self.write(json.dumps(self.record))
        receipt, _, _ = probe.read_writer_receipt(self.app, self.path)
        snapshot = {
            "same_snapshot": True,
            "same_lock_observation": True,
            "locks": {"journal": {"state": "observed", "holders": []}},
            "writer_receipt": receipt,
            "price_package": {"sha256": "expected",
                              "runtime_pins": {"state": "matched", "matched": 27, "receipt_matched": 27}},
            "content_contract": {"status": "matched"},
        }
        changed = {"price_package": "different", "content_contract": {"status": "changed"}}
        for lane in ("PRICE", "CONTENT"):
            with self.subTest(lane=lane):
                self.assertEqual(probe.shadow_writer_admission(snapshot, lane), "authority_unconfirmed")
                self.assertEqual(probe.shadow_writer_admission(snapshot, lane, "confirmed"), "eligible_in_shadow")
                self.assertEqual(probe.shadow_writer_admission(snapshot, lane, "revoked"), "authority_revoked")
                self.assertEqual(probe.shadow_writer_admission(
                    {**snapshot, "writer_receipt": pending}, lane, "confirmed"), "migration_unconfirmed")
                self.assertEqual(probe.shadow_writer_admission(
                    {**snapshot, **changed}, lane, "confirmed"), "contract_changed")
                self.assertEqual(probe.shadow_writer_admission(
                    {**snapshot, "same_lock_observation": False}, lane, "confirmed"), "lock_observation_unconfirmed")


    def test_unrelated_app_run_is_only_a_legacy_price_blocker(self):
        workflow = (Path(__file__).resolve().parents[1] / ".github"
                    / "workflows" / "collect-anytour-tours.yml").read_text()
        match = re.search(r"^([ ]+)app_has_no_writers\(\) \{\n[\s\S]*?^\1\}", workflow, re.M)
        self.assertIsNotNone(match)
        function = "\n".join(line[len(match[1]):] for line in match[0].splitlines())
        app = "pyatkoff/max-search-bot"
        replay = ('app="$1"; standing=; gh() { return 99; };\n' + function
                  + '\napp_has_no_writers "$(cat)"')
        unrelated = {"id": 1, "event": "push", "repository": {"full_name": app},
                     "head_repository": {"full_name": app}}
        for runs, expected in (([], 0), ([unrelated], 1)):
            with self.subTest(active_runs=len(runs)):
                result = subprocess.run(
                    ["bash", "-eu", "-c", replay, "price-shadow", app],
                    input=json.dumps({"total_count": len(runs), "workflow_runs": runs}),
                    text=True, capture_output=True, check=False)
                self.assertEqual(result.returncode, expected, result.stderr)
        observation = {
            "same_snapshot": True, "same_lock_observation": True,
            "locks": {"journal": {"state": "observed", "holders": []}},
            "writer_receipt": {"status": "matched"},
            "price_package": {"sha256": "expected",
                              "runtime_pins": {"state": "matched", "matched": 27, "receipt_matched": 27}},
        }
        self.assertEqual(probe.shadow_writer_admission(observation, "PRICE", "confirmed"), "eligible_in_shadow")


if __name__ == "__main__":
    unittest.main()
