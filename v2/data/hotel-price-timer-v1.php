<?php
/** Private CLI entry for an unattended catch-up when the hourly collector has missed its turn. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

function hotel_price_timer_command(array $command): array
{
    $proc = proc_open($command, [0=>['file','/dev/null','r'],1=>['pipe','w'],2=>['redirect',1]], $pipes);
    if (!is_resource($proc)) throw new RuntimeException('process_unavailable');
    $output = stream_get_contents($pipes[1]);
    fclose($pipes[1]);
    return [proc_close($proc), $output];
}

function hotel_price_timer_crontab(): string
{
    [$code, $body] = hotel_price_timer_command(['/usr/bin/env','LC_ALL=C','crontab','-l']);
    if ($code === 0) return $body;
    if ($code === 1 && preg_match('/\Ano crontab for [^\r\n]+\s*\z/', $body)) return '';
    throw new RuntimeException('cannot_read_service_crontab');
}

function hotel_price_timer_proposed_cron(string $existing, string $entry, ?string $warm = null): string
{
    $count = $preparers = 0;
    foreach (explode("\n", $existing) as $line) {
        if (trim($line) === '' || str_starts_with(ltrim($line), '#')) continue;
        if ($line === $warm) { ++$preparers; continue; }
        if (str_contains($line,'--prepare-journal')) throw new RuntimeException('another_preparer_present');
        if ($line === $entry) { ++$count; continue; }
        if (str_contains($line,'hotel-price-timer-v1.php') || str_contains($line,'top500-daily-collector-v1.php'))
            throw new RuntimeException('another_hotel_price_timer_present');
    }
    if ($count > 1 || $preparers > 1) throw new RuntimeException('duplicate_hotel_price_timer');
    if ($warm !== null && !$preparers) {
        $existing = hotel_price_timer_proposed_cron($existing, $entry);
        return $existing.(str_ends_with($existing,"\n") ? "" : "\n").$warm."\n";
    }
    if ($count === 1) return $existing;
    return $existing.($existing !== '' && !str_ends_with($existing,"\n") ? "\n" : '').$entry."\n";
}

function hotel_price_timer_save(string $path, array $row): void
{
    $temp = tempnam(dirname($path), '.receipt-');
    if (!$temp) throw new RuntimeException('cannot_create_receipt');
    try {
        $json = json_encode($row, JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES)."\n";
        if (file_put_contents($temp, $json) !== strlen($json) || !rename($temp,$path))
            throw new RuntimeException('cannot_save_receipt');
    } finally { if (file_exists($temp)) unlink($temp); }
}

function hotel_price_timer_result(int $code, string $log): array
{
    $terminal = [];
    $gaps = null;
    foreach (explode("\n", $log) as $line) {
        if (str_starts_with($line,'TOP500_PRICE_GAPS '))
            $gaps = json_decode(substr($line,strlen('TOP500_PRICE_GAPS ')),true,32,JSON_THROW_ON_ERROR);
        if ($line === 'TOP500_MONTHLY_BUSY') $terminal[] = ['state'=>'busy'];
        if (str_starts_with($line,'TOP500_MONTHLY_RECENT ')) $terminal[] = ['state'=>'recent'];
        if (str_starts_with($line,'TOP500_MONTHLY_DONE ')) {
            $done = json_decode(substr($line,strlen('TOP500_MONTHLY_DONE ')),true,32,JSON_THROW_ON_ERROR);
            foreach (['processed','logical_processed','observations_written','failed','partial','fresh_targets','pending_targets'] as $key)
                if (!is_int($done[$key]??null) || $done[$key]<0) throw new RuntimeException('invalid_collector_totals');
            $terminal[] = ['state'=>$code===0 && $done['failed']===0 ? 'collected' : 'partial','result'=>$done,'price_gaps'=>$gaps];
        }
    }
    if (count($terminal)!==1 || !in_array($code,[0,2],true) || ($code!==0 && $terminal[0]['state']!=='partial'))
        return ['state'=>'failed','exit'=>$code];
    return $terminal[0]+['exit'=>$code];
}

// The existing cron ticks every 15 minutes. Keep a full hour between
// collection slots even if a small batch takes only a few seconds.
function hotel_price_timer_due(array $last, int $now): bool
{
    $times = [];
    foreach (['started_at', 'finished_at'] as $key) {
        $raw = $last[$key] ?? null;
        $ts = is_string($raw) ? strtotime($raw) : false;
        if ($ts === false || gmdate('c', $ts) !== $raw || $ts > $now)
            throw new RuntimeException('invalid_collection_time');
        $times[] = $ts;
    }
    [$start, $end] = $times;
    if ($end < $start || !in_array($last['state'] ?? null, ['partial','collected'], true))
        throw new RuntimeException('invalid_collection_receipt');
    return intdiv($now, 900) >= intdiv($start, 900) + 4 && $now - $end > 2100;
}

function hotel_price_timer_collector_command(string $data): array
{
    // Allow time to persist the final search, then leave room for PRICE and its readback.
    return [
        PHP_BINARY,
        $data.'/top500-daily-collector-v1.php',
        '--if-idle-minutes=35',
        '--preferred-departure-id=1',
        '--months=12',
        '--budget=100',
        '--max-seconds=1320',
        '--page-gap-reserve=0',
    ];
}

function hotel_price_timer_preparation_status(int $exit, string $output): ?string
{
    $prefix = 'MONITOR_POST_FEED_RESULT=';
    if ($exit !== 0 || strlen($output) > 65536 || !str_starts_with($output, $prefix)) return null;
    $row = json_decode(substr($output, strlen($prefix)), true, 16);
    if (!is_array($row) || ($row['ok'] ?? null) !== true
        || ($row['mode'] ?? null) !== 'existing_monitor_post_feed_hook'
        || ($row['updates'] ?? null) !== []) return null;
    foreach (['supplier_calls','new_posts','site_writes','updated_pairs','scanned_pairs'] as $key) {
        if (($row[$key] ?? null) !== 0) return null;
    }
    $state = $row['journal_preparation'] ?? null;
    return in_array($state, ['current','prepared','partial','changed','unavailable'], true) ? $state : null;
}

// Only prepare after the third idle quarter. Never delay a due collection
// or contend for the journal while a normal publication starts.
function hotel_price_warm_due(array $last, array $check, int $now): bool
{
    if (hotel_price_timer_due($last,$now) || $now%900 < 120 || $now%900 >= 180
        || ($check['state']??null)!=='recent' || ($check['exit']??null)!==0
        || !is_int($last['result']['processed']??null) || $last['result']['processed']<1) return false;
    $slot = $now - $now%900;
    if (intdiv(strtotime($last['started_at']),900)+3 !== intdiv($slot,900)
        || strtotime($last['finished_at']) >= $slot) return false;
    $previous = $slot;
    foreach (['started_at','finished_at'] as $key) {
        $raw = $check[$key]??null;
        $ts = is_string($raw) ? strtotime($raw) : false;
        if ($ts===false || gmdate('c',$ts)!==$raw || $ts<$previous || $ts>$now) return false;
        $previous = $ts;
    }
    return true;
}

function hotel_price_warm(string $dir, string $data): int
{
    $path = $dir.'/journal-prepare.lock';
    if (is_link($path) || !($lock=fopen($path,'c+'))) throw new RuntimeException('bad_prepare_lock');
    if (!flock($lock,LOCK_EX|LOCK_NB)) return 0;
    $read = static function(string $path): array {
        if (realpath($path)!==$path || !is_file($path)) throw new RuntimeException('bad_prepare_receipt');
        return json_decode(file_get_contents($path),true,32,JSON_THROW_ON_ERROR);
    };
    $last = $read($dir.'/last-collection.json');
    if (!hotel_price_warm_due($last,$read($dir.'/last-check.json'),time())) return 0;
    $publisher = $data.'/monitor-price-hook.php';
    if (realpath($publisher)!==$publisher || !is_file($publisher)) throw new RuntimeException('bad_prepare_hook');
    $key = $last['started_at'];
    if (stream_get_contents($lock)===$key) return 0;
    if (!ftruncate($lock,0) || !rewind($lock) || fwrite($lock,$key)!==strlen($key) || !fflush($lock))
        throw new RuntimeException('cannot_claim_prepare');
    $start = hrtime(true);
    [$code,$output] = hotel_price_timer_command(['/usr/bin/timeout','100',PHP_BINARY,$publisher,'--prepare-journal']);
    hotel_price_timer_save($dir.'/last-prepare.json',['collection'=>$key,'exit'=>$code,
        'outcome'=>hotel_price_timer_preparation_status($code,$output),
        'duration_ms'=>intdiv(hrtime(true)-$start,1000000),'finished_at'=>gmdate('c')]);
    return $code;
}

function hotel_price_timer_register(string $dir, string $entry, string $warm): void
{
    $before=hotel_price_timer_crontab();
    $after=hotel_price_timer_proposed_cron($before,$entry,$warm);
    if ($after!==$before) {
        $temp=tempnam($dir,'cron-');
        if (!$temp) throw new RuntimeException('cannot_stage_crontab');
        try {
            if (file_put_contents($temp,$after)!==strlen($after) || hotel_price_timer_crontab()!==$before)
                throw new RuntimeException('service_crontab_changed');
            [$code]=hotel_price_timer_command(['crontab',$temp]);
            if ($code!==0 || hotel_price_timer_crontab()!==$after) throw new RuntimeException('crontab_install_unverified');
        } finally { unlink($temp); }
    }
}

function hotel_price_timer_main(array $args): int
{
    if (count($args)!==2 || !in_array($args[1],['--install','--status','--tick','--warm'],true)) return 2;
    $data = '/var/www/anytoour/data/www/anytoour.ru/data';
    if (__DIR__!==$data || realpath(__FILE__)!==$data.'/hotel-price-timer-v1.php') throw new RuntimeException('unexpected_location');
    $dir = dirname($data,3).'/hotel-price-monitor';
    $entry = '*/15 * * * * /usr/bin/php '.$data.'/hotel-price-timer-v1.php --tick';
    $warm = '2,17,32,47 * * * * /usr/bin/php '.$data.'/hotel-price-timer-v1.php --warm';
    umask(0077);
    if ($args[1] === '--status') {
        $current=hotel_price_timer_crontab();
        $out=['registered'=>hotel_price_timer_proposed_cron($current,$entry,$warm)===$current];
        foreach (['last-check','last-collection','last-error','last-prepare'] as $name) {
            $path=$dir.'/'.$name.'.json';
            $out[$name]=is_file($path)?json_decode(file_get_contents($path),true,32,JSON_THROW_ON_ERROR):null;
        }
        echo json_encode($out,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES),"\n";
        return 0;
    }
    if (!is_dir($dir) && !mkdir($dir,0700) && !is_dir($dir)) throw new RuntimeException('cannot_create_private_directory');
    if (realpath($dir)!==$dir || (fileperms($dir)&077)!==0) throw new RuntimeException('invalid_private_directory');
    if ($args[1]==='--warm') return hotel_price_warm($dir,$data);
    $lock=fopen($dir.'/timer.lock','c');
    if (!$lock) throw new RuntimeException('cannot_open_timer_lock');
    if (!flock($lock,LOCK_EX|LOCK_NB)) return $args[1]==='--tick'?0:1;
    if ($args[1]==='--install') {
        hotel_price_timer_register($dir,$entry,$warm);
        echo "HOTEL_PRICE_TIMER_REGISTERED\n"; return 0;
    }
    $started=gmdate('c');
    $previous = $dir.'/last-collection.json';
    if (is_link($previous)) throw new RuntimeException('invalid_collection_path');
    $last = json_decode(file_get_contents($previous), true, 32, JSON_THROW_ON_ERROR);
    if (!hotel_price_timer_due($last, strtotime($started))) {
        $receipt = ['started_at'=>$started,'finished_at'=>gmdate('c'),'state'=>'recent','exit'=>0];
    } else {
        $path = dirname($dir).'/channel-post-operations/monitor-price-after-collection-v1.jsonl';
        if (realpath($path) !== $path || !is_file($path)) throw new RuntimeException('missing_price_journal');
        $journal = fopen($path,'rb');
        if (!$journal || !flock($journal, LOCK_SH | LOCK_NB)) {
            $receipt = ['started_at'=>$started,'finished_at'=>gmdate('c'),'state'=>'busy','exit'=>0];
        } else {
            // Do not hold the journal during supplier calls. The previous
            // admission deadline has already passed, SQL still owns collection.
            fclose($journal);
            [$code,$log]=hotel_price_timer_command(hotel_price_timer_collector_command($data));
            $receipt=['started_at'=>$started,'finished_at'=>gmdate('c')]+hotel_price_timer_result($code,$log);
        }
    }
    hotel_price_timer_save($dir.'/last-check.json',$receipt);
    if (isset($receipt['result'])) hotel_price_timer_save($dir.'/last-collection.json',$receipt);
    if (in_array($receipt['state'],['failed','partial'],true)) hotel_price_timer_save($dir.'/last-error.json',$receipt);
    return in_array($receipt['state'],['failed','partial'],true)?1:0;
}

if (realpath($_SERVER['SCRIPT_FILENAME']??'')===__FILE__) {
    try { exit(hotel_price_timer_main($argv)); }
    catch (Throwable $e) { fwrite(STDERR,$e->getMessage()."\n"); exit(2); }
}
