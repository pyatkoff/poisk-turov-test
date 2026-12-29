"""Loopback HTTP contract test. The temporary server has no production DB adapter."""
import hashlib
import http.client
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest


ENDPOINT = 'search3-meal-catalog-read-v1.php'
AUTHORITY = """<?php
final class AnyTourSearchMealCatalogV1 {
    public const SOURCE = 'anytour-search-meal-v1';
    public const LIMIT = 1000;
    public function __construct(object $db) {}
    public function catalogue(string $provider, string $scopeKey): array {
        if ($provider !== 'tourvisor' || $scopeKey !== 'global') throw new Exception('unexpected scope');
        $data = json_decode(file_get_contents(__DIR__ . '/fixture.json'), true, 512, JSON_THROW_ON_ERROR);
        if ($data === null) throw new Exception('offline');
        return $data;
    }
}
"""


class MealCatalogHttpTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        shutil.copyfile(Path(__file__).resolve().parents[1] / 'v2/data' / ENDPOINT, self.root / ENDPOINT)
        (self.root / 'db-v1.php').write_text('<?php function v2_data_db(): object { return new stdClass(); }')
        (self.root / 'anytour-search-meal-catalog-v1.php').write_text(AUTHORITY)
        self.php = subprocess.Popen(
            ['php', '-n', '-d', 'display_errors=1', '-d', 'error_reporting=-1', '-S', '127.0.0.1:0'],
            cwd=self.root, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        self.addCleanup(self.stop)
        startup = self.php.stderr.readline()
        match = re.search(r'127\.0\.0\.1:(\d+)', startup)
        self.assertIsNotNone(match, startup)
        self.port = int(match[1])
        self.data = dict(source='anytour-search-meal-v1', provider='tourvisor', scopeKey='global',
                         available=True, plans=[dict(id=2, code='breakfast', nameRu='Завтраки',
                                                     nativeIds=['3', '03', '0'])])
        canonical = json.dumps(self.data, ensure_ascii=False, separators=(',', ':')).encode()
        self.data['revision'] = hashlib.sha256(canonical).hexdigest()

    def stop(self):
        self.php.terminate()
        _, log = self.php.communicate(timeout=5)
        self.assertNotRegex(log, r'PHP (?:Warning|Notice|Deprecated|Fatal error)')

    def request(self, data, status=200, cached=False):
        (self.root / 'fixture.json').write_text(json.dumps(data))
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            connection.request('GET', '/' + ENDPOINT)
            response = connection.getresponse()
            body = response.read()
            self.assertEqual(response.status, status, body)
            self.assertEqual(response.getheader('Content-Type'), 'application/json; charset=utf-8')
            self.assertEqual(response.getheader('X-Content-Type-Options'), 'nosniff')
            self.assertEqual(response.getheader('Cache-Control'), 'private, max-age=60' if cached else 'no-store')
            return response, body
        finally:
            connection.close()

    def test_available(self):
        _, body = self.request(self.data, cached=True)
        self.assertEqual(json.loads(body), dict(ok=True, **self.data))

    def test_uncacheable_snapshots(self):
        for changes in (dict(available=False), dict(revision=None), dict(revision='bad'), dict(plans=[])):
            data = {**self.data, **changes}
            with self.subTest(changes=changes):
                _, body = self.request(data)
                self.assertEqual(json.loads(body), dict(ok=True, **data))

    def test_errors(self):
        plan = self.data['plans'][0]
        for data in (None, {**self.data, 'provider': 'anex'}, {**self.data, 'plans': False},
                     {**self.data, 'plans': [plan, plan]},
                     {**self.data, 'plans': [{**plan, 'nameRu': 'x' * 256}]},
                     {**self.data, 'plans': [{**plan, 'nativeIds': ['x' * 129]}]},
                     {**self.data, 'plans': [{**plan, 'nativeIds': ['3\x7f']}]},
                     {**self.data, 'plans': [{**plan, 'nativeIds': ['3\x00']}]},
                     {**self.data, 'plans': [plan, {**plan, 'id': plan['id'] + 1}]},
                     {**self.data, 'plans': [{**plan, 'nativeIds': [3]}]},
                     {**self.data, 'plans': [{**plan, 'nativeIds': ['3', '3']}]}):
            with self.subTest(data=data):
                _, body = self.request(data, status=503)
                self.assertEqual(json.loads(body), dict(ok=False, error='Meal catalogue is temporarily unavailable'))


if __name__ == '__main__':
    unittest.main()
