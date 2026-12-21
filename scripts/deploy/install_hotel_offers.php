<?php
/** CLI-only receiver. Never copied to the document root. */
declare(strict_types=1);

const OFFERS_DATA = '/var/www/anytoour/data';
const OFFERS_FILES = ['hotel-offers-ids-v1.json', 'hotel-offers-core-v1.php', 'hotel-offers-v1.php'];
const OFFERS_DEPS = [
    'db-v1.php'=>'c1c841d38c62845bc36e559183da17e0411c1c5bdd909517ffc02b5fbb1e2f13',
    'hotel-monitor-prices-v1.php'=>'d5d4734d997711ba0e98b530116aa8efee98efef8d9a21b963824f9f3702e9a9',
];

function offers_need(bool $ok, string $reason): void {
    if (!$ok) throw new RuntimeException('stop_'.$reason);
}

function offers_verify(string $file, string $digest): void {
    clearstatcache(true, $file);
    offers_need(realpath($file)===$file && is_file($file) && hash_file('sha256',$file)===$digest, 'readback');
}

function offers_dependencies(string $data): array {
    $proof = [];
    foreach (OFFERS_DEPS as $name=>$digest) {
        $file = $data.'/'.$name;
        offers_verify($file,$digest);
        $proof[] = [fileinode($file),filemtime($file),filectime($file)];
    }
    return $proof;
}

function offers_preflight(string $data): array {
    $proof = offers_dependencies($data);
    require_once $data.'/db-v1.php';
    $db = v2_data_db();
    $db->exec('START TRANSACTION READ ONLY');
    try {
        $columns = $db->query("SELECT COLUMN_NAME FROM information_schema.STATISTICS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_price_observations'
            AND INDEX_NAME = 'idx_price_segment' AND SUB_PART IS NULL AND INDEX_TYPE = 'BTREE'
            ORDER BY SEQ_IN_INDEX")->fetchAll(PDO::FETCH_COLUMN);
        offers_need($columns === ['departure_id','hotel_id','nights','adults','children_count','meal_id','observed_at'], 'index');
        $clock = $db->query("SELECT COLUMN_NAME FROM information_schema.STATISTICS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_price_observations'
            AND INDEX_NAME = 'idx_price_observed_at' AND SUB_PART IS NULL AND INDEX_TYPE = 'BTREE'
            ORDER BY SEQ_IN_INDEX")->fetchAll(PDO::FETCH_COLUMN);
        offers_need($clock===['observed_at'], 'clock_index');
        return $proof;
    } finally {
        $db->exec('ROLLBACK');
    }
}

function offers_warm(string $entry): string {
    $out = [];
    exec('/usr/bin/timeout --kill-after=5 900 /usr/bin/php '.escapeshellarg($entry).' --warm 2>/dev/null', $out, $rc);
    offers_need($rc===0 && count($out)===1
        && preg_match('/^HOTEL_OFFERS_READY total=1330 priced=(\d{1,4}) empty=(\d{1,4})$/D',$out[0],$m)
        && (int)$m[1]>0 && (int)$m[1]+(int)$m[2]===1330, 'warm');
    return $out[0];
}

function offers_install(string $mode, array $files, bool $restorePrevious=false): void {
    umask(0077);
    $base = OFFERS_DATA;
    $data = $base.'/www/anytoour.ru/data';
    $cache = $base.'/anytour-hotel-offers-v1';
    $entry = $data.'/hotel-offers-v1.php';
    offers_need(PHP_SAPI==='cli' && in_array($mode,['install','disable'],true)
        && array_keys($files)===OFFERS_FILES, 'scope');
    offers_need(realpath($base)===$base && realpath($data)===$data
        && is_dir($data) && is_writable($data) && !(fileperms($data)&0002), 'target');
    $guard = fopen($data,'rb');
    offers_need($guard && flock($guard, LOCK_EX|LOCK_NB), 'busy');
    $digests = array_column($files,0);
    $release = hash('sha256',implode(' ',$digests));
    if ($mode==='disable') {
        // Never need working DB access for an emergency stop. Preserve the private cache and helpers.
        foreach ($files as $name=>[$sha]) offers_verify($data.'/'.$name,$sha);
        offers_need(unlink($entry) && !file_exists($entry) && !is_link($entry), 'disable');
        echo "HOTEL_OFFERS_DISABLED $release\n";
        return;
    }
    $proof = offers_preflight($data);
    $existing = [];
    foreach ($files as $name=>[$sha]) {
        $dest = $data.'/'.$name;
        if (file_exists($dest) || is_link($dest)) {
            offers_verify($dest,$sha);
            $existing[] = $name;
        }
    }
    offers_need(in_array($existing,[[],array_slice(OFFERS_FILES,0,2),OFFERS_FILES],true), 'partial_install');
    // A previous, explicitly selected release may only restore its disabled endpoint.
    if ($restorePrevious) offers_need($existing===array_slice(OFFERS_FILES,0,2), 'not_disabled');
    if (!is_dir($cache)) offers_need(!is_link($cache) && mkdir($cache,0700), 'mkdir');
    offers_need(realpath($cache)===$cache && (fileperms($cache)&0777)===0700 && is_writable($cache)
        && fileowner($cache)===fileowner(dirname($data)) && stat($cache)['dev']===stat($data)['dev']
        && disk_free_space($cache)>=64*1024*1024, 'cache');
    $staged = $created = [];
    try {
        foreach ($files as $name=>[$sha,$encoded]) {
            $bytes = base64_decode($encoded,true);
            offers_need($bytes!==false && hash('sha256',$bytes)===$sha, 'payload');
            $tmp = tempnam($cache,'stage-');
            offers_need($tmp && dirname($tmp)===$cache, 'stage');
            $staged[$name] = $tmp;
            offers_need(fileowner($tmp)===fileowner($cache) && file_put_contents($tmp,$bytes)===strlen($bytes) && chmod($tmp,0644), 'write');
            offers_verify($tmp,$sha);
            if (str_ends_with($name,'.php')) {
                exec('/usr/bin/php -l '.escapeshellarg($tmp).' 2>/dev/null',$out,$rc);
                offers_need($rc===0, 'lint');
            } else {
                json_decode($bytes,true,16,JSON_THROW_ON_ERROR);
            }
        }
        foreach ($staged as $name=>$tmp) {
            $dest = $data.'/'.$name;
            if ($dest===$entry) {
                // Both helpers are in place. Warm from outside the web root before publishing the entry point.
                $ready = offers_warm($tmp);
                offers_need(offers_dependencies($data)===$proof, 'concurrent_delivery');
                foreach (array_slice(OFFERS_FILES,0,2) as $helper) offers_verify($data.'/'.$helper,$files[$helper][0]);
            }
            if (!in_array($name,$existing,true)) {
                offers_need(link($tmp,$dest), 'publish');
                $created[$name]=$dest;
            }
            offers_verify($dest,$files[$name][0]);
        }
        echo "$ready\nHOTEL_OFFERS_INSTALLED $release\n";
    } catch (Throwable $failure) {
        foreach (array_reverse($created,true) as $name=>$dest) {
            clearstatcache(true,$dest);
            if (realpath($dest)!==$dest || fileinode($dest)!==fileinode($staged[$name])
                || hash_file('sha256',$dest)!==$files[$name][0] || !unlink($dest)) {
                throw new RuntimeException('stop_rollback_conflict');
            }
        }
        throw $failure;
    } finally {
        foreach ($staged as $tmp) unlink($tmp);
    }
}
