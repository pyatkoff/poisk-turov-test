#!/usr/bin/env python3
"""Replay the source-pinned legacy runtime gates on a temporary Git checkout."""

import base64
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import release_isolation_probe as probe


class LegacyReceiptReplay(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.app = self.root / "app"
        self.app.mkdir()
        self.receipt = self.root / "app-writer-state.json"
        self.php = Path(__file__).with_name("fixtures") / "release_legacy_runtime.php"
        (self.app / "services").mkdir()
        self.price_paths = [f"services/{i}.php" for i in range(23)]
        self.promoted_paths = list(probe.PRICE_PROMOTED_PINS)
        self.content_paths = ["services/0.php", "hotel-posts-telegram-main19.php"]
        self.paths = sorted(set(self.price_paths + self.promoted_paths + self.content_paths))
        for name in self.paths:
            path = self.app / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(name.encode())
        self.git("init", "-q")
        self.base = self.commit("approved")
        self.price_pins = self.git_pins(self.price_paths)
        self.promoted_pins = self.git_pins(self.promoted_paths)
        self.content_pins = self.receipt_pins(self.content_paths)
        self.encoded = base64.b64encode(json.dumps(self.price_pins).encode())
        self.package = (b'<?php\nconst HOOK_RUNTIME_PINS_B64="' + self.encoded
                        + b'";\nconst HOOK_ACCEPTED_BASE="' + self.base.encode() + b'";\n')

    def git(self, *args):
        return subprocess.check_output(
            ["git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
             "-c", "commit.gpgsign=false", *args], cwd=self.app, text=True, timeout=10).strip()

    def commit(self, message):
        self.git("add", ".")
        self.git("commit", "-qm", message)
        return self.git("rev-parse", "HEAD")

    def git_pins(self, names):
        return dict(zip(names, self.git("hash-object", "--", *names).splitlines()))

    def receipt_pins(self, names):
        return {name: hashlib.sha256((self.app / name).read_bytes()).hexdigest() for name in names}

    def observe(self, installed):
        self.receipt.write_text(json.dumps({
            "schema": "anytour.app-writer-state.v1", "app_sha": installed,
            "pending": 0, "checksum_mismatch": 0,
            "dependencies_sha256": self.receipt_pins(self.paths),
        }), encoding="ascii")
        self.receipt.chmod(0o600)
        receipt, pins, _ = probe.read_writer_receipt(installed, self.receipt)
        with patch.object(probe, "APP", self.app):
            return {
                "same_snapshot": True, "same_lock_observation": True,
                "locks": {"journal": {"state": "observed", "holders": []}},
                "writer_receipt": receipt,
                "price_package": {"sha256": "expected", "runtime_pins":
                                  probe.price_runtime_pins(self.package, pins, self.promoted_pins)},
                "content_contract": probe.content_contract(self.content_pins, pins),
            }

    def legacy(self, lane):
        result = subprocess.run(
            ["php", "-n", str(self.php), lane, self.base, self.encoded.decode()],
            cwd=self.app, text=True, capture_output=True, check=True, timeout=10)
        return json.loads(result.stdout)["reason"]

    def test_native_runtime_and_candidate_deny_changed_contract(self):
        (self.app / self.content_paths[0]).write_text("different runtime bytes")
        observed = self.observe(self.commit("changed contract"))
        for lane, legacy in (("PRICE", "hook_publishing_surface_changed"),
                             ("CONTENT", "transfer_installed_application_changed")):
            with self.subTest(lane=lane):
                self.assertEqual(self.legacy(lane), legacy)
                self.assertEqual(probe.shadow_writer_admission(observed, lane, "confirmed"), "contract_changed")

    def test_candidate_ignores_app_sha_advance_with_compatible_files(self):
        (self.app / "unrelated.txt").write_text("unrelated APP change")
        observed = self.observe(self.commit("unrelated"))
        self.assertEqual(self.legacy("PRICE"), "eligible")
        self.assertEqual(self.legacy("CONTENT"), "transfer_installed_application_changed")
        for lane in ("PRICE", "CONTENT"):
            with self.subTest(lane=lane):
                self.assertEqual(probe.shadow_writer_admission(observed, lane, "confirmed"), "eligible_in_shadow")


if __name__ == "__main__":
    unittest.main()
