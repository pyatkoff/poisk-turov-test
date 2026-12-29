<?php
declare(strict_types=1);
require_once __DIR__.'/hotel_offers_ready_projection_test.php';
require_once __DIR__.'/../v2/data/hotel-offers-ready-single-v1.php';
$roster=hotel_ready_single_roster();
readyAssert(count($roster['archive'])===1589&&count($roster['active'])===1296&&count($roster['legacy_routes'])===1348&&count($roster['archived_routes'])===52&&count(array_intersect($roster['active'],hotel_ready_single_owner_exclusions()))===0);
readyAssert(!array_diff([2803,22940,24744,28668,109335],$roster['archived_routes'])&&!array_intersect([2803,22940,24744,28668,109335],$roster['active']));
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
// Prove every current active card retains exactly the common mass-reader offer.
foreach($roster['active'] as $activeId){
  $fresh=$build($activeId,$now-1800,$now+400);
  $expected=hotel_ready_items([$activeId],[$activeId=>$fresh],hotel_offers_scope($now,[$activeId]),$now,$head);
  $got=hotel_ready_single_projection($activeId,$head,$fresh,$now);
  readyAssert($got['items']===$expected['items']&&$got['revision']===$expected['revision']&&$got['unreadIds']===$expected['unreadIds']&&$got['catalogueVersion']==='hotel-active-1348-v1');
}
foreach($roster['archived_routes'] as $archivedId){
  readyAssert(hotel_ready_single_request(['ids'=>(string)$archivedId])===$archivedId);
  $fresh=$build($archivedId,$now-1800,$now+400);
  $archived=hotel_ready_single_projection($archivedId,$head,$fresh,$now);
  readyAssert($archived['items']=== [['tourvisorHotelId'=>$archivedId,'state'=>'unread','offers'=>[]]]&&$archived['unreadIds']===[$archivedId]&&$archived['catalogueVersion']==='hotel-active-1348-v1');
  readyAssert(hotel_ready_single_projection($archivedId,$head,['no_fresh_observation',null,null,null,null],$now)['items'][0]['state']==='no_fresh_observation');
  readyReject(fn()=>hotel_ready_single_projection($archivedId,array_replace($head,['source_epoch'=>$now-901]),$fresh,$now));
  readyAssert(hotel_ready_single_projection($archivedId,$head,$build($archivedId,$now-1800,$now-1),$now)['items'][0]['state']==='unread');
}
foreach(hotel_ready_single_exclusions() as $oldExcluded){
  try{hotel_ready_single_request(['ids'=>(string)$oldExcluded]);throw new LogicException('archived_scope');}catch(InvalidArgumentException){}
}
echo "SINGLE_SCOPE_1296_CONTRACT_OK 1296 active identities; 52 preserved legacy cards without commercial prices; 241 previous exclusions unchanged\n";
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
$archivedId=$roster['archived_routes'][0];$archivedRow=$build($archivedId,$now-1800,$now+400);
$q->execute([$head['generation_sha256'],$archivedId,...$archivedRow]);
readyAssert(hotel_ready_single_db($db,$archivedId,$now)['items'][0]['state']==='unread');
$db->prepare("UPDATE hotel_price_minima_items_v2 SET state='no_fresh_observation',observation_id=NULL,record_id=NULL,price=NULL,snapshot_json=NULL WHERE tourvisor_hotel_id=?")->execute([$archivedId]);
readyAssert(hotel_ready_single_db($db,$archivedId,$now)['items'][0]['state']==='no_fresh_observation');

$db->exec('UPDATE hotel_price_minima_items_v2 SET observation_id=999999999 WHERE tourvisor_hotel_id=229');
readyReject(fn()=>hotel_ready_single_db($db,$id,$now));
$db->exec('DELETE FROM hotel_price_minima_items_v2 WHERE tourvisor_hotel_id=229');
readyReject(fn()=>hotel_ready_single_db($db,$id,$now));
echo "Single READY reader: one bounded active row, same mass record and expiry, explicit absence, stale and corrupt data refused\n";

