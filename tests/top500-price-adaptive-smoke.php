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

/* Regression: a permanent stream of unknown near dates must not consume
 * the complete far reserve. Shift the horizon, keep age, add new near scopes. */
$seenFar=[];$farAges=[];
for($cycle=0;$cycle<4;++$cycle){
    $rotation=[];
    for($i=0;$i<140;$i++){
        $g=apt($i+1000+$cycle*200,1+($i%3),0,false);
        $g['_age']=0;$rotation[]=$g;
    }
    for($i=0;$i<40;$i++){
        $g=apt($i+3000,1+($i%3),3+($i%6),true);
        $g['_age']=$farAges[$i]??1000;
        foreach(['date_from','date_to'] as $field)$g[$field]=(new DateTimeImmutable($g[$field]))->modify("+$cycle day")->format('Y-m-d');
        $rotation[]=$g;
    }
    $p=v2_top500_adaptive_select($rotation,[],[],100,null,3600*(100+$cycle));
    $actualFar=count(array_filter($p['targets'],fn($g)=>($g['_adaptive_lane']??'')==='monitor'&&($g['_price21_window']??0)>1));
    apcheck($actualFar>=7,'independent far reserve with permanent unknown-near stream');
    apcheck($p['monitor_far']===$actualFar,'far plan counter separate from unknown near');
    foreach($p['targets'] as $g)if(($g['_adaptive_monitor']??'')==='far'){
        $i=(int)substr($g['target_key'],strlen('monthly:fixture:'))-3000;
        $farAges[$i]=3600*(100+$cycle);$seenFar[$i]=true;
    }
}
apcheck(count($seenFar)>=24,'far windows rotate across multiple shifted horizons');
echo "PRICE_ADAPTIVE_FAR_ROTATION_OK\n";

/* Regression through the actual final single insertion. Older failed group
 * has a different key; matching hotel and route/date—not its sibling—win. */
$fixture=[];
for($i=0;$i<145;$i++)$fixture[]=apt($i+5000,1,$i<120?0:4,true);
$fixture[0]['resume_search_id']=99;$fixture[0]['resume_attempt_id']=7;
$base=v2_top500_adaptive_select($fixture,[],[],100);
$selected=v2_top500_price21_execution_targets($base['targets']);
$due=v2_top500_price21_execution_targets($fixture);
$recoveryTarget=$fixture[110];$hintTarget=$fixture[111];$missing=[];
foreach(array_merge($recoveryTarget['hotel_ids'],$hintTarget['hotel_ids']) as $id)$missing[$id]=true;
$expiredKey='monthly:old-group';
$expired=[['target_key'=>$expiredKey,'departure_id'=>1,'country_id'=>1,'hotel_ids_json'=>json_encode([$recoveryTarget['hotel_ids'][0]]),
    'date_from'=>$recoveryTarget['date_from'],'date_to'=>$recoveryTarget['date_to']]];
$hints=[];foreach($hintTarget['hotel_ids'] as $id)$hints[$id]=[$hintTarget['date_from']=>'2026-12-24'];
$next=v2_top500_adaptive_coverage_pass($selected,$due,100,$missing,$hints,[$expiredKey=>true],$expired);
apcheck($next[0]['resume_search_id']===99,'coverage retains pending physical search first');
apcheck($next[1]['target_key']===$recoveryTarget['target_key']&&$next[1]['_adaptive_lane']==='recovery','rekeyed expired group prioritized by exact overlapping prior scope');
apcheck($next[2]['target_key']===$hintTarget['target_key'],'historically productive dates prioritized');
apcheck(count($next)===100,'no extra provider starts');
$keys=array_fill_keys(array_column($next,'target_key'),true);
foreach($selected as $g)if(($g['_adaptive_lane']??'')!=='breadth')apcheck(isset($keys[$g['target_key']]),'all retained/depth/monitor preserved');
apcheck(count($keys)===count($next),'no duplicate physical targets in group recovery');
apcheck(v2_top500_adaptive_coverage_pass($selected,$due,100,[],[],[],[])===$selected,'unchanged plan when gaps absent');
$collectorSource=file_get_contents(__DIR__.'/../v2/data/top500-daily-collector-v1.php');
$singleStart=strpos($collectorSource,'function top500_with_singles(');$singleEnd=strpos($collectorSource,'function top500_single_rows(',$singleStart);
apcheck($singleStart!==false&&$singleEnd!==false,'actual final single insertion entrypoint');
eval(substr($collectorSource,$singleStart,$singleEnd-$singleStart));
$singles=[];for($i=0;$i<10;$i++)$singles[]=array_replace(apt($i+9000),['target_key'=>'single:fixture:'.$i]);
$final=top500_with_singles($next,$singles,100);
apcheck(count($final)===100&&$final[0]['resume_search_id']===99,'single insertion respects total and retained');
apcheck(count(array_filter($final,fn($g)=>($g['_adaptive_lane']??'')==='recovery'))===2,'known grouped recovery survives ten singles');
apcheck(count(array_filter($final,fn($g)=>($g['_adaptive_monitor']??'')==='far'))>0,'far reserve survives final single allocation');
apcheck(str_contains($collectorSource,'v2_top500_adaptive_coverage_pass($runtimePrice'), 'real collector calls new coverage pass');
$wrong=$expired;$wrong[0]['country_id']=2;
$negative=v2_top500_adaptive_coverage_pass($selected,$due,100,$missing,$hints,[$expiredKey=>true],$wrong);
apcheck($negative[1]['target_key']===$hintTarget['target_key'],'unrelated route cannot confer expired boost');
echo "PRICE_ADAPTIVE_GROUP_RECOVERY_OK\n";

// With the live calendar anchor, missing near cells outrank an old far
// recovery even if the far hotel has a known historically cheap date.
$near=apt(20001,1,1,true);$far=apt(20002,1,4,true);
$selected=[];for($i=0;$i<8;$i++)$selected[]=array_replace(apt(21000+$i,1,2),['_adaptive_lane'=>'breadth']);
$selected=v2_top500_price21_execution_targets($selected);
$due=v2_top500_price21_execution_targets([$far,$near]);
$missing=array_fill_keys(array_merge($near['hotel_ids'],$far['hotel_ids']),true);
$hints=[];foreach($far['hotel_ids'] as $id)$hints[$id]=[$far['date_from']=>'2026-12-24'];
$expired=[['target_key'=>'monthly:far-expired','departure_id'=>1,'country_id'=>1,'hotel_ids_json'=>json_encode([$far['hotel_ids'][0]]),
    'date_from'=>$far['date_from'],'date_to'=>$far['date_to']]];
$now=strtotime('2026-12-26T00:00:00+03:00');
$next=v2_top500_adaptive_coverage_pass($selected,$due,8,$missing,$hints,['monthly:far-expired'=>true],$expired,$now);
apcheck($next[0]['target_key']===$near['target_key']&&$next[1]['target_key']===$far['target_key'],'closest missing cells before far history');
apcheck(count($next)===8&&count(array_unique(array_column($next,'target_key')))===8,'same supplier budget and no duplicates');
apcheck(str_contains($collectorSource,'$signals,$recovery,$attempts,$now)'), 'native caller supplies real DB clock');
echo "PRICE_ADAPTIVE_NEAREST_GAPS_OK exact due mask, near missing before far, original budget
";

// Completed group searches that omit the same missing hotels get individual
// recovery slots from ordinary breadth only. A single or stale attempt is
// never a justification to expand this lane.
$singleGapStart=strpos($collectorSource,'function top500_repeated_group_gaps(');$singleGapEnd=strpos($collectorSource,'function top500_single_targets(',$singleGapStart);
apcheck($singleGapStart!==false&&$singleGapEnd!==false,'single gap helper scope');eval(substr($collectorSource,$singleGapStart,$singleGapEnd-$singleGapStart));
$clock=strtotime('2026-12-27T04:50:00Z');$miss=array_fill_keys(range(1,30),true);$attempts=[];
foreach([101,102] as $sid)$attempts[]=['criterion'=>'hotel_batch','departure_id'=>1,'status'=>'success','search_id'=>$sid,'finished_epoch'=>$clock-300,'date_from'=>'2026-12-28','date_to'=>'2027-01-17','hotel_ids_json'=>json_encode(range(1,30))];
$attempts[]=['criterion'=>'hotel_batch','departure_id'=>1,'status'=>'empty','search_id'=>103,'finished_epoch'=>$clock-200,'date_from'=>'2026-12-28','date_to'=>'2027-01-03','hotel_ids_json'=>'[1]'];
$attempts[]=['criterion'=>'hotel_batch','departure_id'=>1,'status'=>'success','search_id'=>104,'finished_epoch'=>$clock-37*3600,'date_from'=>'2026-12-28','date_to'=>'2027-01-03','hotel_ids_json'=>'[2]'];
$attempts[]=['criterion'=>'hotel_batch','departure_id'=>1,'status'=>'failure','search_id'=>105,'finished_epoch'=>$clock-60,'date_from'=>'2026-12-28','date_to'=>'2027-01-03','hotel_ids_json'=>'[3]'];
$repeat=top500_repeated_group_gaps($miss,$attempts,$clock);apcheck(count($repeat)===29&&!isset($repeat[1])&&($repeat[2]??0)===2&&($repeat[3]??0)===2,'single reserve repeated exact omissions only');
apcheck(top500_repeated_group_gaps($miss,[$attempts[0]],$clock)===[],'one group not enough');
$ev=top500_single_recovery_evidence($miss,$attempts,[2=>['2027-01-03'=>'2026-12-23 01:00:00'],3=>['2027-09-10'=>'2026-12-23 01:00:00']],$clock);
apcheck(isset($ev['searched'][1],$ev['searched'][2])&&!isset($ev['searched'][3])&&isset($ev['near_hint'][2])&&!isset($ev['near_hint'][3]),'seven-day exact completed individual evidence, near-date hints only');
$older=[];foreach(range(1,28) as $id)$older[]=['criterion'=>'hotel_batch','departure_id'=>1,'status'=>'empty','search_id'=>1000+$id,'finished_epoch'=>$clock-3*86400,'date_from'=>'2026-12-28','date_to'=>'2027-01-03','hotel_ids_json'=>json_encode([$id])];
$wideRepeat=top500_repeated_group_gaps($miss,array_merge($attempts,$older),$clock);
$filter=top500_single_recovery_evidence($miss,array_merge($attempts,$older),[2=>['2027-01-03'=>'2026-12-23 01:00:00']],$clock);
$good=top500_high_yield_groups($wideRepeat,$filter);
apcheck(array_keys($good)===[2,29,30],'do not expand for repeated older empty singles except relevant historical hint');
$g=[];$protected=[];$singlesForRecovery=[];
for($i=0;$i<100;$i++){
    $t=apt(1000+$i);$t['_adaptive_lane']=$i<5?'retained':($i<25?'recovery':($i<50?'depth':($i<65?'monitor':'breadth')));
    if($i<5)$t['resume_search_id']=2000+$i;
    if($i<65)$protected[$t['target_key']]=true;$g[]=$t;
}
for($i=0;$i<20;$i++){$t=apt(2000+$i);$t['target_key']='single:fixture:'.$i;$t['hotel_ids']=[$i+1];$singlesForRecovery[]=$t;}
apcheck(top500_adaptive_single_limit(100,$g,$repeat)===20,'twenty singles within normal breadth budget');
apcheck(top500_adaptive_single_limit(100,$g,[])===10,'unchanged normal single quota');
apcheck(top500_adaptive_single_limit(100,$g,$good)===10,'mostly empty group cohort reverts extra slots to breadth');
apcheck(top500_adaptive_single_limit(100,array_slice($g,0,65),$repeat)===20,'spare budget may be used');
$fullProtected=array_map(static fn($v)=>array_replace($v,['_adaptive_lane'=>'monitor']),$g);apcheck(top500_adaptive_single_limit(100,$fullProtected,$repeat)===0,'no replacement of fixed monitor work');
$finalRecovery=top500_with_singles($g,$singlesForRecovery,100,true);$keys=array_fill_keys(array_column($finalRecovery,'target_key'),true);
apcheck(count($finalRecovery)===100&&!array_diff_key($protected,$keys)&&count(array_filter($finalRecovery,static fn($t)=>str_starts_with($t['target_key'],'single:fixture:')))===20,'fixed lanes retained within equal budget');
$noRoom=top500_with_singles($fullProtected,$singlesForRecovery,100,true);apcheck($noRoom===$fullProtected,'fixed work is not truncated');
echo "PRICE_SINGLE_RECOVERY_FIXTURE_OK 100 budget, repeated groups only, up to 20 singles, fixed lanes preserved\n";

// Annual country scout pilot: same dates and conditions across three arms,
// exact private approval, no blanket coverage for seven-night searches.
$start=strpos($collectorSource,'function top500_scout_key(');$end=strpos($collectorSource,'/** Called only under the installer',$start);
apcheck($start!==false&&$end!==false,'scout helper boundary');eval(substr($collectorSource,$start,$end-$start));
$cfg=json_decode(file_get_contents(__DIR__.'/../scripts/deploy/price-scout-pilot-plan-20261227.json'),true,16,JSON_THROW_ON_ERROR);
$pilotNow=strtotime('2026-12-27T12:15:00Z');$roster=[];$plan=['targets'=>[]];
foreach($cfg['groups'] as $g){$roster=array_merge($roster,$g['scout_ids']);$plan['targets'][]=['departure_id'=>1,'country_id'=>$g['country_id'],'hotel_ids'=>$g['scout_ids']];}
$roster=array_values(array_unique($roster));while(count($roster)<1589)$roster[]=1000000+count($roster);
$normal=[];$fixed=[];for($i=0;$i<100;$i++){
    $t=apt(30000+$i,99,1);$t['_adaptive_lane']=$i<5?'retained':($i<40?'depth':($i<55?'monitor':($i<65?'recovery':'breadth')));
    if($i<5)$t['resume_search_id']=10000+$i;
    if($i<65)$fixed[$t['target_key']]=true;$normal[]=$t;
}
$trial=top500_scout_insert($normal,$plan,$roster,[],$cfg,$pilotNow,100);$trials=array_values(array_filter($trial,static fn($t)=>top500_scout_key($t['target_key'])));
apcheck(count($trial)===100&&count($trials)===24,'8 matched triplets replace only 24 ordinary breadth searches');
apcheck(!array_diff_key($fixed,array_flip(array_column($trial,'target_key'))),'every retained/depth/monitor/recovery preserved');
apcheck(count(array_unique(array_column($trial,'target_key')))===100,'no duplicate target keys');
for($i=0;$i<24;$i+=3){$a=top500_scout_params($trials[$i]);$b=top500_scout_params($trials[$i+1]);$c=top500_scout_params($trials[$i+2]);
    foreach(['countryId','departureId','dateFrom','dateTo','adults','nightsFrom','nightsTo','currency'] as $key)apcheck($a[$key]===$b[$key]&&$a[$key]===$c[$key],'matched terms');
    apcheck($a['nightsFrom']===7&&$a['nightsTo']===7&&!isset($a['hotelIds'])&&!isset($a['priceFrom'])&&count($b['hotelIds'])<=30&&$b['hotelIds']&&!isset($b['priceFrom'])&&!isset($c['hotelIds'])&&$c['priceFrom']>0,'exact three arms');
}
$regular=top500_scout_params($normal[0]);apcheck($regular['nightsFrom']===5&&$regular['nightsTo']===14&&!isset($regular['priceFrom']),'normal unchanged');
apcheck(top500_scout_insert($normal,$plan,$roster,[['target_key'=>$trials[0]['target_key']]],$cfg,$pilotNow,100)===$normal,'attempted one-shot cannot repeat');
$small=$normal;foreach($small as $i=>&$t)if($i>=68)$t['_adaptive_lane']='monitor';unset($t);
$tr=top500_scout_insert($small,$plan,$roster,[],$cfg,$pilotNow,100);apcheck(count(array_filter($tr,fn($t)=>top500_scout_key($t['target_key'])))===3,'small capacity preserves whole matched arms');
$invalid=$cfg;$invalid['groups'][0]['scout_ids'][0]=999999999;apcheck(top500_scout_insert($normal,$plan,$roster,[],$invalid,$pilotNow,100)===$normal,'wrong country/roster fails closed');
$dir=sys_get_temp_dir().'/scout-marker-'.bin2hex(random_bytes(5));mkdir($dir,0700);$path=$dir.'/marker';copy(__DIR__.'/../scripts/deploy/price-scout-pilot-plan-20261227.json',$path);chmod($path,0600);
try{apcheck(top500_scout_read($pilotNow,$path)===$cfg&&top500_scout_read($pilotNow+86400,$path)===null,'exact private marker, bounded natural activation');file_put_contents($path,'{}');apcheck(top500_scout_read($pilotNow,$path)===null,'tampered marker refused');}finally{unlink($path);rmdir($dir);}
apcheck(str_contains($collectorSource,"'nights_from'=>\$nights['nightsFrom']")&&str_contains($collectorSource,"'nights_to'=>\$nights['nightsTo']"),'actual search nights persisted');
apcheck(str_contains($collectorSource,'!top500_scout_key((string)($a[\'target_key\']??\'\'))'),'pilot receipt excluded from ordinary gap ranking');
$g=$cfg['groups'][0];$scope=['date_from'=>$g['from'],'date_to'=>$g['to'],'targets'=>[['criterion'=>'hotel_batch','departure_id'=>1,'country_id'=>$g['country_id'],'hotel_ids'=>$g['scout_ids'],'date_from'=>$g['from'],'date_to'=>$g['to'],'month'=>substr($g['from'],0,7),'target_key'=>'monthly:fixture:scope']]];
$probe=['id'=>1,'target_key'=>$trials[1]['target_key'],'criterion'=>'hotel_batch','departure_id'=>1,'country_id'=>$g['country_id'],'hotel_ids_json'=>json_encode($g['scout_ids']),'date_from'=>$g['from'],'date_to'=>$g['to'],'nights_from'=>7,'nights_to'=>7,'status'=>'success','started_epoch'=>$pilotNow-60,'finished_epoch'=>$pilotNow-1];
apcheck(v2_top500_price21_plan($scope,[$probe],[],$pilotNow)===v2_top500_price21_plan($scope,[],[],$pilotNow),'7-night success never closes ordinary 5–14 fresh cells');
echo "PRICE_ANNUAL_SCOUT_FIXTURE_OK 24 equal-arm starts within 100; exact marker; 7n separate from full coverage; no replay\n";

$refFixture=['version'=>'20261227-v1','anchor'=>'2026-12-28','end'=>'2027-12-27','countries'=>[['id'=>1,'reference_ids'=>range(1,30)],['id'=>2,'reference_ids'=>[]]]];
$refRoutes=[1=>array_fill_keys(range(1,50),true),2=>array_fill_keys([101,102],true)];$now=strtotime('2026-12-27T13:00:00Z');
$w=price_reference_windows($refFixture['anchor'],$refFixture['end'],'2026-12-28');apcheck(count($w)===18&&$w[0]['from']==='2026-12-28'&&$w[0]['to']==='2027-01-17'&&$w[17]['to']==='2027-12-27','full-year');
$plan=price_reference_plan($refFixture,$refRoutes,[],'2026-12-28',$now,100);apcheck(count($plan['targets'])===18&&$plan['coverage']['total']===36&&$plan['targets'][0]['country_id']===1&&$plan['targets'][1]['country_id']===2&&$plan['targets'][1]['hotel_ids']===[101,102],'capacity-roundrobin');
$pilot=['id'=>9,'target_key'=>'monthly:scout7:annual-country-20261227-v1:1:2026-12-28:2027-01-17:cheap30','country_id'=>1,'departure_id'=>1,'date_from'=>'2026-12-28','date_to'=>'2027-01-17','nights_from'=>7,'nights_to'=>7,'hotel_ids_json'=>json_encode(range(1,30)),'status'=>'success','started_epoch'=>$now-600,'finished_epoch'=>$now-500];
$q=price_reference_plan($refFixture,$refRoutes,[$pilot],'2026-12-28',$now,100);apcheck($q['coverage']['confirmed']===1&&$q['targets'][0]['country_id']===2,'reuse-exact-pilot');
foreach(['nights_to'=>14,'hotel_ids_json'=>json_encode(range(2,31)),'date_to'=>'2027-01-16','status'=>'timeout'] as $k=>$v){$q=price_reference_plan($refFixture,$refRoutes,[array_replace($pilot,[$k=>$v])],'2026-12-28',$now,100);apcheck($q['coverage']['confirmed']===0&&$q['targets'][0]['country_id']===1,'wrong-pilot-not-covered-'.$k);}
$target=$plan['targets'][0];$prior=$pilot;$prior['target_key']=$target['target_key'];$prior['status']='started';$prior['finished_epoch']=null;$q=price_reference_plan($refFixture,$refRoutes,[$prior],'2026-12-28',$now,100);apcheck($q['coverage']['active']===1&&$q['targets'][0]['country_id']===2,'no-duplicate-active');
$prior['status']='timeout';$prior['started_epoch']=$now-3600;$q=price_reference_plan($refFixture,$refRoutes,[$prior],'2026-12-28',$now,100);apcheck($q['coverage']['retry']===1&&$q['targets'][0]['country_id']===2,'timeout-cooldown');
$prior['status']='empty';$prior['finished_epoch']=$now-3500;$q=price_reference_plan($refFixture,$refRoutes,[$prior],'2026-12-28',$now,100);apcheck($q['coverage']['empty']===1&&$q['coverage']['confirmed']===1,'empty-is-observed-not-unavailable');
$r=$refRoutes;unset($r[1][1]);$q=price_reference_plan($refFixture,$r,[],'2026-12-28',$now,18);apcheck($q['cohorts']===1&&isset($q['refused'][1])&&count($q['targets'])===18,'route-failure-isolation');
$w=price_reference_windows($refFixture['anchor'],$refFixture['end'],'2026-12-30');apcheck($w[0]['from']==='2026-12-30'&&$w[0]['to']==='2027-01-17','no-past-dates');
echo "PRICE_REFERENCE_PLANNER_OK\n";


$refCfg=json_decode(file_get_contents(__DIR__.'/../scripts/deploy/price-reference-cohorts-20261227.json'),true,16,JSON_THROW_ON_ERROR);
$refRoster=[];$refPlan=['targets'=>[]];$fallback=3000000;
foreach($refCfg['countries'] as $g){$ids=$g['reference_ids'];if(!$ids){for($i=0;$i<$g['roster'];$i++)$ids[]=$fallback++;}$refRoster=array_merge($refRoster,$ids);$refPlan['targets'][]=['departure_id'=>1,'country_id'=>$g['id'],'hotel_ids'=>$ids];}
$refRoster=array_values(array_unique($refRoster));while(count($refRoster)<1589)$refRoster[]=4000000+count($refRoster);
[$refSelection,$refMeta]=top500_reference_insert($normal,$refPlan,$refRoster,[],$refCfg,$pilotNow,100);$refs=array_values(array_filter($refSelection,static fn($t)=>str_starts_with($t['target_key'],'monthly:scout7:annual-reference-')));
apcheck(count($refSelection)===100&&count($refs)===18&&$refMeta['coverage']['total']===270,'annual reference exact 270 cells and 18 of 100');
apcheck(!array_diff_key($fixed,array_flip(array_column($refSelection,'target_key'))),'reference retains all protected lanes');
foreach($refs as $t){$rp=top500_scout_params($t);apcheck($rp['nightsFrom']===7&&$rp['nightsTo']===7&&count($rp['hotelIds'])<=30,'reference exact 7 nights and scoped IDs');}
$dir=sys_get_temp_dir().'/annual-reference-marker-'.bin2hex(random_bytes(5));mkdir($dir,0700);$path=$dir.'/marker';copy(__DIR__.'/../scripts/deploy/price-reference-cohorts-20261227.json',$path);chmod($path,0600);
try{apcheck(top500_reference_read($path)===$refCfg,'reference exact private marker');file_put_contents($path,'{}');apcheck(top500_reference_read($path)===null,'reference marker tamper refused');}finally{unlink($path);rmdir($dir);}
$calendarFixture=$refFixture;$calendarFixture['calendar']=['departure_id'=>1,'anchor'=>$refFixture['anchor'],'end'=>$refFixture['end'],'window_days'=>21,'as_of'=>gmdate('c',$now-10),'expires_at'=>gmdate('c',$now+1000),'windows'=>[1=>array_fill(0,18,0),2=>array_fill(0,18,8)]];
$refCalendar=price_reference_plan($calendarFixture,$refRoutes,[],'2026-12-28',$now,6);apcheck(count($refCalendar['targets'])===6&&$refCalendar['hint_allocated']['empty_hint']===1&&$refCalendar['hint_allocated']['has_dates']===5,'calendar soft reserve, no hard exclusion');
$stale=price_reference_plan($calendarFixture,$refRoutes,[],'2026-12-28',$now+2000,6);apcheck($stale['hint_allocated']['unknown']===6&&$stale['coverage']['total']===36,'stale calendar neutral and full scope retained');
$holdCfg=$refFixture;$holdCfg['heldout']=[['country_id'=>1,'favorable_date'=>'2027-01-04','same_weekday_control'=>'2027-01-11','scope'=>range(31,60)],['country_id'=>2,'favorable_date'=>'2027-01-04','same_weekday_control'=>'2027-01-11','scope'=>range(201,230)],['country_id'=>3,'favorable_date'=>'2027-01-04','same_weekday_control'=>'2027-01-11','scope'=>range(301,330)]];
$holdRoutes=[1=>array_fill_keys(range(1,60),true),2=>array_fill_keys(range(101,130),true)];$held=top500_heldout_targets($holdCfg,$holdRoutes,[],[],'2026-12-28',2);apcheck(count($held)===2&&$held[0]['hotel_ids']===$held[1]['hotel_ids']&&$held[0]['date_from']===$held[0]['date_to']&&$held[1]['date_from']!==$held[0]['date_from'],'matched same-weekday pair replaces only two slots');
apcheck(top500_heldout_targets($holdCfg,$holdRoutes,[['target_key'=>$held[0]['target_key']]],[],'2026-12-28',2)===[],'one attempted arm cannot be replayed or create an unpaired control');
apcheck(top500_heldout_targets($holdCfg,$holdRoutes,[],[],'2026-12-28',1)===[],'insufficient budget cannot split pair');
apcheck(top500_heldout_targets($holdCfg,$holdRoutes,[],[['country_id'=>1,'date_from'=>'2027-01-04','date_to'=>'2027-01-04']],'2026-12-28',2)===[],'retained overlap suppresses whole validation pair');
echo "PRICE_REFERENCE_NATIVE_SMOKE_OK\n";
