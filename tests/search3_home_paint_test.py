#!/usr/bin/env python3
"""Exercise optional live home variants via the real PHP entry, offline."""
import hashlib
import re
import os
from unittest.mock import patch
import unittest

import search3_public_entry_test as public


def links(markup, **attrs):
    return [node["href"] for tag, node in public.Page(markup).nodes
            if tag == "link" and attrs.items() <= node.items()]


@unittest.skipUnless(public.PHP, "A real PHP CLI is required")
class HomePaintTest(unittest.TestCase):
    def setUp(self):
        self.site = public.PublicEntryTest()
        self.addCleanup(self.site.doCleanups)
        self.site.setUp()
        self.site.install_home()
        self.site.profile("live")
        for name in ("design-system-v2.css", "home-v1.css", "site-footer-v1.css"):
            (self.site.root / name).write_text("/* " + name + " */")
        self.original = self.home()
        self.styles = links(self.original, rel="stylesheet")
        self.assertEqual(len(self.styles), 6)

    def home(self, query="", uri="/"):
        html, status = self.site.render(self.site.root / "home-entry-v1.php", "/index.php", query, uri)
        self.assertEqual(status["status"], 200)
        return html

    @patch.dict(os.environ, {"ANYTOUR_SEARCH3_FORM_START_V1": "0"})
    def test_compact_home_keeps_one_deferred_owner_and_hints_only_valid_faces(self):
        self.site.install_compact_home()
        assets = self.site.visual / "assets"
        assets.mkdir(exist_ok=True)
        for name in ("inter-home-v1.woff2", "inter-home-ru-v1.woff2", "inter-form-v1.woff2"):
            (assets / name).write_bytes((public.ROOT / "v2/visual-search/assets" / name).read_bytes())

        def hints(markup):
            return links(markup, rel="preload", **{"as": "font", "crossorigin": "anonymous",
                         "media": "(max-width: 760px)", "type": "font/woff2"})

        doc = self.home()
        starter, = [attrs for tag, attrs in public.Page(doc).nodes if "data-search3-start" in attrs]
        self.assertIn("defer", starter)
        self.assertEqual(public.Page(doc).scripts.count(starter["src"]), 1)
        self.assertGreater(doc.index("</form>"), doc.index('<script src="' + starter["src"]))
        ru = "/visual-search/assets/inter-home-ru-v1.woff2"
        latin = "/visual-search/assets/inter-form-v1.woff2"
        self.assertEqual(hints(doc), [ru, latin])
        self.assertLess(doc.index(latin), doc.index("data-search3-sheet="))
        (assets / "inter-form-v1.woff2").write_bytes(b"partial")
        self.assertEqual(hints(self.home()), [ru])
        for page in [self.site.render()[0], self.home("country=4", "/?country=4"), self.home(uri="/index.php")]:
            self.assertEqual(hints(page), [])
        with patch.dict(os.environ, {"ANYTOUR_SEARCH3_FORM_START_V1": "1"}):
            self.assertIn('data-search3-combined="1" defer', self.home())

    def test_inert_results_omit_presentation_only_on_matching_clean_home(self):
        def support(markup):
            return markup.split('<div hidden inert data-home-search-support>', 1)[1].split(
                '<div class="mobile-bottom"', 1)[0]

        def controls(fragment):
            return [(tag, {k: v for k, v in node.items() if k not in ("class", "aria-label")})
                    for tag, node in public.Page(fragment).nodes if "data-icon" not in node]

        original = support(self.original)
        self.assertEqual(original.count("data-icon="), 10)
        self.site.install_compact_home()
        fast = support(self.home())
        self.assertNotIn("data-icon=", fast)
        self.assertLess(len(fast.encode()), len(original.encode()) - 2000)
        self.assertEqual(controls(fast), controls(original))
        for name in ("filter-top", "mobile-filter-footer", "filter-panel", "compact-search"):
            self.assertIn('class="' + name + '"', fast)
        self.assertEqual(support(self.home("country=4", "/?country=4")), original)
        self.assertEqual(support(self.home(uri="/index.php")), original)
        template = self.site.visual / "index.html"
        previous = template.read_text()
        template.write_text(previous.replace('id="cards"', 'id="cards" data-new-owner'))
        self.assertIn("data-icon=", support(self.home()))
        template.write_text(previous)
        (self.site.visual / "app.js").write_bytes(b"updated")
        self.assertEqual(support(self.home()), original)

    def test_mobile_containment_is_limited_to_lower_home_sections(self):
        selector = ".at-home-page :is(.home-season-grid,#how,#contacts,.ds2-site-footer)"
        self.assertIn("@media(max-width:760px){" + selector + "{content-visibility:auto;", self.original)
        self.assertEqual(self.original.count("content-visibility:auto"), 1)
        for markup in (self.home("country=4", "/?country=4"), self.home(uri="/index.php"), self.site.render()[0]):
            self.assertNotIn(selector, markup)
        self.site.profile("review")
        self.assertNotIn(selector, self.home())

    def test_optional_inter_subset_reused_by_search_and_handoff(self):
        # Rebuild both fonts and verify every UI weight via scripts/build/search3_ui_fonts.py.
        asset = "assets/inter-home-v1.woff2"
        data = (public.ROOT / "v2/visual-search" / asset).read_bytes()
        self.assertEqual(data[:4], b"wOF2")
        self.assertLess(len(data), 21500)
        font = self.site.visual / asset
        font.parent.mkdir(exist_ok=True)
        self.assertNotIn(asset, self.original)
        font.write_bytes(data)
        ru = "assets/inter-home-ru-v1.woff2"
        russian = self.site.visual / ru
        ru_data = (public.ROOT / "v2/visual-search" / ru).read_bytes()
        self.assertEqual(ru_data[:4], b"wOF2")
        self.assertLess(len(ru_data), 14500)
        self.assertNotIn(ru, self.home())
        self.assertIn(asset, self.home())
        russian.write_bytes(ru_data)
        for markup in (self.home(), self.site.render()[0], self.site.render(query="country=4&searched=1")[0]):
            self.assertEqual(markup.count("/visual-search/" + asset), 1)
            self.assertEqual(markup.count("/visual-search/" + ru), 1)
            self.assertIn("--at-font:InterHome,Inter,sans-serif", markup)
            self.assertEqual(markup.count("font-family:InterHome;font-style:normal;font-weight:400 900;"), 2)
            self.assertFalse(links(markup, rel="preload", **{"as": "font"}))
        self.assertNotIn(asset, self.home("country=4", "/?country=4"))
        self.site.profile("review")
        self.assertNotIn(asset, self.home())
        self.assertNotIn(asset, self.site.render()[0])
        self.site.profile("live")
        russian.write_bytes(ru_data[:-1])
        self.assertNotIn(ru, self.home())
        self.assertIn(asset, self.home())
        font.write_bytes(data[:-1] + bytes([data[-1] ^ 1]))
        self.assertNotIn(asset, self.home())
        self.assertIn("body.at-home-page{--at-font:Inter,sans-serif}", self.home())
        self.assertNotIn(asset, self.site.render()[0])

    @patch.dict(os.environ, {"HTTP_REFERER": "https://anytoour.ru/", "HTTP_SEC_FETCH_SITE": "same-origin"})
    def test_all_search_entries_reuse_only_verified_home_icon(self):
        source = public.ROOT / "v2"
        svg, endpoint = self.site.root / "favicon.svg", self.site.root / "favicon.php"
        png = self.site.visual / "assets/favicon.png"
        png.write_bytes((source / "visual-search/assets/favicon.png").read_bytes())
        svg.write_bytes((source / "favicon.svg").read_bytes())
        expected = "/favicon.png?v=" + hashlib.sha256(svg.read_bytes()).hexdigest()[:16]
        self.assertIn(expected, links(self.home(), rel="icon"))
        original = "/visual-search/assets/favicon.png"

        def icons(query="searched=1"):
            return links(self.site.render(query=query)[0], rel="icon")

        self.assertEqual(icons(), [original])
        endpoint.write_bytes((source / "favicon.php").read_bytes())
        self.assertEqual(icons(), [expected])
        self.assertEqual(icons(""), [expected])
        self.assertEqual(icons("country=4"), [expected])
        with patch.dict(os.environ, {"HTTP_SEC_FETCH_SITE": "cross-site"}):
            self.assertEqual(icons(), [expected])
        root_png = self.site.root / "favicon.png"
        root_png.write_bytes(b"partial")
        self.assertEqual(icons(), [original])
        root_png.write_bytes(png.read_bytes())
        self.assertEqual(icons(), [expected])
        png.write_bytes(b"partial")
        self.assertEqual(icons(), [original])
        png.write_bytes(root_png.read_bytes())
        svg.write_bytes(svg.read_bytes() + b" ")
        self.assertEqual(icons(), [original])

    @patch.dict(os.environ, {"ANYTOUR_SEARCH3_FORM_START_V1": "1", "ANYTOUR_SEARCH3_LIGHT_ENTRY_V1": "1"})
    def test_initial_form_font_has_a_pinned_fallback(self):
        files = self.site.visual / "assets"
        files.mkdir(exist_ok=True)
        for name in ("inter-home-v1.woff2", "inter-home-ru-v1.woff2", "inter-form-v1.woff2"):
            original = public.ROOT / "v2/visual-search/assets" / name
            (files / name).write_bytes(original.read_bytes())
        name = "inter-form-v1.woff2"
        self.assertLess((files / name).stat().st_size, 15000)
        for page in [self.home(), self.site.render()[0]]:
            self.assertEqual(page.count(name), 1)
            self.assertLess(page.index("inter-home-v1.woff2"), page.index(name))
            self.assertIn("U+0041-005A,U+0061-007A", page)
            self.assertIn("U+203A,U+2212}", page)
        self.assertNotIn(name, self.site.render(query="country=4&searched=1")[0])
        # A cold deep link has no cached form font. Only reuse it when
        # returning from the same origin's landing form.
        for origin, site, should_reuse in [
            ("https://anytoour.ru/", "same-origin", True),
            ("https://anytoour.ru/?utm_source=test", "same-origin", True),
            ("https://anytoour.ru/other/", "same-origin", False),
            ("https://example.test/", "cross-site", False),
            ("https://anytoour.ru/", "", False),
        ]:
            with self.subTest(origin=origin, site=site), patch.dict(os.environ, {
                "HTTP_REFERER": origin, "HTTP_SEC_FETCH_SITE": site,
            }):
                page = self.site.render(query="country=4&searched=1")[0]
                self.assertEqual(page.count(name), int(should_reuse))
                self.assertNotIn(name, self.site.render(query="country=4")[0])
        (files / name).write_bytes(b"partial")
        for page in [self.home(), self.site.render()[0]]:
            self.assertNotIn(name, page)
            self.assertIn("inter-home-v1.woff2", page)

    @patch.dict(os.environ, {"ANYTOUR_SEARCH3_FORM_START_V1": "1", "ANYTOUR_SEARCH3_LIGHT_ENTRY_V1": "1"})
    def test_standalone_requires_a_matching_form_catalog_and_calendar(self):
        root, visual = self.site.root, self.site.visual
        app, form, catalog = visual / "app.js", visual / "search-form-v1.js", visual / "search-data-v1.js"
        owners = [root / "prototype-search/data.js", form, root / "prototype-search/search-lifecycle-v1.js",
                  visual / "live-bridge.js", visual / "public-config-v1.js", visual / "public-bootstrap-v1.js",
                  root / "search3-local-db-provider-v1.js"]

        def stamp(target, paths):
            pins = " ".join(hashlib.sha256(path.read_bytes()).hexdigest() for path in paths)
            target.write_text("/* Search3 standalone " + pins + " */\n'use strict';\n")

        def full(markup):
            self.assertNotIn("data-search3-standalone", markup)
            self.assertNotIn("/visual-search/search-form-v1.js?", markup)
            self.assertNotIn("/visual-search/search-data-v1.js?", markup)
            self.assertIn("/visual-search/app.js?", markup)
            self.assertIn("/prototype-search/data.js?", markup)

        stamp(form, [app])
        full(self.site.render()[0])
        stamp(catalog, owners)
        ready = self.site.render()[0]
        self.assertIn('data-search3-standalone="1"', ready)
        scripts = public.Page(ready).scripts
        self.assertEqual(len(scripts), 11)
        self.assertTrue(scripts[-1].startswith("/visual-search/search-form-v1.js?"))
        self.assertTrue(any(src.startswith("/search3-local-db-provider-v1.js?") for src in scripts))
        self.assertTrue(any(src.startswith("/visual-search/search-data-v1.js?") for src in scripts))
        self.assertNotIn("data-search3-standalone", self.home())
        for owner in [app, *owners]:
            with self.subTest(owner=owner):
                original = owner.read_bytes()
                owner.write_bytes(original + b" ")
                full(self.site.render()[0])
                owner.write_bytes(original)
        for flag in ("ANYTOUR_SEARCH3_LIGHT_ENTRY_V1", "ANYTOUR_SEARCH3_FORM_START_V1"):
            with patch.dict(os.environ, {flag: "0"}):
                full(self.site.render()[0])
        for query in ("country=4", "searched=1", "utm_campaign=test"):
            full(self.site.render(query=query)[0])
        full(self.site.render(uri="/poisk-turov/index.php")[0])
        self.site.profile("review")
        self.assertNotIn("data-search3-standalone", self.site.render()[0])

    @patch.dict(os.environ, {"ANYTOUR_SEARCH3_FORM_START_V1": "0", "ANYTOUR_SEARCH3_LIGHT_ENTRY_V1": "0"})
    def test_progressive_search_requires_matching_controller_renderer_and_critical_styles(self):
        visual, prototype = self.site.visual, self.site.root / "prototype-search"

        def digest(path):
            return hashlib.sha256(path.read_bytes()).hexdigest()

        def variant(name, scope, *owners):
            target = visual / name
            pins = " ".join(map(digest, owners))
            target.write_text(f"/* Search3 {scope} {pins} */\n")
            return target

        def url(path):
            return "/visual-search/" + path.name + "?v=" + digest(path)[:12]

        def search(query=""):
            markup, info = self.site.render(query=query)
            self.assertEqual(info["status"], 200)
            return markup

        app, config, bridge, panel = [visual / file for file in (
            "app.js", "public-config-v1.js", "live-bridge.js", "filter-panel-v1.js")]
        data = variant("public-data-v1.js", "publicdata", prototype / "data.js", config)
        contact = variant("public-contact-v1.js", "messenger", prototype / "lead.js", app, config, bridge)
        tour, results = visual / "tour-view-v4.js", visual / "result-view-v5.js"
        tour.write_text("/* selected tour */")
        results.write_text("/* results */")
        # The previous module must remain available to already open tabs,
        # but cannot substitute for the current renderer.
        (visual / "result-view-v4.js").write_bytes(results.read_bytes())
        full = variant("public-app-v1.js", "liveapp", app, config, bridge, data, contact,
                       prototype / "messenger-context-v1.js", prototype / "messenger-flow-v1.js", tour)
        flight = visual / "flight-picker-v18.js"
        entry = variant("entry-app-v1.js", "entryapp", full, panel, flight, results)
        form = variant("home-form-v1.css", "home", visual / "styles.css")
        controls = variant("home-mobile-v1.css", "home", visual / "mobile-controls-v1.css")
        original = search()
        styles = links(original, rel="stylesheet")
        self.assertEqual(len(styles), 3)

        def fallback(markup, empty=True):
            scripts = public.Page(markup).scripts
            self.assertEqual(scripts[-1], url(full))
            self.assertEqual(scripts.count(url(panel)), 1)
            self.assertEqual(scripts.count(url(flight)), 1)
            self.assertNotIn("entry-app-v1.js", markup)
            self.assertNotIn("result-view-v5.js", markup)
            self.assertNotIn("data-result-sheet", markup)
            self.assertEqual(links(markup, rel="stylesheet"), styles)
            hints = links(markup, rel="preload", **{"as": "script"})
            self.assertEqual(hints.count(url(full)), int(empty))

        fallback(original)
        critical = visual / "initial-form-v1.css"
        pins = " ".join(sheet.split("?v=")[1] for sheet in styles)
        critical.write_text("/* Search3 " + pins + " */\nbody{}")
        ready = search()
        self.assertIn("<style data-search3-initial>", ready)
        self.assertNotIn("data-search3-standalone", ready)
        self.assertIn("/data/departures-v1.php", links(ready, rel="preload", **{"as": "fetch"}))
        self.assertNotIn("form_start", ready)
        expected = [url(entry) if script == url(full) else script
                    for script in public.Page(original).scripts if script not in (url(panel), url(flight))]
        self.assertEqual(public.Page(ready).scripts, expected)

        # The smaller loader is an optional replacement in exactly one slot.
        # Its proof must cover both owners AND the body after the header.
        shared = visual / "public-bootstrap-v1.js"
        direct = visual / "entry-bootstrap-v1.js"
        body = b"/* direct bootstrap */"
        pins = (digest(shared) + " " + digest(config) + "\n").encode()
        proof = hashlib.sha256(pins + body).hexdigest()
        header = f"/* Search3 entrybootstrap {proof} */\n".encode()
        direct.write_bytes(header + body)
        self.assertEqual(search(), ready.replace(url(shared), url(direct)))
        self.assertIn(url(direct), search())
        for site, ref, loader in (("same-origin", "https://anytoour.ru/?utm_campaign=1", shared),
                                  ("cross-site", "https://anytoour.ru/", direct),
                                  ("same-origin", "https://anytoour.ru/hotels/", direct)):
            headers = f"$_SERVER['HTTP_SEC_FETCH_SITE']='{site}';$_SERVER['HTTP_REFERER']='{ref}';"
            with patch.object(public, "BOOT", headers + public.BOOT):
                self.assertIn(url(loader), search())
                receiver = search("searched=1")
                hints = links(receiver, rel="preload", **{"as": "script"})
                self.assertEqual(hints, [url(full), url(data)] if loader == shared else [])
                for hint in hints:
                    self.assertEqual(public.Page(receiver).scripts.count(hint), 1)
                self.assertNotIn(url(full), links(search("country=4"), rel="preload"))
        for query in ("searched=1", "country=4", "utm_campaign=test"):
            self.assertIn(url(shared), search(query))
            self.assertNotIn(direct.name, search(query))
        self.assertIn(url(shared), self.home())
        self.assertNotIn(direct.name, self.home())
        for damaged in (header, header + body[:-1], header + body + b" ", header + b"x" * len(body)):
            direct.write_bytes(damaged)
            self.assertEqual(search(), ready)
        direct.write_bytes(header + body)
        for owner in (shared, config, results):
            prior = owner.read_bytes()
            owner.write_bytes(prior + b" ")
            self.assertIn(url(shared), search())
            self.assertNotIn(direct.name, search())
            owner.write_bytes(prior)
        direct.unlink()
        self.assertEqual(search(), ready)
        self.assertNotIn(url(full), ready)
        self.assertNotIn("filter-panel-v1.js", ready)
        self.assertNotIn("flight-picker-v18.js", ready)
        self.assertNotIn("result-view-v5.js", ready)
        self.check_form_hints(ready, url(entry))
        compact = [url(form), url(controls), styles[2]]
        self.assertEqual(links(ready, rel="preload", **{"as": "style"}), compact)
        self.assertEqual(links(ready, rel="stylesheet"), compact)
        self.assertEqual([(node["href"], node["data-result-sheet"]) for tag, node in public.Page(ready).nodes
                          if tag == "link" and "data-result-sheet" in node], list(zip(compact, styles[:2])))

        module = variant("result-styles-v2.js", "resultstyles", entry, form, controls,
                         visual / "styles.css", visual / "mobile-controls-v1.css")
        base = variant("entry-styles-v1.css", "entrystyles", critical, entry, module, form, controls)
        base.write_text(base.read_text() + ".initial{}/* Search3 base */.form{}")
        inline = search()
        self.assertIn('<style data-search3-base data-style-module="' + url(module) + '"', inline)
        self.assertIn('data-full-sheet="' + styles[0] + '" data-full-mobile="' + styles[1] + '"', inline)
        self.assertIn('.initial{}body.form-visible', inline)
        self.assertIn('>.form{}</style>', inline)
        self.assertLess(inline.index('<style data-search3-base'), inline.index('</head>'))
        self.assertEqual(links(inline, rel="stylesheet"), [])
        self.assertEqual(links(inline, rel="preload", **{"as": "style"}), [])
        header = self.site.root / "site-header-v2.css"
        embedded = '<style data-search3-header="' + styles[2] + '">' + header.read_text() + '</style>'
        self.assertEqual(inline.count(embedded), 1)
        self.assertGreater(inline.index(embedded), inline.index("data-search3-base"))
        self.assertLess(inline.index(url(data)), inline.index(url(entry)))
        assets = visual / "assets"
        assets.mkdir(exist_ok=True)
        for name in ("inter-home-v1.woff2", "inter-home-ru-v1.woff2", "inter-form-v1.woff2"):
            (assets / name).write_bytes((public.ROOT / "v2/visual-search/assets" / name).read_bytes())

        def phone_fonts(doc):
            return links(doc, rel="preload", **{"as": "font", "crossorigin": "anonymous",
                                                 "media": "(max-width: 760px)", "type": "font/woff2"})

        expected_fonts = ["/visual-search/assets/" + f for f in ("inter-home-ru-v1.woff2", "inter-form-v1.woff2")]
        doc = search()
        self.assertEqual(phone_fonts(doc), expected_fonts)
        self.assertLess(doc.index(expected_fonts[-1]), doc.index("<style data-search3-initial>"))
        self.assertFalse(phone_fonts(search("searched=1")))
        self.assertFalse(phone_fonts(search("origin=1")))
        ru = "inter-first-ru-v1.woff2"
        (assets / ru).write_bytes((public.ROOT / "v2/visual-search/assets" / ru).read_bytes())
        doc = search()
        self.assertEqual(phone_fonts(doc), ["/visual-search/assets/" + ru, expected_fonts[1]])
        self.assertLess(doc.index("src:url(" + expected_fonts[0]), doc.index("src:url(/visual-search/assets/" + ru))
        self.assertIn("unicode-range:U+0301,U+0401,U+0410-044F,U+0451,U+2116}", doc)
        (assets / ru).write_bytes(b"partial")
        self.assertEqual(phone_fonts(search()), expected_fonts)
        self.assertNotIn(ru, search())
        (assets / "inter-form-v1.woff2").write_bytes(b"partial")
        self.assertEqual(phone_fonts(search()), expected_fonts[:1])
        (assets / "inter-home-v1.woff2").write_bytes(b"partial")
        self.assertFalse(phone_fonts(search()))
        # Known compiled header rules move to the head exactly once. An
        # altered extract must retain both copies in their original positions.
        backup = [f.read_bytes() for f in (header, critical, base)]
        try:
            header.write_bytes((public.ROOT / "v2/site-header-v2.css").read_bytes())
            source = (public.ROOT / "v2/visual-search/initial-form-v1.css").read_text()
            tail = source[source.index(":root{--at-header-height:"):]
            self.assertEqual(len(tail.encode()), 4274)
            critical.write_text(critical.read_text().replace(styles[2].split("?v=")[1], digest(header)[:12]))
            for suffix in (tail, tail + " "):
                entry_sheet = variant("entry-styles-v1.css", "entrystyles", critical, entry, module, form, controls)
                entry_sheet.write_text(entry_sheet.read_text() + suffix + "/* Search3 base */.form{}")
                doc = search()
                self.assertEqual(doc.count("data-search3-header="), 1)
                self.assertGreater(doc.index("data-search3-header="), doc.index("data-search3-base"))
                self.assertEqual(doc.index("data-search3-header=") < doc.index("</head>"), suffix == tail)
                self.assertEqual(doc.count(":root{--at-header-height:"), 1 if suffix == tail else 2)
        finally:
            for path, body in zip((header, critical, base), backup):
                path.write_bytes(body)
        for bad in ["@import 'changed';", "body{background:url(x)}", "/*</style>*/", "a" * 8193]:
            original_header, original_pins = header.read_bytes(), critical.read_text()
            try:
                header.write_text(bad)
                critical.write_text(original_pins.replace(styles[2].split("?v=")[1], digest(header)[:12]))
                base_before = base.read_text()
                base.write_text(base_before.replace(hashlib.sha256(original_pins.encode()).hexdigest(), digest(critical)))
                check = search()
                self.assertIn('data-search3-base', check)
                self.assertNotIn('data-search3-header', check)
                self.assertEqual(links(check, rel="stylesheet"), ["/site-header-v2.css?v=" + digest(header)[:12]])
            finally:
                header.write_bytes(original_header)
                critical.write_text(original_pins)
                base.write_text(base_before)
        self.assertEqual(public.Page(inline).scripts, expected)
        country = "/_preview/search3-local-candidate/data/search3-destination-read-v1.php?action=countries&departureId=1"
        self.assertEqual(links(inline, rel="preload", **{"as": "fetch"}), ["/data/departures-v1.php", country])
        self.assertNotIn("action=countries", search("country=4&searched=1"))
        with patch.dict(os.environ, {"ANYTOUR_SEARCH3_FORM_START_V1": "1"}):
            self.assertNotIn("action=countries", search())
        for owner in (form, controls, module, critical, base):
            with self.subTest(stale=owner.name):
                saved = owner.read_bytes()
                try:
                    owner.write_bytes(b" " + saved if owner == base else saved + b" ")
                    self.assertNotIn('data-search3-base', search())
                finally:
                    owner.write_bytes(saved)
        for invalid in ("</style>", "@import 'other';", "url(./outside)", "/* Search3 base */"):
            saved = base.read_bytes()
            try:
                base.write_bytes(saved + invalid.encode())
                self.assertEqual(links(search(), rel="stylesheet"), compact)
            finally:
                base.write_bytes(saved)

        for dependency in (full, panel, flight, results, entry, critical):
            with self.subTest(stale=dependency.name):
                saved = dependency.read_bytes()
                try:
                    # Invalidate the owner's digest or the derivative's proof itself.
                    dependency.write_bytes(b" " + saved if dependency in (entry, critical) else saved + b" ")
                    fallback(search())
                finally:
                    dependency.write_bytes(saved)
        for query in ("country=4", "country=4&searched=1", "utm_campaign=test"):
            with self.subTest(query=query):
                fallback(search(query), empty=False)

    def check_form_hints(self, markup, url):
        hints = [node.get("media") for tag, node in public.Page(markup).nodes
                 if tag == "link" and node.get("rel") == "preload" and node.get("as") == "script"
                 and node.get("href") == url]
        if "data-search3-sheet=" in markup:
            self.assertEqual(hints, ["(max-width: 760px)", "(min-width: 761px)"])
            self.assertLess(markup.index(url), markup.index("data-search3-sheet="))
            self.assertGreater(markup.index(url, markup.index(url) + 1), markup.index("data-search3-sheet="))
        else:
            self.assertEqual(hints, [None])

    def test_derivative_matches_app_and_only_serves_clean_live_home(self):
        app = self.site.visual / "app.js"
        derivative = self.site.visual / "home-form-v1.js"
        digest = hashlib.sha256(app.read_bytes()).hexdigest()
        derivative.write_text("/* Search3 home " + digest + " */\n'use strict';\n")
        fast = self.home()
        url = "/visual-search/home-form-v1.js?v=" + hashlib.sha256(derivative.read_bytes()).hexdigest()[:12]
        self.assertEqual(public.Page(fast).scripts[-1], url)
        self.check_form_hints(fast, url)
        self.assertNotIn("/visual-search/app.js?", fast)
        for script in ("search3-local-db-provider-v1.js", "calendar-exact-hotel-v1.js", "source-receipt-v1.js",
                       "filter-panel-v1.js", "public-analytics-v1.js"):
            self.assertNotIn("/" + script + "?", fast)
            self.assertIn("/" + script + "?", self.original)
        self.assertIn("/analytics-v4.js?", fast)
        for markup in (self.home("country=4", "/?country=4"), self.home(uri="/index.php"), self.site.render()[0]):
            self.assertNotIn("home-form-v1.js", markup)
            self.assertIn("/visual-search/app.js?", markup)
        self.site.profile("review")
        self.assertNotIn("home-form-v1.js", self.home())
        self.site.profile("live")
        app.write_bytes(app.read_bytes() + b"\n")
        self.assertNotIn("home-form-v1.js", self.home())

    def test_home_catalog_requires_a_complete_matched_set(self):
        app = self.site.visual / "app.js"
        form = self.site.visual / "home-form-v1.js"
        data = self.site.root / "prototype-search/data.js"
        lifecycle = self.site.root / "prototype-search/search-lifecycle-v1.js"
        bridge = self.site.visual / "live-bridge.js"
        catalog = self.site.visual / "home-data-v1.js"

        def stamp(target, *owners):
            hashes = " ".join(hashlib.sha256(file.read_bytes()).hexdigest() for file in owners)
            target.write_text("/* Search3 home " + hashes + " */\n'use strict';\n")

        def full(markup):
            self.assertNotIn("/visual-search/home-data-v1.js?", markup)
            self.assertIn("/prototype-search/data.js?", markup)
            self.assertIn("/prototype-search/lead.js?", markup)

        stamp(form, app)
        full(self.home())
        stamp(catalog, data, form, lifecycle, bridge)
        fast = self.home()
        url = "/visual-search/home-data-v1.js?v=" + hashlib.sha256(catalog.read_bytes()).hexdigest()[:12]
        self.assertEqual(public.Page(fast).scripts.count(url), 1)
        self.check_form_hints(fast, url)
        self.assertIn('src="' + url + '" data-search3-empty="1" defer', fast)
        for script in ("prototype-search/data.js", "prototype-search/lead.js",
                       "lead-search-context.js", "visual-search/lead-runtime-v1.js"):
            self.assertNotIn("/" + script + "?", fast)
        profiles = self.site.root / "search3-canonical-profiles-v1.js"
        self.assertIn("/search3-canonical-profiles-v1.js?", fast)
        stamp(catalog, data, form, lifecycle, bridge, profiles)
        lazy = self.home()
        self.assertIn("/visual-search/home-data-v1.js?", lazy)
        self.assertNotIn("/search3-canonical-profiles-v1.js?", lazy)
        self.assertIn("/search3-canonical-profiles-v1.js?", self.home("origin=1", "/?origin=1"))
        # Only the navigation-aware form paired with its exact data owner
        # can omit the full lifecycle during an upgrade or rollback.
        script = "/prototype-search/search-lifecycle-v1.js?"
        self.assertIn(script, lazy)
        saved = form.read_bytes()
        form.write_bytes(saved.replace(b"'use strict';", b"/* Search3 navigation */\n'use strict';"))
        self.assertIn(script, self.home())
        stamp(catalog, data, form, lifecycle, bridge, profiles)
        self.assertNotIn(script, self.home())
        self.assertIn(script, self.home("origin=1", "/?origin=1"))
        form.write_bytes(saved)
        stamp(catalog, data, form, lifecycle, bridge, profiles)
        # These are inert versions for a deliberate picker click. The
        # default form does not load either results file as a dependency.
        target = self.site.visual / "public-data-v1.js"
        config = self.site.visual / "public-config-v1.js"
        versions = " ".join(hashlib.sha256(path.read_bytes()).hexdigest() for path in (data, config))
        target.write_text("/* Search3 publicdata " + versions + " */\n")
        hinted = self.home()
        names = ["/visual-search/" + path.name + "?v=" + hashlib.sha256(path.read_bytes()).hexdigest()[:12]
                 for path in (self.site.visual / "styles.css", target)]
        self.assertIn('data-search3-result-hints="' + " ".join(names) + '"', hinted)
        self.assertNotIn(names[1], public.Page(hinted).scripts)
        self.assertNotIn(names[1], links(hinted, rel="preload"))
        self.assertNotIn("data-search3-result-hints", self.site.render()[0])
        self.assertNotIn("data-search3-result-hints", self.home("origin=1", "/?origin=1"))
        self.assertNotIn("data-search3-result-app", hinted)
        controller = self.site.visual / "public-app-v1.js"
        tour = self.site.visual / "tour-view-v4.js"
        tour.write_text("/* tour */")
        owners = (app, config, bridge, target, self.site.visual / "public-contact-v1.js",
                  data.parent / "messenger-context-v1.js", data.parent / "messenger-flow-v1.js", tour)
        proof = " ".join(hashlib.sha256(path.read_bytes()).hexdigest() for path in owners)
        controller.write_text("/* Search3 liveapp " + proof + " */\n")
        expected = "/visual-search/public-app-v1.js?v=" + hashlib.sha256(controller.read_bytes()).hexdigest()[:12]
        ready = self.home()
        self.assertIn('data-search3-result-app="' + expected + '"', ready)
        self.assertNotIn(expected, public.Page(ready).scripts)
        self.assertNotIn(expected, links(ready, rel="preload"))
        tour.write_text("/* stale */")
        self.assertNotIn("data-search3-result-app", self.home())
        self.assertIn("data-search3-result-hints", self.home())
        target.write_text("/* stale */")
        self.assertNotIn("data-search3-result-hints", self.home())
        for owner in (app, form, data, lifecycle, bridge, profiles):
            with self.subTest(owner=owner.name):
                original = owner.read_bytes()
                owner.write_bytes(original + b"\n")
                full(self.home())
                owner.write_bytes(original)
        full(self.home("country=4", "/?country=4"))
        full(self.home(uri="/index.php"))
        full(self.site.render()[0])
        self.site.profile("review")
        self.assertNotIn("home-data-v1.js", self.home())

    def test_clean_home_revalidates_exact_html_only(self):
        for name, parent in (("home-mobile-v1.css", "mobile-controls-v1.css"),
                             ("home-form-v1.css", "styles.css"), ("home-form-v1.js", "app.js")):
            digest = hashlib.sha256((self.site.visual / parent).read_bytes()).hexdigest()
            (self.site.visual / name).write_text("/* Search3 home " + digest + " */\n")
        fast = self.home()
        self.assertIn("data-search3-sheet", fast)
        tag = 'W/"' + hashlib.sha256(fast.encode()).hexdigest() + '"'

        def visit(method="GET", match=tag, query="", auth=False, cookie=False):
            env = {"REQUEST_METHOD": method, "HTTP_IF_NONE_MATCH": match}
            if cookie:
                env["HTTP_COOKIE"] = "session=test"
            if auth:
                env["HTTP_AUTHORIZATION"] = "Basic disabled"
            boot = "".join("$_SERVER[" + repr(k) + "]=" + repr(v) + "; " for k, v in env.items())
            with patch.object(public, "BOOT", boot + public.BOOT):
                body, info = self.site.render(self.site.root / "home-entry-v1.php", "/index.php",
                                              query, "/" + ("?" + query if query else ""))
                return body, info["status"]

        self.assertEqual(visit(), ("", 304))
        compressed = tag[:-1] + '-gzip"'
        self.assertEqual(visit(match=compressed), ("", 304))
        self.assertEqual(visit(match=compressed, cookie=True), (fast, 200))
        self.assertEqual(visit(match=compressed, query="country=4")[1], 200)
        for args in ({"match": ""}, {"match": 'W/"old"'}, {"method": "POST"}, {"auth": True}, {"cookie": True}):
            self.assertEqual(visit(**args), (fast, 200))
        self.assertEqual(visit(query="country=4")[1], 200)
        css = self.site.visual / "home-form-v1.css"
        css.write_text(css.read_text() + "body{color:navy}")
        changed, status = visit()
        self.assertEqual(visit(match=compressed), (changed, 200))
        self.assertEqual(status, 200)
        self.assertIn("body{color:navy}", changed)
        self.assertNotEqual(changed, fast)

    def test_home_inlines_only_checked_shared_components(self):
        self.site.install_compact_home()
        path = self.site.root / "design-system-v2.css"
        full = (public.ROOT / "v2" / path.name).read_text()
        path.write_text(full)
        fast = self.home()
        css = fast.split('<style data-search3-sheet="/design-system-v2.css?', 1)[1].split('>', 1)[1].split('</style>', 1)[0]
        self.assertNotIn("/* Search3 home ", fast)
        self.assertLess(len(css), len(full) - 2000)
        self.assertNotIn(".at-button", css)
        self.assertIn("@media(max-width:700px){.at-global-header__mobile{", css)
        self.assertIn("@media(max-width:560px){.at-global-header__mobile-panel{", css)
        for selector in (":root", "html", "body", r"\.at-global-header__mobile(?:-panel)?"):
            rules = selector + r"\{[^{}]*\}"
            self.assertEqual(re.findall(rules, css), re.findall(rules, full))
        self.assertEqual(path.read_text(), full)
        self.assertNotIn("data-search3-sheet", self.home("country=4", "/?country=4"))
        for name in ("design-system-v2.css", "site-header-v2.php", "home-v1.php",
                     "visual-search/index.html", "site-footer-v1.php"):
            owner = self.site.root / name
            original = owner.read_bytes()
            owner.write_bytes(original + b"\n")
            self.assertIn(full, self.home(), name)
            owner.write_bytes(original)

    def test_compact_home_preserves_theme_consumers_and_breakpoints(self):
        self.site.install_compact_home()
        for name in ("design-system-v2.css", "site-header-v2.css", "home-v1.css", "site-footer-v1.css"):
            (self.site.root / name).write_bytes((public.ROOT / "v2" / name).read_bytes())
        def theme(doc):
            return doc.split('<style data-search3-sheet="/design-system-v2.css?', 1)[1].split('>', 1)[1].split('</style>', 1)[0]
        fast = self.home()
        css = theme(fast)
        self.assertNotIn("--at-hero-pad-y:", css)
        self.assertNotIn("/* Approved Site234", fast)
        self.assertNotIn("{}", css)
        source = (self.site.root / "design-system-v2.css").read_text()
        names = set(re.findall(r"var\(\s*(--at-[\w-]+)", fast))
        self.assertTrue({"--at-brand", "--at-page-edge", "--at-surface"} <= names)
        for key in names:
            self.assertEqual(re.findall(key + r":[^;}]+", css), re.findall(key + r":[^;}]+", source), key)
        self.assertIn("@media(max-width:900px){:root{--at-page-edge:12px}}", css)
        self.assertIn("@media(max-width:560px){:root{--at-page-edge:10px}}", css)
        mobile = self.site.visual / "home-mobile-v1.css"
        mobile.write_text(mobile.read_text() + ".extra{padding:var(--pad, var( --at-hero-pad-y))}")
        self.assertEqual(theme(self.home()).count("--at-hero-pad-y:"), source.count("--at-hero-pad-y:"))
        mobile.write_text(mobile.read_text() + ".extra{gap:var(/* other */--at-section-space)}")
        self.assertIn("--at-section-space:", theme(self.home()))
        self.assertNotIn("--at-hero-title-max:", theme(self.home()))
        mobile.write_text(mobile.read_text() + r".extra{gap:var(--at-\73ection-space)}")
        self.assertIn("--at-hero-title-max:", theme(self.home()))
        mobile.write_text(mobile.read_text().split("\n")[0] + "\n")
        shell = self.site.root / "home-v1.css"
        shell.write_text(shell.read_text() + "\n")
        self.assertIn("--at-hero-pad-y:", theme(self.home()))
        self.assertIn("/* Approved Site234", self.home())

    def test_inline_home_only_removes_matching_font_definitions(self):
        visual = self.site.visual
        root = public.ROOT / "v2"
        shell = (root / "home-v1.css").read_text()
        (self.site.root / "home-v1.css").write_text(shell)
        faces = "".join(shell.split("}\n")[i] + "}\n" for i in range(3))
        compact = faces.replace("\n  ", "").replace("\n", "").replace("face {", "face{")
        compact = compact.replace(";}", "}").replace(": ", ":").replace("./visual-search/assets/", "./assets/")
        for name, parent, body in (("home-form-v1.js", "app.js", ""), ("home-mobile-v1.css", "mobile-controls-v1.css", ""),
                                   ("home-form-v1.css", "styles.css", compact)):
            pin = hashlib.sha256((visual / parent).read_bytes()).hexdigest()
            (visual / name).write_text("/* Search3 home " + pin + " */\n" + body)
        inline = self.home()
        self.assertFalse(links(inline, rel="preload", **{"as": "font"}))
        self.assertEqual(inline.count("inter-cyrillic.woff2"), 1)
        self.assertNotIn(faces, inline)
        (self.site.root / "home-v1.css").write_text(shell.replace("100 900", "100 800", 1))
        self.assertIn("100 800", self.home())
        self.assertEqual(self.home().count("inter-cyrillic.woff2"), 2)

    def test_mobile_controls_variant_requires_matched_form_and_clean_home(self):
        def stamp(name, parent):
            digest = hashlib.sha256((self.site.visual / parent).read_bytes()).hexdigest()
            (self.site.visual / name).write_text("/* Search3 home " + digest + " */\n")

        name = "home-mobile-v1.css"
        stamp(name, "mobile-controls-v1.css")
        stamp("home-form-v1.css", "styles.css")
        self.assertNotIn(name, self.home())
        stamp("home-form-v1.js", "app.js")
        href = "/visual-search/" + name + "?v=" + hashlib.sha256((self.site.visual / name).read_bytes()).hexdigest()[:12]
        fast = self.home()
        self.assertEqual(links(fast, rel="stylesheet"), [])
        sheets = [a["data-search3-sheet"] for t, a in public.Page(fast).nodes
                  if t == "style" and "data-search3-sheet" in a]
        self.assertTrue(sheets[0].startswith("/visual-search/home-form-v1.css?"))
        self.assertEqual(sheets[1:], [href, *self.styles[2:]])
        self.assertEqual(fast.split("</head>")[0].count("data-search3-sheet="), 6)
        self.assertLess(fast.index('as="fetch"'), fast.index('data-search3-sheet='))
        countries = "/_preview/search3-local-candidate/data/search3-destination-read-v1.php?action=countries&departureId=1"
        with patch.dict(os.environ, {"ANYTOUR_SEARCH3_FORM_START_V1": "0"}):
            hinted = self.home()
            page = public.Page(hinted)
            self.assertEqual(links(hinted, rel="preload", **{"as": "fetch"}), ["/data/departures-v1.php", countries])
            self.assertLess(hinted.index("action=countries"), hinted.index("data-search3-sheet="))
            config = next(url for url in page.scripts if url and "public-config-v1.js" in url)
            self.assertEqual(links(hinted, rel="preload", **{"as": "script"}).count(config), 1)
            self.assertLess(hinted.index(config), hinted.index("data-search3-sheet="))
            self.assertEqual(page.scripts.count(config), 1)
            for other in (self.home("country=4", "/?country=4"), self.home(uri="/index.php"), self.site.render()[0]):
                self.assertNotIn("action=countries", other)
        with patch.dict(os.environ, {"ANYTOUR_SEARCH3_FORM_START_V1": "1"}):
            self.assertNotIn("action=countries", self.home())
        self.check_form_hints(fast, public.Page(fast).scripts[-1])
        for ext in (".jpg", ".avif"):
            name = "home-hero-v1-680" + ext
            (self.site.root / name).write_bytes((public.ROOT / "v2" / name).read_bytes())
        cover = self.home()
        self.assertEqual(cover.count('type="image/avif"'), 2)
        self.assertEqual(len(links(cover, rel="preload", **{"as": "image"})), 1)
        self.assertNotIn(".avif?", self.home("country=4", "/?country=4"))
        (self.site.root / "home-hero-v1-680.jpg").write_bytes(b"replaced")
        self.assertNotIn(".avif?", self.home())
        css = self.site.visual / "home-form-v1.css"
        code = css.read_text()
        css.write_text(code + "p{background:url(./assets/test.png)}")
        self.assertIn("url(/visual-search/assets/test.png)", self.home())
        icon = 'url("data:image/svg+xml,%3Csvg%3E%3C/svg%3E")'
        css.write_text(code + 'select{background-image:' + icon + '}')
        self.assertIn(icon, self.home())
        for unsafe in ("</style>", "@import 'other';", "p{background:url(../photo.png)}", "a" * 90001):
            css.write_text(code + unsafe)
            fallback = self.home()
            self.assertNotIn("data-search3-sheet", fallback)
            self.assertEqual(len(links(fallback, rel="stylesheet")), 6)
        css.write_text(code)
        for markup in (self.home("country=4", "/?country=4"), self.home(uri="/index.php"), self.site.render()[0]):
            self.assertNotIn(name, markup)
            self.assertIn(self.styles[1], markup)
        for parent in ("styles.css", "app.js", "mobile-controls-v1.css"):
            path = self.site.visual / parent
            source = path.read_bytes()
            path.write_bytes(source + b"\n")
            self.assertNotIn(name, self.home())
            path.write_bytes(source)
        self.site.profile("review")
        self.assertNotIn(name, self.home())

    def test_optional_sheet_tracks_full_css_and_only_changes_the_home_pair(self):
        sheet = self.site.visual / "home-form-v1.css"
        digest = hashlib.sha256((self.site.visual / "styles.css").read_bytes()).hexdigest()
        sheet.write_text("/* Search3 home " + digest + " */\nbody{}\n")
        fast = self.home()
        url = "/visual-search/home-form-v1.css?v=" + hashlib.sha256(sheet.read_bytes()).hexdigest()[:12]
        expected = [url] + self.styles[1:]
        self.assertEqual(links(fast, rel="stylesheet"), expected)
        self.assertEqual(links(fast.split("</head>")[0], rel="stylesheet"), expected)
        self.assertNotIn(url, self.home("country=4", "/?country=4"))
        self.assertNotIn(url, self.site.render()[0])
        original = self.site.visual / "styles.css"
        original.write_bytes(original.read_bytes() + b"\n")
        self.assertNotIn(url, self.home())
        sheet.write_text("/* Search3 home stale */\nbody{}\n")
        self.assertIn("/visual-search/styles.css?", self.home())


if __name__ == "__main__":
    if not public.PHP:
        raise SystemExit(77)
    unittest.main()
