<?php
/** Recover a blank LOCAL discovery from exact retained observations. No supplier, media or alias access. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

final class AnyTourTv11Observed
{
    private const IDS = [4235327,4267844,4274384,4363076,4363097,4363394,4364867,4364870,4364891,4393382,4394045];

    private static function label(string $text, int $max): bool
    {
        return mb_strlen($text) <= $max && LocalTvCatalogV1::text($text) === $text
            && preg_match('~\A[\p{L}\p{N}][\p{L}\p{M}\p{N} \x27’&.,()\-–+]*\z~uD',$text) === 1
            && preg_match('~\p{L}~u',$text) === 1
            && !preg_match('~\d{7}|www\.|\.[a-z]{2,}\b|\b(?:https?|unknown|null|n/a)\b~iu',$text)
            && !v2_hotel_detail_is_generic_product_name($text);
    }

    private static function fetch(PDO $db, string $sql, int|string $id): ?array
    {
        $q = $db->prepare($sql);
        $q->execute([$id]);
        return $q->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    /** The two fingerprints follow the original writers. Never read a user or provider reference into PHP. */
    private static function evidence(PDO $db, int $id): ?array
    {
        $operators = 'tour_operator_identity_observations';
        $hot = 'hot_tours_current';
        $tables = $db->query("SELECT TABLE_NAME,ENGINE FROM information_schema.TABLES
            WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('tour_operator_identity_observations','hot_tours_current')")
            ->fetchAll(PDO::FETCH_KEY_PAIR);
        if (!$tables || array_diff(array_values($tables),['InnoDB'])) return null;
        $queries = [];
        if (isset($tables[$operators])) {
            // A pre-v2 store cannot attest to absence of native-ID conflicts.
            if (!$db->query("SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE()
                AND TABLE_NAME='tour_operator_identity_observations' AND COLUMN_NAME='native_id_conflict'")->fetchColumn()) return null;
            $queries[$operators] = "SELECT country_id,hotel_name,region_id,region_name,last_seen_at AS seen,
                fingerprint AS evidence_hash, (operator_id>0 AND native_id_conflict=0 AND first_seen_at<=last_seen_at
                AND observation_count>0 AND BINARY fingerprint=SHA2(CONCAT_WS('|','tourvisor',hotel_id,operator_id),256)) AS verified
                FROM tour_operator_identity_observations WHERE hotel_id=? AND search_id>0
                AND source IN ('user_search','scheduled_monitor','hot_tours') ORDER BY operator_id";
        }
        if (isset($tables[$hot])) {
            $queries[$hot] = "SELECT country_id,hotel_name,region_id,region_name,fetched_at AS seen,
                snapshot_key AS evidence_hash, (departure_id>0 AND nights>0 AND LENGTH(tour_id)>0 AND BINARY snapshot_key=
                SHA2(CONCAT_WS('|',departure_id,country_id,hotel_id,tour_id,departure_date,nights,currency),256)) AS verified
                FROM hot_tours_current WHERE hotel_id=? ORDER BY snapshot_key";
        }
        $rows = [];
        foreach ($queries as $source=>$sql) {
            $q = $db->prepare($sql.' LIMIT 65 LOCK IN SHARE MODE');
            $q->execute([$id]);
            $batch = $q->fetchAll(PDO::FETCH_ASSOC);
            if (count($batch)>64) return null;
            foreach ($batch as $row) $rows[] = ['source'=>$source]+$row;
        }
        return $rows;
    }

    private static function proof(string $dir, int $id, array $rows, array $identity): string
    {
        if (realpath($dir) !== $dir || !is_dir($dir) || is_link($dir)) throw new RuntimeException('tv11_proof_dir');
        $file = $dir.'/'.$id.'-observed.json';
        $bytes = LocalTvCatalogV1::json(['id'=>$id,'identity'=>$identity,'observations'=>$rows])."\n";
        $mask = umask(0077);
        try { $h = fopen($file,'xb'); } finally { umask($mask); }
        if (!$h) throw new RuntimeException('tv11_proof_create');
        try {
            if (fwrite($h,$bytes)!==strlen($bytes) || !fflush($h) || !fsync($h)) throw new RuntimeException('tv11_proof_write');
        } finally { fclose($h); }
        if (file_get_contents($file)!==$bytes || (fileperms($file)&0777)!==0600) throw new RuntimeException('tv11_proof_verify');
        return hash('sha256',$bytes);
    }

    public static function recover(PDO $db, int $id, array $before, ?array $cache, string $dir): array
    {
        $stop = static fn(string $status): array => ['id'=>$id,'status'=>$status,'name'=>null,'regionId'=>null,
            'observed'=>null,'proof'=>null,'revision'=>null];
        if (!in_array($id,self::IDS,true) || $db->inTransaction() || $db->getAttribute(PDO::ATTR_DRIVER_NAME)!=='mysql'
            || $db->getAttribute(PDO::ATTR_ERRMODE)!==PDO::ERRMODE_EXCEPTION
            || (int)$db->query("SELECT IS_USED_LOCK('anytour-local-tv-daily')=CONNECTION_ID()")->fetchColumn()!==1)
            throw new RuntimeException('tv11_observation_scope');
        $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $db->beginTransaction();
        try {
            if (self::fetch($db,'SELECT * FROM local_tv_hotels WHERE id=? FOR UPDATE',$id)!==$before
                || $before['state']!=='pending' || (int)$before['revision']!==1 || $before['manual_json']!=='{}'
                || $before['content_json']!=='{}' || $before['discovery_json']!=='[]'
                || $before['source_json']!==null || $before['source_sha256']!==null || $before['source_fetched_at']!==null
                || self::fetch($db,'SELECT 1 FROM catalog_hotels WHERE id=? FOR UPDATE',$id)
                || self::fetch($db,"SELECT 1 FROM anytour_hotel_sources WHERE namespace IN ('legacy_catalog','anytour_local_id')
                    AND external_key=? LIMIT 1 FOR UPDATE",(string)$id)
                || self::fetch($db,'SELECT 1 FROM local_tv_legacy_links WHERE tv_id=? LIMIT 1 FOR UPDATE',$id)
                || self::fetch($db,'SELECT status,fetched_at,source_hash,SHA2(raw_json,256) digest
                    FROM catalog_hotel_details WHERE hotel_id=? FOR UPDATE',$id)!==$cache
                || ($cache['status'] ?? null)!=='not_found' || !$cache['fetched_at']
                || $cache['digest']!==null || $cache['source_hash']!==null || $cache['fetched_at']>=$before['last_seen_at'])
                return $stop('changed_hold');

            try {
                $rows = self::evidence($db,$id);
            } catch (PDOException $e) {
                // Optional evidence may be absent. Never hide a write or commit failure.
                if (!in_array((int)($e->errorInfo[1] ?? 0),[1054,1142,1146,1176,1412],true)) throw $e;
                return $stop('unavailable');
            }
            if (!$rows) return $stop('unavailable');
            $name = $regionId = $region = $observed = null;
            foreach ($rows as $row) {
                if ((int)$row['verified']!==1 || (int)$row['country_id']!==2
                    || !preg_match('/^[0-9a-f]{64}$/D',(string)$row['evidence_hash'])
                    || $row['seen']<$before['first_seen_at'] || $row['seen']>$before['last_seen_at'])
                    return $stop('conflict');
                $key = (int)$row['region_id'];
                $label = (string)$row['region_name'];
                if ($key>0) {
                    if ($regionId!==null && $key!==$regionId) return $stop('conflict');
                    $regionId = $key;
                    if ($label!=='') {
                        if (!self::label($label,180) || ($region!==null && $label!==$region)) return $stop('conflict');
                        $region = $label;
                    }
                } elseif ($label!=='') return $stop('conflict');
                $candidate = (string)$row['hotel_name'];
                if ($candidate==='') continue;
                if (!self::label($candidate,255) || ($name!==null && $candidate!==$name)) return $stop('conflict');
                $name = $candidate;
                $observed = max($observed,$row['seen']);
            }
            if ($name===null || $observed!==$before['last_seen_at']) return $stop('unavailable');
            $identity = ['name'=>$name,'country'=>['id'=>2,'name'=>'Таиланд']];
            if ($region!==null) $identity['region'] = ['id'=>$regionId,'name'=>$region,'countryId'=>2];
            else $regionId = null;
            $revision = (int)$before['revision']+1;
            $proof = self::proof($dir,$id,$rows,$identity);
            $expected = array_replace($before,['discovery_json'=>LocalTvCatalogV1::json($identity),'revision'=>$revision]);
            $q = $db->prepare('UPDATE local_tv_hotels SET discovery_json=?,revision=revision+1 WHERE id=? AND revision=?');
            $q->execute([$expected['discovery_json'],$id,$before['revision']]);
            if ($q->rowCount()!==1 || self::fetch($db,'SELECT * FROM local_tv_hotels WHERE id=? FOR UPDATE',$id)!==$expected)
                throw new RuntimeException('tv11_observed_precommit');
            if (!$db->commit()) throw new RuntimeException('tv11_observed_commit_unknown');
        } finally {
            if ($db->inTransaction()) $db->rollBack();
        }
        $dto = (new LocalTvCatalogV1($db))->read([$id])['items'][0] ?? null;
        if (self::fetch($db,'SELECT * FROM local_tv_hotels WHERE id=?',$id)!==$expected || !$dto
            || $dto['id']!==$id || $dto['revision']!==$revision || $dto['name']!==$name || $dto['detailsAvailable']
            || $dto['country']!==$identity['country'] || ($dto['region'] ?? null)!==($identity['region'] ?? null))
            throw new RuntimeException('tv11_observed_readback_unknown');
        return ['id'=>$id,'status'=>'recovered','name'=>$name,'regionId'=>$regionId,'observed'=>$observed,
            'proof'=>$proof,'revision'=>$revision];
    }
}
