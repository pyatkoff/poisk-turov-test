<?php
/** One projection of tour_price_observations. No supplier, post, user or tracking dependency. */
declare(strict_types=1);

require_once __DIR__.'/hotel-monitor-prices-v1.php';

function hotel_offers_catalogue(): array
{
    $bytes = file_get_contents(__DIR__.'/hotel-offers-ids-v1.json');
    if (hash('sha256',$bytes)!=='5b84ee86e689d780af568b99b3ae4caa88af9f5346b37498c68d351b2adabae4') {
        throw new RuntimeException('catalogue');
    }
    return json_decode($bytes,true,4,JSON_THROW_ON_ERROR);
}

/** Additional Tourvisor IDs from the 23 Dec 2026 Telegram feed. The tg_ suffix is the
 * monitor identity, never the independent Catalog ID parameter, name or post number. */
function hotel_offers_telegram_extra(): array
{
    return [
        229,560,562,571,590,622,651,671,680,731,734,738,740,783,793,810,1590,
        1598,1635,1670,1675,1998,2032,2045,2063,2244,2412,2413,2414,2423,2434,2447,2484,2507,
        2625,2634,2666,2672,2693,2805,2846,2856,2932,2981,2997,3027,3034,4056,4058,4272,4313,
        4317,4369,4372,4394,4454,4514,4960,7470,7838,7871,7889,7988,7990,8005,8007,8017,8078,
        8125,8162,8220,8876,8892,8934,8953,8978,9228,9401,11401,11748,11755,11758,11760,11761,11767,
        11796,11829,12141,12143,12189,13841,15758,15788,15794,15859,15916,17368,17569,20963,20969,22619,22664,
        22770,22771,23199,23253,23760,24925,26061,26062,28564,32213,32230,32354,32571,33306,33311,33324,34556,
        35165,37931,37932,37936,37940,38299,39191,40860,40908,41150,42539,42552,43480,43513,43537,43657,43789,
        44420,44432,44480,45152,45573,45674,45728,47026,47126,47461,47466,47496,49251,50644,50652,51001,52102,
        52217,52872,54252,54732,55550,55569,56063,56471,57086,57326,57332,57631,57680,57721,58095,58474,58538,
        58676,60132,61602,61633,62503,62816,62819,63684,63690,64066,64555,64582,64632,64753,65249,65251,66289,
        66523,66525,66558,66561,66637,67096,67243,67402,68025,68217,68218,69077,69444,69846,70031,70572,71248,
        71256,72203,74122,74123,74239,77986,78714,78860,78863,79076,79499,80074,80757,80894,81379,83124,83646,
        100315,102203,103130,103222,103281,103396,104497,108039,109849,109852,110555,111420,111554,111709,112365,112751,113788,
        115740,116719,116721,116764,116893,116979,118530,122902,125787,126102,126329,126441,126756,128156,128515,129510,132315,
        132999,141972,142309,151010,
    ];
}

function hotel_offers_telegram_catalogue(array $max): array
{
    $ids=array_merge($max,hotel_offers_telegram_extra());
    sort($ids,SORT_NUMERIC);
    if (count($ids)!==1589 || hash('sha256',implode(',',$ids))!=='b05b6fdbbc37c365e8f2ea0d03d2036a5447130410b1a94cda9965c85cc63c99') {
        throw new RuntimeException('telegram_catalogue');
    }
    return $ids;
}

function hotel_offers_ids(string $value, array $catalogue): array
{
    if ($value==='all') return $catalogue;
    if ($value==='telegram') return hotel_offers_telegram_catalogue($catalogue);
    if (strlen($value)>999) throw new InvalidArgumentException('scope');
    $ids = array_map('v2_hmp_id',explode(',',$value));
    if (count($ids)>100 || count(array_unique($ids))!==count($ids) || array_diff($ids,$catalogue)) {
        throw new InvalidArgumentException('scope');
    }
    return $ids;
}

function hotel_offers_scope(int $clock, array $ids): array
{
    $today = (new DateTimeImmutable('@'.$clock))->setTimezone(new DateTimeZone('Europe/Moscow'));
    $scope = v2_hmp_request(['tourvisorHotelIds'=>[$ids[0]], 'departureId'=>1,
        'dateFrom'=>$today->modify('+1 day')->format('Y-m-d'),
        'dateTo'=>$today->modify('first day of this month')->modify('+12 months -1 day')->format('Y-m-d')
    ],$today->format('Y-m-d'));
    $scope['tourvisorHotelIds'] = $ids;
    return $scope;
}

function hotel_offers_sql(int $count): string
{
    // Enumerate the ten nights to retain the observed_at range on the full composite index.
    $sql = str_replace(['FROM tour_price_observations o WHERE','o.nights BETWEEN 5 AND 14'],
        ['FROM tour_price_observations o FORCE INDEX (idx_price_segment) WHERE',
         "o.nights IN (5,6,7,8,9,10,11,12,13,14) AND TRIM(o.room_type)<>'' AND TRIM(o.tour_id)<>''"],
        v2_hmp_offer_sql($count),$replaced);
    if ($replaced!==2) throw new RuntimeException('monitor_contract');
    return $sql;
}

/** Read the monitor in one transaction. Cache only the public fields of the best three records. */
final class HotelOffersSource
{
    public function __construct(private PDO $db) {}

    public function read(callable $fn): ?array
    {
        $this->db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $this->db->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
        try {
            return $fn();
        } finally {
            $this->db->exec('ROLLBACK');
        }
    }

    public function clock(): int
    {
        $epoch = (int)$this->db->query('SELECT UNIX_TIMESTAMP()')->fetchColumn();
        if (abs(time()-$epoch)>3) throw new RuntimeException('clock');
        return $epoch;
    }

    public function head(): int
    {
        return (int)$this->db->query('SELECT MAX(id) FROM tour_price_observations')->fetchColumn();
    }

    /** Upper bound on every product in this snapshot, including the unreturned fourth
     * choice. A future timestamp invalidates the incremental proof until a full rebuild. */
    public function latestObservation(): string|false
    {
        $q = $this->db->prepare('SELECT MAX(observed_at) AS latest, NOW() AS db_now
            FROM tour_price_observations FORCE INDEX (idx_price_observed_at)');
        $q->execute();
        $r = $q->fetch();
        if (!is_string($r['latest']??null) || $r['latest']>$r['db_now']) return false;
        return $r['latest'];
    }

    public function changes(int $after, int $head, ?string $previousMax): iterable
    {
        $check = $previousMax===null ? '0' : 'observed_at>=?';
        $q = $this->db->prepare("SELECT id,hotel_id,$check AS recent FROM tour_price_observations
            WHERE id>? AND id<=? AND source='scheduled_monitor' AND departure_id=1 ORDER BY id");
        $q->execute($previousMax===null ? [$after,$head] : [$previousMax,$after,$head]);
        while ($r=$q->fetch()) yield (int)$r['id']=>[(int)$r['hotel_id'],(bool)$r['recent']];
    }

    /** Covering index only, once during initialization. Includes an open batch
     * that began before the overlap, regardless of how many IDs it reserves. */
    public function warmCount(int $clock, int $until): int
    {
        $q = $this->db->prepare('SELECT COUNT(*) FROM tour_price_observations FORCE INDEX (idx_price_observed_at)
            WHERE observed_at>DATE_SUB(FROM_UNIXTIME(?),INTERVAL 36 HOUR) AND id<=?');
        $q->execute([$clock,$until]);
        return (int)$q->fetchColumn();
    }

    /** Never read a price at this isolation level. Only decide if a range can be
     * forgotten. An extra in-flight insert means rescan the range on the next GET. */
    public function canAdvance(int $after, int $until, int $visible, ?int $warmClock): bool
    {
        if ($until<=0 || ($warmClock===null && $until<=$after)) return true;
        $this->db->exec('SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED');
        $this->db->exec('START TRANSACTION READ ONLY');
        try {
            if ($warmClock!==null) return $this->warmCount($warmClock,$until)===$visible;
            $q = $this->db->prepare("SELECT COUNT(*) FROM tour_price_observations
                WHERE id>? AND id<=? AND source='scheduled_monitor' AND departure_id=1");
            $q->execute([$after,$until]);
            return (int)$q->fetchColumn()===$visible;
        } finally {
            $this->db->exec('ROLLBACK');
        }
    }

    private function ranked(string $sql, array $keys, array $scope): iterable
    {
        $q = $this->db->prepare($sql);
        $q->execute([...$keys,1,$scope['dateFrom'],$scope['dateTo']]);
        while ($r=$q->fetch()) {
            $epoch = (int)$r['price_statement_epoch'];
            $offer = v2_hmp_offer($r,gmdate('Y-m-d\TH:i:s\Z',$epoch));
            $observed = $epoch-$offer['ageSecondsAtExport'];
            unset($offer['expiresAt'],$offer['ageSecondsAtExport']);
            yield [$observed,$offer];
        }
    }

    public function winners(array $ids, array $scope): iterable
    {
        foreach (array_chunk($ids,12) as $batch) {
            yield from $this->ranked(hotel_offers_sql(count($batch)),$batch,$scope);
        }
    }

    /** Keep the identical SQL eligibility, exact-product partition, collations and tie breakers. */
    public function rankObservations(array $keys, array $scope): iterable
    {
        if (!$keys || count($keys)>self::KEY_LIMIT) throw new RuntimeException('key_limit');
        $marks = implode(',',array_fill(0,count($keys),'?'));
        $sql = str_replace(['FORCE INDEX (idx_price_segment)','o.hotel_id IN (?)'],
            ['FORCE INDEX (PRIMARY)',"o.id IN ($marks)"],hotel_offers_sql(1),$count);
        if ($count!==2) throw new RuntimeException('monitor_contract');
        yield from $this->ranked($sql,$keys,$scope);
    }

    public const KEY_LIMIT = 960;
}

final class HotelOffersProjection
{
    private const WINDOW = 36*3600;
    private const OVERLAP = 4096;
    private array $catalogue;

    public function __construct(private HotelOffersSource $source, private string $dir)
    {
        $this->catalogue = hotel_offers_catalogue();
        if (realpath($dir)!==$dir || !is_dir($dir) || (fileperms($dir)&0777)!==0700) {
            throw new RuntimeException('directory');
        }
    }

    private function load(): array
    {
        $file = $this->dir.'/projection-v1';
        if (is_link($file) || !is_file($file) || filesize($file)>16777216) throw new RuntimeException('not_ready');
        $raw = file_get_contents($file);
        $bytes = substr($raw,64);
        if (!hash_equals(substr($raw,0,64),hash('sha256',$bytes))) throw new RuntimeException('checksum');
        $state = json_decode($bytes,true,12,JSON_THROW_ON_ERROR);
        if (array_keys($state['rows'])!==$this->catalogue) throw new RuntimeException('catalogue_changed');
        if (isset($state['telegram']) && array_keys($state['telegram']['rows'])!==hotel_offers_telegram_extra()) {
            throw new RuntimeException('telegram_catalogue_changed');
        }
        return $state;
    }

    private function save(array $state): void
    {
        $bytes = json_encode($state,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);
        $bytes = hash('sha256',$bytes).$bytes;
        $tmp = tempnam($this->dir,'update-');
        try {
            if (!$tmp || dirname($tmp)!==$this->dir || !chmod($tmp,0600) ||
                file_put_contents($tmp,$bytes)!==strlen($bytes) || !rename($tmp,$this->dir.'/projection-v1')) {
                throw new RuntimeException('commit');
            }
        } finally {
            if ($tmp && is_file($tmp)) unlink($tmp);
        }
    }

    private function groupWinners(iterable $winners, array $expected): array
    {
        $out=[];
        foreach ($winners as [$seen,$offer]) {
            $id = $offer['tourvisorHotelId'];
            if (!isset($expected[$id]) || count($out[$id]??[])>=3 || $offer['price']<=0 ||
                trim($offer['roomType'])==='' || trim($offer['tourId'])==='') throw new RuntimeException('winner');
            $out[$id][]=[$seen,$offer];
        }
        return $out;
    }

    /** A hotel stays in one query. Include the previous winners so SQL can decide
     * which new rows replace them, even for nullable keys and equivalent text. */
    private function candidateBatches(array $added, array $rows): iterable
    {
        $keys=$members=[];
        foreach ($added as $id=>$ids) {
            if (!$ids) continue;
            foreach ($rows[$id] as [, $offer]) $ids[]=(int)$offer['observationId'];
            if (count($keys)+count($ids)>HotelOffersSource::KEY_LIMIT) {
                yield [$keys,$members];
                $keys=$members=[];
            }
            array_push($keys,...$ids);
            $members[$id]=true;
        }
        if ($keys) yield [$keys,$members];
    }

    private function rerank(array $rows, array $dirty, array $added, array $scope): array
    {
        foreach ($this->candidateBatches($added,$rows) as [$keys,$members]) {
            $best=$this->groupWinners($this->source->rankObservations($keys,$scope),$members);
            foreach ($members as $id=>$_) {
                // All added rows are newer in (observed_at,id) than every previous row.
                // Thus on equal price they precede hidden products. If the third price
                // worsens, a hidden fourth choice can enter the answer: use the full query.
                if (isset($rows[$id][2]) && (!isset($best[$id][2])
                    || $best[$id][2][1]['price']>$rows[$id][2][1]['price'])) continue;
                $rows[$id]=$best[$id]??[];
                unset($dirty[$id]);
            }
        }
        $full=$this->groupWinners($this->source->winners(array_keys($dirty),$scope),$dirty);
        foreach ($dirty as $id=>$_) $rows[$id]=$full[$id]??[];
        return $rows;
    }

    private function refresh(?array $state, int $now, array $scope, bool $readOnlyHit, bool $telegram): ?array
    {
        $head = $this->source->head();
        if ($state && ($state['head']>$head || $state['clock']>$now)) throw new RuntimeException('rewind');
        $rows = $state['rows'] ?? array_fill_keys($this->catalogue,[]);
        $full = !$state || $scope['dateTo']!==$state['to'];
        // Keep the 1,330-row section compatible with the previous reader. Only the first
        // Telegram read adds the other 259. Thereafter advance both in the same snapshot.
        $combined = $telegram || isset($state['telegram']);
        $expand = $combined && !isset($state['telegram']);
        $extra = $combined ? ($state['telegram']['rows'] ?? array_fill_keys(hotel_offers_telegram_extra(),[])) : [];
        $rows += $extra;
        $dirty = $full ? array_fill_keys(array_keys($rows),true) : ($expand ? $extra : []);
        // The monitor can insert batches. Re-read the tail for overlapping commits
        // even at an unchanged MAX(id). Gaps caused by INSERT IGNORE are not observations.
        $until = max(0,$head-self::OVERLAP);
        $after = $state['after'] ?? $until;
        $retiring = !$state && $until>0 ? $this->source->warmCount($now,$until) : 0;
        $tail = $extraTail = $added = [];
        $remaining = 65536;
        $previousMax = $state['rankedUntil']??null;
        $candidate = !$readOnlyHit && !$full && is_string($previousMax)
            && $scope['dateFrom']===$state['from'];
        foreach ($this->source->changes($after,$head,$candidate?$previousMax:null) as $key=>[$id,$recent]) {
            if ($key<=$until) $retiring++;
            if (!isset($rows[$id])) continue;
            if (isset($extra[$id])) {
                if ($key>$until) $extraTail[$key]=$id;
                // Older winners might be below the overlap. Always rank the full
                // hotel on first inclusion, even when a new row arrived this tick.
                if ($expand || isset($state['telegram']['tail'][$key])) continue;
            } else {
                if ($key>$until) $tail[$key]=$id;
                if (isset($state['tail'][$key])) continue;
            }
            $dirty[$id]=true;
            if (!$candidate || ($added[$id]??null)===false) continue;
            if (!$recent || $key<=$state['head'] || --$remaining<0
                || count($added[$id]??[])>=HotelOffersSource::KEY_LIMIT-3) {
                $added[$id]=false;
            } else {
                $added[$id][]=$key;
            }
        }
        foreach ($rows as $id=>$list) {
            foreach ($list as [$seen,$offer]) {
                if ($seen+self::WINDOW<=$now || $offer['departureDate']<$scope['dateFrom']) {
                    $dirty[$id]=true;
                    unset($added[$id]);
                }
            }
        }
        if (!$dirty && $head===$state['head'] && $state['from']===$scope['dateFrom'] && $state['tail']===$tail
            && ($state['telegram']['tail']??[])===$extraTail) {
            return $state;
        }
        if ($readOnlyHit) return null;
        $latest = !$full && $previousMax===false ? false : $this->source->latestObservation();
        $rows = $this->rerank($rows,$dirty,$latest===false?[]:$added,$scope);
        $base=array_diff_key($rows,$extra);
        $result=['after'=>$after, 'pending'=>[$after,$until,$retiring,$state ? null : $now], 'clock'=>$now,
            'from'=>$scope['dateFrom'],'to'=>$scope['dateTo'],'head'=>$head,'rankedUntil'=>$latest,
            'tail'=>$tail,'rows'=>$base] + self::version($scope,$base);
        if ($combined) {
            $additions=array_intersect_key($rows,$extra);
            ksort($rows,SORT_NUMERIC);
            $result['telegram']=['rows'=>$additions,'tail'=>$extraTail] + self::version($scope,$rows);
        }
        return $result;
    }

    private static function version(array $scope, array $rows): array
    {
        $keys = [];
        $deadline = (new DateTimeImmutable($scope['dateFrom'],new DateTimeZone('Europe/Moscow')))->getTimestamp();
        foreach ($rows as $id=>$list) {
            $keys[]=[$id,$list[0][1]['recordId']??null];
            foreach ($list as [$seen]) $deadline=min($deadline,$seen+self::WINDOW);
        }
        $revision = hash('sha256',json_encode([$scope['dateFrom'],$scope['dateTo'],$keys],JSON_THROW_ON_ERROR));
        return ['deadline'=>$deadline,'revision'=>$revision];
    }

    public function get(string $value, bool $warm=false): array
    {
        $ids = hotel_offers_ids($value,$this->catalogue);
        $telegram = $value==='telegram';
        $lock = fopen($this->dir.'/refresh.lock','c');
        if (!$lock) throw new RuntimeException('lock');
        try {
            // Steady-state readers run concurrently. On a miss re-read under the writer lock.
            $exclusive = $warm;
            $state = null;
            $limit = hrtime(true)+1500000000;
            for ($i=0;$i<5;$i++) {
                if ($state===null) {
                    $mode = $exclusive ? LOCK_EX : LOCK_SH;
                    while (!flock($lock,$mode|LOCK_NB)) {
                        if (hrtime(true)>=$limit) throw new RuntimeException('busy');
                        usleep(10000);
                    }
                    clearstatcache();
                    if (!$warm) $state=$this->load();
                }
                $state = $this->source->read(function () use ($state,$ids,$exclusive,$telegram) {
                    $now = $this->source->clock();
                    return $this->refresh($state,$now,hotel_offers_scope($now,$ids),!$exclusive,$telegram);
                });
                if ($state===null) {
                    flock($lock,LOCK_UN);
                    $exclusive=true;
                    continue;
                }
                if (isset($state['pending'])) {
                    if ($this->source->canAdvance(...$state['pending'])) {
                        $state['after']=$state['pending'][1];
                    } elseif ($state['pending'][3]!==null) {
                        throw new RuntimeException('open_batch_during_warm');
                    }
                    unset($state['pending']);
                    $this->save($state);
                }
                $now = $this->source->clock();
                // A coherent snapshot is sufficient even with continuous appends.
                // Re-read once after a long CLI build to incorporate recent activity.
                $deadline = $telegram ? $state['telegram']['deadline'] : $state['deadline'];
                if ($now<$deadline && (!$warm || $i>0)) break;
                if (!$exclusive) {
                    flock($lock,LOCK_UN);
                    $state=null;
                    $exclusive=true;
                }
            }
            if ($state===null || $now>=$deadline) throw new RuntimeException('expired_read');
        } finally {
            fclose($lock);
        }

        $items = [];
        $now = max($now,time());
        if ($now>=$deadline) throw new RuntimeException('expired');
        $midnight = (new DateTimeImmutable($state['from'],new DateTimeZone('Europe/Moscow')))->getTimestamp();
        foreach ($ids as $id) {
            $offers = [];
            $list = $state['rows'][$id] ?? $state['telegram']['rows'][$id];
            foreach ($list as [$seen,$offer]) {
                if ($seen>$now) throw new RuntimeException('clock');
                $offer['ageSecondsAtExport']=$now-$seen;
                $offer['expiresAt']=gmdate('Y-m-d\TH:i:s\Z',min($now+900,$seen+self::WINDOW,$midnight));
                $offers[]=$offer;
                if ($telegram || $value==='all') break;
            }
            $items[]=['tourvisorHotelId'=>$id,'state'=>$offers?'observed':'no_fresh_observation','offers'=>$offers];
        }
        $response=['ok'=>true,'format'=>'anytour-hotel-monitor-prices-v1','generatedAt'=>gmdate('Y-m-d\TH:i:s\Z',$now),
            'scope'=>hotel_offers_scope($now,$ids),'identityNamespace'=>'tourvisor','source'=>'scheduled_monitor',
            'observationWindowHours'=>36,'timeBasis'=>'database-relative; stored observation timezone is not asserted',
            'supplierRequests'=>0,'writes'=>0,'items'=>$items,'missingSemantics'=>'unknown_not_no_tours',
            'automaticDispatch'=>false,'catalogueVersion'=>$telegram?'hotel-1589-v1':'hotel-1330-v1',
            'revision'=>$telegram?$state['telegram']['revision']:$state['revision']];
        if ($telegram) $response['maxRevision']=$state['revision'];
        return $response;
    }
}
