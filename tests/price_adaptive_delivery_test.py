"""Offline exact package and transaction proof; no network, SQL or cron."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts/deploy'))
import deliver_hotel_offers as delivery
import anytour_data_bootstrap_scope as scope

def sha(raw): return hashlib.sha256(raw).hexdigest()
ADAPTIVE_APPROVED_REF='e922b6878ef4e818fdab72ebb373a1b54fe1cb80'
def original(path):return subprocess.check_output(['git','show',ADAPTIVE_APPROVED_REF+':'+path],cwd=ROOT)
RANK_PINS={'top500-price-adaptive-v1.php':'bb241fd793d1dcf676eef41ac7b2028b2924c112f7079641cf6d98679f96839f','top500-daily-collector-v1.php':'429ac708d5ae697965564d5eb2862fed46ecdfc84709832695577b552cb3060d'}

class AdaptiveRelease(unittest.TestCase):
    def test_exact_scope_and_operator_admission(self):
        self.assertEqual(len(scope.ADAPTIVE_RELEASE),25)
        paths=sorted(scope.ADAPTIVE_RELEASE)
        self.assertEqual(scope.choose_scope('push',paths)['mode'],'validate-only')
        for other in (paths[:-1],paths+['v2/data/db-v1.php']):
            with self.assertRaises(scope.ScopeError):scope.choose_scope('push',other)
        with self.assertRaises(scope.ScopeError):scope.choose_scope('push',paths,[paths[0]])
        for mode in delivery.ADAPTIVE_TARGETS:
            env=dict(GITHUB_REPOSITORY='pyatkoff/poisk-turov-test',GITHUB_REF='refs/heads/main',
                     GITHUB_ACTOR='pyatkoff',GITHUB_ACTOR_ID='226193297',GITHUB_RUN_ATTEMPT='1',
                     GITHUB_SHA='a'*40,GITHUB_EVENT_NAME='workflow_dispatch',GITHUB_TRIGGERING_ACTOR='pyatkoff',
                     REVIEWED_SHA='a'*40,CORE_SHA256=delivery.ADAPTIVE_BUNDLE)
            delivery.require_event(env,mode)
            for key,value in [('GITHUB_EVENT_NAME','push'),('GITHUB_RUN_ATTEMPT','2'),('CORE_SHA256','0'*64),
                              ('GITHUB_REF','refs/heads/other'),('REVIEWED_SHA','b'*40),('GITHUB_TRIGGERING_ACTOR','other')]:
                with self.assertRaises(delivery.Stop):delivery.require_event(dict(env,**{key:value}),mode)
            action=mode.removeprefix('hotel-offers-'); state='adaptive' if action=='adaptive-install' else 'rollback'
            row=f'HOTEL_PRICE_ADAPTIVE_OK {action} {delivery.ADAPTIVE_BUNDLE} mode={state}'
            delivery.adaptive_receipt(mode,delivery.ADAPTIVE_BUNDLE,[row])
            for bad in ([],[row+' extra'],[row,row],[row.replace(state,'other')]):
                with self.assertRaises(delivery.Stop):delivery.adaptive_receipt(mode,delivery.ADAPTIVE_BUNDLE,bad)

    def test_immutable_payload_and_no_pair_admission(self):
        self.assertEqual(scope.ADAPTIVE_BUNDLE,delivery.ADAPTIVE_BUNDLE)
        self.assertEqual({name:sha(original('v2/data/'+name)) for name in delivery.ADAPTIVE_PINS},delivery.ADAPTIVE_PINS)
        self.assertEqual(sha(' '.join(delivery.ADAPTIVE_PINS.values()).encode()),delivery.ADAPTIVE_BUNDLE)
        def local(args,**kw):
            self.assertEqual(args[:2],['git','show'])
            return original(args[2].split(':',1)[1])
        with patch.object(delivery,'run',side_effect=local):
            for mode in ('adaptive-install','adaptive-rollback'):
                digest,packet=delivery.prepare(mode,'a'*40)
                self.assertEqual(digest,delivery.ADAPTIVE_BUNDLE)
                data=json.loads(packet.decode().split(f"adaptive_switch('{mode}',json_decode('",1)[1].split("'",1)[0])
                if mode=='adaptive-install':
                    self.assertEqual(list(data),list(delivery.ADAPTIVE_PINS))
                    for name,(pin,body) in data.items():self.assertEqual(sha(base64.b64decode(body)),pin)
                else:self.assertEqual(data,[])
                with tempfile.NamedTemporaryFile(suffix='.php') as f:
                    f.write(packet);f.flush();subprocess.run(['php','-l',f.name],check=True,capture_output=True)
            with self.assertRaises(delivery.Stop):delivery.prepare('coverage-update','a'*40)
        def tamper(args,**kw):
            body=local(args,**kw)
            return body+b'x' if args[2].endswith('top500-price-raw-rank-v1.php') else body
        with patch.object(delivery,'run',side_effect=tamper):
            for mode in ('adaptive-install','adaptive-rollback'):
                with self.assertRaisesRegex(delivery.Stop,'adaptive_source_drift'):delivery.prepare(mode,'a'*40)

    def test_transaction_real_inode_exchange_and_rollback(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp); (path/'data').mkdir(); (path/'backup').mkdir(mode=0o700)
            live=path/'data'/'old.php';live.write_text('<?php // old\n');live.chmod(0o640)
            inode=live.stat().st_ino; initial=live.read_bytes()
            new=path/'data'/'new.php'
            php="""<?php
require $argv[1].'/scripts/deploy/install_hotel_monitor.php';
require $argv[1].'/scripts/deploy/switch_hotel_coverage.php';
require $argv[1].'/scripts/deploy/switch_price_adaptive.php';
$root=$argv[2];$old=$root.'/data/old.php';$new=$root.'/data/new.php';
$entry=static fn($live,$before,$body)=>['live'=>$live,'before'=>$before,'after'=>hash('sha256',$body),'bytes'=>$body,'mode'=>0640,'lint'=>true];
$entries=['new.php'=>$entry($new,null,"<?php // new dependency\n"),'old.php'=>$entry($old,hash_file('sha256',$old),"<?php // replacement\n")];
try{
    hpa_transaction($entries,$root.'/backup',fileowner($old),static function(){},static function()use($argv){
        if($argv[3]==='fail')throw new RuntimeException('fixture_failure');
    });
    if($argv[3]!=='success')exit(5);
}catch(Throwable $e){if($argv[3]==='success')throw $e;echo $e->getMessage();}
"""
            script=path/'fixture.php';script.write_text(php)
            result=subprocess.run(['php',str(script),str(ROOT),temp,'fail'],capture_output=True,check=True)
            self.assertEqual(result.stdout,b'stop_adaptive_restored')
            self.assertEqual(live.read_bytes(),initial);self.assertEqual(live.stat().st_ino,inode);self.assertFalse(new.exists())
            (path/'backup2').mkdir();(path/'backup').rename(path/'failed-backup');(path/'backup2').rename(path/'backup')
            subprocess.run(['php',str(script),str(ROOT),temp,'success'],check=True,capture_output=True)
            self.assertEqual((path/'backup'/'old.php').stat().st_ino,inode)
            self.assertEqual(new.read_text(),'<?php // new dependency\n')
            self.assertEqual(live.read_text(),'<?php // replacement\n')

    def test_observer_exact_tuple(self):
        text=(ROOT/'.github/workflows/price-native-observer-2115.yml').read_text()
        start=text.index('          function verifyInstalledFiles(')
        end=text.index('          function readReceipt(',start)
        source=text[start:end]
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp); data=path/'data'; data.mkdir()
            old={'top500-daily-collector-v1.php':delivery.REVIEWED_COLLECTOR,
                 'top500-monthly-plan-v1.php':'1846b44cf46fd9977566f665bb3b4f39cfa746f51f829c67e0107d713dc832f2'}
            timer='911e0c8836b29b82049072f6c42665c1e4bd89fe2cb2b4050963a9093c9e7f33'
            publisher=re.search(r"'monitor-price-hook.php' => \[\s+'([0-9a-f]{64})'",source).group(1)
            fixed={'hotel-price-timer-v1.php':timer,'monitor-price-hook.php':publisher}
            for name,pin in fixed.items():
                b=('fixed:'+name).encode();(data/name).write_bytes(b);source=source.replace(pin,sha(b))
            for name,pin in old.items():source=source.replace(pin,sha(('old:'+name).encode()))
            for name,pin in delivery.ADAPTIVE_PINS.items():source=source.replace(pin,sha(('new:'+name).encode()))
            for name,pin in RANK_PINS.items():source=source.replace(pin,sha(('rank:'+name).encode()))
            source=source.replace('eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796',sha(b'single:top500-daily-collector-v1.php'))
            source=source.replace('fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573',sha(b'yield:top500-daily-collector-v1.php'))
            source=source.replace('f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa',sha(b'scout:top500-daily-collector-v1.php'))
            source=source.replace('51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6',sha(b'reference:top500-daily-collector-v1.php'))
            source=source.replace('82a1cadeacc18aacfd8bba39b2f09dfbcec08a4c68f18d59295d0891bdb15f1a',sha(b'focus:top500-daily-collector-v1.php'))
            source=source.replace('6c74bdc869ceb3187abb33fdf0dc14f370a138123049b1573a8e86290478d01f',sha(b'focus-shadow:top500-daily-collector-v1.php'))
            source=source.replace('9e253d65b3a0185128f773dd7545d2bf18de850b9aef976319bd02660d32725b',sha(b'gap-hint:top500-daily-collector-v1.php'))
            source=source.replace('ea70217177c93a002c6f2c9d0bb42dca60d3fdc4a60171eef6c274e9a3eb77d3',sha(b'focus-adjacent:top500-daily-collector-v1.php'))
            source=source.replace('c570423d7b2523fac6c5964a16f2038f717f548dcc20dc639df1ef7171f50394',sha(b'preexpiry:top500-daily-collector-v1.php'))
            source=source.replace('d0c7acab5c07e03f6aa824465d00c65eef7f6711ca8c5c20dc03234895557ad4',sha(b'owner-exclusion:top500-daily-collector-v1.php'))
            source=source.replace('90d5b295d6342b20cd6dc81d2c112974e2ae7de484500290180ef874146e72a6',sha(b'owner-exclusion47:top500-daily-collector-v1.php'))
            source=source.replace('4548a76505ad74c02edc8ed010c3d624e7d50e45b72e9ed6140582f7ab0c22f9',sha(b'preexpiry-single-fallback:top500-daily-collector-v1.php'))
            source=source.replace('83ce7ff22a804cc37513e2beb2a191771c07474e2eaf4ff408f42526c5d2395c',sha(b'preexpiry-lead90:top500-daily-collector-v1.php'))
            source=source.replace('d4e06f442d4b3af2720f37eb3367aa81744e8b36855d3a449199e3ce492c45fb',sha(b'persistence-lock:top500-daily-collector-v1.php'))
            source=source.replace('754d444f1300ba613e3ca0753e0ded4916113c21572da65c3b5dc10f292ab82f',sha(b'owner-exclusion5:top500-daily-collector-v1.php'))
            script=path/'observer.php';script.write_text("<?php\nconst DATA = "+repr(str(data))+";\n"+source+"\nverifyInstalledFiles();\n")
            def verify(ok):
                result=subprocess.run(['php',str(script)],capture_output=True)
                self.assertEqual(result.returncode==0,ok,result.stderr)
            for name in old:(data/name).write_text('old:'+name)
            verify(True)
            for name in delivery.ADAPTIVE_PINS:(data/name).write_text('new:'+name)
            verify(True)
            for name in RANK_PINS:(data/name).write_text('rank:'+name)
            verify(True)
            (data/'top500-daily-collector-v1.php').write_text('single:top500-daily-collector-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('yield:top500-daily-collector-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('scout:top500-daily-collector-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('reference:top500-daily-collector-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('focus:top500-daily-collector-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('focus-shadow:top500-daily-collector-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('gap-hint:top500-daily-collector-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('focus-adjacent:top500-daily-collector-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('preexpiry:top500-daily-collector-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('owner-exclusion:top500-daily-collector-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('owner-exclusion47:top500-daily-collector-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('preexpiry-single-fallback:top500-daily-collector-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('preexpiry-lead90:top500-daily-collector-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('persistence-lock:top500-daily-collector-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('owner-exclusion5:top500-daily-collector-v1.php');verify(True)
            (data/'top500-price-adaptive-v1.php').write_text('new:top500-price-adaptive-v1.php');verify(False)
            (data/'top500-price-adaptive-v1.php').write_text('rank:top500-price-adaptive-v1.php');verify(True)
            (data/'top500-daily-collector-v1.php').write_text('focus:top500-daily-collector-v1.php');verify(True)
            (data/'top500-price-adaptive-v1.php').write_text('new:top500-price-adaptive-v1.php');verify(False)
            (data/'top500-price-adaptive-v1.php').write_text('rank:top500-price-adaptive-v1.php')
            (data/'top500-daily-collector-v1.php').write_text('reference:top500-daily-collector-v1.php');verify(True)
            (data/'top500-price-adaptive-v1.php').write_text('new:top500-price-adaptive-v1.php');verify(False)
            (data/'top500-price-adaptive-v1.php').write_text('rank:top500-price-adaptive-v1.php')
            (data/'top500-daily-collector-v1.php').write_text('scout:top500-daily-collector-v1.php');verify(True)
            (data/'top500-price-adaptive-v1.php').write_text('new:top500-price-adaptive-v1.php');verify(False)
            (data/'top500-price-adaptive-v1.php').write_text('rank:top500-price-adaptive-v1.php')
            (data/'top500-daily-collector-v1.php').write_text('yield:top500-daily-collector-v1.php');verify(True)
            (data/'top500-price-adaptive-v1.php').write_text('new:top500-price-adaptive-v1.php');verify(False)
            (data/'top500-price-adaptive-v1.php').write_text('rank:top500-price-adaptive-v1.php')
            (data/'top500-daily-collector-v1.php').write_text('single:top500-daily-collector-v1.php');verify(True)
            (data/'top500-price-adaptive-v1.php').write_text('new:top500-price-adaptive-v1.php');verify(False)
            (data/'top500-price-adaptive-v1.php').write_text('rank:top500-price-adaptive-v1.php')
            (data/'top500-daily-collector-v1.php').write_text('rank:top500-daily-collector-v1.php');verify(True)
            for name in RANK_PINS:
                (data/name).write_text('new:'+name);verify(False);(data/name).write_text('rank:'+name)
            for name in RANK_PINS:(data/name).write_text('new:'+name)
            verify(True)
            for name in delivery.ADAPTIVE_PINS:
                (data/name).write_text('drift');verify(False);(data/name).write_text('new:'+name)
            (data/'top500-daily-collector-v1.php').write_text('old:top500-daily-collector-v1.php')
            verify(False)

if __name__=='__main__':unittest.main()
