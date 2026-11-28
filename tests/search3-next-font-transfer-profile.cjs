'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {exactAssets,startServer}=require('./search3-next-compact-calendar.cjs');
const source='5216e23d6a2dc962dffaa9ef0005cf13c5800fef',release='c207301e4e20103e401511c115b682562ac1fc6d';
const app='0cd7e80b3c3f9c3ec1cb276f0273001c4f0c76cfb5fa546db91911e3d82efc77',css='0db189a9fbd6fbc74d38b71c0f79f92c7ecad4a2847151d8d3f7fe0c5e101b1a';
const screens=[{width:430,height:932,dpr:3,touch:true},{width:1280,height:720,dpr:1,touch:false}];
const net={mbps:0.8,rtt:160,cpu:4};
const resourceNames=['app.js','styles.css','mobile-controls-v1.css','public-config-v1.js','public-bootstrap-v1.js',
 'fixture-data.js','search-lifecycle-v1.js','filter-panel-v1.js','flight-picker-v18.js','preview-lead.js',
 'photo-1.jpg','photo-2.jpg','home-hero-v1-680.jpg','inter-cyrillic-ext.woff2','inter-cyrillic.woff2','inter-latin.woff2'];
const date=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
const searchQuery=new URLSearchParams({scenario:'family',origin:'Москва',country:'4',from:date(14),to:date(20),
 minNights:'7',maxNights:'7',adults:'3',ages:'0,12',stars:'4|5',meals:'Всё включено',max:'240000'}).toString();


function recordPage(paths){
 const isHome=location.pathname===paths.home;
 if(!isHome&&location.pathname!==paths.search)return;
 const marks={},clickKey='search3-next-font-transfer-click',clock=()=>performance.now();
 window.nextLoadAttribution=marks;
 const active='#search-form .search-submit:not([disabled])';
 const mark=(key)=>{marks[key]??=clock();};
 document.addEventListener('load',event=>{
  const el=event.target;
  if(el?.tagName==='SCRIPT'&&el.src&&new URL(el.src).pathname.endsWith('/visual-search/app.js'))mark('appLoad');
 },true);
 if(isHome)document.addEventListener('click',event=>{
  if(event.isTrusted&&event.target.closest?.(active))sessionStorage.setItem(clickKey,String(performance.timeOrigin+clock()));
 },true);
 else marks.clickRelative=Number(sessionStorage.getItem(clickKey))-performance.timeOrigin;

 let adapter;
 Object.defineProperty(window,'AnyTourPrototypeData',{
  configurable:true,get:()=>adapter,set(data){
   const descriptors=Object.getOwnPropertyDescriptors(data);
   const method=isHome?'init':'search',descriptor=descriptors[method];
   if(typeof descriptor?.value!=='function'){adapter=data;return;}
   const invoke=descriptor.value;
   descriptors[method]={...descriptor,value:isHome?function(...args){
    mark('catalogStart');
    return Promise.resolve(Reflect.apply(invoke,this,args)).then(value=>{mark('catalogReady');return value;});
   }:function(query,emit,...args){
    mark('searchStart');
    return Reflect.apply(invoke,this,[query,event=>{
     if(event?.type==='results'&&event.hotels?.length)mark('firstPacket');
     return emit(event);
    },...args]);
   }};
   adapter=Object.freeze(Object.create(Object.getPrototypeOf(data),descriptors));
  }
 });
 const target=isHome?active:'#cards .hotel-card h3';
 let pending=false,photoStarted=false;
 function readyTarget(){
  const element=document.querySelector(target);
  if(!element||element.closest('[hidden],[inert]'))return null;
  if(isHome&&element.closest('#search-form')?.getAttribute('aria-busy')==='true')return null;
  if(!isHome&&!element.closest('.hotel-card').querySelector('.starting-price strong')?.textContent)return null;
  return element;
 }
 function photo(){
  if(photoStarted)return;
  const image=document.querySelector('#cards .hotel-card .hotel-image');
  if(!image||!image.complete||!image.naturalWidth)return;
  photoStarted=true;
  mark('photoLoaded');
  image.decode().then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
   const rect=image.getBoundingClientRect();
   if(rect.width>0&&rect.height>0&&rect.bottom>0&&rect.top<innerHeight)mark('photoFrame');
  })),()=>{marks.photoError=true;});
 }
 if(!isHome)document.addEventListener('load',event=>{
  if(event.target?.matches?.('#cards .hotel-card .hotel-image'))photo();
 },true);
 function check(){
  if(!isHome)photo();
  if(pending||!readyTarget())return;
  mark('domReady');pending=true;
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
   const el=readyTarget(),box=el?.getBoundingClientRect();
   const hit=box&&document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
   if(!box||box.width<=0||box.height<=0||box.top<0||box.bottom>innerHeight+1||!el.contains(hit)){
    pending=false;requestAnimationFrame(check);return;
   }
   mark('visible');observer.disconnect();
  }));
 }
 const observer=new MutationObserver(check);
 observer.observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','aria-busy','hidden']});
}

function readPage(tracked){
 const marks=window.nextLoadAttribution;
 const nav=performance.getEntriesByType('navigation')[0];
 const resources=Object.fromEntries(performance.getEntriesByType('resource').flatMap(row=>{
  const name=new URL(row.name).pathname.split('/').pop();
  if(!tracked.includes(name))return [];
  return [[name,{start:row.startTime,responseStart:row.responseStart,end:row.responseEnd,encoded:row.encodedBodySize,transferred:row.transferSize}]];
 }));
 return {marks,resources,navigation:{start:nav.startTime,responseStart:nav.responseStart,end:nav.responseEnd,
   domInteractive:nav.domInteractive,domContentLoaded:nav.domContentLoadedEventEnd},
  paint:performance.getEntriesByName('first-contentful-paint','paint')[0]?.startTime??null,
  touch:navigator.maxTouchPoints>0,width:innerWidth,height:innerHeight,dpr:devicePixelRatio,scroll:scrollY};
}
async function flow(page,origin,paths,screen){
 const request=await page.goto(origin+paths.home+'?'+searchQuery,{waitUntil:'commit'});
 assert.equal(request.status(),200);
 await page.waitForFunction(()=>window.nextLoadAttribution?.visible>0&&window.nextLoadAttribution?.appLoad>0&&
  performance.getEntriesByName('first-contentful-paint','paint').length>0,{},{timeout:22000});
 const home=await page.evaluate(readPage,resourceNames);
 assert.equal(home.width,screen.width);assert.equal(home.height,screen.height);assert.equal(home.touch,screen.touch);
 assert.equal(home.dpr,screen.dpr);
 assert(home.marks.catalogReady>=home.marks.catalogStart);
 for(const name of ['app.js','styles.css'])assert(home.resources[name].encoded>0,name);
 assert.equal(await page.locator('#quick-meal + #quick-budget').count(),1);
 const button=page.locator('#search-form .search-submit');
 await Promise.all([page.waitForURL(url=>url.pathname===paths.search,{timeout:10000}),screen.touch?button.tap():button.click()]);
 await page.waitForFunction(()=>window.nextLoadAttribution?.visible>0&&window.nextLoadAttribution?.photoFrame>0&&window.nextLoadAttribution?.appLoad>0,{},{timeout:26000});
 const result=await page.evaluate(readPage,resourceNames);
 const attributes=await page.locator('#cards .hotel-card').first().evaluate(card=>({
  hero:card.querySelector('.hotel-image').getAttribute('fetchpriority'),loading:card.querySelector('.hotel-image').getAttribute('loading'),
  thumbs:[...card.querySelectorAll('.card-thumb img')].map(img=>img.getAttribute('fetchpriority'))
 }));
 const cards=await page.locator('#cards .hotel-card').evaluateAll(nodes=>nodes.map(node=>[
  node.id,node.querySelector('h3')?.textContent,node.querySelector('.starting-price strong')?.textContent
 ]));
 const url=new URL(page.url());
 assert.equal(url.searchParams.get('max'),'240000');
 assert(cards[0]?.[2]);assert.equal(result.scroll,0);
 assert(result.marks.firstPacket>=result.marks.searchStart);
 assert(result.marks.photoFrame>=result.marks.photoLoaded);
 assert(result.marks.clickRelative<0);
 assert.equal(result.resources['app.js'].transferred,0);
 assert.equal(result.resources['styles.css'].transferred,0);
 return {home,result,cards,attributes};
}
async function sample(browser,server,paths,screen,omitFonts){
 const origin=server.origin,context=await browser.newContext({
  viewport:{width:screen.width,height:screen.height},deviceScaleFactor:screen.dpr,
  hasTouch:screen.touch,isMobile:screen.touch,reducedMotion:'reduce',serviceWorkers:'block',
  proxy:{server:origin,bypass:'127.0.0.1'}
 });
 try{
  const page=await context.newPage(),unexpected=[],errors=[],events=new Map();
  const fontPath=paths.home+'visual-search/assets/';
  const isFont=url=>url.origin===origin&&url.pathname.startsWith(fontPath)&&/\/inter-(?:cyrillic(?:-ext)?|latin)\.woff2$/.test(url.pathname);
  page.on('request',request=>{
   const url=new URL(request.url());
   if(url.origin!==origin||request.method()!=='GET')unexpected.push([request.method(),url.origin,url.pathname]);
  });
  page.on('pageerror',error=>errors.push(error.message));
  const client=await context.newCDPSession(page);
  client.on('Network.requestWillBeSent',event=>{
   const url=new URL(event.request.url);
   if(isFont(url))events.set(event.requestId,{name:url.pathname.split('/').at(-1),start:event.timestamp,
    page:new URL(event.documentURL).pathname,priority:event.request.initialPriority});
  });
  client.on('Network.loadingFinished',event=>{
   const row=events.get(event.requestId);
   if(row)Object.assign(row,{finish:event.timestamp,transferred:event.encodedDataLength});
  });
  client.on('Network.loadingFailed',event=>{
   const row=events.get(event.requestId);
   if(row)Object.assign(row,{error:event.errorText,blocked:event.blockedReason??null});
  });
  await client.send('Network.enable');
  await client.send('Network.emulateNetworkConditions',{
   offline:false,latency:net.rtt,downloadThroughput:net.mbps*125000,uploadThroughput:net.mbps*125000,
   connectionType:'cellular3g'
  });
  await client.send('Emulation.setCPUThrottlingRate',{rate:net.cpu});
  if(omitFonts)await client.send('Network.setBlockedURLs',{urls:[origin+fontPath+'inter-*.woff2*']});
  await page.addInitScript(recordPage,paths);
  const view=await flow(page,origin,paths,screen);
  const post=await page.evaluate(async()=>{
   await document.fonts.ready;
   return [...document.fonts].filter(font=>font.family.replace(/['"]/g,'')==='Inter')
    .map(font=>({unicodeRange:font.unicodeRange,status:font.status}));
  });
  const traces=[...events.values()];
  if(omitFonts){
   assert(traces.every(row=>!row.transferred),'no Inter transferred in positive control');
   assert(post.some(font=>font.status==='error'),'an actual Inter load was blocked');
  }else{
   assert(traces.some(row=>row.transferred>0),'real Inter transfer in the baseline');
   assert(post.some(font=>font.status==='loaded'),'Inter is loaded on results');
  }
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  assert.deepEqual(server.rejected,[]);
  return {view,post,traces};
 }finally{await context.close();}
}

function values(sample){
 const {home,result}=sample.view;
 return {button:home.marks.visible,homeFcp:home.paint,firstCard:result.marks.visible-result.marks.clickRelative,
  photo:result.marks.photoFrame-result.marks.clickRelative,appEnd:home.resources['app.js'].end};
}
function midpoint(vals){
 const sorted=vals.slice().sort((a,b)=>a-b),i=Math.floor(sorted.length/2);
 return sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2;
}
function comparison(pairs){
 return Object.fromEntries(Object.keys(values(pairs[0].baseline)).map(key=>{
  const before=pairs.map(pair=>values(pair.baseline)[key]),after=pairs.map(pair=>values(pair.control)[key]);
  const diffs=before.map((value,i)=>after[i]-value);
  return [key,{before:midpoint(before),control:midpoint(after),paired:midpoint(diffs),
   min:Math.min(...diffs),max:Math.max(...diffs),faster:diffs.filter(value=>value<0).length}];
 }));
}

module.exports=async function profileFontTransfer(browser,nextHome,output){
 const root=path.resolve(__dirname,'..');
 const changed=execFileSync('git',['diff','--name-only',release,'HEAD'],{cwd:root,encoding:'utf8'}).trim().split('\n').sort();
 assert.deepEqual(changed,['tests/search3-entry-owner-browser.cjs','tests/search3-next-compact-calendar.cjs','tests/search3-next-font-transfer-profile.cjs']);
 const assets=exactAssets(nextHome),paths={home:nextHome.prefix+'/',search:nextHome.prefix+'/poisk-turov/'};
 assert.equal(assets.appSha,app);
 assert.equal(assets.sheetSha,css);
 const server=await startServer(nextHome,assets,paths,{cacheInterFonts:true});
 try{
  const groups=[];
  for(const screen of screens){
   const pairs=[];
   for(let i=0;i<7;i++){
    const order=i%2?['control','baseline']:['baseline','control'],pair={order};
    for(const mode of order)pair[mode]=await sample(browser,server,paths,screen,mode==='control');
    assert.deepEqual(pair.baseline.view.cards,pair.control.view.cards);
    assert.deepEqual(pair.baseline.view.attributes,pair.control.view.attributes);
    if(i) pairs.push(pair);
   }
   const summary=comparison(pairs);
   groups.push({screen,pairs,summary});
   console.log('SEARCH3_FONT_TRANSFER '+JSON.stringify({screen,summary}));
  }
  fs.writeFileSync(path.join(output,'canonical-next-font-transfer-profile.json'),JSON.stringify({
   source,release,runner:process.env.SEARCH3_SOURCE_SHA,browser:browser.version(),app,css,net,groups
  },null,2)+'\n');
 }finally{await server.close();}
};
