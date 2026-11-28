'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {gzipSync}=require('node:zlib');
const {compile}=require('../scripts/build/search3-js/visual-entry.cjs');
const {exactAssets,startServer}=require('./search3-next-compact-calendar.cjs');

const source='85e6d9c1777d1dc1dbd976ee4bc41477524fa1b9',release='bd47b4fce9f4493cdc57ff0c4642200a2bc23978';
const app='1c393d31a219e110aaafec6f9debc6a9766e8e2ab467ba9b56ad389c33d0b1c0',moduleSha='8327b9babbdde070b17bd2684e93032a9b2ace00f2e1e7056d3f02d1ee5da3a7',candidateApp='ad22d77dc42aac4f86fd2caa9afebbfce941d7dbaece7f491ce1081ddccb03f3',candidateRaw='e249c97d3cf253ff4d37bc82ed356050bb5b36c5520bd45f3636e3325e854fb1';
const css='0db189a9fbd6fbc74d38b71c0f79f92c7ecad4a2847151d8d3f7fe0c5e101b1a';
const edits=[
  [
    "function renderOfferProgress(){",
    "function renderOfferProgress({paintHotelRoom=true}={}){"
  ],
  [
    " syncHotelOfferSelection(selectedOffer.hotelId);\n}\nfunction isCurrentOfferRequest",
    " if(paintHotelRoom)syncHotelOfferSelection(selectedOffer.hotelId);\n}\nfunction isCurrentOfferRequest"
  ],
  [
    "  renderOfferProgress();\n  if(selectedOffer.priceAcceptancePending)return;\n  if(chooseFlight){",
    "  const readyApplication=!chooseFlight&&!selectedOffer.priceAcceptancePending&&hotelOfferCheckActive(initial.key)?leadReadyOffer(selectedOffer):null;\n  const readyToMount=readyApplication&&selectedTourHotel(selectedOffer)&&!needsRefresh(selectedOffer)&&window.AnyTourPrototypeLead.canApply(readyApplication);\n  renderOfferProgress({paintHotelRoom:!readyToMount});\n  if(selectedOffer.priceAcceptancePending)return;\n  if(chooseFlight){"
  ]
];
const screens=[{width:430,height:932,dpr:3,touch:true},{width:1280,height:720,dpr:1,touch:false}];
const future=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
const query=new URLSearchParams({scenario:'family',searched:'1',origin:'Москва',country:'4',from:future(14),to:future(20),minNights:'7',maxNights:'7',
 adults:'3',ages:'0,12',stars:'4|5',meals:'Всё включено',max:'240000'});
const sha=value=>createHash('sha256').update(value).digest('hex');

function fixture({searchPath,dense}) {
  if (location.pathname !== searchPath) return;
  const totals=window.applicationQuoteProbe={calls:0};
  let adapter;
  Object.defineProperty(window, 'AnyTourPrototypeData', {
    configurable: true,
    get: () => adapter,
    set(data) {
      const descriptors = Object.getOwnPropertyDescriptors(data);
      const search = descriptors.search?.value, quote=descriptors.quote?.value;
      if (typeof search !== 'function') {
        adapter = data;
        return;
      }
      if(typeof quote!=='function')throw Error('missing fixture quote');
      descriptors.quote={...descriptors.quote,value(...args){totals.calls++;return Reflect.apply(quote,this,args);}};
      descriptors.search = { ...descriptors.search, value(query, emit, ...args) {
        if(!dense)return Reflect.apply(search,this,[query,emit,...args]);
        return Reflect.apply(search, this, [query, event => {
          if (event?.type !== 'results') return emit(event);
          const hotel = event.hotels.find(row => row.id === 900001);
          if (!hotel?.offers?.[0]) throw Error('Missing seed for 250 hotel variants');
          const seed = hotel.offers[0];
          const offers = Array.from({ length: 250 }, (_, index) => ({
            ...seed, key: 'room-probe-' + index, room: 'Учебный номер ' + (1 + Math.floor(index / 10)),
            total: seed.total + index * 100
          }));
          return emit({ ...event, hotels: event.hotels.map(row => row === hotel ? { ...row, offers } : row) });
        }, ...args]);
      } };
      adapter = Object.freeze(Object.create(Object.getPrototypeOf(data), descriptors));
    }
  });
}

function captureApplication({key,quote}){
 const modal=document.querySelector('#modal');
 const record=window.applicationOpeningTrace={};
 const observer=new MutationObserver(()=>{
  if(!modal.querySelector('.application-review-card'))return;
  const amount=Number(modal.querySelector('#modal-footer .footer-total>strong')?.textContent.replace(/\D/g,''));
  if(amount!==quote)return;
  record.dom=performance.now()-record.click;
  observer.disconnect();
  requestAnimationFrame(()=>{
   record.frame1=performance.now()-record.click;
   requestAnimationFrame(()=>{record.frame2=performance.now()-record.click;});
  });
 });
 function begin(event){
  if(!event.isTrusted||event.target.closest('[data-action="select-hotel-offer"]')?.dataset.key!==key)return;
  record.click=performance.now();
  observer.observe(modal,{childList:true,subtree:true,characterData:true});
  document.removeEventListener('click',begin,true);
 }
 document.addEventListener('click',begin,true);
}

async function sample(browser,server,routes,screen,dense,exercise){
 const context=await browser.newContext({viewport:{width:screen.width,height:screen.height},deviceScaleFactor:screen.dpr,
  hasTouch:screen.touch,isMobile:screen.touch,serviceWorkers:'block',reducedMotion:'reduce',
  proxy:{server:server.origin,bypass:'127.0.0.1'}});
 const page=await context.newPage(),invalid=[],errors=[];
 page.on('request',req=>{const url=new URL(req.url());if(url.origin!==server.origin||req.method()!=='GET')invalid.push([req.method(),url.pathname]);});
 page.on('pageerror',err=>errors.push(err.message));
 const action=loc=>screen.touch?loc.tap():loc.click();
 try{
  const cdp=await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:dense?4:1});
  await page.addInitScript(fixture,{searchPath:routes.search,dense});
  assert.equal((await page.goto(server.origin+routes.search+'?'+query,{waitUntil:'domcontentloaded'})).status(),200);
  const title=page.locator('#hotel-900001 h3 [data-action="hotel-details"]');
  await title.waitFor();
  assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio,navigator.maxTouchPoints>0]),
   [screen.width,screen.height,screen.dpr,screen.touch]);
  await page.evaluate(()=>document.fonts.ready);
  await action(title);
  const key=dense?'room-probe-2':'demo-flight-24',quote=dense?186600:186400;
  if(dense){
   const room=page.locator('details.hotel-room-card').first();
   await room.waitFor();
   assert.equal(await page.locator('.room-offer-choice').count(),50);
   if(!(await room.evaluate(node=>node.open)))await action(room.locator(':scope > summary'));
   await action(room.locator('.hotel-room-more > summary'));
   await page.waitForFunction(()=>document.querySelectorAll('.room-offer-choice').length===58);
  }
  const choice=page.locator('[data-action="select-hotel-offer"][data-key="'+key+'"]');
  await choice.scrollIntoViewIfNeeded();
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  await page.evaluate(captureApplication,{key,quote});
  await action(choice);
  await page.waitForFunction(()=>Number.isFinite(window.applicationOpeningTrace?.frame2));
  const result=await page.evaluate(()=>({...window.applicationOpeningTrace,calls:window.applicationQuoteProbe.calls}));
  assert(result.dom>0&&result.frame1>=result.dom&&result.frame2>=result.frame1);
  assert.equal(result.calls,1);
  let returned;
  if(exercise){
   await action(page.locator('#messenger-entry [data-action="modal-back"]'));
   await page.waitForFunction(key=>!!document.querySelector('#hotel-room-count')&&!!document.querySelector('[data-offer-key="'+key+'"]'),key);
   returned=true;
  }
  assert.deepEqual(invalid,[]);assert.deepEqual(errors,[]);assert.deepEqual(server.rejected,[]);
  return {dom:result.dom,frame1:result.frame1,frame2:result.frame2,calls:result.calls,quote,returned};
 }finally{await context.close();}
}

module.exports=async function compareApplicationOpening(browser,nextHome,output){
 const assets=exactAssets(nextHome),root=path.resolve(__dirname,'..');
 assert.equal(assets.appSha,app);assert.equal(assets.sheetSha,css);
 assert.equal(sha(fs.readFileSync(path.join(nextHome.payload,'visual-search/hotel-details-v1.js'))),moduleSha);
 const changes=execFileSync('git',['diff','--name-only',release,'HEAD'],{cwd:root,encoding:'utf8'}).trim().split('\n').sort();
 assert.deepEqual(changes,['tests/search3-entry-owner-browser.cjs','tests/search3-next-hotel-application-opening-ab.cjs']);
 const file=execFileSync('git',['show',source+':v2/visual-search/app.js'],{cwd:root,encoding:'utf8'});
 assert.equal(sha(await compile(file,{privateFunctions:true})),app);
 let changed=file;
 for(const [before,after] of edits){
  assert.equal(changed.split(before).length,2,before);changed=changed.replace(before,()=>after);
 }
 assert.equal(sha(changed),candidateRaw);
 const compiled=await compile(changed,{privateFunctions:true});assert.equal(sha(compiled),candidateApp);
 const nextUrl=assets.appUrl.replace(app.slice(0,12),candidateApp.slice(0,12));
 const html=page=>page.replace(assets.appUrl,nextUrl);
 const modified={...assets,code:compiled,appSha:candidateApp,appUrl:nextUrl,home:html(assets.home),search:html(assets.search)};
 const routes={home:nextHome.prefix+'/',search:nextHome.prefix+'/poisk-turov/'};
 const previous=await startServer(nextHome,assets,routes);
 try{
  const next=await startServer(nextHome,modified,routes);
  try{
   const groups=[];
   for(const screen of screens)for(const dense of [false,true]){
    const A=exercise=>sample(browser,previous,routes,screen,dense,exercise),B=exercise=>sample(browser,next,routes,screen,dense,exercise);
    assert((await A(true)).returned);assert((await B(true)).returned);
    const pairs=[];
    for(let i=0;i<8;i++){
     if(i%2===0)pairs.push({first:'before',before:await A(false),after:await B(false)});
     else{const after=await B(false);pairs.push({first:'after',before:await A(false),after});}
    }
    groups.push({screen,offers:dense?250:1,cpu:dense?4:1,pairs});
    console.log('HOTEL_APPLICATION_OPENING_AB '+JSON.stringify({width:screen.width,offers:dense?250:1,pairs:pairs.length}));
   }
   const proof={runner:process.env.SEARCH3_SOURCE_SHA,source,release,app,candidateApp,candidateRaw,css,moduleSha,groups,browser:browser.version(),
    gzip:[gzipSync(assets.code).length,gzipSync(compiled).length]};
   fs.writeFileSync(path.join(output,'canonical-next-hotel-application-opening-ab.json'),JSON.stringify(proof,null,2)+'\n');
  }finally{await next.close();}
 }finally{await previous.close();}
};