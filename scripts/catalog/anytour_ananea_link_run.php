<?php
/** One separately approved registry link. No native/profile/status updates. */
declare(strict_types=1);
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }

final class AnaneaLinkRunner
{
    private const SOURCE='06cc9811ad2039821b4fb61c20e4de426273742a';
    private const OP='int-andromeda-local-ananea-link-20261229-v1';
    private const DATABASE='4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d';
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

    public static function cli(): void
    {
        umask(0077);
        $home=(string)getenv('HOME');
        $site=$home.'/www/anytoour.ru';
        $base=$home.'/.anytoour-int-executor';
        $dir=$base.'/'.self::OP;
        $stage=$dir.'/source';
        $output=$dir.'/link.json';
        $control=(string)getenv('ANANEA_CONTROL');
        self::need($home!=='' && realpath($home)===$home && realpath($site)===$site && realpath($stage)===$stage
            && getcwd()===$site && __FILE__===$stage.'/scripts/catalog/anytour_ananea_link_run.php'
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
        require_once $stage.'/v2/data/anytour-canonical-catalog-v1.php';
        require_once __DIR__.'/anytour_ananea_link.php';
        self::$phase='evidence';
        $parent=self::bytes($base.'/int-andromeda-local-ananea-identity-20261229-v1/ananea.json');
        self::need(hash('sha256',$parent)==='bc765523b01d7d7fd8d2671c20a5c2f1934f1560db343f7501b3b07cc3d30180'
            && json_decode($parent,true,64,JSON_THROW_ON_ERROR)['snapshotSha256']===AnyTourAnaneaLink::PROPOSED['registry']);
        $retained=self::bytes($base.'/int-andromeda-local-cover3-native-20261229-v1/151010-response.json');
        self::need(str_ends_with($retained,"\n") && hash('sha256',substr($retained,0,-1))===AnyTourAnaneaLink::PROPOSED['native']);
        self::$phase='binding';
        require_once $site.'/data/db-v1.php';
        $db=v2_data_db();
        self::need((new ReflectionFunction('v2_data_db'))->getFileName()===$site.'/data/db-v1.php'
            && in_array($site.'/config.php',get_included_files(),true));
        $db->exec('SET SESSION max_execution_time=12000');
        $db->exec('SET SESSION innodb_lock_wait_timeout=5');
        $db->exec('SET SESSION lock_wait_timeout=8');
        $binding=self::binding($db);
        self::$phase='transaction';
        $data=AnyTourAnaneaLink::run($db,substr($retained,0,-1));
        self::$phase='receipt';
        self::need(!$db->inTransaction() && $binding===self::binding($db));
        $data+=['operation'=>self::OP,'source'=>self::SOURCE,'control'=>$control,
            'observed'=>time(),'database'=>self::DATABASE];
        if (isset($data['evidence'])) ksort($data['evidence'],SORT_STRING);
        ksort($data,SORT_STRING);
        $json=json_encode($data,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES)."\n";
        $fp=fopen($output,'xb');
        self::need($fp!==false);
        try { self::need(fwrite($fp,$json)===strlen($json) && fflush($fp) && fsync($fp)); }
        finally { fclose($fp); }
        self::need(self::bytes($output)===$json);
        echo $json;
    }
}

if (realpath((string)($_SERVER['SCRIPT_FILENAME']??''))===__FILE__) {
    ini_set('display_errors','0');
    try {
        if ($argc!==1) throw new RuntimeException('SCOPE');
        AnaneaLinkRunner::cli();
    } catch (Throwable $e) {
        fwrite(STDERR,"ANANEA_LINK_FAILED_".AnaneaLinkRunner::$phase."\n");
        exit(1);
    }
}
