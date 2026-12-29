<?php
declare(strict_types=1);
/** Single-card read of the existing immutable READY generation. Active commercial
 * scope is 1296 hotels; 52 newly archived cards retain the legacy route only. No ranking,
 * provider search, writes, public-feed or publisher dependency. Mass readers
 * retain their full-generation payload verification unchanged. */
require_once __DIR__.'/hotel-offers-core-v1.php';
require_once __DIR__.'/hotel-offers-ready-v2.php';

function hotel_ready_single_exclusions():array{
    $ids=[269,302,330,541,548,560,622,671,731,783,796,797,968,1672,1998,2026,2045,2061,2077,2413,2478,2693,2721,2822,2968,2980,2981,2986,2990,3006,3018,3021,3022,3027,3034,3726,3737,4262,4272,4283,4339,4403,7449,7458,7470,7856,7871,7889,7935,8017,8019,8020,8033,8094,8105,8169,9395,9401,11401,12117,12141,12201,13935,15799,15852,15857,15859,15862,17683,20963,22718,22785,22789,23253,23264,23723,23738,23755,23756,23760,24925,28505,28662,32213,32226,32412,33306,35036,36449,37172,37470,38640,40860,40880,40895,40897,40908,40913,41494,42534,42552,43743,44420,44984,45232,45287,45544,45733,46569,47185,47213,47460,47461,49176,49251,49287,50533,50546,50652,51931,52102,52256,53706,54709,55550,55569,55570,56471,57326,57332,57466,57631,58538,58676,60132,60163,60589,60787,60788,61602,61615,61633,62503,62505,62816,62819,63689,63901,64528,64555,64624,64632,64775,65251,66371,66375,66450,66611,66666,67048,68194,68663,69444,70050,70572,70778,71256,72910,74019,74110,74114,74122,74123,74239,74509,75658,75800,76208,77810,78456,78834,79974,80057,80074,80656,80748,80757,80856,81449,82422,82545,82631,82676,83059,97001,99319,99608,100893,102031,102191,102321,102527,102774,103021,103124,103272,103273,103396,103745,104035,104048,104626,108039,109149,109889,110940,111488,111489,112109,112365,112772,113096,113553,115812,115905,116451,116764,116893,121699,125787,126013,126101,126329,127009,127988,128830,129510,130774,131884,132315,158417];
    hotel_ready_need(count($ids)===241&&count(array_unique($ids))===241
        &&hash('sha256',json_encode($ids,JSON_THROW_ON_ERROR))==='42bfab667a3c77644fc3e94abea253e7b8335a2a7f53dd4ccb666c0f86ec4f70','active_scope');
    return $ids;
}
/** Immutable owner-approved delta; same sorted 293-ID digest as collector and feed. */
function hotel_ready_single_owner_exclusions():array{
    $legacy=hotel_ready_single_exclusions();
    $delta=[342,738,1028,1258,1465,1554,2803,2948,2984,4369,7898,9228,12170,13841,16943,22771,22940,23721,24744,27647,28668,33311,37165,42509,43537,44442,47466,65249,66558,66561,69130,76121,76125,82106,103130,103222,103733,108372,109335,109849,110555,111414,112751,113292,113788,116757,118713,125550,126102,126756,128156,143790];
    $ids=array_values(array_unique(array_merge($legacy,$delta)));sort($ids,SORT_NUMERIC);
    hotel_ready_need(count($delta)===52&&!array_intersect($legacy,$delta)&&count($ids)===293
        &&hash('sha256',json_encode($ids,JSON_THROW_ON_ERROR))==='e47ec1cfe45bbb902a52eb2d0540137dbaa8f55072399db3bcfe24132f3034cb','owner_scope');
    return $ids;
}
function hotel_ready_single_roster():array{
    static $result=null;
    if($result!==null)return $result;
    $all=hotel_offers_telegram_catalogue(hotel_offers_catalogue());
    $exclude=hotel_ready_single_owner_exclusions();
    hotel_ready_need(count($all)===1589&&!array_diff($exclude,$all),'archive_roster');
    $legacyRoutes=array_values(array_diff($all,hotel_ready_single_exclusions()));
    $active=array_values(array_diff($all,$exclude));
    $archivedRoutes=array_values(array_diff($legacyRoutes,$active));
    hotel_ready_need(count($active)===1296&&count($legacyRoutes)===1348&&count($archivedRoutes)===52,'active_roster');
    return $result=['archive'=>$all,'active'=>$active,'legacy_routes'=>$legacyRoutes,'archived_routes'=>$archivedRoutes];
}
function hotel_ready_single_request(array $query):int{
    if(array_keys($query)!==['ids']||!is_string($query['ids'])||!preg_match('/\A[1-9][0-9]{0,8}\z/D',$query['ids']))
        throw new InvalidArgumentException('scope');
    $id=(int)$query['ids'];
    if(!in_array($id,hotel_ready_single_roster()['legacy_routes'],true))throw new InvalidArgumentException('scope');
    return $id;
}
function hotel_ready_single_head(array $head,array $archive,int $now):void{
    $generation=$head['generation_sha256']??null;$epoch=(int)($head['source_epoch']??0);
    hotel_ready_need(($head['state']??null)==='ready'&&is_string($generation)&&preg_match('/\A[a-f0-9]{64}\z/D',$generation)===1
        &&(int)($head['expected_hotels']??0)===1589&&count($archive)===1589&&$epoch<=$now&&$epoch>$now-900
        &&is_string($head['payload_sha256']??null)&&preg_match('/\A[a-f0-9]{64}\z/D',$head['payload_sha256'])===1
        &&hash_equals(hash('sha256',json_encode($archive,JSON_THROW_ON_ERROR)),(string)($head['roster_sha256']??'')),'single_head');
}
function hotel_ready_single_row(PDO $db,array $head,int $id):array{
    $q=$db->prepare('SELECT tourvisor_hotel_id,state,observation_id,record_id,price,snapshot_json FROM hotel_price_minima_items_v2 WHERE generation_sha256=? AND tourvisor_hotel_id=? LIMIT 2');
    $q->execute([$head['generation_sha256'],$id]);$rows=$q->fetchAll(PDO::FETCH_ASSOC);
    hotel_ready_need(count($rows)===1&&(int)$rows[0]['tourvisor_hotel_id']===$id,'single_row');
    $r=$rows[0];$state=$r['state'];
    if(in_array($state,['unread','no_fresh_observation'],true)){
        hotel_ready_need($r['observation_id']===null&&$r['record_id']===null&&$r['price']===null&&$r['snapshot_json']===null,'single_absence');
        return [$state,null,null,null,null];
    }
    hotel_ready_need($state==='offer'&&is_numeric($r['observation_id'])&&(int)$r['observation_id']>0
        &&(int)$r['observation_id']<=(int)$head['source_high_water']&&is_string($r['record_id'])&&preg_match('/\A[a-f0-9]{64}\z/D',$r['record_id'])===1
        &&is_numeric($r['price'])&&is_string($r['snapshot_json']),'single_minimum');
    return ['offer',(string)$r['observation_id'],$r['record_id'],number_format((float)$r['price'],2,'.',''),$r['snapshot_json']];
}
function hotel_ready_single_projection(int $id,array $head,array $row,int $now):array{
    $roster=hotel_ready_single_roster();
    hotel_ready_need(in_array($id,$roster['legacy_routes'],true),'single_scope');
    hotel_ready_single_head($head,$roster['archive'],$now);
    // Reuse the same offer identity and expiry checker as the mass feeds. This
    // verifies the selected row, not the aggregate payload of all other rows.
    $scope=hotel_offers_scope($now,[$id]);$p=hotel_ready_items([$id],[$id=>$row],$scope,$now,$head);
    // Archived routes remain addressable. Validate the row first; preserve true
    // absence/unknown, but never expose a newly observed commercial price for an
    // owner-excluded hotel. Unknown is not a claim that the market has no tours.
    if(in_array($id,$roster['archived_routes'],true)&&$p['items'][0]['state']==='observed')
        $p=hotel_ready_items([$id],[$id=>['unread',null,null,null,null]],$scope,$now,$head);
    // catalogueVersion is a legacy client wire discriminator, NOT active count.
    return ['ok'=>true,'format'=>'anytour-hotel-monitor-prices-v1','generatedAt'=>gmdate('Y-m-d\TH:i:s\Z',$now),
        'scope'=>$scope,'identityNamespace'=>'tourvisor','source'=>'scheduled_monitor','observationWindowHours'=>36,
        'timeBasis'=>'database-relative; stored observation timezone is not asserted','supplierRequests'=>0,'writes'=>0,
        'items'=>$p['items'],'missingSemantics'=>'unknown_not_no_tours','automaticDispatch'=>false,
        'catalogueVersion'=>'hotel-active-1348-v1','revision'=>$p['revision'],'readyGeneration'=>$head['generation_sha256'],'unreadIds'=>$p['unreadIds']];
}
function hotel_ready_single_db(PDO $db,int $id,int $now):array{
    hotel_ready_load_expiry_projector();$roster=hotel_ready_single_roster();hotel_ready_need(in_array($id,$roster['legacy_routes'],true),'single_scope');
    // Read the committed head exactly once then one indexed item of that immutable generation.
    $head=$db->query('SELECT v.generation_sha256,v.source_epoch,v.source_high_water,v.roster_sha256,v.payload_sha256,v.expected_hotels,v.state FROM hotel_price_minima_versions_v2 v JOIN hotel_price_minima_head_v2 h ON h.generation_sha256=v.generation_sha256 WHERE h.singleton=1')->fetch(PDO::FETCH_ASSOC);
    hotel_ready_need(is_array($head),'unavailable');hotel_ready_single_head($head,$roster['archive'],$now);
    return hotel_ready_single_projection($id,$head,hotel_ready_single_row($db,$head,$id),$now);
}
