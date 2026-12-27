// Exercise the actual compiled lazy owner through the isolated offline PHP entry.
'use strict';
const {canonicalLogoFixture}=require('./search3-visual-live-fixture.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.resolve(process.env.SEARCH3_VISUAL_ASSET_ROOT||path.join(__dirname,'../v2'));
const base='/_preview/search3-next-candidate/',evidence=path.resolve('visual-live-evidence/offer-list-lazy');fs.mkdirSync(evidence,{recursive:true});
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://fixture');if(!url.pathname.startsWith(base)){res.writeHead(403).end();return;}
 const local=path.resolve(root,url.pathname.slice(base.length)||'index.php');if(!local.startsWith(root+'/')){res.writeHead(403).end();return;}
 const file=fs.existsSync(local)&&fs.statSync(local).isDirectory()?path.join(local,'index.php'):local;
 if(!fs.existsSync(file)){res.writeHead(404).end();return;}
 if(file.endsWith('.php')){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(execFileSync('php',['-r','$_SERVER["SCRIPT_NAME"]="/_preview/search3-next-candidate/visual-search/index.php"; $_GET["scenario"]="mixed"; include $argv[1];',file]));return;}
 res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':file.endsWith('.svg')?'image/svg+xml':'application/octet-stream');res.end(fs.readFileSync(file));
});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;const receipts=[];
 try{browser=await chromium.launch({headless:true});for(const width of [360,390,430,768,1280]){
  const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage(),errors=[],forbidden=[],geometry=[],density=[],calendarContext=[];let requests=0,release,pending;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),'http://127.0.0.1:'+server.address().port);if(logoResponse){await route.fulfill(logoResponse);return;}
   const url=new URL(route.request().url());if(url.hostname!=='127.0.0.1'){if(route.request().resourceType()!=='image')forbidden.push(url.pathname);await route.abort();return;}
   if(url.pathname.endsWith('/offer-list-v1.js')){requests++;assert.match(url.search,/^\?v=[0-9a-f]{12}$/,'PHP binds the actual cold asset hash');if(requests===1){await route.abort();return;}if(requests===2){pending=true;await new Promise(resolve=>{release=resolve;});}}
   await route.continue();
  });
  const shot=async name=>{
   await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(80);
   const record=await page.evaluate(()=>({viewport:innerWidth,pageWidth:document.documentElement.scrollWidth,modalOpen:document.querySelector('#modal').open,modalWidth:document.querySelector('#modal').clientWidth,modalScrollWidth:document.querySelector('#modal').scrollWidth,steps:[...document.querySelectorAll('#modal .selection-steps li')].map(step=>{const style=getComputedStyle(step),number=step.querySelector('span'),box=number.getBoundingClientRect();return {display:style.display,gap:parseFloat(style.gap),numberWidth:box.width,numberHeight:box.height};})}));
   assert(record.pageWidth<=width+1,name+' fits the viewport');if(record.modalOpen)assert(record.modalScrollWidth<=record.modalWidth+1,name+' has no horizontal dialog overflow');
   for(const step of record.steps.filter(step=>step.numberWidth>0))assert(step.display==='flex'&&step.gap>=5&&step.numberWidth>=20&&Math.abs(step.numberWidth-step.numberHeight)<1,name+' retains separated, numbered selection steps');
   geometry.push({name,...record});await page.screenshot({path:path.join(evidence,`${name}-${width}.png`)});
  };
  const densityFrame=async(state,zoom)=>{
   const record=await page.evaluate(({state,zoom})=>{
    const rect=el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};},fits=(el,box=el)=>{const bounds=box.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(el);return [...range.getClientRects()].every(r=>r.x>=bounds.x-1&&r.right<=bounds.right+1&&r.y>=bounds.y-1&&r.bottom<=bounds.bottom+1);};
    const form=document.querySelector('#search-form'),first=document.querySelector('.hotel-card'),price=first?.querySelector('.starting-price strong'),actions=[...form.querySelectorAll('.search-actions button')].filter(el=>el.getClientRects().length),values=[...form.querySelectorAll('#origin-label,#destination-label,#destination-detail,#dates-label,#nights-label,#guests-label,#guests-detail,#meal-label,#budget-label')].filter(el=>el.getClientRects().length);
    return{state,zoom,scrollY,form:rect(form),actions:actions.map(el=>({action:el.dataset.action||'submit',text:el.textContent,...rect(el),fullText:fits(el)})),values:values.map(el=>({id:el.id,text:el.textContent,fullText:fits(el,el.closest('.field-control')||el)})),firstCard:first?rect(first):null,firstPrice:price?rect(price):null,calendar:rect(document.querySelector('#price-calendar')),datePrices:[...document.querySelectorAll('#price-strip .date-price')].map(el=>({text:el.querySelector('strong').textContent,...rect(el),fullText:fits(el.querySelector('strong'),el)})),overflow:document.documentElement.scrollWidth>innerWidth+1};
   },{state,zoom});
   assert.equal(record.overflow,false,state+' text'+zoom+' fits the document');
   if(state==='results'){assert.equal(record.scrollY,0,'first-card/price measurements share the top-of-page frame');assert(record.firstCard&&record.firstPrice);assert(record.datePrices.every(price=>price.width>=44&&price.height>=44&&price.fullText),'complete saved date prices stay inside44px date targets at '+width+' text'+zoom);}
   else{const clipped=record.values.filter(value=>!value.fullText);assert.deepEqual(clipped,[],'complete form values stay readable at '+width+' text'+zoom);assert(record.actions.every(action=>action.height>=44&&action.fullText),'form actions keep44px targets and complete labels');}
   density.push(record);return record;
  };
  const reachable=async(control,label)=>{
   await control.scrollIntoViewIfNeeded();const box=await control.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2),range=document.createRange();range.selectNodeContents(el);return{width:r.width,height:r.height,hit:hit===el||el.contains(hit),fullText:[...range.getClientRects()].every(t=>t.x>=r.x-1&&t.right<=r.right+1&&t.y>=r.y-1&&t.bottom<=r.bottom+1)};});
   assert(box.width>=44&&box.height>=44&&box.hit&&box.fullText,label+' keeps a reachable44px action and its complete label');return box;
  };
  try{
   await page.goto(`http://127.0.0.1:${server.address().port}${base}visual-search/?scenario=mixed`);
   const trigger=page.locator('.hotel-card [data-action="all-offers"]').first();await trigger.waitFor();assert.equal(requests,0,'form/results leave the offer-list renderer cold');
   const disclosure=page.locator('[data-action="toggle-result-calendar"]'),passiveURL=page.url(),passiveCards=await page.locator('#cards').innerHTML();
   if(width<=760){
    assert(await disclosure.isVisible(),'mobile dates remain visible while prices are collapsed');assert.equal(await disclosure.getAttribute('aria-expanded'),'false');assert.equal(await page.locator('#calendar-preview').isVisible(),false);assert.match(await page.locator('#result-calendar-range').textContent(),/2026/);await reachable(disclosure,'mobile calendar disclosure');await shot('results-calendar-collapsed');
    await disclosure.click();assert.equal(await disclosure.getAttribute('aria-expanded'),'true');assert.equal(page.url(),passiveURL);assert.equal(await page.locator('#cards').innerHTML(),passiveCards,'disclosure keeps exact loaded rows');
   }else assert.equal(await disclosure.isVisible(),false,'desktop retains the open date rail');
   assert(await page.locator('#calendar-preview').isVisible(),'retained price calendar is open after explicit mobile disclosure');assert.equal(await page.locator('#price-strip .date-price').count(),7);await page.evaluate(()=>scrollTo(0,0));await shot('results');await densityFrame('results',100);
   await page.evaluate(()=>document.documentElement.style.fontSize='200%');await page.evaluate(()=>scrollTo(0,0));await densityFrame('results',200);await shot('results-text200');
   const dateTargets=page.locator('#price-strip .date-price');assert.equal(await dateTargets.count(),7,'large text retains all seven dates');
   const passiveDateURL=page.url();await page.keyboard.press('Tab');await dateTargets.last().focus();const lastDate=await reachable(dateTargets.last(),'last saved date text200');
   assert(await dateTargets.last().evaluate(el=>document.activeElement===el),'the last date remains a keyboard target');assert.equal(page.url(),passiveDateURL,'keyboard rail navigation is passive');
   if(width<=760){const focus=await dateTargets.last().evaluate(el=>{const style=getComputedStyle(el);return {visible:el.matches(':focus-visible'),style:style.outlineStyle,offset:parseFloat(style.outlineOffset)};});assert(focus.visible&&focus.style!=='none'&&focus.offset<=0,'keyboard date focus remains visible inside the scrollable rail');}
   const rail=await page.locator('#price-strip').evaluate(el=>({width:el.clientWidth,contentWidth:el.scrollWidth,scrollLeft:el.scrollLeft,overflowX:getComputedStyle(el).overflowX}));
   if(width===360){if(rail.contentWidth>rail.width+1){assert(rail.scrollLeft>0,'keyboard focus reveals the last overflowing date');assert.equal(rail.overflowX,'auto');}else{const boxes=await dateTargets.evaluateAll(rows=>rows.map(row=>{const r=row.getBoundingClientRect();return{left:r.left,right:r.right,width:r.width,height:r.height};}));assert(boxes.every(r=>r.width>=44&&r.height>=44&&r.left>=-1&&r.right<=width+1),'approved reflow retains all seven visible date targets');}}
   density.push({state:'date-rail-keyboard',zoom:200,lastDate,...rail});
   await page.evaluate(()=>{document.documentElement.style.fontSize='';document.querySelector('#price-strip').scrollLeft=0;scrollTo(0,0);});
   const photo=await page.locator('.hotel-card').first().evaluate(card=>{const image=card.querySelector('.hotel-image'),box=image.getBoundingClientRect();return {card:card.clientWidth,width:box.width,height:box.height,natural:image.naturalWidth};});
   if(width<=760){assert(photo.width>=photo.card-4,'approved mobile photo spans the card');assert(Math.abs(photo.width/photo.height-1.8)<0.03,'approved mobile photo ratio 1.8');}assert(photo.natural>0,'saved demo photo is available');
   await page.locator('.hotel-card').first().scrollIntoViewIfNeeded();await shot('card');
   const cardScan=await page.locator('.hotel-card').evaluateAll(cards=>cards.slice(0,24).map(card=>{
    const box=el=>{if(!el)return null;const r=el.getBoundingClientRect();return{width:r.width,height:r.height,x:r.x,y:r.y};},summary=card.querySelector('.card-minimum-offer'),entry=card.querySelector('[data-card-entry]'),profile=card.querySelector('h3 [data-action="hotel-details"]'),footer=card.querySelector('.hotel-more'),variants=card.querySelector('.card-all-offers');
    return{id:card.dataset.hotelId,key:entry.dataset.key,total:card.querySelector('.starting-price strong').textContent,trip:card.querySelector('.price-trip-summary').textContent,room:card.querySelector('.card-room').textContent,operator:card.querySelector('.card-offer-flight .operator-logo').getAttribute('data-operator'),title:profile.textContent,geography:card.querySelector('.hotel-location').textContent,stars:card.querySelector('.hotel-stars')?.textContent||'',card:box(card),summary:box(summary),profile:box(profile),footerPresent:!!footer,infoEntries:card.querySelectorAll('[data-action="hotel-details"]').length,footerVisible:!!footer?.getClientRects().length,variants:variants&&box(variants),compact:summary.classList.contains('compact-operator')};
   }));
   assert(cardScan.length>0,'compiled saved cards remain present');
   for(const card of cardScan){assert.equal(card.infoEntries,1,'hotel name is the sole information entry');assert.equal(card.footerPresent,!!card.variants,'only the list action needs a footer');assert(card.key&&card.trip&&card.room&&card.operator&&card.geography,'each card retains its exact price/trip/room/operator/geography');assert(card.profile.height>=43.5,'title/profile remains a44px action');if(width<=760){assert(card.summary.width>=card.card.width-42,'minimum offer uses the whole ordinary mobile inner width');assert.equal(card.footerVisible,!!card.variants,'single-offer redundant footer is absent; variants stay reachable');if(card.variants)assert(card.variants.width>=card.card.width-42,'variants action uses the same full inner width');}}
   fs.writeFileSync(path.join(evidence,'card-scan-'+width+'.json'),JSON.stringify({width,scope:'first24 compiled retained cards; ordinary text',cards:cardScan,supplier_requests:0,real_leads:0,physicalSafari:false},null,2));
   const appliedURL=page.url(),appliedKeys=await page.locator('.hotel-card').evaluateAll(cards=>cards.map(card=>card.id));
   await page.locator('#applied-search [data-action="edit-search"]:visible,#compact-search .secondary[data-action="top"]:visible').first().click();await page.locator('#search-form').waitFor({state:'visible'});await page.locator('#search-form').scrollIntoViewIfNeeded();await shot('form');
   for(const zoom of [100,200]){
    await page.evaluate(zoom=>document.documentElement.style.fontSize=zoom===200?'200%':'',zoom);await densityFrame('form',zoom);
    for(const control of ['.search-submit','[data-action="cancel-search-edit"]'])await reachable(page.locator('#search-form '+control),'form '+control+' text'+zoom);
    if(zoom===200)await shot('form-text200');
   }
   await page.evaluate(()=>document.documentElement.style.fontSize='');await page.locator('#search-form').scrollIntoViewIfNeeded();
   const editSearchNotice=await page.locator('#search-edit-note').textContent();
   assert(await page.locator('#search-edit-note').isVisible());assert.doesNotMatch(editSearchNotice,/Условия изменены/,'opening the unchanged applied search does not assert a change');assert.match(editSearchNotice,/Найти туры/,'the explicit search action is explained');
   assert.equal(page.url(),appliedURL);assert.deepEqual(await page.locator('.hotel-card').evaluateAll(cards=>cards.map(card=>card.id)),appliedKeys,'opening preserves the result inventory');
   await page.locator('#search-edit-note').scrollIntoViewIfNeeded();await shot('edit-notice');
   const findPosition=()=>page.locator('#search-form .search-submit').evaluate(el=>{
    const rect=el.getBoundingClientRect();return {x:rect.x+scrollX,y:rect.y+scrollY};
   });
   for(const name of ['departure','destination','dates','nights','guests','meals','budget']){
    const findBefore=width>1100&&name==='guests'?await findPosition():null;
    await page.locator(`#search-form [data-action="${name}"]`).click();
    if(name==='guests'||name==='budget'){
     const panel=page.locator('#inline-search-'+name);
     await panel.waitFor({state:'visible'});
     assert.equal(await page.locator('#modal').isVisible(),false);
     if(name==='guests'){
      if(findBefore)assert.deepEqual(await findPosition(),findBefore,'opening desktop guests keeps Find in place');
      await panel.locator('#inline-children').selectOption('1');
      assert(await panel.locator('[data-action="apply-guests"]').isDisabled(),'a new child requires an explicit age');
      await panel.locator('[data-inline-child-age="0"]').selectOption('0');
      assert(await panel.locator('[data-action="apply-guests"]').isEnabled(),'infants use a valid age of zero');
     }else{
      await panel.locator('#budget-min').fill('200 000');
      await panel.locator('#budget-max').fill('150 000');
      assert(await panel.locator('[data-action="apply-budget"]').isDisabled(),'reversed bounds cannot be applied');
      await panel.locator('[data-action="budget-preset"][data-value="200000"]').click();
      assert(await panel.locator('[data-action="apply-budget"]').isEnabled(),'preset replaces the invalid draft');
     }
     await shot(name);
     await panel.locator('[data-action="cancel-inline-search-picker"]').click();
     await panel.waitFor({state:'hidden'});
     if(findBefore)assert.deepEqual(await findPosition(),findBefore,'closing desktop guests keeps Find in place');
     continue;
    }
    await page.locator('#modal').waitFor({state:'visible'});await shot(name);
    if(name==='dates'){
     const body=page.locator('#modal-body'),initialScroll=await body.evaluate(el=>el.scrollTop);await page.locator('#modal').evaluate(modal=>{window.__compactCalendarFocus=document.activeElement;});
     if(width===430||width===768){
      for(const narrowWidth of width===430?[320,375,430]:[768]){
       await page.setViewportSize({width:narrowWidth,height:900});await page.evaluate(()=>document.fonts.ready);
       const prices=await page.locator('#date-calendar .month-day small').evaluateAll(rows=>rows.map(price=>{const day=price.closest('.month-day').getBoundingClientRect(),box=price.getBoundingClientRect();return{text:price.textContent,priceLeft:box.left,priceRight:box.right,dayLeft:day.left,dayRight:day.right,fontSize:parseFloat(getComputedStyle(price).fontSize),minimum:price.closest('.month-day').classList.contains('is-cheap')};}));
       assert(prices.length>0,'calendar fixture contains saved price cells');
       assert(prices.some(price=>/\d{3}[,.]\d/.test(price.text)),'calendar fixture includes a long numeric price');
       assert(prices.some(price=>price.minimum&&/\d/.test(price.text)),'calendar fixture includes a numeric minimum highlight');
       assert(prices.every(price=>price.priceLeft>=price.dayLeft-.5&&price.priceRight<=price.dayRight+.5),'complete calendar prices and minimum highlights stay inside their own day at '+narrowWidth+'px');
       if(narrowWidth>=375&&narrowWidth<=760)assert(prices.every(price=>price.fontSize===15),'ordinary mobile price typography stays15px at '+narrowWidth+'px');
       calendarContext.push({width:narrowWidth,prices});await shot('dates-price-fit-'+narrowWidth);
      }
     }
     for(const zoom of [100,200]){
      await page.evaluate(zoom=>document.documentElement.style.fontSize=zoom===200?'200%':'',zoom);
      if(width<=760)await page.locator('#date-calendar .calendar-month').nth(2).evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
      const scope=await page.locator('#modal').evaluate(modal=>{const units=[...modal.querySelectorAll('.calendar-units')],body=modal.querySelector('#modal-body').getBoundingClientRect(),footer=modal.querySelector('#modal-footer').getBoundingClientRect(),boxes=units.map(el=>{const r=el.getBoundingClientRect();return{text:el.textContent,top:r.top,bottom:r.bottom,width:r.width,height:r.height};});return{count:units.length,boxes,visible:boxes.every(r=>r.top>=body.top-1&&r.bottom<=Math.min(body.bottom,footer.top)+1),scroll:modal.querySelector('#modal-body').scrollTop,overflow:modal.scrollWidth>modal.clientWidth+1||document.documentElement.scrollWidth>innerWidth+1};});
      assert.equal(scope.count,1,'calendar explains price units once');assert.match(scope.boxes[0].text,/тыс\. ₽.*весь тур/);assert.equal(scope.visible,true,'price units stay visible with later mobile months at '+width+' text'+zoom);assert.equal(scope.overflow,false);
      const apply=await reachable(page.locator('#modal [data-action="apply-dates"]'),'calendar Apply text'+zoom);calendarContext.push({zoom,...scope,apply});await shot('dates-context-text'+zoom);
     }
     await page.evaluate(()=>{document.documentElement.style.fontSize='';window.__compactCalendarFocus?.focus({preventScroll:true});delete window.__compactCalendarFocus;});await body.evaluate((el,scroll)=>el.scrollTop=scroll,initialScroll);
    }
    await page.locator('#modal .modal-header [data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open);
   }
   await page.locator('[data-action="cancel-search-edit"]').click();assert.equal(requests,0,'all form states leave the exact-list owner cold');
   assert.equal(page.url(),appliedURL);assert.deepEqual(await page.locator('.hotel-card').evaluateAll(cards=>cards.map(card=>card.id)),appliedKeys,'Cancel preserves the applied results');
   if(width<=1100){await page.locator('.results-toolbar [data-action="filters"]').click();await shot('filters');await page.locator('.filter-operator-group>.filter-section-toggle').click();assert.equal(await page.locator('.filter-top h3').textContent(),'Туроператор');assert(await page.locator('#filter-detail-back').evaluate(el=>document.activeElement===el));assert.equal(await page.locator('#apply-filters').isVisible(),false);await shot('operators');await page.locator('#filter-detail-back').click();assert.equal(await page.locator('.filter-top h3').textContent(),'Фильтры');assert(await page.locator('.filter-operator-group>.filter-section-toggle').evaluate(el=>document.activeElement===el));await page.locator('#filter-panel [data-action="close-filters"]').click();}
   else{await page.locator('#filters').scrollIntoViewIfNeeded();await shot('filters');}
   await trigger.click();await page.locator('[data-action="retry-offer-list"]').waitFor();assert.equal(requests,1);
   await page.locator('[data-action="retry-offer-list"]').click();while(!pending)await page.waitForTimeout(20);assert.equal(requests,2);
   await page.locator('#modal .modal-header [data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open);release();await page.waitForFunction(()=>!!window.AnyTourOfferList?.create);
   assert.equal(await page.locator('#modal').evaluate(el=>el.open),false,'late load cannot reopen a closed modal');
   await page.evaluate(()=>{const owner=window.AnyTourOfferList,create=owner.create;window.__ownerInventories=0;owner.create=context=>{window.__exactConditionMatch=context.sameSelectedTourConditions;return create({...context,hotelOffers:hotel=>{window.__ownerInventories++;const rows=context.hotelOffers(hotel);if(!rows.length)return rows;const seed=rows[0],placeholder={...seed,key:seed.key+'-request-placeholder',room:' on request ',meal:'On Request'},extra=Array.from({length:11},(_,i)=>({...seed,key:seed.key+'-pagination-demo-'+i,total:seed.total+i+1}));return [...rows,placeholder,...extra];}});};});
   await trigger.click();await page.locator('.grouped-offer').first().waitFor();assert.equal(requests,2,'warm open reuses the cold owner');
   const exactConditionGuard=await page.evaluate(()=>{
    const match=window.__exactConditionMatch,original=Object.freeze({hotelId:7,day:'2026-10-05',nights:7,adults:2,ages:Object.freeze([0,17]),room:'Standard',placement:'DBL + 2 CHD',origin:'Москва',meal:'BB',operator:'ANEX',flight:'charter'}),before=JSON.stringify(original);
    const alternatives=[{...original,placement:'TWIN + 2 CHD'},{...original,placement:''},{...original,origin:'Калининград'},{...original,origin:'',search:{origin:'Калининград'}}];
    return {from_connected_owner:typeof match==='function',alternatives:alternatives.map(o=>match(o,original)),same:match({...original,total:999999,key:'fresh-offer'},original),searchFallback:match({...original,origin:'',search:{origin:'Москва'}},original),unchanged:JSON.stringify(original)===before};
   });
   assert.equal(exactConditionGuard.from_connected_owner,true);assert.deepEqual(exactConditionGuard.alternatives,[false,false,false,false],'actual compiled owner rejects different or unknown placement/departure');assert.equal(exactConditionGuard.same,true);assert.equal(exactConditionGuard.searchFallback,true);assert.equal(exactConditionGuard.unchanged,true);
   assert.equal(await page.locator('[data-action="offer-group"]').count(),0,'approved exact offers appear without room disclosures');await shot('offers');
   assert.equal(await page.locator('.offer-filter-disclosure').evaluate(el=>el.open),false,'Site197 first entry leaves refinements behind its explicit summary');
   const placeholder=page.locator('[data-offer-key$="-request-placeholder"]');await placeholder.waitFor();const placeholderText=await placeholder.textContent();
   assert.match(placeholderText,/Номер уточняется/);assert.match(placeholderText,/Питание уточняется/);assert.doesNotMatch(placeholderText,/on request/i,'supplier placeholder is not exposed as user-facing copy');
   assert.doesNotMatch(placeholderText,/Номер\s+Номер уточняется/,'room label is not duplicated around the readable placeholder');
   if(!await page.locator('.offer-filter-disclosure').evaluate(el=>el.open))await page.locator('.offer-filter-disclosure>summary').click();
   const refinementTargets=await page.locator('#offer-sort:visible,.offer-controls select:visible').evaluateAll(rows=>rows.map(el=>({id:el.id,height:el.getBoundingClientRect().height})));assert(refinementTargets.length>1&&refinementTargets.every(row=>row.height>=43.5),'ordinary visible refinement/sort targets retain44px: '+JSON.stringify(refinementTargets));await shot('offers-refinements');
   assert.match(await page.locator('#offer-room option[value=" on request "]').textContent(),/^Номер уточняется · 1 тур$/);
   assert.match(await page.locator('#offer-meal option[value="On Request"]').textContent(),/^Питание уточняется · 1 тур$/);
   await page.locator('#offer-room').selectOption(' on request ');assert.equal(await page.locator('#all-offers-list .grouped-offer').count(),1,'raw room identity still drives exact filtering');assert.equal(await placeholder.count(),1);await page.locator('#offer-room').selectOption('');
   const list=page.locator('#all-offers-list'),more=page.locator('[data-action="group-more"]').first();assert(await more.count(),'controlled pagination demo exposes a bounded page');
   const before=await list.locator('.grouped-offer').count();
   await list.evaluate(body=>{const rows=body.querySelectorAll('.grouped-offer');window.__shownKeys=[...rows].map(row=>row.dataset.offerKey);window.__cleanRow=rows[0];window.__dirtyRow=rows[1];rows[1].setAttribute('data-external-dirty','1');rows[1].querySelector('strong').textContent='DIRTY';});
   await more.click();await page.waitForFunction(before=>document.querySelectorAll('#all-offers-list .grouped-offer').length>before,before);
   const pagination=await list.evaluate((body,before)=>{const rows=body.querySelectorAll('.grouped-offer'),active=document.activeElement;return {before,after:rows.length,cleanRetained:rows[0]===window.__cleanRow,dirtyReplaced:rows[1]!==window.__dirtyRow,dirtyRestored:!rows[1].hasAttribute('data-external-dirty')&&!rows[1].textContent.includes('DIRTY'),focusedNew:active?.dataset.action==='offer'&&!window.__shownKeys.includes(active.closest('.grouped-offer')?.dataset.offerKey)};},before);
   assert(pagination.after>before&&pagination.after<=before+8);assert.equal(pagination.cleanRetained,true);assert.equal(pagination.dirtyReplaced,true);assert.equal(pagination.dirtyRestored,true);assert.equal(pagination.focusedNew,true,'show-more focuses a newly revealed exact offer');
   if(!await page.locator('.offer-filter-disclosure').evaluate(el=>el.open))await page.locator('.offer-filter-disclosure>summary').click();
   const room=page.locator('#offer-room'),choices=await room.locator('option').count();assert(choices>=3);const selected=await room.locator('option').nth(1).getAttribute('value');await room.selectOption(selected);assert(await list.locator('.grouped-offer').count()>0);
   await page.evaluate(()=>window.__ownerInventories=0);await page.locator('#modal .modal-header [data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open);await page.waitForTimeout(150);await page.goForward();await room.waitFor();assert.equal(await room.inputValue(),selected);assert.equal(await page.evaluate(()=>window.__ownerInventories),0,'warm Forward uses the validated history inventory');assert.equal(requests,2);
   await list.locator('[data-action="offer"]').first().click();const tourPrice=page.locator('#modal .footer-total>strong:visible,#detail-total:visible').first();await tourPrice.waitFor();assert.match(await tourPrice.textContent(),/\d.*₽/,'the selected offer has a visible total');await shot('tour');
   await page.locator('[data-action="start-tour-flights"]').click();await page.locator('[data-action="apply-flight"]').waitFor();await shot('flights');
   await page.locator('[data-action="apply-flight"]').click();await page.locator('[data-action="confirm-tour"]').click();await page.locator('#prototype-lead-form').waitFor();await shot('application');
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);receipts.push({width,initial_downloads:0,failed_downloads:1,retry_downloads:1,warm_downloads:0,late_closed_modal_render:false,flat_exact_offers:true,editSearchNotice,exactConditionGuard,pagination,history_room_restored:true,history_owner_inventory_calls:0,saved_demo_photo:photo,geometry,density,calendarContext,supplier_requests:0,lead_requests:0,physicalSafari:false});
   if(width===390||width===1280){
    // Accept the actual disappearing recovery action through keyboard input,
    // using incompatible conditions on different offers of the same hotels.
    const filters=new URLSearchParams({scenario:'mixed',meals:'Всё включено · демо',operators:'Демо-оператор 2'});
    await page.goto(`http://127.0.0.1:${server.address().port}${base}visual-search/?${filters}`);
    const reset=page.locator('#cards [data-action="reset"]');await reset.waitFor();
    assert.equal(await page.locator('.hotel-card').count(),0,'incompatible offer conditions cannot manufacture a matching hotel');
    const tripBefore=await page.locator('#applied-search').textContent();await shot('recovery-empty');
    // Reach the action before measuring; focus() alone starts the page's smooth scroll.
    await reset.scrollIntoViewIfNeeded();await reset.focus();
    const before=await reset.evaluate(el=>({scrollY,top:el.getBoundingClientRect().top,resultsTop:document.querySelector('#results').getBoundingClientRect().top,pageHeight:document.documentElement.scrollHeight}));
    const scrollBefore=before.scrollY;await page.keyboard.press('Enter');
    assert.equal(await page.locator('.hotel-card').count(),5);assert.match(await page.locator('#results-summary').textContent(),/15 вариантов/);
    assert.equal(await page.locator('#applied-search').textContent(),tripBefore,'Reset retains the applied dates and party');
    const focus=await page.locator('#results').evaluate(el=>({active:document.activeElement===el,visible:el.matches(':focus-visible'),outline:getComputedStyle(el).outlineStyle,scrollY,resultsTop:el.getBoundingClientRect().top,pageHeight:document.documentElement.scrollHeight}));
    fs.writeFileSync(path.join(evidence,`result-reset-scroll-${width}.json`),JSON.stringify({before,after:focus},null,2));await shot('recovery-reset-focus');
    assert.equal(focus.active,true,'empty-result Reset focuses the restored results');assert.equal(focus.visible,true);assert.notEqual(focus.outline,'none');assert(Math.abs(focus.scrollY-scrollBefore)<=1,`focus restoration does not jump the page: ${JSON.stringify({before,after:focus})}`);
    await page.keyboard.press('Tab');
    const next=await page.evaluate(()=>({inside:document.querySelector('#results').contains(document.activeElement),tag:document.activeElement.tagName,id:document.activeElement.id,action:document.activeElement.dataset.action||''}));
    assert.equal(next.inside,true);assert.notEqual(next.tag,'BODY','Tab continues from a defined results destination');
    fs.writeFileSync(path.join(evidence,`result-reset-${width}.json`),JSON.stringify({width,zoom:100,compiled:true,fixture:'mixed5hotels15offers',cross_offer_false_match:false,empty:0,restored_hotels:5,restored_offers:15,trip_preserved:true,focus,scrollBefore,next,supplier_requests:0,real_leads:0,physicalSafari:false},null,2));
   }
   // Owner-authorized finite acceptance gap: the existing offline family graph,
   // without replacing providers, prices, contacts or rendering owners.
   const familyJourney=async height=>{
    const short=height===720,prefix=short?'family-short':'family',stages=[],network=[];
    const observe=request=>network.push({method:request.method(),path:new URL(request.url()).pathname});page.on('request',observe);
    const receipt={width,height,scope:'compiled ordinary-text offline family; fictional totals and local validation',runtimeAppSHA256:require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,'visual-search/app.js'))).digest('hex'),party:{adults:3,ages:[0,12]},offerKey:'demo-flight-24',hotelId:900001,stages,network,supplier_requests:0,real_leads:0,physicalSafari:false};
    const file=path.join(evidence,`${prefix}-receipt-${width}.json`);
    const save=()=>fs.writeFileSync(file,JSON.stringify(receipt,null,2)+'\n');
    const capture=async name=>{
     const state=await page.evaluate(()=>({url:location.search,scrollY,modalOpen:document.querySelector('#modal').open,title:document.querySelector('#modal-title').textContent,offerKey:document.querySelector('#modal').dataset.offerKey||null,bodyScroll:document.querySelector('#modal-body').scrollTop,active:{tag:document.activeElement.tagName,id:document.activeElement.id,name:document.activeElement.getAttribute('name'),action:document.activeElement.dataset.action||null},footer:document.querySelector('#modal-footer').textContent,party:document.querySelector('.chosen-trip')?.textContent||null,application:document.querySelector('.application-summary')?.textContent||null,applicationFlight:document.querySelector('.application-flight-overview')?.textContent||null,checked:document.querySelector('#prototype-lead-form')?.dataset.checked||null}));
     stages.push({name,...state});save();await shot(prefix+'-'+name);
    };
    const total=async expected=>assert.equal(Number((await page.locator('#modal-footer .footer-total>strong').textContent()).replace(/\D/g,'')),expected,'one footer total for the exact family choice');
    const party=async selector=>{const text=await page.locator(selector).textContent();assert.match(text,/3 взр\./);assert.match(text,/2 реб\./);assert.match(text,/до (?:1 )?года/i);assert.match(text,/12 лет/);return text;};
    const contact=()=>page.locator('#prototype-lead-form');
    const draft={phone:'+7 000 000-00-00',name:'Учебная семья',comment:'Демо: 3 взрослых, дети 0 и 12 лет. Ничего не отправлять.'};
    const assertDraft=async()=>{for(const [name,value] of Object.entries(draft))assert.equal(await contact().locator(`[name="${name}"]`).inputValue(),value,'same-offer contact draft '+name);};
    const submit=()=>page.locator('#modal-footer [type="submit"][form="prototype-lead-form"]');
    try{
     await page.setViewportSize({width,height});
     const initial=new URLSearchParams({scenario:'family',origin:'Москва',country:'4',from:'2026-10-01',to:'2026-10-07',minNights:'7',maxNights:'7',adults:'2',ages:'0,8',searched:'1'});
     await page.goto(`http://127.0.0.1:${server.address().port}${base}visual-search/?${initial}`);
     await page.locator('#hotel-900001').waitFor();
     await page.locator('#applied-search [data-action="edit-search"]:visible,#compact-search .secondary[data-action="top"]:visible').first().click();
     await page.locator('#search-form [data-action="guests"]').click();
     await page.locator('#inline-adults').selectOption('3');
     assert.equal(await page.locator('[data-inline-child-age="0"]').inputValue(),'0');
     await page.locator('[data-inline-child-age="1"]').selectOption('12');
     await reachable(page.locator('[data-action="apply-guests"]'),'family Apply tourists');await page.locator('[data-action="apply-guests"]').click();
     assert.equal(await page.locator('#guests-label').textContent(),'3 взрослых и 2 ребёнка');assert.equal(await page.locator('#guests-detail').textContent(),'До 1 года · 12 лет');
     await page.locator('#search-form').scrollIntoViewIfNeeded();await capture('form');
     await reachable(page.locator('#search-form .search-submit'),'family offline Find');await page.locator('#search-form .search-submit').click();
     await page.waitForFunction(()=>document.querySelector('#hotel-900001 .starting-price')?.textContent.includes('3 взр.'));
     const search=new URL(page.url()).searchParams;assert.equal(search.get('adults'),'3');assert.equal(search.get('ages'),'0,12');assert.equal(search.get('scenario'),'family');
     const range=await page.locator('#result-calendar-range').textContent();
     if(width<=760&&await page.locator('[data-action="toggle-result-calendar"]').getAttribute('aria-expanded')==='false')await page.locator('[data-action="toggle-result-calendar"]').click();
     assert.equal(await page.locator('#price-strip .date-price').count(),7);assert.match(range,/2026/);
     await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await capture('results-calendar');
     const profile=page.locator('#hotel-900001 h3 [data-action="hotel-details"]');await profile.scrollIntoViewIfNeeded();
     const anchor=await profile.evaluate(el=>({cardTop:el.closest('.hotel-card').getBoundingClientRect().top,scrollY}));
     await profile.click();const choose=page.locator('.room-offer-choice [data-action="select-hotel-offer"][data-key="demo-flight-24"]');await choose.waitFor();
     assert.equal(await choose.getAttribute("aria-pressed"),"false","sole family offer requires a choice");
     await reachable(choose,'family exact room selection');await capture('hotel-room');await choose.click();
     await contact().waitFor();await total(186400);assert.equal(await page.locator('[data-action="start-lead"]').count(),0,'room footer reaches contacts without an intermediate tour action');
     await party('.application-review-card');assert.match(await page.locator('.application-summary .application-flight-overview').textContent(),/Рейс уточнит менеджер/);await total(186400);await capture('contact-manager');
     await submit().click();assert.equal(await contact().locator('[name="phone"]').evaluate(el=>document.activeElement===el),true,'invalid phone receives focus');
     await contact().locator('[name="phone"]').fill(draft.phone);
     await page.keyboard.press('Tab');assert.equal(await contact().locator('[name="consent"]').evaluate(el=>document.activeElement===el),true,'phone Tab reaches separate consent');
     await page.keyboard.press('Shift+Tab');assert.equal(await contact().locator('[name="phone"]').evaluate(el=>document.activeElement===el),true,'consent Shift+Tab returns to phone');
     await contact().locator('.rehearsal-optional>summary').click();
     for(const name of ['name','comment'])await contact().locator(`[name="${name}"]`).fill(draft[name]);
     await contact().locator('[name="consent"]').check();await submit().click();
     assert.equal(await contact().getAttribute('data-checked'),'1');assert.match(await contact().locator('.handoff-status').textContent(),/Заявка не отправлена\. Контакты не сохранены\./);await assertDraft();await capture('contact-manager-checked');
     await page.locator('#modal-back').click();await page.locator('#hotel-room-count').waitFor();await page.locator('.room-offer-choice [data-action="offer"][data-key="demo-flight-24"]').click();await page.locator('[data-action="retry-flights"]').waitFor();await page.locator('[data-action="retry-flights"]').click();
     await page.locator('[name="flight-pair"][value="2"]').waitFor();assert.equal(await page.locator('[name="flight-pair"]').count(),3,'family uses its existing three fictional pairs');
     await page.locator('[name="flight-pair"][value="2"]').check();await total(189000);
     const pair=page.locator('.flight-option[data-flight-index="2"]');assert.equal(await pair.getAttribute('data-flight-price'),'189000');assert.match(await page.locator('#flight-price-change').textContent(),/2[\s\u00a0\u202f]*600/);
     await capture('flight-pair3');await reachable(page.locator('[data-action="apply-flight"]'),'family Apply pair');await page.locator('[data-action="apply-flight"]').click();
     await total(189000);await party('.chosen-trip');assert.match(await page.locator('#modal-body').textContent(),/07:10.*11:45/s);
     await page.locator('[data-action="confirm-tour"]').click();await contact().waitFor();await total(189000);await party('.application-review-card');await assertDraft();
     assert.equal(await contact().locator('[name="consent"]').isChecked(),false,'a changed pair invalidates prior consent');assert.equal(await contact().getAttribute('data-checked'),null,'a changed pair invalidates the previous check');
     await submit().click();assert.equal(await contact().locator('[name="consent"]').evaluate(el=>document.activeElement===el),true,'required fresh consent receives focus');
     await contact().locator('[name="consent"]').check();await submit().click();
     const status=await contact().locator('.handoff-status').textContent();assert.match(status,/DEMO 103.*DEMO 103/s);assert.match(status,/189[\s\u00a0\u202f]*000/);assert.match(status,/3 взр\..*до года.*12 лет/s);assert.match(status,/не отправлена/);
     await capture('contact-pair3');
     await page.locator('#modal-back').click();await page.locator('[data-action="choose-flight"]').waitFor();await total(189000);
     await page.locator('[data-action="choose-flight"]').click();await page.locator('[name="flight-pair"][value="2"]').waitFor();assert.equal(await page.locator('[name="flight-pair"]:checked').inputValue(),'2','passive reopen retains exact pair');
     await page.locator('#modal-footer [data-action="modal-back"]').click();await page.locator('[data-action="confirm-tour"]').waitFor();await total(189000);
     await page.locator('#modal-back').click();await page.locator('#hotel-room-count').waitFor();assert.equal(await page.locator('[data-action="select-hotel-offer"][data-key="demo-flight-24"]').getAttribute('aria-pressed'),'true');
     await page.locator('#modal .modal-header [data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open);
     await page.waitForFunction(()=>document.activeElement?.dataset.action==='hotel-details');
     const returned=await profile.evaluate(el=>({cardTop:el.closest('.hotel-card').getBoundingClientRect().top,active:document.activeElement===el,scrollY}));
     assert.equal(returned.active,true,'Close returns focus to the original hotel');assert(Math.abs(returned.cardTop-anchor.cardTop)<=2,'Close retains the original card position');
     const current=page.locator('#hotel-900001 .current-card-selection');await current.waitFor();assert.equal(await current.getAttribute('data-selected-key'),'demo-flight-24');assert.match(await current.textContent(),/189[\s\u00a0\u202f]*000/);
     await current.locator('[data-action="offer"]').click();await page.locator('[data-action="confirm-tour"]').waitFor();await total(189000);await page.locator('[data-action="confirm-tour"]').click();await contact().waitFor();
     await party('.application-review-card');await assertDraft();await total(189000);assert.equal(await contact().locator('[name="consent"]').isChecked(),true,'same conditions retain explicit demo consent');assert.equal(await contact().getAttribute('data-checked'),null,'passive reopen does not repeat local validation');
     receipt.returned={anchor,after:returned,exactPair:2,total:189000,consentResetOnChange:true,sameChoiceConsentRetained:true,draftRetained:true,automaticSubmit:false};
     await capture('return-contact');assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
     assert.deepEqual(network.filter(row=>row.method!=='GET'||row.path.endsWith('.php')&&!row.path.endsWith('/visual-search/index.php')),[],'family Find/quote/validation/Back have no API or mutating HTTP requests');receipt.status='passed';save();
    }catch(error){receipt.status='failed';receipt.error=error.message;save();await page.screenshot({path:path.join(evidence,`${prefix}-failure-${width}.png`)});throw error;}finally{page.off('request',observe);}
   };
   await familyJourney(900);if(width===1280)await familyJourney(720);await page.setViewportSize({width,height:900});
   if(width===430||width===1280){
    await page.goto(`http://127.0.0.1:${server.address().port}${base}visual-search/?scenario=journey`);
    const meal=page.locator('#quick-meal'),budget=page.locator('#quick-budget');
    await page.locator('.search-submit:not(:disabled)').waitFor();
    await reachable(budget,'direct budget');
    const mealBox=await meal.boundingBox(),budgetBox=await budget.boundingBox();
    assert(Math.abs(mealBox.y-budgetBox.y)<=1 && mealBox.x+mealBox.width<=budgetBox.x+1,'meal and budget are side by side');
    await budget.click();
    await page.locator('#inline-search-budget [data-action="budget-preset"][data-value="200000"]').click();
    await page.locator('#inline-search-budget [data-action="apply-budget"]').click();
    assert.match(await budget.innerText(),/200\s*000/);
    await meal.click();
    await page.locator('[data-meal-choice][value="Всё включено"]').check();
    await page.locator('[data-action="apply-meals"]').click();
    await page.locator('.search-submit').click();
    const card=page.locator('#hotel-900002');
    await card.waitFor();
    assert.equal((await card.locator('.starting-price strong').innerText()).replace(/\D/g,''),'161600');
    assert.equal(new URL(page.url()).searchParams.get('meals'),'Всё включено');
    await page.locator('#applied-search [data-action="edit-search"]:visible,#compact-search .secondary[data-action="top"]:visible').first().click();
    assert.match(await budget.innerText(),/200\s*000/,'confirmed budget remains visible after reopening the search');
    assert.equal(await meal.locator('strong').innerText(),'Всё включено');
    await meal.click();
    assert(await page.locator('[data-meal-choice][value="Всё включено"]').isChecked());
   }
   if(width===430||width===1280){
    const snapshot=new URL(base+'visual-search/', 'http://127.0.0.1:'+server.address().port);
    snapshot.search='scenario=snapshot&searched=1&hotels=4496';
    await page.goto(snapshot.href);
    await page.locator('#hotel-4496').waitFor();
    // A centred short card can leave the search header in view (89.7px at 1280).
    // Scroll past the search form to exercise the sticky itinerary itself.
    await page.locator('#search').evaluate(node=>scrollBy({top:Math.ceil(node.getBoundingClientRect().bottom),behavior:'instant'}));
    await page.locator('#compact-details').waitFor();
    const compact=await page.locator('#compact-details').evaluate(node=>({
     full:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth,right:node.getBoundingClientRect().right
    }));
    assert(compact.full<=compact.viewport+1&&compact.right<=compact.viewport+1,'long hotel name and search dates fit the viewport');
    await page.locator('#hotel-4496 h3 [data-action="hotel-details"]').click();
    await page.locator('#hotel-rooms-heading').waitFor();
    assert.equal(await page.locator('.hotel-section-nav button').count(),1);
    assert(await page.locator('.hotel-section-nav').isHidden(),'rooms-only profile needs no single-tab navigation');
    const sole=page.locator('.room-offer-choice [data-action="select-hotel-offer"]');
    assert(await sole.isVisible(),'rooms remain directly accessible without a tab click');
    assert.equal(await sole.getAttribute('aria-pressed'),'false');
    assert.equal(await sole.innerText(),'Смотреть тур');
    assert.match(await page.locator('.hotel-room-price>strong').innerText(),/243\s*950/);
    snapshot.search='scenario=snapshot&searched=1&hotels=2618';
    await page.goto(snapshot.href);
    await page.locator('#hotel-2618 [data-card-entry]').click();
    const rooms=page.locator('.hotel-room-card');
    await rooms.first().waitFor();
    assert.equal(await rooms.count(),2);
    const comparison=page.locator('.hotel-room-section');
    assert.equal(await comparison.locator('time[datetime="2026-10-07"]').count(),1);
    assert.equal((await comparison.innerText()).match(/цена требует проверки/g)?.length,1);
    assert.doesNotMatch(await comparison.innerText(),/Даты вылета|Ваш выбранный тур/);
    for(const [name,amount] of [['standard room without balcony',138444],['standard room with balcony',139979]]){
     const room=rooms.filter({has:page.getByRole('heading',{name,exact:true})});
     const action=room.locator('[data-action="select-hotel-offer"]');
     const price=await room.locator('.hotel-room-price strong').innerText();
     assert.equal(Number(price.replace(/\D/g,'')),amount);
     assert((await action.getAttribute('aria-label')).includes(name));
     assert.equal(await action.innerText(),'Смотреть тур');
     assert.match(await action.getAttribute('aria-label'),/^Смотреть тур: /);
     assert.equal(await room.locator('.room-price-difference').count(),0);
     assert.doesNotMatch(await room.innerText(),/выше минимума|дороже варианта|причина разницы/i);
     const contained=await room.locator('h4').evaluate(heading=>{
      const bounds=heading.getBoundingClientRect(),range=document.createRange();
      range.selectNodeContents(heading);
      return [...range.getClientRects()].every(r=>r.left>=bounds.left-1&&r.right<=bounds.right+1&&r.bottom<=bounds.bottom+1);
     });
     assert(contained, 'the full room name and its distinguishing terms fit inside the heading');
    }
    await rooms.first().evaluate(room=>room.scrollIntoView({block:'start',behavior:'instant'}));
    await shot('snapshot-balcony-room-comparison');
    const archiveAction=rooms.filter({has:page.getByRole('heading',{name:'standard room with balcony',exact:true})}).locator('[data-action="select-hotel-offer"]');
    const archiveKey=await archiveAction.getAttribute('data-key');
    const roomViewport=page.viewportSize();
    if(width===1280){
     await page.setViewportSize({width,height:720});
     await archiveAction.evaluate(button=>button.scrollIntoView({block:'end',behavior:'instant'}));
    }
    await archiveAction.click();
    await page.locator('#detail-total').waitFor();
    assert.equal(await page.locator('#modal-title').innerText(),'Ваш тур в деталях');
    assert.equal(await page.locator('#modal').getAttribute('data-offer-key'),archiveKey);
    assert.equal(Number((await page.locator('#detail-total').innerText()).replace(/\D/g,'')),139979);
    await page.locator('#modal-back').click();
    await archiveAction.waitFor();
    assert.equal(await archiveAction.getAttribute('aria-pressed'),'true');
    assert.match(await archiveAction.getAttribute('aria-label'),/^Ваш выбранный тур\. Смотреть тур: /);
    assert.equal(await page.locator('#hotel-detail-offers').innerText(),'Смотреть тур');
    const returnedRoom=await archiveAction.evaluate(button=>{
     const box=button.getBoundingClientRect(),body=document.querySelector('#modal-body').getBoundingClientRect();
     const nav=document.querySelector('.hotel-section-nav').getBoundingClientRect(),footer=document.querySelector('#modal-footer').getBoundingClientRect();
     const hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
     return {focused:document.activeElement===button,hit:button.contains(hit),
      visible:box.top>=Math.max(body.top,nav.bottom)-1&&box.bottom<=Math.min(body.bottom,footer.top)+1};
    });
    assert.deepEqual(returnedRoom,{focused:true,hit:true,visible:true},'Back reveals the selected action above the newly visible footer');
    if(width===1280)await page.setViewportSize(roomViewport);
    assert.doesNotMatch(await page.locator('.hotel-room-section').innerText(),/Проверить цену|После проверки цены/);
    // Same visible room, stay, operator and meals. The archive has no tariff
    // details, so the exact price gap must not be attributed to a flight or fee.
    snapshot.search='scenario=snapshot&searched=1&hotels=937';
    await page.goto(snapshot.href);
    await page.locator('#hotel-937 [data-action="all-offers"]').click();
    const offers=page.locator('#all-offers-list .grouped-offer');
    await offers.nth(2).waitFor();
    assert.equal(await offers.count(),3);
    assert.equal(await page.locator('#modal-title').innerText(),'MANASPARK DELUXE HOTEL');
    assert.doesNotMatch(await page.locator('.offer-list-context').innerText(),/MANASPARK/);
    assert(await page.locator('#offer-filter-summary').evaluate(el=>el.getBoundingClientRect().height<=1),'the filter label no longer floats below its disclosure');
    const exactKeys=await offers.evaluateAll(rows=>rows.map(el=>el.dataset.offerKey));
    assert.equal(new Set(exactKeys).size,3);
    const prices=async()=>offers.locator('.offer-price > strong').evaluateAll(nodes=>nodes.map(el=>Number(el.textContent.replace(/\D/g,''))));
    assert.deepEqual(await prices(),[179990,202218,222533]);
    const checkTotalsOnly=async()=>{
     assert.equal(await offers.locator('.offer-price-difference').count(),0);
     assert.doesNotMatch(await page.locator('#all-offers-list').innerText(),/дороже|выше минимума|причина разницы/i);
    };
    await checkTotalsOnly();
    await shot('snapshot-same-stay-offers');
    await page.locator('.offer-filter-disclosure>summary').click();
    await page.locator('#offer-room').selectOption('STANDARD ROOM');
    assert.deepEqual(await prices(),[202218,222533]);
    await checkTotalsOnly();
    for(const [index,price] of [202218,222533].entries()){
     const row=offers.nth(index);
     assert.equal(await row.getAttribute('data-offer-key'),exactKeys[index+1]);
     await row.getByRole('button',{name:/Смотреть тур/}).click();
     assert.equal(Number((await page.locator('#detail-total').innerText()).replace(/\D/g,'')),price);
     assert.equal(await page.locator('#modal').getAttribute('data-offer-key'),exactKeys[index+1]);
     assert.doesNotMatch(await page.locator('#modal').innerText(),/дороже|дешевле на|выше минимума|причина разницы/i);
     await page.locator('#modal-back').click();
     await page.locator('#all-offers-list .is-selected').waitFor();
     assert.equal(await page.locator('#all-offers-list .is-selected').getAttribute('data-offer-key'),exactKeys[index+1]);
     assert.deepEqual(await prices(),[202218,222533]);
     await checkTotalsOnly();
    }
   }
   // Verify the real retained long-name corpus separately from the mixed demo journey.
   await page.goto(`http://127.0.0.1:${server.address().port}${base}visual-search/?scenario=snapshot&searched=1`);await page.waitForFunction(()=>document.querySelector('#results-summary')?.textContent.includes('1047'));await page.evaluate(()=>document.fonts.ready);
   const realCardScan=await page.locator('.hotel-card').evaluateAll(cards=>cards.slice(0,24).map(card=>{const rect=el=>{const r=el.getBoundingClientRect();return{width:r.width,height:r.height};},entry=card.querySelector('[data-card-entry]'),profile=card.querySelector('h3 [data-action="hotel-details"]'),summary=card.querySelector('.card-minimum-offer'),footer=card.querySelector('.hotel-more'),variants=card.querySelector('.card-all-offers');return{id:card.dataset.hotelId,key:entry.dataset.key,total:card.querySelector('.starting-price strong').textContent,title:profile.textContent,geography:card.querySelector('.hotel-location').textContent,trip:card.querySelector('.price-trip-summary').textContent,room:card.querySelector('.card-room').textContent,operator:card.querySelector('.card-offer-flight .operator-logo').dataset.operator,card:rect(card),summary:rect(summary),profile:rect(profile),footerPresent:!!footer,infoEntries:card.querySelectorAll('[data-action="hotel-details"]').length,footerVisible:!!footer?.getClientRects().length,variants:variants&&rect(variants)};}));
   assert.equal(realCardScan.length,24,'real retained snapshot has its first24 cards');assert.equal(realCardScan[0].id,'3678');assert.match(realCardScan[0].total,/96.*953/);for(const card of realCardScan){assert.equal(card.infoEntries,1,'hotel name is the sole information entry');assert.equal(card.footerPresent,!!card.variants,'only the list action needs a footer');assert(card.key&&card.title&&card.geography&&card.trip&&card.room&&card.operator);assert(card.profile.height>=43.5);if(width<=760){assert(card.summary.width>=card.card.width-42,'real long-name summary uses the full mobile inner width');assert.equal(card.footerVisible,!!card.variants);if(card.variants)assert(card.variants.width>=card.card.width-42);}}
   await page.locator('#hotel-2611 [data-operator="LOTI"] img').waitFor({state:'visible'});await page.waitForFunction(()=>document.querySelector('#hotel-2611 [data-operator="LOTI"] img').naturalWidth>0);assert.match(await page.locator('#hotel-2611 [data-operator="LOTI"] img').getAttribute('src'),/assets\/operators\/loti\.png$/);
   fs.writeFileSync(path.join(evidence,'snapshot-real-card-scan-'+width+'.json'),JSON.stringify({width,scenario:'snapshot23Sep2026; Moscow/Turkey1–7Oct/7nights/2adults; historical offers',cards:realCardScan,supplier_requests:0,real_leads:0,physicalSafari:false},null,2));await shot('snapshot-real-results');assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   const badge=page.locator('#hotel-2611 [data-operator="LOTI"]');
   await badge.locator('img').dispatchEvent('error');
   assert.equal((await badge.innerText()).trim(),'LOTI');
   assert.equal(await badge.locator('img').count(),0);
   assert.equal(await badge.getAttribute('aria-label'),'Туроператор: LOTI');
   assert.equal(await badge.getAttribute('data-action'),'operator-info');
   if(width===430||width===1280){
    const options=page.locator('#filters .star-options');
    const category=value=>options.locator('[data-action="star"][data-value="'+value+'"]');
    const open=async()=>{if(width===430)await page.locator('.results-toolbar [data-action="filters"]').click();};
    const apply=async()=>{if(width===430)await page.locator('#apply-filters').click();};
    const checkTotals=async(hotels,offers,stars)=>{
     await page.waitForFunction(count=>document.querySelector('#results-summary')?.textContent?.startsWith(count+' '),hotels);
     assert.deepEqual((await page.locator('#results-summary').textContent()).match(/\d+/g).map(Number),[hotels,offers]);
     assert.equal(new URL(page.url()).searchParams.get('stars'),stars);
    };
    await open();
    for(const key of ['2','unrated']){
     assert.equal(await category(key).locator('small').textContent(),'11');
     assert(await category(key).evaluate(button=>button.scrollWidth<=button.clientWidth+1&&button.getBoundingClientRect().height>=44));
    }
    await category('2').click();await apply();await checkTotals(11,19,'2');
    await open();await category('unrated').click();await apply();await checkTotals(22,32,'2|unrated');
    await page.reload();await checkTotals(22,32,'2|unrated');
    await page.locator('#active-filters [data-key="stars"][data-value="2"]').click();await checkTotals(11,13,'unrated');
    await open();assert.equal(await category('unrated').getAttribute('aria-pressed'),'true');
    await category('0').click();await apply();await checkTotals(1047,1453,null);
   }
   if(width===1280){
    const navigation=[];
    for(const height of [900,720]){
     await page.setViewportSize({width,height});
     const meal=page.locator('#filter-panel [data-filter="meals"][value="Всё включено"]');
     await page.evaluate(()=>scrollTo({top:2800,behavior:'instant'}));
     await meal.scrollIntoViewIfNeeded();
     const before=await page.evaluate(()=>({y:scrollY,heading:document.querySelector('#results-title').getBoundingClientRect().top,summary:document.querySelector('#results-summary').textContent}));
     assert(before.y>2000&&before.heading<0,'reader starts deep in the old result list');
     await shot('desktop-filter-deep-'+height);
     await meal.check();
     await page.waitForFunction(()=>document.querySelector('#results-title').getBoundingClientRect().top>=0);
     const after=await page.evaluate(()=>({y:scrollY,heading:document.querySelector('#results-title').getBoundingClientRect().top,summary:document.querySelector('#results-summary').textContent,first:document.querySelector('#cards .hotel-card h3').textContent,meal:document.querySelector('#filter-panel [data-filter="meals"][value="Всё включено"]').checked,url:location.search,overflow:document.documentElement.scrollWidth>innerWidth+1}));
     assert(after.y<before.y-1000&&after.heading<height-100,'updated heading is visible without manual scroll');
     assert.match(after.summary,/291 отель.*416/);assert.match(after.first,/RIXOS PREMIUM BODRUM VILLAS/);
     assert.equal(after.meal,true);assert.equal(new URLSearchParams(after.url).get('meals'),'Всё включено');assert.equal(after.overflow,false);
     await shot('desktop-filter-revealed-'+height);
     await page.evaluate(()=>scrollTo({top:2800,behavior:'instant'}));
     const resetButton=page.locator('#filter-panel .filter-desktop-reset');await resetButton.scrollIntoViewIfNeeded();
     const beforeReset=await page.evaluate(()=>({y:scrollY,heading:document.querySelector('#results-title').getBoundingClientRect().top}));
     assert(beforeReset.y>2000&&beforeReset.heading<0,'reset control preparation leaves the reader deep in the result list');
     await resetButton.click();
     await page.waitForFunction(()=>document.querySelector('#results-title').getBoundingClientRect().top>=0);
     const reset=await page.evaluate(()=>({y:scrollY,heading:document.querySelector('#results-title').getBoundingClientRect().top,summary:document.querySelector('#results-summary').textContent,meal:document.querySelector('#filter-panel [data-filter="meals"][value="Всё включено"]').checked}));
     assert(reset.heading<height-100&&reset.y<1000);assert.match(reset.summary,/1047 отелей/);assert.equal(reset.meal,false);
     navigation.push({width,height,before,after,beforeReset,reset,supplier_requests:0,real_leads:0,physicalSafari:false});
    }
    fs.writeFileSync(path.join(evidence,'desktop-filter-navigation.json'),JSON.stringify(navigation,null,2));
   }
  }finally{release?.();await context.close();}
 }}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
 fs.writeFileSync(path.join(evidence,'receipt.json'),JSON.stringify(receipts,null,2)+'\n');console.log('PASS compiled approved interface and cold offer-list browser',JSON.stringify(receipts));
})().catch(error=>{console.error(error);process.exitCode=1;});
