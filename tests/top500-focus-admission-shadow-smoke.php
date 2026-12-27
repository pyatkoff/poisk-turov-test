<?php
declare(strict_types=1);
require __DIR__.'/../v2/data/top500-price-annual-focus-shadow-v1.php';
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


// Real tiny focus logic: 2 hotels no gap, no heldout; actual stays unchanged,
// shadow leaves ordinary breadth in place unless rare reserve is active.
$now=strtotime('2026-12-27T15:15:00Z');$sel=[];for($i=0;$i<100;$i++)$sel[]=['target_key'=>'old'.$i,'_adaptive_lane'=>$i<80?'monitor':'breadth','country_id'=>1,'date_from'=>'2027-01-01','date_to'=>'2027-01-21','hotel_ids'=>[$i+1000],'resume_search_id'=>$i===99?3:null];
$routes=[9=>[1=>['region_id'=>47],2=>['region_id'=>47],3=>['region_id'=>47,'missing_fresh'=>false],4=>['region_id'=>47,'missing_fresh'=>false]]];$refs=[9=>[1=>true,2=>true]];
$signal=['schema'=>1,'departure_id'=>1,'as_of'=>gmdate('c',$now-1),'expires_at'=>gmdate('c',$now+1000),'complete'=>true,'candidates'=>[['country_id'=>9,'date'=>'2027-01-10','region_id'=>47,'hotels'=>6,'median_index'=>.89,'share_below_95'=>.7,'evidence_expires_at'=>gmdate('c',$now+900)]]];
$x=annual_focus_plan($sel,$signal,$routes,$refs,[],$now,'2026-12-28','2027-12-27');$a=$x['allocation'];check($x['admitted']===1&&count($a['actual'])===1&&$a['actual'][0]['small_no_gap']===true,'tiny_actual_preserved');
check(count($a['alternative'])===0&&count($a['displaced_ordinary'])===1&&$a['displaced_ordinary'][0]['key']==='old98'&&$a['alternative_displaced_ordinary']===[],'tiny_shadow_restores_ordinary');
$routes[9][3]['missing_fresh']=true;$x=annual_focus_plan($sel,$signal,$routes,$refs,[],$now,'2026-12-28','2027-12-27');check(count($x['allocation']['alternative'])===1&&$x['allocation']['actual'][0]['missing_fresh']===1,'small_needed_retained');
$routes[9][3]['missing_fresh']=false;$now=strtotime('2026-12-27T16:15:00Z');$signal['as_of']=gmdate('c',$now-1);$signal['expires_at']=gmdate('c',$now+1000);$signal['candidates'][0]['evidence_expires_at']=gmdate('c',$now+900);
$x=annual_focus_plan($sel,$signal,$routes,$refs,[],$now,'2026-12-28','2027-12-27');check($x['allocation']['rare_exploration']&&count($x['allocation']['alternative'])===1,'rare_reserve');
echo "PRICE_FOCUS_ADMISSION_SHADOW_OK\n";
require_once __DIR__.'/../v2/data/top500-daily-collector-v1.php';
$target=['criterion'=>'hotel_batch','hotel_ids'=>[31],'country_id'=>1,'date_from'=>'2027-01-01','date_to'=>'2027-01-07'];
$good=['date'=>'2027-01-03','nights'=>7,'adults'=>2,'childs'=>0,'currency'=>'RUB','price'=>10000,'meal'=>2,'id'=>'tour-valid','roomType'=>'Standard'];
$badTours=[array_replace($good,['date'=>'2027-02-01']),array_replace($good,['nights'=>2]),array_replace($good,['adults'=>1]),array_replace($good,['currency'=>'USD']),array_replace($good,['meal'=>999]),array_replace($good,['id'=>'']),array_replace($good,['roomType'=>'']),null];
$rows=[['id'=>31,'country'=>1,'tours'=>array_merge([$good],$badTours)],['id'=>32,'country'=>1,'tours'=>[$good]],['id'=>31,'country'=>1,'tours'=>[]],null];
$diag=[];$r=top500_single_rows($target,$rows,$diag);$normal=top500_single_rows($target,$rows);
check($r===$normal&&count($r)===1&&$r[0]['tours']===[$good],'raw_diagnostic_preserves_selection');
foreach(['date_outside','duration','party','currency_price','meal','tour_identity','room','invalid_tour_row','hotel_scope_mismatch','invalid_hotel_row','hotel_without_tours','accepted_tours','accepted_hotel_rows'] as $k)check(($diag[$k]??0)===1,'raw_diag_'.$k);
check(top500_gap_returned_ids($rows,[31=>true])===[31],'exact_raw_gap_identity');
echo "PRICE_NO_FRESH_RAW_FILTER_DIAGNOSTIC_OK\n";
$now=strtotime('2026-12-27T15:15:00Z');
$w=top500_gap_wide_window('2026-12-28','2027-11-30',[],[],$now);
check($w['from']==='2026-12-28'&&$w['to']==='2027-01-17'&&$w['unseen_days']===21,'wide_first_21');
$history=[['status'=>'empty','finished_epoch'=>$now-3600,'search_id'=>1,'date_from'=>'2026-12-28','date_to'=>'2027-01-03']];
$w=top500_gap_wide_window('2026-12-28','2027-11-30',$history,[],$now);
check($w['from']==='2027-01-18'&&$w['to']==='2027-02-07'&&$w['unseen_days']===21,'wide_unseen_near_preferred');
$history[]=['status'=>'success','finished_epoch'=>$now-7200,'search_id'=>2,'date_from'=>'2027-01-18','date_to'=>'2027-02-07'];
$w=top500_gap_wide_window('2026-12-28','2027-11-30',$history,[],$now);
check($w['from']==='2026-12-28'&&$w['unseen_days']===14,'wide_remaining_near');
$w=top500_gap_wide_window('2026-12-28','2027-11-30',$history,['2027-03-05'=>'2026-12-20'], $now);
check($w['from']==='2027-03-01'&&$w['to']==='2027-03-21'&&$w['hint_dates']===1,'wide_productive_history');
$w=top500_gap_wide_window('2026-12-28','2027-01-04',[],[],$now);check($w['to']==='2027-01-04'&&$w['unseen_days']===8,'wide_end_bound');
echo "PRICE_INDIVIDUAL_WIDE_WINDOW_OK\n";
$w=top500_gap_wide_window('2026-12-28','2027-11-30',[],[],$now,['2027-01-03'=>'2027-01-05']);
check($w['from']==='2027-01-18','wide_respects_selected_single');
