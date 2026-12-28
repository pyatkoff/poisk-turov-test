'use strict';
// Target visual-search, fictional HTTP only. Empty APD must not end flight reads.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
async function ordinaryRegularRoutingVM(){
 const vm=require('node:vm'),app=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8');
 const slice=(a,b)=>{const start=app.indexOf(a),end=app.indexOf(b,start);assert(start>=0&&end>start,a);return app.slice(start,end);};
 const functions=[slice('function continueHotelOffer(','function acceptSelectedOfferPrice('),slice('async function refreshLiveHotel(','function refreshHotel('),
  slice('function restoreProviderView(','const flightPairFor='),slice('async function loadAnexPackageQuote(','function anexFlightInventoryHTML('),
  slice('function terminalOfferQuote(','function offerQuoteFailure('),slice('function retainedProviderView(','// Reflect the retained receipt'),
  slice('function hotelOfferCheckActive(','function contactFlightActive('),slice('function anexAdditionalUnconfirmed(','function rememberAndromedaFlightChoice(')].join('\n');
 function setup(flight='regular',type=null,extra={}){
  const calls={current:0,additional:0,quote:0},raw={anexKind:'concrete',anexSessionCurrent:true},search={adults:2,ages:[]};
  const listing={key:'regular-room',hotelId:1,provider:'anex',flight,raw,search,total:121000,adults:2,ages:[]},views=new Map();
  if(type)views.set(listing.key,{offer:{...listing},type,result:{state:'current'},error:'',pending:false,...extra});
  const modal={open:true},nav={dataset:{hotelId:'1'}},c=vm.createContext({selectedOffer:{...listing},listing,providerViews:views,
   selectionGeneration:0,modalType:'hotel-details',hotelDetailsView:{id:1,checkKey:null},hotelOfferDraft:{hotelId:1,key:listing.key},state:{search},anexCurrentDraft:null,
   $:s=>s==='.hotel-section-nav'?nav:s==='#modal'?modal:{textContent:'',disabled:false},
   offerFromKey:key=>key===listing.key?listing:null,selectedTourHotel:()=>({id:1}),needsRefresh:()=>true,
   sameSelectedTourConditions:(a,b)=>a.raw===b.raw,searchKey:s=>JSON.stringify(s),unknownInfantCharge:()=>false,
   isCurrentOfferRequest:(run,key)=>run===c.selectionGeneration&&modal.open&&c.selectedOffer?.key===key,
   renderRealOffer(){},renderOfferProgress(){},toast(){},offerQuoteFailure:(o,e)=>({...o,loading:false,quoteError:e.message}),
   data:{live:true,verifyAnexConcrete:async()=>{calls.current++;return {state:'current'};},verifyAnexPackage:async()=>{calls.quote++;return {state:'quote_choices',choices:[{},{}]};}},
  });
  c.rememberProviderView=(o,type,result,error='',pending=false)=>views.set(o.key,{offer:{...o,loading:false},type,result,error,pending});
  c.openAnexConcreteCurrent=(o,result)=>{const previous=c.retainedProviderView(o);c.rememberProviderView(o,'anex-current',result,previous?.error,previous?.pending);c.selectedOffer={...o,loading:false};c.anexCurrentDraft={offer:o,current:result};};
  c.openAnexAdditionalEstimate=(o,result)=>c.rememberProviderView(o,'anex-additional',result);
  c.openAnexPackageQuote=(o,result,error='',pending=false)=>{c.modalType='anex-quote';c.rememberProviderView(o,'anex-quote',result,error,pending);};
  c.applyAnexAdditionalPrices=async()=>{calls.additional++;};
  vm.runInContext(functions,c);
  vm.runInContext('globalThis.tasks=[];const actualRefresh=refreshLiveHotel;refreshLiveHotel=(...args)=>{const task=actualRefresh(...args);tasks.push(task);return task;}',c);
  const select=async()=>{c.continueHotelOffer(listing.key);await Promise.all(c.tasks);};
  return {c,calls,listing,views,modal,select};
 }
 for(const type of [null,'anex-current','anex-additional']){
  const x=setup('regular',type);await x.select();
  assert.deepEqual(x.calls,{current:type?0:1,additional:0,quote:1},'ordinary regular selection uses the existing full-package path, including retained inline current/additional');
  await x.select();assert.equal(x.calls.quote,1,'return restores the quote view without another quote_start');
 }
 for(const extra of [{pending:true},{error:'Consumed failure'},{terminal:true}]){
  const x=setup('regular','anex-current',extra);if(extra.terminal)x.views.get(x.listing.key).offer.quoteErrorTerminal=true;await x.select();await x.select();
  assert.deepEqual(x.calls,{current:0,additional:0,quote:0},'repeated selections keep pending/error/terminal retained evidence closed');
 }
 for(const extra of [{},{pending:true},{sealed:true},{error:'UNKNOWN'}]){
  const x=setup('regular','anex-quote',extra);await x.select();await x.select();assert.deepEqual(x.calls,{current:0,additional:0,quote:0},'existing quote states are restored repeatedly without replay');
 }
 for(const flight of ['charter','unknown']){const x=setup(flight);await x.select();assert.deepEqual(x.calls,{current:1,additional:1,quote:0},'other existing inline APD routes are preserved');}
 {const x=setup();x.c.continueHotelOffer(x.listing.key);x.c.continueHotelOffer(x.listing.key);await Promise.all(x.c.tasks);assert.deepEqual(x.calls,{current:1,additional:0,quote:1},'double selection shares the current pending intent');}
 {const x=setup();let release;x.c.data.verifyAnexConcrete=()=>{x.calls.current++;return new Promise(resolve=>release=resolve);};x.c.continueHotelOffer(x.listing.key);x.modal.open=false;x.c.selectionGeneration++;release({state:'current'});await Promise.all(x.c.tasks);assert.deepEqual(x.calls,{current:1,additional:0,quote:0},'a late current response cannot start a package operation after leaving');}
 console.log('VISUAL_ANEX_ORDINARY_REGULAR_VM_OK current/fullquote routing, retained inline reuse, denial/pending/sealed/terminal/double/late guards; supplier HTTP 0');
}
if(process.argv.includes('--ordinary-regular-vm')){ordinaryRegularRoutingVM().catch(e=>{console.error(e);process.exitCode=1;});return;}
const {JSDOM,VirtualConsole}=require('jsdom');
const {fixture,trip}=require('./search3-visual-live-fixture.cjs');
const root=path.resolve(__dirname,'../v2'),source=n=>fs.readFileSync(path.join(root,n),'utf8');
const scripts=[...source('visual-search/entry-v1.php').match(/\$scripts = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+\.js)'/g)].map(m=>path.posix.normalize('visual-search/'+m[1]));
// Transport fixtures install the presentation owner; cold loading has its own probe.
scripts.splice(scripts.indexOf('visual-search/app.js'),0,'visual-search/offer-list-v1.js','visual-search/hotel-details-v1.js');
function loadFixtureScripts(w){
 for(const file of scripts)w.eval(source(file));
 // This retained multi-provider regression uses fictional transport only.
 w.V2_CONFIG.andromedaApi='/_preview/search3-anex-candidate/api-andromeda-search3-preview.php';
 w.V2_CONFIG.andromedaQuoteApi='/_preview/search3-anex-candidate/api-andromeda-quote-preview.php';
}

// Exercise the real listing projection (selectionEnabled:false) and passive return,
// without supplying a synthetic selectedOffer or reading private quote state.
function returnedSelection(q,provider,amount){
 assert.equal(q('#modal').open,false);
 const card=q('.current-card-selection'),prefix=provider+'%3A';
 assert(card?.dataset.selectedKey.startsWith(prefix),provider+' selected tour remains in the results');
 const button=card.querySelector('[data-card-selection="true"]');
 assert.equal(button?.dataset.key,card.dataset.selectedKey);
 const price=card.querySelector('.card-selection-price'),flight=card.querySelector('.card-selection-flight').textContent;
 if(amount===null){
  assert(!card.hasAttribute('data-price-expires'),'no active confirmation deadline on an unverified card');
  assert.doesNotMatch(flight,/Рейсы в расчёте|Рейсы выбраны/);
  assert.doesNotMatch(price.textContent.replace(/\s/g,''),/101000|102000|135678,9|125500/,'no previous verified amount while pending, failed, sealed or expired');
 }else{
  assert.equal(Number(price.querySelector('strong').textContent.replace(/[\s₽]/g,'').replace(',','.')),amount,provider+' shows the confirmed total for the selected pair');
  assert.match(flight,/Рейсы в расчёте/);
  assert.match(price.textContent,/Цена с перелётом|Подтверждённая цена/);
  assert(Number(card.dataset.priceExpires)>Date.now()/1000,'receipt has a live expiry');
 }
 return card;
}

async function ordinaryRegularScenario(mode='fresh'){
 const transport=fixture(),errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 transport.state.anexQuoteFailure=mode==='failed';
 const dom=new JSDOM(source('visual-search/index.html'),{url:'https://anytoour.ru/_preview/search3-next-candidate/visual-search/?'+new URLSearchParams({...trip,ages:''}),runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
 const w=dom.window,d=w.document,q=s=>d.querySelector(s),click=s=>{assert(q(s),s);q(s).click();};
 Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
 w.innerWidth=390;w.structuredClone=structuredClone;w.TextEncoder=TextEncoder;w.CSS={escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,x=>'\\'+x)};
 w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};
 w.HTMLElement.prototype.scrollIntoView=function(){};w.scrollTo=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
 let expiresAt;
 w.fetch=async(url,options={})=>{
  const action=options.body&&JSON.parse(options.body).action;
  assert.notEqual(action,'additional_prices','ordinary regular package actualization must not depend on static APD');
  const value=await transport.json(url,options);
  if(action==='quote_calculate')expiresAt=value.data.expires_at;
  if(action==='expand')for(const hotel of value.data.hotels||[])for(const tour of hotel.tours||[])tour.flight_type='regular';
  return new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
 };
 const settle=()=>new Promise(resolve=>setTimeout(resolve,150)),count=action=>transport.calls.filter(c=>c.action===action).length;
 const wait=async fn=>{for(let i=0;i<80;i++){if(fn())return;await new Promise(resolve=>setTimeout(resolve,50));}assert.fail('Ordinary regular timeout: '+d.body.textContent.slice(-2200)+' calls='+transport.calls.map(c=>c.action).join(','));};
 const selectRoom=async()=>{click('[data-action="hotel-details"][data-id="501"]');await wait(()=>q('[data-action="select-hotel-offer"][data-key^="anex%3A"]'));click('[data-action="select-hotel-offer"][data-key^="anex%3A"]');};
 try{
  loadFixtureScripts(w);await wait(()=>!q('.search-submit').disabled);click('.search-submit');
  await wait(()=>q('#results-summary').textContent.includes('3 варианта')&&q('#search-status').hidden);
  click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key^="anex%3A"]');
  click('[data-action="refresh-hotel"]');await wait(()=>q('#modal-body').textContent.includes('ANEX CONCRETE'));click('[data-action="close-modal"]');await settle();
  if(mode==='retained-current'){
   click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key^="anex%3A"]');
   click('[data-action="refresh-hotel"]');await wait(()=>q('[data-action="anex-additional-prices"]'));click('[data-action="close-modal"]');await settle();
  }
  await selectRoom();await wait(()=>q('[name="anex-package-choice"]'));
  assert.equal(count('expand'),1,'the exact regular offer comes from the canonical current-session expansion');
  assert.equal(count('offer'),1,'fresh and retained current ordinary entries each consume current context only once');
  assert.equal(count('quote_start'),1);assert.equal(count('quote_calculate'),0);assert.equal(count('additional_prices'),0);
  assert.equal(q('[data-action="anex-application-preview"]'),null,'uncalculated package choices grant no price authority');
  const before=transport.calls.length;click('[data-action="close-modal"]');await settle();
  returnedSelection(q,'anex',null);
  await selectRoom();await wait(()=>q('[name="anex-package-choice"]'));
  assert.equal(transport.calls.length,before,'ordinary return restores the same package choices without replay');
  const choices=[...d.querySelectorAll('[name="anex-package-choice"]')];assert.equal(choices.length,2);choices[1].click();click('[data-action="anex-package-calculate"]');
  if(mode==='failed'){
   await wait(()=>q('#anex-package-status')?.textContent.length>0&&!q('[data-action="anex-package-calculate"]'));
   assert.equal(q('[data-action="anex-application-preview"]'),null,'a failed complete quote grants no price authority');
  }else{
   await wait(()=>q('[data-action="anex-application-preview"]'));
   assert.match(q('#modal-footer').textContent.replace(/\s/g,''),/135678,9/,'only the full package calculation authorizes its gross price');
   assert.match(q('#modal-body').textContent,/TEST ANEX PACKAGE 2 OUT/);
  }
  const after=transport.calls.length;click('[data-action="close-modal"]');await settle();
  const card=returnedSelection(q,'anex',mode==='failed'?null:135678.90);
  if(mode!=='failed'){
   assert.equal(Number(card.dataset.priceExpires),expiresAt,'return preserves the supplier deadline');
   card.querySelector('[data-card-selection="true"]').click();await wait(()=>q('[data-action="anex-application-preview"]'));
   assert.match(q('#modal-footer').textContent.replace(/\s/g,''),/135678,9/);
   assert.match(q('#modal-body').textContent,/TEST ANEX PACKAGE 2 OUT/);
   assert.match(q('#modal-body').textContent,/TEST ANEX PACKAGE 2 BACK/);
   click('[data-action="close-modal"]');await settle();
   if(mode==='fresh'){
    click('[data-action="all-offers"][data-id="501"]');
    await wait(()=>q('#all-offers-list .is-selected'));
    const row=q('#all-offers-list .is-selected');
    assert.equal(row.dataset.offerKey,card.dataset.selectedKey);
    assert.match(row.querySelector('.offer-price strong').textContent.replace(/\s/g,''),/135678,9/);
    click('[data-action="close-modal"]');await settle();
   }
  }
  await selectRoom();await settle();
  if(mode!=='failed'){
   await wait(()=>q('[data-action="anex-application-preview"]'));
   if(mode==='fresh'){
    click('#modal-back');await wait(()=>q('#hotel-detail-min'));
    assert.match(q('#hotel-detail-min').textContent.replace(/\s/g,''),/135678,9/);
    assert.match(q('.room-offer-choice.selected').textContent.replace(/\s/g,''),/135678,9/);
   }
   // Advance only this window's clock. Cover the idle timer and tab-resume
   // separately, both at the original receipt deadline with the dialog closed.
   if(mode==='fresh')w.Date.now=()=>expiresAt*1000-750;
   click('[data-action="close-modal"]');await settle();
   const active=returnedSelection(q,'anex',135678.90);
   const resume=active.querySelector('[data-card-selection="true"]');resume.focus();
   w.Date.now=()=>expiresAt*1000;
   if(mode==='retained-current')d.dispatchEvent(new w.Event('visibilitychange'));
   await wait(()=>!q('.current-card-selection[data-price-expires]'));
   const expired=returnedSelection(q,'anex',null);
   assert.match(expired.querySelector('.card-selection-price').textContent,/Срок.*истёк/i);
   assert.equal(d.activeElement,resume,'passive expiry keeps the continue action focused');
  }
  assert.equal(transport.calls.length,after,'successful and failed quote returns cannot acquire another mutable operation');
  assert.equal(count('quote_start'),1);assert.equal(count('quote_calculate'),1);assert.equal(count('additional_prices'),0);assert.deepEqual(errors,[]);
 }finally{dom.window.close();}
}

async function unconfirmedAdditionalScenario(inline,mode='valid'){
 const transport=fixture(),errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM(source('visual-search/index.html'),{url:'https://anytoour.ru/_preview/search3-next-candidate/visual-search/?'+new URLSearchParams({...trip,ages:''}),runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
 const w=dom.window,d=w.document,q=s=>d.querySelector(s),click=s=>{assert(q(s),s);q(s).click();};
 Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
 w.innerWidth=390;w.structuredClone=structuredClone;w.TextEncoder=TextEncoder;w.CSS={escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,x=>'\\'+x)};
 w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};
 w.HTMLElement.prototype.scrollIntoView=function(){};w.scrollTo=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
 w.fetch=async(url,options={})=>{
  const value=await transport.json(url,options),action=options.body&&JSON.parse(options.body).action;
  if(action==='additional_prices'){
   value.data.additional_prices={source:'anex_b2b_additional_prices_daily',scope:'tour_program_date_nights_currency',offer_specific:false,
    rows:[],total_count:0,truncated:false,application_state:'unknown',application_reason:'rate_rows_unconfirmed',arithmetic_applied:false,
    final_price_verified:false,currency:null,converted_currency:null,per_person_or_package:'unknown',fuel_equivalence_verified:false,
    included_in_search_price:'unknown',search_price:null,party_surcharge:null,search_plus_additional:null};
   if(mode==='identity')value.data.offer_ref='anex_online:'+'f'.repeat(64);
   if(mode==='malformed')value.data.additional_prices.party_surcharge={amount:'0',currency:'RUB'};
  }
  return new Response(JSON.stringify(value),{status:action==='additional_prices'&&mode==='http'?503:200,headers:{'Content-Type':'application/json'}});
 };
 const wait=async fn=>{for(let i=0;i<80;i++){if(fn())return;await new Promise(resolve=>setTimeout(resolve,50));}assert.fail('Unconfirmed APD timeout: '+d.body.textContent.slice(-2200));};
 const settle=()=>new Promise(resolve=>setTimeout(resolve,150)),count=action=>transport.calls.filter(c=>c.action===action).length;
 const openSelection=async()=>{
  if(inline){click('[data-action="hotel-details"][data-id="501"]');await wait(()=>q('[data-action="select-hotel-offer"][data-key^="anex%3A"]'));click('[data-action="select-hotel-offer"][data-key^="anex%3A"]');}
  else{click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key^="anex%3A"]');}
 };
 try{
  loadFixtureScripts(w);await wait(()=>!q('.search-submit').disabled);click('.search-submit');
  await wait(()=>q('#results-summary').textContent.includes('3 варианта')&&q('#search-status').hidden);
  click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key^="anex%3A"]');click('[data-action="refresh-hotel"]');
  await wait(()=>q('#modal-body').textContent.includes('ANEX CONCRETE'));click('[data-action="close-modal"]');await settle();
  await openSelection();if(!inline){click('[data-action="refresh-hotel"]');await wait(()=>q('[data-action="anex-additional-prices"]'));click('[data-action="anex-additional-prices"]');}
  await wait(()=>count('additional_prices')===1);await settle();
  assert.equal(count('quote_start'),0,'empty APD never starts a package request automatically');
  assert.equal(q('[data-action="anex-application-preview"]'),null,'unconfirmed APD cannot authorize a priced application');
  assert.equal(q('#prototype-lead-form'),null);
  if(mode!=='valid'){
   const recovery=q('#hotel-detail-offers[data-action="return-to-results"]');
   assert(recovery&&!recovery.disabled,'invalid/HTTP/identity failures have an active return to existing results');
   assert.match(q('#modal-footer').textContent,/Цена из поиска за всех.*Не удалось подтвердить обязательные доплаты/s);
   assert.equal(q('#modal [data-action="anex-additional-prices"]'),null);
   assert.equal(q('#modal [data-action="anex-package-quote"]'),null,'only valid empty evidence gains full-price continuation');
   const requests=transport.calls.length,results=q('#results-summary').textContent,criteria=w.location.search;
   recovery.click();await settle();
   assert.equal(q('#modal').open,false);
   assert.equal(q('#results-summary').textContent,results);
   assert.equal(w.location.search,criteria);
   assert.equal(transport.calls.length,requests,'return does not start another search or verification');
   assert.equal(count('quote_start'),0);assert.deepEqual(errors,[]);return;
  }
  const verifyUnknown=()=>{
   const button=q('#modal-footer [data-action="anex-package-quote"]');assert(button&&!button.disabled,'valid empty rates keep explicit complete-price continuation available');
   assert.match(inline?q('#hotel-detail-price-status').textContent:q('#anex-additional-error').textContent,/не передал ставки доплат/);
   assert.doesNotMatch(q('#modal-footer').textContent,/Доплата.*0|Доплаты рассчитаны|К заявке/);
   assert.equal(q('#modal [data-action="anex-additional-prices"]'),null,'the spent APD action is no longer offered');
  };
  verifyUnknown();const before=transport.calls.length;
  click('[data-action="close-modal"]');await settle();await openSelection();await settle();verifyUnknown();
  assert.equal(transport.calls.length,before,'close/reopen restores the same unconfirmed outcome without repeating APD');
  click('#modal-footer [data-action="anex-package-quote"]');await wait(()=>q('[name="anex-package-choice"]'));
  assert.equal(count('quote_start'),1);assert.equal(count('additional_prices'),1);assert.equal(count('quote_calculate'),0);
  assert.equal(q('[data-action="anex-application-preview"]'),null,'flight inventory alone grants no price authority');
  click('[data-action="anex-package-calculate"]');await wait(()=>q('[data-action="anex-application-preview"]'));
  assert.equal(count('quote_calculate'),1);assert.equal(count('additional_prices'),1);
  assert.match(q('#modal-footer').textContent.replace(/\s/g,''),/135678,9/,'only the independently verified full-package price is actionable');
  assert.deepEqual(errors,[]);
 }finally{dom.window.close();}
}

async function expansionEntryScenario(count,late=false){
 const transport=fixture(),errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM(source('visual-search/index.html'),{url:'https://anytoour.ru/_preview/search3-next-candidate/visual-search/?'+new URLSearchParams({...trip,ages:''}),runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
 const w=dom.window,d=w.document,q=s=>d.querySelector(s),click=s=>{assert(q(s),s);q(s).click();};
 Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
 w.innerWidth=390;w.structuredClone=structuredClone;w.TextEncoder=TextEncoder;w.CSS={escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,x=>'\\'+x)};
 w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};
 w.HTMLElement.prototype.scrollIntoView=function(){};w.scrollTo=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
 let releaseExpansion;
 w.fetch=async(url,options={})=>{
  const value=await transport.json(url,options);
  if(value.data?.status==='expanded'){
   const tours=value.data.hotels[0].tours;
   if(count===0)tours.length=0;
   if(count===2)tours.push({...tours[0],room:'ANEX ALTERNATIVE',offer_ref:'anex_online:'+'2'.repeat(64)});
   if(late)await new Promise(resolve=>releaseExpansion=resolve);
  }
  return new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
 };
 const settle=()=>new Promise(resolve=>setTimeout(resolve,150));
 const wait=async fn=>{for(let i=0;i<80;i++){if(fn())return;await new Promise(resolve=>setTimeout(resolve,50));}assert.fail('Expansion entry timeout: '+d.body.textContent.slice(-2000));};
 try{
  loadFixtureScripts(w);
  await wait(()=>!q('.search-submit').disabled);click('.search-submit');
  await wait(()=>q('#results-summary').textContent.includes('3 варианта')&&q('#search-status').hidden);
  click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key^="anex%3A"]');
  assert.equal(q('#modal-title').textContent,'Условия тура');
  assert.match(q('#detail-total').textContent,/^от /,'the group has only a starting price');
  assert.equal(q('#modal-footer [data-action="refresh-hotel"]').textContent.trim(),'Показать варианты тура');
  click('[data-action="refresh-hotel"]');
  if(late){
   await wait(()=>releaseExpansion);
   click('[data-action="close-modal"]');await settle();
   click('[data-action="all-offers"][data-id="501"]');click('[data-action="offer"][data-key="tourvisor%3Avisual-tv-101"]');
   const current=q('#modal-body').innerHTML;releaseExpansion();await settle();
   assert.equal(q('#modal-body').innerHTML,current,'late single-offer expansion cannot replace another selected tour');
   click('#modal-back');await settle();
   assert.match(q('#modal-body').textContent,/ANEX STANDARD/,'late expansion does not replace the original group inventory');
   assert.doesNotMatch(q('#modal-body').textContent,/ANEX CONCRETE/);
  }else if(count===0){
   const terminal=()=>{assert.equal(q('#modal-body .error-text')?.textContent.trim(),'Не удалось подтвердить этот тур. Выберите другой вариант.');assert(q('#modal-footer [data-action="all-offers"]'));assert(!q('#modal [data-action="refresh-hotel"]'));assert.match(q('.footer-price-status').textContent,/не подтверждена/);};
   await wait(()=>q('#modal-body .error-text'));terminal();
   assert.equal(q('#modal-title').textContent,'Условия тура','empty expansion preserves the group conditions without claiming a concrete tour');
   assert.equal(q('#all-offers-list'),null);
   click('#modal-back');await settle();assert.match(q('#modal-body').textContent,/ANEX STANDARD/);
   click('#modal-body [data-action="offer"][data-key^="anex%3A"]');await settle();terminal();assert.equal(transport.calls.filter(c=>c.action==='expand').length,1,'ordinary return cannot replay an empty expansion');
  }else if(count===2){
   await wait(()=>q('#all-offers-list')&&q('#modal-body').textContent.includes('ANEX ALTERNATIVE'));
   assert.equal(d.querySelectorAll('#all-offers-list [data-action="offer"][data-key^="anex%3A"]').length,2,'multiple exact offers retain explicit choice');
   assert.match(q('#modal-body').textContent,/ANEX CONCRETE/);
  }else{
   await wait(()=>q('#modal-body').textContent.includes('ANEX CONCRETE'));
   assert.equal(q('#all-offers-list'),null);assert(q('[data-action="refresh-hotel"]'));
   assert.doesNotMatch(q('#detail-total').textContent,/^от /,'a specific tour no longer shows a group minimum');
   const calls=transport.calls.length;
   click('#modal-back');await settle();
   assert(q('#all-offers-list'),'Back skips the obsolete group detail and returns to the original passive list');
   assert.match(q('#modal-body').textContent,/ANEX CONCRETE/);
   click('[data-action="offer"][data-key^="anex%3A"]');await settle();
   click('[data-action="close-modal"]');await settle();w.history.forward();await settle();
   assert.equal(q('#modal').open,true);assert.equal(q('#all-offers-list'),null);
   assert.match(q('#modal-body').textContent,/ANEX CONCRETE/);
   assert.equal(transport.calls.length,calls,'Back, reopen and Forward never re-expand or verify the direct selection');
  }
  assert.equal(transport.calls.filter(c=>c.action==='expand').length,1);
  assert.equal(transport.calls.filter(c=>c.action==='offer').length,0,'expansion entry never verifies the exact offer implicitly');
  assert.equal(transport.calls.filter(c=>['quote_start','quote_calculate','additional_prices'].includes(c.action)).length,0);
  assert.deepEqual(errors,[]);
 }finally{releaseExpansion?.();await settle();dom.window.close();}
}
async function solePackagePriceScenario(mode,direct=false,repricing=false){
 const transport=fixture(),errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 transport.state.repricingEnabled=repricing;
 transport.state.anexPackageChoiceCount=1;transport.state.anexCurrentAdditional=true;transport.state.anexQuoteFailure=mode==='failed';
 const dom=new JSDOM(source('visual-search/index.html'),{url:'https://anytoour.ru/_preview/search3-next-candidate/visual-search/?'+new URLSearchParams({...trip,minNights:direct?5:trip.minNights,ages:''}),runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
 const w=dom.window,d=w.document,q=s=>d.querySelector(s),click=s=>{assert(q(s),s);q(s).click();};
 Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
 w.innerWidth=390;w.structuredClone=structuredClone;w.TextEncoder=TextEncoder;w.CSS={escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,x=>'\\'+x)};
 w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};
 w.HTMLElement.prototype.scrollIntoView=function(){};w.scrollTo=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
 let releaseStart,releaseCalc;
 w.fetch=async(url,options={})=>{
  const value=await transport.json(url,options),action=options.body&&JSON.parse(options.body).action;
  if(action==='quote_start'&&mode==='failed-start'){
   value.data.status='quote_failed';
   delete value.data.choices;
  }
  if(action==='quote_start'&&mode==='late-start')await new Promise(resolve=>releaseStart=resolve);
  if(action==='quote_calculate')await new Promise(resolve=>releaseCalc=resolve);
  return new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
 };
 const settle=()=>new Promise(resolve=>setTimeout(resolve,150));
 const wait=async fn=>{for(let i=0;i<80;i++){if(fn())return;await new Promise(resolve=>setTimeout(resolve,50));}assert.fail('Sole price timeout: '+d.body.textContent.slice(-2000));};
 const count=action=>transport.calls.filter(c=>c.action===action).length;
 const reopen=async()=>{click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key^="anex%3A"]');};
 try{
  loadFixtureScripts(w);
  await wait(()=>!q('.search-submit').disabled);click('.search-submit');
  await wait(()=>q('#results-summary').textContent.includes('3 варианта')&&q('#search-status').hidden);
  await reopen();click('[data-action="refresh-hotel"]');await wait(()=>q('#modal-body').textContent.includes('ANEX CONCRETE'));
  if(direct){click('[data-action="select-anex-tour"]');assert.equal(q('[data-action="anex-package-quote"]'),null,'primary path skips context-only screen');}else{click('[data-action="refresh-hotel"]');await wait(()=>q('[data-action="anex-package-quote"]'));click('[data-action="anex-package-quote"]');}
  if(mode==='failed-start'){
   const waitForRefusal=async()=>{
    await wait(()=>q('#anex-package-status[role="alert"]'));
    assert(!q('[data-action="anex-application-preview"],[data-action="anex-package-calculate"]'));
   };
   await waitForRefusal();
   const total=transport.calls.length,refusal=/ANEX не подтвердил цену/;
   const tv='#all-offers-list .grouped-offer [data-key="tourvisor%3Avisual-tv-101"]';
   const details=(status,button)=>{
    assert.match(status.textContent,refusal);
    assert.equal(button.textContent.trim(),'Подробнее');
    assert(!button.disabled);
   };
   assert(q('#modal-footer .anex-alternatives.primary'));
   assert(q('#modal-footer .secondary[data-action="return-to-results"]'));
   click('#modal-footer [data-action="all-offers"][data-id="501"]');
   await wait(()=>q('[data-action="include-anex"]'));
   assert(d.activeElement.closest('.grouped-offer:not(.unconfirmed)'),'explicit alternatives focus a different offer');
   assert(!q('#all-offers-list [data-key^="anex%3A"]'),'the failed provider is not shown as an alternative');
   assert(!q(tv),'Tourvisor relays ANEX in this fixture and is not a different operator');
   assert(q('#all-offers-list [data-key^="andromeda%3A"]'));
   assert.equal(q('#offer-count').textContent,'1 тур');
   click('[data-action="include-anex"]');await wait(()=>q(tv));
   assert.equal(q('#offer-count').textContent,'3 тура');
   assert.equal(transport.calls.length,total,'clearing the local operator scope does not run a new search');
   const key=q('#all-offers-list [data-action="offer"][data-key^="anex%3A"]').dataset.key;
   const checkList=()=>{
    const row=q(`#all-offers-list .grouped-offer[data-offer-key="${key}"]`);
    assert(!row.classList.contains('is-selected'),'a refused price is not a confirmed choice');
    details(row,row.querySelector('[data-action="offer"]'));
    assert.doesNotMatch(q(tv).closest('.grouped-offer').textContent,refusal);
   };
   checkList();
   assert.equal(transport.calls.length,total,'focus does not select or reserve an offer');
   click(tv);await settle();assert.doesNotMatch(q('#modal-body').textContent,refusal);
   click('#modal-back');await wait(()=>q(tv));checkList();
   click(`#all-offers-list [data-action="offer"][data-key="${key}"]`);await waitForRefusal();
   click('[data-action="close-modal"]');await settle();
   const card=q('.current-card-selection[data-unconfirmed]'),cardButton=card.querySelector('[data-card-selection="true"]');
   assert.equal(card.dataset.selectedKey,key);
   assert.equal(cardButton.dataset.key,key);
   assert.equal(card.hasAttribute('data-price-expires'),false);
   assert.doesNotMatch(card.textContent,/Ваш выбор|Продолжить/);
   details(card,cardButton);
   cardButton.click();await waitForRefusal();click('[data-action="close-modal"]');await settle();
   click('[data-action="hotel-details"][data-id="501"]');
   const room=`[data-action="select-hotel-offer"][data-key="${key}"]`;
   await wait(()=>q(room));
   details(q(room).closest('.room-offer-choice'),q(room));
   click(room);await waitForRefusal();click('#modal-back');
   await wait(()=>q(room)?.getAttribute('aria-pressed')==='true');
   const row=q(room).closest('.room-offer-choice');
   assert(!row.querySelector('.hotel-room-price').hidden);
   details(row,q(room));
   details(q('#hotel-detail-price-status'),q('#hotel-detail-offers'));
   click('#hotel-detail-offers');await waitForRefusal();
   assert.equal(transport.calls.length,total,'switching offers, opening the result and returning to the room never replay the refusal');
   assert.equal(count('offer'),1);
   assert.equal(count('quote_start'),1);assert.equal(count('quote_calculate'),0);assert.deepEqual(errors,[]);
   return;
  }
  if(mode==='late-start'){
   await wait(()=>releaseStart);
   assert(q('#anex-package-status[role="status"] progress'),'one progress indicator while waiting for the first flight inventory');
   assert.equal(q('#modal-footer .footer-total'),null,'no repeated pending price or amount before flights arrive');
   assert(q('#modal-footer [data-action="all-offers"]'));
   click('[data-action="close-modal"]');await settle();await reopen();
   releaseStart();await wait(()=>q('[name="anex-package-choice"]'));
   assert.equal(count('quote_calculate'),0,'passive reopen cannot turn a late inventory response into a calculation');
   click('[data-action="anex-package-calculate"]');
  }
  await wait(()=>releaseCalc);
  assert.equal(count('quote_start'),1);assert.equal(count('quote_calculate'),1,'the explicit actualization continues the unique supplier pair once');
  assert.equal(transport.calls.find(c=>c.action==='quote_calculate').body.choice_ref,'anex_quote:'+'1'.repeat(64));
  assert.match(q('#anex-package-status').textContent,/Уточняем полную цену/);
  assert.equal(q('#modal').textContent.match(/Уточняем|Цена уточняется|Уточнить цену/g)?.length,1,'one progress message for the only pair');
  assert(q('[name="anex-package-choice"]').disabled);assert(q('[data-action="anex-package-calculate"]').disabled);
  assert.equal(q('[data-action="anex-application-preview"]'),null,'a pending price cannot enter application');
  click('[data-action="anex-package-calculate"]');assert.equal(count('quote_calculate'),1,'duplicate pending click is inert');
  if(mode==='late-calc'){
   click('[data-action="close-modal"]');await settle();click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key="tourvisor%3Avisual-tv-101"]');
   const body=q('#modal-body').innerHTML;releaseCalc();await settle();assert.equal(q('#modal-body').innerHTML,body,'late price cannot replace another selected tour');
   click('[data-action="close-modal"]');await settle();await reopen();
  }else{
   click('[data-action="close-modal"]');await settle();await reopen();
   assert(q('[data-action="anex-package-calculate"]').disabled,'pending reopen keeps the same reservation');
   click('[data-action="close-modal"]');await settle();w.history.forward();await settle();
   assert.equal(count('quote_calculate'),1,'Back/reopen/Forward never repeats calculation');
   releaseCalc();
  }
  if(mode==='failed'){
   await wait(()=>q('#anex-package-status')?.getAttribute('role')==='alert');
   assert.equal(q('[data-action="anex-application-preview"]'),null);assert.equal(q('[data-action="anex-package-calculate"]'),null);
   const checkFailure=()=>{
    assert.match(q('#modal-body').textContent,/TEST ANEX PACKAGE 1 OUT/,'a consumed sole pair retains its itinerary');
    assert(!q('[name="anex-package-choice"]'),'the failed pair is informational only');
    assert.doesNotMatch(q('#modal-body').textContent,/Выбрано|требует расчёта/);
    assert(!q('[data-action="anex-package-calculate"],[data-action="anex-application-preview"]'));
    assert(q('#modal-footer [data-action="return-to-results"]'));
    assert.doesNotMatch(q('#modal-footer').textContent,/уточняется|Уточнить|121|135/);
   };
   checkFailure();
   const calls=transport.calls.length;
   click('[data-action="close-modal"]');await settle();
   const card=q('.current-card-selection[data-unconfirmed]');
   assert.match(card.textContent,/ANEX не подтвердил цену/);
   assert.doesNotMatch(card.textContent,/Ваш выбор|Продолжить/);
   await reopen();checkFailure();
   assert.equal(transport.calls.length,calls,'returning to the failed pair is passive');
   assert.equal(count('quote_calculate'),1,'failure stays consumed on reopen');
  }else{
   await wait(()=>q('[data-action="anex-application-preview"]'));
   assert.match(q('#modal-footer').textContent.replace(/\s/g,''),/135678,9/);
   const before=transport.calls.length;click('[data-action="anex-application-preview"]');assert(q('#prototype-lead-form'));
   assert.match(q('#modal-body').textContent,/TEST ANEX PACKAGE 1 OUT/);assert.equal(transport.calls.length,before);
   assert.equal(q('#modal-body [name="consent"]').checked,false);
  }
  assert.equal(count('quote_start'),1);assert.equal(count('quote_calculate'),1);assert.deepEqual(errors,[]);
 }finally{releaseStart?.();releaseCalc?.();await settle();dom.window.close();}
}
async function soleSamoPriceScenario(mode){
 const transport=fixture(),errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 transport.state.samoFlightChoice=true;transport.state.samoFailure=mode==='failed'?'supplier_auth':null;
 const dom=new JSDOM(source('visual-search/index.html'),{url:'https://anytoour.ru/_preview/search3-next-candidate/visual-search/?'+new URLSearchParams({...trip,ages:''}),runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
 const w=dom.window,d=w.document,q=s=>d.querySelector(s),click=s=>{assert(q(s),s);q(s).click();};
 Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
 w.innerWidth=390;w.structuredClone=structuredClone;w.TextEncoder=TextEncoder;w.CSS={escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,x=>'\\'+x)};
 w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};
 w.HTMLElement.prototype.scrollIntoView=function(){};w.scrollTo=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
 let releaseStart,releaseCalc;
 w.fetch=async(url,options={})=>{
  const value=await transport.json(url,options),action=options.body&&JSON.parse(options.body).action;
  if(String(url).includes('api-andromeda-quote')&&action==='quote'&&mode==='late-start')await new Promise(resolve=>releaseStart=resolve);
  if(action==='quote_select_flights')await new Promise(resolve=>releaseCalc=resolve);
  return new Response(JSON.stringify(value),{status:value.ok===false?502:200,headers:{'Content-Type':'application/json'}});
 };
 const settle=()=>new Promise(resolve=>setTimeout(resolve,150));
 const wait=async fn=>{for(let i=0;i<80;i++){if(fn())return;await new Promise(resolve=>setTimeout(resolve,50));}assert.fail('Sole SAMO price timeout: '+d.body.textContent.slice(-1500));};
 const count=action=>transport.calls.filter(c=>c.action===action&&c.url.includes('api-andromeda-quote')).length;
 const reopen=async()=>{click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key^="andromeda%3A"]');};
 try{
  loadFixtureScripts(w);
  await wait(()=>!q('.search-submit').disabled);click('.search-submit');await wait(()=>q('#results-summary').textContent.includes('3 варианта')&&q('#search-status').hidden);
  await reopen();click('[data-action="refresh-hotel"]');
  if(mode==='late-start'){
   await wait(()=>releaseStart);click('[data-action="close-modal"]');await settle();await reopen();releaseStart();
   await wait(()=>q('[data-action="apply-andromeda-flights"]'));
   assert.equal(count('quote_select_flights'),0,'passive reopen never calculates a newly received sole pair');
   click('[data-action="apply-andromeda-flights"]');
  }
  await wait(()=>releaseCalc);
  assert.equal(count('quote'),1);assert.equal(count('quote_select_flights'),1,'one explicit verification confirms the sole pair once');
  const request=transport.calls.find(c=>c.action==='quote_select_flights').body;
  assert.equal(request.flight_selection.outbound_ref,'flight_'+'1'.repeat(32));assert.equal(request.flight_selection.return_ref,'flight_'+'2'.repeat(32));
  assert(q('[data-action="apply-andromeda-flights"]').disabled);assert(q('[name="andromeda-outbound"]').disabled);
  assert.match(q('#andromeda-flight-price-status').textContent,/Уточняем полную цену/);assert.equal(q('#prototype-lead-form'),null);
  click('[data-action="apply-andromeda-flights"]');assert.equal(count('quote_select_flights'),1);
  if(mode==='late-calc'){
   click('[data-action="close-modal"]');await settle();click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key="tourvisor%3Avisual-tv-101"]');
   const body=q('#modal-body').innerHTML;releaseCalc();await settle();assert.equal(q('#modal-body').innerHTML,body,'late total cannot replace another selected tour');
   click('[data-action="close-modal"]');await settle();await reopen();
  }else releaseCalc();
  if(mode==='failed'){
   await wait(()=>q('#modal-body .error-text')?.textContent.trim()==='Не удалось подтвердить этот тур. Выберите другой вариант.');
   assert.equal(q('[data-action="andromeda-application-preview"]'),null);assert.equal(q('[data-action="apply-andromeda-flights"]'),null);
   click('[data-action="close-modal"]');await settle();await reopen();await settle();assert.equal(count('quote_select_flights'),1,'failed sole continuation cannot replay');
  }else{
   await wait(()=>q('[data-action="andromeda-application-preview"]'));
   assert.match(q('#modal-footer').textContent.replace(/\s/g,''),/125500/);assert(q('.chosen-stay'));
   assert.match(q('.quote-price-change').textContent.replace(/\s/g,''),/119000.*125500/,'listing versus exact verified total is visible');
   const before=transport.calls.length;click('[data-action="andromeda-application-preview"]');assert(q('#prototype-lead-form'));assert(q('.application-layout'));
   assert.match(q('.application-choice').textContent,/SAMO STANDARD/);assert.match(q('#modal-footer').textContent.replace(/\s/g,''),/125500/);
   assert.equal(q('[name="consent"]').checked,false);click('#modal-back');await settle();assert.equal(transport.calls.length,before,'application Back retains the confirmed receipt');
   click('[data-action="close-modal"]');await settle();
   returnedSelection(q,'andromeda',125500).querySelector('[data-card-selection="true"]').click();
   await wait(()=>q('[data-action="andromeda-application-preview"]'));
   assert.match(q('#modal-footer').textContent.replace(/\s/g,''),/125500/);
   assert.equal(transport.calls.length,before,'card return reuses the same Andromeda receipt');
  }
  assert.equal(count('quote'),1);assert.equal(count('quote_select_flights'),1);assert.deepEqual(errors,[]);
 }finally{releaseStart?.();releaseCalc?.();await settle();dom.window.close();}
}
async function boundedRepriceScenario(provider,mode,width=390){
 const transport=fixture(),errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 Object.assign(transport.state,{samoFlightChoice:true,repricingEnabled:true,anexPackageChoiceCount:4});
 const dom=new JSDOM(source('visual-search/index.html'),{url:'https://anytoour.ru/_preview/search3-next-candidate/visual-search/?'+new URLSearchParams({...trip,ages:''}),runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
 const w=dom.window,d=w.document,q=s=>d.querySelector(s),click=s=>{assert(q(s),s);q(s).click();};
 Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
 w.innerWidth=width;w.structuredClone=structuredClone;w.TextEncoder=TextEncoder;w.CSS={escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,x=>'\\'+x)};
 w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};
 w.HTMLElement.prototype.scrollIntoView=function(){};w.scrollTo=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
 const used=new Set();let release,aborts=0,retainedList=null;
 w.fetch=async(url,options={})=>{
  const u=new URL(url,'https://anytoour.ru'),body=options.body?JSON.parse(options.body):{},action=body.action;
  const calculation=provider==='anex'?u.pathname.endsWith('/api-anex-search3-preview.php')&&action==='quote_calculate':u.pathname.endsWith('/api-andromeda-quote-preview.php')&&action==='quote_select_flights';
  const n=calculation?provider==='anex'?Number(body.choice_ref?.slice('anex_quote:'.length,'anex_quote:'.length+1)):(Number(body.flight_selection?.outbound_ref?.slice('flight_'.length,'flight_'.length+1))+1)/2:0;
  if(calculation){assert(n>=1&&n<=4);used.add(n);assert(used.size<=3,'fourth uncached pair must be rejected before HTTP');if(['unknown','late-unknown'].includes(mode)&&n===2)transport.state.repricingFailure='unknown';}
  const value=await transport.json(url,options);
  if(calculation){options.signal?.addEventListener('abort',()=>aborts++);if(mode==='coalesce'&&n===1||['unknown','late','late-unknown','cached-pending'].includes(mode)&&n===2)await new Promise(resolve=>release=resolve);}
  if(mode==='initial-busy'&&u.pathname.endsWith('/api-andromeda-quote-preview.php')&&action==='quote_select_flights'){
   options.signal?.addEventListener('abort',()=>aborts++);await new Promise(resolve=>release=resolve);
  }
  return new Response(JSON.stringify(value),{status:value.ok===false?502:200,headers:{'Content-Type':'application/json'}});
 };
 const settle=()=>new Promise(resolve=>setTimeout(resolve,80));
 const wait=async fn=>{for(let i=0;i<100;i++){if(fn())return;await settle();}assert.fail('Bounded '+provider+' '+mode+' timeout: '+d.body.textContent.slice(-2200));};
 const operation=provider==='anex'?'quote_calculate':'quote_select_flights',app=provider==='anex'?'anex-application-preview':'andromeda-application-preview',apply=provider==='anex'?'anex-package-calculate':'apply-andromeda-flights',edit=provider==='anex'?'edit-anex-flights':'edit-andromeda-flights';
 const ref=n=>provider==='anex'?'anex_quote:'+String(n).repeat(64):'flight_'+String(n*2-1).repeat(32);
 const radio=n=>'[name="'+(provider==='anex'?'anex-package-choice':'andromeda-outbound')+'"][value="'+ref(n)+'"]';
 const count=()=>transport.calls.filter(c=>c.action===operation).length;
 const price=n=>assert.match(q('#modal-footer').textContent.replace(/\s/g,''),new RegExp(String(100000+n*1000)));
 const comparison=known=>{
  if(provider!=='anex')return;
  const rows=[...d.querySelectorAll('.anex-pair-option')];
  if(!rows.length){assert.deepEqual(known,[]);assert(!q('[data-action="'+app+'"]'),'sealed comparisons cannot grant an application');return;}
  assert.equal(rows.length,4);
  for(const [index,row] of rows.entries()){
   const value=row.querySelector('.flight-option-price');
   if(known.includes(index+1)){assert.equal(value.querySelector('strong')?.textContent.replace(/[^0-9]/g,''),String(100000+(index+1)*1000));assert.match(value.textContent,/Весь тур за всех/);}
   else{assert.equal(value.querySelector('strong'),null,'unknown or pending pair has no numeric total');assert.match(value.textContent,/цен[ау] тура/i);}
  }
 };
 const reopen=async(target=provider)=>{
  click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));
  if(provider==='andromeda'&&mode==='unknown'&&!retainedList){
   q('#offer-room').value='SAMO STANDARD';q('#offer-room').dispatchEvent(new w.Event('change',{bubbles:true}));
   q('.offer-filter-disclosure').open=true;q('#modal-body').scrollTop=37;
   retainedList={room:q('#offer-room').value,sort:q('#offer-sort').value,scroll:37};
  }
  click('#modal-body [data-action="offer"][data-key^="'+target+'%3A"]');
 };
 try{
  loadFixtureScripts(w);
  await wait(()=>!q('.search-submit').disabled);click('.search-submit');await wait(()=>q('#results-summary').textContent.includes('3 варианта')&&q('#search-status').hidden);
  await reopen();click('[data-action="refresh-hotel"]');
  if(provider==='anex'){
   await wait(()=>q('#modal-body').textContent.includes('ANEX CONCRETE'));
   if(mode==='initial-busy'){
    const starts=()=>transport.calls.filter(c=>c.action==='quote_start').length,samoCalculations=()=>transport.calls.filter(c=>c.action==='quote_select_flights').length;
    click('[data-action="refresh-hotel"]');await wait(()=>q('[data-action="anex-package-quote"]'));
    click('[data-action="close-modal"]');await settle();await reopen('andromeda');click('[data-action="refresh-hotel"]');
    await wait(()=>q('[data-action="apply-andromeda-flights"]'));click('[data-action="apply-andromeda-flights"]');await wait(()=>release);
    click('[data-action="close-modal"]');await settle();await reopen();
    const before=transport.calls.length;click('[data-action="anex-package-quote"]');await settle();
    assert(q('[data-action="anex-package-quote"]'),'known initial busy restores the existing explicit ANEX start action');
    assert.equal(transport.calls.length,before,'initial busy cannot spend HTTP or abort the other context');assert.equal(starts(),0);assert.equal(count(),0);assert.equal(samoCalculations(),1);
    assert.equal(q('[data-action="anex-application-preview"]'),null);
    click('[data-action="close-modal"]');await settle();await reopen();
    assert(q('[data-action="anex-package-quote"]'),'passive reopen retains manual recovery');assert.equal(starts(),0);
    click('[data-action="anex-package-quote"]');await settle();assert(q('[data-action="anex-package-quote"]'));assert.equal(starts(),0);assert.equal(aborts,0);
    release();click('[data-action="close-modal"]');await settle();await reopen('andromeda');await wait(()=>q('[data-action="andromeda-application-preview"]'));
    assert.match(q('#modal-footer').textContent.replace(/\s/g,''),/101000/);assert.equal(samoCalculations(),1,'the original context settles healthy without replay');
    click('[data-action="close-modal"]');await settle();await reopen();assert(q('[data-action="anex-package-quote"]'));assert.equal(starts(),0,'settling the other context does not automatically start ANEX');
    click('[data-action="anex-package-quote"]');await wait(()=>q(radio(1)));assert.equal(starts(),1);
    click('[data-action="anex-package-calculate"]');await wait(()=>q('[data-action="anex-application-preview"]'));price(1);assert.equal(count(),1);
    assert.equal(aborts,0);assert.deepEqual(errors,[]);return;
   }
   click('[data-action="select-anex-tour"]');
  }
  await wait(()=>q(radio(1)));
  if(provider==='anex')assert.equal(q('#modal-footer .footer-total'),null,'no pending price before the first calculation');
  click('[data-action="'+apply+'"]');
  if(mode==='coalesce'){
   await wait(()=>release);assert(!q(radio(2)).disabled,'fresh capability allows drafts while mutation stays active');click(radio(2));click(radio(3));
   assert(!q('[data-action="'+app+'"]'));assert.match(q('#modal-footer').textContent,/Цена уточняется/);assert.equal(count(),1);
   release();await wait(()=>q('[data-action="'+app+'"]'));price(3);assert.equal(q(radio(3)).checked,true);assert.equal(count(),2,'A/B/C coalesces unsent B');
   const refs=transport.calls.filter(c=>c.action===operation).map(c=>provider==='anex'?c.body.choice_ref:c.body.flight_selection.outbound_ref);assert.deepEqual(refs,[ref(1),ref(3)]);
  }else{
   await wait(()=>q('[data-action="'+app+'"]'));price(1);click('[data-action="'+edit+'"]');assert(q(radio(1)));
   click(radio(2));assert(!q('[data-action="'+app+'"]'),'draft change immediately clears application authority');
   if(['unknown','late','late-unknown','cached-pending'].includes(mode)){
    await wait(()=>release);
    if(mode==='cached-pending'){
     click(radio(1));assert(!q('[data-action="'+app+'"]'));comparison([]);release();await wait(()=>q('[data-action="'+app+'"]'));price(1);comparison([1,2]);assert.equal(count(),2,'settled queued cached A never issues a third calculation');
     click('[data-action="'+app+'"]');assert(q('#prototype-lead-form'));price(1);
    }else if(mode==='unknown'){
     click(radio(1));assert(!q('[data-action="'+app+'"]'),'cached A cannot authorize application while B mutates');assert.match(q('#modal-footer').textContent,/Цена уточняется/);assert.equal(count(),2);comparison([]);
     release();await wait(()=>q(radio(1))?.disabled||!q(radio(1))&&q(provider==='anex'?'#anex-package-status':'#andromeda-quote-error')?.textContent.length>0);assert(!q('[data-action="'+app+'"]'));assert.doesNotMatch(q('#modal-footer').textContent.replace(/\s/g,''),/101000|102000/);
     if(provider==='anex'){
      assert(q('#modal-footer [data-action="return-to-results"]'),'closed repricing can return to the search');
      assert.equal(q('#modal-footer .footer-total strong').textContent,'Цена уточняется','a sealed quote does not surface a listing amount');
     }
     comparison([]);
     if(provider==='andromeda'){
      assert.equal(q('#modal-body').firstElementChild.id,'andromeda-quote-error','terminal reason precedes the long flight inventory');
      const reason=q('#andromeda-quote-error').textContent;assert.match(reason,/Цена и наличие пока неизвестны/);
      assert(q('#modal-footer').textContent.includes(reason),'sticky status shows the terminal reason');assert.equal(q('[data-action="apply-andromeda-flights"]'),null);
      const before=transport.calls.length;click('#modal-footer [data-action="all-offers"]');await wait(()=>q('#all-offers-list'));await settle();
      assert.equal(q('#offer-room').value,retainedList.room);assert.equal(q('#offer-sort').value,retainedList.sort);assert.equal(q('.offer-filter-disclosure').open,true);assert.equal(q('#modal-body').scrollTop,retainedList.scroll);
      assert.equal(q('#modal-back').hidden,true,'passive exit removes the sealed picker frames');assert.equal(transport.calls.length,before);
      w.history.back();await wait(()=>!q('#modal').open);await settle();
      assert.equal(q('#modal').open,false,'browser Back does not reopen the sealed picker');w.history.forward();await wait(()=>q('#modal').open&&q('#all-offers-list'));
      click('#modal-body [data-action="offer"][data-key^="andromeda%3A"]');await wait(()=>q('#modal-body').firstElementChild?.id==='andromeda-quote-error');
      assert.equal(q('[data-action="'+app+'"]'),null);assert.equal(q('[data-action="apply-andromeda-flights"]'),null);assert.equal(transport.calls.length,before,'explicit passive return and sealed reopen spend no HTTP');
     }
     if(!q('#modal-back').hidden){click('#modal-back');await settle();assert(!q('[data-action="'+app+'"]'));assert.doesNotMatch(q('#modal-footer').textContent.replace(/\s/g,''),/101000|102000/);}
     const before=transport.calls.length;click('[data-action="close-modal"]');await settle();
     returnedSelection(q,provider,null);
     w.history.forward();await settle();assert.equal(transport.calls.length,before,'UNKNOWN history is passive and sealed');
    }else{
     click('[data-action="close-modal"]');await settle();returnedSelection(q,provider,null);
     click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('[data-action="offer"][data-key="tourvisor%3Avisual-tv-101"]');
     const body=q('#modal-body').innerHTML;release();await settle();assert.equal(q('#modal-body').innerHTML,body,'late pair total cannot replace another tour');
     click('[data-action="close-modal"]');await settle();await reopen();
     if(mode==='late-unknown'){await wait(()=>!q('[data-action="'+app+'"]')&&q(provider==='anex'?'#anex-package-status':'#andromeda-quote-error')?.textContent.length>0);assert.doesNotMatch(q('#modal-footer').textContent.replace(/\s/g,''),/101000|102000/);const before=transport.calls.length;click('[data-action="close-modal"]');await settle();w.history.forward();await settle();assert.equal(transport.calls.length,before);assert(!q('[data-action="'+app+'"]'));}
     else{await wait(()=>q('[data-action="'+app+'"]'));price(2);}assert.equal(count(),2);
    }
   }else{
    await wait(()=>q('[data-action="'+app+'"]'));price(2);assert(q(radio(2)),'editing remains on the same picker screen');assert.equal(q(radio(2)).checked,true);
    click(radio(1));await wait(()=>q('[data-action="'+app+'"]'));price(1);assert.equal(count(),2,'A/B/A uses two mutable operations');
    comparison([1,2]);
    const beforeComparison=transport.calls.length;
    click(radio(2));await wait(()=>q('[data-action="'+app+'"]'));price(2);comparison([1,2]);assert.equal(count(),2,'cached B2→2');
    click(radio(1));await wait(()=>q('[data-action="'+app+'"]'));price(1);comparison([1,2]);assert.equal(transport.calls.length,beforeComparison,'comparison and cached pair changes issue no request');
    click('[data-action="'+app+'"]');assert(q('#prototype-lead-form'));price(1);assert.match(q('#modal-body').textContent,new RegExp(provider==='anex'?'TEST ANEX PACKAGE 1 OUT':'TEST SAMO 1'));
    const before=transport.calls.length;click('[data-action="close-modal"]');
    await wait(()=>!q('#modal').open&&!w.history.state?.['anytour.prototype.v18.ui.v1']);
    returnedSelection(q,provider,101000);
    w.history.forward();await wait(()=>q('#modal').open&&q('#prototype-lead-form'));
    assert.equal(transport.calls.length,before,'fresh-cap application Forward reuses the current cached receipt');price(1);
    click('#modal-back');await settle();assert.equal(transport.calls.length,before,'application Back reuses selected receipt');price(1);comparison([1,2]);
    click(radio(3));await wait(()=>q('[data-action="'+app+'"]'));price(3);assert.equal(count(),3);
    click(radio(4));await wait(()=>!q('[data-action="'+app+'"]')&&q(provider==='anex'?'#anex-package-status':'#andromeda-quote-error')?.textContent.length>0);assert.equal(count(),3,'fourth pair spends no HTTP');
    click(radio(1));await wait(()=>q('[data-action="'+app+'"]'));price(1);assert.equal(count(),3,'healthy budget exhaustion keeps cached pairs');comparison([1,2,3]);
   }
  }
  assert.equal(aborts,0,'changing or leaving the picker never aborts mutable supplier work');assert.deepEqual(errors,[]);
 }finally{release?.();await settle();dom.window.close();}
}
async function compactAnexScenario(width){
 const transport=fixture(),errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 transport.state.anexPackageChoiceCount=40;
 const dom=new JSDOM(source('visual-search/index.html'),{url:'https://anytoour.ru/_preview/search3-next-candidate/visual-search/?'+new URLSearchParams({...trip,ages:''}),runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
 const w=dom.window,d=w.document,q=s=>d.querySelector(s),click=s=>{assert(q(s),s);q(s).click();};
 Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});w.innerWidth=width;w.structuredClone=structuredClone;w.TextEncoder=TextEncoder;w.CSS={escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,x=>'\\'+x)};
 w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};w.HTMLElement.prototype.scrollIntoView=function(){};w.scrollTo=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
 let release;
 w.fetch=async(url,options={})=>{const value=await transport.json(url,options);if(options.body&&JSON.parse(options.body).action==='quote_calculate')await new Promise(resolve=>release=resolve);return new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});};
 const settle=()=>new Promise(resolve=>setTimeout(resolve,70)),wait=async fn=>{for(let i=0;i<90;i++){if(fn())return;await settle();}assert.fail('Compact ANEX timeout at '+width+' '+q('#modal-body')?.textContent.slice(-1800)+' errors='+JSON.stringify(errors)+' actions='+transport.calls.map(c=>c.action).join(','));};
 try{
  loadFixtureScripts(w);await wait(()=>!q('.search-submit').disabled);click('.search-submit');await wait(()=>q('#results-summary').textContent.includes('3 варианта')&&q('#search-status').hidden);
  click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('[data-action="offer"][data-key^="anex%3A"]');click('[data-action="refresh-hotel"]');await wait(()=>q('#modal-body').textContent.includes('ANEX CONCRETE'));click('[data-action="select-anex-tour"]');await wait(()=>d.querySelectorAll('[name="anex-package-choice"]').length===40);
  assert(q('#modal').classList.contains('tour-flight-editing'));assert.equal(d.querySelectorAll('.anex-package-options>.anex-pair-option').length,3);assert.equal(d.querySelectorAll('.anex-more-options>.anex-pair-option').length,37);assert.equal(q('.anex-more-options').open,false);
  assert.equal(d.querySelectorAll('.anex-pair-option .flight-option-price strong').length,0,'uncalculated pairs have no numeric price');assert.equal(q('[data-action="anex-application-preview"]'),null);assert.match(q('.tour-flight-context').textContent,/ANEX CONCRETE/);
  const radio=d.querySelectorAll('[name="anex-package-choice"]')[39],ref=radio.value;
  q('.anex-more-options').open=true;radio.click();assert.equal(radio.checked,true);q('#modal-body').scrollTop=3200;click('[data-action="anex-package-calculate"]');await wait(()=>release);
  assert.equal(q('[name="anex-package-choice"]:checked').value,ref);assert.equal(q('#modal-body').scrollTop,3200,'legacy pending retains the same picker scroll; source/DOM only');assert.equal(q('.anex-more-options').open,true,'pending last pair is revealed');assert([...d.querySelectorAll('[name="anex-package-choice"]')].every(el=>el.disabled));assert.equal(q('[data-action="anex-application-preview"]'),null);
  release();await wait(()=>q('[data-action="anex-application-preview"]'));assert.match(q('#modal-body').textContent,/TEST ANEX PACKAGE 40 OUT/);assert.match(q('#modal-body').textContent,/TEST ANEX PACKAGE 40 BACK/);assert.match(q('#modal-footer').textContent.replace(/\s/g,''),/135678,9/);
  click('[data-action="anex-application-preview"]');const form=q('#prototype-lead-form');form.elements.phone.value='+79990000000';form.elements.phone.dispatchEvent(new w.Event('input',{bubbles:true}));form.elements.consent.checked=true;
  const before=transport.calls.length;click('#modal-back');await settle();assert.match(q('#modal-body').textContent,/TEST ANEX PACKAGE 40 OUT/);click('[data-action="anex-application-preview"]');assert.equal(q('[name="phone"]').value,'+79990000000');assert.equal(q('[name="consent"]').checked,false);
  click('[data-action="close-modal"]');await settle();w.history.forward();await wait(()=>q('#prototype-lead-form'));assert.equal(q('[name="phone"]').value,'+79990000000');assert.equal(transport.calls.length,before,'contact Back/reopen/Forward never repeats calculation');
  assert.equal(transport.calls.filter(c=>c.action==='quote_start').length,1);assert.equal(transport.calls.filter(c=>c.action==='quote_calculate').length,1);assert.equal(transport.calls.find(c=>c.action==='quote_calculate').body.choice_ref,ref);assert.deepEqual(errors,[]);
 }finally{release?.();await settle();dom.window.close();}
}
(async()=>{
 await ordinaryRegularRoutingVM();
 for(const mode of ['fresh','retained-current','failed'])await ordinaryRegularScenario(mode);
 console.log('VISUAL_ANEX_ORDINARY_REGULAR_OK inline full-package selection/reopen/pair/failure; no automatic static APD, supplier HTTP 0');
 if(process.argv.includes('--ordinary-regular'))return;
 for(const inline of [false,true])await unconfirmedAdditionalScenario(inline);
 for(const mode of ['malformed','identity','http'])await unconfirmedAdditionalScenario(true,mode);
 console.log('VISUAL_ANEX_UNCONFIRMED_APD_OK inline/modal explicit package continuation/reopen and invalid rejection; supplier HTTP 0');
 if(process.argv.includes('--empty-apd'))return;
 for(const width of [360,390,430,768,1280])await compactAnexScenario(width);
 await boundedRepriceScenario('anex','initial-busy');
 console.log('VISUAL_ANEX_INITIAL_BUSY_RECOVERY_OK other context pending/manual same-offer retry/no abort/no automatic HTTP; supplier HTTP 0');
 // Every case has its own window, transport, history and quote state. Keep
 // ordered actions inside a case serial, but bound independent windows to two.
 const boundedCases=['anex','andromeda'].flatMap(provider=>[
  ...[360,390,430,768,1280].map(width=>[provider,'cache',width]),
  ...['coalesce','unknown','late','late-unknown','cached-pending'].map(mode=>[provider,mode,390])
 ]),completed=[];
 for(let index=0;index<boundedCases.length;index+=2){
  const batch=boundedCases.slice(index,index+2),results=await Promise.allSettled(batch.map(args=>boundedRepriceScenario(...args)));
  for(let i=0;i<results.length;i++){if(results[i].status==='rejected')throw results[i].reason;completed.push(batch[i].join(':'));}
 }
 assert.equal(completed.length,20);assert.deepEqual(completed,boundedCases.map(args=>args.join(':')));
 console.log('VISUAL_BOUNDED_CASE_INVENTORY_OK',JSON.stringify({parallel_windows:2,cases:completed}));
 console.log('VISUAL_BOUNDED_REPRICE_JOURNEY_OK ANEX/SAMO A/B/A and cap at five widths, serialized coalescing, global UNKNOWN, late price/application; supplier HTTP 0');
 for(const mode of ['verified','failed','late-start','late-calc'])await soleSamoPriceScenario(mode);
 console.log('VISUAL_SAMO_SOLE_PAIR_JOURNEY_OK verified/failure/late inventory/late total/duplicate/application Back; supplier HTTP 0');
 await solePackagePriceScenario('failed-start',true);
 await solePackagePriceScenario('failed',true,true);
 for(const mode of ['verified','failed','late-start','late-calc']){await solePackagePriceScenario(mode);await solePackagePriceScenario(mode,true);}
 console.log('VISUAL_ANEX_SOLE_PAIR_PRICE_OK verified/failed/late inventory/late price/history/duplicate; supplier calls 0');
 for(const count of [0,1,2])await expansionEntryScenario(count);
 await expansionEntryScenario(1,true);
 console.log('VISUAL_ANEX_EXPANSION_ENTRY_OK single/multiple/empty/history/late response; supplier calls 0');
 for(const zero of [false,true]){
  const transport=fixture({anexZeroSurcharge:zero}),errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  transport.state.anexCurrentAdditional=true;
  const weekEnd=new Date(Date.parse(trip.from+'T12:00:00Z')+6*86400000).toISOString().slice(0,10);
  const siblingDay=new Date(Date.parse(trip.from+'T12:00:00Z')+86400000).toISOString().slice(0,10);
  const dom=new JSDOM(source('visual-search/index.html'),{url:'https://anytoour.ru/_preview/search3-next-candidate/visual-search/?'+new URLSearchParams({...trip,to:weekEnd,ages:''}),runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
  const w=dom.window,d=w.document,q=s=>d.querySelector(s),click=s=>{assert(q(s),s);q(s).click();};
  Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
  w.innerWidth=390;w.structuredClone=structuredClone;w.TextEncoder=TextEncoder;w.CSS={escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,x=>'\\'+x)};
  w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};
  w.HTMLElement.prototype.scrollIntoView=function(){};w.scrollTo=()=>{};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
  w.fetch=async(url,options={})=>{
   const value=await transport.json(url,options);
   if(value.data?.provider==='anex'&&value.data.hotels){
    for(const hotel of value.data.hotels)for(const tour of hotel.tours)tour.meal=zero?'RO':'AI';
    if(value.data.status==='expanded')value.data.hotels[0].tours.push({...value.data.hotels[0].tours[0],
     checkin:siblingDay,offer_ref:'anex_online:'+'3'.repeat(64),room:'ANEX OTHER DAY'});
   }
   return new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
  };
  const wait=async(fn)=>{for(let i=0;i<80;i++){if(fn())return;await new Promise(r=>setTimeout(r,50));}assert.fail('Timeout: '+d.body.textContent.slice(-2000));};
  try{
   loadFixtureScripts(w);
   await wait(()=>!q('.search-submit').disabled);click('.search-submit');
   // Expansion preserves the original first search; finish its status/results
   // reads before asserting that later history navigation makes no requests.
   await wait(()=>q('#results-summary').textContent.includes('3 варианта')&&q('#search-status').hidden);
   click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key^="anex%3A"]');click('[data-action="refresh-hotel"]');
   await wait(()=>q('#modal-body').textContent.includes('ANEX CONCRETE'));
   assert.doesNotMatch(q('#modal-body').textContent,/ANEX OTHER DAY/,'retained window expansion preserves the selected day');
   if(zero)assert.match(q('#modal-body').textContent,/Без питания/,'native RO does not require a Tourvisor catalogue alias');
   assert.equal(transport.calls.filter(c=>c.action==='search').length,1);
   assert.equal(transport.calls.filter(c=>c.action==='expand').length,1);
   assert.equal(q('#modal-title').textContent,'Ваш тур в деталях','one concrete offer bypasses the list');assert.equal(q('#all-offers-list'),null);
   assert.equal(transport.calls.filter(c=>c.action==='offer').length,0,'direct selection spends no concrete verification request');
   click('[data-action="refresh-hotel"]');await wait(()=>q('[data-action="anex-application-preview"]'));
   assert.match(q('#modal-body').textContent,/не финально подтверждённая/);
   assert.equal(q('[data-action="anex-additional-prices"]'),null,'retained APD requires no repeated supplier request');
   click('[data-action="anex-application-preview"]');
   const form=q('#prototype-lead-form');assert(form);assert.match(q('#modal-footer').textContent,zero?/121\s*000/:/123\s*000/);
   const parts=()=>Object.fromEntries([...d.querySelectorAll('.application-price-breakdown [data-price-part]')].map(el=>[el.dataset.pricePart,el.querySelector('dd').textContent.replace(/\s/g,'')]));
   const expectedParts={tour:'121000₽',party:zero?'0₽':'+2000₽',total:zero?'121000₽':'123000₽'};
   assert.deepEqual(parts(),expectedParts,'the estimate retains the operator-provided breakdown, including an explicit zero charge');
   assert.equal(q('[data-price-part="total"] dt').textContent,'Расчётная сумма');
   assert.match(q('#modal-body').textContent,/ANEX CONCRETE/);assert.match(q('#modal-body').textContent,/Расчётная стоимость требует подтверждения оператором/);
   form.elements.phone.value='+79990000000';form.elements.consent.checked=true;
   form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
   assert.equal(form.dataset.checked,'1');assert.match(q('.lead-message').textContent,/Заявка не отправлена/);
   form.elements.phone.dispatchEvent(new w.Event('input',{bubbles:true}));q('#modal-body').scrollTop=73;
   const beforeForward=transport.calls.length;
   click('[data-action="close-modal"]');await new Promise(r=>setTimeout(r,150));w.history.forward();await new Promise(r=>setTimeout(r,150));
   assert.equal(q('#modal').open,true,'browser Forward restores the current ANEX application');
   assert.equal(q('#prototype-lead-form').elements.phone.value,'+79990000000');
   assert.equal(q('#prototype-lead-form').elements.consent.checked,false);assert.equal(q('#prototype-lead-form').dataset.checked,undefined);
   assert.equal(q('#modal-body').scrollTop,73);assert.match(q('#modal-footer').textContent,zero?/121\s*000/:/123\s*000/);
   assert.deepEqual(parts(),expectedParts,'restoring the exact application retains its estimate');
   assert.equal(transport.calls.length,beforeForward,'browser Forward never repeats current/APD/flights or submits a lead');
   const before=transport.calls.length;
   click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key^="anex%3A"]');click('[data-action="anex-application-preview"]');
   assert.equal(q('#prototype-lead-form').elements.consent.checked,false);assert.equal(transport.calls.length,before,'return uses the same retained exact offer');
   assert.equal(transport.calls.filter(c=>c.action==='additional_prices').length,0);assert.equal(transport.calls.filter(c=>c.action==='offer').length,1);
   await new Promise(r=>setTimeout(r,50));
   const historyKey='anytour.prototype.v18.ui.v1',route=w.history.state[historyKey];
   assert.deepEqual(Object.keys(route).sort(),['key','scroll','type'],'history does not persist price, supplier receipt, contacts or consent');
   click('[data-action="close-modal"]');await new Promise(r=>setTimeout(r,150));
   const restore=async value=>{w.history.replaceState({...w.history.state,[historyKey]:value},'',w.location.href);w.dispatchEvent(new w.PopStateEvent('popstate',{state:w.history.state}));await new Promise(r=>setTimeout(r,150));};
   await restore({...route,key:'tourvisor%3Avisual-tv-101'});assert(!q('#modal').open,'wrong-provider history cannot open an ANEX application');
   assert.equal(transport.calls.length,before,'invalid history never performs a provider request');
   click('#applied-search [data-action="edit-search"]');click('.search-submit');await wait(()=>q('[data-action="all-offers"]'));
   const quoteCalls=()=>transport.calls.filter(c=>['quote','quote_select_flights','offer','additional_prices','flights'].includes(c.action)).length,afterSearch=quoteCalls();
   await restore(route);assert(!q('#modal').open,'a new search invalidates the old application route');
   assert.equal(quoteCalls(),afterSearch,'stale history cannot re-quote the previous offer');
   assert.deepEqual(errors,[]);
  }finally{await new Promise(r=>setTimeout(r,50));dom.window.close();}
 }
 console.log('VISUAL_ANEX_RETAINED_ESTIMATE_APPLICATION_OK positive/zero/reopen; supplier calls 0');
 for(const failed of [false,true]){
  const transport=fixture({anexEmptyAdditional:true}),errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(source('visual-search/index.html'),{url:'https://anytoour.ru/_preview/search3-next-candidate/visual-search/?'+new URLSearchParams({...trip,ages:''}),runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
  const w=dom.window,d=w.document,q=s=>d.querySelector(s),click=s=>{assert(q(s),s);q(s).click();};
  Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
  w.innerWidth=390;w.structuredClone=structuredClone;w.TextEncoder=TextEncoder;w.CSS={escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,x=>'\\'+x)};
  w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};
  w.HTMLElement.prototype.scrollIntoView=function(){};w.scrollTo=()=>{};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
  let releaseFlights;
  w.fetch=async(url,options={})=>{
   const value=await transport.json(url,options);
   if(value.data?.status==='flights'){
    for(const route of value.data.flights.routes)route.date=route.date.replaceAll('-','');
    await new Promise(resolve=>releaseFlights=resolve);if(failed)return new Response(JSON.stringify({ok:false}),{status:502});
   }
   return new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
  };
  const wait=async(fn)=>{for(let i=0;i<80;i++){if(fn())return;await new Promise(r=>setTimeout(r,50));}assert.fail('Timeout: '+d.body.textContent.slice(-2500));};
  try{
   loadFixtureScripts(w);
   await wait(()=>!q('.search-submit').disabled);click('.search-submit');
   await wait(()=>q('#results-summary').textContent.includes('3 варианта')&&q('#search-status').hidden);
   click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key^="anex%3A"]');click('[data-action="refresh-hotel"]');
   await wait(()=>q('#modal-body').textContent.includes('ANEX CONCRETE'));
   assert.equal(q('#all-offers-list'),null,'single concrete offer is already selected');
   click('[data-action="refresh-hotel"]');await wait(()=>q('[data-action="anex-additional-prices"]'));
   assert.match(q('#modal-body').textContent,/не пересчёт стоимости/);
   click('[data-action="anex-additional-prices"]');await wait(()=>q('#modal-footer [data-action="return-to-results"]'));
   assert(!q('[data-action="return-to-results"]').disabled);
   assert.match(q('#modal-footer').textContent,/Не удалось подтвердить обязательные доплаты/);
   assert(!q('[data-action="anex-additional-prices"]'));
   assert(!q('[data-action="anex-flights"]').disabled,'failed APD leaves the independent read-only flight inventory available');
   click('[data-action="anex-flights"]');await wait(()=>releaseFlights);
   click('[data-action="close-modal"]');click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key^="anex%3A"]');
   assert.match(q('#anex-flight-inventory').textContent,/Загружаем рейсы/);assert(!q('[data-action="anex-flights"]'),'pending read cannot repeat after reopen');
   releaseFlights();await wait(()=>q('#anex-flight-inventory').textContent.includes(failed?'Не удалось':'TEST ANEX 101'));
   if(!failed){const flightText=q('#anex-flight-inventory').textContent,expectedDate=new Date(trip.from+'T12:00:00Z').toLocaleDateString('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'}).replace('.','');assert.match(flightText,new RegExp(expectedDate));assert.doesNotMatch(flightText,/\b\d{8}\b/,'compact supplier dates are never exposed raw');assert.match(flightText,/Расписание уточняется/);assert.match(flightText,/не выбранные рейсы/);}
   assert(!q('[data-action="anex-application-preview"]'),'unknown price cannot acquire priced application authority');
   const before=transport.calls.length;
   click('[data-action="close-modal"]');await new Promise(r=>setTimeout(r,150));w.history.forward();await new Promise(r=>setTimeout(r,150));
   assert(q('#modal').open,'browser Forward restores terminal APD and flight outcomes');
   assert(!q('[data-action="return-to-results"]').disabled);assert(!q('[data-action="anex-additional-prices"]'));assert(!q('[data-action="anex-flights"]'));assert.equal(transport.calls.length,before);
   click('[data-action="return-to-results"]');click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key^="anex%3A"]');
   assert(!q('[data-action="return-to-results"]').disabled);assert(!q('[data-action="anex-additional-prices"]'));assert(!q('[data-action="anex-flights"]'));assert.equal(transport.calls.length,before);
   assert.equal(transport.calls.filter(c=>c.url.includes('anex')&&c.action==='flights').length,1);assert.equal(transport.calls.filter(c=>c.action==='additional_prices').length,1);
   assert.deepEqual(errors,[]);
  }finally{dom.window.close();}
 }
 console.log('VISUAL_ANEX_EMPTY_APD_FLIGHT_CONTINUATION_OK success/failure/pending/reopen; supplier calls 0');
 for(const failure of ['', 'supplier', 'different-pair']){
  const transport=fixture({anexEmptyAdditional:true}),errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(source('visual-search/index.html'),{url:'https://anytoour.ru/_preview/search3-next-candidate/visual-search/?'+new URLSearchParams({...trip,ages:''}),runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
  const w=dom.window,d=w.document,q=s=>d.querySelector(s),click=s=>{assert(q(s),s);q(s).click();};
  Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
  w.innerWidth=390;w.structuredClone=structuredClone;w.TextEncoder=TextEncoder;w.CSS={escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,x=>'\\'+x)};
  w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};
  w.HTMLElement.prototype.scrollIntoView=function(){};w.scrollTo=()=>{};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
  transport.state.anexQuoteFailure=failure==='supplier';
  let releaseQuote;
  w.fetch=async(url,options={})=>{const value=await transport.json(url,options);if(transport.calls.at(-1)?.action==='quote_calculate')await new Promise(resolve=>releaseQuote=resolve);if(failure==='different-pair'&&value.data?.status==='quote_verified')value.data.choice.choice_ref='anex_quote:'+'1'.repeat(64);return new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});};
  const wait=async(fn)=>{for(let i=0;i<80;i++){if(fn())return;await new Promise(r=>setTimeout(r,50));}assert.fail('Timeout quote: '+d.body.textContent.slice(-2000));};
  try{
   loadFixtureScripts(w);
   await wait(()=>!q('.search-submit').disabled);click('.search-submit');
   await wait(()=>q('#results-summary').textContent.includes('3 варианта')&&q('#search-status').hidden);
   click('[data-action="all-offers"][data-id="501"]');await wait(()=>q('#all-offers-list'));click('#modal-body [data-action="offer"][data-key^="anex%3A"]');click('[data-action="refresh-hotel"]');
   await wait(()=>q('#modal-body').textContent.includes('ANEX CONCRETE'));
   assert.equal(q('#all-offers-list'),null,'single concrete offer is already selected');
   click('[data-action="refresh-hotel"]');await wait(()=>q('[data-action="anex-package-quote"]'));
   click('[data-action="anex-package-quote"]');await wait(()=>q('[name="anex-package-choice"]'));
   const alternate=d.querySelectorAll('[name="anex-package-choice"]')[1];alternate.click();
   assert.match(q('#modal-body').textContent,/TEST ANEX PACKAGE 2 OUT/);
   click('[data-action="anex-package-calculate"]');await wait(()=>releaseQuote);
   assert.equal(q('[name="anex-package-choice"]:checked')?.value,alternate.value,'pending calculation must keep the requested second pair selected');
   assert([...d.querySelectorAll('[name="anex-package-choice"]')].every(el=>el.disabled),'pending pair is locked');
   assert(!q('[data-action="anex-application-preview"]'),'pending calculation grants no priced application');
   const pendingCalls=transport.calls.length;
   click('[data-action="close-modal"]');await new Promise(r=>setTimeout(r,150));w.history.forward();await new Promise(r=>setTimeout(r,150));
   assert.equal(q('[name="anex-package-choice"]:checked')?.value,alternate.value,'pending Forward keeps the actual requested pair');
   assert.equal(transport.calls.length,pendingCalls,'pending Forward is passive');
   releaseQuote();
   if(failure){
    await wait(()=>q('#anex-package-status').textContent.includes('не подтвердил'));
    assert(!q('[data-action="anex-application-preview"]'));assert(!q('[data-action="anex-package-calculate"]'));
    assert.equal(q('[name="anex-package-choice"]:checked')?.value,alternate.value,'failed calculation keeps the requested pair visible');
    assert([...d.querySelectorAll('[name="anex-package-choice"]')].every(el=>el.disabled),'consumed calculation cannot imply another selection is actionable');
   }else{
    await wait(()=>q('[data-action="anex-application-preview"]'));assert.match(q('#modal-body').textContent,/TEST ANEX PACKAGE 2 OUT/);
    assert.match(q('#modal-footer .footer-total>strong').textContent.replace(/\s/g,''),/^135678,9(?:0)?₽$/,'verified pair price remains visible in the fixed footer');
    assert.doesNotMatch(q('#modal-body').textContent.replace(/\s/g,''),/135678,9/,'no repeated verified amount in the itinerary');
    click('[data-action="anex-application-preview"]');
    const form=q('#prototype-lead-form');form.elements.phone.value='+79990000000';form.elements.phone.dispatchEvent(new w.Event('input',{bubbles:true}));form.elements.consent.checked=true;
    form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(form.dataset.checked,'1');
    assert.match(q('.lead-message').textContent,/Подтверждённая стоимость/);assert.match(q('.lead-message').textContent,/не отправлена/);
   }
   const count=transport.calls.length;click('[data-action="close-modal"]');await new Promise(r=>setTimeout(r,150));w.history.forward();await new Promise(r=>setTimeout(r,150));
   assert(q('#modal').open);assert.equal(transport.calls.length,count,'ANEX package/application Forward is supplier-free');
   if(failure){
    assert.equal(q('[name="anex-package-choice"]:checked')?.value,alternate.value,'failed Forward keeps the requested pair');
    const before={url:w.location.href,summary:q('#results-summary').textContent,filters:q('#active-filters').textContent};
    assert.match(q('#modal-footer').textContent,/Цена из поиска за всех.*Не удалось подтвердить полную цену тура/s);
    assert(!q('#anex-flight-price-status'),'terminal refusal cannot ask for another pair');
    click('#modal-footer [data-action="return-to-results"]');
    await wait(()=>!q('#modal').open&&!w.history.state?.['anytour.prototype.v18.ui.v1']);
    assert.equal(q('#modal').open,false);
    assert.equal(w.location.href,before.url);
    assert.equal(q('#results-summary').textContent,before.summary);
    assert.equal(q('#active-filters').textContent,before.filters);
    assert.equal(transport.calls.length,count,'return keeps the loaded search and spends no HTTP');
   }
   if(!failure){assert(q('#prototype-lead-form'));assert.equal(q('#prototype-lead-form').elements.phone.value,'+79990000000');assert.equal(q('#prototype-lead-form').elements.consent.checked,false);}
   assert.equal(transport.calls.filter(c=>c.action==='quote_start').length,1);assert.equal(transport.calls.filter(c=>c.action==='quote_calculate').length,1);
   assert.equal(transport.calls.filter(c=>c.action==='additional_prices').length,0,'package quote independent of APD');assert.deepEqual(errors,[]);
  }finally{dom.window.close();}
 }
 console.log('VISUAL_ANEX_PACKAGE_QUOTE_OK exact pair/gross price/application/history/rejections; supplier calls 0');
})().catch(e=>{console.error(e);process.exitCode=1;});
