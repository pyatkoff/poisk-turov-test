<?php
/** Disposable CI MySQL database only. Refuse non-loopback, non-test schema. */
declare(strict_types=1);
require __DIR__.'/../v2/data/hotel-price-minima-store-v2.php';
require __DIR__.'/../v2/data/hotel-price-minima-query-v2.php';
require __DIR__.'/../v2/data/hotel-price-minima-reader-v2.php';
function yes(bool $ok,string $why):void{if(!$ok)throw new RuntimeException($why);}
function bad(callable $fn):void{try{$fn();}catch(RuntimeException $e){return;}throw new RuntimeException('expected rejection');}
$dsn='mysql:host=127.0.0.1;port=3306;dbname=price_test;charset=utf8mb4';
hpm2_need(getenv('PRICE_MINIMA_DISPOSABLE_CI')==='1','not disposable CI');
$db=new PDO($dsn,'root','price-ci-only',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$db->exec("SET time_zone='+00:00'");
foreach(explode(";\n",file_get_contents(__DIR__.'/../v2/data/hotel-price-minima-schema-v2.sql')) as $stmt)
    if(trim($stmt)!=='')$db->exec($stmt);
$mark=static function(int $id,int $obs,int $price):array{
    $record=hash('sha256',(string)$obs);
    $offer=['tourvisorHotelId'=>$id,'recordId'=>$record,'price'=>$price,'observationId'=>(string)$obs];
    return ['snapshot'=>['item'=>['tourvisorHotelId'=>$id,'offers'=>[$offer]]],
        'minimum'=>['tourvisor_hotel_id'=>$id,'record_id'=>$record,'price'=>$price]];
};
$a=str_repeat('a',64);$b=str_repeat('b',64);$c=str_repeat('c',64);
$ids=[106,109,114];$epoch=time()-3;
$one=[106=>$mark(106,90,117000),109=>['state'=>'no_fresh_observation'],114=>['state'=>'unread']];
$two=[106=>$mark(106,101,110000),109=>$mark(109,102,90000),114=>['state'=>'unread']];
yes(hpm2_commit($db,$a,$epoch,100,$ids,$one)['state']==='ready','first ready');
$reader=new PDO($dsn,'root','price-ci-only',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$reader->beginTransaction();
yes(hpm2_read_ready($reader,$a,$ids)[106][3]==='117000.00','old pinned read');
yes(hpm2_reader_read_ready($reader,$a,$ids)===hpm2_read_ready($reader,$a,$ids),'stable reader matches old sealed version before promotion');
yes(hpm2_commit($db,$b,$epoch+1,110,$ids,$two)['state']==='ready','new ready');
yes(hpm2_read_ready($reader,$a,$ids)[106][3]==='117000.00','old publisher unaffected');
yes(hpm2_reader_read_ready($reader,$a,$ids)===hpm2_read_ready($reader,$a,$ids),'stable reader pinned during head promotion');
$reader->commit();
yes(hpm2_read_ready($db,$b,$ids)[106][3]==='110000.00','new pinned read');
yes((int)$db->query('SELECT COUNT(*) FROM hotel_price_minima_current_v2')->fetchColumn()===3,'one row each');
yes(hpm2_commit($db,$b,$epoch+1,110,$ids,$two)['state']==='already_ready','idempotent');
bad(fn()=>hpm2_commit($db,$b,$epoch+1,110,$ids,[106=>$mark(106,101,1),109=>$mark(109,102,90000),114=>['state'=>'unread']]));
bad(fn()=>hpm2_commit($db,$c,$epoch+2,110,$ids,[106=>$mark(106,101,1)]));
yes(hpm2_commit($db,$a,$epoch,100,$ids,$one)['state']==='superseded','old cannot replace');
yes($db->query('SELECT generation_sha256 FROM hotel_price_minima_head_v2')->fetchColumn()===$b,'failed version left head intact');
$db->exec("CREATE TABLE tour_price_observations (
id BIGINT PRIMARY KEY, hotel_id BIGINT,departure_id INT, departure_date DATE,nights INT,adults INT,children_count INT,child_ages_signature VARCHAR(32),meal_id INT,room_id INT,room_type VARCHAR(32),operator_id INT,currency CHAR(3),tour_id VARCHAR(32),source VARCHAR(32),price DECIMAL(14,2),observed_at DATETIME,search_id VARCHAR(32) DEFAULT 's',country_id INT DEFAULT 1,fuel_charge DECIMAL(14,2) DEFAULT NULL, KEY idx_price_segment(departure_id,hotel_id,nights,adults,children_count,meal_id,observed_at))");
$cut=time()-10;$high=100;$departure=gmdate('Y-m-d',time()+8*86400);$from=gmdate('Y-m-d',time()+86400);$to=gmdate('Y-m-d',time()+20*86400);$stmt=$db->prepare("INSERT INTO tour_price_observations (id,hotel_id,departure_id,departure_date,nights,adults,children_count,child_ages_signature,meal_id,room_id,room_type,operator_id,currency,tour_id,source,price,observed_at) VALUES(?,106,1,?,7,2,0,'',2,?,'standard',1,'RUB',?,'scheduled_monitor',?,FROM_UNIXTIME(?))");
foreach([[1,1,'t',100000,$cut-100],[2,1,'t',120000,$cut-30],[3,2,'r2',110000,$cut-50],[5,3,'future',1,$cut+1],[101,4,'late_commit',2,$cut-1]] as $r)$stmt->execute([$r[0],$departure,...array_slice($r,1)]);
$q=$db->prepare(hpm2_receipt_offer_sql(1));$q->execute([106,1,$from,$to,$cut,$cut,$high]);
yes(array_map('intval',array_column($q->fetchAll(PDO::FETCH_ASSOC),'id'))===[3,2],'actual MySQL rank and cutoff');
// Fail one hotel inside the production ranking query. Other reads use MySQL.
class MinimaFaultStatement extends PDOStatement {
    protected function __construct(){}
    public static int $reject=109;
    public static int $error=3024;
    public function execute(?array $params=null):bool {
        if($params && str_contains($this->queryString,'FROM tour_price_observations o FORCE INDEX')
            && in_array(self::$reject,array_slice($params,0,-6),true)){
            $error=new PDOException('fixture');
            $error->errorInfo=['HY000',self::$error,'fixture'];
            throw $error;
        }
        return parent::execute($params);
    }
}
$fault=new PDO($dsn,'root','price-ci-only',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_STATEMENT_CLASS=>[MinimaFaultStatement::class,[]]]);
$fault->exec("SET time_zone='+00:00'");
$fault->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
$metrics=[];$isolated=hpm2_build_entries($fault,range(106,205),$cut,$high,$metrics);
yes(count($isolated)===100 && $isolated[109]===['state'=>'unread'],'only failing ID stays unread');
yes($isolated[106]['snapshot']['item']['offers'][0]['observationId']==='3','same bounds after split');
yes(count(array_filter($isolated,fn($e)=>($e['state']??null)==='no_fresh_observation'))===98,'healthy neighbours preserved');
yes($metrics['retry_reads']===10 && $metrics['retry_recovered']===24,'bounded retry accounting');
yes($fault->inTransaction(),'single snapshot preserved');
MinimaFaultStatement::$reject=0;
$all=json_decode(file_get_contents(__DIR__.'/../v2/data/hotel-price-minima-roster-v2.json'),true)['all'];
$complete=hpm2_build_entries($fault,$all,$cut,$high,$metrics);
yes(count($complete)===1589 && $metrics['groups']===64 && !$metrics['retry_reads'],'healthy full roster');
yes($complete[106]['snapshot']['item']['offers'][0]['observationId']==='3','same winner with narrow groups');
MinimaFaultStatement::$reject=109;
MinimaFaultStatement::$error=1114;
bad(fn()=>hpm2_build_entries($fault,range(106,205),$cut,$high));
$fault->rollBack();
MinimaFaultStatement::$error=3024;
bad(fn()=>hpm2_build_entries($fault,range(106,205),$cut,$high));

// Boundary query keeps the original highwater/upper time and excludes the
// expired exact observation AFTER exact-product dedupe. An older version of
// the same tour (id1) cannot reappear when the latest id2 is excluded.
require_once __DIR__.'/../v2/data/hotel-price-expiry-builder.php';
$boundaryScope=v2_hmp_request(['tourvisorHotelIds'=>[106],'departureId'=>1,'dateFrom'=>$from,'dateTo'=>$to],gmdate('Y-m-d'));
yes(hpf_boundary_args($boundaryScope,$cut,$high,$cut+1,['2'])===[106,1,$from,$to,$cut+1,$cut,$high,'2'],'exact fixed boundary cutoff and seen id');
$q=$db->prepare(hpf_boundary_sql(1));$q->execute(hpf_boundary_args($boundaryScope,$cut,$high,$cut+1,['2']));
yes(array_map('intval',array_column($q->fetchAll(PDO::FETCH_ASSOC),'id'))===[3],'expired latest record exclusion cannot resurrect older same tour or admit late data');
$q=$db->prepare(hpf_boundary_sql(2));$q->execute(hpf_boundary_args($boundaryScope,$cut,$high,$cut+1,['2','3']));
yes($q->fetchAll(PDO::FETCH_ASSOC)===[],'all exact identities excluded means no candidate');
$priorTimeout=$db->query('SELECT @@SESSION.max_execution_time')->fetchColumn();
$br=hpf_boundary_read($db,$boundaryScope,$cut,$high,$cut+1,['2'],hrtime(true)+6000000000);
yes(array_map('intval',array_column($br,'id'))===[3]&&$db->query('SELECT @@SESSION.max_execution_time')->fetchColumn()===$priorTimeout,'boundary actual SQL and session timeout restored');
bad(fn()=>hpf_boundary_args($boundaryScope,$cut,$high,$cut+900,['2']));
bad(fn()=>hpf_boundary_args($boundaryScope,$cut,$high,$cut+1,['101']));
bad(fn()=>hpf_boundary_args($boundaryScope,$cut,$high,$cut+1,['2','2']));

$stmt->execute([201,$departure,5,'higher_id',3,$cut+4]);
$current=hpm2_materialize_current($db,$db,$ids);
yes(($current['state']??null)==='ready'&&$current['offered']===1,'actual independent materialization');
$chosen=hpm2_read_ready($db,$current['generation'],$ids);
yes($chosen[106][3]==='1.00'&&$chosen[109][0]==='no_fresh_observation','actual table cheapest row and absence');
yes(hpm2_read_ready($reader,$b,$ids)[106][3]==='110000.00','old pinned version survives independent query');
// A direct SQL read may exceed the old 12-second child transport. Explicit
// DB statement metadata preserves the original expiry without dropping a group.
$q=$db->prepare(hpm2_receipt_offer_sql(1));$q->execute([106,1,$from,$to,time(),time(),201]);
$slow=$q->fetchAll(PDO::FETCH_ASSOC);$statement=time()-20;
foreach($slow as &$row)$row['price_statement_epoch']=$statement;
unset($row);
$scope=v2_hmp_request(['tourvisorHotelIds'=>[106],'departureId'=>1,'dateFrom'=>$from,'dateTo'=>$to],gmdate('Y-m-d'));
bad(fn()=>v2_hmp_payload($scope,$slow,[],gmdate('Y-m-d H:i:s'),gmdate('Y-m-d\TH:i:s\Z'),true));
$slowPayload=hpm2_statement_payload($scope,$slow,gmdate('Y-m-d H:i:s'),$statement-1,time());
yes(count($slowPayload['items'][0]['offers'])===3,'slow direct source is still readable');
yes(strtotime($slowPayload['items'][0]['offers'][0]['expiresAt'])<=$statement-1+900,'original expiry not renewed');
// The exact query partitions by hotel, so 100-ID groups must return the
// same records/prices as the old four 25-ID groups at an equal source cutoff.
$db->exec("INSERT INTO tour_price_observations SELECT 301,180,departure_id,departure_date,nights,adults,children_count,child_ages_signature,meal_id,room_id,room_type,operator_id,currency,tour_id,source,price,observed_at,search_id,country_id,fuel_charge FROM tour_price_observations WHERE id=2");
$scopeIds=range(106,205);$asOf=time();$bound=301;
$readGroup=static function(array $group)use($db,$from,$to,$asOf,$bound):array{
    $q=$db->prepare(hpm2_receipt_offer_sql(count($group)));$q->execute([...$group,1,$from,$to,$asOf,$asOf,$bound]);
    return array_map(static fn($r)=>[(int)$r['hotel_id'],(int)$r['id'],(string)$r['price']],$q->fetchAll(PDO::FETCH_ASSOC));
};
$wide=$readGroup($scopeIds);$narrow=[];foreach(array_chunk($scopeIds,25) as $group)array_push($narrow,...$readGroup($group));
yes($wide===$narrow&&count($wide)===4,'100 versus 25 group exact row parity');

// Compare complete raw rank rows against the old plan on exactly the same
// cutoff/high-water. Only per-statement clock/age fields can vary.
$rawRank=static function(array $group,int $cutoff,int $high,bool $indexed)use($db,$from,$to):array{
    $sql=$indexed?hpm2_receipt_offer_sql(count($group)):hpm2_receipt_offer_sql_unhinted(count($group));
    $q=$db->prepare($sql);$q->execute([...$group,1,$from,$to,$cutoff,$cutoff,$high]);
    $rows=$q->fetchAll(PDO::FETCH_ASSOC);
    foreach($rows as &$row)unset($row['observation_age_seconds'],$row['price_statement_epoch']);
    unset($row);return $rows;
};
yes($rawRank($scopeIds,$asOf,$bound,true)===$rawRank($scopeIds,$asOf,$bound,false),'indexed 100-ID query exact full row parity');
// Prove inclusive integer nights 5 and 14; 4 and 15 are still refused.
$night=$db->prepare("INSERT INTO tour_price_observations SELECT ?,220,departure_id,departure_date,?,adults,children_count,child_ages_signature,meal_id,room_id,room_type,operator_id,currency,?,source,price,observed_at,search_id,country_id,fuel_charge FROM tour_price_observations WHERE id=2");
foreach([[302,4,'night4'],[303,5,'night5'],[304,14,'night14'],[305,15,'night15']] as $v)$night->execute($v);
$indexed=$rawRank([220],time(),305,true);$reference=$rawRank([220],time(),305,false);
yes($indexed===$reference&&array_map('intval',array_column($indexed,'nights'))===[14,5],'night bounds and all raw fields are identical');


 // Exact source-snapshot regression: oldest cheapest saved row expires between
 // the snapshot cutoff and the common decision clock. Lower-priority fresh row
 // must win without changing record identity or extending its original expiry.
$takeAt=time();$oldCut=$takeAt-120;
$near=$db->prepare("INSERT INTO tour_price_observations SELECT ?,107,departure_id,departure_date,nights,adults,children_count,child_ages_signature,meal_id,?,room_type,operator_id,currency,?,source,?,FROM_UNIXTIME(?),search_id,country_id,fuel_charge FROM tour_price_observations WHERE id=2");
$near->execute([401,10,'expired',195788,$takeAt-129603]);
$near->execute([402,11,'expired2',197453,$takeAt-129603]);
$near->execute([403,12,'fresh',200258,$takeAt-115200]);
$q=$db->prepare(hpm2_receipt_offer_sql(1));$q->execute([107,1,$from,$to,$oldCut,$oldCut,403]);$rr=$q->fetchAll(PDO::FETCH_ASSOC);
yes(array_map('intval',array_column($rr,'id'))===[401,402,403],'historical cheapest prefix includes expires during snapshot');
$window=v2_hmp_request(['tourvisorHotelIds'=>[107],'departureId'=>1,'dateFrom'=>$from,'dateTo'=>$to],gmdate('Y-m-d'));
$rankedPayload=hpm2_statement_payload($window,$rr,gmdate('Y-m-d H:i:s'),$takeAt,time());
$entriesAtDecision=$rankedPayload['items'][0]['offers'];
yes(strtotime($entriesAtDecision[0]['expiresAt'])<=time()&&strtotime($entriesAtDecision[1]['expiresAt'])<=time(),'two old winners actually expired');
yes(hpm2_select_unexpired_minimum($entriesAtDecision,107,time())===$entriesAtDecision[2]&&$entriesAtDecision[2]['observationId']==='403','fresh lowest saved winner identity and original expiry preserved');
$expiryMetrics=[];$finalEntries=hpm2_build_entries($db,[107],$oldCut,403,$expiryMetrics);
$finalRows=hpm2_rows([107],$finalEntries,403);
yes($finalRows[107][0]==='offer'&&$finalRows[107][1]==='403'&&$finalRows[107][3]==='200258.00'&&$expiryMetrics['expired_rank1_recovered']===1,'materializer retains one valid minimum at final clock');
// Consumer ABI is independent of the builder: same sealed bytes, no writes.
$readonly=new PDO($dsn,'root','price-ci-only',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$readonly->exec('START TRANSACTION READ ONLY');
foreach([$a,$b,$current['generation']] as $generation){
    yes(hpm2_reader_read_ready($readonly,$generation,$ids)===hpm2_read_ready($db,$generation,$ids),'stable reader exact sealed generation parity');
}
bad(fn()=>hpm2_reader_read_ready($readonly,$b,[106,109]));
bad(fn()=>hpm2_reader_read_ready($readonly,str_repeat('0',64),$ids));
$readonly->exec('ROLLBACK');
// Real incident 27 Dec: three cheapest saved rows expired during calculation;
// rank 4 remains fresh. A later source row and a higher ID must never enter
// the original snapshot even though their prices are lower.
$prefixAt=time();$prefixCut=$prefixAt-300;
$near->execute([501,20,'prefix1',243804,$prefixAt-129805]);
$near->execute([502,21,'prefix2',243804,$prefixAt-129805]);
$near->execute([503,22,'prefix3',243804,$prefixAt-129805]);
$near->execute([504,23,'prefix4',253808,$prefixAt-110000]);
$near->execute([505,24,'late_by_id',1,$prefixCut-1]);
$near->execute([506,25,'late_by_time',2,$prefixCut+1]);
// isolate fixture to one hotel, with no older fresh rows.
$db->exec("UPDATE tour_price_observations SET hotel_id=108 WHERE id BETWEEN 501 AND 506");
$db->exec("UPDATE tour_price_observations SET id=500 WHERE id=506");
$prefixScope=v2_hmp_request(['tourvisorHotelIds'=>[108],'departureId'=>1,'dateFrom'=>$from,'dateTo'=>$to],gmdate('Y-m-d'));
$recoveryArgs=hpm2_recovery_args($prefixScope,$prefixCut,504,$prefixAt);
yes($recoveryArgs===[108,1,$from,$to,$prefixAt,$prefixCut,504],'exact lower cutoff only');
$prefixMetrics=[];$prefixEntries=hpm2_build_entries($db,[108],$prefixCut,504,$prefixMetrics);
$prefixRows=hpm2_rows([108],$prefixEntries,504);
yes($prefixRows[108][0]==='offer'&&$prefixRows[108][1]==='504'&&$prefixRows[108][3]==='253808.00','fully expired prefix recovered exact rank4');
yes($prefixMetrics['expired_prefix_attempted']===1&&$prefixMetrics['expired_prefix_recovered']===1&&$prefixMetrics['expired_prefix_remaining']===0,'recovery telemetry');
// When there truly is no still-fresh observation inside the snapshot, no-fresh
// is an exact read result, never fabricated from a partial response.
$prefixMetrics=[];$none=hpm2_build_entries($db,[108],$prefixCut,503,$prefixMetrics);
yes(hpm2_rows([108],$none,503)[108][0]==='no_fresh_observation'&&$prefixMetrics['expired_prefix_no_fresh']===1,'all expired genuinely no fresh');
require __DIR__.'/../scripts/deploy/install_price_minima_vitrine.php';
$priorCron="*/15 * * * * collect\n2,17,32,47 * * * * warm\n";
$cronEntry="*/5 * * * * /usr/bin/flock -n /tmp/hotel-price-minima-v2/refresh.lock php shadow";
yes(hpmSchedulePlan($priorCron,$cronEntry)===$priorCron.$cronEntry."\n",'existing cron unmodified');
yes(hpmSchedulePlan($priorCron.$cronEntry."\n",$cronEntry)===$priorCron.$cronEntry."\n",'idempotent cron schedule');
bad(fn()=>hpmSchedulePlan($priorCron."*/1 * * * * hotel-price-minima-v2 invalid\n",$cronEntry));
bad(fn()=>hpmSchedulePlan($priorCron.$cronEntry."\n".$cronEntry."\n",$cronEntry));
echo "PRICE_MINIMA_MYSQL_SHADOW_OK 45 checks, independent consumer ABI and snapshot, ready head, actual cutoff and frontier SQL\n";

