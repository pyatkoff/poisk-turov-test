"""Server-native READY publisher transport. Requires an explicitly approved GitHub App.
No collection, no synthetic GitHub event, no post template or permission changes.
"""
from datetime import datetime
import base64, fcntl, hashlib, json, os, re, stat, subprocess, sys, tempfile, time
from pathlib import Path
from native_ready_app import Refuse, require, load_app_token
import price_ready_relay as relay

HOME=Path('/var/www/anytoour/data/hotel-price-monitor')
HOOK=Path(relay.HOOK)
# exact approved source after paired release; installer updates both pins together
BUNDLE='e5a28baa8276ecad9da44bd8c0e1c2b6f41748cacb9889c91cf8721c6265db2f'
RELAY_SHA='66d8c55a1326c7681bace99413c655b97362792cd7a8722ac9c32e92291e2394'

def sha_file(path, limit):
    s=path.lstat();require(stat.S_ISREG(s.st_mode) and not path.is_symlink() and path.resolve()==path and s.st_size<=limit,'NATIVE_FILE_IDENTITY')
    with path.open('rb') as f:
        t=os.fstat(f.fileno());require((s.st_dev,s.st_ino)==(t.st_dev,t.st_ino),'NATIVE_FILE_DRIFT');raw=f.read(limit+1)
    require(len(raw)<=limit,'NATIVE_FILE_SIZE');return hashlib.sha256(raw).hexdigest()

SCOPED_FILES=('.github/workflows/price-ready-independent.yml','scripts/deploy/native_ready_writer.py',
              'scripts/deploy/price_publication.sh','scripts/deploy/price_publisher_relay.py','scripts/deploy/price_ready_relay.py')

def check_main_source(head, token, fetch=relay.fetch_record):
    require(re.fullmatch(r'[a-f0-9]{40}',head),'NATIVE_MAIN')
    files={}
    for path in SCOPED_FILES:
        doc=fetch('poisk-turov-test/contents/'+path+'?ref='+head,('type','encoding','content'),token)
        require(doc.get('type')=='file' and doc.get('encoding')=='base64','NATIVE_SCOPE_FILE')
        raw=base64.b64decode(doc['content'],validate=False)
        require(len(raw)<=262144,'NATIVE_SCOPE_SIZE')
        files[path]=hashlib.sha256(raw).hexdigest()
    require(files['scripts/deploy/price_ready_relay.py']==RELAY_SHA and
            files['scripts/deploy/native_ready_writer.py']==sha_file(Path(__file__),65536),'NATIVE_SCOPE_LOCAL')
    return files

def scope_digest(files):
    require(isinstance(files,dict) and sorted(files)==list(SCOPED_FILES) and
            all(isinstance(v,str) and re.fullmatch(r'[a-f0-9]{64}',v) for v in files.values()),'NATIVE_SCOPE_SHAPE')
    return hashlib.sha256(json.dumps(files,separators=(',',':'),sort_keys=True).encode()).hexdigest()

def scoped_reader(token, reader, check):
    first=reader('main',token);head=first['object']['sha'];files=check(head,token);digest=scope_digest(files)
    require(reader('main',token)['object']['sha']==head,'NATIVE_MAIN_CHANGED')
    verified={head:files}
    def read(name):
        current=reader(name,token)
        if name!='main':return current
        sha=current['object']['sha']
        require(re.fullmatch(r'[a-f0-9]{40}',sha),'NATIVE_MAIN')
        if sha not in verified:
            # Fresh authenticated ref and immutable scoped file paths. Never
            # replace the actual ref with the original one.
            changed=check(sha,token)
            require(scope_digest(changed)==digest and changed==files,'NATIVE_SCOPE_CHANGED')
            require(reader('main',token)['object']['sha']==sha,'NATIVE_MAIN_CHANGED')
            verified[sha]=changed
        return {**current,'price_scope':{'kind':'ready-native-scoped-v1','head':sha,'scope_sha256':digest,'bundle':BUNDLE,'files':verified[sha]}}
    return head,digest,read

def run_pass(token, reader=relay.read_record, check=check_main_source, spawn=subprocess.Popen):
    require(sha_file(Path(relay.__file__),65536)==RELAY_SHA and relay.BUNDLE==BUNDLE,'NATIVE_LOCAL_RELAY')
    require(sha_file(HOOK,2000000)==BUNDLE,'NATIVE_HOOK')
    head,scope,verified_read=scoped_reader(token,reader,check)
    policy=relay.select_policy(verified_read('handoff'),time.time())
    if policy is None:return {'state':'owner_policy_inactive'}
    verified_read('main')
    # No fabricated GITHUB_ACTOR or native collection environment. Arguments
    # are identical to the already installed independent CLI entrypoint.
    env={k:v for k,v in os.environ.items() if k not in ('GH_TOKEN','GITHUB_TOKEN','GH_ENTERPRISE_TOKEN','GITHUB_ENTERPRISE_TOKEN','ANYTOUR_MONITOR_COLLECTION_STARTED_AT','ANYTOUR_MONITOR_COLLECTOR_RUN_ID')}
    child=spawn(['/usr/bin/php',str(HOOK),'--ready-write-native-scoped',head,policy,scope],env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,bufsize=1)
    result=None;failure=False
    try:
        for line in child.stdout:
            if line.startswith(relay.PREFIX):
                try:
                    name=line.removeprefix(relay.PREFIX).strip();require(name in relay.RECORDS,'NATIVE_AUTHORITY_RESOURCE')
                    # No cache; fresh authenticated authority on each existing
                    # required callback, preserving immediate revocation checks.
                    value=verified_read(name);child.stdin.write(json.dumps(value,separators=(',',':'))+'\n');child.stdin.flush()
                except Exception:
                    failure=True;child.stdin.close();break
            elif line.startswith('MONITOR_POST_FEED_RESULT='):
                require(result is None and len(line.encode())<=1048576,'NATIVE_RESULT_SHAPE');result=json.loads(line.split('=',1)[1])
        if failure:
            for _ in child.stdout:pass
    finally:
        if not child.stdin.closed:child.stdin.close()
        status=child.wait()
    require(not failure and isinstance(result,dict),'NATIVE_AUTHORITY_OR_RESULT')
    require(result.get('native_receipt_read') is False and result.get('mode')=='independent_ready_publication' and
        all(result.get(k)==0 for k in ('new_posts','supplier_calls','site_writes')),'NATIVE_RESULT_SCOPE')
    if status==2 and result.get('error')=='hook_already_running':return {'state':'writer_or_verifier_busy'}
    if not (status==0 and result.get('ok') is True and result.get('channel_delivery',{}).get('max',{}).get('post_writes')==0):
        why=result.get('error')
        allowed=why if isinstance(why,str) and re.fullmatch(r'[a-z0-9_]{1,60}',why) else 'unknown'
        e=Refuse('NATIVE_RESULT_UNVERIFIED');e.hook_error=allowed;e.hook_exit=status;raise e
    return summarize_result(result)

def count_result(value):
    # PHP encodes empty associative arrays as [] and populated maps as {}.
    # A missing optional metric is unknown, never silently zero.
    if isinstance(value,(list,dict)):return len(value)
    if type(value) is int and value>=0:return value
    return None

def summarize_result(result):
    receipt=result.get('ready_receipt');require(isinstance(receipt,dict),'NATIVE_RECEIPT_SHAPE')
    for key in ('receipt_sha256','generation'):
        require(isinstance(receipt.get(key),str) and re.fullmatch(r'[a-f0-9]{64}',receipt[key]),'NATIVE_RECEIPT_IDENTITY')
    delivery=result.get('channel_delivery');require(isinstance(delivery,dict),'NATIVE_DELIVERY_SHAPE')
    tg=delivery.get('telegram');xml=delivery.get('xml');ads=result.get('telegram_ads')
    require(isinstance(tg,dict) and isinstance(xml,dict) and isinstance(ads,dict),'NATIVE_COUNTER_SHAPE')
    held=tg.get('held');values=held.values() if isinstance(held,dict) else held if isinstance(held,list) else None
    pending=sum(v=='telegram_readback_pending' for v in values) if values is not None else None
    counts={'primary_waiting':count_result(delivery.get('telegram_waiting_ids')),'additional_waiting':count_result(ads.get('waiting')),
        'xml_exact':count_result(xml.get('confirmed')),'telegram_existing':count_result(tg.get('existing')),
        'telegram_same_terms':count_result(tg.get('unchanged_terms')),'telegram_new_pending':pending,
        'additional_registered':count_result(ads.get('registered'))}
    # Report only fixed categories. Never forward provider strings or IDs.
    issues=result.get('ready_issues')
    allowed=('scan','source','blocked','xml','primary','additional','verification')
    if not isinstance(issues,list) or len(issues)>len(allowed) or any(x not in allowed for x in issues):
        issues=None
    evidence={'ready_issues':issues}
    for key in ('ready_primary_pending','ready_additional_pending','ready_active_held','no_fresh_observation_pairs'):
        value=result.get(key)
        evidence[key]=value if type(value) is int and value>=0 else None
    return {'state':'published' if all(x is not None for x in counts.values()) else 'published_report_incomplete',
        'receipt':receipt['receipt_sha256'],'generation':receipt['generation'],'scanned_pairs':result.get('scanned_pairs'),
        'offered':result.get('plan_offers'),'held':result.get('held_pairs'),'unread':result.get('plan_unread'),
        'result_status':result.get('result_status'),'record_marks_sha256':receipt.get('record_marks_sha256'),**counts,**evidence,
        'supplier_calls':0,'new_posts':0,'max_post_writes':0,'site_writes':0}


def write_heartbeat(value):
    dst=HOME/'ready-writer-clock-last.json';require(not dst.is_symlink(),'NATIVE_HEARTBEAT_PATH')
    fd,p=tempfile.mkstemp(prefix='.ready-writer-',dir=HOME)
    try:
        with os.fdopen(fd,'w') as f:json.dump(value,f,separators=(',',':'));f.write('\n');f.flush();os.fsync(f.fileno())
        os.replace(p,dst)
    finally:
        if os.path.exists(p):os.unlink(p)

def main():
    require(HOME.resolve()==HOME and HOME.stat().st_uid==os.geteuid() and stat.S_IMODE(HOME.stat().st_mode)==0o700,'NATIVE_HOME')
    path=HOME/'ready-writer-clock.lock';fd=os.open(path,os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        try:fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:return 0
        start=datetime.now().astimezone().isoformat()
        try:state=run_pass(load_app_token(HOME/'ready-authority'));code=0
        except Exception as e:
            # Never include arbitrary API errors, response bytes or secrets.
            why=str(e);state={'state':'refused','reason':why if re.fullmatch(r'(APP|NATIVE|READY)_[A-Z_]{1,60}',why) else 'NATIVE_READY_REFUSED','error_class':type(e).__name__ if re.fullmatch(r'[A-Za-z_]{1,60}',type(e).__name__) else 'UnknownError'};code=2
            hook_error=getattr(e,'hook_error',None);hook_exit=getattr(e,'hook_exit',None)
            if isinstance(hook_error,str) and re.fullmatch(r'[a-z0-9_]{1,60}',hook_error):state['hook_error']=hook_error
            if type(hook_exit) is int and -255<=hook_exit<=255:state['hook_exit']=hook_exit
        write_heartbeat({'schema':1,'started_at':start,'finished_at':datetime.now().astimezone().isoformat(),'bundle':BUNDLE,**state});return code
    finally:os.close(fd)

if __name__=='__main__':
    try:sys.exit(main())
    except Exception:sys.exit(2)
