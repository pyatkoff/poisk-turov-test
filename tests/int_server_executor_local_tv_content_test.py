from __future__ import annotations
import ast
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest import mock

ROOT=Path(__file__).resolve().parents[1]
SOURCE=Path(os.environ.get('LOCAL_TV_SCHEMA_SOURCE_ROOT',str(ROOT/'local-tv-source')))
spec=importlib.util.spec_from_file_location('content_control',ROOT/'scripts/deploy/int_server_executor_local_tv_content.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class ContentControl(unittest.TestCase):
    def wrapper(self):
        s=importlib.util.spec_from_file_location('content_wrapper',ROOT/'scripts/deploy/int_server_executor_anex_secret_transport.py');w=importlib.util.module_from_spec(s);s.loader.exec_module(w);return w
    def test_exact_operations_bound_calls_and_preserve_old_parsers(self):
        c=self.wrapper().core
        for operation,action in m.OPERATIONS.items():
            cmd=c.parse_command(f'{c.PREFIX}{"a"*40} {m.MODE} {operation}')
            self.assertEqual(cmd['provider_http_calls'],200 if action=='fill' else 0)
            self.assertEqual(cmd['action'],action);self.assertEqual(cmd['old_profile_writes'],0)
            for suffix in (' 250',' --old-plan',' 101'):
                with self.assertRaises(ValueError):c.parse_command(f'{c.PREFIX}{"a"*40} {m.MODE} {operation}{suffix}')
            with self.assertRaises(ValueError):m.activate(c,dict(cmd,provider_http_calls=True))
        self.assertEqual(c.parse_command(f'{c.PREFIX}{"a"*40} local-tv-seed-v1 int-andromeda-local-tv-frontier-20261010-v1')['action'],'frontier')
    def test_exact_bundle_keeps_legacy_writers_out_and_rejects_changed_client(self):
        data,files=m.bundle_source(SOURCE);self.assertTrue(data);self.assertEqual(set(files),set(m.BUNDLE_FILES))
        self.assertNotIn('v2/data/migrate-hotel-details-v1.php',files)
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            for p in m.SOURCE_HASHES:
                f=root/p;f.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(SOURCE/p,f)
            (root/'v2/data/tourvisor-client-v1.php').write_text('unreviewed client')
            with self.assertRaisesRegex(ValueError,'reviewed_source_changed'):m.bundle_source(root)
    def test_stock_reservation_manifest_fresh_parent_and_no_replay_stay(self):
        c=self.wrapper().core;cmd=c.parse_command(f'{c.PREFIX}{"a"*40} {m.MODE} {next(iter(m.OPERATIONS))}');m.activate(c,cmd);ast.parse(c.REMOTE)
        self.assertIn("if op.exists() or op.is_symlink(): fail('operation_exists_no_replay')",c.REMOTE)
        self.assertIn('content_parent_changed',c.REMOTE);self.assertIn('content_independent_readback',c.REMOTE)
        self.assertIn("result['database_writes']=None",c.REMOTE)
        self.assertIn("mode not in ('local-tv-content-v1','reconcile',",c.REMOTE)
    def test_current_release_and_owner_are_required(self):
        c=self.wrapper().core;sha='a'*40;control='b'*40;body=f'{c.PREFIX}{sha} {m.MODE} {next(iter(m.OPERATIONS))}'
        event={'issue':{'number':4709},'comment':{'id':98,'user':{'id':226193297},'author_association':'OWNER','body':body}}
        def api(path,token):
            if path=='/issues/comments/98':return {'body':body,'user':{'id':226193297}}
            if path=='/git/ref/heads/main':return {'object':{'sha':control}}
            if path=='/git/ref/heads/release/search3-production-ready-v1':return {'object':{'sha':sha}}
            raise AssertionError(path)
        with mock.patch.object(c,'api_get',side_effect=api):self.assertEqual(c.checked_event('fake',event,control)['mode'],m.MODE)
        event['comment']['user']['id']=1
        with self.assertRaisesRegex(ValueError,'owner'):c.checked_event('fake',event,control)

@unittest.skipUnless(os.environ.get('LOCAL_TV_SCHEMA_NATIVE_CI')=='1','isolated native MySQL CI required')
class ContentNative(unittest.TestCase):
    def run_native(self,scenario):
        code=r'''
declare(strict_types=1);
define('LOCAL_TV_SCHEMA_LIBRARY_ONLY',true);define('LOCAL_TV_SEED_LIBRARY_ONLY',true);define('LOCAL_TV_CONTENT_LIBRARY_ONLY',true);
require $argv[1].'/scripts/diagnostics/local_tv_schema_v1.php';require $argv[1].'/scripts/diagnostics/local_tv_seed_v1.php';require $argv[1].'/scripts/diagnostics/local_tv_content_v1.php';require $argv[2].'/v2/data/local-tv-catalog-v1.php';
$dsn=(string)getenv('LOCAL_TV_SCHEMA_TEST_DSN');if($dsn!=='mysql:host=127.0.0.1;port=3306;charset=utf8mb4' || getenv('LOCAL_TV_SCHEMA_TEST_PASSWORD')!=='local_tv_schema_test_only')throw new RuntimeException('fixture_only');
$server=new PDO($dsn,'root','local_tv_schema_test_only',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);$name='local_tv_content_ci_'.bin2hex(random_bytes(6));$dir=$argv[4];$scenario=$argv[3];
class ContentLostAck extends PDO{public bool $loseAck=false;public function commit():bool{$r=parent::commit();if($this->loseAck)throw new RuntimeException('lost_ack');return $r;}}
try{
    $server->exec('CREATE DATABASE `'.$name.'`');$db=new ContentLostAck($dsn.';dbname='.$name,'root','local_tv_schema_test_only',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
    $db->exec(file_get_contents($argv[2].'/v2/data/migrations/20261010-local-tv-catalog.sql'));
    $db->exec('CREATE TABLE tour_price_observations(hotel_id INT,search_id INT,source VARCHAR(32),observed_at DATETIME)');$db->exec('CREATE TABLE hot_tours_current(hotel_id INT,fetched_at DATETIME)');
    $db->exec('CREATE TABLE catalog_hotel_details(hotel_id INT PRIMARY KEY,raw_json LONGTEXT,source_hash VARCHAR(64),fetched_at DATETIME,status VARCHAR(24))');
    $db->exec('CREATE TABLE anytour_hotels(id INT PRIMARY KEY,profile_json LONGTEXT,profile_sha256 VARCHAR(64),revision INT,is_active INT)');
    $db->exec('CREATE TABLE anytour_hotel_sources(anytour_hotel_id INT,namespace VARCHAR(64),external_key VARCHAR(128),acquired_via VARCHAR(64),source_json LONGTEXT,source_sha256 VARCHAR(64),first_seen_at DATETIME,last_seen_at DATETIME)');
    $db->exec("INSERT INTO anytour_hotel_sources VALUES(50,'legacy_catalog','101','manual','{}','x','2026-10-01 00:00:00','2026-10-01 00:00:00')");
    $db->exec("INSERT INTO catalog_hotel_details VALUES(102,NULL,NULL,'2026-10-10 00:00:00','not_found'),(104,NULL,NULL,'2026-10-10 00:00:00','failure'),(106,NULL,NULL,'2026-10-01 00:00:00','failure')");
    $c=new LocalTvCatalogV1($db);$c->discover(array_map(static fn($id)=>['id'=>$id],range(101,106)),'user_search','2026-10-01 00:00:00');$c->setManualFields(105,['description'=>'Manual protected description'],1);
    $scope=['pending'=>[]];foreach($db->query('SELECT * FROM local_tv_hotels ORDER BY id') as $r){$id=(int)$r['id'];$q=$db->prepare('SELECT * FROM catalog_hotel_details WHERE hotel_id=?');$q->execute([$id]);$d=$q->fetch(PDO::FETCH_ASSOC);$scope['pending'][]=['id'=>$id,'revision'=>(int)$r['revision'],'old_local_ids'=>[],'retained_reason'=>$id===103?'generic_accommodation_product':($d?'raw_missing':'cache_missing'),'retained_sha256'=>$d['source_hash']??null,'retained_fetched_at'=>$d['fetched_at']??null];}
    $before=LocalTvSeedV1::readback($db);$plan=LocalTvContentV1::plan($db,$scope,$dir,'2026-10-10 12:00:00');if($before!==LocalTvSeedV1::readback($db))throw new RuntimeException('plan_wrote');
    $calls=[];$result=null;$error=null;
    if($scenario==='target_drift')$c->discover([['id'=>777]],'user_search','2026-10-10 12:00:00');
    if($scenario==='edge_drift')$db->exec("INSERT INTO anytour_hotel_sources VALUES(51,'legacy_catalog','105','manual','{}','x','2026-10-01 00:00:00','2026-10-01 00:00:00')");
    if($scenario==='cache_drift')$db->exec("UPDATE catalog_hotel_details SET status='not_found' WHERE hotel_id=106");
    if($scenario==='lost_ack')$db->loseAck=true;
    if($scenario!=='plan'){
        mkdir($dir.'/fill',0700);
        try{$result=LocalTvContentV1::fill($db,$plan,$dir.'/fill','2026-10-10 12:00:00',static function(int $id)use(&$calls,$scenario):array{
            $calls[]=$id;if($scenario==='quota')throw new RuntimeException('Tourvisor HTTP 429 after 1 attempt(s)');
            return ['id'=>$scenario==='wrong_id' && $id===106?999:$id,'name'=>'Fixture hotel '.$id,'common'=>['description'=>'Imported description'],'images'=>array_map(static fn($n)=>'https://fixture.example.test/'.$id.'/'.$n.'.jpg',range(1,130))];
        });}catch(Throwable $e){$error=$e->getMessage();}
    }
    $db->loseAck=false;$read=LocalTvSeedV1::readback($db);$after=LocalTvSeedV1::inventory($db);
    echo LocalTvSchemaV1::json(['plan'=>LocalTvContentV1::summary($plan),'calls'=>$calls,'result'=>$result,'error'=>$error,'read'=>$read,'dto'=>$c->read([105]),'old_unchanged'=>$plan['protected_snapshots']===$after['images']]);
}finally{$server->exec('DROP DATABASE `'.$name.'`');}
'''
        with tempfile.TemporaryDirectory() as directory:
            r=subprocess.run(['php','-r',code,str(ROOT),str(SOURCE),scenario,directory],text=True,capture_output=True,timeout=30)
            self.assertEqual(r.returncode,0,r.stderr);return json.loads(r.stdout)
    def test_current_plan_excludes_all_old_edges_generic_known_absence_and_recent_failure(self):
        r=self.run_native('plan');self.assertEqual(r['plan']['eligible_ids'],[105,106]);self.assertEqual(r['calls'],[]);self.assertTrue(r['old_unchanged'])
        self.assertEqual(r['plan']['excluded'],{'known_not_found_without_new_observation':[102],'not_an_admitted_missing_source':[103],'old_legacy_edge':[101],'recent_failure':[104]})
    def test_real_fill_preserves_manual_description_full_gallery_and_old_bytes(self):
        r=self.run_native('fill');self.assertIsNone(r['error']);self.assertEqual(r['calls'],[105,106]);self.assertEqual(r['result']['filled'],2);self.assertTrue(r['old_unchanged'])
        self.assertEqual(r['dto']['items'][0]['description'],'Manual protected description');self.assertEqual(len(r['dto']['items'][0]['images']),130)
    def test_wrong_identity_cannot_be_saved(self):
        r=self.run_native('wrong_id');self.assertIsNone(r['error']);self.assertEqual(r['result']['filled'],1);self.assertEqual(r['read']['ready'],1);self.assertEqual(r['result']['state_updates'],1)
    def test_quota_stops_without_trying_remaining_ids(self):
        r=self.run_native('quota');self.assertEqual(r['calls'],[105]);self.assertTrue(r['result']['stopped']);self.assertEqual(r['result']['deferred'],1);self.assertEqual(r['read']['ready'],0)
    def test_target_and_old_edge_drift_stop_before_provider_calls(self):
        for scenario in ('target_drift','edge_drift'):
            with self.subTest(scenario=scenario):r=self.run_native(scenario);self.assertEqual(r['calls'],[]);self.assertIsNotNone(r['error'])
    def test_changed_cache_status_stops_without_requesting_that_hotel(self):
        r=self.run_native('cache_drift');self.assertEqual(r['calls'],[105]);self.assertEqual(r['error'],'content_unknown_no_replay');self.assertEqual(r['read']['ready'],1)
    def test_lost_real_commit_ack_is_unknown_with_effects_preserved_and_no_retry(self):
        r=self.run_native('lost_ack');self.assertEqual(r['error'],'content_unknown_no_replay');self.assertEqual(r['calls'],[105]);self.assertEqual(r['read']['ready'],1);self.assertTrue(r['old_unchanged'])


class Tv19Content(unittest.TestCase):
    def setUp(self):
        self.v = m.tv19()
        self.w = ContentControl().wrapper()
        self.c = self.w.core
        self.source = Path(os.environ.get('LOCAL_TV19_SOURCE_ROOT',ROOT/'local-official11-source')).resolve()
        self.env = dict(GITHUB_EVENT_NAME='workflow_dispatch',GITHUB_REF='refs/heads/main',
            GITHUB_WORKFLOW_REF=self.c.REPO+'/.github/workflows/int-server-executor.yml@refs/heads/main',
            GITHUB_REPOSITORY=self.c.REPO,GITHUB_SHA='b'*40,GITHUB_ACTOR='pyatkoff',GITHUB_TRIGGERING_ACTOR='pyatkoff',
            GITHUB_RUN_ATTEMPT='1',INT_OWNER_COMMAND=self.v.BODY)
        patch = mock.patch.dict(os.environ,self.env)
        patch.start()
        self.addCleanup(patch.stop)

    def test_owner_first_attempt_one_fixed_fill(self):
        c,v = self.c,self.v
        control = self.env['GITHUB_SHA']
        refs = {'/git/ref/heads/main':control,'/git/ref/heads/'+c.LOCAL_PROFILE_SOURCE:v.SOURCE}
        with mock.patch.object(c,'api_get',side_effect=lambda path,token: {'object':{'sha':refs[path]}}):
            cmd = c.checked_event('token',{},control)
            self.assertEqual(cmd,v.COMMAND)
            refs['/git/ref/heads/'+c.LOCAL_PROFILE_SOURCE] = 'a'*40
            with self.assertRaises(ValueError):
                c.checked_event('token',{},control)
        self.assertEqual((cmd['mode'],cmd['action'],cmd['provider_http_calls']),('local-tv-content-v1','fill',19))
        for key in self.env:
            if key != 'GITHUB_SHA':
                with mock.patch.dict(os.environ,{key:'2'}),self.assertRaises(ValueError):
                    c.parse_command(v.BODY)
        for body in (v.BODY+' 1',v.BODY+'\n',v.BODY.replace(v.SOURCE,'d'*40),
                     v.BODY.replace(v.MODE,'install-runtime'),v.BODY+' 4307'):
            with mock.patch.dict(os.environ,{'INT_OWNER_COMMAND':body}),self.assertRaises(ValueError):
                c.parse_command(body)
        for patch in (dict(provider_http_calls=20),dict(mapping_writes=False),dict(ids=[78106])):
            with self.assertRaises(ValueError):
                m.activate(c,dict(cmd,**patch))

    def test_remaining_is_bound_to_one_separate_operation_and_untouched_ids(self):
        import hashlib
        v,c = self.v,self.c
        self.assertEqual(len(v.REMAINING_IDS),11)
        self.assertEqual(v.IDS[8:],v.REMAINING_IDS)
        with mock.patch.dict(os.environ,{'INT_OWNER_COMMAND':v.REMAINING_BODY}):
            cmd = c.parse_command(v.REMAINING_BODY)
            self.assertEqual(cmd,dict(v.COMMAND,operation_id=v.REMAINING,provider_http_calls=11))
            self.assertEqual(cmd['action'],'fill')
            for bad in (dict(provider_http_calls=19),dict(operation_id=v.OPERATION),dict(ids=[167580])):
                with self.assertRaises(ValueError):
                    m.activate(c,dict(cmd,**bad))
            with mock.patch.dict(os.environ,{'GITHUB_RUN_ATTEMPT':'2'}),self.assertRaises(ValueError):
                c.parse_command(v.REMAINING_BODY)
            m.activate(c,cmd)
            self.assertIn('tv11_parent(private / OPERATION, PARENT_SHA)',c.REMOTE)
            self.assertIn(v.REMAINING,c.REMOTE)
        with tempfile.TemporaryDirectory() as td:
            root = Path(td).resolve()
            rows = [dict(id=i,attempted=n<8,outcome='http_404' if n<8 else 'deferred') for n,i in enumerate(v.IDS)]
            receipt = dict(operation_id=v.OPERATION,source_sha=v.SOURCE,status='complete',supplier_calls=8,
                           database_writes=3,tv19=dict(rows=rows,stop='three_errors'))
            def save():
                raw = json.dumps(receipt,sort_keys=True,separators=(',',':')).encode()
                path = root/'result.json'
                path.write_bytes(raw)
                path.chmod(0o600)
                return hashlib.sha256(raw).hexdigest()
            digest = save()
            (root/'167580-started.json').touch()
            v.tv11_parent(root,digest)
            with self.assertRaisesRegex(ValueError,'parent_drift'):
                v.tv11_parent(root,v.PARENT_SHA)
            rows[-1]['attempted'] = True
            with self.assertRaisesRegex(ValueError,'parent_scope'):
                v.tv11_parent(root,save())
            rows[-1]['attempted'] = False
            (root/'4394045-started.json').touch()
            with self.assertRaisesRegex(ValueError,'prior_attempt'):
                v.tv11_parent(root,save())

    def test_tail_requires_both_receipts_and_unconsumed_ids(self):
        import hashlib
        v,c = self.v,self.c
        self.assertEqual(v.TAIL_IDS, (4363076,4363097,4363394,4364867,4364870,4364891,4393382,4394045))
        self.assertEqual(v.TAIL_IDS, v.REMAINING_IDS[3:])
        self.assertEqual(v.TAIL_IDS, v.IDS[11:])
        self.assertEqual(set(v.KEYS), m.FIXED_FILLS)
        with mock.patch.dict(os.environ, {'INT_OWNER_COMMAND':v.TAIL_BODY}):
            cmd = c.parse_command(v.TAIL_BODY)
            self.assertEqual(cmd, dict(v.COMMAND,operation_id=v.TAIL,provider_http_calls=8))
            for bad in (dict(provider_http_calls=11),dict(operation_id=v.REMAINING),dict(ids=[167580])):
                with self.assertRaises(ValueError):
                    m.activate(c,dict(cmd,**bad))
            for bad in (dict(GITHUB_RUN_ATTEMPT='2'),dict(GITHUB_EVENT_NAME='issue_comment'),
                        dict(GITHUB_ACTOR='other'),dict(GITHUB_TRIGGERING_ACTOR='other'),
                        dict(INT_OWNER_COMMAND=v.REMAINING_BODY)):
                with mock.patch.dict(os.environ,bad),self.assertRaises(ValueError):
                    c.parse_command(v.TAIL_BODY)
            m.activate(c,cmd)
            self.assertIn('tv11_parent(private / OPERATION, PARENT_SHA)',c.REMOTE)
            self.assertIn('tv8_parent(private / REMAINING, TAIL_PARENT_SHA)',c.REMOTE)
        with tempfile.TemporaryDirectory() as td:
            root = Path(td).resolve()
            def save(rows):
                receipt = dict(operation_id=v.REMAINING,source_sha=v.SOURCE,status='complete',supplier_calls=3,
                    database_writes=0,tv11=dict(rows=rows,stop='three_errors',operation=v.REMAINING,parentSha=v.PARENT_SHA))
                path = root/'result.json'
                raw = json.dumps(receipt,sort_keys=True,separators=(',',':')).encode()
                path.write_bytes(raw)
                path.chmod(0o600)
                return hashlib.sha256(raw).hexdigest()
            rows = [dict(id=i,attempted=n<3,outcome='http_404' if n<3 else 'deferred')
                    for n,i in enumerate(v.REMAINING_IDS)]
            digest = save(rows)
            (root/'4235327-started.json').touch()
            v.tv8_parent(root,digest)
            for suffix in ('started','result','response'):
                marker = root/('4363076-'+suffix+'.json')
                marker.symlink_to(root/'absent')
                with self.assertRaisesRegex(ValueError,'prior_attempt'):
                    v.tv8_parent(root,digest)
                marker.unlink()
            with self.assertRaisesRegex(ValueError,'parent_drift'):
                v.tv8_parent(root,v.TAIL_PARENT_SHA)
            for bad in (rows[:-1],list(reversed(rows)),rows[:3]+[dict(rows[3],attempted=True)]+rows[4:],
                        [dict(rows[0],outcome='http_429')]+rows[1:]):
                with self.assertRaisesRegex(ValueError,'parent_scope'):
                    v.tv8_parent(root,save(bad))

    def test_cover3_dispatch_and_sealed_transport(self):
        v, c = m.cover3(), self.c
        with mock.patch.dict(os.environ, {'INT_OWNER_COMMAND':v.BODY}):
            refs = {'/git/ref/heads/main': self.env['GITHUB_SHA'],
                    '/git/ref/heads/'+c.LOCAL_PROFILE_SOURCE: v.SOURCE}
            with mock.patch.object(c,'api_get',side_effect=lambda path,token: {'object':{'sha':refs[path]}}):
                self.assertEqual(c.checked_event('token',{},self.env['GITHUB_SHA']), v.COMMAND)
                refs['/git/ref/heads/'+c.LOCAL_PROFILE_SOURCE]='c'*40
                with self.assertRaises(ValueError):
                    c.checked_event('token',{},self.env['GITHUB_SHA'])
            for k in ('GITHUB_ACTOR','GITHUB_TRIGGERING_ACTOR','GITHUB_RUN_ATTEMPT','GITHUB_REF',
                      'GITHUB_WORKFLOW_REF','GITHUB_EVENT_NAME','INT_OWNER_COMMAND'):
                with mock.patch.dict(os.environ,{k:'2'}),self.assertRaises(ValueError):
                    c.parse_command(v.BODY)
            for patch in (dict(provider_http_calls=4),dict(mapping_writes=False),dict(ids=[151010])):
                with self.assertRaises(ValueError):
                    m.activate(c,dict(v.COMMAND,**patch))
            self.source = SOURCE
            self.transport_preflight(v.BODY,v.COMMAND,'cover3')

    def test_cover3_receipt_fails_closed(self):
        import copy
        v, control = m.cover3(), self.env['GITHUB_SHA']
        runtime = {name: '4'*64 for name in ('price-observer-v1.php','local-tv-catalog-v1.php','migrate-hotel-media-v1.php')}
        data = dict(operation=v.OPERATION, source=v.SOURCE, control=control, database=v.DATABASE, observed=100,
                    runtimeBefore=runtime, runtimeAfter=runtime,
                    writes=0, importAllowed=False, scope=[dict(id=k, state='eligible', stable=True) for k in v.IDENTITY],
                    native=dict(attempted=3, stop=None, rows=[
                        dict(id=k, observedAt=99, rawSha256='1'*64, nameSha256=name, countryId=1, regionId=region,
                             attempted=True, outcome='verified', photos=[f'https://static.tourvisor.ru/hotel_pics/main400/{k}.jpg'])
                        for k,(region,name) in v.IDENTITY.items()]))
        production = {'index.php':'d'*64,'v2/index.php':None,'v2/api-v2.php':None,'v2/lead-adapter-v2.php':None}
        result = dict(schema_version=1, operation_id=v.OPERATION, source_sha=v.SOURCE, mode=v.MODE,
                      status='complete', database_writes=0, supplier_calls=3, profile_writes=0,
                      mapping_writes=0, schema_writes=0, booking_calls=0, lead_calls=0, cover3_native=data,
                      production_before=production, production_after=production, production_unchanged=True)
        self.assertTrue(v.completed(v.COMMAND,result,control))
        for change in (dict(id=151010),dict(countryId=True),dict(regionId=6),dict(outcome='changed'),
                       dict(nameSha256='a'*64),dict(arbitrary='data'),dict(observedAt=101),
                       dict(photos=['https://static.tourvisor.ru/hotel_pics/main400/151010.jpg']),
                       dict(photos=['https://static.tourvisor.ru/hotel_pics/reg-400/6.jpg']),
                       dict(photos=['https://static.tourvisor.ru/hotel_pics/verybig/1/shores-fantazia-77079334.jpg']),
                       dict(photos=['https://static.tourvisor.ru/hotel_pics/verybig/1/test.jpg?secret']),
                       dict(photos=['https://example.com/hotel_pics/main400/151784.jpg'])):
            bad = copy.deepcopy(result)
            bad['cover3_native']['native']['rows'][0].update(change)
            self.assertFalse(v.completed(v.COMMAND,bad,control))
        self.assertFalse(v.completed(v.COMMAND,dict(result, supplier_calls=4),control))
        self.assertFalse(v.completed(v.COMMAND,dict(result, database_writes=False),control))
        data['scope'][-1]['state']='cooldown'
        self.assertFalse(v.completed(v.COMMAND,result,control))
        data['native']['rows'].pop()
        data['native']['attempted']=result['supplier_calls']=2
        self.assertTrue(v.completed(v.COMMAND,result,control))
        data['native']['rows'][0].update(outcome='http_429',photos=[],rawSha256=None,
                                         nameSha256=None,countryId=None,regionId=None)
        data['native']['stop']='provider_stop'
        self.assertFalse(v.completed(v.COMMAND,result,control))
        data['native']['rows'][1].update(outcome='deferred',photos=[],rawSha256=None,
                                         nameSha256=None,countryId=None,regionId=None,observedAt=None,attempted=False)
        data['native']['attempted']=result['supplier_calls']=1
        self.assertTrue(v.completed(v.COMMAND,result,control))

    @unittest.skipUnless(os.environ.get('LOCAL_TV_SCHEMA_TEST_DSN'),'native MySQL required')
    def test_cover3_native_offline(self):
        for suffix,expected in [('acquire','COVER3_ACQUIRE_OK'),('native','COVER3_NATIVE_OFFLINE_OK')]:
            r = subprocess.run(['php','-d','disable_functions=curl_exec,curl_multi_exec','-d','allow_url_fopen=0',
                                str(ROOT/f'tests/anytour_cover3_{suffix}_test.php'),str(SOURCE)],
                               text=True,capture_output=True,timeout=60)
            self.assertEqual((r.returncode,r.stderr),(0,''),r.stderr)
            self.assertIn(expected,r.stdout)

    def test_real_transport_preflight_and_no_replay(self):
        self.transport_preflight(self.v.BODY,self.v.COMMAND)

    def test_tail_transport_preflight_and_no_replay(self):
        with mock.patch.dict(os.environ,{'INT_OWNER_COMMAND':self.v.TAIL_BODY}):
            self.transport_preflight(self.v.TAIL_BODY,self.v.TAIL_COMMAND)

    def transport_preflight(self,body,command,prefix='tv19',tamper='v2/data/tourvisor-client-v1.php'):
        import base64, hashlib, sys, zlib
        v,c = self.v,self.c
        m.activate(c,c.parse_command(body))
        self.assertLess(len(base64.b64encode(zlib.compress(c.REMOTE.encode(),9))) + 100,65536)
        archive, files = c.bundle_source(self.source)
        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            site = home/'www/anytoour.ru'
            (site/'_preview/search3-anex-candidate').mkdir(parents=True)
            (site/'index.php').write_text('fixture')
            (site/'config.php').write_text('PRIVATE')
            op = home/'.anytoour-int-executor'/command['operation_id']
            fixture = home/'fixture.tar.gz'
            fixture.write_bytes(archive)
            path = '/tmp/'+command['operation_id']+'-'+hashlib.sha256(archive).hexdigest()[:16]+'.tar.gz'
            manifest = hashlib.sha256(json.dumps(files,sort_keys=True,separators=(',',':')).encode()).hexdigest()
            payload = dict(command,archive=path,manifest_sha256=manifest,local_tv_content_control_sha='b'*40)
            script = home/'remote.py'
            script.write_text(c.REMOTE.replace("archive=pathlib.Path(payload['archive'])",'archive=pathlib.Path('+repr(str(fixture))+')'))
            def execute(values):
                p = subprocess.run([sys.executable,str(script)],input=json.dumps(values),text=True,capture_output=True,
                                   env={'HOME':td,'PATH':os.environ['PATH']},check=True,timeout=15)
                self.assertEqual(p.stderr,'')
                self.assertNotIn('PRIVATE',p.stdout)
                return json.loads(p.stdout)
            self.assertEqual(execute(dict(payload,provider_http_calls=20))['reason'],prefix+'_payload')
            self.assertFalse(op.exists())
            self.assertEqual(execute(payload)['reason'],prefix+'_protected_drift')
            before = (op/'result.json').read_bytes()
            self.assertEqual(execute(payload)['reason'],'operation_exists_no_replay')
            self.assertEqual((op/'result.json').read_bytes(),before)
            (op/'source'/tamper).write_text('unreviewed')
            with self.assertRaisesRegex(ValueError,'source_drift'):
                c.bundle_source(op/'source')

    @unittest.skipUnless(os.environ.get('LOCAL_TV_SCHEMA_TEST_DSN'),'native MySQL required')
    def test_native_facts_match_and_acquisition(self):
        import copy
        v = self.v
        def native(task):
            prefix = 'anytour_tv11_' if task in ('observed','native_read') else 'anytour_tv19_'
            with tempfile.TemporaryDirectory() as directory:
                r = subprocess.run(['php',str(ROOT/'tests'/(prefix+task+'_test.php')),str(self.source),directory],
                                   text=True,capture_output=True,timeout=60)
                self.assertEqual((r.returncode,r.stderr),(0,''),r.stderr)
                return r.stdout
        self.assertIn('TV19 facts checks',native('facts'))
        self.assertIn('TV19_MATCH_EVIDENCE_OK',native('match_evidence'))
        scenarios = [json.loads(s) for s in native('acquire').splitlines()]
        self.assertEqual(len(scenarios),8)
        self.assertIn('TV11 observed checks',native('observed'))
        self.assertIn('ANYTOUR_TV11_NATIVE_READ_OK',native('native_read'))
        control = self.env['GITHUB_SHA']
        pair = [dict(tvId=i,catalog=None,local=None,fetchedAt=None,legacyOwnId=None,aliasOwnId=None,reverseOwnIds=[],
                     targets=[],identities=[],decisions=[],mappings=[],exclusions=[],conflict=False) for i in (167580,78106)]
        prod = {'index.php':'a'*64,'v2/index.php':None,'v2/api-v2.php':None,'v2/lead-adapter-v2.php':None}
        for data in scenarios[6:]:
            data.update(parentSha=v.TAIL_PARENT_SHA,operation=v.TAIL,source=v.SOURCE,control=control,
                        database=v.DATABASE,observed=1)
            terminal = dict(schema_version=1,operation_id=v.TAIL,source_sha=v.SOURCE,mode=v.MODE,status='complete',
                            database_writes=data['writes'],supplier_calls=data['attempted'],profile_writes=0,
                            mapping_writes=0,schema_writes=0,booking_calls=0,lead_calls=0,tv8=data,
                            production_before=prod,production_after=prod,production_unchanged=True)
            self.assertTrue(v.completed(v.TAIL_COMMAND,terminal,control))
            self.assertFalse(v.completed(v.REMAINING_COMMAND,terminal,control))
            for patch in (dict(parentSha=v.PARENT_SHA),dict(attempted=9),dict(discovery=[]),dict(rows=data['rows'][1:])):
                self.assertFalse(v.completed(v.TAIL_COMMAND,dict(terminal,tv8=dict(data,**patch)),control))
            broken = copy.deepcopy(terminal)
            broken['tv8']['rows'][0]['id'] = 4235327
            self.assertFalse(v.completed(v.TAIL_COMMAND,broken,control))
        for data in scenarios[4:6]:
            evidence = [dict(id=i,rows=0,keys=0,conflicts=0,otherTvIds=[],available=False) for i in v.NATIVE_IDS]
            data.update(native=evidence,parentSha=v.PARENT_SHA,operation=v.REMAINING,source=v.SOURCE,control=control,
                        database=v.DATABASE,observed=1)
            terminal = dict(schema_version=1,operation_id=v.REMAINING,source_sha=v.SOURCE,mode=v.MODE,status='complete',
                            database_writes=data['writes'],supplier_calls=data['attempted'],profile_writes=0,
                            mapping_writes=0,schema_writes=0,booking_calls=0,lead_calls=0,tv11=data,
                            production_before=prod,production_after=prod,production_unchanged=True)
            self.assertTrue(v.completed(v.REMAINING_COMMAND,terminal,control))
            self.assertFalse(v.completed(v.COMMAND,terminal,control))
            for patch in (dict(parentSha='fake'),dict(attempted=12),dict(native=[]),dict(writes=0)):
                self.assertFalse(v.completed(v.REMAINING_COMMAND,dict(terminal,tv11=dict(data,**patch)),control))
            if data['discovery']:
                broken = copy.deepcopy(terminal)
                broken['tv11']['discovery'][0]['name']='https://example.test/invalid'
                self.assertFalse(v.completed(v.REMAINING_COMMAND,broken,control))
        for data in scenarios[:4]:
            data.update(pair=pair,operation=v.OPERATION,source=v.SOURCE,control=control,database=v.DATABASE,observed=1)
            result = dict(schema_version=1,operation_id=v.OPERATION,source_sha=v.SOURCE,mode=v.MODE,status='complete',
                          database_writes=data['writes'],supplier_calls=data['attempted'],profile_writes=0,
                          mapping_writes=0,schema_writes=0,booking_calls=0,lead_calls=0,tv19=data,
                          production_before=prod,production_after=prod,production_unchanged=True)
            self.assertTrue(v.completed(v.COMMAND,result,control))
            for patch in (dict(id=4307),dict(fields=['images']),dict(rawSha='PRIVATE'),dict(extra=1)):
                broken = copy.deepcopy(result)
                broken['tv19']['rows'][0].update(patch)
                self.assertFalse(v.completed(v.COMMAND,broken,control))
            self.assertFalse(v.completed(v.COMMAND,dict(result,supplier_calls=20),control))


class GalleryContent(unittest.TestCase):
    """Two independent operations, each reserved once, with an exact private handoff."""

    def setUp(self):
        self.v = m.gallery()
        wrapper = ContentControl().wrapper()
        self.core = wrapper.core
        self.root = ROOT
        self.control = 'b'*40
        self.review = '1'*64
        self.commit = dict(self.v.COMMAND,review_sha256=self.review)
        self.body = self.v.BODY+' '+self.review
        env = dict(GITHUB_EVENT_NAME='workflow_dispatch', GITHUB_REF='refs/heads/main',
                   GITHUB_WORKFLOW_REF=self.core.REPO+'/.github/workflows/int-server-executor.yml@refs/heads/main',
                   GITHUB_REPOSITORY=self.core.REPO, GITHUB_SHA=self.control, GITHUB_ACTOR='pyatkoff',
                   GITHUB_TRIGGERING_ACTOR='pyatkoff', GITHUB_RUN_ATTEMPT='1', INT_OWNER_COMMAND=self.body)
        patch = mock.patch.dict(os.environ, env)
        patch.start()
        self.addCleanup(patch.stop)

    def test_reconcile_and_commit_owner_and_release_only(self):
        c, v = self.core, self.v
        self.assertEqual(v.PARENT, m.cover3().OPERATION)
        self.assertEqual(v.PREVIOUS, 'int-andromeda-local-cover3-gallery-20261229-v1')
        self.assertEqual(v.PREVIOUS_SHA,'e0565f218ff74cbc1d4a205bb2623c906d45a226a80bb22e4c836fcba127a634')
        self.assertEqual(v.OPERATION_CHECK, 'int-andromeda-local-gallery-reconcile-20261229-v1')
        self.assertEqual(v.OPERATION, 'int-andromeda-local-gallery-plan-commit-20261229-v1')
        self.assertEqual(v.COMMAND, dict(operation_id=v.OPERATION, source_sha=v.SOURCE, mode=m.MODE,
            action='apply', old_profile_writes=2, provider_http_calls=0, mapping_writes=0, schema_writes=0))
        self.assertEqual(v.COMMAND_CHECK,dict(v.COMMAND,operation_id=v.OPERATION_CHECK,action='read',old_profile_writes=0))
        for body, cmd in ((self.body,self.commit),(v.BODY_CHECK,v.COMMAND_CHECK)):
            refs = {'/git/ref/heads/main':self.control, '/git/ref/heads/'+c.LOCAL_PROFILE_SOURCE:v.SOURCE}
            with mock.patch.dict(os.environ,INT_OWNER_COMMAND=body), \
                 mock.patch.object(c,'api_get',side_effect=lambda path,token: {'object':{'sha':refs[path]}}):
                self.assertEqual(c.checked_event('token',{},self.control),cmd)
                refs['/git/ref/heads/'+c.LOCAL_PROFILE_SOURCE] = m.cover3().SOURCE
                with self.assertRaises(ValueError):
                    c.checked_event('token',{},self.control)
                for key in ('GITHUB_ACTOR','GITHUB_TRIGGERING_ACTOR','GITHUB_RUN_ATTEMPT','GITHUB_REF',
                            'GITHUB_WORKFLOW_REF','GITHUB_EVENT_NAME','GITHUB_REPOSITORY','INT_OWNER_COMMAND'):
                    with mock.patch.dict(os.environ,{key:'2'}), self.assertRaises(ValueError):
                        c.parse_command(body)
                for patch in (dict(provider_http_calls=1),dict(mapping_writes=False),dict(action='fill'),
                              dict(review_sha256='d'*64),dict(old_profile_writes=3),dict(ids=[151010])):
                    with self.assertRaises(ValueError):
                        m.activate(c,dict(cmd,**patch))
        for body in (v.BODY,v.BODY+' 151010',self.body+'\n',self.body.replace(v.SOURCE,'e'*40),
                     self.body.replace(m.MODE,'local-tv-seed-v1'),v.BODY+' '+v.PARENT,
                     v.BODY_CHECK+' '+self.review,v.BODY.replace(v.OPERATION,v.PREVIOUS),
                     v.BODY+'  '+self.review,v.BODY+' '+'B'*64,self.body+'0',self.body[:-1]):
            with mock.patch.dict(os.environ,INT_OWNER_COMMAND=body), self.assertRaises(ValueError):
                c.parse_command(body)
        with self.assertRaises(ValueError):
            m.activate(c,v.COMMAND)

    def test_gallery_manifest_and_release_binding(self):
        import hashlib, io, tarfile
        v = self.v
        release = {'v2/data/'+n+'-v1.php' for n in (
            'anytour-profile-enrichment','anytour-profile-content-sync','anytour-profile-official-review',
            'anytour-canonical-catalog','hotel-presentation-read','hotel-details','local-tv-catalog')}
        self.assertEqual(set(v.FILES), release | {v.RUNNER,v.APPROVED,'scripts/catalog/anytour_cover3_current_read.php',
                                                  'scripts/catalog/anytour_cover3_acquire.php'})
        for path,sha in v.FILES.items():
            self.assertRegex(sha, r'^[0-9a-f]{64}$')
            if path not in release:
                self.assertEqual(hashlib.sha256((self.root/path).read_bytes()).hexdigest(),sha)
        raw = (self.root/v.APPROVED).read_bytes()
        v.check_approved(raw)
        doc = json.loads(raw)
        doc['targets'][0]['coverReview']['nativeGallery']['images'][0]['url'] = 'https://fixture.invalid/changed.jpg'
        with self.assertRaisesRegex(ValueError,'gallery_approval_mismatch'):
            v.check_approved(json.dumps(doc).encode())
        # CI has only a historical LOCAL checkout. It must not pass as the new release.
        with self.assertRaises(ValueError):
            v.bundle_source(SOURCE)
        actual = os.environ.get('LOCAL_GALLERY_SOURCE_ROOT')
        if actual:
            archive,files = v.bundle_source(actual)
            self.assertEqual(files,v.FILES)
            with tarfile.open(fileobj=io.BytesIO(archive),mode='r:gz') as tar:
                self.assertEqual(set(tar.getnames()),set(files)|{'manifest.json'})
                for f,sha in files.items():
                    self.assertEqual(hashlib.sha256(tar.extractfile(f).read()).hexdigest(),sha)

    def test_gallery_exact_approval_and_regional_exception(self):
        v = self.v
        raw = (self.root/v.APPROVED).read_bytes()
        for i,expected in enumerate((False,True)):
            review = json.loads(raw)['targets'][i]['coverReview']
            self.assertIs(review['replaceRegional'],expected)
            for depth,edit in (
                    (0,dict(fields=['images','primaryImage','description'])),(0,dict(localHotelId=151010)),
                    (0,dict(anytourHotelId=7300)),(0,dict(extra='PRIVATE')),
                    (1,dict(replaceRegional=not expected)),(1,dict(replaceRegional=int(expected))),
                    (1,dict(beforeSha256='0'*64)),(1,dict(savedSha256='0'*64)),(1,dict(photoSha256='0'*64)),
                    (2,dict(rawSha256='0'*64)),(2,dict(observedAt=1798562451.0)),(2,dict(observedAt=1798562452)),
                    (3,dict(sha256='bad')),(3,dict(extra='PRIVATE')),(3,dict(url='https://example.test/region.jpg'))):
                doc = json.loads(raw)
                row = doc['targets'][i]
                gallery = row['coverReview']['nativeGallery']
                (row,row['coverReview'],gallery,gallery['images'][0])[depth].update(edit)
                with self.assertRaisesRegex(ValueError,'gallery_approval_mismatch'):
                    v.check_approved(json.dumps(doc).encode())

    def test_gallery_reserved_on_first_failure_no_replay(self):
        import base64, hashlib, sys, zlib
        c, v = self.core, self.v
        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            site = home/'www/anytoour.ru'
            (site/'_preview/search3-anex-candidate').mkdir(parents=True)
            (site/'index.php').write_text('fixture')
            (site/'config.php').write_text('PRIVATE')
            (site/'data').mkdir()
            (site/'data/db-v1.php').write_text('test database marker')
            private = home/'.anytoour-int-executor'
            parent = private/v.PARENT
            parent.mkdir(parents=True,mode=0o700)
            (parent/'result.json').write_text('invalid native receipt')
            (parent/'result.json').chmod(0o600)
            op = private/v.OPERATION
            # Exercise the real transport up to the bad parent using only inert fixture bytes.
            release = home/'release'
            (release/'v2/data').mkdir(parents=True)
            fixture_files = v.FILES.copy()
            for f in fixture_files:
                if f.startswith('v2/'):
                    (release/f).write_bytes(f.encode())
                    fixture_files[f] = hashlib.sha256(f.encode()).hexdigest()
            protected = {f:hashlib.sha256((site/f).read_bytes()).hexdigest() for f in v.PROTECTED}
            with mock.patch.object(m,'gallery',return_value=v), mock.patch.object(v,'FILES',fixture_files), \
                 mock.patch.object(v,'PROTECTED',protected):
                m.activate(c,c.parse_command(self.body))
                self.assertLess(len(base64.b64encode(zlib.compress(c.REMOTE.encode(),9))) + 100,65536)
                self.assertIn('curl_exec,curl_multi_exec',c.REMOTE)
                self.assertIn('allow_url_fopen=0',c.REMOTE)
                archive, files = c.bundle_source(release)
                test_file = release/'v2/data/anytour-profile-enrichment-v1.php'
                test_file.write_text('unreviewed')
                with self.assertRaisesRegex(ValueError,'gallery_source_drift'):
                    c.bundle_source(release)
            fixture = home/'fixture.tar.gz'
            fixture.write_bytes(archive)
            path = '/tmp/'+v.OPERATION+'-'+hashlib.sha256(archive).hexdigest()[:16]+'.tar.gz'
            manifest = hashlib.sha256(json.dumps(files,sort_keys=True,separators=(',',':')).encode()).hexdigest()
            payload = dict(self.commit,archive=path,manifest_sha256=manifest,local_tv_content_control_sha=self.control)
            script = home/'remote.py'
            script.write_text(c.REMOTE.replace("archive=pathlib.Path(payload['archive'])",'archive=pathlib.Path('+repr(str(fixture))+')'))

            def execute(values):
                p = subprocess.run([sys.executable,str(script)],input=json.dumps(values),text=True,capture_output=True,
                                   env={'HOME':td,'PATH':os.environ['PATH']},check=True,timeout=15)
                self.assertEqual(p.stderr,'')
                self.assertNotIn('PRIVATE',p.stdout)
                return json.loads(p.stdout)

            for edit in (dict(provider_http_calls=False),dict(mapping_writes=1),dict(action='fill')):
                self.assertEqual(execute(dict(payload,**edit))['reason'],'gallery_payload')
                self.assertFalse(op.exists())
            self.assertEqual(execute(payload)['reason'],'gallery_parent_drift')
            before = (op/'result.json').read_bytes()
            self.assertEqual(execute(payload)['reason'],'operation_exists_no_replay')
            self.assertEqual((op/'result.json').read_bytes(),before)
            self.assertEqual((parent/'result.json').read_text(),'invalid native receipt')

    def terminal(self, reading=False):
        import hashlib
        v = self.v
        self.assertEqual([(i,t[0]) for i,t in v.TARGETS.items()],[(151784,15847),(162300,4286)])
        rows = [dict(id=tv,ownId=own,revision=rev,tvRevision=tvrev,rawSha256=raw,count=count,
                     mediaSha256=media,profileSha256=str(n+1)*64,readback=True)
                for n,(tv,(own,rev,tvrev,raw,count,media)) in enumerate(v.TARGETS.items())]
        if reading:
            for row in rows:
                row.update(revision=row['revision']-1,tvRevision=row['tvRevision']-1,
                           profileSha256=v.PROFILE_BEFORE[row['id']])
        op = v.OPERATION_CHECK if reading else v.OPERATION
        n = 0 if reading else len(v.TARGETS)
        data = dict(operation=op,source=v.SOURCE,control=self.control,database=v.DATABASE,observed=1798563000,
                    through=1798562999,previousBackup=False,snapshotSha256='c'*64,
                    planSha256='e'*64,writes=3*n,rows=rows,
                    matchEvidence=dict(id=151010,ownId=7300,canonicalE7=[272567326,338318095],nativeE7=None,
                        rawSha256='43b94b22ac84bc77450eec2920ca3b400a9bad553c0136e209f8aa77b9d00575',importAllowed=False))
        production = {'index.php':'d'*64,'v2/index.php':None,'v2/api-v2.php':None,'v2/lead-adapter-v2.php':None}
        result = dict(schema_version=1,operation_id=op,source_sha=v.SOURCE,mode=v.MODE,status='complete',
                      database_writes=3*n,supplier_calls=0,profile_writes=n,provenance_writes=n,local_tv_writes=n,
                      gallery_sha256=hashlib.sha256(v.gallery_encoded(data)).hexdigest(),
                      mapping_writes=0,schema_writes=0,booking_calls=0,lead_calls=0,gallery=data,
                      production_before=production,production_after=production,production_unchanged=True)
        if not reading:
            result['review_sha256'] = self.review
        return result

    def test_gallery_strict_two_readbacks(self):
        import copy
        v = self.v
        result = self.terminal()
        data = result['gallery']
        rows = data['rows']
        self.assertTrue(v.completed(self.commit,result,self.control))
        self.assertFalse(v.completed(v.COMMAND,result,self.control))
        self.assertFalse(v.completed(v.COMMAND_CHECK,result,self.control))
        for edit in (dict(id=162300),dict(ownId=4286),dict(rawSha256='0'*64),dict(importAllowed=True),
                     dict(nativeE7=[0,0]),dict(nativeE7=[True,340000000]),dict(nativeE7='PRIVATE'),
                     dict(canonicalE7=[272567320,338318095]),dict(address='PRIVATE')):
            bad = copy.deepcopy(result)
            bad['gallery']['matchEvidence'].update(edit)
            self.assertFalse(v.completed(self.commit,bad,self.control))
        for edit in (dict(id=151010),dict(ownId=7300),dict(revision=1),dict(tvRevision=3),dict(count=0),
                     dict(readback=1),dict(mediaSha256='0'*64),dict(rawSha256='1'*64),dict(raw='PRIVATE'),
                     dict(profileSha256='https://example.test/private'),dict(count=True)):
            bad = copy.deepcopy(result)
            bad['gallery']['rows'][0].update(edit)
            self.assertFalse(v.completed(self.commit,bad,self.control))
        for edit in (dict(writes=7),dict(planSha256='bad'),dict(rows=rows[:1]),dict(rows=rows[::-1]),
                     dict(control='a'*40),dict(operation=v.PARENT),dict(extra='PRIVATE'),
                     dict(snapshotSha256='bad'),dict(through=data['observed']+1),dict(previousBackup=1)):
            self.assertFalse(v.completed(self.commit,dict(result,gallery=dict(data,**edit)),self.control))
        for edit in (dict(supplier_calls=1),dict(mapping_writes=False),dict(database_writes=0),
                     dict(profile_writes=0),dict(production_after={}),dict(status='unknown_no_replay'),
                     dict(review_sha256='0'*64),dict(gallery_sha256=self.review),dict(gallery_sha256='bad')):
            self.assertFalse(v.completed(self.commit,dict(result,**edit),self.control))

    def test_gallery_read_terminal_rejects_effects_and_changes(self):
        import copy, hashlib
        v = self.v
        terminal = self.terminal(True)
        check = lambda result: v.completed(v.COMMAND_CHECK,result,self.control)
        self.assertTrue(check(terminal))
        self.assertFalse(v.completed(self.commit,terminal,self.control))
        for edit in (dict(database_writes=1),dict(local_tv_writes=2),dict(provenance_writes=2),
                     dict(review_sha256=self.review),dict(gallery_sha256='a'*64)):
            self.assertFalse(check(dict(terminal,**edit)))
        for edit in (dict(revision=3),dict(tvRevision=4),dict(profileSha256='f'*64),dict(count=0)):
            bad = copy.deepcopy(terminal)
            bad['gallery']['rows'][0].update(edit)
            bad['gallery_sha256'] = hashlib.sha256(v.gallery_encoded(bad['gallery'])).hexdigest()
            self.assertFalse(check(bad))

    def test_gallery_private_handoff_before_php_and_timeout_redaction(self):
        import hashlib
        v = self.v
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            def store(path, raw):
                path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
                path.write_bytes(raw)
                path.chmod(0o600)
                return hashlib.sha256(raw).hexdigest()
            def encode(obj):
                return json.dumps(obj,sort_keys=True,separators=(',',':')).encode()

            read = self.terminal(True)
            commit = self.terminal()
            checkdir, commitdir = root/v.OPERATION_CHECK, root/v.OPERATION
            original = store(root/v.PARENT/'result.json',b'native')
            previous = store(root/v.PREVIOUS/'result.json',b'previous')
            php = mock.Mock()
            now = 1798563000
            scope = dict(private=root, project=root, op=checkdir, operation=v.OPERATION_CHECK,
                reservation={'reserved_at':now-1}, before=read['production_before'], time=mock.Mock(time=lambda:now),
                GALLERY_CONTROL=self.control,GALLERY_COMMAND=v.COMMAND_CHECK,
                PARENT_SHA=original,PREVIOUS_SHA=previous, gallery_protected=mock.Mock(),
                fail=lambda reason: (_ for _ in ()).throw(RuntimeError(reason)),
                safe_file=lambda p,size:p.is_file() and p.stat().st_size<=size,
                subprocess=mock.Mock(run=php,TimeoutExpired=subprocess.TimeoutExpired))
            def runner(cmd, **kwargs):
                env = kwargs['env']
                self.assertEqual(env['LOCAL_GALLERY_OPERATION'],v.operation)
                self.assertEqual(env['LOCAL_GALLERY_REVIEW'],v.GALLERY_COMMAND.get('review_sha256',''))
                self.assertEqual(env['LOCAL_GALLERY_CONTROL'],self.control)
                self.assertEqual(env['LOCAL_GALLERY_SOURCE'],v.SOURCE)
                receipt = read if v.operation == v.OPERATION_CHECK else commit
                raw = v.gallery_encoded(receipt['gallery'])
                store(v.op/'gallery.json',raw)
                return subprocess.CompletedProcess(cmd,0,raw,b'')

            with mock.patch.dict(vars(v),scope):
                for msg, expected in ((b'HC1_DRIFT','hc1_drift'),(b'HC1_SECRET','php'),
                                      (b'APPROVAL','approval'),(b'READONLY','readonly'),
                                      (b'RECONCILE','reconcile'),(b'TIME','time'),(b'PLAN\nPRIVATE','php')):
                    php.return_value = subprocess.CompletedProcess([],1,b'',b'GALLERY_FAILED_'+msg+b'\n')
                    with self.assertRaisesRegex(RuntimeError,'^gallery_'+expected+'_no_replay$'):
                        v.gallery_execute(root)
                php.side_effect = subprocess.TimeoutExpired('PRIVATE',300)
                with self.assertRaisesRegex(RuntimeError,'^gallery_timeout_no_replay$'):
                    v.gallery_execute(root)
                php.side_effect = runner
                data, sha = v.gallery_execute(root)
                self.assertEqual((data,sha),(read['gallery'],read['gallery_sha256']))
                v.op, v.operation = commitdir, v.OPERATION
                v.GALLERY_COMMAND = dict(v.COMMAND,review_sha256=sha)
                php.reset_mock()
                terminal = checkdir/'result.json'
                raw = encode(read)
                store(terminal,raw)
                with mock.patch.object(v,'PREVIOUS_SHA','f'*64), self.assertRaisesRegex(RuntimeError,'previous_drift'):
                    v.gallery_execute(root)
                with mock.patch.dict(v.GALLERY_COMMAND,review_sha256='f'*64), self.assertRaisesRegex(RuntimeError,'review_sha'):
                    v.gallery_execute(root)
                for altered in (dict(read,status='unknown_no_replay'),dict(read,database_writes=1),
                                dict(read,gallery_sha256='f'*64),dict(read,source_sha='a'*40)):
                    store(terminal,encode(altered))
                    with self.assertRaisesRegex(RuntimeError,'review_mismatch'):
                        v.gallery_execute(root)
                store(terminal,raw+b'\n')
                with self.assertRaisesRegex(RuntimeError,'review_mismatch'):
                    v.gallery_execute(root)
                store(terminal,raw)
                with mock.patch.object(v,'GALLERY_CONTROL','a'*40), self.assertRaisesRegex(RuntimeError,'review_mismatch'):
                    v.gallery_execute(root)
                for now in (1798562999,1798566599):
                    with self.assertRaisesRegex(RuntimeError,'review_stale'):
                        v.gallery_execute(root)
                now = 1798563000
                php.assert_not_called()
                data, digest = v.gallery_execute(root)
                self.assertEqual((data,digest),(commit['gallery'],commit['gallery_sha256']))
                self.assertEqual(terminal.read_bytes(),raw)
                php.assert_called_once()
                commit['gallery']['snapshotSha256'] = 'd'*64
                with self.assertRaisesRegex(RuntimeError,'invalid_receipt_no_replay'):
                    v.gallery_execute(root)

    def test_gallery_offline_php(self):
        php = ['php','-d','disable_functions=curl_exec,curl_multi_exec','-d','allow_url_fopen=0',
               '-d','serialize_precision=-1']
        with tempfile.TemporaryDirectory() as home:
            env = {'HOME':home,'PATH':os.environ['PATH'],'LOCAL_GALLERY_CONTROL':self.control,
                   'LOCAL_GALLERY_SOURCE':self.v.SOURCE}
            rejected = subprocess.run([*php,str(ROOT/self.v.RUNNER)],env=env,capture_output=True,timeout=10)
            self.assertEqual((rejected.returncode,rejected.stdout,rejected.stderr),(1,b'',b'GALLERY_FAILED_SCOPE\n'))
            self.assertFalse(list(Path(home).iterdir()))
        r = subprocess.run([*php,str(ROOT/'tests/anytour_cover3_gallery_test.php'),str(SOURCE)],
                           text=True,capture_output=True,timeout=60)
        self.assertEqual((r.returncode,r.stderr),(0,''),r.stderr)
        self.assertIn('COVER3_GALLERY_OFFLINE_OK',r.stdout)


class AnaneaIdentity(unittest.TestCase):
    def setUp(self):
        self.v = m.ananea()
        self.c = ContentControl().wrapper().core
        self.control = 'b'*40
        self.source = SOURCE
        env = dict(GITHUB_EVENT_NAME='workflow_dispatch', GITHUB_REF='refs/heads/main',
                   GITHUB_WORKFLOW_REF=self.c.REPO+'/.github/workflows/int-server-executor.yml@refs/heads/main',
                   GITHUB_REPOSITORY=self.c.REPO, GITHUB_SHA=self.control, GITHUB_ACTOR='pyatkoff',
                   GITHUB_TRIGGERING_ACTOR='pyatkoff', GITHUB_RUN_ATTEMPT='1', INT_OWNER_COMMAND=self.v.BODY)
        patch = mock.patch.dict(os.environ, env)
        patch.start()
        self.addCleanup(patch.stop)

    def test_ananea_only_read_owner_and_exact_source(self):
        v,c = self.v,self.c
        self.assertEqual(v.COMMAND,dict(source_sha=v.SOURCE,mode=m.MODE,operation_id=m.ANANEA,
            action='read',provider_http_calls=0,old_profile_writes=0,mapping_writes=0,schema_writes=0))
        refs = {'/git/ref/heads/main':self.control, '/git/ref/heads/'+c.LOCAL_PROFILE_SOURCE:v.SOURCE}
        with mock.patch.object(c,'api_get',side_effect=lambda path,token: {'object':{'sha':refs[path]}}):
            self.assertEqual(c.checked_event('fake',{},self.control),v.COMMAND)
            refs['/git/ref/heads/'+c.LOCAL_PROFILE_SOURCE]='9'*40
            with self.assertRaises(ValueError):
                c.checked_event('fake',{},self.control)
        for k,bad in (('GITHUB_EVENT_NAME','issue_comment'),('GITHUB_RUN_ATTEMPT','2'),('GITHUB_ACTOR','bot'),
                      ('GITHUB_REF','refs/heads/test'),('GITHUB_TRIGGERING_ACTOR','bot')):
            with mock.patch.dict(os.environ,{k:bad}),self.assertRaises(ValueError):
                c.parse_command(v.BODY)
        for body in (v.BODY+' 151010',v.BODY+' ',v.BODY.replace(v.SOURCE,'8'*40),v.BODY+' apply'):
            with mock.patch.dict(os.environ,INT_OWNER_COMMAND=body),self.assertRaises(ValueError):
                c.parse_command(body)
        for k,bad in (('action','apply'),('provider_http_calls',1),('mapping_writes',False)):
            with self.assertRaises(ValueError):
                m.activate(c,dict(v.COMMAND,**{k:bad}))

    def test_ananea_stock_transport_and_seal(self):
        v=self.v
        self.assertEqual(set(v.FILES),{v.RUNNER,'app/integrations/anex-search-mapping-registry.php',
            'scripts/diagnostics/hotel_match_provider_evidence_current_export_v1.php',
            'v2/data/anytour-provider-identity-bridge-v1.php'})
        # CI's original LOCAL checkout predates the app directory. The pinned
        # ANEX resolver in CONTROL has the same bytes as in this release.
        with tempfile.TemporaryDirectory() as td:
            self.source=Path(td)
            for name in set(v.FILES)-{v.RUNNER}:
                root=ROOT if name.startswith('app/') else SOURCE
                (self.source/name).parent.mkdir(parents=True,exist_ok=True)
                shutil.copyfile(root/name,self.source/name)
            Tv19Content.transport_preflight(self,v.BODY,v.COMMAND,'ananea','v2/data/anytour-provider-identity-bridge-v1.php')
        self.assertIn('ananea_geo_drift',self.c.REMOTE)
        self.assertIn('operation_exists_no_replay',self.c.REMOTE)
        self.assertNotIn('gallery_execute(stage)',self.c.REMOTE)

    @unittest.skipUnless(os.environ.get('LOCAL_TV_SCHEMA_TEST_DSN'),'native MySQL required')
    def test_ananea_native_conflicts_and_closed_receipt(self):
        import copy, hashlib
        v=self.v
        run = subprocess.run(['php','-d','allow_url_fopen=0','-d','disable_functions=curl_exec,curl_multi_exec',
                              str(ROOT/'tests/anytour_ananea_identity_read_test.php'),str(SOURCE)],
                             text=True,capture_output=True,timeout=60)
        self.assertEqual((run.returncode,run.stderr),(0,''),run.stderr)
        snap=json.loads(run.stdout)
        def terminal(snapshot):
            data=dict(snapshot=snapshot,snapshotSha256=hashlib.sha256(v.encoded(snapshot)[:-1]).hexdigest(),
                      control=self.control,source=v.SOURCE,operation=v.OPERATION,observed=1798567000,
                      database=v.DATABASE,writes=0,calls=0,importAllowed=False)
            prod={'index.php':'d'*64,'v2/index.php':None,'v2/api-v2.php':None,'v2/lead-adapter-v2.php':None}
            return dict(schema_version=1,operation_id=v.OPERATION,source_sha=v.SOURCE,mode=v.MODE,status='complete',
                        database_writes=0,profile_writes=0,mapping_writes=0,schema_writes=0,supplier_calls=0,
                        booking_calls=0,lead_calls=0,production_before=prod,production_after=prod,production_unchanged=True,
                        ananea=data,ananea_sha256=hashlib.sha256(v.encoded(data)).hexdigest())
        good=terminal(snap)
        self.assertTrue(v.completed(v.COMMAND,good,self.control))
        for bad in (dict(snap,anex=[]),dict(snap,raw='forbidden'),dict(snap,toOld=[True]),dict(snap,legacy='7300'),
                    dict(snap,identities=[dict(snap['identities'][0],external_id=1)]),
                    dict(snap,anex=[dict(snap['anex'][0],resolved=None)])):
            self.assertFalse(v.completed(v.COMMAND,terminal(bad),self.control))
        for patch in (dict(database_writes=1),dict(supplier_calls=True),dict(mapping_writes=1),dict(ananea_sha256='0'*64)):
            self.assertFalse(v.completed(v.COMMAND,dict(good,**patch),self.control))
        for change in (dict(importAllowed=True),dict(writes=1),dict(calls=1),dict(snapshotSha256='0'*64)):
            bad=copy.deepcopy(good)
            bad['ananea'].update(change)
            bad['ananea_sha256']=hashlib.sha256(v.encoded(bad['ananea'])).hexdigest()
            self.assertFalse(v.completed(v.COMMAND,bad,self.control))

    @unittest.skipUnless(os.environ.get('LOCAL_TV_SCHEMA_TEST_DSN'),'native MySQL required')
    def test_ananea_link_single_insert_isolated_profiles_and_unknown_outcomes(self):
        import hashlib
        # CI exercises the original LOCAL schema checkout. Also run the same fixture
        # against the protected release reader whenever that checkout is supplied.
        sources = [SOURCE]
        release = os.environ.get('LOCAL_ANANEA_SOURCE_ROOT')
        if release:
            reviewed = Path(release).resolve(strict=True)
            self.assertEqual(hashlib.sha256((reviewed/'v2/data/local-tv-catalog-v1.php').read_bytes()).hexdigest(),
                             '13e5be2bc1e4cedace0717cbefe2dcf4c507a7583e6c7bd733e1f1bccfba9b92')
            if reviewed != SOURCE.resolve():
                sources.append(reviewed)
        for source in sources:
            with self.subTest(source=source.name):
                run = subprocess.run(['php','-d','allow_url_fopen=0','-d','disable_functions=curl_exec,curl_multi_exec',
                                      str(ROOT/'tests/anytour_ananea_link_test.php'),str(source.resolve(strict=True))],
                                     text=True,capture_output=True,timeout=60)
                self.assertEqual((run.returncode,run.stderr),(0,''),run.stderr)
                self.assertEqual(run.stdout,'ANANEA_LINK_OK one_link=1 profiles_unchanged=1 provider_writes=0 '
                                            'replay_rejected=1 unknown=2\n')


def load_tests(loader, tests, pattern):
    # The existing contract job executes this file directly, without discovery.
    path = Path(__file__).with_name('int_server_executor_local_ananea_link_test.py')
    spec = importlib.util.spec_from_file_location('ananea_link_regressions',path)
    assert spec is not None and spec.loader is not None
    suite = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(suite)
    tests.addTests(loader.loadTestsFromModule(suite))
    return tests


if __name__=='__main__':unittest.main()
