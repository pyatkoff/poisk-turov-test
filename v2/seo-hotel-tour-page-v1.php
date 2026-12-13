<?php
require_once __DIR__ . '/site-page-shell-v1.php';
require_once __DIR__ . '/seo-page-contract-v1.php';
require_once __DIR__ . '/seo-offer-snapshot-v1.php';

/** Reject cards that cannot be reproduced by the public package search. */
function v2_seo_hotel_review_offers(array $offers, int $hotelId, string $today): array
{
    return array_values(array_filter($offers, static function ($offer) use ($hotelId, $today): bool {
        if (!is_array($offer) || (int)($offer['hotelId'] ?? 0) !== $hotelId) return false;
        $date = (string)($offer['departureDate'] ?? '');
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/D', $date) || $date < $today) return false;
        $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $date);
        $nights = (int)($offer['nights'] ?? 0);
        return $parsed && $parsed->format('Y-m-d') === $date
            && $nights >= 1 && $nights <= 28 && (int)($offer['departureId'] ?? 0) > 0
            && (float)($offer['price'] ?? 0) > 0 && ($offer['currency'] ?? 'RUB') === 'RUB';
    }));
}

/**
 * Render a review-only "Туры в отель" SEO page.
 *
 * This runtime intentionally does not participate in publication manifests,
 * sitemap emission or global indexation. Hotel identity must be verified before
 * it reaches this renderer; live offer data is read only from fresh snapshots.
 */
function v2_seo_render_hotel_tour_review(array $record): void
{
    if (($record['type'] ?? '') !== 'hotel_tours' || ($record['status'] ?? '') !== 'review') {
        throw new InvalidArgumentException('SEO hotel tours runtime accepts review hotel_tours records only');
    }

    $path = v2_seo_stable_internal_href($record['path'] ?? '');
    if ($path === null || !str_ends_with($path, '/')) {
        throw new InvalidArgumentException('SEO hotel tours runtime requires a clean trailing-slash path');
    }

    $rawPage = is_array($record['data'] ?? null) ? $record['data'] : [];
    $hotelName = trim((string)($rawPage['name'] ?? ''));
    $countryId = (int)($rawPage['search_state']['country'] ?? 0);
    $hotelId = (int)($rawPage['search_state']['hotel'] ?? 0);
    if ($hotelName === '' || $countryId <= 0 || $hotelId <= 0) {
        throw new InvalidArgumentException('SEO hotel tours runtime requires verified hotel name, country and hotel IDs');
    }

    $page = v2_seo_page_contract($rawPage);
    $context = sp_context($path, $page['title'], $page['description']);
    $context['robots'] = v2_seo_robots_content(false);

    sp_head($context);
    sp_header($context);
    sp_breadcrumbs($page['breadcrumbs']);
    sp_hero(
        $page['eyebrow'] ?: 'AnyTour · туры в отель',
        $page['h1'],
        $page['intro'],
        v2_seo_search_handoff_url('/poisk-turov/', $page['search_state']),
        'Найти туры в этот отель',
        'hotel-tour'
    );

    echo '<main class="sp-main sp-seo-editorial-page sp-hotel-tour-page">';
    echo '<div class="sp-editorial-grid">';
    foreach ($page['sections'] as $section) {
        $id = preg_replace('/[^a-zA-Z0-9_-]+/', '-', (string)($section['id'] ?? ''));
        echo '<section class="sp-card sp-editorial-section"'.($id !== '' ? ' id="'.sp_e($id).'"' : '').'><h2>'.sp_e($section['title']).'</h2>';
        foreach ($section['paragraphs'] as $paragraph) echo '<p>'.sp_e($paragraph).'</p>';
        echo '</section>';
    }
    echo '</div>';

    $offers = v2_seo_hotel_review_offers(
        v2_seo_hotel_snapshot_offers($countryId, $hotelId, 12), $hotelId, date('Y-m-d')
    );
    $offers = v2_seo_enrich_offer_prices(array_slice($offers, 0, 6), 30);
    if ($offers) {
        echo '<section class="sp-card sp-offer-snapshot"><h2>Актуальные туры в '.sp_e($hotelName).'</h2>';
        echo '<p>Стоимость указана за двоих взрослых. Стоимость и доступность перепроверяются в поиске перед заявкой.</p>';
        echo '<div class="sp-offer-list">';
        foreach ($offers as $offer) {
            $departure = trim((string)($offer['departureName'] ?? ''));
            $date = v2_seo_offer_date_label((string)($offer['departureDate'] ?? ''));
            $nights = (int)($offer['nights'] ?? 0);
            $priceMarkup = v2_seo_offer_price_markup($offer);
            $searchState = v2_seo_offer_search_state($page['search_state'], $offer);
            $href = v2_seo_search_handoff_url('/poisk-turov/', $searchState);

            echo '<article class="sp-offer-item sp-offer-item--hotel">';
            echo '<div class="sp-offer-meta">';
            if ($departure !== '') echo '<span class="sp-offer-fact">Город вылета — '.sp_e($departure).'</span>';
            echo '<span class="sp-offer-fact">'.sp_e($date).'</span>';
            echo '<span class="sp-offer-fact">'.sp_e((string)$nights).' ночей</span>';
            echo '</div>';
            echo '<div class="sp-offer-bottom">'.$priceMarkup;
            echo '<a class="sp-secondary sp-offer-action" href="'.sp_e($href).'">Посмотреть тур</a></div>';
            echo '</article>';
        }
        echo '</div></section>';
    }

    $links = [];
    foreach ($page['related'] as $link) {
        if (!is_array($link)) continue;
        $href = v2_seo_stable_internal_href($link['href'] ?? '');
        $label = trim((string)($link['label'] ?? ''));
        if ($href !== null && $label !== '') $links[$href] = $label;
    }
    if ($links) {
        echo '<section class="sp-card sp-related-card"><h2>'.sp_e($page['related_title'] ?: 'Связанные страницы').'</h2><div class="sp-actions">';
        foreach ($links as $href => $label) echo '<a class="sp-secondary" href="'.sp_e($href).'">'.sp_e($label).'</a>';
        echo '</div></section>';
    }

    echo '<section class="sp-card sp-search-callout"><h2>Подобрать тур в '.sp_e($hotelName).'</h2>';
    echo '<p>Проверьте актуальные даты, продолжительность, состав пакета, стоимость и доступность перед заявкой.</p>';
    echo '<div class="sp-actions"><a class="sp-primary" href="'.sp_e(v2_seo_search_handoff_url('/poisk-turov/', $page['search_state'])).'">Найти туры в этот отель</a></div></section>';
    echo '</main>';
    sp_end($context);
}
