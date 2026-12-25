import importlib.util
import pathlib
import tempfile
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
        self.assertIsNone(r["full_scope_covered"])
        self.assertFalse(r["legacy_scope_exact"])
        self.assertFalse(r["writes_authorized"])
        self.assertIsNone(r["composite_scope"])
        self.assertIsNone(r["canonical_source_delivery"])

    def test_exact_roster(self):
        self.extra["rows"].append({"tourvisor_hotel_id":3})
        self.assertTrue(m.collect(self.base,self.extra,self.audit,self.xml)["legacy_scope_exact"])

    def test_membership_diff_not_full(self):
        self.extra["rows"].append({"tourvisor_hotel_id":3})
        self.xml["rows"].pop("3")
        self.xml["rows"]["4"]={}
        r=m.collect(self.base,self.extra,self.audit,self.xml)
        self.assertFalse(r["scope_comparable"])
        self.assertIsNone(r["full_scope_covered"])
        self.assertFalse(r["legacy_scope_exact"])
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


class CompositeScopeTest(unittest.TestCase):
    def setUp(self):
        self.base={"rows":[{"tourvisor_hotel_id":1,"posts":{"telegram":"https://t.me/anytour/1"}}]}
        self.extra={"rows":[{"tourvisor_hotel_id":2,"posts":{"telegram":"https://t.me/any_toour/2"}}]}
        self.routes={"1":"https://t.me/anytour/1","2":"https://t.me/anytour/22",
                     "3":"https://t.me/any_toour/3","4":"https://t.me/anytour/1"}
        self.additional=[[3,10,3,"fastfill279",None,None,"text","button","photo"]]
        self.copies=[[2,22,"xml",12,"text","button","photo",None,None]]
        self.conflicts=[4]
        self.audit={"mapped":{str(t):{"status":"price_differs"} for t in range(1,5)}}
        self.xml={"rows":{str(t):{} for t in range(1,5)}}
        self.feeds={"telegram":{int(k):v for k,v in self.routes.items()},
                    "max":{3:"https://max.ru/3",4:"https://max.ru/4"}}
        self.feeds["all"]={("tg",i):v for i,v in self.feeds["telegram"].items()} | {("max",i):v for i,v in self.feeds["max"].items()}

    def evaluate(self):
        return m.composite(self.base,self.extra,self.audit,self.xml,self.additional,
                           self.copies,self.routes,self.conflicts,self.feeds)

    def test_composite_classification_not_authority(self):
        r=self.evaluate()
        self.assertTrue(r["classification_complete"])
        self.assertFalse(r["full_scope_covered"])
        self.assertEqual(r["legacy_direct_ids"],[1])
        self.assertEqual(r["legacy_copy_ids"],[2])
        self.assertEqual(r["additional_ids"],[3])
        self.assertEqual(r["conflict_ids"],[4])
        self.assertEqual(r["additional_without_original_ids"],[3])
        self.assertEqual(r["copy_held"],{"2":"xml"})
        self.assertEqual(r["max_outside_legacy_ids"],[3,4])
        self.assertFalse(r["writes_authorized"])
        self.assertIsNone(r["canonical_source_delivery"])

    def test_wrong_copy_target(self):
        self.copies[0][1]=23
        with self.assertRaises(ValueError): self.evaluate()

    def test_legacy_additional_overlap(self):
        self.additional[0][0]=1
        with self.assertRaises(ValueError): self.evaluate()

    def test_conflict_not_an_admission(self):
        self.conflicts=[3,4]
        with self.assertRaises(ValueError): self.evaluate()

    def test_missing_additional_classification(self):
        self.routes["5"]="https://t.me/anytour/5"
        self.feeds["telegram"][5]=self.routes["5"]
        self.feeds["all"]["tg",5]=self.routes["5"]
        self.audit["mapped"]["5"]={"status":"not_verified"}
        self.xml["rows"]["5"]={}
        r=self.evaluate()
        self.assertEqual(r["unclassified_ids"],[5])
        self.assertFalse(r["classification_complete"])

    def test_route_changed_between_manifest_and_feeds(self):
        self.feeds["telegram"][3]="https://t.me/any_toour/33"
        self.feeds["all"]["tg",3]=self.feeds["telegram"][3]
        r=self.evaluate()
        self.assertEqual(r["route_diff_ids"],[3])
        self.assertFalse(r["classification_complete"])

    def test_all_route_mismatch(self):
        self.feeds["all"]["tg",3]="https://t.me/anytour/33"
        with self.assertRaises(ValueError): self.evaluate()

    def test_hash_check_on_raw_xml(self):
        with tempfile.TemporaryDirectory() as root:
            path=pathlib.Path(root)/"telegram.xml"
            data=b'<root><offer id="tg_3"><url>https://t.me/anytour/3</url></offer></root>'
            path.write_bytes(data)
            self.assertEqual(m.read_feeds({"telegram":path},{"telegram":m.hashlib.sha256(data).hexdigest()}),
                             {"telegram":{3:"https://t.me/anytour/3"}})
            with self.assertRaises(ValueError):
                m.read_feeds({"telegram":path},{"telegram":"wrong"})


if __name__=="__main__":
    unittest.main()
