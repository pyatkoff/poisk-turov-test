'use strict';
// Tap the lower leg of an oversized option without locator auto-scrolling.
// The synthetic host owns all choices, focus and quote state.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const assets = path.resolve(process.argv[2],'visual-search');

async function check(browser,mode) {
  const page = await browser.newPage({viewport:{width:320,height:568},hasTouch:true,serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.request().isNavigationRequest()
    ? r.fulfill({contentType:'text/html',body:`<!doctype html><meta charset="utf-8">
      <dialog id="modal"><main id="modal-body"></main><footer id="modal-footer"></footer></dialog>`})
    : r.abort());
  await page.goto('https://return.invalid/');
  for (const file of ['ui.css','flights.css']) await page.addStyleTag({path:path.join(assets,file)});
  await page.addStyleTag({content:`
    #modal{padding:0;width:300px}
    #modal-body{height:260px;overflow:auto;overflow-anchor:none;padding:16px}
    .anex-pair-option{display:block;padding:12px}
    .flight-option-heading{display:grid;grid-template-columns:25px 1fr;align-items:start}
    .flight-option-heading input{width:19px;height:19px;margin:0}
    .flight-option-caption{display:block;height:24px}
    .anex-package-leg{display:block;height:270px}
    .anex-package-leg:last-child{height:105px}
    #modal-footer{height:70px}`});
  await page.addScriptTag({path:path.join(assets,'flights.js')});
  await page.evaluate(mode=>{
    history.replaceState({'anytour.prototype.v18.ui.v1':{type:'anex-quote',key:'fixture'}},'','/');
    const dialog=document.querySelector('dialog'),body=document.querySelector('main');
    dialog.showModal();
    let selected='1';
    window.changes=0;
    function render(pending){
      if(mode==='shrink')body.style.height=pending?'232px':'260px';
      body.innerHTML=`<div style="height:${pending?25:80}px"></div><div class="anex-package-options">`+
        [1,2,3,4,5,6].map(i=>`<label class="anex-pair-option"><span class="flight-option-heading">
          <input type="radio" name="anex-package-choice" value="${i}" ${String(i)===selected?'checked':''}>
          <span><span class="flight-option-caption">Вариант ${i}</span>
          <span class="anex-package-leg"><small class="flight-option-leg">${i%2?'Jet':'Sky'} · SU 101 · 10:00 · 14:25 · SVO · AYT</small></span>
          <span class="anex-package-leg"><strong>Обратно</strong><small class="flight-option-leg">Sky · SU 201 · 16:00 · 20:30 · AYT · SVO</small></span>
          </span></span></label>`).join('')+'</div>';
      document.querySelector('footer').innerHTML=pending
        ? '<button class="at21-calculating" disabled data-action="anex-package-calculate">Расчёт</button>'
        : '<button data-action="anex-application-preview">К заявке</button>';
      body.scrollTop=0;
      body.querySelector('input:checked').focus({preventScroll:true});
    }
    document.addEventListener('change',event=>{
      if(!event.target.matches('input'))return;
      window.changes++;
      selected=event.target.value;
      render(true);
    });
    window.finish=()=>render(false);
    render(false);
  },mode);
  const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
  const read=()=>page.evaluate(()=>{
    const body=document.querySelector('main'),rect=e=>e.getBoundingClientRect();
    const radio=body.querySelector('input:checked'),row=radio.closest('label');
    const leg=rect(row.querySelector('.anex-package-leg:last-child'));
    const header=rect(row.querySelector('.flight-option-caption')),r=rect(radio),b=rect(body);
    return {choice:radio.value,focus:document.activeElement===radio,changes:window.changes,
      hit:document.elementFromPoint(r.x+9,r.y+9)===radio,top:leg.top,
      visible:header.top>=b.top && leg.top>=header.bottom+5 && leg.bottom<=b.bottom};
  });
  if(mode==='filter')await page.locator('.at21-find select').selectOption('sky-10:00');
  const point=await page.locator('input[value="2"]').evaluate((input,mode)=>{
    const body=input.closest('main'),rect=e=>e.getBoundingClientRect(),b=rect(body);
    const leg=input.closest('label').querySelector('.anex-package-leg:last-child');
    const position=mode==='shrink'?b.height-110:-23;
    body.scrollTop+=rect(leg).top-b.top-position;
    const x=rect(leg).left+50,y=rect(leg).top+46;
    return {x,y,valid:rect(input).bottom<b.top && leg.contains(document.elementFromPoint(x,y))};
  },mode);
  assert.ok(point.valid,'hidden radio, visible return leg');
  await page.touchscreen.tap(point.x,point.y);
  await settle();
  const start=await read();
  assert.ok(start.visible && start.hit && start.focus && start.choice==='2',JSON.stringify(start));
  if(mode==='reading'){
    await page.locator('main').evaluate(body=>body.scrollTop-=60);
    await settle();
  }
  const before=await read();
  if(mode==='reading')assert.ok(Math.abs(before.top-start.top-60)<=1);
  await page.evaluate(()=>window.finish());
  await settle();
  const result=await read();
  assert.ok(result.visible && result.hit && result.focus && result.choice==='2',JSON.stringify(result));
  assert.equal(result.changes,1);
  assert.ok(Math.abs(result.top-before.top)<=1,'response moved return leg');
  if(mode==='filter')assert.equal(await page.locator('.at21-find select').inputValue(),'sky-10:00');
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS return',mode);
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined});
  try {for(const mode of ['shrink','tap','reading','filter'])await check(browser,mode);}
  finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
