<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') exit(2);
$root = getenv('HOME') . '/www/anytoour.ru/data';

/** Report a bounded resource sample from the same server that reads PRICE. */
function price_resource_snapshot(): array
{
    $stat = file('/proc/stat', FILE_IGNORE_NEW_LINES);
    $fields = preg_split('/\s+/', trim($stat[0] ?? ''));
    if (($fields[0] ?? null) !== 'cpu' || count($fields) < 9) {
        throw new RuntimeException('CPU_COUNTERS_UNAVAILABLE');
    }
    $cpu = array_map('intval', array_slice($fields, 1, 8));
    $processes = [];
    $services = ['mysqld' => 'mysql', 'mariadbd' => 'mysql', 'nginx' => 'nginx', 'php' => 'php_cli'];
    foreach (glob('/proc/[0-9]*/stat') ?: [] as $path) {
        $line = @file_get_contents($path);
        if (!is_string($line)) continue;
        $start = strpos($line, '(');
        $end = strrpos($line, ')');
        if ($start === false || $end === false || $end <= $start) continue;
        $name = substr($line, $start + 1, $end - $start - 1);
        $family = str_starts_with($name, 'php-fpm') ? 'php_fpm' : ($services[$name] ?? null);
        if ($family === null) continue;
        $values = preg_split('/\s+/', trim(substr($line, $end + 1)));
        if (count($values) < 20) continue;
        $identity = basename(dirname($path)) . ':' . $values[19];
        $processes[$identity] = [$family, (int)$values[11] + (int)$values[12]];
    }
    return [$cpu, $processes, max(0, count(preg_grep('/^cpu[0-9]+\s/', $stat)))];
}

function price_primary_resource_baseline(string $root): array
{
    $t0 = hrtime(true);
    [$before, $oldProcesses] = price_resource_snapshot();
    sleep(8);
    [$after, $newProcesses, $vcpus] = price_resource_snapshot();
    $elapsed = (hrtime(true) - $t0) / 1e9;
    $delta = array_map(static fn(int $end, int $start): int => $end - $start, $after, $before);
    $total = array_sum($delta);
    if ($total <= 0 || min($delta) < 0 || $vcpus < 1) {
        throw new RuntimeException('CPU_INTERVAL_UNAVAILABLE');
    }
    $memory = [];
    foreach (file('/proc/meminfo', FILE_IGNORE_NEW_LINES) as $line) {
        if (preg_match('/^(MemTotal|MemAvailable|SwapTotal|SwapFree):\s+(\d+)\s+kB$/', $line, $match)) {
            $memory[$match[1]] = (int)$match[2];
        }
    }
    $counts = [];
    $serviceTicks = [];
    foreach ($newProcesses as $identity => [$family, $end]) {
        $counts[$family] = ($counts[$family] ?? 0) + 1;
        if (($oldProcesses[$identity][0] ?? null) === $family) {
            $serviceTicks[$family] = ($serviceTicks[$family] ?? 0) + max(0, $end - $oldProcesses[$identity][1]);
        }
    }
    return [
        'host_role' => 'primary',
        'at_utc' => gmdate('c'),
        'sample_seconds' => round($elapsed, 2),
        'logical_cpus' => $vcpus,
        'memory_kib' => $memory,
        'data_fs_total_bytes' => @disk_total_space($root),
        'data_fs_available_bytes' => @disk_free_space($root),
        'cpu_busy_pct' => round(100 * ($total - $delta[3] - $delta[4] - $delta[7]) / $total, 1),
        'cpu_iowait_pct' => round(100 * $delta[4] / $total, 1),
        'cpu_steal_pct' => round(100 * $delta[7] / $total, 1),
        'processes_visible' => $counts,
        'stable_process_host_cpu_pct' => array_map(
            static fn(int $ticks): float => round(100 * $ticks / $total, 2),
            $serviceTicks
        ),
    ];
}

function price_read_remote_manifest(): ?array
{
    $program = <<<'PYTHON'
import datetime as dt
import importlib.util
import json
import os
import pathlib
import re
import sys
import tempfile
import time

sys.dont_write_bytecode = True
os.umask(0o077)
state = pathlib.Path.home() / ".anytour-price-result"
if state.is_symlink() or state.stat().st_uid != os.getuid():
    raise RuntimeError("unexpected PRICE state")
release = (state / "active-release").read_text().strip()
if release != "83f83d59bf8a1a4db69b3f3bde92c1e79b23f380":
    raise RuntimeError("PRICE release changed")
package = state / "releases" / release
source = package / "rolling-publication.py"
if source.is_symlink() or source.stat().st_uid != os.getuid():
    raise RuntimeError("unexpected PRICE client")
spec = importlib.util.spec_from_file_location("price_readback", source)
client = importlib.util.module_from_spec(spec)
spec.loader.exec_module(client)
key = state / "return_ed25519"
pin = (package / "return-vps-host-key.pub").read_text().strip()
if not client.private_file(key) or not re.fullmatch(r"ssh-ed25519 [A-Za-z0-9+/=]+", pin):
    raise RuntimeError("unexpected PRICE transport")
now = dt.datetime.now(dt.timezone.utc)
with tempfile.TemporaryDirectory(prefix="price-manifest-read-") as tmp:
    known_hosts = pathlib.Path(tmp) / "known_hosts"
    known_hosts.write_text(f"{client.VPS} {pin}\n")
    started = time.monotonic()
    manifest = client.Transfer(key, known_hosts).manifest(str(now.date()))
    read_ms = round(1000 * (time.monotonic() - started))
generated = dt.datetime.fromisoformat(manifest["generated_at"])
print(json.dumps({
    "date": manifest["date"],
    "generated_at": generated.isoformat(),
    "age_seconds": round((now - generated).total_seconds()),
    "read_ms": read_ms,
    "source_observations": manifest["source"]["observations"],
    "exact_groups": manifest["groups"],
    "coarse_groups": manifest["coarse"]["groups"],
}, separators=(",", ":")))
PYTHON;
    $process = proc_open(
        ['timeout', '12', 'python3', '-c', $program],
        [0 => ['file', '/dev/null', 'r'], 1 => ['pipe', 'w'], 2 => ['file', '/dev/null', 'w']],
        $pipes
    );
    if (!is_resource($process)) return null;
    $output = stream_get_contents($pipes[1], 4097);
    fclose($pipes[1]);
    if (proc_close($process) !== 0 || !is_string($output) || strlen($output) > 4096) return null;
    $decoded = json_decode($output, true, 8, JSON_THROW_ON_ERROR);
    return is_array($decoded) ? $decoded : null;
}

try {
    require $root . '/db-v1.php';
    $db = v2_data_db();
    try {
        $lock = $db->prepare('SELECT IS_USED_LOCK(?) IS NOT NULL');
        $lock->execute(['anytour_top500_monthly_v1']);
        $busyBefore = (bool)$lock->fetchColumn();
        $lock->closeCursor();
        $baseline = price_primary_resource_baseline($root);
        $lock->execute(['anytour_top500_monthly_v1']);
        $busyAfter = (bool)$lock->fetchColumn();
        $lock->closeCursor();
        $baseline['top500_lock_busy_before'] = $busyBefore;
        $baseline['top500_lock_busy_after'] = $busyAfter;
        file_put_contents('php://stderr', 'PRICE_PRIMARY_RESOURCE_BASELINE ' .
            json_encode($baseline, JSON_THROW_ON_ERROR) . PHP_EOL);
    } catch (Throwable $error) {
        file_put_contents('php://stderr', 'PRICE_PRIMARY_RESOURCE_BASELINE_UNAVAILABLE' . PHP_EOL);
    }
    $version = (string)$db->query('SELECT VERSION()')->fetchColumn();
    $db->exec(stripos($version, 'mariadb') === false
        ? 'SET SESSION MAX_EXECUTION_TIME=5000' : 'SET SESSION max_statement_time=5');
    $db->exec('START TRANSACTION READ ONLY');
    $latest = $db->query('SELECT MAX(observed_at) FROM tour_price_observations')->fetchColumn();
    if (!is_string($latest) || !strtotime($latest)) throw new RuntimeException('OBSERVATION_TIMESTAMP');
    $clock = $db->prepare('SELECT NOW() AS db_now, TIMESTAMPDIFF(MINUTE, ?, NOW()) AS age_minutes,
        TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW()) AS clock_offset');
    $clock->execute([$latest]);
    $sourceClock = $clock->fetch();
    $history = $db->prepare('SELECT MAX(price_date) AS latest, COUNT(*) AS points
        FROM tour_price_daily_exact WHERE segment_fingerprint=? AND price_date >= ?');
    $first = (new DateTimeImmutable('today'))->modify('-30 days')->format('Y-m-d');
    $snapshots = $db->query("SELECT observed_at,expires_at,offers_json,
        TIMESTAMPDIFF(MINUTE,observed_at,NOW()) AS age_minutes,
        TIMESTAMPDIFF(SECOND,NOW(),expires_at) AS remaining_seconds
        FROM seo_offer_snapshots WHERE page_type='country' AND offer_count>0
        AND observed_at>=NOW()-INTERVAL 72 HOUR AND expires_at>NOW()
        ORDER BY observed_at DESC LIMIT 20")->fetchAll(PDO::FETCH_ASSOC);
    foreach ($snapshots as $snapshot) {
        $offers = json_decode($snapshot['offers_json'], true, 32, JSON_THROW_ON_ERROR);
        foreach ($offers as $offer) {
            $segment = $offer['segmentFingerprint'] ?? '';
            $price = (float)($offer['price'] ?? 0);
            if (!preg_match('/\A[a-f0-9]{64}\z/D', $segment) || $price < 1) continue;
            $history->execute([$segment, $first]);
            $rows = $history->fetch();
            if ((int)$rows['points'] < 1) continue;
            $db->exec('ROLLBACK');
            try {
                $manifest = price_read_remote_manifest();
                if ($manifest !== null) {
                    file_put_contents('php://stderr', 'PRICE_VPS_MANIFEST_READ ' .
                        json_encode($manifest, JSON_THROW_ON_ERROR) . PHP_EOL);
                } else {
                    file_put_contents('php://stderr', 'PRICE_VPS_MANIFEST_READ_UNAVAILABLE' . PHP_EOL);
                }
            } catch (Throwable $error) {
                file_put_contents('php://stderr', 'PRICE_VPS_MANIFEST_READ_UNAVAILABLE' . PHP_EOL);
            }
            echo json_encode([
                'query'=>['segment'=>$segment, 'currentPrice'=>$price, 'days'=>31],
                'history_latest'=>$rows['latest'],
                'history_points'=>(int)$rows['points'],
                'observation_latest'=>$latest,
                'observation_age_minutes'=>(int)$sourceClock['age_minutes'],
                'database_offset_minutes'=>(int)$sourceClock['clock_offset'],
                'rollup_timezone'=>date_default_timezone_get(),
                'seo_observed'=>$snapshot['observed_at'],
                'seo_expires'=>$snapshot['expires_at'],
                'seo_age_minutes'=>(int)$snapshot['age_minutes'],
                'seo_remaining_seconds'=>(int)$snapshot['remaining_seconds'],
            ], JSON_THROW_ON_ERROR) . PHP_EOL;
            exit;
        }
    }
    throw new RuntimeException('NO_FRESH_MATCHED_SEGMENT');
} catch (Throwable $error) {
    $reason = $error instanceof PDOException ? 'DATABASE' : $error->getMessage();
    fwrite(STDERR, 'PRICE_FRESHNESS_DB_FAILED ' . preg_replace('/[^A-Z0-9_]/', '', $reason) . PHP_EOL);
    exit(4);
}
