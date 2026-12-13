'use strict';
// A mouse press spans a supplier refresh. A synthetic click would mask
// the original regression, so inspect the browser's own trusted events.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const assets = path.resolve(__dirname, '../scripts/deploy/design21/candidate');

async function check(page, mode) {
  await page.evaluate(() => {
    const cards = document.querySelector('.hotel-room-cards');
    const row = (key, total, meal, active, disabled=false) =>
      `<article class="hotel-room-card"><div class="room-offer-list">
        <div class="room-offer-choice" data-offer-key="${key}" aria-current="${active}">
          <button data-key="${key}" data-action="offer" ${disabled?'disabled':''}>Условия тура</button>
          <span class="room-choice-selected"></span><span>${meal}</span>
          <div class="hotel-room-price">${total}<button data-key="${key}" data-action="select-hotel-offer">Выбор</button></div>
        </div></div></article>`;
    window.render = (change, count) => {
      const selected = row(change==='key'?'other':'old',change==='price'?101:100,
        change==='meal'?'BB':'AI',change!=='selection',change==='disabled');
      const neighbours = Array.from({length:count},(_,i)=>row('new'+i,90+i,'BB',false));
      const html = neighbours.join('') + (change==='remove'?'':selected) +
        (change==='duplicate'?row('old',100,'AI',false):'') + row('last',110,'BB',false);
      renderRoomCards(cards,html);
      for (const article of cards.children) {
        const button = article.querySelector('.hotel-room-price button');
        if (button) article.querySelector('.room-choice-selected').append(button);
      }
    };
    cards.innerHTML = '';
    window.actions = [];
    window.render('',1);
    document.getElementById('modal-body').scrollTop = 180;
    window.original = cards.querySelector('button[data-key="old"]');
  });
  const frame = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await frame();
  const point = await page.evaluate(() => {
    const r = original.getBoundingClientRect();
    return {x:r.left+20,y:r.top+20};
  });
  await page.mouse.move(point.x,point.y);
  await page.mouse.down();
  await page.evaluate(mode=>render(mode,mode==='withdraw'?0:2),mode);
  await frame();
  if (mode==='twice') {
    await page.evaluate(()=>render('',1));
    await frame();
  }
  if (mode==='leave') await page.mouse.move(point.x,point.y+90);
  await page.mouse.up();
  const result = await page.evaluate(()=>({actions, connected:original.isConnected,
    keys:[...document.querySelectorAll('[data-offer-key]')].map(e=>e.dataset.offerKey),
    count:document.querySelectorAll('.hotel-room-card').length}));
  const kept = ['insert','withdraw','twice','leave'].includes(mode);
  assert.equal(result.connected,kept,mode);
  assert.deepEqual(result.actions,kept && mode!=='leave'?[['old',true,true]]:[],mode);
  assert.equal(result.count,({withdraw:2,twice:3,duplicate:5,remove:3})[mode] || 4);
  if (kept) {
    const above = mode==='withdraw'?[]:mode==='twice'?['new0']:['new0','new1'];
    assert.deepEqual(result.keys,[...above,'old','last'],mode);
  }
  console.log('PASS',mode);
}
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:720},serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>r.abort());
    await page.setContent(`<!doctype html><style>
      #modal-body {height:400px; overflow:auto; overflow-anchor:none}
      article {height:90px}button {height:40px;width:140px}
    </style><dialog open><main id="modal-body"><div style="height:180px"></div><div class="hotel-room-section" style="min-height:400px">
      <div class="hotel-room-cards"></div></div></main></dialog>`);
    for (const name of ['room-press.js','flights.js'])
      await page.addScriptTag({path:path.join(assets,name)});
    await page.evaluate(()=>document.addEventListener('click',event=>{
      const button = event.target.closest('[data-action="offer"]');
      if (button) actions.push([button.dataset.key,event.isTrusted,button===original]);
    }));
    for (const mode of ['insert','withdraw','twice','leave','price','meal','key','selection','disabled','duplicate','remove'])
      await check(page,mode);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
