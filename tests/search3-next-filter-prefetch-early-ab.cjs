'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {gzipSync}=require('node:zlib');
const {exactAssets,startServer}=require('./search3-next-compact-calendar.cjs');
const {compile}=require('../scripts/build/search3-js/visual-entry.cjs');
const source='5216e23d6a2dc962dffaa9ef0005cf13c5800fef',release='c207301e4e20103e401511c115b682562ac1fc6d';
const app='0cd7e80b3c3f9c3ec1cb276f0273001c4f0c76cfb5fa546db91911e3d82efc77',css='0db189a9fbd6fbc74d38b71c0f79f92c7ecad4a2847151d8d3f7fe0c5e101b1a';
const scriptHashes=['64d0b7dd0225d16ed626b1a1b692e942dcb36c98ed866d30a8beec70aa4b4ae9','b5de897d470332a9498baa312e1b95731ffd1483729e63a4037e07b69068b117'];
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const screens=[{width:430,height:932,dpr:3,touch:true},{width:1280,height:720,dpr:1,touch:false}];
const networks=[{mbps:0.8,rtt:160,cpu:4},{mbps:2,rtt:80,cpu:4}];
const resourceNames=['app.js','styles.css','mobile-controls-v1.css','public-config-v1.js','public-bootstrap-v1.js',
 'fixture-data.js','search-lifecycle-v1.js','filter-panel-v1.js','flight-picker-v18.js','preview-lead.js',
 'photo-1.jpg','photo-2.jpg','home-hero-v1-680.jpg','inter-cyrillic-ext.woff2','inter-cyrillic.woff2','inter-latin.woff2'];
const date=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
const searchQuery=new URLSearchParams({scenario:'family',origin:'Москва',country:'4',from:date(14),to:date(20),
 minNights:'7',maxNights:'7',adults:'3',ages:'0,12',stars:'4|5',meals:'Всё включено',max:'240000'}).toString();


function recordPage(paths){
 const isHome=location.pathname===paths.home;
 if(!isHome&&location.pathname!==paths.search)return;
 const marks={},clickKey='search3-next-filter-prefetch-early-click',clock=()=>performance.now();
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
 return {epoch:performance.timeOrigin,marks,resources,navigation:{start:nav.startTime,responseStart:nav.responseStart,end:nav.responseEnd,
   domInteractive:nav.domInteractive,domContentLoaded:nav.domContentLoadedEventEnd},
  paint:performance.getEntriesByName('first-contentful-paint','paint')[0]?.startTime??null,
  touch:navigator.maxTouchPoints>0,width:innerWidth,height:innerHeight,dpr:devicePixelRatio,scroll:scrollY};
}
async function flow(page,origin,paths,screen,frames){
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

 if(frames)await page.screenshot({path:path.join(frames.output,frames.prefix+'home.png'),animations:'disabled'});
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

 if(frames)await page.screenshot({path:path.join(frames.output,frames.prefix+'results.png'),animations:'disabled'});
 return {home,result,cards,attributes};
}
function candidateSource(raw){
 const old = "    app.addEventListener('load',()=>{if(form.isConnected)prefetch(filter);},{once:true});";
 const guard = "if(filter&&app?.tagName==='SCRIPT'";
 assert.equal(raw.split(old).length,2);
 assert.equal(raw.split(guard).length,2);
 return raw.replace('// The filter panel blocks results. Start its hint once app.js has loaded.',
  '// Warm the filter panel at low priority while the deferred app can still be downloading.')
  .replace(guard,"if(filter&&form.isConnected&&app?.tagName==='SCRIPT'").replace(old,'    prefetch(filter);');
}

async function fixtures(nextHome,paths,compiled){
 const assets=exactAssets(nextHome);
 assert.equal(assets.appSha,app);
 assert.equal(assets.sheetSha,css);
 const bootstrapFile='visual-search/public-bootstrap-v1.js',bootPath=paths.home+bootstrapFile;
 const baselineCode=fs.readFileSync(path.join(nextHome.payload,bootstrapFile));
 assert.equal(digest(baselineCode),scriptHashes[0]);
 const beforeUrl=bootPath+'?v='+scriptHashes[0].slice(0,12),afterUrl=bootPath+'?v='+scriptHashes[1].slice(0,12);
 const replace=html=>{assert.equal(html.split(beforeUrl).length,2);return html.replace(beforeUrl,afterUrl);};
 const before={...assets,bootstrap:{path:bootPath,url:beforeUrl,code:baselineCode}};
 const after={...assets,home:replace(assets.home),search:replace(assets.search),
  bootstrap:{path:bootPath,url:afterUrl,code:Buffer.from(compiled)}};
 return {before,after};
}

async function sample(browser,server,paths,screen,net,frames){
 const origin=server.origin,context=await browser.newContext({
  viewport:{width:screen.width,height:screen.height},deviceScaleFactor:screen.dpr,
  hasTouch:screen.touch,isMobile:screen.touch,reducedMotion:'reduce',serviceWorkers:'block',
  proxy:{server:origin,bypass:'127.0.0.1'}
 });
 try{
  const page=await context.newPage(),unexpected=[],errors=[],filterRequests=new Map();
  const filterPath=paths.home+'visual-search/filter-panel-v1.js';
  page.on('request',request=>{
   const url=new URL(request.url());
   if(url.origin!==origin||request.method()!=='GET')unexpected.push([request.method(),url.origin,url.pathname]);
  });
  page.on('pageerror',error=>errors.push(error.message));
  const client=await context.newCDPSession(page);
  client.on('Network.requestWillBeSent',event=>{
   const url=new URL(event.request.url);
   if(url.origin===origin&&url.pathname===filterPath)filterRequests.set(event.requestId,{
    page:new URL(event.documentURL).pathname,start:event.timestamp,priority:event.request.initialPriority,initiator:event.initiator.type
   });
  });
  client.on('Network.loadingFinished',event=>{
   const row=filterRequests.get(event.requestId);
   if(row)Object.assign(row,{finish:event.timestamp,transferred:event.encodedDataLength});
  });
  client.on('Network.loadingFailed',event=>{
   const row=filterRequests.get(event.requestId);
   if(row)Object.assign(row,{finish:event.timestamp,canceled:!!event.canceled,error:event.errorText});
  });
  await client.send('Network.enable');
  await client.send('Network.emulateNetworkConditions',{
   offline:false,latency:net.rtt,downloadThroughput:net.mbps*125000,uploadThroughput:net.mbps*125000,
   connectionType:'cellular3g'
  });
  await client.send('Emulation.setCPUThrottlingRate',{rate:net.cpu});
  await page.addInitScript(recordPage,paths);
  const view=await flow(page,origin,paths,screen,frames);
  const {home,result}=view;
  assert(result.resources['filter-panel-v1.js']);
  const trace=[...filterRequests.values()];
  assert(trace.some(item=>item.page===paths.home),'filter warmup before navigation');
  assert(trace.some(item=>item.page===paths.search),'result uses the filter module');
  assert(result.epoch>=home.epoch);
  assert.equal(result.resources['public-bootstrap-v1.js'].transferred,0);
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  assert.deepEqual(server.rejected,[]);
  return {view,trace};
 }finally{await context.close();}
}

function values(sample){
 const {home,result}=sample.view;
 return {button:home.marks.visible,homeFcp:home.paint,
  firstCard:result.marks.visible-result.marks.clickRelative,
  photo:result.marks.photoFrame-result.marks.clickRelative,
  journeyCard:result.epoch-home.epoch+result.marks.visible,
  journeyPhoto:result.epoch-home.epoch+result.marks.photoFrame,
  appEnd:home.resources['app.js'].end,
  filterEnd:result.resources['filter-panel-v1.js'].end};
}
function midpoint(vals){
 const sorted=vals.slice().sort((a,b)=>a-b),i=Math.floor(sorted.length/2);
 return sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2;
}
function comparison(pairs){
 return Object.fromEntries(Object.keys(values(pairs[0].before)).map(key=>{
  const before=pairs.map(pair=>values(pair.before)[key]),after=pairs.map(pair=>values(pair.after)[key]);
  const diffs=before.map((value,i)=>after[i]-value);
  return [key,{before:midpoint(before),after:midpoint(after),paired:midpoint(diffs),
   min:Math.min(...diffs),max:Math.max(...diffs),faster:diffs.filter(value=>value<0).length}];
 }));
}

module.exports=async function benchmarkFilterWarmup(browser,nextHome,output){
 const root=path.resolve(__dirname,'..');
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'});
 const changed=git('diff','--name-only',release,'HEAD').trim().split('\n').sort();
 assert.deepEqual(changed,['tests/search3-entry-owner-browser.cjs','tests/search3-next-compact-calendar.cjs','tests/search3-next-filter-prefetch-early-ab.cjs']);
 const raw=git('show',release+':v2/visual-search/public-bootstrap-v1.js');
 assert.equal(digest(raw),'7707879e2b69dffc98a5723564bf040c6c69386db3ccecb5c5bfe8ba9f98f05a');
 const patched=candidateSource(raw);
 assert.equal(digest(patched),'943f6e7fd6b6dc8871f1beafbabe6a8140c968195b740288cfc465ef81d73cdc');
 const compiled=await compile(patched);
 assert.equal(digest(compiled),scriptHashes[1]);
 const paths={home:nextHome.prefix+'/',search:nextHome.prefix+'/poisk-turov/'};
 const options={cacheInterFonts:true};
 const variants=await fixtures(nextHome,paths,compiled);
 const before=await startServer(nextHome,variants.before,paths,options);
 try{
  const after=await startServer(nextHome,variants.after,paths,options);
  try{
   const servers={before,after},groups=[],frames=[];
   for(const net of networks)for(const screen of screens){
    const pairs=[];
    for(let i=0;i<7;i++){
     const order=i%2?['after','before']:['before','after'],pair={order};
     for(const mode of order)pair[mode]=await sample(browser,servers[mode],paths,screen,net);
     assert.deepEqual(pair.before.view.cards,pair.after.view.cards);
     assert.deepEqual(pair.before.view.attributes,pair.after.view.attributes);
     if(i)pairs.push(pair);
    }
    const summary=comparison(pairs);
    const filterHits=Object.fromEntries(['before','after'].map(mode=>[
     mode,pairs.filter(pair=>pair[mode].view.result.resources['filter-panel-v1.js'].transferred===0).length]));
    groups.push({screen,net,pairs,summary,filterHits});
    console.log('SEARCH3_FILTER_PREFETCH_EARLY '+JSON.stringify({screen,net,summary,filterHits}));
   }
   for(const screen of screens)for(const mode of ['before','after']){
    const prefix='canonical-next-filter-prefetch-early-'+screen.width+'x'+screen.height+'-'+mode+'-';
    await sample(browser,servers[mode],paths,screen,networks[1],{output,prefix});
    frames.push({screen,mode,home:prefix+'home.png',results:prefix+'results.png'});
   }
   fs.writeFileSync(path.join(output,'canonical-next-filter-prefetch-early-ab.json'),JSON.stringify({
    source,release,runner:process.env.SEARCH3_SOURCE_SHA,browser:browser.version(),app,css,scriptHashes,
    gzip:Object.values(variants).map(item=>gzipSync(item.bootstrap.code).length),groups,frames
   },null,2)+'\n');
  }finally{await after.close();}
 }finally{await before.close();}
};
