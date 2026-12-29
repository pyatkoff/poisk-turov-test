<?php
/** Five reviewed photos. Requires a separate verified registry link. No acquisition or link writer. */
declare(strict_types=1);
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }

final class AnaneaPhotoRunner
{
    private const SOURCE='7272934d307b445bb063e3d3659ee3fd3a397b92';
    private const OP='int-andromeda-local-ananea-photos-20261229-v1';
    private const DATABASE='4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d';
    private const APPROVAL='13bbc6cc8891df28d452dc84898a3e31ceeeda709542f1cfd3bdc93a682c225f';
    private const LINK_SHA='32a0559eb63709d6e09420c9ff50e80ca66147d1a14b55f0c547127071b15834';
    private const REGISTRY='d162c7209bdb516cca723b5d3fb11c7f1bc67ec29c5f69e6fc7b27ffe3616804';
    private const RESULT_PROFILE='ae00016a1d1a8274b6a05c049589f64074e811e09bf9a0df7efa02c72ec0caf5';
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

    /** Recheck both directions, the accepted provider keys and the complete source chain.
     * Only the known effects of this operation may differ during the final HC-1 readback. */
    private static function occupancy(PDO $db,array $link): bool
    {
        $s=AnyTourAnaneaIdentityRead::insideTransaction($db);
        self::need($s['toTv']===[151010] && $s['toOld']===[7300]);
        $s['toTv']=$s['toOld']=[];
        $row=$db->query('SELECT snapshot_json,snapshot_sha256,migration_issues_json,migrated_at
            FROM local_tv_legacy_links WHERE old_local_id=7300 AND tv_id=151010')->fetch(PDO::FETCH_ASSOC);
        self::need($row && $row['snapshot_sha256']===$link['historySha256'] && $row['migrated_at']===$link['migratedAt']
            && $row['migration_issues_json']===LocalTvCatalogV1::json(['preservedFields'=>[],'originKnown'=>true]));
        self::$phase='trigger_visibility';
        AnyTourAnaneaGuards::noTriggers($db,['local_tv_legacy_links','local_tv_hotels','anytour_hotels','anytour_hotel_sources']);
        self::$phase='original_import';
        self::need(hash('sha256',$row['snapshot_json'])===$link['historySha256']);
        $archived=json_decode($row['snapshot_json'],true,64,JSON_THROW_ON_ERROR);
        $records=array_column($archived['sources'],null,'namespace');
        $seed=json_decode($records['legacy_catalog']['source_json'],true,64,JSON_THROW_ON_ERROR);
        self::need($seed['id']===151010 && $archived['profile']['id']===7300 && $archived['profile']['revision']===1
            && $archived['profile']['profile_json']===AnyTourCanonicalCatalog::json(AnyTourCanonicalCatalog::initialProfile($seed)));
        self::$phase='occupancy';
        $done=$s['revision']===2;
        if ($done) {
            self::need($s['valid'] && $s['manual'] && $s['tvRevision']===2 && count($s['pins'])===3
                && $s['profileHash']===self::RESULT_PROFILE);
            $last=array_pop($s['pins']);
            self::need($last['kind']==='other' && $last['valid'] && $last['own']===7300
                && $last['keyHash']===hash('sha256','7300:2')
                && $last['viaHash']===hash('sha256',AnyTourProfileEnrichmentV1::PROVENANCE_ACQUIRED_VIA));
            $s['revision']=$s['tvRevision']=1;
            $s['manual']=false;
            $s['profileHash']='24083dbb92d2239ba23e8cc7fb59464ae012fec2ac0c0128243633e1e7dca12f';
        }
        self::need(AnyTourAnaneaIdentityRead::fingerprint($s)===self::REGISTRY);
        return $done;
    }

    private static function publish(PDO $db,string $dir,array $link,array $target,string $raw,int $through): array
    {
        $gallery=$target['coverReview']['nativeGallery'];
        $urls=array_column($gallery['images'],'url');
        $post=false;
        $evidence=static function(PDO $connection,int $own,int $tv,array $incoming) use($db,$link,$gallery,$raw,&$post) {
            $step=self::$phase;
            self::need($connection===$db && $own===7300 && $tv===151010 && $db->inTransaction()
                && AnyTourProfileEnrichmentV1::json($incoming)===AnyTourProfileEnrichmentV1::json($gallery)
                && self::occupancy($db,$link)===$post);
            self::$phase=$step;
            return ['approved'=>true,'images'=>$gallery['images'],'bytes'=>$raw,'observedAt'=>$gallery['observedAt'],
                'receiptSha256'=>$link['receiptSha256']];
        };
        $engine=AnyTourProfileEnrichmentV1::forAcceptedLink($db,$evidence);
        $utc=gmdate('Y-m-d\TH:i:s\Z',$through);
        self::$phase='plan';
        $plan=$engine->plan(1,$utc,[$target]);
        self::need($plan['status']==='prepared_read_only' && $plan['writes']===0 && $plan['supplierCalls']===0
            && count($plan['selected'])===1 && $plan['scannedProfiles']===1 && $plan['activeProfiles']===1);
        $candidate=$plan['selected'][0];
        self::need($candidate['anytourHotelId']===7300 && $candidate['localHotelId']===151010
            && $candidate['expectedRevision']===1 && !$candidate['preservedConflicts']
            && $candidate['expectedProfileSha256']==='24083dbb92d2239ba23e8cc7fb59464ae012fec2ac0c0128243633e1e7dca12f'
            && $candidate['detailsFetchedAt']===gmdate('Y-m-d H:i:s',$gallery['observedAt'])
            && count($candidate['patch'])===2 && $candidate['patch']['images']===$urls
            && $candidate['patch']['primaryImage']===$urls[0]);
        $previous=json_decode($candidate['beforeProfileJson'],true,128,JSON_THROW_ON_ERROR);
        self::need(hash('sha256',AnyTourProfileEnrichmentV1::json(array_replace($previous,$candidate['patch'])))===self::RESULT_PROFILE);
        self::$phase='backup';
        $next=$db->query('SELECT * FROM local_tv_hotels WHERE id=151010')->fetch(PDO::FETCH_ASSOC);
        self::need($next && $next['manual_json']==='{}' && $next['state']==='pending' && (int)$next['revision']===1);
        $backup=AnyTourProfileEnrichmentV1::json(['before'=>$candidate['beforeProfileJson'],'next'=>$next,
            'linkReceiptSha256'=>$link['receiptSha256'],'plan'=>$plan])."\n";
        self::save($dir.'/before.json',$backup);
        self::$phase='apply';
        $r=$engine->apply(self::OP,1,$utc,$plan['planSha256'],[$target]);
        self::$phase='readback';
        self::need($r['status']==='committed_verified' && $r['profilesUpdated']===1 && $r['profileWrites']===1
            && $r['localTvProfilesUpdated']===1 && $r['provenanceWrites']===1 && $r['legacyLinkWrites']===0
            && $r['fieldCounts']===['images'=>1,'primaryImage'=>1] && $r['legacyWrites']===0
            && $r['mappingWrites']===0 && $r['supplierCalls']===0);
        $post=true;
        $after=$engine->plan(1,$utc,[$target]);
        self::need($after['selected']===[] && $after['scannedProfiles']===1 && $after['activeProfiles']===1);
        $catalog=new LocalTvCatalogV1($db);
        $own=(new AnyTourCanonicalCatalog($db))->readLegacyProfiles([151010])['items'][0];
        $direct=$catalog->read([151010])['items'][0];
        self::need($direct===$catalog->read([7300],true)['items'][0] && $own['images']===$urls && $direct['images']===$urls
            && $own['primaryImage']===$urls[0] && $direct['primaryImage']===$urls[0]);
        $media=LocalTvCatalogV1::json(['primaryImage'=>$urls[0],'images'=>$urls]);
        $next['manual_json']=$media;
        $next['revision']=2;
        self::need($next===$db->query('SELECT * FROM local_tv_hotels WHERE id=151010')->fetch(PDO::FETCH_ASSOC));
        $origin=$db->query("SELECT source_json,source_sha256 FROM anytour_hotel_sources
            WHERE anytour_hotel_id=7300 AND external_key='7300:2' AND namespace='profile_enrichment:legacy_saved_v1'")
            ->fetch(PDO::FETCH_ASSOC);
        $record=json_decode($origin['source_json'],true,128,JSON_THROW_ON_ERROR);
        self::need(hash('sha256',$origin['source_json'])===$origin['source_sha256'] && $record['operation']===self::OP
            && $record['source_raw_sha256']===$gallery['rawSha256'] && $record['result_profile_sha256']===self::RESULT_PROFILE
            && $record['fields_filled']===['images','primaryImage'] && $record['details_fetched_at']===$candidate['detailsFetchedAt']);
        return ['revision'=>2,'tvRevision'=>2,'photos'=>count($urls),'id'=>151010,'ownId'=>7300,
            'linksChanged'=>0,'profileWrites'=>1,'localTvWrites'=>1,'provenanceWrites'=>1,'repeatSelected'=>0,
            'linkReceiptSha256'=>$link['receiptSha256'],'sourceRawSha256'=>$gallery['rawSha256'],
            'observedAt'=>$gallery['observedAt'],'planSha256'=>$plan['planSha256'],'backupSha256'=>hash('sha256',$backup),
            'canonicalSha256'=>hash('sha256',AnyTourProfileEnrichmentV1::json($own)),
            'nextSha256'=>hash('sha256',AnyTourProfileEnrichmentV1::json($direct)),
            'originSha256'=>$origin['source_sha256'],'selectionSha256'=>self::APPROVAL,
            'triggerVisibility'=>true,'unmodifiedImport'=>true,'readback'=>true,'through'=>$through,'status'=>'committed_verified'];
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
        $output=$dir.'/photos.json';
        $control=(string)getenv('ANANEA_CONTROL');
        self::need($home!=='' && realpath($home)===$home && realpath($site)===$site && realpath($stage)===$stage
            && getcwd()===$site && __FILE__===$stage.'/scripts/catalog/anytour_ananea_photos.php'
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
        self::$phase='binding';
        require_once $site.'/data/db-v1.php';
        $db=v2_data_db();
        self::need((new ReflectionFunction('v2_data_db'))->getFileName()===$site.'/data/db-v1.php'
            && in_array($site.'/config.php',get_included_files(),true));
        $db->exec('SET SESSION max_execution_time=30000');
        $db->exec('SET SESSION innodb_lock_wait_timeout=5');
        $db->exec('SET SESSION lock_wait_timeout=8');
        $binding=self::binding($db);
        self::$phase='transaction';
        $data=self::publish($db,$dir,$link,$target,$raw,$reservation['reserved_at']);
        self::$phase='receipt';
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
        AnaneaPhotoRunner::cli();
    } catch (Throwable $e) {
        fwrite(STDERR,"ANANEA_PHOTOS_FAILED_".AnaneaPhotoRunner::$phase."\n");
        exit(1);
    }
}
