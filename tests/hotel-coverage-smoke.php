<?php
/** Schedule only. Synthetic observations, no supplier, database or publication. */
declare(strict_types=1);
define('V2_OFFERS_CANDIDATE_DIR', realpath(__DIR__.'/../v2/data'));
require V2_OFFERS_CANDIDATE_DIR.'/top500-daily-collector-v1.php';

$checks=0;
function coverage_test(bool $ok, string $reason): void {
    global $checks;
    ++$checks;
    if (!$ok) throw new RuntimeException($reason);
}
function cohort(int $i, array $ids, string $month='2027-03', int $age=100, int $city=1, int $country=4): array {
    return ['target_key'=>'monthly:fixture:'.$i,'criterion'=>'hotel_batch','hotel_ids'=>$ids,
        'country_id'=>$country,'departure_id'=>$city,'month'=>$month,'date_from'=>$month.'-01',
        'date_to'=>$month.'-07','resume_search_id'=>null,'resume_attempt_id'=>null,'_age'=>$age];
}
$ids=v2_offers_catalogue_monitor_ids();
coverage_test(count($ids)===1330 && top500_priorities($ids)===$ids, 'verified catalogue');
coverage_test(top500_priorities([])!==[] && count(top500_priorities([]))<1330,'inactive legacy path');
$telegram=top500_offers_catalogue(1);
coverage_test(count($telegram)===1589 && top500_priorities($telegram)===$telegram && top500_offers_catalogue(2)===[]
    && hash('sha256',implode(',',$telegram))==='b05b6fdbbc37c365e8f2ea0d03d2036a5447130410b1a94cda9965c85cc63c99',
    'exact Moscow catalogue on approved reader');
$extra=hotel_offers_telegram_extra();
coverage_test(array_values(array_diff($telegram,$ids))===$extra,'unchanged MAX scope plus 259 Telegram IDs');

// Run the actual read-only calendar with one Telegram ID already present in TOP500.
$fixture=new PDO('sqlite::memory:');
$fixture->sqliteCreateFunction('CURDATE',static fn()=>'2026-12-23',0);
$fixture->exec('CREATE TABLE catalog_hotels (id INTEGER PRIMARY KEY, country_id INT, country_name TEXT, is_active INT);
    CREATE TABLE anex_hotel_search_mappings (anex_hotel_id INT, catalog_hotel_id INT, match_class TEXT, approval_policy TEXT, enabled INT, scope TEXT);
    CREATE TABLE anex_hotel_decisions (anex_hotel_id INT, decision_status TEXT, catalog_hotel_id INT);
    CREATE TABLE anex_review_pair_exclusions (anex_hotel_id INT, catalog_hotel_id INT);
    CREATE TABLE catalog_departure_countries (departure_id INT, country_id INT, is_active INT);
    CREATE TABLE catalog_departures (id INT, is_active INT);
    CREATE TABLE catalog_countries (id INT, is_active INT);
    INSERT INTO catalog_departure_countries VALUES(1,4,1),(2,4,1),(2,5,1);
    INSERT INTO catalog_departures VALUES(1,1),(2,1);
    INSERT INTO catalog_countries VALUES(4,1),(5,1)');
$fixture->prepare("INSERT INTO anex_hotel_search_mappings VALUES(?,?,'exact_operator_key','owner_exact_operator_key_20260912_v2',1,'preview')")
    ->execute([v2_top500_anex_ids()[0],$extra[0]]);
$insert=$fixture->prepare("INSERT INTO catalog_hotels VALUES(?,4,'Test',1)");
foreach ($telegram as $id) $insert->execute([$id]);
[$expanded,$routes,$verified]=top500_calendar($fixture,2,1,true);
$hotelRows=$fixture->query("SELECT * FROM catalog_hotels")->fetchAll(PDO::FETCH_ASSOC);
$old=v2_top500_monthly_plan([$extra[0]],$hotelRows,$routes,'2026-12-23',2,1,true);
$old=v2_append_published_hotel_monthly_plan($old,$hotelRows,$routes,'2026-12-23',2,1,true);
coverage_test($telegram===$verified && array_slice($expanded['targets'],0,count($old['targets']))===$old['targets']
    && $expanded['published_hotels']['cohorts']['hotel_offers_telegram_v1']['searchable']===258,'preserve prior keys, order, TOP500 overlap');
$first=[];
foreach ($expanded['targets'] as $target) {
    if ($target['date_from']==='2026-12-24') array_push($first,...$target['hotel_ids']);
}
sort($first,SORT_NUMERIC);
coverage_test($first===$telegram && $expanded['max_batch_size']<=30
    && count(array_unique(array_column($expanded['targets'],'target_key')))===$expanded['batch_count'],'complete distinct Moscow targets');
$fixture->exec("UPDATE catalog_hotels SET is_active=0 WHERE id={$extra[1]};
    UPDATE catalog_hotels SET country_id=5 WHERE id={$extra[2]}");
[$partial]=top500_calendar($fixture,2,1,true);
coverage_test($partial['published_hotels']['cohorts']['hotel_offers_telegram_v1']['searchable']===256
    && in_array($extra[1],$partial['missing_catalog_ids'],true)
    && in_array($extra[2],array_column($partial['no_departure_hotels'],'hotel_id'),true),'no inactive mapping or fallback city');
[$other,,$outOfScope]=top500_calendar($fixture,2,2,true);
coverage_test($outOfScope===[] && !isset($other['published_hotels']['cohorts']['hotel_offers_telegram_v1']),'only Moscow expands');
unset($fixture,$insert,$other,$partial,$old,$expanded);
$strict=top500_eligible_filter(2,true);
coverage_test(str_contains($strict,v2_hmp_eligible_where(2)) && str_contains($strict,"TRIM(o.room_type)<>''")
    && str_contains($strict,"TRIM(o.tour_id)<>''") && substr_count($strict,'?')===5, 'exact public terms');
coverage_test(top500_eligible_filter(1,false)===v2_hmp_eligible_where(1),'legacy eligibility');
foreach ([1,10,24] as $n) {
    $sql=top500_price_presence_sql($n);
    coverage_test(substr_count($sql,'LIMIT 1')===$n && substr_count($sql,'?')===4*$n
        && substr_count($sql,'UNION ALL')===$n-1 && substr_count($sql,'FORCE INDEX (idx_price_segment)')===$n,
        'bounded one result per hotel');
    coverage_test(str_contains($sql,str_replace('o.nights BETWEEN 5 AND 14','o.nights IN (5,6,7,8,9,10,11,12,13,14)',
        top500_eligible_filter(1,true))), 'same scope and strict lifetime');
}
foreach ([0,25] as $n) {
    try {top500_price_presence_sql($n);throw new LogicException('invalid presence group');}
    catch (InvalidArgumentException $expected) {++$checks;}
}
$missing=array_fill_keys([265,69179,24744,59604,109335],true);
$hints=[69179=>['2027-05-07'=>'2026-12-16 13:15:00'],24744=>['2027-03-08'=>'2026-12-01 10:00:00']];
$targets=[cohort(0,[143]),cohort(1,[228]),cohort(2,[265,69179,24744], '2027-03',5,2),
    cohort(3,[69179]),cohort(4,[69179],'2027-05'),cohort(5,[265,24744,59604]),
    cohort(6,[265,24744,59604],'2027-06',30),cohort(7,[109335],'2027-02',20,1,7)];
$pass=top500_coverage_pass($targets,[],6,0,'',0,$missing,$hints);
coverage_test($pass===[$targets[4],$targets[6],$targets[7],$targets[0],$targets[1],$targets[2]],'history, breadth, age and ordinary rotation');
coverage_test(count(top500_coverage_ids($pass,$missing))===5,'no post, XML or pairing required');
coverage_test(top500_coverage_ids([$targets[2]],$missing)===[],'other city');
coverage_test(top500_coverage_pass($targets,[],1,0,'',0,$missing,$hints)===[$targets[0]],'single slot');
coverage_test(top500_coverage_pass($targets,[],4,0,'',0,[],$hints)===array_slice($targets,0,4),'recovered');
coverage_test(top500_coverage_pass($targets,[],5,0,'2027-03',4,$missing,$hints)===
    [$targets[5],$targets[3],$targets[0],$targets[1],$targets[2]],'explicit country and month');
coverage_test(top500_coverage_pass($targets,[],10,0,'',7,$missing,$hints)===[$targets[7]],'explicit country');
$resume=cohort(8,[69179]);
$resume['resume_search_id']=711;
$resume['resume_attempt_id']=14;
$page=cohort(9,[]); $page['criterion']='month';
$pass=top500_coverage_pass([$resume,...$targets],[$page],6,1,'',0,$missing,$hints);
coverage_test($pass===[$page,$resume,$targets[6],$targets[7],$targets[0],$targets[1]],'independent page reserve and retained search');
coverage_test(top500_coverage_pass([$resume],[],100,0,'',0,$missing,$hints)===[$resume],'resume only');

// Vietnam, 22–28 January. One expired partial search, 30 hotels, 20 still missing.
// The neighbouring week used to count as coverage for all 20 while the failed week waited.
$vn=[103063,46569,68194,126101,68663,69130,82751,23723,66681,80225,80955,98713,104973,111414,4090,
    22785,22789,23721,82067,4076,4077,131884,70778,126417,52256,65253,15862,41494,74110,113553];
$gaps=array_fill_keys(array_diff($vn,[4076,4077,4090,65253,80225,82067,82751,98713,103063,104973]),true);
$calendar=v2_top500_monthly_plan($vn,array_map(static fn($id)=>['id'=>$id,'country_id'=>16,'is_active'=>1],$vn),
    [['country_id'=>16,'departure_id'=>1]],'2026-12-22',2);
$weeks=array_column($calendar['targets'],null,'date_from');
$expired=$weeks['2027-01-22'];
$key=$expired['target_key'];
coverage_test($key==='monthly:2027-01:2027-01-22:2027-01-28:1:16:ffcbb596b089c7d4'
    && $expired['hotel_ids']===$vn && count($gaps)===20,'exact Vietnam logical group and week');
$now=1800000000;
$attempt=['id'=>17,'criterion'=>'hotel_batch','target_key'=>$key,'departure_id'=>1,'country_id'=>16,
    'date_from'=>'2027-01-22','date_to'=>'2027-01-28','hotel_ids_json'=>json_encode($vn,JSON_THROW_ON_ERROR),
    'status'=>'failure','search_id'=>12345678901,'observations_written'=>766,'rows_received'=>0,
    'started_epoch'=>$now-4500,'finished_epoch'=>$now-900,'error_text'=>'Tourvisor HTTP 410 after 1 attempt(s)'];
$competing=[];
for ($i=0;$i<112;++$i) $competing[]=cohort(1000+$i,[300000+$i],'2027-02',0,1,100+$i);
$prior=['id'=>1,'target_key'=>$weeks['2027-01-15']['target_key'],'status'=>'empty',
    'started_epoch'=>$now-91000,'finished_epoch'=>$now-90000];
$queue=v2_top500_monthly_queue([...$competing,$weeks['2027-01-15'],$expired],[$prior,$attempt],$now,24,$ids);
$due=v2_top500_execution_targets($queue['targets']);
$ordinary=top500_coverage_pass($due,[],100,0,'',0,$gaps,[]);
coverage_test(count($due)===114 && $due[113]['target_key']===$key && $due[113]['resume_search_id']===null
    && $due[113]['resume_attempt_id']===null && v2_top500_execution_targets($queue['targets'],true)===[],
    'expired resource must never be polled again');
coverage_test($ordinary[0]===$due[112] && count(top500_coverage_ids($ordinary,$gaps))===20
    && !in_array($key,array_column($ordinary,'target_key'),true),'control reproduces wrong-week selection');
$recovery=[$key=>true];
$repaired=top500_coverage_pass($due,[],100,0,'',0,$gaps,[],$recovery);
coverage_test($repaired===[$due[113],...array_slice($due,0,99)],'recover exact week once and keep ordinary order');
coverage_test(top500_coverage_pass($due,[],100,0,'2027-02',0,$gaps,[],$recovery)===array_slice($due,0,100),
    'recovery never escapes an explicit month filter');
coverage_test(top500_coverage_pass([$resume,...$due],[$page],6,1,'',0,$gaps,[],$recovery)
    ===[$page,$resume,$due[113],$due[0],$due[1],$due[2]],'page, retained ID, exact week, ordinary slots');

// A packed request contains unrelated logical members. A sibling cannot lend its gap to the failed member.
$packed=v2_top500_execution_targets([cohort(901,[22785],'2027-02',0),cohort(902,[4076]),cohort(903,[22785])]);
$oneGap=[22785=>true];
coverage_test(count($packed)===2 && count($packed[1]['_logical_targets'])===2,'packed sibling fixture');
coverage_test(top500_coverage_pass($packed,[],2,0,'',0,$oneGap,[],['monthly:fixture:902'=>true])===$packed,
    'no recovery if only the unrelated sibling lacks a price');
coverage_test(top500_coverage_pass($packed,[],2,0,'',0,$oneGap,[],['monthly:fixture:903'=>true])===array_reverse($packed),
    'recover a second logical member without splitting or changing the request');

foreach (range(1,4) as $n) {
    coverage_test(top500_expired_candidate(array_replace($attempt,['error_text'=>"Tourvisor HTTP 410 after $n attempt(s)"]),$now),
        'canonical provider expiry after cooldown');
}
coverage_test(top500_expired_candidate($attempt,$now+85499),'inside the 24-hour recovery window');
coverage_test(!top500_expired_candidate($attempt,$now+85500),'end of recovery window');
foreach ([['finished_epoch'=>$now-899],['finished_epoch'=>$now+1],['finished_epoch'=>null],['status'=>'timeout'],
    ['status'=>'success'],['search_id'=>0],['search_id'=>null],['observations_written'=>0],['departure_id'=>2],
    ['criterion'=>'month'],['target_key'=>'page_gap:2027-01'],['error_text'=>null],
    ['error_text'=>'Tourvisor HTTP 404 after 1 attempt(s)'],['error_text'=>'Tourvisor HTTP 503 after 4 attempt(s)'],
    ['error_text'=>'Tourvisor HTTP 410 after 5 attempt(s)'],['error_text'=>"Tourvisor HTTP 410 after 1 attempt(s)\n"],
    ['error_text'=>'response: Tourvisor HTTP 410 after 1 attempt(s)']] as $change) {
    coverage_test(!top500_expired_candidate(array_replace($attempt,$change),$now),'reject non-qualifying recovery');
}

// Run the same failure-count query on an in-memory fixture, with an epoch column for the DB clock.
$fixture=new PDO('sqlite::memory:');
$fixture->sqliteCreateFunction('FROM_UNIXTIME',static fn($epoch)=>(int)$epoch,1);
$fixture->exec('CREATE TABLE tour_matrix_collection_attempts(id INTEGER PRIMARY KEY, target_key TEXT, criterion TEXT, status TEXT, finished_at INTEGER)');
$insert=$fixture->prepare("INSERT INTO tour_matrix_collection_attempts VALUES(?,?,'hotel_batch',?,?)");
$insert->execute([17,$key,'failure',$now-900]);
$insert->execute([16,$key,'success',$now-4000]);
$insert->execute([15,$key,'failure',$now-86400]);
coverage_test(top500_expired_windows($fixture,[$attempt],$now)===$recovery, 'only failed attempts within the last day matter');
coverage_test(top500_expired_windows($fixture,[['id'=>18]+$attempt],$now)===[], 'attempt mismatch cannot promote');
$insert->execute([14,$key,'failure',$now-86000]);
coverage_test(top500_expired_windows($fixture,[$attempt],$now)===[], 'repeat failure does not consume another priority slot');
$fixture=null;
$times=[];
for ($round=0;$round<20;++$round) {
    $times[]=top500_poll_wait($round,2,true,100);
    coverage_test(top500_poll_wait($round,3,false,100)===3,'explicit intervals unchanged');
}
coverage_test(array_slice($times,0,15)===array_fill(0,15,2) && array_slice($times,15)===[4,6,8,10,10],
    'slow partial searches get extra time without extra polls');
coverage_test(top500_poll_wait(19,2,true,11)===2,'no extended sleep near deadline');

$allGaps=array_fill_keys($telegram,true);
$all=[];
foreach (array_chunk($telegram,30) as $i=>$batch) $all[]=cohort(100+$i,$batch);
$all=v2_top500_execution_targets($all);
$pass=top500_coverage_pass($all,[],100,0,'',0,$allGaps,[]);
coverage_test(count($pass)===count($all) && count(top500_coverage_ids($pass,$allGaps))===1589,'all catalogue IDs reachable');
$raw=file_get_contents(V2_OFFERS_CANDIDATE_DIR.'/top500-daily-collector-v1.php');
coverage_test(str_contains($raw,'if (!$catalogue && !$resumeOnly') && str_contains($raw,'if ($catalogue && !$resumeOnly)'), 'active scheduled pass cannot open legacy feed');
mt_srand(1330);
for ($run=0;$run<180;++$run) {
    $q=[];$open=mt_rand(0,8);$budget=mt_rand(1,100);$count=mt_rand(10,130);
    for ($i=0;$i<$count;++$i) {
        $row=cohort(200+$i,[$telegram[mt_rand(0,1588)]],'2027-03',mt_rand(0,300));
        if ($i<$open) {
            $row['resume_search_id']=$i+1;
            $row['resume_attempt_id']=500+$i;
        }
        $q[]=$row;
    }
    $pass=top500_coverage_pass($q,[],$budget,0,'',0,$allGaps,[]);
    $original=array_column($q,null,'target_key');
    coverage_test(count($pass)===min($budget,$count),'same limit');
    coverage_test(array_slice($pass,0,min($open,$budget))===array_slice($q,0,min($open,$budget)),'unchanged resume');
    foreach ($pass as $target) {
        coverage_test(($original[$target['target_key']]??null)===$target,'identical attempt, no duplicate');
        unset($original[$target['target_key']]);
    }
}
// A completed group may omit one or more hotels. The single queue uses the entire
// calendar, does not claim monthly coverage and must never be repacked with groups.
$clock=1797940800;
$batch=array_merge([80955,126417],range(1,28));
$jan=cohort(901,$batch,'2027-01',0,1,16);
$jan['date_from']='2027-01-22'; $jan['date_to']='2027-01-28';
$feb=cohort(902,$batch,'2027-02',0,1,16);
$calendar=['date_from'=>'2026-12-23','targets'=>[$feb,$jan,cohort(903,[29],city:2)]];
$gaps=array_fill_keys(array_diff($batch,[28]),true);
$complete=['target_key'=>$jan['target_key'],'status'=>'success','finished_epoch'=>$clock-60,'id'=>99];
$singles=top500_single_targets($calendar,$batch,$gaps,[],[$complete],[],$clock,100);
coverage_test(count($singles)===10 && count(top500_coverage_ids($singles,$gaps))===9,'one comparison, nine gaps');
$byId=[];
foreach ($singles as $single) {
    $id=$single['hotel_ids'][0];
    $byId[$id]=$single;
    $params=v2_top500_target_search_params($single);
    coverage_test(count($single['_logical_targets'])===1 && $params['hotelIds']===[$id]
        && $params['departureId']===1 && $params['countryId']===16
        && $params['adults']===2 && $params['currency']==='RUB'
        && $params['nightsFrom']===5 && $params['nightsTo']===14
        && $single['target_key']==="single:$id:1:16:2027-01-22:2027-01-28",'one trusted request');
}
coverage_test(count($byId)===10 && isset($byId[80955],$byId[126417],$byId[28]),'paired omissions and comparison');
coverage_test(top500_single_targets($calendar,[],$gaps,[],[],[],$clock,100)===[],'catalogue required');
coverage_test(top500_single_targets($calendar,$batch,$gaps,[],[],[],$clock,100,true)===[],'no fresh resume-only');
coverage_test(top500_single_targets($calendar,$batch,$gaps,[],[],[],$clock,9)===[],'small budget');
$match=$byId[80955];
$attempt=['target_key'=>$match['target_key'],'status'=>'timeout','search_id'=>431,'id'=>111,
    'started_epoch'=>$clock-1800,'finished_epoch'=>$clock-120,'observations_written'=>0,
    'error_text'=>'partial results saved; resume existing search'];
$one=static fn(array $attempts, bool $resumeOnly=false, array $groups=[], array $gap=[80955=>true])=>
    top500_single_targets($calendar,[80955],$gap,[],$attempts,$groups,$clock,100,$resumeOnly);
foreach ([true,false] as $resumeOnly) {
    $again=$one([$attempt],$resumeOnly,[],[]);
    coverage_test(count($again)===1 && $again[0]['resume_search_id']===431 && $again[0]['resume_attempt_id']===111,
        'keep pending search even if a partial has a price');
}
coverage_test(!$one([array_replace($attempt,['error_text'=>null])]),'expired search without confirmed continuation is held, not restarted');
coverage_test(!$one([['status'=>'started','search_id'=>null]+$attempt]),'uncertain start cooldown');
coverage_test(!$one([['status'=>'failure']+$attempt]),'failure cooldown');
coverage_test(!$one([['status'=>'empty']+$attempt]),'do not retry a fresh miss');
$stale=['status'=>'empty','finished_epoch'=>$clock-90000,'started_epoch'=>$clock-90100]+$attempt;
coverage_test($one([$stale])[0]['date_from']===$feb['date_from'],'rotate empty to another week');
$hit=['status'=>'success','observations_written'=>5]+$stale;
coverage_test($one([$hit],false,[],[])[0]['date_from']===$jan['date_from'],'refresh a previously productive week');
$gone=['status'=>'failure','error_text'=>'Tourvisor HTTP 410 after 1 attempt(s)','finished_epoch'=>$clock-1200]+$attempt;
coverage_test(!$one([$gone],true) && $one([$gone])[0]['resume_search_id']===null,'expired search cannot resume');
coverage_test($one([],false,[['hotel_ids'=>[80955]]+$jan])[0]['date_from']===$feb['date_from'],'avoid duplicate standalone group');
$normal=array_fill(0,100,$jan);
foreach ([0,3,95,100] as $retained) {
    $groups=$normal;
    for ($i=0;$i<$retained;++$i) $groups[$i]['resume_search_id']=$i+1;
    $pass=top500_with_singles($groups,$singles,100);
    coverage_test(count($pass)===100 && array_slice($pass,0,$retained)===array_slice($groups,0,$retained)
        && count(array_filter($pass,fn($t)=>str_starts_with($t['target_key'],'monthly:')))>=90,'budget and priority');
}
$tour=['date'=>'2027-01-22','id'=>'a','nights'=>6,'price'=>10000,'currency'=>'RUB','meal'=>['id'=>7],
    'adults'=>2,'childs'=>0,'roomType'=>'DBL'];
$invalid=[];
foreach (['date'=>'2027-01-29','nights'=>15,'currency'=>'EUR','meal'=>99,'adults'=>1,'childs'=>1,
    'roomType'=>' ','id'=>'','price'=>0] as $key=>$value) $invalid[]=[$key=>$value]+$tour;
$room=['id'=>80955,'country'=>16,'tours'=>[$tour]];
coverage_test(top500_single_rows($match,[['id'=>126417]+$room,['country'=>17]+$room,
    array_replace($room,['tours'=>[...$invalid,$tour]])])===[$room],'exclude other hotels, countries, products and parties');

// Traverse a stable missing roster with no network. Never starve the last ID.
$roster=array_slice(v2_offers_catalogue_monitor_ids(),0,239);
$targets=[];
foreach (array_chunk($roster,30) as $i=>$part) $targets[]=cohort(1000+$i,$part);
$history=$tried=[];
for ($hour=0;$hour<24;++$hour) {
    $stamp=$clock+$hour*3600;
    $list=top500_single_targets(['targets'=>$targets,'date_from'=>'2026-12-23'],$roster,
        array_flip($roster),[],$history,[],$stamp,100);
    foreach ($list as $item) {
        $tried[$item['hotel_ids'][0]]=true;
        $history[]=['id'=>count($history)+1,'status'=>'empty','started_epoch'=>$stamp,
            'finished_epoch'=>$stamp+1,'target_key'=>$item['target_key']];
    }
}
coverage_test(count($tried)===239 && count($history)===239,'full first pass without repeated empty windows');
echo "HOTEL_COVERAGE_PLAN_OK checks=$checks catalogue=1589 supplier_requests=0 writes=0\n";
