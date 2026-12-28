<?php
/** Disposable native MySQL only. No site config or supplier traffic. */
declare(strict_types=1);
$server = (string)getenv('LOCAL_TV_SCHEMA_TEST_DSN');
$source = $argv[1] ?? '';
if (PHP_SAPI !== 'cli' || !preg_match('/^mysql:host=127\.0\.0\.1;port=[0-9]+;charset=utf8mb4$/D',$server)
    || $source === '' || realpath($source) !== $source) throw new RuntimeException('Dedicated loopback and source required');
require_once $source.'/v2/data/local-tv-catalog-v1.php';
require_once __DIR__.'/../scripts/catalog/anytour_tv19_facts.php';
$password = (string)getenv('LOCAL_TV_SCHEMA_TEST_PASSWORD');
$options = [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES=>false,PDO::ATTR_STRINGIFY_FETCHES=>false];
$checks = 0;
function tv19_check(bool $ok, string $msg): void
{
    global $checks;
    if (!$ok) throw new RuntimeException('TV19 fixture: '.$msg);
    ++$checks;
}
$root = new PDO($server,'root',$password,$options);
$name = 'anytour_tv20_native_fixture';
$root->exec("CREATE DATABASE `$name` CHARACTER SET utf8mb4");
try {
    $db = new PDO(str_replace(';charset=',";dbname=$name;charset=",$server),'root',$password,$options);
    tv19_check($db->query('SELECT DATABASE()')->fetchColumn() === $name,'dedicated schema');
    foreach (['20260916-anytour-canonical-catalog','20261010-local-tv-catalog'] as $migration) {
        $sql = file_get_contents($source.'/v2/data/migrations/'.$migration.'.sql');
        if ($sql === false) throw new RuntimeException('Missing pinned migration');
        foreach (explode(';',preg_replace('/^\s*--.*$/m','',$sql)) as $part) if (trim($part) !== '') $db->exec($part);
    }
    $db->exec("CREATE TABLE catalog_hotel_details(hotel_id INT PRIMARY KEY,status VARCHAR(30),fetched_at DATETIME,
        source_hash CHAR(64),raw_json LONGTEXT)");
    $db->exec("CREATE TABLE catalog_hotels(id INT UNSIGNED PRIMARY KEY,country_id INT UNSIGNED,region_id INT UNSIGNED,
        name VARCHAR(255),is_active TINYINT) ENGINE=InnoDB");
    $db->exec("INSERT INTO catalog_hotels VALUES(167580,1,11,'NEOS Club Mangrove Bay',1)");
    $db->exec("INSERT INTO local_tv_hotels(id,first_seen_at,last_seen_at,pending_since,discovery_json,
        content_json,manual_json,source_absent_json) VALUES(167580,NOW(),NOW(),NOW(),'[]','{}','{}','[]'),
        (33516,NOW(),NOW(),NOW(),'[]','{}','{}','[]')");
    $read = static fn(int $id=167580) => $db->query("SELECT * FROM local_tv_hotels WHERE id=$id")->fetch();
    $catalog = $db->query('SELECT name,country_id,region_id,is_active FROM catalog_hotels WHERE id=167580')->fetch();
    $old = ['rating'=>3,'images'=>['https://example.test/old.jpg'],'primaryImage'=>'https://example.test/old.jpg'];
    $db->prepare('UPDATE local_tv_hotels SET content_json=? WHERE id=167580')->execute([LocalTvCatalogV1::json($old)]);
    $before = $read();
    $hotel = ['id'=>167580,'name'=>'NEOS Club Mangrove Bay','country'=>['id'=>1,'name'=>'Egypt','image'=>'PRIVATE'],
        'region'=>['id'=>11,'countryId'=>1,'name'=>'Bay'],'category'=>4,'rating'=>4.7,
        'images'=>['https://example.test/PRIVATE.jpg'],'primaryImage'=>'https://static.tourvisor.ru/hotel_pics/reg-1/11.jpg',
        'common'=>['description'=>'PRIVATE','latitude'=>25.1,'longitude'=>34.3,'address'=>'Bay 1']];
    $now = '2026-12-28 22:00:00';
    $save = static fn(array $h,array $b) => AnyTourTv19Facts::save($db,167580,$h,$b,$catalog,null,$now);
    foreach ([['id'=>167580.0],['id'=>78106],['name'=>'Mangrove Bay'],['name'=>'Fortuna'],
        ['country'=>['id'=>2]],['region'=>['id'=>7]],['region'=>['id'=>11,'countryId'=>2]]] as $patch) {
        tv19_check($save(array_replace($hotel,$patch),$before)['outcome'] === 'identity_hold' && $read() === $before,'identity');
    }
    $db->exec('UPDATE catalog_hotels SET is_active=0');
    tv19_check($save($hotel,$before)['outcome'] === 'changed_hold','catalog changed');
    $db->exec('UPDATE catalog_hotels SET is_active=1');
    $db->exec("INSERT INTO catalog_hotel_details VALUES(167580,'success',NOW(),NULL,NULL)");
    tv19_check($save($hotel,$before)['outcome'] === 'changed_hold','cache changed');
    $db->exec("DELETE FROM catalog_hotel_details");
    $ok = $save($hotel,$before);
    tv19_check($ok === ['outcome'=>'updated','fields'=>['name','country','region','category','coordinates','address'],
        'revision'=>2],'exact added facts');
    $after = $read();
    $public = (new LocalTvCatalogV1($db))->read([167580])['items'][0];
    tv19_check(!str_contains(LocalTvCatalogV1::json($public),'PRIVATE') && $public['rating'] === 3
        && $public['images'] === $old['images'] && $public['primaryImage'] === $old['primaryImage'],'gallery and facts preserved');
    tv19_check($after['source_json'] === LocalTvCatalogV1::json($hotel)
        && $after['source_sha256'] === hash('sha256',$after['source_json']),'private raw');
    tv19_check($save($hotel,$before)['outcome'] === 'changed_hold','stale revision');
    tv19_check($save($hotel,$after)['outcome'] === 'unchanged' && $read() === $after,'idempotent');
    $hotel['common']['build'] = '1999';
    $worse = $hotel;
    unset($worse['images']);
    tv19_check($save($worse,$after)['outcome'] === 'changed_hold' && $read() === $after,'preserve prior source');
    $db->exec("INSERT INTO anytour_hotels(profile_json,profile_sha256,created_at,updated_at) VALUES('{}',SHA2('{}',256),NOW(),NOW())");
    $db->exec("INSERT INTO anytour_hotel_sources(namespace,external_key,anytour_hotel_id,acquired_via,source_json,
        source_sha256,first_seen_at,last_seen_at) VALUES('legacy_catalog','167580',1,'fixture','{}',SHA2('{}',256),NOW(),NOW())");
    tv19_check($save($hotel,$after)['outcome'] === 'changed_hold','legacy link');
    $db->exec("UPDATE anytour_hotel_sources SET namespace='anytour_local_id'");
    tv19_check($save($hotel,$after)['outcome'] === 'changed_hold','alias link');
    $db->exec("DELETE FROM anytour_hotel_sources");
    $db->exec("INSERT INTO local_tv_legacy_links VALUES(1,167580,'{}',SHA2('{}',256),'[]',NOW())");
    tv19_check($save($hotel,$after)['outcome'] === 'changed_hold' && $read() === $after,'reverse link');
    $thai = ['id'=>33516,'name'=>'Markland Beach View','country'=>['id'=>2,'name'=>'Thailand']];
    tv19_check(AnyTourTv19Facts::save($db,33516,$thai,$read(33516),null,null,$now)['outcome'] === 'updated','Thai LOCAL only');
    tv19_check(!$db->inTransaction(),'no leaked transaction');
    echo "TV19 facts checks: $checks\n";
} finally {
    $root->exec("DROP DATABASE `$name`");
}
