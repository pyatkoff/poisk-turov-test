<?php declare(strict_types=1);
require __DIR__.'/HotelOfferFeed.php';require_once __DIR__.'/Max190FeedSupplement.php';
function need(bool $ok,string $why):void{if(!$ok)throw new RuntimeException($why);}
function reject(callable $f,string $why):void{try{$f();}catch(RuntimeException){return;}throw new RuntimeException($why);}
$excluded=(new ReflectionClass(HotelOfferFeed::class))->getConstant('OWNER_EXCLUDED');
need(count($excluded)===288,'exclusion_roster');
$d=json_decode(file_get_contents(__DIR__.'/max190-feed-supplement.json'),true,16,JSON_THROW_ON_ERROR);
$p=$items=$retained=$archived=[];
foreach($d['rows'] as $r){
 $id=(int)$r['tourvisor_id'];$items[]=['tourvisorHotelId'=>$id,'offers'=>[]];
 if(in_array($id,$excluded,true)){$archived[]=$id;continue;}
 $retained[]=$id;$p[$id]=['',''];
}
sort($archived,SORT_NUMERIC);need(count($retained)===170&&$archived===[738,4369,9228,13841,22771,33311,43537,47466,65249,66558,66561,103130,103222,109849,110555,112751,113788,126102,126756,128156],'exact_filtered');
$first=$retained[0];$p[$first]=["\n        <price>12345</price>\n        <currencyId>RUB</currencyId>",' test'];
need(!HotelOfferFeed::expandedEnabled(),'feature_off');
$b=Max190FeedSupplement::blocks([], $p, $excluded);
need(substr_count($b,'<offer id=')===170&&substr_count($b,'<price>')===1,'count');
foreach($archived as $id)need(!str_contains($b,'id="max_'.$id.'"'),'archived_absent');
foreach($retained as $id)need(str_contains($b,'id="max_'.$id.'"'),'retained_present');
reject(fn()=>Max190FeedSupplement::blocks(['max_'.$first=>'old'],$p,$excluded),'legacy_collision');
reject(fn()=>Max190FeedSupplement::blocks(['max_'.$archived[0]=>'old'],$p,$excluded),'archived_legacy_collision');
reject(fn()=>Max190FeedSupplement::blocks([],$p,[]),'unapproved_zero_exclusion');
$wrong=$excluded;array_pop($wrong);$wrong[]=$first;sort($wrong,SORT_NUMERIC);reject(fn()=>Max190FeedSupplement::blocks([],$p,$wrong),'wrong_exclusions');
$bad=$p;unset($bad[$first]);reject(fn()=>Max190FeedSupplement::blocks([],$bad,$excluded),'missing_active_price_identity');
$s=['items'=>$items,'scope'=>['dateFrom'=>'2026-12-29','dateTo'=>'2027-11-30']];
$rev=Max190FeedSupplement::revision($s,$excluded);
foreach($s['items'] as &$item)if($item['tourvisorHotelId']===$archived[0])$item['offers']=[['recordId'=>str_repeat('a',64)]];unset($item);
need(Max190FeedSupplement::revision($s,$excluded)===$rev,'archived_revision_excluded');
foreach($s['items'] as &$item)if($item['tourvisorHotelId']===$first)$item['offers']=[['recordId'=>str_repeat('b',64)]];unset($item);
need(Max190FeedSupplement::revision($s,$excluded)!==$rev,'retained_revision_changed');
$s['items']=array_values(array_filter($s['items'],static fn($x)=>$x['tourvisorHotelId']!==$first));
reject(fn()=>Max190FeedSupplement::revision($s,$excluded),'missing_active_revision');
file_put_contents(__DIR__.'/fixture-expanded.xml','<offers>'.$b.'</offers>');
echo "MAX170_SHADOW_TEST_OK immutable190 kept, exact170 retained, exact20 excluded, no archived route or revision changes, collision/missing/changed exclusion rejected; feature OFF\n";
