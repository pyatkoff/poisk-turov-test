"""Preexpiry singleton refresh priority, exact collector-only install."""
import hashlib,json,subprocess,unittest,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts/deploy'))
import deliver_hotel_offers as delivery
RANK={'top500-price-adaptive-v1.php':'bb241fd793d1dcf676eef41ac7b2028b2924c112f7079641cf6d98679f96839f','top500-daily-collector-v1.php':'429ac708d5ae697965564d5eb2862fed46ecdfc84709832695577b552cb3060d'}
SINGLE={'top500-daily-collector-v1.php':'eb081816522131ecf5622537640bd349b29f3c1779091163a793f5ae250a8796'}
YIELD={'top500-daily-collector-v1.php':'fb3643a57bef78dfc921900abf2267646f62c0640f2dd3f1c23f8b29ce689573'}
SCOUT={'top500-daily-collector-v1.php':'f4b72414a7d7026417f10b7b4ef739706a81e1610d168efc4868abf99fe7dcfa'}
REFERENCE={'top500-daily-collector-v1.php':'51ae3aff4350fc8dfaf955b96d9fe31281586775122ffc855c8d0d40fafc97c6'}
FOCUS={'top500-daily-collector-v1.php':'82a1cadeacc18aacfd8bba39b2f09dfbcec08a4c68f18d59295d0891bdb15f1a'}
SHADOW={'top500-daily-collector-v1.php':'6c74bdc869ceb3187abb33fdf0dc14f370a138123049b1573a8e86290478d01f'}
GAPHINT={'top500-daily-collector-v1.php':'9e253d65b3a0185128f773dd7545d2bf18de850b9aef976319bd02660d32725b'}
ADJACENT={'top500-daily-collector-v1.php':'ea70217177c93a002c6f2c9d0bb42dca60d3fdc4a60171eef6c274e9a3eb77d3'}
PREEXPIRY={'top500-daily-collector-v1.php':'c570423d7b2523fac6c5964a16f2038f717f548dcc20dc639df1ef7171f50394'}
OLD241={'top500-daily-collector-v1.php':'d0c7acab5c07e03f6aa824465d00c65eef7f6711ca8c5c20dc03234895557ad4'}
NEW={'top500-daily-collector-v1.php':'90d5b295d6342b20cd6dc81d2c112974e2ae7de484500290180ef874146e72a6'}
FALLBACK={'top500-daily-collector-v1.php':'4548a76505ad74c02edc8ed010c3d624e7d50e45b72e9ed6140582f7ab0c22f9'}
FALLBACK_BUNDLE='ab4a89ac215428e618dd89890d6ead21ad4188eca9bfd8dc3c67baccd48ed2b2'
LEAD90={'top500-daily-collector-v1.php':'83ce7ff22a804cc37513e2beb2a191771c07474e2eaf4ff408f42526c5d2395c'}
LEAD90_BUNDLE='2f05f8f83940fd136e344e5574cc3d875eb521f604ff32ecc0a61481ae92cb0d'
PERSISTENCE={'top500-daily-collector-v1.php':'d4e06f442d4b3af2720f37eb3367aa81744e8b36855d3a449199e3ce492c45fb'}
PERSISTENCE_BUNDLE='9cda1eb47e58cc967856d907ba0a482b347d353398211ae9301ea4bf26327dec'
OWNER5={'top500-daily-collector-v1.php':'754d444f1300ba613e3ca0753e0ded4916113c21572da65c3b5dc10f292ab82f'}
OWNER5_BUNDLE='9e74c7e43b5869a0a60c7d2887cd8fac98657378631be980a5def699cd3984ce'
BUNDLE='7edea645a4470d5ba334ac1e8d65698d112402ebcddf55042e469eb72c89ea48'
sha=lambda x:hashlib.sha256(x).hexdigest()
class OwnerExclusion(unittest.TestCase):
 def test_exact_one_file(self):
    old=dict(delivery.ADAPTIVE_PINS,**RANK,**{}) ; old.update(SINGLE);old.update(YIELD);old.update(SCOUT);old.update(REFERENCE);old.update(FOCUS);old.update(SHADOW);old.update(GAPHINT);old.update(ADJACENT);old.update(PREEXPIRY);old.update(OLD241);new=dict(old,**NEW)
    self.assertEqual({name:sha((ROOT/'v2/data'/name).read_bytes()) for name in new},dict(new,**OWNER5))
    self.assertEqual(sum(old[name]!=new[name] for name in old),1);self.assertEqual(sha(' '.join(new.values()).encode()),BUNDLE)
    source=(ROOT/'scripts/deploy/switch_price_owner_exclusion.php').read_text();self.assertIn(BUNDLE,source)
    for forbidden in ('monitor-price-after-collection-v1.jsonl','journal-prepare.lock','--ready-write','--native-receipt','crontab','focus_module_write','focus_module_create'):
        self.assertNotIn(forbidden,source)
    self.assertIn("GET_LOCK('anytour_top500_monthly_v1',0)",source);self.assertIn("hm_lock($timerDir+'/timer.lock')".replace('+','.'),source)
 def test_plan_and_scope(self):
    self.assertEqual(sha((ROOT/'v2/data/top500-price-annual-focus-shadow-v1.php').read_bytes()),'eedaea38455af6c9af262253536a6b722fed0538a42ef1c400d78a0654799efb');self.assertIn('eedaea38455af6c9af262253536a6b722fed0538a42ef1c400d78a0654799efb',(ROOT/'v2/data/top500-daily-collector-v1.php').read_text())
    raw=(ROOT/'scripts/deploy/price-reference-cohorts-20261227.json').read_bytes();self.assertEqual(sha(raw),'0112631aa1b0438a0294122ea8a44e319be843d781faf7bb574d7835ff791585');p=json.loads(raw);self.assertEqual(len(p['countries']),15);self.assertEqual(sum(len(x['reference_ids']) for x in p['countries']),256);self.assertEqual(sum(x['roster'] for x in p['countries'] if not x['reference_ids']),15)
 def test_php_tuple(self):
    code='require $argv[1]+"/scripts/deploy/install_hotel_monitor.php";require $argv[1]+"/scripts/deploy/switch_hotel_coverage.php";require $argv[1]+"/scripts/deploy/switch_price_adaptive.php";require $argv[1]+"/scripts/deploy/switch_price_rank_successor.php";require $argv[1]+"/scripts/deploy/switch_price_single_recovery.php";require $argv[1]+"/scripts/deploy/switch_price_single_yield.php";require $argv[1]+"/scripts/deploy/switch_price_scout_pilot.php";require $argv[1]+"/scripts/deploy/switch_price_reference.php";require $argv[1]+"/scripts/deploy/switch_price_focus.php";require $argv[1]+"/scripts/deploy/switch_price_focus_shadow.php";require $argv[1]+"/scripts/deploy/switch_price_gap_hint.php";require $argv[1]+"/scripts/deploy/switch_price_focus_adjacent.php";require $argv[1]+"/scripts/deploy/switch_price_preexpiry.php";require $argv[1]+"/scripts/deploy/switch_price_owner_exclusion.php";echo json_encode([hpoe_tuple(false),hpoe_tuple(true)]);'.replace('+','.')
    old,new=json.loads(subprocess.check_output(['php','-r',code,str(ROOT)]));self.assertEqual(old,dict(dict(dict(dict(dict(dict(delivery.ADAPTIVE_PINS,**RANK),**SINGLE),**YIELD),**SCOUT),**REFERENCE),**FOCUS)|SHADOW|GAPHINT|ADJACENT|PREEXPIRY|OLD241);self.assertEqual(new,dict(old,**NEW))
    fallback_code=code.replace('echo json_encode([hpoe_tuple(false),hpoe_tuple(true)]);','require $argv[1]."/scripts/deploy/switch_price_preexpiry_single_fallback.php";echo json_encode([hpsf_tuple(false),hpsf_tuple(true)]);')
    predecessor,successor=json.loads(subprocess.check_output(['php','-r',fallback_code,str(ROOT)]))
    self.assertEqual(predecessor,new);self.assertEqual(successor,dict(new,**FALLBACK))
    self.assertEqual(sum(predecessor[k]!=successor[k] for k in predecessor),1)
    self.assertEqual(sha(' '.join(successor.values()).encode()),FALLBACK_BUNDLE)
    installer=(ROOT/'scripts/deploy/switch_price_preexpiry_single_fallback.php').read_text()
    self.assertIn(FALLBACK_BUNDLE,installer)
    for forbidden in ('monitor-price-after-collection-v1.jsonl','journal-prepare.lock','--ready-write','--native-receipt','crontab','focus_module_write','focus_module_create'):
        self.assertNotIn(forbidden,installer)
    self.assertIn("GET_LOCK('anytour_top500_monthly_v1',0)",installer)
    self.assertIn("hm_lock($timerDir.'/timer.lock')",installer)
    lead90_code=fallback_code.replace('echo json_encode([hpsf_tuple(false),hpsf_tuple(true)]);','require $argv[1]."/scripts/deploy/switch_price_preexpiry_lead90.php";echo json_encode([hpl90_tuple(false),hpl90_tuple(true)]);')
    previous,current=json.loads(subprocess.check_output(['php','-r',lead90_code,str(ROOT)]))
    self.assertEqual(previous,successor);self.assertEqual(current,dict(successor,**LEAD90))
    self.assertEqual(sum(previous[k]!=current[k] for k in previous),1)
    self.assertEqual(sha(' '.join(current.values()).encode()),LEAD90_BUNDLE)
    installer=(ROOT/'scripts/deploy/switch_price_preexpiry_lead90.php').read_text()
    self.assertIn(LEAD90_BUNDLE,installer);self.assertIn('TOP500_PREEXPIRY_SINGLE_LEAD_SECONDS!==5400',installer)
    for forbidden in ('monitor-price-after-collection-v1.jsonl','journal-prepare.lock','--ready-write','--native-receipt','crontab','focus_module_write','focus_module_create'):
        self.assertNotIn(forbidden,installer)
    self.assertIn("GET_LOCK('anytour_top500_monthly_v1',0)",installer)
    self.assertIn("hm_lock($timerDir.'/timer.lock')",installer)

    lock_code=lead90_code.replace('echo json_encode([hpl90_tuple(false),hpl90_tuple(true)]);','require $argv[1]."/scripts/deploy/switch_price_persistence_lock.php";echo json_encode([hplr_tuple(false),hplr_tuple(true)]);')
    predecessor,successor=json.loads(subprocess.check_output(['php','-r',lock_code,str(ROOT)]))
    self.assertEqual(predecessor,current);self.assertEqual(successor,dict(current,**PERSISTENCE))
    self.assertEqual(sum(predecessor[k]!=successor[k] for k in predecessor),1)
    self.assertEqual(sha(' '.join(successor.values()).encode()),PERSISTENCE_BUNDLE)
    installer=(ROOT/'scripts/deploy/switch_price_persistence_lock.php').read_text()
    self.assertIn(PERSISTENCE_BUNDLE,installer);self.assertIn("ReflectionFunction('top500_daily_persist')",installer)
    for forbidden in ('monitor-price-after-collection-v1.jsonl','journal-prepare.lock','--ready-write','--native-receipt','crontab','focus_module_write','focus_module_create'):
        self.assertNotIn(forbidden,installer)
    self.assertIn("GET_LOCK('anytour_top500_monthly_v1',0)",installer)
    self.assertIn("hm_lock($timerDir.'/timer.lock')",installer)

    owner5_code=lock_code.replace('echo json_encode([hplr_tuple(false),hplr_tuple(true)]);','require $argv[1]."/scripts/deploy/switch_price_owner_exclusion5.php";echo json_encode([hpo5_tuple(false),hpo5_tuple(true)]);')
    previous,current=json.loads(subprocess.check_output(['php','-r',owner5_code,str(ROOT)]))
    self.assertEqual(previous,successor);self.assertEqual(current,dict(successor,**OWNER5))
    self.assertEqual(sum(previous[k]!=current[k] for k in previous),1)
    self.assertEqual(sha(' '.join(current.values()).encode()),OWNER5_BUNDLE)
    installer=(ROOT/'scripts/deploy/switch_price_owner_exclusion5.php').read_text()
    self.assertIn(OWNER5_BUNDLE,installer);self.assertIn('e47ec1cfe45bbb902a52eb2d0540137dbaa8f55072399db3bcfe24132f3034cb',installer)

if __name__=='__main__':unittest.main()
