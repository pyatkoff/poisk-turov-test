<?php
declare(strict_types=1);
$source=file_get_contents($argv[1]??($argv[1]??dirname(__DIR__).'/v2/data/top500-daily-collector-v1.php'));
$start=strpos($source,'/** Prioritize only candidates');$end=strpos($source,'function top500_single_targets(',$start);if($start===false||$end===false)throw new RuntimeException('actual source anchor');eval(substr($source,$start,$end-$start));
function ok(bool $x,string $msg):void{if(!$x)throw new RuntimeException($msg);}
function candidate(int $id,int $country,string $from,string $to,?int $resume=null):array{return [[true,1,$id],['target_key'=>"single:$id:1:$country:$from:$to",'criterion'=>'hotel_batch','hotel_ids'=>[$id],'departure_id'=>1,'date_from'=>$from,'date_to'=>$to,'resume_search_id'=>$resume]];}
$now=1798401600;$a=candidate(13870,1,'2027-02-01','2027-02-07');$b=candidate(35174,8,'2027-02-01','2027-02-07');$c=candidate(7455,16,'2027-04-12','2027-04-18');$risk=[['hotel'=>35174,'date'=>'2027-02-05','expires'=>$now+3600,'snapshot'=>$now],['hotel'=>7455,'date'=>'2027-04-17','expires'=>$now+8000,'snapshot'=>$now]];
$orig=[$a,$c,$b];ok(top500_preexpiry_refresh_order($orig,$risk,[],$now)===[$b,$c,$a],'earliest_exact_refresh');
$group=['criterion'=>'hotel_batch','departure_id'=>1,'hotel_ids'=>[35174,10],'date_from'=>'2027-02-01','date_to'=>'2027-02-07'];ok(top500_preexpiry_refresh_order($orig,$risk,[$group],$now)===[$c,$a,$b],'already_in_group');
$wrong=candidate(35174,8,'2027-04-01','2027-04-07');ok(top500_preexpiry_refresh_order([$a,$wrong],$risk,[],$now)===[$a,$wrong],'different_date');
$pending=candidate(35174,8,'2027-02-01','2027-02-07',123);ok(top500_preexpiry_refresh_order([$a,$pending],$risk,[],$now)===[$a,$pending],'pending_unchanged');
foreach($risk as &$r)$r['snapshot']=$now-901;unset($r);ok(top500_preexpiry_refresh_order($orig,$risk,[],$now)===$orig,'stale_unchanged');
// Existing refresh pool size and contents remain identical; only first is selected downstream.
ok(count(top500_preexpiry_refresh_order($orig,[],[],$now))===count($orig),'same_pool');
echo "PRICE_PREEXPIRY_REFRESH_RANK_OK\n";
