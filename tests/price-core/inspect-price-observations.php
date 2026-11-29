<?php
declare(strict_types=1);
// Standalone diagnostic only. Never invoke the publisher or load APP config.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__.'/../../hotel-price-publisher/tools/direct_demand/operations/monitor-price-contract.php';
require_once __DIR__.'/../../hotel-price-publisher/tools/direct_demand/operations/monitor-price-hook-contract.php';
function price_core_scan(array $rows, callable $read, int $now): array {
    $ids=array_column($rows,'tourvisor_hotel_id');
    if(count($ids)!==count($rows)||count($ids)<1||count($ids)>1000||count(array_unique($ids))!==count($ids)) throw new RuntimeException('invalid_roster');
    foreach($ids as $id) if(!is_int($id)||$id<=0) throw new RuntimeException('invalid_id');
    $today=(new DateTimeImmutable('@'.$now))->setTimezone(new DateTimeZone('Europe/Moscow'))->setTime(0,0);
    $batch=static function(array $ids)use($read,$today):array {
        $query=['tourvisorHotelIds'=>$ids,'departureId'=>1,'dateFrom'=>$today->modify('+1 day')->format('Y-m-d'),'dateTo'=>$today->modify('first day of this month')->modify('+12 months')->modify('-1 day')->format('Y-m-d')];
        $url='https://anytoour.ru/data/hotel-monitor-prices-read-v1.php?'.http_build_query($query,'','&',PHP_QUERY_RFC3986);
        $payload=json_decode($read($url),true,64,JSON_THROW_ON_ERROR);$out=[];
        foreach($ids as $id)$out[$id]=monitor_hook_source($payload,$id,$url);
        return $out;
    };
    $snapshots=[];
    foreach(array_chunk($ids,25) as $group){
        try{$snapshots+=$batch($group);}catch(RuntimeException $e){
            if($e->getMessage()!=='hook_http_read_failed'||count($group)<=5)throw $e;
            foreach(array_chunk($group,5) as $small)$snapshots+=$batch($small);
        }
    }
    $result=['mode'=>'observation_only','publication_authorized'=>false,'as_of'=>$now,'scanned'=>count($ids),'fresh'=>[],'deferred'=>[]];
    foreach($ids as $id){
        $snapshot=$snapshots[$id];
        if(($snapshot['item']['state']??'')==='no_fresh_observation'){$result['deferred'][$id]='no_fresh_observation';continue;}
        // Match the observation-only projection of the existing driver.
        // A bad observation is local; an incomplete batch still aborts above.
        try {
            $price=monitor_price_observation($snapshot,$id,$now);
            $result['fresh'][$id]=$price;
        } catch (Throwable $e) {
            $reason=$e->getMessage();
            if(str_contains($reason,'unresolved')||str_contains($reason,'incomplete')||str_ends_with($reason,'_stop'))throw $e;
            $result['deferred'][$id]=preg_match('/\A[a-z0-9_]+\z/D',$reason)?$reason:'hook_candidate_invalid';
        }
    }
    return $result;
}
// Explicit fixture-only entry point; no production HTTP client in this patch.
if(realpath($argv[0]??'')===__FILE__){
    try{
        if(count($argv)!==2||!is_file($argv[1]))throw new RuntimeException('fixture_required');
        $fixture=json_decode(file_get_contents($argv[1]),true,64,JSON_THROW_ON_ERROR);
        $read=static function(string $url)use($fixture):string{
            if(!isset($fixture['responses'][$url]))throw new RuntimeException('fixture_response_missing');
            return json_encode($fixture['responses'][$url],JSON_THROW_ON_ERROR);
        };
        echo json_encode(price_core_scan($fixture['rows'],$read,$fixture['now']),JSON_THROW_ON_ERROR).PHP_EOL;
    }catch(Throwable $e){fwrite(STDERR,'PRICE_CORE_FAILED'.PHP_EOL);exit(2);}
}
