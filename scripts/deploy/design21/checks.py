"""Read back the immutable Design 2.1 search bundle. No requests to suppliers."""
import re
import subprocess

from search3_v17_preview_remote import digest, inventory, need
from .build import HEADERS, NEXT_APP, NOTICE, PAGE, SCRIPTS, STORAGE_KEYS


def page(html, files, base):
    need(base + 'poisk-turov/' == PAGE, 'design21_route')
    for marker in ('<meta name="robots" content="noindex, nofollow, noarchive">',
                   'id="search-form"', 'id="results"', 'id="modal-body"', NOTICE):
        need(marker in html, 'design21_html:' + marker)
    scripts = re.findall(r'<script src="\.\./([^?"]+)\?v=[0-9a-f]{12}" defer></script>', html)
    need(scripts == list(SCRIPTS) + ['visual-search/' + s + '.js' for s in ('ui', 'facts', 'flights')]
         and len(scripts) == html.count('<script'), 'design21_script_order')
    for path, version in re.findall(r'(?:src|href)="\.\./([^?"]+)\?v=([^"]+)"', html):
        need(path in files and version == files[path][:12], 'design21_asset:' + path)
    need(not any(s in html for s in ('fixture-data', 'analytics-v', 'messenger-flow', 'lead-adapter',
                                    'data-search3-messenger', 'src="http', 'src="//')), 'design21_isolation')


def offline(root, base, *, php=True):
    files = inventory(root)
    app = (root / 'visual-search/app.js').read_text()
    for key in STORAGE_KEYS:
        need(app.count("'design21." + key + "'") == 2 and "'" + key + "'" not in app, 'design21_storage')
        app = app.replace("'design21." + key + "'", "'" + key + "'")
    need(digest(app.encode()) == NEXT_APP, 'design21_next')
    need(files.get('preview-lead-disabled.php') ==
         '15d1c61b6fde806caa52820748050b8bd55c82345499390d5f2a8e04577c2f5d', 'design21_sink')
    config = (root / 'prototype-search/config.js').read_text()
    for flag in ("api:'/api-v2.php'", "anexApi:'/_preview/search3-anex-candidate/api-anex-search3-preview.php'",
                 "leadApi:'" + base + "preview-lead-disabled.php'", "search3TVSessionEnabled:true",
                 "metrikaCounter:0", "search3MessengerEnabled:false", "profile:'live'"):
        need(flag in config, 'design21_config:' + flag)
    need('messengerHandoff' not in (root / 'prototype-search/data.js').read_text(), 'design21_messenger')
    need('async function submitLead(){return false}' in
         (root / 'visual-search/lead-runtime-v1.js').read_text(), 'design21_lead')
    path = root / 'poisk-turov/index.php'
    source = path.read_text()
    need(source.startswith(HEADERS) and '<?' not in source[len(HEADERS):], 'design21_php')
    html = source[len(HEADERS):]
    if php:
        rendered = subprocess.check_output(['php', '-n', str(path)], timeout=15).decode()
        need(html == rendered, 'design21_render')
    page(html, files, base)
    for name in files:
        if name.endswith('.js'):
            subprocess.run(['node', '--check', str(root / name)], check=True, timeout=15)


def online(http, files, base):
    # The package hash includes the PHP header block and every byte of the HTML.
    status, html = http(base + 'poisk-turov/')
    need(status == 200 and digest((HEADERS + html).encode()) == files['poisk-turov/index.php'],
         'design21_https_html')
    page(html, files, base)
    status, result = http(base + 'preview-lead-disabled.php')
    need(status == 403 and 'PREVIEW_LEAD_DISABLED' in result, 'design21_sink_not_closed')
    checked = 0
    for name, checksum in files.items():
        if name.endswith('.php'):
            continue
        status, body = http(base + name + '?v=' + checksum[:12], binary=True)
        need(status == 200 and digest(body) == checksum, 'design21_https:' + name)
        checked += 1
    need(http('/')[0] == 200 and http('/poisk-turov/')[0] == 200, 'production_pages_unhealthy')
    return {'production_routes_200': 2, 'verified_static_files': checked, 'lead_disabled': True, 'search_page': PAGE}
