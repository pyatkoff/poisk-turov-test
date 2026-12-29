'use strict';
// The existing live-browser server supplies the actual compiled visual graph.
// Every API and external navigation below is intercepted with fictional data.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {fixture,trip,profile,day,back,canonicalLogoFixture}=require('./search3-visual-live-fixture.cjs');
const plain=value=>JSON.parse(JSON.stringify(value));
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const waitFor=(promise,label)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(label+' did not start')),10000);promise.then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});});
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
// Accepted HTTP interface only. The native fictional fixture supplies DTOs;
// these retained records never come from a DOM or a submitted browser price.
function privateTVFixture(transport,origin,{minimum=false,emptyFlights=false}={}){
 const calls=[],members=new Map(),checked=new Map(),pairs=new Map(),observations=new Map(),generation=37,search_ref='d'.repeat(32),csrf='a'.repeat(64);let params;
 const pin=(ref,choice_ref)=>({provider:'tourvisor',generation,search_ref,offer_ref:ref,local_hotel_id:members.get(ref).hotelId,choice_ref});
 const native=async(action,fields={})=>{
  const query=new URLSearchParams({action});
  for(const [name,value] of Object.entries(fields)){
   if(Array.isArray(value))for(const item of value)query.append(name+'[]',String(item));
   else query.set(name,String(value));
  }
  return transport.json(origin+'/api-v2.php?'+query);
 };
 const text=v=>String(v&&typeof v==='object'?v.russianName||v.name||v.fullName||'':v??'').trim();
 const legs=values=>values.map(v=>({label:text(v.number)+' · '+text(v.departure.port.shortName??v.departure.port.id)+' → '+text(v.arrival.port.shortName??v.arrival.port.id)+' · '+text(v.departure.date)}));
 async function handle(action,body,method){
  if(!String(action).startsWith('tv_'))return undefined;
  calls.push({action,method,body:plain(body)});
  if(action==='tv_token'){assert.equal(method,'GET');return {ok:true,csrf,provider:'tourvisor'};}
  assert.equal(method,'POST');assert.equal(body.provider,'tourvisor');assert.equal(body.csrf,csrf);assert.match(body.request_id,/^[a-f0-9]{32}$/);
  const shape=['action','provider','request_id','csrf',...(action==='tv_search'?['params']:['generation','search_ref']),...(['tv_tour','tv_flights','tv_select'].includes(action)?['offer_ref']:[]),...(action==='tv_select'?['choice_ref']:[])];
  assert.deepEqual(Object.keys(body).sort(),shape.sort(),'private TV exact interface');
  if(action!=='tv_search'){assert.equal(body.generation,generation);assert.equal(body.search_ref,search_ref);}
  let data=null,extra={};
  if(action==='tv_search'){params=plain(body.params);data=await native('search_start',params);}
  else if(action==='tv_status')data=await native('search_status');
  else if(action==='tv_continue')data=await native('search_continue');
  else if(action==='tv_results'){
   data=await native('search_results',{limit:1000});
   if(minimum)data=data.map(h=>({...h,tours:h.tours.map(t=>({...t,price:90000,operator:{name:'FUN&SUN'}}))}));
   extra.offers=data.flatMap(h=>h.tours.map(t=>{const ref='tourvisor:'+digest('tourvisor:tour:'+t.id);members.set(ref,{tourId:t.id,hotelId:Number(h.id)});return {offer_ref:ref,local_hotel_id:Number(h.id)};}));
  }else{
   const member=members.get(body.offer_ref);assert(member,'only a returned offer is retained');
   if(action==='tv_tour'){
    data={...await native('tour',{tourId:member.tourId}),departure:'Москва'};
    if(minimum)data={...data,price:90000,operator:{name:'FUN&SUN'}};
    checked.set(body.offer_ref,{tour:plain(data),expiresAt:Math.floor(Date.now()/1000)+600});extra={selector:pin(body.offer_ref,'manager-deferred'),record_sha256:'a'.repeat(64)};
   }else if(action==='tv_flights'){
    data=emptyFlights?[]:await native('flights',{tourId:member.tourId});extra.choices=data.map((value,index)=>({index,choice_ref:'tourvisor_pair:'+digest(JSON.stringify(value))}));
    pairs.set(body.offer_ref,new Map(extra.choices.map(p=>[p.choice_ref,plain(data[p.index])])));
   }else if(action==='tv_select'){
    assert(checked.has(body.offer_ref));assert(body.choice_ref==='manager-deferred'||pairs.get(body.offer_ref)?.has(body.choice_ref));extra={selector:pin(body.offer_ref,body.choice_ref),record_sha256:'b'.repeat(64)};
   }else throw Error('Unexpected TV action '+action);
  }
  return {ok:true,data:{provider:'tourvisor',generation,search_ref,data,...extra}};
 }
 function freeze(fields){
  const {offer_ref,choice_ref}=fields,member=members.get(offer_ref),fact=checked.get(offer_ref);assert(member&&fact);
  assert.deepEqual(fields,pin(offer_ref,choice_ref));assert(calls.some(c=>c.action==='tv_select'&&c.body.offer_ref===offer_ref&&c.body.choice_ref===choice_ref));
  const key=offer_ref+'|'+choice_ref;if(observations.has(key))return observations.get(key);
  const tour=fact.tour,pair=choice_ref==='manager-deferred'?null:pairs.get(offer_ref)?.get(choice_ref);if(choice_ref!=='manager-deferred')assert(pair);
  const price=pair?.price??tour.price,amount=String(price&&typeof price==='object'?price.value:price);
  const observation={schema:1,kind:'search3_browser_observation',capturedAt:Date.now(),source:'tourvisor',hotel:{uiId:member.hotelId,namespace:'search3-ui',name:profile.name,resort:'Белек'},
   trip:{origin:text(tour.departure),countryUiId:String(params.countryId),departure:tour.date,nights:tour.nights,stayEnd:null,stayEndBasis:'unknown',adults:params.adults,childAges:plain(params.childs)},
   stay:{room:text(tour.roomType),meal:text(tour.meal),placement:text(tour.placement),operator:text(tour.operator)},
   flights:{state:pair?'selected':'manager-deferred',outward:pair?legs(pair.forward):[],inward:pair?legs(pair.backward):[]},
   price:{amount,currency:'RUB',state:'checked',basis:pair?'selected-pair':'shown-offer',description:'Цена Tourvisor за всю группу; окончательный расчёт не подтверждён.',expiresAt:fact.expiresAt,finalPriceVerified:false,authority:'browser-observation-only'}};
  const result={operation_id:digest(key).slice(0,32),state:'prepared',observation};observations.set(key,result);return result;
 }
 return {calls,handle,freeze};
}

async function tourvisorJourney({browser,origin,base,output}){
 const records=[],key='tourvisor%3Avisual-tv-101';
 for(const width of [430,1280])for(const scenario of ['', 'expiry-', 'empty-']){
  const expireOnContact=scenario==='expiry-',emptyFlights=scenario==='empty-';
  const height=width===1280?720:expireOnContact?932:900,transport=fixture(),tv=privateTVFixture(transport,origin,{minimum:true,emptyFlights}),calls=[],errors=[],forbidden=[],navigations=[],shots=[];
  const touch=expireOnContact&&width===430;
  const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,deviceScaleFactor:touch?3:1}),page=await context.newPage();
  if(expireOnContact)await page.clock.install();
  page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  const csrf='a'.repeat(64),links={telegram:'https://t.me/Any_tour_bot?start=tv_fixture_only',max:'https://max.ru/id9704048781_bot?start=tv_fixture_only'};
  let releaseCreate,startedCreate,priceDeadline;const createGate=new Promise(resolve=>releaseCreate=resolve),creating=new Promise(resolve=>startedCreate=resolve);
  const ready=()=>page.waitForFunction(()=>{const buttons=[...document.querySelectorAll('[data-action="messenger-open"]')];return buttons.length===2&&buttons.every(b=>!b.disabled);});
  const amount=()=>page.locator('#modal-footer .footer-total>strong').textContent(),row=()=>page.locator('.room-offer-choice[data-offer-key="'+key+'"]');
  const capture=async(stage,methods=false)=>{
   const geometry=await page.locator('#modal').evaluate(el=>{
    const box=n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,height:r.height};},body=el.querySelector('#modal-body'),footer=el.querySelector('#modal-footer');
    return {overflow:el.scrollWidth>el.clientWidth+1||body.scrollWidth>body.clientWidth+1||document.documentElement.scrollWidth>innerWidth,body:box(body),footer:box(footer),buttons:[...el.querySelectorAll('#messenger-methods button:not([hidden])')].map(box)};
   });
   assert.equal(geometry.overflow,false,stage+' fits the viewport');assert(geometry.footer.height===0&&['rooms','returned-offers'].includes(stage)||geometry.footer.bottom<=height+1&&geometry.body.bottom<=geometry.footer.y+1,stage+' footer leaves the content available');
   if(methods)for(const b of geometry.buttons){assert(b.height>=44);assert(b.x>=geometry.body.x-1&&b.right<=geometry.body.right+1);assert(b.y>=geometry.body.y-1&&b.bottom<=geometry.body.bottom+1,stage+' methods are visible');}
   const file=`tv-${scenario}${stage}-${width}x${height}.png`;await page.screenshot({path:path.join(output,file)});shots.push({stage,file,geometry});
  };
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const req=route.request(),url=new URL(req.url()),body=req.postData()?JSON.parse(req.postData()):{},action=url.searchParams.get('action')||body.action;
    try{
     if(Object.values(links).includes(url.href)&&req.isNavigationRequest()){navigations.push(url.href);await route.fulfill({contentType:'text/html',body:'<!doctype html><h1>Fictional TV navigation intercepted</h1>'});return;}
     assert.equal(url.origin,origin,'external HTTP is forbidden');
     if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
     if(url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
     assert(!(url.pathname==='/api-v2.php'&&/^search_|^(?:tour|flights)$/.test(action)),'actual TV default cannot use root search/quote/flights');
     const tvReply=await tv.handle(action,body,req.method());if(tvReply!==undefined){await route.fulfill({contentType:'application/json',body:JSON.stringify(tvReply)});return;}
     let value;
     if(String(action).startsWith('handoff_')){
      calls.push({action,body:plain(body)});
      if(action==='handoff_token'){assert.equal(req.method(),'GET');value={ok:true,csrf};}
      else{
       assert.equal(req.method(),'POST');assert.equal(body.csrf,csrf);
       if(action==='handoff_freeze'){
        const {action:_,csrf:__,...pins}=body,prepared=tv.freeze(pins);
        priceDeadline=prepared.observation.price.expiresAt;value={ok:true,data:prepared};
       }
       else{assert.equal(action,'handoff_create');assert.deepEqual(Object.keys(body).sort(),['action','csrf','operation_id']);startedCreate();await createGate;value={ok:true,data:{operation_id:body.operation_id,state:'ready',links}};}
      }
     }else value=await transport.json(req.url(),{body:req.postData()});
     await route.fulfill({contentType:'application/json',body:JSON.stringify(value)});
    }catch(error){forbidden.push(error.message);await route.abort();}
   });
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,adults:3,ages:'12,0'}));
   // This family fixture keeps the independent ANEX source partial. Its honest
   // compact completion notice is visible; it is not a still-running TV search.
   await page.locator('.search-submit:not(:disabled)').click();await page.waitForFunction(()=>document.querySelector('.hotel-card')&&(document.querySelector('#search-status').hidden||document.querySelector('#search-status').classList.contains('search-status-compact')));
   assert.equal(await page.evaluate(()=>window.V2_CONFIG.search3TVSessionEnabled),true,'unmodified real default');
   const card=page.locator('.hotel-card .hotel-price [data-key="'+key+'"]');await card.click();await row().waitFor({state:'visible'});await capture('rooms');
   assert.equal(tv.calls.some(c=>c.action==='tv_tour'||c.action==='tv_flights'),false,'room entry spends no quote or flights');
   await row().locator('[data-action="select-hotel-offer"]').click();await ready();await capture('manager-methods',true);
   const layout=await page.locator('.application-layout').evaluate(el=>{
    const [recap,contact,more]=el.children;
    const rect=node=>{const {top,bottom,left,right}=node.getBoundingClientRect();return {top,bottom,left,right};};
    return {order:[recap.className,contact.className,more.className],recap:rect(recap),contact:rect(contact),more:rect(more),scroll:el.closest('#modal-body').scrollTop};
   });
   assert.deepEqual(layout.order,['application-recap','application-contact','application-more'],'reading and keyboard order follow the booking flow');
   assert.equal(layout.scroll,0,'the first view starts at the selected tour');
   if(width<=760){
    assert(layout.recap.bottom<=layout.contact.top+1,'the recap precedes the contact methods');
    assert(layout.contact.bottom<=layout.more.top+1,'additional details follow the contact methods');
   }else{
    assert(layout.recap.right<=layout.contact.left+1,'the recap and contact methods share two desktop columns');
    assert(Math.abs(layout.recap.top-layout.contact.top)<=1,'the desktop columns start together');
   }
   assert.equal(await page.locator('#modal-title').textContent(),'Связь по выбранному туру');assert.match((await amount()).replace(/\s/g,''),/90000/);
   assert.match((await page.locator('.application-review-heading small').textContent()).replace(/\s+/g,' '),/12 лет, до года/,'the entered child order stays visible while its canonical request order is compared');
   assert.equal(await page.locator('[name="phone"]').isVisible(),false);assert.equal(await page.locator('[type="submit"][form="prototype-lead-form"]').isVisible(),false);
   // Retained ordinary INT screenshot: full Russian labels must not paint over
   // operator/placement values. Use the same fictional contact journey, no new calls.
   const details=page.locator('.application-more>details.application-review');
   await details.locator(':scope > summary').click();
   const conditionRows=await details.locator('.saved-stay-summary>div').evaluateAll(rows=>rows.map(row=>{
    const dt=row.querySelector('dt'),dd=row.querySelector('dd'),range=document.createRange();range.selectNodeContents(dt);
    const text=range.getBoundingClientRect(),label=dt.getBoundingClientRect(),value=dd.getBoundingClientRect();
    return {label:dt.textContent,textRight:text.right,labelRight:label.right,valueX:value.x,valueY:value.y,labelBottom:label.bottom};
   }));
   assert(conditionRows.some(row=>row.label==='Туроператор'),'expanded exact operator fact is covered');
   for(const row of conditionRows){
    assert(row.textRight<=row.labelRight+1,'full condition label wraps inside its own column: '+row.label);
    assert(row.valueY>=row.labelBottom-1||row.textRight+6<=row.valueX,'condition label/value remain separated: '+row.label);
   }
   await capture('manager-condition-details',true);
   await details.locator(':scope > summary').click();
   assert.equal(tv.calls.filter(c=>c.action==='tv_tour').length,1);assert.equal(tv.calls.some(c=>c.action==='tv_flights'),false);
   const first=calls.find(c=>c.action==='handoff_freeze').body;assert.equal(first.choice_ref,'manager-deferred');assert.equal(first.local_hotel_id,101);
   assert.equal(calls.some(c=>c.action==='handoff_create'),false,'contact entry never CREATEs');
   if(emptyFlights){
    // A successful but empty inventory is distinct from a failed TV request.
    const originalAmount=await amount();
    await page.locator('[data-action="contact-flights"]').click();
    await page.locator('.application-flight-overview').getByText(/Оператор пока не передал рейсы/).waitFor();
    await ready();
    assert.equal(await amount(),originalAmount);
    assert.equal(await page.locator('[data-action="contact-flights"]').count(),0);
    assert.equal(tv.calls.filter(c=>c.action==='tv_flights').length,1);
    assert.equal(tv.calls.filter(c=>c.action==='tv_tour').length,1);
    assert.equal(calls.some(c=>c.action==='handoff_create'),false);
    assert.deepEqual(calls.filter(c=>c.action==='handoff_freeze').at(-1).body,first);
    await capture('deferred-contact');
    releaseCreate();
    await Promise.all([page.waitForURL(links.telegram),page.locator('[data-action="messenger-open"][data-platform="telegram"]').click()]);
    assert.deepEqual(navigations,[links.telegram]);assert.equal(calls.filter(c=>c.action==='handoff_create').length,1);
    assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
    records.push({provider:'tourvisor',scenario:'empty-flights',width,height,flightCalls:1,createCalls:1,externalNavigationIntercepted:1,shots});
    continue;
   }
   await page.locator('[data-action="messenger-phone"]').click();await page.locator('[name="phone"]').fill('70000001234');await page.locator('[name="comment"]').fill('Fictional TV family draft');await page.locator('[name="consent"]').click();
   const phone=await page.locator('[name="phone"]').elementHandle();await capture('manager-phone');await page.locator('[data-action="messenger-other"]').click();await capture('methods-return',true);
   await page.locator('[data-action="messenger-phone"]').click();assert.equal(await page.evaluate(el=>el===document.querySelector('[name="phone"]'),phone),true);assert.equal(await page.locator('[name="consent"]').isChecked(),true);
   await page.locator('#modal-back').click();await row().waitFor({state:'visible'});assert.equal(await row().getAttribute('aria-current'),'true');
   await row().locator('[data-action="hotel-flights"]').click();await row().locator('[name="flight-pair"][value="1"]').waitFor();
   assert.equal(await row().locator('[name="flight-pair"]:checked').count(),0,'optional flights never choose pair zero implicitly');
   await row().locator('[name="flight-pair"][value="1"]').click();await capture('pair-rooms');await page.locator('#hotel-detail-offers').click();await ready();
   await capture('pair-methods',true);assert.match((await amount()).replace(/\s/g,''),/133500/);
   const pairFreeze=calls.filter(c=>c.action==='handoff_freeze').at(-1).body;assert.match(pairFreeze.choice_ref,/^tourvisor_pair:[a-f0-9]{64}$/);assert.equal(pairFreeze.offer_ref,first.offer_ref);assert.equal(pairFreeze.generation,first.generation);
   if(expireOnContact){
    const search=page.url(),before={tv:plain(tv.calls),requests:plain(transport.calls),handoff:plain(calls)};
    const remaining=priceDeadline*1000-await page.evaluate(()=>Date.now());
    assert(remaining>0,'the retained TV price is usable before its recorded expiry');
    assert.equal(await page.locator('.application-price-breakdown').isVisible(),true);
    await page.clock.fastForward(remaining+10);
    await page.locator('#modal[data-quote-expired="1"]').waitFor({state:'visible'});
    assert.equal(await page.locator('[data-action="messenger-open"]:disabled').count(),2);
    assert.equal(await page.locator('#messenger-status').textContent(),'Срок проверки цены истёк. Вернитесь к вариантам тура.');
    assert.equal(await amount(),'Требует проверки');
    assert.equal(await page.locator('.application-price-breakdown').isVisible(),false);
    assert.equal(await page.locator('[data-action="contact-flights"]').isDisabled(),true);
    assert.equal(await page.locator('[data-action="messenger-phone"]').isVisible(),false);
    const recovery=page.locator('#modal-footer [data-action="all-offers"]');
    assert.equal(await recovery.textContent(),'К вариантам тура');
    assert(await recovery.evaluate(button=>{const box=button.getBoundingClientRect();return box.top>=0&&box.bottom<=innerHeight+1&&box.right<=innerWidth+1;}));
    await capture('price-expired');
    if(touch)await recovery.tap();else await recovery.click();
    await page.locator('#all-offers-list [data-key="'+key+'"]').waitFor({state:'visible'});
    await capture('returned-offers');
    assert.deepEqual(plain({tv:tv.calls,requests:transport.calls,handoff:calls}),before,'expiry and recovery are passive');
    const previous=page.locator('#all-offers-list [data-key="'+key+'"]');
    assert.match(await previous.getAttribute('aria-label'),/Требует проверки/);
    await previous.click();
    const renew=page.locator('#modal-footer [data-action="refresh-expired-tour"]');
    await renew.waitFor();assert.equal(await amount(),'Требует проверки');
    assert.equal(await page.locator('[data-action="confirm-tour"]').count(),0,'expired selection cannot reopen a dead contact');
    await capture('expired-details');
    await page.locator('#modal .modal-header [data-action="close-modal"]').click();
    const selection=page.locator('.current-card-selection');
    assert.equal(await selection.locator('.card-selection-price strong').textContent(),'Требует проверки');
    await selection.locator('[data-card-selection]').click();await renew.waitFor();
    assert.deepEqual(plain({tv:tv.calls,requests:transport.calls,handoff:calls}),before,'reopening never refreshes or resubmits an expired quote');
    assert.equal(page.url(),search);assert.deepEqual(navigations,[]);assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
    records.push({provider:'tourvisor',scenario:'expired-contact',width,height,touch,priceDeadline,amountBefore:'133500.5',enabledBefore:2,enabledAfter:0,searchPreserved:true,createCalls:0,shots});
    continue;
   }
   await page.locator('[data-action="messenger-phone"]').click();assert.equal(await page.locator('[name="phone"]').inputValue(),'70000001234');assert.equal(await page.locator('[name="comment"]').inputValue(),'Fictional TV family draft');assert.equal(await page.locator('[name="consent"]').isChecked(),false,'changed exact pair resets consent');
   await page.locator('[data-action="messenger-other"]').click();await page.locator('[data-action="messenger-open"][data-platform="telegram"]').click();await waitFor(creating,'TV explicit CREATE');
   await page.locator('[data-action="messenger-phone"]').click();await page.locator('[data-action="messenger-other"]').click();releaseCreate();await ready();
   assert.deepEqual(navigations,[],'late CREATE cannot navigate after a changed method intent');await capture('pending-return',true);
   await page.locator('#modal-back').click();await row().waitFor({state:'visible'});await page.locator('#hotel-detail-offers').click();await ready();
   await page.locator('[data-action="messenger-phone"]').click();assert.equal(await page.locator('[name="phone"]').inputValue(),'70000001234');await page.locator('[data-action="messenger-other"]').click();await capture('pair-reopen',true);
   assert.equal(tv.calls.filter(c=>c.action==='tv_token').length,1);assert.equal(tv.calls.filter(c=>c.action==='tv_tour').length,1);assert.equal(tv.calls.filter(c=>c.action==='tv_flights').length,1);assert.equal(tv.calls.filter(c=>c.action==='tv_select').length,2,'only manager and the exact chosen pair');
   assert.equal(calls.filter(c=>c.action==='handoff_create').length,1);assert.equal(tv.calls[0].action,'tv_token');assert.deepEqual(tv.calls.find(c=>c.action==='tv_search').body.params.childs,[0,12]);
   await Promise.all([page.waitForURL(links.max),page.locator('[data-action="messenger-open"][data-platform="max"]').click()]);assert.deepEqual(navigations,[links.max]);
   assert.equal(calls.filter(c=>c.action==='handoff_create').length,1);assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   records.push({provider:'tourvisor',width,height,party:{adults:3,enteredChildAges:[12,0],requestChildAges:[0,12]},managerAmount:'90000',pairAmount:'133500.5',managerSelector:first,pairSelector:pairFreeze,actions:tv.calls.map(c=>c.action),rootTVSearchQuoteHTTP:0,quoteCalls:1,flightCalls:1,selectCalls:2,createCalls:1,draftRetained:true,consentResetOnPair:true,lateNavigationCancelled:true,externalNavigationIntercepted:1,shots});
  }catch(error){await page.screenshot({path:path.join(output,`tv-${scenario}failure-${width}.png`)}).catch(()=>{});fs.writeFileSync(path.join(output,`tv-${scenario}failure-${width}.json`),JSON.stringify({message:error.message,errors,forbidden,calls,tv:tv.calls,shots},null,2));throw error;}
  finally{releaseCreate();await context.close();}
 }
 return records;
}

// The same actual owner, one delayed fictional freeze. Fresh contact bindings
// share its pending preparation and retain the eventual terminal failure.
async function tourvisorFailedPreparationJourney({browser,origin,base,output}){
 const records=[],key='tourvisor%3Avisual-tv-101';
 for(const width of [430,1280]){
  const height=width===1280?720:900,transport=fixture(),tv=privateTVFixture(transport,origin,{minimum:true}),calls=[],errors=[],forbidden=[],shots=[];
  const context=await browser.newContext({viewport:{width,height}}),page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  const csrf='a'.repeat(64),row=()=>page.locator('.room-offer-choice[data-offer-key="'+key+'"]');
  let releaseFreeze,markFreeze;
  const freezePending=new Promise(resolve=>{releaseFreeze=resolve;}),freezeArrived=new Promise(resolve=>{markFreeze=resolve;});
  const failed=()=>page.waitForFunction(()=>document.querySelector('#messenger-status')?.textContent.includes('Не удалось подготовить выбранный тур для передачи.'));
  const capture=async(stage,methods=false)=>{
   const geometry=await page.locator('#modal').evaluate(el=>{
    const box=n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,height:r.height};},body=el.querySelector('#modal-body'),footer=el.querySelector('#modal-footer');
    return {overflow:el.scrollWidth>el.clientWidth+1||body.scrollWidth>body.clientWidth+1||document.documentElement.scrollWidth>innerWidth,body:box(body),footer:box(footer),status:box(el.querySelector('#messenger-status')),buttons:[...el.querySelectorAll('#messenger-methods .messenger-methods button')].filter(n=>n.getClientRects().length).map(box)};
   });
   assert.equal(geometry.overflow,false,stage+' fits the viewport');assert(geometry.footer.bottom<=height+1&&geometry.body.bottom<=geometry.footer.y+1,stage+' footer leaves content available');
   if(methods){
    assert.equal(geometry.buttons.length,stage.startsWith('failed-')?1:3,stage+' shows only relevant actions');
    for(const b of geometry.buttons){assert(b.height>=44);assert(b.x>=geometry.body.x-1&&b.right<=geometry.body.right+1);assert(b.y>=geometry.body.y-1&&b.bottom<=geometry.body.bottom+1,stage+' methods remain visible');}
    assert(geometry.status.y>=geometry.body.y-1&&geometry.status.bottom<=geometry.body.bottom+1,stage+' complete failure guidance remains visible');
   }
   const file=`tv-${stage}-${width}x${height}.png`;await page.screenshot({path:path.join(output,file)});shots.push({stage,file,geometry});
  };
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const req=route.request(),url=new URL(req.url()),body=req.postData()?JSON.parse(req.postData()):{},action=url.searchParams.get('action')||body.action;
    try{
     assert.equal(url.origin,origin,'no external navigation or HTTP in failed preparation');
     if(url.pathname==='/test-photo.svg'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;}
     if(url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){await route.continue();return;}
     assert(!(url.pathname==='/api-v2.php'&&/^search_|^(?:tour|flights)$/.test(action)),'actual TV entry cannot use root search/quote/flights');
     const tvReply=await tv.handle(action,body,req.method());if(tvReply!==undefined){await route.fulfill({contentType:'application/json',body:JSON.stringify(tvReply)});return;}
     if(String(action).startsWith('handoff_')){
      calls.push({action,method:req.method()});
      if(action==='handoff_token'){assert.equal(req.method(),'GET');await route.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,csrf})});return;}
      assert.equal(action,'handoff_freeze','failed preparation never CREATEs, checks or revokes');assert.equal(req.method(),'POST');assert.equal(body.csrf,csrf);
      const {action:_,csrf:__,...pins}=body;tv.freeze(pins); // Validate the same retained selector without sending it anywhere.
      markFreeze();await freezePending;
      await route.fulfill({status:422,contentType:'application/json',body:JSON.stringify({ok:false,error:'retained_fact_missing',field:'stay.room',owner:'INT',private_detail:'PRIVATE_NOT_FOR_UI'})});return;
     }
     const value=await transport.json(req.url(),{body:req.postData()});await route.fulfill({contentType:'application/json',body:JSON.stringify(value)});
    }catch(error){forbidden.push(error.message);await route.abort();}
   });
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,adults:3,ages:'12,0'}));
   await page.locator('.search-submit:not(:disabled)').click();await page.waitForFunction(()=>document.querySelector('.hotel-card')&&(document.querySelector('#search-status').hidden||document.querySelector('#search-status').classList.contains('search-status-compact')));
   await page.locator('.hotel-card .hotel-price [data-key="'+key+'"]').click();await row().waitFor({state:'visible'});await row().locator('[data-action="select-hotel-offer"]').click();
   let freezeDeadline;
   try{await Promise.race([freezeArrived,new Promise((resolve,reject)=>{freezeDeadline=setTimeout(()=>reject(Error('preparation request did not arrive')),10000);})]);}finally{clearTimeout(freezeDeadline);}
   assert.match(await page.locator('#messenger-status').textContent(),/Подготавливаем переход/);await capture('pending-methods',true);
   await page.locator('[data-action="messenger-phone"]').click();await page.locator('[name="phone"]').fill('70000001234');await page.locator('[name="comment"]').fill('Fictional failed-preparation draft');await page.locator('[data-action="messenger-other"]').click();
   await page.locator('#modal-back').click();await row().waitFor({state:'visible'});assert.equal(await row().getAttribute('aria-current'),'true');await page.locator('#hotel-detail-offers').click();
   assert.match(await page.locator('#messenger-status').textContent(),/Подготавливаем переход/);await capture('pending-return',true);
   assert.equal(await page.locator('[data-action="messenger-open"]:disabled').count(),2);assert.equal(await page.locator('#messenger-check').isVisible(),false);
   assert.deepEqual(calls.map(c=>c.action),['handoff_token','handoff_freeze'],'Back/reopen shares the pending preparation');
   releaseFreeze();await failed();
   assert.equal(await page.evaluate(()=>window.V2_CONFIG.search3TVSessionEnabled),true,'unmodified real default');
   assert.match((await page.locator('#modal-footer .footer-total>strong').textContent()).replace(/\s/g,''),/90000/);
   const status=await page.locator('#messenger-status').textContent();assert.match(status,/телефону|выбору тура/);assert.doesNotMatch(status,/422|stay\.room|INT|PRIVATE|retained_fact_missing/);
   assert.equal(await page.locator('[data-action="messenger-open"]:disabled').count(),2);assert.equal(await page.locator('#messenger-check').isVisible(),false);
   assert.equal(await page.locator('#messenger-methods>.modal-intro:not(#messenger-status)').isVisible(),false);
   assert.equal(await page.locator('#messenger-methods [data-action="messenger-phone"].primary').innerText(),'Оставить номер');
   assert.equal(await page.locator('[name="phone"]').isVisible(),false);await capture('failed-methods',true);
   await page.locator('[data-action="messenger-phone"]').click();assert.equal(await page.locator('[name="phone"]').inputValue(),'70000001234');assert.equal(await page.locator('[name="comment"]').inputValue(),'Fictional failed-preparation draft');await capture('failed-phone');
   await page.locator('[data-action="messenger-other"]').click();
   await page.locator('#modal-back').click();await row().waitFor({state:'visible'});assert.equal(await row().getAttribute('aria-current'),'true');await page.locator('#hotel-detail-offers').click();await failed();
   assert.equal(await page.locator('[data-action="messenger-open"]:disabled').count(),2);assert.equal(await page.locator('#messenger-check').isVisible(),false);assert.match((await page.locator('#modal-footer .footer-total>strong').textContent()).replace(/\s/g,''),/90000/);await capture('failed-return',true);
   await page.locator('[data-action="messenger-phone"]').click();assert.equal(await page.locator('[name="phone"]').inputValue(),'70000001234');assert.equal(await page.locator('[name="comment"]').inputValue(),'Fictional failed-preparation draft');assert.equal(await page.locator('[name="consent"]').isChecked(),false);
   assert.deepEqual(calls.map(c=>c.action),['handoff_token','handoff_freeze'],'ordinary Back/reopen never repeats failed preparation');
   assert.equal(tv.calls.filter(c=>c.action==='tv_tour').length,1);assert.equal(tv.calls.filter(c=>c.action==='tv_flights').length,0);assert.equal(tv.calls.filter(c=>c.action==='tv_select').length,1);assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   records.push({provider:'tourvisor',scenario:'failed-preparation',width,height,party:{adults:3,enteredChildAges:[12,0],requestChildAges:[0,12]},amount:'90000',failure:{action:'handoff_freeze',stage:'http',code:'retained_fact_missing',httpStatus:422,field:'stay.room',owner:'INT'},message:status,botsDisabled:true,statusCheckHidden:true,pendingPreparationRetained:true,failedPreparationRetained:true,draftRetained:true,quoteCalls:1,flightCalls:0,selectCalls:1,createCalls:0,externalNavigationIntercepted:0,shots});
  }catch(error){await page.screenshot({path:path.join(output,`tv-failed-preparation-error-${width}.png`)}).catch(()=>{});fs.writeFileSync(path.join(output,`tv-failed-preparation-error-${width}.json`),JSON.stringify({message:error.message,errors,forbidden,calls,tv:tv.calls,shots},null,2));throw error;}
  finally{releaseFreeze();await context.close();}
 }
 return records;
}

module.exports=async function messengerJourney({browser,origin,base,evidence}){
 const output=path.join(evidence,'messenger-entry');fs.mkdirSync(output,{recursive:true});
 const assetRoot=path.resolve(process.env.SEARCH3_VISUAL_ASSET_ROOT||path.join(__dirname,'../v2'));
 const files=['visual-search/app.js','visual-search/styles.css','visual-search/index.php','prototype-search/config.js','prototype-search/data.js','prototype-search/messenger-context-v1.js','prototype-search/messenger-flow-v1.js'];
 const hashes=Object.fromEntries(files.map(file=>[file,hash(path.join(assetRoot,file))]));
 const records=[];
 for(const width of [430,1280])for(const scenario of ['', 'expiry-', 'budget-over-', 'budget-equal-', 'budget-within-']){
  const expireOnContact=scenario==='expiry-';
  const budget={'budget-over-':130000,'budget-equal-':143071,'budget-within-':160000}[scenario];
  const budgetCase=budget!==undefined,expiryBudget=160000;
  const height=width===1280?720:932,transport=fixture(),tv=privateTVFixture(transport,origin),calls=[],errors=[],forbidden=[],navigations=[],shots=[];
  transport.state.anexPackageChoiceCount=1;transport.state.repricingEnabled=true;
  const context=await browser.newContext({viewport:{width,height},hasTouch:width===430,isMobile:width===430,deviceScaleFactor:width===430?3:1}),page=await context.newPage();page.setDefaultTimeout(10000);
  if(expireOnContact)await page.clock.install();
  page.on('pageerror',error=>errors.push(error.message));
  const csrf='a'.repeat(64),operation='f'.repeat(32),links={telegram:'https://t.me/Any_tour_bot?start=search3_fixture_only',max:'https://max.ru/id9704048781_bot?start=search3_fixture_only'};
  let selected,selector,releaseCreate,createStarted,observation;
  const createGate=new Promise(resolve=>releaseCreate=resolve),creating=new Promise(resolve=>createStarted=resolve);
  const capture=async(stage,{methods=false}={})=>{
   const geometry=await page.locator('#modal').evaluate(modal=>{
    const rect=element=>{const r=element.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
    const body=modal.querySelector('#modal-body'),footer=modal.querySelector('#modal-footer');
    return {dialog:rect(modal),body:rect(body),footer:rect(footer),heading:modal.querySelector('#messenger-methods>h3')?rect(modal.querySelector('#messenger-methods>h3')):null,dialogOverflow:modal.scrollWidth>modal.clientWidth+1,bodyOverflow:body.scrollWidth>body.clientWidth+1,pageOverflow:document.documentElement.scrollWidth>innerWidth,buttons:[...modal.querySelectorAll('#messenger-methods .messenger-methods button')].map(rect),bodyScroll:body.scrollTop,viewport:innerHeight};
   });
   const filename=`${scenario}${stage}-${width}x${height}.png`;await page.screenshot({path:path.join(output,filename)});shots.push({stage,file:filename,geometry});
   assert.equal(geometry.dialogOverflow,false,stage+' dialog overflow');assert.equal(geometry.bodyOverflow,false,stage+' body overflow');assert.equal(geometry.pageOverflow,false,stage+' page overflow');
   assert(geometry.footer.bottom<=height+1&&geometry.body.bottom<=geometry.footer.y+1,stage+' footer does not cover the body');
   if(methods){
    assert.equal(geometry.buttons.length,3,stage+' offers Telegram, MAX and phone');
    assert(geometry.heading.height>0&&geometry.heading.y>=geometry.body.y-1&&geometry.heading.bottom<=geometry.body.bottom+1,stage+' shows the complete choice heading');
    assert.equal(geometry.bodyScroll,0,stage+' starts at the top of the choice');
   }
   if(methods)for(const button of geometry.buttons){
    assert(button.height>=44,stage+' each method has a44px target');
    assert(button.x>=geometry.body.x-1&&button.right<=geometry.body.right+1,stage+' method fits horizontally');
    assert(button.y>=geometry.body.y-1&&button.bottom<=Math.min(geometry.body.bottom,geometry.footer.y)+1,stage+' methods are visible without searching through the review');
   }
   return geometry;
  };
  try{
   await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),origin);if(logoResponse){await route.fulfill(logoResponse);return;}
    const request=route.request(),url=new URL(request.url());
    try{
     // Never continue a request to a real bot, supplier or other external host.
     if(Object.values(links).includes(url.href)&&request.isNavigationRequest()){
      navigations.push(url.href);await route.fulfill({contentType:'text/html',body:'<!doctype html><title>Fictional bot destination</title><h1>Fictional navigation intercepted</h1>'});return;
     }
     assert.equal(url.origin,origin,'external HTTP is forbidden: '+url.origin);
     if(url.pathname==='/test-photo.svg'){
      await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect fill="#bacad5" width="700" height="500"/></svg>'});return;
     }
     if(url.pathname.startsWith(base)&&!url.pathname.includes('/data/')){
      await route.continue();return;
     }
     const body=request.postData()?JSON.parse(request.postData()):{},action=url.searchParams.get('action')||body.action;
     const tvReply=await tv.handle(action,body,request.method());
     if(tvReply!==undefined){await route.fulfill({contentType:'application/json',body:JSON.stringify(tvReply)});return;}
     assert(!(url.pathname==='/api-v2.php'&&/^search_|^(?:tour|flights)$/.test(action)),'actual new entry never sends root TV search/quote HTTP');
     if(String(action).startsWith('handoff_')){
      assert(url.pathname.endsWith('/api-anex-search3-preview.php'));calls.push({action,method:request.method(),fields:plain(body)});
      if(action==='handoff_token'){
       assert.equal(request.method(),'GET');await route.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,csrf})});return;
      }
      assert.equal(request.method(),'POST');assert.equal(body.csrf,csrf);
      if(action==='handoff_freeze'){
       assert(selected,'a real fictional pair quote precedes contact preparation');
       const quoted=transport.calls.find(call=>call.action==='quote_calculate').body;
       selector={generation:quoted.generation,search_ref:quoted.search_ref,offer_ref:quoted.offer_ref,local_hotel_id:quoted.local_hotel_id,choice_ref:quoted.choice_ref};
       assert.deepEqual(body,{action,...selector,csrf},'only exact retained identity pins enter the dispatcher');
       // One retained fictional server observation per operation, never a DOM snapshot.
       assert.notEqual(selector.local_hotel_id,profile.id,'provider and AnyTour IDs are distinct in this fixture');
       observation=observation||{schema:1,kind:'search3_browser_observation',capturedAt:Date.now(),source:'anex',hotel:{uiId:selector.local_hotel_id,namespace:'search3-ui',name:profile.name,resort:'Белек'},
        trip:{origin:'Москва',departure:day,nights:7,stayEnd:back,stayEndBasis:'shown-stay-end',adults:2,childAges:[]},stay:{room:'ANEX CONCRETE',meal:'AI',placement:'',operator:''},
        flights:{state:'selected',outward:[selected.choice.legs[0]],inward:[selected.choice.legs[1]]},
        price:{amount:selected.price.amount,currency:'RUB',state:'checked',basis:'selected-pair',description:'Цена с выбранными рейсами',expiresAt:selected.expires_at,finalPriceVerified:false,authority:'browser-observation-only'}};
       await route.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,data:{operation_id:operation,state:'prepared',observation}})});return;
      }
      assert.equal(action,'handoff_create','this successful journey has no automatic status/revoke/retry');
      assert.deepEqual(body,{action,operation_id:operation,csrf});createStarted();await createGate;
      await route.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,data:{operation_id:operation,state:'ready',links}})});return;
     }
     const result=await transport.json(request.url(),{body:request.postData()});
     const headers={};
     if(action==='quote_calculate'){
      const responseTime=new Date(Date.now()+30000);
      headers.date=responseTime.toUTCString();
      result.data.verified_at=Math.floor(responseTime.getTime()/1000);
      result.data.price.amount='143071';selected=plain(result.data);
     }
     await route.fulfill({status:result.ok===false?502:200,headers,contentType:'application/json',body:JSON.stringify(result)});
    }catch(error){forbidden.push(error.message);await route.abort();}
   });
   await page.goto(origin+base+'visual-search/?'+new URLSearchParams({...trip,ages:'',...(expireOnContact?{max:String(expiryBudget)}:{})}));
   await page.waitForFunction(()=>!!window.V2_CONFIG);assert.equal(await page.evaluate(()=>window.V2_CONFIG.search3MessengerEnabled),true,'actual NEXT entry enables the flag without a test override');
   assert.equal(await page.evaluate(()=>window.V2_CONFIG.search3TVSessionEnabled),true,'actual NEXT entry enables the private TV session');
   await page.locator('.search-submit:not(:disabled)').waitFor();
   if(budgetCase){
    await page.locator('#quick-budget').click();
    await page.locator('#budget-max').fill(String(budget));
    await page.locator('[data-action="apply-budget"]').click();
    assert((await page.locator('#quick-budget').textContent()).replace(/\s/gu,'').includes(String(budget)));
   }
   const capturePage=async stage=>{const file=`${scenario}${stage}-${width}x${height}.png`;await page.screenshot({path:path.join(output,file)});shots.push({stage,file});};
   await capturePage('anex-search-form');await page.locator('.search-submit').click();
   await page.waitForFunction(()=>document.querySelector('.hotel-card')&&document.querySelector('#search-status').hidden);
   await capturePage('anex-search-results');
   await page.locator('[data-action="all-offers"][data-id="501"]').first().click();
   await page.locator('#modal-body [data-action="offer"][data-key^="anex%3A"]').click();await page.locator('[data-action="refresh-hotel"]').click();
   await page.waitForFunction(()=>document.querySelector('#modal-body').textContent.includes('ANEX CONCRETE'));
   await page.locator('[data-action="select-anex-tour"]').click();
   assert.equal(await page.locator('[data-action="anex-application-preview"]').textContent(),'Продолжить');
   assert.match(await page.locator('.selection-steps li').last().textContent(),/Связь/);
   const verifyBudgetWarning=async price=>{
    assert.equal(new URL(page.url()).searchParams.get('max'),expireOnContact?String(expiryBudget):budgetCase?String(budget):null);
    const warning=page.locator('#modal .anex-budget-warning');
    if(budget===130000){
     assert.equal(await warning.count(),1);
     assert.equal(await price.locator('.anex-budget-warning').isVisible(),true);
     assert.match((await warning.textContent()).replace(/\s/gu,''),/На13071₽вышевашегобюджета\(до130000₽\)/);
    }else assert.equal(await warning.count(),0);
   };
   await verifyBudgetWarning(page.locator('#modal-body .quote-price-change').first());
   await capture('verified');
   await page.locator('[data-action="anex-application-preview"]').click();
   const waitForMessengers=()=>page.waitForFunction(()=>{
    const buttons=[...document.querySelectorAll('#messenger-methods [data-action="messenger-open"]')];
    return buttons.length===2&&buttons.every(button=>!button.disabled);
   });
   await waitForMessengers();
   assert.equal(await page.locator('#modal-title').textContent(),'Связь по выбранному туру');
   const price=page.locator('#modal-footer .anex-application-price');
   const checkPrice=async()=>{
    assert.equal(await price.locator(':scope > span').textContent(),'Итого за всех');
    assert.match((await price.locator(':scope > strong').textContent()).replace(/\s/g,''),/143071₽/);
    assert.match((await price.locator('.anex-application-listing').textContent()).replace(/\s/g,''),/Ценавпоиске121000₽/);
    assert.equal(await price.locator('.footer-price-status').textContent(),'ANEX подтвердил цену с перелётом.');
   };
   await checkPrice();
   assert.match(await page.locator('.selection-steps li').last().textContent(),/Связь/);
   assert.equal(await page.locator('[name="phone"]').isVisible(),false);assert.equal(await page.locator('[type="submit"][form="prototype-lead-form"]').isVisible(),false);
   assert.deepEqual(calls.map(call=>call.action),['handoff_token','handoff_freeze']);assert.deepEqual(navigations,[]);
   await verifyBudgetWarning(price);
   await capture('choices',{methods:true});
   if(budgetCase){
    const requests=transport.calls.map(call=>call.action);
    assert.equal(requests.filter(action=>action==='search').length,1);
    assert.equal(requests.filter(action=>action==='quote_calculate').length,1);
    assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
    records.push({provider:'anex',scenario:scenario.slice(0,-1),width,height,budget,listing:121000,confirmed:143071,visibleWarning:budget===130000,createCalls:0,requests,shots});
    continue;
   }
    if(expireOnContact){
     const requests=()=>transport.calls.filter(call=>['search','quote_start','quote_calculate'].includes(call.action)).map(call=>call.action);
     const before=requests(),search=new URL(page.url()).search,remaining=selected.expires_at*1000-await page.evaluate(()=>Date.now());
     assert(remaining>0,'the quote is current while the contact screen is open');
     await page.clock.fastForward(remaining+1);
     await page.locator('#provider-price-expiry').waitFor({state:'attached'});
     assert.equal(await page.locator('[data-action="messenger-open"]:disabled').count(),2);
     assert.equal(await page.locator('#messenger-status').textContent(),'Срок подтверждения цены истёк. Вернитесь к вариантам тура.');
     const back=page.locator('#modal-footer [data-action="all-offers"]');
     assert.equal(await back.isVisible(),true);assert.equal(await back.textContent(),'К вариантам тура');
     assert.deepEqual(calls.map(call=>call.action),['handoff_token','handoff_freeze']);
     assert.deepEqual(navigations,[]);await capture('expired',{methods:true});
     await back.click();
     await page.locator('#modal-body [data-key^="anex%3A"]').first().waitFor({state:'visible'});
     assert.deepEqual(requests(),before,'return does not repeat search or price calculation');
     assert.equal(new URL(page.url()).search,search,'return preserves the active search conditions');
     assert.deepEqual(calls.map(call=>call.action),['handoff_token','handoff_freeze']);
     assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
     await capturePage('returned-offers');
     const sameRoom=page.locator('#modal-body article.offer[data-offer-key]').filter({hasText:/\bANEX CONCRETE\b/i});
     const reopen=sameRoom.locator('[data-action="offer"][data-key^="anex%3A"]');
     await reopen.waitFor({state:'visible'});
     await reopen.click();
     assert.equal(await page.locator('#modal-title').textContent(),'Срок действия цены истёк');
     const expiredFooter=page.locator('#modal-footer');
     assert.deepEqual(await expiredFooter.locator('button:visible').allTextContents(),['К вариантам тура','Обновить поиск']);
     for(const button of await expiredFooter.getByRole('button').all()){
      const bounds=await button.boundingBox();
      assert(bounds&&bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=width+1&&bounds.y+bounds.height<=height+1,'both recovery actions fit the first screen');
     }
     const summary=await page.locator('.expired-package .saved-stay-summary dt').allTextContents();
     assert.deepEqual(summary.slice(-4),['Отдых','Туристы','Питание','Бюджет']);
     assert.equal(summary.length,6);
     assert.match((await page.locator('.expired-package .saved-stay-summary dd').last().textContent()).replace(/\s/gu,''),/До160000₽/);
     assert.equal(await page.locator('[name="anex-package-choice"],[data-action="anex-package-calculate"],[data-action="anex-application-preview"]').count(),0);
     assert.deepEqual(requests(),before,'reopening neither searches again nor requests a new quote');
     assert.equal(new URL(page.url()).search,search,'reopening preserves the active search conditions');
     await capture('reopened-expired-offer');
     await expiredFooter.getByRole('button',{name:'К вариантам тура'}).click();
     await reopen.waitFor({state:'visible'});
     assert.match(await page.locator('#all-offers-list').innerText(),/Срок действия цены истёк/);
     assert.deepEqual(requests(),before,'the hotel options are retained even with a sole expired offer');
     assert.equal(new URL(page.url()).search,search);
     const afterReturn=requests();
     await capturePage('returned-after-reopen');
     await reopen.click();
     const searchBody=transport.calls.find(call=>call.action==='search').body;
     await expiredFooter.getByRole('button',{name:'Обновить поиск'}).click();
     await page.waitForFunction(()=>!document.querySelector('#modal').open&&document.querySelector('.hotel-card')&&document.querySelector('#search-status').hidden);
     const searches=transport.calls.filter(call=>call.action==='search');
     assert.equal(searches.length,2,'only the explicit refresh starts one new search');
     assert.deepEqual(searches[1].body.params,searchBody.params,'refresh resends the applied conditions');
     assert.deepEqual(requests().filter(action=>action!=='search'),before.filter(action=>action!=='search'));
     assert.equal(new URL(page.url()).search,search,'refresh preserves the applied URL');
     assert.deepEqual(calls.map(call=>call.action),['handoff_token','handoff_freeze']);
     assert.deepEqual(navigations,[]);assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
     await capturePage('refreshed-search');
     records.push({provider:'anex',scenario:'expired-contact',width,height,enabledBefore:2,enabledAfter:0,returnedToOffers:true,reopenedExpiredOffer:true,searchPreserved:true,createCalls:0,requestsBefore:before,requestsAfter:afterReturn,requestsAfterRefresh:requests(),shots});
     continue;
    }
   await page.locator('[data-action="messenger-phone"]').click();await page.locator('[name="phone"]').fill('+7 000 000-00-00');
   assert.equal(await page.locator('[type="submit"][form="prototype-lead-form"]').isVisible(),true);assert.equal(await page.locator('[name="consent"]').isChecked(),false);
   const phone=await page.locator('[name="phone"]').elementHandle();await capture('phone');
   if(width===430){
    for(const viewport of [{width:320,height:640},{width:360,height:720},{width,height}]){
     await page.setViewportSize(viewport);
     await page.waitForFunction(()=>document.querySelector('#modal').clientWidth===innerWidth);
     const state=await page.locator('#modal').evaluate(modal=>{
      const rect=selector=>modal.querySelector(selector).getBoundingClientRect();
      const total=rect('.anex-application-price'),button=rect('[data-messenger-phone-submit]'),footer=rect('#modal-footer');
      const amount=modal.querySelector('.anex-application-price>strong');
      return {stacked:total.bottom<=button.top&&button.width>=total.width-1,oneLine:amount.offsetHeight<=parseFloat(getComputedStyle(amount).lineHeight)+1,
       fits:footer.bottom<=innerHeight+1&&button.bottom<=footer.bottom&&footer.width<=innerWidth+1};
     });
     assert.deepEqual(state,{stacked:true,oneLine:true,fits:true},'the phone action leaves space for both prices at '+viewport.width);
    }
   }
   await page.locator('[data-action="messenger-other"]').click();
   assert.equal(await page.locator('[name="phone"]').isVisible(),false);await capture('methods-return',{methods:true});
   await page.locator('[data-action="messenger-open"][data-platform="telegram"]').click();await waitFor(creating,'explicit CREATE');
   await page.locator('[data-action="messenger-phone"]').click();await page.locator('[data-action="messenger-other"]').click();
   await capture('pending-return',{methods:true});releaseCreate();
   await waitForMessengers();
   assert.equal(page.url().startsWith(origin+base),true,'the delayed reply cannot navigate after phone/back');assert.deepEqual(navigations,[]);
   await page.locator('[data-action="messenger-phone"]').click();
   assert.equal(await page.evaluate(element=>element===document.querySelector('[name="phone"]'),phone),true,'method changes retain the same actual form node');
   assert.equal(await page.locator('[name="phone"]').inputValue(),'+7 000 000-00-00');await page.locator('[data-action="messenger-other"]').click();
   await capture('ready-return',{methods:true});
   await page.locator('[data-action="messenger-phone"]').click();
   const priorPhoneScroll=await page.locator('#modal-body').evaluate(el=>{el.scrollTop=83;return el.scrollTop;});if(width===1280)assert(priorPhoneScroll>0,'desktop regression starts in a scrolled telephone view');
   await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(()=>!history.state?.['anytour.prototype.v18.ui.v1']);
   await page.goForward();await page.waitForFunction(()=>document.querySelector('#modal').open&&document.querySelector('#messenger-methods')&&!document.querySelector('#messenger-methods').hidden);
   await waitForMessengers();await checkPrice();await capture('history-forward',{methods:true});
   assert.equal(await page.locator('[name="phone"]').isVisible(),false,'Forward returns to the optional method choice');
   await page.locator('[data-action="messenger-phone"]').click();assert.equal(await page.locator('[name="phone"]').inputValue(),'+7 000 000-00-00');assert.equal(await page.locator('[name="consent"]').isChecked(),false);
   await page.locator('[data-action="messenger-other"]').click();
   assert.equal(transport.calls.filter(call=>call.action==='quote_calculate').length,1,'Forward never requotes the selected tour');
   await Promise.all([page.waitForURL(links.max),page.locator('[data-action="messenger-open"][data-platform="max"]').click()]);
   assert.equal(await page.locator('h1').textContent(),'Fictional navigation intercepted');assert.deepEqual(navigations,[links.max]);
   assert.deepEqual(calls.map(call=>call.action),['handoff_token','handoff_freeze','handoff_create','handoff_freeze'],'Forward refreezes the same retained observation; explicit MAX never repeats CREATE');
   assert.equal(transport.calls.filter(call=>call.action==='quote_calculate').length,1);assert(!transport.calls.some(call=>/lead|booking|payment/.test(call.url)));
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   assert.equal(tv.calls[0].action,'tv_token');assert.equal(tv.calls.filter(c=>c.action==='tv_token').length,1);
   records.push({provider:'anex',width,height,selector,amount:selected.price.amount,TVSessionInitialized:true,rootTVSearchQuoteHTTP:0,phoneChoiceOnly:true,sameFormNode:true,draftRetained:true,cancelledPendingNavigation:true,historyForwardMethods:true,priorPhoneScroll,createCalls:1,externalNavigationIntercepted:navigations.length,shots});
  }catch(error){
   await page.screenshot({path:path.join(output,`${scenario}failure-${width}x${height}.png`)}).catch(()=>{});
   fs.writeFileSync(path.join(output,`${scenario}failure-${width}.json`),JSON.stringify({message:error.message,errors,forbidden,calls,shots},null,2));throw error;
  }finally{releaseCreate();await context.close();}
 }
 records.push(...await tourvisorJourney({browser,origin,base,output}));
 records.push(...await tourvisorFailedPreparationJourney({browser,origin,base,output}));
 fs.writeFileSync(path.join(output,'receipt.json'),JSON.stringify({schema:1,compiled:!!process.env.SEARCH3_VISUAL_ASSET_ROOT,engine:'Chromium',source_sha:process.env.SEARCH3_SOURCE_SHA||null,asset_sha256:hashes,test_sha256:hash(__filename),records,transport:'fictional-intercepted-HTTP',supplier_HTTP:0,bot_HTTP:0,real_leads:0,installed:false,physical_device:false},null,2)+'\n');
 console.log('PASS compiled messenger430/1280-short: exact tour/explicit phone/same draft/pending intent/one create/intercepted navigation; supplier/bot/lead HTTP0');
};
// One fictional private HTTP interface for adjacent real-entry browser consumers.
module.exports.privateTVFixture=privateTVFixture;
