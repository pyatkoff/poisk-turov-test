'use strict';
// Offline regression for the grouped room list in the Design 2.1 candidate.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const assets = path.resolve(process.argv[2], 'visual-search');

function row(date, meal, operator, price, action) {
  return `<article class="offer grouped-offer">
    <div class="offer-departure"><strong>${date} · 7 ночей</strong></div>
    <div class="offer-conditions"><p>${meal}</p>
      <p><span class="card-room-label">Номер</span> FAMILY SUITE WITH SEPARATE BEDROOM AND SEA VIEW</p></div>
    <div class="offer-flight-details"><span>${operator}</span></div>
    <div class="offer-price"><strong>${price}</strong>
      <button class="primary" data-action="offer">${action}</button></div>
  </article>`;
}

async function check(browser, width, size, stacked) {
  const desktop = width>760;
  const page = await browser.newPage({viewport:{width,height:844},serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const url = new URL(route.request().url());
    if (url.origin!=='https://rooms.invalid') return route.abort();
    if (/^\/assets\/inter-[a-z-]+\.woff2$/.test(url.pathname)) {
      return route.fulfill({path:path.join(assets,url.pathname)});
    }
    if (url.pathname!=='/') return route.abort();
    return route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="ru" class="${!desktop && size===32?'quality-text-200':''}">
      <meta charset="utf-8"><style>html{font-size:${size}px!important}main{padding-inline:18px}
      @media (min-width:761px) {#all-offers-list{width:min(916px,100vw - 94px)}}</style>
      <main class="offers-dialog">
      <details open class="offer-filter-disclosure"><summary>Уточнить варианты</summary>
        <div class="offer-controls">
          <label>Перелёт<select><option>Любой · 10 туров</option></select></label>
          <label>Номер<select><option>Любой · 10 туров</option>
            <option>FAMILY SUITE WITH SEPARATE BEDROOM AND SEA VIEW · 9 туров</option></select></label>
          <label>Питание<select><option>Завтраки · 9 туров</option></select></label>
        </div>
      </details>
      <div id="all-offers-list">
      ${row('26 дек','Всё включено','A','123&nbsp;100 ₽','Смотреть условия')}
      ${row('27 дек','Завтраки','B','122&nbsp;400 ₽','Смотреть тур')}
      ${row('28 дек','Завтраки','B','8&nbsp;888&nbsp;888 ₽','Выбрать тур')}
      </div></main></html>`});
  });
  await page.goto('https://rooms.invalid/');
  for (const name of ['styles.css','mobile-controls-v1.css','ui.css']) {
    await page.addStyleTag({path:path.join(assets,name)});
  }
  const state = await page.evaluate(async()=>{
    await document.fonts.ready;
    const rect = e=> e.getBoundingClientRect();
    const fields = [...document.querySelectorAll('select')];
    const prices = [...document.querySelectorAll('.offer-price')].map(el=>{
      const amount = el.querySelector('strong'), button = el.querySelector('button');
      const range = document.createRange();
      range.selectNodeContents(amount);
      const a = rect(amount), b = rect(button);
      const row = el.closest('.grouped-offer');
      return {lines:range.getClientRects().length, stacked:b.top>=a.bottom,
        right:range.getBoundingClientRect().right, inside:a.right<=rect(row).right,
        room:rect(row.querySelector('.offer-conditions')).width,
        spills:[row,...row.querySelectorAll('div,p')].some(e=>e.scrollWidth>e.clientWidth+1),
        height:b.height, overlap:a.right>b.left && a.bottom>b.top,
        overflow:Math.max(...[el,button,amount].map(e=>e.scrollWidth-e.clientWidth))};
    });
    const context = document.createElement('canvas').getContext('2d');
    const fits = fields.map(field=>{
      const style = getComputedStyle(field);
      context.font = style.font;
      const width = context.measureText(field.selectedOptions[0].textContent).width;
      const padding = parseFloat(style.paddingLeft)+parseFloat(style.paddingRight);
      return width+padding+20 <= field.clientWidth;
    });
    return {prices, fits, widths:fields.map(e=>e.clientWidth),
      single:rect(fields[0]).bottom<=rect(fields[1]).top};
  });
  assert.equal(state.prices.length,3);
  for (const price of state.prices) {
    assert.equal(price.lines,1,JSON.stringify({width,size,price}));
    assert.ok(!price.overlap && price.overflow<=1 && price.height>=44,JSON.stringify(price));
  }
  assert.equal(state.prices[0].stacked,stacked);
  if (desktop) {
    for (const price of state.prices) {
      assert.ok(price.inside && !price.spills,JSON.stringify({width,size,price}));
      assert.ok(Math.abs(price.right-state.prices[0].right)<1);
      assert.ok(price.room>=size*10,'room name squeezed beside the price');
    }
  } else {
    assert.deepEqual(state.fits,[true,true,true],JSON.stringify(state.widths));
  }
  if (width<=390) assert.ok(state.single);
  if (!desktop && width>=430) assert.ok(!state.single);
  // In the hotel sheet, the meal and the caption share one details action.
  // Keep both separate from the adjacent price check, including long meals.
  const tariff = await page.evaluate(() => {
    document.querySelector('main').outerHTML = `<main id="modal"><article class="hotel-room-card">
      <div class="room-offer-choice">
        <div class="room-offer-conditions">
          <button class="room-tariff-details text-button" data-action="offer">
            <strong class="room-offer-meal">Ультра всё включено</strong><span aria-hidden="true">›</span>
          </button>
        </div>
        <div class="hotel-room-price">
          <button class="primary" data-action="select-hotel-offer">Проверить цену</button>
        </div>
      </div></article></main>`;
    const button = document.querySelector('.room-tariff-details');
    const cue = button.querySelector('span');
    const box = button.getBoundingClientRect();
    const line = cue.getBoundingClientRect();
    const price = document.querySelector('.hotel-room-price').getBoundingClientRect();
    return {
      label:getComputedStyle(cue,'::before').content,
      fits:cue.scrollWidth<=cue.clientWidth+1 && button.scrollWidth<=button.clientWidth+1,
      inside:line.top>=box.top && line.bottom<=box.bottom && line.height>0,
      distinct:box.right<=price.left || box.bottom<=price.top,
      hit:box.height>=44 && box.width>=Math.min(144,button.parentElement.clientWidth)-1
    };
  });
  assert.match(tariff.label,/Условия тура/);
  assert.ok(tariff.fits && tariff.inside && tariff.distinct && tariff.hit,
    JSON.stringify({width,size,tariff}));
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS room prices and filters',width,size);
}

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM||undefined});
  try {
    for (const sample of [[320,20,true],[320,16,true],[360,20,true],[390,16,false],
      [390,20,true],[430,20,false],[760,16,false],[390,32,true],[430,32,true],[320,32,true]]) await check(browser,...sample);
    // Enlarge the actual root font independently of the QA class.
    for (const [width,size] of [[761,32],[900,24],[1024,20],[1100,28],[1101,20],
      [1280,16],[1280,32],[1440,32]]) await check(browser,width,size,true);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
