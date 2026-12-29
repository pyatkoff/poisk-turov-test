<?php
/** Fixed, offline media application. No source refresh, enrollment or MATCH write. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__.'/anytour_cover3_acquire.php';

final class AnyTourCover3Gallery
{
    public const OPERATION = 'int-andromeda-local-gallery-plan-commit-20261229-v1';
    public const CHECK = 'int-andromeda-local-gallery-reconcile-20261229-v1';
    private const PREVIOUS = 'int-andromeda-local-cover3-gallery-20261229-v1';
    public const SOURCE = '06cc9811ad2039821b4fb61c20e4de426273742a';
    private const DATABASE = '4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d';
    // Sorted data in the native receipt of run 52565827517 / 1. This is evidence,
    // never authorization to import the whole response or any unreviewed image.
    private const PARENT = 'df890b55f2507145c615a366a793f82feb529baf0212520872799f28178eba32';
    // The pending 151010 / 7300 pair is deliberately absent.
    private const PAIRS = [151784=>15847,162300=>4286];
    private const REVISIONS = [151784=>2,162300=>1];
    private static string $phase = 'SCOPE';
    public static function phase(): string { return self::$phase; }
    private static function need(bool $ok): void
    {
        if (!$ok) throw new RuntimeException('GALLERY_GUARD');
    }

    private static function json(array $data): string
    {
        return json_encode($data,JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    private static function sorted(array $data): array
    {
        if (!array_is_list($data)) ksort($data,SORT_STRING);
        foreach ($data as $k=>$v) if (is_array($v)) $data[$k]=self::sorted($v);
        return $data;
    }

    private static function bytes(string $path): string
    {
        clearstatcache(true,$path);
        self::need(realpath($path)===$path && is_file($path) && !is_link($path)
            && filesize($path)>0 && filesize($path)<=1048577);
        $bytes=file_get_contents($path);
        self::need(is_string($bytes) && strlen($bytes)===filesize($path));
        return $bytes;
    }

    private static function save(string $path,array $data): string
    {
        $bytes=self::json($data)."\n";
        self::need(strlen($bytes)<=1048577);
        $fp=fopen($path,'xb');
        self::need($fp!==false);
        try {
            $s=fstat($fp);
            self::need($s && ($s['mode'] & 0777)===0600 && $s['nlink']===1
                && fwrite($fp,$bytes)===strlen($bytes) && fflush($fp) && fsync($fp));
        } finally { fclose($fp); }
        self::need(self::bytes($path)===$bytes);
        return $bytes;
    }

    private static function parent(string $bytes): array
    {
        $data=json_decode($bytes,true,32,JSON_THROW_ON_ERROR);
        self::need($bytes===self::json($data)."\n" && hash('sha256',self::json(self::sorted($data)))===self::PARENT
            && $data['operation']===AnyTourCover3Acquire::OPERATION && $data['database']===self::DATABASE
            && $data['writes']===0 && $data['native']['attempted']===3);
        return $data;
    }

    /** Bind every selected URL to both the verified summary and the private original. */
    private static function checkSource(int $id,array $row,array $review,string $bytes): array
    {
        $native=$review['nativeGallery'];
        self::need(isset(self::PAIRS[$id]) && $row['id']===$id && $row['outcome']==='verified'
            && $row['attempted']===true && $row['countryId']===1 && $row['regionId']===($id===151784?11:6)
            && $native['rawSha256']===$row['rawSha256'] && $native['observedAt']===$row['observedAt']
            && $native['observedAt']<=time() && str_ends_with($bytes,"\n")
            && hash('sha256',substr($bytes,0,-1))===$native['rawSha256']);
        $h=json_decode($bytes,true,128,JSON_THROW_ON_ERROR);
        self::need((string)$h['id']===(string)$id && (string)$h['country']['id']==='1'
            && (string)$h['region']['id']===(string)$row['regionId']
            && hash('sha256',strtoupper(trim($h['name'])))===$row['nameSha256']);
        $available=[$h['primaryImage']??null,$h['picturelink']??null];
        foreach (($h['images']??[]) as $photo) {
            if (is_array($photo)) {
                $available[]=$photo['url']??null;
                $available[]=$photo['src']??null;
            } else $available[]=$photo;
        }
        $urls=[];
        foreach ($available as $value) {
            if (is_string($value) && trim($value)===$value) $urls[]=v2_hotel_detail_https_url($value);
        }
        $photos=array_column($native['images'],'url');
        self::need($photos && count($photos)<=10 && count(array_unique($photos))===count($photos)
            && count($photos)===count($native['images']) && $review['photoSha256']===$native['images'][0]['sha256']);
        foreach ($photos as $url) {
            self::need(is_string($url) && preg_match('~\Ahttps://static[.]tourvisor[.]ru/hotel_pics/verybig/1/'.$id.'-[0-9]{1,20}[.]jpg\z~D',$url)===1
                && in_array($url,$row['photos'],true) && in_array($url,$urls,true));
        }
        return ['primaryImage'=>$photos[0],'images'=>$photos];
    }

    private static function evidence(array $targets,array $parent,string $dir): array
    {
        self::need(array_is_list($targets) && count($targets)===count(self::PAIRS)
            && array_column($targets,'anytourHotelId','localHotelId')===self::PAIRS);
        $media=[];
        foreach ($targets as $i=>$target) {
            $id=$target['localHotelId'];
            self::need(is_int($id) && $target['fields']===['images','primaryImage']
                && $target['coverReview']['replaceRegional']===($id===162300));
            $media[$id]=self::checkSource($id,$parent['native']['rows'][$i],$target['coverReview'],
                self::bytes($dir.'/'.$id.'-response.json'));
        }
        return $media;
    }

    /** Only the two public hotel coordinates, in integer E7 units. Neither a bridge
     * decision nor permission to populate a pending NEXT profile. */
    private static function coordinatePair(mixed $coordinates): ?array
    {
        if (!is_array($coordinates)) return null;
        $lat=v2_hotel_detail_float($coordinates['latitude']??null);
        $lon=v2_hotel_detail_float($coordinates['longitude']??null);
        if ($lat===null || $lon===null || $lat<21 || $lat>33 || $lon<24 || $lon>37) return null;
        return [(int)round($lat*10000000),(int)round($lon*10000000)];
    }

    private static function matchEvidence(PDO $db,array $parent,string $prior): array
    {
        $row=$parent['native']['rows'][2];
        $bytes=self::bytes($prior.'/151010-response.json');
        self::need($row['id']===151010 && $row['outcome']==='verified' && str_ends_with($bytes,"\n")
            && hash('sha256',substr($bytes,0,-1))===$row['rawSha256']);
        $h=json_decode($bytes,true,128,JSON_THROW_ON_ERROR);
        self::need((string)$h['id']==='151010' && (string)$h['country']['id']==='1'
            && (string)$h['region']['id']==='5' && hash('sha256',strtoupper(trim($h['name'])))===$row['nameSha256']);
        $own=(new AnyTourCanonicalCatalog($db))->read([7300])['items'][0]??null;
        $stable=is_array($own) && ($own['id']??null)===7300 && hash('sha256',AnyTourProfileEnrichmentV1::json($own))
            ==='7284efd81ea94d7f4385ac192b2ecd4582be4e9b6412c69d332feeb03bfca5e4';
        return ['id'=>151010,'ownId'=>7300,'rawSha256'=>$row['rawSha256'],
            'nativeE7'=>self::coordinatePair($h['common']??null),
            'canonicalE7'=>$stable ? self::coordinatePair($own['coordinates']??null) : null,
            'importAllowed'=>false];
    }

    private static function nextRow(PDO $db,int $id): array
    {
        $q=$db->prepare('SELECT manual_json,revision,state,source_sha256,SHA2(source_json,256) AS rawHash,
            SHA2(content_json,256) AS contentHash,SHA2(discovery_json,256) AS discoveryHash
            FROM local_tv_hotels WHERE id=?');
        $q->execute([$id]);
        $r=$q->fetch(PDO::FETCH_ASSOC);
        self::need($r && $r['state']==='ready' && $r['rawHash']!==null && $r['rawHash']===$r['source_sha256']);
        $r['revision']=(int)$r['revision'];
        return $r;
    }

    private static function visible(LocalTvCatalogV1 $tv,int $id): array
    {
        $own=self::PAIRS[$id];
        $direct=$tv->read([$id]);
        $linked=$tv->read([$own],true);
        self::need(count($direct['items'])===1 && $direct['items'][0]['id']===$id && $direct['items']===$linked['items']
            && $linked['links']===[['oldLocalId'=>$own,'tourvisorHotelId'=>$id]]);
        return $direct['items'][0];
    }

    private static function snapshot(PDO $db,LocalTvCatalogV1 $tv): array
    {
        $rows=anytour_cover3_current_read($db);
        $states=AnyTourCover3Acquire::plan($db,AnyTourCover3Acquire::digests($rows));
        $byId=array_column($rows,null,'tvId');
        $before=[];
        foreach (self::PAIRS as $id=>$own) {
            $row=$byId[$id];
            self::need($states[$id]==='eligible' && !$row['conflict'] && $row['ownId']===$own
                && $row['profile']['revision']===self::REVISIONS[$id]);
            $next=self::nextRow($db,$id);
            $manual=json_decode($next['manual_json'],true,32,JSON_THROW_ON_ERROR);
            self::need(is_array($manual) && (!$manual || !array_is_list($manual)));
            foreach (array_keys($manual) as $path) {
                self::need(is_string($path) && !in_array(explode('.',$path,2)[0],['images','primaryImage','photoDetails'],true));
            }
            $item=self::visible($tv,$id);
            self::need($next['revision']===3 && $item['revision']===3 && $item['contentState']==='ready'
                && ($item['primaryImage']??null)===null && $item['images']===[]
                && $next['rawHash']===$row['local']['rawSha256'] && $next['discoveryHash']===$row['local']['discoverySha256']);
            $before[$id]=['next'=>$next,'match'=>$row['match'],'catalog'=>$row['catalog'],'details'=>$row['details'],
                'profileSha256'=>$row['profile']['profileSha256']];
        }
        return $before;
    }

    private static function checkPlan(array $plan,array $before,array $media): array
    {
        $items=array_column($plan['selected'],null,'localHotelId');
        self::need(count($items)===2 && count($plan['selected'])===2 && $plan['writes']===0);
        foreach (self::PAIRS as $id=>$own) {
            $item=$items[$id];
            self::need($item['anytourHotelId']===$own && $item['expectedRevision']===self::REVISIONS[$id]
                && $item['expectedProfileSha256']===$before[$id]['profileSha256']
                && hash('sha256',$item['beforeProfileJson'])===$item['expectedProfileSha256']
                && $item['patch']===$media[$id] && is_array($item['coverReview']['nativeGallery']??null));
        }
        return $items;
    }

    /** The initial revision inspector covers only rev 1/2. HC-1 verifies the new
     * provenance chain. Independently recheck both resolvers and MATCH decisions. */
    private static function bridges(PDO $db,array $before): array
    {
        $rows=array_column(anytour_cover3_current_read($db),null,'tvId');
        foreach (self::PAIRS as $id=>$own) {
            $row=$rows[$id];
            self::need($row['legacyOwnId']===$own && $row['aliasOwnId']===$own && $row['resolverOwnId']===$own
                && $row['reverseOwnIds']===[$own] && $row['reverseTvId']===$id && $row['resolvedTvId']===$id
                && $row['snapshotHashOk'] && $row['match']===$before[$id]['match']
                && $row['catalog']===$before[$id]['catalog'] && $row['details']===$before[$id]['details']
                && $row['profile']['active'] && $row['profile']['profileHashOk']
                && $row['profile']['revision']===self::REVISIONS[$id]+1);
        }
        return $rows;
    }

    /** Disposition of the immutable, timed-out run. Never edit or consume it again. */
    private static function previous(string $path): ?array
    {
        self::$phase='RECONCILE';
        self::need(realpath($path)===$path && is_dir($path) && is_readable($path));
        $names=scandir($path);
        self::need(is_array($names) && !in_array('gallery.json',$names,true));
        $reserved=json_decode(self::bytes($path.'/reservation.json'),true,8,JSON_THROW_ON_ERROR);
        self::need($reserved['operation_id']===self::PREVIOUS && $reserved['mode']==='local-tv-content-v1'
            && $reserved['source_sha']==='c1ae8a7070506b5664aa84dc3a5d1e15216022d5'
            && is_int($reserved['reserved_at']) && $reserved['reserved_at']>=1798565092 && $reserved['reserved_at']<=1798565410
            && hash('sha256',self::bytes($path.'/result.json'))==='e0565f218ff74cbc1d4a205bb2623c906d45a226a80bb22e4c836fcba127a634'
            && hash('sha256',self::bytes($path.'/installed-source.json'))==='6d35f760c289bd7fc7ea2aea8904a5dfff990cfa241f29e518f22a1d4a364d39');
        // The previous writer could not reach apply before creating this exclusive,
        // fsync'd file. A present backup must match the complete, intact plan.
        if (!in_array('gallery-before.json',$names,true)) return null;
        $backup=$path.'/gallery-before.json';
        $bytes=self::bytes($backup);
        $data=json_decode($bytes,true,512,JSON_THROW_ON_ERROR);
        self::need((fileperms($backup)&0777)===0600 && $bytes===self::json($data)."\n"
            && array_keys($data)===['before','plan'] && $data['plan']['status']==='prepared_read_only'
            && $data['plan']['writes']===0 && $data['plan']['supplierCalls']===0);
        $core=$data['plan'];
        unset($core['status'],$core['writes'],$core['supplierCalls'],$core['planSha256']);
        self::need(hash('sha256',AnyTourProfileEnrichmentV1::json($core))===$data['plan']['planSha256']);
        return $data;
    }

    private static function approval(string $operation,string $sha,string $base,string $control): ?array
    {
        self::$phase='APPROVAL';
        if ($operation===self::CHECK) {
            self::need($sha==='');
            return null;
        }
        self::need($operation===self::OPERATION && preg_match('/^[a-f0-9]{64}$/D',$sha)===1);
        $path=$base.'/'.self::CHECK;
        $bytes=self::bytes($path.'/gallery.json');
        self::need(hash('sha256',$bytes)===$sha);
        $review=json_decode($bytes,true,32,JSON_THROW_ON_ERROR);
        self::need($bytes===self::json($review)."\n" && $review['operation']===self::CHECK
            && $review['database']===self::DATABASE && $review['control']===$control && $review['source']===self::SOURCE
            && $review['writes']===0 && is_int($review['through']) && is_int($review['observed'])
            && $review['through']<=$review['observed'] && $review['observed']<=time() && time()-$review['through']<3600);
        return $review;
    }

    /** HC-1 commits update and provenance atomically. The NEXT writer increments the
     * revision on every edit. Prove neither changed, even if the old backup exists. */
    private static function reconcile(PDO $db,array $before,?array $old,array $media): void
    {
        self::$phase='RECONCILE';
        $q=$db->prepare('SELECT COUNT(*) FROM anytour_hotel_sources WHERE namespace=? AND external_key=?');
        foreach (self::PAIRS as $id=>$own) {
            $q->execute([AnyTourProfileEnrichmentV1::PROVENANCE_NAMESPACE,$own.':'.(self::REVISIONS[$id]+1)]);
            self::need((int)$q->fetchColumn()===0);
        }
        if ($old!==null) {
            self::need($old['before']===$before);
            self::checkPlan($old['plan'],$before,$media);
        }
    }

    private static function checkpoint(array $before,?array $old,int $cutoff,array $plan,array $items,array $media): array
    {
        $rows=[];
        foreach (self::PAIRS as $id=>$own) {
            $photos=$media[$id]['images'];
            $rows[]=['id'=>$id,'ownId'=>$own,'count'=>count($photos),
                'rawSha256'=>$items[$id]['coverReview']['nativeGallery']['rawSha256'],
                'revision'=>self::REVISIONS[$id],'tvRevision'=>$before[$id]['next']['revision'],
                'profileSha256'=>$before[$id]['profileSha256'],
                'mediaSha256'=>hash('sha256',self::json($photos)),'readback'=>true];
        }
        return ['writes'=>0,'planSha256'=>$plan['planSha256'],'rows'=>$rows,'through'=>$cutoff,
            'snapshotSha256'=>hash('sha256',self::json(['before'=>$before,'previousPlan'=>$old['plan']['planSha256']??null])),
            'previousBackup'=>$old!==null];
    }

    private static function confirm(array $checkpoint,array $review): void
    {
        self::$phase='APPROVAL';
        foreach (self::sorted($checkpoint) as $k=>$value) self::need(array_key_exists($k,$review) && $review[$k]===$value);
    }

    private static function run(PDO $db,string $dir,array $targets,array $media,?array $old,?array $review): array
    {
        self::$phase='LOCK';
        self::need(!$db->inTransaction() && (int)$db->query("SELECT GET_LOCK('anytour-local-tv-daily',0)")->fetchColumn()===1);
        try {
            self::$phase='SNAPSHOT';
            $tv=new LocalTvCatalogV1($db);
            $writer=new AnyTourProfileEnrichmentV1($db);
            $before=self::snapshot($db,$tv);
            self::reconcile($db,$before,$old,$media);
            self::$phase='PLAN';
            $cutoff=$review['through']??time();
            $through=gmdate('Y-m-d\TH:i:s\Z',$cutoff);
            $plan=$writer->plan(2,$through,$targets,false);
            $items=self::checkPlan($plan,$before,$media);
            $checkpoint=self::checkpoint($before,$old,$cutoff,$plan,$items,$media);
            self::$phase='BACKUP';
            self::save($dir.'/gallery-before.json',compact('before','plan'));
            self::need(self::snapshot($db,$tv)===$before
                && (int)$db->query("SELECT IS_USED_LOCK('anytour-local-tv-daily')=CONNECTION_ID()")->fetchColumn()===1);

            if ($review===null) return $checkpoint;
            self::confirm($checkpoint,$review);
            // The canonical writer owns its serializable transaction. The NEXT writer
            // owns each revision-checked commit. Stop on any uncertainty, never replay.
            self::$phase='APPLY';
            $sha=$plan['planSha256'];
            $result=$writer->apply(self::OPERATION,2,$through,$sha,$targets,false);
            self::need($result['status']==='committed_verified' && $result['profilesUpdated']===2
                && $result['fieldCounts']===['images'=>2,'primaryImage'=>2] && $result['provenanceWrites']===2
                && !$result['mappingWrites'] && !$result['legacyWrites'] && !$result['supplierCalls']);
            self::$phase='NEXT';
            $expected=[];
            foreach (self::PAIRS as $id=>$own) {
                self::bridges($db,$before);
                $next=self::nextRow($db,$id);
                self::need($next===$before[$id]['next']);
                $manual=json_decode($next['manual_json'],true,32,JSON_THROW_ON_ERROR);
                $next['manual_json']=self::json($manual+$media[$id]);
                $next['revision']++;
                $expected[$id]=$next;
                $tv->setManualFields($id,$media[$id],3);
                self::need(self::nextRow($db,$id)===$next);
            }

            self::$phase='READBACK';
            self::need($writer->plan(2,$through,$targets,false)['selected']===[]);
            $observed=self::bridges($db,$before);
            $catalog=new AnyTourCanonicalCatalog($db);
            $rows=[];
            foreach (self::PAIRS as $id=>$own) {
                $read=$catalog->readLegacyProfiles([$id]);
                $ownItem=$read['items'][0];
                $item=self::visible($tv,$id);
                $want=array_replace(json_decode($items[$id]['beforeProfileJson'],true,512,JSON_THROW_ON_ERROR),$media[$id]);
                $hash=hash('sha256',AnyTourProfileEnrichmentV1::json($want));
                self::need($read['links']===[['legacyHotelId'=>$id,'anytourHotelId'=>$own]]
                    && $ownItem['id']===$own && $ownItem['revision']===self::REVISIONS[$id]+1
                    && $hash===$observed[$id]['profile']['profileSha256']
                    && $item['revision']===4 && self::nextRow($db,$id)===$expected[$id]);
                foreach ($media[$id] as $key=>$value) self::need($ownItem[$key]===$value && $item[$key]===$value);
                $images=$media[$id]['images'];
                $rows[]=['id'=>$id,'ownId'=>$own,'count'=>count($images),
                    'rawSha256'=>$items[$id]['coverReview']['nativeGallery']['rawSha256'],
                    'revision'=>$ownItem['revision'],'tvRevision'=>$item['revision'],'profileSha256'=>$hash,
                    'mediaSha256'=>hash('sha256',self::json($images)),'readback'=>true];
            }
            return ['writes'=>$result['profileWrites']+$result['provenanceWrites']+count($rows),'planSha256'=>$sha,'rows'=>$rows]+$checkpoint;
        } finally {
            self::need((int)$db->query("SELECT RELEASE_LOCK('anytour-local-tv-daily')")->fetchColumn()===1);
        }
    }

    private static function binding(PDO $db): string
    {
        $identity=$db->query('SELECT DATABASE() AS dbname, @@server_uuid AS uuid, CURRENT_USER() AS account,
            CURRENT_ROLE() AS roles')->fetch(PDO::FETCH_ASSOC);
        self::need(!$db->inTransaction() && $db->getAttribute(PDO::ATTR_ERRMODE)===PDO::ERRMODE_EXCEPTION
            && hash('sha256',self::json(['database'=>$identity['dbname'],'serverUuid'=>$identity['uuid']]))===self::DATABASE
            && ini_get('serialize_precision')==='-1');
        return hash('sha256',self::json($identity));
    }

    public static function cli(): void
    {
        umask(0077);
        $home=getenv('HOME');
        $site=$home.'/www/anytoour.ru';
        $base=$home.'/.anytoour-int-executor';
        $operation=getenv('LOCAL_GALLERY_OPERATION');
        self::need(in_array($operation,[self::CHECK,self::OPERATION],true));
        $dir=$base.'/'.$operation;
        $prior=$base.'/'.AnyTourCover3Acquire::OPERATION;
        $stage=$dir.'/source';
        $control=getenv('LOCAL_GALLERY_CONTROL');
        self::need($home && realpath($dir)===$dir && realpath($site)===$site && realpath($prior)===$prior
            && __FILE__===$stage.'/scripts/catalog/anytour_cover3_gallery.php'
            && preg_match('/^[a-f0-9]{40}$/D',$control)===1 && getenv('LOCAL_GALLERY_SOURCE')===self::SOURCE
            && !file_exists($stage.'/v2/config.php') && !is_link($stage.'/v2/config.php')
            && !file_exists($dir.'/gallery.json') && !is_link($dir.'/gallery.json'));
        $reservation=json_decode(self::bytes($dir.'/reservation.json'),true,8,JSON_THROW_ON_ERROR);
        $age=time()-$reservation['reserved_at'];
        self::need($reservation['operation_id']===$operation && $reservation['source_sha']===self::SOURCE
            && $reservation['mode']==='local-tv-content-v1' && $age>=0 && $age<120);
        self::$phase='EVIDENCE';
        $parent=self::parent(self::bytes($prior.'/cover3.json'));
        self::need(self::sorted(AnyTourCover3Acquire::runtime($site))===self::sorted($parent['runtimeAfter']));
        require_once $stage.'/v2/data/anytour-profile-enrichment-v1.php';
        require_once $stage.'/v2/data/local-tv-catalog-v1.php';
        $manifest=json_decode(self::bytes(__DIR__.'/anytour-cover3-gallery-approved.json'),true,32,JSON_THROW_ON_ERROR);
        self::need(array_keys($manifest)===['targets']);
        $targets=$manifest['targets'];
        $media=self::evidence($targets,$parent,$prior);
        $old=self::previous($base.'/'.self::PREVIOUS);
        $review=self::approval($operation,(string)getenv('LOCAL_GALLERY_REVIEW'),$base,$control);
        self::$phase='CONNECT';
        $_SERVER['DOCUMENT_ROOT']=$site;
        require $site.'/data/db-v1.php';
        $db=v2_data_db();
        self::need(in_array($site.'/config.php',get_included_files(),true));
        $binding=self::binding($db);
        // No plan may silently scan the entire observation ledger or wait on an unrelated lock.
        self::$phase='TIME';
        $db->exec('SET SESSION max_execution_time=30000');
        $db->exec('SET SESSION innodb_lock_wait_timeout=12');
        $db->exec('SET SESSION lock_wait_timeout=12');
        if ($operation===self::CHECK) {
            self::$phase='READONLY';
            $db->exec('SET SESSION TRANSACTION READ ONLY');
            self::need($review===null && (int)$db->query('SELECT @@session.transaction_read_only')->fetchColumn()===1);
        } else self::need(is_array($review));
        self::$phase='EVIDENCE';
        $match=self::matchEvidence($db,$parent,$prior);
        if ($review!==null) self::need(self::sorted($match)===$review['matchEvidence']);
        $result=self::run($db,$dir,$targets,$media,$old,$review);
        $result['matchEvidence']=$match;
        self::$phase='RECEIPT';
        self::need(self::binding($db)===$binding && self::sorted(AnyTourCover3Acquire::runtime($site))===self::sorted($parent['runtimeAfter']));
        $result+=['operation'=>$operation,'source'=>self::SOURCE,'control'=>$control,
            'database'=>self::DATABASE,'observed'=>time()];
        echo self::save($dir.'/gallery.json',self::sorted($result));
    }
}

if (realpath((string)($_SERVER['SCRIPT_FILENAME'] ?? ''))===__FILE__) {
    ini_set('display_errors','0');
    try {
        if ($argc!==1) throw new RuntimeException('CLI_SCOPE');
        AnyTourCover3Gallery::cli();
    } catch (Throwable $e) {
        $phase=AnyTourCover3Gallery::phase();
        if ($e instanceof PDOException && in_array((int)($e->errorInfo[1]??0),[1205,3024],true)) $phase='TIME';
        if ($phase==='PLAN' && preg_match('/^(HC1_|ANYTOUR_PROFILE_ENRICH_|SYNC_)[A-Z0-9_]+$/D',$e->getMessage())) {
            $phase='HC1_OTHER';
            foreach (['ORIGIN','TIME','DRIFT','MANUAL','SCHEMA','PAIR','PROFILE','ALIAS'] as $label) {
                if (str_contains($e->getMessage(),'_'.$label)) { $phase='HC1_'.$label; break; }
            }
        }
        fwrite(STDERR,"GALLERY_FAILED_".$phase."\n");
        exit(1);
    }
}
