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
// One room with several tariffs. The second refresh can replace the pressed
// row without changing its terms, or make the previous price obsolete.
async function checkGroup(page, send, mode) {
  await page.evaluate(()=>{
    window.actions = [];
    const body = document.querySelector('#modal-body');
    body.innerHTML = '<div class="hotel-room-cards"></div>';
    const cards = body.firstElementChild;
    window.updateOffers = step=>{
      const row = (key,price) => `<div class="room-offer-choice" data-offer-key="${key}">
        <div class="room-offer-conditions"><button data-key="${key}" data-action="offer" aria-label="Garden, ${price} ₽">
          <span class="room-offer-meal">${step==='meal' && key==='A'?'Полный пансион':'Завтраки'}</span></button></div>
        <div class="hotel-room-price"><strong>${price} ₽</strong></div></div>`;
      cards.innerHTML = '<article class="hotel-room-card" data-room="Garden">' +
        row('B',step==='neighbour'?95:90) +
        (step==='move'?'<details class="hotel-room-more"><summary>Ещё 1 тур</summary>'+row('A',120)+'</details>':
          step==='remove'?'':row('A',step==='start'?100:step==='price'?110:105)) +
        (step==='meal'||step==='return'?row('C',140):'') +
        (step==='duplicate'?row('A',105):'') + '</article>';
    };
    window.updateOffers('start');
    body.scrollTop = 0;
  });
  const button = page.locator('button[data-key="A"]').first();
  const pos = await button.boundingBox();
  await send('touchStart',[{x:pos.x+30,y:pos.y+20,id:1}]);
  await page.evaluate(()=>window.updateOffers('changed'));
  await send('touchEnd',[]);
  const notice = page.locator('.room-offer-choice[data-offer-key="A"] .room-update-notice');
  await notice.waitFor({state:'visible',timeout:1500});
  const first = await page.evaluate(()=>{
    const n = document.querySelector('.room-update-notice').getBoundingClientRect();
    const b = document.getElementById('modal-body');
    const other = b.querySelector('button[data-key="B"]').getBoundingClientRect();
    return {visible:n.bottom <= b.getBoundingClientRect().bottom && n.top >= other.bottom, y:b.scrollTop};
  });
  assert.ok(first.visible);
  const before = await button.boundingBox();
  const move = ['move','return','meal','leave'].includes(mode);
  const update = async step=>{
    await page.evaluate(step=>window.updateOffers(step),step);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  };
  await update(move?'move':mode);
  if (move) {
    assert.equal(await page.locator('details.hotel-room-more[open]').count(),1);
    assert.ok(Math.abs((await button.boundingBox()).y-before.y)<=1);
    assert.match(await notice.innerText(),/снова/);
  }
  if (mode==='leave') {
    await page.locator('#modal-body').evaluate(b=>b.scrollTop=100);
    await update('return');
    assert.equal(await page.locator('#modal-body').evaluate(b=>b.scrollTop),100);
    assert.equal(await notice.count(),0);
  }
  if (mode==='return' || mode==='meal') {
    await update(mode);
    if (mode==='return') {
      assert.ok(Math.abs((await button.boundingBox()).y-before.y)<=1);
      await page.touchscreen.tap(pos.x+30,pos.y+20);
      assert.deepEqual(await page.evaluate(()=>actions),[['offer','A',true]]);
      console.log('PASS grouped',mode);
      return;
    }
    assert.match(await notice.innerText(),/Питание изменилось/);
    await page.touchscreen.tap(pos.x+30,pos.y+20);
    assert.deepEqual(await page.evaluate(()=>actions),[]);
    assert.match(await notice.innerText(),/новое питание/);
  }
  const active = mode==='neighbour' || mode==='move' || mode==='meal';
  assert.equal(await page.locator('.room-update-notice').count(),active?1:0,mode);
  assert.deepEqual(await page.evaluate(()=>actions),[]);
  if (active) {
    assert.equal(await notice.count(),1);
    if (mode==='neighbour') assert.equal(await page.locator('#modal-body').evaluate(b=>b.scrollTop),first.y);
    await button.tap();
    assert.deepEqual(await page.evaluate(()=>actions),[['offer','A',true]]);
  }
  console.log('PASS grouped',mode);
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
    await page.addStyleTag({content:`
      #modal-body{height:345px;width:340px}
      .room-offer-choice{display:grid;grid-template-columns:175px auto;height:90px}
      .room-update-notice.at21-inline{position:static;font-size:13px;line-height:18px}
    `});
    for (const mode of ['neighbour','price','remove','duplicate','move','return','meal','leave']) await checkGroup(page,send,mode);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
