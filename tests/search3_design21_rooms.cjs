'use strict';
// Offline reproduction of a price-sorted late room above the original tariff.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const source = path.resolve(__dirname, '../scripts/deploy/design21/candidate/flights.js');

async function check(browser, width, mode) {
  const page = await browser.newPage({viewport:{width,height:720}, serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => route.abort());
  await page.setContent(`<!doctype html><style>
    #modal-body {height:360px; overflow:auto; overflow-anchor:none}
    .hotel-room-section {min-height:360px}
    .room-offer-list {height:120px}
    button {display:block; height:44px}
  </style><dialog open><main id="modal-body"></main></dialog>`);
  await page.addScriptTag({path:source});
  const result = await page.evaluate(async mode => {
    const body = document.getElementById('modal-body');
    const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const room = (key, label) => `<div class="room-offer-list">
      <div class="room-offer-choice" aria-current="${key!=='new'}">
        <button data-action="offer" data-key="${key}">Условия тура</button>
        <button data-action="select-hotel-offer" data-key="${key}" aria-label="${label}">Выбор</button>
      </div></div>`;
    body.innerHTML = `<div style="height:500px"></div><section class="hotel-room-section">
      <div class="hotel-room-cards single-direct-offer">${room('old','A')}</div></section>`;
    const cards = body.querySelector('.hotel-room-cards');
    const section = cards.parentElement;
    const selected = () => cards.querySelector('[aria-current=true] [data-action="select-hotel-offer"]');
    if (mode!=='offscreen') body.scrollTop = 500;
    await frame();
    const before = selected().getBoundingClientRect();
    const y = body.scrollTop;
    if (mode==='filter') cards.dispatchEvent(new Event('change',{bubbles:true}));
    cards.classList.remove('single-direct-offer');
    cards.innerHTML = room('new','B') + room(mode==='removed'?'other':'old',mode==='changed'?'C':'A');
    body.scrollTop = y;
    queueMicrotask(() => {body.scrollTop = y;});
    await frame();
    const delta = selected().getBoundingClientRect().top - before.top;
    const hit = document.elementFromPoint(before.left+10,before.top+20)?.dataset;
    const scroll = body.scrollTop;
    cards.innerHTML = room('new','B') + room('old','A') + room('last','D');
    await frame();
    return {delta, key:hit?.key, action:hit?.action, moved:scroll-y,
      extra:section.style.marginBottom, order:cards.querySelector('button').dataset.key};
  },mode);
  await page.close();
  assert.deepEqual(errors,[]);
  assert.equal(result.extra,'');
  assert.equal(result.order,'new');
  if (mode==='late') {
    assert.ok(Math.abs(result.delta)<=1,JSON.stringify(result));
    assert.equal(result.key,'old');
    assert.equal(result.action,'select-hotel-offer');
  } else assert.equal(result.moved,0,mode);
  console.log('PASS',width,mode);
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  try {
    for (const width of [390,1280]) {
      for (const mode of ['late','changed','removed','filter','offscreen']) await check(browser,width,mode);
    }
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
