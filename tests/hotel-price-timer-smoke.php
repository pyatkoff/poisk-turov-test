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
$prefix='MONITOR_POST_FEED_RESULT=';
foreach (['current','prepared','changed','unavailable'] as $outcome) {
    $result=$prefix.json_encode(['ok'=>true,'journal_preparation'=>$outcome,'other'=>'private'],JSON_THROW_ON_ERROR)."\n";
    timer_check(hotel_price_timer_preparation_outcome(0,$result)===$outcome,'preparation outcome '.$outcome);
}
$prepared=$prefix.'{"ok":true,"journal_preparation":"prepared"}'."\n";
foreach ([
    [0,false,'unknown'],[2,false,'failed'],
    [2,$prefix.'{"ok":false,"error":"hook_already_running","journal_preparation":"prepared"}'."\n",'failed'],
    [124,$prepared,'failed'],[2,$prepared,'failed'],[0,$prepared.$prepared,'unknown'],
    [0,"warning\n".$prepared,'unknown'],[0,$prefix."{\n",'unknown'],[0,'','unknown'],
    [0,str_replace('true','1',$prepared),'unknown'],[0,str_replace('prepared','hit',$prepared),'unknown'],
    [0,str_replace('true','false,"ok":true',$prepared),'unknown'],
    [2,$prefix.'{"ok":false,"error":"hook_already_running"}'."\n",'busy'],
    [2,$prefix.'{"ok":false,"error":"private"}'."\n",'failed'],
] as [$code,$log,$expected]) {
    timer_check(hotel_price_timer_preparation_outcome($code,$log)===$expected,'unconfirmed preparation '.$expected);
}
// The child is a synthetic CLI in a fresh private directory. No collector or cron.
$dir=sys_get_temp_dir().'/timer-test-'.bin2hex(random_bytes(12));
timer_check(mkdir($dir,0700),'private test directory');
$hook=$dir.'/monitor-price-hook.php';
$diagnostic=$dir.'/last-journal-preparation.json';
$check=$dir.'/last-check.json';
try {
    file_put_contents($hook, <<<'PHP'
<?php
if ($argv!==[__FILE__,'--prepare-journal']) exit(3);
file_put_contents(__DIR__.'/calls','1',FILE_APPEND);
echo 'MONITOR_POST_FEED_RESULT={"ok":true,"journal_preparation":"prepared","detail":"private"}'.PHP_EOL;
PHP
    );
    $receipt=['state'=>'recent','exit'=>0];
    $sha=hotel_price_timer_save($check,$receipt);
    $bytes=json_encode($receipt,JSON_THROW_ON_ERROR)."\n";
    timer_check(hash('sha256',$bytes)===$sha,'exact collector hash including newline');
    hotel_price_timer_prepare_journal($dir,$dir,$sha);
    $row=json_decode(file_get_contents($diagnostic),true,16,JSON_THROW_ON_ERROR);
    timer_check(array_keys($row)===['check_sha256','finished_at','duration_ms','exit','outcome']
        && $row['check_sha256']===$sha && $row['exit']===0 && $row['outcome']==='prepared'
        && is_int($row['duration_ms']) && $row['duration_ms']>=0,'bounded preparation receipt');
    unlink($diagnostic);
    mkdir($diagnostic,0700); // Block only the optional receipt.
    hotel_price_timer_prepare_journal($dir,$dir,$sha);
    timer_check(file_get_contents($check)===$bytes && file_get_contents($dir.'/calls')==='11',
        'failed diagnostic leaves the check unchanged and never retries');
} finally {
    if (is_dir($diagnostic)) rmdir($diagnostic);
    foreach ([$hook,$check,$diagnostic,$dir.'/calls'] as $file) if (is_file($file)) unlink($file);
    rmdir($dir);
}
echo "HOTEL_PRICE_TIMER_OK\n";
