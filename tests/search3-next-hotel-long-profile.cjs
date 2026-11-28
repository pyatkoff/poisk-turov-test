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

function capture({assetPath,target,chosen}){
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
  }));
 });
 function begin(event){
  if(!event.isTrusted||!event.target.closest(target))return;
  data.click=performance.now();
  observer.observe(modal,{attributes:true,childList:true,subtree:true,characterData:true});
  document.removeEventListener('click',begin,true);
 }
 document.addEventListener('click',begin,true);
}

async function sample(browser,server,route,screen,offerCount,content,probe,exercise=false){
 const context=await browser.newContext({viewport:{width:screen.width,height:screen.height},deviceScaleFactor:screen.dpr,
  hasTouch:screen.touch,isMobile:screen.touch,reducedMotion:'reduce',serviceWorkers:'block',proxy:{server:server.origin,bypass:'127.0.0.1'}});
 const assetPath=route.home+'visual-search/hotel-details-v1.js',page=await context.newPage();
 const errors=[],invalid=[],requests=[];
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
   await page.evaluate(capture,{assetPath,target,chosen});
   await action(entry);
   await page.waitForFunction(()=>Number.isFinite(window.hotelLongOpen?.roomsFrame)&&Number.isFinite(window.hotelLongOpen?.shellFrame),null,{timeout:12000});
   const data=await page.evaluate(()=>window.hotelLongOpen);
   assert(data.shellDOM>=0&&data.roomsDOM>=data.shellDOM&&data.roomsFrame>=data.roomsDOM&&data.shellFrame>=data.shellDOM);
   assert.deepEqual(requests,[hotel.slice(0,12)]);
   assert.equal(data.mounts.length,1);
   assert.equal(data.mounts[0].offers,offerCount);
   assert.equal(data.roomRows,offerCount);
   if(content){assert(data.description>=content.description.length*0.9);assert(data.facts>=10);}
   if(!probe){assert.equal(data.phases.length,0);
    if(cold){assert(data.asset.start>=0&&data.asset.end>=data.asset.start&&data.asset.encoded>0&&data.asset.decoded>data.asset.encoded);}
    else assert(data.asset.end<0);}
   else assert.deepEqual(data.phases.map(x=>x.name),['facts','profile','rooms']);
   return data;
  };
  const close=async()=>{
   await action(page.locator('#modal [data-action="close-modal"]').first());
   await page.waitForFunction(()=>!document.querySelector('#modal').open);
   await settle();
  };
  const cold=await open(true);
  if(probe){assert.deepEqual(invalid,[]);assert.deepEqual(errors,[]);return cold.phases;}
  await close();
  const repeat=await open(false);
  let quote;
  if(exercise){
   await action(page.locator('#modal .hotel-section-nav [data-target="hotel-rooms-heading"]'));
   const button=page.locator('#modal '+chosen);
   const card=button.locator('xpath=ancestor::details[contains(@class,"hotel-room-card")][1]');
   if(await card.count()&&!(await card.evaluate(element=>element.open)))await action(card.locator(':scope > summary'));
   await action(button);
   await page.locator('#modal .application-review-card').waitFor();
   quote=Number((await page.locator('#modal-footer .footer-total>strong').textContent()).replace(/\D/g,''));
   assert.equal(quote,186400);
   await action(page.locator('#messenger-entry [data-action="modal-back"]'));
   await page.locator('#modal #hotel-room-count').waitFor();
  }
  assert.deepEqual(invalid,[]);
  assert.deepEqual(errors,[]);
  assert.deepEqual(server.rejected,[]);
  return {cold,repeat,quote};
 }finally{await context.close();}
}

function instrument(raw){
 for(const [name,label]of [['hotelDetailFacts','facts'],['hotelProfileHTML','profile'],['renderHotelRooms','rooms']]){
  const start=raw.indexOf('\nfunction '+name+'('),body=raw.indexOf('{\n',start),end=raw.indexOf('\nfunction ',body);
  assert(start>0&&body>start&&end>body&&raw.slice(body,end).trimEnd().endsWith('}'),name);
  const close=raw.lastIndexOf('}',end-1);
  raw=raw.slice(0,body+2)+' const start=performance.now();try{\n'+raw.slice(body+2,close)
   +'}finally{window.hotelLongProfileStages.push({name:'+JSON.stringify(label)+',start,end:performance.now()});}\n'+raw.slice(close);
 }
 return raw;
}

module.exports=async function profile(browser,nextHome,output){
 const root=path.resolve(__dirname,'..'),assets=exactAssets(nextHome);
 assert.equal(assets.appSha,app);
 assert.equal(assets.sheetSha,css);
 const files=execFileSync('git',['diff','--name-only',release,'HEAD'],{cwd:root,encoding:'utf8'}).trim().split('\n').sort();
 assert.deepEqual(files,['tests/search3-entry-owner-browser.cjs','tests/search3-next-hotel-long-profile.cjs']);
 const exact=fs.readFileSync(path.join(nextHome.payload,'visual-search/hotel-details-v1.js'));
 const raw=execFileSync('git',['show',source+':v2/visual-search/hotel-details-v1.js'],{cwd:root,encoding:'utf8'});
 assert.equal(sha(exact),hotel);
 assert.equal(sha(await compile(raw)),hotel);
 const probe=await compile(instrument(raw));
 const fixture=path.join(nextHome.payload,'jaz-makadi-saraya/index.php'),content=makeContent(fixture);
 const shape={sha:sha(fs.readFileSync(fixture)),description:content.description.length,sections:content.descriptionSections.length};
 const route={home:nextHome.prefix+'/',search:nextHome.prefix+'/poisk-turov/'};
 const server=await startServer(nextHome,assets,route),groups=[],instrumentation=[];
 try{
  for(const screen of screens){
   for(const offers of [1,12]){
    const pairs=[];
    const short=()=>sample(browser,server,route,screen,offers,null,null);
    const long=()=>sample(browser,server,route,screen,offers,content,null);
    for(let i=0;i<5;i++){
     if(i%2===0)pairs.push({first:'short',short:await short(),long:await long()});
     else{const lengthy=await long();pairs.push({first:'long',short:await short(),long:lengthy});}
    }
    const positive=await sample(browser,server,route,screen,offers,content,null,true);
    assert.equal(positive.quote,186400);
    groups.push({screen,offers,pairs,positiveQuote:positive.quote});
   }
   for(const lengthy of [false,true]){
    const samples=[];
    for(let i=0;i<3;i++)samples.push(await sample(browser,server,route,screen,12,lengthy?content:null,probe));
    instrumentation.push({screen,offers:12,long:lengthy,samples});
   }
  }
  assert.deepEqual(server.rejected,[]);
  fs.writeFileSync(path.join(output,'canonical-next-hotel-long-profile.json'),JSON.stringify({runner:process.env.SEARCH3_SOURCE_SHA,source,release,app,hotel,css,
   browser:browser.version(),network,shape,bytes:exact.length,gzip:gzipSync(exact).length,groups,instrumentation},null,2)+'\n');
 }finally{await server.close();}
};
