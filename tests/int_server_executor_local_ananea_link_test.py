"""Independent owner, manifest, replay and receipt checks for one ANANEA link."""
import hashlib
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest import mock

spec=importlib.util.spec_from_file_location('local_tests',Path(__file__).with_name('int_server_executor_local_tv_content_test.py'))
base=importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)


class SingleLink(unittest.TestCase):
    def setUp(self):
        self.v=base.m.ananea_link()
        self.c=base.ContentControl().wrapper().core
        self.control='b'*40
        env=dict(GITHUB_EVENT_NAME='workflow_dispatch',GITHUB_REF='refs/heads/main',
                 GITHUB_WORKFLOW_REF=self.c.REPO+'/.github/workflows/int-server-executor.yml@refs/heads/main',
                 GITHUB_REPOSITORY=self.c.REPO,GITHUB_SHA=self.control,GITHUB_ACTOR='pyatkoff',
                 GITHUB_TRIGGERING_ACTOR='pyatkoff',GITHUB_RUN_ATTEMPT='1',INT_OWNER_COMMAND=self.v.BODY)
        patch=mock.patch.dict(os.environ,env)
        patch.start()
        self.addCleanup(patch.stop)

    def test_owner(self):
        v,c=self.v,self.c
        self.assertEqual(c.parse_command(v.BODY),v.COMMAND)
        for k,bad in (('GITHUB_EVENT_NAME','issue_comment'),('GITHUB_RUN_ATTEMPT','2'),('GITHUB_ACTOR','bot'),
                      ('GITHUB_REF','refs/heads/test'),('GITHUB_TRIGGERING_ACTOR','bot')):
            with mock.patch.dict(os.environ,{k:bad}),self.assertRaises(ValueError):
                c.parse_command(v.BODY)
        for b in (v.BODY+' ',v.BODY+' 151010',v.BODY.replace(v.SOURCE,'f'*40)):
            with mock.patch.dict(os.environ,INT_OWNER_COMMAND=b),self.assertRaises(ValueError):
                c.parse_command(b)
        for k,bad in (('provider_http_calls',1),('mapping_writes',True),('old_profile_writes',1),('action','read')):
            with self.assertRaises(ValueError):
                base.m.activate(c,dict(v.COMMAND,**{k:bad}))

    def test_bundle_and_replay(self):
        v=self.v
        self.assertEqual(set(v.FILES),{v.RUNNER,v.WRITER,v.GUARDS,*v.common.FILES,
                                      'v2/data/hotel-presentation-read-v1.php','v2/data/anytour-canonical-catalog-v1.php','v2/data/local-tv-catalog-v1.php',
                                      'v2/data/hotel-details-v1.php'})
        with tempfile.TemporaryDirectory() as td:
            self.source=Path(td)
            for name in set(v.FILES)-{v.RUNNER,v.WRITER,v.GUARDS,v.common.RUNNER}:
                root=base.ROOT if name.startswith('app/') else base.SOURCE
                (self.source/name).parent.mkdir(parents=True,exist_ok=True)
                shutil.copyfile(root/name,self.source/name)
            # Original schema checkout predates the media guard. The release run uses all real pins.
            release=os.environ.get('LOCAL_ANANEA_SOURCE_ROOT')
            if release:
                self.source=Path(release)
            actual={name:hashlib.sha256((self.source/name).read_bytes()).hexdigest()
                    for name in v.FILES if name.startswith('v2/data/')}
            if release:
                for name,digest in actual.items():
                    self.assertEqual(digest,v.FILES[name])
            with mock.patch.object(base.m,'ananea_link',return_value=v),mock.patch.dict(v.FILES,actual):
                base.Tv19Content.transport_preflight(self,v.BODY,v.COMMAND,'ananea','v2/data/local-tv-catalog-v1.php')
            self.assertNotIn('execute_read(stage)',self.c.REMOTE)
            self.assertNotIn('gallery_execute(stage)',self.c.REMOTE)
            rejected=subprocess.run(['php',str(base.ROOT/v.RUNNER)],env={'PATH':os.environ['PATH'],'HOME':td},
                                      capture_output=True,timeout=10)
            self.assertEqual((rejected.returncode,rejected.stderr,rejected.stdout),(1,b'ANANEA_LINK_FAILED_scope\n',b''))

    def test_closed_receipt(self):
        v=self.v
        proof=dict(oldLocalId=7300,tvId=151010,policy='local_ananea_single_link_v1',evidence=v.EVIDENCE,
                   historySha256='1'*64,migratedAt='2026-12-29 18:59:59',forward=True,reverse=True,
                   resolver=True,profilesUnchanged=True)
        for patch in ({},{'reverse':False},{'oldLocalId':151010},{'resolver':1},{'profilesUnchanged':False},
                      {'evidence':dict(v.EVIDENCE,proposal='f'*64)},{'historySha256':'bad'},{'unexpected':'private'}):
            body=dict(proof,**patch)
            data=dict(body,receiptSha256=hashlib.sha256(v.encoded(body)[:-1]).hexdigest(),status='committed_verified',
                      linkWrites=1,supplierCalls=0,importAllowed=False,operation=v.OPERATION,source=v.SOURCE,
                      control=self.control,observed=1798570800,database=v.DATABASE)
            prod={'index.php':'d'*64,'v2/index.php':None,'v2/api-v2.php':None,'v2/lead-adapter-v2.php':None}
            good=dict(schema_version=1,operation_id=v.OPERATION,source_sha=v.SOURCE,mode=v.MODE,status='complete',
                      database_writes=1,profile_writes=0,mapping_writes=1,schema_writes=0,supplier_calls=0,
                      booking_calls=0,lead_calls=0,production_before=prod,production_after=prod,production_unchanged=True,
                      link=data,link_sha256=hashlib.sha256(v.encoded(data)).hexdigest())
            self.assertEqual(v.completed(v.COMMAND,good,self.control),not patch)
            for change in (dict(database_writes=True),dict(supplier_calls=1),dict(profile_writes=1),dict(mapping_writes=0),
                           dict(link_sha256='0'*64),dict(status='unknown_no_replay')):
                self.assertFalse(v.completed(v.COMMAND,dict(good,**change),self.control))


class ReviewedPhotos(unittest.TestCase):
    def setUp(self):
        SingleLink.setUp(self)
        self.v=base.m.ananea_photos()
        os.environ['INT_OWNER_COMMAND']=self.v.BODY

    def test_owner_and_guards(self):
        v,c=self.v,self.c
        self.assertEqual(c.parse_command(v.BODY),v.COMMAND)
        for key,bad in (('GITHUB_RUN_ATTEMPT','2'),('GITHUB_EVENT_NAME','issue_comment'),
                        ('GITHUB_TRIGGERING_ACTOR','bot'),('GITHUB_ACTOR','bot')):
            with mock.patch.dict(os.environ,{key:bad}),self.assertRaises(ValueError):
                c.parse_command(v.BODY)
        for body in (v.BODY+' ',v.BODY+' 151010',v.BODY.replace(v.SOURCE,'d'*40)):
            with mock.patch.dict(os.environ,INT_OWNER_COMMAND=body),self.assertRaises(ValueError):
                c.parse_command(body)
        for key,bad in (('provider_http_calls',1),('mapping_writes',1),('old_profile_writes',2),('action','read')):
            with self.assertRaises(ValueError):
                base.m.activate(c,dict(v.COMMAND,**{key:bad}))
        run=subprocess.run(['php',str(base.ROOT/'tests/anytour_ananea_guards_test.php')],capture_output=True,timeout=10)
        self.assertEqual((run.returncode,run.stdout,run.stderr),(0,b'ANANEA_GUARDS_OK\n',b''))
        with tempfile.TemporaryDirectory() as td:
            run=subprocess.run(['php',str(base.ROOT/v.RUNNER)],env={'PATH':os.environ['PATH'],'HOME':td},
                               capture_output=True,timeout=10)
            self.assertEqual((run.returncode,run.stderr,run.stdout),(1,b'ANANEA_PHOTOS_FAILED_scope\n',b''))

    def test_manifest_and_replay(self):
        import json
        v=self.v
        control={v.RUNNER,v.APPROVED,v.GUARDS,v.common.RUNNER}
        self.assertEqual(len(v.FILES),14)
        self.assertEqual(v.FILES[v.APPROVED],v.EVIDENCE['selectionSha256'])
        targets=json.loads((base.ROOT/v.APPROVED).read_bytes())['targets']
        self.assertEqual(len(targets),1)
        t=targets[0]
        self.assertEqual((t['anytourHotelId'],t['localHotelId'],t['fields']),(7300,151010,['images','primaryImage']))
        g=t['coverReview']['nativeGallery']
        self.assertEqual(g['receiptSha256'],v.EVIDENCE['linkReceiptSha256'])
        self.assertEqual(g['rawSha256'],v.EVIDENCE['sourceRawSha256'])
        self.assertEqual(len(g['images']),5)
        self.assertEqual(len({i['sha256'] for i in g['images']}),5)
        self.assertEqual(len({i['url'] for i in g['images']}),5)
        for i in g['images']:
            self.assertRegex(i['url'],r'^https://static\.tourvisor\.ru/hotel_pics/verybig/1/151010-[0-9]+\.jpg$')
        with tempfile.TemporaryDirectory() as td:
            release=os.environ.get('LOCAL_ANANEA_PHOTO_SOURCE_ROOT')
            self.source=Path(release or td)
            overrides={}
            if not release:
                # The contract job pins a schema checkout older than the reviewed enrichment module.
                # Exercise the transport with stand-ins for release files only. Control pins stay exact.
                for name in set(v.FILES)-control:
                    path=self.source/name
                    path.parent.mkdir(parents=True,exist_ok=True)
                    path.write_bytes(('fixture '+name).encode())
                    overrides[name]=hashlib.sha256(path.read_bytes()).hexdigest()
            with mock.patch.object(base.m,'ananea_photos',return_value=v),mock.patch.dict(v.FILES,overrides):
                base.Tv19Content.transport_preflight(self,v.BODY,v.COMMAND,'ananea','v2/data/local-tv-catalog-v1.php')
                with mock.patch.dict(v.FILES,{v.APPROVED:'f'*64}),self.assertRaisesRegex(ValueError,'source_drift'):
                    v.bundle_source(self.source)
            self.assertNotIn('execute_link(stage)',self.c.REMOTE)
            self.assertNotIn('gallery_execute(stage)',self.c.REMOTE)

    def test_exclusive_receipt(self):
        v=self.v
        proof=dict(v.EVIDENCE,originSha256='1'*64,backupSha256='2'*64,planSha256='3'*64,
                   revision=2,tvRevision=2,photos=5,id=151010,ownId=7300,linksChanged=0,profileWrites=1,
                   localTvWrites=1,provenanceWrites=1,repeatSelected=0,observedAt=1798562452,triggerVisibility=True,
                   unmodifiedImport=True,readback=True,through=1798571100,status='committed_verified',operation=v.OPERATION,
                   source=v.SOURCE,control=self.control,observed=1798571120,database=v.DATABASE)
        prod={'index.php':'d'*64,'v2/index.php':None,'v2/api-v2.php':None,'v2/lead-adapter-v2.php':None}
        for patch in ({},{'readback':1},{'photos':4},{'triggerVisibility':False},{'unmodifiedImport':False},
                      {'through':1798571200},{'linksChanged':1},{'repeatSelected':1},{'linkReceiptSha256':'f'*64},
                      {'nextSha256':'e'*64},{'provenanceWrites':0},{'extra':True}):
            data=dict(proof,**patch)
            result=dict(schema_version=1,operation_id=v.OPERATION,source_sha=v.SOURCE,mode=v.MODE,status='complete',
                        database_writes=3,profile_writes=1,local_tv_writes=1,provenance_writes=1,mapping_writes=0,
                        schema_writes=0,supplier_calls=0,booking_calls=0,lead_calls=0,production_before=prod,
                        production_after=prod,production_unchanged=True,photos=data,
                        photos_sha256=hashlib.sha256(v.encoded(data)).hexdigest())
            self.assertEqual(v.completed(v.COMMAND,result,self.control),not patch)
            for change in (dict(database_writes=True),dict(supplier_calls=1),dict(mapping_writes=1),
                           dict(photos_sha256='0'*64),dict(status='unknown_no_replay')):
                self.assertFalse(v.completed(v.COMMAND,dict(result,**change),self.control))


class RetainedSource(unittest.TestCase):
    def setUp(self):
        SingleLink.setUp(self)
        self.v=base.m.ananea_retained()
        os.environ['INT_OWNER_COMMAND']=self.v.BODY

    def test_owner_only_no_supplier_or_link_change(self):
        v,c=self.v,self.c
        self.assertEqual(c.parse_command(v.BODY),v.COMMAND)
        for key,bad in (('GITHUB_RUN_ATTEMPT','2'),('GITHUB_TRIGGERING_ACTOR','bot'),('GITHUB_ACTOR','bot'),
                        ('GITHUB_EVENT_NAME','issue_comment'),('GITHUB_REF','refs/heads/test')):
            with mock.patch.dict(os.environ,{key:bad}),self.assertRaises(ValueError):
                c.parse_command(v.BODY)
        for body in (v.BODY+' ',v.BODY+' 151010',v.BODY.replace(v.SOURCE,v.photos.SOURCE)):
            with mock.patch.dict(os.environ,INT_OWNER_COMMAND=body),self.assertRaises(ValueError):
                c.parse_command(body)
        for key,bad in (('provider_http_calls',1),('local_tv_writes',True),('mapping_writes',1),
                        ('old_profile_writes',1),('schema_writes',1),('action','read')):
            with self.assertRaises(ValueError):
                base.m.activate(c,dict(v.COMMAND,**{key:bad}))
        for name in (v.RUNNER,v.WRITER):
            subprocess.run(['php','-l',str(base.ROOT/name)],check=True,capture_output=True,timeout=10)
        r=subprocess.run(['php',str(base.ROOT/v.RUNNER)],capture_output=True,timeout=10)
        self.assertEqual((r.returncode,r.stdout,r.stderr),(1,b'',b'ANANEA_RETAINED_FAILED_scope\n'))

    def test_private_stage_and_reserved_replay(self):
        v=self.v
        control={v.RUNNER,v.WRITER,v.photos.APPROVED,v.photos.GUARDS,v.common.RUNNER}
        self.assertNotIn(v.photos.RUNNER,v.FILES)
        self.assertEqual(v.PROTECTED,v.photos.PROTECTED)
        self.assertNotEqual(v.FILES['v2/data/local-tv-catalog-v1.php'],v.PROTECTED['data/local-tv-catalog-v1.php'])
        runner=(base.ROOT/v.RUNNER).read_text()
        for pin in (v.SOURCE,v.DATABASE,v.EVIDENCE['photosSha256'],v.EVIDENCE['selectionSha256'],v.OPERATION):
            self.assertIn(pin,runner)
        self.assertEqual(v.PARENTS[v.photos.OPERATION+'/photos.json'],v.EVIDENCE['photosSha256'])
        with tempfile.TemporaryDirectory() as td:
            release=os.environ.get('LOCAL_ANANEA_RETAINED_SOURCE_ROOT')
            self.source=Path(release or td)
            overrides={}
            if not release:
                # The contract job has the earlier schema checkout. Substitute release files only.
                for name in set(v.FILES)-control:
                    path=self.source/name
                    path.parent.mkdir(parents=True,exist_ok=True)
                    path.write_bytes(('fixture '+name).encode())
                    overrides[name]=hashlib.sha256(path.read_bytes()).hexdigest()
            with mock.patch.object(base.m,'ananea_retained',return_value=v),mock.patch.dict(v.FILES,overrides):
                base.Tv19Content.transport_preflight(self,v.BODY,v.COMMAND,'ananea','v2/data/local-tv-catalog-v1.php')
                with mock.patch.dict(v.FILES,{v.WRITER:'f'*64}),self.assertRaisesRegex(ValueError,'source_drift'):
                    v.bundle_source(self.source)
        self.assertIn('data=execute_retained(stage)',self.c.REMOTE)
        for call in ('execute_photos(stage)','execute_link(stage)','gallery_execute(stage)'):
            self.assertNotIn(call,self.c.REMOTE)

    def test_synthetic_source_with_reviewed_gallery(self):
        release=os.environ.get('LOCAL_ANANEA_RETAINED_SOURCE_ROOT')
        source=Path(release) if release else base.SOURCE
        test=base.ROOT/'tests/anytour_ananea_retained_test.php'
        result=subprocess.run(['php','-d','allow_url_fopen=0',str(test),str(source.resolve(strict=True))],
                              capture_output=True,timeout=10)
        self.assertEqual((result.returncode,result.stdout,result.stderr),(0,b'RETAINED_SOURCE_OK\n',b''))

    def test_prior_proof_and_uncertain_outcomes(self):
        v=self.v
        proof=dict(originSha256=v.EVIDENCE['originSha256'],nextSha256=v.EVIDENCE['beforeNextSha256'],
                   canonicalSha256=v.EVIDENCE['canonicalSha256'],sourceRawSha256=v.EVIDENCE['sourceRawSha256'])
        name=v.photos.OPERATION+'/photos.json'
        for stage,writes in (('prior_proof',0),('already_ready',0),('retained_preflight',0),
                             ('transaction','unknown'),('source_commit_unknown','unknown'),
                             ('post_commit_readback_unknown',1),('receipt',1)):
            with self.subTest(stage=stage):
                raw=v.encoded(proof if stage!='prior_proof' else dict(proof,originSha256='0'*64))
                result=dict(database_writes=0,local_tv_writes=0,status='reserved')
                def stop(reason):
                    raise ValueError(reason)
                reply=subprocess.CompletedProcess([],1,b'',('ANANEA_RETAINED_FAILED_'+stage+'\n').encode())
                process=mock.Mock()
                process.run.return_value=reply
                scope=dict(private=Path('/fixture'),project=Path('/fixture'),CONTROL=self.control,result=result,
                           PARENTS={name:hashlib.sha256(raw).hexdigest()},protected=lambda:None,subprocess=process,
                           sealed_bytes=lambda *args:raw,fail=stop)
                with mock.patch.dict(vars(v),scope),self.assertRaisesRegex(ValueError,'^retained_'+stage):
                    v.execute_retained(Path('/fixture'))
                self.assertEqual(process.run.call_count,0 if stage=='prior_proof' else 1)
                self.assertEqual((result['database_writes'],result['local_tv_writes']),(writes,writes))
                if writes==0 and stage!='prior_proof':
                    self.assertEqual(result['status'],'blocked')

    def test_receipt_requires_one_next_write_only(self):
        v=self.v
        proof=dict(v.EVIDENCE,nextSha256='1'*64,backupSha256='2'*64,contentSha256='3'*64,
                   revision=2,tvRevision=3,photos=5,id=151010,ownId=7300,linksChanged=0,profileWrites=0,
                   localTvWrites=1,provenanceWrites=0,writes=1,state='ready',observedAt=1798562452,
                   triggerVisibility=True,unmodifiedImport=True,readback=True,through=1798572200,
                   status='committed_verified',operation=v.OPERATION,source=v.SOURCE,control=self.control,
                   observed=1798572210,database=v.DATABASE)
        prod={'index.php':'d'*64,'v2/index.php':None,'v2/api-v2.php':None,'v2/lead-adapter-v2.php':None}
        for patch in ({},{'readback':1},{'photos':4},{'triggerVisibility':False},{'unmodifiedImport':False},
                      {'through':1798571200},{'linksChanged':1},{'linkReceiptSha256':'f'*64},{'sourceRawSha256':'f'*64},
                      {'nextSha256':v.EVIDENCE['beforeNextSha256']},{'profileWrites':1},{'tvRevision':4},{'state':'pending'},
                      {'originSha256':'d'*64},{'observedAt':1798572100},{'extra':True},{'control':'e'*40}):
            data=dict(proof,**patch)
            result=dict(schema_version=1,operation_id=v.OPERATION,source_sha=v.SOURCE,mode=v.MODE,status='complete',
                        database_writes=1,profile_writes=0,local_tv_writes=1,provenance_writes=0,mapping_writes=0,
                        schema_writes=0,supplier_calls=0,booking_calls=0,lead_calls=0,production_before=prod,
                        production_after=prod,production_unchanged=True,retained=data,
                        retained_sha256=hashlib.sha256(v.encoded(data)).hexdigest())
            self.assertEqual(v.completed(v.COMMAND,result,self.control),not patch)
            for change in (dict(database_writes=True),dict(supplier_calls=1),dict(mapping_writes=1),
                           dict(retained_sha256='0'*64),dict(status='unknown_no_replay')):
                self.assertFalse(v.completed(v.COMMAND,dict(result,**change),self.control))


if __name__=='__main__':
    unittest.main()
