"""Regression cases for the private review allowlist, independent of live APIs."""
import hashlib
import json
import unittest
from pathlib import Path


def fingerprint(tv_id, feed_title, search_id, profile_title, country):
    identity = [tv_id, feed_title, search_id, profile_title, country]
    payload = json.dumps(identity, ensure_ascii=False).encode()
    return hashlib.sha256(payload).hexdigest()[:24]


class VerifiedRoutesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = Path(__file__).with_name("verified.txt")
        cls.verified = set(path.read_text(encoding="utf-8").splitlines())

    def test_tv1149_needs_identity_review(self):
        # QA 49097255167. Revisit this exact pair after LOCAL/MATCH confirmation.
        self.assertNotIn(fingerprint(
            1149, "Qvor Kirman Premium", 4430, "DELPHIN DELUXE RESORT", "Турция"
        ), self.verified)

    def test_known_routes_stay_distinct(self):
        controls = [
            (108, "Pickalbatros Aqua Blu Hurghada", 3,
             "PICKALBATROS AQUA BLU RESORT (EX. PICKALBATROS SEA WORLD)", "Египет"),
            (502, "Empire Hotel Aqua Park", 230,
             "EMPIRE HOTEL AQUA PARK (EX. THE THREE CORNERS TRITON EMPIRE)", "Египет"),
            (1126, "Sun Heaven Hotel", 502,
             "SUN HEAVEN HOTEL (EX. CLUB SUN HEAVEN FAMILY & SPA)", "Турция"),
        ]
        for identity in controls:
            with self.subTest(tv_id=identity[0]):
                self.assertIn(fingerprint(*identity), self.verified)
