<?php
declare(strict_types=1);
require_once __DIR__.'/../v2/data/price-observer-v1.php';
require_once __DIR__.'/../v2/data/top500-price-equal-pilot-v1.php';
function equal_check(bool $v,string $why):void {if(!$v)throw new RuntimeException($why);}
$t=['criterion'=>'hotel_batch','hotel_ids'=>[1,2],'departure_id'=>1,'country_id'=>16,'date_from'=>'2027-01-15','date_to'=>'2027-01-16'];
$signal=['1:16'=>['2027-01-16'=>['relative_index'=>.82,'hotels'=>73,'comparable_hotels'=>132],
'2027-01-15'=>['relative_index'=>.9,'hotels'=>5,'comparable_hotels'=>132]]];
$q=['id'=>'x','date'=>'2027-01-16','nights'=>7,'price'=>10000,'meal'=>7,'operator'=>4,'room'=>1,'roomType'=>'Room','currency'=>'RUB','adults'=>2,'childs'=>0];
$rows=[['id'=>1,'country'=>16,'tours'=>[$q,array_replace($q,['price'=>9000]),array_replace($q,['meal'=>5]),array_replace($q,['date'=>'2027-01-15']),array_replace($q,['nights'=>8]),array_replace($q,['operator'=>null]),array_replace($q,['date'=>'2027-02-01']),array_replace($q,['childs'=>1]),array_replace($q,['adults'=>3]),array_replace($q,['currency'=>'USD']),array_replace($q,['roomType'=>'']),array_replace($q,['price'=>-1])]],
['id'=>2,'country'=>16,'tours'=>[$q]],['id'=>3,'country'=>16,'tours'=>[$q]],['id'=>1,'country'=>1,'tours'=>[$q]]];
$r=price21_equal_evidence($rows,$t,$signal,[2=>true],'2027-01-15','2027-02-25');
equal_check(count($r['hotels'])===2&&count($r['days'])===3&&count($r['near'])===3,'only admitted hotel dates');
equal_check(count($r['cheap'])===2,'strong cheap historical signal only');
equal_check(count($r['missingHits'])===1,'missing baseline distinct hotel');
equal_check(count($r['segments'])===4&&min($r['segments'])===9000.0,'strict segment includes date room meal operator, minimum dedup');
equal_check($r['products']===7,'invalid offers excluded');
$dst=[];price21_equal_merge($dst,$r);price21_equal_merge($dst,$r);
$summary=price21_equal_summary($dst);
equal_check($summary['hotels']===2&&$summary['segments']===4&&$summary['products']===14,'dedup across result sets');
equal_check(!price21_equal_strong($signal,'1:16','2027-01-15'),'sparse date not promoted');
try{price21_equal_live(['budget_each'=>49,'ordinary'=>[],'adaptive'=>[]],0);throw new RuntimeException('budget accepted');}
catch(RuntimeException $e){equal_check($e->getMessage()==='pilot_budget_invalid','no provider call outside exact budget');}
echo "PRICE_EQUAL_PILOT_FIXTURE_OK\n";
