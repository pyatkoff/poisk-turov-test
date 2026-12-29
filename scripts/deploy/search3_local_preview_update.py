"""Owner-authenticated update of the existing isolated LOCAL or next Search3 preview.

This is deliberately separate from the create-only publisher. It reuses the checked
artifact derivation but requires an exact published predecessor and retains its bytes
for rollback. Both routes are fixed; no production path can be supplied by the command.
"""
from __future__ import annotations
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import subprocess
import sys
import tempfile
import zipfile

from search3_local_preview import derive, render_checks, live_checks, REPO, RELEASE
from search3_local_preview_update_remote import (inventory, json_bytes, need, digest, GALLERY_COMPOSITION,
    GALLERY_DELTA, GALLERY_INVENTORY, GALLERY_BASE, GALLERY_FILES,
    COMPOSITION, MEDIA_COMPOSITION, require_media_mode, catalog_request, catalog_predecessor, composition_record)

PREFIX = '/update-search3-local-preview '
NEXT_PREFIX = '/update-search3-next-preview '
LOCAL_COORDINATION_ISSUE = 5360
NEXT_COORDINATION_ISSUE = 5354

def target_functions(q):
    if q.get('preview_target') == 'next':
        import search3_v17_preview as target
        return target.derive, target.render_checks, target.live_checks
    return derive, render_checks, live_checks


def derive_update(source, output, q, zip_hash, api):
    if 'composition' in q:
        from search3_local_preview_catalog_patch import derive as compose
        return compose(source, output, q, zip_hash, api)
    derive_target, _, _ = target_functions(q)
    return derive_target(source, output, q, zip_hash)


def checked_request(event, env):
    need(env.get('GITHUB_REPOSITORY') == REPO and env.get('GITHUB_REF') == 'refs/heads/main', 'trusted_main_only')
    need(env.get('GITHUB_ACTOR') == env.get('GITHUB_TRIGGERING_ACTOR') == 'pyatkoff'
         and env.get('GITHUB_ACTOR_ID') == '226193297', 'owner_only')
    need(env.get('GITHUB_RUN_ATTEMPT') == '1', 'no_replay')
    need(event.get('repository', {}).get('full_name') == REPO and event['repository'].get('id') == 1345518271, 'repository_identity')
    need(event.get('sender', {}).get('id') == 226193297 and event['sender'].get('login') == 'pyatkoff', 'sender_identity')
    need(env.get('GITHUB_EVENT_NAME') == 'issue_comment' and event.get('action') == 'created', 'new_command_only')
    issue = event.get('issue', {}); c = event.get('comment', {})
    need(c.get('user', {}).get('id') == 226193297 and c.get('author_association') == 'OWNER', 'comment_owner')
    body = c.get('body', '')
    prefix = NEXT_PREFIX if isinstance(body,str) and body.startswith(NEXT_PREFIX) else PREFIX
    need(issue.get('number') == (NEXT_COORDINATION_ISSUE if prefix == NEXT_PREFIX else LOCAL_COORDINATION_ISSUE)
         and 'pull_request' not in issue, 'coordination_only')
    need(isinstance(body, str) and body.startswith(prefix) and '\n' not in body and '\r' not in body, 'command_syntax')
    parts = body[len(prefix):].split(' ')
    composition = parts[-1] if len(parts) == 6 else None
    if composition is not None:
        if composition == GALLERY_COMPOSITION:
            need(prefix == NEXT_PREFIX, 'gallery_next_only')
        else:
            need(prefix == PREFIX and composition in (COMPOSITION, MEDIA_COMPOSITION), 'catalog_composition_local_only')
        parts = parts[:-1]
    need(len(parts) == 5 and all(re.fullmatch('[0-9a-f]{40}', x) for x in (parts[0], parts[1], parts[4]))
         and all(re.fullmatch('[1-9][0-9]{0,14}', x) for x in parts[2:4]), 'exact_pins')
    need(parts[0] != parts[4], 'same_source_no_update')
    q = {**({'preview_target':'next'} if prefix==NEXT_PREFIX else {}), 'source_sha': parts[0], 'release_sha': parts[1], 'build_run': int(parts[2]),
            'artifact_id': int(parts[3]), 'previous_source_sha': parts[4],
            'deploy_run': int(env['GITHUB_RUN_ID']), 'attempt': 1, 'operation': 'update'}
    if composition is not None:
        q['composition'] = composition
        catalog_request(q, complete=False)
    require_media_mode(q)
    return q


def authorized():
    from search3_preview_publish import Github, verify_provenance
    env = os.environ; event = json.loads(Path(env['GITHUB_EVENT_PATH']).read_text())
    q = checked_request(event, env); api = Github(env['GH_TOKEN'])
    fresh = api.get('/issues/comments/' + str(event['comment']['id']))
    need(fresh.get('body') == event['comment']['body'] and fresh.get('user', {}).get('id') == 226193297, 'command_revoked')
    tree, zip_hash = verify_provenance(api, q, env['GITHUB_SHA'])
    return q, api, tree, zip_hash


def prepare():
    from search3_preview_publish import prepare_zip
    q, api, tree, zip_hash = authorized()
    derive_target, render_target, live_target = target_functions(q)
    work = Path(os.environ['RUNNER_TEMP']) / 'search3-local-update-prepare'; work.mkdir(mode=0o700)
    original = work / 'original'
    prepare_zip(api.download(q['artifact_id']), q, tree, zip_hash, original)
    ready, archive = derive_update(original / 'release', work / 'derived', q, zip_hash, api)
    ready['previous_source_sha'] = q['previous_source_sha']; ready['operation'] = 'update'
    render_target(work / 'derived')
    retained = work / 'retained'; retained.mkdir()
    (retained / 'local-preview.tar.gz').write_bytes(archive)
    (retained / 'request.json').write_bytes(json_bytes(ready))
    print(json.dumps({'status': 'prepared_update_not_published', 'previous_source_sha': q['previous_source_sha'],
                      'source_sha': q['source_sha'], 'archive_sha256': ready['archive_sha256']}))



def canonical_live_checks():
    from search3_preview_publish import http
    route = '/_preview/search3-local-candidate/'
    new_status, new_html = http(route + 'poisk-turov/')
    old_status, old_html = http(route + 'poisk-turov-old/')
    need(new_status == 200 and old_status == 200, 'live_search_routes')
    need('search3-canonical-profiles-v1.js' in new_html, 'canonical_module_missing_new_route')
    need('search3-canonical-profiles-v1.js' not in old_html, 'canonical_module_leaked_old_route')
    status, text = http(route + 'data/hotel-details-read-v1.php?catalog=anytour&legacyHotelIds%5B%5D=102')
    data = json.loads(text)
    need(status == 200 and data.get('ok') is True and data.get('source') == 'anytour-canonical-catalog'
         and data.get('catalog') == 'anytour', 'canonical_live_read_failed')
    links = data.get('links') if isinstance(data.get('links'), list) else []
    items = data.get('items') if isinstance(data.get('items'), list) else []
    need(any(x.get('legacyHotelId') == 102 and x.get('anytourHotelId') == 1 for x in links if isinstance(x, dict)), 'canonical_bridge_102_1_missing')
    profile = next((x for x in items if isinstance(x, dict) and x.get('id') == 1), None)
    need(profile and isinstance(profile.get('name'), str) and profile['name'].strip()
         and isinstance(profile.get('description'), str) and profile['description'].strip()
         and isinstance(profile.get('images'), list) and len(profile['images']) > 0, 'canonical_profile_1_incomplete')
    return {'canonical_HTTP': 200, 'canonical_legacy_102_anytour': 1,
            'canonical_profile_name': profile['name'], 'canonical_images': len(profile['images']),
            'legacy_route_catalog_module': False, 'new_route_catalog_module': True}

def media_readback():
    """Read only the three known LOCAL catalog links, without supplier calls."""
    from search3_preview_publish import http
    route = '/_preview/search3-local-candidate/data/hotel-details-read-v1.php?catalog=anytour'
    pairs = {151010: 7300, 151784: 15847, 162300: 4286}
    status, text = http(route + ''.join('&legacyHotelIds%5B%5D=' + str(x) for x in pairs))
    need(status == 200, 'media_read_failed')
    data = json.loads(text)
    need(data.get('ok') is True and data.get('source') == 'anytour-canonical-catalog'
         and data.get('catalog') == 'anytour' and data.get('requestedLegacyIds') == list(pairs)
         and data.get('missingLegacyIds') == [] and data.get('links') == [
             {'legacyHotelId': old, 'anytourHotelId': new} for old, new in pairs.items()],
         'media_links_changed')
    items = data.get('items')
    need(isinstance(items, list) and len(items) == 3 and {item['id'] for item in items} == set(pairs.values()),
         'media_profiles_changed')
    return data


def expected_media_readback():
    # Refuse stale assumptions before activation. Only the regional fallback may disappear.
    expected = media_readback()
    region = 'https://static.tourvisor.ru/hotel_pics/reg-400/6.jpg'
    for item in expected['items']:
        queen = item['id'] == 4286
        need(item['primaryImage'] == (region if queen else None) and item['images'] == ([region] if queen else []),
             'media_preimage_changed')
        if queen:
            item.update(primaryImage=None, images=[])
    return expected


# The three group reads are pinned to public responses after #5758. The only
# admissible change is the removal of captions outside the effective gallery.
CANONICAL_GROUP = '032b9e291e96738b2394b2a38e550293399aeeac2a498e5f9c54c78d5dc312ba'
GALLERY_GROUPS = (
    ('tourvisorHotelIds', (151010, 151784, 162300, 102),
     'e8fbc129f5a03f7aa540eeb63c7b6292091cd679d78fc36e6a43af4e81ba0ec9'),
    ('oldLocalHotelIds', (7300, 15847, 4286, 1),
     'a33ee02e92ab2aedcb5d55135d56340c99db0049363bbb3a362f875fbb796c73'),
)
GALLERY_RECEIPT = '384a5d88b67ffcf62534c52a31b7a190f6f55cdb8bfed1f863d6a874ae023e24'


def gallery_readback(*, installed):
    from search3_preview_publish import http
    hashes = []
    need(digest(json_bytes(media_readback())[:-1]) == CANONICAL_GROUP, 'gallery_canonical_changed')
    route = '/_preview/search3-next-candidate/data/local-tv-catalog-read-v1.php?'
    for key, ids, before in GALLERY_GROUPS:
        status, body = http(route + '&'.join(key + '%5B%5D=' + str(i) for i in ids))
        need(status == 200, 'gallery_read_failed')
        data = json.loads(body)
        if not installed:
            need(digest(json_bytes(data)[:-1]) == before, 'gallery_public_preimage')
        item = data['items'][0]
        photos = item['images']
        need(item['id'] == 151010 and len(set(photos)) == len(photos) == 5
             and item['primaryImage'] == photos[0], 'gallery_identity')
        if not installed:
            # Only the preflight projects a change. Check the actual postimage unfiltered.
            item['photoDetails'] = [d for d in item['photoDetails'] if d['url'] in photos]
        need(digest(json_bytes(item)[:-1]) == GALLERY_RECEIPT, 'gallery_receipt_mismatch')
        hashes.append(digest(json_bytes(data)))
    return hashes


def check_gallery_result(q, result, *, rollback=False):
    if rollback:
        expected = dict(status='rolled_back_to_predecessor', source_sha=q['previous_source_sha'],
                        reader_sha256=GALLERY_DELTA['before_sha256'],
                        inventory_sha256=GALLERY_BASE['inventory_sha256'])
    else:
        expected = dict(status='published', source_sha=q['source_sha'], previous_source_sha=q['previous_source_sha'],
                        route='/_preview/search3-next-candidate/', rollback_retained=True,
                        production_unchanged=True, existing_preview_unchanged=True,
                        reader_sha256=GALLERY_DELTA['after_sha256'], inventory_sha256=GALLERY_INVENTORY)
    need(json_bytes(result) == json_bytes(expected), 'gallery_terminal_receipt')


def publish():
    from search3_preview_publish import prepare_zip, command, http
    q, api, tree, zip_hash = authorized()
    derive_target, render_target, live_target = target_functions(q)
    work = Path(os.environ['RUNNER_TEMP']) / 'search3-local-update-publish'; work.mkdir(mode=0o700)
    original = work / 'original'
    prepare_zip(api.download(q['artifact_id']), q, tree, zip_hash, original)
    expected_q, archive = derive_update(original / 'release', work / 'expected', q, zip_hash, api)
    expected_q['previous_source_sha'] = q['previous_source_sha']; expected_q['operation'] = 'update'

    artifact_id = os.environ['READY_ARTIFACT_ID']
    need(re.fullmatch('[1-9][0-9]{0,14}', artifact_id), 'ready_artifact_id')
    meta = api.get('/actions/artifacts/' + artifact_id)
    need(not meta.get('expired') and meta.get('workflow_run', {}).get('id') == q['deploy_run']
         and meta['workflow_run'].get('head_sha') == os.environ['GITHUB_SHA']
         and meta.get('name') == 'search3-local-update-ready-' + str(q['deploy_run']), 'ready_artifact_identity')
    packed = api.download(int(artifact_id))
    need('sha256:' + __import__('hashlib').sha256(packed).hexdigest() == meta.get('digest'), 'ready_ZIP_hash')
    with zipfile.ZipFile(__import__('io').BytesIO(packed)) as z:
        need(len(z.infolist()) == 2 and set(z.namelist()) == {'local-preview.tar.gz', 'request.json'}, 'ready_ZIP_inventory')
        need(sum(x.file_size for x in z.infolist()) <= 64 * 1024 * 1024, 'ready_ZIP_limit')
        need(z.read('local-preview.tar.gz') == archive and json.loads(z.read('request.json')) == expected_q, 'derived_artifact_drift')

    q = expected_q; (work / 'local-preview.tar.gz').write_bytes(archive)
    files = inventory(work / 'expected/payload')
    route = '/_preview/search3-next-candidate/' if q.get('preview_target')=='next' else '/_preview/search3-local-candidate/'
    namespace = 'search3-next' if q.get('preview_target')=='next' else 'search3-local'
    evidence = {'route': route, 'source_sha': q['source_sha'],
                'previous_source_sha': q['previous_source_sha'], 'release_sha': q['release_sha'],
                'source_artifact': q['artifact_id'], 'derived_artifact': int(artifact_id),
                'status': 'checked_update_not_published'}
    if 'composition' in q:
        record = composition_record(q['composition'])
        changes = record['delta'] if q['composition'] == MEDIA_COMPOSITION else [record['delta']]
        evidence.update(composition=record,
                        changed_payload_files=[change['path'] for change in changes],
                        staged_payload_files=q['file_count'])
    host = os.environ['PREVIEW_HOST']; user = os.environ['PREVIEW_USER']
    need(re.fullmatch('[A-Za-z0-9][A-Za-z0-9.-]*', host) and re.fullmatch('[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}', user), 'SSH_identity')
    key = work / 'key'; known = work / 'known_hosts'
    raw = os.environ['PREVIEW_KEY'].replace('\r', '')
    if 'PRIVATE KEY' not in raw:
        import base64
        raw = base64.b64decode(raw, validate=True).decode()
    key.write_text(raw.rstrip() + '\n'); key.chmod(0o600)
    attempted = False
    try:
        command(['ssh-keygen', '-y', '-f', str(key)])
        known.write_bytes(command(['ssh-keyscan', '-T', '15', '-t', 'ed25519', host])); known.chmod(0o600)
        fingerprints = command(['ssh-keygen', '-lf', str(known), '-E', 'sha256']).decode().splitlines()
        need(len({x.split()[1] for x in fingerprints}) == 1, 'SSH_fingerprint_count')
        opts = ['-i', str(key), '-o', 'StrictHostKeyChecking=yes', '-o', 'UserKnownHostsFile=' + str(known),
                '-o', 'GlobalKnownHostsFile=/dev/null', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15']
        source = Path(__file__).with_name('search3_local_preview_update_remote.py').read_bytes()
        def remote(action, request):
            if q.get('preview_target')=='next': request={**request,'preview_target':'next'}
            shell = 'python3 - ' + shlex.quote(action) + ' ' + shlex.quote(json.dumps(request, separators=(',', ':')))
            return json.loads(command(['ssh', *opts, user + '@' + host, shell], source, 180))
        binding = {'name': f"{namespace}-update-bind-{q['deploy_run']}-{secrets.token_hex(12)}.txt", 'nonce': secrets.token_hex(32)}
        remote('bind', binding)
        try:
            status, text = http('/_preview/' + binding['name'])
            need(status == 200 and text == binding['nonce'], 'SSH_HTTPS_binding')
        finally:
            remote('unbind', binding)
        before = remote('snapshot', {}); q['before'] = before
        owner = before.get('owner') if isinstance(before, dict) else None
        need(isinstance(owner, dict) and owner.get('status') == 'published'
             and owner.get('source') == q['previous_source_sha'] and owner.get('digest') == before.get('target'),
             'published_predecessor_mismatch')
        catalog_predecessor(q, before)
        if q.get('composition') == GALLERY_COMPOSITION:
            expected_gallery = gallery_readback(installed=False)
        if q.get('composition') == MEDIA_COMPOSITION:
            expected_media = expected_media_readback()
        need(api.get('/git/ref/heads/' + RELEASE)['object']['sha'] == q['release_sha'], 'release_changed_before_activation')
        need(api.get('/git/ref/heads/main')['object']['sha'] == os.environ['GITHUB_SHA'], 'main_changed_before_activation')
        q['archive'] = remote('upload', {})['archive']
        need(re.fullmatch(r'/tmp/'+namespace+r'-update\.[A-Za-z0-9_-]+\.tar\.gz', q['archive']), 'remote_upload_path')
        command(['scp', *opts, str(work / 'local-preview.tar.gz'), user + '@' + host + ':' + q['archive']])
        attempted = True; evidence['activation'] = remote('activate-update', q)
        if q.get('composition') == GALLERY_COMPOSITION:
            need(json_bytes(evidence['activation']) == json_bytes(dict(
                status='activated', files=GALLERY_FILES, predecessor_retained=True)), 'gallery_activation')
        evidence.update(live_target(files))
        if q.get('composition') == GALLERY_COMPOSITION:
            need(gallery_readback(installed=True) == expected_gallery, 'gallery_controls_changed')
            evidence.update(gallery_profile_sha256=GALLERY_RECEIPT, gallery_canonical_group_sha256=CANONICAL_GROUP,
                            gallery_keys_checked=2, gallery_controls_checked=3, gallery_size=5)
        if q.get('preview_target')!='next': evidence.update(canonical_live_checks())
        if q.get('composition') == MEDIA_COMPOSITION:
            need(media_readback() == expected_media, 'media_readback_mismatch')
            evidence.update(canonical_links_unchanged=3, regional_fallbacks_removed=1)
        evidence['completion'] = remote('complete-update', q)
        if q.get('composition') == GALLERY_COMPOSITION:
            check_gallery_result(q, evidence['completion'])
        evidence.update(status='published_update', production_unchanged=True, existing_preview_unchanged=True,
                        predecessor_retained=True)
    except Exception as exc:
        evidence.update(status='failed_update_not_accepted', reason=str(exc))
        if attempted:
            try:
                evidence['rollback'] = remote('rollback-update', q)
                if q.get('composition') == GALLERY_COMPOSITION:
                    check_gallery_result(q, evidence['rollback'], rollback=True)
            except Exception as rollback_error:
                evidence['rollback'] = {'status': 'unknown_stop_no_replay', 'reason': str(rollback_error)}
        raise
    finally:
        key.unlink(missing_ok=True); known.unlink(missing_ok=True)
        (work / 'evidence.json').write_bytes(json_bytes(evidence))
    print(json.dumps(evidence, indent=2))


if __name__ == '__main__':
    need(len(sys.argv) == 2 and sys.argv[1] in ('prepare', 'publish'), 'usage')
    {'prepare': prepare, 'publish': publish}[sys.argv[1]]()
