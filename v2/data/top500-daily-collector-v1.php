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
    $s=$pdo->prepare("INSERT INTO tour_matrix_collection_attempts (criterion,target_key,departure_id,country_id,region_id,hotel_ids_json,date_from,date_to,nights_from,nights_to,status,started_at) VALUES (:criterion,:target_key,:departure,:country,:region,:hotels,:date_from,:date_to,:nights_from,:nights_to,'started',NOW())");
    $nights=top500_scout_key((string)($target['target_key']??''))?top500_scout_params($target):['nightsFrom'=>5,'nightsTo'=>14];
    $s->execute(['nights_from'=>$nights['nightsFrom'],'nights_to'=>$nights['nightsTo'],'criterion'=>$target['criterion'],'target_key'=>$target['target_key'],'departure'=>$target['departure_id'],'country'=>$target['country_id'],'region'=>$target['region_id']??null,'hotels'=>json_encode($target['hotel_ids'],JSON_THROW_ON_ERROR),'date_from'=>$target['date_from'],'date_to'=>$target['date_to']]);
    return (int)$pdo->lastInsertId();
}
function top500_daily_attempt_finish(PDO $pdo,int $id,string $status,?int $searchId,int $rows,int $written,?string $error=null): void
{
    $s=$pdo->prepare("UPDATE tour_matrix_collection_attempts SET status=:status,search_id=:search_id,rows_received=:rows,observations_written=observations_written+:written,error_text=:error,finished_at=NOW() WHERE id=:id");
    $s->execute(['status'=>$status,'search_id'=>$searchId,'rows'=>max(0,$rows),'written'=>max(0,$written),'error'=>$error!==null?mb_substr($error,0,1000):null,'id'=>$id]);
}
function top500_monthly_attempts(PDO $pdo): array
{
    return $pdo->query("SELECT a.*,UNIX_TIMESTAMP(a.started_at) started_epoch,UNIX_TIMESTAMP(a.finished_at) finished_epoch FROM tour_matrix_collection_attempts a JOIN (SELECT target_key,MAX(id) id FROM tour_matrix_collection_attempts WHERE (target_key LIKE 'monthly:%' OR target_key LIKE 'page_gap:%' OR target_key LIKE 'single:%') AND started_at>=DATE_SUB(NOW(),INTERVAL 7 DAY) GROUP BY target_key) last_attempt ON last_attempt.id=a.id")->fetchAll(PDO::FETCH_ASSOC)?:[];
}

// Bound the transaction to one logical target, never across supplier calls.
// Large targets keep their existing per-row commits to limit lock duration.
/** Small, explicitly rolled-back result batches may be persisted once more,
 * never re-fetch the supplier. Large autocommit or ambiguous commit outcomes
 * are never replayed. Keep the lock wait bounded and restore session settings. */
function top500_daily_persist(PDO $pdo, array $hotels, callable $observe, ?float $deadline=null): array
{
    $rows=0;
    foreach($hotels as $hotel){
        $rows+=is_array($hotel['tours']??null)?count($hotel['tours']):0;
        if($rows>1000)return $observe();
    }
    if($rows<2||$pdo->inTransaction())return $observe();
    if($deadline===null||$pdo->getAttribute(PDO::ATTR_DRIVER_NAME)!=='mysql'){
        if(!$pdo->beginTransaction())throw new RuntimeException('observation_transaction_unavailable');
        try{$result=$observe();if(!$pdo->commit())throw new RuntimeException('observation_commit_failed');return $result;}
        finally{if($pdo->inTransaction())$pdo->rollBack();}
    }
    $previous=$pdo->query('SELECT @@SESSION.innodb_lock_wait_timeout')->fetchColumn();
    if(!is_numeric($previous)||(int)$previous<1||(int)$previous>1073741824)
        throw new RuntimeException('persistence_lock_timeout_unavailable');
    $previous=(int)$previous;
    $bounded=min($previous,3);
    try {
        if($pdo->exec('SET SESSION innodb_lock_wait_timeout='.$bounded)===false
            ||(int)$pdo->query('SELECT @@SESSION.innodb_lock_wait_timeout')->fetchColumn()!==$bounded)
            throw new RuntimeException('persistence_lock_timeout_unavailable');
        for($attempt=0;$attempt<2;$attempt++){
            if(!$pdo->beginTransaction())throw new RuntimeException('observation_transaction_unavailable');
            $phase='observe';
            try {
                $result=$observe();
                $phase='commit';
                if(!$pdo->inTransaction()||!$pdo->commit())throw new RuntimeException('observation_commit_failed');
                return $result;
            }catch(Throwable $e){
                $driver=$e instanceof PDOException?(int)($e->errorInfo[1]??0):0;
                $rolled=false;
                if($pdo->inTransaction()){
                    try{$rolled=$pdo->rollBack()&&!$pdo->inTransaction();}
                    catch(Throwable $rollbackError){
                        if($pdo->inTransaction())throw $rollbackError;
                    }
                }
                // A server-side deadlock can already have discarded the transaction
                // (even if PDO still reports it active). Do not replay 1213.
                if($phase!=='observe'||!$rolled||$driver!==1205||$attempt!==0||$deadline-microtime(true)<8)throw $e;
                // The exact fetched payload is still owned by the caller.
                // No provider calls, no retry of uncertain commits.
                usleep(250000);
            }
        }
        throw new LogicException('persistence_retry_unreachable');
    }finally{
        try{
            if($pdo->inTransaction()&&!$pdo->rollBack())throw new RuntimeException('persistence_rollback_unconfirmed');
            if($pdo->inTransaction())throw new RuntimeException('persistence_rollback_unconfirmed');
            $pdo->exec('SET SESSION innodb_lock_wait_timeout='.$previous);
            if((int)$pdo->query('SELECT @@SESSION.innodb_lock_wait_timeout')->fetchColumn()!==$previous)
                throw new RuntimeException('persistence_lock_timeout_restore_failed');
        }catch(Throwable $e){throw new RuntimeException('persistence_lock_timeout_restore_failed',0,$e);}
    }
}

/** A collector copied without the approved reader must keep the original schedule. */
function top500_offers_catalogue(int $departureId): array
{
    if ($departureId!==1 || !function_exists('v2_offers_catalogue_monitor_ids')) return [];
    $base=v2_offers_catalogue_monitor_ids();
    $core=__DIR__.'/hotel-offers-core-v1.php';
    if (!$base || !is_file($core) || is_link($core)
        || hash_file('sha256',$core)!=='26db3ea3ba956265087877fdbd3595033dfdeea991908fc2002b491c8101a88e') {
        return $base;
    }
    require_once $core;
    return hotel_offers_telegram_catalogue($base);
}

/** Append only IDs absent from all earlier inputs, without re-keying older batches or attempts. */
function top500_append_telegram(array $plan, array $additional, array $hotels, array $departures, string $today, int $months): array
{
    if (!$additional) return $plan;
    $routes=array_filter($departures,static fn(array $route): bool => (int)($route['departure_id']??0)===1);
    $extra=v2_top500_monthly_plan($additional,$hotels,$routes,$today,$months,1,true);
    $plan['targets']=array_merge($plan['targets'],$extra['targets']);
    foreach (['source_hotel_count','catalog_hotel_count','hotel_count','unavailable_count','missing_catalog_count','no_departure_count'] as $key) {
        $plan[$key]+=$extra[$key];
    }
    foreach (['missing_catalog_ids','no_departure_hotels'] as $key) $plan[$key]=array_merge($plan[$key],$extra[$key]);
    $plan['max_batch_size']=max($plan['max_batch_size'],$extra['max_batch_size']);
    $plan['batch_count']=count($plan['targets']);
    $summary=$plan['published_hotels']??['requested'=>0,'searchable'=>0,'hotel_ids'=>[],'cohorts'=>[]];
    $summary['requested']+=count($additional);
    $summary['searchable']+=$extra['hotel_count'];
    $summary['hotel_ids']=array_merge($summary['hotel_ids'],$additional);
    $state=static fn(int $size,int $active): string => !$active ? 'awaiting_catalog_or_route'
        : ($size===$active ? 'included_in_existing_collector' : 'partially_awaiting_catalog_or_route');
    $summary['cohorts']['hotel_offers_telegram_v1']=['requested'=>count($additional),'searchable'=>$extra['hotel_count'],
        'state'=>$state(count($additional),$extra['hotel_count'])];
    $summary['state']=$state($summary['requested'],$summary['searchable']);
    $plan['published_hotels']=$summary;
    return $plan;
}

/** Owner-approved inactive advertising/PRICE monitoring subset, 27 Dec.
 * Keep raw observations, original publication roster and routes intact. */
function top500_excluded_ids():array {return [269,302,330,342,541,548,560,622,671,731,738,783,796,797,968,1028,1258,1465,1554,1672,1998,2026,2045,2061,2077,2413,2478,2693,2721,2803,2822,2948,2968,2980,2981,2984,2986,2990,3006,3018,3021,3022,3027,3034,3726,3737,4262,4272,4283,4339,4369,4403,7449,7458,7470,7856,7871,7889,7898,7935,8017,8019,8020,8033,8094,8105,8169,9228,9395,9401,11401,12117,12141,12170,12201,13841,13935,15799,15852,15857,15859,15862,16943,17683,20963,22718,22771,22785,22789,22940,23253,23264,23721,23723,23738,23755,23756,23760,24744,24925,27647,28505,28662,28668,32213,32226,32412,33306,33311,35036,36449,37165,37172,37470,38640,40860,40880,40895,40897,40908,40913,41494,42509,42534,42552,43537,43743,44420,44442,44984,45232,45287,45544,45733,46569,47185,47213,47460,47461,47466,49176,49251,49287,50533,50546,50652,51931,52102,52256,53706,54709,55550,55569,55570,56471,57326,57332,57466,57631,58538,58676,60132,60163,60589,60787,60788,61602,61615,61633,62503,62505,62816,62819,63689,63901,64528,64555,64624,64632,64775,65249,65251,66371,66375,66450,66558,66561,66611,66666,67048,68194,68663,69130,69444,70050,70572,70778,71256,72910,74019,74110,74114,74122,74123,74239,74509,75658,75800,76121,76125,76208,77810,78456,78834,79974,80057,80074,80656,80748,80757,80856,81449,82106,82422,82545,82631,82676,83059,97001,99319,99608,100893,102031,102191,102321,102527,102774,103021,103124,103130,103222,103272,103273,103396,103733,103745,104035,104048,104626,108039,108372,109149,109335,109849,109889,110555,110940,111414,111488,111489,112109,112365,112751,112772,113096,113292,113553,113788,115812,115905,116451,116757,116764,116893,118713,121699,125550,125787,126013,126101,126102,126329,126756,127009,127988,128156,128830,129510,130774,131884,132315,143790,158417];}
function top500_exclude_plan(array $plan,array $excluded):array {
 $targets=[];$removed=array_fill_keys($excluded,true);$affected=[];$dropped=0;
 foreach($plan['targets'] as $t){
  if(($t['criterion']??null)!=='hotel_batch'){$targets[]=$t;continue;}
  $old=$t['hotel_ids'];$ids=array_values(array_diff($old,$excluded));
  foreach(array_intersect($old,$excluded) as $id)$affected[$id]=true;
  if(!$ids){++$dropped;continue;}
  if($ids!==$old){$sorted=$ids;sort($sorted,SORT_NUMERIC);$digest=substr(hash('sha256',implode(',',$sorted)),0,16);
   $t['hotel_ids']=$ids;$t['target_key']='monthly:'.$t['month'].':'.$t['date_from'].':'.$t['date_to'].':'.$t['departure_id'].':'.$t['country_id'].':'.$digest;}
  $targets[]=$t;
 }
 $plan['targets']=$targets;$plan['batch_count']=count($targets);
 $plan['excluded_hotels']=count($affected);$plan['excluded_empty_targets']=$dropped;
 $plan['hotel_count']=max(0,(int)$plan['hotel_count']-count($affected));
 if(isset($plan['published_hotels']['hotel_ids'])){
  $list=$plan['published_hotels']['hotel_ids'];$active=array_values(array_diff($list,$excluded));
  $plan['published_hotels']['hotel_ids']=$active;
  $plan['published_hotels']['excluded']=count($list)-count($active);
  $plan['published_hotels']['searchable']=count($active);
 }
 return $plan;
}
function top500_excluded_target(array $target,array $excluded):bool {
 return !empty(array_intersect($target['hotel_ids']??[],$excluded));
}

/** The read-only installation check uses exactly the scheduled calendar and matching rules. */
function top500_calendar(PDO $pdo, int $months, int $departureId, bool $preview = false): array
{
    $registry=v2_top500_registry($pdo);
    if (!$preview) v2_top500_log_resolution($registry);
    elseif (!$registry) throw new RuntimeException('missing_matching_registry');
    $priorityIds=v2_all_hotel_monitor_input_ids($registry);
    // Keep the established published cohorts intact even when TOP500 maps to them.
    $topOnly=array_values(array_diff(v2_priority_hotel_ids($registry),v2_collection_priority_hotel_ids()));
    if(!$priorityIds)throw new RuntimeException('top500 priority list empty');
    $catalogue=top500_offers_catalogue($departureId);
    $additional=array_values(array_diff($catalogue,$priorityIds));
    $csv=implode(',',array_map('intval',array_merge($priorityIds,$additional)));
    $hotelRows=$pdo->query("SELECT id,country_id,country_name,is_active FROM catalog_hotels WHERE id IN ($csv) ORDER BY id")->fetchAll(PDO::FETCH_ASSOC)?:[];
    $departureRows=$pdo->query("SELECT dc.departure_id,dc.country_id,dc.is_active FROM catalog_departure_countries dc JOIN catalog_departures d ON d.id=dc.departure_id AND d.is_active=1 JOIN catalog_countries c ON c.id=dc.country_id AND c.is_active=1 WHERE dc.is_active=1 ORDER BY dc.country_id,dc.departure_id")->fetchAll(PDO::FETCH_ASSOC)?:[];
    $today=(string)$pdo->query('SELECT CURDATE()')->fetchColumn();
    $plan=v2_top500_monthly_plan($topOnly,$hotelRows,$departureRows,$today,$months,$departureId,true);
    $plan=v2_append_published_hotel_monthly_plan($plan,$hotelRows,$departureRows,$today,$months,$departureId,true);
    $plan=top500_append_telegram($plan,$additional,$hotelRows,$departureRows,$today,$months);
    return [$plan,$departureRows,$catalogue];
}

function top500_priorities(array $catalogue): array
{
    if ($catalogue) return $catalogue;
    return array_merge(
        v2_sites_hotel_monitor_ids_20261111(),
        v2_published_expansion20_monitor_ids_20261116(),
        v2_published_expansion32_monitor_ids_20261116(),
        v2_published_expansion217_monitor_ids_20261117(),
        v2_published_expansion123_monitor_ids_20261118(),
        v2_published_expansion55_monitor_ids_20261121(),
    );
}

/** Only catalogue gaps get the strict room and product requirements of hotel_offers_sql(). */
function top500_eligible_filter(int $count, bool $strict): string
{
    $where = v2_hmp_eligible_where($count);
    return $strict ? $where." AND TRIM(o.room_type)<>'' AND TRIM(o.tour_id)<>''" : $where;
}

/** Existence is enough. Never walk the full history of a priced hotel to deduplicate it.
 * A full equality prefix lets MariaDB seek to the 36-hour range of each price segment. */
function top500_price_presence_sql(int $count): string
{
    if ($count<1 || $count>24) throw new InvalidArgumentException('presence_batch');
    $where=str_replace('o.nights BETWEEN 5 AND 14','o.nights IN (5,6,7,8,9,10,11,12,13,14)',
        top500_eligible_filter(1,true),$found);
    if ($found!==1) throw new RuntimeException('presence_contract');
    $one="(SELECT o.hotel_id FROM tour_price_observations o FORCE INDEX (idx_price_segment) WHERE $where LIMIT 1)";
    return implode(' UNION ALL ',array_fill(0,$count,$one));
}

function top500_missing_prices(PDO $pdo, array $byDeparture, array $plan, bool $active): array
{
    $missing = [];
    $presence = [];
    foreach ($byDeparture as $city=>$ids) {
        $strict=$active && $city===1;
        foreach (array_chunk(array_keys($ids), $strict ? 24 : 100) as $chunk) {
            if ($strict) {
                $size=count($chunk);
                $query=$presence[$size]??=$pdo->prepare(top500_price_presence_sql($size));
                $params=[];
                foreach ($chunk as $id) array_push($params,$id,$city,$plan['date_from'],$plan['date_to']);
            } else {
                $where=v2_hmp_eligible_where(count($chunk));
                $query=$pdo->prepare("SELECT DISTINCT o.hotel_id FROM tour_price_observations o WHERE $where");
                $params=[...$chunk,$city,$plan['date_from'],$plan['date_to']];
            }
            $query->execute($params);
            foreach (array_diff($chunk, $query->fetchAll(PDO::FETCH_COLUMN)) as $id) $missing[$city][$id] = true;
        }
    }
    return $missing;
}

/** Previously productive departures guide scheduling only. Never return an amount or write a row.
 * Bound this optional lookup to the missing IDs, the coming calendar and 30 days of history. */
function top500_departure_hints(PDO $pdo, array $missing, array $plan): array
{
    $hints = [];
    foreach (array_chunk(array_keys($missing), 100) as $chunk) {
        $where = str_replace('INTERVAL 36 HOUR','INTERVAL 30 DAY',top500_eligible_filter(count($chunk),true),$count);
        if ($count!==1) return [];
        $q = $pdo->prepare("SELECT o.hotel_id,o.departure_date,MAX(o.observed_at) last_seen
            FROM tour_price_observations o FORCE INDEX (idx_price_hotel_date)
            WHERE $where AND o.observed_at<=DATE_SUB(NOW(),INTERVAL 36 HOUR)
            GROUP BY o.hotel_id,o.departure_date");
        $q->execute([...$chunk, 1, $plan['date_from'], $plan['date_to']]);
        while ($row=$q->fetch(PDO::FETCH_ASSOC)) $hints[$row['hotel_id']][$row['departure_date']]=$row['last_seen'];
    }
    return $hints;
}

function top500_coverage_ids(array $pass, array $missing): array
{
    $seen=[];
    foreach ($pass as $target) {
        if ($target['departure_id']===1 && $target['criterion']==='hotel_batch') {
            $seen+=array_intersect_key($missing,array_flip($target['hotel_ids']));
        }
    }
    return $seen;
}

/** A 410 after a partial result is terminal for the old search, not for its dates.
 * Only the ordinary due queue may supply a new, unbound target after cooldown. */
function top500_expired_candidate(array $attempt, int $now): bool
{
    $age=$now-(int)($attempt['finished_epoch']??0);
    return ($attempt['criterion']??null)==='hotel_batch' && (int)($attempt['departure_id']??0)===1
        && str_starts_with($attempt['target_key']??'','monthly:')
        && ($attempt['status']??null)==='failure' && (int)($attempt['search_id']??0)>0
        && (int)($attempt['observations_written']??0)>0 && $age>=900 && $age<86400
        && preg_match('/\ATourvisor HTTP 410 after [1-4] attempt\(s\)\z/D',$attempt['error_text']??'')===1;
}

/** Latest attempts only. A second failed attempt on the same logical window in
 * 24 hours leaves it in ordinary rotation. Never add, rewrite or restart an attempt. */
function top500_expired_windows(PDO $pdo, array $attempts, int $now): array
{
    $candidates=[];
    foreach ($attempts as $a) {
        if (top500_expired_candidate($a,$now)) $candidates[$a['target_key']]=(int)$a['id'];
    }
    $result=[];
    foreach (array_chunk(array_keys($candidates),64) as $keys) {
        $in=implode(',',array_fill(0,count($keys),'?'));
        $q=$pdo->prepare("SELECT target_key,MAX(id) attempt_id FROM tour_matrix_collection_attempts
            WHERE criterion='hotel_batch' AND target_key IN ($in) AND status='failure'
              AND finished_at>FROM_UNIXTIME(?)
            GROUP BY target_key HAVING COUNT(*)=1");
        $q->execute([...$keys,$now-86400]);
        foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $key=$row['target_key'];
            if (($candidates[$key]??null)===(int)$row['attempt_id']) $result[$key]=true;
        }
    }
    return $result;
}

/** Spread only the last five default status checks of a slow gap search.
 * Keep the original poll count, explicit CLI intervals and overall deadline. */
function top500_poll_wait(int $round, int $delay, bool $spread, float $left): int
{
    if (!$spread || $round<15) return $delay;
    $wait=min(10,$delay+2*($round-14));
    return $left>=$wait+2 ? $wait : $delay;
}

/** Reorder existing due requests only. Respect page slots, pending search IDs and the
 * unchanged half-budget ceiling. The rest always rotates in the original queue order. */
function top500_coverage_pass(array $hotels, array $pages, int $budget, int $reserve,
    string $month, int $country, array $missing, array $hints, array $recovery=[]): array
{
    $base=v2_seasonal_gap_pass_targets($hotels,$pages,$budget,$reserve,$month,$country);
    if (!$missing || $budget<2) return $base;
    $first=$remaining=[];
    foreach ($base as $target) if ($target['criterion']!=='hotel_batch') $first[]=$target;
    foreach ($hotels as $index=>$target) {
        if (($month!=='' && $target['month']!==$month) || ($country && $target['country_id']!==$country)) continue;
        if ($target['resume_search_id']!==null) {
            $first[]=$target;
            if ($target['departure_id']===1) $missing=array_diff_key($missing,array_flip($target['hotel_ids']));
        } else $remaining[$index]=$target;
    }
    $slots=intdiv(max(0,$budget-count($first)),2);
    if (!$slots || !$missing) return $base;
    $matches=$history=$expired=[];
    foreach ($remaining as $index=>$target) {
        if ($target['criterion']!=='hotel_batch' || $target['departure_id']!==1) continue;
        $ids=array_intersect_key(array_flip($target['hotel_ids']),$missing);
        if (!$ids) continue;
        $matches[$index]=$ids;
        // A packed sibling with an expired search must not promote a different hotel's gap.
        if ($recovery) foreach ($target['_logical_targets']??[$target] as $member) {
            if (isset($recovery[$member['target_key']])) {
                $expired[$index]=($expired[$index]??[])+array_intersect_key($ids,array_flip($member['hotel_ids']));
            }
        }
        foreach ($ids as $id=>$_) {
            foreach ($hints[$id]??[] as $date=>$seen) {
                if ($date>=$target['date_from'] && $date<=$target['date_to']) {
                    $history[$index][$id]=max($history[$index][$id]??'', $seen);
                }
            }
        }
    }
    // A hotel gets at most one boost per pass. Prefer the expired window, then a verified date,
    // maximum additional coverage and the least recently attempted eligible window.
    while ($slots-- && $missing && $matches) {
        $best=$score=null;
        foreach ($matches as $index=>$ids) {
            $gain=array_intersect_key($ids,$missing);
            if (!$gain) {unset($matches[$index]); continue;}
            $dates=array_intersect_key($history[$index]??[],$gain);
            $recover=array_intersect_key($expired[$index]??[],$gain);
            $rank=[(int)(bool)$recover,count($dates),count($gain),$dates?max($dates):'',-$remaining[$index]['_age']];
            if ($score===null || $rank>$score) { $best=$index; $score=$rank; }
        }
        if ($best===null) break;
        $first[]=$remaining[$best];
        $missing=array_diff_key($missing,$matches[$best]);
        unset($matches[$best],$remaining[$best]);
    }
    return array_slice(array_merge($first,$remaining),0,$budget);
}

/** A bounded exception to batch collection for gaps and a rotating price comparison.
 * Derive every scope from the verified Moscow calendar, including groups still fresh.
 * Keep independent attempts outside monthly coverage and outside the group packer. */
/** Repeated group requests can omit an individual hotel even on a completed
 * search. Promote only missing hotels with multiple completed group windows
 * in the next 42 days and no recent completed single request. No extra budget. */
function top500_repeated_group_gaps(array $missing,array $attempts,int $now):array {
    $today=(new DateTimeImmutable('@'.$now))->setTimezone(new DateTimeZone('Europe/Moscow'))->setTime(0,0);
    $nearFrom=$today->modify('+1 day')->format('Y-m-d');$nearTo=$today->modify('+42 days')->format('Y-m-d');
    $groups=$singles=[];
    foreach($attempts as $a){
        if((int)($a['departure_id']??0)!==1||($a['criterion']??null)!=='hotel_batch'
            ||!in_array($a['status']??null,['success','empty'],true)||(int)($a['search_id']??0)<1
            ||(int)($a['finished_epoch']??0)<$now-36*3600||(int)($a['finished_epoch']??0)>$now
            ||($a['date_from']??'')>$nearTo||($a['date_to']??'')<$nearFrom)continue;
        $ids=json_decode((string)($a['hotel_ids_json']??''),true);
        if(!is_array($ids)||count($ids)<1||count($ids)>30)continue;
        foreach($ids as $id){if(!is_int($id)||!isset($missing[$id]))continue;
            if(count($ids)===1)$singles[$id]=true;
            else $groups[$id][(int)$a['search_id']]=true;
        }
    }
    $out=[];foreach($groups as $id=>$windows)if(count($windows)>=2&&!isset($singles[$id]))$out[$id]=count($windows);
    return $out;
}
/** Extra breadth is expensive: a recent group-only gap is not a new
 * opportunity if the same hotel already had an individual empty week within
 * the rolling seven days. Preserve a small exploration lane and prioritize
 * verifiable historical Moscow date hints in the next 42 days. */
function top500_single_recovery_evidence(array $missing,array $attempts,array $hints,int $now):array {
    $today=(new DateTimeImmutable('@'.$now))->setTimezone(new DateTimeZone('Europe/Moscow'))->setTime(0,0);
    $from=$today->modify('+1 day')->format('Y-m-d');$to=$today->modify('+42 days')->format('Y-m-d');
    $seen=$hint=[];
    foreach($attempts as $a){
        if((int)($a['departure_id']??0)!==1||($a['criterion']??null)!=='hotel_batch'
            ||!in_array($a['status']??null,['success','empty'],true)||(int)($a['search_id']??0)<1
            ||(int)($a['finished_epoch']??0)<$now-7*86400||(int)($a['finished_epoch']??0)>$now
            ||($a['date_from']??'')>$to||($a['date_to']??'')<$from)continue;
        $ids=json_decode((string)($a['hotel_ids_json']??''),true);
        if(!is_array($ids)||count($ids)!==1||!is_int($ids[0])||!isset($missing[$ids[0]]))continue;
        $seen[$ids[0]]=true;
    }
    foreach($missing as $id=>$_)foreach($hints[$id]??[] as $date=>$at){
        if($date>=$from&&$date<=$to&&is_string($at)&&$at!=='')$hint[$id]=true;
    }
    return ['searched'=>$seen,'near_hint'=>$hint];
}
function top500_high_yield_groups(array $repeat,array $evidence):array {
    return array_filter($repeat,static fn($n,$id)=>!isset($evidence['searched'][$id])||isset($evidence['near_hint'][$id]),ARRAY_FILTER_USE_BOTH);
}
function top500_adaptive_single_limit(int $budget,array $groups,array $repeat):int {
    $base=intdiv($budget,10);if(!$base)return 0;
    $capacity=max(0,$budget-count($groups));
    foreach($groups as $t)if(($t['_adaptive_lane']??null)==='breadth'&&($t['resume_search_id']??null)===null)$capacity++;
    $target=count($repeat)>=2*$base?max($base,min(20,intdiv($budget,5))):$base;
    return min($target,$capacity);
}
/** New missing-price singles use the provider-supported 21-day calendar.
 * Physical started work and cooldowns stay with the original exact key. */
function top500_gap_wide_window(string $from,string $to,array $history,array $hints,int $now,array $reserved=[]):?array{
 $start=DateTimeImmutable::createFromFormat('!Y-m-d',$from);$end=DateTimeImmutable::createFromFormat('!Y-m-d',$to);
 if(!$start||!$end||$start->format('Y-m-d')!==$from||$end->format('Y-m-d')!==$to||$end<$start||$start->diff($end)->days>366)return null;
 $seen=[];$recent=[];
 foreach($history as $a){$finish=(int)($a['finished_epoch']??0);if(!in_array($a['status']??null,['success','empty'],true)||$finish<$now-7*86400||$finish>$now||!isset($a['date_from'],$a['date_to'])||(int)($a['search_id']??0)<1)continue;
  $lo=DateTimeImmutable::createFromFormat('!Y-m-d',$a['date_from']);$hi=DateTimeImmutable::createFromFormat('!Y-m-d',$a['date_to']);if(!$lo||!$hi||$lo->format('Y-m-d')!==$a['date_from']||$hi->format('Y-m-d')!==$a['date_to']||$hi<$lo||$lo->diff($hi)->days>20)continue;
  for($d=max($lo,$start);$d<=min($hi,$end);$d=$d->modify('+1 day')){$k=$d->format('Y-m-d');$seen[$k]=true;if($finish>=$now-129600)$recent[$k]=true;}
 }
 $best=null;$rank=null;$ordinal=0;
 for($d=$start;$d<=$end;$d=$d->modify('+21 days'),++$ordinal){
  $last=min($end,$d->modify('+20 days'));$unseen=0;$hintCount=0;
  foreach($reserved as $a=>$b)if(is_string($a)&&is_string($b)&&$a<=$last->format('Y-m-d')&&$b>=$d->format('Y-m-d'))continue 2;
  for($cursor=$d;$cursor<=$last;$cursor=$cursor->modify('+1 day')){$k=$cursor->format('Y-m-d');if(!isset($seen[$k]))++$unseen;if(!isset($recent[$k])&&isset($hints[$k])&&is_string($hints[$k])&&$hints[$k]!=='')++$hintCount;}
  if(!$unseen&&!$hintCount)continue;
  $score=[($hintCount>0),$ordinal<2,($unseen>0),$hintCount,$unseen,-$ordinal];
  if($rank===null||$score>$rank){$rank=$score;$best=['from'=>$d->format('Y-m-d'),'to'=>$last->format('Y-m-d'),'unseen_days'=>$unseen,'hint_dates'=>$hintCount,'ordinal'=>$ordinal];}
 }
 return $best;
}
/** A completed empty search on unrelated dates must not consume the sole
 * daily turn for a date with real comparable history. This is a narrow
 * internal allocation exception, never an exception to physical-key cooldown.
 * At most one additional non-overlapping near window for an exact prior miss;
 * no extra cycle budget, no pending/unknown/failed/partial retries. */
function top500_gap_priority_window(string $from,string $to,array $history,array $hints,int $now,array $reserved=[]):?array{
 $recentCount=0;$latest=null;
 foreach($history as $a){
  $status=$a['status']??null;$finish=(int)($a['finished_epoch']??0);
  if(!in_array($status,['success','empty'],true))return null;
  if($finish<=0||$finish>$now||(int)($a['search_id']??0)<1)return null;
  if($finish>=$now-86400){++$recentCount;$latest=$a;}
  if($finish>=$now-129600){if(!is_string($a['date_from']??null)||!is_string($a['date_to']??null))return null;
   $lo=$a['date_from'];$hi=$a['date_to'];$left=DateTimeImmutable::createFromFormat('!Y-m-d',$lo);$right=DateTimeImmutable::createFromFormat('!Y-m-d',$hi);
   if(!$left||!$right||$left->format('Y-m-d')!==$lo||$right->format('Y-m-d')!==$hi||$right<$left||$left->diff($right)->days>20)return null;
   $reserved[$lo]=max($hi,$reserved[$lo]??$hi);}
 }
 if($recentCount!==1||($latest['status']??null)!=='empty'||(int)($latest['observations_written']??-1)!==0
    ||(int)$latest['finished_epoch']>$now-3600)return null;
 $start=DateTimeImmutable::createFromFormat('!Y-m-d',$from);$end=DateTimeImmutable::createFromFormat('!Y-m-d',$to);
 if(!$start||!$end||$start->format('Y-m-d')!==$from||$end->format('Y-m-d')!==$to||$end<$start)return null;
 $near=min($end,$start->modify('+41 days'))->format('Y-m-d');
 $nearHints=array_filter($hints,static fn($d)=>is_string($d)&&$d>=$from&&$d<=$near,ARRAY_FILTER_USE_KEY);
 if(!$nearHints)return null;
 $wide=top500_gap_wide_window($from,$near,$history,$nearHints,$now,$reserved);
 return $wide!==null&&$wide['hint_dates']>0?$wide:null;
}

function top500_single_targets(array $plan, array $catalogue, array $missing, array $hints,
    array $attempts, array $groups, int $now, int $budget, bool $resumeOnly=false,bool $adaptive=false): array
{
    $repeat=$adaptive&&!$resumeOnly?top500_repeated_group_gaps($missing,$attempts,$now):[];
    $evidence=$adaptive&&!$resumeOnly?top500_single_recovery_evidence($missing,$attempts,$hints,$now):['searched'=>[],'near_hint'=>[]];
    $highYield=top500_high_yield_groups($repeat,$evidence);
    $limit=$adaptive&&!$resumeOnly?top500_adaptive_single_limit($budget,$groups,$highYield):intdiv($budget,10);
    if (!$limit || !$catalogue) return [];
    $allowed=array_flip($catalogue);
    $last=$seen=$productive=$standalone=$singleHistory=[];
    foreach ($attempts as $a) {
        $key=$a['target_key'];
        if (str_starts_with($key,'monthly:') && $a['status']==='success') $productive[$key]=true;
        if (!str_starts_with($key,'single:')) continue;
        $id=(int)explode(':',$key)[1];
        if (!isset($allowed[$id])) continue;
        $seen[$key]=$a;$singleHistory[$id][]=$a;
        if ((int)$a['id']>(int)($last[$id]['id']??0)) $last[$id]=$a;
    }
    foreach (array_slice($groups,0,$budget) as $group) {
        if (count($group['hotel_ids'])===1 && $group['departure_id']===1) {
            $standalone[$group['hotel_ids'][0]][$group['date_from']]=$group['date_to'];
        }
    }
    $best=$ranks=$priorityWindows=[];
    $anchor=(new DateTimeImmutable($plan['date_from']))->modify('+30 days')->format('Y-m-d');
    $nearTo=(new DateTimeImmutable($plan['date_from']))->modify('+41 days')->format('Y-m-d');
    foreach ($plan['targets'] as $group) {
        if ($group['departure_id']!==1 || $group['criterion']!=='hotel_batch') continue;
        $from=$group['date_from']; $to=$group['date_to']; $country=$group['country_id'];
        $full=(int)substr($to,-2)-(int)substr($from,-2)===6;
        foreach ($group['hotel_ids'] as $id) {
            if (!isset($allowed[$id])) continue;
            $key="single:$id:1:$country:$from:$to";
            $prior=$last[$id]??null;
            $pending=$prior && !in_array($prior['status'],['success','empty'],true);
            if ($resumeOnly && !$pending) continue;
            if ($prior && !$pending && (int)$prior['finished_epoch']>=$now-86400){
                if(!$adaptive||$resumeOnly||!isset($missing[$id]))continue;
                if(!array_key_exists($id,$priorityWindows))$priorityWindows[$id]=top500_gap_priority_window($plan['date_from'],$plan['date_to'],$singleHistory[$id]??[],$hints[$id]??[],$now,$standalone[$id]??[]);
                if($priorityWindows[$id]===null)continue;
            }
            $priorProtected=$pending&&(v2_top500_search_can_resume($prior,$now)||v2_top500_search_in_cooldown($prior,$now));
            if($priorProtected&&$prior['target_key']!==$key)continue;
            if (isset($standalone[$id][$from]) && !$pending) continue;
            // First reproduce the two confirmed omissions from the 22 Dec paired search.
            // No saved quotes. A new search is still required, only in the live calendar.
            $paired=!$prior && $country===16 && $from==='2027-01-22' && $to==='2027-01-28'
                && in_array($id,[80955,126417],true) && isset($missing[$id]);
            $previous=$seen[$key]??null;
            $hit=$prior && $prior['target_key']===$key && $prior['status']==='success'
                && (int)$prior['observations_written']>0;
            $signal='';
            foreach ($hints[$id]??[] as $date=>$at) {
                if ($date>=$from && $date<=$to) $signal=max($signal,$at);
            }
            // Refresh confirmed hits. Rotate completed misses to an untried week.
            // A group omission gets an actual single search in an untried near window,
            // retaining historical date hints and the original paired pilot.
            if($adaptive&&isset($missing[$id]))$rank=[$paired,$hit,$from<=$nearTo&&$to>=$plan['date_from'],!$previous,$signal,$full,
                isset($productive[$group['target_key']]),-(int)str_replace('-','',$from)];
            else $rank=[$paired,$hit,!$previous,$signal,$full,isset($productive[$group['target_key']]),
                $from>=$anchor,$from>=$anchor ? -(int)str_replace('-','',$from) : (int)str_replace('-','',$from)];
            if (isset($ranks[$id]) && $ranks[$id]>=$rank) continue;
            $ranks[$id]=$rank;
            $best[$id]=array_replace($group,['target_key'=>$key,'hotel_ids'=>[$id]]);
        }
    }
    if($adaptive&&!$resumeOnly){
        foreach($best as $id=>$target){
            if(!isset($missing[$id])||($ranks[$id][0]??false))continue; // exact paired pilot unchanged
            $prior=$last[$id]??null;
            if($prior&&!in_array($prior['status']??null,['success','empty'],true))continue; // preserve pending/unknown exact key
            $wide=$priorityWindows[$id]??top500_gap_wide_window($plan['date_from'],$plan['date_to'],$singleHistory[$id]??[],$hints[$id]??[],$now,$standalone[$id]??[]);
            if($wide===null)continue; // no new scope; legacy queue remains authoritative
            $from=$wide['from'];$to=$wide['to'];$country=$target['country_id'];
            $best[$id]=array_replace($target,['target_key'=>"single:$id:1:$country:$from:$to",'date_from'=>$from,'date_to'=>$to,'month'=>substr($from,0,7)]);
        }
    }
    $queue=v2_top500_monthly_queue(array_values($best),array_values($seen),$now);
    $resume=$gaps=$refresh=$sample=[];
    foreach ($queue['targets'] as $target) {
        $id=$target['hotel_ids'][0];
        $order=[!$ranks[$id][0],(int)($last[$id]['started_epoch']??0),$id];
        $item=[$order,$target];
        if ($target['resume_search_id']!==null) $resume[]=$item;
        elseif ($resumeOnly) continue;
        elseif (isset($missing[$id])) {
            if($adaptive)$item[0]=[!$ranks[$id][0],!isset($evidence['near_hint'][$id]),!isset($priorityWindows[$id]),isset($evidence['searched'][$id]),(int)($last[$id]['started_epoch']??0),-($repeat[$id]??0),$id];
            $gaps[]=$item;
        }
        elseif ($ranks[$id][1]) $refresh[]=$item;
        else {
            // Advance the comparison across the whole roster, beyond the seven-day attempt log.
            $item[0][2]=($allowed[$id]+intdiv($now,3600))%count($catalogue);
            $sample[]=$item;
        }
    }
    sort($resume); sort($gaps); sort($refresh); sort($sample);
    // Reserve one rotating comparison and up to one refresh. Unused slots revert to groups.
    $chosen=array_slice(array_merge($resume,array_slice($refresh,0,1),array_slice($sample,0,1),$gaps),0,$limit);
    $result=[];
    foreach ($chosen as [, $target]) $result[]=v2_top500_execution_targets([$target],$resumeOnly)[0];
    return $result;
}

/** Never displace a retained group. Start singles early enough to survive the wall-clock cap. */
function top500_with_singles(array $groups, array $singles, int $budget,bool $adaptive=false): array
{
    if($adaptive){
        // Insert targeted singles only in spare slots or in place of the ordinary
        // unretained breadth tail. Never evict retained, recovery, depth or monitor.
        $drop=max(0,count($groups)+count($singles)-$budget);
        for($i=count($groups)-1;$i>=0&&$drop>0;$i--)if(($groups[$i]['_adaptive_lane']??null)==='breadth'&&($groups[$i]['resume_search_id']??null)===null){array_splice($groups,$i,1);$drop--;}
        if($drop)$singles=array_slice($singles,0,max(0,count($singles)-$drop));
    }
    $offset=0;
    foreach ($groups as $group) {
        if ($group['resume_search_id']===null) break;
        ++$offset;
    }
    // A series of slow searches must not occupy the entire start of the pass.
    $fresh=0;
    foreach ($singles as $single) {
        if ($single['resume_search_id']===null && ++$fresh>3) $offset+=4;
        array_splice($groups,$offset++,0,[$single]);
    }
    return array_slice($groups,0,$budget);
}

/** Reclaim redundant adjacent tiny optional focus slots without changing the
 * already pinned focus planner, ordinary due keys or any physical date range.
 * Optional telemetry cannot prevent the underlying collected pass. */
function top500_focus_adjacent_restore(array $before,array $focus,int $budget):array{
 $alloc=$focus['allocation']??null;$after=$focus['targets']??null;
 if($budget!==100||!is_array($alloc)||!is_array($after)||count($before)>$budget||count($after)>$budget
    ||($alloc['schema']??null)!==1||($alloc['mode']??null)!=='shadow_only'||!is_array($alloc['actual']??null)||count($alloc['actual'])>8
    ||!is_array($alloc['displaced_ordinary']??null)||count($alloc['displaced_ordinary'])>8)return $focus;
 $old=array_column($before,null,'target_key');$new=array_column($after,null,'target_key');
 if(count($old)!==count($before)||count($new)!==count($after))return $focus;
 $insert=array_diff_key($new,$old);$dropped=array_diff_key($old,$new);
 if(count($insert)!==count($alloc['actual'])||count($dropped)!==count($alloc['displaced_ordinary']))return $focus;
 foreach(array_intersect_key($old,$new) as $key=>$target)if($new[$key]!==$target)return $focus;
 $removedKeys=array_column($alloc['displaced_ordinary'],'key');if(count(array_unique($removedKeys))!==count($dropped)||array_diff($removedKeys,array_keys($dropped)))return $focus;
 foreach($dropped as $target)if(($target['_adaptive_lane']??null)!=='breadth'||($target['resume_search_id']??null)!==null)return $focus;
 $seen=[];$deferred=[];$wanted=[];$actual=[];
 foreach($alloc['actual'] as $row){
  $key=$row['key']??null;if(!is_string($key))return $focus;$target=$insert[$key]??null;
  if(!is_string($key)||!is_array($target)||isset($wanted[$key])||isset($deferred[$key])||($target['_adaptive_lane']??null)!=='annual_focus'
     ||($target['resume_search_id']??null)!==null||($target['criterion']??null)!=='hotel_batch'||($target['departure_id']??null)!==1
     ||($target['date_from']??null)!==($row['from']??null)||($target['date_to']??null)!==($row['to']??null)
     ||($target['hotel_ids']??null)!==($row['ids']??null)||($target['country_id']??null)!==($row['country']??null)
     ||($target['region_id']??null)!==($row['region']??null))return $focus;
  $date=$row['from'];$ids=$row['ids'];$country=$row['country'];$region=$row['region'];
  if(is_string($date)&&$date===$row['to']&&is_array($ids)&&count($ids)>=1&&count($ids)<5
     &&is_int($country)&&is_int($region)&&is_int($row['missing_fresh']??null)&&$row['missing_fresh']>0
     &&($row['heldout']??null)===false){
   $day=DateTimeImmutable::createFromFormat('!Y-m-d',$date);if(!$day||$day->format('Y-m-d')!==$date)return $focus;
   $sorted=$ids;sort($sorted,SORT_NUMERIC);$scope=$country.':'.$region.':'.implode(',',$sorted);
   foreach([$day->modify('-1 day')->format('Y-m-d'),$day->modify('+1 day')->format('Y-m-d')] as $adjacent)
    if(isset($seen[$scope][$adjacent])){$deferred[$key]=['key'=>$key,'kept'=>$seen[$scope][$adjacent]];continue 2;}
   $seen[$scope][$date]=$key;
  }
  $wanted[$key]=$target;$actual[]=$row;
 }
 if(!$deferred)return $focus;
 // Rebuild strictly from the originally selected ordinary targets. The
 // focus planner already excluded every cell in these original targets.
 $drop=max(0,count($before)+count($wanted)-$budget);
 if($drop>count($removedKeys))return $focus;
 $remaining=array_fill_keys(array_slice($removedKeys,0,$drop),true);
 $result=[];$restored=[];foreach($before as $target){$key=$target['target_key'];if(isset($remaining[$key]))continue;$result[]=$target;if(isset($dropped[$key]))$restored[]=$key;}
 $offset=0;foreach($result as $i=>$target)if(($target['resume_search_id']??null)!==null||($target['_adaptive_lane']??null)!=='breadth')$offset=$i+1;
 array_splice($result,$offset,0,array_values($wanted));
 if(count($result)>$budget||count(array_unique(array_column($result,'target_key')))!==count($result))return $focus;
 $alloc['actual']=$actual;$alloc['displaced_ordinary']=array_slice($alloc['displaced_ordinary'],0,$drop);
 $alloc['adjacent_deferred']=array_values($deferred);$alloc['restored_ordinary']=$restored;
 return array_replace($focus,['targets'=>$result,'admitted'=>count($wanted),'allocation'=>$alloc]);
}

/** Optional first-rejection counters describe actual returned data, not market availability.
 * Exact selection is unchanged; never emit payloads, price rows or supplier tokens. */
function top500_single_rows(array $target, array $rows, ?array &$audit=null): array
{
    $result=[];$count=static function(string $key)use(&$audit):void{if($audit!==null)$audit[$key]=($audit[$key]??0)+1;};
    foreach ($rows as $hotel) {
        if (!is_array($hotel)) {$count('invalid_hotel_row');continue;}
        if (!v2_top500_target_accepts_hotel($target,$hotel)) {$count('hotel_scope_mismatch');continue;}
        $count('matching_hotel_rows');$tours=[];
        $rawTours=is_array($hotel['tours']??null)?$hotel['tours']:[];
        if(!$rawTours)$count('hotel_without_tours');
        foreach ($rawTours as $tour) {
            $count('raw_tours');
            if (!is_array($tour)) {$count('invalid_tour_row');continue;}
            $date=v2_price_observer_date($tour['date']??null)?->format('Y-m-d');
            $nights=filter_var($tour['nights']??null,FILTER_VALIDATE_INT);
            if (!$date || $date<$target['date_from'] || $date>$target['date_to']) {$count('date_outside');continue;}
            if ($nights<5 || $nights>14) {$count('duration');continue;}
            if (filter_var($tour['adults']??2,FILTER_VALIDATE_INT)!==2 || !in_array($tour['childs']??0,[0,'0',[]],true)) {$count('party');continue;}
            if (($tour['currency']??'RUB')!=='RUB' || !is_numeric($tour['price']??null) || $tour['price']<=0) {$count('currency_price');continue;}
            if (!in_array(v2_price_observer_id($tour['meal']??null),[2,3,4,5,7,9],true)) {$count('meal');continue;}
            if (trim((string)($tour['id']??$tour['tourId']??''))==='') {$count('tour_identity');continue;}
            if (trim((string)($tour['roomType']??''))==='') {$count('room');continue;}
            $tours[]=$tour;$count('accepted_tours');
        }
        if ($tours) {$result[]=array_replace($hotel,['tours'=>$tours]);$count('accepted_hotel_rows');}
    }
    return $result;
}
function top500_gap_returned_ids(array $rows,array $wanted):array{
 $seen=[];foreach($rows as $h){if(!is_array($h))continue;$id=$h['id']??null;if(is_array($id))$id=$id['id']??null;$id=filter_var($id,FILTER_VALIDATE_INT);if($id!==false&&$id>0&&isset($wanted[$id]))$seen[$id]=true;}
 $ids=array_map('intval',array_keys($seen));sort($ids,SORT_NUMERIC);return $ids;
}

/** Bounded one-shot annual scout pilot. Exact selected sample and dates are
 * approved separately; cannot replace verified full 5–14 night coverage. */
function top500_scout_key(string $key): bool { return str_starts_with($key,'monthly:scout7:annual-country-20261227-v1:')||str_starts_with($key,'monthly:scout7:annual-reference-20261227-v1:')||str_starts_with($key,'monthly:scout7:annual-heldout-20261227-v1:'); }
/** Pure planner for one fixed annual reference sweep. No I/O, supplier calls or writes.
 * The raw catalogue roster defines route membership. A missing/stale reference cohort cannot
 * close ordinary price coverage or exclude another hotel's future search. */
function price_reference_windows(string $anchor,string $end,string $tomorrow): array {
 $a=DateTimeImmutable::createFromFormat('!Y-m-d',$anchor);$z=DateTimeImmutable::createFromFormat('!Y-m-d',$end);$t=DateTimeImmutable::createFromFormat('!Y-m-d',$tomorrow);
 if(!$a||!$z||!$t||$a->format('Y-m-d')!==$anchor||$z->format('Y-m-d')!==$end||$t->format('Y-m-d')!==$tomorrow||$a->diff($z)->days!==364||$z<$a)return [];
 $out=[];for($i=0;$i<18;$i++){$from=$a->modify('+'.($i*21).' days');if($from>$z)break;$to=min($z,$from->modify('+20 days'));if($to<$t)continue;$out[]=['ordinal'=>$i,'anchor'=>$from->format('Y-m-d'),'from'=>max($from,$t)->format('Y-m-d'),'to'=>$to->format('Y-m-d')];}return $out;
}
function price_reference_cohorts(array $config,array $routes): array {
 $out=[];$refused=[];
 foreach($config['countries']??[] as $g){$id=$g['id']??null;$known=$routes[$id]??[];$ref=$g['reference_ids']??[];
  if(!is_int($id)||$id<1||isset($out[$id])||isset($refused[$id])||!is_array($known)||!$known||!is_array($ref)||count($ref)>30||count($ref)!==count(array_unique($ref))||array_filter($ref,static fn($x)=>!is_int($x)||$x<1)){if(is_int($id))$refused[$id]='identity';continue;}
  // Five small unranked countries get full monitored reference coverage, rather than a false "unavailable" label.
  $basis='historical_rank';if(!$ref){if(count($known)>30){$refused[$id]='needs_ranking';continue;}$ref=array_map('intval',array_keys($known));$basis='unranked_all';}
  if(array_diff_key(array_fill_keys($ref,true),$known)){$refused[$id]='roster_changed';continue;}sort($ref,SORT_NUMERIC);$out[$id]=['ids'=>$ref,'basis'=>$basis,'roster'=>count($known)];
 }
 return ['cohorts'=>$out,'refused'=>$refused];
}
/** Route calendar is a scheduling hint, not a proof of availability. Invalid
 * or stale hints are neutral. Always reserve a lane for dates absent in a fresh hint. */
function price_reference_hint(array $config,int $country,array $window,int $now):string {
 $cal=$config['calendar']??null;if(!is_array($cal)||($cal['departure_id']??null)!==1||($cal['anchor']??null)!==($config['anchor']??null)||($cal['end']??null)!==($config['end']??null)||($cal['window_days']??null)!==21)return 'unknown';
 $asOf=strtotime((string)($cal['as_of']??''));$expires=strtotime((string)($cal['expires_at']??''));if(!$asOf||!$expires||$asOf>$now||$expires<=$now||$expires-$asOf>21600)return 'unknown';
 $counts=$cal['windows'][(string)$country]??null;if(!is_array($counts)||count($counts)!==18||!array_is_list($counts))return 'unknown';
 foreach($counts as $i=>$n)if(!is_int($n)||$n<0||$n>($i===17?8:21))return 'unknown';
 return $counts[$window['ordinal']]===0?'empty_hint':'has_dates';
}
function price_reference_order(array $targets,int $capacity):array {
 if($capacity<=0)return [];
 $preferred=[];$empty=[];foreach($targets as $t){if(($t['_reference_calendar_hint']??'unknown')==='empty_hint')$empty[]=$t;else $preferred[]=$t;}
 if(!$preferred||!$empty)return array_slice($targets,0,$capacity);
 $reserve=max(1,intdiv($capacity,6));$takePreferred=min(count($preferred),max(0,$capacity-$reserve));$takeEmpty=min(count($empty),$capacity-$takePreferred);
 $out=array_merge(array_slice($preferred,0,$takePreferred),array_slice($empty,0,$takeEmpty));
 if(count($out)<$capacity)$out=array_merge($out,array_slice($preferred,$takePreferred,$capacity-count($out)));
 return $out;
}
function price_reference_key(int $country,array $window,string $version,array $ids):string {
 return 'monthly:scout7:annual-reference-'.$version.':'.$country.':'.$window['anchor'].':'.$window['to'].':'.substr(hash('sha256',implode(',',$ids)),0,16);
}
/** Reference tasks consume only explicitly unretained breadth tail. A start/timeout
 * is not a success; do not duplicate still-active provider work and do not close
 * normal 5–14-night coverage. Empty complete searches are observed unknown days,
 * retained for a revisit after the first sweep, never a permanent exclusion. */
function price_reference_plan(array $config,array $routes,array $attempts,string $tomorrow,int $now,int $capacity):array {
 $capacity=max(0,min(18,$capacity));$co=price_reference_cohorts($config,$routes);$windows=price_reference_windows((string)($config['anchor']??''),(string)($config['end']??''),$tomorrow);$version=(string)($config['version']??'');
 if(!preg_match('/\A[0-9a-z-]{1,48}\z/D',$version)||!$windows)return ['targets'=>[],'cohorts'=>count($co['cohorts']),'refused'=>$co['refused'],'coverage'=>[]];
 $latest=[];foreach($attempts as $a){$k=$a['target_key']??null;if(!is_string($k))continue;
  // Reuse a completed exact pilot reference search only when its country, seven-night
  // duration, dates and sorted sample match the annual cell byte-for-byte.
  if(str_starts_with($k,'monthly:scout7:annual-country-20261227-v1:')&&str_ends_with($k,':cheap30')){
   $country=(int)($a['country_id']??0);$ids=json_decode((string)($a['hotel_ids_json']??'[]'),true);if(!isset($co['cohorts'][$country])||!is_array($ids)||!in_array($a['status']??null,['success','empty'],true)||(int)($a['departure_id']??0)!==1||(int)($a['nights_from']??0)!==7||(int)($a['nights_to']??0)!==7||empty($a['finished_epoch']))continue;
   $ids=array_map('intval',$ids);sort($ids,SORT_NUMERIC);if($ids!==$co['cohorts'][$country]['ids'])continue;
   $matches=array_values(array_filter($windows,static fn($w)=>is_string($a['date_from']??null)&&$a['date_from']>=$w['anchor']&&$a['date_from']<=$w['from']&&$w['to']===($a['date_to']??null)));if(count($matches)!==1)continue;$k=price_reference_key($country,$matches[0],$version,$ids);
  }elseif(!str_starts_with($k,'monthly:scout7:annual-reference-'))continue;$id=(int)($a['id']??0);if(!isset($latest[$k])||(int)($latest[$k]['id']??0)<$id)$latest[$k]=$a;}
 $new=[];$retry=[];$revisit=[];$coverage=['total'=>0,'confirmed'=>0,'empty'=>0,'active'=>0,'retry'=>0,'unseen'=>0,'revisit_due'=>0];
 // Round robin across countries per 21-day window, not entire year for one country at a time.
 // After a complete sweep, revisit empty/timeout windows and stale evidence through separate ordinary scheduling.
 foreach($windows as $w)foreach($co['cohorts'] as $country=>$g){++$coverage['total'];$key=price_reference_key($country,$w,$version,$g['ids']);$a=$latest[$key]??null;
  $receiptIds=is_array($a)?json_decode((string)($a['hotel_ids_json']??'[]'),true):null;if(is_array($receiptIds)){$receiptIds=array_map('intval',$receiptIds);sort($receiptIds,SORT_NUMERIC);}
  $terminal=is_array($a)&&in_array($a['status']??null,['success','empty'],true)&&(int)($a['finished_epoch']??0)>0&&(int)$a['finished_epoch']<=$now&&(int)($a['departure_id']??0)===1&&(int)($a['country_id']??0)===$country&&(int)($a['nights_from']??0)===7&&(int)($a['nights_to']??0)===7&&$receiptIds===$g['ids']&&is_string($a['date_from']??null)&&$a['date_from']>=$w['anchor']&&$a['date_from']<=$w['from']&&($a['date_to']??null)===$w['to'];
  $t=['criterion'=>'hotel_batch','target_key'=>$key,'month'=>substr($w['from'],0,7),'departure_id'=>1,'country_id'=>$country,'region_id'=>null,'hotel_ids'=>$g['ids'],'date_from'=>$w['from'],'date_to'=>$w['to'],'resume_search_id'=>null,'resume_attempt_id'=>null,'_adaptive_lane'=>'scout_reference','_scout_arm'=>'cheap30','_reference_calendar_hint'=>price_reference_hint($config,$country,$w,$now)];$t['_logical_targets']=[$t];
  if($terminal){++$coverage['confirmed'];$empty=$a['status']==='empty';if($empty)++$coverage['empty'];$age=$now-(int)$a['finished_epoch'];if($age>=($empty?259200:604800)){++$coverage['revisit_due'];$revisit[]=$t;}continue;}
  $started=(int)($a['started_epoch']??0);if($a!==null&&($started<=0||$started>$now||$now-$started<1200)){++$coverage['active'];continue;}
  if($a===null){++$coverage['unseen'];$new[]=$t;}else{++$coverage['retry'];if($now-$started>=86400)$retry[]=$t;}
 }
 // A failed/partial prior search must cool down and must not starve untouched cells.
 $picked=price_reference_order(array_merge($new,$retry,(!$new&&!$retry?array_slice($revisit,0,6):[])),$capacity);$hintCounts=['has_dates'=>0,'empty_hint'=>0,'unknown'=>0];foreach($picked as $t)++$hintCounts[$t['_reference_calendar_hint']];
 return ['targets'=>$picked,'hint_allocated'=>$hintCounts,'cohorts'=>count($co['cohorts']),'refused'=>$co['refused'],'coverage'=>$coverage];
}

function top500_scout_read(int $now,string $path='/var/www/anytoour/data/hotel-price-monitor/annual-scout-pilot-v1.json'): ?array
{
    clearstatcache(true,$path);$dir=@lstat(dirname($path));$before=@lstat($path);
    if(!$dir||!$before||realpath(dirname($path))!==dirname($path)||realpath($path)!==$path
        ||($dir['mode']&0177777)!==0040700||($before['mode']&0177777)!==0100600||$before['uid']!==$dir['uid']||$before['nlink']!==1||$before['size']>4096)return null;
    $f=@fopen($path,'rb');if(!$f)return null;
    try{$s=fstat($f);if(!$s||$s['ino']!==$before['ino']||$s['dev']!==$before['dev'])return null;$raw=stream_get_contents($f,4097);}
    finally{fclose($f);}
    if(!is_string($raw)||hash('sha256',$raw)!=='23d9a6c09911c705fecf781eab6804c624c2771dfd8d2dee112e12a9d4793121')return null;
    $cfg=json_decode($raw,true,16,JSON_THROW_ON_ERROR);
    return ($cfg['schema']??null)===1&&($cfg['pilot_id']??null)==='annual-country-20261227-v1'&&$now>=strtotime($cfg['not_before'])&&$now<strtotime($cfg['expires_at'])?$cfg:null;
}
function top500_scout_params(array $target):array
{
    $params=v2_top500_target_search_params($target);
    if(!top500_scout_key((string)($target['target_key']??'')))return $params;
    $arm=$target['_scout_arm']??null;
    if(!in_array($arm,['country','cheap30','upper_band'],true)||($target['departure_id']??null)!==1
        ||($target['criterion']??null)!==($arm==='cheap30'?'hotel_batch':'month'))throw new InvalidArgumentException('scout_scope');
    $params['nightsFrom']=$params['nightsTo']=7;
    if($arm==='upper_band'){
        $price=$target['_scout_price_from']??null;if(!is_int($price)||$price<1)throw new InvalidArgumentException('scout_price');$params['priceFrom']=$price;
    }
    return $params;
}
function top500_scout_insert(array $selected,array $plan,array $catalogue,array $attempts,?array $cfg,int $now,int $budget):array
{
    if($cfg===null||$budget!==100||count($catalogue)!==1589)return $selected;
    foreach($attempts as $a)if(top500_scout_key((string)($a['target_key']??'')))return $selected; // never replay an attempted pilot
    $known=array_fill_keys($catalogue,true);$routes=[];$retained=[];$breadth=[];
    foreach($plan['targets'] as $t)if(($t['departure_id']??null)===1)foreach($t['hotel_ids']??[] as $id)if(isset($known[$id]))$routes[$t['country_id']][$id]=true;
    foreach($selected as $i=>$t){if(($t['resume_search_id']??null)!==null)$retained[]=$t;
        elseif(($t['_adaptive_lane']??null)==='breadth')$breadth[]=$i;}
    $today=(new DateTimeImmutable('@'.$now))->setTimezone(new DateTimeZone('Europe/Moscow'))->setTime(0,0);
    $first=$today->modify('+1 day')->format('Y-m-d');$last=$today->modify('+365 days')->format('Y-m-d');
    $capacity=min(8,intdiv(count($breadth)+max(0,$budget-count($selected)),3));
    $pilot=[];$groups=[];
    if(count($cfg['groups']??[])!==8)return $selected;
    foreach($cfg['groups'] as $g){if(count($groups)>=$capacity)break;
        $country=$g['country_id']??null;$from=$g['from']??null;$to=$g['to']??null;$ids=$g['scout_ids']??[];$price=$g['price_from']??null;
        if(!is_int($country)||!isset($routes[$country])||!is_int($price)||$price<1||!is_array($ids)||!$ids||count($ids)>30||count($ids)!==count(array_unique($ids))
            ||array_filter($ids,static fn($id)=>!is_int($id))||array_diff_key(array_fill_keys($ids,true),$routes[$country])||!is_string($from)||!is_string($to)||$from<$first||$to>$last||$to<$from)return $selected;
        $a=DateTimeImmutable::createFromFormat('!Y-m-d',$from);$b=DateTimeImmutable::createFromFormat('!Y-m-d',$to);
        if(!$a||!$b||$a->format('Y-m-d')!==$from||$b->format('Y-m-d')!==$to||$a->diff($b)->days>20)return $selected;
        foreach($retained as $t)if(($t['country_id']??null)===$country&&$t['date_from']<=$to&&$t['date_to']>=$from)continue 2;
        $groups[]=[$country,$from,$to];sort($ids,SORT_NUMERIC);
        foreach(['country','cheap30','upper_band'] as $arm){
            $t=['criterion'=>$arm==='cheap30'?'hotel_batch':'month','target_key'=>'monthly:scout7:annual-country-20261227-v1:'.$country.':'.$from.':'.$to.':'.$arm,'month'=>substr($from,0,7),
                'departure_id'=>1,'country_id'=>$country,'region_id'=>null,'hotel_ids'=>$arm==='cheap30'?$ids:[],
                'date_from'=>$from,'date_to'=>$to,'resume_search_id'=>null,'resume_attempt_id'=>null,'_adaptive_lane'=>'scout_'.$arm,'_scout_arm'=>$arm];
            if($arm==='upper_band')$t['_scout_price_from']=$price;
            $pilot[]=array_replace($t,['_logical_targets'=>[$t]]);
        }
    }
    if(!$pilot)return $selected;
    $drop=max(0,count($selected)+count($pilot)-$budget);$rank=[];
    foreach($breadth as $i){$t=$selected[$i];$overlap=0;foreach($groups as [$country,$from,$to])if(($t['country_id']??null)===$country&&$t['date_from']<=$to&&$t['date_to']>=$from){$overlap=1;break;}$rank[]=[$overlap,$i];}
    rsort($rank);$remove=array_fill_keys(array_column(array_slice($rank,0,$drop),1),true);
    $rest=[];foreach($selected as $i=>$t)if(!isset($remove[$i]))$rest[]=$t;
    $offset=0;$singles=0;
    foreach($rest as $t){if(($t['resume_search_id']??null)!==null){++$offset;continue;}if(str_starts_with((string)$t['target_key'],'single:')&&$singles++<3){++$offset;continue;}break;}
    array_splice($rest,$offset,0,$pilot);
    if(count($rest)>$budget||count(array_unique(array_column($rest,'target_key')))!==count($rest))throw new LogicException('scout_budget');
    return $rest;
}


function top500_reference_read(string $path='/var/www/anytoour/data/hotel-price-monitor/annual-reference-cohorts-v1.json'): ?array
{
    clearstatcache(true,$path);$dir=@lstat(dirname($path));$before=@lstat($path);
    if(!$dir||!$before||realpath(dirname($path))!==dirname($path)||realpath($path)!==$path
        ||($dir['mode']&0177777)!==0040700||($before['mode']&0177777)!==0100600||$before['uid']!==$dir['uid']||$before['nlink']!==1||$before['size']>8192)return null;
    $f=@fopen($path,'rb');if(!$f)return null;
    try{$s=fstat($f);if(!$s||$s['ino']!==$before['ino']||$s['dev']!==$before['dev'])return null;$raw=stream_get_contents($f,8193);}
    finally{fclose($f);}
    if(!is_string($raw)||hash('sha256',$raw)!=='0112631aa1b0438a0294122ea8a44e319be843d781faf7bb574d7835ff791585')return null;
    $cfg=json_decode($raw,true,16,JSON_THROW_ON_ERROR);
    return ($cfg['schema']??null)===1&&($cfg['version']??null)==='20261227-v1'&&count($cfg['countries']??[])===15?$cfg:null;
}
function top500_reference_attempts(PDO $pdo):array
{
    $rows=v2_top500_price_bounded_read($pdo,fn()=>$pdo->query("SELECT a.*,UNIX_TIMESTAMP(a.started_at) started_epoch,UNIX_TIMESTAMP(a.finished_at) finished_epoch FROM tour_matrix_collection_attempts a JOIN (SELECT target_key,MAX(id) id FROM tour_matrix_collection_attempts WHERE target_key LIKE 'monthly:scout7:annual-reference-20261227-v1:%' OR target_key LIKE 'monthly:scout7:annual-country-20261227-v1:%' OR target_key LIKE 'monthly:scout7:annual-heldout-20261227-v1:%' GROUP BY target_key) recent ON recent.id=a.id LIMIT 301")->fetchAll(PDO::FETCH_ASSOC)?:[]);
    if(!is_array($rows)||count($rows)>300)throw new RuntimeException('reference_ledger_bound');return $rows;
}
/** One-shot controlled held-out tests; both matched arms are admitted together
 * or not at all. No replay once either member has been attempted. */
function top500_heldout_targets(array $cfg,array $routes,array $attempts,array $retained,string $tomorrow,int $capacity):array
{
    $co=price_reference_cohorts($cfg,$routes)['cohorts'];$seen=[];foreach($attempts as $a){$k=$a['target_key']??null;if(is_string($k))$seen[$k]=true;}$out=[];
    if(count($cfg['heldout']??[])!==3)return [];
    foreach($cfg['heldout'] as $g){if(count($out)+2>min(6,$capacity))break;$country=$g['country_id']??null;$fav=$g['favorable_date']??null;$ctrl=$g['same_weekday_control']??null;$ids=$g['scope']??null;
      if(!is_int($country)||!isset($routes[$country],$co[$country])||!is_string($fav)||!is_string($ctrl)||!is_array($ids)||count($ids)!==30||count(array_unique($ids))!==30||array_filter($ids,static fn($i)=>!is_int($i)||$i<1))continue;
      $f=DateTimeImmutable::createFromFormat('!Y-m-d',$fav);$c=DateTimeImmutable::createFromFormat('!Y-m-d',$ctrl);if(!$f||!$c||$f->format('Y-m-d')!==$fav||$c->format('Y-m-d')!==$ctrl||$f->format('N')!==$c->format('N')||$f->diff($c)->days!==7||min($fav,$ctrl)<$tomorrow||max($fav,$ctrl)>($cfg['end']??''))continue;
      $set=array_fill_keys($ids,true);if(array_diff_key($set,$routes[$country])||array_intersect_key($set,array_fill_keys($co[$country]['ids'],true)))continue;sort($ids,SORT_NUMERIC);$pair=[];
      foreach(['fav'=>$fav,'control'=>$ctrl] as $arm=>$date){$key='monthly:scout7:annual-heldout-20261227-v1:'.$country.':'.$arm.':'.$date.':'.substr(hash('sha256',implode(',',$ids)),0,16);if(isset($seen[$key]))continue 2;
        foreach($retained as $t)if(($t['country_id']??null)===$country&&$t['date_from']<=$date&&$t['date_to']>=$date)continue 3;
        $t=['criterion'=>'hotel_batch','target_key'=>$key,'month'=>substr($date,0,7),'departure_id'=>1,'country_id'=>$country,'region_id'=>null,'hotel_ids'=>$ids,'date_from'=>$date,'date_to'=>$date,'resume_search_id'=>null,'resume_attempt_id'=>null,'_adaptive_lane'=>'scout_heldout','_scout_arm'=>'cheap30'];$t['_logical_targets']=[$t];$pair[]=$t;
      }
      if(count($pair)===2)array_push($out,...$pair);
    }return $out;
}
function top500_reference_insert(array $selected,array $plan,array $catalogue,array $attempts,?array $cfg,int $now,int $budget):array
{
    if($cfg===null||$budget!==100||count($catalogue)!==1589)return [$selected,[]];
    $known=array_fill_keys($catalogue,true);$routes=[];$retained=[];$breadth=[];
    foreach($plan['targets'] as $t)if(($t['departure_id']??null)===1)foreach($t['hotel_ids']??[] as $id)if(isset($known[$id]))$routes[$t['country_id']][$id]=true;
    foreach($selected as $i=>$t){if(($t['resume_search_id']??null)!==null)$retained[]=$t;
        elseif(($t['_adaptive_lane']??null)==='breadth')$breadth[]=$i;}
    $today=(new DateTimeImmutable('@'.$now))->setTimezone(new DateTimeZone('Europe/Moscow'))->setTime(0,0);
    $capacity=min(18,count($breadth)+max(0,$budget-count($selected)));$tomorrow=$today->modify('+1 day')->format('Y-m-d');$heldout=top500_heldout_targets($cfg,$routes,$attempts,$retained,$tomorrow,$capacity);$r=price_reference_plan($cfg,$routes,$attempts,$tomorrow,$now,$capacity-count($heldout));$wanted=$heldout;
    foreach($r['targets'] as $t){foreach($retained as $a)if(($a['country_id']??null)===$t['country_id']&&$a['date_from']<=$t['date_to']&&$a['date_to']>=$t['date_from'])continue 2;$wanted[]=$t;}
    $meta=array_diff_key($r,['targets'=>true])+['admitted'=>count($wanted),'heldout_admitted'=>count($heldout),'reference_admitted'=>count($wanted)-count($heldout),'budget'=>$budget,'nights'=>7];
    if(!$wanted)return [$selected,$meta];
    $drop=max(0,count($selected)+count($wanted)-$budget);$rank=[];
    foreach($breadth as $i){$t=$selected[$i];$overlap=0;foreach($wanted as $w)if(($t['country_id']??null)===$w['country_id']&&$t['date_from']<=$w['date_to']&&$t['date_to']>=$w['date_from']){$overlap=1;break;}$rank[]=[$overlap,$i];}
    rsort($rank);$remove=array_fill_keys(array_column(array_slice($rank,0,$drop),1),true);
    $rest=[];foreach($selected as $i=>$t)if(!isset($remove[$i]))$rest[]=$t;
    $offset=0;$singles=0;foreach($rest as $t){if(($t['resume_search_id']??null)!==null){++$offset;continue;}if(str_starts_with((string)$t['target_key'],'single:')&&$singles++<3){++$offset;continue;}break;}
    array_splice($rest,$offset,0,$wanted);
    if(count($rest)>$budget||count(array_unique(array_column($rest,'target_key')))!==count($rest))throw new LogicException('reference_budget');
    return [$rest,$meta];
}

/** Called only under the installer's read-only transaction. No search client or persistence. */
function top500_coverage_review(PDO $pdo): array
{
    [$plan,,$catalogue]=top500_calendar($pdo,12,1,true);
    if (count($catalogue)!==1589) throw new RuntimeException('missing_catalogue');
    $active=[];
    foreach ($plan['targets'] as $target) if ($target['departure_id']===1) $active+=array_flip($target['hotel_ids']);
    if (array_diff_key(array_flip($catalogue),$active)) throw new RuntimeException('incomplete_coverage');
    $missing=top500_missing_prices($pdo,[1=>array_fill_keys($catalogue,true)],$plan,true)[1]??[];
    $attempts=array_values(array_filter(top500_monthly_attempts($pdo),static fn($a)=>!top500_scout_key((string)($a['target_key']??''))));
    $now=(int)$pdo->query('SELECT UNIX_TIMESTAMP()')->fetchColumn();
    $queue=v2_top500_monthly_queue($plan['targets'],$attempts,$now,24,$catalogue);
    $due=v2_top500_execution_targets($queue['targets']);
    $eligible=$missing;
    $hints=top500_departure_hints($pdo,$eligible,$plan);
    $recovery=$eligible ? top500_expired_windows($pdo,$attempts,$now) : [];
    $pass=top500_coverage_pass($due,[],100,0,'',0,$eligible,$hints,$recovery);
    $singles=top500_single_targets($plan,$catalogue,$missing,$hints,$attempts,$pass,$now,100);
    $pass=top500_with_singles($pass,$singles,100);
    $due=array_merge($due,$singles);
    $retained=0; $allowed=array_column($due,null,'target_key');
    foreach ($pass as $index=>$target) {
        $key=$target['target_key'];
        if (($allowed[$key]??null)!==$target || count($target['hotel_ids'])>30) throw new RuntimeException('invalid_target');
        unset($allowed[$key]);
        if ($target['resume_search_id']!==null) ++$retained;
        if ($due[$index]['resume_search_id']!==null && $due[$index]!==$target) throw new RuntimeException('retained_order');
    }
    if (count($pass)!==min(100,count($due))) throw new RuntimeException('unexpected_budget');
    return ['missing'=>count($missing),'covered'=>count($catalogue)-count($missing),'due'=>count($due),
        'selected'=>count($pass),'retained'=>$retained,'eligible'=>count($eligible),
        'in_pass'=>count(top500_coverage_ids($pass,$eligible)),'with_history'=>count($hints)];
}

/** Pure optional ranking witness. Only existing due ordinary breadth; no provider calls. */
function top500_preexpiry_scope_covers(array $target,int $hotel,string $date):bool{
 return ($target['departure_id']??null)===1 && ($target['criterion']??null)==='hotel_batch'
  && in_array($hotel,$target['hotel_ids']??[],true) && is_string($target['date_from']??null)
  && is_string($target['date_to']??null) && $target['date_from']<=$date && $target['date_to']>=$date;
}
function top500_preexpiry_scope_overlap(array $a,array $b):bool{
 if(($a['departure_id']??null)!==($b['departure_id']??null)||($a['country_id']??null)!==($b['country_id']??null))return false;
 if(($a['date_to']??'')<($b['date_from']??'')||($a['date_from']??'')>($b['date_to']??''))return false;
 $ah=$a['hotel_ids']??[];$bh=$b['hotel_ids']??[];
 return !$ah||!$bh||array_intersect($ah,$bh)!==[];
}

/** A narrowly admitted fallback for a hotel that would lose its last price
 * before the next hourly pass. The ordinary calendar supplies its country
 * and date membership; the usual singleton queue supplies physical admission.
 * At most one fallback replaces unretained breadth in final ranking. */
// One hour until the next canonical start, plus the 22-minute search ceiling
// and five-minute READY materialization cadence, rounded up to 90 minutes.
const TOP500_PREEXPIRY_SINGLE_LEAD_SECONDS = 5400;
function top500_preexpiry_single_candidates(array $plan,array $active,array $risk,array $attempts,int $now):array{
    $from=DateTimeImmutable::createFromFormat('!Y-m-d',$plan['date_from']??'');
    $to=DateTimeImmutable::createFromFormat('!Y-m-d',$plan['date_to']??'');
    if(!$from||!$to||$from->format('Y-m-d')!==($plan['date_from']??null)||$to->format('Y-m-d')!==($plan['date_to']??null)||$to<$from||$from->diff($to)->days>366||count($risk)>30)return [];
    $allowed=array_fill_keys($active,true);$out=[];
    foreach($risk as $r){
        if(!is_array($r))continue;
        $id=$r['hotel']??null;$date=$r['date']??null;$expiry=$r['expires']??null;$snapshot=$r['snapshot']??null;
        if(!is_int($id)||!isset($allowed[$id])||isset($out[$id])||!is_string($date)||!is_int($expiry)||$expiry<=$now||$expiry>$now+TOP500_PREEXPIRY_SINGLE_LEAD_SECONDS||!is_int($snapshot)||$snapshot>$now||$snapshot<$now-900)continue;
        $day=DateTimeImmutable::createFromFormat('!Y-m-d',$date);if(!$day||$day->format('Y-m-d')!==$date||$day<$from||$day>$to)continue;
        $offset=intdiv($from->diff($day)->days,21)*21;$f=$from->modify('+'.$offset.' days');$last=min($to,$f->modify('+20 days'));$lo=$f->format('Y-m-d');$hi=$last->format('Y-m-d');
        $group=null;
        foreach($plan['targets']??[] as $g)if(top500_preexpiry_scope_covers($g,$id,$date)){
            if(!is_int($g['country_id']??null)||$g['country_id']<1||($group!==null&&($group['country_id']!==$g['country_id']||($group['region_id']??null)!==($g['region_id']??null)))){ $group=null;break; }
            $group=$g;
        }
        if($group===null)continue;
        // A pending/unknown singleton for this hotel or an overlapping pending
        // physical group is never replaced by a newly manufactured search.
        foreach($attempts as $a){
            if((int)($a['departure_id']??0)!==1||($a['criterion']??null)!=='hotel_batch')continue;
            $ids=json_decode((string)($a['hotel_ids_json']??''),true);
            $sameSingle=str_starts_with((string)($a['target_key']??''),"single:$id:");
            $terminal=in_array($a['status']??null,['success','empty'],true);
            if($sameSingle&&(!is_array($ids)||$ids!==[$id]))continue 2;
            if(!is_array($ids)&&!$terminal&&(int)($a['country_id']??0)===$group['country_id']
               &&($a['date_from']??'')<=$hi&&($a['date_to']??'')>=$lo)continue 2;
            if(!is_array($ids)||!in_array($id,$ids,true))continue;
            $single=$sameSingle&&count($ids)===1;
            if($single){
                if(!$terminal||(int)($a['finished_epoch']??0)<1||(int)$a['finished_epoch']>$now||(int)$a['finished_epoch']>=$now-86400)continue 2;
            }elseif(!$terminal&&is_string($a['date_from']??null)&&is_string($a['date_to']??null)&&$a['date_from']<=$hi&&$a['date_to']>=$lo)continue 2;
        }
        $key="single:$id:1:{$group['country_id']}:$lo:$hi";
        $target=array_replace($group,['target_key'=>$key,'hotel_ids'=>[$id],'date_from'=>$lo,'date_to'=>$hi,'month'=>substr($lo,0,7)]);
        $due=v2_top500_monthly_queue([$target],$attempts,$now,24);
        if(count($due['targets'])!==1||!array_key_exists('resume_search_id',$due['targets'][0])||$due['targets'][0]['resume_search_id']!==null)continue;
        $target=v2_top500_execution_targets($due['targets'])[0];
        $out[$id]=array_replace($target,['_adaptive_lane'=>'preexpiry_single']);
    }
    return array_values($out);
}
/** Post-allocation priority. Exact physical due scopes are already admitted by the planner. */
function top500_preexpiry_final_rank(array $selected,array $due,array $risk,array $protectedKeys,array $gaps,int $budget,int $now,array $singleDue=[]):array {
    $before=$selected;$changes=[];$inserted=[];$oneFallback=false;
    if(count($selected)>$budget||$budget!==100||count($risk)>30||count(array_unique(array_column($selected,'target_key')))!==count($selected))return ['targets'=>$before,'changes'=>[]];
    $protected=array_fill_keys($protectedKeys,true);
    $risk=array_values(array_filter($risk,static function($r)use($now){return is_array($r)&&is_int($r['hotel']??null)&&$r['hotel']>0&&is_string($r['date']??null)&&preg_match('/\A\d{4}-\d{2}-\d{2}\z/D',$r['date'])&&is_int($r['expires']??null)&&$r['expires']>$now&&$r['expires']<=$now+21600&&is_int($r['snapshot']??null)&&$r['snapshot']<=$now&&$r['snapshot']>=$now-900;}));
    usort($risk,static fn($a,$b)=>[$a['expires'],$a['hotel']]<=>[$b['expires'],$b['hotel']]);
    $risk=array_slice($risk,0,5);
    // Distinguish the execution queue, which is not yet lane-tagged, from selected breadth.
    $isBreadth=static fn($t)=>($t['_adaptive_lane']??null)==='breadth'&&array_key_exists('resume_search_id',$t)&&$t['resume_search_id']===null&&str_starts_with((string)($t['target_key']??''),'monthly:price21:');
    $isDue=static fn($t)=>array_key_exists('resume_search_id',$t)&&$t['resume_search_id']===null&&($t['_adaptive_lane']??'breadth')==='breadth'&&str_starts_with((string)($t['target_key']??''),'monthly:price21:');
    foreach($risk as $r){
        if(count($changes)>=2)break;$id=$r['hotel'];$date=$r['date'];
        if(isset($gaps[$id]))continue;
        foreach($selected as $t)if(top500_preexpiry_scope_covers($t,$id,$date))continue 2;
        $keys=array_fill_keys(array_column($selected,'target_key'),true);
        foreach(array_merge($due,$singleDue) as $t){
            $key=$t['target_key']??null;$fallback=($t['_adaptive_lane']??null)==='preexpiry_single';
            if($fallback){
                if($oneFallback||$r['expires']>$now+TOP500_PREEXPIRY_SINGLE_LEAD_SECONDS||($t['hotel_ids']??null)!==[$id]||!str_starts_with((string)$key,"single:$id:1:")||!array_key_exists('resume_search_id',$t)||$t['resume_search_id']!==null)continue;
                foreach($selected as $s)if(str_starts_with((string)($s['target_key']??''),"single:$id:"))continue 2;
            }elseif(!$isDue($t))continue;
            if(isset($keys[$key])||isset($protected[$key])||!top500_preexpiry_scope_covers($t,$id,$date))continue;
            foreach($selected as $s)if(top500_preexpiry_scope_overlap($t,$s))continue 2;
            $drop=null;
            for($i=count($selected)-1;$i>=0;--$i){$s=$selected[$i];if(!$isBreadth($s)||isset($protected[$s['target_key']])||array_intersect_key(array_flip($s['hotel_ids']),$gaps))continue;$drop=$i;break;}
            if($drop===null)continue;
            $old=$selected[$drop]['target_key'];array_splice($selected,$drop,1);
            $offset=count($selected);foreach($selected as $i=>$s)if($isBreadth($s)&&!isset($inserted[$s['target_key']])){$offset=$i;break;}
            if($fallback){
                // A single urgent rescue takes one already-budgeted fresh slot.
                // Keep all resumed work ahead of it and do not reorder the retained or other lanes.
                $offset=0;foreach($selected as $i=>$s)if(($s['resume_search_id']??null)!==null)$offset=$i+1;
                while($offset<count($selected)&&isset($inserted[$selected[$offset]['target_key']]))$offset++;
            }
            $t=array_replace($t,['_adaptive_lane'=>$fallback?'preexpiry_single':'breadth','_adaptive_parent'=>$key]);
            array_splice($selected,$offset,0,[$t]);$protected[$key]=true;$inserted[$key]=true;
            if($fallback)$oneFallback=true;
            $changes[]=['hotel'=>$id,'date'=>$date,'key'=>$key,'replaced'=>$old];break;
        }
    }
    if(count($selected)!==count($before)||count(array_unique(array_column($selected,'target_key')))!==count($selected))return ['targets'=>$before,'changes'=>[]];
    return ['targets'=>$selected,'changes'=>$changes];
}

/** Receipt-only evidence. Never changes the selected queue or issues a provider call. */
function top500_preexpiry_advisory_witness(?array $risk,array $fallback,array $changes,array $before,array $after,array $active,array $excluded):array {
    if($risk===null)return ['state'=>'unavailable','candidates'=>null,'single_candidates'=>null,'selected'=>count($changes)];
    $proof=['state'=>'available','candidates'=>count($risk),'single_candidates'=>count($fallback),'selected'=>count($changes)];
    if(!$changes)return $proof;
    $byHotel=[];foreach($risk as $r)$byHotel[$r['hotel']]=$r;
    $selected=[];foreach($changes as $change){$r=$byHotel[$change['hotel']]??null;
        if(!is_array($r)||$r['date']!==$change['date'])return $proof+['witness'=>'unavailable'];
        $selected[]=$change+['expires'=>$r['expires'],'snapshot'=>$r['snapshot']];
    }
    $known=array_fill_keys($active,true);
    $coverage=static function(array $targets)use($known,$excluded):array{
        $ids=[];foreach($targets as $target){$scope=$target['hotel_ids']??[];
            if(!is_array($scope)||array_intersect($scope,$excluded))continue;
            foreach($scope as $id)if(isset($known[$id]))$ids[(int)$id]=true;
        }return $ids;
    };
    $old=$coverage($before);$new=$coverage($after);$lost=array_keys(array_diff_key($old,$new));$gained=array_keys(array_diff_key($new,$old));
    sort($lost,SORT_NUMERIC);sort($gained,SORT_NUMERIC);
    return $proof+['selected_risk'=>$selected,'coverage'=>['before'=>count($old),'after'=>count($new),'lost_ids'=>$lost,'gained_ids'=>$gained]];
}

/** Optional advisory: latest eligible observation, not age of cheapest winner.
 * Never a prerequisite for collection. Same eligibility as the publication source.
 * A stale/missing/incomplete minima snapshot disables only this optional ranking. */
function top500_preexpiry_risk(PDO $pdo,array $catalogue,int $now,float $deadline):?array {
    if(count($catalogue)!==1589||$deadline-microtime(true)<15)return null;
    $until=min($deadline-8,microtime(true)+10);$known=array_fill_keys($catalogue,true);
    $head=$pdo->query("SELECT v.generation_sha256,v.source_epoch,v.expected_hotels,v.offered,v.unread FROM hotel_price_minima_versions_v2 v JOIN hotel_price_minima_head_v2 h ON h.generation_sha256=v.generation_sha256 WHERE h.singleton=1 AND v.state='ready'")->fetch(PDO::FETCH_ASSOC);
    if(!is_array($head)||(int)$head['expected_hotels']!==1589||(int)$head['unread']!==0||(int)$head['source_epoch']>$now||(int)$head['source_epoch']<$now-900)return null;
    $q=$pdo->prepare("SELECT i.tourvisor_hotel_id,o.departure_date FROM hotel_price_minima_items_v2 i JOIN tour_price_observations o ON o.id=i.observation_id AND o.hotel_id=i.tourvisor_hotel_id WHERE i.generation_sha256=? AND i.state='offer' AND o.observed_at>FROM_UNIXTIME(?) AND o.observed_at<=FROM_UNIXTIME(?) LIMIT 241");
    $q->execute([$head['generation_sha256'],$now-129600,$now-108000]);$old=[];
    foreach($q->fetchAll(PDO::FETCH_ASSOC) as $x){$id=(int)$x['tourvisor_hotel_id'];if(!isset($known[$id])||isset($old[$id]))return null;$old[$id]=$x['departure_date'];}
    if(count($old)>240)return null;if(!$old)return [];
    $day=(new DateTimeImmutable('@'.$now))->setTimezone(new DateTimeZone('Europe/Moscow'))->setTime(0,0);
    $from=$day->modify('+1 day')->format('Y-m-d');$to=$day->modify('first day of this month')->modify('+17 months')->modify('last day of this month')->format('Y-m-d');
    $remaining=$old;
    foreach(array_chunk(array_keys($old),24) as $chunk){
        if(microtime(true)>$until)return null;
        $where=str_replace(['INTERVAL 36 HOUR','o.nights BETWEEN 5 AND 14'],['INTERVAL 30 HOUR','o.nights IN (5,6,7,8,9,10,11,12,13,14)'],v2_hmp_eligible_where(1),$n);
        if($n!==2)return null;
        $one="(SELECT o.hotel_id FROM tour_price_observations o FORCE INDEX (idx_price_segment) WHERE $where LIMIT 1)";
        $q=$pdo->prepare(implode(' UNION ALL ',array_fill(0,count($chunk),$one)));$params=[];foreach($chunk as $id)array_push($params,$id,1,$from,$to);$q->execute($params);
        foreach($q->fetchAll(PDO::FETCH_COLUMN) as $id)unset($remaining[(int)$id]);
    }
    if(count($remaining)>30)return null;
    $where=v2_hmp_eligible_where(1);$q=$pdo->prepare("SELECT MAX(UNIX_TIMESTAMP(o.observed_at)) FROM tour_price_observations o FORCE INDEX (idx_price_segment) WHERE $where");$risk=[];
    foreach($remaining as $id=>$date){if(microtime(true)>$until)return null;$q->execute([$id,1,$from,$to]);$last=$q->fetchColumn();if($last===null||$last===false)continue;$last=(int)$last;if($last>$now-108000||$last<=$now-129600)continue;$risk[]=['hotel'=>$id,'date'=>$date,'expires'=>$last+129600,'snapshot'=>$now];}
    return $risk;
}

if (realpath($_SERVER['SCRIPT_FILENAME']??'')!==__FILE__) return;

require_once __DIR__.'/top500-price-runtime-v1.php';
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
$explicitPriceMode=top500_daily_arg($argv,'price-plan');
if($explicitPriceMode!==null&&!in_array($explicitPriceMode,['legacy','adaptive','rollback'],true))throw new InvalidArgumentException('invalid price plan mode');
if($onlyMonth!==''&&!preg_match('/^\d{4}-(0[1-9]|1[0-2])$/D',$onlyMonth))throw new InvalidArgumentException('invalid target month');

$pdo=v2_data_db();
// Connection-scoped advisory lock also protects against a manual CLI overlapping
// the scheduled workflow. It is released automatically on process termination.
if((int)$pdo->query("SELECT GET_LOCK('anytour_top500_monthly_v1',0)")->fetchColumn()!==1){echo "TOP500_MONTHLY_BUSY\n";exit;}
$deadline=microtime(true)+$maxSeconds;
try {
    $requestedPriceMode=v2_top500_price_native_request(array_slice($argv,1),$explicitPriceMode);
    // A server catch-up may fill a missed scheduled pass. Decide while holding the
    // same advisory lock as every supplier run, before creating any attempt.
    if ($idleMinutes > 0) {
        $recent = $pdo->query("SELECT 1 FROM tour_matrix_collection_attempts
            WHERE status IN ('success','empty','timeout') AND criterion='hotel_batch'
              AND (target_key LIKE 'monthly:%' OR target_key LIKE 'single:%') AND target_key NOT LIKE 'monthly:scout7:%'
              AND started_at >= DATE_SUB(NOW(),INTERVAL 7 HOUR)
              AND finished_at BETWEEN DATE_SUB(NOW(),INTERVAL $idleMinutes MINUTE) AND NOW()
            LIMIT 1")->fetchColumn();
        if ($recent) {
            echo "TOP500_MONTHLY_RECENT idle_minutes=$idleMinutes\n";
            return;
        }
    }
    [$plan,$departureRows,$catalogue]=top500_calendar($pdo,$months,$departureId);
    $plan=top500_exclude_plan($plan,top500_excluded_ids());
    if(isset($plan['published_hotels']))echo 'PUBLISHED_HOTEL_MONITOR '.json_encode($plan['published_hotels'],JSON_UNESCAPED_SLASHES)."\n";
    if($onlyMonth!==''&&!in_array($onlyMonth,$plan['months'],true))throw new InvalidArgumentException('target month outside horizon');
    $allAttempts=top500_monthly_attempts($pdo);$attempts=array_values(array_filter($allAttempts,static fn($a)=>!top500_scout_key((string)($a['target_key']??''))));$now=(int)$pdo->query('SELECT UNIX_TIMESTAMP()')->fetchColumn();
    $publishedPriorityIds = top500_priorities($catalogue);
    $queue=v2_top500_monthly_queue($plan['targets'],$attempts,$now,$freshHours,$publishedPriorityIds);
    $canonicalPrice=$catalogue&&$months===12&&$departureId===1&&!$onlyCountry&&$onlyMonth===''&&!$gapReserve&&!$resumeOnly;
    $priceMode=v2_top500_price_runtime_mode($requestedPriceMode,$attempts,(bool)$canonicalPrice);
    $runtimePrice=null;
    if($priceMode!=='legacy'){
        $runtimePrice=v2_top500_price_runtime_prepare($pdo,$plan,$attempts,$now,$freshHours,$budget,$priceMode,$deadline);
        $queue=$runtimePrice['queue'];
        // Keep the existing published weekly-target counters honest even
        // when the physical queue now consists of rolling 21-day searches.
        $queue['fresh']=$queue['legacy_fresh'];$queue['pending']=$queue['legacy_pending'];$queue['months']=$queue['legacy_months'];
        $priceMode=$runtimePrice['mode'];
        echo 'TOP500_PRICE_RUNTIME '.json_encode(array_diff_key($runtimePrice,array_flip(['queue','execution','selected']))+
            ['fresh_cells'=>$queue['fresh_cells'],'protected_cells'=>$queue['protected_cells'],
             'physical_due'=>count($runtimePrice['execution']),'requested_mode'=>$requestedPriceMode],JSON_THROW_ON_ERROR)."\n";
    }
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
    $executionTargets=$runtimePrice===null?v2_top500_execution_targets($queue['targets'],$resumeOnly):$runtimePrice['execution'];
    if($runtimePrice!==null&&$resumeOnly)$executionTargets=array_values(array_filter($executionTargets,static fn($t)=>$t['resume_search_id']!==null));
    $idsByDeparture = [];
    foreach ($executionTargets as $target) {
        if ($target['criterion'] !== 'hotel_batch') continue;
        foreach ($target['hotel_ids'] as $id) $idsByDeparture[$target['departure_id']][$id] = true;
    }
    $singleMode=$catalogue && !$onlyCountry && $onlyMonth==='' && !$gapReserve && $months===12;
    $activeCatalogue=array_values(array_diff($catalogue,top500_excluded_ids()));
    if ($singleMode && !$resumeOnly) $idsByDeparture[1]=($idsByDeparture[1]??[])+array_fill_keys($activeCatalogue,true);
    if(isset($idsByDeparture[1]))$idsByDeparture[1]=array_diff_key($idsByDeparture[1],array_fill_keys(top500_excluded_ids(),true));
    $missingPrices = top500_missing_prices($pdo,$idsByDeparture,$plan,(bool)$catalogue);
    // Compatibility only for sites without the verified catalogue.
    // Missing Moscow prices identified by the 8 December PRICE publication audit.
    // Rank these hotels only while their current source has no eligible minimum.
    $publicationPriority = [1 => array_fill_keys([
        1028, 1258, 1474, 1518, 1703, 1712, 2144, 2161, 2948, 2984, 7898,
        11746, 12170, 14130, 22836, 24744, 27647, 28668, 35313, 42509,
        48795, 61241, 68971, 79323, 108317, 118713,
    ], true)];
    // Never open the static XML when the catalogue is active (including when all prices are present).
    $feedGaps = null;
    if (!$catalogue && !$resumeOnly && !empty($missingPrices[1]) && function_exists('v2_published_feed_price_gaps')) {
        $eligibleHotelIds = array_intersect_key($missingPrices[1], array_fill_keys($publishedPriorityIds, true));
        $feedPath = dirname(__DIR__, 2).'/app.anytoour.ru/feed/hotel-posts-all.xml';
        if ($eligibleHotelIds && is_file($feedPath) && !is_link($feedPath)) {
            $xml = @file_get_contents($feedPath, false, null, 0, V2_PUBLISHED_FEED_MAX_BYTES + 1);
            if ($xml !== false) {
                $feedGaps = v2_published_feed_price_gaps($xml, $eligibleHotelIds);
            }
        }
    }
    $packedGaps = v2_top500_execution_targets($gapTargets);
    $catalogueGaps = array_intersect_key($missingPrices[1]??[],array_flip($catalogue));
    if ($catalogue && !$resumeOnly) {
        try {
            $signals = top500_departure_hints($pdo, $catalogueGaps, $plan);
        } catch (PDOException $e) {
            // Ranking is optional. Do not lose a scheduled pass on a failed history lookup.
            $signals = [];
            fwrite(STDERR,"TOP500_HISTORY_UNAVAILABLE\n");
        }
        try {
            $recovery = $catalogueGaps ? top500_expired_windows($pdo,$attempts,$now) : [];
        } catch (PDOException $e) {
            $recovery = [];
            fwrite(STDERR,"TOP500_RECOVERY_UNAVAILABLE\n");
        }
        $passTargets=$runtimePrice!==null&&$runtimePrice['mode']==='adaptive'?
            v2_top500_adaptive_coverage_pass($runtimePrice['selected'],$executionTargets,$budget,$catalogueGaps,$signals,$recovery,$attempts,$now):
            top500_coverage_pass($executionTargets,$packedGaps,$budget,$gapReserve,$onlyMonth,$onlyCountry,$catalogueGaps,$signals,$recovery);
    } else {
        $passTargets = v2_seasonal_gap_pass_targets(
            $executionTargets, $packedGaps, $budget, $gapReserve,
            $onlyMonth, $onlyCountry, $missingPrices, $publicationPriority, $feedGaps ? [1 => $feedGaps] : [],
        );
    }
    $focusAllocation=null;$gapAttemptEvidence=[];
    $singles=[];
    if ($singleMode) {
        $adaptiveSingles=$runtimePrice!==null&&$priceMode==='adaptive';
        $singles=top500_single_targets($plan,$activeCatalogue,$catalogueGaps,$signals??[],$attempts,$passTargets,
            $now,$budget,$resumeOnly,$adaptiveSingles);
        $passTargets=top500_with_singles($passTargets,$singles,$budget,$adaptiveSingles);
    }
    if($canonicalPrice&&$priceMode==='adaptive'&&array_slice($argv,1)===['--if-idle-minutes=35','--preferred-departure-id=1','--months=12','--budget=100','--max-seconds=1320','--page-gap-reserve=0']) {
        $passTargets=top500_scout_insert($passTargets,$plan,$catalogue,$allAttempts,top500_scout_read($now),$now,$budget);
        $scoutCount=count(array_filter($passTargets,static fn($t)=>top500_scout_key((string)$t['target_key'])));
        if($scoutCount)echo 'TOP500_SCOUT_PILOT '.json_encode(['starts'=>$scoutCount,'budget'=>$budget,'nights'=>7],JSON_THROW_ON_ERROR)."\n";
        if(!$scoutCount&&($cfg=top500_reference_read())!==null){
            $focusModule='/var/www/anytoour/data/hotel-price-monitor/top500-price-annual-focus-shadow-v1.php';
            if(realpath($focusModule)===$focusModule&&!is_link($focusModule)&&is_file($focusModule)&&hash_file('sha256',$focusModule)==='eedaea38455af6c9af262253536a6b722fed0538a42ef1c400d78a0654799efb'){
                try{require_once $focusModule;$cfg=annual_optional_calendar($cfg,annual_optional_read('/var/www/anytoour/data/hotel-price-monitor/annual-reference-calendar-v1.json',8192),$now);}catch(Throwable $e){fwrite(STDERR,"TOP500_CALENDAR_HINT_UNAVAILABLE\n");}
            }
            try{[$passTargets,$referenceMeta]=top500_reference_insert($passTargets,$plan,$catalogue,top500_reference_attempts($pdo),$cfg,$now,$budget);echo 'TOP500_REFERENCE '.json_encode($referenceMeta,JSON_THROW_ON_ERROR)."\n";}catch(Throwable $e){fwrite(STDERR,"TOP500_REFERENCE_UNAVAILABLE\n");}
            if(function_exists('annual_focus_collector')){
                try{$focus=v2_top500_price_bounded_read($pdo,fn()=>annual_focus_collector($pdo,$passTargets,$plan,$catalogue,$executionTargets,$catalogueGaps,$cfg,$now,$budget));$focus=top500_focus_adjacent_restore($passTargets,$focus,$budget);$passTargets=$focus['targets'];$focusAllocation=$focus['allocation']??null;unset($focus['targets']);echo 'TOP500_ANNUAL_FOCUS '.json_encode($focus,JSON_THROW_ON_ERROR)."\n";}catch(Throwable $e){fwrite(STDERR,"TOP500_ANNUAL_FOCUS_UNAVAILABLE\n");}
            }
        }
    }
    $preexpiry=[];$preexpiryAdvisory=['state'=>'not_applicable','candidates'=>null,'single_candidates'=>null,'selected'=>0];
    if($canonicalPrice&&$priceMode==='adaptive'&&array_slice($argv,1)===['--if-idle-minutes=35','--preferred-departure-id=1','--months=12','--budget=100','--max-seconds=1320','--page-gap-reserve=0']){
        try{
            $risk=v2_top500_price_bounded_read($pdo,fn()=>top500_preexpiry_risk($pdo,$catalogue,$now,$deadline));
            $protected=[];foreach(['displaced_ordinary','restored_ordinary'] as $k)foreach($focusAllocation[$k]??[] as $x){if(is_array($x)&&is_string($x['key']??null))$protected[]=$x['key'];elseif(is_string($x))$protected[]=$x;}
            $fallback=top500_preexpiry_single_candidates($plan,$activeCatalogue,$risk??[],$attempts,$now);
            $ranked=top500_preexpiry_final_rank($passTargets,$executionTargets,$risk??[],$protected,$catalogueGaps,$budget,$now,$fallback);
            $beforePreexpiry=$passTargets;$passTargets=$ranked['targets'];$preexpiry=$ranked['changes'];
            try{$preexpiryAdvisory=top500_preexpiry_advisory_witness($risk,$fallback,$preexpiry,$beforePreexpiry,$passTargets,$activeCatalogue,top500_excluded_ids());}
            catch(Throwable $e){$preexpiryAdvisory=['state'=>'witness_unavailable','candidates'=>$risk===null?null:count($risk),'single_candidates'=>count($fallback),'selected'=>count($preexpiry)];}
            echo 'TOP500_PREEXPIRY '.json_encode(['candidates'=>$risk===null?null:count($risk),'selected'=>$preexpiry,'budget'=>$budget],JSON_THROW_ON_ERROR)."\n";
        }catch(Throwable $e){if($e->getMessage()==='price_rank_read_timeout_restore_failed')throw $e;$preexpiryAdvisory=['state'=>'unavailable','candidates'=>null,'single_candidates'=>null,'selected'=>count($preexpiry)];fwrite(STDERR,"TOP500_PREEXPIRY_UNAVAILABLE\n");}
    }
    // Final admission guard: never start or continue a scope containing an excluded ID.
    // Do not repack an already retained search or assign false coverage.
    $beforeExclusion=count($passTargets);
    $passTargets=array_values(array_filter($passTargets,static fn($t)=>!top500_excluded_target($t,top500_excluded_ids())));
    echo 'TOP500_OWNER_EXCLUSION '.json_encode(['excluded'=>count(top500_excluded_ids()),'catalogue_active'=>count($activeCatalogue),'guard_dropped'=>$beforeExclusion-count($passTargets),'list_sha256'=>hash('sha256',json_encode(top500_excluded_ids(),JSON_THROW_ON_ERROR))],JSON_THROW_ON_ERROR)."\n";
    $selectedFeedGaps = [];
    if ($feedGaps) {
        foreach ($passTargets as $target) {
            if ($target['departure_id'] === 1 && $target['criterion'] === 'hotel_batch') {
                $selectedFeedGaps += array_intersect_key($feedGaps, array_flip($target['hotel_ids']));
            }
        }
    }
    echo 'TOP500_PRICE_GAPS '.json_encode(['departure_hotel_pairs_without_eligible_observation'=>array_sum(array_map('count',$missingPrices)),
        'observation_window_hours'=>36,'within_due_hotel_batches'=>!$singleMode,
        'single_selected'=>count(array_filter($passTargets,static fn($t)=>str_starts_with($t['target_key'],'single:'))),
        'catalogue_hotels_without_price'=>$catalogue ? count($catalogueGaps) : null,
        'catalogue_hotels_in_pass'=>$catalogue ? count(top500_coverage_ids($passTargets,$catalogueGaps)) : null,
        'published_feed_hotels_without_price'=>$feedGaps === null ? null : count($feedGaps),
        'published_feed_hotels_in_pass'=>$feedGaps === null ? null : count($selectedFeedGaps)],JSON_THROW_ON_ERROR)."\n";
    echo 'TOP500_MONTHLY_PLAN '.json_encode(['source_hotels'=>$plan['source_hotel_count'],'searchable_hotels'=>$plan['hotel_count'],'missing_catalog'=>$plan['missing_catalog_ids'],'no_departure'=>$plan['no_departure_hotels'],'months'=>$plan['months'],'window_days'=>$runtimePrice===null?7:($priceMode==='adaptive'?21:7),'total_targets'=>$plan['batch_count'],'fresh'=>$queue['fresh'],'pending'=>$queue['pending'],'budget'=>$budget],JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES)."\n";
    echo 'TOP500_EXECUTION_PLAN '.json_encode(['logical_due'=>count($queue['targets']),'physical_due'=>count($executionTargets),'pass_requests'=>count($passTargets),'hotel_cap'=>30,'request_budget'=>$budget],JSON_UNESCAPED_SLASHES)."\n";
    if ($resumeOnly) {
        echo 'TOP500_RESUME_ONLY stored_searches='.count($passTargets)."\n";
    }
    $spreadPolls=$catalogue && !$resumeOnly && top500_daily_arg($argv,'poll-attempts')===null
        && top500_daily_arg($argv,'poll-seconds')===null;
    $processed=0; $logicalProcessed=0; $failed=$gapError; $partial=0; $writtenTotal=0;$gapProcessed=0;
    $laneActual=[];$measureLanes=isset($runtimePrice)&&$runtimePrice!==null;
    foreach($passTargets as $target){
        if($processed>=$budget||microtime(true)>=$deadline)break;
        $processed++;if(isset($target['page_key']))$gapProcessed++;
        $searchId=$target['resume_search_id'];
        $lane=null;
        if($measureLanes){
            $lane=str_starts_with($target['target_key'],'single:')?'single':
                ($searchId!==null?'retained':(($target['_adaptive_lane']??null)==='monitor'?'monitor_'.($target['_adaptive_monitor']??'unclassified'):
                 ($target['_adaptive_lane']??($runtimePrice['mode']==='rollback'?'rollback':'other'))));
            $laneActual[$lane]??=['requests'=>0,'new_start_attempts'=>0,'resumes'=>0,'complete'=>0,'partial'=>0,'failed'=>0,'returned_hotel_rows'=>0,'observations_written'=>0];
            ++$laneActual[$lane]['requests'];
            if($searchId!==null)++$laneActual[$lane]['resumes'];
        }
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
                if($lane!==null)++$laneActual[$lane]['new_start_attempts'];
                $searchId=top500_daily_search_id(top500_daily_get('/tours/search',top500_scout_params($target)));
                if($searchId===null)throw new RuntimeException('no searchId');
                $bind=$pdo->prepare('UPDATE tour_matrix_collection_attempts SET search_id=:search_id WHERE id=:id');
                foreach($attemptIds as $attemptId)$bind->execute(['search_id'=>$searchId,'id'=>$attemptId]);
            }
            $complete=false;
            $slowGap=!empty($spreadPolls) && $target['resume_search_id']===null && $target['departure_id']===1
                && $target['criterion']==='hotel_batch' && array_intersect_key($catalogueGaps,array_flip($target['hotel_ids']));
            for($poll=0;$poll<$pollAttempts&&microtime(true)<$deadline;$poll++){
                sleep(top500_poll_wait($poll,$pollSeconds,$slowGap,$deadline-microtime(true)));
                if(top500_daily_complete(top500_daily_get('/tours/search/'.$searchId.'/status',['operatorStatus'=>false]))){$complete=true;break;}
            }
            // Incomplete searches can already contain useful trusted prices.
            // Persist them now, but do not label the target complete or empty.
            $rows=top500_daily_fetch_results($searchId);
            if(!$complete)$partial++;
            $gapWanted=array_intersect_key($catalogueGaps??[],array_flip($target['hotel_ids']??[]));
            $gapAudit=null;$singleAudit=null;
            if($gapWanted&&count($gapAttemptEvidence??[])<100&&$target['departure_id']===1&&$target['criterion']==='hotel_batch'){
                $gapAudit=['key'=>$target['target_key'],'search_id'=>$searchId,'country_id'=>$target['country_id'],'from'=>$target['date_from'],'to'=>$target['date_to'],'requested_gap_ids'=>array_map('intval',array_keys($gapWanted)),'raw_hotel_rows'=>count($rows),'raw_returned_gap_ids'=>top500_gap_returned_ids($rows,$gapWanted),'complete'=>$complete];
                if(str_starts_with($target['target_key'],'single:'))$singleAudit=[];
            }
            $remainingTours=50000;
            if (str_starts_with($target['target_key'],'single:')) $rows=top500_single_rows($target,$rows,$singleAudit);
            if(top500_scout_key($target['target_key'])) {
                $returned=count($rows);$rows=top500_single_rows($target,$rows);
                foreach($rows as &$h)$h['tours']=array_values(array_filter($h['tours'],static fn($t)=>(int)($t['nights']??0)===7&&(!isset($target['_scout_price_from'])||(float)($t['price']??0)>=$target['_scout_price_from'])));unset($h);
                $rows=array_values(array_filter($rows,static fn($h)=>!empty($h['tours'])));
                echo 'TOP500_SCOUT_RESULT '.json_encode(['key'=>$target['target_key'],'search_id'=>$searchId,'complete'=>$complete,'provider_hotel_rows'=>$returned,'valid_hotel_rows'=>count($rows)],JSON_THROW_ON_ERROR)."\n";
            }
            $outcomes=v2_top500_execution_outcomes($target,$rows,$complete);
            $trustedGap=[];
            foreach($outcomes as $outcome){
                $member=$outcome['target'];$key=$member['target_key'];$trusted=$outcome['rows'];
                $memberRows[$key]=count($trusted);
                if($gapAudit!==null)foreach(top500_gap_returned_ids($trusted,$gapWanted) as $hotel)$trustedGap[$hotel]=true;
                // Disjoint member hotel sets: each returned hotel is observed once.
                // Retain the total per-search 50,000-tour write envelope.
                if($trusted!==[]&&$remainingTours>0){
                    $observed=top500_daily_persist($pdo,$trusted,fn()=>v2_data_observe_search_results($trusted,['searchId'=>$searchId,'departureId'=>(int)$member['departure_id'],'countryId'=>(int)$member['country_id'],'adults'=>2,'childs'=>[],'currency'=>'RUB','source'=>'scheduled_monitor','maxHotels'=>5000,'maxTours'=>$remainingTours]),$deadline);
                    $memberWritten[$key]=(int)($observed['written']??0);$writtenTotal+=$memberWritten[$key];
                    $remainingTours-=max(0,(int)($observed['seen']??0));
                }
            }
            if($gapAudit!==null){$accepted=array_map('intval',array_keys($trustedGap));sort($accepted,SORT_NUMERIC);$gapAudit['trusted_gap_ids']=$accepted;$gapAudit['persisted_observations_total']=array_sum($memberWritten);$gapAudit['single_filter']=$singleAudit;$gapAttemptEvidence[]=$gapAudit;}
        }catch(Throwable $e){
            if($e->getMessage()==='persistence_lock_timeout_restore_failed')throw $e;
            foreach($attemptIds as $key=>$attemptId)top500_daily_attempt_finish($pdo,$attemptId,'failure',$searchId,$memberRows[$key],$memberWritten[$key],$e->getMessage());
            $failed++;
            if($lane!==null){++$laneActual[$lane]['failed'];$laneActual[$lane]['returned_hotel_rows']+=array_sum($memberRows);
                $laneActual[$lane]['observations_written']+=array_sum($memberWritten);}
            fwrite(STDERR,'TOP500_MONTHLY_ERROR key='.$target['target_key'].' '.str_replace(["\r","\n"],' ',mb_substr($e->getMessage(),0,800))."\n");
            continue;
        }
        // A completion write failure stops the pass; do not repeat uncertain writes.
        if($lane!==null){++$laneActual[$lane][$complete?'complete':'partial'];
            $laneActual[$lane]['returned_hotel_rows']+=array_sum($memberRows);$laneActual[$lane]['observations_written']+=array_sum($memberWritten);}
        foreach($outcomes as $outcome){
            $member=$outcome['target'];$key=$member['target_key'];$status=$outcome['status'];
            top500_daily_attempt_finish($pdo,$attemptIds[$key],$status,$searchId,$memberRows[$key],$memberWritten[$key],$complete?null:'partial results saved; resume existing search');
            echo 'TOP500_MONTHLY_RESULT key='.$key.' status='.$status.' returned_hotels='.$memberRows[$key].' written='.$memberWritten[$key]."\n";
            if(isset($member['page_key']))echo 'SEO_PAGE_GAP_RESULT '.json_encode(['page_key'=>$member['page_key'],'path'=>$member['page_path'],'search_id'=>$searchId,'from'=>$member['date_from'],'to'=>$member['date_to'],'status'=>$status,'returned_hotels'=>$memberRows[$key],'written'=>$memberWritten[$key]],JSON_UNESCAPED_SLASHES)."\n";
        }
    }
    $afterAttempts=top500_monthly_attempts($pdo);$afterAttempts=array_values(array_filter($afterAttempts,static fn($a)=>!top500_scout_key((string)($a['target_key']??''))));$afterNow=(int)$pdo->query('SELECT UNIX_TIMESTAMP()')->fetchColumn();
    $after=v2_top500_monthly_queue($plan['targets'],$afterAttempts,$afterNow,$freshHours,v2_sites_hotel_monitor_ids_20261111());
    if($runtimePrice!==null){
        $settled=[];$uncertain=false;
        try{$settled=v2_top500_price_bounded_read($pdo,fn()=>v2_top500_price_completed($pdo));}
        catch(Throwable $e){$uncertain=true;}
        $exact=v2_top500_price21_plan($plan,array_merge($afterAttempts,$settled),[],$afterNow,$freshHours,true,$uncertain);
        $after['fresh']=$exact['legacy_fresh'];$after['pending']=$exact['legacy_pending'];$after['months']=$exact['legacy_months'];
        echo 'TOP500_PRICE_RUNTIME_DONE '.json_encode(['mode'=>$priceMode,'fresh_cells'=>$exact['fresh_cells'],'protected_cells'=>$exact['protected_cells'],
            'due_physical_requests'=>count($exact['targets']),'receipt_read_uncertain'=>$uncertain,
            'lanes_actual'=>$laneActual],JSON_THROW_ON_ERROR)."\n";
    }
    echo 'TOP500_MONTHLY_DONE '.json_encode(['processed'=>$processed,'logical_processed'=>$logicalProcessed,'page_gap_processed'=>$gapProcessed,'failed'=>$failed,'partial'=>$partial,'observations_written'=>$writtenTotal,'fresh_targets'=>$after['fresh'],'pending_targets'=>$after['pending'],'complete'=>$after['pending']===0,'months'=>$after['months'],'focus_allocation'=>$focusAllocation,'preexpiry_allocation'=>$preexpiry,'preexpiry_advisory'=>$preexpiryAdvisory,'gap_attempt_evidence'=>$gapAttemptEvidence],JSON_UNESCAPED_SLASHES)."\n";
}finally{$pdo->query("SELECT RELEASE_LOCK('anytour_top500_monthly_v1')");}
if($failed>0)exit(2);
