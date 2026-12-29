<?php
/** Best-effort persistence of trusted Tourvisor search-result rows. */
declare(strict_types=1);

require_once __DIR__ . '/db-v1.php';
require_once __DIR__ . '/local-tv-catalog-v1.php';

function v2_price_observer_date($value): ?DateTimeImmutable
{
    $raw = trim((string)$value);
    if ($raw === '') return null;
    foreach (['!Y-m-d', '!d.m.Y'] as $format) {
        $date = DateTimeImmutable::createFromFormat($format, $raw);
        $errors = DateTimeImmutable::getLastErrors();
        if ($date && ($errors === false || (($errors['warning_count'] ?? 0) === 0 && ($errors['error_count'] ?? 0) === 0))) return $date;
    }
    return null;
}

function v2_price_observer_id($value): ?int
{
    if (is_array($value)) $value = $value['id'] ?? null;
    $id = filter_var($value, FILTER_VALIDATE_INT);
    return $id !== false && (int)$id > 0 ? (int)$id : null;
}

function v2_price_observer_text($value, int $max = 255): string
{
    if (is_array($value)) $value = $value['name'] ?? $value['russianName'] ?? '';
    return mb_substr(trim((string)$value), 0, $max, 'UTF-8');
}

/** A search thumbnail may fill a blank cover only when it explicitly identifies this TV hotel. */
function v2_price_observer_image_url(array $hotel, int $hotelId, int $countryId): ?string
{
    $expected = "https://static.tourvisor.ru/hotel_pics/main400/$hotelId.jpg";
    $url = $hotel['picturelink'] ?? null;
    if ($url !== $expected) $url = $hotel['picture'] ?? null;
    if ($url !== $expected) return null;
    if (!in_array($hotel['id'], [$hotelId, (string)$hotelId], true)
        || (isset($hotel['name']) && !is_string($hotel['name']))
        || v2_hotel_detail_is_generic_product_name($hotel['name'] ?? null)) return null;
    foreach (['country','countryId'] as $key) {
        if (!array_key_exists($key, $hotel)) continue;
        $id = $hotel[$key];
        if ($key === 'country' && is_array($id)) $id = $id['id'] ?? null;
        if (!in_array($id, [$countryId, (string)$countryId], true)) return null;
    }
    if (isset($hotel['region']['countryId'])
        && !in_array($hotel['region']['countryId'], [$countryId, (string)$countryId], true)) return null;
    return $url; // Never derive a URL for a row that did not supply it.
}

function v2_price_observer_child_signature(array $ages): string
{
    $clean = [];
    foreach (array_slice($ages, 0, 3) as $age) {
        $n = filter_var($age, FILTER_VALIDATE_INT);
        if ($n !== false && (int)$n >= 0 && (int)$n <= 17) $clean[] = (int)$n;
    }
    return implode(',', $clean);
}

function v2_price_observer_source($value): string
{
    $source = trim((string)$value);
    return in_array($source, ['user_search', 'scheduled_monitor', 'hot_tours'], true) ? $source : 'user_search';
}

function v2_price_observer_limit($value, int $default, int $max): int
{
    $n = filter_var($value, FILTER_VALIDATE_INT);
    if ($n === false) return $default;
    return max(1, min($max, (int)$n));
}

function v2_price_observer_db_now(PDO $pdo): string
{
    $value = $pdo->query('SELECT NOW()')->fetchColumn();
    if (!is_string($value) || !preg_match('/^\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}$/D', $value)) {
        throw new RuntimeException('Invalid database observation clock');
    }
    return $value;
}

function v2_data_observe_search_results(array $hotels, array $context): array
{
    $searchId = v2_price_observer_id($context['searchId'] ?? null);
    $departureId = v2_price_observer_id($context['departureId'] ?? null);
    $contextCountryId = v2_price_observer_id($context['countryId'] ?? null);
    $adults = (int)($context['adults'] ?? 2);
    if ($searchId === null || $departureId === null || $contextCountryId === null || $adults < 1 || $adults > 6) {
        return ['written' => 0, 'ignored' => 0, 'reason' => 'missing_context'];
    }

    $childs = is_array($context['childs'] ?? null) ? $context['childs'] : [];
    $childSignature = v2_price_observer_child_signature($childs);
    $childrenCount = $childSignature === '' ? 0 : count(explode(',', $childSignature));
    $currencyDefault = strtoupper(v2_price_observer_text($context['currency'] ?? 'RUB', 8)) ?: 'RUB';
    $source = v2_price_observer_source($context['source'] ?? 'user_search');
    $maxHotels = v2_price_observer_limit($context['maxHotels'] ?? 100, 100, 5000);
    $maxTours = v2_price_observer_limit($context['maxTours'] ?? 400, 400, 50000);
    $pdo = v2_data_db();
    // Registration is independent of tour-price validity, observation caps and
    // temporary history retention. Rollout stays opt-in until schema/readback.
    $realObservation = in_array($context['source'] ?? 'user_search',['user_search','scheduled_monitor','hot_tours'],true)
        && empty($context['ci_test']) && empty($context['demo'])
        && empty($_GET['ci_test']) && empty($_SERVER['HTTP_X_ANYTOUR_CI']);
    if (LocalTvCatalogV1::enabled() && $realObservation) {
        try {
            (new LocalTvCatalogV1($pdo))->discover($hotels,$source,gmdate('Y-m-d H:i:s'));
        } catch (Throwable $e) {
            // Content storage cannot change search or price-observer semantics.
            error_log('LOCAL TV discovery failed: '.$e->getMessage());
        }
    }
    // Use the same database clock as hotel-monitor-prices-v1.php freshness checks.
    // PHP's default timezone may differ from the database session timezone.
    $observedAt = v2_price_observer_db_now($pdo);
    $stmt = $pdo->prepare("INSERT IGNORE INTO tour_price_observations (
        fingerprint,observed_at,source,search_id,departure_id,country_id,region_id,subregion_id,hotel_id,tour_id,
        departure_date,departure_year,departure_month,nights,adults,children_count,child_ages_signature,
        meal_id,room_id,room_type,operator_id,price,fuel_charge,currency
    ) VALUES (
        :fingerprint,:observed_at,:source,:search_id,:departure_id,:country_id,:region_id,:subregion_id,:hotel_id,:tour_id,
        :departure_date,:departure_year,:departure_month,:nights,:adults,:children_count,:child_ages_signature,
        :meal_id,:room_id,:room_type,:operator_id,:price,:fuel_charge,:currency
    )");

    // Media persistence is deliberately fail-open so a not-yet-migrated production
    // database can still accept price observations during a rolling deploy.
    $photoStmt = null;
    if ($realObservation && in_array($context['countryId'], [$contextCountryId, (string)$contextCountryId], true)) {
        try {
            $photoStmt = $pdo->prepare("UPDATE catalog_hotels
                SET primary_image_url=:url,image_updated_at=:seen
                WHERE id=:id AND country_id=:country AND is_active=1
                  AND LOWER(name) NOT REGEXP '^[^[:alnum:]]*(fortuna|roulette|фортуна|рулетка)([^[:alnum:]]|$)'
                  AND image_updated_at IS NULL
                  AND (primary_image_url IS NULL OR CHAR_LENGTH(TRIM(primary_image_url))=0)");
        } catch (Throwable $e) {
            $photoStmt = null;
        }
    }

    $written = 0;
    $ignored = 0;
    $seenTours = 0;
    $imagesCaptured = 0;
    foreach (array_slice($hotels, 0, $maxHotels) as $hotel) {
        if (!is_array($hotel)) continue;
        $hotelId = v2_price_observer_id($hotel['id'] ?? null);
        if ($hotelId === null) continue;
        $countryId = v2_price_observer_id($hotel['country'] ?? null) ?? $contextCountryId;
        $regionId = v2_price_observer_id($hotel['region'] ?? null);
        $subregionId = v2_price_observer_id($hotel['subRegion'] ?? $hotel['subregion'] ?? null);
        $tours = is_array($hotel['tours'] ?? null) ? $hotel['tours'] : [];

        if ($photoStmt instanceof PDOStatement) {
            try {
                $imageUrl = v2_price_observer_image_url($hotel, $hotelId, $contextCountryId);
                if ($imageUrl !== null) {
                    $photoStmt->execute(['url'=>$imageUrl,'seen'=>$observedAt,'id'=>$hotelId,'country'=>$contextCountryId]);
                    if ($photoStmt->rowCount() > 0) $imagesCaptured++;
                }
            } catch (Throwable $e) {
                // Image persistence must never block price collection.
            }
        }

        foreach ($tours as $tour) {
            if (!is_array($tour) || ++$seenTours > $maxTours) break 2;
            $date = v2_price_observer_date($tour['date'] ?? null);
            $nights = (int)($tour['nights'] ?? 0);
            $price = (float)($tour['price'] ?? 0);
            if (!$date || $nights < 1 || $nights > 28 || $price <= 0) { $ignored++; continue; }

            $tourId = v2_price_observer_text($tour['id'] ?? $tour['tourId'] ?? '', 220);
            $mealId = v2_price_observer_id($tour['meal'] ?? null);
            $roomId = v2_price_observer_id($tour['room'] ?? $tour['roomId'] ?? null);
            $roomType = v2_price_observer_text($tour['roomType'] ?? '', 255);
            $operatorId = v2_price_observer_id($tour['operator'] ?? null);
            $fuel = isset($tour['fuelCharge']) && is_numeric($tour['fuelCharge']) ? (float)$tour['fuelCharge'] : null;
            $currency = strtoupper(v2_price_observer_text($tour['currency'] ?? $currencyDefault, 8)) ?: $currencyDefault;
            $dateIso = $date->format('Y-m-d');
            $fingerprint = hash('sha256', implode('|', [
                $source,$searchId,$departureId,$countryId,$hotelId,$tourId,$dateIso,$nights,$adults,$childSignature,
                $mealId ?? '',$roomId ?? '',$roomType,$operatorId ?? '',number_format($price,2,'.',''),$currency,
            ]));

            $stmt->execute([
                'fingerprint' => $fingerprint,
                'observed_at' => $observedAt,
                'source' => $source,
                'search_id' => $searchId,
                'departure_id' => $departureId,
                'country_id' => $countryId,
                'region_id' => $regionId,
                'subregion_id' => $subregionId,
                'hotel_id' => $hotelId,
                'tour_id' => $tourId !== '' ? $tourId : null,
                'departure_date' => $dateIso,
                'departure_year' => (int)$date->format('Y'),
                'departure_month' => (int)$date->format('n'),
                'nights' => $nights,
                'adults' => $adults,
                'children_count' => $childrenCount,
                'child_ages_signature' => $childSignature,
                'meal_id' => $mealId,
                'room_id' => $roomId,
                'room_type' => $roomType !== '' ? $roomType : null,
                'operator_id' => $operatorId,
                'price' => $price,
                'fuel_charge' => $fuel,
                'currency' => $currency,
            ]);
            $written += $stmt->rowCount() > 0 ? 1 : 0;
        }
    }

    return ['written' => $written, 'ignored' => $ignored, 'seen' => $seenTours, 'source' => $source, 'maxHotels'=>$maxHotels, 'maxTours'=>$maxTours, 'imagesCaptured'=>$imagesCaptured];
}
