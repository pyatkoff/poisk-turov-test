<?php
declare(strict_types=1);
require_once __DIR__.'/../v2/data/top500-price-raw-rank-v1.php';
function raw_assert($v,string $why):void {if(!$v)throw new RuntimeException($why);}
$days=['2026-12-27','2026-12-28','2026-12-29'];
$roster=['1:2'=>array_fill_keys(range(1,8),true),'1:3'=>[100=>true]];
$rows=[];
foreach(range(1,6) as $i)foreach($days as $j=>$d){
    $rows['1:2'][]=['hotel_id'=>$i,'meal_id'=>2,'departure_date'=>$d,'historical_min'=>$i*1000*[.7,1,1.3][$j]];
    $rows['1:2'][]=['hotel_id'=>$i,'meal_id'=>3,'departure_date'=>$d,'historical_min'=>$i*3000*[.7,1,1.3][$j]];
}
// Duplicate expensive row is ignored; excluded meals/unknown hotels/zero never rank.
foreach([[1,2,$days[0],999999],[1,1,$days[0],1],[99,2,$days[0],1],[7,2,$days[0],0],[8,2,$days[2],100],[100,2,$days[0],15000]] as [$h,$m,$d,$p])
    $rows[$h===100?'1:3':'1:2'][]=['hotel_id'=>$h,'meal_id'=>$m,'departure_date'=>$d,'historical_min'=>$p];
$r=v2_price_raw_rank($rows,$roster);
raw_assert($r['history'][1][1][$days[0]]===700.0,'exact smallest eligible same-date price');
raw_assert($r['history'][1][1][$days[1]]===1000.0,'no other-date minimum leakage');
raw_assert(!isset($r['history'][1][99])&&!isset($r['history'][1][7]),'no inadmissible or zero price');
raw_assert($r['signal']['1:2'][$days[0]]['relative_index']===.7,'normalized same hotel+meal');
raw_assert($r['signal']['1:2'][$days[0]]['hotels']===6,'one vote per hotel');
raw_assert($r['signal']['1:2'][$days[0]]['below_own_median']===6,'all six cheaper');
raw_assert($r['signal']['1:2'][$days[2]]['relative_index']===1.3,'expensive date remains expensive');
raw_assert(!isset($r['signal']['1:3']),'sparse route not promoted');
raw_assert($r['coverage']['1:2']['catalogue']===8&&$r['coverage']['1:2']['known']===7&&$r['coverage']['1:2']['comparable']===6,'coverage denominator');
raw_assert(v2_price_raw_rank([], $roster)['history']===[],'empty data remains unknown');
echo "raw rank smoke PASS\n";
