'use strict';
// Isolate the min-content width of the expansion action from supplier data.
// Use the bundle created with local_candidate=True. No backend is required.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const assets = path.resolve(process.argv[2],'visual-search');
const room = 'FAMILY_SEAVIEW_INTERCONNECTING_ROOMS_WITH_BALCONY';
const action = 'Ещё варианты: '+room+', Завтраки (5)';

// Enlarging the root font alone does not activate the QA layout. Check
// individual text fragments since they can collide without a scrollbar.
async function checkSteps(page) {
  for (const width of [320,359,360,390,430,540,760,761,1280]) {
    await page.setViewportSize({width,height:844});
    for (const size of [16,22,26,32]) {
      const state = await page.evaluate(size=>{
        document.documentElement.style.setProperty('font-size',size+'px','important');
        const fits = (node,box)=>{
          const range = document.createRange();
          range.selectNodeContents(node);
          const lines = [...range.getClientRects()];
          return lines.length>0 && lines.every(r=>r.width>0 && r.height>0 &&
            r.left>=box.left-.5 && r.right<=box.right+.5 &&
            r.top>=box.top-.5 && r.bottom<=box.bottom+.5);
        };
        const steps = [...document.querySelectorAll('.selection-steps > li')];
        return {
          count:steps.length,
          fits:steps.every(li=>fits(li.lastChild,li.getBoundingClientRect()) &&
            fits(li.firstElementChild,li.firstElementChild.getBoundingClientRect())),
          rows:new Set(steps.map(li=>li.getBoundingClientRect().top)).size
        };
      },size);
      assert.ok(state.count===3 && state.fits,JSON.stringify({width,size,state}));
      if (size===16) assert.equal(state.rows,1);
    }
  }
}

async function check(browser, width, size) {
  const page = await browser.newPage({viewport:{width,height:844},serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.abort());
  await page.setContent(`<!doctype html><html lang="ru" class="${size===32?'quality-text-200':''}">
    <meta charset="utf-8"><style>html{font-size:${size}px!important}
    #modal-body{padding-inline:18px;max-height:600px;overflow:auto}</style>
    <div class="offers-dialog"><main id="modal-body">
    <ol class="selection-steps" aria-label="Этапы выбора тура">
      <li class="current" aria-current="step"><span aria-hidden="true">1</span>Номер и питание</li>
      <li><span aria-hidden="true">2</span>Перелёт</li><li><span aria-hidden="true">3</span>Заявка</li></ol>
    <div class="offer-list-context">Два туриста</div>
    <details class="offer-filter-disclosure" open><summary>Уточнить варианты</summary>
      <div class="offer-controls">
        <label hidden>Дата вылета<select id="offer-departure"></select></label>
        <label>Перелёт<select><option>Любой · 9 туров</option></select></label>
        <label>Номер<select id="offer-room"><option>${room} · 9 туров</option></select></label>
        <label>Питание<select><option>Завтраки · 9 туров</option></select></label>
      </div>
    </details>
    <div id="offer-local-selected" class="offer-local-selected">
      <button class="active-filter"><span>Номер: ${room}</span></button>
    </div>
    <div class="offer-list-toolbar"><span id="offer-count">9 туров</span></div>
    <div id="all-offers-list">
      <article class="offer grouped-offer"><div class="offer-price"><strong>121&nbsp;000 ₽</strong>
        <button class="primary" data-action="offer">Смотреть условия</button></div></article>
      <button class="text-button group-more" data-action="group-more">${action}
        <svg width="16" height="16" aria-hidden="true"></svg></button>
    </div></main></div></html>`);
  for (const css of ['styles.css','mobile-controls-v1.css','ui.css']) {
    await page.addStyleTag({path:path.join(assets,css)});
  }
  const measure = ()=>page.evaluate(()=>{
    const find = s=>document.querySelector(s);
    const rect = s=>find(s).getBoundingClientRect();
    const body = find('#modal-body');
    const more = rect('.group-more');
    const steps = rect('.selection-steps');
    return {
      overflow:body.scrollWidth-body.clientWidth,
      inner:find('.group-more').scrollWidth-find('.group-more').clientWidth,
      amountInBounds:rect('.offer-price button').right <= rect('#modal-body').right,
      target:more.height, icon:rect('.group-more svg').width,
      steps:steps.width, list:rect('#all-offers-list').width,
      hidden:rect('#offer-departure').height,
      below:rect('#offer-local-selected').top-rect('.offer-controls').bottom,
      toolbar:rect('.offer-list-toolbar').top-rect('#offer-local-selected').bottom
    };
  });
  const opened = await measure();
  await page.locator('summary').click();
  const closed = await measure();
  for (const state of [opened,closed]) {
    assert.ok(state.overflow<=1 && state.inner<=1 && state.amountInBounds,JSON.stringify({width,size,state}));
    assert.ok(state.target>=44 && state.icon>0);
    assert.equal(state.hidden,0);
    if (width<=760 && size!==32) assert.ok(Math.abs(state.steps-state.list)<1);
  }
  if (size===32) {
    assert.ok(opened.below>=12 && opened.toolbar>=12,JSON.stringify(opened));
  } else if (width<=760) {
    assert.ok(opened.below>=0 && opened.below<=10 && opened.toolbar>=0,JSON.stringify(opened));
  }
  await page.getByRole('button',{name:action}).click();
  assert.equal(await page.locator('#offer-room').inputValue(),room+' · 9 туров');
  if (width===390 && size===16) await checkSteps(page);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS more',width,size);
}
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM||undefined});
  try {
    for (const sample of [[320,20],[320,16],[359,20],[360,20],[390,16],[430,20],
      [760,16],[761,16],[1280,16],[1440,16],[320,32]]) await check(browser,...sample);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
