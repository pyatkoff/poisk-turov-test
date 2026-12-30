#!/usr/bin/env python3
"""One incident, one approved 31-day plan. Historical aggregates only.

The legacy pending file remains in place until the verified new journal is durable.
Each apply uses the installed, pinned two-table atomic PHP implementation. A
fenced intent is written before that call and independently read back on resume.
No command in this module invokes a provider, collector, READY or publisher.
"""
from __future__ import annotations

import argparse
import datetime as dt
import fcntl
import hashlib
import importlib.util
import json
import os
import pathlib
import pwd
import re
import signal
import stat
import subprocess
import tempfile
from contextlib import ExitStack

UTC = dt.timezone.utc
RELEASE = '83f83d59bf8a1a4db69b3f3bde92c1e79b23f380'
PENDING_SHA = '9d8c89a78e3dd8fde9b79538719ce258f9176ed7b712b7e8bd6997213d332046'
JOURNAL_SHA = '428c42c04b05fec712b79fa3deba5420fdded3277ac26dbb6cc842560a047de6'
DB_SHA = 'c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13'
PLAN_SHA = 'd459b904288b63350c3f76abae226923b88cd205a8cc5c05457a2a3c4b5a337c'
PINS = {'rolling-publication.py': 'd7c7a23d805110112569d4b2d5265f50f9a82678',
        'rolling-digest.php': '41c3b9868fce6f036b24be5170ec9e3173388dc5',
        'apply-rolling-result.php': 'e87141693521713e60c9a61d75d3ba83222e3058',
        'return-vps-host-key.pub': 'c69fdb118087b80ed4baf968a4bb7d9a49ec5cee'}
WINDOW = '2026-12-30'
STATE_NAME = 'price-history-reconciliation-20261230.json'
OLD_JOURNAL_NAME = 'publication.reconciled-20261211-20261230.original.json'
MARKER_ARCHIVE = 'publication-pending.reconciled-20261211-20261230'

class Stop(RuntimeError):
    pass

def need(ok, label):
    if not ok: raise Stop(label)

def now(): return dt.datetime.now(UTC)
def parse_time(s): return dt.datetime.fromisoformat(s.replace('Z', '+00:00'))
def digest(b): return hashlib.sha256(b).hexdigest()
def blob(b): return hashlib.sha1(f'blob {len(b)}\0'.encode() + b).hexdigest()
def encoded(value): return json.dumps(value, sort_keys=True, separators=(',', ':')).encode()

def read_file(path, limit=1_048_576, private=False):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as f:
        m = os.fstat(f.fileno())
        need(stat.S_ISREG(m.st_mode) and m.st_uid == os.getuid(), 'file_guard')
        need(not private or stat.S_IMODE(m.st_mode) == 0o600, 'private_mode')
        value = f.read(limit + 1)
    need(len(value) <= limit, 'file_size')
    return value

def fsync_dir(directory):
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try: os.fsync(fd)
    finally: os.close(fd)

def safe_save(path, value):
    if os.path.lexists(path): read_file(path, private=True)
    fd, name = tempfile.mkstemp(prefix='.price-reconcile-', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as f:
            os.fchmod(f.fileno(), 0o600); f.write(value); f.flush(); os.fsync(f.fileno())
        os.replace(name, path); fsync_dir(path.parent)
    finally:
        if os.path.exists(name): os.unlink(name)

def archive_exact(path, value):
    if os.path.lexists(path):
        need(read_file(path, private=True) == value, 'archive_collision')
        return
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'wb') as f:
        f.write(value); f.flush(); os.fsync(f.fileno())
    fsync_dir(path.parent)

def stats(value):
    need(isinstance(value, dict) and set(value) == {'groups','observations','sha256'}, 'stats_shape')
    need(type(value['groups']) is int and type(value['observations']) is int and 0 <= value['groups'] <= value['observations'], 'stats_count')
    need(isinstance(value['sha256'], str) and re.fullmatch('[a-f0-9]{64}', value['sha256']), 'stats_sha')
    return value

def identity(value):
    need(isinstance(value, dict) and set(value) == {'exact','coarse'}, 'identity_shape')
    return {k: stats(value[k]) for k in ('exact','coarse')}

def validate_plan(plan):
    need(plan['version'] == 1 and plan['release'] == RELEASE and plan['pending_sha256'] == PENDING_SHA and plan['journal_sha256'] == JOURNAL_SHA and plan['window'] == WINDOW, 'plan_scope')
    days = plan['days']; dates = [(dt.date.fromisoformat(WINDOW)-dt.timedelta(days=i)).isoformat() for i in range(30,-1,-1)]
    need([d['date'] for d in days] == dates and len(days) == 31, 'plan_dates')
    for d in days:
        identity(d['before']); identity(d['candidate'])
        need(d['action'] in ('adopt','insert','repair'), 'plan_action')
        need((d['before']==d['candidate']) == (d['action']=='adopt'), 'plan_match')
        if d['action']=='insert': need(all(v['groups']==0 for v in d['before'].values()), 'plan_insert')
        if d['action']!='adopt': need(type(d['source']['observations']) is int and d['source']['observations']>0, 'plan_raw')
    need(sum(d['action']=='adopt' for d in days)==11 and sum(d['action']=='insert' for d in days)==18 and sum(d['action']=='repair' for d in days)==2, 'plan_counts')
    return days

def decision(before, target, actual, attempts, action):
    if actual == target: return 'ack'
    if actual != before or action == 'adopt': return 'hold'
    if attempts >= 2: return 'hold'
    return 'apply'

def initial_state(): return {'version':1,'plan_sha256':PLAN_SHA,'receipts':{},'intent':None,'final':None,'complete':False}

def validate_state(state, days):
    need(state['version']==1 and state['plan_sha256']==PLAN_SHA and set(state)==set(initial_state()), 'state_scope')
    by_day={d['date']:d for d in days}
    need(isinstance(state['receipts'],dict) and set(state['receipts']) <= set(by_day), 'receipt_scope')
    for day, r in state['receipts'].items():
        identity(r['target'])
        need(day==WINDOW or r['target']==by_day[day]['candidate'], 'receipt_target')
        m=r.get('manifest',{});need(m.get('date')==day and m.get('source')==r.get('source'),'receipt_source')
        need(identity({k:{f:v[f] for f in ('groups','observations','sha256')} for k,v in [('exact',m),('coarse',m['coarse'])]})==r['target'],'receipt_manifest')
        if day==WINDOW: need(int(m['source']['upper_id'])>=int(by_day[day]['source']['upper_id']) and m['source']['observations']>=by_day[day]['source']['observations'],'receipt_today_regressed')
        else: need(m['source']['upper_id']==by_day[day]['source']['upper_id'],'receipt_sealed_upper')
    if state['intent'] is not None:
        i=state['intent']; d=by_day.get(i['date']); need(d is not None and d['action']!='adopt' and i['date'] not in state['receipts'], 'intent_scope')
        need(i['before']==d['before'] and type(i['attempts']) is int and 0<=i['attempts']<=2, 'intent_before')
        identity(i['target']); need(i['date']==WINDOW or i['target']==d['candidate'], 'intent_target')
    if state['final'] is not None: need(len(state['receipts'])==31 and state['intent'] is None and state['final']=={'journal_sha256':digest(final_journal(state,days))}, 'final_scope')
    need(type(state['complete']) is bool and (not state['complete'] or state['final'] is not None),'complete_state')
    return state

def target_manifest(price, d, manifest, fresh=True):
    need(manifest['date']==d['date'], 'manifest_day')
    target=identity(price.snapshot_identity(manifest))
    source=manifest['source']; upper=source['upper_id']; count=source['observations']
    need(isinstance(upper,str) and re.fullmatch(r'(?:0|[1-9][0-9]{0,17})',upper) and type(count) is int and count>=0, 'watermark')
    if d['date']!=WINDOW:
        need(target==d['candidate'] and upper==d['source']['upper_id'], 'sealed_source_changed')
        if d['action']!='adopt': need(count==d['source']['observations'], 'sealed_raw_changed')
    else:
        if fresh: price.fresh_today(manifest,now())
        need(int(upper)>=int(d['source']['upper_id']) and count>=d['source']['observations'] and all(v['groups']>0 for v in target.values()), 'today_source_regressed')
    return target

def final_journal(state, days):
    need(set(state['receipts'])=={d['date'] for d in days} and state['intent'] is None, 'incomplete')
    return encoded({'version':1,'dates':{d['date']:state['receipts'][d['date']]['target'] for d in days}})

def window_deadline(deadline):
    midnight=dt.datetime.combine(dt.date.fromisoformat(WINDOW)+dt.timedelta(days=1),dt.time(),tzinfo=UTC)
    return min(deadline,midnight-dt.timedelta(seconds=30))

def stop_if_late(deadline, sec):
    current=now();need(current.date().isoformat()==WINDOW,'plan_utc_day_closed')
    need((window_deadline(deadline)-current).total_seconds()>=sec,'idle_window_end')

def run_command(args, deadline, limit, pass_fds=()):
    stop_if_late(deadline,16)
    timeout=min(limit,(window_deadline(deadline)-now()).total_seconds()-10); need(timeout>5,'idle_window_end')
    with subprocess.Popen(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,start_new_session=True,pass_fds=pass_fds) as p:
        try: stdout,stderr=p.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            os.killpg(p.pid,signal.SIGTERM)
            try: p.communicate(timeout=5)
            except subprocess.TimeoutExpired: os.killpg(p.pid,signal.SIGKILL);p.communicate()
            raise Stop('operation_timeout_readback_required')
    if p.returncode!=0:
        safe = next((token for token in ('SOURCE_WATERMARK','WOULD_REMOVE_HISTORY','STORED_RESULT_DIGEST','DATABASE') if token.encode() in stderr),'dependency_failed')
        raise Stop(safe+'_readback_required')
    need(len(stdout)<=32768,'receipt_size');return stdout

def apply_one(price, transfer, pkg, config, manifest, deadline, before_apply, lock_fds):
    with tempfile.TemporaryDirectory(prefix='price-recovery-day-') as name:
        directory=pathlib.Path(name); paths={k:directory/(k+'.jsonl.gz') for k in ('exact','coarse')}
        for k, metadata in [('exact',manifest),('coarse',manifest['coarse'])]:
            stop_if_late(deadline,115); transfer.archive(manifest['date'],metadata,paths[k])
        stop_if_late(deadline,115)
        mp=directory/'manifest.json'; price.safe_json(mp,manifest)
        stop_if_late(deadline,30); before_apply()
        receipt=run_command(['php',str(pkg/'apply-rolling-result.php'),str(config),str(mp),str(paths['exact']),str(paths['coarse']),'--apply'],deadline,240,pass_fds=lock_fds)
        prefix=b'PRICE_ROLLING_APPLIED ';need(receipt.startswith(prefix),'apply_receipt');r=json.loads(receipt[len(prefix):]);need(r['date']==manifest['date'] and r['source']==manifest['source'],'apply_source')
        need(set(r['datasets'])=={'exact','coarse'} and all(v['old_only']==0 for v in r['datasets'].values()),'apply_history');return r

def read_db(price,pkg,config,day,deadline):
    r=json.loads(run_command(['php',str(pkg/'rolling-digest.php'),str(config),day],deadline,75));need(r['date']==day,'digest_day');return identity(price.snapshot_identity(r))

def lock_existing(stack,path):
    f=stack.enter_context(os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW),'rb'))
    st=os.fstat(f.fileno());need(stat.S_ISREG(st.st_mode) and st.st_uid==os.getuid(),'lock_guard')
    fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
    return f.fileno()

def native_deadline(home, requested):
    n=json.loads(read_file(home/'hotel-price-monitor'/'last-collection.json',524288))
    start,end=parse_time(n['started_at']),parse_time(n['finished_at'])
    current=now();need(n['state'] in ('collected','partial') and n['exit'] in (0,2) and start<=end<=current and end>current-dt.timedelta(minutes=50),'native_not_terminal')
    next_start=start.replace(minute=15,second=0,microsecond=0)+dt.timedelta(hours=1)
    # Never enter a collector window or count a previous hour as current.
    need(start.minute>=15 and start.minute<30 and current<next_start-dt.timedelta(minutes=5),'native_idle_window')
    return window_deadline(min(requested,next_start-dt.timedelta(minutes=5)))

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--plan',required=True,type=pathlib.Path);ap.add_argument('--approved-plan-sha',required=True);ap.add_argument('--deadline',required=True);ap.add_argument('--max-dates',type=int,default=1);ap.add_argument('--finalize',action='store_true');args=ap.parse_args()
    need(args.approved_plan_sha==PLAN_SHA and digest(read_file(args.plan))==PLAN_SHA,'plan_approval_pin');days=validate_plan(json.loads(read_file(args.plan)))
    need(1<=args.max_dates<=4 and now().date().isoformat()==WINDOW,'window_or_batch')
    need(pwd.getpwuid(os.getuid()).pw_name=='anytoour','account');home=pathlib.Path.home();root=home/'.anytour-price-result';need(root.resolve()==root and root.stat().st_uid==os.getuid(),'state_root')
    deadline=window_deadline(native_deadline(home,parse_time(args.deadline)));stop_if_late(deadline,120)
    pkg=root/'releases'/RELEASE;need(pkg.resolve()==pkg and read_file(root/'active-release',256,True).decode().strip()==RELEASE,'active_release')
    for name,pin in PINS.items(): need(blob(read_file(pkg/name,262144))==pin,'package_pin')
    config=home/'www/anytoour.ru/data/db-v1.php';need(digest(read_file(config))==DB_SHA,'db_pin')
    spec=importlib.util.spec_from_file_location('stock_price_rolling',pkg/'rolling-publication.py');price=importlib.util.module_from_spec(spec);spec.loader.exec_module(price)
    marker=root/'publication-pending';jpath=root/'publication.json';sp=root/STATE_NAME;archive=root/MARKER_ARCHIVE;oldarchive=root/OLD_JOURNAL_NAME
    with ExitStack() as stack:
        lock_fds=(lock_existing(stack,root/'dispatch.lock'),lock_existing(stack,root/'publication.lock'))
        state=validate_state(json.loads(read_file(sp,private=True)) if os.path.lexists(sp) else initial_state(),days)
        def save():
            stop_if_late(deadline,10); safe_save(sp,encoded(state))
        j=read_file(jpath,private=True)
        if state['final'] is None: need(digest(j)==JOURNAL_SHA,'journal_changed')
        if os.path.lexists(marker): need(digest(read_file(marker,256,True))==PENDING_SHA,'marker_changed')
        else: need(state['final'] is not None and digest(read_file(archive,256,True))==PENDING_SHA,'marker_missing')
        if args.finalize:
            candidate=final_journal(state,days)
            if os.path.lexists(marker):
                for d in days: need(read_db(price,pkg,config,d['date'],deadline)==state['receipts'][d['date']]['target'],'final_digest_changed')
            if state['final'] is None:
                stop_if_late(deadline,20);archive_exact(oldarchive,j);state['final']={'journal_sha256':digest(candidate)};save()
            else: need(state['final']=={'journal_sha256':digest(candidate)},'final_state')
            need(digest(read_file(oldarchive,private=True))==JOURNAL_SHA,'old_archive_changed')
            if digest(j)==JOURNAL_SHA:
                stop_if_late(deadline,20);safe_save(jpath,candidate)
            else: need(j==candidate,'new_journal_changed')
            need(read_file(jpath,private=True)==candidate,'journal_readback')
            if os.path.lexists(marker):
                original=read_file(marker,256,True);need(digest(original)==PENDING_SHA,'marker_changed')
                stop_if_late(deadline,20);archive_exact(archive,original)
                need(read_file(archive,256,True)==original,'marker_archive')
                stop_if_late(deadline,10);os.unlink(marker);fsync_dir(root)
            need(not os.path.lexists(marker) and digest(read_file(archive,256,True))==PENDING_SHA,'marker_final')
            state['complete']=True;save();print('PRICE_HISTORY_FINAL_OK dates=31',flush=True);return
        need(not state['complete'] and state['final'] is None,'finalization_required')
        key=root/'return_ed25519';need(price.private_file(key),'reader_identity')
        host_key=read_file(pkg/'return-vps-host-key.pub',256).decode().strip()
        temp=stack.enter_context(tempfile.TemporaryDirectory(prefix='price-fenced-ssh-'));known=pathlib.Path(temp)/'known_hosts';known.write_text(f'{price.VPS} {host_key}\n');os.chmod(known,0o600);transfer=price.Transfer(key,known)
        by_day={d['date']:d for d in days};count=0
        while count<args.max_dates:
            intent=state['intent']; d=by_day[intent['date']] if intent else next((d for d in days if d['date'] not in state['receipts']),None)
            if d is None: break
            stop_if_late(deadline,120)
            day=d['date'];actual=read_db(price,pkg,config,day,deadline)
            if intent:
                manifest=intent['manifest'];target=intent['target'];attempts=intent['attempts'];need(target==target_manifest(price,d,manifest,fresh=False),'intent_manifest')
            else:
                manifest=transfer.manifest(day);target=target_manifest(price,d,manifest);attempts=0
            action=decision(d['before'],target,actual,attempts,d['action'])
            if action=='hold': raise Stop('date_hold_'+day)
            if action=='apply':
                if day==WINDOW: price.fresh_today(manifest,now())
                def before_apply():
                    # No attempt is consumed for a failed read-only archive transfer.
                    stop_if_late(deadline,30)
                    need(digest(read_file(marker,256,True))==PENDING_SHA and digest(read_file(jpath,private=True))==JOURNAL_SHA,'checkpoint_changed')
                    state['intent']={'date':day,'before':d['before'],'target':target,'manifest':manifest,'attempts':attempts+1};save()
                apply_one(price,transfer,pkg,config,manifest,deadline,before_apply,lock_fds)
                actual=read_db(price,pkg,config,day,deadline);need(actual==target,'post_apply_readback')
            state['receipts'][day]={'target':target,'source':manifest['source'],'manifest':manifest,'attempts':attempts+(action=='apply')};state['intent']=None;save();count+=1
            print('PRICE_HISTORY_DAY_OK '+json.dumps({'day':day,'action':action,'target':target,'total_verified':len(state['receipts'])}),flush=True)
        print('PRICE_HISTORY_BATCH_OK verified='+str(len(state['receipts'])),flush=True)

if __name__=='__main__':
    try: main()
    except (Stop,RuntimeError,BlockingIOError,OSError,ValueError,TypeError,KeyError,subprocess.TimeoutExpired,subprocess.CalledProcessError) as e:
        print('PRICE_HISTORY_STOP '+(str(e) if isinstance(e,Stop) else type(e).__name__),flush=True);raise SystemExit(2)
