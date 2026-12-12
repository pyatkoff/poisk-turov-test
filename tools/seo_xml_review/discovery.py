"""Private HTML only. No public page identities, canonical URLs or Offer markup."""
from collections import defaultdict
from datetime import date
from html import escape
import json


def grouping(hotel):
    country = (hotel.get('country') or {}).get('name')
    region = (hotel.get('region') or {}).get('name')
    stars = hotel.get('category')
    if not country or not region or type(stars) is not int or not 1 <= stars <= 5:
        return None
    return country, region, stars


def alternatives(profiles, names):
    groups = defaultdict(list)
    result = {}
    for key, profile in profiles.items():
        group = grouping(profile)
        if group:
            groups[group].append(key)
    for (country, region, stars), keys in groups.items():
        if len(keys) < 2:
            continue
        keys.sort(key=lambda key: (names[key].casefold(), key))
        for i, key in enumerate(keys):
            # A circular list distributes links without suggesting an editorial ranking.
            peers = [keys[(i+j) % len(keys)] for j in range(1, min(len(keys), 4))]
            links = ''.join(f'<li><a class="blue" href="{int(peer)}.html">{escape(names[peer])}</a></li>'
                            for peer in peers)
            result[key] = (f'<section class="alternatives"><h2>Другие отели {stars}★</h2>'
                           f'<p>{escape(country)} · {escape(region)}. Сравните номера и условия отдыха.</p>'
                           f'<ul>{links}</ul></section>')
    return result


def metadata(title, profile, images):
    if not profile:
        return f'<meta name="description" content="{escape(title)}. Данные отеля проходят проверку.">'
    country = profile['country']['name']
    region = (profile.get('region') or {}).get('name')
    address = {'@type': 'PostalAddress', 'addressCountry': country}
    if region:
        address['addressRegion'] = region
    entity = {'@context': 'https://schema.org', '@type': 'Hotel', 'name': title, 'address': address}
    if images:
        entity['image'] = images[:5]
    place = ', '.join(filter(None, (region, country)))
    description = f'{title} ({place}). Подберите даты, длительность и состав туристов для поиска тура из Москвы.'
    payload = json.dumps(entity, ensure_ascii=False).replace('<', r'\u003c')
    return (f'<meta name="description" content="{escape(description)}">'
            f'<script type="application/ld+json">{payload}</script>')


def price_question(title, offer):
    if not offer or offer.get('archiveOnly') or len(offer['series']) < 2:
        return ''
    series = offer['series']
    low = min(series, key=lambda row: row['minPrice'])
    last = series[-1]
    if last['date'] != offer['priceDate'] or last['minPrice'] != offer['price']:
        return ''

    def when(value):
        return date.fromisoformat(value).strftime('%d.%m.%Y')

    def money(value):
        return f'{value:,.0f} ₽'.replace(',', ' ')

    gap = last['minPrice'] - low['minPrice']
    phrase = f'выше минимума на {money(gap)}' if gap > 0 else 'совпадает с минимумом'
    return (f'<details class="hotel-facts"><summary>Как менялась цена тура в {escape(title)}?</summary>'
            f'<p>Для двоих из Москвы с вылетом {when(offer["departureDate"])} '
            f'на {int(offer["nights"])} ноч. минимум среди наблюдений составил '
            f'{money(low["minPrice"])} ({when(low["date"])}). '
            f'Последнее наблюдение за {when(last["date"])} — {money(last["minPrice"])}, '
            f'{phrase}. Сравнение относится только к этому номеру, оператору и питанию. '
            'Наличие и стоимость на момент покупки нужно проверить в поиске.</p></details>')
