<?php
declare(strict_types=1);
require_once __DIR__.'/../v2/data/top500-price-adaptive-v1.php';
function apcheck(bool $ok,string $label):void{if(!$ok)throw new RuntimeException($label);}
function apt(int $i,int $country=1,int $window=0,bool $known=true):array{
    $start=(new DateTimeImmutable('2026-12-26'))->modify('+'.($window*21).' days');
    return ['criterion'=>'hotel_batch','target_key'=>'monthly:fixture:'.$i,'departure_id'=>1,'country_id'=>$country,
        'hotel_ids'=>[$i*3+1,$i*3+2,$i*3+3],'date_from'=>$start->format('Y-m-d'),'date_to'=>$start->modify('+20 days')->format('Y-m-d'),
        'month'=>$start->format('Y-m'),'resume_search_id'=>null,'resume_attempt_id'=>null,'_price21_known'=>$known,'_price21_window'=>$window,'_age'=>$i,'_order'=>$i];
}
$targets=[];$history=[1=>[]];$signal=['1:1'=>['2027-01-02'=>['relative_index'=>.87,'hotels'=>50,'comparable_hotels'=>100]],
    '1:2'=>['2027-01-02'=>['relative_index'=>.91,'hotels'=>45,'comparable_hotels'=>100]],
    '1:3'=>['2027-01-02'=>['relative_index'=>.65,'hotels'=>8,'comparable_hotels'=>50]]];
for($i=0;$i<120;$i++){
    $t=apt($i,($i%3)+1,$i<60?0:3,$i%5!==0);$targets[]=$t;
    foreach($t['hotel_ids'] as $j=>$id)$history[1][$id]=['2027-01-02'=>[120000,100000,500000][$j],'2026-12-26'=>[90000,130000,150000][$j]];
}
$targets[0]['resume_search_id']=99;$targets[0]['resume_attempt_id']=77;
$selected=v2_top500_adaptive_select($targets,$signal,$history,100);
apcheck(count($selected['targets'])===100,'budget fill');
apcheck($selected['targets'][0]['resume_search_id']===99&&$selected['targets'][0]['target_key']===$targets[0]['target_key'],'retained original scope first');
apcheck($selected['lanes']['depth']===24&&$selected['lanes']['monitor']===14&&$selected['lanes']['breadth']===61,'allocation excluding retained');
$parents=[];$cells=[];$deepRoutes=[];
foreach($selected['targets'] as $t){
    $key=$t['_adaptive_parent'];apcheck(!isset($parents[$key]),'one parent per pass');$parents[$key]=true;
    foreach($t['hotel_ids'] as $id)for($d=new DateTimeImmutable($t['date_from']);$d->format('Y-m-d')<=$t['date_to'];$d=$d->modify('+1 day')){
        $k=$t['departure_id'].':'.$t['country_id'].':'.$id.':'.$d->format('Y-m-d');apcheck(!isset($cells[$k]),'unique hotel-day within pass');$cells[$k]=true;
    }
    if($t['_adaptive_lane']==='depth'){
        $deepRoutes[$t['country_id']]=true;
        apcheck($t['date_from']<='2027-01-02'&&$t['date_to']>='2027-01-02'&&(new DateTimeImmutable($t['date_from']))->diff(new DateTimeImmutable($t['date_to']))->days===6,'depth date within actual seven-day scope');
        apcheck($t['hotel_ids'][0]%3===2&&count($t['hotel_ids'])===2,'deep same-date ranking and spread cap');
        apcheck($t['country_id']!==3,'sparse route excluded');
    }
}
apcheck(count($deepRoutes)===2,'depth route fairness');
$noSignal=v2_top500_adaptive_select($targets,[],$history,100);
apcheck($noSignal['lanes']['depth']===0&&count($noSignal['targets'])===100,'unused budget borrowed safely');
$missingHistory=v2_top500_adaptive_select($targets,$signal,[],100);
apcheck($missingHistory['lanes']['depth']===0,'no deep prices inferred outside evidence');
apcheck(v2_top500_adaptive_select($targets,$signal,$history,1)['lanes']['retained']===1,'retained only small budget');
echo "PRICE_ADAPTIVE_FIXTURE_OK 100 budget, retained exact, depth rank/spread, no duplicate cell, no sparse priority, monitor reserved\n";

$ids=range(1,30);
$hotels=array_map(fn($id)=>['id'=>$id,'country_id'=>1,'is_active'=>1],$ids);
$legacy=v2_top500_monthly_plan($ids,$hotels,[['departure_id'=>1,'country_id'=>1]],'2026-12-25',3);
$todayHistory=[1=>[]];foreach($ids as $id)$todayHistory[1][$id]=['2027-01-02'=>100000+$id*100];
$now=200000;
$initial=v2_top500_price21_plan($legacy,[],$todayHistory,$now);
$parent=$initial['targets'][0];
$attempt=static fn($t,$id,$status,$search=0)=>array_replace($t,['id'=>$id,'status'=>$status,'hotel_ids_json'=>json_encode($t['hotel_ids']),
    'nights_from'=>5,'nights_to'=>14,'started_epoch'=>$now-1000,'finished_epoch'=>$now-900,'search_id'=>$search]);
$broadDone=$attempt($parent,1,'success');
$dual=v2_top500_adaptive_dual_plan($legacy,[$broadDone],$todayHistory,$signal,$now,20);
$depth=array_values(array_filter($dual['targets'],fn($t)=>$t['_adaptive_lane']==='depth'));
apcheck(count($depth)===1&&$depth[0]['date_from']<='2027-01-02'&&$depth[0]['date_to']>='2027-01-02','broad success does not block independent cheap-date depth');
$depthDone=$attempt($depth[0],2,'success');
$recheck=v2_top500_adaptive_dual_plan($legacy,[$broadDone,$depthDone],$todayHistory,$signal,$now,20);
apcheck($recheck['lanes']['depth']===0&&$recheck['depth_fresh_cells']>0,'fresh depth itself suppresses repeat');
$active=$attempt($parent,3,'started',7654);
$protected=v2_top500_adaptive_dual_plan($legacy,[$active],$todayHistory,$signal,$now,20);
apcheck($protected['lanes']['retained']===1&&$protected['lanes']['depth']===0&&$protected['depth_protected_cells']>0,'active broad protects depth and preserved ID');
$activeDepth=$attempt($depth[0],4,'started',8877);
$protectedDepth=v2_top500_adaptive_dual_plan($legacy,[$activeDepth],$todayHistory,$signal,$now,20);
apcheck($protectedDepth['lanes']['retained']===1&&$protectedDepth['lanes']['depth']===0&&$protectedDepth['breadth_protected_cells']>0,'active depth protects breadth');
echo "PRICE_ADAPTIVE_DUAL_MASK_OK broad fresh not deep fresh, depth refresh idempotent, both in-flight scopes protected\n";
