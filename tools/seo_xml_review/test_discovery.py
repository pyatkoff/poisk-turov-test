import json
import re
import unittest

from discovery import alternatives, metadata, price_question


class DiscoveryTest(unittest.TestCase):
    hotel = {'country': {'name': 'Египет'}, 'region': {'name': 'Хургада'}, 'category': 4}

    def test_only_confirmed_region_and_category(self):
        profiles = {1: self.hotel, 2: self.hotel, 3: dict(self.hotel, category=3),
                    4: dict(self.hotel, region=None), 5: dict(self.hotel, country={'name': 'x'})}
        blocks = alternatives(profiles, {i: f'<{i}>' for i in profiles})
        self.assertEqual(set(blocks), {1, 2})
        self.assertIn('href="2.html">&lt;2&gt;', blocks[1])
        self.assertNotIn('href="1.html"', blocks[1])

    def test_no_invented_offer_or_script_breakout(self):
        title = 'One </script><script> & "Two"'
        head = metadata(title, self.hotel, [])
        self.assertEqual(head.count('</script>'), 1)
        data = json.loads(re.search(r'ld\+json">(.*?)</script>', head)[1])
        self.assertEqual(data['name'], title)
        self.assertEqual(set(data), {'name', '@context', '@type', 'address'})
        self.assertNotIn('ld+json', metadata(title, None, []))

    def test_price_answer_needs_consistent_history(self):
        rows = [dict(date='2026-12-01', minPrice=90000), dict(date='2026-12-02', minPrice=90123)]
        offer = dict(priceDate='2026-12-02', price=90123, nights=7,
                     departureDate='2027-01-17', series=rows)
        self.assertIn('выше минимума на 123', price_question('A', offer))
        for changes in [dict(archiveOnly=True), dict(price=12), dict(series=rows[:1])]:
            self.assertFalse(price_question('A', dict(offer, **changes)))


if __name__ == '__main__':
    unittest.main()
