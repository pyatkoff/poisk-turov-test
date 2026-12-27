"""One-file annual scout successor plus immutable plan; original provider budget unchanged."""
import hashlib,json,subprocess,unittest,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts/deploy'))
import deliver_hotel_offers as delivery
RANK={'top500-price-adaptive-v1.php':'bb241fd793d1dcf676eef41ac7b2028b2924c112f7079641cf6d98679f96839f','top500-daily-collector-v1.php':'429ac708d5ae697965564d5eb2862fed46ecdfc84709832695577b552cb3060d'}
SINGLE={'top500-daily-collector-v1.php':'eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796'}
YIELD={'top500-daily-collector-v1.php':'fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573'}
NEW={'top500-daily-collector-v1.php':'f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa'}
BUNDLE='4c7b833730a939100317797d0807590eaae775f24d62fa7e121732edbcd9ef83'
sha=lambda x:hashlib.sha256(x).hexdigest()
class ScoutPilot(unittest.TestCase):
 def test_exact_one_file(self):
    old=dict(delivery.ADAPTIVE_PINS,**RANK,**{}) ; old.update(SINGLE);old.update(YIELD);new=dict(old,**NEW)
    self.assertEqual({name:sha(subprocess.check_output(['git','show','ea23b63d4491406f3df11e022a27292a801903db:v2/data/'+name],cwd=ROOT)) for name in new},new)
    self.assertEqual(sum(old[name]!=new[name] for name in old),1);self.assertEqual(sha(' '.join(new.values()).encode()),BUNDLE)
    source=(ROOT/'scripts/deploy/switch_price_scout_pilot.php').read_text();self.assertIn(BUNDLE,source)
    for forbidden in ('monitor-price-after-collection-v1.jsonl','journal-prepare.lock','--ready-write','--native-receipt','crontab'):
        self.assertNotIn(forbidden,source)
    self.assertIn("GET_LOCK('anytour_top500_monthly_v1',0)",source);self.assertIn("hm_lock($timerDir+'/timer.lock')".replace('+','.'),source)
 def test_plan_and_scope(self):
    raw=(ROOT/'scripts/deploy/price-scout-pilot-plan-20261227.json').read_bytes();self.assertEqual(sha(raw),'23d9a6c09911c705fecf781eab6804c624c2771dfd8d2dee112e12a9d4793121');p=json.loads(raw);self.assertEqual(len(p['groups']),8);self.assertEqual(len(set(x['country_id'] for x in p['groups'])),8)
 def test_php_tuple(self):
    code='require $argv[1]+"/scripts/deploy/install_hotel_monitor.php";require $argv[1]+"/scripts/deploy/switch_hotel_coverage.php";require $argv[1]+"/scripts/deploy/switch_price_adaptive.php";require $argv[1]+"/scripts/deploy/switch_price_rank_successor.php";require $argv[1]+"/scripts/deploy/switch_price_single_recovery.php";require $argv[1]+"/scripts/deploy/switch_price_single_yield.php";require $argv[1]+"/scripts/deploy/switch_price_scout_pilot.php";echo json_encode([hpsc_tuple(false),hpsc_tuple(true)]);'.replace('+','.')
    old,new=json.loads(subprocess.check_output(['php','-r',code,str(ROOT)]));self.assertEqual(old,dict(dict(dict(delivery.ADAPTIVE_PINS,**RANK),**SINGLE),**YIELD));self.assertEqual(new,dict(old,**NEW))
if __name__=='__main__':unittest.main()
