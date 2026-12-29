<?php
declare(strict_types=1);
$source=file_get_contents(($argv[1]??dirname(__DIR__).'/v2/data/top500-daily-collector-v1.php'));
$start=strpos($source,'/** Pure optional ranking witness.');$end=strpos($source,'/** Optional advisory: latest eligible observation',$start);if($start===false||$end===false)throw new RuntimeException('functions_missing');eval(substr($source,$start,$end-$start));
function need(bool $b,string $label):void{if(!$b)throw new RuntimeException($label);}
function t(string $key,array $ids,string $f,string $end,?string $lane=null):array{$x=['target_key'=>$key,'hotel_ids'=>$ids,'criterion'=>'hotel_batch','departure_id'=>1,'country_id'=>4,'date_from'=>$f,'date_to'=>$end,'resume_search_id'=>null];if($lane!==null)$x['_adaptive_lane']=$lane;return $x;}
$now=1798400101;
$r=[];foreach([[35174,'2027-02-05',6000],[7455,'2027-04-17',10200],[1702,'2027-05-24',17000],[1521,'2027-10-21',20600],[1684,'2027-05-22',20700],[1690,'2027-05-22',20700],[2219,'2027-06-24',20750]] as [$h,$d,$e])$r[]=['hotel'=>$h,'date'=>$d,'expires'=>$now+$e,'snapshot'=>$now];
$ann=t('annual',[10],'2027-01-01','2027-01-21','reference');$fixed=t('focus',[11],'2027-04-01','2027-04-01','focus');$gap=t('monthly:price21:gap',[20],'2027-04-01','2027-04-21','breadth');
$b1=t('monthly:price21:breadth1',[12],'2027-07-01','2027-07-21','breadth');$b2=t('monthly:price21:breadth2',[13],'2027-07-01','2027-07-21','breadth');$base=[$ann,$fixed,$gap,$b1,$b2];
$d1=t('monthly:price21:due1',[35174],'2027-02-01','2027-02-21');$d2=t('monthly:price21:due2',[7455],'2027-04-10','2027-04-27');
$x=top500_preexpiry_final_rank($base,[$d1,$d2],$r,[],[20=>true],100,$now);need(count($x['changes'])===2,'two_urgent');need(array_column($x['targets'],'target_key')===['annual','focus','monthly:price21:due1','monthly:price21:due2','monthly:price21:gap'],'keep_fixed_and_gaps');
$x=top500_preexpiry_final_rank($base,[$d1,$d2],$r,[$b1['target_key']],[20=>true],100,$now);need(count($x['changes'])===1,'preserve_protected');
$x=top500_preexpiry_final_rank($base,[$d1],$r,[$b1['target_key'],$b2['target_key']],[20=>true],100,$now);need(!$x['changes'],'no_safe_tail');
$d1['hotel_ids'][]=20;$d1['date_from']='2027-02-01';$d1['date_to']='2027-04-21';$x=top500_preexpiry_final_rank($base,[$d1],$r,[],[20=>true],100,$now);need(!$x['changes'],'overlap');
foreach($r as &$z)$z['snapshot']=$now-901;unset($z);$x=top500_preexpiry_final_rank($base,[$d2],$r,[],[20=>true],100,$now);need(!$x['changes'],'stale');
$r=[['hotel'=>35174,'date'=>'2027-02-05','expires'=>$now+6000,'snapshot'=>$now],['hotel'=>7455,'date'=>'2027-04-17','expires'=>$now+10200,'snapshot'=>$now],['hotel'=>1702,'date'=>'2027-05-24','expires'=>$now+17000,'snapshot'=>$now]];
// Exact scope from 19:42 production dry plan. The most urgent hotel had no admitted due window.
$actual1=t('monthly:price21:2027-04-12:2027-05-02:1:16:7cbf925c6e6d2120',[4040,4053,4081,4088,4919,4920,4957,4966,7443,7449,7455,7458,9230,13941,14130,14132,16750,22617,23718,28509,32339,32341,32356,32412,36449,36451,36453,37225,41495,41498],'2027-04-12','2027-05-02');$actual1['country_id']=16;
$actual2=t('monthly:price21:2027-05-24:2027-06-13:1:4:7781a132e95ec1c2',[1702,1703,1712,1716,2139,2144,2161,2175,2219,2222,2244,3405,3415,3418,3434,3452,3469,5545,9260,9287,9303,9321,9322,9354,9419,9432,9434,15869,15871,15872],'2027-05-24','2027-06-13');
$x=top500_preexpiry_final_rank($base,[$actual1,$actual2],$r,[],[20=>true],100,$now);need(array_column($x['changes'],'hotel')===[7455,1702],'exact_real_due_only');
echo "PRICE_PREEXPIRY_FINAL_RANK_OK\n";

require_once __DIR__.'/../v2/data/top500-monthly-plan-v1.php';
function group(string $key,array $ids,string $f,string $end,int $country=2,?string $lane=null):array{
 $g=['target_key'=>$key,'hotel_ids'=>$ids,'criterion'=>'hotel_batch','departure_id'=>1,'country_id'=>$country,'country_name'=>'fixture','region_id'=>null,'date_from'=>$f,'date_to'=>$end,'month'=>substr($f,0,7),'priority'=>true,'resume_search_id'=>null,'resume_attempt_id'=>null];if($lane!==null)$g['_adaptive_lane']=$lane;return $g;
}
$now=1798506901;
$risk=[['hotel'=>8096,'date'=>'2027-09-20','expires'=>1798507382,'snapshot'=>$now],['hotel'=>64079,'date'=>'2027-01-31','expires'=>1798521673,'snapshot'=>$now]];
$plan=['date_from'=>'2026-12-30','date_to'=>'2027-11-30','targets'=>[group('monthly:cal8096',[8096,8095],'2027-09-15','2027-09-21'),group('monthly:cal64079',[64079],'2027-01-29','2027-01-31',12)]];
$active=[8096,64079];
$fallback=top500_preexpiry_single_candidates($plan,$active,$risk,[],$now);
need(count($fallback)===1,'one urgent risk');
$single=$fallback[0];$key=$single['target_key'];
need($single['hotel_ids']===[8096]&&$single['country_id']===2&&$single['_adaptive_lane']==='preexpiry_single'&&$single['resume_search_id']===null,'one hotel correct country and admission');
need($single['date_from']<='2027-09-20'&&$single['date_to']>='2027-09-20'&&(new DateTimeImmutable($single['date_from']))->diff(new DateTimeImmutable($single['date_to']))->days===20,'full 21 days');
need(count($single['_logical_targets'])===1&&$single['_logical_targets'][0]['target_key']===$key,'same logical key');
$keep=group('retained',[901],'2027-02-01','2027-02-21',2,'retained');$keep['resume_search_id']=42;$keep['resume_attempt_id']=151;
$gap=group('monthly:price21:gap',[902],'2027-03-01','2027-03-21',2,'breadth');
$depth=group('depth',[903],'2027-03-01','2027-03-21',2,'depth');
$groups=[$keep,$gap,$depth];for($i=0;$i<97;$i++)$groups[]=group('monthly:price21:tail'.$i,[20000+$i],'2027-05-01','2027-05-21',2,'breadth');
$x=top500_preexpiry_final_rank($groups,[],$risk,[],[902=>true],100,$now,$fallback);
need(count($x['targets'])===100&&count($x['changes'])===1&&$x['changes'][0]['hotel']===8096&&$x['changes'][0]['replaced']==='monthly:price21:tail96','exact fixed-budget replacement');
$by=array_column($x['targets'],null,'target_key');need($by['retained']===$keep&&$by['monthly:price21:gap']===$gap&&$by['depth']===$depth&&isset($by[$key]),'protected intact');
$due=group('monthly:price21:ordinary8096',[8096,8095],'2027-09-15','2027-09-21');
$x=top500_preexpiry_final_rank($groups,[$due],$risk,[],[902=>true],100,$now,$fallback);need($x['changes'][0]['key']===$due['target_key'],'ordinary preferred');
$x=top500_preexpiry_final_rank([$keep,$gap,$depth],[],$risk,[],[902=>true],100,$now,$fallback);need(!$x['changes'],'no safe spare');
$x=top500_preexpiry_final_rank(array_merge([$single],array_slice($groups,0,99)),[],$risk,[],[902=>true],100,$now,$fallback);need(!$x['changes'],'duplicate impossible');
$other=group('single:8096:1:2:2027-01-01:2027-01-21',[8096],'2027-01-01','2027-01-21');
$x=top500_preexpiry_final_rank(array_merge([$other],array_slice($groups,0,99)),[],$risk,[],[902=>true],100,$now,$fallback);need(!$x['changes'],'existing different single preserved');
$attempt=['id'=>1,'target_key'=>$other['target_key'],'criterion'=>'hotel_batch','departure_id'=>1,'country_id'=>2,'hotel_ids_json'=>'[8096]','date_from'=>'2027-01-01','date_to'=>'2027-01-21','started_epoch'=>$now-1000,'finished_epoch'=>$now-900,'status'=>'empty','search_id'=>5];
need(!top500_preexpiry_single_candidates($plan,$active,$risk,[$attempt],$now),'daily cooldown');
$attempt['status']='timeout';$attempt['finished_epoch']=$now-100000;need(!top500_preexpiry_single_candidates($plan,$active,$risk,[$attempt],$now),'unknown not replayed');
$attempt['target_key']='monthly:pending';$attempt['hotel_ids_json']='[8096,8095]';$attempt['date_from']=$single['date_from'];$attempt['date_to']=$single['date_to'];need(!top500_preexpiry_single_candidates($plan,$active,$risk,[$attempt],$now),'overlapping unknown protected');
$attempt['status']='empty';need(count(top500_preexpiry_single_candidates($plan,$active,$risk,[$attempt],$now))===1,'completed group omission may search individual');
need(!top500_preexpiry_single_candidates($plan,[64079],$risk,[],$now),'owner excluded not admitted');
need(!top500_preexpiry_single_candidates(array_replace($plan,['targets'=>[]]),$active,$risk,[],$now),'calendar membership required');
$twoRisk=$risk;$twoRisk[1]['expires']=$now+1800;$two=top500_preexpiry_single_candidates($plan,$active,$twoRisk,[],$now);need(count($two)===2,'two possible candidates');
$x=top500_preexpiry_final_rank($groups,[],$twoRisk,[],[902=>true],100,$now,$two);need(count($x['changes'])===1&&$x['changes'][0]['hotel']===8096,'max one fallback');
echo "PRICE_PREEXPIRY_SINGLE_FALLBACK_OK 15 controls, 100-slot budget unchanged\n";
$empty=top500_preexpiry_advisory_witness([],[],[],[],[],[8096],[]);
need($empty===['state'=>'available','candidates'=>0,'single_candidates'=>0,'selected'=>0],'empty is not unavailable');
$unavailable=top500_preexpiry_advisory_witness(null,[],[],[],[],[8096],[]);
need($unavailable===['state'=>'unavailable','candidates'=>null,'single_candidates'=>null,'selected'=>0],'unavailable is not empty');
$selection=top500_preexpiry_final_rank($groups,[],$risk,[],[902=>true],100,$now,$fallback);
$allActive=array_merge([8096,901,902,903],range(20000,20096));
$witness=top500_preexpiry_advisory_witness($risk,$fallback,$selection['changes'],$groups,$selection['targets'],$allActive,[]);
need($witness['selected']===1&&$witness['selected_risk'][0]['expires']===$risk[0]['expires']&&$witness['selected_risk'][0]['snapshot']===$now,'exact expiry witness');
need($witness['coverage']===['before'=>100,'after'=>100,'lost_ids'=>[20096],'gained_ids'=>[8096]],'exact displaced coverage');
$shared=$groups;$shared[0]['hotel_ids'][]=20096;$selectedShared=$selection['targets'];$selectedShared[0]['hotel_ids'][]=20096;
$witness=top500_preexpiry_advisory_witness($risk,$fallback,$selection['changes'],$shared,$selectedShared,$allActive,[]);
need($witness['coverage']['lost_ids']===[]&&$witness['coverage']['gained_ids']===[8096],'overlap coverage not counted as lost');
$shared[0]['hotel_ids'][]=999999;$selectedShared[0]['hotel_ids'][]=999999;
$witness=top500_preexpiry_advisory_witness($risk,$fallback,$selection['changes'],$shared,$selectedShared,$allActive,[999999]);
need($witness['coverage']['lost_ids']===[20096]&&$witness['coverage']['gained_ids']===[8096],'excluded target filtered exactly');
$bad=$selection['changes'];$bad[0]['date']='2027-01-01';
need(top500_preexpiry_advisory_witness($risk,$fallback,$bad,$groups,$selection['targets'],$allActive,[])['witness']==='unavailable','mismatched risk refused');
echo "PRICE_PREEXPIRY_ADVISORY_WITNESS_OK 7 controls\n";
// Actual first late renewal 7455: previous canonical start 10:15:01 UTC;
// old price expires 11:15:47, 46 seconds beyond former one-hour cutoff.
$earlyNow=1798539301;$earlyRisk=[['hotel'=>7455,'date'=>'2027-10-13','expires'=>1798542947,'snapshot'=>$earlyNow]];
$earlyPlan=['date_from'=>'2026-12-30','date_to'=>'2027-11-30','targets'=>[group('monthly:cal7455',[7455,7456],'2027-10-06','2027-10-19',16)]];
$early=top500_preexpiry_single_candidates($earlyPlan,[7455,7456],$earlyRisk,[],$earlyNow);
need(count($early)===1&&$early[0]['target_key']==='single:7455:1:16:2027-09-29:2027-10-19','actual previous-cycle date admitted');
$actualQueue=$groups;$actualQueue[0]['resume_search_id']=42;$result=top500_preexpiry_final_rank($actualQueue,[],$earlyRisk,[],[902=>true],100,$earlyNow,$early);
need(count($result['targets'])===100&&count($result['changes'])===1&&$result['targets'][0]===$actualQueue[0]&&$result['targets'][1]['target_key']===$early[0]['target_key'],'resumed first, one rescue before other fresh work');
$remaining=array_values(array_filter($result['targets'],fn($t)=>$t['target_key']!==$early[0]['target_key']));
need($remaining===array_slice($actualQueue,0,99),'non-rescue order untouched');
$bound=$earlyRisk;$bound[0]['expires']=$earlyNow+5400;need(count(top500_preexpiry_single_candidates($earlyPlan,[7455,7456],$bound,[],$earlyNow))===1,'90min inclusive');
$bound[0]['expires']++;need(!top500_preexpiry_single_candidates($earlyPlan,[7455,7456],$bound,[],$earlyNow),'90min plus1 not eligible');
need(!top500_preexpiry_final_rank($actualQueue,[],$bound,[],[902=>true],100,$earlyNow,$early)['changes'],'ranking independently enforces bound');
echo "PRICE_PREEXPIRY_LEAD90_OK 6 controls, retained order and budget preserved\n";
foreach([3600,5340] as $seconds){$testRisk=$earlyRisk;$testRisk[0]['expires']=$earlyNow+$seconds;
 $candidates=top500_preexpiry_single_candidates($earlyPlan,[7455,7456],$testRisk,[],$earlyNow);
 need(count($candidates)===1,'lead boundary '.$seconds);
 $rank=top500_preexpiry_final_rank($actualQueue,[],$testRisk,[],[902=>true],100,$earlyNow,$candidates);
 need(count($rank['changes'])===1&&count($rank['targets'])===100,'lead boundary full rank '.$seconds);
}
$already=$actualQueue;$already[1]=group('monthly:price21:existing7455',[7455,7456],'2027-10-06','2027-10-19',16,'breadth');
need(!top500_preexpiry_final_rank($already,[],$earlyRisk,[],[902=>true],100,$earlyNow,$early)['changes'],'already covered no replacement');
$twoEarly=$earlyRisk;$twoEarly[]=['hotel'=>7456,'date'=>'2027-10-13','expires'=>$earlyNow+4000,'snapshot'=>$earlyNow];$both=top500_preexpiry_single_candidates($earlyPlan,[7455,7456],$twoEarly,[],$earlyNow);need(count($both)===2,'two candidates');
$allProtected=array_column($actualQueue,'target_key');need(!top500_preexpiry_final_rank($actualQueue,[],$twoEarly,$allProtected,[902=>true],100,$earlyNow,$both)['changes'],'two risks cannot take protected slot');
echo "PRICE_PREEXPIRY_LEAD90_BOUNDARY_OK 7 controls\n";
// Two observed expiry epochs in the same hour. Actual prior queue is not available;
// this is a controlled two-cycle capacity test, not a reconstruction of past actions.
$twoWindowNow=1798539301;
$twoWindowPlan=['date_from'=>'2026-12-30','date_to'=>'2027-11-30','targets'=>[
 group('monthly:cal7455',[7455,7456],'2027-10-06','2027-10-19',16),
 group('monthly:cal2244',[2244,2245],'2027-07-01','2027-07-07',4),
]];
$twoWindowRisk=[['hotel'=>7455,'date'=>'2027-10-13','expires'=>1798542947,'snapshot'=>$twoWindowNow],['hotel'=>2244,'date'=>'2027-07-05','expires'=>1798543336,'snapshot'=>$twoWindowNow]];
$twoWindowActive=[7455,7456,2244,2245];
$firstCandidates=top500_preexpiry_single_candidates($twoWindowPlan,$twoWindowActive,$twoWindowRisk,[],$twoWindowNow);
need(count($firstCandidates)===2,'two upcoming actual-expiry epochs admitted');
$first=top500_preexpiry_final_rank($actualQueue,[],$twoWindowRisk,[],[902=>true],100,$twoWindowNow,$firstCandidates);
need(count($first['targets'])===100&&array_column($first['changes'],'hotel')===[7455],'earliest expiry and at most one fallback');
$nextNow=$twoWindowNow+3600;$laterRisk=$twoWindowRisk[1];$laterRisk['snapshot']=$nextNow;
$secondCandidates=top500_preexpiry_single_candidates($twoWindowPlan,$twoWindowActive,[$laterRisk],[],$nextNow);
$second=top500_preexpiry_final_rank($actualQueue,[],[$laterRisk],[],[902=>true],100,$nextNow,$secondCandidates);
need(count($second['targets'])===100&&array_column($second['changes'],'hotel')===[2244],'second can be rescued next cycle if first renewed and no other constraint');
need($second['targets'][1]['hotel_ids']===[2244],'second starts immediately after retained');
$late=$laterRisk;$late['expires']=$nextNow;need(!top500_preexpiry_single_candidates($twoWindowPlan,$twoWindowActive,[$late],[],$nextNow),'expired risk is not a preexpiry rescue');
echo "PRICE_PREEXPIRY_TWO_CYCLE_OK 5 controls; capacity unchanged, no guarantee of supplier response\n";
