import unittest
from datetime import date, timedelta
from urllib.parse import urlencode

from handoff import check_route, in_calendar

TODAY = date(2026, 12, 12)
BASE = 'https://anytoour.ru/poisk-turov/?'
DEFAULT = dict(country=1, hotel=230, origin='Москва', adults=2, searched=1)
EMPIRE = dict(DEFAULT, **{'from': '2026-12-23'}, to='2026-12-23', minNights=5,
              maxNights=5, meals='Всё включено')
PRICE = dict(departureId=1, departureDate='2026-12-23', nights=5, mealId=7, priceDate='2026-12-10')


class HandoffTest(unittest.TestCase):
    def validate(self, query, offer=PRICE):
        check_route(BASE + urlencode(query), 1, 230, offer, TODAY)

    def test_calendar(self):
        for offset in (-1, 0, 1, 181, 182):
            offer = dict(PRICE, departureDate=str(TODAY + timedelta(days=offset)))
            self.assertEqual(in_calendar(offer, TODAY), offset in (1, 181))
        far = dict(PRICE, departureDate='2027-06-12')
        self.validate(DEFAULT, far)
        with self.assertRaises(ValueError):
            self.validate(EMPIRE, far)

    def test_hold_price(self):
        self.validate(DEFAULT, None)
        with self.assertRaises(ValueError):
            self.validate(EMPIRE, None)
        for changes in (dict(archiveOnly=True), dict(priceDate='2026-12-05'),
                        dict(priceDate='2026-12-13'), dict(departureId=2)):
            with self.assertRaises(ValueError):
                self.validate(EMPIRE, dict(PRICE, **changes))

    def test_mismatch_and_duplicate(self):
        self.validate(EMPIRE)
        for key, value in dict(hotel=502, country=4, origin='Самара', adults=1, ages='0,17',
                               to='2026-12-24', minNights=3, maxNights=8, meals='Завтраки').items():
            with self.assertRaises(ValueError):
                self.validate(dict(EMPIRE, **{key: value}))
        with self.assertRaises(ValueError):
            check_route(BASE + urlencode(EMPIRE) + '&hotel=230', 1, 230, PRICE, TODAY)

    def test_unknown_native_meal_is_not_a_canonical_id(self):
        no_meal = dict(EMPIRE)
        del no_meal['meals']
        for value in (0, 2, 5):
            self.validate(no_meal, dict(PRICE, mealId=value))
            with self.assertRaises(ValueError):
                self.validate(EMPIRE, dict(PRICE, mealId=value))


if __name__ == '__main__':
    unittest.main()
