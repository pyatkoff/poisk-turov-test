'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {gzipSync}=require('node:zlib');
const {execFileSync}=require('node:child_process');
const {compile}=require('../scripts/build/search3-js/visual-entry.cjs');
const {exactAssets,startServer}=require('./search3-next-compact-calendar.cjs');
const source='5216e23d6a2dc962dffaa9ef0005cf13c5800fef',release='c207301e4e20103e401511c115b682562ac1fc6d';
const app='0cd7e80b3c3f9c3ec1cb276f0273001c4f0c76cfb5fa546db91911e3d82efc77',hotel='8327b9babbdde070b17bd2684e93032a9b2ace00f2e1e7056d3f02d1ee5da3a7',css='0db189a9fbd6fbc74d38b71c0f79f92c7ecad4a2847151d8d3f7fe0c5e101b1a';
const screens=[{width:430,height:932,dpr:3,touch:true},{width:1280,height:720,dpr:1,touch:false}];
const network={mbps:2,rtt:80,cpu:4};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const target='#hotel-900001 h3 [data-action="hotel-details"]';
const chosen='[data-action="select-hotel-offer"][data-key="demo-flight-24"]';
const future=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
const searchQuery=new URLSearchParams({scenario:'family',searched:'1',origin:'Москва',country:'4',from:future(14),to:future(20),minNights:'7',maxNights:'7',adults:'3',ages:'0,12',stars:'4|5',meals:'Всё включено',max:'240000'});

function makeContent(file){
 const text=fs.readFileSync(file,'utf8');
 const paragraphs=[...text.matchAll(/<p(?:\s[^>]*)?>([^<]+)<\/p>/g)].map(match=>match[1].replace(/\s+/g,' ').trim())
  .filter(entry=>entry.length>=100&&entry.length<=700);
 assert(paragraphs.length>=14,'saved hotel page must contain enough plain text');
 const description=paragraphs.slice(0,12).join(' ');
 const section=(from,count)=>paragraphs.slice(from,from+count);
 const hotelInformation={
  infrastructure:{beach:section(3,3),territory:section(6,3)},
  services:{available:section(1,4),inRoom:section(4,3),child:section(7,3),animation:section(8,3),free:section(10,2),servicesPay:section(11,3)},
  meals:section(2,2),roomTypes:section(12,2)
 };
 const descriptionSections=section(6,8).map((text,index)=>({label:'Сведения об отеле '+(index+1),text}));
 return {description,hotelInformation,descriptionSections};
}


function installFixture({route,offerCount,content}){
 if(location.pathname!==route)return;
 function enrichHotel(event,content,offerCount){
  if(event?.type!=='results')return event;
  const original=event.hotels.find(row=>row.id===900001),seed=original?.offers?.[0];
  if(!seed)throw Error('missing saved family offer');
  const offers=[seed,...Array.from({length:offerCount-1},(_,index)=>({...seed,
   key:'profile-room-'+(index+1),room:'Учебный номер '+(1+Math.floor(index/3)),total:seed.total+(index+1)*100}))];
  return {...event,hotels:event.hotels.map(row=>row===original?{...row,offers,raw:content?{...row.raw,...content}:row.raw}:row)};
 }

 let adapter;
 window.hotelLongProfileStages=[];
 window.hotelLongMounts=[];
 Object.defineProperty(window,'AnyTourPrototypeData',{
  configurable:true,get:()=>adapter,set(data){
   const descriptors=Object.getOwnPropertyDescriptors(data),search=descriptors.search?.value;
   if(typeof search!=='function'){adapter=data;return;}
   descriptors.search={...descriptors.search,value(query,emit,...rest){
    return Reflect.apply(search,this,[query,event=>emit(enrichHotel(event,content,offerCount)),...rest]);
   }};
   adapter=Object.freeze(Object.create(Object.getPrototypeOf(data),descriptors));
  }
 });
 let owner;
 Object.defineProperty(window,'AnyTourHotelDetails',{
  configurable:true,get:()=>owner,set(value){
   if(typeof value?.create!=='function'){owner=value;return;}
   owner=Object.freeze({...value,create(...params){
    const instance=Reflect.apply(value.create,value,params);
    return Object.freeze({...instance,openHotelDetails(...args){
     const start=performance.now();
     const offers=Reflect.apply(instance.openHotelDetails,instance,args);
     window.hotelLongMounts.push({start,end:performance.now(),offers:offers.length});
     return offers;
    }});
   }});
  }
 });
}

function capture({assetPath,target,chosen,label}){
 const phase='s3-room-layout/'+label;
 const modal=document.querySelector('#modal'),content=modal.querySelector('#modal-body');
 const data=window.hotelLongOpen={};
 const observer=new MutationObserver(()=>{
  if(!modal.open)return;
  if(data.shellDOM===undefined&&content.querySelector('.hotel-section-nav')){
   data.shellDOM=performance.now()-data.click;
   requestAnimationFrame(()=>requestAnimationFrame(()=>{data.shellFrame=performance.now()-data.click;}));
  }
  const row=content.querySelector(chosen);
  if(!row||row.disabled||!content.querySelector('#hotel-rooms-heading'))return;
  data.roomsDOM=performance.now()-data.click;
  observer.disconnect();
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
   const asset=performance.getEntriesByType('resource').find(x=>new URL(x.name).pathname===assetPath);
   if(asset)data.asset={start:asset.startTime-data.click,response:asset.responseStart-data.click,end:asset.responseEnd-data.click,encoded:asset.encodedBodySize,decoded:asset.decodedBodySize};
   data.mounts=window.hotelLongMounts.filter(x=>x.start>=data.click).map(x=>({start:x.start-data.click,end:x.end-data.click,offers:x.offers}));
   data.phases=window.hotelLongProfileStages.filter(x=>x.start>=data.click).map(x=>({name:x.name,ms:x.end-x.start}));
   data.facts=content.querySelectorAll('.hotel-information-sections .hotel-fact-section').length;
   data.description=Array.from(content.querySelectorAll('.hotel-description-preview .hotel-detail-copy'),p=>p.textContent.length).reduce((sum,n)=>sum+n,0);
   data.roomRows=content.querySelectorAll('.room-offer-choice').length;
   data.roomsFrame=performance.now()-data.click;
   performance.mark(phase+'/ready');
  }));
 });
 function begin(event){
  if(!event.isTrusted||!event.target.closest(target))return;
  data.click=performance.now();
  performance.mark(phase+'/click');
  observer.observe(modal,{attributes:true,childList:true,subtree:true,characterData:true});
  document.removeEventListener('click',begin,true);
 }
 document.addEventListener('click',begin,true);
}

async function sample(browser,server,route,screen,offerCount,content,probe){
 const context=await browser.newContext({viewport:{width:screen.width,height:screen.height},deviceScaleFactor:screen.dpr,
  hasTouch:screen.touch,isMobile:screen.touch,reducedMotion:'reduce',serviceWorkers:'block',proxy:{server:server.origin,bypass:'127.0.0.1'}});
 const assetPath=route.home+'visual-search/hotel-details-v1.js',page=await context.newPage();
 const errors=[],invalid=[],requests=[];
 const trace=await browser.newBrowserCDPSession();
 page.on('request',request=>{
  const uri=new URL(request.url());
  if(uri.origin!==server.origin||request.method()!=='GET')invalid.push([request.method(),uri.origin,uri.pathname]);
  if(uri.pathname===assetPath)requests.push(uri.searchParams.get('v'));
 });
 page.on('pageerror',error=>errors.push(error.message));
 const action=locator=>screen.touch?locator.tap():locator.click();
 const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 try{
  if(probe)await page.route(url=>url.origin===server.origin&&url.pathname===assetPath,route=>route.fulfill({status:200,contentType:'application/javascript',body:probe}));
  await page.addInitScript(installFixture,{route:route.search,offerCount,content});
  const cdp=await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:network.cpu});
  assert.equal((await page.goto(server.origin+route.search+'?'+searchQuery,{waitUntil:'domcontentloaded'})).status(),200);
  const entry=page.locator(target);
  await entry.waitFor();
  assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio,navigator.maxTouchPoints>0,window.V2_CONFIG?.api,window.V2_CONFIG?.anexApi]),[screen.width,screen.height,screen.dpr,screen.touch,null,null]);
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(requests.length,0);
  assert.equal(await page.evaluate(()=>Boolean(window.AnyTourHotelDetails)),false);
  if(!probe){
   const speed=network.mbps*1e6/8;
   await cdp.send('Network.enable');
   await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:network.rtt,downloadThroughput:speed,uploadThroughput:speed});
  }
  const open=async cold=>{
   await entry.scrollIntoViewIfNeeded();
   await settle();
   const label=cold?'cold':'repeat';
   await page.evaluate(capture,{assetPath,target,chosen,label});
   const finish=await tracing(trace);
   let summary;
   try{
    await action(entry);
    await page.waitForFunction(()=>Number.isFinite(window.hotelLongOpen?.roomsFrame)&&Number.isFinite(window.hotelLongOpen?.shellFrame),null,{timeout:12000});
   }finally{summary=await finish(label);}
   const data=await page.evaluate(()=>window.hotelLongOpen);
   data.trace=summary;
   assert(data.shellDOM>=0&&data.roomsDOM>=data.shellDOM&&data.roomsFrame>=data.roomsDOM&&data.shellFrame>=data.shellDOM);
   assert.deepEqual(requests,[hotel.slice(0,12)]);
   assert.equal(data.mounts.length,1);
   assert.equal(data.mounts[0].offers,offerCount);
   assert.equal(data.roomRows,offerCount);
   if(content){assert(data.description>=content.description.length*0.9);assert(data.facts>=10);}
   if(!probe){assert.equal(data.phases.length,0);
    if(cold){assert(data.asset.start>=0&&data.asset.end>=data.asset.start&&data.asset.encoded>0&&data.asset.decoded>data.asset.encoded);}
    else assert(data.asset.end<0);}
   if(probe)assert(data.trace.stages.some(item=>item.name==='mount'));
   return data;
  };
  const close=async()=>{
   await action(page.locator('#modal [data-action="close-modal"]').first());
   await page.waitForFunction(()=>!document.querySelector('#modal').open);
   await settle();
  };
  const cold=await open(true);
  await close();
  const repeat=await open(false);
  assert.deepEqual(invalid,[]);
  assert.deepEqual(errors,[]);
  assert.deepEqual(server.rejected,[]);
  return {cold,repeat};
 }finally{await trace.detach();await context.close();}
}

const marker='s3-room-layout/';
function surround(source,name,label,endHint='\nfunction '){
 const start=source.indexOf('\nfunction '+name+'(');
 const body=source.indexOf('{\n',start);
 const end=source.indexOf(endHint,body);
 assert(start>=0&&body>start&&end>body&&source.slice(body,end).trimEnd().endsWith('}'),name);
 const close=source.lastIndexOf('}',end-1);
 return source.slice(0,body+2)+' performance.mark('+JSON.stringify(marker+label+'/begin')+');try{\n'+source.slice(body+2,close)+
  '}finally{performance.mark('+JSON.stringify(marker+label+'/end')+');}\n'+source.slice(close);
}
function instrumentApp(source){
 for(const [owner,label]of [['showModal','shell'],['rememberUIRoute','history'],['syncHotelSectionNavigation','nav'],['positionHotelRooms','scroll-to-rooms']]){
  const end=owner==='positionHotelRooms'?'\nlet renderedCardLimit':undefined;
  source=surround(source,owner,label,end);
 }
 return source;
}
function instrumentHotel(source){
 source=surround(source,'hotelProfileHTML','profile');
 source=surround(source,'renderHotelRooms','rooms');
 return surround(source,'openHotelDetails','mount','\nreturn {openHotelDetails,');
}
function report(events,label){
 const startName=marker+label+'/click',endName=marker+label+'/ready';
 const marks=events.filter(event=>event.name===startName);
 assert.equal(marks.length,1);
 const start=marks[0];
 const same=event=>event.pid===start.pid&&event.tid===start.tid;
 const ends=events.filter(event=>same(event)&&event.name===endName&&event.ts>=start.ts);
 assert.equal(ends.length,1);
 const end=ends[0],active=events.filter(event=>same(event)&&event.ts>=start.ts&&event.ts<=end.ts).sort((a,b)=>a.ts-b.ts);
 const intervals=[],stack=new Map();
 for(const event of active){
  const mark=event.name?.startsWith(marker)&&event.name.slice(marker.length).match(/^([a-z-]+)\/(begin|end)$/);
  if(!mark)continue;
  const [label,edge]=mark.slice(1);
  if(edge==='begin'){
   assert(!stack.has(label),'same owner entered twice '+label);
   stack.set(label,event.ts);
  }else{
   const first=stack.get(label);assert(Number.isFinite(first)&&event.ts>=first,label);
   intervals.push({label,start:first,end:event.ts});
   stack.delete(label);
  }
 }
 assert.equal(stack.size,0);
 const ms=us=>us/1000;
 const timeline=[];
 for(const event of active){
  if(!['Layout','UpdateLayoutTree'].includes(event.name)||!['X','B','E'].includes(event.ph))continue;
  if(event.ph!=='X')throw Error('Unexpected split layout trace event');
  assert(Number.isFinite(event.dur)&&event.dur>=0);
  const enclosing=intervals.filter(i=>event.ts>=i.start&&event.ts+event.dur<=i.end).sort((a,b)=>(a.end-a.start)-(b.end-b.start));
  const frames=event.args?.beginData?.stackTrace??event.args?.data?.stackTrace??[];
  const callstack=Array.isArray(frames)?frames.slice(0,4).map(f=>({name:String(f.functionName??'').slice(0,96),line:Number.isFinite(f.lineNumber)?f.lineNumber:null})): [];
  timeline.push({type:event.name,at:ms(event.ts-start.ts),ms:ms(event.dur),within:enclosing.map(i=>i.label),callstack});
 }
 assert(timeline.some(point=>point.type==='Layout'));
 return {clickToReady:ms(end.ts-start.ts),timeline,stages:intervals.map(i=>({name:i.label,at:ms(i.start-start.ts),ms:ms(i.end-i.start)}))};
}

async function tracing(session){
 const events=[];
 const collect=batch=>{for(const value of batch.value)if(value.name?.startsWith(marker)||value.name==='Layout'||value.name==='UpdateLayoutTree')events.push(value);};
 session.on('Tracing.dataCollected',collect);
 await session.send('Tracing.start',{transferMode:'ReportEvents',traceConfig:{includedCategories:['devtools.timeline','blink.user_timing','disabled-by-default-devtools.timeline.stack'],recordMode:'recordUntilFull'}});
 return async label=>{
  let timeout;
  try{
   const completed=new Promise((resolve,reject)=>{session.once('Tracing.tracingComplete',resolve);timeout=setTimeout(()=>reject(Error('Chrome trace did not complete')),15000);timeout.unref();});
   await session.send('Tracing.end');
   const signal=await completed;
   assert.equal(signal.dataLossOccurred,false);
   return report(events,label);
  }finally{
   clearTimeout(timeout);
   session.off('Tracing.dataCollected',collect);
  }
 };
}
module.exports=async function profileHotelLayout(browser,nextHome,output){
 const root=path.resolve(__dirname,'..'),assets=exactAssets(nextHome);
 assert.equal(assets.appSha,app);assert.equal(assets.sheetSha,css);
 const files=execFileSync('git',['diff','--name-only',release,'HEAD'],{cwd:root,encoding:'utf8'}).trim().split('\n').sort();
 assert.deepEqual(files,['tests/search3-entry-owner-browser.cjs','tests/search3-next-hotel-layout-callsite.cjs']);
 const rawApp=execFileSync('git',['show',source+':v2/visual-search/app.js'],{cwd:root,encoding:'utf8'});
 const rawHotel=execFileSync('git',['show',source+':v2/visual-search/hotel-details-v1.js'],{cwd:root,encoding:'utf8'});
 assert.equal(sha(await compile(rawApp,{privateFunctions:true})),app);
 assert.equal(sha(await compile(rawHotel)),hotel);
 assert.equal(sha(fs.readFileSync(path.join(nextHome.payload,'visual-search/hotel-details-v1.js'))),hotel);
 const appProbe=await compile(instrumentApp(rawApp),{privateFunctions:true}),ownerProbe=await compile(instrumentHotel(rawHotel));
 const probes=['eb63c84934ad45c452654706434af78d74472f0ed67114178d9ac5ddba63a27d','d98f2f7d52102e4c904ae2dac1703886864372ccad8e558d4cb9f75ffc236212'];
 assert.deepEqual([sha(appProbe),sha(ownerProbe)],probes);
 const appUrl=assets.appUrl.replace(app.slice(0,12),probes[0].slice(0,12));
 const fixture={...assets,appSha:probes[0],appUrl,code:appProbe,home:assets.home.replace(assets.appUrl,appUrl),search:assets.search.replace(assets.appUrl,appUrl)};
 const route={home:nextHome.prefix+'/',search:nextHome.prefix+'/poisk-turov/'};
 const content=makeContent(path.join(nextHome.payload,'jaz-makadi-saraya/index.php'));
 const base=await startServer(nextHome,assets,route);
 try{
  const overlay=await startServer(nextHome,fixture,route);
  try{
   const groups=[];
   for(const screen of screens)for(const instrumented of [false,true]){
    const server=instrumented?overlay:base,module=instrumented?ownerProbe:null;
    const pairs=[];
    const count=instrumented?2:3;
    for(let i=0;i<count;i++){
     const short=()=>sample(browser,server,route,screen,12,null,module);
     const long=()=>sample(browser,server,route,screen,12,content,module);
     if(i%2===0)pairs.push({first:'short',short:await short(),long:await long()});
     else{const lengthy=await long();pairs.push({first:'long',short:await short(),long:lengthy});}
    }
    groups.push({screen,instrumented,offers:12,pairs});
   }
   assert.deepEqual(base.rejected,[]);assert.deepEqual(overlay.rejected,[]);
   fs.writeFileSync(path.join(output,'canonical-next-hotel-layout-callsite.json'),JSON.stringify({runner:process.env.SEARCH3_SOURCE_SHA,source,release,app,hotel,css,probes,browser:browser.version(),network,groups},null,2)+'\n');
  }finally{await overlay.close();}
 }finally{await base.close();}
};
