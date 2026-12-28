<?php
/** Real transactions and fixed roster with an offline provider double. */
declare(strict_types=1);
$server = (string)getenv('LOCAL_TV_SCHEMA_TEST_DSN');
if (PHP_SAPI !== 'cli' || !preg_match('/^mysql:host=127\.0\.0\.1;port=[0-9]+;charset=utf8mb4$/D',$server))
    throw new RuntimeException('Dedicated loopback required');
$source = $argv[1];
require_once $source.'/v2/data/local-tv-catalog-v1.php';
require_once __DIR__.'/../scripts/catalog/anytour_tv19_acquire.php';
require_once __DIR__.'/../scripts/catalog/anytour_tv19_facts.php';
require_once __DIR__.'/../scripts/catalog/anytour_tv11_observed.php';
$password = (string)getenv('LOCAL_TV_SCHEMA_TEST_PASSWORD');
$options = [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES=>false,PDO::ATTR_STRINGIFY_FETCHES=>false];
function check19(bool $ok): void { if (!$ok) throw new RuntimeException('Acquisition invariant'); }

// Use a synthetic private receipt so neither real parent needs to enter the test bundle.
$parent = $argv[2].'/parent';
mkdir($parent,0700);
file_put_contents($parent.'/result.json',"{}\n");
chmod($parent.'/result.json',0600);
$verify = new ReflectionMethod(AnyTourTv19::class,'verifyParent');
$verifyParent = static function(string $sha) use ($verify,$parent): bool {
    try { $verify->invoke(null,$parent,$sha,AnyTourTv19::TAIL_IDS); }
    catch (RuntimeException $e) { return false; }
    return true;
};
$sha = hash('sha256',"{}\n");
check19($verifyParent($sha) && !$verifyParent(AnyTourTv19::TAIL_PARENT_SHA));
foreach (['started','response','result'] as $suffix) {
    $marker = $parent.'/4394045-'.$suffix.'.json';
    touch($marker);
    check19(!$verifyParent($sha));
    unlink($marker);
    symlink($parent.'/missing',$marker);
    check19(!$verifyParent($sha));
    unlink($marker);
}
check19($verifyParent($sha));

final class Tv19Ack extends PDO {
    public bool $lost = false;
    public function commit():bool {
        $ok = parent::commit();
        if ($this->lost) throw new RuntimeException('lost_ack');
        return $ok;
    }
}
$root = new PDO($server,'root',$password,$options);
$name = 'anytour_tv20_native_fixture';
$root->exec("CREATE DATABASE $name CHARACTER SET utf8mb4");
try {
    $db = new Tv19Ack(str_replace(';charset=',";dbname=$name;charset=",$server),'root',$password,$options);
    check19($db->query('SELECT DATABASE()')->fetchColumn() === $name);
    foreach (['20260916-anytour-canonical-catalog','20261010-local-tv-catalog'] as $migration) {
        $sql = file_get_contents($source.'/v2/data/migrations/'.$migration.'.sql');
        foreach (explode(';',preg_replace('/^\s*--.*$/m','',$sql)) as $part) if (trim($part) !== '') $db->exec($part);
    }
    $db->exec('CREATE TABLE catalog_hotels(id INT PRIMARY KEY,country_id INT,region_id INT,name VARCHAR(255),is_active TINYINT)');
    $db->exec('CREATE TABLE catalog_hotel_details(hotel_id INT PRIMARY KEY,status VARCHAR(30),fetched_at DATETIME,
        source_hash CHAR(64),raw_json LONGTEXT)');
    $neos = ['name'=>'NEOS CLUB MANGROVE BAY RESORT MARSA ALAM','category'=>4,'country'=>['id'=>1,'name'=>'Египет'],
        'region'=>['id'=>11,'name'=>'Марса Алам','countryId'=>1]];
    $mark = ['name'=>'MARKLAND BEACH VIEW','category'=>3,'country'=>['id'=>2,'name'=>'Таиланд'],
        'region'=>['id'=>7,'name'=>'Паттайя','countryId'=>2]];
    $fixtures = [167580=>$neos,33516=>$mark];
    foreach ($fixtures as $id=>$p) {
        $db->prepare('INSERT INTO catalog_hotels VALUES(?,?,?,?,1)')->execute([$id,$p['country']['id'],$p['region']['id'],$p['name']]);
    }
    foreach (AnyTourTv19::SCOPE as $id=>$p) {
        if ($p[3] === 'not_found') $db->exec("INSERT INTO catalog_hotel_details VALUES($id,'not_found','2026-10-10 01:00:00',NULL,NULL)");
    }
    $db->exec('CREATE TABLE tour_operator_identity_observations (hotel_id INT,search_id INT,operator_id INT,
        country_id INT,region_id INT,region_name VARCHAR(80),hotel_name VARCHAR(255),native_id_conflict INT,
        fingerprint CHAR(64),first_seen_at DATETIME,last_seen_at DATETIME,observation_count INT,source VARCHAR(80),
        PRIMARY KEY (hotel_id,operator_id)) ENGINE=InnoDB');
    foreach ([4235327,4394045] as $tv) {
        $db->exec("INSERT INTO tour_operator_identity_observations VALUES($tv,125,7,2,7,'Паттайя','Hôtel Test',0,
            SHA2('tourvisor|$tv|7',256),'2026-12-27','2026-12-27',1,'user_search')");
    }
    foreach (['filled','stop','quota','identity','lost','remaining','remaining_stop','tail','tail_stop','tail_lost'] as $case) {
        $followup = str_starts_with($case,'remaining');
        $tail = str_starts_with($case,'tail');
        $db->exec('DELETE FROM local_tv_hotels');
        foreach (AnyTourTv19::SCOPE as $id=>$p) {
            $last = $id === 58634 ? '2026-10-09 00:00:00' : '2026-12-27 00:00:00';
            $db->prepare("INSERT INTO local_tv_hotels(id,state,first_seen_at,last_seen_at,pending_since,
                discovery_json,content_json,manual_json,source_absent_json) VALUES(?,?,?, ?,? ,?,'{}','{}','[]')")
                ->execute([$id,$p[0],$last,$last,$last,LocalTvCatalogV1::json($fixtures[$id] ?? [])]);
        }
        $dir = $argv[2].'/'.$case;
        mkdir($dir,0700);
        $calls = [];
        $db->lost = in_array($case,['lost','tail_lost'],true);
        $fetch = static function(int $id) use (&$calls,$dir,$fixtures,$case) {
            check19(is_file("$dir/$id-started.json") && !in_array($id,$calls,true));
            $calls[] = $id;
            if (str_ends_with($case,'stop')) throw new RuntimeException('Tourvisor HTTP 404 after 1 attempt(s)');
            if ($case === 'quota') throw new RuntimeException('Tourvisor HTTP 429 after 1 attempt(s)');
            if ($case === 'identity') return [['id'=>$id],['id'=>78106]];
            $h = $fixtures[$id] ?? ['name'=>'Hotel fixture','country'=>['id'=>2]];
            return [array_merge($h,['id'=>$id,'common'=>['description'=>'PRIVATE'],
                'images'=>['https://static.tourvisor.ru/hotel_pics/reg-1/11.jpg','https://fixture.test/private.jpg']])];
        };
        try {
            $data = AnyTourTv19::run($db,$dir,$fetch,$followup,$tail);
            check19(!$db->lost);
        } catch (RuntimeException $error) {
            $first = $tail ? 4363076 : 167580;
            check19($db->lost && $error->getMessage() === 'lost_ack' && $calls === [$first]
                && (int)$db->query("SELECT revision FROM local_tv_hotels WHERE id=$first")->fetchColumn() === 2
                && is_file("$dir/$first-response.json") && !file_exists("$dir/$first-result.json"));
            continue;
        }
        if ($tail) {
            $wanted = [4363076,4363097,4363394,4364867,4364870,4364891,4393382,4394045];
            check19(array_keys($data) === ['attempted','writes','stop','rows']
                && array_column($data['rows'],'id') === $wanted && $data['attempted'] === count($calls));
            if ($case === 'tail') {
                check19($calls === $wanted && $data['writes'] === 8 && $data['stop'] === null
                    && array_column($data['rows'],'readback') === array_fill(0,8,true));
            } else {
                check19($calls === array_slice($wanted,0,3) && $data['writes'] === 0 && $data['stop'] === 'three_errors');
                foreach (array_slice($data['rows'],3) as $row) {
                    check19($row['outcome'] === 'deferred' && !$row['attempted']
                        && !file_exists($dir.'/'.$row['id'].'-started.json'));
                }
                check19(!file_exists($dir.'/4394045-observed.json'));
            }
            echo json_encode($data,JSON_THROW_ON_ERROR)."\n";
            continue;
        }
        if ($followup) {
            $wanted = AnyTourTv19::REMAINING_IDS;
            check19(array_column($data['rows'],'id') === $wanted && count($wanted) === 11);
            check19(!array_intersect($calls,[167580,33516,126759,141602,28257,4363124,58634,4212056,4307,78106]));
            if ($case === 'remaining') {
                check19($calls === $wanted && $data['writes'] === 11 && $data['discovery'] === []);
            } else {
                check19($calls === array_slice($wanted,0,3) && $data['stop'] === 'three_errors');
                check19(array_column($data['discovery'],'id') === $wanted && $data['writes'] === 2);
                check19($data['discovery'][0]['status'] === 'recovered' && $data['discovery'][10]['name'] === 'Hôtel Test');
                check19(!is_file($dir.'/4394045-started.json') && is_file($dir.'/4394045-observed.json'));
                check19((int)$db->query("SELECT COUNT(*) FROM local_tv_hotels WHERE source_json IS NOT NULL")->fetchColumn() === 0);
            }
            echo json_encode($data,JSON_THROW_ON_ERROR)."\n";
            continue;
        }
        check19($calls[0] === 167580 && !in_array(4307,$calls,true) && !in_array(58634,$calls,true));
        check19(count($calls) === $data['attempted'] && count($data['rows']) === 19);
        if ($case === 'filled') {
            check19(count($calls) === 14 && $data['writes'] === 14 && $data['rows'][6]['outcome'] === 'no_new_observation');
            check19($data['rows'][0]['readback'] && $data['rows'][0]['fields'] === [] && $data['rows'][0]['images'] === 1);
            check19(!str_contains(LocalTvCatalogV1::json((new LocalTvCatalogV1($db))->read($calls)),'PRIVATE'));
        } else {
            check19($data['writes'] === 0 && count($calls) === ($case === 'quota' ? 1 : 3)
                && $data['stop'] === ($case === 'quota' ? 'provider_stop' : 'three_errors'));
        }
        echo json_encode($data,JSON_THROW_ON_ERROR)."\n";
    }
} finally { $root->exec("DROP DATABASE $name"); }
