<?php
declare(strict_types=1);
// Fixed one-active-hotel reader; GET only. The existing all and Telegram endpoints stay unchanged.
ini_set('display_errors','0');umask(0077);
if(PHP_SAPI==='cli'){http_response_code(404);exit;}
header('Cache-Control: private, no-store, max-age=0');
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
if(($_SERVER['REQUEST_METHOD']??'')!=='GET'){header('Allow: GET');http_response_code(405);exit('{"ok":false}');}
try{
    require_once __DIR__.'/hotel-offers-ready-single-v1.php';
    try{$id=hotel_ready_single_request($_GET);}catch(InvalidArgumentException){http_response_code(400);exit('{"ok":false}');}
    require_once __DIR__.'/db-v1.php';
    echo json_encode(hotel_ready_single_db(v2_data_db(),$id,time()),JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);
}catch(Throwable){http_response_code(503);header('Retry-After: 2');echo '{"ok":false}';}
