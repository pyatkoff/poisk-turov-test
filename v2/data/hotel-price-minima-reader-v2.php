<?php
declare(strict_types=1);
/** Stable read-only READY consumer ABI. No materialization, lock, writes,
 * supplier or publisher dependency. Version this independently of the builder. */
function hpm2_reader_need(bool $condition,string $message):void {
    if (!$condition) throw new RuntimeException($message);
}
function hpm2_reader_digest(string $value):bool {
    return preg_match('/\A[a-f0-9]{64}\z/D',$value)===1;
}
function hpm2_reader_roster(array $ids):array {
    hpm2_reader_need(array_is_list($ids)&&count($ids)>0&&count($ids)<=2000,'bad_roster');
    foreach($ids as $id)hpm2_reader_need(is_int($id)&&$id>0,'bad_hotel_id');
    sort($ids,SORT_NUMERIC);
    hpm2_reader_need(count($ids)===count(array_unique($ids)),'duplicate_hotel');
    return $ids;
}
function hpm2_reader_read_ready(PDO $db,string $receipt,array $ids):array {
    hpm2_reader_need(hpm2_reader_digest($receipt),'bad_receipt_identity');
    $ids=hpm2_reader_roster($ids);
    $q=$db->prepare('SELECT source_epoch,source_high_water,roster_sha256,payload_sha256,expected_hotels,state FROM hotel_price_minima_versions_v2 WHERE generation_sha256=?');
    $q->execute([$receipt]);$version=$q->fetch(PDO::FETCH_ASSOC);
    hpm2_reader_need(is_array($version)&&$version['state']==='ready'
        &&(int)$version['expected_hotels']===count($ids)
        &&hash_equals($version['roster_sha256'],hash('sha256',json_encode($ids,JSON_THROW_ON_ERROR))),
        'minima_version_not_ready');
    $q=$db->prepare('SELECT tourvisor_hotel_id,state,observation_id,record_id,price,snapshot_json FROM hotel_price_minima_items_v2 WHERE generation_sha256=? ORDER BY tourvisor_hotel_id');
    $q->execute([$receipt]);$rows=[];
    foreach($q->fetchAll(PDO::FETCH_ASSOC) as $row){
        $id=(int)$row['tourvisor_hotel_id'];hpm2_reader_need(!isset($rows[$id]),'duplicate_hotel');
        if(in_array($row['state'],['no_fresh_observation','unread'],true)){
            hpm2_reader_need($row['observation_id']===null&&$row['record_id']===null&&$row['price']===null&&$row['snapshot_json']===null,'corrupt_absence');
            $rows[$id]=[$row['state'],null,null,null,null];
        }else{
            hpm2_reader_need($row['state']==='offer'&&is_numeric($row['observation_id'])
                &&(int)$row['observation_id']<=(int)$version['source_high_water']
                &&hpm2_reader_digest((string)$row['record_id'])&&is_numeric($row['price'])&&is_string($row['snapshot_json']),
                'corrupt_minimum');
            $rows[$id]=['offer',(string)$row['observation_id'],$row['record_id'],number_format((float)$row['price'],2,'.',''),$row['snapshot_json']];
        }
    }
    hpm2_reader_need(array_keys($rows)===$ids
        &&hash_equals($version['payload_sha256'],hash('sha256',json_encode($rows,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR))),
        'minima_version_bytes_changed');
    return $rows;
}
