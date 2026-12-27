<?php
/** CLI receiver for the existing bootstrap transport. Never loaded by the collector. */
declare(strict_types=1);

const HM_HOME = '/var/www/anytoour/data';
const HM_PREVIOUS = [
    'top500-monthly-plan-v1.php'=>'cd1c2af67e5dabb44568c2c53206d9e248fe05d30a49744d0ea5a795969be568',
    'published-hotels-monitor-v1.php'=>'918ad7401632de3bfce5e349627ed7b8449b10c9a8c5b0aa0014511ecc9e7c06',
];
const HM_DEPS = [
    'db-v1.php'=>'c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13',
    'hotel-offers-ids-v1.json'=>'5b84ee86e689d780af568b99b3ae4caa88af9f5346b37498c68d351b2adabae4',
    'top500-daily-plan-v1.php'=>'46120c3291653f60c47faeedb572eb3eac30e0595b3cc30e806a1e2225850627',
    'seasonal-page-gap-plan-v1.php'=>'84d033ff6afd003c9ada3bddd911283e1929e32dacfecc1e2c97bb48edb65654',
    'top-hotels-v1.php'=>'c4e4b224d6f0156972d743a8ab9210558ef42766f8f2496d36a0b6a9d0cef21b',
    'top500-anex-priority-v1.php'=>'6b8711e1854a5c8b8143337df2e758741353051cd649b4817bf071b433e5427b',
    'hotel-price-timer-v1.php'=>'911e0c8836b29b82049072f6c42665c1e4bd89fe2cb2b4050963a9093c9e7f33',
    'top500-daily-collector-v1.php'=>'9e91315fb7dc9321895a20b0c9e3c910d4c3456cc4f583b09d1e8186bce1cfa5',
];
const HM_MATCH = 'ba06d082ac66d671efc01569a7d11e9d8b5abd73cabde8ea72ecc154b3e67814';

function hm_check(bool $ok, string $reason): void {
    if (!$ok) throw new RuntimeException('stop_'.$reason);
}

function hm_hash(string $path): string {
    clearstatcache(true,$path);
    hm_check(realpath($path)===$path && is_file($path),'missing_file');
    return hash_file('sha256',$path);
}

function hm_lock(string $path) {
    hm_check(realpath($path)===$path && is_file($path),'lock_path');
    $fd=fopen($path,'rb');
    hm_check($fd && flock($fd,LOCK_EX|LOCK_NB) && fstat($fd)['ino']===fileinode($path),'busy');
    return $fd;
}

/** Only the exact separately reviewed independent timer is compatible. */
function hm_dependency_matches(string $name,string $expected,string $actual):bool {
    return $actual===$expected || ($name==='hotel-price-timer-v1.php'
        && $expected==='911e0c8836b29b82049072f6c42665c1e4bd89fe2cb2b4050963a9093c9e7f33'
        && $actual==='0c37ae4ef5bc816923b9a09f4cbf990118427c1c3ec62d18f7e6a0689dd55e3a');
}
function hm_verify_deps(string $data): void {
    foreach (HM_DEPS as $name=>$sha) hm_check(hm_dependency_matches($name,$sha,hm_hash($data.'/'.$name)),'dependency_changed');
    hm_check(hm_hash(dirname($data).'/app/integrations/anex-search-mapping-registry.php')===HM_MATCH,'registry_changed');
}

/** Use the exact data sources and planner entry points from the pinned CLI. No supplier code. */
function hm_plan(PDO $db): array {
    $db->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    try {
        $catalogue=v2_offers_catalogue_monitor_ids();
        hm_check(count($catalogue)===1330 && count(array_unique($catalogue))===1330,'catalogue');
        $registry=v2_top500_registry($db);
        hm_check($registry!==null,'mapping_unavailable');
        $ids=v2_all_hotel_monitor_input_ids($registry);
        hm_check(!array_diff($catalogue,$ids) && count(array_unique($ids))===count($ids),'incomplete_input');
        $top=array_values(array_diff(v2_priority_hotel_ids($registry),v2_collection_priority_hotel_ids()));
        $csv=implode(',',array_map('intval',$ids));
        $hotels=$db->query("SELECT id,country_id,country_name,is_active FROM catalog_hotels WHERE id IN ($csv) ORDER BY id")->fetchAll(PDO::FETCH_ASSOC);
        $routes=$db->query("SELECT dc.departure_id,dc.country_id,dc.is_active FROM catalog_departure_countries dc JOIN catalog_departures d ON d.id=dc.departure_id AND d.is_active=1 JOIN catalog_countries c ON c.id=dc.country_id AND c.is_active=1 WHERE dc.is_active=1 ORDER BY dc.country_id,dc.departure_id")->fetchAll(PDO::FETCH_ASSOC);
        $date=(string)$db->query('SELECT CURDATE()')->fetchColumn();
    } finally {
        $db->exec('ROLLBACK');
    }
    $base=v2_top500_monthly_plan($top,$hotels,$routes,$date,12,1,true);
    $plan=v2_append_published_hotel_monthly_plan($base,$hotels,$routes,$date,12,1,true);
    $covered=$windows=[];
    foreach ($plan['targets'] as $target) {
        hm_check(count($target['hotel_ids'])<=30,'hotel_cap');
        if ((int)$target['departure_id']!==1) continue;
        $window=$target['date_from'].'/'.$target['date_to'];
        $windows[$window]=true;
        foreach ($target['hotel_ids'] as $id) {
            hm_check(!isset($covered[$id][$window]),'duplicate_target');
            $covered[$id][$window]=true;
        }
    }
    $new=$plan['published_hotels']['cohorts']['hotel_offers_1330_v1']['requested']??0;
    $full=0;
    foreach ($catalogue as $id) if ($windows && count($covered[$id]??[])===count($windows)) ++$full;
    $active=array_column(array_filter($hotels,static fn($r)=>(int)$r['is_active']===1),'id');
    $missing=count(array_diff($catalogue,$active));
    return [$new,$full,$missing,count($windows)];
}

/** Compare both sides of each atomic exchange, preserving any concurrently changed file. */
function hm_switch(string $stage, string $data, array $next): void {
    $program=<<<'PYTHON'
import ctypes, hashlib, json, os, stat, sys
stage,data,prev,nxt=sys.argv[1:]
previous=json.loads(prev)
desired=json.loads(nxt)
def verify(path, allowed):
    info=os.lstat(path)
    if not stat.S_ISREG(info.st_mode) or info.st_uid!=os.geteuid() or info.st_nlink!=1:
        raise ValueError('unsafe_file')
    with open(path,'rb') as handle:
        if not os.path.samestat(info,os.fstat(handle.fileno())): raise ValueError('race')
        digest=hashlib.sha256(handle.read()).hexdigest()
    if digest not in allowed: raise ValueError('version')
    return digest
def exchange(a,b):
    if ctypes.CDLL(None,use_errno=True).renameat2(-100,os.fsencode(a),-100,os.fsencode(b),2)!=0:
        raise OSError('exchange')
changed=[]
try:
    for name,digest in desired.items():
        src,dst=os.path.join(stage,name),os.path.join(data,name)
        verify(src,[digest])
        if verify(dst,[previous[name],digest])==digest: continue
        exchange(src,dst)
        changed.append((src,dst,digest))
        verify(src,[previous[name]])
        verify(dst,[digest])
except Exception:
    for src,dst,digest in reversed(changed):
        verify(dst,[digest])
        exchange(src,dst)
    raise
PYTHON;
    $proc=proc_open(['/usr/bin/python3','-I','-B','-c',$program,$stage,$data,
        json_encode(HM_PREVIOUS,JSON_THROW_ON_ERROR),json_encode($next,JSON_THROW_ON_ERROR)],
        [0=>['file','/dev/null','r'],1=>['file','/dev/null','w'],2=>['file','/dev/null','w']],$pipes);
    hm_check(is_resource($proc) && proc_close($proc)===0,'exchange');
}

/** Read the normal installed planner in a clean process without the dry-run flag. */
function hm_effective(string $data, bool $enabled): bool {
    $probe=<<<'CHECK'
require $argv[1].'/top500-monthly-plan-v1.php';
require $argv[1].'/published-hotels-monitor-v1.php';
$catalogue=v2_offers_catalogue_monitor_ids();
$inputs=v2_all_hotel_monitor_input_ids();
if (array_diff($catalogue,$inputs)) exit(2);
echo count($catalogue).' '.count($inputs);
CHECK;
    exec('/usr/bin/php -r '.escapeshellarg($probe).' '.escapeshellarg($data).' 2>/dev/null',$out,$status);
    return $status===0 && $out===[$enabled?'1330 1334':'0 1054'];
}

function monitor_install(string $mode, array $files): void {
    umask(0077);
    hm_check(PHP_SAPI==='cli' && in_array($mode,['monitor','hold'],true) && array_keys($files)===array_keys(HM_PREVIOUS),'scope');
    $data=HM_HOME.'/www/anytoour.ru/data';
    $private=HM_HOME.'/anytour-hotel-offers-v1';
    $marker=$private.'/monitor-active-v1';
    $next=array_combine(array_keys($files),array_column($files,0));
    $release=hash('sha256',implode(' ',$next));
    hm_check(realpath($data)===$data && realpath($private)===$private && (fileperms($private)&0777)===0700
        && stat($private)['dev']===stat($data)['dev'],'paths');
    $guard=fopen($data,'rb');
    hm_check($guard && flock($guard,LOCK_EX|LOCK_NB),'parallel_delivery');
    $active=file_exists($marker) || is_link($marker);
    if ($active) hm_check(hm_hash($marker)===hash('sha256',$release),'unexpected_marker');
    foreach ($next as $name=>$hash) {
        hm_check(in_array(hm_hash($data.'/'.$name),$active?[$hash]:[$hash,HM_PREVIOUS[$name]],true),'conflict');
    }
    if ($mode==='hold') {
        hm_check($active && unlink($marker) && !file_exists($marker) && hm_effective($data,false),'hold');
        echo "HOTEL_MONITOR_HELD $release\n";
        return;
    }
    hm_verify_deps($data);
    $stage=$private.'/monitor-'.bin2hex(random_bytes(12));
    hm_check(mkdir($stage,0700),'stage');
    try {
        foreach ($files as $name=>[$sha,$encoded]) {
            $tmp=$stage.'/'.$name;
            $bytes=base64_decode($encoded,true);
            hm_check($bytes!==false && file_put_contents($tmp,$bytes)===strlen($bytes)
                && chmod($tmp,0644) && hm_hash($tmp)===$sha,'payload');
            exec('/usr/bin/php -l '.escapeshellarg($tmp).' 2>/dev/null',$out,$rc);
            hm_check($rc===0,'lint');
        }
        foreach (['hotel-offers-ids-v1.json','top500-daily-plan-v1.php','seasonal-page-gap-plan-v1.php','top-hotels-v1.php','top500-anex-priority-v1.php'] as $name) {
            hm_check(copy($data.'/'.$name,$stage.'/'.$name) && hm_hash($stage.'/'.$name)===HM_DEPS[$name],'stage_dependency');
        }
        define('V2_OFFERS_CANDIDATE_DIR',$stage);
        require_once $stage.'/top500-monthly-plan-v1.php';
        require_once $stage.'/published-hotels-monitor-v1.php';
        require_once $data.'/db-v1.php';
        require_once dirname($data).'/app/integrations/anex-search-mapping-registry.php';
        $db=v2_data_db();
        [$new,$full,$missing,$windows]=hm_plan($db);
        echo "HOTEL_MONITOR_PLAN input=1330 appended=$new covered=$full inactive=$missing windows=$windows\n";
        hm_check($full===1330 && $missing===0,'incomplete_plan');
        if (!$active) {
            // Do not block a timer boundary or a retained search. All locks are nonblocking.
            hm_check(time()%900<870,'tick_boundary');
            $timer=hm_lock(HM_HOME.'/hotel-price-monitor/timer.lock');
            hm_check((int)$db->query("SELECT GET_LOCK('anytour_top500_monthly_v1',0)")->fetchColumn()===1,'collector_busy');
            $journal=hm_lock(HM_HOME.'/channel-post-operations/monitor-price-after-collection-v1.jsonl');
            hm_verify_deps($data);
            hm_switch($stage,$data,$next);
            foreach ($next as $name=>$sha) hm_check(hm_hash($data.'/'.$name)===$sha,'readback');
            hm_check(file_put_contents($stage.'/proof',$release)===64
                && link($stage.'/proof',$marker) && hm_hash($marker)===hash('sha256',$release),'activation');
        }
        if (!hm_effective($data,true)) {
            if (!$active && hm_hash($marker)===hash('sha256',$release) && fileinode($marker)===fileinode($stage.'/proof')) unlink($marker);
            throw new RuntimeException('stop_runtime_verification');
        }
        echo "HOTEL_MONITOR_ACTIVE $release\n";
    } finally {
        foreach (glob($stage.'/*') as $path) {
            $name=basename($path);
            if (isset($next[$name]) && !in_array(hm_hash($path),[$next[$name],HM_PREVIOUS[$name]],true)) continue;
            unlink($path);
        }
        rmdir($stage);
    }
}
