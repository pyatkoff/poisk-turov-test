'use strict';
// Resolves the public URL before the app applies any part of its conditions.
(function(root){
 const cfg=root.V2_CONFIG||{},selected=!!root.AnyTourPublicConfigV1;
 const script=root.document?.currentScript,handoffAssets=script?.dataset?.search3HandoffPrefetch;
 const hints=script?.dataset?.search3ResultHints;
 const network=root.navigator?.connection;
 if((handoffAssets||hints)&&root.AnyTourPublicConfigV1?.valid===true&&cfg.search3FormOnly===true&&!network?.saveData){
  const form=root.document.getElementById('search-form'),button=form?.querySelector('.search-submit');
  const pending=new Set((hints||handoffAssets).split(' '));
  function prefetch(href){
   if(!pending.delete(href))return;
   const node=root.document.createElement('link');
   node.rel='prefetch';node.as=href.includes('.css?')?'style':'script';
   node.fetchPriority='low';node.href=href;
   root.document.head.append(node);
  }
  // Home and results are separate documents. Only warm static resources
  // on a real picker interaction, never on a visit, a star or a submit.
  if(button&&hints&&cfg.search3PublicEntry==='live'&&root.AnyTourPublicConfigV1.entry==='home'
     &&/^\/visual-search\/styles\.css\?v=[a-f0-9]{12} \/visual-search\/public-data-v1\.js\?v=[a-f0-9]{12}$/.test(hints)){
   let first;
   form.addEventListener('click',function warm(event){
    const field=event.isTrusted&&event.target.closest?.('button.search-field:enabled,button.quick-field:enabled');
    if(!field||field===first)return;
    const fast=network?.effectiveType==='4g';
    // A closed picker may still be fetching full JPEGs after a failed
    // thumbnail. A competing prefetch can be discarded on navigation.
    const blocked=first?(!fast||root.document.querySelector('#modal img[src]:not([srcset])'))
                       :['slow-2g','2g','3g'].includes(network?.effectiveType);
    if(!network?.saveData&&!blocked){
     const app=script.dataset.search3ResultApp;
     if(/^\/visual-search\/public-app-v1\.js\?v=[a-f0-9]{12}$/.test(app)){
      if(first||root.matchMedia?.('(min-width: 1024px) and (hover: hover) and (pointer: fine)')?.matches)pending.add(app);
      else if(fast)first=field;
     }
     for(const href of pending)prefetch(href);
    }
    if(first!==field)form.removeEventListener('click',warm,true);
   },true);
  }else if(button&&handoffAssets&&!hints){
   const filter=[...pending].find(href=>/\/filter-panel-v1\.js\?v=[0-9a-f]{12}$/.test(href));
   const app=script.nextElementSibling;
   // The filter panel blocks results. Start its hint once app.js has loaded.
   if(filter&&app?.tagName==='SCRIPT'&&/\/app\.js\?v=[0-9a-f]{12}$/.test(app.getAttribute('src')||'')){
    app.addEventListener('load',()=>{if(form.isConnected)prefetch(filter);},{once:true});
   }
   let scheduled=false;
   const ready=()=>!form.hasAttribute('data-search3-early')&&!button.disabled&&form.getAttribute('aria-busy')!=='true';
   const observer=new root.MutationObserver(()=>{
    if(scheduled||!ready())return;
    scheduled=true;
    root.requestAnimationFrame(()=>root.requestAnimationFrame(()=>{
     scheduled=false;
     if(!ready()||!form.isConnected)return;
     observer.disconnect();
     for(const href of pending)prefetch(href);
    }));
   });
   observer.observe(form,{subtree:true,attributes:true,attributeFilter:['disabled','aria-busy']});
  }
 }
 function reject(reason,query){
  const error=new Error('Не удалось перенести все условия этой ссылки. Исходная ссылка сохранена.');
  error.publicSearchURL=true;error.reason=String(reason||'unavailable');
  const base=typeof cfg.search3PublicBase==='string'?cfg.search3PublicBase:'/poisk-turov/';
  error.fallback=base.replace(/poisk-turov\/$/,'poisk-turov-old/')+(query?'?'+new URLSearchParams(query).toString():'')+String(root.location?.hash||'');
  return error;
 }
 async function loadCatalog(data,query,origin,initialRead=false){
  if(!selected||root.AnyTourPublicConfigV1.valid!==true)throw reject('public_config',query);
  const mapper=root.AnyTourPublicSearchURLV1;
  if(!mapper||typeof mapper.inspect!=='function')throw reject('public_url_owner',query);
  const input=new URLSearchParams(query),inspection=mapper.inspect(input);
  if(!inspection.ok)throw reject(inspection.code,query);
  const legacy=inspection.namespace==='legacy',requestedOrigin=legacy?origin:input.get('origin')||origin;
  if(legacy){const preflight=mapper.fromLegacy(input,null);if(!preflight.ok&&preflight.code!=='catalog_required')throw reject(preflight.code,query);}
  const departureId=legacy&&input.has('from')?input.get('from'):null;
  if(departureId!==null&&(!/^[1-9]\d*$/.test(departureId)||!Number.isSafeInteger(Number(departureId))))throw reject('departure_unmapped',query);
  // The data owner resolves a native departure before it loads that departure's countries.
  let catalog;
  const options=departureId===null?{}:{departureId};
  if(initialRead&&inspection.namespace==='next'&&root.AnyTourPublicConfigV1.readForm
    &&query===root.location.search&&!root.location.hash&&!root.history?.state
    &&mapper.formHandoff?.(input))options.formHandoff=true;
  try{catalog=await data.init(requestedOrigin,options);}
  catch(error){if(error?.code==='PUBLIC_DEPARTURE_UNMAPPED')throw reject('departure_unmapped',query);throw error;}
  if(!catalog)return null;
  if(!Array.isArray(catalog.departures)||!Array.isArray(catalog.countries))throw reject('catalog_required',query);
  if(!legacy&&input.has('origin')&&catalog.origin!==input.get('origin'))throw reject('departure_unmapped',query);
  return {catalog,mapper,input,inspection,legacy};
 }
 // A clean form has no saved filters, selected hotel or URL to restore.
 // Starting it needs the checked catalog and the canonical lifecycle, but
 // not the renderer for hotel cards, flights and contacts.
 let initial=null,detachPreview=null,running=null,homeQuery='';
 const live=root.AnyTourPrototypeData;
 const home=cfg.search3FormOnly===true;
 const emptyPath=home&&root.AnyTourPublicConfigV1?.entry!=='search'?'/':'/poisk-turov/';
 const emptyPage=()=>root.location.pathname===emptyPath
  &&!root.location.search&&!root.location.hash&&!root.history?.state;
 function initialDates({from,to}){
  // Disabled server placeholders must not turn a malformed or rolled
  // over date into permission to submit an unseen trip.
  const first=new Date(from+'T12:00:00Z'),last=new Date(to+'T12:00:00Z');
  if(!(first<=last)||first.toISOString().slice(0,10)!==from||last.toISOString().slice(0,10)!==to)return '';
  const day=(date,month)=>new Intl.DateTimeFormat('ru-RU',{day:'numeric',month,timeZone:'UTC'}).format(date).replace('.','');
  if(from.slice(0,7)===to.slice(0,7))return (from===to?'':first.getUTCDate()+'–')+day(last,'long');
  const label=value=>day(value,'short')+(first.getUTCFullYear()===last.getUTCFullYear()?'':' '+value.getUTCFullYear());
  return label(first)+' — '+label(last);
 }
 function leaveHome(search,stars){
  const input=new URLSearchParams({scenario:live.scenario,...search,ages:search.ages.join(',')});
  if(stars.length)input.set('stars',stars.join('|'));
  const query='?'+input.toString(),target=new URL(cfg.search3PublicBase,root.location.origin);
  input.delete('stars');input.set('searched','1');
  if(stars.length)input.set('stars',stars.join('|'));
  target.search=input.toString();
  root.history.replaceState(null,'',query);
  homeQuery=query;
  try{root.location.assign(target.href);}
  catch(error){
   homeQuery='';root.history.replaceState(null,'',emptyPath);
   throw error;
  }
  // Navigation can discard the home script before rememberDestination()
  // runs. Only a whole country can be chosen at this point.
  try{
   const key='anytour.prototype.v18.destinations.v1';
   const rows=JSON.parse(root.localStorage.getItem(key)||'[]');
   const recent=Array.isArray(rows)?rows.filter(row=>row&&Array.isArray(row.resorts)
    &&(row.country!==search.country||row.resorts.length||row.hotelId||row.hotelIds?.length)):[];
   const place={country:search.country,resorts:[],hotelId:0,hotelIds:[]};
   root.localStorage.setItem(key,JSON.stringify([place,...recent.slice(0,2)]));
  }catch{} // Storage is optional and cannot invalidate a successful navigation.
 }
 function startRun(form,search,stars){
  const key=JSON.stringify([search.origin,search.country,search.from,search.to,search.minNights,search.maxNights,search.adults,search.ages]);
  const response={key,phase:'loading',operators:[],pending:true,exactRefresh:false};
  const filters={stars},run={search,filters,response,latest:null};
  // This is the same lifecycle that app.js will bind. Keep only the most
  // recent full inventory, including the original offer receipt references.
  const meta=()=>({searchId:live.searchId,resultsCount:run.latest?.hotels.length||0});
  run.options={
   form,data:live,events:root.document,canSubmit:()=>false,supplierFilters:()=>filters,
   prepare:()=>({search,filters,response}),currentKey:()=>key,
   onResults:event=>{run.latest=event;},
   afterEvent:event=>root.AnyTourPublicAnalyticsV1.event(event,response,meta()),
   afterStart:()=>root.AnyTourPublicAnalyticsV1.start(response,meta()),
   afterFailure:error=>root.AnyTourPublicAnalyticsV1.failure(error,response,meta())
  };
  run.lifecycle=root.AnyTourPrototypeSearchLifecycleV1.create(run.options);
  running=run;
  run.lifecycle.run();
 }
 function attachLifecycle(options){
  if(!running)return root.AnyTourPrototypeSearchLifecycleV1.create(options);
  const run=running;
  // Do not switch callbacks until the form and search state have been
  // restored. In particular, a synchronous 'complete' must not be replayed.
  run.attach=()=>Object.assign(run.options,options);
  return run.lifecycle;
 }
 function previewForm({catalog,inspection}){
  if(!initial||inspection.namespace!=='empty'||initial.query||!emptyPage())return;
  const form=root.document.querySelector?.('#search-form[data-search3-empty][aria-busy="true"]');
  const start=root.AnyTourSearch3StartV1;
  if(!form||!start?.claimed||start.stalled)return;
  const departure=form.querySelector('#departure-button'),destination=form.querySelector('#country');
  const current=catalog.countries.find(row=>String(row.id)===live.initialSearch.country)
    ||catalog.countries.find(row=>live.text(row)==='Турция')||catalog.countries[0];
  if(!departure||!destination||!current)return;
  const country=live.text(current);
  form.querySelector('#origin-label').textContent=catalog.origin;
  form.querySelector('#destination-label').textContent=country;
  departure.setAttribute('aria-label','Город вылета: '+catalog.origin);
  destination.setAttribute('aria-label','Направление: '+country);
  departure.disabled=destination.disabled=false;
  const doc=root.document,button=form.querySelector('.search-submit');
  const search={...live.initialSearch,origin:catalog.origin,country:String(current.id)};
  const analyticsScript=script?.nextElementSibling;
  const pickers=[...form.querySelectorAll('button.search-field,button.quick-field')];
  let intent=null,sent=false,ready=false;
  function enable(){
   if(!initial||!emptyPage()||start.stalled||!button||!form.isConnected||!start.stars)return;
   if(!home&&(!root.AnyTourPrototypeSearchLifecycleV1||!root.AnyTourPublicAnalyticsV1))return;
   // The server placeholder "Выбрать даты" must never authorize an unseen trip.
   if(search.adults!==2||search.ages.length||search.minNights!==7||search.maxNights!==7)return;
   const dates=initialDates(search);
   if(!dates)return;
   form.querySelector('#dates-label').textContent=dates;
   form.setAttribute('data-search3-early','');
   form.setAttribute('aria-busy','false');
   for(const node of pickers)node.disabled=false;
   ready=true;button.disabled=!!intent;
  }
  function submit(event){
   event.preventDefault();
   if(sent||!ready||!initial||button.disabled||event.submitter!==button||intent||!emptyPage()||start.stalled)return;
   sent=true;
   const stars=start.stars();
   form.setAttribute('aria-busy','true');
   for(const node of form.querySelectorAll('button'))node.disabled=true;
   button.textContent=home?'Открываем поиск…':'Ищем туры…';
   if(!home){startRun(form,search,stars);return;}
   try{leaveHome(search,stars);}
   catch{
    sent=false;form.setAttribute('aria-busy','false');button.textContent='Повторить переход';
    for(const node of form.querySelectorAll('.search-field,.quick-field,#quick-stars button,.search-submit'))node.disabled=false;
   }
  }
  // Keep the most recent request to open a picker. Never synthesize a click.
  function cancel(){
   if(!intent)return;
   intent.caption.textContent=intent.label;
   intent.button.removeAttribute('aria-busy');
   intent=null;
   if(ready&&!sent)button.disabled=false;
  }
  function select(event){
   if(sent)return;
   const previous=intent?.button;
   cancel();
   const target=event.target.closest?.('button');
   if(target===previous||!pickers.includes(target)||target.disabled||!emptyPage())return;
   const caption=target.querySelector('.field-label,span');
   intent={button:target,caption,label:caption.textContent};
   caption.textContent='Открываем…';
   target.setAttribute('aria-busy','true');
   if(ready)button.disabled=true;
  }
  doc.addEventListener('click',select,true);
  doc.addEventListener('keydown',cancel,true);
  doc.addEventListener('visibilitychange',cancel);
  form.addEventListener('submit',submit);
  detachPreview=()=>{
   analyticsScript?.removeEventListener('load',enable);
   doc.removeEventListener('click',select,true);
   doc.removeEventListener('keydown',cancel,true);
   doc.removeEventListener('visibilitychange',cancel);
   form.removeEventListener('submit',submit);
   const picker=intent?.button.dataset.action;
   cancel();
   if(ready){
    form.removeAttribute('data-search3-early');
    button.disabled=true;button.textContent='Найти туры';
   }
   return picker;
  };
  if(!home&&!root.AnyTourPublicAnalyticsV1)analyticsScript?.addEventListener('load',enable,{once:true});
  else enable();
 }
 if(cfg.search3PublicEntry==='live'&&live?.live===true){
  // Fetch the optional display map on intent only. Existing API hints win.
  const current='hotel-covers-d901e14b9bf5.json',previous='hotel-covers-397995576ef5.json';
  const covers=script?.dataset?.search3Gallery===current?current:script?.dataset?.search3Covers===previous&&previous;
  if(covers){
   const form=root.document.getElementById('search-form');
   // The app removes a failed srcset. Defer only the fallback of a picker
   // row that may already be closing, never a result cover or gallery.
   root.document.addEventListener('error',event=>{
    const img=event.target;
    if(!img.matches?.('.destination-hotel-image[src]:is([srcset^="/hotel-media-v1/"],[srcset^="/visual-search/hotel-"])'))return;
    const url=img.src;
    img.removeAttribute('src');
    live.catalog.photoSets?.delete(url);
    root.setTimeout(()=>{
     if(img.isConnected&&img.closest('dialog[open]')&&!img.srcset&&!img.hasAttribute('src')){
      img.fetchPriority='low';img.src=url;
     }
    },750);
   },true);
   const load=()=>{
    form?.removeEventListener('click',pick,true);
    form?.removeEventListener('submit',load,true);
    root.fetch('/visual-search/'+covers,{credentials:'omit',cache:'force-cache'})
     .then(r=>r.ok?r.json():null).then(map=>{
      if(!map)return;
      const sets=live.catalog.photoSets??=new Map();
      for(const path in map){
       const url='https://static.tourvisor.ru/hotel_pics/verybig/'+path+'.jpg';
       if(!sets.has(url))sets.set(url,map[path]);
      }
     }).catch(()=>{});
   };
   function pick(event){if(event.target.closest?.('[data-action="destination"]'))load();}
   if(!home&&new URLSearchParams(root.location.search).get('searched')==='1')load();
   else{
    form?.addEventListener('click',pick,true);
    if(!home)form?.addEventListener('submit',load,true);
   }
  }
  const query=root.location.search,origin=live.initialSearch.origin;
  const pending=loadCatalog(live,query,origin,true);
  initial={query,origin,pending};
  pending.then(result=>{if(result)previewForm(result);}).catch(()=>{}); // prepare awaits the original promise.
 }
 async function prepare(data,{query='',origin='Москва',startDay,endDay}={}){
  const first=initial,picker=detachPreview?.();initial=null;detachPreview=null;
  const same=first&&data===live&&origin===first.origin;
  const leaving=same&&home&&homeQuery&&query===homeQuery;
  let loaded=await (same&&(query===first.query||leaving)?first.pending:loadCatalog(data,query,origin));
  if(leaving&&loaded){
   const input=new URLSearchParams(query);
   loaded={...loaded,input,inspection:loaded.mapper.inspect(input)};
  }
  if(!loaded)return null;
  const {catalog,mapper,input,inspection,legacy}=loaded;
  let converted=null;
  if(legacy){
   converted=mapper.fromLegacy(input,{...catalog,text:data.text,startDay,endDay});
   if(converted.code==='resort_catalog_required'){
    let resortRows;
    try{resortRows=await data.regions(converted.country);}
    catch{throw reject('resort_catalog_unavailable',query);}
    converted=mapper.fromLegacy(input,{...catalog,text:data.text,startDay,endDay,resortRows});
   }
   if(!converted.ok)throw reject(converted.code,query);
  }else if(input.has('country')&&!catalog.countries.some(row=>String(row.id)===input.get('country'))){
   throw reject('country_unmapped',query);
  }
  const output=new URLSearchParams(converted?converted.query:input);
  // A converted country-only link must not be read as a native country again on reload.
  if(converted){output.set('origin',catalog.origin);output.set('scenario',cfg.search3PublicEntry==='live'?'live':cfg.search3ReviewScenario);}
  if(cfg.search3PublicEntry==='review')output.set('scenario',cfg.search3ReviewScenario);
  if(converted?.autoSearch)output.set('searched','1');
  if(cfg.search3FormOnly===true)output.delete('searched');
  const clean=first&&data===live&&!first.query&&!query&&origin===first.origin&&!root.location.search&&!root.location.hash&&!root.history?.state;
  return Object.freeze({catalog,...(clean&&picker?{picker}:{}),query:output.toString(),rewrite:legacy||cfg.search3PublicEntry==='review'||cfg.search3FormOnly===true&&input.has('searched'),
   autoSearch:cfg.search3FormOnly!==true&&(converted?converted.autoSearch:output.get('searched')==='1'),namespace:inspection.namespace});
 }
 function cancelPreview(failed=false){
  detachPreview?.();
  detachPreview=null;
  if(failed&&running){running.lifecycle.invalidate();live.stop();}
 }
 function takeRun(){
  const run=running;running=null;
  if(!run)return null;
  run.attach();
  return {search:run.search,stars:run.filters.stars,response:run.response,latest:run.latest};
 }
 root.AnyTourPublicBootstrapV1=Object.freeze({selected,prepare,cancelPreview,attachLifecycle,takeRun,
  get navigating(){return !!homeQuery;},get started(){return !!running;}});
})(window);
