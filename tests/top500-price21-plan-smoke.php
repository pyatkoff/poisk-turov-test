<?php
declare(strict_types=1);
require_once __DIR__.'/../v2/data/top500-price21-plan-v1.php';
function p21check(bool $ok,string $label):void {if(!$ok)throw new RuntimeException($label);}
function p21scope(array $ids,int $country=4,int $city=1):array {
    return array_map(fn($id)=>['id'=>$id,'country_id'=>$country,'is_active'=>1],$ids);
}
function p21cells(array $targets):array {
    $out=[];
    foreach($targets as $t) foreach($t['hotel_ids'] as $id)
        for($d=new DateTimeImmutable($t['date_from']);$d->format('Y-m-d')<=$t['date_to'];$d=$d->modify('+1 day')){
            $k=$t['departure_id'].':'.$t['country_id'].':'.$id.':'.$d->format('Y-m-d');
            $out[$k]=($out[$k]??0)+1;
        }
    ksort($out); return $out;
}
function p21attempt(array $target,int $id,string $status,int $now,int $search=0):array {
    return array_replace($target,['id'=>$id,'status'=>$status,'hotel_ids_json'=>json_encode($target['hotel_ids']),
        'nights_from'=>5,'nights_to'=>14,'started_epoch'=>$now-1000,'finished_epoch'=>$now-950,'search_id'=>$search]);
}
$now=200000;
$ids=range(1,65);$hotels=array_merge(p21scope(range(1,62)),p21scope(range(63,65),8));
$routes=[['departure_id'=>1,'country_id'=>4],['departure_id'=>3,'country_id'=>8]];
$today='2026-12-25';$legacy=v2_top500_monthly_plan($ids,$hotels,$routes,$today,3);
$history=[];
foreach (range(1,61) as $id) $history[1][$id]['2027-01-02']=100000-$id*100;
$plan=v2_top500_price21_plan($legacy,[],$history,$now);
p21check(p21cells($plan['targets'])===p21cells($legacy['targets']),'full horizon parity, no missing/duplicate hotel days');
$first=array_values(array_filter($plan['targets'],fn($t)=>$t['country_id']===4&&$t['date_from']==='2026-12-26'));
p21check(count($first)===4 && array_map(fn($t)=>count($t['hotel_ids']),$first)===[30,30,1,1],'known cohorts plus separate unknown');
p21check($first[0]['hotel_ids']===range(61,32)&&$first[1]['hotel_ids']===range(31,2)&&$first[2]['hotel_ids']===[1]&&$first[3]['hotel_ids']===[62],'cheapest 30 first, deterministic tie break and missing isolated');
p21check(count(v2_top500_price21_execution_targets($first))===4,'packer cannot recombine unknown and known cohorts');
p21check($first[0]['date_to']==='2027-01-15','exact +1..21 across month');
$next=array_values(array_filter($plan['targets'],fn($t)=>$t['date_from']==='2027-01-16'));
p21check($next!==[]&&$next[0]['date_to']==='2027-02-05','exact rolling +22..42');
foreach($plan['targets'] as $t){
    p21check(count($t['hotel_ids'])<=30,'supplier cap');
    p21check((new DateTimeImmutable($t['date_from']))->diff(new DateTimeImmutable($t['date_to']))->days<=20,'21 calendar days max');
    p21check(($t['country_id']===4&&$t['departure_id']===1)||($t['country_id']===8&&$t['departure_id']===3),'one country and valid departure');
}
// A once-searched but stale cheap near group used to be pushed behind fresh
// November groups because age was the first global sort key.
$staleNear=p21attempt($first[0],95,'success',$now);
$staleNear['started_epoch']=$now-93000;$staleNear['finished_epoch']=$now-92900;
$ordered=v2_top500_price21_plan($legacy,[$staleNear],$history,$now);
$windows=array_column($ordered['targets'],'_price21_window');$sortedWindows=$windows;sort($sortedWindows,SORT_NUMERIC);
p21check($windows===$sortedWindows&&$windows[0]===0,'near windows before all later due groups regardless of history age');
$nearSame=array_values(array_filter($ordered['targets'],fn($t)=>$t['country_id']===4&&$t['date_from']==='2026-12-26'&&$t['date_to']==='2027-01-15'));
p21check($nearSame[0]['hotel_ids']===range(61,32)&&$nearSame[1]['hotel_ids']===range(31,2),'age cannot invert cheapest price cohort');
p21check($ordered['targets'][0]['country_id']!==$ordered['targets'][1]['country_id'],'route round-robin before second price cohort');
p21check(p21cells($ordered['targets'])===p21cells($legacy['targets']),'chronological ordering keeps complete calendar without duplicates');
echo "PRICE21_NEAREST_FIRST_OK price_rank=1 country_round_robin=1\n";
// Price sorting alone is insufficient if 30 include extreme outliers.
$rangeHotels=[1,2,3,4,5];
$rangeLegacy=v2_top500_monthly_plan($rangeHotels,p21scope($rangeHotels),[['departure_id'=>1,'country_id'=>4]],$today,3);
$rangeHistory=[1=>[1=>['2027-01-02'=>100000],2=>['2027-01-02'=>120000],3=>['2027-01-02'=>160000],4=>['2027-01-02'=>800000]]];
$rangePlan=v2_top500_price21_plan($rangeLegacy,[],$rangeHistory,$now);
$rangeFirst=array_values(array_filter($rangePlan['targets'],fn($t)=>$t['date_from']==='2026-12-26'));
p21check(array_column($rangeFirst,'hotel_ids')===[[1,2],[3],[4],[5]],'price spread splits extreme known bands, unknown separate');
p21check(p21cells($rangePlan['targets'])===p21cells($rangeLegacy['targets']),'price spread does not drop cells');
echo "PRICE21_PRICE_SPREAD_OK cap=30 ratio=1.5\n";
$target=$legacy['targets'][0];
$done=p21attempt($target,1,'empty',$now);
$done['date_from']='2026-12-26';$done['date_to']='2026-12-28';
$q=v2_top500_price21_plan($legacy,[$done],$history,$now);
$remaining=p21cells($q['targets']);$all=p21cells($legacy['targets']);$finished=p21cells([$done]);
p21check($q['fresh_cells']===count($finished),'empty means completed coverage, not price');
p21check($remaining===array_diff_key($all,$finished),'old weekly completed cells excluded, only uncovered remainder planned');
// The cheapest historical quote on an already searched date may not rank
// a remaining date span with no comparable history.
$onlyDateHistory=[1=>[$done['hotel_ids'][0]=>['2026-12-27'=>10000]]];
$span=v2_top500_price21_plan($legacy,[$done],$onlyDateHistory,$now);
$remainingForId=array_values(array_filter($span['targets'],fn($t)=>in_array($done['hotel_ids'][0],$t['hotel_ids'],true)&&$t['date_from']==='2026-12-29'));
p21check($remainingForId!==[]&&!$remainingForId[0]['_price21_known'],'outside remaining request span never used as comparable price');
echo "PRICE21_EXACT_SPAN_RANK_OK\n";
$pending=p21attempt($target,2,'timeout',$now,90210);
$shift=v2_top500_monthly_plan($ids,$hotels,$routes,'2026-12-26',3);
$changedHistory=$history;$changedHistory[1][61]['2027-01-02']=999999;
$q=v2_top500_price21_plan($shift,[$pending],$changedHistory,$now);
$ret=$q['targets'][0];
p21check($ret['resume_search_id']===90210&&$ret['resume_attempt_id']===2&&$ret['target_key']===$target['target_key']&&$ret['hotel_ids']===$target['hotel_ids']&&$ret['date_from']===$target['date_from']&&$ret['date_to']===$target['date_to'],'rollover and regroup preserve exact active ID and scope');
$due=p21cells(array_slice($q['targets'],1));$overlap=array_intersect_key(p21cells([$ret]),p21cells($shift['targets']));
p21check($due===array_diff_key(p21cells($shift['targets']),$overlap),'retained scope protected, uncovered future days retained');
$expired=$pending;$expired['started_epoch']=$now-1400;$expired['finished_epoch']=$now-1200;
$expired['error_text']='unverified partial';
$ex=v2_top500_price21_plan($legacy,[$expired],$history,$now);
p21check($ex['retained']===0&&$ex['protected_cells']===0&&p21cells($ex['targets'])===p21cells($legacy['targets']),'expired physical scope becomes due without stale ID');
$ambiguous=$expired;$ambiguous['finished_epoch']=$now-1;
$ex=v2_top500_price21_plan($legacy,[$ambiguous],$history,$now);
p21check($ex['retained']===0&&$ex['protected_cells']===count(p21cells([$ambiguous])),'unknown last contact protects only exact scope for provider lifetime');
$continued=$ambiguous;$continued['error_text']='partial results saved; resume existing search';
$ex=v2_top500_price21_plan($legacy,[$continued],$history,$now);
p21check($ex['retained']===1&&$ex['targets'][0]['resume_search_id']===90210,'confirmed continuation survives creation age');
$gone=$pending;$gone['status']='failure';$gone['error_text']='Tourvisor HTTP 410 after 1 attempt(s)';
$q=v2_top500_price21_plan($legacy,[$gone],$history,$now);
p21check($q['retained']===0&&p21cells($q['targets'])===p21cells($legacy['targets']),'410 after cooldown creates new due scope, not false completion');
$gone['finished_epoch']=$now-30;
$q=v2_top500_price21_plan($legacy,[$gone],$history,$now);
p21check($q['retained']===0&&$q['deferred']===1&&$q['protected_cells']===count(p21cells([$gone])),'recent failure cooldown respected');
$q=v2_top500_price21_plan($legacy,[$done],$history,$now+90000);
p21check(p21cells($q['targets'])===p21cells($legacy['targets']),'stale coverage becomes due');
$laterFailure=$done;$laterFailure['id']=3;$laterFailure['status']='failure';
$laterFailure['started_epoch']=$now-950;$laterFailure['finished_epoch']=$now-901;
$laterFailure['error_text']='Tourvisor HTTP 410 after 1 attempt(s)';
$kept=v2_top500_price21_plan($legacy,[$done,$laterFailure],$history,$now);
p21check($kept['fresh_cells']===count($finished)&&p21cells($kept['targets'])===array_diff_key($all,$finished),'latest failed refresh does not erase prior fresh exact receipt');
$wrong=$done;$wrong['country_id']=8;
$q=v2_top500_price21_plan($legacy,[$wrong],$history,$now);
p21check($q['fresh_cells']===0,'foreign country never suppresses hotel days');
$partial=$done;$partial['status']='timeout';$partial['search_id']=0;
$q=v2_top500_price21_plan($legacy,[$partial],$history,$now);
p21check($q['fresh_cells']===0,'partial never turns complete');
$pNew=v2_top500_price21_plan($shift,[],$history,$now);
p21check(p21cells($pNew['targets'])===p21cells($shift['targets']),'days shift without holes');
echo 'PRICE21_OK hotel_days='.count($all).' legacy_groups='.count($legacy['targets']).' candidate_groups='.count($plan['targets'])."\n";
// Going back to the original weekly calendar must not reissue completed pilot
// dates or replace active pilot search IDs, including across a date roll.
$pilotBatch=$plan['targets'][0];
$pilotDone=p21attempt($pilotBatch,80,'success',$now);
$pilotPending=p21attempt($plan['targets'][1],81,'timeout',$now,8800);
$r=v2_top500_price21_plan($shift,[$pilotDone,$pilotPending],[],$now,24,true);
p21check($r['window_days']===7&&$r['retained']===1,'rollback resumes pilot before new weekly requests');
p21check($r['targets'][0]['target_key']===$pilotPending['target_key']&&$r['targets'][0]['resume_search_id']===8800,'rollback preserves pilot exact ID');
$expected=p21cells($shift['targets']);
$completed=p21cells([$pilotDone]);$freshLegacy=0;
foreach($shift['targets'] as $original)if(!array_diff_key(p21cells([$original]),$completed))++$freshLegacy;
p21check($r['legacy_fresh']===$freshLegacy&&$r['legacy_fresh']+$r['legacy_pending']===count($shift['targets']),'weekly dashboard derives coverage from physical cells');
p21check(array_sum(array_column($r['legacy_months'],'fresh'))===$freshLegacy,'per-month receipt counts match exact coverage');
$excluded=array_intersect_key(p21cells([$pilotDone,$pilotPending]),$expected);
p21check(p21cells(array_slice($r['targets'],1))===array_diff_key($expected,$excluded),'rollback plans only uncovered days including shifted horizon tail');
foreach(array_slice($r['targets'],1) as $t) {
    p21check((new DateTimeImmutable($t['date_from']))->diff(new DateTimeImmutable($t['date_to']))->days<=6,'rollback new requests use true weekly bound');
    p21check(substr($t['date_from'],0,7)===substr($t['date_to'],0,7),'rollback weekly requests do not cross month');
}
$r=v2_top500_price21_plan($legacy,[],[],$now,24,true);
p21check(p21cells($r['targets'])===p21cells($legacy['targets']),'empty rollback equals original calendar');
$oldKeys=array_column($legacy['targets'],'target_key');$returned=array_column($r['targets'],'target_key');sort($oldKeys);sort($returned);
p21check($oldKeys===$returned,'unchanged weekly scopes preserve old keys');
echo "PRICE21_ROLLBACK_OK active_scope_and_fresh_cells=1 original_keys=1\n";
// Preserve the actual legacy fallback for the two confirmed omitted Radissons.
$collector=file_get_contents(__DIR__.'/../v2/data/top500-daily-collector-v1.php');
$begin=strpos($collector,'function top500_single_targets(');
$end=strpos($collector,'function top500_with_singles(',$begin);
p21check($begin!==false&&$end!==false,'exact single fallback implementation located');
if(!function_exists('top500_single_targets')) eval(substr($collector,$begin,$end-$begin));
$radIds=[80955,126417];
$rad=v2_top500_monthly_plan($radIds,p21scope($radIds,16),[['departure_id'=>1,'country_id'=>16]],'2026-12-25',3);
$singles=top500_single_targets($rad,$radIds,array_fill_keys($radIds,true),[],[],[],200000,100);
p21check(count($singles)===2&&array_unique(array_column($singles,'date_from'))===['2027-01-22']
    &&array_unique(array_column($singles,'date_to'))===['2027-01-28'],'both actual omitted Radisson candidates preserve exact original week');
echo "PRICE21_NARROW_FALLBACK_OK 2/2\n";
$dry=file_get_contents(__DIR__.'/../v2/data/top500-price21-dry-run-v1.php');
p21check(str_contains($dry,'WITH CONSISTENT SNAPSHOT, READ ONLY')&&str_contains($dry,'max_statement_time')
    && !preg_match('/top500_daily_(?:get|attempt_start|attempt_finish)\s*\(/',$dry),'read-only diagnostic has no supplier/attempt entry point');
p21check(str_contains($dry,'tour_price_daily_exact FORCE INDEX (idx_price_daily_exact_hotel_departure)')&&str_contains($dry,'nights=7')&&str_contains($dry,'departure_date BETWEEN ? AND ?'),'near ranking uses comparable exact-date history and standard duration');
echo "PRICE21_DRY_RUN_BOUNDARY_OK\n";
$patternBegin=strpos($dry,'function top500_price21_pattern_summary(');$patternEnd=strpos($dry,'function top500_price21_summary(',$patternBegin);
p21check($patternBegin!==false&&$patternEnd!==false,'pattern helper exists');
eval(substr($dry,$patternBegin,$patternEnd-$patternBegin));
$sample=[1=>[
    1=>['2026-12-26'=>100,'2026-12-27'=>200,'2026-12-28'=>300,'2026-12-29'=>5],
    2=>['2026-12-26'=>1000,'2026-12-27'=>2000,'2026-12-28'=>3000],
    3=>['2026-12-26'=>50,'2026-12-27'=>100,'2026-12-28'=>150],
]];
$patterns=top500_price21_pattern_summary($sample,$legacy);
$p=array_values(array_filter($patterns,fn($row)=>$row['country_id']===4))[0];
p21check($p['baseline_hotels']===3&&$p['lowest_periods'][0]['period']==='2026-12-26','relative cheapest by comparable hotels');
p21check(!in_array('2026-12-29',array_column($p['lowest_periods'],'period'),true),'one very low isolated observation is not cheap direction evidence');
echo "PRICE21_DATE_PATTERN_OK normalized_hotel_baseline=1 sparse_exclusion=1\n";
