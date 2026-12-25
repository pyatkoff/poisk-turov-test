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
p21check(count(v2_top500_execution_targets($first))===4,'packer cannot recombine unknown and known cohorts');
p21check($first[0]['date_to']==='2027-01-15','exact +1..21 across month');
$next=array_values(array_filter($plan['targets'],fn($t)=>$t['date_from']==='2027-01-16'));
p21check($next!==[]&&$next[0]['date_to']==='2027-02-05','exact rolling +22..42');
foreach($plan['targets'] as $t){
    p21check(count($t['hotel_ids'])<=30,'supplier cap');
    p21check((new DateTimeImmutable($t['date_from']))->diff(new DateTimeImmutable($t['date_to']))->days<=20,'21 calendar days max');
    p21check(($t['country_id']===4&&$t['departure_id']===1)||($t['country_id']===8&&$t['departure_id']===3),'one country and valid departure');
}
$target=$legacy['targets'][0];
$done=p21attempt($target,1,'empty',$now);
$done['date_from']='2026-12-26';$done['date_to']='2026-12-28';
$q=v2_top500_price21_plan($legacy,[$done],$history,$now);
$remaining=p21cells($q['targets']);$all=p21cells($legacy['targets']);$finished=p21cells([$done]);
p21check($q['fresh_cells']===count($finished),'empty means completed coverage, not price');
p21check($remaining===array_diff_key($all,$finished),'old weekly completed cells excluded, only uncovered remainder planned');
$pending=p21attempt($target,2,'timeout',$now,90210);
$shift=v2_top500_monthly_plan($ids,$hotels,$routes,'2026-12-26',3);
$changedHistory=$history;$changedHistory[1][61]['2027-01-02']=999999;
$q=v2_top500_price21_plan($shift,[$pending],$changedHistory,$now);
$ret=$q['targets'][0];
p21check($ret['resume_search_id']===90210&&$ret['resume_attempt_id']===2&&$ret['target_key']===$target['target_key']&&$ret['hotel_ids']===$target['hotel_ids']&&$ret['date_from']===$target['date_from']&&$ret['date_to']===$target['date_to'],'rollover and regroup preserve exact active ID and scope');
$due=p21cells(array_slice($q['targets'],1));$overlap=array_intersect_key(p21cells([$ret]),p21cells($shift['targets']));
p21check($due===array_diff_key(p21cells($shift['targets']),$overlap),'retained scope protected, uncovered future days retained');
$gone=$pending;$gone['status']='failure';$gone['error_text']='Tourvisor HTTP 410 after 1 attempt(s)';
$q=v2_top500_price21_plan($legacy,[$gone],$history,$now);
p21check($q['retained']===0&&p21cells($q['targets'])===p21cells($legacy['targets']),'410 after cooldown creates new due scope, not false completion');
$gone['finished_epoch']=$now-30;
$q=v2_top500_price21_plan($legacy,[$gone],$history,$now);
p21check($q['retained']===0&&$q['deferred']===1&&$q['protected_cells']===count(p21cells([$gone])),'recent failure cooldown respected');
$q=v2_top500_price21_plan($legacy,[$done],$history,$now+90000);
p21check(p21cells($q['targets'])===p21cells($legacy['targets']),'stale coverage becomes due');
$wrong=$done;$wrong['country_id']=8;
$q=v2_top500_price21_plan($legacy,[$wrong],$history,$now);
p21check($q['fresh_cells']===0,'foreign country never suppresses hotel days');
$partial=$done;$partial['status']='timeout';$partial['search_id']=0;
$q=v2_top500_price21_plan($legacy,[$partial],$history,$now);
p21check($q['fresh_cells']===0,'partial never turns complete');
$pNew=v2_top500_price21_plan($shift,[],$history,$now);
p21check(p21cells($pNew['targets'])===p21cells($shift['targets']),'days shift without holes');
echo 'PRICE21_OK hotel_days='.count($all).' legacy_groups='.count($legacy['targets']).' candidate_groups='.count($plan['targets'])."\n";
