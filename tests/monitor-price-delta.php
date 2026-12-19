<?php
declare(strict_types=1);
require_once __DIR__.'/../tools/monitor-price-delta.php';
function check_delta(bool $ok): void {if (!$ok) throw new RuntimeException('unexpected_delta');}
$scope=v2_hmp_request(['tourvisorHotelIds'=>range(1,100),'departureId'=>1,'dateFrom'=>'2026-11-12','dateTo'=>'2027-01-01'],'2026-11-11');
$rows=[];
foreach (range(1,99) as $id) $rows[]=['hotel_id'=>$id,'tour_id'=>'t','search_id'=>'s','id'=>$id,
    'observation_age_seconds'=>100,'departure_id'=>1,'country_id'=>1,'departure_date'=>'2026-11-14',
    'nights'=>7,'meal_id'=>2,'room_id'=>1,'operator_id'=>1,'price'=>10000,'fuel_charge'=>null,'observed_at'=>'2026-11-11 08:00:00'];
$build=static fn(array $rows,string $time):array=>v2_hmp_payload($scope,$rows,[],'2026-11-11 10:00:00',$time,false);
$a=$build($rows,'2026-11-11T10:00:00Z');
$rows[0]['observation_age_seconds']+=60;
$b=$build($rows,'2026-11-11T10:01:00Z');
check_delta(monitor_delta($a,$b)['changed']===0);
$rows[0]['price']=9500;
$b=$build($rows,'2026-11-11T10:01:00Z');
$d=monitor_delta($a,$b);
check_delta($d['changed']===1&&$d['changes'][1]['after']===9500.0&&$d['unknownPrice']===[100]);
printf("100 hotels: %d bytes -> %d bytes\n",strlen(json_encode($b)),strlen(json_encode($d)));
$b['items'][1]['coverage']['attemptReadTruncated']=true;
$b['items'][2]['coverage']['attemptStates']['timeout']=2;
$d=monitor_delta($a,$b);
check_delta($d['changed']===3&&$d['truncated']===[2]&&$d['attemptIssues'][3]['timeout']===2);
foreach (['duplicate','missing','scope','old','error','foreign','missing_count'] as $case) {
    $bad=$b;
    switch($case) {
        case 'duplicate':$bad['items'][1]=$bad['items'][0];break;
        case 'missing':array_pop($bad['items']);break;
        case 'scope':$bad['scope']['departureId']=2;break;
        case 'old':$bad['generatedAt']='2026-11-10T00:00:00Z';break;
        case 'error':$bad['ok']=false;break;
        case 'foreign':$bad['items'][0]['offers'][0]['tourvisorHotelId']=2;break;
        case 'missing_count':unset($bad['items'][0]['coverage']['attemptStates']['empty']);break;
    }
    try {monitor_delta($a,$bad);throw new RuntimeException($case);}
    catch(InvalidArgumentException $expected) {}
}
echo "MONITOR_DELTA_OK\n";
