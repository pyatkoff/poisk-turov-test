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
function inventory(firstCount, secondCount) {
  const data = JSON.parse(fs.readFileSync(path.join(fixtures,snapshot),'utf8'));
  const hotel = data.hotels[0], sample = hotel.offers[0];
  data.hotels = [hotel];
  hotel.offers = Array.from({length:firstCount+secondCount},(_,i)=>{
    const a = i<firstCount;
    const offset = a ? i*2 : (i-firstCount)*2+1;
    return {...sample,key:'demo-'+i,room:room+(a?'A':'B'),price:(100000+offset*100)+' ₽'};
  });
  return JSON.stringify(data);
}

// On a tall room a tap should expose its start. Tab must then reach both
// controls in DOM order, with no extra stop on the way back.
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
  for (const [press,operator] of [['Tab',true],['Tab',false],['Shift+Tab',true],['Tab',false]]) {
    await page.keyboard.press(press);
    const focus = await page.evaluate(()=>{
      const e=document.activeElement, row=e.closest('.grouped-offer');
      const r=e.getBoundingClientRect(), box=document.querySelector('#modal-body').getBoundingClientRect();
      return {
        key:row?.dataset.offerKey,
        control:e.matches('.operator-logo') ? 'logo' : e.dataset.action,
        tooltip:!!row?.querySelector('.operator-tooltip')?.offsetWidth,
        visible:e.matches(':focus-visible') && r.top>=box.top+6 && r.bottom<=box.bottom-6 &&
          e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),
        temporary:row?.hasAttribute('tabindex')
      };
    });
    assert.deepEqual(focus,{key,control:operator?'logo':'offer',tooltip:operator,
      visible:true,temporary:false},press+' after expanding a tall room');
  }
}

async function check(browser,width,height,scale,countA,countB,touch=false) {
  const recorded = inventory(countA,countB);
  const page = await browser.newPage({viewport:{width,height},locale:'ru-RU',
    isMobile:width<760,hasTouch:width<760,reducedMotion:'reduce',serviceWorkers:'block'});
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
  if (scale===32) await page.evaluate(()=>document.documentElement.classList.add('quality-text-200'));
  const list = page.locator('#all-offers-list');
  await list.waitFor();
  await page.addStyleTag({content:'html{font-size:'+scale+'px!important}'});
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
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
    for (const args of [[320,568,20,9,0],[390,844,16,17,5],[430,932,16,9,9],
      [320,568,32,13,4],[760,800,20,12,0],[1280,720,16,8,6],[1440,900,16,4,4],
      [320,568,32,17,5,true],[390,844,32,17,5,true],[430,932,16,9,9,true]]) {
      await check(browser,...args);
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
