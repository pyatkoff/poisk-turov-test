<?php
declare(strict_types=1);
require_once __DIR__.'/../v2/data/hotel-offers-core-v1.php';require_once __DIR__.'/../v2/data/hotel-offers-ready-v2.php';
function readyAssert(bool $ok):void{if(!$ok)throw new LogicException('ready_fixture');}
function readyReject(Closure $f):void{try{$f();}catch(RuntimeException){return;}throw new LogicException('expected_rejection');}
$now=strtotime('2026-12-26T23:40:00Z');$max=hotel_offers_catalogue();$all=hotel_offers_telegram_catalogue($max);$extra=array_values(array_diff($all,$max));$head=['generation_sha256'=>str_repeat('a',64),'source_epoch'=>$now-180,'expected_hotels'=>1589,'state'=>'ready','roster_sha256'=>hash('sha256',json_encode($all,JSON_THROW_ON_ERROR))];
$rows=array_fill_keys($all,['no_fresh_observation',null,null,null,null]);
$build=static function(int $id,int $seen,int $expiry)use($now):array{
 $generated=$now-120;$o=['tourvisorHotelId'=>$id,'tourId'=>'test-'.$id,'searchId'=>'search','observationId'=>(string)($id+10000),'departureId'=>1,'countryId'=>7,'departureDate'=>'2027-01-03','nights'=>7,'adults'=>2,'childrenCount'=>0,'mealId'=>7,'roomId'=>1,'roomType'=>'deluxe','operatorId'=>2,'price'=>31500.25,'fuelCharge'=>300.0,'currency'=>'RUB','observedAtRaw'=>'2026-12-26 20:00:00','source'=>'scheduled_monitor','priceKind'=>'listing_observation'];
 $o['recordId']=hash('sha256',json_encode($o,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR));$o['ageSecondsAtExport']=$generated-$seen;$o['expiresAt']=gmdate('Y-m-d\TH:i:s\Z',$expiry);$o+=['currentPriceVerified'=>false,'fullPackagePriceVerified'=>false,'fuelIncluded'=>null,'availabilityVerified'=>false];
 $snapshot=['generatedAt'=>gmdate('Y-m-d\TH:i:s\Z',$generated),'item'=>['tourvisorHotelId'=>$id,'offers'=>[$o]]];return ['offer',$o['observationId'],$o['recordId'],number_format($o['price'],2,'.',''),json_encode($snapshot,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR)];
};
[$p,$q,$r,$s]=$max;[$a,$b]=$extra;$rows[$p]=$build($p,$now-3600,$now+400);$rows[$a]=$build($a,$now-600,$now+400);$rows[$q]=$build($q,$now-1000,$now-1);$rows[$r]=['unread',null,null,null,null];$rows[$b]=$build($b,$now-1500,$now+400);$rows[$b][2]=str_repeat('0',64);
$tg=hotel_ready_projection('telegram',$max,$all,$head,$rows,$now);$mx=hotel_ready_projection('all',$max,$all,$head,$rows,$now);$items=array_column($tg['items'],null,'tourvisorHotelId');
readyAssert(count($tg['items'])===1589&&count($mx['items'])===1330&&$tg['maxRevision']===$mx['revision']&&$tg['supplierRequests']===0&&$tg['writes']===0);
readyAssert($items[$p]['offers'][0]['ageSecondsAtExport']===3600&&$items[$p]['offers'][0]['expiresAt']===gmdate('Y-m-d\TH:i:s\Z',$now+400)&&$items[$p]['offers'][0]['recordId']===$rows[$p][2]);
readyAssert($items[$a]['state']==='observed'&&$items[$a]['offers'][0]['ageSecondsAtExport']===600);
readyAssert($items[$q]['state']==='unread'&&$items[$b]['state']==='unread'&&$items[$r]['state']==='unread'&&count($tg['unreadIds'])===3);
readyAssert($items[$s]['state']==='no_fresh_observation'&&$items[$s]['offers']===[]);
$later=hotel_ready_projection('telegram',$max,$all,$head,$rows,$now+30);readyAssert($later['revision']===$tg['revision']&&$later['generatedAt']!==$tg['generatedAt']);
$li=array_column($later['items'],null,'tourvisorHotelId');readyAssert($li[$p]['offers'][0]['ageSecondsAtExport']===3630&&$li[$p]['offers'][0]['expiresAt']===$items[$p]['offers'][0]['expiresAt']);
readyReject(fn()=>hotel_ready_projection('telegram',$max,$all,array_replace($head,['source_epoch'=>$now-901]),$rows,$now));
readyReject(fn()=>hotel_ready_projection('telegram',$max,array_slice($all,0,1588),$head,$rows,$now));
readyReject(fn()=>hotel_ready_projection('telegram',$max,$all,array_replace($head,['roster_sha256'=>str_repeat('0',64)]),$rows,$now));
readyReject(fn()=>hotel_ready_projection('106',$max,$all,$head,$rows,$now));
echo "READY projection: 1589/1330 routes, shared revision, unread isolation, stable record, retained expiry, stale generation and changed roster rejected\n";

readyAssert(hotel_ready_request(['ids'=>'all'])==='all'&&hotel_ready_request(['ids'=>'telegram'])==='telegram');
foreach([[],['ids'=>'1'],['ids'=>['all']],['ids'=>'all','other'=>'yes']] as $bad){
  try{hotel_ready_request($bad);throw new LogicException('invalid_feed_scope');}catch(InvalidArgumentException){}
}
