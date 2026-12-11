<?php
declare(strict_types=1);
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
require_once __DIR__.'/db-v1.php';
require_once __DIR__.'/seo-core-hotel-cohort-source-v1.php';
require_once dirname(__DIR__).'/seo-core-hotel-cohort-v1.php';
$limit=500;
$asOf = null;
$comparisonEvidence = in_array('--comparison-evidence', $argv, true);
foreach ($argv as $arg) {
    if (str_starts_with($arg, '--limit=')) {
        $value = filter_var(substr($arg, 8), FILTER_VALIDATE_INT);
        if ($value !== false) $limit = max(1, min(500, (int)$value));
    }
    if (str_starts_with($arg, '--as-of=')) {
        $asOf = substr($arg, 8);
        $parsed = DateTimeImmutable::createFromFormat('!Y-m-d H:i:s', $asOf, new DateTimeZone('UTC'));
        if ($parsed === false || $parsed->format('Y-m-d H:i:s') !== $asOf || $parsed->format('Y') < 1000) {
            fwrite(STDERR, "--as-of must use YYYY-MM-DD HH:MM:SS in the source database clock\n");
            exit(64);
        }
    }
}
if ($comparisonEvidence && $asOf === null) {
    fwrite(STDERR, "--comparison-evidence requires an explicit --as-of\n");
    exit(64);
}
$pdo = v2_data_db();
$queryStart = hrtime(true);
$rows = v2_seo_core_hotel_cohort_source_rows($pdo, $limit, $asOf);
$queryElapsedMs = (hrtime(true) - $queryStart) / 1_000_000;
$result=v2_seo_core_hotel_cohort_records($rows,$limit);
$result['source']='first_party_catalog_plus_price_observations';
$result['selection_window_days']=30;
$result['country_scope']=[1,4,8];
$result['ranking_note']='Cohort order reflects observed inventory coverage and recency only; it is not a hotel quality, popularity or rating claim.';
$jsonFlags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR;
$report = json_encode($result, $jsonFlags);
if ($comparisonEvidence) {
    // Normalize driver-specific integer/string types without changing row order.
    $rankedRows = array_map(
        static fn(array $row): array => array_map(static fn(mixed $value): ?string => $value === null ? null : (string)$value, $row),
        $rows
    );
    $report = json_encode([
        'as_of' => $asOf,
        'limit' => $limit,
        'ranked_row_count' => count($rankedRows),
        'report_row_count' => $result['count'],
        'ranked_rows_sha256' => hash('sha256', json_encode($rankedRows, $jsonFlags)),
        'report_sha256' => hash('sha256', $report . "\n"),
        'query_elapsed_ms' => round($queryElapsedMs, 3),
    ], $jsonFlags);
}
echo $report, "\n";
