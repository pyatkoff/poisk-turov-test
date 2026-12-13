"""One six-template release via the existing root gateway transport."""
import base64, json, os, sys, tempfile, subprocess
from pathlib import Path
import search3_root_gateway_install as root

PINS = {
  "country-page-v1.php": [
    "2e0cfbea9e3b71ac09ece9669f24ec730116378b",
    "9b463b6cea199e45a83b7d49ec6960a747ad06d8"
  ],
  "seo-core-resort-cohort-v1.php": [
    "7ca1e8036580ee942b579f16853abb7508a85c2f",
    "2e340b09da16fe696b8a841e3479f5b70f667690"
  ],
  "seo-price-calendar-v1.php": [
    "a97e2a0c1d47a3e21cacc0b693e27e6f0ce76de4",
    "8cdb23f7701d4cbfc2f69f20b3c6f5ce37def22e"
  ],
  "seo-resort-page-v1.php": [
    "21e2e30c6060943298ba96a5bcbf2ef6da192e87",
    "47e359865222703f11987f999c20b76f608d53e4"
  ],
  "seo-hotel-tour-page-v1.php": [
    "77500fb49f228e49af0f4183ad68e2bdcd38c982",
    "a92981e6dee324a16d2f070a47716f56c1fd92bc"
  ],
  "seo-seasonal-page-v1.php": [
    "03cf9ff992cc41e277608015a7a3af8e958c8514",
    "5683b1544823cf9690245670abb11239ac74e2b2"
  ]
}
SOURCE = 'e0aea9b239b5832f6839ab899d58a9612b2e7187'
CHECKS = [[5472,"f2e992ab7959cd695d4c06cff37e159f83cece1a","f1143f2dba3249acdbe4be7c5d6560d718bd3919",[48885480877,48885481001,48885480906,48885481002,48885480905,48885480975,48885481190,48885481331,48885480938]],[5473,"3ee337508bd2fbcaef45cb5c0e4c9d97be46fd59","e0aea9b239b5832f6839ab899d58a9612b2e7187",[48885811024,48885811051,48885811069,48885811011]]]
def package():
    body={}
    for name,(_,expected) in PINS.items():
        path=Path('v2')/name
        data=path.read_bytes()
        root.need(not path.is_symlink() and root.blob(data)==expected,'source drift '+name)
        body[name]=base64.b64encode(data).decode()
    return json.dumps(body,sort_keys=True).encode()

REMOTE=r"""
import base64,hashlib,json,os,subprocess,sys,tempfile,stat
from pathlib import Path
pins=PINS_VALUE
def blob(b):
    return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
def need(v):
    if not v: raise ValueError('precondition')
payload=json.load(sys.stdin)
data=json.loads(base64.b64decode(payload['candidate_b64']))
home=Path.home()
folder=home/'www'/'anytoour.ru'
receipt={'run':payload['run'],'status':'blocked','changed':[],'before':{},'after':{}}
staged={}
saved={}
def inspect(p):
    need(p.is_file() and not p.is_symlink() and p.stat().st_nlink==1)
    return blob(p.read_bytes())
def put(p,b):
    with tempfile.NamedTemporaryFile(dir=folder,suffix='.php',prefix='.seo-',delete=False) as out:
        path=Path(out.name)
        out.write(b)
    try:
        path.chmod(stat.S_IMODE(p.stat().st_mode))
        subprocess.run(['php','-l',str(path)],check=True,capture_output=True)
        return path
    except Exception:
        path.unlink()
        raise
try:
    need(set(data)==set(pins) and folder.resolve()==folder)
    for n in pins:
        receipt['before'][n]=inspect(folder/n)
    need(all(receipt['before'][n]==v[0] for n,v in pins.items()))
    backup=home/'.seo-5472-5473-original'
    backup.mkdir(mode=0o700)
    for n,(old,new) in pins.items():
        p=folder/n
        saved[n]=p.read_bytes()
        need(blob(saved[n])==old)
        (backup/n).write_bytes(saved[n])
        need(inspect(backup/n)==old)
        b=base64.b64decode(data[n],validate=True)
        need(blob(b)==new)
        staged[n]=put(p,b)
        need(inspect(staged[n])==new)
    for n in pins:
        need(inspect(folder/n)==pins[n][0])
        staged[n].replace(folder/n)
        receipt['changed'].append(n)
    receipt['after']={n:inspect(folder/n) for n in pins}
    need(all(receipt['after'][n]==v[1] for n,v in pins.items()))
    receipt['status']='verified'
except Exception:
    if receipt['changed']:
        receipt['status']='restore_required'
        for n in reversed(receipt['changed']):
            need(inspect(folder/n)==pins[n][1])
            put(folder/n,saved[n]).replace(folder/n)
            need(inspect(folder/n)==pins[n][0])
        receipt['status']='restored'
finally:
    for p in staged.values():
        if p.exists(): p.unlink()
    print(json.dumps(receipt))
""".replace('PINS_VALUE',repr(PINS))

def identity(event,env):
    sha=env['GITHUB_SHA']
    c=event['comment']
    root.need(env['GITHUB_REPOSITORY']==root.REPO and env['GITHUB_REF']=='refs/heads/main'
              and env['GITHUB_ACTOR']==env['GITHUB_TRIGGERING_ACTOR']=='pyatkoff'
              and env['GITHUB_RUN_ATTEMPT']=='1' and env['GITHUB_EVENT_NAME']=='issue_comment'
              and event['action']=='created' and event['issue']['number']==1720
              and 'pull_request' not in event['issue'] and c['user']['id']==226193297
              and c['author_association']=='OWNER' and c['body']=='/install-seo-5472-5473 '+sha+' six-files-v1','identity')
    return {'control':sha,'run':int(env['GITHUB_RUN_ID']),'comment':int(c['id'])}

def admit(i):
    c=root.api('/issues/comments/'+str(i['comment']))
    root.need(c['created_at']==c['updated_at'] and c['body']=='/install-seo-5472-5473 '+i['control']+' six-files-v1','comment')
    for num,head,merge,checks in CHECKS:
        pr=root.api('/pulls/'+str(num))
        root.need(pr['merged'] and pr['head']['sha']==head and pr['merge_commit_sha']==merge,'source')
        for rid in checks:
            r=root.api('/actions/runs/'+str(rid))
            root.need(r['head_sha']==head and r['conclusion']=='success','check')
    parent=root.api('/git/commits/'+i['control'])['parents'][1]['sha']
    checks=root.api('/commits/'+parent+'/check-runs?per_page=100')['check_runs']
    root.need(any(c['name']=='seo-5472-contracts' and c['conclusion']=='success' for c in checks),'control')
    root.need(root.api('/git/ref/heads/main')['object']['sha']==i['control'],'main')
    return package()

def receipt(i,result,complete=False):
    return result.get('run')==i['run'] and (not complete or (
        result.get('status')=='verified' and sorted(result['changed'])==sorted(PINS)
        and all(result['after'][n]==p[1] and result['before'][n]==p[0] for n,p in PINS.items())))

def test():
    body=package()
    with tempfile.TemporaryDirectory() as tmp:
        folder=Path(tmp)/'www'/'anytoour.ru'
        folder.mkdir(parents=True)
        for n in PINS:
            (folder/n).write_bytes(b'<?php echo 1;')
        fake={n:[root.blob((folder/n).read_bytes()),v[1]] for n,v in PINS.items()}
        def run(program):
            result=subprocess.run([sys.executable,'-I','-S','-B','-c',program],env=dict(os.environ,HOME=tmp),
                input=json.dumps({'run':1,'candidate_b64':base64.b64encode(body).decode()}).encode(),
                capture_output=True,check=True)
            return json.loads(result.stdout)
        assert run(REMOTE)['status']=='blocked'
        prog=REMOTE.replace(repr(PINS),repr(fake))
        assert run(prog.replace("receipt['after']={n:inspect(folder/n) for n in pins}","raise ValueError()"))['status']=='restored'
        assert all(root.blob((folder/n).read_bytes())==v[0] for n,v in fake.items())
        for p in (Path(tmp)/'.seo-5472-5473-original').iterdir(): p.unlink()
        (Path(tmp)/'.seo-5472-5473-original').rmdir()
        assert run(prog)['status']=='verified'
        assert run(prog)['status']=='blocked'
        print('SEO_SIX_FILES_OK drift=blocked restore=verified replay=blocked')

if __name__=='__main__':
    if sys.argv[1:]==['test']: test()
    elif sys.argv[1:]==['install']:
        body=package()
        policy=dict(operation='seo-5472-5473',source=SOURCE,release=SOURCE,blob=root.blob(body),
                    sha256=root.sha(body),candidate_name='templates.json')
        root._single_file_install(policy,'seo-5472',identity,admit,lambda:REMOTE,receipt)
    else: raise SystemExit(2)
