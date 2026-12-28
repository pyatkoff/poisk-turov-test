<?php
/** Disposable native MySQL only. No site config or supplier traffic. */
declare(strict_types=1);
$server = (string)getenv('LOCAL_TV_SCHEMA_TEST_DSN');
$source = $argv[1] ?? '';
if (PHP_SAPI !== 'cli' || !preg_match('/^mysql:host=127\.0\.0\.1;port=[0-9]+;charset=utf8mb4$/D',$server)
    || $source === '' || realpath($source) !== $source) throw new RuntimeException('Dedicated loopback and source required');
require_once $source.'/v2/data/local-tv-catalog-v1.php';
require_once __DIR__.'/../scripts/catalog/anytour_tv11_observed.php';
$password = (string)getenv('LOCAL_TV_SCHEMA_TEST_PASSWORD');
$options = [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES=>false,PDO::ATTR_STRINGIFY_FETCHES=>false];
$checks = 0;
function tv11_check(bool $ok, string $msg): void
{
    global $checks;
    if (!$ok) throw new RuntimeException('TV11 fixture: '.$msg);
    ++$checks;
}
$root = new PDO($server,'root',$password,$options);
$name = 'anytour_tv20_native_fixture';
$root->exec("CREATE DATABASE `$name` CHARACTER SET utf8mb4");
try {
    $db = new PDO(str_replace(';charset=',";dbname=$name;charset=",$server),'root',$password,$options);
    tv11_check($db->query('SELECT DATABASE()')->fetchColumn() === $name,'dedicated schema');
    foreach (['20260916-anytour-canonical-catalog','20261010-local-tv-catalog'] as $migration) {
        $sql = file_get_contents($source.'/v2/data/migrations/'.$migration.'.sql');
        if ($sql === false) throw new RuntimeException('Missing pinned migration');
        foreach (explode(';',preg_replace('/^\s*--.*$/m','',$sql)) as $part) if (trim($part) !== '') $db->exec($part);
    }
    $dir = $argv[2];
    $db->exec('CREATE TABLE catalog_hotels (id INT PRIMARY KEY) ENGINE=InnoDB');
    $db->exec('CREATE TABLE catalog_hotel_details (hotel_id INT PRIMARY KEY,status VARCHAR(30),fetched_at DATETIME,
        source_hash CHAR(64),raw_json LONGTEXT) ENGINE=InnoDB');
    $id=4235327;
    $seen='2026-11-12 16:49:05';
    $db->exec("INSERT INTO catalog_hotel_details VALUES($id,'not_found','2026-10-04 10:09:37',NULL,NULL)");
    $db->exec("INSERT INTO local_tv_hotels(id,first_seen_at,last_seen_at,pending_since,discovery_json,content_json,
        manual_json,source_absent_json) VALUES($id,'2026-09-10 00:00:00','$seen','$seen','[]','{}','{}','[]')");
    $read = static fn()=> $db->query("SELECT * FROM local_tv_hotels WHERE id=$id")->fetch();
    $before=$read();
    $cache=$db->query("SELECT status,fetched_at,source_hash,SHA2(raw_json,256) digest FROM catalog_hotel_details WHERE hotel_id=$id")->fetch();
    $recover=static fn()=>AnyTourTv11Observed::recover($db,$id,$before,$cache,$dir);
    $denied=static function(string $status) use ($db,$recover,$read,$before) {
        $r=$recover();
        tv11_check($r['status']===$status && $r['name']===null && $r['proof']===null && !$db->inTransaction()
            && $read()===$before,'guard '.$status);
    };
    try { $recover(); throw new RuntimeException('missed lock'); }
    catch (RuntimeException $e) { tv11_check($e->getMessage()==='tv11_observation_scope','daily lock'); }
    tv11_check((int)$db->query("SELECT GET_LOCK('anytour-local-tv-daily',0)")->fetchColumn()===1,'test lock');
    try { AnyTourTv11Observed::recover($db,167580,$before,$cache,$dir); throw new RuntimeException('missed id'); }
    catch (RuntimeException $e) { tv11_check($e->getMessage()==='tv11_observation_scope','scope'); }
    $denied('unavailable');
    $db->exec('CREATE TABLE tour_operator_identity_observations (hotel_id INT,search_id INT,operator_id INT,
        country_id INT,region_id INT,region_name VARCHAR(80),hotel_name VARCHAR(255),native_id_conflict INT,
        fingerprint CHAR(64),first_seen_at DATETIME,last_seen_at DATETIME,observation_count INT,source VARCHAR(80),
        PRIMARY KEY (hotel_id,operator_id)) ENGINE=InnoDB');
    $seed = static function() use ($db,$id,$seen) {
        $db->exec("DELETE FROM tour_operator_identity_observations");
        $db->exec("INSERT INTO tour_operator_identity_observations VALUES($id,6754981,7,2,7,'Паттайя','Test Bay',0,
            SHA2('tourvisor|$id|7',256),'$seen','$seen',1,'user_search')");
    };
    foreach (["country_id=1","fingerprint='bogus'","native_id_conflict=1","hotel_name='<b>Test</b>'",
        "hotel_name='https://invalid.test'","hotel_name='Fortuna 5'","hotel_name='unknown'"] as $change) {
        $seed();
        $db->exec('UPDATE tour_operator_identity_observations SET '.$change);
        $denied('conflict');
    }
    foreach (["search_id=0","source='other'","last_seen_at='2026-11-11',first_seen_at='2026-11-11'"] as $change) {
        $seed();
        $db->exec('UPDATE tour_operator_identity_observations SET '.$change);
        $denied('unavailable');
    }
    $seed();
    $db->exec("INSERT INTO catalog_hotels VALUES($id)");
    $denied('changed_hold');
    $db->exec("DELETE FROM catalog_hotels");
    $db->exec("UPDATE catalog_hotel_details SET status='success'");
    $denied('changed_hold');
    $db->exec("UPDATE catalog_hotel_details SET status='not_found'");
    $db->exec('CREATE TABLE hot_tours_current(hotel_id INT,hotel_name VARCHAR(255),region_id INT,
        region_name VARCHAR(80),country_id INT,departure_id INT,nights INT,currency CHAR(3),tour_id VARCHAR(80),
        departure_date DATE,fetched_at DATETIME,snapshot_key CHAR(64),KEY hotel_idx(hotel_id)) ENGINE=InnoDB');
    $db->exec("INSERT INTO hot_tours_current VALUES($id,'Other Hotel',7,'Паттайя',2,1,7,'RUB','private',
        '2026-12-01','$seen',SHA2('1|2|$id|private|2026-12-01|7|RUB',256))");
    $denied('conflict');
    $db->exec("UPDATE hot_tours_current SET hotel_name='Test Bay',region_id=9");
    $denied('conflict');
    $db->exec("UPDATE hot_tours_current SET region_id=7");
    $result=$recover();
    $bytes=file_get_contents($dir.'/'.$id.'-observed.json');
    tv11_check($result===['id'=>$id,'status'=>'recovered','name'=>'Test Bay','regionId'=>7,'observed'=>$seen,
        'proof'=>hash('sha256',$bytes),'revision'=>2],'receipt');
    tv11_check(!str_contains($bytes,'6754981') && !str_contains($bytes,'private'),'proof redaction');
    $identity=['name'=>'Test Bay','country'=>['id'=>2,'name'=>'Таиланд'],'region'=>['id'=>7,'name'=>'Паттайя','countryId'=>2]];
    $after=$read();
    tv11_check($after===array_replace($before,['discovery_json'=>LocalTvCatalogV1::json($identity),'revision'=>2]),'exact changes');
    tv11_check($recover()['status']==='changed_hold' && $after===$read(),'no replay');
    echo "TV11 observed checks: $checks\n";
} finally {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    $db=null;
    $root->exec("DROP DATABASE $name");
}
