<?php
/** Opt-in runtime adapter for the existing native collector. No new timer,
 * provider transport, publisher, or persistence contract. */
declare(strict_types=1);
require_once __DIR__.'/top500-price-adaptive-v1.php';
require_once __DIR__.'/top500-price-raw-rank-v1.php';


// Only the existing normal timer invocation may read a reviewed private
// activation marker. Explicit operator arguments take precedence; other
// callers and an absent/untrusted marker remain on the safe default.
function v2_top500_price_native_request(array $args,?string $explicit,string $marker='/var/www/anytoour/data/hotel-price-monitor/price-plan-mode-v1'):string{
    if($explicit!==null){
        if(!in_array($explicit,['legacy','adaptive','rollback'],true))throw new InvalidArgumentException('invalid price plan mode');
        return $explicit;
    }
    if($args!==['--if-idle-minutes=35','--preferred-departure-id=1','--months=12','--budget=100','--max-seconds=1320','--page-gap-reserve=0'])return 'legacy';
    $dir=dirname($marker);
    clearstatcache(true,$marker);
    $d=@lstat($dir);$s=@lstat($marker);
    if(!$d||!$s||realpath($dir)!==$dir||realpath($marker)!==$marker||($d['mode']&0177777)!==0040700
        ||($s['mode']&0177777)!==0100600||$s['uid']!==$d['uid']||$s['nlink']!==1||$s['size']>9)return 'legacy';
    $f=@fopen($marker,'rb');
    if(!$f)return 'legacy';
    try{
        $t=fstat($f);
        if(!$t||$t['dev']!==$s['dev']||$t['ino']!==$s['ino']||$t['uid']!==$s['uid']||$t['mode']!==$s['mode']||$t['nlink']!==1)return 'legacy';
        $body=stream_get_contents($f,10);
        return match($body){"adaptive\n"=>'adaptive',"rollback\n"=>'rollback',"legacy\n"=>'legacy',default=>'legacy'};
    }finally{fclose($f);}
}

function v2_top500_price_has_transition(array $attempts):bool{
    foreach($attempts as $a)if(preg_match('/\Amonthly:(?:price21|adaptive7|rollback7):/D',(string)($a['target_key']??'')))return true;
    return false;
}
function v2_top500_price_runtime_mode(string $requested,array $attempts,bool $canonical):string{
    if(!in_array($requested,['legacy','adaptive','rollback'],true))throw new InvalidArgumentException('invalid price plan mode');
    // Do not let a switch-off, recovery-only invocation or limited manual
    // scope ignore exact receipts made by the rolling planner.
    if($requested==='adaptive'&&$canonical)return 'adaptive';
    if($requested==='rollback'||v2_top500_price_has_transition($attempts))return 'rollback';
    return 'legacy';
}

/** Reuse the collector's existing connection, but restore its prior statement
 * limit before supplier starts or persistence. A restoration failure stops
 * before any new attempts instead of leaking a different write timeout. */
function v2_top500_price_bounded_read(PDO $pdo,callable $read):mixed{
    $v=(string)$pdo->query('SELECT VERSION()')->fetchColumn();
    $key=stripos($v,'MariaDB')!==false?'max_statement_time':(preg_match('/\A(?:5\.7|8\.|9\.)/',$v)?'max_execution_time':null);
    if($key===null)throw new RuntimeException('price_rank_read_timeout_unsupported');
    $old=(string)$pdo->query('SELECT @@SESSION.'.$key)->fetchColumn();
    if(!preg_match('/\A\d+(?:\.\d+)?\z/D',$old))throw new RuntimeException('price_rank_read_timeout_invalid');
    $pdo->exec('SET SESSION '.$key.'='.($key==='max_statement_time'?'6':'6000'));
    try{return $read();}
    finally{
        try{$pdo->exec('SET SESSION '.$key.'='.$old);}
        catch(Throwable $e){throw new RuntimeException('price_rank_read_timeout_restore_failed',0,$e);}
    }
}

/** Latest physical state and latest completed receipt are separate facts.
 * Read only the recent successful/empty monthly rows; a failed refresh must
 * not remove already verified fresh coverage from the exact mask. */
function v2_top500_price_completed(PDO $pdo):array{
    $sql="SELECT a.*,UNIX_TIMESTAMP(a.started_at) started_epoch,UNIX_TIMESTAMP(a.finished_at) finished_epoch
        FROM tour_matrix_collection_attempts a JOIN (
            SELECT target_key,MAX(id) id FROM tour_matrix_collection_attempts
            WHERE target_key LIKE 'monthly:%' AND criterion='hotel_batch' AND status IN ('success','empty')
              AND finished_at>=DATE_SUB(NOW(),INTERVAL 72 HOUR)
            GROUP BY target_key
        ) settled ON settled.id=a.id";
    return $pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC)?:[];
}

function v2_top500_price_runtime_admit(array $legacy,array $latest,array $completed,?array $rank,int $now,int $freshHours,int $budget,string $mode,bool $receiptReadUncertain=false):array{
    $attempts=array_merge($latest,$completed);
    $rankOk=$rank!==null&&($rank['failures']??[true])===[]&&($rank['total_route_hotels']??0)>0
        &&$rank['total_route_hotels']===$rank['queried_route_hotels'];
    if($mode==='adaptive'&&$rankOk&&!$receiptReadUncertain&&$freshHours===24){
        $q=v2_top500_price21_plan($legacy,$attempts,$rank['history'],$now,$freshHours);
        $a=v2_top500_adaptive_dual_plan($legacy,$attempts,$rank['history'],$rank['signal'],$now,$budget);
        return ['mode'=>'adaptive','reason'=>'complete_raw','queue'=>$q,
            'execution'=>v2_top500_price21_execution_targets($q['targets']),
            'selected'=>v2_top500_price21_execution_targets($a['targets']),
            'lanes'=>$a['lanes'],'monitor_far_planned'=>$a['monitor_far'],'depth_fresh_cells'=>$a['depth_fresh_cells']];
    }
    // Safe rollback retains exact started IDs, uses completed cells independent
    // of grouping and a conservative mask for any uncertain receipt lookup.
    $q=v2_top500_price21_plan($legacy,$attempts,[],$now,$freshHours,true,$receiptReadUncertain);
    return ['mode'=>'rollback','reason'=>$receiptReadUncertain?'receipt_read_unavailable':($mode==='adaptive'?'raw_incomplete_or_unavailable':'requested_or_transition'),
        'queue'=>$q,'execution'=>v2_top500_price21_execution_targets($q['targets']),'selected'=>null,'lanes'=>null,'depth_fresh_cells'=>null];
}
function v2_top500_price_runtime_prepare(PDO $pdo,array $legacy,array $latest,int $now,int $freshHours,int $budget,string $mode,float $deadline):array{
    if(!in_array($mode,['adaptive','rollback'],true))throw new InvalidArgumentException('runtime exact mode required');
    $completed=[];$uncertain=false;$rank=null;$rankSeconds=0.0;
    try{$completed=v2_top500_price_bounded_read($pdo,fn()=>v2_top500_price_completed($pdo));}
    catch(Throwable $e){if($e->getMessage()==='price_rank_read_timeout_restore_failed')throw $e;$uncertain=true;}
    if($mode==='adaptive'&&!$uncertain&&$deadline-microtime(true)>15){
        $start=microtime(true);
        try{$rank=v2_top500_price_bounded_read($pdo,fn()=>v2_price_raw_recent_read($pdo,$legacy,min($deadline,$start+45),72));}
        catch(Throwable $e){if($e->getMessage()==='price_rank_read_timeout_restore_failed')throw $e;}
        $rankSeconds=round(microtime(true)-$start,3);
    }
    $r=v2_top500_price_runtime_admit($legacy,$latest,$completed,$rank,$now,$freshHours,$budget,$mode,$uncertain);
    return $r+['completed_receipts'=>count($completed),'receipt_read_uncertain'=>$uncertain,'rank_seconds'=>$rankSeconds,
        'rank_queried_route_hotels'=>$rank['queried_route_hotels']??0,'rank_total_route_hotels'=>$rank['total_route_hotels']??0,
        'rank_failures'=>count($rank['failures']??[]),'rank_known_route_hotels'=>array_sum(array_column($rank['coverage']??[],'known'))];
}
