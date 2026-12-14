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
                 '<description>private caption</description></offer>' for prefix in ("tg", "max")]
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
                          offer=dict(tourvisorHotelId=1, price=amount, departureDate="2026-12-30", nights=7)))
                 for k in ("telegram", "max")]
        pub = dict(native_receipt={"receipt_sha256": name}, nightly_cycle=identity, updated_pairs=1,
                   ok=True, result_status="completed", held_pairs=0, unchanged_pairs=0,
                   updates=[dict(tourvisor_hotel_id=1, price=amount, posts=posts)],
                   deferred=[dict(tourvisor_hotel_id=2, reason="no_fresh_observation")],
                   deferred_counts={"no_fresh_observation": 1})
        put("publisher", pub)
        put("server", dict(ok=True, server_writes=0, provider_calls=0, pending=None, batch=None,
                           cycle=dict(identity, state="completed"), collection=identity,
                           feed_confirmed_since_writer_start=[1], feed_sha256=hashes))
        manifest = folder / "manifest"
        manifest.write_text(diag.dump(files))
        return manifest

    def view(self, **options):
        args = dict(manifest=self.b, previous=None, refresh=False, hotel=None, page=1,
                    limit=20, proof=False, full_page=False)
        return diag.compact(self.db, SimpleNamespace(**(args | options)))

    def change(self, role, **fields):
        file = self.b.parent / role
        file.write_text(diag.dump(json.loads(file.read_bytes()) | fields))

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
