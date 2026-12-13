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
    timer_check(hotel_price_timer_preparation_skip($dir,$start)==='unverified_collection','no receipt');
    foreach ([['collected',0,60,1500],['partial',2,851,1500],['collected',0,900,1500],
              ['collected',0,1320,1920],['partial',2,1499,2099],['partial',2,1500,2100]] as [$state,$exit,$duration,$cutoff]) {
        $row=['started_at'=>gmdate('c',$start),'finished_at'=>gmdate('c',$start+$duration),
            'state'=>$state,'result'=>array_replace($totals,['failed'=>$exit===2?2:0]),'price_gaps'=>null,'exit'=>$exit];
        hotel_price_timer_save($path,$row);
        $raw=file_get_contents($path);
        timer_check(hotel_price_timer_preparation_skip($dir,$start+900)===($duration>900?'unverified_collection':'deferred'),'first idle tick');
        timer_check(hotel_price_timer_preparation_skip($dir,$start+$cutoff-1)==='deferred','cache reader still deferred');
        timer_check(hotel_price_timer_preparation_skip($dir,$start+$cutoff)===null,'cache reader may resume');
        timer_check(hotel_price_timer_preparation_skip($dir,$start+$cutoff+1)===null,'after deferral');
        timer_check(file_get_contents($path)===$raw,'immutable collection receipt');
    }
    rename($path,$dir.'/other.json');
    symlink($dir.'/other.json',$path);
    timer_check(hotel_price_timer_preparation_skip($dir,$start+3600)==='unverified_collection','redirected receipt');
    unlink($path);
    $duplicate=str_replace('{"started_at":','{"started_at":"2099-01-01T00:00:00+00:00","started_at":',$raw);
    foreach (['',$duplicate,rtrim($raw),"{bad}\n",str_repeat(' ',262144).$raw] as $bad) {
        file_put_contents($path,$bad);
        timer_check(hotel_price_timer_preparation_skip($dir,$start+3600)==='unverified_collection','invalid receipt');
    }
    foreach ([['state'=>'recent'],['started_at'=>null],['finished_at'=>[]],['started_at'=>'2026-02-30T00:00:00+00:00'],
              ['finished_at'=>gmdate('c',$start-1)],['finished_at'=>gmdate('c',$start+3601)]] as $bad) {
        hotel_price_timer_save($path,array_replace($row,$bad));
        timer_check(hotel_price_timer_preparation_skip($dir,$start+3600)==='unverified_collection','untrusted collection time');
    }
} finally {
    if (is_link($path) || is_file($path)) unlink($path);
    if (is_file($dir.'/other.json')) unlink($dir.'/other.json');
    rmdir($dir);
}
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
    [2,$prefix.'{"ok":false,"error":"hook_already_running"}'."\n",'failed'],
    [2,$prefix.'{"ok":false,"error":"private"}'."\n",'failed'],
] as [$code,$log,$expected]) {
    timer_check(hotel_price_timer_preparation_outcome($code,$log)===$expected,'unconfirmed preparation '.$expected);
}
$lock=['mode'=>'shared','opened'=>true,'would_block'=>true];
$busy=['ok'=>false,'mode'=>'existing_monitor_post_feed_hook','result_status'=>'blocked','error'=>'hook_already_running','journal_lock'=>$lock];
$hookLog=static fn(array $row):string=>$prefix.json_encode($row,JSON_THROW_ON_ERROR)."\n";
timer_check(hotel_price_timer_preparation_outcome(2,$hookLog($busy))==='busy','confirmed shared lock contention');
foreach (['open_failed'=>['opened'=>false,'would_block'=>null],'lock_failed'=>['would_block'=>false]] as $expected=>$fields) {
    $log=$hookLog(['journal_lock'=>$fields+$lock]+$busy);
    timer_check(hotel_price_timer_preparation_outcome(2,$log)===$expected,'distinct preparation outcome '.$expected);
}
foreach ([
    null, true, ['shared',true,true], ['mode'=>'shared','opened'=>true],
    ['mode'=>'exclusive']+$lock, ['opened'=>false]+$lock, ['opened'=>1]+$lock,
    ['would_block'=>null]+$lock, ['would_block'=>'true']+$lock,
    $lock+['extra'=>true],
] as $index=>$badLock) {
    $log=$hookLog(['journal_lock'=>$badLock]+$busy);
    timer_check(hotel_price_timer_preparation_outcome(2,$log)==='failed','unconfirmed lock contention '.$index);
}
foreach ([['ok'=>true],['error'=>'other'],['result_status'=>'completed'],['mode'=>'read_only_hook_inspection'],
          ['journal_preparation'=>null],['journal_preparation'=>'prepared']] as $bad) {
    timer_check(hotel_price_timer_preparation_outcome(2,$hookLog($bad+$busy))==='failed','contradictory lock result');
}
timer_check(hotel_price_timer_preparation_outcome(0,$hookLog($busy))==='unknown','lock contention with exit zero');
timer_check(hotel_price_timer_preparation_outcome(124,$hookLog($busy))==='failed','timeout despite lock result');
foreach ([$lock,null] as $unexpectedLock) {
    $log=$hookLog(['ok'=>true,'journal_preparation'=>'prepared','journal_lock'=>$unexpectedLock]);
    timer_check(hotel_price_timer_preparation_outcome(0,$log)==='unknown','lock error contradicts success');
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
    $collection=$dir.'/last-collection.json';
    $recent=['started_at'=>gmdate('c',$start),'finished_at'=>gmdate('c',$start+851),
        'state'=>'partial','result'=>$totals,'price_gaps'=>null,'exit'=>2];
    hotel_price_timer_prepare_journal($dir,$dir,$sha,$start+1500);
    $missing=json_decode(file_get_contents($diagnostic),true,16,JSON_THROW_ON_ERROR);
    timer_check($missing['outcome']==='unverified_collection' && $missing['exit']===null
        && !file_exists($dir.'/calls'),'no preparation on a missing collection');
    hotel_price_timer_save($collection,$recent);
    hotel_price_timer_prepare_journal($dir,$dir,$sha,$start+1500);
    $row=json_decode(file_get_contents($diagnostic),true,16,JSON_THROW_ON_ERROR);
    timer_check(array_keys($row)===['check_sha256','finished_at','duration_ms','exit','outcome']
        && $row['check_sha256']===$sha && $row['exit']===0 && $row['outcome']==='prepared'
        && is_int($row['duration_ms']) && $row['duration_ms']>=0,'bounded preparation receipt');
    // A successful earlier tick must not be mistaken for another invocation.
    $next=hotel_price_timer_save($check,$receipt+['started_at'=>gmdate('c',$start+4500)]);
    $recent['started_at']=gmdate('c',$start+3600);
    $recent['finished_at']=gmdate('c',$start+4451);
    hotel_price_timer_save($collection,$recent);
    hotel_price_timer_prepare_journal($dir,$dir,$next,$start+4500);
    $skipped=json_decode(file_get_contents($diagnostic),true,16,JSON_THROW_ON_ERROR);
    timer_check($next!==$sha && $skipped['check_sha256']===$next && $skipped['outcome']==='deferred'
        && $skipped['exit']===null && $skipped['duration_ms']===null
        && file_get_contents($dir.'/calls')==='1','skip replaces stale success without a child');
    rename($hook,$hook.'.off');
    $next=hotel_price_timer_save($check,$receipt+['started_at'=>gmdate('c',$start+5400)]);
    hotel_price_timer_prepare_journal($dir,$dir,$next,$start+5400);
    $missing=json_decode(file_get_contents($diagnostic),true,16,JSON_THROW_ON_ERROR);
    timer_check($missing['outcome']==='hook_unavailable' && $missing['exit']===null
        && $missing['duration_ms']===null && $missing['check_sha256']===$next,'missing hook');
    rename($hook.'.off',$hook);
    unlink($diagnostic);
    mkdir($diagnostic,0700); // Block only the optional receipt.
    $next=hotel_price_timer_save($check,$receipt+['started_at'=>gmdate('c',$start+6300)]);
    hotel_price_timer_prepare_journal($dir,$dir,$next,$start+6300);
    timer_check(hash_file('sha256',$check)===$next && file_get_contents($dir.'/calls')==='11',
        'failed diagnostic leaves the check unchanged and never retries');
} finally {
    if (is_dir($diagnostic)) rmdir($diagnostic);
    foreach ([$hook,$hook.'.off',$check,$dir.'/last-collection.json',$diagnostic,$dir.'/calls'] as $file) if (is_file($file)) unlink($file);
    rmdir($dir);
}
echo "HOTEL_PRICE_TIMER_OK\n";
