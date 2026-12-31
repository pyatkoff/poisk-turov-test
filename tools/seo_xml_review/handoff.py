"""Private URL checks. No navigation or supplier calls."""
from datetime import date, timedelta
from urllib.parse import parse_qs, urlsplit

# Native Tourvisor IDs accepted by Search3 meal_catalog (global), NOT meal_plan_id.
MEALS = {3: 'Завтраки', 4: 'Полупансион', 7: 'Всё включено', 9: 'Ультра всё включено'}


def in_calendar(offer, as_of):
    # visual-search/app.js: S = local tomorrow, C = S + 180 (inclusive).
    return 1 <= (date.fromisoformat(offer['departureDate']) - as_of).days <= 181


def check_route(url, country_id, hotel_id, offer, as_of):
    """Check decoded fields against the catalog and PRICE, independently of serialization."""
    parsed = urlsplit(url)
    if (parsed.scheme, parsed.netloc, parsed.path, parsed.fragment) != (
            'https', 'anytoour.ru', '/poisk-turov/', ''):
        raise ValueError('unexpected Search3 destination')
    fields = parse_qs(parsed.query, keep_blank_values=True, strict_parsing=True)
    expected = dict(country=str(country_id), hotel=str(hotel_id), origin='Москва',
                    adults='2', searched='1')
    if offer:
        if (offer['departureId'] != 1 or offer.get('archiveOnly')
                or not 0 <= (as_of - date.fromisoformat(offer['priceDate'])).days <= 6):
            raise ValueError('not a recent Moscow observation')
        if not 1 <= offer['nights'] <= 28:
            raise ValueError('unsupported stay')
        if in_calendar(offer, as_of):
            expected['from'] = expected['to'] = offer['departureDate']
            expected['minNights'] = expected['maxNights'] = str(offer['nights'])
            if offer['mealId'] in MEALS:
                expected['meals'] = MEALS[offer['mealId']]
    if fields != {key: [value] for key, value in expected.items()}:
        raise ValueError('unexpected Search3 parameters')
