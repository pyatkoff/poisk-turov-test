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


/** Pure outbound-content gate. Historical observations remain internal watch
 * signals. Only an independently checked exact, unexpired total quote can
 * enter a review queue; this function NEVER sends/posts/books anything. */
function v2_price_event_review_gate(array $event,array $quote,int $now):array {
    $out=['state'=>'watch_only','publish'=>false,'send'=>false,'discount_claim'=>false];
    $fp=(string)($event['segment_fingerprint']??'');
    if(!preg_match('/\A[0-9a-f]{64}\z/D',$fp)||($quote['segment_fingerprint']??null)!==$fp)return $out+['reason'=>'segment_unconfirmed'];
    if(($event['confirm_candidate']??false)!==true)return $out+['reason'=>'needs_two_low_searches'];
    $checked=(int)($quote['checked_epoch']??0);$valid=(int)($quote['valid_until_epoch']??0);
    $p=(float)($quote['total_rub']??0);$ref=(float)($event['baseline']??0);
    if(($quote['available']??false)!==true||($quote['total_verified']??false)!==true
        ||$checked<=0||$checked>$now||$now-$checked>1200||$valid<=$now
        ||trim((string)($quote['receipt_id']??''))===''||!is_finite($p)||$p<=0)
        return $out+['reason'=>'fresh_exact_total_required'];
    // A package base price may not include fuel/taxes; never cross out a
    // raw base-price historical minimum as if it were the same final total.
    $basis=(string)($event['price_basis']??'');
    $comparableTotal=$basis==='verified_total_rub'&&($quote['price_basis']??null)===$basis;
    $material=$comparableTotal&&$ref>0&&$p/$ref<=.90&&$ref-$p>=5000;
    $stableKey=hash('sha256','price-review-v1|'.$fp);
    return ['state'=>'review_ready','publish'=>false,'send'=>false,'discount_claim'=>$material,
        'reason'=>$material?'verified_total_drop':'verified_current_offer_no_historical_total_claim',
        'subject_key'=>$stableKey,'checked_total_rub'=>$p,'receipt_id'=>$quote['receipt_id'],
        'valid_until_epoch'=>min($valid,$checked+1200),'cause_proven'=>false];
}

/** No synthetic lead; no match unless customer has an active, explicit
 * request for this hotel and comparable trip conditions. */
function v2_price_event_manager_match(array $gate,array $offer,array $request,int $now):bool {
    if(($gate['state']??'')!=='review_ready'||($gate['valid_until_epoch']??0)<=$now
        ||($request['active']??false)!==true||trim((string)($request['conversation_id']??''))==='')return false;
    foreach(['hotel_id','departure_id','adults','children_count','child_ages_signature','meal_id'] as $field)
        if(!array_key_exists($field,$offer)||!array_key_exists($field,$request)||$offer[$field]!==$request[$field])return false;
    $date=(string)($offer['departure_date']??'');
    if(!preg_match('/\A\d{4}-\d{2}-\d{2}\z/D',$date)||!isset($request['date_from'],$request['date_to'])||$date<$request['date_from']||$date>$request['date_to'])return false;
    $nights=(int)($offer['nights']??0);
    if($nights<=0||$nights<(int)($request['nights_from']??0)||$nights>(int)($request['nights_to']??0))return false;
    $budget=(float)($request['budget_rub']??0);
    return $budget>0&&(float)$gate['checked_total_rub']<=$budget;
}

/** One event per active episode; a distinct receipt alone never re-notifies.
 * A subsequent material drop or closed episode permits another review. */
function v2_price_event_review_due(array $gate,?array $previous,int $now):bool {
    if(($gate['state']??'')!=='review_ready'||($gate['valid_until_epoch']??0)<=$now)return false;
    if(!$previous||($previous['subject_key']??null)!==($gate['subject_key']??null))return true;
    if(($previous['state']??null)==='closed')return true;
    $was=(float)($previous['checked_total_rub']??0);$nowPrice=(float)$gate['checked_total_rub'];
    return $was>0&&$nowPrice<=$was*.95&&$was-$nowPrice>=5000;
}
