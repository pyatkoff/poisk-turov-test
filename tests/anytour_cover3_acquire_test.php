<?php
/** Disposable native MySQL. Do not execute a network client in this process. */
declare(strict_types=1);
require __DIR__.'/../scripts/catalog/anytour_cover3_acquire.php';
function cover3Assert(bool $ok): void
{
    if (!$ok) throw new RuntimeException('Acquisition boundary failed');
}

$server=(string)getenv('LOCAL_TV_SCHEMA_TEST_DSN');
cover3Assert(PHP_SAPI==='cli' && (bool)preg_match('/^mysql:host=127\.0\.0\.1;port=[0-9]+;charset=utf8mb4$/D',$server));
$password=(string)getenv('LOCAL_TV_SCHEMA_TEST_PASSWORD');
$options=[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false];
$base=realpath(sys_get_temp_dir()).'/local-native-'.bin2hex(random_bytes(10));
cover3Assert(mkdir($base.'/data',0700,true));
$files=['price-observer-v1.php','local-tv-catalog-v1.php','migrate-hotel-media-v1.php'];
try {
    foreach ($files as $file) file_put_contents($base.'/data/'.$file,'test');
    cover3Assert(AnyTourCover3Acquire::runtime($base)===array_fill_keys($files,hash('sha256','test')));
    unlink($base.'/data/'.$files[2]);
    symlink($base.'/data/'.$files[1],$base.'/data/'.$files[2]);
    try { AnyTourCover3Acquire::runtime($base); throw new LogicException('link'); }
    catch (RuntimeException $e) { cover3Assert($e->getMessage()==='COVER3_STOP'); }
} finally {
    foreach ($files as $file) unlink($base.'/data/'.$file);
    rmdir($base.'/data');
    rmdir($base);
}
$root=new PDO($server,'root',$password,$options);
$name='anytour_cover3_native_fixture';
$root->exec("CREATE DATABASE $name CHARACTER SET utf8mb4");
try {
    $db=new PDO(str_replace(';charset=',";dbname=$name;charset=",$server),'root',$password,$options);
    cover3Assert($db->query('SELECT DATABASE()')->fetchColumn()===$name);
    $db->exec('CREATE TABLE local_tv_hotels(id BIGINT PRIMARY KEY,next_attempt_at DATETIME,manual_json TEXT NOT NULL) ENGINE=InnoDB');
    $db->exec("INSERT INTO local_tv_hotels VALUES(151784,NULL,'[]'),(162300,NULL,'{}'),(151010,NULL,'{}')");
    $pins=(new ReflectionClass(AnyTourCover3Acquire::class))->getConstant('BASELINE');
    cover3Assert(array_keys($pins)===[151784,162300,151010]);
    cover3Assert(AnyTourCover3Acquire::plan($db,$pins)===array_fill_keys(array_keys($pins),'eligible'));
    $edit=$db->prepare('UPDATE local_tv_hotels SET manual_json=? WHERE id=151784');
    foreach (['{"images":[]}','{"primaryImage":null}','{"images.0":null}','{"photoDetails":[]}', 'null', 'broken'] as $value) {
        $edit->execute([$value]);
        cover3Assert(AnyTourCover3Acquire::plan($db,$pins)===
            [151784=>'manual_hold',162300=>'eligible',151010=>'eligible']);
    }
    $edit->execute(['{"description":"fixture"}']);
    cover3Assert(AnyTourCover3Acquire::plan($db,$pins)[151784]==='eligible');
    $db->exec("UPDATE local_tv_hotels SET next_attempt_at='2099-12-30 12:00:00' WHERE id=151010");
    $pins[162300]=str_repeat('f',64);
    cover3Assert(AnyTourCover3Acquire::plan($db,$pins)===[151784=>'eligible',162300=>'changed_hold',151010=>'cooldown']);
    $db->exec('DELETE FROM local_tv_hotels WHERE id=151784');
    cover3Assert(AnyTourCover3Acquire::plan($db,$pins)[151784]==='changed_hold');
    $rows=[['tvId'=>151784,'b'=>1,'a'=>true],['tvId'=>162300],['tvId'=>151010]];
    $first=AnyTourCover3Acquire::digests($rows);
    $rows[0]=['a'=>true,'b'=>1,'tvId'=>151784];
    cover3Assert(AnyTourCover3Acquire::digests($rows)===$first);
    foreach ([[],[$rows[0],$rows[1],$rows[0]],[['tvId'=>'151784'],$rows[1],$rows[2]]] as $invalid) {
        try { AnyTourCover3Acquire::digests($invalid); throw new LogicException('invalid roster'); }
        catch (RuntimeException $e) { cover3Assert($e->getMessage()==='COVER3_STOP'); }
    }
    $calls=0;
    $deny=static function()use(&$calls):array{ ++$calls; return []; };
    cover3Assert((int)$root->query("SELECT GET_LOCK('anytour-local-tv-daily',0)")->fetchColumn()===1);
    try { AnyTourCover3Acquire::run($db,$deny); throw new LogicException('lock'); }
    catch (RuntimeException $e) { cover3Assert(AnyTourCover3Acquire::phase()==='lock'); }
    $root->query("SELECT RELEASE_LOCK('anytour-local-tv-daily')")->fetchColumn();
    try { AnyTourCover3Acquire::run($db,$deny); throw new LogicException('partial schema'); }
    catch (RuntimeException $e) { cover3Assert(AnyTourCover3Acquire::phase()==='snapshot'); }
    cover3Assert(!$calls && !$db->inTransaction()
        && (int)$root->query("SELECT IS_FREE_LOCK('anytour-local-tv-daily')")->fetchColumn()===1);
    echo "COVER3_ACQUIRE_OK\n";
} finally {
    $db=null;
    $root->exec("DROP DATABASE $name");
}
