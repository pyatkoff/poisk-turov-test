'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {gzipSync}=require('node:zlib');
const {canonicalLogoFixture}=require('./search3-visual-live-fixture.cjs');

const root=path.resolve(__dirname,'..');
const baseline='7bcf3de058093331fb072f2cb819cb780fe8fa15';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const start='2026-12-09';
const cases=[
 {name:'single-normal',to:start,partial:false},
 {name:'single-anex-partial',to:start,partial:true},
 {name:'weekly-normal',to:'2026-12-15',partial:false},
 {name:'weekly-anex-partial',to:'2026-12-15',partial:true},
 {name:'weekly-price-source',to:'2026-12-15',history:true}
];
const profiles=[{width:430,height:932,dpr:3,touch:true},{width:1280,height:720,dpr:1,touch:false}];
const contentTypes={
 '.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.json':'application/json; charset=utf-8',
 '.svg':'image/svg+xml','.ico':'image/x-icon','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg',
 '.webp':'image/webp','.woff2':'font/woff2','.woff':'font/woff'
};
function exactAssets(nextHome){
 const code=fs.readFileSync(path.join(nextHome.payload,'visual-search','app.js'));
 const sheet=fs.readFileSync(path.join(nextHome.payload,'visual-search','styles.css'));
 const appSha=digest(code),sheetSha=digest(sheet);
 const base=nextHome.prefix+'/',home=nextHome.html.get(base),search=nextHome.html.get(base+'poisk-turov/');
 const appUrl=base+'visual-search/app.js?v='+appSha.slice(0,12),url=base+'visual-search/styles.css?v='+sheetSha.slice(0,12);
 for(const html of [home,search])for(const ref of [appUrl,url])assert.equal(html.split(ref).length,2);
 return {sheet,url,code,appUrl,home,search,appSha,sheetSha};
}
function addPartialStatus({searchPath,dense,staged}){
 if(location.pathname!==searchPath)return;
 const first=staged?new Promise(resolve=>{window.__releaseFirstTours=resolve;}):null;
 const finish=staged?new Promise(resolve=>{window.__finishPartialSearch=resolve;}):null;
 let wrapped;
 Object.defineProperty(window,'AnyTourPrototypeData',{configurable:true,get:()=>wrapped,set(data){
  const descriptors=Object.getOwnPropertyDescriptors(data),original=descriptors.search.value;
  descriptors.search={...descriptors.search,value:async function(search,emit,...rest){
   if(first){
    emit({type:'loading'});
    emit({type:'provider',provider:'tourvisor',status:'loading'});
    emit({type:'provider',provider:'anex',status:'loading'});
    await first;
   }
   return Reflect.apply(original,this,[search,event=>{
    if(dense&&event?.type==='results'&&event.hotels?.length) {
     const hotels=structuredClone(event.hotels);
     const first=hotels[0],seed=first.offers[0];
     if(seed)first.offers=Array.from({length:9},(_,i)=>({...seed,key:seed.key+':single-day-check-'+i,
       variant:i,room:i===0?seed.room:seed.room+' '+(i+1),total:seed.total+i*1500}));
     return emit({...event,hotels});
    }
    if(event?.type==='results'&&first)emit({type:'provider',provider:'tourvisor',status:'complete'});
    if(event?.type==='complete'&&finish){
     return finish.then(()=>{
      emit({type:'provider',provider:'anex',status:'error'});
      emit({...event,sources:{tourvisor:{status:'complete',offers:1},anex:{status:'error',offers:0}}});
     });
    }
    if(event?.type==='complete'){
     emit({type:'provider',provider:'anex',status:'error'});
     return emit({...event,sources:{anex:{status:'error'}}});
    }
    return emit(event);
   },...rest]);
  }};
  wrapped=Object.freeze(Object.create(Object.getPrototypeOf(data),descriptors));
 }});
}
function addCalendarHistory(searchPath){
 if(location.pathname!==searchPath)return;
 const history=new Promise(resolve=>{window.__releasePriceHistory=()=>resolve({
  hotels:[],observations:[{date:'2026-12-10',price:164000}],partial:false
 });});
 let adapter;
 Object.defineProperty(window,'AnyTourPrototypeData',{configurable:true,get:()=>adapter,set(data){
  const fields=Object.getOwnPropertyDescriptors(data);
  if(!data.preview||typeof fields.calendarPrices?.value!=='function'){adapter=data;return;}
  fields.scenario={...fields.scenario,get:()=> 'live'};
  fields.observationScopeSupported={...fields.observationScopeSupported,value:()=>true};
  fields.calendarPrices={...fields.calendarPrices,value:()=>history};
  adapter=Object.freeze(Object.create(Object.getPrototypeOf(data),fields));
 }});
}

function geometry(){
 const find=selector=>document.querySelector(selector);
 const box=el=>{
  if(!el||el.closest('[hidden],[inert]'))return null;
  const r=el.getBoundingClientRect();
  if(!r.width||!r.height)return null;
  return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom};
 };
 const viewport={width:innerWidth,height:innerHeight,scrollY,devicePixelRatio,touch:navigator.maxTouchPoints>0};
 const card=find('#cards .hotel-card'),action=card?.querySelector('[data-card-entry][data-action="offer"]');
 if(!action)throw Error('Missing the first tour action');
 const btn=box(action),visiblePixels=btn?Math.max(0,Math.min(innerHeight,btn.bottom)-Math.max(0,btn.y)):0;
 const hits=[];
 if(btn&&visiblePixels){
  for(const offset of [1,Math.min(btn.height/2,visiblePixels/2),Math.max(1,visiblePixels-1)]){
   const target=document.elementFromPoint(btn.x+btn.width/2,Math.max(0,btn.y)+offset);
   hits.push(!!target&&action.contains(target));
  }
 }
 const warning=find('#search-status');
 return {viewport,card:box(card),button:btn,label:action.textContent.trim(),visiblePixels,hitSample:hits,
  calendar:box(find('#price-calendar')),visibleDates:[...document.querySelectorAll('#price-strip .date-price')].filter(el=>box(el)).length,
  singleDay:find('#price-calendar')?.classList.contains('calendar-single-day'),
  disclosure:box(find('.result-calendar-disclosure')), expanded:find('.result-calendar-disclosure')?.getAttribute('aria-expanded'),
  displayedPrice:find('#result-calendar-compact-price')?.textContent.trim()||'',
  status:box(warning),statusText:box(warning)?warning.innerText.trim():'',
  notice:find('.form-price-note')?.innerText.trim()??'',href:location.pathname+location.search};
}
function activeFilterLayout(){
 const row=document.querySelector('#active-filters');
 const bounds=row.getBoundingClientRect();
 const buttons=[...row.querySelectorAll('[data-action="remove-filter"]')].map(button=>{
  const rect=button.getBoundingClientRect(),icon=button.querySelector('svg').getBoundingClientRect();
  const x=icon.x+icon.width/2,y=icon.y+icon.height/2;
  const target=document.elementFromPoint(x,y);
  return {label:button.textContent.replace(/\s+/g,' ').trim(),x,y,top:rect.top,height:rect.height,
   inside:rect.left>=bounds.left&&rect.right<=bounds.right&&rect.top>=0&&rect.bottom<=innerHeight,
   hit:!!target&&button.contains(target)};
 });
 return {buttons,overflow:row.scrollWidth-row.clientWidth,scrollLeft:row.scrollLeft};
}
async function sample(browser,server,paths,profile,entry,output){
 const origin=server.origin,context=await browser.newContext({
  viewport:{width:profile.width,height:profile.height},deviceScaleFactor:profile.dpr,hasTouch:profile.touch,isMobile:profile.touch,
  reducedMotion:'reduce',serviceWorkers:'block',proxy:{server:origin,bypass:'127.0.0.1'}
 });
 try{
  const page=await context.newPage(),external=[],errors=[];
  page.on('request',request=>{const u=new URL(request.url());if(u.origin!==origin)external.push(u.pathname);});
  page.on('pageerror',error=>errors.push(error.message));
  const staged=entry.name==='weekly-anex-partial';
  if(entry.partial)await page.addInitScript(addPartialStatus,{searchPath:paths.search,dense:entry.to===start,staged});
  if(entry.history)await page.addInitScript(addCalendarHistory,paths.search);
  const query=new URLSearchParams({scenario:'family',origin:'Москва',country:'4',from:start,to:entry.to,
    minNights:'7',maxNights:'7',adults:'3',ages:'0,12',stars:'4|5',meals:'Всё включено',max:'240000'});
  assert.equal((await page.goto(origin+paths.home+'?'+query,{waitUntil:'domcontentloaded'})).status(),200);
  const find=page.locator('#search-form .search-submit');
  await page.waitForFunction(()=>{const t=document.querySelector('#search-form .search-submit');return !!t&&!t.disabled;},{},{timeout:10000});
  await Promise.all([page.waitForURL(url=>url.pathname===paths.search),profile.touch?find.tap():find.click()]);
  const status=page.locator('#search-status');
  const action=page.locator('#cards .hotel-card [data-card-entry][data-action="offer"]').first();
  const searchStates=[];
  if(staged){
   for(const [step,selector,label] of [['start','h3','Ищем туры'],['found','summary strong','Туры найдены, поиск продолжается']]){
    await status.getByText(label,{exact:true}).waitFor({state:'visible'});
    assert.equal(await status.locator(selector).textContent(),label);
    assert.doesNotMatch(await status.textContent(),/Tourvisor|ANEX|SAMO|Вариантов до фильтров|\d+%/i);
    if(step==='start')assert.equal(await action.count(),0);
    else{
     const firstCard=await page.evaluate(geometry);
     assert.equal(firstCard.viewport.scrollY,0);
     assert.equal(firstCard.visiblePixels,firstCard.button.height);
     assert.deepEqual(firstCard.hitSample,[true,true,true]);
    }
    const screenshot='canonical-next-search-status-'+profile.width+'-'+step+'.png';
    const shot=await page.screenshot({path:path.join(output,screenshot),animations:'disabled'});
    searchStates.push({step,label,screenshot,sha256:digest(shot)});
    if(step==='start')await page.evaluate(()=>window.__releaseFirstTours());
    else await page.evaluate(()=>window.__finishPartialSearch());
   }
  }
  await action.waitFor({state:'attached',timeout:10000});
  if(entry.partial)await page.waitForFunction(()=>document.querySelector('#search-status')?.innerText.includes('Получены не все предложения'));
  else await page.waitForFunction(()=>document.querySelector('#search-status')?.hidden===true,{},{timeout:10000});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  const view=await page.evaluate(geometry);
  let filters=null;
  if(entry.name==='weekly-anex-partial'){
   filters=await page.evaluate(activeFilterLayout);
   assert.deepEqual(filters.buttons.map(button=>button.label),['4 ★','5 ★','Всё включено','До 240 000 ₽']);
   assert.equal(filters.scrollLeft,0);
   assert.equal(filters.overflow,0,'active filters must not need horizontal scrolling');
   assert(filters.buttons.every(button=>button.inside&&button.hit),'every remove action must be fully visible and hit-testable');
   const firstRow=filters.buttons[0].top;
   assert(filters.buttons.slice(0,3).every(button=>button.top===firstRow));
   const budget=filters.buttons[3];
   if(profile.touch){
    assert(budget.top>firstRow,'the budget goes to the second line on iPhone');
    assert(filters.buttons.every(button=>button.height>=44),'mobile filters retain a 44px touch target');
   }else assert.equal(budget.top,firstRow,'desktop keeps all four filters in one row');
   assert.equal(await status.locator('summary strong').textContent(),'Получены не все предложения');
   assert.doesNotMatch(await status.textContent(),/Tourvisor|ANEX|SAMO|Вариантов до фильтров/i);
   assert(view.status.y>=0&&view.status.bottom<=profile.height,'the ANEX notice stays in the first viewport');
   if(!profile.touch){
    const dates=page.locator('#price-strip .date-price');
    for(const date of await dates.all()){
     const rect=await date.boundingBox();
     assert(rect&&rect.y>=0&&rect.y+rect.height<=profile.height,'every weekly date stays in the first viewport');
    }
    const calendarButton=await page.locator('#result-calendar-heading [data-action="calendar"]').boundingBox();
    assert(calendarButton&&calendarButton.y>=0&&calendarButton.y+calendarButton.height<=profile.height);
   }
  }
  assert.equal(view.viewport.width,profile.width);
  assert.equal(view.viewport.height,profile.height);
  assert.equal(view.viewport.touch,profile.touch);
  const url=new URL(view.href,origin);
  assert.equal(url.searchParams.get('from'),start);
  assert.equal(url.searchParams.get('to'),entry.to);
  assert.equal(url.searchParams.get('max'),'240000');
  assert.equal(view.label,'Смотреть тур');
  assert.equal(view.viewport.scrollY,0,'the first card must fit without scrolling');
  assert.equal(view.visiblePixels,view.button.height,'the full booking action must be in the initial viewport');
  assert.deepEqual(view.hitSample,[true,true,true],'the displayed action must accept direct clicks');
  const compact=!profile.touch&&entry.to===start;
  assert.equal(view.singleDay,compact);
  assert.equal(view.expanded,compact||profile.touch?'false':'true');
  assert.equal(!!view.disclosure,compact||profile.touch);
  assert.equal(view.visibleDates,compact||profile.touch?0:7);
  if(compact){
   assert.match(view.displayedPrice,/^от 186\s400 ₽$/);
   assert(view.calendar.height<=100,'the desktop summary stays on a single compact row');
  }

  const screenshot='canonical-next-compact-calendar-'+profile.width+'-'+entry.name+'.png';
  const shot=await page.screenshot({path:path.join(output,screenshot),animations:'disabled'});
  if(compact||profile.touch){
   const disclosure=page.locator('.result-calendar-disclosure');
   const original=page.url();
   await (profile.touch?disclosure.tap():disclosure.click());
   assert.equal(await disclosure.getAttribute('aria-expanded'),'true');
   await page.locator('#price-strip [data-date="'+start+'"]').waitFor({state:'visible'});
   assert.equal(await page.locator('#price-strip .date-price').count(),entry.to===start?1:7);
   assert.equal(page.url(),original,'expanding the calendar keeps the selected trip');
   await (profile.touch?disclosure.tap():disclosure.click());
   assert.equal(await disclosure.getAttribute('aria-expanded'),'false');
   const collapsed=await page.evaluate(geometry);
   assert.equal(collapsed.viewport.scrollY,0);
   assert.equal(collapsed.visiblePixels,collapsed.button.height);
   assert.deepEqual(collapsed.hitSample,[true,true,true]);
  }
  let priceHistory=null;
  if(entry.history){
   const disclosure=page.locator('.result-calendar-disclosure');
   if(profile.touch)await disclosure.tap();
   await page.waitForFunction(()=>document.querySelector('#calendar-minimum-legend')?.textContent.includes('Минимум по выдаче'));
   const legend=page.locator('#calendar-minimum-legend');
   assert.match(await legend.innerText(),/186\s400 ₽/);
   const currentShot='canonical-next-calendar-price-source-'+profile.width+'-results.png';
   await page.screenshot({path:path.join(output,currentShot),animations:'disabled'});
   await page.evaluate(()=>window.__releasePriceHistory());
   await page.waitForFunction(()=>document.querySelector('#calendar-minimum-legend')?.textContent.includes('Сохранённый минимум'));
   const mixed=await legend.innerText();
   assert.match(mixed,/164\s000 ₽/);
   assert.equal(await page.locator('#calendar-caption').innerText(),'Выдача и сохранённые цены · уточняются');
   const dates=page.locator('#price-strip .date-price');
   assert.equal(await dates.count(),7);
   assert.match(await dates.nth(1).getAttribute('aria-label'),/сохранённая цена, уточняется/);
   assert(await dates.nth(1).evaluate(day=>day.matches('.calendar-saved-price:not(.best)')),'saved price is not promoted as a current best offer');
   assert(await legend.evaluate(node=>!!node.closest('.saved-minimum')));
   assert.match(await page.locator('#hotel-900001 .starting-price strong').innerText(),/186\s400 ₽/);
   const historyShot='canonical-next-calendar-price-source-'+profile.width+'-saved.png';
   await page.screenshot({path:path.join(output,historyShot),animations:'disabled'});
   priceHistory={currentShot,historyShot,minimum:mixed,listing:await page.locator('#hotel-900001 .starting-price strong').innerText()};
   if(profile.touch)await disclosure.tap();
  }
  await (profile.touch?action.tap():action.click());
  await page.locator('#modal[open] #modal-title').waitFor({state:'visible',timeout:10000});
  const opened=(await page.locator('#modal-title').textContent()).trim();
  assert(opened);
  if(filters){
   const close=page.getByRole('button',{name:'Закрыть окно',exact:true});
   await (profile.touch?close.tap():close.click());
   await page.locator('#modal').waitFor({state:'hidden'});
   const labels=filters.buttons.map(button=>button.label);
   const removed=[];
   while(labels.length){
    const current=await page.evaluate(activeFilterLayout);
    assert.deepEqual(current.buttons.map(button=>button.label),labels);
    const {x,y,hit,inside}=current.buttons.at(-1);
    assert(hit&&inside&&current.scrollLeft===0&&current.overflow===0);
    await (profile.touch?page.touchscreen.tap(x,y):page.mouse.click(x,y));
    await page.locator('#active-filters .active-filter').nth(labels.length-1).waitFor({state:'detached'});
    removed.push(labels.pop());
   }
   filters.removed=removed;
  }
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  return {profile,case:entry.name,...view,screenshot,sha256:digest(shot),opened,priceHistory,filters,searchStates};
 }finally{await context.close();}
}


async function sampleSelectedHotelNames(browser,server,paths,profile,output){
 const hotels=[{id:'5483',marker:'ATAKOY'},{id:'3489',marker:'SULTANAHMET'}];
 const viewport={width:profile.width,height:profile.height};
 const context=await browser.newContext({
  viewport,deviceScaleFactor:profile.dpr,hasTouch:profile.touch,isMobile:profile.touch,
  reducedMotion:'reduce',serviceWorkers:'block',proxy:{server:server.origin,bypass:'127.0.0.1'}
 });
 try{
  const page=await context.newPage(),external=[],errors=[],removals=[];
  let blockedImages=0,before=null;
  await page.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin===server.origin&&request.method()==='GET')return route.continue();
   if(request.method()==='GET'&&request.resourceType()==='image'){
    blockedImages++;
    return route.fulfill({status:404,body:''});
   }
   external.push(url.pathname);
   return route.abort();
  });
  page.on('pageerror',error=>errors.push(error.message));
  const query=new URLSearchParams({scenario:'snapshot',searched:'1',hotels:hotels.map(hotel=>hotel.id).join('|')});
  const address=server.origin+paths.search+'?'+query;
  for(const [index,selected] of hotels.entries()){
   assert.equal((await page.goto(address,{waitUntil:'domcontentloaded'})).status(),200);
   await page.waitForFunction(wanted=>wanted.every(({id,marker})=>
    document.querySelector('#active-filters [data-value="'+id+'"] .active-filter-label')?.textContent.includes(marker)
   ),hotels,{timeout:10000});
   await page.evaluate(()=>document.fonts.ready);
   const view=await page.evaluate(wanted=>{
    const row=document.querySelector('#active-filters'),bounds=row.getBoundingClientRect();
    const buttons=wanted.map(({id,marker})=>{
     const button=row.querySelector('[data-value="'+id+'"]'),buttonBox=button.getBoundingClientRect();
     const label=button.querySelector('.active-filter-label'),box=label.getBoundingClientRect(),range=document.createRange();
     range.selectNodeContents(label);
     const fits=()=>[...range.getClientRects()].every(rect=>
      rect.left>=box.left-1&&rect.right<=box.right+1&&rect.top>=box.top-1&&rect.bottom<=box.bottom+1);
     const fullNameVisible=fits();
     const text=label.firstChild,offset=text.textContent.indexOf(marker);
     range.setStart(text,offset);range.setEnd(text,offset+marker.length);
     const icon=button.querySelector('svg').getBoundingClientRect(),x=icon.x+icon.width/2,y=icon.y+icon.height/2;
     return {id,label:label.textContent,marker,fullNameVisible,markerVisible:fits(),x,y,height:buttonBox.height,
      removable:button.contains(document.elementFromPoint(x,y)),
      inside:buttonBox.left>=bounds.left-1&&buttonBox.right<=bounds.right+1&&buttonBox.top>=0&&buttonBox.bottom<=innerHeight};
    });
    return {buttons,scrollY,rowScroll:row.scrollLeft,rowOverflow:row.scrollWidth-row.clientWidth,
     pageOverflow:document.documentElement.scrollWidth-innerWidth};
   },hotels);
   assert.equal(view.scrollY,0);
   assert.equal(view.rowScroll,0);
   assert.equal(view.rowOverflow,0);
   assert.equal(view.pageOverflow,0);
   for(const button of view.buttons){
    assert(button.fullNameVisible&&button.markerVisible&&button.removable&&button.inside,JSON.stringify(button));
    if(profile.touch)assert(button.height>=44,'full 44px touch target');
   }
   if(index===0){
    const name='canonical-next-selected-hotel-names-'+profile.width+'-before.png';
    const bytes=await page.screenshot({path:path.join(output,name),animations:'disabled'});
    before={...view,screenshot:name,sha256:digest(bytes)};
   }
   const {x,y}=view.buttons[index];
   await (profile.touch?page.touchscreen.tap(x,y):page.mouse.click(x,y));
   const retained=hotels[1-index].id;
   await page.waitForFunction(id=>{
    const buttons=[...document.querySelectorAll('#active-filters [data-key="hotelIds"]')];
    return buttons.length===1&&buttons[0].dataset.value===id;
   },retained);
   assert.equal(await page.locator('#active-filters').evaluate(row=>row.scrollLeft),0);
   const screenshot='canonical-next-selected-hotel-names-'+profile.width+'-after-'+selected.id+'.png';
   const bytes=await page.screenshot({path:path.join(output,screenshot),animations:'disabled'});
   removals.push({removed:selected.id,retained,screenshot,sha256:digest(bytes)});
  }
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  return {profile,before,removals,blockedImages};
 }finally{await context.close();}
}

async function startServer(nextHome, fixture, paths) {
  let origin;
  const cache = new Map();
  const rejected = [];
  function respond(request,response) {
    const url = new URL(request.url,origin);
    if (request.method!=='GET' || url.origin!==origin) throw Error('unexpected request '+request.method+' '+url.pathname);
    const isSheet=url.pathname.endsWith('/visual-search/styles.css');
    const isApp=url.pathname.endsWith('/visual-search/app.js');
    const isDocument=url.pathname===paths.home||url.pathname===paths.search;
    const key=url.pathname;
    let item=cache.get(key);
    if(isSheet)assert.equal(url.pathname+url.search,fixture.url);
    if(isApp)assert.equal(url.pathname+url.search,fixture.appUrl);
    if (!item) {
      let body, type;
      if (isDocument) {
        body=Buffer.from(url.pathname===paths.home?fixture.home:fixture.search);
        type = 'text/html; charset=utf-8';
      } else if (isApp) {
        body=Buffer.from(fixture.code);
        type='application/javascript; charset=utf-8';
      } else if (isSheet) {
        body=fixture.sheet;
        type='text/css; charset=utf-8';
      } else if (url.pathname==='/images/logo.svg') {
        const logo = canonicalLogoFixture({url:()=>url.href,method:()=>request.method,resourceType:()=>'image'},origin);
        assert(logo);
        ({body,contentType:type}=logo);
      } else {
        const filename = url.pathname.startsWith(paths.home)
          ? path.resolve(nextHome.payload,url.pathname.slice(paths.home.length))
          : (/^\/favicon\.(svg|ico|png)$/.test(url.pathname) ? path.join(root,'v2',url.pathname.slice(1)) : '');
        type=contentTypes[path.extname(filename)];
        if (!type || !(filename.startsWith(nextHome.payload+path.sep)||filename.startsWith(path.join(root,'v2')+path.sep))
            || !fs.existsSync(filename) || !fs.statSync(filename).isFile()) throw Error('unapproved path '+url.pathname);
        body=fs.readFileSync(filename);
      }
      const compress=/^(text\/|application\/)/.test(type);
      item={body,type,gzip:compress?gzipSync(body):null};
      cache.set(key,item);
    }
    const accept=String(request.headers['accept-encoding']);
    const gzip=item.gzip&&/\bgzip\b/.test(accept);
    const body=gzip?item.gzip:item.body;
    const cacheControl=/\.(js|css)$/.test(url.pathname)&&/^[0-9a-f]{12,16}$/.test(url.searchParams.get('v')||'')
      ?'public, max-age=86400':'no-store';
    const headers={'Content-Type':item.type,'Content-Length':body.length,'Cache-Control':cacheControl};
    if(gzip)headers['Content-Encoding']='gzip';
    response.writeHead(200,headers);
    response.end(body);
  }
  const server = http.createServer((request,response)=>{
    try { respond(request,response); }
    catch (error) {
      rejected.push(error.message);
      response.writeHead(404,{'Content-Length':0});
      response.end();
    }
  });
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  origin='http://127.0.0.1:'+server.address().port;
  return {
    origin, rejected,
    close:()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();})
  };
}



module.exports=async function verifySingleDayGeometry(browser,nextHome,output){
 const fixture=exactAssets(nextHome),paths={home:nextHome.prefix+'/',search:nextHome.prefix+'/poisk-turov/'};
 const server=await startServer(nextHome,fixture,paths),samples=[];
 try{
  for(const profile of profiles)for(const entry of cases){
   samples.push(await sample(browser,server,paths,profile,entry,output));
   assert.deepEqual(server.rejected,[]);
  }
  fs.writeFileSync(path.join(output,'canonical-next-compact-calendar.json'),JSON.stringify({
   baseline,appSha:fixture.appSha,sheetSha:fixture.sheetSha,runnerCommit:process.env.SEARCH3_SOURCE_SHA,browser:browser.version(),samples
  },null,2)+'\n');
 }finally{await server.close();}
 const family='&quot;scenario&quot;:&quot;family&quot;',snapshot='&quot;scenario&quot;:&quot;snapshot&quot;';
 assert.equal(fixture.search.split(family).length,2,'isolated capture must have one scenario input');
 const retainedServer=await startServer(nextHome,{...fixture,search:fixture.search.replace(family,snapshot)},paths);
 try{
  const samples=[];
  for(const profile of profiles)samples.push(await sampleSelectedHotelNames(browser,retainedServer,paths,profile,output));
  assert.deepEqual(retainedServer.rejected,[]);
  fs.writeFileSync(path.join(output,'canonical-next-selected-hotel-names.json'),JSON.stringify({
   runnerCommit:process.env.SEARCH3_SOURCE_SHA,appSha:fixture.appSha,sheetSha:fixture.sheetSha,
   fixture:'retained snapshot 2026-09-23',browser:browser.version(),samples
  },null,2)+'\n');
 }finally{await retainedServer.close();}
};

module.exports.exactAssets=exactAssets;
module.exports.startServer=startServer;
