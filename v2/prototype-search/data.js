(function (root) {
  'use strict';
  // Presentation adapter only. Existing API actions, source DTOs and DB guards stay authoritative.
  const rt = root.V2Runtime;
  const local = '/_preview/search3-local-candidate/';
  const catalog = { departures: [], countries: [], meals: [], mealPlans: [], mealPlanRevision: null, mealPlanAvailable: false, regions: {} };
  const providerMealPlans=new Map();
  const regionRequests=new Map();
  const quoteReceipts = new WeakMap();
  const andromedaQuoteChoices=new Map(),andromedaQuoteAttempts=new Map();
  const anexCurrentReceipts=new Set(),anexAdditionalAttempts=new Set(),anexAdditionalReceipts=new Map(),anexFlightAttempts=new Set(),anexFlightReceipts=new Map();
  const anexPackageReceipts=new Map(),anexExpansionAttempts=new Map();
  const calendarWindows=new Map(),CALENDAR_REUSE_MS=30000,CALENDAR_CACHE_BYTES=4*1024*1024;
  let calendarWindowBytes=0,calendarVersion=0;
  let generation = searchGenerationSeed(), searchId = 0, timer = null, notify = () => {}, raw = [], context = null, searchParams = null, activeSearch = null, activeVerification = null, currentSupplierScope = null;
  const owner = root.Search3CanonicalProfilesV1.create(() => publish(),rememberPhotos);
  // The lookup belongs to image URLs, never a hotel ID, price or profile revision.
  function rememberPhotos(payload){
    // Picker-only derivatives have no large variants. Never let their
    // keys replace a card source, even for the same original URL.
    for(const field of ['photoSets','suggestionSets']){
      if(!payload[field])continue;
      const cache=catalog[field]??=new Map();
      for(const [url,key] of Object.entries(payload[field])){
        if(cache.size>=1024)cache.delete(cache.keys().next().value);
        cache.set(url,key);
      }
    }
  }
  const localContents=new Map(),localContentReads=new Map(),localContentAttempted=new Map();
  const localContentQueue=[],localContentControllers=new Set();let localContentWorkers=0;
  const contentFields=['name','country','region','subRegion','category','rating','description','primaryImage','images','photoDetails','hotelInformation','descriptionSections','coordinates','address','place','build','repair','square'];
  async function readRoomLayouts(ids){
    const requested=[...new Set(ids)].filter(id=>Number.isSafeInteger(id)&&id>0).slice(0,30);
    if(!requested.length)return [];
    const payload=await rt.api('rooms',{ids:requested},{timeout:8000});
    const rooms=Array.isArray(payload)?payload:payload?.rooms;
    if(!Array.isArray(rooms))throw new Error('Invalid room descriptions');
    const seen=new Set();
    return rooms.flatMap(room=>{
      const value=room?.id;
      const id=typeof value==='string'&&/^[1-9]\d*$/.test(value)?Number(value):value;
      if(!requested.includes(id))return [];
      if(seen.has(id))throw new Error('Conflicting room descriptions');
      seen.add(id);
      return [{id,bedroomCount:Number.isSafeInteger(room.bedroomCount)&&room.bedroomCount>0?room.bedroomCount:null,
        sleepingPlaces:typeof room.sleepingPlaces==='string'?room.sleepingPlaces:''}];
    });
  }
  function localContentEndpoint(){
    if(root.V2_CONFIG?.localTvCatalogEnabled!==true)return null;
    const path=String(root.location?.pathname||'');
    const homeEntry=root.AnyTourPublicConfigV1?.valid===true&&root.AnyTourPublicConfigV1.entry==='home'
      &&root.V2_CONFIG?.search3FormOnly===true&&root.V2_CONFIG?.search3PublicEntry==='live'&&['/','/index.php'].includes(path);
    if(homeEntry)return '/_preview/search3-next-candidate/data/local-tv-catalog-read-v1.php';
    if(root.V2_CONFIG?.search3PublicEntry==='live'&&['/poisk-turov/','/poisk-turov/index.php'].includes(path))return '/_preview/search3-next-candidate/data/local-tv-catalog-read-v1.php';
    return path.startsWith('/_preview/search3-next-candidate/')? '/_preview/search3-next-candidate/data/local-tv-catalog-read-v1.php'
      :path.startsWith(local)?local+'data/local-tv-catalog-read-v1.php':null;
  }
  async function refreshHotelContent(ids,displayed=null){
    // Only the first room opening can reuse a just-published result profile.
    // Explicit reads, missing IDs and failures always go back to the reader.
    if(displayed&&ids.length===1){
      const id=ids[0],stamp=localContentAttempted.get(id),saved=localContents.get(id),age=Date.now()-stamp;
      if(stamp&&age>=0&&age<3000&&Number(displayed.anytourHotelId||displayed.id)===id
        &&saved&&displayed.localHotelId===saved.localHotelId&&displayed.localContentRevision===saved.localContentRevision){
        localContentAttempted.set(id,0);
        return false;
      }
    }
    return readHotelContent(ids);
  }
  const suggestions='/visual-search/hotel-suggestions-v1.php';
  async function readHotelContent(ids,automatic=false,preview=null){
    // Never join a preview to a full-profile read, promote its revision
    // or let it suppress a room refresh. Its Map lives for one lookup.
    const contents=preview||localContents;
    const target=localContentEndpoint();if(!target)return false;
    const wanted=[...new Set(ids)].filter(id=>Number.isSafeInteger(id)&&id>0).slice(0,100);
    if(!wanted.length)return false;
    const epoch=generation,pending=new Set();
    const requested=preview?wanted:wanted.filter(id=>{const task=localContentReads.get(id);if(task)pending.add(task);return !task;});
    if(!preview)for(const id of requested)if(localContentAttempted.get(id))localContentAttempted.set(id,0);
    const task=requested.length?(async()=>{
      const query=new URLSearchParams();requested.forEach(id=>query.append('oldLocalHotelIds[]',String(id)));
      const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
      localContentControllers.add(controller);
      try{
        const response=await fetch((preview?suggestions:target)+'?'+query,{credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{Accept:'application/json'}});
        if(!response.ok)return [];
        const payload=await response.json();if(epoch!==generation||controller.signal.aborted)return [];
        if(payload?.ok!==true||(payload.view==='suggest')!==!!preview||payload.source!=='anytour-local-tv-catalog-v1'||payload.catalog!=='local-tv'
          ||!Array.isArray(payload.items)||!Array.isArray(payload.links)||!Array.isArray(payload.missingIds)
          ||JSON.stringify(payload.requestedIds)!==JSON.stringify(requested))throw new Error('Invalid LOCAL content response');
        const items=new Map(),seen=new Set(),updates=new Map();
        for(const item of payload.items){
          if(item?.catalog!=='local-tv'||!Number.isSafeInteger(item.id)||item.id<1||!Number.isSafeInteger(item.revision)||item.revision<1||items.has(item.id))throw new Error('Invalid LOCAL content identity');
          items.set(item.id,item);
        }
        for(const link of payload.links){
          if(!requested.includes(link?.oldLocalId)||seen.has(link.oldLocalId)||!items.has(link.tourvisorHotelId))throw new Error('Invalid LOCAL crosswalk');
          seen.add(link.oldLocalId);const item=items.get(link.tourvisorHotelId),previous=contents.get(link.oldLocalId);
          const content=Object.fromEntries(contentFields.filter(field=>Object.hasOwn(item,field)).map(field=>[field,item[field]]));
          // Absent fields never blank a good compatible card during rollout.
          for(const field of Object.keys(content))if(!item.manualFields?.includes(field)
            &&(content[field]===null||content[field]===''||Array.isArray(content[field])&&!content[field].length))delete content[field];
          content.localHotelId=item.id;content.localContentRevision=item.revision;
          if(previous&&item.revision===previous.localContentRevision&&JSON.stringify(content)!==JSON.stringify(previous))throw new Error('Conflicting LOCAL content revision');
          if(!previous||item.revision>=previous.localContentRevision)updates.set(link.oldLocalId,content);
        }
        for(const id of payload.missingIds){if(!requested.includes(id)||seen.has(id))throw new Error('Invalid missing LOCAL content');seen.add(id);}
        if(seen.size!==requested.length||new Set(payload.links.map(link=>link.tourvisorHotelId)).size!==items.size)throw new Error('Incomplete LOCAL response');
        rememberPhotos(payload);
        updates.forEach((content,id)=>{
          contents.set(id,content);
          if(automatic)localContentAttempted.set(id,Date.now());
        });
        return [...updates.keys()];
      }catch{return [];}finally{localContentControllers.delete(controller);clearTimeout(timeout);}
    })().finally(()=>{if(!preview)for(const id of requested)if(localContentReads.get(id)===task)localContentReads.delete(id);}):Promise.resolve([]);
    if(!preview)requested.forEach(id=>localContentReads.set(id,task));
    pending.add(task);
    const loaded=await Promise.all(pending),wantedIds=new Set(wanted);
    return epoch===generation&&loaded.some(changed=>changed.some(id=>wantedIds.has(id)));
  }
  function queueHotelContent(rows){
    if(!localContentEndpoint())return;
    const ids=rows.map(h=>h.id).filter(id=>!localContentAttempted.has(id));
    ids.forEach(id=>localContentAttempted.set(id,0));const epoch=generation;
    for(let start=0;start<ids.length;start+=100)localContentQueue.push({ids:ids.slice(start,start+100),epoch});
    pumpHotelContent();
  }
  function pumpHotelContent(){
    while(localContentWorkers<2&&localContentQueue.length){const work=localContentQueue.shift();if(work.epoch!==generation)continue;
      localContentWorkers++;readHotelContent(work.ids,true).then(changed=>{if(changed&&work.epoch===generation)publish();})
        .finally(()=>{if(work.epoch===generation){localContentWorkers--;pumpHotelContent();}});
    }
  }
  function nativeEndpoint(value,expectedPath){
    if(typeof value!=='string'||typeof expectedPath!=='string'||!root.location)return null;
    try{const url=new URL(value,root.location.href);return url.origin===root.location.origin&&url.pathname===expectedPath&&!url.search&&!url.hash?url:null;}catch{return null;}
  }
  // Consume the accepted private TV session; native DTOs and prices pass through.
  // An uncertain request never falls back to root or gains a new operation ID.
  let tvTokenTask=null;
  const tvCheckedTours=new WeakMap(),tvFlightChoices=new WeakMap();
  const tvSessionEnabled=()=>root.V2_CONFIG?.search3TVSessionEnabled===true;
  const tvFailures=new WeakSet();
  const tvFailureCodes=new Set(['not_found','forbidden','temporarily_unavailable','method_not_allowed','invalid_request',
    'tv_invalid_request','tv_invalid_identity','tv_operator_unverified','tv_operator_listing_only','tv_price_currency','tv_price_missing',
    'tv_label_missing','tv_stale_context','tv_context_changed','tv_context_limit','tv_response_limit','tv_pair_incomplete',
    'tv_checked_tour_missing','tv_pair_missing','tv_pair_expired','tv_capture_held','tv_request_integrity','tv_request_changed',
    'tv_operation_unknown','tv_offer_not_owned','tv_operation_already_attempted','tv_supplier_response_error','tv_invalid_search_response',
    'tv_invalid_results','tv_catalog_mismatch','tv_offer_identity_changed','tv_tour_mismatch','tv_operator_changed','tv_tour_already_checked',
    'tv_tour_expired','tv_invalid_flights','tv_flights_already_loaded','tv_pair_mismatch','tv_pair_duplicate','tv_temporarily_unavailable']);
  function tvMismatchFacts(value){
    const fields=['tour_id','hotel_id','adults','children','departure_id','date','nights'];
    const types=['null','integer','string','number','boolean','array','other'];
    const formats=['iso','dmy','other','non-string'];
    const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
    const keys=(v,expected)=>object(v)&&Object.keys(v).sort().join(',')===[...expected].sort().join(',');
    const selected=value.mismatchFields,reported=value.mismatchTypes;
    if(!Array.isArray(selected)||!selected.length||selected.length>fields.length
      ||JSON.stringify(selected)!==JSON.stringify(fields.filter(field=>selected.includes(field)))||!keys(reported,selected))return null;
    const cleaned={};
    for(const field of selected){
      const pair=reported[field];
      if(!keys(pair,['supplier','context'])||!types.includes(pair.supplier)||!types.includes(pair.context))return null;
      cleaned[field]=Object.freeze({supplier:pair.supplier,context:pair.context});
    }
    const result={mismatchFields:Object.freeze([...selected]),mismatchTypes:Object.freeze(cleaned)};
    if(Object.hasOwn(value,'dateFormats')){
      const pair=value.dateFormats;
      if(!selected.includes('date')||!keys(pair,['supplier','context'])||!formats.includes(pair.supplier)||!formats.includes(pair.context))return null;
      result.dateFormats=Object.freeze({supplier:pair.supplier,context:pair.context});
    }
    return result;
  }
  function tvLimitFacts(value){
    const profiles={request_count:[640,['admission']],context_bytes:[20971520,['admission','reservation','capture','reply']],
      offer_count:[2000,['results']],generation:[2147483647,['admission']]};
    if(!Object.hasOwn(profiles,value.limitKind))return null;
    const [maximum,phases]=profiles[value.limitKind];
    if(!phases.includes(value.limitPhase)||value.limitMax!==maximum||!Number.isSafeInteger(value.limitValue)
      ||value.limitValue<maximum)return null;
    if(value.limitKind==='offer_count'&&value.stage!=='search_results'
      ||value.limitKind==='generation'&&value.stage!=='search_start'
      ||value.limitPhase==='capture'&&!['tour','other'].includes(value.stage))return null;
    if(value.limitValue===maximum&&!(value.limitPhase==='admission'&&['request_count','context_bytes'].includes(value.limitKind)))return null;
    return {limitKind:value.limitKind,limitPhase:value.limitPhase,limitValue:value.limitValue,limitMax:maximum};
  }
  function tvResponseFacts(payload){
    const fixedErrors={'Tourvisor request failed':'tourvisor_request_failed','Tourvisor connection error':'tourvisor_connection_error',
      'Tourvisor is not configured':'tourvisor_not_configured'};
    const reported=payload?.error;
    const facts={code:tvFailureCodes.has(reported)?reported:typeof reported==='string'&&Object.hasOwn(fixedErrors,reported)?fixedErrors[reported]:'unknown'};
    const value=payload?.diagnostics;
    if(value&&typeof value==='object'&&!Array.isArray(value)&&value.provider==='tourvisor'){
      if(['search_start','search_continue','search_status','search_results','tour','flights','other'].includes(value.stage))facts.backendStage=value.stage;
      if(['timeout','transport','http'].includes(value.category))facts.backendCategory=value.category;
      if(facts.code==='tv_tour_mismatch'&&value.stage==='tour'&&value.category==='context'){
        facts.backendCategory='context';const detail=tvMismatchFacts(value);if(detail)Object.assign(facts,detail);
      }
      if(facts.code==='tv_context_limit'&&facts.backendStage&&value.category==='limit'){
        facts.backendCategory='limit';const detail=tvLimitFacts(value);if(detail)Object.assign(facts,detail);
      }
      for(const [key,max] of Object.entries({httpStatus:599,curlErrno:999,elapsedMs:3600000}))
        if(Number.isSafeInteger(value[key])&&value[key]>=0&&value[key]<=max)facts[key==='httpStatus'?'upstreamStatus':key]=value[key];
    }
    return facts;
  }
  function tvFailure(status=0,facts={phase:'local'}){
    const failure=Object.assign(new Error(status===410?'Срок предложения истёк. Выполните новый поиск.':'Не удалось подтвердить TV-сессию. Сохранённый результат не отправляется повторно.'),
      {code:status===410?'offer_expired':'tourvisor_session_unavailable',retryable:false,status,failureFacts:Object.freeze({...facts})});
    tvFailures.add(failure);return failure;
  }
  const tvRef=value=>typeof value==='string'&&/^tourvisor:[a-f0-9]{64}$/.test(value);
  const tvChoice=value=>value==='manager-deferred'||typeof value==='string'&&/^tourvisor_pair:[a-f0-9]{64}$/.test(value);
  function tvSelectorValid(value){
    return !!value&&Object.keys(value).sort().join(',')==='choice_ref,generation,local_hotel_id,offer_ref,provider,search_ref'
      &&value.provider==='tourvisor'&&Number.isSafeInteger(value.generation)&&value.generation>0&&value.generation<=2147483647
      &&typeof value.search_ref==='string'&&/^[a-f0-9]{32}$/.test(value.search_ref)&&tvRef(value.offer_ref)
      &&Number.isSafeInteger(value.local_hotel_id)&&value.local_hotel_id>0&&value.local_hotel_id<=2147483647&&tvChoice(value.choice_ref);
  }
  async function tvFetch(action,fields,run=null){
    const url=nativeEndpoint(root.V2_CONFIG?.anexApi,'/_preview/search3-anex-candidate/api-anex-search3-preview.php');
    if(!tvSessionEnabled()||!url||url.username||url.password||run&&!current(run))throw tvFailure();
    const controller=new AbortController(),abort=()=>controller.abort(),timeout=setTimeout(abort,55000);
    run?.controller.signal.addEventListener('abort',abort,{once:true});
    if(run?.controller.signal.aborted)abort();
    try{
      const token=action==='tv_token',options={method:token?'GET':'POST',credentials:'same-origin',mode:'same-origin',
        cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,headers:{Accept:'application/json'}};
      if(token)url.search=new URLSearchParams({action}).toString();
      else{options.headers['Content-Type']='application/json';options.headers['X-Requested-With']='AnyTourSearch3';options.body=JSON.stringify({action,...fields});}
      const response=await fetch(url.href,options),raw=await response.text();
      if(controller.signal.aborted)throw tvFailure(0,{phase:'aborted'});
      if(run&&!current(run))throw tvFailure(0,{phase:'stale'});
      const httpFacts=Number.isInteger(response.status)&&response.status>=100&&response.status<=599?{httpStatus:response.status}:{};
      if(new TextEncoder().encode(raw).length>1048576)throw tvFailure(0,{phase:'response_limit',...httpFacts});
      let result;try{result=JSON.parse(raw);}catch{throw tvFailure(0,{phase:'invalid_json',...httpFacts});}
      // A rejected session GET never started a supplier operation. Only a new
      // search may request a token after an explicit 503 refusal, never on a lost response.
      if(token&&response.status===503&&!response.ok&&result?.ok===false
        &&(!Object.hasOwn(result,'provider')||result.provider==='tourvisor'))tvTokenTask=null;
      if(!response.ok||result?.ok!==true)throw tvFailure(response.status,{phase:'response',...tvResponseFacts(result)});
      return result;
    }catch(error){
      const failure=tvFailures.has(error)?error:tvFailure(0,{phase:controller.signal.aborted?'aborted':'transport'});
      // Same browser-local failure channel as the other providers; never raw JSON,
      // response text, URLs, selectors or exception messages. The retained operation
      // carries this same safe error, so reopening does not emit another request.
      const detail=Object.freeze({provider:'tourvisor',action,...failure.failureFacts,
        ...(Number.isInteger(failure.status)&&failure.status>=100&&failure.status<=599?{httpStatus:failure.status}:{})});
      if((!run||current(run))&&detail.phase!=='aborted'&&detail.phase!=='stale'){
        try{root.console?.warn?.('[AnyTour quote] '+JSON.stringify(detail));
          if(typeof root.CustomEvent==='function'&&typeof root.dispatchEvent==='function')root.dispatchEvent(new root.CustomEvent('anytour:quote-failure',{detail}));
        }catch{}
      }
      if(run&&action==='tv_results'&&current(run)&&(detail.phase==='response_limit'
        ||detail.phase==='response'&&detail.httpStatus===409&&detail.code==='tv_response_limit'))run.limitedResults=failure;
      throw failure;
    }
    finally{clearTimeout(timeout);run?.controller.signal.removeEventListener('abort',abort);}
  }
  function tvToken(){
    if(!tvTokenTask)tvTokenTask=tvFetch('tv_token',{}).then(reply=>{
      if(reply.provider!=='tourvisor'||typeof reply.csrf!=='string'||!/^[a-f0-9]{64}$/.test(reply.csrf))throw tvFailure();
      return reply.csrf;
    });
    return tvTokenTask;
  }
  function tvRequestId(){
    if(typeof root.crypto?.getRandomValues!=='function')throw tvFailure();
    const bytes=new Uint8Array(16);root.crypto.getRandomValues(bytes);
    return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
  }
  function tvRequest(run,action,fields={},key=null){
    if(!run||!current(run)||!run.tv) return Promise.reject(tvFailure());
    if(key&&run.tv.requests.has(key))return run.tv.requests.get(key);
    // Create and retain the operation before yielding, including failures.
    const requestId=tvRequestId(),task=(async()=>{
      const csrf=await tvToken();if(!current(run))throw tvFailure();
      const pins=action==='tv_search'?{}:{generation:run.tv.generation,search_ref:run.tv.searchRef};
      if(action!=='tv_search'&&(!Number.isSafeInteger(pins.generation)||!pins.search_ref))throw tvFailure();
      const reply=await tvFetch(action,{provider:'tourvisor',csrf,request_id:requestId,...pins,...fields},run),value=reply.data;
      if(!value||value.provider!=='tourvisor'||!Number.isSafeInteger(value.generation)||value.generation<1||value.generation>2147483647
        ||typeof value.search_ref!=='string'||!/^[a-f0-9]{32}$/.test(value.search_ref)||!Object.hasOwn(value,'data'))throw tvFailure();
      if(action==='tv_search'){run.tv.generation=value.generation;run.tv.searchRef=value.search_ref;}
      else if(value.generation!==pins.generation||value.search_ref!==pins.search_ref)throw tvFailure();
      return value;
    })();
    if(key)run.tv.requests.set(key,task);return task;
  }
  async function tvResultMembership(run,reply){
    if(!Array.isArray(reply.data)||!Array.isArray(reply.offers))throw tvFailure();
    const selectors=new Map();
    for(const pin of reply.offers){
      if(!pin||!tvRef(pin.offer_ref)||!Number.isSafeInteger(pin.local_hotel_id)||pin.local_hotel_id<1
        ||selectors.has(pin.offer_ref))throw tvFailure();
      selectors.set(pin.offer_ref,pin.local_hotel_id);
    }
    // Bind opaque returned refs to the actual returned tour IDs, never labels,
    // positions, aliases or browser amounts. Only server-returned members qualify.
    const members=await Promise.all(reply.data.flatMap(hotel=>{
      const localId=Number(hotel?.id);
      if(!hotel||!Number.isSafeInteger(localId)||localId<1||!Array.isArray(hotel.tours))throw tvFailure();
      return hotel.tours.map(async tour=>{
        if(!tour||!['string','number'].includes(typeof tour.id)||!(/^[A-Za-z0-9._:-]{1,220}$/).test(String(tour.id)))throw tvFailure();
        const ref='tourvisor:'+await digestRef('tourvisor:tour:'+String(tour.id));
        return selectors.get(ref)===localId?[String(tour.id),{ref,localHotelId:localId}]:null;
      });
    }));
    if(!current(run))throw tvFailure();
    const seen=new Set();for(const entry of members.filter(Boolean)){
      if(seen.has(entry[0]))throw tvFailure();seen.add(entry[0]);
      const old=run.tv.members.get(entry[0]);
      if(old&&(old.ref!==entry[1].ref||old.localHotelId!==entry[1].localHotelId))throw tvFailure();
      run.tv.members.set(...entry);
    }
  }
  function tvCheckSelector(run,selector,member,choice){
    if(!tvSelectorValid(selector)||selector.generation!==run.tv.generation||selector.search_ref!==run.tv.searchRef
      ||selector.offer_ref!==member.ref||selector.local_hotel_id!==member.localHotelId||selector.choice_ref!==choice)throw tvFailure();
    return Object.freeze({...selector});
  }
  async function tvNative(run,action,fields){
    if(!run?.tv){if(tvSessionEnabled())throw tvFailure();return rt.api(action,fields);}
    const actions={search_start:'tv_search',search_continue:'tv_continue',search_status:'tv_status',search_results:'tv_results',tour:'tv_tour',flights:'tv_flights'};
    if(!Object.hasOwn(actions,action))throw tvFailure();
    const member=['tour','flights'].includes(action)?run.tv.members.get(String(fields.tourId)):null;
    if(['tour','flights'].includes(action)&&!member)throw tvFailure();
    const body=action==='search_start'?{params:fields}:member?{offer_ref:member.ref}:{};
    const reply=await tvRequest(run,actions[action],body,member?action+':'+member.ref:null),value=reply.data;
    if(action==='search_results')await tvResultMembership(run,reply);
    if(action==='tour'){
      const selector=tvCheckSelector(run,reply.selector,member,'manager-deferred');
      if(!value||typeof value!=='object'||Array.isArray(value)||typeof reply.record_sha256!=='string'||!/^[a-f0-9]{64}$/.test(reply.record_sha256))throw tvFailure();
      tvCheckedTours.set(value,{run,selector});
    }
    if(action==='flights'){
      const pairs=Array.isArray(value)?value:value?.flights;
      if(!Array.isArray(pairs)||!Array.isArray(reply.choices)||reply.choices.length>100)throw tvFailure();
      const seen=new Set();for(const pin of reply.choices){
        if(!Number.isSafeInteger(pin?.index)||pin.index<0||pin.index>=pairs.length||seen.has(pin.index)
          ||typeof pin.choice_ref!=='string'||!/^tourvisor_pair:[a-f0-9]{64}$/.test(pin.choice_ref)||!pairs[pin.index]||typeof pairs[pin.index]!=='object')throw tvFailure();
        seen.add(pin.index);tvFlightChoices.set(pairs[pin.index],{run,offerRef:member.ref,choice:pin.choice_ref});
      }
    }
    return value;
  }
  function tourvisorHandoffSelection(o,h){
    const receipt=quoteReceipts.get(o?.tour),saved=tvCheckedTours.get(o?.tour),run=saved?.run;
    if(!tvSessionEnabled()||!run||!current(run)||receipt?.generation!==generation||receipt.searchId!==searchId||receipt.raw!==o.raw||receipt.failure
      ||o.provider!=='tourvisor'||o.cached||o.raw?.selectionEnabled===false||o.loading||o.flightsLoading||o.flightsError||o.quoteError||o.pricePending
      ||String(o.tour.id)!==String(o.raw?.id)||o.key!==encodeURIComponent('tourvisor:'+String(o.raw.id))||h?.id!==o.hotelId
      ||o.room!==text(o.tour.roomType)||o.meal!==meal(o.tour.meal)||text(o.tour.departure)!==(o.origin||o.search?.origin)
      ||!searchParams||o.adults!==run.search.adults||JSON.stringify(o.ages)!==JSON.stringify(run.search.ages))return null;
    const member=run.tv.members.get(String(o.raw.id));
    if(!member||member.ref!==saved.selector.offer_ref||member.localHotelId!==saved.selector.local_hotel_id
      ||h.id!==member.localHotelId&&!(h.legacyIds||[]).map(String).includes(String(member.localHotelId)))return null;
    let choice='manager-deferred',total=amount(o.tour.price);
    if(o.flightChoiceId!==undefined&&o.flightChoiceId!==null){
      const pair=o.variants?.[Number(o.flightChoiceId)],pin=tvFlightChoices.get(pair);
      if(!pin||pin.run!==run||pin.offerRef!==member.ref||o.hotelFlightDeferred===true)return null;
      choice=pin.choice;total=amount(pair.price);
    }
    if(!total||amount(o.total)!==total)return null;
    return Object.freeze({selector:Object.freeze({...saved.selector,choice_ref:choice}),
      party:Object.freeze({adults:searchParams.adults,childAges:Object.freeze([...searchParams.childs])})});
  }
  async function prepareTourvisorHandoff(fields){
    const run=activeSearch,member=run?.tv&&[...run.tv.members.values()].find(x=>x.ref===fields.offer_ref);
    if(!run||!current(run)||!member||fields.generation!==run.tv.generation||fields.search_ref!==run.tv.searchRef
      ||fields.local_hotel_id!==member.localHotelId)throw tvFailure();
    const reply=await tvRequest(run,'tv_select',{offer_ref:fields.offer_ref,choice_ref:fields.choice_ref},'select:'+fields.offer_ref+':'+fields.choice_ref);
    tvCheckSelector(run,reply.selector,member,fields.choice_ref);
    if(typeof reply.record_sha256!=='string'||!/^[a-f0-9]{64}$/.test(reply.record_sha256))throw tvFailure();
  }
  const anexSearchFailureCodes=new Set(['not_found','forbidden','temporarily_unavailable','method_not_allowed','invalid_request','search_not_supported','rate_limited','supplier_conditions_rejected','supplier_timeout','supplier_unavailable','unknown']);
  const anexSearchDiagnosticEnums=Object.freeze({
    backendFailure:new Set(['ANEX_HTTP_ERROR','ANEX_TRANSPORT_ERROR','ANEX_SUPPLIER_ERROR','ANEX_INVALID_RESPONSE',
      'ANEX_RESPONSE_TOO_LARGE','ANEX_INVALID_PRICES','ANEX_REPEATED_PRICE_PAGE','ANEX_INVALID_PUBLIC_RESULT',
      'ANEX_REQUEST_LIMIT','ANEX_SESSION_UNAVAILABLE','ANEX_SESSION_EXPIRED','ANEX_CLOCK_ERROR',
      'ANEX_RESERVATION_REQUIRED','ANEX_RATE_LIMIT','ANEX_CLIENT_UNAVAILABLE','ANEX_INVALID_PARAMS',
      'ANEX_SESSION_OFFER_LIMIT','ANEX_SEARCH_NOT_STARTED','ANEX_EXPANSION_NOT_LOADED','ANEX_DATABASE_ERROR','ANEX_TYPE_ERROR','ANEX_INTERNAL_ERROR']),
    backendStage:new Set(['search','expand']),backendPhase:new Set(['gateway','projection']),backendCategory:new Set(['transport','http','supplier','database','limit','response','application']),
    nativeAction:new Set(['SearchTour_TOWNFROMS','SearchTour_STATES','SearchTour_CURRENCIES','SearchTour_PRICES'])
  });
  const anexSearchDiagnosticBounds=Object.freeze({upstreamStatus:599,supplierCode:99999,transportCode:999,elapsedMs:120000});
  function cleanAnexSearchDiagnostics(value){
    const result={};if(!value||typeof value!=='object'||Array.isArray(value))return result;
    for(const [key,allowed] of Object.entries(anexSearchDiagnosticEnums))if(allowed.has(value[key]))result[key]=value[key];
    for(const [key,max] of Object.entries(anexSearchDiagnosticBounds))if(Number.isSafeInteger(value[key])&&value[key]>=0&&value[key]<=max)result[key]=value[key];
    return result;
  }
  function anexSearchDiagnostics(response,reported){
    const values={},headers={backendFailure:'Failure',backendStage:'Stage',backendPhase:'Phase',backendCategory:'Category',nativeAction:'Native-Action',
      upstreamStatus:'Upstream-Status',supplierCode:'Supplier-Code',transportCode:'Transport-Code',elapsedMs:'Elapsed-Ms'};
    for(const [key,suffix] of Object.entries(headers)){
      let value;try{value=response?.headers?.get?.('X-AnyTour-Anex-'+suffix);}catch{}
      if(value==null&&reported&&typeof reported==='object'&&!Array.isArray(reported))value=reported['X-AnyTour-Anex-'+suffix];
      if(typeof value!=='string')continue;
      if(Object.hasOwn(anexSearchDiagnosticBounds,key)){
        if(!/^(?:0|[1-9][0-9]{0,5})$/.test(value))continue;
        value=Number(value);
      }
      values[key]=value;
    }
    return cleanAnexSearchDiagnostics(values);
  }
  const anexClientGuards=new Set(['envelope','envelope_provider','envelope_generation','envelope_search_ref','envelope_offer_ref','envelope_status',
    'envelope_hotels_type','envelope_hotels_count','envelope_hotel_identity','envelope_tours_type','envelope_tours_empty',
    'tour_identity','amount','offer_scope','selected_meal','exact_stay','projected_identity','unknown']);
  function anexProjectionError(clientGuard,message){return Object.assign(new Error(message),{anexClientGuard:clientGuard});}
  function anexSearchError(response,payload,stage,clientPhase='',clientGuard=''){
    const expansion=stage==='expand',status=expansion?payload?.data?.status:null;
    const failure={stage,code:expansion&&clientPhase?'client_'+clientPhase+'_unconfirmed'
      :expansion&&['expansion_unknown','expired','not_loaded'].includes(status)?status:anexSearchFailureCodes.has(payload?.error)?payload.error:'unknown'};
    if(Number.isInteger(response?.status)&&response.status>=100&&response.status<=599)failure.httpStatus=response.status;
    if(expansion&&clientPhase)failure.clientPhase=clientPhase;
    else {
      const diagnostic=anexSearchDiagnostics(response,expansion?(payload?.diagnostics||payload?.data?.diagnostics):undefined);
      if(!expansion||diagnostic.backendStage==='expand')Object.assign(failure,diagnostic);
    }
    if(expansion&&clientPhase==='projection')failure.clientGuard=anexClientGuards.has(clientGuard)?clientGuard:'unknown';
    // Public enums and bounded numeric facts only; never response text or identities.
    try{root.console?.warn?.('[AnyTour search] '+JSON.stringify({provider:'anex',...failure}));}catch{}
    const error=Object.assign(new Error(expansion?'Не удалось подтвердить конкретные варианты тура.':stage==='continue'?'ANEX continuation unavailable':'ANEX search unavailable'),{searchFailure:failure});
    if(expansion){
      error.code=status==='expired'&&!clientPhase?'offer_expired':'anex_expand_unconfirmed';
      // The producer owns a sealed UNKNOWN; local unreadable/projection outcomes
      // are independently unconfirmed. Neither can be repaired by replaying POST.
      if(clientPhase||payload?.retryable===false||payload?.data?.retryable===false)error.retryable=false;
      else if(payload?.retryable===true||payload?.data?.retryable===true)error.retryable=true;
    }
    return error;
  }
  function anexSearchFailure(error,stage){
    const value=error?.searchFailure,result={stage,code:anexSearchFailureCodes.has(value?.code)?value.code:'unknown'};
    if(Number.isInteger(value?.httpStatus)&&value.httpStatus>=100&&value.httpStatus<=599)result.httpStatus=value.httpStatus;
    Object.assign(result,cleanAnexSearchDiagnostics(value));
    return result;
  }
  const text = value => typeof value === 'object' && value ? String(value.russianName || value.name || '') : String(value ?? '');
  const amount = value => { const n = Number(value && typeof value === 'object' ? value.value : value); return Number.isFinite(n) && n > 0 ? n : null; };
  const date = value => { const s = String(value || '').slice(0, 10), p = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/); return p ? `${p[3]}-${p[2]}-${p[1]}` : /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''; };
  const plus = (d, n) => new Date(new Date(d + 'T12:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10);
  const mealAliases=Object.freeze({
    RO:'Без питания',AO:'Без питания','ROOM ONLY':'Без питания','ACCOMMODATION ONLY':'Без питания','NO MEAL':'Без питания',
    'БЕЗ ПИТАНИЯ':'Без питания','БЕЗ ПИТАНИЯ (ROOM ONLY)':'Без питания',
    BB:'Завтраки',BREAKFAST:'Завтраки','BED & BREAKFAST':'Завтраки','BED AND BREAKFAST':'Завтраки','ЗАВТРАК':'Завтраки','ЗАВТРАКИ':'Завтраки','ТОЛЬКО ЗАВТРАК':'Завтраки',
    HB:'Полупансион','HALF BOARD':'Полупансион','ПОЛУПАНСИОН':'Полупансион',
    FB:'Полный пансион','FULL BOARD':'Полный пансион','ПОЛНЫЙ ПАНСИОН':'Полный пансион',
    AI:'Всё включено',ALL:'Всё включено','ALL INCLUSIVE':'Всё включено','ВСЕ ВКЛЮЧЕНО':'Всё включено','ВСЁ ВКЛЮЧЕНО':'Всё включено',
    UAI:'Ультра всё включено','ULTRA ALL':'Ультра всё включено','ULTRA ALL INCLUSIVE':'Ультра всё включено',
    'УЛЬТРА ВСЕ ВКЛЮЧЕНО':'Ультра всё включено','УЛЬТРА ВСЁ ВКЛЮЧЕНО':'Ультра всё включено',
    'УЛЬТРА ВСЕ ВКЛ':'Ультра всё включено','УЛЬТРА ВСЁ ВКЛ':'Ультра всё включено',
    'AI-WITHOUT ALCOHOL':'Всё включено без алкоголя','AI WITHOUT ALCOHOL':'Всё включено без алкоголя',
    'ВСЕ ВКЛЮЧЕНО БЕЗ АЛКОГОЛЯ':'Всё включено без алкоголя','ВСЁ ВКЛЮЧЕНО БЕЗ АЛКОГОЛЯ':'Всё включено без алкоголя'
  });
  function mealAlias(candidate){
    const normalized=candidate.toUpperCase().replace(/\s+/g,' ');
    if(mealAliases[normalized])return mealAliases[normalized];
    const coded=normalized.match(/^(RO|BB|HB|FB|AI|UAI|ALL)\s*(?:[-—:]\s*|\s+).+$/);
    return coded?mealAliases[coded[1]]:null;
  }
  function mealLabels(){
    const mealById=new Map(),mealByLabel=new Map(),nativeIdsByLabel=new Map();let mealFindInvalidAt=Infinity;
    for(let index=0,length=catalog.meals.length;index<length;index++){
      const row=catalog.meals[index];if(row==null)mealFindInvalidAt=Math.min(mealFindInvalidAt,index);
      const id=String(row?.id??''),fields=[text(row?.fullName),text(row?.russianName),text(row)],label=fields[2].trim().toLocaleLowerCase('ru-RU'),entry={index,fields};
      if(!mealById.has(id))mealById.set(id,entry);
      if(!mealByLabel.has(label))mealByLabel.set(label,entry);
      if(/^[1-9][0-9]*$/.test(id)){
        const labels=[fields[2],fields[0],fields[1]].map(value=>value.trim()).filter(Boolean);
        for(const value of labels){
          let ids=nativeIdsByLabel.get(value);if(!ids)nativeIdsByLabel.set(value,ids=new Set());ids.add(id);
        }
      }
    }
    return {mealById,mealByLabel,nativeIdsByLabel,mealFindInvalidAt};
  }
  function planIndexes(){
    const planById=new Map(),plansByNative=new Map(),plansByName=new Map();let planFindInvalidAt=Infinity,planFilterInvalid=false;
    for(let index=0,length=catalog.mealPlans.length;index<length;index++){
      const present=index in catalog.mealPlans,plan=catalog.mealPlans[index];
      if(plan==null)planFindInvalidAt=Math.min(planFindInvalidAt,index);
      if(!present)continue;
      if(!plan){planFilterInvalid=true;continue;}
      const planId=plan.id;if(!planById.has(planId))planById.set(planId,{index,plan});
      if(!plan.nativeIds||typeof plan.nativeIds.includes!=='function'){planFilterInvalid=true;continue;}
      if(plan?.nativeIds?.length){
        let named=plansByName.get(plan.nameRu);if(!named)plansByName.set(plan.nameRu,named=[]);named.push(plan);
        for(const native of new Set(plan.nativeIds)){
          let plans=plansByNative.get(native);if(!plans)plansByNative.set(native,plans=[]);plans.push(plan);
        }
      }
    }
    return {planById,plansByNative,plansByName,planFindInvalidAt,planFilterInvalid};
  }
  function mealIndexes(){return {...mealLabels(),...planIndexes()};}
  function indexedMeal(value,indexes){
    const label=text(value).trim(),byId=value?.id?indexes.mealById.get(String(value.id)):null,byLabel=indexes.mealByLabel.get(label.toLocaleLowerCase('ru-RU'));
    const record=!byId?byLabel:!byLabel||byId.index<=byLabel.index?byId:byLabel;
    if(value?.id&&indexes.mealFindInvalidAt<(record?.index??Infinity))throw new TypeError('Invalid supplier meal catalogue row');
    const candidates=[label,text(value?.fullName),text(value?.russianName),...(record?.fields||[])]
      .map(value=>value.trim()).filter(Boolean);
    for(const candidate of candidates){const alias=mealAlias(candidate);if(alias)return alias;}
    return candidates.find(candidate=>!(/^[A-Z]{1,7}\+?$/).test(candidate))||candidates[0]||'';
  }
  function meal(value){return indexedMeal(value,mealLabels());}
  function installMealPlans(payload,provider='tourvisor'){
    if(!['tourvisor','anex'].includes(provider)||!payload||payload.ok!==true||payload.source!=='anytour-search-meal-v1'||payload.provider!==provider||payload.scopeKey!=='global'
      ||typeof payload.available!=='boolean'||!Array.isArray(payload.plans)||payload.plans.length>1000)return false;
    const revision=typeof payload.revision==='string'&&/^[a-f0-9]{64}$/.test(payload.revision)?payload.revision:null;
    if(provider==='anex'&&revision===null)return false;
    const plans=[],ids=new Set(),codes=new Set(),nativeIds=new Set();
    for(const row of payload.plans){
      if(!row||!Number.isSafeInteger(row.id)||row.id<1||ids.has(row.id)||typeof row.code!=='string'||!/^[a-z0-9][a-z0-9-]{0,63}$/.test(row.code)
        ||typeof row.nameRu!=='string'||!row.nameRu.trim()||row.nameRu.length>255||!Array.isArray(row.nativeIds))return false;
      if(provider==='anex'&&(codes.has(row.code)||/[\u0000-\u001f\u007f]/.test(row.nameRu)))return false;
      const native=[];
      for(const raw of row.nativeIds){
        if(typeof raw!=='string'||!raw.trim()||raw.length>128||/[\u0000-\u001f\u007f]/.test(raw)||nativeIds.has(raw))return false;
        nativeIds.add(raw);native.push(raw);
      }
      ids.add(row.id);codes.add(row.code);plans.push(Object.freeze({id:row.id,code:row.code,nameRu:row.nameRu.trim(),nativeIds:Object.freeze(native)}));
    }
    if(provider==='anex'){
      providerMealPlans.set(provider,Object.freeze({available:payload.available,revision,plans:Object.freeze(plans)}));
      return true;
    }
    catalog.mealPlans=plans;
    catalog.mealPlanAvailable=payload.available;
    catalog.mealPlanRevision=revision;
    return true;
  }
  const anexSearchMealCodePolicy=Object.freeze({RO:'no-meals',BB:'breakfast',HB:'half-board',FB:'full-board',AI:'all-inclusive',UAI:'ultra-all-inclusive'});
  function providerMealPlan(value,provider){
    const snapshot=providerMealPlans.get(provider);
    if(provider!=='anex'||!snapshot||typeof value!=='string'||!value||value.length>128||/[\u0000-\u001f\u007f]/.test(value))return null;
    // Native IDs are provider-qualified facts. Russian display aliases and the
    // Tourvisor meal catalogue cannot supply ANEX mapping authority.
    let matches,source;
    if(snapshot.available===true){
      matches=snapshot.plans.filter(plan=>plan.nativeIds.includes(value));source='anytour-search-meal-v1';
    }else{
      // Reviewed source policy for six exact ANEX codes, only while its native
      // mapping schema is unavailable. IDs come from this ANEX catalogue; this
      // is search classification, not an accepted DB/provider or package match.
      // A partial available mapping stays authoritative and never uses this policy.
      if(!snapshot.plans.every(plan=>plan.nativeIds.length===0)||!Object.hasOwn(anexSearchMealCodePolicy,value))return null;
      matches=snapshot.plans.filter(plan=>plan.code===anexSearchMealCodePolicy[value]);source='anex-explicit-meal-code-v1';
    }
    if(matches.length!==1)return null;
    const plan=matches[0],known=catalog.mealPlans.find(row=>row?.id===plan.id);
    if(known&&(known.code!==plan.code||known.nameRu!==plan.nameRu)
      ||catalog.mealPlans.some(row=>row?.code===plan.code&&row.id!==plan.id))return null;
    return Object.freeze({id:plan.id,code:plan.code,nameRu:plan.nameRu,source,revision:snapshot.revision});
  }
  function supplierMealNativeId(value,indexes=mealLabels()){
    const direct=value&&typeof value==='object'?String(value.id??''):'';
    if(/^[1-9][0-9]*$/.test(direct))return direct;
    const candidates=[text(value),text(value?.fullName),text(value?.russianName)].map(v=>v.trim()).filter(Boolean);
    if(!candidates.length)return '';
    const matches=new Set();
    for(const candidate of candidates)for(const id of indexes.nativeIdsByLabel.get(candidate)||[])matches.add(id);
    return matches.size===1?matches.values().next().value:'';
  }
  function mealPlan(t,provider=String(t?.provider||'tourvisor').toLowerCase(),indexes=mealIndexes()){
    const explicit=t&&t.searchMealPlan;
    if(explicit&&Number.isSafeInteger(explicit.id)&&explicit.id>0&&typeof explicit.code==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(explicit.code)
      &&typeof explicit.nameRu==='string'&&explicit.nameRu.trim()&&explicit.nameRu.length<=255){
      const known=indexes.planById.get(explicit.id);
      if(indexes.planFindInvalidAt<(known?.index??Infinity))throw new TypeError('Invalid canonical meal plan row');
      if(!known||known.plan.code===explicit.code&&known.plan.nameRu===explicit.nameRu.trim())return Object.freeze({id:explicit.id,code:explicit.code,nameRu:explicit.nameRu.trim()});
      return null;
    }
    if(provider!=='tourvisor'||catalog.mealPlanAvailable!==true)return null;
    const native=supplierMealNativeId(t?.meal,indexes);if(!native)return null;
    if(indexes.planFilterInvalid)throw new TypeError('Invalid canonical meal plan row');
    const matches=indexes.plansByNative.get(native)||[];
    return matches.length===1?Object.freeze({id:matches[0].id,code:matches[0].code,nameRu:matches[0].nameRu}):null;
  }
  const operatorAliases=Object.freeze({
    ANEX:'ANEX','ANEX TOUR':'ANEX','АНЕКС':'ANEX','АНЕКС ТУР':'ANEX',
    'FUN&SUN':'FUN&SUN','FUN SUN':'FUN&SUN','FUN&SUN (RU)':'FUN&SUN',
    'BIBLIO GLOBUS':'Библио-Глобус','БИБЛИО ГЛОБУС':'Библио-Глобус',
    INTOURIST:'Интурист','ИНТУРИСТ':'Интурист',
    CORAL:'Coral Travel','CORAL TRAVEL':'Coral Travel',
    PEGAS:'Pegas Touristik','PEGAS TOURISTIK':'Pegas Touristik','PEGAS TOURISTIC':'Pegas Touristik',
    SUNMAR:'Sunmar','SUNMAR TOUR':'Sunmar'
  });
  function operator(value){
    const label=text(value).trim();if(!label)return '';
    const key=label.toLocaleUpperCase('ru-RU').replace(/[._-]+/g,' ').replace(/\s*&\s*/g,'&').replace(/\s+/g,' ').trim();
    return operatorAliases[key]||label;
  }
  function assertTourvisorRecalculationSupported(...values){
    if(tourvisorRecalculationUnavailable(...values))
      throw Object.assign(new Error('Актуализация и рейсы Coral Travel и Sunmar через Tourvisor недоступны.'),{code:'tourvisor_operator_unsupported',retryable:false});
  }
  const unsupportedTourvisorOperators=new Set(['CORAL','CORAL TRAVEL','КОРАЛ','КОРАЛ ТРЕВЕЛ','КОРАЛ ТРЭВЕЛ','SUNMAR','SUNMAR TOUR','САНМАР']);
  function tourvisorRecalculationUnavailable(...values){
    for(const value of values){
      const labels=value&&typeof value==='object'?[value.name,value.russianName]:[value];
      if(labels.some(label=>typeof label==='string'&&unsupportedTourvisorOperators.has(label.trim().toLocaleUpperCase('ru-RU').replace(/[._-]+/g,' ').replace(/\s+/g,' ').trim())))return true;
    }
    return false;
  }
  // The same photo lists arrive on each supplier and LOCAL update. Reuse
  // only canonical HTTPS strings, never a relative path or the gallery itself.
  const verifiedPhotos=new Set();
  const image = value => {
    const raw=typeof value === 'object' && value ? value.url || value.src : value;
    if(verifiedPhotos.has(raw))return raw;
    if(typeof raw!=='string'||!raw.trim())return '';
    try {
      const url=new URL(raw,root.location.href);
      // Old profiles may still carry a resort thumbnail in place of a hotel photo.
      if(url.hostname==='static.tourvisor.ru'&&/^\/hotel_pics\/reg-[0-9]+(?:\/|$)/.test(url.pathname))return '';
      if(url.protocol==='https:'&&url.href===raw&&raw.length<=512&&verifiedPhotos.size<8192)verifiedPhotos.add(raw);
      return ['https:', 'http:'].includes(url.protocol)?url.href:'';
    } catch { return ''; }
  };
  async function destinationCatalog(action,params={},signal,cache='no-store',early=null){
    const query=new URLSearchParams({action});Object.entries(params).forEach(([key,value])=>{if(value!==''&&value!==null&&value!==undefined)query.set(key,String(value));});
    let payload;
    if(early)payload=await early;
    else{
      const response=await fetch(local+'data/search3-destination-read-v1.php?'+query.toString(),{credentials:'same-origin',cache,signal,headers:{Accept:'application/json'}});
      if(response.ok)payload=await response.json().catch(()=>null);
    }
    if(payload?.ok!==true||payload.source!=='anytour-destination-identities-v1'||payload.provider!=='tourvisor'||!Array.isArray(payload.items))throw new Error('Канонический справочник направлений временно недоступен.');
    return payload.items;
  }
  function tourvisorIds(row){
    if(!row||!Array.isArray(row.tourvisorIds)||!row.tourvisorIds.length)throw new Error('Для направления нет подтверждённого соответствия Tourvisor.');
    const ids=[...new Set(row.tourvisorIds.map(String))];
    if(ids.some(id=>!/^[1-9][0-9]*$/.test(id)))throw new Error('Некорректное соответствие направления Tourvisor.');
    return ids.sort((a,b)=>Number(a)-Number(b));
  }
  function countryRow(country){
    const matches=catalog.countries.filter(row=>String(row?.id)===String(country));
    if(matches.length!==1)throw new Error('Выберите страну из канонического справочника.');
    return matches[0];
  }
  function tourvisorCountryId(country){
    const ids=tourvisorIds(countryRow(country));
    if(ids.length!==1)throw new Error('Для страны нет однозначного соответствия Tourvisor.');
    return ids[0];
  }
  async function regions(country) {
    const key=String(country),cache=catalog.regions;
    countryRow(key);
    if(cache[key])return cache[key];
    if(regionRequests.has(key))return regionRequests.get(key);
    const request=destinationCatalog('regions',{countryId:key}).then(rows=>{
      const seen=new Set(),items=[],regionIds=new Set();
      for(const row of rows){
        const id=String(row?.id||''),name=text(row).trim();
        if(row?.kind!=='region'||!/^[1-9][0-9]*$/.test(id)||!name||seen.has(id)||String(row.parentId)!==key)throw new Error('Не удалось проверить канонический справочник курортов.');
        const native=tourvisorIds(row);seen.add(id);regionIds.add(id);
        items.push({id,name,country:key,kind:'region',parentId:key,tourvisorIds:native});
        const children=Array.isArray(row.subregions)?row.subregions:[];
        for(const child of children){
          const childId=String(child?.id||''),childName=text(child).trim(),parentId=String(child?.parentId||'');
          if(child?.kind!=='subregion'||!/^[1-9][0-9]*$/.test(childId)||!childName||seen.has(childId)||parentId!==id)throw new Error('Не удалось проверить канонический справочник подкурортов.');
          const childNative=tourvisorIds(child);seen.add(childId);
          items.push({id:childId,name:childName,country:key,kind:'subregion',parentId:id,tourvisorIds:childNative});
        }
      }
      for(const item of items)if(item.kind==='subregion'&&!regionIds.has(item.parentId))throw new Error('Не удалось проверить иерархию курортов.');
      cache[key]=items;return items;
    }).finally(()=>{if(regionRequests.get(key)===request)regionRequests.delete(key);});
    regionRequests.set(key,request);return request;
  }
  function destinationScope(s,filters) {
    const regionIds=[],subregionIds=[],selected=filters.resorts||[],byName=new Map();
    if(selected.length)(catalog.regions[String(s.country)]||[]).forEach(row=>{
      const name=row.name;byName.set(name,byName.has(name)?null:row);
    });
    for(const name of selected){
      const row=name===name&&byName.get(name);
      if(!row)throw new Error('Выберите курорт из канонического справочника.');
      const target=row.kind==='region'?regionIds:row.kind==='subregion'?subregionIds:null;
      if(!target)throw new Error('Некорректный тип направления.');
      target.push(...tourvisorIds(row));
    }
    const unique=ids=>[...new Set(ids)].sort((a,b)=>Number(a)-Number(b));
    return {regionIds:unique(regionIds),subregionIds:unique(subregionIds)};
  }
  function supplierScope(filters = {}, hotelIds = []) {
    const selectedMeal=filters.meals?.length===1?String(filters.meals[0]||'').trim():'';
    const indexes=selectedMeal&&planIndexes();
    if(selectedMeal&&indexes.planFilterInvalid)throw new TypeError('Invalid canonical meal plan row');
    const selectedPlans=selectedMeal?indexes.plansByName.get(selectedMeal)||[]:[];
    if(selectedMeal&&selectedPlans.length!==1)throw new Error('Выберите питание из канонического справочника.');
    const chosenMealIds=selectedPlans.length?[...selectedPlans[0].nativeIds]:[];
    const stars=(filters.stars||[]).filter(x=>Number.isInteger(x)&&x>=0&&x<=5);
    const resorts=[...new Set((filters.resorts||[]).map(value=>String(value||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
    // Keep the same canonical OR identity at request time and passive inspection;
    // native IDs remain only the supplier request projection, never local IDs.
    const localHotels=[...new Set((filters.hotelIds?.length?filters.hotelIds:[filters.hotelId]).map(Number).filter(id=>Number.isSafeInteger(id)&&id>0))].sort((a,b)=>a-b),supplierHotels=[...new Set((hotelIds||[]).map(String).filter(Boolean))].sort();
    const hotel=localHotels.length?'local:'+localHotels.join(','):supplierHotels.length?'supplier:'+supplierHotels.join(','):'';
    const priceFrom=filters.min>0?String(filters.min):'',hasMax=filters.max!==null&&filters.max!==undefined&&filters.max!=='',priceTo=hasMax?String(filters.max):'';
    return Object.freeze({
      hotel,
      resorts:Object.freeze(resorts),
      // Canonical aliases can map to several supplier meal IDs. Narrow only an
      // unambiguous single ID; Search3 applies the exact canonical predicate
      // after all sources join.
      meal:chosenMealIds.length===1?chosenMealIds[0]:'',
      // The upstream category field cannot express an exact OR-set.
      // Unclassified hotels (local 0) require a broad request, including in an OR selection.
      hotelCategory:stars.length===1&&stars[0]>0?String(stars[0]):'',
      priceFrom,
      priceTo,
      min:priceFrom?Number(priceFrom):0,
      max:priceTo===''?null:Number(priceTo)
    });
  }
  function supplierScopeCovered(previous,next) {
    if(!previous||!next||!Array.isArray(previous.resorts)||!Array.isArray(next.resorts)
      ||!Number.isFinite(previous.min)||!Number.isFinite(next.min)
      ||previous.max!==null&&!Number.isFinite(previous.max)||next.max!==null&&!Number.isFinite(next.max))return false;
    if(previous.hotel){
      const before=/^(local|supplier):(.+)$/.exec(previous.hotel),after=/^(local|supplier):(.+)$/.exec(next.hotel);
      if(!before||!after||before[1]!==after[1]||!after[2].split(',').every(id=>before[2].split(',').includes(id)))return false;
    }
    if(previous.resorts.length&&(!next.resorts.length||!next.resorts.every(value=>previous.resorts.includes(value))))return false;
    if(previous.hotelCategory&&previous.hotelCategory!==next.hotelCategory)return false;
    if(previous.meal&&previous.meal!==next.meal)return false;
    if(next.min<previous.min)return false;
    if(previous.max!==null&&(next.max===null||next.max>previous.max))return false;
    return true;
  }
  function requestPlan(s, hotelIds = [], filters = {}) {
    const departure = catalog.departures.find(x => text(x) === s.origin || String(x.id) === s.origin);
    if (!departure) throw new Error('Выберите город вылета из загруженного списка.');
    const nativeCountryId=tourvisorCountryId(s.country);
    if (!date(s.from) || !date(s.to) || s.from > s.to || (new Date(s.to) - new Date(s.from)) / 86400000 > 21) throw new Error('Выберите диапазон вылета не больше 21 дня.');
    if (!Number.isInteger(s.adults) || s.adults < 1 || s.adults > 6 || !Array.isArray(s.ages) || s.ages.length > 3 || s.ages.some(x => !Number.isInteger(x) || x < 0 || x > 17)) throw new Error('Укажите возраст каждого ребёнка.');
    if (!Number.isInteger(s.minNights) || !Number.isInteger(s.maxNights) || s.minNights < 1 || s.maxNights > 28 || s.maxNights < s.minNights || s.maxNights - s.minNights > 10) throw new Error('Проверьте диапазон ночей.');
    const scope=supplierScope(filters,hotelIds),destination=destinationScope(s,filters);
    const request={departureId:String(departure.id),countryId:nativeCountryId,dateFrom:s.from,dateTo:s.to,nightsFrom:s.minNights,nightsTo:s.maxNights,adults:s.adults,childs:[...s.ages].sort((a,b)=>a-b),meal:scope.meal,hotelCategory:scope.hotelCategory,hotelRating:'',hotelTypes:[],hotelIds:hotelIds.map(String),hotelServices:[],arrivalId:'',regionIds:destination.regionIds,subregionIds:destination.subregionIds,operatorIds:[],priceFrom:scope.priceFrom,priceTo:scope.priceTo,currency:'RUB',onlyCharter:false,onlyDirect:false};
    return {request,scope};
  }
  function params(s, hotelIds = [], filters = {}) {
    return requestPlan(s,hotelIds,filters).request;
  }
  function sameScope(request, response) {
    if (!response || response.scopeVersion !== 1 || Object.keys(response).length !== Object.keys(request).length + 1) return false;
    return Object.keys(request).every(key => {
      const a=request[key], b=response[key];
      if (Array.isArray(a)) return Array.isArray(b) && JSON.stringify(a.map(String).sort()) === JSON.stringify(b.map(String).sort());
      return typeof a === 'boolean' ? a === b : b !== null && String(a) === String(b);
    });
  }
  function providerDestinationScopes(p) {
    const regions=Array.isArray(p?.regionIds)?[...p.regionIds]:[],subregions=Array.isArray(p?.subregionIds)?[...p.subregionIds]:[];
    if(!regions.length||!subregions.length)return [p];
    return [
      {...p,regionIds:regions,subregionIds:[]},
      {...p,regionIds:[],subregionIds:subregions}
    ];
  }
  async function db(p, signal) {
    const response = await fetch(local+'data/search3-local-results-read-v1.php', {method:'POST',credentials:'same-origin',cache:'no-store',signal,headers:{'Content-Type':'application/json','X-Requested-With':'AnyTourSearch3'},body:JSON.stringify({params:p})});
    if (!response.ok) throw new Error('Цены из базы временно недоступны.');
    const payload=await response.json(),data=payload?.data;
    if(payload?.ok!==true||!data)throw new Error('Цены из базы временно недоступны.');
    const parsed=sameScope(p,data.scope)&&root.AnyTourLocalDbProviderV1.parse(data);
    if (!parsed) throw new Error('Ответ базы не соответствует параметрам поездки.');
    return {data,parsed};
  }
  function amenities(h) {
    const services=h.hotelInformation?.services||h.services||{},groups=services?.tags,items=new Map(),labels=new Set();
    if(Array.isArray(groups))for(const group of groups){
      // Saved structured hotel facts only. Promotional/availability badges
      // (group 7) are not amenities and cannot promise a bookable tour.
      if(!group||![1,2,3,5,8].includes(group.id)||!text(group.name).trim()||!Array.isArray(group.items))continue;
      for(const item of group.items){
        if(!item||!Number.isSafeInteger(item.id)||item.id<1||!text(item.name).trim())continue;
        const key=group.id+':'+item.id,label=text(item.name).trim();
        items.set(key,{key,label,group:text(group.name).trim(),groupId:group.id,filterable:true});labels.add(label);
      }
    }
    // Older canonical profiles can retain descriptive service maps keyed by a
    // supplier service id. Keep their exact text visible, but never invent a
    // Tourvisor group identity or turn it into a search/filter contract.
    if(services&&typeof services==='object'&&!Array.isArray(services))for(const [serviceId,value] of Object.entries(services)){
      if(serviceId==='tags'||!(/^[1-9][0-9]*$/).test(serviceId)||typeof value!=='string')continue;
      const label=value.replace(/\s+/g,' ').trim();if(!label||labels.has(label))continue;
      const key='local-service:'+serviceId;
      items.set(key,{key,label,group:'Услуги отеля',groupId:0,filterable:false});labels.add(label);
    }
    return [...items.values()];
  }
  function hotel(h, s, preview=null) {
    const own=Number(h.anytourHotelId||h.id),saved=localContents.get(own),small=preview?.get(own);
    if(small&&(!saved||small.localContentRevision>saved.localContentRevision))h={...h,...small};
    else if(saved)h={...h,...saved};
    const photos=[h.primaryImage,...(Array.isArray(h.images)?h.images:[])].map(image).filter(Boolean);
    const rating=Number(h.rating && typeof h.rating === 'object' ? h.rating.value : h.rating);
    const ratingScale=Number(h.rating && typeof h.rating === 'object' ? h.rating.scale : 5);
    const region=text(h.region).trim(),subRegion=text(h.subRegion).trim();
    return {id:own,legacyIds:(h.canonicalLegacyIds || []).map(String),name:text(h.name),country:String(s.country),region,subRegion,resort:subRegion||region,stars:Number(h.category)||0,rating:rating>0&&rating<=ratingScale?rating*5/ratingScale:null,beach:null,family:null,spa:null,pool:null,amenities:amenities(h),photos:[...new Set(photos)],note:text(h.description),tag:'',raw:h,offers:[]};
  }
  function localStayName(t,h,kind){
    const stay=t?.localStay,part=stay&&stay[kind];
    if(!stay||stay.source!=='anytour-hotel-stay-v2'||!part||part.kind!==kind||part.hotelId!==h.id
      ||!Number.isSafeInteger(part.id)||part.id<1||!Number.isSafeInteger(part.revision)||part.revision<1)return '';
    const name=typeof part.nameRu==='string'&&part.nameRu.length<=255&&!/[\u0000-\u001f\u007f]/.test(part.nameRu)?part.nameRu.trim():'';
    const key=typeof part.localKey==='string'&&part.localKey.length<=128&&!/[\u0000-\u001f\u007f]/.test(part.localKey)?part.localKey.trim():'';
    return name&&key?name:'';
  }
  function stayLabel(o,kind){
    const field=kind==='room'?'room':kind==='meal'?'meal':null;
    if(!field)return '';
    const label=typeof o?.[field]==='string'?o[field]:'';
    // Selected values remain supplier facts for the existing quote/bot guards.
    // Reuse an accepted LOCAL label only for the same unchanged quoted fact.
    if(!o?.tour||String(o.tour.id)!==String(o.raw?.id))return label;
    const key=kind==='room'?'roomType':'meal',before=o.raw?.[key],after=o.tour[key];
    const fact=value=>{
      const fields=[text(value),text(value?.name),text(value?.russianName),text(value?.fullName),text(value?.fullRussianName),text(value?.id)]
        .map(value=>value.replace(/\s+/g,' ').trim());
      return fields.slice(0,5).some(Boolean)?JSON.stringify(fields):null;
    };
    const original=fact(before);
    if(!original||original!==fact(after)||label!==(kind==='room'?text(after):meal(after)))return label;
    return localStayName(o.raw,{id:o.hotelId},kind)||label;
  }
  function projectSearchCopier(s) {
    const clone=()=>structuredClone(s);
    if(s!==context||Object.prototype.toString.call(s)!=='[object Object]'||!Array.isArray(s.ages))return clone;
    const ages=s.ages,keys=Object.keys(ages);
    if(keys.length!==ages.length||!keys.every((key,index)=>key===String(index)&&Number.isInteger(ages[index])))return clone;
    for(const [key,value] of Object.entries(s)){
      if(key!=='ages'&&value!=null&&!['string','number','boolean','bigint'].includes(typeof value))return clone;
    }
    return ()=>({...s,ages:ages.slice()});
  }
  function projectReturnDays() {
    const dates=new Map();
    return (day,nights)=>{
      const key=day+':'+nights;
      const known=dates.get(key);
      if(known!==undefined)return known;
      const result=plus(day,nights);
      if(dates.size<256)dates.set(key,result);
      return result;
    };
  }
  function offer(t, h, s, index, indexes=mealIndexes(), copySearch=()=>structuredClone(s), returnDay=plus) {
    const price=amount(t.price), day=date(t.date), nights=Number(t.nights);
    if(!price || !day || !Number.isInteger(nights) || nights<1) return null;
    const provider=String(t.provider||'tourvisor').toLowerCase(),plan=mealPlan(t,provider,indexes);
    const rawMeal=[text(t.meal),text(t.meal?.fullName),text(t.meal?.russianName)].map(value=>value.trim()).find(Boolean)||'';
    const displayMeal=indexedMeal(t.meal,indexes)||rawMeal,localMeal=localStayName(t,h,'meal'),localRoom=localStayName(t,h,'room');
    return {key:encodeURIComponent(`${provider}:${String(t.id)}`),hotelId:h.id,day,nights,variant:index,total:price,returnDay:returnDay(day,nights),room:localRoom||text(t.roomType)||'Номер уточняется',placement:text(t.placement),adults:s.adults,ages:[...s.ages],origin:s.origin,
      mealPlanId:plan?.id??null,mealPlanCode:plan?.code||'',mealFacet:plan?.nameRu||'',meal:localMeal||plan?.nameRu||displayMeal||'Питание уточняется',mealRaw:rawMeal,
      ...(provider==='tourvisor'&&t.cachedListing!==true&&tourvisorRecalculationUnavailable(t.operator,t.operatorName)?{onlineCheckUnavailable:true}:{}),
      operator:operator(t.operator)||'Туроператор уточняется',flight:t.isCharter===true?'charter':t.isCharter===false?'regular':'unknown',cached:t.cachedListing===true,provider,raw:t,search:copySearch(),fuel:t.fuelCharge??null,flightChoiceId:null};
  }
  function project(list,s) {
    const result=[],indexes=mealIndexes(),copySearch=projectSearchCopier(s),returnDay=projectReturnDays();
    list.forEach(rawHotel=>{
      const h=hotel(rawHotel,s),offers=[];
      (rawHotel.tours||[]).forEach((t,i)=>{const item=offer(t,h,s,i,indexes,copySearch,returnDay);if(item)offers.push(item);});
      h.offers=offers;if(offers.length)result.push(h);
    });
    return result;
  }
  function tourvisorInventory(){
    return {hotels:raw.length,offers:raw.reduce((sum,h)=>sum+(Array.isArray(h?.tours)?h.tours.length:0),0)};
  }
  function canonicalUnion(){
    if(!owner||!context)return {hotels:0,offers:0,hotelsByProvider:{},offersByProvider:{},providerSets:{}};
    const hotelsByProvider={},offersByProvider={},providerSets={},returnDay=projectReturnDays();
    let hotels=0,offers=0;
    owner.read(raw,{}).forEach(hotel=>{
      const providers=new Set(),start=offers;
      (hotel.tours||[]).forEach(tour=>{
        const price=amount(tour.price),day=date(tour.date),nights=Number(tour.nights);
        if(!price || !day || !Number.isInteger(nights) || nights<1)return;
        const provider=String(tour.provider||'tourvisor').toLowerCase();
        // The summary keeps the key and date validation of published offers.
        encodeURIComponent(`${provider}:${String(tour.id)}`);
        returnDay(day,nights);
        offers++;
        offersByProvider[provider]=(offersByProvider[provider]||0)+1;
        if(provider)providers.add(provider);
      });
      if(offers===start)return;
      hotels++;
      if(!providers.size)return;
      const ordered=[...providers].sort(),set=ordered.join('+');
      providerSets[set]=(providerSets[set]||0)+1;
      for(const provider of ordered)hotelsByProvider[provider]=(hotelsByProvider[provider]||0)+1;
    });
    return {hotels,offers,hotelsByProvider,offersByProvider,providerSets};
  }
  function publish(recheckedUnion){
    if(!owner||!context||!activeSearch||!current(activeSearch))return;
    const rows=project(owner.read(raw,{}),context),availability=owner.availability?.({counts:true}),event={type:'results',hotels:rows};
    if(availability?.loading)event.hotelProfiles='loading';
    else if(availability?.error||availability?.excluded){
      event.hotelProfiles='unavailable';
      const count=availability.excludedOfferCount;
      if(!availability.error&&Number.isSafeInteger(count)&&count>0)event.excludedOfferCount=count;
    }
    if(recheckedUnion){event.recheckedProfiles=true;event.union=recheckedUnion;}
    notify(event);queueHotelContent(rows);
  }
  function canRecheckMissingHotels(){
    const run=activeSearch;
    return !!(run&&current(run)&&run.searchId&&!run.pending&&!run.expired&&!run.resumeOnly
      &&run.sourceCounts.tourvisor?.status==='complete'
      &&Object.values(run.sourceCounts).every(s=>s.status==='complete'||s.status==='skipped')
      &&owner?.canRecheckMissing?.());
  }
  async function recheckMissingHotels(){
    if(!canRecheckMissingHotels())return {status:'stale'};
    const run=activeSearch,controller=new AbortController();run.profileCheck=controller;
    const before=canonicalUnion(),status=await owner.recheckMissing(controller.signal);
    if(!current(run)||run.pending||controller.signal.aborted||status==='stale')return {status:'stale'};
    if(status==='failed')return {status};
    const remaining=owner.availability({counts:true}).excludedOfferCount||0;
    if(status==='unchanged')return {status,remaining,restored:0};
    const union=canonicalUnion(),restored=Math.max(0,union.offers-before.offers);
    publish(union);
    return {status,remaining,restored,union};
  }
  function current(run){return activeSearch===run&&run.generation===generation;}
  function searchGenerationSeed(){
    // The supplier session is shared across pages; a page-local zero restarts its
    // first-week identity. Random lower30 bits keep the int31 ABI and increment headroom.
    const entropy=new Uint32Array(1);
    if(root.crypto?.getRandomValues)root.crypto.getRandomValues(entropy);
    else entropy[0]=Math.floor(Math.random()*0x100000000);
    return entropy[0]>>>2;
  }
  function stop(){
    verifiedPhotos.clear();
    localContentAttempted.clear();
    // A previous fetch can settle after cancellation. Only this generation owns its two slots.
    localContentQueue.length=localContentWorkers=0;
    for(const controller of localContentControllers)controller.abort();
    localContentControllers.clear();localContentReads.clear();
    clearCalendarWindows();generation=generation<2147483647?generation+1:searchGenerationSeed()+1;clearTimeout(timer);timer=null;
    activeSearch?.profileCheck?.abort();activeSearch?.controller.abort();activeSearch=null;
    activeVerification?.abort();activeVerification=null;andromedaQuoteChoices.clear();andromedaQuoteAttempts.clear();anexCurrentReceipts.clear();anexAdditionalAttempts.clear();anexAdditionalReceipts.clear();anexFlightAttempts.clear();anexFlightReceipts.clear();anexPackageReceipts.clear();anexExpansionAttempts.clear();
    return generation;
  }
  async function searchError(run,error){
    if(!current(run))return;
    if(run.continued&&!(await settleContinuedSources(run)))return;
    // An expired supplier search cannot be continued. A lost response is not
    // evidence that search_continue failed: subsequent recovery only reads it.
    if(error?.status===404||error?.status===410)run.expired=true;
    if(!run.continued){
      run.sourceCounts.tourvisor={status:'error',...tourvisorInventory(),
        ...(error&&run.limitedResults===error?{failure:{stage:'results',code:'response_limit'}}:{})};
      notify({type:'provider',provider:'tourvisor',status:'error'});
      await settleInitialSources(run);if(!current(run))return;
      run.pending=false;run.canContinue=!!run.searchId&&!run.expired;
      notify({type:'complete',partial:true,message:error.message,canContinue:run.canContinue,
        retryRead:run.resumeOnly,continued:false,resultLimitReached:false,sources:structuredClone(run.sourceCounts),union:canonicalUnion()});
      return;
    }
    run.pending=false;if(run.expired)run.canContinue=false;
    notify({type:'error',message:error.message,canContinue:run.canContinue&&!run.expired,retryRead:run.resumeOnly});
  }
  async function digestRef(value){
    const subtle=root.crypto&&root.crypto.subtle,Encoder=root.TextEncoder||globalThis.TextEncoder;
    if(!subtle||typeof subtle.digest!=='function'||typeof Encoder!=='function')throw new Error('Offer identity digest unavailable');
    const bytes=await subtle.digest('SHA-256',new Encoder().encode(value));
    return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  async function directAnexOffer(hotel,tour,run,p,seen,onReject,meals={}){
    if(!tour||typeof tour!=='object'||!tour.price||tour.price.currency!=='RUB'
      ||typeof tour.price.amount!=='string'||!(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/).test(tour.price.amount)
      ||Number(tour.price.amount)<=0)throw anexProjectionError('amount','Invalid ANEX price');
    const day=date(tour.checkin),nights=Number(tour.nights),searchRef=String(tour.search_ref||''),offerRef=String(tour.offer_ref||'');
    if(!day||day<p.dateFrom||day>p.dateTo||!Number.isInteger(nights)||nights<Number(p.nightsFrom)||nights>Number(p.nightsTo)
      ||Number(tour.adults)!==Number(p.adults)||Number(tour.children)!==p.childs.length
      ||!(/^[a-f0-9]{32}$/).test(searchRef)||!(/^anex_online:[a-f0-9]{64}$/).test(offerRef)
      ||tour.selection_enabled!==false||tour.final_price_verified!==false||seen.has(offerRef))throw anexProjectionError('offer_scope','Invalid ANEX offer');
    seen.add(offerRef);
    let infantCharge;
    if(tour.infants!==undefined||tour.infant_charge!==undefined){
      const count=p.childs.filter(age=>age<2).length,charge=tour.infant_charge;
      if(count<1||tour.infants!==count||!charge||charge.status!=='unknown'||charge.amount!==null||charge.included_in_search_price!==null)
        throw anexProjectionError('infant_charge','Invalid ANEX infant charge');
      infantCharge=Object.freeze({status:'unknown',amount:null,includedInSearchPrice:null});
    }
    // A legacy catalogue can arrive between digest batches. Reuse its
    // display indexes only within this page and while the same rows apply.
    if(meals.rows!==catalog.meals){
      meals.rows=catalog.meals;meals.indexes=mealLabels();meals.selected=null;
    }
    const total=Number(tour.price.amount),mealName=indexedMeal(tour.meal,meals.indexes)||'Питание уточняется',plan=providerMealPlan(tour.meal,'anex');
    if(p.priceFrom&&total<Number(p.priceFrom)||p.priceTo&&total>Number(p.priceTo)){onReject?.('amount');return null;}
    const selectedMeals=meals.selected??=(run.filters.meals||[]).map(value=>indexedMeal(value,meals.indexes)).filter(Boolean);
    if(selectedMeals.length&&!selectedMeals.includes(mealName)){onReject?.('selected_meal');return null;}
    const flight=String(tour.flight_type||'').toLowerCase(),offerIdentityDigest=await digestRef(offerRef);
    return {id:offerRef,offerRef,offerIdentityDigest,searchRef,provider:'anex',price:total,date:day,nights,
      meal:{name:mealName},anexSourceMeal:text(tour.meal),roomType:text(tour.room)||'Номер уточняется',placement:'',
      ...(plan?{searchMealPlan:Object.freeze({id:plan.id,code:plan.code,nameRu:plan.nameRu}),searchMealPlanSource:plan.source,searchMealPlanRevision:plan.revision}:{}),
      operator:{name:'ANEX'},isCharter:flight==='charter'?true:flight==='regular'?false:undefined,
      cachedListing:false,selectionEnabled:false,finalPriceVerified:false,anexKind:String(tour.kind||''),
      anexLocalHotelId:hotel.local_id,anexGeneration:Number.isInteger(run?.generation)?run.generation:generation,
      anexSessionCurrent:run?.anexSessionCurrent===true,...(infantCharge?{infantCharge}: {})};
  }
  function directFirstWeekScopes(p){
    const end=plus(p.dateFrom,6)<p.dateTo?plus(p.dateFrom,6):p.dateTo;
    return providerDestinationScopes({...p,dateTo:end});
  }
  function directAnexWindows(p){ return directFirstWeekScopes(p); }
  function rebuildDirectAnex(run){
    const windows=run.anexWindows;
    if(!(windows instanceof Map)||!windows.size)throw new Error('Invalid ANEX window state');
    const order=[...windows.keys()].sort((a,b)=>a-b),seenOffers=new Set(),visibleHotels=new Set(),receivedHotels=new Set();
    let receivedOffers=0,mappedOffers=0,scopeFilteredOffers=0,deduplicatedOffers=0;
    owner.clearOffers('direct-anex');
    for(const index of order){
      const window=windows.get(index);
      receivedOffers+=window.receivedOffers;mappedOffers+=window.mappedOffers;scopeFilteredOffers+=window.scopeFilteredOffers;
      for(const id of window.hotelIds)receivedHotels.add(id);
      for(const entry of window.prepared){
        if(seenOffers.has(entry.tour.offerRef)){deduplicatedOffers++;continue;}
        seenOffers.add(entry.tour.offerRef);visibleHotels.add(entry.legacyHotelId);
        owner.upsertLegacyOffer(entry.legacyHotelId,entry.tour,{source:'direct-anex'});
      }
    }
    owner.refresh();
    const total=run.anexWindowsTotal||order.length,contiguous=order.every((value,index)=>value===index);
    const continuationFailed=[...windows.values()].some(window=>window.continuationFailed===true);
    const incompletePages=[...windows.values()].some(window=>window.continuation&&window.continuation.state!=='exhausted');
    const status=contiguous&&order.length===total&&!continuationFailed&&!incompletePages?'complete':'partial',first=windows.get(order[0]),last=windows.get(order[order.length-1]);
    run.sourceCounts.anex={status,hotels:visibleHotels.size,offers:seenOffers.size,receivedHotels:receivedHotels.size,receivedOffers,
      mappedHotels:receivedHotels.size,mappedOffers,visibleHotels:visibleHotels.size,visibleOffers:seenOffers.size,
      scopeFilteredOffers,deduplicatedOffers,windowsLoaded:order.length,windowsTotal:total,dateFrom:first.dateFrom,dateTo:last.dateTo};
    if(continuationFailed)run.sourceCounts.anex.continuationFailed=true;
    if(!contiguous||order.length!==total)run.sourceCounts.anex.destinationBranchFailed=true;
    return run.sourceCounts.anex;
  }
  function anexPageContinuation(data,page){
    const value=data?.continuation;
    if(!value||typeof value!=='object'||Array.isArray(value)
      ||Object.keys(value).sort().join(',')!=='next_page,pages_read,state'
      ||value.pages_read!==page||!Number.isInteger(page)||page<1||page>12
      ||data.pages_read!==1||data.first_page_only!==(page===1)||page>1&&data.page!==page
      ||!['available','exhausted','blocked','limit'].includes(value.state))return null;
    if(value.state==='available'?(page>=12||value.next_page!==page+1):value.next_page!==null)return null;
    if(value.state==='limit'&&page!==12)return null;
    return Object.freeze({state:value.state,pages_read:page,next_page:value.next_page});
  }
  function anexContinuationAvailable(run){
    return current(run)&&run.anexWindows instanceof Map&&[...run.anexWindows.values()].some(window=>
      window.continuationFailed!==true&&!window.requestedPage&&window.continuation?.state==='available'
      &&window.continuation.pages_read===window.pagesRead&&window.continuation.next_page===window.pagesRead+1
      &&window.pagesRead<12);
  }
  async function applyDirectAnex(run,data,p,index,total,page=1){
    const emptyExcluded=page===1&&Array.isArray(data?.hotels)&&data.hotels.length===0&&Number(data.pages_read)===0&&data.search_ref===undefined;
    if(!data||data.provider!=='anex'||data.generation!==run.generation||!Array.isArray(data.hotels)||data.hotels.length>300
      ||!data.date_range||data.date_range.from!==p.dateFrom||data.date_range.to!==p.dateTo
      ||!Number.isInteger(index)||index<0||!Number.isInteger(total)||total<1||index>=total
      ||!Number.isInteger(page)||page<1||page>12
      ||(!emptyExcluded&&(typeof data.search_ref!=='string'||!(/^[a-f0-9]{32}$/).test(data.search_ref))))throw new Error('Invalid ANEX search response');
    const windows=run.anexWindows||(run.anexWindows=new Map()),previous=windows.get(index);
    const continuation=emptyExcluded?null:anexPageContinuation(data,page);
    if(page===1?!!previous:(!previous||previous.pagesRead!==page-1||previous.searchRef!==data.search_ref
      ||previous.continuation?.next_page!==page||previous.requestedPage!==page||!continuation
      ||data.page!==page||data.pages_read!==1||data.first_page_only!==false||run.anexWindowsTotal!==total))throw new Error('Invalid ANEX page sequence');
    const seenHotels=new Set(),seenOffers=new Set(),meals={};let receivedOffers=0;
    for(const hotel of data.hotels){
      if(!hotel||!Number.isSafeInteger(hotel.local_id)||hotel.local_id<1||seenHotels.has(hotel.local_id)
        ||hotel.catalog?.source!=='tourvisor'||Number(hotel.catalog?.hotel_id)!==hotel.local_id
        ||!Array.isArray(hotel.tours)||hotel.tours.length<1||hotel.tours.length>300)throw new Error('Invalid ANEX hotel');
      seenHotels.add(hotel.local_id);receivedOffers+=hotel.tours.length;
    }
    if(receivedOffers>300)throw new Error('Invalid ANEX result size');
    if(data.hotels.length&&run.anexMeals){await run.anexMeals;if(!current(run))return null;}
    const prepared=data.hotels.length?await prepareDirectPage(run,data.hotels,(hotel,tour)=>{
      if(tour.search_ref!==data.search_ref)throw new Error('Invalid ANEX search identity');
      return directAnexOffer(hotel,tour,run,p,seenOffers,undefined,meals);
    }):[];
    if(!current(run))return null;
    // Existing first-page cap is retained; each explicit page has the same cap.
    const priorOffers=[...windows.values()].reduce((sum,window)=>sum+window.receivedOffers,0);
    const initialOffers=[...windows.values()].reduce((sum,window)=>sum+(window.initialReceivedOffers??window.receivedOffers),0);
    if((page===1&&initialOffers+receivedOffers>1200)||priorOffers+receivedOffers>1200*12
      ||(previous?.receivedOffers||0)+receivedOffers>300*12)throw new Error('Invalid ANEX result size');
    windows.set(index,{prepared:previous?[...previous.prepared,...prepared]:prepared,
      hotelIds:[...new Set([...(previous?.hotelIds||[]),...seenHotels])],
      receivedOffers:(previous?.receivedOffers||0)+receivedOffers,mappedOffers:(previous?.mappedOffers||0)+receivedOffers,
      scopeFilteredOffers:(previous?.scopeFilteredOffers||0)+Math.max(0,receivedOffers-prepared.length),
      initialReceivedOffers:previous?previous.initialReceivedOffers:receivedOffers,
      dateFrom:data.date_range.from,dateTo:data.date_range.to,params:structuredClone(p),searchRef:data.search_ref,
      pagesRead:page,continuation,requestedPage:null,
      // Legacy endpoints without metadata remain usable, but never gain a guessed cursor.
      continuationFailed:data.continuation!==undefined&&!continuation});
    run.anexWindowsTotal=total;
    return rebuildDirectAnex(run);
  }
  async function continueAnexPages(run,url){
    if(!current(run)||!(run.anexWindows instanceof Map))return;
    notify({type:'provider',provider:'anex',status:'loading',continued:true});
    const order=[...run.anexWindows.keys()].sort((a,b)=>a-b);
    for(const index of order){
      if(!current(run))return;
      const window=run.anexWindows.get(index),page=window.continuation?.next_page;
      if(window.continuationFailed===true||window.requestedPage||window.continuation?.state!=='available'
        ||!Number.isInteger(page)||page!==window.pagesRead+1||page>12)continue;
      // Browser-local reservation only. Durable no-replay remains the server's responsibility.
      window.requestedPage=page;
      try{
        const response=await fetch(url,{method:'POST',credentials:'same-origin',cache:'no-store',signal:run.controller.signal,
          headers:{'Content-Type':'application/json','X-Requested-With':'AnyTourSearch3'},
          body:JSON.stringify({action:'continue',generation:run.generation,search_ref:window.searchRef,page})});
        const payload=await response.json().catch(()=>null);
        if(!current(run))return;
        if(!response.ok||payload?.ok!==true)throw anexSearchError(response,payload,'continue');
        await applyDirectAnex(run,payload.data,window.params,index,run.anexWindowsTotal,page);
      }catch(error){
        if(!current(run))return;
        window.continuationFailed=true;
        window.failure=anexSearchFailure(error,'continue');
      }
    }
    if(!current(run))return;
    const result=rebuildDirectAnex(run);
    const failed=order.map(index=>run.anexWindows.get(index).failure).find(Boolean);
    if(failed)result.failure=failed;
    notify({type:'provider',provider:'anex',...result,continued:true});
    clearCalendarWindows();
  }
  async function requestDirectAnex(run,p,url){
    const response=await fetch(url,{method:'POST',credentials:'same-origin',cache:'no-store',signal:run.controller.signal,
      headers:{'Content-Type':'application/json','X-Requested-With':'AnyTourSearch3'},
      body:JSON.stringify({action:'search',generation:run.generation,params:p})});
    const payload=await response.json().catch(()=>null),data=payload&&payload.data;
    if(!current(run))return null;
    if(!response.ok||payload?.ok!==true)throw anexSearchError(response,payload,'search');
    return data;
  }
  async function continueDirectAnex(run,url,windows,startIndex){
    let index=startIndex;
    try{
      while(current(run)&&index<windows.length){
        const data=await requestDirectAnex(run,windows[index],url);if(!data||!current(run))return;
        const result=await applyDirectAnex(run,data,windows[index],index,windows.length);if(!current(run))return;
        notify({type:'provider',provider:'anex',...result});index++;
      }
      if(current(run))clearCalendarWindows();
    }catch(error){
      if(!current(run)||error?.name==='AbortError')return;
      const previous=run.sourceCounts.anex;
      if(previous&&Number.isInteger(previous.windowsLoaded)&&previous.windowsLoaded>0){
        run.sourceCounts.anex={...previous,status:'partial',continuationFailed:true,failure:anexSearchFailure(error,'search')};
        notify({type:'provider',provider:'anex',...run.sourceCounts.anex});
        clearCalendarWindows();
      }
    }
  }
  async function enrichAnex(run,p){
    const url=nativeEndpoint(root.V2_CONFIG&&root.V2_CONFIG.anexApi,'/_preview/search3-anex-candidate/api-anex-search3-preview.php');
    if(!url||!current(run)){run.sourceCounts.anex={status:'skipped',hotels:0,offers:0};return;}
    notify({type:'provider',provider:'anex',status:'loading'});if(!current(run))return;
    const windows=directAnexWindows(p);
    if(windows.length===1){
      try{
        const first=await requestDirectAnex(run,windows[0],url.href);if(!first||!current(run))return;
        const result=await applyDirectAnex(run,first,windows[0],0,1);if(!current(run))return;
        notify({type:'provider',provider:'anex',...result});
      }catch(error){
        if(!current(run)||error?.name==='AbortError')return;
        run.sourceCounts.anex={status:'error',hotels:0,offers:0,failure:anexSearchFailure(error,'search')};
        notify({type:'provider',provider:'anex',...run.sourceCounts.anex});
      }
      return;
    }
    let loaded=0,failed=0,failure=null;
    for(let index=0;current(run)&&index<windows.length;index++){
      try{
        const resultData=await requestDirectAnex(run,windows[index],url.href);if(!resultData||!current(run))return;
        const result=await applyDirectAnex(run,resultData,windows[index],index,windows.length);if(!current(run))return;
        loaded++;notify({type:'provider',provider:'anex',...result});
      }catch(error){
        if(!current(run)||error?.name==='AbortError')return;
        failed++;
        failure??=anexSearchFailure(error,'search');
      }
    }
    if(!current(run))return;
    if(!loaded){
      run.sourceCounts.anex={status:'error',hotels:0,offers:0,failure};
      notify({type:'provider',provider:'anex',...run.sourceCounts.anex});return;
    }
    if(failed){
      const previous=run.sourceCounts.anex||{hotels:0,offers:0};
      run.sourceCounts.anex={...previous,status:'partial',destinationBranchFailed:true,failure};
      notify({type:'provider',provider:'anex',...run.sourceCounts.anex});
    }
    clearCalendarWindows();
  }
  async function directAndromedaOffer(hotel,tour,run,p,seen,data){
    const price=tour&&tour.price,context=tour&&tour.offer_context;
    if(!tour||typeof tour!=='object'||tour.provider!=='andromeda'||!price||price.currency!=='RUB'
      ||typeof price.amount!=='string'||!(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/).test(price.amount)
      ||Number(price.amount)<=0||!context||context.provider!=='andromeda'
      ||context.search_ref!==data.search_ref||context.generation!==run.generation
      ||!Number.isInteger(context.page)||context.page<1||context.page>1000||context.page!==data.page
      ||context.offer_ref!==tour.offer_ref||tour.selection_enabled!==false)throw new Error('Invalid Andromeda offer');
    const day=date(tour.checkin),nights=Number(tour.nights),offerRef=String(tour.offer_ref||'');
    if(!day||!Number.isInteger(nights)||nights<1||!(/^offer_[a-f0-9]{64}$/).test(offerRef)||seen.has(offerRef))throw new Error('Invalid Andromeda offer');
    if(tour.listing_price_ref!==undefined&&(!(/^listing_[a-f0-9]{64}$/).test(String(tour.listing_price_ref))))throw new Error('Invalid Andromeda listing price reference');
    seen.add(offerRef);
    if(day<p.dateFrom||day>p.dateTo||nights<Number(p.nightsFrom)||nights>Number(p.nightsTo))return null;
    const total=Number(price.amount),mealName=meal(tour.meal)||'Питание уточняется';
    if(p.priceFrom&&total<Number(p.priceFrom)||p.priceTo&&total>Number(p.priceTo))return null;
    const selectedMeals=(run.filters.meals||[]).map(meal).filter(Boolean);
    if(selectedMeals.length&&!selectedMeals.includes(mealName))return null;
    const flight=String(tour.flight_type||'').toLowerCase(),offerIdentityDigest=await digestRef(offerRef);
    const normalized={id:offerRef,offerRef,offerIdentityDigest,searchRef:data.search_ref,provider:'andromeda',price:total,date:day,nights,
      meal:{name:mealName},roomType:text(tour.room)||'Номер уточняется',placement:text(tour.placement),
      operator:tour.operator&&typeof tour.operator==='object'?structuredClone(tour.operator):{name:text(tour.operator)||'Туроператор уточняется'},
      isCharter:flight==='charter'?true:flight==='regular'?false:undefined,cachedListing:false,selectionEnabled:false,bookingEnabled:false,
      finalPriceVerified:false,quoteRequired:true,andromedaLocalHotelId:hotel.local_id,offer_context:structuredClone(context),
      andromedaSearchParams:structuredClone(p)};
    if(tour.listing_price_ref!==undefined)normalized.listing_price_ref=String(tour.listing_price_ref);
    if(tour.base_search_price&&typeof tour.base_search_price==='object')normalized.base_search_price=structuredClone(tour.base_search_price);
    if(tour.search_surcharge&&typeof tour.search_surcharge==='object')normalized.search_surcharge=structuredClone(tour.search_surcharge);
    return normalized;
  }
  async function prepareDirectPage(run,hotels,normalize){
    if(run.meals&&needsOfferMeals(hotels,true))await run.meals;
    const prepared=[],pending=[];
    // Stay within the validated page. Source order also determines duplicate
    // checks and publication order, regardless of when individual digests finish.
    async function prepareOffer(hotel,tour){
      const item=await normalize(hotel,tour);
      return item&&{legacyHotelId:hotel.local_id,tour:item};
    }
    async function finishBatch(){
      for(const entry of await Promise.all(pending))if(entry)prepared.push(entry);
      pending.length=0;
    }
    if(!current(run))return null;
    for(const hotel of hotels){
      for(const tour of hotel.tours){
        pending.push(prepareOffer(hotel,tour));
        if(pending.length===16){
          await finishBatch();
          if(!current(run))return null;
        }
      }
    }
    if(pending.length)await finishBatch();
    return prepared;
  }
  function andromedaBranch(run,index,total,p){
    if(!Number.isInteger(index)||index<0||!Number.isInteger(total)||total<1||index>=total)throw new Error('Invalid Andromeda destination branch');
    const branches=run.andromedaBranches||(run.andromedaBranches=new Map());
    if(run.andromedaBranchesTotal!==undefined&&run.andromedaBranchesTotal!==total)throw new Error('Invalid Andromeda destination branch count');
    run.andromedaBranchesTotal=total;
    let branch=branches.get(index);
    if(!branch){branch={pages:new Map(),searchRef:null,pagesTotal:0,params:p};branches.set(index,branch);}
    return branch;
  }
  function rebuildDirectAndromeda(run){
    const branches=run.andromedaBranches;
    if(!(branches instanceof Map)||!branches.size)throw new Error('Invalid Andromeda branch state');
    const branchOrder=[...branches.keys()].sort((a,b)=>a-b),seenOffers=new Set(),visibleHotels=new Set(),receivedHotels=new Set();
    let projectedOffers=0,receivedOffers=0,mappedOffers=0,scopeFilteredOffers=0,deduplicatedOffers=0,pagesLoaded=0,pagesTotal=0,allComplete=true,first=null;
    owner.clearOffers('direct-andromeda');
    for(const branchIndex of branchOrder){
      const branch=branches.get(branchIndex),pages=branch.pages,order=[...pages.keys()].sort((a,b)=>a-b);
      if(!(pages instanceof Map)||!order.length)throw new Error('Invalid Andromeda page state');
      const branchPagesTotal=branch.pagesTotal||order[order.length-1],contiguous=order.every((page,index)=>page===index+1);
      pagesLoaded+=order.length;pagesTotal+=branchPagesTotal;
      allComplete=allComplete&&contiguous&&order.length===branchPagesTotal;
      for(const pageNumber of order){
        const page=pages.get(pageNumber);if(!first)first=page;
        projectedOffers+=page.projectedOffers;receivedOffers+=page.receivedOffers;mappedOffers+=page.mappedOffers;
        scopeFilteredOffers+=page.scopeFilteredOffers;allComplete=allComplete&&page.status==='complete';
        for(const id of page.hotelIds)receivedHotels.add(id);
        for(const entry of page.prepared){
          if(seenOffers.has(entry.tour.offerRef)){deduplicatedOffers++;continue;}
          seenOffers.add(entry.tour.offerRef);visibleHotels.add(entry.legacyHotelId);
          owner.upsertLegacyOffer(entry.legacyHotelId,entry.tour,{source:'direct-andromeda'});
        }
      }
    }
    owner.refresh();
    const branchesTotal=run.andromedaBranchesTotal||branchOrder.length,contiguousBranches=branchOrder.every((value,index)=>value===index);
    const status=contiguousBranches&&branchOrder.length===branchesTotal&&allComplete?'complete':'partial';
    run.sourceCounts.andromeda={status,hotels:visibleHotels.size,offers:seenOffers.size,
      receivedHotels:receivedHotels.size,mappedHotels:receivedHotels.size,projectedOffers,receivedOffers,mappedOffers,
      visibleHotels:visibleHotels.size,visibleOffers:seenOffers.size,scopeFilteredOffers,deduplicatedOffers,
      branchesLoaded:branchOrder.length,branchesTotal,pagesLoaded,pagesTotal,dateFrom:first.dateFrom,dateTo:first.dateTo};
    return run.sourceCounts.andromeda;
  }
  async function applyDirectAndromeda(run,data,p,branchIndex=0,branchTotal=1){
    if(!data||data.provider!=='andromeda'||data.generation!==run.generation||!Array.isArray(data.hotels)||data.hotels.length>5000
      ||!data.date_range||data.date_range.from!==p.dateFrom||data.date_range.to!==p.dateTo
      ||typeof data.search_ref!=='string'||!(/^[a-f0-9]{64}$/).test(data.search_ref)
      ||!Number.isInteger(data.page)||data.page<1||data.page>1000
      ||!Number.isInteger(data.pages_count)||data.pages_count<data.page||data.pages_count>1000
      ||!['complete','partial'].includes(data.status)||data.selection_enabled!==false||data.first_page_only!==false)throw new Error('Invalid Andromeda search response');
    const branch=andromedaBranch(run,branchIndex,branchTotal,p),pages=branch.pages;
    if(data.page===1){
      if(pages.size||branch.searchRef&&branch.searchRef!==data.search_ref)throw new Error('Invalid Andromeda page sequence');
      branch.searchRef=data.search_ref;
    }else if(branch.searchRef!==data.search_ref||pages.has(data.page)||!pages.has(data.page-1))throw new Error('Invalid Andromeda page sequence');
    const seenHotels=new Set(),seenOffers=new Set();let projectedOffers=0;
    for(const hotel of data.hotels){
      if(!hotel||!Number.isSafeInteger(hotel.local_id)||hotel.local_id<1||hotel.mapping_status!=='resolved'||seenHotels.has(hotel.local_id)
        ||!Array.isArray(hotel.tours)||hotel.tours.length<1)throw new Error('Invalid Andromeda hotel');
      seenHotels.add(hotel.local_id);projectedOffers+=hotel.tours.length;
      if(projectedOffers>15000)throw new Error('Invalid Andromeda result size');
    }
    const prepared=data.hotels.length?await prepareDirectPage(run,data.hotels,(hotel,tour)=>directAndromedaOffer(hotel,tour,run,p,seenOffers,data)):[];
    if(!current(run))return null;
    const branches=run.andromedaBranches;
    const accumulated=[...branches.values()].reduce((sum,item)=>sum+[...item.pages.values()].reduce((inner,page)=>inner+page.projectedOffers,0),0);
    if(accumulated+projectedOffers>15000)throw new Error('Invalid Andromeda result size');
    const allHotels=new Set([...branches.values()].flatMap(item=>[...item.pages.values()].flatMap(page=>page.hotelIds)));
    for(const id of seenHotels)allHotels.add(id);
    if(allHotels.size>5000)throw new Error('Invalid Andromeda result size');
    const receivedOffers=Number.isInteger(data.received_offers)&&data.received_offers>=projectedOffers?data.received_offers:projectedOffers;
    const mappedOffers=Number.isInteger(data.mapped_offers)&&data.mapped_offers>=projectedOffers?data.mapped_offers:projectedOffers;
    pages.set(data.page,{status:data.status,prepared,hotelIds:[...seenHotels],projectedOffers,receivedOffers,mappedOffers,
      scopeFilteredOffers:Math.max(0,projectedOffers-prepared.length),dateFrom:data.date_range.from,dateTo:data.date_range.to});
    branch.pagesTotal=data.pages_count;
    return rebuildDirectAndromeda(run);
  }
  function andromedaSearchFailure(phase,httpStatus,code){
    return Object.assign(new Error('Andromeda search unavailable'),{searchFailure:{phase,httpStatus,code}});
  }
  function reportAndromedaSearchFailure(error,page){
    const fact=error?.searchFailure;
    const phase=['request','response'].includes(fact?.phase)?fact.phase:'projection';
    const httpStatus=Number.isInteger(fact?.httpStatus)&&fact.httpStatus>=100&&fact.httpStatus<=599?fact.httpStatus:0;
    const code=['transport_error','invalid_response','not_found','method_not_allowed','forbidden','invalid_request',
      'supplier_unavailable','monthly_quota_exhausted','search_not_supported'].includes(fact?.code)?fact.code:'invalid_result';
    root.console?.warn?.('[AnyTour search] '+JSON.stringify({provider:'andromeda',action:page===1?'initial':'continue',phase,httpStatus,code}));
  }
  function reportAndromedaSearchPage(run){
    const source=run.sourceCounts.andromeda,detail={provider:'andromeda',action:'page',status:['complete','partial'].includes(source?.status)?source.status:'unknown'};
    for(const key of ['pagesLoaded','receivedOffers','mappedOffers','projectedOffers','visibleOffers']){
      const value=source?.[key];if(Number.isSafeInteger(value)&&value>=0&&value<=10000000)detail[key]=value;
    }
    root.console?.info?.('[AnyTour search] '+JSON.stringify(detail));
  }
  async function requestDirectAndromeda(run,p,url,page){
    let response;
    try{response=await fetch(url,{method:'POST',credentials:'same-origin',cache:'no-store',signal:run.controller.signal,
      headers:{'Content-Type':'application/json','X-Requested-With':'AnyTourSearch3'},
      body:JSON.stringify({generation:run.generation,page,params:p})});
    }catch(error){if(error?.name==='AbortError')throw error;throw andromedaSearchFailure('request',0,'transport_error');}
    const payload=await response.json().catch(()=>null),data=payload&&payload.data;
    if(!current(run))return null;
    if(!response.ok||payload?.ok!==true)throw andromedaSearchFailure('response',response.status,
      ['not_found','method_not_allowed','forbidden','invalid_request','supplier_unavailable','monthly_quota_exhausted','search_not_supported'].includes(payload?.error)?payload.error:'invalid_response');
    if(!data||typeof data!=='object'||Array.isArray(data))throw andromedaSearchFailure('response',response.status,'invalid_response');
    return data;
  }
  function andromedaContinuationAvailable(run){
    const branches=run.andromedaBranches;
    if(!(branches instanceof Map)||!branches.size)return false;
    for(const branch of branches.values()){
      if(!branch||branch.continuationFailed===true||!(branch.pages instanceof Map)||!branch.pages.size
        ||!Number.isInteger(branch.pagesTotal)||branch.pagesTotal<1)continue;
      const order=[...branch.pages.keys()].sort((a,b)=>a-b);
      if(order.every((page,index)=>page===index+1)&&order[order.length-1]<branch.pagesTotal)return true;
    }
    return false;
  }
  function andromedaCoverageFailures(run){
    const branches=run.andromedaBranches;
    if(!(branches instanceof Map)||!branches.size)return {destinationBranchFailed:true,continuationFailed:false,partialPages:false};
    const order=[...branches.keys()].sort((a,b)=>a-b),expected=run.andromedaBranchesTotal;
    const destinationBranchFailed=!Number.isInteger(expected)||expected<1||order.length!==expected||!order.every((value,index)=>value===index);
    const continuationFailed=[...branches.values()].some(branch=>branch.continuationFailed===true);
    const partialPages=[...branches.values()].some(branch=>!(branch.pages instanceof Map)||!branch.pages.size||[...branch.pages.values()].some(page=>page.status!=='complete'));
    return {destinationBranchFailed,continuationFailed,partialPages};
  }
  function andromedaProviderStatus(run,failed=false){
    const coverage=andromedaCoverageFailures(run);
    if(failed||coverage.destinationBranchFailed||coverage.continuationFailed||coverage.partialPages)return 'partial';
    return andromedaContinuationAvailable(run)?'ready':'complete';
  }
  async function continueDirectAndromeda(run,url){
    const branches=run.andromedaBranches;
    if(!(branches instanceof Map)||!branches.size||!current(run))return {loaded:0,failed:0,canContinue:false};
    const branchOrder=[...branches.keys()].sort((a,b)=>a-b);
    let loaded=0,failed=0;
    notify({type:'provider',provider:'andromeda',status:'loading',continued:true});
    for(const branchIndex of branchOrder){
      if(!current(run))return {loaded,failed,canContinue:false};
      const branch=branches.get(branchIndex);
      if(!branch||branch.continuationFailed===true||!(branch.pages instanceof Map)||!branch.pages.size
        ||!Number.isInteger(branch.pagesTotal)||branch.pagesTotal<1)continue;
      const order=[...branch.pages.keys()].sort((a,b)=>a-b);
      if(!order.every((page,index)=>page===index+1))continue;
      const page=order[order.length-1]+1;
      if(page>branch.pagesTotal)continue;
      try{
        const data=await requestDirectAndromeda(run,branch.params,url,page);if(!data||!current(run))return {loaded,failed,canContinue:false};
        await applyDirectAndromeda(run,data,branch.params,branchIndex,run.andromedaBranchesTotal||branchOrder.length);if(!current(run))return {loaded,failed,canContinue:false};
        reportAndromedaSearchPage(run);
        loaded++;
      }catch(error){
        if(!current(run)||error?.name==='AbortError')return {loaded,failed,canContinue:false};
        reportAndromedaSearchFailure(error,page);
        branch.continuationFailed=true;failed++;
        const previous=run.sourceCounts.andromeda;
        if(previous&&Number.isInteger(previous.pagesLoaded)&&previous.pagesLoaded>0){
          run.sourceCounts.andromeda={...previous,status:'partial',continuationFailed:true};
        }
      }
    }
    if(!current(run))return {loaded,failed,canContinue:false};
    const previous=run.sourceCounts.andromeda||{status:'partial',hotels:0,offers:0};
    run.andromedaCanContinue=andromedaContinuationAvailable(run);
    const coverage=andromedaCoverageFailures(run);
    const failedEver=failed>0||coverage.continuationFailed;
    const providerStatus=andromedaProviderStatus(run,failedEver);
    run.sourceCounts.andromeda={...previous,status:providerStatus==='complete'?'complete':'partial'};
    if(failedEver)run.sourceCounts.andromeda.continuationFailed=true;
    if(coverage.destinationBranchFailed)run.sourceCounts.andromeda.destinationBranchFailed=true;
    notify({type:'provider',provider:'andromeda',...run.sourceCounts.andromeda,status:providerStatus,continued:true});
    clearCalendarWindows();
    return {loaded,failed,canContinue:run.andromedaCanContinue};
  }
  async function enrichAndromeda(run,p){
    const url=nativeEndpoint(root.V2_CONFIG&&root.V2_CONFIG.andromedaApi,'/_preview/search3-anex-candidate/api-andromeda-search3-preview.php');
    if(!url||!current(run)){run.sourceCounts.andromeda={status:'skipped',hotels:0,offers:0};run.andromedaCanContinue=false;return;}
    notify({type:'provider',provider:'andromeda',status:'loading'});if(!current(run))return;
    const scopes=directFirstWeekScopes(p);let loaded=0,failed=0;
    for(let branchIndex=0;current(run)&&branchIndex<scopes.length;branchIndex++){
      const scope=scopes[branchIndex];
      try{
        const data=await requestDirectAndromeda(run,scope,url.href,1);if(!data||!current(run))return;
        await applyDirectAndromeda(run,data,scope,branchIndex,scopes.length);if(!current(run))return;
        reportAndromedaSearchPage(run);
        loaded++;
        // Provider persistence may update calendar/SEO data, but stored offers never re-enter this live union.
        clearCalendarWindows();
      }catch(error){
        if(!current(run)||error?.name==='AbortError')return;
        reportAndromedaSearchFailure(error,1);
        failed++;
        if(scopes.length===1){
          owner.clearOffers('direct-andromeda');owner.refresh();
          run.sourceCounts.andromeda={status:'error',hotels:0,offers:0};run.andromedaCanContinue=false;
          notify({type:'provider',provider:'andromeda',status:'error'});return;
        }
        const failedBranch=run.andromedaBranches?.get(branchIndex);
        if(failedBranch&&failedBranch.pages instanceof Map&&!failedBranch.pages.size)run.andromedaBranches.delete(branchIndex);
      }
    }
    if(!current(run))return;
    if(!loaded){
      owner.clearOffers('direct-andromeda');owner.refresh();
      run.sourceCounts.andromeda={status:'error',hotels:0,offers:0};run.andromedaCanContinue=false;
      notify({type:'provider',provider:'andromeda',status:'error'});return;
    }
    const previous=run.sourceCounts.andromeda||{hotels:0,offers:0};
    run.andromedaCanContinue=andromedaContinuationAvailable(run);
    if(failed){
      run.sourceCounts.andromeda={...previous,status:'partial',destinationBranchFailed:true};
      notify({type:'provider',provider:'andromeda',...run.sourceCounts.andromeda,status:'partial'});
    }else{
      const providerStatus=andromedaProviderStatus(run,false);
      run.sourceCounts.andromeda={...previous,status:providerStatus==='complete'?'complete':'partial'};
      notify({type:'provider',provider:'andromeda',...run.sourceCounts.andromeda,status:providerStatus});
    }
    clearCalendarWindows();
  }
  async function settleInitialSources(run){
    await Promise.allSettled([run.anex,run.andromeda]);
    return current(run);
  }
  async function settleContinuedSources(run){
    await Promise.allSettled([run.andromedaContinuation,run.anexContinuation]);
    if(!current(run))return false;
    run.andromedaContinuation=null;run.anexContinuation=null;
    return true;
  }
  // Terminal bookkeeping is synchronous: polling retains every await/guard.
  function completeTourvisorRun(run,inventory){
    const resultLimitReached=inventory.hotels>=5000,tvBaseline=run.continueBaselineTourvisor,baseline=run.continueBaseline;
    const tvGrew=!run.continued||!tvBaseline||inventory.hotels>tvBaseline.hotels||inventory.offers>tvBaseline.offers;
    const union=canonicalUnion(),after={hotels:union.hotels,offers:union.offers};
    const unionGrew=!run.continued||!baseline||after.hotels>baseline.hotels||after.offers>baseline.offers;
    // Preserve the established Tourvisor continuation receipt. Provider-union
    // growth is used only when Continue has no Tourvisor continuation to report.
    const growthBefore=tvBaseline||baseline,growthAfter=tvBaseline?inventory:after,growthGrew=tvBaseline?tvGrew:unionGrew;
    run.tvCanContinue=!resultLimitReached&&(!run.continued||tvGrew);
    run.andromedaCanContinue=andromedaContinuationAvailable(run);
    run.pending=false;run.resumeOnly=false;run.canContinue=run.tvCanContinue||run.andromedaCanContinue||anexContinuationAvailable(run);
    notify({type:'complete',canContinue:run.canContinue,continued:run.continued,resultLimitReached,
      continuationGrowth:run.continued&&growthBefore?{before:structuredClone(growthBefore),after:structuredClone(growthAfter),grew:growthGrew}:null,
      sources:structuredClone(run.sourceCounts),union});
  }
  async function pollSearch(run){
    if(!current(run))return;
    try{
      const status=await tvNative(run,'search_status',{searchId:run.searchId});if(!current(run))return;
      const progress=Math.max(0,Math.min(100,Number(status.progress)||0));
      const complete=progress>=100||status.status==='complete';notify({type:'progress',progress});if(!current(run))return;
      if(complete||progress>=run.lastProgress+10||Date.now()-run.lastRead>7000){
        // The legacy root owner accepts this limit; the private TV owner uses
        // its accepted fixed portion. Neither is a claim of market completeness.
        const rows=await tvNative(run,'search_results',{searchId:run.searchId,limit:complete||run.continued?5000:25});
        if(!current(run))return;
        if(!Array.isArray(rows))throw new Error('Не удалось прочитать предложения.');
        if(run.meals&&needsOfferMeals(rows)){await run.meals;if(!current(run))return;}
        raw=rows;run.lastProgress=progress;run.lastRead=Date.now();publish();if(!current(run))return;
      }
      if(complete){
        const inventory=tourvisorInventory();
        run.sourceCounts.tourvisor={status:'complete',...inventory};
        notify({type:'provider',provider:'tourvisor',...run.sourceCounts.tourvisor});
        clearCalendarWindows();if(!current(run))return;
        if(!run.continued&&!(await settleInitialSources(run)))return;
        if(run.continued&&!(await settleContinuedSources(run)))return;
        completeTourvisorRun(run,inventory);return;
      }
      if(run.deadline&&Date.now()>=run.deadline)throw new Error('Продолжение поиска ещё не завершено. Проверьте результат повторно.');
      timer=setTimeout(()=>pollSearch(run),2500);
    }catch(error){await searchError(run,error);}
  }
  // One synchronous boundary owns validation, invalidation and the new run.
  // Keep callbacks and supplier starts in their respective public entrypoints.
  function prepareSearchRun(s,callback,hotelIds,filters,cached){
    const plan=requestPlan(s,hotelIds,filters),p=plan.request,epoch=stop();
    currentSupplierScope=plan.scope;notify=callback;context=structuredClone(s);searchParams=structuredClone(p);
    raw=[];searchId=0;rt.setSearchId(0);owner?.reset();
    const skipped=()=>({status:'skipped',hotels:0,offers:0});
    const run={generation:epoch,search:structuredClone(s),hotelIds:[...hotelIds],filters:structuredClone(filters),
      controller:new AbortController(),pending:!cached,searchId:0,resumeOnly:true,continued:false,expired:false,canContinue:!cached,
      continueBaseline:null,lastProgress:-10,lastRead:0,deadline:0,
      sourceCounts:cached
        ?{tourvisor:skipped(),anex:skipped(),andromeda:skipped(),database:skipped()}
        :{database:skipped()}};
    if(tvSessionEnabled()&&!cached)run.tv={generation:null,searchRef:null,members:new Map(),requests:new Map()};
    activeSearch=run;
    return {run,params:p};
  }
  async function resumeCached(s, callback, hotelIds=[], filters={}) {
    const {run}=prepareSearchRun(s,callback,hotelIds,filters,true);
    callback({type:'loading',cachedResume:true});if(!current(run))return false;
    notify({type:'complete',cachedResume:true,partial:false,canContinue:false,retryRead:false,resultLimitReached:false,
      sources:structuredClone(run.sourceCounts),union:canonicalUnion()});
    return true;
  }
  async function search(s, callback, hotelIds=[], filters={}) {
    const {run,params:p}=prepareSearchRun(s,callback,hotelIds,filters,false);
    callback({type:'loading'});if(!current(run))return;
    // Both suppliers start without waiting for the offer dictionaries.
    run.meals=requireOfferMeals();
    const token=run.tv&&tvToken();
    run.anexMeals=requireAnexMeals();
    if(token){try{await token;if(!current(run))return;}catch(error){await searchError(run,error);return;}}
    run.andromeda=enrichAndromeda(run,p);
    run.anex=enrichAnex(run,p);
    notify({type:'provider',provider:'tourvisor',status:'loading'});if(!current(run))return;
    try{
      const started=await tvNative(run,'search_start',p);if(!current(run))return;
      searchId=Number(started.searchId);
      if(!Number.isSafeInteger(searchId)||searchId<1)throw new Error('Не удалось запустить поиск.');
      run.searchId=searchId;rt.setSearchId(searchId);
      timer=setTimeout(()=>pollSearch(run),1000);
    }catch(error){await searchError(run,error);}
  }
  // Provider-only continuation deliberately reports union growth, not TV growth.
  function completeProviderRun(run){
    const baseline=run.continueBaseline,union=canonicalUnion(),after={hotels:union.hotels,offers:union.offers};
    const grew=!baseline||after.hotels>baseline.hotels||after.offers>baseline.offers;
    run.andromedaCanContinue=andromedaContinuationAvailable(run);run.pending=false;run.resumeOnly=false;
    run.canContinue=run.andromedaCanContinue||anexContinuationAvailable(run);
    notify({type:'complete',canContinue:run.canContinue,continued:true,resultLimitReached:false,
      continuationGrowth:baseline?{before:structuredClone(baseline),after:structuredClone(after),grew}:null,
      sources:structuredClone(run.sourceCounts),union});
  }
  async function continueSearch(){
    const run=activeSearch;
    if(!run||!current(run)||run.pending||!run.searchId||run.expired||!run.canContinue)return false;
    const tvCan=run.tvCanContinue!==false,andromedaCan=andromedaContinuationAvailable(run),anexCan=anexContinuationAvailable(run);
    if(!tvCan&&!andromedaCan&&!anexCan)return false;
    // Lock before the first await: double clicks never spend a second request.
    run.profileCheck?.abort();run.pending=true;run.continued=true;run.lastProgress=-10;run.lastRead=0;run.deadline=Date.now()+75000;
    const retryRead=run.resumeOnly&&tvCan;
    if(!retryRead){
      const union=canonicalUnion();run.continueBaseline={hotels:union.hotels,offers:union.offers};
      run.continueBaselineTourvisor=tourvisorInventory();
    }
    run.resumeOnly=tvCan;
    notify({type:'loading',continued:true,retryRead});if(!current(run))return false;
    try{
      const andromedaUrl=andromedaCan
        ?nativeEndpoint(root.V2_CONFIG&&root.V2_CONFIG.andromedaApi,'/_preview/search3-anex-candidate/api-andromeda-search3-preview.php')
        :null;
      const anexUrl=anexCan
        ?nativeEndpoint(root.V2_CONFIG&&root.V2_CONFIG.anexApi,'/_preview/search3-anex-candidate/api-anex-search3-preview.php')
        :null;
      if(!retryRead){
        if(andromedaUrl)run.andromedaContinuation=continueDirectAndromeda(run,andromedaUrl.href);
        if(anexUrl)run.anexContinuation=continueAnexPages(run,anexUrl.href);
      }
      if(tvCan){
        if(!retryRead){await tvNative(run,'search_continue',{searchId:run.searchId});if(!current(run))return false;}
        await pollSearch(run);return current(run);
      }
      if(!(await settleContinuedSources(run)))return false;
      if(!current(run))return false;
      completeProviderRun(run);
      return current(run);
    }catch(error){await searchError(run,error);return false;}
  }
  function clearCalendarWindows(){calendarWindows.clear();calendarWindowBytes=0;calendarVersion++;}
  function retainCalendarWindow(key,rows,data,startedAt){
    if(!rows.length)return;
    let until=startedAt+CALENDAR_REUSE_MS,offers=0;
    for(const group of data.hotels)for(const row of group.offers){
      // LOCAL listing expiry is independent of the short supplier quote context.
      const raw=row.expiresAt;
      if(typeof raw!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(raw))return;
      const expires=Date.parse(raw);if(!Number.isFinite(expires))return;
      until=Math.min(until,expires);offers++;
    }
    if(!offers||until<=Date.now())return;
    // Bound retained serialized payload, not the returned inventory or budget.
    const size=2*(JSON.stringify(rows).length+key.length);if(size>CALENDAR_CACHE_BYTES)return;
    const old=calendarWindows.get(key);if(old){calendarWindowBytes-=old.size;calendarWindows.delete(key);}
    while(calendarWindows.size&&(calendarWindows.size>=8||calendarWindowBytes+size>CALENDAR_CACHE_BYTES)){
      const first=calendarWindows.keys().next().value;calendarWindowBytes-=calendarWindows.get(first).size;calendarWindows.delete(first);
    }
    calendarWindows.set(key,{rows:structuredClone(rows),until,startedAt,size});calendarWindowBytes+=size;
  }
  async function calendar(s,from,to,signal,filters={},onWindow) {
    const result=[],version=calendarVersion,queryFilters=structuredClone(filters),search=structuredClone(s);
    for(let start=from;start<=to;start=plus(start,22)) {
      if(signal?.aborted)throw new DOMException('Aborted','AbortError');
      const scope={...search,from:start,to:plus(start,21)<to?plus(start,21):to};
      const request=params(scope,[],queryFilters),key=JSON.stringify([scope,request]),now=Date.now();
      for(const [id,entry]of calendarWindows)if(entry.until<=now||now<entry.startedAt){calendarWindowBytes-=entry.size;calendarWindows.delete(id);}
      const hit=version===calendarVersion?calendarWindows.get(key):null;
      if(hit){
        calendarWindows.delete(key);calendarWindows.set(key,hit);
        const rows=structuredClone(hit.rows);result.push(...rows);
        if(typeof onWindow==='function')onWindow(structuredClone(rows),{from:scope.from,to:scope.to,cached:true});
        continue;
      }
      const meals=requireOfferMeals();
      const {data,parsed}=await db(request,signal);
      const list=parsed.hotels.map(g=>({...g.hotel,anytourHotelId:g.anytourHotelId,canonicalLegacyIds:[...new Set(g.offers.map(o=>o.legacyHotelId))],tours:g.offers.map(o=>o.tour)}));
      if(meals&&needsOfferMeals(list))await meals;
      if(signal?.aborted)throw new DOMException('Aborted','AbortError');
      const rows=project(list,scope);result.push(...rows);
      if(version===calendarVersion)retainCalendarWindow(key,rows,data,now);
      if(version===calendarVersion&&typeof onWindow==='function')onWindow(structuredClone(rows),{from:scope.from,to:scope.to,cached:false});
    }
    return result;
  }
  function observationMealPlans(filters={}) {
    const labels=filters.meals||[];
    if(!Array.isArray(labels)||labels.length>20)return null;
    const ids=[],indexes=labels.length&&planIndexes();
    for(const label of labels){
      if(indexes.planFilterInvalid)throw new TypeError('Invalid canonical meal plan row');
      const matches=indexes.plansByName.get(label)||[];
      if(catalog.mealPlanAvailable!==true||matches.length!==1)return null;
      ids.push(matches[0].id);
    }
    return [...new Set(ids)].sort((a,b)=>a-b);
  }
  function observationScopeSupported(s,filters={}) {
    // Party and canonical region OR are exact first-class observation scopes.
    // The observation reader has no exact subregion dimension yet: suppress it
    // instead of presenting a broader parent-region minimum as exact.
    if(filters.hotelId||filters.hotelIds?.length||filters.q||observationBudget(filters)===null
      ||['stars','operators','flight','amenities'].some(key=>filters[key]?.length)
      ||['rating','beach','family','spa'].some(key=>filters[key]))return false;
    try{if(destinationScope(s,filters).subregionIds.length)return false;}catch{return false;}
    return observationMealPlans(filters)!==null;
  }
  function observationBudget(filters={}) {
    const from=filters.min??0,to=filters.max===undefined||filters.max===null||filters.max===''?null:filters.max;
    const valid=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=9999999999.99&&Math.round(value*100)/100===value;
    if(!valid(from)||to!==null&&(!valid(to)||from>to))return null;
    return {priceFrom:from>0?from:null,priceTo:to};
  }
  async function observedCalendar(s,from,to,signal,filters={}) {
    if(!observationScopeSupported(s,filters))return [];
    const departure=catalog.departures.find(x=>text(x)===s.origin||String(x.id)===s.origin);
    if(!departure)return [];
    let nativeCountryId;try{nativeCountryId=tourvisorCountryId(s.country);}catch{return [];}
    const childAges=[...s.ages].sort((a,b)=>a-b),childSignature=childAges.join(',');
    const destination=destinationScope(s,filters);if(destination.subregionIds.length)return [];
    const selected=[...new Set(destination.regionIds.map(Number))].sort((a,b)=>a-b),mealPlanIds=observationMealPlans(filters),budget=observationBudget(filters);
    const query={departureId:String(departure.id),countryId:nativeCountryId,dateFrom:from,dateTo:to,nightsFrom:String(s.minNights),nightsTo:String(s.maxNights),adults:String(s.adults),childs:childSignature,regionIds:selected.map(String)};
    const response=await fetch(local+'data/search3-local-results-read-v1.php',{
      method:'POST',credentials:'same-origin',cache:'no-store',signal,
      headers:{Accept:'application/json','Content-Type':'application/json','X-Requested-With':'AnyTourSearch3'},
      body:JSON.stringify({action:'price_calendar',departureId:Number(query.departureId),countryId:Number(query.countryId),regionIds:selected,mealPlanIds,...budget,
        dateFrom:from,dateTo:to,nightsFrom:s.minNights,nightsTo:s.maxNights,adults:s.adults,childs:childAges})
    });
    if(!response.ok)throw new Error('Сохранённые цены календаря временно недоступны.');
    const payload=await response.json(),result=payload?.data;
    if(payload?.ok!==true)throw new Error('Сохранённые цены календаря временно недоступны.');
    if(result?.ok!==true||result.source!=='latest-known-exact-segments-from-anytour-first-party-observations'
      ||result.cachedPriceIsFinal!==false||result.currency!=='RUB'||result.adults!==s.adults||result.childrenCount!==childAges.length
      ||!Array.isArray(result.childAges)||result.childAges.length!==childAges.length||result.childAges.some((age,index)=>age!==childAges[index])||result.childAgesSignature!==childSignature
      ||String(result.departureId)!==query.departureId||String(result.countryId)!==query.countryId
      ||(mealPlanIds.length||result.mealPlanIds!==undefined)&&(!Array.isArray(result.mealPlanIds)||JSON.stringify(result.mealPlanIds)!==JSON.stringify(mealPlanIds))
      ||(budget.priceFrom!==null||budget.priceTo!==null||result.priceFrom!==undefined||result.priceTo!==undefined)
        &&(result.priceFrom!==budget.priceFrom||result.priceTo!==budget.priceTo)
      ||!Array.isArray(result.regionIds)||result.regionIds.map(String).join(',')!==query.regionIds.join(',')
      ||String(result.regionId||'')!==(query.regionIds.length===1?query.regionIds[0]:'')||result.dateFrom!==from||result.dateTo!==to
      ||String(result.nightsFrom)!==query.nightsFrom||String(result.nightsTo)!==query.nightsTo||!Array.isArray(result.series))throw new Error('Сохранённые цены не соответствуют параметрам поездки.');
    const points=[],seen=new Set();
    for(const row of result.series){
      if(!row||date(row.date)!==row.date||row.date<from||row.date>to||seen.has(row.date)||typeof row.observed!=='boolean')throw new Error('Некорректные даты сохранённых цен.');
      seen.add(row.date);
      if(row.observed){const price=amount(row.minPrice);if(price===null||budget.priceFrom!==null&&price<budget.priceFrom||budget.priceTo!==null&&price>budget.priceTo)throw new Error('Некорректная сохранённая цена.');points.push({date:row.date,price});}
    }
    return points;
  }
  async function calendarPrices(s,from,to,signal,filters={},onUpdate) {
    const snapshot={hotels:[],observations:[]},show=()=>{if(!signal?.aborted&&typeof onUpdate==='function')onUpdate(structuredClone(snapshot));};
    const settled=await Promise.allSettled([
      calendar(s,from,to,signal,filters,rows=>{snapshot.hotels.push(...rows);show();}),
      observedCalendar(s,from,to,signal,filters).then(rows=>{snapshot.observations=rows;show();})
    ]);
    if(signal?.aborted)throw new DOMException('Aborted','AbortError');
    const failed=settled.filter(row=>row.status==='rejected');
    if(failed.length===settled.length)throw failed[0].reason;
    return {...snapshot,partial:failed.length>0};
  }
  // Local catalogue outages must surface as the existing retry or optional
  // dictionary fallback. Do not retry failed supplier operations here.
  const catalogSignal=()=>root.AbortSignal?.timeout?.(5000);
  async function readLocalDepartures(){
    try{
      const response=await fetch('/data/departures-v1.php',{credentials:'same-origin',signal:catalogSignal()});
      const data=await response.json();
      if(response.ok&&data.ok&&Array.isArray(data.items))return data.items;
    }catch{}
    return null;
  }
  async function loadDepartures(localRows,early){
    let rows=await localRows||catalog.departures;
    // Do not turn a timed-out local boot into another serial API wait.
    if(!rows?.length&&early?.expired)throw new Error('Не удалось загрузить города вылета.');
    if(!Array.isArray(rows)||!rows.length)rows=await rt.api('departures',{departureCountryId:1});
    if(!Array.isArray(rows)||!rows.length)throw new Error('Не удалось загрузить города вылета.');
    catalog.departures=rows;
  }
  async function readMealPlans(provider) {
    try{
      const read=async()=>{
        const response=await fetch(local+'data/search3-local-results-read-v1.php',{
          method:'POST',credentials:'same-origin',cache:'no-store',signal:catalogSignal(),
          headers:{Accept:'application/json','Content-Type':'application/json','X-Requested-With':'AnyTourSearch3'},
          body:JSON.stringify({action:'meal_catalog',provider,scopeKey:'global'})
        });
        return response.ok?response.json():null;
      };
      // The public receiver can confirm only the global Tourvisor mapping.
      // ANEX and unmarked pages always use their own live reader.
      const confirm=provider==='tourvisor'&&root.AnyTourPublicConfigV1?.confirmedPlans;
      const payload=await (confirm?confirm(read):read());
      if(payload?.ok===true&&payload.data)return {ok:true,...payload.data};
    }catch{}
    return null;
  }
  let catalogGeneration=0,catalogBootstrap=null;
  const publicHomeForm=()=>root.AnyTourPublicConfigV1?.valid===true&&root.V2_CONFIG?.search3FormOnly===true
    &&(root.AnyTourPublicConfigV1.entry==='home'||root.AnyTourPublicConfigV1.entry==='search'&&root.location.pathname==='/poisk-turov/');
  async function loadLegacyMeals(owner=null){
    try{
      const rows=await rt.api('meals',{},owner?{timeout:5000}:undefined);
      if((!owner||owner===offerMeals)&&Array.isArray(rows))catalog.meals=rows;
    }catch{}
  }
  // The empty form needs canonical choices only. Start local reads as soon
  // as the adapter is available, even when later deferred scripts are slow.
  const emptyRoute=()=>root.AnyTourPublicConfigV1?.valid===true&&root.V2_CONFIG?.search3PublicEntry==='live'
    &&root.location.pathname===(root.AnyTourPublicConfigV1.entry==='home'&&publicHomeForm()?'/':'/poisk-turov/')&&!root.location.search&&!root.location.hash
    &&!root.history?.state;
  const cleanDocument=root.document?.currentScript?.dataset?.search3Empty==='1'&&emptyRoute();
  let warm=null,offerMeals=null;
  function primeEmptyForm(){
    const start=root.AnyTourSearch3StartV1;
    const early=start?.take?.();
    if(!start)root.AnyTourSearch3StartV1={claimed:true};
    warm=formReads(early,emptyRoute);
  }
  function formReads(early,current){
    const departures=early?.departures??readLocalDepartures();
    const plans=early?early.plans.then(payload=>payload?.ok===true&&payload.data?{ok:true,...payload.data}:null):readMealPlans('tourvisor');
    const countries=departures.then(rows=>{
      const city=rows?.find(row=>text(row)==='Москва')||rows?.[0];
      if(!city||!current())return null;
      const key=String(city.id);
      if(!/^[1-9]\d*$/.test(key))return null;
      // The public endpoint sets a private TTL per city. Only the initial
      // read can reuse it. A retry or a changed origin always bypasses it.
      const response=early?.city===key?early.countries:null;
      const request=destinationCatalog('countries',{departureId:key},response?undefined:catalogSignal(),'default',response);
      request.catch(()=>{}); // init may consume the result after it has settled.
      return {key,request};
    });
    countries.catch(()=>{});
    return {departures,plans,countries,get expired(){return early?.expired===true;}};
  }
  // The offer dictionaries are independent. In particular a slow ANEX
  // crosswalk must not delay the Tourvisor results or a local calendar.
  function requireOfferMeals(){
    const owner=offerMeals;
    if(!owner)return null;
    return owner.legacy??=loadLegacyMeals(owner).finally(()=>{owner.settled=true;});
  }
  // Prefer an unambiguous canonical plan. A label-only TV offer may still
  // need the legacy dictionary for its native ID and the selected filter.
  function needsOfferMeals(hotels,direct=false){
    if(!offerMeals||offerMeals.settled||!hotels.length)return false;
    const indexes=direct?null:mealIndexes();
    return hotels.some(hotel=>hotel.tours?.some(tour=>{
      if(direct)return !mealAlias(text(tour.meal).trim());
      return !mealPlan(tour,undefined,indexes);
    }));
  }
  function requireAnexMeals(){
    const owner=offerMeals;
    if(!owner)return null;
    return owner.anex??=readMealPlans('anex').then(anex=>{
      if(owner===offerMeals&&!installMealPlans(anex,'anex'))providerMealPlans.delete('anex');
    });
  }
  function init(origin='Москва',options={}) {
    const homeForm=publicHomeForm();
    // Older links can name meals by a supplier label absent from the built-in aliases.
    const savedMeals=homeForm?new URLSearchParams(root.location.search).get('meals'):null;
    const defaultCity=origin==='Москва'&&!Object.hasOwn(options,'departureId');
    const empty=cleanDocument&&emptyRoute()&&defaultCity;
    const receive=defaultCity&&options.formHandoff===true&&!homeForm&&!catalogBootstrap&&root.AnyTourPublicConfigV1?.readForm;
    const early=receive?formReads(receive(),()=>true):warm;
    warm=null;
    const delayOffers=!homeForm&&(empty||!!receive);
    const needsLegacy=homeForm?savedMeals?.split('|').some(value=>value.trim()&&!mealAlias(value.trim())):!delayOffers;
    if(!catalogBootstrap){
      const departures=loadDepartures(early?.departures??readLocalDepartures(),early);
      const plans=Promise.all([early?.plans??readMealPlans('tourvisor'),homeForm||delayOffers?null:readMealPlans('anex')]);
      // A failed departure must release the bootstrap even if a plan read hangs.
      const meals=(needsLegacy?departures:Promise.resolve()).then(async()=>{
        if(needsLegacy)await loadLegacyMeals();
        const [tourvisor,anex]=await plans;
        if(!installMealPlans(tourvisor)){catalog.mealPlans=[];catalog.mealPlanAvailable=false;catalog.mealPlanRevision=null;}
        if(!installMealPlans(anex,'anex'))providerMealPlans.delete('anex');
      });
      catalogBootstrap={departures,meals,needsLegacy,early,delayOffers};
    }else if(needsLegacy&&!catalogBootstrap.needsLegacy){
      // A replacement HOME link can require the legacy dictionary. Only add
      // that missing read, reusing departures and the canonical meal plans.
      catalogBootstrap.needsLegacy=true;
      const extra=catalogBootstrap.delayOffers?readMealPlans('anex'):null;
      catalogBootstrap.delayOffers=false;
      catalogBootstrap.meals=Promise.all([catalogBootstrap.meals,catalogBootstrap.departures.then(()=>loadLegacyMeals()),extra])
        .then(([,,anex])=>{if(anex)installMealPlans(anex,'anex');});
    }
    return countries(origin,options);
  }
  const countryRequests=new Map();
  async function countryOptions(origin,run,bootstrap,options) {
    if(bootstrap)await bootstrap.departures;
    if(run!==catalogGeneration)return null;
    let departure;
    if(options&&Object.hasOwn(options,'departureId')){
      const id=String(options.departureId),matches=/^[1-9]\d*$/.test(id)?catalog.departures.filter(row=>String(row.id)===id):[];
      if(matches.length!==1||!text(matches[0])){const error=new Error('Город вылета из ссылки недоступен.');error.code='PUBLIC_DEPARTURE_UNMAPPED';throw error;}
      departure=matches[0];
    }else departure=catalog.departures.find(x=>text(x)===origin)||catalog.departures[0];
    const key=String(departure.id);
    const early=bootstrap?.early?await bootstrap.early.countries:null;
    if(run!==catalogGeneration)return null;
    let request=countryRequests.get(key);
    if(!request){
      const read=early?.key===key?early.request:destinationCatalog('countries',{departureId:departure.id},catalogSignal());
      request=read.finally(()=>countryRequests.delete(key));
      countryRequests.set(key,request);
    }
    return {rows:await request,departure};
  }
  async function countries(origin,options={}) {
    const run=++catalogGeneration,bootstrap=catalogBootstrap;
    // A retry can reuse the global reads even if an earlier origin failed.
    // Settle both before releasing the bootstrap or committing country state.
    const [result,meals]=await Promise.allSettled([countryOptions(origin,run,bootstrap,options),bootstrap?.meals]);
    if(run!==catalogGeneration)return null;
    catalogBootstrap=null;
    if(result.status==='rejected')throw result.reason;
    if(meals.status==='rejected')throw meals.reason;
    const {rows,departure}=result.value;
    if(!rows.length)throw new Error('Для этого города список стран недоступен.');
    const seen=new Set(),items=[];
    for(const row of rows){
      const id=String(row?.id||''),name=text(row).trim();
      if(!/^[1-9][0-9]*$/.test(id)||!name||seen.has(id))throw new Error('Не удалось проверить канонический список стран.');
      const native=tourvisorIds(row);if(native.length!==1)throw new Error('Для страны нет однозначного соответствия Tourvisor.');
      seen.add(id);items.push({id,name,russianName:name,tourvisorIds:native});
    }
    const cachedRegions={};
    if(publicHomeForm()){
      const previousCountries=new Map(catalog.countries.map(row=>[String(row.id),row]));
      for(const row of items){
        const previous=previousCountries.get(row.id),regions=catalog.regions[row.id];
        if(Array.isArray(regions)&&previous?.tourvisorIds?.length===1&&String(previous.tourvisorIds[0])===row.tourvisorIds[0])cachedRegions[row.id]=regions;
      }
    }
    if(bootstrap)offerMeals=bootstrap.delayOffers?{}:null;
    catalog.countries=items;catalog.regions=cachedRegions;regionRequests.clear();return {departures:catalog.departures,countries:items,origin:text(departure)};
  }
  async function savedHotels(ids,s){if(!owner)return[];const rows=await Promise.allSettled(ids.slice(0,20).map(id=>owner.readProfile(id)));return rows.filter(r=>r.status==='fulfilled'&&r.value).map(r=>hotel({...r.value,anytourHotelId:r.value.id},s));}
  async function lookupHotels(q,country,signal,onContent){
    if(q.trim().length<2)return[];
    const epoch=generation;
    const read=async url=>{const r=await fetch(url,{signal,credentials:'same-origin',headers:{Accept:'application/json'}});if(!r.ok)throw new Error('Hotel catalogue unavailable');const p=await r.json();if(p?.ok!==true||!Array.isArray(p.items))throw new Error('Invalid hotel catalogue');return p;};
    const nativeCountryId=tourvisorCountryId(country);
    const found=await read('/data/hotel-search-v1.php?'+new URLSearchParams({q:q.trim(),countryId:nativeCountryId,limit:'10'}));
    const ids=[...new Set(found.items.filter(h=>String(h.country?.id)===nativeCountryId&&Number.isSafeInteger(Number(h.id))&&Number(h.id)>0).map(h=>String(h.id)))].slice(0,10);
    if(!ids.length)return[];
    const query=new URLSearchParams({catalog:'anytour'});ids.forEach(id=>query.append('legacyHotelIds[]',id));
    const preview=typeof onContent==='function'&&root.document?.querySelector?.('script[data-search3-suggestions="1"]')?new Map():null;
    const p=await read((preview?suggestions:local+'data/hotel-details-read-v1.php')+'?'+query);
    if((p.view==='suggest')!==!!preview)throw new Error('Invalid hotel view');
    if(p.source!=='anytour-canonical-catalog'||p.catalog!=='anytour'||!Array.isArray(p.links)||!Array.isArray(p.requestedLegacyIds)||p.requestedLegacyIds.map(String).join(',')!==ids.join(','))throw new Error('Invalid canonical hotel lookup');
    const rows=p.items.map(raw=>{
      if(raw.catalog!=='anytour'||!Number.isSafeInteger(raw.id)||raw.id<1||typeof raw.name!=='string'||!raw.name.trim())throw new Error('Invalid canonical hotel');
      const legacyIds=p.links.filter(link=>Number(link.anytourHotelId)===raw.id&&ids.includes(String(link.legacyHotelId))).map(link=>String(link.legacyHotelId));
      if(!legacyIds.length)throw new Error('Missing hotel search identity');
      return {...raw,canonicalLegacyIds:legacyIds};
    });
    if(signal?.aborted||epoch!==generation)throw new DOMException('Aborted','AbortError');
    rememberPhotos(p);
    const present=()=>rows.map(raw=>hotel(raw,{country},preview)),initial=present();
    // Optional saved content must not delay verified suggestions or ID restore.
    // Reproject the same canonical rows only for the current lookup/generation.
    Promise.resolve().then(()=>signal?.aborted||epoch!==generation?false:readHotelContent(rows.map(h=>h.id),false,preview))
      .then(changed=>{if(changed&&!signal?.aborted&&epoch===generation&&typeof onContent==='function')onContent(present());})
      .catch(()=>{});
    return initial;
  }
  async function restoreHotel(id,country){
    if(!owner)throw new Error('Hotel catalogue unavailable');
    const request=new AbortController(),timeout=setTimeout(()=>request.abort(),15000);
    try{
      const profile=await owner.readProfile(id);
      if(!profile||request.signal.aborted)throw new Error('Hotel profile unavailable');
      // A saved own ID is not a supplier ID. Recover only a currently verified
      // catalogue link in this country, never a similarly named replacement.
      const rows=await lookupHotels(profile.name,country,request.signal),match=rows.find(h=>h.id===id);
      if(!match)throw new Error('Hotel search identity unavailable');
      return match;
    }finally{clearTimeout(timeout);}
  }
  async function expandAnexGroup(o){
    if(activeVerification?.quoteMutation)throw Object.assign(new Error('Дождитесь текущей проверки тура.'),{code:'quote_operation_pending',retryable:true});
    const rawOffer=o&&o.raw,localHotelId=Number(rawOffer?.anexLocalHotelId),targetRef=String(rawOffer?.offerRef||''),searchRef=String(rawOffer?.searchRef||'');
    if(!o||o.cached||o.provider!=='anex'||rawOffer?.selectionEnabled!==false||rawOffer?.anexKind!=='group_minimum'
      ||rawOffer.anexGeneration!==generation||!Number.isSafeInteger(localHotelId)||localHotelId<1
      ||!(/^anex_online:[a-f0-9]{64}$/).test(targetRef)||!(/^[a-f0-9]{32}$/).test(searchRef)) {
      throw new Error('Выбранное предложение ANEX нельзя конкретизировать.');
    }
    const exact={...structuredClone(o.search),from:o.day,to:o.day,minNights:o.nights,maxNights:o.nights,adults:o.adults,ages:[...o.ages]};
    const filters={};if(o.meal&&!/уточняется/i.test(o.meal))filters.meals=[o.meal];
    // Concretizing one hotel belongs to this search. Stopping it would expire
    // the still-visible SAMO/ANEX offers and discard their no-replay receipts.
    // Expand retains the original first-week/nights window. Native meal labels
    // constrain the returned offers locally, not a new Tourvisor search scope.
    const p=directFirstWeekScopes(params(o.search,[String(localHotelId)]))[0],epoch=generation;
    const url=nativeEndpoint(root.V2_CONFIG&&root.V2_CONFIG.anexApi,'/_preview/search3-anex-candidate/api-anex-search3-preview.php');
    if(!url)throw new Error('ANEX сейчас недоступен.');
    const attemptKey=JSON.stringify([epoch,searchRef,targetRef,localHotelId,exact,filters]),previous=anexExpansionAttempts.get(attemptKey);
    if(previous?.error)throw previous.error;
    if(previous?.pending)return previous.pending;
    activeVerification?.abort();const controller=new AbortController();activeVerification=controller;
    let response=null;
    const request=async body=>{
      response=await fetch(url.href,{method:'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,
        headers:{'Content-Type':'application/json','X-Requested-With':'AnyTourSearch3'},body:JSON.stringify(body)});
      const payload=await response.json().catch(()=>null);
      if(controller.signal.aborted||epoch!==generation)throw new Error('Условия поиска изменились. Выберите тур заново.');
      if(!response.ok||payload?.ok!==true||!payload.data)throw anexSearchError(response,payload,'expand',
        !payload||typeof payload!=='object'||Array.isArray(payload)||response.ok&&payload?.ok!==false?'response':'');
      return payload.data;
    };
    const attempt={error:null,pending:null};anexExpansionAttempts.set(attemptKey,attempt);
    attempt.pending=(async()=>{
    try{
      // The initial search already retained this exact group on the server.
      // A narrowed replacement search would violate its first-week window gate.
      const expanded=await request({action:'expand',generation:epoch,search_ref:searchRef,offer_ref:targetRef,local_hotel_id:localHotelId});
      if(expanded.provider==='anex'&&expanded.generation===epoch&&expanded.search_ref===searchRef&&expanded.offer_ref===targetRef
        &&['expansion_unknown','expired','not_loaded'].includes(expanded.status)&&expanded.retryable===false){
        throw anexSearchError(response,{data:expanded},'expand');
      }
      const envelopeGuard=expanded.provider!=='anex'?'envelope_provider':expanded.generation!==epoch?'envelope_generation'
        :expanded.search_ref!==searchRef?'envelope_search_ref':expanded.offer_ref!==targetRef?'envelope_offer_ref'
        :expanded.status!=='expanded'?'envelope_status':!Array.isArray(expanded.hotels)?'envelope_hotels_type'
        :expanded.hotels.length!==1?'envelope_hotels_count':Number(expanded.hotels[0]?.local_id)!==localHotelId?'envelope_hotel_identity'
        :!Array.isArray(expanded.hotels[0]?.tours)?'envelope_tours_type':!expanded.hotels[0].tours.length?'envelope_tours_empty':'';
      if(envelopeGuard) {
        throw anexProjectionError(envelopeGuard,'ANEX не вернул конкретные варианты выбранного тура.');
      }
      const seen=new Set(),normalized=[],alternatives=[],rejected=new Set();
      // A grouped minimum is not itself a search filter. Preserve other known
      // meals from this same response separately, never as the selected package.
      const selected=rawOffer.searchMealPlan;
      const scope=filters.meals&&selected?.id&&selected.id===o.mealPlanId&&selected.nameRu===o.meal
        &&activeSearch?.generation===epoch?activeSearch.filters:null;
      for(const tour of expanded.hotels[0].tours){
        if(tour?.kind!=='concrete'||tour?.search_ref!==searchRef)throw anexProjectionError('tour_identity','ANEX вернул некорректный конкретный вариант.');
        const plan=scope&&providerMealPlan(tour.meal,'anex');
        const other=plan&&plan.id!==selected.id;
        const item=await directAnexOffer(expanded.hotels[0],tour,{filters:other?{}:filters,generation:epoch,anexSessionCurrent:true},p,seen,guard=>rejected.add(guard));
        if(!item)continue;
        if(scope&&!plan){rejected.add('selected_meal');continue;}
        if(other){
          rejected.add('selected_meal');
          if(item.date===o.day&&item.nights===o.nights&&plan.nameRu!==selected.nameRu
            &&item.searchMealPlanRevision===rawOffer.searchMealPlanRevision)alternatives.push(item);
        }else if(item.date===o.day&&item.nights===o.nights)normalized.push(item);
        else rejected.add('exact_stay');
      }
      if(controller.signal.aborted||epoch!==generation)throw new Error('Условия поиска изменились. Выберите тур заново.');
      if(!normalized.length)throw anexProjectionError(rejected.size===1?[...rejected][0]:'unknown','Конкретные варианты ANEX больше недоступны.');
      const tours=normalized.concat(alternatives);
      const projected=project([{anytourHotelId:o.hotelId,canonicalLegacyIds:[String(localHotelId)],name:'ANEX',tours}],exact)[0]?.offers||[];
      if(projected.length!==tours.length||projected.some((item,index)=>item.provider!=='anex'||item.raw?.anexKind!=='concrete'
        ||Number(item.raw?.anexLocalHotelId)!==localHotelId||item.raw.offerRef!==tours[index].offerRef)) {
        throw anexProjectionError('projected_identity','Не удалось подготовить конкретные варианты ANEX.');
      }
      const offers=projected.slice(0,normalized.length);
      const otherMeals=projected.slice(normalized.length).filter(item=>item.mealPlanId&&item.mealPlanId!==selected.id
        &&(!scope.meals?.length||scope.meals.includes(item.mealFacet))
        &&(!scope.flight?.length||scope.flight.includes(item.flight))
        &&(!scope.operators?.length||scope.operators.includes(item.operator))
        &&item.total>=(scope.min??0)&&(scope.max==null||item.total<=scope.max));
      return Object.freeze({hotelId:o.hotelId,offers:offers.map(item=>structuredClone(item)),otherMeals:otherMeals.map(item=>structuredClone(item))});
    }catch(error){
      if(epoch!==generation)throw error;
      // Switching offers can abort this POST without changing the search. Its
      // unknown outcome still belongs to this offer; only a new generation clears it.
      const failure=controller.signal.aborted?anexSearchError(response,null,'expand','transport')
        :error?.searchFailure?error:anexSearchError(response,null,'expand',response?'projection':'transport',error?.anexClientGuard);
      if(failure.retryable===false)attempt.error=failure;
      throw failure;
    }finally{
      attempt.pending=null;
      if(!attempt.error&&anexExpansionAttempts.get(attemptKey)===attempt)anexExpansionAttempts.delete(attemptKey);
      if(activeVerification===controller)activeVerification=null;
    }
    })();
    return attempt.pending;
  }
  function anexConcreteKey(o){
    const raw=o&&o.raw,localId=Number(raw?.anexLocalHotelId),epoch=Number(raw?.anexGeneration),offerRef=String(raw?.offerRef||''),searchRef=String(raw?.searchRef||'');
    if(!o||o.cached||o.provider!=='anex'||raw?.selectionEnabled!==false||raw?.anexKind!=='concrete'||raw?.anexSessionCurrent!==true
      ||!Number.isSafeInteger(localId)||localId<1||!Number.isInteger(epoch)||epoch!==generation
      ||!(/^anex_online:[a-f0-9]{64}$/).test(offerRef)||!(/^[a-f0-9]{32}$/).test(searchRef))return null;
    return {key:[epoch,searchRef,offerRef,localId].join('|'),localId,epoch,offerRef,searchRef};
  }
  function anexMoneyFact(value,positive=true){
    if(!value||value.currency!=='RUB'||typeof value.amount!=='string'||!(/^(?:0|[1-9][0-9]{0,10})(?:\.[0-9]{1,4})?$/).test(value.amount))return null;
    const parts=value.amount.split('.'),whole=Number(parts[0]),fraction=Number((parts[1]||'').padEnd(4,'0'));
    const units=whole*10000+fraction;
    if(!Number.isSafeInteger(units)||(positive?units<=0:units<0))return null;
    return Object.freeze({amount:value.amount,currency:'RUB',units});
  }
  function normalizeAnexConcrete(value,o){
    const raw=o?.raw,localId=Number(raw?.anexLocalHotelId),epoch=Number(raw?.anexGeneration),offerRef=String(raw?.offerRef||''),searchRef=String(raw?.searchRef||'');
    if(!value||value.provider!=='anex'||value.generation!==epoch||value.search_ref!==searchRef||value.offer_ref!==offerRef
      ||value.status!=='current'||value.selection_state!=='disabled'||!value.offer||value.offer.final_price_verified!==false
      ||value.context?.status!=='current'||value.context?.current_context_verified!==true
      ||value.context?.selection_state!=='disabled'||typeof value.finalPriceReady!=='boolean')return null;
    const ready=value.finalPriceReady;
    let finalPrice=null,additionalPrices=null;
    if(ready){
      const amount=String(value.finalPrice??'');
      if(!(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/).test(amount)||Number(amount)<=0||String(value.price??'')!==amount)return null;
      finalPrice=Object.freeze({amount,currency:'RUB'});
      // The current-offer response can already carry retained APD evidence.
      // Reuse the same validation as an explicit APD read; readiness alone is
      // not authority for a priced application or a final supplier quote.
      additionalPrices=normalizeAnexAdditional(value,o,'current');
      if(!additionalPrices||anexMoneyFact(finalPrice)?.units!==anexMoneyFact(additionalPrices.calculatedTotal)?.units)return null;
    }else if(value.finalPrice!==null&&value.finalPrice!==undefined||value.price!==null&&value.price!==undefined)return null;
    return Object.freeze({state:'current',currentContextVerified:true,finalPriceReady:ready,finalPrice,additionalPrices,
      finalPriceVerified:false,localHotelId:localId,searchRef,offerRef});
  }
  const anexFollowUps=Object.freeze({
    offer:{normalize:normalizeAnexConcrete,
      stale:'Конкретное предложение ANEX устарело. Откройте актуальные варианты.',
      limit:'Лимит проверки ANEX временно исчерпан.',failed:'ANEX не смог проверить выбранное предложение.',
      invalid:'ANEX вернул ответ для другого или устаревшего предложения.'},
    flights:{normalize:normalizeAnexFlights,attempts:anexFlightAttempts,receipts:anexFlightReceipts,
      stale:'Сначала проверьте контекст конкретного предложения ANEX.',
      repeated:'Рейсы уже запрашивались. Неизвестный результат не запрашивается повторно.',
      limit:'Лимит проверки рейсов ANEX временно исчерпан.',failed:'Не удалось получить рейсы ANEX.',
      invalid:'Рейсы выбранного предложения не подтверждены.'},
    additional_prices:{normalize:normalizeAnexAdditional,attempts:anexAdditionalAttempts,receipts:anexAdditionalReceipts,
      stale:'Сначала подтвердите актуальность конкретного предложения ANEX.',
      repeated:'Обязательные доплаты уже запрашивались для этого предложения. Повторите поиск для новой проверки.',
      limit:'Лимит проверки доплат ANEX временно исчерпан.',failed:'ANEX не смог уточнить обязательные доплаты.',
      invalid:'ANEX не вернул применимый расчёт обязательных доплат.'}
  });
  // Fixed same-origin retained-tour API. Independent from supplier verification.
  async function messengerHandoff(action,fields={}){
    const shapes={handoff_token:[],handoff_freeze:['generation','search_ref','offer_ref','local_hotel_id','choice_ref','csrf'],
      handoff_create:['operation_id','csrf'],handoff_status:['operation_id','csrf'],handoff_revoke:['operation_id','csrf']};
    const failures=new WeakSet(),safeCodes=new Set(['invalid_request','forbidden','not_found','handoff_limit','handoff_missing','handoff_stale','handoff_session_changed','signer_unavailable','retained_fact_missing','handoff_unavailable','handoff_unknown','temporarily_unavailable']);
    const safeFields=new Set(['flights.retained_pair','flights.retained_pair_binding','flights.selected_labels','handoff.session','hotel.catalog_labels','offer.retained_identity','price.receiver_bounds','price.retained','quote.complete_exact_pair','quote.observed_deadline','record.checkpoint_changed','record.checkpoint_deadline','record.checkpoint_unknown','record.clock','record.current_retained','record.immutable_terms','record.integrity','record.invalid_retained','record.limit','record.observed_deadline','record.receiver_size','record.server_terms','record.source','search.current_context','selection.pins','stay.hotel_place','stay.meal','stay.operator','stay.placement','stay.retained','stay.room','trip.childAges','trip.countryUiId','trip.departure_nights','trip.origin','trip.party','trip.retained','trip.stayEnd']);
    const denied=(code,stage='request',httpStatus=null,payload=null,actualAction=action)=>{
      const handoffFailure={...(Object.hasOwn(shapes,actualAction)||actualAction==='tv_select'?{action:actualAction}:{}),stage,code};
      if(Number.isInteger(httpStatus)&&httpStatus>=100&&httpStatus<=599)handoffFailure.httpStatus=httpStatus;
      if(code==='retained_fact_missing'&&safeFields.has(payload?.field)&&['INT','SEARCH','anex_session'].includes(payload?.owner)){
        handoffFailure.field=payload.field;handoffFailure.owner=payload.owner;
      }
      const error=Object.assign(new Error('Не удалось подготовить переход в бот.'),{code,handoffFailure:Object.freeze(handoffFailure)});
      failures.add(error);return error;
    };
    const tv=action==='handoff_freeze'&&fields?.provider==='tourvisor';
    const expected=typeof action==='string'&&Object.hasOwn(shapes,action)?[...shapes[action],...(tv?['provider']:[])]:null;
    if(!expected||!fields||typeof fields!=='object'||Array.isArray(fields)
      ||Object.keys(fields).length!==expected.length||expected.some(key=>!Object.hasOwn(fields,key)))throw denied('invalid_request');
    if(action!=='handoff_token'&&!(typeof fields.csrf==='string'&&/^[a-f0-9]{64}$/.test(fields.csrf)))throw denied('invalid_request');
    if(action==='handoff_freeze'){
      if(!Number.isSafeInteger(fields.generation)||fields.generation<1||fields.generation>2147483647
        ||!Number.isSafeInteger(fields.local_hotel_id)||fields.local_hotel_id<1||fields.local_hotel_id>2147483647
        ||typeof fields.search_ref!=='string'||!/^[a-f0-9]{32}$/.test(fields.search_ref)
        ||typeof fields.offer_ref!=='string'||!(tv?tvRef(fields.offer_ref):/^anex_online:[a-f0-9]{64}$/.test(fields.offer_ref))
        ||typeof fields.choice_ref!=='string'||!(tv?tvChoice(fields.choice_ref):/^anex_quote:[a-f0-9]{64}$/.test(fields.choice_ref)))throw denied('invalid_request');
    }else if(action!=='handoff_token'&&(typeof fields.operation_id!=='string'||!/^[a-f0-9]{32}$/.test(fields.operation_id)))throw denied('invalid_request');
    const url=nativeEndpoint(root.V2_CONFIG?.anexApi,'/_preview/search3-anex-candidate/api-anex-search3-preview.php');
    if(!url||url.username||url.password)throw denied('handoff_unavailable');
    if(tv){
      try{await prepareTourvisorHandoff(fields);}
      catch(error){
        const phase=error?.failureFacts?.phase,stage=phase==='response'?'http':phase==='local'||phase==='stale'?'request':phase==='invalid_json'||phase==='response_limit'?'response':'transport';
        const failure=denied(error?.status===410?'handoff_stale':'handoff_unavailable',stage,error?.status,null,'tv_select');
        if(error&&typeof error==='object'){error.handoffFailure=failure.handoffFailure;throw error;}
        throw failure;
      }
    }
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
    try{
      const token=action==='handoff_token',options={method:token?'GET':'POST',credentials:'same-origin',mode:'same-origin',
        cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,headers:{Accept:'application/json'}};
      if(token)url.search=new URLSearchParams({action}).toString();
      else{options.headers['Content-Type']='application/json';options.headers['X-Requested-With']='AnyTourSearch3';options.body=JSON.stringify({action,...fields});}
      const response=await fetch(url.href,options),raw=await response.text();
      if(controller.signal.aborted)throw denied('handoff_unknown','transport');
      if(new TextEncoder().encode(raw).length>32768)throw denied('handoff_unavailable','response',response.status);
      let payload;try{payload=JSON.parse(raw);}catch{throw denied('handoff_unavailable','response',response.status);}
      if(!response.ok||payload?.ok!==true){
        throw denied(safeCodes.has(payload?.error)?payload.error:'handoff_unavailable',response.ok?'response':'http',response.status,payload);
      }
      if(token){
        if(typeof payload.csrf!=='string'||!/^[a-f0-9]{64}$/.test(payload.csrf))throw denied('handoff_unavailable','response',response.status);
        return Object.freeze({ok:true,csrf:payload.csrf});
      }
      if(!payload.data||typeof payload.data!=='object'||Array.isArray(payload.data))throw denied('handoff_unavailable','response',response.status);
      return {ok:true,data:payload.data};
    }catch(error){
      const failure=failures.has(error)?error:denied('handoff_unknown','transport');
      // Reuse the browser-local safe failure channel. No request identity,
      // response text, guessed supplier, storage or new diagnostic endpoint.
      const detail=Object.freeze({scope:'messenger',...failure.handoffFailure});
      try{root.console?.warn?.('[AnyTour quote] '+JSON.stringify(detail));
        if(typeof root.CustomEvent==='function'&&typeof root.dispatchEvent==='function')root.dispatchEvent(new root.CustomEvent('anytour:quote-failure',{detail}));
      }catch{}
      throw failure;
    }finally{clearTimeout(timeout);}
  }
  async function verifyAnexFollowUp(o,action){
    if(activeVerification?.quoteMutation)throw Object.assign(new Error('Дождитесь текущей проверки тура.'),{code:'quote_operation_pending',retryable:true});
    const operation=anexFollowUps[action],identity=anexConcreteKey(o);
    if(!identity||action!=='offer'&&!anexCurrentReceipts.has(identity.key))throw new Error(operation.stale);
    if(operation.receipts?.has(identity.key))return operation.receipts.get(identity.key);
    if(operation.attempts?.has(identity.key))throw new Error(operation.repeated);
    const url=nativeEndpoint(root.V2_CONFIG&&root.V2_CONFIG.anexApi,'/_preview/search3-anex-candidate/api-anex-search3-preview.php');
    if(!url)throw new Error('ANEX сейчас недоступен.');
    operation.attempts?.add(identity.key);
    activeVerification?.abort();const controller=new AbortController();activeVerification=controller;
    const timeout=setTimeout(()=>controller.abort(),30000);
    try{
      const body={action,generation:identity.epoch,search_ref:identity.searchRef,offer_ref:identity.offerRef,local_hotel_id:identity.localId};
      const response=await fetch(url.href,{method:'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,
        headers:{'Content-Type':'application/json','X-Requested-With':'AnyTourSearch3'},body:JSON.stringify(body)});
      const payload=await response.json().catch(()=>null);
      if(controller.signal.aborted||identity.epoch!==generation)throw new Error('Условия поиска изменились. Выберите тур заново.');
      if(!response.ok||payload?.ok!==true||action!=='flights'&&!payload.data)throw new Error(response.status===429?operation.limit:operation.failed);
      const result=operation.normalize(payload.data,o);
      if(!result){
        if(action==='additional_prices'){
          const detail=anexAdditionalDiagnostic(payload.data,identity,response.status);
          if(detail)try{
            root.console?.warn?.('[AnyTour quote] '+JSON.stringify(detail));
            if(typeof root.CustomEvent==='function'&&typeof root.dispatchEvent==='function'){
              root.dispatchEvent(new root.CustomEvent('anytour:quote-failure',{detail}));
            }
          }catch{}
        }
        throw new Error(operation.invalid);
      }
      if(action==='offer'){
        const currentIdentity=anexConcreteKey(o);if(!currentIdentity)throw new Error('Условия поиска изменились. Выберите тур заново.');
        anexCurrentReceipts.add(currentIdentity.key);
      }else if(action!=='additional_prices'||result.state==='additional_prices_unconfirmed')operation.receipts?.set(identity.key,result);
      return result;
    }finally{clearTimeout(timeout);if(activeVerification===controller)activeVerification=null;}
  }
  async function verifyAnexConcrete(o){return verifyAnexFollowUp(o,'offer');}
  function normalizeAnexPackage(value,o,choiceRef,responseDate){
    const identity=anexConcreteKey(o),repricing=quoteRepricing(value?.repricing);
    const browserNow=Date.now(),serverNow=Date.parse(responseDate??'');
    // Compare the server-issued verification time with the same-origin response clock.
    const verifiedThrough=Math.floor((Number.isFinite(serverNow)?serverNow:browserNow)/1000);
    if(!identity||repricing===null||value?.provider!=='anex'||value.generation!==identity.epoch||value.search_ref!==identity.searchRef||value.offer_ref!==identity.offerRef)return null;
    const choice=item=>{
      if(!item||!(/^anex_quote:[a-f0-9]{64}$/).test(item.choice_ref)||!Array.isArray(item.legs)||item.legs.length!==2
        ||item.legs.some(leg=>typeof leg?.label!=='string'||!leg.label.trim()||leg.label.length>6000))throw Error();
      return Object.freeze({choiceRef:item.choice_ref,legs:Object.freeze(item.legs.map(leg=>Object.freeze({label:leg.label}))),current:item.current===true});
    };
    try{
      let choices;
      if(value.choices!==undefined){
        if(!Array.isArray(value.choices)||value.choices.length<1||value.choices.length>40)return null;
        choices=value.choices.map(choice);if(new Set(choices.map(c=>c.choiceRef)).size!==choices.length)return null;
        choices=Object.freeze(choices);
      }
      if(value.status==='quote_choices'&&!choiceRef&&value.final_price_verified===false&&value.selection_state==='disabled'&&choices){
        if(repricing?.enabled===false)return null;
        return Object.freeze({state:'quote_choices',finalPriceVerified:false,choices,...(repricing?{repricing}:{})});
      }
      const price=anexMoneyFact(value.price),selected=choice(value.choice);
      if(value.status!=='quote_verified'||value.final_price_verified!==true||value.selection_state!=='preview_only'
        ||value.price?.basis!=='supplier_gross_package'||!price||selected.choiceRef!==choiceRef
        ||!Number.isInteger(value.verified_at)||!Number.isInteger(value.expires_at)||value.verified_at>value.expires_at
        ||value.expires_at*1000<=browserNow||value.expires_at*1000<=serverNow||repricing?.enabled===false)return null;
      if(repricing&&(!Number.isSafeInteger(value.expires_at)||!Number.isSafeInteger(value.verified_at)||value.verified_at<=0||value.verified_at>verifiedThrough
        ||value.verified_at>=value.expires_at||repricing.used_pairs<1||!choices||!choices.some(item=>item.choiceRef===selected.choiceRef
        &&item.legs.every((leg,index)=>leg.label===selected.legs[index].label))))return null;
      return Object.freeze({state:'quote_verified',finalPriceVerified:true,priceBasis:'supplier_gross_package',finalPrice:Object.freeze({amount:price.amount,currency:'RUB'}),
        choice:selected,verifiedAt:value.verified_at,expiresAt:value.expires_at,...(choices?{choices}:{}),...(repricing?{repricing}:{}),
        ...(repricing&&value.verified_at*1000>browserNow?{verifiedThrough}:{})});
    }catch{return null;}
  }
  function safeQuoteFailureReason(provider,value){
    const codes=provider==='anex'?[
      'QUOTE_IDENTITY_UNCONFIRMED','QUOTE_TRANSPORT_UNCONFIRMED','QUOTE_PRICE_UNCONFIRMED',
      'QUOTE_SUPPLIER_REJECTED','QUOTE_HTTP_ERROR','QUOTE_TRANSPORT_ERROR','QUOTE_INVALID_RESPONSE',
      'QUOTE_CLIENT_UNAVAILABLE','QUOTE_RATE_LIMIT','QUOTE_UNKNOWN'
    ]:provider==='andromeda'?[
      'QUOTE_CONTEXT_MISMATCH','QUOTE_CHECKPOINT_INVALID','QUOTE_CHECKPOINT_CHANGED','QUOTE_CHECKPOINT_FAILED',
      'QUOTE_LOCK_FAILED','QUOTE_NOT_OFFER','FLIGHT_STATE_CHANGED','FLIGHT_STATE_FAILED','FLIGHT_STATE_INVALID',
      'FLIGHT_SELECTION_INVALID','FLIGHT_UID_INVALID','FLIGHT_OPTIONS_INVALID','FLIGHT_REF_INVALID',
      'FLIGHT_REFS_INVALID','FLIGHT_CONTEXT_INVALID','FLIGHT_ALREADY_SELECTED','SELECTED_FLIGHTS_INVALID',
      'FINAL_PRICE_MISSING','CLAIM_SHAPE_INVALID','CLAIM_TOO_LARGE','CLAIM_REQUEST_BUDGET',
      'CLAIM_ACTION_NOT_ALLOWED','PACKAGE_DISABLED','PACKAGE_REPLAY_REFUSED','INVALID_PACKAGE_ID',
      'SELECTION_CONTEXT_MISMATCH','SELECTION_MAPPING_UNAVAILABLE','QUOTE_ATTEMPT_INVALID','QUOTE_RESULT_INVALID',
      'QUOTE_MONEY_INVALID','QUOTE_PRIVATE_STATE','QUOTE_PROVENANCE_INVALID'
    ]:[];
    return typeof value==='string'&&codes.some(code=>value===provider.toUpperCase()+'_'+code)?value:null;
  }
  function safeAnexIdentityMismatches(value){
    if(!value||typeof value!=='object'||Array.isArray(value))return {};
    const fields=['document','checkin','checkout','nights','adults','children','hotel','room','meal','hotel_place','room_id'];
    return Object.fromEntries(Object.entries(value).filter(([key,kind])=>fields.includes(key)&&['missing','mismatch','shape','format'].includes(kind)));
  }
  function anexPackageBinding(o,identity){
    const s=o?.search,raw=o?.raw,c=context;
    const tripValid=value=>value&&typeof value.origin==='string'&&value.origin.trim()&&/^[1-9][0-9]*$/.test(String(value.country))
      &&date(value.from)===value.from&&date(value.to)===value.to&&value.from<=value.to
      &&Number.isInteger(value.minNights)&&value.minNights>0&&Number.isInteger(value.maxNights)&&value.maxNights>=value.minNights
      &&Number.isInteger(value.adults)&&value.adults>0&&Array.isArray(value.ages)&&value.ages.every(age=>Number.isInteger(age)&&age>=0&&age<=17);
    if(!identity||!tripValid(c)||!tripValid(s)||activeSearch?.generation!==identity.epoch||activeSearch.expired
      ||!Number.isSafeInteger(searchId)||searchId<0||activeSearch.searchId!==searchId||!Array.isArray(o.ages)
      ||date(o.day)!==o.day||date(o.returnDay)!==o.returnDay||raw.date!==o.day||raw.nights!==o.nights
      ||!Number.isInteger(o.nights)||o.nights<s.minNights||o.nights>s.maxNights||o.day<s.from||o.day>s.to
      ||s.from<c.from||s.to>c.to||s.minNights<c.minNights||s.maxNights>c.maxNights
      ||o.adults!==c.adults||s.adults!==c.adults||String(o.origin)!==String(c.origin)
      ||String(s.origin)!==String(c.origin)||String(s.country)!==String(c.country)
      ||JSON.stringify(o.ages)!==JSON.stringify(c.ages)||JSON.stringify(s.ages)!==JSON.stringify(c.ages)
      ||!Number.isSafeInteger(o.hotelId)||o.hotelId<1||typeof o.key!=='string')return null;
    const trip=value=>[value.origin,String(value.country),value.from,value.to,value.minNights,value.maxNights,value.adults,value.ages];
    return JSON.stringify([identity.key,searchId,o.key,o.hotelId,o.day,o.returnDay,o.nights,o.adults,o.ages,o.origin,trip(s),trip(c)]);
  }
  function anexPackagePrices(o){
    // Passive reads cannot create a receipt, choose a pair, refresh its deadline or spend a request.
    const identity=anexConcreteKey(o),receipt=identity&&anexPackageReceipts.get(identity.key),binding=anexPackageBinding(o,identity);
    if(!receipt||!binding||receipt.binding!==binding||!anexCurrentReceipts.has(identity.key)
      ||receipt.error||receipt.sealed||receipt.revoked||receipt.pending||receipt.pendingChoice!==null
      ||receipt.repricing?.enabled!==true||!Number.isSafeInteger(receipt.expiresAt)||receipt.expiresAt*1000<=Date.now()
      ||!Array.isArray(receipt.inventory?.choices)||!(receipt.quotes instanceof Map)||receipt.quotes.size>3)return Object.freeze([]);
    const rows=[];
    for(const [choiceRef,result] of receipt.quotes){
      const choice=receipt.inventory.choices.find(item=>item.choiceRef===choiceRef),price=anexMoneyFact(result?.finalPrice);
      if(result?.state!=='quote_verified'||result.finalPriceVerified!==true||!price||!choice||result.choice?.choiceRef!==choiceRef
        ||!Array.isArray(choice.legs)||choice.legs.length!==2||!Array.isArray(result.choice.legs)||result.choice.legs.length!==2
        ||!Number.isSafeInteger(result.verifiedAt)||result.verifiedAt<=0||result.verifiedAt>Math.max(Math.floor(Date.now()/1000),result.verifiedThrough??0)
        ||result.verifiedAt>=result.expiresAt
        ||result.expiresAt!==receipt.expiresAt||result.expiresAt*1000<=Date.now()||result.priceBasis!=='supplier_gross_package'
        ||!Array.isArray(result.choices)||result.choices.length!==receipt.inventory.choices.length
        ||!result.choices.every((item,index)=>item?.choiceRef===receipt.inventory.choices[index]?.choiceRef
          &&Array.isArray(item.legs)&&item.legs.length===2&&item.legs.every((leg,n)=>leg?.label===receipt.inventory.choices[index].legs[n]?.label))
        ||!result.choice.legs.every((leg,n)=>leg.label===choice.legs[n].label))continue;
      rows.push(Object.freeze({choiceRef,finalPrice:Object.freeze({amount:price.amount,currency:'RUB'}),verifiedAt:result.verifiedAt,expiresAt:result.expiresAt}));
    }
    // The existing cached-return path can retain queuedChoice after its waiter
    // has settled. Only a healthy already-verified cached pair proves that no
    // queued mutation remains; leave the queue itself completely unchanged.
    if(receipt.queuedChoice!==null&&!rows.some(row=>row.choiceRef===receipt.queuedChoice))return Object.freeze([]);
    return Object.freeze(rows);
  }
  async function verifyAnexPackage(o,choiceRef=null){
    const identity=anexConcreteKey(o);
    if(!identity||!anexCurrentReceipts.has(identity.key))throw new Error('Предложение ANEX устарело. Откройте актуальные варианты.');
    let receipt=anexPackageReceipts.get(identity.key);
    if(!receipt){receipt={binding:anexPackageBinding(o,identity),result:null,inventory:null,chosen:null,error:null,pending:null,pendingChoice:null,queuedChoice:null,queueRevision:0,quotes:new Map(),repricing:null};anexPackageReceipts.set(identity.key,receipt);}
    if(receipt.error)throw receipt.error;
    if(receipt.repricing?.enabled&&receipt.expiresAt*1000<=Date.now())throw new Error('Срок подтверждённой цены истёк.');
    if(receipt.pending){
      const same=!choiceRef||receipt.pendingChoice===choiceRef;
      if(!same&&(!receipt.repricing?.enabled||!receipt.inventory?.choices.some(c=>c.choiceRef===choiceRef)))
        throw new Error('Расчёт выбранного перелёта уже выполнен.');
      if(choiceRef&&(same?receipt.queuedChoice!==null:receipt.queuedChoice!==choiceRef)){
        receipt.queuedChoice=same?null:choiceRef;receipt.queueRevision++;
      }
      const revision=receipt.queueRevision;
      let result;
      try{result=await receipt.pending;}catch(error){if(same||error.code!=='quote_pair_budget_exhausted')throw error;}
      if(receipt.error)throw receipt.error;
      if(!same&&choiceRef&&revision!==receipt.queueRevision)throw Object.assign(new Error('Выбран другой перелёт.'),{code:'quote_superseded',retryable:true});
      if(!anexConcreteKey(o)||identity.epoch!==generation)throw new Error('Условия поиска изменились. Выберите тур заново.');
      if(same)return result;
      return verifyAnexPackage(o,choiceRef);
    }
    if(!choiceRef&&receipt.result){
      if(receipt.result.state==='quote_verified'&&receipt.result.expiresAt*1000<=Date.now())throw new Error('Срок подтверждённой цены истёк.');
      return receipt.result.repricing?Object.freeze({...receipt.result,repricing:receipt.repricing}):receipt.result;
    }
    if(choiceRef){
      if(!receipt.inventory?.choices.some(c=>c.choiceRef===choiceRef))throw new Error('Выберите перелёт из ответа ANEX.');
      if(!receipt.repricing?.enabled&&receipt.chosen&&receipt.chosen!==choiceRef)throw new Error('Расчёт выбранного перелёта уже выполнен.');
      const cached=receipt.quotes.get(choiceRef);
      if(cached){
        if(cached.expiresAt*1000<=Date.now())throw new Error('Срок подтверждённой цены истёк.');
        return cached.repricing?Object.freeze({...cached,repricing:receipt.repricing}):cached;
      }
      if(receipt.repricing?.enabled&&(receipt.repricing.remaining_pairs===0||receipt.quotes.size>=3))
        throw Object.assign(new Error('Проверены три варианта перелёта. Выберите один из них.'),{code:'quote_pair_budget_exhausted',retryable:true});
    }
    const url=nativeEndpoint(root.V2_CONFIG&&root.V2_CONFIG.anexApi,'/_preview/search3-anex-candidate/api-anex-search3-preview.php');
    if(!url)throw new Error('ANEX сейчас недоступен.');
    // A browser abort cannot cancel a supplier mutation. Do not replace an active operation.
    if(activeVerification)throw Object.assign(new Error('Дождитесь текущей проверки тура.'),{code:'quote_operation_pending',retryable:true});
    if(choiceRef)receipt.chosen=choiceRef;
    const controller=new AbortController();controller.quoteMutation=true;activeVerification=controller;
    const timeout=setTimeout(()=>controller.abort(),65000);receipt.pendingChoice=choiceRef;receipt.queuedChoice=null;
    receipt.pending=(async()=>{
      try{
        const body={action:choiceRef?'quote_calculate':'quote_start',generation:identity.epoch,search_ref:identity.searchRef,
          offer_ref:identity.offerRef,local_hotel_id:identity.localId,...(choiceRef?{choice_ref:choiceRef}:{})};
        const response=await fetch(url.href,{method:'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,
          headers:{'Content-Type':'application/json','X-Requested-With':'AnyTourSearch3'},body:JSON.stringify(body)}).catch(()=>null);
        const payload=response&&await response.json().catch(()=>null);
        // Browser errors can contain technical details. A lost reply leaves the supplier operation unresolved.
        if(identity.epoch!==generation)throw new Error('Проверка прервана. Повторный запрос автоматически не выполняется.');
        if(controller.signal.aborted||!response)throw new Error((controller.signal.aborted
          ?'Время ожидания ответа ANEX истекло.':'Не удалось получить ответ ANEX.')+' Повторный запрос не отправлен.');
        const capability=quoteRepricing(payload?.data?.repricing);
        if(choiceRef&&receipt.repricing?.enabled&&response.ok&&payload?.ok===true
          &&payload.data?.status==='quote_selection_locked'&&payload.data.provider==='anex'
          &&payload.data.generation===identity.epoch&&payload.data.search_ref===identity.searchRef&&payload.data.offer_ref===identity.offerRef
          &&payload.data.final_price_verified===false&&payload.data.selection_state==='disabled'
          &&Array.isArray(payload.data.choices)&&payload.data.choices.length===receipt.inventory.choices.length
          &&payload.data.choices.every((item,index)=>item?.choice_ref===receipt.inventory.choices[index].choiceRef
            &&Array.isArray(item.legs)&&item.legs.length===2&&item.legs.every((leg,n)=>leg?.label===receipt.inventory.choices[index].legs[n].label))
          &&capability?.enabled&&capability.remaining_pairs===0){
          receipt.repricing=capability;
          throw Object.assign(new Error('Проверены три варианта перелёта. Выберите один из них.'),{code:'quote_pair_budget_exhausted',retryable:true});
        }
        const result=response.ok&&payload?.ok===true?normalizeAnexPackage(payload.data,o,choiceRef,response.headers?.get?.('Date')):null;
        const sameInventory=!choiceRef||!result?.repricing||result.choices?.length===receipt.inventory?.choices.length
          &&result.choices.every((item,index)=>item.choiceRef===receipt.inventory.choices[index].choiceRef
            &&item.legs.every((leg,n)=>leg.label===receipt.inventory.choices[index].legs[n].label));
        const sameCapability=!choiceRef||Boolean(receipt.repricing)===Boolean(result?.repricing)
          &&(!result?.repricing||result.repricing.used_pairs>=receipt.repricing.used_pairs
            &&result.repricing.used_pairs>=receipt.quotes.size+1);
        const sameDeadline=!choiceRef||!result?.repricing||receipt.expiresAt===undefined||result.expiresAt===receipt.expiresAt;
        if(!result||!sameInventory||!sameCapability||!sameDeadline){
          const reason=safeQuoteFailureReason('anex',payload?.data?.reason);
          const detail={provider:'anex',action:body.action,code:'quote_unconfirmed',
            httpStatus:Number.isInteger(response.status)?response.status:0,...(reason?{failureReason:reason}:{})};
          const mismatches=reason==='ANEX_QUOTE_IDENTITY_UNCONFIRMED'?safeAnexIdentityMismatches(payload?.data?.identity_mismatches):{};
          if(Object.keys(mismatches).length)detail.identityMismatches=mismatches;
          if(reason&&['start','transports','SetTransport','calcfull'].includes(payload?.data?.failure_stage))detail.failureStage=payload.data.failure_stage;
          const supplierHttpStatus=payload?.data?.supplier_http_status;
          if(reason==='ANEX_QUOTE_HTTP_ERROR'&&Number.isInteger(supplierHttpStatus)&&supplierHttpStatus>=100&&supplierHttpStatus<=599)detail.supplierHttpStatus=supplierHttpStatus;
          const responseStatus=payload?.data?.status;
          detail.responseStatus=['quote_failed','quote_unavailable','quote_expired','quote_unknown','quote_selection_locked',
            'expired','mismatch','not_loaded','identity_unresolved','identity_changed','not_available','quote_choices','quote_verified'].includes(responseStatus)?responseStatus:'unknown';
          root.console?.warn?.('[AnyTour quote] '+JSON.stringify(detail));
          // Only a supplier 502 or 503 for this package can explain a temporary outage.
          const failure=payload?.data;
          if(response.ok&&payload?.ok===true&&[502,503].includes(detail.supplierHttpStatus)&&responseStatus==='quote_failed'
            &&failure.provider==='anex'&&failure.generation===identity.epoch&&failure.search_ref===identity.searchRef
            &&failure.offer_ref===identity.offerRef&&failure.final_price_verified===false&&failure.selection_state==='disabled'
            &&(choiceRef?['SetTransport','calcfull']:['start','transports']).includes(detail.failureStage))
            throw new Error('Расчёт ANEX временно недоступен. Цена и наличие требуют уточнения.');
          throw new Error('ANEX не подтвердил расчёт выбранного тура. Цена и наличие требуют уточнения.');
        }
        receipt.result=result;
        if(result.state==='quote_choices')receipt.inventory=result;
        if(result.repricing)receipt.repricing=result.repricing;
        if(choiceRef){receipt.quotes.set(choiceRef,result);if(result.repricing)receipt.expiresAt=result.expiresAt;}
        return result;
      }catch(error){if(error.code!=='quote_pair_budget_exhausted')receipt.error=error;throw error;}
      finally{clearTimeout(timeout);receipt.pending=null;receipt.pendingChoice=null;if(activeVerification===controller)activeVerification=null;}
    })();
    return receipt.pending;
  }
  function normalizeAnexFlights(value,o){
    const identity=anexConcreteKey(o),inventory=value?.flights;
    if(!identity||value?.provider!=='anex'||value.generation!==identity.epoch||value.search_ref!==identity.searchRef
      ||value.offer_ref!==identity.offerRef||value.status!=='flights'||value.selection_state!=='disabled'
      ||inventory?.provider!=='anex'||inventory.selected!==false||inventory.final_price_verified!==false
      ||inventory.included_in_search_price_verified!==false||typeof inventory.truncated!=='boolean'
      ||!Array.isArray(inventory.routes)||inventory.routes.length>6)return null;
    const label=v=>{if(v===null)return null;if(typeof v!=='string'||v.length>720)throw Error();return v;};
    const list=(v,max)=>{if(!Array.isArray(v)||v.length>max)throw Error();return v;};
    try{
      const routes=inventory.routes.map(route=>Object.freeze({date:label(route.date),from:label(route.from),to:label(route.to),
        options:Object.freeze(list(route.options,60).map(option=>Object.freeze({name:label(option.name),carrier:label(option.carrier),
          transportType:label(option.transport_type),
          departure:Object.freeze({airport:label(option.departure?.airport),airportCode:label(option.departure?.airport_code),time:label(option.departure?.time)}),
          arrival:Object.freeze({airport:label(option.arrival?.airport),airportCode:label(option.arrival?.airport_code),time:label(option.arrival?.time)}),
          classes:Object.freeze(list(option.classes,10).map(item=>{
            if(![null,'Y','N','R','F'].includes(item.availability))throw Error();
            return Object.freeze({name:label(item.name),availability:item.availability,baggage:label(item.baggage),handBaggage:label(item.hand_baggage)});
          }))}))) }));
      return Object.freeze({state:'flights',selected:false,finalPriceVerified:false,includedInSearchPriceVerified:false,
        routes:Object.freeze(routes),truncated:inventory.truncated});
    }catch{return null;}
  }
  async function verifyAnexFlights(o){return verifyAnexFollowUp(o,'flights');}
  function normalizeAnexAdditional(value,o,status='additional_prices'){
    const identity=anexConcreteKey(o),evidence=value&&value.additional_prices;
    if(status==='additional_prices'&&identity&&value?.provider==='anex'&&value.generation===identity.epoch
      &&value.search_ref===identity.searchRef&&value.offer_ref===identity.offerRef&&value.status===status
      &&value.selection_state==='disabled'&&evidence&&typeof evidence==='object'&&!Array.isArray(evidence)
      &&(evidence.source==='anex_b2b_additional_prices_daily'
        ||evidence.source==='anex_b2b_additional_prices_daily_cache'&&evidence.cache_source==='anytour_anex_apd_rates')
      &&evidence.scope==='tour_program_date_nights_currency'&&evidence.offer_specific===false
      &&Array.isArray(evidence.rows)&&evidence.rows.length===0&&evidence.total_count===0&&evidence.truncated===false
      &&evidence.application_state==='unknown'&&evidence.application_reason==='rate_rows_unconfirmed'
      &&evidence.arithmetic_applied===false&&evidence.final_price_verified===false
      &&evidence.currency===null&&evidence.converted_currency===null&&evidence.per_person_or_package==='unknown'
      &&evidence.fuel_equivalence_verified===false&&evidence.included_in_search_price==='unknown'
      &&evidence.search_price===null&&evidence.party_surcharge===null&&evidence.search_plus_additional===null){
      return Object.freeze({state:'additional_prices_unconfirmed',finalPriceVerified:false,arithmeticApplied:false,
        applicationState:'unknown',applicationReason:'rate_rows_unconfirmed',rowCount:0,totalCount:0,truncated:false,
        searchPrice:null,partySurcharge:null,calculatedTotal:null});
    }
    if(!identity||!value||value.provider!=='anex'||value.generation!==identity.epoch||value.search_ref!==identity.searchRef
      ||value.offer_ref!==identity.offerRef||value.status!==status||value.selection_state!=='disabled'
      ||!evidence||evidence.application_state!=='applied'||evidence.arithmetic_applied!==true||evidence.final_price_verified!==false
      ||evidence.included_in_search_price!==false||evidence.converted_currency!=='RUB'
      ||evidence.per_person_or_package!=='per_person_by_party_type')return null;
    const search=anexMoneyFact(evidence.search_price),surcharge=anexMoneyFact(evidence.party_surcharge,false),total=anexMoneyFact(evidence.search_plus_additional);
    if(!search||!surcharge||!total||search.units+surcharge.units!==total.units
      ||evidence.search_price.source!=='direct_anex_search'
      ||evidence.party_surcharge.source!=='anex_b2b_additional_prices_daily'
      ||evidence.search_plus_additional.formula!=='search_price_plus_program_date_party_additional')return null;
    return Object.freeze({state:'additional_prices',finalPriceVerified:false,arithmeticApplied:true,
      applicationState:'applied',...(evidence.application_reason==='applied'?{applicationReason:'applied'}:{}),
      searchPrice:Object.freeze({amount:search.amount,currency:'RUB'}),
      partySurcharge:Object.freeze({amount:surcharge.amount,currency:'RUB'}),
      calculatedTotal:Object.freeze({amount:total.amount,currency:'RUB'})});
  }
  function anexAdditionalDiagnostic(value,identity,httpStatus){
    if(!identity||!value||typeof value!=='object'||Array.isArray(value)||value.provider!=='anex'
      ||value.generation!==identity.epoch||value.search_ref!==identity.searchRef||value.offer_ref!==identity.offerRef
      ||!['additional_prices','additional_prices_unavailable','additional_prices_unknown'].includes(value.status))return null;
    const detail={provider:'anex',action:'additional_prices',code:'quote_unconfirmed',
      ...(Number.isInteger(httpStatus)&&httpStatus>=100&&httpStatus<=599?{httpStatus}:{}),responseStatus:value.status};
    if(value.status==='additional_prices'&&value.additional_prices&&typeof value.additional_prices==='object'
      &&!Array.isArray(value.additional_prices)){
      const applicationState=['applied','unknown'].includes(value.additional_prices.application_state)
        ?value.additional_prices.application_state:null;
      if(applicationState){
        detail.applicationState=applicationState;
        const reason=value.additional_prices.application_reason;
        if(applicationState==='applied'&&reason==='applied'
          ||applicationState==='unknown'&&['rate_rows_unconfirmed','party_unconfirmed','money_unconfirmed','amount_out_of_range'].includes(reason)){
          detail.applicationReason=reason;
        }
      }
    }
    return Object.freeze(detail);
  }
  async function verifyAnexAdditional(o){return verifyAnexFollowUp(o,'additional_prices');}
  function andromedaContext(value,depth=0){
    if(!value||depth>1||value.provider!=='andromeda'||!(/^offer_[a-f0-9]{64}$/).test(String(value.offer_ref||''))
      ||!(/^[a-f0-9]{64}$/).test(String(value.search_ref||''))||!Number.isInteger(value.generation)||value.generation<1
      ||!Number.isInteger(value.page)||value.page<1||value.page>1000)return null;
    const result={provider:'andromeda',search_ref:String(value.search_ref),generation:value.generation,page:value.page,offer_ref:String(value.offer_ref)};
    if(value.hotel_scope!==undefined){
      const scope=value.hotel_scope;
      if(!scope||!Number.isSafeInteger(scope.local_id)||scope.local_id<1||!scope.seed||scope.seed.hotel_scope)return null;
      const seed=andromedaContext(scope.seed,depth+1);if(!seed)return null;
      result.hotel_scope={local_id:scope.local_id,seed};
    }
    return result;
  }
  function andromedaQuoteKey(context){return context?JSON.stringify(context):'';}
  function andromedaQuoteRequest(o,flightSelection=null){
    const rawOffer=o&&o.raw,ctx=andromedaContext(rawOffer?.offer_context),localId=Number(rawOffer?.andromedaLocalHotelId);
    const quoteParams=rawOffer?.andromedaSearchParams&&typeof rawOffer.andromedaSearchParams==='object'&&!Array.isArray(rawOffer.andromedaSearchParams)
      ?rawOffer.andromedaSearchParams:null;
    if(!o||o.cached||o.provider!=='andromeda'||rawOffer?.selectionEnabled!==false||rawOffer?.quoteRequired!==true
      ||!ctx||ctx.generation!==generation||ctx.offer_ref!==String(rawOffer?.offerRef||'')
      ||!Number.isSafeInteger(localId)||localId<1||!quoteParams)return null;
    const {hotel_scope,...identity}=ctx,body={action:flightSelection?'quote_select_flights':'quote',generation:ctx.generation,page:ctx.page,
      params:structuredClone(quoteParams),offer_context:identity};
    if(hotel_scope){if(hotel_scope.local_id!==localId)return null;body.hotel_scope=structuredClone(hotel_scope);}
    const listing=String(rawOffer?.listing_price_ref||'');if((/^listing_[a-f0-9]{64}$/).test(listing))body.listing_price_ref=listing;
    if(flightSelection){
      const keys=Object.keys(flightSelection).sort();
      if(keys.join(',')!=='outbound_ref,provider,return_ref'||flightSelection.provider!=='andromeda'
        ||!(/^flight_[a-f0-9]{32}$/).test(String(flightSelection.outbound_ref||''))
        ||!(/^flight_[a-f0-9]{32}$/).test(String(flightSelection.return_ref||'')))return null;
      const retained=andromedaQuoteChoices.get(andromedaQuoteKey(ctx));
      const outbound=retained?.flights?.find(row=>row.direction==='0'&&row.flightRef===flightSelection.outbound_ref);
      const inbound=retained?.flights?.find(row=>row.direction==='1'&&row.flightRef===flightSelection.return_ref);
      if(!outbound||!inbound||!andromedaQuoteCurrent(retained))return null;
      body.flight_selection=structuredClone(flightSelection);
    }
    return {body,ctx,localId,key:andromedaQuoteKey(ctx)};
  }
  function andromedaPoint(value){
    if(!value||typeof value!=='object')return null;
    const clean={};
    for(const key of ['state','town','port']){
      const item=value[key];if(item!==null&&item!==undefined&&typeof item!=='string')return null;
      clean[key]=typeof item==='string'?item.slice(0,100):null;
    }
    return clean;
  }
  function andromedaTransportMarkup(value){
    if(!value||value.source!=='andromeda_transport_detail'||value.aggregation!=='unknown'
      ||typeof value.amount!=='string'||!(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/).test(value.amount)
      ||typeof value.currency!=='string'||!(/^[A-Z0-9_]{2,8}$/).test(value.currency))return null;
    return Object.freeze({amount:value.amount,currency:value.currency,source:value.source,aggregation:value.aggregation});
  }
  function quoteRepricing(value){
    if(value===undefined)return undefined;
    if(!value||typeof value!=='object'||Array.isArray(value)||typeof value.enabled!=='boolean'||value.max_pairs!==3
      ||!Number.isInteger(value.used_pairs)||value.used_pairs<0||value.used_pairs>3
      ||!Number.isInteger(value.remaining_pairs)||value.remaining_pairs<0||value.remaining_pairs>3
      ||(value.enabled?value.used_pairs+value.remaining_pairs!==3:value.remaining_pairs!==0))return null;
    return Object.freeze({enabled:value.enabled,max_pairs:3,used_pairs:value.used_pairs,remaining_pairs:value.remaining_pairs});
  }
  function andromedaQuoteFlight(value,pending,seen){
    if(!value||!['0','1'].includes(String(value.direction||'')))return null;
    const row={direction:String(value.direction),name:typeof value.name==='string'?value.name.slice(0,160):null,
      datebeg:typeof value.datebeg==='string'?value.datebeg.slice(0,40):null,dateend:typeof value.dateend==='string'?value.dateend.slice(0,40):null,
      class:typeof value.class==='string'?value.class.slice(0,80):null,departure:andromedaPoint(value.departure),arrival:andromedaPoint(value.arrival),
      transportMarkupReported:andromedaTransportMarkup(value.transport_markup_reported)};
    if(value.departure!==null&&value.departure!==undefined&&!row.departure||value.arrival!==null&&value.arrival!==undefined&&!row.arrival)return null;
    if(pending||Object.prototype.hasOwnProperty.call(value,'flight_ref')){
      const ref=value.flight_ref;if(typeof ref!=='string'||!(/^flight_[a-f0-9]{32}$/).test(ref)||seen.has(ref))return null;
      seen.add(ref);row.flightRef=ref;
    }
    return Object.freeze(row);
  }
  function andromedaQuoteCurrent(quote){return Number.isSafeInteger(quote?.expiresAt)&&quote.expiresAt*1000>Date.now();}
  function normalizeAndromedaQuote(value,localId,selection=null){
    const repricing=quoteRepricing(value?.repricing);
    if(repricing===null||repricing?.enabled===false||!value||value.schema_version!==1||value.provider!=='andromeda'||Number(value.local_id)!==localId
      ||value.selection_enabled!==true||value.booking_enabled!==false||!Array.isArray(value.flights)
      ||!Number.isSafeInteger(value.expires_at)||value.expires_at*1000<=Date.now()
      ||value.flights.length>(value.state==='flight_selection_required'?1000:100))return null;
    const verified=value.state==='quote_verified'&&value.quote_state==='verified'&&value.final_price_verified===true
      &&value.flight_selection_required===false;
    const pending=value.state==='flight_selection_required'&&value.quote_state==='unverified'&&value.final_price_verified===false
      &&value.flight_selection_required===true&&value.final_price===null;
    if(!verified&&!pending||repricing&&verified&&!selection)return null;
    let finalPrice=null;
    if(verified){
      const amount=String(value.final_price?.amount??''),currency=String(value.final_price?.currency??'');
      if(currency!=='RUB'||!(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/).test(amount)||Number(amount)<=0
        ||repricing&&(!Number.isSafeInteger(value.verified_at)||value.verified_at<=0||value.verified_at>Math.floor(Date.now()/1000)
          ||value.verified_at>=value.expires_at||repricing.used_pairs<1))return null;
      finalPrice=Object.freeze({amount,currency});
    }
    const seen=new Set(),flights=[];
    for(const raw of value.flights){const flight=andromedaQuoteFlight(raw,pending,seen);if(!flight)return null;flights.push(flight);}
    if(pending&&(!flights.some(row=>row.direction==='0')||!flights.some(row=>row.direction==='1')))return null;
    // Legacy completed receipts have no refs; retain their sealed outcome.
    // When the server supplies refs, a total must belong to the submitted pair.
    if(verified&&selection&&(repricing||flights.some(row=>row.flightRef))
      &&(flights.length!==2||flights.find(row=>row.direction==='0')?.flightRef!==selection.outbound_ref
        ||flights.find(row=>row.direction==='1')?.flightRef!==selection.return_ref))return null;
    return Object.freeze({state:pending?'flight_selection_required':'quote_verified',finalPrice,finalPriceVerified:verified,
flightSelectionRequired:pending,flights:Object.freeze(flights),expiresAt:value.expires_at,...(verified&&Number.isSafeInteger(value.verified_at)?{verifiedAt:value.verified_at}:{}),...(repricing?{repricing}:{})});
  }
  function hasAndromedaQuoteAttempt(o){const prepared=andromedaQuoteRequest(o);return !!prepared&&andromedaQuoteAttempts.has(prepared.key);}
  function andromedaQuoteFailure(status=0,payload=null,kind=''){
    const allowed=['supplier_transport','supplier_http','supplier_rejected','supplier_response','supplier_auth','quote_state','internal'];
    const category=kind|| (status===429?'limit':status===422?'unavailable':status===403?'access':status===400?'invalid_request':allowed.includes(payload?.failure_category)?payload.failure_category:'internal');
    const facts={};
    const responseCategory=status===200&&kind==='invalid_response'&&allowed.includes(payload?.failure_category)?payload.failure_category:null;
    const responseFailure=responseCategory?{failureCategory:responseCategory}:null,diagnosticFacts=responseFailure||facts;
    const diagnosticCategory=responseCategory||category;
    const reason=diagnosticCategory==='quote_state'?safeQuoteFailureReason('andromeda',payload?.failure_reason)
      ||(responseCategory==='quote_state'&&['ANDROMEDA_QUOTE_REPLAY_REFUSED','ANDROMEDA_FLIGHT_REPRICE_BUDGET',
        'ANDROMEDA_FLIGHT_REPRICE_STATE_INVALID','ANDROMEDA_FLIGHT_REPRICE_CURRENCY'].includes(payload?.failure_reason)?payload.failure_reason:null)
      :diagnosticCategory==='supplier_response'&&[
      'ANDROMEDA_INVALID_RESPONSE','ANDROMEDA_INVALID_PACKAGE_RESPONSE','ANDROMEDA_INVALID_CLAIM_RESPONSE',
      'ANDROMEDA_RESPONSE_TOO_LARGE','ANDROMEDA_SECRET_ECHO'
    ].includes(payload?.failure_reason)?payload.failure_reason:null;
    if(reason)diagnosticFacts.failureReason=reason;
    if(['request','database','catalog','criteria','quote_resolve','quote_reserve','quote_bootstrap','flight_state',
      'quote_validate','quote_checkpoint','flight_continuation'].includes(payload?.failure_phase))facts.failurePhase=payload.failure_phase;
    if(diagnosticCategory==='supplier_rejected'&&['broninit','get_flights','changeservice','calc'].includes(payload?.failure_stage)){
      diagnosticFacts.failureStage=payload.failure_stage;
      const code=payload.supplier_code;
      if(typeof code==='string'&&code.length>0&&code.length<=64&&!/[^A-Za-z0-9_.:-]/.test(code))diagnosticFacts.supplierCode=code;
    }
    if(responseCategory==='quote_state'&&responseFailure.failureReason==='ANDROMEDA_SELECTED_FLIGHTS_INVALID'
      &&['selected_pair_missing','existing_direction_duplicate','existing_uid_invalid','returned_direction_invalid',
        'selected_directions_mismatch','selected_uid_mismatch','public_pair_invalid'].includes(payload?.failure_detail))responseFailure.failureDetail=payload.failure_detail;
    if(status===502&&category==='supplier_response'&&facts.failureReason==='ANDROMEDA_INVALID_PACKAGE_RESPONSE'
      &&facts.failurePhase==='quote_bootstrap'&&['package_document_invalid','package_document_layout_invalid',
        'package_document_item_invalid','package_catalog_key_invalid','package_catalog_key_empty'].includes(payload?.failure_detail))facts.failureDetail=payload.failure_detail;
    if(responseFailure)facts.responseFailure=Object.freeze(responseFailure);
    const message=category==='limit'?'Сейчас проверка этого поставщика недоступна. Выберите другое предложение или вернитесь позже.':
      category==='unavailable'?'Не удалось подтвердить этот тур. Выберите другое предложение.':
      category==='access'?'Проверка этого тура временно недоступна.':
      category==='invalid_request'?'Условия этого предложения не удалось проверить.':
      category==='invalid_response'?'Andromeda вернул некорректное подтверждение. Цена и наличие пока неизвестны.':
      category==='expired'?'Срок подтверждения тура истёк. Выполните новый поиск.':
      category==='stale'?'Условия поиска изменились. Выберите тур заново.':
      'Подтверждение тура не получено. Цена и наличие пока неизвестны.';
    return Object.assign(new Error(message),{code:category==='expired'?'offer_expired':category==='unavailable'?'offer_unavailable':'quote_unconfirmed',retryable:false,
      httpStatus:Number.isInteger(status)&&status>=0&&status<=599?status:0,failureCategory:category},facts);
  }
  async function verifyAndromeda(o,flightSelection=null){
    const base=andromedaQuoteRequest(o);
    const url=nativeEndpoint(root.V2_CONFIG&&root.V2_CONFIG.andromedaQuoteApi,'/_preview/search3-anex-candidate/api-andromeda-quote-preview.php');
    if(!base||!url)throw Object.assign(new Error('Предложение Andromeda устарело. Повторите поиск.'),{code:'offer_expired',retryable:false});
    const retained=andromedaQuoteAttempts.get(base.key),phase=flightSelection?'continuation':'initial';
    if(retained?.error)throw retained.error;
    let pairKey=null;
    if(flightSelection){
      if(Object.keys(flightSelection).sort().join(',')!=='outbound_ref,provider,return_ref'||flightSelection.provider!=='andromeda'
        ||!(/^flight_[a-f0-9]{32}$/).test(String(flightSelection.outbound_ref||''))
        ||!(/^flight_[a-f0-9]{32}$/).test(String(flightSelection.return_ref||'')))throw andromedaQuoteFailure(0,null,'unavailable');
      pairKey=flightSelection.outbound_ref+'|'+flightSelection.return_ref;
    }
    if(retained?.active){
      const active=retained.active,same=!flightSelection||active.selection?.outbound_ref===flightSelection.outbound_ref
        &&active.selection?.return_ref===flightSelection.return_ref;
      if(!same&&(!retained.repricing?.enabled||!andromedaQuoteRequest(o,flightSelection)))throw andromedaQuoteFailure(0,null,'unavailable');
      if(flightSelection&&(same?retained.queuedChoice!==null:retained.queuedChoice!==pairKey)){
        retained.queuedChoice=same?null:pairKey;retained.queueRevision++;
      }
      const revision=retained.queueRevision;
      let quote;
      try{quote=await active.promise;}catch(error){if(same||error.code!=='quote_pair_budget_exhausted')throw error;}
      if(retained.error)throw retained.error;
      if(!same&&flightSelection&&revision!==retained.queueRevision)throw Object.assign(new Error('Выбран другой перелёт.'),{code:'quote_superseded',retryable:true});
      if(!andromedaQuoteRequest(o)||same&&!andromedaQuoteCurrent(quote))throw andromedaQuoteFailure(0,null,'expired');
      if(same)return quote;
      return verifyAndromeda(o,flightSelection);
    }
    // Legacy receipts retain one continuation. Only an explicit fresh capability enables a pair cache.
    const previous=flightSelection?(retained?.repricing?.enabled?retained.pairs?.get(pairKey):retained?.continuation)
      :retained?.continuation||retained?.initial;
    if(previous){
      if(flightSelection){
        const expected=previous.selection;
        if(Object.keys(expected).some(key=>expected[key]!==flightSelection[key])
          ||retained.repricing?.enabled&&!andromedaQuoteRequest(o,flightSelection))throw andromedaQuoteFailure(0,null,'unavailable');
      }
      const quote=await previous.promise;
      if(retained.error)throw retained.error;
      if(!andromedaQuoteCurrent(quote))throw andromedaQuoteFailure(0,null,'expired');
      return quote.repricing?Object.freeze({...quote,repricing:retained.repricing}):quote;
    }
    if(flightSelection&&!andromedaQuoteCurrent(andromedaQuoteChoices.get(base.key)))throw andromedaQuoteFailure(0,null,'expired');
    const prepared=flightSelection?andromedaQuoteRequest(o,flightSelection):base;
    if(!prepared)throw Object.assign(new Error('Предложение Andromeda устарело. Повторите поиск.'),{code:'offer_expired',retryable:false});
    if(flightSelection&&retained?.repricing?.enabled&&(retained.repricing.remaining_pairs===0||retained.pairs.size>=3))
      throw Object.assign(new Error('Проверены три варианта перелёта. Выберите один из них.'),{code:'quote_pair_budget_exhausted',retryable:true});
    // Keep the supplier mutation alive; its completion or UNKNOWN seal governs all queued selections.
    if(activeVerification)throw Object.assign(new Error('Дождитесь текущей проверки тура.'),{code:'quote_operation_pending',retryable:true});
    const controller=new AbortController();controller.quoteMutation=true;activeVerification=controller;
    const epoch=generation;let timedOut=false;
    const timeout=setTimeout(()=>{timedOut=true;controller.abort();},45000);
    const attempts=retained||{pairs:new Map(),queueRevision:0,queuedChoice:null,repricing:null,error:null},attempt={selection:flightSelection?structuredClone(flightSelection):null};
    const priorContinuation=attempts.continuation;
    attempts[phase]=attempt;attempts.active=attempt;attempts.queuedChoice=null;
    if(flightSelection&&attempts.repricing?.enabled)attempts.pairs.set(pairKey,attempt);
    andromedaQuoteAttempts.set(base.key,attempts);
    attempt.promise=(async()=>{
      let status=0;
      try{
        const response=await fetch(url.href,{method:'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,
          headers:{'Content-Type':'application/json','X-Requested-With':'AnyTourSearch3'},body:JSON.stringify(prepared.body)});
        status=response.status;
        const payload=await response.json().catch(()=>null);
        if(controller.signal.aborted||epoch!==generation||!andromedaQuoteRequest(o,flightSelection))throw andromedaQuoteFailure(status,null,timedOut?'timeout':'stale');
        const capability=quoteRepricing(payload?.data?.repricing),reason=payload?.data?.failure_reason||payload?.failure_reason;
        const projectedBudget=flightSelection&&attempts.repricing?.enabled&&response.ok&&payload?.ok===true
          &&reason==='ANDROMEDA_FLIGHT_REPRICE_BUDGET'?normalizeAndromedaQuote(payload?.data,prepared.localId):null;
        if(projectedBudget?.state==='flight_selection_required'&&capability?.enabled&&capability.remaining_pairs===0
          &&projectedBudget.expiresAt===andromedaQuoteChoices.get(base.key)?.expiresAt
          &&projectedBudget.flights.length===andromedaQuoteChoices.get(base.key)?.flights.length
          &&projectedBudget.flights.every((flight,index)=>flight.direction===andromedaQuoteChoices.get(base.key).flights[index].direction
            &&flight.flightRef===andromedaQuoteChoices.get(base.key).flights[index].flightRef)){
          attempts.repricing=capability;
          throw Object.assign(new Error('Проверены три варианта перелёта. Выберите один из них.'),{code:'quote_pair_budget_exhausted',retryable:true});
        }
        if(!response.ok||payload?.ok!==true||!payload.data)throw andromedaQuoteFailure(status,payload);
        let quote=normalizeAndromedaQuote(payload.data,prepared.localId,prepared.body.flight_selection);
        if(!quote||flightSelection&&attempts.repricing?.enabled&&(!quote.repricing
          ||quote.repricing.used_pairs<attempts.repricing.used_pairs||quote.repricing.used_pairs<attempts.pairs.size||quote.state!=='quote_verified'))
          throw andromedaQuoteFailure(status,payload.data,'invalid_response');
        const inventory=andromedaQuoteChoices.get(base.key);
        if(quote.repricing){
          if(flightSelection&&!attempts.repricing)throw andromedaQuoteFailure(status,null,'invalid_response');
          if(flightSelection&&(!inventory||quote.expiresAt!==inventory.expiresAt))throw andromedaQuoteFailure(status,null,'invalid_response');
          attempts.repricing=quote.repricing;
          if(quote.state==='quote_verified'&&inventory)quote=Object.freeze({...quote,flightChoices:inventory.flights});
        }
        if(quote.flightSelectionRequired)andromedaQuoteChoices.set(prepared.key,quote);
        else if(!quote.repricing)andromedaQuoteChoices.delete(prepared.key);
        return quote;
      }catch(error){
        if(error.code==='quote_pair_budget_exhausted'){attempts.pairs.delete(pairKey);attempts.continuation=priorContinuation;throw error;}
        if(flightSelection)andromedaQuoteChoices.delete(prepared.key);
        const failure=error?.retryable===false?error:andromedaQuoteFailure(status,null,epoch!==generation?'stale':timedOut?'timeout':'network');
        attempts.error=failure;
        if(attempts.repricing)attempts.repricing=Object.freeze({...attempts.repricing,enabled:false,remaining_pairs:0});
        // Browser-local diagnostics retain bounded public failure facts, never response text or identities.
        if(epoch===generation){
          const detail=Object.freeze({provider:'andromeda',action:prepared.body.action,code:failure.code,
            httpStatus:failure.httpStatus,failureCategory:failure.failureCategory,
            ...(failure.failureReason?{failureReason:failure.failureReason}:{}),
            ...(failure.failureStage?{failureStage:failure.failureStage}:{}),
            ...(failure.supplierCode?{supplierCode:failure.supplierCode}:{})});
          root.console?.warn?.('[AnyTour quote] '+JSON.stringify({...detail,
            ...(failure.failurePhase?{failurePhase:failure.failurePhase}:{}),
            ...(failure.failureDetail?{failureDetail:failure.failureDetail}:{}),
            ...(failure.responseFailure?{responseFailure:failure.responseFailure}:{})}));
          if(typeof root.CustomEvent==='function'&&typeof root.dispatchEvent==='function')root.dispatchEvent(new root.CustomEvent('anytour:quote-failure',{detail}));
        }
        throw failure;
      }finally{clearTimeout(timeout);attempts.active=null;if(activeVerification===controller)activeVerification=null;}
    })();
    return attempt.promise;
  }
  function tourvisorQuoteFailure(error,tour){
    if(error?.status!==410||!(error.code==='HTTP_ERROR'||error.code==='offer_expired'&&error.retryable===false))return error;
    const failure=Object.assign(error,{message:'Срок предложения истёк. Выполните новый поиск.',code:'offer_expired',retryable:false});
    // A provider-confirmed expiry revokes this exact receipt, including sessions
    // already created from it. Search TTL is not a supplier quote deadline.
    const receipt=quoteReceipts.get(tour);if(receipt)receipt.failure=failure;
    return failure;
  }
  async function quote(o) {
    if(o.cached||o.provider!=='tourvisor'||o.raw.selectionEnabled===false)throw new Error('Сначала обновите предложения отеля.');
    assertTourvisorRecalculationSupported(o.raw.operator,o.raw.operatorName);
    const previous=String(o.tour?.id)===String(o.raw.id)?o.tour:null;
    const failure=quoteReceipts.get(previous)?.failure;if(failure)throw failure;
    const run=generation,id=searchId;
    const sourceOperators=[o.raw.operator,o.raw.operatorName];
    let t;
    try{t=await tvNative(activeSearch,'tour',{tourId:o.raw.id,currency:'RUB'});}
    catch(error){throw tourvisorQuoteFailure(error,previous);}
    if(run!==generation||id!==searchId)throw new Error('Условия поиска изменились. Выберите тур заново.');
    if(!t||String(t.id)!==String(o.raw.id)||!amount(t.price))throw new Error('Не удалось подтвердить цену выбранного тура.');
    assertTourvisorRecalculationSupported(...sourceOperators,t.operator,t.operatorName);
    quoteReceipts.set(t,{generation:run,searchId:id,sourceOperators,raw:o.raw});
    return t;
  }
  async function flights(t) {
    const receipt=quoteReceipts.get(t);
    assertTourvisorRecalculationSupported(...(receipt?.sourceOperators||[]),t?.operator,t?.operatorName);
    if(receipt?.failure)throw receipt.failure;
    let data;
    try{data=await tvNative(activeSearch,'flights',{tourId:t.id,currency:'RUB'});}
    catch(error){throw tourvisorQuoteFailure(error,t);}
    if(Array.isArray(data))return data;
    if(Array.isArray(data?.flights))return data.flights;
    throw new Error('Не удалось загрузить рейсы. Попробуйте ещё раз.');
  }
  function leadSession(o) {
    if(!o?.tour||o.cached||o.provider!=='tourvisor'||String(o.tour.id)!==String(o.raw.id)||!searchId||!searchParams)throw new Error('Сначала подтвердите актуальное предложение.');
    const run=generation,id=searchId;
    const receipt=quoteReceipts.get(o.tour);
    if(!receipt||receipt.generation!==run||receipt.searchId!==id)throw new Error('Предложение устарело. Откройте условия тура и проверьте цену заново.');
    if(receipt.failure)throw receipt.failure;
    if(o.flightsLoading||o.flightsError)throw new Error(o.flightsLoading?'Дождитесь загрузки рейсов.':'Не удалось загрузить рейсы. Повторите загрузку перед выбором тура.');
    if(o.pricePending||!amount(o.tour.price))throw new Error('Цена тура пока не подтверждена. Проверьте условия заново.');
    let flight=null;
    if(o.flightChoiceId!==null){
      const index=Number(o.flightChoiceId);
      flight=Number.isInteger(index)&&index>=0&&String(index)===String(o.flightChoiceId)?o.variants?.[index]:null;
      if(!flight||!variantPrice(o.tour,flight))throw new Error('Цена выбранного перелёта пока не подтверждена. Выберите другой вариант.');
    }
    const session=root.V2TourController.createLeadSession({tour:o.tour,flight,searchId:id,search:searchParams});
    const current=()=>{if(run!==generation||id!==searchId)throw new Error('Условия поиска изменились. Выберите тур заново.');if(receipt.failure)throw receipt.failure;};
    return Object.freeze({payload(fd){current();return session.payload(fd);},submit(form,controls){current();return session.submit(form,controls);}});
  }
  function variantPrice(t,v){return amount(v?.price);}
  function fuel(t,v){
    const source=v&&Object.hasOwn(v,'fuelCharge')?v:t;
    const raw=source?.fuelCharge,value=raw&&typeof raw==='object'?raw.value:raw;
    if(!['number','string'].includes(typeof value)||String(value).trim()==='')return null;
    const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;
  }
  if(cleanDocument)primeEmptyForm();
  root.AnyTourPrototypeData=Object.freeze({init,countries,regions,requireOfferMeals,needsOfferMeals,search,resumeCached,continueSearch,canRecheckMissingHotels,recheckMissingHotels,stop,calendar,calendarPrices,observedCalendar,observationScopeSupported,expandAnexGroup,verifyAnexConcrete,verifyAnexAdditional,verifyAnexFlights,verifyAnexPackage,anexPackagePrices,messengerHandoff,verifyAndromeda,hasAndromedaQuoteAttempt,quote,flights,leadSession,tourvisorHandoffSelection,params,supplierScope,supplierScopeCovered,sameScope,project,amount,date,text,meal,mealPlan,stayLabel,operator,variantPrice,fuel,savedHotels,lookupHotels,restoreHotel,catalog,refreshHotelContent,readRoomLayouts,hotelPresentation:hotel,get searchId(){return searchId;},get currentSupplierScope(){return currentSupplierScope;}});
})(window);
