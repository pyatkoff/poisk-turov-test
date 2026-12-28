<?php
/** Disposable native MySQL only. No provider, deployed files, or site configuration. */
declare(strict_types=1);
require __DIR__.'/../scripts/catalog/anytour_tv11_native_read.php';

$dsn = (string)getenv('LOCAL_TV_SCHEMA_TEST_DSN');
$source = $argv[1] ?? '';
if (PHP_SAPI !== 'cli' || !preg_match('/^mysql:host=127\.0\.0\.1;port=[0-9]+;charset=utf8mb4$/D',$dsn)
    || !$source || $source !== realpath($source)) throw new RuntimeException('Dedicated fixture required');
$password = (string)getenv('LOCAL_TV_SCHEMA_TEST_PASSWORD');
$options = [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false];

final class Tv11NativeProbe extends PDO
{
    public int $denied = 0;
    public bool $probe = false;
    public function exec(string $statement): int|false
    {
        $n = parent::exec($statement);
        if ($this->probe && str_starts_with($statement,'START TRANSACTION')) {
            try { parent::exec('UPDATE tour_operator_identity_observations SET operator_id=operator_id WHERE hotel_id=167580'); }
            catch (PDOException $e) {
                if ((int)($e->errorInfo[1] ?? 0) !== 1792) throw $e;
                ++$this->denied;
                return $n;
            }
            throw new RuntimeException('Native reader allowed mutation');
        }
        return $n;
    }
}

$checks = 0;
function native11_check(bool $ok): void
{
    global $checks;
    if (!$ok) throw new RuntimeException('Native fixture failed on check '.($checks+1));
    ++$checks;
}

$server = new PDO($dsn,'root',$password,$options);
$name = 'anytour_tv20_native_fixture';
$server->exec("CREATE DATABASE $name CHARACTER SET utf8mb4");
try {
    $db = new Tv11NativeProbe(str_replace(';charset=',";dbname=$name;charset=",$dsn),'root',$password,$options);
    native11_check($db->query('SELECT DATABASE()')->fetchColumn() === $name);
    $read = static fn()=>array_column(AnyTourTv11NativeRead::read($db),null,'id');
    $empty = $read();
    native11_check(count($empty) === 25 && !array_filter(array_column($empty,'available')));
    foreach (['20260913-tour-operator-identity','20260917-tour-operator-identity-v2'] as $migration) {
        $sql = file_get_contents($source.'/v2/data/migrations/'.$migration.'.sql');
        if (!$sql) throw new RuntimeException('Migration missing');
        $db->exec($sql);
        if (str_ends_with($migration,'identity')) native11_check($read() === $empty);
    }
    $db->probe = true;
    $q = $db->prepare('INSERT INTO tour_operator_identity_observations
        (hotel_id,operator_id,fingerprint,country_id,source,search_id,native_id_type,native_id_value,
         native_id_conflict,first_seen_at,last_seen_at) VALUES (?,?,?,?,?,?,?,?,?,NOW(),NOW())');
    $add = static function(int $tv, int $op, array $patch=[]) use ($q): void {
        $q->execute(array_replace([$tv,$op,hash('sha256',"tourvisor|$tv|$op"),1,'user_search',
            100,'hotelCode','9876543210',0],$patch));
    };
    $add(167580,18);
    $add(78106,18,[4=>'scheduled_monitor']);
    $add(88110,18,[4=>'hot_tours']);
    $add(167580,25);
    $add(78106,25);
    $add(167580,43,[8=>1]);
    $add(167580,44,[2=>str_repeat('a',64)]);
    $add(167580,45,[6=>null,7=>null]);
    $add(167580,46,[4=>'demo']);
    $add(167580,47,[5=>0]);
    $add(167580,48,[6=>'unsupported']);
    foreach ([[5=>null],[4=>'demo'],[4=>'USER_SEARCH'],[8=>1],[6=>'HOTELCODE'],[6=>'f4'],
              [2=>str_repeat('0',64)],[3=>2],[7=>'9876543210 '],[7=>'9876543211']] as $i=>$patch) {
        $add(91000+$i,18,$patch);
    }
    $add(99000,19);
    $add(4307,18,[3=>2,6=>'HOTELLIST']);
    $add(98000,18,[3=>2,6=>'HOTELLIST']);
    $a = $read();
    native11_check($db->denied === 1 && !$db->inTransaction());
    native11_check($a[167580] === ['id'=>167580,'rows'=>6,'keys'=>2,'conflicts'=>3,
        'otherTvIds'=>[78106,88110],'available'=>true]);
    native11_check($a[78106]['otherTvIds'] === [88110,167580] && $a[4307]['otherTvIds'] === [98000]);
    native11_check($a[4235327]['available'] && $a[4235327]['rows'] === 0);
    native11_check(!str_contains(json_encode($a,JSON_THROW_ON_ERROR),'9876543210') && $a === $read());
    for ($i=0;$i<65;++$i) $add(71045,300+$i,[3=>2]);
    for ($i=0;$i<34;++$i) $add(50000+$i,25);
    $overflow = $read();
    native11_check(!$overflow[71045]['available'] && $overflow[167580] === $empty[167580]
        && $overflow[4307] === $a[4307]);
    $db->beginTransaction();
    try { $read(); throw new LogicException('nested transaction allowed'); }
    catch (RuntimeException $e) { native11_check($db->inTransaction()); }
    $db->rollBack();
    $db->exec('ALTER TABLE tour_operator_identity_observations DROP INDEX idx_operator_identity_native,
        ADD INDEX idx_operator_identity_native (operator_id,native_id_type,native_id_value(20),last_seen_at)');
    native11_check($read() === $empty);
    $db->exec('ALTER TABLE tour_operator_identity_observations DROP INDEX idx_operator_identity_native');
    native11_check($read() === $empty);
    echo "ANYTOUR_TV11_NATIVE_READ_OK checks=$checks\n";
} finally {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    $server->exec("DROP DATABASE $name");
}
