'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {gzipSync}=require('node:zlib');
const {execFileSync}=require('node:child_process');
const {exactAssets,startServer}=require('./search3-next-compact-calendar.cjs');
const source='5216e23d6a2dc962dffaa9ef0005cf13c5800fef',release='c207301e4e20103e401511c115b682562ac1fc6d';
const app='0cd7e80b3c3f9c3ec1cb276f0273001c4f0c76cfb5fa546db91911e3d82efc77',css='0db189a9fbd6fbc74d38b71c0f79f92c7ecad4a2847151d8d3f7fe0c5e101b1a';
const screens=[{width:430,height:932,dpr:3,touch:true},{width:1280,height:720,dpr:1,touch:false}];
const future=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
const query=new URLSearchParams({scenario:'family',origin:'Москва',country:'4',from:future(14),to:future(20),minNights:'7',maxNights:'7',adults:'3',ages:'0,12',stars:'5',meals:'Всё включено',max:'240000'});
const digest=body=>createHash('sha256').update(body).digest('hex');
function ranges(coverage,length){
 const unique=new Map();
 for(const fn of coverage.functions)for(const r of fn.ranges){
  const {startOffset:start,endOffset:end,count}=r;
  assert(Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&end>start&&end<=length&&count>=0);
  const k=start+':'+end;
  if(!unique.has(k)||unique.get(k).count<count)unique.set(k,{start,end,count});
 }
 const sorted=[...unique.values()].sort((a,b)=>a.start-b.start||b.end-a.end);
 const limits=[...new Set(sorted.flatMap(r=>[r.start,r.end]))].sort((a,b)=>a-b);
 const active=[],result=[];
 let at=0;
 for(let i=0;i<limits.length-1;i++){
  const point=limits[i];
  while(active.length&&active.at(-1).end<=point)active.pop();
  while(sorted[at]?.start===point){
   const row=sorted[at++];
   assert(!active.length||row.end<=active.at(-1).end,'coverage ranges nest or are disjoint');
   active.push(row);
  }
  if(active.at(-1)?.count)result.push([point,limits[i+1]]);
 }
 return result;
}
function union(input){
 const byStart=[...input].sort((a,b)=>a[0]-b[0]||a[1]-b[1]),output=[];
 for(const [start,end]of byStart){
  if(output.length&&start<=output.at(-1)[1])output.at(-1)[1]=Math.max(end,output.at(-1)[1]);
  else output.push([start,end]);
 }
 return output;
}
const bytes=(code,segments)=>segments.reduce((sum,[start,end])=>sum+Buffer.byteLength(code.slice(start,end)),0);
function assetsForCoverage(nextHome,paths){
 const names=['app.js','filter-panel-v1.js','offer-list-v1.js','hotel-details-v1.js','flight-picker-ui-v1.js','flight-picker-v18.js','preview-lead.js','public-config-v1.js'];
 return new Map(names.map(name=>{
  const assetPath='visual-search/'+name,raw=fs.readFileSync(path.join(nextHome.payload,assetPath));
  return [paths.home+assetPath,{name,code:raw.toString('utf8'),raw:raw.length,gzip:gzipSync(raw).length,sha:digest(raw)}];
 }));
}
async function sample(browser,server,paths,scripts,screen){
 const context=await browser.newContext({viewport:{width:screen.width,height:screen.height},deviceScaleFactor:screen.dpr,hasTouch:screen.touch,isMobile:screen.touch,
  reducedMotion:'reduce',serviceWorkers:'block',proxy:{server:server.origin,bypass:'127.0.0.1'}});
 const page=await context.newPage(),cdp=await context.newCDPSession(page);
 const invalid=[],errors=[],requests=new Set(),stages=[],accumulated=new Map();
 page.on('request',request=>{
  const url=new URL(request.url());
  if(url.origin!==server.origin||request.method()!=='GET')invalid.push([request.method(),url.origin,url.pathname]);
  if(scripts.has(url.pathname))requests.add(url.pathname);
 });
 page.on('pageerror',error=>errors.push(error.message));
 const action=locator=>screen.touch?locator.tap():locator.click();
 const amount=async locator=>Number((await locator.textContent()).replace(/\D/g,''));
 async function snapshot(stage){
  const {result}=await cdp.send('Profiler.takePreciseCoverage');
  const batch=new Map();
  for(const hit of result){
   if(!hit.url.startsWith(server.origin+'/'))continue;
   const url=new URL(hit.url),asset=scripts.get(url.pathname);
   if(!asset)continue;
   const version=url.searchParams.get('v');
   if(version&&/^[0-9a-f]{12,64}$/.test(version))assert(asset.sha.startsWith(version),asset.name);
   const used=ranges(hit,asset.code.length);
   batch.set(url.pathname,[...(batch.get(url.pathname)??[]),...used]);
  }
  const rows=[];
  for(const [url,asset]of scripts){
   const hit=union(batch.get(url)??[]);
   const ran=union([...(accumulated.get(url)??[]),...hit]);
   accumulated.set(url,ran);
   rows.push({name:asset.name,requested:requests.has(url),stageBytes:bytes(asset.code,hit),throughStageBytes:bytes(asset.code,ran),ranges:ran});
  }
  stages.push({stage,rows});
 }
 try{
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.startPreciseCoverage',{callCount:true,detailed:true});
  assert.equal((await page.goto(server.origin+paths.home+'?'+query,{waitUntil:'domcontentloaded'})).status(),200);
  const find=page.locator('#search-form .search-submit:not(:disabled)');
  await find.waitFor();
  const initial=await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio,navigator.maxTouchPoints>0,document.querySelector('#quick-meal').nextElementSibling.id,window.V2_CONFIG?.api]);
  assert.deepEqual(initial,[screen.width,screen.height,screen.dpr,screen.touch,'quick-budget',null]);
  await snapshot('form');
  await action(page.locator('#quick-budget'));
  const budget=page.locator('#budget-max');
  await budget.waitFor();
  await budget.fill('235000');
  await action(page.locator('#modal[open] [data-action="apply-budget"]'));
  await page.waitForFunction(()=>!document.querySelector('#modal').open);
  await snapshot('budget');
  await Promise.all([page.waitForURL(url=>url.pathname===paths.search),action(find)]);
  const price=page.locator('#hotel-900001 .starting-price strong');
  await price.waitFor();
  assert.equal(await amount(price),186400);
  assert.deepEqual(await page.evaluate(()=>[window.V2_CONFIG?.api,window.V2_CONFIG?.anexApi]),[null,null]);
  await snapshot('results');
  await action(page.locator('#hotel-900001 h3 [data-action="hotel-details"]'));
  const room=page.locator('#modal[open] [data-action="select-hotel-offer"][data-key="demo-flight-24"]');
  await room.waitFor();
  await snapshot('rooms');
  await action(room);
  const application=page.locator('#modal[open] .application-review-card'),footer=page.locator('#modal-footer .footer-total>strong');
  await application.waitFor();
  assert.equal(await amount(footer),186400);
  await snapshot('application');
  await action(page.locator('#modal[open] [data-action="contact-flights"]'));
  const flight=page.locator('#tour-flight-options [name="flight-pair"][value="2"]');
  await flight.waitFor();await action(flight);assert.equal(await flight.isChecked(),true);
  await snapshot('flights');
  await action(page.locator('#modal[open] [data-action="apply-flight"]'));
  await application.waitFor();
  const breakdown=page.locator('#modal .application-price-breakdown');
  const amounts={};
  for(const key of ['tour','flight','total'])amounts[key]=await amount(breakdown.locator('[data-price-part="'+key+'"] dd'));
  assert.deepEqual(amounts,{tour:186400,flight:2600,total:189000});
  await snapshot('price');
  await action(page.locator('#messenger-entry [data-action="modal-back"]'));
  const retained=page.locator('#modal[open] [data-action="select-hotel-offer"][data-key="demo-flight-24"][aria-pressed="true"]');
  const offerTotal=page.locator('#modal[open] #detail-total');
  await retained.or(offerTotal).first().waitFor();
  if(await offerTotal.isVisible())assert.equal(await amount(offerTotal),189000);
  await snapshot('return');
  assert.deepEqual(invalid,[]);assert.deepEqual(errors,[]);assert.deepEqual(server.rejected,[]);
  return {screen,stages,amounts};
 }finally{await cdp.send('Profiler.stopPreciseCoverage').catch(()=>{});await context.close();}
}
module.exports=async function profileSearchJavaScript(browser,nextHome,output){
 const root=path.resolve(__dirname,'..'),assets=exactAssets(nextHome);
 assert.equal(assets.appSha,app);assert.equal(assets.sheetSha,css);
 const files=execFileSync('git',['diff','--name-only',release,'HEAD'],{cwd:root,encoding:'utf8'}).trim().split('\n').sort();
 assert.deepEqual(files,['tests/search3-entry-owner-browser.cjs','tests/search3-next-js-stage-coverage.cjs']);
 const paths={home:nextHome.prefix+'/',search:nextHome.prefix+'/poisk-turov/'};
 const scripts=assetsForCoverage(nextHome,paths),server=await startServer(nextHome,assets,paths);
 try{
  const runs=[];
  for(const screen of screens)for(let i=0;i<2;i++)runs.push(await sample(browser,server,paths,scripts,screen));
  const report={runner:process.env.SEARCH3_SOURCE_SHA,source,release,app,css,browser:browser.version(),runs,
   assets:[...scripts.values()].map(({code,...row})=>row)};
  fs.writeFileSync(path.join(output,'canonical-next-js-stage-coverage.json'),JSON.stringify(report,null,2)+'\n');
 }finally{await server.close();}
};
module.exports.ranges=ranges;
module.exports.union=union;
module.exports.bytes=bytes;
