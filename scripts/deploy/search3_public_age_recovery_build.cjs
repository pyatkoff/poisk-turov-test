'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const BASE = 'be5d04ea6580a51e046eeec5d0a2da3b846725c2';
const FILES = {
  'app.js': ['bbce130c7be0c982fdcc092ed3af28050ec391877bff990bb6168133e0ff0efc', 'e1c5735e41affcac3cf2853bacb110e4a0ce7924118801bc1d542ef20d623fb7', 'd6f8396340d6aa098f7808062e928f92ac3014e3f0e02871aeacc467d6509ccb'],
  'styles.css': ['459c7d84e6642d5f274526e236f9397ffdc9d085e0ecf499bb6fba375374b525', '8d137710f2e52c6666096b533c62e88d75e185e096067189e9235be06fe0cfea', '0955f6b634332014e20e968a95846a6a08b4a6495204fcb4cd99d248856c13cf']
};
const hash = value => createHash('sha256').update(value).digest('hex');
async function build() {
  const base = path.resolve(process.argv[2]);
  const work = path.resolve(process.argv[3]);
  const checkout = execFileSync('git', ['-C', base, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  assert.equal(checkout, BASE, 'Incorrect historical source checkout');
  const { compile } = require(path.join(base, 'scripts/build/search3-js/visual-entry.cjs'));
  const { printCSS } = require(path.join(base, 'scripts/build/search3-js/compact-css.cjs'));
  const source = path.join(work, 'source');
  const stage = path.join(work, 'payload');
  fs.mkdirSync(work, { mode: 0o700 });
  fs.mkdirSync(source, { mode: 0o700 });
  fs.mkdirSync(stage, { mode: 0o700 });
  for (const [name, [input, deployed]] of Object.entries(FILES)) {
    const raw = fs.readFileSync(path.join(base, 'v2/visual-search', name));
    assert.equal(hash(raw), input);
    const baseline = name.endsWith('.js') ? await compile(raw.toString('utf8'), { privateFunctions: true }) : printCSS(raw.toString('utf8'));
    assert.equal(hash(baseline), deployed, 'The compiler must reproduce the serving predecessor');
    fs.writeFileSync(path.join(source, name), raw, { flag: 'wx' });
  }
  execFileSync('git', ['apply', '--whitespace=error', path.join(__dirname, 'search3_public_age_recovery.patch')], {
    cwd: source,
    env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(source) }
  });
  for (const [name, [, , expected]] of Object.entries(FILES)) {
    const raw = fs.readFileSync(path.join(source, name), 'utf8');
    const content = name.endsWith('.js') ? await compile(raw, { privateFunctions: true }) : printCSS(raw);
    assert.equal(hash(content), expected);
    fs.writeFileSync(path.join(stage, name), content, { flag: 'wx' });
  }
}
build().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
