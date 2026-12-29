<?php
/** Disposable SQL/HTTP fixtures only. No real hotel, supplier or deployed DB access. */
declare(strict_types=1);
require_once __DIR__.'/../v2/data/local-tv-catalog-v1.php';
require_once __DIR__.'/../v2/data/anytour-canonical-catalog-v1.php';

$checks=0;
function local_need(bool $ok,string $message): void { global $checks; $checks++; if(!$ok)throw new RuntimeException($message); }
function local_same(mixed $a,mixed $b,string $message): void { local_need($a===$b,$message.': '.LocalTvCatalogV1::json($a)); }
function local_bad(callable $f,string $message): void { try{$f();}catch(Throwable){local_need(true,$message);return;}throw new RuntimeException($message); }
function local_card(int $id,bool $content=true): array {
    return ['id'=>$id,'name'=>'Synthetic LOCAL fixture '.$id,'country'=>['id'=>4,'name'=>'Тестовая страна'],
        'common'=>$content?['description'=>'<p>Описание &#8203;отеля</p>','address'=>'Тестовый адрес','latitude'=>12.2,'longitude'=>34.4]:[],
        'images'=>$content?array_merge(array_map(static fn($i)=>'https://fixture.example.test/'.$id.'/'.$i.'.jpg',range(1,125)),
            [['url'=>'https://fixture.example.test/'.$id.'/caption.jpg','caption'=>'Подпись фото']]):[],
        'infrastructure'=>$content?['beach'=>'Описание пляжа','pools'=>'Два тестовых бассейна']:[],
        'services'=>$content?['child'=>'Детская игровая комната','internet'=>'Wi-Fi в общественных местах']:[],
        'roomTypes'=>$content?'Описание номеров':null,'extraSourceField'=>['sourceOnly'=>'Сохранить исходные дополнительные сведения']];
}

$root=sys_get_temp_dir().'/local-tv-fixture-'.bin2hex(random_bytes(6));mkdir($root,0700,true);
$dsn=getenv('LOCAL_TV_TEST_DSN')?:'sqlite:'.$root.'/local.sqlite';
$native=str_starts_with($dsn,'mysql:');
if($native&&!preg_match('#^mysql:(?:host=127\.0\.0\.1;port=3306|unix_socket=/[^;]*/local-tv-fixture/mysql\.sock);dbname=local_tv_fixture(?:;charset=utf8mb4)?$#D',$dsn)) {
    throw new RuntimeException('Only the explicit disposable LOCAL MySQL fixture is permitted');
}
$pdo=new PDO($dsn,$native?'root':null,$native?(getenv('LOCAL_TV_TEST_PASSWORD')?:''):null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
if($native)$pdo->exec('SET NAMES utf8mb4');
$schema=file_get_contents(__DIR__.'/../v2/data/migrations/20261010-local-tv-catalog.sql');
if(!$native){
    $schema=preg_replace('/ CHARACTER SET ascii COLLATE ascii_bin/','',$schema);
    $schema=preg_replace('/^    KEY .*\n/m','',$schema);
    $schema=preg_replace('/ ENGINE=InnoDB[^;]*;/',';',$schema);
    $schema=preg_replace('/,\s*\)/',"\n)",$schema);
}
$pdo->exec($schema);$pdo->exec($schema); // Same actual migration; repeat is harmless.
$pdo->exec("CREATE TABLE catalog_hotel_details(hotel_id INT PRIMARY KEY,raw_json TEXT,source_hash VARCHAR(64),fetched_at DATETIME,status VARCHAR(16) NOT NULL DEFAULT 'success')");
$pdo->exec('CREATE TABLE tour_price_observations(hotel_id INT,search_id INT,source VARCHAR(32),observed_at DATETIME)');
$pdo->exec('CREATE TABLE hot_tours_current(hotel_id INT,fetched_at DATETIME)');
$pdo->exec('CREATE TABLE anytour_hotels(id INT PRIMARY KEY,profile_json TEXT,profile_sha256 VARCHAR(64),revision INT,is_active INT)');
$pdo->exec('CREATE TABLE anytour_hotel_sources(anytour_hotel_id INT,namespace VARCHAR(64),external_key VARCHAR(128),acquired_via VARCHAR(64),source_json TEXT,source_sha256 VARCHAR(64),first_seen_at DATETIME,last_seen_at DATETIME)');
$c=new LocalTvCatalogV1($pdo);$now='2026-10-10 03:35:00';$oldTime='2026-10-08 01:00:00';
local_same($c->discover([['id'=>700001,'name'=>'Synthetic LOCAL fixture']], 'user_search',$oldTime),1,'One observation registers before any card opening');
local_same($c->discover(array_fill(0,50,['id'=>700001]),'scheduled_monitor',$now),0,'Repeat offers/monitor do not duplicate hotel or backlog');
local_same($pdo->query('SELECT pending_since FROM local_tv_hotels WHERE id=700001')->fetchColumn(),$oldTime,'Repeat search never rejuvenates backlog age');
local_bad(static fn()=>$c->discover([['id'=>1]],'demo',$now),'Demo origin cannot enter catalogue');
local_same($c->discover([['id'=>'anex:700001'],['id'=>0],['id'=>true]],'user_search',$now),0,'Foreign/invalid IDs rejected');
$pdo->prepare('INSERT INTO tour_price_observations VALUES(?,?,?,?)')->execute([700002,11,'user_search','2026-10-08 02:00:00']);
$pdo->prepare('INSERT INTO tour_price_observations VALUES(?,?,?,?)')->execute([700001,10,'user_search','2026-10-07 02:00:00']);
$pdo->prepare('INSERT INTO hot_tours_current VALUES(?,?)')->execute([700003,'2026-10-08 03:00:00']);
local_same($c->backfillObserved(),2,'Surviving user and monitor discoveries recovered');
local_same($c->backfillObserved(),0,'Historical backfill idempotent');
local_same($pdo->query('SELECT pending_since FROM local_tv_hotels WHERE id=700001')->fetchColumn(),'2026-10-07 02:00:00','Recovered earlier observation restores true FIFO age');

$seed=['id'=>700001,'name'=>'Synthetic LOCAL fixture 700001','country'=>['id'=>4,'name'=>'Тестовая страна'],
    'description'=>'Импортное описание','images'=>['https://fixture.example.test/seed.jpg'],
    'services'=>[],'infrastructure'=>[],'meals'=>[],'roomTypes'=>null];
$profile=AnyTourCanonicalCatalog::initialProfile($seed);$profile['description']='Ручное описание';
$profile['images']=['https://fixture.example.test/known-imported-gallery.jpg'];
$insertOld=$pdo->prepare('INSERT INTO anytour_hotels VALUES(?,?,?,?,?)');
$json=LocalTvCatalogV1::json($profile);$insertOld->execute([50,$json,hash('sha256',$json),2,1]);
$insertSource=$pdo->prepare('INSERT INTO anytour_hotel_sources VALUES(?,?,?,?,?,?,?,?)');
$json=LocalTvCatalogV1::json($seed);$insertSource->execute([50,'legacy_catalog','700001','saved_catalog',$json,hash('sha256',$json),$oldTime,$oldTime]);
$provider=['accepted'=>true,'nativeId'=>'anex-fixture-123','evidence'=>'fixture://reviewed','manualDecision'=>true];
$json=LocalTvCatalogV1::json($provider);$insertSource->execute([50,'anex:accepted','native-fixture-123','manual_review',$json,hash('sha256',$json),$oldTime,$oldTime]);
$receipt=['canonical_hotel_id'=>50,'accepted_local_hotel_id'=>700001,'result_profile_sha256'=>hash('sha256',LocalTvCatalogV1::json($profile)),
    'result_revision'=>2,'previous_profile_sha256'=>hash('sha256',LocalTvCatalogV1::json($seed)),'fields_updated'=>['images']];
$json=LocalTvCatalogV1::json($receipt);$insertSource->execute([50,'profile_sync:retained_tv_v1','50:2','profile_sync_imported_v1',$json,hash('sha256',$json),$oldTime,$oldTime]);
$insertOld->execute([51,'{}',hash('sha256','{}'),1,1]);
foreach([700002,700003] as $id){$json=LocalTvCatalogV1::json(['id'=>$id,'name'=>'Ambiguous fixture']);$insertSource->execute([51,'legacy_catalog',(string)$id,'saved_catalog',$json,hash('sha256',$json),$oldTime,$oldTime]);}
$legacyBefore=$pdo->query('SELECT * FROM anytour_hotels ORDER BY id')->fetchAll(PDO::FETCH_ASSOC);
$sourcesBefore=$pdo->query('SELECT * FROM anytour_hotel_sources ORDER BY anytour_hotel_id,namespace,external_key')->fetchAll(PDO::FETCH_ASSOC);
$migration=$c->migrateLinks($now);
local_same($migration['transferred'],1,'Proven old LOCAL to TV link transferred');
local_same($migration['issues'][51],'ambiguous_old_local_to_tv','Ambiguity explicit and isolated');
local_same($pdo->query('SELECT * FROM anytour_hotels ORDER BY id')->fetchAll(PDO::FETCH_ASSOC),$legacyBefore,'Old profiles/IDs/revisions unchanged');
local_same($pdo->query('SELECT * FROM anytour_hotel_sources ORDER BY anytour_hotel_id,namespace,external_key')->fetchAll(PDO::FETCH_ASSOC),$sourcesBefore,'MATCH/provider evidence byte-for-byte retained');
$snapshot=json_decode($pdo->query('SELECT snapshot_json FROM local_tv_legacy_links WHERE old_local_id=50')->fetchColumn(),true);
local_same(json_decode($snapshot['sources'][0]['source_json'],true),$provider,'Accepted manual provider edge in retained snapshot');
local_same($c->migrateLinks($now)['transferred'],0,'Transfer repeat is idempotent');

$raw=LocalTvCatalogV1::json(local_card(700001));
$cacheInsert=$pdo->prepare('INSERT INTO catalog_hotel_details(hotel_id,raw_json,source_hash,fetched_at) VALUES(?,?,?,?)');
$cacheInsert->execute([700001,$raw,hash('sha256',$raw),$now]);
$calls=[];$fetch=static function(int $id)use(&$calls){$calls[]=$id;return local_card($id);};
$r=$c->daily($fetch,1,0,$now);
local_same($calls,[],'Retained full card uses zero supplier calls');
local_same($r['retainedSource'],1,'Retained source counted after successful save');
$item=$c->read([700001])['items'][0];
local_same($item['id'],700001,'New LOCAL primary key equals TV ID');
local_same($item['description'],'Ручное описание','Manual description protected independently');
local_need(!in_array('Описание отеля',array_column($item['descriptionSections'],'text'),true),'Automatic description cannot leak back as a supplemental section');
local_same(count($item['images']),126,'Entire gallery survives beyond old100 limit');
local_same($item['photoDetails'][125]['caption'],'Подпись фото','Caption and source order preserved');
local_same($item['hotelInformation']['infrastructure']['pools'],'Два тестовых бассейна','Additional characteristics saved');
local_same(json_decode($pdo->query('SELECT source_json FROM local_tv_hotels WHERE id=700001')->fetchColumn(),true),local_card(700001),'Entire raw response preserved including unused fields');
local_same($c->read([50],true)['links'],[['oldLocalId'=>50,'tourvisorHotelId'=>700001]],'Old ID resolves via proven edge');
local_same($c->read([700001],true)['items'],[],'Numeric coincidence never substitutes for a bridge');
local_same($c->read([50],true)['items'][0],$item,'Batch TV and old-ID reader agree');
local_need(!isset($item['source_json'])&&!isset($item['extraSourceField'])&&!isset($item['price']),'Public DTO contains no raw/private/offer data');
$rev=$item['revision'];$c->saveSource(700001,local_card(700001),$now);
local_same($c->read([700001])['items'][0]['revision'],$rev,'Source repetition does not create a revision');
$c->setManualFields(700001,['hotelInformation.services.child'=>'Ручное поле для детей','hotelInformation.services.internet'=>'Ручной Интернет'],$rev);
local_bad(static fn()=>$c->setManualFields(700001,['description'=>'Bad overwrite'],$rev),'Stale manual revision rejected');
$c->saveSource(700001,local_card(700001),$now);
local_same($c->read([700001])['items'][0]['hotelInformation']['services']['child'],'Ручное поле для детей','Nested manual field protected while other fields fill');
local_need(in_array('Ручной Интернет',array_column($c->read([700001])['items'][0]['descriptionSections'],'text'),true),'Supplemental text follows protected effective field');

$r=$c->daily(static function(int $id)use(&$calls){$calls[]=$id;if($id===700002)throw new RuntimeException('fixture_network_error');return local_card($id,false);},2,2,$now);
local_same(array_slice($calls,-2),[700002,700003],'Older once-seen backlog served in stable FIFO order');
local_same($r['errors'][700002],'fixture_network_error','Source error has its own reason');
local_same($r['filled'],1,'Independent next hotel continues after an error');
$absent=$c->read([700003])['items'][0]['sourceAbsent'];
local_need(in_array('description',$absent,true)&&in_array('images',$absent,true),'Successful missing fields explicitly source-absent');
$c->daily($fetch,3,3,'2026-10-10 04:35:00');
local_same(array_slice($calls,-2),[700002,700003],'Absent fields and cooling failures cause no repeated request');
$c->daily($fetch,3,3,'2026-10-11 03:35:00');
local_same(end($calls),700002,'Failure retried on next daily run');
$pdo->exec('DELETE FROM tour_price_observations');$pdo->exec('DELETE FROM hot_tours_current');
local_same($c->counts()['discovered'],3,'History cleanup does not delete catalogue or backlog');
$c->discover([['id'=>700004]],'user_search',$now);
local_same($c->daily($fetch,3,0,'2026-10-11 04:35:00')['budgetDeferred'],1,'Budget exhaustion leaves concrete unfinished work');
local_same($pdo->query('SELECT pending_since FROM local_tv_hotels WHERE id=700004')->fetchColumn(),$now,'Unfinished age survives each run');
$c->daily($fetch,3,3,'2026-10-12 03:35:00');
$before=$c->read([700004])['items'][0];
local_bad(static fn()=>$c->saveSource(700004,[],'2026-10-12 04:00:00'),'Empty response rejected');
local_bad(static fn()=>$c->saveSource(700004,local_card(700003),'2026-10-12 04:00:00'),'Wrong TV identity rejected');
local_same($c->read([700004])['items'][0],$before,'Rejected source never erases good content');
$c->saveSource(700004,local_card(700004,false),'2026-10-12 05:00:00');
$partial=$c->read([700004])['items'][0];
local_same($partial['description'],$before['description'],'Sparse successful response preserves good description');
local_same($partial['images'],$before['images'],'Sparse response preserves saved gallery');
local_need(in_array('images',$partial['sourceAbsent'],true),'Source absence stays distinct from preserved presentation');

class LocalCommitUnknownPDO extends PDO {
    public bool $loseCommit=false;
    public bool $falseCommit=false;
    public bool $loseReadback=false;
    public bool $loseVerifiedReadback=false;
    public int $retryWrites=0;
    public function prepare(string $query,array $options=[]): PDOStatement|false {
        if (str_starts_with($query,"UPDATE local_tv_hotels SET state='retry'")) $this->retryWrites++;
        if ($this->loseVerifiedReadback && !$this->inTransaction() && $query==='SELECT * FROM local_tv_hotels WHERE id=?') {
            $this->loseVerifiedReadback=false;
            throw new RuntimeException('fixture_lost_verified_readback');
        }
        if ($this->loseReadback && str_starts_with($query,'SELECT content_json,manual_json,source_json,source_sha256,')) {
            $this->loseReadback=false;
            throw new RuntimeException('fixture_lost_readback');
        }
        return parent::prepare($query,$options);
    }
    public function commit(): bool {
        $result=parent::commit();
        if($this->loseCommit){$this->loseCommit=false;throw new RuntimeException('fixture_lost_commit_ack');}
        if($this->falseCommit){$this->falseCommit=false;return false;}
        return $result;
    }
}
$fault=new LocalCommitUnknownPDO($dsn,$native?'root':null,$native?(getenv('LOCAL_TV_TEST_PASSWORD')?:''):null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$faultCatalogue=new LocalTvCatalogV1($fault);$fault->loseCommit=true;
try{$faultCatalogue->saveSource(700004,local_card(700004),'2026-10-12 06:00:00');throw new RuntimeException('Unknown COMMIT not detected');}
catch(RuntimeException $e){local_same($e->getMessage(),'source_commit_unknown','Unknown COMMIT is surfaced, never claimed rollback');}
local_same($c->read([700004])['items'][0]['contentState'],'ready','Committed good data remain after lost ACK');
$count=count($calls);$c->daily($fetch,10,10,'2026-10-13 03:35:00');local_same(count($calls),$count,'Read state before rerun prevents another download');
foreach([[],[0],[true],['anex:7'],['07'],range(1,101),[1,'bad']]as $bad)local_bad(static fn()=>LocalTvCatalogV1::ids($bad),'Invalid batch rejected whole');

$refreshCalls=[];
$c->daily(static function(int $id)use(&$refreshCalls){$refreshCalls[]=$id;throw new RuntimeException('refresh_failed');},1,1,'2026-12-01 03:35:00');
local_same($refreshCalls,[700001],'Stale retained card cannot replace a needed refresh');
local_same($c->read([700001])['items'][0]['description'],'Ручное описание','Refresh failure preserves good manual data');
$c->daily(static function(int $id)use(&$refreshCalls){$refreshCalls[]=$id;return local_card($id);},1,1,'2026-12-02 03:35:00');
local_same($refreshCalls,[700001,700001],'Retry of a refresh cannot loop on an older retained source');
local_same($c->read([700001])['items'][0]['contentState'],'ready','Successful refresh removes retry state');

$pdo->exec('CREATE TABLE anytour_offers(legacy_hotel_id INT,provider VARCHAR(16),observed_at DATETIME,last_seen_at DATETIME)');
$pdo->exec("INSERT INTO anytour_offers VALUES(800001,'tourvisor','2026-10-01 00:00:00','2026-10-02 00:00:00'),(800099,'anex','2026-10-01 00:00:00','2026-10-02 00:00:00')");
$pdo->exec('CREATE TABLE anytour_offer_price_observations(provider_local_hotel_id INT,provider VARCHAR(16),observed_at DATETIME)');
$pdo->exec("INSERT INTO anytour_offer_price_observations VALUES(800002,'tourvisor','2026-10-01 00:00:00')");
$pdo->exec('CREATE TABLE tour_operator_identity_observations(hotel_id INT,search_id INT,source VARCHAR(32),first_seen_at DATETIME,last_seen_at DATETIME)');
$pdo->exec("INSERT INTO tour_operator_identity_observations VALUES(800003,100,'user_search','2026-10-01 00:00:00','2026-10-02 00:00:00')");
local_same($c->backfillObserved(),3,'Offer store, price history and passive identity evidence recovered');
local_same($c->read([800099])['items'],[],'Foreign provider local IDs cannot seed TV catalogue');

// Actual retained-only CLI: missing, generic, corrupt and wrong-ID cards never cause HTTP or retry writes.
$c->discover(array_map(static fn($id)=>['id'=>$id],range(900001,900005)),'user_search',$now);
foreach(range(900001,900005)as $id){
    $raw=local_card($id);if($id===900002)$raw['name']='Fortuna 5*';if($id===900003)$raw['id']=900005;
    $json=LocalTvCatalogV1::json($raw);$cacheInsert->execute([$id,$json,$id===900004?str_repeat('0',64):hash('sha256',$json),$now]);
}
$c->discover([['id'=>900006]],'user_search',$now);
$raw=local_card(900006);$raw['name']='Roulette 4*';$json=LocalTvCatalogV1::json($raw);
$cacheInsert->execute([900006,$json,hash('sha256',$json),$now]);
$c->setManualFields(900006,['name'=>'Проверенный ручной отель'],1);
$genericDiscovery=['id'=>900007,'name'=>'Roulette 3*','country'=>['id'=>4,'name'=>'Тестовая страна'],
    'region'=>['id'=>40,'name'=>'Тестовый регион'],'category'=>3,'images'=>['https://fixture.example.test/not-a-concrete-hotel.jpg']];
local_same($c->discover([$genericDiscovery],'user_search',$now),1,'Observed generic product keeps its exact TV ID');
$genericObserved=$c->read([900007])['items'][0];
local_same($genericObserved['contentState'],'generic','Observed generic product is completed without a supplier request');
local_same($genericObserved['description'],'Это предложение с размещением без заранее определённого отеля. Конкретный отель назначает туроператор после подтверждения бронирования. Ориентируйтесь только на параметры в предложении — страну, регион и категорию; название, адрес, фотографии и набор услуг будут известны позже.','Owner-authored generic explanation is public');
local_same($genericObserved['images'],[],'Generic observation never exposes hotel-shaped source photos');
local_same($genericObserved['primaryImage'],null,'Existing UI supplies the neutral no-photo cover');
local_same($genericObserved['detailsAvailable'],false,'Generic product never claims concrete hotel details');
$genericRevision=$genericObserved['revision'];
local_same($c->discover([$genericDiscovery],'scheduled_monitor',$now),0,'Repeated generic observation creates no duplicate');
local_same($c->read([900007])['items'][0]['revision'],$genericRevision,'Repeated generic observation does not inflate revision');
$pdo->exec("UPDATE catalog_hotel_details SET status='not_found' WHERE hotel_id=900005");
$c->setManualFields(900001,['description'=>'Ручное описание сохраняется'],1);
$protectedBefore=LocalTvCatalogV1::json([$pdo->query('SELECT * FROM anytour_hotels ORDER BY id')->fetchAll(PDO::FETCH_ASSOC),
    $pdo->query('SELECT * FROM anytour_hotel_sources ORDER BY anytour_hotel_id,namespace,external_key')->fetchAll(PDO::FETCH_ASSOC),
    $pdo->query('SELECT * FROM local_tv_legacy_links ORDER BY old_local_id')->fetchAll(PDO::FETCH_ASSOC),
    $pdo->query('SELECT * FROM catalog_hotel_details ORDER BY hotel_id')->fetchAll(PDO::FETCH_ASSOC)]);
$cliEnv=array_merge(getenv(),['ANYTOUR_LOCAL_TV_CATALOG_ENABLED'=>'1','ANYTOUR_DATA_DSN'=>$dsn,
    'ANYTOUR_DATA_DB_USER'=>$native?'root':'fixture','ANYTOUR_DATA_DB_PASSWORD'=>$native?(getenv('LOCAL_TV_TEST_PASSWORD')?:''):'']);
$runCli=static function(int $budget)use($cliEnv):array{
    $p=proc_open([PHP_BINARY,__DIR__.'/../v2/data/collect-hotel-details-v1.php','--candidate-scope=local','--http-budget='.$budget,'--limit=3000'],
        [0=>['file','/dev/null','r'],1=>['pipe','w'],2=>['pipe','w']],$pipes,null,$cliEnv);
    $out=stream_get_contents($pipes[1]);$err=stream_get_contents($pipes[2]);fclose($pipes[1]);fclose($pipes[2]);return[proc_close($p),$out,$err];
};
if($native){
    [$status,$out,$err]=$runCli(0);local_same($status,0,'Actual LOCAL CLI succeeds with zero HTTP: '.$err.$out);
    $report=json_decode(substr(trim($out),strlen('ANYTOUR_LOCAL_TV_DAILY ')),true,512,JSON_THROW_ON_ERROR);
    local_same($report['supplierHttpAttempts'],0,'Actual CLI makes zero supplier attempts');
    local_same($report['legacyMigration'],['transferred'=>0,'issues'=>[]],'Daily CLI never migrates old bridges');
}else{$c->backfillObserved();local_same($c->dailyRetained(3000)['httpRequests'],0,'SQLite retained method makes zero HTTP attempts');}
$retained=$c->read([900001])['items'][0];local_same(count($retained['images']),126,'Retained daily keeps full gallery');
local_same($retained['description'],'Ручное описание сохраняется','Retained daily preserves manual content');
$retainedGeneric=$c->read([900002])['items'][0];
local_same($retainedGeneric['contentState'],'generic','Retained generic product remains in the catalogue');
local_same($retainedGeneric['name'],'Fortuna 5*','Exact supplier product name is retained');
local_same($retainedGeneric['images'],[],'Retained generic source photos cannot masquerade as a concrete hotel');
local_same($retainedGeneric['hotelInformation'],[],'Retained generic source facilities cannot become product promises');
local_same($retainedGeneric['detailsAvailable'],false,'Retained generic source is provenance, not concrete hotel details');
local_need(in_array('description',$retainedGeneric['manualFields'],true)&&in_array('images',$retainedGeneric['manualFields'],true),'Owner product fields are explicit and protected');
local_same($pdo->query('SELECT state FROM local_tv_hotels WHERE id=900002')->fetchColumn(),'generic','Retained generic task reaches terminal product state');
local_same($c->counts()['genericCount'],2,'Generic products are counted inside ready catalogue coverage');
local_same($c->counts()['excludedCount'],0,'Genuine observed products are not excluded');
foreach([900003,900004,900005]as $id)local_same($c->read([$id])['items'][0]['contentState'],'pending','Invalid or absent retained row remains repairable');
local_same($c->read([900006])['items'][0]['contentState'],'pending','Manual hotel evidence blocks automatic generic exclusion');
local_same(LocalTvCatalogV1::json([$pdo->query('SELECT * FROM anytour_hotels ORDER BY id')->fetchAll(PDO::FETCH_ASSOC),
    $pdo->query('SELECT * FROM anytour_hotel_sources ORDER BY anytour_hotel_id,namespace,external_key')->fetchAll(PDO::FETCH_ASSOC),
    $pdo->query('SELECT * FROM local_tv_legacy_links ORDER BY old_local_id')->fetchAll(PDO::FETCH_ASSOC),
    $pdo->query('SELECT * FROM catalog_hotel_details ORDER BY hotel_id')->fetchAll(PDO::FETCH_ASSOC)]),$protectedBefore,'Retained CLI preserves old tables and links exactly');
$beforeDenied=LocalTvCatalogV1::json($pdo->query('SELECT * FROM local_tv_hotels ORDER BY id')->fetchAll(PDO::FETCH_ASSOC));
local_need($runCli(1)[0]!==0,'Unadmitted LOCAL supplier budget fails closed');
local_same(LocalTvCatalogV1::json($pdo->query('SELECT * FROM local_tv_hotels ORDER BY id')->fetchAll(PDO::FETCH_ASSOC)),$beforeDenied,'Refused LOCAL acquisition changes no data');
$retainedRepeat=$c->dailyRetained(3000);local_need(!isset($retainedRepeat['skipped'][900001]),'Successful retained source is not replayed');
local_need(!isset($retainedRepeat['skipped'][900002])&&!isset($retainedRepeat['genericProducts'][900002]),'Completed generic product is not selected again');

// A generic response discovered without retained content is one completed product card, never a daily retry loop.
$c->discover([['id'=>910001]],'user_search','2026-01-01 00:00:00');$genericFetchCalls=[];
$genericDaily=$c->daily(static function(int $id)use(&$genericFetchCalls){
    $genericFetchCalls[]=$id;$card=local_card($id);$card['name']='Fortuna 4*';return $card;
},1,1,'2026-10-14 03:35:00');
local_same($genericFetchCalls,[910001],'Oldest unfinished generic product is fetched once');
local_same($genericDaily['genericProducts'],[910001=>'generic_accommodation_product'],'Fresh generic response creates an explicit product result');
local_same($genericDaily['fetchedSource'],0,'Generic response is not reported as a concrete hotel source card');
local_same($c->read([910001])['items'][0]['contentState'],'generic','Fresh generic product is terminal after one response');

// Historical observations have IDs and dates only. Recover identity from a later
// trusted result, without promoting a full card, changing its queue or creating a link.
$pdo->exec("INSERT INTO tour_price_observations VALUES (920001,17,'user_search','2026-10-08 01:00:00')");
$c->backfillObserved();
$observed=['id'=>920001,'name'=>'Observed hotel','country'=>['id'=>4,'name'=>'Country','extra'=>'private'],
    'region'=>['id'=>41,'name'=>'Resort','countryId'=>4],'category'=>4,'picturelink'=>'https://fixture.invalid/a.jpg',
    'tours'=>[['id'=>'not-content']]];
$discoveryRow=static fn(int $id)=>$pdo->query("SELECT * FROM local_tv_hotels WHERE id=$id")->fetch(PDO::FETCH_ASSOC);
$blank=$discoveryRow(920001);
local_same($blank['discovery_json'],'[]','Backfill starts with no descriptive fields');
local_same($c->discover([$observed],'user_search',$now),0,'Later discovery is not a new hotel');
$filled=$discoveryRow(920001);
$visible=$c->read([920001])['items'][0];
local_same($visible['name']??null,'Observed hotel','Repeat result recovers a missing identity');
local_same($visible['country'],['id'=>4,'name'=>'Country'],'Nested metadata stays private');
local_same($visible['region'],$observed['region'],'Trusted resort retained');
local_same($visible['category'],4,'Trusted category retained');
local_same($visible['revision'],2,'One revision for newly visible identity');
local_same($visible['contentState'],'pending','No full card inferred');
local_same($visible['detailsAvailable'],false,'No details inferred');
local_same($visible['images'],[],'No unreviewed picture from discovery');
local_need(!str_contains($filled['discovery_json'],'tours'),'No offers stored in discovery');
foreach ($blank as $key=>$value) if (!in_array($key,['last_seen_at','discovery_json','revision'],true)) {
    local_same($filled[$key],$value,'Only discovery fields can change: '.$key);
}
$c->discover([$observed,array_replace($observed,['name'=>'Changed identity'])],'scheduled_monitor',$now);
local_same($discoveryRow(920001),$filled,'Repeated or different input preserves existing evidence');
$c->discover([['id'=>920002],['id'=>920003],['id'=>920004],['id'=>920005]],'hot_tours',$now);
$c->fail(920002,'previous failure',$now);
$retry=$discoveryRow(920002);
$c->discover([array_replace($observed,['id'=>920002])],'hot_tours',$now);
$again=$discoveryRow(920002);
local_same((int)$again['revision'],2,'Retry can receive missing identity');
foreach (['state','pending_since','next_attempt_at','last_error'] as $field) {
    local_same($again[$field],$retry[$field],'Retry preserved: '.$field);
}
$c->setManualFields(920003,['name'=>'Manually verified'],1);
$pdo->exec("UPDATE local_tv_hotels SET state='excluded' WHERE id=920004");
foreach ([920003,920004] as $protectedId) {
    $prior=$discoveryRow($protectedId);
    $c->discover([array_replace($observed,['id'=>$protectedId])],'user_search',$now);
    $c->discover([array_replace($genericDiscovery,['id'=>$protectedId])],'user_search',$now);
    local_same($discoveryRow($protectedId),$prior,'Manual and excluded records stay unchanged');
}
$emptyResult=array_replace($observed,['id'=>920005]);
$c->discover([$emptyResult],'user_search',$oldTime);
foreach ([['name'=>' '],['name'=>'&nbsp;'],['country'=>['id'=>4,'name'=>'&#8239;']],
    ['country'=>null],['region'=>['id'=>41,'name'=>'Resort','countryId'=>9]],
    ['region'=>null,'subRegion'=>['id'=>410,'name'=>'District']]] as $invalid) {
    $c->discover([array_replace($emptyResult,$invalid)],'user_search',$now);
}
local_same($discoveryRow(920005)['discovery_json'],'[]','Older, blank and inconsistent observations rejected');
$c->discover([$emptyResult],'user_search',$now);
local_same($c->read([920005])['items'][0]['name'],$observed['name'],'Empty entities never block later identification');

// Exclusion remains authoritative even if a stale worker already selected the row.
$prior=$discoveryRow(920004);
$c->fail(920004,'delayed failure',$now);
local_same($discoveryRow(920004),$prior,'Failed refresh never requeues an excluded hotel');
local_bad(static fn()=>$c->saveSource(920004,local_card(920004),$now),'Late payload cannot re-enable an excluded hotel');
local_same($discoveryRow(920004),$prior,'Excluded hotel remains unchanged');

// HC-1 covers can be filled from blank or replace a regional placeholder. Both
// must survive a later text-only revision, migration and the next retained card.
foreach ([601=>false,602=>true,603=>false,604=>true] as $own=>$replace) {
    $tv=930000+($own-600);
    $c->discover([['id'=>$tv]],'user_search',$oldTime);
    if ($replace) $c->saveSource($tv,local_card($tv),$oldTime);
    $seed=['id'=>$tv,'name'=>'Reviewed fixture '.$tv,'primaryImage'=>$replace?'https://static.tourvisor.ru/hotel_pics/reg-400/40.jpg':null,'images'=>[]];
    $json=LocalTvCatalogV1::json($seed);
    $insertSource->execute([$own,'legacy_catalog',(string)$tv,'saved_catalog',$json,hash('sha256',$json),$oldTime,$oldTime]);
    $profile=AnyTourCanonicalCatalog::initialProfile($seed);
    $cover="https://fixture.example.test/$tv/reviewed.jpg";
    foreach ([2,3] as $rev) {
        $before=hash('sha256',LocalTvCatalogV1::json($profile));
        if ($rev===2) {
            $profile['primaryImage']=$cover; $profile['images']=[$cover];
            $ns='profile_enrichment:legacy_saved_v1'; $via='profile_fill_missing_v1';
            $proof=['cover_review'=>['replaceRegional'=>$replace],($replace?'fields_updated':'fields_filled')=>['images','primaryImage']];
        } else {
            $profile['description']='Imported text';
            $ns='profile_sync:retained_tv_v1'; $via='profile_sync_imported_v1';
            $proof=['fields_updated'=>['description']];
        }
        $bytes=LocalTvCatalogV1::json($profile);
        $json=LocalTvCatalogV1::json($proof+['schema_version'=>1,'canonical_hotel_id'=>$own,'accepted_local_hotel_id'=>$tv,
            'previous_profile_sha256'=>$before,'result_profile_sha256'=>hash('sha256',$bytes),'result_revision'=>$rev]);
        $insertSource->execute([$own,$ns,"$own:$rev",$via,$json,hash('sha256',$json),$oldTime,$oldTime]);
    }
    $insertOld->execute([$own,$bytes,hash('sha256',$bytes),3,1]);
    if ($own>=603) {
        $path=$replace?'primaryImage.url':'images.0';
        $override=[$path=>'https://fixture.example.test/manual.jpg'];
        if ($replace) {
            // A pre-guard child of the scalar cover can no longer be authored.
            $pdo->prepare('UPDATE local_tv_hotels SET manual_json=? WHERE id=?')->execute([LocalTvCatalogV1::json($override),$tv]);
        } else $c->setManualFields($tv,$override,(int)$discoveryRow($tv)['revision']);
        $prior=$discoveryRow($tv);
        $migration=$c->migrateLinks($now);
        local_same($migration['transferred'],0,'Nested media override blocks transfer');
        local_same($migration['issues'][$own],'conflicting_legacy_field:'.$path,'Report exact manual path');
        local_same($discoveryRow($tv),$prior,'No mutation of existing manual media');
        local_same($c->read([$own],true)['missingIds'],[$own],'No partial link on media conflict');
        continue;
    }
    local_same($c->migrateLinks($now)['transferred'],1,'Reviewed link migrated');
    $migrated=$c->read([$own],true)['items'][0];
    local_same([$migrated['primaryImage'],$migrated['images']],[$cover,[$cover]],'Review overrides pre-existing supplier gallery');
    $raw=LocalTvCatalogV1::json(local_card($tv));
    $cacheInsert->execute([$tv,$raw,hash('sha256',$raw),$now]);
    local_same($c->dailyRetained(3000)['httpRequests'],0,'Review survives offline refresh');
    $after=$c->read([$tv])['items'][0];
    local_same([$after['primaryImage'],$after['images']],[$cover,[$cover]],'Reviewed pair survives newer gallery');
    local_same($after['photoDetails'],[],'No captions or URLs from displaced photos');
    local_same($after['description'],'Описание отеля','Unreviewed text can still update');
    local_same($discoveryRow($tv)['source_json'],$raw,'Complete supplier facts retained privately');
    $c->migrateLinks($now);
    local_same($c->read([$tv])['items'][0],$after,'Repeat migration leaves reviewed content and revision unchanged');
    if ($replace) {
        $later='https://fixture.example.test/later.jpg';
        $c->setManualFields($tv,['images.0'=>$later],$after['revision']);
        $prior=$discoveryRow($tv);
        local_same($c->migrateLinks($now)['issues'][$own],'conflicting_legacy_field:images.0','Existing reviewed link still reports a nested gallery edit');
        local_same($discoveryRow($tv),$prior,'A conflict on an existing link never rewrites it');
        local_same($c->read([$own],true)['items'][0]['images'],[$later],'Subsequent editor choice stays visible');
        $pdo->exec("UPDATE local_tv_hotels SET manual_json='{}' WHERE id=$tv");
        $unprotected=$discoveryRow($tv);
        local_same($c->migrateLinks($now)['issues'][$own],'legacy_reviewed_media_unprotected','Detect pre-fix link without protection');
        local_same($discoveryRow($tv),$unprotected,'Old link requires explicit review before repair');
    }
}

// Ordinary editorial changes also become manual fields on migration, even without an HC-1 receipt.
$editor='https://fixture.example.test/editor.jpg';
$legacyPhoto='https://fixture.example.test/legacy.jpg';
foreach ([605=>'images.0',606=>'hotelInformation.services',607=>'images.0'] as $own=>$path) {
    $tv=940000+$own;
    $c->discover([['id'=>$tv]],'user_search',$now);
    $seed=['id'=>$tv,'name'=>'Edited fixture','images'=>[],'services'=>[]];
    $json=LocalTvCatalogV1::json($seed);
    $insertSource->execute([$own,'legacy_catalog',(string)$tv,'saved_catalog',$json,hash('sha256',$json),$now,$now]);
    $profile=AnyTourCanonicalCatalog::initialProfile($seed);
    if ($own===605) $profile['images']=[$legacyPhoto];
    else $profile['hotelInformation']['services']['child']='Edited legacy text';
    $json=LocalTvCatalogV1::json($profile);
    $insertOld->execute([$own,$json,hash('sha256',$json),2,1]);
    $c->setManualFields($tv,[$path=>$own===606?['child'=>'LOCAL text']:$editor],1);
    $prior=$discoveryRow($tv);
    $migration=$c->migrateLinks($now);
    if ($own!==607) {
        local_same($migration['issues'][$own],'conflicting_legacy_field:'.$path,'Reject either direction of a manual path overlap');
        local_same($discoveryRow($tv),$prior,'Conflicting ordinary transfer changes no bytes');
        local_same($c->read([$own],true)['missingIds'],[$own],'Conflicting ordinary transfer creates no link');
        continue;
    }
    local_same($migration['transferred'],1,'Unchanged imported images do not conflict with an edited photo');
    $item=$c->read([$own],true)['items'][0];
    local_same([$item['images'],$item['hotelInformation']['services']['child']],[[$editor],'Edited legacy text'],'Disjoint edits coexist');
    foreach ([['images'=>[$legacyPhoto]],['images.0'=>$editor],['images'=>[$legacyPhoto]]] as $edit) {
        $c->setManualFields($tv,$edit,$item['revision']);
        $item=$c->read([$own],true)['items'][0];
        local_same($item['images'],$edit['images']??[$editor],'Latest editor action wins across nested and whole gallery changes');
        $ordered=json_decode($discoveryRow($tv)['manual_json'],true,512,JSON_THROW_ON_ERROR);
        local_same(array_key_last($ordered),array_key_first($edit),'Last explicit override is applied last');
    }
    $prior=$discoveryRow($tv);
    local_same($c->migrateLinks($now)['transferred'],0,'Existing links are not transferred again');
    local_same($discoveryRow($tv),$prior,'Repeat preserves later editorial changes');
}

// A matching TV key and a valid payload hash do not resolve a contradictory country ID.
foreach ([608=>6,609=>4,610=>4] as $own=>$countryId) {
    $tv=940000+$own;
    $c->discover([['id'=>$tv,'country'=>['id'=>4]]],'user_search',$now);
    $seed=['id'=>$tv,'name'=>'Imported fixture','country'=>['id'=>$countryId,'name'=>'Same label'],'images'=>[]];
    $json=LocalTvCatalogV1::json($seed);
    $insertSource->execute([$own,'legacy_catalog',(string)$tv,'saved_catalog',$json,hash('sha256',$json),$now,$now]);
    $profile=AnyTourCanonicalCatalog::initialProfile($seed);
    if ($own===610) $profile['country']['id']=6;
    $profile['images']=[$legacyPhoto];
    $json=LocalTvCatalogV1::json($profile);
    $insertOld->execute([$own,$json,hash('sha256',$json),2,1]);
    $prior=$discoveryRow($tv);
    $migration=$c->migrateLinks($now);
    if ($own===609) {
        local_same($c->read([$own],true)['items'][0]['images'],[$legacyPhoto],'Matching country permits gallery transfer');
        continue;
    }
    local_same($migration['issues'][$own],'source_country_conflict','Reject a country change in the original seed or canonical profile');
    local_same($discoveryRow($tv),$prior,'No transfer on country conflict');
    local_same($c->read([$own],true)['missingIds'],[$own],'Country conflict creates no link');
}
$early='2020-01-01 00:00:00';
$foreignCard=static fn(int $id)=>array_replace(local_card($id,false),['name'=>'Other hotel','country'=>['id'=>6,'name'=>'Elsewhere']]);
foreach ([940101,940102] as $id) {
    $c->discover([['id'=>$id]],'user_search',$early);
    $c->saveSource($id,local_card($id,false),$oldTime);
    $c->setManualFields($id,['primaryImage'=>$editor,'images'=>[$editor]],2);
    $card=$id===940101?$foreignCard($id):['id'=>$id,'name'=>'Renamed hotel','country'=>['id'=>'4','name'=>'Different label']];
    $raw=LocalTvCatalogV1::json($card);
    $cacheInsert->execute([$id,$raw,hash('sha256',$raw),$now]);
}
$prior=$discoveryRow(940101);
$report=$c->dailyRetained(2);
local_same($report['skipped'],[940101=>'source_country_conflict'],'Retained country conflict is reported');
local_same([$report['filled'],$report['retainedSource'],$report['httpRequests']],[1,1,0],'Only the compatible retained card was saved');
local_same($discoveryRow(940101),$prior,'Conflicting refresh preserves profile, evidence, revision and state');
local_same($c->dailyRetained(1)['skipped'],[940101=>'source_country_conflict'],'Repeated conflicting cache remains held');
local_same($discoveryRow(940101),$prior,'Repeat requires no error state write');
foreach ([['id'=>6.0],['id'=>'06'],['id'=>0],['id'=>true],['id'=>[6]],'Elsewhere',[6]] as $country) {
    $bad=$foreignCard(940101);
    $bad['country']=$country;
    try { $c->saveSource(940101,$bad,$now); throw new RuntimeException('Malformed country was merged'); }
    catch (DomainException $e) { local_same($e->getMessage(),'source_country_conflict','Malformed country must be held'); }
    local_same($discoveryRow(940101),$prior,'Malformed country cannot erase an established identity');
}
local_same($c->read([940102])['items'][0]['name'],'Renamed hotel','Same country ID permits renaming');
$c->saveSource(940102,['id'=>940102,'name'=>'Sparse update'],'2026-10-11 00:00:00');
local_same($c->read([940102])['items'][0]['country']['id'],'4','An absent country does not conflict with or erase the existing one');
$c->saveSource(940102,['id'=>940102,'name'=>'Sparse country','country'=>['id'=>null]],'2026-10-12 00:00:00');
local_same($c->read([940102])['items'][0]['country']['id'],'4','Null ID is absent, not a country change');

$c->discover([['id'=>940103,'country'=>['id'=>4]],['id'=>940104]],'user_search',$early);
$c->setManualFields(940104,['country.id'=>'4','images'=>[$editor]],1);
$raw=LocalTvCatalogV1::json($foreignCard(940103));
$cacheInsert->execute([940103,$raw,hash('sha256',$raw),$now]);
$beforeDaily=[$discoveryRow(940103),$discoveryRow(940104)];
$report=$c->daily($foreignCard,2,1,$now);
local_same($report['errors'],[940103=>'source_country_conflict',940104=>'source_country_conflict'],'Daily checks both discovery and manual country IDs');
local_same([$report['httpRequests'],$report['filled'],$report['retainedSource'],$report['fetchedSource']],[1,0,0,0],'Count the synthetic fetch only, no conflicting fills');
local_same([$discoveryRow(940103),$discoveryRow(940104)],$beforeDaily,'Country conflicts never schedule a retry or mutate the row');

$c->discover([['id'=>940105,'country'=>['id'=>4]]],'user_search','2019-01-01 00:00:00');
$raw=LocalTvCatalogV1::json(local_card(940105,false));
$cacheInsert->execute([940105,$raw,hash('sha256',$raw),$now]);
$fault->loseCommit=true;
try { $faultCatalogue->dailyRetained(1); throw new RuntimeException('Lost retained ACK was hidden'); }
catch (RuntimeException $e) { local_same($e->getMessage(),'source_commit_unknown','An uncertain commit is never a skipped conflict'); }
local_same($discoveryRow(940105)['state'],'ready','Unknown outcome is checked by reading the saved row');

// A generic product is terminal. Neither a repeat observation nor a cached
// or fetched product from another country can complete the observed hotel.
$product=static fn(int $id,mixed $country=4)=>['id'=>$id,'name'=>'Fortuna 4*','country'=>['id'=>$country]];
$c->discover([['id'=>950001,'country'=>['id'=>4]],['id'=>950002,'country'=>['id'=>4]]],
    'user_search','2018-01-01 00:00:00');
$c->fail(950001,'earlier failure',$oldTime);
$prior=$discoveryRow(950001);
$prior['last_seen_at']=$now;
local_same($c->discover([$product(950001,6),$product(950003)],'scheduled_monitor',$now),1,
    'A conflicting product does not prevent registration of the next result');
local_same($discoveryRow(950001),$prior,'Repeat observation can update only the clock on a conflicting product');
local_same($discoveryRow(950003)['state'],'generic','Independent product completed');
$beforeProducts=[$prior,$discoveryRow(950002)];
$raw=LocalTvCatalogV1::json([$product(950001,6)]);
$cacheInsert->execute([950001,$raw,hash('sha256',$raw),$now]);
$report=$c->dailyRetained(1);
local_same($report['skipped'],[950001=>'source_country_conflict'],'Wrapped cached product uses the original country');
local_same([$report['filled'],$report['retainedSource'],$report['httpRequests'],$report['genericProducts']],
    [0,0,0,[]],'Refused retained product does not count as a fill or trigger HTTP');
$report=$c->daily(static fn(int $id)=>$product($id,'04'),2,1,$now);
local_same($report['errors'],[950001=>'source_country_conflict',950002=>'source_country_conflict'],
    'Daily checks both a cached product and a malformed country ID before normalization');
local_same([$report['httpRequests'],$report['filled'],$report['retainedSource'],$report['fetchedSource'],$report['genericProducts']],
    [1,0,0,0,[]],'Only the attempted synthetic request is counted');
local_same([$discoveryRow(950001),$discoveryRow(950002)],$beforeProducts,'Product conflicts preserve retry state and all evidence');
$c->discover([$product(950001,'4'),$product(950002)],'hot_tours',$now);
local_same([$discoveryRow(950001)['state'],$discoveryRow(950002)['state']],['generic','generic'],
    'A later product matching the original country remains eligible');

foreach (['loseCommit'=>'generic_commit_unknown','loseReadback'=>'generic_post_commit_readback_unknown'] as $faultMode=>$reason) {
    $id=$faultMode==='loseCommit'?950004:950005;
    $c->discover([['id'=>$id,'country'=>['id'=>4]]],'user_search','2018-01-01 00:00:00');
    $fault->$faultMode=true;
    try { $faultCatalogue->daily($product,1,1,$now); throw new RuntimeException('Generic uncertainty was hidden'); }
    catch (RuntimeException $e) { local_same($e->getMessage(),$reason,'Generic uncertainty must stop collection'); }
    local_same($fault->retryWrites,0,'No failure update after an uncertain generic write');
    local_same($discoveryRow($id)['state'],'generic','Verify committed product independently without replay');
}
$c->discover([['id'=>950006,'country'=>['id'=>4]]],'user_search','2018-01-01 00:00:00');
$raw=LocalTvCatalogV1::json($product(950006));
$cacheInsert->execute([950006,$raw,hash('sha256',$raw),$now]);
$fault->loseCommit=true;
try { $faultCatalogue->dailyRetained(1); throw new RuntimeException('Retained generic uncertainty was hidden'); }
catch (RuntimeException $e) { local_same($e->getMessage(),'generic_commit_unknown','Retained uncertainty is not a skipped product'); }
$fault->loseReadback=true;
try { $faultCatalogue->discover([$product(950007)],'user_search',$now); throw new RuntimeException('Discovery uncertainty was hidden'); }
catch (RuntimeException $e) { local_same($e->getMessage(),'generic_post_commit_readback_unknown','Discovery stops on lost readback'); }
local_same([$discoveryRow(950006)['state'],$discoveryRow(950007)['state']],['generic','generic'],
    'Independent readback confirms both uncertain products');

// The payload ID and checksum can both be correct while the photo belongs to another hotel.
$mediaRoot='https://static.tourvisor.ru/hotel_pics/';
$right=$mediaRoot.'main400/960001.jpg';
$wrong=$mediaRoot.'main400/960002.jpg';
$regionPhoto=$mediaRoot.'reg-400/6.jpg';
$galleryPhoto=$mediaRoot.'verybig/1/fixture-960002.jpg';
$mediaCard=['id'=>960001,'name'=>'Photo fixture','country'=>['id'=>4]];
$c->discover([$mediaCard],'user_search','2015-01-01 00:00:00');
$c->saveSource(960001,$mediaCard+['images'=>[['src'=>$right,'caption'=>'Original']]],$oldTime);
$badMedia=$mediaCard+['primaryImage'=>$wrong,'images'=>[$wrong,['url'=>$wrong,'caption'=>'Wrong'],
    ['src'=>$wrong.'?v=1'], $regionPhoto],'common'=>['description'=>'New text']];
$raw=LocalTvCatalogV1::json($badMedia);
$cacheInsert->execute([960001,$raw,hash('sha256',$raw),$now]);
$refresh=$c->dailyRetained(1);
local_same([$refresh['filled'],$refresh['httpRequests']],[1,0],'Import retained text without an HTTP request');
$media=$c->read([960001])['items'][0];
local_same([$media['primaryImage'],$media['images'],$media['photoDetails'],$media['description']],
    [$right,[$right],[['url'=>$right,'caption'=>'Original']],'New text'],'A foreign image cannot replace a saved gallery');
local_same(array_values(array_intersect(['primaryImage','images'],$media['sourceAbsent'])),['primaryImage','images'],'No usable photos in this source');
$saved=$discoveryRow(960001);
local_same([$saved['source_json'],$saved['source_sha256']],[$raw,hash('sha256',$raw)],'Keep original unfiltered source and proof');
local_same($c->saveSource(960001,$badMedia,$now)['changed'],false,'Exact repeat keeps the revision');
local_same($discoveryRow(960001),$saved,'Repeat leaves stored data intact');
$mixed=LocalTvCatalogV1::normalize($mediaCard+['picturelink'=>$wrong,'images'=>[
    '//STATIC.TOURVISOR.RU/hotel_pics/main400/960002.jpg#view',
    $mediaRoot.'main400/%3960002.jpg',$regionPhoto,$galleryPhoto,
    ['url'=>$right,'caption'=>'Correct'],$right,$right.'#view','https://fixture.example.test/hotel_pics/main400/960002.jpg']],960001)['content'];
local_same($mixed['images'],[$galleryPhoto,$right,'https://fixture.example.test/hotel_pics/main400/960002.jpg'],
    'Only the supplier cover filename denotes a hotel ID, preserve gallery order and remove duplicates');
local_same([$mixed['primaryImage'],array_column($mixed['photoDetails'],'url')],[$galleryPhoto,$mixed['images']],'Keep only captions for visible photos');
$fallback=LocalTvCatalogV1::normalize($mediaCard+['primaryImage'=>$wrong,'picturelink'=>$right,
    'images'=>[['url'=>$regionPhoto,'src'=>$galleryPhoto]]],960001)['content'];
local_same([$fallback['primaryImage'],$fallback['images']],[$right,[$right,$galleryPhoto]],'Validate each alternative before selecting the photo');
foreach ([['images',[$right,$wrong]],['images.0',$regionPhoto],['primaryImage',$wrong],
    ['primaryImage',[$right]],['images.0',[$right]],['images.0.url',$right],['primaryImage.url',$right],
    ['images',$right],['images',[$mediaRoot.'reg-400%2F6.jpg']],['images',[$mediaRoot.'verybig/../main400/960002.jpg']]] as [$path,$value]) {
    try { $c->setManualFields(960001,['name'=>'Do not save',$path=>$value],(int)$saved['revision']);
        throw new RuntimeException('Invalid override accepted'); }
    catch (DomainException $e) { local_same($e->getMessage(),'invalid_hotel_photo','Reject the conflicting photo'); }
    local_same($discoveryRow(960001),$saved,'Invalid manual gallery cannot hide a valid cover or partially edit text');
}

// An older cached product must not classify the new, concrete response on a retry.
$c->discover([['id'=>960003]],'scheduled_monitor','2014-01-01 00:00:00');
$c->saveSource(960003,local_card(960003,false),$oldTime);
$c->fail(960003,'earlier failure',$oldTime);
$raw=LocalTvCatalogV1::json($product(960003));
$cacheInsert->execute([960003,$raw,hash('sha256',$raw),'2026-10-07 01:00:00']);
$retry=$c->daily(static fn(int $id)=>local_card($id),1,1,$now);
local_same([$retry['filled'],$retry['fetchedSource'],$retry['errors'],$discoveryRow(960003)['state']],
    [1,1,[],'ready'],'Ignore a stale generic marker when the new response describes a hotel');
$c->discover([['id'=>960004,'country'=>['id'=>4]]],'user_search','2013-01-01 00:00:00');
$raw=LocalTvCatalogV1::json($product(960004));
$cacheInsert->execute([960004,$raw,hash('sha256',$raw),$now]);
$pdo->exec("UPDATE catalog_hotel_details SET status='not_found' WHERE hotel_id=960004");
$prior=$discoveryRow(960004);
$report=$c->daily($product,1,0,$now);
local_same([$report['budgetDeferred'],$report['filled'],$report['httpRequests']],[1,0,0],'Failed cache entry is not current evidence');
local_same($discoveryRow(960004),$prior,'No terminal product from stale bytes after not_found');
$c->setManualFields(960004,['name'=>'Protected concrete hotel'],1);
$prior=$discoveryRow(960004);
$fault->loseCommit=true;
try { $faultCatalogue->daily($product,1,1,$now); throw new RuntimeException('Lost protected read ACK was hidden'); }
catch (RuntimeException $e) { local_same($e->getMessage(),'generic_commit_unknown','Surface an uncertain protected commit'); }
local_same([$fault->retryWrites,$discoveryRow(960004)],[0,$prior],'No damage after losing a protected commit acknowledgement');

// The old local ID also happens to be the wrong photo ID. Only the accepted TV ID counts.
$seed=['id'=>960001,'name'=>'Photo fixture'];
$json=LocalTvCatalogV1::json($seed);
$insertSource->execute([960002,'legacy_catalog','960001','saved_catalog',$json,hash('sha256',$json),$now,$now]);
$profile=AnyTourCanonicalCatalog::initialProfile($seed);
$json=LocalTvCatalogV1::json(array_replace($profile,['images'=>[$wrong]]));
$insertOld->execute([960002,$json,hash('sha256',$json),1,1]);
local_same($c->migrateLinks($now)['issues'][960002],'invalid_hotel_photo','Hold a conflicting legacy gallery');
local_same($c->read([960002],true)['missingIds'],[960002],'No partial link on a held media edit');
local_same($discoveryRow(960001),$saved,'Rejected migration leaves the hotel intact');
$json=LocalTvCatalogV1::json($profile);
$pdo->prepare('UPDATE anytour_hotels SET profile_json=?,profile_sha256=? WHERE id=960002')->execute([$json,hash('sha256',$json)]);
local_same($c->migrateLinks($now)['transferred'],1,'Clean profile may be linked');
$oldGallery=['primaryImage'=>$wrong,'images'=>[$wrong,$regionPhoto,$right,$right.'#other'],
    'photoDetails'=>[['url'=>$wrong,'caption'=>'Wrong'],['url'=>$right.'#view','caption'=>'Right'],['url'=>$right,'caption'=>'Duplicate']]];
$pdo->prepare('UPDATE local_tv_hotels SET manual_json=? WHERE id=960001')->execute([LocalTvCatalogV1::json($oldGallery)]);
$beforeRead=$discoveryRow(960001);

$coverOnly=['id'=>960005,'name'=>'Detailed gallery','picturelink'=>$mediaRoot.'main400/960005.jpg'];
$c->discover([$coverOnly],'hot_tours',$oldTime);
$c->saveSource(960005,$coverOnly+['images'=>[['src'=>$galleryPhoto,'caption'=>'Lobby'],$editor]],$oldTime);
$c->saveSource(960005,$coverOnly,$now);
$preserved=$c->read([960005])['items'][0];
local_same($preserved['images'],[$coverOnly['picturelink'],$galleryPhoto,$editor],'Repeating only the cover preserves all gallery photos');
local_same($preserved['photoDetails'][1]['caption'],'Lobby','Repeated cover retains the gallery captions');
$c->saveSource(960005,$coverOnly+['images'=>[$editor]],'2026-10-11 00:00:00');
local_same($c->read([960005])['items'][0]['images'],[$coverOnly['picturelink'],$editor],'An explicit replacement gallery still takes effect');

// Additional actual DB/API snapshots match the fictional LIVE fixture's old501 -> TV101.
if(getenv('LOCAL_TV_TEST_EXPORT')){
    $c->discover([['id'=>101]],'user_search',$now);
    $browserSeed=['id'=>101,'name'=>'Synthetic LOCAL browser fixture','description'=>'Saved fixture'];
    $browserProfile=AnyTourCanonicalCatalog::initialProfile($browserSeed);
    $json=LocalTvCatalogV1::json($browserProfile);$insertOld->execute([501,$json,hash('sha256',$json),1,1]);
    $json=LocalTvCatalogV1::json($browserSeed);$insertSource->execute([501,'legacy_catalog','101','saved_catalog',$json,hash('sha256',$json),$now,$now]);
    $c->migrateLinks($now);$c->saveSource(101,local_card(101),$now);
    $c->setManualFields(101,['description'=>'LOCAL версия 1: ручное описание отеля'],$c->read([101])['items'][0]['revision']);
}

// One admitted retained source, preserving the editor's five photos and the older observation.
$c->discover([['id'=>970001,'country'=>['id'=>4]]],'user_search',$oldTime);
$photos=array_map(static fn($n)=>$mediaRoot.'verybig/1/970001-'.$n.'.jpg',range(1,10));
$approved=[$photos[0],$photos[2],$photos[5],$photos[9],$photos[8]];
$c->setManualFields(970001,['primaryImage'=>$approved[0],'images'=>$approved],1);
$pending=$discoveryRow(970001);
$retained=local_card(970001);
$retained['images']=array_map(static fn($url)=>['url'=>$url,'caption'=>'Fixture'],$photos);
$retained['primaryImage']=$photos[1];
$allow=static fn(PDO $db,array $before,?array $updated): bool=>true;
foreach ([[],[$retained,local_card(970002)],local_card(970002),array_replace($retained,['country'=>['id'=>6]])] as $invalid) {
    local_bad(static fn()=>$c->saveVerifiedSource(970001,$invalid,$now,$allow),'Require a single matching source');
    local_same($discoveryRow(970001),$pending,'No change after rejecting an invalid source');
}
foreach (["state='retry'","source_sha256='".str_repeat('a',64)."'","content_json='{\"name\":\"old\"}'"] as $stale) {
    $pdo->exec("UPDATE local_tv_hotels SET $stale WHERE id=970001");
    $changedRow=$discoveryRow(970001);
    local_bad(static fn()=>$c->saveVerifiedSource(970001,$retained,$now,$allow),'Only untouched source slots are eligible');
    local_same($discoveryRow(970001),$changedRow,'A prior source or different state is never replaced');
    $pdo->exec("UPDATE local_tv_hotels SET state='pending',source_sha256=NULL,content_json='{}' WHERE id=970001");
}
foreach (['before','truthy','before_drift','after','throw','after_drift'] as $case) {
    $calls=[];
    $deny=static function(PDO $db,array $before,?array $updated) use ($case,&$calls) {
        $stage=$updated===null?'before':'after';
        $calls[]=$stage;
        if ($case===$stage) return false;
        if ($case==='truthy') return 1;
        if ($case==='throw' && $updated!==null) throw new DomainException('fixture_rejected');
        if ($case===$stage.'_drift') $db->exec("UPDATE local_tv_hotels SET manual_json='{}' WHERE id=970001");
        return true;
    };
    local_bad(static fn()=>$c->saveVerifiedSource(970001,$retained,$now,$deny),'Guard must return exactly true without drift');
    local_same($calls,in_array($case,['before','truthy','before_drift'],true)?['before']:['before','after'],'Reject at the correct stage');
    local_need(!$pdo->inTransaction(),'A rejected import releases the transaction');
    local_same($discoveryRow(970001),$pending,'Rejecting the import rolls back the full row including manual edits');
}
$calls=[];
$verify=static function(PDO $db,array $before,?array $updated) use ($pdo,$pending,$discoveryRow,&$calls): bool {
    local_need($db===$pdo && $db->inTransaction(),'Both checks share the locked transaction');
    local_same($before,$pending,'Both checks receive the original complete row');
    local_same($updated??$before,$discoveryRow(970001),'Guard sees the complete stored row at each stage');
    $calls[]=$updated['state']??$before['state'];
    return true;
};
$result=$c->saveVerifiedSource(970001,$retained,$now,$verify);
local_same([$calls,$result['changed'],$result['revision']],[['pending','ready'],true,3],'One admitted import and one revision');
$verified=$discoveryRow(970001);
$raw=LocalTvCatalogV1::json($retained);
$projection=LocalTvCatalogV1::initialSourceValues(970001,$retained);
local_same($projection,['content_json'=>$verified['content_json'],'source_absent_json'=>$verified['source_absent_json']],
    'A fresh verified row can be reconstructed without a write');
local_bad(static fn()=>LocalTvCatalogV1::initialSourceValues(970001,[$retained]),'The projection also requires one object');
local_same([$verified['source_json'],$verified['source_sha256'],$verified['source_fetched_at'],$verified['manual_json']],
    [$raw,hash('sha256',$raw),$now,$pending['manual_json']],'Keep original source, acquisition time and exact manual JSON');
$view=$c->read([970001])['items'][0];
local_same([$view['contentState'],$view['detailsAvailable'],$view['primaryImage'],$view['images'],count($view['photoDetails'])],
    ['ready',true,$approved[0],$approved,5],'Only the five reviewed photos remain visible in manual order');
local_bad(static fn()=>$c->saveVerifiedSource(970001,$retained,$now,$allow),'A ready row cannot be imported again');
local_same($discoveryRow(970001),$verified,'A repeated import leaves the full ready row untouched');
foreach ([970002=>['loseCommit','source_commit_unknown'],970003=>['falseCommit','source_commit_unknown'],
          970004=>['loseVerifiedReadback','post_commit_readback_unknown']] as $id=>[$faultMode,$message]) {
    $c->discover([['id'=>$id]],'user_search',$oldTime);
    $fault->$faultMode=true;
    try { $faultCatalogue->saveVerifiedSource($id,['id'=>$id,'name'=>'Fixture'],$now,$allow);
        throw new RuntimeException('Unknown verified import outcome was hidden'); }
    catch (RuntimeException $e) { local_same($e->getMessage(),$message,'Report an unknown outcome without retrying'); }
    local_same([$fault->retryWrites,$discoveryRow($id)['state']],[0,'ready'],'No retry write after an uncertain import');
}

// Real local HTTP endpoint against the same saved fixture, including namespace/isolation guards.
$public=$root.'/public';$data=$public.'/_preview/search3-next-candidate/data';mkdir($data,0700,true);
foreach(['db-v1.php','hotel-details-v1.php','local-tv-catalog-v1.php','local-tv-catalog-read-v1.php']as $file)copy(__DIR__.'/../v2/data/'.$file,$data.'/'.$file);
mkdir($public.'/data');copy($data.'/local-tv-catalog-read-v1.php',$public.'/data/local-tv-catalog-read-v1.php');
foreach(['db-v1.php','hotel-details-v1.php','local-tv-catalog-v1.php']as $file)copy($data.'/'.$file,$public.'/data/'.$file);
$socket=stream_socket_server('tcp://127.0.0.1:0',$errno,$error);$address=stream_socket_get_name($socket,false);fclose($socket);
$env=array_merge(getenv(),['ANYTOUR_DATA_DSN'=>$dsn,'ANYTOUR_DATA_DB_USER'=>$native?'root':'fixture',
    'ANYTOUR_DATA_DB_PASSWORD'=>$native?(getenv('LOCAL_TV_TEST_PASSWORD')?:''):'']);
$server=proc_open([PHP_BINARY,'-S',$address,'-t',$public],[0=>['file','/dev/null','r'],1=>['file',$root.'/http.log','a'],2=>['file',$root.'/http.log','a']],$pipes,$root,$env);
try {
    for($i=0;$i<50;$i++){if($connection=@stream_socket_client('tcp://'.$address,$errno,$error,.1)){fclose($connection);break;}usleep(20000);}
    $request=static function(string $query,string $method='GET',string $path='/_preview/search3-next-candidate/data/local-tv-catalog-read-v1.php')use($address):array{
        $body=file_get_contents('http://'.$address.$path.'?'.$query,false,stream_context_create(['http'=>['method'=>$method,'ignore_errors'=>true,'timeout'=>5]]));
        preg_match('/\s(\d{3})\s/',$http_response_header[0],$status);return[(int)$status[1],json_decode($body,true),implode("\n",$http_response_header)];
    };
    [$status,$body,$headers]=$request('tourvisorHotelIds[]=700001');local_same($status,200,'Real content HTTP read succeeds');
    local_same($body['items'][0],$c->read([700001])['items'][0],'SQL and API projection parity');
    foreach (['oldLocalHotelIds[]=960002','tourvisorHotelIds[]=960001'] as $query) {
        [$status,$oldBody]=$request($query);
        local_same($status,200,'Read a pre-guard profile');
        $visible=$oldBody['items'][0];
        local_same([$visible['id'],$visible['primaryImage'],$visible['images'],$visible['photoDetails']],
            [960001,$right,[$right],[['url'=>$right,'caption'=>'Right']]],'HTTP projects only the correct TV cover and caption');
    }
    local_same($discoveryRow(960001),$beforeRead,'The reader never rewrites an existing record');
    [$status,$reviewedBody]=$request('oldLocalHotelIds[]=601');
    local_same($status,200,'Reviewed profile can be read via its existing local link');
    $publicCover=$reviewedBody['items'][0];
    local_same([$publicCover['primaryImage'],$publicCover['images'],$publicCover['photoDetails']],
        ['https://fixture.example.test/930001/reviewed.jpg',['https://fixture.example.test/930001/reviewed.jpg'],[]],
        'HTTP presents only reviewed media after retained refresh');
    [$status,$genericBody]=$request('tourvisorHotelIds[]=900002');local_same($status,200,'Generic product HTTP read succeeds');
    local_same($genericBody['items'][0],$retainedGeneric,'Generic product SQL and API projection parity');
    local_need(str_contains($headers,'no-store'),'Reopening must reread current content without paid search');
    local_same($request('oldLocalHotelIds[]=50')[1]['items'][0]['id'],700001,'Actual API resolves old ID explicitly');
    local_same($request('tourvisorHotelIds[]=50')[1]['missingIds'],[50],'TV namespace never guesses old ID');
    foreach(['','tourvisorHotelIds[]=700001&oldLocalHotelIds[]=50','tourvisorHotelIds[]=bad','tourvisorHotelIds=700001']as $query)local_same($request($query)[0],400,'Ambiguous/malformed API namespace rejected');
    local_same($request('tourvisorHotelIds[]=700001','POST')[0],405,'API cannot be used as writer');
    local_same($request('tourvisorHotelIds[]=700001','GET','/data/local-tv-catalog-read-v1.php')[0],403,'Main public site reader is isolated');
    if(getenv('LOCAL_TV_TEST_EXPORT')){
        file_put_contents(getenv('LOCAL_TV_TEST_EXPORT'),LocalTvCatalogV1::json($request('oldLocalHotelIds[]=501')[1]));
        $c->setManualFields(101,['description'=>'LOCAL версия 2: новое ручное описание без повторного поиска'],$c->read([101])['items'][0]['revision']);
        file_put_contents(getenv('LOCAL_TV_TEST_EXPORT').'.updated',LocalTvCatalogV1::json($request('oldLocalHotelIds[]=501')[1]));
    }
}finally{if(is_resource($server)){proc_terminate($server);proc_close($server);}}
if ($native) {
    // Keep observer doubles and temporary MySQL tables out of the parent connection.
    $env=$cliEnv;
    $env['ANYTOUR_LOCAL_TV_CATALOG_ENABLED']='0';
    foreach (['local-tv-price-observer-test.php'=>'LOCAL_PRICE_OBSERVER_OK ', 'local-tv-media-mysql.php'=>'LOCAL_MEDIA_MYSQL_OK'] as $file=>$receipt) {
        $test=proc_open([PHP_BINARY,__DIR__.'/'.$file],
            [0=>['file','/dev/null','r'],1=>['pipe','w'],2=>STDERR],$pipes,null,$env);
        $result=stream_get_contents($pipes[1]); fclose($pipes[1]);
        local_need(proc_close($test)===0 && str_starts_with($result,$receipt),$file.' failed: '.$result);
        echo $result;
    }
}
echo 'LOCAL_TV_CATALOG_OK checks='.$checks.' database='.($native?'NATIVE_MYSQL':'REAL_SQLITE').' http=REAL_LOCAL supplier_calls=0 production_writes=0' . "\n";
