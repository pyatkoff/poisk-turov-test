<?php
/** Disposable native MySQL fixture only. No site config, network provider or existing schema. */
declare(strict_types=1);
require_once __DIR__.'/../scripts/catalog/anytour_tv20_current_read.php';

$server=(string)getenv('LOCAL_PROFILE_TEST_DSN');
$source=(string)getenv('LOCAL_PROFILE_SOURCE_ROOT');
if(PHP_SAPI!=='cli'||!preg_match('/^mysql:host=127\.0\.0\.1;port=[0-9]+;charset=utf8mb4$/D',$server)
    ||$source===''||realpath($source)!==$source)throw new RuntimeException('Dedicated loopback and source required');
require_once $source.'/v2/data/anytour-provider-identity-bridge-v1.php';
$password=(string)getenv('LOCAL_STAY_TEST_PASSWORD');
$options=[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false];

final class Tv20Probe extends PDO
{
    public int $denied=0;
    private function proveReadOnly():void
    {
        try {
            parent::exec('UPDATE catalog_hotels SET is_active=is_active WHERE id=167580');
        } catch(PDOException $e) {
            if((int)($e->errorInfo[1]??0)!==1792)throw $e;
            ++$this->denied;
            return;
        }
        throw new RuntimeException('Server accepted a write inside reader');
    }
    public bool $probe=true;
    public function beginTransaction():bool
    {
        $started=parent::beginTransaction();
        if($this->probe)$this->proveReadOnly();
        return $started;
    }
    public function exec(string $statement):int|false
    {
        $result=parent::exec($statement);
        if($this->probe&&preg_match('/^START TRANSACTION/i',$statement))$this->proveReadOnly();
        return $result;
    }
}

$checks=0;
function tv20_check(bool $ok,string $why):void
{
    global $checks;
    if(!$ok)throw new RuntimeException('TV20 fixture: '.$why);
    ++$checks;
}
function tv20_snapshot(PDO $db):string
{
    $rows=[];
    foreach($db->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN)as $table){
        $data=$db->query("SELECT * FROM `$table`")->fetchAll();
        $rows[$table]=array_map('serialize',$data);
        sort($rows[$table],SORT_STRING);
    }
    return hash('sha256',serialize($rows));
}
function tv20_reject(PDO $db,string $reason):void
{
    $transaction=$db->inTransaction();
    try { AnyTourTV20CurrentRead::read($db); }
    catch(RuntimeException $e) {
        tv20_check($e->getMessage()==='TV20_GUARD'&&$db->inTransaction()===$transaction,$reason);
        return;
    }
    throw new RuntimeException('Expected refusal: '.$reason);
}

$root=new PDO($server,'root',$password,$options);
$name='anytour_tv20_native_fixture';
// CREATE must succeed before finally may drop this schema. Never reuse an existing fixture.
$root->exec("CREATE DATABASE `$name` CHARACTER SET utf8mb4");
try {
    $db=new Tv20Probe(str_replace(';charset=',";dbname=$name;charset=",$server),'root',$password,$options);
    tv20_check($db->query('SELECT DATABASE()')->fetchColumn()===$name,'dedicated schema');
    foreach(['20260916-anytour-canonical-catalog','20261010-local-tv-catalog']as $migration){
        $sql=file_get_contents($source.'/v2/data/migrations/'.$migration.'.sql');
        if($sql===false)throw new RuntimeException('Missing pinned migration');
        foreach(explode(';',preg_replace('/^\s*--.*$/m','',$sql))as $part)if(trim($part)!=='')$db->exec($part);
    }
    $db->exec('CREATE TABLE catalog_hotels(id INT UNSIGNED PRIMARY KEY,country_id INT UNSIGNED,region_id INT UNSIGNED,
        name VARCHAR(255),is_active TINYINT,primary_image_url VARCHAR(1024)) ENGINE=InnoDB');
    $db->exec('CREATE TABLE catalog_hotel_details(hotel_id INT UNSIGNED PRIMARY KEY,status VARCHAR(24),source_hash CHAR(64),
        description MEDIUMTEXT,images_json MEDIUMTEXT,raw_json LONGTEXT,fetched_at DATETIME) ENGINE=InnoDB');
    $db->exec('CREATE TABLE andromeda_hotel_identities(supplier_namespace VARCHAR(40),external_hotel_id VARCHAR(32),
        local_hotel_id INT,decision_status VARCHAR(16),PRIMARY KEY(supplier_namespace,external_hotel_id)) ENGINE=InnoDB');
    $db->exec('CREATE TABLE anex_hotel_search_mappings(anex_hotel_id INT PRIMARY KEY,catalog_hotel_id INT,enabled INT) ENGINE=InnoDB');
    $db->exec('CREATE TABLE anex_hotel_decisions(anex_hotel_id INT PRIMARY KEY,catalog_hotel_id INT,decision_status VARCHAR(32)) ENGINE=InnoDB');
    $db->exec('CREATE TABLE anex_review_pair_exclusions(anex_hotel_id INT,catalog_hotel_id INT,
        PRIMARY KEY(anex_hotel_id,catalog_hotel_id)) ENGINE=InnoDB');

    $ids=[4307,28257,33516,58634,126759,141602,167580,4212056,4235327,4267844,4274384,4363076,
        4363097,4363124,4363394,4364867,4364870,4364891,4393382,4394045,1546,68955];
    $local=$db->prepare("INSERT INTO local_tv_hotels(id,first_seen_at,last_seen_at,pending_since,state,discovery_json,
        content_json,manual_json,source_absent_json) VALUES(?,NOW(),NOW(),NOW(),?,'{}','{}',?,'[]')");
    foreach([...$ids,78106]as $tv)$local->execute([$tv,$tv===58634?'excluded':'pending',$tv===141602?'{"name":"PRIVATE_FIXTURE"}':'{}']);
    $db->exec("INSERT INTO catalog_hotels VALUES
        (167580,1,11,'PRIVATE_FIXTURE',1,'https://static.tourvisor.ru/hotel_pics/reg-400/11.jpg'),
        (4307,2,7,'PRIVATE_FIXTURE',1,NULL),(33516,2,7,'PRIVATE_FIXTURE',0,NULL),
        (1546,1,1,'Control A',1,NULL),(68955,3,3,'Control B',1,NULL),(78106,1,11,'PRIVATE_FIXTURE',1,NULL)");
    $raw=json_encode(['id'=>4307,'name'=>'PRIVATE_FIXTURE','common'=>['description'=>'PRIVATE_FIXTURE'],
        'images'=>['https://example.test/PRIVATE_FIXTURE.jpg']],JSON_THROW_ON_ERROR);
    $db->prepare("INSERT INTO catalog_hotel_details VALUES(?,'success',?,'PRIVATE_FIXTURE',?,?,NOW())")
        ->execute([4307,hash('sha256',$raw),'["https://example.test/PRIVATE_FIXTURE.jpg"]',$raw]);
    $db->prepare("UPDATE local_tv_hotels SET state='ready',source_json=?,source_sha256=? WHERE id=4307")
        ->execute([$raw,hash('sha256',$raw)]);
    $db->prepare("INSERT INTO catalog_hotel_details VALUES(28257,'success',?,NULL,'[]',?,NOW())")
        ->execute([str_repeat('0',64),$raw]);

    $profile=$db->prepare("INSERT INTO anytour_hotels(id,profile_json,profile_sha256,revision,is_active,created_at,updated_at)
        VALUES(?,?,?,3,?,NOW(),NOW())");
    $edge=$db->prepare("INSERT INTO anytour_hotel_sources(namespace,external_key,anytour_hotel_id,acquired_via,
        source_json,source_sha256,first_seen_at,last_seen_at) VALUES(?,?,?,?,?,?,NOW(),NOW())");
    $reverse=$db->prepare("INSERT INTO local_tv_legacy_links VALUES(?,?,?,?,'{}',NOW())");
    foreach([1546=>736,68955=>4307,126759=>8001,141602=>8002,33516=>8003,78106=>8004]as $tv=>$own){
        $payload=json_encode(['id'=>$tv,'name'=>'PRIVATE_FIXTURE'],JSON_THROW_ON_ERROR);
        $digest=hash('sha256',$payload);
        $profile->execute([$own,$payload,$digest,(int)($tv!==126759)]);
        if($tv!==33516){
            $edge->execute(['legacy_catalog',(string)$tv,$own,'saved_catalog',$payload,$digest]);
            $alias=json_encode(['schema_version'=>1,'accepted_local_hotel_id'=>$tv,'canonical_hotel_id'=>$own,
                'derived_from_namespace'=>'legacy_catalog','derived_from_source_sha256'=>$digest],JSON_THROW_ON_ERROR);
            $edge->execute(['anytour_local_id',(string)$tv,$own,'canonical_local_alias_v1',$alias,hash('sha256',$alias)]);
        }
        $snapshot=json_encode(['profile'=>['id'=>$own],'sources'=>[]],JSON_THROW_ON_ERROR);
        $reverse->execute([$own,$tv,$snapshot,hash('sha256',$snapshot)]);
    }
    $db->exec("UPDATE anytour_hotel_sources SET anytour_hotel_id=8004 WHERE namespace='anytour_local_id' AND external_key='141602'");
    $edge->execute(['legacy_catalog','4307X',8004,'saved_catalog',$payload,$digest]);
    $db->exec("INSERT INTO andromeda_hotel_identities VALUES ('andromeda_catalog','PRIVATE_FIXTURE',4307,'accepted'),
        ('andromeda_catalog','4307',78106,'accepted')");
    $db->exec("INSERT INTO anex_hotel_search_mappings VALUES(91001,167580,1),(91002,4307,0),(91003,4212056,1)");
    $db->exec("INSERT INTO anex_hotel_decisions VALUES(91001,78106,'accepted'),(91002,4307,'accepted'),(91003,NULL,'rejected')");
    $db->exec("INSERT INTO anex_review_pair_exclusions VALUES(91002,4307)");

    $allows=static fn(int $tv,int $own):bool=>AnyTourProviderIdentityBridgeV1::allowsOffer(
        $db,'tourvisor',hash('sha256','fixture-'.$tv),$tv,$own);
    $before=tv20_snapshot($db);
    $rows=AnyTourTV20CurrentRead::read($db);
    tv20_check(!$db->inTransaction()&&$db->denied===1,'native read-only transaction closed');
    tv20_check(array_is_list($rows)&&count($rows)===22,'bounded result');
    $by=array_column($rows,null,'tvId');
    $observed=array_keys($by);
    sort($observed,SORT_NUMERIC);sort($ids,SORT_NUMERIC);
    tv20_check($observed===$ids,'exact 20 requested keys plus two controls');
    tv20_check(!str_contains(json_encode($rows,JSON_THROW_ON_ERROR),'PRIVATE_FIXTURE'),'private payload redaction');
    foreach([1546=>736,68955=>4307]as $tv=>$own){
        $c=$by[$tv];
        tv20_check($c['controlOk']===true&&!$c['conflict']&&$c['legacyOwnId']===$own
            &&$c['aliasOwnId']===$own&&$c['reverseOwnIds']===[$own],'control '.$tv);
        $t=$c['targets'][0];
        tv20_check($t['active']&&$t['revision']===3&&$t['profileHashOk']&&$t['snapshotHashOk']
            &&$t['reverseTvId']===$tv&&$t['ownId']===$own,'both directions '.$tv);
    }
    tv20_check($allows(1546,736)&&$allows(68955,4307)&&!$allows(4307,4307)
        &&!$allows(126759,8001)&&!$allows(141602,8004),'pinned DB-first owner rejects coincidence, inactive and split alias');
    $ja=$by[4307];
    tv20_check($ja['legacyOwnId']===null&&$ja['aliasOwnId']===null&&$ja['targets']===[]
        &&$ja['reverseOwnIds']===[]&&$ja['controlOk']===null,'TV 4307 must not borrow own 4307');
    tv20_check($ja['catalog']['active']&&$ja['catalog']['countryId']===2&&$ja['details']['rawId']===4307
        &&$ja['details']['rawHashOk']&&$ja['details']['description']&&$ja['details']['gallery'],'retained details');
    tv20_check($ja['local']['rawId']===4307&&$ja['local']['rawHashOk']&&$ja['local']['state']==='ready','exact LOCAL source');
    tv20_check(count($ja['match']['identities'])===1&&$ja['match']['identities'][0]['status']==='accepted'
        &&count($ja['match']['manual'])===1&&!$ja['match']['mappings'][0]['enabled']
        &&count($ja['match']['exclusions'])===1,'manual, provider and exclusion evidence');
    tv20_check($by[167580]['catalog']['regionCover']&&$by[167580]['details']===null,'region is not a hotel image');
    tv20_check($by[167580]['match']['mappings'][0]['manualOtherTarget']&&$by[167580]['conflict'],'manual target elsewhere');
    tv20_check($by[4212056]['match']['mappings'][0]['manualOtherTarget']&&$by[4212056]['conflict'],'manual block without target');
    tv20_check($by[28257]['details']['rawHashOk']===false&&$by[28257]['details']['rawId']===4307,'corrupt retained digest');
    tv20_check($by[126759]['legacyOwnId']===8001&&!$by[126759]['targets'][0]['active']&&$by[126759]['conflict'],'inactive target');
    tv20_check($by[141602]['legacyOwnId']===8002&&$by[141602]['aliasOwnId']===8004&&$by[141602]['conflict']
        &&$by[141602]['local']['manual']&&count($by[141602]['targets'])===2,'split targets and manual content');
    tv20_check($by[33516]['legacyOwnId']===null&&$by[33516]['reverseOwnIds']===[8003]&&$by[33516]['conflict']
        &&!$by[33516]['catalog']['active'],'surviving reverse only');
    tv20_check($by[58634]['local']['state']==='excluded'&&$by[58634]['catalog']===null,'excluded local row');
    tv20_check($by[4394045]['targets']===[]&&$by[4394045]['catalog']===null&&$by[4394045]['details']===null,'empty lookup');
    tv20_check(AnyTourTV20CurrentRead::read($db)===$rows&&tv20_snapshot($db)===$before,'repeat and full table snapshot');

    $db->exec("UPDATE anytour_hotel_sources SET acquired_via='wrong' WHERE namespace='anytour_local_id' AND external_key='68955'");
    $db->exec("UPDATE local_tv_legacy_links SET snapshot_sha256=REPEAT('0',64) WHERE old_local_id=736");
    $damaged=array_column(AnyTourTV20CurrentRead::read($db),null,'tvId');
    $sources=array_column($damaged[68955]['targets'][0]['sources'],null,'namespace');
    tv20_check($sources['anytour_local_id']['hashOk']&&!$sources['anytour_local_id']['aliasOk']
        &&!$damaged[68955]['controlOk']&&$damaged[68955]['conflict'],'intact hash, invalid alias provenance');
    tv20_check(!$allows(68955,4307),'pinned DB-first rejects invalid alias provenance');
    tv20_check(!$damaged[1546]['controlOk']&&!$damaged[1546]['targets'][0]['snapshotHashOk'],'broken reverse proof');
    $db->probe=false;
    $db->beginTransaction();
    tv20_reject($db,'caller transaction must remain owned by caller');
    $db->rollBack();
    $db->probe=true;
    $db->exec("UPDATE catalog_hotel_details SET raw_json=REPEAT('q',1048577) WHERE hotel_id=4307");
    tv20_reject($db,'oversized source must not be silently truncated');
    $db->exec('UPDATE catalog_hotel_details SET raw_json=NULL WHERE hotel_id=4307');
    $db->exec('ALTER TABLE catalog_hotel_details ENGINE=MyISAM');
    tv20_reject($db,'non-transactional input');
} finally {
    if(isset($db)&&$db->inTransaction())$db->rollBack();
    $db=null;
    $root->exec("DROP DATABASE `$name`");
}
echo "TV20_ROWS=",json_encode($rows,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES),"\n";
echo "ANYTOUR_TV20_CURRENT_READ_OK checks=$checks database=NATIVE_MYSQL\n";
