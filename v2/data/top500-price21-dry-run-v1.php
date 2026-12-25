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

function top500_price21_history_read(PDO $pdo,array $plan,float $deadline):array
{
    $routes=[];$result=[];$queries=0;$sqlSeconds=0.0;
    foreach($plan['targets'] as $target) {
        if($target['criterion']!=='hotel_batch') continue;
        foreach($target['hotel_ids'] as $id) $routes[(int)$target['departure_id']][(int)$id]=true;
    }
    foreach($routes as $city=>$ids)foreach(array_chunk(array_keys($ids),100) as $chunk) {
        $remaining=(int)floor($deadline-microtime(true));
        if($remaining<7)throw new RuntimeException('price21_history_deadline');
        $where=str_replace('INTERVAL 36 HOUR','INTERVAL 30 DAY',top500_eligible_filter(count($chunk),true),$count);
        if($count!==1)throw new RuntimeException('price21_history_contract');
        // Session caps all reads; plain prepared SELECT works in both
        // supported DB dialects. No unbounded fallback.
        $started=microtime(true);
        $q=$pdo->prepare("SELECT
            o.hotel_id,o.departure_date,MIN(o.price) historical_min
            FROM tour_price_observations o WHERE $where GROUP BY o.hotel_id,o.departure_date");
        $q->execute([...$chunk,$city,$plan['date_from'],$plan['date_to']]);
        while($row=$q->fetch(PDO::FETCH_ASSOC)) $result[$city][(int)$row['hotel_id']][$row['departure_date']]=(float)$row['historical_min'];
        ++$queries;$sqlSeconds+=microtime(true)-$started;
    }
    return ['history'=>$result,'queries'=>$queries,'query_seconds'=>round($sqlSeconds,3)];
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
        'history_sql_seconds'=>$history['query_seconds'],'legacy'=>top500_price21_summary($ordinary,$oldExecution,$oldPass),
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
