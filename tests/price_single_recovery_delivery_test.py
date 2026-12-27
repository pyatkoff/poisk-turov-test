"""One-file recovery successor preserves exact previous rank and fixed scope."""
import hashlib,json,subprocess,unittest,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts/deploy'))
import deliver_hotel_offers as delivery
RANK={'top500-price-adaptive-v1.php':'bb241fd793d1dcf676eef41ac7b2028b2924c112f7079641cf6d98679f96839f','top500-daily-collector-v1.php':'429ac708d5ae697965564d5eb2862fed46ecdfc84709832695577b552cb3060d'}
NEW={'top500-daily-collector-v1.php':'eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796'}
BUNDLE='867798df508c27069af822a77a18d5b05b39f1581106351ffead5275880441df'
sha=lambda x:hashlib.sha256(x).hexdigest()
class SingleRecovery(unittest.TestCase):
 def test_exact_one_file(self):
    old=dict(delivery.ADAPTIVE_PINS,**RANK);new=dict(old,**NEW)
    self.assertEqual({name:sha(subprocess.check_output(['git','show','5a7a434e817d9451cc03c0f196d7cd27605a83bf:v2/data/'+name],cwd=ROOT)) for name in new},new)
    self.assertEqual(sum(old[name]!=new[name] for name in old),1);self.assertEqual(sha(' '.join(new.values()).encode()),BUNDLE)
    source=(ROOT/'scripts/deploy/switch_price_single_recovery.php').read_text();self.assertIn(BUNDLE,source)
    for forbidden in ('monitor-price-after-collection-v1.jsonl','journal-prepare.lock','--ready-write','--native-receipt','crontab'):
        self.assertNotIn(forbidden,source)
    self.assertIn("GET_LOCK('anytour_top500_monthly_v1',0)",source);self.assertIn("hm_lock($timerDir+'/timer.lock')".replace('+','.'),source)
 def test_php_tuple(self):
    code='require $argv[1]+"/scripts/deploy/install_hotel_monitor.php";require $argv[1]+"/scripts/deploy/switch_hotel_coverage.php";require $argv[1]+"/scripts/deploy/switch_price_adaptive.php";require $argv[1]+"/scripts/deploy/switch_price_rank_successor.php";require $argv[1]+"/scripts/deploy/switch_price_single_recovery.php";echo json_encode([hps_tuple(false),hps_tuple(true)]);'.replace('+','.')
    old,new=json.loads(subprocess.check_output(['php','-r',code,str(ROOT)]));self.assertEqual(old,dict(delivery.ADAPTIVE_PINS,**RANK));self.assertEqual(new,dict(old,**NEW))
if __name__=='__main__':unittest.main()
