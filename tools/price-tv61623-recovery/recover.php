<?php
declare(strict_types=1);

// Loaded with the authenticated native PRICE hook's declarations only.
const RECOVERY_TV = 61623;
const ORIGINAL_RUN = '45930672851';
const ORIGINAL_OPERATION = 'commercial-monitor-price-h61623-ca67adee35e5a6b8a38fd7dcd705f5ccf3cb2326c27041e4224627c3709218c8';
const PRIOR_RECORD = '53f7ecce7d4333ccc2cfe67dd94f9047663b34806b65bfce36d7f771f742194f';
const ORIGINAL_CHILD_SHA = '24863d0c50ed86c299056e18d7de2e2f3f5d3cab80c41ab4f7f7c8fed0f9e85d';
const ORIGINAL_MANIFEST_SHA = '5b655d5637eb8d8c5f211a25b194c0f09153420b3fd48be4de8130cb4a2fc990';
const ORIGINAL_TAIL_SHA = 'a4b3b3a4d62873f429bdc4ec4be1114c82e220b05b67917654d355e6d31a034b';
const ORIGINAL_TAIL_OFFSET = 3169329552;
const ORIGINAL_JOURNAL_BYTES = 3177718160;
const ORIGINAL_CAPTION_SHA = 'f129340663ba1db4a45fdac131e3a57dc06347b99ef55c45c06bedd23f6dee11';
const FEEDS = [
    'hotel-posts-max.xml' => '06111cc224f894a4f4906b2fe00404848047f7c898ac16bd6abc97f2ccf08848',
    'hotel-posts-telegram.xml' => '3f89a8fa481735753c626149c27ab43cbcfeda9990f98e81e4422a27ed51a257',
    'hotel-posts-all.xml' => 'fe8d7ed936187023c3ecfca2ad32b368ae8c68add9813887fe0ca8ad7c20d8d0',
];

function recoveryOpen(string $path, string $mode, int $flag) {
    hook_need(realpath($path) === $path && is_file($path), 'recovery_path_changed');
    $file = fopen($path, $mode);
    hook_need(is_resource($file) && flock($file, $flag | LOCK_NB), 'recovery_editor_or_child_busy');
    $opened = fstat($file);
    $named = lstat($path);
    hook_need($opened['dev'] === $named['dev'] && $opened['ino'] === $named['ino'], 'recovery_inode_changed');
    return $file;
}

function recoveryState($file): array {
    hook_need(fstat($file)['size'] === ORIGINAL_JOURNAL_BYTES
        && fseek($file, ORIGINAL_TAIL_OFFSET) === 0, 'recovery_global_length_changed');
    $tail = stream_get_contents($file, ORIGINAL_JOURNAL_BYTES - ORIGINAL_TAIL_OFFSET);
    hook_need(is_string($tail) && str_ends_with($tail, "\n")
        && hash_equals(ORIGINAL_TAIL_SHA, hash('sha256', $tail)), 'recovery_global_tail_changed');
    $lines = explode("\n", substr($tail, -1048576, -1));
    hook_need(count($lines) > 1, 'recovery_global_line_missing');
    return json_decode(end($lines), true, 256, JSON_THROW_ON_ERROR);
}

function recoveryTransition(array $state, string $freshOperation, string $execution, int $now): array {
    $pending = $state['pending'] ?? [];
    $cycle = $state['nightly_cycle'] ?? [];
    $key = 'run:'.ORIGINAL_RUN;
    hook_need(($state['schema'] ?? null) === 1 && count($state['completed'] ?? []) === 846
        && empty($state['holds']) && !isset($state['reconciled_interruptions'][$key])
        && ($pending['tourvisor_hotel_id'] ?? null) === RECOVERY_TV
        && ($pending['operation'] ?? null) === ORIGINAL_OPERATION && ($pending['phase'] ?? null) === 'post_started'
        && ($pending['child_failure']['error'] ?? null) === 'max_read_failed'
        && ($pending['child_failure']['exit_code'] ?? null) === 2
        && ($cycle['collector_run_id'] ?? null) === ORIGINAL_RUN && ($cycle['state'] ?? null) === 'started',
        'recovery_original_cycle_changed');
    hook_need($freshOperation !== ORIGINAL_OPERATION
        && preg_match('/\Acommercial-monitor-price-h61623-[a-f0-9]{64}\z/D', $freshOperation) === 1
        && preg_match('/\A[1-9][0-9]+\z/D', $execution) === 1 && $execution !== ORIGINAL_RUN,
        'recovery_successor_changed');

    $state['reconciled_interruptions'][$key] = [
        'state' => 'interrupted_reconciled',
        'reason' => 'max_edit_verified_original_price_expired_before_other_writes',
        'original_cycle' => $cycle,
        'original_pending' => $pending,
        'max_outcome' => 'original_provider_caption_verified',
        'telegram_outcome' => 'prior_caption_verified',
        'feed_preimage_sha256' => FEEDS,
        'original_journal_tail_sha256' => ORIGINAL_TAIL_SHA,
        'original_child_sha256' => ORIGINAL_CHILD_SHA,
        'successor_operation' => $freshOperation,
        'recovery_run_id' => $execution,
        'reconciled_at' => gmdate('c', $now),
    ];
    $state['nightly_cycle'] = null;
    $state['pending'] = [
        'tourvisor_hotel_id' => RECOVERY_TV,
        'operation' => $freshOperation,
        'phase' => 'post_started',
        'at' => gmdate('c', $now),
        'collector_cycle' => null,
        'supersedes_operation' => ORIGINAL_OPERATION,
    ];
    return $state;
}

function recoveryEditor(string $editor): string {
    // The native editor still validates the registry preimage normally. For the
    // single MAX provider read, verify the already-applied original intent instead.
    $needle = <<<'MATCH'
            if($platform==='max'){$actual=ChannelPostIncomingAdapter::maxSnapshot(readMax($mid));need(is_array($actual)&&($actual['text']??'')===$snap['text']&&photoSignature($actual)===photoSignature($snap)&&($actual['post_url']??'')===($snap['post_url']??''),'existing_max_readback_changed');}
MATCH;
    $replacement = <<<'REPLACEMENT'
            if ($platform === 'max') {
                $original = RECOVERY_MAX_PREIMAGE;
                $message = readMax($mid);
                $actual = ChannelPostIncomingAdapter::maxSnapshot($message);
                need($monitorMode && APPROVED_UPDATE_TOURVISOR_ID === 61623 && !$done
                    && $id === $original['publication_id'] && $mid === $original['message_id']
                    && (int)$p['version_id'] === $original['old_version_id']
                    && ($snap['post_url'] ?? null) === $original['post_url']
                    && photoSignature($snap) === $original['photo_signature']
                    && is_array($actual) && snapshotMatches($p, $actual, $original)
                    && monitorEditorPriceLinkVerified('max', $message, $original['text'], $original['price_link']),
                    'recovery_original_max_preimage_changed');
            }
REPLACEMENT;
    hook_need(substr_count($editor, $needle) === 1, 'recovery_native_editor_changed');
    return str_replace($needle, $replacement, $editor);
}

function recoveryProjection(array $context, array $row, array $price): array {
    $item = array_intersect_key($row, array_flip(['key','hotel_id','tourvisor_hotel_id','logical_id','original_publication_operation','cover_sha256']));
    foreach (['legacy_proof', 'caption_proof'] as $field) {
        if (isset($row[$field])) {
            $item[$field] = $row[$field];
            $item['posts'] = $row['posts'];
        }
    }
    $item['channel_texts'] = [];
    foreach ($context as $platform => $publication) {
        $text = monitor_hook_draft($row['templates'][$platform], $price);
        $old = $publication['snapshot']['text'];
        $item['channel_texts'][$platform] = [
            'old_text' => $old, 'old_text_sha256' => hash('sha256', $old),
            'new_text' => $text, 'new_text_sha256' => hash('sha256', $text),
            'expected_version_id' => (int)$publication['version_id'],
            'expected_post_url' => $row['posts'][$platform],
        ];
        if (!isset($item['legacy_proof']) && !isset($item['caption_proof'])) {
            $item['channel_texts'][$platform]['original_text_sha256'] = $row['original_text_sha256'];
        }
    }
    return $item;
}

function recoveryMain(bool $apply, string $execution, string $runtime, array $telegram): array {
    $out = ['ok'=>false, 'mode'=>$apply ? 'apply' : 'inspect', 'new_posts'=>0,
        'updated_pairs'=>0, 'supplier_calls'=>0, 'stage'=>'preflight'];
    $global = $child = null;
    try {
        $app = '/var/www/anytoour/data/www/app.anytoour.ru';
        $root = '/var/www/anytoour/data/channel-post-operations';
        hook_need(preg_match('/\A[a-f0-9]{40}\z/D', $runtime) === 1
            && realpath($app) === $app && chdir($app) && hook_runtime() === $runtime, 'recovery_runtime_changed');
        $global = recoveryOpen($root.'/monitor-price-after-collection-v1.jsonl', $apply ? 'r+b' : 'rb', $apply ? LOCK_EX : LOCK_SH);
        $state = recoveryState($global);
        $child = recoveryOpen($root.'/'.ORIGINAL_OPERATION.'/receipt.jsonl', 'rb', LOCK_SH);
        $raw = stream_get_contents($child, 21986);
        hook_need(is_string($raw) && strlen($raw) === 21985
            && hash_equals(ORIGINAL_CHILD_SHA, hash('sha256', $raw)), 'recovery_original_child_changed');
        $original = monitor_hook_parse_journal($raw, ORIGINAL_OPERATION);
        $entry = reset($original['posts']);
        $plan = $entry['plan'] ?? [];
        hook_need(($original['manifest_hash'] ?? null) === ORIGINAL_MANIFEST_SHA && count($original['posts']) === 1
            && empty($original['complete']) && ($entry['state'] ?? null) === 'text_edit_returned'
            && ($entry['provider_edit_returned'] ?? null) === true && ($plan['platform'] ?? null) === 'max'
            && ($plan['publication_id'] ?? null) === 1905 && ($plan['old_version_id'] ?? null) === 15457
            && ($plan['post_url'] ?? null) === 'https://max.ru/channel_anytour/AaHqSmdWAtI',
            'recovery_original_provider_intent_changed');

        $roster = json_decode(gzdecode(base64_decode(HOOK_ROSTER_GZIP_B64, true)), true, 64, JSON_THROW_ON_ERROR)['rows'];
        $rows = array_values(array_filter($roster, static fn(array $r) => $r['tourvisor_hotel_id'] === RECOVERY_TV));
        hook_need(count($rows) === 1 && $original['feed_binding'] === $rows[0]['feed_binding'], 'recovery_roster_changed');
        $row = $rows[0];
        ob_start();
        try {
            require $app.'/config.php';
            require_once $app.'/services/ChannelPostRuntime.php';
            require_once $app.'/services/ChannelPostAdminService.php';
        } finally {
            ob_end_clean();
        }
        $registry = new ChannelPostRegistryService(ConversationDb::connection());
        $context = hook_context($row, $registry);
        foreach (['max'=>[1905,15457], 'telegram'=>[1895,15458]] as $platform => [$id,$version]) {
            $p = $context[$platform];
            hook_need((int)$p['publication_id'] === $id && (int)$p['version_id'] === $version
                && empty($p['claim_token']) && ($p['snapshot']['metadata']['monitor_price_record_id'] ?? null) === PRIOR_RECORD,
                'recovery_prior_registry_changed');
        }
        $max = $context['max'];
        $registeredImage = $max['snapshot']['attachments'][0] ?? [];
        $registeredPhoto = ($registeredImage['provider'] ?? '').':'.($registeredImage['photo_id'] ?? $registeredImage['file_unique_id'] ?? '');
        hook_need(count($max['snapshot']['attachments'] ?? []) === 1 && $registeredPhoto === $plan['photo_signature'],
            'recovery_original_max_registry_photo_changed');
        $mid = $max['external_message_id'];
        hook_need($mid === $plan['message_id'] && preg_match('/\A[A-Za-z0-9_.-]{1,191}\z/D', $mid) === 1,
            'recovery_original_max_identity_changed');
        $response = ChannelPostApiTransport::buttonRequest('max', 'GET', '/messages/'.$mid, [], null);
        hook_need(empty($response['transport_error']) && (int)$response['http'] === 200 && is_array($response['data']),
            'recovery_max_read_failed');
        $actual = ChannelPostIncomingAdapter::maxSnapshot($response['data']);
        $image = $actual['attachments'][0] ?? [];
        $photo = ($image['provider'] ?? '').':'.($image['photo_id'] ?? $image['file_unique_id'] ?? '');
        hook_need(is_array($actual) && $actual['post_url'] === $plan['post_url'] && $actual['text'] === $plan['text']
            && $actual['text'] !== $max['snapshot']['text'] && count($actual['attachments']) === 1
            && $photo === $plan['photo_signature']
            && ChannelPostIncomingAdapter::containsOnlyButton($actual, ChannelPostButtonTransport::buttonUrl($max), $max['channel']['button_text']),
            'recovery_original_max_effect_changed');
        hook_need(($telegram['id'] ?? null) === 'any_toour/871' && ($telegram['caption_sha'] ?? null) === ORIGINAL_CAPTION_SHA
            && ($telegram['one_photo'] ?? null) === true
            && ($telegram['caption_sha'] ?? null) === hash('sha256', trim((string)preg_replace('/\s+/u', ' ', $context['telegram']['snapshot']['text']))),
            'recovery_telegram_preimage_changed');
        foreach (FEEDS as $name => $digest) {
            hook_need(hash_equals($digest, hash('sha256', hook_read($app.'/feed/'.$name, 4000000)))
                && hash_equals($digest, hash('sha256', hook_get('https://app.anytoour.ru/feed/'.$name))),
                'recovery_feed_preimage_changed');
        }
        try {
            monitor_price_observation($original['monitor_snapshot'], RECOVERY_TV, time(), false);
            throw new RuntimeException('recovery_original_still_eligible');
        } catch (RuntimeException $e) {
            hook_need($e->getMessage() === 'monitor_price_expired', 'recovery_original_expiry_unverified');
        }

        $today = new DateTimeImmutable('today', new DateTimeZone('Europe/Moscow'));
        $snapshot = hook_snapshots([$row], $today)[RECOVERY_TV];
        $price = monitor_price_observation($snapshot, RECOVERY_TV, time());
        hook_need(monitor_price_time($price['observed_at']) > monitor_price_time($plan['monitor_price']['observed_at'])
            && $price['offer']['departureDate'] > $today->format('Y-m-d'), 'recovery_fresh_successor_unavailable');
        $operation = monitor_price_operation($price);
        hook_need(hook_journal($operation) === null, 'recovery_successor_already_exists');
        $next = recoveryTransition($state, $operation, $execution, time());
        $article = recoveryProjection($context, $row, $price);
        $payload = ['operation'=>$operation, 'price_basis'=>'scheduled_monitor_result','monitor_snapshot'=>$snapshot,
            'button_text'=>'✈️ Узнать стоимость тура', 'feed_binding'=>$row['feed_binding'], 'rows'=>[$article]];
        $manifest = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        $editor = recoveryEditor(base64_decode(HOOK_EDITOR_B64, true));
        hook_need(monitorEditorPriceLinkVerified('max', $response['data'], $plan['text'], $plan['price_link']),
            'recovery_original_max_link_changed');
        $out['verified_at'] = gmdate('c');
        $out['runtime_sha'] = $runtime;
        $out['record_id'] = $price['record_id'];
        $out['price'] = $price['price'];
        $out['observed_at'] = $price['observed_at'];
        $out['departure'] = $price['offer']['departureDate'];
        $out['operation'] = $operation;
        $out['original_operation'] = ORIGINAL_OPERATION;
        if (!$apply) {
            $out['stage'] = 'preflight_verified';
            $out['ok'] = true;
            return $out;
        }

        hook_need(hook_runtime() === $runtime && recoveryState($global) === $state, 'recovery_admission_changed');
        monitor_price_observation($snapshot, RECOVERY_TV, time());
        $out['stage'] = 'handoff_started';
        hook_append($global, $next);
        $out['stage'] = 'post_edit';
        $failure = null;
        $receipt = hook_child($editor, [
            'EXPECTED_INSTALLED_SHA'=>$runtime, 'APPROVED_UPDATE_OPERATION'=>$operation,
            'APPROVED_UPDATE_TOURVISOR_ID'=>RECOVERY_TV, 'APPROVED_UPDATE_HOTEL_ID'=>$row['hotel_id'],
            'APPROVED_UPDATE_KEY_B64'=>base64_encode($row['key']), 'APPROVED_UPDATE_LOGICAL_B64'=>base64_encode($row['logical_id']),
            'APPROVED_MANIFEST_SHA256'=>hash('sha256', $manifest), 'MANIFEST_BASE64'=>base64_encode($manifest),
            'RECOVERY_MAX_PREIMAGE'=>$plan,
        ], $failure);
        hook_need(($receipt['commercial_text_updates'] ?? null) === 2 && ($receipt['new_posts_created'] ?? null) === 0,
            'recovery_successor_editor_receipt_incomplete');
        $out['posts_verified_at'] = gmdate('c');
        $out['stage'] = 'feed';
        hook_need(hook_finish_feed($next, $global, $runtime, $out) === 'feed_completed'
            && $next['pending'] === null && ($next['completed'][RECOVERY_TV]['operation'] ?? null) === $operation,
            'recovery_successor_feed_unverified');
        $out['stage'] = 'complete';
        $out['updated_pairs'] = 1;
        $out['completed_at'] = gmdate('c');
        $out['ok'] = true;
    } catch (Throwable $e) {
        $out['error'] = preg_match('/\A[a-z0-9_]+\z/D', $e->getMessage()) ? $e->getMessage() : 'recovery_unexpected_error';
    } finally {
        if (is_resource($child)) fclose($child);
        if (is_resource($global)) fclose($global);
    }
    return $out;
}
