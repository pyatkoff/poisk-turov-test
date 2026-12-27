<?php
/** CLI-only extension of install_hotel_monitor.php. Only the pinned collector is exchanged. */
const HCOV_FILE = 'top500-daily-collector-v1.php';
const HCOV_OLD = 'e5f2b05664e8e42ff0114a1e5ba4f50153afc6e39b04727a324a213ed9daace3';
const HCOV_NEW = '86ec5596b6d8335c8dd5e4071735651f8229bff28ce913683a737cf58a26e079';
const HCOV_DEPS = [
    'top500-monthly-plan-v1.php'=>'1846b44cf46fd9977566f665bb3b4f39cfa746f51f829c67e0107d713dc832f2',
    'published-hotels-monitor-v1.php'=>'9fd82f9f9243620404916b097c79eea6e2e2febb292984bab2d19cbbf334ebae',
    'hotel-offers-core-v1.php'=>'26db3ea3ba956265087877fdbd3595033dfdeea991908fc2002b491c8101a88e',
    'hotel-monitor-prices-v1.php'=>'d5d4734d997711ba0e98b530116aa8efee98efef8d9a21b963824f9f3702e9a9',
    // The production maintenance jobs install these four files from LOCAL
    // 4473719a21b10633fcdc506fb007ad3496282f4b, not from main. Do not mix builds.
    'price-observer-v1.php'=>'7112b84b7de1ddc901663f48bacc120c6f870b41ea7b39ba2b472e94a8564ae5',
    'tourvisor-client-v1.php'=>'f669434c2b0bf6af0a68684d02eea964173f2d3c0408e49b94db9606e8273a17',
    'local-tv-catalog-v1.php'=>'9dc60eb39100126d97307b83083d6a1b190cfdf8f684a18af47d8edd87b1c3b5',
    'hotel-details-v1.php'=>'137bbf53ef87fab50505ecd41a075cb5f571193480da7f0e3face51190c0f77f',
];

function hcov_dependencies(string $data, string $private, int $uid): void {
    // The original monitor manifest is immutable. The live predecessor is checked by hcov_file.
    hm_check(HM_DEPS[HCOV_FILE]==='9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5','collector_pin');
    foreach (HM_DEPS+HCOV_DEPS as $name=>$digest) {
        if ($name!==HCOV_FILE) hm_check(hm_dependency_matches($name,$digest,hm_hash($data.'/'.$name)),'dependency_changed');
    }
    hm_check(hm_hash(dirname($data).'/app/integrations/anex-search-mapping-registry.php')===HM_MATCH,'registry_changed');
    $marker=$private.'/monitor-active-v1';
    $active=hash('sha256',HCOV_DEPS['top500-monthly-plan-v1.php'].' '.HCOV_DEPS['published-hotels-monitor-v1.php']);
    hm_check(hm_hash($marker)===hash('sha256',$active) && fileowner($marker)===$uid
        && (fileperms($marker)&07777)===0600 && stat($marker)['nlink']===1,'monitor_inactive');
}

function hcov_file(string $path, string $pin, int $uid): array {
    hm_check(hm_hash($path)===$pin,'collector_version');
    $s=stat($path);
    hm_check($s['uid']===$uid && $s['nlink']===1 && in_array($s['mode']&07777,[0600,0640,0644],true),'collector_owner');
    return [$s['dev'],$s['ino'],$s['mode']&07777];
}

function hcov_lint(string $path): void {
    exec('/usr/bin/php -l '.escapeshellarg($path).' 2>/dev/null',$out,$status);
    hm_check($status===0,'collector_lint');
}

/** Match both inodes before the exchange. A concurrent change is never unlinked. */
function hcov_exchange(string $stage, string $live, string $from, string $to, int $oldInode, int $newInode): void {
    $program=<<<'PYTHON'
import ctypes, hashlib, os, stat, sys
stage,live,old,new,before,after=sys.argv[1:]
def inspect(path,pin,inode):
    info=os.lstat(path)
    if not stat.S_ISREG(info.st_mode) or info.st_uid!=os.geteuid() or info.st_nlink!=1 or info.st_ino!=int(inode):
        raise ValueError()
    with open(path,'rb') as handle:
        if not os.path.samestat(info,os.fstat(handle.fileno())) or hashlib.sha256(handle.read()).hexdigest()!=pin:
            raise ValueError()
    return info
def swap():
    if ctypes.CDLL(None,use_errno=True).renameat2(-100,os.fsencode(stage),-100,os.fsencode(live),2):
        raise OSError()
a,b=inspect(stage,new,after),inspect(live,old,before)
if a.st_mode!=b.st_mode or a.st_gid!=b.st_gid or a.st_dev!=b.st_dev: raise ValueError()
swap()
try:
    inspect(stage,old,before)
    inspect(live,new,after)
except Exception:
    if os.path.samestat(a,inspect(live,new,after)) and os.path.samestat(b,os.lstat(stage)):
        swap()
    raise
PYTHON;
    $process=proc_open(['/usr/bin/python3','-I','-B','-c',$program,$stage,$live,$from,$to,(string)$oldInode,(string)$newInode],
        [0=>['file','/dev/null','r'],1=>['file','/dev/null','w'],2=>['file','/dev/null','w']],$pipes);
    hm_check(is_resource($process) && proc_close($process)===0,'inspect_exchange_before_retry');
}

const HCOV_REVIEW_SECONDS = 100;
final class HcovReviewTimeout extends RuntimeException {}

/** A warm-up may start at second 120..179 of a 900s slot and run for 100s.
 * Leave at least 150s before the next tick for the probe, readback and recovery. */
function hcov_idle_window(int $now): bool {
    $offset=$now%900;
    return $offset>=300 && $offset<750;
}

/** Include the installed library, never call the collector entry point. Keep the parent locks held. */
function hcov_review(string $live): string {
    $code=<<<'CHECK'
if (realpath($argv[1])!==$argv[1] || hash_file('sha256',$argv[1])!==$argv[2]) exit(2);
require $argv[1];
require_once dirname($argv[1],2).'/app/integrations/anex-search-mapping-registry.php';
$db=v2_data_db();
$db->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
try {
    $row=top500_coverage_review($db);
} finally {
    $db->exec('ROLLBACK');
}
echo json_encode($row,JSON_THROW_ON_ERROR);
CHECK;
    $started=hrtime(true);
    $process=proc_open(['/usr/bin/timeout','-k','3',(string)HCOV_REVIEW_SECONDS,'/usr/bin/php','-d','opcache.enable_cli=0',
        '-d','display_errors=0','-d','log_errors=0','-r',$code,$live,HCOV_NEW],
        [0=>['file','/dev/null','r'],1=>['pipe','w'],2=>['file','/dev/null','w']],$pipes);
    hm_check(is_resource($process),'review_start');
    $raw=stream_get_contents($pipes[1],1025);
    fclose($pipes[1]);
    $status=proc_close($process);
    // Exit 124 alone can also come from the child. Never label an early failure a timeout.
    if ($status===124 && hrtime(true)-$started>=HCOV_REVIEW_SECONDS*1_000_000_000) {
        throw new HcovReviewTimeout();
    }
    hm_check($status===0 && is_string($raw) && strlen($raw)<=1024,'review_execution');
    $row=json_decode($raw,true,3,JSON_THROW_ON_ERROR);
    $metrics=['missing','covered','due','selected','retained','eligible','in_pass','with_history'];
    hm_check(is_array($row) && count($row)===count($metrics),'review_format');
    $fields=[];
    foreach ($metrics as $name) {
        hm_check(is_int($row[$name]??null) && $row[$name]>=0,'review_metric');
        $fields[]=$name.'='.$row[$name];
    }
    hm_check($row['missing']+$row['covered']===1589 && $row['selected']<=100
        && $row['retained']<=$row['selected'] && $row['selected']<=$row['due'] && $row['due']<=99999999
        && $row['in_pass']<=$row['eligible'] && $row['eligible']<=$row['missing']
        && $row['with_history']<=$row['eligible'],'review_bounds');
    return implode(' ',$fields);
}

function coverage_switch(string $mode, array $files): void {
    umask(0077);
    hm_check(PHP_SAPI==='cli' && in_array($mode,['coverage-update','coverage-rollback'],true)
        && array_keys($files)===[HCOV_FILE] && array_keys($files[HCOV_FILE])===[0,1],'scope');
    [$from,$to]=$mode==='coverage-update'?[HCOV_OLD,HCOV_NEW]:[HCOV_NEW,HCOV_OLD];
    [$pin,$encoded]=$files[HCOV_FILE];
    $bytes=base64_decode($encoded,true);
    hm_check($pin===$to && $bytes!==false && strlen($bytes)<=524288 && hash('sha256',$bytes)===$to,'payload');
    $data=HM_HOME.'/www/anytoour.ru/data';
    $private=HM_HOME.'/anytour-hotel-offers-v1';
    $live=$data.'/'.HCOV_FILE;
    hm_check(realpath($data)===$data && realpath($private)===$private && is_writable($data)
        && is_dir($data) && !(fileperms($data)&0002) && is_dir($private) && (fileperms($private)&07777)===0700
        && fileowner($private)===fileowner(dirname($data)) && stat($private)['dev']===stat($data)['dev'],'paths');
    $uid=fileowner($private);
    $guard=fopen($data,'rb');
    hm_check($guard && flock($guard,LOCK_EX|LOCK_NB) && fstat($guard)['ino']===fileinode($data),'parallel_delivery');
    hcov_dependencies($data,$private,$uid);
    $source=hcov_file($live,$from,$uid);
    require_once $data.'/db-v1.php';
    $db=v2_data_db();
    hm_check(hcov_idle_window(time()),'tick_boundary');
    $timer=hm_lock(HM_HOME.'/hotel-price-monitor/timer.lock');
    $warm=hm_lock(HM_HOME.'/hotel-price-monitor/journal-prepare.lock');
    hm_check((int)$db->query("SELECT GET_LOCK('anytour_top500_monthly_v1',0)")->fetchColumn()===1,'collector_busy');
    $journal=hm_lock(HM_HOME.'/channel-post-operations/monitor-price-after-collection-v1.jsonl');
    // Exchange leaves the exact original inode as a backup under the private 0700 directory.
    $backup=$private.'/coverage-'.substr($from,0,12).'-'.bin2hex(random_bytes(12));
    hm_check(mkdir($backup,0700),'backup_directory');
    $stage=$backup.'/'.HCOV_FILE;
    hm_check(file_put_contents($stage,$bytes)===strlen($bytes) && chmod($stage,$source[2]),'stage');
    $candidate=hcov_file($stage,$to,$uid);
    hcov_lint($stage);
    hcov_dependencies($data,$private,$uid);
    hm_check(hcov_file($live,$from,$uid)===$source,'concurrent_delivery');
    hm_check(hcov_idle_window(time()),'tick_boundary');
    hcov_exchange($stage,$live,$from,$to,$source[1],$candidate[1]);
    $reviewing=false;
    try {
        hm_check(hcov_file($stage,$from,$uid)===$source && hcov_file($live,$to,$uid)===$candidate,'readback');
        hcov_lint($live);
        $reviewing=$mode==='coverage-update';
        $summary=$reviewing?hcov_review($live):'restored=1';
        $reviewing=false;
        hcov_dependencies($data,$private,$uid);
        hm_check((int)$db->query("SELECT IS_USED_LOCK('anytour_top500_monthly_v1')=CONNECTION_ID()")->fetchColumn()===1,
            'lost_collector_lock');
        hm_check(hcov_file($stage,$from,$uid)===$source && hcov_file($live,$to,$uid)===$candidate,'readback');
    } catch (Throwable $e) {
        hcov_exchange($stage,$live,$to,$from,$candidate[1],$source[1]);
        hm_check(hcov_file($live,$from,$uid)===$source && hcov_file($stage,$to,$uid)===$candidate,'inspect_rollback');
        // Report only a fixed reason, after proving the original file is back in place.
        throw new RuntimeException(match (true) {
            !$reviewing              => 'stop_coverage_restored_other',
            $e instanceof HcovReviewTimeout => 'stop_coverage_restored_review_timeout',
            default                  => 'stop_coverage_restored_review_error',
        });
    }
    echo "HOTEL_COVERAGE_OK $mode $from $to $summary\n";
}
