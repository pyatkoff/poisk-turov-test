<?php
declare(strict_types=1);
require __DIR__.'/../v2/data/top500-price-annual-focus-v1.php';
function check(bool $b,string $label):void{if(!$b)throw new RuntimeException($label);}
$now=strtotime('2026-12-27T13:15:00Z');$sel=[];for($i=0;$i<100;$i++)$sel[]=['target_key'=>'old'.$i,'_adaptive_lane'=>$i<80?'monitor':'breadth','country_id'=>1,'date_from'=>'2027-01-01','date_to'=>'2027-01-21','resume_search_id'=>$i===99?3:null];
$routes=[1=>[]];for($i=1;$i<=90;$i++)$routes[1][$i]=['region_id'=>2,'missing_fresh'=>$i>=61,'last_observed'=>0,'comparable_price'=>$i*1000];$refs=[1=>array_fill_keys(range(1,30),true)];
$signal=['schema'=>1,'departure_id'=>1,'as_of'=>gmdate('c',$now-1),'expires_at'=>gmdate('c',$now+1000),'complete'=>true,'candidates'=>[['country_id'=>1,'date'=>'2027-04-05','region_id'=>2,'hotels'=>9,'median_index'=>.89,'share_below_95'=>.7,'evidence_expires_at'=>gmdate('c',$now+900)]]];
$x=annual_focus_plan($sel,$signal,$routes,$refs,[],$now,'2026-12-28','2027-12-27');
check(count($x['targets'])===100&&$x['admitted']===2,'bounded');
$focus=array_values(array_filter($x['targets'],static fn($t)=>($t['_adaptive_lane']??null)==='annual_focus'));check(count($focus)===2&&count(array_intersect($focus[0]['hotel_ids'],$focus[1]['hotel_ids']))===0,'disjoint');
check(count(array_filter($x['targets'],static fn($t)=>($t['_adaptive_lane']??null)==='monitor'))===80&&in_array('old99',array_column($x['targets'],'target_key'),true),'protected');
$stale=$signal;$stale['expires_at']=gmdate('c',$now-1);check(annual_focus_plan($sel,$stale,$routes,$refs,[],$now,'2026-12-28','2027-12-27')['targets']===$sel,'stale_neutral');
$attempt=['target_key'=>$focus[0]['target_key'],'id'=>1,'country_id'=>1,'date_from'=>'2027-04-05','hotel_ids_json'=>json_encode($focus[0]['hotel_ids']),'status'=>'success','started_epoch'=>$now-10,'finished_epoch'=>$now-1];
$y=annual_focus_plan($sel,$signal,$routes,$refs,[$attempt],$now,'2026-12-28','2027-12-27');check($y['admitted']===1,'partial_prior_scope');
foreach($y['targets'] as $t)if(($t['_adaptive_lane']??null)==='annual_focus')check(!array_intersect($t['hotel_ids'],$focus[0]['hotel_ids']),'no_partial_scope_replay');
$expired=$signal;$expired['candidates'][0]['evidence_expires_at']=gmdate('c',$now-1);
check(annual_focus_plan($sel,$expired,$routes,$refs,[],$now,'2026-12-28','2027-12-27')['targets']===$sel,'expired_candidate_neutral');
$signal['plan_sha256']='0112631aa1b0438a0294122ea8a44e319be843d781faf7bb574d7835ff791585';$signal['roster_sha256']='62e200142dec6418bcbe665d6255c44e90019d2d7bdf13ab441742bbed143b4a';$signal['evidence']='reference_date_relative_not_promotion';
check(annual_optional_focus($signal,$now)!==null,'exact_signal');
$bad=$signal;$bad['roster_sha256']=str_repeat('0',64);check(annual_optional_focus($bad,$now)===null,'wrong_roster_neutral');
$bad=$signal;$bad['expires_at']=gmdate('c',$now-1);check(annual_optional_focus($bad,$now)===null,'old_snapshot_neutral');
echo "focus expansion and optional freshness core OK\n";
