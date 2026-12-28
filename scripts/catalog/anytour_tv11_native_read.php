<?php
/** Fixed TV-to-TV evidence only. No cross-provider translation or identity acceptance. */
declare(strict_types=1);

final class AnyTourTv11NativeRead
{
    private const IDS = [4307,28257,33516,58634,126759,141602,167580,4212056,4235327,4267844,
        4274384,4363076,4363097,4363124,4363394,4364867,4364870,4364891,4393382,4394045,
        78106,4334,101812,71045,2074];
    private const COLUMNS = 'hotel_id,operator_id,country_id,source,search_id,fingerprint,
        native_id_type,native_id_value,native_id_conflict';
    private const SOURCES = ['user_search','scheduled_monitor','hot_tours'];

    private static function blank(int $id): array
    {
        return ['id'=>$id,'rows'=>0,'keys'=>0,'conflicts'=>0,'otherTvIds'=>[],'available'=>false];
    }

    /** Require the v2 observation contract. Never fall back to a scan or to a partial index. */
    private static function schema(PDO $db): bool
    {
        $scope = "TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tour_operator_identity_observations'";
        if ($db->query("SELECT ENGINE FROM information_schema.TABLES WHERE $scope AND TABLE_TYPE='BASE TABLE'")
            ->fetchColumn() !== 'InnoDB') return false;
        $actual = $db->query("SELECT COLUMN_NAME,COLUMN_TYPE FROM information_schema.COLUMNS WHERE $scope")
            ->fetchAll(PDO::FETCH_KEY_PAIR);
        foreach (['hotel_id'=>'int unsigned','operator_id'=>'int unsigned','country_id'=>'int unsigned',
            'search_id'=>'bigint unsigned','source'=>'varchar(40)','fingerprint'=>'char(64)',
            'native_id_type'=>'varchar(40)','native_id_value'=>'varchar(255)','native_id_conflict'=>'tinyint'] as $name=>$type) {
            if (preg_replace('/^((?:big|tiny)?int)\([0-9]+\)/','$1',strtolower($actual[$name] ?? '')) !== $type) return false;
        }
        $indexes = [];
        $q = $db->query("SELECT INDEX_NAME,NON_UNIQUE,COLUMN_NAME,SUB_PART,INDEX_TYPE
            FROM information_schema.STATISTICS WHERE $scope AND INDEX_NAME IN
            ('uq_operator_identity_fingerprint','uq_operator_identity_hotel_operator','idx_operator_identity_native')
            ORDER BY INDEX_NAME,SEQ_IN_INDEX");
        foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $i) {
            $name = $i['INDEX_NAME'];
            if ($i['INDEX_TYPE'] !== 'BTREE' || $i['SUB_PART'] !== null
                || (int)$i['NON_UNIQUE'] !== (int)($name === 'idx_operator_identity_native')) return false;
            $indexes[$name][] = $i['COLUMN_NAME'];
        }
        return ($indexes['uq_operator_identity_fingerprint'] ?? []) === ['fingerprint']
            && ($indexes['uq_operator_identity_hotel_operator'] ?? []) === ['hotel_id','operator_id']
            && ($indexes['idx_operator_identity_native'] ?? []) === ['operator_id','native_id_type','native_id_value','last_seen_at'];
    }

    private static function trusted(array $r): bool
    {
        return in_array($r['source'],self::SOURCES,true) && (int)$r['search_id'] > 0;
    }

    private static function sound(array $r, int $country): bool
    {
        $id = (int)$r['hotel_id'];
        $op = (int)$r['operator_id'];
        return $id > 0 && $op > 0 && (int)$r['country_id'] === $country
            && $r['fingerprint'] === hash('sha256','tourvisor|'.$id.'|'.$op)
            && (string)$r['native_id_conflict'] === '0';
    }

    private static function inspect(PDOStatement $primary, PDOStatement $native, int $id): array
    {
        $country = in_array($id,[167580,78106],true) ? 1 : 2;
        $primary->execute([$id]);
        $rows = $primary->fetchAll(PDO::FETCH_ASSOC);
        if (count($rows)>64) return self::blank($id);
        $result = self::blank($id);
        $others = [];
        foreach ($rows as $r) {
            if (!self::trusted($r)) continue;
            ++$result['rows'];
            if (!self::sound($r,$country)) { ++$result['conflicts']; continue; }
            $type = $r['native_id_type']; $value = $r['native_id_value'];
            if ($type === null && $value === null) continue;
            if (!in_array($type,['hotelCode','HOTELLIST','hotels','f4'],true)
                || !is_string($value) || !preg_match('/^0*[1-9][0-9]*$/D',$value)) {
                ++$result['conflicts'];
                continue;
            }
            // Scalar parameters with an exact three-column index prefix; check bytes again
            // because the observation table uses a case-insensitive SQL collation.
            $native->execute([(int)$r['operator_id'],$type,$value]);
            $hits = $native->fetchAll(PDO::FETCH_ASSOC);
            if (count($hits)>33) return self::blank($id);
            ++$result['keys'];
            foreach ($hits as $other) {
                $candidate = (int)$other['hotel_id'];
                if ($candidate !== $id && self::trusted($other) && self::sound($other,$country)
                    && (int)$other['operator_id'] === (int)$r['operator_id']
                    && $other['native_id_type'] === $type && $other['native_id_value'] === $value) {
                    $others[$candidate] = true;
                    if (count($others)>32) return self::blank($id);
                }
            }
        }
        $result['available'] = true;
        $result['otherTvIds'] = array_keys($others);
        sort($result['otherTvIds'],SORT_NUMERIC);
        return $result;
    }

    public static function read(PDO $db): array
    {
        if (PHP_SAPI !== 'cli' || $db->inTransaction() || $db->getAttribute(PDO::ATTR_DRIVER_NAME)!=='mysql'
            || $db->getAttribute(PDO::ATTR_ERRMODE)!==PDO::ERRMODE_EXCEPTION) {
            throw new RuntimeException('TV11 native reader requires its own transaction');
        }
        $unavailable = array_map([self::class,'blank'],self::IDS);
        $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $db->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
        try {
            if (!$db->inTransaction() || !self::schema($db)) return $unavailable;
            $prefix = 'SELECT '.self::COLUMNS.' FROM tour_operator_identity_observations FORCE INDEX ';
            $primary = $db->prepare($prefix.'(uq_operator_identity_hotel_operator) WHERE hotel_id=? LIMIT 65');
            $native = $db->prepare($prefix.'(idx_operator_identity_native)
                WHERE operator_id=? AND native_id_type=? AND native_id_value=? LIMIT 34');
            $out = [];
            foreach (self::IDS as $id) $out[] = self::inspect($primary,$native,$id);
            return $db->inTransaction() && self::schema($db) ? $out : $unavailable;
        } catch (PDOException $e) {
            // Column, table or index drift cannot turn an incomplete snapshot into a negative match.
            if (!in_array((int)($e->errorInfo[1] ?? 0),[1054,1142,1146,1176,1412],true)) throw $e;
            return $unavailable;
        } finally {
            if ($db->inTransaction()) $db->rollBack();
        }
    }
}
