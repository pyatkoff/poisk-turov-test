<?php
declare(strict_types=1);
require_once __DIR__.'/../v2/data/top500-monthly-plan-v1.php';
function monthly_check(bool $ok, string $label): void { if (!$ok) throw new RuntimeException($label); }
$ids=range(1,65); $hotels=[];
foreach ($ids as $id) $hotels[]=['id'=>$id,'country_id'=>$id<=45?4:8,'is_active'=>1];
$departures=[['departure_id'=>1,'country_id'=>4],['departure_id'=>3,'country_id'=>8]];
foreach (['2026-09-09','2026-12-31','2027-01-31','2028-02-01'] as $today) {
    $plan=v2_top500_monthly_plan($ids,$hotels,$departures,$today);
    monthly_check(count($plan['months'])===12,'all twelve months');
    monthly_check($plan['hotel_count']===65,'all searchable hotels');
    $seen=[]; $keys=[];
    foreach ($plan['targets'] as $target) {
        monthly_check(!isset($keys[$target['target_key']]),'unique stable key'); $keys[$target['target_key']]=true;
        $from=new DateTimeImmutable($target['date_from']); $to=new DateTimeImmutable($target['date_to']);
        monthly_check($from<=$to && $from->diff($to)->days<=6,'weekly bounds');
        monthly_check($from->format('Y-m')===$target['month'] && $to->format('Y-m')===$target['month'],'no cross-month leakage');
        monthly_check(count($target['hotel_ids'])<=30,'supplier batch cap');
        monthly_check($target['departure_id']===($target['country_id']===4?1:3),'route-safe departure');
        foreach ($target['hotel_ids'] as $id) for($d=$from;$d<=$to;$d=$d->modify('+1 day')) {
            $k=$id.':'.$d->format('Y-m-d'); monthly_check(!isset($seen[$k]),'no overlapping dates'); $seen[$k]=true;
        }
    }
    $begin=(new DateTimeImmutable($today))->modify('+1 day'); $end=new DateTimeImmutable($plan['date_to']);
    foreach ($ids as $id) for($d=$begin;$d<=$end;$d=$d->modify('+1 day')) monthly_check(isset($seen[$id.':'.$d->format('Y-m-d')]),'every hotel on every future day including month tail');
}
$plan=v2_top500_monthly_plan($ids,$hotels,$departures,'2026-09-09');
monthly_check(in_array('2026-11',array_column(array_slice($plan['targets'],0,12),'month'),true),'November not starved');
$now=200000; $targets=array_slice($plan['targets'],0,6); $attempts=[];
foreach ([['success',$now-1,1],['empty',$now-1,2],['failure',$now-1000,3],['timeout',$now-5,4],['started',0,5]] as $i=>[$status,$finished,$id]) $attempts[]=['id'=>$id,'target_key'=>$targets[$i]['target_key'],'status'=>$status,'started_epoch'=>$now-2000,'finished_epoch'=>$finished,'search_id'=>$status==='started'?0:100+$id,'error_text'=>$status==='timeout'?'partial results saved; resume existing search':null];
$q=v2_top500_monthly_queue($targets,$attempts,$now);
monthly_check($q['fresh']===2 && $q['pending']===4 && $q['deferred']===2,'honest states and ambiguity cooldown');
monthly_check(in_array(104,array_column($q['targets'],'resume_search_id'),true),'timeout resumes known search');
monthly_check(!in_array(103,array_column($q['targets'],'resume_search_id'),true),'expired failure cannot resume after cooldown');
// A retained provider search may disappear within its twenty-minute resume window.
// Only the exact LOCAL client formatter is terminal; never infer it from a body.
$goneTarget=$targets[2];
$goneAttempt=['id'=>42,'target_key'=>$goneTarget['target_key'],'status'=>'failure',
    'started_epoch'=>$now-1100,'finished_epoch'=>$now-901,'search_id'=>14162884988];
foreach([404,410] as $httpStatus){
    foreach(range(1,4) as $httpAttempt){
        $a=$goneAttempt+['error_text'=>'Tourvisor HTTP '.$httpStatus.' after '.$httpAttempt.' attempt(s)'];$saved=$a;
        $gone=v2_top500_monthly_queue([$goneTarget],[$a],$now);
        monthly_check($gone['fresh']===0&&$gone['pending']===1&&$gone['deferred']===0&&count($gone['targets'])===1,'expired search stays due, not successful');
        $next=$gone['targets'][0];
        monthly_check($next['target_key']===$goneTarget['target_key']&&$next['resume_search_id']===null&&$next['resume_attempt_id']===null,'expired search receives a new attempt on the next pass');
        monthly_check($a===$saved&&$a['status']==='failure'&&$a['search_id']===14162884988&&$a['id']===42,'expired search original failure and search identity retained');
    }
    $a=$goneAttempt+['error_text'=>'Tourvisor HTTP '.$httpStatus.' after 1 attempt(s)'];$a['finished_epoch']=$now-899;$saved=$a;
    $cooldown=v2_top500_monthly_queue([$goneTarget],[$a],$now);
    monthly_check($cooldown['targets']===[]&&$cooldown['fresh']===0&&$cooldown['pending']===1&&$cooldown['deferred']===1&&$a===$saved,'expired search keeps the failure cooldown');
    $a['finished_epoch']=$now-900;
    $cooled=v2_top500_monthly_queue([$goneTarget],[$a],$now);
    monthly_check(count($cooled['targets'])===1&&$cooled['targets'][0]['resume_search_id']===null,'expired search cooldown boundary creates no retained resume');
}
foreach([
    'Tourvisor HTTP 500 after 1 attempt(s)',
    'Tourvisor HTTP 429 after 4 attempt(s)',
    'Tourvisor HTTP 503 after 4 attempt(s)',
    'Tourvisor connection error after 4 attempts: operation timed out',
    'response body mentions 410',
    'Tourvisor HTTP 404 after 1 attempt(s) response body',
    'prefix Tourvisor HTTP 410 after 1 attempt(s)',
    'Tourvisor HTTP 410 after 1 attempt(s) response body',
    'Tourvisor HTTP 410 after 0 attempt(s)',
    'Tourvisor HTTP 410 after 5 attempt(s)',
    'Tourvisor HTTP 410 after 01 attempt(s)',
    'Tourvisor HTTP 410 after 1 attempts',
    "Tourvisor HTTP 410 after 1 attempt(s)\n",
    " Tourvisor HTTP 410 after 1 attempt(s)",
    410,null,
] as $message){
    $a=$goneAttempt+['error_text'=>$message];$saved=$a;
    $retry=v2_top500_monthly_queue([$goneTarget],[$a],$now);
    monthly_check($retry['targets'][0]['resume_search_id']===14162884988&&$retry['targets'][0]['resume_attempt_id']===42&&$a===$saved,'noncanonical/other failure retains known search');
}
foreach(['timeout','started'] as $status){
    $a=$goneAttempt+['error_text'=>'partial results saved; resume existing search'];$a['status']=$status;$saved=$a;
    $retry=v2_top500_monthly_queue([$goneTarget],[$a],$now);
    monthly_check($retry['targets'][0]['resume_search_id']===14162884988&&$retry['targets'][0]['resume_attempt_id']===42&&$a===$saved,'ordinary incomplete search still resumes');
}

// 20-min lifetime is anchored to creation or a confirmed partial result read,
// never to a failed transport attempt or a fabricated later receipt.
$ttl=['id'=>555,'target_key'=>$goneTarget['target_key'],'status'=>'started','started_epoch'=>$now-1199,'finished_epoch'=>0,'search_id'=>100012];
monthly_check(v2_top500_search_can_resume($ttl,$now),'19m59s retained');
$ttl['started_epoch']=$now-1200;
monthly_check(!v2_top500_search_can_resume($ttl,$now),'exact 20m expiry');
$ttl['status']='timeout';$ttl['started_epoch']=$now-5000;$ttl['finished_epoch']=$now-1199;
$ttl['error_text']='partial results saved; resume existing search';
monthly_check(v2_top500_search_can_resume($ttl,$now),'confirmed partial read renews lifetime');
$ttl['finished_epoch']=$now-1200;
monthly_check(!v2_top500_search_can_resume($ttl,$now),'confirmed continuation expires exactly');
$ttl['finished_epoch']=$now-10;$ttl['status']='failure';
monthly_check(!v2_top500_search_can_resume($ttl,$now),'failed contact does not renew');
$ttl['status']='timeout';$ttl['error_text']='unknown transport outcome';
monthly_check(!v2_top500_search_can_resume($ttl,$now)&&v2_top500_search_in_cooldown($ttl,$now),'unverified partial cannot renew but must not duplicate');
$ttl['finished_epoch']=$now-1200;monthly_check(!v2_top500_search_in_cooldown($ttl,$now),'ambiguous full lifetime boundary releases scope');
$ttl['finished_epoch']=$now+1;
monthly_check(!v2_top500_search_can_resume($ttl,$now),'future timestamp cannot renew');
// Published cohorts must outrank never-visited nonpublished targets without
// changing logical identities, cooldowns, or retained search resumes.
$priorityTargets=array_slice($plan['targets'],0,4);
foreach ($priorityTargets as $i => &$priorityTarget) $priorityTarget['hotel_ids'] = [10000 + $i];
unset($priorityTarget);
$priorityHotel=$priorityTargets[3]['hotel_ids'][0];
$priorityQueue=v2_top500_monthly_queue($priorityTargets,[],$now,24,[$priorityHotel]);
monthly_check($priorityQueue['targets'][0]['target_key']===$priorityTargets[3]['target_key'], 'published missing window gets first turn');
$priorityAttempt=['id'=>88,'target_key'=>$priorityTargets[1]['target_key'],'status'=>'timeout','started_epoch'=>$now-100,'finished_epoch'=>$now-20,'search_id'=>1234];
$resumePriority=v2_top500_monthly_queue($priorityTargets,[$priorityAttempt],$now,24,[$priorityHotel]);
monthly_check($resumePriority['targets'][0]['resume_search_id']===1234,'existing retained search remains first');
monthly_check($resumePriority['targets'][1]['target_key']===$priorityTargets[3]['target_key'],'published cohort follows retained search');
$recoveryOnly = v2_top500_execution_targets($resumePriority['targets'], true);
monthly_check(count($recoveryOnly) === 1 && $recoveryOnly[0]['resume_search_id'] === 1234
    && $recoveryOnly[0]['_logical_targets'][0]['resume_attempt_id'] === 88,
    'resume-only keeps the original search and attempt and excludes due new searches');
monthly_check(v2_top500_execution_targets($priorityQueue['targets'], true) === [],
    'resume-only is empty when there are no saved searches');
monthly_check(v2_top500_execution_targets($gone['targets'], true) === [],
    'resume-only never replaces a terminal provider search with a new one');
$expiry=v2_top500_monthly_queue($targets,$attempts,$now+90000);
monthly_check($expiry['fresh']===0 && count($expiry['targets'])===6,'completed pairs become due again');
$changed=$hotels; $changed[0]['is_active']=0;
$degraded=v2_top500_monthly_plan($ids,$changed,$departures,'2026-09-09');
monthly_check($degraded['missing_catalog_count']===1 && $degraded['hotel_count']===64,'missing hotel explicit');
monthly_check($degraded['targets'][0]['target_key']!==$plan['targets'][0]['target_key'],'batch composition invalidates prior coverage');
$stable=v2_top500_monthly_plan($ids,$hotels,$departures,'2026-09-10');
$nov=static fn($p)=>array_column(array_values(array_filter($p['targets'],static fn($t)=>$t['month']==='2026-11')),'target_key');
monthly_check($nov($stable)===$nov($plan),'future keys stable across daily runs');
foreach (['2026-02-30','garbage'] as $invalid) { try {v2_top500_monthly_plan($ids,$hotels,$departures,$invalid); throw new LogicException('invalid date allowed');} catch(InvalidArgumentException $e){} }
// Production has many more than two countries. The former nesting exhausted
// a 64-target worker on September/October despite passing the small fixture.
$manyHotels=[]; $manyDepartures=[];
foreach(range(1,40) as $country){
    $manyHotels[]=['id'=>$country,'country_id'=>$country,'is_active'=>1];
    $manyDepartures[]=['departure_id'=>1,'country_id'=>$country];
}
$many=v2_top500_monthly_plan(range(1,40),$manyHotels,$manyDepartures,'2026-09-09');
$initial=array_slice($many['targets'],0,64);
monthly_check(count(array_unique(array_column($initial,'month')))===12,'all months in first bounded many-country pass');
monthly_check(count(array_filter($initial,static fn($t)=>$t['country_id']===4&&$t['month']==='2026-11'))>0,'Turkey November not starved by country count');
$prior=[];
foreach($initial as $i=>$target)if(in_array($target['month'],['2026-09','2026-10'],true))$prior[]=['id'=>$i+1,'target_key'=>$target['target_key'],'status'=>'success','started_epoch'=>$now-10,'finished_epoch'=>$now-1,'search_id'=>1000+$i];
$continued=v2_top500_monthly_queue($many['targets'],$prior,$now);
monthly_check(count(array_filter(array_slice($continued['targets'],0,64),static fn($t)=>$t['country_id']===4&&$t['month']==='2026-11'))>0,'prior successes retained while November advances');
require_once __DIR__.'/top500-monthly-execution-smoke.php';
// Twelve dates for one missing hotel must leave room for first prices at other
// hotels, without sacrificing retained searches, seasonal work or the long horizon.
$coverageTargets = [];
foreach ([[10,'2027-09-01'],[20,'2027-06-01'],[30,'2026-12-01'],[30,'2026-12-08'],[40,'2026-12-01'],[50,'2026-12-01'],[60,'2026-12-01']] as $i => [$hotel,$date]) {
    $coverageTargets[] = ['criterion'=>'hotel_batch','target_key'=>"p$i",'hotel_ids'=>[$hotel],
        'departure_id'=>$hotel===50?2:1,'date_from'=>$date,'country_id'=>1,'month'=>substr($date,0,7),
        'resume_search_id'=>$hotel===10?123:null];
}
$missing = [1=>array_fill_keys([30,40,50,60],true)];
$ranked = v2_prioritize_missing_hotel_prices($coverageTargets,$missing,5);
monthly_check(array_column($ranked,'target_key')===['p0','p2','p4','p1','p3','p5','p6'],'retained first, distinct missing hotels next, whole horizon and original keys kept');
$withGap = v2_seasonal_gap_pass_targets($coverageTargets,[['target_key'=>'seo','month'=>'2026-12','country_id'=>1]],4,1,'2026-12',1,$missing);
monthly_check(array_column($withGap,'target_key')===['seo','p2','p3','p4'],'filter before assigning gap and hotel budgets');
$otherCity = v2_prioritize_missing_hotel_prices([$coverageTargets[1],$coverageTargets[5]],$missing,2);
monthly_check($otherCity[0]['target_key']==='p1','another departure cannot give a hotel price priority');
$publicationPriority = [1=>array_fill_keys([20,50,60],true)];
$priorityRanked = v2_prioritize_missing_hotel_prices($coverageTargets,$missing,5,$publicationPriority);
monthly_check(array_column($priorityRanked,'target_key')===['p0','p6','p2','p1','p3','p4','p5'],
    'preferred missing price goes ahead of other gaps; current minima and other departures get no boost');
$priorityPass = v2_seasonal_gap_pass_targets($coverageTargets,[['target_key'=>'seo','month'=>'2026-12','country_id'=>1]],4,1,'',0,$missing,$publicationPriority);
monthly_check(array_column($priorityPass,'target_key')===['seo','p0','p6','p1'],
    'preferred missing price uses the existing first-price slot and preserves reserve and resume');

$feed = <<<'XML'
<yml_catalog><shop><offers>
    <offer id="tg_20"/><offer id="max_20"/>
    <offer id="tg_30"><price>120000</price></offer><offer id="max_30"><price>124000</price></offer>
    <offer id="tg_40"><price>0.00</price></offer>
    <offer id="tg_50"/><offer id="max_50"/>
    <offer id="tg_60"><price> </price></offer><offer id="max_60"><price>110000</price></offer>
    <offer id="tg_70"/><offer id="tg_70"><price>100000</price></offer><offer id="max_70"/>
    <offer id="tg_80"><price>unknown</price></offer><offer id="max_80"/>
</offers></shop></yml_catalog>
XML;
$noFreshApproved = $missing[1] + [70=>true,80=>true];
$noFreshApproved = array_intersect_key($noFreshApproved, array_fill_keys([20,30,40,60,70,80], true));
$feedGaps = v2_published_feed_price_gaps($feed, $noFreshApproved);
monthly_check($feedGaps === [60=>true], 'prioritize only unambiguous published pairs with a gap and no fresh source');
$feedRanked = v2_seasonal_gap_pass_targets($coverageTargets, [], 5, 0, '', 0, $missing, [], [1=>$feedGaps]);
monthly_check(array_column($feedRanked,'target_key')===['p0','p6','p2','p1','p3'],
    'integrated feed hint fills first-price slots within budget and after retained searches');

$batches = [];
foreach ([
    ['retained', [101], '2026-12-01', 1, 123],
    ['ordinary', [120], '2026-12-01', 1, null],
    ['early', [101,102], '2026-12-01', 1, null],
    ['wide', range(103,112), '2026-12-02', 1, null],
    ['overlap', [...range(103,111),113], '2026-12-03', 1, null],
    ['distinct', [114,115], '2026-12-04', 1, null],
    ['equally-wide-later', [116,117], '2026-12-05', 1, null],
    ['other-departure', range(101,119), '2026-12-01', 2, null],
] as [$key,$hotelIds,$date,$departure,$searchId]) {
    $batches[] = ['criterion'=>'hotel_batch','target_key'=>$key,'hotel_ids'=>$hotelIds,
        'departure_id'=>$departure,'country_id'=>1,'date_from'=>$date,'month'=>'2026-12','resume_search_id'=>$searchId];
}
$emptyFeedPrices = [1=>array_fill_keys(range(101,119), true)];
$seoReserve = [['target_key'=>'seo','month'=>'2026-12','country_id'=>1]];
$sameBudget = v2_seasonal_gap_pass_targets($batches, $seoReserve, 6, 1, '', 0, $emptyFeedPrices, [], $emptyFeedPrices);
monthly_check(array_column($sameBudget,'target_key')===['seo','retained','wide','distinct','ordinary','early'],
    'wider published coverage uses the same reserve, discounts overlap and retained hotels, breaks ties by date');
$fallback = v2_seasonal_gap_pass_targets($batches, $seoReserve, 6, 1, '', 0, $emptyFeedPrices);
monthly_check(array_column($fallback,'target_key')===['seo','retained','early','wide','ordinary','overlap'],
    'without a feed hint the existing scheduling order is preserved');

monthly_check(v2_published_feed_price_gaps('<yml_catalog><shop>', $noFreshApproved) === null,
    'truncated feed falls back to normal scheduling');
monthly_check(v2_published_feed_price_gaps('<!DOCTYPE yml_catalog SYSTEM "file:///synthetic.xml">'.$feed, $noFreshApproved) === null,
    'external declarations are rejected');
monthly_check(v2_published_feed_price_gaps(str_repeat(' ', V2_PUBLISHED_FEED_MAX_BYTES + 1), $noFreshApproved) === null,
    'oversized snapshot falls back to normal scheduling');
monthly_check(v2_published_feed_price_gaps($feed, [20=>true]) === [20=>true],
    'both channels with no price fields are recognized when otherwise eligible');
echo "TOP500_MONTHLY_PLAN_OK full_calendar=1 leap_tail=1 resume=1 http404_terminal=1 http410_terminal=1 no_starvation=1 many_countries=40 explicit_missing=1\n";

// The opt-in PRICE planner is part of the existing monthly regression gate.
require_once __DIR__."/top500-price21-plan-smoke.php";

// The runtime release ships only these three pure collector dependencies.
// Keep each fixture in a clean process; the diagnostic pilot has its own gate.
foreach(['top500-price-raw-rank-smoke.php','top500-price-adaptive-smoke.php','top500-price-runtime-smoke.php'] as $fixture){
    passthru(escapeshellarg(PHP_BINARY).' '.escapeshellarg(__DIR__.'/'.$fixture),$runtimeFixtureExit);
    monthly_check($runtimeFixtureExit===0,'runtime fixture '.$fixture);
}
