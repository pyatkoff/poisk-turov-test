'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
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

async function sample(browser,server,routes,screen,cpu,capture){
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
    await action(entry);
    const room=page.locator('details.hotel-room-card').first();
    await room.waitFor();
    assert.equal(await page.locator(rows).count(),50);
    const amount=async()=>Number((await page.locator('#hotel-detail-min').textContent()).replace(/\D/g,''));
    assert.equal(await amount(),186400);
    assert.deepEqual(ownerRequests,[ownerSha.slice(0,12)]);
    if(!(await room.evaluate(node=>node.open)))await action(room.locator(':scope > summary'));
    const more=room.locator('.hotel-room-more > summary');
    await more.scrollIntoViewIfNeeded();await settle(page);
    await page.evaluate(captureDisclosure,rows);
    const before=await counters();
    await action(more);
    await page.waitForFunction(()=>Number.isFinite(window.revealStages?.secondFrame));
    const after=await counters(),timing=await page.evaluate(()=>window.revealStages);
    assert(timing.toggle>=0&&timing.dom>=timing.toggle&&timing.firstFrame>=timing.dom&&timing.secondFrame>=timing.firstFrame);
    assert.equal(timing.visibleRows,8);
    assert.equal(await page.locator(rows).count(),58);
    assert.equal(await amount(),186400);
    const statistics={};
    for(const key of ['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration','LayoutCount','RecalcStyleCount']){
      assert(Number.isFinite(before[key])&&Number.isFinite(after[key])&&after[key]>=before[key]);
      statistics[key]=(after[key]-before[key])*(key.endsWith('Duration')?1000:1);
    }
    assert.deepEqual(errors,[]);assert.deepEqual(invalid,[]);assert.deepEqual(server.rejected,[]);
    assert.deepEqual(ownerRequests,[ownerSha.slice(0,12)]);
    if(capture){
      await more.scrollIntoViewIfNeeded();await settle(page);
      await page.screenshot({path:capture,animations:'disabled',caret:'hide'});
    }
    return {toggle:timing.toggle,dom:timing.dom,raf1:timing.firstFrame,raf2:timing.secondFrame,statistics};
  }finally{await context.close();}
}

module.exports=async function profileRevealFrames(browser,nextHome,output){
  const root=path.resolve(__dirname,'..');
  const changed=execFileSync('git',['diff','--name-only','3b86fccfeda27bd1739549371b16ad5185306a5c','HEAD'],{cwd:root,encoding:'utf8'}).trim().split('\n').sort();
  assert.deepEqual(changed,['tests/search3-entry-owner-browser.cjs','tests/search3-next-hotel-reveal-frame-profile.cjs']);
  const assets=exactAssets(nextHome);
  assert.equal(assets.appSha,appSha);assert.equal(assets.sheetSha,cssSha);
  const owner=fs.readFileSync(path.join(nextHome.payload,'visual-search/hotel-details-v1.js'));
  assert.equal(createHash('sha256').update(owner).digest('hex'),ownerSha);
  const routes={home:nextHome.prefix+'/',search:nextHome.prefix+'/poisk-turov/'};
  const server=await startServer(nextHome,assets,routes);
  try{
    const groups=[];
    for(const screen of screens)for(const cpu of [1,4]){
      await sample(browser,server,routes,screen,cpu,cpu===1?path.join(output,`canonical-next-hotel-dense-list-${screen.width}x${screen.height}.png`):null);
      const samples=[];
      for(let i=0;i<6;i++)samples.push(await sample(browser,server,routes,screen,cpu));
      groups.push({screen,cpu,samples});
    }
    const report={runner:process.env.SEARCH3_SOURCE_SHA,source,appSha,ownerSha,cssSha,browser:browser.version(),groups};
    fs.writeFileSync(path.join(output,'canonical-next-hotel-reveal-frame-profile.json'),JSON.stringify(report,null,2)+'\n');
  }finally{await server.close();}
};