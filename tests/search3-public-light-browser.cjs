'use strict';
// Called only by the compiled public LIVE harness. It owns the loopback
// server, artifact digests, request allowlist and per-context transport.
const assert=require('node:assert/strict');
const {fixture}=require('./search3-visual-live-fixture.cjs');
const catalogPath='/_preview/search3-local-candidate/data/search3-destination-read-v1.php';
const searchPath='/poisk-turov/',localPath='/_preview/search3-local-candidate/data/search3-local-results-read-v1.php';
function cases(viewports){
 if(process.env.ANYTOUR_SEARCH3_FORM_START_V1!=='1'||process.env.ANYTOUR_SEARCH3_LIGHT_ENTRY_V1!=='1')return [];
 return viewports.filter(v=>v.width===1280||v.width===390&&v.height===844).map(viewport=>({viewport,standalone:true}));
}
async function formStart(request,url){
 assert.equal(request.method(),'GET');assert.equal(url.search,'?action=form_start');
 // Combine the same three fictional catalogues, outside the browser request ledger.
 const source=fixture();
 const {items}=await source.json('/data/departures-v1.php');
 const departureId=items.find(item=>item.name==='Москва').id;
 const countries=await source.json(catalogPath+'?action=countries&departureId='+departureId);
 const {data:mealCatalog}=await source.json(localPath,
  {body:JSON.stringify({action:'meal_catalog',provider:'tourvisor',scopeKey:'global'})});
 return {ok:true,source:'anytour-search3-form-v1',items,departureId,countries,mealCatalog};
}
async function journey({page,origin,viewport,row,transport,tv,counts,privateRequests,capture}){
 const clean=origin+searchPath,find=page.locator('#search-form .search-submit:not(:disabled)');
 const requested=row.requestedDocuments=[];
 page.on('request',r=>{if(r.isNavigationRequest()&&r.frame()===page.mainFrame())requested.push(r.url());});
 const readCounts=()=>counts(transport,tv);
 const idle=()=>page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');
 await page.goto(clean);await find.waitFor();
 const initial=await page.evaluate(()=>({
  entry:AnyTourPublicConfigV1.entry,valid:AnyTourPublicConfigV1.valid,formOnly:V2_CONFIG.search3FormOnly,
  profile:V2_CONFIG.search3PublicEntry,standalone:document.querySelector('script[data-search3-public-config]').dataset.search3Standalone,
  catalogOnly:AnyTourPrototypeData.navigationOnly,defaults:AnyTourPrototypeData.initialSearch,
  js:[...document.scripts].filter(n=>n.src).map(n=>new URL(n.src).pathname),
  css:[...document.styleSheets].filter(n=>n.href).map(n=>new URL(n.href).pathname)
 }));
 assert.equal(page.url(),clean);assert.equal(initial.entry,'search');assert(initial.valid&&initial.formOnly&&initial.catalogOnly);
 assert.equal(initial.profile,'live');assert.equal(initial.standalone,'1');
 assert.equal(await page.locator('.home-hero').count(),0);
 assert.equal(initial.js.length,11);
 assert.equal(new Set(initial.js).size,11);
 for(const path of ['/visual-search/search-form-v1.js','/visual-search/search-data-v1.js','/search3-local-db-provider-v1.js'])assert(initial.js.includes(path),path);
 assert(initial.css.includes('/visual-search/home-form-v1.css'));
 for(const path of ['/visual-search/app.js','/prototype-search/data.js','/visual-search/styles.css','/visual-search/home-form-v1.js','/visual-search/home-data-v1.js']){
  assert(!row.network.some(r=>r.path===path),'clean search must omit '+path);
 }
 assert.equal(row.formStarts,1,'one combined catalogue request on entry');
 assert.equal(privateRequests(),0);
 row.initial=initial;await capture('entry');

 const prices=()=>transport.calls.filter(c=>c.url===localPath&&c.action==='price_calendar');
 assert.equal(prices().length,0,'opening the form alone does not fetch calendar prices');
 await page.locator('#search-form [data-action="dates"]').click();
 const day=initial.defaults.from,cell=page.locator('#date-calendar [data-date="'+day+'"]');
 await cell.locator('small').filter({hasText:/^97,5$/}).waitFor();
 await page.locator('#date-selection-price .calendar-minimum strong').waitFor();
 await page.locator('.date-choice-tools[aria-busy="false"]').waitFor();
 assert(await page.locator('.date-choice-tools .calendar-legend').isHidden(),'both local calendar sources settled');
 assert.match(await cell.getAttribute('aria-label'),/97\s*500\s*₽/);
 assert.match(await page.locator('#date-selection-price').textContent(),/97\s*500\s*₽/);
 const matching=prices().map(c=>c.body).filter(r=>r.dateFrom<=day&&r.dateTo>=day);
 assert.equal(matching.length,1,'one observation read covers the first selected day');
 const scope={departureId:1,countryId:4,nightsFrom:7,nightsTo:7,adults:2,childs:[],priceFrom:null,priceTo:null};
 for(const [key,value]of Object.entries(scope))assert.deepEqual(matching[0][key],value,'calendar scope '+key);
 assert.equal(privateRequests(),0);assert.deepEqual(readCounts(),{tv:0,anex:0});
 row.calendar={day,price:97500,request:matching[0],counts:readCounts()};
 await capture('calendar');
 await page.locator('#modal .modal-header [data-action="close-modal"]').click();await idle();
 // Closing a picker may canonicalize the current defaults via replaceState.
 // It must not change the dates, authorize a search or load a new document.
 const closed=new URL(page.url());
 assert.equal(closed.origin+closed.pathname+closed.hash,clean);
 assert.deepEqual(requested,[clean]);assert.equal(row.documentCommits.length,1);
 assert(!closed.searchParams.has('searched'));
 if(closed.search){
  const defaults=new URLSearchParams({scenario:'live',...initial.defaults,ages:initial.defaults.ages.join(',')});
  assert.deepEqual([...closed.searchParams].sort(),[...defaults].sort(),'calendar Cancel preserves the exact initial trip');
 }
 row.calendar.afterClose=closed.href;
 assert.equal(privateRequests(),0,'calendar prices stay local');

 // Mobile exercises early combined reads on the result page. Selecting a
 // meal on desktop requires the separate dictionary path instead.
 const meal=viewport.width===1280;
 if(meal){
  await page.locator('#search-form [data-action="guests"]').click();
  await page.locator('[data-action="adults-plus"]').click();
  await page.locator('[data-action="children-plus"]').click();
  await page.locator('[data-action="child-age"][data-index="0"]').click();
  await page.locator('[data-action="age-pick"][data-value="12"]').click();
  await page.locator('[data-action="apply-age"]').click();
  await page.locator('[data-action="apply-guests"]').click();await idle();
 }
 await page.locator('#quick-stars [data-value="5"]').click();
 if(meal){
  await page.locator('#quick-meal').click();await page.locator('[data-meal-choice][value="Всё включено"]').check();
  await page.locator('[data-action="apply-meals"]').click();await idle();
 }
 await page.locator('#quick-budget').click();await page.locator('#budget-max').fill('240000');
 await page.locator('[data-action="apply-budget"]').click();await idle();
 const expected={...initial.defaults,scenario:'live',ages:'',stars:'5',max:'240000',...(meal?{adults:3,ages:'12',meals:'Всё включено'}:{})};
 const checkURL=(href,searched)=>{
  const url=new URL(href);
  assert.equal(url.origin,origin);assert.equal(url.pathname,searchPath);
  for(const [key,value]of Object.entries(expected))assert.deepEqual(url.searchParams.getAll(key),[String(value)],key+' retained once');
  assert.deepEqual(url.searchParams.getAll('searched'),searched?['1']:[]);
 };
 checkURL(page.url(),false);assert.equal(privateRequests(),0);
 assert.deepEqual(readCounts(),{tv:0,anex:0});
 await capture('confirmed');
 const before=page.url();
 await Promise.all([page.waitForURL(url=>url.pathname===searchPath&&url.searchParams.get('searched')==='1'),find.click()]);
 await page.locator('.hotel-card').first().waitFor();
 await page.waitForFunction(()=>window.dataLayer?.some(r=>r.v2_event==='search_complete'));
 assert.equal(requested.length,2,'one receiver request after Find');
 assert.equal(requested[0],clean);checkURL(requested[1],true);
 assert.equal(row.documentCommits.length,2,'one full receiver load after Find');
 checkURL(row.documentCommits[1],true);checkURL(page.url(),true);
 assert.equal(await page.locator('script[data-search3-receive="1"]').count(),1);
 assert.equal(await page.locator('script[data-search3-standalone]').count(),0);
 assert.equal(row.formStarts,meal?1:2,'only eligible receivers reuse the form snapshot');
 assert.deepEqual(readCounts(),{tv:1,anex:1});
 const events=await page.evaluate(()=>window.dataLayer.map(r=>r.v2_event));
 for(const action of ['search_started','search_complete'])assert.equal(events.filter(v=>v===action).length,1,action);
 assert(!events.includes('lead_submitted'));
 const tourvisor=tv.calls.find(c=>c.action==='tv_search').body.params;
 const anex=transport.calls.find(c=>c.action==='search'&&c.url.endsWith('/api-anex-search3-preview.php')).body.params;
 const shared={departureId:'1',countryId:'4',dateFrom:expected.from,dateTo:expected.to,nightsFrom:7,nightsTo:7,adults:expected.adults,childs:meal?[12]:[],priceTo:'240000'};
 for(const params of [tourvisor,anex])for(const [key,value]of Object.entries(shared))assert.deepEqual(params[key],value,key+' in supplier request');
 assert.equal(tourvisor.hotelCategory,'5');assert.equal(tourvisor.meal,meal?'7':'');
 row.firstSearch={url:page.url(),counts:readCounts(),tourvisor,anex,events};await capture('receiver');
 const requests=privateRequests();
 await page.goBack();await find.waitFor();checkURL(page.url(),false);
 assert.equal(page.url(),before,'Back restores the confirmed form');
 assert.match(await page.locator('#guests-label').textContent(),meal?/3 взр/:/2 взр/);
 if(meal)assert.match(await page.locator('#guests-detail').textContent(),/12 лет/);
 assert.match(await page.locator('#budget-label').textContent(),/240\s*000/);
 assert.equal(await page.locator('.hotel-card').count(),0);
 await capture('back');
 await page.reload();await find.waitFor();checkURL(page.url(),false);
 assert.equal(await page.locator('.hotel-card').count(),0);
 assert.equal(privateRequests(),requests,'Back and reload do not prepare a second supplier operation');
 assert.deepEqual(readCounts(),{tv:1,anex:1});assert.deepEqual(row.handoffs,[]);
 row.restored=page.url();
}
module.exports={cases,catalogPath,formStart,journey};
