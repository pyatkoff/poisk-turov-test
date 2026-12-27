"""Read-only GitHub App authority for a server-native READY publisher.
Provisioning is a separate, owner-approved operation. No credentials in source.
"""
from datetime import datetime, timezone
import base64, json, os, re, stat, subprocess, time
from pathlib import Path
from urllib.request import Request, build_opener, HTTPRedirectHandler

API = 'https://api.github.com'
REPO_IDS = {1345518271, 1342493152}
PERMISSIONS = {'contents':'read','issues':'read','metadata':'read'}

class Refuse(Exception): pass
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None

def require(ok, code):
    if not ok: raise Refuse(code)

def b64url(raw): return base64.urlsafe_b64encode(raw).rstrip(b'=').decode('ascii')

def read_private(path:Path, max_bytes:int):
    # Used only for dedicated non-secret numeric config; app private key is
    # passed directly to openssl, never loaded, printed or returned.
    s=path.lstat(); require(stat.S_ISREG(s.st_mode) and not path.is_symlink() and path.resolve()==path and
        s.st_uid==os.geteuid() and stat.S_IMODE(s.st_mode)==0o600 and s.st_nlink==1 and s.st_size<=max_bytes,'APP_CONFIG_MODE')
    with path.open('rb') as f:
        t=os.fstat(f.fileno());require((s.st_dev,s.st_ino)==(t.st_dev,t.st_ino),'APP_CONFIG_DRIFT');raw=f.read(max_bytes+1)
    require(len(raw)<=max_bytes,'APP_CONFIG_SIZE');return raw

def jwt(app_id:int, key:Path, now:int):
    require(isinstance(app_id,int) and app_id>0,'APP_ID')
    s=key.lstat();require(stat.S_ISREG(s.st_mode) and not key.is_symlink() and key.resolve()==key and
        s.st_uid==os.geteuid() and stat.S_IMODE(s.st_mode)==0o600 and s.st_nlink==1,'APP_KEY_MODE')
    head=b64url(b'{"alg":"RS256","typ":"JWT"}');payload=b64url(json.dumps({'iat':now-60,'exp':now+480,'iss':str(app_id)},separators=(',',':')).encode());message=f'{head}.{payload}'
    p=subprocess.run(['/usr/bin/openssl','dgst','-sha256','-sign',str(key)],input=message.encode('ascii'),stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=5,check=False)
    require(p.returncode==0 and 128<=len(p.stdout)<=2048,'APP_SIGN_FAILED');t=key.lstat();require((s.st_dev,s.st_ino,s.st_mtime_ns)==(t.st_dev,t.st_ino,t.st_mtime_ns),'APP_KEY_DRIFT')
    return message+'.'+b64url(p.stdout)

def request(path,token,body=None):
    # Only the mint endpoint and installation repository census are accepted.
    require(path=='/installation/repositories?per_page=100' or re.fullmatch(r'/app/installations/[1-9][0-9]*/access_tokens',path),'APP_ENDPOINT')
    headers={'Authorization':'Bearer '+token,'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Cache-Control':'no-cache'}
    data=None if body is None else json.dumps(body,separators=(',',':')).encode();req=Request(API+path,headers=headers,data=data,method='GET' if body is None else 'POST')
    if data is not None:req.add_header('Content-Type','application/json')
    with build_opener(NoRedirect()).open(req,timeout=8) as response:raw=response.read(1048577)
    require(len(raw)<=1048576,'APP_RESPONSE_SIZE');return json.loads(raw)

def check_repos(items):
    require(isinstance(items,list) and len(items)==2 and all(isinstance(x,dict) and type(x.get('id')) is int for x in items),'APP_REPO_SCOPE')
    require({x['id'] for x in items}==REPO_IDS,'APP_REPO_SCOPE')

def mint(installation_id:int, app_jwt:str, now:int, api=request):
    require(type(installation_id) is int and installation_id>0,'APP_INSTALLATION')
    # Permissions narrowed explicitly even if installation configuration drifts.
    result=api(f'/app/installations/{installation_id}/access_tokens',app_jwt,{'repository_ids':sorted(REPO_IDS),'permissions':{'issues':'read','contents':'read'}})
    require(result.get('permissions')==PERMISSIONS,'APP_TOKEN_SCOPE')
    token=result.get('token');require(isinstance(token,str) and 20<=len(token)<=8192 and re.fullmatch(r'[A-Za-z0-9_.-]+',token),'APP_TOKEN_SHAPE')
    expiry=datetime.fromisoformat(result['expires_at'].replace('Z','+00:00')).timestamp();require(now+900<expiry<=now+3700,'APP_TOKEN_EXPIRY')
    if 'repositories' in result:check_repos(result['repositories'])
    else:
        repos=api('/installation/repositories?per_page=100',token);require(repos.get('total_count')==2,'APP_REPO_SCOPE');check_repos(repos.get('repositories'))
    return token

def load_app_token(directory:Path, now=None):
    now=int(time.time()) if now is None else now
    d=directory.lstat();require(stat.S_ISDIR(d.st_mode) and directory.resolve()==directory and d.st_uid==os.geteuid() and stat.S_IMODE(d.st_mode)==0o700,'APP_DIRECTORY')
    config=json.loads(read_private(directory/'app.json',4096));require(set(config)=={'app_id','installation_id'},'APP_CONFIG_FIELDS')
    return mint(config['installation_id'],jwt(config['app_id'],directory/'app.pem',now),now)
