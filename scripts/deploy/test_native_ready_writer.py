import io,json,unittest,datetime
from unittest.mock import patch
import native_ready_writer as w
from native_ready_app import Refuse
HEAD='a'*40
class Child:
 def __init__(self,lines,status=0):self.stdin=io.StringIO();self.stdout=iter(lines);self.status=status
 def wait(self):return self.status
class Test(unittest.TestCase):
 def policy(self):return {'user':{'login':'pyatkoff','id':226193297},'body':'PRICE_READY_POLICY '+json.dumps({'state':'active','expires_at':'2099-01-01T00:00:00Z'})}
 def result(self):return {'native_receipt_read':False,'mode':'independent_ready_publication','new_posts':0,'supplier_calls':0,'site_writes':0,'ok':True,'ready_receipt':{'receipt_sha256':'b'*64,'generation':'c'*64},'scanned_pairs':2,'plan_offers':2,'held_pairs':0,'plan_unread':0,'channel_delivery':{'xml':{'confirmed':[1,2]},'telegram':{'existing':[1],'unchanged_terms':[],'held':{'2':'telegram_readback_pending'}},'max':{'post_writes':0}},'telegram_ads':{'registered':[],'waiting':0}}
 def test_fresh_each_callback(self):
    seen=[];args=[]
    def read(name,token):seen.append(name);return {'object':{'sha':HEAD}} if name=='main' else self.policy()
    child=Child(['PRICE_AUTHORITY_REQUEST main\n','PRICE_AUTHORITY_REQUEST handoff\n','MONITOR_POST_FEED_RESULT='+json.dumps(self.result())+'\n'])
    def spawn(cmd,**kw):args.extend(cmd);self.assertNotIn('GH_TOKEN',kw['env']);return child
    with patch.object(w,'sha_file',side_effect=[w.RELAY_SHA,w.BUNDLE]):result=w.run_pass('fixture',read,lambda *a:None,spawn)
    self.assertEqual(seen,['main','handoff','main','main','handoff']);self.assertEqual(args[2],'--ready-write');self.assertEqual(result['telegram_new_pending'],1);self.assertEqual(result['max_post_writes'],0)
 def test_bad_callback(self):
    child=Child(['PRICE_AUTHORITY_REQUEST unknown\n']);read=lambda n,t:{'object':{'sha':HEAD}} if n=='main' else self.policy()
    with patch.object(w,'sha_file',side_effect=[w.RELAY_SHA,w.BUNDLE]):
      with self.assertRaises(Refuse):w.run_pass('fixture',read,lambda *a:None,lambda *a,**kw:child)
 def test_scope_readonly(self):
    bad=self.result();bad['channel_delivery']['max']['post_writes']=1;child=Child(['MONITOR_POST_FEED_RESULT='+json.dumps(bad)+'\n']);read=lambda n,t:{'object':{'sha':HEAD}} if n=='main' else self.policy()
    with patch.object(w,'sha_file',side_effect=[w.RELAY_SHA,w.BUNDLE]):
      with self.assertRaises(Refuse):w.run_pass('fixture',read,lambda *a:None,lambda *a,**kw:child)
 def test_busy_safe_terminal(self):
    blocked={'native_receipt_read':False,'mode':'independent_ready_publication','new_posts':0,'supplier_calls':0,'site_writes':0,'ok':False,'error':'hook_already_running'}
    child=Child(['MONITOR_POST_FEED_RESULT='+json.dumps(blocked)+'\n'],2);read=lambda n,t:{'object':{'sha':HEAD}} if n=='main' else self.policy()
    with patch.object(w,'sha_file',side_effect=[w.RELAY_SHA,w.BUNDLE]):result=w.run_pass('fixture',read,lambda *a:None,lambda *a,**kw:child)
    self.assertEqual(result,{'state':'writer_or_verifier_busy'})
 def test_no_active_policy_never_spawns(self):
    read=lambda n,t:{'object':{'sha':HEAD}} if n=='main' else {'user':{'login':'pyatkoff','id':226193297},'body':'PRICE_READY_POLICY '+json.dumps({'state':'inactive'})}
    with patch.object(w,'sha_file',side_effect=[w.RELAY_SHA,w.BUNDLE]):result=w.run_pass('fixture',read,lambda *a:None,lambda *a,**kw:self.fail('unexpected child'))
    self.assertEqual(result,{'state':'owner_policy_inactive'})
 def test_partial_truthful_heartbeat(self):
    body=self.result();body['result_status']='partial';body['channel_delivery']['telegram_waiting_ids']=[1,2];body['telegram_ads']['waiting']=1;body['ready_receipt']['record_marks_sha256']='d'*64
    child=Child(['MONITOR_POST_FEED_RESULT='+json.dumps(body)+'\n']); read=lambda n,t:{'object':{'sha':HEAD}} if n=='main' else self.policy()
    with patch.object(w,'sha_file',side_effect=[w.RELAY_SHA,w.BUNDLE]):result=w.run_pass('fixture',read,lambda *a:None,lambda *a,**kw:child)
    self.assertEqual((result['result_status'],result['primary_waiting'],result['additional_waiting'],result['record_marks_sha256']),('partial',2,1,'d'*64))
 def test_php_empty_associative_arrays_are_valid(self):
    x=self.result();x['channel_delivery']['telegram']['held']=[];x['channel_delivery']['telegram_waiting_ids']=[];x['telegram_ads']['waiting']=0
    v=w.summarize_result(x);self.assertEqual((v['state'],v['telegram_new_pending'],v['additional_waiting']),('published',0,0))
 def test_optional_counter_missing_is_not_zero(self):
    x=self.result();x['channel_delivery'].pop('telegram_waiting_ids',None);x['telegram_ads']['waiting']=[]
    v=w.summarize_result(x);self.assertEqual(v['state'],'published_report_incomplete');self.assertIsNone(v['primary_waiting']);self.assertEqual(v['additional_waiting'],0)
if __name__=='__main__':unittest.main()
