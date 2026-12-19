<?php
/** Offline diagnostics over saved v1 responses. No DB, fetch, quote or publisher. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit(1);
require_once __DIR__.'/../v2/data/hotel-monitor-prices-v1.php';

function monitor_index(array $data): array
{
    $scope=$data['scope']??[];
    $ids=$scope['tourvisorHotelIds']??null;
    if (($data['ok']??null)!==true || ($data['format']??null)!=='anytour-hotel-monitor-prices-v1'
        || ($data['identityNamespace']??null)!=='tourvisor' || ($data['source']??null)!=='scheduled_monitor'
        || !is_string($data['generatedAt']??null) || !preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/D',$data['generatedAt'])
        || !is_array($ids) || !array_is_list($ids) || !$ids || count($ids)>100
        || !is_array($data['items']??null) || !array_is_list($data['items'])) throw new InvalidArgumentException('invalid_snapshot');
    $generated=DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:s\Z',$data['generatedAt'],new DateTimeZone('UTC'));
    if (!$generated || $generated->format('Y-m-d\TH:i:s\Z')!==$data['generatedAt']
        || v2_hmp_request(array_intersect_key($scope,array_flip(['tourvisorHotelIds','departureId','dateFrom','dateTo'])),
            $generated->format('Y-m-d'))!==$scope) throw new InvalidArgumentException('invalid_scope');
    $items=[];
    foreach ($data['items'] as $item) {
        $id=v2_hmp_id($item['tourvisorHotelId']??null);
        $offers=$item['offers']??null;
        $coverage=$item['coverage']??[];
        if (isset($items[$id]) || !in_array($id,$ids,true) || !is_array($offers) || !array_is_list($offers)
            || ($item['state']??null)!==($offers?'observed':'no_fresh_observation')
            || !is_bool($coverage['attemptReadTruncated']??null) || !is_bool($coverage['searchWindowsComplete']??null)
            || !is_int($coverage['unknownDays']??null) || !is_array($coverage['attemptStates']??null)
            || !is_string($item['diagnostic']['stage']??null)) throw new InvalidArgumentException('invalid_item');
        foreach (['failure','started','timeout','empty','success'] as $state) {
            if (!is_int($coverage['attemptStates'][$state]??null)||$coverage['attemptStates'][$state]<0)
                throw new InvalidArgumentException('invalid_attempt_counts');
        }
        foreach ($offers as $offer) {
            if (($offer['tourvisorHotelId']??null)!==$id || !is_string($offer['recordId']??null)
                || !preg_match('/^[a-f0-9]{64}$/D',$offer['recordId']) || !is_numeric($offer['price']??null)
                || $offer['price']<=0 || ($offer['currency']??null)!=='RUB') throw new InvalidArgumentException('invalid_offer');
        }
        $items[$id]=$item;
    }
    if (count($items)!==count($ids)) throw new InvalidArgumentException('missing_hotel');
    ksort($items);
    return $items;
}

function monitor_delta(array $previous,array $current): array
{
    $before=monitor_index($previous);
    $after=monitor_index($current);
    if ($previous['scope']!==$current['scope'] || $previous['generatedAt']>$current['generatedAt'])
        throw new InvalidArgumentException('scope_or_time_mismatch');
    $out=['from'=>$previous['generatedAt'],'to'=>$current['generatedAt'],'hotels'=>count($after),
        'unknownPrice'=>[],'truncated'=>[],'incompleteWindows'=>[],'attemptIssues'=>[],
        'changes'=>[],'meaning'=>'saved_observations_only_not_current_quotes'];
    // Re-exporting the same observation changes its TTL. Compare retained evidence only.
    $stable=static function(array $row): array {
        foreach ($row['offers'] as &$offer) unset($offer['ageSecondsAtExport'],$offer['expiresAt']);
        return $row;
    };
    foreach ($after as $id=>$item) {
        $old=$before[$id];$c=$item['coverage'];
        if (!$item['offers']) $out['unknownPrice'][]=$id;
        if ($c['attemptReadTruncated']) $out['truncated'][]=$id;
        if (!$c['searchWindowsComplete']) $out['incompleteWindows'][]=$id;
        $issues=array_filter(array_intersect_key($c['attemptStates'],array_flip(['timeout','failure','started'])));
        if ($issues) $out['attemptIssues'][$id]=$issues;
        if ($stable($old)===$stable($item)) continue;
        $out['changes'][$id]=['before'=>$old['offers'][0]['price']??null,'after'=>$item['offers'][0]['price']??null,
            'state'=>$item['state'],'recordId'=>$item['offers'][0]['recordId']??null,
            'stage'=>$item['diagnostic']['stage'],'unknownDays'=>$c['unknownDays']];
    }
    $out['changed']=count($out['changes']);
    return $out;
}

if (realpath($argv[0])===__FILE__) {
    try {
        if ($argc!==3 && $argc!==4) throw new InvalidArgumentException();
        $read=static function(string $path): array {
            $file=realpath($path);
            if ($file===false || !is_file($file) || filesize($file)>8388608) throw new InvalidArgumentException();
            return json_decode(file_get_contents($file),true,64,JSON_THROW_ON_ERROR);
        };
        $before=$read($argv[1]);$after=$read($argv[2]);
        $result=monitor_delta($before,$after);
        if ($argc===4) {
            $id=v2_hmp_id($argv[3]);
            $result=['before'=>monitor_index($before)[$id]??throw new InvalidArgumentException(),
                'after'=>monitor_index($after)[$id]];
        }
        echo json_encode($result,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE)."\n";
    } catch (Throwable $e) {
        fwrite(STDERR,"Expected comparable local v1 snapshots: php tools/monitor-price-delta.php BEFORE AFTER [TVID]\n");
        exit(2);
    }
}
