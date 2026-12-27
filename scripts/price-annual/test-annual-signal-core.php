<?php
declare(strict_types=1);
require __DIR__.'/annual-signal-core.php';
function check(bool $ok,string $why):void{if(!$ok)throw new RuntimeException($why);}
$now=strtotime('2026-12-27T13:15:00Z');$rows=[];
for($h=1;$h<=6;$h++)foreach(['2027-01-05'=>90,'2027-04-06'=>100,'2027-07-06'=>100,'2027-10-05'=>110] as $date=>$p)
 $rows[]=['hotel_id'=>$h,'region_id'=>2,'meal_id'=>5,'operator_id'=>11,'room_id'=>4,'room_type'=>'standard','departure_date'=>$date,'price'=>$p*1000*$h,'observed_epoch'=>$now-3600,'attempt_id'=>1,'status'=>'success','country_id'=>1,'departure_id'=>1,'nights'=>7,'adults'=>2,'children_count'=>0,'currency'=>'RUB'];
// Many wrong-duration, stale, and partial cheap rows must not move the comparison.
foreach($rows as $r){$rows[]=array_replace($r,['price'=>1,'nights'=>8]);$rows[]=array_replace($r,['price'=>1,'observed_epoch'=>$now-90000]);$rows[]=array_replace($r,['price'=>1,'status'=>'partial']);}
$a=annual_signal_rank($rows,1,'2026-12-28','2027-12-27',$now);
check($a['observed_hotels']===6&&$a['observed_dates']===4&&$a['accepted_rows']===24,'scope');
$country=array_values(array_filter($a['ranked_scopes'],static fn($r)=>$r['kind']==='country'))[0]['dates'];
check($country[0]['date']==='2027-01-05'&&$country[0]['hotels']===6&&$country[0]['median_index']===0.9&&$country[0]['priority_candidate'],'year_dates');
check(!annual_signal_rank(array_slice($rows,0,16),1,'2026-12-28','2027-12-27',$now)['ranked_scopes'],'minimum_support');
echo "annual signal core OK\n";
