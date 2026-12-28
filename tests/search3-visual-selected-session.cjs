'use strict';
// Compiled presentation acceptance: fictional transport only, no paid supplier
// or lead request. Expiry changes the presentation; canonical locks stay owned
// by the existing adapter. The browser clock models time, not a physical device.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {fixture,trip,canonicalLogoFixture}=require('./search3-visual-live-fixture.cjs');
const historyKey='anytour.prototype.v18.ui.v1';
// Read-only layout evidence. Settle the existing viewport reveal before taking
// a position baseline; expiry must preserve it whenever the input still fits.
const settleSessionViewport=page=>page.evaluate(async()=>{
 let previous='',stable=0;const samples=[];
 for(let frame=0;frame<120;frame++){
  await new Promise(resolve=>requestAnimationFrame(resolve));
  const body=document.querySelector('#modal-body'),view=body.getBoundingClientRect(),field=document.activeElement;
  const editable=body.contains(field)&&field.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]),textarea,[contenteditable="true"]');
  const rect=editable?field.getBoundingClientRect():null;
  let reveal=0;
  if(rect&&view.height>0){if(rect.top<view.top+8||rect.height>view.height-16)reveal=rect.top-view.top-8;else if(rect.bottom>view.bottom-8)reveal=rect.bottom-view.bottom+8;}
  const target=Math.max(0,Math.min(body.scrollTop+reveal,body.scrollHeight-body.clientHeight));
  const sample={scroll:body.scrollTop,clientHeight:body.clientHeight,scrollHeight:body.scrollHeight,top:view.top,bottom:view.bottom,field:rect?{top:rect.top,bottom:rect.bottom}:null,pendingReveal:target-body.scrollTop};
  const key=JSON.stringify(sample);samples.push(sample);stable=key===previous?stable+1:0;previous=key;
  // ResizeObserver runs after rendering and queues the existing owner reveal.
  // Observe its result; never scroll or refocus from the acceptance helper.
  if(stable>=4&&Math.abs(sample.pendingReveal)<=1)return{scroll:body.scrollTop,samples};
 }
 throw new Error('Selected session viewport did not settle: '+JSON.stringify(samples.slice(-10)));
});
const sessionGeometry=page=>page.evaluate(key=>{
 const box=el=>{if(!el)return null;const r=el.getBoundingClientRect(),s=getComputedStyle(el);return{x:r.x,y:r.y,width:r.width,height:r.height,top:r.top,bottom:r.bottom,left:r.left,right:r.right,fontSize:s.fontSize,lineHeight:s.lineHeight,fontFamily:s.fontFamily,whiteSpace:s.whiteSpace,overflowWrap:s.overflowWrap};};
 const modal=document.querySelector('#modal'),body=document.querySelector('#modal-body'),footer=document.querySelector('#modal-footer'),phone=document.querySelector('[name="phone"]'),active=document.activeElement,v=window.visualViewport;
 return{now:Date.now(),fonts:document.fonts?.status,viewport:{width:innerWidth,height:innerHeight,visual:v?{width:v.width,height:v.height,offsetTop:v.offsetTop,scale:v.scale}:null},routeType:history.state?.[key]?.type,modal:{open:modal.open,className:modal.className,quoteExpired:modal.dataset.quoteExpired,box:box(modal)},title:{text:document.querySelector('#modal-title').textContent,box:box(document.querySelector('#modal-title'))},body:{box:box(body),scrollTop:body.scrollTop,scrollHeight:body.scrollHeight,clientHeight:body.clientHeight},footer:{box:box(footer),hidden:footer.hidden,text:footer.textContent,amount:box(footer.querySelector('.footer-total strong')),status:box(footer.querySelector('.footer-price-status'))},phone:box(phone),focus:{tag:active?.tagName,id:active?.id,name:active?.name,samePhone:active===window.__selectedSessionPhone,sameForm:document.querySelector('#prototype-lead-form')===window.__selectedSessionForm},expiryNotice:box(document.querySelector('#provider-price-expiry')),applicationActions:[...document.querySelectorAll('[data-action="anex-application-preview"],[data-action="andromeda-application-preview"]')].map(el=>({action:el.dataset.action,enabled:!el.disabled,box:box(el)}))};
},historyKey);
module.exports=async function({browser,origin,base,evidence,chooseTelephoneIfOffered}){
 const records=[],started=Date.now();
 const scenario=async(provider,width,mode)=>{
  const receiptNow=Date.now(),transport=fixture({clockNow:()=>receiptNow}),quoteTimes=[],errors=[],forbidden=[],context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();
  transport.state.anexPackageChoiceCount=mode==='editing'?2:1;transport.state.repricingEnabled=mode==='editing';page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  const application=provider==='anex'?'anex-application-preview':'andromeda-application-preview';
  const oldPrice=mode==='editing'?'101000':provider==='anex'?'135678,9':'125500',contacts=mode!=='verified'&&mode!=='editing';
  const calls=()=>transport.calls.length;
  const telephone=async()=>{
   await page.locator('#prototype-lead-form').waitFor({state:'attached'});
   const route=page.locator('.application-choice .application-route');
   assert.equal(await route.textContent(),'Москва → Белек, Турция',provider+' keeps the selected route visible at contact and on return');
   await chooseTelephoneIfOffered(page);
  };
  let receiptDeadline=null,expiryClock=null;
  const advancePastReceipt=async()=>{
   assert(Number.isSafeInteger(receiptDeadline),'the fictional verified receipt supplies its exact expiry');
   const before=await page.evaluate(()=>Date.now()),fixed=Math.max(before+901000,receiptDeadline+1000);
   // Playwright1.55 can finish an older asynchronous timer loop after
   // fastForward and roll timer ticks backwards. Keep business Date fixed past
   // this receipt while still advancing the real idle-expiry timer under test.
   await page.clock.setFixedTime(new Date(fixed));await page.clock.fastForward(901000);
   expiryClock={deadline:receiptDeadline,before,fixed,after:await page.evaluate(()=>Date.now())};
   assert(expiryClock.after>=receiptDeadline,'expiry is observed strictly after the retained receipt deadline');
  };
  try{
   // Fixture receipts and the controlled browser share one business Date.
   // Host time can lead Playwright's running clock under parallel CI load;
   // a future verified_at is correctly rejected by the unchanged adapter.
   // Timers still run; advancePastReceipt explicitly advances both expiry
   // time and the existing idle timer, without refreshing a retained receipt.
   await page.clock.install({time:new Date(receiptNow)});
   await page.clock.setFixedTime(new Date(receiptNow));
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
    if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){
     if(url.pathname.endsWith('/prototype-search/config.js')){
      const response=await route.fetch();await route.fulfill({response,body:(await response.text())+"\nwindow.V2_CONFIG.andromedaApi='/_preview/search3-anex-candidate/api-andromeda-search3-preview.php';window.V2_CONFIG.andromedaQuoteApi='/_preview/search3-anex-candidate/api-andromeda-quote-preview.php';\n"});return;
     }
     await route.continue();return;
    }
    try{
     const body=request.postData()?JSON.parse(request.postData()):{},action=url.searchParams.get('action')||body.action;
     if(String(action).startsWith('handoff_')){
      assert.equal(url.origin,origin);assert.equal(url.pathname,'/_preview/search3-anex-candidate/api-anex-search3-preview.php');assert.equal(action,'handoff_token');assert.equal(request.method(),'GET');assert.equal(request.postData(),null);
      // These retained telephone/expiry cases model preparation unavailable;
      // successful freeze/CREATE remains in the dedicated messenger journey.
      await route.fulfill({contentType:'application/json',body:JSON.stringify({ok:false,error:'signer_unavailable'})});return;
     }
     const value=await transport.json(request.url(),{body:request.postData()});
     if(value.data?.final_price_verified===true&&Number.isSafeInteger(value.data.expires_at)){
      const browserNow=await page.evaluate(()=>Date.now());
      quoteTimes.push({action,browserNow,verifiedAt:value.data.verified_at??null,expiresAt:value.data.expires_at});
      if(value.data.verified_at!==undefined)assert(value.data.verified_at<=Math.floor(browserNow/1000),'fictional receipt cannot be verified in the browser future');
      assert(value.data.expires_at*1000>browserNow,'fictional receipt starts unexpired');
      receiptDeadline=value.data.expires_at*1000;
     }
     if(mode==='return'&&url.pathname==='/api-v2.php'&&url.searchParams.get('action')==='search_results'){
      const first=value[0].tours[0],tomorrow=new Date(Date.parse(trip.from+'T12:00:00Z')+86400000).toISOString().slice(0,10);
      // A real selectable refinement needs multiple retained meal values; the
      // existing owner deliberately hides a one-value field. Native BB is an
      // already-mapped canonical fixture meal, not a fabricated display alias.
      value[0].tours.push({...first,id:'visual-tv-next-day',date:tomorrow,price:120001,meal:{id:3,name:'BB'}});
     }
     if(mode==='return'&&value.data?.status==='expanded'){
      const first=value.data.hotels[0].tours[0];
      value.data.hotels[0].tours=Array.from({length:14},(_,i)=>({...first,offer_ref:'anex_online:'+(i+1).toString(16).repeat(64),price:{amount:String(121000+i),currency:'RUB'}}));
     }
     await route.fulfill({status:value.ok===false?502:200,contentType:'application/json',body:JSON.stringify(value)});
    }catch(error){forbidden.push(error.message);await route.abort();}
   });
   const to=mode==='return'?new Date(Date.parse(trip.from+'T12:00:00Z')+86400000).toISOString().slice(0,10):trip.to;
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,to,ages:''}));
   await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);
   assert.equal(transport.calls.filter(c=>c.action==='search_start').length,0,'bootstrap does not search');
   await page.locator('.search-submit').click();
   await page.waitForFunction(()=>document.querySelector('#search-status').hidden&&document.querySelector('[data-action="all-offers"][data-id="501"]'));
   const list=async()=>{await page.locator('[data-action="all-offers"][data-id="501"]').first().click();await page.locator('#all-offers-list').waitFor();};
   const choose=async(p=provider)=>{await page.locator('#modal-body [data-action="offer"][data-key^="'+p+'%3A"]').first().click();};
   await list();await choose();await page.locator('[data-action="refresh-hotel"]').click();
   let returnState;
   if(provider==='anex'){
    if(mode==='return'){
     await page.locator('.offer-filter-disclosure>summary').click();
     for(const name of ['room','meal','departure','flight'])assert.equal(await page.locator('#offer-'+name).isVisible(),true,'dense fixture exposes a genuine '+name+' choice');
     await page.locator('#offer-sort').selectOption('date');
     for(const [name,value] of Object.entries({room:'ANEX CONCRETE',meal:'Всё включено',departure:trip.from,flight:'charter'}))await page.locator('#offer-'+name).selectOption(value);
     await page.locator('[data-action="group-more"]').click();
     // group-more scrolls to its new rows. Position the exact existing row
     // before choosing it, then capture the real click before the source handler.
     await page.evaluate(()=>document.fonts.ready);
     const offer=page.locator('#modal-body [data-action="offer"][data-key^="anex%3A"]').first();
     await offer.evaluate(el=>el.closest('.offer').scrollIntoView({block:'center',behavior:'instant'}));await offer.focus();await settleSessionViewport(page);
     const preClick=await offer.evaluate(el=>{const b=document.querySelector('#modal-body'),r=el.closest('.offer').getBoundingClientRect(),v=b.getBoundingClientRect();return{scroll:b.scrollTop,key:el.dataset.key,rowTop:r.top,rowBottom:r.bottom,bodyTop:v.top,bodyBottom:v.bottom};});
     assert(preClick.rowTop>=preClick.bodyTop-1&&preClick.rowBottom<=preClick.bodyBottom+1,'the exact return offer is fully visible before choosing it');
     await offer.evaluate((el,key)=>{window.__selectedSessionReturn=null;el.addEventListener('click',()=>{const b=document.querySelector('#modal-body');const body=b.getBoundingClientRect(),action=el.getBoundingClientRect(),origin=b.querySelector('.offer-list-context').getBoundingClientRect(),row=el.closest('.grouped-offer'),box=row.getBoundingClientRect();
      const note=row.querySelector('.offer-flight-details > small'),style=getComputedStyle(note);
      const noteTrack=parseInt(style.gridRowStart,10)-1,noteHeight=note.getBoundingClientRect().height+parseFloat(style.marginTop)+parseFloat(style.marginBottom);
      window.__selectedSessionReturn={route:structuredClone(history.state[key]),focus:el.dataset.key,scroll:b.scrollTop,top:action.top-body.top,bodyTop:body.top,originFlow:origin.top-body.top+b.scrollTop,flowTop:action.top-origin.top,row:{origin:box.top-origin.top,height:box.height,departureHeight:row.querySelector('.offer-departure').getBoundingClientRect().height,tracks:getComputedStyle(row).gridTemplateRows.split(' ').map(parseFloat),departureTrack:parseInt(getComputedStyle(row.querySelector('.offer-departure')).gridRowStart,10)-1,noteTrack,noteHeight,noteText:note.textContent,rowGap:parseFloat(getComputedStyle(row).rowGap),chosen:!!row.querySelector('.offer-selected')},offerKeys:[...b.querySelectorAll('.grouped-offer')].map(r=>r.dataset.offerKey)};},{capture:true,once:true});},historyKey);
     await offer.click();returnState=await page.evaluate(()=>window.__selectedSessionReturn);
     assert(returnState&&returnState.focus===preClick.key,'baseline is the exact user choice before source navigation');returnState.preClick=preClick;
    }else await page.locator('[data-action="select-anex-tour"]').waitFor();
    await page.locator('[data-action="select-anex-tour"]').click();
    if(mode==='editing')await page.locator('[data-action="anex-package-calculate"]:enabled').click();
   }
   if(provider==='andromeda'&&mode==='editing')await page.locator('[data-action="apply-andromeda-flights"]:enabled').click();
   await page.locator('[data-action="'+application+'"]').waitFor();
   assert.match((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),new RegExp(oldPrice));
   if(mode==='other'){
    await page.locator('[data-action="close-modal"]').click();
    await page.waitForFunction(()=>!document.querySelector('#modal').open&&!history.state?.['anytour.prototype.v18.ui.v1']);
    await list();await choose('tourvisor');const before=calls();
    await advancePastReceipt();await page.evaluate(()=>{dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));});
    assert.equal(await page.locator('#provider-price-expiry').count(),0,'stale provider timer cannot mark another offer expired');
    assert.doesNotMatch(await page.locator('#modal-footer').textContent(),/Срок подтверждения цены истёк/);
    assert.equal(calls(),before,'stale timer never quotes another offer');
   }else{
    let reportedMarkup;
    if(mode==='editing'){
     await page.locator('[data-action="edit-'+(provider==='anex'?'anex':'andromeda')+'-flights"]').click();
     reportedMarkup=(await page.locator('.flight-option small').allTextContents()).filter(text=>text.includes('Доплата оператора'));
     if(provider==='anex')assert.match((await page.locator('.flight-option-price').allTextContents()).join('').replace(/\s/g,''),new RegExp(oldPrice),'selected bounded pair visibly carries its verified whole-tour price before expiry');
     else assert.match(await page.locator('#andromeda-flight-price-status').textContent(),/Подтверждённая/);
    }
    if(contacts){
     await page.locator('[data-action="'+application+'"]').click();await telephone();
     for(const [name,value] of Object.entries({name:'Тестовый турист',phone:'+7 999 123-45-67',comment:'Тестовый комментарий'}))await page.locator('[name="'+name+'"]').fill(value);
     await page.locator('[name="consent"]').check();
     if(mode==='return'){
      const before=calls();await page.locator('#modal-body [data-action="all-offers"]').click();await page.locator('#offer-room').waitFor();await settleSessionViewport(page);
      const restored=await page.evaluate(key=>{const b=document.querySelector('#modal-body'),body=b.getBoundingClientRect(),el=document.activeElement,action=el.getBoundingClientRect(),origin=b.querySelector('.offer-list-context').getBoundingClientRect(),row=el.closest('.grouped-offer'),box=row.getBoundingClientRect(),badge=row.querySelector('.offer-departure > .offer-selected');return{route:structuredClone(history.state[key]),focus:el.dataset.key,scroll:b.scrollTop,top:action.top-body.top,bodyTop:body.top,originFlow:origin.top-body.top+b.scrollTop,flowTop:action.top-origin.top,row:{origin:box.top-origin.top,height:box.height,departureHeight:row.querySelector('.offer-departure').getBoundingClientRect().height,tracks:getComputedStyle(row).gridTemplateRows.split(' ').map(parseFloat),departureTrack:parseInt(getComputedStyle(row.querySelector('.offer-departure')).gridRowStart,10)-1,chosen:!!badge,badgeText:badge?.textContent,note:!!row.querySelector('.offer-flight-details > small'),rowGap:parseFloat(getComputedStyle(row).rowGap),badgeHeight:badge?.getBoundingClientRect().height||0,badgeGap:parseFloat(getComputedStyle(row.querySelector('.offer-departure')).rowGap)||0},offerKeys:[...b.querySelectorAll('.grouped-offer')].map(r=>r.dataset.offerKey)};},historyKey);
      // The canonical owner preserves the exact clicked action's position.
      // The confirmed badge wraps below the dates and replaces the separate unconfirmed-price note.
      const flowDelta=restored.flowTop-returnState.flowTop,rowDelta=restored.row.height-returnState.row.height,expectedScroll=returnState.scroll+flowDelta;
      fs.writeFileSync(path.join(evidence,'selected-session-return-anchor-'+width+'.json'),JSON.stringify({beforeClick:returnState.preClick,actualChoice:returnState,returned:restored,flowDelta,rowDelta,expectedScroll,compiled:true,physical_device:false},null,2)+'\n');
      for(const field of ['id','departure','flight','room','meal','sort','open','limits','filtersOpen'])assert.deepEqual(restored.route[field],returnState.route[field],'same-hotel application return preserves '+field);
      assert.equal(restored.focus,returnState.focus,'same-hotel return focuses the exact offer');assert.deepEqual(restored.offerKeys,returnState.offerKeys,'same-hotel return preserves every exact visible offer');
      assert(Math.abs(restored.bodyTop-returnState.bodyTop)<=1&&Math.abs(restored.originFlow-returnState.originFlow)<=1&&Math.abs(restored.row.origin-returnState.row.origin)<=1,'same-hotel return keeps the header, context and chosen-row flow origins');
      assert(Math.abs(restored.top-returnState.top)<=1,'same-hotel return preserves the exact chosen action position');
      const previousRow=returnState.row,currentRow=restored.row;
      assert(!previousRow.chosen&&currentRow.chosen&&!currentRow.note,'the confirmation replaces the unverified note');
      assert.equal(previousRow.noteText,'Цена из текущего поиска · требует подтверждения');
      assert.equal(currentRow.badgeText,'✓ Выбран · Подтверждённая цена');
      assert.equal(currentRow.departureTrack,previousRow.departureTrack);
      assert.equal(previousRow.noteTrack,previousRow.departureTrack+1);
      assert.equal(currentRow.rowGap,previousRow.rowGap);
      const expectedTracks=previousRow.tracks.slice(),[removedHeight]=expectedTracks.splice(previousRow.noteTrack,1);
      assert(Math.abs(removedHeight-previousRow.noteHeight)<=1,'the removed track contains only the price note');
      const badgeLine=previousRow.departureHeight+currentRow.badgeGap+currentRow.badgeHeight;
      assert(currentRow.badgeHeight>0&&Math.abs(currentRow.departureHeight-badgeLine)<=1,'the confirmed badge wraps once below the dates');
      expectedTracks[previousRow.departureTrack]=badgeLine;
      assert.equal(currentRow.tracks.length,expectedTracks.length);
      assert(currentRow.tracks.every((height,i)=>Math.abs(height-expectedTracks[i])<=1),'no other grid track changes');
      const correction=badgeLine-previousRow.tracks[previousRow.departureTrack]-removedHeight-previousRow.rowGap;
      assert(Math.abs(flowDelta-correction)<=1&&Math.abs(rowDelta-flowDelta)<=1,'only the measured badge and removed note change the chosen action position');
      if(Math.abs(flowDelta)<=.5)assert.equal(restored.scroll,returnState.scroll,'same-hotel return preserves scroll when row layout is unchanged');
      else assert(Math.abs(restored.scroll-expectedScroll)<=1,'same-hotel return permits only the measured selected-row layout correction');
      assert.equal(calls(),before,'application return uses retained offers');
      await page.screenshot({path:path.join(evidence,'selected-session-return-'+width+'.png')});
      await page.locator('#modal-back').click();await telephone();await page.locator('#prototype-lead-form').waitFor();
      assert.equal(await page.locator('[name="phone"]').inputValue(),'+7 999 123-45-67');
     }
     if(width===390&&mode==='application'){
      await page.setViewportSize({width,height:650});
      await page.evaluate(()=>document.documentElement.style.fontSize='200%');
     }
     await page.locator('[name="phone"]').focus();
     await page.evaluate(()=>{window.__selectedSessionForm=document.querySelector('#prototype-lead-form');window.__selectedSessionPhone=document.activeElement;});
     await settleSessionViewport(page);
    }
    const before=calls(),scroll=await page.locator('#modal-body').evaluate(el=>el.scrollTop);
    const expiryViewportBefore=contacts?await sessionGeometry(page):null;
    if(width===390&&mode==='application'){
     const beforeScreenshot=await sessionGeometry(page);
     await page.screenshot({path:path.join(evidence,`selected-session-preexpiry-${provider}-${mode}-${width}.png`)});
     fs.writeFileSync(path.join(evidence,`selected-session-preexpiry-${provider}-${mode}-${width}.json`),JSON.stringify({provider,width,mode,baselineScroll:scroll,beforeScreenshot,afterScreenshot:await sessionGeometry(page),compiled:true,physical_device:false},null,2)+'\n');
    }
    await advancePastReceipt();
    await page.waitForFunction(()=>document.querySelector('#modal').dataset.quoteExpired==='1');
    await page.evaluate(()=>{dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));});
    const expiryViewportSettlement=contacts?await settleSessionViewport(page):null;
    assert.equal(await page.locator('#provider-price-expiry').count(),1,'expiry is reflected once after deadline and resume');
    assert.match(await page.locator('#provider-price-expiry').textContent(),/Срок подтверждения цены истёк/);
    assert.doesNotMatch((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),new RegExp(oldPrice),'expired footer removes current final-price claim');
    assert.doesNotMatch((await page.locator('#modal-body .price-line.total').allTextContents()).join('').replace(/\s/g,''),new RegExp(oldPrice),'expired verified body removes the old final total');
    assert.equal(await page.locator('[data-action="'+application+'"]:enabled').count(),0,'expired receipt cannot enter application');
    assert.equal(await page.locator('[type="submit"][form="prototype-lead-form"]:enabled').count(),0,'expired application cannot submit');
    if(mode==='editing'){
     assert.doesNotMatch((await page.locator('.flight-option-price').allTextContents()).join('').replace(/\s/g,''),new RegExp(oldPrice),'expired selected pair removes its old verified whole-tour price');
     assert.doesNotMatch((await page.locator('#anex-flight-price-status,#andromeda-flight-price-status').allTextContents()).join(''),/подтверждена|Подтверждённая/,'expired flight screen revokes verified status');
     assert.equal(await page.locator('[name="anex-package-choice"]:enabled,[name="andromeda-outbound"]:enabled,[name="andromeda-return"]:enabled').count(),0,'expired flight inventory cannot select another pair');
     assert.deepEqual((await page.locator('.flight-option small').allTextContents()).filter(text=>text.includes('Доплата оператора')),reportedMarkup,'reported supplier markup remains informational, not silently removed or summed');
    }
    if(contacts){
     assert.equal(await page.evaluate(()=>document.querySelector('#prototype-lead-form')===window.__selectedSessionForm),true,'expiry keeps the same contact form');
     assert.equal(await page.evaluate(()=>document.activeElement===window.__selectedSessionPhone),true,'expiry preserves keyboard focus');
     const expiryViewportAfter=await sessionGeometry(page),body=expiryViewportAfter.body.box,phone=expiryViewportBefore.phone;
     // A taller truthful expiry footer can cover the focused phone. Preserve
     // scroll whenever it fits; otherwise allow only the necessary inner reveal.
     assert(Math.abs(body.top-expiryViewportBefore.body.box.top)<=1,'expiry keeps the contact header/body origin stable');
     let reveal=0;
     if(phone.top<body.top+8||phone.height>body.height-16)reveal=phone.top-body.top-8;
     else if(phone.bottom>body.bottom-8)reveal=phone.bottom-body.bottom+8;
     const expectedScroll=Math.max(0,Math.min(scroll+reveal,expiryViewportAfter.body.scrollHeight-expiryViewportAfter.body.clientHeight));
     fs.writeFileSync(path.join(evidence,`selected-session-expiry-viewport-${provider}-${mode}-${width}.json`),JSON.stringify({baselineScroll:scroll,before:expiryViewportBefore,after:expiryViewportAfter,settlement:expiryViewportSettlement,necessaryReveal:reveal,expectedScroll},null,2));
     if(!reveal)assert.equal(expiryViewportAfter.body.scrollTop,scroll,'expiry preserves internal scroll');
     else{assert(Math.abs(expiryViewportAfter.body.scrollTop-expectedScroll)<=1,'expiry permits only the necessary focused-phone reveal');assert(expiryViewportAfter.phone.top>=body.top+7&&expiryViewportAfter.phone.bottom<=body.bottom-7,'expired footer never covers the focused phone');}
     for(const [name,value] of Object.entries({name:'Тестовый турист',phone:'+7 999 123-45-67',comment:'Тестовый комментарий'}))assert.equal(await page.locator('[name="'+name+'"]').inputValue(),value);
     assert.equal(await page.locator('[name="consent"]').isChecked(),false,'expired price clears consent');
     assert.equal(await page.locator('#prototype-lead-form').getAttribute('data-checked'),null,'expired receipt clears successful rehearsal status');
    }
    assert.equal(calls(),before,'idle expiry and resume send no request');
    assert.equal(await page.locator('#modal').evaluate(el=>el.scrollWidth>el.clientWidth+1),false);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    const recovery=await page.locator('#modal-footer [data-action="all-offers"]').evaluate(el=>{const r=el.getBoundingClientRect();return{x:r.x,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,viewportWidth:innerWidth,viewportHeight:innerHeight};});
    assert(recovery.width>=44&&recovery.height>=44&&recovery.x>=-1&&recovery.right<=recovery.viewportWidth+1&&recovery.top>=0&&recovery.bottom<=recovery.viewportHeight+1,'expired recovery stays inside the viewport with a44px target');
    await page.screenshot({path:path.join(evidence,`selected-session-${provider}-${mode}-${width}.png`)});
    if(contacts){
     await page.locator('#modal-back').click();
     assert.equal(await page.locator('[data-action="'+application+'"]:enabled').count(),0,'Back cannot restore an expired application action');
    }
    const expiredRoute=await page.evaluate(key=>structuredClone(history.state?.[key]),historyKey);
    await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open&&!history.state?.['anytour.prototype.v18.ui.v1']&&history.scrollRestoration==='auto');
    await page.goForward();
    await page.waitForFunction(({route,provider})=>{const modal=document.querySelector('#modal'),current=history.state?.['anytour.prototype.v18.ui.v1'];if(!modal.open)return !current&&history.scrollRestoration==='auto';return current?.key===route.key&&current.type===(provider==='anex'?'anex-quote':'offer')&&/ист[её]к/.test(modal.textContent);},{route:expiredRoute,provider});
    expiryClock.afterForward=await page.evaluate(()=>Date.now());assert(expiryClock.afterForward>=receiptDeadline,'Forward keeps the same receipt expired in the test clock');
    assert.equal(await page.locator('[data-action="'+application+'"]:enabled').count(),0,'Forward does not restore expired price authority');
    assert.doesNotMatch((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),new RegExp(oldPrice),'Forward never restores the old verified total');
    assert.equal(calls(),before,'Back and Forward do not recalculate');
    fs.writeFileSync(path.join(evidence,`selected-session-clock-${provider}-${mode}-${width}.json`),JSON.stringify({provider,width,mode,expiryClock,expiredRoute,afterForward:await sessionGeometry(page),supplier_HTTP:0,real_leads:0},null,2));
   }
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   records.push({provider,width,mode,compiled:true,expiry_presentation:mode!=='other',same_hotel_return:mode==='return',independent_offer:mode==='other',root_200_reduced_height:width===390&&mode==='application',receiptNow,quoteTimes,supplier_HTTP:0,real_leads:0,physical_device:false});
  }catch(error){
   const geometry=await sessionGeometry(page).catch(diagnosticError=>({diagnosticError:diagnosticError.message}));
   fs.writeFileSync(path.join(evidence,`selected-session-failure-${provider}-${mode}-${width}.json`),JSON.stringify({provider,width,mode,error:error.stack,errors,forbidden,geometry,receiptNow,quoteTimes,receiptDeadline,expiryClock,compiled:true,physical_device:false},null,2)+'\n');
   console.error(`FAIL compiled selected session ${provider}/${mode}/${width}`,error.stack);
   await page.screenshot({path:path.join(evidence,`selected-session-failure-${provider}-${mode}-${width}.png`)}).catch(()=>{});
   throw error;
  }finally{await context.close();}
 };
 // Keep the existing full CI budget: at most four independent fixture contexts
 // share the compiled browser, with no overlapping source or transport state.
 const jobs=[...['anex','andromeda'].flatMap(provider=>[360,390,430,768,1280].map(width=>[provider,width,'application'])),...['anex','andromeda'].flatMap(provider=>[[provider,390,'verified'],[provider,390,'other'],[provider,390,'editing']]),['anex',390,'return']];
 const flightSession=async width=>{
  const errors=[],forbidden=[],context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  try{
   // A controllable visual viewport models keyboard contraction and Safari pan;
   // it does not create an OS keyboard or claim physical-device acceptance.
   await page.addInitScript(()=>{const viewport=new EventTarget();viewport.height=900;viewport.offsetTop=0;Object.defineProperty(window,'visualViewport',{configurable:true,value:viewport});window.__pickerViewport=viewport;});
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}const u=new URL(route.request().url());if(u.origin===origin&&u.pathname.startsWith(base)&&!u.pathname.includes('/data/')){if(u.pathname===base+'visual-search/index.html'){const response=await route.fetch();await route.fulfill({response,contentType:'text/html; charset=utf-8'});}else await route.continue();}else{forbidden.push(u.pathname);await route.abort();}});
   // This existing CI server renders PHP without forwarding query parameters.
   // Use the same compiled offline entry, with its explicit fictional scenario.
   // Its bytes stay exact; the server omits HTML MIME for static files, so
   // normalize that one document header instead of altering the shared server.
   await page.goto(origin+base+'visual-search/index.html?scenario=flights&searched=1');await page.locator('.hotel-card [data-action="offer"]').first().click();await page.locator('[data-action="start-tour-flights"]').click();await page.locator('#flight-total').waitFor();
   const pair=()=>page.locator('[name="flight-pair"]:checked').inputValue(),read=()=>page.evaluate(key=>structuredClone(history.state[key]),historyKey);
   assert.equal(await pair(),'0');await page.locator('.flight-filter-panel>summary').click();await page.locator('[data-flight-query]').fill('no-such-flight');assert.equal(await pair(),'0');await page.locator('.flight-filter-state button').click();assert.equal(await page.locator('.flight-filter-panel>summary').evaluate(el=>el===document.activeElement),true,'Reset focuses a remaining visible target');
   await page.locator('.flight-time-filters>summary').click();await page.locator('[data-flight-sort]').selectOption('original');await page.locator('[data-flight-load-more]').click();await page.locator('[name="flight-pair"][value="3"]').check();await page.locator('[data-flight-filter="direct"]').check();
   await page.locator('[data-flight-index="3"] details>summary').click();await page.locator('[data-flight-query]').focus();await page.locator('#modal-body').evaluate(el=>el.scrollTop=123);await page.waitForTimeout(30);
   // Native browser Back consumes the nested step. The latest scroll/focus
   // must be captured even while history writing is deliberately suppressed.
   await page.evaluate(()=>history.back());await page.locator('[data-action="choose-flight"]').waitFor();await page.locator('[data-action="choose-flight"]').click();await page.locator('#flight-total').waitFor();
   let retained=await read();assert.equal(await pair(),'0','Cancel does not apply draft3');for(const [key,value]of Object.entries({direct:true,sort:'original',panel:true,timePanel:true,limit:width<=760?4:6}))assert.equal(retained.view[key],value);assert.deepEqual(retained.view.expanded,[3]);assert.equal(await page.locator('#modal-body').evaluate(el=>el.scrollTop),123,'native Back retains internal scroll');assert.equal(await page.locator('[data-flight-query]').evaluate(el=>el===document.activeElement),true,'native Back retains input focus');
   await page.screenshot({path:path.join(evidence,'flight-session-retained-'+width+'.png')});
   // Read the decision at the same place a tourist confirms the new pair.
   await page.locator('[name="flight-pair"][value="1"]').check();
   const decision=page.locator('#modal-footer');
   const summary=(await decision.innerText()).replace(/\s+/g,' ');
   assert.match(summary,/1 300/,'difference is relative to the applied pair');
   assert.match(summary,/20 кг/,'checked baggage is visible at confirmation');
   assert.match(summary,/Шереметьево \(SVO\)/,'outbound airport belongs to the draft pair');
   assert.match(summary,/06:05/,'outbound time belongs to the same pair');
   assert.equal(await decision.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
   if(width===430)await page.screenshot({path:path.join(evidence,'flight-decision-430.png')});
   await page.locator('[name="flight-pair"][value="3"]').check();const total=await page.locator('#flight-total').textContent();await page.locator('[data-action="apply-flight"]').click();await page.locator('[data-action="confirm-tour"]').click();await page.locator('#prototype-lead-form').waitFor();assert((await page.locator('#modal-footer').textContent()).includes(total),'application uses the exact pair whole-tour amount');await page.locator('#modal-back').click();await page.locator('[data-action="choose-flight"]').click();assert.equal(await pair(),'3','Apply preserves exact pair3');retained=await read();assert.equal(retained.view.direct,true);assert.deepEqual(retained.view.expanded,[3]);
   await page.locator('[data-flight-filter="direct"]').uncheck();while(await page.locator('[data-flight-load-more]').isVisible())await page.locator('[data-flight-load-more]').click();await page.locator('[name="flight-pair"][value="23"]').check();assert.equal(await page.locator('#flight-total').textContent(),'Цена уточняется');assert.equal(await page.locator('[data-action="apply-flight"]').isDisabled(),false);assert.equal(await page.locator('[data-action="apply-flight"]').textContent(),'Оставить рейс менеджеру','unknown draft permits explicit manager handoff, never a priced pair');
   await page.locator('#modal-back').click();await page.locator('[data-action="choose-flight"]').click();assert.equal(await pair(),'3','unknown draft cannot replace applied pair');await page.locator('[name="flight-pair"][value="23"]').check();
   const saved=await read();await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(key=>!document.querySelector('#modal').open&&!history.state?.[key],historyKey);await page.evaluate(()=>history.forward());await page.locator('#flight-total').waitFor();assert.equal(await pair(),'23');assert.equal(await page.locator('[data-action="apply-flight"]').isDisabled(),false);assert.equal(await page.locator('[data-action="apply-flight"]').textContent(),'Оставить рейс менеджеру','unknown draft permits explicit manager handoff, never a priced pair');assert.deepEqual((await read()).view,saved.view,'Forward restores presentation/draft, not price authority');
   assert.equal(await page.locator('#modal').evaluate(el=>el.scrollWidth>el.clientWidth+1),false);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
   const bounds=await page.locator('#modal-footer [data-action="apply-flight"]').evaluate(el=>{const r=el.getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,vw:innerWidth,vh:innerHeight};});assert(bounds.width>=44&&bounds.height>=44&&bounds.left>=-1&&bounds.right<=bounds.vw+1&&bounds.top>=0&&bounds.bottom<=bounds.vh+1,'confirmation target remains inside viewport');
   await page.screenshot({path:path.join(evidence,'flight-session-unknown-'+width+'.png')});assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   if(width===390)await page.evaluate(()=>document.documentElement.style.fontSize='200%');
   const viewportChecks=[],keyboard=(height,top=0,event='resize')=>page.evaluate(({height,top,event})=>{Object.assign(window.__pickerViewport,{height,offsetTop:top});window.__pickerViewport.dispatchEvent(new Event(event));},{height,top,event});
   const geometry=async(input,action,type)=>{
    const box=await page.evaluate(({input,action})=>{const m=document.querySelector('#modal'),field=m.querySelector(input),button=m.querySelector(action),v=window.__pickerViewport,r=field.getBoundingClientRect(),b=button.getBoundingClientRect(),summary=m.querySelector('.meal-result-summary'),summaryBox=summary?.getBoundingClientRect(),textRects=summary?[...summary.children].flatMap(node=>{const range=document.createRange();range.selectNodeContents(node);return[...range.getClientRects()];}):[];const separate=x=>x.bottom<=b.top+1||x.top>=b.bottom-1||x.right<=b.left+1||x.left>=b.right-1;return{mealSummaryReadable:!summary||summaryBox.width>=100&&textRects.every(separate),bounded:m.classList.contains('viewport-keyboard'),inputVisible:r.top>=v.offsetTop-1&&r.bottom<=v.offsetTop+v.height+1,buttonVisible:b.top>=v.offsetTop-1&&b.bottom<=v.offsetTop+v.height+1,buttonHit:document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)===button,width:b.width,height:b.height,focused:document.activeElement===field,overflow:m.scrollWidth>m.clientWidth+1||document.documentElement.scrollWidth>innerWidth+1};},{input,action});
    assert.equal(box.bounded,width<=760,type+' uses the contracted viewport only on mobile');assert.equal(box.overflow,false);assert.equal(box.mealSummaryReadable,true,type+' selection summary is readable and never covered by confirmation');assert.equal(box.focused,true,type+' keeps the original focused input');assert(box.width>=44&&box.height>=44,type+' confirmation remains a touch target');if(width<=760){assert.equal(box.inputVisible,true,type+' input is above the keyboard');assert.equal(box.buttonVisible,true,type+' confirmation is above the keyboard');assert.equal(box.buttonHit,true,type+' confirmation is not covered');}viewportChecks.push({type,...box});
   };
   await page.locator('[data-flight-query]').fill('Авиакомпания');await keyboard(420);await geometry('[data-flight-query]','[data-action="apply-flight"]','flights');assert.equal(await pair(),'23');assert.equal(await page.locator('[data-action="apply-flight"]').isDisabled(),false);assert.equal(await page.locator('[data-action="apply-flight"]').textContent(),'Оставить рейс менеджеру','unknown draft permits explicit manager handoff, never a priced pair');assert.equal(await page.locator('#flight-total').textContent(),'Цена уточняется');await page.screenshot({path:path.join(evidence,'picker-keyboard-flights-'+width+'.png')});
   const internalScroll=await page.locator('#modal-body').evaluate(el=>el.scrollTop);await keyboard(420,64,'scroll');await geometry('[data-flight-query]','[data-action="apply-flight"]','flights-pan');assert.equal(await page.locator('#modal-body').evaluate(el=>el.scrollTop),internalScroll,'pan does not reset internal scroll');assert.equal(await page.locator('[data-flight-query]').inputValue(),'Авиакомпания');await page.screenshot({path:path.join(evidence,'picker-keyboard-pan-'+width+'.png')});
   await keyboard(900);assert.equal(await page.locator('#modal').evaluate(el=>el.classList.contains('viewport-keyboard')||el.style.getPropertyValue('--modal-viewport-height')!==''),false);assert.equal(await page.locator('[data-flight-query]').evaluate(el=>el===document.activeElement),true);assert.equal(await pair(),'23');assert.equal(await page.locator('[data-action="apply-flight"]').isDisabled(),false);assert.equal(await page.locator('[data-action="apply-flight"]').textContent(),'Оставить рейс менеджеру','unknown draft permits explicit manager handoff, never a priced pair');await page.screenshot({path:path.join(evidence,'picker-keyboard-closed-'+width+'.png')});
   const close=async()=>{await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(key=>!document.querySelector('#modal').open&&!history.state?.[key],historyKey);await keyboard(900);assert.equal(await page.locator('#modal').evaluate(el=>el.classList.contains('viewport-keyboard')),false);};await close();
   // The searched fixture has the approved form collapsed. Enter its existing
   // edit flow before operating fields; hidden controls are not user actions.
   await page.waitForFunction(()=>history.scrollRestoration==='auto');await page.locator(width<=760?'#compact-search .secondary[data-action="top"]':'#applied-search [data-action="edit-search"]').click();assert.equal(await page.locator('#search-form').isVisible(),true,'the existing edit action exposes the full form');
   assert.equal(await page.locator('#quick-budget').isVisible(),true,'budget is directly available in the visible search editor');
   const mealBefore=await page.locator('#quick-meal').textContent(),budgetBefore=await page.locator('#quick-budget').textContent();await page.locator('#quick-meal').click();await page.locator('#meal-query').fill('no-such-meal');await keyboard(420,64);await geometry('#meal-query','[data-action="apply-meals"]','meals');assert.equal(await page.locator('#meal-no-match').isVisible(),true);await page.screenshot({path:path.join(evidence,'picker-keyboard-meals-'+width+'.png')});await close();assert.equal(await page.locator('#quick-meal').textContent(),mealBefore,'meal query/Cancel does not change applied selection');
   await page.locator('#quick-budget').click();await page.locator('#budget-min').fill('-1');await keyboard(420);await geometry('#budget-min','[data-action="apply-budget"]','budget-invalid');assert.equal(await page.locator('[data-action="apply-budget"]').isDisabled(),true);await keyboard(900);assert.equal(await page.locator('#budget-min').inputValue(),'-1');assert.equal(await page.locator('#budget-min').evaluate(el=>el===document.activeElement),true);await close();assert.equal(await page.locator('#quick-budget').textContent(),budgetBefore,'invalid budget/Cancel preserves the form');
   assert.equal(await page.locator('.form-all-filters').count(),0,'the retired duplicate form route is absent; the direct budget viewport path remains covered above');
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   records.push({provider:'fixture',width,mode:'flight-session',compiled:true,native_history:true,reset_focus:true,exact_draft_apply_cancel:true,unknown_priced_apply_forbidden:true,unknown_explicit_manager_handoff:true,retained_refinements:true,keyboard_model_open_pan_close:true,root_200_keyboard:width===390,viewportChecks,meal_budget_cancel:true,supplier_HTTP:0,real_leads:0,physical_device:false});
  }catch(error){
   fs.writeFileSync(path.join(evidence,'flight-session-failure-'+width+'.json'),JSON.stringify({width,error:error.stack,errors,forbidden,compiled:true,physical_device:false},null,2)+'\n');
   console.error('FAIL compiled flight session at'+width,error.stack);await page.screenshot({path:path.join(evidence,'flight-session-failure-'+width+'.png')}).catch(()=>{});throw error;
  }finally{await context.close();}
 };
 // Fill a freed slot immediately instead of waiting for the slowest case in
 // each batch. Every case retains its own context/transport and evidence path.
 // Keep all22 cases and the existing four-context limit and job timeout.
 const tasks=[...jobs.map(args=>()=>scenario(...args)),...[360,390,430,768,1280].map(width=>()=>flightSession(width))],failures=[];let next=0;
 await Promise.all(Array.from({length:4},async()=>{for(;;){const task=tasks[next++];if(!task)return;try{await task();}catch(error){failures.push(error);}}}));
 if(failures.length)throw new AggregateError(failures,'Compiled selected-session acceptance failed');
 await require('./search3-visual-whole-journey.cjs')({browser,origin,base,evidence});
 const receipt={published:false,live_data:false,engine:'Chromium',physical_device:false,duration_ms:Date.now()-started,records};
 fs.writeFileSync(path.join(evidence,'selected-session.json'),JSON.stringify(receipt,null,2)+'\n');
 console.log('PASS compiled selected session',JSON.stringify({cases:records.length,duration_ms:receipt.duration_ms,expiry_at_five_widths:true,retained_contact_focus:true,same_hotel_scope_return:true,supplier_HTTP:0,real_leads:0}));return receipt;
};
