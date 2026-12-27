<?php
declare(strict_types=1);
require_once __DIR__.'/../v2/data/top500-daily-collector-v1.php';
function hintCheck(bool $ok,string $label):void{if(!$ok)throw new RuntimeException($label);}
$now=strtotime('2026-12-27T16:40:00Z');$from='2026-12-28';$to='2027-11-30';
$empty=static fn($lo,$hi,$age,$id=1)=>['status'=>'empty','finished_epoch'=>$now-$age,'started_epoch'=>$now-$age-10,'observations_written'=>0,'search_id'=>$id,'date_from'=>$lo,'date_to'=>$hi];
foreach([
 ['2027-02-08','2027-02-14','2027-02-01','2027-01-18'],
 ['2027-02-01','2027-02-07','2026-12-29','2026-12-28'],
 ['2027-02-08','2027-02-14','2027-02-01','2027-01-18'],
 ['2027-01-01','2027-01-07','2027-01-31','2027-01-18'],
] as [$lo,$hi,$hint,$expected]){
 $h=[$empty($lo,$hi,12*3600)];$w=top500_gap_priority_window($from,$to,$h,[$hint=>'2026-12-23'],$now);
 hintCheck($w!==null&&$w['from']===$expected&&$w['hint_dates']===1,'known_productive_date_different_scope');
 hintCheck($w['from']>$hi||$w['to']<$lo,'old_scope_not_replayed');
}
$h=[$empty('2027-02-08','2027-02-14',12*3600)];$hint=['2027-02-01'=>'2026-12-23'];
hintCheck(top500_gap_priority_window($from,$to,$h,[],$now)===null,'no_hint_no_exception');
hintCheck(top500_gap_priority_window($from,$to,$h,['2027-04-15'=>'2026-12-23'],$now)===null,'far_hint_no_exception');
hintCheck(top500_gap_priority_window($from,$to,$h,$hint,$now,['2027-01-30'=>'2027-02-04'])===null,'already_planned_scope');
$h2=[$empty('2027-01-30','2027-02-06',12*3600)];hintCheck(top500_gap_priority_window($from,$to,$h2,$hint,$now)===null,'checked_hint_no_exception');
$h2=[$empty('2027-01-18','2027-01-24',30*3600,2),...$h];hintCheck(top500_gap_priority_window($from,$to,$h2,$hint,$now)===null,'overlapping_36h_scope_no_exception');
$h2=[$empty('2027-01-01','2027-01-07',14*3600,2),...$h];hintCheck(top500_gap_priority_window($from,$to,$h2,$hint,$now)===null,'two_recent_distinct_keys_no_more');
foreach(['success','started','partial','failure','timeout'] as $status){$bad=$h;$bad[0]['status']=$status;hintCheck(top500_gap_priority_window($from,$to,$bad,$hint,$now)===null,'protected_'.$status);}
$bad=$h;$bad[0]['observations_written']=1;hintCheck(top500_gap_priority_window($from,$to,$bad,$hint,$now)===null,'actual_observation_no_exception');
$bad=[$empty('2027-02-08','2027-02-14',1800)];hintCheck(top500_gap_priority_window($from,$to,$bad,$hint,$now)===null,'fresh_empty_no_immediate_repeat');
$bad=[$empty('2027-02-08','2027-02-14',26*3600)];hintCheck(top500_gap_priority_window($from,$to,$bad,$hint,$now)===null,'normal_daily_lane_unchanged');
$bad=$h;$bad[0]['date_to']='2027-02-30';hintCheck(top500_gap_priority_window($from,$to,$bad,$hint,$now)===null,'invalid_history_neutral');
echo "PRICE_GAP_HINT_PRIORITY_OK exact unrelated dates, cooldowns and budget protected\n";
// Exercise actual planner plus exact physical target queue with a completed
// previous empty on different dates, not a mock of the allocation decision.
$ids=[31,32,33,34];$miss=array_fill_keys($ids,true);$plan=['date_from'=>$from,'date_to'=>$to,'targets'=>[]];
foreach([['2027-01-01','2027-01-07'],['2027-01-18','2027-01-24'],['2027-02-01','2027-02-07']] as [$lo,$hi])$plan['targets'][]=['target_key'=>'monthly:fixture:'.$lo,'criterion'=>'hotel_batch','departure_id'=>1,'country_id'=>9,'region_id'=>1,'hotel_ids'=>$ids,'date_from'=>$lo,'date_to'=>$hi,'month'=>substr($lo,0,7)];
$specs=[31=>['2027-02-08','2027-02-14','2027-02-01'],32=>['2027-02-01','2027-02-07','2026-12-29'],33=>['2027-02-08','2027-02-14','2027-02-01'],34=>['2027-01-01','2027-01-07','2027-01-31']];$attempts=[];$hints=[];
foreach($specs as $id=>[$lo,$hi,$d]){$attempts[]=array_replace($empty($lo,$hi,12*3600,$id),['id'=>$id,'target_key'=>"single:$id:1:9:$lo:$hi",'departure_id'=>1,'country_id'=>9,'criterion'=>'hotel_batch','nights_from'=>5,'nights_to'=>14,'hotel_ids_json'=>json_encode([$id])]);$hints[$id]=[$d=>'2026-12-23'];}
$out=top500_single_targets($plan,$ids,$miss,$hints,$attempts,[],$now,100,false,true);
hintCheck(count($out)===4,'all_four_exact_planner_admissions');
foreach($out as $t){$id=$t['hotel_ids'][0];[$lo,$hi,$d]=$specs[$id];hintCheck($t['resume_search_id']===null&&$t['date_from']<=$d&&$d<=$t['date_to']&&($t['date_from']>$hi||$t['date_to']<$lo),'physical_scope_exact_no_replay');hintCheck((new DateTimeImmutable($t['date_from']))->diff(new DateTimeImmutable($t['date_to']))->days===20,'physical_21d');}
$out=top500_single_targets($plan,$ids,$miss,$hints,$attempts,[],$now,100,false,false);hintCheck($out===[],'nonadaptive_guard_preserved');
$out=top500_single_targets($plan,$ids,$miss,$hints,$attempts,[],$now,100,true,true);hintCheck($out===[],'resume_only_preserved');
$busy=[];for($i=0;$i<100;$i++)$busy[]=array_replace($plan['targets'][0],['target_key'=>'fixed-'.$i,'_adaptive_lane'=>'monitor','resume_search_id'=>null]);
$out=top500_single_targets($plan,$ids,$miss,$hints,$attempts,$busy,$now,100,false,true);hintCheck($out===[],'no_budget_extra');
echo "PRICE_GAP_HINT_PLANNER_OK four actual patterns and no extra starts\n";
