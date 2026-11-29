<?php
declare(strict_types=1);
// Fixtures only. Compare the observation stage against the actual driver reader;
// never include the driver's main, APP config, registry, editor or feed writer.
require_once __DIR__.'/inspect-price-observations.php';
$driver=(string)file_get_contents(__DIR__.'/../../hotel-price-publisher/tools/direct_demand/operations/monitor-price-after-collection.php');
$start=strpos($driver,'function hook_snapshot_batch(');
$end=strpos($driver,'function hook_output_and_exit(',$start===false?0:$start);
if($start===false||$end===false||$end<=$start)throw new RuntimeException('reference_reader_missing');
eval(substr($driver,$start,$end-$start));

const FIXTURE_NOW=1795950000; // fixed replay clock; never interpreted as a live quote
$checks=0;
function check_core(bool $ok,string $name):void {
    global $checks;
    if(!$ok)throw new RuntimeException($name);
    $checks++;
    echo 'PASS '.$name.PHP_EOL;
}
function fixture_rows(int $n):array {
    return array_map(static fn(int $id):array=>['tourvisor_hotel_id'=>$id],range(1,$n));
}
function fixture_payload(string $url,int $window):array {
    parse_str((string)parse_url($url,PHP_URL_QUERY),$q);
    $ids=array_map('intval',$q['tourvisorHotelIds']);
    $items=[];
    foreach($ids as $id){
        $offer=['recordId'=>hash('sha256','fixture-'.$id),'tourvisorHotelId'=>$id,'departureId'=>1,'adults'=>2,
            'childrenCount'=>0,'currency'=>'RUB','nights'=>7,'tourId'=>'fixture-'.$id,'roomType'=>'Standard',
            'mealId'=>3,'departureDate'=>$q['dateFrom'],'price'=>100000+$id+0.25,'currentPriceVerified'=>false,
            'fullPackagePriceVerified'=>false,'availabilityVerified'=>false,'fuelIncluded'=>null,
            'source'=>'scheduled_monitor','priceKind'=>'listing_observation','ageSecondsAtExport'=>3600,
            'expiresAt'=>gmdate('c',FIXTURE_NOW+600)];
        $items[]=['tourvisorHotelId'=>$id,'state'=>'observed','offers'=>[$offer]];
    }
    return ['ok'=>true,'format'=>'anytour-hotel-monitor-prices-v1','identityNamespace'=>'tourvisor',
        'source'=>'scheduled_monitor','observationWindowHours'=>$window,'supplierRequests'=>0,'writes'=>0,
        'timeBasis'=>'database-relative; stored observation timezone is not asserted','generatedAt'=>gmdate('c',FIXTURE_NOW),
        'scope'=>['tourvisorHotelIds'=>$ids,'departureId'=>1,'adults'=>2,'childrenCount'=>0,'currency'=>'RUB',
            'nightsFrom'=>5,'nightsTo'=>14,'dateFrom'=>$q['dateFrom'],'dateTo'=>$q['dateTo']],'items'=>$items];
}
function reader_fixture(array &$calls,string $mode,int $window=24):callable {
    return static function(string $url)use(&$calls,$mode,$window):string {
        parse_str((string)parse_url($url,PHP_URL_QUERY),$q);
        $ids=array_map('intval',$q['tourvisorHotelIds']);$calls[]=$url;
        $payload=fixture_payload($url,$window);
        if(in_array($mode,['retry','retry_failure','retry_missing'],true)&&count($ids)>5&&$ids[0]===26)throw new RuntimeException('hook_http_read_failed');
        if($mode==='retry_failure'&&$ids[0]===31)throw new RuntimeException('hook_http_read_failed');
        if(($mode==='missing'||$mode==='retry_missing'&&$ids[0]===31))array_pop($payload['items']);
        if($mode==='duplicate')$payload['items'][]=$payload['items'][0];
        if($mode==='bad_json')return '{';
        if($mode==='bad_export')$payload['ok']=false;
        foreach($payload['items'] as &$item){
            $id=$item['tourvisorHotelId'];
            if($mode==='mixed'&&$id===2){$item['state']='no_fresh_observation';$item['offers']=[];}
            if($mode==='mixed'&&$id===3)$item['offers'][0]['expiresAt']=gmdate('c',FIXTURE_NOW);
            if($mode==='mixed'&&$id===4)$item['offers'][0]['tourvisorHotelId']=99999;
            if($mode==='mixed'&&$id===5)$item['offers'][0]['price']=-1;
            if($mode==='mixed'&&$id===6)$item['offers'][0]['availabilityVerified']=true;
            if($mode==='window')$item['offers'][0]['ageSecondsAtExport']=25*3600;
        }unset($item);
        return json_encode($payload,JSON_THROW_ON_ERROR);
    };
}
// Reference deliberately projects only the observation stage, not registry/holds/admission.
function reference_scan(array $rows,callable $reader,int $now):array {
    $today=(new DateTimeImmutable('@'.$now))->setTimezone(new DateTimeZone('Europe/Moscow'))->setTime(0,0);
    $snapshots=hook_snapshots($rows,$today,$reader);$fresh=[];$deferred=[];
    foreach($rows as $row){
        $tv=$row['tourvisor_hotel_id'];$snapshot=$snapshots[$tv];
        try{
            if(($snapshot['item']['state']??'')==='no_fresh_observation'){$deferred[$tv]='no_fresh_observation';continue;}
            $fresh[$tv]=monitor_price_observation($snapshot,$tv,$now);
        }catch(Throwable $e){
            if(str_contains($e->getMessage(),'unresolved')||str_contains($e->getMessage(),'incomplete')||str_ends_with($e->getMessage(),'_stop'))throw $e;
            $deferred[$tv]=preg_match('/\A[a-z0-9_]+\z/D',$e->getMessage())?$e->getMessage():'hook_candidate_invalid';
        }
    }
    return ['fresh'=>$fresh,'deferred'=>$deferred];
}
function compare_core(string $mode,int $n,int $window=24):array {
    $a=[];$b=[];$rows=fixture_rows($n);
    $old=reference_scan($rows,reader_fixture($a,$mode,$window),FIXTURE_NOW);
    $new=price_core_scan($rows,reader_fixture($b,$mode,$window),FIXTURE_NOW);
    check_core($old['fresh']===$new['fresh']&&$old['deferred']===$new['deferred']&&$a===$b,'parity_'.$mode.'_'.$window);
    check_core($new['publication_authorized']===false&&$new['mode']==='observation_only'&&$new['scanned']===$n,'no_authorization_'.$mode.'_'.$window);
    return [$new,$b];
}
function failure_of(callable $f):array {
    try{$f();return ['none',''];}catch(Throwable $e){return [get_class($e),$e->getMessage()];}
}
function compare_failure(string $mode,int $n,string $reason,int $callCount):void {
    $a=[];$b=[];$rows=fixture_rows($n);
    $oldReader=reader_fixture($a,$mode);$newReader=reader_fixture($b,$mode);
    $old=failure_of(static fn()=>reference_scan($rows,$oldReader,FIXTURE_NOW));
    $new=failure_of(static fn()=>price_core_scan($rows,$newReader,FIXTURE_NOW));
    check_core($old===$new&&$old[1]===$reason&&$a===$b&&count($a)===$callCount,'fail_closed_'.$mode);
}
[$full,$urls]=compare_core('normal',1000);
check_core(count($full['fresh'])===1000&&count($urls)===40&&$full['fresh'][1000]['price']===101000.25,'1000_pairs_40_reads');
[$mixed]=compare_core('mixed',7);
check_core(array_keys($mixed['fresh'])===[1,7]&&$mixed['deferred']===[2=>'no_fresh_observation',3=>'monitor_price_expired',4=>'monitor_terms_invalid',5=>'monitor_price_invalid',6=>'monitor_verification_claim_invalid'],'mixed_keeps_independent_rows');
[$retry,$urls]=compare_core('retry',60);
$scopes=array_map(static function(string $url):array{parse_str((string)parse_url($url,PHP_URL_QUERY),$q);return array_map('intval',$q['tourvisorHotelIds']);},$urls);
check_core(count($retry['fresh'])===60&&$scopes===[range(1,25),range(26,50),range(26,30),range(31,35),range(36,40),range(41,45),range(46,50),range(51,60)],'retry_only_failed_group');
[$oldWindow]=compare_core('window',2,24);
[$newWindow]=compare_core('window',2,36);
check_core($oldWindow['fresh']===[]&&count($oldWindow['deferred'])===2&&count($newWindow['fresh'])===2,'24h_receipt_not_extended_to_36h');
compare_failure('missing',30,'hook_monitor_identity_missing',1);
compare_failure('duplicate',30,'hook_monitor_identity_missing',1);
compare_failure('bad_json',30,'Syntax error',1);
compare_failure('bad_export',30,'hook_monitor_read_failed',1);
compare_failure('retry_failure',60,'hook_http_read_failed',4);
compare_failure('retry_missing',60,'hook_monitor_identity_missing',4);
foreach([[],[['tourvisor_hotel_id'=>1],['tourvisor_hotel_id'=>1]],fixture_rows(1001),[['tourvisor_hotel_id'=>'1']]] as $i=>$invalid){
    $reads=0;$reader=static function()use(&$reads):string{$reads++;throw new RuntimeException('unexpected_read');};
    $failure=failure_of(static fn()=>price_core_scan($invalid,$reader,FIXTURE_NOW));
    check_core(in_array($failure[1],['invalid_roster','invalid_id'],true)&&$reads===0,'invalid_roster_'.$i);
}
check_core(!class_exists('ChannelPostRegistryService',false)&&!class_exists('ConversationDb',false)&&!function_exists('hook_child'),'no_publisher_loaded');
echo 'PRICE_CORE_FIXTURE_PARITY_OK checks='.$checks.' supplier_calls=0 writes=0'.PHP_EOL;
