'use strict';
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Script } = require('node:vm');

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
async function main() {
  const historical = path.resolve(process.argv[2]);
  const work = path.resolve(process.argv[3]);
  execFileSync(process.execPath, [
    path.join(__dirname, 'search3_public_anex_5386_build.cjs'), historical, work
  ], { stdio: 'inherit' });

  const published = path.join(work, 'payload', 'app.js');
  const source = path.join(work, 'source', 'app.js');
  assert.equal(sha(fs.readFileSync(published)), '2d693870da10ab8a26cd7e96e51786cd9783a953ed273eec4abcfc7e27127458');
  assert.equal(sha(fs.readFileSync(source)), 'e3215978ec96cf8f9bf141ef4f15973a896ab1c5755c02616474cd8d767e1d3e');
  execFileSync('git', ['apply', '--whitespace=error', path.join(__dirname, 'search3_public_anex_5423.patch')], {
    cwd: path.dirname(source), stdio: 'inherit'
  });
  const raw = fs.readFileSync(source, 'utf8');
  assert.equal(sha(raw), '7b42b06b7f6d99c3f0dc5a62ef28861dacf25db213eca3bc383fdce40c3550e5');
  const { compile } = require(path.join(historical, 'scripts/build/search3-js/visual-entry.cjs'));
  const app = await compile(raw, { privateFunctions: true });
  new Script(app, { filename: 'app.js' });
  assert.equal(Buffer.byteLength(app), 314627);
  assert.equal(sha(app), '9a6a925df5c14bcdc12b8b027a5a01f955d53a4f412fcfdf5c71110a391fbbef');
  fs.writeFileSync(published, app);
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
