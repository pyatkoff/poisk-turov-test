'use strict';
// node tests/search3-standalone-css.cjs <compiled v2 directory or candidate site>
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { gzipSync } = require('node:zlib');
const css = require('../scripts/build/search3-js/node_modules/css-tree');

assert(process.argv[2], 'Provide a compiled visual asset root');
const base = path.join(path.resolve(process.argv[2]), 'visual-search');
const read = file => fs.readFileSync(path.join(base, file), 'utf8');
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const mobile = read('mobile-controls-v1.css');
const compact = read('home-mobile-v1.css');
const form = read('home-form-v1.css');
const script = read('search-form-v1.js');
assert(compact.startsWith('/* Search3 home ' + sha(mobile) + ' */'));
assert(form.startsWith('/* Search3 home ' + sha(read('styles.css')) + ' */'));

// The second sheet can shrink only if every individual selector needed by
// the form retains the same media context, declarations, priority and order.
function entries(text) {
  const rows = [];
  function visit(parent, media) {
    for (const node of parent.children) {
      if (node.type === 'Atrule' && node.name === 'media') {
        visit(node.block, [...media, css.generate(node.prelude)]);
        continue;
      }
      assert.equal(node.type, 'Rule');
      for (const child of node.block.children) assert.equal(child.type, 'Declaration');
      for (const selector of node.prelude.children) {
        const name = css.generate(selector);
        const key = JSON.stringify([media, name, css.generate(node.block)]);
        rows.push({ name, key, selector });
      }
    }
  }
  visit(css.parse(text, { onParseError(error) { throw error; } }), []);
  return rows;
}

// The standalone form has no results transition in its own document.
// Its filters, collapsed summary, hotel details and offer controls are inert.
const inactive = new Set([
  '#results', '#price-calendar', '#price-strip', '#filter-panel', '#prototype-lead-form',
  '.sort-label', '.drawer-trigger', '.quick-chips', '.active-filter', '.filter-panel', '.filter-top',
  '.applied-search', '.applied-extras', '.search-collapsed', '.results-heading', '.results-section',
  '.mobile-bottom', '.mobile-results', '.result-calendar-disclosure', '.result-calendar-context',
  '.result-date-heading', '.result-dates', '.calendar-result-notes', '.price-strip', '.date-price',
  '.calendar-heading', '.calendar-foot', '.calendar-card', '.calendar-caption',
  '.favorite-button', '.favorite-item', '.compare-hotel-card', '.compare-photo-button',
  '.compare-btn', '.compare-tray', '.hotel-links', '.hotel-detail-photos', '.hotel-details-dialog',
  '.room-choice-main', '.room-shared-facts', '.room-offer-choice', '.hotel-room-price',
  '.gallery-dialog', '.selection-steps', '.offer-list-toolbar', '.offer-controls', '.offer-price'
]);
// Retired picker owners must be reviewed again if the form starts rendering them.
for (const name of ['more-filters', 'calendar-pick-guide', 'calendar-selection-hint',
  'calendar-scope-label', 'calendar-scope-toggle']) {
  assert(!script.includes(name), 'Review mobile picker styles before restoring ' + name);
  inactive.add('.' + name);
}
const before = entries(mobile), after = entries(compact);
let retained = 0;
for (const row of before) {
  if (row.key === after[retained]?.key) {
    retained++;
    continue;
  }
  // The canonical site header has its own sheet. Legacy nav buttons are
  // hidden outside that header. Never infer absence from :not/:has arguments.
  if (row.name === '.header .nav-btn') continue;
  const nodes = row.selector.children.toArray();
  assert(nodes.some(node => ['ClassSelector', 'IdSelector'].includes(node.type) &&
    inactive.has(css.generate(node))), 'missing standalone control style: ' + row.key);
}
assert.equal(retained, after.length);
for (const name of ['.destination-countries button', '.flex-dates button', '.counter button',
  '.date-footer .date-selection-price', '.calendar-scope>summary', '.modal-header .icon-button',
  '#modal-back', '.ages label', '.form-row label', '.toast']) {
  assert(after.some(row => row.name === name), 'missing picker control ' + name);
}
const critical = read('initial-form-v1.css');
for (const name of ['.footer-inner', '.footer-brand', '.preview-disclosure>summary::after',
  '.results-pristine-active .mobile-bottom', '.results-pristine:not(.filters-requested) .filter-panel']) {
  assert(critical.includes(name), 'the standalone shell must retain ' + name);
}
assert(form.includes('.preview-disclosure[open]>summary::after'));
assert(gzipSync(compact).length < gzipSync(mobile).length);
console.log('PASS standalone mobile CSS', { retained, omitted: before.length - retained,
  gzipBefore: gzipSync(mobile).length, gzipAfter: gzipSync(compact).length });
