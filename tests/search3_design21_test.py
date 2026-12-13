"""Fixed command, archive derivation, no overwrite and readback for Design 2.1."""
import copy
from pathlib import Path
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/deploy'))
import search3_v17_preview as pub
import search3_v17_preview_remote as remote
from design21 import build, checks

PROFILE = remote.Preview.DESIGN21
PINS = remote.DESIGN21_PINS


class Design21(unittest.TestCase):
    def setUp(self):
        self.env = dict(GITHUB_REPOSITORY=pub.REPO, GITHUB_REF='refs/heads/main',
                        GITHUB_ACTOR='pyatkoff', GITHUB_TRIGGERING_ACTOR='pyatkoff',
                        GITHUB_ACTOR_ID='226193297', GITHUB_RUN_ATTEMPT='1',
                        GITHUB_EVENT_NAME='issue_comment', GITHUB_RUN_ID='789', GITHUB_SHA='a'*40)
        text = pub.DESIGN21_PREFIX + ' '.join(str(PINS[k]) for k in
            ('source_sha', 'release_sha', 'build_run', 'artifact_id')) + ' ' + self.env['GITHUB_SHA']
        self.event = {'repository': {'full_name': pub.REPO, 'id': 1345518271},
                      'sender': {'login': 'pyatkoff', 'id': 226193297}, 'action': 'created',
                      'issue': {'number': 1646}, 'comment': {'body': text, 'author_association': 'OWNER',
                                                            'user': {'id': 226193297}}}

    def test_exact_owner_event(self):
        self.assertEqual(PROFILE.route, '/_preview/search3-design-21/')
        self.assertEqual(build.PREFIX + '/', PROFILE.route)
        self.assertEqual(pub.checked_request(self.event, self.env)['artifact_id'], 15991446282)
        for key, value in [('GITHUB_REF', 'refs/heads/other'), ('GITHUB_SHA', 'e'*40),
                           ('GITHUB_RUN_ATTEMPT', '2'), ('GITHUB_ACTOR', 'unknown')]:
            with self.assertRaises(ValueError):
                pub.checked_request(self.event, {**self.env, key: value})
        for number in [4217, 4709, 5354, 5367]:
            with self.assertRaises(ValueError):
                pub.checked_request({**self.event, 'issue': {'number': number}}, self.env)
        for word in self.event['comment']['body'].split(' '):
            event = copy.deepcopy(self.event)
            event['comment']['body'] = event['comment']['body'].replace(word, '0')
            with self.assertRaises(ValueError):
                pub.checked_request(event, self.env)

    def test_provenance(self):
        q = {**PINS, 'attempt': 1, 'deploy_run': 999, 'archive_sha256': 'd'*64,
             'manifest_sha256': 'e'*64, 'file_count': 42}
        remote.validate(q, PROFILE)
        for k in PINS:
            with self.assertRaises(ValueError):
                remote.validate({**q, k: 456 if isinstance(q[k], int) else 'b'*len(q[k])}, PROFILE)

    def test_output_must_be_empty(self):
        with tempfile.TemporaryDirectory() as td:
            out = Path(td)
            (out / 'keep').write_text('keep')
            with self.assertRaises(ValueError):
                build.build(out, out)
            self.assertEqual((out / 'keep').read_text(), 'keep')

    def test_protection(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td) / 'anytoour.ru'
            (root / '_preview').mkdir(parents=True)
            for name in remote.REQUIRED:
                p = root / name
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text(name)
            site = remote.Site(root, PROFILE)
            for name in ('next', 'design-v2', 'local', 'anex', 'early-intent'):
                self.assertIn('preview:search3-' + name + '-candidate', site.protected())
                lock = site.parent / ('.search3-' + name + '-lock')
                lock.mkdir()
                with self.assertRaises(ValueError), site.lock():
                    self.fail('sibling lock ignored')
                lock.rmdir()
            site.target.mkdir()
            self.assertIsNotNone(site.snapshot()['target'])

    def test_no_external_lead(self):
        config = build.transform('prototype-search/config.js',
            "window.V2_CONFIG={api:'/api-v2.php',leadApi:'../preview-lead-disabled.php',"
            "anexApi:'/_preview/search3-anex-candidate/api-anex-search3-preview.php',search3TVSessionEnabled:false};")
        for marker in ('search3TVSessionEnabled:true', 'search3MessengerEnabled:false', 'metrikaCounter:0',
                       PROFILE.route + 'preview-lead-disabled.php'):
            self.assertIn(marker, config)
        with self.assertRaises(ValueError):
            checks.online(lambda path: (200, '<html>'), {'poisk-turov/index.php': 'c'*64}, PROFILE.route)

    @unittest.skipUnless(os.environ.get('SEARCH3_DESIGN21_ZIP'), 'optional verified donor ZIP')
    def test_donor_end_to_end(self):
        from search3_preview_publish import prepare_zip
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            q = pub.checked_request(self.event, self.env)
            blob = Path(os.environ['SEARCH3_DESIGN21_ZIP']).read_bytes()
            files = prepare_zip(blob, q, PINS['source_tree'], PINS['source_ZIP_sha256'], base / 'donor')
            def derive(name):
                return pub.derive(base / 'donor/release', base / name, q, PINS['source_ZIP_sha256'],
                                  PROFILE, original_files=files)
            verified, archive = derive('one')
            self.assertEqual(derive('two'), (verified, archive))
            root = base / 'one/payload'
            checks.offline(root, PROFILE.route, php=bool(shutil.which('php')))
            def get(path, binary=False):
                if path in ('/', '/poisk-turov/'):
                    return 200, 'production'
                self.assertTrue(path.startswith(PROFILE.route))
                name = path[len(PROFILE.route):].split('?')[0]
                if name == 'poisk-turov/':
                    return 200, (root / 'poisk-turov/index.php').read_text()[len(build.HEADERS):]
                if name == 'preview-lead-disabled.php':
                    return 403, 'PREVIEW_LEAD_DISABLED'
                return 200, (root / name).read_bytes()
            self.assertEqual(checks.online(get, remote.inventory(root), PROFILE.route)['verified_static_files'], 40)
            site_root = base / 'anytoour.ru'
            (site_root / '_preview').mkdir(parents=True)
            for name in remote.REQUIRED:
                p = site_root / name
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text(name)
            site = remote.Site(site_root, PROFILE)
            old = site.snapshot()
            for run in (789, 790):
                with tempfile.NamedTemporaryFile(prefix=PROFILE.stem + '.', suffix='.tar.gz', dir='/tmp', delete=False) as t:
                    t.write(archive)
                args = {**verified, 'archive': t.name, 'before': old, 'deploy_run': run}
                try:
                    self.assertEqual(site.activate(args)['files'], 42)
                    if run == 789:
                        site.finish(args, rollback=True)
                        self.assertEqual(site.snapshot(), old)
                    else:
                        self.assertEqual(site.finish(args)['status'], 'published')
                        self.assertEqual(site.protected(), old['protected'])
                        with self.assertRaises(ValueError):
                            site.finish(args, rollback=True)
                finally:
                    Path(t.name).unlink(missing_ok=True)


if __name__ == '__main__':
    unittest.main()
