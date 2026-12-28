<?php
/** Independent local evidence for the two Mangrove Bay keys. No identity decision or supplier I/O. */
declare(strict_types=1);

final class AnyTourTv19MatchEvidence
{
    private const TABLES = ['catalog_hotels','catalog_hotel_details','local_tv_hotels','local_tv_legacy_links',
        'anytour_hotel_sources','anytour_hotels','andromeda_hotel_identities','anex_hotel_decisions',
        'anex_hotel_search_mappings','anex_review_pair_exclusions'];

    private static function check(bool $valid): void
    {
        if (!$valid) throw new RuntimeException('TV19_MATCH_GUARD');
    }

    private static function rows(PDO $db, string $sql, array $args, int $max = 1): array
    {
        $stmt = $db->prepare($sql.' LIMIT '.($max + 1));
        self::check($stmt->execute($args));
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        self::check(count($rows) <= $max);
        return $rows;
    }

    private static function schema(PDO $db): void
    {
        $marks = implode(',',array_fill(0,count(self::TABLES),'?'));
        $rows = self::rows($db,"SELECT TABLE_NAME FROM information_schema.TABLES
            WHERE CAST(TABLE_SCHEMA AS BINARY)=CAST(DATABASE() AS BINARY) AND TABLE_NAME IN ($marks)
            AND TABLE_TYPE='BASE TABLE' AND ENGINE='InnoDB'",self::TABLES,count(self::TABLES));
        self::check(!array_diff(self::TABLES,array_column($rows,'TABLE_NAME')));
    }

    private static function id(mixed $value): int
    {
        $id = (int)$value;
        self::check($id > 0 && (string)$id === (string)$value);
        return $id;
    }

    private static function date(?string $value): ?string
    {
        if ($value === null) return null;
        $date = DateTimeImmutable::createFromFormat('!Y-m-d H:i:s',$value,new DateTimeZone('UTC'));
        self::check($date !== false && $date->format('Y-m-d H:i:s') === $value);
        return $value;
    }

    private static function sha(string $bytes): string { return hash('sha256',$bytes); }

    private static function status(string $s): int
    {
        return match ($s) { 'accepted'=>1, 'rejected'=>2, default=>0 };
    }

    private static function target(PDO $db, int $tv, int $own, bool &$conflict): array
    {
        $hotel = self::rows($db,'SELECT is_active,revision,profile_sha256,SHA2(profile_json,256) digest
            FROM anytour_hotels WHERE id=?',[$own])[0] ?? null;
        $link = self::rows($db,'SELECT tv_id,migrated_at,snapshot_sha256,SHA2(snapshot_json,256) digest
            FROM local_tv_legacy_links WHERE old_local_id=?',[$own])[0] ?? null;
        $active = $hotel ? (int)$hotel['is_active'] === 1 : null;
        $profileOk = $hotel ? $hotel['profile_sha256'] === $hotel['digest'] : null;
        $reverse = $link ? self::id($link['tv_id']) : null;
        $snapshotOk = $link ? $link['snapshot_sha256'] === $link['digest'] : null;
        if (!$active || !$profileOk || !$snapshotOk || $reverse !== $tv) $conflict = true;
        $rows = self::rows($db,"SELECT namespace,external_key,acquired_via,first_seen_at,last_seen_at,
            source_sha256,SHA2(source_json,256) digest,CASE WHEN namespace='anytour_local_id'
            AND OCTET_LENGTH(source_json)<=8192 THEN source_json END alias_bytes FROM anytour_hotel_sources
            WHERE anytour_hotel_id=? ORDER BY namespace,external_key",[$own],32);
        $legacy = null;
        foreach ($rows as $s) {
            if ($s['namespace']==='legacy_catalog' && $s['external_key']===(string)$tv) $legacy=$s['digest'];
        }
        $sources = [];
        foreach ($rows as $s) {
            $type = match ($s['namespace']) { 'legacy_catalog'=>1, 'anytour_local_id'=>2, default=>0 };
            $same = $type !== 0 && $s['external_key'] === (string)$tv;
            $ok = $s['digest'] === $s['source_sha256'];
            $aliasOk = null;
            if ($type === 2) {
                $alias = json_decode($s['alias_bytes'] ?? '',true,16);
                $aliasOk = $ok && $same && $legacy !== null && $s['acquired_via']==='canonical_local_alias_v1'
                    && is_array($alias) && count($alias)===5 && ($alias['schema_version'] ?? null)===1
                    && ($alias['accepted_local_hotel_id'] ?? null)===$tv && ($alias['canonical_hotel_id'] ?? null)===$own
                    && ($alias['derived_from_namespace'] ?? null)==='legacy_catalog'
                    && ($alias['derived_from_source_sha256'] ?? null)===$legacy;
            }
            if (!$ok || ($type && !$same) || $aliasOk===false) $conflict=true;
            $sources[] = [$type,self::sha($s['namespace']),self::sha($s['external_key']),$same,$ok,$aliasOk,
                self::date($s['first_seen_at']),self::date($s['last_seen_at'])];
        }
        return [$own,$active,$hotel ? self::id($hotel['revision']) : null,$profileOk,$reverse,$snapshotOk,
            self::date($link['migrated_at'] ?? null),$sources];
    }

    private static function row(PDO $db, int $tvId): array
    {
        $h = self::rows($db,'SELECT name,is_active,first_seen_at,last_seen_at FROM catalog_hotels WHERE id=?',[$tvId])[0] ?? null;
        $catalog = !$h ? null : [(int)$h['is_active']===1,self::sha($h['name']),self::date($h['first_seen_at']),self::date($h['last_seen_at'])];
        $l = self::rows($db,"SELECT state,manual_json<>'{}' has_manual,revision,first_seen_at,last_seen_at,source_fetched_at
            FROM local_tv_hotels WHERE id=?",[$tvId])[0] ?? null;
        $local = !$l ? null : [$l['state']==='excluded',(bool)$l['has_manual'],self::id($l['revision']),
            self::date($l['first_seen_at']),self::date($l['last_seen_at']),self::date($l['source_fetched_at'])];
        $fetchedAt = self::date(self::rows($db,'SELECT fetched_at FROM catalog_hotel_details WHERE hotel_id=?',[$tvId])[0]['fetched_at'] ?? null);
        $rows = self::rows($db,"SELECT namespace,anytour_hotel_id FROM anytour_hotel_sources
            WHERE namespace IN ('legacy_catalog','anytour_local_id') AND external_key=?",[(string)$tvId],2);
        $refs = array_column($rows,'anytour_hotel_id','namespace');
        self::check(count($rows)===count($refs));
        $legacyOwnId = isset($refs['legacy_catalog']) ? self::id($refs['legacy_catalog']) : null;
        $aliasOwnId = isset($refs['anytour_local_id']) ? self::id($refs['anytour_local_id']) : null;
        $links = self::rows($db,'SELECT old_local_id FROM local_tv_legacy_links WHERE tv_id=? ORDER BY old_local_id',[$tvId],8);
        $reverseOwnIds = array_map([self::class,'id'],array_column($links,'old_local_id'));
        $owners = array_unique(array_filter([$legacyOwnId,$aliasOwnId,...$reverseOwnIds]));
        sort($owners,SORT_NUMERIC);
        self::check(count($owners)<=8);
        $conflict = $owners !== [] && (!$local || $local[0] || !$catalog || !$catalog[0] || count($owners)!==1
            || !$legacyOwnId || $legacyOwnId!==$aliasOwnId || $reverseOwnIds!==[$legacyOwnId]);
        $targets = $identities = $decisions = $mappings = $exclusions = [];
        foreach ($owners as $own) $targets[] = self::target($db,$tvId,$own,$conflict);
        foreach (self::rows($db,'SELECT supplier_namespace,external_hotel_id,decision_status FROM andromeda_hotel_identities
            WHERE local_hotel_id=? ORDER BY supplier_namespace,external_hotel_id',[$tvId],32) as $r) {
            $identities[] = [self::sha($r['supplier_namespace']),self::sha((string)$r['external_hotel_id']),self::status($r['decision_status'])];
        }
        foreach (self::rows($db,'SELECT anex_hotel_id,decision_status FROM anex_hotel_decisions
            WHERE catalog_hotel_id=? ORDER BY anex_hotel_id',[$tvId],32) as $r) {
            $decisions[] = [self::sha((string)$r['anex_hotel_id']),self::status($r['decision_status'])];
        }
        foreach (self::rows($db,'SELECT anex_hotel_id FROM anex_review_pair_exclusions
            WHERE catalog_hotel_id=? ORDER BY anex_hotel_id',[$tvId],32) as $r) {
            $exclusions[] = self::sha((string)$r['anex_hotel_id']);
        }
        foreach (self::rows($db,'SELECT m.anex_hotel_id,m.enabled,d.anex_hotel_id manual_key,
            d.catalog_hotel_id manual_target,d.decision_status FROM anex_hotel_search_mappings m
            LEFT JOIN anex_hotel_decisions d ON d.anex_hotel_id=m.anex_hotel_id
            WHERE m.catalog_hotel_id=? ORDER BY m.anex_hotel_id',[$tvId],32) as $r) {
            $key = self::sha((string)$r['anex_hotel_id']);
            $other = $r['manual_key']!==null && (int)$r['manual_target']!==$tvId;
            if ($other || ($r['enabled'] && ($r['decision_status']==='rejected' || in_array($key,$exclusions,true)))) $conflict=true;
            $mappings[] = [$key,(bool)$r['enabled'],$other];
        }
        return compact('tvId','catalog','local','fetchedAt','legacyOwnId','aliasOwnId','reverseOwnIds','targets',
            'identities','decisions','mappings','exclusions','conflict');
    }

    public static function read(PDO $db): array
    {
        self::check(PHP_SAPI==='cli' && !$db->inTransaction() && $db->getAttribute(PDO::ATTR_DRIVER_NAME)==='mysql'
            && $db->getAttribute(PDO::ATTR_ERRMODE)===PDO::ERRMODE_EXCEPTION);
        $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $db->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
        try {
            self::check($db->inTransaction());
            self::schema($db);
            $result = [self::row($db,167580),self::row($db,78106)];
            self::schema($db);
            self::check($db->inTransaction());
            return $result;
        } finally {
            if ($db->inTransaction()) $db->rollBack();
        }
    }
}
