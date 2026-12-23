"""Offline-only. Test both directions against private fixtures, no real transport or DB."""
import fcntl
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from hotel_offers_delivery_test import DATA, ROOT, TOOLS, FAKE_DB, scope, delivery


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


class Authorization(unittest.TestCase):
    def test_exact_merge_is_inert(self):
        files=sorted(scope.CORE_RELEASE)
        self.assertEqual(len(files),8)
        self.assertEqual(scope.choose_scope('push',files)['mode'],'validate-only')
        for dropped in files:
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',[f for f in files if f!=dropped])
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',files,[dropped])
        for extra in ('v2/data/db-v1.php','v2/data/schema-v1.sql','v2/data/hotel-offers-v1.php'):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',files+[extra])
        self.assertEqual(sha((DATA/delivery.CORE).read_bytes()),delivery.REVIEWED_CORE)
        self.assertNotEqual(delivery.PREVIOUS_CORE,delivery.REVIEWED_CORE)
        self.assertEqual(set(scope.CORE_MODES),set(delivery.CORE_TARGETS))

    def test_manual_pins_actor_and_ref(self):
        head='a'*40
        for action,pin in delivery.CORE_TARGETS.items():
            env=dict(GITHUB_REPOSITORY='pyatkoff/poisk-turov-test',GITHUB_REF='refs/heads/main',
                     GITHUB_ACTOR='pyatkoff',GITHUB_ACTOR_ID='226193297',GITHUB_RUN_ATTEMPT='1',
                     GITHUB_SHA=head,GITHUB_EVENT_NAME='workflow_dispatch',GITHUB_TRIGGERING_ACTOR='pyatkoff',CORE_SHA256=pin)
            delivery.require_event(env,action)
            for k in env:
                with self.assertRaises(delivery.Stop):
                    delivery.require_event({**env,k:'push' if k=='GITHUB_EVENT_NAME' else 'unexpected'},action)
            with patch.object(scope,'git_read',return_value=head.encode()):
                inputs=dict(operation=action,reviewed_sha=head,core_sha256=pin)
                event=lambda **kw:scope.inspect_scope('workflow_dispatch',{'inputs':{**inputs,**kw}},head)
                self.assertEqual(event()['mode'],action)
                for bad in (dict(reviewed_sha='b'*40),dict(core_sha256=''),dict(operation='bootstrap')):
                    with self.assertRaises(scope.ScopeError):
                        event(**bad)

    def test_existing_operations_keep_their_default_and_allow_only_the_reviewed_predecessor(self):
        head='a'*40
        env=dict(GITHUB_REPOSITORY='pyatkoff/poisk-turov-test',GITHUB_REF='refs/heads/main',
                 GITHUB_ACTOR='pyatkoff',GITHUB_ACTOR_ID='226193297',GITHUB_RUN_ATTEMPT='1',
                 GITHUB_SHA=head,GITHUB_EVENT_NAME='workflow_dispatch',GITHUB_TRIGGERING_ACTOR='pyatkoff')
        for action in ('hotel-offers-install','hotel-offers-disable'):
            delivery.require_event(env,action)
            legacy=dict(env,CORE_SHA256=delivery.PREVIOUS_CORE)
            delivery.require_event(legacy,action)
            for bad in (dict(CORE_SHA256='f'*64),dict(GITHUB_EVENT_NAME='push'),dict(GITHUB_TRIGGERING_ACTOR='other')):
                with self.assertRaises(delivery.Stop):
                    delivery.require_event({**legacy,**bad},action)
            with patch.object(scope,'git_read',return_value=head.encode()):
                inputs=dict(operation=action,reviewed_sha=head,core_sha256=delivery.PREVIOUS_CORE)
                self.assertEqual(scope.inspect_scope('workflow_dispatch',{'inputs':inputs},head)['mode'],action)
                with self.assertRaises(scope.ScopeError):
                    inputs['reviewed_sha']='b'*40
                    scope.inspect_scope('workflow_dispatch',{'inputs':inputs},head)
        for action in ('hotel-offers-monitor','hotel-offers-hold'):
            with self.assertRaises(delivery.Stop):
                delivery.require_event(legacy,action)
        for name,pin in delivery.PREVIOUS_FILES.items():
            if name!=delivery.CORE:
                self.assertEqual(sha((DATA/name).read_bytes()),pin)

    def test_receipt_and_fresh_main_checked_without_transport(self):
        import os
        from contextlib import redirect_stdout
        from io import StringIO
        sha='a'*40
        previous=delivery.PREVIOUS_CORE
        target=delivery.REVIEWED_CORE
        mode='hotel-offers-core-update'
        with tempfile.TemporaryDirectory() as work:
            env=dict(GITHUB_REPOSITORY='pyatkoff/poisk-turov-test',GITHUB_REF='refs/heads/main',
                     GITHUB_ACTOR='pyatkoff',GITHUB_ACTOR_ID='226193297',GITHUB_RUN_ATTEMPT='1',
                     GITHUB_SHA=sha,GITHUB_EVENT_NAME='workflow_dispatch',GITHUB_TRIGGERING_ACTOR='pyatkoff',
                     CORE_SHA256=target,HOST_VALUE='offline',USER_VALUE='offline',OFFERS_MODE=mode,RUNNER_TEMP=work)
            for head,receipt,reason in (
                ('b'*40,'','stale_main'),
                (sha,f'HOTEL_OFFERS_CORE_OK core-update {target} {previous}','core_receipt'),
                (sha,f'HOTEL_OFFERS_CORE_OK core-update {previous} {target}',None)):
                reply=subprocess.CompletedProcess([],0,stdout=receipt.encode())
                with patch.dict(os.environ,env,clear=True),patch.object(delivery,'prepare',return_value=(target,b'fixture')), \
                     patch.object(delivery,'run',side_effect=[b'pin',head.encode(),b'doc']), \
                     patch.object(delivery,'known_host',return_value='offline'),patch.object(delivery,'require_idle_delivery') as idle, \
                     patch.object(delivery.subprocess,'run',return_value=reply) as send,patch.object(delivery,'probe') as probe:
                    if reason:
                        with self.assertRaisesRegex(delivery.Stop,reason):
                            delivery.main()
                        probe.assert_not_called()
                    else:
                        with redirect_stdout(StringIO()):
                            delivery.main()
                        probe.assert_called_once_with(b'doc')
                    idle.assert_called_once()
                    self.assertEqual(send.call_count,int(head==sha))

    def test_refuse_wrong_candidate_or_base_even_if_valid_php(self):
        with patch.object(delivery,'run',return_value=b'<?php'):
            with self.assertRaisesRegex(delivery.Stop,'core_source_drift'):
                delivery.prepare('core-update','a'*40)
        with patch.object(delivery,'run',side_effect=[(DATA/delivery.CORE).read_bytes(),b'<?php']):
            with self.assertRaisesRegex(delivery.Stop,'core_base_drift'):
                delivery.prepare('core-rollback','a'*40)


MOCK=FAKE_DB.replace(b'    function query($q) {',b'''    function query($q) {
        if (str_contains($q,"INDEX_NAME='PRIMARY'")) return new class {
            function fetchAll($mode) {return file_exists(__DIR__.'/bad-key')?['id','price']:['id'];}
        };
        if (str_contains($q,"information_schema.COLUMNS")) return new class {
            function fetchAll($mode) {return ['id'=>'bigint(20) unsigned','observed_at'=>'datetime',
                'price'=>file_exists(__DIR__.'/bad-price')?'float':'decimal(12,2)'];}
        };''')
BEFORE=b'<?php /* local predecessor */'


class Switch(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Obtain a real new-format projection with a winner from the existing offline fixture.
        with tempfile.TemporaryDirectory() as work:
            subprocess.run(['php','-r',"""
                require 'tests/hotel-offers-smoke.php';
                $db=new OfferFixture();
                $db->add(1,1589,101.50,30,'a',gmdate('Y-m-d',time()+7*86400));
                $reader=new HotelOffersProjection(new HotelOffersSource($db),$argv[1]);
                $base=$reader->get('all',true);
                copy($argv[1].'/projection-v1',$argv[1].'/base');
                $db->add(2,229,199.50,128000,'b',gmdate('Y-m-d',time()+7*86400));
                $telegram=$reader->get('telegram');
                if (count($telegram['items'])!==1589 || $telegram['maxRevision']!==$base['revision']) exit(2);
            """,work],cwd=ROOT,capture_output=True,check=True)
            cls.projection=(Path(work)/'base').read_bytes()
            cls.expanded=(Path(work)/'projection-v1').read_bytes()

    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home=Path(folder.name).resolve()
        self.data=self.home/'www/anytoour.ru/data'
        self.cache=self.home/'anytour-hotel-offers-v1'
        self.data.mkdir(parents=True)
        self.cache.mkdir(mode=0o700)
        self.core=self.data/delivery.CORE
        self.lock=self.cache/'refresh.lock'
        self.state=self.cache/'projection-v1'
        self.lock.touch(mode=0o600)
        self.state.write_bytes(self.projection)
        self.state.chmod(0o600)
        for name in (*delivery.NAMES,'hotel-monitor-prices-v1.php','db-v1.php'):
            raw={delivery.CORE:BEFORE,'db-v1.php':MOCK}.get(name,(DATA/name).read_bytes())
            (self.data/name).write_bytes(raw)
            (self.data/name).chmod(0o644)

    def read(self,args):
        if args[0]=='gh':
            self.assertIn('?ref='+delivery.BASE_SHA,args[2])
            return BEFORE
        self.assertEqual(args[:2],['git','show'])
        path=args[2].split(':')[1]
        self.assertIn(path,('v2/data/'+delivery.CORE,'scripts/deploy/install_hotel_offers.php','scripts/deploy/switch_hotel_offers.php'))
        raw=(ROOT/path).read_bytes()
        if path.startswith('scripts/'):
            for old,new in (('/var/www/anytoour/data',str(self.home)),('/usr/bin/php',shutil.which('php')),
                            (sha((DATA/'db-v1.php').read_bytes()),sha(MOCK)),('79b06bd6d2249f36e6219f0ff342ed3f4a27c3da3a7e570346a92d908ff4bddf',sha(BEFORE))):
                raw=raw.replace(old.encode(),new.encode())
        return raw

    def execute(self,mode='core-update',error=None):
        def snapshot():
            return {p:(p.stat().st_ino,p.read_bytes()) for p in self.home.rglob('*') if p.is_file() and p!=self.core}
        initial=snapshot()
        raw=self.core.read_bytes()
        with patch.object(delivery,'run',side_effect=self.read),patch.object(delivery,'PREVIOUS_CORE',sha(BEFORE)):
            target,packet=delivery.prepare(mode,'a'*40)
        result=subprocess.run(['php'],input=packet,capture_output=True,timeout=8)
        self.assertEqual(initial,snapshot())
        if error:
            self.assertNotEqual(result.returncode,0)
            self.assertEqual(result.stdout.decode(),'stop_'+error)
            self.assertEqual(raw,self.core.read_bytes())
        else:
            self.assertEqual(result.returncode,0,result.stdout)
            self.assertEqual(sha(self.core.read_bytes()),target)
            self.assertEqual(result.stdout.decode(),f'HOTEL_OFFERS_CORE_OK {mode} {sha(raw)} {target}\n')

    def projection_field(self,key,value):
        state=json.loads(self.projection[64:])
        if value is None:del state[key]
        else:state[key]=value
        raw=json.dumps(state,separators=(',',':')).encode()
        self.state.write_bytes(sha(raw).encode()+raw)

    def test_atomic_upgrade_and_downgrade_old_and_both_new_formats(self):
        for flag in (False,'2026-12-21 06:12:57'):
            self.projection_field('rankedUntil',None)
            self.execute()
            self.execute(error='readback')
            self.projection_field('rankedUntil',flag)
            self.execute('core-rollback')
            self.assertEqual(self.core.read_bytes(),BEFORE)
            self.execute('core-rollback','readback')

    def test_rollback_with_extended_projection_then_reinstall(self):
        self.execute()
        self.state.write_bytes(self.expanded)
        self.execute('core-rollback')
        self.assertEqual(self.core.read_bytes(),BEFORE)
        self.assertEqual(self.state.read_bytes(),self.expanded)
        self.execute()
        self.assertEqual(self.state.read_bytes(),self.expanded)

    def test_both_revisions_and_scopes_must_match_before_rollback(self):
        self.execute()
        for change,reason in (
            (lambda base,tg:base.update(revision='0'*64),'revision'),
            (lambda base,tg:tg.update(revision=base['revision']),'revision'),
            (lambda base,tg:tg.update(deadline=tg['deadline']+1),'revision'),
            (lambda base,tg:tg['rows'].pop('229'),'telegram'),
            (lambda base,tg:tg['rows'].update({'222':tg['rows'].pop('229')}),'telegram'),
            (lambda base,tg:tg['rows']['229'][0][1].update(price=1),'offer'),
            (lambda base,tg:tg['tail'].update({'1':229}),'tail'),
            (lambda base,tg:tg['tail'].update({'2':1589}),'tail'),
            (lambda base,tg:tg.update(extra=True),'telegram'),
            (lambda base,tg:base.update(telegram=None),'telegram'),
        ):
            state=json.loads(self.expanded[64:])
            change(state,state['telegram'])
            raw=json.dumps(state,separators=(',',':')).encode()
            self.state.write_bytes(sha(raw).encode()+raw)
            self.execute('core-rollback','projection_'+reason)

    def test_previous_disable_and_restore_only_the_same_disabled_release(self):
        from hotel_offers_delivery_test import READY
        entry=self.data/delivery.NAMES[-1]
        entry.write_bytes(READY)
        def blob(args):
            if args[0]=='git':
                path=args[2].split(':')[1]
                if path=='v2/data/'+delivery.NAMES[0]:
                    return (DATA/delivery.NAMES[0]).read_bytes()
                if path=='v2/data/'+delivery.NAMES[-1]:
                    return READY
            return self.read(args)
        expected={**delivery.PREVIOUS_FILES,delivery.CORE:sha(BEFORE),entry.name:sha(READY)}
        def previous(mode,reason=None):
            with patch.object(delivery,'PREVIOUS_CORE',sha(BEFORE)),patch.object(delivery,'PREVIOUS_FILES',expected), \
                 patch.object(delivery,'run',side_effect=blob):
                release,packet=delivery.prepare(mode,'a'*40,previous=True)
            result=subprocess.run(['php'],input=packet,capture_output=True,timeout=10)
            if reason:
                self.assertEqual(result.stdout.decode(),'stop_'+reason)
                self.assertNotEqual(result.returncode,0)
            else:
                self.assertEqual(result.returncode,0,result.stdout)
                self.assertTrue(result.stdout.decode().endswith(' '+release+'\n'))
        former=self.core.stat().st_ino
        previous('install','not_disabled')
        previous('disable')
        self.assertFalse(entry.exists())
        previous('install')
        self.assertEqual(entry.read_bytes(),READY)
        self.assertEqual(self.core.stat().st_ino,former)
        self.core.write_bytes((DATA/delivery.CORE).read_bytes())
        previous('disable','readback')
        self.assertTrue(entry.exists())
        self.core.unlink()
        (self.data/delivery.NAMES[0]).unlink()
        entry.unlink()
        previous('install','not_disabled')
        self.assertFalse(entry.exists())

    def test_failed_readback_restores_the_original_inode(self):
        previous=self.core.stat().st_ino
        def fail_after_exchange(args):
            body=Switch.read(self,args)
            if args[2].endswith('switch_hotel_offers.php'):
                return body.replace(b'$after=hc_installed(',b"throw new RuntimeException('stop_injected');$after=hc_installed(")
            return body
        with patch.object(self,'read',side_effect=fail_after_exchange):
            self.execute(error='injected')
        self.assertEqual(previous,self.core.stat().st_ino)

    def test_revision_and_cache_corruption(self):
        self.state.write_bytes(b'0'*64+self.projection[64:])
        self.execute(error='projection_checksum')
        for key,value,error in [('tail',{'1':-1},'tail'),('rows',{},'format'),('deadline',2,'revision'),
                                ('rankedUntil','nonsense','clock'),('revision','0'*64,'revision')]:
            self.projection_field(key,value)
            self.execute(error='projection_'+error)

    def test_db_shape_and_existing_covering_indexes(self):
        for name,error in [('bad-key','primary_key'),('bad-price','column_types'),('bad-index','index')]:
            path=self.data/name
            path.touch()
            self.execute(error=error)
            path.unlink()

    def test_foreign_content_and_unsafe_file(self):
        self.core.write_bytes(b'foreign')
        self.execute(error='readback')
        self.core.unlink()
        self.core.symlink_to(self.data/'db-v1.php')
        self.execute(error='unsafe_path')
        self.assertTrue(self.core.is_symlink())

    def test_cache_permission_and_refresh_overlap(self):
        with self.lock.open() as handle:
            fcntl.flock(handle,fcntl.LOCK_EX)
            self.execute(error='refresh_busy')
        self.cache.chmod(0o755)
        self.execute(error='target')


if __name__=='__main__':
    unittest.main()
