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
        (step==='swap'?row('A',100):row('B',step==='neighbour'||step==='sibling'?95:90)) +
        (step==='sibling'?'<details open class="hotel-room-more"><summary>Ещё 1 тур</summary>'+row('A',120)+'</details>':
          step==='move'?'<details class="hotel-room-more"><summary>Ещё 1 тур</summary>'+row('A',120)+'</details>':
          step==='swap'?row('C',120):step==='remove'?'':row('A',step==='start'?100:step==='price'?110:105)) +
        (step==='meal'||step==='return'?row('C',140):'') +
        (step==='duplicate'?row('A',105):'') + '</article>';
    };
    window.updateOffers('start');
    body.scrollTop = 0;
  });
  const button = page.locator('button[data-key="A"]').first();
  const pos = await button.boundingBox();
  // After a disclosure collapses, the previous and adjacent buttons in
  // this fixture overlap only across the first 17 px of the former button.
  const late = mode.startsWith('late');
  const tapY = pos.y + (late ? 10 : 20);
  await send('touchStart',[{x:pos.x+30,y:tapY,id:1}]);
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
  const move = late || ['move','return','meal','leave'].includes(mode);
  const flat = ['flat','inline','read'].includes(mode);
  const update = async step=>{
    await page.evaluate(step=>window.updateOffers(step),step);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  };
  if (mode==='inline') {
    await button.locator('.room-offer-meal').evaluate(node=>node.textContent='Полный пансион');
  } else await update(move?'move':flat?'meal':mode);
  if (move) {
    assert.equal(await page.locator('details.hotel-room-more[open]').count(),1);
    assert.ok(Math.abs((await button.boundingBox()).y-before.y)<=1);
    assert.match(await notice.innerText(),/снова/);
  }
  if (late) {
    await notice.waitFor({state:'detached',timeout:7000});
    if (mode==='late-limit' || mode==='late-reprice') {
      const body = page.locator('#modal-body');
      const stable = await button.boundingBox();
      const y = await body.evaluate(b=>b.scrollTop);
      assert.ok(y > 0);
      for (let i=0; i<2; i++) {
        await update('sibling');
        assert.deepEqual(await button.boundingBox(),stable);
        assert.equal(await body.evaluate(b=>b.scrollTop),y);
        assert.equal(await notice.count(),0);
        assert.equal(await body.locator('.hotel-room-cards > [aria-hidden=true]').count(),1);
        assert.equal(await body.evaluate(b=>b.scrollHeight-b.clientHeight),y);
      }
      // The host saves an empty list shell when opening conditions.
      await body.evaluate(b=>b.insertAdjacentHTML('beforeend',
        '<nav hidden class="hotel-section-nav" data-hotel-id="501"></nav>'));
      const refreshPrice = (key,price)=>body.evaluate((b,{key,price})=>{
        const list = b.querySelector('.hotel-room-cards');
        const room = list.querySelector('article').cloneNode(true);
        const row = room.querySelector('[data-offer-key="' + key + '"]');
        row.querySelector('strong').textContent = price + ' ₽';
        row.querySelector('button').setAttribute('aria-label','Garden, ' + price + ' ₽');
        list.replaceChildren(room);
      },{key,price});
      for (const changed of [false,false,true]) {
        await body.evaluate((b,changed)=>{
          document.addEventListener('click',()=>{
            const list = b.querySelector('.hotel-room-cards');
            const shell = list.cloneNode(false);
            const room = list.querySelector('article').cloneNode(true);
            if (changed) room.querySelector('[data-key=A]').setAttribute('aria-label','Garden, 130 ₽');
            const nav = b.querySelector('nav');
            const y = b.scrollTop;
            b.replaceChildren('Условия тура');
            window.backToRooms = ()=>{
              b.replaceChildren(shell,nav);
              shell.append(room);
              b.scrollTop = y;
            };
          },{once:true});
        },changed);
        await page.touchscreen.tap(pos.x+30,tapY);
        assert.deepEqual(await page.evaluate(()=>actions.splice(0)),[['offer','A',true]]);
        await page.evaluate(()=>window.backToRooms());
        assert.equal(await body.locator('[data-at21-return]').count(),0);
        assert.equal(await body.locator('.hotel-room-cards > [aria-hidden=true]').count(),changed?0:1);
        if (changed) assert.ok(await body.evaluate(b=>b.scrollTop)<y);
        else {
          assert.deepEqual(await button.boundingBox(),stable);
          assert.equal(await body.evaluate(b=>b.scrollTop),y);
          // More results may arrive *after* Back. Rebuild the whole group
          // twice, changing only B. A must still accept the next real tap.
          for (const price of [96,97]) {
            await refreshPrice('B',price);
            assert.deepEqual(await button.boundingBox(),stable);
            assert.equal(await body.evaluate(b=>b.scrollTop),y);
            assert.equal(await body.evaluate(b=>b.scrollHeight-b.clientHeight),y);
            assert.equal(await body.locator('.hotel-room-cards > [aria-hidden=true]').count(),1);
            assert.equal(await notice.count(),0);
          }
          if (mode==='late-reprice') {
            // Same key and geometry, but the offer being read has changed.
            await refreshPrice('A',130);
            assert.equal(await body.locator('.hotel-room-cards > [aria-hidden=true]').count(),0);
            assert.ok(await body.evaluate(b=>b.scrollTop)<y);
            assert.equal(await button.getAttribute('aria-label'),'Garden, 130 ₽');
            assert.deepEqual(await page.evaluate(()=>actions),[]);
            console.log('PASS grouped',mode);
            return;
          }
        }
      }
      console.log('PASS grouped sibling refresh while reading after return');
      console.log('PASS grouped',mode);
      console.log('PASS grouped return twice and changed terms');
      return;
    }
    if (mode==='late-sibling') {
      const stable = await button.boundingBox();
      await update('sibling');
      assert.deepEqual(await button.boundingBox(),stable);
      assert.equal(await notice.count(),0);
      // An unrelated refresh must not start the 1.5 s repeat window.
      await page.waitForTimeout(1900);
    }
    await update('swap');
    const target = await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('button')?.dataset.key,
      {x:pos.x+30,y:tapY});
    assert.equal(target,'C');
    await page.touchscreen.tap(pos.x+30,tapY);
    assert.deepEqual(await page.evaluate(()=>actions),[]);
    assert.match(await notice.innerText(),/Список изменился/);
  }
  if (flat) {
    assert.match(await notice.innerText(),/Было «Завтраки»/);
    assert.equal(await page.locator('#modal-body').evaluate(b=>b.scrollTop),first.y);
    if (mode==='read') await page.waitForTimeout(1650);
    else {
      await page.touchscreen.tap(pos.x+30,tapY);
      assert.match(await notice.innerText(),/новое питание/);
    }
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
      await page.touchscreen.tap(pos.x+30,tapY);
      assert.deepEqual(await page.evaluate(()=>actions),[['offer','A',true]]);
      console.log('PASS grouped',mode);
      return;
    }
    assert.match(await notice.innerText(),/Изменились питание и цена/);
    await page.touchscreen.tap(pos.x+30,tapY);
    assert.deepEqual(await page.evaluate(()=>actions),[]);
    assert.match(await notice.innerText(),/новое питание/);
  }
  const active = flat || late || ['neighbour','move','meal'].includes(mode);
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

// The open group is not at the bottom, so there is no disclosure spacer.
// Back restores the same tariff before the next result promotes it.
async function checkPromotion(page,mode) {
  await page.evaluate(()=>{
    window.actions = [];
    const body = document.querySelector('#modal-body');
    body.innerHTML = '<nav hidden class="hotel-section-nav" data-hotel-id="501"></nav><div class="hotel-room-cards"></div>';
    const row = (key,price,meal='AI') => `<div class="room-offer-choice" data-offer-key="${key}">
      <div class="room-offer-conditions"><button data-key="${key}" data-action="offer" aria-label="Garden ${meal}, ${price} ₽">
      <span class="room-offer-meal">${meal}</span></button></div>
      <div class="hotel-room-price"><strong>${price} ₽</strong><button style="width:140px" data-key="${key}" data-action="select-hotel-offer">Цена</button></div></div>`;
    const render = (first,second)=>`<article class="hotel-room-card" data-room="Garden" style="padding:360px 0">
      ${first}<details open class="hotel-room-more"><summary>Ещё туры</summary>${second}</details></article>`;
    const list = body.querySelector('.hotel-room-cards');
    list.innerHTML = render(row('B',110),row('A',120));
    body.scrollTop = 325;
    document.addEventListener('click',()=>{
      const shell = list.cloneNode(false);
      const y = body.scrollTop;
      list.replaceWith('Условия');
      window.restoreList = ()=>{
        body.replaceChildren(body.querySelector('nav'),shell);
        shell.innerHTML = list.innerHTML;
        body.scrollTop = y;
      };
      window.promote = mode=>{
        const scroll = body.scrollTop;
        shell.innerHTML = render(row('A',100,mode.startsWith('meal')?'BB':'AI'),row('B',110));
        if (mode.startsWith('meal-repeat')) shell.classList.add('test-repeat');
        queueMicrotask(()=>{body.scrollTop=scroll;});
      };
    },{once:true});
  });
  const button = page.locator('[data-action=offer][data-key=A]');
  const price = page.locator('[data-action=select-hotel-offer][data-key=A]');
  const priceBox = await price.boundingBox();
  const box = await button.boundingBox();
  await button.tap();
  assert.deepEqual(await page.evaluate(()=>actions.splice(0)),[['offer','A',true]]);
  await page.evaluate(()=>window.restoreList());
  assert.deepEqual(await button.boundingBox(),box);
  const body = page.locator('#modal-body');
  if (mode==='scroll') {
    await body.evaluate(b=>b.scrollTop-=40);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  }
  const y = await body.evaluate(b=>b.scrollTop);
  await page.evaluate(mode=>window.promote(mode),mode);
  assert.deepEqual(await page.evaluate(()=>actions),[]);
  assert.equal(await body.locator('button').first().getAttribute('data-key'),'A');
  if (mode.startsWith('meal') || mode==='scroll') {
    assert.equal(await body.evaluate(b=>b.scrollTop),y);
    assert.equal(await body.locator('.room-update-notice').count(),0);
    if (mode.startsWith('meal')) {
      const target = mode==='meal-cost' ? priceBox : box;
      const tap = ()=>page.touchscreen.tap(target.x+target.width/2,target.y+target.height/2);
      if (mode==='meal-later') await page.waitForTimeout(650);
      if (mode==='meal-scroll') await body.evaluate(b=>b.scrollTop-=8);
      await tap();
      if (mode==='meal-later' || mode==='meal-scroll') {
        assert.deepEqual(await page.evaluate(()=>actions),[['offer','B',true]]);
      } else {
        assert.deepEqual(await page.evaluate(()=>actions),[]);
        assert.match(await body.locator('.room-update-notice').innerText(),/питание и цена/);
        if (mode.startsWith('meal-button')) {
          if (mode==='meal-button') {
            await tap();
            assert.deepEqual(await page.evaluate(()=>actions),[]);
            assert.match(await body.locator('.room-update-notice').innerText(),/питание и цена/);
            await tap();
          } else {
            await page.touchscreen.tap(target.x+18,target.y+target.height/2);
          }
          assert.deepEqual(await page.evaluate(()=>actions),[['offer','B',true]]);
        } else if (mode.startsWith('meal-repeat')) {
          const group = body.locator('details.hotel-room-more');
          const summary = await group.locator('summary').boundingBox();
          const x = target.x+target.width/2;
          const y = target.y+target.height/2;
          assert.ok(y>summary.y && y<summary.y+summary.height);
          if (mode.endsWith('pause')) await page.waitForTimeout(650);
          if (mode.endsWith('scroll')) await body.evaluate(b=>b.scrollTop-=4);
          await page.touchscreen.tap(mode.endsWith('intent') ? summary.x+20 : x+6,y);
          if (mode==='meal-repeat') {
            assert.equal(await group.evaluate(g=>g.open),true);
            assert.match(await body.locator('.room-update-notice').innerText(),/питание и цена/);
            await tap(); // Only one accidental repeat is suppressed.
          }
          assert.equal(await group.evaluate(g=>g.open),false);
          assert.deepEqual(await page.evaluate(()=>actions),[]);
        } else {
          await (mode==='meal-cost' ? price : button).tap();
          assert.deepEqual(await page.evaluate(()=>actions),[[mode==='meal-cost'?'select-hotel-offer':'offer','A',true]]);
        }
      }
    }
  } else {
    assert.deepEqual(await button.boundingBox(),box);
    assert.equal(await body.locator('.room-update-notice').innerText(),'Было 120 ₽');
    const key = mode==='other' ? 'B' : 'A';
    if (key==='B') await page.locator('[data-action=offer][data-key=B]').tap();
    else await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
    assert.deepEqual(await page.evaluate(()=>actions),[['offer',key,true]]);
  }
  console.log('PASS promotion',mode);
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
    for (const mode of ['neighbour','price','remove','duplicate','move','return','meal','leave','flat','inline','read','late','late-sibling']) await checkGroup(page,send,mode);
    // Two 90 px rows, 180 px padding and a native summary reach the
    // viewport edge. The temporary spacer is itself a grid item.
    await page.addStyleTag({content:`
      #modal-body{height:378px}article{height:auto}
      .hotel-room-cards{display:grid;gap:12px}summary{line-height:18px}
      /* The updated tariff places the disclosure under the old target. */
      .test-repeat .room-offer-choice:first-child{height:126px}
    `});
    await checkGroup(page,send,'late-limit');
    await checkGroup(page,send,'late-reprice');
    for (const mode of ['same','other','meal','meal-cost','meal-later','meal-scroll','scroll',
      'meal-repeat','meal-repeat-intent','meal-repeat-pause','meal-repeat-scroll','meal-button','meal-button-intent']) await checkPromotion(page,mode);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
