<?php
/** Disposable native MySQL fixture only. No site config, network provider or existing schema. */
declare(strict_types=1);
require_once __DIR__.'/../scripts/catalog/anytour_tv19_match_evidence.php';

$server=(string)getenv('LOCAL_TV_SCHEMA_TEST_DSN');
if(PHP_SAPI!=='cli'||!preg_match('/^mysql:host=127\.0\.0\.1;port=[0-9]+;charset=utf8mb4$/D',$server))
    throw new RuntimeException('Dedicated loopback required');
$password=(string)getenv('LOCAL_TV_SCHEMA_TEST_PASSWORD');
$options=[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false];

final class Tv19MatchProbe extends PDO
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
function tv19_match_check(bool $ok,string $why):void
{
    global $checks;
    if(!$ok)throw new RuntimeException('TV19 MATCH fixture: '.$why);
    ++$checks;
}
function tv19_match_snapshot(PDO $db):string
{
    $rows=[];
    foreach($db->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN)as $table){
        $data=$db->query("SELECT * FROM `$table`")->fetchAll();
        $rows[$table]=array_map('serialize',$data);
        sort($rows[$table],SORT_STRING);
    }
    return hash('sha256',serialize($rows));
}
function tv19_match_reject(PDO $db,string $reason):void
{
    $transaction=$db->inTransaction();
    try { AnyTourTv19MatchEvidence::read($db); }
    catch(RuntimeException $e) {
        tv19_match_check($e->getMessage()==='TV19_MATCH_GUARD'&&$db->inTransaction()===$transaction,$reason);
        return;
    }
    throw new RuntimeException('Expected refusal: '.$reason);
}

$root=new PDO($server,'root',$password,$options);
$name='anytour_tv20_native_fixture';
// CREATE must succeed before finally may drop this schema. Never reuse an existing fixture.
$root->exec("CREATE DATABASE `$name` CHARACTER SET utf8mb4");
try {
    $db=new Tv19MatchProbe(str_replace(';charset=',";dbname=$name;charset=",$server),'root',$password,$options);
    tv19_match_check($db->query('SELECT DATABASE()')->fetchColumn()===$name,'dedicated schema');

    $db->exec('CREATE TABLE anytour_hotels(id BIGINT PRIMARY KEY,profile_json LONGTEXT,profile_sha256 CHAR(64),
        revision BIGINT,is_active TINYINT,created_at DATETIME,updated_at DATETIME) ENGINE=InnoDB');
    $db->exec('CREATE TABLE anytour_hotel_sources(namespace VARCHAR(64),external_key VARBINARY(128),anytour_hotel_id BIGINT,
        acquired_via VARCHAR(64),source_json LONGTEXT,source_sha256 CHAR(64),first_seen_at DATETIME,last_seen_at DATETIME,
        UNIQUE KEY lookup_source(namespace,external_key)) ENGINE=InnoDB');
    $db->exec('CREATE TABLE local_tv_hotels(id INT PRIMARY KEY,state VARCHAR(24),manual_json LONGTEXT,revision BIGINT,
        first_seen_at DATETIME,last_seen_at DATETIME,source_fetched_at DATETIME) ENGINE=InnoDB');
    $db->exec('CREATE TABLE local_tv_legacy_links(old_local_id BIGINT PRIMARY KEY,tv_id INT,snapshot_json LONGTEXT,
        snapshot_sha256 CHAR(64),migration_issues_json LONGTEXT,migrated_at DATETIME) ENGINE=InnoDB');
    $db->exec('CREATE TABLE catalog_hotels(id INT PRIMARY KEY,name VARCHAR(255),is_active TINYINT,
        first_seen_at DATETIME,last_seen_at DATETIME) ENGINE=InnoDB');
    $db->exec('CREATE TABLE catalog_hotel_details(hotel_id INT PRIMARY KEY,fetched_at DATETIME) ENGINE=InnoDB');
    $db->exec('CREATE TABLE andromeda_hotel_identities(supplier_namespace VARCHAR(40),external_hotel_id VARCHAR(32),
        local_hotel_id INT,decision_status VARCHAR(16),PRIMARY KEY(supplier_namespace,external_hotel_id)) ENGINE=InnoDB');
    $db->exec('CREATE TABLE anex_hotel_search_mappings(anex_hotel_id INT PRIMARY KEY,catalog_hotel_id INT,enabled INT) ENGINE=InnoDB');
    $db->exec('CREATE TABLE anex_hotel_decisions(anex_hotel_id INT PRIMARY KEY,catalog_hotel_id INT,decision_status VARCHAR(32)) ENGINE=InnoDB');
    $db->exec('CREATE TABLE anex_review_pair_exclusions(anex_hotel_id INT,catalog_hotel_id INT,
        PRIMARY KEY(anex_hotel_id,catalog_hotel_id)) ENGINE=InnoDB');

    $db->exec("INSERT INTO catalog_hotels VALUES (167580,'PRIVATE_FIXTURE',1,'2026-09-10','2026-12-28'),
        (78106,'PRIVATE_FIXTURE',1,'2026-08-15','2026-10-25'),(4307,'PRIVATE_FIXTURE',1,NOW(),NOW())");
    $db->exec("INSERT INTO local_tv_hotels VALUES (167580,'pending','{}',1,'2026-09-10','2026-12-28',NULL),
        (78106,'ready','{}',2,'2026-08-15','2026-10-25','2026-10-26')");
    $db->exec("INSERT INTO catalog_hotel_details VALUES (78106,'2026-10-26')");
    $profile=$db->prepare("INSERT INTO anytour_hotels(id,profile_json,profile_sha256,revision,is_active,created_at,updated_at)
        VALUES(?,?,?,3,?,NOW(),NOW())");
    $edge=$db->prepare("INSERT INTO anytour_hotel_sources(namespace,external_key,anytour_hotel_id,acquired_via,
        source_json,source_sha256,first_seen_at,last_seen_at) VALUES(?,?,?,?,?,?,NOW(),NOW())");
    $reverse=$db->prepare("INSERT INTO local_tv_legacy_links VALUES(?,?,?,?,'{}',NOW())");
    foreach([78106=>8004,4307=>167580] as $tv=>$own){
        $payload=json_encode(['id'=>$tv,'name'=>'PRIVATE_FIXTURE'],JSON_THROW_ON_ERROR);
        $digest=hash('sha256',$payload);
        $profile->execute([$own,$payload,$digest,1]);
        $edge->execute(['legacy_catalog',(string)$tv,$own,'saved_catalog',$payload,$digest]);
        $alias=json_encode(['schema_version'=>1,'accepted_local_hotel_id'=>$tv,'canonical_hotel_id'=>$own,
                'derived_from_namespace'=>'legacy_catalog','derived_from_source_sha256'=>$digest],JSON_THROW_ON_ERROR);
        $edge->execute(['anytour_local_id',(string)$tv,$own,'canonical_local_alias_v1',$alias,hash('sha256',$alias)]);
        $snapshot=json_encode(['profile'=>['id'=>$own],'sources'=>[]],JSON_THROW_ON_ERROR);
        $reverse->execute([$own,$tv,$snapshot,hash('sha256',$snapshot)]);
    }
    $db->exec("INSERT INTO andromeda_hotel_identities VALUES ('PRIVATE_FIXTURE','PRIVATE_FIXTURE',78106,'accepted')");
    $db->exec("INSERT INTO anex_hotel_decisions VALUES (91001,78106,'accepted')");
    $db->exec('INSERT INTO anex_hotel_search_mappings VALUES (91001,167580,1)');
    $db->exec('INSERT INTO anex_review_pair_exclusions VALUES (91002,167580)');
    $before=tv19_match_snapshot($db);
    $rows=AnyTourTv19MatchEvidence::read($db);
    tv19_match_check(!$db->inTransaction()&&$db->denied===1,'native read-only transaction closed');
    tv19_match_check(array_column($rows,'tvId')===[167580,78106],'two keys only');
    [$new,$old]=$rows;
    tv19_match_check(!str_contains(json_encode($rows,JSON_THROW_ON_ERROR),'PRIVATE_FIXTURE'),'redaction');
    tv19_match_check($new['catalog'][2]==='2026-09-10 00:00:00' && $old['local'][5]==='2026-10-26 00:00:00'
        && $old['fetchedAt']===$old['local'][5] && $new['fetchedAt']===null,'dated evidence');
    tv19_match_check($new['legacyOwnId']===null && $new['targets']===[],'numeric coincidence is not an edge');
    tv19_match_check($new['conflict'] && $new['mappings'][0]===[hash('sha256','91001'),true,true]
        && $new['exclusions']===[hash('sha256','91002')],'manual target collision and exclusion');
    tv19_match_check($old['legacyOwnId']===8004 && $old['aliasOwnId']===8004 && $old['reverseOwnIds']===[8004]
        && !$old['conflict'] && $old['identities'][0][2]===1 && $old['decisions'][0][1]===1,'occupied and sound');
    tv19_match_check($old['targets'][0][7][0][5]===true && $old['targets'][0][4]===78106,'alias and reverse');
    tv19_match_check(AnyTourTv19MatchEvidence::read($db)===$rows && tv19_match_snapshot($db)===$before,'stable snapshot');
    $db->exec("UPDATE anytour_hotel_sources SET acquired_via='wrong' WHERE namespace='anytour_local_id' AND external_key='78106'");
    $db->exec('UPDATE anytour_hotels SET is_active=0 WHERE id=8004');
    $db->exec('UPDATE local_tv_legacy_links SET tv_id=167580 WHERE old_local_id=8004');
    [$new,$old]=AnyTourTv19MatchEvidence::read($db);
    tv19_match_check($new['conflict'] && $old['conflict'] && !$old['targets'][0][1] && !$old['targets'][0][7][0][5]
        && $old['targets'][0][4]===167580 && $new['reverseOwnIds']===[8004],'inactive, wrong alias and reverse collision');
    $db->probe=false;
    $db->beginTransaction();
    tv19_match_reject($db,'caller transaction remains open');
    $db->rollBack();
    $db->probe=true;
    for($i=0;$i<32;$i++)$db->exec("INSERT INTO anex_review_pair_exclusions VALUES ($i,167580)");
    tv19_match_reject($db,'row bound');
    $db->exec('DELETE FROM anex_review_pair_exclusions');
    $db->exec('ALTER TABLE catalog_hotels ENGINE=MyISAM');
    tv19_match_reject($db,'non-transactional source');
} finally {
    if(isset($db)&&$db->inTransaction())$db->rollBack();
    $db=null;
    $root->exec("DROP DATABASE `$name`");
}
echo "ANYTOUR_TV19_MATCH_EVIDENCE_OK checks=$checks database=NATIVE_MYSQL\n";
