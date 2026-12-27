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
