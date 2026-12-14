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
const origin = 'https://cards.invalid';
const prefix = '/_preview/search3-design-21/';
const html = fs.readFileSync(path.join(bundle,'poisk-turov/index.php'),'utf8').split('?>\n').at(-1);
const adapter = fs.readFileSync(path.join(fixtures,'fixture-data.js'),'utf8');
const snapshot = 'fixtures/live-search-2026-09-23.json';
const recorded = fs.readFileSync(path.join(fixtures,snapshot));

// Split one recorded inventory into two emissions. One or two galleries'
// photo URLs arrive late. The actual network responses remain intercepted.
function delayedProfile(source,width) {
  const line = "emit({type: 'results', hotels: clone(selectedRows(s))});";
  assert.ok(source.includes(line),'unexpected offline adapter');
  return source.replace(line,`
      const completeRows = clone(selectedRows(s)), initialRows = clone(completeRows);
      initialRows.find(h=>h.id===3678).photos = [];
      // At 390 px a gallery below the reader shrinks by the same amount.
      if (${width}===390) initialRows.find(h=>h.id===4999).photos=completeRows.find(h=>h.id===3678).photos;
      // At 430 px the second strip is behind the sticky search header.
      if (${width}===430) completeRows.find(h=>h.id===5227).photos=completeRows.find(h=>h.id===3678).photos.slice(0,1);
      emit({type:'results',hotels:initialRows});
      await new Promise(resolve=>{window.sendPhotos=resolve;});
      emit({type:'results',hotels:completeRows});
      await new Promise(resolve=>{window.finishResults=resolve;});
  `);
}

async function checkReading(page,card,width) {
  const button = card.locator('.hotel-price > .primary');
  await button.waitFor();
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  await card.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  if (width===430) await button.focus();
  // The reader has stopped swiping before the second batch arrives.
  await page.waitForTimeout(200);
  const position = await button.boundingBox();
  const point = {x:position.x+position.width/2,y:position.y+position.height/2};
  const check = async stage=>{
    const now = await button.boundingBox();
    assert.ok(Math.abs(now.y-position.y)<=1,stage+' moved CTA by '+(now.y-position.y));
    assert.ok(await button.evaluate((e,p)=>e.contains(document.elementFromPoint(p.x,p.y)),point));
    if (width===430) assert.ok(await button.evaluate(e=>e===document.activeElement));
  };
  const paint = ()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  await check('initial state');
  await page.evaluate(()=>window.sendPhotos());
  await page.waitForFunction(()=>!!window.finishResults);
  await paint();
  await check('late profile');
  await page.evaluate(()=>window.finishResults());
  await page.locator('#search-status [data-action="stop-search"]').waitFor({state:'hidden'});
  await paint();
  await check('completed search');
  console.log('PASS late photo URLs, hit target and completion',width);
}

async function offlinePage(browser,width,height,scale,fixture) {
  const page = await browser.newPage({viewport:{width,height},locale:'ru-RU',
    isMobile:width<=760,hasTouch:width<=760,reducedMotion:'reduce',serviceWorkers:'block'});
  const errors = [];
  const sample = JSON.parse(recorded);
  const photos = sample.hotels[0].photos;
  if (scale > 16) {
    const longName = sample.hotels.find(h=>h.id===5483).name;
    sample.hotels[0].name = sample.hotels[1].name = longName;
  }
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(4500);
  await page.route('**/*',route=>{
    const request = route.request(), url = new URL(request.url());
    // Controlled image errors and a local stand-in, never fetch the supplier URL.
    if (request.method()==='GET' && request.resourceType()==='image' && photos.includes(url.href)) {
      return url.href===photos[1] ? route.fulfill({path:path.join(fixtures,'assets/photo-2.jpg')})
        : route.fulfill({status:404,body:''});
    }
    if (request.method() !== 'GET' || url.origin !== origin || !url.pathname.startsWith(prefix)) {
      if (request.resourceType() !== 'image') errors.push(request.method()+' '+url.pathname);
      return route.abort();
    }
    const file = url.pathname.slice(prefix.length);
    if (file === 'poisk-turov/') return route.fulfill({contentType:'text/html',body:html});
    if (file === 'visual-search/'+snapshot) return route.fulfill({contentType:'application/json',body:JSON.stringify(sample)});
    const local = path.join(bundle,file);
    if (file === 'visual-search/app.js') {
      return route.fulfill({contentType:'application/javascript',body:fixture+'\n'+fs.readFileSync(local,'utf8')});
    }
    if (fs.existsSync(local) && fs.statSync(local).isFile()) return route.fulfill({path:local});
    return route.abort();
  });
  return {page,errors};
}

// Keep the same cheapest offer on the last visible hotel. Its second offer
// arrives before the progress banner disappears, with pagination still shown.
async function checkLastVariant(browser,width,height) {
  const line = "emit({type: 'results', hotels: clone(selectedRows(s))});";
  assert.ok(adapter.includes(line));
  const fixture = adapter.replace(line,`
      const batch = clone(selectedRows(s)).filter(h=>h.offers.length>1);
      const first = clone(batch);
      first.find(h=>h.id===3170).offers.sort((a,b)=>a.total-b.total).splice(1);
      emit({type:'results',hotels:first});
      await new Promise(resolve=>{window.addVariants=resolve;});
      emit({type:'results',hotels:batch});
      await new Promise(resolve=>{window.finishResults=resolve;});
  `);
  const {page,errors} = await offlinePage(browser,width,height,16,fixture);
  try {
    await page.goto(origin+prefix+'poisk-turov/');
    await page.waitForFunction(()=>!!window.addVariants);
    await page.selectOption('#sort','price');
    await page.locator('#cards > .load-more-cards').waitFor();
    const card = page.locator('#cards > article').last();
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    await card.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
    const measure = ()=>card.evaluate(e=>{
      const button = e.querySelector('.hotel-price > .primary');
      const r = button.getBoundingClientRect();
      return {id:e.id,key:button.dataset.key,
        y:r.top,x:r.x+r.width/2,center:r.y+r.height/2};
    });
    // Let the deliberate scroll settle before releasing the next batch.
    await page.waitForTimeout(180);
    const start = await measure();
    const stable = async stage=>{
      const next = await measure();
      assert.ok(start.key && next.id===start.id && next.key===start.key);
      assert.ok(Math.abs(next.y-start.y)<=1,stage+' moved the last offer');
      assert.ok(await card.evaluate((e,p)=>e.querySelector('.hotel-price > .primary')
        .contains(document.elementFromPoint(p.x,p.center)),start));
    };
    assert.equal(await card.locator('.card-all-offers').count(),0);
    await stable('before update');
    await page.evaluate(()=>window.addVariants());
    const list = card.locator('.card-all-offers');
    await list.waitFor();
    await stable('additional offer');
    await page.evaluate(()=>window.finishResults());
    await page.locator('#search-status [data-action="stop-search"]').waitFor({state:'hidden'});
    await stable('search completion');
    await list.click({trial:true});
    assert.deepEqual(errors,[]);
  } finally {
    await page.close();
  }
  console.log('PASS late variants on last visible card',width);
}

async function checkInsertion(browser,width,height,mode) {
  const compact = mode==='mixed-visible';
  const edge = mode==='mixed-edge';
  const own = compact || edge || mode==='mixed-own';
  const focused = own || mode==='focus' || mode==='mixed-finish';
  const filtered = own || mode==='finish' || mode==='mixed-finish';
  const mixed = mode.startsWith('mixed');
  const moving = mode==='moving' || mode==='mixed-moving';
  const photoId = own ? 1813 : filtered ? 2123 : 1783;
  // Supply the recorded offers in two batches without altering a single price.
  const line = "emit({type: 'results', hotels: clone(selectedRows(s))});";
  assert.ok(adapter.includes(line));
  const fixture = adapter.replace(line,`
      const inventory = clone(selectedRows(s));
      const initial = clone(inventory.slice(0,-150));
      if (${mixed}) initial.find(h=>h.id===${photoId}).photos=[];
      emit({type:'results',hotels:initial});
      await new Promise(resolve=>{window.moreOffers=resolve;});
      emit({type:'results',hotels:inventory});
      if (${!filtered}) await new Promise(resolve=>{window.endSearch=resolve;});
  `);
  const {page,errors} = await offlinePage(browser,width,height,16,fixture);
  await page.goto(origin+prefix+'poisk-turov/');
  await page.waitForFunction(()=>!!window.moreOffers);
  if (filtered) {
    if (width<=1100) await page.locator('[data-action=filters]:visible').first().click();
    await page.locator('#filter-panel [data-action=star][data-value="3"]').click();
    if (width<=1100) await page.locator('#apply-filters').click();
    await page.waitForFunction(()=>new URLSearchParams(location.search).get('stars')==='3');
  }
  await page.selectOption('#sort','price');
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  const url = page.url();
  const list = ()=>page.locator('#cards article').evaluateAll(els=>els.map(e=>e.id));
  const ids = await list(), id = ids[2];
  const card = page.locator('#'+id), button = card.locator('.hotel-price > .primary');
  await card.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  const gallery = page.locator('#hotel-'+photoId+' .hotel-photos');
  if (mixed) await page.locator('#hotel-'+photoId+' .photo-unavailable').waitFor();
  if (focused) await button.focus();
  if (own) {
    assert.equal(id,'hotel-'+photoId);
    await gallery.evaluate((e,offset)=>{
      const edge = document.getElementById('compact-search').getBoundingClientRect().bottom;
      scrollBy({top:e.getBoundingClientRect().bottom-edge+offset,behavior:'instant'});
    },compact ? -46 : edge ? -20 : 12);
  }
  await page.waitForTimeout(220);
  const strip = mixed && await gallery.boundingBox();
  if (mixed) {
    const header = await page.locator('#compact-search').boundingBox();
    const visible = strip.y+strip.height-header.y-header.height;
    if (compact) assert.ok(Math.abs(visible-46)<=1,'expected visible placeholder centre');
    else if (edge) assert.ok(Math.abs(visible-20)<=1,'expected bottom edge of placeholder');
    else assert.ok(visible<=0,'expected a hidden placeholder');
  }
  const point = await button.evaluate(e=>{
    const r=e.getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2,scroll:scrollY};
  });
  const hit = ()=>button.evaluate((e,p)=>e.contains(document.elementFromPoint(p.x,p.y)),point);
  assert.ok(await hit(),'original target not visible');
  await page.evaluate(scrolling=>{
    if (scrolling) scrollTo({top:scrollY+32,behavior:'instant'});
    window.moreOffers();
  },moving);
  if (filtered) await page.locator('#search-status [data-action=stop-search]').waitFor({state:'hidden'});
  else await page.waitForFunction(()=>!!window.endSearch);
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  const updated = await list();
  assert.equal(updated.indexOf(id),filtered?4:3,'new cheaper hotels must appear before the reader');
  assert.equal(page.url(),url);
  assert.equal(await page.inputValue('#sort'),'price');
  if (mixed) {
    const now = await gallery.boundingBox();
    if (compact) {
      assert.equal(now.height,strip.height,'late gallery displaced a visible action');
      assert.ok(await gallery.locator('.hotel-image-button').isEnabled());
    } else assert.ok(now.height-strip.height>100,'no late gallery');
    if (own) assert.ok(Math.abs(now.y+now.height-strip.y-strip.height)<=1,'photo edge moved');
  }
  if (moving) {
    assert.equal(await page.evaluate(()=>scrollY),point.scroll+32,'manual scrolling interrupted');
  } else {
    const dy = await button.evaluate((e,y)=>{
      const r=e.getBoundingClientRect();
      return r.y+r.height/2-y;
    },point.y);
    assert.ok(Math.abs(dy)<=1,'CTA moved by '+dy+' px');
    assert.ok(await hit(),'old screen coordinates no longer hit the same tour');
    if (focused) assert.ok(await button.evaluate(e=>document.activeElement===e));
  }
  if (!filtered) await page.evaluate(()=>window.endSearch());
  assert.deepEqual(errors,[]);
  console.log('PASS cheaper offers',width,height,mode);
  await page.close();
}

async function check(browser,width,height,scale) {
  const fixture = scale===16 ? delayedProfile(adapter,width) : adapter;
  const {page,errors} = await offlinePage(browser,width,height,scale,fixture);
  const first = s=>page.locator(s).first();
  const activate = button=>width<=760 ? button.tap() : button.click();
  const gallery = first('#hotel-3678');
  const empty = first(width===430 ? '#hotel-4999' : '#hotel-5227');
  await page.goto(origin+prefix+'poisk-turov/');
  if (scale===16) await checkReading(page,empty,width);
  await gallery.locator('.hotel-photos.photo-failed').waitFor();
  await page.addStyleTag({content:'html{font-size:'+scale+'px!important}'});
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  const bounds = locator=>locator.evaluate(e=>{
    const rect = e.getBoundingClientRect();
    return [rect.width,rect.height,rect.top+scrollY];
  });
  for (const card of [gallery,empty]) {
    const title = card.locator('h3 button');
    assert.ok((await bounds(title))[1]>=44,'short title target');
    assert.ok(await title.locator('.icon').isVisible());
    assert.ok(await card.evaluate(e=>[e,e.querySelector('h3 button'),e.querySelector('.hotel-card-name')]
      .every(n=>n.scrollWidth<=n.clientWidth+1 && n.scrollHeight<=n.clientHeight+1)),'card overflow');
  }
  const footprint = await bounds(gallery);
  const position = await bounds(empty);
  assert.ok(await empty.locator('.hotel-image-button').isDisabled());
  assert.ok(await empty.locator('.photo-missing-label').isVisible());
  const next = gallery.locator('.card-photo-arrow.next');
  assert.deepEqual((await bounds(next)).slice(0,2),[44,44]);
  await activate(next);
  await page.waitForFunction(()=>document.querySelector('#hotel-3678 .hotel-image').naturalWidth>0);
  assert.equal(await gallery.locator('.photo-index').textContent(),'2');
  assert.deepEqual(await bounds(gallery),footprint);
  assert.deepEqual(await bounds(empty),position);
  const start = page.url();
  await empty.evaluate(e=>{
    e.scrollIntoView({block:'center',behavior:'instant'});
    e.addEventListener('pointerdown',()=>{window.atPress=e.getBoundingClientRect().top;},{once:true});
  });
  await activate(empty.locator('h3 button'));
  await activate(first('#modal [data-action=close-modal]:visible'));
  await first('#modal[open]').waitFor({state:'hidden'});
  await page.waitForFunction(id=>Math.abs(document.getElementById(id).getBoundingClientRect().top-window.atPress)<1,await empty.getAttribute('id'));
  assert.equal(page.url(),start);
  assert.deepEqual(errors,[]);
  console.log('PASS gallery, empty card and details return',width,height,scale);
  await page.close();
}
async function checkCompact(browser,width,height,scale,single) {
  const fixture = adapter.replace("emit({type: 'results', hotels: clone(selectedRows(s))});",`
      const rows=clone(selectedRows(s)), initial=clone(rows);
      initial.find(h=>h.id===3678).photos=[];
      if (${single}) rows.find(h=>h.id===3678).photos=rows.find(h=>h.id===3678).photos.slice(1,2);
      emit({type:'results',hotels:initial});
      await new Promise(resolve=>{window.sendPhotos=resolve;});
      emit({type:'results',hotels:clone(rows)});
      await new Promise(resolve=>{window.updateAgain=resolve;});
      emit({type:'results',hotels:rows});
  `);
  const {page,errors}=await offlinePage(browser,width,height,scale,fixture);
  const card=page.locator('#hotel-3678'), strip=card.locator('.hotel-photos');
  const action=card.locator('.hotel-price>.primary'), gallery=strip.locator('.hotel-image-button');
  await page.goto(origin+prefix+'poisk-turov/');
  await page.waitForFunction(()=>!!window.sendPhotos);
  await page.addStyleTag({content:'html{font-size:'+scale+'px!important}'});
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  await card.evaluate(e=>scrollBy({top:e.getBoundingClientRect().top-135,behavior:'instant'}));
  await page.waitForTimeout(200);
  const initial=await strip.boundingBox(), top=(await action.boundingBox()).y;
  assert.ok(await gallery.isDisabled());
  const verify=async()=>{
    const box=await gallery.boundingBox();
    assert.ok(box.height>=44 && Math.abs(box.height-initial.height)<=1,'late gallery height');
    assert.ok(Math.abs((await action.boundingBox()).y-top)<=1,'offer action moved');
    assert.ok(await gallery.evaluate(e=>e.scrollWidth<=e.clientWidth+1 && e.scrollHeight<=e.clientHeight+1),'thumbnail overflow');
    assert.equal(await strip.locator('.photo-count').isVisible(),!single);
    assert.equal(await strip.locator('.card-photo-arrow:visible').count(),0);
  };
  await page.evaluate(()=>window.sendPhotos());
  await page.waitForFunction(()=>!!window.updateAgain);
  if(single) await page.waitForFunction(()=>document.querySelector('#hotel-3678 .hotel-image').naturalWidth>0);
  else await card.locator('.hotel-photos.photo-failed').waitFor();
  await verify();
  await page.evaluate(()=>window.updateAgain());
  await page.locator('#search-status [data-action=stop-search]').waitFor({state:'hidden'});
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  await verify();
  await gallery.focus();
  await gallery.press('Enter');
  const stage=page.locator('.gallery-stage[data-hotel-id="3678"]');
  await stage.waitFor();
  if(!single) await stage.locator('[data-action=gallery-next]').click();
  await page.waitForFunction(()=>document.querySelector('#gallery-image').naturalWidth>0);
  await page.keyboard.press('Escape');
  await page.locator('#modal[open]').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement===document.querySelector('#hotel-3678 .hotel-image-button'));
  await verify();
  assert.deepEqual(errors,[]);
  console.log('PASS late thumbnail, rerender, keyboard gallery and return',width,height,scale,single);
  await page.close();
}

// The application restores the card's top, even if larger text moved
// the original action below the persistent navigation.
async function checkListReturn(browser,width,height,back) {
  const {page,errors} = await offlinePage(browser,width,height,16,adapter);
  await page.goto(origin+prefix+'poisk-turov/');
  const button = page.locator('#hotel-3678 [data-action="all-offers"]').first();
  await button.waitFor();
  const url = page.url();
  const frames = ()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
  const visible = ()=>button.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return [r.top+2,r.top+r.height/2,r.bottom-2].every(y=>
      el.contains(document.elementFromPoint(r.left+r.width/2,y)));
  });
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  await button.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await frames();
  assert.ok(await visible());
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).fontSize),'16px');
  await button.tap();
  await page.locator('#modal[open]').waitFor();
  await page.addStyleTag({content:'html{font-size:32px!important}'});
  await frames();
  if (back) await page.goBack();
  else await page.locator('#modal [data-action="close-modal"]:visible').first().tap();
  await page.locator('#modal[open]').waitFor({state:'hidden'});
  await frames();
  assert.equal(page.url(),url);
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).fontSize),'32px');
  assert.equal(await page.locator('#hotel-3678 .current-card-selection').count(),0);
  assert.ok(await button.evaluate(el=>el===document.activeElement));
  assert.ok(await visible(),'the list action should clear the bottom navigation');
  const y = await page.evaluate(()=>scrollY);
  await page.evaluate(()=>scrollBy({top:-60,behavior:'instant'}));
  await frames();
  assert.equal(await page.evaluate(()=>scrollY),y-60);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS list return with enlarged text',width,back);
}

async function checkListGuards(browser) {
  const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  await page.route('**/*',r=>r.abort());
  await page.setContent(`<!doctype html><style>
    body{margin:0;height:3000px;overflow-anchor:none}
    #cards{padding-top:1200px}
    .mobile-bottom{position:fixed;inset:auto 0 0;height:68px}
    button{display:block;height:48px}
    </style><div id="cards"><article class="hotel-card" id="hotel-1">
      <button data-action="all-offers">Туры списком</button>
    </article></div><footer class="mobile-bottom"></footer>`);
  await page.addScriptTag({path:path.join(bundle,'visual-search/ui.js')});
  for (const mode of ['selection','gesture','focus','same','visible','hidden']) {
    const shift = await page.evaluate(async mode=>{
      const button=document.querySelector('button');
      const card=button.closest('article');
      card.querySelector('section')?.remove();
      document.documentElement.style.fontSize='16px';
      scrollTo(0,800);
      button.focus({preventScroll:true});
      button.click();
      if (mode!=='same') document.documentElement.style.fontSize='32px';
      if (mode!=='visible') scrollTo(0,400);
      if (mode==='focus') button.blur();
      const start=scrollY;
      dispatchEvent(new PopStateEvent('popstate'));
      if (mode==='selection') card.insertAdjacentHTML('beforeend','<section class="current-card-selection"></section>');
      if (mode==='gesture') dispatchEvent(new WheelEvent('wheel'));
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
      return scrollY-start;
    },mode);
    assert.equal(shift,mode==='hidden'?84:0,mode);
  }
  await page.close();
  console.log('PASS list return respects selection, gestures, focus and visible actions');
}

// The host restores the tapped hotel's original Y on history traversal.
// A cheaper result arrives while the phone is turned. Check both directions
// and leave the host in charge for mouse windows and wide tablets.
async function checkRotatedReturn(browser, startWide, hasTouch=true, shortSide=390) {
  const portrait = {width:shortSide,height:844};
  const landscape = {width:844,height:shortSide};
  const start = startWide ? landscape : portrait;
  const end = startWide ? portrait : landscape;
  const page = await browser.newPage({viewport:start,hasTouch});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><style>
    body {margin:0;height:4000px;overflow-anchor:none}
    #compact-search {position:fixed;inset:0 0 auto;height:74px}
    .mobile-bottom {position:fixed;inset:auto 0 0;height:68px}
    #cards {padding-top:1200px}
    .current-card-selection {height:190px}
    @media (orientation:portrait) {#cards {padding-top:2400px}}
    </style><header id="compact-search"></header><div id="cards">
      <article id="hotel-4" class="hotel-card"><button data-action="hotel-details">Hotel</button></article>
    </div><footer class="mobile-bottom"></footer>`);
  await page.evaluate(()=>addEventListener('popstate',()=>requestAnimationFrame(()=>{
    const card = document.getElementById('hotel-4');
    scrollBy(0,card.getBoundingClientRect().top-window.originalTop);
  })));
  await page.addScriptTag({path:path.join(bundle,'visual-search/ui.js')});
  const frames = () => page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
  if (!hasTouch) {
    // A full-width window can be snapped to one side during a quote or
    // after closing it. Never pull a reader back after explicit input.
    for (const mode of ['during','after','wheel','changed','hidden','blurred','scrolled']) {
      const full = {width:1280,height:720}, half = {width:640,height:720};
      await page.setViewportSize(full);
      await page.evaluate(()=>{
        document.getElementById('cards').style.removeProperty('margin-top');
        document.getElementById('cards').innerHTML='<article id="hotel-4" class="hotel-card"><button data-action="hotel-details">Hotel</button></article>';
        window.originalTop=210;
        scrollTo(0,990);
      });
      await page.locator('button').click();
      if (mode==='during') await page.setViewportSize(half);
      await page.evaluate(hidden=>{
        const card=document.getElementById('hotel-4');
        if (hidden) window.originalTop=-230;
        card.insertAdjacentHTML('afterbegin','<section class="current-card-selection" data-selected-key="anex%3Aoffer"></section>');
        card.querySelector('button').focus({preventScroll:true});
        dispatchEvent(new PopStateEvent('popstate'));
      },mode==='hidden');
      await frames();
      const panel = page.locator('.current-card-selection');
      if (mode==='wheel') {
        await page.mouse.wheel(0,130);
        await page.waitForFunction(()=>scrollY>990);
      }
      if (mode==='changed') await panel.evaluate(el=>el.dataset.selectedKey='anex%3Aother');
      if (mode==='blurred') await page.locator('button').evaluate(el=>el.blur());
      if (mode==='scrolled') {
        await page.evaluate(()=>scrollBy(0,90));
        await frames();
      }
      const y = await page.evaluate(()=>scrollY);
      await page.setViewportSize(mode==='during'?full:half);
      await frames();
      if (mode==='during'||mode==='after') {
        assert.equal((await panel.boundingBox()).y,210,mode);
        // Model native scroll anchoring after a preceding result grows.
        if (mode==='after') {
          await page.evaluate(()=>{
            document.getElementById('cards').style.marginTop='100px';
            scrollBy(0,100);
          });
          await frames();
          assert.equal((await panel.boundingBox()).y,210,mode);
        }
        await page.setViewportSize(full);
        await frames();
        assert.equal((await panel.boundingBox()).y,210,mode);
      } else assert.equal(await page.evaluate(()=>scrollY),y,mode);
    }
  }
  const phone = hasTouch && shortSide===390;
  for (const mode of phone ? ['return','visible','swipe','changed'] : ['excluded']) {
    const initial = mode==='visible' ? 100 : startWide ? -110 : 470;
    await page.evaluate(y=>{
      document.getElementById('cards').innerHTML='<article id="hotel-4" class="hotel-card"><button data-action="hotel-details">Hotel</button></article>';
      window.originalTop=y;
      // A tall card can begin above the viewport while its action is visible.
      if (y<0) document.querySelector('button').style.marginTop='240px';
      scrollTo(0,document.getElementById('hotel-4').getBoundingClientRect().top+scrollY-y);
    },initial);
    const button = page.locator('button');
    if (hasTouch) await button.tap();
    else await button.click();
    await page.setViewportSize(end);
    await page.evaluate(()=>{
      const card=document.getElementById('hotel-4');
      card.insertAdjacentHTML('beforebegin','<article class="hotel-card" id="hotel-9" style="height:300px"></article>');
      card.insertAdjacentHTML('afterbegin','<section class="current-card-selection" data-selected-key="offer-1"></section>');
      card.querySelector('button').focus({preventScroll:true});
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await frames();
    const panel = page.locator('.current-card-selection');
    const box = await panel.boundingBox();
    if (!phone) {
      assert.equal(box.y,initial,'ordinary window resize');
      continue;
    }
    assert.ok(box.y>=74 && box.y+box.height<=end.height-68,mode);
    if (mode==='visible') assert.equal(box.y,initial);
    if (mode==='swipe') await page.mouse.wheel(0,120);
    if (mode==='changed') await panel.evaluate(el=>el.dataset.selectedKey='offer-2');
    await frames();
    const y = await page.evaluate(()=>scrollY);
    await page.setViewportSize(start);
    await frames();
    if (mode==='swipe'||mode==='changed') assert.equal(await page.evaluate(()=>scrollY),y);
    else {
      const restored = await panel.boundingBox();
      assert.ok(restored.y>=74 && restored.y+restored.height<=start.height-68,mode);
    }
  }
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS selected hotel after rotation', {startWide,hasTouch,shortSide});
}

async function checkListFit(browser,width,height) {
  const page = await browser.newPage({viewport:{width,height},serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><body style="height:4000px;overflow-anchor:none">
    <main id="cards" style="display:block;padding-top:1300px;width:${width<760?356:930}px">
      <article id="hotel-5" class="hotel-card" style="display:block">
        <section class="current-card-selection" data-selected-key="anex%3Aoffer">
          <div class="card-selection-copy">Ваш выбор</div>
          <div class="card-selection-price"><span>Цена и условия требуют проверки</span>
            <strong>121 000 ₽</strong><small>Цена из выдачи · требует проверки</small></div>
          <button class="secondary" data-card-selection="true" data-action="offer"
                  data-key="anex%3Aoffer">Продолжить выбор</button>
          <div class="card-selection-trip">27 дек · 7 ночей<p>Перелёт — в деталях тура</p></div>
        </section>
        <div class="hotel-photos"><div class="hotel-image-wrap"></div></div>
        <button data-action="all-offers" style="display:block;height:42px">Туры списком</button>
      </article>
    </main></body>`);
  for (const css of ['styles.css','ui.css']) {
    await page.addStyleTag({path:path.join(bundle,'visual-search',css)});
  }
  await page.addScriptTag({path:path.join(bundle,'visual-search/ui.js')});
  for (const mode of ['visible','outside','wheel','changed','fit']) {
    const result = await page.evaluate(async mode=>{
      const frame = ()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
      const panel = document.querySelector('section');
      const button = document.querySelector('[data-action="all-offers"]');
      const rect = el=>el.getBoundingClientRect();
      const target = innerHeight + (mode==='visible' ? -10 : mode==='outside' ? 50 : 21);
      scrollBy({top:rect(button).bottom-target,behavior:'instant'});
      await frame();
      const y = scrollY, top = rect(panel).top, bottom = rect(button).bottom;
      button.focus({preventScroll:true});
      button.click();
      dispatchEvent(new PopStateEvent('popstate'));
      if (mode==='wheel') dispatchEvent(new WheelEvent('wheel'));
      if (mode==='changed') panel.dataset.selectedKey = 'anex%3Aother';
      await frame();
      const after = rect(button).bottom;
      const stable = y===scrollY && top===rect(panel).top;
      panel.dataset.selectedKey = 'anex%3Aoffer';
      const copy = panel.cloneNode(true);
      copy.classList.remove('at21-tight');
      panel.replaceWith(copy);
      await frame();
      return {stable,top,bottom,after,replaced:rect(button).bottom};
    },mode);
    assert.ok(result.stable && result.top>0,JSON.stringify(result));
    assert.equal(result.replaced,result.after,mode);
    if (mode==='fit') assert.ok(result.after<=height-4,JSON.stringify(result));
    else assert.equal(result.after,result.bottom,mode);
  }
  await page.close();
  console.log('PASS both list actions fit without scrolling',width);
}

async function checkMobileMeal(browser, stacked=false) {
  const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><html style="font-size:${stacked ? 20 : 16}px"><body style="height:4000px">
    <div id="compact-search" style="position:fixed;inset:0 0 auto;height:${stacked ? 89 : 75}px;background:white;z-index:9"></div>
    <main id="cards" style="display:block;padding-top:1300px;width:${stacked ? 350 : 358}px">
      <article id="hotel-5" class="hotel-card">
        <section class="current-card-selection" data-selected-key="anex%3Aoffer">
          <div class="card-selection-copy"><p>Номер · Балкон · Всё включено</p></div>
          <div class="card-selection-price">${stacked
            ? '<span>Цена и условия требуют проверки</span><strong>1&nbsp;238&nbsp;000&nbsp;₽</strong><small>Цена из выдачи · требует проверки</small>'
            : '<strong>123 000 ₽</strong>'}</div>
          <button class="secondary" data-card-selection="true" data-action="offer" data-key="anex%3Aoffer"
            aria-label="Отель, Номер · Балкон, Всё включено, 26 дек">Продолжить выбор</button>
          <div class="card-selection-trip"><p>26 дек → 2 янв</p>${stacked ? "<p>2 взрослых</p>" : ""}<p>Перелёт — в деталях тура</p></div>
        </section>
        <div class="card-minimum-offer" data-minimum-key="tourvisor%3Aother">
          <p class="card-meal-line"><span>Завтраки</span></p>
        </div>
      </article>
    </main></body></html>`);
  for (const css of ['styles.css','ui.css']) {
    await page.addStyleTag({path:path.join(bundle,'visual-search',css)});
  }
  await page.addScriptTag({path:path.join(bundle,'visual-search/ui.js')});
  const hint = stacked ? 'Цена из поиска' : 'Перелёт — в деталях тура';
  const selector = stacked ? '.card-selection-price span' : '.card-selection-trip p:last-child';
  const line = page.locator(selector);
  const result = await page.evaluate(async ({selector,stacked})=>{
    const frame = ()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const rect = sel=>document.querySelector(sel).getBoundingClientRect();
    const geometry = ()=>[scrollY,rect('article').bottom,stacked ? rect('section').height : rect('button').top,rect('button').width,
      rect('button').height,rect('.card-selection-trip').height];
    const original = document.querySelector('section').outerHTML;
    const labels = [];
    for (const meal of ['Всё включено','Завтраки','Ультра всё включено с дополнительным ужином','Всё включено']) {
      document.querySelector('section').outerHTML = original.replaceAll('Всё включено',meal);
      await frame();
      scrollBy({top:stacked ? rect('section').bottom-269 : rect('button').top-80,behavior:'instant'});
      await frame();
      const before = geometry();
      document.querySelector('button').click();
      dispatchEvent(new PopStateEvent('popstate'));
      await frame();
      const line = document.querySelector(selector);
      if (stacked) {
        const price = rect('.card-selection-price');
        if (price.top < 89 || price.bottom > rect('button').top || rect('button').bottom > innerHeight ||
            line.scrollWidth > line.clientWidth) throw Error(JSON.stringify([price,rect('button'),meal]));
      }
      if (rect('.card-selection-copy p').bottom > 75 || rect('.card-selection-trip p:last-child').top < (stacked ? 89 : 75) ||
          JSON.stringify(before) !== JSON.stringify(geometry())) {
        throw Error(JSON.stringify([meal,before,geometry(),line.innerText]));
      }
      labels.push(line.innerText);
    }
    document.querySelector('section').outerHTML = original;
    await frame();
    return labels;
  },{selector,stacked});
  const both = stacked ? hint + ' · Всё включено' : 'Всё включено · ' + hint;
  assert.deepEqual(result,[both,hint,hint,both]);
  assert.equal(await line.innerText(),both);
  await page.setViewportSize({width:430,height:932});
  await page.waitForFunction(({selector,hint})=>document.querySelector(selector).innerText===hint,{selector,hint});
  assert.equal(await page.locator('.at21-stacked').count(),0);
  await page.close();
  console.log(stacked ? 'PASS stacked price and meal clear the header without moving the hotel' :
    'PASS mobile hidden meal fits next to the flight hint without moving the button');
}

async function checkReturnCaption(browser, fromList=false) {
  const page = await browser.newPage({viewport:{width:430,height:932},serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><html style="font-size:32px"><body style="height:4000px">
    <main id="cards" style="display:block;padding-top:1300px;width:398px">
      <article id="hotel-5" class="hotel-card">
        <section class="current-card-selection" data-selected-key="anex%3Aoffer">
          <div class="card-selection-copy">Ваш выбор</div>
          <div class="card-selection-price"><span>Цена и условия требуют проверки</span><strong>123 000 ₽</strong>
            <small>Цена из выдачи · требует проверки</small></div>
          <button class="secondary" data-card-selection="true" data-action="offer"
                  data-key="anex%3Aoffer">Продолжить выбор</button>
          <div class="card-selection-trip">26 дек · 7 ночей · 2 взрослых</div>
        </section>
        <button ${fromList ? 'data-action="all-offers"' : 'data-card-entry="true"'}>Туры списком</button>
      </article>
    </main></body></html>`);
  for (const css of ['styles.css','ui.css']) {
    await page.addStyleTag({path:path.join(bundle,'visual-search',css)});
  }
  const markup = await page.locator('section').evaluate(el=>el.outerHTML);
  await page.addScriptTag({path:path.join(bundle,'visual-search/ui.js')});
  const result = await page.evaluate(async markup=>{
    const frame = ()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
    const rect = sel=>document.querySelector('section '+sel).getBoundingClientRect();
    const visible = ()=>rect('strong').top >= 0 && rect('span').top >= rect('strong').bottom &&
      rect('span').bottom < innerHeight && rect('button').top >= 0;
    const geometry = ()=>[scrollY,rect('.card-selection-price').height,rect('button').top,
      document.querySelector('article').getBoundingClientRect().bottom];
    const replace = async html=>{
      document.querySelector('section').outerHTML = html;
      await frame();
    };
    const back = async offset=>{
      scrollBy({top:rect('span').top+offset,behavior:'instant'});
      await frame();
      const start = geometry();
      const trigger = document.querySelector('article > button');
      trigger.focus({preventScroll:true});
      trigger.click();
      dispatchEvent(new PopStateEvent('popstate'));
      await frame();
      return start;
    };
    const start = await back(24);
    const first = visible();
    await replace(markup);
    const gallery = visible(), end = geometry();
    await replace(markup.replace('Цена из выдачи · требует проверки','Особые условия'));
    const specific = rect('span').top < rect('strong').top;
    await replace(markup);
    await back(rect('.card-selection-price').height - 20);
    return {first,gallery,start,end,specific,limited:rect('span').top < rect('strong').top};
  },markup);
  assert.deepEqual(result.end,result.start);
  assert.ok(result.first && result.gallery && result.specific && result.limited,JSON.stringify(result));
  await page.close();
  console.log('PASS returned search price and label fit together without moving the action');
}

async function checkFilterClearance(browser) {
  const page = await browser.newPage({viewport:{width:1101,height:720},serviceWorkers:'block'});
  await page.route('**/*',r=>r.abort());
  await page.setContent(`<!doctype html><body>
    <div id="compact-search" class="compact-search" style="height:73px"></div>
    <main style="display:grid;grid-template-columns:260px 1fr;align-items:start">
      <aside id="filter-panel" class="filter-panel">
        <div class="filter-top"><h3>Фильтры</h3><button class="text-button filter-desktop-reset">Сбросить</button></div>
        <div style="height:1400px"></div><button id="end">Последний фильтр</button>
      </aside>
      <div id="cards" style="height:2500px"></div>
    </main></body>`);
  for (const css of ['styles.css','ui.css']) {
    await page.addStyleTag({path:path.join(bundle,'visual-search',css)});
  }
  await page.addScriptTag({path:path.join(bundle,'visual-search/ui.js')});
  const positions = await page.evaluate(async ()=>{
    const panel = document.querySelector('#filter-panel');
    const summary = document.querySelector('#compact-search');
    const frame = ()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const clear = el=>{
      const r = el.getBoundingClientRect();
      return [2,r.height/2,r.height-2].every(d=>el.contains(document.elementFromPoint(r.left+r.width/2,r.top+d)));
    };
    scrollTo({top:650,behavior:'instant'});
    const rows = [];
    // Font changes and a newly wrapped route need not trigger scroll or resize.
    for (const height of [73,103,0,148]) {
      summary.hidden = !height;
      summary.style.height = height+'px';
      panel.scrollTop = 0;
      await frame();
      const {top,bottom} = panel.getBoundingClientRect();
      const controls = clear(panel.querySelector('h3')) && clear(panel.querySelector('button'));
      panel.scrollTop = panel.scrollHeight;
      await frame();
      rows.push([top,innerHeight-bottom,controls,clear(panel.querySelector('#end')),scrollY]);
    }
    return rows;
  });
  assert.deepEqual(positions,[88,111,88,156].map(top=>[top,16,true,true,650]));
  await page.setViewportSize({width:1100,height:720});
  const drawer = await page.locator('#filter-panel').evaluate(panel=>{
    panel.classList.add('open');
    panel.style.setProperty('--filter-viewport-top','7px');
    return [getComputedStyle(panel).position,getComputedStyle(panel).top];
  });
  assert.deepEqual(drawer,['fixed','7px']);
  await page.locator('#filter-panel').evaluate(panel=>panel.classList.remove('open'));
  await page.setViewportSize({width:1101,height:720});
  await page.waitForFunction(()=>document.querySelector('#filter-panel').getBoundingClientRect().top===156);
  await page.close();
  console.log('PASS sticky filter clearance, internal scroll and drawer');
}

async function checkBrief(browser, mobile, origin='Москва') {
  const viewport = mobile ? {width:320,height:700} : {width:1280,height:720};
  const page = await browser.newPage({viewport,serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  // The fallback font can fit a route that wraps with the shipped typeface.
  await page.route(/^https:\/\/fixture\.invalid\/assets\/inter-(?:latin|cyrillic(?:-ext)?)\.woff2$/,route=>
    route.fulfill({path:path.join(bundle,'visual-search','assets',path.basename(route.request().url())),
      headers:{'Access-Control-Allow-Origin':'*'}}));
  await page.setContent(`<!doctype html><html style="font-size:${mobile?24:32}px">
    <head><base href="https://fixture.invalid/"></head>
    <body class="${mobile?'mobile-results':''}" style="height:4000px">
      <div class="compact-search" id="compact-search">
        <div class="wrap">
          <div class="compact-route-block"><strong>${origin} → Турция</strong>
            <span>Вылет 26 дек · 7 ночей · 2 взрослых</span></div>
          <button class="secondary" data-action="top">Изменить поиск</button>
        </div>
      </div>
      <main id="cards" style="display:block;padding-top:1300px;width:${mobile?300:930}px">
        <article id="hotel-5" class="hotel-card">
          <section class="current-card-selection" data-selected-key="anex%3Aoffer">
            <div class="card-selection-copy">Ваш выбор<br>Номер с видом на море</div>
            <div class="card-selection-price"><span>Цена из поиска</span><strong>123 000 ₽</strong>
              <small>Проверка цены и условий — в деталях</small></div>
            <button class="secondary" data-card-selection="true" data-action="offer"
                    data-key="anex%3Aoffer">Продолжить выбор</button>
            <div class="card-selection-trip">26 дек · 7 ночей · 2 взрослых<p>Перелёт — в деталях тура</p></div>
          </section>
          <button data-card-entry="true" data-action="offer">Номера и цены</button>
        </article>
      </main>
      <div class="mobile-bottom"><button data-action="top">Изменить поиск</button></div>
    </body></html>`);
  for (const css of ['styles.css','ui.css']) {
    await page.addStyleTag({path:path.join(bundle,'visual-search',css)});
  }
  const inter = await page.evaluate(async ()=>{
    const fonts = await document.fonts.load('bold 32px Inter','Турция');
    await document.fonts.ready;
    return fonts.some(font=>font.status==='loaded');
  });
  assert.ok(inter,'Load the bundled Cyrillic font for header measurements');
  await page.addScriptTag({path:path.join(bundle,'visual-search/ui.js')});
  const result = await page.evaluate(async mobile=>{
    const frame = ()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
    const panel = document.querySelector('section');
    const header = document.querySelector('#compact-search');
    const button = panel.querySelector('button');
    const edit = document.querySelector(mobile?'.mobile-bottom [data-action=top]':'#compact-search [data-action=top]');
    const box = el=>el.getBoundingClientRect();
    const hit = el=>{
      const r = box(el);
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    };
    scrollBy({top:box(panel).bottom-(mobile?130:123),behavior:'instant'});
    await frame();
    const y = scrollY, start = box(panel), bar = box(header).bottom;
    document.querySelector('[data-card-entry]').click();
    dispatchEvent(new PopStateEvent('popstate'));
    await frame();
    const stable = scrollY===y && box(panel).top===start.top && box(panel).height===start.height;
    const route = header.querySelector('strong');
    const details = route.nextElementSibling;
    const fits = mobile || (box(route).right < box(details).left && box(details).right < box(edit).left &&
      box(edit).right <= document.documentElement.clientWidth && header.scrollWidth <= header.clientWidth);
    const visible = fits && hit(button) && hit(edit) && box(button).top>=Math.max(0,box(header).bottom);
    scrollBy({top:-8,behavior:'instant'});
    await frame();
    const near = hit(button);
    scrollBy({top:-150,behavior:'instant'});
    await frame();
    return {stable,visible,near,restored:bar===box(header).bottom && hit(button)};
  },mobile);
  assert.deepEqual(result,{stable:true,visible:true,near:true,restored:true},JSON.stringify(viewport));
  // Without a second edit control, or with a route that still wraps,
  // the original header must remain available.
  const fallback = await page.evaluate(async mobile=>{
    const panel = document.querySelector('section');
    panel.classList.remove('at21-resume');
    if (mobile) document.querySelector('.mobile-bottom').remove();
    else document.querySelector('.compact-route-block strong').textContent = 'Санкт-Петербург → Турция '.repeat(3);
    scrollBy({top:panel.getBoundingClientRect().bottom-(mobile?130:123),behavior:'instant'});
    const header = document.querySelector('#compact-search');
    const start = header.getBoundingClientRect().bottom;
    document.querySelector('[data-card-entry]').click();
    dispatchEvent(new PopStateEvent('popstate'));
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
    return !header.classList.contains('at21-brief') && header.getBoundingClientRect().bottom===start;
  },mobile);
  assert.ok(fallback);
  if (!mobile && origin==='Санкт-Петербург') {
    // A long destination can wrap in both the summary and the hotel.
    // Verify actual pointer targets before Playwright can scroll them into view.
    const wrapped = await page.evaluate(async ()=>{
      const frame = ()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
      const header = document.querySelector('#compact-search');
      const route = header.querySelector('strong');
      const edit = header.querySelector('button');
      const card = document.querySelector('article');
      const entry = card.querySelector('[data-card-entry]');
      let panel = card.querySelector('section');
      panel.classList.remove('at21-resume');
      const clean = panel.cloneNode(true);
      entry.insertAdjacentHTML('beforebegin',`
        <div class="hotel-photos"><div class="hotel-image-wrap"><button>Фото</button></div></div>
        <div class="hotel-info-top"><div style="height:210px">Отель</div>
          <div class="rating-block"><strong>4,7</strong></div></div>
        <div class="hotel-facts" style="min-height:370px">Условия</div>`);
      const photo = card.querySelector('.hotel-image-wrap');
      const box = el=>el.getBoundingClientRect();
      const exposed = el=>{
        const r = box(el);
        return [2,r.height/2,r.height-2].every(d=>el.contains(document.elementFromPoint(r.x+r.width/2,r.y+d)));
      };
      const result = [];
      for (const mode of ['cropped','photo','repaint','missing']) {
        // With enlarged text, even the top of a tall photo can be offscreen.
        const cropped = mode === 'cropped';
        const repaint = mode === 'repaint';
        const missing = mode === 'missing';
        card.classList.toggle('no-hotel-photo', missing);
        photo.parentElement.classList.toggle('photo-unavailable', missing);
        photo.innerHTML = missing ? '<span class="photo-missing-label">Нет фотографий</span>' : '<button>Фото</button>';
        card.querySelector('.hotel-info-top > div').style.height = cropped ? '450px' : repaint ? '210px' : '90px';
        route.textContent = repaint ? 'Санкт-Петербург → Турция' : 'Санкт-Петербург → Объединённые Арабские Эмираты';
        panel.replaceWith(clean.cloneNode(true));
        panel = card.querySelector('section');
        if (cropped) {
          panel.querySelector('.card-selection-copy').innerHTML = '<p>Стандарт · Балкон · Всё включено</p>';
          panel.querySelector('button').insertAdjacentHTML('beforeend',' <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"></svg>');
          panel.querySelector('button').setAttribute('aria-label','Продолжить выбранный тур: Отель, Стандарт · Балкон, Всё включено, 26 дек');
          panel.querySelector('.card-selection-trip').innerHTML = '<p>26 дек → 2 янв</p><p>Перелёт — в деталях тура</p>';
          entry.insertAdjacentHTML('afterend', `
            <div hidden class="card-minimum-offer" data-minimum-key="tourvisor%3Aother">
              <p class="card-meal-line"><span>Завтраки</span></p>
            </div>`);
        }
        await frame();
        scrollBy({top:box(panel).bottom - (cropped ? -170 : repaint ? 123 : 59),behavior:'instant'});
        await frame();
        if (cropped && box(photo).top >= 0) throw Error('Expected a cropped gallery');
        const y = scrollY, top = box(card).top, end = box(photo).bottom;
        entry.click();
        dispatchEvent(new PopStateEvent('popstate'));
        await frame();
        if (repaint) {
          route.textContent = 'Санкт-Петербург → Объединённые Арабские Эмираты';
          panel.replaceWith(clean.cloneNode(true));
          panel = card.querySelector('section');
          scrollBy({top:150,behavior:'instant'});
          requestAnimationFrame(()=>scrollTo({top:y,behavior:'instant'}));
          await frame();
          await frame();
        }
        const button = panel.querySelector('button');
        const first = exposed(button);
        const anchored = () => scrollY === y && Math.abs(box(card).top - top) <= 1 &&
          Math.abs(box(photo).bottom - end) <= 1;
        const initialPosition = anchored();
        if (cropped) {
          if (!button.innerText.replace(/\s+/g,' ').includes('Всё включено') ||
              button.scrollWidth > button.clientWidth) throw Error('Missing or clipped selected meal');
          card.querySelector('.card-minimum-offer').remove();
          // Scrolling back to the selection must not expose a tall empty band.
          scrollBy({top:-50,behavior:'instant'});
          await frame();
          if (scrollY !== y - 50 || Math.abs(box(button).top - box(header).bottom - 8) > 1 ||
              Math.abs(box(photo).top - box(button).bottom - 8) > 1) throw Error('Action separated from photo');
          scrollBy({top:-300,behavior:'instant'});
          await frame();
          const gap = box(button).top - box(panel).bottom;
          if (scrollY !== y - 350 || gap < 0 || gap > 9 || !exposed(button) ||
              Math.abs(box(photo).bottom - end - 350) > 1) throw Error('Empty strip above photo: '+gap);
          scrollTo({top:y,behavior:'instant'});
          await frame();
          if (!anchored() || !exposed(button)) throw Error('Lost action after manual scroll');
        }
        if (missing) {
          // A small scroll should not immediately hide the action under the header.
          scrollBy({top:32,behavior:'instant'});
          await frame();
          const label = photo.querySelector('.photo-missing-label');
          if (scrollY !== y + 32 || !exposed(button) || box(button).bottom > box(label).top ||
              label.scrollWidth > label.clientWidth + 1) throw Error('Clipped placeholder or resume action');
          scrollTo({top:y,behavior:'instant'});
          await frame();
        }
        // The gallery can also move the hotel down before restoring scroll.
        panel.replaceWith(clean.cloneNode(true));
        panel = card.querySelector('section');
        scrollBy({top:-76,behavior:'instant'});
        requestAnimationFrame(()=>scrollTo({top:y,behavior:'instant'}));
        await frame();
        await frame();
        const restored = panel.querySelector('button');
        const second = exposed(restored);

        restored.click();
        dispatchEvent(new PopStateEvent('popstate'));
        await frame();
        result.push({
          visible:exposed(card.querySelector('.rating-block strong')) &&
            box(card.querySelector('.rating-block')).top >= box(header).bottom &&
            first && second && exposed(restored) && exposed(edit) && exposed(route) && exposed(route.nextElementSibling),
          stable:initialPosition && anchored(),
          space:box(restored).bottom<=box(photo).top && box(photo).height>=200 && box(restored).top>=box(header).bottom
        });
      }
      return result;
    });
    for (const sample of wrapped) assert.deepEqual(sample,{visible:true,stable:true,space:true},JSON.stringify(wrapped));
    const measure = () => page.evaluate(async () => {
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const button = document.querySelector('[data-card-selection]');
      const b = button.getBoundingClientRect();
      const image = rect('.hotel-image-wrap');
      const header = rect('#compact-search').bottom;
      return {
        stable:[scrollY, rect('article').top, image.bottom],
        visible:image.height >= 200 && b.top >= header && b.bottom <= image.top && b.left >= image.left && b.right <= image.right &&
          [2,b.height/2,b.height-2].every(y=>button.contains(document.elementFromPoint(b.x+b.width/2,b.y+y))),
        header, y:b.top, above:!!document.querySelector('.at21-above-photo')
      };
    });
    const start = await measure();
    for (const width of [1220,1280]) {
      await page.setViewportSize({width,height:720});
      const resized = await measure();
      assert.deepEqual(resized.stable,start.stable);
      assert.ok(resized.visible && resized.above,JSON.stringify(resized));
      // The resort begins 103px below the viewport top on this return.
      // Keep all of the destination visible without covering the resort.
      assert.ok(resized.header <= 103 && await page.evaluate(()=>{
        const route = document.querySelector('.compact-route-block strong');
        const edit = document.querySelector('#compact-search .secondary').getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(route);
        const lines = [...range.getClientRects()];
        return lines.length === 1 && lines[0].right <= edit.left && edit.right <= document.documentElement.clientWidth;
      }),JSON.stringify(resized));
    }
    // Rewrap a previous result while the browser anchors the visible hotel.
    const spacer = await page.addStyleTag({content:'@media (max-width:1200px){body::before{content:"";display:block;height:211px}}'});
    await page.setViewportSize({width:1180,height:720});
    const narrow = await measure();
    await page.setViewportSize({width:1280,height:720});
    const wide = await measure();
    assert.deepEqual(narrow.stable,[start.stable[0]+211,...start.stable.slice(1)]);
    assert.ok(narrow.visible && narrow.above,JSON.stringify(narrow));
    assert.deepEqual(wide.stable,start.stable);
    assert.ok(wide.visible && wide.above && Math.abs(wide.y-start.y)<=1);
    await spacer.evaluate(style=>style.remove());
    // A late line wrap can also change the header without a window resize.
    await page.evaluate(()=>document.querySelector('#compact-search').style.minHeight='190px');
    const taller = await measure();
    assert.ok(taller.header >= 190 && taller.visible);
    assert.deepEqual(taller.stable,start.stable);
    // Even a temporary lack of room must not discard the return position.
    await page.evaluate(()=>document.querySelector('#compact-search').style.minHeight='450px');
    assert.equal((await measure()).above,false);
    await page.evaluate(()=>document.querySelector('#compact-search').style.removeProperty('min-height'));
    const back = await measure();
    assert.ok(back.visible && Math.abs(back.y-start.y)<=1);
    assert.deepEqual(back.stable,start.stable);
    await page.evaluate(()=>scrollBy({top:35,behavior:'instant'}));
    const moved = await measure();
    await page.setViewportSize({width:1220,height:720});
    const released = await measure();
    assert.equal(released.above,false);
    assert.deepEqual(released.stable,moved.stable);
    await page.setViewportSize({width:1280,height:720});
    await page.evaluate(()=>{
      scrollBy({top:-35,behavior:'instant'});
      document.querySelector('[data-card-entry]').click();
      dispatchEvent(new PopStateEvent('popstate'));
    });
    assert.ok((await measure()).above);
    await page.evaluate(()=>document.querySelector('section').dataset.selectedKey='anex%3Aother');
    await page.setViewportSize({width:1220,height:720});
    assert.equal((await measure()).above,false);
    await page.evaluate(()=>{
      document.querySelector('section').dataset.selectedKey='anex%3Aoffer';
      document.querySelector('article').classList.remove('no-hotel-photo');
      document.querySelector('.hotel-photos').classList.remove('photo-unavailable');
      document.querySelector('.hotel-image-wrap').innerHTML='<button>Фото</button>';
      document.querySelector('[data-card-entry]').click();
      dispatchEvent(new PopStateEvent('popstate'));
    });
    assert.ok((await measure()).visible);
    await page.setViewportSize({width:1280,height:720});
    assert.ok((await measure()).visible);
    const beforeDrawer = await measure();
    // Closed filters leave the gallery available even in the drawer layout.
    for (const width of [1180,1100,1024,960,1100]) {
      await page.setViewportSize({width,height:720});
      const current = await measure();
      // The first line of the resort starts at y=97 in the full card.
      assert.ok(current.header <= 97,JSON.stringify({width,current}));
      assert.ok(await page.evaluate(()=>{
        const route = document.querySelector('.compact-route-block strong');
        const details = route.nextElementSibling;
        const button = document.querySelector('#compact-search .secondary');
        const edit = button.getBoundingClientRect();
        const line = el=>{
          const range = document.createRange();
          range.selectNodeContents(el);
          const lines = range.getClientRects();
          return lines.length === 1 && lines[0];
        };
        const title = line(route), dates = line(details);
        return title && dates && title.bottom <= Math.min(dates.top,edit.top) &&
          dates.right <= edit.left && edit.height >= 44 && edit.right <= document.documentElement.clientWidth &&
          button.contains(document.elementFromPoint(edit.x+edit.width/2,edit.y+edit.height/2));
      }),JSON.stringify({width,current}));
      assert.deepEqual(current.stable,beforeDrawer.stable);
      assert.ok(current.visible && current.above,JSON.stringify(current));
    }
    await page.setViewportSize({width:1280,height:720});
    const resumed = await measure();
    assert.deepEqual(resumed.stable,beforeDrawer.stable);
    assert.ok(resumed.visible && resumed.above && Math.abs(resumed.y-beforeDrawer.y)<=1,JSON.stringify(resumed));
    // A direct jump to the drawer layout can rewrap the preceding hotels
    // without a native scroll anchor. The selection must stay reachable.
    const jump = await page.addStyleTag({content:`
      html { overflow-anchor:none; }
      @media (max-width:1100px) { #cards { padding-top:1082px !important; } }
    `});
    await page.setViewportSize({width:1100,height:720});
    const direct = await measure();
    assert.ok(direct.visible && direct.above && Math.abs(direct.y-resumed.y)<=1,JSON.stringify(direct));
    assert.deepEqual(direct.stable,[resumed.stable[0]-218,...resumed.stable.slice(1)]);
    await page.setViewportSize({width:1280,height:720});
    const resume = async()=> {
      await page.evaluate(()=>{
        document.querySelector('[data-card-entry]').click();
        dispatchEvent(new PopStateEvent('popstate'));
      });
      assert.ok((await measure()).visible);
    };
    await page.evaluate(y=>scrollTo({top:y,behavior:'instant'}),resumed.stable[0]);
    await resume();
    // Even a gesture without a scroll event releases the desktop position.
    await page.mouse.click(10,500);
    await page.setViewportSize({width:1100,height:720});
    assert.equal((await measure()).stable[0],resumed.stable[0]);
    await page.setViewportSize({width:1280,height:720});
    await jump.evaluate(style=>style.remove());
    await resume();
    // On a single column the previous hotels can push the selection a
    // screen down. Keep the same action available in both layouts.
    const column = await page.addStyleTag({content:`
      html { overflow-anchor:none; }
      @media(max-width:760px) {
        #cards { width:calc(100% - 24px) !important; padding-top:2300px !important; }
        .mobile-bottom { display:block; position:fixed; inset:auto 0 0; height:80px; }
      }
    `});
    const checkAction = async width=>{
      await page.setViewportSize({width,height:720});
      await measure();
      const state = await page.evaluate(()=>{
        const action = document.querySelector('[data-card-selection]');
        const r = action.getBoundingClientRect();
        const header = document.querySelector('#compact-search').getBoundingClientRect();
        const footer = document.querySelector('.mobile-bottom').getBoundingClientRect();
        return {top:r.top,bottom:r.bottom,header:header.bottom,limit:footer.height ? footer.top : innerHeight,
          hit:[2,r.height/2,r.height-2].every(y=>action.contains(document.elementFromPoint(r.x+r.width/2,r.top+y)))};
      });
      assert.ok(state.hit && state.top>=state.header && state.bottom<=state.limit,JSON.stringify({width,state}));
    };
    await checkAction(760);
    await checkAction(1100);
    await checkAction(760);
    const held = await page.evaluate(()=>scrollY);
    await page.mouse.click(6,500);
    await page.setViewportSize({width:1280,height:720});
    assert.equal((await measure()).stable[0],held);
    await column.evaluate(style=>style.remove());
    await page.evaluate(y=>scrollTo({top:y,behavior:'instant'}),resumed.stable[0]);
    await resume();
    // A gesture in the drawer layout cancels the pending restoration.
    await page.setViewportSize({width:1100,height:720});
    assert.ok((await measure()).visible);
    await page.mouse.click(10,500);
    await page.setViewportSize({width:1280,height:720});
    assert.equal((await measure()).above,false);
    await page.evaluate(()=>{
      document.querySelector('[data-card-entry]').click();
      dispatchEvent(new PopStateEvent('popstate'));
    });
    assert.ok((await measure()).above);
    await page.evaluate(()=>{
      const drawer = document.createElement('aside');
      drawer.id = 'filter-panel';
      drawer.className = 'open';
      document.body.append(drawer);
    });
    await page.setViewportSize({width:1100,height:720});
    assert.equal((await measure()).above,false);
  }
  await page.close();
  console.log('PASS resume under search header',viewport);
}

async function checkResume(browser) {
  const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><html style="font-size:32px">
    <body style="height:4000px;overflow-anchor:none">
      <header id="compact-search" style="display:block;position:fixed;top:0;height:162px;z-index:10"></header>
      <main id="cards" style="display:block;padding-top:1300px;width:356px">
        <article id="hotel-4" class="hotel-card">
          <section class="current-card-selection" data-selected-key="anex%3Aoffer">
            <div class="card-selection-copy">Ваш выбор</div>
            <div class="card-selection-price"><span>Цена из поиска</span><strong>123 000 ₽</strong></div>
            <button class="secondary" data-card-selection="true" data-action="offer"
                    data-key="anex%3Aoffer">Продолжить выбор</button>
            <div class="card-selection-trip">26 дек · 7 ночей · 2 взрослых<p>Перелёт — в деталях тура</p></div>
          </section>
          <button data-card-entry="true" data-action="offer">Номера и цены</button>
          <button data-action="all-offers">Туры списком</button>
        </article>
      </main></body></html>`);
  for (const css of ['styles.css','ui.css']) {
    await page.addStyleTag({path:path.join(bundle,'visual-search',css)});
  }
  // The host queues its scroll restoration before the UI handler runs.
  await page.evaluate(()=>addEventListener('popstate',event=>{
    if (event.state?.restoreY !== undefined) {
      requestAnimationFrame(()=>scrollTo({top:event.state.restoreY,behavior:'instant'}));
    }
  }));
  await page.addScriptTag({path:path.join(bundle,'visual-search/ui.js')});
  for (const mode of ['entry','repeat','visible','wheel','changed','hidden',
                      'list','list-wheel','list-changed','list-key','list-blur']) {
    const result = await page.evaluate(async mode=>{
      const panel = document.querySelector('.current-card-selection');
      const button = panel.querySelector('button');
      panel.classList.remove('at21-resume');
      panel.dataset.selectedKey = button.dataset.key = 'anex%3Aoffer';
      const bottom = mode==='visible' ? 680 : mode==='hidden' ? 120 : 265;
      scrollBy({top:panel.getBoundingClientRect().bottom-bottom,behavior:'instant'});
      const before = panel.getBoundingClientRect();
      const y = scrollY;
      const trigger = mode.startsWith('list') ? document.querySelector('[data-action="all-offers"]')
        : mode==='repeat' ? button : document.querySelector('[data-card-entry]');
      trigger.focus({preventScroll:true});
      trigger.click();
      if (mode==='list-blur') trigger.blur();
      if (mode==='list-key') panel.dataset.selectedKey = 'anex%3Adifferent';
      // Simulate the panel starting above the viewport until the host restores it.
      if (mode==='entry' || mode==='list') scrollBy({top:before.bottom+10,behavior:'instant'});
      dispatchEvent(new PopStateEvent('popstate',{state:{restoreY:y}}));
      if (mode==='wheel' || mode==='list-wheel') dispatchEvent(new WheelEvent('wheel'));
      if (mode==='changed' || mode==='list-changed') panel.dataset.selectedKey = button.dataset.key = 'anex%3Aother';
      const measure = () => new Promise(done=>requestAnimationFrame(()=>{
        const rect = button.getBoundingClientRect();
        done({
          top:rect.top,
          moved:panel.classList.contains('at21-resume'),
          hit:rect.top>=document.querySelector('#compact-search').getBoundingClientRect().bottom &&
            document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)===button,
          stable:scrollY===y && panel.getBoundingClientRect().bottom===before.bottom
        });
      }));
      return [await measure(),await measure()];
    },mode);
    const [first,second] = result;
    assert.deepEqual(first,second,mode+' changed after the first frame');
    assert.equal(first.moved,['entry','repeat','list'].includes(mode),mode);
    assert.equal(first.hit,['entry','repeat','visible','list'].includes(mode),mode);
    assert.ok(first.stable,mode);
  }
  // At 200% the mobile route alone can wrap to three lines. Keep it in
  // flow when the duplicate edit control is available below the list.
  await page.setViewportSize({width:320,height:700});
  await page.evaluate(()=>{
    document.body.classList.add('mobile-results');
    const bar = document.querySelector('#compact-search');
    bar.className = 'compact-search';
    bar.style.cssText = 'display:block;height:204px';
    document.getElementById('cards').style.width='300px';
    const panel = document.querySelector('.current-card-selection');
    scrollBy({top:panel.getBoundingClientRect().bottom-121,behavior:'instant'});
  });
  const bar = page.locator('#compact-search');
  await page.waitForFunction(()=>document.querySelector('#compact-search').getBoundingClientRect().bottom<=0,
    null,{timeout:2000});
  const start = await page.evaluate(()=>scrollY);
  await page.evaluate(()=>{
    document.querySelector('[data-card-entry]').click();
    dispatchEvent(new PopStateEvent('popstate'));
  });
  const resume = page.locator('[data-card-selection]');
  await page.waitForFunction(()=>document.querySelector('.at21-resume'));
  const visible = () => resume.evaluate(button=>{
    const r = button.getBoundingClientRect();
    return r.top>=0 && r.bottom<=121 && document.elementFromPoint(r.left+r.width/2,r.top+2)===button;
  });
  assert.ok(await visible());
  assert.equal(await page.evaluate(()=>scrollY),start);
  await page.setViewportSize({width:320,height:900});
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  assert.ok(await visible());
  assert.equal(await page.evaluate(()=>scrollY),start);
  // Keep the fixture's document coordinates fixed while testing a short bar.
  await bar.evaluate(el=>Object.assign(el.style,{height:'44px',marginBottom:'160px'}));
  await page.waitForFunction(()=>document.querySelector('#compact-search').getBoundingClientRect().top===0);
  assert.equal((await bar.boundingBox()).height,44);
  assert.ok(await visible());
  assert.equal(await page.evaluate(()=>scrollY),start);
  // Closing the gallery recreates just the selection. A results repaint
  // may replace the article as well. Exercise both without another popstate.
  const replace = mode => page.evaluate(mode=>{
    const card = document.querySelector('article');
    const old = mode==='panel' ? card.querySelector('section') : card;
    const next = old.cloneNode(true);
    const panel = next.querySelector('section') || next;
    panel.classList.remove('at21-resume','at21-room');
    if (mode==='card') next.style.transform='translateY(-150px)';
    if (mode==='changed') panel.dataset.selectedKey = panel.querySelector('button').dataset.key = 'anex%3Anew';
    old.replaceWith(next);
    if (mode==='card') return new Promise(done=>requestAnimationFrame(()=>{
      next.style.transform='';
      done();
    }));
  },mode);
  const box = await resume.boundingBox();
  for (const mode of ['panel','card']) {
    await replace(mode);
    assert.ok(await visible(),mode);
    assert.deepEqual(await resume.boundingBox(),box);
    assert.equal(await page.evaluate(()=>scrollY),start);
  }
  await replace('changed');
  assert.equal(await page.locator('.at21-resume').count(),0);
  // A tap in the middle of a short screen can leave just 15px of the
  // selection below the header. Keep the photo usable and the title in place.
  const initial = await page.evaluate(()=>{
    const panel = document.querySelector('.current-card-selection');
    panel.insertAdjacentHTML('afterend', `<div class="hotel-photos"><div class="hotel-image-wrap">
      <button class="hotel-image-button"><span class="photo-count">119 / 120</span></button>
      <button class="card-photo-arrow prev"></button><button class="card-photo-arrow next"></button>
    </div></div>`);
    scrollBy({top:panel.getBoundingClientRect().bottom-59,behavior:'instant'});
    const card = panel.parentElement.getBoundingClientRect();
    const end = panel.nextElementSibling.getBoundingClientRect().bottom;
    document.querySelector('[data-card-entry]').click();
    dispatchEvent(new PopStateEvent('popstate'));
    return {y:scrollY,top:card.top,height:card.height,end};
  });
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  for (const mode of ['return','panel','card']) {
    if (mode!=='return') await replace(mode);
    const check = await resume.evaluate((button,initial)=>{
      const rect = el=>el.getBoundingClientRect();
      const card = rect(button.closest('article'));
      const photo = rect(document.querySelector('.hotel-image-wrap'));
      const count = rect(document.querySelector('.photo-count'));
      const r = rect(button);
      const hit = (el,box)=>document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)===el;
      return {
        visible:r.top>=44 && r.height>=48 && r.bottom<=photo.top && hit(button,r),
        stable:initial.y===scrollY && card.top===initial.top && Math.abs(card.height-initial.height)<=1 &&
          Math.abs(photo.bottom-initial.end)<=1,
        arrows:photo.height>=110 && [...document.querySelectorAll('.card-photo-arrow')].every(el=>{
          const box = rect(el);
          return hit(el,box) && (box.right<=count.left || box.left>=count.right);
        })
      };
    },initial);
    assert.deepEqual(check,{visible:true,stable:true,arrows:true},mode);
  }
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>!document.querySelector('.at21-room'),null,{timeout:2000});
  // At 200% text the action needs its own row on the phone. Also
  // exercise the shared row and preserve the photo edge in both layouts.
  for (const width of [430,640]) {
    await page.setViewportSize({width,height:932});
    await page.waitForFunction(()=>!document.querySelector('.at21-room'),null,{timeout:2000});
    const wide = await page.evaluate(async width=>{
      const panel = document.querySelector('.current-card-selection');
      panel.classList.remove('at21-resume');
      document.querySelector('#cards').style.width=(width-34)+'px';
      const button = panel.querySelector('button');
      button.style.height='64px';
      scrollBy({top:panel.getBoundingClientRect().bottom-68,behavior:'instant'});
      const end = ()=>panel.nextElementSibling.getBoundingClientRect().bottom;
      const y = scrollY, start = end();
      document.querySelector('[data-card-entry]').click();
      dispatchEvent(new PopStateEvent('popstate'));
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
      const r = button.getBoundingClientRect();
      const price = panel.querySelector('.card-selection-price').getBoundingClientRect();
      return {sameRow:price.right<=r.left,visible:r.top>=44,stable:y===scrollY && Math.abs(start-end())<=1};
    },width);
    assert.deepEqual(wide,{sameRow:width===640,visible:true,stable:true});
  }
  await page.setViewportSize({width:320,height:700});
  await page.evaluate(()=>{
    const panel = document.querySelector('.current-card-selection');
    panel.classList.remove('at21-resume');
    document.querySelector('#cards').style.width='300px';
    panel.querySelector('button').style.height='';
    panel.parentElement.classList.add('compact-gallery');
    scrollBy({top:panel.getBoundingClientRect().bottom-59,behavior:'instant'});
    document.querySelector('[data-card-entry]').click();
    dispatchEvent(new PopStateEvent('popstate'));
    return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
  });
  assert.equal(await page.locator('.at21-room').count(),0);
  assert.equal((await page.locator('.hotel-image-wrap').boundingBox()).height,64);
  await page.close();
  console.log('PASS resume action on return without moving the hotel');
}

async function checkHotelFacts(browser) {
  const page=await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><main id="cards" style="display:block">
    <article class="hotel-card">
      <div class="hotel-info-top"><span class="hotel-popularity-badge">Популярный отель</span></div>
      <div class="hotel-price"><button class="primary">Номера и цены</button></div>
      <div class="hotel-more has-variants"><button class="card-all-offers">Туры списком</button></div>
      <div class="hotel-facts">Wi-Fi</div>
      <div class="card-minimum-offer"><strong>7 ночей</strong></div>
    </article></main>`);
  for (const css of ['styles.css','facts.css','ui.css']) {
    await page.addStyleTag({path:path.join(bundle,'visual-search',css)});
  }
  for (const [width,scale] of [[320,32],[390,32],[320,16]]) {
    await page.setViewportSize({width,height:width===320?568:844});
    for (const matched of [false,true]) {
      const boxes=await page.evaluate(({width,scale,matched})=>{
        document.documentElement.style.fontSize=scale+'px';
        document.querySelector('#cards').style.width=(width-20)+'px';
        document.querySelector('.hotel-facts').classList.toggle('hotel-match-facts',matched);
        return ['.hotel-card','.hotel-facts','.card-minimum-offer','.hotel-price','.hotel-more']
          .map(s=>document.querySelector(s).getBoundingClientRect().toJSON());
      },{width,scale,matched});
      const [card,facts,offer,price,more]=boxes;
      const note=JSON.stringify({width,scale,matched,boxes});
      assert.ok(facts.height>0 && facts.top>=card.top && facts.bottom<=card.bottom,note);
      assert.ok(offer.bottom<=price.top && more.height>0 && price.bottom<=more.top,note);
      if (width===320 && scale===32 && !matched) assert.ok(more.bottom<=facts.top,note);
      else assert.ok(facts.bottom<=offer.top,note);
    }
  }
  await page.close();
}

async function checkHotelHeading(browser) {
  const page = await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.route(/^https:\/\/fixture\.invalid\/assets\/inter-(?:latin|cyrillic(?:-ext)?)\.woff2$/,route=>
    route.fulfill({path:path.join(bundle,'visual-search','assets',path.basename(route.request().url())),
      headers:{'Access-Control-Allow-Origin':'*'}}));
  await page.setContent(`<!doctype html><base href="https://fixture.invalid/"><main id="cards" style="display:block">
    <div class="hotel-info-top"><div>
      <span class="hotel-popularity-badge">Топ 500</span>
      <h3><button data-action="hotel-details"><span class="hotel-card-name">Отель на побережье 4</span><svg class="icon"></svg></button></h3>
      <div class="hotel-card-meta"><span class="hotel-stars">★★★★★</span>
        <div class="hotel-location"><svg class="icon"></svg><span>Белек, Объединённые Арабские Эмираты</span></div>
      </div></div>
      <div class="rating-block"><strong>4,7<small>/ 5</small></strong><span>Отлично</span></div>
    </div></main>`);
  for (const css of ['styles.css','ui.css']) {
    await page.addStyleTag({path:path.join(bundle,'visual-search',css)});
  }
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  for (const width of [320,390,430]) {
    await page.setViewportSize({width,height:width===320?568:850});
    for (const [scale,stars,badge] of [[32,true,false],[32,false,true],[32,true,true],[16,true,false]]) {
      const boxes = await page.evaluate(({width,scale,stars,badge})=>{
        document.documentElement.style.fontSize=scale+'px';
        document.querySelector('#cards').style.width=(width-(width===320?20:34))+'px';
        const heading=document.querySelector('.hotel-info-top');
        heading.querySelector('.hotel-stars').style.display=stars?'':'none';
        heading.querySelector('.hotel-popularity-badge').style.display=badge?'':'none';
        return ['.hotel-info-top','.hotel-stars','.rating-block','.hotel-location','button','.hotel-popularity-badge']
          .map(s=>document.querySelector(s).getBoundingClientRect().toJSON());
      },{width,scale,stars,badge});
      const [heading,category,rating,location,title,popular]=boxes;
      const note=JSON.stringify({width,scale,stars,badge,boxes});
      assert.ok(title.height>=44 && rating.right<=heading.right+1,note);
      if (scale===16) {
        assert.ok(title.right<=rating.left,note);
        continue;
      }
      if (stars) assert.ok(category.right<=rating.left && category.top<rating.bottom,note);
      assert.ok(location.top>=rating.bottom && title.top>=location.bottom,note);
      assert.ok(title.width>=heading.width-36 && location.width>=heading.width-36,note);
      if (width===320 && stars && !badge) {
        // With the room action centred at 568px, a taller heading pushes
        // the resume button past the 54px available above the gallery.
        assert.ok(heading.height<=260,note);
        assert.ok(location.height>=3*26 && title.height>=2*38,note);
      }
      if (badge) assert.ok(popular.top>=title.bottom && popular.bottom<=heading.bottom+1,note);
    }
  }
  await page.evaluate(()=>{
    document.documentElement.style.fontSize='32px';
    document.querySelector('.rating-block').remove();
  });
  assert.equal(await page.locator('.hotel-info-top').evaluate(h=>getComputedStyle(h).display),'flex');
  await page.close();
}

async function checkStartingPrice(browser) {
  const page = await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><main id="cards" style="display:block">
    <div class="hotel-price">
      <div class="starting-price"></div>
      <span class="fuel-note">Цена требует подтверждения</span>
      <button class="primary" data-card-entry="true"><span>Номера и цены</span></button>
    </div></main>`);
  for (const css of ['styles.css','ui.css']) {
    await page.addStyleTag({path:path.join(bundle,'visual-search',css)});
  }
  for (const [width,cardWidth,scale] of [[390,356,24],[390,356,16],[320,300,32],
                                       [430,396,28],[761,429,32],[1280,557,32],[1220,400,32]]) {
    await page.setViewportSize({width,height:850});
    for (const value of [122000,999999.99,12345678.99]) {
      for (const from of [false,true]) {
        const result = await page.evaluate(({width,cardWidth,scale,value,from})=>{
          document.documentElement.style.fontSize = scale+'px';
          const panel = document.querySelector('.hotel-price');
          panel.style.width = cardWidth+'px';
          panel.classList.toggle('price-wide',value>=1000000);
          document.documentElement.classList.toggle('quality-text-200',width===761);
          panel.parentElement.classList.toggle('no-hotel-photo',width===430);
          const startPrice = panel.querySelector('.starting-price');
          const prefix = from ? '<small class="starting-from">от</small> ' : '';
          startPrice.innerHTML = '<span>За 2 взр. · весь тур</span>'+prefix+'<strong></strong>';
          const price = startPrice.querySelector('strong');
          price.textContent = value.toLocaleString('ru-RU')+' ₽';
          const range = new Range();
          range.selectNodeContents(price);
          const rects = [...range.getClientRects()];
          const button = panel.querySelector('button').getBoundingClientRect();
          const note = panel.querySelector('.fuel-note').getBoundingClientRect();
          const start = price.parentElement.getBoundingClientRect();
          return {
            lines:new Set(rects.map(r=>r.top)).size,
            prefix:!from || panel.querySelector('small').getBoundingClientRect().bottom>rects[0].top,
            clear:rects.every(r=>r.right<=start.right+1 && (r.right<=button.left || r.bottom<=button.top)),
            fits:panel.scrollWidth<=panel.clientWidth && button.bottom<=note.top && button.height>=44,
            stacked:start.bottom<=button.top
          };
        },{width,cardWidth,scale,value,from});
        const label = [width,scale,value,from,JSON.stringify(result)].join(' ');
        assert.ok(result.lines===1 && result.clear && result.fits && result.prefix,label);
        if (width===390 && value===122000 && !from) assert.ok(!result.stacked,label);
        if (width===1220 && value===122000 && !from) {
          const room = await page.evaluate(()=>{
            const panel = document.querySelector('.hotel-price');
            const get = el=>el.getBoundingClientRect();
            const action = panel.querySelector('button');
            const before = get(action), price = get(panel);
            const selection = document.createElement('section');
            selection.className = 'current-card-selection at21-above-photo';
            selection.style.display = 'none';
            panel.before(selection);
            const after = get(action);
            const clear = get(panel.querySelector('.starting-price')).bottom <= after.top &&
              after.bottom <= get(panel.querySelector('.fuel-note')).top;
            const stable = price.height === get(panel).height && before.height === after.height;
            selection.remove();
            return clear && stable && before.bottom - after.bottom >= 11;
          });
          assert.ok(room,label);
        }
        if (width===320 || (width===390 && scale===24 && value>=1000000)) assert.ok(result.stacked,label);
      }
    }
  }
  await page.close();
  console.log('PASS starting amount and rooms button fit without overlap');
}

async function checkDesktopMeal(browser) {
  const page=await browser.newPage({viewport:{width:1280,height:720},serviceWorkers:'block'});
  // Tourvisor recap with a long title, a two-line room and a fixed price footer.
  const markup=`<!doctype html><html lang="ru"><meta charset="utf-8">
    <link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="ui.css">
    <dialog class="wide-dialog tour-dialog" id="modal" data-offer-key="tourvisor%3Atest">
      <div class="modal-header"><div><p class="eyebrow">Проверьте условия</p>
        <h2 id="modal-title">Ваш тур в деталях</h2></div></div>
      <div id="modal-body">
        <ol class="selection-steps"><li><span>1</span>Номер и питание</li>
          <li class="current"><span>2</span>Перелёт</li><li><span>3</span>Заявка</li></ol>
        <div class="tour-layout tour-overview">
          <div class="tour-main-details">
            <div class="tour-hero"><img alt=""><div class="tour-photo-missing" hidden>Сбой загрузки</div>
              <div><h3>Вымышленный отель с аквапарком и собственным песчаным пляжем на первой береговой линии · семейный отдых</h3>
                <p>Белек, Турция</p></div></div>
            <section class="chosen-stay">
              <p class="chosen-trip"><strong>28 дек 2026 — 4 янв 2027 · 7 ночей</strong>
                <span>2 взр. + 1 реб. · возраст ребёнка: 7 лет</span></p>
              <dl class="saved-stay-summary">
                <div><dt>Номер</dt><dd>Семейный двухкомнатный номер с видом на море и террасой</dd></div>
                <div><dt>Питание</dt><dd id="meal">Завтраки</dd></div>
                <div><dt>Размещение</dt><dd>DBL</dd></div>
              </dl>
            </section>
          </div>
          <section class="tour-section flight-summary">Перелёт</section>
        </div>
      </div>
      <div id="modal-footer"><div class="footer-total selected-tour-total">
        <span>За всех туристов</span><strong>1 238 000 ₽</strong>
        <small class="footer-price-status">Цена предложения · перелёт уточняется</small>
        <details class="tour-fuel-disclosure"><summary><span>Топливный сбор</span>
          <strong>Без доплаты по сбору</strong></summary><p>Сбор включён</p></details>
      </div><button class="primary" data-action="confirm-tour">Оставить заявку</button></div>
    </dialog>`;
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin) return route.abort();
    if(url.pathname==='/') return route.fulfill({contentType:'text/html',body:markup});
    if(!/^\/(styles\.css|ui\.css|assets\/[\w-]+\.woff2)$/.test(url.pathname)) return route.abort();
    return route.fulfill({path:path.join(bundle,'visual-search',url.pathname)});
  });
  await page.goto(origin);
  await page.evaluate(async()=>{
    document.querySelector('dialog').showModal();
    await document.fonts.ready;
  });
  for(const missing of [false,true]) {
    const state=await page.evaluate(missing=>{
      const q=s=>document.querySelector(s);
      q('.tour-hero img').hidden=missing;
      q('.tour-photo-missing').hidden=!missing;
      const body=q('#modal-body'), meal=q('#meal'), rect=e=>e.getBoundingClientRect();
      const cut=Math.min(rect(body).bottom,rect(q('#modal-footer')).top);
      return [body.scrollTop,cut-rect(meal).bottom,getComputedStyle(meal).fontSize,
        rect(q('.tour-hero h3')).top>=rect(body).top,
        rect(meal).height>0 && rect(meal).top>=rect(body).top];
    },missing);
    assert.equal(state[0],0);
    assert.ok(state[1]>=8,'meal must clear the footer, gap '+state[1]);
    assert.equal(state[2],'14px');
    assert.ok(state[3] && state[4]);
  }
  const original=await page.evaluate(()=>{
    document.querySelector('#modal').dataset.offerKey='anex%3Atest';
    const img=document.querySelector('.tour-hero img');
    img.hidden=false;
    document.querySelector('.tour-photo-missing').hidden=true;
    return img.getBoundingClientRect().width;
  });
  assert.equal(original,144);
  await page.close();
  console.log('PASS meal clears the price footer on short desktops with or without a photo');
}

async function checkShortTour(browser) {
  const page = await browser.newPage({serviceWorkers:'block',hasTouch:true});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><html style="font-size:32px"><body>
    <dialog open class="wide-dialog tour-dialog" id="modal">
      <header class="modal-header"><button>←</button><div>
        <p class="eyebrow">Проверьте условия</p><h2 id="modal-title">Ваш тур в деталях</h2>
      </div><button>×</button></header>
      <div id="modal-body"><section style="height:700px">Номер и питание</section></div>
      <footer id="modal-footer">
        <div class="footer-total selected-tour-total">
          <span class="at21-price-source">Цена из поиска</span><strong>1&nbsp;234&nbsp;567,89 ₽</strong>
          <small class="footer-price-status">За всех · требует проверки</small>
          <details class="tour-fuel-disclosure"><summary>Детали цены</summary>
            <p style="height:230px">Сборы</p><span id="end">Итого</span></details>
        </div>
        <button data-action="select-anex-tour" class="primary">Выбрать перелёт и уточнить цену</button>
      </footer>
    </dialog>`);
  for (const css of ['styles.css','ui.css']) {
    await page.addStyleTag({path:path.join(bundle,'visual-search',css)});
  }
  for (const [width,height] of [[844,390],[932,430],[761,360]]) {
    await page.setViewportSize({width,height});
    for (const expanded of [false,true]) {
      const result = await page.evaluate(open=>{
        const total = document.querySelector('.selected-tour-total');
        total.querySelector('details').open=open;
        total.scrollTop=open ? total.scrollHeight : 0;
        const visible = el=>{
          const r=el.getBoundingClientRect();
          return [r.top+2,r.bottom-2].every(y=>el.contains(document.elementFromPoint(r.left+r.width/2,y)));
        };
        const button = document.querySelector('[data-action="select-anex-tour"]');
        return {button:visible(button),price:visible(total.querySelector(open?'#end':'strong')),
          fits:[total,button].every(el=>el.scrollWidth<=el.clientWidth+1),
          body:document.querySelector('#modal-body').clientHeight};
      },expanded);
      assert.ok(result.button && result.price && result.fits && result.body>=50,
        JSON.stringify({width,height,expanded,result}));
    }
    await page.locator('[data-action="select-anex-tour"]').tap({timeout:2000});
  }
  await page.close();
  console.log('PASS short tour keeps the flight action reachable with enlarged text and expanded fees');
}

async function checkHotelPriceLabel(browser) {
  const page=await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><main id="cards">
    <article class="hotel-card">
      <div class="hotel-price"><div class="starting-price">
        <span>За 2 взр. · весь тур</span><small class="starting-from">от</small>
        <strong>128 500 ₽</strong>
      </div></div>
      <div class="hotel-more has-variants"></div>
    </article>
  </main>`);
  await page.addScriptTag({path:path.join(bundle,'visual-search/ui.js')});
  const label=page.locator('.starting-price > span');
  const select=()=>page.locator('article').evaluate(card=>{
    card.insertAdjacentHTML('afterbegin',`<section class="current-card-selection" data-selected-key="anex%3Aoffer">
      <button data-card-selection="true" data-action="offer" data-key="anex%3Aoffer">Продолжить выбор</button>
    </section>`);
  });
  const clear=()=>page.locator('section').evaluate(el=>el.remove());
  await select();
  assert.equal(await label.innerText(),'Туры в отель · 2 взр.');
  const switchTo=key=>page.locator('section').evaluate((el,key)=>{
    const next=el.cloneNode(true);
    next.dataset.selectedKey=key;
    next.querySelector('button').dataset.key=key;
    el.replaceWith(next);
  },key);
  // The entry action and the terms must refer to the same offer.
  await page.locator('article').evaluate(card=>{
    card.insertAdjacentHTML('beforeend','<div class="card-minimum-offer" data-minimum-key="anex%3Aoffer"></div>');
    card.querySelector('.hotel-price').insertAdjacentHTML('beforeend',
      '<button data-card-entry="true" data-action="offer" data-key="anex%3Aoffer">Номера и цены</button>');
  });
  await switchTo('anex%3Aoffer');
  assert.equal(await label.innerText(),'Туры в отель · 2 взр.');
  await switchTo('anex%3Asecond');
  assert.equal(await label.innerText(),'Другой тур · 2 взр.');
  assert.equal(await page.locator('.starting-from').innerText(),'от');
  await switchTo('tourvisor%3Athird');
  assert.equal(await label.innerText(),'За 2 взр. · весь тур');
  const terms=page.locator('.card-minimum-offer');
  await terms.evaluate(el=>el.dataset.minimumKey='tourvisor%3Aold');
  await switchTo('anex%3Afourth');
  assert.equal(await label.innerText(),'Туры в отель · 2 взр.');
  await terms.evaluate(el=>el.removeAttribute('data-minimum-key'));
  await switchTo('anex%3Afifth');
  assert.equal(await label.innerText(),'Туры в отель · 2 взр.');
  await terms.evaluate(el=>el.dataset.minimumKey='tourvisor%3Aentry');
  await page.locator('[data-card-entry]').evaluate(el=>el.dataset.key='tourvisor%3Aentry');
  await switchTo('anex%3Aoffer');
  assert.equal(await label.innerText(),'Другой тур · 2 взр.');
  await clear();
  assert.equal(await label.innerText(),'За 2 взр. · весь тур');
  await select();
  await page.locator('article').evaluate(card=>{
    card.outerHTML=card.outerHTML.replace('Другой тур · 2 взр.','За 1 взр. · весь тур');
  });
  assert.equal(await label.innerText(),'Другой тур · 1 взр.');
  await clear();
  assert.equal(await label.innerText(),'За 1 взр. · весь тур');
  await page.locator('.starting-from').evaluate(el=>el.remove());
  await label.evaluate(el=>el.textContent='За 2 взр. + 1 реб. · весь тур');
  await select();
  assert.equal(await label.innerText(),'Другой тур · 2 взр., 1 реб.');
  assert.equal(await page.locator('.starting-price strong').innerText(),'128 500 ₽');
  await label.evaluate(el=>el.firstChild.data='Цена из поиска за 2 взр. + 1 реб.');
  await clear();
  await select();
  assert.equal(await label.innerText(),'Цена из поиска за 2 взр. + 1 реб.');
  await clear();
  await page.locator('.hotel-more').evaluate(el=>el.remove());
  await label.evaluate(el=>el.textContent='За 1 взр. · весь тур');
  await select();
  assert.equal(await label.innerText(),'За 1 взр. · весь тур');
  // One hotel offer remains after filtering. The excluded choice is
  // still pinned, even though the list of variants has disappeared.
  await page.locator('section').evaluate(el=>el.insertAdjacentHTML('afterbegin',
    '<div class="card-selection-copy"><small class="card-selection-filter-note">Не входит в текущие фильтры</small></div>'));
  await switchTo('anex%3Asaved');
  assert.equal(await label.innerText(),'Другой тур · 1 взр.');
  await switchTo('tourvisor%3Aentry');
  assert.equal(await label.innerText(),'За 1 взр. · весь тур');
  // A transient panel may already be detached when mutations arrive.
  await page.locator('section').evaluate(el=>{
    const transient=el.cloneNode(true);
    el.replaceWith(transient);
    const next=transient.cloneNode(true);
    next.dataset.selectedKey=next.querySelector('button').dataset.key='tourvisor%3Asaved';
    transient.replaceWith(next);
  });
  assert.equal(await label.innerText(),'Другой тур · 1 взр.');
  await terms.evaluate(el=>el.dataset.minimumKey='anex%3Astale');
  await switchTo('anex%3Asaved');
  assert.equal(await label.innerText(),'За 1 взр. · весь тур');
  await terms.evaluate(el=>el.dataset.minimumKey='tourvisor%3Aentry');
  await switchTo('anex%3Asaved');
  assert.equal(await label.innerText(),'Другой тур · 1 взр.');
  await clear();
  assert.equal(await label.innerText(),'За 1 взр. · весь тур');
  await page.close();
  console.log('PASS hotel prices retain guests, equal amounts, special labels and selection cleanup');
}

async function checkHotelChangeOnAppend(browser) {
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent('<main id="cards"></main>');
  await page.addScriptTag({path:path.join(bundle,'visual-search/ui.js')});
  for (const mode of ['before','after','panel-only','changed-price','changed-terms','new-choice','duplicate','added','wrong-id','target-only-panel','split']) {
    await page.evaluate(async mode=>{
      const cards=document.getElementById('cards');
      const more='<button data-action="more-cards">Ещё</button>';
      const selection=key=>`<section class="current-card-selection" data-selected-key="${key}">
        <button data-card-selection="true" data-action="offer" data-key="${key}">Продолжить</button></section>`;
      const hotel=(id,body='')=>`<article class="hotel-card" id="hotel-${id}" data-hotel-id="${id}">${body}
        <div class="hotel-price"><div class="starting-price"><strong>100 ₽</strong></div>
        <span class="price-trip-summary">7 ночей</span>
        <button data-card-entry="true" data-key="tourvisor%3A${id}">Номера</button></div></article>`;
      const a=selection('anex%3Aa');
      const b=selection('tourvisor%3Ab');
      const first=mode==='after'?2:1, second=3-first;
      cards.innerHTML=hotel(1,first===1?a:'')+hotel(2,first===2?a:'')+more;
      await new Promise(requestAnimationFrame);
      cards.children[first-1].firstElementChild.remove();
      const target=cards.children[second-1];
      target.insertAdjacentHTML('afterbegin',b);
      window.chosen=target.firstElementChild;
      window.loadMore=()=>document.addEventListener('click',()=>{
        const old=cards.children[first-1];
        if(mode==='panel-only') old.insertAdjacentHTML('afterbegin',a);
        else if(mode!=='added') {
          const tmp=document.createElement('template');
          tmp.innerHTML=hotel(first,mode==='new-choice'?selection('anex%3Ac'):a);
          const fresh=tmp.content.firstElementChild;
          if(mode==='changed-price') fresh.querySelector('strong').textContent='200 ₽';
          if(mode==='changed-terms') fresh.querySelector('span').textContent='8 ночей';
          if(mode==='wrong-id') fresh.dataset.hotelId='9';
          if(mode==='split') {
            const next=old.nextSibling;
            old.remove();
            cards.insertBefore(fresh,next);
          } else old.replaceWith(fresh);
        }
        const tmp=document.createElement('template');
        tmp.innerHTML=hotel(second);
        if(mode==='target-only-panel') window.chosen.remove();
        else cards.children[second-1].replaceWith(tmp.content.firstElementChild);
        cards.lastElementChild.remove();
        cards.insertAdjacentHTML('beforeend',hotel(mode==='duplicate'?first:cards.childElementCount+1,mode==='added'?a:'')+more);
      },{once:true});
    },mode);
    const keep=mode==='before'||mode==='after';
    for(let i=0;i<(keep?2:1);i++) {
      await page.evaluate(()=>window.loadMore());
      await page.locator('[data-action=more-cards]').tap();
      const state=await page.evaluate(()=>{
        const panels=document.querySelectorAll('.current-card-selection');
        return [panels.length,panels[0]===window.chosen,panels[0]?.parentElement.id,panels[0]?.dataset.selectedKey];
      });
      const hotelId=mode==='added'?3:keep&&mode==='before'?2:1;
      assert.deepEqual(state,[1,keep,'hotel-'+hotelId,keep?'tourvisor%3Ab':mode==='new-choice'?'anex%3Ac':'anex%3Aa'],mode);
    }
  }
  await page.close();
  console.log('PASS changing hotels survives two appends only for exact replacements of both cards');
}

async function checkChangedSelectionOnAppend(browser) {
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent('<main id="cards"></main>');
  await page.addScriptTag({path:path.join(bundle,'visual-search/ui.js')});
  for (const mode of ['cached','price','flight','button','same-key','different','child-only','multiple']) {
    await page.evaluate(async mode=>{
      const cards=document.getElementById('cards');
      const hotel=id=>`<article class="hotel-card" id="hotel-${id}" data-hotel-id="${id}">
        <div class="hotel-price"><div class="starting-price"><strong>100 ₽</strong></div>
        <button data-card-entry="true" data-key="tourvisor%3Ab">Номера</button></div></article>`;
      const more='<button data-action="more-cards">Ещё</button>';
      function selection(key,meal) {
        return `<section class="current-card-selection" data-selected-key="${key}">
          <p>${meal}</p><strong>100 ₽</strong><small>Рейс 1</small>
          <button data-action="offer" data-card-selection="true" data-key="${key}">Продолжить</button></section>`;
      }
      const original=selection('anex%3Aa','Всё включено');
      const a=mode==='button'?original.replace('data-key="anex%3Aa"','data-key="anex%3Ac"'):original;
      const initial=hotel(24).replace('>', '>'+a);
      cards.innerHTML=Array.from({length:23},(_,i)=>hotel(i+1)).join('')+
        (mode==='child-only'?hotel(24):initial)+more;
      await new Promise(requestAnimationFrame);
      const old=cards.children[23];
      if(mode==='child-only') {
        old.insertAdjacentHTML('afterbegin',a);
        await new Promise(requestAnimationFrame);
      }
      const key=mode==='same-key'?'anex%3Aa':'tourvisor%3Ab';
      old.firstElementChild.outerHTML=selection(key,'Завтраки');
      window.chosen=old.firstElementChild;
      const append=()=>{
        const n=cards.childElementCount-1;
        const tmp=document.createElement('template');
        tmp.innerHTML=initial;
        const fresh=tmp.content.firstElementChild;
        if(mode==='price') fresh.querySelector('strong').textContent='110 ₽';
        if(mode==='flight') fresh.querySelector('small').textContent='Рейс 2';
        if(mode==='different') fresh.firstElementChild.outerHTML=selection('anex%3Ac','Полупансион');
        if(mode==='multiple') cards.firstElementChild.insertAdjacentHTML('afterbegin',a);
        cards.children[23].replaceWith(fresh);
        cards.lastElementChild.remove();
        for(let i=n+1;i<=Math.min(n+24,49);i++) cards.insertAdjacentHTML('beforeend',hotel(i));
        if(n===24) cards.insertAdjacentHTML('beforeend',more);
      };
      document.addEventListener('click',append,{once:true});
      if(mode==='cached') window.repeatAppend=()=>document.addEventListener('click',append,{once:true});
    },mode);
    for (const count of mode==='cached'?[48,49]:[48]) {
      if(count===49) await page.evaluate(()=>window.repeatAppend());
      await page.locator('[data-action=more-cards]').tap();
      const state=await page.evaluate(()=>{
        const panel=document.querySelector('#hotel-24 .current-card-selection');
        return {live:panel===window.chosen, key:panel.dataset.selectedKey,
          text:panel.textContent, count:document.querySelectorAll('#cards article').length,
          button:panel.querySelector('button').dataset.key};
      });
      assert.equal(state.count,count);
      assert.equal(state.live,mode==='cached',mode);
      if(mode==='cached') {
        assert.equal(state.button,'tourvisor%3Ab');
        assert.equal(state.key,state.button);
        assert.match(state.text,/Завтраки/);
      }
      if(mode==='price') assert.match(state.text,/110 ₽/);
      if(mode==='flight') assert.match(state.text,/Рейс 2/);
      if(mode==='different') assert.equal(state.key,'anex%3Ac');
    }
  }
  await page.close();
  console.log('PASS two appends retain a changed selection only for an exact replay of the old panel');
}

async function checkSelectionOnAppend(browser) {
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent('<main id="cards"></main>');
  await page.addScriptTag({path:path.join(bundle,'visual-search/ui.js')});
  for (const mode of ['append','new-entry','new-price','new-terms','duplicate','reorder','new-selection','replace','wrong-key']) {
    await page.evaluate(mode=>{
      const cards=document.getElementById('cards');
      function hotel(id) {
        const article=document.createElement('article');
        article.className='hotel-card';
        article.id='hotel-'+id;
        article.dataset.hotelId=id;
        article.innerHTML=`<div class="hotel-price"><div class="starting-price"><span>За 2 взр. · весь тур</span><strong>100 ₽</strong></div>
          <button data-action="offer" data-card-entry="true" data-key="tourvisor%3A${id}">Подробнее</button></div>
          <div class="card-minimum-offer" data-minimum-key="tourvisor%3A${id}"></div>
          <div class="hotel-more has-variants"></div>`;
        return article;
      }
      const more=document.createElement('button');
      more.dataset.action='more-cards';
      more.textContent='Ещё';
      cards.replaceChildren(...Array.from({length:24},(_,i)=>hotel(i+1)),more);
      const old=cards.children[23], panel=document.createElement('section');
      panel.className='current-card-selection';
      panel.dataset.selectedKey='anex%3Asaved';
      panel.innerHTML='<button data-card-selection="true" data-action="offer" data-key="anex%3Asaved">Продолжить</button>';
      if(mode==='wrong-key') panel.firstChild.dataset.key='anex%3Aother';
      old.prepend(panel);
      if(mode==='append') panel.classList.add('at21-above-photo');
      window.livePanel=panel;
      cards.style.margin='1200px 0';
      more.scrollIntoView({block:'center',behavior:'instant'});
      document.addEventListener('click',()=>{
        window.beforeMore=scrollY;
        const fresh=hotel(24);
        if(mode==='new-entry') fresh.querySelector('button').dataset.key='tourvisor%3Aother';
        if(mode==='new-price') fresh.querySelector('strong').textContent='200 ₽';
        if(mode==='new-terms') fresh.querySelector('.hotel-price').insertAdjacentHTML('beforeend','<p class="price-trip-summary">Другие даты</p>');
        if(mode==='new-selection') fresh.insertAdjacentHTML('afterbegin','<section class="current-card-selection" data-selected-key="anex%3Anew"></section>');
        old.replaceWith(fresh);
        if(mode==='reorder') cards.prepend(cards.children[1]);
        more.remove();
        if(mode!=='replace') cards.append(hotel(mode==='duplicate'?24:25));
        cards.lastElementChild.querySelector('button').focus({preventScroll:true});
        // Simulate an upward scroll adjustment during the temporary collapse.
        window.scrollBy({top:-8,behavior:'instant'});
      },{once:true});
    },mode);
    await page.locator('[data-action=more-cards]').tap();
    const state=await page.evaluate(()=>({
      live:window.livePanel.isConnected,
      offset:window.livePanel.classList.contains('at21-above-photo'),
      delta:scrollY-window.beforeMore,
      keys:[...document.querySelectorAll('.current-card-selection')].map(e=>e.dataset.selectedKey),
      focus:document.activeElement.closest('article')?.id,
      label:document.querySelector('#hotel-24 .starting-price span').innerText
    }));
    assert.equal(state.live,mode==='append',mode);
    assert.equal(state.delta,mode==='append'?0:-8,mode);
    assert.deepEqual(state.keys,mode==='append'?['anex%3Asaved']:mode==='new-selection'?['anex%3Anew']:[],mode);
    if(mode==='append') {
      assert.equal(state.focus,'hotel-25');
      assert.equal(state.offset,false);
      assert.equal(state.label,'Другой тур · 2 взр.');
    }
  }
  await page.close();
  console.log('PASS append retains the live selection only across a matching card replacement');
}

async function checkFilteredSelection(browser) {
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><div id="active-filters"></div>
    <main id="cards" style="display:block">
      <article class="hotel-card" style="display:block;height:1350px"></article>
      <article class="hotel-card" style="display:block;height:1200px">
        <section class="current-card-selection" data-selected-key="tourvisor%3Aa">
          <small class="card-selection-filter-note">Не входит в текущие фильтры</small>
          <button data-card-selection="true" data-action="offer" data-key="tourvisor%3Aa">Продолжить выбор</button>
        </section>
      </article>
    </main>`);
  for (const file of ['styles.css','ui.css','facts.css','flights.css']) {
    await page.addStyleTag({path:path.join(bundle,'visual-search',file)});
  }
  await page.addScriptTag({path:path.join(bundle,'visual-search/ui.js')});
  const jump=page.locator('.at21-jump-selection button');
  assert.equal(await jump.count(),1);
  const [label,button]=await jump.evaluate(b=>[b.previousElementSibling,b].map(e=>{
    const r=e.getBoundingClientRect();
    return {right:r.right,left:r.left,height:r.height};
  }));
  assert.ok(label.right<=button.left && button.height>=44);
  const target=page.locator('.card-selection-filter-note');
  assert.ok((await target.boundingBox()).y>844);
  await jump.click();
  const rect=await target.boundingBox();
  assert.ok(rect.y>0 && rect.y+rect.height<844);
  const panel=page.locator('.current-card-selection').first();
  await panel.evaluate(e=>e.parentElement.before(e.parentElement.cloneNode(true)));
  assert.equal(await jump.count(),0);
  await panel.evaluate(e=>e.parentElement.remove());
  assert.equal(await jump.count(),1);
  await panel.evaluate(e=>{
    const copy=e.cloneNode(true);
    copy.querySelector('button').dataset.key='anex%3Ab';
    e.replaceWith(copy);
  });
  assert.equal(await jump.count(),0);
  await panel.evaluate(e=>{
    const copy=e.cloneNode(true);
    copy.dataset.selectedKey='anex%3Ab';
    e.replaceWith(copy);
  });
  assert.equal(await jump.count(),1);
  await target.evaluate(e=>e.remove());
  assert.equal(await jump.count(),0);
  await page.close();
  console.log('PASS filtered selection shortcut follows the unique matching panel');
}

async function checkSelectionPrice(browser) {
  const page = await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><main id="cards" style="display:block">
    <section class="current-card-selection" data-selected-key="anex%3Aoffer">
      <div class="card-selection-copy"><strong>Ваш выбор
        <span class="card-selection-hotel">· Отель на побережье</span></strong></div>
      <div class="card-selection-price"><span>Цена из поиска</span><strong></strong>
        <small>Проверка цены и условий — в деталях</small></div>
      <button class="secondary" data-card-selection="true" data-action="offer"
        data-key="anex%3Aoffer">Продолжить выбор <svg width="16" height="16"></svg></button>
      <div class="card-selection-trip">Перелёт — в деталях тура</div>
    </section></main>`);
  for (const css of ['styles.css','ui.css']) {
    await page.addStyleTag({path:path.join(bundle,'visual-search',css)});
  }
  await page.addScriptTag({path:path.join(bundle,'visual-search/ui.js')});
  for (const [width,scale] of [[320,24],[320,32],[390,16],[390,32],[430,24],[430,32],[760,32],[761,32],[1280,32]]) {
    await page.setViewportSize({width,height:850});
    for (const amount of ['123\u00a0000 ₽','12\u00a0345\u00a0678,99 ₽','Уточняется']) {
      const result = await page.evaluate(({width,scale,amount})=>{
        document.documentElement.style.fontSize = scale+'px';
        const panel = document.querySelector('.current-card-selection');
        panel.style.width = Math.min(width-34,900)+'px';
        const price = panel.querySelector('.card-selection-price strong');
        price.textContent = amount;
        const range = new Range();
        range.selectNodeContents(price);
        const action = panel.querySelector('button');
        const button = action.getBoundingClientRect();
        const rects = Array.from(range.getClientRects());
        return {
          font:parseFloat(getComputedStyle(action).fontSize), height:button.height,
          name:panel.querySelector('.card-selection-hotel').textContent,
          full:button.width >= panel.clientWidth - 2 * parseFloat(getComputedStyle(panel).paddingLeft) - 1,
          clipped:action.scrollWidth > action.clientWidth || action.scrollHeight > action.clientHeight,
          lines:new Set(rects.map(rect=>rect.top)).size,
          fits:price.scrollWidth<=price.clientWidth && panel.scrollWidth<=panel.clientWidth,
          clear:rects.every(rect=>rect.right<=button.left || rect.bottom<=button.top),
          stacked:price.getBoundingClientRect().bottom<=button.top
        };
      },{width,scale,amount});
      const label = [width,scale,amount,JSON.stringify(result)].join(' ');
      assert.ok(result.lines===1 && result.fits && result.clear,label);
      if (width<=760) {
        const minSize = width===320 && scale===32 ? 22 : scale*.875;
        assert.ok(result.font>=minSize && !result.clipped,label);
      }
      if (width<=430 && scale===32) assert.ok(result.stacked && result.full,label);
      // The compact photo can make room for one 48px row on return.
      if (width<=430 && scale===32) assert.equal(result.height,48,label);
      assert.equal(result.name,'Отель на побережье',label);
      if (width===390 && scale===16 && amount.startsWith('123')) assert.ok(!result.stacked,label);
      if (width===320 && amount.startsWith('123')) assert.ok(result.stacked,label);
    }
  }
  // Switching to a Tourvisor offer rebuilds the panel. The hotel
  // heading uses the same gap, but the flight status belongs to the host.
  const panel=page.locator('.current-card-selection');
  for (const name of ['Отель у моря', 'Семейный отель с аквапарком и собственным пляжем']) {
    await panel.evaluate((old,name)=>{
      const next=old.cloneNode(true);
      next.dataset.selectedKey=next.querySelector('button').dataset.key='tourvisor%3Aoffer';
      next.querySelector('.card-selection-hotel').textContent='· '+name;
      next.querySelector('.card-selection-trip').innerHTML='<p>Рейс пока не выбран</p>';
      old.replaceWith(next);
    },name);
    assert.equal(await panel.locator('.card-selection-hotel').textContent(),name);
    assert.equal(await panel.locator('.card-selection-trip').textContent(),'Рейс пока не выбран');
  }
  await page.close();
  console.log('PASS selection amount stays together and clear of the button');
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  try {
    await checkLastVariant(browser,390,844);
    await checkLastVariant(browser,1280,720);
    await checkListGuards(browser);
    await checkListReturn(browser,390,844,true);
    await checkListReturn(browser,430,932,false);
    await checkFilterClearance(browser);
    await checkBrief(browser,false,'Санкт-Петербург');
    await checkListFit(browser,390,844);
    await checkListFit(browser,1280,720);
    await checkMobileMeal(browser);
    await checkMobileMeal(browser,true);
    await checkReturnCaption(browser);
    await checkReturnCaption(browser,true);
    for (const mobile of [true,false]) await checkBrief(browser,mobile);
    await checkResume(browser);
    await checkHotelFacts(browser);
    await checkHotelHeading(browser);
    await checkStartingPrice(browser);
    await checkHotelChangeOnAppend(browser);
    await checkChangedSelectionOnAppend(browser);
    await checkSelectionOnAppend(browser);
    await checkFilteredSelection(browser);
    await checkSelectionPrice(browser);
    await checkHotelPriceLabel(browser);
    await checkDesktopMeal(browser);
    await checkShortTour(browser);
    await checkRotatedReturn(browser,false);
    await checkRotatedReturn(browser,true);
    await checkRotatedReturn(browser,true,false);
    await checkRotatedReturn(browser,true,true,768);
    for (const size of [[390,844,16,false],[320,568,20,true]]) await checkCompact(browser,...size);
    for (const size of [[390,844,'mixed-visible'],[430,932,'mixed-edge'],[390,844,'mixed-own'],
                        [390,844,'mixed'],[430,932,'mixed-finish'],[390,844,'mixed-moving'],
                        [390,844,'price'],[430,932,'finish'],[1280,720,'finish'],
                        [1440,900,'focus'],[390,844,'moving']]) {
      await checkInsertion(browser,...size);
    }
    for (const size of [[390,844,16],[430,932,16],[1280,720,16],[1440,900,16],[320,568,20],[860,900,20]]) {
      await check(browser,...size);
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
