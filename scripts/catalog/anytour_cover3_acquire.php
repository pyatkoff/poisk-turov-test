<?php
/** Read native hotel evidence once. No profile, bridge, content or cache writer. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__.'/anytour_cover3_current_read.php';

final class AnyTourCover3Acquire
{
    public const OPERATION = 'int-andromeda-local-cover3-native-20261229-v1';
    public const SOURCE = '1e5f19caf4364e1fa2d75e04be7a2fa8c63acf65';
    private const DATABASE = '4cd52b85a632855e79a5fafbe4e425d1c3c6a51dba2c995e0a43f976fbc25f1d';
    // Sorted JSON row digests of the verified #5739 receipt, run 52510205773 / 1.
    // 151010 is evidence for MATCH only. Its expected snapshot has NO bridge.
    private const BASELINE = [
        151784=>'7a1e07b7b4ee4a13f8825a8a128587377e27cfb093641a4851bf9b45c1aabdb3',
        162300=>'b420d20c1f444a741d5c47f3e8be50bb9c1983468aeb9941d3e9a617d4d25dc7',
        151010=>'f9b2fac3bc51d675982ce8ca10087550cd5cfa44f472116c02fab7b353177c8e',
    ];
    private static string $phase = 'scope';

    public static function phase(): string { return self::$phase; }
    private static function need(bool $ok): void
    {
        if (!$ok) throw new RuntimeException('COVER3_STOP');
    }

    private static function json(array $data): string
    {
        return json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    private static function sorted(array $record): array
    {
        if (!array_is_list($record)) ksort($record,SORT_STRING);
        foreach ($record as $k=>$v) if (is_array($v)) $record[$k]=self::sorted($v);
        return $record;
    }

    public static function digests(array $rows): array
    {
        $byId=[];
        foreach ($rows as $row) {
            $id=$row['tvId'];
            self::need(is_int($id) && isset(self::BASELINE[$id]) && !isset($byId[$id]));
            $byId[$id]=hash('sha256',self::json(self::sorted($row)));
        }
        self::need(count($byId)===count(self::BASELINE));
        return $byId;
    }

    public static function plan(PDO $db, array $digests): array
    {
        $check=$db->prepare('SELECT next_attempt_at,manual_json FROM local_tv_hotels WHERE id=?');
        $plan=[];
        foreach (self::BASELINE as $id=>$baseline) {
            $check->execute([$id]);
            $row=$check->fetch(PDO::FETCH_ASSOC);
            if (!$row || ($digests[$id]??null)!==$baseline) {
                $plan[$id]='changed_hold';
                continue;
            }
            $manual=json_decode($row['manual_json'],true,32);
            // Empty and null manual overrides are intentional. Never infer permission
            // from public manualFields or from the presence of unrelated manual text.
            if (!is_array($manual) || ($manual && array_is_list($manual))) {
                $plan[$id]='manual_hold';
                continue;
            }
            foreach (array_keys($manual) as $path) {
                if (!is_string($path) || in_array(explode('.',$path,2)[0],['images','primaryImage','photoDetails'],true)) {
                    $plan[$id]='manual_hold';
                    continue 2;
                }
            }
            $cooldown=$row['next_attempt_at'];
            $plan[$id]=$cooldown!==null && $cooldown>gmdate('Y-m-d H:i:s') ? 'cooldown' : 'eligible';
        }
        return $plan;
    }

    /** The lock belongs to this connection for the entire call, including the final read. */
    public static function run(PDO $db, callable $acquire): array
    {
        self::$phase='lock';
        self::need(!$db->inTransaction() && (int)$db->query("SELECT GET_LOCK('anytour-local-tv-daily',0)")->fetchColumn()===1);
        try {
            self::$phase='snapshot';
            $before=self::digests(anytour_cover3_current_read($db));
            $plan=self::plan($db,$before);
            $ids=array_keys($plan,'eligible',true);
            self::$phase='supplier';
            $data=$acquire($ids);
            self::need(array_column($data['rows'],'id')===$ids);
            self::$phase='readback';
            $after=self::digests(anytour_cover3_current_read($db));
            $end=self::plan($db,$after);
            $scope=[];
            foreach ($plan as $id=>$state) {
                $scope[]=['id'=>$id,'state'=>$state,'stable'=>$before[$id]===$after[$id] && $state===$end[$id]];
            }
            return ['scope'=>$scope,'native'=>$data];
        } finally {
            self::need((int)$db->query("SELECT RELEASE_LOCK('anytour-local-tv-daily')")->fetchColumn()===1);
        }
    }

    private static function binding(PDO $db): string
    {
        $identity=$db->query('SELECT DATABASE() AS dbname, @@server_uuid AS uuid, CURRENT_USER() AS account,
            CURRENT_ROLE() AS roles')->fetch(PDO::FETCH_ASSOC);
        self::need(!$db->inTransaction() && $db->getAttribute(PDO::ATTR_ERRMODE)===PDO::ERRMODE_EXCEPTION
            && hash('sha256',self::json(['database'=>$identity['dbname'],'serverUuid'=>$identity['uuid']]))===self::DATABASE);
        return hash('sha256',self::json($identity));
    }

    /** Evidence for #5738. Hash only, never load or install these files. */
    public static function runtime(string $site): array
    {
        $hashes=[];
        foreach (['price-observer-v1.php','local-tv-catalog-v1.php','migrate-hotel-media-v1.php'] as $name) {
            $path=$site.'/data/'.$name;
            clearstatcache(true,$path);
            self::need(realpath($path)===$path && is_file($path) && !is_link($path)
                && filesize($path)>0 && filesize($path)<=2097152);
            $hashes[$name]=hash_file('sha256',$path);
            self::need(is_string($hashes[$name]));
        }
        return $hashes;
    }

    public static function cli(): void
    {
        umask(0077);
        $home=getenv('HOME');
        $site=$home.'/www/anytoour.ru';
        $dir=$home.'/.anytoour-int-executor/'.self::OPERATION;
        $stage=$dir.'/source';
        $control=getenv('LOCAL_COVER3_CONTROL');
        self::need($home && realpath($dir)===$dir && realpath($site)===$site
            && __FILE__===$stage.'/scripts/catalog/anytour_cover3_acquire.php'
            && preg_match('/^[a-f0-9]{40}$/D',$control)===1
            && !file_exists($stage.'/v2/config.php') && !is_link($stage.'/v2/config.php'));
        $reservation=json_decode(file_get_contents($dir.'/reservation.json'),true,8,JSON_THROW_ON_ERROR);
        $age=time()-$reservation['reserved_at'];
        self::need($reservation['operation_id']===self::OPERATION && $reservation['source_sha']===self::SOURCE
            && $reservation['mode']==='local-tv-content-v1' && $age>=0 && $age<120);
        self::$phase='connect';
        $_SERVER['DOCUMENT_ROOT']=$site;
        require $site.'/data/db-v1.php';
        $db=v2_data_db();
        self::need(in_array($site.'/config.php',get_included_files(),true));
        $binding=self::binding($db);
        require $stage.'/v2/data/tourvisor-client-v1.php';
        require $stage.'/v2/data/hotel-details-v1.php';
        require __DIR__.'/anytour_cover3_native.php';
        $runtimeBefore=self::runtime($site);
        $result=self::run($db,static fn(array $ids):array=>AnyTourCover3Native::acquire($dir,$ids));
        self::$phase='receipt';
        self::need(self::binding($db)===$binding && $result['native']['attempted']===v2_data_tv_http_attempt_count());
        $result+=['operation'=>self::OPERATION,'source'=>self::SOURCE,'control'=>$control,
            'runtimeBefore'=>$runtimeBefore,'runtimeAfter'=>self::runtime($site),
            'database'=>self::DATABASE,'observed'=>time(),'writes'=>0,'importAllowed'=>false];
        $bytes=self::json($result)."\n";
        $file=$dir.'/cover3.json';
        $fp=fopen($file,'xb');
        self::need($fp!==false);
        try { self::need(fwrite($fp,$bytes)===strlen($bytes) && fflush($fp) && fsync($fp)); }
        finally { fclose($fp); }
        self::need(file_get_contents($file)===$bytes);
        echo $bytes;
    }
}

if (realpath((string)($_SERVER['SCRIPT_FILENAME'] ?? ''))===__FILE__) {
    ini_set('display_errors','0');
    try {
        if ($argc!==1) throw new RuntimeException('CLI_SCOPE');
        AnyTourCover3Acquire::cli();
    } catch (Throwable $e) {
        fwrite(STDERR,"COVER3_FAILED_".AnyTourCover3Acquire::phase()."\n");
        exit(1);
    }
}
