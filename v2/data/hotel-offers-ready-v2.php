<?php
declare(strict_types=1);
/** Read-only public-feed projection from one immutable READY table generation.
 * No raw observation ranking, cache rebuilding, publisher calls, supplier calls,
 * or extension of the stored offer lifetime. Existing per-hotel search is separate. */
function hotel_ready_need(bool $valid,string $reason):void{if(!$valid)throw new RuntimeException('hotel_ready_'.$reason);}
function hotel_ready_epoch(mixed $value):int{
    hotel_ready_need(is_string($value)&&strlen($value)===20,'timestamp');
    $t=strtotime($value);hotel_ready_need($t!==false&&gmdate('Y-m-d\TH:i:s\Z',$t)===$value,'timestamp');return $t;
}
function hotel_ready_load_expiry_projector():void{
    $p='/var/www/anytoour/data/hotel-price-minima-v2/hotel-price-expiry-projector.php';
    // Legacy generation remains usable if optional helper is unavailable; never raw-rank here.
    if(realpath($p)===$p&&!is_link($p)&&is_file($p)&&hash_file('sha256',$p)==='2153fb8df94fee7b3538192a926f377de98ce9fe4999d30e93fbcca924e546a4')require_once $p;
}
function hotel_ready_items(array $ids,array $rows,array $scope,int $now,array $head=[]):array{
    if(function_exists('hpf_rows'))$rows=hpf_rows($rows,$head,$now);
    $items=[];$unread=[];$keys=[];
    foreach($ids as $id){
        hotel_ready_need(is_int($id)&&$id>0&&isset($rows[$id])&&!isset($items[$id]),'roster');
        $r=$rows[$id];hotel_ready_need(is_array($r)&&count($r)===5,'row');
        $state=$r[0];$offers=[];
        if(in_array($state,['unread','no_fresh_observation'],true))hotel_ready_need(array_slice($r,1)===[null,null,null,null],'absence_payload');
        else{
            hotel_ready_need($state==='offer'&&is_string($r[4]),'state');
            // Corrupt/expired single rows are explicitly unknown, never fabricated empty.
            try{
                $snapshot=json_decode($r[4],true,64,JSON_THROW_ON_ERROR);$o=$snapshot['item']['offers'][0]??null;
                hotel_ready_need(is_array($o)&&($snapshot['item']['tourvisorHotelId']??null)===$id&&count($snapshot['item']['offers'])===1,'offer');
                $generated=hotel_ready_epoch($snapshot['generatedAt']??null);$expires=hotel_ready_epoch($o['expiresAt']??null);$age=$o['ageSecondsAtExport']??null;
                hotel_ready_need(is_int($age)&&$age>=0&&$age<129600&&$generated<=$now&&$expires>$now&&$expires-$generated<=min(900,129600-$age),'expired');
                $age+=$now-$generated;hotel_ready_need($age<129600,'expired');
                $identity=[];foreach(['tourvisorHotelId','tourId','searchId','observationId','departureId','countryId','departureDate','nights','adults','childrenCount','mealId','roomId','roomType','operatorId','price','fuelCharge','currency','observedAtRaw','source','priceKind'] as $field){hotel_ready_need(array_key_exists($field,$o),'identity');$identity[$field]=$o[$field];}
                hotel_ready_need(hash('sha256',json_encode($identity,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR))===($o['recordId']??null)&&$o['recordId']===$r[2]&&$o['observationId']===$r[1]&&number_format((float)$o['price'],2,'.','')===$r[3],'identity');
                foreach(['tourvisorHotelId'=>$id,'departureId'=>1,'adults'=>2,'childrenCount'=>0,'currency'=>'RUB','source'=>'scheduled_monitor','priceKind'=>'listing_observation','currentPriceVerified'=>false,'fullPackagePriceVerified'=>false,'fuelIncluded'=>null,'availabilityVerified'=>false] as $k=>$v)hotel_ready_need(array_key_exists($k,$o)&&$o[$k]===$v,'scope');
                hotel_ready_need(is_string($o['departureDate'])&&$o['departureDate']>=$scope['dateFrom']&&$o['departureDate']<=$scope['dateTo']&&is_int($o['nights'])&&$o['nights']>=5&&$o['nights']<=14&&in_array($o['mealId'],[2,3,4,5,7,9],true)&&is_string($o['roomType'])&&trim($o['roomType'])!==''&&is_string($o['tourId'])&&trim($o['tourId'])!=='','conditions');
                $o['ageSecondsAtExport']=$age;
                // Keep original absolute expiry, including the original source read cap.
                hotel_ready_need($expires-$now<=min(900,129600-$age),'expiry_changed');$offers=[$o];$state='observed';
            }catch(RuntimeException|JsonException|TypeError $e){$state='unread';}
        }
        if($state==='unread')$unread[]=$id;
        $items[$id]=['tourvisorHotelId'=>$id,'state'=>$state,'offers'=>$offers];
        $keys[]=[$id,$offers[0]['recordId']??null];
    }
    return ['items'=>array_values($items),'unreadIds'=>$unread,'revision'=>hash('sha256',json_encode([$scope['dateFrom'],$scope['dateTo'],$keys],JSON_THROW_ON_ERROR))];
}
function hotel_ready_projection(string $value,array $catalogue,array $readyIds,array $head,array $rows,int $now):array{
    hotel_ready_need(in_array($value,['all','telegram'],true),'scope');
    $max=$catalogue;$all=hotel_offers_telegram_catalogue($max);
    $sorted=$readyIds;sort($sorted,SORT_NUMERIC);hotel_ready_need($sorted===$all&&count($rows)===1589&&count(array_unique($readyIds))===1589,'catalogue');
    $id=$head['generation_sha256']??null;$epoch=(int)($head['source_epoch']??0);
    hotel_ready_need(($head['state']??null)==='ready'&&is_string($id)&&preg_match('/\A[a-f0-9]{64}\z/D',$id)===1&&(int)($head['expected_hotels']??0)===1589&&$epoch<=$now&&$epoch>$now-900&&hash_equals(hash('sha256',json_encode($sorted,JSON_THROW_ON_ERROR)),(string)($head['roster_sha256']??'')),'head');
    $ids=$value==='telegram'?$all:$max;$scope=hotel_offers_scope($now,$ids);$projection=hotel_ready_items($ids,$rows,$scope,$now,$head);
    $result=['ok'=>true,'format'=>'anytour-hotel-monitor-prices-v1','generatedAt'=>gmdate('Y-m-d\TH:i:s\Z',$now),'scope'=>$scope,'identityNamespace'=>'tourvisor','source'=>'scheduled_monitor','observationWindowHours'=>36,'timeBasis'=>'database-relative; stored observation timezone is not asserted','supplierRequests'=>0,'writes'=>0,'items'=>$projection['items'],'missingSemantics'=>'unknown_not_no_tours','automaticDispatch'=>false,'catalogueVersion'=>$value==='telegram'?'hotel-1589-v1':'hotel-1330-v1','revision'=>$projection['revision'],'readyGeneration'=>$id,'unreadIds'=>$projection['unreadIds']];
    if($value==='telegram')$result['maxRevision']=hotel_ready_items($max,$rows,hotel_offers_scope($now,$max),$now,$head)['revision'];
    return $result;
}
function hotel_ready_db(PDO $db,string $value,int $now):array{
    $root='/var/www/anytoour/data/hotel-price-minima-v2';$store=$root.'/hotel-price-minima-reader-v2.php';$roster=$root.'/hotel-price-minima-roster-v2.json';
    foreach([$store=>'2decd30b4ea2721f03418a85b91fa501f6d4f60a5c45522c558ad54cfb7af430',$roster=>'62e200142dec6418bcbe665d6255c44e90019d2d7bdf13ab441742bbed143b4a'] as $file=>$sha)hotel_ready_need(realpath($file)===$file&&!is_link($file)&&is_file($file)&&hash_file('sha256',$file)===$sha,'private_source');
    require_once $store;hotel_ready_load_expiry_projector();$ids=json_decode(file_get_contents($roster),true,8,JSON_THROW_ON_ERROR)['all'];
    // Pin exactly once; a later commit of head cannot mix generations.
    $head=$db->query('SELECT v.generation_sha256,v.source_epoch,v.source_high_water,v.roster_sha256,v.expected_hotels,v.state FROM hotel_price_minima_head_v2 h JOIN hotel_price_minima_versions_v2 v ON h.generation_sha256=v.generation_sha256 WHERE h.singleton=1')->fetch(PDO::FETCH_ASSOC);
    hotel_ready_need(is_array($head),'unavailable');$rows=hpm2_reader_read_ready($db,$head['generation_sha256'],$ids);
    return hotel_ready_projection($value,hotel_offers_catalogue(),$ids,$head,$rows,$now);
}

/** Fixed feed scopes only; never let a request choose arbitrary database work. */
function hotel_ready_request(array $query):string{
    if(array_keys($query)!==['ids']||!is_string($query['ids'])||!in_array($query['ids'],['all','telegram'],true))
        throw new InvalidArgumentException('scope');
    return $query['ids'];
}
