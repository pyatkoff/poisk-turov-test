// One owner-requested preview journey. Public UI only, a single submit, no retries or contacts.
'use strict';
const fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const origin='https://anytoour.ru',url='https://anytoour.ru/_preview/search3-next-candidate/visual-search/?country=1&origin=%D0%9C%D0%BE%D1%81%D0%BA%D0%B2%D0%B0&from=2027-01-21&to=2027-01-21&minNights=5&maxNights=7&adults=2&ages=',dir='visual-live-evidence/search-review';
const budget={tv_search:1,tv_continue:5,tv_status:40,tv_results:20,tv_tour:1,tv_flights:1,search:1,continue:3,expand:1,offer:1,quote_start:1,quote_calculate:1,additional_prices:1,flights:1};
const log={date:new Date().toISOString(),actions:{},responses:[],images:0,blocked:0,stages:[],errors:[]};
fs.mkdirSync(dir,{recursive:true});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function journey(){
 const browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1280,height:850},locale:'ru-RU',timezoneId:'Europe/Moscow',serviceWorkers:'block'});
 page.setDefaultTimeout(7500);
 let stage='open',started=false,requests=0,lastChange=0,images=new Set();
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
  if(u.origin==='https://static.tourvisor.ru'&&res.ok()&&req.resourceType()==='image')log.images++;
  if(!u.pathname.endsWith('/api-anex-search3-preview.php')||req.method()!=='POST')return;
  try{
   const action=req.postDataJSON().action;if(!Object.hasOwn(budget,action))return;
   const body=await res.json(),v=body?.data,d=v?.data;
   log.responses.push({action,http:res.status(),ok:body?.ok===true,hotels:v?.hotels?.length,rows:Array.isArray(d)?d.length:undefined,offers:v?.offers?.length,choices:v?.choices?.length,verified:v?.final_price_verified===true||undefined,quota:body?.error==='monthly_quota_exhausted'||undefined});
   lastChange=Date.now();
  }catch{log.errors.push('unreadable response');}
 });
 try{
  const landed=await page.goto(url,{waitUntil:'domcontentloaded',timeout:20000});log.http=landed?.status();
  if(!landed?.ok()||new URL(page.url()).origin!==origin||new URL(page.url()).pathname!==new URL(url).pathname)return;
  stage='setup';await wait('.search-submit:not(:disabled)',18000);
  const fields=await page.locator('#search-form').textContent({timeout:4000});log.form=fields.replace(/\s+/g,' ').slice(0,250);
  if(!/Москв/i.test(fields)||!/Египет/i.test(fields)||!/21\s*янв/i.test(fields)||!/5\s*[-–—]\s*7/.test(fields)||!/2\s*взр/i.test(fields))return;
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
  stage='gallery';const good=await cards.evaluateAll(els=>els.findIndex(el=>el.querySelector('.hotel-image')?.naturalWidth>0&&el.querySelector('.card-photo-arrow')));
  if(good>=0){
   const hotel=cards.nth(good);await hotel.locator('.hotel-image-button').click();
   if(await wait('#gallery-image',4000)){await click('[data-action="gallery-next"]');await pause(1100);log.galleryWidth=await page.locator('#gallery-image').evaluate(el=>el.naturalWidth);await shot('03-gallery');}
   await close();
  }
  stage='offers';
  for(const provider of ['tourvisor','anex']){
   const pick=page.locator('.hotel-card:has([data-action="all-offers"])').filter({has:page.locator('[data-card-entry][data-key^="'+provider+'%3A" i]')}).first();
   const others=page.locator('.hotel-card [data-action="all-offers"]');
   const button=await pick.count()?pick.locator('[data-action="all-offers"]').first():others.first();
   if(!await button.count())continue;
   await button.click();if(!await wait('#all-offers-list .offer',7000)){await close();continue;}
   await shot('04-'+provider+'-offers');
   const option='#all-offers-list [data-action="offer"].primary[data-key^="'+provider+'%3A" i]';
   if(await click(option)){
    stage=provider;
    if(provider==='anex'){
     await pause(700);if(await click('#modal [data-action="refresh-hotel"]'))await wait('#modal [data-action="select-anex-tour"]');
     await shot('05-anex-room');
     if(await click('#modal [data-action="select-anex-tour"]')){
      await wait('#modal [name="anex-package-choice"],#modal [data-action="anex-package-quote"],#modal [data-action="anex-application-preview"]',20000);
      if(await click('#modal [data-action="anex-package-quote"]'))await wait('#modal [name="anex-package-choice"],#modal [data-action="anex-application-preview"]',20000);
      if(await ready('#modal [name="anex-package-choice"]'))await shot('06-anex-flights');
      if(await click('#modal [data-action="anex-package-calculate"]:not(:disabled)'))await wait('#modal [data-action="anex-application-preview"]',20000);
     }
    }else{
     await pause(1000);
     if(!log.actions.tv_tour)await click('#modal-footer [data-action="start-lead"]');
     await wait('#modal-footer [data-action="confirm-tour"],#modal-footer [data-action="start-tour-flights"],#modal-footer [data-action="contact-flights"],#modal-footer [data-action="retry-flights"]',9000);
    }
    await shot('07-'+provider+'-tour');
   }
   await close();
  }
 }catch(e){log.errors.push({stage,name:e.name});}
 finally{await browser.close();console.log('SEARCH3 REVIEW',JSON.stringify(log));fs.writeFileSync(path.join(dir,'summary.json'),JSON.stringify(log,null,2));}
}
module.exports=journey;
