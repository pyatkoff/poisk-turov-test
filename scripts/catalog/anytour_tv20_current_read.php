<?php
/** One LOCAL/MATCH snapshot. The roster is fixed, including both positive controls. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

final class AnyTourTV20CurrentRead
{
    private static string $phase = 'SCOPE';

    public static function failurePhase(): string { return self::$phase; }

    private const SOURCE = 'b1233e078a206d769dbf7ed8c268ae38d2ec6951';
    private const OPERATION = 'int-andromeda-match-tv20-current-20261228-v1';
    private const DATABASE = '4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d';
    private const PROTECTED = [
        'config.php'=>'121839ce1956ec7a48f0a94758e2c2359293ee01d601c69f720a294c4bda7def',
        'data/db-v1.php'=>'c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13',
    ];
    private const IDS = [4307,28257,33516,58634,126759,141602,167580,4212056,4235327,4267844,
        4274384,4363076,4363097,4363124,4363394,4364867,4364870,4364891,4393382,4394045];
    private const CONTROLS = [1546=>736,68955=>4307];
    private const TABLES = ['catalog_hotels','catalog_hotel_details','local_tv_hotels','local_tv_legacy_links',
        'anytour_hotel_sources','anytour_hotels','andromeda_hotel_identities','anex_hotel_decisions',
        'anex_hotel_search_mappings','anex_review_pair_exclusions'];

    private static function need(bool $ok): void
    {
        if (!$ok) throw new RuntimeException('TV20_GUARD');
    }

    private static function select(PDO $db, string $sql, array $parameters, int $max = 1): array
    {
        $q = $db->prepare($sql.' LIMIT '.($max + 1));
        self::need($q->execute($parameters));
        $rows = $q->fetchAll(PDO::FETCH_ASSOC);
        self::need(count($rows) <= $max);
        return $rows;
    }

    private static function tables(PDO $db): void
    {
        $marks = implode(',', array_fill(0, count(self::TABLES), '?'));
        $tables = self::select($db, "SELECT TABLE_NAME, TABLE_TYPE, ENGINE FROM information_schema.TABLES
            WHERE CAST(TABLE_SCHEMA AS BINARY)=CAST(DATABASE() AS BINARY) AND TABLE_NAME IN ($marks)", self::TABLES, count(self::TABLES));
        self::need(!array_diff(self::TABLES, array_column($tables, 'TABLE_NAME')));
        foreach ($tables as $t) self::need($t['ENGINE'] === 'InnoDB' && $t['TABLE_TYPE'] === 'BASE TABLE');
    }

    private static function digest(string $bytes): string { return hash('sha256', $bytes); }

    private static function id(mixed $v): ?int
    {
        if (!is_string($v) && !is_int($v)) return null;
        return preg_match('/^[1-9][0-9]*$/D', (string)$v) && (string)(int)$v === (string)$v ? (int)$v : null;
    }

    private static function raw(?string $bytes, ?string $stored): array
    {
        $sha = $bytes === null ? null : self::digest($bytes);
        $raw = $bytes === null ? null : json_decode($bytes, true, 64);
        return ['rawSha256'=>$sha,'rawId'=>self::id($raw['id'] ?? null),
            'rawHashOk'=>$sha === null && $stored === null ? null : $sha !== null && $stored === $sha];
    }

    private static function regional(string $url): bool
    {
        $p = parse_url(trim($url));
        return strtolower($p['host'] ?? '') === 'static.tourvisor.ru'
            && preg_match('#^/hotel_pics/reg-[0-9]+(?:/|$)#D', $p['path'] ?? '') === 1;
    }

    /** Evidence of a non-regional image reference, never a licence or an HTTP check. */
    private static function gallery(?string $bytes): bool
    {
        $images = json_decode($bytes ?? '', true, 8);
        if (!is_array($images) || !array_is_list($images)) return false;
        foreach ($images as $url) {
            if (!is_string($url) || strlen($url) > 2048) continue;
            $url = trim($url);
            if (str_starts_with($url, '//')) $url = 'https:'.$url;
            $p = parse_url($url);
            if (strtolower($p['scheme'] ?? '') === 'https' && !empty($p['host']) && !isset($p['user'])
                && !isset($p['pass']) && !str_contains($url, '\\') && filter_var($url, FILTER_VALIDATE_URL)
                && !self::regional($url)) return true;
        }
        return false;
    }

    private static function facts(PDO $db, int $tv): array
    {
        $h = self::select($db, 'SELECT country_id,region_id,is_active,name,primary_image_url
            FROM catalog_hotels WHERE id=?', [$tv])[0] ?? null;
        $catalog = !$h ? null : ['active'=>(int)$h['is_active'] === 1,'countryId'=>(int)$h['country_id'],
            'regionId'=>self::id($h['region_id']),'nameSha256'=>self::digest($h['name']),
            'regionCover'=>self::regional((string)$h['primary_image_url'])];
        $d = self::select($db, 'SELECT status,source_hash,
            OCTET_LENGTH(raw_json) AS raw_size,LEFT(CAST(raw_json AS BINARY),1048576) AS raw_bytes,
            LENGTH(TRIM(COALESCE(description,\'\'))) AS description_bytes,
            OCTET_LENGTH(images_json) AS images_size,LEFT(CAST(images_json AS BINARY),1048576) AS images_bytes
            FROM catalog_hotel_details WHERE hotel_id=?', [$tv])[0] ?? null;
        $details = null;
        if ($d) {
            self::need((int)$d['raw_size'] <= 1048576 && (int)$d['images_size'] <= 1048576);
            $details = ['status'=>in_array($d['status'],['success','not_found','failure'],true) ? $d['status'] : 'other',
                'description'=>(int)$d['description_bytes'] > 0,'gallery'=>self::gallery($d['images_bytes'])]
                + self::raw($d['raw_bytes'], $d['source_hash']);
        }
        $l = self::select($db, "SELECT state,revision,manual_json<>'{}' AS has_manual,
            SHA2(discovery_json,256) AS discovery_digest,source_sha256,OCTET_LENGTH(source_json) AS raw_size,
            LEFT(CAST(source_json AS BINARY),1048576) AS raw_bytes FROM local_tv_hotels WHERE id=?", [$tv])[0] ?? null;
        $local = null;
        if ($l) {
            self::need((int)$l['raw_size'] <= 1048576);
            $local = ['state'=>in_array($l['state'],['ready','pending','retry','generic','excluded'],true) ? $l['state'] : 'other',
                'revision'=>(int)$l['revision'],'manual'=>(bool)$l['has_manual'],'discoverySha256'=>$l['discovery_digest']]
                + self::raw($l['raw_bytes'], $l['source_sha256']);
        }
        return compact('catalog','details','local');
    }

    private static function alias(array $r, int $own, ?int $key, ?string $legacyHash): bool
    {
        $a = json_decode($r['identity_bytes'] ?? '', true, 16);
        if (!is_array($a) || count($a) !== 5 || !$key || !$legacyHash) return false;
        return $r['acquired_via'] === 'canonical_local_alias_v1' && ($a['schema_version'] ?? null) === 1
            && ($a['canonical_hotel_id'] ?? null) === $own && ($a['accepted_local_hotel_id'] ?? null) === $key
            && ($a['derived_from_namespace'] ?? null) === 'legacy_catalog'
            && ($a['derived_from_source_sha256'] ?? null) === $legacyHash;
    }

    /** Only follow actual incoming keys. Never look up own ID = TV ID by coincidence. */
    private static function target(PDO $db, int $tv, int $own, bool &$conflict): array
    {
        $h = self::select($db, 'SELECT is_active,revision,profile_sha256,SHA2(profile_json,256) AS digest
            FROM anytour_hotels WHERE id=?', [$own])[0] ?? null;
        $link = self::select($db, 'SELECT tv_id,snapshot_sha256,SHA2(snapshot_json,256) AS digest
            FROM local_tv_legacy_links WHERE old_local_id=?', [$own])[0] ?? null;
        $active = $h ? (int)$h['is_active'] === 1 : null;
        $revision = $h ? (int)$h['revision'] : null;
        $profileHashOk = $h ? $h['digest'] === $h['profile_sha256'] : null;
        $reverseTvId = $link ? (int)$link['tv_id'] : null;
        $snapshotHashOk = $link ? $link['digest'] === $link['snapshot_sha256'] : null;
        if (!$active || !$revision || !$profileHashOk || !$snapshotHashOk || $reverseTvId !== $tv) $conflict = true;
        $rows = self::select($db, "SELECT namespace,external_key,acquired_via,source_sha256,
            SHA2(source_json,256) AS digest, CASE WHEN namespace='anytour_local_id'
            AND OCTET_LENGTH(source_json)<=8192 THEN source_json END AS identity_bytes
            FROM anytour_hotel_sources WHERE anytour_hotel_id=? ORDER BY namespace,external_key", [$own], 32);
        $legacyHash = null;
        foreach ($rows as $s) {
            if ($s['namespace'] === 'legacy_catalog' && $s['external_key'] === (string)$tv) $legacyHash = $s['digest'];
        }
        $sources = [];
        foreach ($rows as $s) {
            $ns = $s['namespace'];
            $namespace = in_array($ns,['legacy_catalog','anytour_local_id'],true) ? $ns : 'other';
            $keyId = $namespace === 'other' ? null : self::id($s['external_key']);
            $hashOk = $s['source_sha256'] === $s['digest'];
            $aliasOk = $namespace === 'anytour_local_id' ? $hashOk && self::alias($s,$own,$keyId,$legacyHash) : null;
            if (!$hashOk || $aliasOk === false || ($namespace !== 'other' && $keyId !== $tv)) $conflict = true;
            $sources[] = ['namespace'=>$namespace,'namespaceSha256'=>self::digest($ns),'keyId'=>$keyId,
                'keySha256'=>self::digest($s['external_key']),'viaSha256'=>self::digest($s['acquired_via']),
                'hashOk'=>$hashOk,'aliasOk'=>$aliasOk];
        }
        return ['ownId'=>$own] + compact('active','revision','profileHashOk','sources','reverseTvId','snapshotHashOk');
    }

    private static function decisions(PDO $db, int $tv, bool &$conflict): array
    {
        $identities = $manual = $mappings = $exclusions = [];
        $status = static fn(string $s): string => in_array($s,['accepted','rejected'],true) ? $s : 'other';
        $ids = self::select($db, 'SELECT supplier_namespace,external_hotel_id,decision_status
            FROM andromeda_hotel_identities WHERE local_hotel_id=? ORDER BY supplier_namespace,external_hotel_id', [$tv], 32);
        foreach ($ids as $i) {
            $identities[] = ['namespaceSha256'=>self::digest($i['supplier_namespace']),
                'keySha256'=>self::digest((string)$i['external_hotel_id']),'status'=>$status($i['decision_status'])];
        }
        foreach (self::select($db, 'SELECT anex_hotel_id,decision_status FROM anex_hotel_decisions
            WHERE catalog_hotel_id=? ORDER BY anex_hotel_id', [$tv], 32) as $d) {
            $manual[] = ['keySha256'=>self::digest((string)$d['anex_hotel_id']),'status'=>$status($d['decision_status'])];
        }
        $maps = self::select($db, 'SELECT m.anex_hotel_id,m.enabled,d.anex_hotel_id AS manual_id,
            d.catalog_hotel_id AS manual_target FROM anex_hotel_search_mappings m
            LEFT JOIN anex_hotel_decisions d ON d.anex_hotel_id=m.anex_hotel_id
            WHERE m.catalog_hotel_id=? ORDER BY m.anex_hotel_id', [$tv], 32);
        foreach ($maps as $m) {
            $other = $m['manual_id'] !== null && (int)$m['manual_target'] !== $tv;
            if ($other) $conflict = true;
            $mappings[] = ['keySha256'=>self::digest((string)$m['anex_hotel_id']),
                'enabled'=>(bool)$m['enabled'],'manualOtherTarget'=>$other];
        }
        foreach (self::select($db, 'SELECT anex_hotel_id FROM anex_review_pair_exclusions
            WHERE catalog_hotel_id=? ORDER BY anex_hotel_id', [$tv], 32) as $x) {
            $exclusions[] = self::digest((string)$x['anex_hotel_id']);
        }
        return compact('identities','manual','mappings','exclusions');
    }

    private static function row(PDO $db, int $tv): array
    {
        $keys = self::select($db, "SELECT namespace,anytour_hotel_id FROM anytour_hotel_sources
            WHERE namespace IN ('legacy_catalog','anytour_local_id') AND external_key=?", [(string)$tv], 2);
        $byNs = array_column($keys,'anytour_hotel_id','namespace');
        self::need(count($byNs) === count($keys));
        $legacyOwnId = self::id($byNs['legacy_catalog'] ?? null);
        $aliasOwnId = self::id($byNs['anytour_local_id'] ?? null);
        self::need(count($byNs) === (int)($legacyOwnId !== null) + (int)($aliasOwnId !== null));
        $links = self::select($db, 'SELECT old_local_id FROM local_tv_legacy_links WHERE tv_id=? ORDER BY old_local_id', [$tv], 8);
        $reverseOwnIds = array_map('intval', array_column($links, 'old_local_id'));
        $expected = self::CONTROLS[$tv] ?? null;
        $owners = array_unique(array_filter([$legacyOwnId,$aliasOwnId,$expected,...$reverseOwnIds]));
        sort($owners,SORT_NUMERIC);
        self::need(count($owners) <= 8);
        $conflict = $owners !== [] && (count($owners) !== 1 || $legacyOwnId === null
            || $legacyOwnId !== $aliasOwnId || $reverseOwnIds !== [$legacyOwnId]);
        $targets = [];
        foreach ($owners as $own) $targets[] = self::target($db, $tv, $own, $conflict);
        $match = self::decisions($db, $tv, $conflict);
        $facts = self::facts($db, $tv);
        if ($owners && (!$facts['local'] || $facts['local']['state'] === 'excluded')) $conflict = true;
        $controlOk = $expected === null ? null : !$conflict && $legacyOwnId === $expected;
        return ['tvId'=>$tv] + $facts + compact('legacyOwnId','aliasOwnId','reverseOwnIds','targets','match','conflict','controlOk');
    }

    public static function read(PDO $db): array
    {
        self::$phase = 'TRANSACTION';
        self::need(!$db->inTransaction() && $db->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql'
            && $db->getAttribute(PDO::ATTR_ERRMODE) === PDO::ERRMODE_EXCEPTION);
        $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $db->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
        try {
            self::need($db->inTransaction());
            self::$phase = 'SCHEMA';
            self::tables($db);
            self::$phase = 'QUERY';
            $rows = [];
            foreach ([...self::IDS,...array_keys(self::CONTROLS)] as $tv) $rows[] = self::row($db, $tv);
            self::$phase = 'SCHEMA';
            self::tables($db);
            self::$phase = 'TRANSACTION';
            self::need($db->inTransaction());
            return $rows;
        } finally {
            if ($db->inTransaction()) $db->rollBack();
        }
    }

    private static function json(mixed $v): string
    {
        $sorted = static function (mixed $value) use (&$sorted): mixed {
            if (!is_array($value)) return $value;
            if (!array_is_list($value)) ksort($value, SORT_STRING);
            foreach ($value as $key=>$part) $value[$key] = $sorted($part);
            return $value;
        };
        return json_encode($sorted($v), JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }

    private static function binding(PDO $db): array
    {
        $r = $db->query('SELECT DATABASE() AS selected_database, @@server_uuid AS server_uuid,
            CURRENT_USER() AS account, CURRENT_ROLE() AS roles')->fetch(PDO::FETCH_ASSOC);
        self::need(is_string($r['selected_database']) && $r['selected_database'] !== ''
            && preg_match('/^[a-f0-9-]{36}$/Di',$r['server_uuid']) === 1
            && is_string($r['account']) && $r['account'] !== '' && is_string($r['roles']));
        $hash = self::digest(self::json(['database'=>$r['selected_database'],'serverUuid'=>$r['server_uuid']]));
        self::need($hash === self::DATABASE);
        return [$hash,self::digest($r['account']),self::digest($r['roles'])];
    }

    private static function bytes(string $path): string
    {
        clearstatcache(true, $path);
        self::need(realpath($path) === $path && !is_link($path) && is_file($path)
            && filesize($path) > 0 && filesize($path) <= 2097152);
        $bytes = file_get_contents($path);
        self::need(is_string($bytes) && strlen($bytes) === filesize($path));
        return $bytes;
    }

    private static function topology(string $site, string $stage): array
    {
        self::$phase = 'TOPOLOGY';
        foreach (array_keys(getenv()) as $key) self::need(!str_starts_with($key,'ANYTOUR_DATA_'));
        $pins = [];
        foreach (self::PROTECTED as $file=>$expected) {
            $pins[$file] = self::digest(self::bytes($site.'/'.$file));
            self::need($pins[$file] === $expected);
        }
        self::need(self::digest(self::bytes($stage.'/v2/data/db-v1.php')) === $pins['data/db-v1.php']
            && !file_exists($stage.'/v2/config.php') && !is_link($stage.'/v2/config.php'));
        return $pins;
    }

    /** The executor has already reserved this operation and verified the source bundle. */
    public static function cli(): void
    {
        $home = (string)getenv('HOME');
        $site = $home.'/www/anytoour.ru';
        $dir = $home.'/.anytoour-int-executor/'.self::OPERATION;
        $stage = $dir.'/source';
        $path = $dir.'/local-tv20-current-read.json';
        $control = (string)getenv('ANYTOUR_OPERATION_CONTROL_SHA');
        self::need($home !== '' && realpath($home) === $home && $site === getenv('ANYTOUR_SITE_ROOT')
            && $dir === getenv('ANYTOUR_OPERATION_OUTPUT_DIR') && realpath($dir) === $dir && realpath($site) === $site
            && __FILE__ === $stage.'/scripts/catalog/anytour_tv20_current_read.php'
            && getenv('ANYTOUR_OPERATION_ID') === self::OPERATION && getenv('ANYTOUR_OPERATION_RELEASE_SHA') === self::SOURCE
            && preg_match('/^[0-9a-f]{40}$/D',$control) === 1 && !file_exists($path) && !is_link($path));
        $reservation = json_decode(self::bytes($dir.'/reservation.json'), true, 8, JSON_THROW_ON_ERROR);
        self::need(($reservation['operation_id'] ?? null) === self::OPERATION
            && ($reservation['source_sha'] ?? null) === self::SOURCE && ($reservation['mode'] ?? null) === 'match-tv20-current-v1'
            && is_int($reservation['reserved_at'] ?? null) && $reservation['reserved_at'] > 0);
        self::need(!function_exists('v2_data_db') && !function_exists('v2_data_db_config')
            && !in_array($site.'/config.php',get_included_files(),true));
        $_SERVER['DOCUMENT_ROOT'] = $site;
        $protectedBefore = self::topology($site,$stage);
        require_once $site.'/data/db-v1.php';
        self::need((new ReflectionFunction('v2_data_db'))->getFileName() === $site.'/data/db-v1.php');
        self::$phase = 'CONNECT';
        $db = v2_data_db();
        self::need(in_array($site.'/config.php',get_included_files(),true) && self::topology($site,$stage) === $protectedBefore);
        self::$phase = 'IDENTITY';
        $before = self::binding($db);
        $rows = self::read($db);
        self::$phase = 'IDENTITY';
        $after = self::binding($db);
        self::need(!$db->inTransaction() && $before === $after);
        $protectedAfter = self::topology($site,$stage);
        self::need($protectedBefore === $protectedAfter);
        self::$phase = 'OUTPUT';
        $receipt = ['schemaVersion'=>1,'source'=>'anytour-tv20-current-read-v1','state'=>'completed_read_only',
            'operationId'=>self::OPERATION,'sourceSha'=>self::SOURCE,'controlSha'=>$control,'observedAt'=>time(),
            'databaseSha256Before'=>$before[0],'databaseSha256After'=>$after[0],
            'protectedBefore'=>$protectedBefore,'protectedAfter'=>$protectedAfter,
            'supplierCalls'=>0,'databaseWrites'=>0,'profileWrites'=>0,'mappingWrites'=>0,'schemaWrites'=>0,
            'automaticAccepts'=>0,'importAllowed'=>false,'rowsSha256'=>self::digest(self::json($rows))];
        $json = self::json(compact('receipt','rows'))."\n";
        self::need(strlen($json) <= 262144);
        $mask = umask(0077);
        try { $h = fopen($path,'x+b'); }
        finally { umask($mask); }
        self::need($h !== false);
        try { self::need(fwrite($h,$json) === strlen($json) && fflush($h) && fsync($h)); }
        finally { fclose($h); }
        self::need(self::bytes($path) === $json);
        echo $json;
    }
}

function anytour_tv20_current_read(PDO $db): array
{
    return AnyTourTV20CurrentRead::read($db);
}

if (realpath((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) {
    ini_set('display_errors','0');
    try {
        if ($argc !== 1) throw new RuntimeException('CLI_SCOPE');
        AnyTourTV20CurrentRead::cli();
    } catch (Throwable $e) {
        fwrite(STDERR,'LOCAL_TV20_CURRENT_READ_FAILED_'.AnyTourTV20CurrentRead::failurePhase()."\n");
        exit(1);
    }
}
