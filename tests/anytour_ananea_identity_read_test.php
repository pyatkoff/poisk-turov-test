<?php
/** Native MySQL, synthetic rows in a new disposable loopback schema only. */
declare(strict_types=1);

$dsn = (string)getenv('LOCAL_TV_SCHEMA_TEST_DSN');
if (PHP_SAPI !== 'cli' || $argc !== 2 || realpath($argv[1]) !== $argv[1]
    || !preg_match('/^mysql:host=127\.0\.0\.1;port=[0-9]+;charset=utf8mb4$/D', $dsn)) {
    throw new RuntimeException('Dedicated loopback and source required');
}
define('MATCH_PROVIDER_EVIDENCE_EXPORT_LIBRARY_ONLY', true);
require_once $argv[1].'/scripts/diagnostics/hotel_match_provider_evidence_current_export_v1.php';
require_once $argv[1].'/v2/data/anytour-provider-identity-bridge-v1.php';
require_once __DIR__.'/../app/integrations/anex-search-mapping-registry.php';
require_once __DIR__.'/../scripts/catalog/anytour_ananea_identity_read.php';

function ananeaCheck(bool $ok, string $reason): void
{
    if (!$ok) throw new RuntimeException($reason);
}

final class AnaneaReadProbe extends PDO
{
    public int $denied = 0;
    public int $rollbacks = 0;

    public function exec(string $statement): int|false
    {
        $result = parent::exec($statement);
        if (preg_match('/^START TRANSACTION/i', $statement)) {
            try {
                parent::exec('UPDATE catalog_hotels SET is_active=is_active WHERE id=151010');
                throw new RuntimeException('Reader accepted a write');
            } catch (PDOException $e) {
                if ((int)($e->errorInfo[1] ?? 0) !== 1792) throw $e;
                ++$this->denied;
            }
        }
        return $result;
    }

    public function rollBack(): bool
    {
        $ok = parent::rollBack();
        if ($ok) ++$this->rollbacks;
        return $ok;
    }
}

function ananeaRead(AnaneaReadProbe $db): array
{
    $start = $db->denied;
    $rollbacks = $db->rollbacks;
    $result = AnyTourAnaneaIdentityRead::read($db);
    ananeaCheck(!$db->inTransaction() && $db->denied === $start + 1
        && $db->rollbacks === $rollbacks + 1, 'Expected one read-only snapshot and rollback');
    ananeaCheck(!preg_match('~PRIVATE_FIXTURE|\b91001\b|source_json|manual_json|profile_json|evidence_json~',
        json_encode($result, JSON_THROW_ON_ERROR)), 'Raw data escaped the reader');
    return $result;
}

$options = [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES=>false];
$password = (string)getenv('LOCAL_TV_SCHEMA_TEST_PASSWORD');
$root = new PDO($dsn, 'root', $password, $options);
$schema = 'local_tv_content_ci_'.bin2hex(random_bytes(6));
// A failed CREATE must never reach the DROP in finally.
$root->exec("CREATE DATABASE `$schema` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin");
try {
    $db = new AnaneaReadProbe(str_replace(';charset=', ";dbname=$schema;charset=", $dsn), 'root', $password, $options);
    ananeaCheck($db->query('SELECT DATABASE()')->fetchColumn() === $schema, 'Fixture schema');
    foreach ([
        'catalog_hotels(id INT PRIMARY KEY,is_active INT,name VARCHAR(100),country_id INT,region_id INT)',
        'anytour_hotels(id INT PRIMARY KEY,is_active INT,revision INT,profile_json LONGTEXT,profile_sha256 CHAR(64))',
        'anytour_hotel_sources(id INT AUTO_INCREMENT PRIMARY KEY,namespace VARCHAR(64),external_key VARBINARY(128),
            anytour_hotel_id INT,acquired_via VARCHAR(64),source_json LONGTEXT,source_sha256 CHAR(64),
            UNIQUE KEY (namespace,external_key))',
        'local_tv_hotels(id INT PRIMARY KEY,state VARCHAR(24),revision INT,manual_json LONGTEXT,
            source_json LONGTEXT,discovery_json LONGTEXT,source_sha256 CHAR(64))',
        'local_tv_legacy_links(old_local_id INT PRIMARY KEY,tv_id INT,snapshot_json LONGTEXT,snapshot_sha256 CHAR(64))',
        'andromeda_hotel_identities(supplier_namespace VARCHAR(64),external_hotel_id VARCHAR(120),
            local_hotel_id INT,decision_status VARCHAR(24),evidence_json LONGTEXT,evidence_sha256 CHAR(64),
            PRIMARY KEY(supplier_namespace,external_hotel_id))',
        'anex_hotel_search_mappings(anex_hotel_id INT PRIMARY KEY,catalog_hotel_id INT,enabled INT,
            match_class VARCHAR(64),approval_policy VARCHAR(100),scope VARCHAR(32))',
        'anex_hotel_decisions(anex_hotel_id INT PRIMARY KEY,catalog_hotel_id INT,decision_status VARCHAR(24))',
        'anex_review_pair_exclusions(anex_hotel_id INT,catalog_hotel_id INT,PRIMARY KEY(anex_hotel_id,catalog_hotel_id))',
    ] as $definition) $db->exec("CREATE TABLE $definition ENGINE=InnoDB");

    $db->exec("INSERT INTO catalog_hotels VALUES (151010,1,'PRIVATE_FIXTURE',1,5),(303030,1,'other',1,5)");
    $db->exec("INSERT INTO anytour_hotels VALUES (7300,1,1,'{}',SHA2('{}',256)),(7301,1,1,'{}',SHA2('{}',256))");
    $db->exec("INSERT INTO local_tv_hotels VALUES (151010,'pending',1,'{}',NULL,'{}',NULL)");
    $insert = $db->prepare('INSERT INTO anytour_hotel_sources
        (namespace,external_key,anytour_hotel_id,acquired_via,source_json,source_sha256) VALUES(?,?,?,?,?,?)');
    $seed = '{"id":151010,"name":"PRIVATE_FIXTURE"}';
    $insert->execute(['legacy_catalog','151010',7300,'saved_catalog',$seed,hash('sha256',$seed)]);
    $alias = json_encode(['schema_version'=>1,'accepted_local_hotel_id'=>151010,'canonical_hotel_id'=>7300,
        'derived_from_namespace'=>'legacy_catalog','derived_from_source_sha256'=>hash('sha256',$seed)], JSON_THROW_ON_ERROR);
    $insert->execute(['anytour_local_id','151010',7300,'canonical_local_alias_v1',$alias,hash('sha256',$alias)]);
    $db->exec("INSERT INTO andromeda_hotel_identities VALUES
        ('operator_5','91001',151010,'accepted','{}',SHA2('{}',256)),
        ('operator_8','91001',303030,'accepted','{}',SHA2('{}',256))");
    $db->exec("INSERT INTO anex_hotel_search_mappings VALUES
        (91001,151010,1,'exact','owner_exact_and_strong_20260908','preview')");

    $baseline = ananeaRead($db);
    ananeaCheck($baseline['legacy'] === 7300 && $baseline['alias'] === 7300
        && $baseline['toTv'] === [] && $baseline['toOld'] === [], 'Alias does not constitute a TV bridge');
    $i = $baseline['identities'][0];
    ananeaCheck(count($baseline['identities']) === 1 && $i['target'] === 151010 && $i['status'] === 'accepted'
        && !$i['protected'] && $i['allows'] && $i['direct'] === null, 'Typed Andromeda identity via local alias');
    $a = $baseline['anex'][0];
    ananeaCheck(count($baseline['anex']) === 1 && $a['mapping'] === 151010 && $a['enabled']
        && $a['decision'] === 'none' && $a['manual'] === null && $a['exclusions'] === []
        && $a['resolved'] === 151010 && $a['reverse'], 'Approved ANEX mapping in both directions');

    // Test the same external key in both directions, including decisions for another target.
    $db->exec("INSERT INTO anex_hotel_decisions VALUES (91001,303030,'accepted')");
    $a = ananeaRead($db)['anex'][0];
    ananeaCheck($a['manual'] === 303030 && $a['decision'] === 'accepted'
        && $a['resolved'] === 303030 && !$a['reverse'], 'Manual override must displace the enabled mapping');
    $db->exec("UPDATE anex_hotel_decisions SET decision_status='rejected',catalog_hotel_id=NULL");
    $a = ananeaRead($db)['anex'][0];
    ananeaCheck($a['decision'] === 'rejected' && $a['manual'] === null
        && $a['resolved'] === null && !$a['reverse'], 'Rejection with no target must be preserved');
    $db->exec('DELETE FROM anex_hotel_decisions');
    $db->exec('INSERT INTO anex_review_pair_exclusions VALUES (91001,151010)');
    $a = ananeaRead($db)['anex'][0];
    ananeaCheck($a['exclusions'] === [151010] && $a['resolved'] === null && !$a['reverse'], 'Excluded pair');
    $db->exec('DELETE FROM anex_review_pair_exclusions');
    $db->exec("UPDATE anex_hotel_search_mappings SET approval_policy='unapproved'");
    $a = ananeaRead($db)['anex'][0];
    ananeaCheck($a['enabled'] && $a['resolved'] === null && !$a['reverse'], 'Unapproved policy');
    $db->exec("UPDATE anex_hotel_search_mappings SET approval_policy='owner_exact_and_strong_20260908'");

    $db->exec("UPDATE andromeda_hotel_identities SET local_hotel_id=303030 WHERE supplier_namespace='operator_5'");
    $i = ananeaRead($db)['identities'][0];
    ananeaCheck($i['target'] === 303030 && !$i['allows'], 'Reverse lookup for ANEX key without identity at 151010');
    $evidence = '{"nested":{"manual":true}}';
    $db->prepare("UPDATE andromeda_hotel_identities SET local_hotel_id=151010,evidence_json=?,evidence_sha256=?
        WHERE supplier_namespace='operator_5'")->execute([$evidence,hash('sha256',$evidence)]);
    ananeaCheck(ananeaRead($db)['identities'][0]['protected'], 'Nested manual evidence');
    $db->exec("UPDATE andromeda_hotel_identities SET evidence_json='{}',evidence_sha256=SHA2('{}',256)");
    $digest = AnyTourProviderIdentityBridgeV1::providerRefDigest('operator_5:91001');
    $direct = json_encode(['schema_version'=>1,'provider'=>'andromeda','supplier_namespace'=>'operator_5',
        'external_hotel_id'=>'91001','accepted_local_hotel_id'=>151010], JSON_THROW_ON_ERROR);
    $insert->execute(['provider_ref_digest:andromeda',$digest,7301,'match_accepted_bridge',$direct,hash('sha256',$direct)]);
    $i = ananeaRead($db)['identities'][0];
    ananeaCheck($i['direct'] === 7301 && !$i['allows'], 'Competing direct source takes precedence over alias');
    $db->exec("DELETE FROM anytour_hotel_sources WHERE namespace='provider_ref_digest:andromeda'");

    $db->exec('INSERT INTO local_tv_legacy_links (old_local_id,tv_id) VALUES (7300,303030),(7301,151010)');
    $links = ananeaRead($db);
    ananeaCheck($links['toTv'] === [303030] && $links['toOld'] === [7301], 'Both bridge ends occupied');
    $db->exec('DELETE FROM local_tv_legacy_links');
    ananeaCheck(ananeaRead($db) === $baseline, 'Restored fixture unchanged');
    $db->beginTransaction();
    $rejected = false;
    try { AnyTourAnaneaIdentityRead::read($db); }
    catch (RuntimeException $error) { $rejected = true; }
    ananeaCheck($rejected && $db->inTransaction(), 'Do not consume caller transaction');
    $db->rollBack();
} finally {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    $db = null;
    $root->exec("DROP DATABASE `$schema`");
}
echo json_encode($baseline, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES), "\n";
