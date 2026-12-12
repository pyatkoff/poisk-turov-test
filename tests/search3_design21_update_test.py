"""Offline publication against a real #5484 activation and synthetic server tree."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/deploy'))
from design21 import update as pub, update_remote as remote
from search3_v17_preview_remote import (REQUIRED, Site, digest, inventory, json_bytes)
from search3_v17_preview import derive


def upload(data, prefix='search3-design-21-update.'):
    with tempfile.NamedTemporaryFile(prefix=prefix, suffix='.tar.gz', dir='/tmp', delete=False) as out:
        out.write(data)
        return out.name


class Authorization(unittest.TestCase):
    def test_owner(self):
        env = dict(GITHUB_REPOSITORY=pub.REPO, GITHUB_REF='refs/heads/main',
                   GITHUB_ACTOR='pyatkoff', GITHUB_TRIGGERING_ACTOR='pyatkoff', GITHUB_ACTOR_ID='226193297',
                   GITHUB_EVENT_NAME='issue_comment', GITHUB_RUN_ATTEMPT='1', GITHUB_RUN_ID='77', GITHUB_SHA='a'*40)
        owner = dict(login='pyatkoff', id=226193297)
        body = pub.PREFIX + ' '.join(['a'*40, str(remote.FIRST_RUN), remote.FIRST_DIGEST, 'b'*64])
        event = dict(repository=dict(full_name=pub.REPO, id=1345518271), sender=owner,
                     action='created', issue=dict(number=1646),
                     comment=dict(user=owner, author_association='OWNER', body=body))
        self.assertEqual(pub.request(event, env)['control'], env['GITHUB_SHA'])
        for key in ('GITHUB_ACTOR', 'GITHUB_TRIGGERING_ACTOR', 'GITHUB_ACTOR_ID', 'GITHUB_REPOSITORY',
                    'GITHUB_EVENT_NAME', 'GITHUB_REF', 'GITHUB_RUN_ATTEMPT', 'GITHUB_SHA'):
            with self.assertRaises(ValueError):
                pub.request(event, dict(env, **{key: '2'}))
        for issue in [dict(number=4709), dict(number=1646, pull_request={})]:
            with self.assertRaises(ValueError):
                pub.request(dict(event, issue=issue), env)
        for text in [body+'\n', body+' other', body.replace('21-', 'v2-')]:
            with self.assertRaises(ValueError):
                pub.request(dict(event, comment=dict(event['comment'], body=text)), env)

    def test_lost_complete_response(self):
        actions = []
        def rpc(action, q):
            actions.append(action)
            if action == 'complete':
                raise TimeoutError()
            if action == 'upload':
                return {'archive': '/tmp/search3-design-21-update.test.tar.gz'}
            return {}
        with patch.object(pub, 'http', return_value=(200, 'a'*64)), patch.object(pub.checks, 'online'), \
             patch.object(pub.secrets, 'token_hex', return_value='a'*64), self.assertRaises(TimeoutError):
            pub.transaction(rpc, lambda _: None, lambda: None, {'deploy_run': 1}, {}, {})
        self.assertEqual(actions[-1], 'complete')
        self.assertNotIn('rollback', actions)


@unittest.skipUnless(os.environ.get('SEARCH3_DESIGN21_ZIP'), 'pinned donor required')
class Publication(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        td = tempfile.TemporaryDirectory()
        cls.addClassCleanup(td.cleanup)
        cls.root = Path(td.name)
        blob = Path(os.environ['SEARCH3_DESIGN21_ZIP']).read_bytes()
        files, cls.archive = pub.assemble(blob, cls.root)
        cls.target = digest(json_bytes(files))
        src = cls.root / 'original/release'
        cls.first, cls.first_archive = derive(src, cls.root / 'initial',
            dict(pub.PINS, deploy_run=remote.FIRST_RUN, attempt=1),
            pub.PINS['source_ZIP_sha256'], pub.PROFILE, original_files=inventory(src / 'payload'))

    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.home = Path(td.name)
        base = self.home / 'www/anytoour.ru'
        (base / '_preview').mkdir(parents=True)
        for name in REQUIRED:
            path = base / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(name)
        first = Site(base, pub.PROFILE)
        q = dict(self.first, archive=upload(self.first_archive, 'search3-design-21.'), before=first.snapshot())
        first.activate(q)
        first.finish(q)
        self.site = remote.Update(base)
        self.q = dict(previous_run=remote.FIRST_RUN, previous_digest=remote.FIRST_DIGEST,
                      target_digest=self.target, archive_sha256=digest(self.archive),
                      control='a'*40, donor=pub.PINS, attempt=1, deploy_run=998,
                      before=first.snapshot(), archive=upload(self.archive))
        self.addCleanup(Path(self.q['archive']).unlink, missing_ok=True)

    def test_preflight_over_stdin(self):
        result = subprocess.check_output([sys.executable, '-', 'preflight', json_bytes(self.q)],
            input=pub.remote_script(), cwd=self.home, env={'HOME': str(self.home)})
        self.assertEqual(remote.json.loads(result), self.q['before'])

    def test_publish_chain(self):
        site, q = self.site, self.q
        site.activate(q)
        self.assertEqual(site.finish(q, False)['status'], 'published')
        self.assertEqual(site.owner.stat().st_mode & 0o777, 0o600)
        self.assertEqual(site.protected(), q['before']['protected'])
        with self.assertRaises(ValueError):
            site.finish(q, True)
        with self.assertRaises(ValueError):
            site.check_previous(q)
        nxt = dict(q, previous_run=q['deploy_run'], previous_digest=self.target,
                   target_digest='b'*64, deploy_run=999)
        self.assertEqual(site.check_previous(nxt), site.snapshot())

    def test_failed_https(self):
        self.site.activate(self.q)
        self.assertEqual(self.site.finish(self.q, True)['status'], 'rolled_back')
        self.assertEqual(self.site.owner.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.site.snapshot(), self.q['before'])
        self.site.check_previous(self.q)

    def test_crash_before_owner(self):
        replace = os.replace

        def fail(source, target):
            if target == self.site.owner:
                raise OSError()
            replace(source, target)

        with patch.object(remote.os, 'replace', fail), self.assertRaises(OSError):
            self.site.activate(self.q)
        self.assertFalse(list(self.site.parent.glob('.' + self.site.owner.name + '-*')))
        self.site.finish(self.q, True)
        self.assertEqual(self.site.snapshot(), self.q['before'])

    def test_exchange_unsupported(self):
        with patch.object(remote, 'exchange', side_effect=OSError), self.assertRaises(OSError):
            self.site.activate(self.q)
        self.assertEqual(self.site.snapshot(), self.q['before'])
        self.site.finish(self.q, True)

    def test_foreign_tree(self):
        self.site.activate(self.q)
        other = self.home / 'copy'
        self.site.target.rename(other)
        shutil.copytree(other, self.site.target)
        for rollback in (True, False):
            with self.assertRaises(ValueError):
                self.site.finish(self.q, rollback)

    def test_protected(self):
        site, q = self.site, self.q
        with self.assertRaises(ValueError):
            site.activate(dict(q, previous_digest='f'*64))
        lock = site.parent / '.search3-next-lock'
        lock.mkdir()
        with self.assertRaises(ValueError):
            site.activate(q)
        lock.rmdir()
        site.activate(q)
        (site.root / REQUIRED[0]).write_text('external change')
        result = site.finish(q, False)
        self.assertEqual(result['status'], 'rolled_back')
        self.assertFalse(result['protected_unchanged'])
        self.assertEqual(site.snapshot()['target'], q['before']['target'])
        self.assertEqual((site.root / REQUIRED[0]).read_text(), 'external change')

    def test_api_and_php_protected(self):
        before = self.site.target
        after = self.home / 'candidate'
        shutil.copytree(self.root / 'candidate', after)
        for name in ('prototype-search/config.js', 'preview-lead-disabled.php', remote.PAGE, 'extra'):
            (after / name).write_text('foreign')
            with self.assertRaises(ValueError):
                remote.delta(before, after)
            if (before / name).exists():
                shutil.copyfile(self.root / 'candidate' / name, after / name)


if __name__ == '__main__':
    unittest.main()
