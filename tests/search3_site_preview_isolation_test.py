"""Check transformations against the real tracked runtime without editing it."""
import importlib.util
from pathlib import Path
import shutil
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("isolation", ROOT / "scripts/build/search3_site_preview_isolation.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class IsolationTest(unittest.TestCase):
    def test_exact_transform_and_source_drift(self):
        with tempfile.TemporaryDirectory() as tmp:
            payload = Path(tmp)
            for name in ("index.php", "home-entry-v1.php", "site-page-shell-v1.php", "poisk-turov-old/index.php"):
                target = payload / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / "v2" / name, target)
            shutil.copyfile(payload / "index.php", payload / "search-page-v2.php")
            shutil.copyfile(payload / "home-entry-v1.php", payload / "index.php")
            visual_assets = ("visual-search/app.js", "visual-search/styles.css")
            (payload / "visual-search").mkdir()
            for name in visual_assets:
                shutil.copyfile(ROOT / "v2" / name, payload / name)
            module.isolate(payload)
            for name in visual_assets:
                self.assertEqual((payload / name).read_bytes(), (ROOT / "v2" / name).read_bytes(), name)
            search = (payload / "search-page-v2.php").read_text()
            for forbidden in ("$bitrixProlog", "$siteConf", "v2_metrika_counter_id()", "web-consultant/widget.js"):
                self.assertNotIn(forbidden, search)
            self.assertIn("$metrikaCounter=0;", search)
            self.assertIn("V2_ANDROMEDA_API_PUBLIC_PATH", search)
            self.assertIn("/_preview/search3-anex-candidate/api-andromeda-search3-preview.php", search)
            self.assertIn("v2_public_path('api-v2.php')", search)
            self.assertIn("v2_public_path('lead-adapter-v2.php')", search)
            for name in ("index.php", "home-entry-v1.php", "site-page-shell-v1.php"):
                self.assertNotIn("$siteConf", (payload / name).read_text())
            legacy = (payload / "poisk-turov-old/index.php").read_text()
            self.assertIn("require dirname(__DIR__) . '/search-page-v2.php';", legacy)
            self.assertNotIn("'/index.php'", legacy)
            self.assertIn("preview-lead-disabled.php", legacy)
            self.assertIn("V2_SEARCH3_PRESENTATION', false", legacy)
            with self.assertRaises(ValueError):
                module.isolate(payload)

    def test_changed_legacy_fallback_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            payload = Path(tmp)
            for name in ("index.php", "home-entry-v1.php", "site-page-shell-v1.php", "poisk-turov-old/index.php"):
                target = payload / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / "v2" / name, target)
            shutil.copyfile(payload / "index.php", payload / "search-page-v2.php")
            shutil.copyfile(payload / "home-entry-v1.php", payload / "index.php")
            legacy = payload / "poisk-turov-old/index.php"
            original = legacy.read_text()
            self.assertEqual(original.count("$root . '/index.php'"), 1)
            legacy.write_text(original.replace("$root . '/index.php'", "$root . '/unexpected.php'"))
            with self.assertRaisesRegex(ValueError, "Preview isolation source drift: index.php"):
                module.isolate(payload)

    def test_provider_identity_bridge_is_packaged_but_not_public_php(self):
        bridge = ROOT / "v2/data/anytour-provider-identity-bridge-v1.php"
        store = (ROOT / "v2/data/anytour-offer-store-v1.php").read_text()
        workflow = (ROOT / ".github/workflows/build-search3-whole-site-preview.yml").read_text()

        self.assertTrue(bridge.is_file())
        self.assertIn("require_once __DIR__ . '/anytour-provider-identity-bridge-v1.php';", store)

        # The whole-site artifact copies v2/data because the DB-first offer store
        # requires this bridge at runtime; it must not be accidentally excluded.
        self.assertIn('v2/ "$payload/"', workflow)
        self.assertNotIn("--exclude='data/'", workflow)
        self.assertNotIn("--exclude='data/**'", workflow)
        self.assertNotIn("--exclude='anytour-provider-identity-bridge-v1.php'", workflow)

        # Internal PHP is deny-by-default in the preview package. Only the three
        # explicit public entry points may override that default; the identity
        # bridge must never become a directly callable HTTP endpoint.
        self.assertIn('<FilesMatch "\\.php$">', workflow)
        self.assertIn('Require all denied', workflow)
        self.assertNotIn('<Files "anytour-provider-identity-bridge-v1.php">', workflow)
        for public_entry in ("index.php", "bundle-v1.php", "preview-lead-disabled.php"):
            self.assertIn(f'<Files "{public_entry}">', workflow)

    def test_offer_first_date_night_contract_is_packaged(self):
        scope = (ROOT / "v2/data/anytour-search-scope-v1.php").read_text()
        index = (ROOT / "v2/data/anytour-offer-scope-index-v1.php").read_text()
        reader = (ROOT / "v2/data/search3-local-results-read-v1.php").read_text()

        # Exact scope remains provenance, while date/night reuse is nominated by
        # overlapping saved scopes and then re-proved from each concrete offer.
        self.assertIn("savedCanContributeToCurrent", scope)
        self.assertIn("$saved['dateTo']<$current['dateFrom']", scope)
        self.assertIn("$saved['nightsTo']<$current['nightsFrom']", scope)
        self.assertIn("compatibleDigests", index)
        self.assertIn("search3_local_cached_offer_matches_scope", reader)
        self.assertIn("$checkin<$scope['dateFrom']||$checkin>$scope['dateTo']", reader)
        self.assertIn("$nights<$scope['nightsFrom']||$nights>$scope['nightsTo']", reader)
        self.assertIn("'partial'=>$mode==='compatible'", reader)
        self.assertIn("'selectionAuthority'=>false", reader)


if __name__ == "__main__":
    unittest.main()
