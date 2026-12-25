<?php
/** Draft price event classifier, deliberately not a source of quotes or
 * supplier-cause claims. All evidence is exact segment, dated observations. */
declare(strict_types=1);
function v2_price_event_median(array $xs):?float{
    if(!$xs)return null;sort($xs,SORT_NUMERIC);$n=count($xs);return $n%2?(float)$xs[intdiv($n,2)]:((float)$xs[$n/2-1]+(float)$xs[$n/2])/2;
}
/** Audit daily minimum change against median of PREVIOUS daily minima, not
 * historical maximum. Current day excluded from reference; require a common
 * observation date and at least 2 prior days. Independent searches are
 * confidence evidence, not distinct physical seats or tours. */
function v2_price_event_segment(array $series,string $asOf):?array{
    $prior=[];$latest=null;$seen=[];
    foreach($series as $r){
        $d=(string)($r['price_date']??'');$p=(float)($r['min_price']??0);
        if(isset($seen[$d])||$p<=0||!is_finite($p)||$d>$asOf)return null;
        $seen[$d]=true;$n=(int)($r['independent_search_count']??0);
        if($n<1)continue;
        if($d===$asOf)$latest=$r;
        elseif($d<$asOf)$prior[$d]=$p;
    }
    if(!$latest||count($prior)<2)return null;
    $ref=v2_price_event_median(array_values($prior));$now=(float)$latest['min_price'];
    if(!$ref)return null;
    $ratio=$now/$ref;$delta=$ref-$now;
    // Count only distinct actual search minima that independently cross BOTH
    // thresholds. A second search at the ordinary price cannot confirm a drop.
    $lowSearches=0;$searchMinima=$latest['search_min_prices']??[];
    if(is_array($searchMinima))foreach($searchMinima as $id=>$p)
        if((int)$id>0&&is_numeric($p)&&is_finite((float)$p)&&(float)$p>0&&(float)$p/$ref<=.90&&$ref-(float)$p>=5000)++$lowSearches;
    return ['current_observed'=>$now,'baseline'=>$ref,'relative_index'=>$ratio,'drop_rub'=>$delta,
        'drop_flag'=>$ratio<=.90&&$delta>=5000,'observed_day'=>$asOf,'prior_days'=>count($prior),
        'independent_current_searches'=>(int)$latest['independent_search_count'],
        'low_independent_searches'=>$lowSearches,'confirm_candidate'=>$lowSearches>=2&&$lowSearches<=(int)$latest['independent_search_count'],
        'cause'=>'unconfirmed','cached_price_is_final'=>false];
}
/** Input: normalized votes per distinct hotel for a route/operator/date.
 * Each hotel counts once regardless of number of room/meal variants. */
function v2_price_event_route(array $votes):?array{
    $n=count($votes);if($n<5)return null;
    $drops=count(array_filter($votes,static fn($r)=>$r<=.90));
    $median=v2_price_event_median(array_values($votes));
    if($drops<3||$drops/$n<.60||$median>.90)return null;
    return ['kind'=>'operator_departure_cluster','hotels'=>$n,'dropping_hotels'=>$drops,
        'relative_index'=>$median,'cause'=>'possible_departure_inventory_or_operator_pricing','verified_flight'=>false,'publishable_cause'=>false];
}
/** Distinct dates of the same hotel; if only one operator contributes,
 * label ambiguous, never claim an accommodation promotion. */
function v2_price_event_hotel(array $dates,array $operators):?array{
    $n=count($dates);if($n<3)return null;
    $drops=count(array_filter($dates,static fn($r)=>$r<=.90));
    $median=v2_price_event_median(array_values($dates));
    if($drops<3||$drops/$n<.60||$median>.90)return null;
    return ['kind'=>'hotel_multi_date_cluster','dates'=>$n,'dropping_dates'=>$drops,'operators'=>count($operators),
        'relative_index'=>$median,'cause'=>count($operators)>=2?'possible_hotel_pricing':'ambiguous_single_operator','publishable_cause'=>false];
}
