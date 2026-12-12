"""seo-hotel-fit-01. Use bounded, complete LOCAL profile entries only."""
import html
import re


def text(value):
    if not isinstance(value, str):
        return ''
    return ' '.join(html.unescape(re.sub(r'<[^>]+>', ' ', value)).split())


def entries(group, key):
    raw = group.get(key) if isinstance(group, dict) else None
    if not isinstance(raw, str):
        return []
    # Keep whole list items including scope, exceptions and seasonal restrictions.
    values = re.findall(r'<li\b[^>]*>(.*?)</li>', raw, re.I | re.S)
    return [s for s in map(text, values) if 3 <= len(s) <= 165 and
            not re.search(r'(?i)^(?:нет данных|не указано|уточняется)$', s)]


def age_note(profile, children):
    name = text(profile.get('name')).upper().split('(EX.')[0]
    description = text(profile.get('description'))
    # A pool, wing, club or restaurant restriction is not a hotel policy.
    marks = re.findall(r'\bADULTS? ONLY\b(?:\s*(\d{2})\+)?', name)
    marks += re.findall(
        r'(?:^|[.!?]\s+)Отель только для взрослых(?:\s*\(?(\d{2})\+\)?)?(?=[.!?]|$)',
        description, re.I)
    marks += re.findall(r'(?:^|[.!?]\s+)Отель только для взрослых \(\+(\d{2})\)', description, re.I)
    restriction = re.compile(
        r'(?:отель не (?:принимает|размещает) (?:гостей|детей) (?:младше|до)|'
        r'отель принимает к размещению гостей от|в отеле не принимаются дети до) (\d{1,2}) лет', re.I)
    for sentence in re.split(r'[.!?]', description):
        match = restriction.fullmatch(sentence.strip())
        if match:
            marks.append(match[1])
    other_children = []
    for line in children:
        match = restriction.fullmatch(line.rstrip('.'))
        if match:
            marks.append(match[1])
        else:
            other_children.append(line)
    if not marks:
        return ''
    limits = sorted(set(filter(None, marks)))
    rule = ' / '.join(value + '+' for value in limits) or 'только для взрослых'
    if len(limits) > 1 or other_children:
        return f'В профиле указано «{rule}». Уточните у отеля условия для детей и ограничения по категориям номеров.'
    if not limits:
        return 'Отель только для взрослых. Уточните минимальный возраст до выбора тура.'
    return f'Отель принимает гостей {rule}. Для поездки с детьми младше {limits[0]} лет выберите другой отель.'


def observations(profile):
    info = profile.get('hotelInformation') or {}
    if not isinstance(info, dict):
        return []
    services = info.get('services')
    child = entries(services, 'child')
    beach = entries(info.get('infrastructure'), 'beach')
    paid = entries(services, 'servicesPay')
    result = []
    limit = age_note(profile, child)
    if limit:
        result.append(('Возраст гостей', limit))
    else:
        activities = [s for s in child if re.search(r'клуб|бассейн|аквапарк|горк[аи]|площадк', s, re.I)]
        if activities:
            detail = next((s for s in activities if re.search(r'\d+\s*(?:лет|год)', s)), activities[0])
            result.append(('С детьми', detail))
    shore = next((s for s in beach if re.search(
        r'\d\s*(?:км|м(?:етр[а-я]*)?)\b|через дорогу|трансфер|вход в море|заход в море', s, re.I)), '')
    if shore:
        result.append(('Пляж', shore))
    # Do not recommend facilities merely because a section exists.
    extra = next((s for s in paid if re.search(r'дайвинг|сауна|массаж|спа|трансфер|теннис|аквапарк', s, re.I)
                  and not re.search(r'бесплат|включен|включён', s, re.I)), '')
    if extra:
        result.append(('За доплату', extra))
    return result


def fit_section(profile):
    notes = observations(profile)
    if not notes:
        return ''
    rows = ''.join(f'<li><b>{label}</b><span>{html.escape(value)}</span></li>'
                   for label, value in notes)
    return ('<section class="fit"><h2>Кому подходит и что учесть</h2>'
            f'<ul>{rows}</ul><small>По данным профиля отеля. Условия на даты поездки '
            'и размещение в выбранном номере уточняйте перед бронированием.</small></section>')
