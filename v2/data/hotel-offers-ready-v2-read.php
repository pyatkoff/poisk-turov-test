<?php
declare(strict_types=1);
// Fixed read-only mass feed source. Existing per-hotel search endpoint remains separate.
ini_set('display_errors','0');umask(0077);
if(PHP_SAPI==='cli'){http_response_code(404);exit;}
header('Cache-Control: private, no-store, max-age=0');
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
if(($_SERVER['REQUEST_METHOD']??'')!=='GET'){header('Allow: GET');http_response_code(405);exit('{"ok":false}');}
try{
    require_once __DIR__.'/hotel-offers-ready-v2.php';
    try{$scope=hotel_ready_request($_GET);}catch(InvalidArgumentException){http_response_code(400);exit('{"ok":false}');}
    require_once __DIR__.'/hotel-offers-core-v1.php';
    require_once __DIR__.'/db-v1.php';
    $result=hotel_ready_db(v2_data_db(),$scope,time());
    echo json_encode($result,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);
}catch(Throwable){http_response_code(503);header('Retry-After: 2');echo '{"ok":false}';}
