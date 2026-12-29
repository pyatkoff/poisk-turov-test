<?php
/** Native child of local-tv-catalog-test.php. All writes use session-local tables. */
declare(strict_types=1);

function media_need(bool $ok, string $message): void
{
    if (!$ok) throw new RuntimeException($message);
}

$dsn = getenv('LOCAL_TV_TEST_DSN');
media_need(PHP_SAPI === 'cli' && is_string($dsn) && $dsn === getenv('ANYTOUR_DATA_DSN')
    && preg_match('#^mysql:(?:host=127\.0\.0\.1;port=3306|unix_socket=/[^;]*/local-tv-fixture/mysql\.sock);dbname=local_tv_fixture(?:;charset=utf8mb4)?$#D', $dsn)
    && getenv('ANYTOUR_LOCAL_TV_CATALOG_ENABLED') === '0', 'Disposable LOCAL MySQL CLI fixture required');

require_once __DIR__.'/../v2/data/price-observer-v1.php';
$db = v2_data_db();
media_need($db->query('SELECT DATABASE()')->fetchColumn() === 'local_tv_fixture'
    && !LocalTvCatalogV1::enabled(), 'Unexpected database or discovery enabled');
// SHOW TABLES in the CLI detects the parent fixture's table. SQL uses its temporary shadow.
media_need(in_array('hot_tours_current', $db->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN), true),
    'Run via local-tv-catalog-test.php');
$db->exec('SET NAMES utf8mb4');
$db->exec('CREATE TEMPORARY TABLE catalog_hotels (
    id INT UNSIGNED PRIMARY KEY, country_id INT UNSIGNED NOT NULL, name VARCHAR(255) NOT NULL,
    longitude DECIMAL(10,7), is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
$db->exec('CREATE TEMPORARY TABLE hot_tours_current (
    hotel_id INT UNSIGNED NOT NULL, country_id INT UNSIGNED NOT NULL, hotel_name VARCHAR(255) NOT NULL,
    picture_url VARCHAR(1000), fetched_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
$schema = file_get_contents(__DIR__.'/../v2/data/schema-v1.sql');
media_need(preg_match('/CREATE TABLE IF NOT EXISTS (tour_price_observations \([^;]+);/', $schema, $ddl) === 1,
    'Missing price observation schema');
$db->exec('CREATE TEMPORARY TABLE '.$ddl[1]);

// v2_data_db() returns the same PDO inside the real CLI and observer.
$migrate = static function (int $expected): void {
    ob_start();
    require __DIR__.'/../v2/data/migrate-hotel-media-v1.php';
    $output = ob_get_clean();
    media_need(str_starts_with($output, "ANYTOUR_HOTEL_MEDIA_SCHEMA_OK backfilled=$expected "), $output);
};
$read = static fn() => $db->query('SELECT id,primary_image_url,image_updated_at FROM catalog_hotels ORDER BY id')
    ->fetchAll(PDO::FETCH_UNIQUE | PDO::FETCH_NUM);
$migrate(0); // Adds both missing columns.

$base = 'https://static.tourvisor.ru/hotel_pics/main400/';
$old = '2030-01-01 00:00:00';
$valid = '2030-01-02 00:00:00';
$later = '2030-01-03 00:00:00';
$cases = [
    950001 => ['cover'=>''], // Only the migration may fill this one.
    950002 => ['observerOnly'=>true],
    950003 => ['url'=>'https://static.tourvisor.ru/hotel_pics/reg-99/1.jpg'],
    950004 => ['url'=>$base.'950001.jpg'],
    950005 => ['url'=>$base.'950005.JPG'],
    950006 => ['url'=>$base.'950006.jpg '],
    950007 => ['url'=>'https://fixture.example.test/hotel_pics/main400/950007.jpg'],
    950008 => ['url'=>''],
    950009 => ['country'=>98],
    950010 => ['active'=>0],
    950011 => ['cover'=>'https://fixture.example.test/manual.jpg'],
    950012 => ['stamp'=>$old],
    950013 => ['source'=>'** Fortuna 5*'],
    950014 => ['target'=>'Рулетка 4*'],
    950015 => ['source'=>'Рулетка 4*'],
    950016 => ['target'=>'** Fortuna 5*'],
    950017 => ['sourceCountry'=>98],
];
$hotel = $db->prepare('INSERT INTO catalog_hotels (id,country_id,name,is_active,primary_image_url,image_updated_at)
    VALUES (?,?,?,?,?,?)');
$hot = $db->prepare('INSERT INTO hot_tours_current VALUES (?,?,?,?,?)');
$offers = [];
foreach ($cases as $id => $case) {
    $name = "Synthetic hotel $id";
    $source = $case['source'] ?? $name;
    $country = $case['sourceCountry'] ?? 99;
    $url = $case['url'] ?? "$base$id.jpg";
    $hotel->execute([$id, $case['country'] ?? 99, $case['target'] ?? $name, $case['active'] ?? 1,
        $case['cover'] ?? null, $case['stamp'] ?? null]);
    if (empty($case['observerOnly'])) $hot->execute([$id, $country, $source, $url, $old]);
    $offers[] = ['id'=>$id, 'country'=>['id'=>$country], 'name'=>$source, 'picturelink'=>$url,
        'tours'=>[['id'=>"fixture-$id", 'date'=>'2031-09-01', 'nights'=>7, 'price'=>12345]]];
}
$hot->execute([950001, 99, 'Synthetic hotel 950001', $base.'950001.jpg', $valid]);
$hot->execute([950001, 98, 'Synthetic hotel 950001', $base.'950001.jpg', $later]);
$hot->execute([950001, 99, 'Synthetic hotel 950001', $base.'950099.jpg', $later]);
$expected = $read();
$expected[950001] = [$base.'950001.jpg', $valid];
$migrate(1);
media_need($read() === $expected, 'Migration changed protected media or used a rejected timestamp');
$migrate(0);
media_need($read() === $expected, 'Migration replay changed media');

$context = ['source'=>'scheduled_monitor', 'searchId'=>123, 'departureId'=>1, 'countryId'=>99];
$result = v2_data_observe_search_results($offers, $context);
media_need($result['imagesCaptured'] === 1 && $result['written'] === count($offers), 'Observer counts');
$prices = $db->query('SELECT hotel_id,observed_at FROM tour_price_observations WHERE price=12345 ORDER BY hotel_id')
    ->fetchAll(PDO::FETCH_KEY_PAIR);
media_need(array_keys($prices) === array_keys($cases), 'Blocked media suppressed prices');
$expected[950002] = [$base.'950002.jpg', $prices[950002]];
media_need($read() === $expected, 'Observer changed protected media or missed a valid image');
$again = v2_data_observe_search_results($offers, $context);
media_need($again['imagesCaptured'] === 0 && $again['written'] === 0 && $read() === $expected, 'Observer replay');
echo "LOCAL_MEDIA_MYSQL_OK\n";
