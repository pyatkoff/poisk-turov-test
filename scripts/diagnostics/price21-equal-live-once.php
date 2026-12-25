<?php
/** Inert one-slot diagnostic. Only a separately authorized pinned wrapper may
 * call this function. Existing native timer and receipt are not modified. */
declare(strict_types=1);
require_once __DIR__.'/price21-live-pilot-once.php';
require_once __DIR__.'/../../v2/data/top500-price-equal-pilot-v1.php';
function price21_equal_live_once(string $data):void {
    if(PHP_SAPI!=='cli'||realpath($data)!==$data)throw new RuntimeException('unexpected_runtime');
    $dir=dirname($data,3).'/hotel-price-monitor';
    if(realpath($dir)!==$dir||!is_dir($dir)||(fileperms($dir)&077)!==0)throw new RuntimeException('timer_directory_unavailable');
    $pdo=null;
    $lock=price21_existing_lock($dir.'/timer.lock');$slot=0;$sql=false;$reserved=false;
    $until=time()+4500;$authorizedAt=gmdate('c');
    echo 'PRICE21_EQUAL_PILOT_WAIT ',json_encode(['at'=>$authorizedAt,'wait_max_seconds'=>4500,'max_starts'=>100]),"\n";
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
        $plan=price21_equal_snapshot($pdo,50);
        $meta=['catalogue'=>$plan['catalogue'],'snapshot_at'=>$plan['snapshot_at'],'roster_sha256'=>$plan['roster_sha256'],
            'attempts_sha256'=>$plan['attempts_sha256'],'raw_route_hotels'=>$plan['rank']['total_route_hotels'],
            'raw_queried_route_hotels'=>$plan['rank']['queried_route_hotels']];
        if(v2_data_tourvisor_token()==='')throw new RuntimeException('provider_auth_missing');
        if(time()>$slot+130)throw new RuntimeException('native_slot_plan_delay');
        while(time()<$slot+5)sleep(1);
        // This is the single reserved existing hourly budget. The native
        // timer lock skips its catch-up ticks through +45 minutes. Keep it
        // even if the provider stops early; do not write a fake receipt.
        $reserved=true;
        echo 'PRICE21_EQUAL_PILOT_ADMITTED ',json_encode($meta+['slot'=>gmdate('c',$slot),
            'normal_next_slot'=>gmdate('c',$slot+3600),'planned_pairs'=>50,
            'planned_starts'=>100,
            'previous_native_receipt'=>$fingerprint],JSON_THROW_ON_ERROR),"\n";
        $r=price21_equal_live($plan,(float)($slot+1320));
        if($r['provider_meter']['starts']>100)throw new RuntimeException('budget_violation');
        echo 'PRICE21_EQUAL_PILOT_RESULT ',json_encode($r+['slot'=>gmdate('c',$slot),
            'finished_at'=>gmdate('c'),'observation_writes'=>0,'post_writes'=>0,'feed_writes'=>0,
            'cron_changed'=>false,'comparison'=>'equal_budget_existing_native_vs_adaptive_same_admitted_roster_and_attempts'],
            JSON_THROW_ON_ERROR),"\n";
    } finally {
        if($sql){try{$pdo->query("SELECT RELEASE_LOCK('anytour_top500_monthly_v1')");}catch(Throwable){echo "PRICE21_EQUAL_PILOT_SQL_RELEASE_UNKNOWN\n";} $sql=false;}
        // No late native catch-up in the consumed slot, including :45.
        if($reserved){
            while(time()<$slot+2710)sleep(min(20,max(1,$slot+2710-time())));
        }
        $unchanged=false;
        if($reserved){try{[, $endFingerprint]=price21_last_native($dir);$unchanged=hash_equals($fingerprint,$endFingerprint);}catch(Throwable){}}
        flock($lock,LOCK_UN);fclose($lock);
        if($reserved)echo 'PRICE21_EQUAL_PILOT_SLOT_RELEASED ',json_encode(['slot'=>gmdate('c',$slot),'at'=>gmdate('c'),
            'expected_next_regular_slot'=>gmdate('c',$slot+3600),'native_receipt_unchanged'=>$unchanged]),"\n";
    }
}
