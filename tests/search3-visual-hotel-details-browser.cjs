// Exercise the actual compiled lazy owner through the isolated offline PHP entry.
'use strict';
const {canonicalLogoFixture}=require('./search3-visual-live-fixture.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.resolve(process.env.SEARCH3_VISUAL_ASSET_ROOT||path.join(__dirname,'../v2'));
const base='/_preview/search3-next-candidate/',evidence=path.resolve('visual-live-evidence/hotel-details-lazy');fs.mkdirSync(evidence,{recursive:true});
async function trackRoomReturn(page){
 await page.evaluate(()=>{
  const binding=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');
  let writes=0;
  Object.defineProperty(Element.prototype,'innerHTML',{...binding,set(value){
   if(this.classList.contains('hotel-room-cards'))writes++;
   binding.set.call(this,value);
  }});
  window.__takeRoomReturnPaints=()=>{
   Object.defineProperty(Element.prototype,'innerHTML',binding);
   delete window.__takeRoomReturnPaints;
   return writes;
  };
 });
}
async function galleryAcceptance(browser,width,port){
 const context=await browser.newContext({viewport:{width,height:800}}),page=await context.newPage(),errors=[],external=[];let permitFirst=false,releaseFirst,releaseLast,holdLast=true,releaseSecond,holdSecond=true,photoCount=24,heroPhase=false;
 const firstPhoto=new Promise(resolve=>{releaseFirst=resolve;}),lastPhoto=new Promise(resolve=>{releaseLast=resolve;}),secondPhoto=new Promise(resolve=>{releaseSecond=resolve;}),historyKey='anytour.prototype.v18.ui.v1';
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),'http://127.0.0.1:'+port);if(logoResponse){await route.fulfill(logoResponse);return;}
  const u=new URL(route.request().url());if(u.hostname!=='127.0.0.1'){if(route.request().resourceType()!=='image')external.push(u.pathname);await route.abort();return;}
  if(u.pathname.endsWith('/fixtures/live-search-2026-09-23.json')){const fixture=JSON.parse(fs.readFileSync(path.join(root,'visual-search/fixtures/live-search-2026-09-23.json'),'utf8'));fixture.hotels[0].photos=Array.from({length:photoCount},(_,i)=>`./assets/photo-${i%8+1}.jpg?gallery-corpus=${i}${heroPhase?'&tour-corpus=1':''}`);fixture.hotels[0].name='Демонстрационный длинный заголовок отеля для проверки фотографий '.repeat(3);await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(fixture)});return;}
  if(u.searchParams.get('gallery-corpus')==='0'&&!permitFirst){await firstPhoto;await route.abort().catch(()=>{});return;}
  if(u.searchParams.get('gallery-corpus')==='1'&&holdSecond){await secondPhoto;}
  if(u.searchParams.get('gallery-corpus')==='23'&&holdLast){await lastPhoto;}
  await route.continue().catch(e=>{if(!page.isClosed()&&!/already handled|closed|aborted/i.test(e.message))throw e;});
 });
 const checkCard=async label=>{await page.locator('.hotel-card .hotel-image-wrap').first().evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));await page.waitForFunction(()=>{const r=document.querySelector('.hotel-card .hotel-image-wrap').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;});const measured=await page.locator('.hotel-card').first().evaluate(el=>{const photos=el.querySelector('.hotel-photos'),wrap=photos.querySelector('.hotel-image-wrap'),rect=wrap.getBoundingClientRect(),arrows=[...photos.querySelectorAll('.card-photo-arrow')].map(b=>{const r=b.getBoundingClientRect();return{width:r.width,height:r.height,visible:getComputedStyle(b).display!=='none'};});return{compact:el.classList.contains('compact-photo'),photoWidth:rect.width,photoHeight:rect.height,labelHeight:photos.querySelector('.photo-missing-label').getBoundingClientRect().height,photoTop:rect.top,photoBottom:rect.bottom,viewportHeight:innerHeight,busy:wrap.getAttribute('aria-busy'),galleryVisible:getComputedStyle(photos.querySelector('.hotel-image-button')).display!=='none',galleryDisabled:photos.querySelector('.hotel-image-button').disabled,thumbsVisible:getComputedStyle(photos.querySelector('.card-thumbs')).display!=='none',label:photos.querySelector('.photo-missing-label').textContent,imageVisibility:getComputedStyle(photos.querySelector('.hotel-image')).visibility,arrows,documentOverflow:document.documentElement.scrollWidth>innerWidth+1};});assert.equal(measured.documentOverflow,false);assert(measured.photoTop>=0&&measured.photoBottom<=measured.viewportHeight,'the affected photo frame is visible in the retained screenshot');if(label==='empty'){assert.equal(measured.galleryDisabled,true);assert.match(measured.label,/Нет фотографий/);if(width<=760)assert.equal(measured.photoHeight,measured.labelHeight+8,'absent images use the label and its top padding only');}else{assert(measured.galleryVisible&&!measured.galleryDisabled,'one failed image cannot hide the remaining canonical photos');assert.equal(measured.thumbsVisible,width>760,'the approved mobile card keeps its compact thumbnail policy');assert(measured.arrows.every(r=>r.visible&&r.width>=44&&r.height>=44));if(label==='failed'||label==='pending'){
   assert(measured.compact&&measured.photoHeight>=44&&measured.photoHeight<=96,'a failed cover uses a compact, actionable gallery until a photo loads');
  }else{
   assert(!measured.compact,'the full photo frame stays open after recovery');
   if(width<=760)assert(Math.abs(measured.photoWidth/measured.photoHeight-1.8)<.01,'available-photo frame stays 1.8 after recovery');
  }}await page.screenshot({path:path.join(evidence,`card-photo-${label}-${width}.png`)});return measured;};
 const checkTourPhoto=async(label,text200=false)=>{
  const visible=page.locator('.tour-hero>img:not([hidden]),.tour-hero>.tour-photo-missing:not([hidden])');await visible.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
  await page.waitForFunction(()=>{const el=document.querySelector('.tour-hero>img:not([hidden]),.tour-hero>.tour-photo-missing:not([hidden])'),r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;});
  const measured=await page.locator('.tour-hero').evaluate(el=>{const img=el.querySelector('img'),fallback=el.querySelector('.tour-photo-missing'),visible=img&&!img.hidden?img:fallback,r=visible.getBoundingClientRect(),body=document.querySelector('#modal-body');return{width:r.width,height:r.height,top:r.top,bottom:r.bottom,viewportHeight:innerHeight,imagePresent:!!img,imageHidden:img?.hidden??null,fallbackHidden:fallback.hidden,label:fallback.textContent,photoURL:img?.getAttribute('src')??null,fallbackOverflow:!fallback.hidden&&(fallback.scrollWidth>fallback.clientWidth+1||fallback.scrollHeight>fallback.clientHeight+1),bodyOverflow:body.scrollWidth>body.clientWidth+1,documentOverflow:document.documentElement.scrollWidth>innerWidth+1};});
  const recovered=measured.imagePresent&&!measured.imageHidden,shortDesktop=width>1100&&measured.viewportHeight<=800;assert.equal(measured.width,width<=760?(recovered?48:80):width<=1100?96:shortDesktop&&recovered?112:144,'approved tour thumbnail width, with readable honest fallback');if(recovered&&!text200)assert.equal(measured.height,width<=760?48:width<=1100?72:shortDesktop?84:108,'approved loaded photo dimensions');if(!recovered)assert(measured.height>=(width<=760?80:88),'fallback keeps enough room for its real error or missing label');assert(measured.top>=0&&measured.bottom<=measured.viewportHeight);assert.equal(measured.fallbackOverflow,false);assert.equal(measured.bodyOverflow,false);assert.equal(measured.documentOverflow,false);
  await page.screenshot({path:path.join(evidence,'tour-photo-'+label+'-'+width+'.png')});return measured;
 };
 const check=async(label)=>{const measured=await page.evaluate(()=>{const body=document.querySelector('#modal-body'),strip=document.querySelector('.gallery-thumbs'),active=strip.querySelector('[aria-pressed="true"]'),s=strip.getBoundingClientRect(),a=active.getBoundingClientRect(),stage=document.querySelector('.gallery-stage').getBoundingClientRect(),buttons=[...document.querySelectorAll('.gallery-arrow,.gallery-thumbs button')];return{bodyWidth:body.clientWidth,bodyScrollWidth:body.scrollWidth,stripWidth:strip.clientWidth,stripScrollWidth:strip.scrollWidth,activeVisible:a.left>=s.left-1&&a.right<=s.right+1,minimumTarget:Math.min(...buttons.map(b=>Math.min(b.getBoundingClientRect().width,b.getBoundingClientRect().height))),stageHeight:stage.height,imageVisibility:getComputedStyle(document.querySelector("#gallery-image")).visibility,documentOverflow:document.documentElement.scrollWidth>innerWidth+1};});assert(measured.bodyScrollWidth<=measured.bodyWidth+1,label+' has no horizontal modal overflow');assert.equal(measured.documentOverflow,false);assert(measured.activeVisible,label+' keeps the selected thumb visible');assert(measured.minimumTarget>=44,label+' keeps 44px photo controls');await page.screenshot({path:path.join(evidence,`gallery-${label}-${width}.png`)});return measured;};
 try{
  await page.goto(`http://127.0.0.1:${port}${base}visual-search/?scenario=snapshot&searched=1`,{waitUntil:'domcontentloaded'});const trigger=page.locator('.hotel-card [data-action="gallery"]').first();await trigger.waitFor();
  // Pin the first frame manually while loading to exercise the explicit choice error state.
  const firstCard=page.locator('.hotel-card').first();
  await firstCard.locator('.card-photo-arrow.next').click();await firstCard.locator('.card-photo-arrow.prev').click();
  releaseFirst();await firstCard.locator('.hotel-photos.photo-failed').waitFor();const id=Number(await trigger.getAttribute('data-id')),search=await page.evaluate(()=>location.search),cardSource=await page.locator('.hotel-card .hotel-image').first().getAttribute('src');assert.match(cardSource,/gallery-corpus=0$/);const cardFailed=await checkCard('failed');assert.equal(cardFailed.imageVisibility,'hidden');if(width>760){await page.locator('.hotel-card .card-thumb').first().scrollIntoViewIfNeeded();await page.waitForFunction(()=>document.querySelector('.hotel-card .card-thumb img').hidden);}const cardNext=page.locator('.hotel-card .card-photo-arrow.next').first();await cardNext.focus();await cardNext.click();await page.locator('.hotel-card .hotel-photos.photo-loading').first().waitFor();const cardPending=await checkCard('pending');assert.equal(cardPending.imageVisibility,'hidden');assert.equal(cardPending.busy,'true');assert.equal(cardPending.photoHeight,cardFailed.photoHeight);assert.equal(await page.evaluate(()=>document.activeElement.dataset.action),'card-photo');holdSecond=false;releaseSecond();await page.waitForFunction(()=>document.querySelector('.hotel-card .hotel-image').naturalWidth>0&&!document.querySelector('.hotel-card .hotel-photos').classList.contains('photo-loading'));const cardRecovered=await checkCard('recovered');assert.equal(cardRecovered.imageVisibility,'visible');assert(cardRecovered.photoHeight>cardFailed.photoHeight,'a loaded photo restores the full frame');assert.equal((await page.locator('.hotel-card .photo-count').first().textContent()).replace(/\s+/g,''),'2/24');await page.locator('.hotel-card .card-photo-arrow.prev').first().click();await page.locator('.hotel-card .hotel-photos.photo-failed').first().waitFor();assert.equal(await page.locator('.hotel-card .hotel-image').first().getAttribute('src'),cardSource);
  const failedAgain=await checkCard('failed-again');assert.equal(failedAgain.photoHeight,cardRecovered.photoHeight,'a later error keeps the browsing frame stable');assert.equal(failedAgain.imageVisibility,'hidden');
  await trigger.click();await page.locator('[data-action="gallery-retry"]').waitFor({state:'visible'});assert.equal(await page.locator('.gallery-thumbs button').count(),24);await page.locator('.gallery-thumbs [data-value="0"]').scrollIntoViewIfNeeded();await page.waitForFunction(()=>document.querySelector('.gallery-thumbs [data-value="0"] img').hidden);const failed=await check('failed');assert.equal(failed.imageVisibility,'hidden');const original=await page.locator('#gallery-image').getAttribute('src');permitFirst=true;await page.locator('[data-action="gallery-retry"]').click();await page.waitForFunction(()=>document.querySelector('#gallery-image').naturalWidth>0&&document.querySelector('.gallery-stage').getAttribute('aria-busy')==='false');assert.equal(await page.locator('#gallery-image').getAttribute('src'),original);await page.waitForFunction(()=>document.querySelector('.gallery-thumbs [data-value="0"] img').naturalWidth>0&&!document.querySelector('.gallery-thumbs [data-value="0"] img').hidden);const loaded=await check('loaded');assert.equal(loaded.imageVisibility,'visible');assert.equal(loaded.stageHeight,failed.stageHeight,'failure/retry keeps the photo stage height');
  await page.locator('[data-action="gallery-next"]').click();assert.equal(await page.evaluate(k=>history.state[k].index,historyKey),1);await page.locator('[data-action="gallery-next"]').press('ArrowRight');assert.equal(await page.evaluate(k=>history.state[k].index,historyKey),2);
  await page.locator('[data-action="gallery-index"][data-value="23"]').click();await page.locator('.gallery-stage[aria-busy="true"]').waitFor();const pending=await check('pending-last');assert.equal(pending.imageVisibility,'hidden','pending next photo never displays the previous image under a new index');assert(pending.stripScrollWidth>pending.stripWidth,'long corpus uses only the thumbnail strip scroll');await page.locator('[data-action="gallery-index"][data-value="23"]').press('ArrowRight');assert.equal(await page.evaluate(k=>history.state[k].index,historyKey),0);assert.equal(await page.evaluate(()=>document.activeElement.dataset.value),'0','thumbnail keyboard wrap keeps focus on the new active thumb');holdLast=false;releaseLast();await page.waitForFunction(()=>document.querySelector('#gallery-image').naturalWidth>0);assert.equal(await page.locator('.gallery-stage').getAttribute('aria-busy'),'false','late previous-photo response cannot leave the current photo pending');assert.equal(await page.locator('.gallery-stage').evaluate(e=>e.classList.contains('photo-failed')),false);await check('wrapped');
  await page.locator('[data-action="gallery-index"][data-value="7"]').click();await page.goBack();await page.waitForFunction(()=>!document.querySelector('#modal').open);await page.goForward();await page.locator('[data-gallery-count]').waitFor();assert.equal(await page.evaluate(k=>history.state[k].id,historyKey),id);assert.equal(await page.evaluate(k=>history.state[k].index,historyKey),7);assert.equal(await page.locator('[data-gallery-count]').innerText(),'8 / 24');await page.waitForFunction(()=>document.querySelector('#gallery-image').naturalWidth>0&&document.querySelector('.gallery-stage').getAttribute('aria-busy')==='false');await check('history');assert.equal(await page.evaluate(()=>location.search),search);
  await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open);await page.locator('.hotel-card [data-action="hotel-details"]').first().click();await page.locator('#hotel-room-count').waitFor();const room=page.locator('.hotel-room-card').first(),expandable=await room.evaluate(e=>e.tagName==='DETAILS');if(expandable)await room.locator(':scope > summary').click();const roomName=await room.getAttribute('data-room'),offer=room.locator('[data-action="select-hotel-offer"]').first(),offerKey=await offer.getAttribute('data-key'),offerPrice=await offer.locator('..').locator('strong').textContent();await page.locator('[data-action="hotel-gallery"][data-value="2"]').click();assert.equal(await page.locator('[data-gallery-count]').innerText(),'3 / 24');await page.locator('[data-action="modal-back"]').click();await page.locator('#hotel-room-count').waitFor();const returnedRoom=page.locator('.hotel-room-card').first();assert.equal(await returnedRoom.getAttribute('data-room'),roomName);if(expandable)assert.equal(await returnedRoom.evaluate(e=>e.open),true);const same=returnedRoom.locator(`[data-action="select-hotel-offer"][data-key="${offerKey}"]`);await same.click();await page.getByRole('heading',{name:'Цена и рейсы пока не подтверждены',exact:true}).waitFor();assert.equal(await page.locator('#prototype-lead-form').count(),0,'snapshot gallery return never opens eligible contacts');const price=page.locator('#modal .footer-total strong:visible,.tour-dialog #detail-total:visible').first();await price.waitFor();assert.equal(await price.innerText(),offerPrice,'gallery return preserves the exact offer and its price');await page.screenshot({path:path.join(evidence,`gallery-exact-offer-${width}.png`)});await page.getByRole('button',{name:'Закрыть окно',exact:true}).click();await page.waitForFunction(k=>!document.querySelector('#modal').open&&!history.state?.[k],historyKey);
  heroPhase=true;permitFirst=false;await page.reload();
  await page.waitForFunction(()=>document.querySelector('.hotel-card .hotel-image')?.naturalWidth>0);
  const heroCanonical=await firstCard.locator('.card-thumb img').first().getAttribute('src');
  assert.notEqual(await firstCard.locator('.hotel-image').getAttribute('src'),heroCanonical,'a fresh card recovers the first picture failure');
  const recovered=await firstCard.locator('.hotel-image').getAttribute('src');
  const selectedTour=page.locator('.hotel-card [data-action="offer"][data-card-entry]').first();
  await selectedTour.click();
  await page.waitForFunction(()=>document.querySelector('.tour-hero img')?.naturalWidth>0);
  assert.equal(await page.locator('.tour-hero img').getAttribute('src'),recovered,'the tour reuses the loaded cover of the same hotel');
  await page.getByRole('button',{name:'Закрыть окно',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('#modal').open);
  // A genuinely unavailable single image must still offer the original fallback.
  photoCount=1;await page.reload();
  await firstCard.locator('.hotel-photos.photo-failed').waitFor();
  const selectedTourKey=await selectedTour.getAttribute('data-key');assert(selectedTourKey);await selectedTour.click();await page.locator('.tour-hero>.tour-photo-missing:not([hidden])').waitFor();const tourPhotoFailed=await checkTourPhoto('failed');assert.equal(tourPhotoFailed.imageHidden,true);assert.equal(tourPhotoFailed.photoURL,heroCanonical);assert.match(tourPhotoFailed.label,/Сбой загрузки/);assert.equal(await page.locator('.tour-hero>.tour-photo-missing').getAttribute('aria-label'),'Фото не загрузилось');
  const preservedTour=()=>page.locator('#modal-body').evaluate(el=>{const copy=el.cloneNode(true);copy.querySelector('.tour-hero>img')?.remove();copy.querySelector('.tour-hero>.tour-photo-missing').remove();return copy.innerHTML;}),tourBefore=await preservedTour(),footerBefore=await page.locator('#modal-footer').innerHTML();await page.evaluate(()=>document.documentElement.style.fontSize='200%');const tourPhotoText200=await checkTourPhoto('failed-text200',true);await page.evaluate(()=>document.documentElement.style.fontSize='');
  const heroControl=page.getByRole('button',{name:'Закрыть окно',exact:true});assert.equal(await heroControl.isVisible(),true);await heroControl.focus();assert.equal(await heroControl.evaluate(el=>el===document.activeElement),true,'a reachable control actually has focus before recovery');permitFirst=true;await page.locator('.tour-hero>img').evaluate(img=>{const exact=img.getAttribute('src');img.src=exact;});await page.waitForFunction(()=>{const img=document.querySelector('.tour-hero>img');return img.naturalWidth>0&&!img.hidden&&img.nextElementSibling.hidden;});const tourPhotoRecovered=await checkTourPhoto('recovered');assert.equal(tourPhotoRecovered.photoURL,heroCanonical);assert.equal(tourPhotoRecovered.fallbackHidden,true);assert.equal(await preservedTour(),tourBefore);assert.equal(await page.locator('#modal-footer').innerHTML(),footerBefore);assert.equal(await heroControl.evaluate(el=>el===document.activeElement),true,'photo recovery preserves the actually focused visible control');assert.equal(await page.evaluate(()=>location.search),search);await page.getByRole('button',{name:'Закрыть окно',exact:true}).click();await page.waitForFunction(k=>!document.querySelector('#modal').open&&!history.state?.[k],historyKey);
  photoCount=0;await page.reload();await page.locator('.hotel-card .hotel-photos.photo-unavailable').first().waitFor();await page.waitForFunction(()=>!document.querySelector('#modal').open);const cardEmpty=await checkCard('empty');assert.equal((await page.locator('.hotel-card .photo-count').first().textContent()).replace(/\s+/g,''),'0/0');const emptyTour=page.locator('.hotel-card [data-action="offer"][data-card-entry]').first();await emptyTour.click();await page.locator('.tour-hero>.tour-photo-missing:not([hidden])').waitFor();const tourPhotoEmpty=await checkTourPhoto('empty');assert.equal(tourPhotoEmpty.imagePresent,false);assert.match(tourPhotoEmpty.label,/Нет фото/);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);return{width,photo_count:24,cardFailed,cardPending,cardRecovered,cardEmpty,tourPhotoFailed,tourPhotoRecovered,tourPhotoText200,tourPhotoEmpty,selected_tour_key:selectedTourKey,failed,loaded,pending,history_index:7,exact_offer_key:offerKey,photo_back_exact_room:true,supplier_requests:0,lead_requests:0,physical_safari:false};
 }finally{releaseFirst();releaseSecond();releaseLast();await context.close();}
}

async function roomPriceStatusAcceptance(browser,width,height,port){
 const context=await browser.newContext({viewport:{width,height}}),page=await context.newPage(),errors=[],forbidden=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),'http://127.0.0.1:'+port);if(logoResponse){await route.fulfill(logoResponse);return;}
  const request=route.request(),url=new URL(request.url());
  if(url.hostname!=='127.0.0.1'){if(request.resourceType()!=='image')forbidden.push(url.pathname);await route.abort();return;}
  if(/\/api-|lead\.php|\/data\/.*\.php/.test(url.pathname)){forbidden.push(url.pathname);await route.abort();return;}
  await route.continue();
 });
 try{
  await page.goto('http://127.0.0.1:'+port+base+'visual-search/?scenario=snapshot&searched=1');
  const card=page.locator('.hotel-card').first();await card.waitFor();
  const listingNote=(await card.locator('.fuel-note').innerText()).trim();
  assert.match(listingNote,/Снимок.*требует проверки/);
  await card.locator('h3 [data-action="hotel-details"]').click();await page.locator('#hotel-room-count').waitFor();
  await page.getByRole('button',{name:'Номера и цены',exact:true}).click();
  const room=page.locator('.hotel-room-card').first();
  if(await room.evaluate(el=>el.tagName==='DETAILS'))await room.locator(':scope > summary').click();
  const row=room.locator('.room-offer-choice').first(),note=row.locator('.room-offer-price-status').or(page.locator('.room-price-context:visible')),choice=row.locator('[data-action="select-hotel-offer"]');
  await choice.scrollIntoViewIfNeeded();
  const key=await choice.getAttribute('data-key'),price=await row.locator('.hotel-room-price>strong').innerText();
  assert.equal(await note.innerText(),listingNote,'room comparison keeps the same source qualification as the card');
  assert.match(await page.locator('#hotel-detail-price-status').innerText(),/Снимок.*требует проверки/,'minimum footer identifies the unverified price');
  const inspect=async stage=>{
   const geometry=await page.evaluate(()=>{
    const footer=document.querySelector('#modal-footer'),button=document.querySelector('#hotel-detail-offers'),status=document.querySelector('#hotel-detail-price-status'),body=document.querySelector('#modal-body');
    const box=element=>{const r=element.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,right:r.right};};
    return {footer:box(footer),button:box(button),status:box(status),bodyOverflow:body.scrollWidth>body.clientWidth+1,documentOverflow:document.documentElement.scrollWidth>innerWidth+1,statusClipped:status.scrollWidth>status.clientWidth+1||status.scrollHeight>status.clientHeight+1,viewport:{width:innerWidth,height:innerHeight}};
   });
   assert.equal(geometry.documentOverflow,false);assert.equal(geometry.bodyOverflow,false);assert.equal(geometry.statusClipped,false);
   assert(geometry.button.y>=0&&geometry.button.bottom<=height+1&&geometry.button.right<=width+1,'existing action stays in the viewport');
   assert(geometry.status.y>=geometry.footer.y&&geometry.status.bottom<=geometry.footer.bottom+1,'price qualifier stays in the footer');
   await page.screenshot({path:path.join(evidence,'room-price-'+stage+'-'+width+'x'+height+'.png')});
   return geometry;
  };
  const minimum=await inspect('minimum');
  await choice.click();
  await page.getByRole('heading',{name:'Цена и рейсы пока не подтверждены',exact:true}).waitFor();
  assert.equal(await page.locator('#prototype-lead-form').count(),0,'snapshot selection never silently opens eligible contacts');
  const selected=await page.getByRole('button',{name:'К отелю',exact:true}).evaluate(button=>{const r=button.getBoundingClientRect(),body=document.querySelector('#modal-body');return {button:{y:r.y,bottom:r.bottom,right:r.right,height:r.height},bodyOverflow:body.scrollWidth>body.clientWidth+1,documentOverflow:document.documentElement.scrollWidth>innerWidth+1};});
  assert.equal(selected.bodyOverflow,false);assert.equal(selected.documentOverflow,false);assert(selected.button.y>=0&&selected.button.bottom<=height+1&&selected.button.right<=width+1&&selected.button.height>=44,'unverified snapshot keeps a usable recovery action');
  await page.screenshot({path:path.join(evidence,'room-price-selected-'+width+'x'+height+'.png')});
  await page.getByRole('button',{name:'К отелю',exact:true}).click();await page.locator('#hotel-room-count').waitFor();
  const same=page.locator('[data-action="select-hotel-offer"][data-key="'+key+'"]');
  assert.equal(await same.getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#hotel-detail-min').innerText(),price);
  assert.match(await page.locator('#hotel-detail-price-status').innerText(),/Снимок.*требует проверки/);
  const returned=await inspect('returned');
  assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
  return {width,height,key,price,listingNote,minimum,selected,returned,supplier_requests:0,lead_requests:0,physical:false};
 }finally{await context.close();}
}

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
 try{browser=await chromium.launch({headless:true});const roomPriceReceipts=[];for(const [width,height] of [[430,900],[1280,900],[1280,720]])roomPriceReceipts.push(await roomPriceStatusAcceptance(browser,width,height,server.address().port));fs.writeFileSync(path.join(evidence,'room-price-status.json'),JSON.stringify(roomPriceReceipts,null,2)+'\n');for(const width of [360,390,430,768,1280]){
  const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage(),errors=[],forbidden=[];let requests=0,release,pending;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),'http://127.0.0.1:'+server.address().port);if(logoResponse){await route.fulfill(logoResponse);return;}
   const url=new URL(route.request().url());if(url.hostname!=='127.0.0.1'){if(route.request().resourceType()!=='image')forbidden.push(url.pathname);await route.abort();return;}
   if(url.pathname.endsWith('/hotel-details-v1.js')){requests++;assert.match(url.search,/^\?v=[0-9a-f]{12}$/,'PHP binds the actual cold asset hash');if(requests===1){await route.abort();return;}if(requests===2){pending=true;await new Promise(resolve=>{release=resolve;});}}
   await route.continue();
  });
  try{
   await page.goto(`http://127.0.0.1:${server.address().port}${base}visual-search/?scenario=mixed`);
   const trigger=page.locator('.hotel-card [data-action="hotel-details"]').first();await trigger.waitFor();assert.equal(requests,0,'form/results never download hotel-details renderer');
   await trigger.click();await page.locator('[data-action="retry-hotel-details"]').waitFor();assert.equal(requests,1);
   await page.locator('[data-action="retry-hotel-details"]').click();while(!pending)await page.waitForTimeout(20);assert.equal(requests,2);
   await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open);release();await page.waitForFunction(()=>!!window.AnyTourHotelDetails?.create);
   assert.equal(await page.locator('#modal').evaluate(el=>el.open),false,'late load does not reopen a closed modal');
   await trigger.click();await page.locator('#hotel-room-count').waitFor();assert.equal(requests,2,'warm open reuses the owner');
   const room=page.locator('.hotel-room-card').first(),selected=await room.getAttribute('data-room');if(await room.evaluate(el=>el.tagName==='DETAILS'&&!el.open))await room.locator(':scope > summary').click();
   assert.equal(await room.evaluate(el=>el.tagName!=='DETAILS'||el.open),true);const choice=room.locator('[data-action="select-hotel-offer"]').first(),key=await choice.getAttribute('data-key');assert(key);const listingPrice=await choice.locator('..').locator('strong').textContent();
   await page.screenshot({path:path.join(evidence,`hotel-${width}.png`)});
   const currentRoom=()=>page.locator('.hotel-room-card').filter({has:page.locator('[data-action="select-hotel-offer"][data-key="'+key+'"]')});
   const toggleNames=()=>page.locator('[data-action="select-hotel-offer"]').evaluateAll(buttons=>buttons.map(b=>[b.dataset.key,b.getAttribute('aria-label')])),namesBefore=await toggleNames();assert(namesBefore.length>1);for(const [,name]of namesBefore)assert.match(name,/^Проверить цену: /,'the stable name starts with the available price action');
   for(const disclosure of await page.locator('.room-overview,.hotel-room-more').all())if(!await disclosure.evaluate(el=>el.open))await disclosure.locator(':scope > summary').click();
   const alternate=page.locator(`[data-action="select-hotel-offer"]:not([data-key="${key}"])`).first();
   // The approved route continues immediately. Exercise the same three exact
   // choices through ordinary pointer actions and Back, with no keyboard pass.
   for(const target of [choice,alternate,choice]){
    const exactKey=await target.getAttribute('data-key'),exactPrice=await target.locator('..').locator('strong').textContent();
    await target.click();await page.locator('#prototype-lead-form').waitFor();
    const visiblePrice=page.locator('#modal .footer-total strong:visible').first();assert.equal(await visiblePrice.textContent(),exactPrice,'one explicit exact room reaches its own checked whole-party price');
    await page.locator('[data-action="modal-back"]').click();await page.locator('#hotel-room-count').waitFor();
    assert.equal(await target.getAttribute('data-key'),exactKey);assert.equal(await target.getAttribute('aria-pressed'),'true');assert.equal(await target.textContent(),'✓ Ваш выбранный тур');assert.equal(await page.locator('[data-action="select-hotel-offer"][aria-pressed="true"]').count(),1);assert.deepEqual(await toggleNames(),namesBefore,'A→B→A keeps accessible names stable');
    const selectedName=namesBefore.find(([offerKey])=>offerKey===exactKey)[1];
    assert(await target.locator('..').getByRole('button',{name:selectedName,exact:true}).isVisible(),'Back keeps the named selected action outside the hidden price block');
   }
   assert.equal(await choice.getAttribute('aria-pressed'),'true');
   await choice.click();await page.locator('#prototype-lead-form').waitFor();const visiblePrice=page.locator('#modal .footer-total strong:visible').first();assert.equal(await visiblePrice.textContent(),listingPrice,'visible price keeps the exact chosen offer');assert((await page.locator('#modal').innerText()).includes(selected),'selected offer keeps the exact room visible in contacts');
   await page.locator('[data-action="modal-back"]').click();await page.locator('#hotel-room-count').waitFor();assert.equal(await currentRoom().getAttribute('data-room'),selected,'nested Back keeps the exact chosen room');assert(await currentRoom().evaluate(el=>el.tagName!=='DETAILS'||el.open),'existing room disclosure remains open when applicable');
   assert.equal(await currentRoom().locator('[data-action="select-hotel-offer"]').first().getAttribute('data-key'),key);
   assert.deepEqual(await toggleNames(),namesBefore,'Back rebuilds the same exact stable names for the selected and unselected rows');
   await page.locator('[data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open);await page.waitForTimeout(150);await trackRoomReturn(page);await page.goForward();await page.locator('#hotel-room-count').waitFor();const roomReturnPaints=await page.evaluate(()=>window.__takeRoomReturnPaints());assert.equal(roomReturnPaints,1,'Forward paints the already restored room list once');assert.equal(await currentRoom().getAttribute('data-room'),selected,'Forward restores the exact room');assert(await currentRoom().evaluate(el=>el.tagName!=='DETAILS'||el.open),'Forward retains disclosure when applicable');assert.equal(requests,2);
   assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);const gallery=await galleryAcceptance(browser,width,server.address().port);receipts.push({width,initial_downloads:0,failed_downloads:1,retry_downloads:1,warm_downloads:0,late_closed_modal_render:false,history_room_restored:true,history_room_paints:roomReturnPaints,nested_exact_offer_back:true,supplier_requests:0,lead_requests:0,gallery});
  }finally{release?.();await context.close();}
 }}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
 fs.writeFileSync(path.join(evidence,'receipt.json'),JSON.stringify(receipts,null,2)+'\n');console.log('PASS compiled cold hotel-details browser',JSON.stringify(receipts));
})().catch(error=>{console.error(error);process.exitCode=1;});
