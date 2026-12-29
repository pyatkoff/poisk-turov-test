<?php
/** Read-only canonical Search3 meal plans and reviewed Tourvisor native IDs. */
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

require_once __DIR__ . '/db-v1.php';
require_once __DIR__ . '/anytour-search-meal-catalog-v1.php';

function search3_meal_catalog_out(array $payload, int $status = 200): never
{
    // Keep no-store even if JSON encoding fails (for instance on invalid UTF-8).
    $body = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    http_response_code($status);
    if ($status === 200 && ($_SERVER['REQUEST_METHOD'] ?? '') === 'GET'
        && $payload['available'] === true && $payload['plans'] !== []
        && is_string($payload['revision']) && preg_match('/^[a-f0-9]{64}$/D', $payload['revision'])) {
        header('Cache-Control: private, max-age=60');
    }
    echo $body;
    exit;
}

try {
    $catalogue = (new AnyTourSearchMealCatalogV1(v2_data_db()))->catalogue('tourvisor', 'global');
    if (($catalogue['source'] ?? null) !== AnyTourSearchMealCatalogV1::SOURCE
        || ($catalogue['provider'] ?? null) !== 'tourvisor' || ($catalogue['scopeKey'] ?? null) !== 'global'
        || !is_bool($catalogue['available'] ?? null) || !is_array($catalogue['plans'] ?? null)
        || !array_is_list($catalogue['plans']) || count($catalogue['plans']) > AnyTourSearchMealCatalogV1::LIMIT) {
        throw new RuntimeException('SEARCH_MEAL_PUBLIC_CATALOGUE');
    }
    $plans = [];
    $planIds = $nativeIds = [];
    foreach ($catalogue['plans'] as $plan) {
        $id = $plan['id'] ?? null;
        $code = $plan['code'] ?? null;
        $name = $plan['nameRu'] ?? null;
        $native = $plan['nativeIds'] ?? null;
        if (!is_int($id) || $id < 1 || $id > 9007199254740991 || isset($planIds[$id])
            || !is_string($code) || !preg_match('/^[a-z0-9][a-z0-9-]{0,63}$/D', $code)
            || !is_string($name) || trim($name) === '' || strlen($name) > 255
            || !is_array($native) || !array_is_list($native)) {
            throw new RuntimeException('SEARCH_MEAL_PUBLIC_SHAPE');
        }
        $planIds[$id] = true;
        foreach ($native as $value) {
            if (!is_string($value) || trim($value) === '' || strlen($value) > 128
                || preg_match('/[\x00-\x1f\x7f]/', $value) || isset($nativeIds['id:' . $value])) {
                throw new RuntimeException('SEARCH_MEAL_PUBLIC_NATIVE');
            }
            $nativeIds['id:' . $value] = true;
        }
        // Numeric provider codes must remain strings in JSON.
        $plans[] = ['id' => $id, 'code' => $code, 'nameRu' => trim($name), 'nativeIds' => $native];
    }
    search3_meal_catalog_out([
        'ok' => true,
        'source' => AnyTourSearchMealCatalogV1::SOURCE,
        'provider' => 'tourvisor',
        'scopeKey' => 'global',
        'available' => ($catalogue['available'] ?? false) === true,
        'revision' => is_string($catalogue['revision'] ?? null) ? $catalogue['revision'] : null,
        'plans' => $plans,
    ]);
} catch (Throwable $e) {
    error_log('search3-meal-catalog-read-v1: ' . $e->getMessage());
    search3_meal_catalog_out(['ok' => false, 'error' => 'Meal catalogue is temporarily unavailable'], 503);
}
