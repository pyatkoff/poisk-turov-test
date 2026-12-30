'use strict';
// Selected by the public entry, never by query parameters or browser storage.
(function(root){
 const disabledLead='/_preview/search3-next-candidate/preview-lead-disabled.php';
 const nativeApi='/_preview/search3-anex-candidate/api-anex-search3-preview.php';
 const pairs=[['/poisk-turov/','/visual-search/'],['/_preview/search3-site-candidate/poisk-turov/','/_preview/search3-site-candidate/visual-search/']];
 let value;
 try{value=JSON.parse(root.document?.currentScript?.dataset.search3PublicConfig||'null');}catch{}
 const pair=value&&pairs.find(([page,resources])=>value.publicBase===page&&value.resourceBase===resources);
 const profile=value?.profile,path=String(root.location?.pathname||'');
 const entry=value?.entry??'search',home=entry==='home',page=pair&&(home?pair[0].slice(0,-'poisk-turov/'.length):pair[0]);
 const valid=!!pair&&value.schemaVersion===1&&['review','live'].includes(profile)
  &&['search','home'].includes(entry)&&[page,page+'index.php'].includes(path)&&(profile!=='live'||pair===pairs[0])
  &&['family','snapshot'].includes(value.scenario)&&Number.isSafeInteger(value.metrikaCounter)&&value.metrikaCounter>=0
  &&value.api==='/api-v2.php'&&value.leadApi===disabledLead
  &&value.anexApi===(profile==='live'?nativeApi:null)&&(profile!=='review'||value.metrikaCounter===0);
 // Only the server can select the complete standalone form build.
 const standalone=valid&&!home&&profile==='live'&&path===page&&!root.location.search
  &&root.document?.currentScript?.dataset.search3Standalone==='1';
 const config=Object.freeze({api:valid&&profile==='live'?value.api:null,leadApi:disabledLead,
  andromedaApi:null,andromedaQuoteApi:null,anexApi:valid&&profile==='live'?nativeApi:null,
  search3TVSessionEnabled:valid&&profile==='live',search3MessengerEnabled:valid&&profile==='live',localTvCatalogEnabled:valid&&profile==='live',
  metrikaCounter:valid&&profile==='live'?value.metrikaCounter:0,search3PublicEntry:valid?profile:'blocked',search3ContactMode:valid?'messenger-only':null,
  search3PublicBase:valid?pair[0]:null,search3PublicResourceBase:valid?pair[1]:null,search3ReviewScenario:valid&&profile==='review'?value.scenario:null,
  ...(valid&&(home||standalone)?{search3FormOnly:true}:{})});
 const asset=name=>{
  if(!valid||typeof name!=='string'||!name||name.startsWith('/')||name.split('/').some(part=>!part||part==='.'||part==='..')||!/^[A-Za-z0-9._/-]+$/.test(name))throw new Error('Public resource path is unavailable.');
  return pair[1]+name;
 };
 root.V2_CONFIG=config;
 const mode=root.document?.currentScript?.dataset.search3Receive;
 const receiver=valid&&profile==='live'&&!home&&path===page&&(mode==='1'||mode==='separate');
 root.AnyTourPublicConfigV1=Object.freeze({valid,profile:valid?profile:'blocked',entry:valid?entry:'blocked',asset,
  // A filtered handoff may need the full city and legacy dictionaries.
  // Only the global meal read is shared in that case, after URL validation.
  ...(receiver&&mode==='separate'?{confirmedPlans}:{}),
  ...(receiver?{readForm:receiveForm(mode==='1')}:{})});
 // Only the live, separate bootstrap can reuse this public dictionary.
 // Never store the no-store response, user choices or supplier search data.
 // Only confirmation and invalidation timestamps are kept for this exact
 // revision. Changed mappings always go through the normal live adapter.
 function confirmedPlans(readPlans,observed){
  const revision='8642f4bcdb78685f31e3caba9668be157dd267cb964e49e197f193b8ccd8ee18';
  const key='anytour.search3.meals.'+revision;
  const now=Date.now();
  // Invalidate separately so a slower, older response from a second tab
  // cannot reinstate the mapping even if both reads started on a miss.
  const invalid=key+'!';
  // The reviewed, global projection is generated from the local catalogue
  // in server order. Native IDs stay strings. Never derive them from labels.
  const plans=()=>({source:'anytour-search-meal-v1',provider:'tourvisor',scopeKey:'global',available:true,
   plans:[
    [1,"no-meals","Без питания",[]],
    [2,"breakfast","Завтраки",["3"]],
    [3,"half-board","Полупансион",["4"]],
    [4,"half-board-plus","Полупансион плюс",[]],
    [5,"full-board","Полный пансион",[]],
    [6,"full-board-plus","Полный пансион плюс",[]],
    [7,"all-inclusive","Всё включено",["7"]],
    [8,"ultra-all-inclusive","Ультра всё включено",["9"]],
    [9,"soft-all-inclusive","Мягкое всё включено",[]],
    [10,"alcohol-free-all-inclusive","Всё включено без алкоголя",[]]
   ].map(([id,code,nameRu,nativeIds])=>({id,code,nameRu,nativeIds})),revision});
  // The common cold path needs one storage read. Consult the invalidation
  // only for a usable stamp and allocate the projection only after a hit
  // or a matching response. Start the POST immediately on an empty store.
  let store;
  try{
   store=root.localStorage;
   // Always consume the preloaded GET. Its revision may supersede this stamp.
   const stamp=observed?0:Number(store.getItem(key));
   if(Number.isSafeInteger(stamp)&&stamp>0&&stamp<=now&&now-stamp<60000&&Number(store.getItem(invalid))<stamp)
    return Promise.resolve({ok:true,data:plans()});
  }catch{return readPlans();}
  return readPlans().then(reply=>{
   try{
    if(reply?.ok===true&&reply.data?.revision===revision&&JSON.stringify(reply.data)===JSON.stringify(plans())){
     const stamp=observed?observed(now):now;
     if(stamp>0&&stamp<=now&&Date.now()-stamp<60000)store.setItem(key,String(stamp));
    }else{
     store.removeItem(key);
     store.setItem(invalid,String(Date.now()));
    }
   }catch{}
   return reply;
  });
 }
 // A result link must pass the URL mapper first. Only the server-marked
 // receiver places the mapper immediately after this deferred script.
 function receiveForm(combined){
  const query=root.location.search;
  const current=()=>root.location.pathname===page&&root.location.search===query&&!root.location.hash&&!root.history?.state;
  let packet=null,claimed=false;
  if(current())root.document.currentScript.nextElementSibling?.addEventListener?.('load',()=>{
   if(claimed||!current()||!root.AnyTourPublicSearchURLV1?.completeForm?.(new URLSearchParams(query),new Date()))return;
   packet=startCatalogReads(combined,()=>claimed||current());
  },{once:true});
  // The adapter claims the original promises with their original deadlines.
  // An older script graph or a changed, revalidated link uses normal reads.
  return ()=>{
   if(!current())return startCatalogReads(combined,()=>true);
   claimed=true;
   return packet??=startCatalogReads(combined,()=>true);
  };
 }
 // The separate early controls belong to an empty live form only.
 const clean=()=>valid&&profile==='live'&&root.location.pathname===page
  &&!root.location.search&&!root.location.hash&&!root.history?.state;
 if(root.document?.currentScript?.dataset.search3Start!=='1'||!clean()||root.AnyTourSearch3StartV1)return;

 function startCatalogReads(combined,clean,cachedMeals=false){
  const local='/_preview/search3-local-candidate/data/';
  // Reserve half the shared deadline for a stale or unavailable form endpoint.
  // Limit both fetch and JSON decoding even if transport abort isn't supported.
  const now=()=>root.performance?.now?.()??Date.now();
  const start=now(),deadline=5000;
  let timeoutFloor=0;
  const elapsed=()=>Math.max(timeoutFloor,now()-start);
  const pending={get expired(){return elapsed()>=deadline;}};
  async function read(url,options={},limit=deadline,observe){
   const remaining=limit-elapsed();
   if(remaining<=0||!clean())return null;
   let timer;
   try{
    const controller=root.AbortController?new root.AbortController():null;
    const timeout=new Promise(resolve=>{
     timer=root.setTimeout(()=>{
      timeoutFloor=Math.max(timeoutFloor,limit);
      resolve(null);
      controller?.abort();
     },Math.ceil(remaining));
    });
    const load=async()=>{
     const response=await root.fetch(url,{credentials:'same-origin',signal:controller?.signal,...options});
     if(!response.ok||elapsed()>=limit)return null;
     observe?.(response.headers);
     return response.json();
    };
    const result=await Promise.race([load(),timeout]);
    return elapsed()<limit?result:null;
   }catch{return null;}
   finally{root.clearTimeout(timer);}
  }
  const readPlans=()=>read(local+'search3-local-results-read-v1.php',{
   method:'POST',cache:'no-store',
   headers:{Accept:'application/json','Content-Type':'application/json','X-Requested-With':'AnyTourSearch3'},
   body:JSON.stringify({action:'meal_catalog',provider:'tourvisor',scopeKey:'global'})
  });
  const validId=id=>(typeof id==='string'||typeof id==='number')&&/^[1-9]\d*$/.test(id)&&Number.isSafeInteger(Number(id));
  function validCities(rows){
   if(!Array.isArray(rows)||!rows.length)return false;
   const seen=new Set();
   for(const row of rows){
    if(!validId(row?.id))return false;
    const id=String(row.id),name=row.russianName||row.name;
    if(seen.has(id)||typeof name!=='string'||!name.trim())return false;
    seen.add(id);
   }
   return true;
  }
  // The snapshot is for the default form only. The data adapter still
  // validates and installs the individual plans before enabling the form.
  const snapshot=combined?read(local+'search3-destination-read-v1.php?action=form_start',{},2500).then(packet=>
   packet?.ok===true&&packet.source==='anytour-search3-form-v1'&&validCities(packet.items)?packet:null):null;
  // The anonymous GET and the legacy POST use the same local authority.
  // Never reuse a supplier response or extend the shared bootstrap deadline.
  function validPlans(data){
   return data?.source==='anytour-search-meal-v1'&&data.provider==='tourvisor'&&data.scopeKey==='global'
    &&data.available===true&&typeof data.revision==='string'&&/^[a-f0-9]{64}$/.test(data.revision)
    &&Array.isArray(data.plans)&&data.plans.length>0&&data.plans.length<=1000;
  }
  if(snapshot){
   pending.plans=snapshot.then(packet=>validPlans(packet?.mealCatalog)?{ok:true,data:packet.mealCatalog}:readPlans());
  }else if(cachedMeals){
   let headers;
   pending.plans=confirmedPlans(()=>read('/data/search3-meal-catalog-read-v1.php',{cache:'default'},2500,h=>{headers=h;}).then(data=>{
    // Earlier PHP readers could turn numeric strings into JSON numbers.
    if(data?.ok!==true||!validPlans(data)||!data.plans.every(plan=>Number.isSafeInteger(plan?.id)&&plan.id>0
      &&typeof plan.code==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(plan.code)
      &&typeof plan.nameRu==='string'&&plan.nameRu.trim()&&Array.isArray(plan.nativeIds)
      &&plan.nativeIds.every(id=>typeof id==='string'&&id.trim()))){
     headers=false;
     return readPlans();
    }
    // Normalize the GET envelope to the POST projection before exact comparison.
    const {ok,revision,...catalog}=data;
    return {ok,data:{...catalog,revision}};
   }),start=>{
    // A cached GET cannot restart the 60 s lifetime on each visit. Unknown
    // dates, ages or policies are usable here but never confirm another page.
    if(headers===false)return start; // uncached POST fallback
    if(headers?.get('cache-control')!=='private, max-age=60')return 0;
    const date=Date.parse(headers.get('date')),age=headers.get('age')??'0';
    return date<=Date.now()&&/^\d+$/.test(age)?Math.min(date,start-Number(age)*1000):0;
   });
  }else pending.plans=confirmedPlans(readPlans);
  async function startCatalog(){
   // A stale page may outlive the optional local endpoint. Fall back only
   // for the part that is unavailable, preserving the normal city checks.
   const packet=snapshot?await snapshot:null;
   const payload=packet??await read('/data/departures-v1.php');
   const rows=payload?.ok&&Array.isArray(payload.items)?payload.items:null;
   if(rows?.length&&clean()){
    const city=rows.find(row=>(row?.russianName||row?.name)==='Москва')||rows[0];
    if(!validId(city?.id))return null;
    const key=String(city.id);
    pending.city=key;
    const list=packet&&validId(packet.departureId)&&String(packet.departureId)===key&&packet.countries;
    pending.countries=list?.ok===true&&list.source==='anytour-destination-identities-v1'
      &&list.provider==='tourvisor'&&list.kind==='country'&&Array.isArray(list.items)&&list.items.length
     ?Promise.resolve(list)
     :read(local+'search3-destination-read-v1.php?action=countries&departureId='+key,
       {cache:'default',headers:{Accept:'application/json'}});
   }
   return rows;
  }
  pending.departures=startCatalog();
  return pending;
 }
 let accepted=false;
 const flags=root.document.currentScript.dataset;
 const pending=startCatalogReads(flags.search3Combined==='1',()=>accepted||clean(),flags.search3Meals==='1');
 // Category buttons have no catalogue dependencies. Transfer their selection
 // once, before the regular app binds its first view of the form.
 const host=root.document.querySelector?.('#search-form[data-search3-empty] #quick-stars');
 const selected=new Set();
 function choose(event){
  const button=event.target.closest('button');
  if(!button||!host.contains(button)||!clean())return;
  if(button.dataset.action==='any-stars')selected.clear();
  else if(button.dataset.action==='star'&&/^[345]$/.test(button.dataset.value)){
   const value=Number(button.dataset.value);
   if(selected.has(value))selected.delete(value);else selected.add(value);
  }else return;
  for(const item of host.querySelectorAll('button')){
   const active=item.dataset.action==='any-stars'?!selected.size:selected.has(Number(item.dataset.value));
   item.setAttribute('aria-pressed',String(active));
  }
 }
 if(host){
  host.addEventListener('click',choose);
  for(const button of host.querySelectorAll('button'))button.disabled=false;
 }
 // A missing application script would otherwise leave a disabled form
 // indefinitely. A manual reload is safe on this empty page only.
 const form=host?.closest('form');
 let warning=null;
 function stalled(event){
  if(!clean()||!form?.isConnected)return;
  root.AnyTourPublicBootstrapV1?.cancelPreview?.(event?.type==='DOMContentLoaded');
  if(warning)return;
  for(const button of form.querySelectorAll('.search-field,.quick-field,#quick-stars button,.search-submit'))button.disabled=true;
  warning=root.document.createElement('p');
  warning.setAttribute('role','status');
  warning.className='picker-caption';
  const refresh=root.document.createElement('button');
  refresh.type='button';refresh.className='text-button';refresh.textContent='Обновить страницу';
  refresh.addEventListener('click',()=>{if(clean())root.location.reload();});
  warning.append(root.AnyTourPublicBootstrapV1?.started?'Поиск начат, но выдача пока не загрузилась. ':'Поиск загружается дольше обычного. ',refresh);
  form.querySelector('.search-primary').before(warning);
 }
 const wait=form?root.setTimeout(stalled,8000):null;
 if(form)root.document.addEventListener('DOMContentLoaded',stalled,{once:true});
 let packet=pending;
 root.AnyTourSearch3StartV1={
  claimed:false,
  stars:()=>Array.from(selected),
  get stalled(){return !!warning;},
  take(){
   const value=packet;packet=null;this.claimed=true;
   if(!clean())return null;
   if(value)accepted=true;
   return value;
  },
  finish(){
   if(form){
    root.document.removeEventListener?.('DOMContentLoaded',stalled);
    root.clearTimeout(wait);
    warning?.remove();
   }
   host?.removeEventListener('click',choose);
   return clean()?Array.from(selected):[];
  }
 };
})(window);
