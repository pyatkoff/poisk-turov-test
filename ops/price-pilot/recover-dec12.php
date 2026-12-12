<?php
declare(strict_types=1);
// Fixed incident only. Use via the PRICE carrier with its three locks held.
if (PHP_SAPI !== 'cli' || $argc !== 3 || !in_array($argv[2],['rehearse','apply'],true)) exit(2);
date_default_timezone_set('UTC');
require_once $argv[1].'/db-v1.php';
require_once $argv[1].'/price-segment-v1.php';
const DATES = ['2026-12-11','2026-12-12'];
const TABLES = ['exact'=>'tour_price_daily_exact','coarse'=>'tour_price_daily'];
function ensure(bool $ok, string $reason): void {
    if (!$ok) throw new RuntimeException($reason);
}
function reportPrice(string $event, array $data): void {
    fwrite(STDOUT,'PRICE_RECOVERY_'. $event.' '.json_encode($data,JSON_THROW_ON_ERROR)."\n");
    fflush(STDOUT);
}
function connection(): PDO {
    $c = v2_data_db_config();
    $db = new PDO($c['dsn'],$c['user'],$c['password'],[
        PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false,
        PDO::MYSQL_ATTR_USE_BUFFERED_QUERY=>false,
    ]);
    $db->exec("SET SESSION innodb_lock_wait_timeout=4,lock_wait_timeout=5,sql_mode='STRICT_ALL_TABLES,NO_ENGINE_SUBSTITUTION'");
    return $db;
}
function scalarRow(PDO $db,string $sql,array $bind=[]): array {
    $q=$db->prepare($sql);
    $q->execute($bind);
    $result=$q->fetch(PDO::FETCH_NUM);
    $q->closeCursor();
    return $result;
}
function sourceStats(PDO $db,string $day,?int $limit=null): array {
    [$n,$top,$ok]=scalarRow($db,'SELECT COUNT(*),MAX(id),SUM(price>0) FROM tour_price_observations FORCE INDEX(idx_price_observed_at)
        WHERE observed_at>=? AND observed_at<DATE_ADD(?,INTERVAL 1 DAY) AND id<=?',[$day,$day,$limit??PHP_INT_MAX]);
    ensure((int)$ok>0 && $n<=1500000 && (int)$top>0,'SOURCE_BOUNDS');
    return ['observations'=>(int)$n,'upper_id'=>(int)$top,'priced'=>(int)$ok];
}
function emptyDates(PDO $db): void {
    foreach(TABLES as $table){
        ensure(scalarRow($db,'SELECT ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?',[$table])[0]==='InnoDB','TABLE_ENGINE');
        ensure((int)scalarRow($db,"SELECT COUNT(*) FROM $table WHERE price_date IN (?,?)",DATES)[0]===0,'DAY_NOT_EMPTY');
    }
}
function medianPrice(array $p): float {
    sort($p,SORT_NUMERIC);$n=count($p);$i=intdiv($n,2);
    return $n%2 ? $p[$i] : ($p[$i-1]+$p[$i])/2;
}
function stageDay(PDO $reader,PDO $db,string $kind,string $day,array $source,array $cols): void {
    $isExact=$kind==='exact';
    $order=$isExact ? "departure_id,hotel_id,departure_date,nights,adults,children_count,child_ages_signature,COALESCE(meal_id,0),COALESCE(room_id,0),COALESCE(room_type,''),COALESCE(operator_id,0),currency,price,id"
        : "departure_id,country_id,COALESCE(region_id,0),hotel_id,departure_year,departure_month,nights,adults,children_count,child_ages_signature,COALESCE(meal_id,0),currency,price";
    $q=$reader->prepare("SELECT search_id,departure_id,country_id,region_id,subregion_id,hotel_id,departure_date,departure_year,departure_month,nights,adults,children_count,child_ages_signature,meal_id,room_id,room_type,operator_id,currency,price
        FROM tour_price_observations FORCE INDEX(idx_price_observed_at)
        WHERE observed_at>=? AND observed_at<DATE_ADD(?,INTERVAL 1 DAY) AND price>0 AND id<=? ORDER BY $order");
    $q->execute([$day,$day,$source['upper_id']]);
    $buffer=[];$stmt=null;
    $flush=static function()use(&$buffer,&$stmt,$kind,$cols,$db){
        $n=count($buffer);
        if(!$n)return;
        if(!$stmt || $n!==256){
            $pattern='('.implode(',',array_fill(0,count($cols)+2,'?')).')';
            $stmt=$db->prepare("INSERT INTO recover_$kind (price_date,calculated_at,".implode(',',$cols).') VALUES '.implode(',',array_fill(0,$n,$pattern)));
        }
        $stmt->execute(array_merge(...$buffer));$buffer=[];
    };
    $n=0;$groups=0;$prior=null;$prices=[];$searches=[];$first=null;$now=gmdate('Y-m-d H:i:s');
    $finish=static function()use(&$first,&$prices,&$searches,&$groups,&$buffer,$flush,$day,$now,$cols){
        if(!$first)return;
        $first['min_price']=min($prices);$first['max_price']=max($prices);
        $first['median_price']=medianPrice($prices);
        $first['observation_count']=count($prices);
        $first['independent_search_count']=count($searches);
        $row=[$day,$now];
        foreach($cols as $col)$row[]=$first[$col];
        $buffer[]=$row;
        if(count($buffer)===256)$flush();
        ++$groups;$prices=[];$searches=[];
    };
    while($r=$q->fetch(PDO::FETCH_ASSOC)){
        ++$n;
        if($isExact){
            $key=v2_price_segment_fingerprint($r);
            $r['segment_fingerprint']=$key;
            foreach(['meal_id','room_id','operator_id'] as $col)$r[$col]=(int)$r[$col];
            $r['room_type']=(string)$r['room_type'];$r['currency']=strtoupper($r['currency']);
        }else{
            $key=[$r['departure_id'],$r['country_id'],$r['region_id'],$r['hotel_id'],$r['departure_year'],$r['departure_month'],$r['nights'],$r['adults'],$r['children_count'],$r['child_ages_signature'],$r['meal_id'],$r['currency']];
        }
        if($prior!==$key){$finish();$prior=$key;$first=$r;}
        $prices[]=(float)$r['price'];
        if($isExact && (int)$r['search_id']>0)$searches[$r['search_id']]=true;
    }
    $q->closeCursor();$finish();$flush();
    ensure($n===$source['priced'] && $groups>0,'SOURCE_DISAGREES');
}
function digestDay(PDO $db,string $table,array $cols,string $day): array {
    $order=$cols[0]==='segment_fingerprint'?'segment_fingerprint':implode(',',$cols);
    $q=$db->prepare('SELECT '.implode(',',$cols)." FROM $table WHERE price_date=? ORDER BY $order");
    $q->execute([$day]);$hash=hash_init('sha256');$count=0;$obs=0;
    $pos=array_search('observation_count',$cols,true);
    while($row=$q->fetch(PDO::FETCH_NUM)){
        $obs+=(int)$row[$pos];
        hash_update($hash,json_encode(array_map(static fn($v)=>$v===null?null:(string)$v,$row),JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES)."\n");
        ++$count;
    }
    $q->closeCursor();
    return ['groups'=>$count,'observations'=>$obs,'sha256'=>hash_final($hash)];
}
$exact = [
    'segment_fingerprint', 'departure_id', 'country_id', 'region_id', 'subregion_id',
    'hotel_id', 'departure_date', 'nights', 'adults', 'children_count', 'child_ages_signature',
    'meal_id', 'room_id', 'room_type', 'operator_id', 'currency', 'min_price', 'median_price',
    'max_price', 'observation_count', 'independent_search_count',
];
$coarse = [
    'departure_id', 'hotel_id', 'departure_year', 'departure_month', 'nights',
    'adults', 'children_count', 'child_ages_signature', 'meal_id', 'currency',
    'country_id', 'region_id', 'min_price', 'median_price', 'max_price', 'observation_count',
];
$cols=['exact'=>$exact,'coarse'=>$coarse];
$phase='preflight';
try{
    $db=connection();$reader=connection();
    emptyDates($db);
    $proof = $argv[2]==='apply' ? json_decode(stream_get_contents(STDIN),true,16,JSON_THROW_ON_ERROR) : null;
    if($argv[2]==='apply')ensure(array_keys($proof)===DATES,'MISSING_REHEARSAL');
    foreach(TABLES as $kind=>$table)$db->exec("CREATE TEMPORARY TABLE recover_$kind LIKE $table");
    $stats=[];
    foreach(DATES as $day){
        $phase='stage_'.$day;
        $reader->exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
        $reader->exec("START TRANSACTION READ ONLY");
        $src=sourceStats($reader,$day,$proof[$day]['source']['upper_id']??null);
        $stats[$day]=['source'=>$src];
        if($proof)ensure($src===$proof[$day]['source'],'SOURCE_CHANGED');
        foreach(TABLES as $kind=>$table){
            stageDay($reader,$db,$kind,$day,$src,$cols[$kind]);
            $digest=digestDay($db,"recover_$kind",$cols[$kind],$day);
            ensure($digest['observations']===$src['priced'],'INCOMPLETE_DAY');
            $stats[$day][$kind]=$digest;
        }
        $reader->exec("ROLLBACK");
        reportPrice('STAGED',[$day=>$stats[$day]]);
    }
    if(!$proof){reportPrice('REHEARSED',$stats);exit(0);}
    ensure($stats===$proof,'CANDIDATE_CHANGED');
    $phase='insert';
    $db->beginTransaction();
    emptyDates($db);
    foreach(DATES as $day){
        $src=$stats[$day]['source'];
        ensure(sourceStats($db,$day,$src['upper_id'])===$src,'WATERMARK_CHANGED');
        if($day===DATES[0])ensure(sourceStats($db,$day)===$src,'CLOSED_DATE_CHANGED');
        foreach(TABLES as $kind=>$table){
            $names='price_date,calculated_at,'.implode(',',$cols[$kind]);
            $insert=$db->prepare("INSERT INTO $table ($names) SELECT $names FROM recover_$kind WHERE price_date=?");
            $insert->execute([$day]);
            ensure($insert->rowCount()===$stats[$day][$kind]['groups'],'ROW_COUNT');
            ensure(digestDay($db,$table,$cols[$kind],$day)===$stats[$day][$kind],'STORED_DIGEST');
        }
    }
    $phase='commit';$db->commit();
    $phase='readback';
    $verify=connection();
    foreach(DATES as $day)foreach(TABLES as $kind=>$table){
        ensure(digestDay($verify,$table,$cols[$kind],$day)===$stats[$day][$kind],'READBACK_DIGEST');
    }
    reportPrice('VERIFIED',$stats);
}catch(Throwable $e){
    if(isset($db) && $db->inTransaction())$db->rollBack();
    reportPrice('STOP',['phase'=>$phase,'reason'=>$e instanceof PDOException?'DATABASE_'.(int)($e->errorInfo[1]??0):(preg_match('/^[A-Z_]+$/D',$e->getMessage())?$e->getMessage():get_class($e))]);
    exit(1);
}
