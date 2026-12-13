<?php
declare(strict_types=1);
require_once __DIR__.'/../v2/data/hotel-price-timer-v1.php';
function timer_check(bool $ok,string $label):void { if (!$ok) throw new RuntimeException($label); }
$command=hotel_price_timer_collector_command('/srv/data');
timer_check($command[1]==='/srv/data/top500-daily-collector-v1.php','canonical collector');
timer_check(in_array('--if-idle-minutes=65',$command,true) && in_array('--budget=100',$command,true),'collection cadence and budget');
timer_check(array_values(array_filter($command,static fn(string $arg):bool=>str_starts_with($arg,'--max-seconds=')))===['--max-seconds=1320'],'reserve time before the PRICE admission deadline');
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
timer_check(hotel_price_timer_result(0,'TOP500_MONTHLY_RECENT idle_minutes=65')['state']==='recent','healthy schedule skipped');
foreach ([[0,''],[2,'TOP500_MONTHLY_BUSY'],[0,$done."\n".$done],[255,$done]] as [$code,$log])
    timer_check(hotel_price_timer_result($code,$log)['state']==='failed','unknown or contradictory outcome');
// Exercise both native writer start windows against an isolated receipt.
$dir=sys_get_temp_dir().'/timer-window-'.bin2hex(random_bytes(10));
timer_check(mkdir($dir,0700),'create test directory');
$path=$dir.'/last-collection.json';
$start=1797156001;
try {
    timer_check(!hotel_price_timer_can_prepare($dir,$start),'no receipt');
    foreach ([['collected',0,60,1500],['partial',2,851,1500],['collected',0,900,1500],
              ['collected',0,1320,1920],['partial',2,1499,2099],['partial',2,1500,2100]] as [$state,$exit,$duration,$cutoff]) {
        $row=['started_at'=>gmdate('c',$start),'finished_at'=>gmdate('c',$start+$duration),
            'state'=>$state,'result'=>array_replace($totals,['failed'=>$exit===2?2:0]),'price_gaps'=>null,'exit'=>$exit];
        hotel_price_timer_save($path,$row);
        $raw=file_get_contents($path);
        timer_check(!hotel_price_timer_can_prepare($dir,$start+900),'first idle tick');
        timer_check(!hotel_price_timer_can_prepare($dir,$start+$cutoff-1),'cache reader still deferred');
        timer_check(hotel_price_timer_can_prepare($dir,$start+$cutoff),'cache reader may resume');
        timer_check(hotel_price_timer_can_prepare($dir,$start+$cutoff+1),'after deferral');
        timer_check(file_get_contents($path)===$raw,'immutable collection receipt');
    }
    rename($path,$dir.'/other.json');
    symlink($dir.'/other.json',$path);
    timer_check(!hotel_price_timer_can_prepare($dir,$start+3600),'redirected receipt');
    unlink($path);
    $duplicate=str_replace('{"started_at":','{"started_at":"2099-01-01T00:00:00+00:00","started_at":',$raw);
    foreach (['',$duplicate,rtrim($raw),"{bad}\n",str_repeat(' ',262144).$raw] as $bad) {
        file_put_contents($path,$bad);
        timer_check(!hotel_price_timer_can_prepare($dir,$start+3600),'invalid receipt');
    }
    foreach ([['state'=>'recent'],['started_at'=>null],['finished_at'=>[]],['started_at'=>'2026-02-30T00:00:00+00:00'],
              ['finished_at'=>gmdate('c',$start-1)],['finished_at'=>gmdate('c',$start+3601)]] as $bad) {
        hotel_price_timer_save($path,array_replace($row,$bad));
        timer_check(!hotel_price_timer_can_prepare($dir,$start+3600),'untrusted collection time');
    }
} finally {
    if (is_link($path) || is_file($path)) unlink($path);
    if (is_file($dir.'/other.json')) unlink($dir.'/other.json');
    rmdir($dir);
}
echo "HOTEL_PRICE_TIMER_OK\n";
