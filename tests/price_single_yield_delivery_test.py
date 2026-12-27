"""One-file yield successor preserves exact previous single recovery and fixed scope."""
import hashlib,json,subprocess,unittest,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts/deploy'))
import deliver_hotel_offers as delivery
RANK={'top500-price-adaptive-v1.php':'bb241fd793d1dcf676eef41ac7b2028b2924c112f7079641cf6d98679f96839f','top500-daily-collector-v1.php':'429ac708d5ae697965564d5eb2862fed46ecdfc84709832695577b552cb3060d'}
SINGLE={'top500-daily-collector-v1.php':'eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796'}
NEW={'top500-daily-collector-v1.php':'fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573'}
BUNDLE='8e9be5bb469bf2066c8c2f94f9c0cb5a43aee43d6de21874296a491cc5b1bcb5'
sha=lambda x:hashlib.sha256(x).hexdigest()
class SingleYield(unittest.TestCase):
 def test_exact_one_file(self):
    old=dict(delivery.ADAPTIVE_PINS,**RANK,**{}) ; old.update(SINGLE);new=dict(old,**NEW)
    self.assertEqual({name:sha(subprocess.check_output(['git','show','333d4dbab3c85e98644842b7411f6f1ea4ada52a:v2/data/'+name],cwd=ROOT)) for name in new},new)
    self.assertEqual(sum(old[name]!=new[name] for name in old),1);self.assertEqual(sha(' '.join(new.values()).encode()),BUNDLE)
    source=(ROOT/'scripts/deploy/switch_price_single_yield.php').read_text();self.assertIn(BUNDLE,source)
    for forbidden in ('monitor-price-after-collection-v1.jsonl','journal-prepare.lock','--ready-write','--native-receipt','crontab'):
        self.assertNotIn(forbidden,source)
    self.assertIn("GET_LOCK('anytour_top500_monthly_v1',0)",source);self.assertIn("hm_lock($timerDir+'/timer.lock')".replace('+','.'),source)
 def test_php_tuple(self):
    code='require $argv[1]+"/scripts/deploy/install_hotel_monitor.php";require $argv[1]+"/scripts/deploy/switch_hotel_coverage.php";require $argv[1]+"/scripts/deploy/switch_price_adaptive.php";require $argv[1]+"/scripts/deploy/switch_price_rank_successor.php";require $argv[1]+"/scripts/deploy/switch_price_single_recovery.php";require $argv[1]+"/scripts/deploy/switch_price_single_yield.php";echo json_encode([hpy_tuple(false),hpy_tuple(true)]);'.replace('+','.')
    old,new=json.loads(subprocess.check_output(['php','-r',code,str(ROOT)]));self.assertEqual(old,dict(dict(delivery.ADAPTIVE_PINS,**RANK),**SINGLE));self.assertEqual(new,dict(old,**NEW))
if __name__=='__main__':unittest.main()
