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
function render(...urls){
 // renderDestination replaces the results section even when the next
 // query matches a hotel already present in the previous list.
 root.innerHTML='<section id="destination-hotel-results"></section>';
 const hotels=urls.map((url,i)=>({id:i+1,name:'Hotel',resort:'Test',photos:url?[url]:[]}));
 const entries=ctx.destinationHotelEntries(hotels,0,hotels.length);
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
 // Empty public forms wait for a visible row even for indexed covers.
 // The result controller above still owns its native image behaviour.
 const compiler=fs.readFileSync(require.resolve('../scripts/build/search3-js/result-views.cjs'),'utf8');
 const mount=compiler.slice(compiler.indexOf(' function mount('),compiler.indexOf(' function load(){return prepare()'));
 for(const home of [true,false]){
  const projected=require('../scripts/build/search3-js/result-views.cjs').initialFormWork(source+'\n'+mount,home);
  const a=projected.indexOf('function destinationHotelEntries('),b=projected.indexOf('function renderMoreDestinationHotels(',a);
  assert(a>=0&&b>a);
  vm.runInNewContext(projected.slice(a,b),ctx);
  ctx.IntersectionObserver=IntersectionObserver;
  const [discarded]=render(original);
  intersect(true,discarded);
  const [visible,below,raw]=render(original,original,second);
  advance(0);pending(discarded);assert(!discarded.srcset);
  intersect(true,visible,raw);advance(0);
  assert.equal(visible.getAttribute('src'),original);
  assert.equal(visible.srcset,preview.srcset);
  assert(!observed.has(visible));pending(below);assert(!below.srcset);
  advance(749);pending(raw);
  advance(1);assert.equal(raw.getAttribute('src'),second);
  intersect(true,below);intersect(false,below);advance(0);pending(below);
  intersect(true,below);advance(0);assert.equal(below.srcset,preview.srcset);
  assert.equal(observed.size,0);
  ctx.IntersectionObserver=undefined;
  const [native]=render(original);
  assert.equal(native.srcset,preview.srcset);
  assert.equal(native.getAttribute('src'),original);
 }
 console.log('PASS destination JPEG deferral, typing, scroll, close, indexed WebP and native fallback');
}finally{dom.window.close();}
