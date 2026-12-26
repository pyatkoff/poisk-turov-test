<?php
/** Disposable CI MySQL database only. Refuse non-loopback, non-test schema. */
declare(strict_types=1);
require __DIR__.'/../v2/data/hotel-price-minima-store-v2.php';
require __DIR__.'/../v2/data/hotel-price-minima-query-v2.php';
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
yes(hpm2_commit($db,$b,$epoch+1,110,$ids,$two)['state']==='ready','new ready');
yes(hpm2_read_ready($reader,$a,$ids)[106][3]==='117000.00','old publisher unaffected');
$reader->commit();
yes(hpm2_read_ready($db,$b,$ids)[106][3]==='110000.00','new pinned read');
yes((int)$db->query('SELECT COUNT(*) FROM hotel_price_minima_current_v2')->fetchColumn()===3,'one row each');
yes(hpm2_commit($db,$b,$epoch+1,110,$ids,$two)['state']==='already_ready','idempotent');
bad(fn()=>hpm2_commit($db,$b,$epoch+1,110,$ids,[106=>$mark(106,101,1),109=>$mark(109,102,90000),114=>['state'=>'unread']]));
bad(fn()=>hpm2_commit($db,$c,$epoch+2,110,$ids,[106=>$mark(106,101,1)]));
yes(hpm2_commit($db,$a,$epoch,100,$ids,$one)['state']==='superseded','old cannot replace');
yes($db->query('SELECT receipt_sha256 FROM hotel_price_minima_head_v2')->fetchColumn()===$b,'failed version left head intact');
$db->exec("CREATE TEMPORARY TABLE tour_price_observations (
id BIGINT PRIMARY KEY, hotel_id BIGINT,departure_id INT, departure_date DATE,nights INT,adults INT,children_count INT,child_ages_signature VARCHAR(32),meal_id INT,room_id INT,room_type VARCHAR(32),operator_id INT,currency CHAR(3),tour_id VARCHAR(32),source VARCHAR(32),price DECIMAL(14,2),observed_at DATETIME)");
$cut=time()-10;$high=100;$stmt=$db->prepare("INSERT INTO tour_price_observations VALUES(?,106,1,'2027-01-03',7,2,0,'',2,?,'standard',1,'RUB',?,'scheduled_monitor',?,FROM_UNIXTIME(?))");
foreach([[1,1,'t',100000,$cut-100],[2,1,'t',120000,$cut-30],[3,2,'r2',110000,$cut-50],[5,3,'future',1,$cut+1],[101,4,'late_commit',2,$cut-1]] as $r)$stmt->execute($r);
$q=$db->prepare(hpm2_receipt_offer_sql(1));$q->execute([106,1,'2027-01-01','2027-01-31',$cut,$cut,$high]);
yes(array_map('intval',array_column($q->fetchAll(PDO::FETCH_ASSOC),'id'))===[3,2],'actual MySQL rank and cutoff');
echo "PRICE_MINIMA_MYSQL_SHADOW_OK 12 checks, independent ready head and actual cutoff SQL\n";
