#!/usr/bin/env python3
"""Pair the native migration/approval refusals with receipt-shadow decisions."""

import datetime
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch

import release_isolation_probe as probe


FIXTURES = Path(__file__).with_name("fixtures")
APP_SHA = "a" * 40


def unlocked_observation():
    return {
        "same_snapshot": True, "same_lock_observation": True,
        "locks": {"journal": {"state": "observed", "holders": []}},
        "writer_receipt": {"status": "matched"},
        "price_package": {"sha256": "expected",
                          "runtime_pins": {"state": "matched", "matched": 27, "receipt_matched": 27}},
        "content_contract": {"status": "matched"},
    }


class NativeMigrationAndApproval(unittest.TestCase):
    def test_native_migration_and_both_publishers_refuse_while_schema_is_pending(self):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch).resolve()
            app = root / "app"
            app.mkdir()
            journal = root / "journal.jsonl"
            journal.write_bytes(b"fixture\n")
            private = root / "max-search-bot-private-logs"
            catalogue = private / "hotel-catalogue-releases" / "operation.lock"
            catalogue.parent.mkdir(parents=True)
            catalogue.touch()
            receipt = private / "app-writer-state.json"
            receipt.write_text(json.dumps({
                "schema": "anytour.app-writer-state.v1", "app_sha": APP_SHA,
                "pending": 0, "checksum_mismatch": 0,
                "dependencies_sha256": {"tools/fixture.php": "b" * 64},
            }), encoding="utf-8")
            receipt.chmod(0o600)
            ready, proceed = root / "migration-pending", root / "proceed"
            environment = {
                "PATH": os.environ["PATH"], "FIXTURE_APP_SHA": APP_SHA,
                "FIXTURE_JOURNAL": str(journal), "FIXTURE_READY": str(ready),
                "FIXTURE_PROCEED": str(proceed),
            }
            with subprocess.Popen(["bash", str(FIXTURES / "release_legacy_migration.sh")],
                                  cwd=app, env=environment, stdin=subprocess.DEVNULL,
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) as deploy:
                try:
                    deadline = time.monotonic() + 5
                    while not ready.exists() and deploy.poll() is None and time.monotonic() < deadline:
                        time.sleep(0.01)
                    if not ready.exists():
                        proceed.touch()
                        output, _ = deploy.communicate(timeout=10)
                        self.fail("Native migration did not reach schema confirmation: " + output)
                    paths = {"journal": journal, "catalogue": catalogue}
                    with patch.object(probe, "LOCKS", paths):
                        before = {name: probe.lock_stat(path) for name, path in paths.items()}
                        status, state = probe.locks_snapshot(before, {}, {})
                    self.assertEqual(status, "observed")
                    published, _, _ = probe.read_writer_receipt(APP_SHA, receipt)
                    self.assertEqual(published["status"], "missing")
                    observed = {**unlocked_observation(), "writer_receipt": published,
                                "locks": {name: dict(before[name], **state[name]) for name in paths}}
                    for path in paths.values():
                        with path.open("rb") as contender:
                            with self.assertRaises(BlockingIOError):
                                fcntl.flock(contender, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    # The native contender above is authoritative. /proc/locks
                    # can omit an inherited flock after its original helper exits.
                    expected = "journal_busy" if state["journal"]["holders"] else "receipt_unconfirmed"
                    for lane in ("PRICE", "CONTENT"):
                        with self.subTest(lane=lane):
                            self.assertEqual(probe.shadow_writer_admission(observed, lane, "confirmed"), expected)
                finally:
                    proceed.touch()
                    output, _ = deploy.communicate(timeout=10)
                self.assertEqual(deploy.returncode, 1, output)
                self.assertIn("PENDING: 1", output)
                self.assertNotIn("app_migration_pending_zero=", output)
                self.assertFalse(receipt.exists())
                self.assertEqual(journal.read_bytes(), b"fixture\n")

    def test_native_price_rejects_revoked_standing_policy(self):
        workflow = (Path(__file__).resolve().parents[1] / ".github"
                    / "workflows" / "collect-anytour-tours.yml").read_text()
        match = re.search(r"^([ ]+)verify_standing\(\) \{\n[\s\S]*?^\1\}", workflow, re.M)
        self.assertIsNotNone(match)
        function = "\n".join(line[len(match[1]):] for line in match[0].splitlines())
        replay = ('standing="$1";\n' + function + '\nverify_standing "$(cat)"')
        deadline = (datetime.datetime.now(datetime.timezone.utc)
                    + datetime.timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
        for state, expected in (("active", 0), ("revoked", 1)):
            with self.subTest(state=state):
                policy = "PRICE_NATIVE_POLICY " + json.dumps({
                    "scope": "price-1000-and-baseline-85", "state": state, "expires_at": deadline,
                })
                digest = hashlib.sha256(policy.encode()).hexdigest()
                comment = {"user": {"login": "pyatkoff", "id": 226193297}, "body": policy}
                checked = subprocess.run(["bash", "-eu", "-c", replay, "price-shadow", digest],
                                         input=json.dumps(comment), text=True, capture_output=True,
                                         check=False, timeout=10)
                self.assertEqual(checked.returncode, expected, checked.stderr)
                if state == "revoked":
                    self.assertEqual(probe.shadow_writer_admission(unlocked_observation(), "PRICE", "revoked"),
                                     "authority_revoked")

    def test_native_content_rejects_withdrawn_approved_index(self):
        checked = subprocess.run(["node", str(FIXTURES / "release_legacy_ranked_approval.cjs")],
                                 text=True, capture_output=True, check=True, timeout=10)
        self.assertEqual(json.loads(checked.stdout),
                         {"active": "fixture_index_requested", "revoked": "ranked_input_not_approved"})
        self.assertEqual(probe.shadow_writer_admission(unlocked_observation(), "CONTENT", "revoked"),
                         "authority_revoked")


if __name__ == "__main__":
    unittest.main()
