<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit(1);
require_once 'seo-offer-snapshot-v1.php';
require_once 'data/price-segment-v1.php';

// A daily snapshot taken during the current day is incomplete. Read the
// whole current day so the median and distinct search count remain exact.
// Include yesterday only when it is missing from the end of the daily series.
function reviewObservationStart(string $asOf, ?string $latestDaily): string
{
    $today = substr($asOf, 0, 10);
    $yesterday = (new DateTimeImmutable($today))->modify('-1 day')->format('Y-m-d');
    return $latestDaily !== null && $latestDaily >= $yesterday ? $today : $yesterday;
}

function reviewRecent(PDO $db, array $ids, string $now, string $from): array
{
    $wanted = array_fill_keys($ids, true);
    $best = [];
    // Stream one indexed range, never buffer the observation table in PHP.
    $db->setAttribute(PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, false);
    $read = $db->prepare("SELECT hotel_id, country_id, departure_id, departure_date, nights,
        meal_id, room_id, room_type, operator_id, price, adults, children_count,
        child_ages_signature, currency, DATE(observed_at) AS price_date
        FROM tour_price_observations FORCE INDEX(idx_price_observed_at)
        WHERE observed_at BETWEEN ? AND ? AND departure_date > DATE(?)
          AND departure_id=1 AND currency='RUB' AND adults=2 AND children_count=0
          AND price>0 AND nights BETWEEN 1 AND 28");
    try {
        $read->execute([$from, $now, $now]);
        while ($r = $read->fetch(PDO::FETCH_ASSOC)) {
            $id = (int)$r['hotel_id'];
            if (!isset($wanted[$id])) continue;
            $prior = $best[$id] ?? null;
            if ($prior && ($r['price_date'] < $prior['priceDate'] ||
                ($r['price_date'] === $prior['priceDate'] && (float)$r['price'] > $prior['price']))) continue;
            $candidate = [
                'hotelId'=>$id, 'countryId'=>(int)$r['country_id'], 'departureId'=>1,
                'departureDate'=>$r['departure_date'], 'nights'=>(int)$r['nights'],
                'mealId'=>(int)$r['meal_id'], 'roomType'=>$r['room_type'],
                'operatorId'=>(int)$r['operator_id'], 'priceDate'=>$r['price_date'],
                'price'=>(float)$r['price'], 'segmentFingerprint'=>v2_price_segment_fingerprint($r),
                'priceSource'=>'tour_price_observations',
            ];
            if (!$prior || $candidate['priceDate'] > $prior['priceDate'] ||
                [$candidate['price'], $candidate['departureDate'], $candidate['segmentFingerprint']] <
                [$prior['price'], $prior['departureDate'], $prior['segmentFingerprint']]) {
                $best[$id] = $candidate;
            }
        }
    } finally {
        $read->closeCursor();
        $db->setAttribute(PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, true);
    }
    return $best;
}

function reviewSeries(array $offer, iterable $observations): array
{
    $days = [];
    foreach ($observations as $r) {
        if (v2_price_segment_fingerprint($r) !== $offer['segmentFingerprint']) continue;
        $date = $r['price_date'];
        $days[$date]['prices'][] = (float)$r['price'];
        if ((int)$r['search_id'] > 0) $days[$date]['searches'][$r['search_id']] = true;
    }
    $points = [];
    foreach ($offer['series'] as $point) $points[$point['date']] = $point;
    foreach ($days as $date => $day) {
        $prices = $day['prices'];
        $points[$date] = [
            'date'=>$date, 'minPrice'=>min($prices), 'medianPrice'=>v2_price_intelligence_median($prices),
            'maxPrice'=>max($prices), 'observationCount'=>count($prices),
            'independentSearchCount'=>count($day['searches'] ?? []), 'source'=>'tour_price_observations',
        ];
    }
    ksort($points);
    if (!isset($days[$offer['priceDate']]) || array_key_last($points) !== $offer['priceDate']
        || end($points)['minPrice'] !== $offer['price']) {
        throw new RuntimeException('Observation and series disagree');
    }
    return array_values($points);
}

if (defined('SEO_PRICE_TEST')) return;
$ids=json_decode('__IDS__',true,512,JSON_THROW_ON_ERROR);
$db=v2_data_db();
$db->exec('START TRANSACTION READ ONLY');
$now=$db->query('SELECT NOW()')->fetchColumn();
$latestDaily = $db->query('SELECT MAX(price_date) FROM tour_price_daily_exact WHERE price_date<=CURDATE()')->fetchColumn();
$from = reviewObservationStart($now, $latestDaily ?: null);
$recent = reviewRecent($db, $ids, $now, $from);
$history = $db->prepare("SELECT hotel_id, departure_id, departure_date, nights, meal_id, room_id,
    room_type, operator_id, price, adults, children_count, child_ages_signature, currency,
    DATE(observed_at) AS price_date, search_id FROM tour_price_observations FORCE INDEX(idx_price_hotel_date)
    WHERE hotel_id=? AND departure_date=? AND nights=? AND observed_at BETWEEN ? AND ?
    AND departure_id=1 AND currency='RUB' AND adults=2 AND children_count=0 AND price>0");
$stmt=$db->prepare("SELECT hotel_id hotelId,country_id countryId,departure_id departureId,
  departure_date departureDate,nights,meal_id mealId,room_type roomType,operator_id operatorId,
  price_date priceDate,min_price price,segment_fingerprint segmentFingerprint
  FROM tour_price_daily_exact FORCE INDEX(idx_price_daily_exact_hotel_departure)
  WHERE hotel_id=? AND departure_date>CURDATE() AND departure_id=1
  AND price_date BETWEEN DATE_SUB(CURDATE(), INTERVAL 6 DAY) AND CURDATE()
  AND currency='RUB' AND adults=2 AND children_count=0 AND min_price>0 AND nights BETWEEN 1 AND 28
  ORDER BY price_date DESC,min_price,departure_date,segment_fingerprint LIMIT 1");
$past=$db->prepare("SELECT hotel_id hotelId,country_id countryId,departure_id departureId,
  departure_date departureDate,nights,meal_id mealId,room_type roomType,operator_id operatorId,
  price_date priceDate,min_price price,segment_fingerprint segmentFingerprint
  FROM tour_price_daily_exact FORCE INDEX(idx_price_daily_exact_hotel_departure)
  WHERE hotel_id=? AND departure_id=1 AND departure_date>=price_date
  AND price_date BETWEEN DATE_SUB(CURDATE(), INTERVAL 89 DAY) AND CURDATE()
  AND currency='RUB' AND adults=2 AND children_count=0 AND min_price>0 AND nights BETWEEN 1 AND 28
  ORDER BY price_date DESC,min_price,departure_date,segment_fingerprint LIMIT 1");
$items=[];
foreach(array_chunk($ids,40) as $chunk){
    $offers=[];
    foreach($chunk as $id){
        if (isset($recent[$id])) {
            $offers[] = $recent[$id] + ['archiveOnly'=>false];
            continue;
        }
        $stmt->execute([$id]);
        $o=$stmt->fetch(PDO::FETCH_ASSOC);
        $stmt->closeCursor();
        if(!$o){
            $past->execute([$id]);
            $o=$past->fetch(PDO::FETCH_ASSOC);
            $past->closeCursor();
        }
        if(!$o)continue;
        foreach(['hotelId','countryId','departureId','nights','operatorId','mealId'] as $k)$o[$k]=(int)$o[$k];
        $o['price']=(float)$o['price'];
        $o['archiveOnly']=$o['departureDate']<=substr($now,0,10)
            || $o['priceDate']<(new DateTimeImmutable($now))->modify('-6 days')->format('Y-m-d');
        $offers[]=$o;
    }
    foreach(v2_seo_enrich_offer_prices($offers,90) as $o){
        $o['series']=$o['priceIntelligence']['series']??[];
        unset($o['priceIntelligence']);
        if (isset($recent[$o['hotelId']])) {
            $history->execute([$o['hotelId'], $o['departureDate'], $o['nights'], $from, $now]);
            $o['series'] = reviewSeries($o, $history);
            $history->closeCursor();
        }
        $items[]=$o;
    }
    usleep(50000);
}
$db->rollBack();
echo json_encode(['asOf'=>$now,'latestDaily'=>$latestDaily,'observationHotels'=>count($recent),'reviewOnly'=>true,'days'=>90,'ids'=>$ids,'items'=>$items],JSON_THROW_ON_ERROR);
