"""No network, no collector. Exercise the actual activation receiver in a private fixture."""
from pathlib import Path
import hashlib
import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
TOOLS=ROOT/'scripts/deploy'
DATA=ROOT/'v2/data'
sys.path.insert(0,str(TOOLS))
import anytour_data_bootstrap_scope as scope
import deliver_hotel_offers as delivery

FAKE_DB=b'''<?php
function v2_data_db(): PDO {
    return new class extends PDO {
        function __construct() {
            parent::__construct('sqlite:'.__DIR__.'/fixture');
            $this->sqliteCreateFunction('CURDATE',static fn()=>'2026-12-21');
            $this->sqliteCreateFunction('GET_LOCK',static fn()=>1);
            parent::exec('PRAGMA query_only=ON');
        }
        function exec(string $q): int|false {
            if ($q==='START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY') return parent::exec('BEGIN');
            if ($q==='ROLLBACK') return parent::exec($q);
            throw new Exception('unexpected SQL statement');
        }
    };
}
'''


def digest(body):
    return hashlib.sha256(body).hexdigest().encode()


class MonitorRelease(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home=Path(temp.name).resolve()
        self.site=self.home/'www/anytoour.ru'
        self.data=self.site/'data'
        self.data.mkdir(parents=True)
        self.lock=self.home/'hotel-price-monitor/timer.lock'
        for path in (self.lock,self.home/'channel-post-operations/monitor-price-after-collection-v1.jsonl'):
            path.parent.mkdir()
            path.touch()
        self.marker=self.home/'anytour-hotel-offers-v1/monitor-active-v1'
        self.marker.parent.mkdir(mode=0o700)
        registry=Path('app/integrations/anex-search-mapping-registry.php')
        (self.site/registry).parent.mkdir(parents=True)
        shutil.copyfile(ROOT/registry,self.site/registry)
        self.receiver=(TOOLS/'install_hotel_monitor.php').read_bytes().replace(b'/var/www/anytoour/data',str(self.home).encode())
        self.receiver=self.receiver.replace(b'/usr/bin/php',shutil.which('php').encode()).replace(b'time()%900<870',b'true')
        for path in DATA.iterdir():
            if path.is_file() and path.name.encode()+b"'=>" in self.receiver:
                shutil.copyfile(path,self.data/path.name)
        # This historical activation required the pre-coverage collector.
        # Keep the production receiver pinned to that dependency.
        collector=self.data/delivery.COLLECTOR
        original=b'9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5'
        self.assertIn(delivery.COLLECTOR.encode()+b"'=>"+b"'"+original+b"'",self.receiver)
        fixture=b'<?php // historical monitor fixture, never invoke the collector'
        self.receiver=self.receiver.replace(original,digest(fixture))
        collector.write_bytes(fixture)
        self.receiver=self.receiver.replace(digest((DATA/'db-v1.php').read_bytes()),digest(FAKE_DB))
        (self.data/'db-v1.php').write_bytes(FAKE_DB)
        for name,old in zip(delivery.PLANNERS,('cd1c2af67e5dabb44568c2c53206d9e248fe05d30a49744d0ea5a795969be568',
                                              '918ad7401632de3bfce5e349627ed7b8449b10c9a8c5b0aa0014511ecc9e7c06')):
            body=b'<?php // fixture for '+name.encode()
            self.receiver=self.receiver.replace(old.encode(),digest(body))
            (self.data/name).write_bytes(body)
        self.db=sqlite3.connect(self.data/'fixture')
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE catalog_hotels (id INTEGER PRIMARY KEY,country_id,country_name,is_active);
            CREATE TABLE catalog_departure_countries (departure_id,country_id,is_active);
            CREATE TABLE catalog_departures (id,is_active);
            CREATE TABLE catalog_countries (id,is_active);
            CREATE TABLE anex_hotel_search_mappings (anex_hotel_id,catalog_hotel_id,match_class,approval_policy,enabled,scope);
            CREATE TABLE anex_hotel_decisions (anex_hotel_id,decision_status,catalog_hotel_id);
            CREATE TABLE anex_review_pair_exclusions (anex_hotel_id,catalog_hotel_id);
            INSERT INTO catalog_departure_countries VALUES (1,4,1);
            INSERT INTO catalog_departures VALUES (1,1);
            INSERT INTO catalog_countries VALUES (4,1);
            INSERT INTO anex_hotel_search_mappings VALUES (22879,143,'exact','owner_exact_and_strong_20260908',1,'preview');
        """)
        ids=json.loads((DATA/'hotel-offers-ids-v1.json').read_text())
        self.db.executemany("INSERT INTO catalog_hotels VALUES (?,4,'Fixture',1)",((n,) for n in ids))
        self.db.commit()

    def deliver(self,mode='monitor',reason=None):
        def read_blob(args):
            name=args[-1].split(':')[-1]
            if name=='scripts/deploy/install_hotel_monitor.php':
                return self.receiver
            self.assertIn(name,{'v2/data/'+s for s in delivery.PLANNERS})
            return (ROOT/name).read_bytes().replace(b'/var/www/anytoour/data',str(self.home).encode())
        with patch.object(delivery,'run',side_effect=read_blob):
            sha,packet=delivery.prepare(mode,'a'*40)
        result=subprocess.run(['php'],input=packet,capture_output=True,timeout=15)
        if reason:
            self.assertNotEqual(result.returncode,0)
            self.assertTrue(result.stdout.decode().endswith('stop_'+reason),result.stdout)
            self.assertFalse(self.marker.exists())
            return
        self.assertEqual(result.returncode,0,result.stdout)
        self.assertTrue(result.stdout.decode().endswith(' '+sha+'\n'))
        if mode=='monitor':
            self.assertIn(b'input=1330 appended=279 covered=1330 inactive=0',result.stdout)

    def effective(self):
        return subprocess.check_output(['php','-r',"""require 'top500-monthly-plan-v1.php';
            require 'published-hotels-monitor-v1.php';
            echo count(v2_all_hotel_monitor_input_ids());"""],cwd=self.data)

    def test_guarded_activation_and_persistent_hold(self):
        self.deliver()
        self.assertEqual(self.effective(),b'1334')
        self.deliver('hold')
        self.assertEqual(self.effective(),b'1054')

    def test_catalogue_and_routes_are_mandatory(self):
        self.db.execute('UPDATE catalog_hotels SET is_active=0 WHERE id=228')
        self.db.commit()
        self.deliver(reason='incomplete_plan')
        self.db.execute('UPDATE catalog_hotels SET is_active=1')
        self.db.execute('UPDATE catalog_departures SET is_active=0')
        self.db.commit()
        self.deliver(reason='incomplete_plan')

    def test_changed_collector_stops_activation(self):
        collector=self.data/delivery.COLLECTOR
        current=(DATA/delivery.COLLECTOR).read_bytes()
        collector.write_bytes(current)
        self.deliver(reason='dependency_changed')
        self.assertEqual(collector.read_bytes(),current)

    def test_unreviewed_timer_stops_activation(self):
        timer=self.data/'hotel-price-timer-v1.php'
        before=timer.read_bytes()
        timer.write_bytes(before+b'\n# fixture unreviewed timer\n')
        self.deliver(reason='dependency_changed')

    def test_foreign_file_preserved(self):
        path=self.data/delivery.PLANNERS[0]
        path.write_bytes(b'foreign')
        self.deliver(reason='conflict')
        self.assertEqual(path.read_bytes(),b'foreign')

    def test_merge_cannot_start_a_schema_bootstrap_or_install(self):
        files=sorted(scope.MONITOR_RELEASE)
        self.assertEqual(scope.choose_scope('push',files)['mode'],'validate-only')
        for mixed in (files[1:],files+['v2/data/schema-v1.sql']):
            with self.assertRaises(scope.ScopeError):
                scope.choose_scope('push',mixed)
        with self.assertRaises(scope.ScopeError):
            scope.choose_scope('push',files,[files[1]])


if __name__=='__main__':
    unittest.main()
