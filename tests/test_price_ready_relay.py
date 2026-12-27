"""Provider-free checks for the independent READY transport."""
import datetime
import hashlib
import importlib.util
import json
from pathlib import Path
import unittest

root = Path(__file__).resolve().parents[1]
path = root / "scripts/deploy/price_ready_relay.py"
if not path.exists():
    path = Path(__file__).with_name("price_ready_relay.py")
spec = importlib.util.spec_from_file_location("price_ready_relay", path)
relay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(relay)


class ReadyRelayTests(unittest.TestCase):
    def setUp(self):
        self.now = 1798332480
        self.head = "a" * 40
        self.env = dict(GITHUB_REPOSITORY=relay.REPO, GITHUB_REF="refs/heads/main",
                        GITHUB_RUN_ATTEMPT="1", GITHUB_EVENT_NAME="schedule",
                        GITHUB_ACTOR="pyatkoff", GITHUB_SHA=self.head,
                        DEPLOY_HOST="fixture.invalid", DEPLOY_USER="fixture")
        self.policy = {"state":"active","scope":"existing-telegram-only-and-read-only-feeds",
                       "expires_at":datetime.datetime.fromtimestamp(self.now + 900, datetime.timezone.utc).isoformat().replace("+00:00","Z")}
        self.line = relay.READY + json.dumps(self.policy, separators=(",",":"))
        self.record = {"user":{"login":"pyatkoff","id":226193297},
                       "body":"PRICE_NATIVE_POLICY ignored\n" + self.line}
    def test_scope_and_expiry(self):
        self.assertEqual(relay.select_policy(self.record,self.now),hashlib.sha256(self.line.encode()).hexdigest())
        self.assertIsNone(relay.select_policy(self.record,self.now+901))
        self.assertIsNone(relay.select_policy({**self.record,"body":"PRICE_NATIVE_POLICY active"},self.now))
        with self.assertRaises(ValueError):
            relay.select_policy({**self.record,"body":self.line+"\n"+self.line},self.now)
        with self.assertRaises(ValueError):
            relay.select_policy({**self.record,"user":{"login":"other","id":226193297}},self.now)
    def test_separate_owner_policy_preserves_route_revocation(self):
        route = {**self.record, "id":relay.ROUTE_HANDOFF_ID, "issue_url":relay.AUTHORITY_ISSUE,
                 "updated_at":"2026-12-27T00:00:00Z",
                 "body":"PRICE_NATIVE_FEED55 previous\nPRICE_NATIVE_TELEGRAM exact\nPRICE_NATIVE_POLICY ignored"}
        policy = {**self.record, "id":relay.READY_HANDOFF_ID, "issue_url":relay.AUTHORITY_ISSUE,
                  "updated_at":"2026-12-27T01:00:00Z", "body":self.line}
        valid = relay.merge_handoff(route, policy)
        self.assertEqual(relay.select_policy(valid,self.now),hashlib.sha256(self.line.encode()).hexdigest())
        self.assertEqual(valid["body"],"PRICE_NATIVE_FEED55 previous\nPRICE_NATIVE_TELEGRAM exact\n"+self.line)
        revoked=relay.merge_handoff({**route,"body":"PRICE_NATIVE_FEED55 previous"},policy)
        self.assertNotIn("PRICE_NATIVE_TELEGRAM",revoked["body"])
        inactive=relay.merge_handoff(route,{**policy,"body":self.line.replace('"active"','"inactive"')})
        self.assertIsNone(relay.select_policy(inactive,self.now))
        for bad_route,bad_policy in (({**route,"body":route["body"]+"\n"+self.line},policy),
                (route,{**policy,"body":"PRICE_NATIVE_TELEGRAM forged\n"+self.line}),
                (route,{**policy,"id":relay.ROUTE_HANDOFF_ID}),
                ({**route,"user":{"login":"other","id":226193297}},policy),
                (route,{**policy,"issue_url":"other"})):
            with self.assertRaises(ValueError):
                relay.merge_handoff(bad_route,bad_policy)
    def test_no_native_context(self):
        for mode in ("write","verify"):
            self.assertEqual(relay.validate_context(self.env,mode),self.head)
        for key,value in (("GITHUB_REF","refs/heads/other"),("GITHUB_EVENT_NAME","workflow_run"),
                ("GITHUB_RUN_ATTEMPT","2"),("GITHUB_ACTOR","other"),("DEPLOY_HOST","-invalid")):
            with self.assertRaises(ValueError):
                relay.validate_context({**self.env,key:value},"write")
    def test_commands(self):
        write = relay.remote_command("write",self.head,"b"*64)
        verify = relay.remote_command("verify",self.head)
        self.assertIn("--ready-write",write)
        self.assertIn("--verify-ready",verify)
        for command in (write,verify):
            self.assertIn(relay.BUNDLE,command)
            self.assertNotIn("--native-receipt",command)
            self.assertNotIn("--prepare-minima",command)
            self.assertNotIn("last-collection.json",command)
        with self.assertRaises(ValueError):
            relay.remote_command("write",self.head,None)
        with self.assertRaises(ValueError):
            relay.remote_command("verify",self.head,"b"*64)
    def test_actions_writer_is_manual_only(self):
        workflow = (root / '.github/workflows/price-ready-independent.yml').read_text()
        trigger = workflow.split('\njobs:\n',1)[0]
        writer = workflow.split('\n  writer:\n',1)[1].split('\n  verifier:\n',1)[0]
        verifier = workflow.split('\n  verifier:\n',1)[1]
        self.assertNotIn("2,17,32,47 * * * *", trigger)
        self.assertIn("7,12,22,27,37,42,52,57 * * * *", trigger)
        self.assertIn("github.event_name == 'workflow_dispatch' && inputs.mode == 'write'", writer)
        self.assertNotIn('github.event.schedule', writer)
        self.assertIn("github.event.schedule == '7,12,22,27,37,42,52,57 * * * *'", verifier)
        self.assertIn("github.event_name == 'workflow_dispatch' && inputs.mode == 'verify'", verifier)

    def test_inactive_policy_never_calls_ssh(self):
        env={**self.env,"GH_TOKEN":"inert"}
        def reader(name,token):
            self.assertEqual(token,"inert")
            return {"object":{"sha":self.head}} if name=="main" else {**self.record,"body":"PRICE_NATIVE_POLICY active"}
        self.assertEqual(relay.run("write",env,reader),0)

if __name__=="__main__":
    unittest.main()

