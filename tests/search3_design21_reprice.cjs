'use strict';
// Local browser regression for a radio that automatically starts pricing.
// The synthetic host owns the selection, focus, response and URL.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const script = path.join(process.argv[2], 'visual-search/flights.js');

async function run(browser, mode) {
  const viaLabel=mode==='label'||mode==='touch';
  const page = await browser.newPage({viewport:{width:1280,height:720},hasTouch:mode==='touch',serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*', r=>r.request().isNavigationRequest()
    ? r.fulfill({contentType:'text/html',body:`<!doctype html><meta charset="utf-8">
      <style>footer{height:80px}main{height:360px;width:680px;overflow:auto;overflow-anchor:none}
        label{display:block;height:145px}input{width:20px;height:20px}</style>
      <dialog id="modal"><main id="modal-body"></main><footer id="modal-footer"></footer></dialog>`})
    : r.abort());
  await page.goto('https://reprice.invalid/');
  await page.addScriptTag({path:script});
  await page.evaluate(mode=>{
    const body=document.querySelector('main'),footer=document.querySelector('footer');
    const dialog=document.querySelector('dialog');
    dialog.showModal();
    let selected=2;
    window.changes=0;
    function render(stage) {
      const pending=stage==='pending', changed=mode==='other' && pending;
      history.replaceState({'anytour.prototype.v18.ui.v1':{key:changed?'other':'tour',type:'anex-quote'}},
        '',mode==='query' && pending?'?different':'/');
      const rows=[1,2,3,4].map(i=>`<label class="anex-pair-option">
        <input type="radio" name="anex-package-choice" value="${i}" ${i===selected?'checked':''}>
        <span class="anex-package-leg"><small class="flight-option-leg">Sky · SU ${100+i} · 10:00 · 14:25 · SVO · AYT</small></span>
        </label>`);
      body.innerHTML=`<div style="height:${pending?104:166}px"></div>
        <fieldset style="border:0;padding:0;margin:0" class="anex-package-options">${rows.join('')}</fieldset>
        <p id="anex-package-status" role="status">${pending?'Уточняем полную цену тура с выбранным перелётом…':''}</p>`;
      footer.innerHTML=pending
        ? '<div class="footer-total"><strong>Цена уточняется</strong><small class="footer-price-status">Уточняем полную цену тура…</small></div><button data-action="anex-package-calculate" disabled>Уточнить цену с этими рейсами</button>'
        : '<button data-action="anex-application-preview">К заявке</button>';
      body.querySelector('input:checked').focus({preventScroll:true});
      body.scrollTop=stage==='start'?91:0;
    }
    window.finish=()=>render('verified');
    document.addEventListener('change',event=>{
      window.changes++;
      selected=Number(event.target.value);
      if(mode!=='ignored')render(mode==='cached'?'verified':'pending');
    });
    render('start');
  },mode);
  const control = n=>page.locator('input[value="'+n+'"]');
  const settle = ()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  const y = n=>control(n).evaluate(e=>e.getBoundingClientRect().top);
  await settle();
  if(mode==='partial'||viaLabel){
    await control(1).evaluate((e,offset)=>{
      const body=e.closest('main');
      body.scrollTop+=e.getBoundingClientRect().top-body.getBoundingClientRect().top+offset;
    },viaLabel?66:5);
    await settle();
  }
  const initial=await y(1);
  const box=await control(1).boundingBox();
  if(mode==='keyboard')await control(2).press('ArrowUp');
  else if(viaLabel){
    // Locator.click() could scroll the input into view before the label is hit.
    const point=await control(1).evaluate(e=>{
      const row=e.closest('label'),bounds=e.closest('main').getBoundingClientRect();
      const x=bounds.left+80,y=bounds.top+30;
      return {x,y,hidden:e.getBoundingClientRect().bottom<=bounds.top,
        hit:document.elementFromPoint(x,y)?.closest('label')===row};
    });
    assert.ok(point.hidden && point.hit);
    if(mode==='touch')await page.touchscreen.tap(point.x,point.y);
    else await page.mouse.click(point.x,point.y);
  } else await page.mouse.click(box.x+10,box.y+10);
  await settle();
  if(['other','query','ignored'].includes(mode)){
    if(mode==='ignored'){await page.evaluate(()=>window.finish());await settle();}
    assert.equal(await page.locator('main').evaluate(e=>e.scrollTop),0,mode);
  } else {
    const expected=mode==='partial'?await page.locator('main').evaluate(e=>e.getBoundingClientRect().top):initial;
    if(viaLabel){
      const gap=await control(1).evaluate(e=>e.closest('label').getBoundingClientRect().top-
        e.closest('main').getBoundingClientRect().top);
      assert.ok(Math.abs(gap)<=1,mode+' nearest edge, actual gap '+gap);
    } else assert.ok(Math.abs(await y(1)-expected)<=1,mode+' first redraw');
    if(mode!=='cached'){
      if(mode==='reading'){
        await page.locator('main').evaluate(e=>e.scrollTop=310);
        await settle();
      }
      const n=mode==='reading'?3:1, before=await y(n);
      await page.evaluate(()=>window.finish());
      await settle();
      assert.ok(Math.abs(await y(n)-before)<=1,mode+' response');
    }
    if(mode!=='reading'&&!viaLabel){
      assert.equal(await page.evaluate(({x,y})=>document.elementFromPoint(x+10,y+10)?.value,box),'1');
    }
    assert.ok(await control(1).evaluate(e=>e.checked && document.activeElement===e));
  }
  assert.equal(await page.evaluate(()=>window.changes),1);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS',mode);
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  try {
    for (const mode of ['label','touch','mouse','keyboard','partial','cached','reading','other','query','ignored']) await run(browser, mode);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
