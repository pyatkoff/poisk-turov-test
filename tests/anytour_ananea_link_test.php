<?php
/** Disposable loopback database, synthetic identities, no supplier client. */
declare(strict_types=1);

$dsn = (string)getenv('LOCAL_TV_SCHEMA_TEST_DSN');
if (PHP_SAPI !== 'cli' || $argc !== 2 || realpath($argv[1]) !== $argv[1]
    || !preg_match('/^mysql:host=127\.0\.0\.1;port=[0-9]+;charset=utf8mb4$/D', $dsn)) {
    throw new RuntimeException('Dedicated loopback and source required');
}
define('MATCH_PROVIDER_EVIDENCE_EXPORT_LIBRARY_ONLY', true);
require_once $argv[1].'/scripts/diagnostics/hotel_match_provider_evidence_current_export_v1.php';
require_once $argv[1].'/v2/data/anytour-provider-identity-bridge-v1.php';
require_once $argv[1].'/v2/data/local-tv-catalog-v1.php';
require_once $argv[1].'/v2/data/anytour-canonical-catalog-v1.php';
require_once __DIR__.'/../app/integrations/anex-search-mapping-registry.php';
require_once __DIR__.'/../scripts/catalog/anytour_ananea_identity_read.php';
require_once __DIR__.'/../scripts/catalog/anytour_ananea_link.php';

/** Only synthetic pins are available in this disposable database. No override in the public method. */
function fixtureLink(PDO $db,string $bytes,array $pins): array
{
    return (new ReflectionMethod(AnyTourAnaneaLink::class,'applyPinned'))->invoke(null,$db,$bytes,$pins);
}

final class AnaneaLinkProbe extends PDO
{
    public string $fault='';
    public bool $confirmed=false;

    public function query(string $sql,?int $fetchMode=null,mixed ...$args): PDOStatement|false
    {
        if ($this->fault==='inside_tx' && str_starts_with($sql,'SELECT * FROM local_tv_legacy_links')
            && (int)parent::query('SELECT COUNT(*) FROM local_tv_legacy_links')->fetchColumn()===1) {
            throw new RuntimeException('fixture interrupted before commit');
        }
        return $fetchMode===null ? parent::query($sql) : parent::query($sql,$fetchMode,...$args);
    }

    public function commit(): bool
    {
        $ok=parent::commit();
        if ($ok && $this->fault==='lost_ack') throw new RuntimeException('fixture lost acknowledgement');
        if ($ok) $this->confirmed=true;
        return $ok;
    }

    public function beginTransaction(): bool
    {
        if ($this->confirmed && $this->fault==='cannot_read') throw new RuntimeException('fixture lost readback');
        return parent::beginTransaction();
    }
}

function linkCheck(bool $ok, string $reason): void
{
    if (!$ok) throw new RuntimeException($reason);
}

/** Compare every column of every fixture row, including private fields and the unrelated control. */
function linkRows(PDO $db): array
{
    $snapshot = [];
    foreach (['catalog_hotels'=>'id', 'anytour_hotels'=>'id', 'anytour_hotel_sources'=>'id',
        'local_tv_hotels'=>'id', 'local_tv_legacy_links'=>'old_local_id',
        'andromeda_hotel_identities'=>'supplier_namespace,external_hotel_id',
        'anex_hotel_search_mappings'=>'anex_hotel_id', 'anex_hotel_decisions'=>'anex_hotel_id',
        'anex_review_pair_exclusions'=>'anex_hotel_id,catalog_hotel_id'] as $table=>$order) {
        $snapshot[$table] = $db->query("SELECT * FROM $table ORDER BY $order")->fetchAll(PDO::FETCH_ASSOC);
    }
    return $snapshot;
}

$options = [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES=>false];
$password = (string)getenv('LOCAL_TV_SCHEMA_TEST_PASSWORD');
$root = new PDO($dsn, 'root', $password, $options);
$schema = 'local_tv_content_ci_'.bin2hex(random_bytes(6));
$root->exec("CREATE DATABASE `$schema` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin");
try {
    $db = new PDO(str_replace(';charset=', ";dbname=$schema;charset=", $dsn), 'root', $password, $options);
    linkCheck($db->query('SELECT DATABASE()')->fetchColumn() === $schema, 'Fixture schema');
    foreach ([
        'catalog_hotels(id INT PRIMARY KEY,is_active INT,name VARCHAR(100),country_id INT,region_id INT)',
        'anytour_hotels(id INT PRIMARY KEY,is_active INT,revision INT,profile_json LONGTEXT,profile_sha256 CHAR(64))',
        'anytour_hotel_sources(id INT AUTO_INCREMENT PRIMARY KEY,namespace VARCHAR(64),external_key VARBINARY(128),
            anytour_hotel_id INT,acquired_via VARCHAR(64),source_json LONGTEXT,source_sha256 CHAR(64),
            first_seen_at DATETIME NOT NULL,last_seen_at DATETIME NOT NULL,UNIQUE KEY (namespace,external_key))',
        'andromeda_hotel_identities(supplier_namespace VARCHAR(64),external_hotel_id VARCHAR(120),
            local_hotel_id INT,decision_status VARCHAR(24),evidence_json LONGTEXT,evidence_sha256 CHAR(64),
            PRIMARY KEY(supplier_namespace,external_hotel_id))',
        'anex_hotel_search_mappings(anex_hotel_id INT PRIMARY KEY,catalog_hotel_id INT,enabled INT,
            match_class VARCHAR(64),approval_policy VARCHAR(100),scope VARCHAR(32))',
        'anex_hotel_decisions(anex_hotel_id INT PRIMARY KEY,catalog_hotel_id INT,decision_status VARCHAR(24))',
        'anex_review_pair_exclusions(anex_hotel_id INT,catalog_hotel_id INT,PRIMARY KEY(anex_hotel_id,catalog_hotel_id))',
    ] as $definition) $db->exec("CREATE TABLE $definition ENGINE=InnoDB");
    $migration = file_get_contents($argv[1].'/v2/data/migrations/20261010-local-tv-catalog.sql');
    linkCheck(is_string($migration), 'LOCAL schema missing');
    foreach (explode(';', preg_replace('/^\s*--.*$/m', '', $migration)) as $sql) {
        if (trim($sql) !== '') $db->exec($sql);
    }

    $name = 'ANANEA HURGHADA RESORT';
    $geo = ['latitude'=>27.2567326, 'longitude'=>33.8318095];
    $retainedBytes = json_encode(['id'=>151010,'name'=>$name,'country'=>['id'=>1],
        'region'=>['id'=>5],'common'=>$geo], JSON_THROW_ON_ERROR);
    $import = ['id'=>151010,'name'=>$name,'coordinates'=>$geo,'primaryImage'=>null,'images'=>[]];
    $profile = AnyTourCanonicalCatalog::json(AnyTourCanonicalCatalog::initialProfile($import));
    $db->prepare("INSERT INTO catalog_hotels VALUES (151010,1,?,1,5),(303030,1,'control',1,5)")->execute([$name]);
    $db->prepare("INSERT INTO anytour_hotels VALUES (7300,1,1,?,?),(7301,1,1,'{}',SHA2('{}',256))")
        ->execute([$profile, hash('sha256',$profile)]);
    $db->exec("INSERT INTO local_tv_hotels
        (id,first_seen_at,last_seen_at,pending_since,discovery_json,content_json,manual_json,source_absent_json)
        VALUES (151010,UTC_TIMESTAMP(),UTC_TIMESTAMP(),UTC_TIMESTAMP(),'{}','{}','{}','[]'),
               (303030,UTC_TIMESTAMP(),UTC_TIMESTAMP(),UTC_TIMESTAMP(),'{}','{}','{}','[]')");
    $insert = $db->prepare('INSERT INTO anytour_hotel_sources
        (namespace,external_key,anytour_hotel_id,acquired_via,source_json,source_sha256,first_seen_at,last_seen_at)
        VALUES(?,?,?,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())');
    $seed = AnyTourCanonicalCatalog::json($import);
    $insert->execute(['legacy_catalog','151010',7300,'saved_catalog',$seed,hash('sha256',$seed)]);
    $alias = json_encode(['schema_version'=>1,'accepted_local_hotel_id'=>151010,'canonical_hotel_id'=>7300,
        'derived_from_namespace'=>'legacy_catalog','derived_from_source_sha256'=>hash('sha256',$seed)], JSON_THROW_ON_ERROR);
    $insert->execute(['anytour_local_id','151010',7300,'canonical_local_alias_v1',$alias,hash('sha256',$alias)]);
    $db->exec("INSERT INTO andromeda_hotel_identities VALUES
        ('operator_8','92002',151010,'accepted','{}',SHA2('{}',256))");
    $db->exec("INSERT INTO anex_hotel_search_mappings VALUES
        (91001,151010,1,'exact','owner_exact_and_strong_20260908','preview')");
    $baseline = AnyTourAnaneaIdentityRead::read($db);
    linkCheck($baseline['legacy'] === 7300 && $baseline['alias'] === 7300 &&
        $baseline['toTv'] === [] && $baseline['toOld'] === [], 'Initial bridge absent');
    linkCheck(array_column($baseline['identities'],'status') === ['accepted','none']
        && $baseline['identities'][0]['allows'] && $baseline['anex'][0]['resolved'] === 151010
        && $baseline['anex'][0]['reverse'], 'Both typed provider keys resolve');
    $pins = ['registry'=>AnyTourAnaneaIdentityRead::fingerprint($baseline),
        'native'=>hash('sha256',$retainedBytes), 'proposal'=>hash('sha256','fixture')];
    $initial = linkRows($db);
    $reject = static function (string $label, string $status='rejected_before_write', ?string $raw=null)
        use ($db,$pins,$retainedBytes): void {
        $before = linkRows($db);
        $out = fixtureLink($db,$raw ?? $retainedBytes,$pins);
        linkCheck($out['status'] === $status && $out['linkWrites'] === 0 && $out['supplierCalls'] === 0
            && $out['importAllowed'] === false && !$db->inTransaction(), $label.' outcome');
        linkCheck(linkRows($db) === $before, $label.' changed rows');
    };
    linkCheck(AnyTourAnaneaLink::run($db,$retainedBytes)['status']==='rejected_before_write','Public pins immutable');
    $badGeo=json_decode($retainedBytes,true,32,JSON_THROW_ON_ERROR);
    $badGeo['common']['longitude']+=0.1;
    $wrong=json_encode($badGeo,JSON_THROW_ON_ERROR);
    $wrongPins=array_replace($pins,['native'=>hash('sha256',$wrong)]);
    linkCheck(fixtureLink($db,$wrong,$wrongPins)['status']==='rejected_before_write' && linkRows($db)===$initial,'Geography mismatch');
    $db->beginTransaction();
    linkCheck(fixtureLink($db,$retainedBytes,$pins)['status']==='rejected_before_write'
        && $db->inTransaction(),'Caller transaction preserved');
    $db->rollBack();
    $reject('Different bytes','rejected_before_write',$retainedBytes."\n");
    $db->exec("UPDATE anytour_hotels SET revision=2 WHERE id=7300");
    $reject('Revision drift');
    $db->exec("UPDATE anytour_hotels SET revision=1 WHERE id=7300");
    // All hashes can be internally consistent while a manual rev1 field differs from the original seed.
    $edit=AnyTourCanonicalCatalog::json(AnyTourCanonicalCatalog::initialProfile($import)+['address'=>'manual']);
    $change=$db->prepare('UPDATE anytour_hotels SET profile_json=?,profile_sha256=? WHERE id=7300');
    $change->execute([$edit,hash('sha256',$edit)]);
    $forged=array_replace($pins,['registry'=>AnyTourAnaneaIdentityRead::fingerprint(AnyTourAnaneaIdentityRead::read($db))]);
    $copy=linkRows($db);
    linkCheck(fixtureLink($db,$retainedBytes,$forged)['status']==='rejected_before_write'
        && $copy===linkRows($db),'Original import mismatch');
    $change->execute([$profile,hash('sha256',$profile)]);
    $db->exec("UPDATE local_tv_hotels SET manual_json='{\"description\":\"editor\"}' WHERE id=151010");
    $reject('Manual edit');
    $db->exec("UPDATE local_tv_hotels SET manual_json='{}' WHERE id=151010");
    $db->exec("INSERT INTO anex_hotel_decisions VALUES (91001,303030,'accepted')");
    $reject('Manual provider target');
    $db->exec("DELETE FROM anex_hotel_decisions WHERE anex_hotel_id=91001");
    $db->exec('INSERT INTO anex_review_pair_exclusions VALUES (91001,151010)');
    $reject('Excluded pair');
    $db->exec('DELETE FROM anex_review_pair_exclusions WHERE anex_hotel_id=91001');
    $occupied = $db->prepare("INSERT INTO local_tv_legacy_links
        VALUES (?,?,'{}',SHA2('{}',256),'{}',UTC_TIMESTAMP())");
    foreach ([[7300,303030],[7301,151010]] as $pair) {
        $occupied->execute($pair);
        $reject('Occupied '.$pair[0].'/'.$pair[1]);
        $db->prepare('DELETE FROM local_tv_legacy_links WHERE old_local_id=? AND tv_id=?')->execute($pair);
    }
    $db->exec("CREATE TRIGGER stop_ananea AFTER INSERT ON local_tv_legacy_links FOR EACH ROW
        UPDATE anytour_hotels SET revision=revision+1 WHERE id=7301");
    try { $reject('Trigger with side effect'); }
    finally { $db->exec('DROP TRIGGER stop_ananea'); }
    linkCheck(linkRows($db) === $initial, 'Fixture restored');

    $probe=new AnaneaLinkProbe(str_replace(';charset=', ";dbname=$schema;charset=", $dsn),'root',$password,$options);
    $probe->fault='inside_tx';
    $failure=fixtureLink($probe,$retainedBytes,$pins);
    linkCheck($failure['status']==='rolled_back' && $failure['linkWrites']===0 && !$probe->inTransaction()
        && linkRows($db)===$initial, 'Verify rollback on interruption before commit');
    $probe=null;

    foreach (['lost_ack'=>'commit_unknown','cannot_read'=>'post_commit_readback_unknown'] as $fault=>$status) {
        $probe=new AnaneaLinkProbe(str_replace(';charset=', ";dbname=$schema;charset=", $dsn),'root',$password,$options);
        $probe->fault=$fault;
        $failure=fixtureLink($probe,$retainedBytes,$pins);
        linkCheck($failure['status']===$status && $failure['linkWrites']===($fault==='lost_ack'?null:1)
            && !isset($failure['receiptSha256']) && !$failure['importAllowed'], 'Unknown must remain unknown');
        $probe=null;
        // Independent SQL observation. Test-only cleanup, never part of the production operation.
        linkCheck(count(linkRows($db)['local_tv_legacy_links'])===1,'Simulated loss happened after commit');
        $db->exec('DELETE FROM local_tv_legacy_links WHERE old_local_id=7300 AND tv_id=151010');
        linkCheck(linkRows($db)===$initial,'Disposable sample restored for the next independent scenario');
    }
    $out = fixtureLink($db,$retainedBytes,$pins);
    linkCheck($out['status'] === 'committed_verified' && $out['linkWrites'] === 1
        && $out['importAllowed'] === false && !$db->inTransaction(), 'Single committed link');
    $after = linkRows($db);
    $links = $after['local_tv_legacy_links'];
    linkCheck(count($links) === 1 && (int)$links[0]['old_local_id'] === 7300 && (int)$links[0]['tv_id'] === 151010
        && hash('sha256',$links[0]['snapshot_json']) === $links[0]['snapshot_sha256'], 'Bridge integrity');
    $receipt = array_diff_key($out,array_flip(['status','linkWrites','supplierCalls','importAllowed','receiptSha256']));
    linkCheck($out['supplierCalls'] === 0 && $out['evidence'] === $pins
        && $out['receiptSha256'] === AnyTourAnaneaIdentityRead::fingerprint($receipt)
        && $out['policy'] === AnyTourAnaneaLink::POLICY && $out['historySha256'] === $links[0]['snapshot_sha256']
        && $out['forward'] && $out['reverse'] && $out['resolver'] && $out['profilesUnchanged'], 'Receipt integrity');
    $after['local_tv_legacy_links'] = [];
    linkCheck($after === $initial, 'Unexpected profile, source or provider write');
    $verified = AnyTourAnaneaIdentityRead::read($db);
    linkCheck($verified === array_replace($baseline,['toTv'=>[151010],'toOld'=>[7300]]), 'Registry readback');
    $reader = new LocalTvCatalogV1($db);
    $direct = $reader->read([151010]);
    $linked = $reader->read([7300],true);
    linkCheck($direct['items'] === $linked['items'] && count($linked['items']) === 1
        && $linked['items'][0]['id'] === 151010 && $linked['items'][0]['contentState'] === 'pending'
        && $linked['items'][0]['images'] === [] && $linked['items'][0]['primaryImage'] === null, 'Resolver readback');
    $reject('Second insert forbidden');
} finally {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    $db = null;
    $root->exec("DROP DATABASE `$schema`");
}
echo "ANANEA_LINK_OK one_link=1 profiles_unchanged=1 provider_writes=0 replay_rejected=1 unknown=2\n";
