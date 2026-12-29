<?php
/** Offline only. Exercise the one-shot loop with a counting replacement for the paid call. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli' || $argc !== 2) throw new RuntimeException('Expected LOCAL source root');
require $argv[1].'/v2/data/tourvisor-client-v1.php';
require $argv[1].'/v2/data/hotel-details-v1.php';
require __DIR__.'/../scripts/catalog/anytour_cover3_native.php';

function nativeCheck(bool $ok): void
{
    if (!$ok) throw new LogicException('Native evidence assertion failed at '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
    ++$GLOBALS['checked'];
}

function expectNativeStop(callable $fn): void
{
    try { $fn(); }
    catch (RuntimeException $e) {
        nativeCheck(in_array($e->getMessage(),['cover3_native_guard','cover3_native_unknown'],true));
        return;
    }
    throw new LogicException('Expected acquisition to stop');
}

$checked = 0;
umask(0077);
putenv('TOURVISOR_JWT=offline-credential');
putenv('TOURVISOR_HTTP_MAX_ATTEMPTS=1');
$root = realpath(sys_get_temp_dir()).'/anytour-cover3-'.bin2hex(random_bytes(12));
nativeCheck(mkdir($root,0700));
$slots = [];
$slot = static function() use (&$slots,$root): string {
    $dir = $root.'/'.count($slots);
    nativeCheck(mkdir($dir,0700));
    $slots[] = $dir;
    return $dir;
};
$roster = [151784,162300,151010];
$batch = new ReflectionMethod(AnyTourCover3Native::class,'batch');
$calls = [];
$times = [];
$run = static function(string $dir, array $ids, array $responses) use ($batch,&$calls,&$times): array {
    $GLOBALS['__anytour_tv_http_attempt_count'] = 0;
    $calls = $times = [];
    return $batch->invoke(null,$dir,$ids,static function(int $id) use ($dir,$responses,&$calls,&$times): array {
        $times[] = hrtime(true);
        $marker = json_decode(file_get_contents("$dir/$id-started.json"),true,8,JSON_THROW_ON_ERROR);
        nativeCheck($marker['id'] === $id && $marker['attempt'] === count($calls)+1
            && !in_array($id,$calls,true) && count($calls)<3 && isset($responses[$id]));
        $calls[] = $id;
        ++$GLOBALS['__anytour_tv_http_attempt_count'];
        $result = $responses[$id];
        if ($result instanceof Throwable) throw $result;
        return $result;
    });
};

try {
    $cdn = 'https://static.tourvisor.ru/hotel_pics/';
    $url = $cdn.'verybig/1/fantazia-royal-123.jpg';
    $royal = ['id'=>'151784','name'=>'Fantazia Royal Resort Marsa Alam','category'=>5,
        'country'=>['id'=>'1','name'=>'Египет'],'region'=>['id'=>11,'countryId'=>1,'name'=>'Марса Алам'],
        'common'=>['description'=>'PRIVATE','latitude'=>0,'longitude'=>0],
        'images'=>[$cdn.'reg-400/11.jpg',$cdn.'main400/438.jpg',$cdn.'verybig/1/shores-fantazia-77079334.jpg',
                   $cdn.'verybig/1/fantazia-77079334.jpg',$cdn.'verybig/2/other-77.jpg',
                   'http://static.tourvisor.ru/hotel_pics/verybig/1/77.jpg','https://fixture.test/private.jpg',
                   str_replace('static.','user@static.',$url),str_replace('.ru/','.ru.example.test/',$url),
                   $url.'?sig=PRIVATE',$url.'#fragment',$url.' ',$cdn.'verybig/1/..%252F%252fPRIVATE.jpg',
                   $cdn.'verybig/1/../PRIVATE.jpg',$cdn.'verybig/1/%2e%2e%2FPRIVATE.jpg',
                   ['url'=>substr($url,6),'caption'=>'PRIVATE'],$url,['src'=>$url]]];
    $queen = ['id'=>162300,'name'=>'QUEEN SHARM RESORT','country'=>['id'=>1],'region'=>['id'=>6],
        'picturelink'=>$cdn.'main400/162300.jpg',
        'images'=>[$cdn.'verybig/1/queen-sharm-resort-view-102510326.jpg']];
    $ananea = ['id'=>151010,'name'=>'ANANEA HURGHADA RESORT','country'=>['id'=>1],'region'=>['id'=>5]];
    $dir = $slot();
    $data = $run($dir,$roster,[151784=>[$royal],162300=>$queen,151010=>$ananea]);
    nativeCheck($data['stop'] === null && $data['attempted'] === 3 && $calls === $roster);
    nativeCheck($times[1]-$times[0] >= 590_000_000 && $times[2]-$times[1] >= 590_000_000);
    nativeCheck(array_column($data['rows'],'outcome') === ['verified','verified','no_media']);
    nativeCheck(array_column($data['rows'],'photos') === [[$url],[$queen['picturelink']],[]]);
    nativeCheck(array_column($data['rows'],'regionId') === [11,6,5]);
    foreach ($data['rows'] as $i=>$row) {
        $id = $roster[$i];
        $hotel = [$royal,$queen,$ananea][$i];
        $raw = json_encode($hotel,JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        nativeCheck($row['id']===$id && $row['attempted'] && $row['countryId']===1 && is_int($row['observedAt']));
        nativeCheck($row['nameSha256']===hash('sha256',strtoupper($hotel['name']))
            && $row['rawSha256']===hash('sha256',$raw) && file_get_contents("$dir/$id-response.json")===$raw."\n");
        foreach (['started','response','result'] as $type) nativeCheck((fileperms("$dir/$id-$type.json") & 0777)===0600);
        nativeCheck(json_decode(file_get_contents("$dir/$id-result.json"),true,8,JSON_THROW_ON_ERROR)===$row);
    }
    nativeCheck(!preg_match('/PRIVATE|offline-credential|RESORT|signature|description|caption|Марса/u',
        json_encode($data,JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)));
    expectNativeStop(fn()=>$run($dir,$roster,[]));
    nativeCheck(!$calls);
    $stale = $slot();
    symlink($stale.'/missing',$stale.'/151010-response.json');
    expectNativeStop(fn()=>$run($stale,[151784],[]));
    nativeCheck(!$calls);
    foreach ([[151784,151784],[162300,151784],[438],['151784'],[1=>151784]] as $ids) {
        expectNativeStop(fn()=>$run($slot(),$ids,[]));
        nativeCheck(!$calls);
    }
    nativeCheck($run($slot(),[],[])===['attempted'=>0,'stop'=>null,'rows'=>[]]);
    putenv('TOURVISOR_HTTP_MAX_ATTEMPTS=2');
    expectNativeStop(fn()=>$run($slot(),[151784],[]));
    putenv('TOURVISOR_HTTP_MAX_ATTEMPTS=1');
    expectNativeStop(fn()=>$batch->invoke(null,$slot(),[151784],static fn()=>[]));
    $dir = $slot();
    expectNativeStop(fn()=>$run($dir,$roster,[151784=>new RuntimeException('PRIVATE')]));
    nativeCheck($calls===[151784] && is_file("$dir/151784-started.json") && !file_exists("$dir/151784-result.json"));
    expectNativeStop(fn()=>$run($dir,$roster,[]));
    nativeCheck(!$calls);
    foreach ([[],[$royal,$queen],['id'=>438]+$royal,['id'=>151784.0]+$royal,
              ['name'=>'FORTUNA']+$royal,['name'=>'FANTAZIA RESORT']+$royal,
              ['region'=>null]+$royal,['country'=>['id'=>true]]+$royal,['region'=>['id'=>6]]+$royal,
              ['countryId'=>2]+$royal,['region'=>['id'=>11,'countryId'=>2]]+$royal,
              ['subRegion'=>['regionId'=>6]]+$royal,['category'=>4]+$royal,
              ['common'=>['latitude'=>5.9,'longitude'=>99.7]]+$royal,
              ['token'=>'PRIVATE']+$royal,['images'=>['offline-credential']]+$royal,
              ['common'=>['description'=>str_repeat('x',1048576)]]+$royal] as $body) {
        $dir = $slot();
        $r = $run($dir,[151784],[151784=>$body])['rows'][0];
        nativeCheck($r['outcome']==='identity_hold' && !$r['photos'] && $calls===[151784]);
        nativeCheck(($r['rawSha256']!==null)===is_file("$dir/151784-response.json"));
        if (isset($body['token']) || ($body['images'][0] ?? null)==='offline-credential') nativeCheck(!$r['rawSha256']);
    }
    $missing = $run($slot(),[151010],[151010=>['id'=>151010,'country'=>['id'=>1]]])['rows'][0];
    nativeCheck($missing['outcome']==='identity_hold' && $missing['rawSha256'] && $missing['countryId']===1
        && $missing['nameSha256']===null && $missing['regionId']===null);
    $many = array_map(fn($n)=>$cdn."verybig/1/ananea-$n.jpg",range(1,12));
    $limited = $run($slot(),[151010],[151010=>['images'=>$many]+$ananea])['rows'][0];
    nativeCheck($limited['photos']===array_slice($many,0,10));
    $http = static fn($code)=>new RuntimeException("Tourvisor HTTP $code after 1 attempt(s)");
    foreach ([401,403,429] as $code) {
        $dir = $slot();
        $stop = $run($dir,$roster,[151784=>$http($code)]);
        nativeCheck($calls===[151784] && $stop['stop']==='provider_stop' && $stop['attempted']===1
            && array_column($stop['rows'],'outcome')===["http_$code",'deferred','deferred']
            && !$stop['rows'][1]['attempted'] && $stop['rows'][1]['observedAt']===null
            && !file_exists("$dir/162300-started.json"));
    }
    $connection = new RuntimeException('Tourvisor connection error after 1 attempts: PRIVATE');
    $stopped = $run($slot(),$roster,[151784=>$http(404),162300=>$connection,151010=>$http(401)]);
    nativeCheck($calls===$roster && $stopped['stop']==='provider_stop'
        && array_column($stopped['rows'],'outcome')===['http_404','source_error','http_401']
        && !str_contains(json_encode($stopped,JSON_THROW_ON_ERROR),'PRIVATE'));
    $failed = $run($slot(),$roster,[151784=>$http(302),162300=>$http(503),151010=>[]]);
    nativeCheck($calls===$roster && $failed['stop']==='three_errors' && $failed['attempted']===3);
    echo "COVER3_NATIVE_OFFLINE_OK checks=$checked\n";
} finally {
    foreach ($slots as $dir) {
        foreach (glob($dir.'/*.json') as $path) unlink($path);
        rmdir($dir);
    }
    rmdir($root);
}
