"""seo-hotel-fit-01 regression examples from closed profiles and synthetic negatives."""
import unittest
from fit import observations, fit_section


def child(value):
    return {'hotelInformation': {'services': {'child': f'<ul><li>{value}</li></ul>'}}}


class FitTest(unittest.TestCase):
    def test_missing_and_untrusted(self):
        for profile in ({}, {'hotelInformation': []}, {'hotelInformation': {'services': []}},
                        {'roomType': 'family', 'mealId': 7}, child('нет данных')):
            self.assertEqual(fit_section(profile), '')
        self.assertIn('&lt;script&gt;', fit_section(child('бассейн &lt;script&gt;')))

    def test_tv108_preserves_age_and_scope(self):
        profile = child('мини-клуб от 4 до 12 лет')
        info = profile['hotelInformation']
        info['services']['servicesPay'] = '<li>дайвинг</li><li>массаж</li>'
        info['infrastructure'] = {'beach': '<li>пляж соседнего отеля в 600 метрах</li>'}
        self.assertEqual(observations(profile), [('С детьми', 'мини-клуб от 4 до 12 лет'),
                                                ('Пляж', 'пляж соседнего отеля в 600 метрах'),
                                                ('За доплату', 'дайвинг')])

    def test_ages_and_conflicts(self):
        profile = {'name': 'ADAM & EVE HOTEL ADULTS ONLY 16+',
                   'description': 'Отель только для взрослых (16+).'}
        self.assertIn('16+', fit_section(profile))
        profile.update(child('отель не принимает детей младше 16 лет'))
        self.assertNotIn('Уточните', fit_section(profile))
        profile.update(child('детский бассейн'))
        self.assertIn('Уточните', fit_section(profile))
        self.assertNotIn('С детьми', fit_section(profile))
        self.assertIn('16+ / 18+', fit_section(dict(profile, description='Отель только для взрослых (18+).')))

    def test_facilities_are_not_hotel_policy(self):
        for value in ('Зона только для взрослых 18+.', 'Бассейн только для взрослых.',
                      'Виллы для гостей старше 18 лет.', 'Номера только для взрослых (Adults Only).'):
            self.assertEqual(fit_section({'description': value}), '')

    def test_empire_preserves_exception(self):
        self.assertIn('без подогрева в зимний период',
                      fit_section(child('детский бассейн (без подогрева в зимний период)')))


if __name__ == '__main__':
    unittest.main()
