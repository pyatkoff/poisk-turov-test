import subprocess
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "diagnostics"))
import coordination_journal_capacity as capacity


class CapacityTest(unittest.TestCase):
    repository = "pyatkoff/poisk-turov-test"
    number = 4709
    observed_at = datetime(2026, 11, 29, 10, tzinfo=timezone.utc)

    def issue(self, **fields):
        return {
            "repository_url": f"https://api.github.com/repos/{self.repository}",
            "number": self.number, "comments": 0, "state": "open", "locked": False,
            **fields,
        }

    def check(self, response, history=()):
        with patch.object(capacity, "fetch_issue", return_value=response):
            return capacity.check_journal(self.repository, self.number, observed_at=self.observed_at, history=history)

    def sample(self, hours, comments, **fields):
        return {
            "repository": self.repository, "issue": self.number, "status": "ok", "comments": comments,
            "observed_at": (self.observed_at - timedelta(hours=hours)).isoformat(), **fields,
        }

    def test_capacity_boundaries(self):
        for count, status in ((1999, "ok"), (2000, "prepare"), (2299, "prepare"),
                              (2300, "urgent"), (2499, "urgent"), (2500, "full"),
                              (2501, "full")):
            with self.subTest(count=count):
                result = self.check(self.issue(comments=count))
                self.assertEqual(result["status"], status)
                self.assertEqual(result["remaining"], max(0, 2500 - count))

    def test_unavailable_even_with_capacity(self):
        for fields in ({"state": "closed"}, {"locked": True}, {"pull_request": {}}):
            with self.subTest(fields=fields):
                self.assertEqual(self.check(self.issue(**fields))["status"], "unavailable")

    def test_invalid_or_failed_read_is_unverified(self):
        for response in ([], {}, self.issue(number=5360), self.issue(comments=False),
                         self.issue(repository_url="https://api.github.com/repos/owner/other")):
            with self.subTest(response=response):
                self.assertEqual(self.check(response)["status"], "unverified")
        with patch.object(capacity, "fetch_issue", side_effect=subprocess.TimeoutExpired("gh", 20)):
            self.assertEqual(capacity.check_journal(self.repository, self.number)["status"], "unverified")

    def test_burst_can_trigger_alerts_before_fixed_thresholds(self):
        for current, previous, expected, hours in ((1780, 1760, "prepare", 36), (1900, 1800, "urgent", 6)):
            with self.subTest(current=current):
                result = self.check(self.issue(comments=current), [self.sample(1, previous), self.sample(24, 1700)])
                self.assertEqual(result["status"], expected)
                self.assertEqual(result["forecast_hours"], hours)
                self.assertEqual(result["observed_at"], self.observed_at.isoformat())

    def test_forecast_ignores_old_or_incomparable_samples(self):
        history = [None, self.sample(25, 0), self.sample(0.5, 0), self.sample(-2, 0),
                   self.sample(1, 1900), self.sample(1, 11, issue=5360),
                   self.sample(1, 11, repository="another/repo"), self.sample(1, 11, status="unavailable"),
                   self.sample(1, 11, observed_at="2026-11-29T09:00:00")]
        result = self.check(self.issue(comments=1800), history)
        self.assertEqual(result["status"], "ok")
        self.assertNotIn("forecast_hours", result)

    def test_forecast_never_lowers_a_capacity_alert(self):
        result = self.check(self.issue(comments=2300), [self.sample(24, 2299)])
        self.assertEqual(result["status"], "urgent")
        self.assertEqual(result["forecast_hours"], 4800)


if __name__ == "__main__":
    unittest.main()
