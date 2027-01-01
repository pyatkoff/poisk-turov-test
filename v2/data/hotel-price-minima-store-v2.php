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
function hpm2_ranked_offer_expiry(array $offer,int $hotelId,float $lastPrice):?int {
    if(($offer['tourvisorHotelId']??null)!==$hotelId
        || !is_string($offer['roomType']??null)||trim($offer['roomType'])===''
        || !is_numeric($offer['price']??null)||!is_finite((float)$offer['price'])
        || (float)$offer['price']<=0.0||(float)$offer['price']<$lastPrice
        || !is_string($offer['recordId']??null)||!hpm2_digest($offer['recordId'])
        || !is_string($offer['observationId']??null)||preg_match('/\A[1-9][0-9]{0,18}\z/D',$offer['observationId'])!==1
        || !is_string($offer['expiresAt']??null)||preg_match('/\A[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z\z/D',$offer['expiresAt'])!==1)return null;
    $expires=strtotime($offer['expiresAt']);
    return $expires!==false&&gmdate('Y-m-d\TH:i:s\Z',$expires)===$offer['expiresAt']?$expires:null;
}
function hpm2_select_unexpired_minimum(array $offers,int $hotelId,int $now):?array {
    if(!array_is_list($offers)||count($offers)>3)return null;
    $lastPrice=0.0;
    foreach($offers as $offer){
        if(!is_array($offer))return null;
        $expires=hpm2_ranked_offer_expiry($offer,$hotelId,$lastPrice);
        if($expires===null)return null;
        $lastPrice=(float)$offer['price'];
        if($expires>$now)return $offer;
    }
    return null;
}
/** Retry only a positively validated, nonempty prefix with every member
 * expired. A malformed record is unknown, not authority to replace it. */
function hpm2_ranked_prefix_expired(array $offers,int $hotelId,int $now):bool {
    if(!array_is_list($offers)||!$offers||count($offers)>3)return false;
    $lastPrice=0.0;
    foreach($offers as $offer){
        if(!is_array($offer))return false;
        $expires=hpm2_ranked_offer_expiry($offer,$hotelId,$lastPrice);
        if($expires===null||$expires>$now)return false;
        $lastPrice=(float)$offer['price'];
    }
    return true;
}
/** Same source upper epoch and immutable high-water. A later lower freshness
 * cutoff excludes expired saved rows before ranking; never renew an old row. */
function hpm2_recovery_args(array $scope,int $epoch,int $highest,int $freshEpoch):array {
    hpm2_need($freshEpoch>=$epoch&&$freshEpoch<=time(),'recovery_clock');
    $args=hpm2_receipt_offer_args($scope,$epoch,$highest);
    $lower=count($scope['tourvisorHotelIds'])+3;
    hpm2_need(count($args)===$lower+3&&$args[$lower]===$epoch&&$args[$lower+1]===$epoch&&$args[$lower+2]===$highest,'recovery_bounds');
    $args[$lower]=$freshEpoch;
    return $args;
}
/** Short, connection-local timeout only for the additional recovery read.
 * Existing source transaction and its original bounds remain unchanged. */
function hpm2_recovery_read(PDO $db,array $scope,int $epoch,int $highest,int $started,bool $expiredPrefix=true):array {
    $version=(string)$db->query('SELECT VERSION()')->fetchColumn();
    $maria=stripos($version,'MariaDB')!==false;
    $key=$maria?'max_statement_time':'max_execution_time';
    $prior=$db->query('SELECT @@SESSION.'.$key)->fetchColumn();
    hpm2_need(is_numeric($prior)&&(float)$prior>=0.0&&is_finite((float)$prior),'recovery_timeout_state');
    $limit=$maria?6.0:6000;
    $short=(float)$prior>0?min((float)$prior,$limit):$limit;
    $format=static fn($v)=>$maria?number_format((float)$v,6,'.',''):(string)(int)$v;
    $db->exec('SET SESSION '.$key.'='.$format($short));
    try{
        $stmt=$db->prepare(hpm2_receipt_offer_sql(count($scope['tourvisorHotelIds'])));
        $args=$expiredPrefix?hpm2_recovery_args($scope,$epoch,$highest,$started):hpm2_receipt_offer_args($scope,$epoch,$highest);
        hpm2_need($stmt->execute($args),'retry_read_failed');
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }finally{$db->exec('SET SESSION '.$key.'='.$format($prior));}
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
    $entries=[];$ranked=[];$telemetry=['groups'=>0,'group_failures'=>[],'max_group_ms'=>0,'total_group_ms'=>0,'expired_rank1_recovered'=>0,'expired_prefix_attempted'=>0,'expired_prefix_recovered'=>0,'expired_prefix_no_fresh'=>0,'expired_prefix_read_failures'=>0,'expired_prefix_remaining'=>0];
    // Rank independently per hotel. Limit the working set for window sorts.
    // Retry only inside the same snapshot, using the original receipt bounds.
    $pending=array_chunk($ids,25);
    $budget=20;$until=null;
    $telemetry+=['retry_reads'=>0,'retry_recovered'=>0];
    $initial=count($pending);
    for($i=0;$i<count($pending);++$i){
        $group=$pending[$i];
        $retry=$i>=$initial;
        if($retry){
            hpm2_need($db->inTransaction(),'source_snapshot_lost');
            $until??=hrtime(true)+24000000000;
            if(hrtime(true)>=$until)break;
            ++$telemetry['retry_reads'];
        }
        $clock=hrtime(true);$telemetry['groups']++;
        try {
            $query=['tourvisorHotelIds'=>$group,'departureId'=>1,'dateFrom'=>$from,'dateTo'=>$to];
            $scope=v2_hmp_request($query,$day);
            $started=time();
            if($retry){
                $rows=hpm2_recovery_read($db,$scope,$epoch,$highest,$started,false);
            }else{
                $stmt=$db->prepare(hpm2_receipt_offer_sql(count($group)));
                hpm2_need($stmt->execute(hpm2_receipt_offer_args($scope,$epoch,$highest)),'source_read_failed');
                $rows=$stmt->fetchAll(PDO::FETCH_ASSOC);
            }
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
            if($retry)$telemetry['retry_recovered']+=count($group);
        }catch(Throwable $e){
            // A full filesystem or lost snapshot is not a new price generation.
            $driver=$e instanceof PDOException?(int)($e->errorInfo[1]??0):0;
            if(in_array($driver,[1021,1114,2006,2013],true))throw $e;
            hpm2_need($db->inTransaction(),'source_snapshot_lost');
            foreach($group as $id){unset($ranked[$id]);$entries[$id]=['state'=>'unread'];}
            $reason=in_array($e->getMessage(),['price_statement_clock_outside_read','price_statement_clock_mismatch','source_hotel_missing','duplicate_source_hotel'],true)?$e->getMessage():($e instanceof PDOException?'database_read_failed':'source_payload_failed');
            $telemetry['group_failures'][$reason]=($telemetry['group_failures'][$reason]??0)+1;
            if(count($group)>1 && $budget>0){
                foreach(array_chunk($group,count($group)>5?5:1) as $part){
                    if(!$budget)break;
                    $pending[]=$part;
                    --$budget;
                }
            }
        }finally{
            $ms=(int)round((hrtime(true)-$clock)/1000000);
            $telemetry['max_group_ms']=max($telemetry['max_group_ms'],$ms);
            $telemetry['total_group_ms']+=$ms;
        }
    }
    // Recover a fully expired valid prefix by re-ranking the same immutable
    // snapshot at the later freshness cutoff, not by accepting an old price.
    // Max 32 hotels, at most four bounded eight-hotel reads; no global hold.
    $retried=[];$recovered=[];$retryBudget=32;$retryDeadline=microtime(true)+30;
    for($round=0;$round<2 && $retryBudget>0 && microtime(true)<$retryDeadline;$round++){
        $freshEpoch=time();$expired=[];
        foreach($ranked as $id=>$row){
            if(isset($retried[$id]))continue;
            $offers=$row['item']['offers']??null;
            if(is_array($offers)&&hpm2_ranked_prefix_expired($offers,$id,$freshEpoch))$expired[]=$id;
        }
        if(!$expired)break;
        foreach(array_chunk(array_slice($expired,0,$retryBudget),8) as $group){
            if(microtime(true)>=$retryDeadline)break;
            $retryBudget-=count($group);$telemetry['expired_prefix_attempted']+=count($group);
            foreach($group as $id)$retried[$id]=true;
            try{
                $query=['tourvisorHotelIds'=>$group,'departureId'=>1,'dateFrom'=>$from,'dateTo'=>$to];
                $scope=v2_hmp_request($query,$day);
                $started=time();$rows=hpm2_recovery_read($db,$scope,$epoch,$highest,$started);
                $payload=hpm2_statement_payload($scope,$rows,$dbNow,$started,time());
                $byHotel=[];foreach($payload['items'] as $item){$id=$item['tourvisorHotelId'];hpm2_need(!isset($byHotel[$id]),'duplicate_source_hotel');$byHotel[$id]=$item;}
                unset($payload['items'],$payload['ok']);
                $payload['sourceUrl']='https://anytoour.ru/data/hotel-monitor-prices-read-v1.php?'.http_build_query($query,'','&',PHP_QUERY_RFC3986);
                // Stage the entire bounded group before accepting any result.
                $replacement=[];$noFresh=[];
                foreach($group as $id){$item=$byHotel[$id]??null;hpm2_need(is_array($item),'source_hotel_missing');
                    if($item['state']==='no_fresh_observation'){$noFresh[]=$id;continue;}
                    unset($item['coverage'],$item['diagnostic']);$replacement[$id]=['payload'=>$payload,'item'=>$item];}
                foreach($noFresh as $id){unset($ranked[$id]);$entries[$id]=['state'=>'no_fresh_observation'];$telemetry['expired_prefix_no_fresh']++;}
                foreach($replacement as $id=>$row){$ranked[$id]=$row;$recovered[$id]=true;}
            }catch(Throwable $e){$telemetry['expired_prefix_read_failures']+=count($group);}
        }
    }
    // Final common decision clock after all reads. Preserve unknown if the
    // bounded recovery is exhausted, invalid or a new expiry crosses again.
    $decisionTime=time();
    foreach($ranked as $id=>$row){
        $item=$row['item'];$offers=$item['offers']??null;
        $offer=is_array($offers)?hpm2_select_unexpired_minimum($offers,$id,$decisionTime):null;
        if($offer===null){$entries[$id]=['state'=>'unread'];if(is_array($offers)&&hpm2_ranked_prefix_expired($offers,$id,$decisionTime))$telemetry['expired_prefix_remaining']++;continue;}
        if(isset($recovered[$id]))$telemetry['expired_prefix_recovered']++;
        if($offer['recordId']!==($offers[0]['recordId']??null))$telemetry['expired_rank1_recovered']++;
        $item['offers']=[$offer];
        $entries[$id]=['snapshot'=>$row['payload']+['item'=>$item],
            'minimum'=>['tourvisor_hotel_id'=>$id,'record_id'=>$offer['recordId'],'price'=>$offer['price']]];
    }
    // The optional expiry package is installed reader-first; a missing or mismatched helper cannot stall the normal 5-minute build.
    $frontierPins=['hotel-price-expiry-projector.php'=>'2153fb8df94fee7b3538192a926f377de98ce9fe4999d30e93fbcca924e546a4','hotel-price-expiry-builder.php'=>'abdb471de573080a8b767d69ee7e6d76b4600e88c47a58b138a71ea2445196b9','price-frontier-query.php'=>'a5320131961ab132b87eabd042893834e5783316159161f2e3c36ee9ecefe5a8'];
    $frontierReady=true;foreach($frontierPins as $file=>$digest){$path=__DIR__.'/'.$file;if(realpath($path)!==$path||is_link($path)||!is_file($path)||hash_file('sha256',$path)!==$digest){$frontierReady=false;break;}}
    if($frontierReady){require_once __DIR__.'/hotel-price-expiry-builder.php';$frontierMetrics=[];$entries=hpf_attach_bounded($db,$entries,$epoch,$highest,$frontierMetrics);$telemetry['expiry_frontier']=$frontierMetrics;}else $telemetry['expiry_frontier']=['package_ready'=>false];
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
