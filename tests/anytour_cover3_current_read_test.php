<?php
/** Synthetic evidence only, in a newly created disposable loopback MySQL schema. */
declare(strict_types=1);
require_once __DIR__.'/../scripts/catalog/anytour_cover3_current_read.php';

$server=(string)getenv('LOCAL_PROFILE_TEST_DSN');
$source=(string)getenv('LOCAL_PROFILE_SOURCE_ROOT');
if(PHP_SAPI!=='cli'||!preg_match('/^mysql:host=127\.0\.0\.1;port=[0-9]+;charset=utf8mb4$/D',$server)
    ||$source===''||realpath($source)!==$source)throw new RuntimeException('Dedicated loopback and source required');
require_once $source.'/v2/data/anytour-canonical-catalog-v1.php';
$password=(string)getenv('LOCAL_STAY_TEST_PASSWORD');
$options=[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false];

final class Cover3Probe extends PDO
{
    public bool $probe=true;
    public int $denied=0;
    public int $rollbacks=0;
    private function proveReadOnly():void
    {
        try {
            parent::exec('UPDATE catalog_hotels SET is_active=is_active WHERE id=151010');
        } catch(PDOException $e) {
            if((int)($e->errorInfo[1]??0)!==1792)throw $e;
            ++$this->denied;
            return;
        }
        throw new RuntimeException('Server accepted a write inside reader');
    }
    public function beginTransaction():bool
    {
        $started=parent::beginTransaction();
        if($this->probe)$this->proveReadOnly();
        return $started;
    }
    public function rollBack():bool
    {
        $ok=parent::rollBack();
        if($this->probe&&$ok)++$this->rollbacks;
        return $ok;
    }
    public function exec(string $statement):int|false
    {
        $result=parent::exec($statement);
        if($this->probe&&preg_match('/^START TRANSACTION/i',$statement))$this->proveReadOnly();
        if($this->probe&&preg_match('/^ROLLBACK$/i',$statement))++$this->rollbacks;
        return $result;
    }
}

$checks=0;
function cover3_check(bool $ok,string $why):void
{
    global $checks;
    if(!$ok)throw new RuntimeException('COVER3 fixture: '.$why);
    ++$checks;
}
function cover3_json(array $value):string
{
    $sort=static function(mixed $v)use(&$sort):mixed{
        if(!is_array($v))return $v;
        if(!array_is_list($v))ksort($v,SORT_STRING);
        return array_map($sort,$v);
    };
    return json_encode($sort($value),JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE);
}
function cover3_snapshot(PDO $db):string
{
    $rows=[];
    foreach($db->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN)as $table){
        $rows[$table]=array_map('serialize',$db->query("SELECT * FROM `$table`")->fetchAll());
        sort($rows[$table],SORT_STRING);
    }
    return hash('sha256',serialize($rows));
}
function cover3_read(Cover3Probe $db,bool $reject=false):array
{
    $caller=$db->inTransaction();
    $denied=$db->denied;
    $rollbacks=$db->rollbacks;
    try {
        $rows=anytour_cover3_current_read($db);
    } catch(RuntimeException $e) {
        if(!$reject||$e->getMessage()!=='COVER3_GUARD')throw $e;
        $rows=null;
    }
    cover3_check($db->inTransaction()===$caller&&$db->denied===$denied+(int)!$caller
        &&$db->rollbacks===$rollbacks+(int)!$caller,'native READ ONLY, rollback, caller ownership');
    if($reject){
        cover3_check($rows===null,'expected guard');
        return [];
    }
    cover3_check(array_is_list($rows)&&array_column($rows,'tvId')===[151010,151784,162300]
        &&array_column($rows,'ownId')===[7300,15847,4286],'exact ordered roster only');
    cover3_check(!preg_match('~PRIVATE_FIXTURE|https?://|source_json|raw_json|manual_json|profile_json~',cover3_json($rows)),
        'no raw payloads, names, URLs or provider keys');
    return $rows;
}

$root=new PDO($server,'root',$password,$options);
$rawInfo = new ReflectionMethod(AnyTourCover3CurrentRead::class, 'raw');
foreach (['[{"id":151010}]'=>151010, '[{"id":151010},{"id":151784}]'=>null] as $json=>$id) {
    $item = $rawInfo->invoke(null, $json, hash('sha256', $json));
    cover3_check($item['rawId'] === $id && $item['rawHashOk'], 'single object in a list');
}
$gallery = new ReflectionMethod(AnyTourCover3CurrentRead::class, 'gallery');
foreach (['r%65g-400/6.jpg', 'REG-400/6.jpg', 'main400/151784.jpg', 'foo/%2e%2e/reg-400/6.jpg'] as $suffix) {
    $url = 'https://static.tourvisor.ru/hotel_pics/'.$suffix;
    cover3_check(!$gallery->invoke(null, json_encode([$url]), 162300), 'unusable gallery entry');
    cover3_check($gallery->invoke(null, json_encode([$url, 'https://static.tourvisor.ru/hotel_pics/main400/162300.jpg']), 162300),
        'independent valid gallery entry');
}
// Fingerprint the installed sources as inert bytes, even if they contain PHP.
$site = sys_get_temp_dir().'/cover3-'.bin2hex(random_bytes(12));
$data = $site.'/data';
if (!mkdir($data, 0700, true)) throw new RuntimeException('fixture directory');
$runtime = new ReflectionMethod(AnyTourCover3CurrentRead::class, 'runtime');
$names = ['price-observer-v1.php', 'local-tv-catalog-v1.php', 'migrate-hotel-media-v1.php'];
try {
    $pins = array_fill_keys($names, null);
    cover3_check($runtime->invoke(null, $site) == $pins, 'absent files are not version proofs');
    foreach ($names as $file) {
        $inert = '<?php throw new Exception("do not execute '.$file.'");';
        file_put_contents($data.'/'.$file, $inert);
        $pins[$file] = hash('sha256', $inert);
    }
    cover3_check($runtime->invoke(null, $site) == $pins, 'three exact file hashes');
    file_put_contents($data.'/'.$names[1], 'changed');
    cover3_check($runtime->invoke(null, $site) != $pins, 'changed version detected');
    unlink($data.'/'.$names[1]);
    symlink($data.'/'.$names[0], $data.'/'.$names[1]);
    $rejected = false;
    try { $runtime->invoke(null, $site); }
    catch (RuntimeException $e) { $rejected = $e->getMessage() === 'COVER3_GUARD'; }
    cover3_check($rejected, 'linked runtime not admitted');
} finally {
    foreach ($names as $file) if (is_link($data.'/'.$file) || is_file($data.'/'.$file)) unlink($data.'/'.$file);
    rmdir($data);
    rmdir($site);
}
$name='anytour_cover3_native_fixture';
// The finally block is reachable only after CREATE succeeds. Never reuse an existing schema.
$root->exec("CREATE DATABASE `$name` CHARACTER SET utf8mb4");
try {
    $db=new Cover3Probe(str_replace(';charset=',";dbname=$name;charset=",$server),'root',$password,$options);
    cover3_check($db->query('SELECT DATABASE()')->fetchColumn()===$name,'dedicated schema');
    foreach(['20260916-anytour-canonical-catalog','20261010-local-tv-catalog']as $migration){
        $sql=file_get_contents($source.'/v2/data/migrations/'.$migration.'.sql');
        if($sql===false)throw new RuntimeException('Missing pinned migration');
        foreach(explode(';',preg_replace('/^\s*--.*$/m','',$sql))as $part)if(trim($part)!=='')$db->exec($part);
    }
    $db->exec('CREATE TABLE catalog_hotels(id INT UNSIGNED PRIMARY KEY,country_id INT UNSIGNED,region_id INT UNSIGNED,
        name VARCHAR(255),is_active TINYINT,primary_image_url VARCHAR(1024),image_updated_at DATETIME) ENGINE=InnoDB');
    $db->exec('CREATE TABLE catalog_hotel_details(hotel_id INT UNSIGNED PRIMARY KEY,status VARCHAR(24),source_hash CHAR(64),
        description MEDIUMTEXT,images_json MEDIUMTEXT,raw_json LONGTEXT,fetched_at DATETIME) ENGINE=InnoDB');
    $db->exec('CREATE TABLE hot_tours_current(hotel_id INT,country_id INT,hotel_name VARCHAR(255),picture_url VARCHAR(1024)) ENGINE=InnoDB');
    $db->exec('CREATE TABLE andromeda_hotel_identities(supplier_namespace VARCHAR(40),external_hotel_id VARCHAR(32),
        local_hotel_id INT,decision_status VARCHAR(16),PRIMARY KEY(supplier_namespace,external_hotel_id)) ENGINE=InnoDB');
    $db->exec('CREATE TABLE anex_hotel_search_mappings(anex_hotel_id INT PRIMARY KEY,catalog_hotel_id INT,enabled INT) ENGINE=InnoDB');
    $db->exec('CREATE TABLE anex_hotel_decisions(anex_hotel_id INT PRIMARY KEY,catalog_hotel_id INT,decision_status VARCHAR(32)) ENGINE=InnoDB');
    $db->exec('CREATE TABLE anex_review_pair_exclusions(anex_hotel_id INT,catalog_hotel_id INT,
        PRIMARY KEY(anex_hotel_id,catalog_hotel_id)) ENGINE=InnoDB');

    $insert=$db->prepare("INSERT INTO anytour_hotels(id,profile_json,profile_sha256,revision,is_active,created_at,updated_at)
        VALUES(?,?,?,?,1,NOW(),NOW())");
    $edge=$db->prepare("INSERT INTO anytour_hotel_sources(namespace,external_key,anytour_hotel_id,acquired_via,
        source_json,source_sha256,first_seen_at,last_seen_at) VALUES(?,?,?,?,?,?,NOW(),NOW())");
    $local=$db->prepare("INSERT INTO local_tv_hotels(id,first_seen_at,last_seen_at,pending_since,state,discovery_json,
        content_json,manual_json,source_absent_json,source_json,source_sha256) VALUES(?,NOW(),NOW(),NOW(),'ready',?,'{}','{}','[]',?,?)");
    $reverse=$db->prepare("INSERT INTO local_tv_legacy_links VALUES(?,?,?,?,'{}',NOW())");
    $catalog=$db->prepare('INSERT INTO catalog_hotels VALUES(?,1,?,?,1,?,?)');
    $details=$db->prepare("INSERT INTO catalog_hotel_details VALUES(?,'success',?,'PRIVATE_FIXTURE',?,?,NOW())");
    $hot=$db->prepare('INSERT INTO hot_tours_current VALUES(?,?,?,?)');
    $pairs=[151010=>7300,151784=>15847,162300=>4286];
    $regions=[151010=>5,151784=>11,162300=>6];
    $base='https://static.tourvisor.ru/hotel_pics/';
    $regional=$base.'reg-400/6.jpg';
    foreach($pairs as $tv=>$own){
        $hotel='PRIVATE_FIXTURE '.$tv;
        $main=$base."main400/$tv.jpg";
        $picture=$tv===162300?$regional:null;
        $seed=['id'=>$tv,'name'=>$hotel,'country'=>['id'=>1,'name'=>'Egypt'],'region'=>['id'=>$regions[$tv]],
            'primaryImage'=>$picture,'images'=>$picture?[$picture]:[],'description'=>null];
        $bytes=AnyTourCanonicalCatalog::json($seed);
        $seeds[$tv]=$seed;
        $digest=hash('sha256',$bytes);
        $profile=AnyTourCanonicalCatalog::initialProfile($seed);
        $initial=AnyTourCanonicalCatalog::json($profile);
        $revision=$tv===151784?2:1;
        if($revision===2)$profile['description']='PRIVATE_FIXTURE';
        $current=$revision===1?$initial:cover3_json($profile);
        $profiles[$tv]=$profile;
        $beforeHash[$tv]=hash('sha256',cover3_json($profile+['id'=>$own,'catalog'=>'anytour','revision'=>$revision]));
        $insert->execute([$own,$current,hash('sha256',$current),$revision]);
        $edge->execute(['legacy_catalog',(string)$tv,$own,'saved_catalog',$bytes,$digest]);
        $alias=['schema_version'=>1,'accepted_local_hotel_id'=>$tv,'canonical_hotel_id'=>$own,
            'derived_from_namespace'=>'legacy_catalog','derived_from_source_sha256'=>$digest];
        $aliases[$tv]=$alias;
        $edge->execute(['anytour_local_id',(string)$tv,$own,'canonical_local_alias_v1',cover3_json($alias),hash('sha256',cover3_json($alias))]);
        if($revision===2){
            $proof=['schema_version'=>1,'canonical_hotel_id'=>$own,'accepted_local_hotel_id'=>$tv,
                'result_profile_sha256'=>hash('sha256',$current),'previous_profile_sha256'=>hash('sha256',$initial),
                'result_revision'=>2,'fields_updated'=>['description']];
            $edge->execute(['profile_sync:retained_tv_v1',"$own:2",$own,'profile_sync_imported_v1',
                cover3_json($proof),hash('sha256',cover3_json($proof))]);
        }
        $raw=cover3_json(['id'=>$tv,'name'=>$hotel,'common'=>['description'=>'PRIVATE_FIXTURE']]);
        $local->execute([$tv,cover3_json(['name'=>$hotel]),$raw,hash('sha256',$raw)]);
        $snapshot=cover3_json(['profile'=>['id'=>$own,'name'=>$hotel],'sources'=>[]]);
        $links[$tv]=[$own,$tv,$snapshot,hash('sha256',$snapshot)];
        if($tv!==151010)$reverse->execute($links[$tv]);
        $catalog->execute([$tv,$regions[$tv],$hotel,$tv===151010?$main:$picture,$tv===151784?null:'2026-12-14 12:30:00']);
        $details->execute([$tv,hash('sha256',$raw),cover3_json($seed['images']),$raw]);
        if($tv!==151784)$hot->execute([$tv,1,$hotel,$main]);
        else{
            $hot->execute([$tv,2,$hotel,$main]);
            $hot->execute([$tv,1,'Fortuna',$main]);
            $hot->execute([$tv,1,$hotel,$base.'main400/151010.jpg']);
        }
    }
    // Same number in another namespace, a numeric prefix and an unrelated mapping are not evidence.
    $insert->execute([151010,'{}',hash('sha256','{}'),1]);
    $edge->execute(['legacy_catalog','151010X',151010,'saved_catalog','{}',hash('sha256','{}')]);
    $db->exec("INSERT INTO andromeda_hotel_identities VALUES ('andromeda_catalog','PRIVATE_FIXTURE',151010,'accepted'),
        ('andromeda_catalog','151010',999999,'accepted')");
    $db->exec('INSERT INTO anex_hotel_search_mappings VALUES(91001,999999,1)');
    $before=cover3_snapshot($db);
    $rows=cover3_read($db);
    [$first,$second,$third]=$rows;
    foreach($rows as $r){
        $tv=$r['tvId'];$own=$pairs[$tv];$sources=array_column($r['sources'],null,'namespace');
        cover3_check($r['legacyOwnId']===$own&&$r['aliasOwnId']===$own&&$r['resolverOwnId']===$own
            &&$r['profile']['active']&&$r['profile']['profileHashOk']&&$r['profile']['beforeSha256']===$beforeHash[$tv],
            'canonical identity and before-image '.$tv);
        cover3_check(count($r['sources'])===($tv===151784?3:2)&&$sources['anytour_local_id']['aliasOk']
            &&$sources['legacy_catalog']['sourceSha256']===hash('sha256',AnyTourCanonicalCatalog::json($seeds[$tv]))
            &&$sources['legacy_catalog']['seedRegion6']===($tv===162300),'exact seed and alias '.$tv);
        cover3_check(!$r['local']['manual']&&$r['local']['rawId']===$tv&&$r['local']['rawHashOk']
            &&$r['details']['rawId']===$tv&&$r['details']['rawHashOk']&&$r['catalog']['detailsStamp']
            &&$r['catalog']['nameSha256']===$r['profile']['nameSha256'],'retained identity '.$tv);
        if($tv!==151010)cover3_check(!$r['conflict']&&$r['reverseOwnIds']===[$own]&&$r['reverseTvId']===$tv
            &&$r['snapshotHashOk']&&$r['resolvedTvId']===$tv,'reverse evidence '.$tv);
    }
    cover3_check($first['conflict']&&$first['reverseOwnIds']===[]&&$first['reverseTvId']===null
        &&$first['snapshotHashOk']===null&&$first['resolvedTvId']===null,'no inferred reverse link');
    cover3_check(count($first['match']['identities'])===1&&$first['match']['mappings']===[]
        &&$first['match']['identities'][0]['keySha256']===hash('sha256','PRIVATE_FIXTURE'),'only scoped provider evidence');
    cover3_check($first['profile']['emptyMedia']&&!$first['profile']['main400']&&$first['catalog']['main400']
        &&$first['catalog']['imageStamp']&&$first['catalog']['observedMain400'],'saved evidence is not a canonical cover');
    $history=static fn(array $r):array=>array_values(array_filter($r['sources'],static fn(array $s):bool=>$s['revision2']));
    cover3_check($second['profile']['revision']===2&&$second['profile']['emptyMedia']&&count($history($second))===1
        &&$history($second)[0]['revision2Ok']===true,'verified text-only revision');
    cover3_check(!$second['catalog']['observedMain400']&&!$second['catalog']['imageStamp'],'wrong country, generic or wrong image ID');
    cover3_check($third['catalog']['regionCover']&&$third['catalog']['region6']&&!$third['catalog']['main400']
        &&$third['profile']['region6']&&!$third['profile']['main400']&&!$third['profile']['emptyMedia']
        &&!$third['details']['gallery'],'regional placeholder cannot be hotel media');
    cover3_check(cover3_read($db)===$rows&&cover3_snapshot($db)===$before,'repeat and all table snapshots unchanged');

    $reverse->execute($links[151010]);
    $db->exec("UPDATE local_tv_hotels SET manual_json='{\"images.0\":\"PRIVATE_FIXTURE\"}' WHERE id=151010");
    $linked=cover3_read($db)[0];
    cover3_check(!$linked['conflict']&&$linked['resolvedTvId']===151010&&$linked['local']['manual'],'manual LOCAL field independent of links');
    $db->exec("UPDATE local_tv_hotels SET manual_json='{}',state='excluded' WHERE id=151010");
    $excluded=cover3_read($db)[0];
    cover3_check($excluded['conflict']&&$excluded['resolvedTvId']===null&&$excluded['reverseTvId']===151010,'excluded bridge');
    $db->exec("UPDATE local_tv_hotels SET state='ready' WHERE id=151010");
    $db->exec("UPDATE anytour_hotel_sources SET anytour_hotel_id=151010 WHERE namespace='anytour_local_id' AND external_key='151010'");
    $split=cover3_read($db)[0];
    cover3_check($split['conflict']&&$split['aliasOwnId']===151010&&$split['profile']===$first['profile'],'split alias never retargets');
    $db->exec("UPDATE anytour_hotel_sources SET anytour_hotel_id=7300 WHERE namespace='anytour_local_id' AND external_key='151010'");
    $db->exec("INSERT INTO anex_hotel_search_mappings VALUES(91002,151010,1)");
    $db->exec("INSERT INTO anex_hotel_decisions VALUES(91002,999999,'accepted')");
    $manual=cover3_read($db)[0];
    cover3_check($manual['conflict']&&$manual['match']['mappings'][0]['manualOtherTarget'],'conflicting manual target');

    $replace=$db->prepare('UPDATE anytour_hotel_sources SET source_json=?,source_sha256=? WHERE namespace=? AND external_key=?');
    foreach(['accepted_local_hotel_id'=>151010,'previous_profile_sha256'=>str_repeat('0',64),'fields_updated'=>[]]as $field=>$wrong){
        $bytes=cover3_json([$field=>$wrong]+$proof);
        $replace->execute([$bytes,hash('sha256',$bytes),'profile_sync:retained_tv_v1','15847:2']);
        $bad=cover3_read($db)[1];
        cover3_check($bad['conflict']&&$history($bad)[0]['hashOk']&&$history($bad)[0]['revision2Ok']===false,'rehashed invalid history '.$field);
    }
    $bytes=cover3_json($proof);
    $replace->execute([$bytes,hash('sha256',$bytes),'profile_sync:retained_tv_v1','15847:2']);
    $changed=cover3_json(['description'=>'PRIVATE_FIXTURE edited']+$profiles[151784]);
    $db->prepare('UPDATE anytour_hotels SET profile_json=?,profile_sha256=? WHERE id=15847')->execute([$changed,hash('sha256',$changed)]);
    $edited=cover3_read($db)[1];
    cover3_check($edited['conflict']&&$edited['profile']['profileHashOk']&&!$history($edited)[0]['revision2Ok'],'rehashed manual edit is not history');

    // Keep all digests and alias derivation consistent, but point the seed payload at a different TV hotel.
    $foreign=AnyTourCanonicalCatalog::json(['id'=>151010]+$seeds[162300]);
    $alias=cover3_json(['derived_from_source_sha256'=>hash('sha256',$foreign)]+$aliases[162300]);
    $replace->execute([$foreign,hash('sha256',$foreign),'legacy_catalog','162300']);
    $replace->execute([$alias,hash('sha256',$alias),'anytour_local_id','162300']);
    $bad=cover3_read($db)[2];
    cover3_check($bad['conflict']&&array_column($bad['sources'],'hashOk')===[true,true],'seed identity independent of digests');

    // Restore the original import. Only a proven revision can distinguish the new pair from the regional seed.
    $seedBytes=AnyTourCanonicalCatalog::json($seeds[162300]);
    $alias=cover3_json($aliases[162300]);
    $replace->execute([$seedBytes,hash('sha256',$seedBytes),'legacy_catalog','162300']);
    $replace->execute([$alias,hash('sha256',$alias),'anytour_local_id','162300']);
    $main=$base.'main400/162300.jpg';
    $updated=cover3_json(['primaryImage'=>$main,'images'=>[$main]]+$profiles[162300]);
    $db->prepare('UPDATE anytour_hotels SET revision=2,profile_json=?,profile_sha256=? WHERE id=4286')
        ->execute([$updated,hash('sha256',$updated)]);
    cover3_check(cover3_read($db)[2]['conflict'],'no receipt for the changed cover');
    $receipt=cover3_json(['schema_version'=>1,'canonical_hotel_id'=>4286,'accepted_local_hotel_id'=>162300,
        'previous_profile_sha256'=>$third['profile']['profileSha256'],'result_profile_sha256'=>hash('sha256',$updated),
        'result_revision'=>2,'fields_updated'=>['images','primaryImage'],'cover_review'=>['replaceRegional'=>true]]);
    $edge->execute(['profile_enrichment:legacy_saved_v1','4286:2',4286,'profile_fill_missing_v1',$receipt,hash('sha256',$receipt)]);
    $after=cover3_read($db)[2];
    cover3_check(!$after['conflict']&&$after['profile']['main400']&&!$after['profile']['region6']
        &&$history($after)[0]['revision2Ok']&&array_column($after['sources'],null,'namespace')['legacy_catalog']['seedRegion6'],
        'regional seed preserved, canonical main400 and linked replacement history');
    $db->probe=false;
    $db->beginTransaction();
    cover3_read($db,true);
    $db->rollBack();
    $db->probe=true;
    $db->exec("UPDATE catalog_hotel_details SET raw_json=REPEAT('q',1048577) WHERE hotel_id=151010");
    cover3_read($db,true);
    $db->exec('UPDATE catalog_hotel_details SET raw_json=NULL WHERE hotel_id=151010');
    $db->exec('ALTER TABLE hot_tours_current ENGINE=MyISAM');
    cover3_read($db,true);
} finally {
    if(isset($db)&&$db->inTransaction())$db->rollBack();
    $db=null;
    $root->exec("DROP DATABASE `$name`");
}
echo "COVER3_ROWS=",cover3_json($rows),"\n";
echo "ANYTOUR_COVER3_CURRENT_READ_OK checks=$checks database=NATIVE_MYSQL\n";
