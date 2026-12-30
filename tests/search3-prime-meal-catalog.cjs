'use strict';
// Exercise the actual early live-form owner. All clocks and requests stay in
// this VM, including responses that ignore abort and finish out of order.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=new vm.Script(fs.readFileSync(path.join(__dirname,'../v2/visual-search/public-config-v1.js'),'utf8'));
const meal='/data/search3-meal-catalog-read-v1.php',local='/_preview/search3-local-candidate/data/';
const old=local+'search3-local-results-read-v1.php',departures='/data/departures-v1.php';
const destination=local+'search3-destination-read-v1.php?action=',combined=destination+'form_start',countries=destination+'countries&departureId=71';
const cities=[{id:15,name:'Казань'},{id:71,name:'Москва'}];
const list={ok:true,source:'anytour-destination-identities-v1',provider:'tourvisor',kind:'country',items:[{id:4,name:'Турция'}]};
const catalog={source:'anytour-search-meal-v1',provider:'tourvisor',scopeKey:'global',revision:'a'.repeat(64),
 available:true,plans:[{id:3,code:'breakfast',nameRu:'Завтраки',nativeIds:['3']}]};
const legacy={ok:true,data:{...catalog,revision:'b'.repeat(64)}};
const packet={ok:true,source:'anytour-search3-form-v1',items:cities,departureId:71,countries:list,mealCatalog:catalog};
const reply=body=>({ok:true,json:async()=>body}),turn=()=>new Promise(resolve=>setImmediate(resolve));
const plain=value=>JSON.parse(JSON.stringify(value));
function hold(){
 let release;
 const wait=new Promise(resolve=>{release=resolve;});
 return {wait,release};
}

function page({storage,clock=100000,home=false,flags={search3Meals:'1'},start='1',query='',history=null,review=false,
 get=()=>reply({ok:true,...catalog}),post=()=>reply(legacy),abort=true}={}){
 const config={schemaVersion:1,profile:review?'review':'live',scenario:'family',publicBase:'/poisk-turov/',resourceBase:'/visual-search/',
  api:'/api-v2.php',leadApi:'/_preview/search3-next-candidate/preview-lead-disabled.php',metrikaCounter:0,
  anexApi:review?null:'/_preview/search3-anex-candidate/api-anex-search3-preview.php',...(home?{entry:'home'}:{})};
 const dataset={search3PublicConfig:JSON.stringify(config),search3Start:start,...flags};
 const location=new URL((home?'/':config.publicBase)+query,'https://test.invalid');
 const buttons=[0,3,4,5].map(value=>({dataset:{action:value?'star':'any-stars',value:String(value)},disabled:true,
  closest(){return this;},setAttribute(name,value){this[name]=value;}}));
 let choose;
 const host={contains:node=>buttons.includes(node),querySelectorAll:()=>buttons,closest:()=>null,
  addEventListener(type,fn){if(type==='click')choose=fn;},
  removeEventListener(type,fn){if(type==='click'&&choose===fn)choose=null;}};
 const calls=[],timers=new Map();
 let now=0,id=0;
 const root={localStorage:storage,location,history:{state:history},performance:{now:()=>now},AbortController:abort?AbortController:undefined,
  document:{currentScript:{dataset},querySelector:selector=>selector==='#search-form[data-search3-empty] #quick-stars'?host:null},
  setTimeout(fn,ms){timers.set(++id,{fn,at:now+ms});return id;},clearTimeout:key=>timers.delete(key),
  async fetch(url,options){
   calls.push({url,options,at:now});
   switch(url){
    case meal:return get();
    case old:return post();
    case combined:return reply(packet);
    case departures:return reply({ok:true,items:cities});
    case countries:return reply(list);
    default:throw Error('Unexpected request '+url);
   }
  }};
 source.runInNewContext({window:root,URL,URLSearchParams,Date:{now:()=>clock,parse:Date.parse}});
 async function advance(to){
  await turn();
  for(;;){
   const next=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
   if(!next||next[1].at>to)break;
   timers.delete(next[0]);now=next[1].at;next[1].fn();await turn();
  }
  now=to;
 }
 function check(...expected){
  // Include all requests in the assertion, including unrecognised URLs caught by read().
  assert.deepEqual(calls.map(c=>c.url).sort(),expected.sort());
  for(const {url,options} of calls){
   assert.equal(options.credentials,'same-origin');
   assert.equal(options.method??'GET',url===old?'POST':'GET');
   if(url===meal){assert.equal(options.cache,'default');assert.equal(options.body,undefined);}
   if(url===old){
    assert.equal(options.cache,'no-store');
    assert.deepEqual(JSON.parse(options.body),{action:'meal_catalog',provider:'tourvisor',scopeKey:'global'});
   }
  }
 }
 return {root,start:root.AnyTourSearch3StartV1,advance,calls,check,timers,buttons,click:value=>choose?.({target:buttons.find(b=>+b.dataset.value===value)})};
}

async function repeatedVisits(){
 // Public global dictionary observed on 29 December 2026. Verify the PHP
 // revision and the full wire shape, not just one displayed label.
 const rows=[
  {"id":1,"code":"no-meals","nameRu":"Без питания","nativeIds":[]},
  {"id":2,"code":"breakfast","nameRu":"Завтраки","nativeIds":["3"]},
  {"id":3,"code":"half-board","nameRu":"Полупансион","nativeIds":["4"]},
  {"id":4,"code":"half-board-plus","nameRu":"Полупансион плюс","nativeIds":[]},
  {"id":5,"code":"full-board","nameRu":"Полный пансион","nativeIds":[]},
  {"id":6,"code":"full-board-plus","nameRu":"Полный пансион плюс","nativeIds":[]},
  {"id":7,"code":"all-inclusive","nameRu":"Всё включено","nativeIds":["7"]},
  {"id":8,"code":"ultra-all-inclusive","nameRu":"Ультра всё включено","nativeIds":["9"]},
  {"id":9,"code":"soft-all-inclusive","nameRu":"Мягкое всё включено","nativeIds":[]},
  {"id":10,"code":"alcohol-free-all-inclusive","nameRu":"Всё включено без алкоголя","nativeIds":[]}
 ];
 const data={source:'anytour-search-meal-v1',provider:'tourvisor',scopeKey:'global',available:true,plans:rows};
 data.revision=require('node:crypto').createHash('sha256').update(JSON.stringify(data)).digest('hex');
 const reads=[],local=new Map(),storage={getItem:k=>{reads.push(k);return local.get(k)??null;},setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)};
 const post=()=>reply({ok:true,data:plain(data)});
 async function visit(options,expectPost=true,expected=data){
  const h=page({flags:{},post,storage,...options});
  const p=h.start.take();
  const response=plain(await p.plans);await p.departures;await turn();
  h.check(...(expectPost?[old]:[]),departures,countries);
  assert.deepEqual(response,{ok:true,data:expected});
  return response;
 }
 await visit({home:true});
 assert.equal(local.size,1);
 const [key,stamp]=[...local.entries()][0];
 assert.deepEqual(reads,[key],'fresh entry reads only the confirmation stamp');
 assert.equal(stamp,'100000');assert.ok(key.endsWith(data.revision));
 const receiver=search3Receive=>page({query:'?searched=1&meals=AI',flags:{search3Receive},storage,clock:110000}).root.AnyTourPublicConfigV1;
 const confirmed=receiver('separate').confirmedPlans;
 assert.deepEqual(plain(await confirmed(()=>assert.fail('duplicate read for filtered handoff'))),{ok:true,data});
 assert.equal(receiver('1').confirmedPlans,undefined);
 assert.equal(receiver(undefined).confirmedPlans,undefined);
 // The public reader puts revision before plans and returns a flat envelope.
 // Simulate a preloaded response, an HTTP cache hit, then the separate receiver.
 const headers=(date=100000,age='0',policy='private, max-age=60')=>new Map([
  ['date',new Date(date).toUTCString()],['age',age],['cache-control',policy]]);
 async function publicVisit(clock,meta,fields={},branch=()=>{}){
  const {revision,plans,...values}=plain(data);
  const get=async()=>{await branch();return {...reply({ok:true,...values,revision,plans,...fields}),headers:meta};};
  const h=page({home:true,clock,storage,get}),p=h.start.take();
  assert.deepEqual(plain(await p.plans),{ok:true,data:{...data,...fields}});
  await p.departures;await turn();h.check(meal,departures,countries);
 }
 local.clear();
 await publicVisit(100100,headers());
 assert.deepEqual([...local],[[key,'100000']]);
 await publicVisit(159999,headers());
 assert.equal(local.get(key),'100000','cached GET must not renew confirmation');
 assert.deepEqual(plain(await confirmed(()=>assert.fail('GET to POST duplicated on receiving page'))),{ok:true,data});
 await visit({clock:160000});
 for(const meta of [undefined,null,headers(40000),headers(101000),headers(100000,'60'),
    headers(100000,'-1'),headers(100000,'bogus'),headers(100000,'0','no-store'),new Map()]){
  local.clear();await publicVisit(100000,meta);
  assert(!local.has(key),'unverifiable or expired GET cannot grant a handoff');
 }
 local.clear();await publicVisit(100000,headers(99000,'54'));
 assert.equal(local.get(key),'46000','respect the larger cache age');
 await visit({clock:105999},false);
 await visit({clock:106000});
 // A changed result must supersede a previous stamp, including an older
 // matching GET that arrives after the change in another tab.
 for(const fields of [{revision:'a'.repeat(64)},{plans:rows.slice(1)}]){
  local.clear();await publicVisit(100001,headers());
  const release=hold(),late=publicVisit(100003,headers(),{},()=>release.wait);
  await turn();await publicVisit(100004,headers(),fields);
  assert(!local.has(key));
  release.release();await late;
  await visit({clock:100005});
  await visit({clock:100006},false);
 }
 local.clear();
 const fallback=page({home:true,storage,get:()=>({ok:false,status:404}),post});
 assert.deepEqual(plain(await fallback.start.take().plans),{ok:true,data});
 await turn();fallback.check(meal,old,departures,countries);
 assert.equal(local.get(key),stamp);
 const first=await visit({clock:159999},false);
 first.data.plans[0].nameRu='mutated';
 await visit({clock:159999,home:true},false);
 assert.equal(local.get(key),stamp);
 reads.length=0;
 await visit({clock:160000});
 assert.deepEqual(reads,[key],'expired stamps never trigger an invalidation lookup');
 await visit({clock:100000});
 for(const value of ['invalid','200000','0','-1','Infinity']){
  local.set(key,value);await visit({});
 }
 const mismatch={...data,revision:'a'.repeat(64)};
 await visit({clock:160000,post:()=>reply({ok:true,data:mismatch})},true,mismatch);
 assert.ok(!local.has(key));
 const changed={...data,plans:rows.slice(1)};
 await visit({post:()=>reply({ok:true,data:changed})},true,changed);
 assert.ok(!local.has(key));
 // Neither arrival order may resurrect a mapping rejected by another tab.
 for(const slowMatch of [false,true]){
  local.clear();
  const slow=hold(),second={clock:100001};
  const v=visit({post:()=>slow.wait},true,slowMatch?data:mismatch);
  await turn();
  if(slowMatch)await visit({...second,post:()=>reply({ok:true,data:mismatch})},true,mismatch);
  else await visit(second);
  slow.release(reply({ok:true,data:slowMatch?data:mismatch}));
  await v;
  await visit({clock:100002});
  await visit({clock:100003},false);
 }
 local.clear();
 await visit({storage:{getItem(){throw Error('blocked');}}});
 await visit({storage:{getItem(){return null;},setItem(){throw Error('quota');}}});
 assert.ok(!local.has(key));
}
(async()=>{
 await repeatedVisits();
 for(const home of [true,false]){
  const h=page({home}),api=h.start;
  h.check(meal,departures);
  assert.ok(h.buttons.every(button=>!button.disabled));
  h.click(3);h.click(4);h.click(0);h.click(5);
  assert.deepEqual([...api.stars()],[5]);
  const p=api.take();assert.equal(api.take(),null);
  const plans=plain(await p.plans);
  assert.equal(plans.ok,true);
  for(const field of Object.keys(catalog))assert.deepEqual(plans.data[field],catalog[field]);
  assert.deepEqual(await p.departures,cities);assert.deepEqual(await p.countries,list);
  assert.deepEqual([...api.finish()],[5]);h.click(3);
  assert.deepEqual([...api.stars()],[5],'finish must detach the temporary star controls');
  h.check(meal,departures,countries);assert.equal(h.timers.size,0);

  const off=page({home,flags:{}});
  assert.deepEqual(await off.start.take().plans,legacy);await turn();
  off.check(old,departures,countries);
  const packed=page({home,flags:{search3Meals:'1',search3Combined:'1'}});
  const all=packed.start.take();
  assert.deepEqual(plain(await all.plans),{ok:true,data:catalog});await all.departures;
  assert.deepEqual(await all.countries,list);packed.check(combined);
 }
 for(const options of [{query:'?searched=1'},{query:'#results'},{history:{restored:true}},{start:'0'},{review:true}]){
  const h=page(options);await turn();assert.equal(h.start,undefined);h.check();
 }
 for(const get of [
  ()=>({ok:false,status:404}),()=>{throw Error('offline');},
  ()=>({ok:true,json:async()=>{throw SyntaxError('invalid JSON');}}),
  ...[{ok:false},{source:'unknown'},{provider:'anex'},{scopeKey:'other'},{available:false},{revision:'bad'},{plans:[]},{plans:null},
   {plans:[{...catalog.plans[0],nativeIds:[3]}]}, // Former PHP numeric array keys must never reach the adapter.
   {plans:[{...catalog.plans[0],nativeIds:[' ']}]},{plans:[null]}]
   .map(changed=>()=>reply({ok:true,...catalog,...changed}))
 ]){
  const h=page({get}),p=h.start.take();
  assert.deepEqual(plain(await p.plans),legacy);await turn();
  h.check(meal,old,departures,countries);assert.equal(h.timers.size,0);
 }
 for(const body of [false,true]){
  const late=hold();
  const h=page({get:()=>body?{ok:true,json:()=>late.wait}:late.wait,abort:!body});
  const p=h.start.take();
  await h.advance(2499);h.check(meal,departures,countries);
  await h.advance(2500);h.check(meal,old,departures,countries);
  assert.equal(h.calls.find(c=>c.url===old).at,2500);
  if(!body)assert.equal(h.calls.find(c=>c.url===meal).options.signal.aborted,true);
  assert.deepEqual(plain(await p.plans),legacy);
  late.release(body?{ok:true,...catalog}:reply({ok:true,...catalog}));
  await turn();assert.deepEqual(plain(await p.plans),legacy);assert.equal(h.timers.size,0);
 }
 {
  const never=()=>new Promise(()=>{});
  const h=page({get:never,post:never}),p=h.start.take();
  await h.advance(4999);h.check(meal,old,departures,countries);
  const signal=h.calls.find(c=>c.url===old).options.signal;
  assert.equal(signal.aborted,false);assert.equal(p.expired,false);
  await h.advance(5000);assert.equal(signal.aborted,true);
  assert.equal(await p.plans,null);assert.equal(p.expired,true);assert.equal(h.timers.size,0);
 }
 {
  const late=hold();
  const h=page({get:()=>late.wait,post:()=>new Promise(()=>{})}),p=h.start.take();
  await h.advance(900);late.release({ok:false,status:404});await turn();
  const fallback=h.calls.find(c=>c.url===old);
  assert.equal(fallback.at,900);
  await h.advance(4999);assert.equal(fallback.options.signal.aborted,false);
  await h.advance(5000);assert.equal(fallback.options.signal.aborted,true);
  assert.equal(await p.plans,null);h.check(meal,old,departures,countries);
 }
 for(const change of [w=>w.location.pathname='/other/',w=>w.location.search='?origin=Казань',w=>w.location.hash='#results',w=>w.history.state={draft:true}]){
  const bad=hold(),h=page({get:()=>bad.wait});
  await turn();change(h.root);bad.release({ok:false,status:404});await turn();
  assert.equal(h.start.take(),null);h.check(meal,departures,countries);assert.equal(h.timers.size,0);
 }
 console.log('PASS early meal catalog: two live forms, stars, flags, combined, deep links, malformed responses, shared deadline, stale fallback');
})().catch(error=>{console.error(error);process.exitCode=1;});
