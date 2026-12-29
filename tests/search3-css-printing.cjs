'use strict';
const assert = require('node:assert/strict');
const css = require('../scripts/build/search3-js/node_modules/css-tree');
const { compactCSS, printCSS, parsed, groupAdjacentMedia, compactFormDeclarations } = require('../scripts/build/search3-js/compact-css.cjs');

function fragments(code) {
  const result = [];
  css.walk(css.parse(code, { positions: true }), node => {
    const key = node.type === 'Declaration' ? 'value' :
      node.type === 'Rule' || node.type === 'Atrule' ? 'prelude' : null;
    if (key && node[key] && node[key].loc) {
      const { start, end } = node[key].loc;
      result.push([node.type, code.slice(start.offset, end.offset)]);
    }
  });
  return result;
}

const cases = [
  '@media (max-width: 999px) {\n body.a {\n & .card, & .other { color: red !important; }\n }\n}',
  '.a { --tokens: red/**/blue; width: calc(100% - 2px); content: "/* literal */"; }',
  '.a { width: calc(1px/**/+/**/2px); color: red; color: color(display-p3 1 0 0); }',
  '.\\31\n  x { content: "a\\\n  b"; --spacing: first  second; }',
  '/*! license */\n.a { color: #AABBCC; margin: 0px  0px; }',
  '@supports selector(:is(.a, .b)) { .a:is(.x, .y) { display: grid; } }'
];
for (const source of cases) {
  const output = printCSS(source);
  assert.deepEqual(parsed(output), parsed(source));
  assert.deepEqual(fragments(output), fragments(source), 'selectors, conditions and values retain exact source bytes');
  assert.equal(printCSS(output), output);
}
for (const note of ['/* Copyright owner */', '/* @license MIT */', '/*# sourceMappingURL=source.css.map */']) {
  const source = `.a { color: red; }\n${note}\n`;
  assert.equal(compactCSS(source), source, 'preserve protected comments in place');
}
for (const value of ['red/**/blue', '1/**/px', 'var(--x)/**/var(--y)']) {
  const source = `.a { --tokens: ${value}; color: #AABBCC; }\n`;
  assert.equal(compactCSS(source), source, 'preserve raw CSS token boundaries');
}
assert.notDeepEqual(parsed('.a .b{color:red}'), parsed('.a.b{color:red}'));
assert.notDeepEqual(parsed('.a{color:red!important}'), parsed('.a{color:red}'));
assert.throws(() => compactCSS('.a{ color }'), /Colon is expected/);
const nested = compactCSS('@media (max-width: 999px) { .a { & .b { color: #AABBCC !important; margin: 0px 0px; } } }');
assert.match(nested, /\.a\{& \.b\{/);
assert.match(nested, /!important/);
assert.match(nested, /#abc/);
assert.equal(compactCSS(nested), nested);
// Selector nesting paths preserve specificity; recording conditions separately
// proves that moving a declaration-free root across @media changes neither.
function cascadeStream(code) {
  const result = [];
  function visit(node, selectors = [], conditions = []) {
    if (node.type === 'Rule') selectors = selectors.concat(css.generate(node.prelude));
    if (node.type === 'Atrule') conditions = conditions.concat(node.name + ':' + (node.prelude ? css.generate(node.prelude) : ''));
    if (node.type === 'Declaration') result.push([selectors, conditions, css.generate(node)]);
    if (node.children) node.children.forEach(child => visit(child, selectors, conditions));
    if (node.block) visit(node.block, selectors, conditions);
  }
  visit(css.parse(code));
  return result;
}
// Only fixed Search3 fields may use a witness with a stronger #search-form
// prefix. Check their ownership against the original template and the
// scripts and page fragments that can introduce additional controls.
const fs = require('node:fs'), path = require('node:path');
const directory = path.resolve(__dirname, '../v2/visual-search');
const controls = new Set(['search-field', 'search-primary', 'search-secondary', 'search-actions', 'search-submit',
  'search-edit-note', 'field-label', 'field-control', 'quick-stars', 'quick-field', 'quick-category']);
const template = fs.readFileSync(path.join(directory, 'index.html'), 'utf8');
const form = template.match(/<form id="search-form"[^>]*>[\s\S]*?<\/form>/g);
assert.equal(form.length, 1);
function classes(text) {
  return [...text.matchAll(/\bclass\s*=\s*(["'])(.*?)\1/gs)].flatMap(match => match[2].split(/\s+/));
}
for (const name of controls) assert(classes(form[0]).includes(name), name + ' missing from the static form');
const otherSources = [...fs.readdirSync(directory).filter(name => /\.(js|php)$/.test(name)),
  '../home-v1.php', '../site-header-v2.php', '../site-footer-v1.php'];
for (const source of [template.replace(form[0], ''), ...otherSources.map(file => fs.readFileSync(path.join(directory, file), 'utf8'))]) {
  for (const name of classes(source)) assert(!controls.has(name), name + ' used outside the static form');
  for (const [, name] of source.matchAll(/(?:classList\.(?:add|toggle)\(|className\s*=\s*)['"]([\w-]+)['"]/g))
    assert(!controls.has(name), name + ' now has a dynamic owner');
}

// Audit the actual visual sheet by walking both declaration streams backwards.
// Each omission must have a witness later in the *retained* stream, with
// equivalent form scope, matching property, priority and the same conditions or
// no conditions. A replacement must either be identical or both syntactically valid and a simple literal.
const visual = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../v2/visual-search/styles.css'), 'utf8');
const before = cascadeStream(visual).reverse();
const after = cascadeStream(compactFormDeclarations(printCSS(visual))).reverse();
const later = new Map();
let retained = 0;
for (const entry of before) {
  const [selectors, conditions, declaration] = entry;
  const property = declaration.split(':', 1)[0];
  const key = JSON.stringify([selectors, conditions, property, declaration.endsWith('!important')]);
  if (JSON.stringify(entry) === JSON.stringify(after[retained])) {
    if (!later.has(key)) later.set(key, new Set());
    later.get(key).add(declaration);
    retained++;
    continue;
  }
  assert(!property.startsWith('--') && conditions.every(condition => condition.startsWith('media:')));
  const unconditional = JSON.stringify([selectors, [], property, declaration.endsWith('!important')]);
  const witnesses = [...later.get(key) || [], ...later.get(unconditional) || []];
  if (selectors.length === 1 && controls.has(selectors[0].split(' ')[0].slice(1)) && selectors[0].startsWith('.')) {
    for (const media of [conditions, []]) {
      const scoped = JSON.stringify([['#search-form ' + selectors[0]], media, property, declaration.endsWith('!important')]);
      witnesses.push(...later.get(scoped) || []);
    }
  }
  assert(witnesses.some(candidate => {
    if (candidate === declaration) return true;
    const node = css.parse(candidate, { context: 'declaration' });
    if (!css.lexer.matchDeclaration(node).matched) return false;
    const value = css.generate(node.value);
    if (/^(?:transparent|#[a-f0-9]{3}(?:[a-f0-9]{3})?|(?:0|[0-9.]+px)(?: (?:0|[0-9.]+px)){0,3})$/i.test(value)) return true;
    // Independent grammar check above plus an explicit set of simple layout
    // values. No fallbacks may be dropped on the strength of var() or env().
    if (/^(?:background:none|white-space:normal|(?:grid-column|margin-left|width):auto)$/.test(property + ':' + value)) return true;
    if (property === 'font-family') return value === 'Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
    if (property === 'grid-template-columns')
      return value === 'repeat(2,minmax(0,1fr))' ||
        value.split(' ').every(v => /^(?:[.0-9]+(?:fr|px)|minmax\(0,1fr\))$/.test(v));
    return /^(?:display:(?:block|flex|grid)|align-items:(?:stretch|center)|justify-content:center|line-height:[0-9.]+|letter-spacing:-?[0-9.]+(?:em|px)|font-size:[0-9.]+rem)$/
      .test(property + ':' + value);
  }), 'no safe replacement for ' + JSON.stringify(entry));
}
assert.equal(retained, after.length, 'all remaining declarations keep their order and selector context');
assert(retained < before.length, 'the full visual sheet should benefit from cascade reduction');

const grouped = '.a{& .x{color:red}}@media(width>900px){.a{& .y,& .z{color:blue}}}.a{& .x{color:green}}';
assert.equal(groupAdjacentMedia(grouped), '.a{& .x{color:red}@media(width>900px){& .y,& .z{color:blue}}& .x{color:green}}');
assert.deepEqual(cascadeStream(groupAdjacentMedia(grouped)), cascadeStream(grouped));
assert.equal(groupAdjacentMedia(groupAdjacentMedia(grouped)), groupAdjacentMedia(grouped));
for (const source of [
  '.a{color:red}@media(width>900px){.a{& .x{color:blue}}}',
  '.a,.b{& .x{color:red}}@media(width>900px){.a,.b{& .y{color:blue}}}',
  '.a{& .x{color:red}}@media(width>900px){.a{& .y{color:blue}}.b{color:red}}',
  '.a{& .x{color:red}}@supports(display:grid){.a{& .y{color:blue}}}',
  '.a{& .x{color:red}}.b{& .y{color:blue}}',
  '.a{& .x{color:red}}/*! keep position */.a{& .y{color:blue}}',
  '.a{& .x{color:red}}@media(width>900px){/*! keep media position */.a{& .y{color:blue}}}',
  '.a{& .x{color:red}}@media(width>900px){.a{& .y{color:blue}}/*! keep trailing position */}',
  '.a{& .x{color:red}}@media(width>900px){.a/*! keep root header */{& .y{color:blue}}}'
]) assert.equal(groupAdjacentMedia(source), source, 'unsafe or nonadjacent root structures stay exact');
assert.throws(() => groupAdjacentMedia('.a{.x{color:red}}'), /Identifier is expected/,
  'unsupported implicit nesting fails closed');
module.exports = { cascadeStream };
console.log('PASS: CSS printing preserves exact selectors/conditions/values, nesting, priority and protected notes');
