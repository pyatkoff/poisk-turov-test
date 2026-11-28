'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const { gzipSync }=require('node:zlib');
const { compile }=require('../scripts/build/search3-js/visual-entry.cjs');
const { createHash }=require('node:crypto');
const { execFileSync }=require('node:child_process');
const { exactAssets,startServer }=require('./search3-next-compact-calendar.cjs');

const screens=[
  {width:430,height:932,dpr:3,touch:true},
  {width:1280,height:720,dpr:1,touch:false}
];
const source='9fc551ec5bbc1eda70809229f3d0d9ce6e233d67';
const appSha='1c393d31a219e110aaafec6f9debc6a9766e8e2ab467ba9b56ad389c33d0b1c0';
const ownerSha='d0554ac2fa262e29f4d522bee40646561c6718ba7c841dee88c5ac483cb133da';
const candidateOwner='8327b9babbdde070b17bd2684e93032a9b2ace00f2e1e7056d3f02d1ee5da3a7';
const candidateRaw='7360a49e3610ad4e9d32ee9b8c8060411530156d8588f30deb1422c3a3cdaa94';
const originalRaw='e64a691bc47a2daf62d77dd4dfb1ec2b32f633293a626db7299e7a7e356abdc7';
const moduleEdits=[
  [
    "const deferredRoomOfferKeys=new WeakMap();\n",
    "const deferredRoomOfferKeys=new WeakMap();\nconst roomDisclosureRoots=new WeakSet(),deferredRoomReveals=new WeakMap();\nlet roomOpenObserver;\nfunction revealOnRoomToggle(event){\n deferredRoomReveals.get(event.target)?.();\n}\nfunction observeRoomDisclosureClick(event){\n const summary=event.target.closest?.('.hotel-room-more > summary');\n const more=summary?.parentElement;\n if(!more||more.open||event.defaultPrevented||!deferredRoomReveals.has(more))return;\n if(!roomOpenObserver)roomOpenObserver=new MutationObserver(records=>{\n  roomOpenObserver.disconnect();\n  for(const {target} of records)deferredRoomReveals.get(target)?.();\n });\n roomOpenObserver.disconnect();\n roomOpenObserver.observe(more,{attributes:true,attributeFilter:['open']});\n}\n"
  ],
  [
    "  const cards=roomCards.querySelectorAll('.hotel-room-card'),dialog=$('#modal');\n  for(const plan of deferred){",
    "  const cards=roomCards.querySelectorAll('.hotel-room-card'),dialog=$('#modal');\n  if(!roomDisclosureRoots.has(roomCards)){\n   roomDisclosureRoots.add(roomCards);\n   roomCards.addEventListener('click',observeRoomDisclosureClick);\n   roomCards.addEventListener('toggle',revealOnRoomToggle,true);\n  }\n  for(const plan of deferred){"
  ],
  [
    "    more.removeEventListener('toggle',showOffers);",
    "    deferredRoomReveals.delete(more);"
  ],
  [
    "   more.addEventListener('toggle',showOffers);",
    "   deferredRoomReveals.set(more,showOffers);"
  ]
];
const moduleFile='visual-search/hotel-details-v1.js';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const cssSha='0db189a9fbd6fbc74d38b71c0f79f92c7ecad4a2847151d8d3f7fe0c5e101b1a';
const future=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
const query=new URLSearchParams({scenario:'family',searched:'1',origin:'Москва',country:'4',from:future(14),to:future(20),
  minNights:'7',maxNights:'7',adults:'3',ages:'0,12',stars:'4|5',meals:'Всё включено',max:'240000'});
const rows='.room-offer-choice';
const settle=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

function fixture(searchPath) {
  if (location.pathname !== searchPath) return;
  let adapter;
  Object.defineProperty(window, 'AnyTourPrototypeData', {
    configurable: true,
    get: () => adapter,
    set(data) {
      const descriptors = Object.getOwnPropertyDescriptors(data);
      const search = descriptors.search?.value;
      if (typeof search !== 'function') {
        adapter = data;
        return;
      }
      descriptors.search = { ...descriptors.search, value(query, emit, ...args) {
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

function captureDisclosure(rowSelector){
  const more=document.querySelector('details.hotel-room-card .hotel-room-more');
  const summary=more.querySelector('summary');
  const timing=window.revealStages={};
  const mark=()=>performance.now()-timing.click;
  const observer=new MutationObserver(()=>{
    if(more.querySelectorAll(rowSelector).length!==8)return;
    timing.dom=mark();
    observer.disconnect();
    requestAnimationFrame(()=>{
      timing.firstFrame=mark();
      requestAnimationFrame(()=>{
        timing.secondFrame=mark();
        timing.visibleRows=[...more.querySelectorAll(rowSelector)].filter(row=>row.getBoundingClientRect().height>0).length;
      });
    });
  });
  function start(event){
    if(!event.isTrusted||!summary.contains(event.target))return;
    timing.click=performance.now();
    more.addEventListener('toggle',()=>{timing.toggle=mark();},{capture:true,once:true});
    observer.observe(more,{subtree:true,childList:true});
    document.removeEventListener('click',start,true);
  }
  document.addEventListener('click',start,true);
}

function captureInitialRooms(){
  const selector='#hotel-900001 h3 [data-action="hotel-details"]';
  const modal=document.querySelector('#modal');
  const timing=window.initialRoomStages={};
  const observer=new MutationObserver(()=>{
    if(!modal.open||modal.querySelectorAll('.room-offer-choice').length!==50)return;
    timing.dom=performance.now()-timing.click;
    observer.disconnect();
    requestAnimationFrame(()=>{timing.raf=performance.now()-timing.click;});
  });
  function start(event){
    if(!event.isTrusted||!event.target.closest(selector))return;
    timing.click=performance.now();
    observer.observe(modal,{subtree:true,childList:true});
    document.removeEventListener('click',start,true);
  }
  document.addEventListener('click',start,true);
}

async function sample(browser,server,routes,screen,cpu,activeOwner,exercise){
  const context=await browser.newContext({viewport:{width:screen.width,height:screen.height},deviceScaleFactor:screen.dpr,
    hasTouch:screen.touch,isMobile:screen.touch,serviceWorkers:'block',reducedMotion:'reduce',
    proxy:{server:server.origin,bypass:'127.0.0.1'}});
  const page=await context.newPage(),invalid=[],errors=[],ownerRequests=[];
  page.on('request',request=>{
    const url=new URL(request.url());
    if(url.origin!==server.origin||request.method()!=='GET')invalid.push([request.method(),url.pathname]);
    if(url.pathname.endsWith('/visual-search/hotel-details-v1.js'))ownerRequests.push(url.searchParams.get('v'));
  });
  page.on('pageerror',error=>errors.push(error.message));
  const action=loc=>screen.touch?loc.tap():loc.click();
  try{
    const cdp=await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:cpu});
    await cdp.send('Performance.enable');
    const counters=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));
    await page.addInitScript(fixture,routes.search);
    assert.equal((await page.goto(server.origin+routes.search+'?'+query,{waitUntil:'domcontentloaded'})).status(),200);
    const entry=page.locator('#hotel-900001 h3 [data-action="hotel-details"]');
    await entry.waitFor();
    const display=await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio,navigator.maxTouchPoints>0]);
    assert.deepEqual(display,[screen.width,screen.height,screen.dpr,screen.touch]);
    await page.evaluate(()=>document.fonts.ready);
    assert.deepEqual(ownerRequests,[]);
    async function openRooms(){
      await entry.scrollIntoViewIfNeeded();await settle(page);
      await page.evaluate(captureInitialRooms);
      await action(entry);
      await page.waitForFunction(()=>Number.isFinite(window.initialRoomStages?.raf));
      const stats=await page.evaluate(()=>({dom:window.initialRoomStages.dom,frame:window.initialRoomStages.raf}));
      assert(stats.dom>0&&stats.frame>=stats.dom);
      return stats;
    }
    const initial=await openRooms();
    await action(page.locator('#modal [data-action="close-modal"]').first());
    await page.waitForFunction(()=>!document.querySelector('#modal').open);
    const warmInitial=await openRooms();
    const room=page.locator('details.hotel-room-card').first();
    await room.waitFor();
    assert.equal(await page.locator(rows).count(),50);
    const amount=async()=>Number((await page.locator('#hotel-detail-min').textContent()).replace(/\D/g,''));
    assert.equal(await amount(),186400);
    assert.deepEqual(ownerRequests,[activeOwner.slice(0,12)]);
    if(!(await room.evaluate(node=>node.open)))await action(room.locator(':scope > summary'));
    const more=room.locator('.hotel-room-more > summary');
    await more.scrollIntoViewIfNeeded();await settle(page);
    if(exercise){
      await more.evaluate(node=>node.addEventListener('click',event=>event.preventDefault(),{once:true}));
      await action(more);await settle(page);
      assert.equal(await more.evaluate(node=>node.parentElement.open),false);
      assert.equal(await page.locator(rows).count(),50);
    }
    await page.evaluate(captureDisclosure,rows);
    const before=await counters();
    await action(more);
    await page.waitForFunction(()=>Number.isFinite(window.revealStages?.secondFrame)&&Number.isFinite(window.revealStages?.toggle));
    const after=await counters(),timing=await page.evaluate(()=>window.revealStages);
    assert(timing.toggle>=0&&timing.dom>0&&timing.firstFrame>=timing.dom&&timing.secondFrame>=timing.firstFrame);
    assert.equal(timing.visibleRows,8);
    assert.equal(await page.locator(rows).count(),58);
    assert.equal(await amount(),186400);
    const statistics={};
    for(const key of ['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration','LayoutCount','RecalcStyleCount']){
      assert(Number.isFinite(before[key])&&Number.isFinite(after[key])&&after[key]>=before[key]);
      statistics[key]=(after[key]-before[key])*(key.endsWith('Duration')?1000:1);
    }
    let choice;
    if(exercise){
      await action(room.locator('.hotel-room-more [data-action="select-hotel-offer"][data-key="room-probe-2"]'));
      await page.locator('.application-review-card').waitFor();
      const price=Number((await page.locator('#modal-footer .footer-total>strong').textContent()).replace(/\D/g,''));
      assert.equal(price,186600);
      await action(page.locator('#messenger-entry [data-action="modal-back"]'));
      await page.waitForFunction(()=>!!document.querySelector('#hotel-room-count')
        &&!!document.querySelector('[data-action="select-hotel-offer"][data-key="room-probe-2"]'));
      choice={price,returned:true,cancelledWithoutMount:true};
    }
    assert.deepEqual(errors,[]);assert.deepEqual(invalid,[]);assert.deepEqual(server.rejected,[]);
    assert.deepEqual(ownerRequests,[activeOwner.slice(0,12)]);
    return {initial,warmInitial,disclosure:{toggle:timing.toggle,dom:timing.dom,raf1:timing.firstFrame,raf2:timing.secondFrame,statistics},choice};
  }finally{await context.close();}
}

module.exports=async function compareRoomOpenObserver(browser,nextHome,output){
  const root=path.resolve(__dirname,'..');
  const installed='3b86fccfeda27bd1739549371b16ad5185306a5c';
  const changedFiles=execFileSync('git',['diff','--name-only',installed,'HEAD'],{cwd:root,encoding:'utf8'}).trim().split('\n').sort();
  assert.deepEqual(changedFiles,['tests/search3-entry-owner-browser.cjs','tests/search3-next-hotel-room-open-click-observer-ab.cjs']);
  const assets=exactAssets(nextHome);
  assert.equal(assets.appSha,appSha);assert.equal(assets.sheetSha,cssSha);
  const owner=fs.readFileSync(path.join(nextHome.payload,moduleFile));
  assert.equal(sha(owner),ownerSha);
  const raw=execFileSync('git',['show',source+':v2/'+moduleFile],{cwd:root,encoding:'utf8'});
  assert.equal(sha(raw),originalRaw);
  assert.equal(sha(await compile(raw)),ownerSha);
  let next=raw;
  for(const [before,after] of moduleEdits){
    assert.equal(next.split(before).length,2,before);
    next=next.replace(before,()=>after);
  }
  assert.equal(sha(next),candidateRaw);
  const nextBytes=await compile(next);
  assert.equal(sha(nextBytes),candidateOwner);
  const version='hotel-details-v1.js?v='+ownerSha.slice(0,12),nextVersion='hotel-details-v1.js?v='+candidateOwner.slice(0,12);
  assert.equal(assets.search.split(version).length,2);
  const candidateAssets={...assets,home:assets.home.replace(version,nextVersion),search:assets.search.replace(version,nextVersion)};
  const routes={home:nextHome.prefix+'/',search:nextHome.prefix+'/poisk-turov/'};
  const temp=fs.realpathSync(os.tmpdir()),payload=fs.mkdtempSync(path.join(temp,'search3-open-ab-'));
  assert.equal(path.dirname(fs.realpathSync(payload)),temp);
  try{
    fs.cpSync(nextHome.payload,payload,{recursive:true});
    fs.writeFileSync(path.join(payload,moduleFile),nextBytes);
    const baselineServer=await startServer(nextHome,assets,routes);
    try{
      const candidateServer=await startServer({...nextHome,payload},candidateAssets,routes);
      try{
        const groups=[];
        for(const screen of screens)for(const cpu of [1,4]){
          const A=exercise=>sample(browser,baselineServer,routes,screen,cpu,ownerSha,exercise);
          const B=exercise=>sample(browser,candidateServer,routes,screen,cpu,candidateOwner,exercise);
          const oldChoice=(await A(true)).choice,newChoice=(await B(true)).choice;
          assert.deepEqual(oldChoice,newChoice);
          const pairs=[];
          for(let i=0;i<8;i++){
            if(i%2===0)pairs.push({first:'before',before:await A(false),after:await B(false)});
            else {const after=await B(false);pairs.push({first:'after',before:await A(false),after});}
          }
          groups.push({screen,cpu,choice:oldChoice,pairs});
          console.log('HOTEL_ROOM_OPEN_CLICK_OBSERVER_AB '+JSON.stringify({width:screen.width,cpu,pairs:pairs.length}));
        }
        const proof={runner:process.env.SEARCH3_SOURCE_SHA,source,installed,appSha,ownerSha,candidateOwner,candidateRaw,cssSha,
          browser:browser.version(),gzip:[gzipSync(owner).length,gzipSync(nextBytes).length],groups};
        fs.writeFileSync(path.join(output,'canonical-next-hotel-room-open-click-observer-ab.json'),JSON.stringify(proof,null,2)+'\n');
      }finally{await candidateServer.close();}
    }finally{await baselineServer.close();}
  }finally{
    if(path.dirname(fs.realpathSync(payload))===temp)fs.rmSync(payload,{recursive:true,force:true});
  }
};
