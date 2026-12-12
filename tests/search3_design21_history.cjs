'use strict';
// A same-document Back / Forward with a host that owns all radio state.
// This deliberately registers the host popstate listener before the candidate.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '../scripts/deploy/design21');

async function check(browser, width, height) {
  const page = await browser.newPage({viewport:{width,height}, serviceWorkers:'block'});
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', r => r.request().isNavigationRequest()
    ? r.fulfill({contentType:'text/html',body:`<!doctype html><meta charset="utf-8">
      <style>#modal-body{height:380px;overflow:auto;overflow-anchor:none}
      .anex-pair-option{display:block;min-height:140px}</style>
      <dialog><button data-action="close-modal">Закрыть</button><main id="modal-body"></main></dialog>`})
    : r.abort());
  await page.goto('https://history.invalid/');
  await page.addStyleTag({path:path.join(root,'flights.css')});
  await page.evaluate(() => {
    const dialog = document.querySelector('dialog');
    const body = document.querySelector('main');
    const route = 'anytour.prototype.v18.ui.v1';
    window.changes = 0;
    window.fixture = {key:'same',choice:40,changed:false,broken:false};
    document.addEventListener('change', e => { if (e.target.type==='radio') window.changes++; });
    window.showList = () => {
      const {key,choice,changed,broken} = window.fixture;
      history.replaceState({[route]:{type:'anex-quote',key}},'');
      const leg = text => `<div class="anex-package-leg"><div class="flight-option-leg">${text}</div></div>`;
      const rows = Array.from({length:40},(_,index) => {
        const n = index+1;
        const out = broken && n===1 ? 'Рейс пока неизвестен' :
          `${n%2?'Jet':'Sky'} · SU ${100+n} · 10:00 · 14:00 · SVO · IST / Sky · SU 500 · 16:00 · 17:30 · IST · AYT`;
        return `<label class="anex-pair-option"><input type="radio" name="anex-package-choice"
          value="${changed && n===1?'other':n}" ${choice===n?'checked':''}>
          ${leg(out)}${leg('Air · SU 700 · 10:00 · 15:00 · AYT · SVO')}</label>`;
      });
      body.innerHTML='<div class="anex-package-options">'+rows.join('')+'</div><div style="height:500px"></div>';
      dialog.showModal();
      body.scrollTop=0;
    };
    window.addEventListener('popstate', e => {
      if (e.state?.[route]) window.showList();
      else {dialog.close();body.replaceChildren();}
    });
    history.pushState({},'');
  });
  await page.addScriptTag({path:path.join(root,'candidate/flights.js')});
  await page.evaluate(() => window.showList());
  const filter = page.locator('.at21-find select');
  const radio = n => page.locator('input[value="'+n+'"]');
  const position = n => radio(n).evaluate(el=>el.getBoundingClientRect().top);
  const traverse = async (updates={}) => {
    await page.goBack();
    await page.locator('dialog').waitFor({state:'hidden'});
    await page.evaluate(props=>Object.assign(window.fixture,props),updates);
    await page.goForward();
    await page.locator('dialog[open]').waitFor();
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
  };
  await filter.selectOption('sky-10:00');
  for (const n of [40,8]) {
    await radio(n).evaluate(el=>{
      el.scrollIntoView({block:'center'});
      if(el.checked)el.focus({preventScroll:true});
    });
    const top = await position(n);
    await traverse();
    assert.equal(await filter.inputValue(),'sky-10:00');
    assert.equal(await page.locator('.anex-pair-option:visible').count(),20);
    assert.ok(await radio(40).isChecked());
    assert.ok(Math.abs(await position(n)-top)<=1,'reading position #'+n);
    if (n===40) assert.ok(await radio(n).evaluate(el=>document.activeElement===el));
  }
  // A host redraw can clamp the temporary unformatted list to a different
  // position. Keep only the visible selection from this calculation.
  await page.evaluate(()=>{
    const dialog=document.querySelector('dialog');
    const body=document.querySelector('main');
    const footer=document.createElement('footer');
    footer.id='modal-footer';
    dialog.append(footer);
    window.renderQuote=(pending=false)=>{
      window.showList();
      body.insertAdjacentHTML('beforeend','<p role="status" id="anex-package-status">'+
        (pending?'Уточняем полную цену тура с выбранным перелётом…':'')+'</p>');
      footer.innerHTML='<div class="footer-total"><strong>Цена уточняется</strong>'+
        '<small class="footer-price-status">'+(pending?'Уточняем полную цену тура…':'Цена требует подтверждения')+
        '</small></div><button data-action="anex-package-calculate" '+(pending?'disabled':'')+
        '>Уточнить цену с этими рейсами</button>';
    };
    footer.addEventListener('click',()=>{
      if (window.ignore) return;
      if (window.other) window.fixture.key='other';
      window.renderQuote(true);
    });
    window.renderQuote();
  });
  const calculate=page.locator('[data-action="anex-package-calculate"]');
  const prepare=async()=>{
    await filter.selectOption('sky-10:00');
    await radio(40).evaluate(el=>el.scrollIntoView({block:'center'}));
    assert.equal(await page.locator('footer strong').innerText(),'Нужен расчёт');
    return position(40);
  };
  const initial=await prepare();
  await calculate.click();
  assert.ok(await calculate.isDisabled());
  assert.equal(await calculate.innerText(),'Идёт расчёт…');
  assert.equal(await filter.inputValue(),'sky-10:00');
  assert.ok(Math.abs(await position(40)-initial)<=1);
  assert.ok(await radio(40).isChecked());
  // Ignore a late redraw after an unhandled click and a new offer with
  // identical choices. Neither should be pulled down to the last radio.
  for (const mode of ['ignore','other','offscreen']) {
    await page.evaluate(mode=>{
      window.ignore=mode==='ignore';
      window.other=mode==='other';
      window.renderQuote();
    },mode);
    await prepare();
    if (mode==='offscreen') await page.locator('main').evaluate(el=>el.scrollTop=0);
    await calculate.click();
    if (mode==='ignore') await page.evaluate(()=>new Promise(done=>setTimeout(()=>{
      window.renderQuote(true);
      done(true);
    },0)));
    assert.equal(await page.locator('main').evaluate(el=>el.scrollTop),0,mode);
  }
  await page.evaluate(()=>{
    const status=document.querySelector('#anex-package-status');
    status.role='alert';
    status.textContent='Попробуйте позже';
    document.querySelector('footer strong').textContent='123 456 ₽';
    document.querySelector('main').append(document.createElement('span'));
  });
  assert.equal(await page.locator('footer strong').innerText(),'123 456 ₽');
  assert.equal(await page.getByRole('alert').innerText(),'Попробуйте позже');
  await page.evaluate(()=>{
    document.querySelector('footer').remove();
    window.fixture.key='same';
    window.showList();
  });
  await traverse({key:'different'});
  assert.equal(await filter.inputValue(),'');
  await filter.selectOption('sky-10:00');
  await traverse({changed:true});
  assert.equal(await filter.inputValue(),'');
  await filter.selectOption('sky-10:00');
  await traverse({choice:38});
  assert.equal(await filter.inputValue(),'');
  assert.ok(await radio(38).isChecked());
  await traverse({broken:true});
  assert.equal(await filter.count(),0,'do not derive the outbound filter from a return leg');
  assert.equal(await page.locator('.anex-pair-option:visible').count(),40);
  assert.equal(await page.evaluate(()=>window.changes),0);
  assert.deepEqual(errors,[]);
  console.log('PASS history, quote, reading, isolation, unknown outbound',width,height);
  await page.close();
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  try {
    for (const size of [[390,844],[430,932],[1280,720],[1440,900]]) await check(browser,...size);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
