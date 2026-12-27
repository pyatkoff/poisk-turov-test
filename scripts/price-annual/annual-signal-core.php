<?php
declare(strict_types=1);
/** Pure annual relative-date ranking. Not a publisher or a supplier client. */
function annual_signal_median(array $xs):?float{
 if(!$xs)return null;sort($xs,SORT_NUMERIC);$n=count($xs);return $n%2?(float)$xs[intdiv($n,2)]:((float)$xs[$n/2-1]+(float)$xs[$n/2])/2;
}
function annual_signal_date(string $s):bool{
 $d=DateTimeImmutable::createFromFormat('!Y-m-d',$s);return $d!==false&&$d->format('Y-m-d')===$s;
}
/** Rows must come from exact verified seven-night reference attempts. Compare
 * only same conditions and one comparable observation-time cohort as of cutoff.
 * Each hotel has one vote; an abundance of rooms or tours cannot bias a date.
 * Failed/partial cell rows are excluded by the reader. */
function annual_signal_rank(array $rows,int $country,string $anchor,string $end,int $asOf,int $maxAgeSeconds=86400):array{
 if(!annual_signal_date($anchor)||!annual_signal_date($end)||$end<$anchor||$maxAgeSeconds<1||$maxAgeSeconds>86400||count($rows)>250000)throw new InvalidArgumentException('scope');
 $series=[];$hotels=[];$seenDates=[];$accepted=0;
 foreach($rows as $r){
  $hotel=$r['hotel_id']??null;$region=$r['region_id']??null;$meal=$r['meal_id']??null;$operator=$r['operator_id']??null;$room=$r['room_id']??null;$roomType=$r['room_type']??null;$date=$r['departure_date']??null;$price=$r['price']??null;$observed=$r['observed_epoch']??null;$attempt=$r['attempt_id']??null;
  if(($r['status']??null)!=='success'||($r['country_id']??null)!==$country||($r['departure_id']??null)!==1||($r['nights']??null)!==7||($r['adults']??null)!==2||($r['children_count']??null)!==0||($r['currency']??null)!=='RUB'||!is_int($hotel)||$hotel<1||!is_int($region)||$region<0||!in_array($meal,[2,3,4,5,7,9],true)||!is_int($operator)||$operator<1||!is_int($room)||$room<0||!is_string($roomType)||trim($roomType)===''||!is_string($date)||!annual_signal_date($date)||$date<$anchor||$date>$end||!is_numeric($price)||!is_finite((float)$price)||(float)$price<=0||!is_int($observed)||$observed>$asOf||$observed<$asOf-$maxAgeSeconds||!is_int($attempt)||$attempt<1)continue;
  $key=json_encode([$hotel,$region,$meal,$operator,$room,$roomType],JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
  // Latest observation wins on each exact date. Within one observation cycle
  // take the available minimum; do not retain an expired older cheaper offer.
  $old=$series[$key][$date]??null;
  if($old===null||$observed>$old['observed']||($observed===$old['observed']&&(float)$price<$old['price']))$series[$key][$date]=['price'=>(float)$price,'observed'=>$observed,'attempt'=>$attempt];
  ++$accepted;$hotels[$hotel]=true;$seenDates[$date]=true;
 }
 $groups=['country'=>[$country=>[]],'region'=>[],'operator'=>[]];$comparable=0;
 foreach($series as $key=>$dates){
  if(count($dates)<4)continue; // at least three other dates for each baseline
  [$hotel,$region,$meal,$operator]=json_decode($key,true,8,JSON_THROW_ON_ERROR);
  ++$comparable;
  // Match exact conditions within 24h. Computing a leave-one-out baseline on
  // one group avoids mixing hotels, operators, board basis and room classes.
  $ordered=[];foreach($dates as $date=>$v)$ordered[]=['date'=>$date,'price'=>$v['price']];
  usort($ordered,static fn($a,$b)=>$a['price']<=>$b['price']?:strcmp($a['date'],$b['date']));
  $n=count($ordered)-1;$left=intdiv($n-1,2);$right=intdiv($n,2);
  // All accepted observations are in the same bounded as-of window; the
  // leave-one-out median is O(1) per date after one sort, not O(days²).
  foreach($ordered as $i=>$v){$date=$v['date'];$lo=$ordered[$left+($i<=$left?1:0)]['price'];$hi=$ordered[$right+($i<=$right?1:0)]['price'];
   $base=($lo+$hi)/2;if($base<=0)continue;$ratio=$v['price']/$base;
   $groups['country'][$country][$date][$hotel][]=$ratio;
   if($region>0)$groups['region'][$region][$date][$hotel][]=$ratio;
   $groups['operator'][$operator][$date][$hotel][]=$ratio;
  }
 }
 $out=[];
 foreach($groups as $kind=>$scopes)foreach($scopes as $scope=>$dates){
  $rank=[];foreach($dates as $date=>$byHotel){$votes=array_map('annual_signal_median',$byHotel);$n=count($votes);if($n<5)continue;$score=annual_signal_median(array_values($votes));$share=count(array_filter($votes,static fn($v)=>$v<=0.95))/$n;
   $rank[]=['date'=>$date,'hotels'=>$n,'median_index'=>round($score,4),'share_below_95'=>round($share,4),'priority_candidate'=>$score<=0.95&&$share>=0.60];}
  usort($rank,static fn($a,$b)=>$a['median_index']<=>$b['median_index']?:$b['hotels']<=>$a['hotels']?:strcmp($a['date'],$b['date']));
  if($rank)$out[]=['kind'=>$kind,'scope_id'=>(int)$scope,'supported_dates'=>count($rank),'dates'=>array_slice($rank,0,20)];
 }
 return ['country_id'=>$country,'observed_hotels'=>count($hotels),'observed_dates'=>count($seenDates),'accepted_rows'=>$accepted,'exact_series'=>count($series),'comparable_series'=>$comparable,'ranked_scopes'=>$out,'as_of'=>gmdate('c',$asOf),'basis'=>'relative_date_price_same_terms_not_a_temporal_price_drop'];
}
