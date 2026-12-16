<?php
declare(strict_types=1);
require_once __DIR__.'/../v2/data/hotel-price-timer-v1.php';
function timer_check(bool $ok,string $label):void { if (!$ok) throw new RuntimeException($label); }
$command=hotel_price_timer_collector_command('/srv/data');
timer_check($command[1]==='/srv/data/top500-daily-collector-v1.php','canonical collector');
timer_check(in_array('--if-idle-minutes=35',$command,true) && in_array('--budget=100',$command,true),'collection cadence and budget');
timer_check(array_values(array_filter($command,static fn(string $arg):bool=>str_starts_with($arg,'--max-seconds=')))===['--max-seconds=1320'],'reserve time before the PRICE admission deadline');
$slot = strtotime('2026-12-15T22:00:00Z');
$last = ['state'=>'partial','started_at'=>gmdate('c',$slot+2),'finished_at'=>gmdate('c',$slot+1280)];
timer_check(!hotel_price_timer_due($last,$slot+2700),'no collection at 45 minutes');
timer_check(hotel_price_timer_due($last,$slot+3600),'hourly after normal collection');
$last['finished_at']=gmdate('c',$slot+20);
timer_check(!hotel_price_timer_due($last,$slot+2701),'short run cannot accelerate next slot');
$last['finished_at']=gmdate('c',$slot+1500);
timer_check(!hotel_price_timer_due($last,$slot+3600),'exact SQL boundary excluded');
timer_check(hotel_price_timer_due($last,$slot+4500),'late run defers');
foreach ([[],['state'=>'failed'],['started_at'=>'bad'],['finished_at'=>gmdate('c',$slot+5000)],['finished_at'=>gmdate('c',$slot)]] as $bad) {
    try { hotel_price_timer_due($bad===[]?[]:$bad+$last,$slot+3600); throw new LogicException('invalid receipt accepted'); }
    catch (RuntimeException $expected) {}
}
$entry='*/15 * * * * /usr/bin/php /srv/data/hotel-price-timer-v1.php --tick';
foreach (['', "# notes\n5 * * * * /usr/bin/true\n", "10 * * * * /usr/bin/true"] as $before) {
    $after=hotel_price_timer_proposed_cron($before,$entry);
    timer_check(str_starts_with($after,$before) && substr_count($after,$entry)===1,'preserve other entries');
    timer_check(hotel_price_timer_proposed_cron($after,$entry)===$after,'install is idempotent');
}
foreach ([$entry."\n".$entry."\n",'15 * * * * /usr/bin/php /elsewhere/top500-daily-collector-v1.php'] as $conflict) {
    try { hotel_price_timer_proposed_cron($conflict,$entry); throw new LogicException('ambiguous timer accepted'); }
    catch (RuntimeException $expected) {}
}
$totals=['processed'=>6,'logical_processed'=>18,'observations_written'=>250,'failed'=>0,'partial'=>0,'fresh_targets'=>40,'pending_targets'=>20];
$done='TOP500_MONTHLY_DONE '.json_encode($totals,JSON_THROW_ON_ERROR);
timer_check(hotel_price_timer_result(0,$done)['state']==='collected','positive collection');
timer_check(hotel_price_timer_result(2,$done)['state']==='partial','partial preserves original result');
timer_check(hotel_price_timer_result(0,'TOP500_MONTHLY_BUSY')['state']==='busy','overlap skipped');
timer_check(hotel_price_timer_result(0,'TOP500_MONTHLY_RECENT idle_minutes=35')['state']==='recent','healthy schedule skipped');
foreach ([[0,''],[2,'TOP500_MONTHLY_BUSY'],[0,$done."\n".$done],[255,$done]] as [$code,$log])
    timer_check(hotel_price_timer_result($code,$log)['state']==='failed','unknown or contradictory outcome');
foreach ([0=>'exited_zero',124=>'timeout_exit_124',2=>'nonzero',-1=>'command_error'] as $exit=>$expected) {
    $calls = 0;
    $run = static function(array $command) use (&$calls,$exit):array {
        ++$calls;
        timer_check($command===['/usr/bin/timeout','100',PHP_BINARY,__FILE__,'--prepare-journal'],'prepare only');
        if ($exit===-1) throw new RuntimeException('private detail');
        return [$exit,'private detail'];
    };
    $sample=hotel_price_timer_prepare(__FILE__,gmdate('c',$slot),$run);
    timer_check($calls===1 && $sample['outcome']===$expected && $sample['elapsed_ms']>=0,'one preparation');
    timer_check($sample['tick_at']===gmdate('c',$slot) && $sample['exit']===($exit===-1?null:$exit),'bind tick');
    timer_check(!str_contains(json_encode($sample),'private detail') && !isset($sample['result']),'no raw output or receipt');
}
$missing=hotel_price_timer_prepare(__FILE__.'.missing',gmdate('c',$slot),static function(){throw new LogicException('must not start');});
timer_check($missing['outcome']==='unavailable' && $missing['exit']===null,'no fallback collection');
$base = ['mode'=>'existing_monitor_post_feed_hook','ok'=>true,'supplier_calls'=>0,'new_posts'=>0,
    'site_writes'=>0,'updated_pairs'=>0,'scanned_pairs'=>0,'updates'=>[],'detail'=>'private detail'];
$line = static fn(array $r):string => 'MONITOR_POST_FEED_RESULT='.json_encode($r)."\n";
foreach (['prepared','current','changed','unavailable'] as $status) {
    $output = $line($base+['journal_preparation'=>$status]);
    $calls = 0;
    $sample = hotel_price_timer_prepare(__FILE__, gmdate('c',$slot),
        static function(array $cmd) use (&$calls,$output):array {
            timer_check(++$calls===1 && end($cmd)==='--prepare-journal','one preparation only');
            return [0,$output];
        });
    timer_check($sample['preparation_status']===$status && $calls===1,'status despite zero exit');
    timer_check(!str_contains(json_encode($sample),'private detail'),'keep only enum');
    timer_check(hotel_price_timer_preparation_status(124,$output)===null,'ignore timeout output');
}
foreach ([$output.$output,'bad',$line($base),$line($base+['journal_preparation'=>'other']),
          $line(['updated_pairs'=>1,'journal_preparation'=>'prepared']+$base),
          $line(['ok'=>false,'journal_preparation'=>'prepared']+$base),
          $output.str_repeat(' ',65536)] as $bad) {
    timer_check(hotel_price_timer_preparation_status(0,$bad)===null,'reject invalid result');
}
echo "HOTEL_PRICE_TIMER_OK\n";
