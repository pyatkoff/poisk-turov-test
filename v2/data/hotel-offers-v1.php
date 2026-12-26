<?php
declare(strict_types=1);

ini_set('display_errors','0');
umask(0077);
$cli = PHP_SAPI==='cli';
if (!$cli) {
    header('Cache-Control: private, no-store, max-age=0');
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    if (($_SERVER['REQUEST_METHOD']??'')!=='GET') {
        header('Allow: GET');
        http_response_code(405);
        exit('{"ok":false}');
    }
}
try {
    if ($cli && !in_array(array_slice($argv,1),[['--warm'],['--ready-shadow']],true)) exit(2);
    $base = $cli ? '/var/www/anytoour/data/www/anytoour.ru/data' : __DIR__;
    require_once $base.'/hotel-offers-core-v1.php';
    require_once $base.'/db-v1.php';
    if ($cli && array_slice($argv,1)===['--ready-shadow']) {
        require_once $base.'/hotel-offers-ready-v2.php';
        $result=hotel_ready_db(v2_data_db(),'telegram',time());
        $counts=['observed'=>0,'no_fresh_observation'=>0,'unread'=>0];
        foreach($result['items'] as $item)++$counts[$item['state']];
        echo 'HOTEL_OFFERS_READY_SHADOW '.json_encode(['generation'=>$result['readyGeneration'],'revision'=>$result['revision'],
            'maxRevision'=>$result['maxRevision'],'hotels'=>count($result['items']),'counts'=>$counts,
            'supplierRequests'=>0,'writes'=>0],JSON_THROW_ON_ERROR)."\n";
        exit(0);
    }
    if (!$cli) {
        try {
            if (array_keys($_GET)!==['ids'] || !is_string($_GET['ids'])) throw new InvalidArgumentException();
            hotel_offers_ids($_GET['ids'],hotel_offers_catalogue());
        } catch (InvalidArgumentException $invalid) {
            http_response_code(400);
            exit('{"ok":false}');
        }
    }
    $service = new HotelOffersProjection(new HotelOffersSource(v2_data_db()),'/var/www/anytoour/data/anytour-hotel-offers-v1');
    $result = $service->get($cli?'all':$_GET['ids'],$cli);
    if ($cli) {
        $n = count(array_filter(array_column($result['items'],'offers')));
        printf("HOTEL_OFFERS_READY total=%d priced=%d empty=%d\n",count($result['items']),$n,count($result['items'])-$n);
    } else {
        echo json_encode($result,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);
    }
} catch (Throwable $e) {
    if ($cli) exit(1);
    http_response_code(503);
    header('Retry-After: 2');
    echo '{"ok":false}';
}
