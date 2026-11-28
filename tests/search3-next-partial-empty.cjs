'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {exactAssets,startServer}=require('./search3-next-compact-calendar.cjs');
const {createHash}=require('node:crypto');
const {compile}=require('../scripts/build/search3-js/visual-entry.cjs');
const hash=input=>createHash('sha256').update(input).digest('hex');
const changes=[["model.acceptPrice(offer.total)","model.acceptPrice(offer.total,offer)"],["  let minimum=null;\n  // Keep the first in-budget match per hotel. If none fits, this pass has\n  // already seen every higher-priced offer that meets the other conditions.\n  budgetPreview.count=countMatchingHotels({...model,filters,acceptPrice(total){\n   if(total<=max)return true;\n   minimum=minimum===null?total:Math.min(minimum,total);\n   return false;\n  }});\n  return budgetPreview.count?null:minimum;","  let minimum=null,minimumNeedsInfantPrice=false;\n  // Keep the first in-budget match per hotel. If none fits, this pass has\n  // already seen every higher-priced offer that meets the other conditions.\n  budgetPreview.count=countMatchingHotels({...model,filters,acceptPrice(total,offer){\n   const needsInfantPrice=budgetPreview.needsInfantPrice?.(offer)===true;\n   if(total<=max){\n    budgetPreview.infantPriceUnconfirmed||=needsInfantPrice;\n    return true;\n   }\n   if(minimum===null||total<minimum){\n    minimum=total;\n    minimumNeedsInfantPrice=needsInfantPrice;\n   }else if(total===minimum)minimumNeedsInfantPrice&&=needsInfantPrice;\n   return false;\n  }});\n  if(budgetPreview.count)return null;\n  budgetPreview.infantPriceUnconfirmed=minimumNeedsInfantPrice;\n  return minimum;"],[" const budgetPreview={count:null},minimum=canSuggest?minimumHotelOfferTotal(model,null,budgetPreview):null;\n const count=budgetPreview.count??countMatchingHotels(model);"," const budgetPreview={count:null,infantPriceUnconfirmed:false,\n  needsInfantPrice:offer=>unknownInfantCharge(offer)&&!offer.cached};\n const minimum=canSuggest?minimumHotelOfferTotal(model,null,budgetPreview):null;\n const count=budgetPreview.count??countMatchingHotels({...model,acceptPrice(_total,offer){\n  budgetPreview.infantPriceUnconfirmed||=budgetPreview.needsInfantPrice(offer);\n  return true;\n }});"],["<small>Цена за весь тур и всех туристов</small>","<small>Бюджет за весь тур и всех туристов</small>"],[" apply.disabled=!valid;recovery.hidden=true;apply.textContent='Применить бюджет';"," const priceScope=$('#budget-price-note');\n priceScope.textContent='Цены и наличие уточняются при выборе тура.';\n apply.disabled=!valid;recovery.hidden=true;apply.textContent='Применить бюджет';"],["<p class=\"budget-price-note\">Цены и наличие уточняются при выборе тура.</p>","<p class=\"budget-price-note\" id=\"budget-price-note\">Цены и наличие уточняются при выборе тура.</p>"],[" if(count)apply.textContent=`Применить · ${hotelCountText(count)}`;"," if(count){\n  apply.textContent=`Применить · ${hotelCountText(count)}`;\n  if(budgetPreview.infantPriceUnconfirmed)priceScope.textContent='Доплата за младенца уточняется. Итог может измениться при выборе тура.';\n }"],["  preview.textContent='Ближайшая цена среди загруженных туров с вашими условиями — '+money(minimum)+'.';","  preview.textContent=budgetPreview.infantPriceUnconfirmed\n   ?'Ближайшая цена из выдачи — '+money(minimum)+'. Доплата за младенца уточняется.'\n   :'Ближайшая цена среди загруженных туров с вашими условиями — '+money(minimum)+'.';"],[" const failed=!items.length&&!r.pending&&!providerPending&&(r.phase==='error'||r.phase==='complete'&&providerFailure),fallback=r.databaseError&&items.length>0;"," const finishedWithProviderError=r.phase==='complete'&&providerFailure;\n const receivedToursOutsideFilters=!items.length&&finishedWithProviderError&&!r.exactRefresh&&r.currentInventory\n  &&hotels.some(hotel=>hotel.offers?.length);\n const failed=!items.length&&!r.pending&&!providerPending&&(r.phase==='error'||finishedWithProviderError&&!receivedToursOutsideFilters),fallback=r.databaseError&&items.length>0;"],[" const available=items.length?'Уже найденные туры доступны для выбора.':'Отсутствие результатов пока не означает, что подходящих туров нет.';"," const available=items.length?'Уже найденные туры доступны для выбора.':receivedToursOutsideFilters\n  ?'В полученной части нет туров с выбранными фильтрами.':'Отсутствие результатов пока не означает, что подходящих туров нет.';"]];
const previousCompiled='058c4a57c6d02de2a18434f7941501de8ad6ecb3bcc65c83589772a9105f911f';
const candidateCompiled='e7ea724dd1671b62f16e4188b44b3e7f6277907f9b39c25927717e89ce073cc0';
const budgetStatusChanges=[
  [
    "const response=responseFor(state.search),complete=",
    "const response=responseFor(state.search),finished="
  ],
  [
    "(complete||response.currentInventory",
    "(finished||response.currentInventory"
  ],
  [
    "`:complete?'В этом бюджете нет отелей с выбранными условиями.':'В загруженной части выдачи пока нет отелей в этом бюджете.';",
    "`:incomplete\n  ?'В загруженной части выдачи пока нет отелей в этом бюджете.'\n  :'В этом бюджете нет отелей с выбранными условиями.';"
  ],
  [
    " if(!count&&response.hotelProfiles==='loading'){preview.textContent='Загружаем данные отелей. Количество появится по мере загрузки.';return;}\n preview.textContent=count?`${hotelCountText(count)}",
    " if(!count&&response.hotelProfiles==='loading'){preview.textContent='Загружаем данные отелей. Количество появится по мере загрузки.';return;}\n const incomplete=!count&&searchDeliveryIncomplete(response);\n preview.textContent=count?`${hotelCountText(count)}"
  ],
  [
    " if(!count&&minimum!==null&&minimum>max){",
    " const canRecover=!count&&minimum!==null&&minimum>max;\n if(finished&&incomplete&&!canRecover){\n  priceScope.textContent='Получены не все предложения. В загруженной части выдачи пока нет отелей в этом бюджете.';\n  preview.textContent='';\n }\n if(canRecover){"
  ]
];

const source='5216e23d6a2dc962dffaa9ef0005cf13c5800fef',release='c207301e4e20103e401511c115b682562ac1fc6d';
const app='0cd7e80b3c3f9c3ec1cb276f0273001c4f0c76cfb5fa546db91911e3d82efc77',css='0db189a9fbd6fbc74d38b71c0f79f92c7ecad4a2847151d8d3f7fe0c5e101b1a';
const screens=[{width:430,height:932,dpr:3,touch:true},{width:1280,height:720,dpr:1,touch:false}];
const date=days=>new Date(Date.now()+86400000*days).toISOString().slice(0,10);
const query=new URLSearchParams({scenario:'family',searched:'1',origin:'Москва',country:'4',from:date(14),to:date(20),
 minNights:'7',maxNights:'7',adults:'3',ages:'0,12',stars:'5',meals:'Всё включено',max:'115000'});
const names=['origin','country','from','to','adults','ages','meals','minNights','maxNights','stars','max'];
const scope=Object.fromEntries(names.map(key=>[key,query.get(key)]));

function caseFixture({search,partial}){
 if(location.pathname!==search)return;
 const state=window.partialEmptyProbe={calls:0,packets:0,finished:0,loaded:[]};
 let adapter;
 Object.defineProperty(window,'AnyTourPrototypeData',{configurable:true,get:()=>adapter,set(data){
  const descriptors=Object.getOwnPropertyDescriptors(data),original=descriptors.search?.value;
  if(typeof original!=='function'){adapter=data;return;}
  descriptors.search={...descriptors.search,value:function(query,emit,...rest){
   state.calls++;
   return Reflect.apply(original,this,[query,event=>{
    if(event?.type==='results'){
     const row=event.hotels?.find(item=>item.id===900001);
     const seed=row?.offers.find(item=>item.key==='demo-flight-24')||row?.offers[0];
     if(seed){
      const offer={...seed,total:186400,search:structuredClone(query),adults:query.adults,ages:query.ages.slice()};
      state.packets++;
      state.loaded.push({hotel:row.id,price:offer.total,stars:4,ages:offer.ages,meal:offer.meal});
      return emit({...event,hotels:[{...row,stars:4,offers:[offer]}]});
     }
     return emit({...event,hotels:[]});
    }
    if(event?.type==='complete'){
     const sources={tourvisor:{status:'complete',offers:1},anex:{status:partial?'error':'complete',offers:0}};
     emit({type:'provider',provider:'tourvisor',status:'complete'});
     emit({type:'provider',provider:'anex',status:partial?'error':'complete'});
     const outcome=emit({...event,sources});
     state.finished++;
     return outcome;
    }
    return emit(event);
   },...rest]);
  }};
  adapter=Object.freeze(Object.create(Object.getPrototypeOf(data),descriptors));
 }});
}

async function sample(browser,server,paths,screen,mode,output){
 const context=await browser.newContext({viewport:{width:screen.width,height:screen.height},
  deviceScaleFactor:screen.dpr,hasTouch:screen.touch,isMobile:screen.touch,reducedMotion:'reduce',
  serviceWorkers:'block',proxy:{server:server.origin,bypass:'127.0.0.1'}});
 try{
  const page=await context.newPage(),errors=[],external=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{
   const url=new URL(request.url());
   if(url.origin!==server.origin||request.method()!=='GET')external.push([request.method(),url.origin,url.pathname]);
  });
  const partial=mode!=='complete-after',go=locator=>screen.touch?locator.tap():locator.click();
  const read=()=>page.evaluate(()=>({...window.partialEmptyProbe,api:window.V2_CONFIG?.api,anexApi:window.V2_CONFIG?.anexApi}));
  const queryScope=()=>Object.fromEntries(names.map(key=>[key,new URL(page.url()).searchParams.get(key)]));
  await page.addInitScript(caseFixture,{search:paths.search,partial});
  assert.equal((await page.goto(server.origin+paths.search+'?'+query,{waitUntil:'domcontentloaded'})).status(),200);
  await page.waitForFunction(()=>window.partialEmptyProbe?.finished>0);
  const empty=page.locator('#cards .recovery-empty'),status=page.locator('#search-status');
  await empty.waitFor();
  if(partial)await status.waitFor({state:'visible'});else await status.waitFor({state:'hidden'});
  assert.equal(await page.locator('#cards .hotel-card').count(),0,'the returned four-star hotel is outside the applied five-star filter');
  assert.deepEqual(queryScope(),scope);
  const receipt=await read();
  assert(receipt.packets>0);
  assert.equal(receipt.calls,1);
  assert(receipt.loaded.every(offer=>offer.hotel===900001&&offer.price===186400&&offer.stars===4));
  assert.equal(receipt.api,null);assert.equal(receipt.anexApi,null);
  assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio,navigator.maxTouchPoints>0]),
   [screen.width,screen.height,screen.dpr,screen.touch]);

  const pageState=await page.evaluate(()=>{
   const empty=document.querySelector('#cards .recovery-empty'),status=document.querySelector('#search-status');
   const actions=node=>[...node.querySelectorAll('button')].filter(button=>button.getClientRects().length>0)
    .map(button=>({name:button.textContent.trim(),action:button.dataset.action}));
   const height=node=>{const {top,bottom}=node.getBoundingClientRect();return {top,bottom,inViewport:Math.max(0,Math.min(innerHeight,bottom)-Math.max(0,top))};};
   return {
    empty:{title:empty.querySelector('h3').textContent,message:empty.querySelector('p').textContent,text:empty.textContent,actions:actions(empty),position:height(empty)},
    status:{title:status.querySelector('h3')?.textContent??'',message:status.querySelector('p')?.textContent??'',state:status.dataset.state??null,
     source:status.querySelector('[data-search-source="anex"]')?.textContent??'',actions:actions(status),hidden:status.hidden,position:height(status)}
   };
  });
  if(partial){
   assert.equal(pageState.status.title,'Получены не все предложения · ANEX');
   assert.match(pageState.status.message,/В полученной части нет туров с выбранными фильтрами/);
   assert.match(pageState.empty.text,/отсутствие результатов пока не означает/i);
   assert.match(pageState.empty.text,/Даты, туристы и фильтры сохранены/);
   assert.match(pageState.status.source,/ANEX.*не загрузились/i);
   assert.equal(pageState.empty.actions.filter(action=>action.action==='retry-search').length,1);
   assert.equal(pageState.status.actions.some(action=>action.action==='retry-search'),false);
   assert.equal(await page.locator('#cards .recovery-options').count(),0);
  }else{
   assert.match(pageState.empty.title,/Подходящих предложений пока нет/i);
   assert.equal(pageState.empty.actions.some(action=>action.action==='retry-search'),false);
  }
  const prefix='canonical-next-budget-partial-'+screen.width+'x'+screen.height+'-'+mode;
  await page.screenshot({path:path.join(output,prefix+'-result.png'),animations:'disabled'});
  const edit=partial?status.locator('[data-action="edit-search"]'):empty.locator('[data-action="edit-search"]');
  await go(edit);
  const meal=page.locator('#quick-meal:visible'),budget=page.locator('#quick-budget:visible');
  assert.match(await meal.textContent(),/Всё включено/i);assert.match(await budget.textContent(),/115[\s\u00a0\u202f]*000/);
  await go(budget);
  const low=page.locator('#budget-max:visible');
  await low.waitFor();
  assert.equal(await low.inputValue(),'115000');
  const preview=page.locator('#budget-price-note:visible');
  const budgetText=await preview.innerText();
  const expected=mode==='partial-after'
   ?'Получены не все предложения. В загруженной части выдачи пока нет отелей в этом бюджете.'
   :'Цены и наличие уточняются при выборе тура.';
  assert.equal(budgetText,expected);
  assert.equal(await page.locator('#budget-recovery').isVisible(),false);
  const previewRect=await preview.boundingBox();
  assert(previewRect&&previewRect.y>=0&&previewRect.y+previewRect.height<=screen.height,'budget result is visible in the first viewport');
  assert.deepEqual(queryScope(),scope);
  assert.deepEqual(await read(),receipt,'editing and opening the budget do not repeat the search');
  await page.screenshot({path:path.join(output,prefix+'-conditions.png'),animations:'disabled'});
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(server.rejected,[]);
  return {screen,mode,scope,pageState,receipt,budgetText,previewRect,frames:[prefix+'-result.png',prefix+'-conditions.png']};
 }finally{await context.close();}
}

module.exports=async function checkPartialEmpty(browser,nextHome,output){
 const root=path.resolve(__dirname,'..');
 const changed=execFileSync('git',['diff','--name-only',release,'HEAD'],{cwd:root,encoding:'utf8'}).trim().split('\n').sort();
 assert.deepEqual(changed,['tests/search3-entry-owner-browser.cjs','tests/search3-next-partial-empty.cjs']);
 const exact=exactAssets(nextHome);assert.equal(exact.appSha,app);assert.equal(exact.sheetSha,css);
 const paths={home:nextHome.prefix+'/',search:nextHome.prefix+'/poisk-turov/'};
 let raw=execFileSync('git',['show',release+':v2/visual-search/app.js'],{cwd:root,encoding:'utf8'});
 assert.equal(hash(raw),'62f71e5231cd5c4f28f1cc03bd6080084e8f34c8269a3278920d7219d36af3c5');
 for(const [before,after] of changes){
  assert.equal(raw.split(before).length,2);
  raw=raw.replace(before,()=>after);
 }
 assert.equal(hash(raw),'55ad6470071ab586bfc5f83a692b728d01c3bd6f331f8410ca6bebd7a2e0ecf6');
 const previous=await compile(raw,{privateFunctions:true});
 assert.equal(hash(previous),previousCompiled);
 for(const [before,after] of budgetStatusChanges){
  assert.equal(raw.split(before).length,2);
  raw=raw.replace(before,()=>after);
 }
 assert.equal(hash(raw),'153e9582c637d5dfebbb31b52e0925fb416a635d7231c8a4ac8706fd6626c283');
 const candidate=await compile(raw,{privateFunctions:true});
 assert.equal(hash(candidate),candidateCompiled);
 function withApp(code,sha){
  const appUrl=exact.appUrl.replace(app.slice(0,12),sha.slice(0,12));
  const version=html=>{
   assert.equal(html.split(exact.appUrl).length,2);
   return html.replace(exact.appUrl,appUrl);
  };
  return {...exact,code:Buffer.from(code),appUrl,appSha:sha,home:version(exact.home),search:version(exact.search)};
 }
 const baseline=await startServer(nextHome,withApp(previous,previousCompiled),paths);
 try{
  const fixed=await startServer(nextHome,withApp(candidate,candidateCompiled),paths);
  try{
   const cases=[];
   for(const screen of screens)for(const mode of ['partial-before','partial-after','complete-after']){
    cases.push(await sample(browser,mode==='partial-before'?baseline:fixed,paths,screen,mode,output));
   }
   fs.writeFileSync(path.join(output,'canonical-next-budget-partial.json'),JSON.stringify({
    source,release,runner:process.env.SEARCH3_SOURCE_SHA,app,css,previousCompiled,candidateCompiled,browser:browser.version(),cases
   },null,2)+'\n');
  }finally{await fixed.close();}
 }finally{await baseline.close();}
};
