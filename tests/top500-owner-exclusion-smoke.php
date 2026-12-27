<?php
declare(strict_types=1);
require_once __DIR__.'/../v2/data/top500-daily-collector-v1.php';
function must(bool $ok):void{if(!$ok)throw new RuntimeException('fixture');}
$ex=top500_excluded_ids();must(count($ex)===241&&count(array_unique($ex))===241&&hash('sha256',json_encode($ex))==='42bfab667a3c77644fc3e94abea253e7b8335a2a7f53dd4ccb666c0f86ec4f70');
$a=$ex[0];$b=$ex[1];$keep=999999;
$t=['criterion'=>'hotel_batch','hotel_ids'=>[$a,$keep],'target_key'=>'old','month'=>'2027-01','date_from'=>'2027-01-01','date_to'=>'2027-01-07','departure_id'=>1,'country_id'=>1];
$other=array_replace($t,['hotel_ids'=>[$b],'target_key'=>'old2']);
$untouched=array_replace($t,['hotel_ids'=>[$keep+1],'target_key'=>'old3']);
$p=top500_exclude_plan(['targets'=>[$t,$other,$untouched],'hotel_count'=>4,'published_hotels'=>['hotel_ids'=>[$a,$b,$keep,$keep+1],'searchable'=>4]],$ex);
must(count($p['targets'])===2&&$p['targets'][0]['hotel_ids']===[$keep]&&$p['targets'][0]['target_key']==='monthly:2027-01:2027-01-01:2027-01-07:1:1:'.substr(hash('sha256',(string)$keep),0,16)&&$p['targets'][1]===$untouched&&$p['hotel_count']===2&&$p['published_hotels']['searchable']===2);
must(top500_excluded_target($t,$ex)&&!top500_excluded_target($p['targets'][0],$ex));
echo "PRICE_OWNER_EXCLUSION_PLAN_OK\n";
