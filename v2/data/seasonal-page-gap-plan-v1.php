<?php
/** Bounded repair of empty existing seasonal pages; no publication or supplier I/O. */
declare(strict_types=1);

const V2_PUBLISHED_FEED_MAX_BYTES = 4_000_000;

/** Match empty prices in the existing ALL feed. Eligibility comes from the caller. */
function v2_published_feed_price_gaps(string $xml, array $eligibleHotelIds): ?array
{
    if ($xml === '' || strlen($xml) > V2_PUBLISHED_FEED_MAX_BYTES || !class_exists(DOMDocument::class)) {
        return null;
    }

    $catalog = new DOMDocument();
    if (!$catalog->loadXML($xml, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING) || $catalog->doctype !== null) {
        return null;
    }
    $xpath = new DOMXPath($catalog);
    if ($xpath->query('/yml_catalog/shop')->length !== 1
        || $xpath->query('/yml_catalog/shop/offers')->length !== 1) {
        return null;
    }

    $emptyPrices = [];
    $ambiguousHotels = [];
    foreach ($xpath->query('/yml_catalog/shop/offers/offer') as $offer) {
        if (!preg_match('/\A(tg|max)_([1-9][0-9]{0,8})\z/', $offer->getAttribute('id'), $match)) {
            continue;
        }
        [, $channel, $hotelId] = $match;
        if (!isset($eligibleHotelIds[$hotelId])) {
            continue;
        }
        $prices = $xpath->query('price', $offer);
        $price = trim($prices->item(0)->textContent ?? '');
        if (isset($emptyPrices[$hotelId][$channel]) || $prices->length > 1
            || ($price !== '' && !preg_match('/\A[0-9]+(?:\.[0-9]+)?\z/', $price))) {
            $ambiguousHotels[$hotelId] = true;
            continue;
        }
        $emptyPrices[$hotelId][$channel] = $price === '' || (float)$price === 0.0;
    }

    $gaps = [];
    foreach ($emptyPrices as $hotelId => $channels) {
        if (isset($channels['tg'], $channels['max'])
            && !isset($ambiguousHotels[$hotelId]) && ($channels['tg'] || $channels['max'])) {
            $gaps[$hotelId] = true;
        }
    }
    return $gaps;
}

function v2_seasonal_page_gap_plan(array $records, array $departures, array $freshKeys, array $publishedPaths, string $today, int $months=12): array
{
    $date=DateTimeImmutable::createFromFormat('!Y-m-d',$today);
    if(!$date||$date->format('Y-m-d')!==$today||$months<1||$months>18)throw new InvalidArgumentException('invalid gap horizon');
    $first=$date->modify('+1 day');
    $last=$date->modify('first day of this month')->modify('+'.($months-1).' months')->modify('last day of this month');
    $routes=[];foreach($departures as $r)if((int)($r['is_active']??1)===1)$routes[(int)($r['departure_id']??0).':'.(int)($r['country_id']??0)]=true;
    $fresh=array_fill_keys($freshKeys,true);$published=array_fill_keys($publishedPaths,true);$seen=[];$targets=[];
    foreach($records as $record){
        if(($record['type']??'')!=='seasonal'||($record['status']??'')!=='approved'||($record['publication_allowed']??false)!==true||($record['route_launch_allowed']??false)!==true)continue;
        $path=(string)($record['path']??'');
        if(!isset($published[$path])||!preg_match('~^/country/[a-z0-9-]+/(?:[a-z0-9-]+/)?[a-z]+/$~D',$path))continue;
        $data=$record['data']??[];$identity=$data['seasonal_identity']??[];
        $country=(int)($identity['country_id']??0);$region=(int)($identity['region_id']??0);$departure=(int)($identity['departure_id']??1);
        $year=(int)($identity['year']??0);$month=(int)($identity['month']??0);
        if($country<=0||$departure<=0||$region<0||$year<2020||$year>2100||$month<1||$month>12)continue;
        if((int)($data['search_state']['country']??0)!==$country||(int)($data['search_state']['region']??0)!==$region)continue;
        $period=sprintf('%04d-%02d',$year,$month);
        $key=($region>0?'resort_month:':'month:').$departure.':'.$country.($region>0?':'.$region:'').':'.$period;
        if(($identity['page_key']??'')!==$key||isset($fresh[$key])||isset($seen[$key])||!isset($routes[$departure.':'.$country]))continue;
        $start=new DateTimeImmutable($period.'-01');$end=$start->modify('last day of this month');
        if($end<$first||$start>$last)continue;
        $seen[$key]=true;
        for($offset=0,$week=0;$offset<(int)$end->format('j');$offset+=7,$week++){
            $from=$start->modify('+'.$offset.' days');$to=min($from->modify('+6 days'),$end,$last);
            if($to<$first)continue;$from=max($from,$first);
            $targets[]=['criterion'=>$region>0?'resort':'month','target_key'=>'page_gap:'.$key.':'.$from->format('Y-m-d').':'.$to->format('Y-m-d'),
                'page_key'=>$key,'page_path'=>$path,'departure_id'=>$departure,'country_id'=>$country,'region_id'=>$region>0?$region:null,
                'hotel_ids'=>[],'month'=>$period,'date_from'=>$from->format('Y-m-d'),'date_to'=>$to->format('Y-m-d'),'gap_week'=>$week];
        }
    }
    // Try one small window per empty page before spending the reserve on its
    // whole month. Existing attempt timestamps provide fair resumption later.
    usort($targets,static fn(array $a,array $b):int=>($a['gap_week']<=>$b['gap_week'])?:strcmp($a['month'],$b['month'])?:($a['country_id']<=>$b['country_id'])?:(($a['region_id']??0)<=>($b['region_id']??0))?:strcmp($a['target_key'],$b['target_key']));
    return $targets;
}

/** The gap reserve is part of the existing pass budget, not additional searches. */
function v2_seasonal_gap_pass_targets(
    array $hotelTargets,
    array $gapTargets,
    int $budget,
    int $reserve = 8,
    string $onlyMonth = '',
    int $onlyCountry = 0,
    array $hotelsWithoutPrice = [],
    array $priorityMissingHotels = [],
    array $publishedFeedGaps = [],
): array {
    if($budget<1||$budget>100||$reserve<0||$reserve>8)throw new InvalidArgumentException('invalid gap budget');
    $accept=static fn(array $t):bool=>($onlyMonth===''||$t['month']===$onlyMonth)&&($onlyCountry===0||(int)$t['country_id']===$onlyCountry);
    $hotelTargets=array_values(array_filter($hotelTargets,$accept));$gapTargets=array_values(array_filter($gapTargets,$accept));
    $gapCount=min(count($gapTargets),$reserve,max(0,$budget-($hotelTargets?1:0)));
    $hotelBudget = $budget - $gapCount;
    if ($hotelsWithoutPrice && $hotelBudget > 1) {
        $hotelTargets = v2_prioritize_missing_hotel_prices($hotelTargets, $hotelsWithoutPrice, $hotelBudget, $priorityMissingHotels, $publishedFeedGaps);
    }
    return array_merge(array_slice($gapTargets,0,$gapCount),array_slice($hotelTargets,0,$hotelBudget));
}

/** Reserve up to half of the hotel slots for a first price. Keep retained search IDs first
 * and the original all-month order for the rest. Never split a physical supplier search. */
function v2_prioritize_missing_hotel_prices(
    array $targets,
    array $missing,
    int $budget,
    array $priorityMissingHotels = [],
    array $publishedFeedGaps = [],
): array {
    $first = [];
    $candidates = [];
    foreach ($targets as $index => $target) {
        if (($target['resume_search_id'] ?? null) !== null) {
            $first[$index] = $target;
            foreach ($target['hotel_ids'] as $id) unset($missing[$target['departure_id']][$id]);
        } elseif ($target['criterion'] === 'hotel_batch') {
            $candidates[] = $index;
        }
    }
    $slots = intdiv(max(0, $budget - count($first)), 2);
    usort($candidates, static fn(int $a, int $b): int =>
        strcmp($targets[$a]['date_from'], $targets[$b]['date_from']) ?: ($a <=> $b));
    if ($publishedFeedGaps && $slots > 0) {
        $selected = v2_select_price_coverage_batches($targets, $candidates, $missing, $publishedFeedGaps, $slots);
        foreach ($selected as $index) {
            $first[$index] = $targets[$index];
            foreach ($targets[$index]['hotel_ids'] as $id) {
                unset($missing[$targets[$index]['departure_id']][$id]);
            }
        }
        $slots -= count($selected);
    }
    $priorityPasses = $priorityMissingHotels === [] ? [null] : [$priorityMissingHotels, null];
    foreach ($priorityPasses as $priorityByDeparture) {
        foreach ($candidates as $index) {
            if ($slots === 0) break 2;
            $city = $targets[$index]['departure_id'];
            $ids = $targets[$index]['hotel_ids'];
            $eligible = $missing[$city] ?? [];
            if ($priorityByDeparture !== null) {
                $eligible = array_intersect_key($eligible, $priorityByDeparture[$city] ?? []);
            }
            if (!array_intersect_key($eligible, array_flip($ids))) continue;
            $first[$index] = $targets[$index];
            foreach ($ids as $id) unset($missing[$city][$id]);
            --$slots;
        }
    }
    return array_values($first + $targets);
}

/** Use the existing date and queue order to break ties between equally useful searches. */
function v2_select_price_coverage_batches(
    array $targets,
    array $candidates,
    array $missing,
    array $publishedFeedGaps,
    int $slots,
): array {
    $uncovered = [];
    foreach ($publishedFeedGaps as $departure => $hotelIds) {
        $uncovered[$departure] = array_intersect_key($hotelIds, $missing[$departure] ?? []);
    }
    $matches = [];
    foreach ($candidates as $index) {
        $target = $targets[$index];
        $ids = array_intersect_key(array_flip($target['hotel_ids']), $uncovered[$target['departure_id']] ?? []);
        if ($ids) $matches[$index] = $ids;
    }

    $selected = [];
    while (count($selected) < $slots && $matches) {
        $bestIndex = null;
        $bestGain = 0;
        foreach ($matches as $index => $ids) {
            $departure = $targets[$index]['departure_id'];
            $gain = count(array_intersect_key($ids, $uncovered[$departure]));
            if ($gain > $bestGain) {
                $bestIndex = $index;
                $bestGain = $gain;
            }
        }
        if ($bestIndex === null) break;
        $selected[] = $bestIndex;
        $departure = $targets[$bestIndex]['departure_id'];
        $uncovered[$departure] = array_diff_key($uncovered[$departure], $matches[$bestIndex]);
        unset($matches[$bestIndex]);
    }
    return $selected;
}

/** Preserve existing hotel-ID search parameters; gap targets use verified scope. */
function v2_top500_target_search_params(array $target):array
{
    $params=['departureId'=>(int)$target['departure_id'],'countryId'=>(int)$target['country_id'],'dateFrom'=>$target['date_from'],'dateTo'=>$target['date_to'],'nightsFrom'=>5,'nightsTo'=>14,'adults'=>2,'currency'=>'RUB','onlyCharter'=>false,'onlyDirect'=>false];
    $criterion=(string)($target['criterion']??'');
    if($criterion==='hotel_batch'){
        $ids=array_values(array_unique(array_filter(array_map('intval',$target['hotel_ids']??[]),static fn(int $id):bool=>$id>0)));
        if(!$ids||count($ids)>30)throw new InvalidArgumentException('invalid priority hotel batch');
        $params['hotelIds']=$ids;
    }elseif($criterion==='resort'){
        $region=(int)($target['region_id']??0);if($region<=0)throw new InvalidArgumentException('missing resort identity');
        $params['regionIds']=[$region];
    }elseif($criterion!=='month')throw new InvalidArgumentException('unsupported collection target');
    return $params;
}

function v2_top500_target_accepts_hotel(array $target,array $hotel):bool
{
    $idValue=static function(mixed $v):int{if(is_array($v))$v=$v['id']??0;$n=filter_var($v,FILTER_VALIDATE_INT);return $n!==false&&$n>0?(int)$n:0;};
    $id=$idValue($hotel['id']??0);$country=$idValue($hotel['country']??0);
    if($id<=0||($country>0&&$country!==(int)$target['country_id']))return false;
    if(($target['criterion']??'')==='hotel_batch')return in_array($id,$target['hotel_ids'],true);
    if($country!==(int)$target['country_id'])return false;
    return ($target['criterion']??'')==='month'||(($target['criterion']??'')==='resort'&&$idValue($hotel['region']??0)===(int)$target['region_id']);
}
