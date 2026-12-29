<?php
/** Disposable native MySQL only. No supplier, remote service, or credential dependencies. */
declare(strict_types=1);
function check(bool $b,string $label):void{if(!$b)throw new RuntimeException($label);}
check(getenv('PRICE_PERSISTENCE_DISPOSABLE_CI')==='1','fixture_only');
function connect():PDO{
    return new PDO('mysql:host=127.0.0.1;port=3306;dbname=price_persist_fixture;charset=utf8mb4','root','price-persist-ci-only',[
        PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
}
function marker(string $path,int $seconds=8):void{
    $until=microtime(true)+$seconds;
    while(!is_file($path)&&microtime(true)<$until)usleep(20000);
    check(is_file($path),'child_marker_timeout');
}
if(($argv[1]??null)==='locker'){
    $dir=$argv[2]??'';check(is_dir($dir)&&realpath($dir)===$dir,'child_dir');
    $p=connect();$p->exec('SET SESSION innodb_lock_wait_timeout=8');$p->beginTransaction();
    try{
        $p->exec('UPDATE lock_fixture SET n=n+1 WHERE id BETWEEN 2 AND 80');
        file_put_contents($dir.'/child-locked','1',LOCK_EX);
        marker($dir.'/parent-lock');
        // Wait just long enough for parent to begin waiting on row 2.
        usleep(300000);
        $p->exec('UPDATE lock_fixture SET n=n+1 WHERE id=1');
        $p->rollBack();file_put_contents($dir.'/child-result','no_deadlock');
    }catch(PDOException $e){
        if($p->inTransaction())$p->rollBack();
        file_put_contents($dir.'/child-result',(string)($e->errorInfo[1]??0),LOCK_EX);
    }
    exit(0);
}
$file=$argv[1]??dirname(__DIR__).'/v2/data/top500-daily-collector-v1.php';
$source=file_get_contents($file);check(is_string($source),'source');
$a=strpos($source,'function top500_daily_persist(');
$b=strpos($source,"\n\n/** A collector copied",$a===false?0:$a);
check($a!==false&&$b!==false&&$b>$a,'source_scope');
eval(substr($source,$a,$b-$a));
$p=connect();$locker=connect();
check($p->query('SELECT DATABASE()')->fetchColumn()==='price_persist_fixture','fixture_database');
$p->exec('CREATE TABLE lock_fixture(id INT NOT NULL PRIMARY KEY,n INT NOT NULL) ENGINE=InnoDB');
$p->exec('CREATE TABLE persist_fixture(id INT NOT NULL PRIMARY KEY,n INT NOT NULL) ENGINE=InnoDB');
$q=$p->prepare('INSERT INTO lock_fixture VALUES(?,0)');for($i=1;$i<=80;$i++)$q->execute([$i]);
$p->exec('SET SESSION innodb_lock_wait_timeout=7');
$hotels=[['tours'=>[1,2]]];
$locker->beginTransaction();$locker->exec('UPDATE lock_fixture SET n=n+1 WHERE id=1');
$calls=0;$codes=[];
$result=top500_daily_persist($p,$hotels,function()use($p,$locker,&$calls,&$codes){
    $calls++;
    check($p->inTransaction(),'small_owned_transaction');
    check((int)$p->query('SELECT @@SESSION.innodb_lock_wait_timeout')->fetchColumn()===3,'bounded_wait');
    $p->exec('INSERT INTO persist_fixture VALUES(1,1)');
    try{$p->exec('UPDATE lock_fixture SET n=n+1 WHERE id=1');}
    catch(PDOException $e){$codes[]=(int)($e->errorInfo[1]??0);if($locker->inTransaction())$locker->rollBack();throw $e;}
    return ['written'=>1];
},microtime(true)+30);
check($codes===[1205]&&$calls===2&&$result===['written'=>1],'native_1205_retry');
check((int)$p->query('SELECT COUNT(*) FROM persist_fixture')->fetchColumn()===1,'native_1205_rollback');
check((int)$p->query('SELECT n FROM lock_fixture WHERE id=1')->fetchColumn()===1,'native_1205_once');
check((int)$p->query('SELECT @@SESSION.innodb_lock_wait_timeout')->fetchColumn()===7&&!$p->inTransaction(),'native_1205_restore');
echo "native 1205: rollback then one exact-payload retry; rows committed once\n";
$p->exec('UPDATE lock_fixture SET n=0');
$dir=sys_get_temp_dir().'/price-persist-'.bin2hex(random_bytes(6));check(mkdir($dir,0700),'child_dir');
$child=proc_open([PHP_BINARY,__FILE__,'locker',$dir],[0=>['file','/dev/null','r'],1=>['pipe','w'],2=>['pipe','w']],$pipes);
check(is_resource($child),'child_start');$calls=0;$codes=[];$error=null;
try{
 marker($dir.'/child-locked');
 try{top500_daily_persist($p,$hotels,function()use($p,$dir,&$calls,&$codes){
   $calls++;$p->exec('INSERT INTO persist_fixture VALUES(2,2)');
   $p->exec('UPDATE lock_fixture SET n=n+1 WHERE id=1');
   file_put_contents($dir.'/parent-lock','1',LOCK_EX);
   try{$p->exec('UPDATE lock_fixture SET n=n+1 WHERE id=2');}
   catch(PDOException $e){$codes[]=(int)($e->errorInfo[1]??0);throw $e;}
   return ['written'=>1];
 },microtime(true)+25);}
 catch(Throwable $e){$error=$e;}
 marker($dir.'/child-result');
 $childResult=trim(file_get_contents($dir.'/child-result'));
 check($codes===[1213]&&$childResult==='no_deadlock','native_deadlock_victim_not_worker');
 echo 'native 1213 diagnostic calls='.$calls.' error='.(is_object($error)?get_class($error).':'.$error->getMessage():'none').' timeout='.$p->query('SELECT @@SESSION.innodb_lock_wait_timeout')->fetchColumn().' active='.($p->inTransaction()?1:0)."\n";
 check($calls===1&&$error instanceof PDOException,'native_1213_no_uncertain_replay');
 check((int)$p->query('SELECT COUNT(*) FROM persist_fixture WHERE id=2')->fetchColumn()===0,'native_1213_no_partial_commit');
 check((int)$p->query('SELECT @@SESSION.innodb_lock_wait_timeout')->fetchColumn()===7&&!$p->inTransaction(),'native_1213_restore');
 echo "native 1213: automatic transaction loss is not replayed; session restored\n";
}finally{
 if($p->inTransaction())$p->rollBack();
 foreach($pipes as $pipe)fclose($pipe);
 $status=proc_get_status($child);if($status['running'])proc_terminate($child);
 proc_close($child);
 foreach(glob($dir.'/*')?:[] as $path)unlink($path);
 rmdir($dir);
}
echo "PRICE_PERSISTENCE_NATIVE_OK 2 cases; supplier_requests=0\n";
