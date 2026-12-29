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
