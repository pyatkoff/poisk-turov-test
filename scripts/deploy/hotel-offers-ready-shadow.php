<?php
declare(strict_types=1);
// Private CLI-only shadow check. Current public offer endpoint is unchanged.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
if(array_slice($argv,1)!==['--ready-shadow'])exit(2);
ini_set('display_errors','0');umask(0077);
try{
    $base='/var/www/anytoour/data/www/anytoour.ru/data';
    require_once $base.'/hotel-offers-core-v1.php';
    require_once $base.'/db-v1.php';
    require_once $base.'/hotel-offers-ready-v2.php';
    $result=hotel_ready_db(v2_data_db(),'telegram',time());
    $counts=['observed'=>0,'no_fresh_observation'=>0,'unread'=>0];
    foreach($result['items'] as $item)++$counts[$item['state']];
    echo 'HOTEL_OFFERS_READY_SHADOW '.json_encode(['generation'=>$result['readyGeneration'],'revision'=>$result['revision'],
      'maxRevision'=>$result['maxRevision'],'hotels'=>count($result['items']),'counts'=>$counts,'supplierRequests'=>0,'writes'=>0],JSON_THROW_ON_ERROR)."\n";
}catch(Throwable){exit(2);}
