"""Rank-only successor: exact code scope, original adaptive release remains immutable."""
import hashlib,json,subprocess,tempfile,unittest,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts/deploy'))
import deliver_hotel_offers as delivery
RANK={'top500-price-adaptive-v1.php':'bb241fd793d1dcf676eef41ac7b2028b2924c112f7079641cf6d98679f96839f','top500-daily-collector-v1.php':'429ac708d5ae697965564d5eb2862fed46ecdfc84709832695577b552cb3060d'}
REF='e922b6878ef4e818fdab72ebb373a1b54fe1cb80'
BUNDLE='af2601bd3c9eaa7776193a5dafeff90597eb4da47688e5d6511e8b0a1cfb21ed'
sha=lambda x:hashlib.sha256(x).hexdigest()
class RankSuccessor(unittest.TestCase):
 def test_exact_tuple_two_files(self):
    old=delivery.ADAPTIVE_PINS;self.assertEqual({name:sha(subprocess.check_output(['git','show',REF+':v2/data/'+name],cwd=ROOT)) for name in old},old)
    new=dict(old,**RANK);self.assertEqual({name:sha(subprocess.check_output(['git','show','1adf8d9082c4c5f0b6f4517e2542a158a8844da5:v2/data/'+name],cwd=ROOT)) for name in new},new)
    self.assertEqual(sha(' '.join(new.values()).encode()),BUNDLE);self.assertEqual(sum(old[name]!=new[name] for name in old),2)
    source=(ROOT/'scripts/deploy/switch_price_rank_successor.php').read_text();self.assertIn(BUNDLE,source)
    for forbidden in ('monitor-price-after-collection-v1.jsonl','journal-prepare.lock','--ready-write','--native-receipt','crontab'):
        self.assertNotIn(forbidden,source)
    self.assertIn("GET_LOCK('anytour_top500_monthly_v1',0)",source);self.assertIn("hm_lock($timerDir.'/timer.lock')",source)
 def test_php_tuple(self):
    code='require $argv[1]."/scripts/deploy/install_hotel_monitor.php";require $argv[1]."/scripts/deploy/switch_hotel_coverage.php";require $argv[1]."/scripts/deploy/switch_price_adaptive.php";require $argv[1]."/scripts/deploy/switch_price_rank_successor.php";echo json_encode([hpr_tuple(false),hpr_tuple(true)]);'
    old,new=json.loads(subprocess.check_output(['php','-r',code,str(ROOT)]));self.assertEqual(old,delivery.ADAPTIVE_PINS);self.assertEqual(new,dict(old,**RANK))
 def test_atomic_two_file_rollback(self):
    with tempfile.TemporaryDirectory() as tmp:
        p=Path(tmp);(p/'backup').mkdir(mode=0o700)
        for name in ('one.php','two.php'):(p/name).write_text('<?php // previous '+name+'\n');(p/name).chmod(0o640)
        before={x:(p/x).read_bytes() for x in ('one.php','two.php')};inodes={x:(p/x).stat().st_ino for x in before}
        script=p/'fixture.php';script.write_text('''<?php
require $argv[1].'/scripts/deploy/install_hotel_monitor.php';require $argv[1].'/scripts/deploy/switch_hotel_coverage.php';require $argv[1].'/scripts/deploy/switch_price_adaptive.php';
$entries=[];foreach(['one.php','two.php'] as $name){$live=$argv[2].'/'.$name;$body="<?php // successor $name\n";$entries[$name]=['live'=>$live,'before'=>hash_file('sha256',$live),'after'=>hash('sha256',$body),'bytes'=>$body,'mode'=>0640,'lint'=>true];}
try{hpa_transaction($entries,$argv[2].'/backup',fileowner($argv[2].'/one.php'),static function(){},static function(){throw new RuntimeException('fixture');});exit(5);}catch(Throwable $e){echo $e->getMessage();}
''')
        self.assertEqual(subprocess.check_output(['php',str(script),str(ROOT),tmp]),b'stop_adaptive_restored')
        for x in before:self.assertEqual((p/x).read_bytes(),before[x]);self.assertEqual((p/x).stat().st_ino,inodes[x])
if __name__=='__main__':unittest.main()
