<?php
/**
 * AnyTour first-party data DB diagnostics.
 *
 * CLI only. Prints connectivity, server version, schema presence and row counts
 * without exposing credentials.
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$mode = $argv[1] ?? '--mode=full';
if ($argc > 2 || !in_array($mode, ['--mode=full', '--mode=health', '--mode=report'], true)) {
    fwrite(STDERR, "Usage: php data-doctor-v1.php [--mode=full|health|report]\n");
    exit(64);
}

require_once __DIR__ . '/db-v1.php';

$required = [
    'catalog_countries',
    'catalog_regions',
    'catalog_subregions',
    'catalog_hotels',
    'hotel_aliases',
    'catalog_sync_state',
    'tour_price_observations',
    'tour_price_daily',
    'hot_tours_current',
    'seo_offer_snapshots',
];

try {
    $config = v2_data_db_config();
    if ($config['dsn'] === '' || $config['user'] === '') {
        throw new RuntimeException('database environment variables are not configured');
    }

    $pdo = v2_data_db();
    $version = (string)$pdo->query('SELECT VERSION()')->fetchColumn();
    $database = (string)$pdo->query('SELECT DATABASE()')->fetchColumn();
    $tables = array_map('strval', $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN));

    echo "ANYTOUR_DATA_DB_OK\n";
    echo 'database=' . $database . "\n";
    echo 'server=' . $version . "\n";

    $missing = [];
    foreach ($required as $table) {
        if (!in_array($table, $tables, true)) {
            $missing[] = $table;
            echo $table . "=MISSING\n";
            continue;
        }
        if ($mode === '--mode=health') {
            continue;
        }
        $quoted = '`' . str_replace('`', '``', $table) . '`';
        $count = (int)$pdo->query("SELECT COUNT(*) FROM {$quoted}")->fetchColumn();
        echo $table . '=' . $count . "\n";
    }

    if ($missing !== []) {
        fwrite(STDERR, 'ANYTOUR_DATA_SCHEMA_INCOMPLETE: ' . implode(', ', $missing) . "\n");
        exit(2);
    }

    if ($mode === '--mode=health') {
        $requiredIndexes = [
            'tour_price_observations' => ['PRIMARY', 'uq_price_observation_fingerprint', 'idx_price_observed_at'],
            'tour_price_daily' => ['PRIMARY', 'uq_price_daily_segment'],
        ];
        foreach ($requiredIndexes as $table => $expected) {
            $rows = $pdo->query("SHOW INDEX FROM {$table}")->fetchAll(PDO::FETCH_ASSOC);
            $absent = array_diff($expected, array_column($rows, 'Key_name'));
            if ($absent !== []) {
                fwrite(STDERR, 'ANYTOUR_DATA_SCHEMA_INCOMPLETE: ' . $table . ' indexes ' . implode(', ', $absent) . "\n");
                exit(2);
            }
        }
    }

    echo "ANYTOUR_DATA_SCHEMA_OK\n";
} catch (Throwable $e) {
    fwrite(STDERR, 'ANYTOUR_DATA_DB_FAILED: ' . $e->getMessage() . "\n");
    exit(1);
}
