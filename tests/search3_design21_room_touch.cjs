'use strict';
// Exercise trusted Chromium compatibility clicks on rerendered offer buttons.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const source = path.resolve(__dirname, '../scripts/deploy/design21/candidate/flights.js');

async function check(page, send, action, change) {
  await page.evaluate(action=>{
    window.actions = [];
    const body = document.querySelector('#modal-body');
    body.innerHTML = '<div class="hotel-room-cards"><article class="hotel-room-card" data-room="Garden"></article></div>';
    window.render = mode=>{
      const row = (key, price, meal, name) =>
        '<div class="room-offer-choice"><button data-action="'+name+'" data-key="'+key+'" aria-label="Garden">' +
        '<span class="room-offer-meal">'+meal+'</span></button>' +
        '<div class="hotel-room-price"><strong>'+price+' ₽</strong></div></div>';
      const other = action === 'offer' ? 'select-hotel-offer' : 'offer';
      body.querySelector('article').innerHTML =
        row(mode==='key'?'B':'A',mode==='price'?105:100,mode==='meal'?'BB':'AI',mode==='action'?other:action) +
        row('C',mode==='neighbour'?135:130,'BB',action);
    };
    window.render('');
    body.scrollTop = 0;
  },action);
  const rect = await page.locator('button').first().boundingBox();
  const point = {x:rect.x+30,y:rect.y+25,id:1};
  if (change==='blank') await page.locator('button').first().evaluate(b=>b.style.visibility='hidden');
  await send('touchStart',[point]);
  await page.evaluate(change=>window.render(change),change);
  if (change==='scroll') await send('touchMove',[{...point,y:point.y-80}]);
  await send('touchEnd',[]);
  await page.waitForTimeout(70);
  const state = ()=>page.evaluate(()=>[window.actions,!!document.querySelector('.room-update-notice')]);
  const stable = ['same','neighbour'].includes(change);
  assert.deepEqual(await state(),[stable?[[action,'A',true]]:[],!stable && change!=='scroll'],action+' '+change);
  if (change==='price' || change==='meal') {
    await page.evaluate(change=>{
      if (change==='price') document.querySelector('.hotel-room-price strong').textContent = '110 ₽';
      else window.render('same');
    },change);
    assert.deepEqual(await state(),[[],false]);
  }
  if (!stable) {
    await page.locator('button').first().tap();
    const expected = change!=='action' ? action : action==='offer' ? 'select-hotel-offer' : 'offer';
    assert.deepEqual(await state(),[[[expected,change==='key'?'B':'A',true]],false]);
  }
  console.log('PASS',action,change);
}
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>r.abort());
    await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
      <style>#modal-body{height:450px;overflow:auto}article{height:1100px;padding-top:180px}
      button{height:54px;width:170px}.room-update-notice{position:absolute;pointer-events:none}</style>
      <dialog open><main id="modal-body"></main></dialog>`);
    await page.addScriptTag({path:source});
    await page.evaluate(()=>document.addEventListener('click',e=>{
      const button = e.target.closest('button');
      if (button) actions.push([button.dataset.action,button.dataset.key,e.isTrusted]);
    }));
    const cdp = await page.context().newCDPSession(page);
    const send = (type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    for (const action of ['offer','select-hotel-offer'])
      for (const change of ['same','neighbour','price','meal','action','key','blank','scroll'])
        await check(page,send,action,change);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
