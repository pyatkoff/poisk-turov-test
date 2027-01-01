#!/usr/bin/env python3
"""Execute guarded Search3 PHP entries in isolated fixtures, with network disabled.

Source-only checks do not replace this suite. Missing PHP returns 77, not success.
No production configuration, supplier operation or application is used.
"""
from __future__ import annotations

import hashlib
import http.client
from html.parser import HTMLParser
import json
import os
from unittest.mock import patch
from pathlib import Path
import re
import shutil
import socket
import subprocess
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]
PHP = shutil.which("php")
BASELINE = ROOT / "tests/fixtures/search3-preview-entry-before-public.php"
BOOT = """
$_SERVER['SCRIPT_NAME'] = $argv[2];
$_SERVER['QUERY_STRING'] = $argv[3];
$_SERVER['REQUEST_URI'] = $argv[5];
$_SERVER['HTTP_HOST'] = 'anytoour.ru';
$_SERVER['DOCUMENT_ROOT'] = $argv[4];
parse_str($argv[3], $_GET);
register_shutdown_function(function () {
    fwrite(STDERR, json_encode(['status'=>http_response_code() ?: 200,
        'site_config_loaded'=>!empty($GLOBALS['TEST_SITE_CONFIG_LOADED']),
        'counter_loaded'=>!empty($GLOBALS['TEST_COUNTER_LOADED'])]));
});
require $argv[1];
"""


class Page(HTMLParser):
    def __init__(self, html: str):
        super().__init__(convert_charrefs=True)
        self.scripts, self.resources, self.configs, self.nodes = [], [], [], []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        self.nodes.append((tag, values))
        if tag == "script":
            self.scripts.append(values.get("src"))
        for key in ("src", "href", "data-offer-list-src", "data-hotel-details-src", "data-flight-picker-src"):
            if key in values:
                self.resources.append(values[key])
        if "data-search3-public-config" in values:
            self.configs.append(json.loads(values["data-search3-public-config"]))


@unittest.skipUnless(PHP, "A real PHP CLI is unavailable; entry rendering is not verified")
class PublicEntryTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="search3-public-entry-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name) / "site"
        self.visual = self.root / "visual-search"
        self.visual.mkdir(parents=True)
        self.docroot = Path(self.tmp.name) / "production-document-root"
        self.docroot.mkdir()
        for name in ("index.php", "index.html", "entry-v1.php", "public-entry-v1.php"):
            shutil.copyfile(ROOT / "v2/visual-search" / name, self.visual / name)
        (self.root / "poisk-turov").mkdir()
        shutil.copyfile(self.visual / "public-entry-v1.php", self.root / "poisk-turov/index.php")
        html = (self.visual / "index.html").read_text()
        php = (self.visual / "entry-v1.php").read_text()
        refs = set(re.findall(r'''(?:src|href|data-[a-z-]+-src)="(\.\.?/[^"?]+)"''', html))
        refs.update(re.findall(r"'(\.\.?/[^']+\.js)'", php))
        for ref in refs:
            target = self.visual / ref
            target.parent.mkdir(parents=True, exist_ok=True)
            if not target.exists():
                target.write_text("fixture resource: " + ref)
        # These are test-only dependencies, never the developer's private configuration.
        for name in ("site-header-v2.php", "phone-value.php", "asset-version-v1.php", "site-path-v1.php"):
            shutil.copyfile(ROOT / "v2" / name, self.root / name)
        (self.root / "analytics-config.php").write_text("<?php function v2_metrika_counter_id(){ $GLOBALS['TEST_COUNTER_LOADED']=true; return 12345; }")
        shutil.copyfile(ROOT / "v2/seo-config.php", self.root / "seo-config.php")
        (self.docroot / "site_conf.php").write_text("<?php $GLOBALS['TEST_SITE_CONFIG_LOADED']=true; $params=['SEO_INDEXABLE'=>true,'SEO_INDEXABLE_PATHS'=>['/poisk-turov/']];")
        prolog = self.docroot / "bitrix/modules/main/include/prolog_before.php"
        prolog.parent.mkdir(parents=True)
        prolog.write_text("<?php throw new RuntimeException('A second Bitrix bootstrap is forbidden');")
        self.profile()

    def profile(self, profile="review", scenario="family", **extra):
        (self.visual / "public-build.json").write_text(json.dumps({"schemaVersion": 1, "profile": profile, "scenario": scenario, **extra}))

    def render(self, entry=None, route="/poisk-turov/", query="", uri=None):
        if uri is None:
            uri = route + ("?" + query if query else "")
        result = subprocess.run([
            PHP, "-d", "allow_url_fopen=0", "-d", "allow_url_include=0", "-d", "display_errors=stderr",
            "-r", BOOT, str(entry or self.root / "poisk-turov/index.php"), route, query, str(self.docroot), uri,
        ], text=True, capture_output=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout, json.loads(result.stderr)

    def test_only_clean_anonymous_live_html_revalidates(self):
        # The CLI SAPI does not expose response headers. Serve only this isolated
        # fixture on loopback to verify both the real status and the response body.
        self.profile("live")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        server = subprocess.Popen([
            PHP, "-n", "-d", "allow_url_fopen=0", "-d", "allow_url_include=0",
            "-S", f"127.0.0.1:{port}", "-t", str(self.root),
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.addCleanup(server.wait, timeout=5)
        self.addCleanup(server.terminate)

        def fetch(path="/poisk-turov/", method="GET", **headers):
            connection = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            try:
                connection.request(method, path, headers={"Host": "anytoour.ru", **headers})
                response = connection.getresponse()
                if response.getheader("ETag"):
                    self.assertEqual(response.getheader("Vary"), "Cookie, Authorization")
                return (response.status, response.getheader("Cache-Control"),
                        response.getheader("ETag"), response.read())
            finally:
                connection.close()

        for _ in range(100):
            self.assertIsNone(server.poll(), "fixture server exited")
            try:
                first = fetch()
                break
            except ConnectionRefusedError:
                time.sleep(0.02)
        else:
            self.fail("fixture server unavailable")
        tag = 'W/"' + hashlib.sha256(first[3]).hexdigest() + '"'
        self.assertIn(b"data-search3-empty", first[3])
        self.assertEqual(first[:3], (200, "private, max-age=60, must-revalidate", tag))
        match = {"If-None-Match": tag}
        self.assertEqual(fetch(**match), (304, "private, max-age=60, must-revalidate", tag, b""))
        self.assertEqual(fetch(**{"If-None-Match": 'W/"outdated"'}), first)
        # The public compression filter adds a suffix to the opaque weak ETag.
        compressed = tag[:-1] + '-gzip"'
        gzip_match = {"If-None-Match": compressed, "Accept-Encoding": "gzip"}
        self.assertEqual(fetch(**gzip_match), (304, first[1], compressed, b""))
        # If-None-Match uses weak comparison, including lists with commas
        # inside quoted opaque values. Preserve the exact gzip suffix.
        for value, expected in [
            ('"other,version", ' + tag, tag),
            (tag + ', W/"old"', tag),
            (tag[2:], tag),
            ('W/"old",\t' + compressed[2:], compressed),
            ('"old", ' + compressed + ', "other"', compressed),
        ]:
            with self.subTest(value=value):
                self.assertEqual(fetch(**{"If-None-Match": value}), (304, first[1], expected, b""))
        for value in ('"old", "stale"', tag + ', invalid', 'broken, ' + tag,
                      '*, ' + tag, '"unclosed, ' + tag, 'w/' + tag[2:], compressed + ', ' + tag):
            self.assertEqual(fetch(**{"If-None-Match": value}), first)
        for other in (tag[:-1] + '-gzip-gzip"', tag[:-1] + '-other"', 'W/"outdated-gzip"', '*'):
            self.assertEqual(fetch(**{"If-None-Match": other}), first)
        for override in [
            {"path": "/poisk-turov/?searched=1"}, {"path": "/poisk-turov/index.php"},
            {"method": "POST"}, {"method": "HEAD"}, {"Cookie": "session=test"},
            {"Authorization": "Basic dGVzdDp0ZXN0"},
        ]:
            with self.subTest(override=override):
                self.assertEqual(fetch(**override, **match)[:3], (200, "no-store", None))
                self.assertEqual(fetch(**override, **gzip_match)[:3], (200, "no-store", None))
                self.assertEqual(fetch(**override, **{"If-None-Match": '"old", ' + tag})[:3],
                                 (200, "no-store", None))
        site = self.root / "site_conf.php"
        for policy in ["Set-Cookie: session=test", "Cache-Control: no-store", "Pragma: no-cache"]:
            site.write_text(f"<?php header('{policy}');")
            self.assertEqual(fetch(**match)[:3], (200, "no-store", None))
        site.write_text("<?php")
        (self.visual / "app.js").write_text("/* changed dependency */")
        changed = fetch(**match)
        self.assertEqual(fetch(**gzip_match), changed)
        self.assertEqual(changed[:2], (200, "private, max-age=60, must-revalidate"))
        self.assertNotEqual(changed[2], tag)
        self.assertNotEqual(changed[3], first[3])
        self.profile("review")
        self.assertEqual(fetch(**match)[:3], (200, "no-store", None))
        (self.visual / "public-build.json").write_text("invalid")
        self.assertEqual(fetch(**match)[:3], (503, "no-store", None))

    def install_home(self):
        for name in ("home-entry-v1.php", "home-v1.php", "site-footer-v1.php", "assets.php",
                     "bundle-manifest-v1.php", "form-defaults.php"):
            shutil.copyfile(ROOT / "v2" / name, self.root / name)
    @patch.dict(os.environ, {"ANYTOUR_SEARCH3_FORM_START_V1": "0"})
    def test_departures_preload_only_on_clean_live_home_and_search(self):
        self.install_home()
        expected = {"rel": "preload", "as": "fetch", "href": "/data/departures-v1.php", "crossorigin": "anonymous"}
        for route, entry in (("/", self.root / "home-entry-v1.php"), ("/poisk-turov/", None)):
            for profile, prefix, query, uri, preload in (
                ("live", "", "", route, True),
                ("live", "", "from=33&country=1&q=sea", route + "?from=33&country=1&q=sea", False),
                ("live", "", "origin=Москва", route, False),
                ("live", "", "", route + "?unknown=1", False),
                ("live", "", "", route + "index.php", False),
                ("review", "", "", route, False),
                ("review", "/_preview/search3-site-candidate", "", "/_preview/search3-site-candidate" + route, False),
            ):
                with self.subTest(profile=profile, uri=uri, query=query):
                    self.profile(profile)
                    html, status = self.render(entry, prefix + route + "index.php", query, uri)
                    self.assertEqual(status["status"], 200)
                    page = Page(html)
                    hints = [attrs for tag, attrs in page.nodes if tag == "link" and attrs.get("as") == "fetch"]
                    self.assertEqual(hints, [expected] if preload else [])
                    self.assertEqual(page.resources.count(expected["href"]), int(preload))
                    scripts = [a["href"] for t, a in page.nodes if t == "link" and a.get("as") == "script"]
                    critical = [src for src in page.scripts if src and src.startswith(("/visual-search/app.js?", "/prototype-search/data.js?"))]
                    self.assertCountEqual(scripts, critical if preload else [])
                    starters = [a for t, a in page.nodes if "data-search3-start" in a]
                    self.assertEqual(len(starters), int(preload))
                    self.assertNotIn("data-search3-combined", html)
                    self.assertEqual("<style data-search3-home>" in html, preload and route == "/")
                    if preload:
                        self.assertEqual(starters[0]["data-search3-start"], "1")
                        self.assertTrue(starters[0]["src"].startswith("/visual-search/public-config-v1.js?v="))
                        self.assertIn("defer", starters[0])
                        executable = [a.get("src") for t, a in page.nodes
                                      if t == "script" and a.get("type") != "application/ld+json"]
                        self.assertEqual(executable[0], starters[0]["src"])
                        self.assertTrue(all(executable), "no inline bootstrap scripts")
                        self.assertEqual(executable.count(starters[0]["src"]), 1)
                    marked = [(t, a) for t, a in page.nodes if "data-search3-empty" in a]
                    self.assertEqual([t for t, a in marked], ["script", "form"] if preload else [])
                    if preload:
                        self.assertEqual(len(scripts), 2)
                        self.assertTrue(marked[0][1]["src"].startswith("/prototype-search/data.js?v="))
                        self.assertEqual(marked[1][1]["aria-busy"], "true")
                        self.assertEqual(marked[1][1]["id"], "search-form")
                        self.assertEqual(html.count('id="search-form"'), 1)
                        self.assertIn('id="destination-label">Загрузка…<', html)
                        config = next(src for src in page.scripts if src and src.startswith("/visual-search/public-config-v1.js?"))
                        self.assertLess(page.resources.index(expected["href"]), page.resources.index(config))

    def install_compact_home(self):
        self.install_home()
        self.profile("live")
        # Exercise the actual inlined home and search branches. Both reorder script hints.
        for name in ("design-system-v2.css", "home-v1.css", "site-footer-v1.css"):
            (self.root / name).write_text("/* " + name + " */")
        for name, owner in (("home-form-v1.js", "app.js"), ("home-form-v1.css", "styles.css"),
                            ("home-mobile-v1.css", "mobile-controls-v1.css")):
            digest = hashlib.sha256((self.visual / owner).read_bytes()).hexdigest()
            (self.visual / name).write_text("/* Search3 home " + digest + " */\n")

    def test_home_cover_versions_are_read_once_and_rechecked_on_next_render(self):
        self.install_compact_home()
        jpeg, avif = "home-hero-v1-680.jpg", "home-hero-v1-680.avif"
        for name in (jpeg, avif, "home-hero-v1.jpg", "home-hero-v1-1100.avif"):
            shutil.copyfile(ROOT / "v2" / name, self.root / name)
        helper = self.root / "asset-version-v1.php"
        source = helper.read_text().replace("    $hash = @hash_file", """
    if (str_starts_with(basename($path), 'home-hero-')) {
        file_put_contents(__DIR__ . '/reads', basename($path) . PHP_EOL, FILE_APPEND);
    }
    $hash = @hash_file""")
        helper.write_text(source)
        def render():
            (self.root / "reads").write_text("")
            html, status = self.render(self.root / "home-entry-v1.php", "/index.php", "", "/")
            self.assertEqual(status["status"], 200)
            reads = (self.root / "reads").read_text().splitlines()
            self.assertEqual(reads.count(jpeg), 1)
            self.assertEqual(len(reads), len(set(reads)))
            return html
        self.assertIn(avif + "?v=5b49e53cf8fe463f", render())
        for name in (avif, jpeg):
            target = self.root / name
            original = target.read_bytes()
            target.write_bytes(b"!" + original[1:])
            html = render()
            self.assertNotIn(avif, html)
            self.assertIn(jpeg + "?v=" + hashlib.sha256((self.root / jpeg).read_bytes()).hexdigest()[:16], html)
            target.write_bytes(original)

    def test_meal_catalog_preload_requires_clean_live_form_and_all_local_readers(self):
        self.install_compact_home()
        original = Page(self.render()[0])
        pins = [a["href"].split("?v=")[1] for t, a in original.nodes if t == "link" and a.get("rel") == "stylesheet"]
        self.assertEqual(len(pins), 3)
        (self.visual / "initial-form-v1.css").write_text("/* Search3 " + " ".join(pins) + " */body{color:black}")
        data = self.root / "data"
        data.mkdir(exist_ok=True)
        files = [data / name for name in ("db-v1.php", "anytour-search-meal-catalog-v1.php", "search3-meal-catalog-read-v1.php")]
        for path in files:
            path.write_text("<?php throw new RuntimeException('No database reads during rendering');")
        url = "/data/search3-meal-catalog-read-v1.php"
        # A file at the expected URL is not sufficient. In particular older
        # versions may convert numeric identifiers to numbers in JSON.
        with patch.dict(os.environ, {"ANYTOUR_SEARCH3_FORM_START_V1": "0"}):
            for route, entry in (("/", self.root / "home-entry-v1.php"), ("/poisk-turov/", None)):
                unverified, _ = self.render(entry, route + "index.php", "", route)
                self.assertNotIn(url, unverified)
                self.assertNotIn("data-search3-meals", unverified)
        shutil.copyfile(ROOT / "v2" / url.lstrip("/"), files[-1])
        hint = {"rel": "preload", "as": "fetch", "href": url, "crossorigin": "anonymous"}
        destination = "/_preview/search3-local-candidate/data/search3-destination-read-v1.php?action="
        for route, entry in (("/", self.root / "home-entry-v1.php"), ("/poisk-turov/", None)):
            for profile, flag, query, missing in (
                ("live", "0", "", None), ("live", "1", "", None), ("review", "0", "", None),
                ("live", "0", "country=4", None), ("live", "0", "country=4&searched=1", None),
                *(("live", "0", "", path) for path in files),
            ):
                with self.subTest(route=route, profile=profile, flag=flag, query=query, missing=missing):
                    self.profile(profile)
                    if missing:
                        missing.rename(missing.with_suffix(".off"))
                    try:
                        with patch.dict(os.environ, {"ANYTOUR_SEARCH3_FORM_START_V1": flag}):
                            html, status = self.render(entry, route + "index.php", query, route + ("?" + query if query else ""))
                    finally:
                        if missing:
                            missing.with_suffix(".off").rename(missing)
                    self.assertEqual(status["status"], 200)
                    page = Page(html)
                    clean = profile == "live" and not query
                    enabled = clean and flag == "0" and not missing
                    self.assertEqual(page.resources.count(url), int(enabled))
                    marked = [(t, a) for t, a in page.nodes if "data-search3-meals" in a]
                    self.assertEqual(html.count("data-search3-meals"), int(enabled))
                    if not clean:
                        self.assertFalse(marked)
                        continue
                    starter = [(t, a) for t, a in page.nodes if "data-search3-start" in a]
                    self.assertEqual(len(starter), 1)
                    tag, config = starter[0]
                    self.assertEqual(tag, "script")
                    self.assertEqual(config["data-search3-start"], "1")
                    self.assertTrue(config["src"].startswith("/visual-search/public-config-v1.js?v="))
                    self.assertEqual(marked, starter if enabled else [])
                    if enabled:
                        self.assertEqual(config["data-search3-meals"], "1")
                        self.assertEqual(page.nodes.count(("link", hint)), 1)
                    fetches = [a["href"] for t, a in page.nodes if t == "link" and a.get("as") == "fetch"]
                    expected = ["/data/departures-v1.php"] + ([url] if enabled else [])
                    if route == "/":
                        expected.append(destination + "countries&departureId=1")
                    self.assertEqual(fetches, [destination + "form_start"] if flag == "1" else expected)
                    if not enabled:
                        continue
                    self.assertEqual(page.scripts.count(config["src"]), 1)
                    self.assertEqual(html.count('as="script" href="' + config["src"] + '"'), 1)
                    if route == "/":
                        self.assertIn("data-search3-sheet=", html)
                        self.assertLess(html.index(url), html.index("data-search3-sheet="))
                        self.assertLess(html.index(url), html.index('as="script"'))
                        self.assertLess(html.index(config["src"]), html.index("data-search3-sheet="))

    def test_combined_read_requires_server_opt_in_and_clean_live_entry(self):
        self.install_home()
        url = "/_preview/search3-local-candidate/data/search3-destination-read-v1.php?action=form_start"
        for route, entry in (("/", self.root / "home-entry-v1.php"), ("/poisk-turov/", None)):
            for profile, flag, query, enabled in (
                ("live", "1", "", True), ("live", "true", "", False),
                ("live", "1", "country=4", False), ("review", "1", "", False),
                ("live", "0", "ANYTOUR_SEARCH3_FORM_START_V1=1", False),
            ):
                with self.subTest(route=route, profile=profile, flag=flag, query=query):
                    self.profile(profile)
                    with patch.dict(os.environ, {"ANYTOUR_SEARCH3_FORM_START_V1": flag}):
                        html, status = self.render(entry, route + "index.php", query, route + ("?" + query if query else ""))
                    self.assertEqual(status["status"], 200)
                    page = Page(html)
                    self.assertEqual(page.resources.count(url), int(enabled))
                    marked = [a for t, a in page.nodes if "data-search3-combined" in a]
                    self.assertEqual(len(marked), int(enabled))
                    if enabled:
                        hints = [a for t, a in page.nodes if t == "link" and a.get("as") == "fetch"]
                        self.assertEqual(hints, [{"rel": "preload", "as": "fetch", "href": url, "crossorigin": "anonymous"}])
                        self.assertNotIn("/data/departures-v1.php", page.resources)
                        self.assertTrue(marked[0]["src"].startswith("/visual-search/public-config-v1.js?v="))
                        self.assertEqual(marked[0]["data-search3-combined"], "1")
                        self.assertEqual(marked[0]["data-search3-start"], "1")
                        self.assertIn("defer", marked[0])

    def test_results_capability_never_preloads_a_catalog(self):
        self.install_home()
        for profile, flag, query, route, active in (
            ("live", "1", "country=4&searched=1", "/poisk-turov/", True),
            ("live", "0", "country=4&searched=1", "/poisk-turov/", True),
            ("review", "1", "country=4&searched=1", "/poisk-turov/", False),
            ("live", "1", "searched=1", "/", False),
            ("live", "1", "searched=10", "/poisk-turov/", False),
            ("live", "1", "unsearched=1", "/poisk-turov/", False),
        ):
            with self.subTest(route=route, profile=profile, flag=flag, query=query):
                self.profile(profile)
                entry = self.root / "home-entry-v1.php" if route == "/" else None
                with patch.dict(os.environ, {"ANYTOUR_SEARCH3_FORM_START_V1": flag}):
                    html, status = self.render(entry, route + "index.php", query, route + "?" + query)
                self.assertEqual(status["status"], 200)
                page = Page(html)
                marked = [a for t, a in page.nodes if "data-search3-receive" in a]
                self.assertEqual(len(marked), int(active))
                if active:
                    self.assertTrue(marked[0]["src"].startswith("/visual-search/public-config-v1.js?v="))
                    self.assertEqual(page.scripts[0], marked[0]["src"])
                    self.assertEqual(marked[0]["data-search3-receive"], "1" if flag == "1" else "separate")
                    # The receiver waits for the adjacent deferred mapper, before data.js.
                    tag, mapper = page.nodes[page.nodes.index(("script", marked[0])) + 1]
                    self.assertEqual(tag, "script")
                    self.assertIn("defer", mapper)
                    self.assertTrue(mapper["src"].startswith("/visual-search/public-url-v1.js?v="))
                    self.assertEqual(page.scripts.count(mapper["src"]), 1)
                self.assertNotIn("form_start", html)
                self.assertNotIn('as="fetch"', html)
                self.assertNotIn("data-search3-start", html)

    def test_inline_sheet_reuses_version_and_detects_same_size_atomic_replacement(self):
        sheet = self.visual / "home-form-v1.css"
        old, new = b".a{color:red}", b".b{color:red}"
        sheet.write_bytes(old)
        pending = sheet.with_suffix(".next")
        pending.write_bytes(new)
        os.utime(pending, (sheet.stat().st_atime, sheet.stat().st_mtime))
        probe = r"""
        function file_get_contents($path, $include=false, $context=null, $offset=0, $length=null) {
            $GLOBALS['reads']++;
            $handle = fopen($path, 'rb');
            try { return stream_get_contents($handle, $length, $offset); }
            finally { fclose($handle); }
        }
        define('V2_VISUAL_ENTRY_ALLOWED', true);
        require $argv[1];
        $versions = [];
        $reads = 0;
        $url = v2_visual_search_public_asset_url('./home-form-v1.css', ['resourceBase'=>'/visual-search/'], $versions);
        $first = v2_visual_sheet($argv[2], $versions, 90000);
        $limited = v2_visual_sheet($argv[2], $versions, 4);
        if (!rename($argv[3], $argv[2])) exit(2);
        $second = v2_visual_sheet($argv[2], $versions, 90000);
        $digest = v2_visual_asset_digest($argv[2], $versions);
        echo json_encode([$reads, $url, $first, $limited, $second, $digest], JSON_THROW_ON_ERROR);
        """
        run = subprocess.run([PHP, "-n", "-d", "disable_functions=file_get_contents,hash_file",
                              "-d", "allow_url_fopen=0", "-r", probe, str(self.visual / "entry-v1.php"),
                              str(sheet), str(pending)], capture_output=True, text=True, timeout=10)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        first, second = (hashlib.sha256(data).hexdigest() for data in (old, new))
        self.assertEqual(json.loads(run.stdout), [
            2, "/visual-search/home-form-v1.css?v=" + first[:12],
            [old.decode(), first], None, [new.decode(), second], second])

    def test_first_paint_uses_current_styles_on_empty_search_only(self):
        self.profile("live")
        path = self.visual / "initial-form-v1.css"

        def search(query=""):
            uri = "/poisk-turov/" + ("?" + query if query else "")
            html, status = self.render(query=query, uri=uri)
            self.assertEqual(status["status"], 200)
            return html

        original = search()
        links = [a["href"] for t, a in Page(original).nodes if t == "link" and a.get("rel") == "stylesheet"]
        self.assertEqual(len(links), 3)
        pins = " ".join(link.split("?v=")[1] for link in links)
        self.assertNotIn("data-search3-initial", original)
        prefix = "/* Search3 " + pins + " */"
        path.write_text(prefix + "body{color:black}")
        fast = search()
        self.assertIn("<style data-search3-initial>", fast.split("</head>")[0])
        for kind in ("fetch", "script"):
            self.assertLess(fast.index(f'as="{kind}"'), fast.index("<style data-search3-initial>"))
        self.assertNotIn('rel="stylesheet"', fast.split("</head>")[0])
        page = Page(fast)
        self.assertEqual([a["href"] for t, a in page.nodes if t == "link" and a.get("as") == "style"], links)
        self.assertEqual([a["href"] for t, a in page.nodes if t == "link" and a.get("rel") == "stylesheet"], links)
        self.assertLess(fast.index("</form>"), fast.index('rel="stylesheet"'))
        self.assertEqual(page.scripts, Page(original).scripts)
        scripts = [a for t, a in page.nodes if t == "script" and a.get("src")]
        self.assertIn("data-search3-start", scripts[0])
        self.assertNotIn("defer", scripts[0])
        self.assertTrue(all("defer" in a for a in scripts[1:]))
        self.assertEqual(fast.count('as="script" href="' + page.scripts[0] + '"'), 1)
        self.assertLess(fast.index("</form>"), fast.index('src="' + page.scripts[0] + '"'))
        self.assertLess(fast.index('src="' + page.scripts[-1] + '"'), fast.index('rel="stylesheet"'))
        self.assertTrue(all("defer" in a for t, a in Page(original).nodes if t == "script" and a.get("src")))
        self.assertNotIn("data-search3-initial", search("country=4"))
        other = "/* Search3 " + " ".join(["a" * 12] * 3) + " */"
        for first, second in [(prefix, other), (other, prefix)]:
            path.write_text(first + "\n" + second + "\nbody{color:black}")
            pair = search()
            self.assertIn("<style data-search3-initial>", pair)
            self.assertEqual(pair.count(prefix), 1)
            self.assertNotIn(other, pair)
        mixed = pins.split()
        mixed[0] = "a" * 12
        path.write_text(other + "\n/* Search3 " + " ".join(mixed) + " */\nbody{color:black}")
        self.assertEqual(search(), original)
        for bad in ["stale", prefix + "</style>", prefix + "a" * 40001]:
            path.write_text(bad)
            self.assertEqual(search(), original)
        path.write_text(prefix + "body{color:black}")
        (self.visual / "styles.css").write_text("body{color:red}")
        self.assertNotIn("data-search3-initial", search())

    def test_review_profile_controls_graph_and_visible_disclosure_not_query(self):
        trap = "<?php throw new RuntimeException('Review must not load production configuration');"
        for target in (self.root / "analytics-config.php", self.root / "seo-config.php", self.docroot / "site_conf.php"):
            target.write_text(trap)
        (self.root / "data").mkdir()
        (self.root / "data/hotel-popularity-v1.php").write_text(trap)
        for route, prefix in (("/poisk-turov/", ""), ("/poisk-turov/index.php", ""),
                              ("/_preview/search3-site-candidate/poisk-turov/", "/_preview/search3-site-candidate")):
            with self.subTest(route=route):
                html, status = self.render(route=route, query="profile=live&scenario=live&leadApi=/lead-adapter-v2.php&from=2&origin=Москва&country=1")
                self.assertEqual(status, {"status": 200, "site_config_loaded": False, "counter_loaded": False})
                page = Page(html)
                self.assertEqual(len(page.configs), 1)
                cfg = page.configs[0]
                self.assertEqual((cfg["profile"], cfg["scenario"], cfg["metrikaCounter"]), ("review", "family", 0))
                self.assertEqual(cfg["resourceBase"], prefix + "/visual-search/")
                self.assertEqual(cfg["leadApi"], "/_preview/search3-next-candidate/preview-lead-disabled.php")
                self.assertEqual(len(page.scripts), 11)
                self.assertTrue(page.scripts[0].startswith(prefix + "/visual-search/public-config-v1.js?v="))
                self.assertTrue(page.scripts[-1].startswith(prefix + "/visual-search/app.js?v="))
                self.assertFalse(any("analytics" in src or "live-bridge" in src for src in page.scripts))
                self.assertIn("Проверочная версия: сохранённые/тестовые данные, заявки не отправляются.", html)
                self.assertNotIn('id="fixture-scenario"', html)
                self.assertNotIn('class="private-badge"', html)
                self.assertNotIn("<base", html.lower())
                self.assertFalse(any(ref.startswith(("./", "../")) for ref in page.resources))
                self.assertEqual(html.count('type="button" data-action="top" aria-current="page"'), 2)
                self.assertEqual(len(page.scripts), len(set(page.scripts)))

    def test_same_asset_is_hashed_once_per_render_and_replacement_invalidates_projection(self):
        self.profile("live")
        source = self.root / "prototype-search/data.js"
        original = source.read_bytes()
        replacement = b"!" + original[1:]
        self.assertNotEqual(original, replacement)
        pins = " ".join(hashlib.sha256(p.read_bytes()).hexdigest()
                        for p in (source, self.visual / "public-config-v1.js"))
        (self.visual / "public-data-v1.js").write_text("/* Search3 publicdata " + pins + " */\n")
        pending = source.with_suffix(".pending")
        pending.write_bytes(replacement)
        os.utime(pending, (source.stat().st_atime, source.stat().st_mtime))
        # Count actual reads in one PHP process. The second render sees an
        # atomic replacement with unchanged length and modification time.
        probe = r"""
        function hash_file($algo, $path) {
            $GLOBALS['reads'][realpath($path)] = ($GLOBALS['reads'][realpath($path)] ?? 0) + 1;
            return hash($algo, file_get_contents($path));
        }
        define('V2_VISUAL_ENTRY_ALLOWED', true);
        $_SERVER['REQUEST_METHOD']='GET';
        $_SERVER['REQUEST_URI']=$_SERVER['SCRIPT_NAME']='/poisk-turov/';
        $_SERVER['QUERY_STRING']='';
        $_SERVER['HTTP_HOST']='anytoour.ru';
        require $argv[1].'/entry-v1.php';
        $config = v2_visual_search_public_config(v2_visual_search_public_build($argv[1].'/public-build.json'), '');
        for ($i=0; $i<2; $i++) {
            $reads = [];
            $html = v2_visual_search_render('public-live', $config);
            // Reuse a separate map across the swap to exercise file identity
            // independently of the fresh per-render map.
            $observed = $reads;
            $cache ??= [];
            $result[] = [$html, $observed, v2_visual_asset_digest($argv[3], $cache)];
            if (!$i && !rename($argv[2], $argv[3])) exit(2);
        }
        echo json_encode($result, JSON_THROW_ON_ERROR);
        """
        run = subprocess.run([PHP, "-n", "-d", "disable_functions=hash_file", "-d", "allow_url_fopen=0",
                              "-r", probe, str(self.visual), str(pending), str(source)],
                             text=True, capture_output=True, timeout=10)
        self.assertEqual(run.returncode, 0, run.stderr)
        (first, reads, old), (second, changed, new) = json.loads(run.stdout)
        self.assertEqual(old, hashlib.sha256(original).hexdigest())
        self.assertEqual(new, hashlib.sha256(replacement).hexdigest())
        self.assertEqual(first.count("/visual-search/public-data-v1.js?v="), 2)
        self.assertNotIn("/visual-search/public-data-v1.js?", second)
        self.assertEqual(second.count("/prototype-search/data.js?v=" + hashlib.sha256(replacement).hexdigest()[:12]), 2)
        for counts, path in ((reads, self.visual / "public-data-v1.js"), (reads, self.visual / "public-config-v1.js"),
                             (changed, source), (changed, self.visual / "app.js")):
            self.assertEqual(counts[str(path.resolve())], 1, str(path))

    def test_public_data_pins_both_sources_and_the_matching_preload(self):
        target = self.visual / "public-data-v1.js"
        owners = [self.root / "prototype-search/data.js", self.visual / "public-config-v1.js"]
        pins = " ".join(hashlib.sha256(path.read_bytes()).hexdigest() for path in owners)
        target.write_text("/* Search3 publicdata " + pins + " */\n'use strict';\n")
        self.assertNotIn("public-data-v1.js", self.render()[0])
        self.profile("live")
        uri = "/poisk-turov/"
        for query in ("", "country=4&searched=1"):
            html, status = self.render(query=query, uri=uri + ("?" + query if query else ""))
            self.assertEqual(status["status"], 200)
            self.assertNotIn("/prototype-search/data.js?", html)
            src, = [s for s in Page(html).scripts if s.startswith("/visual-search/public-data-v1.js?")]
            self.assertEqual(html.count(src), 1 if query else 2)
            if not query:
                self.assertIn('src="' + src + '" data-search3-empty="1"', html)
                self.assertIn('as="script" href="' + src + '"', html)
        for owner in owners:
            original = owner.read_bytes()
            try:
                owner.write_bytes(original + b"\n")
                html = self.render(uri=uri)[0]
                self.assertNotIn("public-data-v1.js", html)
                self.assertEqual(html.count("/prototype-search/data.js?"), 2)
            finally:
                owner.write_bytes(original)

    def test_split_controller_requires_matching_public_graph_and_tour_view(self):
        def stamp(name, scope, owners):
            target = self.visual / name
            pins = " ".join(hashlib.sha256(path.read_bytes()).hexdigest() for path in owners)
            body = (b"\n;\n".join(owner.read_bytes() for owner in owners)
                    if scope in ("profiles", "calendarreceipt") else b"'use strict';\n")
            target.write_bytes(f"/* Search3 {scope} {pins} */\n".encode() + body)
            return target

        app, config, bridge, view = [self.visual / name for name in
                                     ("app.js", "public-config-v1.js", "live-bridge.js", "tour-view-v4.js")]
        view.write_text("window.AnyTourSelectedViewV1={};")
        # Earlier tabs keep the V2 URL. It must not satisfy a V3 proof.
        (self.visual / "tour-view-v2.js").write_bytes(view.read_bytes())
        adapter = stamp("public-data-v1.js", "publicdata", [self.root / "prototype-search/data.js", config])
        contact = stamp("public-contact-v1.js", "messenger", [self.root / "prototype-search/lead.js", app, config, bridge])
        messenger = [self.root / ("prototype-search/messenger-" + key + "-v1.js") for key in ("context", "flow")]
        owners = [app, config, bridge, adapter, contact, *messenger, view]
        stamp("public-app-v1.js", "liveapp", owners)
        self.assertNotIn("public-app-v1.js", self.render()[0])
        self.profile("live")
        for query in ("", "country=4&searched=1"):
            html, status = self.render(query=query, uri="/poisk-turov/" + ("?" + query if query else ""))
            self.assertEqual(status["status"], 200)
            self.assertEqual(html.count("/visual-search/public-app-v1.js?"), 1 if query else 2)
            self.assertNotIn("/visual-search/app.js?", html)
            self.assertNotIn("tour-view-v4.js", html)
            self.assertNotIn("/prototype-search/messenger-", html)
        for owner in owners:
            original = owner.read_bytes()
            try:
                owner.write_bytes(original + b"\n")
                html = self.render(uri="/poisk-turov/")[0]
                self.assertNotIn("public-app-v1.js", html)
                self.assertEqual(html.count("/prototype-search/messenger-"), 2)
                self.assertEqual(html.count("/visual-search/app.js?"), 2)
            finally:
                owner.write_bytes(original)

        # The paired adapter can only be used with its exact selected view.
        stamp("public-data-v1.js", "selecteddata", [self.root / "prototype-search/data.js", config])
        stamp("public-app-v1.js", "liveapp", owners)
        for query in ("", "country=4&searched=1"):
            uri = "/poisk-turov/" + ("?" + query if query else "")
            self.assertIn("public-data-v1.js", self.render(query=query, uri=uri)[0])
            for owner in [*owners, self.visual / "public-app-v1.js"]:
                original = owner.read_bytes()
                try:
                    owner.write_bytes(b"partial")
                    html = self.render(query=query, uri=uri)[0]
                    self.assertNotIn("public-data-v1.js", html)
                    self.assertNotIn("public-app-v1.js", html)
                    self.assertIn("/prototype-search/data.js?", html)
                finally:
                    owner.write_bytes(original)

        # Packing is optional even with a matched adapter and controller.
        parents = [self.root / name for name in ("search3-canonical-profiles-v1.js", "search3-local-db-provider-v1.js")]
        bundle = stamp("public-profiles-v1.js", "profiles", parents)
        separate = ["/" + path.name for path in parents]
        packed = "/visual-search/" + bundle.name
        controller = self.visual / "public-app-v1.js"

        def check_profiles(combined, paired=True):
            data = "/visual-search/public-data-v1.js" if paired else "/prototype-search/data.js"
            for query in ("", "utm_source=ads", "searched=0", "searched=1", "country=4&searched=1"):
                receiver = query in ("searched=1", "country=4&searched=1")
                expected = [packed] if combined and (receiver or not query) else separate
                uri = "/poisk-turov/" + ("?" + query if query else "")
                html, status = self.render(query=query, uri=uri)
                self.assertEqual(status["status"], 200)
                tags = [attrs for tag, attrs in Page(html).nodes if tag == "script" and attrs.get("src")]
                paths = [attrs["src"].split("?")[0] for attrs in tags]
                self.assertEqual("/visual-search/public-app-v1.js" in paths, paired)
                self.assertEqual([p for p in paths if p in [packed, *separate]], expected)
                index = paths.index(data)
                self.assertEqual(paths[index - len(expected):index], expected)
                for attrs, path in zip(tags[index - len(expected):index], expected):
                    self.assertIn("defer", attrs)
                    digest = hashlib.sha256((self.root / path.lstrip("/")).read_bytes()).hexdigest()
                    self.assertEqual(attrs["src"], path + "?v=" + digest[:12])

        check_profiles(True)
        for target in [*parents, bundle, adapter, controller]:
            with self.subTest(replaced=target.name):
                original = target.read_bytes()
                try:
                    target.write_bytes(original + b"!" if target in parents else b"partial")
                    check_profiles(False, target in [*parents, bundle])
                    if target not in parents:
                        target.unlink()
                        check_profiles(False, target == bundle)
                finally:
                    target.write_bytes(original)

        # The two data decorators are independent of profile packing. The
        # first wraps the adapter, the second records results before binding.
        decorators = [self.root / "prototype-search" / name
                      for name in ("calendar-exact-hotel-v1.js", "source-receipt-v1.js")]
        pair = stamp("public-calendar-receipt-v1.js", "calendarreceipt", decorators)
        joined = "/visual-search/" + pair.name
        individual = ["/prototype-search/" + file.name for file in decorators]

        def check_decorators(combined, paired=True):
            data = "/visual-search/public-data-v1.js" if paired else "/prototype-search/data.js"
            for query in ("", "utm_source=ads", "searched=0", "country=4&searched=1"):
                expected = [joined] if combined and query in ("", "country=4&searched=1") else individual
                html, status = self.render(query=query)
                self.assertEqual(status["status"], 200)
                tags = [attrs for tag, attrs in Page(html).nodes if tag == "script" and attrs.get("src")]
                paths = [attrs["src"].split("?")[0] for attrs in tags]
                index = paths.index(data) + 1
                self.assertEqual([p for p in paths if p in [joined, *individual]], expected)
                self.assertEqual(paths[index:index + len(expected) + 1],
                                 [*expected, "/prototype-search/search-lifecycle-v1.js"])
                for attrs, path in zip(tags[index:], expected):
                    self.assertIn("defer", attrs)
                    digest = hashlib.sha256((self.root / path.lstrip("/")).read_bytes()).hexdigest()
                    self.assertEqual(attrs["src"], path + "?v=" + digest[:12])

        check_decorators(True)
        # The header can survive a truncated or otherwise interrupted copy.
        for target, check in [(pair, check_decorators), (bundle, check_profiles)]:
            original = target.read_bytes()
            for damaged in (original[:-1], original[:-1] + bytes([original[-1] ^ 1]), original + b"!"):
                with self.subTest(damaged_pair=target.name, length=len(damaged)):
                    try:
                        target.write_bytes(damaged)
                        check(False)
                    finally:
                        target.write_bytes(original)
        for target in [*decorators, pair, controller, bundle]:
            with self.subTest(calendar_owner=target.name):
                original = target.read_bytes()
                try:
                    target.write_bytes(b"partial")
                    check_decorators(target == bundle, target != controller)
                    if target == pair:
                        target.unlink()
                        check_decorators(False)
                finally:
                    target.write_bytes(original)
        self.profile("review")
        self.assertNotIn(joined, self.render()[0])

    def test_compact_contact_only_on_matched_public_live_search(self):
        contact = self.visual / "public-contact-v1.js"
        owners = [self.root / "prototype-search/lead.js", self.visual / "app.js",
                  self.visual / "public-config-v1.js", self.visual / "live-bridge.js"]
        pins = " ".join(hashlib.sha256(path.read_bytes()).hexdigest() for path in owners)
        contact.write_text("/* Search3 messenger " + pins + " */\n'use strict';\n")
        self.assertNotIn("public-contact-v1.js", self.render()[0])
        self.profile("live")
        full = ["prototype-search/lead.js", "visual-search/lead-runtime-v1.js", "lead-search-context.js"]
        for query in ("", "country=4&searched=1"):
            page = Page(self.render(query=query)[0])
            self.assertEqual(len(page.scripts), 20)
            names = [src.split("?")[0].lstrip("/") for src in page.scripts]
            self.assertFalse(set(names).intersection(full))
            self.assertEqual(names.count("visual-search/public-contact-v1.js"), 1)
            self.assertLess(names.index("visual-search/public-contact-v1.js"), names.index("visual-search/live-bridge.js"))
            for key in ("context", "flow"):
                self.assertIn("prototype-search/messenger-" + key + "-v1.js", names)
        for owner in owners:
            with self.subTest(owner=owner.name):
                saved = owner.read_bytes()
                owner.write_bytes(saved + b"\n")
                markup = self.render()[0]
                self.assertNotIn("public-contact-v1.js", markup)
                for name in full:
                    self.assertIn("/" + name + "?", markup)
                owner.write_bytes(saved)

    def test_canonical_header_navigation_and_search_controls(self):
        for profile, prefix in (("live", ""), ("review", "/_preview/search3-site-candidate")):
            with self.subTest(profile=profile):
                self.profile(profile)
                html, status = self.render(route=prefix + "/poisk-turov/")
                self.assertEqual(status["status"], 200)
                self.assertNotIn("data-next-inline-pickers", html)
                page = Page(html)
                headers = [attrs for tag, attrs in page.nodes if tag == "header"]
                self.assertEqual([attrs.get("class") for attrs in headers], ["at-global-header header"])
                self.assertNotIn("data-site-header-slot", html)
                self.assertNotIn("data-anytour-favicon-bootstrap", html)
                self.assertNotIn('class="at-global-header__cta"', html, "Search3 must not repeat Find above its form")
                for href in ("/country/", "/hot/", "/rb/", "/how-to-buy/", "/contacts/"):
                    self.assertEqual(html.count('href="' + prefix + href + '"'), 2)
                current = [attrs for tag, attrs in page.nodes if tag == "button" and attrs.get("aria-current") == "page"]
                self.assertEqual(len(current), 2)
                self.assertTrue(all(attrs.get("data-action") == "top" and attrs.get("type") == "button" for attrs in current))
                self.assertEqual(html.count('href="tel:88001006150"'), 2)
                self.assertEqual(html.count('href="' + prefix + '/" aria-label="AnyTour —'), 2, "header and footer logos go home")
                self.assertNotIn('class="compact-brand"', html)
                for hook in ("compact-route", "compact-details", "favorites-nav", "selected-tour-nav"):
                    self.assertEqual(html.count('id="' + hook + '"'), 1)
                styles = [attrs["href"] for tag, attrs in page.nodes if tag == "link" and attrs.get("rel") == "stylesheet"]
                self.assertEqual(len(styles), 3)
                self.assertTrue(styles[-1].startswith(prefix + "/site-header-v2.css?v="))

    def test_shared_logo_needs_identical_canonical_files(self):
        self.profile("live")
        logo = ROOT / "v2/visual-search/assets/anytour-logo.svg"
        footer = self.visual / "assets/anytour-logo.svg"
        header = self.root / "images/logo.svg"
        header.parent.mkdir(exist_ok=True)
        for f in (header, footer):
            shutil.copyfile(logo, f)
        html, _ = self.render()
        self.assertEqual(html.count('src="/images/logo.svg"'), 2)
        hint = '<link rel="preload" as="image" href="/images/logo.svg" fetchpriority="high">'
        self.assertEqual(html.count(hint), 1)
        self.assertLess(html.index(hint), html.index('</head>'))
        self.assertNotIn(hint, self.render(query='country=4')[0])
        handoff = "country=4&searched=1"
        self.assertNotIn(hint, self.render(query=handoff)[0])
        self.assertEqual(self.render(query=handoff)[0].count('src="/images/logo.svg"'), 2)
        for query in ("searched=10", "unsearched=1"):
            self.assertIn('src="/visual-search/assets/anytour-logo.svg"', self.render(query=query)[0])
        for f in (header, footer):
            f.write_bytes(f.read_bytes() + b"\n")
            self.assertNotIn(hint, self.render()[0])
            self.assertIn('src="/visual-search/assets/anytour-logo.svg"', self.render()[0])
            self.assertIn('src="/visual-search/assets/anytour-logo.svg"', self.render(query=handoff)[0])
            shutil.copyfile(logo, f)
        self.assertIn('src="/visual-search/assets/anytour-logo.svg"', self.render(query="country=4")[0])

    def test_ordinary_header_retains_routes_phone_cta_and_preview_prefix(self):
        source = """
$_SERVER['SCRIPT_NAME']=$argv[2];
require $argv[1];
v2_render_site_header('8 (800) 100-61-50', '+78001006150', $argv[3]);
"""
        for prefix in ("", "/_preview/search3-site-candidate"):
            result = subprocess.run([PHP, "-d", "allow_url_fopen=0", "-d", "allow_url_include=0", "-r", source,
                                     str(self.root / "site-header-v2.php"), prefix + "/country/turkey/", "/country/turkey/"],
                                    text=True, capture_output=True, timeout=10)
            self.assertEqual(result.returncode, 0, result.stderr)
            html = result.stdout
            for href in ("/country/", "/hot/", "/rb/", "/how-to-buy/", "/contacts/"):
                self.assertEqual(html.count('href="' + prefix + href + '"'), 2)
            self.assertEqual(html.count('href="' + prefix + '/poisk-turov/"'), 3, "two menu routes and the quick CTA")
            self.assertEqual(html.count('href="' + prefix + '/country/" aria-current="page"'), 2)
            self.assertEqual(html.count('class="at-global-header__cta"'), 1)
            self.assertEqual(html.count('href="tel:+78001006150"'), 2)
            self.assertNotIn('data-action="top"', html)
            self.assertIn('data-anytour-favicon-bootstrap', html)

    def test_live_capability_is_explicit_and_reuses_existing_helpers(self):
        self.profile("live")
        html, status = self.render(query="profile=review&scenario=family&leadApi=/lead-adapter-v2.php")
        self.assertEqual(status, {"status": 200, "site_config_loaded": True, "counter_loaded": True})
        page = Page(html); cfg = page.configs[0]
        self.assertEqual((cfg["profile"], cfg["leadApi"], cfg["metrikaCounter"]),
                         ("live", "/_preview/search3-next-candidate/preview-lead-disabled.php", 12345))
        self.assertEqual(cfg["anexApi"], "/_preview/search3-anex-candidate/api-anex-search3-preview.php")
        self.assertEqual(len(page.scripts), 22)
        self.assertEqual(sum(src.startswith("/analytics-v4.js?") for src in page.scripts), 1)
        self.assertFalse(any("fixture-data" in src or "preview-lead.js" in src or "bundle-v1" in src for src in page.scripts))
        self.assertNotIn("Проверочная версия:", html)
        self.assertIn('href="https://anytoour.ru/poisk-turov/"', html)
        _, denied = self.render(route="/_preview/search3-site-candidate/poisk-turov/")
        self.assertEqual(denied, {"status": 403, "site_config_loaded": False, "counter_loaded": False})

    def test_guards_and_invalid_builds_fail_before_loading_production_dependencies(self):
        cases = [(self.root / "poisk-turov/index.php", "/other/"),
                 (self.visual / "public-entry-v1.php", "/visual-search/public-entry-v1.php"),
                 (self.visual / "index.php", "/poisk-turov/"),
                 (self.visual / "entry-v1.php", "/visual-search/entry-v1.php")]
        for entry, route in cases:
            _, status = self.render(entry, route)
            self.assertEqual(status, {"status": 403, "site_config_loaded": False, "counter_loaded": False})
        for build in ("{}", '{"schemaVersion":1,"profile":"other","scenario":"family"}',
                      '{"schemaVersion":1,"profile":"review","scenario":"live"}',
                      '{"schemaVersion":1,"profile":"review","scenario":"family","api":"/other"}', "broken"):
            (self.visual / "public-build.json").write_text(build)
            _, status = self.render(query="profile=live&scenario=family")
            self.assertEqual(status, {"status": 503, "site_config_loaded": False, "counter_loaded": False})
        (self.visual / "public-build.json").unlink()
        _, status = self.render(); self.assertEqual(status["status"], 503)

    def test_review_missing_resource_fails_closed_and_hashes_served_bytes(self):
        html, status = self.render()
        self.assertEqual(status["status"], 200)
        asset = self.visual / "app.js"
        version = hashlib.sha256(asset.read_bytes()).hexdigest()[:12]
        self.assertIn('/visual-search/app.js?v=' + version, html)
        asset.unlink()
        html, status = self.render()
        self.assertEqual(status["status"], 503)
        self.assertNotIn("<script", html)

    def test_preview_retains_body_and_graph_with_shared_header_and_next_form_hook(self):
        self.assertEqual(hashlib.sha256(BASELINE.read_bytes()).hexdigest(), "159060195fa7a41e6a95f5e8e0fb302f04c6c94c9e49b5c1845eee9210626454",
                         "retained entry fixture is exact 189d1eac source, not a reimplementation")
        baseline = Path(self.tmp.name) / "baseline"
        shutil.copytree(self.root, baseline)
        shutil.copyfile(BASELINE, baseline / "visual-search/index.php")
        for query in ("", "scenario=family", "scenario=snapshot", "scenario=recorded"):
            before, old_status = self.render(baseline / "visual-search/index.php", "/_preview/search3-next-candidate/visual-search/index.php", query)
            after, new_status = self.render(self.visual / "index.php", "/_preview/search3-next-candidate/visual-search/index.php", query)
            self.assertEqual(new_status, old_status)
            normalized, count = re.subn(r'<header class="at-global-header header">.*?</header>',
                                        '<header class="header" data-site-header-slot></header>', after, count=1, flags=re.S)
            self.assertEqual(count, 1)
            form = '<form id="search-form" class="search-box">'
            next_form = '<form id="search-form" class="search-box" data-next-inline-pickers>'
            self.assertEqual(before.count(form), 1)
            self.assertEqual(after.count(next_form), 1)
            expected = before.replace(form, next_form, 1)
            self.assertEqual(normalized, expected, "unexpected preview markup change for " + query)


if __name__ == "__main__":
    result = unittest.main(verbosity=2, exit=False).result
    raise SystemExit(77 if result.skipped else (0 if result.wasSuccessful() else 1))
