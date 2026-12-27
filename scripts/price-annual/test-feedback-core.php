<?php
declare(strict_types=1);
require __DIR__.'/feedback-core.php';
function check(bool $b,string $label):void{if(!$b)throw new RuntimeException($label);}
$current=[];$prior=[];$date='2027-01-27';
for($h=1;$h<=24;++$h){$term=['hotel_id'=>$h,'nights'=>7,'meal_id'=>3,'operator_id'=>1,'room_id'=>2,'room_type'=>'Standard'];$current[]=array_merge($term,['departure_date'=>$date,'p'=>100]);foreach(['2027-01-20','2027-01-21','2027-01-22',$date] as $d)$prior[]=array_merge($term,['departure_date'=>$d,'p'=>99]);$prior[]=array_merge($term,['operator_id'=>2,'departure_date'=>$date,'p'=>1]);}
$m=annual_focus_feedback_metrics($current,$prior,$date);check($m['nearby_21day_relative']['hotels']===24&&$m['exact_same_date']['median_index']>1,'comparable');check(annual_focus_feedback_classify($m)==='defer','negative');
$m2=annual_focus_feedback_metrics(array_slice($current,0,2),$prior,$date);check(annual_focus_feedback_classify($m2)==='neutral','small sample');
$now=1798382390;$f=['country_id'=>1,'region_id'=>5,'date'=>$date,'finished'=>$now-1,'attempt_id'=>10,'metrics'=>$m];$c=['country_id'=>1,'region_id'=>5,'date'=>$date,'heldout_confirmed'=>false];
$other=array_replace($c,['region_id'=>null]);$other2=array_replace($c,['date'=>'2027-01-29']);$other3=array_replace($c,['heldout_confirmed'=>true]);
$r=annual_focus_feedback_apply([$c,$other,$other2,$other3],[$f],$now);check(count($r['candidates'])===3&&count($r['deferred'])===1,'exact route date and heldout');
check(count(annual_focus_feedback_apply([$c],[$f],$now+21600)['candidates'])===1,'fixed expiry');
$neutral=array_replace($f,['finished'=>$now,'attempt_id'=>11,'metrics'=>$m2]);check(count(annual_focus_feedback_apply([$c],[$f,$neutral],$now)['candidates'])===1,'fresh neutral clears defer');
foreach($current as &$r)$r['p']=80;unset($r);$mp=annual_focus_feedback_metrics($current,$prior,$date);check(annual_focus_feedback_classify($mp)==='promising','positive');
echo "PRICE_FOCUS_FEEDBACK_CORE_OK\n";
