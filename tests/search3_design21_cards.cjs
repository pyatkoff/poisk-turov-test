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

async function check(browser,width,height,scale) {
  const page = await browser.newPage({viewport:{width,height},locale:'ru-RU',
    isMobile:width<=760,hasTouch:width<=760,reducedMotion:'reduce',serviceWorkers:'block'});
  const errors = [];
  const fixture = scale===16 ? delayedProfile(adapter,width) : adapter;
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
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  try {
    for (const size of [[390,844,16],[430,932,16],[1280,720,16],[1440,900,16],[320,568,20],[860,900,20]]) {
      await check(browser,...size);
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
