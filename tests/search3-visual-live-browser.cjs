'use strict';
// CI browser acceptance. Every data request is intercepted with fictional fixtures.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const {tmpdir}=require('node:os');
const {emitFirstOpenFile}=require('./search3-visual-first-open.cjs');
const retainLosslessPngEvidence=require('../scripts/ci/search3_visual_evidence_retention.cjs');
const {fixture:createFixture,trip,hotelCatalogue,day,back,canonicalLogoFixture}=require('./search3-visual-live-fixture.cjs');
// Telephone journeys retain their supplier-only request ledger. The dedicated
// messenger browser case separately proves successful freeze/CREATE/navigation.
const fixture=(...args)=>{
 const transport=createFixture(...args),handoffPreparation=[];
 return {...transport,handoffPreparation,json:async(url,options={})=>{
  const parsed=new URL(url),body=options.body?JSON.parse(options.body):{},action=parsed.searchParams.get('action')||body.action;
  if(String(action).startsWith('handoff_')){
   assert.equal(parsed.pathname,'/_preview/search3-anex-candidate/api-anex-search3-preview.php');assert.equal(action,'handoff_token','telephone journeys never CREATE or freeze a bot handoff');assert.equal(options.body||'', '');
   handoffPreparation.push(action);return {ok:false,error:'signer_unavailable'};
  }
  return transport.json(url,options);
 }};
};
// The approved NEXT entry offers bots first for an eligible exact ANEX receipt.
// Existing telephone-path checks choose that optional method before checking the form.
const chooseTelephoneIfOffered=async page=>{
 await page.locator('#modal[open] #prototype-lead-form').waitFor({state:'attached'});
 const phone=page.locator('[data-action="messenger-phone"]');
 if(await phone.count()){
  assert.equal(await phone.isVisible(),true,'optional telephone action is available');
  assert.equal(await page.locator('#prototype-lead-form').isVisible(),false,'telephone is not mandatory before choosing a method');
  // The telephone fixture returns signer_unavailable. Wait for that response
  // before checking the fallback so the initial preparation state cannot pass.
  await page.locator('#messenger-methods.phone-alternative').waitFor();
  assert.equal(await phone.innerText(),'Оставить номер');
  assert.match(await page.locator('#messenger-status').textContent(),/телефону/);
  for(const platform of ['telegram','max']){
   const bot=page.locator(`[data-action="messenger-open"][data-platform="${platform}"]`);
   assert.equal(await bot.isDisabled(),true);assert.equal(await bot.isVisible(),false);
  }
  await phone.click();
 }
};
const mobileCardPriceLayout=async(page,width,evidence)=>{
 const card=page.locator('.hotel-card').first();
 assert(await card.locator('.hotel-image-button').isEnabled(),'the single hotel photo still opens the gallery at '+width);
 assert.equal(await card.locator('.card-photo-arrow:visible,.photo-count:visible,.card-thumb:visible').count(),0,'one photo has no duplicate card controls at '+width);
 if(width!==390)return;
 const amount=card.locator('.starting-price strong'),original=await amount.textContent(),wasWide=await card.locator('.hotel-price').evaluate(el=>el.classList.contains('price-wide'));
 try{
  await amount.evaluate(el=>{el.textContent='1\u00a0035\u00a0282 ₽';});
  await card.locator('.hotel-price').evaluate(el=>el.classList.add('price-wide'));
  for(const mobileWidth of [360,390,430]){
   await page.setViewportSize({width:mobileWidth,height:900});
   const boxes=await card.evaluate(el=>{
    const panel=el.querySelector('.hotel-price'),rect=node=>{const b=node.getBoundingClientRect();return{x:b.x,y:b.y,right:b.right,bottom:b.bottom,width:b.width,height:b.height};};
    return{card:rect(el),photo:rect(el.querySelector('.hotel-image-wrap')),identity:rect(el.querySelector('.hotel-info-top')),arrows:[...el.querySelectorAll('.card-photo-arrow')].map(rect),panel:rect(panel),price:rect(panel.querySelector('.starting-price strong')),total:rect(panel.querySelector('.starting-price')),status:rect(panel.querySelector('.fuel-note')),action:rect(panel.querySelector('.primary')),nowrap:getComputedStyle(panel.querySelector('.starting-price strong')).whiteSpace};
   });
   assert.equal(boxes.nowrap,'nowrap');
   assert(boxes.price.x>=boxes.panel.x&&boxes.price.right<=boxes.panel.right,'whole seven-digit price fits at '+mobileWidth);
   assert(boxes.status.y>=boxes.total.bottom-1&&boxes.action.y>=boxes.status.bottom-1,'approved wide-price status sits between the complete amount and full-row action at '+mobileWidth);
   assert(boxes.action.x>=boxes.total.right-1||boxes.action.y>=boxes.total.bottom-1,'price and action never overlap at '+mobileWidth);
   assert(boxes.action.x>=boxes.panel.x&&boxes.action.right<=boxes.panel.right&&boxes.action.height>=48,'price action stays inside the card with a 48px target at '+mobileWidth);
   assert(boxes.photo.width>boxes.card.width*.9&&boxes.photo.height>=150,'hotel photo spans the mobile card at '+mobileWidth);
   assert(boxes.identity.y>=boxes.photo.bottom-1,'approved Site185 places the large photo before hotel identity at '+mobileWidth);
   assert.equal(boxes.arrows.length,0,'a one-photo card has no next or previous action at '+mobileWidth);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await card.screenshot({path:path.join(evidence,'card-price-'+mobileWidth+'.png')});
   fs.writeFileSync(path.join(evidence,'card-price-'+mobileWidth+'.json'),JSON.stringify(boxes,null,2));
  }
 }finally{await amount.evaluate((el,text)=>{el.textContent=text;},original);await card.locator('.hotel-price').evaluate((el,wide)=>el.classList.toggle('price-wide',wide),wasWide);await page.setViewportSize({width,height:900});}
 assert.equal(await amount.textContent(),original,'layout stress restores the fictional fixture price');
};
const openResultFilters=async(page,width)=>{
 if(width<=1100){await page.locator('[data-action="filters"]:visible').first().click();return;}
 const panel=page.locator('#filter-panel');
 assert(await panel.isVisible(),'desktop result filters are already visible in the sidebar');
 assert.equal(await page.locator('[data-action="filters"]:visible').count(),0,'desktop sidebar needs no duplicate drawer trigger');
 await panel.scrollIntoViewIfNeeded();
};
const editResultSearch=async(page,width)=>{
 // Closing a modal restores browser history and page scroll on later frames.
 // Use the persistent layout control after the passive return has finished.
 await page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');
 await page.locator(width<=760?'#compact-search .secondary[data-action="top"]':'#applied-search [data-action="edit-search"]').click();
 assert(await page.locator('#search-form').isVisible(),'the approved edit action opens the complete form at '+width);
};
const localCivilDateJourney=async(browser,origin,base,evidence)=>{
 const records=[],instant=Date.parse('2026-10-18T22:30:00Z');
 for(const [width,height] of [[390,900],[520,320],[568,320],[1280,900]]){
  const landscape=height===320;
  const transport=fixture(),errors=[],forbidden=[],context=await browser.newContext({viewport:{width,height},hasTouch:landscape,timezoneId:'Europe/Kaliningrad'}),page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  try{
   await page.addInitScript(instant=>{const NativeDate=Date;window.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[instant]));}static now(){return instant;}};},instant);
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}const request=route.request(),url=new URL(request.url());if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}try{const value=await transport.json(request.url(),{body:request.postData()});await route.fulfill({contentType:'application/json',body:JSON.stringify(value)});}catch(error){forbidden.push(error.message);await route.abort();}});
   await page.goto(origin+base+'visual-search/');await page.locator('.search-submit:not(:disabled)').waitFor();
   const initial=await page.evaluate(()=>({from:window.AnyTourPrototypeData.initialSearch.from,to:window.AnyTourPrototypeData.initialSearch.to,localDay:new Date().getDate(),localHour:new Date().getHours()}));assert.deepEqual(initial,{from:'2026-11-02',to:'2026-11-08',localDay:19,localHour:0});
   const label=await page.locator('#dates-label').textContent(),url=page.url();assert.match(label,/2–8 ноября/);
   assert.equal(await page.locator('#results.results-pristine .results-heading').isVisible(),false,'one initial instruction remains instead of repeating the search prompt');
   const routeLabels=await page.locator('#departure-button .field-label,#country .field-label').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().top));
   assert.equal(routeLabels.length,2);
   assert(Math.abs(routeLabels[0]-routeLabels[1])<=1,'both route labels stay level when the destination has a second line');
   if(width===390){
    assert(await page.locator('#quick-stars [data-value="4"]').isVisible());
    assert(await page.locator('#quick-meal').isVisible());
    assert(await page.locator('#quick-budget').isVisible(),'secondary budget is directly available');
    assert.equal(await page.locator('.search-primary #quick-budget').count(),0,'budget stays outside the primary trip controls');
    const originBox=await page.locator('#departure-button').boundingBox(),destinationBox=await page.locator('#country').boundingBox();
    assert(Math.abs(originBox.y-destinationBox.y)<=1&&destinationBox.x>=originBox.x+originBox.width,'mobile route shares one row');
   }
   if(width===1280){
    const boxes=await page.evaluate(()=>{const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return{top:r.top,bottom:r.bottom,right:r.right,left:r.left,height:r.height};};return{submit:rect('#search-form .search-submit'),meal:rect('#quick-meal'),budget:rect('#quick-budget')};});
    assert(boxes.submit.top>=boxes.meal.top-1&&boxes.submit.bottom<=boxes.meal.bottom+1,'desktop Find stays beside the preference controls instead of taking another row');
    assert(boxes.submit.left>=boxes.budget.right-1&&boxes.submit.height>=48,'desktop Find retains a large, separate target');
   }
   await page.screenshot({path:path.join(evidence,`local-civil-date-form-${width}.png`)});
   await page.locator('#search-form [data-action="dates"]').click();await page.locator('#date-calendar').waitFor();if(width>760)await page.locator('[data-action="month-prev"]').click();
   const previous=page.locator('#date-calendar [data-date="2026-10-19"]'),minimum=page.locator('#date-calendar [data-date="2026-10-20"]');assert.equal(await previous.isDisabled(),true,'the local current day remains outside the tomorrow-based calendar');assert.equal(await minimum.isEnabled(),true,'the local next day is the first available departure');
   if(!landscape)await minimum.scrollIntoViewIfNeeded();
   assert.match(await page.locator('.date-source').innerText(),/Цены из прошлых поисков · уточняются/,'saved calendar prices are explicitly distinguished from a current calculation');
   assert.equal(await page.locator('#modal').evaluate(el=>el.scrollWidth>el.clientWidth+1),false);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:path.join(evidence,`local-civil-date-calendar-${width}.png`)});
   const tapRange=async()=>{
    const day=value=>page.locator('#date-calendar [data-date="2026-11-'+value+'"]');
    const reachable=await day('03').evaluate(el=>{
     const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
     return r.width>=44&&r.height>=44&&el.contains(hit);
    });
    assert(reachable,'the short landscape calendar exposes November 3 without scrolling through a pinned header');
    await day('03').tap();await day('05').tap();
    assert.match(await page.locator('[data-action="apply-dates"]').textContent(),/3–5 ноября/);
   };
   if(landscape)await tapRange();
   await page.locator('[data-action="close-modal"]').click();assert.equal(await page.locator('#dates-label').textContent(),label);assert.equal(page.url(),url,'inspecting/cancelling the calendar preserves the current URL');
   if(landscape){
    await page.waitForFunction(()=>history.scrollRestoration==='auto');
    await page.locator('#search-form [data-action="dates"]').tap();await tapRange();
    await page.locator('[data-action="apply-dates"]').tap();
    assert.match(await page.locator('#dates-label').textContent(),/3–5 ноября/);
   }
   const operations=transport.calls.filter(call=>/^(search(?:_.*)?|continue|tour|flights|quote(?:_.*)?|offer|lead(?:_.*)?)$/.test(call.action)||/api-anex-|api-andromeda-|quote|lead/.test(call.url));assert.deepEqual(operations,[],'default dates/calendar never submit a supplier search, quote, offer or lead operation');assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);records.push({width,height,timezone:'Europe/Kaliningrad',instant:'2026-10-18T22:30:00Z',initial,minimum:'2026-10-20',calendar_cancel_preserved:true,search_submits:0,quote_calls:0,supplier_HTTP:0,real_leads:0,physicalSafari:false});
  }finally{await context.close();}
 }
 fs.writeFileSync(path.join(evidence,'local-civil-date.json'),JSON.stringify({records,fictional_catalogues:true,supplier_HTTP:0,real_leads:0},null,2));console.log('PASS compiled local civil dates: midnight Kaliningrad390/1280 defaults, tomorrow boundary, landscape520/568x320 tap range, Cancel and Apply; no search submit/quote');
};
const resultFilterViewportJourney=async(browser,origin,base,evidence)=>{
 const transport=fixture(),errors=[],forbidden=[],context=await browser.newContext({viewport:{width:390,height:900}}),page=await context.newPage(),records=[];transport.state.wideFacets=true;page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
 try{
   await page.addInitScript(()=>{const v=new EventTarget();v.height=innerHeight;v.offsetTop=0;v.scale=1;Object.defineProperty(window,'visualViewport',{value:v,configurable:true});window.__filterViewport=v;});
  await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}const req=route.request(),u=new URL(req.url());if(u.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}if(u.origin===origin&&u.pathname.startsWith(base)&&!u.pathname.includes('/data/')){await route.continue();return;}try{const value=await transport.json(req.url(),{body:req.postData()});await route.fulfill({status:value.ok===false?502:200,contentType:'application/json',body:JSON.stringify(value)});}catch(e){forbidden.push(e.message);await route.abort();}});
  await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));await page.locator('.search-submit:not(:disabled)').waitFor();await page.locator('.search-submit').click();await page.waitForFunction(()=>{const status=document.querySelector('#search-status');return document.querySelector('.hotel-card')&&document.querySelector('#search-form').hidden&&(status.hidden||!status.querySelector('[data-action="stop-search"]'));});
  const starts=()=>transport.calls.filter(c=>c.action==='search_start').length,baselineStarts=starts(),baselineURL=page.url(),cards=()=>page.locator('.hotel-card').evaluateAll(rows=>rows.map(el=>el.id)),baselineCards=await cards();
   const viewport=async(height,offsetTop=0,event='resize',scale=1)=>page.evaluate(({height,offsetTop,event,scale})=>{Object.assign(window.__filterViewport,{height,offsetTop,scale});window.__filterViewport.dispatchEvent(new Event(event));},{height,offsetTop,event,scale});
  const closed=()=>page.waitForFunction(()=>!document.querySelector('#filter-panel').classList.contains('open')&&history.scrollRestoration==='auto');
  for(const width of [360,390,430,768,1280]){
   await viewport(900);await page.setViewportSize({width,height:900});await openResultFilters(page,width);const panel=page.locator('#filter-panel'),minimum=page.locator('#min-price'),maximum=page.locator('#max-price'),beforeMin=await minimum.inputValue(),beforeMax=await maximum.inputValue();
   const geometry=async label=>{const b=await panel.evaluate(el=>{const rect=n=>{const b=n.getBoundingClientRect();return{top:b.top,bottom:b.bottom,left:b.left,right:b.right,width:b.width,height:b.height};},active=document.activeElement,footer=el.querySelector('.mobile-filter-footer'),apply=el.querySelector('#apply-filters'),v=window.__filterViewport;return{panel:rect(el),header:rect(el.querySelector('.filter-top')),footer:rect(footer),apply:rect(apply),input:rect(active),hit:document.elementFromPoint(apply.getBoundingClientRect().x+apply.offsetWidth/2,apply.getBoundingClientRect().y+apply.offsetHeight/2)?.closest('#apply-filters')===apply,bounded:el.classList.contains('viewport-keyboard'),focus:active.id,caret:[active.selectionStart,active.selectionEnd],text:active.value,scroll:el.scrollTop,viewport:{height:v.height,top:v.offsetTop},overflow:el.scrollWidth>el.clientWidth+1||document.documentElement.scrollWidth>innerWidth};});assert.equal(b.overflow,false);assert.equal(b.bounded,width<=1100);if(width<=1100){assert(b.panel.top>=b.viewport.top&&b.panel.bottom<=b.viewport.top+b.viewport.height,'drawer lies in visible viewport at '+width);assert(b.footer.bottom<=b.viewport.top+b.viewport.height&&b.apply.height>=44&&b.hit,'confirmation is reachable above simulated keyboard');assert(b.input.top>=b.header.bottom-1&&b.input.bottom<=b.footer.top+1,'focused budget is clear of fixed header/footer');}await page.screenshot({path:path.join(evidence,`filter-keyboard-${label}-${width}.png`)});return b;};
   await minimum.fill('12345');await minimum.evaluate(el=>{el.focus({preventScroll:true});el.setSelectionRange(1,3);});await viewport(420,25);if(width<=1100)await page.locator('.mobile-filter-footer').evaluate(el=>el.style.paddingBottom='34px');await viewport(420,25);const open=await geometry('budget');assert.equal(open.focus,'min-price');assert.deepEqual(open.caret,[1,3]);assert.equal(open.text,'12345');
    const pinch=[];if(width===390){for(const scale of [1.25,2]){await viewport(420,25,'resize',scale);const state=await panel.evaluate(el=>({bounded:el.classList.contains('viewport-keyboard'),position:['top','bottom','height'].map(name=>el.style.getPropertyValue('--filter-viewport-'+name)),scroll:el.scrollTop,focus:document.activeElement.id,text:document.activeElement.value,caret:[document.activeElement.selectionStart,document.activeElement.selectionEnd]}));assert.equal(state.bounded,false,'modeled pinch is not a drawer keyboard');assert.deepEqual(state.position,['','',''],'modeled pinch clears drawer/footer keyboard positioning');assert.equal(state.scroll,open.scroll);assert.equal(state.focus,'min-price');assert.equal(state.text,'12345');assert.deepEqual(state.caret,[1,3]);pinch.push({scale,...state});if(scale===1.25)await page.screenshot({path:path.join(evidence,'filter-pinch-excluded-390.png')});}await viewport(420,25);const restored=await geometry('after-pinch');assert.equal(restored.scroll,open.scroll);assert.equal(restored.focus,'min-price');assert.deepEqual(restored.caret,[1,3]);assert.equal(restored.text,'12345');}
    await viewport(420,35,'scroll');const pan=await geometry('pan');assert.equal(pan.scroll,open.scroll);assert.equal(pan.focus,'min-price');assert.deepEqual(pan.caret,[1,3]);assert.equal(pan.text,'12345');
   await maximum.fill('999999');await maximum.evaluate(el=>{el.focus({preventScroll:true});el.setSelectionRange(2,5);});if(width<=1100)await panel.evaluate(el=>el.scrollTop=el.scrollHeight);await viewport(420,35);const revealed=await geometry('reveal');assert.equal(revealed.focus,'max-price');assert.deepEqual(revealed.caret,[2,5]);assert.equal(revealed.text,'999999');
   if(width<=1100){assert.equal(page.url(),baselineURL,'drawer budget remains draft');await page.keyboard.press('Escape');await closed();assert.equal(await minimum.inputValue(),beforeMin);assert.equal(await maximum.inputValue(),beforeMax);await viewport(420,25,'scroll');assert.equal(await panel.evaluate(el=>el.classList.contains('viewport-keyboard')),false,'closed drawer ignores late viewport events');await openResultFilters(page,width);assert.equal(await panel.evaluate(el=>el.classList.contains('viewport-keyboard')),true,'reopen binds an already reduced viewport');await minimum.fill('12345');await maximum.fill('999999');await page.locator('#apply-filters').click();await closed();assert.equal(await minimum.inputValue(),'12345');assert.equal(await maximum.inputValue(),'999999');await openResultFilters(page,width);}
   await minimum.fill(beforeMin);await maximum.fill(beforeMax);if(width<=1100){await page.locator('#apply-filters').click();await closed();}assert.equal(page.url(),baselineURL);assert.deepEqual(await cards(),baselineCards);assert.equal(starts(),baselineStarts,'budget draft/Cancel/Apply remain supplier-free');
   await viewport(900);await openResultFilters(page,width);if(width<=1100)await page.locator('.filter-operator-group>.filter-section-toggle').click();const query=page.locator('[data-facet-search="operators"]');await query.fill('Тестовый');await query.evaluate(el=>{el.focus({preventScroll:true});el.setSelectionRange(1,5);});await viewport(420,25);const operator=await query.evaluate(el=>{const p=el.closest('#filter-panel'),r=el.getBoundingClientRect(),h=p.querySelector('.filter-top').getBoundingClientRect(),b=p.getBoundingClientRect();return{top:r.top,bottom:r.bottom,headerBottom:h.bottom,panelBottom:b.bottom,focus:document.activeElement===el,text:el.value,caret:[el.selectionStart,el.selectionEnd]};});assert(operator.focus);assert.deepEqual(operator.caret,[1,5]);assert.equal(operator.text,'Тестовый');if(width<=1100){assert(operator.top>=operator.headerBottom-1&&operator.bottom<=operator.panelBottom+1);assert.equal(await page.locator('#apply-filters').isVisible(),false);await page.screenshot({path:path.join(evidence,`filter-keyboard-operator-${width}.png`)});await page.locator('#filter-detail-back').click();assert.equal(await page.locator('#apply-filters').isVisible(),true);await page.keyboard.press('Escape');await closed();await openResultFilters(page,width);await page.locator('.filter-operator-group>.filter-section-toggle').click();assert.equal(await query.inputValue(),'','Cancel discards only the transient operator query');await page.keyboard.press('Escape');await page.keyboard.press('Escape');await closed();}else{await page.screenshot({path:path.join(evidence,`filter-keyboard-operator-${width}.png`)});await query.fill('');}
    await viewport(900);await page.locator('.mobile-filter-footer').evaluate(el=>el.style.paddingBottom='');assert.equal(await panel.evaluate(el=>el.style.getPropertyValue('--filter-viewport-height')),'');assert.equal(page.url(),baselineURL);assert.deepEqual(await cards(),baselineCards);assert.equal(starts(),baselineStarts);records.push({width,open,pan,revealed,operator,pinch,pinch_simulated:width===390,draft_cancel_apply:true,keyboard_dismissal_and_late:true,desktop_sidebar_unchanged:width===1280,physicalSafari:false,safe_area_simulated:width<=1100,supplier_HTTP:0,real_leads:0});
  }
  assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);fs.writeFileSync(path.join(evidence,'filter-keyboard.json'),JSON.stringify({records,one_explicit_fictional_search:baselineStarts,supplier_HTTP:0,real_leads:0,physicalSafari:false},null,2));console.log('PASS compiled result filter viewport: five widths, budget/facet focus-caret, fixed confirmation, internal reveal, draftCancel/Apply/reopen/late/desktop; supplier HTTP0');
 }finally{await context.close();}
};
const chosenDepartureContext=async(page,width,transport,evidence)=>{
 if(width!==390)return;
 // classList.remove during responsive price layout can retain a trailing space;
 // compare all card markup with only insignificant class whitespace normalized.
 const cards=()=>page.locator('#cards').evaluate(el=>{const copy=el.cloneNode(true);for(const node of copy.querySelectorAll('[class]'))node.setAttribute('class',node.getAttribute('class').trim().replace(/\s+/g,' '));return copy.innerHTML;});
 const starts=transport.calls.filter(c=>c.action==='search_start').length,originalURL=page.url(),originalCards=await cards();
 const day=trip.from,emptyDay=new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10);
 const scope=async()=> (await page.locator('#compact-details').textContent()).split(' · ')[0];
 const allDates=await scope();assert.match(allDates,/ — /);
 for(const viewport of [360,390,430,768,1280]){
  await page.setViewportSize({width:viewport,height:900});
  if(viewport<=760&&!(await page.locator('#calendar-preview').isVisible()))await page.locator('[data-action="toggle-result-calendar"]').click();
  await page.locator(`#price-strip [data-date="${day}"]`).click();
  assert.equal(await scope(),(await page.locator('#route-label').textContent()).split(' · ')[1]);
  assert.doesNotMatch(await scope(),/ — /);assert.equal(new URL(page.url()).searchParams.get('date'),day);
  assert.equal(await page.locator('.hotel-card').count(),1);
  if(viewport<=760){await page.locator('#results').scrollIntoViewIfNeeded();await page.waitForFunction(()=>document.body.classList.contains('mobile-results'));assert(await page.locator('#compact-search').isVisible());}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:path.join(evidence,`chosen-date-${viewport}.png`)});
  await page.locator('#clear-date').click();assert.equal(await scope(),allDates);assert.equal(page.url(),originalURL);
  await page.locator(`#price-strip [data-date="${emptyDay}"]`).click();assert.equal(await page.locator('.hotel-card').count(),0);
  assert.equal(await scope(),(await page.locator('#route-label').textContent()).split(' · ')[1],'empty results still describe the applied exact day');
  const chip=page.locator('[data-action="remove-filter"][data-key="date"]'),chipVisible=await chip.isVisible();
  if(chipVisible)await chip.click();else await page.locator('#clear-date').click();
  assert.equal(await scope(),allDates);assert.equal(page.url(),originalURL);
  fs.writeFileSync(path.join(evidence,`chosen-date-${viewport}.json`),JSON.stringify({width:viewport,chosenDay:day,emptyDay,compact_matches_applied:true,clear_restores:true,empty_day_reset:chipVisible?'visible-chip':'calendar-clear',overflow:false,supplier_HTTP:0,physicalSafari:false},null,2));
 }
 await page.setViewportSize({width,height:900});
 await page.locator(`#price-strip [data-date="${day}"]`).click();const chosenURL=page.url(),chosenCards=await cards();
 await editResultSearch(page,width);await page.locator('#search-form [data-action="dates"]').click();
 await page.locator(`[data-action="day-pick"][data-date="${emptyDay}"]`).click();await page.locator('[data-action="apply-dates"]').click();
 assert.equal(await cards(),chosenCards,'unsubmitted date edit leaves applied results intact');
 await page.locator('#search-return').click();assert.equal(page.url(),chosenURL);assert.equal(await cards(),chosenCards);
 assert.equal(await scope(),(await page.locator('#route-label').textContent()).split(' · ')[1]);
 await page.locator(`#price-strip [data-date="${day}"]`).click();assert.equal(await scope(),allDates);assert.equal(page.url(),originalURL);assert.equal(await cards(),originalCards);
 assert.equal(transport.calls.filter(c=>c.action==='search_start').length,starts,'local dates and Cancel never start another supplier search');
};
const chosenDepartureJourney=async(browser,origin,base,evidence)=>{
 const width=390,transport=fixture({tvFuel:20686}),errors=[],forbidden=[],context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();
 page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
 try{
  await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
   const request=route.request(),url=new URL(request.url());
   if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
   if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
   try{const value=await transport.json(request.url(),{body:request.postData()});await route.fulfill({status:value.ok===false?502:200,contentType:'application/json',body:JSON.stringify(value)});}catch(error){forbidden.push(error.message);await route.abort();}
  });
  const to=new Date(Date.parse(trip.from+'T12:00:00Z')+6*86400000).toISOString().slice(0,10);
  await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,to,ages:'',searched:'1'}));
  await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);
  assert.equal(transport.calls.filter(call=>call.action==='search_start').length,0);
  await page.locator('.search-submit').click();await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('3 варианта'));
  await chosenDepartureContext(page,width,transport,evidence);
  assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
  console.log('PASS compiled chosen-departure journey: five widths, selected/empty/reset/Cancel, exact cards/URL and no extra fixture supplier starts');
 }finally{await context.close();}
};
const verifiedPairJourney=async(browser,origin,base,evidence)=>{
 for(const width of [360,390,430,768,1280]){
  const transport=fixture({tvFuel:20686}),errors=[],forbidden=[],receipts=[],context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();
  page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  try{
   await page.addInitScript(()=>{window.quoteFailures=[];window.addEventListener('anytour:quote-failure',e=>window.quoteFailures.push(e.detail));});
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
    if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
    try{const value=await transport.json(request.url(),{body:request.postData()});await route.fulfill({status:value.ok===false?502:200,contentType:'application/json',body:JSON.stringify(value)});}catch(error){forbidden.push(error.message);await route.abort();}
   });
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);
   assert.equal(transport.calls.filter(c=>c.action==='search_start').length,0);
   const quoteCount=()=>transport.calls.filter(c=>c.url.endsWith('/api-andromeda-quote-preview.php')).length;
   for(const mode of ['exact','swapped','foreign','legacy']){
    Object.assign(transport.state,{samoFlightChoice:true,samoVerifiedPair:mode});
    if(mode!=='exact')await editResultSearch(page,width);
    await page.locator('.search-submit').click();await page.waitForFunction(()=>(document.querySelector('#search-status').hidden||!document.querySelector('[data-action="stop-search"]'))&&document.querySelector('#results-summary').textContent.includes('3 варианта'));
    const openList=async()=>{await page.locator('[data-action="all-offers"][data-id="501"]').first().click();await page.locator('#all-offers-list').waitFor();};
    const choose=async()=>{const row=page.locator('#modal-body [data-action="offer"][data-key^="andromeda%3A"]').first();await row.waitFor({state:'visible'});await row.click();};
    // This fixture has one exact pair: the existing explicit refresh continues it automatically.
    // The original broad matrix separately selects both alternative directions.
    await openList();await choose();const before=quoteCount();await page.locator('[data-action="refresh-hotel"]').click();
    if(mode==='exact'||mode==='legacy'){
     await page.locator('[data-action="andromeda-application-preview"]').waitFor();assert.match((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/125500/);
    }else{
     await page.waitForFunction(()=>document.querySelector('#modal-body .error-text')?.textContent.trim()==='Не удалось подтвердить этот тур. Выберите другой вариант.');
     assert.equal(await page.locator('[data-action="andromeda-application-preview"]').count(),0);
     assert.match(await page.locator('#modal-footer').textContent(),/Цена из выдачи · не подтверждена/);
     assert.equal((await page.evaluate(()=>window.quoteFailures)).at(-1).failureCategory,'invalid_response');
    }
    await page.screenshot({path:path.join(evidence,`samo-pair-${mode}-${width}.png`)});
    assert.equal(await page.locator('#modal').evaluate(el=>el.scrollWidth>el.clientWidth),false);
    assert.equal(quoteCount(),before+2);
    await page.locator('[data-action="close-modal"]').click();await openList();await choose();
    if(mode==='exact'||mode==='legacy')await page.locator('[data-action="andromeda-application-preview"]').waitFor();
    else await page.waitForFunction(()=>document.querySelector('#modal-body .error-text')?.textContent.trim()==='Не удалось подтвердить этот тур. Выберите другой вариант.');
    assert.equal(quoteCount(),before+2,'reopen retains confirmed or rejected pair without replay');
    await page.locator('[data-action="close-modal"]').click();await openList();
    await page.screenshot({path:path.join(evidence,`samo-pair-other-${mode}-${width}.png`)});
    await page.locator('#modal-body [data-action="offer"][data-key="tourvisor%3Avisual-tv-101"]').waitFor({state:'visible'});
    await page.locator('[data-action="close-modal"]').click();receipts.push({mode,application_allowed:mode==='exact'||mode==='legacy',passive_replay_requests:0,overflow:false});
   }
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   fs.writeFileSync(path.join(evidence,`samo-pair-${width}.json`),JSON.stringify({width,receipts,supplier_HTTP:0,real_leads:0,physicalSafari:false},null,2));
  }finally{await context.close();}
 }
 console.log('PASS compiled verified-pair journey: five widths, exact/swapped/foreign/legacy, application gate and passive reopen');
};
const providerApplicationFlightSummary=async(page,width,names,evidence,label)=>{
 const disclosure=page.locator('.summary-flight-details'),summary=disclosure.locator(':scope>summary'),summaryLines=summary.locator('.selected-flight-line'),detailLines=disclosure.locator(':scope>p, :scope>.flight-leg>.flight-leg-label');
 assert.equal(await summary.locator('.selected-flight-summary>strong').textContent(),'Выбранные рейсы');assert.equal(await summaryLines.count(),2,'the application retains only the two receipt flights');assert.equal(await detailLines.count(),2,'expanded details retain the same two complete receipt flights');
 const wasOpen=await disclosure.evaluate(el=>el.open);assert.equal(wasOpen,width>760,'full receipt details retain native mobile/desktop disclosure state');
 const lines=wasOpen?detailLines:summaryLines,hiddenLines=wasOpen?summaryLines:detailLines;
 for(let i=0;i<2;i++)assert.equal(await hiddenLines.nth(i).isVisible(),false,'each receipt flight has only one visible presentation');
 const chosenTrip=page.locator('.application-choice .chosen-trip');assert.equal(await chosenTrip.isVisible(),true,'provider application visibly preserves dates, nights and party');
 assert.match(await chosenTrip.locator('strong').textContent(),/7 ночей/);assert.match(await chosenTrip.locator('span').textContent(),/2 взр\./);
 await summary.scrollIntoViewIfNeeded();
 const boxes=await lines.evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect(),style=getComputedStyle(el);return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height,overflow:style.overflow,textOverflow:style.textOverflow,whiteSpace:style.whiteSpace,text:el.textContent};}));
 for(const [index,name] of names.entries()){
  const line=lines.nth(index);assert.equal(await line.isVisible(),true,'receipt flight stays visible in the current disclosure state');assert.match(await line.locator('strong').textContent(),new RegExp(index?'Обратно':'Туда'));assert((await line.textContent()).includes(name),'the visible presentation retains the full canonical receipt flight name');assert.equal(boxes[index].textOverflow,'clip');assert.notEqual(boxes[index].whiteSpace,'nowrap');
 }
 const bounds=await disclosure.evaluate(el=>{const r=el.getBoundingClientRect();return{x:r.x,right:r.right};});assert(boxes.every(box=>box.x>=bounds.x-1&&box.right<=bounds.right+1),'long canonical receipt names wrap inside the disclosure at '+width);
 assert.equal(await page.locator('#modal').evaluate(el=>el.scrollWidth>el.clientWidth+1),false);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.screenshot({path:path.join(evidence,`selected-flight-summary-${label}-${width}.png`)});
 if(!wasOpen){const detail=detailLines.first();assert.equal(await detail.isVisible(),false);await summary.click();assert.equal(await detail.isVisible(),true,'native disclosure still opens complete receipt details');for(let i=0;i<2;i++){assert.equal(await summaryLines.nth(i).isVisible(),false);assert((await detailLines.nth(i).textContent()).includes(names[i]),'opening retains each full canonical receipt name once');}await summary.click();assert.equal(await disclosure.evaluate(el=>el.open),false);for(let i=0;i<2;i++){assert.equal(await summaryLines.nth(i).isVisible(),true);assert.equal(await detailLines.nth(i).isVisible(),false);}}
 await page.locator('#prototype-lead-form').scrollIntoViewIfNeeded();assert.equal(await page.locator('[name="name"]').isEnabled(),true);assert.equal(await page.locator('[name="phone"]').isEnabled(),true);assert.equal(await page.locator('#modal-footer .primary').isVisible(),true);
 return{open:wasOpen,names,boxes,canonical_receipt_summary:true,native_details_toggle:true};
};
const boundedRepriceJourney=async(browser,origin,base,evidence)=>{
 for(const width of [360,390,430,768,1280])for(const provider of ['anex','andromeda']){
  const handheld=provider==='anex'&&width===430;
  const transport=fixture(),errors=[],forbidden=[],aborts=[],context=await browser.newContext({
   viewport:{width,height:900},isMobile:handheld,hasTouch:handheld,deviceScaleFactor:handheld?3:1
  }),page=await context.newPage();
  Object.assign(transport.state,{repricingEnabled:true,anexPackageChoiceCount:4,samoFlightChoice:true,...(provider==='andromeda'?{wideFacets:true,samoRoom:'STANDARD SEA VIEW'}:{})});
  page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  page.on('requestfailed',request=>{if(request.url().includes('api-'+(provider==='anex'?'anex-search3':'andromeda-quote')+'-preview.php'))aborts.push(request.failure()?.errorText);});
  let releaseB,releaseUnknown,markB,markUnknown,retainedList,selectedOfferKey,unknownRecovery;
  const pendingB=new Promise(resolve=>markB=resolve),pendingUnknown=new Promise(resolve=>markUnknown=resolve);
  const action=provider==='anex'?'quote_calculate':'quote_select_flights',app=provider==='anex'?'anex-application-preview':'andromeda-application-preview',apply=provider==='anex'?'anex-package-calculate':'apply-andromeda-flights',edit=provider==='anex'?'edit-anex-flights':'edit-andromeda-flights';
  const count=()=>transport.calls.filter(call=>call.action===action).length;
  const ref=n=>provider==='anex'?'anex_quote:'+String(n).repeat(64):'flight_'+String(n*2-1).repeat(32);
  const radio=n=>'[name="'+(provider==='anex'?'anex-package-choice':'andromeda-outbound')+'"][value="'+ref(n)+'"]';
  const price=async n=>assert.match((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),new RegExp(String(100000+n*1000)));
  const verifiedPackageOnly=async(current,previous)=>{
   const footer=page.locator('#modal-footer .anex-application-price');
   const shown=(await footer.innerText()).replace(/\s/gu,'');
   assert(shown.includes(current+'₽')&&shown.includes('121000₽'));
   assert(!shown.includes(previous+'₽'),'only the selected pair and the original listing are relevant');
   assert.doesNotMatch(shown,/дороже|дешевле|послесменырейсов|доплат/iu);
   assert.equal(await footer.locator('strong').count(),2);
  };
  const captureAnexApplication=async stage=>{
   if(width!==430&&width!==1280)return;
   const height=handheld?932:720;
   await page.setViewportSize({width,height});
   try{
    assert.equal(await page.locator('#modal').evaluate(node=>node.scrollWidth>node.clientWidth+1),false);
    const total=await page.locator('.anex-application-price').boundingBox();
    assert(total&&total.y>=0&&total.y+total.height<=height+1,'the confirmed amount and original listing fit the viewport');
    if(stage==='changed'){
     const change=await page.locator('#modal-footer .anex-application-listing').boundingBox();
     assert(change&&change.x>=0&&change.x+change.width<=width+1&&change.y+change.height<=height+1,'the original listing remains visible without scrolling');
    }
    await page.screenshot({path:path.join(evidence,`anex-application-flight-${stage}-${width}x${height}.png`),animations:'disabled',scale:'css'});
   }finally{await page.setViewportSize({width,height:900});}
  };
  const pairClarity=async(n,verified,known=verified?[n]:[])=>{
   if(provider!=='anex')return null;
   const rows=page.locator('.anex-pair-option');assert.equal(await rows.count(),4,'all canonical ANEX pairs remain available');
   const selected=rows.filter({has:page.locator('input:checked')}),badge=selected.locator('.flight-option-selected');assert.equal(await selected.count(),1);assert.equal(await badge.isVisible(),true);assert.equal((await badge.textContent()).trim(),'Выбрано');
   const facts=await rows.evaluateAll(nodes=>nodes.map(row=>({choice:row.querySelector('input').value,checked:row.querySelector('input').checked,legs:[...row.querySelectorAll('.flight-option-leg')].map(leg=>({text:leg.textContent,font:parseFloat(getComputedStyle(leg).fontSize)})),price:row.querySelector('.flight-option-price').textContent,selectedBadgeVisible:row.querySelector('.flight-option-selected').getClientRects().length>0})));
   for(const [index,fact] of facts.entries()){
    assert.equal(fact.legs.length,2);assert(fact.legs[0].text.includes(`TEST ANEX PACKAGE ${index+1} OUT`));assert(fact.legs[1].text.includes(`TEST ANEX PACKAGE ${index+1} BACK`));if(width<=760)assert(fact.legs.every(leg=>leg.font>=14),'canonical leg facts are readable at '+width);
    assert.equal(fact.selectedBadgeVisible,fact.checked,'only the selected exact pair has a visible badge');
    if(known.includes(index+1)){assert.equal(fact.price.replace(/[^0-9]/g,''),String(100000+(index+1)*1000),'known exact pair retains only its own whole-party amount');assert.match(fact.price,/Весь тур за всех/);}
    else{assert.doesNotMatch(fact.price.replace(/\s/g,''),/101000|102000|103000/,'unknown or pending pair never inherits another amount');assert.match(fact.price,/цен[ау] тура/i);if(!fact.checked)assert.match(fact.price,/требует расчёта/);}
   }
   if(verified){assert.equal(await page.locator('#modal-title').textContent(),'Цена тура подтверждена');assert.match(await selected.locator('.flight-option-price').textContent(),/Весь тур за всех/);assert((await selected.locator('.flight-option-price').textContent()).replace(/\s/g,'').includes(String(100000+n*1000)));assert.equal(await page.locator('#anex-flight-price-status').textContent(),'Цена подтверждена. При смене варианта сразу уточним цену тура. '+(known.length===1?'Осталось 2 проверки.':'Осталась 1 проверка.'));}
   else assert.match(await selected.locator('.flight-option-price').textContent(),/Уточняем цену тура с этими рейсами/);
   return facts;
  };
  const geometry=async()=>{
   const boxes=await page.locator('#modal').evaluate(modal=>{
    const rect=el=>{const b=el.getBoundingClientRect();return{x:b.x,y:b.y,right:b.right,bottom:b.bottom,width:b.width,height:b.height};},textRects=el=>{const range=document.createRange();range.selectNodeContents(el);return[...range.getClientRects()].map(rect=>({x:rect.x,y:rect.y,right:rect.right,bottom:rect.bottom}));},footer=document.querySelector('#modal-footer'),total=footer.querySelector('.footer-total'),amount=total.querySelector('strong'),caption=total.querySelector('small'),button=footer.querySelector('.primary')||footer.querySelector('.secondary'),body=document.querySelector('#modal-body');
     const radios=[...body.querySelectorAll('[name="anex-package-choice"],[name="andromeda-outbound"],[name="andromeda-return"]')],focused=radios.find(input=>input===document.activeElement),choice=input=>({name:input.name,value:input.value,checked:input.checked,disabled:input.disabled,input:rect(input),row:rect(input.closest('.flight-option'))});
    return{modalOverflow:modal.scrollWidth>modal.clientWidth+1,bodyOverflow:body.scrollWidth>body.clientWidth+1,documentOverflow:document.documentElement.scrollWidth>innerWidth,body:rect(body),footer:rect(footer),total:rect(total),amount:rect(amount),amountRects:textRects(amount),caption:rect(caption),captionRects:textRects(caption),button:rect(button),choices:[...document.querySelectorAll('.flight-option')].filter(el=>el.getClientRects().length).map(rect),selectedChoices:radios.filter(input=>input.checked).map(choice),focusedChoice:focused?choice(focused):null};
   });
   assert.equal(boxes.modalOverflow,false);assert.equal(boxes.bodyOverflow,false);assert.equal(boxes.documentOverflow,false);
   assert(boxes.amount.x>=boxes.total.x-1&&boxes.amount.right<=boxes.total.right+1,'whole pending/verified total fits at '+width);
   const contains=(parent,r)=>r.x>=parent.x-1&&r.right<=parent.right+1&&r.y>=parent.y-1&&r.bottom<=parent.bottom+1,intersects=(a,b)=>a.x<b.right-1&&a.right>b.x+1&&a.y<b.bottom-1&&a.bottom>b.y+1;
   assert(boxes.amountRects.length&&boxes.amountRects.every(r=>contains(boxes.amount,r)&&contains(boxes.total,r)&&!intersects(r,boxes.caption)),'complete pending/verified amount stays clear of its status at '+width);
   assert(contains(boxes.total,boxes.caption)&&boxes.captionRects.every(r=>contains(boxes.caption,r)),'complete pending/verified status wraps within its own cell at '+width);
   assert(boxes.button.x>=boxes.footer.x-1&&boxes.button.right<=boxes.footer.right+1&&boxes.button.height>=44,'current action stays in footer with touch target at '+width);
   assert(boxes.button.x>=boxes.total.right-1||boxes.button.y>=boxes.total.bottom-1,'price and action never overlap at '+width);
   assert(boxes.choices.every(choice=>choice.height>=44),'flight choices keep touch targets at '+width);
   return boxes;
  };
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
    if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
    try{
     const body=JSON.parse(request.postData()||'{}'),own=body.action===action,n=own?provider==='anex'?Number(body.choice_ref?.slice('anex_quote:'.length,'anex_quote:'.length+1)):(Number(body.flight_selection?.outbound_ref?.slice('flight_'.length,'flight_'.length+1))+1)/2:0;
     if(own&&n===3)transport.state.repricingFailure='unknown';
     const value=await transport.json(request.url(),{body:request.postData()});
     if(own&&n===2){markB();await new Promise(resolve=>releaseB=resolve);}
     if(own&&n===3){markUnknown();await new Promise(resolve=>releaseUnknown=resolve);}
     await route.fulfill({status:value.ok===false?502:200,contentType:'application/json',body:JSON.stringify(value)});
    }catch(error){forbidden.push(error.message);await route.abort();}
   });
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));
   await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);assert.equal(count(),0);
   await page.locator('.search-submit').click();await page.waitForFunction(expected=>document.querySelector('#results-summary').textContent.includes(expected)&&document.querySelector('#search-status').hidden,provider==='andromeda'?'11 вариантов':'3 варианта');
   await page.locator('[data-action="all-offers"][data-id="501"]').first().click();await page.locator('#all-offers-list').waitFor();
   if(provider==='andromeda'){
    await page.locator('.offer-filter-disclosure>summary').waitFor();
    if(await page.locator('.offer-filter-disclosure:not([open])').count())await page.locator('.offer-filter-disclosure>summary').click();
    await page.locator('#offer-room').selectOption('STANDARD SEA VIEW');await page.locator('[data-action="group-more"]').click();
    await page.waitForFunction(()=>Object.values(history.state?.['anytour.prototype.v18.ui.v1']?.limits||{}).includes(12));
    const offer=page.locator('#modal-body [data-action="offer"][data-key^="andromeda%3A"]');selectedOfferKey=await offer.getAttribute('data-key');await offer.scrollIntoViewIfNeeded();
    retainedList=await page.locator('#modal-body').evaluate(body=>({route:{...history.state['anytour.prototype.v18.ui.v1'],scroll:body.scrollTop,filtersOpen:body.querySelector('.offer-filter-disclosure').open},values:Object.fromEntries(['departure','flight','room','meal','sort'].map(field=>[field,body.querySelector('#offer-'+field).value])),offerKeys:[...body.querySelectorAll('.grouped-offer')].map(row=>row.dataset.offerKey),title:document.querySelector('#modal-title').textContent}));
    assert.equal(retainedList.route.id,501);assert.equal(retainedList.route.room,'STANDARD SEA VIEW');assert.equal(retainedList.route.filtersOpen,true);assert(retainedList.route.open.length>0);assert(Object.values(retainedList.route.limits).includes(12));assert.equal(retainedList.offerKeys.length,10);
   }
   await page.locator('#modal-body [data-action="offer"][data-key^="'+provider+'%3A"]').click();await page.locator('[data-action="refresh-hotel"]').click();
   if(provider==='anex'){await page.waitForFunction(()=>document.querySelector('#modal-body').textContent.includes('ANEX CONCRETE'));await page.locator('[data-action="select-anex-tour"]').click();}
   await page.locator(radio(1)).waitFor();await page.locator('[data-action="'+apply+'"]').click();await page.locator('[data-action="'+app+'"]').waitFor();await price(1);
   if(provider==='anex'){
    await page.locator('[data-action="'+app+'"]').click();
    await verifiedPackageOnly(101000,102000);
    await captureAnexApplication('initial');
    await page.locator('#modal-back').click();
    await page.locator('[data-action="'+edit+'"]').waitFor();
    assert.equal(count(),1);
   }
    await page.locator('[data-action="'+edit+'"]').click();
    await page.locator(radio(2)).scrollIntoViewIfNeeded();await page.locator(radio(2)).focus();
    const edgeChoiceBoxes=await geometry();
    // The existing provider owner anchors fully visible rows. Keep the edge
    // state as evidence, then place this exact row within both receipt viewports.
    await page.locator(radio(2)).evaluate(input=>input.closest('.flight-option').scrollIntoView({block:'center',inline:'nearest'}));await page.locator(radio(2)).focus();
    const beforePendingBoxes=await geometry();
    assert(beforePendingBoxes.focusedChoice.row.y>=beforePendingBoxes.body.y-1&&beforePendingBoxes.focusedChoice.row.bottom<=Math.min(beforePendingBoxes.body.bottom,beforePendingBoxes.footer.y)+1,'anchor scenario starts with the entire exact B row visible at '+width);
    const initialPairClarity=await pairClarity(1,true);
    await page.locator(radio(2)).check();await pendingB;
   assert.equal(await page.locator('[data-action="'+app+'"]').count(),0,'changed pending pair removes application immediately');assert.match(await page.locator('#modal-footer').textContent(),/Цена уточняется/);assert.equal(await page.locator(radio(2)).isDisabled(),false);
   const pendingBoxes=await geometry(),pendingPairClarity=await pairClarity(2,false);if(provider==='anex')assert.match(await page.locator('#anex-package-status').textContent(),/полную цену тура с выбранным перелётом/);await page.screenshot({path:path.join(evidence,provider+'-reprice-pending-'+width+'.png')});
   releaseB();await page.locator('[data-action="'+app+'"]').waitFor();await price(2);assert.equal(await page.locator(radio(2)).isChecked(),true);
   const verifiedBoxes=await geometry(),verifiedPairClarity=await pairClarity(2,true,[1,2]);await page.screenshot({path:path.join(evidence,provider+'-reprice-edit-verified-'+width+'.png')});
    {
    assert(pendingBoxes.focusedChoice&&verifiedBoxes.focusedChoice,'focused flight survives both receipts at '+width);
     assert.equal(pendingBoxes.focusedChoice.name,provider==='anex'?'anex-package-choice':'andromeda-outbound');assert.equal(pendingBoxes.focusedChoice.value,ref(2));
    assert.equal(verifiedBoxes.focusedChoice.name,pendingBoxes.focusedChoice.name);assert.equal(verifiedBoxes.focusedChoice.value,pendingBoxes.focusedChoice.value);assert.equal(verifiedBoxes.focusedChoice.checked,true);assert.equal(verifiedBoxes.focusedChoice.disabled,false);
     assert(Math.abs(pendingBoxes.focusedChoice.row.y-beforePendingBoxes.focusedChoice.row.y)<=1,'focused B row retains its visual anchor when price becomes pending at '+width+' '+JSON.stringify({beforePendingBoxes,pendingBoxes,verifiedBoxes}));
    assert(Math.abs(verifiedBoxes.focusedChoice.row.y-pendingBoxes.focusedChoice.row.y)<=1,'focused B row retains its visual anchor at '+width);
    const focus=verifiedBoxes.focusedChoice.input;assert(focus.x>=verifiedBoxes.body.x-1&&focus.right<=verifiedBoxes.body.right+1&&focus.y>=verifiedBoxes.body.y-1&&focus.bottom<=Math.min(verifiedBoxes.body.bottom,verifiedBoxes.footer.y)+1,'focused flight stays visible after receipt at '+width);
     if(provider==='andromeda'){
      const pendingReturn=pendingBoxes.selectedChoices.find(choice=>choice.name==='andromeda-return'),verifiedReturn=verifiedBoxes.selectedChoices.find(choice=>choice.name==='andromeda-return');
      assert(pendingReturn&&verifiedReturn);assert.equal(verifiedReturn.value,pendingReturn.value);assert(Math.abs(verifiedReturn.row.y-pendingReturn.row.y)<=1,'selected return row retains its visual anchor at '+width);
      if(pendingReturn.row.y>=pendingBoxes.body.y-1&&pendingReturn.row.bottom<=Math.min(pendingBoxes.body.bottom,pendingBoxes.footer.y)+1)assert(verifiedReturn.row.y>=verifiedBoxes.body.y-1&&verifiedReturn.row.bottom<=Math.min(verifiedBoxes.body.bottom,verifiedBoxes.footer.y)+1,'initially visible selected return stays fully visible at '+width);
     }
   }
   if(provider==='anex'){
    await page.locator('[data-action="'+app+'"]').click();
    await verifiedPackageOnly(102000,101000);
    await price(2);
    assert.match(await page.locator('#modal-body').textContent(),/TEST ANEX PACKAGE 2 OUT/);
    await captureAnexApplication('changed');
    await page.locator('#modal-back').click();
    await page.locator(radio(2)).waitFor();
    await page.locator(radio(2)).press('ArrowUp');
   }else await page.locator(radio(1)).check();
    await page.locator('[data-action="'+app+'"]').waitFor();await price(1);assert.equal(count(),2,'A/B/A uses two mutations');
    if(provider==='anex'){
     assert.equal(await page.locator(radio(1)).isChecked(),true,'keyboard return selects the exact cached A pair');
     assert.equal(await page.locator(radio(1)).evaluate(input=>document.activeElement===input),true,'keyboard return retains focus on the current pair');
    }
   const comparisonPairClarity=await pairClarity(1,true,[1,2]),comparisonBoxes=await geometry(),beforeComparison=transport.calls.length;
   if(provider==='anex'){
    await page.screenshot({path:path.join(evidence,'anex-reprice-comparison-'+width+'.png')});
    await page.locator(radio(1)).press('ArrowDown');await page.locator('[data-action="'+app+'"]').waitFor();await price(2);await pairClarity(2,true,[1,2]);assert.equal(count(),2,'cached B2→2');
    await page.locator(radio(2)).press('ArrowUp');await page.locator('[data-action="'+app+'"]').waitFor();await price(1);await pairClarity(1,true,[1,2]);assert.equal(transport.calls.length,beforeComparison,'passive comparisons and cached selection spend no request');
   }
   const comparisonRequests=transport.calls.length-beforeComparison;assert.equal(comparisonRequests,0);
   await page.locator('[data-action="'+app+'"]').click();await chooseTelephoneIfOffered(page);await page.locator('#prototype-lead-form').waitFor();await price(1);assert.match(await page.locator('#modal-body').textContent(),new RegExp(provider==='anex'?'TEST ANEX PACKAGE 1 OUT':'TEST SAMO 1'));
   if(provider==='anex')await verifiedPackageOnly(101000,102000);
   const applicationSummary=await providerApplicationFlightSummary(page,width,provider==='anex'?[`TEST ANEX PACKAGE 1 OUT · Москва SVO → Анталья AYT · ${day} 10:00`,`TEST ANEX PACKAGE 1 BACK · Анталья AYT → Москва SVO · ${back} 14:00`]:['TEST SAMO 1','TEST SAMO 2'],evidence,provider+'-reprice');
   const fields=await page.locator('#prototype-lead-form>.form-row').first().locator('label').evaluateAll(labels=>labels.map(el=>{const b=el.getBoundingClientRect();return{x:b.x,y:b.y,right:b.right,bottom:b.bottom};}));
   assert.equal(fields.length,2);if(width<=760)assert(fields[1].y>=fields[0].bottom-1,'contacts stack on mobile');else assert(fields[1].x>=fields[0].right-1,'contacts keep separate columns on desktop');
   await geometry();await page.screenshot({path:path.join(evidence,provider+'-reprice-application-'+width+'.png')});
   const beforeBack=transport.calls.length;await page.locator('#modal-back').click();await page.locator(radio(1)).waitFor();assert.equal(transport.calls.length,beforeBack,'application return is passive');
   await page.locator(radio(3)).check();await pendingUnknown;await page.locator(radio(1)).check();
   assert.equal(await page.locator('[data-action="'+app+'"]').count(),0,'cached A remains unavailable while C mutates');assert.match(await page.locator('#modal-footer').textContent(),/Цена уточняется/);assert.equal(count(),3);
   const cachedPendingBoxes=await geometry();await pairClarity(1,false,[]);await page.screenshot({path:path.join(evidence,provider+'-reprice-cached-pending-'+width+'.png')});
   releaseUnknown();await page.waitForFunction(({app,error})=>!document.querySelector('[data-action="'+app+'"]')&&document.querySelector(error)?.textContent.length>0,{app,error:provider==='anex'?'#anex-package-status':'#andromeda-quote-error'});
   assert.doesNotMatch((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/101000|103000/);
   if(provider==='anex'){assert.equal(await page.locator('#modal-footer .footer-total strong').textContent(),'Цена уточняется');assert.match(await page.locator('#modal-footer .footer-price-status').textContent(),/Цена требует подтверждения/);assert.doesNotMatch((await page.locator('.flight-summary').textContent()).replace(/\s/g,''),/101000|102000|103000/,'UNKNOWN cannot expose a previous pair total as current');for(const row of await page.locator('.flight-option-price').allTextContents())assert.doesNotMatch(row.replace(/\s/g,''),/101000|102000|103000/,'UNKNOWN also removes every retained comparison amount');}
   await geometry();await page.screenshot({path:path.join(evidence,provider+'-reprice-unknown-'+width+'.png')});
   if(provider==='andromeda'){
    const reason=await page.locator('#andromeda-quote-error').evaluate(error=>{const body=document.querySelector('#modal-body'),r=error.getBoundingClientRect(),b=body.getBoundingClientRect(),footer=document.querySelector('#modal-footer').getBoundingClientRect();return{text:error.textContent,first:body.firstElementChild===error,childElements:error.childElementCount,role:error.getAttribute('role'),visible:r.width>0&&r.height>0&&r.top>=b.top-1&&r.bottom<=Math.min(b.bottom,footer.top)+1,scroll:body.scrollTop};});
    assert.match(reason.text,/Цена и наличие пока неизвестны/);assert.equal(reason.first,true);assert.equal(reason.childElements,0,'human failure reason is rendered as escaped text');assert.equal(reason.role,'alert');assert.equal(reason.visible,true,'UNKNOWN human reason is immediately in the body viewport at '+width);assert.equal(reason.scroll,0);assert.equal(await page.locator('#modal-footer .footer-price-status').textContent(),reason.text);
    const options=page.locator('#modal-footer [data-action="all-offers"][data-id="501"]');assert.equal(await options.count(),1);assert.equal(await options.isEnabled(),true);assert.equal(await options.isVisible(),true);assert.equal(await page.locator('[data-action="'+apply+'"]').count(),0,'sealed picker has no apply action');
    assert.equal(await page.locator('[name="andromeda-outbound"]:not(:disabled),[name="andromeda-return"]:not(:disabled)').count(),0);
    const beforeOptions=transport.calls.length;await options.click();await page.locator('#all-offers-list').waitFor();
    const restoredList=await page.locator('#modal-body').evaluate(body=>({route:{...history.state['anytour.prototype.v18.ui.v1'],scroll:body.scrollTop,filtersOpen:body.querySelector('.offer-filter-disclosure').open},values:Object.fromEntries(['departure','flight','room','meal','sort'].map(field=>[field,body.querySelector('#offer-'+field).value])),offerKeys:[...body.querySelectorAll('.grouped-offer')].map(row=>row.dataset.offerKey),title:document.querySelector('#modal-title').textContent}));
    assert(Math.abs(restoredList.route.scroll-retainedList.route.scroll)<=1,'passive options return retains body scroll at '+width);assert.deepEqual({...restoredList,route:{...restoredList.route,scroll:retainedList.route.scroll}},retainedList,'passive options return retains same hotel, full filters, sort, open groups and limits at '+width);assert.equal(transport.calls.length,beforeOptions,'options return issues zero requests');
    await page.screenshot({path:path.join(evidence,'andromeda-reprice-unknown-options-'+width+'.png')});
    await page.goBack();await page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');assert.equal(await page.locator('[name="andromeda-outbound"]').count(),0,'browser Back cannot immediately reopen the sealed picker');assert.equal(transport.calls.length,beforeOptions);
    await page.goForward();await page.locator('#all-offers-list').waitFor();assert.equal(transport.calls.length,beforeOptions,'options-list Forward is passive');
    const forwardList=await page.locator('#modal-body').evaluate(body=>({route:{...history.state['anytour.prototype.v18.ui.v1'],scroll:body.scrollTop,filtersOpen:body.querySelector('.offer-filter-disclosure').open},values:Object.fromEntries(['departure','flight','room','meal','sort'].map(field=>[field,body.querySelector('#offer-'+field).value])),offerKeys:[...body.querySelectorAll('.grouped-offer')].map(row=>row.dataset.offerKey),title:document.querySelector('#modal-title').textContent}));
    assert(Math.abs(forwardList.route.scroll-retainedList.route.scroll)<=1);assert.deepEqual({...forwardList,route:{...forwardList.route,scroll:retainedList.route.scroll}},retainedList,'Forward restores the retained options list');
    await page.locator('#all-offers-list [data-action="offer"][data-key="'+selectedOfferKey+'"]').click();await page.locator('#andromeda-quote-error').waitFor();assert.equal(await page.locator('#andromeda-quote-error').textContent(),reason.text);assert.equal(await page.locator('[data-action="'+app+'"]').count(),0);assert.equal(await page.locator('[data-action="'+apply+'"]').count(),0);assert.equal(transport.calls.length,beforeOptions,'reopening the sealed offer never requotes');assert.doesNotMatch((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/101000|103000/);
    unknownRecovery={reason_visible:reason.visible,reason_escaped:reason.childElements===0,options_requests:transport.calls.length-beforeOptions,back_skips_sealed_picker:true,retainedList,restoredList,forwardList};
   }else{
    if(await page.locator('#modal-back').isVisible()){await page.locator('#modal-back').click();assert.equal(await page.locator('[data-action="'+app+'"]').count(),0);assert.doesNotMatch((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/101000|103000/);}
    const beforeHistory=transport.calls.length;await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');await page.goForward();await page.waitForFunction(()=>document.querySelector('#modal').open);
    assert.equal(transport.calls.length,beforeHistory,'UNKNOWN Forward does not replay');assert.equal(await page.locator('[data-action="'+app+'"]').count(),0);assert.doesNotMatch((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/101000|103000/);
   }
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);assert.deepEqual(aborts,[]);
   fs.writeFileSync(path.join(evidence,provider+'-reprice-'+width+'.json'),JSON.stringify({width,provider,A_B_A_mutations:2,total_mutations:count(),cached_while_mutating_application:false,global_UNKNOWN_sealed:true,passive_history_requests:0,comparison_requests:comparisonRequests,edgeChoiceBoxes,beforePendingBoxes,pendingBoxes,verifiedBoxes,cachedPendingBoxes,comparisonBoxes,initialPairClarity,pendingPairClarity,verifiedPairClarity,comparisonPairClarity,applicationSummary,...(unknownRecovery?{unknownRecovery}:{}),supplier_HTTP:0,real_leads:0,physicalSafari:false},null,2));
  }finally{releaseB?.();releaseUnknown?.();await context.close();}
 }
 console.log('PASS compiled bounded flight repricing: ANEX/SAMO at five widths, cached return, pending and UNKNOWN application guards');
};
const applicationViewportLayout=async(page,width,transport,evidence,label,stress=true)=>{
 const form=page.locator('#prototype-lead-form'),amount=page.locator('#modal .footer-total>strong'),phone=form.locator('[name="phone"]'),originalAmount=await amount.textContent(),originalPhone=await phone.inputValue(),beforeRequests=transport.calls.length,states=[];
 const fields=()=>form.evaluate(form=>[...form.querySelectorAll('input,textarea')].map(el=>({name:el.name,value:el.value,checked:el.checked}))),originalFields=await fields();
 const settleViewport=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const viewportState=()=>page.locator('#modal').evaluate(modal=>({open:modal.open,bounded:modal.classList.contains('viewport-keyboard'),keyboard:modal.classList.contains('application-keyboard'),top:modal.style.getPropertyValue('--modal-viewport-top'),height:modal.style.getPropertyValue('--modal-viewport-height')}));
 const inspect=()=>page.locator('#modal').evaluate(modal=>{
  const rect=el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};},textRects=el=>{const range=document.createRange();range.selectNodeContents(el);return[...range.getClientRects()].map(r=>({x:r.x,y:r.y,right:r.right,bottom:r.bottom}));},footer=modal.querySelector('#modal-footer'),price=modal.querySelector('.footer-total'),action=footer.querySelector('.primary'),body=modal.querySelector('#modal-body'),input=modal.querySelector('[name="phone"]');
  return{modal:rect(modal),footer:rect(footer),price:rect(price),priceOwners:modal.querySelectorAll('.footer-total').length,priceOwner:price.parentElement===body?'body':'footer',amount:rect(price.querySelector('strong')),amountText:price.querySelector('strong').textContent,amountRects:textRects(price.querySelector('strong')),caption:rect(price.querySelector('small')),contactLabels:[...body.querySelectorAll('#prototype-lead-form>.form-row>label')].map(el=>({box:rect(el),textRects:[...el.childNodes].filter(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim()).flatMap(n=>{const range=document.createRange();range.selectNodeContents(n);return[...range.getClientRects()].map(r=>({x:r.x,y:r.y,right:r.right,bottom:r.bottom}));})})),stayFacts:[...body.querySelectorAll('.chosen-stay dt,.chosen-stay dd')].map(el=>({box:rect(el),text:el.textContent,textRects:textRects(el)})),action:rect(action),actionRects:textRects(action),body:rect(body),phone:rect(input),phoneFocused:input===document.activeElement,caret:[input.selectionStart,input.selectionEnd],scroll:body.scrollTop,bodyTextSpill:(()=>{const walker=document.createTreeWalker(body,NodeFilter.SHOW_TEXT),spills=[];let node;while(node=walker.nextNode()){if(!node.textContent.trim())continue;const range=document.createRange();range.selectNodeContents(node);for(const box of range.getClientRects())if(box.right>body.getBoundingClientRect().right+1)spills.push({parent:node.parentElement.className,text:node.textContent.slice(0,70),right:box.right});}return spills;})(),bodySpill:[...body.querySelectorAll('*')].filter(el=>el.getBoundingClientRect().right>body.getBoundingClientRect().right+1).map(el=>({tag:el.tagName,class:el.className,text:el.textContent.slice(0,70),right:el.getBoundingClientRect().right})),bodyOverflow:body.scrollWidth>body.clientWidth+1,modalOverflow:modal.scrollWidth>modal.clientWidth+1,documentOverflow:document.documentElement.scrollWidth>innerWidth,bounded:modal.classList.contains('viewport-keyboard'),keyboard:modal.classList.contains('application-keyboard'),viewport:{top:visualViewport.offsetTop,height:visualViewport.height,scale:visualViewport.scale||1}};
 });
 const contains=(parent,child)=>child.x>=parent.x-1&&child.right<=parent.right+1&&child.y>=parent.y-1&&child.bottom<=parent.bottom+1;
 const verify=async(state,keyboard=false,caret=[3,8])=>{
  await settleViewport();
  const b=await inspect();states.push({state,...b});fs.writeFileSync(path.join(evidence,`application-${label}-${state}-${width}.json`),JSON.stringify(b,null,2));
  assert.equal(b.priceOwners,1,label+' retains exactly one whole-party price owner');
  assert(b.amountRects.length&&b.amountRects.every(r=>contains(b.amount,r)&&contains(b.price,r)),label+' complete whole-party amount fits its own retained price at '+width+' '+state+': '+JSON.stringify(b));
  assert(contains(b.price,b.caption),label+' complete price status fits its price owner');
  assert(!b.amountRects.some(r=>r.x<b.caption.right-1&&r.right>b.caption.x+1&&r.y<b.caption.bottom-1&&r.bottom>b.caption.y+1),label+' price status never overlaps the complete amount at '+width+' '+state);
  assert(contains(b.footer,b.action)&&b.actionRects.every(r=>contains(b.action,r)),label+' complete action stays inside the footer at '+width+' '+state);assert(b.action.height>=48);
  if(b.priceOwner==='footer')assert(b.amountRects.every(r=>contains(b.footer,r))&&contains(b.footer,b.caption),label+' fixed amount and status remain fully visible');
  else assert(b.price.x>=b.body.x-1&&b.price.right<=b.body.right+1,label+' scrolling price stays within the existing body width');
  for(const [index,field]of b.contactLabels.entries()){assert(field.textRects.length&&field.textRects.every(r=>contains(field.box,r)),label+' complete contact label fits its own field at '+width+' '+state);assert(field.textRects.every(r=>b.contactLabels.every((other,j)=>j===index||!(r.x<other.box.right-1&&r.right>other.box.x+1&&r.y<other.box.bottom-1&&r.bottom>other.box.y+1))),label+' contact label never overlaps another field at '+width+' '+state);}
  for(const fact of b.stayFacts){assert(fact.textRects.every(r=>contains(fact.box,r)),label+' complete stay fact fits its own cell at '+width+' '+state+': '+JSON.stringify(fact));if(state==='closed'&&fact.text==='Размещение')assert.equal(fact.textRects.length,1,'ordinary placement label remains readable without splitting its last letter');}
  assert(b.phone.height>=48,label+' actual canonical phone control is a48px target');assert.equal(b.bodyOverflow,false,label+' body overflow at '+width+' '+state+': '+JSON.stringify(b));assert.equal(b.modalOverflow,false);assert.equal(b.documentOverflow,false);
  if(keyboard){assert.equal(b.bounded,true,label+' uses the shared open-modal viewport bound');assert.equal(b.keyboard,true,label+' uses the existing application viewport class');assert(b.modal.y>=b.viewport.top-1&&b.modal.bottom<=b.viewport.top+b.viewport.height+1,label+' confirmation stays above the modeled keyboard at '+width+': '+JSON.stringify(b));assert(contains(b.body,b.phone),label+' focused phone field is revealed in the scrollable body');assert.equal(b.phoneFocused,true);assert.deepEqual(b.caret,caret);}
  if(state==='text200-long-total'){assert.equal(b.phoneFocused,true);assert.deepEqual(b.caret,[3,8]);assert(contains(b.body,b.phone),label+' the complete focused phone stays above the footer after text/price enlargement at '+width+': '+JSON.stringify(b));}
  if(b.priceOwner==='body'){
   const kept=await fields(),keptPhone=await phone.inputValue();
   await page.locator('#modal-body>.footer-total').scrollIntoViewIfNeeded();await settleViewport();
   const peek=await inspect();assert(peek.amountRects.every(r=>contains(peek.body,r))&&contains(peek.body,peek.caption),label+' scrolling exposes the complete amount and status without losing the fixed action');
   assert(contains(peek.footer,peek.action)&&peek.action.height>=48);assert.equal(peek.amountText,b.amountText);assert.deepEqual(await fields(),kept);assert.equal(await phone.inputValue(),keptPhone);assert.equal(transport.calls.length,beforeRequests);
   if(state==='text200-long-total')await page.screenshot({path:path.join(evidence,`application-${label}-${state}-price-read-${width}.png`)});
   await page.locator('#modal-body').evaluate((body,scroll)=>{body.scrollTop=scroll;},b.scroll);await settleViewport();
   const restored=await inspect();assert.equal(restored.phoneFocused,b.phoneFocused);assert.deepEqual(restored.caret,b.caret);assert(Math.abs(restored.scroll-b.scroll)<=1,'price read restores contact scroll');
   b.scrollingPriceRead={complete:true,amount:peek.amountText,action:peek.action.height,contactDraft:true,focusCaret:true,restoredScroll:true,requests:0};
   fs.writeFileSync(path.join(evidence,`application-${label}-${state}-${width}.json`),JSON.stringify(b,null,2));
  }
  await page.screenshot({path:path.join(evidence,`application-${label}-${state}-${width}.png`)});return b;
 };
 await page.evaluate(()=>{window.__applicationViewportAcceptance={descriptor:Object.getOwnPropertyDescriptor(window,'visualViewport'),native:window.visualViewport,fontSize:document.documentElement.style.fontSize,footerPadding:document.querySelector('#modal-footer').style.paddingBottom};});
 try{
  await verify('closed');
  if(width<=760){
   if(label==='TV'){
    assert.equal(originalPhone,'','the fresh TV application starts with an empty phone draft');
    await page.locator('[type="submit"][form="prototype-lead-form"]').click();await settleViewport();
    assert.equal(await phone.evaluate(el=>document.activeElement===el&&el.validity.valueMissing),true,'empty application validation focuses the required phone without a request');
    assert.equal(await form.getAttribute('data-checked'),null);assert.deepEqual(await fields(),originalFields,'empty validation preserves all contact and consent values');assert.equal(await amount.textContent(),originalAmount);assert.equal(transport.calls.length,beforeRequests,'empty validation does not invoke quote, supplier or lead operations');
   }
   await page.evaluate(()=>{const state=window.__applicationViewportAcceptance,viewport=new EventTarget();viewport.height=420;viewport.offsetTop=25;viewport.scale=1;Object.defineProperty(window,'visualViewport',{value:viewport,configurable:true});document.querySelector('#modal-footer').style.paddingBottom='34px';state.native.dispatchEvent(new Event('resize'));});
   if(label==='TV')await verify('validation-keyboard',true,[0,0]);
   await phone.fill('+7 999 123-45-67');await phone.evaluate(el=>el.setSelectionRange(3,8));await page.evaluate(()=>window.__applicationViewportAcceptance.native.dispatchEvent(new Event('resize')));
   const open=await verify('keyboard',true);
   await page.evaluate(()=>{visualViewport.offsetTop=35;window.__applicationViewportAcceptance.native.dispatchEvent(new Event('scroll'));});
   await settleViewport();
   const moved=await inspect();assert.equal(moved.phoneFocused,true);assert.deepEqual(moved.caret,[3,8]);assert(Math.abs(moved.scroll-open.scroll)<=1,'viewport pan does not reset body scroll');assert.equal(await phone.inputValue(),'+7 999 123-45-67');
   await page.evaluate(()=>{visualViewport.scale=1.25;window.__applicationViewportAcceptance.native.dispatchEvent(new Event('resize'));});
   const pinch=await verify('pinch-excluded');assert.equal(pinch.viewport.scale,1.25);assert.deepEqual(await viewportState(),{open:true,bounded:false,keyboard:false,top:'',height:''},'pinch zoom is excluded from keyboard bounding');assert.equal(pinch.phoneFocused,true);assert.deepEqual(pinch.caret,[3,8]);assert.equal(await phone.inputValue(),'+7 999 123-45-67');assert.equal(transport.calls.length,beforeRequests);
   await page.evaluate(()=>{visualViewport.scale=1;window.__applicationViewportAcceptance.native.dispatchEvent(new Event('resize'));});await verify('keyboard-after-pinch',true);
   if(label==='TV'&&width===390){
    const draft=await fields();
    await page.locator('#modal-back').click();await page.locator('.tour-main-details>.chosen-stay').waitFor();await settleViewport();assert.equal(await amount.textContent(),originalAmount);assert.deepEqual(await viewportState(),{open:true,bounded:true,keyboard:false,top:'43px',height:'404px'},'Back clears only the application class and keeps the open retained tour inside the same viewport');assert.match(await page.locator('.flight-summary').textContent(),/TEST201/);
    const retainedTour=await page.locator('#modal').evaluate(modal=>{const r=modal.getBoundingClientRect();return{top:r.top,bottom:r.bottom,visibleTop:visualViewport.offsetTop,visibleBottom:visualViewport.offsetTop+visualViewport.height};});assert(retainedTour.top>=retainedTour.visibleTop-1&&retainedTour.bottom<=retainedTour.visibleBottom+1,'retained exact tour remains above the modeled keyboard after Back');assert.equal(transport.calls.length,beforeRequests);
    await page.locator('[data-action="confirm-tour"]').click();await form.waitFor();assert.equal(await amount.textContent(),originalAmount);assert.deepEqual(await fields(),draft,'same-tour application Back/reopen keeps contact and consent draft');
    await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');await page.evaluate(()=>window.__applicationViewportAcceptance.native.dispatchEvent(new Event('scroll')));await settleViewport();assert.deepEqual(await viewportState(),{open:false,bounded:false,keyboard:false,top:'',height:''},'late viewport events do not restore any closed-modal keyboard state');
    await page.goForward();await form.waitFor();assert.equal(await amount.textContent(),originalAmount);assert.deepEqual(await fields(),draft,'passive Forward restores the same exact application draft');
    await phone.evaluate(el=>{el.focus({preventScroll:true});el.setSelectionRange(3,8);});await page.evaluate(()=>window.__applicationViewportAcceptance.native.dispatchEvent(new Event('resize')));await verify('keyboard-history-return',true);
    // Forward intentionally restores one route, without the modal step stack.
    // Re-enter through the retained exact offer for the remaining Back checks.
    await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');await page.locator('[data-action="all-offers"][data-id="501"]').first().click();await page.locator('#modal-body [data-action="offer"][data-key="tourvisor%3Avisual-tv-101"]').click();await page.locator('[data-action="confirm-tour"]').click();await form.waitFor();assert.deepEqual(await fields(),draft);assert.equal(await amount.textContent(),originalAmount);
    await phone.evaluate(el=>{el.focus({preventScroll:true});el.setSelectionRange(3,8);});await page.evaluate(()=>window.__applicationViewportAcceptance.native.dispatchEvent(new Event('resize')));await verify('keyboard-reopened',true);
   }
   await page.evaluate(()=>{const state=window.__applicationViewportAcceptance;Object.defineProperty(window,'visualViewport',state.descriptor);document.querySelector('#modal-footer').style.paddingBottom=state.footerPadding;state.native.dispatchEvent(new Event('resize'));});
   const closed=await verify('reclosed');assert.deepEqual(await viewportState(),{open:true,bounded:false,keyboard:false,top:'',height:''},'keyboard dismissal clears shared and application viewport state');assert.equal(closed.keyboard,false);assert.equal(closed.phoneFocused,true);assert.deepEqual(closed.caret,[3,8]);
  }
  if(stress){
   // DOM text/viewport stress is not physical iPhone text zoom or a price quote.
   await phone.fill('+7 999 123-45-67');await phone.evaluate(el=>{el.focus({preventScroll:true});el.setSelectionRange(3,8);});await settleViewport();
   await page.evaluate(()=>document.documentElement.style.fontSize='32px');
   await amount.evaluate(el=>el.textContent='1\u00a0035\u00a0282,99 ₽');await verify('text200-long-total');
  }
 }catch(error){
  fs.writeFileSync(path.join(evidence,`application-${label}-failure-${width}.json`),JSON.stringify({error:String(error),url:page.url(),modal:await page.locator('#modal').innerHTML()},null,2));await page.screenshot({path:path.join(evidence,`application-${label}-failure-${width}.png`)});throw error;
 }finally{
  if(await amount.count())await amount.evaluate((el,text)=>el.textContent=text,originalAmount);if(await phone.count())await phone.fill(originalPhone);
  await page.evaluate(()=>{const state=window.__applicationViewportAcceptance;Object.defineProperty(window,'visualViewport',state.descriptor);document.documentElement.style.fontSize=state.fontSize;document.querySelector('#modal-footer').style.paddingBottom=state.footerPadding;state.native.dispatchEvent(new Event('resize'));delete window.__applicationViewportAcceptance;});
  await settleViewport();
 }
 assert.equal(await amount.textContent(),originalAmount);assert.deepEqual(await fields(),originalFields,'viewport testing preserves the complete contact and consent draft');assert.equal(transport.calls.length,beforeRequests,'viewport/text/focus changes never invoke quote, supplier or lead operations');
 fs.writeFileSync(path.join(evidence,`application-${label}-viewport-${width}.json`),JSON.stringify({width,states,restoredAmount:originalAmount,restoredPhone:originalPhone,viewportAndTextModel:true,safeAreaPaddingModel:width<=760,physicalSafari:false,supplier_HTTP:0,real_leads:0},null,2));
};
const quoteRetryAndRoomReturnJourney=async(browser,origin,base,evidence)=>{
 const widths=[360,390,430,768,1280];
 for(let offset=0;offset<widths.length;offset+=2){
  await Promise.all(widths.slice(offset,offset+2).map(async width=>{
  const transport=fixture({tvFuel:20686}),errors=[],forbidden=[],held=new Map(),releases=[],context=await browser.newContext({viewport:{width,height:650}}),page=await context.newPage();
  const longRoom='FICTIONAL STANDARD SEA VIEW WITH SEPARATE LIVING ROOM AND PRIVATE TERRACE FOR THE EXACT SELECTED TOUR',longOperator='Вымышленный оператор · длинное каноническое название для проверки условий тура';let longStay=false;
  page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  const exact='[data-action="offer"][data-key="tourvisor%3Avisual-tv-101"]',requests=()=>transport.calls.filter(call=>call.url==='/api-v2.php'&&['tour','flights'].includes(call.action)).length;
  const hold=(action,fail=false)=>{let started,release;const pending=new Promise(resolve=>started=resolve),gate=new Promise(resolve=>release=resolve);releases.push(release);held.set(action,{started,gate,fail});return{pending,release};};
  const position=()=>page.locator('#modal-body').evaluate(body=>{
   const active=document.activeElement,rect=el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
   return{scroll:body.scrollTop,max:body.scrollHeight-body.clientHeight,focus:active.id||active.dataset.action||active.tagName,focusTop:body.contains(active)?active.getBoundingClientRect().top-body.getBoundingClientRect().top:null,body:rect(body),footer:rect(document.querySelector('#modal-footer')),modalOverflow:document.querySelector('#modal').scrollWidth>document.querySelector('#modal').clientWidth+1,bodyOverflow:body.scrollWidth>body.clientWidth+1,documentOverflow:document.documentElement.scrollWidth>innerWidth};
  });
  const bodyAnchor=async()=>{await page.locator('[data-action="change-room"]').evaluate(button=>button.focus({preventScroll:true}));await page.locator('#modal-body').evaluate(body=>body.scrollTop=Math.min(183,body.scrollHeight-body.clientHeight));return position();};
  const retainedPosition=(before,after,label,{boundedReceipt=false}={})=>{
   assert.equal(after.focus,'change-room',label+' keeps the actual body control focused at '+width);
   // Approved receipt copy can shorten the scrolling content. Only the unavoidable
   // browser clamp is allowed; an avoidable reset or unrelated anchor shift still fails.
   const expected=boundedReceipt?Math.min(before.scroll,Math.max(0,after.max)):before.scroll;
   assert(Math.abs(after.scroll-expected)<=1,label+' retains the available modal scroll at '+width);
   if(boundedReceipt){assert(after.scroll>=0&&after.scroll<=Math.max(0,after.max));assert(Math.abs(after.focusTop-(before.focusTop+before.scroll-expected))<=1,label+' moves the focused control only by the unavoidable scroll clamp at '+width);}
   assert.equal(after.modalOverflow,false);assert.equal(after.bodyOverflow,false);assert.equal(after.documentOverflow,false);
  };
  const startSearch=async()=>{await page.locator('.search-submit:not(:disabled)').waitFor();await page.locator('.search-submit').click();await page.waitForFunction(()=>document.querySelector('.hotel-card')&&document.querySelector('#search-status').hidden);};
  const openTv=async()=>{await page.locator('[data-action="all-offers"][data-id="501"]').first().click();await page.locator('#modal-body '+exact).click();await page.locator('[data-action="start-lead"]').waitFor();};
  const wholePrice=async selector=>Number((await page.locator(selector).textContent()).replace(/[^\d,.-]/g,'').replace(',','.'));
  const stay=selector=>page.locator(selector).evaluate(section=>({trip:section.querySelector('.chosen-trip').textContent.replace(/\s+/g,' ').trim(),facts:Object.fromEntries([...section.querySelectorAll('.saved-stay-summary>div')].map(row=>[row.querySelector('dt').textContent.trim(),row.querySelector('dd').textContent.trim()]))}));
  const contactStay=async expected=>{
   const observed=await page.locator('.application-review-card').evaluate(section=>{const heading=section.querySelector('.application-review-heading');return {trip:[heading.querySelector('span:not(.application-review-stay)').textContent,heading.querySelector('small').textContent].join('').replace(/\s+/g,' ').trim(),stay:heading.querySelector('.application-review-stay').textContent.trim(),facts:Object.fromEntries([...section.querySelectorAll('.saved-stay-summary>div')].map(row=>[row.querySelector('dt').textContent.trim(),row.querySelector('dd').textContent.trim()]))};});
   assert.equal(observed.trip,expected.trip,'contact summary preserves exact dates/nights/party');assert.equal(observed.stay,expected.facts['Номер']+' · '+expected.facts['Питание'],'contact summary visibly preserves the full exact room and meal');assert.equal(observed.facts['Туроператор'],expected.facts['Оператор']);assert.equal(observed.facts['Размещение'],expected.facts['Размещение']);
  };
  const flightContext=async(expected,label)=>{
   const disclosure=page.locator('.tour-flight-context');if(!await disclosure.evaluate(el=>el.open))await disclosure.locator(':scope>summary').click();const section=page.locator('.tour-flight-context .chosen-stay');assert.equal(await section.count(),1,label+' retains the canonical chosen room, meal and operator at '+width);assert.deepEqual(await stay('.tour-flight-context .chosen-stay'),expected,label+' preserves the exact stay and party');
   const boxes=await page.locator('.tour-flight-context').evaluate(context=>{const rect=el=>{const b=el.getBoundingClientRect();return{x:b.x,right:b.right,y:b.y,bottom:b.bottom,width:b.width,height:b.height};},textRects=el=>{const range=document.createRange();range.selectNodeContents(el);return[...range.getClientRects()].map(b=>({x:b.x,right:b.right,y:b.y,bottom:b.bottom,width:b.width,height:b.height}));},footer=document.querySelector('#modal-footer');return{context:rect(context),facts:[...context.querySelectorAll('dd')].map(rect),prices:[...document.querySelectorAll('.flight-option')].map(row=>({row:rect(row),price:rect(row.querySelector('.flight-price')),text:row.querySelector('.flight-price>strong').textContent,textRects:textRects(row.querySelector('.flight-price>strong'))})),footer:{box:rect(footer),total:rect(document.querySelector('#modal .footer-total')),text:document.querySelector('#flight-total').textContent,textRects:textRects(document.querySelector('#flight-total')),action:rect(footer.querySelector('[data-action="apply-flight"]')),caption:rect(document.querySelector('#modal .footer-price-status'))},bodyOverflow:document.querySelector('#modal-body').scrollWidth>document.querySelector('#modal-body').clientWidth+1,modalOverflow:document.querySelector('#modal').scrollWidth>document.querySelector('#modal').clientWidth+1,documentOverflow:document.documentElement.scrollWidth>innerWidth};});
   assert(boxes.facts.every(box=>box.height>0&&box.x>=boxes.context.x-1&&box.right<=boxes.context.right+1),label+' wraps complete stay facts inside their context at '+width);assert.equal(boxes.bodyOverflow,false);assert.equal(boxes.modalOverflow,false);assert.equal(boxes.documentOverflow,false);
   const contains=(parent,child)=>child.x>=parent.x-1&&child.right<=parent.right+1&&child.y>=parent.y-1&&child.bottom<=parent.bottom+1,intersects=(a,b)=>a.x<b.right-1&&a.right>b.x+1&&a.y<b.bottom-1&&a.bottom>b.y+1;
   for(const price of boxes.prices)assert(price.textRects.length&&price.textRects.every(text=>contains(price.price,text)&&contains(price.row,text)),label+' shows the complete row amount or unknown status at '+width+': '+JSON.stringify(price));
   const footer=boxes.footer;assert(footer.textRects.length&&footer.textRects.every(text=>contains(footer.total,text)&&!intersects(text,footer.action)&&!intersects(text,footer.caption)),label+' keeps the full footer amount clear of status and action at '+width+': '+JSON.stringify(footer));assert(contains(footer.box,footer.action)&&contains(footer.total,footer.caption),label+' keeps confirmation in footer and status within the existing price block');assert(!intersects(footer.total,footer.action)&&!intersects(footer.caption,footer.action),label+' footer siblings never overlap at '+width+': '+JSON.stringify(footer));
   assert.match(await page.locator('.flight-picker-note').textContent(),/Время местное/);assert.deepEqual(await page.locator('.flight-price>small').allTextContents(),['весь тур за всех','весь тур за всех','весь тур за всех']);return boxes;
  };
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
    if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
    try{
     const action=url.pathname==='/api-v2.php'?url.searchParams.get('action'):null,control=held.get(action),value=await transport.json(request.url(),{body:request.postData()});
     // Keep fictional transport in the existing fixture boundary: missing pair
     // money is not zero or an inherited tour total, and long stay facts retain
     // the same exact tour ID in both its listing and accepted quote.
     if(action==='flights')value.push({...value[1],price:null,forward:value[1].forward.map(leg=>({...leg,number:'TEST UNPRICED 301'})),backward:value[1].backward.map(leg=>({...leg,number:'TEST UNPRICED 302'}))});
     if(longStay&&action==='search_results')for(const hotel of value)hotel.tours=hotel.tours.map(offer=>offer.id==='visual-tv-101'?{...offer,roomType:longRoom,operator:{...offer.operator,name:longOperator}}:offer);
     if(longStay&&action==='tour'){value.roomType=longRoom;value.operator={...value.operator,name:longOperator};}
     if(control){held.delete(action);control.started();await control.gate;}
     await route.fulfill({status:control?.fail||value.ok===false?502:200,contentType:'application/json',body:JSON.stringify(control?.fail?{error:'Fictional temporary quote failure'}:value)});
    }catch(error){forbidden.push(error.message);await route.abort();}
   });
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));await startSearch();await openTv();
   // A disabled primary action yields focus to the title, then only resumes
   // if the visitor has not moved to another control during the pending step.
   const firstFailure=hold('tour',true);await page.locator('[data-action="start-lead"]').click();await firstFailure.pending;
   await page.waitForFunction(()=>document.activeElement===document.querySelector('#modal-title'));
   const pendingFooter=await position();assert.equal(pendingFooter.focus,'modal-title');assert(await page.locator('#modal-footer .primary').isDisabled());
   await page.screenshot({path:path.join(evidence,`quote-pending-action-${width}.png`)});
   firstFailure.release();await page.locator('#modal-body .error-text').waitFor();await page.waitForFunction(()=>document.activeElement?.dataset.action==='start-lead');
   assert.equal((await page.locator('#modal-body .error-text').textContent()).trim(),'Не удалось проверить цену и наличие тура. Повторите проверку.');assert.equal(await page.locator('#prototype-lead-form').count(),0);
   assert.equal(await page.locator('#modal-body .tour-selection-hint').count(),0,'one explanation per failed quote');
   assert.equal((await page.locator('#modal-footer').innerText()).match(/Цена из выдачи/g)?.length,1);
   const resumedFooter=await position();assert.equal(resumedFooter.focus,'start-lead');assert.equal(await page.locator('[data-action="start-lead"]').isDisabled(),false);
   const movedFailure=hold('tour',true);await page.locator('[data-action="start-lead"]').click();await movedFailure.pending;
   await page.waitForFunction(()=>document.activeElement===document.querySelector('#modal-title'));
   const movedBefore=await bodyAnchor();assert(movedBefore.scroll>0,'the body anchor exercises real scroll at '+width);movedFailure.release();await page.locator('#modal-body .error-text').waitFor();
   const movedAfter=await position();retainedPosition(movedBefore,movedAfter,'User-moved pending failure');
   await page.screenshot({path:path.join(evidence,`quote-retry-error-${width}.png`)});
   const successfulRetry=hold('tour'),beforeRetry=requests();await page.locator('[data-action="start-lead"]').click();await successfulRetry.pending;successfulRetry.release();
   await page.locator('#prototype-lead-form').waitFor();assert.equal(await page.locator('#modal-body .error-text').count(),0);assert.equal(await wholePrice('#modal-footer .footer-total strong'),120000);assert.equal(requests(),beforeRetry+1,'explicit retry quotes only once');
   await page.screenshot({path:path.join(evidence,`quote-retry-application-${width}.png`)});
   await page.locator('#modal-back').click();assert.equal(await page.locator('#modal-body .error-text').count(),0);assert.equal(await page.locator('[data-action="confirm-tour"]').isDisabled(),false);assert.equal(await page.locator('[data-action="start-lead"]').count(),0);
   assert.equal(await page.locator('#modal').getAttribute('data-offer-key'),'tourvisor%3Avisual-tv-101');
   await page.locator('[data-action="close-modal"]').click();await editResultSearch(page,width);await startSearch();await openTv();
   // Hold flights separately: these assertions observe the same offer redraw,
   // before its intentional transition to the actual flight picker.
   const chosenStay=await stay('.tour-main-details>.chosen-stay');assert.equal(chosenStay.facts['Номер'],'STANDARD SEA VIEW');assert.equal(chosenStay.facts['Питание'],'Всё включено');assert.equal(chosenStay.facts['Оператор'],'ANEX');assert.match(chosenStay.trip,/7 ночей/);assert.match(chosenStay.trip,/2 взр\./);
   const successfulQuote=hold('tour'),pendingFlights=hold('flights');await page.locator('[data-action="start-tour-flights"]').click();await successfulQuote.pending;
   const receiptBefore=await bodyAnchor();assert(receiptBefore.scroll>0);successfulQuote.release();await pendingFlights.pending;
   await page.waitForFunction(()=>document.querySelector('.flight-summary [role="status"]')?.textContent.includes('Загружаем варианты рейсов'));
   const receiptAfter=await position();
   fs.writeFileSync(path.join(evidence,`quote-receipt-position-${width}.json`),JSON.stringify({before:receiptBefore,after:receiptAfter,expectedScroll:Math.min(receiptBefore.scroll,Math.max(0,receiptAfter.max))},null,2));
   retainedPosition(receiptBefore,receiptAfter,'Successful same-offer receipt',{boundedReceipt:true});assert.equal(await page.locator('#modal').getAttribute('data-offer-key'),'tourvisor%3Avisual-tv-101');assert.equal(await page.locator('[name="flight-pair"]').count(),0);
   await page.screenshot({path:path.join(evidence,`quote-same-offer-position-${width}.png`)});
   pendingFlights.release();await page.locator('[name="flight-pair"][value="0"]').waitFor();assert.equal(await page.locator('#modal-body').evaluate(body=>body.scrollTop),0,'new flight step resets its own scroll');assert.equal(await page.locator('#modal-title').evaluate(title=>title===document.activeElement),true);
   const beforeLocalFlights=requests(),contextA=await flightContext(chosenStay,'TV pair A');assert.equal(await wholePrice('#flight-total'),120000);assert.equal(await page.locator('[name="flight-pair"][value="0"]').isChecked(),true);await page.screenshot({path:path.join(evidence,`tv-flight-context-A-${width}.png`)});
   await page.locator('[name="flight-pair"][value="1"]').check();const contextB=await flightContext(chosenStay,'TV draft pair B');assert.equal(await wholePrice('#flight-total'),133500.5);assert.equal(await page.locator('[name="flight-pair"][value="1"]').evaluate(input=>document.activeElement===input),true);assert.equal(requests(),beforeLocalFlights,'local TV pair selection never quotes or loads another flight batch');await page.screenshot({path:path.join(evidence,`tv-flight-context-B-${width}.png`)});
   await page.locator('#modal-back').click();assert.equal(await wholePrice('#detail-total'),120000,'Cancel keeps the applied A whole-tour total');assert.deepEqual(await stay('.tour-main-details>.chosen-stay'),chosenStay);
   await page.locator('[data-action="choose-flight"]').click();await page.locator('[name="flight-pair"][value="0"]').waitFor();assert.equal(await page.locator('[name="flight-pair"][value="0"]').isChecked(),true,'Cancel restores applied pair A');await flightContext(chosenStay,'TV cancelled draft');
   await page.locator('[name="flight-pair"][value="1"]').check();await page.locator('[data-action="apply-flight"]').click();await page.locator('[data-action="confirm-tour"]').click();await page.locator('#prototype-lead-form').waitFor();assert.equal(await wholePrice('#modal-footer .footer-total strong'),133500.5,'B authoritative total includes fuel without adding it again');await page.locator('.application-review').evaluate(el=>{el.open=true;});await contactStay(chosenStay);assert.match(await page.locator('.summary-flight-details').textContent(),/TEST201/);assert.match(await page.locator('.summary-flight-details').textContent(),/TEST202/);
   await applicationViewportLayout(page,width,transport,evidence,'TV');
   await page.locator('#modal-back').click();assert.equal(await wholePrice('#detail-total'),133500.5);assert.deepEqual(await stay('.tour-main-details>.chosen-stay'),chosenStay);await page.locator('[data-action="choose-flight"]').click();await page.locator('[name="flight-pair"][value="1"]').waitFor();assert.equal(await page.locator('[name="flight-pair"][value="1"]').isChecked(),true);await flightContext(chosenStay,'TV application return');
   await page.locator('[name="flight-pair"][value="2"]').check();const unknownContext=await flightContext(chosenStay,'TV pair without money');assert.equal(await page.locator('#flight-total').textContent(),'Цена уточняется');assert.equal(await page.locator('.flight-option[data-flight-index="2"] .flight-price>strong').textContent(),'Цена уточняется');assert.equal(await page.locator('[data-action="apply-flight"]').isDisabled(),false);assert.equal(await page.locator('[data-action="apply-flight"]').textContent(),'Оставить рейс менеджеру');assert.equal(await page.locator('#flight-price-change').textContent(),'Цена пары не подтверждена');assert.doesNotMatch(await page.locator('#modal-footer').textContent(),/133\s*500|120\s*000/);assert.equal(await page.locator('[name="flight-pair"][value="2"]').evaluate(input=>document.activeElement===input),true);await page.screenshot({path:path.join(evidence,`tv-flight-context-unknown-${width}.png`)});
   if(width===360){
    const beforeShort=requests();await page.setViewportSize({width,height:480});
    await page.waitForFunction(()=>document.querySelector('#modal').classList.contains('tour-scrolling-price')&&document.querySelector('#modal .footer-total').parentElement===document.querySelector('#modal-body'));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const short=await page.locator('#modal').evaluate(modal=>{const body=modal.querySelector('#modal-body'),footer=modal.querySelector('#modal-footer'),price=modal.querySelector('.footer-total'),input=modal.querySelector('[name="flight-pair"]:checked'),action=footer.querySelector('[data-action="apply-flight"]'),rect=el=>{const r=el.getBoundingClientRect();return{top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height};};return{body:rect(body),footer:rect(footer),action:rect(action),selected:rect(input),priceInBody:price.parentElement===body,bodyHeight:body.clientHeight,caption:modal.querySelector('#flight-price-change').textContent,checkedPair:input.value,documentOverflow:document.documentElement.scrollWidth>innerWidth,modalOverflow:modal.scrollWidth>modal.clientWidth+1};});
    assert(short.priceInBody&&short.bodyHeight>=280,'short flight viewport reserves the existing280px list allowance');assert.equal(short.checkedPair,'2');assert.equal(short.caption,'Цена пары не подтверждена');assert.equal(short.documentOverflow,false);assert.equal(short.modalOverflow,false);assert(short.action.height>=44&&short.action.top>=short.footer.top-1&&short.action.bottom<=480+1,'short manager action stays available');assert(short.selected.top>=short.body.top-1&&short.selected.bottom<=short.body.bottom+1,'selected unknown pair remains visible in the short list');assert.equal(requests(),beforeShort,'short viewport never loads another quote/flight batch');
    await page.screenshot({path:path.join(evidence,'site195-flight-unknown-short-360x480.png')});fs.writeFileSync(path.join(evidence,'site195-flight-unknown-short-360x480.json'),JSON.stringify({width,height:480,...short,supplier_HTTP:0,real_leads:0,physicalSafari:false},null,2));
    await page.setViewportSize({width,height:650});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   }
   await page.locator('#modal-back').click();assert.equal(await wholePrice('#detail-total'),133500.5,'unknown draft cannot replace applied B');await page.locator('[data-action="choose-flight"]').click();await page.locator('[name="flight-pair"][value="1"]').waitFor();assert.equal(await page.locator('[name="flight-pair"][value="1"]').isChecked(),true);await flightContext(chosenStay,'TV unknown Cancel');await page.locator('#modal-back').click();assert.equal(requests(),beforeLocalFlights,'TV Cancel, Apply, application Back and warm reopen remain local');
   await page.locator('[data-action="close-modal"]').click();await editResultSearch(page,width);transport.state.wideFacets=true;await startSearch();
   await page.locator('[data-action="hotel-details"][data-id="501"]').first().click();const room=page.locator('.hotel-room-card[data-room="STANDARD SEA VIEW"]');if(await room.evaluate(el=>el.tagName==='DETAILS'&&!el.open))await room.locator(':scope>summary').click();const roomOffer=room.locator(exact.replace('data-action="offer"','data-action="select-hotel-offer"'));await roomOffer.click();await page.locator('#prototype-lead-form').waitFor();await page.locator('#modal-back').click();await room.locator(exact).click();
   await page.locator('[data-action="retry-flights"]').click();await page.locator('[name="flight-pair"][value="1"]').check();assert.equal(await wholePrice('#flight-total'),133500.5);await page.locator('[data-action="apply-flight"]').click();await page.locator('[data-action="confirm-tour"]').click();await page.locator('#prototype-lead-form').waitFor();assert.equal(await wholePrice('#modal-footer .footer-total strong'),133500.5);
   await page.locator('#modal-back').click();assert.equal(await wholePrice('#detail-total'),133500.5);assert.match(await page.locator('.flight-summary').textContent(),/TEST201/);const beforeRoomReturn=requests();
   await page.locator('[data-action="change-room"]').click();await page.locator('#hotel-room-count').waitFor();assert(await room.evaluate(el=>el.tagName!=='DETAILS'||el.open));assert.equal(requests(),beforeRoomReturn);
   assert.equal(await roomOffer.evaluate(button=>button===document.activeElement),true,'room return focuses the same exact tour');await roomOffer.click();await page.locator('#prototype-lead-form').waitFor();assert.equal(await wholePrice('#modal-footer .footer-total strong'),133500.5);await page.locator('#modal-back').click();await room.locator(exact).click();assert.equal(await wholePrice('#detail-total'),133500.5);assert.match(await page.locator('.flight-summary').textContent(),/TEST201/);assert.equal(requests(),beforeRoomReturn,'room return and exact reopen never quote or load flights');
   await page.locator('[data-action="choose-flight"]').click();assert.equal(await page.locator('[name="flight-pair"][value="1"]').isChecked(),true);await page.locator('#modal-back').click();assert.equal(await wholePrice('#detail-total'),133500.5);
   await page.screenshot({path:path.join(evidence,`hotel-room-selected-return-${width}.png`)});
   await page.locator('[data-action="close-modal"]').click();await page.locator('[data-action="all-offers"][data-id="501"]').first().click();const selected=page.locator('.grouped-offer.is-selected[data-offer-key="tourvisor%3Avisual-tv-101"]');await selected.waitFor();assert.match(await selected.locator('.offer-selected').textContent(),/Выбран/);assert.equal(await wholePrice('.grouped-offer.is-selected .offer-price>strong'),133500.5);await selected.locator(exact).click();assert.equal(await wholePrice('#detail-total'),133500.5);assert.equal(requests(),beforeRoomReturn);
   await page.locator('[data-action="change-room"]').click();await page.locator('#offer-count').waitFor();
   // Returning from the explicit flat offer list keeps that list as the choice owner.
   await page.locator('#modal-body [data-action="offer"][data-key="tourvisor%3Aoperator-tour-0"]').click();assert.equal(await page.locator('#modal').getAttribute('data-offer-key'),'tourvisor%3Aoperator-tour-0');assert.equal(await page.locator('#modal-body').evaluate(body=>body.scrollTop),0);assert.equal(await page.locator('#modal-title').evaluate(title=>title===document.activeElement),true);assert.equal(await wholePrice('#detail-total'),120000);assert.equal(requests(),beforeRoomReturn,'opening an independent offer is passive');
   await page.locator('[data-action="close-modal"]').click();await editResultSearch(page,width);transport.state.wideFacets=false;longStay=true;await startSearch();await openTv();const longChosenStay=await stay('.tour-main-details>.chosen-stay');assert.equal(longChosenStay.facts['Номер'],longRoom);assert.equal(longChosenStay.facts['Оператор'],longOperator);await page.locator('[data-action="start-tour-flights"]').click();await page.locator('[name="flight-pair"][value="0"]').waitFor();const longContext=await flightContext(longChosenStay,'TV long canonical stay');await page.screenshot({path:path.join(evidence,`tv-flight-context-long-${width}.png`)});
   const longBefore=requests();await page.locator('[name="flight-pair"][value="1"]').check();assert.equal(await page.locator('[name="flight-pair"][value="1"]').evaluate(input=>document.activeElement===input),true);assert.equal(await wholePrice('#flight-total'),133500.5);await flightContext(longChosenStay,'TV long stay selected B');const longPosition=await position();assert.equal(longPosition.modalOverflow,false);assert.equal(longPosition.bodyOverflow,false);assert.equal(longPosition.documentOverflow,false);assert(longPosition.footer.bottom<=650+1,'TV footer remains accessible while the long context scrolls');await page.screenshot({path:path.join(evidence,`tv-flight-context-long-selected-${width}.png`)});await page.locator('[data-action="apply-flight"]').click();await page.locator('[data-action="confirm-tour"]').click();await page.locator('#prototype-lead-form').waitFor();await page.locator('.application-review').evaluate(el=>{el.open=true;});await contactStay(longChosenStay);assert.equal(await wholePrice('#modal-footer .footer-total strong'),133500.5);await page.locator('#modal-back').click();assert.deepEqual(await stay('.tour-main-details>.chosen-stay'),longChosenStay);assert.equal(await wholePrice('#detail-total'),133500.5);assert.equal(requests(),longBefore);
   // Approved191 continuation uses the same canonical TV pair graph and no transport.
   const beforeManager=requests();await page.locator('[data-action="choose-flight"]').click();await page.locator('[name="flight-pair"][value="2"]').check();await page.locator('[data-action="apply-flight"]').click();
   assert.equal(await wholePrice('#detail-total'),120000,'manager keeps checked offer, not unknown or old pair B');assert.match(await page.locator('.flight-summary').textContent(),/Рейс уточнит менеджер/);assert.equal(await page.locator('.saved-flight-notice').count(),0);
   await page.screenshot({path:path.join(evidence,`site191-manager-tour-${width}.png`)});
   await page.locator('[data-action="confirm-tour"]').click();await page.locator('#prototype-lead-form').waitFor();await page.locator('[name="phone"]').fill('79991234567');assert.equal(await wholePrice('#modal-footer .footer-total strong'),120000);
   await page.screenshot({path:path.join(evidence,`site191-manager-contact-${width}.png`)});await page.locator('#modal-back').click();await page.locator('[data-action="choose-flight"]').click();
   assert.equal(await page.locator('[name="flight-pair"]:checked').count(),0,'manager reopen never guesses pair0');assert.equal(await page.locator('#flight-total').textContent(),'Выберите пару');assert.equal(await page.locator('[data-action="apply-flight"]').isDisabled(),true);
   await page.screenshot({path:path.join(evidence,`site191-manager-reopen-${width}.png`)});
   await page.locator('[name="flight-pair"][value="0"]').check();await page.locator('[data-action="apply-flight"]').click();assert.match(await page.locator('.flight-summary').textContent(),/TEST101/);assert.doesNotMatch(await page.locator('.flight-summary').textContent(),/Рейс уточнит менеджер/);
   await page.locator('[data-action="confirm-tour"]').click();await page.locator('#prototype-lead-form').waitFor();assert.equal(await page.locator('[name="phone"]').inputValue(),'79991234567');assert.equal(await page.locator('[name="consent"]').isChecked(),false);assert.equal(requests(),beforeManager,'manager/Back/explicit0 spend no quote/flight transport');
   await page.screenshot({path:path.join(evidence,`site191-manager-known-contact-${width}.png`)});
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   fs.writeFileSync(path.join(evidence,`quote-retry-room-return-${width}.json`),JSON.stringify({width,height:650,pendingFooter,resumedFooter,movedBefore,movedAfter,receiptBefore,receiptAfter,successful_retry_application:true,whole_tour_total:133500.5,selected_pair:'1',room_return_and_reopen_requests:0,selected_marker:true,new_offer_reset:true,supplier_HTTP:0,real_leads:0,physicalSafari:false},null,2));
   fs.writeFileSync(path.join(evidence,`tv-flight-context-${width}.json`),JSON.stringify({width,height:650,chosenStay,contextA,contextB,unknownContext,longChosenStay,longContext,longPosition,whole_tour_A:120000,whole_tour_B:133500.5,fuel_already_in_total:20686,local_pair_cancel_apply_return_requests:0,unknown_price:null,unknown_pair_not_committed:true,explicit_manager_handoff:true,unknown_cancel_retains_B:true,supplier_HTTP:0,real_leads:0,physicalSafari:false},null,2));
  }finally{for(const release of releases)release();await context.close();}
  }));
 }
 console.log('PASS compiled quote retry and room return: five widths, conditional focus/scroll retention, exact pair/whole total, passive reopen and independent offer');
};
const appliedSummaryControls=async(page,width,transport,evidence)=>{
 const summary=page.locator('#applied-search'),starts=transport.calls.filter(c=>c.action==='search_start').length;
 const originalCards=await page.locator('#cards').innerHTML(),originalURL=page.url();
 await editResultSearch(page,width);
 const formValueStates=[];
 const formValues=async label=>{
  if(width!==390)return;
  for(const viewportWidth of [360,390,430,768,1280]){
   await page.setViewportSize({width:viewportWidth,height:900});await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const measure=()=>page.locator('#search-form .quick-field').evaluateAll(buttons=>{
    const rect=el=>{const b=el.getBoundingClientRect();return{x:b.x,y:b.y,right:b.right,bottom:b.bottom,width:b.width,height:b.height};};
    return{fields:buttons.map(button=>{const value=button.querySelector('strong'),range=document.createRange();range.selectNodeContents(value);return{button:rect(button),label:rect(button.querySelector('span')),value:rect(value),text:value.textContent,textRects:[...range.getClientRects()].map(b=>({x:b.x,y:b.y,right:b.right,bottom:b.bottom})),overflow:button.scrollWidth>button.clientWidth+1};}),documentOverflow:document.documentElement.scrollWidth>innerWidth};
   });
   const boxes=await measure();assert.equal(boxes.fields.length,2);assert.equal(boxes.documentOverflow,false,label+' has no horizontal form overflow at '+viewportWidth);
   for(const field of boxes.fields){assert(field.button.width>=44&&field.button.height>=44,label+' retains the whole row click target');assert.equal(field.overflow,false);assert(field.textRects.length&&field.textRects.every(text=>text.x>=field.button.x-1&&text.right<=field.button.right+1&&text.y>=field.button.y-1&&text.bottom<=field.button.bottom+1),label+' keeps complete value text inside its control at '+viewportWidth);}
   if(viewportWidth<=760){
    const [meal,budget]=boxes.fields;
    const stars=await page.locator('#quick-stars').boundingBox();
    const submit=await page.locator('#search-form .search-submit').boundingBox();
    assert(meal.button.y>=stars.y+stars.height-1&&submit.y>=Math.max(meal.button.bottom,budget.button.bottom)-1,'mobile order is stars, meal and budget together, then Find');
    assert(Math.abs(meal.button.y-budget.button.y)<=1&&budget.button.x>=meal.button.right-1,'whole-party budget is beside meal at '+viewportWidth);
    assert.equal(await page.locator('.search-primary #quick-budget').count(),0,'budget does not join the primary trip controls');
   }
   formValueStates.push({label,width:viewportWidth,...boxes});await page.screenshot({path:path.join(evidence,`form-values-${label}-${viewportWidth}.png`)});
  }
  await page.setViewportSize({width,height:900});
 };
 await formValues('default');
 await page.locator('#quick-stars [data-value="5"]').click();
 assert.equal(await page.locator('#quick-stars [data-value="5"]').getAttribute('aria-pressed'),'true','approved form displays selected stars');
 await page.locator('#quick-meal').click();
 const choice=page.locator('[data-meal-choice]:not([value=""])').first(),mealValue=await choice.getAttribute('value');
 await choice.check();await page.locator('[data-action="apply-meals"]').click();
 assert((await page.locator('#meal-label').textContent()).includes(mealValue),'approved form displays selected meal');
 await page.locator('#quick-budget').click();await page.locator('#budget-min').fill('');await page.locator('#budget-max').fill('200000');await page.locator('[data-action="apply-budget"]').click();
 assert.match(await page.locator('#budget-label').textContent(),/200\s*000/,'approved form displays the total budget');
 if(width<=760){
  const budget=page.locator('#quick-budget');
  assert(await budget.isVisible(),'the applied budget remains directly available');
  assert((await page.locator('#quick-meal').innerText()).includes(mealValue),'the chosen meal remains visible in its own control');
  assert(!(await budget.innerText()).includes(mealValue),'the secondary budget action describes only the budget');
  assert.match(await budget.innerText(),/200\s*000/,'the compact action retains the applied whole-party budget');
 }
 await formValues('applied');
 if(width===390){
  await page.setViewportSize({width:360,height:900});
  const boxes=await page.locator('#search-form .quick-field').evaluateAll(buttons=>buttons.map(el=>{const b=el.getBoundingClientRect();return{x:b.x,y:b.y,right:b.right,bottom:b.bottom,width:b.width};}));
  assert.equal(boxes.length,2);assert(boxes.every(b=>b.x>=0&&b.right<=360),'meal and total budget fit360px');
  await page.screenshot({path:path.join(evidence,'approved-form-360.png')});await page.setViewportSize({width,height:900});
 }
 await page.locator('#quick-budget').click();await page.locator('#budget-max').fill('999999');await page.locator('#inline-search-budget [data-action="cancel-inline-search-picker"]').click();
 assert.match(await page.locator('#budget-label').textContent(),/200\s*000/,'cancelled budget does not replace the applied value');
 await formValues('cancelled');
 if(width===390){
  await page.locator('#quick-budget').click();await page.locator('#budget-min').fill('1234567');await page.locator('#budget-max').fill('9999999');await page.locator('[data-action="apply-budget"]').click();
  assert.match((await page.locator('#budget-label').textContent()).replace(/\s/g,''),/1234567.*9999999/,'complete long applied range is retained');await formValues('long-range');
  await page.locator('#quick-budget').click();assert.equal(await page.locator('#budget-min').inputValue(),'1234567');assert.equal(await page.locator('#budget-max').inputValue(),'9999999');await page.locator('#inline-search-budget [data-action="cancel-inline-search-picker"]').click();
 }
 await page.locator('#quick-budget').click();await page.locator('#budget-min').fill('');await page.locator('#budget-max').fill('');await page.locator('[data-action="apply-budget"]').click();
 await page.locator('#quick-meal').click();await page.locator('[data-meal-choice][value=""]').check();await page.locator('[data-action="apply-meals"]').click();
 await page.locator('#quick-stars [data-action="any-stars"]').click();
 assert.equal(await page.locator('#quick-stars [data-action="any-stars"]').getAttribute('aria-pressed'),'true');assert.match(await page.locator('#meal-label').textContent(),/Любое/);assert.match(await page.locator('#budget-label').textContent(),/Без ограничений/);
 await formValues('reset');
 if(width===390){
  fs.writeFileSync(path.join(evidence,'form-value-alignment.json'),JSON.stringify({states:formValueStates,framesArchive:'form-values.tar.xz',engine:'Chromium',savedFictionalTransport:true,physicalSafari:false,supplier_HTTP:0,real_leads:0},null,2));
  require('./search3-visual-form-values-archive.cjs')(evidence,formValueStates);
 }
 await page.locator('#search-return').click();
 assert.equal(await page.locator('#cards').innerHTML(),originalCards,'cancelled form keeps the complete saved results');assert.equal(page.url(),originalURL,'cancelled form preserves URL');
 assert.equal(transport.calls.filter(c=>c.action==='search_start').length,starts,'form filter edits never repeat supplier search');
};
const contactLayout=async(page,width,provider)=>{
 const fields=await page.locator('#prototype-lead-form>.form-row').first().locator('label').evaluateAll(labels=>labels.map(label=>{const box=label.getBoundingClientRect();return{x:box.x,y:box.y,width:box.width,height:box.height};}));
 assert.equal(fields.length,2,provider+' keeps name and phone fields');
 if(width<=760){assert(Math.abs(fields[0].x-fields[1].x)<1,provider+' fields align in one mobile column');assert(fields[1].y>=fields[0].y+fields[0].height,provider+' fields stack without overlap');assert(fields.every(field=>field.width>300),provider+' fields use the available mobile width');}
 else assert(fields[1].x>=fields[0].x+fields[0].width,provider+' keeps two contact columns on tablet/desktop');
};
const mobileFooterLayout=async(page,width)=>{
 if(width!==390)return;
 const verify=async()=>{
  const boxes=await page.locator('#modal-footer').evaluate(footer=>{
   const total=footer.querySelector('.footer-total'),price=total.querySelector('strong'),caption=total.querySelector('small'),button=footer.querySelector('.primary'),rect=el=>{const b=el.getBoundingClientRect();return{x:b.x,y:b.y,right:b.right,width:b.width,height:b.height,bottom:b.bottom};},textRects=el=>{const range=document.createRange();range.selectNodeContents(el);return[...range.getClientRects()].map(b=>({x:b.x,y:b.y,right:b.right,bottom:b.bottom}));};
   return{hidden:footer.hidden,display:getComputedStyle(footer).display,total:rect(total),price:rect(price),amountRects:textRects(price),caption:rect(caption),captionRects:textRects(caption),button:rect(button),nowrap:getComputedStyle(price).whiteSpace};
  });
  assert.equal(boxes.hidden,false,'visible tour footer remains visible');
  assert(boxes.button.y>=boxes.total.bottom,'mobile action is below price and status');
  assert(Math.abs(boxes.button.x-boxes.total.x)<1&&Math.abs(boxes.button.width-boxes.total.width)<1,'mobile action uses the full available row');
  assert.equal(boxes.nowrap,'normal','the approved amount owner permits complete wrapping when needed');
  const contains=(parent,r)=>r.x>=parent.x-1&&r.right<=parent.right+1&&r.y>=parent.y-1&&r.bottom<=parent.bottom+1,intersects=(a,b)=>a.x<b.right-1&&a.right>b.x+1&&a.y<b.bottom-1&&a.bottom>b.y+1;
  assert(boxes.amountRects.length&&boxes.amountRects.every(r=>contains(boxes.price,r)&&contains(boxes.total,r)&&!intersects(r,boxes.caption)),'complete amount stays clear of its price status');
  assert(boxes.captionRects.every(r=>contains(boxes.caption,r)),'complete price status wraps inside its own cell');
  assert(boxes.price.x+boxes.price.width<=boxes.total.x+boxes.total.width+1,'whole price fits in the footer');
 };
 await verify();await page.setViewportSize({width:360,height:900});
 try{await verify();await page.screenshot({path:path.join(evidence,'tour-footer-360.png')});}
 finally{await page.setViewportSize({width,height:900});}
};
const mobileQuickFieldLayout=async(page,width)=>{
 if(width!==390)return;
 await page.setViewportSize({width:360,height:900});
 try{
  const boxes=await page.locator('#quick-budget').evaluate(field=>{
   const rect=el=>{const b=el.getBoundingClientRect();return{x:b.x,y:b.y,width:b.width,height:b.height,right:b.right,bottom:b.bottom};},value=field.querySelector('strong'),label=field.querySelector('span:not(.chevron)'),arrow=field.querySelector('.chevron');
   const range=document.createRange();range.selectNodeContents(value);const textBox=range.getBoundingClientRect();
   return{field:rect(field),value:rect(value),label:rect(label),arrow:rect(arrow),textRight:textBox.right,text:value.textContent};
  });
  assert(boxes.field.x>=0&&boxes.field.right<=360&&boxes.field.height>=44,'budget is a tappable mobile field');
  assert(boxes.value.y>=boxes.label.bottom-1,'the budget value appears below its label');
  assert(boxes.arrow.x>=boxes.textRight-1,'chevron stays beside the approved value text without overlap');
  assert(boxes.value.x>=boxes.field.x&&boxes.value.right<=boxes.field.right&&boxes.value.bottom<=boxes.field.bottom,'whole budget value stays inside its field');
 }finally{await page.setViewportSize({width,height:900});}
};
const hotelPickerBlock=async(page,width,transport,origin,base,evidence)=>{
 transport.state.hotelCatalogue=hotelCatalogue();
 await page.addInitScript(()=>{const viewport=new EventTarget();viewport.height=innerHeight;viewport.offsetTop=0;Object.defineProperty(window,'visualViewport',{value:viewport,configurable:true});window.__hotelViewport=viewport;});
 await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));
 await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);
 const starts=()=>transport.calls.filter(c=>c.action==='search_start').length,beforeStarts=starts();
 const fields=()=>page.evaluate(()=>['#dates-label','#nights-label','#guests-label','#origin'].map(s=>{const el=document.querySelector(s);return el.value||el.textContent;}));
 const beforeTrip=await fields();
 await page.locator('#search-form [data-action="destination"]').click();await page.locator('#destination-query').fill('Rix');
 await page.waitForFunction(()=>document.querySelectorAll('.destination-hotel').length===8&&document.querySelector('#destination-query').getAttribute('aria-busy')==='false');
 assert.equal(await page.locator('.destination-hotel img').count(),7);assert.match(await page.locator('#destination-scope').textContent(),/Турция/);
 await page.waitForFunction(()=>document.querySelector('.destination-hotel-image[src$="/test-missing-photo.svg"]')?.hidden===true);
 assert.equal(await page.locator('.destination-hotel[data-id="2003"] img').count(),0,'absent photo uses the placeholder');
 await page.screenshot({path:path.join(evidence,`hotel-picker-photos-${width}.png`)});
 const focusedHotel=page.locator('#destination-hotel-2001');
 await focusedHotel.focus();await focusedHotel.press('Space');
 await page.waitForFunction(()=>document.querySelector('#destination-hotel-2001')?.getAttribute('aria-pressed')==='true');
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await focusedHotel.evaluate(el=>document.activeElement===el),true,'keyboard selection and later region paint retain exact row focus');
 await page.screenshot({path:path.join(evidence,`hotel-picker-focus-${width}.png`)});
 await focusedHotel.press('Space');
 await page.waitForFunction(()=>document.querySelector('#destination-hotel-2001')?.getAttribute('aria-pressed')==='false');
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await focusedHotel.evaluate(el=>document.activeElement===el),true,'keyboard deselection retains its row');
 for(const id of [2001,2002,2003])await page.locator('#destination-hotel-'+id).press('Space');
 const countryDisclosure=page.locator('[data-action="destination-countries"]');
 await countryDisclosure.press('Space');
 assert.equal(await countryDisclosure.getAttribute('aria-expanded'),'true');assert.equal(await countryDisclosure.evaluate(el=>document.activeElement===el),true,'opening country disclosure retains keyboard focus');
 assert.equal(await page.locator('#destination-query').inputValue(),'Rix');assert.deepEqual(await page.locator('[data-action="destination-remove"]').evaluateAll(rows=>rows.map(row=>row.dataset.id)),['2001','2002','2003'],'country disclosure preserves exact draft IDs');
 await page.screenshot({path:path.join(evidence,`hotel-picker-country-disclosure-focus-${width}.png`)});
 await countryDisclosure.press('Space');
 assert.equal(await countryDisclosure.getAttribute('aria-expanded'),'false');assert.equal(await countryDisclosure.evaluate(el=>document.activeElement===el),true,'closing country disclosure retains keyboard focus');
 if(await page.locator('#destination-selection:not([open])>summary').count())await page.locator('#destination-selection>summary').click();
 const chip=id=>page.locator('[data-action="destination-remove"][data-id="'+id+'"]');
 let releaseHotelLookup;transport.state.hotelLookupGates['4']=new Promise(resolve=>{releaseHotelLookup=resolve;});
 try{
  await page.locator('#destination-query').fill('Rixo');
  await page.waitForFunction(()=>document.querySelector('#destination-query').getAttribute('aria-busy')==='true');
  await chip(2002).press('Space');
  assert.equal(await chip(2003).evaluate(el=>document.activeElement===el),true,'removing a middle chip retains focus on the next chip');
  releaseHotelLookup();
  await page.waitForFunction(()=>document.querySelector('#destination-query').getAttribute('aria-busy')==='false');
  assert.equal(await chip(2003).evaluate(el=>document.activeElement===el),true,'late catalogue completion retains the remaining exact chip focus');
 }finally{releaseHotelLookup();delete transport.state.hotelLookupGates['4'];}
 assert.deepEqual(await page.locator('[data-action="destination-remove"]').evaluateAll(rows=>rows.map(row=>row.dataset.id)),['2001','2003']);
 await chip(2003).press('Space');
 assert.equal(await chip(2001).evaluate(el=>document.activeElement===el),true,'removing the trailing chip retains focus on the preceding chip');
 await chip(2001).press('Space');
 assert.equal(await page.locator('[data-action="apply-destination"]').evaluate(el=>document.activeElement===el),true,'removing the final chip keeps confirmation focused');
 assert.equal(await page.locator('[data-action="destination-remove"]').count(),0);
 await page.locator('#destination-query').fill('Rix');await page.waitForFunction(()=>document.querySelector('#destination-query').getAttribute('aria-busy')==='false');
 if(width<=760){
  const viewport=async(height,offsetTop=0)=>page.evaluate(({height,offsetTop})=>{Object.assign(window.__hotelViewport,{height,offsetTop});window.__hotelViewport.dispatchEvent(new Event('resize'));},{height,offsetTop});
  const geometry=()=>page.locator('#modal').evaluate(modal=>{const rect=el=>{const b=el.getBoundingClientRect();return{top:b.top,bottom:b.bottom,height:b.height,right:b.right,left:b.left};};return{modal:rect(modal),body:rect(document.querySelector('#modal-body')),footer:rect(document.querySelector('#modal-footer')),action:rect(document.querySelector('[data-action="apply-destination"]')),input:rect(document.querySelector('#destination-query')),rows:[...document.querySelectorAll('.destination-hotel')].slice(0,3).map(rect),width:modal.clientWidth,scrollWidth:modal.scrollWidth};});
  await viewport(460);await page.waitForFunction(()=>document.querySelector('#modal').classList.contains('destination-keyboard'));
  const boxes=await geometry();assert(boxes.modal.top>=0&&boxes.modal.bottom<=460,'picker stays wholly above the simulated keyboard');assert(boxes.footer.bottom<=460&&boxes.action.height>=44,'confirmation remains visible with a touch target');assert(boxes.input.height>=44);assert(boxes.rows.every(row=>row.bottom<=boxes.body.bottom),'three exact hotel rows remain visible above the keyboard');assert.equal(boxes.scrollWidth<=boxes.width+1,true);
  await page.screenshot({path:path.join(evidence,`hotel-picker-keyboard-${width}.png`)});
  await viewport(460,24);const moved=await geometry();assert(moved.modal.top>=24&&moved.modal.bottom<=484,'panned visual viewport remains bounded');
  await viewport(900);assert.equal(await page.locator('#modal').evaluate(el=>el.classList.contains('destination-keyboard')),false);
  fs.writeFileSync(path.join(evidence,`hotel-picker-keyboard-${width}.json`),JSON.stringify({simulated:true,physicalSafari:false,boxes,panned:moved},null,2));
 }
 await page.locator('[data-action="destination-more-hotels"]').click();assert.equal(await page.locator('.destination-hotel').count(),10);
 transport.state.catalogueAliases={2004:['контрольный псевдоним'],2005:['контрольный псевдоним']};await page.locator('#destination-query').fill('контрольный псевдоним');await page.waitForFunction(()=>document.querySelectorAll('.destination-hotel').length===2&&document.querySelector('#destination-query').getAttribute('aria-busy')==='false');
 assert.deepEqual(await page.locator('.destination-hotel').evaluateAll(rows=>rows.map(row=>row.dataset.id)),['2004','2005'],'server alias matches retain exact canonical identities');await page.locator('[data-action="destination-hotel"][data-id="2004"]').click();await page.locator('[data-action="destination-hotel"][data-id="2005"]').click();assert.match(await page.locator('[data-action="apply-destination"]').textContent(),/Выбрать отели \(2\)/);
 await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');assert.deepEqual(await fields(),beforeTrip);await page.goForward();await page.waitForFunction(()=>document.querySelector('#modal').open&&document.querySelectorAll('.destination-hotel[aria-pressed="true"]').length===2&&document.querySelector('#destination-query').getAttribute('aria-busy')==='false');
 await page.screenshot({path:path.join(evidence,`hotel-picker-alias-${width}.png`)});await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');await page.locator('#search-form [data-action="destination"]').click();await page.locator('#destination-query').fill('Rix');await page.waitForFunction(()=>document.querySelectorAll('.destination-hotel').length===8&&document.querySelector('#destination-query').getAttribute('aria-busy')==='false');
 await page.locator('[data-action="destination-countries"]').click();assert.equal(await page.locator('[data-action="destination-country"]').count(),11,'country menu opens with the hotel query retained');
 await page.locator('[data-action="destination-country"][data-value="100"]').click();
 await page.waitForFunction(()=>document.querySelectorAll('.destination-hotel').length===3&&document.querySelector('#destination-query').getAttribute('aria-busy')==='false');
 assert.equal(await page.locator('#destination-query').inputValue(),'Rix');assert((await page.locator('.destination-hotel strong').allTextContents()).every(name=>name.includes('Egypt')));assert.match(await page.locator('#destination-scope').textContent(),/Египет/);
 await page.screenshot({path:path.join(evidence,`hotel-picker-country-${width}.png`)});
 await page.locator('[data-action="destination-countries"]').click();await page.locator('[data-action="destination-country"][data-value="4"]').click();
 await page.waitForFunction(()=>document.querySelectorAll('.destination-hotel').length===8&&document.querySelector('#destination-query').getAttribute('aria-busy')==='false');
 assert((await page.locator('.destination-hotel strong').allTextContents()).every(name=>name.includes('Belek')));
 await page.locator('[data-action="destination-hotel"][data-id="2002"]').click();assert.match(await page.locator('[data-action="apply-destination"]').textContent(),/Выбрать отель/);await page.locator('[data-action="apply-destination"]').click();
 await page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');
 assert.match(await page.locator('#country').textContent(),/Rixos Fictional Belek 02/);assert.deepEqual(await fields(),beforeTrip);assert.equal(starts(),beforeStarts,'all picker actions leave suppliers untouched');
 await page.locator('.search-submit').click();await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.length>0);for(let i=0;i<100&&starts()===beforeStarts;i++)await page.waitForTimeout(20);
 assert.equal(starts(),beforeStarts+1,'one explicit submit starts one search');const request=transport.calls.findLast(c=>c.action==='search_start');assert.equal(request.query['hotelIds[]'],'7002','supplier search uses the verified legacy ID, not the own catalogue ID');assert.equal(request.query.countryId,'4');
 fs.writeFileSync(path.join(evidence,`hotel-picker-block-${width}.json`),JSON.stringify({width,keyboard_selection_focus:true,keyboard_deselection_focus:true,keyboard_chip_removal_focus:true,available_photos:true,missing_and_failed_photo_fallback:true,typed_country_switch:true,cached_country_scope:true,own_hotel_id:2002,verified_legacy_id:7002,trip_preserved:true,explicit_searches:1,simulated_keyboard:width<=760,physicalSafari:false,supplier_HTTP:0,real_leads:0},null,2));
};
async function formPickerActionJourney(browser,origin,base,evidence){
 const receipts=[];
 for(const width of [360,390,430,768,1280]){
  const transport=fixture(),errors=[],forbidden=[],hotelReads=[],hotelReadWaiters=new Map(),releases=[],context=await browser.newContext({viewport:{width,height:650}}),page=await context.newPage();
  let calendarReadMode=null;
  page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  page.on('requestfailed',request=>{const read=hotelReads.find(entry=>entry.request===request);if(read){read.failure=request.failure()?.errorText||null;read.failedResolve(read.failure);}});
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/test-missing-photo.svg'){await route.fulfill({status:404,contentType:'text/plain',body:'Fictional photo unavailable'});return;}
    if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="52"><rect fill="#bacad5" width="64" height="52"/></svg>'});return;}
    if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
    let finished,failedResolve;const read=url.pathname==='/data/hotel-search-v1.php'?{request,query:url.searchParams.get('q'),country:url.searchParams.get('countryId'),held:!!transport.state.hotelLookupGates[url.searchParams.get('countryId')],done:new Promise(resolve=>finished=resolve),failed:new Promise(resolve=>failedResolve=resolve),failedResolve,expectAbort:false,cancelled:false}:null;
    if(read){hotelReads.push(read);hotelReadWaiters.get(request)?.(read);}
    try{
     const body=request.postData()?JSON.parse(request.postData()):{},calendarMode=calendarReadMode;
     if(calendarMode&&url.pathname.endsWith('/search3-local-results-read-v1.php')&&(body.params||body.action==='price_calendar')){
      calendarMode.reads++;await calendarMode.gate;
      if(calendarMode.fail){await route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({ok:false,error:'Controlled calendar read unavailable'})});return;}
     }
     const value=await transport.json(request.url(),{body:request.postData()});await route.fulfill({status:value.ok===false?502:200,contentType:'application/json',body:JSON.stringify(value)});
    }
    catch(error){
     // Only a deliberately held canonical read cancelled by these native actions
     // may finish without a response. Retain its explicit abort receipt; all
     // other route/fixture failures remain forbidden, including other aborts.
     let failure=request.failure()?.errorText;
     if(read?.held&&read.expectAbort&&!failure){
      // Cancellation and route completion are separate events too. Wait only for
      // this explicitly cancelled held read, with the unchanged 10s action cap.
      let timer;try{failure=await Promise.race([read.failed,new Promise(resolve=>timer=setTimeout(()=>resolve(null),10000))]);}finally{clearTimeout(timer);}
     }
     if(read?.held&&read.expectAbort&&failure==='net::ERR_ABORTED')read.cancelled=true;
     else{forbidden.push(error.message);await route.abort();}
    }finally{finished?.();}
   });
   await page.addInitScript(()=>{const viewport=new EventTarget();viewport.height=innerHeight;viewport.offsetTop=0;Object.defineProperty(window,'visualViewport',{value:viewport,configurable:true});window.__departureViewport=viewport;});
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));await page.locator('.search-submit:not(:disabled)').waitFor();
   await page.locator('#quick-stars [data-action="star"][data-value="5"]').click();
   const initialURL=page.url(),fields=()=>page.locator('#search-form').evaluate(el=>[...el.querySelectorAll('input,select')].map(control=>[control.name||control.id,control.value]));
   const initialFields=await fields(),initialStars=await page.locator('#quick-stars').innerHTML();
   const target=async(locator,label)=>{
    await locator.scrollIntoViewIfNeeded();
    await locator.evaluate(el=>{
     const rect=el.getBoundingClientRect();
     if(rect.top<0||rect.bottom>innerHeight||rect.left<0||rect.right>innerWidth)el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    });
    const box=await locator.evaluate(el=>{
     const r=el.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(el);
     const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2),text=[...range.getClientRects()].filter(b=>b.width&&b.height);
     return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height,hit:!!hit&&(hit===el||el.contains(hit)),textInside:text.every(b=>b.x>=r.x-1&&b.right<=r.right+1),viewportWidth:innerWidth,viewportHeight:innerHeight};
    });
    assert(box.width>=43.5&&box.height>=43.5,label+' has the existing44px target');assert(box.hit,label+' is reachable at its center');
    assert(box.x>=0&&box.right<=box.viewportWidth&&box.y>=0&&box.bottom<=box.viewportHeight,label+' fits the visible viewport '+JSON.stringify(box));assert(box.textInside,label+' keeps its whole label');return box;
   };
   const focused=()=>page.evaluate(()=>document.activeElement.dataset.action||document.activeElement.id||document.activeElement.tagName);
   const close=async action=>{
    const inline=action==='guests';
    const button=page.locator(inline?'#inline-search-guests [data-action="cancel-inline-search-picker"]':'#modal [data-action="close-modal"]');
    await target(button,'picker close');
    if(inline)await button.focus();
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!document.querySelector('#modal').open&&document.querySelector('#inline-search-guests').hidden&&history.scrollRestoration==='auto');
    assert.equal(await focused(),action,'Escape returns focus to the exact picker trigger');
    assert.deepEqual(await fields(),initialFields,'Cancel preserves the complete form');
    assert.equal(await page.locator('#quick-stars').innerHTML(),initialStars,'Cancel preserves applied category');
    assert.equal(page.url(),initialURL,'Cancel preserves exact search URL');
   };
   // The departure search is the existing canonical picker; emulate only the
   // visible viewport. Chromium layout/hitpoints are real, physical Safari is not.
   const departureViewport=async(height,offsetTop=0,event='resize')=>page.evaluate(({height,offsetTop,event})=>{Object.assign(window.__departureViewport,{height,offsetTop});window.__departureViewport.dispatchEvent(new Event(event));},{height,offsetTop,event});
   const departureGeometry=async label=>{
    const box=await page.locator('#modal').evaluate(modal=>{const rect=el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};},body=document.querySelector('#modal-body');return{modal:rect(modal),body:rect(body),input:rect(document.querySelector('#departure-query')),footer:rect(document.querySelector('#modal-footer')),apply:rect(document.querySelector('[data-action="apply-departure"]')),bounded:modal.classList.contains('viewport-keyboard'),scroll:body.scrollTop,maxScroll:body.scrollHeight-body.clientHeight,overflow:modal.scrollWidth>modal.clientWidth+1||body.scrollWidth>body.clientWidth+1||document.documentElement.scrollWidth>innerWidth,focus:document.activeElement.id,query:document.querySelector('#departure-query').value,caret:[document.querySelector('#departure-query').selectionStart,document.querySelector('#departure-query').selectionEnd]};});
    assert.equal(box.overflow,false,label+' has no horizontal overflow');assert.equal(box.bounded,width<=760,label+' applies only to mobile');
    if(width<=760){assert(box.modal.y>=visualTop&&box.modal.bottom<=visualTop+420,label+' stays above the simulated keyboard');assert(box.footer.bottom<=visualTop+420&&box.apply.height>=44,label+' retains reachable confirmation');}
    await page.screenshot({path:path.join(evidence,`departure-keyboard-${label}-${width}.png`)});return box;
   };
   const departureApply=page.getByRole('button',{name:'Выбрать город',exact:true});
   const departureRows=page.locator('[data-action="choose-departure"]');
   let visualTop=25;
   await page.locator('#departure-button').click();await page.locator('#departure-query').fill('кат');await departureViewport(420,visualTop);
   if(width<=760)await page.locator('#modal-footer').evaluate(el=>el.style.paddingBottom='34px');
   await page.locator('#departure-query').evaluate(el=>{el.focus({preventScroll:true});el.setSelectionRange(0,2);});
   const departureOpen=await departureGeometry('open');assert.equal(departureOpen.focus,'departure-query');assert.deepEqual(departureOpen.caret,[0,2]);assert.equal(departureOpen.query,'кат');
   assert.deepEqual(await departureRows.allTextContents(),['Екатеринбург']);
   assert.equal(await departureRows.first().getAttribute('aria-pressed'),'false');
   assert.equal(await page.locator('#departure-summary').textContent(),'Москва','query does not change draft selection');
   assert.equal(await departureApply.isDisabled(),true,'a matching city must be chosen before confirming');
   visualTop=35;await departureViewport(420,visualTop,'scroll');const departurePan=await departureGeometry('pan');assert.equal(departurePan.focus,'departure-query');assert.deepEqual(departurePan.caret,[0,2]);assert.equal(departurePan.scroll,departureOpen.scroll);
   await page.locator('#departure-query').fill('НЕСУЩЕСТВУЮЩИЙ ГОРОД');assert.equal(await departureRows.count(),0);assert.match(await page.locator('#departure-results').textContent(),/Нет совпадений/);assert.equal(await page.locator('#departure-summary').textContent(),'Москва');
   assert.equal(await departureApply.isDisabled(),true,'an empty result cannot confirm the hidden city');
   await page.getByRole('button',{name:'Очистить запрос города',exact:true}).click();assert.equal(await departureRows.count(),3);
   assert.equal(await page.locator('[data-action="choose-departure"][aria-pressed="true"]').textContent(),'Москва');
   assert.equal(await departureApply.isEnabled(),true,'clearing the query restores confirmation of the visible draft');
   await page.locator('#modal-body').evaluate(el=>el.scrollTop=el.scrollHeight);const departureList=await departureGeometry('list');
   await page.locator('[data-action="choose-departure"][data-value="Екатеринбург"]').click();assert.equal(await page.locator('#departure-summary').textContent(),'Екатеринбург');assert.deepEqual(await fields(),initialFields,'choosing a city remains draft until Apply');assert.equal(page.url(),initialURL);
   await departureViewport(650);assert.equal(await page.locator('#modal').evaluate(el=>el.classList.contains('viewport-keyboard')),false,'keyboard dismissal clears mobile bounds');await page.locator('#modal-footer').evaluate(el=>el.style.paddingBottom='');await close('departure');
   await departureViewport(420,25,'scroll');assert.equal(await page.locator('#modal').evaluate(el=>el.classList.contains('viewport-keyboard')),false,'late viewport event leaves a closed picker closed');await departureViewport(650);
   await page.locator('#departure-button').click();await page.locator('#departure-query').fill('ЕКАТЕРИНБУРГ');await departureViewport(420,25);
   assert.equal(await departureApply.isDisabled(),true,'an exact query still requires an explicit choice');
   const matchingCity=page.locator('[data-action="choose-departure"][data-value="Екатеринбург"]');
   await matchingCity.click();assert.equal(await matchingCity.getAttribute('aria-pressed'),'true');
   assert.equal(await page.locator('#departure-summary').textContent(),'Екатеринбург');
   assert.equal(await departureApply.isEnabled(),true);await target(departureApply,'departure Apply');
   if(width===390)await page.screenshot({path:path.join(evidence,`departure-keyboard-chosen-${width}.png`)});
   await departureApply.click();await page.waitForFunction(()=>!document.querySelector('#modal').open&&!document.querySelector('.search-submit').disabled&&history.scrollRestoration==='auto');assert.equal(await page.locator('#origin').inputValue(),'Екатеринбург');assert.equal(page.url(),initialURL);assert.deepEqual((await fields()).filter(row=>row[0]!=='origin'),initialFields.filter(row=>row[0]!=='origin'),'Apply preserves all other search fields');await departureViewport(650);
   await page.locator('#departure-button').click();await page.locator('[data-action="choose-departure"][data-value="Москва"]').click();await page.locator('[data-action="apply-departure"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open&&!document.querySelector('.search-submit').disabled&&history.scrollRestoration==='auto');assert.deepEqual(await fields(),initialFields);
   assert.equal(transport.calls.filter(call=>call.action==='search_start'||['search','quote','quote_calculate','lead'].includes(call.action)).length,0,'typing/panning/Cancel/Apply never starts suppliers or a lead');
   fs.writeFileSync(path.join(evidence,`departure-keyboard-${width}.json`),JSON.stringify({width,open:departureOpen,pan:departurePan,list:departureList,short_fragment:true,uppercase_full_name:true,empty_and_clear:true,query_keeps_selection:true,Cancel_preserves_form_URL:true,Apply_exact_departure_only:true,keyboard_dismissal:true,closed_late_event:true,safe_area_simulated:width<=760,physicalSafari:false,supplier_HTTP:0,real_leads:0},null,2));
   for(const zoom of [100,200]){
    await page.evaluate(zoom=>document.documentElement.style.fontSize=zoom===200?'200%':'',zoom);
    assert.equal(await page.locator('#search-form [data-action="form-filters"]').count(),0,'no duplicate advanced form route; primary controls retain these same values');
    let releaseInitialCalendar;
    if(zoom===100&&width>760){calendarReadMode={gate:new Promise(resolve=>releaseInitialCalendar=resolve),fail:true,reads:0};releases.push(releaseInitialCalendar);}
    await page.locator('#search-form [data-action="dates"]').click();await page.locator('#date-calendar').waitFor();let next=null;
    if(zoom===100&&width>760){
     // Ordinary initial-open/late-error proof, before any locator could scroll
     // the day into view. Existing enlarged-text coverage is unchanged.
     const geometry=()=>page.locator('#date-calendar [data-date="'+trip.from+'"]:not(:disabled)').evaluate(el=>{
      const day=el.getBoundingClientRect(),body=document.querySelector('#modal-body'),view=body.getBoundingClientRect();
      const months=[...document.querySelectorAll('#date-calendar .calendar-month')].map(month=>{const title=month.querySelector('h3'),head=title.getBoundingClientRect(),week=month.querySelector('.weekday').getBoundingClientRect(),hit=document.elementFromPoint((head.left+head.right)/2,(head.top+head.bottom)/2);return{month:month.dataset.month,label:title.textContent,top:head.top,bottom:head.bottom,weekdayTop:week.top,weekdayBottom:week.bottom,hit:hit===title||title.contains(hit)};});
      const navigation=document.querySelector('.calendar-navigation').getBoundingClientRect(),arrows=[...document.querySelectorAll('.calendar-navigation button')].map(button=>{const r=button.getBoundingClientRect(),hit=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);return{action:button.dataset.action,top:r.top,bottom:r.bottom,hit:hit===button||button.contains(hit)};});
      return{date:el.dataset.date,selected:el.getAttribute('aria-pressed')==='true',top:day.top,bottom:day.bottom,bodyTop:view.top,bodyBottom:view.bottom,scroll:body.scrollTop,viewportWidth:innerWidth,viewportHeight:innerHeight,months,navigation:{top:navigation.top,bottom:navigation.bottom,arrows}};
     });
     const monthContext=(box,label)=>{assert.equal(box.months.length,2);assert(box.navigation.top>=box.bodyTop-1&&box.navigation.bottom<=box.bodyBottom+1,label+' retains visible month navigation');assert(box.navigation.arrows.every(button=>button.hit&&button.top>=box.bodyTop-1&&button.bottom<=box.bodyBottom+1),label+' retains reachable month arrows');for(const month of box.months){assert(month.label.includes(month.month.slice(0,4)),label+' shows the exact month year');assert(month.top>=box.navigation.bottom-1&&month.bottom<=box.bodyBottom+1&&month.hit,label+' keeps the month heading visible below navigation');assert(month.weekdayTop>=month.bottom-1&&month.weekdayBottom<=box.bodyBottom+1,label+' keeps weekday labels below their month');}};
     const visible=(box,label)=>{assert.equal(box.date,trip.from);assert.equal(box.selected,true);monthContext(box,label);assert(box.top>=Math.max(...box.months.map(month=>month.weekdayBottom))-1&&box.bottom<=box.bodyBottom+1,label);};
     const initialOpen=await geometry();visible(initialOpen,'the initial departure is visible on an ordinary short screen');
     await page.screenshot({path:path.join(evidence,`calendar-selected-pending-${width}.png`)});
     releaseInitialCalendar();
     await page.waitForFunction(()=>document.querySelector('.date-choice-tools').getAttribute('aria-busy')==='false'&&!document.querySelector('.calendar-legend').hidden);
     const errorSettled=await geometry();visible(errorSettled,'late price failure keeps the initial departure visible');assert(calendarReadMode.reads>0,'the controlled price failure reached the calendar owner');
     await page.screenshot({path:path.join(evidence,`calendar-selected-error-${width}.png`)});
     await close('dates');
     let releaseManualCalendar;calendarReadMode={gate:new Promise(resolve=>releaseManualCalendar=resolve),fail:true,reads:0};releases.push(releaseManualCalendar);
     await page.locator('#search-form [data-action="dates"]').click();await page.locator('#date-calendar').waitFor();
     const beforeManual=await geometry(),manual=await page.locator('#modal-body').evaluate(el=>{const maximum=Math.max(0,el.scrollHeight-el.clientHeight);if(maximum>1)el.scrollTop=el.scrollTop>1?Math.max(0,el.scrollTop-60):Math.min(maximum,el.scrollTop+60);return{scroll:el.scrollTop,maximum};}),manualScroll=manual.scroll;
     if(manual.maximum>1)assert(Math.abs(manualScroll-beforeManual.scroll)>1,'manual scrolling moves away from the initial anchor');
     else{assert.equal(manualScroll,0,'a fully fitting calendar has no scroll range');visible(beforeManual,'a fully fitting calendar keeps the departure visible without forced scrolling');}
     await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));releaseManualCalendar();
     await page.waitForFunction(()=>document.querySelector('.date-choice-tools').getAttribute('aria-busy')==='false'&&!document.querySelector('.calendar-legend').hidden);
     const manualSettled=await geometry();assert.equal(manualSettled.scroll,manualScroll,'late prices preserve the user scroll');monthContext(manualSettled,'manual scroll');
     await page.screenshot({path:path.join(evidence,`calendar-selected-manual-${width}.png`)});await close('dates');calendarReadMode=null;
     await page.locator('#search-form [data-action="dates"]').click();await page.locator('#date-calendar').waitFor();
     await page.waitForFunction(()=>document.querySelector('.date-choice-tools').getAttribute('aria-busy')==='false');
     const complete=await geometry();visible(complete,'settled prices keep the departure visible before explicit month navigation');
     await page.screenshot({path:path.join(evidence,`calendar-selected-visible-${width}.png`)});
     fs.writeFileSync(path.join(evidence,`calendar-selected-visible-${width}.json`),JSON.stringify({initialOpen,errorSettled,manualSettled,manualScroll,complete,fixture_only:true,supplier_HTTP:0,real_leads:0,physicalSafari:false},null,2));
    }
    if(await page.locator('#modal [data-action="month-next"]').isVisible()){
     const month=await page.locator('.calendar-month h3').first().textContent();next=await target(page.locator('#modal [data-action="month-next"]'),'calendar next month');await page.locator('#modal [data-action="month-next"]').press('Enter');const advanced=await page.locator('.calendar-month h3').first().textContent();assert.notEqual(advanced,month,'one Enter advances the displayed month');assert.equal(await focused(),'month-next','next month retains keyboard focus');
     await page.keyboard.press('Enter');assert.notEqual(await page.locator('.calendar-month h3').first().textContent(),advanced,'a second Enter advances the next month');assert.equal(await focused(),'month-next');
     await target(page.locator('#modal [data-action="month-prev"]'),'calendar previous month');await page.locator('#modal [data-action="month-prev"]').press('Enter');assert.equal(await page.locator('.calendar-month h3').first().textContent(),advanced);assert.equal(await focused(),'month-prev');await page.keyboard.press('Enter');assert.equal(await page.locator('.calendar-month h3').first().textContent(),month,'repeated previous Enter restores the same displayed month');
     for(let n=0;await page.locator('#modal [data-action="month-prev"]').isEnabled();n++){assert(n<2,'fixture trip starts within the first two available months');assert.equal(await focused(),'month-prev');await page.keyboard.press('Enter');}
     assert.equal(await focused(),'modal-title','the first-month boundary returns focus to the existing title');
    }
    await page.screenshot({path:path.join(evidence,`form-actions-dates-${width}-${zoom}.png`)});await close('dates');
    for(const type of ['nights','guests']){await page.locator('#search-form [data-action="'+type+'"]').click();await close(type);}
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'form actions do not widen the document');
    receipts.push({width,zoom,retired_form_filters_absent:true,next,keyboard_month_focus:width>760,disabled_month_boundary_focus:width>760,Escape_returns_exact_trigger:true,cancel_preserves_fields_and_URL:true,physicalSafari:false});
   }
   // Continue the same isolated five-width form context. All catalogue rows,
   // aliases and profile links below are the existing explicitly fictional fixture.
   transport.state.hotelCatalogue=hotelCatalogue();
   transport.state.catalogueAliases={2004:['контрольный псевдоним'],2005:['контрольный псевдоним']};
   transport.state.catalogueCountries=[{id:100,kind:'country',parentId:null,name:'Египет',slug:'egypt',revision:1,tourvisorIds:['100']}];
   const historyKey='anytour.prototype.v18.ui.v1',alias='контрольный псевдоним',familyURL=origin+base+'visual-search/?'+new URLSearchParams({...trip,adults:3,ages:'0,12',hotels:'2001|2002'}),familyReceipts=[],destinationReceipts=[];
   const frames=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const closed=()=>page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');
   const familyFields=()=>page.evaluate(()=>['#origin','#dates-label','#nights-label','#guests-label','#guests-detail','#destination-detail'].map(selector=>{const el=document.querySelector(selector);return el.value||el.textContent;}));
   const indexFocus=()=>page.evaluate(()=>({action:document.activeElement.dataset.action||document.activeElement.id,index:document.activeElement.dataset.index??null,disabled:document.activeElement.matches(':disabled')}));
   const selectedIDs=()=>page.locator('[data-action="destination-remove"][data-id]').evaluateAll(rows=>rows.map(row=>Number(row.dataset.id)));
   const hotelIDs=()=>page.locator('.destination-hotel').evaluateAll(rows=>rows.map(row=>Number(row.dataset.id)));
   const geometry=async label=>{
    const result=await page.locator('#modal').evaluate(modal=>{const rect=el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};},body=document.querySelector('#modal-body'),footer=document.querySelector('#modal-footer'),active=document.activeElement;return{modal:rect(modal),body:rect(body),footer:rect(footer),scroll:body.scrollTop,focus:active.dataset.action||active.id,focusIndex:active.dataset.index??null,documentOverflow:document.documentElement.scrollWidth>innerWidth,modalOverflow:modal.scrollWidth>modal.clientWidth+1,bodyOverflow:body.scrollWidth>body.clientWidth+1,viewportHeight:innerHeight};});
    assert.equal(result.documentOverflow,false,label+' does not widen the document at '+width);assert.equal(result.modalOverflow,false);assert.equal(result.bodyOverflow,false);
    assert(result.footer.bottom<=result.viewportHeight+1,label+' retains its confirmation footer inside the viewport at '+width);return result;
   };
   const loadFamily=async()=>{
    await page.goto(familyURL);await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled&&document.querySelector('#destination-detail').textContent.includes('Fictional Belek 02'));
    return{url:page.url(),fields:await familyFields()};
   };
   const assertUnapplied=async baseline=>{assert.equal(page.url(),baseline.url,'picker edits never mutate the applied URL');assert.deepEqual(await familyFields(),baseline.fields,'Cancel preserves the entire family and exact-hotel form');};
   const guests=page.locator('#inline-search-guests');
   const familyTrigger=page.locator('#search-form [data-action="guests"]');
   const age=index=>guests.locator('[data-inline-child-age="'+index+'"]');
   const cancelFamily=()=>guests.locator('[data-action="cancel-inline-search-picker"]').click();
   const closeFamily=()=>page.waitForFunction(()=>document.querySelector('#inline-search-guests').hidden&&history.scrollRestoration==='auto');
   const panelGeometry=async()=>{
    const result=await guests.evaluate(el=>({overflow:el.scrollWidth>el.clientWidth+1,documentOverflow:document.documentElement.scrollWidth>innerWidth}));
    assert.deepEqual(result,{overflow:false,documentOverflow:false});
    return result;
   };
   for(const zoom of [100,200]){
    const baseline=await loadFamily();
    await page.evaluate(zoom=>document.documentElement.style.fontSize=zoom===200?'200%':'',zoom);
    await familyTrigger.click();
    await age(1).selectOption('13');
    await frames();
    const route=await page.evaluate(key=>history.state[key],historyKey);
    assert.deepEqual(route,{type:'inline-guests',draft:{adults:3,ages:[0,13]}},'capture the actual unconfirmed family draft');
    await assertUnapplied(baseline);
    await page.reload();
    await guests.waitFor({state:'visible'});
    await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);
    await page.evaluate(zoom=>document.documentElement.style.fontSize=zoom===200?'200%':'',zoom);
    assert.equal(await age(0).inputValue(),'0');
    assert.equal(await age(1).inputValue(),'13');
    const restored=await panelGeometry();
    await target(guests.locator('[data-action="apply-guests"]'),'restored party Apply');
    await page.screenshot({path:path.join(evidence,'picker-family-reload-'+width+'-'+zoom+'.png')});
    await cancelFamily();await closeFamily();await assertUnapplied(baseline);

    await familyTrigger.click();
    const adults=guests.locator('#inline-adults'),children=guests.locator('#inline-children');
    assert.deepEqual(await adults.locator('option').evaluateAll(options=>options.map(option=>option.value)),['1','2','3','4','5','6']);
    assert.deepEqual(await children.locator('option').evaluateAll(options=>options.map(option=>option.value)),['0','1','2','3']);
    await adults.selectOption('6');await children.selectOption('3');
    assert.equal(await age(0).inputValue(),'0');
    assert(await guests.locator('[data-action="apply-guests"]').isDisabled(),'a missing third age blocks Apply');
    await age(2).selectOption('17');
    assert(await guests.locator('[data-action="apply-guests"]').isEnabled());
    await page.screenshot({path:path.join(evidence,'picker-family-boundary-'+width+'-'+zoom+'.png')});
    await children.selectOption('2');
    assert.equal(await age(2).count(),0,'reducing the count removes the unused age');
    assert.equal(await age(1).inputValue(),'12','retained ages keep the correct order');
    await cancelFamily();await closeFamily();await assertUnapplied(baseline);

    await familyTrigger.click();await age(1).selectOption('13');
    await guests.locator('[data-action="apply-guests"]').click();await closeFamily();
    assert.equal(await page.locator('#guests-label').textContent(),'3 взрослых и 2 ребёнка');
    assert.equal(await page.locator('#guests-detail').textContent(),'До 1 года · 13 лет');
    const confirmedPartyURL=page.url(),expectedPartyURL=new URL(baseline.url);expectedPartyURL.searchParams.set('ages','0,13');
    assert.equal(confirmedPartyURL,expectedPartyURL.href,'Apply changes only the confirmed initial family in the URL');
    assert.equal(new URL(confirmedPartyURL).searchParams.has('searched'),false,'initial family persistence cannot request an automatic search');
    await page.reload();
    await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled&&document.querySelector('#guests-detail').textContent==='До 1 года · 13 лет');
    assert.equal(page.url(),confirmedPartyURL);
    assert.equal(transport.calls.filter(call=>call.action==='search_start'||['search','quote','quote_calculate','lead'].includes(call.action)).length,0,'family Apply and reload never start suppliers or a lead');

    await familyTrigger.click();
    assert.equal(await age(1).inputValue(),'13');
    await page.evaluate(key=>{
     const route=structuredClone(history.state[key]);route.draft.ages[1]=99;
     history.replaceState({...history.state,[key]:route},'',location.href);
    },historyKey);
    await page.reload();await guests.waitFor({state:'visible'});
    assert.equal(await age(1).inputValue(),'13','invalid draft age falls back to the confirmed party');
    await cancelFamily();await closeFamily();
    assert.equal(page.url(),confirmedPartyURL);
    familyReceipts.push({width,zoom,capturedNativeRoute:route,full_reload:true,age0_and17_retained:true,missing_age_blocks_apply:true,explicit_party_apply:true,confirmed_party_survives_reload:true,initial_search_submits:0,invalid_history_draft_recovers:true,cancel_preserves_applied_URL:true,restored,physicalSafari:false});
   }
   const baseline=await loadFamily();await page.evaluate(()=>document.documentElement.style.fontSize='');
   const openDestination=async()=>{await page.locator('#search-form [data-action="destination"]').click();assert.deepEqual(await selectedIDs(),[2001,2002]);};
   const hideCountries=async()=>{if(await page.locator('[data-action="destination-countries"]').getAttribute('aria-expanded')==='true')await page.locator('[data-action="destination-countries"]').press('Enter');};
   const heldLookup=async(query=alias,country='4')=>{
    let release;const gate=new Promise(resolve=>release=resolve);transport.state.hotelLookupGates[country]=gate;const finish=()=>{if(transport.state.hotelLookupGates[country]===gate)delete transport.state.hotelLookupGates[country];release();};releases.push(finish);
    const started=page.waitForRequest(request=>{const url=new URL(request.url());return url.pathname==='/data/hotel-search-v1.php'&&url.searchParams.get('q')===query&&url.searchParams.get('countryId')===country;});
    await page.locator('#destination-query').fill(query);const request=await started;
    // Request and Route are distinct Playwright events: do not assume the route
    // callback has already registered the retained read when Request arrives.
    const read=hotelReads.find(entry=>entry.request===request)||await new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>{hotelReadWaiters.delete(request);reject(new Error('Canonical read interception was not registered within the existing 10s action limit'));},10000);
     hotelReadWaiters.set(request,value=>{clearTimeout(timer);hotelReadWaiters.delete(request);resolve(value);});
    });assert(read,'actual intercepted canonical read is retained');
    return{finish,read};
   };
   const completeHeld=async(held,success=true)=>{
    const profile=success&&!held.read.request.failure()?page.waitForResponse(response=>{const url=new URL(response.url());return url.pathname.endsWith('/hotel-details-read-v1.php')&&url.searchParams.getAll('legacyHotelIds[]').join(',')==='7004,7005';}):null;
    held.finish();await held.read.done;if(profile)await(await profile).finished();await frames();
   };
   const closeDestination=async()=>{await page.locator('#modal [data-action="close-modal"]').click();await closed();await assertUnapplied(baseline);};
   for(const action of ['keep','back','cancel','confirm'])for(const failed of [false,true]){
    await openDestination();transport.state.hotelLookupError=failed;const held=await heldLookup();
    await page.locator('[data-action="destination-countries"]').press('Enter');await page.locator('[data-action="destination-country"][data-value="4"]').press('Enter');assert.equal(await page.locator('#modal-title').textContent(),'Изменить направление?');
    const before=await geometry('pending destination replacement');if(action==='keep'&&!failed)await page.screenshot({path:path.join(evidence,'picker-destination-pending-'+width+'.png')});await completeHeld(held,!failed);assert.equal(await page.locator('#modal-title').textContent(),'Изменить направление?','a late terminal read never replaces the active confirmation');
    const after=await geometry('completed read under replacement');assert.equal(after.scroll,before.scroll);assert.equal(after.focus,before.focus,'a hidden catalogue completion never steals confirmation focus');
    if(action==='keep')await page.locator('[data-action="keep-destination"]').press('Enter');
    else if(action==='back')await page.locator('#modal-back').press('Enter');
    else if(action==='cancel'){if(failed)await page.locator('#modal [data-action="close-modal"]').press('Enter');else await page.keyboard.press('Escape');}
    else await page.locator('[data-action="confirm-destination"]').press('Enter');
    await hideCountries();await page.waitForFunction(()=>document.querySelector('#destination-query').getAttribute('aria-busy')==='false');
    assert.equal(await page.locator('#destination-query').inputValue(),alias);assert.deepEqual(await selectedIDs(),action==='confirm'?[]:[2001,2002]);assert.equal(page.url(),baseline.url);
    if(failed){await page.locator('[data-action="retry-destination"]').waitFor();assert.match(await page.locator('#destination-results').textContent(),/Не удалось загрузить отели/);if(action==='cancel')await page.screenshot({path:path.join(evidence,'picker-destination-error-'+width+'-100.png')});transport.state.hotelLookupError=false;await page.locator('[data-action="retry-destination"]').press('Enter');await page.waitForFunction(()=>document.querySelector('#destination-query').getAttribute('aria-busy')==='false'&&document.querySelectorAll('.destination-hotel').length===2);}
    assert.deepEqual(await hotelIDs(),[2004,2005],'the retained canonical alias response is visible without name/ID guessing');
    if(action==='keep'&&failed===false||action==='cancel'&&failed===true)await page.screenshot({path:path.join(evidence,'picker-destination-'+action+'-'+(failed?'error-retry':'ready')+'-'+width+'.png')});
    destinationReceipts.push({width,action,failed,cancel_action:action==='cancel'?(failed?'header-close':'Escape'):null,terminal_during_confirmation:true,query_retained:true,exact_draft_IDs:action==='confirm'?[]:[2001,2002],alias_IDs:[2004,2005],focus_and_scroll_retained:true,geometry:after});await closeDestination();
   }
   // The response-after-return control uses the same request and preserves query
   // focus/selection/scroll while the existing parent picker settles normally.
   await openDestination();const control=await heldLookup();await page.locator('[data-action="destination-countries"]').press('Enter');await page.locator('[data-action="destination-country"][data-value="4"]').press('Enter');await page.locator('[data-action="keep-destination"]').press('Enter');await hideCountries();await page.locator('#destination-query').focus();await page.locator('#destination-query').evaluate(el=>el.setSelectionRange(2,7));const controlBefore=await geometry('response-after-return');
   await completeHeld(control);await page.waitForFunction(()=>document.querySelector('#destination-query').getAttribute('aria-busy')==='false');assert.deepEqual(await hotelIDs(),[2004,2005]);assert.equal(await focused(),'destination-query');assert.deepEqual(await page.locator('#destination-query').evaluate(el=>[el.selectionStart,el.selectionEnd]),[2,7]);const controlAfter=await geometry('response-after-return complete');assert.equal(controlAfter.scroll,controlBefore.scroll);await closeDestination();
   // Replace the country while an old request is retained. The new canonical
   // country settles first; the old read is explicitly released only afterwards.
   await openDestination();const foreign=await heldLookup('Rix');await page.locator('[data-action="destination-countries"]').press('Enter');await page.locator('[data-action="destination-country"][data-value="100"]').press('Enter');foreign.read.expectAbort=true;await page.locator('[data-action="confirm-destination"]').press('Enter');await page.waitForFunction(()=>document.querySelector('#destination-query').getAttribute('aria-busy')==='false'&&document.querySelectorAll('.destination-hotel').length===3);foreign.finish();await foreign.read.done;await frames();assert.deepEqual(await hotelIDs(),[3001,3002,3003]);assert.deepEqual(await selectedIDs(),[]);assert.match(await page.locator('#destination-scope').textContent(),/Египет/);await page.screenshot({path:path.join(evidence,'picker-destination-country-'+width+'.png')});await closeDestination();
   // Old A -> B -> new A exercises both query replacement and a duplicate
   // spelling without allowing the cancelled first response to become current.
   await openDestination();const old=await heldLookup();delete transport.state.hotelLookupGates['4'];old.read.expectAbort=true;await page.locator('#destination-query').fill('Rix');await page.waitForFunction(()=>document.querySelector('#destination-query').getAttribute('aria-busy')==='false'&&document.querySelectorAll('.destination-hotel').length===8);await page.locator('#destination-query').fill(alias);await page.waitForFunction(()=>document.querySelector('#destination-query').getAttribute('aria-busy')==='false'&&document.querySelectorAll('.destination-hotel').length===2);await page.locator('#destination-query').focus();old.finish();await old.read.done;await frames();assert.deepEqual(await hotelIDs(),[2004,2005]);assert.equal(await focused(),'destination-query');assert.deepEqual(await selectedIDs(),[2001,2002]);await closeDestination();
   for(const failed of [false,true]){
    await openDestination();transport.state.hotelLookupError=failed;const late=await heldLookup();late.read.expectAbort=true;await page.locator('#modal [data-action="close-modal"]').click();await closed();late.finish();await late.read.done;await frames();assert.equal(await page.locator('#modal').evaluate(el=>el.open),false);await assertUnapplied(baseline);transport.state.hotelLookupError=false;
   }
   // root200 retains readable recovery and keyboard focus without extending the
   // original viewport or inventing a physical keyboard/Safari claim.
   await page.evaluate(()=>document.documentElement.style.fontSize='200%');await openDestination();transport.state.hotelLookupError=true;const enlarged=await heldLookup();await page.locator('[data-action="destination-countries"]').press('Enter');await page.locator('[data-action="destination-country"][data-value="4"]').press('Enter');await completeHeld(enlarged,false);await page.locator('[data-action="keep-destination"]').press('Enter');await hideCountries();await page.locator('[data-action="retry-destination"]').waitFor();const enlargedGeometry=await geometry('root200 destination error');await target(page.locator('[data-action="retry-destination"]'),'root200 catalogue retry');await page.screenshot({path:path.join(evidence,'picker-destination-error-'+width+'-200.png')});transport.state.hotelLookupError=false;await page.locator('[data-action="retry-destination"]').press('Enter');await page.waitForFunction(()=>document.querySelector('#destination-query').getAttribute('aria-busy')==='false'&&document.querySelectorAll('.destination-hotel').length===2);
   // Explicit OR Apply commits only the two canonical own IDs to the form draft.
   if(await page.locator('#destination-selection:not([open])>summary').count())await page.locator('#destination-selection>summary').click();
   for(const id of [2001,2002])await page.locator('[data-action="destination-remove"][data-id="'+id+'"]').press('Enter');
   for(const id of [2004,2005])await page.locator('[data-action="destination-hotel"][data-id="'+id+'"]').press('Enter');
   assert.deepEqual(await selectedIDs(),[2004,2005]);assert.match(await page.locator('[data-action="apply-destination"]').textContent(),/Выбрать отели \(2\)/);await page.locator('[data-action="apply-destination"]').press('Enter');await closed();assert.match(await page.locator('#destination-detail').textContent(),/Fictional Belek 04.*Fictional Belek 05/);assert.equal(page.url(),baseline.url);await page.locator('#search-form [data-action="destination"]').click();assert.deepEqual(await selectedIDs(),[2004,2005]);await page.keyboard.press('Escape');await closed();
   fs.writeFileSync(path.join(evidence,'picker-retained-'+width+'.json'),JSON.stringify({width,family:familyReceipts,destination:destinationReceipts,response_after_return:true,query_replacement_and_duplicate_guard:true,changed_country_late_guard:true,closed_success_and_error_guard:true,canonicalReadReceipts:hotelReads.map(read=>({query:read.query,country:read.country,held:read.held,expected_cancel:read.expectAbort,cancelled_route:read.cancelled,failure:read.failure||read.request.failure()?.errorText||null})),OR_own_IDs:[2004,2005],legacy_links:[7004,7005],Apply_commits_form_draft_only:true,root200_error:enlargedGeometry,fixture_only:true,supplier_HTTP:0,real_leads:0,physicalSafari:false},null,2));
   assert(!transport.calls.some(call=>call.action==='search_start'||/api-anex-|api-andromeda-|quote|lead/.test(call.url)),'form reset, calendar navigation and Cancel start no supplier/quote/lead operation');
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
  }finally{for(const release of releases)release();await context.close();}
 }
 fs.writeFileSync(path.join(evidence,'form-picker-actions.json'),JSON.stringify({receipts,supplier_HTTP:0,real_leads:0,physicalSafari:false},null,2));
 console.log('PASS compiled form picker actions: five widths/normal+root200,44px hitpoints, no retired form-filter route, month focus, boundary title and Escape preserve exact form/URL/trigger; supplier HTTP0');
}
const root=path.resolve(process.env.SEARCH3_VISUAL_ASSET_ROOT||path.join(__dirname,'../v2')),base='/_preview/search3-next-candidate/',evidence=path.resolve('visual-live-evidence');fs.mkdirSync(evidence,{recursive:true});
// The active hotel section controls the footer. Wait for its layout as well as the scroll offset.
const settledHotelScroll=page=>page.locator('#modal-body').evaluate(async el=>{
 const footer=document.querySelector('#modal-footer'),samples=[];let previous='',stable=0;
 for(let frame=0;frame<120;frame++){
  await new Promise(resolve=>requestAnimationFrame(resolve));
  const sample=[el.scrollTop,el.clientHeight,el.scrollHeight,footer.hidden,footer.getBoundingClientRect().height];
  const key=JSON.stringify(sample);samples.push(sample);stable=key===previous?stable+1:0;previous=key;
  if(stable>=4)return {scroll:el.scrollTop,maximum:el.scrollHeight-el.clientHeight,samples};
 }
 throw new Error('Hotel layout did not settle: '+JSON.stringify(samples.slice(-10)));
});
async function assertRoomSectionBoundary(page){
 const body=page.locator('#modal-body'),active=page.locator('.hotel-section-nav [aria-current="location"]');
 const jump=page.locator('#hotel-detail-offers[data-action="hotel-section"]');
 const start=await settledHotelScroll(page);
 for(const [offset,section] of [[0,'rooms'],[-35,'rooms'],[-130,'services'],[0,'rooms']]){
  await body.evaluate((el,top)=>el.scrollTo({top,behavior:'instant'}),start.scroll+offset);
  const layout=await settledHotelScroll(page);
  assert.equal(layout.scroll,start.scroll+offset,'section changes preserve the requested scroll position');
  assert.equal(await active.getAttribute('data-target'),'hotel-'+section+'-heading','current section at offset '+offset);
  assert.equal(await jump.isVisible(),section==='services','room shortcut follows the visible section at offset '+offset);
 }
 await page.locator('.hotel-section-nav [data-target="hotel-photos-heading"]').click();
 await page.locator('.hotel-section-nav [data-target="hotel-photos-heading"][aria-current="location"]').waitFor();
 await settledHotelScroll(page);
 assert(await body.evaluate(el=>{
  const photo=el.querySelector('.hotel-photo-section').getBoundingClientRect();
  return photo.top>=el.querySelector('.hotel-section-nav').getBoundingClientRect().bottom&&photo.top<el.getBoundingClientRect().bottom;
 }),'the photo tab reveals the gallery from the room list');
 await jump.click();
 await page.locator('.hotel-section-nav [data-target="hotel-rooms-heading"][aria-current="location"]').waitFor();
 await settledHotelScroll(page);
 assert.equal(await jump.isVisible(),false,'the room shortcut returns to the list and hides');
}
async function assertHotelFooterScrollRange(page,width){
 const body=page.locator('#modal-body'),footer=page.locator('#modal-footer'),roomsTab=page.locator('.hotel-section-nav [data-target="hotel-rooms-heading"]');
 const overview=async()=>{
  await body.evaluate(el=>el.scrollTo({top:0,behavior:'instant'}));
  await page.locator('.hotel-section-nav [aria-current="location"]:not([data-target="hotel-rooms-heading"])').waitFor({state:'visible'});
  await footer.locator('#hotel-detail-offers[data-action="hotel-section"]').waitFor({state:'visible'});
  const layout=await settledHotelScroll(page);
  assert.equal(layout.scroll,0,'overview returns to the top at width '+width);
  return layout;
 };
 const top=await overview();
 assert(top.maximum>0,'the hotel fixture has scrollable rooms at width '+width);
 const reached=await body.evaluate(el=>{
  el.scrollTo({top:el.scrollHeight,behavior:'instant'});
  return el.scrollTop;
 });
 assert(Math.abs(reached-top.maximum)<=1,'reaches the bottom while the hotel footer is still visible at width '+width);
 await roomsTab.and(page.locator('[aria-current="location"]')).waitFor({state:'visible'});
 await footer.waitFor({state:'hidden'});
 assert.equal(await footer.evaluate(el=>el.getBoundingClientRect().height),0,'the room footer releases its layout space at width '+width);
 const rooms=await settledHotelScroll(page);
 assert(rooms.maximum>=reached-1,'rooms retain the scroll range reached with the footer visible at width '+width);
 assert.equal(rooms.scroll,reached,'hiding the room footer preserves the reached position at width '+width);
 const returned=await overview();
 assert.equal(returned.maximum,top.maximum,'returning to the overview restores the original scroll range at width '+width);
}
const forwardProviderApplication=async(page,transport,room,price,{phoneFallback=false}={})=>{
 const before=transport.calls.length;
 const scroll=await page.locator('#modal-body').evaluate(el=>{el.scrollTop=83;return el.scrollTop;});
 await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(()=>!history.state?.['anytour.prototype.v18.ui.v1']);
 await page.evaluate(()=>history.forward());await page.waitForFunction(()=>document.querySelector('#modal').open&&document.querySelector('#prototype-lead-form'));
 const methods=page.locator('#messenger-methods'),restoredMethods=await methods.count()>0&&await methods.isVisible();
 assert.equal(restoredMethods,phoneFallback,'Forward restores the contact mode for this receipt');
 if(restoredMethods){
  // This fixture returns signer_unavailable. The messenger browser journey
  // separately checks Forward with all three methods available.
  await page.locator('#messenger-methods.phone-alternative').waitFor();
  const geometry=await methods.evaluate(el=>{
   const body=document.querySelector('#modal-body'),footer=document.querySelector('#modal-footer');
   const rect=node=>node.getBoundingClientRect().toJSON();
   return {body:rect(body),limit:Math.min(rect(body).bottom,rect(footer).top),scroll:body.scrollTop,
    heading:rect(el.querySelector('h3')),status:rect(el.querySelector('#messenger-status')),
    phone:rect(el.querySelector('[data-action="messenger-phone"]'))};
  });
  assert.equal(geometry.scroll,0,'Forward restores the phone alternative at its top');
  assert.equal(geometry.heading.height>0,page.viewportSize().width>760,'compact phones omit the secondary heading');
  assert(geometry.phone.height>=44&&geometry.phone.width>=44,'callback target after Forward');
  const boxes=[geometry.status,geometry.phone];
  if(geometry.heading.height)boxes.push(geometry.heading);
  for(const box of boxes)assert(box.width>0&&box.height>0&&box.top>=geometry.body.top-1&&box.bottom<=geometry.limit+1&&
   box.left>=geometry.body.left-1&&box.right<=geometry.body.right+1,'Forward shows the full explanation and callback action');
  await chooseTelephoneIfOffered(page);await page.locator('#prototype-lead-form').waitFor();
 }
 assert((await page.locator('#modal-body').textContent()).includes(room));assert((await page.locator('#modal-footer').textContent()).replace(/\s/g,'').includes(price));
 assert.equal(await page.locator('[name="phone"]').inputValue(),'+7 999 123-45-67');assert.equal(await page.locator('[name="consent"]').isChecked(),false);
 assert.equal(await page.locator('#prototype-lead-form').getAttribute('data-checked'),null);
 const position=await page.locator('#modal-body').evaluate(el=>({top:el.scrollTop,max:el.scrollHeight-el.clientHeight}));
 if(!restoredMethods)assert.equal(position.top,Math.min(scroll,position.max));assert.equal(transport.calls.length,before,'provider application Forward is passive');
 assert.deepEqual(await page.evaluate(()=>Object.keys(history.state['anytour.prototype.v18.ui.v1']).sort()),['key','scroll','type']);
};
const continueToFlights=async page=>{
 if(await page.locator('[data-action="start-tour-flights"]').count()){
  await page.locator('[data-action="start-tour-flights"]').click();
  await page.locator('[data-action="apply-flight"]').click();
  await page.locator('[data-action="confirm-tour"]').click();await page.locator('#prototype-lead-form').waitFor();await page.locator('#modal-back').click();
 }else if(await page.locator('[data-action="retry-flights"]').count()){
  await page.locator('[data-action="retry-flights"]').click();
  await page.locator('[data-action="apply-flight"]').click();
  await page.locator('[data-action="confirm-tour"]').click();await page.locator('#prototype-lead-form').waitFor();await page.locator('#modal-back').click();
 }
};
const multiHotelReload=async(browser,origin,base,evidence)=>{
 for(const width of [360,390,430,768,1280]){
  const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage(),transport=fixture(),errors=[],submitted=[],profiles=[];
  transport.state.hotelCatalogue=hotelCatalogue();page.on('pageerror',e=>errors.push(e.message));
  let releaseProfile,failProfile=false;const profileGate=new Promise(resolve=>releaseProfile=resolve);
  await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
   const req=route.request(),u=new URL(req.url());
   if(u.pathname==='/test-missing-photo.svg'){await route.fulfill({status:404,contentType:'text/plain',body:'Fictional photo unavailable'});return;}
   if(u.pathname.startsWith(base)&&!u.pathname.includes('/data/')){await route.continue();return;}
   if(u.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="52"><rect fill="#bacad5" width="64" height="52"/></svg>'});return;}
   const own=u.searchParams.get('anytourHotelId');if(own){profiles.push(own);if(own==='2002'){await profileGate;if(failProfile){await route.fulfill({status:502,contentType:'application/json',body:'{"ok":false}'});return;}}}
   if(u.searchParams.get('action')==='search_start')submitted.push(u.searchParams.getAll('hotelIds[]'));
   try{const value=await transport.json(req.url(),{body:req.postData()});await route.fulfill({status:value.ok===false?502:200,contentType:'application/json',body:JSON.stringify(value)});}catch(error){errors.push(error.message);await route.abort();}
  });
  const url=origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:'',hotels:'2001|2002'}),detail=page.locator('#destination-detail'),submit=page.locator('.search-submit');
  await page.goto(url);await page.locator('#catalog-error').getByText('Восстанавливаем выбранные отели…',{exact:true}).waitFor();
  assert(await submit.isDisabled(),'pending second identity blocks submit at '+width);assert.match(await page.locator('#catalog-error').textContent(),/Восстанавливаем выбранные отели/);
  assert.equal(submitted.length,0);releaseProfile();await page.waitForFunction(()=>document.querySelector('#destination-detail').textContent.includes('Fictional Belek 02'));
  assert(await submit.isEnabled());assert.equal(new URL(page.url()).searchParams.get('hotels'),'2001|2002');
  await page.locator('#search-form [data-action="destination"]').click();await page.locator('#destination-query').fill('Rix');await page.locator('.destination-hotel[data-id="2003"]').click();await page.locator('[data-action="close-modal"]').click();
  assert.match(await detail.textContent(),/Fictional Belek 01.*Fictional Belek 02/);assert.doesNotMatch(await detail.textContent(),/Fictional Belek 03/,'Cancel leaves both applied IDs intact');
  await page.reload();await page.waitForFunction(()=>document.querySelector('#destination-detail').textContent.includes('Fictional Belek 02'));assert(await submit.isEnabled());assert.equal(submitted.length,0,'passive reload never starts suppliers');
  await page.screenshot({path:path.join(evidence,`multi-hotel-reload-${width}.png`)});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(overflow,false);
  failProfile=true;await page.goto(url+'&searched=1');await page.locator('#catalog-error [data-action="retry-hotel-restore"]').waitFor();
  assert(await submit.isDisabled());assert.match(await detail.textContent(),/Fictional Belek 01/);assert.equal(new URL(page.url()).searchParams.get('hotels'),'2001|2002');assert.equal(submitted.length,0,'searched URL with one unresolved own ID must not broaden to whole-country search');
  await page.screenshot({path:path.join(evidence,`multi-hotel-reload-error-${width}.png`)});
  await page.locator('#search-form [data-action="destination"]').click();assert.equal(await page.locator('[data-action="destination-remove"][data-id="2002"]').getAttribute('aria-label'),'Убрать выбранный отель','unresolved selection has a usable accessible name, not undefined');
  if(await page.locator('#destination-selection:not([open])>summary').count())await page.locator('#destination-selection>summary').click();
  assert(await page.locator('[data-action="destination-remove"][data-id="2002"]').isVisible(),'native disclosure exposes removal of the unresolved exact ID');
  await page.locator('[data-action="destination-remove"][data-id="2002"]').click();await page.locator('[data-action="close-modal"]').click();assert.equal(new URL(page.url()).searchParams.get('hotels'),'2001|2002','Cancel preserves the unresolved ID too');
  const profileCount=profiles.length;failProfile=false;await page.locator('#catalog-error [data-action="retry-hotel-restore"]').click();await page.waitForFunction(()=>document.querySelector('.search-submit').disabled===false);
  assert.deepEqual(profiles.slice(profileCount),['2002'],'retry rereads only the unresolved own ID');assert.match(await detail.textContent(),/Fictional Belek 01.*Fictional Belek 02/);assert.equal(submitted.length,0,'retry restores the form without supplier replay');
  await page.screenshot({path:path.join(evidence,`multi-hotel-reload-retry-${width}.png`)});
  await page.goto(url);await page.waitForFunction(()=>document.querySelector('#destination-detail').textContent.includes('Fictional Belek 02'));
  await page.locator('#search-form [data-action="destination"]').click();failProfile=true;await page.reload();
  await page.waitForFunction(()=>document.querySelector('#modal').open&&document.querySelectorAll('[data-action="destination-remove"]').length===2&&document.querySelector('#catalog-error [data-action="retry-hotel-restore"]'));
  assert.deepEqual(await page.locator('[data-action="destination-remove"]').evaluateAll(rows=>rows.map(row=>row.dataset.id)),['2001','2002'],'open-modal reload preserves the unresolved exact draft IDs');
  assert.match(await page.locator('[data-action="apply-destination"]').textContent(),/Выбрать отели \(2\)/);
  assert.equal(await page.locator('[data-action="destination-all"]').getAttribute('aria-pressed'),'false','missing metadata does not turn the draft into Whole country');
  await page.screenshot({path:path.join(evidence,`multi-hotel-history-${width}.png`)});
  await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');assert.equal(new URL(page.url()).searchParams.get('hotels'),'2001|2002');
  await page.goForward();await page.waitForFunction(()=>document.querySelector('#modal').open&&document.querySelectorAll('[data-action="destination-remove"]').length===2);
  await page.locator('[data-action="apply-destination"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');
  assert.equal(new URL(page.url()).searchParams.get('hotels'),'2001|2002');assert.equal(submitted.length,0,'reload/Forward/Apply never starts a supplier search');
  assert(await submit.isDisabled(),'keeping unresolved draft IDs does not authorize a broad search');
  failProfile=false;await page.locator('#catalog-error [data-action="retry-hotel-restore"]').click();await page.waitForFunction(()=>document.querySelector('.search-submit').disabled===false);
  const started=page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='search_start');await submit.click();await started;assert.deepEqual(submitted,[['7001','7002']],'explicit search submits both verified legacy links with OR identity');
  assert.deepEqual(errors,[]);assert(!transport.calls.some(c=>/lead|payment/.test(c.url)));
  fs.writeFileSync(path.join(evidence,`multi-hotel-reload-${width}.json`),JSON.stringify({width,full_reload:true,pending_blocked:true,partial_failure_blocked:true,retry_missing_only:true,cancel_preserved:true,open_modal_reload:true,unresolved_draft_retained:true,forward_and_apply:true,ownIds:[2001,2002],legacyIds:[7001,7002],overflow:false,supplier_HTTP:0,real_leads:0,physicalSafari:false},null,2));await context.close();
 }
};
const calendarViewportFitJourney=async(browser,origin,base,evidence)=>{
 const records=[],iso=date=>date.toISOString().slice(0,10),shift=(date,count)=>iso(new Date(Date.parse(date+'T12:00:00Z')+count*86400000));
 for(const [width,height] of [[1280,720],[1280,900],[430,900]]){
  const transport=fixture(),errors=[],forbidden=[],context=await browser.newContext({viewport:{width,height}}),page=await context.newPage(),tag=width+'x'+height;
  page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
    if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
    try{const value=await transport.json(request.url(),{body:request.postData()});await route.fulfill({status:value.ok===false?502:200,contentType:'application/json',body:JSON.stringify(value)});}catch(error){forbidden.push(error.message);await route.abort();}
   });
   // Read the installed fixture horizon, then stress a complete six-week month.
   // The marked mixed graph and intercepted transport never reach suppliers.
   await page.goto(origin+base+'visual-search/?scenario=mixed');await page.locator('.search-submit:not(:disabled)').waitFor({state:'attached'});
   const start=await page.evaluate(()=>window.AnyTourPrototypeData.clockStart),end=shift(start,180);
   let range=null;
   for(let offset=0;offset<7&&!range;offset++){
    const first=new Date(start.slice(0,7)+'-01T12:00:00Z');first.setUTCMonth(first.getUTCMonth()+offset);
    const year=first.getUTCFullYear(),month=first.getUTCMonth(),count=new Date(Date.UTC(year,month+1,0)).getUTCDate(),weeks=Math.ceil(((first.getUTCDay()+6)%7+count)/7),key=iso(first),next=iso(new Date(Date.UTC(year,month+1,1,12))),last=iso(new Date(Date.UTC(year,month+2,0,12)));
    if(weeks===6&&key.slice(0,8)+'04'>=start&&last<=end)range={month:key,next,from:key.slice(0,8)+'04',to:key.slice(0,8)+'10',cancelFrom:key.slice(0,8)+'12',cancelTo:key.slice(0,8)+'14',draftFrom:key.slice(0,8)+'28',draftTo:key.slice(0,8)+'30',weeks};
   }
   assert(range,'a future six-week month and its following full month fit the installed calendar horizon');
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,from:range.from,to:range.to,ages:'',meals:'Всё включено',sort:'price',scenario:'mixed',searched:'1'}));
   await page.waitForFunction(()=>document.querySelectorAll('.hotel-card').length===1&&document.querySelector('#search-form').hidden&&document.querySelector('#search-status').hidden);
   await editResultSearch(page,width);
   const capture=()=>page.evaluate(()=>{
    const text=selector=>document.querySelector(selector)?.textContent||'',value=selector=>document.querySelector(selector)?.value||'';
    return {form:{dates:text('#dates-label'),origin:text('#origin-label'),destination:text('#destination-label'),detail:text('#destination-detail'),nights:text('#nights-label'),guests:text('#guests-label'),meals:text('#meal-label'),budget:text('#budget-label'),hidden:document.querySelector('#search-form').hidden},applied:{url:location.href,summary:text('#results-summary'),route:text('#route-label'),compact:text('#compact-details'),search:text('#applied-search'),filters:text('#active-filters'),min:value('#min-price'),max:value('#max-price'),query:value('#hotel-query'),sort:value('#sort'),checks:[...document.querySelectorAll('#filter-panel input[type="checkbox"]')].map(input=>({value:input.value,checked:input.checked})),cards:[...document.querySelectorAll('.hotel-card')].map(card=>({id:card.dataset.hotelId,key:card.querySelector('[data-card-entry]').dataset.key,dates:[...card.querySelectorAll('.card-minimum-offer time')].map(time=>time.dateTime),price:card.querySelector('.starting-price strong').textContent,conditions:card.querySelector('.card-minimum-offer').textContent,party:card.querySelector('.starting-price span').textContent})),rail:[...document.querySelectorAll('#price-strip [data-date]')].map(button=>button.dataset.date)}};
   });
   const closed=()=>page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');
   const settled=async()=>{await page.waitForFunction(()=>document.querySelector('.date-choice-tools')?.getAttribute('aria-busy')==='false'&&document.querySelector('#date-selection-price')?.getAttribute('aria-busy')!=='true');await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));};
   const open=async()=>{await page.locator('#search-form [data-action="dates"]').click();await page.locator('#date-calendar').waitFor();await settled();};
   const selection=()=>page.locator('#date-calendar [data-action="day-pick"][aria-pressed="true"]').evaluateAll(cells=>cells.map(cell=>cell.dataset.date));
   const geometry=()=>page.locator('#modal').evaluate(modal=>{
    const rect=node=>{const box=node.getBoundingClientRect();return {top:box.top,bottom:box.bottom,left:box.left,right:box.right,width:box.width,height:box.height};},body=modal.querySelector('#modal-body'),tools=modal.querySelector('.date-choice-tools'),footer=modal.querySelector('#modal-footer'),view=rect(body),toolsBox=rect(tools),footerBox=rect(footer),limit=Math.min(view.bottom,footerBox.top),cellBox=cell=>{
     const box=rect(cell),hit=document.elementFromPoint((box.left+box.right)/2,(box.top+box.bottom)/2),inside=box.top>=Math.max(view.top,toolsBox.bottom)-1&&box.bottom<=limit+1&&box.left>=view.left-1&&box.right<=view.right+1;
     return {date:cell.dataset.date,...box,disabled:cell.disabled,pressed:cell.getAttribute('aria-pressed'),visible:inside&&!!hit&&(hit===cell||cell.contains(hit))};
    },months=[...modal.querySelectorAll('.calendar-month')].map(month=>({month:month.dataset.month,heading:month.querySelector('h3').textContent,box:rect(month),headingBox:rect(month.querySelector('h3')),weekdays:[...month.querySelectorAll('.weekday')].map(rect),cells:[...month.querySelectorAll('[data-action="day-pick"]')].map(cellBox)})),visibleDates=months.flatMap(month=>month.cells.filter(cell=>cell.visible).map(cell=>cell.date)),apply=modal.querySelector('[data-action="apply-dates"]'),applyBox=rect(apply),applyHit=document.elementFromPoint((applyBox.left+applyBox.right)/2,(applyBox.top+applyBox.bottom)/2);
    return {viewport:{width:innerWidth,height:innerHeight},modal:rect(modal),header:rect(modal.querySelector('.modal-header')),body:{...view,scrollTop:body.scrollTop,clientHeight:body.clientHeight,scrollHeight:body.scrollHeight},tools:toolsBox,footer:footerBox,navigation:modal.querySelector('.calendar-navigation')?rect(modal.querySelector('.calendar-navigation')):null,layout:{display:getComputedStyle(modal.querySelector('.calendar-months')).display,columns:getComputedStyle(modal.querySelector('.calendar-months')).gridTemplateColumns},months,visibleDates,visibleRange:{from:visibleDates[0]||null,to:visibleDates.at(-1)||null,count:visibleDates.length},scope:modal.querySelector('.calendar-context').textContent,selection:modal.querySelector('#date-selection-label').textContent,units:modal.querySelector('.calendar-units').textContent,price:modal.querySelector('#date-selection-price').textContent,source:modal.querySelector('.date-source').textContent,apply:{...applyBox,reachable:!!applyHit&&(applyHit===apply||apply.contains(applyHit))},overflow:document.documentElement.scrollWidth>innerWidth+1||modal.scrollWidth>modal.clientWidth+1||body.scrollWidth>body.clientWidth+1};
   });
   const assertFit=boxes=>{
    assert.equal(boxes.overflow,false,'calendar has no horizontal overflow at '+tag);assert(boxes.apply.height>=44&&boxes.apply.reachable&&boxes.apply.bottom<=height+1,'Apply remains a reachable pointer target at '+tag);
    assert(boxes.header.bottom<=boxes.body.top+1&&boxes.body.bottom<=boxes.footer.top+1&&boxes.footer.bottom<=height+1,'header, body and footer fit the viewport at '+tag);
    assert.match(boxes.scope,/Москва/);assert.match(boxes.scope,/2 взр\./);assert.match(boxes.scope,/7 ночей/);assert.match(boxes.scope,/Всё включено/);
    for(const month of boxes.months)for(const cell of month.cells)assert(cell.width>=44&&cell.height>=44,'every date retains a 44px pointer target: '+cell.date+' at '+tag);
    if(width>760){
     assert.deepEqual(boxes.months.map(month=>month.month),[range.month,range.next]);
     for(const month of boxes.months){assert(month.box.top>=boxes.body.top-1&&month.box.bottom<=boxes.body.bottom+1,'the whole '+month.month+' month fits the desktop body at '+tag);assert(month.cells.every(cell=>cell.visible),'every day of '+month.month+' is fully visible and unobscured at '+tag);}
     assert(boxes.months[1].box.left>=boxes.months[0].box.right-1,'desktop retains two side-by-side months');
    }else{
     assert.equal(boxes.navigation,null,'mobile retains its scrolling calendar');assert(boxes.months.some(month=>month.month===range.month)&&boxes.months.some(month=>month.month===range.next));
     for(let index=1;index<boxes.months.length;index++){assert(Math.abs(boxes.months[index].box.left-boxes.months[0].box.left)<1,'mobile months use one column');assert(boxes.months[index].box.top>=boxes.months[index-1].box.bottom-1,'mobile months remain vertically ordered');}
    }
   };
   // Wheel scrolling is deliberate pointer input; never programmatically move
   // the scroll position or use keyboard/focus to rescue an obscured date.
   const reveal=async locator=>{
    if(width>760)return;
    for(let attempt=0;attempt<16;attempt++){
     const box=await locator.boundingBox(),body=await page.locator('#modal-body').boundingBox(),tools=await page.locator('.date-choice-tools').boundingBox(),footer=await page.locator('#modal-footer').boundingBox(),top=Math.max(body.y,tools.y+tools.height)+2,bottom=Math.min(body.y+body.height,footer.y)-2;
     if(box&&box.y>=top&&box.y+box.height<=bottom)return;
     assert(box,'requested mobile date exists');await page.mouse.move(body.x+body.width-12,body.y+body.height/2);await page.mouse.wheel(0,box.y<top?-Math.min(450,top-box.y+20):Math.min(450,box.y+box.height-bottom+20));await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    }
    assert.fail('mobile pointer scroll did not reveal the complete date at '+tag);
   };
   const pick=async date=>{const cell=page.locator('#date-calendar [data-action="day-pick"][data-date="'+date+'"]');await reveal(cell);await cell.click();await settled();};
   const before=await capture(),expectedInitial=Array.from({length:7},(_,index)=>shift(range.from,index));
   assert.equal(new URL(before.applied.url).searchParams.get('from'),range.from);assert.equal(new URL(before.applied.url).searchParams.get('to'),range.to);assert.equal(new URL(before.applied.url).searchParams.get('meals'),'Всё включено');assert.match(before.form.guests,/2 взрослых/);assert.doesNotMatch(before.form.guests,/реб/);
   await open();assert.deepEqual(await selection(),expectedInitial);
   const initial=await geometry();await page.screenshot({path:path.join(evidence,'calendar-viewport-fit-'+tag+'.png')});fs.writeFileSync(path.join(evidence,'calendar-viewport-fit-'+tag+'.json'),JSON.stringify({width,height,horizon:{start,end},range,initial,fictional_catalogues:true,supplier_HTTP:0,real_leads:0},null,2));assertFit(initial);
   let navigation=null;
   if(width>760){
    await page.locator('[data-action="month-next"]').click();await settled();assert.equal(await page.locator('#date-selection-label').textContent(),initial.selection);assert.equal(await page.locator('.calendar-month').first().getAttribute('data-month'),range.next);
    await page.locator('[data-action="month-prev"]').click();await settled();assert.deepEqual(await selection(),expectedInitial);navigation=await geometry();assert.equal(navigation.selection,initial.selection);assertFit(navigation);
   }
   await pick(range.cancelFrom);await pick(range.cancelTo);assert.deepEqual(await capture(),before,'calendar draft changes leave the form, applied URL, results and filters intact');await page.locator('#modal .modal-header [data-action="close-modal"]').click();await closed();assert.deepEqual(await capture(),before,'pointer Cancel preserves the complete form and applied state');
   await open();assert.deepEqual(await selection(),expectedInitial);await pick(range.draftFrom);await pick(range.draftTo);assert.deepEqual(await capture(),before);
   const draftGeometry=await geometry();assertFit(draftGeometry);await page.locator('[data-action="apply-dates"]').click();await closed();
   const draft=await capture();assert.notEqual(draft.form.dates,before.form.dates);assert.deepEqual({...draft.form,dates:before.form.dates},before.form,'Apply changes only the form date draft');assert.deepEqual(draft.applied,before.applied,'form Apply preserves the applied URL, result cards, filters and sort until Find');
   await open();assert.deepEqual(await selection(),[range.draftFrom,shift(range.draftFrom,1),range.draftTo],'reopening retains the applied form draft');const reopened=await geometry();assertFit(reopened);await page.screenshot({path:path.join(evidence,'calendar-viewport-fit-reopened-'+tag+'.png')});await page.locator('#modal .modal-header [data-action="close-modal"]').click();await closed();assert.deepEqual(await capture(),draft);
   await page.locator('#search-form .search-submit:not(:disabled)').click();await page.waitForFunction(from=>document.querySelector('#search-form').hidden&&new URL(location.href).searchParams.get('from')===from&&document.querySelectorAll('.hotel-card').length===1&&document.querySelector('.hotel-card .card-minimum-offer time')?.dateTime===from,range.draftFrom);
   const found=await capture(),foundParams=new URL(found.applied.url).searchParams;assert.equal(foundParams.get('to'),range.draftTo);assert.equal(foundParams.get('meals'),'Всё включено');assert.equal(found.applied.sort,before.applied.sort);assert.deepEqual(found.applied.checks,before.applied.checks);assert.equal(found.applied.cards[0].key,before.applied.cards[0].key);assert.equal(found.applied.cards[0].price,before.applied.cards[0].price);assert.equal(found.applied.cards[0].party,before.applied.cards[0].party);
   const mutations=transport.calls.filter(call=>/^(search(?:_.*)?|continue|tour|flights|quote(?:_.*)?|offer|lead(?:_.*)?)$/.test(call.action)||/api-anex-|api-andromeda-|quote|lead/.test(call.url));assert.deepEqual(mutations,[],'this fictional calendar journey performs no supplier, quote, offer or lead operation');assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   const record={width,height,horizon:{start,end},range,initial,navigation,draftGeometry,reopened,before,draft,found,pointer_only:true,cancel_preserved:true,form_apply_only:true,find_committed:true,supplier_HTTP:0,real_leads:0,physicalSafari:false};records.push(record);fs.writeFileSync(path.join(evidence,'calendar-viewport-fit-'+tag+'.json'),JSON.stringify(record,null,2));
  }finally{await context.close();}
 }
 fs.writeFileSync(path.join(evidence,'calendar-viewport-fit.json'),JSON.stringify({records,fictional_catalogues:true,supplier_HTTP:0,real_leads:0,physicalSafari:false},null,2));console.log('PASS compiled pointer calendar viewport fit: full six-week desktop pair1280x720/900, scrolling mobile430x900, Cancel/form Apply/reopen/Find state; supplier HTTP0');
};
const remainingCalendarJourney=async(browser,origin,base,evidence)=>{
 const records=[],shift=n=>new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
 for(const [width,height] of [[360,900],[390,900],[430,900],[768,900],[1280,900],[1280,720]]){
  const transport=fixture(),errors=[],forbidden=[],context=await browser.newContext({viewport:{width,height}}),page=await context.newPage(),tag=width+'x'+height;
  const reads=[],releases=[];let calendarMode=null;
  page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const request=route.request(),url=new URL(request.url()),body=JSON.parse(request.postData()||'{}');
    if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
    if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
    try{
     const mode=calendarMode,isCalendar=url.pathname.endsWith('/search3-local-results-read-v1.php')&&body.action==='price_calendar';
     if(isCalendar){reads.push(body);if(mode){mode.reached();await mode.gate;if(mode.fail){await route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({ok:false,error:'Controlled calendar read unavailable'})});return;}}}
     const value=await transport.json(request.url(),{body:request.postData()});
     if(isCalendar)value.data.series=value.data.series.filter(point=>point.date>=body.dateFrom&&point.date<=body.dateTo);
     await route.fulfill({status:value.ok===false?502:200,contentType:'application/json',body:JSON.stringify(value)});
    }catch(error){forbidden.push(error.message);await route.abort();}
   });
   // Marked, date-aware mixed demo uses the SAME installed renderer. This is
   // not provider authority or a change to the immutable live-adapter corpus.
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:'',scenario:'mixed',searched:'1'}));
   await page.waitForFunction(()=>document.querySelectorAll('.hotel-card').length===5&&document.querySelector('#search-form').hidden);
   await openResultFilters(page,width);await page.locator('#min-price').fill('160000');await page.locator('#max-price').fill('180000');
   if(width<=1100){await page.locator('#apply-filters').click();await page.waitForFunction(()=>!document.querySelector('#filter-panel').classList.contains('open')&&history.scrollRestoration==='auto');}
   await page.waitForFunction(()=>document.querySelectorAll('.hotel-card').length===1);
   const capture=()=>page.evaluate(()=>({url:location.href,summary:document.querySelector('#results-summary').textContent,route:document.querySelector('#route-label').textContent,dates:document.querySelector('#dates-label').textContent,compact:document.querySelector('#compact-details').textContent,min:document.querySelector('#min-price').value,max:document.querySelector('#max-price').value,sort:document.querySelector('#sort').value,cards:[...document.querySelectorAll('.hotel-card')].map(card=>({id:card.dataset.hotelId,key:card.querySelector('[data-card-entry]').dataset.key,dates:[...card.querySelectorAll('.card-minimum-offer time')].map(time=>time.dateTime),price:card.querySelector('.starting-price strong').textContent,conditions:card.querySelector('.card-minimum-offer').textContent,party:card.querySelector('.starting-price span').textContent})),rail:[...document.querySelectorAll('#price-strip [data-date]')].map(button=>button.dataset.date)}));
   const revealPriceStrip=async()=>{if(!(await page.locator('#calendar-preview').isVisible()))await page.locator('#price-calendar [data-action="toggle-result-calendar"]').click();};
   const openCalendar=async()=>{await revealPriceStrip();await page.locator('#price-calendar [data-action="calendar"]').click();await page.locator('#date-calendar').waitFor();};
   const closed=()=>page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');
   await revealPriceStrip();
   const before=await capture();assert.equal(before.min,'160000');assert.equal(before.max,'180000');assert.match(before.cards[0].price,/167/);assert.equal(before.cards[0].dates[0],day);
   await openCalendar();assert.match(await page.locator('.calendar-context').textContent(),/160|180/);
   await page.locator('[data-action="day-pick"][data-date="'+shift(2)+'"]').click();await page.locator('[data-action="day-pick"][data-date="'+shift(4)+'"]').click();
   assert.equal(await page.locator('[data-date="'+shift(2)+'"]').last().getAttribute('aria-pressed'),'true');assert.equal(await page.locator('[data-date="'+shift(4)+'"]').last().getAttribute('aria-pressed'),'true');assert.deepEqual(await capture(),before,'date draft leaves applied URL/cards/filter conditions unchanged');
   await page.locator('[data-action="apply-dates"]').scrollIntoViewIfNeeded();
   const draftGeometry=await page.locator('#modal').evaluate(modal=>{const box=el=>{const r=el.getBoundingClientRect();return{top:r.top,bottom:r.bottom,left:r.left,right:r.right,height:r.height};},apply=modal.querySelector('[data-action="apply-dates"]'),r=apply.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return{modal:box(modal),apply:box(apply),reachable:!!hit&&(hit===apply||apply.contains(hit)),overflow:document.documentElement.scrollWidth>innerWidth||modal.scrollWidth>modal.clientWidth+1,caption:modal.querySelector('#date-selection-label').textContent,price:modal.querySelector('#date-selection-price').textContent};});
   assert(!draftGeometry.overflow&&draftGeometry.reachable&&draftGeometry.apply.height>=44&&draftGeometry.apply.bottom<=height,'changed-range confirmation is reachable without overflow');
   await page.waitForFunction(()=>document.querySelector('.date-choice-tools').getAttribute('aria-busy')==='false');
   const availabilityHint='Поиск покажет, есть ли туры на выбранные даты.';
   assert.equal(await page.locator('#date-selection-price').innerText(),availabilityHint);
   await page.screenshot({path:path.join(evidence,'calendar-range-draft-'+tag+'.png')});
   await page.locator('[data-action="apply-dates"]').press('Enter');await closed();await page.waitForFunction(from=>new URL(location.href).searchParams.get('from')===from&&document.querySelectorAll('.hotel-card').length===1&&document.querySelector('.hotel-card .card-minimum-offer time')?.dateTime===from&&document.querySelectorAll('#price-strip [data-date]').length===3&&document.activeElement.id==='results',shift(2));
   const applied=await capture(),params=new URL(applied.url).searchParams;assert.equal(params.get('from'),shift(2));assert.equal(params.get('to'),shift(4));assert.equal(params.get('min'),'160000');assert.equal(params.get('max'),'180000');assert.equal(applied.cards.length,1);assert.equal(applied.cards[0].id,before.cards[0].id);assert.equal(applied.cards[0].key,before.cards[0].key);assert.equal(applied.cards[0].price,before.cards[0].price);assert.equal(applied.cards[0].party,before.cards[0].party);assert.deepEqual(applied.cards[0].dates,[shift(2),shift(9)]);assert.deepEqual(applied.rail,[shift(2),shift(3),shift(4)]);assert.equal(await page.evaluate(()=>document.activeElement.id),'results');
   assert.notEqual(applied.dates,before.dates,'the full form date label follows the applied range');
   assert((await page.locator('#result-calendar-range').textContent()).startsWith(applied.dates),'calendar and full form describe the same applied range');assert.notEqual(applied.route,before.route);assert.notEqual(applied.compact,before.compact);assert.equal(applied.sort,before.sort);assert.match(applied.cards[0].conditions,/Standard.*демонстрационный номер/);assert.match(applied.cards[0].conditions,/Всё включено.*демо/);assert.match(applied.cards[0].conditions,/7 ночей/);
   if(!(await page.locator('#price-calendar').isVisible()))await page.locator('[data-action="toggle-result-calendar"]').click();
   await page.locator('#price-calendar').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(evidence,'calendar-range-applied-'+tag+'.png')});
   await openCalendar();assert.equal(await page.locator('[data-action="day-pick"][data-date="'+shift(2)+'"]').getAttribute('aria-pressed'),'true');
   await page.locator('[data-action="day-pick"][data-date="'+shift(6)+'"]').click();
   const pending=await page.locator('#date-selection-label').textContent();await page.goBack();await closed();assert.deepEqual(await capture(),applied,'Back closes an unsubmitted calendar draft without changing results');
   await page.goForward();await page.locator('#date-calendar').waitFor();assert.equal(await page.locator('#date-selection-label').textContent(),pending,'Forward restores the same unsubmitted date draft');assert.deepEqual(await capture(),applied);await page.keyboard.press('Escape');await closed();assert.equal(await page.evaluate(()=>document.activeElement.dataset.action),'calendar');
   // Actual canonical calendar read states are separate fictional adapter
   // evidence. Only390 and short1280 need the missing bounded state sequence.
   let readStates=null;
   if(width===390||height===720){
    await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:'',min:'150000',max:'180000'}));await page.locator('.search-submit:not(:disabled)').waitFor();
    let release,mark;const reached=new Promise(resolve=>mark=resolve);calendarMode={gate:new Promise(resolve=>release=resolve),reached:mark,fail:true};releases.push(release);
    await page.locator('#search-form [data-action="dates"]').click();let deadline;try{await Promise.race([reached,new Promise((_,reject)=>deadline=setTimeout(()=>reject(new Error('Controlled calendar read did not dispatch')),10000))]);}finally{clearTimeout(deadline);}
    await page.locator('[data-action="day-pick"][data-date="'+shift(1)+'"]').click();await page.locator('[data-action="day-pick"][data-date="'+shift(2)+'"]').click();
    assert.equal(await page.locator('.date-choice-tools').getAttribute('aria-busy'),'true');assert.equal(await page.locator('[data-action="apply-dates"]').isEnabled(),true);const pendingLabel=await page.locator('#date-selection-label').textContent();await page.screenshot({path:path.join(evidence,'calendar-read-pending-'+tag+'.png')});
    release();await page.waitForFunction(()=>document.querySelector('.date-choice-tools').getAttribute('aria-busy')==='false'&&!document.querySelector('.calendar-legend').hidden);
    assert.equal(await page.locator('.calendar-legend').innerText(),'Не все цены загрузились.');
    assert.equal(await page.locator('.date-missing-price').innerText(),'— цена на эту дату пока неизвестна.');
    assert.equal(await page.locator('#date-selection-price').innerText(),'Даты можно выбрать без цены.');
    assert.equal(await page.locator('#date-selection-label').textContent(),pendingLabel);
    const applyRange=page.locator('[data-action="apply-dates"]'),rangeText=(await applyRange.innerText()).replace(/^Применить /,'');
    assert.equal(await applyRange.isEnabled(),true);await page.screenshot({path:path.join(evidence,'calendar-read-error-'+tag+'.png')});
    await applyRange.click();await closed();assert.equal(await page.locator('#dates-label').innerText(),rangeText);
    calendarMode=null;const beforeRecovery=reads.length;
    await page.locator('#search-form [data-action="dates"]').click();await page.waitForFunction(()=>document.querySelector('.date-choice-tools').getAttribute('aria-busy')==='false'&&document.querySelector('#date-calendar').textContent.includes('167,5'));assert(reads.length>beforeRecovery,'fresh reopen actually rereads failed calendar data');assert.equal(await page.locator('.calendar-legend').isVisible(),false);assert.match(await page.locator('#date-calendar [data-date="'+day+'"]').textContent(),/167,5/);assert.match(await page.locator('#date-calendar [data-date="'+shift(1)+'"]').textContent(),/—/);
    assert.equal(await page.locator('#date-selection-price').innerText(),availabilityHint);
    assert.equal(await page.locator('.date-missing-price').innerText(),'— цена на эту дату пока неизвестна.');
    assert.equal(await page.locator('.date-source').innerText(),'Цены из прошлых поисков · уточняются');
    assert.equal(await applyRange.isEnabled(),true);
    const scope=reads.at(-1);assert.equal(scope.priceFrom,150000);assert.equal(scope.priceTo,180000);await page.screenshot({path:path.join(evidence,'calendar-read-recovered-'+tag+'.png')});await page.keyboard.press('Escape');await closed();assert.equal(await page.evaluate(()=>document.activeElement.dataset.action),'dates');readStates={pending:true,error_retains_draft:true,fresh_reopen_recovered:true,known:167500.5,unknown_is_dash:true,read_count:reads.length};
   }
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);const mutations=transport.calls.filter(call=>/^(search(?:_.*)?|continue|tour|flights|quote(?:_.*)?|offer|lead(?:_.*)?)$/.test(call.action)||/api-anex-|api-andromeda-|quote|lead/.test(call.url));assert.deepEqual(mutations,[],'mixed demo and passive calendar reads perform no provider mutation');
   records.push({width,height,scope:'marked mixed demo + separate controlled calendar reads',before,applied,draftGeometry,modal_history_retained:true,readStates,supplier_HTTP:0,real_leads:0,physicalSafari:false});
  }finally{for(const release of releases)release();await context.close();}
 }
 fs.writeFileSync(path.join(evidence,'calendar-remaining-acceptance.json'),JSON.stringify({records,supplier_HTTP:0,real_leads:0,physicalSafari:false},null,2));console.log('PASS compiled remaining calendar: six viewports filter/range/Apply/reopen/BackForward,390+short1280 controlled read recovery; supplier HTTP0');
};
const searchDeliveryJourney=async(browser,origin,base,evidence)=>{
 const transport=fixture(),errors=[],forbidden=[],anexCalls=[],context=await browser.newContext({viewport:{width:390,height:900}}),page=await context.newPage();
 let releaseAnex;const firstPageGate=new Promise(resolve=>releaseAnex=resolve);
 page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
 try{
  await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
   const request=route.request(),url=new URL(request.url()),body=JSON.parse(request.postData()||'{}');
   if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
   if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
   try{
    if(url.pathname.endsWith('/api-anex-search3-preview.php')){
     anexCalls.push(body.action);
     if(body.action==='continue'){await route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({ok:false,error:'FIXTURE_DELIVERY_FAILED'})});return;}
    }
    const value=await transport.json(request.url(),{body:request.postData()});
    if(url.pathname.endsWith('/api-anex-search3-preview.php')&&body.action==='search'){
     value.data.continuation={state:'available',pages_read:1,next_page:2};await firstPageGate;
    }
    await route.fulfill({status:value.ok===false?502:200,contentType:'application/json',body:JSON.stringify(value)});
   }catch(error){forbidden.push(error.message);await route.abort();}
  });
  await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));await page.locator('.search-submit:not(:disabled)').waitFor();
  assert.equal(transport.calls.filter(call=>call.action==='search_start').length,0,'boot is passive');
  await page.locator('.search-submit').click();
  await page.waitForFunction(()=>document.querySelector('#search-status summary strong')?.textContent==='Туры найдены, поиск продолжается');
  assert.doesNotMatch(await page.locator('#search-status').textContent(),/Tourvisor|ANEX|SAMO|Вариантов до фильтров/i);
  assert.doesNotMatch(await page.locator('#search-status').textContent(),/100%/,'TV progress cannot imply completion while another source is still pending');
  await page.screenshot({path:path.join(evidence,'search-delivery-pending-390.png')});
  releaseAnex();await page.waitForFunction(()=>document.querySelector('#search-status summary')?.textContent.includes('Получена часть предложений')&&!document.querySelector('#search-more').hidden);
  const status=page.locator('#search-status'),summary=status.locator('summary');
  await summary.click();assert.doesNotMatch(await status.textContent(),/Tourvisor|ANEX|SAMO|Вариантов до фильтров/i);assert.doesNotMatch(await status.textContent(),/не загрузил|недоступн/,'normal bounded first page is not a failure');
  assert.equal(await status.locator('[data-action="continue-search"]').textContent(),'Продолжить поиск','partial explanation has its existing continuation next to it');
  assert.equal(await status.locator('[data-action="retry-search"]').count(),0,'continuation is not silently presented as a fresh search');
  for(const width of [360,390,430,768,1280]){
   await page.setViewportSize({width,height:900});const control=status.locator('[data-action="continue-search"]');await control.scrollIntoViewIfNeeded();
   const box=await control.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return{height:r.height,reachable:!!hit&&(hit===el||el.contains(hit)),overflow:document.documentElement.scrollWidth>innerWidth};});
   assert(box.height>=44&&box.reachable&&!box.overflow,'nearby continuation is readable and reachable at '+width);
   await status.screenshot({path:path.join(evidence,`search-delivery-continue-${width}.png`)});
  }
  await page.setViewportSize({width:390,height:900});
  await page.screenshot({path:path.join(evidence,'search-delivery-first-page-390.png')});
  assert.deepEqual(anexCalls,['search'],'no automatic page drain');
  await status.locator('[data-action="continue-search"]').click();
  await page.waitForFunction(()=>document.querySelector('#search-status summary strong')?.textContent==='Получены не все предложения');
  assert.deepEqual(anexCalls,['search','continue'],'one explicit continuation, no duplicate/retry');
  assert.doesNotMatch(await status.textContent(),/Tourvisor|ANEX|SAMO|Вариантов до фильтров/i);
  assert.match(await page.locator('#results-summary').textContent(),/2 варианта/,'independent TV and retained ANEX offers survive the failure');
  if(!await status.locator('details').evaluate(el=>el.open))await summary.click();
  const ordinaryRender=async()=>page.locator('#mobile-sort').evaluate(el=>{el.value=el.value==='price'?'recommended':'price';el.dispatchEvent(new Event('change',{bubbles:true}));});
  await summary.focus();await ordinaryRender();assert.equal(await status.locator('details').evaluate(el=>el.open),true);assert.equal(await page.evaluate(()=>document.activeElement===document.querySelector('#search-status summary')),true,'passive result render preserves focused summary');
  await status.locator('[data-action="edit-search"]').focus();await ordinaryRender();assert.equal(await page.evaluate(()=>document.activeElement?.dataset.action),'edit-search','passive result render preserves focused current action');
  const samples=[];
  for(const width of [360,390,430,768,1280]){
   await page.setViewportSize({width,height:900});await status.scrollIntoViewIfNeeded();
   // Owner deferred text200; retain its historical branches without rerunning them.
   for(const largeText of [false]){
    await page.evaluate(large=>document.documentElement.style.fontSize=large?'32px':'',largeText);
    const geometry=await status.evaluate(el=>{
     const rect=node=>{const r=node.getBoundingClientRect();return{x:r.x,right:r.right,width:r.width,height:r.height};},bounds=rect(el);
     const controls=[...el.querySelectorAll('summary,button')].map(rect);
     const texts=[...el.querySelectorAll('summary strong,summary>span,p,button')].every(node=>{const range=document.createRange();range.selectNodeContents(node);return [...range.getClientRects()].every(r=>r.x>=bounds.x-1&&r.right<=bounds.right+1);});
     return{bounds,controls,texts,overflow:document.documentElement.scrollWidth>innerWidth};
    });
    assert.equal(geometry.overflow,false,'status and whole page have no horizontal overflow at '+width+' text200='+largeText);assert(geometry.texts,'full search status and actions fit at '+width+' text200='+largeText);assert(geometry.controls.every(control=>control.height>=44),'status summary/actions retain44px targets at '+width);

    if(width<=760){
     const editWord=await page.locator('#compact-search .secondary[data-action="top"]').evaluate(el=>{
      const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let node;while(node=walker.nextNode())if(node.data.includes('Изменить'))break;
      if(!node)return false;const start=node.data.indexOf('Изменить'),range=document.createRange();range.setStart(node,start);range.setEnd(node,start+'Изменить'.length);const rects=[...range.getClientRects()],bounds=el.getBoundingClientRect();
      return rects.length===1&&rects[0].x>=bounds.x&&rects[0].right<=bounds.right;
     });assert(editWord,'compact edit action keeps its ordinary word readable at '+width+' text200='+largeText);
     const routeWords=await page.locator('#compact-search .compact-route-block strong').evaluate(el=>{
      const node=el.firstChild,bounds=el.getBoundingClientRect();if(!node||node.nodeType!==Node.TEXT_NODE)return false;
      return [...node.data.matchAll(/[А-Яа-яЁё]+/g)].every(word=>{const range=document.createRange();range.setStart(node,word.index);range.setEnd(node,word.index+word[0].length);const rects=[...range.getClientRects()];return rects.length===1&&rects[0].x>=bounds.x-1&&rects[0].right<=bounds.right+1;});
     });assert(routeWords,'compact route preserves whole city/country words at '+width+' text200='+largeText);
    }
    await status.screenshot({path:path.join(evidence,`search-delivery-failed-${width}${largeText?'-text200':''}.png`)});samples.push({width,largeText,geometry});
    for(const action of ['retry-search','edit-search']){
     const control=status.locator(`[data-action="${action}"]`);await control.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
     const hit=await control.evaluate(el=>{const r=el.getBoundingClientRect(),node=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return{reachable:!!node&&(node===el||el.contains(node)),y:r.y,bottom:r.bottom,scrollY,hit:node?.className};});
     assert(hit.reachable,'status '+action+' remains reachable above fixed mobile controls at '+width+' text200='+largeText+': '+JSON.stringify(hit));
     if(width===390&&largeText&&action==='edit-search')await page.screenshot({path:path.join(evidence,'search-delivery-text200-controls-390.png')});
    }
   }
   await page.evaluate(()=>document.documentElement.style.fontSize='');
  }
  assert.equal(transport.calls.filter(call=>call.action==='search_start').length,1);assert.equal(transport.calls.filter(call=>call.action==='search_continue').length,1);assert.deepEqual(anexCalls,['search','continue']);
  await page.locator('[data-action="all-offers"][data-id="501"]').first().click();await page.locator('#modal-body [data-action="offer"][data-key^="anex%3A"]').click();
  await page.locator('[data-action="refresh-hotel"]').click();await page.waitForFunction(()=>document.querySelector('#modal-body').textContent.includes('ANEX CONCRETE'));
  await page.locator('[data-action="close-modal"]').click();
  assert.match(await status.locator('summary').textContent(),/Найденные туры сохранены/);assert.doesNotMatch(await status.textContent(),/Поиск остановлен/,'explicit tour verification is not a manual search stop');
  assert.equal(transport.calls.filter(call=>call.action==='search_start').length,1);assert.equal(transport.calls.filter(call=>call.action==='search_continue').length,1,'return does not resume or repeat suppliers');
  await status.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(evidence,'search-delivery-tour-return-1280.png')});
  assert(!transport.calls.some(call=>/andromeda|quote|lead/.test(call.url)),'delivery inspection/filter/resize do not issue SAMO, quote or lead operations');
  assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
  fs.writeFileSync(path.join(evidence,'search-delivery-journey.json'),JSON.stringify({phases:['pending-unknown-count','healthy-bounded-first-page','explicit-continuation-failure-retains-offers','tour-return-retained-not-user-stopped'],anexCalls,TVstarts:1,TVcontinuations:1,details_and_focus_preserved:true,text200:'deferred',samples,supplier_HTTP:0,real_leads:0,physicalSafari:false},null,2));
  console.log('PASS compiled search delivery: pending unknown count, healthy native first page, colocated explicit continuation/retained offers, passive disclosure/focus and five ordinary widths; text200 deferred, supplier HTTP0');
 }finally{releaseAnex();await context.close();}

 // New real-browser regression for the observed one-off Rix failure. The same
 // canonical data/lifecycle and existing error/drawer renderers use fake HTTP.
 const failureRecords=[];
 for(const width of [430,1280]){
  const t=fixture(),faults=[],unexpected=[],starts=[],anexStarts=[],ctx=await browser.newContext({viewport:{width,height:width===1280?720:932}}),p=await ctx.newPage();t.state.hotelCatalogue=hotelCatalogue();p.setDefaultTimeout(10000);p.on('pageerror',e=>faults.push(e.message));
  try{
   await p.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const request=route.request(),u=new URL(request.url()),body=JSON.parse(request.postData()||'{}');
    if(u.origin===origin&&u.pathname.startsWith(base)&&!u.pathname.includes('/data/')){await route.continue();return;}
    try{
     if(u.pathname==='/api-v2.php'&&u.searchParams.get('action')==='search_start'){starts.push(u.searchParams.getAll('hotelIds[]'));await route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({ok:false,error:'FIXTURE_SEARCH_FAILED'})});return;}
     if(u.pathname.endsWith('/api-anex-search3-preview.php')&&body.action==='search'){anexStarts.push(body.action);await route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({ok:false,error:'FIXTURE_SEARCH_FAILED'})});return;}
     const value=await t.json(request.url(),{body:request.postData()});await route.fulfill({contentType:'application/json',body:JSON.stringify(value)});
    }catch(error){unexpected.push(error.message);await route.abort();}
   });
   await p.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:'',hotels:'2001|2002'}));
   await p.locator('.search-submit:not(:disabled)').waitFor();await p.waitForFunction(()=>document.querySelector('#destination-detail')?.textContent.includes('Rixos Fictional Belek 02'));
   await p.locator('.search-submit').click();await p.waitForFunction(()=>document.querySelector('#search-status h3')?.textContent==='Туры не загрузились');
   const notice=p.locator('#search-status'),criteria=new URL(p.url()).searchParams.get('hotels');
   assert.equal(criteria,'2001|2002');assert.deepEqual(starts,[['7001','7002']],'actual native request stays the ordered accepted projection');assert.deepEqual(anexStarts,['search']);assert(!t.calls.some(c=>c.action==='price_calendar'),'selected OR hotels cannot use a broader country observation calendar');
   assert.match(await notice.textContent(),/Даты, туристы и фильтры сохранены/);assert.doesNotMatch(await notice.textContent(),/Tourvisor|ANEX|SAMO|Вариантов до фильтров/i);assert.doesNotMatch(await p.locator('#cards').textContent(),/Попробуйте другие даты|Выбрать другие даты|Предложений по ней в текущем поиске нет/);
   assert.doesNotMatch(await p.locator('#results-summary').textContent(),/0 отелей/);
   assert.doesNotMatch(await p.locator('#cards').textContent(),/Поиск пока не завершён/);
   assert.equal(await p.locator('[data-action="retry-search"]:visible').count(),1);
   assert.ok(await notice.locator('[data-action="retry-search"]').isVisible());
   await notice.scrollIntoViewIfNeeded();await p.screenshot({path:path.join(evidence,'search-failed-zero-'+width+'.png')});
   await p.locator('[data-action="about"]').click();await p.locator('#modal[open]').waitFor();await p.locator('[data-action="close-modal"]').click();await p.waitForFunction(()=>!document.querySelector('#modal').open);
   assert.doesNotMatch(await notice.textContent(),/Условия стали шире поиска/,'unrelated ordinary click cannot widen the unchanged canonical OR set');
   await openResultFilters(p,width);if(width===430)assert.doesNotMatch(await p.locator('#filter-preview-count').textContent(),/туров нет/);else assert(await p.locator('#filter-panel').isVisible(),'desktop keeps the existing visible sidebar');assert.equal(await p.locator('[data-action="recover-filters"]').count(),0,'failed data does not justify changed conditions');
   assert.equal(new URL(p.url()).searchParams.get('hotels'),criteria);assert.equal(starts.length,1);assert.equal(anexStarts.length,1,'ordinary About/drawer clicks are passive');
   await p.locator(width===430?'#filter-preview-count':'#search-status').scrollIntoViewIfNeeded();await p.screenshot({path:path.join(evidence,'search-failed-retained-'+width+'.png')});
   failureRecords.push({width,height:width===1280?720:932,ownHotels:criteria,nativeHotels:starts[0],TVstarts:starts.length,ANEXstarts:anexStarts.length,criteriaPreserved:true,falseCoverageGap:false,falseEmptyRecovery:false});
   assert.deepEqual(faults,[]);assert.deepEqual(unexpected,[]);
  }finally{await ctx.close();}
 }
 fs.writeFileSync(path.join(evidence,'search-failed-zero-journey.json'),JSON.stringify({records:failureRecords,source:'fictional intercepted HTTP on compiled current product',supplier_HTTP:0,quotes:0,real_leads:0,physicalSafari:false},null,2));
};
// Off for the real-default regression below. Retained SAMO integration journeys
// explicitly enable only this local fictional transport after that check passes.
let enableSamoFixture=false;
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://fixture');if(!u.pathname.startsWith(base)){res.writeHead(404).end();return;}
 const local=path.resolve(root,u.pathname.slice(base.length)||'index.php');if(!local.startsWith(root+'/')){res.writeHead(403).end();return;}
 const file=fs.existsSync(local)&&fs.statSync(local).isDirectory()?path.join(local,'index.php'):local;
 if(!fs.existsSync(file)){res.writeHead(404).end();return;}
 if(file.endsWith('.php')){
  let html=execFileSync('php',['-r','$_SERVER["SCRIPT_NAME"]="/_preview/search3-next-candidate/visual-search/index.php"; $_GET["scenario"]=$argv[2]; include $argv[1];',file,u.searchParams.get('scenario')||'']).toString();
  // This historical matrix specifically covers the retained root TV protocol.
  // The mandatory --messenger-only pass serves the unmodified real entry and
  // proves the new private TV default, including zero root search/quote calls.
  if(!process.argv.includes('--messenger-only'))html=html.replace(' data-search3-tv-session="enabled"','');
  if(u.searchParams.get('loadingMode')==='eager'){
   const cold=html.match(/data-flight-picker-src="([^"]+)"/);assert(cold,'explicit cold asset for controlled eager baseline');
   const initial=html;html=html.replace(/(<script src="\.\/app\.js[^"\n]*" defer><\/script>)/,`<script src="${cold[1]}" defer></script>\n$1`);assert.notEqual(html,initial,'controlled eager baseline inserts before the host');
  }
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;
 }
 let body=fs.readFileSync(file);
 if(enableSamoFixture&&file.endsWith('/prototype-search/config.js'))body=body.toString()+"\nwindow.V2_CONFIG.andromedaApi='/_preview/search3-anex-candidate/api-andromeda-search3-preview.php';window.V2_CONFIG.andromedaQuoteApi='/_preview/search3-anex-candidate/api-andromeda-quote-preview.php';\n";
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.svg')?'image/svg+xml':'application/octet-stream');res.end(body);
});
const terminalAnexExpansionJourney=async(browser,origin,base,evidence)=>{
 const records=[];
 for(const [width,height] of [[430,900],[1280,720]]){
  const transport=fixture(),errors=[],forbidden=[],warnings=[],context=await browser.newContext({viewport:{width,height}}),page=await context.newPage();transport.state.wideFacets=true;
  transport.state.anexExpansionFailure={ok:false,error:'supplier_unavailable',retryable:false,diagnostics:{'X-AnyTour-Anex-Stage':'expand','X-AnyTour-Anex-Phase':'gateway','X-AnyTour-Anex-Failure':'ANEX_HTTP_ERROR','X-AnyTour-Anex-Category':'http','X-AnyTour-Anex-Native-Action':'SearchTour_PRICES','X-AnyTour-Anex-Upstream-Status':'502','X-AnyTour-Anex-Elapsed-Ms':'1450'}};
  page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));page.on('console',message=>{if(message.type()==='warning'&&message.text().startsWith('[AnyTour search] '))warnings.push(message.text());});
  const expansions=()=>transport.calls.filter(c=>c.action==='expand').length;
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
    if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
    try{const value=await transport.json(request.url(),{body:request.postData()});await route.fulfill({status:value.ok===false?502:200,contentType:'application/json',body:JSON.stringify(value)});}catch(error){forbidden.push(error.message);await route.abort();}
   });
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));await page.locator('.search-submit:not(:disabled)').waitFor();await page.locator('.search-submit').click();await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('11 вариантов')&&document.querySelector('#search-status').hidden);
   const selectAnex=async()=>{
    await page.locator('#all-offers-list').waitFor();
    const row=page.locator('#modal-body [data-action="offer"][data-key^="anex%3A"]');
    if(!await row.count())await page.locator('#all-offers-list [data-action="group-more"]').click();
    await row.click();
   };
   const open=async()=>{await page.locator('[data-action="all-offers"][data-id="501"]').first().click();await selectAnex();};
   await open();await page.locator('[data-action="refresh-hotel"]').click();await page.locator('#modal-body .error-text').waitFor();
   const assertDenied=async()=>{assert.match(await page.locator('#modal-footer').textContent(),/Выбрать другой тур/);assert.match(await page.locator('.footer-price-status').textContent(),/не подтверждена/);assert.equal(Number((await page.locator('#modal .footer-total>strong').textContent()).replace(/[^\d,.-]/g,'').replace(',','.')),121000);assert.doesNotMatch(await page.locator('#modal-body').textContent(),/ANEX_HTTP_ERROR|SearchTour_PRICES|502|Повторите проверку/);assert.equal(await page.locator('#modal [data-action="refresh-hotel"],#modal [data-action="select-anex-tour"],#modal [data-action="start-lead"],#prototype-lead-form').count(),0);};
   await assertDenied();assert.equal(expansions(),1);
   const geometry=await page.locator('#modal').evaluate(modal=>{const footer=document.querySelector('#modal-footer'),action=footer.querySelector('[data-action="all-offers"]'),r=action.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return{overflow:document.documentElement.scrollWidth>innerWidth||modal.scrollWidth>modal.clientWidth+1,reachable:!!hit&&(hit===action||action.contains(hit)),action:{left:r.left,right:r.right,top:r.top,bottom:r.bottom,height:r.height}};});
   assert(!geometry.overflow&&geometry.reachable&&geometry.action.height>=44&&geometry.action.bottom<=height+1,'ordinary recovery action stays visible at '+width+'x'+height);await page.screenshot({path:path.join(evidence,'anex-expand-terminal-'+width+'x'+height+'.png')});
   await page.locator('#modal-footer [data-action="all-offers"]').click();await selectAnex();await assertDenied();await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open&&!history.state?.['anytour.prototype.v18.ui.v1']);await page.goForward();await page.locator('#modal-body .error-text').waitFor();await assertDenied();
   await page.setViewportSize({width:width===430?1280:430,height});await assertDenied();assert.equal(expansions(),1,'ordinary reopen/Forward/resize cannot replay the sealed POST');
   await page.locator('#modal-footer [data-action="all-offers"]').click();await page.locator('#modal-body [data-action="offer"][data-key="tourvisor%3Avisual-tv-101"]').click();await page.locator('[data-action="start-lead"]').click();await page.locator('#prototype-lead-form').waitFor();assert.equal(expansions(),1,'an independent offer remains available');
   assert.equal(warnings.length,1);const diagnostic=JSON.parse(warnings[0].slice('[AnyTour search] '.length));assert.equal(diagnostic.backendStage,'expand');assert.equal(diagnostic.backendPhase,'gateway');assert.equal(diagnostic.upstreamStatus,502);assert.equal(diagnostic.elapsedMs,1450);assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);assert(!transport.calls.some(c=>/lead|payment/.test(c.url)));
   records.push({width,height,producer_terminal_retained:true,listing_unconfirmed:121000,retry_after_return:0,expand_POSTs:1,independent_offer_contact:true,diagnostic,geometry,supplier_HTTP:0,real_leads:0,physicalSafari:false});
  }finally{await context.close();}
 }
 fs.writeFileSync(path.join(evidence,'anex-expand-terminal-journey.json'),JSON.stringify({source:'fictional installed-contract response on exact compiled UI',records},null,2));
};
const compactAnexJourney=async(browser,origin,base,evidence)=>{
 for(const [width,height] of [[360,900],[390,900],[430,900],[768,900],[1280,900],[1280,720]]){
  const transport=fixture(),errors=[],forbidden=[],context=await browser.newContext({viewport:{width,height},hasTouch:width===430}),page=await context.newPage();transport.state.anexPackageChoiceCount=40;page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  let release,mark;const calculating=new Promise(resolve=>mark=resolve);
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const req=route.request(),u=new URL(req.url());
    if(u.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
    if(u.origin===origin&&u.pathname.startsWith(base)&&!u.pathname.includes('/data/')){await route.continue();return;}
    try{const value=await transport.json(req.url(),{body:req.postData()});if(JSON.parse(req.postData()||'{}').action==='quote_calculate'){mark();await new Promise(resolve=>release=resolve);}await route.fulfill({status:value.ok===false?502:200,contentType:'application/json',body:JSON.stringify(value)});}catch(error){forbidden.push(error.message);await route.abort();}
   });
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:'',max:'280000'}));await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);await page.locator('.search-submit').click();await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('3 варианта')&&document.querySelector('#search-status').hidden);
   await page.locator('[data-action="all-offers"][data-id="501"]').first().click();await page.locator('#all-offers-list').waitFor();await page.locator('[data-action="offer"][data-key^="anex%3A"]').click();await page.locator('[data-action="refresh-hotel"]').click();await page.waitForFunction(()=>document.querySelector('#modal-body').textContent.includes('ANEX CONCRETE'));await page.locator('[data-action="select-anex-tour"]').click();
   const radios=page.locator('[name="anex-package-choice"]');await page.waitForFunction(()=>document.querySelectorAll('[name="anex-package-choice"]').length===40);assert.equal(await radios.count(),40);assert.equal(await page.locator('.anex-package-options>.anex-pair-option').count(),3);assert.equal(await page.locator('.anex-more-options>.anex-pair-option').count(),37);assert.equal(await page.locator('.anex-more-options').evaluate(el=>el.open),false);assert.equal(await radios.nth(3).isVisible(),false);assert.equal(await page.locator('.flight-option-price strong').count(),0);assert.equal(await page.locator('[data-action="anex-application-preview"]').count(),0);
   const closed=await page.locator('#modal').evaluate(el=>{const r=n=>{const x=n.getBoundingClientRect();return{top:x.top,bottom:x.bottom,width:x.width};},body=document.querySelector('#modal-body'),footer=document.querySelector('#modal-footer'),first=document.querySelector('.anex-pair-option');return{context:r(body.querySelector('.tour-main-details')),body:r(body),footer:r(footer),first:r(first),overflow:el.scrollWidth>el.clientWidth+1||body.scrollWidth>body.clientWidth+1||document.documentElement.scrollWidth>innerWidth};});
   assert.equal(closed.overflow,false);assert(closed.footer.bottom<=height+1);assert(closed.first.top<closed.footer.top,'first canonical option reachable before fixed footer');await page.screenshot({path:path.join(evidence,`anex-compact-closed-${width}x${height}.png`)});
   await page.locator('.anex-more-options>summary').click();await radios.nth(39).check();const exact=await radios.nth(39).getAttribute('value');assert.equal(await radios.nth(39).isChecked(),true);assert.equal(transport.calls.filter(c=>c.action==='quote_calculate').length,0);await page.locator('[data-action="anex-package-calculate"]').click();await calculating;
   assert.equal(await radios.nth(39).isChecked(),true);assert.equal(await radios.nth(39).isDisabled(),true);const retained=await radios.nth(39).evaluate(input=>{const box=input.getBoundingClientRect(),body=document.querySelector('#modal-body').getBoundingClientRect(),footer=document.querySelector('#modal-footer').getBoundingClientRect();return{top:box.top,bottom:box.bottom,bodyTop:body.top,limit:Math.min(body.bottom,footer.top),scroll:document.querySelector('#modal-body').scrollTop};});assert(retained.scroll>0&&retained.top>=retained.bodyTop-1&&retained.bottom<=retained.limit+1,'chosen pair40 stays visible during legacy pending at '+width+'x'+height);assert.equal(await page.locator('.anex-more-options').evaluate(el=>el.open),true);assert.equal(await page.locator('[data-action="anex-application-preview"]').count(),0);await page.screenshot({path:path.join(evidence,`anex-compact-last-pending-${width}x${height}.png`)});release();await page.locator('[data-action="anex-application-preview"]').waitFor();
   assert.match(await page.locator('#modal-body').textContent(),/TEST ANEX PACKAGE 40 OUT/);assert.match(await page.locator('#modal-body').textContent(),/TEST ANEX PACKAGE 40 BACK/);assert.match((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/135678,9/);await page.locator('[data-action="anex-application-preview"]').click();await chooseTelephoneIfOffered(page);await page.locator('[name="phone"]').fill('+79990000000');await page.locator('[name="consent"]').check();await contactLayout(page,width,'ANEX compact lastpair');await page.screenshot({path:path.join(evidence,`anex-compact-contact-${width}x${height}.png`)});
   const before=transport.calls.length;await page.locator('#modal-back').click();assert.match(await page.locator('#modal-body').textContent(),/TEST ANEX PACKAGE 40 OUT/);await page.locator('[data-action="anex-application-preview"]').click();await chooseTelephoneIfOffered(page);assert.equal(await page.locator('[name="phone"]').inputValue(),'+79990000000');assert.equal(await page.locator('[name="consent"]').isChecked(),false);await page.locator('[data-action="close-modal"]').click();await page.goForward();await chooseTelephoneIfOffered(page);await page.locator('#prototype-lead-form').waitFor();assert.equal(await page.locator('[name="phone"]').inputValue(),'+79990000000');assert.equal(transport.calls.length,before,'last-pair Back/reopen/Forward supplier-free');
   if(width===430||width===1280&&height===720){
    if(width===430)await page.setViewportSize({width,height:932});
    const screen=width===430?'iphone':'desktop';
    const chosen=page.locator('.application-choice');
    const labels=await chosen.locator('h3, .chosen-trip strong, dt+dd').allTextContents();
    await page.screenshot({path:path.join(evidence,`anex-application-reload-${screen}-before.png`)});
    const actionCount=()=>transport.calls.filter(c=>/^(search_start|search_poll|quote_|handoff_)/.test(c.action)).length;
    const searchConditions=url=>{
     const query=new URL(url).searchParams;
     query.delete('searched');
     query.sort();
     return query.toString();
    };
    const stored=await page.evaluate(()=>history.state?.['anytour.prototype.v18.anex-application.v1']);
    assert.deepEqual(Object.keys(stored).sort(),['budget','destination','scope','tour','version']);
    assert.deepEqual(Object.keys(stored.tour).sort(),['adults','ages','day','flight','hotel','inward','meal','nights','origin','outward','placement','room']);
    assert(!JSON.stringify(stored).includes('+79990000000'),'the saved selection excludes the contact draft');
    const beforeReload=actionCount(),conditions=searchConditions(page.url());
    assert.equal(new URL(page.url()).searchParams.get('searched'),'1');
    const saved=page.locator('#messenger-return');
    for(let i=0;i<2;i++){
     await page.reload();await saved.waitFor();await saved.getByRole('button',{name:'Найти актуальные туры'}).waitFor();
     assert.equal(await saved.getByRole('button').isEnabled(),true);
     assert.equal(searchConditions(page.url()),conditions,'keeps all search conditions on reload');
     const summary=await saved.innerText();
     assert.match(summary,/TEST ANEX PACKAGE 40 OUT/);assert.match(summary,/TEST ANEX PACKAGE 40 BACK/);
     assert.match(summary,/280[\s\u00a0]000/);assert.match(summary,/Цена и наличие требуют новой проверки/);
     assert.match(summary,/2 взрослых/);
     for(const label of labels.slice(0,4))assert(summary.includes(label),`retained tour label ${label}`);
     assert.equal(await page.locator('#prototype-lead-form, [data-action="messenger-open"]').count(),0);
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
     assert.equal(actionCount(),beforeReload,'reload must not replay search, quoting or contact preparation');
    }
    await page.screenshot({path:path.join(evidence,`anex-application-reload-${screen}-after.png`)});
    console.log(`PASS ANEX application reload ${screen}: both flights and saved conditions after two reloads, additional search/quote/handoff calls ${actionCount()-beforeReload}`);
   }
   assert.equal(transport.calls.filter(c=>c.action==='quote_start').length,1);assert.equal(transport.calls.filter(c=>c.action==='quote_calculate').length,1);assert.equal(transport.calls.find(c=>c.action==='quote_calculate').body.choice_ref,exact);assert(!transport.calls.some(c=>/lead|payment/.test(c.url)));assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
  }finally{release?.();await context.close();}
 }
};

async function assertAnexReadyForCalculation(page){
 const calculate=page.locator('#modal-footer [data-action="anex-package-calculate"]');
 assert.equal(await calculate.textContent(),'Уточнить цену с этими рейсами');assert.equal(await calculate.isEnabled(),true);
 assert.equal(await page.locator('#anex-flight-price-status').textContent(),'Выберите перелёт для расчёта полной цены тура.');
 assert.equal(await page.locator('#modal-footer .footer-total').count(),0,'no confirmed total before the pair is priced');
 return calculate;
}
const infantChargeQualification=async(browser,origin,base,evidence)=>{
 for(const width of [430,1280]){
  const transport=fixture(),errors=[],forbidden=[],context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();
  page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
    if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
    try{
     const action=JSON.parse(request.postData()||'{}').action;
     assert.notEqual(action,'additional_prices','unknown infant supplement must use the existing whole-party quote, not APD');
     const result=await transport.json(request.url(),{body:request.postData()});
     if(result.data?.provider==='anex'&&Array.isArray(result.data.hotels))for(const hotel of result.data.hotels)for(const tour of hotel.tours){
      Object.assign(tour,{children:1,infants:1,infant_charge:{status:'unknown',amount:null,included_in_search_price:null}});
     }
     if(action==='quote_calculate'&&result.data?.status==='quote_verified')result.data.price.amount='157594';
     await route.fulfill({status:result.ok===false?502:200,contentType:'application/json',body:JSON.stringify(result)});
    }catch(error){forbidden.push(error.message);await route.abort();}
   });
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:'1'}));
   await page.locator('.search-submit:not(:disabled)').waitFor();await page.locator('.search-submit').click();await page.waitForFunction(()=>document.querySelector('.hotel-card')&&document.querySelector('#search-status').hidden);
   const disclosure=page.locator('.result-calendar-disclosure');
   if(await disclosure.isVisible()&&await disclosure.getAttribute('aria-expanded')==='false')await disclosure.click();
   const unit=await page.locator('#calendar-units').innerText();
   assert.match(unit,/доплата за младенца уточняется/i);
   await page.locator('#price-calendar [data-action="calendar"]').click();
   const pickerUnit=page.locator('#modal .calendar-units');
   assert.equal(await pickerUnit.innerText(),unit);
   assert.equal(await pickerUnit.evaluate(el=>el.clientWidth>0&&el.scrollWidth<=el.clientWidth+1),true);
   const frameName=`infant-calendar-${width}.png`,frameDir=fs.mkdtempSync(path.join(tmpdir(),'search3-infant-'));
   try {
    await page.screenshot({path:path.join(frameDir,frameName)});
    emitFirstOpenFile(frameDir,frameName,'SEARCH3_INFANT_FRAME');
   } finally {
    fs.rmSync(path.join(frameDir,frameName),{force:true});
    fs.rmdirSync(frameDir);
   }
   await page.locator('[data-action="close-modal"]').click();
   await page.locator('#hotel-501 [data-action="all-offers"]').click();
   const infantRow=page.locator('#all-offers-list .grouped-offer[data-offer-key^="anex%3A"]').first();
   await infantRow.waitFor();
   assert.doesNotMatch(await page.locator('.offer-list-context').innerText(),/Все цены за всех туристов/i);
   assert.match(await infantRow.innerText(),/доплата за младенца уточняется/i);
   const listedAmount=infantRow.locator('.offer-price strong');
   assert.match(await listedAmount.getAttribute('aria-label'),/доплата за младенца уточняется/i);
   assert.equal((await listedAmount.innerText()).replace(/\s/g,''),'от121000₽','group minimum must stay distinct from a confirmed offer');
   if(width===430)await infantRow.screenshot({path:path.join(evidence,'infant-offer-price-430.jpg'),quality:74});
   await infantRow.locator('[data-action="offer"]').click();
   const listingFooter=page.locator('#modal-footer .footer-total');
   assert.match(await listingFooter.innerText(),/Цена из поиска/);
   assert.match(await listingFooter.innerText(),/Доплата за младенца уточняется/i);
   assert.doesNotMatch(await listingFooter.innerText(),/за всех/i);
   assert.equal((await listingFooter.locator('#detail-total').innerText()).replace(/\D/g,''),'121000');
   await page.locator('[data-action="close-modal"]').click();
   await page.locator('[data-action="hotel-details"][data-id="501"]').first().click();await page.locator('#hotel-room-count').waitFor();
   const group=page.locator('.room-offer-choice [data-action="select-hotel-offer"][data-key^="anex%3A"]'),groupRoom=group.locator('xpath=ancestor::*[contains(@class,"hotel-room-card")][1]');
   if(await groupRoom.evaluate(el=>el.tagName==='DETAILS'&&!el.open))await groupRoom.locator(':scope>summary').click();
   const groupKey=await group.getAttribute('data-key');assert.match(await page.locator('.room-offer-choice[data-offer-key="'+groupKey+'"] .room-offer-price-status').textContent(),/доплата за младенца уточняется/i);await group.click();
   await page.waitForFunction(()=>document.querySelector('.hotel-room-cards').textContent.includes('ANEX CONCRETE'));
   const concrete=page.locator('.hotel-room-card').filter({hasText:'ANEX CONCRETE'});
   if(await concrete.evaluate(el=>el.tagName==='DETAILS'&&!el.open))await concrete.locator(':scope>summary').click();
   const choose=concrete.locator('[data-action="select-hotel-offer"]');
   assert.match(await concrete.locator('.room-offer-price-status').textContent(),/доплата за младенца уточняется/i);
   assert.equal(Number((await concrete.locator('.hotel-room-price>strong').textContent()).replace(/\D/g,'')),121000,'exact ANEX listing amount remains qualified before its price action');
   const status=await concrete.locator('.room-offer-price-status').evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth,height:el.clientHeight,scrollHeight:el.scrollHeight}));
   assert(status.width>0&&status.height>0&&status.scrollWidth<=status.width+1&&status.scrollHeight<=status.height+1,'complete infant qualification fits the exact listing row before the direct price action at '+width);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await page.screenshot({path:path.join(evidence,`infant-charge-selected-${width}.png`)});
   assert.equal(transport.calls.filter(c=>c.action==='expand').length,1);assert(!transport.calls.some(c=>['offer','additional_prices','quote_start','quote_calculate'].includes(c.action)||/lead|booking|payment/.test(c.url)));
   assert.deepEqual(transport.calls.find(c=>c.action==='search'&&c.url.endsWith('/api-anex-search3-preview.php')).body.params.childs,[1]);
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   fs.writeFileSync(path.join(evidence,`infant-charge-${width}.json`),JSON.stringify({width,source:'compiled canonical adapter; fictional intercepted infant listing',stage:'listing-before-direct-price-action',qualifierOwner:'exact ANEX room row',listingAmount:121000,age:1,infantCharge:'unknown',amount:null,includedInSearchPrice:null,status,expand:1,quote:0,supplier_HTTP:0,real_leads:0,physical:false},null,2));
   await choose.click();await page.locator('[name="anex-package-choice"]').nth(1).waitFor();
   assert.equal(transport.calls.filter(c=>c.action==='offer').length,1);assert.equal(transport.calls.filter(c=>c.action==='quote_start').length,1);assert.equal(transport.calls.filter(c=>c.action==='quote_calculate').length,0,'multiple returned pairs never calculate automatically');
   assert.equal(await page.locator('[data-action="anex-application-preview"]').count(),0,'unknown whole-party price cannot open contacts');
   const calculate=await assertAnexReadyForCalculation(page);
   await page.screenshot({path:path.join(evidence,`infant-inline-quote-choices-${width}.png`)});
   await page.locator('[name="anex-package-choice"]').nth(1).check();const choice=await page.locator('[name="anex-package-choice"]:checked').getAttribute('value');
   await calculate.click();await page.locator('[data-action="anex-application-preview"]').waitFor();
   assert.match((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/157594/);assert.match(await page.locator('#modal-body').textContent(),/Цена изменилась после проверки/);
   assert.match(await page.locator('#modal-footer').innerText(),/За всех туристов/);
   assert.match(await page.locator('#modal-body').textContent(),/TEST ANEX PACKAGE 2 OUT/);
   assert.equal(transport.calls.filter(c=>c.action==='quote_calculate').length,1);assert.equal(transport.calls.find(c=>c.action==='quote_calculate').body.choice_ref,choice);
   await page.locator('[data-action="anex-application-preview"]').click();await chooseTelephoneIfOffered(page);await page.locator('#prototype-lead-form').waitFor();
   assert.match(await page.locator('.application-choice').textContent(),/ANEX CONCRETE/);assert.match((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/157594/);
   await page.locator('[name="phone"]').fill('+7 000 000-00-00');assert.equal(await page.locator('[name="consent"]').isChecked(),false);
   await page.screenshot({path:path.join(evidence,`infant-inline-quote-contact-${width}.png`)});
   const before=transport.calls.length;await page.locator('#modal-back').click();await page.locator('[data-action="anex-application-preview"]').click();await chooseTelephoneIfOffered(page);await page.locator('#prototype-lead-form').waitFor();
   assert.equal(await page.locator('[name="phone"]').inputValue(),'+7 000 000-00-00');assert.equal(await page.locator('[name="consent"]').isChecked(),false);assert.equal(transport.calls.length,before,'Back/recontinue retains the same full quote and draft without new requests');
   assert.equal(transport.calls.filter(c=>c.action==='additional_prices').length,0);assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);assert(!transport.calls.some(c=>/lead|booking|payment/.test(c.url)));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   fs.writeFileSync(path.join(evidence,`infant-inline-quote-${width}.json`),JSON.stringify({width,source:'compiled canonical adapter; fictional intercepted family whole-party quote',listingAmount:121000,verifiedWholePartyAmount:157594,age:1,infantAmount:null,expand:1,current:1,additional:0,quoteStart:1,pairCalculations:1,choice,ordinaryReturnRequests:0,supplier_HTTP:0,real_leads:0,physical:false},null,2));
  }finally{await context.close();}
 }
 console.log('PASS compiled infant inline whole-party quote at430/1280: unknown qualification→current→explicit pair→gross→contacts/Back; APD/supplier/lead0');
};
const inlineHotelContactJourney=async(browser,origin,base,evidence)=>{
 for(const width of [430,1280])for(const messengerOnly of [false,true]){
  const transport=fixture(),errors=[],forbidden=[],context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();
  let expandStarted,expandRelease,additionalStarted,additionalRelease;
  const expanding=new Promise(resolve=>expandStarted=resolve),expandGate=new Promise(resolve=>expandRelease=resolve),checking=new Promise(resolve=>additionalStarted=resolve),additionalGate=new Promise(resolve=>additionalRelease=resolve);
  page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  const count=action=>transport.calls.filter(call=>call.action===action).length;
  const bounded=(promise,label)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(label+' did not start')),10000);promise.then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});});
  const capture=async stage=>{assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:path.join(evidence,`inline-hotel-${messengerOnly?'messenger-':''}${stage}-${width}.png`)});};
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
    if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
    try{
     const action=JSON.parse(request.postData()||'{}').action;
     if(action==='expand'){expandStarted();await expandGate;}
     if(action==='additional_prices'){additionalStarted();await additionalGate;}
     const result=await transport.json(request.url(),{body:request.postData()});
     await route.fulfill({status:result.ok===false?502:200,contentType:'application/json',body:JSON.stringify(result)});
    }catch(error){forbidden.push(error.message);await route.abort();}
   });
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));
   await page.locator('.search-submit:not(:disabled)').waitFor();
   if(messengerOnly)await page.evaluate(()=>{window.V2_CONFIG.search3ContactMode='messenger-only';});
   await page.locator('.search-submit').click();await page.waitForFunction(()=>document.querySelector('.hotel-card')&&document.querySelector('#search-status').hidden);
   await page.locator('[data-action="hotel-details"][data-id="501"]').first().click();await page.locator('#hotel-room-count').waitFor();
   const group=page.locator('.room-offer-choice [data-action="select-hotel-offer"][data-key^="anex%3A"]');
   const groupRoom=group.locator('xpath=ancestor::*[contains(@class,"hotel-room-card")][1]');
   if(await groupRoom.evaluate(el=>el.tagName==='DETAILS'&&!el.open))await groupRoom.locator(':scope>summary').click();
   await group.click();await bounded(expanding,'inline group expansion');
   assert.equal(await page.locator('.hotel-details-dialog').count(),1);assert.equal(await page.locator('#all-offers-list').count(),0);assert.equal(await page.locator('#hotel-detail-offers').isDisabled(),true);await capture('rooms-pending');
   expandRelease();await page.waitForFunction(()=>document.querySelector('.hotel-room-cards').textContent.includes('ANEX CONCRETE'));
   const concrete=page.locator('.hotel-room-card').filter({hasText:'ANEX CONCRETE'});
   if(await concrete.evaluate(el=>el.tagName==='DETAILS'&&!el.open))await concrete.locator(':scope>summary').click();
   const choose=concrete.locator('[data-action="select-hotel-offer"]');await choose.click();const key=await choose.getAttribute('data-key');
   await bounded(checking,'inline additional price');
   assert.equal(await page.locator('.hotel-details-dialog').count(),1);assert.equal(await page.locator('#hotel-detail-offers').isDisabled(),true);await capture('price-pending');
   additionalRelease();
   if(messengerOnly){
    const check=page.locator('#hotel-detail-offers[data-action="anex-package-quote"]');await check.waitFor();
    assert.equal(await check.textContent(),'Уточнить цену и рейсы');assert.equal(await check.getAttribute('data-key'),key);
    assert.equal(Number((await page.locator('#hotel-detail-min').textContent()).replace(/\D/g,'')),123000);
    assert.match(await page.locator('#hotel-detail-price-status').textContent(),/Расчётная.*требуют проверки/);
    const contacts=page.locator('#messenger-entry,#prototype-lead-form,[data-action="anex-application-preview"]');
    assert.equal(await contacts.count(),0);assert.equal(count('quote_start'),0);await capture('estimate');
    await check.click();const choices=page.locator('[name="anex-package-choice"]');await choices.nth(1).waitFor();
    assert.equal(await contacts.count(),0);assert.equal(count('quote_start'),1);assert.equal(count('quote_calculate'),0);
    const calculate=await assertAnexReadyForCalculation(page);
    await capture('flights');
    await choices.nth(1).check();const choice=await choices.nth(1).getAttribute('value');
    await calculate.click();
    const proceed=page.locator('[data-action="anex-application-preview"]');await proceed.waitFor();
    assert.equal(count('quote_calculate'),1);assert.equal(transport.calls.find(call=>call.action==='quote_calculate').body.choice_ref,choice);
    assert.equal(await proceed.textContent(),'Выбрать способ связи');assert.deepEqual(transport.handoffPreparation,[]);
    await proceed.click();await page.locator('#messenger-entry[data-search3-public-contact="messenger-only"]').waitFor();
    assert.equal(await page.locator('#prototype-lead-form').count(),0);
    assert.match(await page.locator('#modal-body').textContent(),/TEST ANEX PACKAGE 2 OUT/);
    assert.match((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/135678,9/);
    assert.equal(count('expand'),1);assert.equal(count('offer'),1);assert.equal(count('additional_prices'),1);
    assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);assert(!transport.calls.some(call=>/lead|booking|payment/.test(call.url)));
    continue;
   }
   await page.locator('#hotel-detail-offers[data-action="anex-application-preview"]').waitFor();
   assert.equal(Number((await page.locator('#hotel-detail-min').textContent()).replace(/\D/g,'')),123000);assert.match(await page.locator('#hotel-detail-price-status').textContent(),/Расчётная.*менеджер/);await capture('estimate');
   assert.equal(count('expand'),1);assert.equal(count('offer'),1);assert.equal(count('additional_prices'),1);assert.equal(count('quote_start'),0);assert.equal(count('quote_calculate'),0);
   await page.locator('#hotel-detail-offers').click();await page.locator('#prototype-lead-form').waitFor();await page.locator('[name="phone"]').fill('+7 000 000-00-00');await page.locator('[name="consent"]').check();await capture('contact');
   assert.match(await page.locator('#modal-footer').textContent(),/Расчётная стоимость/);const before=transport.calls.length;
   await page.locator('#modal-back').click();await page.locator('#hotel-room-count').waitFor();assert.equal(await page.locator('[data-action="select-hotel-offer"][data-key="'+key+'"]').getAttribute('aria-pressed'),'true');
   await page.locator('#hotel-detail-offers[data-action="anex-application-preview"]').click();await page.locator('#prototype-lead-form').waitFor();assert.equal(await page.locator('[name="phone"]').inputValue(),'+7 000 000-00-00');assert.equal(transport.calls.length,before,'ordinary same-room return never repeats expansion or pricing');
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);assert(!transport.calls.some(call=>/lead|booking|payment/.test(call.url)));
   fs.writeFileSync(path.join(evidence,`inline-hotel-${width}.json`),JSON.stringify({width,source:'compiled current actual adapters; fictional intercepted provider data',key,wholePartyEstimate:123000,finalPriceVerified:false,group:1,current:1,additional:1,package:0,ordinaryReturnRequests:0,supplier_HTTP:0,real_leads:0,physical:false},null,2));
  }finally{expandRelease();additionalRelease();await context.close();}
 }
 console.log('PASS compiled inline hotel journey at430/1280: ordinary estimate/contacts/Back with no package, messenger after selected package verification only; supplier/lead calls0');
};

const filterRecoveryApplyJourney=async(browser,origin,base,evidence)=>{
 const records=[];
 for(const width of [430,1280]){
  const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage(),errors=[],forbidden=[];
  page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
    if(request.resourceType()==='image'){await route.abort();return;}
    forbidden.push(url.pathname);await route.abort();
   });
   await page.goto(origin+base+'visual-search/?scenario=family');
   await page.waitForFunction(()=>document.querySelectorAll('.hotel-card').length===1);
   const tripBefore=await page.locator('#compact-search').textContent();
   await openResultFilters(page,width);
   await page.locator('#hotel-query').fill('Azure');
   await page.locator('#filters [data-filter="meals"][value="Всё включено"]').check();
   await page.locator('#max-price').fill('185000');
   const recovery=page.locator(width===430?'#drawer-recovery [data-recovery-key="budget"]':'#cards [data-recovery-key="budget"]');
   await recovery.waitFor();assert.match(await recovery.textContent(),/187\s*000/);
   await recovery.click();
   assert.equal(await page.locator('#max-price').inputValue(),'187000','explicit recovery replaces the previous retained budget editor');
   assert.equal(await page.locator('#hotel-query').inputValue(),'Azure');
   assert.equal(await page.locator('#filters [data-filter="meals"][value="Всё включено"]').isChecked(),true);
   if(width===430){
    assert.match(await page.locator('#filter-preview-count').textContent(),/1 отель/);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await page.screenshot({path:path.join(evidence,'filter-recovery-draft-430.png')});
    await page.locator('#apply-filters').click();
    await page.waitForFunction(()=>!document.querySelector('#filter-panel').classList.contains('open'));
   }
   await page.waitForFunction(()=>document.querySelectorAll('.hotel-card').length===1);
   assert.match(await page.locator('#active-filters').textContent(),/До 187\s*000/);
   assert.match(await page.locator('#active-filters').textContent(),/Azure/);
   assert.match(await page.locator('#active-filters').textContent(),/Всё включено/);
   assert.equal(await page.locator('#compact-search').textContent(),tripBefore,'dates and family survive recovery and Apply');
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   await page.screenshot({path:path.join(evidence,'filter-recovery-applied-'+width+'.png')});
   if(width===430){
    await openResultFilters(page,width);assert.equal(await page.locator('#max-price').inputValue(),'187000','reopening shows the applied recovery budget');
    assert.equal(await page.locator('#hotel-query').inputValue(),'Azure');
    await page.locator('#max-price').fill('185000');const reset=page.locator('#filter-panel [data-action="reset"]:visible');assert.equal(await reset.count(),1,'one reset action is visible in the mobile filter layout');await reset.click();
    assert.equal(await page.locator('#max-price').inputValue(),'','Reset must clear the retained budget editor before Apply');
    assert.equal(await page.locator('#hotel-query').inputValue(),'');
    assert.equal(await page.locator('#filters [data-filter="meals"][value="Всё включено"]').isChecked(),false);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await page.screenshot({path:path.join(evidence,'filter-reset-draft-430.png')});
    await page.locator('#apply-filters').click();
    await page.waitForFunction(()=>!document.querySelector('#filter-panel').classList.contains('open')&&document.querySelectorAll('.hotel-card').length===1);
    assert.equal(await page.locator('#active-filters').textContent(),'');
    assert.equal(await page.locator('#compact-search').textContent(),tripBefore);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await page.screenshot({path:path.join(evidence,'filter-reset-applied-430.png')});
   }
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   records.push({width,height:900,scenario:'family',ownHotel:900001,party:'2A+[0,8]',budgetBefore:185000,budgetRecovered:187000,remainingHotels:1,query:'Azure',meal:'Всё включено',recoveryApplyAndReopen:width===430,desktopImmediateRecovery:width===1280,resetApplyClearsBudgetAndOtherFilters:width===430,tripPreserved:true,supplier_HTTP:0,real_leads:0});
  }finally{await context.close();}
 }
 fs.writeFileSync(path.join(evidence,'filter-recovery-apply.json'),JSON.stringify({compiled:true,physical_device:false,records},null,2)+'\n');
};

const inlineContactFlightReturn=async(browser,origin,base,evidence)=>{
 const records=[];
 for(const [width,height] of [[430,932],[1280,900],[1280,720]]){
  const context=await browser.newContext({viewport:{width,height}}),page=await context.newPage(),errors=[],forbidden=[];
  page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  const tag=width+'x'+height,amount=()=>page.locator('#modal-footer .footer-total>strong').textContent();
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const r=route.request(),u=new URL(r.url());
    if(u.origin===origin&&u.pathname.startsWith(base)&&!u.pathname.includes('/data/')){await route.continue();return;}
    if(r.resourceType()==='image'){await route.abort();return;}
    forbidden.push(u.pathname);await route.abort();
   });
   {
    await page.goto(origin+base+'visual-search/?scenario=price-change&searched=1');
    const offer=page.locator('.hotel-card [data-card-entry="true"]').first();
    await offer.waitFor();
    const offerKey=await offer.getAttribute('data-key');
    if(width===430){
     const edit=page.locator('#compact-search').getByRole('button',{name:'Изменить поиск'});
     await page.locator('.drawer-trigger').scrollIntoViewIfNeeded();
     await page.locator('.mobile-bottom').waitFor({state:'hidden'});
     assert(await page.locator('.drawer-trigger').isVisible(),'inline filters remain available');
     assert(await edit.isVisible(),'one search edit action stays visible');
     const scrollStart=await page.evaluate(()=>scrollY);
     await page.evaluate(()=>scrollBy({top:360,behavior:'instant'}));
     const bottom=page.locator('.mobile-bottom');
     await bottom.waitFor({state:'visible'});
     assert.equal(await bottom.locator('[data-action="top"]').isVisible(),false,'the sticky header retains search editing');
     await bottom.locator('[data-action="calendar"]').click();
     await page.locator('#date-calendar').waitFor();
     await page.locator('#modal .modal-header [data-action="close-modal"]').click();
     // The first frame after closing restores the saved position. Scroll once that return has finished.
     await page.waitForFunction(()=>!document.querySelector('#modal').open&&history.scrollRestoration==='auto');
     await page.evaluate(y=>scrollTo({top:y,behavior:'instant'}),scrollStart);
     await bottom.waitFor({state:'hidden'});
     await edit.click();
     await page.locator('#search-return:visible').click();
     assert.equal(await offer.getAttribute('data-key'),offerKey,'editing and cancelling preserves the offered tour');
    }
    await offer.click();
    const footer=page.locator('#modal-footer');
    const total=footer.locator('#detail-total');
    await footer.locator('[data-action="start-lead"]').waitFor();
    assert.equal(await page.locator('#detail-total').count(),1);
    assert.equal((await total.textContent()).replace(/\D/g,''),'186400');
    assert.equal(await footer.locator('.tour-fuel-disclosure').count(),1,'fuel terms beside the selected-tour amount');
    await footer.locator('[data-action="start-lead"]').click();
    const approve=footer.locator('[data-action="accept-selected-price"]');
    await approve.waitFor();
    assert.equal(await approve.getAttribute('data-key'),offerKey);
    assert.equal((await total.textContent()).replace(/\D/g,''),'195400');
    const visiblePrice=(await footer.innerText()).replace(/\s+/g,' ');
    assert.match(visiblePrice,/Этот тур в поиске 186 400 ₽/);
    assert.match(visiblePrice,/195 400 ₽/,'show the revised total before accepting');
    assert.doesNotMatch(visiblePrice,/дороже|дешевле|9 000 ₽/i,'no unsupported surcharge for a price change');
    assert.doesNotMatch(visiblePrice,/сбор уточняется/i,'an unknown breakdown must not imply a pending surcharge');
    assert.equal(await page.locator('#modal-body .quote-price-change').count(),0,'changed amount and original listing are together by the action');
    assert.equal(await page.locator('#prototype-lead-form').count(),0,'visitor must accept a changed price');
    const box=await approve.boundingBox();
    assert(box&&box.y>=0&&box.y+box.height<=height+1,'price acceptance fits on screen');
    if(height===720||width===430)await page.screenshot({path:path.join(evidence,'tour-price-review-'+tag+'.png')});
    const fee=footer.locator('.tour-fuel-disclosure');
    assert.equal((await fee.locator('summary').innerText()).trim(),'Детали цены');
    await fee.locator('summary').click();
    assert.equal(await fee.evaluate(el=>el.open),true);
    assert.match(await fee.innerText(),/Разбивка по сборам не указана/i);
    const opened=await approve.boundingBox();
    assert(opened&&opened.y>=0&&opened.y+opened.height<=height+1,'expanded fuel terms keep acceptance visible');
    await fee.locator('summary').click();
    await approve.click();
    await page.locator('#prototype-lead-form').waitFor();
    assert.equal((await amount()).replace(/\D/g,''),'195400');
    await page.locator('#modal-back').click();
    await footer.locator('[data-action="confirm-tour"]').waitFor();
    assert.equal((await total.textContent()).replace(/\D/g,''),'195400','return retains the accepted amount');
   }
   await page.goto(origin+base+'visual-search/?scenario=flights&searched=1');
   await page.locator('.hotel-card [data-action="hotel-details"]').first().click();
   await page.locator('.hotel-room-card').first().waitFor();
   const room=page.locator('.hotel-room-card').first();
   if(await room.evaluate(el=>el.tagName==='DETAILS'&&!el.open))await room.locator(':scope>summary').click();
   const choice=room.locator('[data-action="select-hotel-offer"]:visible').first(),key=await choice.getAttribute('data-key'),listingAmount=await page.locator('.room-offer-choice[data-offer-key="'+key+'"] .hotel-room-price>strong').textContent();
   await choice.click();await page.locator('#prototype-lead-form').waitFor();
   assert.equal(await amount(),listingAmount,'one exact room action reaches the checked manager-flight contacts');
   await page.locator('#modal-back').click();
   const row=page.locator('.room-offer-choice.selected');await row.waitFor();assert.equal(await row.getAttribute('data-offer-key'),key,'ordinary Back retains the same exact room before optional inline flight selection');
   await row.locator('[data-action="hotel-flights"]').click();
   await row.locator('.hotel-flight-inline [name="flight-pair"]').first().waitFor();
   assert.equal(await row.locator('[name="flight-pair"]:checked').count(),0,'inventory alone cannot select a pair');
   await row.locator('[name="flight-pair"][value="1"]').check();
   const checked=await amount();
   assert.equal(await row.locator('.hotel-room-price>strong').textContent(),checked,'row and footer show the same whole-tour pair amount');
   await row.locator('.room-flight-preview').scrollIntoViewIfNeeded();
   await page.screenshot({path:path.join(evidence,'site215-inline-'+tag+'.png')});
   await page.locator('#hotel-detail-offers').click();await page.locator('#prototype-lead-form').waitFor();
   assert.equal(await amount(),checked);assert.equal(await page.locator('#modal-title').textContent(),'Заявка на тур');
   await page.locator('[name="phone"]').fill('70000001234');await page.locator('[name="consent"]').check();
   const phone=await page.locator('[name="phone"]').inputValue();
   await page.locator('[data-action="contact-flights"]').click();await page.locator('#tour-flight-options [name="flight-pair"]').first().waitFor();
   if(width===1280){
    const cards=await page.locator('#tour-flight-options .flight-option:visible').evaluateAll(rows=>rows.slice(0,2).map(row=>row.getBoundingClientRect().toJSON()));
    assert.equal(cards.length,2);
    assert(cards[0].right<=cards[1].left&&Math.abs(cards[0].top-cards[1].top)<1,'both fares can be compared side by side');
   }
   await page.screenshot({path:path.join(evidence,'site215-editor-'+tag+'.png')});
   await page.locator('[name="flight-pair"][value="2"]').check();await page.locator('#modal-footer [data-action="modal-back"]').click();
   await page.locator('#prototype-lead-form').waitFor();assert.equal(await amount(),checked);assert.equal(await page.locator('[name="phone"]').inputValue(),phone);assert.equal(await page.locator('[name="consent"]').isChecked(),true);
   await page.locator('[data-action="contact-flights"]').click();await page.locator('[name="flight-pair"][value="2"]').check();
   const applied=await page.locator('#flight-total').textContent();await page.locator('[data-action="apply-flight"]').click();
   await page.locator('#prototype-lead-form').waitFor();assert.equal(await amount(),applied);assert.equal(await page.locator('[name="phone"]').inputValue(),phone);assert.equal(await page.locator('[name="consent"]').isChecked(),false);
   await page.screenshot({path:path.join(evidence,'site215-contact-'+tag+'.png')});
   const geometry=await page.locator('#modal').evaluate(el=>{const body=el.querySelector('#modal-body'),footer=el.querySelector('#modal-footer'),b=body.getBoundingClientRect(),f=footer.getBoundingClientRect();return {dialogOverflow:el.scrollWidth>el.clientWidth+1,bodyOverflow:body.scrollWidth>body.clientWidth+1,bodyBottom:b.bottom,footerTop:f.top,footerBottom:f.bottom,viewport:innerHeight};});
   assert.equal(geometry.dialogOverflow,false);assert.equal(geometry.bodyOverflow,false);assert(geometry.footerBottom<=geometry.viewport+1);assert(geometry.bodyBottom<=geometry.footerTop+1);
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   records.push({width,height,key,checked,applied,directContactsApplyCancel:true,phoneRetained:true,changedConsentReset:true,geometry,supplier_HTTP:0,real_leads:0});
  }finally{await context.close();}
 }
 fs.writeFileSync(path.join(evidence,'site215-contact-return.json'),JSON.stringify({compiled:true,physical_device:false,records},null,2)+'\n');
};

const tvCardRoomsJourney=async(browser,origin,base,evidence)=>{
 const records=[];
 for(const [width,height] of [[430,900],[1280,900],[1280,720]]){
  const transport=fixture(),errors=[],forbidden=[],context=await browser.newContext({viewport:{width,height}}),page=await context.newPage();
  page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  const tag=width+'x'+height,key='tourvisor%3Avisual-tv-101',quoteCalls=()=>transport.calls.filter(c=>c.url==='/api-v2.php'&&c.action==='tour').length,flightCalls=()=>transport.calls.filter(c=>c.url==='/api-v2.php'&&c.action==='flights').length;
  const row=()=>page.locator('.room-offer-choice[data-offer-key="'+key+'"]'),amount=()=>page.locator('#modal-footer .footer-total>strong').textContent();
  const capture=async name=>{
   const geometry=await page.locator('#modal').evaluate(el=>{const body=el.querySelector('#modal-body'),b=body.getBoundingClientRect(),f=el.querySelector('#modal-footer').getBoundingClientRect(),title=el.querySelector('#modal-title');return{horizontalOverflow:el.scrollWidth>el.clientWidth+1,bodyBottom:b.bottom,bodyHeight:b.height,bodyScroll:body.scrollTop,footerTop:f.top,footerBottom:f.bottom,footerHeight:f.height,viewport:innerHeight,title:title.textContent,titleClipped:title.scrollWidth>title.clientWidth+1};});
   assert.equal(geometry.horizontalOverflow,false);assert(geometry.footerHeight===0&&name==='rooms'||geometry.bodyBottom<=geometry.footerTop+1);assert(geometry.footerBottom<=geometry.viewport+1);
   await page.screenshot({path:path.join(evidence,'tv-card-'+name+'-'+tag+'.png')});return geometry;
  };
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const req=route.request(),u=new URL(req.url()),body=req.postData()?JSON.parse(req.postData()):{},action=u.searchParams.get('action')||body.action;
    if(u.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
    if(u.origin===origin&&u.pathname.startsWith(base)&&!u.pathname.includes('/data/')){await route.continue();return;}
    try{
     let value=await transport.json(req.url(),{body:req.postData()});
     // Fictional TV minimum makes this exact row the card representative. It
     // never changes the supplier contract or promotes browser price authority.
     if(u.pathname==='/api-v2.php'&&action==='search_results')value=value.map(h=>({...h,tours:h.tours.map(t=>({...t,price:90000,operator:{name:'FUN&SUN'}}))}));
     if(u.pathname==='/api-v2.php'&&action==='tour')value={...value,price:90000,operator:{name:'FUN&SUN'}};
     await route.fulfill({contentType:'application/json',body:JSON.stringify(value)});
    }catch(e){forbidden.push(e.message);await route.abort();}
   });
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));
   await page.locator('.search-submit:not(:disabled)').click();await page.waitForFunction(()=>document.querySelector('.hotel-card')&&document.querySelector('#search-status').hidden);
   const card=page.locator('.hotel-card .hotel-price [data-key="'+key+'"]');assert.equal(await card.count(),1);
   const hotelCard=page.locator('.hotel-card').filter({has:page.locator('.hotel-price [data-key="'+key+'"]')}),list=hotelCard.locator('[data-action="all-offers"]');
   assert.equal(await card.textContent(),'Номера и цены');assert.equal(await hotelCard.locator('[data-action="hotel-details"]').count(),1,'hotel name remains the single information entry');
   assert.equal(await list.count(),1);assert.match(await list.textContent(),/Туры списком \(2\)/);
   const cardEntry=await hotelCard.evaluate(el=>({horizontalOverflow:el.scrollWidth>el.clientWidth+1,actions:[...el.querySelectorAll('.hotel-price .primary,.card-all-offers')].map(b=>({text:b.textContent.trim(),action:b.dataset.action,key:b.dataset.key||null,height:b.getBoundingClientRect().height,width:b.getBoundingClientRect().width}))}));
   assert.equal(cardEntry.horizontalOverflow,false);assert(cardEntry.actions.every(b=>b.height>=43.5),'primary and subordinate entry retain ordinary pointer targets');assert.equal(cardEntry.actions[0].key,key);
   const placement=await hotelCard.evaluate(el=>{
    const rect=selector=>el.querySelector(selector).getBoundingClientRect();
    const primary=rect('.hotel-price .primary'),secondary=rect('.card-all-offers'),room=rect('.card-minimum-offer');
    return {aligned:Math.abs(primary.left-secondary.left)<=1&&Math.abs(primary.width-secondary.width)<=1,
     listAfterDetails:secondary.top>=room.bottom-1,listAfterPrice:secondary.top>=primary.bottom-1};
   });
   assert(placement.listAfterPrice,'the list action is below the representative price');
   assert(width<=760?placement.listAfterDetails:placement.aligned,'mobile keeps room details together and desktop groups the two actions');
   await hotelCard.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(evidence,'tv-card-card-'+tag+'.png')});
   await list.click();await page.locator('#all-offers-list [data-action="offer"][data-key="'+key+'"]').waitFor();
   assert.equal(quoteCalls(),0);assert.equal(flightCalls(),0,'opening the list does not request flights');
   await page.screenshot({path:path.join(evidence,'tv-card-list-'+tag+'.png')});
   await page.locator('[data-action="close-modal"]').click();assert.equal(await card.isVisible(),true,'ordinary list Close returns to the same representative');
   // The preserved explicit-details branch is a controlled legacy-route
   // comparison inside this candidate, not a separately installed old source.
   await card.evaluate(el=>delete el.dataset.cardEntry);await card.click();await page.locator('[data-action="start-lead"]').waitFor();
   const legacy=await capture('legacy-details');assert.equal(quoteCalls(),0);assert.equal(flightCalls(),0);
   await page.locator('[data-action="close-modal"]').click();await card.evaluate(el=>el.dataset.cardEntry='true');
   await card.click();await row().waitFor({state:'visible'});
   assert.equal(await row().getAttribute('aria-current'),null);
   assert.equal(await page.locator('#hotel-detail-offers').getAttribute('data-key'),null);assert.equal(await row().evaluate(el=>el.closest('[data-room]').dataset.room),'STANDARD SEA VIEW');assert.match(await row().locator('.room-offer-price-status').textContent(),/Цена.*провер/);assert.equal(await row().locator('.hotel-room-price').isVisible(),true);assert.equal(await row().locator('.room-choice-selected').isVisible(),false);assert(await row().locator('[data-action="select-hotel-offer"]').evaluate(el=>el.getBoundingClientRect().height>=43.5),'room choice retains a usable pointer target');
   assert.equal(quoteCalls(),0,'room entry does not fetch or verify a price');assert.equal(flightCalls(),0,'room entry does not request flights');
   const selected=await capture('rooms');
   if(width===430||height===720)await assertRoomSectionBoundary(page);
   await row().locator('[data-action="select-hotel-offer"]').click();await page.locator('#modal[open] #prototype-lead-form').waitFor();
   assert.equal(quoteCalls(),1);assert.equal(flightCalls(),0,'ordinary continuation leaves flight choice to manager');assert.match(await amount(),/90\s*000/);assert.match(await page.locator('#modal-body').textContent(),/Рейс уточнит менеджер|Перелёт уточнит менеджер/);
   await page.locator('[name="phone"]').fill('70000001234');await page.locator('[name="comment"]').fill('Fictional retained card draft');await page.locator('[name="consent"]').click();
   const manager=await capture('manager-contact'),beforeReturn=transport.calls.length;
   await page.locator('#modal-back').click();await row().waitFor({state:'visible'});assert.equal(await row().getAttribute('aria-current'),'true');
   assert.equal(await page.locator('#hotel-detail-offers').textContent(),'Продолжить');assert.match(await page.locator('#hotel-detail-price-status').textContent(),/Цена предложения.*перелёт уточняется/);const checkedRooms=await capture('checked-rooms');
   await row().locator('[data-action="hotel-flights"]').click();await row().locator('.hotel-flight-inline [name="flight-pair"]').first().waitFor();
   assert.equal(flightCalls(),1);assert.equal(quoteCalls(),1);assert.equal(await row().locator('[name="flight-pair"]:checked').count(),0);
   await row().locator('[name="flight-pair"][value="1"]').click();assert.match(await page.locator('#hotel-detail-min').textContent(),/133\s*500/);assert.equal(await row().locator('.hotel-room-price').isVisible(),false);const pairRooms=await capture('pair-rooms');
   await page.locator('#hotel-detail-offers').click();await page.locator('#modal[open] #prototype-lead-form').waitFor();
   assert.match(await amount(),/133\s*500/);assert.equal(await page.locator('[name="phone"]').inputValue(),'70000001234');assert.equal(await page.locator('[name="comment"]').inputValue(),'Fictional retained card draft');assert.equal(await page.locator('[name="consent"]').isChecked(),false,'changed exact pair resets consent');
   const pairContact=await capture('pair-contact'),afterPair=transport.calls.length;
   await page.locator('#modal-back').click();await row().waitFor({state:'visible'});await page.locator('[data-action="close-modal"]').click();
   const selection=hotelCard.locator('.current-card-selection');
   await selection.waitFor();
   assert.equal(await selection.locator('.card-selection-flight').innerText(),'Рейсы выбраны');
   assert.doesNotMatch(await selection.innerText(),/\d{1,2}:\d{2}/,'departure times belong in the itinerary');
   assert(await selection.locator('.card-selection-trip').isVisible());
   assert(await selection.evaluate(node=>node.hasAttribute('data-shared-dates')));
   assert.equal(await hotelCard.locator('.price-trip-summary .listing-dates:visible, .card-minimum-offer>strong:visible').count(),0,'matching dates appear only once');
   const chosen=selection.locator('.card-selection-price strong'),starting=hotelCard.locator('.starting-price strong');
   assert.match(await chosen.textContent(),/133\s*500/);assert.match(await starting.textContent(),/90\s*000/);
   assert(await hotelCard.locator('.listing-price-label').isVisible(),'a separate label identifies the original search price');
   const fontSize=el=>el.evaluate(n=>parseFloat(getComputedStyle(n).fontSize));
   assert(await fontSize(chosen)>await fontSize(starting),'selected price has visual priority over search price');
   await card.click();await row().waitFor({state:'visible'});
   assert.match(await page.locator('#hotel-detail-min').textContent(),/133\s*500/);await page.locator('#hotel-detail-offers').click();await page.locator('#modal[open] #prototype-lead-form').waitFor();
   assert.equal(await page.locator('[name="phone"]').inputValue(),'70000001234');
   const reopenCalls=transport.calls.slice(afterPair).map(c=>({url:c.url,action:c.action??null,body:c.body,query:c.query}));
   assert.deepEqual(reopenCalls,[{url:base+'data/local-tv-catalog-read-v1.php',action:null,body:{},query:{'oldLocalHotelIds[]':'501'}}],'same card reopen only refreshes the existing LOCAL hotel presentation');
   assert.equal(quoteCalls(),1,'same card reopen reuses the current tour');assert.equal(flightCalls(),1,'same card reopen reuses the exact pair');assert.equal(afterPair,beforeReturn+1,'only the explicit optional flight request was added before reopen');
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);assert.equal(transport.calls.some(c=>String(c.action).startsWith('handoff_')),false,'TV does not borrow ANEX bot producer');
   records.push({width,height,key,cardEntry,listReturnSameOffer:true,legacyRouteComparison:'preserved explicit-details branch in same candidate',legacy,selected,checkedRooms,pairRooms,manager,pairContact,quoteCalls:quoteCalls(),flightCalls:flightCalls(),reopenCalls,sameExactOffer:true,draftRetained:true,changedConsentReset:true,supplier_HTTP:0,real_leads:0});
  }finally{await context.close();}
 }
 fs.writeFileSync(path.join(evidence,'tv-card-rooms-receipt.json'),JSON.stringify({compiled:true,physical:false,records},null,2)+'\n');
};

async function roomLayoutsJourney(browser,origin,base,evidence){
 for(const [width,height] of [[430,932],[1280,800]]){
  const context=await browser.newContext({viewport:{width,height},isMobile:width===430,hasTouch:width===430}),page=await context.newPage();
  const transport=fixture(),calls=[],errors=[],failed=[];
  page.setDefaultTimeout(10000);
  const fixtures=[{id:9001,bedroomCount:1,sleepingPlaces:'1 двуспальная кровать'},
   {id:9002,bedroomCount:2,sleepingPlaces:'1 двуспальная кровать и 2 односпальные кровати'}];
  page.on('pageerror',error=>errors.push(error.message));
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const request=route.request(),url=new URL(request.url()),action=url.searchParams.get('action');
    if(url.pathname==='/test-photo.svg'){
     await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect width="700" height="500" fill="#dae2f3"/></svg>'});return;
    }
    if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
    try{
     const roomRead=url.pathname==='/api-v2.php'&&action==='rooms';
     let value=roomRead?fixtures:await transport.json(request.url(),{body:request.postData()});
     if(roomRead)calls.push(url.searchParams.getAll('ids[]').map(Number));
     if(url.pathname==='/api-v2.php'&&action==='search_results')value=value.map(h=>{
      const first={...h.tours[0],roomId:9001};
      return {...h,tours:[first,{...first,id:'visual-tv-family',roomId:9002,roomType:'FAMILY SUITE',price:151000,meal:{id:3,name:'BB'}}]};
     });
     await route.fulfill({contentType:'application/json',body:JSON.stringify(value)});
    }catch(error){failed.push(error.message);await route.abort();}
   });
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));
   await page.locator('.search-submit:not(:disabled)').click();
   await page.locator('.hotel-card [data-action="hotel-details"][data-id="501"]').click();
   const standard=page.locator('.hotel-room-card[data-room="STANDARD SEA VIEW"]'),family=page.locator('.hotel-room-card[data-room="FAMILY SUITE"]');
   await family.waitFor();
   assert.deepEqual(calls,[],'layout loading does not delay rooms and prices');
   const amount=room=>room.locator('.hotel-room-price>strong').innerText();
   const amounts=await Promise.all([amount(standard),amount(family)]);
   assert.match(amounts[0],/120\s*000/);assert.match(amounts[1],/151\s*000/);
   const layout=page.getByRole('button',{name:'Показать планировки',exact:true});
   await layout.click();
   await family.locator('.room-layout-note').waitFor();
   assert.deepEqual(calls,[[9001,9002]]);
   assert.equal(await standard.locator('.room-layout-note').innerText(),'1 спальня · 1 двуспальная кровать');
   assert.equal(await family.locator('.room-layout-note').innerText(),'2 спальни · 1 двуспальная кровать и 2 односпальные кровати');
   assert.deepEqual(await Promise.all([amount(standard),amount(family)]),amounts);
   await page.locator('#hotel-rooms-heading').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
   assert(await page.locator('#modal-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   await page.screenshot({path:path.join(evidence,'room-layouts-'+width+'x'+height+'.png')});
   const key='tourvisor%3Avisual-tv-101',choice=standard.locator('[data-action="select-hotel-offer"][data-key="'+key+'"]');
   const meal=await standard.locator('.room-offer-meal').textContent();
   await choice.click();
   await page.locator('#modal[open] #prototype-lead-form').waitFor();
   assert.match(await page.locator('#modal-footer .footer-total>strong').textContent(),/120\s*000/);
   await page.locator('#modal-back').click();
   await standard.locator('.room-layout-note').waitFor();
   assert.equal(await choice.getAttribute('aria-pressed'),'true');
   assert.equal(await standard.locator('.room-offer-meal').textContent(),meal);
   assert.match(await page.locator('#hotel-detail-min').textContent(),/120\s*000/);
   assert.deepEqual(calls,[[9001,9002]],'return reuses the existing room layouts');
   assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);
  }finally{await context.close();}
 }
 console.log('PASS compiled exact Tourvisor room layouts 430/1280: two descriptions, optional batch, exact price/meal/selection retained on Back; supplier HTTP0');
}

const terminalHotelRecovery=async(browser,origin,base,evidence)=>{
 const records=[];
 for(const [width,height] of [[430,900],[1280,900],[1280,720]]){
  const transport=fixture(),errors=[],forbidden=[],context=await browser.newContext({viewport:{width,height}}),page=await context.newPage();
  page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  let release,entered;const pending=new Promise(resolve=>release=resolve),started=new Promise(resolve=>entered=resolve),key='tourvisor%3Avisual-tv-101';
  const row=()=>page.locator('.room-offer-choice[data-offer-key="'+key+'"]'),quoteCalls=()=>transport.calls.filter(c=>c.url==='/api-v2.php'&&c.action==='tour').length;
  const snapshot=()=>page.evaluate(()=>({trip:document.querySelector('#compact-search').textContent,filters:document.querySelector('#active-filters').textContent,query:document.querySelector('#hotel-query').value,max:document.querySelector('#max-price').value,sort:document.querySelector('#sort').value,keys:[...document.querySelectorAll('.hotel-card [data-card-entry]')].map(el=>el.dataset.key)}));
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const req=route.request(),u=new URL(req.url()),body=req.postData()?JSON.parse(req.postData()):{},action=u.searchParams.get('action')||body.action;
    if(u.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
    if(u.origin===origin&&u.pathname.startsWith(base)&&!u.pathname.includes('/data/')){await route.continue();return;}
    try{
     const value=await transport.json(req.url(),{body:req.postData()});
     if(u.pathname==='/api-v2.php'&&action==='tour'){entered();await pending;await route.fulfill({status:410,contentType:'application/json',body:JSON.stringify({error:'offer_expired'})});return;}
     await route.fulfill({contentType:'application/json',body:JSON.stringify(value)});
    }catch(e){forbidden.push(e.message);await route.abort();}
   });
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));
   await page.locator('.search-submit:not(:disabled)').click();await page.waitForFunction(()=>document.querySelector('.hotel-card')&&document.querySelector('#search-status').hidden);
   await openResultFilters(page,width);await page.locator('#hotel-query').fill('Вымышленный');await page.locator('#max-price').fill('180000');
   if(width===430){await page.locator('#apply-filters').click();await page.waitForFunction(()=>!document.querySelector('#filter-panel').classList.contains('open'));}
   const before=await snapshot(),card=page.locator('.hotel-card .hotel-price [data-key="'+key+'"]');
   await card.click();await row().waitFor({state:'visible'});assert.equal(await row().locator('[data-action="hotel-flights"]').count(),1);
   await row().locator('[data-action="select-hotel-offer"]').click();await started;await page.waitForFunction(()=>document.querySelector('#hotel-detail-offers')?.disabled);
   assert.equal(quoteCalls(),1);assert.equal(await row().locator('[data-action="hotel-flights"]').count(),0,'pending quote does not advertise an action its handler rejects');
   assert.match(await row().locator('.room-flight-preview [role="status"]').textContent(),/Проверяем цену тура/);
   release();await page.waitForFunction(()=>document.querySelector('#hotel-detail-offers')?.textContent==='К результатам');
   const recovery=page.locator('#hotel-detail-offers');assert.equal(await recovery.isEnabled(),true);assert.equal(await recovery.getAttribute('data-action'),'close-modal');assert.equal(await recovery.getAttribute('data-key'),null);
   assert.equal(await row().locator('.room-flight-preview').count(),0,'expired price never leaves an unusable optional-flight invitation');assert.match(await page.locator('#hotel-detail-price-status').textContent(),/ист[её]к|недоступ|не удалось/i);
   const geometry=await recovery.evaluate(el=>{const r=el.getBoundingClientRect(),d=document.querySelector('#modal'),body=document.querySelector('#modal-body').getBoundingClientRect(),footer=document.querySelector('#modal-footer').getBoundingClientRect();return{button:{x:r.x,y:r.y,right:r.right,bottom:r.bottom,height:r.height},horizontalOverflow:d.scrollWidth>d.clientWidth+1,bodyBottom:body.bottom,footerTop:footer.top,footerBottom:footer.bottom,viewport:innerHeight,width:innerWidth};});
   assert.equal(geometry.horizontalOverflow,false);assert(geometry.button.x>=0&&geometry.button.right<=width+1&&geometry.button.height>=43.5);assert(geometry.button.bottom<=height+1&&geometry.bodyBottom<=geometry.footerTop+1&&geometry.footerBottom<=height+1,'recovery stays available above the short-screen bottom');
   await page.screenshot({path:path.join(evidence,'hotel-terminal-recovery-'+width+'x'+height+'.png')});
   const requests=transport.calls.length;await recovery.click();await page.waitForFunction(()=>!document.querySelector('#modal').open);
   assert.deepEqual(await snapshot(),before,'ordinary recovery retains dates, party, filters, sort and exact result keys');assert.equal(transport.calls.length,requests,'return to results never replays the failed quote');assert.equal(await card.isVisible(),true);
   assert.equal(quoteCalls(),1);assert.equal(transport.calls.filter(c=>c.action==='flights'||String(c.action).startsWith('handoff_')).length,0);assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   records.push({width,height,key,terminal:'HTTP410 fictional intercepted fixture',quoteCalls:1,pendingInertActionRemoved:true,terminalFlightInvitationRemoved:true,recovery:'close-modal',resultsStateRetained:true,recoveryRequests:0,geometry,supplier_HTTP:0,real_leads:0});
  }finally{release();await context.close();}
 }
 fs.writeFileSync(path.join(evidence,'hotel-terminal-recovery.json'),JSON.stringify({compiled:true,physical:false,records},null,2)+'\n');
 console.log('PASS compiled ordinary hotel terminal recovery430/1280/short720: pending status, no dead flight action, working results return retains search/filters/sort/exactkeys; supplier/lead calls0');
};


(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch();const receipts=[];
 try{
   if(process.argv.includes('--messenger-only')){
    await require('./search3-visual-messenger-browser.cjs')({browser,origin,base,evidence});return;
   }
   await require('./search3-visual-hotel-journey.cjs')();
   await roomLayoutsJourney(browser,origin,base,evidence);
   await tvCardRoomsJourney(browser,origin,base,evidence);
   await terminalHotelRecovery(browser,origin,base,evidence);
   await inlineContactFlightReturn(browser,origin,base,evidence);
   await inlineHotelContactJourney(browser,origin,base,evidence);
   await infantChargeQualification(browser,origin,base,evidence);
   await localCivilDateJourney(browser,origin,base,evidence);
   await filterRecoveryApplyJourney(browser,origin,base,evidence);
  for(const width of [390,1280]){
   const transport=fixture(),errors=[],forbidden=[],context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const req=route.request(),url=new URL(req.url());
    if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
    if(url.origin===origin&&url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
    try{const value=await transport.json(req.url(),{body:req.postData()});await route.fulfill({contentType:'application/json',body:JSON.stringify(value)});}catch(error){forbidden.push(error.message);await route.abort();}
   });
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));
   await page.locator('.search-submit:not(:disabled)').waitFor();
   assert.equal(transport.calls.filter(call=>call.action==='search_start').length,0,'default page does not auto-search');
   await page.locator('.search-submit').click();await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('2 варианта'));
   await page.locator('[data-action="all-offers"][data-id="501"]').click();
   await page.locator('#modal-body [data-action="offer"][data-key^="anex%3A"]').waitFor();
   assert.equal(await page.locator('#modal-body [data-action="offer"][data-key^="tourvisor%3A"]').count(),1);
   assert.equal(await page.locator('#modal-body [data-action="offer"][data-key^="andromeda%3A"]').count(),0);
   assert(!transport.calls.some(call=>call.url.includes('andromeda')),'unmodified compiled config sends no SAMO requests');
   assert(transport.calls.some(call=>call.action==='search_start'));assert(transport.calls.some(call=>call.url.endsWith('/api-anex-search3-preview.php')));
   await page.screenshot({path:path.join(evidence,'samo-paused-'+width+'.png')});
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   fs.writeFileSync(path.join(evidence,'samo-paused-'+width+'.json'),JSON.stringify({width,providers:['tourvisor','anex'],samo_requests:0,supplier_HTTP:0,real_leads:0,physicalSafari:false},null,2));await context.close();
  }
  console.log('PASS compiled default config at390/1280: TV + direct ANEX offers; SAMO requests0');
  await searchDeliveryJourney(browser,origin,base,evidence);
  enableSamoFixture=true;
  // Fail the affected pointer/geometry case before the complete historical matrices.
  await calendarViewportFitJourney(browser,origin,base,evidence);
  // Complete, independent matrices share only immutable compiled assets. The
  // first two use this browser; the large-flight owner retains its own browser,
  // server and evidence directory. Default/SAMO-mode transition tests above stay
  // ordered. Retain every rejection and settle every matrix before shared cleanup.
  const completed=await Promise.allSettled([
   remainingCalendarJourney(browser,origin,base,evidence),
   resultFilterViewportJourney(browser,origin,base,evidence),
   formPickerActionJourney(browser,origin,base,evidence),
   (async()=>{
  const pendingWidths=[360,390,430,768,1280],widthFailures=[];
  const runWidth=async width=>{
  const transport=fixture({tvFuel:20686}),errors=[],forbidden=[],flightDownloads=[],context=await browser.newContext({viewport:{width,height:900}});
  let releaseInitialCatalog,releaseAnexQuote,releaseSamoPair;
  try{
  const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));page.on('request',request=>{if(new URL(request.url()).pathname.endsWith('/flight-picker-ui-v1.js'))flightDownloads.push(request.url());});
  transport.state.countryGates['1']=new Promise(resolve=>releaseInitialCatalog=resolve);
  await page.addInitScript(()=>{window.quoteFailures=[];window.addEventListener('anytour:quote-failure',e=>window.quoteFailures.push(e.detail));});
  let markAnexQuotePending;let anexQuotePending=new Promise(resolve=>markAnexQuotePending=resolve);
  let markSamoPairPending;let samoPairGate=new Promise(resolve=>releaseSamoPair=resolve);
  await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
   const req=route.request(),u=new URL(req.url());
   if(u.pathname==='/test-missing-photo.svg'){await route.fulfill({status:404,contentType:'text/plain',body:'Fictional photo unavailable'});return;}
   if(u.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
   if(u.pathname.startsWith(base)&&!u.pathname.includes('/data/')){await route.continue();return;}
   try{const value=await transport.json(req.url(),{body:req.postData()});if(value.kind==='country'&&value.items)value.items.push(...['Египет','ОАЭ','Таиланд','Вьетнам','Мальдивы','Шри-Ланка','Китай','Россия','Австрия','Саудовская Аравия'].map((name,i)=>({id:100+i,kind:'country',parentId:null,name,slug:'test-country-'+i,revision:1,tourvisorIds:[String(100+i)]})));if(value.data?.state==='flight_selection_required'&&!transport.state.samoSolePair)value.data.flights.push(...value.data.flights.map((f,i)=>({...f,name:'TEST SAMO ALTERNATIVE '+i,flight_ref:'flight_'+String(i+3).repeat(32)})));if(JSON.parse(req.postData()||'{}').action==='quote_select_flights'){markSamoPairPending?.();await samoPairGate;}if(u.pathname.includes('anex')&&value.data?.status==='quote_verified')await new Promise(resolve=>{releaseAnexQuote=resolve;markAnexQuotePending();});await route.fulfill({status:value.ok===false?502:200,contentType:'application/json',body:JSON.stringify(value)});}catch(e){forbidden.push(e.message);await route.abort();}
  });
  if(width===360||width===430){
   releaseInitialCatalog();delete transport.state.countryGates['1'];
   await hotelPickerBlock(page,width,transport,origin,base,evidence);
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   receipts.push({width,targeted_hotel_picker:true,supplier_requests:0,lead_requests:0});return;
  }
  await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:'',searched:'1',stars:'4'}));
  const hydrationControls=page.locator('#search-form .search-primary button:visible,#quick-stars button:visible,#quick-meal:visible,#quick-budget:visible,#search-form .search-submit:visible');
  assert.equal(await page.locator('#search-form').getAttribute('aria-busy'),'true','initial form discloses catalog/URL hydration');
  if(width<=760){
   assert(await page.locator('#quick-meal').isVisible());
   assert(await page.locator('#quick-budget').isVisible(),'secondary budget remains visible during hydration');
   assert(await page.locator('#quick-budget').isDisabled(),'direct budget access cannot bypass initial hydration');
  }
  assert(await hydrationControls.count()>0);
  assert.equal(await hydrationControls.evaluateAll(controls=>controls.every(control=>control.disabled)),true,'initial controls cannot accept input that URL hydration would overwrite');
  assert.equal(await page.locator('#destination-label').textContent(),'Загружаем направления…','initial destination never exposes a missing catalog value');
  assert.doesNotMatch(await page.locator('#country').getAttribute('aria-label'),/undefined|null/i,'initial destination accessible name stays truthful');
  assert.equal(await page.locator('#results').evaluate(node=>node.classList.contains('results-pristine')),true,'initial results shell is marked pristine before catalog hydration');
  assert.match(await page.locator('#cards').textContent(),/Готовим поиск/,'initial results shell truthfully describes hydration');
  assert.equal(await page.locator('#price-calendar').isVisible(),false,'initial results shell cannot flash the post-search calendar');
  assert.equal(await page.locator('.results-toolbar').isVisible(),false,'initial results shell cannot flash post-search controls');
  releaseInitialCatalog();delete transport.state.countryGates['1'];
  await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);
  assert.equal(await page.locator('#search-form').getAttribute('aria-busy'),'false');
  await mobileQuickFieldLayout(page,width);
  assert.equal(await page.locator('#quick-stars [data-value="4"]').getAttribute('aria-pressed'),'true','URL stars restore after delayed catalog hydration');
  assert.equal(await page.locator('#quick-stars [data-value="5"]').getAttribute('aria-pressed'),'false','a locked pre-hydration control cannot replace URL state');
  await page.locator('#quick-stars [data-action="any-stars"]').click();
  assert.equal(transport.calls.filter(c=>c.action==='search_start').length,0);
  await page.locator('#quick-budget').click();await page.locator('#budget-max').fill('abc');assert.equal(await page.locator('#budget-max').getAttribute('aria-invalid'),'true');
  assert(await page.locator('[data-action="apply-budget"]').isDisabled(),'invalid budget cannot be committed');
  assert.equal(transport.calls.filter(c=>c.action==='search_start').length,0,'invalid budget starts no search');
  await page.locator('#inline-search-budget [data-action="cancel-inline-search-picker"]').click();const initialInvalidBudgetBlocked=true;
  await page.locator('#search-form [data-action="destination"]').click();
  assert.equal(await page.locator('[data-action="destination-country"]:visible').count(),0,'approved direction begins with the current country and resorts');
  await page.screenshot({path:path.join(evidence,`destination-compact-${width}.png`)});
  await page.locator('[data-action="destination-countries"]').click();assert.equal(await page.locator('[data-action="destination-country"]:visible').count(),11,'all saved countries are reachable');
  await page.locator('[data-action="destination-country"][data-value="107"]').click();
  assert.match(await page.locator('.destination-current-country').textContent(),/Россия/,'country choice updates the draft context');
  await page.locator('#destination-query').fill('сауд');
  assert.equal(await page.locator('[data-action="destination-country"]:visible').count(),1,'unified search includes all saved countries');
  assert.match(await page.locator('[data-action="destination-country"]:visible').textContent(),/Саудовская Аравия/);
  await page.locator('[data-action="close-modal"]').click();
  assert.match(await page.locator('#country').textContent(),/Турция/,'cancel preserves the original destination');
  await page.locator('#quick-budget').click();
  await page.locator('#budget-min').fill('150000');await page.locator('#budget-max').fill('180000');
  await page.locator('[data-action="apply-budget"]').click();
  await page.locator('#search-form [data-action="dates"]').click();
  await page.waitForFunction(()=>document.querySelector('#date-calendar').textContent.includes('167,5'));
  assert.doesNotMatch(await page.locator('#date-calendar').textContent(),/97,5/,'cheaper out-of-budget observation cannot leak');
  const budgetRequest=transport.calls.filter(call=>call.action==='price_calendar').at(-1).body;
  assert.equal(budgetRequest.priceFrom,150000);assert.equal(budgetRequest.priceTo,180000);
  assert.equal(transport.calls.filter(call=>call.action==='search_start'||call.url.includes('/api-anex-')||call.url.includes('/api-andromeda-')).length,0,'budget calendar stays supplier-free');
  await page.screenshot({path:path.join(evidence,`calendar-budget-${width}.png`)});
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#modal')?.open&&document.querySelector('#date-calendar'));
  await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);
  await page.waitForFunction(()=>document.querySelector('#date-calendar').textContent.includes('167,5')||document.querySelector('#date-calendar').textContent.includes('97,5'));
  const reloadedURL=new URL(page.url());
  assert.equal(reloadedURL.searchParams.get('min'),'150000','reload with the calendar open preserves the minimum budget');
  assert.equal(reloadedURL.searchParams.get('max'),'180000','reload with the calendar open preserves the maximum budget');
  const reloadedBudgetRequest=transport.calls.filter(call=>call.action==='price_calendar').at(-1).body;
  assert.equal(reloadedBudgetRequest.priceFrom,150000);assert.equal(reloadedBudgetRequest.priceTo,180000);
  assert.doesNotMatch(await page.locator('#date-calendar').textContent(),/97,5/,'reload cannot reopen an unbounded calendar');
  await page.locator('[data-action="close-modal"]').click();
  await page.locator('#quick-budget').click();
  await page.locator('#budget-min').fill('');await page.locator('#budget-max').fill('');
  await page.locator('[data-action="apply-budget"]').click();
  await page.locator('#search-form [data-action="dates"]').click();
  await page.waitForFunction(()=>document.querySelector('#date-calendar').textContent.includes('97,5'));
  if(width<=760){
   const heading=await page.evaluate(month=>{const tools=document.querySelector('.date-choice-tools').getBoundingClientRect(),h=document.querySelector(`[data-month="${month}"] h3`).getBoundingClientRect();return{top:h.top,toolsBottom:tools.bottom};},trip.from.slice(0,7)+'-01');
   assert(heading.top>=heading.toolsBottom,'selected month remains below the async calendar notice');
  }

  await page.locator('[data-action="apply-dates"]').click();
  assert.equal(transport.calls.filter(c=>c.action==='search_start').length,0);
  let releaseSamoSearch;transport.state.samoSearchGate=new Promise(resolve=>releaseSamoSearch=resolve);
  await page.locator('.search-submit').click();await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('2 варианта'));
  await openResultFilters(page,width);
  const filterEditor=page.locator(width<=1100?'#max-price':'#hotel-query'),filterText=width<=1100?'180000':'Вымышленный',filterSuffix=width<=1100?'0':' отель',selectionEnd=width<=1100?5:8;
  if(width<=1100){assert.equal(await page.locator('#hotel-query').isVisible(),true,'approved Site185 retains the existing local-result hotel filter in the drawer');assert.equal(await page.locator('#hotel-query').getAttribute('aria-label'),'Название отеля или курорт');assert.match(await page.locator('.filter-destination-note').textContent(),/Курорты и отели/);}
  await filterEditor.fill(filterText);await filterEditor.evaluate((el,end)=>{el.setSelectionRange(3,end);window.activeFilterEditor=el;},selectionEnd);
  releaseSamoSearch();transport.state.samoSearchGate=null;
  await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('3 варианта'));
  assert.deepEqual(await filterEditor.evaluate(el=>({same:el===window.activeFilterEditor,focused:document.activeElement===el,start:el.selectionStart,end:el.selectionEnd})),{same:true,focused:true,start:3,end:selectionEnd});
  await filterEditor.press('End');await page.keyboard.type(filterSuffix);assert.equal(await filterEditor.inputValue(),filterText+filterSuffix);
  assert.equal(transport.calls.filter(c=>c.action==='search_start').length,1,'filter typing never repeats the initial search');
  assert.equal(await page.locator('[data-filter="amenities"][value^="local-service:"]').count(),0,'display-only LOCAL service facts never become search filters');
  await page.screenshot({path:path.join(evidence,`progressive-filter-${width}.png`)});
  if(width<=1100){await page.locator('.mobile-close[data-action="close-filters"]').click();assert.equal(await filterEditor.inputValue(),'','cancelled mobile budget draft does not leak into applied filters');}
  else await page.locator('[data-action="clear-hotel-query"]').click();
  assert.equal(await page.locator('.hotel-card').count(),1);
  assert.match(await page.locator('.hotel-card .hotel-facts').textContent(),/Wi-Fi из локального профиля/,'legacy canonical service fact is visible on the target hotel card');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:path.join(evidence,`results-${width}.png`)});
  await mobileCardPriceLayout(page,width,evidence);
  await appliedSummaryControls(page,width,transport,evidence);
  const cardsBeforeDeparture=await page.locator('#cards').innerHTML(),urlBeforeDeparture=page.url(),startsBeforeDeparture=transport.calls.filter(c=>c.action==='search_start').length;
  await editResultSearch(page,width);transport.state.countriesFailure='2';await page.locator('[data-action="departure"]').click();await page.locator('[data-action="choose-departure"][data-value="Казань"]').click();await page.locator('[data-action="apply-departure"]').click();
  await page.locator('#catalog-error [data-action="retry-countries"]').waitFor();assert(await page.locator('.search-submit').isDisabled());
  await page.screenshot({path:path.join(evidence,`departure-error-${width}.png`)});
  await page.locator('[data-action="destination"]').click();assert(await page.locator('[data-action="apply-destination"]').isDisabled());await page.locator('[data-action="close-modal"]').click();
  transport.state.countriesFailure='';await page.locator('#catalog-error [data-action="retry-countries"]').click();await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);
  await page.locator('[data-action="departure"]').click();await page.locator('[data-action="choose-departure"][data-value="Екатеринбург"]').click();await page.locator('[data-action="apply-departure"]').click();await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);
  await page.locator('#search-form [data-action="dates"]').click();assert.match(await page.locator('.calendar-context').textContent(),/Екатеринбург/);
  await page.waitForFunction(()=>document.querySelector('#date-calendar').textContent.includes('97,5'));
  await page.screenshot({path:path.join(evidence,`departure-calendar-${width}.png`)});
  await page.locator('[data-action="close-modal"]').click();await page.locator('#search-return').click();await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);
  assert.equal(await page.locator('#origin').inputValue(),'Москва');assert.equal(await page.locator('#cards').innerHTML(),cardsBeforeDeparture);assert.equal(page.url(),urlBeforeDeparture);
  assert.equal(transport.calls.filter(c=>c.action==='search_start').length,startsBeforeDeparture,'departure recovery never starts a supplier search');

  const beforeGallery=transport.calls.length;
  await page.locator('.hotel-image-button[data-id="501"]').click();
  await page.locator('#gallery-image').waitFor();
  assert.equal(await page.locator('.gallery-arrow:visible,.gallery-thumbs:visible,[data-gallery-count]:visible').count(),0,'one enlarged photo has no navigation or duplicate thumbnail');
  const contrast=await page.locator('.gallery-dialog .modal-header').evaluate(header=>{
   const rgb=value=>(value.match(/[\d.]+/g)||[]).slice(0,3).map(Number);
   const luminance=color=>rgb(color).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
   const background=luminance(getComputedStyle(header).backgroundColor);
   const ratio=el=>{const text=luminance(getComputedStyle(el).color);return(Math.max(text,background)+.05)/(Math.min(text,background)+.05);};
   return{title:ratio(header.querySelector('h2')),close:ratio(header.querySelector('[data-action="close-modal"]'))};
  });
  assert(contrast.title>=4.5&&contrast.close>=3,'gallery title and close contrast against the actual header');
  await page.screenshot({path:path.join(evidence,`gallery-header-${width}.png`)});
  await page.locator('[data-action="close-modal"]').click();
  assert.equal(transport.calls.length,beforeGallery,'gallery adds no provider request');
  await page.locator('[data-action="hotel-details"][data-id="501"]').first().click();
  await page.locator('#hotel-room-count').waitFor();
  assert((await page.locator('#modal-body').textContent()).includes('Тестовая улица'));
  assert.match(await page.locator('#modal-body').textContent(),/Wi-Fi из локального профиля/,'legacy canonical service fact remains visible in hotel details');
  assert(await page.evaluate(()=>!!(document.querySelector('#hotel-services-heading').compareDocumentPosition(document.querySelector('#hotel-rooms-heading')) & Node.DOCUMENT_POSITION_FOLLOWING)));
  await page.locator('[data-action="close-modal"]').click();
  await page.locator('[data-action="all-offers"][data-id="501"]').first().click();
  const tvOffer=page.locator('#modal-body [data-action="offer"][data-key="tourvisor%3Avisual-tv-101"]');
  await tvOffer.waitFor({state:'visible'});
  await tvOffer.click();await mobileFooterLayout(page,width);await page.locator('[data-action="start-lead"]').click();await page.locator('#prototype-lead-form').waitFor();
  assert.match(await page.locator('#modal-body').textContent(),/Рейс уточнит менеджер/);
  assert.match(await page.locator('.application-summary .application-flight-overview').textContent(),/Рейс уточнит менеджер|Перелёт уточнит менеджер/);assert.equal((await page.locator('.selection-steps li').nth(1).textContent()).trim(),'2Перелёт позже');assert.equal(await page.locator('.selection-steps li').nth(1).evaluate(el=>el.classList.contains('previous')),false);
  assert.match(await page.locator('.tour-fuel-disclosure').textContent(),/включён в цену/);
  assert.match(await page.locator('#modal-footer').textContent(),/Цена предложения/);
  assert.match((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/120000/,'fuel is already part of the supplier total');
  await contactLayout(page,width,'Tourvisor');
  const quoteOnlyCalls=transport.calls.length;
  await page.screenshot({path:path.join(evidence,`application-without-flight-${width}.png`)});
  await page.locator('[data-action="close-modal"]').click();
  await page.locator('[data-action="all-offers"][data-id="501"]').first().click();
  await tvOffer.waitFor({state:'visible'});
  await tvOffer.click();await page.locator('[data-action="confirm-tour"]').click();await page.locator('#prototype-lead-form').waitFor();
  assert.match(await page.locator('#modal-body').textContent(),/Рейс уточнит менеджер/);
  assert.equal(transport.calls.length,quoteOnlyCalls,'return to the same actualized tour without flights adds no request');
  assert.equal(flightDownloads.length,0,'catalogue, results and quote without flights leave the picker cold');
  await page.locator('#modal-back').click();await continueToFlights(page);await page.waitForFunction(()=>document.querySelector('[data-action="confirm-tour"]')&&!document.querySelector('[data-action="confirm-tour"]').disabled);
  assert.equal(flightDownloads.length,1,'first actual picker open downloads one UI owner');assert.match(new URL(flightDownloads[0]).search,/^\?v=[0-9a-f]{12}$/,'PHP binds the exact compiled picker hash');
  await page.locator('[data-action="choose-flight"]').click();await page.locator('[name="flight-pair"][value="1"]').check();await page.locator('[data-action="apply-flight"]').click();await page.locator('[data-action="confirm-tour"]').click();await page.locator('#prototype-lead-form').waitFor();assert.match((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/133500/);await page.locator('#modal-back').click();assert.equal(flightDownloads.length,1,'warm picker has no second download');
  assert((await page.locator('#detail-total').textContent()).replace(/\s/g,'').includes('133500'));
  await page.locator('[data-action="confirm-tour"]').click();
  assert.equal(await page.locator('.application-summary .summary-flight-details').count(),1);assert.equal((await page.locator('.selection-steps li').nth(1).textContent()).trim(),'2Перелёт');assert.equal(await page.locator('.selection-steps li').nth(1).evaluate(el=>el.classList.contains('previous')),true);
  assert.match((await page.locator('#modal-body .tour-fuel-disclosure').textContent()).replace(/\s/g,''),/20686₽/);
  assert.match(await page.locator('#modal-footer').textContent(),/Цена с выбранными рейсами · сбор включён/);
  await page.screenshot({path:path.join(evidence,`application-fuel-${width}.png`)});
  await page.locator('[name="name"]').fill('Тестовый турист');await page.locator('[name="phone"]').fill('+7 999 123-45-67');await page.locator('[name="comment"]').fill('Тестовый комментарий');await page.locator('[name="consent"]').check();await page.locator('[type="submit"][form="prototype-lead-form"]').click();
  await page.waitForFunction(()=>document.querySelector('#prototype-lead-form').dataset.checked==='1');assert((await page.locator('.lead-message').textContent()).includes('не отправлена'));
  await page.screenshot({path:path.join(evidence,`application-${width}.png`)});
  await page.locator('#modal-back').click();assert.match((await page.locator('#detail-total').textContent()).replace(/\s/g,''),/133500/);
  const tvRequests=()=>transport.calls.filter(c=>c.url==='/api-v2.php'&&['tour','flights'].includes(c.action)).length,beforeTvReturn=tvRequests();
  await page.locator('[data-action="close-modal"]').click();await page.locator('[data-action="all-offers"][data-id="501"]').first().click();
  await tvOffer.waitFor({state:'visible'});
  await tvOffer.click();await continueToFlights(page);await page.locator('[data-action="confirm-tour"]').waitFor();
  assert.match((await page.locator('#detail-total').textContent()).replace(/\s/g,''),/133500/);
  assert.match(await page.locator('.flight-summary').textContent(),/TEST201/);
  assert.equal(tvRequests(),beforeTvReturn,'TV close/reopen does not repeat quote/flights');
  await page.screenshot({path:path.join(evidence,`tourvisor-return-${width}.png`)});
  await page.locator('[data-action="close-modal"]').click();await page.locator('[data-action="all-offers"][data-id="501"]').first().click();
  transport.state.samoFlightChoice=true;
  const samoOffer=page.locator('#modal-body [data-action="offer"][data-key^="andromeda%3A"]').first();
  await samoOffer.waitFor({state:'visible'});
  await samoOffer.click();await page.locator('[data-action="refresh-hotel"]').click();
  await page.locator('[name="andromeda-outbound"]').first().waitFor();
  assert.match((await page.locator('[name="andromeda-outbound"]').first().locator('xpath=ancestor::label').textContent()).replace(/\s/g,''),/Доплатаоператора:2000₽/);
  assert.match(await page.locator('#andromeda-flight-price-status').textContent(),/пока не подтверждена/);
  assert.equal(await page.locator('[data-action="andromeda-application-preview"]').count(),0);
  await page.screenshot({path:path.join(evidence,`samo-flight-prices-${width}.png`)});
  const chosenOut='flight_'+'3'.repeat(32),chosenBack='flight_'+'4'.repeat(32);
  await page.locator('[name="andromeda-outbound"][value="'+chosenOut+'"]').check();
  await page.locator('[name="andromeda-return"][value="'+chosenBack+'"]').check();
  const beforeSamoDraftReturn=transport.calls.length;
  await page.locator('[data-action="close-modal"]').click();await page.locator('[data-action="all-offers"][data-id="501"]').first().click();
  await samoOffer.waitFor({state:'visible'});
  await samoOffer.click();
  assert.equal(await page.locator('[name="andromeda-outbound"]:checked').inputValue(),chosenOut);
  assert.equal(await page.locator('[name="andromeda-return"]:checked').inputValue(),chosenBack);
  assert.equal(transport.calls.length,beforeSamoDraftReturn,'ordinary reopen retains both directions without requoting');
  await page.locator('[data-action="apply-andromeda-flights"]').click();
  assert.equal(await page.locator('[name="andromeda-outbound"]:checked').isDisabled(),true);
  await page.locator('[data-action="close-modal"]').click();await page.locator('[data-action="all-offers"][data-id="501"]').first().click();
  await samoOffer.waitFor({state:'visible'});
  await samoOffer.click();
  assert.equal(await page.locator('[name="andromeda-outbound"]:checked').inputValue(),chosenOut);
  assert.equal(await page.locator('[name="andromeda-return"]:checked').inputValue(),chosenBack);
  assert.equal(await page.locator('[name="andromeda-return"]:checked').isDisabled(),true);
  assert.equal(await page.locator('[data-action="apply-andromeda-flights"]').isDisabled(),true);
  assert.match(await page.locator('#andromeda-flight-price-status').textContent(),/Уточняем полную цену/);
  await page.screenshot({path:path.join(evidence,`samo-flight-draft-return-${width}.png`)});
  const submittedPair=transport.calls.findLast(call=>call.action==='quote_select_flights').body.flight_selection;
  assert.equal(submittedPair.outbound_ref,chosenOut);assert.equal(submittedPair.return_ref,chosenBack);
  assert.equal(transport.calls.length,beforeSamoDraftReturn+1,'pending reopen never repeats continuation');releaseSamoPair();
  await page.locator('[data-action="andromeda-application-preview"]').waitFor();const beforeSamoReturn=transport.calls.length;
  await page.locator('#modal-back').click();await page.locator('#all-offers-list').waitFor();
  await page.screenshot({path:path.join(evidence,`samo-return-${width}.png`)});
  await samoOffer.waitFor({state:'visible'});
  await samoOffer.click();await page.locator('[data-action="andromeda-application-preview"]').click();
  assert.equal(transport.calls.length,beforeSamoReturn);transport.state.samoFlightChoice=false;
  assert((await page.locator('#modal-body').textContent()).includes('SAMO STANDARD'));
  assert.equal(await page.locator('[name="name"]').inputValue(),'Тестовый турист');
  assert.equal(await page.locator('[name="phone"]').inputValue(),'+7 999 123-45-67');
  assert.equal(await page.locator('[name="comment"]').inputValue(),'Тестовый комментарий');
  assert.equal(await page.locator('[name="consent"]').isChecked(),false);
  await page.locator('[name="phone"]').fill('+7 999 123-45-67');await page.locator('[name="consent"]').check();await page.locator('[type="submit"][form="prototype-lead-form"]').click();
  await page.waitForFunction(()=>document.querySelector('#prototype-lead-form').dataset.checked==='1');assert((await page.locator('.lead-message').textContent()).includes('не отправлена'));
  await contactLayout(page,width,'SAMO');if(width===390)await applicationViewportLayout(page,width,transport,evidence,'SAMO',false);
  await page.screenshot({path:path.join(evidence,`samo-application-${width}.png`)});
  await forwardProviderApplication(page,transport,'SAMO STANDARD','125500');
  await page.screenshot({path:path.join(evidence,`samo-application-forward-${width}.png`)});
  // Expiry while the form is open must be checked again at submit, not only on mount.
  const beforeSamoExpiry=transport.calls.length;
  await page.clock.setFixedTime(new Date(Date.now()+901000));
  await page.locator('[name="consent"]').check();await page.locator('[type="submit"][form="prototype-lead-form"]').click();
  await page.getByText('Срок подтверждения тура истёк. Выполните новый поиск.',{exact:true}).waitFor();
  assert.equal(await page.locator('#prototype-lead-form').getAttribute('data-checked'),null);
  assert.equal(await page.locator('[name="phone"]').inputValue(),'+7 999 123-45-67','expiry preserves the entered contact draft');
  await page.screenshot({path:path.join(evidence,`samo-expired-application-${width}.png`)});
  await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(()=>!history.state?.['anytour.prototype.v18.ui.v1']);
  await page.evaluate(()=>history.forward());
  await page.getByText('Срок предложения истёк. Выберите другой тур.',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-action="andromeda-application-preview"]').count(),0,'Forward cannot reopen an expired verified application');
  assert.equal(await page.locator('[data-action="refresh-hotel"]').count(),0,'expiry cannot replay the same supplier quote');
  assert.equal(transport.calls.length,beforeSamoExpiry,'expiry and history navigation are passive');
  await page.screenshot({path:path.join(evidence,`samo-expired-return-${width}.png`)});
  await page.clock.setFixedTime(new Date());

  await page.locator('[data-action="close-modal"]').click();await page.locator('[data-action="all-offers"][data-id="501"]').first().click();
  const anexOffer=page.locator('#modal-body [data-action="offer"][data-key^="anex%3A"]').first();await anexOffer.waitFor({state:'visible'});
  await anexOffer.click();await page.locator('[data-action="refresh-hotel"]').click();
  await page.waitForFunction(()=>document.querySelector('#modal-title').textContent==='Ваш тур в деталях'&&document.querySelector('#modal-body').textContent.includes('ANEX CONCRETE'));
  assert.equal(await page.locator('#all-offers-list').count(),0,'single expanded ANEX offer opens directly');
  assert.equal(transport.calls.filter(c=>c.action==='offer').length,0,'direct entry retains explicit concrete verification');
  transport.state.anexCurrentAdditional=true;
  await page.locator('[data-action="refresh-hotel"]').click();
  await page.waitForFunction(()=>document.querySelector('#modal-title').textContent==='Доплаты ANEX рассчитаны');assert((await page.locator('#modal-body').textContent()).replace(/\s/g,'').includes('123000'));
  assert.equal(transport.calls.filter(c=>c.action==='additional_prices').length,0,'ready current offer reuses retained APD');
  assert.equal(await page.locator('[data-action="anex-additional-prices"]').count(),0);
  await page.screenshot({path:path.join(evidence,`anex-retained-estimate-${width}.png`)});
  await page.locator('[data-action="anex-flights"]').click();await page.waitForFunction(()=>document.querySelector('#anex-flight-inventory').textContent.includes('TEST ANEX 101'));
  assert.match(await page.locator('#anex-flight-inventory').textContent(),/не выбранные рейсы/);
  await page.locator('#anex-flight-inventory').scrollIntoViewIfNeeded();
  assert.equal(await page.locator('#anex-flight-inventory').evaluate(el=>el.scrollWidth>el.clientWidth),false,'ANEX flight facts fit the target viewport');
  await page.screenshot({path:path.join(evidence,`anex-flights-${width}.png`)});
  const callsBeforeAnexApplication=transport.calls.length;await page.locator('[data-action="anex-application-preview"]').click();await chooseTelephoneIfOffered(page);
  assert((await page.locator('#modal-footer').textContent()).includes('Расчётная стоимость'));assert((await page.locator('#modal-body').textContent()).includes('Расчётная стоимость требует подтверждения оператором'));
  await page.locator('[name="phone"]').fill('+7 999 123-45-67');await page.locator('[name="consent"]').check();await page.locator('[type="submit"][form="prototype-lead-form"]').click();
  await page.waitForFunction(()=>document.querySelector('#prototype-lead-form').dataset.checked==='1');assert((await page.locator('.lead-message').textContent()).includes('требует подтверждения'));
  assert.equal(transport.calls.length,callsBeforeAnexApplication,'ANEX application preview adds no provider request');
  await page.locator('.application-choice').scrollIntoViewIfNeeded();
  await contactLayout(page,width,'ANEX');if(width===390)await applicationViewportLayout(page,width,transport,evidence,'ANEX',false);
  await page.screenshot({path:path.join(evidence,`anex-retained-application-${width}.png`)});
  await forwardProviderApplication(page,transport,'ANEX CONCRETE','123000');
  await page.screenshot({path:path.join(evidence,`anex-application-forward-${width}.png`)});
  await page.locator('#modal-body [data-action="all-offers"]').click();
  const retainedAnex=page.locator('#modal-body [data-action="offer"][data-key^="anex%3A"]').first();
  await retainedAnex.waitFor({state:'visible'});
  await retainedAnex.click();assert.equal(await page.locator('#modal-title').textContent(),'Доплаты ANEX рассчитаны');
  assert.match((await page.locator('#modal-body').textContent()).replace(/\s/g,''),/123000/);
  await page.locator('[data-action="anex-application-preview"]').click();await chooseTelephoneIfOffered(page);await page.locator('#modal-back').click();
  await page.locator('[data-action="anex-application-preview"]').click();await chooseTelephoneIfOffered(page);assert.equal(transport.calls.length,callsBeforeAnexApplication);
  await page.screenshot({path:path.join(evidence,`anex-return-${width}.png`)});
  await page.locator('#modal-body [data-action="all-offers"]').click();
  await retainedAnex.waitFor({state:'visible'});
  await retainedAnex.click();await page.locator('[data-action="anex-package-quote"]').click();
  await page.locator('[name="anex-package-choice"]').nth(1).check();
  const legacyAnexFacts=await page.locator('[name="anex-package-choice"]').nth(1).evaluate(input=>[...input.closest('.flight-option').querySelectorAll('.flight-option-heading small')].slice(0,2).map(leg=>({text:leg.textContent,font:parseFloat(getComputedStyle(leg).fontSize)})));assert.equal(legacyAnexFacts.length,2);assert(legacyAnexFacts.every(leg=>leg.font>=14),'canonical ANEX leg names remain readable at '+width);assert(legacyAnexFacts[0].text.includes('TEST ANEX PACKAGE 2 OUT'));assert(legacyAnexFacts[1].text.includes('TEST ANEX PACKAGE 2 BACK'));
  assert.equal(await page.locator('.flight-option:has([name="anex-package-choice"]:checked) .flight-option-selected').isVisible(),true);assert.equal(await page.locator('.flight-option:has([name="anex-package-choice"]:not(:checked)) .flight-option-selected').isVisible(),false);
  await page.screenshot({path:path.join(evidence,`anex-package-choices-${width}.png`)});
  await page.locator('[data-action="anex-package-calculate"]').click();await anexQuotePending;
  assert.equal(await page.locator('[name="anex-package-choice"]').nth(1).isChecked(),true,'requested second pair stays selected while calculating');
  assert.equal(await page.locator('[name="anex-package-choice"]').nth(1).isDisabled(),true);
  assert.equal(await page.locator('[data-action="anex-application-preview"]').count(),0);
  await page.screenshot({path:path.join(evidence,`anex-package-pending-${width}.png`)});
  releaseAnexQuote();await page.locator('[data-action="anex-application-preview"]').waitFor();
  assert.match((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/135678,9/);
  assert.match(await page.locator('#modal-body').textContent(),/TEST ANEX PACKAGE 2 OUT/);
  await page.screenshot({path:path.join(evidence,`anex-package-verified-${width}.png`)});
  await page.locator('[data-action="anex-application-preview"]').click();await chooseTelephoneIfOffered(page);await page.locator('[name="consent"]').check();
  await providerApplicationFlightSummary(page,width,[`TEST ANEX PACKAGE 2 OUT · Москва SVO → Анталья AYT · ${day} 10:00`,`TEST ANEX PACKAGE 2 BACK · Анталья AYT → Москва SVO · ${back} 14:00`],evidence,'anex-legacy');
  await page.locator('[type="submit"][form="prototype-lead-form"]').click();
  await page.waitForFunction(()=>document.querySelector('#prototype-lead-form').dataset.checked==='1');
  assert.match(await page.locator('.lead-message').textContent(),/Подтверждённая стоимость/);
  await forwardProviderApplication(page,transport,'ANEX CONCRETE','135678,9',{phoneFallback:true});
  await page.screenshot({path:path.join(evidence,`anex-package-application-${width}.png`)});
  assert.equal(transport.calls.filter(c=>c.action==='quote_start').length,1);assert.equal(transport.calls.filter(c=>c.action==='quote_calculate').length,1);
  await page.locator('[data-action="close-modal"]').click();await page.locator('[data-action="all-offers"][data-id="501"]').first().click();
  await tvOffer.waitFor({state:'visible'});
  await tvOffer.click();await continueToFlights(page);await page.locator('[data-action="confirm-tour"]').click();
  assert.match((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/133500/);
  assert.equal(tvRequests(),beforeTvReturn,'cross-provider return keeps the TV receipt and price');

  assert.equal(await page.locator('#modal').evaluate(el=>el.scrollWidth>el.clientWidth),false);assert(!transport.calls.some(c=>/lead|payment/.test(c.url)));assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
  // Actual user order: expanding ANEX must leave another source's visible offer usable.
  await page.locator('[data-action="close-modal"]').click();
  await editResultSearch(page,width);await page.locator('.search-submit').click();
  await page.waitForFunction(()=>(document.querySelector('#search-status').hidden||!document.querySelector('[data-action="stop-search"]'))&&document.querySelector('#results-summary').textContent.includes('3 варианта'));
  const beforeCrossSource=transport.calls.length;
  await page.locator('[data-action="all-offers"][data-id="501"]').first().click();
  await anexOffer.waitFor({state:'visible'});
  await anexOffer.click();await page.locator('[data-action="refresh-hotel"]').click();
  await page.waitForFunction(()=>document.querySelector('#modal-body').textContent.includes('ANEX CONCRETE'));
  await page.locator('#modal-back').click();
  await samoOffer.waitFor({state:'visible'});
  await samoOffer.click();await page.locator('[data-action="refresh-hotel"]').click();
  await page.locator('[data-action="andromeda-application-preview"]').waitFor();
  assert.match((await page.locator('#modal-body').textContent()).replace(/\s/g,''),/125500/);
  const crossSourceCalls=transport.calls.slice(beforeCrossSource);
  assert.equal(crossSourceCalls.filter(c=>c.url.endsWith('/api-andromeda-quote-preview.php')).length,1);
  assert.equal(crossSourceCalls.filter(c=>c.action==='search_start').length,0,'ANEX expansion does not restart the mixed search');
  assert.equal(crossSourceCalls.filter(c=>c.action==='search').length,0,'opening a retained group never repeats direct initial search');
  assert.equal(crossSourceCalls.filter(c=>c.action==='expand').length,1,'one selected-group request uses the retained server context');
  await page.screenshot({path:path.join(evidence,`samo-after-anex-${width}.png`)});
  for(const flightChoice of [false,true]){
   await page.locator('[data-action="close-modal"]').click();
   transport.state.samoFailure='supplier_auth';transport.state.samoFlightChoice=flightChoice;
   transport.state.tvFlightFuel=flightChoice?{value:'0'}:width===390?' \t ':width===768?{value:null}:false;
   await editResultSearch(page,width);await page.locator('.search-submit').click();
   await page.waitForFunction(()=>(document.querySelector('#search-status').hidden||!document.querySelector('[data-action="stop-search"]'))&&document.querySelector('#results-summary').textContent.includes('3 варианта'));
   await page.locator('[data-action="all-offers"][data-id="501"]').first().click();
   {
    await tvOffer.waitFor({state:'visible'});
    await tvOffer.click();await continueToFlights(page);await page.locator('[data-action="confirm-tour"]').waitFor();
    assert.equal(tvRequests(),beforeTvReturn+(flightChoice?4:2),'new search invalidates the previous TV selection');
    assert.match((await page.locator('#detail-total').textContent()).replace(/\s/g,''),/120000/);
    const fuelMessage=flightChoice?/Без доплаты по сбору/:/Разбивка по сборам не указана/;
    assert.match(await page.locator('.tour-fuel-disclosure').textContent(),fuelMessage,'pair fuel keeps explicit zero distinct from unknown');
    if(flightChoice){
     const priceHierarchy=await page.locator('#modal-footer').evaluate(footer=>{
      const size=selector=>parseFloat(getComputedStyle(footer.querySelector(selector)).fontSize);
      return {price:size('#detail-total'),fee:size('.tour-fuel-disclosure summary strong')};
     });
     assert(priceHierarchy.price>priceHierarchy.fee,'fuel terms must be visually subordinate to the selected total');
    }
    await page.locator('[data-action="confirm-tour"]').click();
    assert.match(await page.locator('.tour-fuel-disclosure').textContent(),fuelMessage,'application retains the fuel evidence state');
    assert.match((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/120000/,'fuel validation does not change the offered total');
    await page.screenshot({path:path.join(evidence,`fuel-${flightChoice?'zero':'unknown'}-${width}.png`)});
    await page.locator('[data-action="close-modal"]').click();await page.locator('[data-action="all-offers"][data-id="501"]').first().click();
   }
   const chooseSamo=async()=>{const offer=page.locator('#modal-body [data-action="offer"][data-key^="andromeda%3A"]').first();await offer.waitFor({state:'visible'});await offer.click();};
   const quoteCount=()=>transport.calls.filter(c=>c.url.endsWith('/api-andromeda-quote-preview.php')).length;
   await chooseSamo();const before=quoteCount();await page.locator('[data-action="refresh-hotel"]').click();
   if(flightChoice){
    await page.locator('[data-action="apply-andromeda-flights"]').waitFor();
    assert.equal(await page.locator('[name="andromeda-outbound"]:checked').inputValue(),'flight_'+'1'.repeat(32),'a new search cannot inherit an old flight draft');
    assert.equal(await page.locator('[name="andromeda-return"]:checked').inputValue(),'flight_'+'2'.repeat(32));
    await page.locator('[data-action="apply-andromeda-flights"]').click();
   }
   await page.waitForFunction(()=>document.querySelector('#modal-body .error-text')?.textContent.trim()==='Не удалось подтвердить этот тур. Выберите другой вариант.');
   assert.match(await page.locator('#modal-footer').textContent(),/Цена из выдачи · не подтверждена/);
   assert.equal(await page.locator('[data-action="refresh-hotel"]').count(),0);
   assert.equal(quoteCount(),before+(flightChoice?2:1));
   await page.locator('#modal-footer').scrollIntoViewIfNeeded();
   await page.screenshot({path:path.join(evidence,`samo-${flightChoice?'flight':'quote'}-recovery-${width}.png`)});
   assert.equal(await page.locator('#modal').evaluate(el=>el.scrollWidth>el.clientWidth),false);
   await page.locator('#modal-footer [data-action="all-offers"]').click();await chooseSamo();
   await page.waitForFunction(()=>document.querySelector('#modal-body .error-text')?.textContent.trim()==='Не удалось подтвердить этот тур. Выберите другой вариант.');
   assert.equal(quoteCount(),before+(flightChoice?2:1),'reopening does not call the supplier');
  }
  const failures=await page.evaluate(()=>window.quoteFailures);
  const supplierFailures=failures.filter(f=>f.scope!=='messenger'),messengerFailures=failures.filter(f=>f.scope==='messenger');
  assert.equal(failures.length,3);
  assert.equal(supplierFailures.length,2);assert(supplierFailures.every(f=>f.httpStatus===502&&f.failureCategory==='supplier_auth'));
  assert.deepEqual(messengerFailures,[{scope:'messenger',action:'handoff_token',stage:'http',code:'signer_unavailable',httpStatus:502}],
   'the failed telephone-journey preparation emits only its fixed safe fact, without supplier attribution or private request identity');
  await page.locator('[data-action="close-modal"]').click();transport.state.wideFacets=true;
  let releaseFacetSource;transport.state.samoSearchGate=new Promise(resolve=>releaseFacetSource=resolve);
  await editResultSearch(page,width);await page.locator('.search-submit').click();
  await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('10 вариантов'));
  await openResultFilters(page,width);
  if(width<=1100){await page.locator('.filter-operator-group>.filter-section-toggle').click();assert.equal(await page.locator('.filter-top h3').textContent(),'Туроператор');assert.equal(await page.locator('#filter-detail-back').evaluate(el=>document.activeElement===el),true);assert.equal(await page.locator('#apply-filters').isVisible(),false,'operator choices return to the complete filter draft before application');}
  const facetEditor=page.locator('[data-facet-search="operators"]'),facetStarts=transport.calls.filter(c=>c.action==='search_start').length;
  await facetEditor.fill('Тестовый');await facetEditor.evaluate(el=>{el.setSelectionRange(3,8);window.activeFacetEditor=el;});
  assert.equal(await page.locator('[data-filter="operators"][value="FUN&SUN"]').count(),0);
  releaseFacetSource();transport.state.samoSearchGate=null;
  await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('11 вариантов'));
  assert.deepEqual(await facetEditor.evaluate(el=>({same:el===window.activeFacetEditor,focused:document.activeElement===el,start:el.selectionStart,end:el.selectionEnd})),{same:true,focused:true,start:3,end:8});
  await facetEditor.press('End');await page.keyboard.type(' оператор');assert.equal(await facetEditor.inputValue(),'Тестовый оператор');
  assert.match(await page.locator('[data-facet-options="operators"] .facet-search-status').textContent(),/Найдено в списке: 8/);
  await page.screenshot({path:path.join(evidence,`progressive-facet-${width}.png`)});
  if(width<=1100){
   await page.locator('.mobile-close[data-action="close-filters"]').click();await openResultFilters(page,width);
   await page.locator('.filter-operator-group>.filter-section-toggle').click();
   assert.equal(await facetEditor.inputValue(),'','cancelling the drawer discards its transient list query');
   await page.locator('#filter-detail-back').click();assert.equal(await page.locator('.filter-top h3').textContent(),'Фильтры');assert.equal(await page.locator('.filter-operator-group>.filter-section-toggle').evaluate(el=>document.activeElement===el),true);
   const resizeStar=page.locator('#filters [data-action="star"][data-value="5"]'),resizeStarValue=await resizeStar.getAttribute('data-value');await resizeStar.click();
   await page.locator('#max-price').fill('abc');await page.setViewportSize({width:1280,height:900});
   await page.waitForFunction(value=>document.querySelector('#active-filters').textContent.includes(value+' ★'),resizeStarValue);
   assert.match(await page.locator('#active-filters').textContent(),new RegExp(resizeStarValue+' ★'),'widening promotes valid mobile draft choices');
   assert.equal(await page.locator('#filter-panel').evaluate(el=>el.classList.contains('open')),false);assert.equal(await page.locator('#max-price').inputValue(),'abc');assert.equal(await page.locator('#max-price').getAttribute('aria-invalid'),'true');
   assert.equal(await page.locator('[inert]').count(),0);assert.equal(await page.evaluate(()=>document.body.style.overflow),'');assert.equal(await page.locator('#max-price').evaluate(el=>document.activeElement===el),true);
   await page.locator('#max-price').fill('');await page.setViewportSize({width,height:900});await openResultFilters(page,width);
   await page.locator('.filter-operator-group>.filter-section-toggle').click();
  }
  await facetEditor.fill('FUN');await page.locator('[data-filter="operators"][value="FUN&SUN"]').check();
  if(width<=1100){await page.locator('#filter-detail-back').click();await page.locator('#apply-filters').click();}
  assert.match(await page.locator('#results-summary').textContent(),/1 вариант/);
  assert.equal(transport.calls.filter(c=>c.action==='search_start').length,facetStarts,'facet editing never starts another search');
  await editResultSearch(page,width);await page.locator('[data-action="departure"]').click();await page.locator('[data-action="choose-departure"][data-value="Казань"]').click();await page.locator('[data-action="apply-departure"]').click();await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);await page.locator('.search-submit').click();
  await page.waitForFunction(()=>(document.querySelector('#search-status').hidden||!document.querySelector('[data-action="stop-search"]'))&&document.querySelector('#results-summary').textContent.includes('1 вариант'));
  assert.equal(await facetEditor.inputValue(),'');assert.equal(transport.calls.filter(c=>c.action==='search_start').length,facetStarts+1);
  await openResultFilters(page,width);
  const visibleReset=page.locator('#filter-panel [data-action="reset"]:visible');assert.equal(await visibleReset.count(),1,'one reset action is visible in the approved mobile/desktop filter layout');await visibleReset.click();
  if(width<=1100)await page.locator('#apply-filters').click();
  Object.assign(transport.state,{failAnex:false,samoFailure:null,samoFlightChoice:false,wideFacets:false});
  let releaseOfferSource;transport.state.samoSearchGate=new Promise(resolve=>releaseOfferSource=resolve);
  const beforeOfferSearch=transport.calls.filter(c=>c.action==='search_start').length;
  await editResultSearch(page,width);await page.locator('.search-submit').click();
  await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('2 варианта'));
  await page.locator('[data-action="all-offers"][data-id="501"]').first().click();assert.equal(await page.locator('#offer-count').textContent(),'2 тура');
  if(await page.locator('.offer-filter-disclosure:not([open])').count())await page.locator('.offer-filter-disclosure>summary').click();
  const roomChoice=page.locator('#offer-room');await roomChoice.selectOption('STANDARD SEA VIEW');await roomChoice.focus();
  const offerScroll=await page.locator('#modal-body').evaluate(el=>el.scrollTop);
  releaseOfferSource();transport.state.samoSearchGate=null;
  await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('3 варианта'));
  assert.equal(await roomChoice.inputValue(),'STANDARD SEA VIEW');assert(await roomChoice.evaluate(el=>document.activeElement===el));
  assert.equal(await page.locator('#offer-room option[value="SAMO STANDARD"]').count(),1,'late source room becomes selectable without reopening');
  assert.equal(await page.locator('#offer-count').textContent(),'1 тур');assert.equal(await page.locator('#all-offers-list [data-action="offer"]').count(),1,'approved filtered exact row is visible');assert.equal(await page.locator('[data-action="offer-group"]').count(),0,'approved flat rows need no room disclosure');
  assert.equal(await page.locator('#modal-body').evaluate(el=>el.scrollTop),offerScroll);
  await page.screenshot({path:path.join(evidence,`progressive-offer-filter-${width}.png`)});
  await roomChoice.selectOption('');assert.equal(await page.locator('#offer-count').textContent(),'3 тура');
  await page.screenshot({path:path.join(evidence,`progressive-offers-${width}.png`)});
  const lateSamo=page.locator('#modal-body [data-action="offer"][data-key^="andromeda%3A"]');
  await lateSamo.click();
  assert.match(await page.locator('#modal-body').textContent(),/SAMO STANDARD/);
  assert.equal(transport.calls.filter(c=>c.action==='search_start').length,beforeOfferSearch+1);
  await page.locator('[data-action="close-modal"]').click();
  transport.state.samoMeal='BB';let releaseHotelSource;transport.state.samoSearchGate=new Promise(resolve=>releaseHotelSource=resolve);
  const beforeHotelSearch=transport.calls.filter(c=>c.action==='search_start').length;
  await editResultSearch(page,width);await page.locator('.search-submit').click();
  await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('2 варианта'));
  await page.locator('[data-action="hotel-details"][data-id="501"]').first().click();
  assert.equal(await page.locator('#hotel-room-count').textContent(),'Номера: 2 · Туры: 2');
  const hotelRoom=page.locator('.hotel-room-card[data-room="STANDARD SEA VIEW"]'),hotelRoomExpandable=await hotelRoom.evaluate(el=>el.tagName==='DETAILS'),hotelRoomSummary=hotelRoom.locator(':scope>summary');if(hotelRoomExpandable){await hotelRoomSummary.click();await hotelRoomSummary.focus();}else await hotelRoom.locator('[data-action="select-hotel-offer"][data-key="tourvisor%3Avisual-tv-101"]').scrollIntoViewIfNeeded();
  const hotelLayoutBefore=await settledHotelScroll(page),hotelScroll=hotelLayoutBefore.scroll;
  await page.evaluate(()=>{window.hotelOverview=document.querySelector('.hotel-detail-photos');});
  releaseHotelSource();transport.state.samoSearchGate=null;
  await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('3 варианта'));
  assert.equal(await page.locator('#hotel-room-count').textContent(),'Номера: 3 · Туры: 3');assert.match(await page.locator('#hotel-detail-min').textContent(),/119\s*000/);
  if(hotelRoomExpandable)assert(await hotelRoomSummary.evaluate(el=>el.parentElement.open&&document.activeElement===el));else assert.equal(await hotelRoom.locator('[data-action="select-hotel-offer"][data-key="tourvisor%3Avisual-tv-101"]').count(),1,'flat room keeps the same exact action without an expand step');
  assert(await page.locator('.hotel-detail-photos').evaluate(el=>el===window.hotelOverview));
  const hotelLayoutAfter=await settledHotelScroll(page);
  fs.writeFileSync(path.join(evidence,`hotel-scroll-layout-${width}.json`),JSON.stringify({before:hotelLayoutBefore,after:hotelLayoutAfter},null,2));
  assert.equal(hotelLayoutAfter.scroll,hotelScroll,'late source preserves settled hotel scroll at width '+width);
  await page.screenshot({path:path.join(evidence,`progressive-hotel-${width}.png`)});
  if(width===768||width===1280)await assertHotelFooterScrollRange(page,width);
  await page.locator('#hotel-room-meal').selectOption({label:'Завтраки'});
  assert.equal(await page.locator('#hotel-room-count').textContent(),'1 тур');
  const soleOffer=page.locator('.room-offer-choice [data-action="select-hotel-offer"]');
  assert.equal(await soleOffer.getAttribute('aria-pressed'),'false','filtering to one result does not select it');
  assert.match(await soleOffer.getAttribute('data-key'),/^andromeda%3A/);
  assert.equal(await page.locator('#hotel-detail-offers').getAttribute('data-key'),await soleOffer.getAttribute('data-key'));
  await soleOffer.click();assert.match(await page.locator('#modal-body').textContent(),/SAMO STANDARD/);
  assert.equal(transport.calls.filter(c=>c.action==='search_start').length,beforeHotelSearch+1);
  await page.locator('[data-action="close-modal"]').click();
  transport.state.samoMeal='BB';let releaseHotelBackSource;transport.state.samoSearchGate=new Promise(resolve=>releaseHotelBackSource=resolve);
  const beforeHotelBackSearch=transport.calls.filter(c=>c.action==='search_start').length;
  await editResultSearch(page,width);await page.locator('.search-submit').click();
  await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('2 варианта'));
  await page.locator('[data-action="hotel-details"][data-id="501"]').first().click();
  const backRoom=page.locator('.hotel-room-card[data-room="STANDARD SEA VIEW"]');if(await backRoom.evaluate(el=>el.tagName==='DETAILS'&&!el.open))await backRoom.locator(':scope>summary').click();
  const backOffer=backRoom.locator('[data-action="select-hotel-offer"][data-key="tourvisor%3Avisual-tv-101"]');await backOffer.scrollIntoViewIfNeeded();await backOffer.focus();
  // Hold this one fictional quote long enough to record the selected leaving
  // position before the same direct action opens contacts. No second action.
  const beforeHotelQuote=transport.json;let releaseHotelQuote;const hotelQuoteGate=new Promise(resolve=>releaseHotelQuote=resolve);
  transport.json=async(url,options)=>{const result=await beforeHotelQuote(url,options);if(new URL(url).searchParams.get('action')==='tour')await hotelQuoteGate;return result;};
  await backOffer.click();await settledHotelScroll(page);
  const hotelBackPosition=await backOffer.evaluate(el=>({scroll:el.closest('#modal-body').scrollTop,top:el.getBoundingClientRect().top-el.closest('#modal-body').getBoundingClientRect().top}));releaseHotelQuote();transport.json=beforeHotelQuote;
  await page.locator('#prototype-lead-form').waitFor();
  releaseHotelBackSource();transport.state.samoSearchGate=null;await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('3 варианта'));
  await page.locator('#modal-back').click();
  assert.equal(await page.locator('#hotel-room-count').textContent(),'Номера: 3 · Туры: 3','Back renders current progressive rooms, not the stored snapshot');
  assert.match(await page.locator('#hotel-detail-min').textContent(),/120\s*000/,'footer retains the explicitly selected exact TV whole-tour total');assert.equal(await page.locator('#hotel-detail-offers').getAttribute('data-key'),'tourvisor%3Avisual-tv-101');assert.match(await page.locator('.hotel-room-cards').textContent(),/119\s*000/,'new independent minimum remains in current inventory');assert.equal(await page.locator('#hotel-room-meal').count(),1);
  assert(await backRoom.evaluate(el=>el.tagName!=='DETAILS'||el.open));assert(await backOffer.evaluate(el=>document.activeElement===el));
  const hotelBackReturned=await backOffer.evaluate(el=>({scroll:el.closest('#modal-body').scrollTop,top:el.getBoundingClientRect().top-el.closest('#modal-body').getBoundingClientRect().top}));
  fs.writeFileSync(path.join(evidence,`hotel-back-anchor-${width}.json`),JSON.stringify({beforePriceCompletion:hotelBackPosition,returned:hotelBackReturned},null,2));
  assert(Math.abs(hotelBackReturned.top-hotelBackPosition.top)<2,'late rooms keep the returning offer at its viewport position');assert(hotelBackReturned.scroll>=hotelBackPosition.scroll);
  await page.screenshot({path:path.join(evidence,`progressive-hotel-back-${width}.png`)});
  assert.equal(transport.calls.filter(c=>c.action==='search_start').length,beforeHotelBackSearch+1);
  await page.locator('[data-action="close-modal"]').click();transport.state.wideFacets=true;
  const beforeMoreBackSearch=transport.calls.filter(c=>c.action==='search_start').length;
  await editResultSearch(page,width);await page.locator('.search-submit').click();
  await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('11 вариантов'));
  await page.locator('[data-action="hotel-details"][data-id="501"]').first().click();
  const manyRoom=page.locator('.room-overview[data-room="STANDARD SEA VIEW"]');await manyRoom.locator(':scope>summary').click();
  const moreTours=manyRoom.locator('.hotel-room-more');await moreTours.locator(':scope>summary').click();
  const nestedOffer=moreTours.locator('[data-action="select-hotel-offer"][data-key="tourvisor%3Aoperator-tour-1"]');await nestedOffer.scrollIntoViewIfNeeded();await nestedOffer.focus();
  await nestedOffer.click();await settledHotelScroll(page);
  const moreDetails=moreTours.locator('[data-action="offer"][data-key="tourvisor%3Aoperator-tour-1"]');await moreDetails.scrollIntoViewIfNeeded();await moreDetails.focus();await settledHotelScroll(page);
  const moreBackScroll=await page.locator('#modal-body').evaluate(el=>el.scrollTop);await moreDetails.click();await page.locator('[data-action="start-tour-flights"]').click();
  await page.waitForFunction(()=>/Не удалось проверить цену и наличие тура|Итоговая цена выбранного тура не подтверждена/.test(document.querySelector('#modal-body').textContent));await page.locator('#modal-back').click();
  assert(await manyRoom.evaluate(el=>el.open));assert(await moreTours.evaluate(el=>el.open),'Back retains the expanded nested tour list');
  assert(await nestedOffer.evaluate(el=>document.activeElement===el));assert.equal(await page.locator('#modal-body').evaluate(el=>el.scrollTop),moreBackScroll);
  await page.screenshot({path:path.join(evidence,`hotel-more-back-${width}.png`)});
  assert.equal(transport.calls.filter(c=>c.action==='search_start').length,beforeMoreBackSearch+1);
  await page.locator('[data-action="close-modal"]').click();
  await page.locator('[data-action="hotel-details"][data-id="501"]').first().click();
  const historyRoom=page.locator('.room-overview[data-room="STANDARD SEA VIEW"]');await historyRoom.locator(':scope>summary').click();
  const historyMore=historyRoom.locator('.hotel-room-more');await historyMore.locator(':scope>summary').click();
  await page.waitForFunction(()=>history.state?.['anytour.prototype.v18.ui.v1']?.more?.includes('STANDARD SEA VIEW'));
  const historyPosition=await historyMore.locator(':scope>summary').evaluate(el=>({scroll:el.closest('#modal-body').scrollTop,top:el.getBoundingClientRect().top-el.closest('#modal-body').getBoundingClientRect().top}));
  await page.evaluate(()=>history.back());await page.waitForFunction(()=>!document.querySelector('#modal').open);
  await page.evaluate(()=>history.forward());await page.waitForFunction(()=>document.querySelector('#modal').open);
  const restoredMore=page.locator('.room-overview[data-room="STANDARD SEA VIEW"] .hotel-room-more');assert(await restoredMore.evaluate(el=>el.open),'browser Forward restores the expanded nested tour list');
  const restoredPosition=await restoredMore.locator(':scope>summary').evaluate(el=>({scroll:el.closest('#modal-body').scrollTop,top:el.getBoundingClientRect().top-el.closest('#modal-body').getBoundingClientRect().top}));
  assert(Math.abs(restoredPosition.top-historyPosition.top)<2,'browser Forward restores the hotel disclosure viewport position');assert.equal(restoredPosition.scroll,historyPosition.scroll);
  await page.screenshot({path:path.join(evidence,`hotel-more-forward-${width}.png`)});
  await page.locator('[data-action="close-modal"]').click();transport.state.samoMeal='AI';transport.state.samoRoom='STANDARD SEA VIEW';
  let releaseMovedOfferSource;transport.state.samoSearchGate=new Promise(resolve=>releaseMovedOfferSource=resolve);
  const beforeMovedOfferSearch=transport.calls.filter(c=>c.action==='search_start').length;
  await editResultSearch(page,width);await page.locator('.search-submit').click();
  await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('10 вариантов'));
  await page.locator('[data-action="hotel-details"][data-id="501"]').first().click();
  const movingRoom=page.locator('.room-overview[data-room="STANDARD SEA VIEW"]');await movingRoom.locator(':scope>summary').click();
  const movingOffer=movingRoom.locator('[data-action="select-hotel-offer"][data-key="tourvisor%3Aoperator-tour-0"]');
  assert.equal(await movingOffer.evaluate(el=>Boolean(el.closest('.hotel-room-more'))),false,'chosen offer starts in the visible first two');
  await movingOffer.scrollIntoViewIfNeeded();await movingOffer.focus();await movingOffer.click();await settledHotelScroll(page);
  const movingDetails=movingRoom.locator('[data-action="offer"][data-key="tourvisor%3Aoperator-tour-0"]');await movingDetails.scrollIntoViewIfNeeded();await movingDetails.focus();await settledHotelScroll(page);
  const movedOfferPosition=await movingOffer.evaluate(el=>({scroll:el.closest('#modal-body').scrollTop,top:el.getBoundingClientRect().top-el.closest('#modal-body').getBoundingClientRect().top}));await movingDetails.click();await page.locator('[data-action="start-tour-flights"]').click();
  await page.waitForFunction(()=>/Не удалось проверить цену и наличие тура|Итоговая цена выбранного тура не подтверждена|Условия поиска изменились/.test(document.querySelector('#modal-body').textContent));
  releaseMovedOfferSource();transport.state.samoSearchGate=null;await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('11 вариантов'));
  await page.locator('#modal-back').click();
  const movedOffer=page.locator('[data-action="select-hotel-offer"][data-key="tourvisor%3Aoperator-tour-0"]'),movedMore=movedOffer.locator('xpath=ancestor::details[contains(@class,"hotel-room-more")]');
  assert.equal(await movedMore.count(),1,'late cheaper offer moves the exact returning choice below the first two');
  assert(await movedMore.evaluate(el=>el.open),'Back reveals the exact returning offer after its position changes');
  assert(await movedOffer.evaluate(el=>document.activeElement===el));assert(await movedOffer.isVisible());
  const returnedPosition=await movedOffer.evaluate(el=>{
   const body=el.closest('#modal-body'),bounds=body.getBoundingClientRect(),button=el.getBoundingClientRect();
   return {scroll:body.scrollTop,top:button.top-bounds.top,height:button.height,available:bounds.height,
    tabs:body.querySelector('.hotel-section-nav').getBoundingClientRect().bottom-bounds.top,
    hit:el.contains(document.elementFromPoint(button.x+button.width/2,button.bottom-1))};
  });
  fs.writeFileSync(path.join(evidence,`hotel-moved-offer-anchor-${width}.json`),JSON.stringify({beforeContinue:movedOfferPosition,returned:returnedPosition},null,2));
  // The selection footer can shrink the viewport. Only a clipped action moves
  // above it, with the same 8px clearance as restoreModalStepFocus.
  const lastTop=returnedPosition.available-returnedPosition.height;
  const expectedTop=movedOfferPosition.top>lastTop?lastTop-8:movedOfferPosition.top;
  assert(Math.abs(returnedPosition.top-expectedTop)<2,'Back preserves the anchor unless the footer would cover it');
  assert(returnedPosition.top>=returnedPosition.tabs&&returnedPosition.top<=lastTop&&returnedPosition.hit,'the full action is visible and clickable above the footer');
  assert(returnedPosition.scroll>=movedOfferPosition.scroll);
  await page.screenshot({path:path.join(evidence,`hotel-moved-offer-back-${width}.png`)});
  assert.equal(transport.calls.filter(c=>c.action==='search_start').length,beforeMovedOfferSearch+1);
  await page.locator('[data-action="close-modal"]').click();transport.state.samoRoom='SAMO STANDARD';
  // A fresh isolated fixture search exercises the actual compiled sole-pair path.
  transport.state.wideFacets=false;transport.state.anexCurrentAdditional=true;transport.state.anexPackageChoiceCount=1;
  anexQuotePending=new Promise(resolve=>markAnexQuotePending=resolve);
  const beforeSoleStart=transport.calls.filter(c=>c.action==='quote_start').length,beforeSoleCalc=transport.calls.filter(c=>c.action==='quote_calculate').length;
  await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));
  await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);await page.locator('.search-submit').click();
  await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('3 варианта'));
  await page.locator('[data-action="all-offers"][data-id="501"]').first().click();await page.locator('#modal-body [data-action="offer"][data-key^="anex%3A"]').click();
  await page.locator('[data-action="refresh-hotel"]').click();await page.waitForFunction(()=>document.querySelector('#modal-body').textContent.includes('ANEX CONCRETE'));
  await page.locator('[data-action="select-anex-tour"]').click();await anexQuotePending;assert.equal(await page.locator('[data-action="anex-package-quote"]').count(),0,'primary entry skips the context-only screen');
  assert.equal(transport.calls.filter(c=>c.action==='quote_calculate').length,beforeSoleCalc+1,'unique supplier pair calculates without another click');
  assert.equal(await page.locator('[name="anex-package-choice"]').count(),1);
  assert.equal(await page.locator('[data-action="anex-package-calculate"]').isDisabled(),true);
  assert.equal(await page.locator('[data-action="anex-application-preview"]').count(),0);
  assert.match(await page.locator('#anex-package-status').textContent(),/Уточняем полную цену/);
  assert.equal(await page.locator('#modal').evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
  await page.screenshot({path:path.join(evidence,`anex-sole-pair-pending-${width}.png`)});
  releaseAnexQuote();await page.locator('[data-action="anex-application-preview"]').waitFor();
  assert.match((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/135678,9/);
  assert.match(await page.locator('#modal-body').textContent(),/TEST ANEX PACKAGE 1 OUT/);
  assert.equal(transport.calls.filter(c=>c.action==='quote_start').length,beforeSoleStart+1);
  await page.screenshot({path:path.join(evidence,`anex-sole-pair-verified-${width}.png`)});
  await page.locator('[data-action="anex-application-preview"]').click();await chooseTelephoneIfOffered(page);await contactLayout(page,width,'ANEX');
  assert.equal(await page.locator('[name="consent"]').isChecked(),false);assert.match(await page.locator('.application-choice').textContent(),/ANEX CONCRETE/);
  await page.screenshot({path:path.join(evidence,`anex-direct-application-${width}.png`)});
  await page.locator('#modal-back').click();assert.equal(transport.calls.filter(c=>c.action==='quote_calculate').length,beforeSoleCalc+1,'application Back never recalculates');
  await page.locator('[data-action="close-modal"]').click();
  // Exactly one SAMO option per direction continues only the explicit quote.
  transport.state.samoFailure=null;transport.state.samoFlightChoice=true;transport.state.samoSolePair=true;
  samoPairGate=new Promise(resolve=>releaseSamoPair=resolve);const samoPairPending=new Promise(resolve=>markSamoPairPending=resolve);
  const beforeSamoPair=transport.calls.filter(c=>c.action==='quote_select_flights').length;
  await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:''}));
  await page.waitForFunction(()=>!document.querySelector('.search-submit').disabled);await page.locator('.search-submit').click();
  await page.waitForFunction(()=>document.querySelector('#results-summary').textContent.includes('3 варианта'));
  await page.locator('[data-action="all-offers"][data-id="501"]').first().click();await page.locator('#modal-body [data-action="offer"][data-key^="andromeda%3A"]').click();
  await page.locator('[data-action="refresh-hotel"]').click();await samoPairPending;
  assert.equal(transport.calls.filter(c=>c.action==='quote_select_flights').length,beforeSamoPair+1,'sole SAMO pair needs no extra confirmation click');
  assert.equal(await page.locator('[data-action="apply-andromeda-flights"]').isDisabled(),true);assert.equal(await page.locator('[data-action="andromeda-application-preview"]').count(),0);
  await page.screenshot({path:path.join(evidence,`samo-sole-pair-pending-${width}.png`)});
  releaseSamoPair();await page.locator('[data-action="andromeda-application-preview"]').waitFor();
  assert.match((await page.locator('#modal-footer').textContent()).replace(/\s/g,''),/125500/);assert.match(await page.locator('.quote-price-change').textContent(),/Цена изменилась/);
  await page.screenshot({path:path.join(evidence,`samo-sole-pair-verified-${width}.png`)});
  await page.locator('[data-action="andromeda-application-preview"]').click();await contactLayout(page,width,'SAMO');
  assert.match(await page.locator('.application-choice').textContent(),/SAMO STANDARD/);assert.equal(await page.locator('[name="consent"]').isChecked(),false);
  await page.screenshot({path:path.join(evidence,`samo-sole-pair-application-${width}.png`)});
  await page.locator('#modal-back').click();assert.equal(transport.calls.filter(c=>c.action==='quote_select_flights').length,beforeSamoPair+1);
  await hotelPickerBlock(page,width,transport,origin,base,evidence);
  assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
  receipts.push({width,three_sources_one_hotel:true,progressive_hotel_rooms:true,progressive_hotel_meal:true,progressive_hotel_back:true,hotel_more_back:true,hotel_more_forward:true,hotel_moved_offer_back:true,progressive_offer_list:true,progressive_offer_filter_preserved:true,calendar_database_observation:true,search_before_submit:0,total:133500.5,tv_fuel_disclosed:20686,tv_unknown_fuel_preserved:true,tv_explicit_zero_fuel_preserved:true,samo_total:125500,samo_terminal_recovery:true,samo_no_replay:true,departure_recovery_no_search:true,departure_calendar_context:true,provider_return_no_replay:true,tv_chosen_flight_retained:true,tv_reopen_no_replay:true,tv_new_search_invalidation:true,contact_draft_retained:true,anex_estimate_retained:true,local_application:true,progressive_facet_focus:true,late_facet_choice:true,mobile_facet_cancel_query_reset:width<=1100,mobile_filter_resize_state:width<=1100,initial_invalid_budget_blocked:initialInvalidBudgetBlocked,facet_query_scope_reset:true,supplier_requests:0,lead_requests:0});
  }finally{releaseInitialCatalog?.();releaseAnexQuote?.();releaseSamoPair?.();await context.close();}
  };
  // Contexts and evidence are width-local. Drain every case with two slots,
  // retain every failure, and settle both slots before shared downstream work.
  const widthWorkers=await Promise.allSettled([0,1].map(async()=>{
   while(pendingWidths.length){const width=pendingWidths.shift();try{await runWidth(width);}catch(error){widthFailures.push(error);}}
  }));
  widthFailures.push(...widthWorkers.filter(result=>result.status==='rejected').map(result=>result.reason));
  if(widthFailures.length)throw new AggregateError(widthFailures,'Compiled width journeys failed');
  receipts.sort((a,b)=>a.width-b.width);
 // Each journey owns its context, fictional transport and evidence names. Keep
 // both complete matrices; settle both before closing the shared browser.
 const isolated=await Promise.allSettled([
  quoteRetryAndRoomReturnJourney(browser,origin,base,evidence),
  verifiedPairJourney(browser,origin,base,evidence)
 ]),failures=isolated.filter(result=>result.status==='rejected');
 if(failures.length)throw new AggregateError(failures.map(result=>result.reason),'Independent compiled journeys failed');
 // The date journey and reprice/compact chain share only read-only assets.
 // Settle both before expiry-session checks and the isolated loading benchmark.
 const tail=await Promise.allSettled([
  chosenDepartureJourney(browser,origin,base,evidence),
  (async()=>{
   await boundedRepriceJourney(browser,origin,base,evidence);
   await compactAnexJourney(browser,origin,base,evidence);
   await terminalAnexExpansionJourney(browser,origin,base,evidence);
  })()
 ]),tailFailures=tail.filter(result=>result.status==='rejected');
 if(tailFailures.length)throw new AggregateError(tailFailures.map(result=>result.reason),'Independent date and reprice journeys failed');
 await require('./search3-visual-selected-session.cjs')({browser,origin,base,evidence,chooseTelephoneIfOffered});
 await require('./search3-visual-catalog-recovery.cjs')({browser,origin,base,evidence});
 await multiHotelReload(browser,origin,base,evidence);
 await require('./search3-visual-initial-loading.cjs')({browser,origin,base,evidence});
 await require('./search3-visual-first-card-batch.cjs')({browser,origin,base,evidence,canonicalLogoFixture});
   })(),
   (async()=>{await require('./search3-visual-large-flight-choices.cjs')();})()
  ]),rejected=completed.filter(result=>result.status==='rejected');
  if(rejected.length)throw new AggregateError(rejected.map(result=>result.reason),'Complete independent compiled matrices failed');
 }finally{await browser.close();server.close();if(!process.argv.includes('--messenger-only'))await retainLosslessPngEvidence(evidence);}
 require('./search3-visual-form-values-archive.cjs').calendarBudget(evidence);
 fs.writeFileSync(path.join(evidence,'receipt.json'),JSON.stringify({published:false,live_data:false,engine:'Chromium',physical_device:false,results:receipts},null,2));console.log('PASS visual live browser',JSON.stringify(receipts));
})().catch(e=>{console.error(require('node:util').inspect(e,{depth:null}));server.close();process.exitCode=1;});
