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
const modalAsset='/visual-search/hotel-details-v1.js';

function observeResult(){
  const option='#hotel-900001 h3 [data-action="hotel-details"]';
  const observer=new MutationObserver(()=>{
    const first=document.querySelector(option);
    if(!first)return;
    const result=window.search3FirstResultTrace={dom:performance.now()};
    observer.disconnect();
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      result.frame=performance.now();
      result.visible=first.getBoundingClientRect().height>0;
    }));
  });
  observer.observe(document,{childList:true,subtree:true});
}

async function firstResult(browser,server,paths,screen,cpu){
  const context=await browser.newContext({viewport:{width:screen.width,height:screen.height},deviceScaleFactor:screen.dpr,hasTouch:screen.touch,isMobile:screen.touch,
    reducedMotion:'reduce',serviceWorkers:'block',proxy:{server:server.origin,bypass:'127.0.0.1'}});
  const page=await context.newPage(),bad=[],errors=[],owners=[];
  page.on('request',request=>{
    const url=new URL(request.url());
    if(url.origin!==server.origin||request.method()!=='GET')bad.push([request.method(),url.pathname]);
    if(url.pathname.endsWith(modalAsset))owners.push(url.pathname);
  });
  page.on('pageerror',error=>errors.push(error.message));
  try {
    await page.addInitScript(observeResult);
    const client=await context.newCDPSession(page);
    await client.send('Emulation.setCPUThrottlingRate',{rate:cpu});
    await client.send('Network.enable');
    await client.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:250000,uploadThroughput:250000});
    assert.equal((await page.goto(server.origin+paths.search+'?'+query,{waitUntil:'domcontentloaded'})).status(),200);
    await page.waitForFunction(()=>Number.isFinite(window.search3FirstResultTrace?.frame));
    const info=await page.evaluate(()=>({...window.search3FirstResultTrace,picker:!!window.AnyTourHotelDetails,width:innerWidth,height:innerHeight,dpr:devicePixelRatio}));
    assert(info.frame>=info.dom&&info.visible&&!info.picker);
    assert.deepEqual([info.width,info.height,info.dpr],[screen.width,screen.height,screen.dpr]);
    assert.equal(await amount(page.locator('#hotel-900001 .starting-price strong')),186400);
    assert.deepEqual(owners,[]);assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(server.rejected,[]);
    return info;
  }finally{await context.close();}
}

const median=values=>{const a=[...values].sort((x,y)=>x-y),i=a.length/2;return (a[i-1]+a[i])/2;};
function summarize(pairs){
 return Object.fromEntries(['dom','frame'].map(metric=>{
   const before=pairs.map(x=>x.before[metric]),after=pairs.map(x=>x.after[metric]),diff=after.map((v,i)=>v-before[i]);
   return [metric,{before:median(before),after:median(after),paired:median(diff),faster:diff.filter(x=>x<0).length,min:Math.min(...diff),max:Math.max(...diff)}];
 }));
}

module.exports=async function guardFirstResults(browser,nextHome,output){
 const exact=exactAssets(nextHome),root=path.resolve(__dirname,'..');
 assert.equal(exact.appSha,appSha);assert.equal(exact.sheetSha,cssSha);
 assert.deepEqual(execFileSync('git',['diff','--name-only',release,'HEAD'],{cwd:root,encoding:'utf8'}).trim().split('\n').sort(),
  ['tests/search3-entry-owner-browser.cjs','tests/search3-next-hotel-early-results-guard.cjs']);
 const raw=execFileSync('git',['show',source+':v2/visual-search/app.js'],{cwd:root,encoding:'utf8'});
 assert.equal(sha(raw),rawAppSha);
 assert.equal(sha(await compile(raw,{privateFunctions:true})),appSha);
 let candidate=raw;
 for(const [before,after] of edits){assert.equal(candidate.split(before).length,2,before);candidate=candidate.replace(before,()=>after);}
 const packed=await compile(candidate,{privateFunctions:true});
 assert.equal(sha(packed),candidateSha);
 const url=exact.appUrl.replace(appSha.slice(0,12),candidateSha.slice(0,12));
 const rewrite=x=>x.replace(exact.appUrl,url);
 const fixture={...exact,code:packed,appSha:candidateSha,appUrl:url,home:rewrite(exact.home),search:rewrite(exact.search)};
 const paths={home:nextHome.prefix+'/',search:nextHome.prefix+'/poisk-turov/'};
 const base=await startServer(nextHome,exact,paths),groups=[];
 try {
  const after=await startServer(nextHome,fixture,paths);
  try {
   async function group(screen,cpu,control,count){
    const A=()=>firstResult(browser,base,paths,screen,cpu),B=()=>firstResult(browser,control?base:after,paths,screen,cpu);
    await A();await B();
    const pairs=[];
    for(let i=0;i<count;i++){
      if(i%2===0)pairs.push({first:'before',before:await A(),after:await B()});
      else {const after=await B();pairs.push({first:'after',before:await A(),after});}
    }
    const summary=summarize(pairs);
    console.log('HOTEL_FIRST_RESULT_GUARD '+JSON.stringify({screen,cpu,control,summary}));
    groups.push({screen,cpu,control,pairs,summary});
   }
   for(const screen of screens)for(const cpu of [1,4])await group(screen,cpu,false,12);
   await group(screens[0],4,true,6);
   fs.writeFileSync(path.join(output,'canonical-next-hotel-early-results-guard.json'),JSON.stringify({
     runner:process.env.SEARCH3_SOURCE_SHA,release,source,appSha,candidateSha,cssSha,network:{mbps:2,rtt:80},
     browser:browser.version(),gzip:[gzipSync(exact.code).length,gzipSync(packed).length],groups
   },null,2)+'\n');
  }finally{await after.close();}
 }finally{await base.close();}
};
