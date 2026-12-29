"""Fixed next-preview update and cross-target isolation; no network or server access."""
import copy, json, os, re, shutil, tempfile, unittest
from pathlib import Path
from unittest import mock
import search3_local_preview_update_test as local_tests
from search3_local_preview_update_test import request, PREVIOUS
import search3_local_preview_update as pub
import search3_local_preview_update_remote as remote
import search3_local_preview_catalog_patch as catalog
import search3_v17_preview as target
import search3_v17_preview_remote as create_remote
from search3_v17_preview_test import public_bridge_fixture


class NextUpdateContracts(local_tests.UpdateContracts):
    def setUp(self):
        remote.select_target('local')
        super().setUp()
        self.q, self.archive = target.derive(self.source, self.root/'next-derived',
            {**request(), 'preview_target':'next'}, 'd'*64)
        self.event['comment']['body'] = self.event['comment']['body'].replace(pub.PREFIX, pub.NEXT_PREFIX)
        self.event['issue']['number'] = 5354
        root = self.site.root
        (root/'_preview/search3-next-candidate').mkdir()
        (root/'_preview/search3-next-candidate/old.txt').write_text('published predecessor')
        (root/'_preview/search3-v18-candidate').mkdir()
        (root/'_preview/search3-v18-candidate/keep').write_text('v18')
        remote.select_target('next')
        self.site = remote.Site(root)
        old_digest = remote.digest(remote.json_bytes(remote.inventory(self.site.target)))
        self.site.owner.write_bytes(remote.json_bytes({'run':111,'source':PREVIOUS,
            'digest':old_digest,'status':'published'}))

    def tearDown(self):
        remote.select_target('local')
        super().tearDown()

    def staged(self):
        fd, name = tempfile.mkstemp(prefix='search3-next-update.', suffix='.tar.gz', dir='/tmp')
        os.close(fd); self.upload = Path(name); self.upload.write_bytes(self.archive)
        return {**self.q, 'archive':name, 'before':self.site.snapshot()}

    def test_owner_command(self):
        q = pub.checked_request(self.event,self.env)
        self.assertEqual(q['preview_target'],'next')
        self.assertEqual(q['previous_source_sha'],PREVIOUS)
        self.assertEqual(pub.target_functions(q)[0],target.derive)
        local = copy.deepcopy(self.event)
        local['comment']['body'] = local['comment']['body'].replace(pub.NEXT_PREFIX,pub.PREFIX)
        local['issue']['number'] = 5360
        self.assertNotIn('preview_target',pub.checked_request(local,self.env))

    def test_current_journal_is_required_for_next_and_local_updates(self):
        for prefix, accepted in ((pub.NEXT_PREFIX, 5354), (pub.PREFIX, 5360)):
            for number in (5354, 5360, 4709, 4217, 4708, 3419, 2530, 996, 1646, 2690):
                event = copy.deepcopy(self.event)
                event['comment']['body'] = event['comment']['body'].replace(pub.NEXT_PREFIX, prefix)
                event['issue']['number'] = number
                with self.subTest(prefix=prefix, issue=number):
                    if number == accepted:
                        self.assertEqual(pub.checked_request(event, self.env)['previous_source_sha'], PREVIOUS)
                    else:
                        with self.assertRaisesRegex(ValueError, 'coordination_only'):
                            pub.checked_request(event, self.env)

    def test_next_cutover_preserves_event_identity_and_no_replay_guards(self):
        for key, value in (('GITHUB_REPOSITORY', 'other/repo'), ('GITHUB_REF', 'refs/heads/feature'),
                           ('GITHUB_ACTOR', 'other'), ('GITHUB_TRIGGERING_ACTOR', 'other'),
                           ('GITHUB_ACTOR_ID', '1'), ('GITHUB_RUN_ATTEMPT', '2'),
                           ('GITHUB_EVENT_NAME', 'workflow_dispatch')):
            with self.subTest(env=key), self.assertRaises(ValueError):
                pub.checked_request(self.event, {**self.env, key: value})
        for field, value in (('action', 'edited'), ('action', 'deleted'),
                             ('repository.id', 1), ('repository.full_name', 'other/repo'),
                             ('sender.id', 1), ('sender.login', 'other'),
                             ('issue.pull_request', {'url': 'x'}), ('comment.user.id', 1),
                             ('comment.author_association', 'COLLABORATOR')):
            event = copy.deepcopy(self.event)
            parent = event
            parts = field.split('.')
            for part in parts[:-1]:
                parent = parent[part]
            parent[parts[-1]] = value
            with self.subTest(event=field, value=value), self.assertRaises(ValueError):
                pub.checked_request(event, self.env)

    def test_workflow_keeps_next_and_local_journals_bound_to_their_commands(self):
        workflow = (Path(__file__).resolve().parents[1] / '.github/workflows/update-search3-local-preview.yml').read_text()
        gates = re.findall(
            r"\(github\.event\.issue\.number == (\d+) && startsWith\(github\.event\.comment\.body, '([^']+)'\)\)",
            workflow,
        )
        self.assertCountEqual(gates, [('5360', pub.PREFIX), ('5354', pub.NEXT_PREFIX)])

    def test_archive_derivation_uses_the_same_pinned_runner_in_both_jobs(self):
        workflow = (Path(__file__).resolve().parents[1] / '.github/workflows/update-search3-local-preview.yml').read_text()
        for job in ('prepare-local-preview-update', 'publish-local-preview-update'):
            with self.subTest(job=job):
                self.assertRegex(workflow, rf'(?m)^  {job}:\n(?:    .*\n)*?    runs-on: ubuntu-24\.04$')

    def test_command_rejects_create_replay_path_and_bad_pins(self):
        good = self.event['comment']['body']
        bad = [good+'\n', good+' /tmp/x', good.replace(pub.NEXT_PREFIX,'/create-search3-next-preview '),
               good.replace(pub.NEXT_PREFIX,'/update-search3-production-preview '),
               good.replace(' 456 ',' 0 '),good.replace('a'*40,PREVIOUS,1),good.replace(PREVIOUS,'main')]
        for body in bad:
            event=copy.deepcopy(self.event); event['comment']['body']=body
            with self.subTest(body=body), self.assertRaises(ValueError): pub.checked_request(event,self.env)

    def test_existing_lock_not_stolen(self):
        q=self.staged(); (self.site.parent/'.search3-next-lock').mkdir()
        with self.assertRaises(FileExistsError): self.site.activate_update(q)

    def test_other_preview_lock_blocks_update(self):
        q=self.staged(); (self.site.parent/'.search3-local-lock').mkdir()
        with self.assertRaisesRegex(ValueError,'existing_preview_busy'): self.site.activate_update(q)
        self.assertEqual((self.site.target/'old.txt').read_text(),'published predecessor')

    def test_binding_fixed_namespace(self):
        q={'name':'search3-next-update-bind-789-'+'e'*24+'.txt','nonce':'f'*64}
        self.site.binding(q); self.site.binding(q,True)
        for name in ('../index.php',q['name'].replace('next','local')):
            with self.assertRaises(ValueError): self.site.binding({**q,'name':name})

    def test_wrong_target_request_cannot_swap(self):
        q=self.staged()
        for value in ('local','/tmp/next','production'):
            with self.assertRaisesRegex(ValueError,'wrong_preview_target'):
                self.site.activate_update({**q,'preview_target':value})
        self.assertEqual((self.site.target/'old.txt').read_text(),'published predecessor')

    def test_cross_target_manifest_denied(self):
        local_root=self.root/'derived'
        with self.assertRaisesRegex(ValueError,'manifest_identity'):
            remote.verify(local_root,{**self.q,'preview_target':'next',
                'manifest_sha256':remote.digest((local_root/'control/manifest.json').read_bytes()),
                'payload_sha256':remote.digest((local_root/'control/payload.sha256').read_bytes())})

    def test_public_bridge_update_retains_published_predecessor(self):
        public_bridge_fixture(self.source)
        output = self.root / 'public-next-derived'
        self.q, self.archive = target.derive(self.source, output,
            {**request(), 'preview_target':'next'}, 'd'*64)
        self.assertEqual(remote.verify(output, self.q), create_remote.verify(output, self.q))
        q = self.staged()
        self.assertEqual(self.site.activate_update(q)['status'], 'activated')
        result = self.site.finish_update(q)
        self.assertEqual(result['status'], 'published')
        self.assertTrue(result['rollback_retained'])
        self.assertEqual((self.site.receipt(q) / 'previous-payload/old.txt').read_text(),
                         'published predecessor')
        self.assertEqual(self.site.protected(), q['before']['protected'])

    def test_both_next_verifiers_bind_transform_to_complete_bridge(self):
        public_bridge_fixture(self.source)
        public = self.root / 'public-next-derived'
        public_q, _ = target.derive(self.source, public,
            {**request(), 'preview_target':'next'}, 'd'*64)
        cases = ((self.root / 'next-derived', self.q, 'next-route-v2', None, 'derivation_identity'),
                 (public, public_q, 'next-route-v1', None, 'derivation_identity'),
                 (public, public_q, 'next-route-v2', 'visual-search/entry-v1.php', 'partial_next_public_bridge'))
        for index, (original, q, transform, missing, reason) in enumerate(cases):
            edited = self.root / ('edited-transform-' + str(index))
            shutil.copytree(original, edited)
            if missing:
                (edited / 'payload' / missing).unlink()
            files = remote.inventory(edited / 'payload')
            manifest = json.loads((edited / 'control/manifest.json').read_bytes())
            manifest['derived_from']['transform'] = transform
            manifest['files'] = [{'path': name, 'sha256': digest,
                                 'size': (edited / 'payload' / name).stat().st_size}
                                for name, digest in files.items()]
            manifest['file_count'] = len(files)
            mb = remote.json_bytes(manifest)
            cb = ''.join(f'{files[name]}  ./{name}\n' for name in sorted(files)).encode()
            (edited / 'control/manifest.json').write_bytes(mb)
            (edited / 'control/payload.sha256').write_bytes(cb)
            bound = {**q, 'manifest_sha256': remote.digest(mb), 'payload_sha256': remote.digest(cb),
                     'file_count': len(files)}
            for verifier in (remote.verify, create_remote.verify):
                with self.subTest(case=index, verifier=verifier.__module__), self.assertRaisesRegex(ValueError, reason):
                    verifier(edited, bound)

    def gallery_command(self):
        parts = [remote.GALLERY_SOURCE, remote.GALLERY_RELEASE, str(remote.GALLERY_BUILD),
                 str(remote.GALLERY_ARTIFACT), remote.GALLERY_BASE['source_sha'], remote.GALLERY_COMPOSITION]
        self.event['comment']['body'] = pub.NEXT_PREFIX + ' '.join(parts)
        return pub.checked_request(self.event, self.env)

    def test_gallery_requires_exact_target_source_predecessor_and_explicit_mode(self):
        q = self.gallery_command()
        self.assertEqual(q['composition'], remote.GALLERY_COMPOSITION)
        good = self.event['comment']['body']
        for field in ('source_sha', 'release_sha', 'build_run', 'artifact_id', 'previous_source_sha'):
            value = str(q[field])
            self.event['comment']['body'] = good.replace(value, '1' * len(value))
            with self.subTest(field=field), self.assertRaises(ValueError):
                pub.checked_request(self.event, self.env)
        self.event['comment']['body'] = good.rsplit(' ', 1)[0]
        with self.assertRaisesRegex(ValueError, 'explicit_gallery_mode_required'):
            pub.checked_request(self.event, self.env)
        self.event['comment']['body'] = good.replace(pub.NEXT_PREFIX, pub.PREFIX)
        self.event['issue']['number'] = 5360
        with self.assertRaisesRegex(ValueError, 'gallery_next_only'):
            pub.checked_request(self.event, self.env)
        with self.assertRaisesRegex(ValueError, 'gallery_target_or_release'):
            remote.catalog_request({**q, 'preview_target':'local'}, complete=False)

    def test_gallery_corrupt_predecessor_zip_fails_before_extraction(self):
        api = mock.Mock()
        api.download.return_value = b'changed'
        with self.assertRaisesRegex(ValueError, 'next_predecessor_zip'):
            catalog.recover_next(api, self.root / 'absent')
        self.assertFalse((self.root / 'absent').exists())

    def stage_gallery(self):
        # Exercise the actual packer and server transaction with a small, isolated payload.
        q = self.gallery_command()
        output = self.root / 'next-derived'
        path = remote.GALLERY_DELTA['path']
        reader = output / 'payload' / path
        old, new = b'old reader', b'new reader'
        reader.write_bytes(old)
        shutil.copytree(output / 'payload', self.site.target, dirs_exist_ok=True)
        (self.site.target / 'old.txt').unlink()
        base = remote.inventory(self.site.target)
        before = remote.digest(remote.json_bytes(base))
        owner = dict(run=remote.GALLERY_BASE['deploy_run'], source=q['previous_source_sha'],
                     digest=before, status='published')
        self.site.owner.write_bytes(remote.json_bytes(owner))
        reader.write_bytes(new)
        files = remote.inventory(output / 'payload')
        assert files == {**base, path:remote.digest(new)}
        delta = dict(path=path, before_size=len(old), before_sha256=remote.digest(old),
                     after_size=len(new), after_sha256=remote.digest(new))
        for key, value in {
            'GALLERY_BASE':{**remote.GALLERY_BASE, 'inventory_sha256':before},
            'GALLERY_DELTA':delta, 'GALLERY_FILES':len(files),
            'GALLERY_INVENTORY':remote.digest(remote.json_bytes(files)),
        }.items():
            patcher = mock.patch.object(remote, key, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        q['source_tree'] = remote.GALLERY_TREE
        self.q, self.archive = catalog.finish_composition(output, q, remote.GALLERY_ZIP, files)
        return self.staged()

    def test_gallery_rejects_resealed_sibling_and_predecessor_drift(self):
        q = self.stage_gallery()
        root = self.root / 'next-derived'
        (root / 'payload/site-path-v1.php').write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'gallery_complement_changed'):
            catalog.finish_composition(root, self.q, remote.GALLERY_ZIP, remote.inventory(root / 'payload'))
        (self.site.target / 'data/hotel-details-read-v1.php').write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'predecessor_changed'):
            self.site.activate_update(q)

    def test_gallery_refuses_changed_backup_and_restores_exact_predecessor(self):
        q = self.stage_gallery()
        self.site.activate_update(q)
        backup = self.site.receipt(q) / 'previous-payload' / remote.GALLERY_DELTA['path']
        old = backup.read_bytes()
        backup.write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'modified_backup'):
            self.site.finish_update(q, True)
        backup.write_bytes(old)
        result = self.site.finish_update(q, True)
        self.assertEqual(result['reader_sha256'], remote.digest(old))
        self.assertEqual(self.site.snapshot(), q['before'])

    def test_gallery_published_bytes_and_lost_response_do_not_undo_success(self):
        q = self.stage_gallery()
        self.site.activate_update(q)
        result = self.site.finish_update(q)
        self.assertEqual(result['reader_sha256'], remote.GALLERY_DELTA['after_sha256'])
        self.assertEqual(result['inventory_sha256'], remote.GALLERY_INVENTORY)
        accepted = self.site.snapshot()
        for rollback in (False, True):
            with self.assertRaisesRegex(ValueError, 'already_finished'):
                self.site.finish_update(q, rollback)
            self.assertEqual(accepted, self.site.snapshot())

    def test_gallery_rollback_after_owner_write_failure_requires_known_owner(self):
        q = self.stage_gallery()
        write = remote.atomic_bytes
        def interrupted(path, data):
            if path == self.site.owner:
                raise OSError('owner write interrupted')
            write(path, data)
        with mock.patch.object(remote, 'atomic_bytes', interrupted), self.assertRaises(OSError):
            self.site.activate_update(q)
        old = self.site.owner.read_bytes()
        self.site.owner.write_bytes(b'{}')
        with self.assertRaisesRegex(ValueError, 'gallery_owner_drift'):
            self.site.finish_update(q, True)
        self.site.owner.write_bytes(old)
        self.site.finish_update(q, True)
        self.assertEqual(self.site.snapshot(), q['before'])

    def test_gallery_terminal_receipts_require_both_hashes(self):
        q = self.gallery_command()
        result = dict(status='published', source_sha=q['source_sha'], previous_source_sha=q['previous_source_sha'],
                      route='/_preview/search3-next-candidate/', rollback_retained=True,
                      production_unchanged=True, existing_preview_unchanged=True,
                      reader_sha256=remote.GALLERY_DELTA['after_sha256'], inventory_sha256=remote.GALLERY_INVENTORY)
        pub.check_gallery_result(q, result)
        for field in result:
            with self.subTest(field=field), self.assertRaises(ValueError):
                pub.check_gallery_result(q, {**result, field:None})
        with self.assertRaises(ValueError):
            pub.check_gallery_result(q, result, rollback=True)

    def test_gallery_readback_requires_actual_filtered_metadata_for_both_keys(self):
        def sha(data):
            return remote.digest(remote.json_bytes(data)[:-1])
        images = list('abcde')
        item = dict(id=151010, images=images, primaryImage=images[0], photoDetails=[dict(url=u) for u in images])
        stale = {**item, 'photoDetails':item['photoDetails'] + [dict(url='other')]}
        def response(i):
            return (200, json.dumps({'items':[i]}))
        old = (('tourvisorHotelIds', (151010,), sha({'items':[stale]})),
               ('oldLocalHotelIds', (7300,), sha({'items':[stale]})))
        with mock.patch.object(pub,'media_readback',return_value={}), \
             mock.patch.object(pub,'CANONICAL_GROUP',sha({})), mock.patch.object(pub,'GALLERY_GROUPS',old), \
             mock.patch.object(pub,'GALLERY_RECEIPT',sha(item)), mock.patch('search3_preview_publish.http') as http:
            http.side_effect = [response(stale), response(stale)]
            expected = pub.gallery_readback(installed=False)
            http.side_effect = [response(item), response(stale)]
            with self.assertRaisesRegex(ValueError, 'gallery_receipt_mismatch'):
                pub.gallery_readback(installed=True)
            http.side_effect = [response(item), response(item)]
            self.assertEqual(expected, pub.gallery_readback(installed=True))
            self.assertIn('tourvisorHotelIds', http.call_args_list[-2].args[0])
            self.assertIn('oldLocalHotelIds', http.call_args_list[-1].args[0])

    def test_unknown_target_denied(self):
        for value in ('production','../local',None):
            with self.assertRaisesRegex(ValueError,'unknown_preview_target'): remote.select_target(value)


if __name__=='__main__':
    unittest.main()
