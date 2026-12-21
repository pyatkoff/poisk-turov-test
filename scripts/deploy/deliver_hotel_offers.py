"""One reviewed release over the existing SSH transport. Never run schema bootstrap."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile


NAMES = ('hotel-offers-ids-v1.json', 'hotel-offers-core-v1.php', 'hotel-offers-v1.php')
CORE = NAMES[1]
BASE_SHA = '24f0caeab38d86c981498cfa6120705429e8512c'
PREVIOUS_CORE = '923dd6fd5be0c56250d1998d9539b2e077cdafbb2a7f604389435fa5dcb685a8'
REVIEWED_CORE = '79b06bd6d2249f36e6219f0ff342ed3f4a27c3da3a7e570346a92d908ff4bddf'
PREVIOUS_FILES = {
    NAMES[0]:'5b84ee86e689d780af568b99b3ae4caa88af9f5346b37498c68d351b2adabae4',
    CORE:PREVIOUS_CORE,
    NAMES[2]:'796515eaa05158cd2aea08152e0963335eef29c93be29d928e6eb8a9a8f62ced',
}
CORE_TARGETS = {'hotel-offers-core-update':REVIEWED_CORE, 'hotel-offers-core-rollback':PREVIOUS_CORE}
PLANNERS = ('top500-monthly-plan-v1.php','published-hotels-monitor-v1.php')
PIN = 'SHA256:/5mPWmGBQ6UPnNQDEHLOCy7dCpxdz+FxQ4zVOjqE0F0'
URL = 'https://anytoour.ru/data/hotel-offers-v1.php?ids=1589,143,228'


class Stop(Exception):
    pass


def need(ok, reason):
    if not ok:
        raise Stop(reason)


def run(args, timeout=30, stdin=None):
    process = subprocess.run(args, input=stdin, capture_output=True, timeout=timeout)
    need(process.returncode == 0, 'transport_or_tool_failed')
    return process.stdout


def require_event(env, mode):
    need(env['GITHUB_REPOSITORY']=='pyatkoff/poisk-turov-test'
         and env['GITHUB_REF']=='refs/heads/main'
         and env['GITHUB_ACTOR']=='pyatkoff' and env['GITHUB_ACTOR_ID']=='226193297'
         and env['GITHUB_RUN_ATTEMPT']=='1' and re.fullmatch('[a-f0-9]{40}',env['GITHUB_SHA'])
         and ((env['GITHUB_EVENT_NAME']=='push' and mode=='hotel-offers-install')
              or (env['GITHUB_EVENT_NAME']=='workflow_dispatch'
                  and mode in ('hotel-offers-disable','hotel-offers-install','hotel-offers-monitor','hotel-offers-hold',
                               *CORE_TARGETS))), 'wrong_source')
    if mode in CORE_TARGETS:
        need(env.get('CORE_SHA256')==CORE_TARGETS[mode] and env.get('GITHUB_TRIGGERING_ACTOR')=='pyatkoff',
             'unreviewed_core_target')
    elif env.get('CORE_SHA256'):
        need(env['GITHUB_EVENT_NAME']=='workflow_dispatch' and env.get('GITHUB_TRIGGERING_ACTOR')=='pyatkoff'
             and mode in ('hotel-offers-install','hotel-offers-disable') and env['CORE_SHA256']==PREVIOUS_CORE,
             'unreviewed_previous_release')


def require_idle_delivery(env):
    # Other workflows share db-v1.php. Never interrupt their work.
    shared = {
        'bootstrap-anytour-data.yml', 'deploy-anytoour.yml', 'collect-anytour-tours.yml',
        'check-anytour-price-coverage.yml', 'sync-top500-priority-hotels.yml',
        'collect-hotel-details.yml', 'build-anytour-hot.yml', 'rollup-anytour-prices.yml',
        'sync-anytour-catalog.yml',
    }
    for status in ('queued','pending','in_progress'):
        path = 'repos/'+env['GITHUB_REPOSITORY']+'/actions/runs?status='+status+'&per_page=100'
        page = json.loads(run(['gh','api',path]))
        need(page['total_count']==len(page['workflow_runs']), 'incomplete_active_runs')
        for job in page['workflow_runs']:
            if str(job['id'])!=env['GITHUB_RUN_ID'] and job['event']!='pull_request':
                need(job['path'].split('@')[0].split('/')[-1] not in shared, 'parallel_data_delivery')


def known_host(rows, host):
    for line in rows.decode().splitlines():
        fields = line.split()
        if len(fields)!=3 or fields[0]!=host or fields[1] not in ('ssh-ed25519','ssh-rsa','ecdsa-sha2-nistp256'):
            continue
        key = base64.b64decode(fields[2], validate=True)
        if 'SHA256:'+base64.b64encode(hashlib.sha256(key).digest()).decode().rstrip('=')==PIN:
            return line+'\n'
    raise Stop('host_pin_mismatch')


def prepare(mode, sha, previous=False):
    # Read the tested commit directly. No working tree substitutions.
    def blob(path):
        return run(['git','show',sha+':'+path])
    files = {}
    monitor = mode in ('monitor','hold')
    core_mode = 'hotel-offers-'+mode in CORE_TARGETS
    need(not previous or mode in ('install','disable'), 'previous_scope')
    for name in ((CORE,) if core_mode else PLANNERS if monitor else NAMES):
        body = blob('v2/data/'+name)
        if name==CORE and (core_mode or previous):
            need(hashlib.sha256(body).hexdigest()==REVIEWED_CORE, 'core_source_drift')
            if previous and mode=='disable':
                # Emergency disable requires exact installed hashes, not access to the old source.
                files[name]=[PREVIOUS_CORE,'']
                continue
            if mode=='core-rollback' or previous:
                # The shallow checkout may not include the reviewed predecessor.
                body = run(['gh','api','repos/pyatkoff/poisk-turov-test/contents/v2/data/'+CORE+'?ref='+BASE_SHA,
                            '-H','Accept: application/vnd.github.raw+json'])
                need(hashlib.sha256(body).hexdigest()==PREVIOUS_CORE, 'core_base_drift')
        need(0<len(body)<=512*1024,'size')
        files[name] = [hashlib.sha256(body).hexdigest(),
                       base64.b64encode(body).decode() if core_mode or mode in ('install','monitor') else '']
    if previous:
        need({name:row[0] for name,row in files.items()}==PREVIOUS_FILES, 'previous_release_drift')
    release = hashlib.sha256(' '.join(digest for digest,_ in files.values()).encode()).hexdigest()
    code = blob('scripts/deploy/install_hotel_monitor.php' if monitor else 'scripts/deploy/install_hotel_offers.php')
    receiver = 'monitor_install' if monitor else 'offers_install'
    if core_mode:
        extra = blob('scripts/deploy/switch_hotel_offers.php')
        need(extra.startswith(b'<?php\n') and PREVIOUS_CORE.encode() in extra and REVIEWED_CORE.encode() in extra,
             'core_receiver_drift')
        code += b'\n'+extra[6:]
        receiver = 'offers_switch'
        release = files[CORE][0]
    restore = ',true' if previous and mode=='install' else ''
    args = json.dumps(files, separators=(',',':'))
    payload = code + f"""
ini_set('display_errors','0');
ini_set('log_errors','0');
try {{
    {receiver}('{mode}',json_decode('{args}',true,8,JSON_THROW_ON_ERROR){restore});
}} catch (Throwable $e) {{
    $reason=$e->getMessage();
    echo preg_match('/^stop_[a-z_]+$/D',$reason) ? $reason : 'stop_preflight_or_install';
    exit(1);
}}
""".encode()
    return release,payload


def probe(body):
    doc=json.loads(body)
    ids=[1589,143,228]
    need(doc['catalogueVersion']=='hotel-1330-v1'
         and re.fullmatch('[0-9a-f]{64}',doc['revision'])
         and doc['scope']['tourvisorHotelIds']==ids and doc['automaticDispatch'] is False
         and doc['supplierRequests']==doc['writes']==0 and isinstance(doc['items'],list)
         and [item['tourvisorHotelId'] for item in doc['items']]==ids, 'public_readback')
    for item in doc['items']:
        offers=item['offers']
        need(isinstance(offers,list) and ((item['state']=='observed' and 1<=len(offers)<=3)
             or (item['state']=='no_fresh_observation' and not offers)), 'public_item')


def main():
    env=os.environ
    mode=env['OFFERS_MODE']
    require_event(env,mode)
    host,user=env['HOST_VALUE'],env['USER_VALUE']
    need(re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.:-]*',host)
         and re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_-]*',user), 'target')
    sha=env['GITHUB_SHA']
    previous = mode not in CORE_TARGETS and env.get('CORE_SHA256')==PREVIOUS_CORE
    release,payload=prepare(mode.removeprefix('hotel-offers-'),sha,previous)
    known=known_host(run(['ssh-keyscan','-T','10','-t','ed25519,ecdsa,rsa',host],timeout=40),host)
    with tempfile.TemporaryDirectory(dir=env['RUNNER_TEMP']) as directory:
        pin=Path(directory)/'known_hosts'
        pin.write_text(known)
        args=['ssh','-F','/dev/null','-T','-i',env['RUNNER_TEMP']+'/anytoour_key',
              '-o','StrictHostKeyChecking=yes','-o','GlobalKnownHostsFile=/dev/null',
              '-o','UserKnownHostsFile='+str(pin),'-o','IdentitiesOnly=yes','-o','BatchMode=yes',
              '-o','ConnectTimeout=15','-o','ServerAliveInterval=20','-o','ServerAliveCountMax=5',
              user+'@'+host,'/usr/bin/php -d display_errors=0 -d log_errors=0']
        if mode in ('hotel-offers-install','hotel-offers-monitor',*CORE_TARGETS):
            require_idle_delivery(env)
        need(run(['gh','api','repos/'+env['GITHUB_REPOSITORY']+'/git/ref/heads/main',
                  '--jq','.object.sha']).decode().strip()==sha,'stale_main')
        result=subprocess.run(args,input=payload,capture_output=True,timeout=970)
        if mode=='hotel-offers-monitor' and b'\n' in result.stdout:
            plan, result.stdout = result.stdout.split(b'\n',1)
            need(re.fullmatch(rb'HOTEL_MONITOR_PLAN input=1330 appended=\d+ covered=\d+ inactive=\d+ windows=\d+',plan),'plan_receipt')
            print(plan.decode(),flush=True)
        if re.fullmatch(rb'stop_[a-z_]+',result.stdout):
            raise Stop(result.stdout.decode())
        need(result.returncode==0,'unknown_receipt_verify_before_retry')
        lines=result.stdout.decode().splitlines()
    if mode in CORE_TARGETS:
        previous = PREVIOUS_CORE if mode=='hotel-offers-core-update' else REVIEWED_CORE
        action = mode.removeprefix('hotel-offers-')
        need(lines==[f'HOTEL_OFFERS_CORE_OK {action} {previous} {release}'], 'core_receipt_verify_before_retry')
    elif mode=='hotel-offers-monitor':
        need(lines==['HOTEL_MONITOR_ACTIVE '+release],'monitor_receipt')
    elif mode=='hotel-offers-hold':
        need(lines==['HOTEL_MONITOR_HELD '+release],'hold_receipt')
    elif mode=='hotel-offers-disable':
        need(lines==['HOTEL_OFFERS_DISABLED '+release], 'disabled_receipt')
    else:
        need(len(lines)==2 and re.fullmatch(r'HOTEL_OFFERS_READY total=1330 priced=\d+ empty=\d+',lines[0])
             and lines[1]=='HOTEL_OFFERS_INSTALLED '+release, 'installed_receipt')
    print(*lines,'source='+sha,sep='\n',flush=True)
    if mode=='hotel-offers-install' or mode in CORE_TARGETS:
        probe(run(['curl','-q','--fail','--silent','--max-time','35','--max-filesize','1048576',
                   '--proto','=https',URL],timeout=40))
        print('HOTEL_OFFERS_HTTPS_OK hotels=3 writes=0 supplierRequests=0')


if __name__=='__main__':
    try:
        main()
    except Stop as exc:
        sys.exit('HOTEL_OFFERS_STOP '+str(exc))
    except Exception:
        sys.exit('HOTEL_OFFERS_STOP unexpected_failure_verify_before_retry')
