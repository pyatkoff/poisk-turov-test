import datetime, unittest
from native_ready_app import mint, Refuse, REPO_IDS, PERMISSIONS
class Test(unittest.TestCase):
    def test_scoped(self):
        n=1800000000;calls=[]
        def api(path,token,body=None):
            calls.append((path,body));return {'token':'x'*25,'expires_at':datetime.datetime.fromtimestamp(n+3600,datetime.timezone.utc).isoformat(),'permissions':PERMISSIONS,'repositories':[{'id':i} for i in REPO_IDS]}
        self.assertEqual(mint(1,'fixture',n,api),'x'*25);self.assertEqual(calls[0][1]['permissions'],{'issues':'read','contents':'read'});self.assertEqual(set(calls[0][1]['repository_ids']),REPO_IDS)
    def test_refuse(self):
        n=1800000000;good={'token':'x'*25,'expires_at':datetime.datetime.fromtimestamp(n+3600,datetime.timezone.utc).isoformat(),'permissions':PERMISSIONS,'repositories':[{'id':i} for i in REPO_IDS]}
        for bad in (dict(good,permissions={'issues':'write','contents':'read','metadata':'read'}),dict(good,repositories=[{'id':1},{'id':2}]),dict(good,repositories=[{'id':i} for i in REPO_IDS]+[{'id':3}]),dict(good,expires_at='2020-01-01T00:00:00Z')):
            with self.assertRaises(Refuse):mint(1,'fixture',n,lambda *a:bad)
if __name__=='__main__':unittest.main()
