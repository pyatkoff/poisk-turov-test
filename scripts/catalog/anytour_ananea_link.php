<?php
/** Library only. No entry point, transport or authorization.
 * A separately admitted caller must authenticate the decision, exact deployment, database, private receipt
 * and reservation, and pass immutable evidence pins. Execute once. An unknown outcome is never a retry.
 */
declare(strict_types=1);
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }
require_once __DIR__.'/anytour_ananea_identity_read.php';
require_once __DIR__.'/anytour_ananea_guards.php';

final class AnyTourAnaneaLink
{
    public const POLICY='local_ananea_single_link_v1';
    public const PROPOSED=[
        'registry'=>'d162c7209bdb516cca723b5d3fb11c7f1bc67ec29c5f69e6fc7b27ffe3616804',
        'native'=>'43b94b22ac84bc77450eec2920ca3b400a9bad553c0136e209f8aa77b9d00575',
        'proposal'=>'df3f9b2a8e395ff0e0c7628ec48c7bff989d55d23ccf7fbf0b8e9d55377ad213',
    ];
    private const NAME='ANANEA HURGHADA RESORT';
    private const GEO=[272567326,338318095];

    private static function need(bool $ok): void
    {
        if (!$ok) throw new DomainException('ANANEA_LINK_HOLD');
    }

    private static function object(string $bytes): array
    {
        self::need(strlen($bytes)<=1048576 && str_starts_with($bytes,'{'));
        $value=json_decode($bytes,true,128,JSON_THROW_ON_ERROR);
        self::need(is_array($value));
        return $value;
    }

    private static function geo(array $item): void
    {
        $pair=[];
        foreach (['latitude','longitude'] as $k) {
            self::need(is_numeric($item[$k]??null));
            $pair[]=(int)round(10000000*(float)$item[$k]);
        }
        self::need($pair===self::GEO);
    }

    private static function select(PDO $db,string $sql,bool $lock): array
    {
        return $db->query($sql.' LIMIT 3'.($lock?' FOR UPDATE':''))->fetchAll(PDO::FETCH_ASSOC);
    }

    private static function inspect(PDO $db,array $pins,bool $linked,bool $lock): array
    {
        // Lock each end, including the empty ranges, separately. tv_id is not unique.
        foreach (['old_local_id=7300','tv_id=151010'] as $where) {
            $links=self::select($db,'SELECT * FROM local_tv_legacy_links WHERE '.$where,$lock);
            self::need(count($links)===($linked?1:0));
            if ($linked) self::need((int)$links[0]['old_local_id']===7300 && (int)$links[0]['tv_id']===151010);
        }
        $hotel=self::select($db,'SELECT id,profile_json,profile_sha256,revision,is_active FROM anytour_hotels WHERE id=7300',$lock);
        $tv=self::select($db,'SELECT * FROM local_tv_hotels WHERE id=151010',$lock);
        $sources=self::select($db,"SELECT namespace,external_key,acquired_via,source_json,source_sha256,first_seen_at,last_seen_at
            FROM anytour_hotel_sources WHERE anytour_hotel_id=7300 ORDER BY namespace,external_key",$lock);
        self::need(count($hotel)===1 && count($tv)===1 && count($sources)===2);
        $tv=$tv[0]; $hotel=$hotel[0];
        self::need((int)$hotel['is_active']===1 && (int)$hotel['revision']===1
            && $hotel['profile_sha256']===hash('sha256',$hotel['profile_json'])
            && $tv['state']==='pending' && (int)$tv['revision']===1
            && $tv['manual_json']==='{}' && $tv['content_json']==='{}' && $tv['source_absent_json']==='[]'
            && $tv['source_json']===null && $tv['source_sha256']===null && $tv['source_fetched_at']===null
            && $tv['last_error']===null && $tv['next_attempt_at']===null);
        $profile=self::object($hotel['profile_json']);
        self::need(($profile['name']??null)===self::NAME && ($profile['primaryImage']??null)===null
            && ($profile['images']??null)===[]);
        self::geo($profile['coordinates']);
        foreach (['anytour_local_id'=>'canonical_local_alias_v1','legacy_catalog'=>'saved_catalog'] as $kind=>$via) {
            $r=$sources[$kind==='legacy_catalog'?1:0];
            self::need($r['namespace']===$kind && $r['external_key']==='151010' && $r['acquired_via']===$via
                && hash('sha256',$r['source_json'])===$r['source_sha256'] && $r['first_seen_at']<=$r['last_seen_at']);
        }
        $alias=self::object($sources[0]['source_json']);
        $seed=self::object($sources[1]['source_json']);
        self::need(($alias['schema_version']??null)===1 && ($alias['canonical_hotel_id']??null)===7300
            && ($alias['accepted_local_hotel_id']??null)===151010 && ($alias['derived_from_namespace']??null)==='legacy_catalog'
            && ($alias['derived_from_source_sha256']??null)===$sources[1]['source_sha256']
            && ($seed['id']??null)===151010 && ($seed['name']??null)===self::NAME);
        // Empty preservedFields is valid only for a pristine original import.
        self::need(AnyTourCanonicalCatalog::json(AnyTourCanonicalCatalog::initialProfile($seed))===$hotel['profile_json']);
        $snapshot=AnyTourAnaneaIdentityRead::insideTransaction($db);
        self::need($snapshot['toTv']===($linked?[151010]:[]) && $snapshot['toOld']===($linked?[7300]:[]));
        $snapshot['toTv']=$snapshot['toOld']=[];
        // Includes both prior typed keys, direct digest, alias, rejections, exclusions and both provider resolvers.
        self::need(AnyTourAnaneaIdentityRead::fingerprint($snapshot)===$pins['registry']);
        $catalog=new LocalTvCatalogV1($db);
        $direct=$catalog->read([151010]);
        $reverse=$catalog->read([7300],true);
        self::need(count($direct['items'])===1 && $direct['items'][0]['id']===151010
            && $direct['items'][0]['contentState']==='pending'
            && !$direct['items'][0]['images'] && $direct['items'][0]['primaryImage']===null
            && $reverse['items']===($linked?$direct['items']:[])
            && $reverse['links']===($linked?[['oldLocalId'=>7300,'tourvisorHotelId'=>151010]]:[]));
        $history=LocalTvCatalogV1::json(['profile'=>$hotel,'sources'=>$sources]);
        return ['history'=>$history,'tv'=>$tv,'link'=>$links[0]??null];
    }

    private static function verify(PDO $db,array $pins,array $before,array $row,bool $lock): void
    {
        $after=self::inspect($db,$pins,true,$lock);
        self::need($after['history']===$before['history'] && $after['tv']===$before['tv']);
        foreach ($row as $k=>$value) self::need($after['link'][$k]===$value);
    }

    /** Testable core, following LOCAL19 single-commit and independent readback semantics. */
    public static function run(PDO $db,string $retainedBytes): array
    {
        return self::applyPinned($db,$retainedBytes,self::PROPOSED);
    }

    private static function applyPinned(PDO $db,string $retainedBytes,array $pins): array
    {
        $state='rejected_before_write'; $writes=0; $started=false; $attempted=false; $receipt=[];
        try {
            self::need(!$db->inTransaction() && $db->getAttribute(PDO::ATTR_DRIVER_NAME)==='mysql'
                && $db->getAttribute(PDO::ATTR_ERRMODE)===PDO::ERRMODE_EXCEPTION
                && $db->getAttribute(PDO::ATTR_AUTOCOMMIT) && !$db->getAttribute(PDO::ATTR_STRINGIFY_FETCHES));
            self::need(array_keys($pins)===array_keys(self::PROPOSED));
            foreach ($pins as $v) self::need(is_string($v) && preg_match('/^[a-f0-9]{64}$/D',$v)===1);
            self::need(hash('sha256',$retainedBytes)===$pins['native']);
            $native=self::object($retainedBytes);
            self::need((string)$native['id']==='151010' && is_string($native['name'])
                && strtoupper(trim($native['name']))===self::NAME
                && (string)$native['country']['id']==='1' && (string)$native['region']['id']==='5');
            self::geo($native['common']);
            $db->exec('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
            self::need($db->beginTransaction());
            $started=true;
            $before=self::inspect($db,$pins,false,true);
            AnyTourAnaneaGuards::noTriggers($db,['local_tv_legacy_links']);
            $row=['old_local_id'=>7300,'tv_id'=>151010,'snapshot_json'=>$before['history'],
                'snapshot_sha256'=>hash('sha256',$before['history']),
                'migration_issues_json'=>LocalTvCatalogV1::json(['preservedFields'=>[],'originKnown'=>true]),
                'migrated_at'=>gmdate('Y-m-d H:i:s')];
            $insert=$db->prepare('INSERT INTO local_tv_legacy_links
                (old_local_id,tv_id,snapshot_json,snapshot_sha256,migration_issues_json,migrated_at) VALUES (?,?,?,?,?,?)');
            self::need($db->inTransaction());
            $attempted=true;
            self::need($insert->execute(array_values($row)) && $insert->rowCount()===1);
            self::verify($db,$pins,$before,$row,true);
            $state='commit_unknown'; $writes=null;
            self::need($db->commit());
            $state='post_commit_readback_unknown'; $writes=1; $started=false;
            $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
            $db->exec('SET TRANSACTION READ ONLY');
            self::need($db->beginTransaction());
            $started=true;
            self::verify($db,$pins,$before,$row,false);
            self::need($db->rollBack());
            $started=false;
            $receipt=['oldLocalId'=>7300,'tvId'=>151010,'policy'=>self::POLICY,'evidence'=>$pins,
                'historySha256'=>$row['snapshot_sha256'],'migratedAt'=>$row['migrated_at'],
                'forward'=>true,'reverse'=>true,'resolver'=>true,'profilesUnchanged'=>true];
            $receipt['receiptSha256']=AnyTourAnaneaIdentityRead::fingerprint($receipt);
            $state='committed_verified';
        } catch (Throwable $e) {
            if ($started && $state!=='commit_unknown') {
                try {
                    self::need($db->inTransaction() && $db->rollBack() && !$db->inTransaction());
                    if ($attempted && $writes===0) $state='rolled_back';
                } catch (Throwable $ignored) {
                    if ($writes===0) { $state='rollback_unknown'; $writes=null; }
                }
            }
        }
        return ['status'=>$state,'linkWrites'=>$writes,'supplierCalls'=>0,'importAllowed'=>false]+$receipt;
    }
}
