import importlib.util
import pathlib
import unittest

path = pathlib.Path(__file__).parents[1] / "scripts/diagnostics/price_publisher_scope_audit.py"
spec = importlib.util.spec_from_file_location("scope_audit", path)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class ScopeAuditTest(unittest.TestCase):
    def setUp(self):
        self.base = {"rows": [{"tourvisor_hotel_id": 1}]}
        self.extra = {"rows": [{"tourvisor_hotel_id": 2}]}
        self.audit = {"run": 5, "job": 6, "window_utc": ["a", "b"], "source": "projection",
                      "mapped": {"1":{"status":"full_match"},"2":{"status":"price_differs"},
                                 "3":{"status":"priced_but_missing"}},
                      "stable_counts":{"full_match":1,"price_differs":1,"priced_but_missing":1}}
        self.xml = {"rows":{"1":{},"2":{},"3":{}}, "unique":3,"window":["c","d"]}

    def test_outside_roster_no_write(self):
        r = m.collect(self.base,self.extra,self.audit,self.xml)
        self.assertEqual(r["outside_roster_ids"],[3])
        self.assertEqual(r["outside_roster_mismatch_ids"],[3])
        self.assertEqual(r["inside_roster_mismatch_ids"],[2])
        self.assertFalse(r["full_scope_covered"])
        self.assertFalse(r["writes_authorized"])
        self.assertFalse(r["outside_roster_candidate_rows"][0]["admit"])
        self.assertIsNone(r["canonical_source_delivery"])

    def test_exact_roster(self):
        self.extra["rows"].append({"tourvisor_hotel_id":3})
        self.assertTrue(m.collect(self.base,self.extra,self.audit,self.xml)["full_scope_covered"])

    def test_membership_diff_not_full(self):
        self.extra["rows"].append({"tourvisor_hotel_id":3})
        self.xml["rows"].pop("3")
        self.xml["rows"]["4"]={}
        r=m.collect(self.base,self.extra,self.audit,self.xml)
        self.assertFalse(r["scope_comparable"])
        self.assertFalse(r["full_scope_covered"])
        self.assertEqual(r["audit_only_ids"],[3])
        self.assertEqual(r["xml_only_ids"],[4])

    def test_duplicate_roster_fail_closed(self):
        self.extra["rows"].append({"tourvisor_hotel_id":1})
        with self.assertRaises(ValueError): m.collect(self.base,self.extra,self.audit,self.xml)

    def test_unreliable_audit_fail_closed(self):
        self.audit["stable_counts"]["full_match"]=2
        with self.assertRaises(ValueError): m.collect(self.base,self.extra,self.audit,self.xml)

    def test_invalid_key_fail_closed(self):
        self.xml["rows"]["01"]={}
        with self.assertRaises(ValueError): m.collect(self.base,self.extra,self.audit,self.xml)

    def test_unknown_status_fail_closed(self):
        self.audit["mapped"]["3"]["status"]="success?"
        with self.assertRaises(ValueError): m.collect(self.base,self.extra,self.audit,self.xml)

    def test_duplicate_json_keys(self):
        with self.assertRaises(ValueError):
            m.json.loads('{"1": 1, "1": 2}', object_pairs_hook=m.strict_object)

    def test_roster_pin(self):
        m.verify_pin({"git_blob_sha1": "expected"}, "expected", "base")
        with self.assertRaises(ValueError):
            m.verify_pin({"git_blob_sha1": "wrong"}, "expected", "base")


if __name__=="__main__":
    unittest.main()
