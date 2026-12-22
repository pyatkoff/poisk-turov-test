<?php
/** Read the fixed group and bounded single-hotel ledger. Never disclose search handles or provider text. */
declare(strict_types=1);

const HW_DATA = '/var/www/anytoour/data/www/anytoour.ru/data';
const HW_DB = 'c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13';
const HW_COLLECTOR = 'e5f2b05664e8e42ff0114a1e5ba4f50153afc6e39b04727a324a213ed9daace3';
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
    if (!$rows) return 'HOTEL_WINDOW_OK current=none previous=none same=0';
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

/** Public catalogue IDs without a price at 2026-12-22 12:23:46 UTC, ascending. */
const HW_SINGLE_IDS = [
    265,269,302,330,342,454,537,541,548,796,797,968,969,1028,1258,1465,
    1554,1672,2026,2061,2077,2436,2478,2721,2822,2948,2968,2980,2984,2986,2990,3006,
    3018,3021,3022,3726,3737,4235,4262,4283,4339,4403,4957,7449,7455,7458,7856,7897,
    7898,7935,8019,8020,8033,8094,8105,8169,9230,9395,12117,12170,12201,13935,14130,15799,
    15852,15857,15862,16776,16943,17683,22718,22785,22789,22836,22940,23264,23721,23723,23738,23755,
    23756,24744,27647,28505,28662,28668,32226,32412,35036,35174,36449,37165,37172,37470,38640,40880,
    40895,40897,40913,41494,41498,42509,42534,43743,44442,44984,45232,45287,45544,45733,46569,46747,
    47185,47213,47460,47468,49176,49287,49342,50533,50546,51931,52256,53706,54709,54735,55570,57466,
    59548,59912,60163,60589,60787,60788,61615,62505,63688,63689,63901,64079,64528,64624,64775,64955,
    66371,66375,66450,66611,66666,66681,67048,68194,68663,69130,69179,70050,70778,72910,74019,74110,
    74114,74509,75658,75800,76121,76125,76208,77810,78456,78669,78834,78845,79974,80048,80057,80656,
    80748,80856,80866,80955,81449,82106,82422,82545,82631,82676,83059,97001,99319,99608,100893,102031,
    102191,102321,102527,102774,103021,103124,103272,103273,103733,103745,104035,104048,104626,108372,109149,109889,
    110940,111414,111488,111489,112109,112772,113096,113292,113553,115812,115905,116451,116757,118713,118996,121699,
    125550,126013,126101,126417,127009,127988,128282,128830,129041,130774,131002,131884,143790,158417,159358,
];

/** One DB clock for all attempts and their matching scheduled observations.
 * A write count alone cannot show whether a usable product was observed.
 * 2 = eligible now, 1 = once eligible but aged out, 0 = no eligible record.
 */
function hw_single_sql(): string {
    return "SELECT a.id,a.target_key,a.hotel_ids_json,a.country_id,a.date_from,a.date_to,
            a.departure_id,a.region_id,a.nights_from,a.nights_to,a.status,a.search_id,
            a.rows_received,a.observations_written,
            CAST(UNIX_TIMESTAMP(a.started_at) AS SIGNED) started_epoch,
            CAST(UNIX_TIMESTAMP(a.finished_at) AS SIGNED) finished_epoch,
            CAST(UNIX_TIMESTAMP() AS SIGNED) now_epoch,
            CAST(COALESCE((SELECT MAX(IF(o.observed_at>DATE_SUB(NOW(),INTERVAL 36 HOUR)
                    AND o.departure_date>CURDATE()
                    AND o.departure_date<=LAST_DAY(DATE_ADD(CURDATE(),INTERVAL 11 MONTH)),2,1))
                FROM tour_price_observations o FORCE INDEX (idx_price_hotel_date)
                WHERE a.search_id IS NOT NULL AND a.observations_written>0
                    AND o.hotel_id=CAST(SUBSTRING_INDEX(SUBSTRING_INDEX(a.target_key,':',2),':',-1) AS UNSIGNED)
                    AND o.search_id=a.search_id AND o.country_id=a.country_id AND o.departure_id=1
                    AND o.departure_date BETWEEN a.date_from AND a.date_to
                    AND o.departure_date>DATE(o.observed_at)
                    AND o.observed_at BETWEEN a.started_at AND COALESCE(a.finished_at,NOW())
                    AND o.source='scheduled_monitor' AND o.currency='RUB' AND o.price>0
                    AND o.nights BETWEEN 5 AND 14 AND o.adults=2 AND o.children_count=0
                    AND COALESCE(o.child_ages_signature,'')='' AND o.meal_id IN (2,3,4,5,7,9)
                    AND TRIM(o.tour_id)<>'' AND TRIM(o.room_type)<>''),0) AS SIGNED) proof
        FROM tour_matrix_collection_attempts a
        WHERE a.criterion='hotel_batch' AND a.target_key LIKE 'single:%'
            AND a.started_at>=DATE_SUB(NOW(),INTERVAL 7 DAY)
        ORDER BY a.id DESC LIMIT 20001";
}

/** Status per distinct hotel over seven days. A completed nonempty search takes
 * precedence over a completed empty one. Otherwise show the latest attempt.
 * Price evidence is independent, including saved partials on later failures.
 */
function hw_single_format(array $rows): string {
    $pin='08971b9b2b7dcb23a313a3b6fe9e2c3e442d7e74eef8155f6fab47eacc2ef2c1';
    hw_check(count(HW_SINGLE_IDS)===239 && hash('sha256',implode(',',HW_SINGLE_IDS))===$pin);
    hw_check(array_is_list($rows) && count($rows)<=20000);
    $code=['started'=>'R','success'=>'S','empty'=>'E','failure'=>'F','timeout'=>'T'];
    $state=$proof=[];
    $previous=PHP_INT_MAX;
    foreach ($rows as $a) {
        $ids=json_decode($a['hotel_ids_json'],false,3,JSON_THROW_ON_ERROR);
        hw_check(is_array($ids) && array_is_list($ids) && count($ids)===1 && is_int($ids[0]) && $ids[0]>0);
        $id=$ids[0];
        $from=$a['date_from']; $to=$a['date_to'];
        $date=DateTimeImmutable::createFromFormat('!Y-m-d',$from);
        $end=DateTimeImmutable::createFromFormat('!Y-m-d',$to);
        hw_check($date && $end && $date->format('Y-m-d')===$from && $end->format('Y-m-d')===$to
            && $date<=$end && $date->diff($end)->days<=6
            && is_int($a['country_id']) && $a['country_id']>0 && $a['departure_id']===1
            && array_key_exists('region_id',$a) && $a['region_id']===null
            && $a['nights_from']===5 && $a['nights_to']===14
            && $a['target_key']==="single:$id:1:".$a['country_id'].":$from:$to");
        $status=$a['status']; $start=$a['started_epoch']; $now=$a['now_epoch'];
        hw_check(array_key_exists('finished_epoch',$a) && array_key_exists('search_id',$a));
        $finish=$a['finished_epoch']; $search=$a['search_id'];
        hw_check(is_int($a['id']) && $a['id']>0 && $a['id']<$previous && isset($code[$status])
            && is_int($now) && $now===$rows[0]['now_epoch'] && is_int($start)
            && $start>0 && $start>=$now-604800 && $start<=$now
            && ($status==='started' ? $finish===null : is_int($finish) && $finish>=$start && $finish<=$now)
            && ($search===null ? in_array($status,['started','failure'],true) : is_int($search) && $search>0));
        $previous=$a['id'];
        foreach (['rows_received','observations_written'] as $name)
            hw_check(is_int($a[$name]) && $a[$name]>=0 && $a[$name]<=4294967295);
        hw_check(($status!=='success' || $a['rows_received']>0)
            && ($status!=='empty' || $a['rows_received']===0)
            && in_array($a['proof'],[0,1,2],true)
            && (!$a['proof'] || ($search!==null && $a['observations_written']>0)));
        if (!isset($state[$id]) || $status==='success' || ($status==='empty' && $state[$id]!=='S'))
            $state[$id]=$code[$status];
        $proof[$id]=max($a['proof'],$proof[$id]??0);
    }
    hw_check(count($state)<=1330);
    $statuses=$prices='';
    foreach (HW_SINGLE_IDS as $id) {
        $statuses.=$state[$id]??'N';
        $prices.=$proof[$id]??0;
        unset($state[$id],$proof[$id]);
    }
    hw_check(count($state)<=1091);
    $counts=array_count_values($state);
    $other=[];
    foreach (['S','E','R','F','T'] as $letter) $other[]=$counts[$letter]??0;
    $other[]=count(array_filter($proof));
    $other[]=count(array_keys($proof,2,true));
    return 'HOTEL_SINGLE_OK cohort='.$pin.' attempts='.count($rows).' status='.$statuses
        .' price='.$prices.' other='.implode(',',$other);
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
        $receipt.="\n".hw_single_format($db->query(hw_single_sql())->fetchAll(PDO::FETCH_ASSOC));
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
