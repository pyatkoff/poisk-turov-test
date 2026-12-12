'use strict';
// Run with the directory produced by build(..., local_candidate=True) and
// the fixture directory v2/visual-search containing the 2026-09-23 snapshot.
// No server required. Only the local page and its static assets are served.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

const [bundle,fixtures] = process.argv.slice(2);
assert.ok(bundle && fixtures, 'Expected local candidate directory and v2/visual-search fixture directory');
const origin = 'https://groups.invalid';
const prefix = '/_preview/search3-design-21/';
const html = fs.readFileSync(path.join(bundle,'poisk-turov/index.php'),'utf8').split('?>\n').at(-1);
const adapter = fs.readFileSync(path.join(fixtures,'fixture-data.js'),'utf8');
const snapshot = 'fixtures/live-search-2026-09-23.json';
// Interleave synthetic offers from two rooms that differ at the very end.
const room = 'FAMILY_SEAVIEW_INTERCONNECTING_ROOMS_WITH_BALCONY_';
function inventory(firstCount, secondCount, names) {
  const data = JSON.parse(fs.readFileSync(path.join(fixtures,snapshot),'utf8'));
  const hotel = data.hotels[0], sample = hotel.offers[0];
  data.hotels = [hotel];
  hotel.offers = Array.from({length:firstCount+secondCount},(_,i)=>{
    const a = i<firstCount;
    const offset = a ? i*2 : (i-firstCount)*2+1;
    if (names) return {...sample,key:'op-'+i,operator:names[i],room:'Standard '+i};
    return {...sample,key:'demo-'+i,room:room+(a?'A':'B'),price:(100000+offset*100)+' ₽'};
  });
  return JSON.stringify(data);
}

// On a tall room a tap should expose its start. Tab must then reach the
// offer action directly, with no extra stop on the way back.
async function checkReadingOrder(page, key) {
  const initial = await page.evaluate(()=>{
    const row = document.activeElement;
    const body = document.querySelector('#modal-body');
    return {
      key:row.dataset.offerKey,
      delta:row.getBoundingClientRect().top - body.getBoundingClientRect().top,
      tall:row.offsetHeight > body.clientHeight,
      margin:row.style.scrollMarginBlockEnd,
      tips:Array.from(document.querySelectorAll('#all-offers-list .operator-tooltip')).some(t=>t.offsetWidth)
    };
  });
  assert.equal(initial.key,key,'tap skipped the new room');
  assert.ok(initial.tall && Math.abs(initial.delta)<=1,'room start is obscured');
  assert.ok(!initial.margin && !initial.tips,'stale margin or tooltip');
  const previous = await page.evaluate(()=>document.activeElement.previousElementSibling?.dataset.offerKey);
  assert.ok(previous && previous!==key);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.key),previous,
    'reverse Tab did not reach the previous offer');
  for (const [press,expected] of [['Tab',key],['Shift+Tab',previous],['Tab',key]]) {
    await page.keyboard.press(press);
    const focus = await page.evaluate(()=>{
      const e=document.activeElement, row=e.closest('.grouped-offer');
      const r=e.getBoundingClientRect(), box=document.querySelector('#modal-body').getBoundingClientRect();
      return {
        key:row?.dataset.offerKey,
        control:e.dataset.action,
        tooltip:!!row?.querySelector('.operator-tooltip')?.offsetWidth,
        visible:e.matches(':focus-visible') && r.top>=box.top+6 && r.bottom<=box.bottom-6 &&
          e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),
        temporary:row?.hasAttribute('tabindex')
      };
    });
    assert.deepEqual(focus,{key:expected,control:'offer',tooltip:false,
      visible:true,temporary:false},press+' after expanding a tall room');
  }
}

// After exhausting A, the last item in B sorts many rows above the
// trigger. Check the first frame, not just the eventual scroll position.
async function checkDistantInsertion(page, list, touch) {
  const more = list.locator('.group-more').first();
  const keys = () => list.locator('article').evaluateAll(rows=>rows.map(row=>row.dataset.offerKey));
  for (let i=0;i<2;i++) await more.press('Enter');
  const before = await keys();
  assert.equal(before.length,21);
  assert.ok(!before.includes('demo-21'));
  await more.evaluate(e=>e.scrollIntoView({block:'end',behavior:'instant'}));
  await page.emulateMedia({reducedMotion:'no-preference'});
  await list.evaluate(el=>{
    el.addEventListener('focusin', function firstFocus(event) {
      const row = event.target.closest('.grouped-offer');
      if (!row) return;
      el.removeEventListener('focusin',firstFocus,true);
      const body = el.closest('#modal-body');
      const start = body.scrollTop;
      el.firstOfferFrame = new Promise(resolve=>requestAnimationFrame(()=>{
        const active=document.activeElement, rect=active.getBoundingClientRect();
        const box=body.getBoundingClientRect();
        resolve({
          key:active.closest('article')?.dataset.offerKey,
          offset:rect.top-box.top, bottom:rect.bottom-box.bottom,
          distance:start-body.scrollTop, height:body.clientHeight,
          position:body.scrollTop, isRow:active===row
        });
      }));
    },{capture:true});
  });
  if (touch) await more.tap();
  else await more.press('Space');
  const frame=await list.evaluate(el=>el.firstOfferFrame);
  assert.equal(frame.key,'demo-21');
  assert.ok(frame.distance>frame.height,'distant row was not revealed in the first frame');
  assert.equal(frame.isRow,touch);
  assert.ok(frame.offset>=-1 && (touch ? frame.offset<=1 : frame.bottom<=0));
  const after=await keys();
  assert.equal(after.length,22);
  assert.deepEqual(after.filter(key=>key!=='demo-21'),before);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  assert.equal(await page.locator('#modal-body').evaluate(e=>e.scrollTop),frame.position);
  assert.equal(await list.locator('.at21-arrival').count(),1);
  if (touch) await checkReadingOrder(page,'demo-21');
  else await page.keyboard.press('Shift+Tab');
  assert.equal(await list.locator('.at21-arrival').count(),0);
}

// A name isn't an action. Clicking the static label must neither open the
// tour nor leave a stale operator toast behind when the modal closes.
async function checkOperators(page,list,names,touch) {
  const rows = list.locator('.grouped-offer');
  const toast = page.locator('#toast');
  assert.equal(await rows.count(),names.length);
  assert.equal(await list.locator('[data-action="operator-info"]').count(),0);
  assert.ok(await toast.isHidden());
  const actions = rows.locator('button[data-action="offer"]');
  for (const name of names) {
    const label = list.locator('.at21-operator').filter({has:page.getByText(name,{exact:true})});
    assert.equal(await label.innerText(),'Туроператор '+name);
    assert.equal(await label.count(),1,name);
    await label.scrollIntoViewIfNeeded();
    const read = ()=>label.evaluate(e=>{
      const row=e.closest('article'), body=e.closest('#modal-body');
      const action=row.querySelector('button[data-action="offer"]');
      const r=e.getBoundingClientRect(), price=action.getBoundingClientRect();
      return {
        key:row.dataset.offerKey, action:action.getAttribute('aria-label'),
        geometry:[r.left,r.top,r.width,r.height,price.top,price.left,body.scrollTop],
        fits:r.width>0 && r.height>0 && e.scrollWidth<=e.clientWidth+1 &&
          row.scrollWidth<=row.clientWidth+1 && body.scrollWidth<=body.clientWidth+1,
        passive:!e.closest('button,a,[data-action],[title],[role="button"]') && e.tabIndex<0,
        open:body.closest('dialog').open
      };
    });
    const before = await read();
    assert.ok(before.fits && before.passive && before.open && before.action.includes(name),
      JSON.stringify({name,before}));
    if (touch) await label.tap();
    else await label.click();
    assert.deepEqual(await read(),before,name);
    assert.ok(await toast.isHidden());
  }
  await actions.first().focus();
  for (let i=1;i<names.length;i++) {
    await page.keyboard.press('Tab');
    assert.ok(await actions.nth(i).evaluate(e=>e===document.activeElement),'extra stop before offer '+i);
  }
  await page.keyboard.press('Escape');
  await page.locator('#modal').waitFor({state:'hidden'});
  assert.ok(await toast.isHidden());
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.action),'all-offers');
}

// The recorded adapter has short prices and demo wording. Stress the same
// rendered rows with a seven-digit price and a wrapping confirmation note.
async function useLongTerms(list) {
  await list.evaluate(container=>{
    document.querySelector('#modal-title').textContent = 'Вымышленный отель · интеграционная проверка';
    for (const row of container.querySelectorAll('.grouped-offer')) {
      row.querySelector('.offer-departure strong').textContent = '26 дек → 2 янв · 7 ночей';
      row.querySelector('.at21-operator b').textContent = 'ANEX';
      row.querySelector('.offer-price strong').textContent = '8\u00a0888\u00a0888 ₽';
      const details = row.querySelector('.offer-flight-details');
      const tag = document.createElement('span');
      tag.className = 'flight-tag charter';
      tag.textContent = 'Чартер';
      details.prepend(tag);
      const note = details.querySelector('small') || details.appendChild(document.createElement('small'));
      note.textContent = 'Цена из текущего поиска · требует подтверждения';
      row.querySelector('.offer-price button').firstChild.textContent = 'Смотреть условия ';
    }
  });
}

// Exercise native Tab scrolling with a large root font, independently of
// the quality-text-200 layout. Only the suffix distinguishes these rooms.
async function checkRoomContext(page,list,width,longTerms,spaced,paragraphs,checkEnding) {
  const actions = list.locator('.grouped-offer button[data-action="offer"]');
  await actions.first().focus();
  for (const [i,key] of [[1,'Tab'],[2,'Tab'],[1,'Shift+Tab']]) {
    await page.keyboard.press(key);
    const state = await actions.nth(i).evaluate(button=>{
      const row = button.closest('.grouped-offer');
      const box = row.closest('#modal-body').getBoundingClientRect();
      const visible = (r,inset=0)=>r.top>=box.top+inset-1 && r.bottom<=box.bottom-inset+1 &&
        r.left>=box.left+inset-1 && r.right<=box.right-inset+1;
      const style = getComputedStyle(button);
      const ring = parseFloat(style.outlineWidth)+parseFloat(style.outlineOffset);
      const range = document.createRange();
      range.selectNodeContents(row.querySelector('.card-room-label').parentNode.lastChild);
      const lines = [...range.getClientRects()].filter(r=>r.width>0);
      const name = range.startContainer;
      range.setStart(name,name.length-name.textContent.split('_').at(-1).length);
      const ending = [...range.getClientRects()].every(r=>visible(r));
      const amount = row.querySelector('.offer-price strong');
      range.selectNodeContents(amount);
      const rect = button.getBoundingClientRect();
      const note = row.querySelector('.offer-flight-details small');
      return {
        single:range.getClientRects().length===1 && amount.scrollWidth<=amount.clientWidth+1,
        hit:button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)),
        keyboard:button.matches(':focus-visible') && ring>0,
        focused:button===document.activeElement && row.dataset.offerKey===button.dataset.key,
        ending, title:lines.every(r=>visible(r)), suffix:visible(lines.at(-1)),
        meal:visible(row.querySelector('.offer-conditions p:not(:has(.card-room-label))').getBoundingClientRect()),
        note:note && visible(note.getBoundingClientRect()),
        ring:visible(button.getBoundingClientRect(),ring),
        price:visible(row.querySelector('.offer-price strong').getBoundingClientRect()),
        operator:visible(row.querySelector('.at21-operator').getBoundingClientRect()),
        date:visible(row.querySelector('.offer-departure').getBoundingClientRect()),
        action:visible(button.getBoundingClientRect())
      };
    });
    // On the shortest phone the name and the action cannot fit together.
    const required = ['focused','price','date','action','ring'];
    if (checkEnding) required.push('ending');
    else if (paragraphs) required.push('meal');
    if (spaced) required.push('single','hit','keyboard');
    if (width>=390 || !spaced) required.push('suffix');
    if (width!==320 && !spaced) required.push('title');
    if (longTerms) required.push('note','operator');
    for (const field of required) assert.ok(state[field],width+' '+key+' '+i+' '+field);
  }
}

async function check(browser,width,height,scale,countA,countB,touch=false,distant=false,names,roomContext) {
  const checkEnding = roomContext==='ending' || roomContext==='selectedEnding';
  const paragraphs = checkEnding || roomContext==='paragraphs' || roomContext==='selectedParagraphs';
  const spaced = paragraphs || roomContext==='spaced' || roomContext==='selected';
  const shortSelected = roomContext==='shortSelected';
  const longTerms = shortSelected || spaced || roomContext==='long' || roomContext==='operator';
  const recorded = inventory(countA,countB,names);
  const page = await browser.newPage({viewport:{width,height},locale:'ru-RU',
    isMobile:width<760,hasTouch:touch || width<760,reducedMotion:'reduce',serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(4500);
  await page.route('**/*',route=>{
    const request = route.request(), url = new URL(request.url());
    if (request.method() !== 'GET' || url.origin !== origin || !url.pathname.startsWith(prefix)) {
      if (request.resourceType() !== 'image') errors.push(request.method()+' '+url.pathname);
      return route.abort();
    }
    const file = url.pathname.slice(prefix.length);
    if (file === 'poisk-turov/') return route.fulfill({contentType:'text/html',body:html});
    if (file === 'visual-search/'+snapshot) return route.fulfill({contentType:'application/json',body:recorded});
    const local = path.join(bundle,file);
    if (file === 'visual-search/app.js') {
      return route.fulfill({contentType:'application/javascript',body:adapter+'\n'+fs.readFileSync(local,'utf8')});
    }
    if (fs.existsSync(local) && fs.statSync(local).isFile()) return route.fulfill({path:local});
    return route.abort();
  });
  const first = s=>page.locator(s).first();
  await page.goto(origin+prefix+'poisk-turov/');
  await first('[data-action="all-offers"]').click();
  if (scale===32 && !roomContext) await page.evaluate(()=>document.documentElement.classList.add('quality-text-200'));
  const list = page.locator('#all-offers-list');
  await list.waitFor();
  await page.addStyleTag({content:'html{font-size:'+scale+'px!important}'});
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  if (roomContext) {
    if (longTerms) await useLongTerms(list);
    if (spaced) {
      await page.addStyleTag({content:`
        #modal-body *, #modal-title {
          line-height:1.5 !important;
          letter-spacing:.12em !important;
          word-spacing:.16em !important;
        }`});
      await list.locator('.at21-operator b').evaluateAll(labels=>{
        for (const label of labels) label.textContent = 'Библио-Глобус';
      });
    }
    if (paragraphs) {
      const hotel = 'Большой загородный отель с видом на горы, набережную и парк у залива';
      await page.evaluate(name=>{
        document.querySelector('#modal-title').textContent = name;
        document.querySelector('.offer-list-context p').textContent = name+' · 7 ночей · 2 взр.';
      },hotel);
      assert.equal(await page.getByRole('dialog',{name:hotel,exact:true}).count(),1);
      await page.addStyleTag({content:'#modal-body p { margin-bottom:2em !important }'});
      await list.locator('.at21-operator b').evaluateAll(labels=>{
        for (const label of labels) label.textContent = 'Длинное имя туроператора';
      });
    }
    if (checkEnding) {
      await list.locator('.grouped-offer .card-room-label').evaluateAll(labels=>{
        for (const [index,label] of labels.entries()) {
          const suffix = index===1 ? 'WEST' : 'SOUTH';
          label.parentNode.lastChild.textContent = ' FAMILY_SUITE_WITH_TWO_BEDROOMS_AND_TERRACE_'+suffix;
        }
      });
    }
    if (shortSelected || roomContext==='selectedEnding' || roomContext==='selected' || roomContext==='selectedParagraphs') {
      await list.locator('.grouped-offer').nth(1).evaluate(row=>{
        row.classList.add('is-selected');
        const badge = document.createElement('span');
        badge.className = 'offer-selected';
        badge.setAttribute('role','status');
        badge.textContent = '✓ Выбран';
        row.querySelector('.offer-departure').append(badge);
        row.querySelector('.offer-price button').firstChild.textContent = 'Смотреть тур ';
      });
    }
    if (shortSelected) {
      await page.evaluate(()=>{
        document.querySelector('#modal-title').textContent = 'Море';
        document.querySelector('.offer-list-context p').textContent = 'Море · 7 ночей · 2 взр.';
        for (const label of document.querySelectorAll('#all-offers-list .at21-operator b')) {
          label.textContent = 'Библио-Глобус';
        }
      });
    }
    if (roomContext==='operator') {
      const name = await list.evaluate(container=>{
        const title = document.querySelector('#modal-title').textContent;
        document.querySelector('.offer-list-context p').textContent = title+' · 7 ночей · 2 взр.';
        for (const label of container.querySelectorAll('.at21-operator b')) {
          label.textContent = 'Длинное имя туроператора';
        }
        return title;
      });
      assert.equal(await page.getByRole('dialog',{name,exact:true}).count(),1);
      assert.ok(await page.locator('.offer-list-context p').isVisible());
    }
    await checkRoomContext(page,list,width,longTerms,spaced,paragraphs,checkEnding);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS room context',width,height,scale,roomContext);
    return;
  }
  if (names) {
    await checkOperators(page,list,names,touch);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS operators',width,scale,names.length);
    return;
  }
  if (distant) {
    await checkDistantInsertion(page,list,touch);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS distant',touch?'touch':'keyboard',width,scale);
    return;
  }
  const expand = list.locator('.group-more');
  const keys = ()=>list.locator('.grouped-offer').evaluateAll(all=>all.map(e=>e.dataset.offerKey));
  const remaining = [countA-4,countB-4];
  while (remaining.some(n=>n>0)) {
    const index = remaining[1]>0 ? 1 : 0;
    const n = remaining[index], add = Math.min(8,n);
    const name = room+(index?'B':'A');
    const action = 'Показать ещё '+(n>8?'8 из '+n:n+' '+(n===1?'тур':n<=4?'тура':'туров'));
    const button = list.getByRole('button',{name:action+' '+name+', Завтраки',exact:true});
    assert.equal(await button.count(),1,await expand.allTextContents());
    const context = button.locator('.at21-more-context');
    assert.equal(await context.count(),Number(countB>0));
    if (countB) assert.equal(await context.innerText(),name+', Завтраки');
    assert.ok(await button.evaluate(e=>{
      const box=document.querySelector('#modal-body');
      return e.clientHeight>=44 && e.scrollWidth<=e.clientWidth+1 && box.scrollWidth<=box.clientWidth+1;
    }));
    const old = await keys();
    if (touch) await button.tap();
    else await button.press(n===9?'Space':'Enter');
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
    const added = (await keys()).filter(k=>!old.includes(k));
    assert.equal(added.length,add);
    if (touch && width===320) await checkReadingOrder(page,added[0]);
    assert.ok(await page.evaluate(()=>{
      const e = document.activeElement, r = e.getBoundingClientRect();
      const box = document.querySelector('#modal-body').getBoundingClientRect();
      return r.top >= box.top-1 && r.bottom <= box.bottom+1 &&
        e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) &&
        !e.closest('article').style.scrollMarginBlockStart;
    }),'new offer focus is obscured');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.key),added[0]);
    remaining[index]-=add;
  }
  assert.equal(await expand.count(),0);
  assert.equal(new Set(await keys()).size,countA+countB);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS groups',touch?'touch':'keyboard',width,scale,countA,countB);
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined});
  try {
    // The last line may contain only one letter of the distinguishing word.
    for (const width of [320,360,390]) {
      for (const mode of ['ending','selectedEnding']) {
        await check(browser,width,701,32,3,3,false,false,null,mode);
      }
    }
    // The meal cannot fit, but the room name fits without its label.
    await check(browser,360,701,32,3,3,false,false,null,'shortSelected');
    // At large text sizes the action can wrap. Keep the meal visible
    // when there is room for it and the entire focus outline.
    for (const [w,h] of [[430,932],[412,915],[480,840]]) {
      await check(browser,w,h,32,3,3,false,false,null,'paragraphs');
    }
    // Reserve the meal above the action on reverse Tab even when the
    // selected hotel uses multiple lines in the pinned header.
    for (const [w,h] of [[390,844],[430,932]]) {
      await check(browser,w,h,24,3,3,false,false,null,'paragraphs');
    }
    for (const [w,h] of [[761,568],[800,680],[820,640],[761,667],
                          [761,701],[861,568],[1101,640],[1280,720]]) {
      for (const mode of ['paragraphs','selectedParagraphs']) {
        await check(browser,w,h,32,3,3,false,false,null,mode);
      }
    }
    await check(browser,761,568,32,3,3,false,false,null,'selected');
    for (const [w,h,size] of [[761,568,32],[800,680,24],[1024,768,32],[1100,640,16]]) {
      await check(browser,w,h,size,3,3,false,false,null,'spaced');
    }
    for (const [w,h,size] of [[320,641,32],[384,568,32],[390,844,32],[1280,720,16],[1440,900,32]]) {
      await check(browser,w,h,size,3,3,false,false,null,'spaced');
    }
    await check(browser,320,568,32,3,3,false,false,null,'operator');
    for (const [w,h,size] of [[320,568,32],[761,568,32],[761,640,16],[761,641,24]]) {
      await check(browser,w,h,size,3,3,false,false,null,'long');
    }
    for (const [w,h] of [[390,844],[430,932],[320,568],[761,568]]) {
      await check(browser,w,h,32,3,3,false,false,null,'standard');
    }
    const names = ['ANEX','Coral Travel','FUN&SUN','Библио-Глобус','LOTI','Тест <А> & Б','Оператор'.repeat(6)];
    for (const [w,h,size] of [[320,568,32],[390,844,16],[430,932,32],[1280,720,16],[1440,900,32]]) {
      await check(browser,w,h,size,names.length,0,w<760,false,names);
    }
    for (const args of [[320,568,32,17,5,true,true],
      [320,568,32,17,5,false,true],[1280,720,16,17,5,false,true],
      [761,568,32,17,5,false,true],[800,680,24,17,5,true],[1100,640,16,13,5],
      [320,568,20,9,0],[390,844,16,17,5],[430,932,16,9,9],
      [320,568,32,13,4],[760,800,20,12,0],[1280,720,16,8,6],[1440,900,16,4,4],
      [320,568,32,17,5,true],[390,844,32,17,5,true],[430,932,16,9,9,true]]) {
      await check(browser,...args);
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
