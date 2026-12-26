<?php
/** Operator-only read-only planning diagnostic. Never start searches, update
 * attempts, edit posts, install files or run the collector's CLI entry point. */
declare(strict_types=1);
require_once __DIR__.'/top500-daily-collector-v1.php';
require_once __DIR__.'/top500-price21-plan-v1.php';

function top500_price21_read_limit(PDO $pdo):string
{
    $version=(string)$pdo->query('SELECT VERSION()')->fetchColumn();
    if(stripos($version,'MariaDB')!==false){
        $pdo->exec('SET SESSION max_statement_time=6');
        return 'mariadb';
    }
    if(preg_match('/^(?:5\.7|8\.|9\.)/',$version)){
        $pdo->exec('SET SESSION max_execution_time=6000');
        return 'mysql';
    }
    throw new RuntimeException('unsupported_db_read_timeout');
}

function top500_price21_history_read(PDO $pdo,array $plan,float $deadline,bool $sevenNights=false):array
{
    // Use the existing compact monthly-segment daily rollup as a comparative
    // seasonal ranking only. This table is not a live quote or exact-day price
    // source. Avoid rescanning the much larger tour_price_observations table.
    $routes=[];$result=[];$queries=0;$sqlSeconds=0.0;$months=[];
    $first=new DateTimeImmutable($plan['date_from']);
    $last=new DateTimeImmutable($plan['date_to']);
    for($d=$first;$d<=$last;$d=$d->modify('+1 day')){
        $months[$d->format('Ym')][]=$d->format('Y-m-d');
    }
    foreach($plan['targets'] as $target) {
        if($target['criterion']!=='hotel_batch') continue;
        foreach($target['hotel_ids'] as $id) $routes[(int)$target['departure_id']][(int)$target['country_id']][(int)$id]=true;
    }
    $monthRows=0;$nights=$sevenNights?'nights=7':'nights BETWEEN 5 AND 14';
    foreach($routes as $city=>$countries)foreach($countries as $country=>$ids)
        foreach(array_chunk(array_keys($ids),25) as $chunk) {
        if($deadline-microtime(true)<7)throw new RuntimeException('price21_history_deadline');
        $marks=implode(',',array_fill(0,count($chunk),'?'));
        $started=microtime(true);
        $q=$pdo->prepare("SELECT hotel_id,departure_year,departure_month,MIN(min_price) historical_min
            FROM tour_price_daily FORCE INDEX (idx_price_daily_hotel)
            WHERE hotel_id IN ($marks) AND departure_id=? AND country_id=?
              AND price_date>=DATE_SUB(CURDATE(),INTERVAL 14 DAY) AND price_date<=CURDATE()
              AND calculated_at<=NOW() AND departure_year*100+departure_month BETWEEN ? AND ?
              AND $nights AND adults=2 AND children_count=0
              AND child_ages_signature='' AND currency='RUB' AND meal_id IN (2,3,4,5,7,9)
              AND min_price>0 AND observation_count>0
            GROUP BY hotel_id,departure_year,departure_month");
        $q->execute([...$chunk,$city,$country,(int)$first->format('Ym'),(int)$last->format('Ym')]);
        while($row=$q->fetch(PDO::FETCH_ASSOC)){
            $month=sprintf('%04d%02d',(int)$row['departure_year'],(int)$row['departure_month']);
            $price=(float)$row['historical_min'];$id=(int)$row['hotel_id'];
            if(!isset($ids[$id])||!isset($months[$month])||!is_finite($price)||$price<=0)continue;
            ++$monthRows;
            foreach($months[$month] as $date)$result[$city][$id][$date]=$price;
        }
        ++$queries;$sqlSeconds+=microtime(true)-$started;
    }
    $known=0;foreach($result as $ids)$known+=count($ids);
    return ['history'=>$result,'queries'=>$queries,'query_seconds'=>round($sqlSeconds,3),
        'route_hotels_with_history'=>$known,'season_month_rows'=>$monthRows,'source'=>'tour_price_daily_monthly_segment_14d'];
}

/** Comparable departure-date history for the authorized near-term pilot:
 * the exact daily rollup is indexed by hotel/departure date/observation date.
 * Standardize to seven nights and two adults; unknown is not assigned a
 * seasonal proxy. This is a ranking signal, not a current supplier quote. */
function top500_price21_near_history_read(PDO $pdo,array $plan,float $deadline):array
{
    $first=new DateTimeImmutable($plan['date_from']);
    $last=min($first->modify('+41 days'),new DateTimeImmutable($plan['date_to']));
    $routes=[];$result=[];$queries=0;$sqlSeconds=0.0;$rows=0;
    foreach($plan['targets'] as $t)if($t['criterion']==='hotel_batch')
        foreach($t['hotel_ids'] as $id)$routes[(int)$t['departure_id']][(int)$t['country_id']][(int)$id]=true;
    foreach($routes as $city=>$countries)foreach($countries as $country=>$ids)
        foreach(array_chunk(array_keys($ids),25) as $chunk){
        if($deadline-microtime(true)<7)throw new RuntimeException('near_history_deadline');
        $marks=implode(',',array_fill(0,count($chunk),'?'));$start=microtime(true);
        $q=$pdo->prepare("SELECT hotel_id,departure_date,MIN(min_price) historical_min
            FROM tour_price_daily_exact FORCE INDEX (idx_price_daily_exact_hotel_departure)
            WHERE hotel_id IN ($marks) AND departure_id=? AND country_id=?
              AND departure_date BETWEEN ? AND ?
              AND price_date>=DATE_SUB(CURDATE(),INTERVAL 14 DAY) AND price_date<=CURDATE()
              AND calculated_at<=NOW() AND nights=7 AND adults=2 AND children_count=0
              AND child_ages_signature='' AND currency='RUB' AND meal_id IN (2,3,4,5,7,9)
              AND min_price>0 AND observation_count>0
            GROUP BY hotel_id,departure_date");
        $q->execute([...$chunk,$city,$country,$first->format('Y-m-d'),$last->format('Y-m-d')]);
        while($row=$q->fetch(PDO::FETCH_ASSOC)){
            $id=(int)$row['hotel_id'];$d=(string)$row['departure_date'];$price=(float)$row['historical_min'];
            if(!isset($ids[$id])||$d<$first->format('Y-m-d')||$d>$last->format('Y-m-d')||!is_finite($price)||$price<=0)continue;
            $result[$city][$id][$d]=$price;++$rows;
        }
        ++$queries;$sqlSeconds+=microtime(true)-$start;
    }
    $known=0;foreach($result as $ids)$known+=count($ids);
    return ['history'=>$result,'queries'=>$queries,'query_seconds'=>round($sqlSeconds,3),
        'route_hotels_with_history'=>$known,'exact_hotel_days'=>$rows,'source'=>'tour_price_daily_exact_7n_14d'];
}

/** Price index per route/date: compare each hotel's own prices to its median,
 * rather than comparing absolute prices of different hotel mixes. A small or
 * unobserved sample is never labelled cheap. Values use observed minima on
 * comparable seven-night packages, not guaranteed like-for-like products. */
function top500_price21_pattern_summary(array $history,array $plan,bool $monthly=false):array
{
    $median=static function(array $v):float {
        sort($v,SORT_NUMERIC);$n=count($v);
        return $n%2?(float)$v[intdiv($n,2)]:((float)$v[$n/2-1]+(float)$v[$n/2])/2;
    };
    $routes=[];
    foreach($plan['targets'] as $t)if($t['criterion']==='hotel_batch')
        foreach($t['hotel_ids'] as $id)$routes[(int)$t['departure_id']][(int)$t['country_id']][(int)$id]=true;
    $out=[];
    foreach($routes as $city=>$countries)foreach($countries as $country=>$ids){
        $indices=[];$prices=[];$baselineHotels=0;
        foreach($ids as $id=>$_) {
            $observed=[];
            foreach($history[$city][$id]??[] as $d=>$p){
                if(!is_numeric($p)||!is_finite((float)$p)||(float)$p<=0)continue;
                $key=$monthly?substr($d,0,7):$d;
                $observed[$key]=min($observed[$key]??INF,(float)$p);
            }
            if(count($observed)<3)continue;
            $base=$median(array_values($observed));++$baselineHotels;
            foreach($observed as $d=>$p){$indices[$d][]=$p/$base;$prices[$d][]=$p;}
        }
        // Conservative floor: at least three comparable hotels and 15% of
        // the route's comparable baseline population. Never rank empty data.
        $minSample=max(3,(int)ceil($baselineHotels*0.15));$ranked=[];$covered=0;
        foreach($indices as $date=>$v){
            if(count($v)<$minSample)continue;
            ++$covered;
            $ranked[]=['period'=>$date,'relative_index'=>round($median($v),4),
                'median_minimum_rub'=>round($median($prices[$date]),0),'comparable_hotels'=>count($v)];
        }
        usort($ranked,static fn($a,$b)=>[$a['relative_index'],-$a['comparable_hotels'],$a['period']]<=>[$b['relative_index'],-$b['comparable_hotels'],$b['period']]);
        $out[]=['departure_id'=>$city,'country_id'=>$country,'catalogue_hotels'=>count($ids),
            'baseline_hotels'=>$baselineHotels,'indexed_periods'=>$covered,'min_sample'=>$minSample,
            'lowest_periods'=>array_slice($ranked,0,$monthly?4:7)];
    }
    return $out;
}

function top500_price21_summary(array $queue,array $execution,array $selected):array
{
    $ids=[];$unknown=[];$retained=0;$cells=0;
    foreach($selected as $target) {
        if($target['resume_search_id']!==null) ++$retained;
        foreach($target['hotel_ids'] as $id) {
            $key=$target['departure_id'].':'.$id;$ids[$key]=true;
            if(($target['_price21_known']??true)===false)$unknown[$key]=true;
        }
        $cells+=count($target['hotel_ids'])*((new DateTimeImmutable($target['date_from']))->diff(new DateTimeImmutable($target['date_to']))->days+1);
    }
    return ['physical_due'=>count($execution),'selected'=>count($selected),'retained'=>$retained,
        'selected_unique_route_hotels'=>count($ids),'without_history'=>count($unknown),'selected_requested_cells'=>$cells,
        'completed_cells'=>$queue['fresh_cells']??null,'protected_cells'=>$queue['protected_cells']??null];
}

function top500_price21_compare(PDO $pdo,int $budget=100,?string &$stage=null):array
{
    if($budget<1||$budget>100)throw new InvalidArgumentException('invalid budget');
    $deadline=microtime(true)+120;
    // Existing read-only installer also uses this calendar entry point.
    $stage='calendar';
    [$legacy,,$catalogue]=top500_calendar($pdo,12,1,true);
    if(count($catalogue)!==1589)throw new RuntimeException('unexpected_catalogue_size');
    $active=[];foreach($legacy['targets'] as $target)if($target['departure_id']===1)$active+=array_flip($target['hotel_ids']);
    if(array_diff_key(array_flip($catalogue),$active))throw new RuntimeException('incomplete_catalogue_coverage');
    $stage='attempts';
    $attempts=top500_monthly_attempts($pdo);
    $now=(int)$pdo->query('SELECT UNIX_TIMESTAMP()')->fetchColumn();
    $stage='history';
    $history=top500_price21_history_read($pdo,$legacy,$deadline);
    $stage='queues';
    $ordinary=v2_top500_monthly_queue($legacy['targets'],$attempts,$now,24,top500_priorities($catalogue));
    $candidate=v2_top500_price21_plan($legacy,$attempts,$history['history'],$now);
    $rollback=v2_top500_price21_plan($legacy,$attempts,[],$now,24,true);
    $stage='missing';
    $missing=top500_missing_prices($pdo,[1=>array_fill_keys($catalogue,true)],$legacy,true)[1]??[];
    $stage='hints';
    $hints=top500_departure_hints($pdo,$missing,$legacy);
    $stage='recovery';
    $recovery=$missing?top500_expired_windows($pdo,$attempts,$now):[];
    $stage='select';
    $oldExecution=v2_top500_execution_targets($ordinary['targets']);
    $candidateExecution=v2_top500_price21_execution_targets($candidate['targets']);
    $rollbackExecution=v2_top500_price21_execution_targets($rollback['targets']);
    $oldPass=top500_coverage_pass($oldExecution,[], $budget,0,'',0,$missing,$hints,$recovery);
    $addSingles=static function(array $pass)use($legacy,$catalogue,$missing,$hints,$attempts,$now,$budget):array {
        return top500_with_singles($pass,top500_single_targets($legacy,$catalogue,$missing,$hints,$attempts,$pass,$now,$budget),$budget);
    };
    $candidatePass=$addSingles(array_slice($candidateExecution,0,$budget));
    $rollbackPass=$addSingles(array_slice($rollbackExecution,0,$budget));
    $oldPass=$addSingles($oldPass);
    if(microtime(true)>=$deadline)throw new RuntimeException('price21_compare_deadline');
    return ['mode'=>'read_only_planning_not_supplier_result','budget'=>$budget,'catalogue'=>count($catalogue),
        'calendar_from'=>$legacy['date_from'],'calendar_to'=>$legacy['date_to'],'history_sql_queries'=>$history['queries'],
        'history_sql_seconds'=>$history['query_seconds'],'history_source'=>$history['source'],'history_route_hotels'=>$history['route_hotels_with_history'],'history_season_month_rows'=>$history['season_month_rows'],'legacy'=>top500_price21_summary($ordinary,$oldExecution,$oldPass),
        'candidate'=>top500_price21_summary($candidate,$candidateExecution,$candidatePass),'weekly_compatible'=>top500_price21_summary($rollback,$rollbackExecution,$rollbackPass)];
}

if(realpath($_SERVER['SCRIPT_FILENAME']??'')!==__FILE__)return;
if(PHP_SAPI!=='cli'||$argc!==1)throw new RuntimeException('price21_read_only_cli_only');
$pdo=v2_data_db();
// Bound all reads and enforce a consistent, read-only snapshot. No locks,
// receipts or writes are created; existing scheduled collector is untouched.
$pdo->exec('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
top500_price21_read_limit($pdo);
$pdo->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
try {
    echo 'TOP500_PRICE21_DRY_RUN '.json_encode(top500_price21_compare($pdo),JSON_THROW_ON_ERROR)."\n";
} finally { $pdo->exec('ROLLBACK'); }
