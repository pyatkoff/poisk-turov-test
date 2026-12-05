'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Script } = require('node:vm');

const BASE = 'be5d04ea6580a51e046eeec5d0a2da3b846725c2';
const PINS = {
  'data.js': {
    options: { privateFunctions: true, preserveFunctions: ['andromedaPoint', 'normalizeAndromedaQuote'] },
    before: 'd52436403c6a6adaf5bf05307acd151bb56081b46d10c97ca5269c0dc54149f7',
    source: 'b085a9663d9cf8069114ae45830cdc2fb0254108044899a7f2980278d67bd6b7',
    after: '79c43db04e825214e1c8269a88b85332a6ba026b90df0a533ec40e85c870d2dc',
    bytes: 134760
  },
  'messenger-context-v1.js': {
    options: {},
    before: 'b1dfc1bf90acbf46fee5e4a281ad00b812612823de53317cf841e5703c8a112b',
    source: '61c3fd1501398675b38dd6841b17c9b06e99184567eace33e6c9b472bb5f5e1c',
    after: 'd6132b778d892676d43e5d499f0cd3a5d92490258c576c47a3485f1ada6bcd2f',
    bytes: 11427
  }
};
const sha = value => createHash('sha256').update(value).digest('hex');

async function build() {
  const checkout = path.resolve(process.argv[2]);
  const output = path.resolve(process.argv[3]);
  const source = path.join(output, 'source');
  const payload = path.join(output, 'payload');
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' });
  assert.equal(git('rev-parse', 'HEAD').trim(), BASE);
  const { compile } = require(path.join(checkout, 'scripts/build/search3-js/visual-entry.cjs'));
  for (const dir of [output, source, payload]) fs.mkdirSync(dir, { mode: 0o700 });

  for (const [name, pin] of Object.entries(PINS)) {
    const raw = git('show', `HEAD:v2/prototype-search/${name}`);
    assert.equal(sha(await compile(raw, pin.options)), pin.before, `Published predecessor for ${name}`);
    fs.writeFileSync(path.join(source, name), raw, { flag: 'wx' });
  }
  execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--whitespace=error', path.join(__dirname, 'search3_public_anex_contact_5398.patch')], {
    cwd: source, env: { ...process.env, GIT_CEILING_DIRECTORIES: output }
  });

  for (const [name, pin] of Object.entries(PINS)) {
    const raw = fs.readFileSync(path.join(source, name), 'utf8');
    assert.equal(sha(raw), pin.source);
    const compiled = await compile(raw, pin.options);
    new Script(compiled, { filename: name });
    assert.equal(Buffer.byteLength(compiled), pin.bytes);
    assert.equal(sha(compiled), pin.after);
    fs.writeFileSync(path.join(payload, name), compiled, { flag: 'wx' });
  }
}

build().catch(error => { console.error(error); process.exitCode = 1; });
