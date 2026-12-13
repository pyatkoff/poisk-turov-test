"""Build the isolated Search3 Design 2.1 page offline from the verified NEXT 5431 payload."""
from hashlib import sha256
from pathlib import Path
import re

HERE = Path(__file__).resolve().parent
PREFIX = '/_preview/search3-design-21'
PAGE = PREFIX + '/poisk-turov/'
LAYERS = ('ui', 'facts', 'flights')
SCRIPTS = (
    'prototype-search/config.js', 'runtime-v3.js', 'lead-search-context.js',
    'visual-search/lead-runtime-v1.js', 'search3-canonical-profiles-v1.js',
    'search3-local-db-provider-v1.js', 'prototype-search/data.js',
    'prototype-search/calendar-exact-hotel-v1.js', 'prototype-search/source-receipt-v1.js',
    'prototype-search/search-lifecycle-v1.js', 'prototype-search/lead.js',
    'prototype-search/hotel-popularity-v1.js', 'visual-search/live-bridge.js',
    'visual-search/flight-picker-v18.js', 'visual-search/filter-panel-v1.js', 'visual-search/app.js',
)
OTHER = (
    'visual-search/offer-list-v1.js', 'visual-search/hotel-details-v1.js',
    'visual-search/flight-picker-ui-v1.js', 'visual-search/styles.css',
    'visual-search/mobile-controls-v1.css', 'site-header-v2.css', 'preview-lead-disabled.php',
)
HEADERS = """<?php
header('Content-Type: text/html; charset=utf-8');
header('X-Robots-Tag: noindex, nofollow, noarchive');
header('Cache-Control: no-store');
header('Referrer-Policy: same-origin');
header("Content-Security-Policy: default-src 'self'; base-uri 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; connect-src 'self'; form-action 'none'; object-src 'none'");
?>
"""
HEADER = """<header class="at-global-header header">
  <div class="at-global-header__inner">
    <a class="at-global-header__logo" href="#search" aria-label="AnyTour — к поиску"><img src="./assets/anytour-logo.svg" alt="AnyTour" width="224" height="61"></a>
    <strong>Поиск туров</strong>
    <span class="at-global-header__actions">Дизайн 2.1</span>
  </div>
</header>"""
NOTICE = 'Поиск по текущим предложениям. Отправка заявок отключена.'


def once(text, old, new):
    if text.count(old) != 1:
        raise ValueError(f'Unexpected NEXT source near {old[:70]}')
    return text.replace(old, new)


STORAGE_KEYS = ('anytour.prototype.v18.destinations.v1', 'anytour.departures.v1',
                'anytour.prototype.v18.favorites.v1')
NEXT_APP = '458f997e01eb70eb16e96341d938e1a9803503c1614ae1e17e5e63262c308cde'


def transform(name, text):
    if name == 'visual-search/app.js':
        if sha256(text.encode()).hexdigest() != NEXT_APP:
            raise ValueError('Unexpected NEXT app')
        # Separate persistent preferences on the same origin. History state belongs to each tab.
        for key in STORAGE_KEYS:
            if text.count("'" + key + "'") != 2:
                raise ValueError('Unexpected storage key ' + key)
            text = text.replace("'" + key + "'", "'design21." + key + "'")
        return text
    if name == 'prototype-search/config.js':
        config = text.split('search3TVSessionEnabled:', 1)[0]
        if "api:'/api-v2.php'" not in config or "anexApi:'/_preview/search3-anex-candidate/api-anex-search3-preview.php'" not in config:
            raise ValueError('Unexpected NEXT API routes')
        config = once(config, "leadApi:'../preview-lead-disabled.php'", f"leadApi:'{PREFIX}/preview-lead-disabled.php'")
        config = once(config, 'window.V2_CONFIG={', 'window.V2_CONFIG=Object.freeze({')
        return config + """search3TVSessionEnabled:true,localTvCatalogEnabled:true,
search3MessengerEnabled:false,metrikaCounter:0,search3PublicEntry:'live',
search3PublicBase:'""" + PAGE + """'});
window.AnyTourPublicConfigV1=Object.freeze({valid:true,profile:'live',entry:'search',
 asset:name=>'../visual-search/'+name});
"""
    if name in ('prototype-search/data.js', 'search3-canonical-profiles-v1.js'):
        text = once(text, "['/poisk-turov/','/poisk-turov/index.php']", f"['{PAGE}','{PAGE}index.php']")
    if name == 'prototype-search/data.js':
        # No messenger transport in this build, even if a caller attempts a direct handoff.
        start = text.index('async function messengerHandoff(')
        end = text.index('async function xr(r,t){if(C?.quoteMutation)', start)
        text = once(text[:start] + text[end:], 'messengerHandoff:messengerHandoff,', '')
    if name == 'lead-search-context.js':
        text = once(text, "t.leadApi||'/poisk-turov-test/v2/lead-adapter-v2.php'", 't.leadApi')
    if name == 'visual-search/lead-runtime-v1.js':
        # Retain the donor's verification and itinerary payload, omit the submission transport.
        start = text.index('async function submitLead(')
        end = text.index('function createProviderLeadSession(', start)
        text = text[:start] + 'async function submitLead(){return false}' + text[end:]
        text = once(text, "const o=String(t.leadApi||'/poisk-turov-test/v2/lead-adapter.php');", '')
    if name == 'visual-search/live-bridge.js':
        text = once(text, 'Чтобы передать выбранный тур менеджеру, перейдите в Telegram или MAX и запустите бота.',
                    'В этой версии заявки и переходы в мессенджеры отключены.')
    return text


def build(source: Path, target: Path, *, local_candidate=False):
    if target.is_symlink() or (target.exists() and any(target.iterdir())):
        raise ValueError('Expected empty output directory')
    files = {}
    for name in SCRIPTS + OTHER:
        raw = (source / name).read_text(encoding='utf-8')
        files[name] = transform(name, raw).encode()
    assets = source / 'visual-search/assets'
    for glob in ('*.woff2', 'inter-LICENSE.txt', 'favicon.png', 'anytour-logo.svg',
                 'photo-unavailable.svg', 'operators/*.svg', 'operators/*.png'):
        for path in sorted(assets.glob(glob)):
            files[path.relative_to(source).as_posix()] = path.read_bytes()
    for layer in LAYERS:
        for ext in ('js', 'css'):
            name = layer + '.' + ext
            files['visual-search/' + name] = (HERE / name).read_bytes()

    # Opt-in comparison and verified update. The create-only publisher keeps
    # the exact pinned #5484 payload with its original checksums.
    if local_candidate:
        # The pinned app expands at most eight offers per click. Buttons
        # follow the entire sorted list, even when only one group has more.
        offers = 'visual-search/offer-list-v1.js'
        files[offers] = once(
            files[offers].decode(),
            'Ещё варианты: ${m(K(e.offers[0]))}, ${m(p(e.offers[0]))} (${e.offers.length-t})',
            '<span>Показать ещё ${e.offers.length-t>8 ? "8 из "+(e.offers.length-t) : w(e.offers.length-t).replace(" ", "&nbsp;")} '
            '<span class="${s.length===1 ? "sr-only" : "at21-more-context"}">'
            '${m(K(e.offers[0]))}, ${m(p(e.offers[0]))}</span></span>',
        ).encode()
        # In grouped offers the badge action only repeats the operator name
        # in a page toast behind the modal. Render the escaped name in place.
        files[offers] = once(
            files[offers].decode(), '${I(f.operator)}',
            '<span class="at21-operator">Туроператор <b>${m(f.operator)}</b></span>',
        ).encode()
        # Preserve the donor's offer rendering and all delegated handlers.
        # Only the opt-in candidate changes how the resulting HTML is mounted.
        rooms = 'visual-search/hotel-details-v1.js'
        helper = (HERE / 'candidate/room-press.js').read_text(encoding='utf-8')
        markup = once(files[rooms].decode(), 'P.innerHTML=B+C.map',
                      '\n' + helper + '\nrenderRoomCards(P,B+C.map')
        # Large lists normally defer the third and later tariffs. Keep the
        # group with a live price notice available for identity checks.
        markup = once(markup, 'renderRoomCards(P,B+C.map',
                      "const noticedKey=P.querySelector('.room-offer-choice.at21-updated')?.dataset.offerKey;"
                      "renderRoomCards(P,B+C.map")
        markup = once(markup, 'c.every(e=>e.key!==J&&e.key!==g',
                      'c.every(e=>e.key!==noticedKey&&e.key!==J&&e.key!==g')
        files[rooms] = once(markup, "</p>');if(F.length)", "</p>'));if(F.length)").encode()
        files['visual-search/ui.js'] += b'\n' + (HERE / 'candidate/cards.js').read_bytes()
        files['visual-search/ui.js'] += b'\n' + (HERE / 'candidate/groups.js').read_bytes()
        files['visual-search/ui.js'] += b'\n' + (HERE / 'candidate/budget.js').read_bytes()
        files['visual-search/ui.js'] += b'\n' + (HERE / 'candidate/meals.js').read_bytes()
        files['visual-search/flights.js'] = (HERE / 'candidate/flights.js').read_bytes()
        files['visual-search/ui.css'] += b'\n' + (HERE / 'candidate/ui.css').read_bytes()

    def asset(name):
        return '../' + name + '?v=' + sha256(files[name]).hexdigest()[:12]

    html = (source / 'visual-search/index.html').read_text(encoding='utf-8')
    html = once(html, '<header class="header" data-site-header-slot></header>', HEADER)
    html = once(html, '<form id="search-form" class="search-box">', '<form id="search-form" class="search-box" data-next-inline-pickers>')
    html = once(html, '<span class="private-badge"><span class="status-dot"></span> Версия для проверки</span>', '')
    html = once(html, 'class="brand footer-brand" href="/"', 'class="brand footer-brand" href="#search"')
    html = once(html, '<span>NEXT</span>', '<span>Дизайн 2.1</span>')
    # The donor's standard About dialog describes a real messenger handoff.
    html = once(html, '<button class="text-button" data-action="about">О данных</button>',
                '<details><summary class="text-button">О данных</summary><p>Календарь показывает ранее найденные цены. '
                'При выборе тура проверяем цену у поставщика. Отправка заявок отключена.</p></details>')
    for tag, replacement in [('prototype-tools wrap', ''), ('demo-note preview-disclosure', f'<p class="form-price-note" role="status">{NOTICE}</p>')]:
        start = html.index(f'<details class="{tag}">')
        html = html[:start] + replacement + html[html.index('</details>', start) + len('</details>'):]
    html = html[:html.index('<script src="./fixture-data.js"')] + html[html.index('</head>'):]
    html = re.sub(r'((?:src|href)=")(\.\.?/)([^"]+)"',
                  lambda m: m[1] + asset(('visual-search/' if m[2] == './' else '') + m[3]) + '"', html)
    tags = [f'<link rel="stylesheet" href="{asset("visual-search/" + x + ".css")}">' for x in LAYERS]
    tags += [f'<script src="{asset(name)}" defer></script>' for name in (*SCRIPTS, *(f'visual-search/{x}.js' for x in LAYERS))]
    html = once(html, '</head>', '\n  '.join(tags) + '\n</head>')
    files['poisk-turov/index.php'] = (HEADERS + html).encode()
    for name, data in sorted(files.items()):
        path = target / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


if __name__ == '__main__':
    import sys
    build(Path(sys.argv[1]), Path(sys.argv[2]))
