<?php
declare(strict_types=1);

// CLI-only evidence for the interrupted Voyage Belek operation. No apply mode.
const TV1582_RUN = '46557339098';
const TV1582_LOGICAL = 'commercial-voyage-belek-1582-v1';
const TV1582_RECORD = '090be3192ced4be979d94452c63d3243001b8f871e49b24dc7704d79ccd6d943';
const TV1582_MAX_MID = 'mid.ffffb6caf0606fed01a1a3748c2128f9';
const TV1582_POSTS = ['max'=>'https://max.ru/channel_anytour/AaGjdIwhKPk', 'telegram'=>'https://t.me/any_toour/147'];
const TV1582_JOURNALS = '/var/www/anytoour/data/channel-post-operations';
const TV1582_APP = '/var/www/anytoour/data/www/app.anytoour.ru';

function tv1582Check(bool $ok, string $reason): void {
    if (!$ok) throw new DomainException($reason);
}

function tv1582Operation(array $state): string {
    $pending = $state['pending'] ?? [];
    $cycle = $state['nightly_cycle'] ?? [];
    tv1582Check(($cycle['collector_run_id'] ?? null) === TV1582_RUN && ($cycle['state'] ?? null) === 'started'
        && ($pending['tourvisor_hotel_id'] ?? null) === 1582 && ($pending['phase'] ?? null) === 'post_started'
        && ($pending['child_failure']['exit_code'] ?? null) === 2
        && ($pending['child_failure']['error'] ?? null) === 'max_read_failed', 'pending_changed');
    $op = $pending['operation'] ?? null;
    tv1582Check($op === 'commercial-monitor-price-h1582-'.TV1582_RECORD, 'operation_changed');
    return $op;
}

function tv1582Plan(array $child, string $op): array {
    $binding = $child['feed_binding'] ?? [];
    $posts = $child['posts'] ?? [];
    tv1582Check(($child['operation'] ?? null) === $op && ($binding['tourvisor_hotel_id'] ?? null) === 1582
        && ($binding['posts']['max'] ?? null) === TV1582_POSTS['max'] && ($binding['posts']['telegram'] ?? null) === TV1582_POSTS['telegram']
        && preg_match('/\A[a-f0-9]{64}\z/D', (string)($child['manifest_hash'] ?? '')) === 1
        && is_array($posts) && count($posts) === 1, 'child_changed');
    $entry = reset($posts);
    $plan = $entry['plan'] ?? [];
    $price = $plan['monitor_price'] ?? [];
    $offer = $child['monitor_snapshot']['item']['offers'][0] ?? [];
    tv1582Check(($plan['platform'] ?? null) === 'max' && ($plan['logical_id'] ?? null) === TV1582_LOGICAL
        && ($plan['post_url'] ?? null) === TV1582_POSTS['max'] && in_array($plan['publication_id'] ?? null, [380, '380'], true)
        && ($plan['message_id'] ?? null) === TV1582_MAX_MID
        && !empty($plan['text']) && ($plan['photo_signature'] ?? null) === 'max:49103924232', 'max_plan_changed');
    $record = substr($op, -64);
    tv1582Check($record === TV1582_RECORD && ($price['record_id'] ?? null) === $record && ($offer['recordId'] ?? null) === $record
        && in_array($offer['price'] ?? null,[132270,132270.0],true) && in_array($price['price'] ?? null,[132270,132270.0],true)
        && (string)($offer['searchId'] ?? '') === '14304471041'
        && ($offer['departureDate'] ?? null) === '2026-12-06', 'original_observation_changed');
    return $plan;
}

// Global journal is several GB. Read just its terminal record and child files within fixed limits.
function tv1582Read(string $path, int $limit, bool $tail = false): string {
    tv1582Check(realpath($path) === $path && is_file($path), 'receipt_path_changed');
    $file = fopen($path, 'rb');
    tv1582Check(is_resource($file), 'receipt_unavailable');
    try {
        tv1582Check(flock($file, LOCK_SH | LOCK_NB), 'writer_active');
        $st = fstat($file);
        $size = $st['size'];
        $offset = $tail ? max(0, $size - $limit) : 0;
        tv1582Check($size > 0 && $size - $offset <= $limit && fseek($file, $offset) === 0, 'receipt_size_invalid');
        $raw = stream_get_contents($file, $limit);
        clearstatcache(true, $path);
        $named = lstat($path);
        $end = fstat($file);
        foreach (['dev','ino','size','mtime','ctime'] as $key)
            tv1582Check($st[$key] === ($named[$key] ?? null) && $st[$key] === ($end[$key] ?? null), 'receipt_changed');
        tv1582Check(is_string($raw) && strlen($raw) === $size - $offset, 'receipt_short');
        if (!$tail) return $raw;
        tv1582Check(str_ends_with($raw, "\n"), 'receipt_partial');
        $last = strrpos(substr($raw, 0, -1), "\n");
        tv1582Check($offset === 0 || $last !== false, 'receipt_tail_too_long');
        return substr($raw, $last === false ? 0 : $last + 1);
    } finally { fclose($file); }
}

function tv1582Fetch(string $url, int $limit): string {
    $raw = '';
    $request = curl_init($url);
    curl_setopt_array($request, [
        CURLOPT_FOLLOWLOCATION=>false, CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS,
        CURLOPT_TIMEOUT=>20, CURLOPT_CONNECTTIMEOUT=>8,
        CURLOPT_HTTPHEADER=>['Cache-Control: no-cache'], CURLOPT_USERAGENT=>'Mozilla/5.0',
        CURLOPT_WRITEFUNCTION=>static function ($request, string $chunk) use (&$raw, $limit): int {
            if (strlen($raw) + strlen($chunk) > $limit) return 0;
            $raw .= $chunk;
            return strlen($chunk);
        },
    ]);
    tv1582Check(curl_exec($request) === true && curl_getinfo($request, CURLINFO_RESPONSE_CODE) === 200, 'public_read_failed');
    return $raw;
}

function tv1582Caption(string $text): string {
    return hash('sha256', trim((string)preg_replace('/\s+/u',' ', $text)));
}

function tv1582Feeds(): array {
    $feeds = [];
    foreach (['max'=>['max'], 'telegram'=>['tg'], 'all'=>['max','tg']] as $feed=>$platforms) {
        $raw = tv1582Fetch("https://app.anytoour.ru/feed/hotel-posts-$feed.xml", 4000000);
        $doc = new DOMDocument();
        tv1582Check($doc->loadXML($raw, LIBXML_NONET) && !$doc->doctype, 'xml_invalid');
        $xpath = new DOMXPath($doc);
        $values = [];
        foreach ($platforms as $platform) {
            $matches = $xpath->query("/yml_catalog/shop/offers/offer[@id='{$platform}_1582']");
            tv1582Check($matches && $matches->length === 1, 'feed_offer_count_changed');
            $p = $xpath->evaluate('string(./price)', $matches[0]);
            tv1582Check(preg_match('/\A\d+(?:\.\d+)?\z/D', $p) === 1, 'feed_price_missing');
            $desc = $xpath->evaluate('string(./description)', $matches[0]);
            preg_match('/Вылет[^\n]*?(\d{2}\.\d{2}\.\d{4})/u', $desc, $departure);
            preg_match('/Цена найдена мониторингом (\d{2}\.\d{2}\.\d{4}),?\s+(\d{2}:\d{2})\s+МСК/u', $desc, $observed);
            $values[$platform] = ['amount'=>$p, 'departure'=>$departure[1] ?? null,
                'observation_msk'=>isset($observed[2]) ? $observed[1].' '.$observed[2] : null];
        }
        $feeds[$feed] = ['sha256'=>hash('sha256', $raw), 'date'=>$doc->documentElement->getAttribute('date'), 'offers'=>$values];
    }
    return $feeds;
}

function tv1582Telegram(): array {
    $raw = tv1582Fetch('https://telegram.me/any_toour/147?embed=1&mode=tme', 1000000);
    $doc = new DOMDocument();
    tv1582Check($doc->loadHTML('<?xml encoding="UTF-8">'.$raw, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING), 'telegram_html_invalid');
    $xpath = new DOMXPath($doc);
    $posts = $xpath->query('//*[@data-post]');
    tv1582Check($posts && $posts->length === 1 && $posts[0]->getAttribute('data-post') === 'any_toour/147', 'telegram_message_changed');
    $hasClass = static fn(string $class):string => "contains(concat(' ',normalize-space(@class),' '),' $class ')";
    $texts = $xpath->query('.//*['.$hasClass('tgme_widget_message_text').']', $posts[0]);
    $photos = $xpath->query('.//*['.$hasClass('tgme_widget_message_photo_wrap').']', $posts[0]);
    tv1582Check($texts && $texts->length === 1 && $photos !== false, 'telegram_caption_missing');
    $html = $doc->saveHTML($texts[0]);
    $text = html_entity_decode((string)preg_replace('/<[^>]+>/u',' ', $html), ENT_QUOTES | ENT_HTML5,'UTF-8');
    $text = trim((string)preg_replace('/\s+/u', ' ', $text));
    preg_match('/От\s+([\d ]+)\s*₽/u', $text, $price);
    preg_match('/Вылет[^·]*?(\d{2}\.\d{2}\.\d{4})/u', $text, $departure);
    tv1582Check(isset($price[1], $departure[1]), 'telegram_price_missing');
    return ['caption_hash'=>tv1582Caption($text), 'photos'=>$photos->length,
        'amount'=>(int)str_replace(' ', '', $price[1]), 'departure'=>$departure[1]];
}

// Same MAX readback rule as monitorEditorPriceLinkVerified in the pinned editor.
// The retained plan records the span in UTF-16 units, as does MAX's markup.
function tv1582PriceLink(array $message, string $text, array $link): bool {
    $start = $link['offset'] ?? null;
    $length = $link['length'] ?? null;
    $url = $link['url'] ?? null;
    $entities = $message['body']['markup'] ?? null;
    if (($message['body']['text'] ?? null) !== $text || !is_array($entities) || !array_is_list($entities)
        || !is_int($start) || $start < 0 || !is_int($length) || $length < 1 || !is_string($url) || $url === '') return false;
    $matches = 0;
    foreach ($entities as $entity) {
        if (!is_array($entity)) return false;
        if (($entity['type'] ?? null) !== 'link') continue;
        $from = $entity['from'] ?? null;
        $span = $entity['length'] ?? null;
        if (!is_int($from) || $from < 0 || !is_int($span) || $span < 1) return false;
        if ($from < $start + $length && $from + $span > $start) {
            if ($from !== $start || $span !== $length || ($entity['url'] ?? null) !== $url) return false;
            $matches++;
        }
    }
    return $matches === 1;
}

function tv1582Max(array $plan, array $max): array {
    $response = ChannelPostApiTransport::buttonRequest('max', 'GET', '/messages/'.$plan['message_id'], [], null);
    if (!empty($response['transport_error']) || (int)($response['http'] ?? 0) !== 200 || !is_array($response['data'] ?? null))
        return ['unavailable'=>true, 'http_status'=>(int)($response['http'] ?? 0)];
    $native = ChannelPostIncomingAdapter::maxSnapshot($response['data']);
    tv1582Check(is_array($native) && ($native['post_url'] ?? null) === TV1582_POSTS['max'], 'max_message_changed');
    $image = $native['attachments'][0] ?? [];
    $sig = ($image['provider'] ?? '').':'.($image['photo_id'] ?? $image['file_unique_id'] ?? '');
    return ['caption_matches_intent'=>($native['text'] ?? null) === $plan['text'],
        'caption_matches_sql'=>($native['text'] ?? null) === $max['snapshot']['text'],
        'price_link_verified'=>is_array($plan['price_link'] ?? null)
            && tv1582PriceLink($response['data'], $plan['text'], $plan['price_link'])
            && ($plan['price_link']['url'] ?? null) === ChannelPostButtonTransport::buttonUrl($max),
        'photo_matches_intent'=>count($native['attachments'] ?? []) === 1 && $sig === $plan['photo_signature'],
        'button_matches_sql'=>ChannelPostIncomingAdapter::containsOnlyButton($native, ChannelPostButtonTransport::buttonUrl($max), $max['channel']['button_text'])];
}

function tv1582Main(): array {
    $decode = static fn(string $raw):array => json_decode($raw, true, 128, JSON_THROW_ON_ERROR);
    $global = TV1582_JOURNALS.'/monitor-price-after-collection-v1.jsonl';
    $state = tv1582Read($global, 4194304, true);
    $op = tv1582Operation($decode($state));
    $childPath = TV1582_JOURNALS.'/'.$op.'/receipt.jsonl';
    $receipt = tv1582Read($childPath, 10485760);
    tv1582Check(str_ends_with($receipt, "\n"), 'child_partial');
    $lines = explode("\n", substr($receipt, 0, -1));
    $child = $decode(end($lines));
    $plan = tv1582Plan($child, $op);
    $observed = $child['monitor_snapshot']['item']['offers'][0];
    tv1582Check(realpath(TV1582_APP) === TV1582_APP && chdir(TV1582_APP), 'application_unavailable');
    ob_start();
    try {
        require TV1582_APP.'/config.php';
        require_once TV1582_APP.'/services/ChannelPostRuntime.php';
        require_once TV1582_APP.'/services/ChannelPostAdminService.php';
        require_once TV1582_APP.'/services/ChannelPostEntryService.php';
    } finally { ob_end_clean(); }
    $pdo = ConversationDb::connection();
    $pdo->exec('START TRANSACTION READ ONLY');
    try {
        $registry = new ChannelPostRegistryService($pdo);
        foreach (TV1582_POSTS as $platform=>$url) {
            $path = TV1582_JOURNALS.'/commercial-hotel-batch-20261103-31-v1/'.$platform.'-'.TV1582_LOGICAL.'-approved.json';
            $original = $decode(tv1582Read($path, 1048576));
            $proof = $original['receipt'] ?? [];
            tv1582Check(($original['state'] ?? null) === 'confirmed' && ($proof['logical_id'] ?? null) === TV1582_LOGICAL
                && ($proof['post_url'] ?? null) === $url && ($proof['platform'] ?? null) === $platform
                && (int)($proof['hotel_id'] ?? 0) === 1582 && ($proof['body_photo_button_verified'] ?? null) === true, 'original_binding_changed');
            $p = $registry->publication((int)$proof['publication_id']);
            tv1582Check(is_array($p) && $p['project_key'] === 'anytour' && $p['platform'] === $platform
                && $p['state'] === 'sent' && $p['external_message_id'] === (string)$proof['message_id']
                && (int)$p['publication_id'] === ($platform === 'max' ? 380 : 378)
                && $p['external_message_id'] === ($platform === 'max' ? TV1582_MAX_MID : '147')
                && $p['snapshot']['post_url'] === $url && is_string($p['snapshot']['text']), 'registry_binding_changed');
            $rows[$platform] = ['publication_id'=>(int)$p['publication_id'], 'version_id'=>(int)$p['version_id'],
                'matches_original_record'=>($p['snapshot']['metadata']['monitor_price_record_id'] ?? null) === substr($op, -64)];
            if ($platform === 'max') $max = $p;
            else $tgCaptionHash = tv1582Caption($p['snapshot']['text']);
        }
    } finally { $pdo->rollBack(); }
    tv1582Check($max['external_message_id'] === $plan['message_id'] && (int)$max['publication_id'] === (int)$plan['publication_id'], 'max_mid_changed');
    try { $maxProof = tv1582Max($plan,$max); }
    catch (Throwable $error) { $maxProof = ['unavailable'=>true]; }
    tv1582Check(tv1582Read($global,4194304,true) === $state && tv1582Read($childPath,10485760) === $receipt, 'operation_changed_during_read');
    $nativeReadAt = gmdate('c');
    try { $public['feeds'] = tv1582Feeds(); }
    catch (Throwable $error) { $public['feeds'] = ['unavailable'=>true]; }
    try {
        $public['telegram'] = tv1582Telegram();
        $public['telegram']['caption_matches_sql'] = $public['telegram']['caption_hash'] === $tgCaptionHash;
    } catch (Throwable $error) { $public['telegram'] = ['unavailable'=>true]; }
    tv1582Check(tv1582Read($global,4194304,true) === $state && tv1582Read($childPath,10485760) === $receipt, 'operation_changed_during_read');
    $entry = reset($child['posts']);
    return ['native_read_at'=>$nativeReadAt, 'inspected_at'=>gmdate('c'), 'run_id'=>TV1582_RUN, 'hotel_id'=>1582, 'operation'=>$op,
        'child_sha256'=>hash('sha256', $receipt), 'manifest_sha256'=>$child['manifest_hash'], 'global_tail_sha256'=>hash('sha256',$state),
        'child_lines'=>count($lines), 'max_child_state'=>in_array($entry['state'] ?? null,
            ['editing_text','text_edit_returned','sent','confirmed','text_edit_requested'], true) ? $entry['state'] : 'other',
        'provider_edit_returned'=>($entry['provider_edit_returned'] ?? null) === true, 'original_price'=>$observed['price'],
        'original_departure'=>$observed['departureDate'], 'original_observed_at'=>$plan['monitor_price']['observed_at'] ?? null,
        'search_id'=>(string)$observed['searchId'], 'registry'=>$rows, 'max'=>$maxProof, 'public'=>$public];
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    if (PHP_SAPI !== 'cli' || $argc !== 1) exit(2);
    ini_set('display_errors','0');
    try {
        $result = tv1582Main();
        $partial = !empty($result['max']['unavailable']) || !empty($result['public']['feeds']['unavailable'])
            || !empty($result['public']['telegram']['unavailable']);
        $result['read_status'] = $partial ? 'partial' : 'observed';
        echo 'PRICE_TV1582_READBACK '.json_encode($result, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE).PHP_EOL;
        exit($partial ? 3 : 0);
    } catch (Throwable $error) {
        $code = $error instanceof DomainException && preg_match('/\A[a-z_]{1,64}\z/D',$error->getMessage()) ? $error->getMessage() : 'readback_failed';
        echo 'PRICE_TV1582_READBACK '.json_encode(['error'=>$code, 'run_id'=>TV1582_RUN]).PHP_EOL;
        exit(2);
    }
}
