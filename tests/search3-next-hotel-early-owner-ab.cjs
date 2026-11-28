'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {gzipSync}=require('node:zlib');
const {compile}=require('../scripts/build/search3-js/visual-entry.cjs');
const {execFileSync}=require('node:child_process');
const {exactAssets,startServer}=require('./search3-next-compact-calendar.cjs');

const release='8afcac03ed9c442cbff7cd4bb3af75f73b3b42ab',source='66f46c3dca509e38a3105cec206c75ffe66c6650';
const appSha='c3659db6681c6aca34534df186bc9683f6bcbffe80a90dbb0842139814a94e06';
const cssSha='0db189a9fbd6fbc74d38b71c0f79f92c7ecad4a2847151d8d3f7fe0c5e101b1a';
const adapterSha='b1150386a2a6e71f4f2a71441ab6c2c84bcf4810bd6c778f2268a6abda280c3a';
const screens=[{width:430,height:932,dpr:3,touch:true},{width:1280,height:720,dpr:1,touch:false}];
const profiles=[{mbps:2,rtt:80,cpu:1},{mbps:10,rtt:40,cpu:1},{mbps:2,rtt:80,cpu:4}];
const future=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
const query=new URLSearchParams({scenario:'family',searched:'1',origin:'Москва',country:'4',from:future(14),to:future(20),minNights:'7',maxNights:'7',
  adults:'3',ages:'0,12',stars:'4|5',meals:'Всё включено',max:'240000'});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const amount=async locator=>Number((await locator.textContent()).replace(/\D/g,''));
const settle=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

const moduleSha='2dd3accbec2a7e6cf05288a855b28a6d0f373e3000fd2640c82ef37a0e11d6d4';
const entrySelector='#hotel-900001 h3 [data-action="hotel-details"]';
const selectedRoom='#modal[open] [data-action="select-hotel-offer"][data-key="demo-flight-24"]';

function observeHotelOwner(){
  const marks=window.hotelDetailsMounts=[];
  const receiver=new MutationObserver(()=>{
    if(!document.querySelector('#hotel-900001 h3 [data-action="hotel-details"]'))return;
    window.hotelResultsReady=performance.now();
    receiver.disconnect();
  });
  receiver.observe(document,{childList:true,subtree:true});
  let owner;
  Object.defineProperty(window,'AnyTourHotelDetails',{configurable:true,get:()=>owner,set(value){
    if(typeof value?.create!=='function'){owner=value;return;}
    owner=Object.freeze({...value,create(...args){
      const instance=Reflect.apply(value.create,value,args);
      return Object.freeze({...instance,openHotelDetails(...params){
        const mount={start:performance.now()};
        const offers=Reflect.apply(instance.openHotelDetails,instance,params);
        mount.end=performance.now();
        mount.offers=offers.length;
        marks.push(mount);
        return offers;
      }});
    }});
  }});
}

function observeOpen({assetPath,selector,chosen}){
  const modal=document.querySelector('#modal'),body=document.querySelector('#modal-body');
  const result=window.hotelDetailsOpening={};
  const observer=new MutationObserver(()=>{
    if(!Number.isFinite(result.shell)&&modal.open&&body.querySelector('.hotel-section-nav'))result.shell=performance.now()-result.start;
    const room=document.querySelector(chosen);
    if(!room||room.disabled||room.closest('[hidden]'))return;
    result.dom=performance.now()-result.start;
    observer.disconnect();
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      result.frame=performance.now()-result.start;
      result.focus=document.activeElement?.id||document.activeElement?.dataset.action||null;
      result.focusInside=modal.contains(document.activeElement);
      result.scroll=body.scrollTop;
      const view=room.getBoundingClientRect(),port=body.getBoundingClientRect();
      result.visible= view.width>0&&view.height>0&&view.top<Math.min(innerHeight,port.bottom)&&view.bottom>Math.max(port.top,0);
      const asset=performance.getEntriesByType('resource').find(x=>new URL(x.name).pathname===assetPath);
      if(asset)result.asset={start:asset.startTime-result.start,response:asset.responseStart-result.start,end:asset.responseEnd-result.start,encoded:asset.encodedBodySize,decoded:asset.decodedBodySize};
      result.mounts=window.hotelDetailsMounts.filter(x=>x.start>=result.start).map(x=>({start:x.start-result.start,end:x.end-result.start,offers:x.offers}));
    }));
  });
  function begin(event){
    if(!event.isTrusted||!event.target.closest(selector))return;
    result.start=performance.now();
    observer.observe(modal,{attributes:true,childList:true,subtree:true,characterData:true});
    document.removeEventListener('click',begin,true);
  }
  document.addEventListener('click',begin,true);
}

async function sample(browser,server,paths,screen,profile,warmup){
  const context=await browser.newContext({viewport:{width:screen.width,height:screen.height},deviceScaleFactor:screen.dpr,hasTouch:screen.touch,isMobile:screen.touch,
    reducedMotion:'reduce',serviceWorkers:'block',proxy:{server:server.origin,bypass:'127.0.0.1'}});
  const page=await context.newPage(),errors=[],wrong=[],requests=[];
  const assetPath=paths.home+'visual-search/hotel-details-v1.js';
  page.on('request',request=>{
    const url=new URL(request.url());
    if(url.origin!==server.origin||request.method()!=='GET')wrong.push([request.method(),url.pathname]);
    if(url.pathname===assetPath)requests.push(url.searchParams.get('v'));
  });
  page.on('pageerror',err=>errors.push(err.message));
  const action=loc=>screen.touch?loc.tap():loc.click();
  try{
    await page.addInitScript(observeHotelOwner);
    const client=await context.newCDPSession(page);
    await client.send('Emulation.setCPUThrottlingRate',{rate:profile.cpu});
    const speed=profile.mbps*1000000/8;
    await client.send('Network.enable');
    await client.send('Network.emulateNetworkConditions',{offline:false,latency:profile.rtt,downloadThroughput:speed,uploadThroughput:speed});
    assert.equal((await page.goto(server.origin+paths.search+'?'+query,{waitUntil:'domcontentloaded'})).status(),200);
    const entry=page.locator(entrySelector),price=page.locator('#hotel-900001 .starting-price strong');
    await entry.waitFor();
    const resultsReady=await page.evaluate(()=>window.hotelResultsReady);
    assert(Number.isFinite(resultsReady));
    assert.equal(await amount(price),186400);
    assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio,navigator.maxTouchPoints>0,window.V2_CONFIG?.api,window.V2_CONFIG?.anexApi]),
      [screen.width,screen.height,screen.dpr,screen.touch,null,null]);
    await page.evaluate(()=>document.fonts.ready);
    if(warmup)await page.waitForLoadState('networkidle');
    assert.equal(await page.evaluate(()=>!window.AnyTourHotelDetails),true);
    assert.equal(requests.length,0);
    const room=page.locator(selectedRoom),modal=page.locator('#modal');
    async function open(cold){
      await entry.scrollIntoViewIfNeeded();
      await settle(page);
      await page.evaluate(observeOpen,{assetPath,selector:entrySelector,chosen:selectedRoom});
      await action(entry);
      try{await page.waitForFunction(()=>Number.isFinite(window.hotelDetailsOpening?.frame),null,{timeout:12000});}
      catch(error){
        const state=await page.evaluate(chosen=>({trace:window.hotelDetailsOpening,owner:!!window.AnyTourHotelDetails,room:!!document.querySelector(chosen),title:document.querySelector('#modal-title')?.textContent}),selectedRoom);
        throw new Error(JSON.stringify({screen,profile,cold,requests,errors,state}),{cause:error});
      }
      const data=await page.evaluate(()=>window.hotelDetailsOpening);
      assert(data.shell>=0&&data.dom>=data.shell&&data.frame>=data.dom);
      assert.equal(data.focusInside,true);
      assert.equal(data.mounts.length,1);
      assert(data.mounts[0].offers>0);
      assert.equal(await room.isEnabled(),true);
      assert.deepEqual(requests,[moduleSha.slice(0,12)]);
      if(cold)assert(data.asset.start>=0&&data.asset.end>=data.asset.start&&data.asset.encoded>0&&data.asset.encoded<data.asset.decoded);
      else assert(data.asset.end<0);
      return data;
    }
    async function close(){
      await action(page.locator('#modal [data-action="close-modal"]').first());
      await page.waitForFunction(()=>document.querySelector('#modal').open===false);
      await settle(page);
      assert.equal(await amount(price),186400);
    }
    const cold=await open(true);
    await close();
    const repeat=await open(false);
    if(warmup){
      await action(room);
      const footer=page.locator('#modal-footer .footer-total>strong');
      await page.locator('#modal[open] .application-review-card').waitFor();
      assert.equal(await amount(footer),186400);
      await action(page.locator('#messenger-entry [data-action="modal-back"]'));
      const retained=page.locator(selectedRoom+'[aria-pressed="true"]');
      const offerTotal=page.locator('#modal[open] #detail-total');
      await retained.or(offerTotal).first().waitFor();
      if(await offerTotal.isVisible())assert.equal(await amount(offerTotal),186400);
    }
    await close();
    assert.deepEqual(wrong,[]);assert.deepEqual(errors,[]);assert.deepEqual(server.rejected,[]);
    return {cold,repeat,resultsReady,moduleRequests:requests.length};
  }finally{await context.close();}
}

const candidateSha='2a8c2cfe528aee965c48dd6b9e4e3c6fb6a0cc0296d1cfdca5ba13a2e17f9162';
const rawAppSha='ff768054f8192e48984fdac050ebae6ef9ac82cf6ba9c4449585196adf0e70d7';
const edits=[
  [
    " hotelDetailsView={id,restored,entryKey:restored?.entryOfferKey};\n showModal('hotel-details'",
    " hotelDetailsView={id,restored,entryKey:restored?.entryOfferKey};\n const pendingOwner=window.AnyTourHotelDetails?.create?null:loadHotelDetails();\n pendingOwner?.catch(()=>{});\n showModal('hotel-details'"
  ],
  [
    " $('#modal').classList.add('hotel-details-dialog');renderHotelDetails();\n}\nfunction renderHotelDetails(){",
    " $('#modal').classList.add('hotel-details-dialog');renderHotelDetails(pendingOwner);\n}\nfunction renderHotelDetails(pendingOwner=null){"
  ],
  [
    "  loadHotelDetails().then(render,()=>{if(current())$('#hotel-details-load').innerHTML=",
    "  (pendingOwner||loadHotelDetails()).then(render,()=>{if(current())$('#hotel-details-load').innerHTML="
  ]
];
const median=x=>{const s=[...x].sort((a,b)=>a-b),i=s.length/2;return (s[i-1]+s[i])/2;};
function compare(pairs,value){
 const a=pairs.map(p=>value(p.before)),b=pairs.map(p=>value(p.after)),diff=a.map((x,i)=>b[i]-x);
 return {before:median(a),after:median(b),paired:median(diff),faster:diff.filter(x=>x<0).length,min:Math.min(...diff),max:Math.max(...diff)};
}
function summarize(pairs){
 return {resultsReady:compare(pairs,x=>x.resultsReady),assetStart:compare(pairs,x=>x.cold.asset.start),
  coldShell:compare(pairs,x=>x.cold.shell),coldDom:compare(pairs,x=>x.cold.dom),coldFrame:compare(pairs,x=>x.cold.frame),
  repeatDom:compare(pairs,x=>x.repeat.dom),repeatFrame:compare(pairs,x=>x.repeat.frame)};
}
module.exports=async function compareHotelEarlyOwner(browser,nextHome,output){
 const exact=exactAssets(nextHome),root=path.resolve(__dirname,'..');
 assert.equal(exact.appSha,appSha);assert.equal(exact.sheetSha,cssSha);
 assert.deepEqual(execFileSync('git',['diff','--name-only',release,'HEAD'],{cwd:root,encoding:'utf8'}).trim().split('\n').sort(),
  ['tests/search3-entry-owner-browser.cjs','tests/search3-next-hotel-early-owner-ab.cjs']);
 const module=fs.readFileSync(path.join(nextHome.payload,'visual-search/hotel-details-v1.js'));
 const adapter=fs.readFileSync(path.join(nextHome.payload,'prototype-search/data.js'));
 assert.equal(sha(adapter),adapterSha);assert.equal(sha(module),moduleSha);assert.equal(gzipSync(module).length,8079);
 const raw=execFileSync('git',['show',source+':v2/visual-search/app.js'],{cwd:root,encoding:'utf8'});
 assert.equal(sha(raw),rawAppSha);
 assert.equal(sha(await compile(raw,{privateFunctions:true})),appSha);
 let candidate=raw;
 for(const [a,b] of edits){assert.equal(candidate.split(a).length,2,a);candidate=candidate.replace(a,()=>b);}
 const packed=await compile(candidate,{privateFunctions:true});
 assert.equal(sha(packed),candidateSha);
 const appUrl=exact.appUrl.replace(appSha.slice(0,12),candidateSha.slice(0,12));
 assert.notEqual(appUrl,exact.appUrl);
 const html=s=>s.replace(exact.appUrl,appUrl);
 const changed={...exact,appSha:candidateSha,appUrl,code:packed,home:html(exact.home),search:html(exact.search)};
 const paths={home:nextHome.prefix+'/',search:nextHome.prefix+'/poisk-turov/'};
 const before=await startServer(nextHome,exact,paths),groups=[];
 try{
  const after=await startServer(nextHome,changed,paths);
  try{
   for(const screen of screens)for(const profile of profiles){
    const A=w=>sample(browser,before,paths,screen,profile,w),B=w=>sample(browser,after,paths,screen,profile,w);
    const warmup={before:await A(true),after:await B(true)},pairs=[];
    for(let i=0;i<6;i++){
     if(i%2===0)pairs.push({first:'before',before:await A(false),after:await B(false)});
     else {const b=await B(false);pairs.push({first:'after',before:await A(false),after:b});}
    }
    const summary=summarize(pairs);
    console.log('HOTEL_EARLY_OWNER_AB '+JSON.stringify({screen,profile,summary}));
    groups.push({screen,profile,warmup,pairs,summary});
   }
   fs.writeFileSync(path.join(output,'canonical-next-hotel-early-owner-ab.json'),JSON.stringify({
    runner:process.env.SEARCH3_SOURCE_SHA,release,source,appSha,candidateSha,cssSha,adapterSha,moduleSha,moduleGzip:8079,
    browser:browser.version(),gzip:[gzipSync(exact.code).length,gzipSync(packed).length],groups
   },null,2)+'\n');
  }finally{await after.close();}
 }finally{await before.close();}
};
