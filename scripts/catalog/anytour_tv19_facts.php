<?php
/** One LOCAL facts-only projection. Raw supplier content stays private. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

final class AnyTourTv19Facts
{
    private static function key(mixed $value): ?int
    {
        if (!is_int($value) && !is_string($value)) return null;
        return (int)$value > 0 && (string)(int)$value === (string)$value ? (int)$value : null;
    }

    private static function label(mixed $value, int $max = 255): ?string
    {
        if (!is_string($value) || mb_strlen($value) > $max
            || preg_match('~[<>\x00-\x1f]|://|www\.|\.(?:png|webp|jpe?g)\b~iu', $value)) return null;
        $text = LocalTvCatalogV1::text($value);
        return $text !== null && $text === trim($value) ? $text : null;
    }

    private static function sameName(mixed $old, string $name): bool
    {
        return is_string($old) && mb_strtolower(trim($old)) === mb_strtolower($name);
    }

    // Never evict meaningful old source leaves, including unknown fields and ordered gallery items.
    private static function retained(mixed $old, mixed $new): bool
    {
        if ($old === null || $old === '' || $old === []) return true;
        if (!is_array($old)) return $old === $new;
        if (!is_array($new)) return false;
        foreach ($old as $k => $v) if (!self::retained($v, $new[$k] ?? null)) return false;
        return true;
    }

    private static function facts(int $id, array $hotel, ?array $catalog, array $profiles): ?array
    {
        $country = $id === 167580 ? 1 : 2;
        $name = self::label($hotel['name'] ?? null);
        if (self::key($hotel['id'] ?? null) !== $id || !$name || !preg_match('/\p{L}/u', $name)
            || v2_hotel_detail_is_generic_product_name($name)
            || self::key($hotel['country']['id'] ?? null) !== $country) return null;
        $facts = ['name'=>$name];
        foreach (['country'=>null, 'region'=>'country', 'subRegion'=>'region'] as $field=>$parent) {
            $place = $hotel[$field] ?? null;
            if ($place === null || $place === []) continue;
            // The unlocated Racha discovery uses a zero-valued region sentinel.
            if ($parent && ($place['id'] ?? null) === 0 && empty($place['name'])) continue;
            $key = self::key($place['id'] ?? null);
            if (!$key || ($parent && (!isset($facts[$parent])
                || (isset($place[$parent.'Id']) && self::key($place[$parent.'Id']) !== $facts[$parent]['id'])))) return null;
            $facts[$field] = ['id'=>$key];
            $label = self::label($place['name'] ?? null, 180);
            if ($label !== null) $facts[$field]['name'] = $label;
        }
        if ($catalog !== null && ((int)$catalog['is_active'] !== 1 || !self::sameName($catalog['name'], $name)
            || self::key($catalog['country_id']) !== $country
            || ($catalog['region_id'] !== null && (int)$catalog['region_id'] !== ($facts['region']['id'] ?? null)))) return null;
        foreach ($profiles as $p) {
            if (isset($p['name']) && $p['name'] !== '' && !self::sameName($p['name'], $name)) return null;
            foreach (['country','region','subRegion'] as $field) {
                if ($field !== 'country' && ($p[$field]['id'] ?? null) === 0 && empty($p[$field]['name'])) continue;
                if (isset($p[$field]['id']) && self::key($p[$field]['id']) !== ($facts[$field]['id'] ?? 0)) return null;
            }
        }
        $category = self::key($hotel['category'] ?? null);
        if ($category && $category <= 5) $facts['category'] = $category;
        $n = v2_hotel_detail_normalized($hotel);
        if ($n['rating'] > 0 && $n['rating'] <= 5) $facts['rating'] = $n['rating'];
        $lat = $n['latitude']; $lon = $n['longitude'];
        if ($lat !== null && $lon !== null && ($country === 1
            ? $lat >= 21 && $lat <= 33 && $lon >= 24 && $lon <= 37
            : $lat >= 5 && $lat <= 21 && $lon >= 97 && $lon <= 106)) {
            $facts['coordinates'] = ['latitude'=>$lat, 'longitude'=>$lon];
        }
        foreach (['address','build','repair','square'] as $field) {
            $value = self::label($hotel['common'][$field] ?? null, $field === 'address' ? 350 : 60);
            if ($value !== null && ($field === 'address' || preg_match('/\d/', $value))) $facts[$field] = $value;
        }
        return $facts;
    }

    public static function save(PDO $db, int $id, array $hotel, array $before, ?array $catalog, ?array $cache, string $now): array
    {
        $date = DateTimeImmutable::createFromFormat('!Y-m-d H:i:s', $now, new DateTimeZone('UTC'));
        if ($db->inTransaction() || $db->getAttribute(PDO::ATTR_DRIVER_NAME) !== 'mysql'
            || !$date || $date->format('Y-m-d H:i:s') !== $now)
            throw new RuntimeException('tv19_write_context');
        $revision = (int)$before['revision'];
        $hold = ['outcome'=>'changed_hold','fields'=>[],'revision'=>$revision];
        $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $db->beginTransaction();
        try {
            $row = $db->prepare('SELECT * FROM local_tv_hotels WHERE id=? FOR UPDATE');
            $row->execute([$id]);
            if ($row->fetch(PDO::FETCH_ASSOC) !== $before || !in_array($before['state'], ['pending','retry','ready'], true)
                || $before['manual_json'] !== '{}' || $before['source_fetched_at'] > $now) return $hold;
            $q = $db->prepare('SELECT name,country_id,region_id,is_active FROM catalog_hotels WHERE id=? FOR UPDATE');
            $q->execute([$id]);
            $current = $q->fetch(PDO::FETCH_ASSOC) ?: null;
            if (($catalog === null) !== ($current === null)) return $hold;
            foreach ($current ?? [] as $k=>$value) if (!array_key_exists($k, $catalog) || $catalog[$k] !== $value) return $hold;
            $q = $db->prepare("SELECT 1 FROM anytour_hotel_sources WHERE namespace IN ('legacy_catalog','anytour_local_id')
                AND external_key=? LIMIT 1 FOR UPDATE");
            $q->execute([(string)$id]);
            if ($q->fetchColumn()) return $hold;
            $q = $db->prepare('SELECT 1 FROM local_tv_legacy_links WHERE tv_id=? LIMIT 1 FOR UPDATE');
            $q->execute([$id]);
            if ($q->fetchColumn()) return $hold;

            $q = $db->prepare('SELECT status,fetched_at,source_hash,SHA2(raw_json,256) digest
                FROM catalog_hotel_details WHERE hotel_id=? FOR UPDATE');
            $q->execute([$id]);
            if (($q->fetch(PDO::FETCH_ASSOC) ?: null) !== $cache) return $hold;
            $content = json_decode($before['content_json'], true, 64, JSON_THROW_ON_ERROR);
            $discovery = json_decode($before['discovery_json'], true, 64, JSON_THROW_ON_ERROR);
            $facts = self::facts($id, $hotel, $current, [$content, $discovery]);
            if ($facts === null) return ['outcome'=>'identity_hold'] + $hold;
            $raw = LocalTvCatalogV1::json($hotel);
            if (strlen($raw) > 1048576) return $hold;
            $old = $before['source_json'];
            if ($old !== null) {
                if (hash('sha256', $old) !== $before['source_sha256']
                    || !self::retained(json_decode($old, true, 64, JSON_THROW_ON_ERROR), $hotel)) return $hold;
            } elseif ($before['source_sha256'] !== null || $before['state'] === 'ready') return $hold;

            $add = [];
            foreach ($facts as $field=>$value) {
                if (in_array($content[$field] ?? null, [null,'',[]], true)
                    && in_array($discovery[$field] ?? null, [null,'',[]], true)) $add[$field] = $value;
            }
            $normalized = LocalTvCatalogV1::normalize($hotel, $id);
            // Source-only progress is distinct from a change visible in the DTO.
            // Never replace a complete retained source merely to refresh its timestamp.
            if (!$add && ($old === $raw || ($old !== null && !array_diff(
                json_decode($before['source_absent_json'],true,64,JSON_THROW_ON_ERROR),
                $normalized['absent']
            )))) return ['outcome'=>'unchanged'] + $hold;
            $expected = array_replace($before, [
                'content_json'=>$add ? LocalTvCatalogV1::json(array_replace($content, $add)) : $before['content_json'],
                'source_json'=>$raw, 'source_sha256'=>hash('sha256',$raw), 'source_fetched_at'=>$now,
                'source_absent_json'=>LocalTvCatalogV1::json($normalized['absent']),
                'revision'=>$revision + 1, 'state'=>'ready', 'next_attempt_at'=>null, 'last_error'=>null,
            ]);
            $q = $db->prepare("UPDATE local_tv_hotels SET content_json=?,source_json=?,source_sha256=?,source_fetched_at=?,
                source_absent_json=?,revision=revision+1,state='ready',next_attempt_at=NULL,last_error=NULL WHERE id=? AND revision=?");
            $q->execute([$expected['content_json'],$raw,$expected['source_sha256'],$now,$expected['source_absent_json'],$id,$revision]);
            if ($q->rowCount() !== 1) throw new RuntimeException('tv19_revision');
            $row->execute([$id]);
            if ($row->fetch(PDO::FETCH_ASSOC) !== $expected) throw new RuntimeException('tv19_precommit');
            if (!$db->commit()) throw new RuntimeException('tv19_commit_unknown');
        } finally {
            if ($db->inTransaction()) $db->rollBack();
        }
        $check = $db->prepare('SELECT * FROM local_tv_hotels WHERE id=?');
        $check->execute([$id]);
        if ($check->fetch(PDO::FETCH_ASSOC) !== $expected) throw new RuntimeException('tv19_postcommit_unknown');
        return ['outcome'=>'updated','fields'=>array_keys($add),'revision'=>$revision + 1];
    }
}
