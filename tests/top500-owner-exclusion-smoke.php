<?php
declare(strict_types=1);
require_once __DIR__.'/../v2/data/top500-daily-collector-v1.php';
function must(bool $ok):void{if(!$ok)throw new RuntimeException('fixture');}
$ex=top500_excluded_ids();must(count($ex)===293&&count(array_unique($ex))===293&&hash('sha256',json_encode($ex))==='e47ec1cfe45bbb902a52eb2d0540137dbaa8f55072399db3bcfe24132f3034cb');
$a=2803;$b=22940;must(!array_diff([2803,22940,24744,28668,109335],$ex));$keep=999999;
$t=['criterion'=>'hotel_batch','hotel_ids'=>[$a,$keep],'target_key'=>'old','month'=>'2027-01','date_from'=>'2027-01-01','date_to'=>'2027-01-07','departure_id'=>1,'country_id'=>1];
$other=array_replace($t,['hotel_ids'=>[$b],'target_key'=>'old2']);
$untouched=array_replace($t,['hotel_ids'=>[$keep+1],'target_key'=>'old3']);
$p=top500_exclude_plan(['targets'=>[$t,$other,$untouched],'hotel_count'=>4,'published_hotels'=>['hotel_ids'=>[$a,$b,$keep,$keep+1],'searchable'=>4]],$ex);
must(count($p['targets'])===2&&$p['targets'][0]['hotel_ids']===[$keep]&&$p['targets'][0]['target_key']==='monthly:2027-01:2027-01-01:2027-01-07:1:1:'.substr(hash('sha256',(string)$keep),0,16)&&$p['targets'][1]===$untouched&&$p['hotel_count']===2&&$p['published_hotels']['searchable']===2);
must(top500_excluded_target($t,$ex)&&!top500_excluded_target($p['targets'][0],$ex));
must(!array_diff([342,738,1028,1258,1465,1554,2948,2984,4369,7898,9228,12170,13841,16943,22771,23721,27647,33311,37165,42509,43537,44442,47466,65249,66558,66561,69130,76121,76125,82106,103130,103222,103733,108372,109849,110555,111414,112751,113292,113788,116757,118713,125550,126102,126756,128156,143790],$ex));
echo "PRICE_OWNER_EXCLUSION_PLAN_OK\n";
