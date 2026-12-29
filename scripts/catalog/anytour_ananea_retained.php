<?php
/** Library for a single verified source. Admission, parent receipts and database binding belong to the executor. */
declare(strict_types=1);
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }
require_once __DIR__.'/anytour_ananea_identity_read.php';
require_once __DIR__.'/anytour_ananea_guards.php';

final class AnyTourAnaneaRetained
{
    private const NAME='ANANEA HURGHADA RESORT';
    private const PROFILE='ae00016a1d1a8274b6a05c049589f64074e811e09bf9a0df7efa02c72ec0caf5';
    private const ORIGINAL='24083dbb92d2239ba23e8cc7fb59464ae012fec2ac0c0128243633e1e7dca12f';
    private const OWN='33f27731da6124d073cce099b0940407104d2e29bb1d611c12912c71e8795100';
    private const BEFORE='5422b7e90695f4309734b8fb4f51e9e1130e8f47aa19ee5bc326b951d139197f';

    private static function need(bool $ok): void
    {
        if (!$ok) throw new DomainException('retained_admission_failed');
    }

    private static function digest(array $row): string
    {
        return hash('sha256',AnyTourProfileEnrichmentV1::json($row));
    }

    private static function geo(array $item): void
    {
        self::need(strtoupper(trim($item['name']))===self::NAME && $item['category']===4
            && in_array($item['country']['id'],[1,'1'],true) && in_array($item['region']['id'],[5,'5'],true)
            && in_array($item['region']['countryId']??1,[1,'1'],true)
            && in_array($item['subRegion']['regionId']??5,[5,'5'],true)
            && in_array($item['subRegion']['countryId']??1,[1,'1'],true));
        foreach (['latitude'=>272567326,'longitude'=>338318095] as $axis=>$value) {
            $number=$item['coordinates'][$axis]??null;
            self::need((is_float($number)||is_int($number)) && (int)round($number*10000000)===$value);
        }
    }

    public static function source(string $raw,array $pins): array
    {
        self::need(strlen($raw)<=1048576 && hash('sha256',$raw)===$pins['raw']
            && is_int($pins['observed']) && $pins['observed']>0 && $pins['observed']<=time());
        $native=json_decode($raw,true,128,JSON_THROW_ON_ERROR);
        self::need(is_array($native) && LocalTvCatalogV1::json($native)===$raw
            && in_array($native['id']??null,[151010,'151010'],true));
        $norm=LocalTvCatalogV1::normalize($native,151010);
        self::geo($norm['content']);
        $urls=$pins['images'];
        self::need(is_array($urls) && array_is_list($urls) && count($urls)===5 && count(array_unique($urls))===5);
        foreach ($urls as $url) {
            self::need(preg_match('~^https://static\.tourvisor\.ru/hotel_pics/verybig/1/151010-[0-9]+\.jpg$~D',$url)===1
                && in_array($url,$norm['content']['images'],true));
        }
        return $native;
    }

    /** Compare every provider, exclusion, reverse edge and source to #5750 after proving each known delta. */
    private static function registry(PDO $db,array $pins,bool $ready): void
    {
        $s=AnyTourAnaneaIdentityRead::insideTransaction($db);
        $link=$db->query('SELECT snapshot_sha256,snapshot_json,migrated_at,migration_issues_json
            FROM local_tv_legacy_links WHERE old_local_id=7300 AND tv_id=151010')->fetch(PDO::FETCH_ASSOC);
        self::need($s['toTv']===[151010] && $s['toOld']===[7300] && $link
            && $link['snapshot_sha256']===$pins['history'] && hash('sha256',$link['snapshot_json'])===$pins['history']
            && $link['migrated_at']===$pins['migratedAt']
            && $link['migration_issues_json']===LocalTvCatalogV1::json(['preservedFields'=>[],'originKnown'=>true])
            && $s['pending']===!$ready && $s['nativeAbsent']===!$ready && $s['manual']
            && $s['tvRevision']===($ready?3:2) && $s['revision']===2 && $s['profileHash']===self::PROFILE
            && $s['valid'] && count($s['pins'])===3);
        $archived=json_decode($link['snapshot_json'],true,64,JSON_THROW_ON_ERROR);
        $records=array_column($archived['sources'],null,'namespace');
        $seed=json_decode($records['legacy_catalog']['source_json'],true,64,JSON_THROW_ON_ERROR);
        self::need($seed['id']===151010 && $archived['profile']['id']===7300 && $archived['profile']['revision']===1
            && $archived['profile']['profile_json']===AnyTourCanonicalCatalog::json(AnyTourCanonicalCatalog::initialProfile($seed)));
        $last=array_pop($s['pins']);
        self::need($last['kind']==='other' && $last['valid'] && $last['own']===7300
            && $last['keyHash']===hash('sha256','7300:2') && $last['sourceHash']===$pins['origin']
            && $last['viaHash']===hash('sha256',AnyTourProfileEnrichmentV1::PROVENANCE_ACQUIRED_VIA));
        $current=$db->query('SELECT namespace,external_key,acquired_via,source_json,source_sha256,first_seen_at,last_seen_at
            FROM anytour_hotel_sources WHERE anytour_hotel_id=7300 ORDER BY namespace,external_key LIMIT 4')->fetchAll(PDO::FETCH_ASSOC);
        self::need(count($current)===3 && array_slice($current,0,2)===$archived['sources']
            && $current[2]['namespace']===AnyTourProfileEnrichmentV1::PROVENANCE_NAMESPACE
            && $current[2]['external_key']==='7300:2' && $current[2]['source_sha256']===$pins['origin']);
        $s['toTv']=$s['toOld']=[];
        $s['revision']=$s['tvRevision']=1;
        $s['profileHash']=self::ORIGINAL;
        $s['manual']=false;
        $s['pending']=$s['nativeAbsent']=true;
        self::need(AnyTourAnaneaIdentityRead::fingerprint($s)===$pins['registry']);
        AnyTourAnaneaGuards::noTriggers($db,['local_tv_legacy_links','local_tv_hotels','anytour_hotels','anytour_hotel_sources']);
    }

    private static function verify(PDO $db,array $row,array $pins,bool $ready): string
    {
        self::registry($db,$pins,$ready);
        $photos=$pins['images'];
        $when=gmdate('Y-m-d H:i:s',$pins['observed']);
        self::need((int)$row['id']===151010 && (int)$row['revision']===($ready?3:2)
            && $row['state']===($ready?'ready':'pending') && $row['last_error']===null && $row['next_attempt_at']===null
            && $row['manual_json']===LocalTvCatalogV1::json(['primaryImage'=>$photos[0],'images'=>$photos]));
        if ($ready) {
            self::need($row['source_sha256']===$pins['raw'] && hash('sha256',$row['source_json'])===$pins['raw']
                && $row['source_fetched_at']===$when);
            $values=LocalTvCatalogV1::initialSourceValues(151010,self::source($row['source_json'],$pins));
            self::need($row['content_json']===$values['content_json']
                && $row['source_absent_json']===$values['source_absent_json']);
        } else {
            self::need($row['source_json']===null && $row['source_sha256']===null && $row['source_fetched_at']===null
                && $row['content_json']==='{}' && $row['source_absent_json']==='[]');
        }
        $catalog=new LocalTvCatalogV1($db);
        $canonical=new AnyTourCanonicalCatalog($db);
        $item=$catalog->read([151010])['items'][0];
        $reverse=$catalog->read([7300],true);
        self::need($reverse['items']===[$item] && $reverse['links']===[['oldLocalId'=>7300,'tourvisorHotelId'=>151010]]
            && $item['primaryImage']===$photos[0] && $item['images']===$photos
            && $item['manualFields']===['primaryImage','images'] && $item['detailsAvailable']===$ready
            && $item['detailsFetchedAt']===($ready?$when:null) && $item['contentState']===$row['state']
            && $canonical->legacyTargets([151010])===[151010=>7300]
            && self::digest($canonical->read([7300])['items'][0])===self::OWN);
        $digest=self::digest($item);
        if (!$ready) self::need($digest===self::BEFORE);
        else {
            self::geo($item);
            $captions=array_column($item['photoDetails']??[],'url');
            self::need($item['country']['name']==='Египет' && $item['region']['name']==='Хургада'
                && count($captions)===5 && !array_diff($captions,$photos) && !array_diff($photos,$captions));
            // An unreviewed picture must not surface through free text or nested service metadata.
            array_walk_recursive($item,static function($value,$key) use($photos): void {
                if (!is_string($value)) return;
                if (preg_match('~(?:hotel_pics/|<img\b|(?:https?:)?//[^\s]+\.(?:jpg|jpeg|webp|png)\b)~i',$value)) {
                    self::need(in_array($value,$photos,true));
                }
            });
        }
        return $digest;
    }

    private static function snapshot(PDO $db,array $pins): array
    {
        $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $db->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
        try {
            $row=$db->query('SELECT * FROM local_tv_hotels WHERE id=151010')->fetch(PDO::FETCH_ASSOC);
            self::need($row!==false);
            $digest=self::verify($db,$row,$pins,$row['state']==='ready');
            return [$row,$digest];
        } finally {
            self::need($db->inTransaction() && $db->rollBack());
        }
    }

    private static function backup(string $path,array $row): string
    {
        $bytes=LocalTvCatalogV1::json($row)."\n";
        self::need(realpath(dirname($path))===dirname($path) && (fileperms(dirname($path))&0077)===0);
        $mask=umask(0077);
        try { $fp=fopen($path,'xb'); } finally { umask($mask); }
        self::need($fp!==false);
        try {
            $stat=fstat($fp);
            self::need(($stat['mode']&0170777)===0100600 && $stat['nlink']===1 && realpath($path)===$path);
            self::need(fwrite($fp,$bytes)===strlen($bytes) && fflush($fp) && fsync($fp));
        }
        finally { fclose($fp); }
        self::need(realpath($path)===$path && (fileperms($path)&0777)===0600
            && stat($path)['nlink']===1 && file_get_contents($path)===$bytes);
        return hash('sha256',$bytes);
    }

    public static function apply(PDO $db,string $backupPath,string $raw,array $pins): array
    {
        self::need(!$db->inTransaction() && $db->getAttribute(PDO::ATTR_DRIVER_NAME)==='mysql'
            && $db->getAttribute(PDO::ATTR_ERRMODE)===PDO::ERRMODE_EXCEPTION);
        try {
            $native=self::source($raw,$pins);
            [$before,$digest]=self::snapshot($db,$pins);
            if ($before['state']==='ready') {
                return ['status'=>'unchanged_verified','writes'=>0,'photos'=>5,'nextSha256'=>$digest];
            }
            $backup=self::backup($backupPath,$before);
        } catch (Throwable $e) { throw new RuntimeException('retained_preflight',0,$e); }
        $expected=$afterHash=null;
        $guard=static function(PDO $connection,array $locked,?array $updated) use($db,$pins,$before,&$expected,&$afterHash): bool {
            self::need($db===$connection && $db->inTransaction() && $locked===$before);
            if ($updated===null) {
                self::verify($db,$locked,$pins,false);
            } else {
                $known=array_diff_key($before,array_flip(['source_json','source_sha256','source_fetched_at',
                    'source_absent_json','content_json','state','revision']));
                self::need(array_intersect_key($updated,$known)===$known);
                $afterHash=self::verify($db,$updated,$pins,true);
                $expected=$updated;
            }
            return $db->inTransaction();
        };
        $db->exec('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
        $saved=(new LocalTvCatalogV1($db))->saveVerifiedSource(151010,$native,gmdate('Y-m-d H:i:s',$pins['observed']),$guard);
        try {
            self::need(!$db->inTransaction() && $saved['changed']===true && $saved['revision']===3);
            [$after,$digest]=self::snapshot($db,$pins);
            self::need($after===$expected && $digest===$afterHash
                && $after['source_absent_json']===LocalTvCatalogV1::json($saved['sourceAbsent']));
        } catch (Throwable $e) { throw new RuntimeException('post_commit_readback_unknown',0,$e); }
        return ['status'=>'committed_verified','writes'=>1,'photos'=>5,'nextSha256'=>$digest,
            'contentSha256'=>hash('sha256',$after['content_json']),'backupSha256'=>$backup];
    }
}
