import io,json,unittest,datetime
from unittest.mock import patch
import native_ready_writer as w
from native_ready_app import Refuse
HEAD='a'*40
NEXT='b'*40
FILES={name:('d'*64) for name in w.SCOPED_FILES}
CHECK=lambda *a:dict(FILES)
class Child:
 def __init__(self,lines,status=0):self.stdin=io.StringIO();self.stdout=iter(lines);self.status=status
 def wait(self):return self.status
class Test(unittest.TestCase):
 def policy(self):return {'user':{'login':'pyatkoff','id':226193297},'body':'PRICE_READY_POLICY '+json.dumps({'state':'active','expires_at':'2099-01-01T00:00:00Z'})}
 def result(self):return {'native_receipt_read':False,'mode':'independent_ready_publication','new_posts':0,'supplier_calls':0,'site_writes':0,'ok':True,'ready_receipt':{'receipt_sha256':'b'*64,'generation':'c'*64},'scanned_pairs':2,'plan_offers':2,'held_pairs':0,'plan_unread':0,'channel_delivery':{'xml':{'confirmed':[1,2]},'telegram':{'existing':[1],'unchanged_terms':[],'held':{'2':'telegram_readback_pending'}},'max':{'post_writes':0}},'telegram_ads':{'registered':[],'waiting':0}}
 def test_exact_owner_exclusion_publisher_pair(self):
    self.assertEqual(w.BUNDLE, 'e9d3a619ea7e79894cc42489fce6fd95b3fe0c9926bf56dd67dcbe476dc3428a')
    self.assertEqual(w.relay.BUNDLE,w.BUNDLE)
    self.assertEqual(w.sha_file(w.Path(w.relay.__file__).resolve(),65536),w.RELAY_SHA)
 def test_ad_visibility_does_not_change_existing_post_or_scanned_pair_counts(self):
    row=self.result()
    row['channel_delivery']['telegram_waiting_ids']=[]
    row['channel_delivery']['telegram']['held']=[]
    row['channel_delivery']['telegram']['existing']=[1,2]
    for visible in ([1,2],[1],[],[1,2]):
        with self.subTest(visible=visible):
            row['channel_delivery']['xml']['confirmed']=visible
            summary=w.summarize_result(row)
            self.assertEqual((summary['state'],summary['scanned_pairs'],summary['xml_exact'],
                              summary['telegram_existing'],summary['new_posts'],summary['max_post_writes']),
                             ('published',2,len(visible),2,0,0))
    del row['channel_delivery']['xml']['confirmed']
    self.assertEqual(w.summarize_result(row)['state'],'published_report_incomplete')
 def test_fresh_each_callback(self):
    seen=[];args=[]
    def read(name,token):seen.append(name);return {'object':{'sha':HEAD}} if name=='main' else self.policy()
    child=Child(['PRICE_AUTHORITY_REQUEST main\n','PRICE_AUTHORITY_REQUEST handoff\n','MONITOR_POST_FEED_RESULT='+json.dumps(self.result())+'\n'])
    def spawn(cmd,**kw):args.extend(cmd);self.assertNotIn('GH_TOKEN',kw['env']);return child
    with patch.object(w,'sha_file',side_effect=[w.RELAY_SHA,w.BUNDLE]):result=w.run_pass('fixture',read,CHECK,spawn)
    self.assertEqual(seen,['main','main','handoff','main','main','handoff']);self.assertEqual(args[2],'--ready-write-native-scoped');self.assertEqual(result['telegram_new_pending'],1);self.assertEqual(result['max_post_writes'],0)
 def test_bad_callback(self):
    child=Child(['PRICE_AUTHORITY_REQUEST unknown\n']);read=lambda n,t:{'object':{'sha':HEAD}} if n=='main' else self.policy()
    with patch.object(w,'sha_file',side_effect=[w.RELAY_SHA,w.BUNDLE]):
      with self.assertRaises(Refuse):w.run_pass('fixture',read,CHECK,lambda *a,**kw:child)
 def test_scope_readonly(self):
    bad=self.result();bad['channel_delivery']['max']['post_writes']=1;child=Child(['MONITOR_POST_FEED_RESULT='+json.dumps(bad)+'\n']);read=lambda n,t:{'object':{'sha':HEAD}} if n=='main' else self.policy()
    with patch.object(w,'sha_file',side_effect=[w.RELAY_SHA,w.BUNDLE]):
      with self.assertRaises(Refuse):w.run_pass('fixture',read,CHECK,lambda *a,**kw:child)
 def test_busy_safe_terminal(self):
    blocked={'native_receipt_read':False,'mode':'independent_ready_publication','new_posts':0,'supplier_calls':0,'site_writes':0,'ok':False,'error':'hook_already_running'}
    child=Child(['MONITOR_POST_FEED_RESULT='+json.dumps(blocked)+'\n'],2);read=lambda n,t:{'object':{'sha':HEAD}} if n=='main' else self.policy()
    with patch.object(w,'sha_file',side_effect=[w.RELAY_SHA,w.BUNDLE]):result=w.run_pass('fixture',read,CHECK,lambda *a,**kw:child)
    self.assertEqual(result,{'state':'writer_or_verifier_busy'})
 def test_no_active_policy_never_spawns(self):
    read=lambda n,t:{'object':{'sha':HEAD}} if n=='main' else {'user':{'login':'pyatkoff','id':226193297},'body':'PRICE_READY_POLICY '+json.dumps({'state':'inactive'})}
    with patch.object(w,'sha_file',side_effect=[w.RELAY_SHA,w.BUNDLE]):result=w.run_pass('fixture',read,CHECK,lambda *a,**kw:self.fail('unexpected child'))
    self.assertEqual(result,{'state':'owner_policy_inactive'})
 def test_partial_truthful_heartbeat(self):
    body=self.result();body['result_status']='partial';body['channel_delivery']['telegram_waiting_ids']=[1,2];body['telegram_ads']['waiting']=1;body['ready_receipt']['record_marks_sha256']='d'*64
    child=Child(['MONITOR_POST_FEED_RESULT='+json.dumps(body)+'\n']); read=lambda n,t:{'object':{'sha':HEAD}} if n=='main' else self.policy()
    with patch.object(w,'sha_file',side_effect=[w.RELAY_SHA,w.BUNDLE]):result=w.run_pass('fixture',read,CHECK,lambda *a,**kw:child)
    self.assertEqual((result['result_status'],result['primary_waiting'],result['additional_waiting'],result['record_marks_sha256']),('partial',2,1,'d'*64))
 def test_php_empty_associative_arrays_are_valid(self):
    x=self.result();x['channel_delivery']['telegram']['held']=[];x['channel_delivery']['telegram_waiting_ids']=[];x['telegram_ads']['waiting']=0
    v=w.summarize_result(x);self.assertEqual((v['state'],v['telegram_new_pending'],v['additional_waiting']),('published',0,0))
 def test_ready_evidence(self):
    x=self.result()
    x.update(ready_issues=['primary','verification'],ready_primary_pending=1,ready_additional_pending=0,
             ready_active_held=0,no_fresh_observation_pairs=3,result_status='partial')
    v=w.summarize_result(x)
    for k in ('result_status','ready_issues','ready_primary_pending','ready_additional_pending','ready_active_held','no_fresh_observation_pairs'):
        self.assertEqual(v[k],x[k])
    self.assertIsNone(w.summarize_result(dict(x,ready_issues=['unknown']))['ready_issues'])
    self.assertIsNone(w.summarize_result(dict(x,ready_primary_pending=False))['ready_primary_pending'])
    self.assertIsNone(w.summarize_result(self.result())['ready_issues'])
    self.assertEqual(w.summarize_result(dict(x,ready_issues=[]))['ready_issues'],[])
 def test_optional_counter_missing_is_not_zero(self):
    x=self.result();x['channel_delivery'].pop('telegram_waiting_ids',None);x['telegram_ads']['waiting']=[]
    v=w.summarize_result(x);self.assertEqual(v['state'],'published_report_incomplete');self.assertIsNone(v['primary_waiting']);self.assertEqual(v['additional_waiting'],0)
 def test_scoped_unrelated_main_change_retains_real_ref(self):
    refs=iter([HEAD,HEAD,NEXT,NEXT,NEXT]);checked=[]
    def read(name,token):return {'object':{'sha':next(refs)}} if name=='main' else self.policy()
    def check(head,token):checked.append(head);return dict(FILES)
    old,dig,reader=w.scoped_reader('fixture',read,check)
    first=reader('main');second=reader('main')
    self.assertEqual(old,HEAD);self.assertEqual(first['object']['sha'],NEXT);self.assertEqual(first['price_scope']['head'],NEXT)
    self.assertEqual(first['price_scope']['scope_sha256'],dig);self.assertEqual(second['price_scope']['scope_sha256'],dig)
    self.assertEqual(checked,[HEAD,NEXT])
 def test_publisher_file_change_stops(self):
    refs=iter([HEAD,HEAD,NEXT])
    def read(name,token):return {'object':{'sha':next(refs)}}
    def check(head,token):
      f=dict(FILES)
      if head==NEXT:f['scripts/deploy/native_ready_writer.py']='e'*64
      return f
    _,_,reader=w.scoped_reader('fixture',read,check)
    with self.assertRaisesRegex(Refuse,'NATIVE_SCOPE_CHANGED'):reader('main')
 def test_reference_moves_during_scope_read_stops(self):
    refs=iter([HEAD,HEAD,NEXT,'c'*40])
    _,_,reader=w.scoped_reader('fixture',lambda *a:{'object':{'sha':next(refs)}},CHECK)
    with self.assertRaisesRegex(Refuse,'NATIVE_MAIN_CHANGED'):reader('main')
 def test_refusal_error_preserved_but_not_accepted(self):
    x=self.result();x['ok']=False;x['error']='ready_pass_authority';child=Child(['MONITOR_POST_FEED_RESULT='+json.dumps(x)+'\n'],2)
    read=lambda n,t:{'object':{'sha':HEAD}} if n=='main' else self.policy()
    with patch.object(w,'sha_file',side_effect=[w.RELAY_SHA,w.BUNDLE]):
      with self.assertRaises(Refuse) as ctx:w.run_pass('fixture',read,CHECK,lambda *a,**kw:child)
    self.assertEqual(ctx.exception.hook_error,'ready_pass_authority')
    self.assertEqual(ctx.exception.hook_exit,2)
if __name__=='__main__':unittest.main()
