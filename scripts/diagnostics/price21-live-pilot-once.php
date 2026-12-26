<?php
/** One owner-approved, non-persistent supplier pilot for 25 December 2026.
 * This file is deliberately inert unless a pinned SSH stdin wrapper calls it.
 * Reserve one existing hourly timer slot; never update the timer receipt.
 */
declare(strict_types=1);

function price21_existing_lock(string $path) {
    if(realpath($path)!==$path||!is_file($path)||is_link($path))throw new RuntimeException('unexpected_existing_lock');
    $f=fopen($path,'r+');
    if(!$f||fstat($f)['ino']!==fileinode($path))throw new RuntimeException('lock_unavailable');
    return $f;
}
function price21_last_native(string $dir):array {
    $path=$dir.'/last-collection.json';
    if(realpath($path)!==$path||!is_file($path)||is_link($path))throw new RuntimeException('native_receipt_unavailable');
    $raw=file_get_contents($path);
    if(!is_string($raw)||strlen($raw)>1000000)throw new RuntimeException('native_receipt_invalid');
    $row=json_decode($raw,true,32,JSON_THROW_ON_ERROR);
    if(!is_array($row))throw new RuntimeException('native_receipt_invalid');
    return [$row,hash('sha256',$raw)];
}
function price21_pilot_snapshot(PDO $pdo):array {
    $pdo->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    $pdo->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    try {
        $started=microtime(true);
        [$legacy,,$catalogue]=top500_calendar($pdo,12,1,true);
        $active=[];foreach($legacy['targets'] as $t)if($t['departure_id']===1)$active+=array_flip($t['hotel_ids']);
        if(count($catalogue)<1||array_diff_key(array_flip($catalogue),$active))throw new RuntimeException('catalogue_scope_changed');
        $attempts=top500_monthly_attempts($pdo);
        $now=(int)$pdo->query('SELECT UNIX_TIMESTAMP()')->fetchColumn();
        $history=top500_price21_near_history_read($pdo,$legacy,$started+120);
        if($history['route_hotels_with_history']<1)throw new RuntimeException('no_comparable_exact_date_history');
        // Controlled comparison may re-observe completed scopes, but must
        // preserve unfinished / uncertain scopes rather than restart them.
        $unfinished=array_values(array_filter($attempts,static fn($a)=>!in_array($a['status']??null,['success','empty'],true)));
        $candidate=v2_top500_price21_plan($legacy,$unfinished,$history['history'],$now);
        $missing=[];$first=new DateTimeImmutable($legacy['date_from']);
        for($w=0;$w<2;++$w){
            $range=array_replace($legacy,['date_from'=>$first->modify('+'.($w*21).' days')->format('Y-m-d'),
                'date_to'=>$first->modify('+'.($w*21+20).' days')->format('Y-m-d')]);
            $missing[$w]=top500_missing_prices($pdo,[1=>array_fill_keys($catalogue,true)],$range,true)[1]??[];
        }
        $selected=price21_pilot_select($candidate['targets'],100,1,$missing);
        $windows=array_values(array_unique(array_map(static fn($b)=>$b['candidate']['_price21_window'],$selected['blocks'])));
        sort($windows,SORT_NUMERIC);
        if($selected['start_cost']<4||$selected['start_cost']>100||$windows!==[0,1]||microtime(true)-$started>120)
            throw new RuntimeException('pilot_plan_unavailable');
        return [$selected,$missing,['catalogue'=>count($catalogue),'exact_history'=>$history['route_hotels_with_history'],
            'exact_hotel_days'=>$history['exact_hotel_days'],'history_source'=>$history['source'],'history_seconds'=>$history['query_seconds'],
            'baseline_missing_by_window'=>array_map('count',$missing),'sample_windows'=>$windows,
            'plan_seconds'=>round(microtime(true)-$started,3),'calendar_from'=>$legacy['date_from'],'calendar_to'=>$first->modify('+41 days')->format('Y-m-d')]];
    } finally { $pdo->exec('ROLLBACK'); }
}
function price21_live_once(string $data):void {
    if(PHP_SAPI!=='cli'||realpath($data)!==$data)throw new RuntimeException('unexpected_runtime');
    $dir=dirname($data,3).'/hotel-price-monitor';
    if(realpath($dir)!==$dir||!is_dir($dir)||(fileperms($dir)&077)!==0)throw new RuntimeException('timer_directory_unavailable');
    $pdo=null;
    $lock=price21_existing_lock($dir.'/timer.lock');$slot=0;$sql=false;$reserved=false;
    $until=time()+4500;$authorizedAt=gmdate('c');
    echo 'TOP500_PRICE21_PILOT_WAIT ',json_encode(['at'=>$authorizedAt,'wait_max_seconds'=>4500,'max_starts'=>100]),"\n";
    try {
        // Acquire immediately before a quarter at which the installed hourly
        // timer itself says a collection is due. No receipt or cron edit.
        while(time()<$until){
            $now=time();$next=(intdiv($now,900)+1)*900;
            [$last,$fingerprint]=price21_last_native($dir);
            // Do not consume a second slot before the previous normal collector
            // demonstrably resumed after the first experiment.
            if(strtotime((string)($last['started_at']??''))<strtotime('2026-12-25T18:15:00Z')
                ||(int)($last['result']['processed']??0)<1){sleep(10);continue;}
            if($next-$now>15||!hotel_price_timer_due($last,$next)){sleep(min(10,max(1,$next-$now-12)));continue;}
            if(!flock($lock,LOCK_EX|LOCK_NB)){sleep(2);continue;}
            [$fresh,$current]=price21_last_native($dir);
            if($current!==$fingerprint||!hotel_price_timer_due($fresh,$next)||time()>=$next){
                flock($lock,LOCK_UN);sleep(2);continue;
            }
            $path=dirname($dir).'/channel-post-operations/monitor-price-after-collection-v1.jsonl';
            if(realpath($path)!==$path||!is_file($path))throw new RuntimeException('price_journal_unavailable');
            $journal=fopen($path,'rb');
            if(!$journal||!flock($journal,LOCK_SH|LOCK_NB)){
                if($journal)fclose($journal);flock($lock,LOCK_UN);sleep(2);continue;
            }
            fclose($journal);
            $pdo=v2_data_db();top500_price21_read_limit($pdo);
            $sql=(int)$pdo->query("SELECT GET_LOCK('anytour_top500_monthly_v1',0)")->fetchColumn()===1;
            if(!$sql)throw new RuntimeException('collector_busy_at_reserved_slot');
            $slot=$next;break;
        }
        if(!$slot||!$sql)throw new RuntimeException('no_native_slot_available');
        // If scope or credentials are unavailable before any provider call,
        // release the timer; a later quarter may still run normally.
        [$plan,$missing,$meta]=price21_pilot_snapshot($pdo);
        if(v2_data_tourvisor_token()==='')throw new RuntimeException('provider_auth_missing');
        if(time()>$slot+130)throw new RuntimeException('native_slot_plan_delay');
        while(time()<$slot+5)sleep(1);
        // This is the single reserved existing hourly budget. The native
        // timer lock skips its catch-up ticks through +45 minutes. Keep it
        // even if the provider stops early; do not write a fake receipt.
        $reserved=true;
        echo 'TOP500_PRICE21_PILOT_ADMITTED ',json_encode($meta+['slot'=>gmdate('c',$slot),
            'normal_next_slot'=>gmdate('c',$slot+3600),'planned_blocks'=>count($plan['blocks']),
            'planned_starts'=>$plan['start_cost'],'unique_route_hotels'=>$plan['unique_route_hotels'],
            'previous_native_receipt'=>$fingerprint],JSON_THROW_ON_ERROR),"\n";
        $r=price21_pilot_compare_live($plan,$missing,(float)($slot+1320));
        if($r['attempted_starts']>100)throw new RuntimeException('budget_violation');
        echo 'TOP500_PRICE21_PILOT_RESULT ',json_encode($r+['slot'=>gmdate('c',$slot),
            'finished_at'=>gmdate('c'),'observation_writes'=>0,'post_writes'=>0,'feed_writes'=>0,
            'cron_changed'=>false,'comparison'=>'matched_candidate_vs_month_anchored_weekly_same_hotel_scope'],
            JSON_THROW_ON_ERROR),"\n";
    } finally {
        if($sql){try{$pdo->query("SELECT RELEASE_LOCK('anytour_top500_monthly_v1')");}catch(Throwable){echo "TOP500_PRICE21_PILOT_SQL_RELEASE_UNKNOWN\n";} $sql=false;}
        // No late native catch-up in the consumed slot, including :45.
        if($reserved){
            while(time()<$slot+2710)sleep(min(20,max(1,$slot+2710-time())));
        }
        $unchanged=false;
        if($reserved){try{[, $endFingerprint]=price21_last_native($dir);$unchanged=hash_equals($fingerprint,$endFingerprint);}catch(Throwable){}}
        flock($lock,LOCK_UN);fclose($lock);
        if($reserved)echo 'TOP500_PRICE21_PILOT_SLOT_RELEASED ',json_encode(['slot'=>gmdate('c',$slot),'at'=>gmdate('c'),
            'expected_next_regular_slot'=>gmdate('c',$slot+3600),'native_receipt_unchanged'=>$unchanged]),"\n";
    }
}
