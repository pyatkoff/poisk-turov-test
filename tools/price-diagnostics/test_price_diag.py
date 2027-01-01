import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import price_diag as diag


class Diagnostics(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.a = self.fixture("a")
        self.b = self.fixture("b", 130)

    def fixture(self, name, amount=120):
        folder = self.root / name
        folder.mkdir()
        files = {}

        def put(k, value):
            files[k] = k
            (folder / k).write_text(value if isinstance(value, str) else diag.dump(value))

        parts = [f'<offer id="{prefix}_1"><url>https://example.invalid/private</url>'
                 f'<price>{amount}</price><currencyId>RUB</currencyId>'
                 f'<description>private caption\n💰 От {amount} ₽ за двоих\n'
                 '✈️ Вылет из Москвы 30.12.2026 · 7 ночей\n👥 2 взрослых\n'
                 '🛏 private room\n🍽 Завтраки\n'
                 'Цена найдена мониторингом 13.12.2026, 11:00 МСК.</description></offer>' for prefix in ("tg", "max")]
        hashes = {}
        for k, block in zip(diag.XML, [*parts, "".join(parts)]):
            xml = "<yml_catalog><shop><offers>" + block + "</offers></shop></yml_catalog>"
            hashes[k] = diag.sha256(xml.encode()).hexdigest()
            put(k, xml)
        identity = dict(started_at=name, finished_at="end")
        put("native", dict(identity, original_sha256=name, state="collected", counts={"failed": 0}))
        posts = [dict(platform=k, state="sent", existing_message_reused=True, price_link_verified=True,
                      body_photo_button_verified=True, monitor_price=dict(
                          tourvisor_hotel_id=1, price=amount, currency="RUB", observed_at="2026-12-13T08:00:00Z",
                          offer=dict(tourvisorHotelId=1, price=amount, departureDate="2026-12-30", nights=7,
                                     roomType="private room", mealId=3, adults=2, childrenCount=0,
                                     currency="RUB")))
                 for k in ("telegram", "max")]
        for post in posts:
            price = post["monitor_price"]
            offer = price["offer"]
            offer.update(tourId="demo-tour", observationId="observation", searchId="search",
                         departureId=1, countryId=3, operatorId=12, roomId=None, fuelCharge=9.5,
                         observedAtRaw="2026-12-13 11:00:00", source="scheduled_monitor",
                         priceKind="listing_observation")
            record = offer["recordId"] = diag.offer_digest(offer)
            price.update(record_id=record, tour_id=offer["tourId"])
        pub = dict(native_receipt={"receipt_sha256": name}, nightly_cycle=identity, updated_pairs=1,
                   ok=True, result_status="completed", held_pairs=0, unchanged_pairs=0,
                   updates=[dict(tourvisor_hotel_id=1, price=amount, posts=posts, record_id=record)],
                   deferred=[dict(tourvisor_hotel_id=2, reason="no_fresh_observation")],
                   deferred_counts={"no_fresh_observation": 1})
        put("publisher", pub)
        put("server", dict(ok=True, server_writes=0, provider_calls=0, pending=None, batch=None,
                           cycle=dict(identity, state="completed"), collection=identity,
                           feed_confirmed_since_writer_start=[1], feed_sha256=hashes))
        manifest = folder / "manifest"
        manifest.write_text(diag.dump(files))
        return manifest

    def test_php_offer_identity(self):
        item = json.loads((self.b.parent / "publisher").read_bytes())["updates"][0]
        offer = item["posts"][0]["monitor_price"]["offer"]
        offer.update(roomType="Номер / 海", price=130.0, ageSecondsAtExport=600, expiresAt="later")
        # PHP v2_hmp_offer vector with non-ASCII text, slash, null and decimal fuel.
        self.assertEqual(diag.offer_digest(offer),
                         "e008e8a056a4d08b7e05112dc3a70cafe4469c43ac59156b6a58f573ca7fb626")

    def test_source_record_identity(self):
        raw = (self.b.parent / "publisher").read_bytes()
        for layer, key, value in [(0, "record_id", "a"*64), (1, "record_id", "b"*64),
                                  (1, "tour_id", "other"), (2, "recordId", "c"*64),
                                  (2, "fuelCharge", 10), (2, "operatorId", 13)]:
            with self.subTest(layer=layer, key=key):
                item = json.loads(raw)["updates"][0]
                price = item["posts"][0]["monitor_price"]
                (item, price, price["offer"])[layer][key] = value
                self.change("publisher", updates=[item])
                report = self.view(report=True)
                self.assertEqual(report["by_reason"]["receipt_record_mismatch"], [1])
                self.assertEqual(report["evidence_status"], "UNKNOWN")
                self.assertNotIn("demo-tour", diag.dump(report))

    def test_missing_prior_identity_on_overlap(self):
        self.prior(both=True)
        old = json.loads((self.b.parent / "publisher").read_bytes())["reconciled_prior_feed_updates"][0]
        del old["posts"][1]["monitor_price"]["offer"]["fuelCharge"]
        self.change("publisher", reconciled_prior_feed_updates=[old])
        reasons = self.view(report=True)["by_reason"]
        self.assertEqual(reasons["prior_receipt_record_unavailable"], [1])
        self.assertNotIn("receipt_record_unavailable", reasons)

    def view(self, **options):
        args = dict(manifest=self.b, previous=None, refresh=False, hotel=None, page=1,
                    limit=20, proof=False, full_page=False)
        return diag.compact(self.db, SimpleNamespace(**(args | options)))

    def change(self, role, **fields):
        file = self.b.parent / role
        file.write_text(diag.dump(json.loads(file.read_bytes()) | fields))

    def prior(self, both=False, time="2026-12-14T00:00:00Z"):
        item = json.loads((self.b.parent / "publisher").read_bytes())["updates"][0]
        item.update(operation="old-post", feed_operation="old-feed")
        start = "2026-12-14T00:00:00Z"
        updates = []
        if both:
            updates.append(dict(item, operation="new-post", feed_operation="new-feed"))
        self.change("publisher", reconciled_prior_feed_updates=[item], reconciled_prior_feed_pairs=1,
                    nightly_cycle=dict(started_at=start), updates=updates, updated_pairs=len(updates))
        event = dict(at=time, post_operation_sha256=diag.sha256(b"old-post").hexdigest(),
                     feed_operation_sha256=diag.sha256(b"old-feed").hexdigest())
        self.change("server", cycle=dict(started_at=start, state="completed", updated_pairs=len(updates)),
                    checked_at="2026-12-14T00:10:00Z", prior_batch_latest_completion={"1": event})

    def change_feeds(self, old, new):
        hashes = {}
        for role in diag.XML:
            path = self.b.parent / role
            text = path.read_text()
            self.assertIn(old, text)
            path.write_text(text.replace(old, new))
            hashes[role] = diag.sha256(path.read_bytes()).hexdigest()
        self.change("server", feed_sha256=hashes)

    def test_all_feeds_agree_but_departure_differs(self):
        self.change_feeds("30.12.2026", "29.12.2026")
        report = self.view(report=True, proof=True, previous=self.a)
        self.assertEqual(report.get("evidence_status"), "UNKNOWN")
        self.assertEqual(report["by_reason"]["receipt_xml_departure"], [1])
        self.assertNotIn("private", diag.dump(report))
        self.assertNotIn("private", diag.dump(self.view(hotel=1)))

    def test_consistent_stale_terms(self):
        for old, new, field in [
            ("11:00 МСК", "11:01 МСК", "observed"),
            ("7 ночей", "8 ночей", "nights"),
            ("От 130", "От 110", "caption_price"),
            ("<price>130", "<price>131", "price"),
            ("2 взрослых", "1 взрослый", "occupancy"),
            ("private room", "suite", "room"),
            ("Завтраки", "Без питания", "meal"),
            ("RUB", "USD", "currency"),
            ("11:00 МСК", "11:00 МСК. Цена найдена мониторингом 13.12.2026, 11:00 МСК", "observed"),
        ]:
            with self.subTest(field=field):
                self.change_feeds(old, new)
                self.assertEqual(self.view(report=True)["by_reason"]["receipt_xml_" + field], [1])
                self.change_feeds(new, old)
                self.assertNotIn("evidence_status", self.view(report=True))

    def test_only_max_receipt_room_differs(self):
        items = json.loads((self.b.parent / "publisher").read_bytes())["updates"]
        items[0]["posts"][1]["monitor_price"]["offer"]["roomType"] = "other room"
        self.change("publisher", updates=items)
        report = self.view(report=True)
        self.assertEqual(report["by_reason"]["receipt_xml_room"], [1])
        self.assertNotIn("other room", diag.dump(report))
        self.assertNotIn("private room", "".join(self.db.iterdump()))

    def test_description_outside_block_and_ambiguity(self):
        self.change_feeds("private caption", "🛏 Suites\n🍽 Restaurants")
        self.assertNotIn("evidence_status", self.view(report=True))
        self.change_feeds("🛏 private room", "🛏 suite")
        self.assertEqual(self.view(report=True)["by_reason"]["receipt_xml_room"], [1])
        self.change_feeds("💰 От 130", "💰 От 130 ₽ за двоих\n💰 От 130")
        self.assertEqual(self.view(report=True)["by_reason"]["receipt_xml_block"], [1])

    def test_prior_only_xml_and_supersession(self):
        self.prior()
        self.change_feeds("30.12.2026", "29.12.2026")
        self.assertEqual(self.view(report=True)["by_reason"]["receipt_xml_departure"], [1])
        self.prior_current_date("2026-12-29")
        out = self.view(report=True)
        self.assertNotIn("receipt_xml_departure", out["by_reason"])
        self.assertIn("prior_feed_unconfirmed", out["by_reason"])

    def prior_current_date(self, day):
        old = json.loads((self.b.parent / "publisher").read_bytes())["reconciled_prior_feed_updates"][0]
        for post in old["posts"]:
            post["monitor_price"]["offer"]["departureDate"] = day
        self.change("publisher", updates=[old | {"operation": "new-post", "feed_operation": "new-feed"}],
                    updated_pairs=1)

    def test_timestamp_rollover_and_missing_timezone(self):
        self.change_feeds("13.12.2026, 11:00", "14.12.2026, 00:01")
        items = json.loads((self.b.parent / "publisher").read_bytes())["updates"]
        for stamp in ("2026-12-13T21:01:59Z", "2026-12-13T21:01:59", "UNKNOWN"):
            for post in items[0]["posts"]:
                post["monitor_price"]["observed_at"] = stamp
            self.change("publisher", updates=items)
            self.assertEqual("receipt_xml_observed" in self.view(report=True)["by_reason"],
                             not stamp.endswith("Z"))

    def test_reconciled_batch_is_distinct(self):
        self.prior()
        out = self.view()
        self.assertEqual(out["issues"], [])
        self.assertEqual(out["counts"]["updated_pairs"], 0)
        self.assertEqual(out["counts"]["reconciled_prior_feed_pairs"], 1)
        self.assertEqual(out["hotels"], [[1, ["prior_feed"]]])
        detail = self.view(hotel=1)["current"]
        self.assertTrue(detail["prior_feed"]["matched"])
        self.assertNotIn("old-post", diag.dump(detail))
        self.assertNotIn("unknown", detail)
        self.change("server", prior_batch_latest_completion={})
        self.assertTrue(self.view(hotel=1)["current"]["unknown"])

    def test_reconciled_before_start_and_count_mismatch(self):
        self.prior(time="2026-12-13T23:59:59Z")
        self.change("server", feed_confirmed_since_writer_start=[])
        self.assertEqual(self.view()["issues"], [])
        self.change("publisher", reconciled_prior_feed_pairs=2)
        self.assertIn("prior_feed_count_mismatch", self.view()["issues"])
        self.change("server", prior_batch_latest_completion={"1": {"at": "invalid"}})
        self.assertEqual(self.view()["evidence_status"], "UNKNOWN")

    def test_prior_feed_mismatched_receipts(self):
        self.prior()
        item = json.loads((self.b.parent / "publisher").read_bytes())["reconciled_prior_feed_updates"][0]
        for field in ("operation", "feed_operation"):
            self.change("publisher", reconciled_prior_feed_updates=[item | {field: "different"}])
            self.assertIn("prior_feed_unconfirmed", self.view()["issues"])
        self.change("publisher", reconciled_prior_feed_updates=[item, item])
        self.assertIn("duplicate_prior_feed", self.view()["issues"])
        self.change("publisher", reconciled_prior_feed_updates=[item | {"posts": item["posts"][:1]}])
        self.assertTrue(self.view(hotel=1)["current"]["unknown"])
        self.change("publisher", reconciled_prior_feed_updates=[item])
        self.change("server", feed_confirmed_since_writer_start=[1, 1])
        self.assertIn("server_count_mismatch", self.view()["issues"])
        self.change("server", feed_confirmed_since_writer_start=[1])
        for name in ("all", "telegram", "max"):
            path = self.b.parent / name
            path.write_bytes(path.read_bytes().replace(b"130", b"131"))
        self.assertTrue(self.view(hotel=1)["current"]["unknown"])

    def test_prior_and_current_same_hotel(self):
        self.prior(both=True)
        self.change("server", prior_batch_latest_completion={"1": {
            "at": "2026-12-14T00:03:00Z", "post_operation_sha256": diag.sha256(b"new-post").hexdigest(),
            "feed_operation_sha256": diag.sha256(b"new-feed").hexdigest()}})
        out = self.view(hotel=1)
        self.assertTrue(out["current"]["updated"])
        self.assertFalse(out["current"]["prior_feed"]["matched"])
        self.assertEqual(out["evidence_status"], "UNKNOWN")
        self.assertNotIn("duplicate_update", out["issues"])
        self.assertEqual(self.view(report=True)["by_reason"]["prior_feed_unconfirmed"], [1])

        report = self.view(report=True)
        self.assertTrue(report["prior_overlaps"][1]["latest_matches_current"])
        self.assertNotIn("new-post", diag.dump(report))
        self.change("server", prior_batch_latest_completion={})
        self.assertFalse(self.view(report=True)["prior_overlaps"][1]["latest_matches_current"])

    def ordered_batch(self):
        name = "commercial-channel-hotel-feeds-20261214-update44365630233006076"
        return [dict(tourvisor_hotel_id=i, feed_operation=name, record_id=str(i)*64,
                     operation=f"commercial-monitor-price-h{i}-" + str(i)*64) for i in (1, 2, 3)]

    def test_batch_order_failures(self):
        items = self.ordered_batch()
        name = items[0]["feed_operation"]
        self.assertTrue(diag.batch_order_matches(name, items))
        for bad in (items[1:], items[::-1], items + items[:1],
                    [items[0] | {"record_id": "0"*64}] + items[1:],
                    [items[0] | {"operation": items[1]["operation"]}] + items[1:],
                    [items[0] | {"tourvisor_hotel_id": 2}] + items[1:]):
            self.assertFalse(diag.batch_order_matches(name, bad))

    def test_batch_error_report(self):
        self.change("publisher", verified_feed_batches=1)
        self.assertEqual(self.view(report=True)["by_reason"]["batch_order_unavailable"], [1])
        item = json.loads((self.b.parent / "publisher").read_bytes())["updates"][0]
        self.change("publisher", updates=[item | self.ordered_batch()[0]])
        out = self.view(report=True)
        self.assertEqual(out["by_reason"]["batch_order_mismatch"], [1])
        self.assertEqual(out["evidence_status"], "UNKNOWN")

    def test_whole_batch_omitted(self):
        self.change("publisher", verified_feed_batches=1, updates=[], updated_pairs=0)
        self.assertIn("batch_count_mismatch", self.view()["issues"])

    def test_differences_and_detail(self):
        view = self.view(previous=self.a)
        self.assertEqual(view["issues"], [])
        self.assertEqual(view["hotels"], [[1, ["max", "tg"]]])
        self.assertNotIn("private", diag.dump(view))
        row = self.view(previous=self.a, hotel=1)
        self.assertEqual(row["previous"]["amount"], 120)
        self.assertEqual(row["current"]["amount"], 130)
        self.assertNotIn("private", diag.dump(row))
        self.assertEqual(self.view(hotel=2)["current"]["skipped"], ["no_fresh_observation"])
        self.assertEqual(self.view(hotel=3)["current"]["state"], "UNKNOWN")

    def test_read_only_and_no_reparse(self):
        path = self.b.parent / "publisher"
        original = path.read_bytes()
        self.view()
        with patch.object(diag, "project", side_effect=AssertionError):
            self.assertTrue(self.view()["unchanged"])
            self.assertEqual(self.view(hotel=1)["current"]["amount"], 130)
        self.assertEqual(path.read_bytes(), original)
        self.change("publisher", error="provider_timeout")
        self.assertIn("provider_timeout", self.view()["issues"])
        self.assertFalse(self.view(refresh=True)["cached"])

    def test_block_before_first_hotel_is_not_a_feed_mismatch(self):
        manifest = json.loads(self.b.read_bytes())
        del manifest["server"]
        self.b.write_text(diag.dump(manifest))
        self.change("publisher", ok=False, result_status="blocked", scanned_pairs=0,
                    updated_pairs=0, updates=[], deferred=[], deferred_counts={},
                    error="hook_pending_operation_requires_reconciliation")
        self.change("native", counts={"failed": 0, "partial": 1})
        page = self.view(previous=self.a)
        self.assertEqual(page["evidence_status"], "UNKNOWN")
        self.assertEqual(page["status"]["cycle"], "UNKNOWN")
        self.assertIn("missing_server", page["issues"])
        self.assertIn("collection_partial", page["issues"])
        self.assertIn("hook_pending_operation_requires_reconciliation", page["issues"])
        self.assertFalse(any(k.endswith("_mismatch") for k in page["issues"]))
        self.assertNotIn("batch_unresolved", page["issues"])
        self.assertIn("not_scanned", dict(page["hotels"])[2])
        self.assertEqual(self.view(previous=self.a, hotel=2)["previous"]["skipped"],
                         ["no_fresh_observation"])

    def test_failed_publisher_without_cycle_preserves_hold_and_uncertainty(self):
        path = self.b.parent / "publisher"
        data = json.loads(path.read_bytes())
        del data["nightly_cycle"]
        path.write_text(diag.dump(data))
        self.change("publisher", ok=False, error="hook_child_failed_read_original_journal",
                    held_ids=[2], held_pairs=1)
        page = self.view(hotel=2)
        self.assertTrue(page["current"]["held"])
        self.assertEqual(page["evidence_status"], "UNKNOWN")
        self.assertIn("publisher_cycle_start_missing", page["issues"])
        self.assertIn("hook_child_failed_read_original_journal", page["issues"])
        self.assertNotIn("cycle_mismatch", page["issues"])

    def test_missing_cycle_starts_are_not_a_conflict(self):
        self.change("server", cycle={"state": "started"})
        self.change("publisher", nightly_cycle=None)
        page = self.view()
        self.assertEqual(page["evidence_status"], "UNKNOWN")
        self.assertIn("server_cycle_start_missing", page["issues"])
        self.assertIn("publisher_cycle_start_missing", page["issues"])
        self.assertNotIn("cycle_mismatch", page["issues"])

    def test_different_cycle_starts_still_conflict(self):
        self.change("publisher", nightly_cycle={"started_at": "other"})
        self.assertIn("cycle_mismatch", self.view()["issues"])

    def test_unreadable_server_keeps_publisher_evidence(self):
        (self.b.parent / "server").write_text("incomplete")
        self.change("publisher", feed_batch_pending={"phase": "started", "ids": [2]})
        result = self.view()
        self.assertIn("server_unreadable_or_incomplete", result["issues"])
        self.assertIn("batch_unresolved", result["issues"])
        self.assertNotIn("batch_mismatch", result["issues"])
        self.assertFalse(any(i.endswith("_digest_mismatch") for i in result["issues"]))
        self.assertTrue(self.view(hotel=1)["current"]["unknown"])
        self.assertTrue(self.view(hotel=2)["current"]["unknown"])

    def test_missing_digest_is_distinct_from_a_real_conflict(self):
        self.change("server", feed_sha256={"telegram": "different", "max": "different"})
        result = self.view()
        self.assertEqual(result["evidence_status"], "UNKNOWN")
        self.assertIn("all_digest_missing", result["issues"])
        self.assertNotIn("all_digest_mismatch", result["issues"])
        self.assertIn("telegram_digest_mismatch", result["issues"])
        self.assertIn("max_digest_mismatch", result["issues"])

    def test_incomplete_or_mismatched(self):
        self.change("server", batch={"state": "started"}, pending={"tv": 1},
                    feed_confirmed_since_writer_start=[], collection={})
        self.change("native", original_sha256="different")
        (self.b.parent / "telegram").write_text("truncated")
        result = self.view()
        self.assertEqual(result["evidence_status"], "UNKNOWN")
        self.assertTrue({"batch_unresolved", "pending_unresolved", "receipt_mismatch", "collection_mismatch",
                         "pair_set_mismatch", "telegram_digest_mismatch"} <= set(result["issues"]))

    def test_batch_and_preflight_are_addressable_even_without_update(self):
        b = dict(ids=[3, 4], phase="awaiting_feed_write")
        self.change("server", batch=b)
        self.change("publisher", feed_batch_pending=b, preflight_block=dict(
            tourvisor_hotel_id=5, operation="private", terminal=dict(state="abandoned_before_write"),
            child_failure=dict(error="unavailable", channel_preflight=dict(
                platform="telegram", reason="provider_read_failed", state="unknown", body="private"))))
        result = self.view(previous=self.a)
        self.assertNotIn("batch_mismatch", result["issues"])
        changed = dict(result["hotels"])
        for i in [3, 4]:
            self.assertIn("awaiting_feed_write", changed[i])
            self.assertIn("UNKNOWN", changed[i])
        self.assertIn("provider_read_failed", changed[5])
        self.assertIn("previous_UNKNOWN", dict(self.view(manifest=self.a, previous=self.b)["hotels"])[3])
        self.assertNotIn("private", diag.dump(self.view(hotel=5)))
        self.assertIn("abandoned_before_write", dict(self.view(previous=self.b)["hotels"])[5])

    def test_batch_conflict_keeps_both_sources(self):
        self.change("server", batch=dict(ids=[3, 3, -1], phase="awaiting_feed_write"))
        self.change("publisher", feed_batch_pending=dict(ids=[4], phase="awaiting_feed_readback"))
        result = self.view()
        self.assertTrue({"batch_mismatch", "batch_ids_invalid"} <= set(result["issues"]))
        self.assertEqual(self.view(hotel=3)["current"]["feed_batch"], {"server": "awaiting_feed_write"})
        self.assertEqual(self.view(hotel=4)["current"]["feed_batch"], {"publisher": "awaiting_feed_readback"})

    def test_report_matches_all_pages_and_keeps_context(self):
        errors = [dict(tourvisor_hotel_id=i, reason="unknown_after_write") for i in range(2, 46)]
        self.change("publisher", deferred=errors, deferred_counts={"unknown_after_write": 44})
        pages = [self.view(previous=self.a, limit=10, page=n) for n in range(1, 6)]
        with patch.object(diag, "lookup", side_effect=AssertionError("per-hotel lookup")):
            report = self.view(previous=self.a, report=True)
        self.assertEqual(report["hotels"], [row for page in pages for row in page["hotels"]])
        self.assertEqual(report["total"], 45)
        self.assertIsNone(report["next_page"])
        self.assertEqual(report["issues"], pages[0]["issues"])
        self.assertEqual(report["previous_issues"], pages[0]["previous_issues"])
        self.assertEqual(report["by_reason"]["unknown_after_write"], list(range(2, 46)))
        self.assertEqual(report["xml_changes"][1]["tg"]["before"]["price"], 120)
        self.assertEqual(report["xml_changes"][1]["max"]["after"]["price"], 130)
        self.assertNotIn("private", diag.dump(report))

    def test_report_on_cache_hit_preserves_no_fresh_and_holds(self):
        self.change("publisher", held_pairs=1, held_ids=[3])
        self.view()
        r = self.view(report=True)
        self.assertTrue(r["cached"])
        self.assertEqual(r["by_reason"]["no_fresh_observation"], [2])
        self.assertEqual(r["by_reason"]["held"], [3])
        self.assertEqual(r["xml_changes"], {})
        self.assertEqual(r["hotels"], self.view(full_page=True)["hotels"])

    def test_report_never_treats_unscanned_as_cleared(self):
        self.change("publisher", ok=False, result_status="blocked", scanned_pairs=0,
                    updated_pairs=0, updates=[], deferred=[], deferred_counts={})
        r = self.view(previous=self.a, report=True)
        self.assertEqual(r["by_reason"]["not_scanned"], [2])
        self.assertEqual(r["previous_by_reason"]["no_fresh_observation"], [2])
        self.assertNotIn("no_fresh_observation", r["by_reason"])

    def test_report_groups_all_promoted_holds_once_per_hotel(self):
        target = {"hotel_id": 2, "reason": "observation_outside_36h"}
        self.change("publisher", promoted_posts={"source_held": [target], "held_targets": [target]})
        out = self.view(report=True)
        reason = "promoted.observation_outside_36h"
        self.assertEqual(out["by_reason"][reason], [2])
        self.assertEqual(out["skips"][reason], 2)
        self.assertEqual(out["by_reason"]["no_fresh_observation"], [2])

    def test_report_separates_same_preflight_and_deferred_reason(self):
        self.change("publisher", deferred=[{"tourvisor_hotel_id": 2, "reason": "abandoned_before_write"}],
                    deferred_counts={"abandoned_before_write": 1},
                    preflight_block={"tourvisor_hotel_id": 3, "terminal": {"state": "abandoned_before_write"}})
        out = self.view(report=True)
        self.assertEqual(out["by_reason"]["abandoned_before_write"], [2])
        self.assertEqual(out["by_reason"]["preflight.abandoned_before_write"], [3])
        self.assertIn("abandoned_before_write", dict(out["hotels"])[3])

    def test_report_stable_cycle_keeps_unknown_and_reasons(self):
        self.change("server", pending={"tourvisor_hotel_id": 3})
        out = self.view(previous=self.b, report=True)
        self.assertEqual(out["evidence_status"], "UNKNOWN")
        self.assertEqual(out["by_reason"]["UNKNOWN"], [3])
        self.assertEqual(out["previous_by_reason"], out["by_reason"])
        self.assertEqual(out["xml_changes"], {})
        self.assertEqual(out["hotels"], [[3, ["UNKNOWN"]]])

    def test_complete_pagination(self):
        errors = [dict(tourvisor_hotel_id=i, reason="unknown_after_write") for i in range(2, 46)]
        self.change("publisher", deferred=errors, deferred_counts={"unknown_after_write": 44})
        rows, page = [], 1
        while page is not None:
            out = self.view(limit=11, page=page)
            rows.extend(i for i, flags in out["hotels"])
            page = out["next_page"]
        self.assertEqual(rows, list(range(1, 46)))
        pages = [{"total_count": 3, "jobs": [{"id": 1}, {"id": 2}]},
                 {"total_count": 3, "jobs": [{"id": 3}]}]
        self.assertEqual(diag.jobs(diag.dump(pages)), 3)
        for bad in [[], pages[:1], pages + pages, [pages[0], dict(pages[1], total_count=4)]]:
            with self.assertRaises(ValueError):
                diag.jobs(diag.dump(bad))

    def test_stable_comparison_and_lost_proof(self):
        stable = self.view(previous=self.b)
        self.assertEqual(stable["hotels"], [])
        (self.b.parent / "server").unlink()
        failed = self.view(previous=self.a)
        self.assertIn("server_unreadable_or_incomplete", failed["issues"])
        self.assertEqual(failed["evidence_status"], "UNKNOWN")
        self.assertTrue(self.view(hotel=1)["current"]["unknown"])

    def test_partial_and_uncertain_skip(self):
        self.change("native", state="partial", counts={"failed": 1})
        self.change("publisher", deferred=[dict(tourvisor_hotel_id=2, reason="unknown_after_write")],
                    deferred_counts={"unknown_after_write": 1})
        row = self.view(hotel=2)
        self.assertIn("collection_incomplete", row["issues"])
        self.assertTrue(row["current"]["unknown"])
        self.assertEqual(row["current"]["skipped"], ["unknown_after_write"])

    def test_xml_and_post_mismatch(self):
        f = self.b.parent / "all"
        f.write_bytes(f.read_bytes().replace(b"130", b"131"))
        out = self.view(hotel=1)
        self.assertIn("all_digest_mismatch", out["issues"])
        self.assertTrue(out["current"]["unknown"])

    def test_large_log_last_line_and_duplicate(self):
        file = self.b.parent / "publisher"
        record = b"2026-12-13T08:00:00Z MONITOR_POST_FEED_RESULT=" + file.read_bytes()
        file.write_bytes(b"ignore\n" * 200000 + record)
        self.assertEqual(self.view()["issues"], [])
        file.write_bytes(record + b"\n" + record)
        self.assertEqual(self.view()["evidence_status"], "UNKNOWN")

    def test_public_match_does_not_clear_unknown(self):
        path = self.b.parent / "proof"
        entry = dict(publication_id=7, hotel_id=1, state="provider_verified")
        path.write_text(diag.dump(dict(journal=dict(ok=True, server_writes=0, provider_calls=0,
                                                   unresolved_in_scope=[entry]),
                                        exact=dict(ok=True, server_writes=0, rows=[dict(
                                            entry, public_caption_matches_receipt=True,
                                            registry_receipt_matches=True, public_button_matches_registry=True)]))))
        self.b.write_text(diag.dump(json.loads(self.b.read_bytes()) | {"promoted": "proof"}))
        row = self.view(hotel=1)
        self.assertTrue(row["current"]["proof"][0]["caption"])
        self.assertTrue(row["current"]["unknown"])
        self.assertEqual(row["evidence_status"], "UNKNOWN")


if __name__ == "__main__":
    unittest.main()
