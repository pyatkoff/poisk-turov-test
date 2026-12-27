// One owner-requested preview journey. Public UI only, a single submit, no retries or contacts.
'use strict';
const fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const origin='https://anytoour.ru',url='https://anytoour.ru/_preview/search3-next-candidate/visual-search/?country=1&origin=%D0%9C%D0%BE%D1%81%D0%BA%D0%B2%D0%B0&from=2027-01-22&to=2027-01-22&minNights=5&maxNights=7&adults=2&ages=',dir='visual-live-evidence/photo-review/anex';
const budget={tv_search:1,tv_continue:5,tv_status:40,tv_results:20,tv_tour:0,tv_flights:0,search:1,continue:3,expand:1,offer:1,quote_start:1,quote_calculate:1,additional_prices:1,flights:1};
const log={date:new Date().toISOString(),actions:{},responses:[],images:0,blocked:0,stages:[],errors:[]};
fs.mkdirSync(dir,{recursive:true});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function journey(){
 const browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1280,height:850},locale:'ru-RU',timezoneId:'Europe/Moscow',serviceWorkers:'block'});
 page.setDefaultTimeout(7500);
 const photoBytes=new Map(),missing=new Set(),counts=new Map();let stage='open',started=false,requests=0,lastChange=0,images=new Set();
 const ready=async selector=>page.locator(selector).first().isVisible().catch(()=>false);
 const click=async selector=>{const el=page.locator(selector).first();if(!await el.isVisible()||!await el.isEnabled())return false;await el.click({timeout:4000});return true;};
 const shot=async label=>{
  for(const [width,height] of [[390,844],[1280,850]]){
   await page.setViewportSize({width,height});await pause(450);
   const item=await page.evaluate(()=>{
    const d=document,m=d.querySelector('#modal[open]'),host=m?.querySelector('#modal-body')||d.documentElement;
    const loaded=[...d.querySelectorAll('.hotel-image')].filter(el=>el.naturalWidth>0);
    return {width:innerWidth,overflow:host.scrollWidth>host.clientWidth+1,visibleRows:d.querySelectorAll('.hotel-card').length,loaded:loaded.length,failed:d.querySelectorAll('.hotel-card.compact-photo').length,title:m?.querySelector('#modal-title')?.textContent?.trim().slice(0,70),pairs:d.querySelectorAll('[name="anex-package-choice"]').length,total:m?.querySelector('.footer-total strong')?.textContent?.slice(0,28)};
   });
   log.stages.push({label,...item});
   await page.screenshot({path:path.join(dir,label+'-'+width+'.png'),animations:'disabled',timeout:6000}).catch(()=>log.errors.push('screenshot'));
  }
 };
 const close=async()=>{if(await ready('#modal[open]')){await click('#modal[open] [data-action="close-modal"]:visible');await pause(420);}};
 const wait=async(selector,time=14500)=>page.locator(selector).first().waitFor({state:'visible',timeout:time}).then(()=>true,()=>false);
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname;
  if(u.origin==='https://static.tourvisor.ru'&&p.startsWith('/hotel_pics/')&&req.method()==='GET'&&req.resourceType()==='image'&&images.size<100){
   images.add(u.href);return route.continue();
  }
  if(u.origin!==origin||/lead.*\.php|messenger.*\.php|booking|analytics.*\.php/i.test(p))return route.abort();
  if(p.endsWith('/api-anex-search3-preview.php')||p==='/api-v2.php'){
   let action=u.searchParams.get('action');if(req.method()==='POST')try{action=req.postDataJSON()?.action}catch{}
   if(Object.hasOwn(budget,action)){
    if(!started||(log.actions[action]||0)>=budget[action]||requests>=70){log.blocked++;return route.abort();}
    log.actions[action]=(log.actions[action]||0)+1;requests++;lastChange=Date.now();
   }else if(req.method()!=='GET'||/search_start|search_continue|tour$|flight|lead|booking|order|pay|quote/i.test(action||'')){log.blocked++;return route.abort();}
  }else if(req.method()!=='GET'&&!p.endsWith('/search3-local-results-read-v1.php'))return route.abort();
  return route.continue();
 });
 page.on('response',async res=>{
  const req=res.request(),u=new URL(req.url());
  if(u.origin==='https://static.tourvisor.ru'&&res.ok()&&req.resourceType()==='image'){log.images++;if(photoBytes.size<35&&u.pathname.startsWith('/hotel_pics/'))photoBytes.set(u.href,res.body().then(body=>body.length>4000&&body.length<5000000?{body,contentType:res.headers()['content-type']||'image/jpeg'}:null).catch(()=>null));}
  if(u.pathname.endsWith('hotel-details-read-v1.php')&&u.searchParams.get('catalog')==='anytour'){
   const data=await res.json().catch(()=>({}));for(const id of data?.missingLegacyIds||[])if(Number.isSafeInteger(Number(id)))missing.add(Number(id));
  }
  if(!u.pathname.endsWith('/api-anex-search3-preview.php')||req.method()!=='POST')return;
  try{
   const action=req.postDataJSON().action;if(!Object.hasOwn(budget,action))return;
   const body=await res.json(),v=body?.data,d=v?.data;
   if(action==='tv_results'&&Array.isArray(d))for(const h of d)if(Number.isSafeInteger(Number(h.id)))counts.set(Number(h.id),h.tours?.length||0);
   if(action==='search'||action==='expand')log[action+'Options']=v?.hotels?.reduce((n,h)=>n+(h.tours||h.offers||[]).length,0);
   log.responses.push({action,http:res.status(),ok:body?.ok===true,hotels:v?.hotels?.length,rows:Array.isArray(d)?d.length:undefined,offers:v?.offers?.length,choices:v?.choices?.length,verified:v?.final_price_verified===true||undefined,quota:body?.error==='monthly_quota_exhausted'||undefined});
   lastChange=Date.now();
  }catch{log.errors.push('unreadable response');}
 });
 try{
  const landed=await page.goto(url,{waitUntil:'domcontentloaded',timeout:20000});log.http=landed?.status();
  if(!landed?.ok()||new URL(page.url()).origin!==origin||new URL(page.url()).pathname!==new URL(url).pathname)return;
  stage='setup';await wait('.search-submit:not(:disabled)',18000);
  const fields=await page.locator('#search-form').textContent({timeout:4000});log.form=await page.locator('#dates-label, #nights-label, #guests-label').allTextContents();
  if(!/Москв/i.test(fields)||!/Египет/i.test(fields)||!/22\s*янв/i.test(fields)||!/5\s*[-–—]\s*7/.test(fields)||!/2\s*взр/i.test(fields))return;
  log.connected=await page.evaluate(()=>window.V2_CONFIG?.search3TVSessionEnabled===true&&!!window.V2_CONFIG?.anexApi);if(!log.connected)return;
  await shot('01-form');
  stage='submit';started=true;await page.locator('button.search-submit').first().click({timeout:6000});
  stage='results';const until=Date.now()+85000;
  while(Date.now()<until){
   await pause(1250);
   if(log.actions.tv_results&&log.responses.some(r=>r.action==='search')&&Date.now()-lastChange>5500&&!await ready('#search-status:visible'))break;
   if(Date.now()-lastChange>12000&&lastChange&&await ready('.hotel-card')&&log.actions.tv_results)break;
  }
  log.summary=(await page.locator('#results-summary').textContent()).trim().slice(0,180);
  log.status=(await page.locator('#search-status').textContent()).replace(/\s+/g,' ').slice(0,160);
  if(!await ready('.hotel-card')){await shot('02-empty');return;}
  const cards=page.locator('.hotel-card');
  await cards.first().scrollIntoViewIfNeeded();await pause(1000);
  log.first=await cards.evaluateAll(els=>els.slice(0,10).map(el=>({hotel:el.querySelector('.hotel-card-name')?.textContent,provider:el.querySelector('[data-card-entry]')?.dataset.key?.match(/^(tourvisor|anex|andromeda)/i)?.[1],photos:el.querySelector('.photo-count')?.textContent?.trim(),loaded:el.querySelector('.hotel-image')?.naturalWidth>0})));
  await shot('02-results');
  log.missing=[...missing].slice(0,10).map(id=>[id,counts.get(id)]);
  stage='gallery';const good=await cards.evaluateAll(els=>els.findIndex(el=>el.querySelector('.hotel-image')?.naturalWidth>0&&el.querySelector('.card-photo-arrow')));
  if(good>=0){
   const hotel=cards.nth(good);await hotel.locator('.hotel-image-button').click();
   if(await wait('#gallery-image',4000)){await click('[data-action="gallery-next"]');await pause(1100);log.galleryWidth=await page.locator('#gallery-image').evaluate(el=>el.naturalWidth);await shot('03-gallery');}
   await close();
  }
  // Compare the same card and photo bytes offline with a forced missing cover.
  try{
   const source=file=>file.slice(file.indexOf('const loadedCardImages='),file.indexOf('function paintResultCards('));
   const before=source(require('node:child_process').execFileSync('git',['show','HEAD^:v2/visual-search/app.js'],{encoding:'utf8'}));
   const after=source(fs.readFileSync('v2/visual-search/app.js','utf8'));
   for(const width of [390,1280]){
    await page.setViewportSize({width,height:900});await pause(350);
    const card=await cards.nth(good).evaluate(node=>{
     const photos=[...node.querySelectorAll('.card-thumb img')].map(img=>img.src);
     const clone=node.cloneNode(true);
     for(const el of clone.querySelectorAll('[data-key],[data-minimum-key],[data-offer-key]')){el.removeAttribute('data-key');el.removeAttribute('data-minimum-key');el.removeAttribute('data-offer-key');}
     const css=[...document.styleSheets].filter(sheet=>!sheet.href||new URL(sheet.href).origin===location.origin).flatMap(sheet=>[...sheet.cssRules].map(rule=>rule.cssText)).join('\n');
     return {photos,html:clone.outerHTML,css,width:node.getBoundingClientRect().width,id:Number(node.dataset.hotelId),hotel:node.querySelector('.hotel-card-name')?.textContent};
    });
    if(card.photos.length<2)continue;
    const cached=new Map();
    for(const url of card.photos.slice(1)){
     const capture=await photoBytes.get(url);if(capture)cached.set(url,capture);
    }
    if(!cached.size)continue;
    for(const [mode,code] of [['before',before],['after',after]]){
     const copy=await browser.newPage({viewport:{width,height:1200},javaScriptEnabled:true,serviceWorkers:'block'});
     try{
      await copy.route('**/*',route=>cached.has(route.request().url())?route.fulfill(cached.get(route.request().url())):route.abort());
      await copy.setContent('<!doctype html><html lang="ru"><body><div id="cards" style="width:'+card.width+'px">'+card.html+'</div></body></html>');
      await copy.addStyleTag({content:card.css});
      const instance=copy.locator('.hotel-card');
      await instance.scrollIntoViewIfNeeded();
      await copy.waitForTimeout(300);
      await copy.evaluate(({id,photos,code})=>{
       const test=new Function('hotels','state','icon','photoUrl',code+';return {failCardPhoto,showCardPhoto};');
       const el=document.querySelector('.hotel-image'),ui=test([{id,photos}],{photoIndexes:{}},()=>document.querySelector('.photo-missing-label svg')?.outerHTML||'',(hotel,index)=>hotel.photos[index]);
       el.addEventListener('load',()=>ui.showCardPhoto(el));
       el.addEventListener('error',()=>ui.failCardPhoto(el));
       ui.failCardPhoto(el);
      },{id:card.id,photos:card.photos,code});
      await copy.waitForTimeout(450);
      const measured=await instance.evaluate(el=>({image:el.querySelector('.hotel-image').naturalWidth,index:el.querySelector('.photo-index').textContent,compact:el.classList.contains('compact-photo'),price:el.querySelector('.starting-price strong').textContent,overflow:el.scrollWidth>el.clientWidth+1}));
      (log.comparison??=[]).push({mode,width,hotel:card.hotel,...measured});
      await instance.screenshot({path:path.join(dir,'cover-'+mode+'-'+width+'.png'),animations:'disabled'});
     }finally{await copy.close();}
    }
   }
  }catch(e){log.comparisonError=e.name;}
  await page.setViewportSize({width:1280,height:850});stage='offers';
  for(const provider of ['anex']){
   const preferred=page.locator('.hotel-card:has([data-action="all-offers"])').filter({hasText:/TROPITEL DAHAB OASIS/}).filter({has:page.locator('[data-card-entry][data-key^="anex%3A" i]')});
   const pick=page.locator('.hotel-card:has([data-action="all-offers"])').filter({has:page.locator('[data-card-entry][data-key^="'+provider+'%3A" i]')}).first();
   const others=page.locator('.hotel-card [data-action="all-offers"]');
   const button=await preferred.count()?preferred.first().locator('[data-action="all-offers"]').first():await pick.count()?pick.locator('[data-action="all-offers"]').first():others.first();
   if(!await button.count())continue;
   await button.click();if(!await wait('#all-offers-list .offer',7000)){await close();continue;}
   await shot('04-'+provider+'-offers');
   const option='#all-offers-list [data-action="offer"].primary[data-key^="'+provider+'%3A" i]';
   if(await click(option)){
    stage=provider;
    if(provider==='anex'){
     await pause(550);
     const exact='#modal [data-action="select-anex-tour"]';
     if(!await ready(exact)&&await click('#modal [data-action="refresh-hotel"]')){
      await wait(exact+','+option,18000);await pause(600);
      if(!await ready(exact)){
       log.afterExpand={shown:await page.locator('#all-offers-list .offer').count(),anex:await page.locator(option).count()};
       await shot('05-expanded');
       if(!await ready(option)&&await click('[data-action="group-more"]'))await pause(350);
       if(await click(option))await wait(exact,4000);
      }
     }
     await shot('05-anex-room');
     if(await click('#modal [data-action="select-anex-tour"]')){
      await wait('#modal [name="anex-package-choice"],#modal [data-action="anex-package-quote"],#modal [data-action="anex-application-preview"]',20000);
      if(await click('#modal [data-action="anex-package-quote"]'))await wait('#modal [name="anex-package-choice"],#modal [data-action="anex-application-preview"]',20000);
      if(await ready('#modal [name="anex-package-choice"]')){
       await shot('06-anex-flights');
       log.pairCount=await page.locator('#modal [name="anex-package-choice"]').count();
       log.route=await page.locator('#modal .anex-pair-option').first().innerText().then(x=>x.slice(0,650));
      }
      if(await click('#modal [data-action="anex-package-calculate"]:not(:disabled)'))await wait('#modal [data-action="anex-application-preview"]',20000);
     }
    }
    await shot('07-'+provider+'-tour');
    if(await click('#modal [data-action="anex-application-preview"]')){await pause(600);await shot('08-contact');}
   }
   await close();
  }
 }catch(e){log.errors.push({stage,name:e.name});}
 finally{await browser.close();console.log('SEARCH3 ANEX REVIEW',JSON.stringify(log));fs.writeFileSync(path.join(dir,'summary.json'),JSON.stringify(log,null,2));}
}


module.exports=async function photoReview(browser,origin,base,root){
 await journey();
 const {execFileSync}=require('node:child_process'),assert=require('node:assert/strict');
 const previous=execFileSync('git',['show','HEAD^:v2/visual-search/app.js'],{encoding:'utf8',maxBuffer:2000000});
 const snapshot=JSON.parse(fs.readFileSync(path.join(root,'visual-search/fixtures/live-search-2026-09-23.json'),'utf8'));
 const dir='visual-live-evidence/photo-review',rows=[],assets=new Map();
 fs.mkdirSync(dir,{recursive:true});
 const source=snapshot.hotels.find(h=>h.id===2123&&h.name==='ART CITY');
 assert(source&&source.photos.length===4);
 const photos=source.photos.slice(1);
 await Promise.all(photos.map(async url=>{
  assert(/^https:\/\/static\.tourvisor\.ru\/hotel_pics\/verybig\/4\/30601-\d+\.jpg$/.test(url));
  try{
   const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10500)});
   if(!res.ok||!res.headers.get('content-type')?.startsWith('image/'))return;
   const body=Buffer.from(await res.arrayBuffer());
   if(body.length<5000000&&body.length>4000)assets.set(url,{contentType:res.headers.get('content-type'),body});
  }catch{}
 }));
 console.log('SEARCH3 REVIEW PHOTOS',assets.size,photos.length);
 const real=assets.size>0;
 for(const width of [390,1280])for(const mode of ['before','after']){
  const page=await browser.newPage({viewport:{width,height:width===390?844:900},locale:'ru-RU',serviceWorkers:'block'});
  page.setDefaultTimeout(7500);
  let replaced=false;
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url()),p=u.pathname;
   if(assets.has(u.href))return route.fulfill(assets.get(u.href));
   if(u.origin!==origin)return route.abort();
   if(mode==='before'&&p.endsWith('/visual-search/app.js')){replaced=true;return route.fulfill({contentType:'application/javascript',body:previous});}
   if(p.endsWith('/live-search-2026-09-23.json'))return route.fulfill({json:{...snapshot,hotels:[source],capturedOfferCount:source.offers.length,visibleTotalOffers:source.offers.length}});
   if(!real&&p.endsWith('/assets/photo-1.jpg'))return route.abort();
   return route.continue();
  });
  try{
   await page.goto(origin+base+'visual-search/?scenario='+(real?'snapshot':'flights'));
   const card=page.locator('.hotel-card').first();
   await card.scrollIntoViewIfNeeded();
   if(mode==='before')assert(replaced);
   if(mode==='before')await page.locator('.hotel-card.compact-photo').first().waitFor({state:'attached'});
   else await page.waitForFunction(()=>document.querySelector('.hotel-card .hotel-image')?.naturalWidth>0,null,{timeout:8500});
   await page.waitForTimeout(500);
   const report=await card.evaluate(el=>{
    const img=el.querySelector('.hotel-image');
    return {hotel:el.querySelector('.hotel-card-name').textContent,loaded:img.naturalWidth,compact:el.classList.contains('compact-photo'),counter:el.querySelector('.photo-index').textContent,
     width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth+1,visiblePrice:el.querySelector('.starting-price strong').textContent,thumbnailCount:[...el.querySelectorAll('.card-thumb img')].filter(n=>n.naturalWidth>0).length};
   });
   rows.push({mode,...report});
   console.log('SEARCH3 REVIEW CARD',mode,JSON.stringify(report));
   await card.screenshot({path:path.join(dir,mode+'-'+width+'.png'),animations:'disabled'});
   if(mode==='after'){
    await card.locator('.hotel-image-button').click();
    await page.waitForFunction(()=>document.querySelector('#gallery-image')?.naturalWidth>0,null,{timeout:5000});
    assert.equal(await page.locator('#gallery-image').evaluate(n=>n.src),await card.locator('.hotel-image').evaluate(n=>n.src));
    await page.screenshot({path:path.join(dir,'gallery-'+width+'.png'),animations:'disabled'});
    await page.locator('#modal .modal-header [data-action="close-modal"]').click();
    if(real){
     await card.locator('[data-action="all-offers"]').first().click();
     await page.locator('#all-offers-list .offer').first().waitFor();
     await page.screenshot({path:path.join(dir,'offers-'+width+'.png'),animations:'disabled'});
    }
   }
  }catch(e){console.log('SEARCH3 REVIEW OBSERVATION',mode,width,e.name,String(e.message).split('\n')[0].slice(0,120));}
  finally{await page.close();}
 }
 fs.writeFileSync(path.join(dir,'scope.json'),JSON.stringify({real,when:snapshot.capturedAt,blockedFirstImage:true,rows},null,2));
};
