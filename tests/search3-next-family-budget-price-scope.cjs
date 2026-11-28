'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {compile}=require('../scripts/build/search3-js/visual-entry.cjs');
const {exactAssets,startServer}=require('./search3-next-compact-calendar.cjs');
const source='5216e23d6a2dc962dffaa9ef0005cf13c5800fef',release='c207301e4e20103e401511c115b682562ac1fc6d';
const pinned={app:'0cd7e80b3c3f9c3ec1cb276f0273001c4f0c76cfb5fa546db91911e3d82efc77',
 raw:'62f71e5231cd5c4f28f1cc03bd6080084e8f34c8269a3278920d7219d36af3c5',
 css:'0db189a9fbd6fbc74d38b71c0f79f92c7ecad4a2847151d8d3f7fe0c5e101b1a',
 candidateRaw:'eede8b5cabc723406d72439403bc8fcf5d503b79e2a028974e7caad5c226f47a',candidateCompiled:'e03aaae5a6dfeb1fb20c2747b43a02a54173bc4a958b7a4c7a5e999c192cdcb6'};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const edits=[["model.acceptPrice(offer.total)","model.acceptPrice(offer.total,offer)"],["  let minimum=null;\n  // Keep the first in-budget match per hotel. If none fits, this pass has\n  // already seen every higher-priced offer that meets the other conditions.\n  budgetPreview.count=countMatchingHotels({...model,filters,acceptPrice(total){\n   if(total<=max)return true;\n   minimum=minimum===null?total:Math.min(minimum,total);\n   return false;\n  }});\n  return budgetPreview.count?null:minimum;","  let minimum=null,minimumNeedsInfantPrice=false;\n  // Keep the first in-budget match per hotel. If none fits, this pass has\n  // already seen every higher-priced offer that meets the other conditions.\n  budgetPreview.count=countMatchingHotels({...model,filters,acceptPrice(total,offer){\n   const needsInfantPrice=budgetPreview.needsInfantPrice?.(offer)===true;\n   if(total<=max){\n    budgetPreview.infantPriceUnconfirmed||=needsInfantPrice;\n    return true;\n   }\n   if(minimum===null||total<minimum){\n    minimum=total;\n    minimumNeedsInfantPrice=needsInfantPrice;\n   }else if(total===minimum)minimumNeedsInfantPrice&&=needsInfantPrice;\n   return false;\n  }});\n  if(budgetPreview.count)return null;\n  budgetPreview.infantPriceUnconfirmed=minimumNeedsInfantPrice;\n  return minimum;"],[" const budgetPreview={count:null},minimum=canSuggest?minimumHotelOfferTotal(model,null,budgetPreview):null;\n const count=budgetPreview.count??countMatchingHotels(model);"," const budgetPreview={count:null,infantPriceUnconfirmed:false,\n  needsInfantPrice:offer=>unknownInfantCharge(offer)&&!offer.cached};\n const minimum=canSuggest?minimumHotelOfferTotal(model,null,budgetPreview):null;\n const count=budgetPreview.count??countMatchingHotels({...model,acceptPrice(_total,offer){\n  budgetPreview.infantPriceUnconfirmed||=budgetPreview.needsInfantPrice(offer);\n  return true;\n }});"],["<small>Цена за весь тур и всех туристов</small>","<small>Бюджет за весь тур и всех туристов</small>"],[" apply.disabled=!valid;recovery.hidden=true;apply.textContent='Применить бюджет';"," const priceScope=$('#budget-price-note');\n priceScope.textContent='Цены и наличие уточняются при выборе тура.';\n apply.disabled=!valid;recovery.hidden=true;apply.textContent='Применить бюджет';"],["<p class=\"budget-price-note\">Цены и наличие уточняются при выборе тура.</p>","<p class=\"budget-price-note\" id=\"budget-price-note\">Цены и наличие уточняются при выборе тура.</p>"],[" if(count)apply.textContent=`Применить · ${hotelCountText(count)}`;"," if(count){\n  apply.textContent=`Применить · ${hotelCountText(count)}`;\n  if(budgetPreview.infantPriceUnconfirmed)priceScope.textContent='Доплата за младенца уточняется. Итог может измениться при выборе тура.';\n }"],["  preview.textContent='Ближайшая цена среди загруженных туров с вашими условиями — '+money(minimum)+'.';","  preview.textContent=budgetPreview.infantPriceUnconfirmed\n   ?'Ближайшая цена из выдачи — '+money(minimum)+'. Доплата за младенца уточняется.'\n   :'Ближайшая цена среди загруженных туров с вашими условиями — '+money(minimum)+'.';"]];

const screens=[{width:430,height:932,dpr:3,touch:true},{width:1280,height:720,dpr:1,touch:false}];
const date=days=>new Date(Date.now()+86400000*days).toISOString().slice(0,10);
const query=new URLSearchParams({scenario:'family',searched:'1',origin:'Москва',country:'4',from:date(14),to:date(20),
 minNights:'7',maxNights:'7',adults:'3',ages:'0,12',stars:'5',meals:'Всё включено',max:'235000'});

function fixture({search,unknown}){
 if(location.pathname!==search)return;
 const stats=window.familyBudgetProof={calls:0,packets:0};
 let adapter;
 Object.defineProperty(window,'AnyTourPrototypeData',{configurable:true,get:()=>adapter,set(data){
  const descriptors=Object.getOwnPropertyDescriptors(data),original=descriptors.search?.value;
  if(typeof original!=='function'){adapter=data;return;}
  descriptors.search={...descriptors.search,value:function(query,emit,...rest){
   stats.calls++;
   return Reflect.apply(original,this,[query,event=>{
    if(event?.type!=='results')return emit(event);
    const hotel=event.hotels?.find(item=>item.id===900001);
    const seed=hotel?.offers.find(item=>item.key==='demo-flight-24')||hotel?.offers[0];
    if(!seed)return emit({...event,hotels:[]});
    const infantCharge=unknown?{status:'unknown',amount:null,includedInSearchPrice:null}:
      {status:'known',amount:0,includedInSearchPrice:true};
    const offer={...seed,search:structuredClone(query),adults:query.adults,ages:query.ages.slice(),
      provider:'anex',cached:false,total:121000,raw:{...seed.raw,infantCharge}};
    stats.packets++;
    return emit({...event,hotels:[{...hotel,offers:[offer]}]});
   },...rest]);
  }};
  adapter=Object.freeze(Object.create(Object.getPrototypeOf(data),descriptors));
 }});
}

async function visit(browser,server,paths,screen,mode,output){
 const context=await browser.newContext({viewport:{width:screen.width,height:screen.height},
  deviceScaleFactor:screen.dpr,hasTouch:screen.touch,isMobile:screen.touch,reducedMotion:'reduce',
  serviceWorkers:'block',proxy:{server:server.origin,bypass:'127.0.0.1'}});
 try{
  const page=await context.newPage(),errors=[],unexpected=[];
  const unknown=mode!=='known',candidate=mode!=='before';
  const text=locator=>locator.textContent();
  const amount=label=>Number(label.replace(/\D/g,''));
  const go=locator=>screen.touch?locator.tap():locator.click();
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{
   const url=new URL(request.url());
   if(url.origin!==server.origin||request.method()!=='GET')unexpected.push([request.method(),url.origin,url.pathname]);
  });
  await page.addInitScript(fixture,{search:paths.search,unknown});
  assert.equal((await page.goto(server.origin+paths.search+'?'+query,{waitUntil:'domcontentloaded'})).status(),200);
  const card=page.locator('#hotel-900001');
  const price=card.locator('.starting-price strong');
  await price.waitFor();
  assert.equal(amount(await text(price)),121000);
  const openBudget=async()=>{
   const edit=page.locator('#applied-search [data-action="edit-search"]:visible');
   if(await edit.count())await go(edit);
   else if(!(await page.locator('#quick-budget').isVisible())){
    await go(page.locator('#compact-search [data-action="top"]:visible').last());
   }
   const budget=page.locator('#quick-budget:visible');
   await go(budget);
   await page.locator('#budget-max:visible').waitFor();
  };
  const scope=()=>{
   const params=new URL(page.url()).searchParams;
   return ['origin','country','adults','ages','meals','minNights','maxNights'].map(key=>params.get(key));
  };
  const applied=scope();
  await openBudget();
  const field=page.locator('#budget-max:visible'),recovery=page.locator('#budget-recovery:visible'),preview=page.locator('#budget-preview:visible');
  await field.fill('115000');
  await recovery.waitFor();
  assert.equal(await recovery.getAttribute('data-value'),'121000');
  const summary=await text(preview);
  const note=page.locator('.budget-price-note:visible');
  const fitsFirstScreen=locator=>locator.evaluate(node=>{
   const range=document.createRange();
   range.selectNodeContents(node);
   const lines=[...range.getClientRects()];
   const clip=node.closest('#modal-body')?.getBoundingClientRect();
   return lines.length>0&&lines.every(rect=>rect.width>0&&rect.height>0&&
    rect.left>=Math.max(0,clip?.left??0)&&rect.right<=Math.min(innerWidth,clip?.right??innerWidth)&&
    rect.top>=Math.max(0,clip?.top??0)&&rect.bottom<=Math.min(innerHeight,clip?.bottom??innerHeight));
  });
  const lowBudgetNote=await text(candidate&&unknown?preview:note);
  const recoveryNoteInViewport=await fitsFirstScreen(preview);
  const recoveryActionInViewport=await fitsFirstScreen(recovery);
  assert(recoveryNoteInViewport,'recovery price and its qualification are visible without scrolling');
  assert(recoveryActionInViewport,'recovery action is visible without scrolling');
  assert.equal(/доплата за младенца уточняется/i.test(lowBudgetNote),candidate&&unknown);
  assert.match(summary,/Ближайшая цена/);
  const steps=await page.evaluate(()=>({ ...window.familyBudgetProof,api:window.V2_CONFIG?.api,anexApi:window.V2_CONFIG?.anexApi }));
  assert(steps.packets>0);assert.equal(steps.api,null);assert.equal(steps.anexApi,null);
  const caption='canonical-next-family-budget-price-scope-'+screen.width+'x'+screen.height+'-'+mode;
  const frames=[caption+'-recovery.png',caption+'-return.png'];
  await page.screenshot({path:path.join(output,frames[0]),animations:'disabled'});
  await go(recovery);
  await field.waitFor({state:'hidden'});
  await page.waitForURL(url=>url.searchParams.get('max')==='121000');
  await price.waitFor();
  assert.equal(amount(await text(price)),121000);
  if(unknown)assert.match(await text(card.locator('.fuel-note')),/доплата за младенца/i);
  await openBudget();
  assert.equal(await field.inputValue(),'121000');
  const retained=await text(note);
  const retainedNoteInViewport=await fitsFirstScreen(note);
  assert(retainedNoteInViewport,'the note is still in view after reopening');
  assert.deepEqual(scope(),applied,'applied family, resort and meals are preserved');
  assert.equal(/доплата за младенца уточняется/i.test(retained),candidate&&unknown);
  assert(await page.locator('#quick-meal').isVisible());
  assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio,navigator.maxTouchPoints>0]),[
   screen.width,screen.height,screen.dpr,screen.touch]);
  assert.deepEqual(await page.evaluate(()=>({...window.familyBudgetProof,api:window.V2_CONFIG?.api,anexApi:window.V2_CONFIG?.anexApi})),steps);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(server.rejected,[]);
  await page.screenshot({path:path.join(output,frames[1]),animations:'disabled'});
  return {screen,mode,summary,lowBudgetNote,retained,applied,recoveryNoteInViewport,recoveryActionInViewport,retainedNoteInViewport,cap:121000,searches:steps.calls,frames};
 }finally{await context.close();}
}

module.exports=async function checkFamilyBudget(browser,nextHome,output){
 const root=path.resolve(__dirname,'..');
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'});
 assert.deepEqual(git('diff','--name-only',release,'HEAD').trim().split('\n').sort(),[
  'tests/search3-entry-owner-browser.cjs','tests/search3-next-family-budget-price-scope.cjs']);
 const exact=exactAssets(nextHome);
 assert.equal(exact.appSha,pinned.app);
 assert.equal(exact.sheetSha,pinned.css);
 let raw=git('show',release+':v2/visual-search/app.js');assert.equal(digest(raw),pinned.raw);
 for(const [before,after] of edits){
  assert.equal(raw.split(before).length,2);
  raw=raw.replace(before,()=>after);
 }
 assert.equal(digest(raw),pinned.candidateRaw);
 const code=await compile(raw,{privateFunctions:true});
 assert.equal(digest(code),pinned.candidateCompiled);
 const appUrl=exact.appUrl.replace(pinned.app.slice(0,12),pinned.candidateCompiled.slice(0,12));
 const rendered=html=>{assert.equal(html.split(exact.appUrl).length,2);return html.replace(exact.appUrl,appUrl);};
 const next={...exact,code:Buffer.from(code),appUrl,appSha:pinned.candidateCompiled,home:rendered(exact.home),search:rendered(exact.search)};
 const paths={home:nextHome.prefix+'/',search:nextHome.prefix+'/poisk-turov/'};
 const before=await startServer(nextHome,exact,paths);
 try{
  const after=await startServer(nextHome,next,paths);
  try{
   const cases=[];
   for(const screen of screens)for(const mode of ['before','after','known']){
    cases.push(await visit(browser,mode==='before'?before:after,paths,screen,mode,output));
   }
   fs.writeFileSync(path.join(output,'canonical-next-family-budget-price-scope.json'),JSON.stringify({
    source,release,browser:browser.version(),runner:process.env.SEARCH3_SOURCE_SHA,pinned,cases
   },null,2)+'\n');
  }finally{await after.close();}
 }finally{await before.close();}
};
