"""Standalone fixed-target update transaction for LOCAL or next Search3 preview.

The predecessor must be the exact publisher-owned, published target named in the
request. It is retained before activation and restored byte-for-byte on rollback.
No arbitrary route or production path is accepted.
"""
from __future__ import annotations
import hashlib, json, os, re, shutil, sys, tarfile, tempfile
from contextlib import contextmanager
from pathlib import Path, PurePosixPath

ROUTE='/_preview/search3-local-candidate/'
NAME='search3-local-candidate'
TARGET='local'
NAMESPACE='search3-local'
TRANSFORM='local-route-v1'
NEXT_PUBLIC_BRIDGE_FILES=frozenset(('visual-search/public-entry-v1.php','visual-search/entry-v1.php','visual-search/public-config-v1.js'))
REQUIRED=('index.php','search-page-v2.php','poisk-turov/index.php','assets.php','api-v2.php','lead-adapter-v2.php','lead-bridge-v1.php','lead-receiver-v1.php','lead-price-v1.php','lead-idempotency-v1.php','analytics-config.php','bundle-manifest-v1.php','config.php')
OPTIONAL=('robots.txt','sitemap.xml','.htaccess','seo-config.php','seo-launch-slice-v1.php','_preview/search3-anex-candidate/api-andromeda-search3-preview.php','_preview/search3-anex-candidate/app/integrations/andromeda-selected-offer.php')
INVARIANTS={'production_lead_delivery':False,'preview_metrika_counter':0,'production_document_root_bootstrap':False,'external_consultant_widget':False,'production_metrika_changes':False,'production_api_path':'/api-v2.php','preview_lead_path':ROUTE+'preview-lead-disabled.php'}

# Fixed reviewed compositions, never a general patch path. The full archive is
# reconstructed on the runner; the existing server transaction stays unchanged.
COMPOSITION='catalog-schema-cache-v1'
CATALOG_TRANSFORM='local-catalog-schema-cache-v1'
HELPER_PATH='data/anytour-destination-catalog-v1.php'
BASE_SOURCE_SHA='63c3447f76b19dae1c33647da86c5188e20c0d87'
BASE_SOURCE_TREE='c21a62226d4d2553e76d40716067ede7bbe33a69'
BASE_DEPLOY_RUN=36565525012
BASE_INVENTORY_SHA256='1a4cb0431f06762e8375592488713f79343f6d49c3df426642122122413ff606'
BASE_LOCAL_ARCHIVE_SHA256='c03a09c1de143b79a393b61cc677aa8bfcead90593966021b8799c10d9d92669'
DONOR_SOURCE_SHA='7d473741b16901eef719ad5184e4371a35e4efd2'
DONOR_SOURCE_TREE='245a4f9d12a6fb1007a95300ca0d5019a3f6d26d'
DONOR_BUILD_RUN=45169836909
DONOR_ARTIFACT_ID=14815848800
DONOR_ZIP_SHA256='4e762e2fa6fedbbb5f658f95c6f9ef8c1aea892b04420ec7cf7216b84727c84c'
DONOR_FILE_COUNT=862
DONOR_MANIFEST_SHA256='e7aff954348a025a8db645fba2d98c64da861d252b1bf36ad0bf7907b4b23aac'
DONOR_CHECKSUMS_SHA256='a4665a97333a1b02ae5f971f7d070b1502e3bf947f2ea24ee0e8ae56ca311eb2'
DONOR_ARCHIVE_SHA256='3acda62770320939ce1f686ae8ea2415537d00ce33dad1c1e1ae8bb20994dfdd'
BEFORE_HELPER_SHA256='34f8c351d1ffeb4f45a8b4ad83c38f9d4eb5e539cb660dd338b3ad0497276253'
BEFORE_HELPER_SIZE=9057
AFTER_HELPER_SHA256='734b94c2962a89ec8b28977013e836b0ede5b804cf648090a98e11fcc1d7fd82'
AFTER_HELPER_SIZE=9157
CANDIDATE_INVENTORY_SHA256='4d47f0464b28026e3d8f7d2294d4302a3871db7c621f5c2d075d8c0d70e57366'

MEDIA_COMPOSITION='catalog-media-read-v1'
MEDIA_TRANSFORM='local-catalog-media-read-v1'
MEDIA_SOURCE_SHA='0341f6f9922be910c2040ac0ca1929632842ff38'
MEDIA_SOURCE_TREE='ac2f640a082b94fa1610981f9b0cf756cda1daeb'
MEDIA_RELEASE_SHA='11bd57bdd30b314b6a7a19d4beae10058ce3b6e3'
MEDIA_BUILD_RUN=52419636166
MEDIA_ARTIFACT_ID=18101799418
MEDIA_ZIP_SHA256='aea30a42b27ce55304a4956cc5a71da5f520799a526eda21ef1acd90b5c43ce3'
MEDIA_PREVIOUS_RUN=45283427069
MEDIA_INVENTORY_SHA256='b0f3bfc4447acb7d3c8e9bb8acd1c9559b27928132892189a32bb7acf995ab10'
MEDIA_DELTA=(
    {'path':'data/anytour-canonical-catalog-v1.php',
     'before_sha256':'9a346940e84fa1eac3e20e9cee024dc4741448c9c2453421dc04bc38946c5129','before_size':20648,
     'after_sha256':'c5c4a4865064a350777703746e612d1630379f1bea3e543a12861509263f6d6d','after_size':22389},
    {'path':'data/hotel-presentation-read-v1.php',
     'before_sha256':'17c9c1ea19de0d86bf6d2d4f13426a8a0cbf232686abd63ec1db5414ccc3d9a3','before_size':5495,
     'after_sha256':'da34a28ebc20457ce62baa139cdac43540979a33a5c67af02d78adda923cfe31','after_size':5868},
    {'path':'data/hotel-details-v1.php',
     'before_sha256':'401990a74e46d3294e6370f5da6ce134200f9a69f9287f15383074b782c62411','before_size':6295,
     'after_sha256':'137bbf53ef87fab50505ecd41a075cb5f571193480da7f0e3face51190c0f77f','after_size':6688},
)

# NEXT uses a different predecessor from LOCAL. Carry only the reviewed reader
# from #5760 (identical to #5757), never the donor's UI or other PHP files.
GALLERY_COMPOSITION='next-gallery-read-v1'
GALLERY_SOURCE='69e304758c034fe476455811b2ad0aa78efda510'
GALLERY_TREE='eefe07a7519a9766e81d9c8cc4ca8c04315096fe'
GALLERY_RELEASE='a6d383d0cfa786e9e6944f6ffa41881e155027a6'
GALLERY_BUILD=52606593927
GALLERY_ARTIFACT=18180988859
GALLERY_FILES=863
GALLERY_ZIP='8bacb9f7f38cfc8415e2b0ca34b691a15cc8ca097a14ebc3a80c07464dc64428'
GALLERY_BASE={
    'source_sha':'1474c12852fe4e65571b33bc81409f68f7ca4da9',
    'source_tree_sha':'de687a092efbea71a1ba5344bc704841a7eefd50',
    'deploy_run':47659776894, 'ready_artifact':15991748496,
    'zip_sha256':'80212f5f888cdb5b7abab9c2c542cb3915c14c9e7556c268ee5661d5b59d0463',
    'archive_sha256':'d9b2c54869c1a40dec60c71c8f4ff97b93b13008ad2a735106dd59fdf00756d3',
    'inventory_sha256':'53299427bcb767dfc10022ce4cb539ebed45e3bb2a5d24851fb0f95e893f462e',
}
GALLERY_DELTA={
    'path':'data/local-tv-catalog-v1.php',
    'before_sha256':'abbed95e0343ce402cdcfb11ef7819da0a12e5bafb7e5bf7f22cbb9260167b11',
    'before_size':42748,
    'after_sha256':'af8d35dc59fc387c4e3ed6c7ec243339e969fdc766b19d398e0bffb7f43e79a7',
    'after_size':57574,
}
GALLERY_INVENTORY='b5e969d1e2cef151e6d38e89e87d2f414caf6b0e3e7252532bc920f7bc9d8b1c'

def donor_artifact_controls(mode=COMPOSITION):
    if mode==GALLERY_COMPOSITION:
        return {'manifest_sha256':'48872e6f46e8ff3ed606881e798d3638c765cce654b4542af41fe2bb2ee6bb2b',
                'payload_sha256':'10f6ff15f050bfdd64e3dbf2104c8df68881f8270c0a371e7c221dcf801aa810',
                'archive_sha256':'11e075aca18e9dda0b77ae13bf663f8d814e83ab55a99ccd61b0e4340b0066a6',
                'file_count':883}
    if mode==MEDIA_COMPOSITION:
        return {'manifest_sha256':'ec1cc4671726abe3a9ec2d828cf207aa675ec2b13a061ec44ae3f83333bad23d',
                'payload_sha256':'932e89efb0511c934a68a753f68254a5571f8b3b3139ee80d1a022c9e99325c1',
                'archive_sha256':'90e50aa0343c02d22dcdf3689ea04dd97841d21398052a29e5df13f2f15eb4b2',
                'file_count':863}
    need(mode==COMPOSITION,'unknown_composition')
    return {'manifest_sha256':DONOR_MANIFEST_SHA256,'payload_sha256':DONOR_CHECKSUMS_SHA256,
            'archive_sha256':DONOR_ARCHIVE_SHA256,'file_count':DONOR_FILE_COUNT}

def composition_record(mode=COMPOSITION):
    if mode==GALLERY_COMPOSITION:
        return {'mode':mode,'predecessor':dict(GALLERY_BASE),'delta':dict(GALLERY_DELTA)}
    if mode==MEDIA_COMPOSITION:
        return {'mode':mode,
                'predecessor':{'source_sha':DONOR_SOURCE_SHA,'source_tree_sha':DONOR_SOURCE_TREE,
                               'deploy_run':MEDIA_PREVIOUS_RUN,'inventory_sha256':CANDIDATE_INVENTORY_SHA256},
                'delta':[dict(change) for change in MEDIA_DELTA]}
    need(mode==COMPOSITION,'unknown_composition')
    return {'mode':COMPOSITION,
            'predecessor':{'source_sha':BASE_SOURCE_SHA,'source_tree_sha':BASE_SOURCE_TREE,
                           'deploy_run':BASE_DEPLOY_RUN,'inventory_sha256':BASE_INVENTORY_SHA256,
                           'archive_sha256':BASE_LOCAL_ARCHIVE_SHA256},
            'delta':{'path':HELPER_PATH,'before_sha256':BEFORE_HELPER_SHA256,
                     'before_size':BEFORE_HELPER_SIZE,'after_sha256':AFTER_HELPER_SHA256,
                     'after_size':AFTER_HELPER_SIZE}}

def catalog_transform(mode):
    if mode==GALLERY_COMPOSITION: return GALLERY_COMPOSITION
    need(mode in (COMPOSITION,MEDIA_COMPOSITION),'unknown_composition')
    return MEDIA_TRANSFORM if mode==MEDIA_COMPOSITION else CATALOG_TRANSFORM

def require_media_mode(q):
    if q.get('preview_target')=='next' and q.get('source_sha')==GALLERY_SOURCE:
        need(q.get('composition')==GALLERY_COMPOSITION,'explicit_gallery_mode_required')
    if q.get('preview_target','local')=='local' and q.get('source_sha')==MEDIA_SOURCE_SHA:
        need(q.get('composition')==MEDIA_COMPOSITION,'explicit_media_mode_required')

def catalog_request(q,complete=True):
    mode=q.get('composition')
    if mode==GALLERY_COMPOSITION:
        need(q.get('preview_target')=='next' and q.get('release_sha')==GALLERY_RELEASE,
             'gallery_target_or_release')
        source,tree,build,artifact,zip_hash=GALLERY_SOURCE,GALLERY_TREE,GALLERY_BUILD,GALLERY_ARTIFACT,GALLERY_ZIP
    elif mode==MEDIA_COMPOSITION and q.get('preview_target','local')=='local':
        need(q.get('release_sha')==MEDIA_RELEASE_SHA,'catalog_media_release')
        source,tree,build,artifact,zip_hash=MEDIA_SOURCE_SHA,MEDIA_SOURCE_TREE,MEDIA_BUILD_RUN,MEDIA_ARTIFACT_ID,MEDIA_ZIP_SHA256
    else:
        need(mode==COMPOSITION and q.get('preview_target','local')=='local','catalog_composition_local_only')
        source,tree,build,artifact,zip_hash=DONOR_SOURCE_SHA,DONOR_SOURCE_TREE,DONOR_BUILD_RUN,DONOR_ARTIFACT_ID,DONOR_ZIP_SHA256
    need(q.get('source_sha')==source and q.get('previous_source_sha')==composition_record(mode)['predecessor']['source_sha']
         and q.get('build_run')==build and q.get('artifact_id')==artifact,
         'catalog_composition_pins')
    if complete:
        need(q.get('source_tree')==tree and q.get('source_ZIP_sha256')==zip_hash
             and q.get('file_count')==(GALLERY_FILES if mode==GALLERY_COMPOSITION else 833),'catalog_composition_payload_pins')
        need(q.get('donor_artifact_controls')==donor_artifact_controls(mode),
             'catalog_composition_donor_controls')

def catalog_predecessor(q,before):
    if 'composition' not in q: return
    catalog_request(q)
    owner=before.get('owner')
    previous=composition_record(q['composition'])['predecessor']
    need(isinstance(owner,dict) and owner.get('status')=='published'
         and owner.get('source')==previous['source_sha'] and type(owner.get('run')) is int
         and owner.get('run')==previous['deploy_run']
         and before.get('target')==owner.get('digest')==previous['inventory_sha256'],
         'catalog_exact_predecessor')
    if q['composition']==MEDIA_COMPOSITION:
        need(owner.get('transform')==CATALOG_TRANSFORM and owner.get('composition')==composition_record(),
             'catalog_predecessor_provenance')

def expected_owner(q,files):
    owner={'run':q['deploy_run'],'source':q['source_sha'],
           'digest':digest(json_bytes(files)),'status':'activated'}
    if 'composition' in q:
        owner.update(transform=catalog_transform(q['composition']),composition=composition_record(q['composition']))
    return owner

def select_target(target='local'):
    # Two reviewed fixed destinations only; caller cannot supply a filesystem path.
    global TARGET, NAME, ROUTE, NAMESPACE, INVARIANTS, TRANSFORM
    if target not in ('local', 'next'): raise ValueError('unknown_preview_target')
    TARGET=target; NAMESPACE='search3-'+target; NAME=NAMESPACE+'-candidate'
    ROUTE='/_preview/'+NAME+'/'
    TRANSFORM=target+'-route-v1'
    INVARIANTS={**INVARIANTS,'preview_lead_path':ROUTE+'preview-lead-disabled.php'}

def need(v,r):
    if not v: raise ValueError(r)
def route_transform(files):
    if TARGET!='next': return TRANSFORM
    present=NEXT_PUBLIC_BRIDGE_FILES.intersection(files)
    need(not present or present==NEXT_PUBLIC_BRIDGE_FILES,'partial_next_public_bridge')
    return 'next-route-v2' if present else TRANSFORM
def digest(b): return hashlib.sha256(b).hexdigest()
def json_bytes(v): return (json.dumps(v,ensure_ascii=False,sort_keys=True,separators=(',',':'))+'\n').encode()
def inventory(root):
    need(root.is_dir() and not root.is_symlink(),'invalid_inventory_root'); out={}
    for p in sorted(root.rglob('*')):
        need(not p.is_symlink() and (p.is_dir() or p.is_file()),'linked_or_special_file')
        if p.is_file(): out[p.relative_to(root).as_posix()]=digest(p.read_bytes())
    return out
def safe_name(name):
    p=PurePosixPath(name); need(bool(name) and not p.is_absolute() and '..' not in p.parts and '\\' not in name and str(p)==name and '\x00' not in name,'unsafe_archive_path'); return p
def safe_extract(archive,target):
    need(not target.exists() and not target.is_symlink(),'extraction_exists')
    with tarfile.open(archive,'r:gz') as src:
        members=src.getmembers(); seen=set(); total=0; need(len(members)<=12000,'archive_member_limit')
        for m in members:
            name=m.name.rstrip('/'); p=safe_name(name); need(p.parts[0] in ('payload','control') and name not in seen,'archive_inventory'); need(m.isdir() or m.isreg(),'archive_link_or_special'); need(m.size<=8*1024*1024,'archive_file_limit'); seen.add(name); total+=m.size
        need(total<=64*1024*1024,'archive_total_limit'); target.mkdir(mode=0o700)
        for m in members:
            dest=target.joinpath(*safe_name(m.name.rstrip('/')).parts)
            if m.isdir(): dest.mkdir(mode=0o755,parents=True,exist_ok=True)
            else:
                dest.parent.mkdir(mode=0o755,parents=True,exist_ok=True)
                with src.extractfile(m) as inp, dest.open('xb') as out: shutil.copyfileobj(inp,out)
                dest.chmod(0o644)
def validate(q):
    need(q.get('preview_target','local')==TARGET,'wrong_preview_target')
    require_media_mode(q)
    for k in ('source_sha','source_tree','release_sha','previous_source_sha'): need(isinstance(q.get(k),str) and re.fullmatch('[0-9a-f]{40}',q[k]),'invalid_'+k)
    for k in ('artifact_id','build_run','deploy_run'): need(type(q.get(k)) is int and 0<q[k]<10**15,'invalid_'+k)
    for k in ('archive_sha256','manifest_sha256','payload_sha256','source_ZIP_sha256'): need(isinstance(q.get(k),str) and re.fullmatch('[0-9a-f]{64}',q[k]),'invalid_'+k)
    need(q.get('attempt')==1,'no_replay'); need(q.get('operation')=='update','update_operation_required'); need(q['source_sha']!=q['previous_source_sha'],'same_source_no_update'); need(type(q.get('file_count')) is int and 0<q['file_count']<10000,'invalid_file_count')
    if 'composition' in q: catalog_request(q)
def verify(root,q):
    validate(q); mb=(root/'control/manifest.json').read_bytes(); cb=(root/'control/payload.sha256').read_bytes(); need(digest(mb)==q['manifest_sha256'] and digest(cb)==q['payload_sha256'],'control_hash'); m=json.loads(mb)
    need(m.get('schema_version')==1 and m.get('target')==NAMESPACE+'-preview' and m.get('route')==ROUTE and m.get('source_sha')==q['source_sha'] and m.get('source_tree_sha')==q['source_tree'],'manifest_identity'); need(m.get('invariants')==INVARIANTS,'manifest_invariants')
    composite='composition' in q
    need(m.get('composition')==composition_record(q['composition']) if composite else 'composition' not in m,
         'composition_identity')
    if composite:
        need(m.get('donor_artifact_controls')==donor_artifact_controls(q['composition']),
             'composition_donor_controls')
    transform=catalog_transform(q['composition']) if composite else route_transform(f['path'] for f in m['files'])
    need(m.get('derived_from')=={'artifact_id':q['artifact_id'],'build_run':q['build_run'],'ZIP_sha256':q['source_ZIP_sha256'],'transform':transform},'derivation_identity')
    expected={}
    for f in m['files']:
        name=str(safe_name(f['path'])); need(name not in expected and re.fullmatch('[0-9a-f]{64}',f['sha256']),'duplicate_or_bad_hash'); need((root/'payload'/name).stat().st_size==f['size'],'file_size'); expected[name]=f['sha256']
    need(len(expected)==m['file_count']==q['file_count'],'file_count'); need(inventory(root/'payload')==expected,'payload_hashes'); need(cb==''.join(f'{expected[n]}  ./{n}\n' for n in sorted(expected)).encode(),'checksums_inventory')
    if q.get('composition')==GALLERY_COMPOSITION:
        path=GALLERY_DELTA['path']
        need(expected.get(path)==GALLERY_DELTA['after_sha256']
             and (root/'payload'/path).stat().st_size==GALLERY_DELTA['after_size']
             and digest(json_bytes(expected))==GALLERY_INVENTORY
             and digest(json_bytes({**expected,path:GALLERY_DELTA['before_sha256']}))==GALLERY_BASE['inventory_sha256'],
             'gallery_complement_changed')
    elif composite:
        need(expected.get(HELPER_PATH)==AFTER_HELPER_SHA256
             and (root/'payload'/HELPER_PATH).stat().st_size==AFTER_HELPER_SIZE,
             'catalog_helper_after')
        catalog_files=dict(expected)
        if q['composition']==MEDIA_COMPOSITION:
            need(digest(json_bytes(expected))==MEDIA_INVENTORY_SHA256,'catalog_media_inventory')
            for change in MEDIA_DELTA:
                path=change['path']
                need(expected.get(path)==change['after_sha256']
                     and (root/'payload'/path).stat().st_size==change['after_size'],'catalog_media_after')
                catalog_files[path]=change['before_sha256']
        predecessor={**catalog_files,HELPER_PATH:BEFORE_HELPER_SHA256}
        need(digest(json_bytes(predecessor))==BASE_INVENTORY_SHA256
             and digest(json_bytes(catalog_files))==CANDIDATE_INVENTORY_SHA256,
             'catalog_complement_changed')
    need(all(p not in expected for p in ('config.php','api.php','api-v2.php','lead-adapter.php','lead-adapter-v2.php','lead-bridge-v1.php','lead-receiver-v1.php')),'protected_payload_endpoint')
    need(all(p in expected for p in ('.htaccess','preview-lead-disabled.php','search-page-v2.php','data/hotel-details-read-v1.php','data/hotel-presentation-read-v1.php','poisk-turov/index.php')),'missing_guard_or_catalog')
    need('metrikaCounter=0' in (root/'payload/search-page-v2.php').read_text(),'counter_not_zero'); need('#^(/_preview/'+NAME+')(?:/|$)#' in (root/'payload/site-path-v1.php').read_text(),'wrong_route_helper'); return expected
def atomic_bytes(path,data):
    need(not path.is_symlink() and path.parent.is_dir() and not path.parent.is_symlink(),'metadata_link'); fd,name=tempfile.mkstemp(prefix='.'+path.name+'.',dir=path.parent)
    try:
        with os.fdopen(fd,'wb') as out: out.write(data); out.flush(); os.fsync(out.fileno())
        os.replace(name,path); d=os.open(path.parent,os.O_RDONLY|os.O_DIRECTORY)
        try: os.fsync(d)
        finally: os.close(d)
    finally: Path(name).unlink(missing_ok=True)

class Site:
    def __init__(self,root):
        self.root=Path(root); self.parent=self.root/'_preview'; self.target=self.parent/NAME; self.owner=self.parent/('.'+NAMESPACE+'-owner')
        for p in (self.root,self.parent): need(p.is_dir() and not p.is_symlink(),'invalid_site_root')
        need(self.root.name=='anytoour.ru','wrong_project'); need(not self.target.is_symlink() and not self.owner.is_symlink(),'target_or_owner_link')
    @contextmanager
    def lock(self):
        p=self.parent/('.'+NAMESPACE+'-lock'); need(not any((self.parent/('.search3-'+name+'-lock')).exists() for name in ('site','local','next') if name!=TARGET),'existing_preview_busy'); p.mkdir(mode=0o700)
        try: yield
        finally: p.rmdir()
    def protected(self):
        out={}
        for name in REQUIRED+OPTIONAL:
            p=self.root/name; need(all(not self.root.joinpath(*Path(name).parts[:n]).is_symlink() for n in range(1,len(Path(name).parts)+1)),'protected_link')
            if p.exists(): need(p.is_file(),'protected_not_file'); out[name]=digest(p.read_bytes())
            else: need(name not in REQUIRED,'protected_missing'); out[name]=None
        for name in ('search3-site-candidate','search3-candidate','search3-anex-candidate','search3-local-candidate','search3-v17-candidate','search3-v18-candidate','search3-next-candidate'):
            if name==NAME: continue
            p=self.parent/name; out['preview:'+name]=digest(json_bytes(inventory(p))) if p.exists() else None
        return out
    def snapshot(self):
        return {'protected':self.protected(),'target':digest(json_bytes(inventory(self.target))) if self.target.exists() else None,'owner':json.loads(self.owner.read_text()) if self.owner.exists() else None}
    def binding(self,q,remove=False):
        name=q['name']; nonce=q['nonce']; need(re.fullmatch(NAMESPACE+r'-update-bind-[1-9][0-9]*-[0-9a-f]{24}\.txt',name) and re.fullmatch('[0-9a-f]{64}',nonce),'binding_input'); p=self.parent/name
        if remove: need(p.is_file() and not p.is_symlink() and p.read_text()==nonce,'binding_owner'); p.unlink()
        else:
            fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o644)
            with os.fdopen(fd,'w') as out: out.write(nonce)
        return {'status':'removed' if remove else 'bound'}
    def receipt(self,q): return self.parent/('.'+NAMESPACE+'-update-receipt-'+str(q['deploy_run']))
    def predecessor(self,q,before=None):
        before=before or self.snapshot(); owner=before.get('owner'); need(isinstance(before.get('target'),str) and re.fullmatch('[0-9a-f]{64}',before['target']),'missing_predecessor_target'); need(isinstance(owner,dict) and owner.get('status')=='published' and owner.get('source')==q['previous_source_sha'] and type(owner.get('run')) is int and owner['run']>0 and owner.get('digest')==before['target'],'not_known_published_predecessor'); catalog_predecessor(q,before); return before
    def activate_update(self,q):
        validate(q); archive=Path(q['archive']); need(re.fullmatch(r'/tmp/'+NAMESPACE+r'-update\.[A-Za-z0-9_-]+\.tar\.gz',str(archive)),'upload_path'); need(archive.is_file() and not archive.is_symlink() and digest(archive.read_bytes())==q['archive_sha256'],'upload_digest'); stage=self.parent/('.'+NAMESPACE+'-update-stage-'+str(q['deploy_run'])); receipt=self.receipt(q)
        with self.lock():
            before=self.predecessor(q,q['before']); need(self.snapshot()==before,'predecessor_changed'); need(not receipt.exists() and not receipt.is_symlink(),'previous_outcome_unknown'); receipt.mkdir(mode=0o700); atomic_bytes(receipt/'request.json',json_bytes(q)); atomic_bytes(receipt/'previous-owner.json',json_bytes(before['owner']))
            try:
                safe_extract(archive,stage); files=verify(stage,q); expected=expected_owner(q,files); atomic_bytes(receipt/'expected-owner.json',json_bytes(expected)); atomic_bytes(receipt/'manifest.json',(stage/'control/manifest.json').read_bytes()); need(self.snapshot()==before,'predecessor_changed')
                self.target.rename(receipt/'previous-payload'); (stage/'payload').rename(self.target); atomic_bytes(self.owner,json_bytes(expected)); need(inventory(self.target)==files and self.protected()==before['protected'],'activation_readback'); return {'status':'activated','files':len(files),'predecessor_retained':True}
            finally:
                if stage.exists() and not stage.is_symlink(): shutil.rmtree(stage)
                archive.unlink(missing_ok=True)
    def finish_update(self,q,rollback=False):
        validate(q); receipt=self.receipt(q)
        with self.lock():
            need(receipt.is_dir() and not receipt.is_symlink(),'missing_update_receipt'); need(json.loads((receipt/'request.json').read_bytes())==q,'request_changed'); before=self.predecessor(q,q['before']); need(self.protected()==before['protected'],'production_or_existing_preview_drift'); prev_owner=(receipt/'previous-owner.json').read_bytes(); need(json.loads(prev_owner)==before['owner'],'predecessor_metadata_changed'); backup=receipt/'previous-payload'; need(backup.is_dir() and not backup.is_symlink() and digest(json_bytes(inventory(backup)))==before['target'],'modified_backup'); expected=json.loads((receipt/'expected-owner.json').read_bytes()); need(expected.get('run')==q['deploy_run'] and expected.get('source')==q['source_sha'] and expected.get('status')=='activated','wrong_activation_identity'); manifest=json.loads((receipt/'manifest.json').read_bytes()); files={f['path']:f['sha256'] for f in manifest['files']}; need(expected.get('digest')==digest(json_bytes(files)),'activation_digest_changed')
            current=self.snapshot()
            gallery=q.get('composition')==GALLERY_COMPOSITION
            if gallery:
                # Never undo a completed publication on a lost SSH response.
                need(not (receipt/'result.json').exists(),'already_finished')
            need(expected==expected_owner(q,files),'activation_composition_changed')
            if 'composition' in q:
                need(digest((receipt/'manifest.json').read_bytes())==q['manifest_sha256'],
                     'retained_composition_manifest_changed')
            if rollback:
                need(not self.target.is_symlink(),'target_link')
                owners=(expected,{**expected,'status':'published'})
                if gallery:
                    # The target rename may succeed before the owner write fails.
                    owners+= (before['owner'],)
                    need(current.get('owner') in owners,'gallery_owner_drift')
                if self.target.exists():
                    need(current.get('target')==expected['digest'] and current.get('owner') in owners,'modified_target')
                    retired=receipt/'rolled-back-payload'; need(not retired.exists(),'rollback_already_started')
                    self.target.rename(retired)
                backup.rename(self.target); atomic_bytes(self.owner,prev_owner); need(self.snapshot()==before,'rollback_readback'); result={'status':'rolled_back_to_predecessor','source_sha':q['previous_source_sha']}
            else:
                need(current.get('target')==expected['digest'] and current.get('owner')==expected,'modified_target_or_incomplete_activation'); published={**expected,'status':'published'}; atomic_bytes(self.owner,json_bytes(published)); result={'status':'published','source_sha':q['source_sha'],'previous_source_sha':q['previous_source_sha'],'route':ROUTE,'rollback_retained':True,'production_unchanged':True,'existing_preview_unchanged':True}
            if gallery:
                installed=digest((self.target/GALLERY_DELTA['path']).read_bytes())
                need(installed==GALLERY_DELTA['before_sha256' if rollback else 'after_sha256'],'gallery_reader_drift')
                actual=self.snapshot()
                need(actual['target']==(before['target'] if rollback else GALLERY_INVENTORY)
                     and actual['owner']==(before['owner'] if rollback else published)
                     and actual['protected']==before['protected'],'gallery_snapshot_drift')
                result.update(reader_sha256=installed,inventory_sha256=actual['target'])
            need(not (receipt/'result.json').exists(),'already_finished'); atomic_bytes(receipt/'result.json',json_bytes(result)); return result

def main():
    need(len(sys.argv)==3 and len(sys.argv[2])<131072,'usage'); action=sys.argv[1]; q=json.loads(sys.argv[2]); select_target(q.get('preview_target','local')); site=Site(Path.home()/'www/anytoour.ru')
    if action=='snapshot': result=site.snapshot()
    elif action in ('bind','unbind'): result=site.binding(q,action=='unbind')
    elif action=='upload': fd,name=tempfile.mkstemp(prefix=NAMESPACE+'-update.',suffix='.tar.gz',dir='/tmp'); os.close(fd); result={'archive':name}
    elif action=='activate-update': result=site.activate_update(q)
    elif action in ('complete-update','rollback-update'): result=site.finish_update(q,action=='rollback-update')
    else: raise ValueError('unknown_action')
    print(json.dumps(result,sort_keys=True))
if __name__=='__main__': main()
