<?php
declare(strict_types=1);
$hpmSource=__DIR__.'/hotel-monitor-prices-v1.php';
if(__DIR__==='/var/www/anytoour/data/hotel-price-minima-v2'){
    $hpmSource='/var/www/anytoour/data/www/anytoour.ru/data/hotel-monitor-prices-v1.php';
    if(realpath($hpmSource)!==$hpmSource||is_link($hpmSource)||!is_file($hpmSource)
        ||hash_file('sha256',$hpmSource)!=='d5d4734d997711ba0e98b530116aa8efee98efef8d9a21b963824f9f3702e9a9')
        throw new RuntimeException('receipt_query_dependency_changed');
}
require_once $hpmSource;
unset($hpmSource);
/** Independent private calculation query. Preserve the existing reader bytes
 * and its publication/offer-cache consumers. Add only a strict receipt cutoff
 * to the exact established eligibility expression, fail closed on drift.
 */
function hpm2_receipt_offer_sql(int $count):string {
    $source=v2_hmp_offer_sql($count);
    $prior="o.observed_at>DATE_SUB(NOW(),INTERVAL 36 HOUR) AND o.observed_at<=NOW()";
    $bound="o.observed_at>DATE_SUB(FROM_UNIXTIME(?),INTERVAL 36 HOUR) AND o.observed_at<=FROM_UNIXTIME(?) AND o.id<=?";
    if(substr_count($source,$prior)!==1 || substr_count($source,'?')!==$count+3)
        throw new RuntimeException('receipt_query_contract_changed');
    return str_replace($prior,$bound,$source);
}
function hpm2_receipt_offer_args(array $scope,int $finishedEpoch,int $highWater):array {
    if($finishedEpoch<1 || $highWater<1 || $finishedEpoch>time())
        throw new InvalidArgumentException('Invalid native receipt observation cutoff');
    return [...$scope['tourvisorHotelIds'],$scope['departureId'],$scope['dateFrom'],$scope['dateTo'],
        $finishedEpoch,$finishedEpoch,$highWater];
}
