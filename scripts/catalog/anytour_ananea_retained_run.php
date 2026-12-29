<?php
/** Initial import of one sealed hotel response. No acquisition, canonical write or link writer. */
declare(strict_types=1);
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }

final class AnaneaRetainedRunner
{
    private const SOURCE='d8a6f0e3956a20472cefcefe512030adde389e93';
    private const OP='int-andromeda-local-ananea-retained-20261229-v1';
    private const DATABASE='4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d';
    private const APPROVAL='13bbc6cc8891df28d452dc84898a3e31ceeeda709542f1cfd3bdc93a682c225f';
    private const LINK_SHA='32a0559eb63709d6e09420c9ff50e80ca66147d1a14b55f0c547127071b15834';
    private const REGISTRY='d162c7209bdb516cca723b5d3fb11c7f1bc67ec29c5f69e6fc7b27ffe3616804';
    private const PHOTOS='9bf8cfa004e5cf79e5f970ad3751d582f33075ccf75e68e2062350d890c02fa3';
    public static string $phase='scope';

    private static function need(bool $ok): void
    {
        if (!$ok) throw new RuntimeException('HOLD');
    }

    private static function bytes(string $path): string
    {
        self::need(realpath($path)===$path && is_file($path) && (fileperms($path)&0777)===0600
            && stat($path)['nlink']===1 && filesize($path)>0 && filesize($path)<=1048577);
        return file_get_contents($path);
    }

    private static function binding(PDO $db): string
    {
        $r=$db->query('SELECT DATABASE() selected_database, @@server_uuid server_uuid,
            CURRENT_USER() account, CURRENT_ROLE() roles')->fetch(PDO::FETCH_ASSOC);
        self::need(AnyTourAnaneaIdentityRead::fingerprint(['database'=>$r['selected_database'],
            'serverUuid'=>$r['server_uuid']])===self::DATABASE);
        return AnyTourAnaneaIdentityRead::fingerprint($r);
    }

    private static function save(string $path,string $bytes): void
    {
        $fp=fopen($path,'xb');
        self::need($fp!==false);
        try { self::need(fwrite($fp,$bytes)===strlen($bytes) && fflush($fp) && fsync($fp)); }
        finally { fclose($fp); }
        self::need(self::bytes($path)===$bytes);
    }

    public static function cli(): void
    {
        umask(0077);
        $home=(string)getenv('HOME');
        $site=$home.'/www/anytoour.ru';
        $base=$home.'/.anytoour-int-executor';
        $dir=$base.'/'.self::OP;
        $stage=$dir.'/source';
        $output=$dir.'/retained.json';
        $control=(string)getenv('ANANEA_CONTROL');
        self::need($home!=='' && realpath($home)===$home && realpath($site)===$site && realpath($stage)===$stage
            && getcwd()===$site && __FILE__===$stage.'/scripts/catalog/anytour_ananea_retained_run.php'
            && preg_match('/^[a-f0-9]{40}$/D',$control)===1 && !file_exists($output) && !is_link($output));
        $reservation=json_decode(self::bytes($dir.'/reservation.json'),true,8,JSON_THROW_ON_ERROR);
        self::need($reservation['operation_id']===self::OP && $reservation['source_sha']===self::SOURCE
            && $reservation['mode']==='local-tv-content-v1' && is_int($reservation['reserved_at'])
            && time()>=$reservation['reserved_at'] && time()-$reservation['reserved_at']<120);
        foreach (array_keys(getenv()) as $key) self::need(!str_starts_with($key,'ANYTOUR_DATA_'));
        self::need(!function_exists('v2_data_db') && !in_array($site.'/config.php',get_included_files(),true));
        $_SERVER['DOCUMENT_ROOT']=$site;
        define('MATCH_PROVIDER_EVIDENCE_EXPORT_LIBRARY_ONLY',true);
        require_once $stage.'/scripts/diagnostics/hotel_match_provider_evidence_current_export_v1.php';
        require_once $stage.'/v2/data/anytour-provider-identity-bridge-v1.php';
        require_once $stage.'/app/integrations/anex-search-mapping-registry.php';
        require_once $stage.'/v2/data/local-tv-catalog-v1.php';
        require_once __DIR__.'/anytour_ananea_identity_read.php';
        require_once __DIR__.'/anytour_ananea_guards.php';
        require_once $stage.'/v2/data/anytour-profile-enrichment-v1.php';
        self::$phase='evidence';
        $parent=self::bytes($base.'/int-andromeda-local-ananea-identity-20261229-v1/ananea.json');
        self::need(hash('sha256',$parent)==='bc765523b01d7d7fd8d2671c20a5c2f1934f1560db343f7501b3b07cc3d30180'
            && json_decode($parent,true,64,JSON_THROW_ON_ERROR)['snapshotSha256']===self::REGISTRY);
        $nativeDir=$base.'/int-andromeda-local-cover3-native-20261229-v1';
        $retained=self::bytes($nativeDir.'/151010-response.json');
        self::need(str_ends_with($retained,"\n"));
        $raw=substr($retained,0,-1);
        $parent=json_decode(self::bytes($nativeDir.'/cover3.json'),true,64,JSON_THROW_ON_ERROR);
        self::need(AnyTourAnaneaIdentityRead::fingerprint($parent)==='df890b55f2507145c615a366a793f82feb529baf0212520872799f28178eba32'
            && $parent['database']===self::DATABASE && $parent['writes']===0);
        $native=$parent['native']['rows'][2];
        $linkRaw=self::bytes($base.'/int-andromeda-local-ananea-link-20261229-v1/link.json');
        self::need(hash('sha256',$linkRaw)===self::LINK_SHA);
        $link=json_decode($linkRaw,true,32,JSON_THROW_ON_ERROR);
        self::need($link['status']==='committed_verified' && $link['profilesUnchanged']===true
            && $link['oldLocalId']===7300 && $link['tvId']===151010 && $link['resolver'] && $link['reverse']
            && $link['forward'] && $link['evidence']['registry']===self::REGISTRY && $link['linkWrites']===1);
        $bytes=self::bytes(__DIR__.'/anytour-ananea-approved.json');
        self::need(hash('sha256',$bytes)===self::APPROVAL);
        $target=json_decode($bytes,true,32,JSON_THROW_ON_ERROR)['targets'][0];
        $gallery=$target['coverReview']['nativeGallery'];
        self::need($gallery['receiptSha256']===$link['receiptSha256'] && $gallery['historySha256']===$link['historySha256']
            && $gallery['rawSha256']===$link['evidence']['native'] && $gallery['rawSha256']===hash('sha256',$raw)
            && $gallery['rawSha256']===$native['rawSha256'] && $native['id']===151010 && $native['outcome']==='verified'
            && $native['attempted']===true && $native['countryId']===1 && $native['regionId']===5
            && $native['observedAt']===$gallery['observedAt'] && $native['observedAt']<=$link['observed']
            && $link['observed']<=$reservation['reserved_at'] && count($gallery['images'])===5);
        foreach ([0,1,2,8,7] as $i=>$offset) self::need($gallery['images'][$i]['url']===$native['photos'][$offset]);
        // The link receipt has no import authority. Admission is a separate owner operation.
        $proof=self::bytes($base.'/int-andromeda-local-ananea-photos-20261229-v1/photos.json');
        self::need(hash('sha256',$proof)===self::PHOTOS && $link['importAllowed']===false);
        $photos=json_decode($proof,true,32,JSON_THROW_ON_ERROR);
        self::need($photos['status']==='committed_verified' && $photos['readback']===true
            && $photos['database']===self::DATABASE && $photos['id']===151010 && $photos['ownId']===7300
            && $photos['revision']===2 && $photos['tvRevision']===2 && $photos['photos']===5
            && $photos['linkReceiptSha256']===$link['receiptSha256'] && $photos['selectionSha256']===self::APPROVAL
            && $photos['sourceRawSha256']===$native['rawSha256'] && $photos['observedAt']===$native['observedAt']
            && $photos['observed']<=$reservation['reserved_at']);
        $pins=['registry'=>self::REGISTRY,'raw'=>$native['rawSha256'],'observed'=>$native['observedAt'],
            'history'=>$link['historySha256'],'migratedAt'=>$link['migratedAt'],'origin'=>$photos['originSha256'],
            'images'=>array_column($gallery['images'],'url')];
        require_once __DIR__.'/anytour_ananea_retained.php';
        AnyTourAnaneaRetained::source($raw,$pins);
        self::$phase='binding';
        require_once $site.'/data/db-v1.php';
        $db=v2_data_db();
        self::need((new ReflectionFunction('v2_data_db'))->getFileName()===$site.'/data/db-v1.php'
            && in_array($site.'/config.php',get_included_files(),true));
        $db->exec('SET SESSION max_execution_time=30000');
        $db->exec('SET SESSION innodb_lock_wait_timeout=5');
        $db->exec('SET SESSION lock_wait_timeout=8');
        $binding=self::binding($db);
        self::$phase='lock';
        self::need((int)$db->query("SELECT GET_LOCK('anytour-local-tv-daily',0)")->fetchColumn()===1);
        try {
            self::$phase='transaction';
            $data=AnyTourAnaneaRetained::apply($db,$dir.'/before.json',$raw,$pins);
            if ($data['status']==='unchanged_verified') self::$phase='already_ready';
            self::need($data['status']==='committed_verified' && $data['writes']===1 && $data['photos']===5);
            self::$phase='receipt';
        } catch (Throwable $e) {
            if (in_array($e->getMessage(),['retained_preflight','source_commit_unknown','post_commit_readback_unknown'],true)) {
                self::$phase=$e->getMessage();
            }
            throw $e;
        } finally {
            self::need((int)$db->query("SELECT RELEASE_LOCK('anytour-local-tv-daily')")->fetchColumn()===1);
        }
        $data+=['id'=>151010,'ownId'=>7300,'revision'=>2,'tvRevision'=>3,'through'=>$reservation['reserved_at'],
            'linksChanged'=>0,'profileWrites'=>0,'localTvWrites'=>1,'provenanceWrites'=>0,'state'=>'ready',
            'readback'=>true,'triggerVisibility'=>true,'unmodifiedImport'=>true,'observedAt'=>$native['observedAt'],
            'linkReceiptSha256'=>$link['receiptSha256'],'selectionSha256'=>self::APPROVAL,'photosSha256'=>self::PHOTOS,
            'sourceRawSha256'=>$native['rawSha256'],'canonicalSha256'=>$photos['canonicalSha256'],
            'beforeNextSha256'=>$photos['nextSha256'],'originSha256'=>$photos['originSha256']];
        self::need(!$db->inTransaction() && $binding===self::binding($db));
        $data+=['operation'=>self::OP,'source'=>self::SOURCE,'control'=>$control,
            'observed'=>time(),'database'=>self::DATABASE];
        ksort($data,SORT_STRING);
        $json=json_encode($data,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES)."\n";
        self::save($output,$json);
        echo $json;
    }
}

if (realpath((string)($_SERVER['SCRIPT_FILENAME']??''))===__FILE__) {
    ini_set('display_errors','0');
    try {
        if ($argc!==1) throw new RuntimeException('SCOPE');
        AnaneaRetainedRunner::cli();
    } catch (Throwable $e) {
        fwrite(STDERR,"ANANEA_RETAINED_FAILED_".AnaneaRetainedRunner::$phase."\n");
        exit(1);
    }
}
