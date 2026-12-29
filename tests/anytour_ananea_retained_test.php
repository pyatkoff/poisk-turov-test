<?php
/** Synthetic retained object, without a network or database connection. */
declare(strict_types=1);
if (PHP_SAPI!=='cli' || $argc!==2 || !is_dir($argv[1])) throw new RuntimeException('fixture_scope');
require_once $argv[1].'/v2/data/local-tv-catalog-v1.php';
require_once __DIR__.'/../scripts/catalog/anytour_ananea_retained.php';

$photos=array_map(static fn($n)=>'https://static.tourvisor.ru/hotel_pics/verybig/1/151010-'.$n.'.jpg',range(1,10));
$source=['id'=>'151010','name'=>'ANANEA Hurghada Resort','category'=>4,'country'=>['id'=>1,'name'=>'Египет'],
    'region'=>['id'=>5,'name'=>'Хургада','countryId'=>1],'common'=>['latitude'=>27.2567326,'longitude'=>33.8318095],
    'images'=>array_map(static fn($url)=>['url'=>$url,'caption'=>'Тест'], $photos)];
$raw=LocalTvCatalogV1::json($source);
$approved=[$photos[0],$photos[1],$photos[2],$photos[8],$photos[7]];
$pins=['raw'=>hash('sha256',$raw),'observed'=>1798562452,'images'=>$approved];
if (AnyTourAnaneaRetained::source($raw,$pins)!==$source) throw new RuntimeException('valid_fixture');
function retainedReject(string $raw,array $pins): void
{
    try { AnyTourAnaneaRetained::source($raw,$pins); }
    catch (DomainException $e) { return; }
    throw new RuntimeException('expected_rejection');
}
retainedReject($raw."\n",$pins);
foreach ([['id'=>151784],['name'=>'Different Resort'],['common'=>['latitude'=>27.3]],['category'=>3],
    ['country'=>['id'=>2]],['region'=>['id'=>6]],['region'=>['countryId'=>2]],
    ['subRegion'=>['regionId'=>6]],['images'=>[8=>['url'=>'https://example.test/region.jpg']]]] as $change) {
    $alt=LocalTvCatalogV1::json(array_replace_recursive($source,$change));
    retainedReject($alt,['raw'=>hash('sha256',$alt)]+$pins);
}
retainedReject($raw,['observed'=>time()+3600]+$pins);
retainedReject($raw,['images'=>array_fill(0,5,$photos[0])]+$pins);
retainedReject($raw,['images'=>array_slice($approved,1)]+$pins);
echo "RETAINED_SOURCE_OK\n";
