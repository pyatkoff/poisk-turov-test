'use strict';
// node tests/search3-result-dates-css.cjs [compiled/v2]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { compactHomeCSS } = require('../scripts/build/search3-js/compact-css.cjs');
const dir = path.join(__dirname, '../v2/visual-search');
const template = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const occurrences = template.match(/<[^>]*\bresult-dates\b[^>]*>/g);
assert.equal(occurrences?.length, 1, 'review the result calendar projection if another control uses this class');
assert(occurrences[0].includes('id="price-calendar"'));

const stamp = '/* Search3 home ' + '0'.repeat(64) + ' */\n';
const result = '.result-dates .calendar-minimum{font-size:14px}';
const picker = '.dates-dialog .calendar-minimum{font-size:14px}';
const rest = '.calendar-minimum:not(.result-dates),.result-dates + .calendar-units{display:block}';
const media = text => '@media(max-width:760px){' + text + '}';
const source = media(result + picker) + media(result) + rest;
assert.equal(compactHomeCSS(source), source);
assert.equal(compactHomeCSS(stamp + source), stamp + media(picker) + rest);
if (process.argv[2]) {
  const read = file => fs.readFileSync(path.resolve(process.argv[2], 'visual-search', file), 'utf8');
  assert(read('mobile-controls-v1.css').includes('.result-dates .calendar-minimum'));
  assert(read('home-form-v1.css').includes('.calendar-minimum'));
  for (const file of ['home-form-v1.js', 'search-form-v1.js', 'home-mobile-v1.css', 'entry-styles-v1.css'])
    assert(!read(file).includes('result-dates'), file + ': review the form calendar projection');
}
console.log('PASS result calendar CSS stays on results, picker styles remain available');
