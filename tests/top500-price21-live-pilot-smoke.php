<?php
declare(strict_types=1);
require_once __DIR__.'/../v2/data/price-observer-v1.php';
require_once __DIR__.'/../v2/data/seasonal-page-gap-plan-v1.php';
require_once __DIR__.'/../v2/data/top500-price21-live-pilot-v1.php';
function check_pilot(bool $ok,string $label):void {if(!$ok)throw new RuntimeException($label);}
function pilot_target(int $id,int $country=1,bool $known=true,int $rank=0):array {
    return ['criterion'=>'hotel_batch','hotel_ids'=>[$id],'departure_id'=>1,'country_id'=>$country,
        'date_from'=>'2026-12-26','date_to'=>'2027-01-15','resume_search_id'=>null,
        '_price21_known'=>$known,'_price21_rank'=>$rank,'_price21_window'=>0];
}
$t=pilot_target(1);
$parts=price21_pilot_segments($t);
check_pilot(array_column($parts,'date_from')===['2026-12-26','2026-12-29','2027-01-01','2027-01-08','2027-01-15'],'calendar weekly starts');
check_pilot(array_column($parts,'date_to')===['2026-12-28','2026-12-31','2027-01-07','2027-01-14','2027-01-15'],'calendar weekly ends');
$days=0;foreach($parts as $p){$days+=(new DateTimeImmutable($p['date_from']))->diff(new DateTimeImmutable($p['date_to']))->days+1;check_pilot(v2_top500_target_search_params($p)['hotelIds']===[1],'hotel set');}
check_pilot($days===21,'exact shared horizon');
$targets=[];for($i=1;$i<=100;$i++)$targets[]=pilot_target($i,($i%3)+1,$i%3!==0,$i%2);
$targets[]=array_replace(pilot_target(1000),['resume_search_id'=>7]);
$targets[]=pilot_target(1,2);
for($i=101;$i<=130;$i++)$targets[]=array_replace(pilot_target($i,($i%3)+1,$i%3!==0,$i%2),['_price21_window'=>1,'date_from'=>'2027-01-16','date_to'=>'2027-02-05']);
$targets[]=array_replace(pilot_target(1001),['_price21_window'=>2,'date_from'=>'2027-02-06','date_to'=>'2027-02-26']);
$plan=price21_pilot_select($targets,100,1,[0=>[3=>true],1=>[110=>true]]);
check_pilot($plan['start_cost']<=100&&$plan['start_cost']>90,'shared budget');
check_pilot(count($plan['blocks'])===$plan['unique_route_hotels'],'disjoint hotel sample');
check_pilot(count(array_unique(array_column($plan['blocks'],'band')))===3,'price bands');
$windows=array_unique(array_map(fn($b)=>$b['candidate']['_price21_window'],$plan['blocks']));sort($windows);
check_pilot($windows===[0,1],'two priority windows represented, distant window excluded');
check_pilot(count(array_filter($plan['blocks'],fn($b)=>$b['candidate']['_pilot_missing']===1))>0,'baseline missing represented without merging price bands');
foreach([0,1] as $w){$bands=array_unique(array_map(fn($b)=>$b['band'],array_filter($plan['blocks'],fn($b)=>$b['candidate']['_price21_window']===$w)));check_pilot(count($bands)===3,'both windows compare low, higher, unknown');}
$bad=['id'=>'x','date'=>'2027-01-02','nights'=>7,'price'=>10000,'meal'=>7,'currency'=>'RUB','roomType'=>'Room'];
$good=$bad;$outside=array_replace($good,['date'=>'2027-02-01']);$other=array_replace($good,['meal'=>99]);
$missing=array_replace($good,['roomType'=>'']);$wrongCurrency=array_replace($good,['currency'=>'USD']);
$rows=[['id'=>1,'country'=>1,'tours'=>[$good,$outside,$other,$missing,$wrongCurrency]],['id'=>2,'country'=>1,'tours'=>[$good]],['id'=>1,'country'=>2,'tours'=>[$good]]];
$m=price21_pilot_eligible($rows,$t);
check_pilot($m['returned']===[1]&&$m['minima']===[1=>10000.0]&&$m['days']===['1:2027-01-02']&&$m['products']===1,'eligible exact search conditions');
$r=price21_pilot_merge([['complete'=>true,'eligible'=>$m],['complete'=>false,'eligible'=>$m]]);
check_pilot(!$r['complete']&&count($r['minima'])===1&&count($r['days'])===1&&$r['requests']===2,'partial not complete, dedupe');
echo "PRICE21_LIVE_PILOT_FIXTURE_OK starts=",$plan['start_cost']," blocks=",count($plan['blocks']),"\n";
