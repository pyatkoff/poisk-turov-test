import concurrent.futures
import hashlib
import importlib.util
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

script = Path(__file__).resolve().parents[2] / "tools/price-publisher/publisher_store.py"
spec = importlib.util.spec_from_file_location("publisher_store", script)
store_api = importlib.util.module_from_spec(spec)
spec.loader.exec_module(store_api)


class PublisherStore(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.anchor = Path(temporary.name)
        self.store = self.anchor / "store"
        (self.store / "releases").mkdir(parents=True)
        self.owner = os.geteuid()

    def stage(self, content, digest=None):
        digest = digest or hashlib.sha256(content).hexdigest()
        return store_api.stage(self.store, digest, io.BytesIO(content), self.anchor, self.owner)

    def select_fixture(self, package):
        # Model the single rename performed by the already-admitted deployment.
        pending = self.store / "selection.pending"
        pending.write_text(package.stem + "\n")
        pending.chmod(0o444)
        os.replace(pending, self.store / "active.sha256")

    def selected(self):
        return store_api.selected_package(self.store, self.anchor, self.owner)

    def test_stage_does_not_select_and_rejects_wrong_upload(self):
        with self.assertRaisesRegex(ValueError, "staged publisher differs"):
            self.stage(b"wrong", "a" * 64)
        self.assertEqual(list((self.store / "releases").iterdir()), [])
        self.stage(b"accepted")
        with self.assertRaises(FileNotFoundError):
            self.selected()

    def test_concurrent_stage_preserves_one_inode(self):
        def stage_same(_):
            return self.stage(b"one package").stat().st_ino
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            self.assertEqual(len(set(pool.map(stage_same, range(12)))), 1)
        self.assertEqual(len(list((self.store / "releases").iterdir())), 1)

    def test_switch_between_verification_and_open_and_rollback(self):
        old = self.stage(b"previous")
        new = self.stage(b"candidate")
        self.select_fixture(old)
        selected_before_switch = self.selected()
        self.select_fixture(new)
        self.assertEqual(selected_before_switch.read_bytes(), b"previous")
        self.assertEqual(self.selected().read_bytes(), b"candidate")
        self.select_fixture(old)
        self.assertEqual(self.selected(), selected_before_switch)

    def test_rejects_corrupted_incumbent_without_replacing_it(self):
        path = self.stage(b"code")
        path.chmod(0o644)
        path.write_bytes(b"changed")
        path.chmod(0o444)
        with self.assertRaisesRegex(ValueError, "stored publisher differs"):
            self.stage(b"code")
        self.assertEqual(path.read_bytes(), b"changed")

    def test_rejects_writable_or_symlinked_authority(self):
        code = self.stage(b"code")
        self.select_fixture(code)
        selector = self.store / "active.sha256"
        selector.chmod(0o644)
        with self.assertRaisesRegex(ValueError, "untrusted release file"):
            self.selected()
        selector.rename(self.store / "selection")
        selector.symlink_to(self.store / "selection")
        with self.assertRaises(OSError):
            self.selected()
        selector.unlink()
        self.select_fixture(code)
        code.rename(self.store / "other.php")
        code.symlink_to(self.store / "other.php")
        with self.assertRaises(OSError):
            self.selected()
        self.store.chmod(0o777)
        with self.assertRaisesRegex(ValueError, "untrusted directory"):
            self.selected()

    def test_untrusted_parent_and_different_installer(self):
        self.anchor.chmod(0o777)
        with self.assertRaisesRegex(ValueError, "untrusted directory"):
            self.stage(b"no")
        self.anchor.chmod(0o700)
        with patch.object(store_api.os, "geteuid", return_value=self.owner + 1):
            with self.assertRaisesRegex(ValueError, "release installer required"):
                self.stage(b"no")

    def test_start_rejects_owner_and_launches_selected_package_as_collector(self):
        package = self.stage(b"code")
        self.select_fixture(package)
        with (patch.object(store_api.sys, "argv", ["publisher_store.py", "start"]),
              patch.object(store_api, "store_owner", return_value=1001),
              patch.object(store_api, "selected_package", return_value=package),
              patch.object(store_api.os, "execv") as execute):
            for uid in (0, 1001):
                with (patch.object(os, "getuid", return_value=uid),
                      patch.object(os, "geteuid", return_value=uid),
                      self.assertRaises(ValueError)):
                    store_api.main()
            execute.assert_not_called()
            with patch.object(os, "getuid", return_value=1002), patch.object(os, "geteuid", return_value=1002):
                store_api.main()
            execute.assert_called_once_with("/usr/bin/php", ["php", str(package), "--nightly"])

    def test_selector_requires_exact_digest(self):
        sel = self.store / "active.sha256"
        sel.write_bytes(b"d" * 64 + b"\nextra")
        sel.chmod(0o444)
        with self.assertRaisesRegex(ValueError, "invalid active"):
            self.selected()


if __name__ == "__main__":
    unittest.main()
