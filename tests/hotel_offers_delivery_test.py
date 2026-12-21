"""Offline-only checks of the receiver, scope selection and public readback contract."""
import base64
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT/'scripts/deploy'
DATA = ROOT/'v2/data'
sys.path.insert(0,str(TOOLS))
import anytour_data_bootstrap_scope as scope
import deliver_hotel_offers as delivery


class Isolation(unittest.TestCase):
    def test_exact_push_only(self):
        paths=sorted(scope.OFFERS_RELEASE)
        self.assertEqual(len(paths),9)
        self.assertEqual(scope.choose_scope('push',paths)['mode'],'hotel-offers-install')
        for mixed in (paths[1:],paths+['v2/data/schema-v1.sql'],['v2/data/hotel-offers-old.php']):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',mixed)
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push',paths,[paths[-1]])
        workflow=(ROOT/'.github/workflows/bootstrap-anytour-data.yml').read_text()
        for step in ('Validate data tooling','Copy data tooling and verify installed files'):
            marker=f"- name: {step}\n        if: steps.scope.outputs.mode != 'validate-only' && !startsWith(steps.scope.outputs.mode, 'hotel-offers-')"
            self.assertIn(marker,workflow)
        self.assertIn('case "$entry" in v2/data/hotel-offers*) continue ;; esac',workflow)
        self.assertIn("if: steps.scope.outputs.mode == 'schema'",workflow)

    def test_pinned_dispatch(self):
        sha='a'*40
        with patch.object(scope,'git_read',return_value=sha.encode()):
            for mode in ('hotel-offers-install','hotel-offers-disable'):
                for supplied in ('','b'*40):
                    with self.assertRaises(scope.ScopeError):
                        scope.inspect_scope('workflow_dispatch',{'inputs':{'operation':mode,'reviewed_sha':supplied}},sha)
                event={'inputs':{'operation':mode,'reviewed_sha':sha}}
                self.assertEqual(scope.inspect_scope('workflow_dispatch',event,sha)['mode'],mode)

    def test_parallel_delivery_fails_closed(self):
        env={'GITHUB_REPOSITORY':'pyatkoff/poisk-turov-test','GITHUB_RUN_ID':'5'}
        job={'id':5,'event':'push','path':'.github/workflows/bootstrap-anytour-data.yml'}
        def query(args):
            return json.dumps({'total_count':1,'workflow_runs':[job]})
        with patch.object(delivery,'run',side_effect=query):
            delivery.require_idle_delivery(env)
            job['id']=6
            with self.assertRaises(delivery.Stop):
                delivery.require_idle_delivery(env)
            job['path']='.github/workflows/security-guard.yml'
            delivery.require_idle_delivery(env)

    def test_owner_first_attempt_and_pinned_key(self):
        event=dict(GITHUB_REPOSITORY='pyatkoff/poisk-turov-test',GITHUB_REF='refs/heads/main',
                   GITHUB_ACTOR='pyatkoff',GITHUB_ACTOR_ID='226193297',GITHUB_RUN_ATTEMPT='1',
                   GITHUB_SHA='a'*40,GITHUB_EVENT_NAME='push')
        delivery.require_event(event,'hotel-offers-install')
        for name in event:
            with self.assertRaises(delivery.Stop):
                delivery.require_event({**event,name:'other'},'hotel-offers-install')
        with self.assertRaises(delivery.Stop):
            delivery.require_event(event,'hotel-offers-disable')
        scan=b'test ssh-ed25519 YWJj\n'
        with self.assertRaises(delivery.Stop):
            delivery.known_host(scan,'test')
        pin='SHA256:'+base64.b64encode(hashlib.sha256(b'abc').digest()).decode().rstrip('=')
        with patch.object(delivery,'PIN',pin):
            self.assertEqual(delivery.known_host(scan,'test'),scan.decode())

    def test_probe_rejects_supplier_calls_and_inconsistent_prices(self):
        ids=[1589,143,228]
        doc=dict(catalogueVersion='hotel-1330-v1',revision='a'*64,scope=dict(tourvisorHotelIds=ids),
                 supplierRequests=0,writes=0,automaticDispatch=False,
                 items=[dict(tourvisorHotelId=i,state='no_fresh_observation',offers=[]) for i in ids])
        delivery.probe(json.dumps(doc))
        for diff in (dict(writes=1),dict(supplierRequests=1),dict(automaticDispatch=True),dict(items=[])):
            with self.assertRaises(delivery.Stop):
                delivery.probe(json.dumps({**doc,**diff}))
        doc['items'][0]['offers']=[{}]
        with self.assertRaises(delivery.Stop):
            delivery.probe(json.dumps(doc))
        doc['items'][0]['state']='observed'
        delivery.probe(json.dumps(doc))


FAKE_DB = b'''<?php
function v2_data_db(){return new class {
    function exec($q) {
        if (!in_array($q,['START TRANSACTION READ ONLY','ROLLBACK'],true)) throw new Exception();
    }
    function query($q) {
        if (str_contains($q,"INDEX_NAME = 'idx_price_observed_at'")) return new class {
            function fetchAll($mode) {return ['observed_at'];}
        };
        if (!str_contains($q,"INDEX_NAME = 'idx_price_segment'") || !str_contains($q,'ORDER BY SEQ_IN_INDEX')) throw new Exception();
        return $this;
    }
    function fetchAll($mode) {
        return file_exists(__DIR__.'/bad-index') ? [] :
            ['departure_id','hotel_id','nights','adults','children_count','meal_id','observed_at'];
    }
};}
'''
READY = b'<?php if (($argv[1]??null)!=="--warm") exit(1); echo "HOTEL_OFFERS_READY total=1330 priced=1320 empty=10";'


class Receiver(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home=Path(folder.name).resolve()
        self.data=self.home/'www/anytoour.ru/data'
        self.cache=self.home/'anytour-hotel-offers-v1'
        self.data.mkdir(parents=True)
        self.monitor=self.data/'hotel-monitor-prices-v1.php'
        shutil.copyfile(DATA/self.monitor.name,self.monitor)
        self.db=self.data/'db-v1.php'
        self.db.write_bytes(FAKE_DB)
        self.files=dict(zip(delivery.NAMES,[b'[1589,143,228]',b'<?php // core',READY]))
        self.entry=self.data/delivery.NAMES[-1]
        self.receiver=(TOOLS/'install_hotel_offers.php').read_bytes()
        for path in (DATA/self.db.name,DATA/self.monitor.name):
            self.assertIn(hashlib.sha256(path.read_bytes()).hexdigest().encode(),self.receiver)
        self.receiver=self.receiver.replace(b'/var/www/anytoour/data',str(self.home).encode())
        self.receiver=self.receiver.replace(b'/usr/bin/php',shutil.which('php').encode())
        self.receiver=self.receiver.replace(hashlib.sha256((DATA/self.db.name).read_bytes()).hexdigest().encode(),
                                            hashlib.sha256(FAKE_DB).hexdigest().encode())

    def deliver(self,mode='install',error=None):
        def read_blob(args):
            name=args[-1].split(':')[-1]
            return self.receiver if name=='scripts/deploy/install_hotel_offers.php' else self.files[Path(name).name]
        with patch.object(delivery,'run',side_effect=read_blob):
            release,packet=delivery.prepare(mode,'a'*40)
        result=subprocess.run(['php','-d','display_errors=0'],input=packet,capture_output=True,timeout=10)
        if error:
            self.assertNotEqual(result.returncode,0)
            self.assertEqual(result.stdout.decode(),'stop_'+error)
        else:
            self.assertEqual(result.returncode,0,result.stdout)
            self.assertTrue(result.stdout.decode().endswith(' '+release+'\n'))
        self.assertEqual(list(self.cache.glob('stage-*')),[])

    def test_install_warm_before_publication_then_disable_without_db_and_restore(self):
        self.files[delivery.NAMES[-1]]=READY.replace(b'<?php',b'''<?php
            $d=dirname(__DIR__)."/www/anytoour.ru/data/";
            if (file_exists($d."hotel-offers-v1.php") || !is_file($d."hotel-offers-core-v1.php")) exit(1);''')
        self.deliver()
        for name,body in self.files.items():
            self.assertEqual((self.data/name).read_bytes(),body)
        self.assertEqual(self.cache.stat().st_mode & 0o777,0o700)
        self.db.write_bytes(b'changed')
        self.deliver('disable')
        self.assertFalse(self.entry.exists())
        self.db.write_bytes(FAKE_DB)
        self.deliver()

    def test_disabled_only_at_verified_version(self):
        self.deliver()
        inode=self.entry.stat().st_ino
        self.deliver()
        self.assertEqual(self.entry.stat().st_ino,inode)
        self.entry.write_bytes(b'foreign')
        self.deliver('disable','readback')
        self.assertEqual(self.entry.read_bytes(),b'foreign')

    def test_bad_index_and_mismatched_dependency_stop_before_staging(self):
        (self.data/'bad-index').touch()
        self.deliver(error='index')
        self.monitor.write_bytes(b'foreign')
        self.deliver(error='readback')
        self.assertFalse(self.cache.exists())

    def test_foreign_endpoint_and_symlinks_not_overwritten(self):
        self.entry.write_bytes(b'foreign')
        self.deliver(error='readback')
        self.assertEqual(self.entry.read_bytes(),b'foreign')
        self.entry.unlink()
        self.entry.symlink_to(self.home/'missing')
        self.deliver(error='readback')
        self.assertTrue(self.entry.is_symlink())

    def test_replaced_same_content_dependency_is_detected_before_activation(self):
        self.files[delivery.NAMES[-1]]=READY + b'''
            $db=dirname(__DIR__)."/www/anytoour.ru/data/db-v1.php";
            copy($db,$db.".next"); rename($db.".next",$db);'''
        self.deliver(error='concurrent_delivery')
        self.assertFalse(any((self.data/name).exists() for name in self.files))

    def test_unsafe_cache_permissions(self):
        self.cache.mkdir(mode=0o700)
        self.cache.chmod(0o755)
        self.deliver(error='cache')
        self.assertFalse(self.entry.exists())

    def test_lint_failure_and_warm_failure_leave_no_public_files(self):
        for code,error in ((b'<?php syntax error', 'lint'),(b'<?php exit(1);','warm'),
                           (READY.replace(b'1320',b'1319'),'warm')):
            self.files[delivery.NAMES[-1]]=code
            self.deliver(error=error)
            self.assertFalse(any((self.data/name).exists() for name in self.files))


if __name__=='__main__':
    unittest.main()
