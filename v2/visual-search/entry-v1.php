<?php
/** Internal renderer. Only the guarded preview/public wrappers may invoke it. */
if (!defined('V2_VISUAL_ENTRY_ALLOWED') || V2_VISUAL_ENTRY_ALLOWED !== true) {
    http_response_code(403);
    exit('Search3 renderer requires its guarded entry.');
}

function v2_visual_search_live_scripts(): array
{
    // The only authored LIVE list; compiler/inventory read this exact declaration.
    $scripts = [
        '../prototype-search/config.js', '../runtime-v3.js', '../lead-search-context.js',
        './lead-runtime-v1.js', '../search3-canonical-profiles-v1.js',
        '../search3-local-db-provider-v1.js', '../prototype-search/data.js',
        '../prototype-search/calendar-exact-hotel-v1.js',
        '../prototype-search/source-receipt-v1.js', '../prototype-search/search-lifecycle-v1.js',
        '../prototype-search/lead.js', '../prototype-search/hotel-popularity-v1.js',
        './live-bridge.js', './flight-picker-v18.js', '../prototype-search/messenger-context-v1.js',
        '../prototype-search/messenger-flow-v1.js', './filter-panel-v1.js', './app.js'
    ];
    return $scripts;
}

function v2_visual_search_graph(string $mode, string $html): array
{
    if (!in_array($mode, ['preview-live', 'preview-offline', 'public-live', 'public-review'], true)) {
        throw new InvalidArgumentException('Unknown Search3 entry profile.');
    }
    preg_match_all('/<script src="([^"?]+\.js)" defer><\/script>/', $html, $matches);
    $offline = $matches[1];
    if (!$offline || $offline[0] !== './fixture-data.js' || end($offline) !== './app.js') {
        throw new RuntimeException('Search3 offline graph source drift.');
    }
    $publicConfigScript = './public-config-v1.js';
    $publicAnalyticsScript = '../analytics-v4.js';
    $publicBeforeApp = ['./public-url-v1.js', './public-bootstrap-v1.js', './public-analytics-v1.js'];
    $graph = str_ends_with($mode, '-live') ? v2_visual_search_live_scripts() : $offline;
    if ($mode === 'public-live') {
        if ($graph[0] !== '../prototype-search/config.js' || $graph[1] !== '../runtime-v3.js' || end($graph) !== './app.js') {
            throw new RuntimeException('Search3 public graph source drift.');
        }
        $graph[0] = $publicConfigScript;
        array_splice($graph, 2, 0, [$publicAnalyticsScript]);
        array_splice($graph, count($graph) - 1, 0, $publicBeforeApp);
    } elseif ($mode === 'public-review') {
        array_unshift($graph, $publicConfigScript);
        array_splice($graph, count($graph) - 1, 0, array_slice($publicBeforeApp, 0, 2));
    }
    if (count($graph) !== count(array_unique($graph))) throw new RuntimeException('Duplicate Search3 script owner.');
    foreach ($graph as $src) {
        if (!preg_match('/^\.\.?\/[\w.\/-]+\.js$/D', $src) || str_contains($src, '/../')) {
            throw new RuntimeException('Unbounded Search3 script owner.');
        }
    }
    return $graph;
}

function v2_visual_search_public_build(string $path): array
{
    if (!is_file($path) || is_link($path) || filesize($path) > 2048) {
        throw new RuntimeException('Public Search3 build profile is unavailable.');
    }
    $build = json_decode((string)file_get_contents($path), true, 8, JSON_THROW_ON_ERROR);
    if (!is_array($build)) throw new RuntimeException('Invalid public Search3 build profile.');
    $keys = array_keys($build); sort($keys);
    if ($keys !== ['profile', 'scenario', 'schemaVersion'] || $build['schemaVersion'] !== 1
        || !in_array($build['profile'], ['review', 'live'], true)
        || !in_array($build['scenario'], ['family', 'snapshot'], true)) {
        throw new RuntimeException('Invalid public Search3 build profile.');
    }
    return $build;
}

function v2_visual_search_public_config(array $build, string $prefix, string $entry = 'search'): array
{
    if (!in_array($prefix, ['', '/_preview/search3-site-candidate'], true)
        || ($prefix !== '' && $build['profile'] !== 'review')
        || !in_array($entry, ['search', 'home'], true)) {
        throw new RuntimeException('Public Search3 route/profile mismatch.');
    }
    $live = $build['profile'] === 'live';
    $counter = 0;
    if ($live) {
        $analytics = dirname(__DIR__) . '/analytics-config.php';
        if (!is_file($analytics)) throw new RuntimeException('Existing analytics configuration is unavailable.');
        require_once $analytics;
        $counter = v2_metrika_counter_id();
    }
    $config = [
        'schemaVersion' => 1, 'profile' => $build['profile'], 'scenario' => $build['scenario'],
        'publicBase' => $prefix . '/poisk-turov/', 'resourceBase' => $prefix . '/visual-search/',
        'api' => '/api-v2.php',
        'leadApi' => '/_preview/search3-next-candidate/preview-lead-disabled.php',
        'anexApi' => $live ? '/_preview/search3-anex-candidate/api-anex-search3-preview.php' : null,
        'metrikaCounter' => $counter,
    ];
    if ($entry === 'home') $config['entry'] = 'home';
    return $config;
}

// Shared by the landing form and its results so navigation reuses the same
// cached fonts. The UI uses 400–900. Other ranges retain the original
// Inter faces. No preload here: styles and form data should keep priority.
function v2_visual_search_ui_font(bool $home, bool $reuseForm = false): string
{
    $file = __DIR__ . '/assets/inter-home-v1.woff2';
    if (!is_file($file) || is_link($file) || !is_readable($file)
        || hash_file('sha256', $file) !== '39cffe548e832aca05351689c60d7fbd881995736379e591247e30bfd7e98bac') {
        return $home ? 'body.at-home-page{--at-font:Inter,sans-serif}' : '';
    }
    $target = $home ? 'body.at-home-page' : 'html body,body.form-visible.results-pristine-active';
    $face = '@font-face{font-family:InterHome;font-style:normal;font-weight:400 900;font-display:swap;';
    $cyrillic = __DIR__ . '/assets/inter-home-ru-v1.woff2';
    $ru = '';
    if (is_file($cyrillic) && !is_link($cyrillic) && is_readable($cyrillic)
        && hash_file('sha256', $cyrillic) === '4712501d9db7d54d6f12d77da68fec4dfa4ea3590a24f9165387bbcc57d4cde0') {
        $ru = $face . 'src:url(/visual-search/assets/inter-home-ru-v1.woff2) format("woff2");'
            . 'unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116}';
        // The last matching face wins. Keep the full set for other Cyrillic text.
        $first = __DIR__ . '/assets/inter-first-ru-v1.woff2';
        if ($reuseForm && is_file($first) && !is_link($first) && is_readable($first)
            && hash_file('sha256', $first) === 'b745f7abe7a09c067b8592d5f2d8b6cd560be60de6b74cdfb9a6da52f645445e') {
            $ru .= $face . 'src:url(/visual-search/assets/inter-first-ru-v1.woff2) format("woff2");'
                . 'unicode-range:U+0301,U+0401,U+0410-044F,U+0451,U+2116}';
        }
    }
    // The form, Latin hotel names and the help text can share this face.
    // Keep the original range as fallback for rare symbols or a partial rollout.
    $form = '';
    $subset = __DIR__ . '/assets/inter-form-v1.woff2';
    if ($reuseForm && is_file($subset) && !is_link($subset) && is_readable($subset)
        && hash_file('sha256', $subset) === '198315cff7e3b05a6e07d1e024509b1617a2e8284231876b891d49d626e6c4fd') {
        $form = $face . 'src:url(/visual-search/assets/inter-form-v1.woff2) format("woff2");'
            . 'unicode-range:U+0020-0021,U+0025-003A,U+003F,U+0041-005A,U+0061-007A,U+007C,'
            . 'U+00A0,U+00A9,U+00AB,U+00B0,U+00B7,U+00BB,U+2009,U+2013-2014,U+2026,U+203A,U+2212}';
    }
    return $ru . $face
        . 'src:url(/visual-search/assets/inter-home-v1.woff2) format("woff2");'
        . 'unicode-range:U+0020-007E,U+00A0,U+00A9,U+00AB,U+00B0,U+00B7,U+00BB,U+2000-206F,'
        . 'U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}'
        . $form . $target . '{--at-font:InterHome,Inter,sans-serif;font-family:var(--at-font)}';
}

// Reuse only the verified subsets referenced by the first visible form.
// Discover them before layout without warming additional fonts on desktop.
function v2_visual_search_mobile_fonts(string $font): array
{
    $fonts = [];
    $ru = str_contains($font, 'url(/visual-search/assets/inter-first-ru-v1.woff2)') ? 'inter-first-ru-v1' : 'inter-home-ru-v1';
    foreach ([$ru, 'inter-form-v1'] as $name) {
        $url = '/visual-search/assets/' . $name . '.woff2';
        if (str_contains($font, 'url(' . $url . ')')) {
            $fonts[] = '<link rel="preload" as="font" href="' . $url
                . '" crossorigin="anonymous" type="font/woff2" media="(max-width: 760px)">';
        }
    }
    return $fonts;
}

function v2_visual_search_default_countries_hint(): string
{
    return '<link rel="preload" as="fetch" href="/_preview/search3-local-candidate/data/'
        . 'search3-destination-read-v1.php?action=countries&amp;departureId=1" crossorigin="anonymous">';
}

// Only the clean LIVE homepage has this compiled set. Keep the existing
// stylesheet links on older packages, unknown CSS or a partial rollout.
// The homepage's own sheets follow the form overrides in the cascade.
function v2_visual_search_home_styles(array $tags, array $versions = []): ?array
{
    $files = ['visual-search/home-form-v1.css', 'visual-search/home-mobile-v1.css', 'site-header-v2.css',
        'design-system-v2.css', 'home-v1.css', 'site-footer-v1.css'];
    $shell = '';
    foreach ($files as $index => $file) {
        $path = dirname(__DIR__) . '/' . $file;
        if (!is_file($path) || is_link($path) || !is_readable($path) || filesize($path) > 90000) return null;
        [$css, $digest] = v2_visual_sheet($path, $versions, 90000);
        if (!$css || str_contains($css, '<') || stripos($css, '@import') !== false) return null;
        $version = substr($digest, 0, $index < 3 ? 12 : 16);
        $url = '/' . $file . '?v=' . $version;
        if ($index < 3 && ($tags[$index] ?? '') !== '<link rel="stylesheet" href="' . $url . '">') return null;
        // Only the form font URLs move to a different directory. Reject a
        // new relative reference until its resolution is checked explicitly.
        if (str_starts_with($file, 'visual-search/')) {
            $css = str_replace('url(./assets/', 'url(/visual-search/assets/', $css);
            if (preg_match('~url\((?!/visual-search/assets/|"data:image/svg\+xml,%3Csvg)~i', $css)) return null;
        }
        // A clean home embeds the DS2 shell. Keep every base rule
        // and responsive header override. The shared component classes belong
        // to other pages. Only trim the inspected template and sheet pairing.
        if ($file === 'design-system-v2.css'
            && $digest === '9d7cd0c1c330b7aa04bd87e5e0a9f0756c594f27803a67302330ab33a604aa70') {
            $templates = [
                'home-v1.php' => ['70f187bce3bf631cc80e199c804423543563d2df459c8a89c2c09c203d10c0e1'],
                'site-header-v2.php' => ['a31026a8fb723ac71df72e282dc8e7b716c488aeecb4b8d97fc430f9b117fcd3'],
                'visual-search/index.html' => ['96091fb0fed9e6c097fb4f91855e840249b91461e7a4eb791b7efed6111cc996'],
                'site-footer-v1.php' => ['bf21442d0012437ef35c6a014a232e0e262f958cc238960c3a16b473ff3ba71d',
                    '227af9691189f7b6de3211bdccc927e8ad01c96d7c6b1db5156ef823f4bd20e7'],
            ];
            $known = true;
            foreach ($templates as $name => $pins) {
                $template = dirname(__DIR__) . '/' . $name;
                if (!is_file($template) || is_link($template) || !is_readable($template)
                    || !in_array(hash_file('sha256', $template), $pins, true)) {
                    $known = false;
                    break;
                }
            }
            if ($known) {
                $css = preg_replace([
                    '~\.at-container\{.*?(?=@media\(max-width:1024px\))~',
                    '~\.(?:at-container|at-title-xl|at-copy|at-home-|mobile-search-sticky)[^{}]*\{[^{}]*\}~',
                    '~/\* Mobile iOS [^*]+\*/|@media\(max-width:430px\)\{\}~',
                ], '', $css) ?? $css;
                $theme = $css;
            }
        }
        // The derivative signatures have already been checked on disk. No
        // script expands the landing sheets, unlike the direct result entry.
        if ($index < 2) {
            $css = preg_replace('~\A/\* Search3 home [a-f0-9]{64} \*/\n~', '', $css) ?? $css;
        }
        // The home shell repeats the three Inter faces already present in
        // the embedded form. Only skip an exact match after URL rebasing
        // and normalization of the shell printer's whitespace.
        if ($file === 'home-v1.css' && preg_match('~\A(?:@font-face \{[^{}]+\}\n){3}~', $css, $faces)) {
            $compact = str_replace(["\n  ", "\n", 'face {', ';}', ': ', 'url(./visual-search/'],
                ['', '', 'face{', '}', ':', 'url(/visual-search/'], $faces[0]);
            if (str_contains($tags[0], $compact)) $css = substr($css, strlen($faces[0]));
        }
        if (isset($theme) && $file === 'home-v1.css'
            && $digest === '76ad044d1ec5aa0e3121314986bbab504c1de642220a77ec2b2f6484a3e8bbb5') {
            // In this sheet comments and line breaks only separate rules.
            $css = preg_replace('~/\*[^*]+\*/|\n *~', '', $css) ?? $css;
            $compactTheme = true;
        }
        // The deployed DS2 footer shares a sheet with two older footers.
        // Remove their blocks only for the inspected stylesheet/template
        // pair. Newer templates and the external CSS keep every rule.
        if ($file === 'site-footer-v1.css'
            && $digest === 'a93168eb578ff26105fd467c5261ccdfe9c12a40323707dbdd75310d3ca44bab') {
            $footer = dirname(__DIR__) . '/site-footer-v1.php';
            if (is_file($footer) && !is_link($footer) && is_readable($footer)
                && hash_file('sha256', $footer) === 'bf21442d0012437ef35c6a014a232e0e262f958cc238960c3a16b473ff3ba71d') {
                $lines = explode("\n", $css);
                $css = implode('', array_filter($lines, static fn($line) => str_contains($line, '.ds2-site-footer')));
            }
        }
        $style = '<style data-search3-sheet="' . $url . '">' . $css . '</style>';
        if ($index < 3) $tags[$index] = $style;
        else $shell .= $style;
    }
    // Only the pinned home templates and theme use these simple :root
    // declarations. Keep every name seen outside an exact declaration,
    // even inside comments or nested fallbacks. Bail on CSS escapes.
    if (isset($compactTheme)) {
        $styles = $tags[0] . $tags[1] . $tags[2] . $shell;
        if (!str_contains($styles, '\\')
            && preg_match_all('~--at-[\w-]++(?!:)~', $styles, $used)) {
            $keep = array_flip($used[0]);
            $compact = preg_replace_callback('~:root\{([^{}]+)\}~', static function ($match) use ($keep) {
                $values = array_filter(explode(';', $match[1]),
                    static fn($value) => isset($keep[explode(':', $value, 2)[0]]));
                return $values ? ':root{' . implode(';', $values) . '}' : '';
            }, $theme) ?? $theme;
            $compact = preg_replace('~@media\(max-width:\d+px\)\{\}~', '', $compact) ?? $compact;
            $shell = str_replace($theme, $compact, $shell);
        }
    }
    // Start the catalogue immediately. On phones the cover is hidden, so
    // let the form use that bandwidth. Desktop keeps its original discovery
    // order after the sheets. Only one media condition can match at a time.
    if (str_starts_with($tags[3] ?? '', '<link rel="preload" as="fetch"')) {
        $mealHint = str_starts_with($tags[4] ?? '', '<link rel="preload" as="fetch" href="/data/search3-meal-catalog-read-v1.php"');
        $hints = array_splice($tags, 3, $mealHint ? 2 : 1);
        // A hint for the default Moscow form only. The actual request still
        // selects the validated city ID from departures, so a changed ID can
        // only miss this hint. The combined endpoint already supplies countries.
        if (str_contains($hints[0], 'href="/data/departures-v1.php"')) {
            $hints[] = v2_visual_search_default_countries_hint();
        }
        foreach ($tags as $tag) {
            if (preg_match('~^<script src="(/visual-search/public-config-v1\.js\?v=[a-f0-9]{12})" ~', $tag, $config)) {
                $hints[] = '<link rel="preload" as="script" href="' . $config[1] . '" fetchpriority="high">';
                break;
            }
        }
        for ($i = 3; str_starts_with($tags[$i] ?? '', '<link rel="preload" as="script"'); $i++) {
            $hints[] = substr($tags[$i], 0, -1) . ' media="(max-width: 760px)">';
            $tags[$i] = substr($tags[$i], 0, -1) . ' media="(min-width: 761px)">';
        }
        array_unshift($tags, ...$hints);
    }
    return [$tags, $shell];
}

/** Reuse the exact Search3 form, dialogs and script graph inside the home shell. */
function v2_visual_search_home_parts(array $config, array $siteParams = [], bool $inlineStyles = false): array
{
    $prefix = substr((string)($config['publicBase'] ?? ''), 0, -strlen('/poisk-turov/'));
    $script = (string)($_SERVER['SCRIPT_NAME'] ?? '');
    if (($config['entry'] ?? null) !== 'home'
        || !in_array($prefix, ['', '/_preview/search3-site-candidate'], true)
        || !in_array($script, [$prefix . '/', $prefix . '/index.php'], true)) {
        throw new RuntimeException('Search3 home form requires its exact home route.');
    }
    $versions = [];
    $html = v2_visual_search_render('public-' . $config['profile'], $config, $siteParams, $versions);
    if (!preg_match('/<head\b[^>]*>(.*?)<\/head>/s', $html, $head)
        || !preg_match('/<body\b[^>]*>(.*?)<main>(.*?)<\/main>(.*?)<\/body>/s', $html, $body)) {
        throw new RuntimeException('Search3 home composition source drift.');
    }
    $boundary = strpos($body[2], '<section class="results-section');
    if ($boundary === false) throw new RuntimeException('Search3 results boundary is unavailable.');
    $form = substr($body[2], 0, $boundary);
    $form = v2_visual_search_replace($form, '<h1 id="page-title">Подберём ваш отдых</h1>',
        '<h2 id="page-title">Найти тур</h2>');
    $budgetMarkup = $prefix === '/_preview/search3-next-candidate'
        ? '$1'
        : '<details class="home-search-more"><summary>Дополнительные параметры</summary>$1</details>';
    $form = preg_replace('/(<button\b[^>]*\bid="quick-budget"[^>]*>.*?<\/button>)/s',
        $budgetMarkup, $form, 1, $count);
    if ($form === null || $count !== 1) throw new RuntimeException('Search3 budget control source drift.');
    // Price observations belong to the result page. Home supplies search conditions only.
    $form = preg_replace('/<details class="demo-note preview-disclosure">.*?<\/details>/s', '', $form);
    if ($form === null) throw new RuntimeException('Search3 home disclosure source drift.');
    preg_match_all('/<link\b[^>]*(?:rel="stylesheet"|rel="preload" as="(?:fetch|script)")[^>]*>|<script\b[^>]*src="[^"]+"[^>]*><\/script>/', $head[1], $assets);
    $before = preg_replace('/<a\b[^>]*class="skip"[^>]*>.*?<\/a>|<header\b.*?<\/header>/s', '', $body[1]);
    $after = preg_replace('/<footer\b.*?<\/footer>/s', '', $body[3]);
    if (!$assets[0] || $before === null || $after === null) throw new RuntimeException('Search3 home support source drift.');
    $shell = null;
    if ($inlineStyles && $prefix === '' && $config['profile'] === 'live' && str_contains($form, ' data-search3-empty')) {
        $styles = v2_visual_search_home_styles($assets[0], $versions);
        if ($styles !== null) [$assets[0], $shell] = $styles;
    }
    $font = str_contains($form, ' data-search3-empty') ? v2_visual_search_ui_font(true, true) : '';
    if ($shell !== null) {
        // Only hint the faces actually selected by this installation. Keep
        // the desktop cover and the existing script/catalogue hints first.
        $fonts = v2_visual_search_mobile_fonts($font);
        foreach ($assets[0] as $i => $tag) {
            if (str_starts_with($tag, '<style ')) {
                array_splice($assets[0], $i, 0, $fonts);
                break;
            }
        }
    }
    $support = $before . substr($body[2], $boundary);
    // The pinned home controller navigates to a new document for results.
    // Keep every result target, its ancestors, select values, focus hooks
    // and drawer selectors. Avoid rendering icons and text inside inert DOM.
    // A changed template, deep link or fallback controller keeps everything.
    if ($shell !== null && preg_grep('~^<script src="/visual-search/home-form-v1\.js\?v=[a-f0-9]{12}" ~', $assets[0])
        && hash('sha256', $support) === 'f40493818a5714b06b586958641825634daca9d7f479940869fbe79760630775') {
        $support = preg_replace([
            '~<span data-icon="[-a-z]+"></span>~',
            '~(?<=>)[^<]+(?=<)~',
            '~ aria-label="[^"]+"| class="(?!filter-top"|mobile-filter-footer"|filter-panel"|compact-search"|results-section |cards")[^"]+"~',
        ], '', $support) ?? $support;
    }
    return [
        'shellStyles' => $shell,
        'head' => implode("\n", $assets[0]) . (str_contains($form, ' data-search3-empty')
            ? '<style data-search3-home>' . $font
                // Keep the hero, search, directions and all pickers eager. Native
                // containment lets lower sections be laid out near the viewport.
                . '@media(max-width:760px){.at-home-page :is(.home-season-grid,#how,#contacts,.ds2-site-footer)'
                . '{content-visibility:auto;contain-intrinsic-block-size:auto 540px}'
                . '.at-home-page .ds2-site-footer{contain-intrinsic-block-size:auto 900px}}</style>' : ''),
        'form' => $form,
        'support' => '<div hidden inert data-home-search-support>' . $support . '</div>' . $after,
    ];
}

function v2_visual_search_replace(string $html, string $old, string $new): string
{
    if (substr_count($html, $old) !== 1) throw new RuntimeException('Search3 HTML source drift.');
    return str_replace($old, $new, $html);
}

// A single render can check the same file for a projection, a preload and
// a script URL. Share only immutable file identities within this render.
// A deployment or rollback may atomically switch an asset between checks.
function v2_visual_asset_identity(string $path): ?string
{
    clearstatcache(true, $path);
    $info = stat($path);
    if ($info && $info['dev'] && $info['ino'] && $info['nlink'] === 1 && !is_link($path)) {
        return implode(':', [$info['dev'], $info['ino'], $info['size'], $info['mtime'], $info['ctime']]);
    }
    return null;
}

// The URL and inline CSS must describe the same bytes. Recheck identity
// on every use, including when an atomic rollout preserves size and mtime.
function v2_visual_sheet(string $path, array &$versions, int $limit): ?array
{
    $key = v2_visual_asset_identity($path);
    if ($key !== null && isset($versions['sheet:' . $key])) {
        $sheet = $versions['sheet:' . $key];
        return strlen($sheet[0]) <= $limit ? $sheet : null;
    }
    $text = file_get_contents($path, false, null, 0, $limit + 1);
    if ($text === false || strlen($text) > $limit) return null;
    $digest = hash('sha256', $text);
    if ($key !== null) {
        $versions[$key] = $digest;
        $versions['sheet:' . $key] = [$text, $digest];
    }
    return [$text, $digest];
}

function v2_visual_asset_digest(string $path, array &$versions): string
{
    $key = v2_visual_asset_identity($path);
    if ($key !== null && isset($versions[$key])) return $versions[$key];
    $digest = hash_file('sha256', $path);
    if ($digest === false) throw new RuntimeException('Cannot read Search3 asset.');
    if ($key !== null) $versions[$key] = $digest;
    return $digest;
}

function v2_visual_search_public_asset_url(string $ref, array $config, array &$versions): string
{
    $path = __DIR__ . '/' . $ref;
    if (!preg_match('/^\.\.?\/[\w.\/-]+$/D', $ref) || str_contains($ref, '/../') || !is_file($path)) {
        throw new RuntimeException('Missing or unbounded public Search3 asset.');
    }
    $resourceBase = $config['resourceBase'];
    $prefix = substr($resourceBase, 0, -strlen('/visual-search/'));
    $url = str_starts_with($ref, './') ? $resourceBase . substr($ref, 2) : $prefix . '/' . substr($ref, 3);
    $extension = strtolower(pathinfo($ref, PATHINFO_EXTENSION));
    if ($extension === 'css' && in_array($ref, ['./home-form-v1.css', './home-mobile-v1.css', '../site-header-v2.css'], true)) {
        $sheet = v2_visual_sheet($path, $versions, 90000);
        if ($sheet !== null) return $url . '?v=' . substr($sheet[1], 0, 12);
    }
    if (in_array($extension, ['js', 'css'], true)) $url .= '?v=' . substr(v2_visual_asset_digest($path, $versions), 0, 12);
    return $url;
}

// The three full stylesheets still load in parallel and in their original
// cascade order. Body links let the browser paint the form first, while
// holding deferred scripts until the complete page styles are available.
// A missing or stale extract falls back to the ordinary blocking head.
function v2_visual_search_first_paint(string $html, array &$versions = []): string
{
    $file = __DIR__ . '/initial-form-v1.css';
    if (!is_file($file) || !is_readable($file)) return $html;
    $style = v2_visual_sheet($file, $versions, 40000)[0] ?? null;
    if (!$style || strlen($style) > 40000 || str_contains($style, '<')) return $html;
    $count = preg_match_all('~<link rel="stylesheet" href="/(?:visual-search/)?[\w-]+\.css\?v=([a-f0-9]{12})">~', $html, $matches);
    if ($count !== 3) return $html;
    // The installed site and the isolated package can contain equivalent
    // sheets with different hashes. Match a complete verified trio, never
    // individual files from different builds. Inline a single stamp.
    $stamp = '/* Search3 ' . implode(' ', $matches[1]) . ' */';
    if (preg_match('~\A(/\* Search3 [a-f0-9]{12} [a-f0-9]{12} [a-f0-9]{12} \*/)\n'
        . '(/\* Search3 [a-f0-9]{12} [a-f0-9]{12} [a-f0-9]{12} \*/)\n~', $style, $pair)) {
        if ($stamp !== $pair[1] && $stamp !== $pair[2]) return $html;
        $style = $stamp . "\n" . substr($style, strlen($pair[0]));
    } elseif (!str_starts_with($style, $stamp)) {
        return $html;
    }
    $links = implode('', $matches[0]);
    if (substr_count($html, $links) !== 1 || substr_count($html, '</body>') !== 1) return $html;
    $hints = str_replace('rel="stylesheet"', 'rel="preload" as="style"', $links);
    // hydrate() swaps these spans for 18px icons, hidden on phones.
    $style .= 'body.form-visible.results-pristine-active{font-family:Inter,sans-serif;--at-font:Inter,sans-serif}'
        . '@media(min-width:761px){#search-form .field-control>[data-icon]{flex:0 0 18px}}'
        . '@media(max-width:760px){#search-form .field-control>[data-icon]{display:none}}';
    // Discover the catalog and script hints before the inline CSS block.
    $html = str_replace($links, $hints, $html);
    $html = str_replace('</head>', '<style data-search3-initial>' . $style . '</style></head>', $html);
    // On the ordinary empty search only, start the catalog after the
    // form exists but before the full sheets can hold up deferred scripts.
    // Preload the same external owner in the head. All other owners keep
    // their original order and defer semantics. Never move a results entry.
    if (preg_match('~(<script src="(/visual-search/public-config-v1\.js\?v=[a-f0-9]{12})" [^>]+ data-search3-start="1" defer></script>)'
        . '((?:\s*<script src="/[^"]+\.js\?v=[a-f0-9]{12}"[^>]* defer></script>)+)~', $html, $scripts)
        && (str_contains($scripts[3], 'src="/visual-search/app.js?v=')
            || str_contains($scripts[3], 'src="/visual-search/public-app-v1.js?v='))) {
        $hint = '<link rel="preload" as="script" href="' . $scripts[2] . '" fetchpriority="high">';
        $html = str_replace($scripts[0], '', $html);
        // Config starts the independent meal read. Discover it before the two large controllers.
        $html = str_replace('<title>', $hint . '<title>', $html);
        $links = str_replace(' defer></script>', '></script>', $scripts[1]) . $scripts[3] . $links;
    }
    return str_replace('</body>', $links . '</body>', $html);
}

// Only advertise the same split controller that the receiving page can run.
function v2_visual_search_live_app(array &$versions): bool
{
    return v2_visual_variant('app.js', 'public-app-v1.js',
        ['./public-config-v1.js', './live-bridge.js', './public-data-v1.js', './public-contact-v1.js',
         '../prototype-search/messenger-context-v1.js', '../prototype-search/messenger-flow-v1.js',
         './tour-view-v4.js'], 'liveapp', $versions);
}

// A mixed deployment or rollback must keep working with the complete graph.
function v2_visual_variant(string $parent, string $variant, array $dependencies = [], string $scope = 'home', array &$versions = []): bool
{
    $file = __DIR__ . '/' . $variant;
    if (!is_file($file) || is_link($file) || !is_readable($file)) return false;
    $hashes = [];
    $joined = $scope === 'profiles' || $scope === 'calendarreceipt';
    $parts = [];
    foreach (array_merge([$parent], $dependencies) as $name) {
        $path = __DIR__ . '/' . $name;
        if (!is_file($path) || !is_readable($path)) return false;
        if ($joined) {
            // The paired scripts reuse the two owners verbatim. Read each
            // once, with the same bounded byte/digest cache as inline CSS.
            $part = v2_visual_sheet($path, $versions, 90000);
            if ($part === null) return false;
            $parts[] = $part[0];
            $hashes[] = $part[1];
        } else {
            $hashes[] = v2_visual_asset_digest($path, $versions);
        }
    }
    if ($scope === 'entrybootstrap') {
        // Pin the two owners and the whole body. A truncated deployment
        // can preserve a valid header while losing the early submit code.
        $bytes = v2_visual_sheet($file, $versions, 20000)[0] ?? '';
        $end = strpos($bytes, "\n");
        if ($end === false) return false;
        $digest = hash('sha256', implode(' ', $hashes) . "\n" . substr($bytes, $end + 1));
        return substr($bytes, 0, $end) === '/* Search3 entrybootstrap ' . $digest . ' */';
    }
    $proof = '/* Search3 ' . $scope . ' ' . implode(' ', $hashes) . ' */' . "\n";
    if ($joined) {
        // A partial copy can still have a complete header. Check the body
        // and keep the digest of those same bytes for the versioned URL.
        $expected = $proof . implode("\n;\n", $parts);
        return (v2_visual_sheet($file, $versions, strlen($expected))[0] ?? null) === $expected;
    }
    return file_get_contents($file, false, null, 0, strlen($proof)) === $proof;
}

// Specialize only the clean search. All other routes and mixed releases
// keep the independent, versioned stylesheet links.
function v2_visual_search_result_styles(string $html, array $config, array &$versions): ?string
{
    if (!v2_visual_variant('entry-app-v1.js', 'result-styles-v2.js',
            ['home-form-v1.css', 'home-mobile-v1.css', 'styles.css', 'mobile-controls-v1.css'], 'resultstyles', $versions)
        || !v2_visual_variant('initial-form-v1.css', 'entry-styles-v1.css',
            ['entry-app-v1.js', 'result-styles-v2.js', 'home-form-v1.css', 'home-mobile-v1.css'], 'entrystyles', $versions)) return null;
    $path = __DIR__ . '/entry-styles-v1.css';
    if (filesize($path) > 95000) return null;
    $css = file_get_contents($path);
    if (!$css || str_contains($css, '<') || str_contains($css, "\r") || stripos($css, '@import') !== false
        || preg_match('~url\((?!/visual-search/assets/|"data:image/svg\+xml,%3Csvg)~i', $css)) return null;
    $parts = explode('/* Search3 base */', substr($css, strpos($css, "\n") + 1));
    if (count($parts) !== 2 || !$parts[0] || !$parts[1]) return null;
    $full = v2_visual_search_public_asset_url('./styles.css', $config, $versions);
    $mobile = v2_visual_search_public_asset_url('./mobile-controls-v1.css', $config, $versions);
    $module = v2_visual_search_public_asset_url('./result-styles-v2.js', $config, $versions);
    foreach ([$full, $mobile] as $url) {
        $hint = '<link rel="preload" as="style" href="' . $url . '">';
        $sheet = '<link rel="stylesheet" href="' . $url . '">';
        if (substr_count($html, $hint) !== 1 || substr_count($html, $sheet) !== 1) return null;
        $html = str_replace([$hint, $sheet], '', $html);
    }
    // Preserve the critical font and icon overrides after the generated prefix.
    $html = preg_replace_callback('~(<style data-search3-initial>[^\n]*\n)[^<]*?(?=body\.form-visible\.results-pristine-active\{font-family:Inter,sans-serif;)~',
        static fn($match) => $match[1] . $parts[0], $html, 1, $count);
    if ($count !== 1) return null;
    $base = '<style data-search3-base data-style-module="' . $module . '" data-full-sheet="' . $full
        . '" data-full-mobile="' . $mobile . '">' . $parts[1] . '</style>';
    // The verified critical trio includes the site header. Keep the final
    // sheet at the same cascade position and avoid a separate request.
    $header = dirname(__DIR__) . '/site-header-v2.css';
    if (is_file($header) && !is_link($header) && is_readable($header) && filesize($header) <= 8192) {
        [$text, $digest] = v2_visual_sheet($header, $versions, 8192);
        if ($text && !preg_match('~<|@import|url\s*\(|\\\\~i', $text)) {
            $url = '/site-header-v2.css?v=' . substr($digest, 0, 12);
            $promise = '<link rel="preload" as="style" href="' . $url . '">';
            $sheet = '<link rel="stylesheet" href="' . $url . '">';
            if (substr_count($html, $promise) === 1 && substr_count($html, $sheet) === 1) {
                $html = str_replace($promise, '', $html);
                $embedded = '<style data-search3-header="' . $url . '">' . $text . '</style>';
                // Both approved headers contain the exact rule sequence
                // extracted for first paint. Keep one complete copy after
                // the form styles, still in the head before any visible DOM.
                $tail = substr($parts[0], -4274);
                if (in_array($digest, [
                    '63ce25e14ec66ed24dba597e6ca94d0821f51889eaa22b778dfd791bce6e07ba',
                    'f0009423c54e0077a4aa5209c34482761175bbd93c96d9fd1418e3c9bb1d683e',
                ], true) && hash('sha256', $tail) === 'ddfff345791905f224ae1c1cb35f0c053e47bd033e320d52426f4d79cf49d7a7'
                    && substr_count($html, $tail) === 1) {
                    $html = str_replace([$tail, $sheet], '', $html);
                    $base .= $embedded;
                } else {
                    $html = str_replace($sheet, $embedded, $html);
                }
            }
        }
    }
    return v2_visual_search_replace($html, '</head>', $base . '</head>');
}

// Only anonymous, empty forms can reuse the public shell for a minute.
// Vary also separates a subsequent authenticated navigation in the same
// browser. No result, URL parameters, user state or API response is cached.
function v2_visual_search_fresh_form(string $route): bool
{
    return ($_SERVER['REQUEST_METHOD'] ?? '') === 'GET'
        && ($_SERVER['REQUEST_URI'] ?? '') === $route
        && ($_SERVER['QUERY_STRING'] ?? '') === ''
        && !isset($_SERVER['HTTP_COOKIE']) && !isset($_SERVER['HTTP_AUTHORIZATION'])
        && !isset($_SERVER['REDIRECT_HTTP_AUTHORIZATION']) && !isset($_SERVER['PHP_AUTH_USER'])
        && !isset($_SERVER['REMOTE_USER']) && session_status() !== PHP_SESSION_ACTIVE;
}

function v2_visual_search_validate_form(string $html): bool
{
    $hash = hash('sha256', $html);
    $tag = 'W/"' . $hash . '"';
    // The production compression filter adds -gzip on 200, but not on 304.
    // Keep that exact validator on revalidation of the same anonymous HTML.
    $match = trim($_SERVER['HTTP_IF_NONE_MATCH'] ?? '');
    $gzipTag = 'W/"' . $hash . '-gzip"';
    // Fast path for ordinary browser requests. Proxies may send a list.
    // Weak comparison ignores W/ but never the encoding suffix. A comma
    // inside an opaque value is data, so parse whole tags before matching.
    if ($match !== '' && $match !== $tag && $match !== $gzipTag) {
        $selected = '';
        $offset = 0;
        $length = strlen($match);
        while ($offset < $length) {
            if (!preg_match('/\\G(?:W\\/)?("[\\x21\\x23-\\x7e\\x80-\\xff]*")[ \\t]*(?:,[ \\t]*(?=\\S)|\\z)/',
                $match, $parts, 0, $offset)) {
                $selected = '';
                break;
            }
            $offset += strlen($parts[0]);
            $candidate = 'W/' . $parts[1];
            if ($candidate !== $tag && $candidate !== $gzipTag) continue;
            // An ambiguous representation is safer to resend.
            if ($selected !== '' && $selected !== $candidate) {
                $selected = '';
                break;
            }
            $selected = $candidate;
        }
        $match = $selected;
    }
    if ($match === $gzipTag) $tag = $gzipTag;
    header('Cache-Control: private, max-age=60, must-revalidate');
    header('Vary: Cookie, Authorization', false);
    header('ETag: ' . $tag);
    if ($match !== $tag) return false;
    http_response_code(304);
    return true;
}

function v2_visual_search_render(string $mode, array $config = [], array $siteParams = [], array &$versions = []): string
{
    $html = file_get_contents(__DIR__ . '/index.html');
    if ($html === false) throw new RuntimeException('Search3 HTML is unavailable.');
    $graph = v2_visual_search_graph($mode, $html);
    $versions = [];
    $handoffAssets = [];
    if ($mode === 'public-review'
        && ($config['publicBase'] ?? null) === '/_preview/search3-next-candidate/poisk-turov/'
        && ($config['scenario'] ?? null) === 'family') {
        $graph = array_values(array_diff($graph, ['./local-db-parser.js', './recorded-data.js']));
        if (($config['entry'] ?? null) === 'home') {
            $searchOnly = ['./flight-picker-v18.js', './preview-lead.js', './filter-panel-v1.js'];
            $graph = array_values(array_diff($graph, $searchOnly));
            foreach ($searchOnly as $ref) {
                $handoffAssets[] = v2_visual_search_public_asset_url($ref, $config, $versions);
            }
        }
    }
    if ($mode === 'public-live' && ($config['entry'] ?? null) === 'home') {
        // These owners are used after the handoff to the separate results document.
        $graph = array_values(array_diff($graph, [
            '../prototype-search/hotel-popularity-v1.js', './flight-picker-v18.js',
            '../prototype-search/messenger-context-v1.js', '../prototype-search/messenger-flow-v1.js',
        ]));
    }
    // Only the verified public messenger route can omit the phone form.
    // Preview, review, unavailable or stale variants keep the full graph.
    if ($mode === 'public-live' && ($config['entry'] ?? 'search') === 'search'
        && ($config['publicBase'] ?? null) === '/poisk-turov/'
        && ($config['leadApi'] ?? null) === '/_preview/search3-next-candidate/preview-lead-disabled.php'
        && v2_visual_variant('../prototype-search/lead.js', 'public-contact-v1.js',
            ['./app.js', './public-config-v1.js', './live-bridge.js'], 'messenger', $versions)) {
        $index = array_search('../prototype-search/lead.js', $graph, true);
        if ($index !== false) {
            $graph[$index] = './public-contact-v1.js';
            $graph = array_values(array_diff($graph, ['../lead-search-context.js', './lead-runtime-v1.js']));
        }
    }
    $public = str_starts_with($mode, 'public-');
    $live = str_ends_with($mode, '-live');
    if ($public && ($config['profile'] ?? null) !== ($live ? 'live' : 'review')) {
        throw new RuntimeException('Search3 render/profile mismatch.');
    }
    require_once dirname(__DIR__) . '/site-header-v2.php';
    $phone = v2_site_phone($siteParams, '8 (800) 100 - 61 - 50');
    ob_start();
    v2_render_site_header($phone, v2_phone_href($phone), '/poisk-turov/', true);
    $header = trim((string)ob_get_clean());
    $html = v2_visual_search_replace($html, '<header class="header" data-site-header-slot></header>', $header);
    $html = v2_visual_search_replace($html, 'class="brand footer-brand" href="/"',
        'class="brand footer-brand" href="' . htmlspecialchars(v2_site_href('/'), ENT_QUOTES, 'UTF-8') . '"');
    $emptyEntry = false;
    $standalone = false;
    $dataScript = '../prototype-search/data.js';
    if ($mode !== 'preview-offline') {
        $tags = [];
        // Match loadDepartures()'s same-origin fetch. Links with parameters
        // must pass the public URL checks before starting any catalog read.
        $cleanRoute = ($config['entry'] ?? null) === 'home' ? '/' : '/poisk-turov/';
        if ($mode === 'public-live' && ($config['publicBase'] ?? null) === '/poisk-turov/'
            && ($_SERVER['REQUEST_URI'] ?? null) === $cleanRoute && ($_SERVER['QUERY_STRING'] ?? '') === '') {
            $emptyEntry = true;
            // The local reader is shipped independently. Older sites keep the existing preload.
            $formPath = '/_preview/search3-local-candidate/data/search3-destination-read-v1.php?action=form_start';
            $combined = getenv('ANYTOUR_SEARCH3_FORM_START_V1', true) === '1';
            $tags[] = '<link rel="preload" as="fetch" href="' . ($combined ? $formPath : '/data/departures-v1.php')
                . '" crossorigin="anonymous">';
            // A mixed install can still have just the private POST reader.
            // Never preload this on a deep link or alongside form_start.
            // Match the audited reader, including its response validation and
            // string IDs. A legacy installation should use just one POST.
            $meals = false;
            if (!$combined) {
                $dataDir = dirname(__DIR__) . '/data/';
                $reader = $dataDir . 'search3-meal-catalog-read-v1.php';
                $meals = true;
                foreach ([$reader, $dataDir . 'db-v1.php', $dataDir . 'anytour-search-meal-catalog-v1.php'] as $file) {
                    if (!is_file($file) || is_link($file) || !is_readable($file)) {
                        $meals = false;
                        break;
                    }
                }
                $meals = $meals && hash_file('sha256', $reader) === '6b412955b43bed889f4ef4e71f6a3503a57e8a14b07c8af460c2d6a5a0b4c18f';
            }
            if ($meals) {
                $tags[] = '<link rel="preload" as="fetch" href="/data/search3-meal-catalog-read-v1.php" crossorigin="anonymous">';
            }
            // A compiled home form is optional. Reject a stale derivative if
            // the app changed independently (mixed release or rollback).
            $app = './app.js';
            // An empty standalone entry can use the navigation-only form.
            // Never mix a partial set with a document that owns a search.
            $lightEntry = $cleanRoute === '/poisk-turov/' && $combined
                && getenv('ANYTOUR_SEARCH3_LIGHT_ENTRY_V1', true) === '1';
            $scope = $lightEntry ? 'standalone' : 'home';
            $formScript = $lightEntry ? 'search-form-v1.js' : 'home-form-v1.js';
            $catalogScript = $lightEntry ? 'search-data-v1.js' : 'home-data-v1.js';
            $formOnly = ($cleanRoute === '/' || $lightEntry)
                && v2_visual_variant('app.js', $formScript, [], $scope, $versions);
            $dataIndex = array_search($dataScript, $graph, true);
            $dependencies = ['./' . $formScript, '../prototype-search/search-lifecycle-v1.js', './live-bridge.js'];
            if ($lightEntry) {
                array_push($dependencies, './public-config-v1.js', './public-bootstrap-v1.js', '../search3-local-db-provider-v1.js');
            }
            // Only a matching navigation-only catalogue can restore a hotel
            // on demand. Older projections still need the eager profile owner.
            $profiles = '../search3-canonical-profiles-v1.js';
            $lazyProfiles = $formOnly && $cleanRoute === '/' && $dataIndex !== false
                && in_array($profiles, $graph, true)
                && v2_visual_variant($dataScript, $catalogScript, [...$dependencies, $profiles], $scope, $versions);
            $compactData = $lazyProfiles || ($formOnly && $dataIndex !== false
                && v2_visual_variant($dataScript, $catalogScript, $dependencies, $scope, $versions));
            $standalone = $lightEntry && $compactData;
            if ($cleanRoute === '/' && v2_visual_variant('styles.css', 'home-form-v1.css', versions: $versions)) {
                $html = v2_visual_search_replace($html, 'href="./styles.css"', 'href="./home-form-v1.css"');
                // Only this form navigates to a different document for results.
                // Keep the full controls sheet on mismatched or older builds.
                if ($formOnly && v2_visual_variant('mobile-controls-v1.css', 'home-mobile-v1.css', versions: $versions)) {
                    $html = v2_visual_search_replace($html, 'href="./mobile-controls-v1.css"', 'href="./home-mobile-v1.css"');
                }
            }
            if ($formOnly && ($cleanRoute === '/' || $standalone)) {
                $app = './' . $formScript;
                $graph[count($graph) - 1] = $app;
                // The separate results document owns inventory, receipts, result filters and goals.
                $unused = [
                    '../prototype-search/calendar-exact-hotel-v1.js', '../prototype-search/source-receipt-v1.js',
                    './filter-panel-v1.js', './public-analytics-v1.js',
                ];
                if (!$standalone) $unused[] = '../search3-local-db-provider-v1.js';
                if ($compactData) {
                    if ($lazyProfiles) {
                        $unused[] = $profiles;
                        // The five-parent data stamp binds this exact form to
                        // its lifecycle owner. Older forms need the full file.
                        $formBytes = v2_visual_sheet(__DIR__ . '/' . $formScript, $versions, 120000)[0] ?? '';
                        if (str_starts_with($formBytes, '/* Search3 home ' . v2_visual_asset_digest(__DIR__ . '/app.js', $versions)
                            . " */\n/* Search3 navigation */\n")) {
                            $unused[] = '../prototype-search/search-lifecycle-v1.js';
                        }
                    }
                    $dataScript = './' . $catalogScript;
                    $graph[$dataIndex] = $dataScript;
                    array_push($unused, '../lead-search-context.js', './lead-runtime-v1.js', '../prototype-search/lead.js');
                }
                if ($standalone) {
                    array_push($unused, '../prototype-search/hotel-popularity-v1.js', './flight-picker-v18.js',
                        '../prototype-search/messenger-context-v1.js', '../prototype-search/messenger-flow-v1.js',
                        './public-contact-v1.js');
                }
                $graph = array_values(array_diff($graph, $unused));
            }
        }
        // A results link must pass the URL mapper before any catalog request.
        // Give the live receiver the capability, never a speculative preload.
        $query = (string)($_SERVER['QUERY_STRING'] ?? '');
        $receive = $mode === 'public-live' && $cleanRoute === '/poisk-turov/'
            && ($config['publicBase'] ?? null) === $cleanRoute
            && ($_SERVER['REQUEST_URI'] ?? null) === $cleanRoute . '?' . $query
            && preg_match('/(?:^|&)searched=1(?:&|$)/D', $query);
        // A selected-data adapter must never be paired with the old app.
        // On mixed releases keep the canonical data owner and both messenger
        // scripts. Older complete public adapters are still usable on their own.
        if ($mode === 'public-live' && $cleanRoute === '/poisk-turov/' && !$standalone
            && ($config['publicBase'] ?? null) === $cleanRoute) {
            $index = array_search($dataScript, $graph, true);
            $deferredContact = ['../prototype-search/messenger-context-v1.js', '../prototype-search/messenger-flow-v1.js'];
            $paired = end($graph) === './app.js' && in_array('./public-contact-v1.js', $graph, true)
                && !array_diff($deferredContact, $graph);
            $selected = $paired && v2_visual_variant($dataScript, 'public-data-v1.js',
                ['./public-config-v1.js'], 'selecteddata', $versions);
            if ($index !== false && ($selected || v2_visual_variant($dataScript, 'public-data-v1.js',
                ['./public-config-v1.js'], 'publicdata', $versions))) {
                $split = $paired && v2_visual_search_live_app($versions);
                if (!$selected || $split) {
                    $dataScript = './public-data-v1.js';
                    $graph[$index] = $dataScript;
                }
                if ($split) {
                    // Decorate the selected data adapter before the lifecycle binds.
                    // Splice after data first so packing profiles below cannot shift this index.
                    $calendar = '../prototype-search/calendar-exact-hotel-v1.js';
                    $receipt = '../prototype-search/source-receipt-v1.js';
                    if (($emptyEntry || $receive)
                        && array_slice($graph, $index + 1, 3) === [$calendar, $receipt, '../prototype-search/search-lifecycle-v1.js']
                        && v2_visual_variant($calendar, 'public-calendar-receipt-v1.js', [$receipt], 'calendarreceipt', $versions)) {
                        array_splice($graph, $index + 1, 2, ['./public-calendar-receipt-v1.js']);
                    }
                    // Keep the cold form on independent profile scripts. Only a results
                    // handoff benefits from packing the adjacent profile pair.
                    // Mixed installs keep both independent defer tags.
                    $profiles = '../search3-canonical-profiles-v1.js';
                    $local = '../search3-local-db-provider-v1.js';
                    if ($receive && $index >= 2 && array_slice($graph, $index - 2, 2) === [$profiles, $local]
                        && v2_visual_variant($profiles, 'public-profiles-v1.js', [$local], 'profiles', $versions)) {
                        array_splice($graph, $index - 2, 2, ['./public-profiles-v1.js']);
                    }
                    $graph = array_values(array_diff($graph, $deferredContact));
                    $app = './public-app-v1.js';
                    $graph[count($graph) - 1] = $app;
                }
            }
        }
        if ($emptyEntry) {
            // Start the two largest scripts early. Keep execution in the official defer order.
            foreach ($cleanRoute === '/poisk-turov/' ? [$dataScript, $app] : [$app, $dataScript] as $priority) {
                $tags[] = '<link rel="preload" as="script" href="' . $priority . '" fetchpriority="high">';
            }
        }
        if ($receive) {
            // Validate the query immediately after config. The mapper must
            // complete before the one-shot handoff can start reading data.
            $graph = array_values(array_diff($graph, ['./public-url-v1.js']));
            array_splice($graph, 1, 0, ['./public-url-v1.js']);
        }
        foreach ($graph as $src) {
            $attributes = $src === '../prototype-search/config.js'
                ? ' data-local-tv-catalog="enabled" data-search3-messenger="enabled" data-search3-tv-session="enabled"' : '';
            if ($emptyEntry && $src === $dataScript) {
                $attributes = ' data-search3-empty="1"';
            }
            if ($src === './public-config-v1.js') {
                $json = json_encode($config, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
                $attributes = ' data-search3-public-config="' . htmlspecialchars($json, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . '"';
            }
            // Advertise the small reader only on the two live form routes.
            if ($mode === 'public-live' && $src === './public-config-v1.js'
                && is_file(__DIR__ . '/hotel-suggestions-v1.php')) {
                $attributes .= ' data-search3-suggestions="1"';
            }
            if ($receive && $src === './public-config-v1.js') {
                // A stale client only understands "1". Use a distinct marker for
                // sites with the ordinary city, country and meal readers.
                $source = getenv('ANYTOUR_SEARCH3_FORM_START_V1', true) === '1' ? '1' : 'separate';
                $attributes .= ' data-search3-receive="' . $source . '"';
            }
            if ($emptyEntry && $src === './public-config-v1.js') {
                if ($meals) $attributes .= ' data-search3-meals="1"';
                $attributes .= ' data-search3-start="1"';
                if ($combined) $attributes .= ' data-search3-combined="1"';
                if ($standalone) $attributes .= ' data-search3-standalone="1"';
            }
            // Pass only the versions used by the live receiver. No requests
            // are made until an enabled field is opened on the landing form.
            if ($src === './public-bootstrap-v1.js' && $mode === 'public-live' && $emptyEntry
                && $cleanRoute === '/' && $dataScript === './home-data-v1.js' && $app === './home-form-v1.js'
                && ($config['publicBase'] ?? null) === '/poisk-turov/'
                && (v2_visual_variant('../prototype-search/data.js', 'public-data-v1.js', ['./public-config-v1.js'], 'publicdata', $versions)
                    || v2_visual_variant('../prototype-search/data.js', 'public-data-v1.js', ['./public-config-v1.js'], 'selecteddata', $versions))) {
                $style = v2_visual_search_public_asset_url('./styles.css', $config, $versions);
                $data = v2_visual_search_public_asset_url('./public-data-v1.js', $config, $versions);
                $attributes .= ' data-search3-result-hints="' . $style . ' ' . $data . '"';
                if (v2_visual_search_live_app($versions)) {
                    $attributes .= ' data-search3-result-app="' . v2_visual_search_public_asset_url('./public-app-v1.js', $config, $versions) . '"';
                }
            }
            // The public catalogue and application can be rolled back separately.
            if ($src === './public-bootstrap-v1.js' && $mode === 'public-live'
                && ($config['publicBase'] ?? null) === '/poisk-turov/') {
                // Older bootstrap versions understand only the first attribute.
                foreach (['covers' => 'hotel-covers-397995576ef5.json', 'gallery' => 'hotel-covers-d901e14b9bf5.json'] as $kind => $map) {
                    $file = __DIR__ . '/' . $map;
                    if (is_file($file) && !is_link($file)) {
                        $attributes .= ' data-search3-' . $kind . '="' . $map . '"';
                    }
                }
            }
            if ($src === './public-bootstrap-v1.js' && $handoffAssets) {
                $attributes .= ' data-search3-handoff-prefetch="' . htmlspecialchars(implode(' ', $handoffAssets), ENT_QUOTES, 'UTF-8') . '"';
            }
            $tags[] = '<script src="' . $src . '"' . $attributes . ' defer></script>';
        }
        $html = preg_replace('/<script src="\.\/fixture-data\.js" defer><\/script>.*?<script src="\.\/app\.js" defer><\/script>/s', implode("\n  ", $tags), $html, 1, $count);
        if ($count !== 1 || $html === null) throw new RuntimeException('Search3 script span source drift.');
    }
    if ($live) {
        $html = str_replace('Здесь сохранённые предложения и учебные примеры. Цены и рейсы приведены для знакомства с поиском. Заявка в этом режиме учебная.',
            'Календарь показывает ранее найденные цены. При выборе тура проверяем стоимость и условия у поставщика. Чтобы передать тур менеджеру, откройте Telegram или MAX из заявки и запустите бота.', $html);
        $popularitySource = dirname(__DIR__) . '/data/hotel-popularity-v1.php';
        if (is_file($popularitySource)) {
            require_once $popularitySource;
            if (function_exists('v2_hotel_popularity_legacy_ids')) {
                $ids = array_filter(array_map('intval', v2_hotel_popularity_legacy_ids(v2_hotel_popularity_registry())), fn($id) => $id > 0);
                $html = str_replace('<body>', '<body data-popular-hotel-legacy-ids="' . implode(',', $ids) . '">', $html);
            }
        }
    }
    if ($emptyEntry) {
        // Match the hydrated layout before the first script runs. Dates use the
        // visitor's local clock and country identity must come from the catalogue.
        if ($cleanRoute === '/poisk-turov/') {
            $html = v2_visual_search_replace($html, '<body', '<body class="form-visible results-pristine-active"');
            $html = v2_visual_search_replace($html, 'class="results-section wrap"', 'class="results-section wrap results-pristine"');
        }
        $html = v2_visual_search_replace($html, '<form id="search-form" class="search-box">',
            '<form id="search-form" class="search-box" aria-busy="true" data-search3-empty>');
        $html = v2_visual_search_replace($html, 'id="destination-label">Турция<', 'id="destination-label">Загрузка…<');
        $html = v2_visual_search_replace($html, 'id="dates-label"><', 'id="dates-label">Выбрать даты<');
        $html = v2_visual_search_replace($html, 'id="nights-label"><', 'id="nights-label">7 ночей<');
        $html = v2_visual_search_replace($html, 'id="guests-label"><', 'id="guests-label">2 взрослых<');
        $html = preg_replace_callback('~<form id="search-form".*?</form>~s', static function ($match) {
            return preg_replace('~<button type="button"(?=[^>]* data-action="(?:departure|destination|dates|nights|guests|any-stars|star|meals|budget)")~',
                '<button type="button" disabled', $match[0]);
        }, $html);
    }
    if ($public) {
        $html = v2_visual_search_replace($html,
            '<span class="private-badge"><span class="status-dot"></span> Версия для проверки</span>', '');
        $html = preg_replace('/<details class="prototype-tools wrap">.*?<\/details>/s', '', $html, 1, $count);
        if ($count !== 1 || $html === null) throw new RuntimeException('Search3 review-controls source drift.');
        if (!$live) {
            $html = preg_replace('/<details class="demo-note preview-disclosure">.*?<\/details>/s',
                '<p class="form-price-note" role="status">Проверочная версия: сохранённые/тестовые данные, заявки не отправляются.</p>', $html, 1, $count);
            if ($count !== 1 || $html === null) throw new RuntimeException('Search3 review-disclosure source drift.');
        }
        if ($live) {
            require_once dirname(__DIR__) . '/seo-config.php';
            $robots = v2_seo_robots_content(v2_seo_indexable($siteParams));
            $html = v2_visual_search_replace($html, '<meta name="robots" content="noindex, nofollow, noarchive">',
                '<meta name="robots" content="' . htmlspecialchars($robots, ENT_QUOTES, 'UTF-8') . '">');
        }
        $html = v2_visual_search_replace($html, '</head>', '<link rel="canonical" href="https://anytoour.ru/poisk-turov/">' . "\n</head>");
    }
    $html = preg_replace_callback('/\b(src|href|data-offer-list-src|data-hotel-details-src|data-flight-picker-src)="(\.\.?\/[^"?]+\.([a-zA-Z0-9]+))"/',
        function ($match) use ($public, $config, &$versions) {
            $ref = $match[2]; $extension = strtolower($match[3]);
            $path = __DIR__ . '/' . $ref;
            if (!$public) {
                if (!in_array($extension, ['js', 'css'], true) || !is_file($path)) return $match[0];
                return $match[1] . '="' . $ref . '?v=' . substr(hash_file('sha256', $path), 0, 12) . '"';
            }
            return $match[1] . '="' . v2_visual_search_public_asset_url($ref, $config, $versions) . '"';
        }, $html);
    if (($emptyEntry && $cleanRoute === '/poisk-turov/') || ($receive ?? false)) {
        // The installed header can own the same immutable artwork. Deduplicate
        // only if both files are the canonical logo and the header uses it.
        $logoHash = '3c033c7697dbb8879f6a867f659a7964efc180518f92655391c289b74ce2e049';
        $headerLogo = dirname(__DIR__) . '/images/logo.svg';
        if (str_contains($html, 'src="/images/logo.svg"') && is_file($headerLogo) && is_readable($headerLogo)
            && hash_file('sha256', $headerLogo) === $logoHash
            && hash_file('sha256', __DIR__ . '/assets/anytour-logo.svg') === $logoHash) {
            $html = str_replace('src="/visual-search/assets/anytour-logo.svg"', 'src="/images/logo.svg"', $html);
            // The first visible image follows the inline form CSS. Discover it
            // in the first HTML chunk and reuse the exact header URL twice.
            if ($emptyEntry && $cleanRoute === '/poisk-turov/' && !str_contains($html, 'href="/images/logo.svg"')) {
                $html = v2_visual_search_replace($html, '<link rel="icon"',
                    '<link rel="preload" as="image" href="/images/logo.svg" fetchpriority="high"><link rel="icon"');
            }
        }
    }
    // A header link opens a blank search, unlike a form submission. Both
    // can reuse the shared bootstrap from home. The referrer is only a
    // cache hint and never authorizes catalog reads or search parameters.
    $homeReferrer = ($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '') === 'same-origin'
        && explode('?', $_SERVER['HTTP_REFERER'] ?? '', 2)[0] === 'https://' . ($_SERVER['HTTP_HOST'] ?? '') . '/';
    if ($emptyEntry && $cleanRoute === '/poisk-turov/') {
        $html = v2_visual_search_first_paint($html, $versions);
        if ($standalone) {
            // The navigation-only form hides the empty results placeholder.
            // Keep the same top edge before and after the JS takes control.
            $html = v2_visual_search_replace($html, '</head>',
                '<style>body.results-pristine-active>main{justify-content:flex-start}</style></head>');
        }
        // A clean form has no active result surfaces. Use the smaller
        // controller only with its matching renderer and the verified first
        // paint sheet. Deep links, incomplete releases and rollbacks keep
        // the complete graph, without a second navigation on submit.
        $critical = str_contains($html, '<style data-search3-initial>');
        $progressive = $critical && !$standalone && $app === './public-app-v1.js'
            && v2_visual_variant('public-app-v1.js', 'entry-app-v1.js', ['./filter-panel-v1.js', './flight-picker-v18.js', './result-view-v5.js'], 'entryapp', $versions);
        if ($progressive) {
            foreach (['./filter-panel-v1.js', './flight-picker-v18.js'] as $owner) {
                $url = v2_visual_search_public_asset_url($owner, $config, $versions);
                $html = v2_visual_search_replace($html, '<script src="' . $url . '" defer></script>', '');
            }
            // Only the in-page form can discard home navigation. Keep the
            // shared, cacheable bootstrap on both sides of a home handoff.
            if (!$homeReferrer && v2_visual_variant('public-bootstrap-v1.js', 'entry-bootstrap-v1.js', ['public-config-v1.js'], 'entrybootstrap', $versions)) {
                $shared = v2_visual_search_public_asset_url('./public-bootstrap-v1.js', $config, $versions);
                $direct = v2_visual_search_public_asset_url('./entry-bootstrap-v1.js', $config, $versions);
                $html = v2_visual_search_replace($html, 'src="' . $shared . '"', 'src="' . $direct . '"');
            }
            $fullApp = v2_visual_search_public_asset_url('./public-app-v1.js', $config, $versions);
            $entryApp = v2_visual_search_public_asset_url('./entry-app-v1.js', $config, $versions);
            $html = str_replace('"' . $fullApp . '"', '"' . $entryApp . '"', $html);
        }
        $inline = $progressive ? v2_visual_search_result_styles($html, $config, $versions) : null;
        if ($inline !== null) {
            $html = $inline;
            // Parallelise the default city and country reads, just like home.
            // A combined snapshot or a link with parameters needs no hint.
            if ($emptyEntry && !$combined) {
                $html = v2_visual_search_replace($html, '<style data-search3-initial>',
                    v2_visual_search_default_countries_hint() . '<style data-search3-initial>');
            }
        } elseif ($critical && ($standalone || $progressive)) {
            foreach (['styles.css' => 'home-form-v1.css', 'mobile-controls-v1.css' => 'home-mobile-v1.css'] as $name => $form) {
                if (!v2_visual_variant($name, $form, versions: $versions)) continue;
                $full = v2_visual_search_public_asset_url('./' . $name, $config, $versions);
                $compact = v2_visual_search_public_asset_url('./' . $form, $config, $versions);
                $html = str_replace('href="' . $full . '"', 'href="' . $compact . '"', $html);
                if ($progressive) {
                    $link = '<link rel="stylesheet" href="' . $compact . '"';
                    $html = v2_visual_search_replace($html, $link . '>', $link . ' data-result-sheet="' . $full . '">');
                }
            }
        }
    }
    if ($mode === 'public-live' && ($config['entry'] ?? 'search') === 'search'
        && ($config['publicBase'] ?? null) === '/poisk-turov/') {
        // Reuse the landing font across the document change. Only uncached
        // result pages vary by this hint. Keep cold deep links on one Latin face.
        $fromHome = ($receive ?? false) && $homeReferrer;
        // A touch device does not speculate on result assets. Preload
        // only the two exact script owners on this committed navigation.
        if ($fromHome && ($app ?? null) === './public-app-v1.js' && $dataScript === './public-data-v1.js') {
            $early = '';
            foreach ([$app, $dataScript] as $owner) {
                $url = v2_visual_search_public_asset_url($owner, $config, $versions);
                if (str_contains($html, '<script src="' . $url . '" defer></script>')) {
                    $early .= '<link rel="preload" as="script" href="' . $url . '" fetchpriority="high">';
                }
            }
            $html = v2_visual_search_replace($html, '<title>', $early . '<title>');
        }
        // Use the same URL on all entries for the site PNG, versioned by its
        // source SVG. Keep the standalone icon on mixed or partial installs.
        if (function_exists('v2_render_site_favicon')) {
            $svg = dirname(__DIR__) . '/favicon.svg';
            $png = dirname(__DIR__) . '/favicon.png';
            $source = '7cdf815174602ef786023e670064fdeb24a61378d97e6581e476c5eefe03d595';
            $icon = '59c71717bab0f97c2fb12e8b44e6b9201423fb345986d182d605bf21a71e3402';
            if (is_file($svg) && is_readable($svg) && hash_file('sha256', $svg) === $source
                && (is_file($png) ? is_readable($png) && hash_file('sha256', $png) === $icon
                    : is_file(dirname(__DIR__) . '/favicon.php'))
                && is_readable(__DIR__ . '/assets/favicon.png')
                && hash_file('sha256', __DIR__ . '/assets/favicon.png') === $icon) {
                $html = str_replace('href="/visual-search/assets/favicon.png"',
                    'href="/favicon.png?v=' . substr($source, 0, 16) . '"', $html);
            }
        }
        $font = v2_visual_search_ui_font(false, $emptyEntry || $fromHome);
        if ($font !== '') {
            if ($emptyEntry && isset($inline)) {
                $marker = '<style data-search3-initial>';
                $html = v2_visual_search_replace($html, $marker, implode('', v2_visual_search_mobile_fonts($font)) . $marker);
            }
            $before = str_contains($html, '<style data-search3-base ') ? '<style data-search3-base ' : '</head>';
            $html = v2_visual_search_replace($html, $before, '<style data-search3-font>' . $font . '</style>' . $before);
        }
    }
    return $html;
}
