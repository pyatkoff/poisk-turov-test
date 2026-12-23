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
    public int $incrementalQueries=0;
    public bool $fail=false;

    public function __construct()
    {
        parent::__construct('sqlite::memory:',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
        $this->now=time();
        $this->sqliteCreateFunction('UNIX_TIMESTAMP',fn()=>$this->now,0);
        $this->exec("CREATE TABLE tour_price_observations (
            id INTEGER PRIMARY KEY, hotel_id INTEGER, price NUMERIC, observed_at TEXT, tour_id TEXT,
            room_type TEXT COLLATE NOCASE DEFAULT 'Standard', search_id INTEGER DEFAULT 22, departure_id INTEGER DEFAULT 1,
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
        if (str_contains($sql,'FORCE INDEX (PRIMARY)')) {
            $this->incrementalQueries++;
            $sql=str_replace(' FORCE INDEX (PRIMARY)','',$sql);
        }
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
    // The PHP clock may cross a second while SQLite's fixture clock is frozen.
    // The two-second step below must hit the exact 36-hour expiry boundary.
    $db->add(5,143,15,129598,'old',$day);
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
    check_offer($service->get('143')['items'][0]['offers'][0]['price']==15,'fresh just before expiry');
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
    // Update 168 hotels, then query just one. The complete catalogue must advance together.
    $db->now=max(time(),$db->now);
    $service->get('all',true);
    $queryCount=$db->rankQueries;
    $db->incrementalQueries=0;
    $key=6000;
    foreach (array_slice($ids,0,168) as $index=>$id) {
        $db->add(++$key,$id,41.28+$index,0,'increment',$day);
    }
    $service->get((string)$ids[0]);
    check_offer($db->rankQueries===$queryCount+1 && $db->incrementalQueries===1,'one bounded incremental ranking');
    $cache=$dir.'/projection-v1';
    $snapshot=static fn()=>json_decode(substr(file_get_contents($cache),64),true,12,JSON_THROW_ON_ERROR);
    $updated=$snapshot();
    $service->get('all',true);
    $rebuilt=$snapshot();
    check_offer($updated['revision']===$rebuilt['revision'] && $updated['rows']===$rebuilt['rows'],'incremental vs full top three');

    $id=end($ids);
    foreach (['a','b','c','d'] as $i=>$name) $db->add(++$key,$id,101+$i,0,$name,$day);
    $readPrices=static fn()=>array_column($service->get((string)$id)['items'][0]['offers'],'price');
    check_offer($readPrices()===[101.0,102.0,103.0],'hidden fourth');
    $prior=$db->rankQueries;
    $db->add(++$key,$id,110,0,'a',$day);
    $db->exec("UPDATE tour_price_observations SET room_type='sTanDard' WHERE id=$key");
    check_offer($readPrices()===[102.0,103.0,104.0] && $db->rankQueries===$prior+2,'collation and fourth choice fallback');
    $queries=$db->incrementalQueries;
    $db->add(++$key,$id,1,20,'a',$day);
    check_offer($readPrices()===[102.0,103.0,104.0] && $queries===$db->incrementalQueries,'older timestamp cannot revive a hidden product');
    $key+=2;
    $db->add($key,$id,90,0,'b',$day);
    check_offer($readPrices()===[90.0,103.0,104.0],'current price');
    $queries=$db->incrementalQueries;
    $db->add($key-1,$id,1,0,'b',$day);
    check_offer($readPrices()===[90.0,103.0,104.0] && $queries===$db->incrementalQueries,'late lower ID loses timestamp tie');
    $db->add(++$key,$id,89,0,'b',$day);
    $db->exec("UPDATE tour_price_observations SET room_type='Deluxe' WHERE id=$key");
    check_offer($readPrices()===[89.0,90.0,103.0],'different room remains distinct');
    $db->add(++$key,$id,1,0,'rejected',$day);
    $db->exec("UPDATE tour_price_observations SET room_type='  ' WHERE id=$key");
    check_offer($readPrices()===[89.0,90.0,103.0],'same incremental eligibility');
    $legacy=$snapshot();
    unset($legacy['rankedUntil']);
    $bytes=json_encode($legacy,JSON_THROW_ON_ERROR);
    file_put_contents($cache,hash('sha256',$bytes).$bytes);
    $queries=$db->incrementalQueries;
    $db->add(++$key,$id,30,0,'legacy',$day);
    check_offer($readPrices()===[30.0,89.0,90.0] && $queries===$db->incrementalQueries && isset($snapshot()['rankedUntil']),'legacy cache upgrade');
    for ($i=0;$i<1000;$i++) $db->add(++$key,$id,50+$i,0,'bulk-'.$i,$day);
    check_offer($readPrices()===[30.0,50.0,51.0] && $queries===$db->incrementalQueries,'oversize hotel never split');

    // Telegram adds exactly the 259 Tourvisor IDs missing from MAX, not XML Catalog ID values.
    $extra=hotel_offers_telegram_extra();
    $telegram=hotel_offers_ids('telegram',$ids);
    check_offer(count($extra)===259 && !array_intersect($ids,$extra) && count(array_unique($telegram))===1589
        && hash('sha256',implode(',',$telegram))==='b05b6fdbbc37c365e8f2ea0d03d2036a5447130410b1a94cda9965c85cc63c99',
        'exact sorted Telegram roster');
    foreach (['TELEGRAM','telegram,1589','telegram ',(string)$extra[0],'1589,'.$extra[0]] as $v) {
        rejected_offer(fn()=>$service->get($v),'exclusive Telegram selector');
    }
    rejected_offer(fn()=>hotel_offers_telegram_catalogue(array_slice($ids,1)),'incomplete Telegram roster');
    $revision=static function(array $doc): string {
        $keys=[];
        foreach ($doc['items'] as $row) {
            check_offer(count($row['offers'])<=1,'one minimum in each full export');
            $keys[]=[$row['tourvisorHotelId'],$row['offers'][0]['recordId']??null];
        }
        return hash('sha256',json_encode([$doc['scope']['dateFrom'],$doc['scope']['dateTo'],$keys],JSON_THROW_ON_ERROR));
    };
    $items=static fn(array $doc): array=>array_column($doc['items'],null,'tourvisorHotelId');
    $db=new OfferFixture();
    $service=new HotelOffersProjection(new HotelOffersSource($db),$dir);
    $db->add(1,$ids[0],110,10,'base',$day);
    $db->add(2,$extra[0],210,10,'earlier',$day);
    $db->add(3,$extra[1],240,129598,'expiring',$day);
    $db->add(4,$extra[1],290,10,'fallback',$day);
    $db->add(5,$extra[2],399,10,'user',$day);
    $db->exec("UPDATE tour_price_observations SET source='user_search' WHERE id=5");
    $db->add(7001,$ids[1],120,10,'base2',$day);
    $max=$service->get('all',true);
    check_offer(!isset($snapshot()['telegram']) && !isset($max['maxRevision']),'pre-upgrade cache');
    // Earlier cheaper 210 is below the overlap. A new 310 on first inclusion must not hide it.
    $db->add(7002,$extra[0],310,0,'arrival',$day);
    $baseRanks=$db->rankQueries;
    $tg=$service->get('telegram');
    $after=$items($tg);
    check_offer(array_keys($after)===$tg['scope']['tourvisorHotelIds'] && array_keys($after)===$telegram
        && $tg['catalogueVersion']==='hotel-1589-v1' && $tg['revision']===$revision($tg)
        && $tg['maxRevision']===$max['revision'] && $tg['maxRevision']===$revision($max)
        && $tg['supplierRequests']===0 && $tg['writes']===0 && !$tg['automaticDispatch'],'Telegram contract');
    check_offer($db->rankQueries===$baseRanks+22 && $after[$extra[0]]['offers'][0]['price']===210.0
        && $after[$extra[1]]['offers'][0]['price']===240.0 && $after[$extra[2]]['offers']===[]
        && $after[$ids[0]]['offers'][0]['recordId']===$max['items'][0]['offers'][0]['recordId'],
        'add only missing hotels under one transaction');
    $state=$snapshot();
    check_offer(array_keys($state['rows'])===$ids && array_keys($state['telegram']['rows'])===$extra
        && $state['tail']===[7001=>$ids[1]] && $state['telegram']['tail']===[7002=>$extra[0]]
        && $state['telegram']['deadline']<$state['deadline'],'legacy cache keys and expiry independent');
    $ranked=$db->rankQueries;
    check_offer($service->get('all')['revision']===$max['revision']
        && $service->get('telegram')['revision']===$tg['revision'] && $db->rankQueries===$ranked,'common warm hit');
    $db->now+=2;
    $expired=$service->get('telegram');
    check_offer($expired['revision']!==$tg['revision'] && $expired['maxRevision']===$max['revision']
        && $items($expired)[$extra[1]]['offers'][0]['price']===290.0,'Telegram-only expiry');
    $db->add(7004,$extra[2],70,0,'addition',$day);
    $db->add(7005,$ids[0],85,0,'shared',$day);
    $baseRanks=$db->rankQueries;
    $regular=$service->get('all');
    $changed=$service->get('telegram');
    check_offer($db->rankQueries===$baseRanks+1 && $regular['revision']!==$max['revision']
        && $changed['maxRevision']===$regular['revision'] && $changed['revision']===$revision($changed)
        && $items($changed)[$ids[0]]['offers'][0]['price']==85.0
        && $items($changed)[$extra[2]]['offers'][0]['price']==70.0,'one ranking for mixed arrivals');
    $db->add(7003,$extra[2],55,0,'late',$day);
    $late=$service->get('telegram');
    check_offer($items($late)[$extra[2]]['offers'][0]['price']===55.0,'late Telegram commit');
    $fresh=$service->get('telegram',true);
    check_offer($late['revision']===$fresh['revision'] && $late['maxRevision']===$fresh['maxRevision'],
        'full rebuild equals incremental');
    $db->fail=true;
    rejected_offer(fn()=>$service->get('telegram'),'Telegram must not replay on database outage');
    $db->fail=false;
    $damaged=$snapshot();
    unset($damaged['telegram']['rows'][$extra[0]]);
    $bytes=json_encode($damaged,JSON_THROW_ON_ERROR);
    file_put_contents($cache,hash('sha256',$bytes).$bytes);
    rejected_offer(fn()=>$service->get('telegram'),'wrong Telegram roster rejected');
    echo "HOTEL_OFFERS_SMOKE_OK total=1330\n";
} finally {
    foreach (glob($dir.'/*') as $f) unlink($f);
    rmdir($dir);
}
