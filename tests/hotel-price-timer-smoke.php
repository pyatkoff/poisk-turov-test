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
$warm='2,17,32,47 * * * * /usr/bin/php /srv/data/hotel-price-timer-v1.php --warm';
$cron=hotel_price_timer_proposed_cron($entry."\n",$entry,$warm);
timer_check($cron===$entry."\n".$warm."\n" && hotel_price_timer_proposed_cron($cron,$entry,$warm)===$cron,'single separate preparer');
foreach ([$warm,'1 * * * * php hook.php --prepare-journal'] as $duplicate) {
    try { hotel_price_timer_proposed_cron($cron.$duplicate,$entry,$warm); throw new LogicException('duplicate'); }
    catch (RuntimeException $expected) {}
}
$slot=1800000000;
$last=['started_at'=>gmdate('c',$slot+2),'finished_at'=>gmdate('c',$slot+1281),'state'=>'partial','result'=>$totals];
$check=['started_at'=>gmdate('c',$slot+2701),'finished_at'=>gmdate('c',$slot+2702),'state'=>'recent','exit'=>0];
foreach ([1920,2819,2820,2879,2880,3720] as $at)
    timer_check(hotel_price_warm_due($last,$check,$slot+$at)===in_array($at,[2820,2879],true),'prepare window');
timer_check(!hotel_price_warm_due($last,[],$slot+2820),'missing check');
timer_check(!hotel_price_warm_due($last,['state'=>'busy']+$check,$slot+2820),'busy check');
// A saved prefix is progress only. Never infer readiness from a zero exit.
$prep=['mode'=>'existing_monitor_post_feed_hook','ok'=>true,'updates'=>[],
    'supplier_calls'=>0,'new_posts'=>0,'site_writes'=>0,'updated_pairs'=>0,'scanned_pairs'=>0];
foreach (['current','prepared','partial','changed','unavailable','unknown'] as $outcome) {
    $payload=$prep+['journal_preparation'=>$outcome];
    $log='MONITOR_POST_FEED_RESULT='.json_encode($payload);
    timer_check(hotel_price_timer_preparation_status(0,$log)===($outcome==='unknown'?null:$outcome),'prepare status');
    timer_check(hotel_price_timer_preparation_status(124,$log)===null,'prepare timeout');
    $payload['site_writes']=1;
    timer_check(hotel_price_timer_preparation_status(0,'MONITOR_POST_FEED_RESULT='.json_encode($payload))===null,'prepare side effect');
}
require_once __DIR__.'/../scripts/deploy/install_price_collector.php';
$receipt=json_encode($last);
$cycle=['native_receipt_sha256'=>hash('sha256',$receipt),'state'=>'budget_exhausted','finished_at'=>gmdate('c',$slot+2300)];
foreach (['ok','pending','batch','late','other','started'] as $case) {
    $row=['schema'=>1,'pending'=>$case==='pending'?[]:null,'feed_batch'=>$case==='batch'?[]:null,'nightly_cycle'=>$cycle];
    if ($case==='started') $row['nightly_cycle']['state']='started';
    $stream=fopen('php://temp','w+');
    fwrite($stream,"{}\n".json_encode($row)."\n");
    try {
        price_idle($stream,$case==='other'?$receipt."\n":$receipt,$slot+($case==='late'?3490:3090));
        if ($case!=='ok') throw new LogicException('accepted '.$case);
    } catch (RuntimeException $e) { if ($case==='ok') throw $e; }
}
require_once __DIR__.'/../v2/data/top500-daily-collector-v1.php';
$db=new PDO('sqlite::memory:');
$db->exec('CREATE TABLE prices(id INTEGER PRIMARY KEY)');
foreach ([1,2,1000,1001] as $count) {
    $rows=top500_daily_persist($db,[['tours'=>range(1,$count)]],function()use($db,$count){
        timer_check($db->inTransaction()===($count>=2 && $count<=1000),'bounded commits');
        $db->exec("INSERT INTO prices VALUES ($count)");
        return ['written'=>1];
    });
    timer_check(!$db->inTransaction() && $rows===['written'=>1],'returned after commit');
}
try {
    top500_daily_persist($db,[['tours'=>[1,2]]],function()use($db){
        $db->exec('INSERT INTO prices VALUES (55)');
        throw new RuntimeException('fixture');
    });
    throw new LogicException('error lost');
} catch (RuntimeException $e) { timer_check($e->getMessage()==='fixture','unexpected error'); }
timer_check(!$db->inTransaction() && (int)$db->query('SELECT COUNT(*) FROM prices')->fetchColumn()===4,'failed batch rolled back');
echo "HOTEL_PRICE_TIMER_OK\n";
