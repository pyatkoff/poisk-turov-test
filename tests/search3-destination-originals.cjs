'use strict';
// Exercise the real picker, preview and DOM insertion code without image requests.
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require(process.env.ANYTOUR_QA_DOM||'jsdom');
const source=fs.readFileSync(require.resolve('../v2/visual-search/app.js'),'utf8');
function section(first,last){
 const a=source.indexOf(first),b=source.indexOf(last,a);
 assert(a>=0&&b>a,first);
 return source.slice(a,b);
}
const dom=new JSDOM('<dialog open><div id="destination-results"></div></dialog>',{url:'https://test.invalid/'});
const {document,MutationObserver}=dom.window,dialog=document.querySelector('dialog'),root=dialog.firstChild;
const microtasks=[],timers=new Map(),observed=new Map(),photoSets=new Map();
let now=0,id=0;
function advance(ms){
 const end=now+ms;
 for(;;){
  const next=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];
  if(!next)break;
  timers.delete(next[0]);now=next[1].at;next[1].fn();
 }
 now=end;
}
class IntersectionObserver{
 constructor(callback){this.callback=callback;}
 observe(img){assert(!observed.has(img),'duplicate observation');observed.set(img,this);}
 unobserve(img){observed.delete(img);}
}
function intersect(visible,...images){
 const observer=observed.get(images[0]);
 assert(observer);for(const image of images)assert.equal(observed.get(image),observer);
 observer.callback(images.map(target=>({target,isIntersecting:visible})));
}
const ctx={
 document,MutationObserver,IntersectionObserver,data:{catalog:{photoSets}},
 destinationChoice:{},destinationIds:()=>[],countryNames:{},recoveredCover:()=>null,
 icon:()=>'',hotelStarsHTML:()=>'',esc:s=>s.replaceAll('&','&amp;').replaceAll('"','&quot;'),
 queueMicrotask:fn=>microtasks.push(fn),
 setTimeout(fn,delay){timers.set(++id,{at:now+delay,fn});return id;},
 clearTimeout(key){timers.delete(key);}
};
vm.runInNewContext([
 section('function previewSet(','const operatorAssets='),
 section('const generatedRootBindings=','function renderSummary('),
 section('function destinationHotelEntries(','function renderMoreDestinationHotels(')
].join('\n'),ctx);
function render(...urls){return renderPage(0,urls);}
function renderPage(start,urls){
 // renderDestination replaces the results section even when the next
 // query matches a hotel already present in the previous list.
 root.innerHTML='<section id="destination-hotel-results"></section>';
 const hotels=urls.map((url,i)=>({id:i+1,name:'Hotel',resort:'Test',photos:url?[url]:[]}));
 const entries=ctx.destinationHotelEntries(hotels,start,hotels.length);
 ctx.paintGeneratedRoots(root.firstChild,entries);
 while(microtasks.length)microtasks.shift()();
 return [...root.querySelectorAll('img')];
}
const original='/archive/cover.JPEG?size=1200&version=2',second='/archive/other.jpg#view';
const pending=img=>assert(!img.hasAttribute('src'),'loading a full JPEG before the row settles');
try{
 const [old]=render(original);
 assert.equal(old.dataset.original,original);
 assert.equal(old.getAttribute('fetchpriority'),'low');
 intersect(true,old);advance(400);pending(old);
 const [first,survivor,other,hidden]=render(original,'/archive/staggered.jpg',second,'/archive/offscreen.jpg');
 intersect(true,first,survivor,other);
 advance(749);pending(old);pending(first);pending(other);
 advance(1);assert.equal(first.getAttribute('src'),original);pending(other);
 assert(!observed.has(first));
 intersect(false,other);advance(249);pending(survivor);
 advance(1);assert.equal(survivor.getAttribute('src'),'/archive/staggered.jpg');
 advance(2000);pending(other);pending(hidden);
 intersect(true,other);advance(749);pending(other);
 advance(1);assert.equal(other.getAttribute('src'),second);
 intersect(true,hidden);dialog.removeAttribute('open');advance(2000);pending(hidden);
 assert.equal(timers.size,0);

 dialog.setAttribute('open','');
 photoSets.set(original,'a'.repeat(32));
 const direct=['/photo.webp','/photo.png','/photo.avif','/photo.jpg.backup'];
 const [preview,...rest]=render(original,...direct,null);
 assert.equal(preview.getAttribute('src'),original);
 assert.match(preview.srcset,/-64\.webp 1x, .*?-128\.webp 2x$/);
 assert.deepEqual(rest.map(img=>img.getAttribute('src')),direct);
 assert.equal(root.querySelectorAll('[data-original]').length,0);
 assert.equal(observed.size,0);
 ctx.IntersectionObserver=undefined;
 const [fallback]=render(second);
 assert.equal(fallback.getAttribute('src'),second);
 assert.equal(fallback.getAttribute('loading'),'lazy');
 // Exercise both public picker projections, including their error handler
 // without a bootstrap. The full controller above keeps its native src.
 const compiler=fs.readFileSync(require.resolve('../scripts/build/search3-js/result-views.cjs'),'utf8');
 const mount=compiler.slice(compiler.indexOf(' function mount('),compiler.indexOf(' function load(){return prepare()'));
 for(const home of [true,false]){
  const projected=require('../scripts/build/search3-js/result-views.cjs').initialFormWork(source+'\n'+mount,home);
  const a=projected.indexOf('function destinationHotelEntries('),b=projected.indexOf('function renderMoreDestinationHotels(',a);
  assert(a>=0&&b>a);
  vm.runInNewContext(projected.slice(a,b),ctx);
  const listener="document.addEventListener('error',",start=projected.indexOf(listener+"event=>{\n const img=event.target;");
  const end=projected.indexOf('},true);',start);
  assert(start>=0&&end>start);
  ctx.homeFormOnly=home;
  const onError=vm.runInNewContext('('+projected.slice(start+listener.length,end+1)+')',ctx);
  function fail(target){
   let stopped=false;onError({target,stopPropagation(){stopped=true;}});
   return stopped;
  }
  const index=()=>photoSets.set(original,'a'.repeat(32));
  index();ctx.destinationIds=()=>[1];
  ctx.IntersectionObserver=IntersectionObserver;
  const [,discarded]=render(original,original);
  const [top,visible,below,raw]=render(original,original,original,second);
  intersect(true,discarded);
  pending(discarded);assert(!discarded.srcset);assert(!observed.has(discarded));
  assert.equal(top.srcset,preview.srcset);
  assert.equal(top.getAttribute('fetchpriority'),'high');
  assert.equal(top.getAttribute('loading'),'lazy');
  assert.equal(top.dataset.original,original);pending(top);assert(!observed.has(top));
  assert.equal(top.closest('button').getAttribute('aria-pressed'),'true');
  assert.equal(visible.closest('button').getAttribute('aria-pressed'),'false');
  assert.equal(visible.getAttribute('fetchpriority'),'low');
  intersect(true,visible,raw);
  assert.equal(visible.srcset,preview.srcset);
  pending(visible);assert(!observed.has(visible));
  assert.equal(timers.size,1,'only the unindexed JPEG needs a timer');
  intersect(false,below);pending(below);assert(!below.srcset);
  advance(749);pending(raw);
  advance(1);assert.equal(raw.getAttribute('src'),second);
  intersect(true,below);assert.equal(below.srcset,preview.srcset);pending(below);
  assert.equal(timers.size,0);
  assert.equal(observed.size,0);

  // An old image with src already has a fallback. Only a srcset-only
  // failure evicts the hint and schedules a delayed original.
  visible.src=original;
  assert(fail(visible));assert.equal(visible.getAttribute('src'),original);
  assert(!visible.srcset);assert(photoSets.has(original));assert.equal(timers.size,0);
  assert(fail(top));assert(!top.srcset);assert(!photoSets.has(original));
  assert(!top.hasAttribute('data-original'));assert.equal(timers.size,1);
  advance(749);pending(top);
  advance(1);assert.equal(top.getAttribute('src'),original);
  assert.equal(top.fetchPriority,'low');assert.equal(timers.size,0);
  assert(!fail(top));assert(top.hidden);assert.equal(timers.size,0);
  const [retry]=render(original);assert(!retry.srcset);pending(retry);
  intersect(true,retry);advance(400);intersect(false,retry);
  advance(750);pending(retry);
  dialog.removeAttribute('open');intersect(true,retry);dialog.setAttribute('open','');
  assert.equal(observed.size,0);

  index();
  const [next]=renderPage(1,[original,original]);
  assert(!next.srcset);pending(next);assert.equal(next.getAttribute('fetchpriority'),'low');
  dialog.removeAttribute('open');intersect(true,next);dialog.setAttribute('open','');
  assert(!next.srcset);pending(next);assert.equal(observed.size,0);
  for(const mode of ['closed','replaced','new-set','new-src']){
   index();const [broken]=render(original);assert(fail(broken));
   if(mode==='closed')dialog.removeAttribute('open');
   if(mode==='replaced')render('/photo.webp');
   if(mode==='new-set')broken.srcset='/replacement.webp 1x';
   if(mode==='new-src')broken.src='/replacement.png';
   advance(750);
   if(mode==='new-src')assert.equal(broken.getAttribute('src'),'/replacement.png');
   else pending(broken);
   dialog.setAttribute('open','');
   assert.equal(timers.size,0);
  }
  ctx.IntersectionObserver=undefined;
  index();
  const [native,later,plain]=render(original,original,second);
  for(const img of [native,later]){
   assert.equal(img.srcset,preview.srcset);pending(img);
   assert.equal(img.dataset.original,original);assert.equal(img.getAttribute('loading'),'lazy');
  }
  assert.equal(plain.getAttribute('src'),second);
  assert(fail(later));advance(750);assert.equal(later.getAttribute('src'),original);
  assert.equal(timers.size,0);assert.equal(observed.size,0);
 }
 console.log('PASS first indexed preview, visible rows, pagination, stale observers, delayed JPEG and 404 recovery');
}finally{dom.window.close();}
