'use strict';
// Offline DOM controls for the Design 2.1 candidate. No supplier data or network.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '../scripts/deploy/design21');

async function check(browser, width, height) {
  const page = await browser.newPage({viewport:{width,height}, serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => route.abort());
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    #modal-body {height:350px;overflow:auto;overflow-anchor:none}
    .anex-pair-option {display:block;min-height:110px}
    .room-offer-choice {padding:8px}
    #modal-footer {display:flex;gap:10px}
    .anex-application-price {display:grid;grid-template-columns:1.3fr 1fr;min-width:0}
    .anex-application-listing {grid-column:2;grid-row:1 / span 2}
    .anex-application-listing strong {display:block}
  </style><main id="modal-body"></main>`);
  for (const file of ['flights.css', 'candidate/ui.css']) await page.addStyleTag({path:path.join(root,file)});
  await page.addScriptTag({path:path.join(root,'candidate/flights.js')});
  const result = await page.evaluate(async () => {
    const body = document.querySelector('#modal-body');
    const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));
    const selected = () => body.querySelector('input:checked');
    const filter = () => body.querySelector('.at21-find select');
    const ids = Array.from({length:10}, (_,i) => i+1);
    const render = order => {
      body.innerHTML = '<div class="anex-package-options">' + order.map(id =>
        `<label class="anex-pair-option">
          <input type="radio" name="anex-package-choice" value="${id}" ${id===6?'checked':''}>
          <div class="anex-package-leg"><div class="flight-option-leg">${id%2?'Jet':'Sky'} · SU 10${id} · 10:00 · 14:25 · SVO · AYT</div></div>
        </label>`).join('') + '</div><div style="height:600px"></div>';
    };
    // The pinned dialog restores the pair's row, before the observer runs.
    const position = () => selected().closest('label').getBoundingClientRect().top;
    const restore = async order => {
      const previous = position();
      render(order);
      selected().focus({preventScroll:true});
      body.scrollTop += position() - previous;
      await frame();
      return {delta:position()-previous, choice:selected().value, filter:filter().value,
        focused:selected()===document.activeElement};
    };
    render(ids);
    await frame();
    filter().value='sky-10:00';
    filter().dispatchEvent(new Event('change'));
    selected().scrollIntoView({block:'center'});
    const pending = await restore(ids);
    const reordered = await restore([3,1,2,4,5,6,7,8,9,10]);
    render(ids.slice(0,5));
    await frame();
    render(ids);
    await frame();
    const reset = filter().value;
    const row = price => `<div class="room-offer-choice"><div class="hotel-room-price">
      <strong>${price} ₽</strong><button aria-label="Подробности тура: Номер, ${price} ₽">Выбрать</button>
    </div></div>`;
    body.innerHTML = '<div style="height:500px"></div><div class="room-offer-list">'+
      row(50000)+row(51000)+'</div><div style="height:600px"></div>';
    body.scrollTop=420;
    const button=body.querySelector('button');
    button.focus({preventScroll:true});
    const top=button.getBoundingClientRect().top;
    await frame();
    const roomDelta=button.getBoundingClientRect().top-top;
    const note=!!body.querySelector('.at21-compare');
    document.body.className='application-dialog';
    document.body.insertAdjacentHTML('beforeend',`<footer id="modal-footer">
      <div class="footer-total anex-application-price"><span>Подтверждённая цена за всех</span>
      <strong>135 678,9 ₽</strong><div class="anex-application-listing">
      <span>Предварительная цена в выдаче</span><strong>121 000 ₽</strong></div></div>
      <button class="primary">Проверить заявку</button></footer>`);
    const sums = [...document.querySelectorAll('footer strong')].map(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getClientRects().length;
    });
    return {pending,reordered,reset,roomDelta,note,sums};
  });
  assert.deepEqual(errors,[]);
  for (const state of [result.pending,result.reordered]) {
    assert.ok(Math.abs(state.delta)<=1,JSON.stringify(state));
    assert.equal(state.filter,'sky-10:00');
    assert.equal(state.choice,'6');
    assert.ok(state.focused);
  }
  assert.equal(result.reset,'');
  assert.ok(result.note && Math.abs(result.roomDelta)<=1);
  assert.deepEqual(result.sums,[1,1]);
  console.log('PASS',width,height,result);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  try {
    for (const size of [[390,844],[430,932],[1280,720],[1440,900]]) await check(browser,...size);
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
