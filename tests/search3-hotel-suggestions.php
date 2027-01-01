<?php
/** Disposable HTTP server. No external service or application DB is involved. */
declare(strict_types=1);

function suggest_check(bool $ok, string $reason): void
{
    if (!$ok) throw new RuntimeException($reason);
}

$root = sys_get_temp_dir() . '/suggest-' . bin2hex(random_bytes(6));
$ui = $root . '/visual-search';
$canonical = $root . '/_preview/search3-local-candidate/data';
$local = $root . '/_preview/search3-next-candidate/data';
$endpoint = '/visual-search/hotel-suggestions-v1.php';
$source = dirname(__DIR__) . '/v2/data/';
foreach ([$ui, $canonical, $local] as $path) mkdir($path, 0700, true);
copy(dirname(__DIR__) . '/v2' . $endpoint, $root . $endpoint);
foreach (['hotel-details-read-v1.php', 'hotel-presentation-read-v1.php', 'hotel-details-v1.php',
          'anytour-canonical-catalog-v1.php'] as $name) copy($source . $name, "$canonical/$name");
file_put_contents("$canonical/db-v1.php", '<?php define("ANYTOUR_CANONICAL_TEST_LIBRARY", true); require ' .
    var_export(__DIR__ . '/anytour_canonical_read_test.php', true) . '; function v2_data_db(): PDO {return new CanonicalReadFakePDO();}');

foreach (['local-tv-catalog-read-v1.php', 'hotel-details-v1.php', 'local-tv-catalog-v1.php'] as $name)
    copy($source . $name, "$local/$name");
file_put_contents("$local/db-v1.php", '<?php function v2_data_db(): PDO {return new PDO("sqlite:".__DIR__."/test.sqlite");}');
$db = new PDO("sqlite:$local/test.sqlite");
$db->exec('CREATE TABLE local_tv_hotels(id INTEGER PRIMARY KEY, state TEXT, revision INTEGER, discovery_json TEXT,
    content_json TEXT, manual_json TEXT, source_absent_json TEXT, source_json TEXT, source_fetched_at TEXT);
    CREATE TABLE local_tv_legacy_links(old_local_id INTEGER, tv_id INTEGER);
    INSERT INTO local_tv_legacy_links VALUES(1,102)');
$url = 'https://fixture.test/manual.jpg';
$original = 'https://fixture.test/source.jpg';
$db->prepare('INSERT INTO local_tv_hotels VALUES(?,?,?,?,?,?,?,?,?)')->execute([
    102, 'ready', 8, '{"name":"Local"}', json_encode(['description' => 'Long text', 'primaryImage' => $original,
    'images' => [$original, $url]]), json_encode(['primaryImage' => $url]), '[]', '{}', null]);
$server = null;
try {
    $socket = stream_socket_server('tcp://127.0.0.1:0');
    $address = stream_socket_get_name($socket, false);
    fclose($socket);
    $server = proc_open([PHP_BINARY, '-S', $address, '-t', $root],
        [0 => ['file', '/dev/null', 'r'], 1 => ['file', "$root/log", 'a'], 2 => ['file', "$root/log", 'a']], $pipes);
    for ($i = 0; $i < 100; $i++) {
        $probe = @stream_socket_client("tcp://$address", $errno, $error, 0.1);
        if ($probe) { fclose($probe); break; }
        usleep(20000);
    }
    $get = static function (string $query, int $status = 200, string $method = 'GET') use ($address, $endpoint): array {
        $ctx = stream_context_create(['http' => ['method' => $method, 'timeout' => 5, 'ignore_errors' => true]]);
        $raw = file_get_contents("http://$address$endpoint?$query", false, $ctx);
        $headers = strtolower(implode("\n", $http_response_header));
        suggest_check(str_contains($headers, " $status ") && str_contains($headers, 'cache-control: no-store')
            && str_contains($headers, 'application/json'), $query . ' unexpected response ' . $headers);
        $result = json_decode($raw, true, 64, JSON_THROW_ON_ERROR);
        suggest_check($result['ok'] === ($status === 200), 'success flag');
        if ($status !== 200) suggest_check(array_keys($result) === ['ok', 'error'], 'no source bytes on failure');
        return $result;
    };
    $query = 'catalog=anytour&legacyHotelIds[]=102&legacyHotelIds[]=110&legacyHotelIds[]=999';
    $other = 'oldLocalHotelIds[]=1&oldLocalHotelIds[]=99';
    foreach (['', 'catalog=wrong&legacyHotelIds[]=102', "$query&$other", "$other&extra=1",
        'oldLocalHotelIds=1', 'oldLocalHotelIds[]=01', 'oldLocalHotelIds[]=9007199254740992',
        'oldLocalHotelIds[]ignored=1', 'catalog=anytour&' . $query,
        'oldLocalHotelIds[]=1&oldLocalHotelIds[]=1', 'tourvisorHotelIds[]=1', 'catalog=anytour&anytourHotelId=1',
        http_build_query(['oldLocalHotelIds' => range(1, 11)])] as $bad) $get($bad, 400);
    $get($other, 405, 'POST');
    $c = $get($query);
    suggest_check($c['view'] === 'suggest' && $c['requestedLegacyIds'] === [102, 110, 999]
        && $c['missingLegacyIds'] === [999] && count($c['items']) === 1 && count($c['links']) === 2
        && $c['items'][0]['primaryImage'] === 'https://fixture.test/1.jpg'
        && !isset($c['items'][0]['images']) && !isset($c['items'][0]['description']), 'merged IDs and gallery fallback');
    $allMissing = $get(http_build_query(['catalog' => 'anytour', 'legacyHotelIds' => range(505, 514)]));
    suggest_check($allMissing['missingLegacyIds'] === range(505, 514) && !$allMissing['items']
        && !$allMissing['links'], 'empty batch at maximum size');
    $r = $get($other);
    suggest_check($r['requestedIds'] === [1, 99] && $r['missingIds'] === [99]
        && $r['links'] === [['oldLocalId' => 1, 'tourvisorHotelId' => 102]] && $r['items'][0]['revision'] === 8
        && $r['items'][0]['manualFields'] === ['primaryImage'] && $r['items'][0]['primaryImage'] === $url
        && !isset($r['items'][0]['images']) && !isset($r['items'][0]['description']), 'manual LOCAL cover');
    $edit = $db->prepare('UPDATE local_tv_hotels SET revision=revision+1, manual_json=? WHERE id=102');
    $changes = ['name' => 'Ручное название', 'region.name' => 'Курорт', 'subRegion' => null,
        'rating' => 0, 'images' => [], 'primaryImage' => null];
    $edit->execute([json_encode($changes)]);
    $modified = $get($other)['items'][0];
    suggest_check($modified['name'] === $changes['name'] && $modified['region']['name'] === 'Курорт'
        && array_key_exists('subRegion', $modified) && $modified['subRegion'] === null && $modified['rating'] === 0
        && $modified['manualFields'] === array_keys($changes) && $modified['primaryImage'] === null
        && $modified['revision'] === 9, 'manual clears, nested changes and explicit zero survive');
    $edit->execute([json_encode(['primaryImage' => $url])]);
    $digest = str_repeat('1', 32);
    $index = "$ui/hotel-suggestions-v1.json";
    file_put_contents($index, json_encode([$original => $digest, $url => $digest]));
    file_put_contents("$ui/hotel-$digest-64.webp", 'fixture');
    suggest_check(!isset($get($other)['suggestionSets']), 'incomplete package');
    file_put_contents("$ui/hotel-$digest-128.webp", 'fixture');
    suggest_check($get($other)['suggestionSets'] === [$url => $digest], 'only visible image');
    file_put_contents($index, '{');
    suggest_check(!isset($get($other)['suggestionSets']), 'invalid optional index');

    // Simulate older/different reader installations and invalid output on a separate request.
    $reader = "$local/local-tv-catalog-read-v1.php";
    file_put_contents($reader, '<?php http_response_code((int)file_get_contents(__DIR__."/status"));readfile(__DIR__."/packet");exit;');
    file_put_contents("$local/status", '200');
    $r['photoSets'] = [$url => $digest, $original => $digest];
    file_put_contents("$local/packet", json_encode($r));
    file_put_contents($index, json_encode([$url => str_repeat('2', 32)]));
    $projected = $get($other);
    suggest_check($projected['photoSets'] === [$url => $digest] && !isset($projected['suggestionSets']), 'original hashes');
    $reordered = ['requestedIds' => [1, 4, 99], 'missingIds' => [99, 4]] + $r;
    $reordered['items'][0]['primaryImage'] = 'https://static.tourvisor.ru/hotel_pics/reg-400/40.jpg';
    $reordered['items'][0]['images'] = ['javascript:ignored', ['url' => $url], $original];
    file_put_contents("$local/packet", json_encode($reordered));
    $mixed = $get('oldLocalHotelIds[]=1&oldLocalHotelIds[]=4&oldLocalHotelIds[]=99');
    suggest_check($mixed['missingIds'] === [99, 4] && $mixed['items'][0]['primaryImage'] === $url
        && !isset($mixed['items'][0]['images']), 'missing order independent, skip regional and invalid images');
    foreach (['{', json_encode($c), json_encode(['ok' => false] + $r), json_encode(['links' => []] + $r),
        json_encode(['requestedIds' => [99, 1]] + $r), json_encode(['missingIds' => []] + $r),
        json_encode(['missingIds' => [99, 99]] + $r), json_encode(['missingIds' => [1]] + $r)] as $bad) {
        file_put_contents("$local/packet", $bad);
        $get($other, 502);
    }
    file_put_contents("$local/status", '503');
    $get($other, 503);
    unlink($reader);
    $get($other, 503);
    echo "SEARCH3_HOTEL_SUGGESTIONS_OK\n";
} finally {
    if (is_resource($server)) { proc_terminate($server); proc_close($server); }
    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::CHILD_FIRST) as $path) {
        if ($path->isDir()) rmdir($path->getPathname());
        else unlink($path->getPathname());
    }
    rmdir($root);
}
