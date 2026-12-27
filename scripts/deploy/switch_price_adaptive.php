<?php
/** Exact adaptive PRICE package; uses the existing monitor delivery transport and locks. */
const HPA_BUNDLE = '54e200a3edb6a8efc9c8f532ef573c63dd649d0a52c12852093e5963c549f78f';
const HPA_NEW = [
    'top500-price21-plan-v1.php'=>'72f2926587a7b66f7946b95e72a0528f231814ec7eb9f40220bc7055ae177b4b',
    'top500-price-adaptive-v1.php'=>'468f5a81d524f420665e6ee0f3d0fb23f20605af4c8d25452f2808a7b2e5e96f',
    'top500-price-raw-rank-v1.php'=>'3f6531dde2c070a795c252d03446c86397f0ebd1c250e2c0426c11bb01ad32f4',
    'top500-price-runtime-v1.php'=>'679fde7759bf18dbd25b7ae5286dd39adca0c8b7a9effc7c27af0ed7cfcbe262',
    'top500-monthly-plan-v1.php'=>'bf58f13d2ba4ad550aece58e45925fe8d012eb41f22ef3d629dc1322a87387c1',
    'top500-daily-collector-v1.php'=>'a08ed7ac0f2ecdd0de6d0dab5beff799bba7dbdd712da75f638056c8c093fc2e',
];
const HPA_OLD = [
    'top500-monthly-plan-v1.php'=>'1846b44cf46fd9977566f665bb3b4f39cfa746f51f829c67e0107d713dc832f2',
    'top500-daily-collector-v1.php'=>HCOV_NEW,
];

function hpa_absent(string $path):bool {
    clearstatcache(true,$path);
    return @lstat($path)===false;
}
function hpa_safe_file(string $path,string $digest,int $uid):array {
    return hcov_file($path,$digest,$uid);
}
/** Same ownership and exact CAS rules as hcov_exchange, but no replacement. */
function hpa_move(string $from,string $to,string $digest,int $inode):void {
    $program=<<<'PYTHON'
import ctypes, hashlib, os, stat, sys
source,target,pin,inode=sys.argv[1:]
def inspect(path):
    s=os.lstat(path)
    if not stat.S_ISREG(s.st_mode) or s.st_uid!=os.geteuid() or s.st_nlink!=1 or s.st_ino!=int(inode):
        raise ValueError()
    with open(path,'rb') as h:
        if not os.path.samestat(s,os.fstat(h.fileno())) or hashlib.sha256(h.read()).hexdigest()!=pin: raise ValueError()
    return s
old=inspect(source)
if ctypes.CDLL(None,use_errno=True).renameat2(-100,os.fsencode(source),-100,os.fsencode(target),1):
    raise OSError()
inspect(target)
if os.path.lexists(source): raise ValueError()
PYTHON;
    $process=proc_open(['/usr/bin/python3','-I','-B','-c',$program,$from,$to,$digest,(string)$inode],
        [0=>['file','/dev/null','r'],1=>['file','/dev/null','w'],2=>['file','/dev/null','w']],$pipes);
    hm_check(is_resource($process)&&proc_close($process)===0,'adaptive_move_inspect_before_retry');
}
/** Private, exact staging + dependency-first exchange under the caller's locks.
 * After any caught failure restore every successfully changed path. A process
 * killed mid-transaction is UNKNOWN, not permission to replay. */
function hpa_transaction(array $entries,string $backup,int $uid,callable $prewrite,callable $verify):void {
    $prepared=[];$applied=[];
    foreach($entries as $name=>$e){
        hm_check(basename($name)===$name&&!isset($prepared[$name]),'adaptive_name');
        $live=$e['live'];$stage=$backup.'/'.$name;$before=$e['before'];$after=$e['after'];
        hm_check(is_string($e['bytes'])&&strlen($e['bytes'])>0&&strlen($e['bytes'])<=524288&&hash('sha256',$e['bytes'])===$after,'adaptive_payload');
        $source=$before===null?null:hpa_safe_file($live,$before,$uid);
        if($source===null)hm_check(hpa_absent($live),'adaptive_unexpected_destination');
        $mode=$source===null?$e['mode']:$source[2];
        $handle=@fopen($stage,'x+b');
        hm_check(is_resource($handle),'adaptive_stage');
        try{hm_check(fwrite($handle,$e['bytes'])===strlen($e['bytes'])&&fflush($handle)&&fsync($handle),'adaptive_stage_write');}finally{fclose($handle);}
        hm_check(chmod($stage,$mode),'adaptive_stage_mode');
        if($source!==null)hm_check(chgrp($stage,filegroup($live)),'adaptive_stage_group');
        $candidate=hpa_safe_file($stage,$after,$uid);
        if($e['lint'])hcov_lint($stage);
        $prepared[$name]=[$live,$stage,$before,$after,$source,$candidate];
    }
    $prewrite();
    try{
        foreach($prepared as $name=>[$live,$stage,$before,$after,$source,$candidate]){
            if($source===null){hm_check(hpa_absent($live),'adaptive_unexpected_destination');hpa_move($stage,$live,$after,$candidate[1]);}
            else{hm_check(hpa_safe_file($live,$before,$uid)===$source,'adaptive_concurrent');hcov_exchange($stage,$live,$before,$after,$source[1],$candidate[1]);}
            $applied[]=$name;
            hm_check(hpa_safe_file($live,$after,$uid)===$candidate,'adaptive_readback');
            if($source!==null)hm_check(hpa_safe_file($stage,$before,$uid)===$source,'adaptive_preimage');
        }
        $verify();
    }catch(Throwable $e){
        foreach(array_reverse($applied) as $name){
            [$live,$stage,$before,$after,$source,$candidate]=$prepared[$name];
            hm_check(hpa_safe_file($live,$after,$uid)===$candidate,'adaptive_rollback_conflict');
            if($source===null){hm_check(hpa_absent($stage),'adaptive_rollback_conflict');hpa_move($live,$stage,$after,$candidate[1]);hm_check(hpa_absent($live),'adaptive_rollback_missing');}
            else{hcov_exchange($stage,$live,$after,$before,$candidate[1],$source[1]);hm_check(hpa_safe_file($live,$before,$uid)===$source,'adaptive_rollback_readback');}
        }
        // Confirm *all* old paths, including the path on which a switch
        // threw. Never claim restored if its result cannot be established.
        foreach($prepared as [$live,$stage,$before,$after,$source,$candidate]){
            if($source===null)hm_check(hpa_absent($live),'adaptive_inspect_rollback');
            else hm_check(hpa_safe_file($live,$before,$uid)===$source,'adaptive_inspect_rollback');
        }
        throw new RuntimeException('stop_adaptive_restored');
    }
}
function hpa_dependencies(string $data,string $private,int $uid,bool $new):void {
    foreach(HM_DEPS+HCOV_DEPS as $name=>$digest){
        if(isset(HPA_OLD[$name]))continue;
        hm_check(hm_dependency_matches($name,$digest,hm_hash($data.'/'.$name)),'adaptive_dependency_changed');
    }
    hm_check(hm_hash(dirname($data).'/app/integrations/anex-search-mapping-registry.php')===HM_MATCH,'registry_changed');
    foreach(HPA_NEW as $name=>$digest){
        if($new)hpa_safe_file($data.'/'.$name,$digest,$uid);
        elseif(isset(HPA_OLD[$name]))hpa_safe_file($data.'/'.$name,HPA_OLD[$name],$uid);
        else hm_check(hpa_absent($data.'/'.$name),'adaptive_mixed_predecessor');
    }
    $monthly=$new?HPA_NEW['top500-monthly-plan-v1.php']:HPA_OLD['top500-monthly-plan-v1.php'];
    $active=hash('sha256',$monthly.' '.HCOV_DEPS['published-hotels-monitor-v1.php']);
    $marker=$private.'/monitor-active-v1';
    $s=hpa_safe_file($marker,hash('sha256',$active),$uid);
    hm_check($s[2]===0600,'adaptive_monitor_marker');
}
function hpa_marker(string $path,int $uid,string $mode):void {
    $s=hpa_safe_file($path,hash('sha256',$mode."\n"),$uid);
    hm_check($s[2]===0600,'adaptive_mode_marker');
}
/** Install all six files and activate last, or switch off adaptivity without
 * erasing exact receipt logic. No timer, cron, provider or publisher edits. */
function adaptive_switch(string $mode,array $files):void {
    umask(0077);
    hm_check(PHP_SAPI==='cli'&&in_array($mode,['adaptive-install','adaptive-rollback'],true),'adaptive_scope');
    $install=$mode==='adaptive-install';
    hm_check(array_keys($files)===($install?array_keys(HPA_NEW):[]),'adaptive_payload_scope');
    $data=HM_HOME.'/www/anytoour.ru/data';$private=HM_HOME.'/anytour-hotel-offers-v1';
    $timerDir=HM_HOME.'/hotel-price-monitor';$marker=$timerDir.'/price-plan-mode-v1';
    hm_check(realpath($data)===$data&&realpath($private)===$private&&realpath($timerDir)===$timerDir&&is_writable($data)
        &&is_dir($data)&&!(fileperms($data)&0002)&&is_dir($private)&&(fileperms($private)&07777)===0700
        &&is_dir($timerDir)&&(fileperms($timerDir)&07777)===0700&&fileowner($private)===fileowner(dirname($data))
        &&fileowner($timerDir)===fileowner($private)&&stat($private)['dev']===stat($data)['dev']
        &&stat($timerDir)['dev']===stat($private)['dev'],'adaptive_paths');
    $uid=fileowner($private);$guard=fopen($data,'rb');
    hm_check($guard&&flock($guard,LOCK_EX|LOCK_NB)&&fstat($guard)['ino']===fileinode($data),'parallel_delivery');
    hpa_dependencies($data,$private,$uid,!$install);
    if($install)hm_check(hpa_absent($marker),'adaptive_already_or_unknown');else hpa_marker($marker,$uid,'adaptive');
    require_once $data.'/db-v1.php';$db=v2_data_db();
    hm_check(hcov_idle_window(time()),'tick_boundary');
    $timer=hm_lock($timerDir.'/timer.lock');$warm=hm_lock($timerDir.'/journal-prepare.lock');
    hm_check((int)$db->query("SELECT GET_LOCK('anytour_top500_monthly_v1',0)")->fetchColumn()===1,'collector_busy');
    $journal=hm_lock(HM_HOME.'/channel-post-operations/monitor-price-after-collection-v1.jsonl');
    $backup=$private.'/adaptive-'.substr(HPA_BUNDLE,0,12).'-'.bin2hex(random_bytes(12));
    hm_check(mkdir($backup,0700),'adaptive_backup');
    // Stage exact candidate bytes and the revised monitor proof. The mode
    // marker is always the last path (or sole path for a receipt-safe rollback).
    $entries=[];
    if($install){
        foreach(HPA_NEW as $name=>$pin){
            hm_check(array_keys($files[$name])===[0,1]&&$files[$name][0]===$pin,'adaptive_input_pin');
            $bytes=base64_decode($files[$name][1],true);hm_check(is_string($bytes),'adaptive_encoding');
            $entries[$name]=['live'=>$data.'/'.$name,'before'=>HPA_OLD[$name]??null,'after'=>$pin,'bytes'=>$bytes,'mode'=>0640,'lint'=>true];
        }
        $old=hash('sha256',HPA_OLD['top500-monthly-plan-v1.php'].' '.HCOV_DEPS['published-hotels-monitor-v1.php']);
        $next=hash('sha256',HPA_NEW['top500-monthly-plan-v1.php'].' '.HCOV_DEPS['published-hotels-monitor-v1.php']);
        $entries['monitor-active-v1']=['live'=>$private.'/monitor-active-v1','before'=>hash('sha256',$old),'after'=>hash('sha256',$next),'bytes'=>$next,'mode'=>0600,'lint'=>false];
    }
    $target=$install?'adaptive':'rollback';$modeBytes=$target."\n";
    $entries['price-plan-mode-v1']=['live'=>$marker,'before'=>$install?null:hash('sha256',"adaptive\n"),'after'=>hash('sha256',$modeBytes),'bytes'=>$modeBytes,'mode'=>0600,'lint'=>false];
    hpa_transaction($entries,$backup,$uid,
        static function()use($data,$private,$uid,$install,$marker,$db){
            hpa_dependencies($data,$private,$uid,!$install);
            if($install)hm_check(hpa_absent($marker),'adaptive_unknown');else hpa_marker($marker,$uid,'adaptive');
            hm_check(hcov_idle_window(time())&&(int)$db->query("SELECT IS_USED_LOCK('anytour_top500_monthly_v1')=CONNECTION_ID()")->fetchColumn()===1,'adaptive_lost_lock');
        },
        static function()use($data,$private,$uid,$marker,$target,$db){
            hpa_dependencies($data,$private,$uid,true);hpa_marker($marker,$uid,$target);
            hm_check((int)$db->query("SELECT IS_USED_LOCK('anytour_top500_monthly_v1')=CONNECTION_ID()")->fetchColumn()===1,'adaptive_lost_lock');
            // Include exact live files in a separate process. CLI guard keeps
            // collector entry point inert; load runtime dependencies explicitly.
            $code="require \$argv[1];require_once \$argv[2];if(!function_exists('v2_top500_price_runtime_prepare')||!function_exists('top500_coverage_review'))exit(2);";
            $p=proc_open(['/usr/bin/timeout','15','/usr/bin/php','-d','opcache.enable_cli=0','-d','display_errors=0','-r',$code,$data.'/top500-daily-collector-v1.php',$data.'/top500-price-runtime-v1.php'],[0=>['file','/dev/null','r'],1=>['file','/dev/null','w'],2=>['file','/dev/null','w']],$pipes);
            hm_check(is_resource($p)&&proc_close($p)===0,'adaptive_runtime_include');
        });
    echo 'HOTEL_PRICE_ADAPTIVE_OK '.$mode.' '.HPA_BUNDLE.' mode='.$target."\n";
}
