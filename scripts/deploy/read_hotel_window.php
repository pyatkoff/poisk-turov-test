<?php
/** Read two attempts of one fixed hotel window. Never disclose the search handle or provider text. */
declare(strict_types=1);

const HW_DATA = '/var/www/anytoour/data/www/anytoour.ru/data';
const HW_DB = 'c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13';
const HW_COLLECTOR = '099219eb694be5af1e5f39fa3c67cae690d7e701ae0baffea7767ede1f52f7b6';
const HW_KEY = 'monthly:2027-01:2027-01-22:2027-01-28:1:16:ffcbb596b089c7d4';
const HW_GROUP = 'ffcbb596b089c7d4559d5be322ed62e66dd9bed6fe5a6c32063baa245d1f8478';

function hw_check(bool $ok): void {
    if (!$ok) throw new RuntimeException('invalid_window');
}

function hw_error(string $status, ?string $raw): string {
    if ($status==='timeout') return 'timeout';
    if ($status!=='failure') return $raw===null ? 'none' : 'unknown';
    $raw ??= '';
    if (preg_match('/\ATourvisor HTTP ([1-5][0-9]{2}) after [1-4] attempt\(s\)\z/D',$raw,$m)) {
        return 'http_'.$m[1];
    }
    if (preg_match('/\ATourvisor connection error after [1-4] attempts: /',$raw)) {
        return stripos($raw,'timed out')!==false ? 'timeout' : 'transport';
    }
    if (str_starts_with($raw,'SQLSTATE[')) return 'storage';
    return match ($raw) {
        'unrecognized Tourvisor result shape; not an empty search', 'Invalid Tourvisor JSON response' => 'bad_shape',
        'observation_transaction_unavailable', 'observation_commit_failed', 'Invalid database observation clock' => 'storage',
        'no searchId' => 'no_search',
        'TOURVISOR_JWT is not configured' => 'auth',
        default => 'unknown',
    };
}

/** Attempts are distinct rows in descending primary-key order. Resuming can update a row in place. */
function hw_format(array $rows): string {
    hw_check(array_is_list($rows) && count($rows)>=1 && count($rows)<=2);
    $parts=[];
    foreach ($rows as $i=>$row) {
        foreach (['region_id','finished_epoch','search_id','error_text'] as $name) hw_check(array_key_exists($name,$row));
        hw_check($row['criterion']==='hotel_batch' && $row['target_key']===HW_KEY
            && $row['departure_id']===1 && $row['country_id']===16 && $row['region_id']===null
            && $row['date_from']==='2027-01-22' && $row['date_to']==='2027-01-28'
            && $row['nights_from']===5 && $row['nights_to']===14);
        $ids=json_decode($row['hotel_ids_json'],false,3,JSON_THROW_ON_ERROR);
        hw_check(is_array($ids) && count($ids)===30);
        foreach ($ids as $id) hw_check(is_int($id) && $id>0);
        sort($ids,SORT_NUMERIC);
        hw_check(hash('sha256',implode(',',$ids))===HW_GROUP);
        $status=$row['status'];
        $start=$row['started_epoch'];
        $end=$row['finished_epoch'];
        $now=$row['now_epoch'];
        $search=$row['search_id'];
        hw_check(is_int($row['id']) && $row['id']>0 && is_int($now) && is_int($start)
            && $start>0 && $start>=$now-604800 && $start<=$now
            && (!$i || ($row['id']<$rows[0]['id'] && $start<=$rows[0]['started_epoch'] && $now===$rows[0]['now_epoch'])));
        hw_check(in_array($status,['started','success','empty','timeout','failure'],true)
            && ($status==='started' ? $end===null : is_int($end) && $end>=$start && $end<=$now)
            && ($search===null ? in_array($status,['started','failure'],true) : is_int($search) && $search>0));
        foreach (['rows_received','observations_written'] as $name) {
            hw_check(is_int($row[$name]) && $row[$name]>=0 && $row[$name]<=4294967295);
        }
        hw_check(($status!=='empty' || $row['rows_received']===0)
            && ($status!=='success' || $row['rows_received']>0));
        $parts[]=implode(',',[$status,$start,$end??0,(int)($search!==null),$row['rows_received'],
            $row['observations_written'],hw_error($status,$row['error_text'])]);
    }
    $same=isset($rows[1]['search_id']) && $rows[1]['search_id']===$rows[0]['search_id'];
    return 'HOTEL_WINDOW_OK current='.$parts[0].' previous='.($parts[1]??'none').' same='.(int)$same;
}

function hw_verify_files(): void {
    foreach (['db-v1.php'=>HW_DB,'top500-daily-collector-v1.php'=>HW_COLLECTOR] as $name=>$pin) {
        $path=HW_DATA.'/'.$name;
        clearstatcache(true,$path);
        hw_check(realpath($path)===$path && is_file($path) && hash_file('sha256',$path)===$pin);
    }
}

function hw_read(): string {
    hw_check(PHP_SAPI==='cli');
    hw_verify_files();
    require_once HW_DATA.'/db-v1.php';
    $db=v2_data_db();
    hw_check($db->getAttribute(PDO::ATTR_DRIVER_NAME)==='mysql' && !$db->inTransaction());
    $db->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    try {
        $query=$db->prepare("SELECT id,criterion,target_key,departure_id,country_id,region_id,hotel_ids_json,
            date_from,date_to,nights_from,nights_to,status,search_id,rows_received,observations_written,error_text,
            CAST(UNIX_TIMESTAMP(started_at) AS SIGNED) started_epoch,
            CAST(UNIX_TIMESTAMP(finished_at) AS SIGNED) finished_epoch,CAST(UNIX_TIMESTAMP() AS SIGNED) now_epoch
            FROM tour_matrix_collection_attempts
            WHERE criterion='hotel_batch' AND target_key=? AND departure_id=1 AND country_id=16
              AND date_from='2027-01-22' AND date_to='2027-01-28' AND nights_from=5 AND nights_to=14
              AND started_at>=DATE_SUB(NOW(),INTERVAL 7 DAY) ORDER BY id DESC LIMIT 2");
        $query->execute([HW_KEY]);
        $receipt=hw_format($query->fetchAll(PDO::FETCH_ASSOC));
    } finally {
        $db->exec('ROLLBACK');
    }
    hw_verify_files();
    return $receipt;
}

if (PHP_SAPI!=='cli') exit(1);
if (__FILE__==='Standard input code' || realpath($_SERVER['SCRIPT_FILENAME']??'')===__FILE__) {
    ini_set('display_errors','0');
    ini_set('log_errors','0');
    ob_start();
    try {
        $receipt=hw_read();
        hw_check(ob_get_length()===0);
    } catch (Throwable $e) {
        ob_end_clean();
        exit(1);
    }
    ob_end_clean();
    echo $receipt,"\n";
}
