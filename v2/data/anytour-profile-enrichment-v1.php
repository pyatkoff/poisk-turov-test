<?php
/**
 * LOCAL-owned first-party hotel profile enrichment.
 *
 * The original mode reads already-saved/sanitized local presentation and demand.
 * The explicit official11/official26 modes admit immutable, owner-approved official-source
 * manifests for their exact finite scopes and missing presentation fields. Neither mode fetches
 * suppliers or official websites. Missing-only modes never overwrite an
 * existing non-empty AnyTour value. An explicit HC-1 coverReview can also repair
 * one proven original regional placeholder. A reviewed native gallery still needs
 * the original saved cover and its full import history. Room/meal concepts and traits are intentionally
 * outside this contract: those are hotel-scoped product dictionaries handled by a
 * separate reviewed layer. The explicit syncImported mode instead synchronizes
 * supported hotel CONTENT after proving import origin and source freshness; it
 * never modifies offer dictionaries. Its policy is in the adjacent trait.
 */
declare(strict_types=1);
require_once __DIR__ . '/hotel-presentation-read-v1.php';
require_once __DIR__ . '/anytour-profile-content-sync-v1.php';
require_once __DIR__ . '/anytour-profile-official-review-v1.php';

final class AnyTourProfileEnrichmentV1
{
    use AnyTourProfileContentSyncV1;
    use AnyTourProfileOfficialReviewV1;
    public const MAX_BATCH = 250;
    public const LOCAL_ALIAS_NAMESPACE = 'anytour_local_id';
    public const LOCAL_ALIAS_ACQUIRED_VIA = 'canonical_local_alias_v1';
    public const PROVENANCE_NAMESPACE = 'profile_enrichment:legacy_saved_v1';
    public const PROVENANCE_ACQUIRED_VIA = 'profile_fill_missing_v1';
    private const NATIVE_GALLERY_KIND = 'reviewed_tourvisor_gallery';

    private const ALIAS_KEYS = [
        'accepted_local_hotel_id', 'canonical_hotel_id', 'derived_from_namespace',
        'derived_from_source_sha256', 'schema_version',
    ];
    private const TARGET_FIELDS = [
        'region','subRegion','category','rating','coordinates','description','primaryImage','images',
        'address','place','build','repair','square','hotelInformation.infrastructure','hotelInformation.services',
    ];

    public function __construct(private PDO $pdo) {}

    /** Opt-in HC-1 scope; null alone retains the original all-field demand queue. */
    private static function contentScope(?array $targets, int $limit, bool $syncImported = false): ?array
    {
        if ($targets === null) {
            if ($syncImported) throw new InvalidArgumentException('ANYTOUR_PROFILE_ENRICH_SYNC_REQUIRES_SCOPE');
            return null;
        }
        if (!array_is_list($targets) || $targets === [] || count($targets) > ($syncImported ? self::MAX_BATCH : 20) || count($targets) !== $limit) {
            throw new InvalidArgumentException('ANYTOUR_PROFILE_ENRICH_CONTENT_SCOPE');
        }
        $scope = []; $localIds = []; $reviewedPhotos = []; $nativeSources = [];
        foreach ($targets as $target) {
            $hasReview = !$syncImported && is_array($target) && array_key_exists('coverReview', $target);
            $keys = ['anytourHotelId','localHotelId','fields'];
            if ($hasReview) $keys[] = 'coverReview';
            if (!is_array($target) || !self::exactKeys($target, $keys)
                || !is_array($target['fields']) || !array_is_list($target['fields']) || $target['fields'] === []) {
                throw new InvalidArgumentException('ANYTOUR_PROFILE_ENRICH_CONTENT_SCOPE');
            }
            $own = self::positiveInt($target['anytourHotelId']);
            $local = self::positiveInt($target['localHotelId']);
            if (isset($scope[$own]) || isset($localIds[$local])) {
                throw new InvalidArgumentException('ANYTOUR_PROFILE_ENRICH_CONTENT_SCOPE_DUPLICATE');
            }
            $fields = [];
            foreach ($target['fields'] as $field) {
                if (!is_string($field) || !in_array($field, $syncImported ? self::SYNC_FIELDS : ['description','primaryImage','images'], true)
                    || isset($fields[$field])) {
                    throw new InvalidArgumentException('ANYTOUR_PROFILE_ENRICH_CONTENT_SCOPE_FIELD');
                }
                $fields[$field] = true;
            }
            $names = array_keys($fields); sort($names, SORT_STRING);
            $scope[$own] = ['anytourHotelId'=>$own,'localHotelId'=>$local,'fields'=>$names];
            if ($hasReview) {
                $review = $target['coverReview'];
                $reviewKeys = ['beforeSha256','savedSha256','photoSha256','replaceRegional'];
                $native = is_array($review) && array_key_exists('nativeGallery', $review);
                if ($native) $reviewKeys[] = 'nativeGallery';
                if ($names !== ['images','primaryImage'] || !is_array($review)
                    || !self::exactKeys($review, $reviewKeys)
                    || !self::officialSha($review['beforeSha256']) || !self::officialSha($review['savedSha256'])
                    || !self::officialSha($review['photoSha256']) || !is_bool($review['replaceRegional'])) {
                    throw new InvalidArgumentException('ANYTOUR_PROFILE_ENRICH_CONTENT_SCOPE_COVER');
                }
                $hashes = [$review['photoSha256']];
                if ($native) {
                    $hashes = self::nativePhotoHashes($review['nativeGallery'], $local, $review['photoSha256']);
                    $raw = $review['nativeGallery']['rawSha256'];
                    if (isset($nativeSources[$raw])) throw new InvalidArgumentException('HC1_COVER_DUPLICATE_SOURCE');
                    $nativeSources[$raw] = true;
                }
                // Include secondary images. Different hotel URLs can resolve to the same file.
                foreach ($hashes as $digest) {
                    if (isset($reviewedPhotos[$digest])) throw new InvalidArgumentException('HC1_COVER_DUPLICATE_PHOTO');
                    $reviewedPhotos[$digest] = true;
                }
                $scope[$own]['coverReview'] = $review;
            }
            $localIds[$local] = true;
        }
        ksort($scope, SORT_NUMERIC);
        return $scope;
    }

    /** The admitted caller verifies the native response and photo bytes offline. */
    private static function nativePhotoHashes(mixed $gallery, int $local, string $cover): array
    {
        if (!is_array($gallery) || !self::exactKeys($gallery, ['rawSha256','observedAt','images'])
            || !self::officialSha($gallery['rawSha256']) || !is_int($gallery['observedAt'])
            || $gallery['observedAt'] < 1 || $gallery['observedAt'] > 253402300799
            || !is_array($gallery['images']) || !array_is_list($gallery['images'])
            || !$gallery['images'] || count($gallery['images']) > 10) {
            throw new InvalidArgumentException('HC1_COVER_NATIVE_GALLERY');
        }
        $hashes = [];
        foreach ($gallery['images'] as $photo) {
            if (!is_array($photo) || !self::exactKeys($photo, ['url','sha256'])
                || !self::officialSha($photo['sha256']) || !is_string($photo['url'])
                || !preg_match('~\Ahttps://static[.]tourvisor[.]ru/hotel_pics/verybig/1/' . $local . '-[0-9]{1,20}[.]jpg\z~D', $photo['url'])
                || isset($hashes[$photo['url']])) {
                throw new InvalidArgumentException('HC1_COVER_NATIVE_IMAGE');
            }
            $hashes[$photo['url']] = $photo['sha256'];
        }
        if ($gallery['images'][0]['sha256'] !== $cover) throw new InvalidArgumentException('HC1_COVER_NATIVE_PRIMARY');
        return array_values($hashes);
    }

    private static function exactKeys(array $value, array $expected): bool
    {
        return count($value) === count($expected)
            && array_diff($expected, array_keys($value)) === []
            && array_diff(array_keys($value), $expected) === [];
    }

    private static function stable(mixed $value): mixed
    {
        if (!is_array($value)) return $value;
        if (array_is_list($value)) return array_map([self::class, 'stable'], $value);
        ksort($value, SORT_STRING);
        foreach ($value as $key => $item) $value[$key] = self::stable($item);
        return $value;
    }

    public static function json(array $value): string
    {
        return json_encode(self::stable($value), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }

    private static function positiveInt(mixed $value): int
    {
        if (is_int($value) && $value > 0) return $value;
        if (is_string($value) && preg_match('/\A[1-9][0-9]*\z/D', $value)
            && filter_var($value, FILTER_VALIDATE_INT) !== false) return (int)$value;
        throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_ID');
    }

    private static function utc(mixed $value): string
    {
        if (!is_string($value) || trim($value) === '') throw new InvalidArgumentException('ANYTOUR_PROFILE_ENRICH_THROUGH');
        try { $time = new DateTimeImmutable($value); }
        catch (Throwable) { throw new InvalidArgumentException('ANYTOUR_PROFILE_ENRICH_THROUGH'); }
        return $time->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    }

    private static function limit(mixed $value): int
    {
        if ((!is_int($value) && !is_string($value)) || !preg_match('/\A[1-9][0-9]*\z/D', (string)$value)) {
            throw new InvalidArgumentException('ANYTOUR_PROFILE_ENRICH_LIMIT');
        }
        $limit = (int)$value;
        if ($limit < 1 || $limit > self::MAX_BATCH) throw new InvalidArgumentException('ANYTOUR_PROFILE_ENRICH_LIMIT');
        return $limit;
    }

    private static function operation(string $value): string
    {
        if (!preg_match('/\A[a-z0-9][a-z0-9_-]{0,127}\z/D', $value)) {
            throw new InvalidArgumentException('ANYTOUR_PROFILE_ENRICH_OPERATION');
        }
        return $value;
    }

    private function assertSchema(): void
    {
        if ($this->pdo->getAttribute(PDO::ATTR_DRIVER_NAME) !== 'mysql') {
            throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_MYSQL');
        }
        $wanted = [
            'anytour_catalog_control','anytour_hotels','anytour_hotel_sources',
            'catalog_hotels','catalog_hotel_details','tour_price_observations',
        ];
        $quoted = "'" . implode("','", $wanted) . "'";
        $rows = $this->pdo->query("SELECT TABLE_NAME,ENGINE,TABLE_TYPE FROM information_schema.TABLES
            WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ($quoted)")->fetchAll(PDO::FETCH_ASSOC);
        $byName = [];
        foreach ($rows as $row) $byName[(string)$row['TABLE_NAME']] = $row;
        foreach ($wanted as $table) {
            if (($byName[$table]['ENGINE'] ?? null) !== 'InnoDB'
                || ($byName[$table]['TABLE_TYPE'] ?? null) !== 'BASE TABLE') {
                throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_SCHEMA');
            }
        }
        $version = $this->pdo->query('SELECT schema_version FROM anytour_catalog_control WHERE singleton_id=1')->fetchColumn();
        if ((int)$version !== 1) throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_SCHEMA_VERSION');
    }

    private static function decodeProfile(array $row): array
    {
        $json = $row['profile_json'] ?? null;
        $sha = $row['profile_sha256'] ?? null;
        if (!is_string($json) || !is_string($sha) || !preg_match('/\A[a-f0-9]{64}\z/D', $sha)
            || !hash_equals($sha, hash('sha256', $json))) {
            throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_PROFILE_INTEGRITY');
        }
        try { $profile = json_decode($json, true, 512, JSON_THROW_ON_ERROR); }
        catch (Throwable) { throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_PROFILE_JSON'); }
        if (!is_array($profile)) throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_PROFILE_JSON');
        return $profile;
    }

    private static function decodeAlias(array $row): array
    {
        $localId = self::positiveInt($row['local_id'] ?? null);
        $ownId = self::positiveInt($row['anytour_hotel_id'] ?? null);
        if (($row['alias_acquired_via'] ?? null) !== self::LOCAL_ALIAS_ACQUIRED_VIA
            || !is_string($row['alias_source_json'] ?? null)
            || !is_string($row['alias_source_sha256'] ?? null)
            || !preg_match('/\A[a-f0-9]{64}\z/D', $row['alias_source_sha256'])
            || !hash_equals($row['alias_source_sha256'], hash('sha256', $row['alias_source_json']))) {
            throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_ALIAS_INTEGRITY');
        }
        try { $source = json_decode($row['alias_source_json'], true, 32, JSON_THROW_ON_ERROR); }
        catch (Throwable) { throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_ALIAS_JSON'); }
        if (!is_array($source) || !self::exactKeys($source, self::ALIAS_KEYS)
            || ($source['schema_version'] ?? null) !== 1
            || ($source['accepted_local_hotel_id'] ?? null) !== $localId
            || ($source['canonical_hotel_id'] ?? null) !== $ownId
            || ($source['derived_from_namespace'] ?? null) !== 'legacy_catalog'
            || !is_string($source['derived_from_source_sha256'] ?? null)
            || !preg_match('/\A[a-f0-9]{64}\z/D', $source['derived_from_source_sha256'])) {
            throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_ALIAS_SEMANTICS');
        }
        return ['localId'=>$localId,'ownId'=>$ownId];
    }

    private static function namedNode(mixed $value): ?array
    {
        if (!is_array($value) || !is_string($value['name'] ?? null) || trim($value['name']) === '') return null;
        return ['name'=>trim($value['name'])];
    }

    private static function text(mixed $value): ?string
    {
        if (!is_string($value)) return null;
        $value = trim($value);
        return $value === '' ? null : $value;
    }

    private static function positiveNumber(mixed $value): int|float|null
    {
        if (!is_int($value) && !is_float($value)) return null;
        return is_finite((float)$value) && (float)$value > 0 ? $value : null;
    }

    private static function coordinates(mixed $value): ?array
    {
        if (!is_array($value) || !is_numeric($value['latitude'] ?? null) || !is_numeric($value['longitude'] ?? null)) return null;
        $lat = (float)$value['latitude']; $lon = (float)$value['longitude'];
        if (!is_finite($lat) || !is_finite($lon) || $lat < -90 || $lat > 90 || $lon < -180 || $lon > 180) return null;
        return ['latitude'=>$lat,'longitude'=>$lon];
    }

    private static function nonEmptyList(mixed $value): ?array
    {
        return is_array($value) && array_is_list($value) && $value !== [] ? $value : null;
    }

    /** Only fields LOCAL is allowed to fill automatically in this layer. */
    private static function sourceFacts(array $source): array
    {
        $images = self::nonEmptyList($source['images'] ?? null);
        $infrastructure = self::nonEmptyList($source['infrastructure'] ?? null);
        $services = self::nonEmptyList($source['services'] ?? null);
        return [
            'region'=>self::namedNode($source['region'] ?? null),
            'subRegion'=>self::namedNode($source['subRegion'] ?? null),
            'category'=>self::positiveNumber($source['category'] ?? null),
            'rating'=>self::positiveNumber($source['rating'] ?? null),
            'coordinates'=>self::coordinates($source['coordinates'] ?? null),
            'description'=>self::text($source['description'] ?? null),
            'primaryImage'=>self::text($source['primaryImage'] ?? null),
            'images'=>$images,
            'address'=>self::text($source['address'] ?? null),
            'place'=>self::text($source['place'] ?? null),
            'build'=>self::text($source['build'] ?? null),
            'repair'=>self::text($source['repair'] ?? null),
            'square'=>self::text($source['square'] ?? null),
            'hotelInformation.infrastructure'=>$infrastructure,
            'hotelInformation.services'=>$services,
            'detailsFetchedAt'=>self::text($source['detailsFetchedAt'] ?? null),
        ];
    }

    private static function ownValue(array $profile, string $path): mixed
    {
        if (str_starts_with($path, 'hotelInformation.')) {
            $key = substr($path, strlen('hotelInformation.'));
            return is_array($profile['hotelInformation'] ?? null) ? ($profile['hotelInformation'][$key] ?? null) : null;
        }
        return $profile[$path] ?? null;
    }

    private static function missing(mixed $value): bool
    {
        if ($value === null) return true;
        if (is_string($value)) return trim($value) === '';
        if (is_array($value)) return $value === [];
        return false;
    }

    private static function patch(array $profile, array $facts): array
    {
        $patch = [];
        foreach (self::TARGET_FIELDS as $field) {
            $source = $facts[$field] ?? null;
            if ($source === null || (is_array($source) && $source === [])) continue;
            if (self::missing(self::ownValue($profile, $field))) $patch[$field] = $source;
        }
        return $patch;
    }

    private static function preservedConflicts(array $profile, array $facts): array
    {
        $conflicts = [];
        foreach (self::TARGET_FIELDS as $field) {
            $source = $facts[$field] ?? null;
            if ($source === null || (is_array($source) && $source === [])) continue;
            $own = self::ownValue($profile, $field);
            if (!self::missing($own) && self::stable($own) !== self::stable($source)) $conflicts[] = $field;
        }
        return $conflicts;
    }

    private static function applyPatch(array $profile, array $patch, bool $syncImported = false): array
    {
        foreach ($patch as $field => $value) {
            if (!in_array($field, $syncImported ? self::SYNC_FIELDS : self::TARGET_FIELDS, true)) throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_PATCH_FIELD');
            if (!$syncImported && !self::missing(self::ownValue($profile, $field))) throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_OVERWRITE_GUARD');
            if (str_starts_with($field, 'hotelInformation.')) {
                $key = substr($field, strlen('hotelInformation.'));
                if (!is_array($profile['hotelInformation'] ?? null)) $profile['hotelInformation'] = [];
                $profile['hotelInformation'][$key] = $value;
            } else {
                $profile[$field] = $value;
            }
        }
        return $profile;
    }

    /**
     * Stable demand order: user searches first, then all saved observations, then most
     * recent observation, then canonical ID. `through` freezes the demand boundary so
     * a live search arriving between plan and apply cannot silently change the batch.
     */
    private static function rankedSql(?array $scope): string
    {
        // contentScope() validated both ID sets. Filter observations before grouping
        // by the leading column of idx_price_hotel_date, not by the canonical IDs.
        $scopeSql = $scope === null ? '' : ' AND h.id IN (' . implode(',', array_keys($scope)) . ')';
        $demandSql = $scope === null ? '' : 'hotel_id IN (' . implode(',', array_column($scope, 'localHotelId')) . ') AND ';
        return "SELECT h.id AS anytour_hotel_id,h.profile_json,h.profile_sha256,h.revision,
                       CAST(s.external_key AS CHAR) AS local_id,s.acquired_via AS alias_acquired_via,
                       s.source_json AS alias_source_json,s.source_sha256 AS alias_source_sha256,
                       COALESCE(d.user_search_count,0) AS user_search_count,
                       COALESCE(d.observation_count,0) AS observation_count,d.last_seen_at AS demand_last_seen_at
                FROM anytour_hotels h
                JOIN anytour_hotel_sources s ON s.anytour_hotel_id=h.id AND s.namespace='anytour_local_id'
                LEFT JOIN (
                    SELECT hotel_id,SUM(source='user_search') AS user_search_count,
                           COUNT(*) AS observation_count,MAX(observed_at) AS last_seen_at
                    FROM tour_price_observations WHERE {$demandSql}observed_at<=:through GROUP BY hotel_id
                ) d ON d.hotel_id=CAST(s.external_key AS UNSIGNED)
                WHERE h.is_active=1{$scopeSql}
                ORDER BY user_search_count DESC,observation_count DESC,
                         (d.last_seen_at IS NULL) ASC,d.last_seen_at DESC,h.id ASC";
    }

    private function rankedRows(string $through, ?array $scope = null): array
    {
        $stmt = $this->pdo->prepare(self::rankedSql($scope));
        $stmt->execute(['through'=>$through]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        if ($scope !== null && count($rows) !== count($scope)) {
            throw new DomainException('ANYTOUR_PROFILE_ENRICH_SCOPE_IDENTITY');
        }
        if (count($rows) < 1 || count($rows) > 250000) throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_COHORT_BOUND');
        $seenOwn = [];
        foreach ($rows as $row) {
            $alias = self::decodeAlias($row);
            if ($scope !== null && (!isset($scope[$alias['ownId']])
                || $scope[$alias['ownId']]['localHotelId'] !== $alias['localId'])) {
                throw new DomainException('ANYTOUR_PROFILE_ENRICH_SCOPE_IDENTITY');
            }
            if (isset($seenOwn[$alias['ownId']])) throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_DUPLICATE_ALIAS_TARGET');
            $seenOwn[$alias['ownId']] = true;
            self::decodeProfile($row);
            if ((int)($row['revision'] ?? 0) < 1) throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_REVISION');
        }
        return $rows;
    }

    /**
     * HC-1 reviewed photo pair only. A regional thumbnail is replaceable only when
     * it is the entire original imported gallery. A failed URL is never sufficient.
     */
    private static function withoutImportedRegion(array $profile, int $region): array
    {
        $old = $profile['primaryImage'] ?? null;
        if ($region < 1 || !is_string($old) || !v2_hotel_detail_is_regional_placeholder_url($old)
            || $old !== 'https://static.tourvisor.ru/hotel_pics/reg-400/'.$region.'.jpg'
            || ($profile['images'] ?? null) !== [$old]) {
            throw new DomainException('HC1_NOT_SOLE_REGION_IMAGE');
        }
        $profile['primaryImage'] = null;
        $profile['images'] = [];
        return $profile;
    }

    /** initialProfile() drops dictionary IDs. Compare them on the two legacy snapshots. */
    private static function coverRegionId(array $seed, array $saved, array $profile): int
    {
        foreach (['country','region','subRegion'] as $field) {
            $original = $seed[$field] ?? null;
            $current = $saved[$field] ?? null;
            $own = $profile[$field] ?? null;
            if ($field === 'subRegion' && $original === null && $current === null && $own === null) continue;
            $id = $original['id'] ?? null;
            $name = self::namedNode($original);
            if (!is_int($id) || $id < 1 || ($current['id'] ?? null) !== $id
                || $name === null || self::namedNode($current) !== $name || self::namedNode($own) !== $name
                || (array_key_exists('id', $own) && $own['id'] !== $id)) {
                throw new DomainException('HC1_COVER_GEOGRAPHY_CHANGED');
            }
        }
        return $seed['region']['id'];
    }

    /** A matching URL pair alone cannot attest to the reviewed bytes. */
    private static function assertCoverReplay(array $review, array $proof, array $records, array $seed, int $regionId): void
    {
        // syncOrigin returns verified receipts from the current revision back to the seed.
        // Ignore unrelated history and later text edits. Stop at the last media change.
        $byHash = array_column($records, null, 'source_sha256');
        foreach ($proof['receipts'] as $index => $hash) {
            $record = $byHash[$hash];
            $receipt = self::syncJson($record);
            // syncOrigin validated the required list. Never let a second, contradictory
            // list override its meaning or let an invalid review pass as a text edit.
            if (array_key_exists('fields_updated', $receipt) && array_key_exists('fields_filled', $receipt)) break;
            $fields = $receipt['fields_updated'] ?? $receipt['fields_filled'];
            if (!array_key_exists('cover_review', $receipt) && !array_intersect(['images','primaryImage'], $fields)) continue;
            $expected = $review + ['seedSha256'=>$proof['seedSha256']];
            if ($review['replaceRegional']) {
                $expected['regionId'] = $regionId;
            } else {
                $expected['receipts'] = array_slice($proof['receipts'], $index + 1);
            }
            if ($record['namespace'] !== self::PROVENANCE_NAMESPACE || $fields !== ['images','primaryImage']
                || !self::syncEqual($receipt['cover_review'] ?? null, $expected)) break;
            $gallery = $review['nativeGallery'] ?? null;
            if ($gallery !== null && (($receipt['source_kind'] ?? null) !== self::NATIVE_GALLERY_KIND
                || ($receipt['source_raw_sha256'] ?? null) !== $gallery['rawSha256']
                || ($receipt['details_fetched_at'] ?? null) !== gmdate('Y-m-d H:i:s', $gallery['observedAt']))) break;
            if ($review['replaceRegional']) {
                if ($receipt['result_revision'] !== 2 || self::syncTime($receipt['details_fetched_at'] ?? null) === null) break;
                self::withoutImportedRegion($seed, $regionId);
            }
            return;
        }
        throw new DomainException('HC1_COVER_REVIEW_MISMATCH');
    }

    /** Bind the reviewed saved snapshot and the caller's offline photo digest. No URL lookup or media download. */
    private function reviewedCover(array $review, array $row, array $profile, array $saved, string $through): ?array
    {
        $id = (int)$row['anytour_hotel_id'];
        $local = (int)$row['local_id'];
        $url = $saved['primaryImage'] ?? null;
        if (($saved['id'] ?? null) !== $local || !is_string($url)
            || !preg_match('~\Ahttps://static[.]tourvisor[.]ru/hotel_pics/main400/([1-9][0-9]*)[.]jpg\z~D', $url, $match)
            || $match[1] !== (string)$local || ($saved['images'] ?? null) !== [$url]
            || v2_hotel_detail_images($saved) !== [$url]
            || !hash_equals($review['savedSha256'], hash('sha256', self::json($saved)))
            || self::text($saved['name'] ?? null) === null || ($saved['name'] ?? null) !== ($profile['name'] ?? null)
            || v2_hotel_detail_is_generic_product_name($saved['name'] ?? null)) {
            throw new DomainException('HC1_COVER_SOURCE_CHANGED');
        }
        $stamp = self::syncTime($saved['detailsFetchedAt'] ?? null);
        if ($stamp !== null && $stamp > $through) throw new DomainException('HC1_COVER_TIME');
        $gallery = $review['nativeGallery'] ?? null;
        $images = [$url];
        if ($gallery !== null) {
            $observed = gmdate('Y-m-d H:i:s', $gallery['observedAt']);
            if (($saved['country']['id'] ?? null) !== 1) throw new DomainException('HC1_COVER_NATIVE_COUNTRY');
            if ($stamp === null || $observed < $stamp || $observed > $through) {
                throw new DomainException('HC1_COVER_NATIVE_TIME');
            }
            $images = array_column($gallery['images'], 'url');
        }
        $samePair = ($profile['primaryImage'] ?? null) === $images[0] && ($profile['images'] ?? null) === $images;
        if (!$samePair) {
            // Hash the unfiltered projection. publicProfile() would hide the regional value being reviewed.
            $before = array_merge($profile, ['id'=>$id,'catalog'=>'anytour','revision'=>(int)$row['revision']]);
            if (!hash_equals($review['beforeSha256'], hash('sha256', self::json($before)))) {
                throw new DomainException('HC1_COVER_BEFORE_CHANGED');
            }
            if (!$review['replaceRegional']) {
                if (($profile['primaryImage'] ?? null) !== null || ($profile['images'] ?? null) !== []) {
                    throw new DomainException('HC1_COVER_ALREADY_PRESENT');
                }
            } elseif ((int)$row['revision'] !== 1 || $stamp === null) {
                throw new DomainException('HC1_COVER_NOT_INITIAL');
            }
        }

        // Empty media may follow text-only writes or a manual edit. Prove the full
        // history back to the same seed as the accepted alias in both review modes.
        $q = $this->pdo->prepare("SELECT namespace,external_key,anytour_hotel_id,acquired_via,source_json,source_sha256
            FROM anytour_hotel_sources WHERE anytour_hotel_id=? AND namespace IN ('legacy_catalog',?,?)");
        $q->execute([$id,self::PROVENANCE_NAMESPACE,self::SYNC_NAMESPACE]);
        $records = $q->fetchAll(PDO::FETCH_ASSOC);
        $proof = self::syncOrigin($row, $profile, $records, $local);
        $alias = json_decode($row['alias_source_json'], true, 32, JSON_THROW_ON_ERROR);
        // At first import the saved DTO must pass its original freshness check.
        // On replay the verified chain includes the newer native receipt itself.
        if ($samePair && $gallery !== null) $stamp = $observed;
        if (!hash_equals($proof['seedSha256'], $alias['derived_from_source_sha256'])
            || ($proof['notBefore'] !== null && ($stamp === null || $stamp < $proof['notBefore']))) {
            throw new DomainException('HC1_COVER_ORIGIN_CHANGED');
        }
        // syncOrigin established a unique, hash-checked legacy_catalog record.
        $seed = json_decode(array_column($records, 'source_json', 'namespace')['legacy_catalog'], true, 512, JSON_THROW_ON_ERROR);
        $regionId = self::coverRegionId($seed, $saved, $profile);
        if ($samePair) {
            self::assertCoverReplay($review, $proof, $records, $seed, $regionId);
            return null;
        }
        if (!$review['replaceRegional']) {
            return $review + ['seedSha256'=>$proof['seedSha256'],'receipts'=>$proof['receipts']];
        }
        return $review + ['seedSha256'=>$proof['seedSha256'],'regionId'=>$regionId];
    }

    private function snapshot(int $limit, string $through, ?array $scope = null): array
    {
        $rows = $this->rankedRows($through, $scope);
        // Search3 reads through legacy_catalog. Recheck that exact bridge in the
        // plan and apply snapshots, even when only filling previously empty images.
        $reviewed = array_filter($scope ?? [], static fn(array $item): bool => isset($item['coverReview']));
        if ($reviewed !== []) {
            $targets = (new AnyTourCanonicalCatalog($this->pdo))->legacyTargets(array_column($reviewed, 'localHotelId'));
            foreach ($reviewed as $item) {
                if (($targets[$item['localHotelId']] ?? null) !== $item['anytourHotelId']) {
                    throw new DomainException('HC1_COVER_TARGET_CHANGED');
                }
            }
        }
        $selected = [];
        $scanned = 0;
        $fillableProfiles = 0;
        $preservedConflictCounts = [];
        for ($offset = 0; $offset < count($rows) && count($selected) < $limit; $offset += HOTEL_PRESENTATION_READ_LIMIT) {
            $chunk = array_slice($rows, $offset, HOTEL_PRESENTATION_READ_LIMIT);
            $localIds = array_map(static fn(array $row): int => self::positiveInt($row['local_id']), $chunk);
            $saved = hotel_presentation_read_many($this->pdo, $localIds);
            $byLocal = [];
            foreach ($saved['items'] as $item) $byLocal[(int)$item['id']] = $item;
            foreach ($chunk as $row) {
                ++$scanned;
                $alias = self::decodeAlias($row);
                $source = $byLocal[$alias['localId']] ?? null;
                $review = $scope[$alias['ownId']]['coverReview'] ?? null;
                if (!is_array($source)) {
                    if ($review !== null) throw new DomainException('HC1_COVER_SOURCE_MISSING');
                    continue;
                }
                $profile = self::decodeProfile($row);
                if ($review !== null) {
                    $review = $this->reviewedCover($review, $row, $profile, $source, $through);
                    if ($review === null) continue;
                    if ($review['replaceRegional']) $profile = self::withoutImportedRegion($profile, $review['regionId']);
                }
                $facts = self::sourceFacts($source);
                $gallery = $review['nativeGallery'] ?? null;
                if ($gallery !== null) {
                    // The saved DTO remains unchanged. Only the reviewed media come from the native response.
                    $facts['images'] = array_column($gallery['images'], 'url');
                    $facts['primaryImage'] = $facts['images'][0];
                    $facts['detailsFetchedAt'] = gmdate('Y-m-d H:i:s', $gallery['observedAt']);
                }
                $patch = self::patch($profile, $facts);
                $conflicts = self::preservedConflicts($profile, $facts);
                if ($scope !== null) {
                    $allowed = $scope[$alias['ownId']]['fields'];
                    $patch = array_intersect_key($patch, array_fill_keys($allowed, true));
                    $conflicts = array_values(array_intersect($conflicts, $allowed));
                }
                foreach ($conflicts as $field) $preservedConflictCounts[$field] = ($preservedConflictCounts[$field] ?? 0) + 1;
                if ($patch === []) continue;
                ++$fillableProfiles;
                $fingerprint = [
                    'localId'=>$alias['localId'],
                    'facts'=>$facts,
                ];
                if ($gallery !== null) $fingerprint['nativeGallery'] = $gallery;
                $sourceFingerprint = hash('sha256', self::json($fingerprint));
                $selected[] = [
                    'anytourHotelId'=>$alias['ownId'],
                    'localHotelId'=>$alias['localId'],
                    'expectedProfileSha256'=>(string)$row['profile_sha256'],
                    'expectedRevision'=>(int)$row['revision'],
                    'sourceFingerprint'=>$sourceFingerprint,
                    'detailsFetchedAt'=>$facts['detailsFetchedAt'],
                    'patch'=>$patch,
                    'preservedConflicts'=>$conflicts,
                    'demand'=>[
                        'userSearches'=>(int)$row['user_search_count'],
                        'observations'=>(int)$row['observation_count'],
                        'lastSeenAt'=>$row['demand_last_seen_at'] === null ? null : (string)$row['demand_last_seen_at'],
                    ],
                ];
                if ($scope !== null) {
                    // The private plan is also the exact before-image for a guarded rollback.
                    // Neither raw profile nor description/image URLs belong in a public receipt.
                    $last = count($selected) - 1;
                    $selected[$last]['expectedAliasSha256'] = (string)$row['alias_source_sha256'];
                    $selected[$last]['beforeProfileJson'] = (string)$row['profile_json'];
                    if ($review !== null) $selected[$last]['coverReview'] = $review;
                }
                if (count($selected) >= $limit) break;
            }
        }
        ksort($preservedConflictCounts, SORT_STRING);
        $core = [
            'schemaVersion'=>1,
            'demandThrough'=>$through,
            'limit'=>$limit,
            'activeProfiles'=>count($rows),
            'scannedProfiles'=>$scanned,
            'selected'=>$selected,
            'preservedConflictCounts'=>$preservedConflictCounts,
            'roomMealFieldsExcluded'=>true,
            'traitsExcluded'=>true,
        ];
        if ($scope !== null) $core['contentScope'] = array_values($scope);
        $core['planSha256'] = hash('sha256', self::json($core));
        return $core;
    }

    public function plan(mixed $requestedLimit, mixed $demandThrough, ?array $contentScope = null, bool $syncImported = false): array
    {
        $limit = self::limit($requestedLimit);
        $scope = self::contentScope($contentScope, $limit, $syncImported);
        $through = self::utc($demandThrough);
        $this->assertSchema();
        if ($this->pdo->inTransaction()) throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_CALLER_TRANSACTION');
        $this->pdo->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $this->pdo->exec('SET TRANSACTION READ ONLY');
        $this->pdo->beginTransaction();
        try {
            $snapshot = $syncImported ? $this->syncSnapshot($limit, $through, $scope) : $this->snapshot($limit, $through, $scope);
            $this->pdo->commit();
        } catch (Throwable $error) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            throw $error;
        }
        return ['status'=>'prepared_read_only','writes'=>0,'supplierCalls'=>0] + $snapshot;
    }

    public function planOfficial11(array $approved): array
    {
        return $this->planOfficial($approved, false);
    }

    public function planOfficial26(array $approved): array
    {
        return $this->planOfficial($approved, true);
    }

    private function planOfficial(array $approved, bool $mixed26): array
    {
        $approval = self::officialApproved($approved, $mixed26);
        $this->officialSchema();
        if ($this->pdo->inTransaction()) throw new RuntimeException('ANYTOUR_PROFILE_OFFICIAL_CALLER_TRANSACTION');
        $this->pdo->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $this->pdo->exec('SET TRANSACTION READ ONLY');
        $this->pdo->beginTransaction();
        try {
            $snapshot = $this->officialSnapshot($approval, false);
            $this->pdo->commit();
        } catch (Throwable $error) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            throw $error;
        }
        return ['status'=>'prepared_read_only','writes'=>0,'supplierCalls'=>0] + $snapshot;
    }

    /** Existing canonical owner, one transaction; only the three approved missing fields. */
    public function applyOfficial11(string $operation, array $approved, string $expectedPlanSha): array
    {
        return $this->applyOfficial($operation, $approved, $expectedPlanSha, false);
    }

    public function applyOfficial26(string $operation, array $approved, string $expectedPlanSha): array
    {
        return $this->applyOfficial($operation, $approved, $expectedPlanSha, true);
    }

    private function applyOfficial(string $operation, array $approved, string $expectedPlanSha, bool $mixed26): array
    {
        $operation = self::operation($operation);
        $approval = self::officialApproved($approved, $mixed26);
        if (!self::officialSha($expectedPlanSha)) throw new InvalidArgumentException('ANYTOUR_PROFILE_OFFICIAL_PLAN_SHA');
        $this->officialSchema();
        if ($this->pdo->inTransaction()) throw new RuntimeException('ANYTOUR_PROFILE_OFFICIAL_CALLER_TRANSACTION');
        $this->pdo->exec('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
        $this->pdo->exec('SET TRANSACTION READ WRITE');
        $this->pdo->beginTransaction();
        $expected = []; $commitAttempted = false; $commitError = null;
        $profilesUpdated = 0; $fieldsFilled = 0;
        $fieldCounts = array_fill_keys(self::OFFICIAL_FIELDS, 0);
        try {
            // Every admitted profile and source row is locked, in own-ID order, before the first write.
            $snapshot = $this->officialSnapshot($approval, true);
            if (!hash_equals($expectedPlanSha, $snapshot['planSha256'])) throw new DomainException('ANYTOUR_PROFILE_OFFICIAL_PLAN_DRIFT');
            $update = $this->pdo->prepare('UPDATE anytour_hotels SET profile_json=?,profile_sha256=?,revision=?,updated_at=UTC_TIMESTAMP()
                WHERE id=? AND profile_sha256=? AND revision=? AND is_active=1');
            $insertProvenance = $this->pdo->prepare('INSERT INTO anytour_hotel_sources
                (namespace,external_key,anytour_hotel_id,acquired_via,source_json,source_sha256,first_seen_at,last_seen_at)
                VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())');
            foreach ($snapshot['selected'] as $item) {
                $id = $item['anytourHotelId'];
                $fields = array_keys($item['patch']);
                $want = [
                    'profileJson'=>$item['beforeProfileJson'],'profileSha256'=>$item['expectedProfileSha256'],
                    'revision'=>$item['expectedRevision'],'fields'=>$fields,'externalKey'=>null,'provenanceSha256'=>null,
                ];
                if ($fields !== []) {
                    $profile = json_decode($item['beforeProfileJson'], true, 512, JSON_THROW_ON_ERROR);
                    $want['profileJson'] = self::json(self::applyPatch($profile, $item['patch']));
                    $want['profileSha256'] = hash('sha256', $want['profileJson']);
                    $want['revision']++;
                    $update->execute([$want['profileJson'],$want['profileSha256'],$want['revision'],$id,$item['expectedProfileSha256'],$item['expectedRevision']]);
                    if ($update->rowCount() !== 1) throw new RuntimeException('ANYTOUR_PROFILE_OFFICIAL_UPDATE');
                    $target = $approval['targets'][$id];
                    $provenance = [
                        'schema_version'=>1,'operation'=>$operation,'canonical_hotel_id'=>$id,'work_id'=>$target['workId'],
                        'content_policy'=>$approval['sourcePolicy'],'source_kind'=>'owner_reviewed_official_web',
                        'approval_ref'=>$approval['approvalRef'],'manifest_sha256'=>$approval['manifestSha256'],
                        'proposed_actions_sha256'=>$approval['actionsSha256'],'original_package_sha256'=>$approval['originalPackageSha256'],
                        'previous_profile_sha256'=>$item['expectedProfileSha256'],'result_profile_sha256'=>$want['profileSha256'],
                        'result_revision'=>$want['revision'],'source_fingerprint'=>$item['sourceFingerprint'],
                        'previous_source_state_sha256'=>$item['sourceStateSha256'],'identity_before'=>$target['expectedIdentity'],
                        'official_sources'=>$target['sources'],'verified_photos'=>$target['photos'],
                        'fields_filled'=>$fields,'preserved_fields'=>$item['preservedFields'],
                        'room_meal_fields_excluded'=>true,'traits_excluded'=>true,
                    ];
                    $provenanceJson = self::json($provenance);
                    $want['provenanceSha256'] = hash('sha256', $provenanceJson);
                    $want['externalKey'] = $approval['actionsSha256'] . ':' . $id;
                    $insertProvenance->execute([self::OFFICIAL_NAMESPACE,$want['externalKey'],$id,self::OFFICIAL_ACQUIRED_VIA,$provenanceJson,$want['provenanceSha256']]);
                    if ($insertProvenance->rowCount() !== 1) throw new RuntimeException('ANYTOUR_PROFILE_OFFICIAL_PROVENANCE');
                    ++$profilesUpdated;
                    foreach ($fields as $field) { ++$fieldCounts[$field]; ++$fieldsFilled; }
                }
                $expected[$id] = $want;
            }
            $commitAttempted = true;
            if (!$this->pdo->commit()) throw new RuntimeException('ANYTOUR_PROFILE_OFFICIAL_COMMIT');
        } catch (Throwable $error) {
            if (!$commitAttempted) {
                if ($this->pdo->inTransaction()) $this->pdo->rollBack();
                throw $error;
            }
            // A lost COMMIT acknowledgement is never permission to replay. Try actual readback.
            $commitError = $error;
            try { if ($this->pdo->inTransaction()) $this->pdo->rollBack(); } catch (Throwable) {}
        }
        try { $readback = $this->officialReadback($snapshot, $expected); }
        catch (Throwable $error) {
            throw new RuntimeException($commitError === null ? 'ANYTOUR_PROFILE_OFFICIAL_POSTCOMMIT_READBACK' : 'ANYTOUR_PROFILE_OFFICIAL_COMMIT_UNKNOWN', 0, $error);
        }
        return [
            'status'=>'committed_verified','operation'=>$operation,'planSha256'=>$expectedPlanSha,
            'manifestSha256'=>$approval['manifestSha256'],'actionsSha256'=>$approval['actionsSha256'],
            'originalPackageSha256'=>$approval['originalPackageSha256'],'profilesSelected'=>count($approval['targets']),
            'profilesUpdated'=>$profilesUpdated,'fieldsFilled'=>$fieldsFilled,'fieldCounts'=>$fieldCounts,
            'profileWrites'=>$profilesUpdated,'provenanceWrites'=>$profilesUpdated,'legacyWrites'=>0,'mappingWrites'=>0,'supplierCalls'=>0,
        ] + $readback;
    }

    public function apply(string $operation, mixed $requestedLimit, mixed $demandThrough, string $expectedPlanSha256, ?array $contentScope = null, bool $syncImported = false): array
    {
        $operation = self::operation($operation);
        $limit = self::limit($requestedLimit);
        $scope = self::contentScope($contentScope, $limit, $syncImported);
        $through = self::utc($demandThrough);
        if (!preg_match('/\A[a-f0-9]{64}\z/D', $expectedPlanSha256)) {
            throw new InvalidArgumentException('ANYTOUR_PROFILE_ENRICH_PLAN_SHA');
        }
        $this->assertSchema();
        if ($this->pdo->inTransaction()) throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_CALLER_TRANSACTION');
        $this->pdo->exec('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
        $this->pdo->exec('SET TRANSACTION READ WRITE');
        $this->pdo->beginTransaction();
        $expected = [];
        $provenanceNamespace = $syncImported ? self::SYNC_NAMESPACE : self::PROVENANCE_NAMESPACE;
        $provenanceVia = $syncImported ? self::SYNC_ACQUIRED_VIA : self::PROVENANCE_ACQUIRED_VIA;
        try {
            $snapshot = $syncImported ? $this->syncSnapshot($limit, $through, $scope) : $this->snapshot($limit, $through, $scope);
            if (!hash_equals($expectedPlanSha256, $snapshot['planSha256'])) {
                throw new DomainException('ANYTOUR_PROFILE_ENRICH_PLAN_DRIFT');
            }
            if ($snapshot['selected'] === []) {
                $this->pdo->commit();
                return [
                    'status'=>'committed_verified_noop','operation'=>$operation,'planSha256'=>$expectedPlanSha256,
                    'profilesUpdated'=>0,'fieldsFilled'=>0,'fieldCounts'=>[],
                    'profileWrites'=>0,'provenanceWrites'=>0,'legacyWrites'=>0,'mappingWrites'=>0,'supplierCalls'=>0,
                ];
            }

            $lock = $this->pdo->prepare('SELECT profile_json,profile_sha256,revision,is_active FROM anytour_hotels WHERE id=? FOR UPDATE');
            $update = $this->pdo->prepare('UPDATE anytour_hotels SET profile_json=?,profile_sha256=?,revision=?,updated_at=UTC_TIMESTAMP()
                WHERE id=? AND profile_sha256=? AND revision=? AND is_active=1');
            $insertProvenance = $this->pdo->prepare("INSERT INTO anytour_hotel_sources
                (namespace,external_key,anytour_hotel_id,acquired_via,source_json,source_sha256,first_seen_at,last_seen_at)
                VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())");

            $profilesUpdated = 0; $fieldsFilled = 0; $fieldCounts = [];
            foreach ($snapshot['selected'] as $item) {
                $ownId = self::positiveInt($item['anytourHotelId']);
                $localId = self::positiveInt($item['localHotelId']);
                $lock->execute([$ownId]);
                $row = $lock->fetch(PDO::FETCH_ASSOC);
                if (!is_array($row) || (int)$row['is_active'] !== 1
                    || !hash_equals((string)$item['expectedProfileSha256'], (string)$row['profile_sha256'])
                    || (int)$item['expectedRevision'] !== (int)$row['revision']) {
                    throw new DomainException('ANYTOUR_PROFILE_ENRICH_PROFILE_DRIFT');
                }
                $profile = self::decodeProfile($row);
                if ($item['coverReview']['replaceRegional'] ?? false) {
                    $profile = self::withoutImportedRegion($profile, $item['coverReview']['regionId']);
                }
                $nextProfile = self::applyPatch($profile, $item['patch'], $syncImported);
                $nextJson = self::json($nextProfile);
                $nextSha = hash('sha256', $nextJson);
                $nextRevision = (int)$row['revision'] + 1;
                $update->execute([$nextJson,$nextSha,$nextRevision,$ownId,$row['profile_sha256'],$row['revision']]);
                if ($update->rowCount() !== 1) throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_UPDATE');

                $fields = array_keys($item['patch']);
                sort($fields, SORT_STRING);
                foreach ($fields as $field) {
                    $fieldCounts[$field] = ($fieldCounts[$field] ?? 0) + 1;
                    ++$fieldsFilled;
                }
                $provenance = [
                    'schema_version'=>1,
                    'operation'=>$operation,
                    'canonical_hotel_id'=>$ownId,
                    'accepted_local_hotel_id'=>$localId,
                    'previous_profile_sha256'=>$row['profile_sha256'],
                    'result_profile_sha256'=>$nextSha,
                    'result_revision'=>$nextRevision,
                    'source_kind'=>'saved_local_hotel_presentation',
                    'source_fingerprint'=>$item['sourceFingerprint'],
                    'details_fetched_at'=>$item['detailsFetchedAt'],
                    'fields_filled'=>$fields,
                    'preserved_conflicts'=>$item['preservedConflicts'],
                    'room_meal_fields_excluded'=>true,
                    'traits_excluded'=>true,
                ];
                if (isset($item['coverReview'])) {
                    $provenance['cover_review'] = $item['coverReview'];
                    if (isset($item['coverReview']['nativeGallery'])) {
                        $provenance['source_kind'] = self::NATIVE_GALLERY_KIND;
                        $provenance['source_raw_sha256'] = $item['coverReview']['nativeGallery']['rawSha256'];
                    }
                    if ($item['coverReview']['replaceRegional']) {
                        $provenance['fields_updated'] = $fields;
                        unset($provenance['fields_filled']);
                    }
                }
                if ($syncImported) {
                    $provenance['content_policy'] = 'sync_imported_retained_tv_v1';
                    $provenance['source_kind'] = 'retained_full_tourvisor_card';
                    $provenance['source_raw_sha256'] = $item['sourceRawSha256'];
                    $provenance['import_proof'] = $item['importProof'];
                    $provenance['fields_updated'] = $fields;
                    unset($provenance['fields_filled']);
                    $provenance['room_meal_fields_excluded'] = false;
                    $provenance['offer_dictionaries_unchanged'] = true;
                }
                $provenanceJson = self::json($provenance);
                $externalKey = $ownId . ':' . $nextRevision;
                $insertProvenance->execute([
                    $provenanceNamespace,$externalKey,$ownId,$provenanceVia,
                    $provenanceJson,hash('sha256',$provenanceJson),
                ]);
                if ($insertProvenance->rowCount() !== 1) throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_PROVENANCE');
                $expected[$ownId] = [
                    'profileSha256'=>$nextSha,'revision'=>$nextRevision,'externalKey'=>$externalKey,
                    'provenanceSha256'=>hash('sha256',$provenanceJson),
                ];
                ++$profilesUpdated;
            }
            ksort($fieldCounts, SORT_STRING);
            $this->pdo->commit();
        } catch (Throwable $error) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            throw $error;
        }

        $hotelRead = $this->pdo->prepare('SELECT profile_json,profile_sha256,revision,is_active FROM anytour_hotels WHERE id=?');
        $sourceRead = $this->pdo->prepare('SELECT anytour_hotel_id,acquired_via,source_json,source_sha256 FROM anytour_hotel_sources
            WHERE namespace=? AND external_key=?');
        foreach ($expected as $ownId=>$want) {
            $hotelRead->execute([$ownId]); $hotel = $hotelRead->fetch(PDO::FETCH_ASSOC);
            if (!is_array($hotel) || (int)$hotel['is_active'] !== 1 || (int)$hotel['revision'] !== $want['revision']
                || !hash_equals($want['profileSha256'], (string)$hotel['profile_sha256'])
                || !hash_equals((string)$hotel['profile_sha256'], hash('sha256', (string)$hotel['profile_json']))) {
                throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_POSTCOMMIT_PROFILE');
            }
            $sourceRead->execute([$provenanceNamespace,$want['externalKey']]);
            $source = $sourceRead->fetch(PDO::FETCH_ASSOC);
            if (!is_array($source) || (int)$source['anytour_hotel_id'] !== $ownId
                || ($source['acquired_via'] ?? null) !== $provenanceVia
                || !hash_equals($want['provenanceSha256'], (string)$source['source_sha256'])
                || !hash_equals((string)$source['source_sha256'], hash('sha256', (string)$source['source_json']))) {
                throw new RuntimeException('ANYTOUR_PROFILE_ENRICH_POSTCOMMIT_PROVENANCE');
            }
        }
        return [
            'status'=>'committed_verified','operation'=>$operation,'planSha256'=>$expectedPlanSha256,
            'demandThrough'=>$through,'profilesUpdated'=>$profilesUpdated,'fieldsFilled'=>$fieldsFilled,'fieldCounts'=>$fieldCounts,
            'profileWrites'=>$profilesUpdated,'provenanceWrites'=>$profilesUpdated,
            'legacyWrites'=>0,'mappingWrites'=>0,'supplierCalls'=>0,
        ];
    }
}
