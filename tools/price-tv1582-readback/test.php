<?php
declare(strict_types=1);

require_once __DIR__ . '/diagnose.php';

const TEST_MAX = 'https://max.ru/channel_anytour/AaGjdIwhKPk';
const TEST_TG = 'https://t.me/any_toour/147';
const TEST_LOGICAL = 'commercial-voyage-belek-1582-v1';

function expectRejected(callable $check, string $case): void
{
    try {
        $check();
    } catch (DomainException $e) {
        return;
    }
    throw new LogicException("Accepted invalid evidence: " . $case);
}

$record = '090be3192ced4be979d94452c63d3243001b8f871e49b24dc7704d79ccd6d943';
$operation = 'commercial-monitor-price-h1582-' . $record;
$state = [
    'schema' => 1,
    'nightly_cycle' => ['collector_run_id' => '46557339098', 'state' => 'started'],
    'pending' => [
        'tourvisor_hotel_id' => 1582,
        'phase' => 'post_started',
        'operation' => $operation,
        'child_failure' => ['exit_code' => 2, 'error' => 'max_read_failed'],
    ],
];
$offer = [
    'recordId' => $record, 'searchId' => '14304471041', 'price' => 132270,
    'departureDate' => '2026-12-06', 'tourvisorHotelId' => 1582,
];
$plan = [
    'platform' => 'max', 'key' => 'voyage-belek', 'post_url' => TEST_MAX, 'message_id' => 'mid.ffffb6caf0606fed01a1a3748c2128f9',
    'publication_id' => 380, 'old_version_id' => 42, 'logical_id' => TEST_LOGICAL,
    'text' => 'caption', 'photo_signature' => 'max:49103924232',
    'monitor_price' => ['record_id' => $record, 'price' => 132270, 'offer' => $offer,
        'tourvisor_hotel_id' => 1582, 'observed_at' => '2026-11-30T21:14:06Z'],
];
$entryKey = 'max:voyage-belek';
$child = [
    'operation' => $operation, 'manifest_hash' => str_repeat('b', 64), 'complete' => false,
    'feed_binding' => [
        'tourvisor_hotel_id' => 1582, 'posts' => ['max' => TEST_MAX, 'telegram' => TEST_TG],
        'offer_ids' => ['max' => 'max_1582', 'telegram' => 'tg_1582'],
    ],
    'monitor_snapshot' => ['source' => 'scheduled_monitor', 'item' => ['tourvisorHotelId' => 1582, 'offers' => [$offer]]],
    'posts' => [$entryKey => ['state' => 'text_edit_returned', 'provider_edit_returned' => true, 'plan' => $plan]],
];

if (tv1582Operation($state) !== $operation) {
    throw new LogicException('Wrong operation identity');
}
tv1582Plan($child, $operation);

$stateCases = [
    ['nightly_cycle', 'collector_run_id', '45930672851'],
    ['nightly_cycle', 'state', 'complete'],
    ['pending', 'phase', 'feeds_started'],
    ['pending', 'tourvisor_hotel_id', 61623],
    ['pending', 'operation', '../receipt.jsonl'],
    ['pending', 'operation', 'commercial-monitor-price-h61623-' . $record],
];
foreach ($stateCases as [$section, $key, $value]) {
    $bad = $state;
    $bad[$section][$key] = $value;
    expectRejected(fn() => tv1582Operation($bad), $section . '.' . $key);
}
$bad = $state;
$bad['pending']['operation'] = 'commercial-monitor-price-h1582-' . str_repeat('e', 64);
expectRejected(fn() => tv1582Operation($bad), 'different original operation with same hotel');
foreach (['exit_code' => 0, 'error' => 'provider_timeout'] as $key => $value) {
    $bad = $state;
    $bad['pending']['child_failure'][$key] = $value;
    expectRejected(fn() => tv1582Operation($bad), 'child_failure.' . $key);
}
foreach ([
    'operation' => 'commercial-monitor-price-h1582-' . str_repeat('c', 64),
    'manifest_hash' => 'invalid',
    'posts' => [],
] as $key => $value) {
    $bad = $child;
    $bad[$key] = $value;
    expectRejected(fn() => tv1582Plan($bad, $operation), 'child.' . $key);
}
$bad = $child;
$bad['posts']['telegram:voyage-belek'] = $child['posts'][$entryKey];
expectRejected(fn() => tv1582Plan($bad, $operation), 'unexpected second post');
foreach (['max' => TEST_TG, 'telegram' => TEST_MAX] as $platform => $url) {
    $bad = $child;
    $bad['feed_binding']['posts'][$platform] = $url;
    expectRejected(fn() => tv1582Plan($bad, $operation), 'feed URL.' . $platform);
}
foreach (['platform' => 'telegram', 'post_url' => TEST_TG, 'message_id' => '../etc',
    'publication_id' => 0, 'logical_id' => 'other', 'text' => '', 'photo_signature' => ''] as $key => $value) {
    $bad = $child;
    $bad['posts'][$entryKey]['plan'][$key] = $value;
    expectRejected(fn() => tv1582Plan($bad, $operation), 'plan.' . $key);
}
$bad = $child;
$bad['posts'][$entryKey]['plan']['monitor_price']['record_id'] = str_repeat('d', 64);
expectRejected(fn() => tv1582Plan($bad, $operation), 'plan record');
foreach (['recordId' => str_repeat('d', 64), 'price' => $offer['price'] + 1, 'searchId' => ''] as $key => $value) {
    $bad = $child;
    $bad['monitor_snapshot']['item']['offers'][0][$key] = $value;
    expectRejected(fn() => tv1582Plan($bad, $operation), 'offer.' . $key);
}
$bad = $child;
$bad['posts'][$entryKey]['plan']['publication_id'] = '380-suffix';
expectRejected(fn() => tv1582Plan($bad, $operation), 'noncanonical publication ID');
foreach ([true, '132270'] as $invalidPrice) {
    $bad = $child;
    $bad['monitor_snapshot']['item']['offers'][0]['price'] = $invalidPrice;
    expectRejected(fn() => tv1582Plan($bad, $operation), 'nonnumeric source type');
}
$bad = $child;
$bad['monitor_snapshot']['item']['offers'][0]['departureDate'] = '2026-12-07';
expectRejected(fn() => tv1582Plan($bad, $operation), 'other departure');
$bad = $child;
$bad['monitor_snapshot']['item']['offers'][0]['searchId'] = '14304471042';
expectRejected(fn() => tv1582Plan($bad, $operation), 'other search ID');
function withJournal(string $contents, callable $check): void
{
    $fixture = tmpfile();
    if ($fixture === false) {
        throw new LogicException('Temporary fixture unavailable');
    }
    try {
        fwrite($fixture, $contents);
        fflush($fixture);
        $check(stream_get_meta_data($fixture)['uri'], $fixture);
    } finally {
        fclose($fixture);
    }
}

withJournal("{\"a\":1}\n{\"b\":2}\n", function (string $path, $writer): void {
    if (tv1582Read($path, 11, true) !== "{\"b\":2}\n") {
        throw new LogicException('Did not read exact terminal record');
    }
    expectRejected(fn() => tv1582Read($path, 7, true), 'terminal entry over bound');
    expectRejected(fn() => tv1582Read($path, 8), 'whole child over bound');
    if (!flock($writer, LOCK_EX | LOCK_NB)) {
        throw new LogicException('Could not acquire fixture lock');
    }
    expectRejected(fn() => tv1582Read($path, 32, true), 'active writer');
});
withJournal("{\"incomplete\":1}", static function (string $path): void {
    expectRejected(fn() => tv1582Read($path, 32, true), 'unterminated global journal');
});

$caption = 'A 123 RUB';
$link = ['offset' => 2, 'length' => 3, 'url' => 'https://example.test/original'];
$entity = ['type' => 'link', 'from' => 2, 'length' => 3, 'url' => $link['url']];
$message = static fn($markup):array => ['body' => ['text' => $caption, 'markup' => $markup]];
if (!tv1582PriceLink($message([$entity]), $caption, $link)) {
    throw new LogicException('Original inline price link was rejected');
}
$unrelated = ['type' => 'link', 'from' => 6, 'length' => 3, 'url' => 'https://example.test/unrelated'];
if (!tv1582PriceLink($message([$entity,$unrelated]), $caption, $link)) {
    throw new LogicException('Disjoint entity hid an accepted price link');
}
$badMarkup = [
    'empty' => [], 'absent' => null, 'nonlist' => ['entry' => $entity],
    'malformed' => [false], 'missing start' => [['type'=>'link','length'=>3,'url'=>$link['url']]],
    'wrong url' => [array_replace($entity, ['url'=>'https://example.test/other'])],
    'duplicate' => [$entity,$entity],
    'overlap' => [$entity,array_replace($entity, ['from'=>1,'length'=>2])],
    'shifted' => [array_replace($entity, ['from'=>3])],
    'string start' => [array_replace($entity, ['from'=>'2'])],
    'zero length' => [array_replace($entity, ['length'=>0])],
    'other text style' => [array_replace($entity, ['type'=>'strong'])],
];
foreach ($badMarkup as $case => $markup) {
    if (tv1582PriceLink($message($markup), $caption, $link)) {
        throw new LogicException('Accepted unverified price-link markup: ' . $case);
    }
}
if (tv1582PriceLink($message([$entity]), 'different caption', $link)) {
    throw new LogicException('Accepted link from different caption');
}
echo "TV1582 receipt, journal, and inline price-link fixtures passed.\n";
