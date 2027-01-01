'use strict';
// Actual owner/scripts with an explicitly fictional long-photo corpus. No live reads.
const {JSDOM,VirtualConsole}=require(process.env.ANYTOUR_QA_DOM||'jsdom');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(process.env.ANYTOUR_QA_ROOT||path.join(__dirname,'../v2/visual-search'));
const pause=()=>new Promise(resolve=>setTimeout(resolve,30)),historyKey='anytour.prototype.v18.ui.v1';
async function run(width,photoCount=24,progressive=false){
 const errors=[],reads=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{url:'https://site.test/?scenario=snapshot&searched=1',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
 const w=dom.window,d=w.document;w.CSS={escape:v=>String(v).replace(/[^a-zA-Z0-9_-]/g,x=>'\\'+x)};w.structuredClone=structuredClone;w.innerWidth=width;w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=function(){};
 w.matchMedia=q=>({matches:q.includes('max-width')&&width<=Number(q.match(/\d+/)?.[0]||0),addEventListener(){},removeEventListener(){}});w.IntersectionObserver=class{observe(){}disconnect(){}unobserve(){}};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 w.fetch=async input=>{const url=new URL(input,w.location.href);assert.equal(url.origin,'https://site.test');reads.push(url.pathname);const file=path.resolve(root,'.'+url.pathname);assert(file.startsWith(root+path.sep));const body=JSON.parse(fs.readFileSync(file,'utf8'));body.hotels[0].photos=Array.from({length:photoCount},(_,i)=>`./assets/photo-${i%8+1}.jpg?gallery-corpus=${i}`);return{ok:true,json:async()=>body};};
 let updatePhotos,finishProfile,localProfile;
 for(const name of ['fixture-data.js','local-db-parser.js','recorded-data.js','../prototype-search/search-lifecycle-v1.js','flight-picker-v18.js','preview-lead.js','filter-panel-v1.js','offer-list-v1.js','hotel-details-v1.js','flight-picker-ui-v1.js','app.js']){
  w.eval(fs.readFileSync(path.join(root,name),'utf8'));
  if(progressive&&name==='fixture-data.js'){
   const owner=w.AnyTourPrototypeData;
   w.AnyTourPrototypeData={...owner,
    refreshHotelContent:()=>new Promise(resolve=>{finishProfile=h=>{localProfile=h;resolve(true);};}),
    hotelPresentation:()=>localProfile,search:(s,emit,...args)=>owner.search(s,event=>{
    if(event.type==='results'){
     let rows=event.hotels;
     updatePhotos=(id,photos)=>{rows=rows.map(h=>h.id===id?{...h,photos:[...photos]}:h);emit({type:'results',hotels:rows});};
    }
    emit(event);
   },...args)};
  }
 }
 async function traverseHistory(direction,open){
  let traversed=false;
  const onPopstate=()=>{traversed=true;};
  w.addEventListener('popstate',onPopstate,{once:true});
  try{
   const deadline=Date.now()+2000;
   w.history[direction]();
   while(!traversed||d.querySelector('#modal').open!==open){
    assert(Date.now()<deadline,`history ${direction} must settle with modal open=${open}`);
    await pause();
   }
  }finally{w.removeEventListener('popstate',onPopstate);}
 }
 try{
  await pause();await pause();const trigger=d.querySelector('.hotel-card [data-action="gallery"]');assert(trigger);const id=Number(trigger.dataset.id),url=w.location.href,photos=d.querySelector('.hotel-card .hotel-photos'),cardImage=photos.querySelector('.hotel-image');
  if(progressive){
   const a=cardImage.getAttribute('src'),b='./assets/photo-2.jpg?gallery-corpus=1',c='./assets/photo-3.jpg?gallery-corpus=2';
   const conditions=()=>{const card=d.querySelector('.hotel-card').cloneNode(true);card.querySelector('.hotel-photos').remove();return card.outerHTML;},before=conditions();
   cardImage.dispatchEvent(new w.Event('error'));assert.equal(trigger.disabled,false,'one failed photo remains available for enlargement and retry');
   assert(cardImage.closest('.hotel-card').classList.contains('compact-photo'),'the unavailable cover takes only a compact row');
   assert.equal(cardImage.getAttribute('src'),a,'no placeholder or automatic photo fetch replaces the requested URL');
   updatePhotos(id,[a]);
   assert.equal(d.querySelector('.hotel-card .hotel-image'),cardImage,'a repeat of the same inventory keeps the error state without fetching the picture again');
   assert(photos.classList.contains('photo-failed'));
   trigger.click();const image=d.querySelector('#gallery-image'),stage=d.querySelector('.gallery-stage'),strip=d.querySelector('.gallery-thumbs');
   const q=s=>d.querySelector(s),click=s=>{assert(q(s),s);q(s).click();};
   const check=(src,index,count)=>{assert.equal(q('#gallery-image').getAttribute('src'),src);assert(q('#gallery-image').alt.startsWith(`Фото ${index+1} из ${count} `));assert.equal(q('[data-gallery-count]').textContent,`${index+1} / ${count}`);assert.equal(strip.children.length,count);assert.equal(strip.querySelectorAll('.active').length,1);assert.equal(strip.querySelector('.active img').getAttribute('src'),src);assert.equal(w.history.state[historyKey].index,index);};
   const onlyPhoto=src=>{
    const card=q('.hotel-card .hotel-photos');
    assert.equal(card.querySelector('.hotel-image').getAttribute('src'),src);
    assert.equal(card.querySelector('.hotel-image-button').disabled,false);
    assert.equal(card.querySelector('.card-photo-arrow,.card-thumb'),null);
    assert(card.querySelector('.photo-count').hidden&&card.querySelector('.card-thumbs').hidden);
    assert.equal(image.getAttribute('src'),src);assert.match(image.alt,/^Фото отеля /);
    assert(stage.querySelector('.gallery-arrow.prev').hidden&&stage.querySelector('.gallery-arrow.next').hidden);
    assert(q('[data-gallery-count]').hidden&&strip.hidden);assert.equal(strip.childElementCount,0);
   };
   onlyPhoto(a);
   const status=q('.gallery-state [role="status"]'),retry=q('[data-action="gallery-retry"]');
   image.dispatchEvent(new w.Event('error'));assert.equal(retry.hidden,false);assert.doesNotMatch(status.textContent,/другое/);
   retry.focus();retry.click();assert.equal(image.getAttribute('src'),a);assert.equal(stage.getAttribute('aria-busy'),'true');assert.equal(d.activeElement,q('#modal-title'));
   const arrow=new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true});stage.dispatchEvent(arrow);
   assert.equal(arrow.defaultPrevented,false,'a lone photo does not consume a navigation key');
   const key=(width===1280?'v:':'')+'a'.repeat(32);
   w.AnyTourPrototypeData.catalog.photoSets=new Map([[a,key],[b,'v:../invalid']]);
   image.dispatchEvent(new w.Event('error'));updatePhotos(id,[a,b]);
   const small=strip.querySelector('img');
   assert.match(small.srcset,/-64.webp 1x, .*?-128.webp 2x/);
   assert(small.srcset.startsWith(width===1280?'/visual-search/hotel-':'/hotel-media-v1/aa/'));
   assert(!strip.children[1].querySelector('img').hasAttribute('srcset'),'a malformed key must not generate a preview path');
   assert.equal(image.hasAttribute('srcset'),false);
   small.dispatchEvent(new w.Event('error'));
   assert(!small.hidden&&!small.hasAttribute('srcset'));
   assert.equal(small.getAttribute('src'),a);
   assert.match(status.textContent,/другое/,'more photos become available even while the current photo has failed');
   assert.equal(q('[data-gallery-count]').hidden,false);assert.equal(strip.hidden,false);
   assert.equal(stage.querySelector('.gallery-arrow.next').hidden,false);assert.equal(q('.hotel-card .card-thumb')!==null,true);
   const cards=q('#cards');let cover=q('.hotel-card .hotel-image');
   assert.equal(cards.classList.contains('lead-photo-pending'),width>760);
   assert.match(cover.srcset,/-384.webp 1x, .*?-768.webp 2x/);
   cover.dispatchEvent(new w.Event('error'));
   updatePhotos(id,[a,b]);
   assert.equal(q('.hotel-card .hotel-image'),cover,'a repeated batch must not retry a rejected variant');
   assert(!cover.hasAttribute('srcset'));
   assert.equal(cover.getAttribute('src'),a);
   updatePhotos(id,[a,b,c]);
   const replacement=q('.hotel-card .hotel-image');
   assert.notEqual(replacement,cover,'changed inventory must really replace the card');
   assert.equal(replacement.getAttribute('src'),a);
   assert(!replacement.hasAttribute('srcset'),'a changed batch cannot retry the failed WebP');
   assert.match(q('.hotel-card .card-thumb img').srcset,/-64.webp 1x/,'an independent size stays usable');
   const dpr=w.devicePixelRatio;
   w.devicePixelRatio=2;
   updatePhotos(id,[a,b]);
   assert.match(q('.hotel-card .hotel-image').srcset,/-768.webp 2x/,'a different density can still load');
   w.devicePixelRatio=dpr;
   w.AnyTourPrototypeData.catalog.photoSets.set(a,'b'.repeat(32));
   updatePhotos(id,[a,b,c]);
   assert.match(q('.hotel-card .hotel-image').srcset,/bbb-384.webp 1x/,'a new photo revision gets a fresh attempt');
   w.AnyTourPrototypeData.catalog.photoSets.set(a,key);
   updatePhotos(id,[a,b]);
   cover=q('.hotel-card .hotel-image');
   assert(!cover.hasAttribute('srcset'));
   cover.dispatchEvent(new w.Event('error'));
   assert(!cards.classList.contains('lead-photo-pending'),'a failed cover releases thumbnails');
   updatePhotos(id,[a,b]);
   assert.equal(q('.hotel-card .hotel-image'),cover,'a repeated batch keeps the in-flight cover replacement');
   assert.equal(cover.getAttribute('src'),b);assert.equal(q('.hotel-card .photo-index').textContent,'2');
   assert(!cards.classList.contains('lead-photo-pending'),'a retained failure cannot wait for another load or error');
   w.AnyTourPrototypeData.catalog.photoSets.clear();
   updatePhotos(id,[a]);onlyPhoto(a);assert.equal(q('.hotel-card .hotel-image').getAttribute('src'),a);assert.doesNotMatch(status.textContent,/другое/);
   updatePhotos(id,[a,b]);click('[data-action="gallery-index"][data-value="1"]');
   const originalThumb=strip.children[1];
   assert(!image.hasAttribute('srcset'),'zoom always uses the original URL');
   assert.equal(q('.gallery-caption'),null,'hotel title is already in the header');
   assert.equal(q('[data-gallery-count]').parentElement,stage);
   updatePhotos(id,[a,b,c]);check(b,1,3);
   assert.equal(strip.children[1],originalThumb,'appending photos retains loaded thumbnails');
   assert.equal(q('#gallery-image'),image);assert.equal(q('.gallery-stage'),stage);assert.equal(q('.gallery-thumbs'),strip,'progressive updates retain the existing gallery owners');
   click('[data-action="gallery-next"]');check(c,2,3);click('[data-action="gallery-prev"]');check(b,1,3);
   image.dispatchEvent(new w.Event('error'));strip.children[1].focus();updatePhotos(id,[c,a,b]);check(b,2,3);
   assert.equal(retry.hidden,false,'a reorder alone does not retry the same photo');
   assert.equal(strip.children[2],originalThumb);assert.equal(originalThumb.getAttribute('aria-label'),'Фото 3');
   assert.equal(d.activeElement,strip.children[2],'reordered selected thumbnail keeps its destination');
   click('[data-action="gallery-next"]');check(c,0,3,'the first click after reorder advances normally');
   click('[data-action="gallery-index"][data-value="2"]');strip.children[2].focus();updatePhotos(id,[a]);onlyPhoto(a);
   assert.equal(d.activeElement,q('#modal-title'),'a removed thumbnail returns focus to the open gallery');
   updatePhotos(id,[]);assert.match(q('#modal-body').textContent,/Фото пока недоступны/);assert.equal(q('.gallery-arrow'),null);assert.equal(q('.gallery-thumbs'),null);assert.equal(q('#modal').open,true,'empty photos keep a usable return path');
   updatePhotos(id,[b,c]);const restoredStrip=q('.gallery-thumbs');assert.equal(restoredStrip.children.length,2);assert.equal(q('#gallery-image').getAttribute('src'),b);click('[data-action="gallery-next"]');assert.equal(q('#gallery-image').getAttribute('src'),c);
   await traverseHistory('back',false);assert.equal(q('#modal').open,false);
   click('.hotel-card .card-photo-arrow.next');assert.equal(q('.hotel-card .hotel-image').getAttribute('src'),c,'the card can advance after a second photo arrives');
   const manual=q('.hotel-card .hotel-image');
   w.AnyTourPrototypeData.catalog.photoSets.set(b,(width===1280?'v:':'')+'f'.repeat(32));
   click('.hotel-card .card-photo-arrow.prev');
   assert.match(manual.srcset,/fff-384.webp 1x/);
   manual.dispatchEvent(new w.Event('error'));
   assert(!manual.hasAttribute('srcset'));
   click('.hotel-card .card-photo-arrow.next');click('.hotel-card .card-photo-arrow.prev');
   assert.equal(manual.getAttribute('src'),b);
   assert(!manual.hasAttribute('srcset'),'manual navigation must not request the same rejected cover again');
   w.AnyTourPrototypeData.catalog.photoSets.clear();
   click('.hotel-card .card-photo-arrow.next');
   await traverseHistory('forward',true);assert.equal(q('#modal').open,true);assert.equal(q('#gallery-image').getAttribute('src'),c,'Back/Forward restores the current valid photo');
   assert.equal(conditions(),before,'photo enrichment preserves every offer/card condition');assert.equal(w.location.href,url);assert.deepEqual(errors,[]);assert.equal(reads.length,1);
   await traverseHistory('back',false);
   w.V2_CONFIG={localTvCatalogEnabled:true};
   updatePhotos(id,[a,b,c]);click('.hotel-card [data-action="hotel-details"]');await pause();
   const tile=i=>q('.hotel-profile-photo[data-value="'+i+'"]');
   const tileSources=()=>[...d.querySelectorAll('.hotel-profile-photo img')].map(img=>img.getAttribute('src'));
   const tariffs=()=>[...d.querySelectorAll('.room-offer-choice')].map(el=>[el.dataset.offerKey,el.textContent]);
   const prices=tariffs(),title=q('#modal-title').textContent,body=q('#modal-body');
   assert(prices.length>0);body.scrollTop=117;
   tile(1).focus();updatePhotos(id,[b,a,c]);
   assert.deepEqual(tileSources(),[b,a,c]);assert.equal(d.activeElement,tile(0));assert.equal(body.scrollTop,117);
   const rects=w.HTMLButtonElement.prototype.getClientRects;
   w.HTMLButtonElement.prototype.getClientRects=function(){return this.matches('.hotel-profile-photo,.hotel-all-photos')?[{}]:rects.call(this);};
   tile(0).click();assert.equal(q('#gallery-image').getAttribute('src'),b);
   finishProfile({id,photos:[c,a,b],raw:{description:'Уточнённые сведения об отеле.'}});await pause();
   assert.equal(q('#gallery-image').getAttribute('src'),b);assert.equal(w.history.state[historyKey].index,2);
   updatePhotos(id,[a,b,c]);click('#modal-back');await pause();
   assert.deepEqual(tileSources(),[a,b,c]);assert.equal(d.activeElement,tile(1));
   assert.equal(q('#modal-title').textContent,title);assert.equal(body.scrollTop,117);assert.deepEqual(tariffs(),prices);
   assert.match(body.textContent,/Уточнённые сведения об отеле/);
   const restoredTile=tile(1);restoredTile.dataset.value='0';restoredTile.click();assert.equal(q('#gallery-image').getAttribute('src'),b);
   updatePhotos(id,[c,a]);click('#modal-back');await pause();
   assert.deepEqual(tileSources(),[c,a]);assert.equal(d.activeElement,q('.hotel-all-photos'));
   assert.deepEqual(tariffs(),prices);assert.equal(w.location.href,url);assert.deepEqual(errors,[]);assert.equal(reads.length,1);
   return{width,progressive_gallery:true,profile_reorder_return:true,delayed_profile_retained:true,grow_reorder_shrink_empty_restore:true,first_next_after_update:true,stable_stage_image_strip:true,passive_back_forward:true,supplier_requests:0,lead_requests:0,browser_layout:false};
  }
  if(!photoCount){assert(photos.classList.contains('photo-unavailable'));assert.equal(trigger.disabled,true);assert.match(photos.querySelector('.photo-missing-label').textContent,/Нет фотографий/);assert.match(photos.querySelector('.photo-count').textContent,/0 \/ 0/);trigger.click();assert.equal(d.querySelector('#modal').open,false);const choice=d.querySelector('.hotel-card [data-action="offer"][data-card-entry]');assert(choice);choice.click();await pause();const hero=d.querySelector('.tour-hero');assert(hero);assert.equal(hero.querySelector('img'),null);assert.equal(hero.querySelector('.tour-photo-missing').hidden,false);assert.match(hero.querySelector('.tour-photo-missing').textContent,/Нет фото/);assert(reads.every(p=>p.startsWith('/fixtures/')));return{width,photo_count:0,compact_absent_placeholder:true,tour_genuine_absence:true,supplier_requests:0,lead_requests:0,browser_layout:false};}
  const conditions=()=>{const el=d.querySelector('.hotel-card').cloneNode(true);el.querySelector('.hotel-photos').remove();return el.outerHTML;},initialConditions=conditions(),original=cardImage.getAttribute('src');
  const pristineCard=d.querySelector('.hotel-card').outerHTML;Object.defineProperty(cardImage,'naturalWidth',{configurable:true,value:800});cardImage.dispatchEvent(new w.Event('load'));assert.equal(d.querySelector('.hotel-card').outerHTML,pristineCard,'initial successful image load does not mutate the applied result');Object.defineProperty(cardImage,'naturalWidth',{configurable:true,value:0});
  cardImage.dispatchEvent(new w.Event('error'));assert(!cardImage.closest('.hotel-card').classList.contains('compact-photo'),'a real image already appeared on this card');
  assert(photos.classList.contains('photo-failed'));assert(!photos.classList.contains('photo-unavailable'));assert.equal(cardImage.getAttribute('src'),original);assert.equal(trigger.disabled,false);assert.match(photos.querySelector('.photo-missing-label').textContent,/не загрузилось/);assert.match(photos.querySelector('.photo-count').textContent,/1 \/ 24/);
  const firstThumb=photos.querySelector('.card-thumb img');firstThumb.dispatchEvent(new w.Event('error'));assert.equal(firstThumb.hidden,true);assert(photos.querySelector('.card-thumb>svg'));assert.match(firstThumb.parentElement.getAttribute('aria-label'),/не загрузилось/);Object.defineProperty(firstThumb,'naturalWidth',{configurable:true,value:150});firstThumb.dispatchEvent(new w.Event('load'));assert.equal(firstThumb.hidden,false);assert.doesNotMatch(firstThumb.parentElement.getAttribute('aria-label'),/не загрузилось/);
  const cardNext=photos.querySelector('.card-photo-arrow.next');cardNext.focus();cardNext.click();assert.equal(d.activeElement,cardNext);assert(photos.classList.contains('photo-loading'));assert(!photos.classList.contains('photo-failed'));assert.match(cardImage.getAttribute('src'),/gallery-corpus=1$/);assert.match(photos.querySelector('.photo-count').textContent,/2 \/ 24/);Object.defineProperty(cardImage,'naturalWidth',{configurable:true,value:800});cardImage.dispatchEvent(new w.Event('load'));assert(!photos.classList.contains('photo-loading'));assert.equal(photos.querySelector('.hotel-image-wrap').getAttribute('aria-busy'),'false');
  photos.querySelector('[data-action="card-photo-index"][data-value="0"]').click();cardImage.dispatchEvent(new w.Event('error'));assert.match(cardImage.getAttribute('src'),/gallery-corpus=0$/);assert.match(photos.querySelector('.photo-count').textContent,/1 \/ 24/);assert.equal(conditions(),initialConditions);assert.equal(w.location.href,url);
  const card=d.querySelector('.hotel-card').outerHTML;trigger.click();await pause();
  const image=d.querySelector('#gallery-image'),strip=d.querySelector('.gallery-thumbs'),next=d.querySelector('[data-action="gallery-next"]');assert.equal(strip.children.length,24);
  const thumb=strip.children[0].querySelector('img');thumb.dispatchEvent(new w.Event('error'));assert.equal(thumb.hidden,true,'failed thumbnail uses the honest placeholder');assert.match(thumb.parentElement.getAttribute('aria-label'),/не загрузилось/);image.dispatchEvent(new w.Event('error'));assert.match(d.querySelector('.gallery-state [role="status"]').textContent,/Не удалось/);const retry=d.querySelector('[data-action="gallery-retry"]'),src=image.getAttribute('src');assert.equal(retry.hidden,false);retry.focus();retry.click();assert.equal(image.getAttribute('src'),src,'retry keeps the exact canonical photo URL');assert.equal(thumb.getAttribute('src'),src,'explicit retry also restores the same thumbnail URL');assert.equal(thumb.loading,'eager','explicit retry can load the hidden thumbnail');thumb.dispatchEvent(new w.Event('load'));assert.equal(thumb.hidden,false);assert.equal(thumb.parentElement.getAttribute('aria-label'),'Фото 1');assert.equal(d.activeElement,next,'retry leaves a reachable stable control');assert.equal(retry.hidden,true);assert.equal(d.querySelector('.gallery-stage').getAttribute('aria-busy'),'true');
  Object.defineProperty(image,'complete',{configurable:true,value:true});Object.defineProperty(image,'naturalWidth',{configurable:true,value:800});image.dispatchEvent(new w.Event('load'));assert.equal(d.querySelector('.gallery-stage').getAttribute('aria-busy'),'false');assert.equal(d.querySelector('.gallery-state [role="status"]').textContent,'');
  next.focus();next.click();assert.equal(d.querySelector('#gallery-image'),image,'photo navigation keeps the actual image node');assert.equal(d.querySelector('.gallery-thumbs'),strip,'photo navigation keeps the thumbnail strip and its scroll');assert.equal(d.activeElement,next);assert.equal(w.history.state[historyKey].index,1,'next stores the current photo before browser Back');assert.equal(w.history.state[historyKey].id,id);
  next.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));assert.equal(w.history.state[historyKey].index,2);
  const stage=d.querySelector('.gallery-stage'),touch=new w.Event('touchstart',{bubbles:true});Object.defineProperty(touch,'touches',{value:[{clientX:190,clientY:90}]});stage.dispatchEvent(touch);const end=new w.Event('touchend',{bubbles:true});Object.defineProperty(end,'changedTouches',{value:[{clientX:70,clientY:95}]});stage.dispatchEvent(end);assert.equal(w.history.state[historyKey].index,3,'swipe stores the exact current photo');
  strip.children[23].click();assert.equal(w.history.state[historyKey].index,23);next.click();assert.equal(w.history.state[historyKey].index,0,'wraparound preserves the real photo count');assert.equal(strip.querySelectorAll('[aria-pressed="true"]').length,1);
  strip.children[7].click();await traverseHistory('back',false);assert.equal(d.querySelector('#modal').open,false);await traverseHistory('forward',true);assert.equal(d.querySelector('#modal').open,true);assert.equal(w.history.state[historyKey].index,7);assert.match(d.querySelector('[data-gallery-count]').textContent,/8 \/ 24/);const returned=d.querySelector('#gallery-image');image.onerror();assert.equal(d.querySelector('#gallery-image'),returned,'obsolete image failure cannot replace a reopened gallery');assert.equal(d.querySelector('.gallery-stage').classList.contains('photo-failed'),false,'obsolete image callback cannot mark the new gallery failed');
  await traverseHistory('back',false);assert.equal(d.querySelector('#modal').open,false);
  const selected=d.querySelector('.hotel-card [data-action="offer"][data-card-entry]');assert(selected);const selectedKey=selected.dataset.key;selected.click();await pause();await pause();
  const hero=d.querySelector('.tour-hero'),heroImage=hero.querySelector('img'),missing=hero.querySelector('.tour-photo-missing'),heroSrc=heroImage.getAttribute('src'),body=d.querySelector('#modal-body'),footer=d.querySelector('#modal-footer');assert(missing);assert.equal(missing.hidden,true);
  const bodyBefore=body.innerHTML,footerBefore=footer.innerHTML,focusBefore=d.activeElement;Object.defineProperty(heroImage,'naturalWidth',{configurable:true,value:800});heroImage.dispatchEvent(new w.Event('load'));assert.equal(body.innerHTML,bodyBefore,'pristine hero load is passive');
  const tourConditions=()=>{const el=body.cloneNode(true);el.querySelector('.tour-hero>img').remove();el.querySelector('.tour-hero>.tour-photo-missing').remove();return el.innerHTML;},conditionsBefore=tourConditions();Object.defineProperty(heroImage,'naturalWidth',{configurable:true,value:0});heroImage.dispatchEvent(new w.Event('error'));assert.equal(heroImage.hidden,true);assert.equal(missing.hidden,false);assert.match(missing.textContent,/Сбой загрузки/);assert.equal(missing.getAttribute('aria-label'),'Фото не загрузилось');assert.equal(heroImage.getAttribute('src'),heroSrc);assert.equal(tourConditions(),conditionsBefore);assert.equal(footer.innerHTML,footerBefore);assert.equal(d.activeElement,focusBefore);assert.equal(d.querySelector('#modal').open,true);const failedBody=body.innerHTML;heroImage.dispatchEvent(new w.Event('error'));assert.equal(body.innerHTML,failedBody,'duplicate error is idempotent');
  Object.defineProperty(heroImage,'naturalWidth',{configurable:true,value:800});heroImage.dispatchEvent(new w.Event('load'));assert.equal(heroImage.hidden,false);assert.equal(missing.hidden,true);assert.equal(heroImage.getAttribute('src'),heroSrc);assert.equal(body.innerHTML,bodyBefore,'actual hero recovery restores the original exact tour markup');assert.equal(footer.innerHTML,footerBefore);assert.equal(d.activeElement,focusBefore);
  await traverseHistory('back',false);assert.equal(d.querySelector('#modal').open,false);const other=[...d.querySelectorAll('.hotel-card [data-action="offer"][data-card-entry]')].find(b=>b.dataset.key!==selectedKey);assert(other,'independent exact offer exists');other.click();await pause();await pause();assert.equal(heroImage.isConnected,false);const otherBody=body.innerHTML,otherFooter=footer.innerHTML;heroImage.dispatchEvent(new w.Event('error'));heroImage.dispatchEvent(new w.Event('load'));assert.equal(body.innerHTML,otherBody,'detached prior photo cannot mutate another exact tour');assert.equal(footer.innerHTML,otherFooter);
  assert.equal(w.location.href,url);const unchangedCard=d.querySelector('.hotel-card').cloneNode(true);unchangedCard.querySelector('.current-card-selection')?.remove();assert.equal(unchangedCard.outerHTML,card,'viewing photos and passive chosen-tour strip keep every original offer/card condition');assert.deepEqual(errors,[]);assert(reads.every(p=>p.startsWith('/fixtures/')));return{width,photo_count:24,next_key_swipe_history:true,exact_retry:true,stable_dom_focus:true,passive_back_forward:true,stale_image_ignored:true,card_failed_photo_reachable:true,card_next_recovery:true,card_conditions_unchanged:true,tour_failed_photo_truthful:true,tour_recovery_exact:true,independent_tour_stale_photo_ignored:true,supplier_requests:0,lead_requests:0,browser_layout:false};
 }finally{await Promise.resolve();dom.window.close();}
}
async function verify(){const rows=[];for(const width of [360,390,430,768,1280])rows.push(await run(width),await run(width,0));for(const width of [430,1280])rows.push(await run(width,1,true));const folder=path.resolve('visual-live-evidence/hotel-gallery');fs.mkdirSync(folder,{recursive:true});fs.writeFileSync(path.join(folder,'source-receipt.json'),JSON.stringify(rows,null,2)+'\n');console.log('PASS source hotel-gallery',JSON.stringify(rows));}
verify().catch(e=>{console.error(e);process.exitCode=1;});
