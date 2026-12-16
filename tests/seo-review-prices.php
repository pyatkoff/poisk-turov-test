<?php
/** Isolated fixtures, no live database or supplier. */
declare(strict_types=1);
define('SEO_PRICE_TEST', true);
chdir(__DIR__.'/../v2');
require __DIR__.'/../tools/seo_xml_review/review_prices.php';
function expectReview(bool $ok): void {
    if (!$ok) throw new RuntimeException('review price regression');
}
$asOf = '2026-12-12 15:00:00';
expectReview(reviewObservationStart($asOf, '2026-12-12') === '2026-12-12');
expectReview(reviewObservationStart($asOf, '2026-12-11') === '2026-12-12');
expectReview(reviewObservationStart($asOf, '2026-12-10') === '2026-12-11');
expectReview(reviewObservationStart('2027-01-01 00:01:00', null) === '2026-12-31');
$row = [
    'hotel_id'=>502,'country_id'=>1,'departure_id'=>1,'departure_date'=>'2027-01-15',
    'nights'=>5,'meal_id'=>4,'room_id'=>12,'room_type'=>'Sea','operator_id'=>2,
    'price'=>60000,'adults'=>2,'children_count'=>0,'child_ages_signature'=>'',
    'currency'=>'RUB','price_date'=>'2026-12-12','search_id'=>5,
];
$offer = ['segmentFingerprint'=>v2_price_segment_fingerprint($row),'priceDate'=>'2026-12-12',
          'price'=>60000.0,'series'=>[['date'=>'2026-12-10'],['date'=>'2026-12-12','minPrice'=>62000,'observationCount'=>1]]];
$obs = [$row, ['price'=>62000]+$row, ['price_date'=>'2026-12-11']+$row];
foreach (['room_id','hotel_id','meal_id','nights','departure_id','adults','children_count','operator_id'] as $key) {
    $obs[] = [$key=>99,'price'=>10]+$row;
}
$series = reviewSeries($offer,$obs);
expectReview(array_column($series,'date') === ['2026-12-10','2026-12-11','2026-12-12']);
expectReview($series[2]['minPrice']===60000.0 && $series[2]['source']==='tour_price_observations');
expectReview($series[2]['medianPrice']===61000.0 && $series[2]['maxPrice']===62000.0);
expectReview($series[2]['observationCount']===2 && $series[2]['independentSearchCount']===1);
foreach ([[],[['price'=>59999]+$row]] as $bad) {
    try { reviewSeries($offer,$bad); } catch (RuntimeException $error) { continue; }
    throw new RuntimeException('invalid history accepted');
}
echo "SEO exact observations OK\n";
