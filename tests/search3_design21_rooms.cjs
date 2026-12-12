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
      <div class="room-offer-choice" aria-current="${key==='old'||key==='other'}">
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
    const steps = [];
    if (mode==='late') {
      const first = room('new','B') + room('old','A');
      const second = room('cheaper','C') + first;
      // The previous extra range is still needed if the supplier repeats
      // its first batch. A third offer can arrive before or after the anchor.
      for (const batch of [first, second, second + room('last','D')]) {
        const previous = body.scrollTop;
        cards.innerHTML = batch;
        queueMicrotask(() => {body.scrollTop = previous;});
        await frame();
        const target = document.elementFromPoint(before.left+10,before.top+20);
        steps.push({delta:selected().getBoundingClientRect().top-before.top,
          key:target?.dataset.key, first:cards.querySelector('button').dataset.key});
      }
      // A real scroll can occur between the last capture and the next
      // supplier update. Preserve that motion, even before the scroll event.
      body.scrollTop -= 50;
      cards.innerHTML = room('lowest','E') + second + room('last','D');
      await frame();
      steps.push({delta:selected().getBoundingClientRect().top-before.top,
        key:document.elementFromPoint(before.left+10,before.top+70)?.dataset.key,
        first:cards.querySelector('button').dataset.key});
    }
    if (mode==='withdraw') {
      // Keep the last room while the cheaper one is withdrawn. At the
      // bottom Chromium already compensates some or all of the lost height.
      const first = room('new','B') + room('old','A');
      // At 210 only the details action is still visible.
      for (const distance of [0, 45, 140, 210]) {
        cards.innerHTML = room('cheaper','C') + first + room('last','D');
        await frame();
        body.scrollTop = body.scrollHeight - body.clientHeight - distance;
        await frame();
        const top = selected().getBoundingClientRect().top;
        const previous = body.scrollTop;
        cards.innerHTML = first + room('last','D');
        queueMicrotask(() => {body.scrollTop = previous;});
        await frame();
        steps.push({delta:selected().getBoundingClientRect().top-top,
          moved:previous-body.scrollTop});
      }
    }
    cards.dispatchEvent(new Event('change',{bubbles:true}));
    return {delta, key:hit?.key, action:hit?.action, moved:scroll-y,
      extra:section.style.marginBottom, steps};
  },mode);
  await page.close();
  assert.deepEqual(errors,[]);
  assert.equal(result.extra,'');
  if (mode==='late') {
    assert.ok(Math.abs(result.delta)<=1,JSON.stringify(result));
    assert.equal(result.key,'old');
    assert.equal(result.action,'select-hotel-offer');
    assert.deepEqual(result.steps.map(s=>s.first),['new','cheaper','cheaper','lowest']);
    for (const [index,step] of result.steps.entries()) {
      assert.equal(step.key,'old');
      assert.ok(Math.abs(step.delta-(index===3?50:0))<=1,JSON.stringify(result.steps));
    }
  } else if (mode==='withdraw') {
    assert.deepEqual(result.steps, Array(4).fill({delta:0,moved:120}));
  } else assert.equal(result.moved,0,mode);
  console.log('PASS',width,mode);
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  try {
    for (const width of [390,1280]) {
      for (const mode of ['late','withdraw','changed','removed','filter','offscreen']) await check(browser,width,mode);
    }
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
