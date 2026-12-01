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
    path.join(__dirname, 'search3_public_age_recovery_build.cjs'), historical, work
  ], { stdio: 'inherit' });

  const published = path.join(work, 'payload', 'app.js');
  const source = path.join(work, 'source', 'app.js');
  assert.equal(sha(fs.readFileSync(published)), 'd6f8396340d6aa098f7808062e928f92ac3014e3f0e02871aeacc467d6509ccb');
  assert.equal(sha(fs.readFileSync(source)), '9106b6eebea772b88ae5b5bf2faa8ff4c31aa6195bb0ab2fe5b56e58cfd8f2ab');
  execFileSync('git', ['apply', '--whitespace=error', path.join(__dirname, 'search3_public_anex_5386.patch')], {
    cwd: path.dirname(source), stdio: 'inherit'
  });
  const raw = fs.readFileSync(source, 'utf8');
  assert.equal(sha(raw), 'e3215978ec96cf8f9bf141ef4f15973a896ab1c5755c02616474cd8d767e1d3e');
  const { compile } = require(path.join(historical, 'scripts/build/search3-js/visual-entry.cjs'));
  const app = await compile(raw, { privateFunctions: true });
  new Script(app, { filename: 'app.js' });
  assert.equal(Buffer.byteLength(app), 313890);
  assert.equal(sha(app), '2d693870da10ab8a26cd7e96e51786cd9783a953ed273eec4abcfc7e27127458');
  fs.writeFileSync(published, app);
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
