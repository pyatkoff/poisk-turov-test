'use strict';
// Run with node tests/search3-compact-css-home.cjs [compiled/v2].
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { compactHomeCSS, compactFormDeclarations, printCSS, parsed } = require('../scripts/build/search3-js/compact-css.cjs');
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
const tag = text => '/* Search3 home ' + hash(text) + ' */\n';
const mediaA = '@media(max-width:760px){.a{color:red}}';
const mediaB = '@media(max-width:760px){.b{color:blue}}';
assert.equal(compactHomeCSS(tag('m') + mediaA + mediaB), tag('m') + '@media(max-width:760px){.a{color:red}.b{color:blue}}');
for (const pair of [mediaA + '.x{color:black}' + mediaB, mediaA + mediaB.replace('760', '780')]) {
  assert.equal(compactHomeCSS(tag('m') + pair), tag('m') + pair);
}

// Only drop the initial copy when the full set is present in the form,
// in the same order. Standalone sheets and mixed installations are intact.
const face = name => '@font-face{font-family:Inter;src:url(' + name + '.woff2)}';
const faces = face('one') + face('two');
const join = '/* Search3 base */' + tag('full');
const initial = '.help{display:block}';
assert.equal(compactFormDeclarations(faces + initial + join + faces), initial + join + faces);
for (const input of [
  faces + initial + faces, faces + initial + join + face('one'), faces + initial + join + face('two') + face('one'),
  faces + initial + join + faces + face('extra'), faces + initial + join + '@media print{' + faces + '}',
  faces + initial + join + face('one') + face('changed'), '/*! keep */' + faces + initial + join + faces
]) assert.equal(compactFormDeclarations(input), input);

// The direct entry embeds a filtered initial extract and the complete form.
// Drop only declarations repeated for every earlier selector in the same scope.
function projected(prefix, base) {
  return compactFormDeclarations(faces + prefix + join + faces + base).split(join)[0];
}
const group = '.primary,.secondary{padding:10px;color:var(--ink)}';
const palette = ':root{--ink:#151B24;--line:#eee}';
assert.equal(projected(palette + '.primary{padding:10px;color:white}', palette + group), '.primary{color:white}');
assert.equal(projected('@media screen{.primary{padding:10px}}', '@media screen{' + group + '}'), '');
assert.equal(projected('a:focus-visible{outline-offset:3px}', 'a:focus-visible,button:focus-visible{outline-offset:3px}'), '');
assert.equal(compactFormDeclarations('.primary{padding:10px}' + group), '.primary{padding:10px}' + group);
for (const [prefix, base] of [
  ['.primary,.other{padding:10px}', group],
  ['.primary{padding:10px!important}', group],
  ['.primary{padding:10px}', '@media screen{' + group + '}'],
  ['.primary{padding:10px}', '.primary,.unknown:future{padding:10px}'],
  ['.primary{padding:10px}', '.primary,a:focus-visible{padding:10px}'],
  ['.primary{padding:10px}', '.primary,/*! keep */.secondary{padding:10px}'],
  ['.primary{padding:10px}', '.primary,.secondary{padding:10px;& b{display:block}}'],
  [palette, ':root{--ink:#151B24;--line:#fff}']
]) assert.equal(projected(prefix, base), prefix);

// The form's budget picker is separate from the result range control.
// Positive siblings still need their ancestor. A sibling of an excluded
// component, a mixed list or a negative selector can target the form.
const spinner = '@keyframes verification-spin{to{transform:rotate(360deg)}}';
const resultOnly = ['.range', '.range:disabled', '.mobile-bottom>button+button', '.best-tour-meta span+span:before',
  '.search-status-compact p+.search-status-actions', '.starting-price>.starting-from+strong'];
const formOnly = ['.budget-dialog .input', '.best-tour-meta+.field',
  '.search-status-compact~.chip', '.starting-price>.starting-from+strong,.primary', '.field:not(.range)'];
const rules = names => names.map(s => s + '{color:red}').join('');
const sheet = tag('progress') + spinner + rules(resultOnly.concat(formOnly));
assert.equal(compactHomeCSS(sheet), tag('progress') + rules(formOnly));
for (const active of [
  spinner + '.field{animation:verification-spin 1s linear}',
  spinner + ':root{--loading:verification-spin}',
  spinner + '.field{animation-name:verification-\\73 pin}',
  '@keyframes verification-spin{/*! keep */to{opacity:0}}',
  '@keyframes picker-spin{to{opacity:0}}'
]) assert.equal(compactHomeCSS(tag(active) + active), tag(active) + active);

const firstFamily = '.x{font-family:Alternative,sans-serif;padding-bottom:8px;white-space:nowrap}';
const nextFamily = '.x{font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding-bottom:4px;white-space:normal}';
assert.equal(compactFormDeclarations(firstFamily + nextFamily), nextFamily);
for (const value of ['initial,sans-serif', 'var(--family)', 'unknown-future-family']) {
  const unknown = firstFamily + '.x{font-family:' + value + '}';
  assert.equal(compactFormDeclarations(unknown), unknown);
}

// A later value can suppress an earlier declaration only in the same
// selector and priority, with the same or unconditional scope and proven support.
const earlier = '.x{padding:9px;color:white}';
const later = '.x{padding:2px 6px;color:#234}';
assert.equal(compactFormDeclarations(earlier + '.y{color:red}' + later), '.y{color:red}' + later);
assert.equal(compactFormDeclarations('.x{padding:9px;color:white!important}' + later),
  '.x{color:white!important}' + later);
assert.equal(compactFormDeclarations('@media(screen){' + earlier + later + '}'),
  '@media(screen){' + later + '}');
const narrow = body => '@media(max-width:760px){' + body + '}';
const field = '.search-field{display:flex;padding:5px}';
const buttonSheet = '/* Search3 home d1fad7f9bbec35194f9f6c4d8b1781a63d5bfb7678c44f1153dd4f40d8acdf7f */\n';
// Only the audited form can use a later group to eliminate earlier values.
const packed = css => compactFormDeclarations(buttonSheet + css).slice(buttonSheet.length);
const wide = '.one,.two,.three{width:44px}';
const small = '.one,.two{width:20px}';
assert.equal(packed('.one,.two{width:20px;color:red}' + wide), '.one,.two{color:red}' + wide);
assert.equal(packed(narrow(small) + wide), wide);
assert.equal(compactFormDeclarations(small + wide), small + wide);
for (const unchanged of [
  '.one,.other{width:20px}' + wide, '.one,.two{width:20px!important}' + wide,
  small + narrow(wide), small + '.one,.two,.other:future{width:44px}',
  small + '.one,.two,.three{width:var(--width)}'
]) assert.equal(packed(unchanged), unchanged);
const columns = '.search-primary{grid-template-columns:1fr 1.4fr}';
const tracks = list => '#search-form .search-primary{grid-template-columns:' + list + '}';
const pinnedGrid = tracks('minmax(0,1.1fr) minmax(142px,.75fr) minmax(0,1fr)');
assert.equal(compactHomeCSS(buttonSheet + narrow(columns) + pinnedGrid), buttonSheet + pinnedGrid);
for (const prefix of ['', tag('other')]) {
  const raw = prefix + columns + pinnedGrid;
  assert.equal(compactFormDeclarations(raw), raw);
}
for (const rule of [narrow(pinnedGrid), tracks('minmax(0,var(--width))'), tracks('minmax(20vw,1.4fr)'),
  tracks('subgrid'), tracks('minmax(0,1fr) repeat(auto-fit,1fr)'), tracks('minmax(0,-1fr)')]) {
  const raw = buttonSheet + columns + rule;
  assert.equal(compactHomeCSS(raw), raw);
}
for (const pair of [['.quick-field', 'border', '1px solid #999', '1px solid #dbe2ef'],
  ['.search-actions', 'justify-content', 'space-between', 'flex-end']]) {
  const [name, prop, old, current] = pair;
  const late = '#search-form ' + name + '{' + prop + ':' + current + '}';
  const start = name + '{' + prop + ':' + old + '}';
  assert.equal(compactHomeCSS(buttonSheet + start + late), buttonSheet + late);
  assert.equal(compactFormDeclarations(start + late), start + late);
}
const scoped = '#search-form .search-field{display:grid;padding:8px}';
assert.equal(compactFormDeclarations(narrow(field) + scoped), scoped);
assert.equal(compactFormDeclarations(narrow(field + scoped)), narrow(scoped));
for (const intact of [field + narrow(scoped), scoped + field, field + '#elsewhere .search-field{display:grid}',
  field + '#search-form .search-field{display:var(--layout)}', '.search-field{display:none!important}' + scoped,
  '.field{padding:5px}#search-form .field{padding:10px}', '.search-field,.other{padding:0}' + scoped,
  '.search-field~.search-field{padding:0}' + scoped]) assert.equal(compactFormDeclarations(intact), intact);
assert.equal(compactFormDeclarations(narrow(earlier) + later), later);
assert.equal(compactFormDeclarations(narrow(narrow(earlier)) + later), later);
assert.equal(compactFormDeclarations(narrow(earlier + '.b{gap:0}') + later), narrow('.b{gap:0}') + later);
assert.equal(compactFormDeclarations(narrow('/*! retain */' + earlier) + later), narrow('/*! retain */') + later);
assert.equal(compactFormDeclarations(narrow('.x{color:white!important;padding:4px}') + later),
  narrow('.x{color:white!important}') + later);
for (const pair of [
  narrow(earlier) + '@media(max-width:850px){' + later + '}',
  narrow(earlier) + '@supports(display:flex){' + later + '}',
  narrow(earlier) + '.x{padding:var(--space);color:var(--ink)}',
  narrow(earlier) + '.x,.y{padding:4px;color:#234}',
  earlier + '@media(max-width:760px){' + later + '}',
  earlier + '@supports(color:#234){' + later + '}',
  earlier + '.y,.x{padding:3px;color:#234}',
  earlier + '.x{padding:var(--space);color:var(--accent)}',
  '.x{min-height:100vh;gap:8px}.x{min-height:100svh;gap:clamp(4px,1vw,8px)}',
  '.x{--color:red/**/blue}.x{--color:#234}',
  '.x{/*! keep */padding:9px}' + later
]) assert.equal(compactFormDeclarations(pair), pair);
const firstGrid = '.x{display:flex;grid-template-columns:1fr;margin:2px;line-height:1.6}';
const lastGrid = '.x{display:grid;grid-template-columns:20px minmax(0,1fr);margin:0 6px;line-height:1.4}';
assert.equal(compactFormDeclarations(firstGrid + '.b{gap:0}' + lastGrid), '.b{gap:0}' + lastGrid);
for (const value of ['subgrid', 'var(--columns)', '2fr1fr', 'repeat(auto-fit,minmax(0,1fr))', 'minmax(0,1fr) 1cqw']) {
  const withFallback = firstGrid + '.x{grid-template-columns:' + value + '}';
  assert.equal(compactFormDeclarations(withFallback), withFallback);
}
for (const value of ['display:-webkit-box', 'display:var(--flow)', 'line-height:calc(1em + 1px)', 'margin:1svh']) {
  const withFallback = firstGrid + '.x{' + value + '}';
  assert.equal(compactFormDeclarations(withFallback), withFallback);
}
const fallback = '.x{color:var(--ink);display:grid}';
assert.equal(compactFormDeclarations(fallback + '.x{color:blue}' + fallback), '.x{color:blue}' + fallback);
for (const pair of [fallback + '@media print{' + fallback + '}', '.x{--a:1}.x{--a:1}',
  '.x{display:grid!important}.x{display:grid}', '.x{color:red}.x{color:var(--ink)}'])
  assert.equal(compactFormDeclarations(pair), pair);
// Only flat lists of plain selectors can lose individual alternatives.
// Unsupported selectors can invalidate an entire list. Nested selectors may
// inherit the specificity of a parent that does not match the element.
for (const [source, expected] of [
  ['.quick-chips,.chip', '.chip'],
  ['.filter-group,.destination-dialog', '.destination-dialog'],
  ['.modal-header,.applied-route', '.modal-header'],
  ['.hotel-links .text-button, .counter button, #modal-back', '.counter button,#modal-back']
]) {
  const block = '{min-height:44px;color:var(--ink)}';
  assert.equal(compactHomeCSS(tag(source) + source + block), tag(source) + expected + block);
}
for (const source of [
  '.quick-chips,.chip:future{margin:0}',
  '.filter-group:has(*),.destination-dialog{display:block}',
  '.modal-header,.applied-route[open]{color:red}',
  '.hotel-links+.form-picker,.filter-panel{width:24px}',
  '.filter-panel,/*! keep */.search-field{display:block}',
  '#filter-panel,.field{& .chip{margin:0}}'
]) assert.equal(compactHomeCSS(tag(source) + source), tag(source) + source);
// Result-only summary and contact rules never style a form control.
{
 const input='.summary-icon{width:24px}body:has(.compare-tray:not([hidden])) .toast{bottom:155px}'+
  '.messenger-entry [hidden],[data-messenger-phone-submit][hidden]{display:none!important}';
 const keep='.toast{bottom:12px}body:has(.form-picker) .toast{bottom:22px}[data-phone][hidden]{display:none}';
 assert.equal(compactHomeCSS(tag(input)+input+keep),tag(input)+keep);
}
const selectors = [
  '#search-form', '.form-picker', '.search-field', '.quick-stars', '.quick-field',
  '.destination-dialog', '.destination-hotel-photo', '.hotel-stars', '#destination-query',
  '.date-footer', '.dates-dialog', '.calendar-month', '.month-day', '.calendar-legend',
  '#modal-footer button[form="search-form"]', '#modal-footer button:not([form="prototype-lead-form"])',
  '.budget-dialog', '.budget-feedback', '#budget-max', '.meals-dialog', '.meal-option',
  '.guest-age-row', '.guest-age-choice', '.guests-dialog', '.age-grid', '.night-grid',
  '.nights-dialog', '.departure-dialog', '.inline-search-picker', '.drawer-future',
  '.filter-keyword', '#catalog-error', '.filter-panel + .meal-option', '#filters~.quick-stars',
  '.chip', '.calendar-minimum', '.date-selection-price', '.viewport-keyboard', '.form-price-note',
  '.picker-summary', '.modal-header', '#modal-footer', '.budget-price-note', '.footer-link',
  '.form-picker:not(.search-form-next)', '.meal-option>span:not(.meal-hotel-count)',
  '.preview-disclosure[open]>summary::after',
  '.filter-search~.search-field', '.dates-dialog:not(.calendar-heading)',
  '.price-inputs label:has([aria-invalid="true"]),.budget-dialog .input[aria-invalid="true"]',
  '.search-field:not(.filter-panel)', ':is(.results-heading, .budget-dialog)',
  ':where(.applied-extras,.calendar-month)', '.search-field:has(#filter-panel)',
  '.destination-keyboard', '.calendar-navigation', '.cards-picker', '.cards+.primary', '#mobile-count~.field',
  ':is(#result-calendar-compact-note,.field)', '#search-form.search-form-next .inline-search-fields+.field',
  '[data-target="#price-calendar"]', String.raw`.price\\:calendar`
];
const kept = selectors.map((s, i) => s + '{--probe:' + i + ';width:calc(100% - 2px)}');
const half = Math.floor(kept.length / 2);
const first = kept.slice(0, half).join('');
const second = kept.slice(half).join('');
const resultsAndPreview = [
  '.cards', '#mobile-count', ':is(#result-calendar-compact-note, #result-calendar-compact-day)',
  '#search-form.search-form-next .inline-search-fields:not(:empty) + .inline-search-fields:not(:empty)',
  '.recovery-choice', '.recovery-options', '.recovery-count', '.mobile-results .card',
  '#search-form.search-form-next .inline-search-fields', '.included', '.success h3', '.meal-hotel-count',
  '.calendar-card', '.price-strip .date-price', '.quick-chips .chip', '.calendar-heading',
  '.filter-search #hotel-query', '.filter-budget-error', '.star-options button.active',
  '.price-line.total', '.recovery-empty .empty-actions', '#modal-footer .footer-total',
  '.chosen-flight-pair,.tour-flight-details', '.expired-package-dialog #modal-footer>.secondary',
  '#modal-footer button[form="prototype-lead-form"]',
  '.prototype-tools>summary', '#recording-status', '.preview-disclosure', '.footer-inner .brand'
].map(s => s + '{margin:0}').join('');
const protectedNote = '/*! @license keep */.filter-panel{--x:red/**/blue}';
const unknown = '@supports selector(:has(*)){#price-calendar{display:none}}';
const shape = first + '@media(max-width:760px){' + second + '}' + protectedNote + unknown;
const source = first + '#filter-panel .secondary{display:flex}' +
  '@media(max-width:760px){.compact-search,#price-calendar{padding:0}' + resultsAndPreview + second +
  '@media(orientation:portrait){.filter-section-toggle{padding:0}}}' +
  '@media(min-width:1200px){.applied-main{width:95%}}' +
  '@media(max-width:300px){}' + protectedNote + unknown;
assert.equal(compactHomeCSS(source), source, 'the full application remains untouched');
const wrong = '/* Search3 home malformed */\n' + source;
assert.equal(compactHomeCSS(wrong), wrong);
const result = compactHomeCSS(tag(source) + source);
assert.equal(result, tag(source) + shape, 'all visible selector and token slices stay in order');
assert.deepEqual(parsed(result), parsed(shape));
assert.equal(compactHomeCSS(result), result);
assert.equal(compactHomeCSS(tag(source) + source), result);
assert.equal(compactHomeCSS(tag(source) + '@media(max-width:600px){/*! owner */}'),
  tag(source) + '@media(max-width:600px){/*! owner */}');

const root = path.resolve(__dirname, '../v2');
// The inline family/budget preview is enabled by its isolated migration entry
// only. A change to this boundary requires reviewing the projection.
const visualText = file => fs.readFileSync(path.join(root, 'visual-search', file), 'utf8');
assert(visualText('index.php').includes('data-next-inline-pickers'));
for (const file of ['index.html', 'entry-v1.php', 'public-entry-v1.php'])
  assert(!/data-next-inline-pickers|search-form-next/.test(visualText(file)), file + ' now uses preview styles');
const printed = printCSS(fs.readFileSync(path.join(root, 'visual-search/styles.css'), 'utf8'));
const full = compactFormDeclarations(printed);
assert.equal(compactFormDeclarations(full), full);
assert(require('node:zlib').gzipSync(full).length < require('node:zlib').gzipSync(printed).length,
  'eliminating overridden declarations must save bytes over exact printing');
assert.equal(compactHomeCSS(full), full);
// The only select is a hidden direct child, outside the button pickers.
// Re-audit the base projection if their markup or style owner changes.
const form = visualText('index.html').match(/<form id="search-form"[\s\S]*?<\/form>/)[0];
assert.match(form, /^<form[^>]*>\s*<select id="origin"[^>]* hidden\b/);
assert.equal((form.match(/<(?:select|label)\b/gi) || []).length, 1);
assert.equal((form.match(/class="field-control"/g) || []).length, 5);
assert.match(form, /class="search-secondary"[\s\S]*?<button[^>]*id="quick-meal"[\s\S]*?<button[^>]*id="quick-budget"/);
const legacyPickers = ['.field-control select', '.search-secondary label', '.search-secondary select', '.search-secondary select option'];
const native = rules(legacyPickers);
const active = rules(['.field-control', '.search-secondary .quick-field', '.search-secondary select+button',
  '.field-control select:focus', '.meal-option label', '.budget-dialog select', '#origin']);
assert.equal(compactHomeCSS(tag(full) + native + active), tag(full) + active);
assert.equal(compactHomeCSS(tag('mobile') + native + active), tag('mobile') + native + active);
assert.equal(compactHomeCSS(tag(full) + '.field-control select,.quick-field{color:red}'), tag(full) + '.quick-field{color:red}');
// Some classes and ids are assembled at runtime. Keep those selectors and
// the active offer controls even when the comparison UI is absent.
for (const selector of ['.hotel-detail-photos.photo-count-1', '.hotel-detail-photos.photo-count-2',
  '#inline-search-guests', '.offers-dialog:not(.tour-comparison-dialog) .offer-controls',
  '.quality-text-200', '.calendar-legend']) {
  assert(full.includes(selector), selector + ' missing on search');
}
const critical = fs.readFileSync(path.join(root, 'visual-search/initial-form-v1.css'), 'utf8');
assert.equal(compactFormDeclarations(critical), critical, 'initial form contains no redundant simple declarations');
// An editing session can start before the first result is drawn. The price
// caption must not stretch across the Cancel button in the same grid row.
for (const sheet of [critical, full]) assert(sheet.includes('.results-pristine-active #search-form .form-price-note:not([id]){grid-column:1/-1;justify-self:end}'));
const pins = [...critical.matchAll(/^\/\* Search3 ([a-f0-9]{12}) [a-f0-9]{12} [a-f0-9]{12} \*\/$/gm)];
assert(pins.some(match => match[1] === hash(full).slice(0, 12))
  && pins.every(match => [hash(printed), hash(full)].some(pin => pin.startsWith(match[1]))),
  'the new critical profile must match the current build, and the previous exact printer may remain pinned');
assert(critical.includes('.preview-disclosure>summary::after'), 'closed disclosure in the initial extract');
if (process.argv[2]) {
  const visual = path.join(path.resolve(process.argv[2]), 'visual-search');
  const served = fs.readFileSync(path.join(visual, 'home-form-v1.css'), 'utf8');
  assert.equal(fs.readFileSync(path.join(visual, 'styles.css'), 'utf8'), full);
  for (const selector of legacyPickers)
    assert(full.includes(selector + '{') && !served.includes(selector + '{'), selector + ' belongs to the full sheet');
  for (const selector of [...resultOnly.slice(1), '.cards{', '#mobile-count{', ':is(#result-calendar-compact-note,#result-calendar-compact-day)',
    '@keyframes verification-spin']) {
    assert(full.includes(selector) && !served.includes(selector), selector + ' belongs to the result sheet');
  }
  for (const file of ['home-form-v1.js', 'search-form-v1.js', 'entry-app-v1.js']) {
    const bundle = fs.readFileSync(path.join(visual, file), 'utf8');
    assert(!/field-control|search-secondary/.test(bundle), file + ': review generated picker controls');
    for (const name of ['class="range"', '--tour-section-gap', 'best-tour-meta', 'search-status-compact', 'starting-price', 'verification-spin'])
      assert(!bundle.includes(name), file + ': review result-only CSS for ' + name);
  }
  assert(full.includes(':root{--tour-section-gap:24px}') && !served.includes('--tour-section-gap'));
  const spacing = ':root{--tour-section-gap:24px}';
  assert(compactHomeCSS(tag(full) + spacing + '.x{gap:var(--tour-section-gap)}').includes(spacing));
  assert(compactHomeCSS(tag('unknown') + spacing).includes(spacing));
  assert(served.startsWith(tag(full)));
  const oldHover = '.quick-stars button:hover{background:#f1f4ff;border-color:#9eace1}';
  assert(full.includes(oldHover) && !served.includes(oldHover));
  const mark = '#search-form .quick-stars button[aria-pressed=true]::before{content:none}';
  assert(served.includes(mark) && served.includes('#search-form .quick-stars button[aria-pressed=true]{'));
  assert(served.includes('.quick-stars button{border-radius:10px}'));
  for (const raw of [tag('different') + served.slice(tag(full).length), served.replace(mark, '')]) {
    assert(compactHomeCSS(raw + oldHover).includes(oldHover));
  }
  const newHover = '.quick-stars button:hover{transform:scale(1.05)}';
  assert(compactHomeCSS(served + newHover).includes(newHover));
  const markup = fs.readFileSync(path.resolve(__dirname, '../v2/visual-search/index.html'), 'utf8');
  assert.equal(markup.split('class="quick-stars"').length, 2);
  assert.match(markup, /<form id="search-form"[^>]*>(?:(?!<\/form>)[^])*?class="quick-stars"/);
  const template = markup.match(/<form id="search-form" class="search-box">([^]*?)<\/form>/)[1];
  assert.equal((template.match(/class="search-field field-button\b/g) || []).length, 5);
  assert.match(template, /class="search-actions"><button type="submit" class="primary search-submit"/);
  for (const name of ['search-box', 'search-field', 'field-button', 'quick-field', 'search-submit'])
    assert(!markup.replace(/<form id="search-form"[^]*?<\/form>/, '').includes(name));
  const back = '[data-action="return-to-results"]';
  assert(!template.includes(back.slice(1, -1)));
  for (const selector of ['#modal #modal-footer>' + back, '#modal #modal-footer:has(>' + back + ')']) {
    assert(full.includes(selector) && !served.includes(selector));
    const rule = selector + '{min-height:48px}';
    assert(compactHomeCSS(tag('other') + rule).includes(rule));
  }
  const both = '#modal #modal-footer:has(>' + back + ',.picker-apply){display:grid}';
  assert(compactHomeCSS(tag(full) + both).includes(both));
  const divider = '.search-field:nth-child(4){border-right:1px solid var(--line)}';
  assert(full.includes(divider) && !served.includes(divider));
  assert(served.includes('#search-form .search-field:hover{border-color:var(--brand);background:#f0f4ff}'));
  assert(served.includes('#search-form .search-submit{min-width:220px;min-height:48px;margin:0;font-size:1rem}'));
  const stamp = tag(full);
  const outline = '#search-form .search-field{border:1px solid #dbe2ef}';
  assert.equal(compactFormDeclarations(stamp + narrow(divider) + outline), stamp + outline);
  for (const pair of [
    divider + narrow(outline), divider + outline.replace('1px solid #dbe2ef', 'var(--border)'),
    divider.replace(')}', ')!important}') + outline, divider.replace('(4)', '(6)') + outline,
    divider.replace('{', ',.other{') + outline, divider.replace('border-right:', 'border-top:') + outline,
    '.search-actions .search-submit{padding:10px}' + '#search-form .search-submit{margin:0}'
  ]) assert.equal(compactFormDeclarations(stamp + pair), stamp + pair);
  assert.equal(compactFormDeclarations(tag('other') + divider + outline), tag('other') + divider + outline);
  assert.equal(compactHomeCSS(served), served, 'the final variant must already be compact');
  const mobile = fs.readFileSync(path.join(visual, 'mobile-controls-v1.css'), 'utf8');
  const controls = fs.readFileSync(path.join(visual, 'home-mobile-v1.css'), 'utf8');
  assert(controls.startsWith(tag(mobile)));
  // The full mobile sheet still owns legacy selects and flex dates.
  // Both compact forms have a hidden origin select outside the button row.
  for (const file of ['index.html','entry-v1.php','public-entry-v1.php'])
    assert(!/flex-dates|more-filters/.test(visualText(file)), file + ' now includes legacy controls');
  assert(!/flex-dates|more-filters/.test(fs.readFileSync(path.join(root,'home-v1.php'),'utf8')));
  assert(mobile.includes('.cards{') && !controls.includes('.cards{'));
  assert.equal(compactHomeCSS(controls), controls);
  for (const selector of ['.intro .more-filters', '.flex-dates button', '.search-secondary select', '.search-secondary label']) {
    assert(mobile.includes(selector) && !controls.includes(selector), selector);
  }
  assert(controls.includes('.destination-selection button{min-height:44px}'));
  const legacyMobile = '.destination-selection button,.flex-dates button{min-height:44px}';
  assert(compactHomeCSS(tag('unknown mobile') + legacyMobile).includes(legacyMobile));
  assert(compactHomeCSS(tag(mobile) + '.flex-dates .active{display:block}').includes('.flex-dates .active'));
  assert(controls.includes('.quick-field > span:first-child{font-size:14px}'));
  for (const file of ['home-form-v1.js','entry-app-v1.js','search-form-v1.js']) {
    const code = fs.readFileSync(path.join(visual,file),'utf8');
    assert(!/flex-dates|more-filters/.test(code), file);
  }
  for (const file of ['home-form-v1.js', 'search-form-v1.js']) {
    const bundle = fs.readFileSync(path.join(visual, file), 'utf8');
    for (const omitted of ['recovery-options', 'recovery-choice', 'recovery-count', 'mobile-results',
      'hotel-links', 'hotel-room-price', 'flight-selection-total', 'rotate-arrow', 'offer-controls',
      'offer-list-toolbar', 'offer-price', 'compare-btn', 'compare-tray', 'favorite-button', 'favorite-item',
      'compare-hotel-card', 'destination-hotel-thumb', 'destination-hotel-label', 'modal-keyboard', 'month-nav',
      'calendar-selection-hint', 'calendar-pick-guide', 'calendar-scope-label', 'calendar-scope-toggle', 'more-filters',
      'meal-hotel-count', 'messenger-entry', 'class="success"', 'class="included"']) {
      assert(!bundle.includes(omitted), file + ': review the CSS for ' + omitted + ' before using it on a form');
    }
  }
  for (const selector of ['.quick-category legend', '.quick-field > span:first-child',
    '.destination-countries button', '.destination-selection button', '.date-selection-price',
    '.modal-header .icon-button', '#modal-back', '.counter button', '.ages label', '.form-row label', '.toast']) {
    assert(controls.includes(selector), selector + ' missing on HOME mobile');
  }
  for (const selector of ['.hotel-details-dialog', '.selection-steps', '.result-date-heading', '.room-offer-choice']) {
    assert(mobile.includes(selector) && !controls.includes(selector), selector + ' only needed with results');
  }
  for (const selector of ['.hotel-stars', '.dates-dialog', '.budget-dialog', '.guests-dialog',
    '.destination-dialog', '.meal-option', '.night-grid', '.departure-dialog', '#search-form',
    '.chip{', '.calendar-minimum', '.month-day', '.viewport-keyboard', '.form-price-note',
    '.preview-disclosure[open]>summary::after']) {
    assert(served.includes(selector), selector + ' missing on HOME');
  }
  assert(served.includes('.meal-option>span:not(.meal-hotel-count)'), 'a negative reference still styles the picker');
  for (const selector of [
    '#search-form.search-form-next .inline-search-fields:not(:empty) + .inline-search-fields:not(:empty)',
    '.search-form-next .inline-search-picker', '.included{', '.success{', '.meals-dialog .meal-hotel-count',
    '.recovery-choice', '.recovery-count', '.recovery-options',
    '#modal-footer button[form="prototype-lead-form"]',
    '.quick-chips', '.date-price', '.filter-search', '.prototype-tools',
    '.preview-disclosure>summary::after', '.expired-package-dialog', '.price-breakdown', '.footer-inner']) {
    assert(full.includes(selector) && !served.includes(selector), selector + ' must stay in the full sheet only');
  }
}
console.log('PASS HOME CSS: pinned variant only, retained pickers, sibling and pseudo selectors, mixed lists, nested media, protected notes, idempotence');
