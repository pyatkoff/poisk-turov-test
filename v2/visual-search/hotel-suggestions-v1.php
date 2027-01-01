<?php
/** Small, read-only Search3 suggestions. The existing readers own identity, visibility and overrides. */
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function search3_suggest_error(int $status): string
{
    http_response_code($status);
    return '{"ok":false,"error":"Hotel suggestions unavailable"}';
}

function search3_suggest_cover(array $item): ?string
{
    // Older canonical profiles can have a gallery but no primaryImage key.
    $photos = is_array($item['images'] ?? null) ? $item['images'] : [];
    array_unshift($photos, $item['primaryImage'] ?? null);
    foreach ($photos as $photo) {
        $url = is_array($photo) ? ($photo['url'] ?? $photo['src'] ?? null) : $photo;
        if (!is_string($url) || strlen($url) > 2048 || !str_starts_with($url, 'https://')
            || str_contains($url, '\\') || !filter_var($url, FILTER_VALIDATE_URL)
            || parse_url($url, PHP_URL_USER) !== null) continue;
        // Keep the same fallback as the browser on readers predating the region guard.
        if (preg_match('~^https://static\.tourvisor\.ru(?::[0-9]+)?/hotel_pics/reg-[0-9]+(?:/|$)~iD', $url)) continue;
        return $url;
    }
    return null;
}

function search3_suggest_media(array &$result, array $existing): void
{
    $file = __DIR__ . '/hotel-suggestions-v1.json';
    $bytes = is_file($file) && !is_link($file) ? @file_get_contents($file, false, null, 0, 1048577) : false;
    $index = is_string($bytes) && strlen($bytes) <= 1048576 ? json_decode($bytes, true, 3) : null;
    foreach ($result['items'] as $item) {
        $url = $item['primaryImage'];
        if ($url === null) continue;
        $digest = $existing[$url] ?? null;
        if (is_string($digest) && preg_match('/^[a-f0-9]{32}$/D', $digest)) {
            $result['photoSets'][$url] = $digest;
            continue;
        }
        $digest = $index[$url] ?? null;
        if (!is_string($digest) || !preg_match('/^[a-f0-9]{32}$/D', $digest)) continue;
        foreach ([64, 128] as $width) {
            $path = __DIR__ . "/hotel-$digest-$width.webp";
            if (!is_file($path) || is_link($path) || !@filesize($path)) continue 2;
        }
        $result['suggestionSets'][$url] = $digest;
    }
}

function search3_suggest_project(array $payload, bool $canonical, array $ids): array
{
    [$source, $catalog, $requested, $missing, $from, $to] = $canonical
        ? ['anytour-canonical-catalog', 'anytour', 'requestedLegacyIds', 'missingLegacyIds', 'legacyHotelId', 'anytourHotelId']
        : ['anytour-local-tv-catalog-v1', 'local-tv', 'requestedIds', 'missingIds', 'oldLocalId', 'tourvisorHotelId'];
    if (($payload['ok'] ?? null) !== true || ($payload['source'] ?? null) !== $source
        || ($payload['catalog'] ?? null) !== $catalog || ($payload[$requested] ?? null) !== $ids) {
        throw new UnexpectedValueException('Invalid catalogue');
    }
    foreach (['items', 'links', $missing] as $key) {
        if (!is_array($payload[$key] ?? null) || !array_is_list($payload[$key]) || count($payload[$key]) > count($ids)) {
            throw new UnexpectedValueException('Invalid batch');
        }
    }
    $result = ['ok' => true, 'view' => 'suggest', 'source' => $source, 'catalog' => $catalog,
        $requested => $ids, $missing => $payload[$missing], 'items' => [], 'links' => []];
    $fields = array_flip(['catalog', 'id', 'revision', 'name', 'country', 'region', 'subRegion',
        'category', 'rating', 'manualFields']);
    $items = [];
    foreach ($payload['items'] as $item) {
        $id = $item['id'] ?? null;
        if (!is_int($id) || $id < 1 || $id > 9007199254740991 || isset($items[$id])
            || ($item['catalog'] ?? null) !== $catalog || !is_int($item['revision'] ?? null) || $item['revision'] < 1
            || $item['revision'] > 9007199254740991
            || ($canonical && (!is_string($item['name'] ?? null) || trim($item['name']) === ''))
            || (isset($item['manualFields']) && (!is_array($item['manualFields']) || !array_is_list($item['manualFields'])
                || array_filter($item['manualFields'], 'is_string') !== $item['manualFields']))) {
            throw new UnexpectedValueException('Invalid profile');
        }
        $items[$id] = true;
        $result['items'][] = array_intersect_key($item, $fields) + ['primaryImage' => search3_suggest_cover($item)];
    }
    $unresolved = array_fill_keys($ids, true);
    $linked = [];
    foreach ($payload['links'] as $link) {
        $old = $link[$from] ?? null;
        $id = $link[$to] ?? null;
        if (!is_int($old) || !isset($unresolved[$old]) || !is_int($id) || !isset($items[$id])) {
            throw new UnexpectedValueException('Invalid hotel link');
        }
        unset($unresolved[$old]);
        $linked[$id] = true;
        $result['links'][] = [$from => $old, $to => $id];
    }
    foreach ($result[$missing] as $old) {
        if (!is_int($old) || !isset($unresolved[$old])) throw new UnexpectedValueException('Invalid missing ID');
        unset($unresolved[$old]);
    }
    if ($unresolved || count($linked) !== count($items)) {
        throw new UnexpectedValueException('Incomplete response');
    }
    search3_suggest_media($result, $payload['photoSets'] ?? []);
    return $result;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    header('Allow: GET');
    exit(search3_suggest_error(405));
}
$canonical = ($_GET['catalog'] ?? null) === 'anytour';
$key = $canonical ? 'legacyHotelIds' : 'oldLocalHotelIds';
$values = $_GET[$key] ?? null;
$parameters = explode('&', $_SERVER['QUERY_STRING'] ?? '');
if (count($_GET) !== ($canonical ? 2 : 1) || !is_array($values) || !array_is_list($values)
    || !$values || count($values) > 10 || count($parameters) !== count($values) + (int)$canonical) {
    exit(search3_suggest_error(400));
}
// PHP can silently discard text after a closing bracket or overwrite a repeated key.
foreach ($parameters as $parameter) {
    $pair = urldecode($parameter);
    if ($canonical && $pair === 'catalog=anytour') continue;
    if (!preg_match('/^' . $key . '\[[0-9]*\]=[1-9][0-9]{0,15}$/D', $pair)) exit(search3_suggest_error(400));
}
$ids = [];
foreach ($values as $value) {
    if (!is_string($value) || !preg_match('/^[1-9][0-9]{0,15}$/D', $value) || (int)$value > 9007199254740991
        || in_array((int)$value, $ids, true)) exit(search3_suggest_error(400));
    $ids[] = (int)$value;
}

$reader = dirname(__DIR__) . '/_preview/' . ($canonical
    ? 'search3-local-candidate/data/hotel-details-read-v1.php'
    : 'search3-next-candidate/data/local-tv-catalog-read-v1.php');
if (realpath($reader) !== $reader || !is_file($reader)) exit(search3_suggest_error(503));

// Both readers own the GET validation, emit JSON and exit. Buffer once through exit,
// never exposing the full body, an exception or a partial response to the client.
ob_start(static function (string $body) use ($canonical, $ids): string {
    $status = http_response_code();
    if ($status !== 200) return search3_suggest_error($status >= 400 && $status <= 599 ? $status : 502);
    try {
        $payload = json_decode($body, true, 64, JSON_THROW_ON_ERROR);
        return json_encode(search3_suggest_project($payload, $canonical, $ids),
            JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    } catch (Throwable) {
        return search3_suggest_error(502);
    }
}, 0, 0);
(static function (string $file): void { require $file; })($reader);
