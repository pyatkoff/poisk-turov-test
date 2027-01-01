'use strict';
const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
const css = require('css-tree');
const { transform, Features } = require('lightningcss');

const strict = { onParseError(error) { throw error; } };
const parsed = code => css.toPlainObject(css.parse(code, strict));

function printCSS(code) {
  let retain = false;
  const tree = css.parse(code, { ...strict, positions: true, onComment(value) {
    // The parser retains /*! notes itself. Keep the entire asset if it contains
    // another protected comment whose exact position the printer cannot retain.
    if (!value.startsWith('!') && /@license|copyright|sourcemappingurl/i.test(value)) retain = true;
  } });
  if (retain) return code;
  css.walk(tree, node => {
    const key = node.type === 'Declaration' ? 'value' :
      node.type === 'Rule' || node.type === 'Atrule' ? 'prelude' : null;
    if (key && node[key] && node[key].loc) {
      const { start, end } = node[key].loc;
      // Keep selectors, conditions and declaration values as their exact source
      // slices, including calc spacing, escapes and custom-property token text.
      node[key] = { type: 'Raw', loc: null, value: code.slice(start.offset, end.offset) };
    }
  });
  const output = css.generate(tree) + '\n';
  assert.ok(isDeepStrictEqual(parsed(output), parsed(code)), 'Search3 CSS printing changed syntax');
  return Buffer.byteLength(output) < Buffer.byteLength(code) ? output : code;
}

// The home form and the opt-in empty search both navigate to results in a
// separate document. The latter also requires its pinned initial stylesheet.
// Match known names, not prefixes: the form has its own calendar, budget,
// guests, destination suggestions and meal picker, including shared classes.
const excludedHomeIds = new Set([
  'filter-panel', 'filters', 'filter-preview-count', 'filter-detail-back',
  'drawer-context', 'drawer-recovery', 'drawer-selected', 'active-filters',
  'price-calendar', 'cards', 'mobile-count', 'compact-search', 'offer-meal-choices',
  'messenger-methods', 'messenger-phone', 'messenger-status', 'prototype-lead-form',
  'recording-file', 'recording-status', 'search-more', 'hotel-query', 'result-calendar-compact-note',
  'hotel-detail-price-status', 'flight-price-change', 'flight-selected-summary'
]);
const excludedHomeClasses = new Set([
  'results-section', 'results-heading', 'results-layout', 'results-main', 'results-toolbar', 'cards',
  'results-pristine', 'results-pristine-active', 'sort-label', 'search-collapsed',
  'search-status', 'search-status-actions', 'search-status-compact', 'search-status-top',
  'applied-search', 'applied-main', 'applied-route', 'applied-trip', 'applied-destination-name',
  'applied-extras', 'applied-extra-label', 'applied-all-filters',
  'compact-search', 'compact-route-block', 'mobile-bottom', 'mobile-sort',
  'filter-panel', 'filter-backdrop', 'filter-top', 'filter-detail-open', 'filter-desktop-reset',
  'filter-section-toggle', 'filter-section-nav', 'filter-section-title', 'filter-section-value',
  'filter-section-values', 'filter-section-chevron', 'filter-operator-group', 'filter-group',
  'drawer-overview', 'drawer-trigger', 'mobile-filter-footer', 'active-filters', 'active-filter',
  'range', 'filter-hint', 'filter-search', 'filter-budget-error', 'filter-operator-context',
  'filter-destination-note', 'filter-other-heading', 'check-row', 'price-inputs', 'star-options', 'facet-more',
  // The result price strip lives in #price-calendar. The date picker uses
  // .month-day and .calendar-minimum, and the budget picker reuses .chip.
  'calendar-card', 'calendar-heading', 'calendar-bar', 'calendar-caption',
  'price-strip', 'date-price', 'quick-chips', 'breadcrumb',
  'calendar-single-day', 'calendar-expanded', 'calendar-result-notes', 'calendar-foot',
  'result-dates', 'result-date-heading', 'result-calendar-disclosure', 'result-calendar-context',
  'result-calendar-single-action', 'result-calendar-single-price', 'result-calendar-single-summary',
  'current-card-selection', 'summary-flight-details', 'summary-flight-times',
  'chosen-stay', 'chosen-trip', 'selection-steps', 'handoff-status', 'handoff-state-actions',
  'best-tour', 'best-tour-info', 'best-tour-meta', 'best-tour-title',
  'skeleton-lines', 'skeleton-photo', 'search-skeleton',
  'search-progress-spinner', 'search-response-details', 'load-more-cards', 'group-more',
  'partial-empty', 'empty-calendar-context', 'empty-actions', 'recovery-empty', 'name-search-recovery',
  // Recovery choices are rendered in empty results and in the result drawer.
  'recovery-options', 'recovery-choice', 'recovery-count', 'mobile-results',
  'hotel-links', 'hotel-room-price', 'flight-selection-total', 'rotate-arrow',
  'offer-controls', 'offer-list-toolbar', 'offer-price', 'compare-btn', 'compare-tray',
  'favorite-button', 'favorite-item', 'compare-hotel-card',
  // Retired template names. Keep the current destination thumbnail, keyboard
  // viewport and calendar navigation classes in both navigation-only forms.
  'destination-hotel-thumb', 'destination-hotel-label', 'modal-keyboard', 'month-nav',
  'month-nav-spacer', 'calendar-selection-hint', 'calendar-pick-guide',
  'calendar-scope-label', 'calendar-scope-toggle', 'more-filters',
  'detail-grid', 'detail-rating', 'detail-section-title', 'rating-block', 'stay-grid', 'minimum-stay',
  'starting-price', 'price-wide', 'price-party', 'price-assurance', 'price-inclusions',
  'price-breakdown', 'price-line', 'price-trip-summary', 'footer-total', 'summary-price', 'fuel-note',
  'selection-availability', 'selection-availability-action', 'chosen-flight-allowances',
  'chosen-flight-pair', 'tour-flight-details', 'flight-option', 'included-flight-extra',
  'selected-flight-line', 'selected-flight-summary', 'expired-package', 'expired-package-dialog',
  'included', 'success', 'meal-hotel-count', 'messenger-entry',
  // Only the isolated migration preview adds data-next-inline-pickers.
  // Its guests and budget panels remain in the full shared stylesheet.
  'search-form-next',
  'expired-package-stay', 'success-mark', 'success-actions',
  // Home supplies its own header and footer. The standalone search gets
  // these and the closed disclosure from its pinned initial stylesheet.
  'skip', 'brand', 'brand-logo', 'nav-btn', 'private-badge', 'status-dot', 'footer', 'footer-brand',
  'footer-inner', 'prototype-lab', 'prototype-tools', 'demo-disclaimer', 'demo-note', 'demo-tag',
  // Only the applied result summary uses this plane badge. The waiting
  // sheet hides it until the complete result styles are restored.
  'summary-icon', 'preview-disclosure', 'search-demo-label'
]);

// Match complex selectors as a whole. Siblings may target a different
// component and a mixed :is() list can include an active form field.
const excludedHomeSelectors = new Set([
  ':is(#result-calendar-compact-note,#result-calendar-compact-day)',
  '#search-form.search-form-next .inline-search-fields:not(:empty)+.inline-search-fields:not(:empty)',
  '.best-tour-meta span+span:before',
  '.mobile-bottom>button+button',
  '.search-status-compact p+.search-status-actions',
  '.starting-price>.starting-from+strong'
]);

// Both empty forms open button pickers. Their only native select (#origin)
// lives directly under #search-form, outside either field wrapper. Keep the
// remaining mobile controls and any unreviewed revision intact.
const legacyPickerSelectors = new Set([
  '.field-control select', '.search-secondary label', '.search-secondary select', '.search-secondary select option'
]);

const buttonFormStamp = '/* Search3 home d1fad7f9bbec35194f9f6c4d8b1781a63d5bfb7678c44f1153dd4f40d8acdf7f */\n';

// The busy, server-rendered fields only use the InterHome subsets. Avoid
// looking up the overlapping full family for each fallback size and weight.
// Restore the regular stack as soon as editing is available, even on error.
// Desktop can skip offscreen landing sections just as the mobile page does.
const homeSections = '@media screen and (min-width:761px){.at-home-page :is(.home-season-grid,#how,#contacts,.ds2-site-footer)'
  + '{content-visibility:auto;contain-intrinsic-block-size:auto 240px}.at-home-page .ds2-site-footer{contain-intrinsic-block-size:auto 440px}}';

const firstPaint = '@media screen{body:has(#search-form[data-search3-empty][aria-busy=true]){--at-font:InterHome,sans-serif}}'
  + homeSections;

// Only the direct search lacks the landing sections. Keep the font rule
// and refuse to trim an unreviewed sheet or a modified trailing block.
function directFormCSS(code) {
  return code.startsWith(buttonFormStamp) && code.endsWith(firstPaint)
    ? code.slice(0, -homeSections.length) : code;
}

function compactHomeCSS(code) {
  // Never apply the specialization to the full shared stylesheet.
  if (!/^\/\* Search3 home [0-9a-f]{64} \*\/\n/.test(code)) return code;
  const mobileForm = code.startsWith('/* Search3 home 73d12080717fa31a91a7292b9728ab5f9ae60a3fce97286dcc23f93041e43c1d */\n');
  const buttonForm = code.startsWith(buttonFormStamp);
  if (buttonForm && code.endsWith(firstPaint)) code = code.slice(0, -firstPaint.length);
  const tree = css.parse(code, { ...strict, positions: true });
  function excludedFromHome(selector) {
    // Test only immediate nodes, never arguments of :not(), :is() or :has().
    // A following sibling may be a different component, so keep its rule.
    const nodes = selector.children.toArray();
    if (mobileForm && nodes[0]?.type === 'ClassSelector' && nodes[0].name === 'flex-dates'
        && css.generate(selector) === '.flex-dates button') return true;
    if ((buttonForm || mobileForm) && nodes[0]?.type === 'ClassSelector'
        && (nodes[0].name === 'field-control' || nodes[0].name === 'search-secondary')
        && legacyPickerSelectors.has(css.generate(selector))) return true;
    // A return action in the modal footer only appears after mounting
    // results. Do not remove the other picker buttons or mixed :has lists.
    if (buttonForm && nodes[0]?.type === 'IdSelector' && nodes[0].name === 'modal') {
      const key = css.generate(selector);
      if (key === '#modal #modal-footer>[data-action="return-to-results"]'
          || key === '#modal #modal-footer:has(>[data-action="return-to-results"])') return true;
    }
    // These exact selectors require results or a messenger contact panel.
    // Preserve other :has() arguments and every mixed form selector.
    if (nodes[0]?.type === 'IdSelector' && nodes[0].name === 'modal-footer'
        && css.generate(selector) === '#modal-footer button[form="prototype-lead-form"]') return true;
    if (selector.children.first?.name === 'body' || nodes[0]?.type === 'AttributeSelector') {
      const key = css.generate(selector);
      if (key === 'body:has(.compare-tray:not([hidden])) .toast' || key === '[data-messenger-phone-submit][hidden]') return true;
    }
    if (nodes.some(n => n.type === 'Combinator' && ![' ', '>'].includes(n.name))
        || (nodes.length === 1 && nodes[0].type === 'PseudoClassSelector' && nodes[0].name === 'is'))
      return excludedHomeSelectors.has(css.generate(selector));
    // The initial extract sees the disclosure closed. Its open-state icon
    // must still change when the visitor expands it on the empty search.
    const open = nodes.some(n => n.type === 'AttributeSelector' && n.name.name === 'open');
    return nodes.some(n => n.type === 'IdSelector' && excludedHomeIds.has(n.name)
      || n.type === 'ClassSelector' && excludedHomeClasses.has(n.name)
        && !(open && n.name === 'preview-disclosure'));
  }
  function project(parent, start, end) {
    let output = '', offset = start;
    for (const node of parent.children) {
      const a = node.loc.start.offset, b = node.loc.end.offset;
      const text = code.slice(a, b);
      output += code.slice(offset, a);
      if (node.type === 'Atrule' && node.name === 'media' && node.block) {
        const content = node.block.loc.start.offset + 1;
        const inner = project(node.block, content, b - 1);
        if (inner.trim() || text.includes('/*')) output += code.slice(a, content) + inner + '}';
      } else if (node.type === 'Rule' && node.prelude?.type === 'SelectorList' && !text.includes('/*')) {
        // The reviewed mobile list includes a :first-child alongside
        // the obsolete trigger. Preserve both live selectors exactly.
        if (mobileForm && text === '.quick-category legend,\n  .quick-field > span:first-child,\n  .intro .more-filters{font-size:14px}') {
          output += '.quick-category legend,\n  .quick-field > span:first-child{font-size:14px}';
          offset = b;
          continue;
        }
        const selectors = node.prelude.children.toArray();
        const kept = selectors.filter(s => !excludedFromHome(s));
        // A single unsupported selector can invalidate the entire list.
        // Split only simple lists with no nested rules (nesting specificity
        // depends on the most specific parent). Never reprint a selector.
        if (kept.length && kept.length < selectors.length
            && node.block.children.toArray().every(d => d.type === 'Declaration')
            && selectors.every(s => s.children.toArray().every(n =>
              n.type === 'Combinator' ? n.name === ' ' || n.name === '>' :
                ['ClassSelector', 'IdSelector', 'TypeSelector'].includes(n.type) && /^[a-z][a-z0-9-]*$/i.test(n.name)))) {
          output += kept.map(s => code.slice(s.loc.start.offset, s.loc.end.offset)).join(',')
            + code.slice(node.prelude.loc.end.offset, b);
        } else if (kept.length) output += text;
      } else output += text;
      offset = b;
    }
    return output + code.slice(offset, end);
  }
  let output = project(tree, 0, code.length);
  const projected = css.parse(output, { ...strict, positions: true });
  // Only the result progress indicator owns this animation. Retain it if
  // a form starts referencing it, including through a custom property.
  const spinner = projected.children.toArray().find(n => n.type === 'Atrule'
    && n.name === 'keyframes' && n.prelude && css.generate(n.prelude) === 'verification-spin');
  if (spinner && !output.includes('\\')) {
    const { start, end } = spinner.loc;
    const rest = output.slice(0, start.offset) + output.slice(end.offset);
    if (!rest.includes('verification-spin') && !output.slice(start.offset, end.offset).includes('/*')) output = rest;
  }
  // Only the result and tour views use this spacing variable. Their
  // full stylesheet restores it before mounting either view.
  if (buttonForm && !output.includes('var(--tour-section-gap')) {
    output = output.replace(':root{--tour-section-gap:24px}', '');
  }
  const result = joinFormMedia(compactFormDeclarations(output));
  if (!buttonForm || !result.startsWith(buttonFormStamp + '@font-face{')) return result;
  return result + firstPaint;
}

// Filtering the results can leave consecutive copies of the same media
// condition. Join only literal neighbours, preserving rule and layer order.
function joinFormMedia(code) {
  const tree = css.parse(code, { ...strict, positions: true });
  let prior = '', end = 0, cursor = 0, output = '';
  for (const rule of tree.children) {
    if (rule.type !== 'Atrule' || rule.name !== 'media' || !rule.block) continue;
    const start = rule.loc.start.offset;
    const header = code.slice(start, rule.block.loc.start.offset + 1);
    if (start === end && header === prior && !header.includes('/*')) {
      output += code.slice(cursor, start - 1);
      cursor = rule.block.loc.start.offset + 1;
    }
    prior = header;
    end = rule.loc.end.offset;
  }
  return output + code.slice(cursor);
}

// Match the complete selector list, property and priority for the full visual
// sheet and its form projections. A later simple, supported value supersedes
// an earlier one under identical media conditions or unconditionally. Leave
// fallbacks followed by var(), newer viewport units, custom declarations,
// vendor syntax or unrecognised values untouched.
function compactFormDeclarations(code) {
  const tree = css.parse(code, { ...strict, positions: true });
  const seen = new Set(), repeated = new Set(), edits = [];
  const text = node => code.slice(node.loc.start.offset, node.loc.end.offset);
  const length = /^(?:0|(?:\d+|\d*\.\d+)px)$/;
  // These layout literals are available in all browsers targeted below.
  // Never infer support from a property name alone. Keep variable values,
  // newer track syntax, vendor fallbacks and viewport-relative units.
  const layout = new Map([
    ['background', /^none$/],
    ['border', /^0$/],
    ['white-space', /^normal$/],
    ['margin-left', /^auto$/],
    ['grid-column', /^auto$/],
    ['width', /^auto$/],
    // A list of ordinary family names ending in a generic fallback. A
    // missing local font does not invalidate the declaration.
    ['font-family', /^(?:(?:Inter|-apple-system|BlinkMacSystemFont|"Segoe UI"),)+sans-serif$/],
    ['display', /^(?:block|flex|grid)$/],
    ['align-items', /^(?:stretch|center)$/],
    ['justify-content', /^center$/],
    ['line-height', /^\d+(?:\.\d+)?$/],
    ['letter-spacing', /^-?(?:\d+|\d*\.\d+)(?:px|em)$/],
    ['font-size', /^(?:\d+|\d*\.\d+)rem$/],
    ['grid-template-columns', /^repeat\(2,minmax\(0,1fr\)\)$/]
  ]);
  const marker = '/* Search3 base */';
  const boundary = code.indexOf(marker);
  const combined = boundary > 0 && code.startsWith('@font-face{')
    && code.startsWith('/* Search3 home ', boundary + marker.length);
  // The pinned button form always places these grids under #search-form.
  // Its later id-scoped rules also supersede the old mobile track lists.
  // Do not change the full cascade used for results and review builds.
  const buttonForm = code.startsWith(buttonFormStamp) || combined && code.startsWith(buttonFormStamp, boundary + marker.length);
  // The pinned grid has only one category picker. Its #search-form rules
  // set the button background, border and pressed state at higher specificity
  // (even on hover) and remove the old check mark. Keep layout and sizing.
  const starStates = buttonForm && [
    '#search-form .quick-stars button{min-width:0;min-height:44px;font-size:.875rem;padding:8px 4px;border:1px solid var(--line);border-radius:9px;background:#fff;font-weight:400;color:var(--ink)}',
    '#search-form .quick-stars button[aria-pressed=true]{background:var(--soft-blue);border-color:var(--brand);color:var(--brand);font-weight:650}',
    '#search-form .quick-stars button[aria-pressed=true]::before{content:none}'
  ].every(rule => code.includes(rule));
  const obsoleteStars = new Set([
    '.quick-stars button[aria-pressed=true]{background:white;font-weight:650}',
    ".quick-stars button[aria-pressed=true]:before{content:'✓';font-size:12px}",
    '.quick-stars button[aria-pressed=true]:hover{background:#EFF3FF}',
    '.quick-stars button{border-color:#d3dceb}',
    '.quick-stars button:hover{background:#f1f4ff;border-color:#9eace1}',
    '.quick-stars button[aria-pressed=true],.quick-stars button[aria-pressed=true]:hover{background:var(--brand);border-color:var(--brand);color:#fff}',
    '.quick-stars button[aria-pressed=true]{background:var(--soft-blue);border-color:#b7c7f4;color:var(--brand)}'
  ]);
  const track = /^(?:minmax\((?:0|\d+px),(?:\d+|\d*\.\d+)fr\)|(?:\d+|\d*\.\d+)(?:px|fr))$/;
  function stable(property, value) {
    if (buttonForm && property === 'grid-template-columns' && value.split(' ').every(v => track.test(v))) return true;
    if (buttonForm && property === 'justify-content' && value === 'flex-end') return true;
    if (buttonForm && property === 'border' && /^1px solid #[a-f\d]{6}$/i.test(value)) return true;
    if (layout.get(property)?.test(value)) return true;
    if (property === 'grid-template-columns')
      return value.split(' ').every(track => /^(?:minmax\(0,1fr\)|(?:\d+|\d*\.\d+)(?:px|fr))$/.test(track));
    if (/^(?:padding|padding-top|padding-bottom|margin|margin-top|margin-bottom|min-height|min-width|max-height|max-width|height|width|font-size|gap|border-radius)$/.test(property)) {
      const parts = value.split(' ');
      const max = ['padding', 'margin', 'border-radius'].includes(property) ? 4 : property === 'gap' ? 2 : 1;
      return parts.length <= max && parts.every(v => length.test(v));
    }
    return /^(?:background|color|border-color)$/.test(property) && /^(?:transparent|#[\da-f]{3}|#[\da-f]{6})$/i.test(value);
  }
  // These controls belong exclusively to the static #search-form markup.
  // A later rule matching the same selector under the form id also beats
  // the bare selector. Keep the scope closed to the audited template names.
  const formControl = /^\.(?:search-(?:field|primary|secondary|actions|submit|edit-note)|field-(?:label|control)|quick-(?:stars|field|category))(?: button| strong| legend)?$/;
  // The five picker buttons share one id-scoped border on every screen.
  // It wins even against :nth-child, :hover and mobile divider overrides.
  // Only fold these exact template relationships on the reviewed form.
  function buttonOwner(selector) {
    if (!buttonForm) return null;
    if (selector === '.search-box') return '#search-form.search-box';
    if (selector === '.search-actions .search-submit') return '#search-form .search-submit';
    if (selector === '.field-button:hover') return '#search-form .search-field';
    if (selector === '.quick-field:hover') return '#search-form .quick-field';
    if (selector.split(',').every(s => /^\.search-field:(?:last-child|nth-child\([1-5]\))$/.test(s)))
      return '#search-form .search-field';
    return null;
  }
  const copies = new Set();
  function simpleList(names) {
    // One unsupported selector can invalidate the whole list. Allow
    // basic form selectors, or lists whose members all need :focus-visible.
    const simple = /^[.#]?[a-z][a-z0-9-]*(?:(?: | *> *)[.#]?[a-z][a-z0-9-]*)*(?::first-child)?$/i;
    return names.every(name => simple.test(name)) || names.every(name => /^[a-z]+:focus-visible$/.test(name));
  }
  function visit(block, media) {
    let removed = 0;
    for (const rule of block.children.toArray().reverse()) {
      if (rule.type === 'Atrule' && rule.name === 'media' && rule.block && rule.prelude) {
        const checkpoint = edits.length;
        const empty = visit(rule.block, [...media, text(rule.prelude)]);
        if (empty && !text(rule).includes('/*')) {
          // Replace the child edits with a single cut. Never cross an asset
          // boundary comment, or discard a note inside an empty media rule.
          edits.length = checkpoint;
          edits.push([rule.loc.start.offset, rule.loc.end.offset, '']);
          removed++;
        }
        continue;
      }
      if (rule.type !== 'Rule' || rule.prelude?.type !== 'SelectorList' || text(rule).includes('/*')) continue;
      if (starStates && obsoleteStars.has(text(rule))) {
        edits.push([rule.loc.start.offset, rule.loc.end.offset, '']);
        removed++;
        continue;
      }
      const declarations = rule.block.children.toArray();
      if (!declarations.every(d => d.type === 'Declaration')) continue;
      const selector = text(rule.prelude);
      // The initial extract keeps only matching members of a selector
      // list. A later .primary,.secondary repeats the .primary declaration.
      // Compare literal tokens within the two-sheet entry only. Match
      // :root as a complete rule so custom-property fallbacks stay intact.
      const initial = combined && rule.loc.end.offset <= boundary;
      const members = (buttonForm || combined) && rule.prelude.children.toArray().map(text);
      // The pinned picker uses grouped rules for widths, label sizes and
      // radii. A group covers a previous rule only if every selector is
      // covered at equal priority by a supported literal in the same scope.
      const grouped = buttonForm && simpleList(members);
      const copyKey = (name, d) => JSON.stringify([media, name, name === ':root' ? text(rule) : text(d)]);
      if (combined && rule.loc.start.offset > boundary
          && (selector === ':root' || members.length > 1 && simpleList(members))) {
        for (const name of members) for (const d of declarations) copies.add(copyKey(name, d));
      }
      const owner = formControl.test(selector) ? '#search-form ' + selector : buttonOwner(selector);
      const kept = declarations.reverse().filter(d => {
        const key = JSON.stringify([media, selector, d.property, d.important]);
        // With identical tokens, even a fallback has identical support at
        // both positions. Keep the last copy in its original cascade order.
        const exact = JSON.stringify([key, text(d.value)]);
        if (initial && members.every(name => copies.has(copyKey(name, d)))) return false;
        if (seen.has(key) || repeated.has(exact)) return false;
        // A later top-level rule applies whenever this @media rule does.
        // Do not infer intersections, complementary ranges or nesting.
        function covered(scope, name) {
          const other = JSON.stringify([scope, name, d.property, d.important]);
          return seen.has(other) || repeated.has(JSON.stringify([other, text(d.value)]));
        }
        if (media.length && covered([], selector)) return false;
        if (owner && (covered(media, owner) || media.length && covered([], owner))) return false;
        // A shorthand resets all of these physical sides. Never infer
        // coverage in the opposite direction, across priorities or from
        // a shorthand whose value was not proven stable.
        if (buttonForm && owner) {
          const shorthand = /^(border)-(?:right|bottom|color)$|^(margin)-(?:left|top|bottom)$/.exec(d.property);
          if (shorthand && [media, []].some(scope => seen.has(
            JSON.stringify([scope, owner, shorthand[1] || shorthand[2], d.important])))) return false;
        }
        if (grouped && members.every(name => covered(media, name) || media.length && covered([], name))) return false;
        if (grouped && members.length > 1 && stable(d.property, text(d.value))) {
          for (const name of members) seen.add(JSON.stringify([media, name, d.property, d.important]));
        }
        if (!d.property.startsWith('--')) repeated.add(exact);
        if (stable(d.property, text(d.value))) seen.add(key);
        return true;
      });
      if (kept.length === declarations.length) continue;
      if (!kept.length) removed++;
      edits.push([rule.loc.start.offset, rule.loc.end.offset,
        kept.length ? selector + '{' + kept.reverse().map(text).join(';') + '}' : '']);
    }
    return removed === block.children.size;
  }
  visit(tree, []);
  // Only the two-sheet entry concatenates the critical extract and the
  // form. Both begin with the exact same Inter faces. The form stays active
  // until the complete replacement sheet (also carrying the faces) is ready.
  // Keep the standalone critical stylesheet and all fallback sheets intact.
  if (combined) {
    const faces = tree.children.toArray().filter(node => node.type === 'Atrule' && node.name === 'font-face');
    const before = faces.filter(node => node.loc.start.offset < boundary);
    const first = before.map(text).join('');
    if (first && !first.includes('/*') && code.startsWith(first)
        && first === faces.slice(before.length).map(text).join('')) {
      edits.push([0, first.length, '']);
    }
  }
  for (const [a, b, replacement] of edits) code = code.slice(0, a) + replacement + code.slice(b);
  css.parse(code, strict);
  return code;
}

function groupAdjacentMedia(code) {
  const tree = css.parse(code, { ...strict, positions: true });
  const nodes = tree.children.toArray();
  function owner(node) {
    if (node?.type !== 'Rule' || node.prelude?.type !== 'SelectorList'
        || node.prelude.children.size !== 1) return null;
    if (code.slice(node.loc.start.offset, node.block.loc.start.offset).includes('/*')) return null;
    let nestedParent = false;
    css.walk(node.prelude, value => { if (value.type === 'NestingSelector') nestedParent = true; });
    const children = node.block.children.toArray();
    if (nestedParent || !children.length || !children.every(child => child.type === 'Rule'
        && child.prelude?.type === 'SelectorList' && child.prelude.children.toArray()
          .every(selector => selector.children.first?.type === 'NestingSelector'))) return null;
    return { root: node, key: css.generate(node.prelude) };
  }
  function entry(node) {
    if (node.type === 'Rule') return owner(node);
    if (node.type !== 'Atrule' || node.name !== 'media' || node.block?.children.size !== 1) return null;
    const result = owner(node.block.children.first);
    if (result && (code.slice(node.block.loc.start.offset + 1, result.root.loc.start.offset).trim()
        || code.slice(result.root.loc.end.offset, node.block.loc.end.offset - 1).trim())) return null;
    return result ? { ...result, media: node } : null;
  }
  const header = node => code.slice(node.loc.start.offset, node.block.loc.start.offset + 1);
  const children = node => code.slice(node.block.loc.start.offset + 1, node.block.loc.end.offset - 1);
  const edits = [];
  for (let index = 0; index < nodes.length;) {
    const first = entry(nodes[index]);
    if (!first) { index++; continue; }
    let end = index + 1;
    while (end < nodes.length && entry(nodes[end])?.key === first.key
        && !code.slice(nodes[end - 1].loc.end.offset, nodes[end].loc.start.offset).trim()) end++;
    if (end - index > 1) {
      let content = '';
      for (let cursor = index; cursor < end; cursor++) {
        const item = entry(nodes[cursor]);
        content += item.media ? header(item.media) + children(item.root) + '}' : children(item.root);
      }
      edits.push([nodes[index].loc.start.offset, nodes[end - 1].loc.end.offset,
        header(first.root) + content + '}']);
    }
    index = end;
  }
  // Keep every untouched selector, declaration and token slice verbatim.
  for (const [start, end, replacement] of edits.reverse()) code = code.slice(0, start) + replacement + code.slice(end);
  return code;
}

function compactCSS(code) {
  // Keep protected notes in place. Ordinary private source notes were removed
  // by the source assembler before this build-only optimization.
  if (/\/\*[\s\S]*?(?:@license|copyright|sourcemappingurl)[\s\S]*?\*\//i.test(code)) return code;
  // Raw custom-property values can use comments as token boundaries. The CSS
  // optimizer removes these separators (red/**/blue becomes redblue), so keep
  // such styles exact instead of changing their token stream.
  let rawComments = false;
  css.walk(css.parse(code, strict), node => {
    if (node.type === 'Raw' && node.value.includes('/*')) rawComments = true;
  });
  if (rawComments) return code;
  const printed = printCSS(code);
  const result = transform({
    filename: 'search3.css', code: Buffer.from(groupAdjacentMedia(printed)), minify: true,
    exclude: Features.Nesting,
    targets: { safari: (16 << 16) | (5 << 8), chrome: 120 << 16, firefox: 117 << 16 }
  });
  assert.equal(result.warnings.length, 0, 'Search3 CSS optimizer emitted warnings');
  const output = result.code.toString() + '\n';
  parsed(output);
  return Buffer.byteLength(output) < Buffer.byteLength(code) ? output : code;
}

module.exports = { directFormCSS, compactFormDeclarations, compactCSS, compactHomeCSS, printCSS, parsed, groupAdjacentMedia };
