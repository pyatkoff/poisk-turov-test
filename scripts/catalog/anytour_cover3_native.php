<?php
/** Private native evidence only. A matching supplier row never grants a link or import. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

final class AnyTourCover3Native
{
    // Frozen catalogue and profile names, Egyptian region and category from the #5739 readback.
    private const HOTELS = [
        151784 => ['FANTAZIA ROYAL RESORT MARSA ALAM',11,5],
        162300 => ['QUEEN SHARM RESORT',6,4],
        151010 => ['ANANEA HURGHADA RESORT',5,4],
    ];

    private static function need(bool $ok): void
    {
        if (!$ok) throw new RuntimeException('cover3_native_guard');
    }

    private static function number(mixed $v): ?int
    {
        if (!is_int($v) && !is_string($v)) return null;
        $n = (int)$v;
        return $n > 0 && $n <= 4294967295 && (string)$n === (string)$v ? $n : null;
    }

    private static function json(array $value): string
    {
        return json_encode($value,JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }

    private static function store(string $path, string $json): void
    {
        $bytes = $json."\n";
        $fp = fopen($path,'xb');
        self::need($fp !== false);
        try {
            $s = fstat($fp);
            self::need($s && ($s['mode'] & 0777) === 0600 && $s['nlink'] === 1);
            self::need(fwrite($fp,$bytes) === strlen($bytes) && fflush($fp) && fsync($fp));
        } finally { fclose($fp); }
        self::need(realpath($path) === $path && file_get_contents($path) === $bytes);
    }

    private static function photos(array $hotel, int $id): array
    {
        $images = $hotel['images'] ?? [];
        $list = [$hotel['primaryImage'] ?? null, $hotel['picturelink'] ?? null];
        if (is_array($images) && array_is_list($images)) {
            foreach ($images as $image) {
                if (is_array($image)) {
                    $list[] = $image['url'] ?? null;
                    $list[] = $image['src'] ?? null;
                } else {
                    $list[] = $image;
                }
            }
        }
        $out = [];
        foreach ($list as $value) {
            if (!is_string($value) || trim($value) !== $value) continue;
            $url = v2_hotel_detail_https_url($value);
            if ($url === null || !preg_match('~\Ahttps://static\.tourvisor\.ru/hotel_pics/(?:main400/'.$id
                .'\.jpg|(?:verybig|big|medium|small)/1/[A-Za-z0-9_-]{1,200}\.(?:jpg|jpeg|png|webp))\z~D',$url)) continue;
            // Known distinct properties in these same regions. A slug never proves identity.
            if ($id === 162300 && stripos($url,'/queen-sharm-resort-view-') !== false) continue;
            if ($id === 151784 && preg_match('~/(?:shores-)?fantazia-[0-9]+\.~i',$url)) continue;
            $out[$url] = true;
            if (count($out) === 10) break;
        }
        return array_keys($out);
    }

    private static function evidence(array &$row, array $payload, string $dir): void
    {
        $id = $row['id'];
        $row['outcome'] = 'identity_hold';
        $h = array_is_list($payload) ? (count($payload) === 1 ? $payload[0] : null) : $payload;
        if (!is_array($h) || self::number($h['id'] ?? null) !== $id) return;
        $raw = self::json($h);
        // Never persist an authentication or error response as a hotel object.
        if (strlen($raw) > 1048576 || preg_match('~"(?:errors?|authorization|(?:access[_-]?|refresh[_-]?)?token|jwt|password)"\s*:|Bearer\s~i',$raw)
            || str_contains($raw,v2_data_tourvisor_token())) return;
        self::store("$dir/$id-response.json",$raw);
        $row['rawSha256'] = hash('sha256',$raw);
        [$expectedName,$region,$category] = self::HOTELS[$id];
        $name = is_string($h['name'] ?? null) ? strtoupper(trim($h['name'])) : '';
        $row['nameSha256'] = $name === '' ? null : hash('sha256',$name);
        $row['countryId'] = self::number($h['country']['id'] ?? null);
        $row['regionId'] = self::number($h['region']['id'] ?? null);
        if ($name !== $expectedName || v2_hotel_detail_is_generic_product_name($name)
            || $row['countryId'] !== 1 || $row['regionId'] !== $region) return;
        foreach ([[$h,'countryId',1],[$h,'regionId',$region],[$h,'hotelId',$id],
                  [$h['region'],'countryId',1],[$h['subRegion'] ?? null,'regionId',$region],
                  [$h['subRegion'] ?? null,'countryId',1],[$h,'category',$category]] as [$obj,$key,$expected]) {
            if (isset($obj[$key]) && self::number($obj[$key]) !== $expected) return;
        }
        // TV19 Egypt bounds. Absent coordinates and the provider's 0,0 sentinel add no evidence.
        $lat = v2_hotel_detail_float($h['common']['latitude'] ?? null);
        $lon = v2_hotel_detail_float($h['common']['longitude'] ?? null);
        if (($lat !== null && $lat != 0 && ($lat < 21 || $lat > 33))
            || ($lon !== null && $lon != 0 && ($lon < 24 || $lon > 37))) return;
        $row['photos'] = self::photos($h,$id);
        $row['outcome'] = $row['photos'] ? 'verified' : 'no_media';
    }

    /** Caller holds the LOCAL daily lock and checks the database scope and cooldown. */
    public static function acquire(string $dir, array $ids): array
    {
        self::need(function_exists('mb_strtolower') && function_exists('mb_substr') && function_exists('curl_init'));
        return self::batch($dir,$ids,static fn(int $id): array => v2_data_tv_get('/hotels/'.$id));
    }

    private static function batch(string $dir, array $ids, callable $fetch): array
    {
        $roster = array_keys(self::HOTELS);
        self::need(is_dir($dir) && realpath($dir) === $dir && (fileperms($dir) & 0777) === 0700
            && (umask() & 0077) === 0077 && $ids === array_values(array_filter($roster,
                static fn(int $id): bool => in_array($id,$ids,true)))
            && v2_data_tv_max_attempts() === 1 && v2_data_tv_http_attempt_count() === 0
            && v2_data_tourvisor_token() !== '');
        foreach ($roster as $id) {
            foreach (['started','response','result'] as $kind) {
                $path = "$dir/$id-$kind.json";
                self::need(!file_exists($path) && !is_link($path));
            }
        }
        $deadline = hrtime(true) + 600_000_000_000;
        $attempted = $errors = $previous = 0;
        $rows = [];
        $stop = null;
        foreach ($ids as $id) {
            $row = ['id'=>$id,'outcome'=>'deferred','attempted'=>false,'observedAt'=>null,
                'rawSha256'=>null,'nameSha256'=>null,'countryId'=>null,'regionId'=>null,'photos'=>[]];
            if (!$stop && hrtime(true) >= $deadline) $stop = 'deadline';
            if ($stop) { $rows[] = $row; continue; }
            $remaining = $previous + 600_000_000 - hrtime(true);
            if ($remaining > 0) usleep((int)ceil($remaining/1000));
            self::need($attempted < count($ids) && v2_data_tv_max_attempts() === 1
                && v2_data_tv_http_attempt_count() === $attempted);
            self::store("$dir/$id-started.json",self::json(['id'=>$id,'started'=>time(),'attempt'=>++$attempted]));
            $row['attempted'] = true;
            $previous = hrtime(true);
            $payload = null;
            try {
                $payload = $fetch($id);
            } catch (RuntimeException $e) {
                if (preg_match('/^Tourvisor HTTP ([1345][0-9]{2}) after 1 attempt\(s\)$/D',$e->getMessage(),$m)) {
                    $row['outcome'] = 'http_'.$m[1];
                    if (in_array($m[1],['401','403','429'],true)) $stop = 'provider_stop';
                } elseif (str_starts_with($e->getMessage(),'Tourvisor connection error after 1 attempts:')
                    || $e->getMessage() === 'Invalid Tourvisor JSON response') {
                    $row['outcome'] = 'source_error';
                } else { throw new RuntimeException('cover3_native_unknown'); }
            }
            self::need(v2_data_tv_http_attempt_count() === $attempted);
            $row['observedAt'] = time();
            if ($payload !== null) self::evidence($row,$payload,$dir);
            self::store("$dir/$id-result.json",self::json($row));
            $errors = in_array($row['outcome'],['verified','no_media'],true) ? 0 : $errors+1;
            if ($errors >= 3) $stop ??= 'three_errors';
            $rows[] = $row;
        }
        return compact('attempted','stop','rows');
    }
}
