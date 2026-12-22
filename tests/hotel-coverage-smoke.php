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
$allGaps=array_fill_keys($ids,true);
$all=[];
foreach (array_chunk($ids,30) as $i=>$batch) $all[]=cohort(100+$i,$batch);
$all=v2_top500_execution_targets($all);
$pass=top500_coverage_pass($all,[],100,0,'',0,$allGaps,[]);
coverage_test(count($pass)===count($all) && count(top500_coverage_ids($pass,$allGaps))===1330,'all catalogue IDs reachable');
$raw=file_get_contents(V2_OFFERS_CANDIDATE_DIR.'/top500-daily-collector-v1.php');
coverage_test(str_contains($raw,'if (!$catalogue && !$resumeOnly') && str_contains($raw,'if ($catalogue && !$resumeOnly)'), 'active scheduled pass cannot open legacy feed');
mt_srand(1330);
for ($run=0;$run<180;++$run) {
    $q=[];$open=mt_rand(0,8);$budget=mt_rand(1,100);$count=mt_rand(10,130);
    for ($i=0;$i<$count;++$i) {
        $row=cohort(200+$i,[$ids[mt_rand(0,1329)]],'2027-03',mt_rand(0,300));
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
echo "HOTEL_COVERAGE_PLAN_OK checks=$checks catalogue=1330 supplier_requests=0 writes=0\n";
