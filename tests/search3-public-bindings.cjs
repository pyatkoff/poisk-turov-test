'use strict';
// Actual config/catalog/bootstrap/app/analytics owners with local fixture transports.
// All fetches are intercepted; these are not supplier or installed-page measurements.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {JSDOM,VirtualConsole}=require('jsdom');
const root=path.resolve(__dirname,'../v2'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
const app=read('visual-search/app.js'),plain=value=>JSON.parse(JSON.stringify(value));
const nativeApi='/_preview/search3-anex-candidate/api-anex-search3-preview.php',disabledLead='/_preview/search3-next-candidate/preview-lead-disabled.php';
function config(profile='live',bounded=false){const prefix=bounded?'/_preview/search3-site-candidate':'';return {schemaVersion:1,profile,scenario:'family',
 publicBase:prefix+'/poisk-turov/',resourceBase:prefix+'/visual-search/',api:'/api-v2.php',leadApi:disabledLead,
 anexApi:profile==='live'?nativeApi:null,metrikaCounter:0};}
// Reuse only compiled source. Every fixture still executes it in a fresh realm.
const scripts=new Map();
function box(settings=config(),pathname=settings.publicBase,query=''){
 const calls=[],events=[],listeners=new Map(),location=new URL('https://public-binding.invalid'+pathname+(query?'?'+query:''));
 const document={currentScript:{dataset:{search3PublicConfig:JSON.stringify(settings)}},addEventListener(){},createElement(){throw Error('No external scripts permitted');}};
 const context={URL,URLSearchParams,structuredClone,TextEncoder,AbortController,Date,Math,Map,Set,WeakMap,WeakSet,Promise,setTimeout,clearTimeout,
  crypto:require('node:crypto').webcrypto,location,document,performance:{now:()=>100},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail;}},
  addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);},
  dispatchEvent(event){events.push(event.type);for(const fn of listeners.get(event.type)||[])fn(event);},dataLayer:[],
  fetch:async(...args)=>{calls.push(args);throw Error('Unmocked transport');}};
 context.window=context;vm.createContext(context);
 const load=file=>{
  if(!scripts.has(file))scripts.set(file,new vm.Script(read(file),{filename:file}));
  return scripts.get(file).runInContext(context);
 };
 load('visual-search/public-config-v1.js');return {context,calls,events,load};
}
// The real document receives exact versions from the live renderer. A
// pointer over the page, a star or an immediate submit must not start hints.
function landingHints(){
 const urls=['/visual-search/styles.css?v=0123456789ab','/visual-search/public-data-v1.js?v=abcd01234567'];
 const controller='/visual-search/public-app-v1.js?v=abcd12345678';
 function simulate({connection={},value=urls.join(' '),home=true,desktop=false,app=controller,second=false,change={},original=false}={}){
  const h=home?box({...config(),entry:'home'},'/'):box(),w=h.context,d=w.document;
  const hints=[],button={},form={querySelector:()=>button};let handler;
  d.getElementById=id=>id==='search-form'?form:null;
  form.addEventListener=(type,fn,capture)=>{assert.equal(type,'click');assert(capture);handler=fn;};
  form.removeEventListener=(type,fn)=>{assert.equal(fn,handler);handler=null;};
  d.createElement=name=>{assert.equal(name,'link');return {};};
  d.head={append:node=>hints.push(node)};
  d.querySelector=selector=>{assert.equal(selector,'#modal img[src]:not([srcset])');return original?{}:null;};
  d.currentScript.dataset.search3ResultHints=value;w.navigator={connection};
  d.currentScript.dataset.search3ResultApp=app;
  w.matchMedia=query=>{assert.equal(query,'(min-width: 1024px) and (hover: hover) and (pointer: fine)');return {matches:desktop};};
  h.load('visual-search/public-bootstrap-v1.js');
  const click=(picker,trusted)=>handler?.({isTrusted:trusted,target:{closest:selector=>{
   assert.equal(selector,'button.search-field:enabled,button.quick-field:enabled');return picker;
  }}});
  click(true,false);click(false,true);assert.deepEqual(hints,[]);
  const field={},other={};
  click(field,true);click(field,true);
  const count=hints.length;
  click(other,false);click(null,true);assert.equal(hints.length,count);
  Object.assign(connection,change);
  if(second){click(other,true);click({},true);}
  assert.deepEqual(h.calls,[],'no catalogue or supplier requests');
  return hints;
 }
 assert.deepEqual(simulate(),urls.map((href,i)=>({rel:'prefetch',as:i?'script':'style',fetchPriority:'low',href})));
 for(const connection of [{saveData:true},...['slow-2g','2g','3g'].map(effectiveType=>({effectiveType}))])
  assert.deepEqual(simulate({connection,desktop:true}),[]);
 assert.deepEqual(simulate({desktop:true}),[...simulate(),{rel:'prefetch',as:'script',fetchPriority:'low',href:controller}]);
 const mobile=opts=>simulate({connection:{effectiveType:'4g'},second:true,...opts});
 assert.deepEqual(mobile(),simulate({desktop:true}));
 assert.deepEqual(mobile({second:false}),simulate());
 assert.deepEqual(mobile({original:true}),simulate());
 assert.deepEqual(mobile({change:{effectiveType:undefined}}),simulate());
 assert.deepEqual(simulate({second:true}),simulate());
 for(const change of [{saveData:true},{effectiveType:'3g'},{effectiveType:'2g'},{effectiveType:'slow-2g'}])
  assert.deepEqual(mobile({change}),simulate());
 for(const app of ['',controller+'0','https://invalid.example'+controller,urls[1]])
  for(const setup of [{desktop:true,app},{app,connection:{effectiveType:'4g'},second:true}])assert.deepEqual(simulate(setup),simulate());
 assert.deepEqual(simulate({home:false}),[]);
 assert.deepEqual(simulate({value:'https://invalid.example'+urls.join(' ')}),[]);
 assert.deepEqual(simulate({value:urls[0]}),[]);
}
landingHints();
function catalogBox(query,{home=false,mealPlans=false,live=false,emptyEntry=false,earlyStart=false}={}){
 const settings=home?{...config(),entry:'home'}:config();
 const h=box(settings,home?'/':'/poisk-turov/',query),w=h.context;
 // Synthetic catalog identities intentionally differ; only the actual crosswalk may map them.
 const departures=[{id:1,name:'Москва'},{id:33,russianName:'Калининград'}];
 w.fetch=async(input,options={})=>{
  const url=new URL(input,w.location.href);h.calls.push({path:url.pathname,query:url.search,body:options.body,cache:options.cache});
  let value;
  if(url.pathname==='/data/departures-v1.php')value={ok:true,items:departures};
  else if(url.pathname==='/_preview/search3-local-candidate/data/search3-local-results-read-v1.php'){
   const request=JSON.parse(options.body);
   assert.equal(request.action,'meal_catalog');
   value=mealPlans?{ok:true,data:{source:'anytour-search-meal-v1',provider:request.provider,scopeKey:'global',available:true,revision:'a'.repeat(64),
    plans:[{id:7,code:'all-inclusive',nameRu:'Всё включено',nativeIds:[request.provider==='anex'?'AI':'7']}]}}:{ok:false};
  }else if(url.pathname==='/_preview/search3-local-candidate/data/search3-destination-read-v1.php'){
   const regions=url.searchParams.get('action')==='regions';
   if(regions)assert.equal(url.searchParams.get('countryId'),'501');
   else assert.equal(url.searchParams.get('action'),'countries');
   value={ok:true,source:'anytour-destination-identities-v1',provider:'tourvisor',items:regions?
    [{id:'905',kind:'region',parentId:'501',name:'Хургада',tourvisorIds:['42']}]:[{id:'501',name:'Египет',tourvisorIds:['1']}]};
  }else throw Error('Forbidden transport '+url.pathname);
  return {ok:true,json:async()=>value};
 };
 w.V2Runtime={setSearchId(){},api:async action=>{h.calls.push({api:action});assert.equal(action,'meals','no supplier API operation');return [{id:3,name:'Fixture breakfast plus',fullName:'Завтраки'}];}};
 function boot(){
  h.load('search3-canonical-profiles-v1.js');
  if(emptyEntry)w.document.currentScript.dataset.search3Empty='1';
  h.load('prototype-search/data.js');
  if(live){
   w.AnyTourPrototypeLead={};w.document.getElementById=()=>null;
   h.load('visual-search/live-bridge.js');
  }
  if(!w.AnyTourPublicSearchURLV1)h.load('visual-search/public-url-v1.js');
  h.load('visual-search/public-bootstrap-v1.js');
  return h;
 }
 function start(marker='1',combined){
  const script=w.document.currentScript;
  w.document.currentScript={dataset:{search3Start:marker,search3PublicConfig:script.dataset.search3PublicConfig}};
  if(combined!==undefined)w.document.currentScript.dataset.search3Combined=combined;
  try{h.load('visual-search/public-config-v1.js');}finally{w.document.currentScript=script;}
 }
 return earlyStart?Object.assign(h,{start,boot}):boot();
}
function earlyStarRegressions(){
 const dom=new JSDOM(read('visual-search/index.html'));
 try{
  const d=dom.window.document,h=catalogBox('',{earlyStart:true,emptyEntry:true,mealPlans:true}),w=h.context;
  d.getElementById('search-form').dataset.search3Empty='';
  const buttons=[...d.querySelectorAll('#quick-stars button')];
  const pressed=()=>buttons.filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>Number(b.dataset.value)||'any');
  const click=value=>buttons.find(b=>(Number(b.dataset.value)||'any')===value).click();
  for(const button of buttons)button.disabled=true;
  w.document.querySelector=d.querySelector.bind(d);
  h.start();
  assert.ok(buttons.every(b=>!b.disabled));assert.deepEqual(pressed(),['any']);
  click(3);click(4);click(3);assert.deepEqual(pressed(),[4]);
  click('any');assert.deepEqual(pressed(),['any']);
  click(4);click(5);h.boot();
  assert.deepEqual(plain(w.AnyTourSearch3StartV1.finish()),[4,5]);
  click(3);assert.deepEqual(pressed(),[4,5],'early handler must detach before the app binds');
 }finally{dom.window.close();}
}
async function formStartRegressions(beginCase){
 earlyStarRegressions();
 const turn=()=>new Promise(resolve=>setImmediate(resolve));
 const prepare=({context:w})=>w.AnyTourPublicBootstrapV1.prepare(w.AnyTourPrototypeData,
  {query:w.location.search,origin:'Москва',startDay:'2026-11-21',endDay:'2027-05-20'});
 const formPath='/_preview/search3-local-candidate/data/search3-destination-read-v1.php?action=form_start';
 const reads=h=>{
  const names=h.calls.map(c=>c.api||(c.body?JSON.parse(c.body).provider:
   c.path===formPath?'combined':c.path==='/data/departures-v1.php'?'departures':new URLSearchParams(c.query).get('departureId')));
  // After a stale combined response either fallback can start first.
  if(names[0]==='combined')return ['combined',...names.slice(1).sort((a,b)=>Number(b==='tourvisor')-Number(a==='tourvisor'))];
  return [...names.slice(0,2).sort(),...names.slice(2)];
 };
 const packedMeals=()=>({source:'anytour-search-meal-v1',provider:'tourvisor',scopeKey:'global',
  available:true,revision:'b'.repeat(64),plans:[{id:17,code:'breakfast',nameRu:'Завтраки',nativeIds:['37']}]});
 function page(home=false){
  beginCase();
  const h=catalogBox('',{home,earlyStart:true,live:true,emptyEntry:true,mealPlans:true}),w=h.context,mock=w.fetch;
  const cities=[{id:33,name:'Калининград'},{id:71,russianName:'Москва'}];
  // Three different country IDs distinguish the combined response, the fallback and a changed city.
  h.form={ok:true,source:'anytour-search3-form-v1',items:plain(cities),departureId:71,
   countries:{ok:true,source:'anytour-destination-identities-v1',provider:'tourvisor',kind:'country',
    items:[{id:503,name:'Таиланд',tourvisorIds:['2']}]}};
  w.fetch=async(input,options={})=>{
   const url=new URL(input,w.location.href);
   if(url.pathname+url.search===formPath){
    h.calls.push({path:formPath,href:url.href,method:options.method??'GET',credentials:options.credentials,body:options.body});
    await h.cities;
    if(h.offline)throw Error('Local endpoint unavailable');
    return {ok:!h.notFound,status:h.notFound?404:200,json:async()=>{await h.formBody;return h.form;}};
   }
   const result=await mock(input,options),payload=await result.json();
   if(url.pathname.endsWith('/search3-local-results-read-v1.php')){
    h.mealRequest={method:options.method,credentials:options.credentials,cache:options.cache,query:JSON.parse(options.body)};
    await h.mealDelay;
   }
   if(url.pathname==='/data/departures-v1.php'){
    await (h.departureDelay??h.cities);
    // Moscow is neither first nor ID 1. Its identity must come from this response.
    payload.items=cities;
   }else if(url.searchParams.get('departureId')==='71'){
    await h.moscow;
    payload.items=[{id:502,name:'Турция',tourvisorIds:['4']}];
   }
   return {ok:true,json:async()=>payload};
  };
  return h;
 }
 // Manual monotonic time proves the deadline without network or real sleeps.
 function clock(h){
  const w=h.context,fetch=w.fetch,timers=new Map(),signals=[];
  let now=0,id=0;
  w.performance.now=()=>now;
  w.setTimeout=(run,ms)=>{timers.set(++id,{run,at:now+ms});return id;};
  w.clearTimeout=key=>timers.delete(key);
  w.fetch=(url,options)=>{signals.push(options?.signal);return fetch(url,options);};
  async function advance(to){
   await turn();
   for(;;){
    const first=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
    if(!first||first[1].at>to)break;
    timers.delete(first[0]);now=first[1].at;first[1].run();await turn();
   }
   now=to;
  }
  return {advance,signals,timers};
 }
 for(const body of [false,true]){
  const h=page(),c=clock(h);let finish;
  // Neither transport nor body reader reacts to abort. A late successful
  // result must never replace a recovered catalog.
  if(body)h.context.AbortController=undefined;
  h[body?'formBody':'cities']=new Promise(resolve=>{finish=resolve;});
  h.departureDelay=Promise.resolve();h.form.mealCatalog=packedMeals();
  h.start('1','1');h.boot();
  const result=prepare(h);
  await c.advance(2499);assert.deepEqual(reads(h),['combined']);
  await c.advance(2500);
  assert.equal((await result).catalog.countries[0].id,'502');
  assert.deepEqual(reads(h),['combined','tourvisor','departures','71']);
  if(!body)assert.equal(c.signals[0].aborted,true);
  finish();await turn();
  assert.equal(h.context.AnyTourPrototypeData.catalog.mealPlans[0].id,7);
  assert.equal(c.timers.size,0);
 }
 {
  const h=page(),c=clock(h);let releaseCities;
  h.formBody=h.moscow=new Promise(()=>{});
  h.departureDelay=new Promise(resolve=>{releaseCities=resolve;});
  h.start('1','1');const pending=h.context.AnyTourSearch3StartV1.take();
  await c.advance(4250);releaseCities();await turn();
  assert.deepEqual(reads(h),['combined','tourvisor','departures','71']);
  await c.advance(4999);assert.equal(pending.expired,false);
  assert.equal(c.signals.at(-1).aborted,false);
  await c.advance(5000);assert.equal(pending.expired,true);
  assert.equal(c.signals.at(-1).aborted,true);
  assert.equal(await pending.countries,null,'countries only receive the remaining 750ms');
  assert.equal(c.timers.size,0);
 }
 for(const combined of ['1',undefined]){
  const h=page(),c=clock(h);let release;
  h.cities=h.mealDelay=new Promise(resolve=>{release=resolve;});
  h.start('1',combined);h.boot();
  const failed=assert.rejects(prepare(h),/Не удалось загрузить города вылета/);
  await c.advance(5000);await failed;
  assert.deepEqual(reads(h),combined?['combined','tourvisor','departures']:['departures','tourvisor']);
  assert.ok(c.signals.every(signal=>signal.aborted));
  assert.equal(c.timers.size,0);
  assert.equal(h.calls.some(call=>call.api),false,'expiry cannot trigger a supplier departure read');
  release();await turn();
  assert.equal((await prepare(h)).catalog.countries[0].id,'502','manual retry gets a fresh budget');
 }
 {
  const h=page(),c=clock(h);h.form.mealCatalog=packedMeals();
  h.start('1','1');await c.advance(5001);h.boot();
  assert.equal((await prepare(h)).catalog.countries[0].id,'503','a late consumer can use an on-time response');
  assert.deepEqual(reads(h),['combined']);
  assert.equal(c.timers.size,0);
 }
 for(const changed of ['search','hash','history']){
  const h=page(),c=clock(h);let release;
  h.notFound=true;h.cities=new Promise(resolve=>{release=resolve;});
  h.start('1','1');
  if(changed==='history')h.context.history={state:{restored:true}};
  else h.context.location[changed]=changed==='search'?'?origin=Калининград':'#results';
  release();await turn();
  assert.deepEqual(reads(h),['combined'],changed+' supersedes unclaimed fallback reads');
  assert.equal(c.timers.size,0);
 }
 console.log('PASS form deadlines: fetch and JSON timeout, shared budget, manual retry and cancelled fallback');
 const link='?scenario=live&origin=Москва&country=503&from=2027-01-15&to=2027-01-21&minNights=7&maxNights=7&adults=2&ages=&searched=1&stars=4';
 function beforeData(h,query=link,{marker='1',history=null,hash='',path='/poisk-turov/'}={}){
  const w=h.context,next=new EventTarget();
  w.Date=class extends Date{constructor(...args){super(...(args.length?args:[2026,11,1]));}};
  w.location.pathname=path;w.location.search=query;w.location.hash=hash;w.history={state:history};
  w.document.currentScript.dataset.search3Receive=marker;
  w.document.currentScript.nextElementSibling=next;
  h.load('visual-search/public-config-v1.js');
  h.load('visual-search/public-url-v1.js');
  assert.deepEqual(reads(h),[],'the URL module is pure, config waits for its load');
  next.dispatchEvent(new Event('load'));
  assert.equal(w.AnyTourPrototypeData,undefined);
  return next;
 }
 {
  const h=page();
  const next=beforeData(h,link.replace('country=503','country=502'),{marker:'separate'});
  assert.deepEqual(reads(h),['departures','tourvisor']);
  next.dispatchEvent(new Event('load'));
  await turn();
  assert.deepEqual(reads(h),['departures','tourvisor','71']);
  h.boot();
  const ready=await prepare(h);
  assert.equal(ready.autoSearch,true);
  assert.equal(ready.catalog.countries[0].id,'502');
  assert.deepEqual(reads(h),['departures','tourvisor','71'],'reuse the three ordinary readers on handoff');
 }
 {
  const h=page();h.form.mealCatalog=packedMeals();
  const next=beforeData(h,link+'&min=10000&max=90000&utm_source=home');
  assert.deepEqual(reads(h),['combined'],'start as soon as the URL mapper validates the handoff');
  next.dispatchEvent(new Event('load'));
  await turn();h.boot();
  const prepared=await prepare(h);
  assert.equal(prepared.autoSearch,true);
  assert.equal(prepared.catalog.countries[0].id,'503');
  assert.deepEqual(reads(h),['combined'],'the adapter must reuse the settled read');
 }
 for(const [text,options] of [
  [link,{marker:'0'}],[link,{history:{}}],[link,{hash:'#results'}],[link,{path:'/'}],[link,{path:'/poisk-turov/index.php'}],
  [link+'&bad=1'],[link+'&food=1'],[link+'&stars=5'],[link+'&hotel=3'],[link+'&meals=Завтраки'],
  [link.replace('Москва','Калининград')],[link.replace('searched=1','searched=0')],[link.replace('country=503','country=0')],
  [link.replace('2027-01-15','2027-02-30')],[link.replace('2027-01-15','2026-12-01')],[link.replace('2027-01-21','2027-01-14')],
  [link.replace('minNights=7','minNights=9')],[link.replace('adults=2','adults=8')],[link.replace('ages=','ages=3,18')],
  [link.replace('stars=4','stars=7')],[link+'&min=99&max=10'],['?searched=1'],['?from=1&country=4&searched=1']
 ]){
  const h=page();
  beforeData(h,text,options);await turn();
  if(!options?.marker){
   const separate=page();
   beforeData(separate,text,{...options,marker:'separate'});await turn();
   assert.deepEqual(reads(separate),[],'no separate reads for '+text);
  }
  assert.deepEqual(reads(h),[],'do not prefetch '+text+' '+JSON.stringify(options));
 }
 {
  const h=page(),c=clock(h);let finish;
  h.cities=new Promise(resolve=>{finish=resolve;});h.departureDelay=Promise.resolve();
  beforeData(h,link.replace('country=503','country=502'));
  await c.advance(2000);h.boot();const ready=prepare(h);
  await c.advance(2499);assert.deepEqual(reads(h),['combined']);
  await c.advance(2500);assert.equal(c.signals[0].aborted,true);
  assert.equal((await ready).catalog.countries[0].id,'502');
  finish();await turn();assert.equal(c.timers.size,0);
  assert.deepEqual(reads(h),['combined','tourvisor','departures','71'],'preserve the original read deadline');
 }
 for(const changed of ['search','history','hash']){
  const h=page();let finish;
  h.cities=new Promise(resolve=>{finish=resolve;});h.notFound=true;
  beforeData(h);
  if(changed==='history')h.context.history.state={restored:true};
  else h.context.location[changed]=changed==='search'?'?searched=1&bad=1':'#results';
  finish();await turn();
  assert.deepEqual(reads(h),['combined'],changed+' invalidates unclaimed fallbacks');
 }
 {
  const h=page();h.form.mealCatalog=packedMeals();
  beforeData(h);await turn();
  h.context.location.search=link.replace('Москва','Калининград').replace('country=503','country=501');
  h.boot();const restored=await prepare(h);
  assert.equal(restored.catalog.origin,'Калининград');
  assert.equal(restored.catalog.countries[0].id,'501','the superseded snapshot cannot install stale countries');
 }
 function receiver(query,marker='1',history=null){
  const h=page(),w=h.context;
  h.form.mealCatalog=packedMeals();
  w.location.search=query;
  w.history={state:history};
  w.document.currentScript.dataset.search3Receive=marker;
  h.load('visual-search/public-config-v1.js');
  assert.deepEqual(reads(h),[],'a server capability alone cannot request a catalog');
  h.boot();
  return h;
 }
 {
  const h=receiver(link),prepared=await prepare(h);
  assert.deepEqual(reads(h),['combined']);
  assert.equal(prepared.autoSearch,true);
  assert.equal(prepared.catalog.origin,'Москва');
  assert.equal(prepared.catalog.countries[0].id,'503');
  assert.equal(new URLSearchParams(prepared.query).get('stars'),'4');
  assert.equal(h.context.AnyTourPrototypeData.catalog.mealPlans[0].id,17);
 }
 for(const suffix of ['&bad=1','&food=1']){
  const h=receiver(link+suffix);
  await assert.rejects(prepare(h),e=>e.publicSearchURL===true);
  assert.deepEqual(reads(h),[],'rejected links must stay local');
 }
 for(const [suffix,marker,history] of [['','0'],['','1',{}],['&meals=Завтраки'],['&hotel=5'],['&resorts=Хургада'],['&stars=5']]){
  const h=receiver(link.replace('country=503','country=502')+suffix,marker,history);
  assert.equal((await prepare(h)).catalog.countries[0].id,'502');
  assert.equal(reads(h).includes('combined'),false);
  assert.ok(['departures','anex','tourvisor','meals','71'].every(name=>reads(h).includes(name)));
 }
 {
  const h=receiver(link.replace('Москва','Калининград').replace('country=503','country=501'));
  assert.equal((await prepare(h)).catalog.origin,'Калининград');
  assert.ok(reads(h).includes('33')&&!reads(h).includes('combined'));
 }
 {
  const h=receiver(link.replace('country=503','country=888'));
  await assert.rejects(prepare(h),e=>e.reason==='country_unmapped');
  assert.deepEqual(reads(h),['combined']);
 }
 for(const action of ['destination','departure','cancel','other','escape','hash','stalled']){
  const dom=new JSDOM(read('visual-search/index.html'));
  try{
   const h=page(),w=h.context,d=dom.window.document;
   await turn(); // jsdom's own DOMContentLoaded must not stand in for the deferred app.
   for(const name of ['querySelector','addEventListener','removeEventListener'])w.document[name]=d[name].bind(d);
   const form=d.getElementById('search-form'),country=d.getElementById('country'),city=d.getElementById('departure-button');
   form.dataset.search3Empty='';form.setAttribute('aria-busy','true');country.disabled=city.disabled=true;
   h.form.mealCatalog=packedMeals();h.start('1','1');h.boot();await turn();
   assert.equal(d.getElementById('destination-label').textContent,'Таиланд','use the checked country when the normal default is unavailable');
   assert.equal(country.disabled,false);assert.equal(city.disabled,false);
   country.click();
   assert.equal(country.getAttribute('aria-busy'),'true');
   if(action==='departure')city.click();
   if(action==='cancel')country.click();
   if(action==='other')d.querySelector('#quick-stars button').click();
   if(action==='escape')d.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape'}));
   if(action==='hash')w.location.hash='#results';
   if(action==='stalled'){
    w.document.createElement=d.createElement.bind(d);
    d.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    assert.equal(country.disabled,true);assert.equal(city.disabled,true);
    assert.ok([...form.querySelectorAll('#quick-stars button')].every(b=>b.disabled));
    assert.match(form.textContent,/Обновить страницу/);
   }
   w.AnyTourSearch3StartV1.finish();
   assert.doesNotMatch(form.textContent,/Обновить страницу/);
   const result=await prepare(h);
   assert.equal(result.picker,['destination','departure'].includes(action)?action:undefined);
   assert.ok(!country.hasAttribute('aria-busy')&&!city.hasAttribute('aria-busy'));
   country.click();assert.equal(country.hasAttribute('aria-busy'),false);
   assert.deepEqual(reads(h),['combined']);
  }finally{dom.window.close();}
 }
 console.log('PASS public entry: early destination, change or cancel, one safe search handoff, gated links');
 for(const home of [false,true])for(const timing of ['pending','settled','late','missing']){
  const h=page(home);let release;
  h.cities=new Promise(resolve=>{release=resolve;});
  const early=timing==='pending'||timing==='settled';
  if(early)h.start();else h.boot();
  await turn();
  assert.deepEqual(reads(h),['departures','tourvisor'],timing+' starts independent local reads first');
  if(timing==='settled'){
   release();await turn();
   assert.deepEqual(reads(h),['departures','tourvisor','71'],'countries start before deferred scripts');
  }
  if(early)h.boot();
  if(timing==='late')h.start();
  const task=prepare(h);
  release();
  const result=await task;
  assert.equal(result.autoSearch,false);assert.equal(result.catalog.origin,'Москва');
  assert.equal(result.catalog.countries[0].id,'502');
  assert.equal(h.context.AnyTourPrototypeData.catalog.mealPlanAvailable,true);
  if(timing==='late')h.start();
  await turn();
  assert.deepEqual(reads(h),['departures','tourvisor','71'],timing+' spends exactly three local requests');
  assert.equal(h.calls[2].cache,'default');
 }
 for(const combined of [undefined,'1'])for(const [field,value] of [['search','?from=33&country=1&q=sea'],['hash','#results'],['pathname','/'],
  ['pathname','/poisk-turov/index.php'],['history',{state:{restored:true}}],['marker','0'],
  ['config',config('review')],['config',{...config(),leadApi:'/invalid'}]]){
  const h=page();
  if(field==='history')h.context.history=value;
  else if(field==='config')h.context.document.currentScript.dataset.search3PublicConfig=JSON.stringify(value);
  else if(field!=='marker')h.context.location[field]=value;
  h.start(field==='marker'?value:'1',combined);await turn();
  assert.deepEqual(h.calls,[],field+' must not start speculative requests');
 }
 for(const flag of ['0','true','01','https://external.invalid/']){
  const h=page();
  h.start('1',flag);h.boot();await prepare(h);
  assert.deepEqual(reads(h),['departures','tourvisor','71'],'only the exact opt-in may combine reads');
 }
 const legacyForm=['combined','tourvisor'];
 for(const home of [false,true])for(const settled of [false,true])for(const includeMeals of [true,false]){
  const h=page(home);let release;
  if(includeMeals)h.form.mealCatalog=packedMeals();
  const expected=includeMeals?['combined']:legacyForm;
  if(settled)h.form.departureId='71';
  if(home)h.form.items[1].id='71';
  h.cities=new Promise(resolve=>{release=resolve;});
  h.start('1','1');await turn();
  assert.deepEqual(reads(h),['combined'],'do not request a meal catalog while form_start is pending');
  assert.deepEqual(h.calls.find(c=>c.path===formPath),{
   path:formPath,href:h.context.location.origin+formPath,method:'GET',credentials:'same-origin',body:undefined
  });
  if(settled){release();await turn();assert.deepEqual(reads(h),expected);}
  h.boot();const ready=prepare(h);
  if(!settled)release();
  const result=await ready,data=h.context.AnyTourPrototypeData;
  assert.equal(result.autoSearch,false);assert.equal(result.catalog.origin,'Москва');
  assert.equal(result.catalog.countries[0].id,'503');assert.equal(data.catalog.mealPlanAvailable,true);
  const mealId=includeMeals?17:7;
  assert.equal(data.catalog.mealPlanRevision,(includeMeals?'b':'a').repeat(64));
  assert.equal(data.catalog.mealPlans[0].id,mealId);
  if(includeMeals){
   assert.deepEqual(plain(data.catalog.mealPlans),packedMeals().plans);
   assert.equal(data.supplierScope({meals:['Завтраки']}).meal,'37');
   assert.equal(data.mealPlan({meal:{id:37}}).id,17);
  }
  h.start('1','1');await turn();
  assert.deepEqual(reads(h),expected,'no extra read on handoff or repeated config');
  const next=await data.countries('Калининград');
  assert.equal(next.countries[0].id,'501');
  assert.deepEqual(reads(h),[...expected,'33']);
  assert.equal(data.catalog.mealPlans[0].id,mealId);
  assert.equal(h.calls.at(-1).cache,'no-store');
 }
 for(const [key,value] of [
  ['source','wrong-source'],['provider','anex'],['scopeKey','regional'],['available',1],['available',false],
  ['revision',null],['revision',['b'.repeat(64)]],['revision','b'.repeat(63)],['revision','z'.repeat(64)],['plans',[]],['plans',{}]
 ]){
  const h=page();h.form.mealCatalog={...packedMeals(),[key]:value};
  h.start('1','1');h.boot();
  const result=await prepare(h);
  assert.equal(result.catalog.countries[0].id,'503');
  assert.equal(h.context.AnyTourPrototypeData.catalog.mealPlans[0].id,7,'use the old meal catalog for invalid '+key);
  assert.deepEqual(reads(h),legacyForm);
  assert.deepEqual(h.mealRequest,{method:'POST',credentials:'same-origin',cache:'no-store',
   query:{action:'meal_catalog',provider:'tourvisor',scopeKey:'global'}});
 }
 {
  const h=page();h.form.mealCatalog=packedMeals();
  h.form.mealCatalog.plans[0].id='17';
  h.start('1','1');h.boot();await prepare(h);
  const data=h.context.AnyTourPrototypeData;
  assert.equal(data.catalog.mealPlanAvailable,false,'a valid envelope does not bypass the row validator');
  assert.equal(data.catalog.mealPlans.length,0);
  assert.equal(data.mealPlan({meal:{id:37}}),null);
  assert.deepEqual(reads(h),['combined']);
 }
 {
  const h=page();let release;
  h.notFound=true;h.form.mealCatalog=packedMeals();
  h.departureDelay=h.mealDelay=new Promise(resolve=>{release=resolve;});
  h.start('1','1');h.boot();await turn();
  assert.deepEqual(reads(h),[...legacyForm,'departures'],'after a rollback both old catalogs start independently');
  release();await prepare(h);
  assert.deepEqual(reads(h),[...legacyForm,'departures','71']);
 }
 for(const [reason,alter,needCities] of [
  ['wrong departure',h=>{h.form.departureId=33;}],
  ['array masquerading as departure',h=>{h.form.departureId=[71];}],
  ['missing departure',h=>{delete h.form.departureId;}],
  ['wrong provider',h=>{h.form.countries.provider='anex';}],
  ['wrong kind',h=>{h.form.countries.kind='region';}],
  ['wrong country source',h=>{h.form.countries.source='untrusted';}],
  ['failed country response',h=>{h.form.countries.ok=false;}],
  ['empty countries',h=>{h.form.countries.items=[];}],
  ['missing countries',h=>{h.form.countries=null;}],
  ['404',h=>{h.notFound=true;},true],
  ['offline',h=>{h.offline=true;},true],
  ['wrong form source',h=>{h.form.source='untrusted';},true],
  ['failed form response',h=>{h.form.ok=false;},true],
  ['missing cities',h=>{h.form.items=null;},true],
  ['empty cities',h=>{h.form.items=[];},true],
  ['non-coercible city ID',h=>{h.form.items[1].id={toString:null};},true],
  ['array masquerading as city ID',h=>{h.form.items[1].id=[71];},true],
  ['unsafe numeric city ID',h=>{h.form.items[0].id=Number.MAX_SAFE_INTEGER+1;},true],
  ['unsafe string city ID',h=>{h.form.items[0].id='9007199254740993';},true],
  ['duplicate city ID',h=>{h.form.items[0].id='71';},true],
  ['empty city label',h=>{h.form.items[1].russianName=' ';},true],
  ['invalid city',h=>{h.form.items=[{id:0,name:'Москва'}];},true]
 ]){
  const h=page();h.form.mealCatalog=packedMeals();alter(h);
  h.start('1','1');h.boot();
  const result=await prepare(h);await turn();
  assert.equal(result.catalog.countries[0].id,'502',reason+' must not install the bundled country');
  assert.deepEqual(reads(h),needCities?[...legacyForm,'departures','71']:['combined','71'],reason);
  assert.equal(h.context.AnyTourPrototypeData.catalog.mealPlans[0].id,needCities?7:17,reason);
  assert.equal(h.calls.find(c=>c.query?.includes('departureId=71')).cache,'default');
 }
 {
  const h=page();let release;h.form.mealCatalog=packedMeals();
  h.cities=new Promise(resolve=>{release=resolve;});
  h.start('1','1');h.boot();
  const first=prepare(h),data=h.context.AnyTourPrototypeData;
  const next=data.countries('Калининград');
  release();
  assert.equal(await first,null);
  assert.equal((await next).origin,'Калининград');
  assert.equal(data.catalog.countries[0].id,'501','late combined countries cannot override a new origin');
  assert.deepEqual(reads(h),['combined','33']);
 }
 {
  const h=page(true);let release;
  h.cities=new Promise(resolve=>{release=resolve;});
  h.start('1','1');
  h.context.location.search='?origin=Калининград&country=501';
  h.boot();release();
  const result=await prepare(h);
  assert.equal(result.catalog.origin,'Калининград');
  assert.equal(result.catalog.countries[0].id,'501');
  assert.deepEqual(reads(h).filter(id=>/^\d+$/.test(id)),['33'],'navigation supersedes the initial route');
 }
 console.log('PASS combined form: one GET, meal identity, gated endpoint, selective fallback, city change and navigation');
 const h=page();let release;
 h.moscow=new Promise(resolve=>{release=resolve;});
 h.start();await turn();h.boot();
 const first=prepare(h);await turn();
 const data=h.context.AnyTourPrototypeData,next=await data.countries('Калининград');
 assert.equal(next.origin,'Калининград');
 assert.deepEqual(reads(h),['departures','tourvisor','71','33']);
 assert.equal(h.calls[3].cache,'no-store','a changed departure must bypass the warm entry');
 release();assert.equal(await first,null);
 assert.equal(data.catalog.countries[0].id,'501','a late Moscow response cannot replace the new country list');
 console.log('PASS empty form races: star handoff, pending, settled, late, missing, guarded routes and superseded departure');
}
async function earlyCatalogRegressions(){
 // Guard each independent fixture against a stuck promise. Compiling scripts and
 // parsing jsdom pages for earlier cases must not consume the next one's budget.
 // The actual 2500/5000 ms form deadlines are asserted with clock() above.
 let timer,fixture=0;
 const stalled=new Promise((_,reject)=>{
  timer=setTimeout(()=>reject(Error('Unfinished empty form race in fixture '+fixture)),3000);
 });
 try{await Promise.race([formStartRegressions(()=>{fixture++;timer.refresh();}),stalled]);}
 finally{clearTimeout(timer);}
 const prepare=(w,query=w.location.search)=>w.AnyTourPublicBootstrapV1.prepare(w.AnyTourPrototypeData,
  {query,origin:w.AnyTourPrototypeData.initialSearch.origin,startDay:'2026-11-21',endDay:'2027-05-20'});
 const countries=h=>h.calls.filter(c=>c.path?.endsWith('/search3-destination-read-v1.php')).map(c=>new URLSearchParams(c.query).get('departureId'));
 const settled=()=>new Promise(resolve=>setImmediate(resolve));
 for(const home of [true,false]){
  const empty=catalogBox('',{home,live:true,emptyEntry:true,mealPlans:true}),data=empty.context.AnyTourPrototypeData;
  await settled();
  assert.deepEqual(countries(empty),['1'],'use the real departure from the local list');
  assert.equal(empty.calls.length,3,'no supplier mappings on a clean page');
  const policies=h=>h.calls.filter(c=>c.path?.endsWith('/search3-destination-read-v1.php')).map(c=>c.cache);
  assert.deepEqual(policies(empty),['default'],'the first read follows the private server TTL');
  const prepared=await prepare(empty.context);
  assert.equal(prepared.autoSearch,false);
  assert.equal(empty.calls.length,3,'consume the earlier reads just once');
  await Promise.all([data.requireOfferMeals(),data.requireOfferMeals()]);
  assert.deepEqual(empty.calls.filter(c=>c.api).map(c=>c.api),home?[]:['meals']);
  await data.countries('Калининград');
  assert.deepEqual(policies(empty),['default','no-store'],'a different city bypasses the initial cache');
  const changed=catalogBox('origin=Калининград&country=501&searched=1',{home,live:true,emptyEntry:true,mealPlans:true});
  await prepare(changed.context);
  assert.deepEqual(policies(changed),['no-store'],'a deep link is resolved fresh');
  assert.deepEqual(countries(changed),['33'],'a stale marker must not warm Moscow for a deep link');
  for(const query of ['','origin=Калининград&country=501&searched=1','from=33&country=1&dateFrom=2026-12-20&dateTo=2026-12-24']){
   const h=catalogBox(query,{home,live:true}),w=h.context;
   assert.equal(h.calls[0]?.path,'/data/departures-v1.php','catalog starts before app.js loads');
   if(query)await settled(); // Exercise both an in-flight catalog and a completed one.
   const result=await prepare(w);
   assert.equal(result.catalog.origin,query?'Калининград':'Москва');
   assert.deepEqual(countries(h),[query?'33':'1']);
   assert.equal(h.calls.length,home?3:5,'no duplicate catalogs or supplier starts');
   assert.equal(result.autoSearch,!home&&!!query);
  }
 }
 const trip='from=33&country=1&dateFrom=2026-12-20&dateTo=2026-12-20&daysFrom=7&daysTill=7&count_people=2&child_count=2&child_age[]=0&child_age[]=8&stars=4&food=7&resortName=';
 const resort=catalogBox(trip+'Хургада',{live:true,mealPlans:true});
 const handoff=await prepare(resort.context),link=new URLSearchParams(handoff.query);
 assert(handoff.autoSearch&&handoff.rewrite);
 assert.deepEqual(['origin','country','resorts','ages','stars','meals','searched'].map(k=>link.get(k)),
  ['Калининград','501','Хургада','0,8','4|5','AI','1']);
 const d=resort.context.AnyTourPrototypeData;
 const params=d.params({origin:link.get('origin'),country:link.get('country'),from:link.get('from'),to:link.get('to'),
  minNights:7,maxNights:7,adults:2,ages:[0,8]},[],{resorts:[link.get('resorts')]});
 assert.deepEqual(plain([params.countryId,params.regionIds,params.subregionIds]),['1',['42'],[]]);
 await assert.rejects(prepare(catalogBox(trip+'Кемер',{live:true}).context),e=>e.reason==='resort_unmapped');
 const invalid=catalogBox('from=33&country=1&q=sea',{live:true});
 await settled();
 await assert.rejects(prepare(invalid.context),e=>e.reason==='mixed_namespace');
 assert.equal(invalid.calls.length,0,'invalid URL must not prime a catalog');
 const changed=catalogBox('origin=Калининград',{live:true});
 assert.equal((await prepare(changed.context,'?origin=Москва')).catalog.origin,'Москва');
 assert.deepEqual(countries(changed),['1'],'a newer city supersedes unfinished initialization');
 const home=catalogBox('',{home:true,live:true,mealPlans:true});
 home.context.location.search='?origin=Калининград&country=501&meals=Fixture+breakfast+plus';
 const next=await prepare(home.context);
 assert.equal(next.catalog.origin,'Калининград');
 assert.equal(home.calls.filter(c=>c.api==='meals').length,1,'a replaced HOME link adds the legacy dictionary once');
 assert.equal(home.calls.filter(c=>c.path==='/data/departures-v1.php').length,1,'share the in-flight departures');
 assert.equal(home.context.AnyTourPrototypeData.meal('Fixture breakfast plus'),'Завтраки');
 const failed=catalogBox('origin=unknown',{live:true});
 await settled();
 await assert.rejects(prepare(failed.context),e=>e.reason==='departure_unmapped');
 await assert.rejects(prepare(failed.context),e=>e.reason==='departure_unmapped');
 assert.deepEqual(countries(failed),['1','1'],'rejection is delivered once, retry starts a fresh read');
 console.log('PASS early LIVE catalog: HOME/search, exact city, legacy dates, invalid URL, supersession, error and retry');
}
async function homeCatalogRegressions(){
 const query=new URLSearchParams({origin:'Калининград',country:'501',from:'2026-12-20',to:'2026-12-24',meals:'Всё включено',searched:'1'}).toString();
 const bounds={query,origin:'Москва',startDay:'2026-11-21',endDay:'2027-05-20'};
 const home=catalogBox(query,{home:true,mealPlans:true}),receiver=catalogBox(query,{mealPlans:true});
 const prepare=(h,query=bounds.query)=>h.context.AnyTourPublicBootstrapV1.prepare(h.context.AnyTourPrototypeData,{...bounds,query});
 const [form,search]=await Promise.all([prepare(home),prepare(receiver)]);
 assert.equal(home.context.AnyTourPublicConfigV1.entry,'home');
 assert.equal(home.context.V2_CONFIG.search3FormOnly,true);
 assert.equal(form.catalog.origin,search.catalog.origin);
 assert.equal(new URLSearchParams(form.query).get('meals'),'Всё включено');
 assert.equal(form.autoSearch,false);
 assert.equal(search.autoSearch,true);
 const providers=h=>h.calls.filter(c=>c.body).map(c=>JSON.parse(c.body).provider);
 const mealReads=h=>h.calls.filter(c=>c.api==='meals').length;
 assert.deepEqual(providers(home),['tourvisor']);
 assert.deepEqual(providers(receiver),['tourvisor','anex']);
 assert.equal(mealReads(home),0);
 assert.equal(mealReads(receiver),1);
 assert.deepEqual(plain(home.context.AnyTourPrototypeData.catalog.mealPlans),plain(receiver.context.AnyTourPrototypeData.catalog.mealPlans));
 assert.equal(home.context.AnyTourPrototypeData.catalog.mealPlans[0].nameRu,'Всё включено');
 const unavailable=catalogBox(query,{home:true});
 const restored=await prepare(unavailable);
 assert.equal(unavailable.context.AnyTourPrototypeData.catalog.mealPlanAvailable,false);
 assert.equal(new URLSearchParams(restored.query).get('meals'),'Всё включено','saved meal is retained when the canonical catalog is unavailable');
 const oldQuery=new URLSearchParams(query);oldQuery.set('meals','Fixture breakfast plus');
 const oldLink=catalogBox(oldQuery,{home:true,mealPlans:true});
 const restoredOld=await prepare(oldLink,oldQuery.toString());
 assert.deepEqual(providers(oldLink),['tourvisor']);
 assert.equal(mealReads(oldLink),1,'a link with an unrecognized label still loads the legacy dictionary');
 assert.equal(oldLink.context.AnyTourPrototypeData.meal(new URLSearchParams(restoredOld.query).get('meals')),'Завтраки');
 console.log('PASS HOME catalog: canonical meal labels, two fewer reads, same city and restored filters; receiver still loads all offer mappings');
}
function restore(query,catalog,data){
 const begin=app.indexOf('function parseURLParty('),end=app.indexOf('let compactSearchFrame=',begin);assert(begin>0&&end>begin);
 const ctx={URLSearchParams,structuredClone,location:{search:'?'+query},countryNames:Object.fromEntries(catalog.countries.map(row=>[row.id,data.text(row)])),
  startDay:'2026-11-21',endDay:'2027-05-20',data,state:{search:{origin:'Москва',country:'4',from:'2026-12-05',to:'2026-12-11',minNights:7,maxNights:7,adults:2,ages:[]},sort:'recommended'},
  dateObj:s=>new Date(s+'T12:00:00Z'),urlPartyIssues:[],linkedAmenityLabels:null,restoreAmenityLabels:()=>new Map(),validIds:ids=>ids.filter(n=>Number.isSafeInteger(n)&&n>0),destinationIds:f=>f.hotelIds||[],setDestinationIds(){},$:()=>({value:''}),draft:null};
 const labels=app.match(/^const requestPlaceholder=.*$/m)[0]+'\n'+app.match(/function operatorLabel\(name\)\{[^]*?\n\}/)[0];
 vm.createContext(ctx);vm.runInContext(labels+'\n'+app.match(/^const defaultFilters=.+$/m)[0]+'\nstate.filters=defaultFilters();\n'+app.slice(begin,end)+'\nrestoreURL();',ctx);
 return plain(ctx.state.search);
}
async function publicURLRegressions(){
 for(const [settings,pathname,expected] of [
  [config(),'/poisk-turov/',true],[config(),'/poisk-turov/index.php',true],[config(),'/poisk-turov/other',false],
  [config(),'/_preview/search3-next-candidate/visual-search/',false],[config('review',true),'/_preview/search3-site-candidate/poisk-turov/',true],
  [config('live',true),'/_preview/search3-site-candidate/poisk-turov/',false],[{...config(),leadApi:'https://external.invalid/lead'},'/poisk-turov/',false],
  [{...config(),leadApi:'/lead-adapter-v2.php'},'/poisk-turov/',false]
 ]){const h=box(settings,pathname);assert.equal(h.context.AnyTourPublicConfigV1.valid,expected);h.load('search3-canonical-profiles-v1.js');
  assert.equal(!!h.context.Search3CanonicalProfilesV1.create(()=>{}),expected&&settings.profile==='live'||pathname.startsWith('/_preview/search3-next-candidate/visual-search/'));
  assert.equal(h.context.V2_CONFIG.search3ContactMode,expected?'messenger-only':null);
  assert.equal(h.context.V2_CONFIG.leadApi,disabledLead,'public entry never enables the legacy phone receiver');
  assert.equal(h.calls.length,0,'config/admission never fetch');
 }
 const query='from=33&country=1&dateFrom=2026-12-20&dateTo=2026-12-24&daysFrom=9&daysTill=11&count_people=3&child_count=2&child_age%5B%5D=0&child_age%5B%5D=8&yclid=a%26b&utm_campaign=%D1%81%D0%B5%D0%BC%D1%8C%D1%8F';
 const h=catalogBox(query),w=h.context,bounds={query,origin:'Москва',startDay:'2026-11-21',endDay:'2027-05-20'};
 const result=await w.AnyTourPublicBootstrapV1.prepare(w.AnyTourPrototypeData,bounds);
 assert(w.Search3CanonicalProfilesV1.current(),'actual canonical owner admitted on public path');
 assert.deepEqual(h.calls.filter(c=>c.path?.endsWith('search3-destination-read-v1.php')).map(c=>new URLSearchParams(c.query).get('departureId')),['33'],'correct city before country catalog; no default-Moscow read');
 assert.deepEqual(restore(result.query,result.catalog,w.AnyTourPrototypeData),{origin:'Калининград',country:'501',from:'2026-12-20',to:'2026-12-24',minNights:9,maxNights:11,adults:3,ages:[0,8]});
 assert.equal(result.autoSearch,true);assert.equal(new URLSearchParams(result.query).get('yclid'),'a&b');
 const after=await w.AnyTourPublicBootstrapV1.prepare(w.AnyTourPrototypeData,{...bounds,query:result.query});
 assert.equal(after.namespace,'next');assert.deepEqual(restore(after.query,after.catalog,w.AnyTourPrototypeData),restore(result.query,result.catalog,w.AnyTourPrototypeData),'reload reuses the canonical namespace and party');
 const country=catalogBox('country=1'),countryResult=await country.context.AnyTourPublicBootstrapV1.prepare(country.context.AnyTourPrototypeData,{...bounds,query:'country=1'});
 assert.equal(countryResult.namespace,'legacy');assert.equal(new URLSearchParams(countryResult.query).get('country'),'501');assert.equal(countryResult.autoSearch,false);
 const reopenedCountry=await country.context.AnyTourPublicBootstrapV1.prepare(country.context.AnyTourPrototypeData,{...bounds,query:countryResult.query});
 assert.equal(reopenedCountry.namespace,'next','country-only output has an explicit canonical namespace on reload');assert.equal(new URLSearchParams(reopenedCountry.query).get('country'),'501');
 for(const query of ['new_filter=1','country=1&stars=5','from=33&country=1&q=sea','origin=Москва&country=501&dateFrom=2026-12-20','origin=Москва&min=1&new_filter=1','from=not-a-city&country=1']){
  const h=catalogBox(query),w=h.context,before=w.location.href;
  await assert.rejects(w.AnyTourPublicBootstrapV1.prepare(w.AnyTourPrototypeData,{...bounds,query}),error=>error.publicSearchURL===true&&!Object.hasOwn(error,'query')&&error.fallback.startsWith('/poisk-turov-old/?'));
  assert.equal(w.location.href,before);assert.equal(h.calls.length,0,'unsupported links rejected before catalog/transport');
 }
 // Public LOCAL content still uses its exact accepted endpoint and untouched DTO checks.
 const content=catalogBox(''),cw=content.context;cw.fetch=async input=>{content.calls.push(String(input));return {ok:true,json:async()=>({ok:true,source:'anytour-local-tv-catalog-v1',catalog:'local-tv',requestedIds:[15],items:[],links:[],missingIds:[15]})};};
 await cw.AnyTourPrototypeData.refreshHotelContent([15]);assert.equal(content.calls.length,1);assert(content.calls[0].startsWith('/_preview/search3-next-candidate/data/local-tv-catalog-read-v1.php?'));
 console.log('PASS public config/catalog/bootstrap: exact public admission, legacy departure before country, real NEXT restore/reload/party, unknown/mixed fail closed; mocked catalog reads only');
}
function appPage(settings,query){
 const errors=[],calls=[],virtual=new VirtualConsole();virtual.on('jsdomError',error=>errors.push(error));
 const dom=new JSDOM(read('visual-search/index.html'),{url:'https://public-binding.invalid'+settings.publicBase+query,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:virtual});
 const w=dom.window;w.document.querySelector('.prototype-tools')?.remove();w.document.querySelector('.private-badge')?.remove();
 const script=w.document.createElement('script');script.dataset.search3PublicConfig=JSON.stringify(settings);Object.defineProperty(w.document,'currentScript',{configurable:true,get:()=>script});
 w.structuredClone=structuredClone;w.TextEncoder=TextEncoder;w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
 w.CSS={escape:value=>String(value).replace(/[^a-zA-Z0-9_-]/g,char=>'\\'+char)};
 w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};w.ResizeObserver=class{observe(){}disconnect(){}};
 w.HTMLElement.prototype.scrollIntoView=function(){};w.HTMLElement.prototype.scrollTo=function(){};w.scrollTo=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 return {dom,w,script,errors,calls};
}
async function departureDestinationRetention(){
 const {preserveDepartureDraft}=require('../scripts/build/search3-js/live-views.cjs');
 const {formHandoff}=require('../scripts/build/search3-js/result-views.cjs');
 const controller=preserveDepartureDraft(app);
 const landing=formHandoff(app),entry=formHandoff(controller);
 assert.throws(()=>preserveDepartureDraft(controller),/LIVE controller boundary/);
 assert.throws(()=>preserveDepartureDraft(app+app),/LIVE controller boundary/);
 const results=[];
 for(const home of [true,false])for(const scenario of ['resort','hotel','hotels','country-gone','resort-gone','whole-country']){
  const cleared=scenario==='whole-country';
  const byHotel=['hotel','hotels','country-gone'].includes(scenario);
  const query=cleared?'?'+new URLSearchParams({scenario:'live',origin:'Москва',country:'4',resorts:'Белек'}):'';
  const {w,script,errors}=appPage(home?{...config(),entry:'home'}:config(),query);
  if(home)w.history.replaceState(null,'','/'+query);
  const get=selector=>w.document.querySelector(selector);
  const wait=async condition=>{
   for(let i=0;i<100;i++){if(errors.length)throw errors[0];if(condition())return;await new Promise(r=>setTimeout(r,10));}
   throw Error('Timed out '+condition+' '+get('#catalog-error')?.textContent+' '+get('#modal-body').textContent.slice(0,200));
  };
  const tap=selector=>{const el=get(selector);assert(el,selector);assert(!el.disabled,selector);el.click();};
  try{
   if(!query){script.dataset.search3Empty='1';get('#search-form').dataset.search3Empty='';}
   w.AnyTourPrototypeLead={reset(){}};
   w.V2Runtime={api:()=>{throw Error('unexpected supplier API');}};
   const calls=[];
   const departures=[{id:1,name:'Москва'},{id:2,name:'Казань'}];
   w.fetch=async(input,options={})=>{
    const url=new URL(input,w.location.href);
    if(url.pathname==='/data/departures-v1.php')return {ok:true,json:async()=>({ok:true,items:departures})};
    if(url.pathname==='/_preview/search3-local-candidate/data/search3-local-results-read-v1.php'&&JSON.parse(options.body).action==='meal_catalog')
     return {ok:true,json:async()=>({ok:false})};
    if(url.pathname==='/_preview/search3-local-candidate/data/search3-destination-read-v1.php'&&url.searchParams.get('action')==='countries')
     return {ok:true,json:async()=>({ok:true,source:'anytour-destination-identities-v1',kind:'country',provider:'tourvisor',items:[{id:4,name:'Турция',tourvisorIds:[4]}]})};
    calls.push(url.pathname);throw Error('unexpected network request');
   };
   for(const file of ['visual-search/public-config-v1.js','search3-canonical-profiles-v1.js','prototype-search/data.js',
    'prototype-search/search-lifecycle-v1.js','visual-search/live-bridge.js','visual-search/flight-picker-v18.js',
    'visual-search/filter-panel-v1.js','visual-search/public-url-v1.js','visual-search/public-analytics-v1.js'])w.eval(read(file));
   const canonical=w.AnyTourPrototypeData,catalog=canonical.catalog;
   const prepare=async origin=>Object.assign(catalog,{origin,departures,countries:scenario==='country-gone'&&origin==='Казань'?[{id:6,name:'Египет'}]:[{id:4,name:'Турция'}],regions:{}});
   const hotel={id:501,name:'Alpha Resort',country:'4',resort:'Белек',stars:5,photos:[],legacyIds:[777]};
   w.AnyTourPrototypeData=Object.create(canonical,{
    init:{value:prepare},countries:{value:prepare},
    regions:{value:async country=>catalog.regions[country]=country!=='4'||scenario==='resort-gone'&&catalog.origin==='Казань'?[]:[{id:'21',kind:'region',name:'Белек',country,tourvisorIds:['21']}]},
    lookupHotels:{value:async()=>[hotel,{...hotel,id:502,name:'Alpha Park',legacyIds:[778]}]}
   });
   w.eval(read('visual-search/public-bootstrap-v1.js'));
   w.eval(query?(home?app:controller):(home?landing:entry));
   await wait(()=>!get('.search-submit').disabled&&get('#destination-label').textContent==='Турция');
   tap('#country');
   if(cleared){
    assert.equal(get('#destination-detail').textContent,'Белек');
    tap('[data-action="destination-all"]');tap('[data-action="confirm-destination"]');
   }else if(byHotel){
    const query=get('#destination-query');query.value='Alpha';query.dispatchEvent(new w.Event('input',{bubbles:true}));
    await wait(()=>get('#destination-hotel-501'));tap('#destination-hotel-501');
    if(scenario==='hotels')tap('#destination-hotel-502');
   }else{
    await wait(()=>get('[data-action="destination-resort"]'));tap('[data-action="destination-resort"][data-value="Белек"]');
   }
   tap('[data-action="apply-destination"]');
   const label=()=>get('#country').getAttribute('aria-label');
   const expected=cleared?'Вся страна':(byHotel?'Alpha Resort':'Белек');
   assert(get('#destination-detail').textContent.includes(expected));
   if(scenario==='hotels')assert(label().includes('Alpha Park'));
   const before=label();
   tap('#departure-button');
   tap('[data-action="choose-departure"][data-value="Казань"]');
   tap('[data-action="apply-departure"]');
   await wait(()=>get('#origin').value==='Казань'&&!get('.search-submit').disabled);
   const after=label();
   const wanted=scenario==='country-gone'?'Направление: Египет':scenario==='resort-gone'?'Направление: Турция':before;
   const detail=get('#destination-detail').textContent;
   const wantedDetail=scenario.endsWith('-gone')?'Вся страна':expected;
   results.push({route:w.location.pathname,scenario,before,after,wanted,detail,ok:after===wanted&&detail.includes(wantedDetail)});
   if(home){
    const params=new URLSearchParams(w.location.search);
    assert.equal(params.get('origin'),'Казань');
    assert.equal(params.get('resorts'),scenario==='resort'?'Белек':null);
    if(scenario==='hotels')assert.equal(params.get('hotels'),'501|502');
    if(scenario==='hotel')assert.equal(params.get('hotel'),'501');
    if(scenario==='country-gone'||cleared)assert(!params.has('hotels')&&!params.has('hotel'));
   }
   assert.deepEqual(errors,[]);assert.deepEqual(calls,[]);
  }finally{w.close();}
 }
 for(const row of results)assert(row.ok,JSON.stringify(row));
 console.log('PASS departure change before submit: available selections retained, unavailable selections cleared on both routes');
}
async function homeRecovery(){
 const {w,script,errors}=appPage({...config(),entry:'home'},'');
 try{
  w.history.replaceState(null,'','/');
  const get=selector=>w.document.querySelector(selector);
  script.dataset.search3Empty='1';
  get('#search-form').dataset.search3Empty='';
  w.AnyTourPrototypeLead={reset(){}};
  w.V2Runtime={api:()=>{throw Error('unexpected supplier API');}};
  w.fetch=()=>{throw Error('network forbidden');};
  for(const file of ['visual-search/public-config-v1.js','search3-canonical-profiles-v1.js','prototype-search/data.js',
   'prototype-search/search-lifecycle-v1.js','visual-search/live-bridge.js','visual-search/public-url-v1.js'])w.eval(read(file));
  let calls=0;
  const catalog=w.AnyTourPrototypeData.catalog;
  w.AnyTourPrototypeData=Object.create(w.AnyTourPrototypeData,{init:{value:async()=>{
   if(++calls===1)throw Error('local catalog unavailable');
   return Object.assign(catalog,{origin:'Москва',departures:[{id:71,name:'Москва'}],countries:[{id:4,name:'Турция'}]});
  }}});
  w.eval(read('visual-search/public-bootstrap-v1.js'));
  w.eval(app);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(get('.search-submit').disabled,true);
  assert.equal(calls,1);
  get('#catalog-error [data-action="retry-catalog"]').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,2);
  assert.equal(get('.search-submit').disabled,false);
  assert.equal(get('#catalog-error').hidden,true);
  get('#quick-stars [data-value="4"]').click();
  assert.equal(new URLSearchParams(w.location.search).get('stars'),'4');
  assert.deepEqual(errors,[]);
  console.log('PASS home app without result modules: failed catalog, one manual retry, 4 stars after hydration');
 }finally{w.close();}
}
async function liveAppRegressions(){
 const {formHandoff}=require('../scripts/build/search3-js/result-views.cjs');
 const landing=formHandoff(app);
 assert.throws(()=>formHandoff(app.replace("$('#dates-label').textContent=","$('#other-label').textContent=")),/changed form labels/);
 assert.throws(()=>formHandoff(app.replace("button.disabled=true);updateSearchUI();if(modalType==='destination')renderDestination();","button.disabled=true);")),/handoff owner/);
 for(const controller of [app,landing])for(const action of ['untouched','home','destination','guests','nights','budget','meals','early','failure','bothFailed','cancel','dateRange','route']){
  const edited=action==='destination',submit=['early','failure','bothFailed'].includes(action);
  const clicks=[],analytics=[];
  const home=action==='home';
  const {w,script,errors,calls}=appPage(home?{...config(),entry:'home'}:config(),'');
  if(home)w.history.replaceState(null,'','/');
  const d=w.document,get=selector=>d.querySelector(selector);
  try{
   await new Promise(resolve=>setImmediate(resolve));
   script.dataset.search3Start='1';script.dataset.search3Empty='1';script.dataset.search3Combined='1';
   const form=get('#search-form');form.dataset.search3Empty='';form.setAttribute('aria-busy','true');
   get('#country').disabled=true;
   w.fetch=async input=>{
    const action=new URL(input,w.location.href).searchParams.get('action');
    calls.push(action);
    const list={ok:true,source:'anytour-destination-identities-v1',kind:'country',provider:'tourvisor',
     items:[{id:4,name:'Турция',tourvisorIds:[4]}]};
    if(action==='regions')return {ok:true,json:async()=>({...list,kind:'region',items:[]})};
    assert.equal(action,'form_start');
    return {ok:true,json:async()=>({ok:true,source:'anytour-search3-form-v1',items:[{id:71,name:'Москва'}],departureId:71,countries:list,
     mealCatalog:{source:'anytour-search-meal-v1',provider:'tourvisor',scopeKey:'global',available:true,revision:'a'.repeat(64),
      plans:[{id:17,code:'breakfast',nameRu:'Завтраки',nativeIds:['37']}]}})};
   };
   w.V2Runtime={setSearchId(){},api(){throw Error('no supplier API during catalog boot');}};
   w.AnyTourPrototypeLead={reset(){}};
   w.V2Analytics={track(event){analytics.push(event);}};
   get('.search-submit').disabled=true;
   for(const file of ['visual-search/public-config-v1.js','search3-canonical-profiles-v1.js','prototype-search/data.js',
    'prototype-search/search-lifecycle-v1.js','visual-search/live-bridge.js','visual-search/flight-picker-v18.js',
    'visual-search/filter-panel-v1.js','visual-search/public-url-v1.js','visual-search/public-analytics-v1.js'])w.eval(read(file));
   const initial=w.AnyTourPrototypeData.initialSearch;
   const trip=action==='dateRange'?{...initial,from:'2026-12-29',to:'2027-01-04'}:initial;
   w.AnyTourPrototypeData=Object.create(w.AnyTourPrototypeData,{
    initialSearch:{value:trip},
    calendarPrices:{value:async()=>({hotels:[],observations:[]})},
    search:{value:(search,emit,ids,filters)=>{
     clicks.push(plain({search,ids,filters}));
     emit({type:'loading'});
     if(action==='failure')return Promise.reject(Error('offline'));
     if(action==='bothFailed'){
      emit({type:'complete',partial:true,sources:{tourvisor:{status:'error'},anex:{status:'error'}}});
      return;
     }
     emit({type:'results',hotels:[],hotelProfiles:'complete'});
     emit({type:'complete',sources:{}});
    }}
   });
   w.eval(read('visual-search/public-bootstrap-v1.js'));
   await new Promise(resolve=>setImmediate(resolve));
   assert.equal(get('#country').disabled,false);
   assert.ok(form.hasAttribute('data-search3-early'));
   const button=get('.search-submit'),dates=get('#dates-label').textContent;
   assert.equal(button.disabled,false);assert.ok(dates&&!dates.includes('Выбрать'));
   assert.deepEqual(clicks,[]);assert.deepEqual(analytics,[]);
   if(submit){
    get('#quick-stars [data-value="4"]').click();button.click();button.click();
    assert.equal(button.disabled,true);
    assert.deepEqual(clicks,[{search:plain(trip),ids:[],filters:{stars:[4]}}]);
    assert.equal(w.location.search,'','reload before app cannot replay a search');
    await new Promise(resolve=>setImmediate(resolve));
   }else if(action==='route'){
    w.location.hash='changed';button.click();
    assert.deepEqual(clicks,[]);
   }else if(action==='cancel'){
    get('#country').click();assert.equal(button.disabled,true);
    get('#country').click();assert.equal(button.disabled,false);
   }else if(edited||['guests','nights','budget','meals'].includes(action)){
    get('#quick-stars [data-value="4"]').click();
    get('#search-form [data-action="'+action+'"]').click();
    assert.equal(button.disabled,true);
   }
   // The empty controller must take over the preview without resetting
   // the confirmed country, temporarily disabling it or replacing the date.
   const country=get('#country'),label=get('#destination-label').firstChild;
   const date=get('#dates-label').firstChild;
   const mutations=[];
   const observer=new w.MutationObserver(changes=>mutations.push(...changes));
   observer.observe(country,{attributes:true,attributeFilter:['disabled']});
   if(action==='untouched')country.focus();
   w.eval(controller);
   await new Promise(resolve=>setTimeout(resolve,35));
   observer.disconnect();
   if(!submit&&action!=='route'&&controller===landing){
    assert.equal(get('#destination-label').firstChild,label,action);
    assert.equal(get('#dates-label').firstChild,date,action);
    assert.equal(mutations.length,0,'country temporarily disabled: '+action);
    if(action==='untouched')assert.equal(d.activeElement,country);
   }
   assert.deepEqual(errors,[]);
   assert.equal(get('.search-submit').disabled,false);
   assert.equal(form.hasAttribute('data-search3-early'),false);
   assert.equal(get('#dates-label').textContent,dates,'same dates before and after the renderer');
   if(submit){
    assert.equal(clicks.length,1);
    assert.deepEqual(analytics,['search_started',action==='early'?'search_complete':'search_error']);
    if(action==='bothFailed')assert.ok(get('#results [data-action="retry-search"]'));
    assert.ok(form.hidden);
    const query=new URLSearchParams(w.location.search);
    assert.equal(query.get('stars'),'4');assert.equal(query.get('searched'),'1');
    assert.equal(query.get('from'),trip.from);assert.equal(query.get('to'),trip.to);
    assert.deepEqual(calls,['form_start']);continue;
   }
   assert.deepEqual(clicks,[]);
   const picker=edited||['guests','nights','budget','meals'].includes(action);
   assert.equal(get('#modal').open,picker);
   if(action==='route'){
    assert(!get('#country').disabled);
    assert.equal(get('#destination-label').textContent,'Турция');
    assert(!new URLSearchParams(w.location.search).has('searched'));
   }else if(picker){
    if(edited)assert.ok(get('#destination-query'));
    assert.equal(new URLSearchParams(w.location.search).get('stars'),'4');
   }else assert.equal(w.location.search,'','an untouched form must stay eligible for the fast path on reload');
   assert.deepEqual(calls,edited?['form_start','regions']:['form_start']);
  }finally{w.close();}
 }
 console.log('PASS actual LIVE app: early submit once, failure, URL and analytics, visible dates and early pickers');
}
async function reviewApp(query,bounded=false){
 const settings=config('review',bounded),{dom,w,errors,calls}=appPage(settings,query);
 w.fetch=async input=>{calls.push(String(input));assert.equal(String(input),settings.resourceBase+'fixtures/live-search-2026-09-23.json','review only reads its local saved fixture');return {ok:true,json:async()=>JSON.parse(read('visual-search/fixtures/live-search-2026-09-23.json'))};};
 w.XMLHttpRequest=function(){throw Error('XHR forbidden');};w.navigator.sendBeacon=()=>{throw Error('Beacon forbidden');};
 const files=['visual-search/public-config-v1.js','visual-search/fixture-data.js','visual-search/local-db-parser.js','visual-search/recorded-data.js','prototype-search/search-lifecycle-v1.js','visual-search/flight-picker-v18.js','visual-search/preview-lead.js','visual-search/filter-panel-v1.js','visual-search/public-url-v1.js','visual-search/public-bootstrap-v1.js'];
 for(const file of files)w.eval(read(file));
 const marker='updateCompactSearch();\n})();';assert(app.includes(marker));
 w.eval(app.replace(marker,'window.__publicAudit={get state(){return state;},get ready(){return catalogReady;},get hydrated(){return urlStateHydrated;},get failure(){return publicUrlFailure;}};\n'+marker));
 for(let i=0;i<100&&!w.__publicAudit?.ready&&!w.__publicAudit?.failure;i++)await new Promise(resolve=>setTimeout(resolve,10));
 await new Promise(resolve=>setTimeout(resolve,20));assert.deepEqual(errors,[],'actual app tolerates removed lab controls');
 return {dom,w,calls,settings,errors};
}
async function reviewRegressions(){
 for(const bounded of [false,true]){
  const h=await reviewApp('?scenario=live&yclid=keep',bounded),w=h.w;
  assert(w.__publicAudit.ready);assert(w.__publicAudit.hydrated);assert.equal(w.AnyTourPrototypeData.scenario,'family');
  assert.deepEqual(plain(w.__publicAudit.state.search.ages),[0,8]);assert.equal(new URLSearchParams(w.location.search).get('yclid'),'keep');
  assert.equal(new URLSearchParams(w.location.search).get('scenario'),'family');assert.equal(h.calls.length,1);assert.equal(w.V2_CONFIG.leadApi,disabledLead);
  assert.equal(w.V2_CONFIG.search3ContactMode,'messenger-only');assert.equal(w.V2_CONFIG.search3MessengerEnabled,false);
  assert.notEqual(w.AnyTourPrototypeData.live,true);assert.equal(w.AnyTourPrototypeData.messengerHandoff,undefined);
  assert(Object.isFrozen(w.AnyTourPrototypeData.messengerContactPreview));
  assert.match(w.AnyTourPrototypeData.messengerContactPreview.ready,/^Демонстрация:.*Заявки не отправляются/);
  assert.match(w.AnyTourPrototypeData.messengerContactPreview.unavailable,/^Демонстрация:.*недоступен/);
  await w.AnyTourPrototypeData.setScenario('journey');assert.equal(w.AnyTourPrototypeData.scenario,'family','query and lab actions cannot select live/another review scenario');
  const photos=[...w.document.querySelectorAll('.hotel-image')].map(img=>img.getAttribute('src'));assert(photos.length);assert(photos.every(url=>url.startsWith(h.settings.resourceBase+'assets/')));
  assert.equal(w.V2Analytics,undefined,'production analytics absent from review graph');w.close();
 }
 const query='?from=33&country=1&dateFrom=2026-12-20&count_people=6&new_filter=%3Cscript%3E';
 const h=await reviewApp(query),w=h.w;assert(w.__publicAudit.failure);assert.equal(w.__publicAudit.hydrated,false);assert.equal(w.__publicAudit.state.hasSearched,false);
 assert.equal(w.location.search,query);assert.equal(w.__publicAudit.state.search.adults,2,'no partial party restore');assert.equal(w.document.querySelector('[data-action="retry-catalog"]'),null,'unsupported URL is not an automatic retry');
 const link=w.document.querySelector('#catalog-error a');assert(link);assert.equal(new URL(link.href).pathname,'/poisk-turov-old/');assert.equal(new URL(link.href).searchParams.get('new_filter'),'<script>');assert.equal(w.document.querySelector('#catalog-error script'),null);w.close();
 console.log('PASS public REVIEW actual app: root and bounded paths, fixed family despite scenario=live, absolute assets, removed lab controls, unchanged/recoverable rejected URL; one local fixture read and zero supplier/lead calls');
}
async function contactReviewRegressions(){
 const h=await reviewApp('?scenario=live'),w=h.w,d=w.document;
 const wait=async check=>{for(let i=0;i<100;i++){assert.deepEqual(h.errors,[]);if(check())return;await new Promise(resolve=>setTimeout(resolve,10));}assert.fail('Public contact fixture did not settle');};
 const click=selector=>{const target=d.querySelector(selector);assert(target,'actual action exists: '+selector);target.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));};
 // The ordinary on-demand owner is executed locally, with no loader/network fallback.
 w.eval(read('visual-search/hotel-details-v1.js'));
 click('#hotel-900001 h3 [data-action="hotel-details"]');
 await wait(()=>d.querySelector('[data-action="select-hotel-offer"][data-key="demo-flight-24"]'));
 click('[data-action="select-hotel-offer"][data-key="demo-flight-24"]');
 await wait(()=>d.querySelector('#messenger-entry[data-search3-review-messenger="true"] [data-platform="telegram"]')?.disabled===false);
 const total=()=>d.querySelector('#modal-footer .footer-total>strong').textContent,recap=()=>d.querySelector('.application-recap').textContent;
 const expected={total:total(),recap:recap()};assert.match(expected.total,/186[\s\u00a0\u202f]*400/);
 const assertContact=()=>{
  assert.equal(d.querySelectorAll('#prototype-lead-form,[data-action="messenger-phone"],[data-messenger-phone-submit]').length,0);
  assert.equal(d.querySelectorAll('#messenger-entry [data-action="messenger-open"]').length,2);
  assert.equal(total(),expected.total);assert.equal(recap(),expected.recap);
  assert.equal(w.V2_CONFIG.search3MessengerEnabled,false);assert.notEqual(w.AnyTourPrototypeData.live,true);
  assert.equal(h.calls.length,1,'only the existing saved JSON fixture has been read');
 };
 assertContact();click('#messenger-entry [data-platform="telegram"]');
 assert.match(d.querySelector('#messenger-status').textContent,/^Демонстрация:.*недоступен.*не отправлялась/);
 assert([...d.querySelectorAll('#messenger-entry [data-action="messenger-open"]')].every(button=>button.disabled));assertContact();
 click('#messenger-entry [data-action="modal-back"]');await wait(()=>d.querySelector('#hotel-room-count'));
 assert.equal(d.querySelector('[data-action="select-hotel-offer"][data-key="demo-flight-24"]').getAttribute('aria-pressed'),'true');
 click('#modal .modal-header [data-action="close-modal"]');await wait(()=>d.querySelector('#hotel-900001 .current-card-selection [data-action="offer"]'));
 click('#hotel-900001 .current-card-selection [data-action="offer"]');await wait(()=>d.querySelector('[data-action="confirm-tour"]'));
 click('[data-action="confirm-tour"]');await wait(()=>d.querySelector('#messenger-entry [data-platform="max"]')?.disabled===false);
 assertContact();assert.match(d.querySelector('#messenger-status').textContent,/^Демонстрация:.*готов/);
 click('#messenger-entry [data-platform="max"]');assert.match(d.querySelector('#messenger-status').textContent,/^Демонстрация:.*недоступен/);assertContact();
 w.close();console.log('PASS public REVIEW contact: actual shared app + fixed fixture, Telegram/MAX demo errors, Back/selected card/reopen retain exact recap and total; phone/POST/handoff/navigation 0');
}
function analyticsDeliveryRegressions(){
 const h=box(),w=h.context,goals=[];
 w.ym=(_id,action,goal)=>{if(action==='reachGoal')goals.push(goal);};
 w.V2_CONFIG={...w.V2_CONFIG,metrikaCounter:1};
 h.load('analytics-v4.js');h.load('visual-search/public-analytics-v1.js');h.load('prototype-search/search-lifecycle-v1.js');
 const api=w.AnyTourPublicAnalyticsV1;
 function check(tv,anex,found,expected,{stop=false,stale=false,delayed=false}={}){
  const response={key:'delivery'},before=w.dataLayer.length;
  const available=delayed?Math.max(0,found-1):found,meta={searchId:71,resultsCount:stale?3:available};
  let emit;
  const lifecycle=w.AnyTourPrototypeSearchLifecycleV1.create({
   form:{addEventListener(){}},data:{search(_query,receive){emit=receive;emit({type:'loading'});}},
   prepare:()=>({search:{},response}),currentKey:()=>response.key,
   afterEvent:(event,r)=>api.event(event,r,meta),afterStart:r=>api.start(r,meta)
  });
  assert(lifecycle.run());
  const sources={tourvisor:{status:tv},anex,andromeda:{status:'skipped'},database:{status:'skipped'}};
  for(const [provider,source] of Object.entries(sources))if(source.status!=='skipped')emit({type:'provider',provider,status:source.status});
  assert.equal(w.dataLayer.length,before+1,'await the terminal snapshot before counting failures');
  if(stop)lifecycle.invalidate();
  const counts=available?{[tv==='error'?'anex':'tourvisor']:available}:{};
  const union={hotels:available,offers:available,hotelsByProvider:counts,offersByProvider:counts,providerSets:counts};
  if(delayed)emit({type:'results',hotels:Array(available).fill({}),hotelProfiles:'loading'});
  emit({type:'complete',partial:tv==='error',sources,union});
  if(delayed){
   emit({type:'results',hotels:[],hotelProfiles:'loading'});
   assert.equal(w.dataLayer.length,before+1,'wait for the final hotel profiles');
   emit({type:'results',hotels:Array(found).fill({}),hotelProfiles:found?'complete':'unavailable'});
  }
  emit({type:'results',hotels:[]});
  emit({type:'error',message:'late failure'});
  const events=w.dataLayer.slice(before),names=stop?['search_started']:['search_started',expected];
  assert.deepEqual(events.map(row=>row.v2_event),names);
  assert.deepEqual(goals.slice(before),names.map(name=>'V2_'+name.toUpperCase()));
  if(stop)return;
  if(expected==='search_error')assert.deepEqual(plain(events[1].v2),{searchId:71,phase:'search',errorCode:'SEARCH_ERROR'});
  else assert.equal(events[1].v2.resultsCount,found);
 }
 const ok={status:'complete'},error={status:'error'};
 check('error',error,0,'search_error');
 check('error',error,0,'search_error',{stale:true});
 check('complete',{status:'error',failure:{stage:'search',code:'supplier_timeout'}},0,'search_error');
 check('error',ok,0,'search_error');
 check('complete',{status:'partial',destinationBranchFailed:true},0,'search_error');
 check('complete',{status:'partial'},0,'search_complete');
 check('complete',ok,0,'search_complete');
 check('complete',ok,2,'search_complete',{delayed:true});
 check('complete',ok,0,'search_complete',{delayed:true});
 check('complete',ok,1,'search_complete',{stale:true});
 check('complete',{status:'skipped'},0,'search_complete');
 check('complete',error,2,'search_complete');
 check('error',ok,1,'search_complete');
 check('error',ok,1,'search_complete',{delayed:true});
 check('complete',error,1,'search_complete',{delayed:true});
 check('complete',error,0,'search_error',{delayed:true,stale:true});
 check('error',error,0,null,{stop:true});
 assert.equal(h.calls.length,0);
 console.log('PASS delivery analytics: empty, partial, errors, timeout, retained hotels, stop and late callbacks, no transport');
}
function analyticsContinuationRegressions(){
 const h=box(),w=h.context;
 h.load('analytics-v4.js');h.load('visual-search/public-analytics-v1.js');h.load('prototype-search/search-lifecycle-v1.js');
 const api=w.AnyTourPublicAnalyticsV1,response={key:'continued'},meta={searchId:71,resultsCount:99};
 let emit;
 const lifecycle=w.AnyTourPrototypeSearchLifecycleV1.create({
  form:{addEventListener(){}},data:{search(_query,receive){emit=receive;emit({type:'loading'});}},
  prepare:()=>({search:{},response}),currentKey:()=>response.key,
  afterEvent:(event,r)=>api.event(event,r,meta),afterStart:r=>api.start(r,meta)
 });
 const snapshot=(n,loading=false)=>emit({type:'results',hotels:Array(n).fill({}),hotelProfiles:loading?'loading':'complete'});
 const complete=n=>{
  const counts=n?{tourvisor:n}:{};
  emit({type:'complete',canContinue:true,union:{hotels:n,offers:n,hotelsByProvider:counts,offersByProvider:counts,providerSets:counts}});
 };
 const next=()=>emit({type:'loading',continued:true});
 const names=()=>w.dataLayer.map(row=>row.v2_event),last=()=>plain(w.dataLayer.at(-1).v2);
 assert(lifecycle.run());
 snapshot(0,true);complete(0);assert.deepEqual(names(),['search_started']);
 next();
 assert.deepEqual(names(),['search_started','search_complete'],'the next request cannot replace a deferred terminal event');
 assert(!Object.hasOwn(last(),'resultsCount'),'the first request never received a final profile count');
 snapshot(1,true);complete(1);snapshot(2,true);
 assert.equal(names().length,2,'a continuation must wait for its own remaining profiles');
 snapshot(3);
 assert.deepEqual(names(),['search_started','search_complete','search_continued']);
 assert.deepEqual(last(),{searchId:71,previousResultsCount:0,addedResultsCount:3});
 // A fresh profile read changes the real inventory independently of favourites in the app.
 snapshot(4);next();snapshot(5,true);complete(5);next();
 assert.equal(names().length,4);assert.deepEqual(last(),{searchId:71,previousResultsCount:4});
 snapshot(6);complete(6);snapshot(6);complete(6);
 assert.equal(names().length,5);assert.deepEqual(last(),{searchId:71,previousResultsCount:5,addedResultsCount:1});
 next();snapshot(7,true);emit({type:'error'});snapshot(8);
 assert.equal(names().length,6);assert.equal(names().at(-1),'search_error');assert.equal(last().phase,'continue');
 next();snapshot(9,true);complete(9);lifecycle.invalidate();snapshot(10);
 assert.equal(names().length,6,'stopping invalidates the outstanding profile callback');
 assert.equal(h.calls.length,0);
 console.log('PASS continuation analytics: superseded profiles, observed counts, retained favourites, duplicates, error and stop');
}
async function analyticsRegressions(){
 analyticsDeliveryRegressions();
 analyticsContinuationRegressions();
 const h=box(),w=h.context;h.load('search3-canonical-profiles-v1.js');const owner=w.Search3CanonicalProfilesV1.create(()=>{});
 owner.upsertHotel({catalog:'anytour',id:501,revision:1,name:'Canonical hotel'});
 h.load('analytics-v4.js');h.load('visual-search/public-analytics-v1.js');h.load('prototype-search/search-lifecycle-v1.js');
 const api=w.AnyTourPublicAnalyticsV1,response={key:'test'},data={search(_search,emit){emit({type:'loading'});emit({type:'results',hotels:[{}]});emit({type:'complete'});}};
 let resultsCount=0;const lifecycle=w.AnyTourPrototypeSearchLifecycleV1.create({form:{addEventListener(){}},data,prepare:()=>({search:{},response}),currentKey:()=>response.key,
  onResults:event=>{resultsCount=event.hotels.length;},afterEvent:(event,r)=>api.event(event,r,{resultsCount}),afterStart:r=>api.start(r,{resultsCount})});
 lifecycle.run();assert.deepEqual(w.dataLayer.map(row=>row.v2_event),['search_started','search_complete'],'sync callback plus afterStart never duplicates a run');
 assert(!Object.hasOwn(w.dataLayer[0].v2,'searchId'),'unknown supplier ID omitted');
 api.tour({provider:'tourvisor',tour:{id:'actual-native-tour',hotel:{id:777}},total:123456}, {id:501,name:'Hotel',resort:'Resort'},'Country');
 api.tour({provider:'tourvisor',tour:{id:'actual-native-tour',hotel:{id:777}},total:123456}, {id:501,name:'Hotel'},'Country');
 const tour=w.dataLayer.find(row=>row.v2_event==='tour_selected');assert.equal(tour.v2.hotelId,'777','never the canonical hotel ID');
 assert.equal(w.dataLayer.filter(row=>row.v2_event==='tour_selected').length,1);
 api.hotel({id:501,legacyIds:[777,778]});assert.deepEqual(plain(w.dataLayer.at(-1).v2),{},'ambiguous native hotel ID omitted');
 const receipt={provider:'anex',offerRef:'anex_online:'+'a'.repeat(64),choiceRef:'anex_quote:'+'b'.repeat(64),localHotelId:501,price:234567.89,priceKind:'verified',finalPriceVerified:true,expiresAt:Math.floor(Date.now()/1000)+600,flights:[{name:'Туда'},{name:'Обратно'}]};
 api.provider(receipt);api.provider(receipt);const provider=w.dataLayer.filter(row=>row.v2_event==='tour_selected').at(-1);
 assert(provider.v2.tourId.startsWith('anex_online:'));assert.equal(provider.v2.price,234567.89);assert(!Object.hasOwn(provider.v2,'hotelId'));assert(!w.dataLayer.some(row=>row.v2_event.startsWith('lead_')),'handoff/selection is not a submitted lead');
 assert(owner.details({anytourHotelId:501}),'analytics never resets the actual canonical owner');assert(!h.events.includes('v2:search-started'));assert(!h.events.includes('v2:search-reset'));assert.equal(h.calls.length,0);
 const review=box(config('review'));review.load('analytics-v4.js');review.load('visual-search/public-analytics-v1.js');review.context.AnyTourPublicAnalyticsV1.hotel({legacyIds:[777]});assert.equal(review.context.dataLayer.length,0);
 console.log('PASS public analytics: actual lifecycle + unchanged analytics owner, original/namespaced identities, receipt price unchanged, no canonical reset/duplicate run/false lead conversion; zero transport');
}
async function hotelCoverHints(){
 const full='https://static.tourvisor.ru/hotel_pics/verybig/2/pic.jpg';
 const old='hotel-covers-397995576ef5.json',current='hotel-covers-d901e14b9bf5.json';
 // Exercise the new, old and mixed HTML/JS pairs. Never request both maps.
 for(const [key,gallery,expected]of [[''],['../wrong.json'],['','../wrong.json'],[old,'',old],[old,'../wrong.json',old],
  ['',current,current],[old,current,current],['../wrong.json',current,current]]){
  const h=box(),w=h.context,d=w.document,events={},sets=new Map([[full,'a'.repeat(32)]]);
  const form={addEventListener:(event,fn)=>events[event]=fn,removeEventListener:event=>delete events[event]};
  d.getElementById=id=>id==='search-form'?form:null;
  d.currentScript.dataset.search3Covers=key;d.currentScript.dataset.search3Gallery=gallery;
  w.AnyTourPrototypeData={live:true,catalog:{photoSets:sets},initialSearch:{origin:'Москва'}};
  const calls=[];
  w.fetch=async(url,opt)=>{
   calls.push([url,opt.credentials]);
   return {ok:true,json:async()=>({'2/pic':'b'.repeat(32),'2/thumb':(expected===current?'v:':'')+'c'.repeat(32)})};
  };
  h.load('visual-search/public-bootstrap-v1.js');
  assert.equal(calls.length,0);
  events.click?.({target:{closest:()=>false}});
  assert.equal(calls.length,0);
  events.click?.({target:{closest:()=>true}});
  events.submit?.();
  await new Promise(resolve=>setImmediate(resolve));
  if(!expected){assert.equal(calls.length,0);continue;}
  assert.deepEqual(calls,[[ '/visual-search/'+expected,'omit']]);
  assert.equal(sets.get(full),'a'.repeat(32));
  assert.equal(sets.get(full.replace('pic.jpg','thumb.jpg')),(expected===current?'v:':'')+'c'.repeat(32));
 }
}
(async()=>{await hotelCoverHints();await earlyCatalogRegressions();await homeCatalogRegressions();await publicURLRegressions();await homeRecovery();await departureDestinationRetention();await liveAppRegressions();await reviewRegressions();await contactReviewRegressions();await analyticsRegressions();})().catch(error=>{console.error(error);process.exitCode=1;});
