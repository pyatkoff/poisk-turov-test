#!/usr/bin/env python3
"""Exercise the locked dispatcher and publisher failure boundary without SSH or MySQL."""

import datetime as dt
import importlib.util
import io
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest
from contextlib import contextmanager, redirect_stderr
from types import SimpleNamespace
from unittest import mock


ROOT = pathlib.Path(__file__).resolve().parent
RELEASE = "a" * 40
SPEC = importlib.util.spec_from_file_location("rolling_publication", ROOT / "rolling-publication.py")
rolling = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(rolling)


class RollingDispatchTest(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.home = pathlib.Path(scratch.name)
        self.state = self.home / ".anytour-price-result"
        self.package = self.state / "releases" / RELEASE
        self.package.mkdir(parents=True)
        self.pending = self.state / "publication-pending"
        (self.state / "active-release").write_text(RELEASE + "\n")
        (self.package / "rolling-publication.py").touch()
        self.bin = self.home / "bin"
        self.bin.mkdir()
        child = self.bin / "python3"
        child.write_text(
            '#!/bin/sh\n'
            'if [ "$FIXTURE_CHANGE_MARKER" = 1 ]; then\n'
            '    printf "different marker\\n" > "$HOME/.anytour-price-result/publication-pending"\n'
            'fi\n'
            'exit "$FIXTURE_EXIT"\n'
        )
        child.chmod(0o700)

    def dispatch(self, status, change_marker=False):
        return subprocess.run(
            ["bash", str(ROOT / "dispatch-rolling-price.sh"), str(self.home / "www/anytoour.ru/data"), "both", "31"],
            env={**os.environ, "HOME": str(self.home), "PATH": f"{self.bin}:{os.environ['PATH']}",
                 "FIXTURE_EXIT": str(status), "FIXTURE_CHANGE_MARKER": str(int(change_marker))},
            capture_output=True, text=True, timeout=5,
        )

    def test_only_acknowledged_prewrite_failure_clears_the_current_marker(self):
        refused = self.dispatch(76)
        self.assertEqual(refused.returncode, 76)
        self.assertIn("PRICE_DISPATCH_MANIFEST_READ_FAILED_NO_WRITES", refused.stderr)
        self.assertFalse(self.pending.exists())
        self.assertEqual(self.dispatch(0).returncode, 0)
        self.assertFalse(self.pending.exists())

    def test_unknown_or_timed_out_child_keeps_the_marker_and_blocks_next_dispatch(self):
        for status in (1, 124, 255):
            with self.subTest(status=status):
                result = self.dispatch(status)
                self.assertEqual(result.returncode, 75)
                original = self.pending.read_bytes()
                self.assertEqual(self.dispatch(0).returncode, 75)
                self.assertEqual(self.pending.read_bytes(), original)
                self.pending.unlink()

    def test_acknowledgement_cannot_clear_a_different_marker(self):
        result = self.dispatch(76, change_marker=True)
        self.assertEqual(result.returncode, 75)
        self.assertEqual(self.pending.read_text(), "different marker\n")

    def test_publisher_reports_manifest_failure_before_reaching_writer(self):
        failures = (
            (subprocess.CalledProcessError(255, "fixture-private-command", stderr="fixture-private-response"), "exit=255"),
            (subprocess.TimeoutExpired("fixture-private-command", 18, stderr="fixture-private-response"), "timeout"),
        )
        for failure, reason in failures:
            with self.subTest(failure=type(failure).__name__), self.publisher_fixture() as fixture:
                transfer, writer, _ = fixture
                transfer.manifest.side_effect = [{}, failure]
                stderr = io.StringIO()
                with (mock.patch.object(rolling, "resolve_window", return_value=["2026-12-10", "2026-12-11"]),
                      redirect_stderr(stderr)):
                    with self.assertRaises(SystemExit) as result:
                        rolling.main()
                self.assertEqual(result.exception.code, 76)
                self.assertEqual(stderr.getvalue(), f"PRICE_PUBLICATION_MANIFEST_READ_FAILED {reason}\n")
                self.assertEqual(transfer.manifest.call_count, 2)
                writer.assert_not_called()

    def test_same_dependency_failure_from_the_writer_remains_unknown(self):
        with self.publisher_fixture() as (transfer, writer, day):
            dataset = {"sha256": "a" * 64, "groups": 1, "observations": 1}
            transfer.manifest.return_value = {**dataset, "coarse": dataset, "date": day}
            writer.side_effect = subprocess.CalledProcessError(255, "php")
            with self.assertRaises(subprocess.CalledProcessError):
                rolling.main()
            writer.assert_called_once()

    @contextmanager
    def publisher_fixture(self):
        (self.state / "return_ed25519").touch(mode=0o600)
        journal = self.state / "publication.json"
        journal.write_text(json.dumps({"version": 1, "dates": {}}))
        journal.chmod(0o600)
        day = dt.datetime.now(dt.timezone.utc).date().isoformat()
        account = SimpleNamespace(pw_name="anytoour", pw_dir=str(self.home))
        with (
            mock.patch.object(rolling.pwd, "getpwuid", return_value=account),
            mock.patch.object(pathlib.Path, "home", return_value=self.home),
            mock.patch.object(rolling, "resolve_window", return_value=[day]),
            mock.patch.object(rolling, "fresh_today"),
            mock.patch.object(rolling.os, "umask"),
            mock.patch.object(rolling, "Transfer") as transfer,
            mock.patch.object(rolling, "run_transfer") as writer,
            mock.patch.object(sys, "argv", ["rolling-publication.py", "apply"]),
        ):
            yield transfer.return_value, writer, day


if __name__ == "__main__":
    unittest.main()
