"""Offline SELECT fixtures. No MySQL connection or production keys required."""
import hashlib
from pathlib import Path
import re
import sqlite3
import unittest

PATH = Path(__file__).resolve().parents[1] / "scripts/diagnostics/match_ananea_identity_occupancy_20261229.sql"
SQL = PATH.read_text(encoding="utf-8")
SELECT = SQL[SQL.index("WITH\n"):SQL.index("LIMIT 129;") + len("LIMIT 129;")]


def digest(value, bits=256):
    assert bits == 256
    return hashlib.sha256(str(value).encode()).hexdigest() if value is not None else None


class Occupancy(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        self.db.create_function("SHA2", 2, digest)
        self.db.create_function("UTC_TIMESTAMP", 0, lambda: "2026-12-29 12:00:00")
        self.db.create_function("CONCAT", -1, lambda *xs: None if None in xs else "".join(xs))
        self.db.executescript("""
            CREATE TABLE local_tv_legacy_links(old_local_id, tv_id, snapshot_sha256, snapshot_json);
            CREATE TABLE local_tv_hotels(id, state, revision, manual_json);
            CREATE TABLE catalog_hotels(id, is_active);
            CREATE TABLE anytour_hotels(id, is_active, revision, profile_sha256, profile_json);
            CREATE TABLE anytour_hotel_sources(namespace,external_key,anytour_hotel_id,source_sha256,source_json);
            CREATE TABLE andromeda_hotel_identities(supplier_namespace,external_hotel_id,local_hotel_id,decision_status);
            CREATE TABLE anex_hotel_search_mappings(anex_hotel_id,catalog_hotel_id,enabled);
            CREATE TABLE anex_hotel_decisions(anex_hotel_id,catalog_hotel_id,decision_status);
            CREATE TABLE anex_review_pair_exclusions(anex_hotel_id,catalog_hotel_id);
            INSERT INTO local_tv_hotels VALUES (151010,'pending',1,'{}');
            INSERT INTO catalog_hotels VALUES (151010,1);
            INSERT INTO anytour_hotels VALUES (7300,1,1,SHA2('private',256),'private');
            INSERT INTO anytour_hotel_sources VALUES
                ('legacy_catalog','151010',7300,SHA2('private',256),'private'),
                ('anytour_local_id','151010',7300,SHA2('private',256),'private');
            INSERT INTO andromeda_hotel_identities VALUES ('vendor','a:b',151010,'accepted');
            INSERT INTO anex_hotel_search_mappings VALUES (99,151010,1);
        """)
        # Replace only the two receipt pins, keeping every lookup and comparison intact.
        pins = re.findall(r"'([0-9a-f]{64})'", SELECT)
        self.assertEqual(len(set(pins)), 2)
        vendor = digest("supplier:" + digest("vendor") + ":" + digest("a:b"))
        self.query = SELECT.replace(pins[0], vendor).replace(pins[1], digest("anex:" + digest("99")))

    def rows(self):
        return [dict(row) for row in self.db.execute(self.query)]

    def states(self):
        return {r["record_type"]: r["record_state"] for r in self.rows()}

    def test_scope_and_private_output(self):
        stripped = re.sub(r"--.*", "", SQL)
        self.assertEqual([x.strip() for x in stripped.split(";") if x.strip()],
                         ["SET TRANSACTION ISOLATION LEVEL REPEATABLE READ",
                          "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY",
                          re.sub(r"--.*", "", SELECT[:-1]), "ROLLBACK"])
        self.assertNotRegex(SELECT.lower(), r"\b(update|insert|delete|replace|drop|into|call|alter)\b")
        rows = self.rows()
        self.assertTrue(all(r["total_rows"] == len(rows) for r in rows))
        for value in ("private", "vendor", "a:b"):
            self.assertNotIn(value, str(rows))
        states = self.states()
        self.assertEqual(states["prior_supplier_identity"], "observed_at_target")
        self.assertEqual(states["prior_anex_mapping"], "observed_at_target")
        self.assertEqual(states["local_tv"], "pending")
        self.assertNotIn("legacy_bridge", states)

    def test_both_pins_moved_out_of_scope(self):
        self.db.execute("UPDATE andromeda_hotel_identities SET local_hotel_id=88")
        self.db.execute("UPDATE anex_hotel_search_mappings SET catalog_hotel_id=88")
        states = self.states()
        self.assertEqual(states["prior_supplier_identity"], "missing_or_moved")
        self.assertEqual(states["prior_anex_mapping"], "missing_or_moved")
        self.assertNotIn("supplier_identity", states)

    def test_namespace_replacement_and_disabled_mapping(self):
        self.db.execute("UPDATE andromeda_hotel_identities SET supplier_namespace='vendor:a', external_hotel_id='b'")
        self.db.execute("UPDATE anex_hotel_search_mappings SET enabled=0")
        self.assertEqual(self.states()["prior_supplier_identity"], "missing_or_moved")
        self.assertEqual(self.states()["prior_anex_mapping"], "changed_or_manual")

    def test_cross_target_conflicts_and_local_manual(self):
        self.db.executescript("""
            INSERT INTO andromeda_hotel_identities VALUES ('vendor','a:b',333,'accepted');
            INSERT INTO anex_hotel_decisions VALUES (99,444,'accepted');
            INSERT INTO anex_review_pair_exclusions VALUES (99,555);
            UPDATE local_tv_hotels SET manual_json='private';
        """)
        states = self.states()
        self.assertEqual(states["prior_supplier_identity"], "multiple_or_manual")
        self.assertEqual(states["prior_anex_mapping"], "multiple_or_manual")
        self.assertEqual(states["local_manual"], "present")
        self.assertEqual({r["tv_id"] for r in self.rows() if r["tv_id"]}, {151010,333,444,555})

    def test_reverse_links_owners_and_integrity(self):
        self.db.executescript("""
            INSERT INTO local_tv_hotels VALUES (44,'excluded',2,'{}');
            INSERT INTO local_tv_legacy_links VALUES
                (7300,44,SHA2('private',256),'private'), (77,151010,NULL,'private');
            UPDATE anytour_hotels SET profile_json='changed';
            UPDATE anytour_hotel_sources SET anytour_hotel_id=77, source_sha256='bad'
                WHERE namespace='anytour_local_id';
        """)
        rows = self.rows()
        self.assertEqual({(r["own_id"], r["tv_id"], r["record_state"]) for r in rows
                          if r["record_type"] == "legacy_bridge"},
                         {(77,151010,"unverified_hash"), (7300,44,"inactive")})
        self.assertEqual(self.states()["anytour_profile"], "unverified_hash")
        self.assertEqual(self.states()["anytour_source:anytour_local_id"], "unverified_hash")
        self.assertNotIn("anytour_reverse_source:anytour_local_id", self.states())

    def test_overflow(self):
        initial = len(self.rows())
        self.db.executemany("INSERT INTO anex_hotel_search_mappings VALUES (?,151010,1)",
                            [(1000+i,) for i in range(129-initial)])
        self.assertEqual(len(self.rows()), 129)
        self.assertEqual(self.rows()[0]["total_rows"], 129)
        self.db.execute("INSERT INTO anex_hotel_search_mappings VALUES (2000,151010,1)")
        self.assertEqual(len(self.rows()), 129)
        self.assertEqual(self.rows()[0]["total_rows"], 130)


if __name__ == "__main__":
    unittest.main()
