<?php
/** One read-only LOCAL/MATCH snapshot for three fixed legacy / canonical pairs. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

final class AnyTourCover3CurrentRead
{
    private static string $phase = 'SCOPE';

    public static function failurePhase(): string { return self::$phase; }

    private const SOURCE = 'b1233e078a206d769dbf7ed8c268ae38d2ec6951';
    private const OPERATION = 'int-andromeda-match-cover3-current-20261229-v1';
    private const DATABASE = '4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d';
    private const PROTECTED = [
        'config.php'=>'121839ce1956ec7a48f0a94758e2c2359293ee01d601c69f720a294c4bda7def',
        'data/db-v1.php'=>'c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13',
    ];
    private const PAIRS = [151010=>7300,151784=>15847,162300=>4286];
    private const RUNTIME = ['price-observer-v1.php','local-tv-catalog-v1.php','migrate-hotel-media-v1.php'];
    private const REGION6 = 'https://static.tourvisor.ru/hotel_pics/reg-400/6.jpg';
    private const HISTORY = [
        'profile_sync:retained_tv_v1'=>'profile_sync_imported_v1',
        'profile_enrichment:legacy_saved_v1'=>'profile_fill_missing_v1',
    ];
    private const TABLES = ['hot_tours_current','catalog_hotels','catalog_hotel_details','local_tv_hotels','local_tv_legacy_links',
        'anytour_hotel_sources','anytour_hotels','andromeda_hotel_identities','anex_hotel_decisions',
        'anex_hotel_search_mappings','anex_review_pair_exclusions'];

    private static function need(bool $ok): void
    {
        if (!$ok) throw new RuntimeException('COVER3_GUARD');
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

    private static function positive(mixed $value): int
    {
        $id = self::id($value);
        self::need($id !== null);
        return $id;
    }

    private static function raw(?string $bytes, ?string $stored): array
    {
        $sha = $bytes === null ? null : self::digest($bytes);
        $raw = $bytes === null ? null : json_decode($bytes, true, 64);
        // A stored response may be a one-element list. Never choose between multiple hotels.
        if (is_array($raw) && array_is_list($raw)) $raw = count($raw) === 1 ? $raw[0] : null;
        return ['rawSha256'=>$sha,'rawId'=>self::id($raw['id'] ?? null),
            'rawHashOk'=>$sha === null && $stored === null ? null : $sha !== null && $stored === $sha];
    }

    private static function regional(string $url): bool
    {
        $p = parse_url(trim($url));
        return strtolower(rtrim($p['host'] ?? '', '.')) === 'static.tourvisor.ru'
            && preg_match('#^/hotel_pics/reg-[0-9]+(?:/|$)#iD', rawurldecode($p['path'] ?? '')) === 1;
    }

    /** Evidence of a non-regional image reference, never a licence or an HTTP check. */
    private static function gallery(?string $bytes, int $tv): bool
    {
        $images = json_decode($bytes ?? '', true, 8);
        if (!is_array($images) || !array_is_list($images)) return false;
        foreach ($images as $url) {
            if (!is_string($url) || strlen($url) > 2048 || preg_match('/[\x00-\x1F\x7F]/', $url)) continue;
            $url = trim($url);
            if (str_starts_with($url, '//')) $url = 'https:'.$url;
            $p = parse_url($url);
            if (strtolower(rtrim($p['host'] ?? '', '.')) === 'static.tourvisor.ru') {
                $path = rawurldecode($p['path'] ?? '');
                if (preg_match('~(?:^|/)[.]{1,2}(?:/|$)|//|\\\\~', $path)) continue;
                if (preg_match('~^/hotel_pics/main400(?:/|$)~i', $path)
                    && strcasecmp($path, "/hotel_pics/main400/$tv.jpg") !== 0) continue;
            }
            if (strtolower($p['scheme'] ?? '') === 'https' && !empty($p['host']) && !isset($p['user'])
                && !isset($p['pass']) && !str_contains($url, '\\') && filter_var($url, FILTER_VALIDATE_URL)
                && !self::regional($url)) return true;
        }
        return false;
    }

    private static function facts(PDO $db, int $tv, string $main): array
    {
        // Compare only a URL that is actually present. No derivation for display or HTTP.
        $h = self::select($db, "SELECT h.country_id,h.region_id,h.is_active,h.name,h.primary_image_url,h.image_updated_at,
            EXISTS (SELECT 1 FROM hot_tours_current t
                WHERE t.hotel_id=h.id AND t.country_id=h.country_id
                  AND CAST(t.picture_url AS BINARY)=CAST(? AS BINARY)
                  AND LOWER(t.hotel_name) NOT REGEXP '^[^[:alnum:]]*(fortuna|roulette|фортуна|рулетка)([^[:alnum:]]|$)'
            ) AS observed FROM catalog_hotels h WHERE h.id=?", [$main,$tv])[0] ?? null;
        $d = self::select($db, 'SELECT status,source_hash,fetched_at,
            OCTET_LENGTH(raw_json) AS raw_size,LEFT(CAST(raw_json AS BINARY),1048576) AS raw_bytes,
            LENGTH(TRIM(COALESCE(description,\'\'))) AS description_bytes,
            OCTET_LENGTH(images_json) AS images_size,LEFT(CAST(images_json AS BINARY),1048576) AS images_bytes
            FROM catalog_hotel_details WHERE hotel_id=?', [$tv])[0] ?? null;
        $catalog = !$h ? null : ['active'=>(int)$h['is_active'] === 1,'countryId'=>self::positive($h['country_id']),
            'regionId'=>self::id($h['region_id']),'nameSha256'=>self::digest($h['name']),
            'regionCover'=>self::regional((string)$h['primary_image_url']),'main400'=>$h['primary_image_url'] === $main,
            'region6'=>$h['primary_image_url'] === self::REGION6,'imageStamp'=>$h['image_updated_at'] !== null,
            'detailsStamp'=>($d['status'] ?? null) === 'success' && $d['fetched_at'] !== null,
            'observedMain400'=>(bool)$h['observed']];
        $details = null;
        if ($d) {
            self::need((int)$d['raw_size'] <= 1048576 && (int)$d['images_size'] <= 1048576);
            $details = ['status'=>in_array($d['status'],['success','not_found','failure'],true) ? $d['status'] : 'other',
                'description'=>(int)$d['description_bytes'] > 0,'gallery'=>self::gallery($d['images_bytes'],$tv)]
                + self::raw($d['raw_bytes'], $d['source_hash']);
        }
        $l = self::select($db, "SELECT state,revision,manual_json<>'{}' AS has_manual,
            SHA2(discovery_json,256) AS discovery_digest,source_sha256,OCTET_LENGTH(source_json) AS raw_size,
            LEFT(CAST(source_json AS BINARY),1048576) AS raw_bytes FROM local_tv_hotels WHERE id=?", [$tv])[0] ?? null;
        $local = null;
        if ($l) {
            self::need((int)$l['raw_size'] <= 1048576);
            $local = ['state'=>in_array($l['state'],['ready','pending','retry','generic','excluded'],true) ? $l['state'] : 'other',
                'revision'=>self::positive($l['revision']),'manual'=>(bool)$l['has_manual'],'discoverySha256'=>$l['discovery_digest']]
                + self::raw($l['raw_bytes'], $l['source_sha256']);
        }
        return compact('catalog','details','local');
    }

    private static function alias(array $r, int $own, ?int $key, ?string $legacyHash): bool
    {
        $a = json_decode($r['payload'] ?? '', true, 16);
        if (!is_array($a) || count($a) !== 5 || !$key || !$legacyHash) return false;
        return $r['acquired_via'] === 'canonical_local_alias_v1' && ($a['schema_version'] ?? null) === 1
            && ($a['canonical_hotel_id'] ?? null) === $own && ($a['accepted_local_hotel_id'] ?? null) === $key
            && ($a['derived_from_namespace'] ?? null) === 'legacy_catalog'
            && ($a['derived_from_source_sha256'] ?? null) === $legacyHash;
    }

    private static function pair(?array $data, string $url): bool
    {
        return ($data['primaryImage'] ?? null) === $url && ($data['images'] ?? null) === [$url];
    }

    private static function profile(PDO $db, int $own, string $main): ?array
    {
        $h = self::select($db, 'SELECT is_active,revision,profile_sha256,OCTET_LENGTH(profile_json) AS size_bytes,
            LEFT(CAST(profile_json AS BINARY),1048576) AS payload FROM anytour_hotels WHERE id=?', [$own])[0] ?? null;
        if (!$h) return null;
        self::need((int)$h['size_bytes'] <= 1048576);
        $revision = self::positive($h['revision']);
        $profileSha256 = self::digest($h['payload']);
        $p = json_decode($h['payload'], true, 512);
        if (!is_array($p) || array_is_list($p)) $p = null;
        // HC-1 hashes the original unfiltered projection, including any regional cover.
        $before = $p === null ? null : array_merge($p, ['id'=>$own,'catalog'=>'anytour','revision'=>$revision]);
        return ['active'=>(int)$h['is_active'] === 1,'revision'=>$revision,'profileSha256'=>$profileSha256,
            'profileHashOk'=>$h['profile_sha256'] === $profileSha256,
            'beforeSha256'=>$before === null ? null : self::digest(self::json($before)),
            'nameSha256'=>is_string($p['name'] ?? null) ? self::digest($p['name']) : null,
            'main400'=>self::pair($p,$main),'region6'=>self::pair($p,self::REGION6),
            'emptyMedia'=>($p['primaryImage'] ?? null) === null && ($p['images'] ?? null) === []];
    }

    /** Match the two representations of the initial import accepted by HC-1 syncOrigin. */
    private static function importHashes(array $seed): array
    {
        unset($seed['id'],$seed['detailsFetchedAt'],$seed['type']);
        foreach (['country','region','subRegion'] as $field) {
            if (is_array($seed[$field] ?? null)) unset($seed[$field]['id']);
        }
        $seed['traits'] = [];
        $seed['hotelInformation'] = ['meals'=>$seed['meals'] ?? [],'roomTypes'=>$seed['roomTypes'] ?? null,
            'services'=>$seed['services'] ?? [],'infrastructure'=>$seed['infrastructure'] ?? []];
        unset($seed['meals'],$seed['roomTypes'],$seed['services'],$seed['infrastructure']);
        return [self::digest(json_encode($seed, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)),
            self::digest(self::json($seed))];
    }

    /** A revision-two receipt is useful only if both endpoints and the imported bytes agree. */
    private static function revision2(array $s, int $tv, int $own, ?array $profile, array $initial): bool
    {
        $r = json_decode($s['payload'], true, 64);
        $updated = $s['namespace'] === 'profile_sync:retained_tv_v1' || ($r['cover_review']['replaceRegional'] ?? false) === true;
        $fields = $r[$updated ? 'fields_updated' : 'fields_filled'] ?? null;
        return ($profile['revision'] ?? null) === 2 && $profile['profileHashOk']
            && $s['acquired_via'] === self::HISTORY[$s['namespace']] && ($r['schema_version'] ?? null) === 1
            && ($r['canonical_hotel_id'] ?? null) === $own && ($r['accepted_local_hotel_id'] ?? null) === $tv
            && ($r['result_revision'] ?? null) === 2 && ($r['result_profile_sha256'] ?? null) === $profile['profileSha256']
            && in_array($r['previous_profile_sha256'] ?? null, $initial, true)
            && is_array($fields) && array_is_list($fields) && $fields && !isset($r[$updated ? 'fields_filled' : 'fields_updated'])
            && count(array_filter($fields,'is_string')) === count($fields);
    }

    /** Inspect only sources of the fixed canonical ID, even when a different owner appears. */
    private static function sources(PDO $db, int $tv, int $own, ?array $profile, bool &$conflict): array
    {
        $rows = self::select($db, "SELECT namespace,external_key,acquired_via,source_sha256,
            SHA2(source_json,256) AS digest, OCTET_LENGTH(source_json) AS size_bytes,
            CASE WHEN namespace IN ('legacy_catalog','anytour_local_id',?,?)
            THEN LEFT(CAST(source_json AS BINARY),1048576) END AS payload
            FROM anytour_hotel_sources WHERE anytour_hotel_id=? ORDER BY namespace,external_key",
            [...array_keys(self::HISTORY),$own], 32);
        $seed = $legacyHash = null;
        $initial = [];
        foreach ($rows as $s) {
            if ($s['payload'] !== null) self::need((int)$s['size_bytes'] <= 1048576);
            if ($s['namespace'] !== 'legacy_catalog' || $s['external_key'] !== (string)$tv) continue;
            $seed = json_decode($s['payload'], true, 512);
            if (!is_array($seed)) $seed = null;
            if ($s['acquired_via'] !== 'saved_catalog' || $s['source_sha256'] !== $s['digest']
                || ($seed['id'] ?? null) !== $tv || !is_string($seed['name'] ?? null) || trim($seed['name']) === '') continue;
            $legacyHash = $s['digest'];
            $initial = self::importHashes($seed);
        }
        $sources = [];
        $history = 0;
        foreach ($rows as $s) {
            $ns = $s['namespace'];
            $namespace = in_array($ns,['legacy_catalog','anytour_local_id'],true) ? $ns : 'other';
            $keyId = $namespace === 'other' ? null : self::id($s['external_key']);
            $hashOk = $s['source_sha256'] === $s['digest'];
            $aliasOk = $namespace === 'anytour_local_id' ? $hashOk && self::alias($s,$own,$keyId,$legacyHash) : null;
            $revision2 = isset(self::HISTORY[$ns]) && $s['external_key'] === $own.':2';
            $revision2Ok = $revision2 ? $hashOk && self::revision2($s,$tv,$own,$profile,$initial) : null;
            if (isset(self::HISTORY[$ns])) ++$history;
            if (!$hashOk || $aliasOk === false || $revision2Ok === false || ($namespace !== 'other' && $keyId !== $tv)
                || (isset(self::HISTORY[$ns]) && !$revision2)) $conflict = true;
            $sources[] = ['namespace'=>$namespace,'namespaceSha256'=>self::digest($ns),'keyId'=>$keyId,
                'keySha256'=>self::digest($s['external_key']),'viaSha256'=>self::digest($s['acquired_via']),
                'hashOk'=>$hashOk,'aliasOk'=>$aliasOk,'sourceSha256'=>$s['digest'],
                'seedRegion6'=>$namespace === 'legacy_catalog' ? $keyId === $tv && self::pair($seed,self::REGION6) : null,
                'revision2'=>$revision2,'revision2Ok'=>$revision2Ok];
        }
        // The fixed review covers the original import or its sole proven revision-two successor.
        $revision = $profile['revision'] ?? null;
        if (!$legacyHash || !in_array($revision,[1,2],true) || $history !== $revision - 1
            || ($revision === 1 && !in_array($profile['profileSha256'],$initial,true))) $conflict = true;
        return $sources;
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
        $rejected = array_column(array_filter($manual,static fn($r) => $r['status'] === 'rejected'),'keySha256');
        foreach ($mappings as $m) {
            if ($m['enabled'] && in_array($m['keySha256'],[...$exclusions,...$rejected],true)) $conflict = true;
        }
        return compact('identities','manual','mappings','exclusions');
    }

    private static function row(PDO $db, int $tv, int $own): array
    {
        $keys = self::select($db, "SELECT namespace,anytour_hotel_id FROM anytour_hotel_sources
            WHERE namespace IN ('legacy_catalog','anytour_local_id') AND external_key=?", [(string)$tv], 2);
        $byNs = array_column($keys,'anytour_hotel_id','namespace');
        self::need(count($byNs) === count($keys));
        $legacyOwnId = self::id($byNs['legacy_catalog'] ?? null);
        $aliasOwnId = self::id($byNs['anytour_local_id'] ?? null);
        self::need(count($byNs) === (int)($legacyOwnId !== null) + (int)($aliasOwnId !== null));
        $links = self::select($db, 'SELECT old_local_id FROM local_tv_legacy_links WHERE tv_id=? ORDER BY old_local_id', [$tv], 8);
        $reverseOwnIds = array_map([self::class,'positive'], array_column($links,'old_local_id'));
        self::need(count(array_unique($reverseOwnIds)) === count($reverseOwnIds));
        $link = self::select($db, 'SELECT tv_id,snapshot_sha256,SHA2(snapshot_json,256) AS digest
            FROM local_tv_legacy_links WHERE old_local_id=?', [$own])[0] ?? null;
        $reverseTvId = $link ? self::positive($link['tv_id']) : null;
        $snapshotHashOk = $link ? $link['digest'] === $link['snapshot_sha256'] : null;
        // Preserve the actual resolver result (including a conflicting TV ID) without reading other profiles.
        $resolver = self::select($db, "SELECT l.id FROM local_tv_hotels l JOIN local_tv_legacy_links b ON b.tv_id=l.id
            WHERE b.old_local_id=? AND l.state<>'excluded'", [$own])[0] ?? null;
        $resolvedTvId = $resolver ? self::positive($resolver['id']) : null;
        $main = "https://static.tourvisor.ru/hotel_pics/main400/$tv.jpg";
        $facts = self::facts($db,$tv,$main);
        $profile = self::profile($db,$own,$main);
        $resolverOwnId = $legacyOwnId === $own && $profile && $profile['active'] && $profile['profileHashOk']
            && $profile['beforeSha256'] !== null ? $own : null;
        $conflict = $resolverOwnId !== $own || $aliasOwnId !== $own || $reverseOwnIds !== [$own]
            || $resolvedTvId !== $tv || $reverseTvId !== $tv || !$snapshotHashOk
            || empty($facts['catalog']['active']) || !$facts['local'] || $facts['local']['state'] === 'excluded';
        $sources = self::sources($db,$tv,$own,$profile,$conflict);
        $match = self::decisions($db,$tv,$conflict);
        return ['tvId'=>$tv,'ownId'=>$own] + $facts + compact('legacyOwnId','aliasOwnId','reverseOwnIds','reverseTvId',
            'snapshotHashOk','resolverOwnId','resolvedTvId','profile','sources','match','conflict');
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
            foreach (self::PAIRS as $tv=>$own) $rows[] = self::row($db, $tv, $own);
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

    /** These runtime files are evidence only. Never include, execute or install them. */
    private static function runtime(string $site): array
    {
        self::$phase = 'TOPOLOGY';
        $pins = [];
        foreach (self::RUNTIME as $file) {
            $path = $site.'/data/'.$file;
            clearstatcache(true, $path);
            self::need(!is_link($path));
            $pins[$file] = file_exists($path) ? self::digest(self::bytes($path)) : null;
        }
        return $pins;
    }

    /** The executor has already reserved this operation and verified the source bundle. */
    public static function cli(): void
    {
        $home = (string)getenv('HOME');
        $site = $home.'/www/anytoour.ru';
        $dir = $home.'/.anytoour-int-executor/'.self::OPERATION;
        $stage = $dir.'/source';
        $path = $dir.'/local-cover3-current-read.json';
        $control = (string)getenv('ANYTOUR_OPERATION_CONTROL_SHA');
        self::need($home !== '' && realpath($home) === $home && $site === getenv('ANYTOUR_SITE_ROOT')
            && $dir === getenv('ANYTOUR_OPERATION_OUTPUT_DIR') && realpath($dir) === $dir && realpath($site) === $site
            && __FILE__ === $stage.'/scripts/catalog/anytour_cover3_current_read.php'
            && getenv('ANYTOUR_OPERATION_ID') === self::OPERATION && getenv('ANYTOUR_OPERATION_RELEASE_SHA') === self::SOURCE
            && preg_match('/^[0-9a-f]{40}$/D',$control) === 1 && !file_exists($path) && !is_link($path));
        $reservation = json_decode(self::bytes($dir.'/reservation.json'), true, 8, JSON_THROW_ON_ERROR);
        self::need(($reservation['operation_id'] ?? null) === self::OPERATION
            && ($reservation['source_sha'] ?? null) === self::SOURCE && ($reservation['mode'] ?? null) === 'match-cover3-current-v1'
            && is_int($reservation['reserved_at'] ?? null) && $reservation['reserved_at'] > 0);
        self::need(!function_exists('v2_data_db') && !function_exists('v2_data_db_config')
            && !in_array($site.'/config.php',get_included_files(),true));
        $_SERVER['DOCUMENT_ROOT'] = $site;
        $protectedBefore = self::topology($site,$stage);
        $runtimeBefore = self::runtime($site);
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
        $runtimeAfter = self::runtime($site);
        self::need($protectedBefore === $protectedAfter && $runtimeBefore === $runtimeAfter);
        self::$phase = 'OUTPUT';
        $receipt = ['schemaVersion'=>1,'source'=>'anytour-cover3-current-read-v1','state'=>'completed_read_only',
            'operationId'=>self::OPERATION,'sourceSha'=>self::SOURCE,'controlSha'=>$control,'observedAt'=>time(),
            'databaseSha256Before'=>$before[0],'databaseSha256After'=>$after[0],
            'protectedBefore'=>$protectedBefore,'protectedAfter'=>$protectedAfter,
            'runtimeBefore'=>$runtimeBefore,'runtimeAfter'=>$runtimeAfter,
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

function anytour_cover3_current_read(PDO $db): array
{
    return AnyTourCover3CurrentRead::read($db);
}

if (realpath((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) {
    ini_set('display_errors','0');
    try {
        if ($argc !== 1) throw new RuntimeException('CLI_SCOPE');
        AnyTourCover3CurrentRead::cli();
    } catch (Throwable $e) {
        fwrite(STDERR,'LOCAL_COVER3_CURRENT_READ_FAILED_'.AnyTourCover3CurrentRead::failurePhase()."\n");
        exit(1);
    }
}
