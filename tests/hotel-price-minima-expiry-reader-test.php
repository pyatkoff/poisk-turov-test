<?php declare(strict_types=1);
require __DIR__.'/hotel-price-minima-expiry-builder-test.php';
require_once __DIR__.'/../v2/data/hotel-offers-ready-single-v1.php';
$ids=hotel_ready_single_roster()['archive'];$baseRows=array_fill_keys($ids,['no_fresh_observation',null,null,null,null]);
$head=['generation_sha256'=>str_repeat('a',64),'source_epoch'=>$t,'source_high_water'=>$high,'state'=>'ready','expected_hotels'=>count($ids),'roster_sha256'=>hash('sha256',json_encode($ids,JSON_THROW_ON_ERROR)),'payload_sha256'=>str_repeat('b',64)];
function triplet(array $r,int $now,array $head,array $ids,array $baseRows,int $id):array {
 $rows=$baseRows;$rows[$id]=$r;$tg=hotel_ready_projection('telegram',hotel_offers_catalogue(),$ids,$head,$rows,$now);$mx=hotel_ready_projection('all',hotel_offers_catalogue(),$ids,$head,$rows,$now);$single=hotel_ready_single_projection($id,$head,$r,$now);
 $get=static function($x)use($id){foreach($x['items'] as $item)if($item['tourvisorHotelId']===$id)return $item['offers'][0]['recordId']??null;return null;};
 yes($tg['maxRevision']===$mx['revision'],'same MAX revision');
 return [$get($tg),$get($mx),$get($single)];
}
$attached=$make($item);$r=rr($attached['snapshot']);
foreach([$t+49=>$a['item']['offers'][0]['recordId'],$t+50=>$b['item']['offers'][0]['recordId'],$t+100=>$c['item']['offers'][0]['recordId'],$t+899=>$c['item']['offers'][0]['recordId']] as $now=>$expect){yes(triplet($r,$now,$head,$ids,$baseRows,$id)===array_fill(0,3,$expect),'same selected record at '.$now);}
// Corrupt prefix cannot select the more expensive row; old primary is expired.
$wrong=$attached['snapshot'];$wrong['expiryFrontier']['candidates'][0]['item']['offers'][0]['price']=1;yes(triplet(rr($wrong),$t+50,$head,$ids,$baseRows,$id)===[null,null,null],'corrupt candidate unread across all surfaces');
yes(triplet(rr($a),$t+50,$head,$ids,$baseRows,$id)===[null,null,null],'legacy expired unread across all surfaces');
yes(triplet(rr($a),$t+49,$head,$ids,$baseRows,$id)===array_fill(0,3,$a['item']['offers'][0]['recordId']),'legacy fresh unchanged');
echo "PRICE_EXPIRY_INTEGRATED_TEST_OK 3 READY surfaces, 7 scenarios\n";
