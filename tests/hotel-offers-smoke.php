<?php
/** Offline contract. Exercise actual ranking, change tracking and expiry without touching production. */
declare(strict_types=1);
require_once __DIR__.'/../v2/data/hotel-offers-core-v1.php';

function check_offer(bool $ok, string $test): void
{
    if (!$ok) throw new RuntimeException($test);
}

function rejected_offer(callable $fn, string $test): void
{
    try { $fn(); } catch (RuntimeException|InvalidArgumentException $expected) { return; }
    throw new RuntimeException($test);
}

// Translate only the dialect of the DB clock, read-only transaction and index hint.
final class OfferFixture extends PDO
{
    public int $now;
    public int $rankQueries=0;
    public bool $fail=false;

    public function __construct()
    {
        parent::__construct('sqlite::memory:',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
        $this->now=time();
        $this->sqliteCreateFunction('UNIX_TIMESTAMP',fn()=>$this->now,0);
        $this->exec("CREATE TABLE tour_price_observations (
            id INTEGER PRIMARY KEY, hotel_id INTEGER, price NUMERIC, observed_at TEXT, tour_id TEXT,
            room_type TEXT DEFAULT 'Standard', search_id INTEGER DEFAULT 22, departure_id INTEGER DEFAULT 1,
            country_id INTEGER DEFAULT 4, departure_date TEXT, nights INTEGER DEFAULT 7,
            adults INTEGER DEFAULT 2, children_count INTEGER DEFAULT 0, child_ages_signature TEXT DEFAULT '',
            meal_id INTEGER DEFAULT 7,room_id INTEGER DEFAULT 2,operator_id INTEGER DEFAULT 3,
            currency TEXT DEFAULT 'RUB', fuel_charge NUMERIC,source TEXT DEFAULT 'scheduled_monitor')");
    }

    public function exec(string $statement): int|false
    {
        if (str_starts_with($statement,'SET TRANSACTION')) return 0;
        if (str_starts_with($statement,'START TRANSACTION')) $statement='BEGIN';
        return parent::exec($statement);
    }

    public function prepare(string $sql, array $options=[]): PDOStatement|false
    {
        $sql=str_replace([' FORCE INDEX (idx_price_observed_at)','DATE_SUB(FROM_UNIXTIME(?),INTERVAL 36 HOUR)'],
            ['', "datetime(?-129600,'unixepoch')"],$sql);
        if ($this->fail) throw new RuntimeException('fixture_failure');
        if (str_contains($sql,'exact_rank')) $this->rankQueries++;
        $sql=str_replace([' FORCE INDEX (idx_price_segment)','TIMESTAMPDIFF(SECOND,h.observed_at,NOW())',
            'DATE_SUB(NOW(),INTERVAL 36 HOUR)','NOW()'],
            ['', "UNIX_TIMESTAMP()-strftime('%s',h.observed_at)", "datetime(UNIX_TIMESTAMP()-129600,'unixepoch')",
                "datetime(UNIX_TIMESTAMP(),'unixepoch')"],$sql);
        return parent::prepare($sql,$options);
    }

    public function add(int $key,int $hotel,float $amount,int $age,string $tour,string $day): void
    {
        $this->prepare("INSERT INTO tour_price_observations (id,hotel_id,price,observed_at,tour_id,departure_date)
            VALUES (?,?,?,?,?,?)")->execute([$key,$hotel,$amount,gmdate('Y-m-d H:i:s',$this->now-$age),$tour,$day]);
    }
}

umask(0077);
$dir=realpath(sys_get_temp_dir()).'/offers-'.bin2hex(random_bytes(6));
mkdir($dir,0700);
try {
    $db=new OfferFixture();
    $service=new HotelOffersProjection(new HotelOffersSource($db),$dir);
    $ids=hotel_offers_catalogue();
    check_offer(count($ids)===1330 && count(array_unique($ids))===1330,'catalogue');
    foreach (['','ALL','01','0','1589,1589','999999999','1589,','1589&x=3',implode(',',array_slice($ids,0,101))] as $v) {
        rejected_offer(fn()=>$service->get($v),'invalid id');
    }
    rejected_offer(fn()=>$service->get('all'),'cold read');
    $day=gmdate('Y-m-d',$db->now+7*86400);
    $db->add(1,1589,100.51,30,'a',$day);
    $db->add(2,1589,130,50,'b',$day);
    $db->add(3,1589,160,50,'c',$day);
    $db->add(4,1589,180,50,'d',$day);
    $db->add(5,143,15,129599,'old',$day);
    $db->add(6,143,23,2000,'other',$day);
    $db->add(7,228,1,129600,'expired',$day);
    foreach (["source='user_search'","departure_id=2","currency='USD'","adults=1","nights=15",
        "room_type=' '","meal_id=0","tour_id=''","departure_date='2000-01-01'","children_count=1"] as $i=>$sql) {
        $db->add(10+$i,228,1,10,'invalid',$day);
        $db->exec("UPDATE tour_price_observations SET $sql WHERE id=".(10+$i));
    }
    $all=$service->get('all',true);
    $queries=$db->rankQueries;
    $subset=$service->get('1589,143,228');
    check_offer($queries===$db->rankQueries,'warm hit avoids ranking');
    check_offer($all['scope']['tourvisorHotelIds']===$ids && array_column($all['items'],'tourvisorHotelId')===$ids,'all ids');
    check_offer($subset['scope']['tourvisorHotelIds']===[1589,143,228] && $all['revision']===$subset['revision'],'same revision');
    $first=$all['items'][array_search(1589,$ids,true)]['offers'];
    check_offer(count($first)===1 && $first[0]['recordId']===$subset['items'][0]['offers'][0]['recordId'],'same offer');
    check_offer(array_column($subset['items'][0]['offers'],'price')==[100.51,130,160],'ranking and cents');
    check_offer($subset['items'][2]['state']==='no_fresh_observation' && $subset['items'][2]['offers']===[],'empty');
    $db->add(5000,228,0,500,'invalid',$day);
    $db->add(5030,1589,200,5,'a',$day);
    $new=$service->get('1589');
    check_offer($new['revision']!==$all['revision'] && array_column($new['items'][0]['offers'],'price')==[130,160,180],
        'latest observation displaces previous cheaper price');
    $db->add(5029,1589,110,4,'late',$day);
    check_offer($service->get('1589')['items'][0]['offers'][0]['price']==110,'late commit below head');
    $db->now+=2;
    check_offer($service->get('143')['items'][0]['offers'][0]['price']==23,'expiry with no writes');
    $db->fail=true;
    rejected_offer(fn()=>$service->get('1589'),'DB outage must not replay old price');
    $db->fail=false;
    $db->exec('DELETE FROM tour_price_observations WHERE id=5030');
    rejected_offer(fn()=>$service->get('1589'),'rewind');
    file_put_contents($dir.'/projection-v1','broken');
    rejected_offer(fn()=>$service->get('all'),'corrupt cache');
    $restored=$service->get('all',true);
    check_offer($restored['supplierRequests']===0 && $restored['writes']===0 && !$restored['automaticDispatch'],'read only');
    $s=hotel_offers_scope(strtotime('2026-12-31T21:00:00Z'),[1589]);
    check_offer($s['dateFrom']==='2027-01-02' && $s['dateTo']==='2027-12-31','Moscow rollover');
    echo "HOTEL_OFFERS_SMOKE_OK total=1330\n";
} finally {
    foreach (glob($dir.'/*') as $f) unlink($f);
    rmdir($dir);
}
