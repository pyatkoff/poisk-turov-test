<?php
declare(strict_types=1);
require_once __DIR__.'/hotel_offers_ready_projection_test.php';
require_once __DIR__.'/../v2/data/hotel-offers-ready-single-v1.php';
$roster=hotel_ready_single_roster();
readyAssert(count($roster['archive'])===1589&&count($roster['active'])===1348&&count(array_intersect($roster['active'],hotel_ready_single_exclusions()))===0);
$id=229;readyAssert(in_array($id,$extra,true)&&hotel_ready_single_request(['ids'=>'229'])===229);
foreach([[],['ids'=>'all'],['ids'=>['229']],['ids'=>'0229'],['ids'=>'229','post'=>'x'],['ids'=>(string)hotel_ready_single_exclusions()[0]],['ids'=>'999999999']] as $bad){
  try{hotel_ready_single_request($bad);throw new LogicException('invalid_single_scope');}catch(InvalidArgumentException){}
}
$head+=['payload_sha256'=>str_repeat('b',64),'source_high_water'=>99999999];
$row=$rows[$id]; // first TG-only fixture is a valid active offer.
$one=hotel_ready_single_projection($id,$head,$row,$now);
readyAssert($one['catalogueVersion']==='hotel-active-1348-v1'&&$one['scope']['tourvisorHotelIds']===[$id]&&count($one['items'])===1
    &&$one['items'][0]===$items[$id]&&$one['readyGeneration']===$tg['readyGeneration']&&$one['supplierRequests']===0&&$one['writes']===0);
readyReject(fn()=>hotel_ready_single_projection($id,array_replace($head,['source_epoch'=>$now-901]),$row,$now));
readyReject(fn()=>hotel_ready_single_projection($id,array_replace($head,['roster_sha256'=>str_repeat('0',64)]),$row,$now));
readyReject(fn()=>hotel_ready_single_projection(hotel_ready_single_exclusions()[0],$head,$row,$now));
readyAssert(hotel_ready_single_projection($id,$head,['no_fresh_observation',null,null,null,null],$now)['items'][0]['state']==='no_fresh_observation');
$bad=$row;$bad[2]=str_repeat('0',64);
readyAssert(hotel_ready_single_projection($id,$head,$bad,$now)['items'][0]['state']==='unread');
$expired=$build($id,$now-1800,$now-1);
readyAssert(hotel_ready_single_projection($id,$head,$expired,$now)['items'][0]['state']==='unread');
$db=new PDO('sqlite::memory:');$db->setAttribute(PDO::ATTR_ERRMODE,PDO::ERRMODE_EXCEPTION);
$db->exec('CREATE TABLE hotel_price_minima_versions_v2 (generation_sha256 TEXT PRIMARY KEY, source_epoch INTEGER, source_high_water INTEGER, roster_sha256 TEXT,payload_sha256 TEXT,expected_hotels INTEGER,state TEXT)');
$db->exec('CREATE TABLE hotel_price_minima_head_v2 (singleton INTEGER PRIMARY KEY,generation_sha256 TEXT)');
$db->exec('CREATE TABLE hotel_price_minima_items_v2 (generation_sha256 TEXT,tourvisor_hotel_id INTEGER,state TEXT,observation_id TEXT,record_id TEXT,price TEXT,snapshot_json TEXT,PRIMARY KEY(generation_sha256,tourvisor_hotel_id))');
$q=$db->prepare('INSERT INTO hotel_price_minima_versions_v2 VALUES(?,?,?,?,?,?,?)');
$q->execute([$head['generation_sha256'],$head['source_epoch'],$head['source_high_water'],$head['roster_sha256'],$head['payload_sha256'],1589,'ready']);
$db->prepare('INSERT INTO hotel_price_minima_head_v2 VALUES(1,?)')->execute([$head['generation_sha256']]);
$q=$db->prepare('INSERT INTO hotel_price_minima_items_v2 VALUES(?,?,?,?,?,?,?)');
$q->execute([$head['generation_sha256'],$id,...$row]);
// A different corrupted row must not be read by the single-card endpoint.
$q->execute([$head['generation_sha256'],$id+1,'corrupt',null,null,null,null]);
readyAssert(hotel_ready_single_db($db,$id,$now)===$one);
$db->exec('UPDATE hotel_price_minima_items_v2 SET observation_id=999999999 WHERE tourvisor_hotel_id=229');
readyReject(fn()=>hotel_ready_single_db($db,$id,$now));
$db->exec('DELETE FROM hotel_price_minima_items_v2 WHERE tourvisor_hotel_id=229');
readyReject(fn()=>hotel_ready_single_db($db,$id,$now));
echo "Single READY reader: one bounded active row, same mass record and expiry, explicit absence, stale and corrupt data refused\n";
