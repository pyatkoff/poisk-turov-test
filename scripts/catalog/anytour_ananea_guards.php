<?php
/** The caller holds metadata locks on all targets until its transaction ends. */
declare(strict_types=1);
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }

final class AnyTourAnaneaGuards
{
    private const TABLES=['local_tv_legacy_links','local_tv_hotels','anytour_hotels','anytour_hotel_sources'];

    private static function need(bool $ok): void
    {
        if (!$ok) throw new RuntimeException('ANANEA_TRIGGER_GUARD');
    }

    private static function rows(PDO $db,string $sql,array $args=[],int $limit=1): array
    {
        $q=$db->prepare($sql.' LIMIT '.($limit+1));
        self::need($q!==false && $q->execute($args));
        $rows=$q->fetchAll(PDO::FETCH_ASSOC);
        self::need(count($rows)<=$limit);
        return $rows;
    }

    /** Schema grants can encode a literal underscore as \_. Allow a fixed-length pattern only when it is the sole match for DATABASE(). Reject percent wildcards,
     * overlapping grants and unsupported escapes instead of inferring precedence. */
    private static function matches(string $pattern,string $schema): bool
    {
        self::need(preg_match('/^[\x20-\x7e]{1,128}$/D',$pattern)===1);
        $regex=''; $wild=false;
        for ($i=0;$i<strlen($pattern);++$i) {
            $ch=$pattern[$i];
            if ($ch==='\\') {
                self::need(++$i<strlen($pattern) && in_array($pattern[$i],['_','%','\\'],true));
                $regex.=preg_quote($pattern[$i],'~');
            } elseif ($ch==='_' || $ch==='%') {
                $wild=$wild || $ch==='%';
                $regex.=$ch==='_'?'.':'.*';
            } else {
                $regex.=preg_quote($ch,'~');
            }
        }
        $match=preg_match('~^'.$regex.'$~D',$schema);
        self::need($match!==false && !($match && $wild));
        return $match===1;
    }

    /** Obtain direct, effective coverage for every requested table without exposing grant text. */
    private static function visibility(PDO $db,array $tables,string $slots): array
    {
        $binding=self::rows($db,'SELECT DATABASE() AS db_name,CURRENT_USER() AS principal,CURRENT_ROLE() AS active_role,
            VERSION() AS server_version,@@global.lower_case_table_names AS lower_case_names')[0]??[];
        self::need(preg_match('/^[a-zA-Z0-9_.$-]{1,64}$/D',$binding['db_name']??'')===1
            && preg_match('/^([a-zA-Z0-9_.$@:-]{1,32})@([a-zA-Z0-9_.:%-]{1,255})$/D',$binding['principal']??'',$parts)===1
            && (string)($binding['lower_case_names']??'')==='0' && array_key_exists('active_role',$binding));
        if (stripos($binding['server_version']??'','MariaDB')!==false) {
            self::need($binding['active_role']===null);
        } else {
            self::need($binding['active_role']==='NONE'
                && (string)(self::rows($db,'SELECT @@global.partial_revokes AS partial_mode')[0]['partial_mode']??'')==='0');
        }
        $grantee="'".$parts[1]."'@'".$parts[2]."'";
        $global=self::rows($db,"SELECT 1 AS granted FROM information_schema.USER_PRIVILEGES
            WHERE BINARY GRANTEE=BINARY ? AND PRIVILEGE_TYPE='TRIGGER'",[$grantee]);
        if ($global!==[]) return [$binding,'global'];

        // A competing pattern granting only SELECT can shadow a TRIGGER grant.
        $patterns=self::rows($db,'SELECT TABLE_SCHEMA AS db_pattern,PRIVILEGE_TYPE AS grant_type
            FROM information_schema.SCHEMA_PRIVILEGES WHERE BINARY GRANTEE=BINARY ?
            ORDER BY BINARY TABLE_SCHEMA,PRIVILEGE_TYPE',[$grantee],256);
        $matched=null; $trigger=false;
        foreach ($patterns as $row) {
            $pattern=$row['db_pattern'];
            if (!self::matches($pattern,$binding['db_name'])) continue;
            self::need($matched===null || $matched===$pattern);
            $matched=$pattern;
            if ($row['grant_type']==='TRIGGER') $trigger=true;
        }
        if ($trigger) return [$binding,'schema',$matched];
        $direct=self::rows($db,"SELECT TABLE_NAME AS target_name FROM information_schema.TABLE_PRIVILEGES
            WHERE BINARY GRANTEE=BINARY ? AND BINARY TABLE_SCHEMA=BINARY DATABASE() AND PRIVILEGE_TYPE='TRIGGER'
            AND BINARY TABLE_NAME IN ($slots) ORDER BY BINARY TABLE_NAME",[$grantee,...$tables],count($tables));
        self::need(array_column($direct,'target_name')===$tables);
        return [$binding,'tables',$tables];
    }

    public static function noTriggers(PDO $db,array $tables): void
    {
        try {
            self::need($db->inTransaction() && $db->getAttribute(PDO::ATTR_DRIVER_NAME)==='mysql'
                && $db->getAttribute(PDO::ATTR_ERRMODE)===PDO::ERRMODE_EXCEPTION
                && array_is_list($tables) && $tables!==[] && count($tables)<=count(self::TABLES));
            foreach ($tables as $name) self::need(in_array($name,self::TABLES,true));
            self::need(count(array_unique($tables))===count($tables));
            sort($tables,SORT_STRING);
            $slots=implode(',',array_fill(0,count($tables),'?'));
            $actual=self::rows($db,"SELECT TABLE_NAME AS target_name FROM information_schema.TABLES
                WHERE BINARY TABLE_SCHEMA=BINARY DATABASE() AND TABLE_TYPE='BASE TABLE' AND ENGINE='InnoDB'
                AND BINARY TABLE_NAME IN ($slots) ORDER BY BINARY TABLE_NAME",$tables,count($tables));
            self::need(array_column($actual,'target_name')===$tables);
            $before=self::visibility($db,$tables,$slots);
            self::need(self::rows($db,"SELECT 1 AS present FROM information_schema.TRIGGERS
                WHERE BINARY EVENT_OBJECT_SCHEMA=BINARY DATABASE() AND BINARY EVENT_OBJECT_TABLE IN ($slots)",$tables,0)===[]);
            self::need($before===self::visibility($db,$tables,$slots) && $db->inTransaction());
        } catch (Throwable) {
            throw new RuntimeException('ANANEA_TRIGGER_GUARD');
        }
    }
}
