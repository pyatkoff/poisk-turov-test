<?php
/** Single ANANEA snapshot. Legacy catalog numbers, AnyTour IDs and TV IDs are distinct keys. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

final class AnyTourAnaneaIdentityRead
{
    private const SOURCE = '06cc9811ad2039821b4fb61c20e4de426273742a';
    private const OP = 'int-andromeda-local-ananea-identity-20261229-v1';
    private const DATABASE = '4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d';
    private const TABLES = ['anytour_hotels','anytour_hotel_sources','catalog_hotels','local_tv_hotels',
        'local_tv_legacy_links','andromeda_hotel_identities','anex_hotel_decisions',
        'anex_hotel_search_mappings','anex_review_pair_exclusions'];
    public static string $phase = 'SCOPE';

    private static function need(bool $ok): void
    {
        if (!$ok) throw new RuntimeException('ANANEA_SCOPE');
    }

    private static function rows(PDO $db, string $sql, array $params = [], int $limit = 32): array
    {
        $q = $db->prepare($sql.' LIMIT '.($limit+1));
        self::need($q->execute($params));
        $rows = $q->fetchAll(PDO::FETCH_ASSOC);
        self::need(count($rows) <= $limit);
        return $rows;
    }

    private static function one(PDO $db, string $sql, array $params = []): ?array
    {
        return self::rows($db,$sql,$params,1)[0] ?? null;
    }

    private static function schema(PDO $db): void
    {
        $names = implode(',',array_fill(0,count(self::TABLES),'?'));
        $rows = self::rows($db,"SELECT TABLE_NAME FROM information_schema.TABLES
            WHERE TABLE_SCHEMA=DATABASE() AND ENGINE='InnoDB' AND TABLE_TYPE='BASE TABLE'
            AND TABLE_NAME IN ($names)",self::TABLES);
        self::need(!array_diff(self::TABLES,array_column($rows,'TABLE_NAME')));
    }

    private static function status(?array $r): string
    {
        if (!$r) return 'none';
        return in_array($r['decision_status'],['accepted','rejected'],true) ? $r['decision_status'] : 'other';
    }

    private static function sources(PDO $db): array
    {
        // Check the complete reverse source set as well as both exact forward keys.
        $sources = self::rows($db,"SELECT namespace,external_key,anytour_hotel_id,acquired_via,source_sha256,
            SHA2(source_json,256) AS digest FROM anytour_hotel_sources WHERE anytour_hotel_id=7300
            OR (namespace IN ('legacy_catalog','anytour_local_id') AND external_key='151010')
            ORDER BY namespace,external_key");
        $legacy = $alias = null;
        $pins = [];
        foreach ($sources as $s) {
            $ns = $s['namespace'];
            $own = (int)$s['anytour_hotel_id'];
            $key = (string)$s['external_key'];
            if ($key==='151010' && $ns==='legacy_catalog') $legacy=$own;
            if ($key==='151010' && $ns==='anytour_local_id') $alias=$own;
            $pins[] = ['kind'=>in_array($ns,['legacy_catalog','anytour_local_id','provider_ref_digest:andromeda'],true)
                    ? $ns : 'other', 'keyHash'=>hash('sha256',$key),'own'=>$own,'viaHash'=>hash('sha256',$s['acquired_via']),
                'sourceHash'=>$s['digest'],'valid'=>$s['source_sha256']===$s['digest']];
        }
        $profile = self::one($db,'SELECT is_active,revision,profile_sha256,SHA2(profile_json,256) AS digest
            FROM anytour_hotels WHERE id=7300');
        $catalog = self::one($db,'SELECT is_active,country_id,region_id,name FROM catalog_hotels WHERE id=151010');
        $tv = self::one($db,"SELECT state,revision,manual_json,source_json IS NULL AS missing,
            SHA2(discovery_json,256) AS discovery FROM local_tv_hotels WHERE id=151010");
        self::need($profile && $catalog && $tv);
        $links = self::rows($db,'SELECT old_local_id,tv_id FROM local_tv_legacy_links
            WHERE old_local_id=7300 OR tv_id=151010 ORDER BY old_local_id,tv_id');
        $toTv = $toOld = [];
        foreach ($links as $link) {
            if ((int)$link['old_local_id']===7300) $toTv[]=(int)$link['tv_id'];
            if ((int)$link['tv_id']===151010) $toOld[]=(int)$link['old_local_id'];
        }
        return compact('legacy','alias','toTv','toOld','pins') + [
            'active'=>(int)$profile['is_active']===1,'revision'=>(int)$profile['revision'],
            'profileHash'=>$profile['digest'],'valid'=>$profile['digest']===$profile['profile_sha256'],
            'catalogActive'=>(int)$catalog['is_active']===1,'nameHash'=>hash('sha256',$catalog['name']),
            'country'=>(int)$catalog['country_id'],'region'=>(int)$catalog['region_id'],
            'pending'=>$tv['state']==='pending','tvRevision'=>(int)$tv['revision'],
            'manual'=>$tv['manual_json']!=='{}','nativeAbsent'=>(bool)$tv['missing'],'discoveryHash'=>$tv['discovery']];
    }

    private static function providers(PDO $db): array
    {
        // Start from every decision targeting this legacy key, including disabled and rejected rows.
        $keys = self::rows($db,"SELECT supplier_namespace,CAST(external_hotel_id AS CHAR) AS external_id
            FROM andromeda_hotel_identities WHERE local_hotel_id=151010 ORDER BY supplier_namespace,external_hotel_id");
        $external = self::rows($db,'SELECT anex_hotel_id FROM anex_hotel_search_mappings WHERE catalog_hotel_id=151010
            UNION SELECT anex_hotel_id FROM anex_hotel_decisions WHERE catalog_hotel_id=151010
            UNION SELECT anex_hotel_id FROM anex_review_pair_exclusions WHERE catalog_hotel_id=151010 ORDER BY anex_hotel_id');
        $pairs = $operators = [];
        foreach ($keys as $k) {
            $ns = $k['supplier_namespace'];
            $key = (string)$k['external_id'];
            self::need((bool)preg_match('/^[a-z0-9_]{1,64}$/D',$ns) && $key!=='');
            $pairs[$ns.':'.$key] = [$ns,$key];
            if ($ns==='operator_5') $operators[$key]=true;
        }
        foreach ($external as $k) {
            $key = (string)$k['anex_hotel_id'];
            $operators[$key]=true;
            $pairs['operator_5:'.$key] = ['operator_5',$key];
        }
        self::need(count($pairs)<=32);
        $identities = $anex = [];
        foreach ($pairs as $ref=>[$ns,$key]) {
            // No target/status filter on the reverse lookup. Never join equal numbers across namespaces.
            $found = self::rows($db,"SELECT supplier_namespace,external_hotel_id,local_hotel_id,decision_status,
                OCTET_LENGTH(evidence_json) AS bytes, LEFT(CAST(evidence_json AS BINARY),1048576) AS evidence
                FROM andromeda_hotel_identities WHERE supplier_namespace=? AND external_hotel_id=?
                ORDER BY local_hotel_id",[$ns,$key]);
            $digest = AnyTourProviderIdentityBridgeV1::providerRefDigest($ref);
            $direct = self::one($db,"SELECT anytour_hotel_id FROM anytour_hotel_sources
                WHERE namespace='provider_ref_digest:andromeda' AND external_key=?",[$digest]);
            $allows = AnyTourProviderIdentityBridgeV1::allowsOffer($db,'andromeda',$digest,151010,7300);
            foreach ($found ?: [null] as $i) {
                if ($i) self::need($i['supplier_namespace']===$ns && (string)$i['external_hotel_id']===$key
                    && (int)$i['bytes']<=1048576);
                $evidence = json_decode($i['evidence'] ?? 'null',true);
                $identities[] = ['namespaceHash'=>hash('sha256',$ns),'keyHash'=>hash('sha256',$key),
                    'refHash'=>$digest,'operator5'=>$ns==='operator_5','status'=>self::status($i),
                    'target'=>isset($i['local_hotel_id'])?(int)$i['local_hotel_id']:null,
                    'protected'=>$i!==null && (!is_array($evidence) || me_protected_json($evidence)),
                    'direct'=>$direct?(int)$direct['anytour_hotel_id']:null,'allows'=>$allows];
            }
        }
        self::need(count($identities)<=64);
        foreach (array_keys($operators) as $key) {
            $map = self::one($db,'SELECT m.anex_hotel_id,m.catalog_hotel_id,m.match_class,m.approval_policy,
                m.enabled,m.scope,h.id AS existing_catalog_hotel_id FROM anex_hotel_search_mappings m
                LEFT JOIN catalog_hotels h ON h.id=m.catalog_hotel_id WHERE m.anex_hotel_id=?',[$key]);
            $decision = self::one($db,'SELECT d.anex_hotel_id,d.catalog_hotel_id,d.decision_status,
                h.id AS existing_catalog_hotel_id FROM anex_hotel_decisions d
                LEFT JOIN catalog_hotels h ON h.id=d.catalog_hotel_id WHERE d.anex_hotel_id=?',[$key]);
            $exceptions = self::rows($db,'SELECT anex_hotel_id,catalog_hotel_id FROM anex_review_pair_exclusions
                WHERE anex_hotel_id=? ORDER BY catalog_hotel_id',[$key]);
            $resolver = AnyTourAnexSearchMappingRegistry::fromRows($map?[$map]:[],$decision?[$decision]:[],$exceptions);
            $resolved = $resolver->resolve('anex_xml',$key,'preview');
            self::need($resolved===$resolver->resolve('anex_online',$key,'preview'));
            $anex[] = ['keyHash'=>hash('sha256',(string)$key),'mapping'=>isset($map['catalog_hotel_id'])?(int)$map['catalog_hotel_id']:null,
                'enabled'=>(bool)($map['enabled']??false),'decision'=>self::status($decision),
                'manual'=>isset($decision['catalog_hotel_id'])?(int)$decision['catalog_hotel_id']:null,
                'exclusions'=>array_map('intval',array_column($exceptions,'catalog_hotel_id')),
                'resolved'=>$resolved,'reverse'=>in_array((int)$key,$resolver->previewHotelIds([151010]),true)];
        }
        return compact('identities','anex');
    }

    /** Use the identical schema, evidence and resolver checks in the caller's SERIALIZABLE transaction. */
    public static function insideTransaction(PDO $db): array
    {
        self::need($db->inTransaction());
        self::schema($db);
        $snapshot=self::sources($db)+self::providers($db);
        self::need($db->inTransaction());
        return $snapshot;
    }

    public static function fingerprint(array $snapshot): string
    {
        return hash('sha256',self::json($snapshot));
    }

    public static function read(PDO $db): array
    {
        self::$phase='TRANSACTION';
        self::need(!$db->inTransaction() && $db->getAttribute(PDO::ATTR_DRIVER_NAME)==='mysql'
            && $db->getAttribute(PDO::ATTR_ERRMODE)===PDO::ERRMODE_EXCEPTION);
        $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $db->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
        try {
            self::need($db->inTransaction());
            self::$phase='SCHEMA';
            self::schema($db);
            self::$phase='SOURCES';
            $snapshot=self::sources($db);
            self::$phase='PROVIDERS';
            $snapshot+=self::providers($db);
            self::$phase='SCHEMA';
            self::schema($db);
            self::need($db->inTransaction());
            return $snapshot;
        } finally {
            if ($db->inTransaction()) $db->rollBack();
        }
    }

    private static function json(array $data): string
    {
        if (!array_is_list($data)) ksort($data,SORT_STRING);
        foreach ($data as $k=>$v) if (is_array($v)) $data[$k]=json_decode(self::json($v),true,64,JSON_THROW_ON_ERROR);
        return json_encode($data,JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
    }

    private static function binding(PDO $db): string
    {
        $r=$db->query('SELECT DATABASE() AS selected_database, @@server_uuid AS server_uuid,
            CURRENT_USER() AS account, CURRENT_ROLE() AS roles')->fetch(PDO::FETCH_ASSOC);
        self::need(hash('sha256',self::json(['database'=>$r['selected_database'],'serverUuid'=>$r['server_uuid']]))===self::DATABASE);
        return hash('sha256',self::json($r));
    }

    public static function cli(): void
    {
        $home=(string)getenv('HOME');
        $site=$home.'/www/anytoour.ru';
        $dir=$home.'/.anytoour-int-executor/'.self::OP;
        $stage=$dir.'/source';
        $path=$dir.'/ananea.json';
        $control=(string)getenv('ANANEA_CONTROL');
        self::need($home!=='' && realpath($home)===$home && realpath($site)===$site && realpath($dir)===$dir
            && getcwd()===$site && __FILE__===$stage.'/scripts/catalog/anytour_ananea_identity_read.php'
            && preg_match('/^[0-9a-f]{40}$/D',$control)===1 && !file_exists($path) && !is_link($path));
        $res=$dir.'/reservation.json';
        self::need(is_file($res) && realpath($res)===$res && filesize($res)<=65536);
        $reservation=json_decode(file_get_contents($res),true,8,JSON_THROW_ON_ERROR);
        self::need($reservation['operation_id']===self::OP && $reservation['source_sha']===self::SOURCE
            && $reservation['mode']==='local-tv-content-v1' && is_int($reservation['reserved_at']));
        foreach (array_keys(getenv()) as $key) self::need(!str_starts_with($key,'ANYTOUR_DATA_'));
        self::need(!function_exists('v2_data_db') && !in_array($site.'/config.php',get_included_files(),true));
        $_SERVER['DOCUMENT_ROOT']=$site;
        define('MATCH_PROVIDER_EVIDENCE_EXPORT_LIBRARY_ONLY',true);
        require_once $stage.'/scripts/diagnostics/hotel_match_provider_evidence_current_export_v1.php';
        require_once $stage.'/v2/data/anytour-provider-identity-bridge-v1.php';
        require_once $stage.'/app/integrations/anex-search-mapping-registry.php';
        require_once $site.'/data/db-v1.php';
        self::$phase='CONNECT';
        $db=v2_data_db();
        self::need((new ReflectionFunction('v2_data_db'))->getFileName()===$site.'/data/db-v1.php'
            && in_array($site.'/config.php',get_included_files(),true));
        $db->exec('SET SESSION TRANSACTION READ ONLY');
        $db->exec('SET SESSION max_execution_time=12000');
        $db->exec('SET SESSION lock_wait_timeout=8');
        self::need((int)$db->query('SELECT @@session.transaction_read_only')->fetchColumn()===1);
        self::$phase='BINDING';
        $before=self::binding($db);
        $snapshot=self::read($db);
        self::$phase='BINDING';
        self::need(!$db->inTransaction() && self::binding($db)===$before);
        self::$phase='OUTPUT';
        $json=self::json(['operation'=>self::OP,'source'=>self::SOURCE,'control'=>$control,
            'observed'=>time(),'database'=>self::DATABASE,'importAllowed'=>false,'writes'=>0,'calls'=>0,
            'snapshot'=>$snapshot,'snapshotSha256'=>hash('sha256',self::json($snapshot))])."\n";
        self::need(strlen($json)<=65536);
        $mask=umask(0077);
        try { $h=fopen($path,'x+b'); }
        finally { umask($mask); }
        self::need($h!==false);
        try { self::need(fwrite($h,$json)===strlen($json) && fflush($h) && fsync($h)); }
        finally { fclose($h); }
        self::need(file_get_contents($path)===$json);
        echo $json;
    }
}

if (realpath((string)($_SERVER['SCRIPT_FILENAME']??''))===__FILE__) {
    ini_set('display_errors','0');
    try {
        if ($argc!==1) throw new RuntimeException('CLI_SCOPE');
        AnyTourAnaneaIdentityRead::cli();
    } catch (Throwable $e) {
        fwrite(STDERR,"ANANEA_FAILED_".AnyTourAnaneaIdentityRead::$phase."\n");
        exit(1);
    }
}
