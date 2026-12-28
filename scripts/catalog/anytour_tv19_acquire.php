<?php
/** One LOCAL acquisition from the verified Search3 gaps. Never materializes a canonical link. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

final class AnyTourTv19
{
    public const OPERATION = 'int-andromeda-local-tv19-neos-20261228-v1';
    public const REMAINING = 'int-andromeda-local-tv11-remaining-20261228-v1';
    public const REMAINING_IDS = [4235327,4267844,4274384,4363076,4363097,4363394,4364867,4364870,4364891,4393382,4394045];
    public const PARENT_SHA = 'ce3c83ab2d983527f397727aee07cbafeaa5c70125f93a6c0918fac34d223b08';
    public const TAIL = 'int-andromeda-local-tv8-tail-20261228-v1';
    public const TAIL_IDS = [4363076,4363097,4363394,4364867,4364870,4364891,4393382,4394045];
    public const TAIL_PARENT_SHA = '6351e4110cd8523f76090c5aa6bdadb3f0133f1f79887826b199eff4c5dd177a';
    public const SOURCE = '1a664d9d8e100af79731ce352238cee0931345e9';
    public const DATABASE = '4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d';
    // From 52397546113, in request order. TV4307 was complete.
    // State, revision, retained source, details status, catalog name, discovery digest.
    public const SCOPE = [
        167580=>['pending',1,null,null,'0a402ca5dc476a47823e04a0f9e888af5cb4929e9642a7e6580815f4df0b66b3','ee8b26fe6f6c46dc8859a6b627e4573637bb562b0fd5b74516d97794e5eae91a'],
        33516=>['pending',1,null,null,'bcd9e973ce8001959c5b0185040eb7af1ddeabaf5a4daff0fd2553d675bfe851','92801c4e2951e22203255b961be7db28b9c8f66df82776aeb159ec713173f4cd'],
        126759=>['ready',2,'efb207bae2ea796a38ef38f9d59bb220fd6edfdae5da01ee532e68eb5a00e043','success','e6dcb8df0caf904589ff9fc8d34a323ab7b2c4ec8804196127ff22b0fbb1d00e','4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        141602=>['ready',2,'4633b8a69adfbc70d1f55346c25d5547c5e63ff56a7ee22866c8d053529c91a1','success','3d1fbccdc25ae284e12d4b44e77ea46d85e69dd9b425035c4aa9f6257c58f8df','4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        28257=>['ready',2,'78f5de197ba0c087d80a8cee190638406cc5ad1863be8c81ee1a18e5b73c8cd2','success','412040b1df9977c6d896454231f4109c4fdb8628a33ef3af9eb041f863bc0d8a','4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        4363124=>['pending',1,null,null,null,'e1bddb4d1c6576e2b90546639088bf33c0477a15ea47db826d3c5469bc9e1858'],
        58634=>['retry',1,null,'not_found',null,'4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        4212056=>['pending',1,null,'not_found',null,'4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        4235327=>['pending',1,null,'not_found',null,'4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        4267844=>['pending',1,null,'not_found',null,'4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        4274384=>['pending',1,null,'not_found',null,'4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        4363076=>['pending',1,null,'not_found',null,'4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        4363097=>['pending',1,null,'not_found',null,'4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        4363394=>['pending',1,null,'not_found',null,'4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        4364867=>['pending',1,null,'not_found',null,'4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        4364870=>['pending',1,null,'not_found',null,'4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        4364891=>['pending',1,null,'not_found',null,'4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        4393382=>['pending',1,null,'not_found',null,'4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
        4394045=>['pending',1,null,'not_found',null,'4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
    ];
    private static string $phase = 'scope';

    public static function phase(): string { return self::$phase; }

    private static function need(bool $ok): void
    {
        if (!$ok) throw new RuntimeException('LOCAL scope or readback mismatch');
    }

    private static function one(PDO $db, string $sql, int|string $key): ?array
    {
        $q = $db->prepare($sql);
        $q->execute([$key]);
        return $q->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    private static function store(string $file, array $data): string
    {
        $bytes = json_encode($data,JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)."\n";
        $fp = fopen($file,'xb');
        self::need($fp !== false);
        try {
            self::need(fwrite($fp,$bytes) === strlen($bytes) && fflush($fp) && fsync($fp));
        } finally { fclose($fp); }
        self::need(file_get_contents($file) === $bytes);
        return $bytes;
    }

    private static function plan(PDO $db, int $id): array
    {
        $local = self::one($db,'SELECT * FROM local_tv_hotels WHERE id=?',$id);
        $catalog = self::one($db,'SELECT name,country_id,region_id,is_active FROM catalog_hotels WHERE id=?',$id);
        $cache = self::one($db,'SELECT status,fetched_at,source_hash,SHA2(raw_json,256) digest
            FROM catalog_hotel_details WHERE hotel_id=?',$id);
        $hold = 'changed_hold';
        if (!$local || $local['manual_json'] !== '{}' || ($catalog && (int)$catalog['is_active'] !== 1)
            || [$local['state'],(int)$local['revision'],$local['source_sha256'],$cache['status'] ?? null,
                $catalog ? hash('sha256',$catalog['name']) : null,hash('sha256',$local['discovery_json'])] !== self::SCOPE[$id]
            || ($local['source_json'] === null ? null : hash('sha256',$local['source_json'])) !== $local['source_sha256']
            || ($cache['source_hash'] ?? null) !== $local['source_sha256'] || ($cache['digest'] ?? null) !== $local['source_sha256']
            || self::one($db,"SELECT 1 FROM anytour_hotel_sources WHERE namespace IN ('legacy_catalog','anytour_local_id')
                AND external_key=? LIMIT 1",(string)$id)
            || self::one($db,'SELECT 1 FROM local_tv_legacy_links WHERE tv_id=? LIMIT 1',$id)) {
            return compact('hold');
        }
        $hold = null;
        if (($cache['status'] ?? '') === 'not_found' && (!$cache['fetched_at']
            || $local['last_seen_at'] <= $cache['fetched_at']
            || ($id === 58634 && $local['last_seen_at'] < '2026-10-11 00:00:00'))) {
            $hold = 'no_new_observation';
        } elseif ($local['next_attempt_at'] !== null && $local['next_attempt_at'] > gmdate('Y-m-d H:i:s')) {
            $hold = 'cooldown';
        }
        return compact('local','catalog','cache','hold');
    }

    private static function ids(bool $followup, bool $tail): array
    {
        $all = array_keys(self::SCOPE);
        if (!$followup && !$tail) return $all;
        self::need(!($followup && $tail) && self::REMAINING_IDS === array_slice($all,8) && count(self::REMAINING_IDS) === 11);
        if ($followup) return self::REMAINING_IDS;
        self::need(self::TAIL_IDS === array_slice(self::REMAINING_IDS,3) && count(self::TAIL_IDS) === 8);
        return self::TAIL_IDS;
    }

    private static function verifyParent(string $parent, string $sha, array $ids): void
    {
        $result = $parent.'/result.json';
        clearstatcache(true);
        self::need(realpath($parent) === $parent && is_file($result) && !is_link($result)
            && stat($result)['nlink'] === 1 && (fileperms($result) & 0777) === 0600
            && filesize($result) <= 131072 && hash_file('sha256',$result) === $sha);
        foreach ($ids as $id) {
            foreach (['started','response','result'] as $suffix) {
                $marker = $parent.'/'.$id.'-'.$suffix.'.json';
                self::need(!file_exists($marker) && !is_link($marker));
            }
        }
    }

    /** Fetching, validation, COMMIT and post-commit failures are deliberately separate. */
    public static function run(PDO $db, string $dir, callable $fetch, bool $followup = false, bool $tail = false): array
    {
        self::$phase = 'lock';
        self::need(!$db->inTransaction() && (int)$db->query("SELECT GET_LOCK('anytour-local-tv-daily',0)")->fetchColumn() === 1);
        try {
            $deadline = hrtime(true) + 600_000_000_000;
            $errors = 0;
            $attempted = 0;
            $stop = null;
            $rows = [];
            $reader = new LocalTvCatalogV1($db);
            self::$phase = 'plan';
            $plan = [];
            $ids = self::ids($followup,$tail);
            foreach ($ids as $id) $plan[$id] = self::plan($db,$id);
            self::store($dir.'/before.json',$plan);
            foreach ($plan as $id=>$p) {
                self::$phase = 'preflight';
                $row = ['id'=>$id,'outcome'=>$p['hold'],'attempted'=>false,'fields'=>[],'revision'=>null,
                    'lastSeen'=>$p['local']['last_seen_at'] ?? null,'previousFetch'=>$p['cache']['fetched_at'] ?? null,
                    'rawSha'=>null,'images'=>null,'description'=>null,'readback'=>false];
                if (!$stop && hrtime(true) >= $deadline) $stop = 'deadline';
                if ($stop) $row['outcome'] = 'deferred';
                if (!$row['outcome'] && self::plan($db,$id) !== $p) $row['outcome'] = 'changed_hold';
                if ($row['outcome']) { $rows[] = $row; continue; }

                self::$phase = 'acquire';
                self::need($attempted < count($ids));
                self::store($dir.'/'.$id.'-started.json',['id'=>$id,'started'=>time(),'attempt'=>++$attempted]);
                $row['attempted'] = true;
                try {
                    $payload = $fetch($id);
                } catch (RuntimeException $e) {
                    if (preg_match('/^Tourvisor HTTP ([1-5][0-9]{2}) after 1 attempt\(s\)$/D',$e->getMessage(),$m)) {
                        $row['outcome'] = 'http_'.$m[1];
                        if (in_array($m[1],['401','403','429'],true)) $stop = 'provider_stop';
                    } elseif (str_starts_with($e->getMessage(),'Tourvisor connection error after 1 attempts:')
                            || $e->getMessage() === 'Invalid Tourvisor JSON response') {
                        $row['outcome'] = 'source_error';
                    } else { throw $e; }
                }
                if ($row['outcome'] === null) {
                    self::$phase = 'response';
                    self::store($dir.'/'.$id.'-response.json',$payload);
                    $hotel = array_is_list($payload) ? (count($payload) === 1 ? $payload[0] : null) : $payload;
                    if (!is_array($hotel) || !in_array($hotel['id'] ?? null,[$id,(string)$id],true)
                        || !is_string($hotel['name'] ?? null) || trim($hotel['name']) === ''
                        || v2_hotel_detail_is_generic_product_name($hotel['name'])
                        || strlen(LocalTvCatalogV1::json($hotel)) > 1048576) {
                        $row['outcome'] = 'identity_hold';
                    } else {
                        $row['rawSha'] = hash('sha256',LocalTvCatalogV1::json($hotel));
                        $row['images'] = count(LocalTvCatalogV1::normalize($hotel,$id)['content']['images']);
                        $row['description'] = !empty(v2_hotel_detail_text($hotel['common']['description'] ?? null));
                        self::$phase = 'write';
                        $saved = AnyTourTv19Facts::save($db,$id,$hotel,$p['local'],$p['catalog'],$p['cache'],gmdate('Y-m-d H:i:s'));
                        $row = array_replace($row,$saved);
                    }
                }
                self::$phase = 'record';
                self::store($dir.'/'.$id.'-result.json',$row);
                $errors = in_array($row['outcome'],['updated','unchanged'],true) ? 0 : $errors+1;
                if ($errors >= 3) $stop ??= 'three_errors';
                $rows[] = $row;
            }
            self::$phase = 'readback';
            $writes = 0;
            foreach ($rows as &$row) {
                if ($row['outcome'] !== 'updated') continue;
                $id = $row['id'];
                $dbRow = self::one($db,'SELECT * FROM local_tv_hotels WHERE id=?',$id);
                $dto = $reader->read([$id])['items'][0] ?? null;
                self::need($dto && $dto['id'] === $id && $dto['revision'] === $row['revision']
                    && $dto['detailsAvailable'] && $dbRow['source_sha256'] === $row['rawSha']
                    && hash('sha256',$dbRow['source_json']) === $row['rawSha']);
                $content = json_decode($dbRow['content_json'],true,512,JSON_THROW_ON_ERROR);
                foreach ($row['fields'] as $field) self::need(isset($content[$field]) && $content[$field] === ($dto[$field] ?? null));
                $row['readback'] = true;
                ++$writes;
            }
            unset($row);
            if (!$followup) return compact('attempted','writes','stop','rows');

            // A missing details endpoint does not invalidate separately retained
            // observations. Never retry HTTP, mark details ready, or move last_seen.
            self::$phase = 'discovery';
            $discovery = [];
            foreach ($rows as $item) {
                if (!in_array($item['outcome'],['http_404','deferred'],true)) continue;
                $id = $item['id'];
                $p = $plan[$id];
                if ($p['hold'] !== null) {
                    $result = ['id'=>$id,'status'=>'changed_hold','name'=>null,'regionId'=>null,
                        'observed'=>null,'proof'=>null,'revision'=>null];
                } else {
                    $result = AnyTourTv11Observed::recover($db,$id,$p['local'],$p['cache'],$dir);
                }
                $discovery[] = $result;
                if ($result['status'] === 'recovered') ++$writes;
            }
            return compact('attempted','writes','stop','rows','discovery');
        } finally {
            $db->query("SELECT RELEASE_LOCK('anytour-local-tv-daily')")->fetchColumn();
        }
    }

    private static function binding(PDO $db): string
    {
        $identity = $db->query('SELECT DATABASE() AS dbname, @@server_uuid AS uuid, CURRENT_USER() AS account,
            CURRENT_ROLE() AS roles')->fetch(PDO::FETCH_ASSOC);
        self::need(!$db->inTransaction() && $db->getAttribute(PDO::ATTR_ERRMODE) === PDO::ERRMODE_EXCEPTION
            && hash('sha256',json_encode(['database'=>$identity['dbname'],'serverUuid'=>$identity['uuid']],
                JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)) === self::DATABASE);
        return hash('sha256',json_encode($identity,JSON_THROW_ON_ERROR));
    }

    public static function cli(): void
    {
        umask(0077);
        $home = getenv('HOME');
        $operation = getenv('LOCAL_TV_OPERATION');
        self::need(in_array($operation,[self::OPERATION,self::REMAINING,self::TAIL],true));
        $followup = $operation === self::REMAINING;
        $tail = $operation === self::TAIL;
        $ids = self::ids($followup,$tail);
        $dir = $home.'/.anytoour-int-executor/'.$operation;
        $site = $home.'/www/anytoour.ru';
        $stage = $dir.'/source';
        $control = getenv('LOCAL_TV19_CONTROL');
        self::need($home && realpath($dir) === $dir && realpath($site) === $site
            && __FILE__ === $stage.'/scripts/catalog/anytour_tv19_acquire.php'
            && preg_match('/^[0-9a-f]{40}$/D',$control) === 1 && count(self::SCOPE) === 19
            && !file_exists($stage.'/v2/config.php') && !is_link($stage.'/v2/config.php'));
        $reservation = json_decode(file_get_contents($dir.'/reservation.json'),true,8,JSON_THROW_ON_ERROR);
        self::need($reservation['operation_id'] === $operation && $reservation['source_sha'] === self::SOURCE
            && $reservation['mode'] === 'local-tv-content-v1' && time()-$reservation['reserved_at'] < 120);
        self::$phase = 'parent';
        if ($followup || $tail) self::verifyParent(dirname($dir).'/'.self::OPERATION,self::PARENT_SHA,$ids);
        if ($tail) self::verifyParent(dirname($dir).'/'.self::REMAINING,self::TAIL_PARENT_SHA,$ids);
        self::$phase = 'connect';
        $_SERVER['DOCUMENT_ROOT'] = $site;
        require $site.'/data/db-v1.php';
        $db = v2_data_db();
        self::need(in_array($site.'/config.php',get_included_files(),true));
        require $stage.'/v2/data/tourvisor-client-v1.php';
        require $stage.'/v2/data/local-tv-catalog-v1.php';
        if ($followup) {
            require __DIR__.'/anytour_tv11_native_read.php';
            require __DIR__.'/anytour_tv11_observed.php';
        } elseif (!$tail) {
            require __DIR__.'/anytour_tv19_match_evidence.php';
        }
        require __DIR__.'/anytour_tv19_facts.php';
        self::$phase = 'identity';
        $binding = self::binding($db);
        self::need($db->query("SELECT ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()
            AND TABLE_NAME='local_tv_hotels'")->fetchColumn() === 'InnoDB'
            && !$db->query("SELECT 1 FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE()
                AND EVENT_OBJECT_TABLE='local_tv_hotels'")->fetchColumn());
        self::$phase = 'match';
        $evidence = match ($operation) {
            self::TAIL => ['parentSha'=>self::TAIL_PARENT_SHA],
            self::REMAINING => ['native'=>AnyTourTv11NativeRead::read($db),'parentSha'=>self::PARENT_SHA],
            self::OPERATION => ['pair'=>AnyTourTv19MatchEvidence::read($db)],
        };
        self::$phase = 'provider';
        self::need(v2_data_tv_max_attempts() === 1 && v2_data_tv_http_attempt_count() === 0
            && function_exists('mb_strtolower') && function_exists('mb_strlen')
            && function_exists('curl_init') && v2_data_tourvisor_token() !== '');
        $data = self::run($db,$dir,static function(int $id) use ($ids): array {
            static $previous = 0;
            self::need(v2_data_tv_max_attempts() === 1 && v2_data_tv_http_attempt_count() < count($ids)
                && in_array($id,$ids,true));
            $remaining = $previous + 600_000_000 - hrtime(true);
            if ($remaining > 0) usleep((int)ceil($remaining/1000));
            $previous = hrtime(true);
            return v2_data_tv_get('/hotels/'.$id);
        },$followup,$tail);
        self::need($data['attempted'] === v2_data_tv_http_attempt_count());
        $data += $evidence;
        self::need(self::binding($db) === $binding);
        self::$phase = 'receipt';
        $data += ['operation'=>$operation,'source'=>self::SOURCE,'control'=>$control,
            'database'=>self::DATABASE,'observed'=>time()];
        $receipt = match ($operation) {
            self::TAIL => '/tv8.json', self::REMAINING => '/tv11.json', self::OPERATION => '/tv19.json',
        };
        echo self::store($dir.$receipt,$data);
    }
}

if (realpath((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) {
    ini_set('display_errors','0');
    try {
        if ($argc !== 1) throw new RuntimeException('scope');
        AnyTourTv19::cli();
    } catch (Throwable $e) {
        fwrite(STDERR,"TV19_FAILED_".AnyTourTv19::phase()."\n");
        exit(1);
    }
}
