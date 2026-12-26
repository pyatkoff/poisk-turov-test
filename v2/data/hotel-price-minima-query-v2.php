<?php
declare(strict_types=1);
require_once __DIR__.'/hotel-monitor-prices-v1.php';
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
