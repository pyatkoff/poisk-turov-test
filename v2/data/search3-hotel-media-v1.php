<?php
/** Optional, read-only presentation hints. Do not mix them into versioned profiles. */
declare(strict_types=1);

function search3_photo_sets(array $packet, string $directory): array
{
    if (!is_dir($directory)) return [];
    $shards = $sets = [];
    $items = $packet['items'] ?? [$packet['item'] ?? []];
    if (!is_array($items)) return [];
    foreach ($items as $hotel) {
        if (!is_array($hotel)) continue;
        $images = is_array($hotel['images'] ?? null) ? array_slice($hotel['images'], 0, 4) : [];
        array_unshift($images, $hotel['primaryImage'] ?? null);
        foreach ($images as $value) {
            $url = is_array($value) ? ($value['url'] ?? $value['src'] ?? null) : $value;
            if (!is_string($url) || strlen($url) > 512 || isset($sets[$url])
                || !preg_match('~\Ahttps://static\.tourvisor\.ru/hotel_pics/verybig/[1-9][0-9]?/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.jpg\z~D', $url)) continue;
            $key = hash('sha256', $url);
            $shard = substr($key, 0, 2);
            if (!isset($shards[$shard])) {
                $file = "$directory/$shard.json";
                $bytes = is_file($file) && !is_link($file) ? @file_get_contents($file, false, null, 0, 1048577) : false;
                $index = is_string($bytes) && strlen($bytes) <= 1048576 ? json_decode($bytes, true, 3) : null;
                $shards[$shard] = is_array($index) ? $index : [];
            }
            $digest = $shards[$shard][$key] ?? null;
            if (!is_string($digest) || !preg_match('/\A[a-f0-9]{32}\z/D', $digest)) continue;
            // Do not announce a partial media installation. A CDN failure
            // after this check is handled independently by the browser.
            $base = $directory . '/' . substr($digest, 0, 2) . '/' . $digest;
            foreach ([64, 128, 384, 768] as $width) {
                $variant = $base . '-' . $width . '.webp';
                if (!is_file($variant) || is_link($variant) || !@filesize($variant)) continue 2;
            }
            $sets[$url] = $digest;
        }
    }
    return $sets;
}
