<?php
/** Resumable TOP500 collection across every month; the historical CLI path is retained. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__.'/db-v1.php';
require_once __DIR__.'/tourvisor-client-v1.php';
require_once __DIR__.'/price-observer-v1.php';
require_once __DIR__.'/hotel-monitor-prices-v1.php';
require_once __DIR__.'/top-hotels-v1.php';
require_once __DIR__.'/top500-monthly-plan-v1.php';
require_once __DIR__.'/published-hotels-monitor-v1.php';
require_once __DIR__.'/seasonal-page-gap-plan-v1.php';

function top500_daily_arg(array $argv, string $name, ?string $fallback = null): ?string
{
    foreach ($argv as $arg) if (str_starts_with($arg, '--'.$name.'=')) return substr($arg, strlen($name)+3);
    return $fallback;
}
function top500_daily_int(array $argv, string $name, int $default, int $min, int $max): int
{
    $n=filter_var(top500_daily_arg($argv,$name,(string)$default),FILTER_VALIDATE_INT);
    return $n===false?$default:max($min,min($max,(int)$n));
}
function top500_daily_search_id(array $payload): ?int
{
    foreach (['searchId','id'] as $key) { $id=filter_var($payload[$key]??null,FILTER_VALIDATE_INT); if($id!==false&&(int)$id>0)return (int)$id; }
    return null;
}
function top500_daily_complete(array $payload): bool
{
    return (int)($payload['progress']??0)>=100 || strtolower(trim((string)($payload['status']??'')))==='complete';
}
function top500_daily_rows(array $payload): array
{
    if(array_is_list($payload))return $payload;
    foreach(['hotels','items','results'] as $key)if(is_array($payload[$key]??null))return $payload[$key];
    throw new RuntimeException('unrecognized Tourvisor result shape; not an empty search');
}
function top500_daily_get(string $path,array $params=[]): array
{
    static $last=0.0;
    $delay=1.05-(microtime(true)-$last);
    if($delay>0)usleep((int)ceil($delay*1000000));
    $last=microtime(true);
    return v2_data_tv_get($path,$params);
}
function top500_daily_fetch_results(int $searchId): array
{
    // Keep the existing result envelope limit; gap searches need cards, not an
    // assertion that every supplier hotel has been returned.
    return top500_daily_rows(top500_daily_get('/tours/search/'.$searchId,['limit'=>100]));
}
function top500_daily_attempt_start(PDO $pdo,array $target): int
{
    $s=$pdo->prepare("INSERT INTO tour_matrix_collection_attempts (criterion,target_key,departure_id,country_id,region_id,hotel_ids_json,date_from,date_to,nights_from,nights_to,status,started_at) VALUES (:criterion,:target_key,:departure,:country,:region,:hotels,:date_from,:date_to,5,14,'started',NOW())");
    $s->execute(['criterion'=>$target['criterion'],'target_key'=>$target['target_key'],'departure'=>$target['departure_id'],'country'=>$target['country_id'],'region'=>$target['region_id']??null,'hotels'=>json_encode($target['hotel_ids'],JSON_THROW_ON_ERROR),'date_from'=>$target['date_from'],'date_to'=>$target['date_to']]);
    return (int)$pdo->lastInsertId();
}
function top500_daily_attempt_finish(PDO $pdo,int $id,string $status,?int $searchId,int $rows,int $written,?string $error=null): void
{
    $s=$pdo->prepare("UPDATE tour_matrix_collection_attempts SET status=:status,search_id=:search_id,rows_received=:rows,observations_written=observations_written+:written,error_text=:error,finished_at=NOW() WHERE id=:id");
    $s->execute(['status'=>$status,'search_id'=>$searchId,'rows'=>max(0,$rows),'written'=>max(0,$written),'error'=>$error!==null?mb_substr($error,0,1000):null,'id'=>$id]);
}
function top500_monthly_attempts(PDO $pdo): array
{
    return $pdo->query("SELECT a.*,UNIX_TIMESTAMP(a.started_at) started_epoch,UNIX_TIMESTAMP(a.finished_at) finished_epoch FROM tour_matrix_collection_attempts a JOIN (SELECT target_key,MAX(id) id FROM tour_matrix_collection_attempts WHERE (target_key LIKE 'monthly:%' OR target_key LIKE 'page_gap:%') AND started_at>=DATE_SUB(NOW(),INTERVAL 7 DAY) GROUP BY target_key) last_attempt ON last_attempt.id=a.id")->fetchAll(PDO::FETCH_ASSOC)?:[];
}

// Bound the transaction to one logical target, never across supplier calls.
// Large targets keep their existing per-row commits to limit lock duration.
function top500_daily_persist(PDO $pdo, array $hotels, callable $observe): array
{
    $rows = 0;
    foreach ($hotels as $hotel) {
        $rows += is_array($hotel['tours']??null) ? count($hotel['tours']) : 0;
        if ($rows>1000) return $observe();
    }
    if ($rows<2 || $pdo->inTransaction()) return $observe();
    if (!$pdo->beginTransaction()) throw new RuntimeException('observation_transaction_unavailable');
    try {
        $result = $observe();
        if (!$pdo->commit()) throw new RuntimeException('observation_commit_failed');
        return $result;
    } finally {
        if ($pdo->inTransaction()) $pdo->rollBack();
    }
}

if (realpath($_SERVER['SCRIPT_FILENAME']??'')!==__FILE__) return;

if (top500_daily_arg($argv, 'resume-only') !== null) {
    throw new InvalidArgumentException('use --resume-only without a value');
}
$resumeOnly = in_array('--resume-only', $argv, true);
$months=top500_daily_int($argv,'months',12,1,18);
$budget=top500_daily_int($argv,'budget',64,1,100);
$gapReserve=$resumeOnly ? 0 : top500_daily_int($argv,'page-gap-reserve',8,0,8);
$maxSeconds=top500_daily_int($argv,'max-seconds',1500,60,1800);
$freshHours=top500_daily_int($argv,'refresh-hours',24,1,72);
$pollAttempts=top500_daily_int($argv,'poll-attempts',20,1,30);
$pollSeconds=top500_daily_int($argv,'poll-seconds',2,1,10);
$departureId=top500_daily_int($argv,'preferred-departure-id',1,1,1000000);
$onlyMonth=(string)top500_daily_arg($argv,'only-month','');
$onlyCountry=top500_daily_int($argv,'only-country',0,0,1000000);
$idleMinutes=top500_daily_int($argv,'if-idle-minutes',0,0,120);
if($onlyMonth!==''&&!preg_match('/^\d{4}-(0[1-9]|1[0-2])$/D',$onlyMonth))throw new InvalidArgumentException('invalid target month');

$pdo=v2_data_db();
// Connection-scoped advisory lock also protects against a manual CLI overlapping
// the scheduled workflow. It is released automatically on process termination.
if((int)$pdo->query("SELECT GET_LOCK('anytour_top500_monthly_v1',0)")->fetchColumn()!==1){echo "TOP500_MONTHLY_BUSY\n";exit;}
$deadline=microtime(true)+$maxSeconds;
try {
    // A server catch-up may fill a missed scheduled pass. Decide while holding the
    // same advisory lock as every supplier run, before creating any attempt.
    if ($idleMinutes > 0) {
        $recent = $pdo->query("SELECT 1 FROM tour_matrix_collection_attempts
            WHERE status IN ('success','empty','timeout') AND criterion='hotel_batch'
              AND target_key LIKE 'monthly:%'
              AND started_at >= DATE_SUB(NOW(),INTERVAL 7 HOUR)
              AND finished_at BETWEEN DATE_SUB(NOW(),INTERVAL $idleMinutes MINUTE) AND NOW()
            LIMIT 1")->fetchColumn();
        if ($recent) {
            echo "TOP500_MONTHLY_RECENT idle_minutes=$idleMinutes\n";
            return;
        }
    }
    $registry=v2_top500_registry($pdo);
    v2_top500_log_resolution($registry);
    $priorityIds=v2_all_hotel_monitor_input_ids($registry);
    // Keep the established published cohorts intact even when TOP500 maps to them.
    $topOnly=array_values(array_diff(v2_priority_hotel_ids($registry),v2_collection_priority_hotel_ids()));
    if(!$priorityIds)throw new RuntimeException('top500 priority list empty');
    $csv=implode(',',array_map('intval',$priorityIds));
    $hotelRows=$pdo->query("SELECT id,country_id,country_name,is_active FROM catalog_hotels WHERE id IN ($csv) ORDER BY id")->fetchAll(PDO::FETCH_ASSOC)?:[];
    $departureRows=$pdo->query("SELECT dc.departure_id,dc.country_id,dc.is_active FROM catalog_departure_countries dc JOIN catalog_departures d ON d.id=dc.departure_id AND d.is_active=1 JOIN catalog_countries c ON c.id=dc.country_id AND c.is_active=1 WHERE dc.is_active=1 ORDER BY dc.country_id,dc.departure_id")->fetchAll(PDO::FETCH_ASSOC)?:[];
    $today=(string)$pdo->query('SELECT CURDATE()')->fetchColumn();
    $plan=v2_top500_monthly_plan($topOnly,$hotelRows,$departureRows,$today,$months,$departureId,true);
    $plan=v2_append_published_hotel_monthly_plan($plan,$hotelRows,$departureRows,$today,$months,$departureId,true);
    if(isset($plan['published_hotels']))echo 'PUBLISHED_HOTEL_MONITOR '.json_encode($plan['published_hotels'],JSON_UNESCAPED_SLASHES)."\n";
    if($onlyMonth!==''&&!in_array($onlyMonth,$plan['months'],true))throw new InvalidArgumentException('target month outside horizon');
    $attempts=top500_monthly_attempts($pdo);$now=(int)$pdo->query('SELECT UNIX_TIMESTAMP()')->fetchColumn();
    $publishedPriorityIds = array_merge(
        v2_sites_hotel_monitor_ids_20261111(),
        v2_published_expansion20_monitor_ids_20261116(),
        v2_published_expansion32_monitor_ids_20261116(),
        v2_published_expansion217_monitor_ids_20261117(),
        v2_published_expansion123_monitor_ids_20261118(),
        v2_published_expansion55_monitor_ids_20261121(),
        v2_published_step3_telegram_monitor_ids_20261210(),
    );
    $queue=v2_top500_monthly_queue($plan['targets'],$attempts,$now,$freshHours,$publishedPriorityIds);
    $gapTargets=[];$gapError=0;
    if($gapReserve>0){
        try{
            require_once dirname(__DIR__).'/seo-core-month-content-v1.php';
            $records=v2_seo_core_month_content_records($now);
            $paths=[];
            foreach($records as $record){$path=(string)($record['path']??'');if(preg_match('~^/country/[a-z0-9-]+/(?:[a-z0-9-]+/)?[a-z]+/$~D',$path)&&is_file(dirname(__DIR__).$path.'index.php'))$paths[]=$path;}
            $freshKeys=$pdo->query("SELECT page_key FROM seo_offer_snapshots WHERE page_type IN ('month','resort_month') AND expires_at>=NOW() AND offer_count>0 AND currency='RUB'")->fetchAll(PDO::FETCH_COLUMN)?:[];
            $gapPlan=v2_seasonal_page_gap_plan($records,$departureRows,$freshKeys,$paths,$today,$months);
            $gapQueue=v2_top500_monthly_queue($gapPlan,$attempts,$now,$freshHours);$gapTargets=$gapQueue['targets'];
            echo 'SEO_PAGE_GAP_PLAN '.json_encode(['published_paths'=>count($paths),'empty_pages'=>count(array_unique(array_column($gapPlan,'page_key'))),'due_windows'=>count($gapTargets),'reserve'=>$gapReserve],JSON_UNESCAPED_SLASHES)."\n";
        }catch(Throwable $e){$gapError=1;fwrite(STDERR,'SEO_PAGE_GAP_PLAN_FAILED code='.$e->getCode().' '.mb_substr($e->getMessage(),0,300)."\n");}
    }
    $executionTargets=v2_top500_execution_targets($queue['targets'], $resumeOnly);
    // Group by the actual departure so a price from a different city cannot mask a gap.
    $idsByDeparture = [];
    foreach ($executionTargets as $target) {
        if ($target['criterion'] !== 'hotel_batch') continue;
        foreach ($target['hotel_ids'] as $id) $idsByDeparture[$target['departure_id']][$id] = true;
    }
    $missingPrices = [];
    foreach ($idsByDeparture as $city => $ids) {
        foreach (array_chunk(array_keys($ids), 100) as $chunk) {
            $where = v2_hmp_eligible_where(count($chunk));
            $query = $pdo->prepare("SELECT DISTINCT o.hotel_id FROM tour_price_observations o WHERE $where");
            $query->execute([...$chunk, $city, $plan['date_from'], $plan['date_to']]);
            foreach (array_diff($chunk, $query->fetchAll(PDO::FETCH_COLUMN)) as $id) $missingPrices[$city][$id] = true;
        }
    }
    // Missing Moscow prices identified by the 8 December PRICE publication audit.
    // Rank these hotels only while their current source has no eligible minimum.
    $publicationPriority = [1 => array_fill_keys([
        1028, 1258, 1474, 1518, 1703, 1712, 2144, 2161, 2948, 2984, 7898,
        11746, 12170, 14130, 22836, 24744, 27647, 28668, 35313, 42509,
        48795, 61241, 68971, 79323, 108317, 118713,
    ], true)];
    // The timer may start while the collector and its helper are deployed separately.
    $feedGaps = null;
    if (!$resumeOnly && !empty($missingPrices[1]) && function_exists('v2_published_feed_price_gaps')) {
        $eligibleHotelIds = array_intersect_key($missingPrices[1], array_fill_keys($publishedPriorityIds, true));
        $feedPath = dirname(__DIR__, 2).'/app.anytoour.ru/feed/hotel-posts-all.xml';
        if ($eligibleHotelIds && is_file($feedPath) && !is_link($feedPath)) {
            $xml = @file_get_contents($feedPath, false, null, 0, V2_PUBLISHED_FEED_MAX_BYTES + 1);
            if ($xml !== false) {
                $feedGaps = v2_published_feed_price_gaps($xml, $eligibleHotelIds);
            }
        }
    }
    $passTargets = v2_seasonal_gap_pass_targets(
        $executionTargets, v2_top500_execution_targets($gapTargets), $budget, $gapReserve,
        $onlyMonth, $onlyCountry, $missingPrices, $publicationPriority, $feedGaps ? [1 => $feedGaps] : [],
    );
    $selectedFeedGaps = [];
    if ($feedGaps) {
        foreach ($passTargets as $target) {
            if ($target['departure_id'] === 1 && $target['criterion'] === 'hotel_batch') {
                $selectedFeedGaps += array_intersect_key($feedGaps, array_flip($target['hotel_ids']));
            }
        }
    }
    echo 'TOP500_PRICE_GAPS '.json_encode(['departure_hotel_pairs_without_eligible_observation'=>array_sum(array_map('count',$missingPrices)),
        'observation_window_hours'=>36,'within_due_hotel_batches'=>true,
        'published_feed_hotels_without_price'=>$feedGaps === null ? null : count($feedGaps),
        'published_feed_hotels_in_pass'=>$feedGaps === null ? null : count($selectedFeedGaps)],JSON_THROW_ON_ERROR)."\n";
    echo 'TOP500_MONTHLY_PLAN '.json_encode(['source_hotels'=>$plan['source_hotel_count'],'searchable_hotels'=>$plan['hotel_count'],'missing_catalog'=>$plan['missing_catalog_ids'],'no_departure'=>$plan['no_departure_hotels'],'months'=>$plan['months'],'window_days'=>7,'total_targets'=>$plan['batch_count'],'fresh'=>$queue['fresh'],'pending'=>$queue['pending'],'budget'=>$budget],JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES)."\n";
    echo 'TOP500_EXECUTION_PLAN '.json_encode(['logical_due'=>count($queue['targets']),'physical_due'=>count($executionTargets),'pass_requests'=>count($passTargets),'hotel_cap'=>30,'request_budget'=>$budget],JSON_UNESCAPED_SLASHES)."\n";
    if ($resumeOnly) {
        echo 'TOP500_RESUME_ONLY stored_searches='.count($passTargets)."\n";
    }
    $processed=0; $logicalProcessed=0; $failed=$gapError; $partial=0; $writtenTotal=0;$gapProcessed=0;
    foreach($passTargets as $target){
        if($processed>=$budget||microtime(true)>=$deadline)break;
        $processed++;if(isset($target['page_key']))$gapProcessed++;
        $searchId=$target['resume_search_id'];
        if ($resumeOnly && $searchId === null) {
            throw new LogicException('resume-only target has no stored search ID');
        }
        $attemptIds=[];$memberWritten=[];$memberRows=[];
        foreach($target['_logical_targets'] as $member){
            $key=$member['target_key'];$attemptIds[$key]=$member['resume_attempt_id']??top500_daily_attempt_start($pdo,$member);
            $memberWritten[$key]=0;$memberRows[$key]=0;
        }
        $logicalProcessed+=count($attemptIds);
        echo 'TOP500_MONTHLY_START key='.$target['target_key'].' resume='.($searchId??0).' logical_targets='.count($attemptIds).' hotels='.count($target['hotel_ids'])."\n";
        try {
            if($searchId===null){
                $searchId=top500_daily_search_id(top500_daily_get('/tours/search',v2_top500_target_search_params($target)));
                if($searchId===null)throw new RuntimeException('no searchId');
                $bind=$pdo->prepare('UPDATE tour_matrix_collection_attempts SET search_id=:search_id WHERE id=:id');
                foreach($attemptIds as $attemptId)$bind->execute(['search_id'=>$searchId,'id'=>$attemptId]);
            }
            $complete=false;
            for($poll=0;$poll<$pollAttempts&&microtime(true)<$deadline;$poll++){
                sleep($pollSeconds);
                if(top500_daily_complete(top500_daily_get('/tours/search/'.$searchId.'/status',['operatorStatus'=>false]))){$complete=true;break;}
            }
            // Incomplete searches can already contain useful trusted prices.
            // Persist them now, but do not label the target complete or empty.
            $rows=top500_daily_fetch_results($searchId);
            if(!$complete)$partial++;
            $remainingTours=50000;
            $outcomes=v2_top500_execution_outcomes($target,$rows,$complete);
            foreach($outcomes as $outcome){
                $member=$outcome['target'];$key=$member['target_key'];$trusted=$outcome['rows'];
                $memberRows[$key]=count($trusted);
                // Disjoint member hotel sets: each returned hotel is observed once.
                // Retain the total per-search 50,000-tour write envelope.
                if($trusted!==[]&&$remainingTours>0){
                    $observed=top500_daily_persist($pdo,$trusted,fn()=>v2_data_observe_search_results($trusted,['searchId'=>$searchId,'departureId'=>(int)$member['departure_id'],'countryId'=>(int)$member['country_id'],'adults'=>2,'childs'=>[],'currency'=>'RUB','source'=>'scheduled_monitor','maxHotels'=>5000,'maxTours'=>$remainingTours]));
                    $memberWritten[$key]=(int)($observed['written']??0);$writtenTotal+=$memberWritten[$key];
                    $remainingTours-=max(0,(int)($observed['seen']??0));
                }
            }
        }catch(Throwable $e){
            foreach($attemptIds as $key=>$attemptId)top500_daily_attempt_finish($pdo,$attemptId,'failure',$searchId,$memberRows[$key],$memberWritten[$key],$e->getMessage());
            $failed++;
            fwrite(STDERR,'TOP500_MONTHLY_ERROR key='.$target['target_key'].' '.str_replace(["\r","\n"],' ',mb_substr($e->getMessage(),0,800))."\n");
            continue;
        }
        // A completion write failure stops the pass; do not repeat uncertain writes.
        foreach($outcomes as $outcome){
            $member=$outcome['target'];$key=$member['target_key'];$status=$outcome['status'];
            top500_daily_attempt_finish($pdo,$attemptIds[$key],$status,$searchId,$memberRows[$key],$memberWritten[$key],$complete?null:'partial results saved; resume existing search');
            echo 'TOP500_MONTHLY_RESULT key='.$key.' status='.$status.' returned_hotels='.$memberRows[$key].' written='.$memberWritten[$key]."\n";
            if(isset($member['page_key']))echo 'SEO_PAGE_GAP_RESULT '.json_encode(['page_key'=>$member['page_key'],'path'=>$member['page_path'],'search_id'=>$searchId,'from'=>$member['date_from'],'to'=>$member['date_to'],'status'=>$status,'returned_hotels'=>$memberRows[$key],'written'=>$memberWritten[$key]],JSON_UNESCAPED_SLASHES)."\n";
        }
    }
    $after=v2_top500_monthly_queue($plan['targets'],top500_monthly_attempts($pdo),(int)$pdo->query('SELECT UNIX_TIMESTAMP()')->fetchColumn(),$freshHours,v2_sites_hotel_monitor_ids_20261111());
    echo 'TOP500_MONTHLY_DONE '.json_encode(['processed'=>$processed,'logical_processed'=>$logicalProcessed,'page_gap_processed'=>$gapProcessed,'failed'=>$failed,'partial'=>$partial,'observations_written'=>$writtenTotal,'fresh_targets'=>$after['fresh'],'pending_targets'=>$after['pending'],'complete'=>$after['pending']===0,'months'=>$after['months']],JSON_UNESCAPED_SLASHES)."\n";
}finally{$pdo->query("SELECT RELEASE_LOCK('anytour_top500_monthly_v1')");}
if($failed>0)exit(2);
