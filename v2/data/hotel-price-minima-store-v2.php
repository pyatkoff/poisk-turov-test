<?php
declare(strict_types=1);
/** Persist one independently validated cheapest saved offer per hotel and
 * atomically publish a complete immutable version. This has no supplier,
 * post, XML, scheduler, or publisher calls. Caller supplies trusted receipt
 * bounds and the canonical roster; missing/unread rows are never invented.
 */
function hpm2_need(bool $condition,string $message):void {
    if (!$condition) throw new RuntimeException($message);
}
function hpm2_digest(string $value):bool {
    return preg_match('/\A[a-f0-9]{64}\z/D',$value)===1;
}
function hpm2_roster(array $ids):array {
    hpm2_need(array_is_list($ids)&&count($ids)>0&&count($ids)<=2000,'bad_roster');
    foreach($ids as $id)hpm2_need(is_int($id)&&$id>0,'bad_hotel_id');
    sort($ids,SORT_NUMERIC);
    hpm2_need(count($ids)===count(array_unique($ids)),'duplicate_hotel');
    return $ids;
}
function hpm2_rows(array $ids,array $entries,int $highest):array {
    hpm2_need(count($entries)===count($ids)&&$highest>0,'incomplete_materialization');
    $rows=[];
    foreach($ids as $id){
        hpm2_need(array_key_exists($id,$entries)&&is_array($entries[$id]),'unread_hotel');
        $entry=$entries[$id];
        if(in_array($entry['state']??null,['no_fresh_observation','unread'],true)){
            hpm2_need(array_keys($entry)===['state'],'unknown_absence');
            $rows[$id]=[$entry['state'],null,null,null,null];
            continue;
        }
        $minimum=$entry['minimum']??null; $snapshot=$entry['snapshot']??null;
        $offer=$snapshot['item']['offers'][0]??null;
        hpm2_need(is_array($minimum)&&is_array($snapshot)&&is_array($offer)
            && ($snapshot['item']['tourvisorHotelId']??0)===$id
            && count($snapshot['item']['offers'])===1
            && ($minimum['tourvisor_hotel_id']??0)===$id
            && ($offer['tourvisorHotelId']??0)===$id
            && hpm2_digest((string)($minimum['record_id']??''))
            && ($minimum['record_id']??null)===($offer['recordId']??null)
            && ($minimum['price']??null)===($offer['price']??null)
            && is_numeric($minimum['price'])&&$minimum['price']>0
            && is_string($offer['observationId']??null)
            && preg_match('/\A[1-9][0-9]{0,18}\z/D',$offer['observationId'])===1
            && (string)(int)$offer['observationId']===$offer['observationId']
            && (int)$offer['observationId']<=$highest,'bad_minimum_identity');
        $rows[$id]=['offer',$offer['observationId'],$minimum['record_id'],
            number_format((float)$minimum['price'],2,'.',''),
            json_encode($snapshot,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR)];
    }
    return $rows;
}
/** Uses InnoDB and the singleton row lock only; no collector/publisher lock. */
function hpm2_commit(PDO $db,string $receipt,int $epoch,int $highest,array $ids,array $entries):array {
    hpm2_need(hpm2_digest($receipt)&&$epoch>0&&$epoch<=time(),'bad_receipt_identity');
    $ids=hpm2_roster($ids);
    $rows=hpm2_rows($ids,$entries,$highest);
    $roster=hash('sha256',json_encode($ids,JSON_THROW_ON_ERROR));
    $offered=count(array_filter($rows,fn($row)=>$row[0]==='offer'));
    $unread=count(array_filter($rows,fn($row)=>$row[0]==='unread'));
    hpm2_need($unread<count($ids),'no_usable_source');
    $payload=hash('sha256',json_encode($rows,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR));
    $db->beginTransaction();
    try {
        $head=$db->query('SELECT generation_sha256 FROM hotel_price_minima_head_v2 WHERE singleton=1 FOR UPDATE')->fetch(PDO::FETCH_ASSOC);
        hpm2_need(is_array($head),'missing_head');
        $q=$db->prepare('SELECT source_epoch,source_high_water FROM hotel_price_minima_versions_v2 WHERE generation_sha256=?');
        if($head['generation_sha256']!==null){
            $q->execute([$head['generation_sha256']]);$old=$q->fetch(PDO::FETCH_ASSOC);
            hpm2_need(is_array($old),'bad_head');
            if((int)$old['source_epoch']===$epoch && (int)$old['source_high_water']===$highest)
                hpm2_need($head['generation_sha256']===$receipt,'same_bound_different_generation');
            if((int)$old['source_epoch']>$epoch || (int)$old['source_high_water']>$highest){
                $db->rollBack();return ['state'=>'superseded'];
            }
        }
        $q=$db->prepare('SELECT state,roster_sha256,source_epoch,source_high_water,payload_sha256 FROM hotel_price_minima_versions_v2 WHERE generation_sha256=?');
        $q->execute([$receipt]);$existing=$q->fetch(PDO::FETCH_ASSOC);
        if($existing){
            hpm2_need($existing['state']==='ready'&&$existing['roster_sha256']===$roster
                &&(int)$existing['source_epoch']===$epoch&&(int)$existing['source_high_water']===$highest
                &&$existing['payload_sha256']===$payload,
                'generation_reuse_changed');
            $db->rollBack();return ['state'=>'already_ready'];
        }
        $insert=$db->prepare("INSERT INTO hotel_price_minima_versions_v2(generation_sha256,source_epoch,source_high_water,roster_sha256,expected_hotels,payload_sha256,state) VALUES(?,?,?,?,?,?,'building')");
        $insert->execute([$receipt,$epoch,$highest,$roster,count($ids),$payload]);
        $item=$db->prepare('INSERT INTO hotel_price_minima_items_v2(generation_sha256,tourvisor_hotel_id,state,observation_id,record_id,price,snapshot_json) VALUES(?,?,?,?,?,?,?)');
        foreach($rows as $id=>$row)$item->execute([$receipt,$id,...$row]);
        $q=$db->prepare('SELECT COUNT(*) FROM hotel_price_minima_items_v2 WHERE generation_sha256=?');
        $q->execute([$receipt]);hpm2_need((int)$q->fetchColumn()===count($ids),'incomplete_version');
        $ready=$db->prepare("UPDATE hotel_price_minima_versions_v2 SET state='ready',offered=?,no_fresh=?,unread=? WHERE generation_sha256=? AND state='building'");
        $ready->execute([$offered,count($ids)-$offered-$unread,$unread,$receipt]);
        hpm2_need($ready->rowCount()===1,'ready_state_refused');
        $switch=$db->prepare('UPDATE hotel_price_minima_head_v2 SET generation_sha256=? WHERE singleton=1');
        $switch->execute([$receipt]);hpm2_need($switch->rowCount()===1,'head_switch_refused');
        $db->commit();
        return ['state'=>'ready','generation'=>$receipt,'hotels'=>count($ids),'offered'=>$offered,'no_fresh'=>count($ids)-$offered-$unread,'unread'=>$unread];
    }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}

/** Publisher pins a READY receipt, never the moving current pointer. Existing
 * prices' expiry and provider-operation checks must still run at edit time.
 * This performs no data updates and takes neither collector nor writer lock.
 */
function hpm2_read_ready(PDO $db,string $receipt,array $ids):array {
    hpm2_need(hpm2_digest($receipt),'bad_receipt_identity');
    $ids=hpm2_roster($ids);
    $q=$db->prepare('SELECT source_epoch,source_high_water,roster_sha256,payload_sha256,expected_hotels,state FROM hotel_price_minima_versions_v2 WHERE generation_sha256=?');
    $q->execute([$receipt]);$version=$q->fetch(PDO::FETCH_ASSOC);
    hpm2_need(is_array($version)&&$version['state']==='ready'
        &&(int)$version['expected_hotels']===count($ids)
        &&hash_equals($version['roster_sha256'],hash('sha256',json_encode($ids,JSON_THROW_ON_ERROR))),
        'minima_version_not_ready');
    $q=$db->prepare('SELECT tourvisor_hotel_id,state,observation_id,record_id,price,snapshot_json FROM hotel_price_minima_items_v2 WHERE generation_sha256=? ORDER BY tourvisor_hotel_id');
    $q->execute([$receipt]);$rows=[];
    foreach($q->fetchAll(PDO::FETCH_ASSOC) as $row){
        $id=(int)$row['tourvisor_hotel_id'];hpm2_need(!isset($rows[$id]),'duplicate_hotel');
        if(in_array($row['state'],['no_fresh_observation','unread'],true)){
            hpm2_need($row['observation_id']===null&&$row['record_id']===null&&$row['price']===null&&$row['snapshot_json']===null,'corrupt_absence');
            $rows[$id]=[$row['state'],null,null,null,null];
        }else{
            hpm2_need($row['state']==='offer'&&is_numeric($row['observation_id'])
                &&(int)$row['observation_id']<=(int)$version['source_high_water']
                &&hpm2_digest((string)$row['record_id'])&&is_numeric($row['price'])&&is_string($row['snapshot_json']),
                'corrupt_minimum');
            $rows[$id]=['offer',(string)$row['observation_id'],$row['record_id'],number_format((float)$row['price'],2,'.',''),$row['snapshot_json']];
        }
    }
    hpm2_need(array_keys($rows)===$ids
        &&hash_equals($version['payload_sha256'],hash('sha256',json_encode($rows,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR))),
        'minima_version_bytes_changed');
    return $rows;
}

/** One saved source read per bounded group. The formatter and SQL eligibility
 * are the current source contract. Errors isolate only the affected group;
 * no old price or no_fresh state is fabricated. No publication or journal read.
 */
function hpm2_statement_payload(array $scope,array $rows,string $dbNow,int $started,int $finished):array {
    // The old payload's implicit 12-second cap covers a subprocess transport.
    // Here the SQL statement is local, with explicit start, finish, and DB clock.
    // Do not renew the observation or extend its original export expiry.
    $generated=v2_hmp_statement_time($rows,$started,$finished);
    return v2_hmp_payload($scope,$rows,[],$dbNow,$generated,true);
}
/** Ranked snapshot is complete for the prefix returned by the source. Pick
 * the cheapest still-fresh member; skip only a proven expiry, never malformed
 * records or a price whose original expiry would have to be extended. */
function hpm2_select_unexpired_minimum(array $offers,int $hotelId,int $now):?array {
    if(!array_is_list($offers)||count($offers)>3)return null;
    $lastPrice=0.0;
    foreach($offers as $offer){
        if(!is_array($offer)||($offer['tourvisorHotelId']??null)!==$hotelId
            || !is_string($offer['roomType']??null)||trim($offer['roomType'])===''
            || !is_numeric($offer['price']??null)||!is_finite((float)$offer['price'])
            || (float)$offer['price']<=0.0||(float)$offer['price']<$lastPrice
            || !is_string($offer['recordId']??null)||!hpm2_digest($offer['recordId'])
            || !is_string($offer['observationId']??null)||preg_match('/\\A[1-9][0-9]{0,18}\\z/D',$offer['observationId'])!==1
            || !is_string($offer['expiresAt']??null)||preg_match('/\\A[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z\\z/D',$offer['expiresAt'])!==1)return null;
        $expires=strtotime($offer['expiresAt']);
        if($expires===false||gmdate('Y-m-d\\TH:i:s\\Z',$expires)!==$offer['expiresAt'])return null;
        $lastPrice=(float)$offer['price'];
        if($expires>$now)return $offer;
    }
    return null;
}
function hpm2_build_entries(PDO $db,array $ids,int $epoch,int $highest,?array &$telemetry=null):array {
    require_once __DIR__.'/hotel-price-minima-query-v2.php';
    $ids=hpm2_roster($ids);
    hpm2_need($epoch>0&&$epoch<=time()&&$highest>0,'bad_source_bounds');
    $dbNow=(string)$db->query('SELECT NOW()')->fetchColumn();
    $day=substr($dbNow,0,10);
    $d=new DateTimeImmutable($day,new DateTimeZone('UTC'));
    $from=$d->modify('+1 day')->format('Y-m-d');
    $to=$d->modify('first day of this month')->modify('+12 months')->modify('-1 day')->format('Y-m-d');
    $entries=[];$ranked=[];$telemetry=['groups'=>0,'group_failures'=>[],'max_group_ms'=>0,'total_group_ms'=>0,'expired_rank1_recovered'=>0];
    foreach(array_chunk($ids,100) as $group){
        $clock=hrtime(true);$telemetry['groups']++;
        try {
            $query=['tourvisorHotelIds'=>$group,'departureId'=>1,'dateFrom'=>$from,'dateTo'=>$to];
            $scope=v2_hmp_request($query,$day);
            $started=time();
            $stmt=$db->prepare(hpm2_receipt_offer_sql(count($group)));
            $stmt->execute(hpm2_receipt_offer_args($scope,$epoch,$highest));
            $rows=$stmt->fetchAll(PDO::FETCH_ASSOC);
            $payload=hpm2_statement_payload($scope,$rows,$dbNow,$started,time());
            $byHotel=[];
            foreach($payload['items'] as $item){$id=$item['tourvisorHotelId'];hpm2_need(!isset($byHotel[$id]),'duplicate_source_hotel');$byHotel[$id]=$item;}
            unset($payload['items'],$payload['ok']);
            $payload['sourceUrl']='https://anytoour.ru/data/hotel-monitor-prices-read-v1.php?'.http_build_query($query,'','&',PHP_QUERY_RFC3986);
            foreach($group as $id){
                $item=$byHotel[$id]??null;
                hpm2_need(is_array($item),'source_hotel_missing');
                if($item['state']==='no_fresh_observation'){
                    $entries[$id]=['state'=>'no_fresh_observation'];continue;
                }
                unset($item['coverage'],$item['diagnostic']);
                $ranked[$id]=['payload'=>$payload,'item'=>$item];
            }
        }catch(Throwable $e){
            foreach($group as $id){unset($ranked[$id]);$entries[$id]=['state'=>'unread'];}
            $reason=in_array($e->getMessage(),['price_statement_clock_outside_read','price_statement_clock_mismatch','source_hotel_missing','duplicate_source_hotel'],true)?$e->getMessage():($e instanceof PDOException?'database_read_failed':'source_payload_failed');
            $telemetry['group_failures'][$reason]=($telemetry['group_failures'][$reason]??0)+1;
        }finally{
            $ms=(int)round((hrtime(true)-$clock)/1000000);
            $telemetry['max_group_ms']=max($telemetry['max_group_ms'],$ms);
            $telemetry['total_group_ms']+=$ms;
        }
    }
    // Select at one final clock after all bounded reads, not at their separate
    // finish times. A 36-hour expiry crossing during the build may invalidate a
    // rank-1 record without invalidating the next saved, ranked observation.
    // The exported snapshot still contains exactly one original record.
    $decisionTime=time();
    foreach($ranked as $id=>$row){
        $item=$row['item'];$offers=$item['offers']??null;
        $offer=is_array($offers)?hpm2_select_unexpired_minimum($offers,$id,$decisionTime):null;
        if($offer===null){$entries[$id]=['state'=>'unread'];continue;}
        if($offer['recordId']!==($offers[0]['recordId']??null))$telemetry['expired_rank1_recovered']++;
        $item['offers']=[$offer];
        $entries[$id]=['snapshot'=>$row['payload']+['item'=>$item],
            'minimum'=>['tourvisor_hotel_id'=>$id,'record_id'=>$offer['recordId'],'price'=>$offer['price']]];
    }
    return $entries;
}

/** Calculate from one read-only InnoDB snapshot independently of the collector.
 * No collector receipt, publisher journal or shared advisory lock is needed.
 * New supplier writes after the snapshot begin cannot change this generation.
 */
function hpm2_materialize_current(PDO $reader,PDO $writer,array $ids):array {
    hpm2_need(!$reader->inTransaction()&&!$writer->inTransaction(),'nested_transaction_refused');
    $ids=hpm2_roster($ids);
    $reader->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    $reader->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    try {
        $bounds=$reader->query('SELECT UNIX_TIMESTAMP() AS epoch,COALESCE(MAX(id),0) AS high_water FROM tour_price_observations')->fetch(PDO::FETCH_ASSOC);
        hpm2_need(is_array($bounds)&&(int)$bounds['epoch']>0&&(int)$bounds['high_water']>0,'source_snapshot_bound_missing');
        $epoch=(int)$bounds['epoch'];$highest=(int)$bounds['high_water'];
        $metrics=[];
        $entries=hpm2_build_entries($reader,$ids,$epoch,$highest,$metrics);
        $reader->commit();
    }catch(Throwable $e){if($reader->inTransaction())$reader->rollBack();throw $e;}
    $rows=hpm2_rows($ids,$entries,$highest);
    $generation=hash('sha256',json_encode(['contract'=>'hotel-price-minima-v2','epoch'=>$epoch,'high_water'=>$highest,
        'roster'=>$ids,'rows'=>$rows],JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR));
    return hpm2_commit($writer,$generation,$epoch,$highest,$ids,$entries)+['read_metrics'=>$metrics];
}
