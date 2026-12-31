'use strict';
// Fictional inventory only. Execute the actual adapter, canonical owner and DB
// parser; every HTTP/rt.api response is controlled. No supplier or database I/O.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),crypto=require('node:crypto');
const rootDir=path.resolve(__dirname,'..');
// Optional second pass over the same fixtures, with the actual LIVE pair.
// Only the canonical adapter supports a configured Andromeda endpoint.
const selectedBuild=process.argv[2]==='--selected-build'&&path.resolve(process.argv[3]);
const selectedUnits=selectedBuild&&['public-data-v1.js','tour-view-v4.js'].map(name=>
 new vm.Script(fs.readFileSync(path.join(selectedBuild,'visual-search',name),'utf8'),{filename:name}));
let pairedFixtures=0;
const prototypeDataSource=fs.readFileSync(path.join(rootDir,'v2/prototype-search/data.js'),'utf8');
const prototypeAppSource=fs.readFileSync(path.join(rootDir,'v2/prototype-search/app.js'),'utf8');
assert.doesNotMatch(prototypeDataSource,/\b(?:rehydrateCached|cachedRehydration|rehydrateAnexCached|rehydrateAndromedaCached)\b/,
 'LOCAL cached-offer rehydration must stay retired from the live data adapter');
assert.doesNotMatch(prototypeAppSource,/rehydrated-offer|rehydrationDraft|data\.rehydrateCached/,
 'LOCAL cached-offer rehydration UI must stay retired');
const trip={origin:'Москва',country:'4',from:'2026-09-29',to:'2026-10-05',minNights:7,maxNights:7,adults:2,ages:[]};
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const profile=id=>({id:Number(id)+400,catalog:'anytour',revision:1,name:'FICTIONAL HOTEL '+id,category:5,country:{id:4,name:'Турция'},images:[]});
function snapshot(params,providers=['tourvisor']){
 return {source:'anytour-db-first-results-v1',scopeVersion:1,scopeDigest:hash('fixture'),scope:{...params,scopeVersion:1},hotelCount:providers.length?1:0,eligibleHotelCount:providers.length?1:0,offerCount:providers.length,storedOfferCount:providers.length,withheldOfferCount:0,categoryFilteredOfferCount:0,omittedHotelCount:0,omittedOfferCount:0,providerOfferCounts:Object.fromEntries(providers.map(provider=>[provider,1])),selectionAuthority:false,hotels:providers.length?[{anytourHotelId:501,hotel:profile(101),offers:providers.map(provider=>({provider,legacyHotelId:'101',currency:'RUB',price:1500000,listing:{schema_version:1,provider,currency:'RUB',selection_state:'refresh_required',booking_enabled:false,listingPrice:1500000,listingPriceState:'search_price_confirmation_required',listingPriceReady:false,priceConfirmationRequired:true,quoteState:'unknown',finalPriceVerified:false,quoteEvidenceDigest:null,identity:{offer_ref_digest:hash(provider),search_ref_digest:hash('search-'+provider),provider_hotel_ref_digest:hash('hotel-'+provider)},tour:{checkin:params.dateFrom,nights:7,meal:{raw:'AI'},room:{raw:'STANDARD'},placement:{raw:'DBL'},party:{adults:2,children:0}},operator:{raw:'FICTIONAL '+provider}}}))}]:[]};
}
const live=(n=1)=>Array.from({length:n},(_,i)=>({id:101+i,provider:'tourvisor',tours:[{id:'fictional-live-'+i,provider:'tourvisor',price:1500000+i,date:trip.from,nights:7,meal:{name:'AI'},roomType:'STANDARD',operator:{name:'FICTIONAL TV'}}]}));
const directAnex=(body,{offerRef='anex_online:'+'b'.repeat(64),localId=101,searchRef='a'.repeat(32),empty=false}={})=>{
 const hotels=empty?[]:[{local_id:localId,name:'FICTIONAL HOTEL '+localId,
  category:5,rating:4.7,country:'Турция',region:'Сиде',catalog:{hotel_id:localId,source:'tourvisor',image_url:null,description:'',address:'',subregion:'',sea_distance:null},
  tours:[{price:{amount:'1490000',currency:'RUB'},checkin:body.params.dateFrom,nights:7,adults:2,children:0,meal:'AI',room:'STANDARD',
   kind:'group_minimum',flight_type:'charter',final_price_verified:false,search_ref:searchRef,offer_ref:offerRef,selection_enabled:false}]}];
 return {ok:true,data:{generation:body.generation,provider:'anex',date_range:{from:body.params.dateFrom,to:body.params.dateTo},
  search_ref:searchRef,external_search_pending:false,pages_read:1,first_page_only:true,hotels}};
};
const expandedAnex=(body,{groupRef='anex_online:'+'b'.repeat(64),searchRef=body.search_ref,localId=101}={})=>({ok:true,data:{
 provider:'anex',generation:body.generation,search_ref:body.search_ref,offer_ref:groupRef,status:'expanded',offer:null,selection_state:'disabled',
 external_search_pending:false,first_page_only:true,hotels:[{local_id:localId,name:'FICTIONAL HOTEL '+localId,category:5,rating:4.7,country:'Турция',region:'Сиде',
 catalog:{hotel_id:localId,source:'tourvisor',image_url:null,description:'',address:'',subregion:'',sea_distance:null},tours:[
  {price:{amount:'1510000',currency:'RUB'},checkin:trip.from,nights:7,adults:2,children:0,meal:'AI',room:'STANDARD SEA VIEW',kind:'concrete',
   flight_type:'charter',final_price_verified:false,search_ref:searchRef,offer_ref:'anex_online:'+'1'.repeat(64),selection_enabled:false},
  {price:{amount:'1520000',currency:'RUB'},checkin:trip.from,nights:7,adults:2,children:0,meal:'AI',room:'DELUXE SEA VIEW',kind:'concrete',
   flight_type:'charter',final_price_verified:false,search_ref:searchRef,offer_ref:'anex_online:'+'2'.repeat(64),selection_enabled:false}
 ]}]
}});
const currentAnexConcrete=(body,{ready=false}={})=>({ok:true,data:{
 provider:'anex',generation:body.generation,search_ref:body.search_ref,offer_ref:body.offer_ref,status:'current',selection_state:'disabled',
 finalPriceReady:ready,finalPrice:ready?'1530000':null,price:ready?'1530000':null,
 offer:{final_price_verified:false},context:{status:'current',current_context_verified:true,selection_state:'disabled'}
}});
const additionalAnexConcrete=(body,{search='1510000',surcharge='20000',total='1530000'}={})=>({ok:true,data:{
 provider:'anex',generation:body.generation,search_ref:body.search_ref,offer_ref:body.offer_ref,status:'additional_prices',selection_state:'disabled',
 additional_prices:{source:'anex_b2b_additional_prices_daily',application_state:'applied',application_reason:'applied',converted_currency:'RUB',
  per_person_or_package:'per_person_by_party_type',included_in_search_price:false,arithmetic_applied:true,final_price_verified:false,
  party_surcharge:{amount:surcharge,currency:'RUB',source:'anex_b2b_additional_prices_daily'},
  search_price:{amount:search,currency:'RUB',source:'direct_anex_search'},
  search_plus_additional:{amount:total,currency:'RUB',formula:'search_price_plus_program_date_party_additional'}}
}});
const directAndromeda=(body,{empty=false,offerRef='offer_'+ 'd'.repeat(64),localId=101,pagesCount=1,status='complete',searchRef='c'.repeat(64)}={})=>{
 const page=Number(body.page),hotels=empty?[]:[{local_id:localId,mapping_status:'resolved',tours:[{
  provider:'andromeda',price:{amount:'1480000',currency:'RUB'},checkin:body.params.dateFrom,nights:7,adults:2,children:0,
  meal:'AI',room:'STANDARD',placement:'DBL',operator:{name:'FUN&SUN'},offer_ref:offerRef,
  offer_context:{provider:'andromeda',search_ref:searchRef,generation:body.generation,page,offer_ref:offerRef},
  listing_price_ref:'listing_'+'e'.repeat(64),selection_enabled:false
 }]}];
 return {ok:true,data:{provider:'andromeda',generation:body.generation,hotels,date_range:{from:body.params.dateFrom,to:body.params.dateTo},
  grouped:true,first_page_only:false,page,pages_count:pagesCount,external_search_pending:false,search_ref:searchRef,status,
  received_offers:hotels.length,mapped_offers:hotels.length,selection_enabled:false}};
};
const andromedaVerified=(localId=101,amount='1499000')=>({schema_version:1,provider:'andromeda',expires_at:Math.floor(Date.now()/1000)+900,local_id:localId,selection_enabled:true,booking_enabled:false,
 state:'quote_verified',quote_state:'verified',final_price:{amount,currency:'RUB'},final_price_verified:true,flight_selection_required:false,
 flights:[{direction:'0',name:'OUT 101',datebeg:trip.from,class:'ECONOM',departure:{state:'Россия',town:'Москва',port:'SVO'},arrival:{state:'Турция',town:'Анталья',port:'AYT'}},
          {direction:'1',name:'BACK 102',datebeg:'2026-10-06',class:'ECONOM',departure:{state:'Турция',town:'Анталья',port:'AYT'},arrival:{state:'Россия',town:'Москва',port:'SVO'}}]});
const andromedaChoice=(localId=101)=>({schema_version:1,provider:'andromeda',expires_at:Math.floor(Date.now()/1000)+900,local_id:localId,selection_enabled:true,booking_enabled:false,
 state:'flight_selection_required',quote_state:'unverified',final_price:null,final_price_verified:false,flight_selection_required:true,
 flights:[
  {direction:'0',flight_ref:'flight_'+'1'.repeat(32),name:'OUT A',datebeg:trip.from,class:'ECONOM',departure:{town:'Москва',port:'SVO'},arrival:{town:'Анталья',port:'AYT'}},
  {direction:'0',flight_ref:'flight_'+'2'.repeat(32),name:'OUT B',datebeg:trip.from,class:'ECONOM',departure:{town:'Москва',port:'VKO'},arrival:{town:'Анталья',port:'AYT'}},
  {direction:'1',flight_ref:'flight_'+'3'.repeat(32),name:'BACK A',datebeg:'2026-10-06',class:'ECONOM',departure:{town:'Анталья',port:'AYT'},arrival:{town:'Москва',port:'SVO'}}
 ]});
function rehydratableSnapshot(params,provider){
 const data=snapshot(params,[provider]),row=data.hotels[0].offers[0],name=provider==='anex'?'ANEX':'FUN&SUN';
 row.listing.tour.party.child_ages=[];
 row.listing.operator={raw:name,canonical_name:name};
 return data;
}
const defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const flush=async()=>{for(let i=0;i<8;i++)await new Promise(setImmediate);};
const waitFor=async(predicate,message)=>{const deadline=performance.now()+2000;do{if(predicate())return;await new Promise(resolve=>setTimeout(resolve,1));}while(performance.now()<deadline);assert.fail(message);};
function canonicalMealCatalogue(provider,accepted=true){
 const rows=[
  [2,'breakfast','Завтраки','3','BB'],
  [3,'half-board','Полупансион','4','HB'],
  [7,'all-inclusive','Всё включено','7','AI'],
  [8,'ultra-all-inclusive','Ультра всё включено','9','UAI']
 ];
 return {source:'anytour-search-meal-v1',provider,scopeKey:'global',available:accepted,revision:hash('meal-catalog-fixture-'+provider),
  plans:rows.map(([id,code,nameRu,tvNative,anexNative])=>({id,code,nameRu,nativeIds:accepted?[provider==='tourvisor'?tvNative:anexNative]:[]}))};
}
function unmappedAnexMealCatalogue(){
 const definitions=[
  ['no-meals','Без питания'],['breakfast','Завтраки'],['half-board','Полупансион'],['half-board-plus','Полупансион плюс'],
  ['full-board','Полный пансион'],['full-board-plus','Полный пансион плюс'],['all-inclusive','Всё включено'],
  ['ultra-all-inclusive','Ультра всё включено'],['soft-all-inclusive','Мягкое всё включено'],['alcohol-free-all-inclusive','Всё включено без алкоголя']
 ];
 // Same ten-plan shape as the read-only installed ANEX catalogue; the revision
 // and supplier replies in this test remain explicitly fictional.
 return {source:'anytour-search-meal-v1',provider:'anex',scopeKey:'global',available:false,revision:hash('unmapped-anex-catalogue-fixture'),
  plans:definitions.map(([code,nameRu],index)=>({id:index+1,code,nameRu,nativeIds:[]}))};
}
function harness({emptyPublic=false,publicResults=live,URLClass=URL,database,api,onEvent,native,anex,andromedaQuote,observations,departures,destinations,mealCatalogue,localContent,clock=()=>Date.now(),browserCrypto=crypto.webcrypto}={}){
 const events=[],calls=[],dbBodies=[],nativeCalls=[],anexCalls=[],andromedaQuoteCalls=[],quoteFailures=[],quoteWarnings=[],searchLogs=[],observationCalls=[],mealCatalogCalls=[],destinationCalls=[],localContentCalls=[],timers=new Map();let timerId=0,readIndex=0,currentId=0;
 const fetch=async(url,options={})=>{
  const target=new URL(url,'https://anytoour.ru/');
  if(departures&&target.pathname==='/data/departures-v1.php'){
   return {ok:true,json:async()=>({ok:true,items:await departures()})};
  }
  if(target.pathname==='/_preview/search3-local-candidate/data/local-tv-catalog-read-v1.php'){
   assert.ok(localContent,'unexpected LOCAL content request');
   assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store');assert.equal(options.headers.Accept,'application/json');
   const ids=target.searchParams.getAll('oldLocalHotelIds[]').map(Number);
   localContentCalls.push({ids,signal:options.signal});
   const reply=await localContent(ids,options.signal,localContentCalls);
   return reply?.response||{ok:true,json:async()=>reply};
  }
  if(target.pathname==='/_preview/search3-anex-candidate/api-andromeda-quote-preview.php'){
   assert.ok(andromedaQuote,'unexpected Andromeda quote request');
   assert.equal(options.credentials,'same-origin');assert.equal(options.headers?.['X-Requested-With'],'AnyTourSearch3');
   const body=JSON.parse(options.body);andromedaQuoteCalls.push(structuredClone(body));
   const result=await andromedaQuote(body,options.signal,andromedaQuoteCalls);
   if(result&&result.response)return result.response;
   return {ok:true,status:200,json:async()=>({ok:true,data:andromedaVerified()})};
  }
  if(target.pathname==='/_preview/search3-anex-candidate/api-andromeda-search3-preview.php'){
   assert.ok(native,'unexpected Andromeda request');
   const body=JSON.parse(options.body);nativeCalls.push(structuredClone(body));
   const result=await native(body,options.signal,nativeCalls);
   if(result&&result.response)return result.response;
   return {ok:true,json:async()=>directAndromeda(body,{empty:true})};
  }
  if(target.pathname==='/_preview/search3-anex-candidate/api-anex-search3-preview.php'){
   if(emptyPublic){
    const action=target.searchParams.get('action')||JSON.parse(options.body).action;
    if(action.startsWith('tv_')){
     calls.push({action});
     const provider='tourvisor',csrf=hash('fictional-token');
     const data={tv_search:{searchId:9001},tv_status:{status:'complete',progress:100},tv_results:publicResults()}[action];
     const reply=action==='tv_token'?{ok:true,provider,csrf}:{ok:true,data:{provider,generation:1,search_ref:'c'.repeat(32),data,
      offers:[{offer_ref:'tourvisor:'+hash('tourvisor:tour:fictional-live-0'),local_hotel_id:101}]}};
     return {ok:true,status:200,text:async()=>JSON.stringify(reply)};
    }
   }
   assert.ok(anex,'unexpected direct ANEX request');
   assert.equal(options.method,'POST');assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store');
   assert.equal(JSON.stringify(options.headers),JSON.stringify({'Content-Type':'application/json','X-Requested-With':'AnyTourSearch3'}));
   const body=JSON.parse(options.body);anexCalls.push(structuredClone(body));
   const result=await anex(body,options.signal,anexCalls);
   if(result&&result.response)return result.response;
   return {ok:true,json:async()=>directAnex(body)};
  }
  if(target.pathname.endsWith('/data/search3-destination-read-v1.php')){
   const action=target.searchParams.get('action'),params=Object.fromEntries(target.searchParams.entries());
   destinationCalls.push({action,params:structuredClone(params)});
   if(destinations){
    const result=await destinations(action,params,destinationCalls);
    if(result!==undefined)return {ok:true,json:async()=>({ok:true,source:'anytour-destination-identities-v1',provider:'tourvisor',kind:action==='countries'?'country':action==='regions'?'region':'subregion',items:result})};
   }
   if(action==='countries')return {ok:true,json:async()=>({ok:true,source:'anytour-destination-identities-v1',provider:'tourvisor',kind:'country',items:[
    {id:4,kind:'country',parentId:null,name:'Турция',russianName:'Турция',slug:'turkey',revision:1,tourvisorIds:['4']}
   ]})};
   if(action==='regions')return {ok:true,json:async()=>({ok:true,source:'anytour-destination-identities-v1',provider:'tourvisor',kind:'region',parentId:Number(target.searchParams.get('countryId')),items:[
    {id:21,kind:'region',parentId:4,name:'Белек',russianName:'Белек',slug:'belek',revision:1,tourvisorIds:['21']}
   ]})};
   throw new Error('unexpected destination request '+url);
  }
  if(String(url).includes('search3-local-results-read')){
   const body=JSON.parse(options.body);
   if(body.action==='meal_catalog'){
    mealCatalogCalls.push({body:structuredClone(body),headers:structuredClone(options.headers||{})});
    const catalogue=mealCatalogue?await mealCatalogue(body):canonicalMealCatalogue(body.provider,body.provider==='tourvisor');
    return {ok:true,json:async()=>({ok:true,data:catalogue})};
   }
   if(body.action==='price_calendar'){
    const childAges=[...(body.childs||[])].map(Number).sort((a,b)=>a-b);
    const regionIds=[...new Set((Array.isArray(body.regionIds)?body.regionIds:Number(body.regionId)>0?[body.regionId]:[]).map(Number))].sort((a,b)=>a-b);
    const query={departureId:String(body.departureId),countryId:String(body.countryId),dateFrom:body.dateFrom,dateTo:body.dateTo,
      nightsFrom:String(body.nightsFrom),nightsTo:String(body.nightsTo),adults:String(body.adults),childs:childAges.join(','),regionIds:regionIds.map(String)};
    if(regionIds.length===1)query.regionId=String(regionIds[0]);
    query.mealPlanIds=body.mealPlanIds||[];
    query.priceFrom=body.priceFrom??null;query.priceTo=body.priceTo??null;
    observationCalls.push(query);assert.ok(observations,'unexpected observation request');
    return {ok:true,json:async()=>({ok:true,data:await observations(query,options.signal)})};
   }
   const params=body.params;dbBodies.push(structuredClone(params));
   const data=database?await database(++readIndex,params,options.signal):snapshot(params);
   return {ok:true,json:async()=>({ok:true,data})};
  }
  const ids=target.searchParams.getAll('legacyHotelIds[]');
  assert.ok(target.pathname.endsWith('/data/hotel-details-read-v1.php'),'unexpected request '+url);
  return {ok:true,json:async()=>({ok:true,source:'anytour-canonical-catalog',catalog:'anytour',requestedLegacyIds:ids,items:ids.map(profile),links:ids.map(id=>({legacyHotelId:id,anytourHotelId:Number(id)+400})),missingLegacyIds:[]})};
 };
 const runtime={setSearchId:id=>currentId=id,fetch,api:async(action,params)=>{
  calls.push({action,params:structuredClone(params)});
  if(api){const result=await api(action,params,calls);if(result!==undefined)return result;}
  if(action==='search_start')return {searchId:9001};
  if(action==='search_continue')return {requestCount:1};
  if(action==='search_status')return {searchId:9001,status:'complete',progress:100};
  if(action==='search_results')return live();
  throw Error('unexpected API '+action);
 }};
 const win={V2Runtime:runtime,location:new URL('https://anytoour.ru/_preview/search3-local-candidate/prototype-search/'),fetch,crypto:browserCrypto,TextEncoder,setTimeout:(fn,delay)=>{const id=++timerId;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id)};
 if(native||anex||andromedaQuote||localContent){win.V2_CONFIG={};if(native)win.V2_CONFIG.andromedaApi='/_preview/search3-anex-candidate/api-andromeda-search3-preview.php';if(anex)win.V2_CONFIG.anexApi='/_preview/search3-anex-candidate/api-anex-search3-preview.php';if(andromedaQuote)win.V2_CONFIG.andromedaQuoteApi='/_preview/search3-anex-candidate/api-andromeda-quote-preview.php';if(localContent)win.V2_CONFIG.localTvCatalogEnabled=true;}
 if(emptyPublic){
  win.location=new URL('/poisk-turov/',win.location);
  win.document={currentScript:{dataset:{search3Empty:'1'}}};
  win.AnyTourPublicConfigV1={valid:true,profile:'live',entry:'search'};
  win.V2_CONFIG={...win.V2_CONFIG,search3PublicEntry:'live',search3TVSessionEnabled:true};
 }
 const bus=new EventTarget();win.addEventListener=bus.addEventListener.bind(bus);win.removeEventListener=bus.removeEventListener.bind(bus);win.dispatchEvent=bus.dispatchEvent.bind(bus);
 win.CustomEvent=class extends Event{constructor(type,{detail}){super(type);this.detail=detail;}};
 win.console={warn:message=>message.startsWith('[AnyTour search] ')?searchLogs.push(message):quoteWarnings.push(message),info:message=>searchLogs.push(message)};
 win.addEventListener('anytour:quote-failure',event=>quoteFailures.push(event.detail));
 const sandbox={window:win,fetch,URL:URLClass,URLSearchParams,AbortController,DOMException,structuredClone,console,crypto:crypto.webcrypto,TextEncoder,Date:class extends Date{static now(){return clock();}},setTimeout:win.setTimeout,clearTimeout:win.clearTimeout};
 vm.createContext(sandbox);
 const paired=selectedUnits&&!native&&!andromedaQuote;
 for(const name of ['search3-canonical-profiles-v1.js','search3-local-db-provider-v1.js',...(paired?[]:['prototype-search/data.js'])])
  vm.runInContext(fs.readFileSync(path.join(rootDir,'v2',name),'utf8'),sandbox,{filename:name});
 if(paired){
  for(const unit of selectedUnits)unit.runInContext(sandbox);
  pairedFixtures++;
 }
 const data=win.AnyTourPrototypeData;
 if(!emptyPublic){data.catalog.departures.push({id:1,name:'Москва'});data.catalog.countries.push({id:4,name:'Турция',tourvisorIds:['4']});}
 const start=async(filters={min:0,max:null})=>{await data.search(structuredClone(trip),event=>{events.push(event);onEvent?.(event,data);},[],filters);await flush();};
 const resume=async(filters={min:0,max:null})=>{await data.resumeCached(structuredClone(trip),event=>{events.push(event);onEvent?.(event,data);},[],filters);await flush();};
 const poll=async()=>{const entry=[...timers].find(([,value])=>value.delay<=2500);assert.ok(entry,'pending poll required');timers.delete(entry[0]);await entry[1].fn();await flush();};
 const latest=()=>events.filter(e=>e.type==='results').at(-1)?.hotels||[];
 const providers=()=>[...new Set(latest().flatMap(h=>h.offers.map(o=>o.provider)))].sort();
 return {win,data,start,resume,poll,events,calls,dbBodies,nativeCalls,anexCalls,andromedaQuoteCalls,quoteFailures,quoteWarnings,searchLogs,observationCalls,mealCatalogCalls,destinationCalls,localContentCalls,latest,providers,timers,get searchId(){return currentId;}};
}
const tests=[];const test=(name,fn)=>tests.push([name,fn]);
function localContentPayload(ids,{missing=[],revision=1,name='LOCAL'}={}){
 const present=ids.filter(id=>!missing.includes(id));
 return {ok:true,source:'anytour-local-tv-catalog-v1',catalog:'local-tv',requestedIds:[...ids],
  items:present.map(id=>({catalog:'local-tv',id:id+1000,revision,name:name+' '+id,primaryImage:'https://fixture.invalid/hotel-'+id+'.jpg'})),
  links:present.map(id=>({oldLocalId:id,tourvisorHotelId:id+1000})),missingIds:[...missing]};
}
const contentReadIds=h=>h.localContentCalls.map(call=>[...call.ids]);
test('hotel photos reuse validated absolute URLs across inventory updates only within a search',()=>{
 const first='https://static.tourvisor.ru/hotel_pics/verybig/1/test.jpg',second=first+'?v=2';
 let count=0;
 const {data}=harness({URLClass:class extends URL{constructor(url,base){super(url,base);if(url===first)count++;}}});
 const hotel={id:501,primaryImage:first,images:[{url:first},{src:second},'javascript:void(0)',
  'https://static.tourvisor.ru/hotel_pics/reg-12/map.jpg','/new.jpg']};
 const view=()=>data.hotelPresentation(hotel,trip).photos;
 const photos=view();
 assert.deepEqual([...photos],[first,second,'https://anytoour.ru/new.jpg']);
 photos.length=0;
 hotel.images[1].src=first+'?v=3';
 assert.deepEqual([...view()],[first,first+'?v=3','https://anytoour.ru/new.jpg']);
 assert.equal(count,1,'one URL parse for the cover, its duplicate and a repeated profile');
 data.stop();view();assert.equal(count,2,'a different search starts with an empty cache');
});
const contentHotel=(h,id)=>h.data.hotelPresentation({id,name:'BEFORE '+id,tours:[]},trip);
test('pending LOCAL content batches share overlapping IDs and preserve each caller result',async()=>{
 const gate=defer();let settled=false;
 const h=harness({localContent:ids=>settled?localContentPayload(ids):gate.promise});
 const whole=h.data.refreshHotelContent([101,102]),missing=h.data.refreshHotelContent([102]),reordered=h.data.refreshHotelContent([102,101,102]);
 await flush();
 assert.deepEqual(contentReadIds(h),[[101,102]],'subsets and reordered requests join the existing batch');
 gate.resolve(localContentPayload([101,102],{missing:[102]}));
 assert.deepEqual(await Promise.all([whole,missing,reordered]),[true,false,true],'a missing subset cannot inherit another hotel update');
 assert.equal(contentHotel(h,101).name,'LOCAL 101');assert.equal(contentHotel(h,102).name,'BEFORE 102');
 settled=true;assert.equal(await h.data.refreshHotelContent([102]),true);assert.deepEqual(contentReadIds(h),[[101,102],[102]],'a missing ID is not negatively cached');
 assert.equal(h.timers.size,0);assert.equal(h.calls.length,0);
});
test('partial LOCAL content overlap starts only new IDs and releases each settled batch independently',async()=>{
 const gates=[],h=harness({localContent:()=>{const gate=defer();gates.push(gate);return gate.promise;}});
 const first=h.data.refreshHotelContent([101,102]);let joinedSettled=false;
 const joined=h.data.refreshHotelContent([102,103]).then(changed=>{joinedSettled=true;return changed;});
 await flush();assert.deepEqual(contentReadIds(h),[[101,102],[103]],'new103 starts without waiting for pending102');
 gates[1].resolve(localContentPayload([103]));await flush();assert.equal(joinedSettled,false,'the caller still waits for its overlapping pending ID');
 const fresh=h.data.refreshHotelContent([103]);await flush();
 assert.deepEqual(contentReadIds(h),[[101,102],[103],[103]],'settled103 permits a fresh explicit read while102 is still pending');
 gates[2].resolve(localContentPayload([103],{revision:2,name:'FRESH'}));assert.equal(await fresh,true);
 gates[0].resolve(localContentPayload([101,102]));assert.deepEqual(await Promise.all([first,joined]),[true,true]);
 assert.equal(contentHotel(h,103).name,'FRESH 103');assert.equal(h.timers.size,0);
});
for(const invalidBatch of [0,1])test('partial LOCAL content overlap validates '+(invalidBatch?'new':'shared')+' response independently before committing',async()=>{
 const gates=[],h=harness({localContent:()=>{const gate=defer();gates.push(gate);return gate.promise;}});
 const first=h.data.refreshHotelContent([101,102]),joined=h.data.refreshHotelContent([102,103]);
 await flush();assert.deepEqual(contentReadIds(h),[[101,102],[103]]);
 const replies=[localContentPayload([101,102]),localContentPayload([103])];replies[invalidBatch].requestedIds=[999];
 gates.forEach((gate,index)=>gate.resolve(replies[index]));
 assert.deepEqual(await Promise.all([first,joined]),[invalidBatch===1,true],'a caller reports only actual updates within its IDs');
 assert.equal(contentHotel(h,101).name,invalidBatch?'LOCAL 101':'BEFORE 101');
 assert.equal(contentHotel(h,102).name,invalidBatch?'LOCAL 102':'BEFORE 102');
 assert.equal(contentHotel(h,103).name,invalidBatch?'BEFORE 103':'LOCAL 103');
 assert.equal(h.timers.size,0);assert.equal(h.calls.length,0);
});
test('LOCAL content requests keep unique valid input order and the100ID cap',async()=>{
 const h=harness({localContent:ids=>localContentPayload(ids)}),input=[103,101,103,0,-1,1.5,'101',null,NaN,...Array.from({length:105},(_,i)=>i+1)];
 const expected=[...new Set(input)].filter(id=>Number.isSafeInteger(id)&&id>0).slice(0,100);
 assert.equal(await h.data.refreshHotelContent(input),true);assert.deepEqual(contentReadIds(h),[expected]);assert.equal(expected.length,100);
 assert.equal(await h.data.refreshHotelContent([0,-1,'101',null,NaN]),false);assert.equal(h.localContentCalls.length,1);
 assert.equal(h.timers.size,0);assert.equal(h.calls.length,0);
});
for(const failure of ['HTTP','network','aborted','wrong echo','incomplete'])test('LOCAL content '+failure+' releases shared IDs for a fresh explicit retry',async()=>{
 const gate=defer();let retry=false;
 const h=harness({localContent:ids=>retry?localContentPayload(ids):gate.promise});
 const first=h.data.refreshHotelContent([101,102]),subset=h.data.refreshHotelContent([101]);
 await flush();assert.deepEqual(contentReadIds(h),[[101,102]]);
 if(failure==='network')gate.reject(Error('Fictional transport failure'));
 else if(failure==='HTTP')gate.resolve({response:{ok:false}});
 else if(failure==='aborted'){const timeout=[...h.timers.values()].find(timer=>timer.delay===15000);assert.ok(timeout);timeout.fn();assert.equal(h.localContentCalls[0].signal.aborted,true);gate.resolve(localContentPayload([101,102]));}
 else {const payload=localContentPayload([101,102]);if(failure==='wrong echo')payload.requestedIds.reverse();else payload.links.pop();gate.resolve(payload);}
 assert.deepEqual(await Promise.all([first,subset]),[false,false]);assert.equal(contentHotel(h,101).name,'BEFORE 101');
 retry=true;assert.equal(await h.data.refreshHotelContent([101]),true);assert.deepEqual(contentReadIds(h),[[101,102],[101]]);
 assert.equal(contentHotel(h,101).name,'LOCAL 101');assert.equal(h.timers.size,0);assert.equal(h.calls.length,0);
});
test('a conflicting LOCAL content revision rejects the complete new batch without partial updates',async()=>{
 let conflict=false;
 const h=harness({localContent:ids=>localContentPayload(ids,{name:conflict?'CONFLICT':'LOCAL'})});
 assert.equal(await h.data.refreshHotelContent([102]),true);conflict=true;
 assert.equal(await h.data.refreshHotelContent([101,102]),false);
 assert.equal(contentHotel(h,101).name,'BEFORE 101');assert.equal(contentHotel(h,102).name,'LOCAL 102');
 conflict=false;assert.equal(await h.data.refreshHotelContent([101]),true);assert.equal(contentHotel(h,101).name,'LOCAL 101');
 assert.equal(h.timers.size,0);
});
test('a new search cancels stale content reads and owns both automatic slots immediately',async()=>{
 // Simulate a fetch implementation that ignores abort until well after the new search starts.
 const gates=[],h=harness({api:action=>action==='search_results'?live(201):undefined,
  localContent:()=>{const gate=defer();gates.push(gate);return gate.promise;}});
 const sizes=()=>h.localContentCalls.map(c=>c.ids.length);
 const finish=async(index,name)=>{gates[index].resolve(localContentPayload(h.localContentCalls[index].ids,{name}));await flush();};
 await h.start();await h.poll();await flush();
 assert.deepEqual(sizes(),[100,100]);
 await h.start();await h.poll();await flush();
 assert.deepEqual(sizes(),[100,100,100,100],'current reads never wait on stale responses');
 assert.deepEqual(h.localContentCalls.map(c=>c.signal.aborted),[true,true,false,false]);
 await finish(0,'STALE');await finish(1,'STALE');
 assert.deepEqual(sizes(),[100,100,100,100],'old completions cannot free slots of the current search');
 assert.equal(h.latest()[0].name,'FICTIONAL HOTEL 101');
 await finish(2,'CURRENT');
 assert.deepEqual(sizes(),[100,100,100,100,1]);
 await finish(3,'CURRENT');await finish(4,'CURRENT');
 assert.equal(h.latest()[0].name,'CURRENT 501');assert.equal(h.timers.size,0);
});
test('old LOCAL content completion cannot mutate a new generation or release its same-ID read',async()=>{
 const gates=[],h=harness({localContent:()=>{const gate=defer();gates.push(gate);return gate.promise;}});
 const old=h.data.refreshHotelContent([101]);h.data.stop();const current=h.data.refreshHotelContent([101]);
 await flush();assert.deepEqual(contentReadIds(h),[[101],[101]]);
 assert.deepEqual(h.localContentCalls.map(call=>call.signal.aborted),[true,false]);
 gates[0].resolve(localContentPayload([101],{name:'OLD'}));assert.equal(await old,false);assert.equal(contentHotel(h,101).name,'BEFORE 101');
 const same=h.data.refreshHotelContent([101]);await flush();assert.equal(h.localContentCalls.length,2,'old finally leaves the new reservation intact');
 gates[1].resolve(localContentPayload([101],{revision:2,name:'CURRENT'}));assert.deepEqual(await Promise.all([current,same]),[true,true]);
 assert.equal(contentHotel(h,101).name,'CURRENT 101');assert.equal(h.timers.size,0);assert.equal(h.calls.length,0);
});
test('automatic result content enrichment and explicit hotel refresh share the pending batch',async()=>{
 const gate=defer(),h=harness({api:action=>action==='search_results'?live(2):undefined,localContent:()=>gate.promise});
 await h.start();await h.poll();assert.deepEqual(contentReadIds(h),[[501,502]]);
 const explicit=h.data.refreshHotelContent([501]);await flush();assert.equal(h.localContentCalls.length,1);
 gate.resolve(localContentPayload([501,502]));assert.equal(await explicit,true);await flush();
 assert.equal(h.localContentCalls.length,1);assert.equal(h.latest().find(hotel=>hotel.id===501).name,'LOCAL 501');
 assert.equal(h.calls.filter(call=>call.action==='search_start').length,1,'content refresh never starts another search');
});
test('room opening reuses one recent applied LOCAL revision per hotel, explicit refresh stays fresh',async()=>{
 let time=Date.now(),rev=1;
 const h=harness({clock:()=>time,api:action=>action==='search_results'?live(3):undefined,
  localContent:ids=>localContentPayload(ids,{revision:rev})});
 await h.start();await h.poll();await flush();
 const [first,second,third]=h.latest().map(hotel=>hotel.raw);
 assert.equal(first.localContentRevision,1);assert.equal(first.localHotelId,1501);
 time+=2999;
 assert.equal(await h.data.refreshHotelContent([501],first),false);
 assert.equal(await h.data.refreshHotelContent([502],second),false);
 assert.deepEqual(contentReadIds(h),[[501,502,503]]);
 rev=2;
 assert.equal(await h.data.refreshHotelContent([501],first),true,'reopening must revalidate');
 assert.equal(await h.data.refreshHotelContent([503]),true,'an explicit read cannot be suppressed');
 assert.equal(contentHotel(h,503).raw.localContentRevision,2);
 assert.equal(await h.data.refreshHotelContent([503],third),true);
 assert.deepEqual(contentReadIds(h),[[501,502,503],[501],[503],[503]]);
});
test('room profile reuse excludes stale, absent, failed, foreign and unapplied revisions',async()=>{
 for(const mode of ['expired','backwards','stop','missing','failure','foreign-id','foreign-profile','old-revision','failed-recheck']){
  let time=Date.now();
  const h=harness({clock:()=>time,api:action=>action==='search_results'?live(1):undefined,
   localContent:(ids,signal,calls)=>{
    if(mode==='failure'&&calls.length===1||mode==='failed-recheck'&&calls.length===2)return {response:{ok:false}};
    return localContentPayload(ids,{missing:mode==='missing'&&calls.length===1?[501]:[]});
   }});
  await h.start();await h.poll();await flush();
  const shown={...h.latest()[0].raw};
  if(mode==='expired')time+=3000;
  if(mode==='backwards')time--;
  if(mode==='stop')h.data.stop();
  if(mode==='foreign-id')shown.anytourHotelId=502;
  if(mode==='foreign-profile')shown.localHotelId=1502;
  if(mode==='old-revision')shown.localContentRevision=0;
  if(mode==='failed-recheck')assert.equal(await h.data.refreshHotelContent([501]),false);
  assert.equal(await h.data.refreshHotelContent([501],shown),true,mode);
  assert.equal(h.localContentCalls.length,mode==='failed-recheck'?3:2,mode);
 }
});
for(const provider of ['anex','andromeda']){
 const source=provider==='anex'?directAnex:directAndromeda;
 const ref=id=>(provider==='anex'?'anex_online:':'offer_')+id.toString(16).padStart(64,'0');
 const ids=Array.from({length:20},(_,index)=>index+1);
 function page(body,offerIds){
  const value=source(body);
  value.data.hotels=offerIds.map((id,index)=>source(body,{offerRef:ref(id),localId:101+index}).data.hotels[0]);
  return value;
 }
 function setup(reply,digest){
  const route=provider==='anex'?'anex':'native';
  const h=harness({[route]:async(body,signal,calls)=>({response:{ok:true,json:async()=>reply(body,calls.length)}}),
   browserCrypto:{getRandomValues:values=>crypto.webcrypto.getRandomValues(values),subtle:{digest}}});
  return {h,requests:provider==='anex'?h.anexCalls:h.nativeCalls};
 }
 test(provider+' admits a bounded set of concurrent digests across hotels and preserves source order',async()=>{
  const gates=[];
  const {h,requests}=setup(body=>page(body,ids),async(algorithm,bytes)=>{
   const gate=defer();gates.push(gate);await gate.promise;return crypto.createHash('sha256').update(bytes).digest();
  });
  await h.start();
  assert.equal(gates.length,16);assert.equal(h.latest().length,0);
  gates.slice().reverse().forEach(gate=>gate.resolve());
  await waitFor(()=>gates.length===ids.length,'remaining digests must run after the first batch');
  assert.equal(h.latest().length,0,'an incomplete page cannot publish offers');
  gates.slice(16).reverse().forEach(gate=>gate.resolve());
  await waitFor(()=>h.latest().length===ids.length,'the first valid provider page must publish without a TV poll');
  const offers=h.latest().flatMap(hotel=>hotel.offers);
  assert.deepEqual(Array.from(offers,offer=>offer.raw.offerRef),ids.map(ref));
  assert.deepEqual(Array.from(offers,offer=>offer.raw.offerIdentityDigest),ids.map(id=>hash(ref(id))));
  assert.equal(requests.length,1);assert.equal(h.calls.filter(call=>call.action==='search_status').length,0);
 });
 for(const fault of ['duplicate','bad currency','missing offer','digest failure'])test(provider+' rejects the entire page on a late '+fault,async()=>{
  const {h,requests}=setup(body=>{
   const value=page(body,fault==='duplicate'?[...ids.slice(0,-1),ids[0]]:ids);
   if(fault==='bad currency')value.data.hotels.at(-1).tours[0].price.currency='USD';
   if(fault==='missing offer')delete value.data.hotels.at(-1).tours[0];
   return value;
  },async(algorithm,bytes)=>{
   if(fault==='digest failure'&&Buffer.from(bytes).toString()===ref(ids.at(-1)))throw Error('digest unavailable');
   return crypto.createHash('sha256').update(bytes).digest();
  });
  await h.start();await waitFor(()=>h.events.some(e=>e.type==='provider'&&e.provider===provider&&e.status==='error'),'page validation must fail');
  assert(!h.events.some(e=>e.type==='results'&&e.hotels.length));assert.equal(requests.length,1);
 });
 for(const count of [7,20])test(provider+' discards an obsolete '+count+'-offer page during digest verification',async()=>{
  const hold=defer(),started=[];
  const {h,requests}=setup((body,call)=>page(body,call===1?ids.slice(0,count):[99]),async(algorithm,bytes)=>{
   const id=Buffer.from(bytes).toString();started.push(id);if(id!==ref(99))await hold.promise;
   return crypto.createHash('sha256').update(bytes).digest();
  });
  await h.start();assert.equal(started.length,Math.min(count,16));
  await h.start();await waitFor(()=>h.latest().some(hotel=>hotel.offers.some(offer=>offer.raw.offerRef===ref(99))),'new page must publish independently');
  const settled=h.events.length;hold.resolve();await flush();
  assert.deepEqual(started,[...ids.slice(0,Math.min(count,16)),99].map(ref));
  assert.equal(h.events.length,settled,'obsolete verification must not touch the new inventory');
  assert.deepEqual(Array.from(h.latest().flatMap(hotel=>hotel.offers),offer=>offer.raw.offerRef),[ref(99)]);
  assert.equal(requests.length,2);
 });
}
test('independent pages do not restart the same ANEX search identity at an identical clock',async()=>{
 // One shared-session fixture models the accepted integer/window contract, not
 // PHP execution. Distinct entropy makes the old page-local counter fail reliably.
 let initial;const admitted=[],skipped=[];
 const anex=async body=>{
  assert.equal(body.action,'search');assert(Number.isInteger(body.generation)&&body.generation>0&&body.generation<=2147483647);
  const window=body.params.dateFrom+':'+body.params.dateTo;
  if(initial?.generation===body.generation&&initial.window!==window){
   skipped.push(body);return {response:{ok:true,json:async()=>({ok:true,data:{provider:'anex',generation:body.generation,
    date_range:{from:body.params.dateFrom,to:body.params.dateTo},hotels:[],pages_read:0,first_page_only:true,skipped:true,skip_reason:'initial_week_only'}})}};
  }
  initial={generation:body.generation,window};admitted.push(body);
  return {response:{ok:true,json:async()=>directAnex(body)}};
 };
 const page=entropy=>harness({anex,clock:()=>1792590000000,browserCrypto:{subtle:crypto.webcrypto.subtle,
  getRandomValues(values){values.fill(entropy);return values;}}});
 const a=page(0),b=page(0xffffffff);
 await a.start();await a.poll();assert(a.providers().includes('anex'));
 const next={...trip,from:'2026-10-06',to:'2026-10-12'};
 await b.data.search(next,event=>b.events.push(event));await flush();await b.poll();
 assert.notEqual(a.anexCalls[0].generation,b.anexCalls[0].generation,'independent pages need independent namespaces');
 assert(b.providers().includes('anex'),'the second page retains its own initial ANEX offers');
 assert.equal(admitted.length,2);assert.equal(skipped.length,0);
 assert.deepEqual(Object.keys(b.anexCalls[0]).sort(),['action','generation','params'],'no new backend contract field');
});
for(const entropy of [0,0xffffffff])test('page search lifecycle stays positive int31 and invalidates prior offers: entropy '+entropy,async()=>{
 const h=harness({anex:body=>({response:{ok:true,json:async()=>directAnex(body)}}),
  browserCrypto:{subtle:crypto.webcrypto.subtle,getRandomValues(values){values.fill(entropy);return values;}}});
 await h.start();await h.poll();const previous=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
 h.data.stop();await h.start();await h.poll();
 const generations=h.anexCalls.map(body=>body.generation);assert.equal(new Set(generations).size,2);
 assert(generations.every(value=>Number.isInteger(value)&&value>0&&value<=2147483647));
 const sent=h.anexCalls.length;await assert.rejects(h.data.expandAnexGroup(previous),/нельзя конкретизировать/);
 assert.equal(h.anexCalls.length,sent,'previous-page-lifecycle selection cannot authorize supplier work');
});
test('TV-only pages remain usable without Web Crypto',async()=>{
 const h=harness({browserCrypto:null});await h.start();await h.poll();
 assert.deepEqual(h.providers(),['tourvisor']);assert.equal(h.anexCalls.length,0);
});
for(const mode of ['http','quota','invalid-json','missing-data','false-data','injection','transport','projection','empty','success','aborted'])test('SAMO ordinary search diagnostic '+mode,async()=>{
 const secret='PRIVATE-RESPONSE-AND-URL';
 const h=harness({native:async body=>{
  if(mode==='transport')throw new Error(secret);
  if(mode==='aborted')throw new DOMException(secret,'AbortError');
  const payload=directAndromeda(body,{empty:mode==='empty'});
  if(mode==='missing-data')delete payload.data;
  if(mode==='false-data')payload.data=false;
  if(mode==='projection')payload.data.generation++;
  if(mode==='http'||mode==='quota'||mode==='injection')return {response:{ok:false,status:mode==='quota'?429:502,json:async()=>({ok:false,error:mode==='quota'?'monthly_quota_exhausted':mode==='injection'?secret:'supplier_unavailable',raw:secret})}};
  return {response:{ok:true,status:200,json:async()=>{if(mode==='invalid-json')throw Error(secret);return payload;}}};
 }});
 await h.start();await h.poll();await flush();
 assert.equal(h.nativeCalls.length,1,'diagnostics must not retry or drain the source');
 const logs=h.searchLogs.map(s=>JSON.parse(s.slice('[AnyTour search] '.length)));
 assert.doesNotMatch(JSON.stringify(logs),/PRIVATE|offer_|search_ref|generation|params|FICTIONAL/);
 if(mode==='aborted'){assert.equal(logs.length,0);return;}
 assert.equal(logs.length,1);
 if(mode==='empty'||mode==='success'){
  assert.equal(logs[0].action,'page');assert.equal(logs[0].pagesLoaded,1);
  assert.equal(logs[0].receivedOffers,mode==='empty'?0:1);assert.equal(logs[0].visibleOffers,mode==='empty'?0:1);
 }else{
  assert.deepEqual(logs[0],{provider:'andromeda',action:'initial',phase:mode==='transport'?'request':mode==='projection'?'projection':'response',
   httpStatus:mode==='transport'||mode==='projection'?0:mode==='quota'?429:mode==='http'||mode==='injection'?502:200,
   code:mode==='transport'?'transport_error':mode==='projection'?'invalid_result':mode==='http'?'supplier_unavailable':mode==='quota'?'monthly_quota_exhausted':'invalid_response'});
  assert.equal(h.latest().flatMap(hotel=>hotel.offers).filter(o=>o.provider==='andromeda').length,0);
  assert.equal(h.events.filter(e=>e.type==='provider'&&e.provider==='andromeda').at(-1).status,'error','invalid source must terminate instead of staying in loading');
 }
});
for(const mode of ['complete','http-error','wrong-offer','verified','malformed','stopped'])test('ANEX independent flight continuation '+mode,async()=>{
 const groupRef='anex_online:'+'b'.repeat(64),searchRef='a'.repeat(32);let verification=false,releaseFlights=null;
 const h=harness({anex:async body=>{
  let value;
  if(body.action==='search')value=directAnex(body,{offerRef:groupRef,localId:101,searchRef:verification?searchRef:'a'.repeat(32)});
  if(body.action==='expand')value=expandedAnex(body,{groupRef,searchRef,localId:101});
  if(body.action==='offer')value=currentAnexConcrete(body);
  if(body.action==='additional_prices')value={ok:true,data:{...body,provider:'anex',status:'additional_prices',selection_state:'disabled',additional_prices:{application_state:'unknown',arithmetic_applied:false,rows:[]}}};
  if(body.action==='flights'){
   value={ok:true,data:{...body,provider:'anex',status:'flights',selection_state:'disabled',flights:{provider:'anex',selected:false,final_price_verified:false,included_in_search_price_verified:false,truncated:false,routes:[]}}};
   if(mode==='http-error')return {response:{ok:false,status:502,json:async()=>({ok:false})}};
   if(mode==='wrong-offer')value.data.offer_ref='anex_online:'+'9'.repeat(64);
   if(mode==='verified')value.data.flights.final_price_verified=true;
   if(mode==='malformed')value.data.flights.routes=[{options:[{}]}];
   if(mode==='stopped')await new Promise(resolve=>releaseFlights=resolve);
  }
  return {response:{ok:true,status:200,json:async()=>value}};
 }});
 canonicalMeals(h);await h.start();await h.poll();const group=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');verification=true;
 const concrete=(await h.data.expandAnexGroup(group)).offers[0];
 await assert.rejects(h.data.verifyAnexFlights(concrete),/Сначала/);
 await h.data.verifyAnexConcrete(concrete);
 await assert.rejects(h.data.verifyAnexAdditional(concrete),/применимый расчёт/);
 const before=h.anexCalls.length,pending=h.data.verifyAnexFlights(concrete);
 if(mode==='stopped'){
  await waitFor(()=>releaseFlights!==null,'one pending flight read');h.data.stop();releaseFlights();await assert.rejects(pending,/изменились/);
 }else if(mode==='complete'){
  const result=await pending;assert.equal(result.finalPriceVerified,false);assert.equal(result.selected,false);assert.equal(result.routes.length,0);
  assert.strictEqual(await h.data.verifyAnexFlights(concrete),result,'reopening uses immutable completed receipt');
 }else {await assert.rejects(pending);await assert.rejects(h.data.verifyAnexFlights(concrete),/уже запрашивались/);}
 assert.equal(h.anexCalls.length,before+1,'empty APD permits exactly one independent flight read');
 const request=h.anexCalls.at(-1);assert.equal(request.action,'flights');assert.equal(request.offer_ref,concrete.raw.offerRef);assert.equal(request.search_ref,concrete.raw.searchRef);
 h.data.stop();await assert.rejects(h.data.verifyAnexFlights(concrete),/Сначала/);
});
const observed=(q,price=97500)=>{const childAges=String(q.childs||'').trim()?String(q.childs).split(',').map(Number).sort((a,b)=>a-b):[],regionIds=[...new Set((q.regionIds||[]).map(Number))].sort((a,b)=>a-b);return {ok:true,source:'latest-known-exact-segments-from-anytour-first-party-observations',cachedPriceIsFinal:false,currency:'RUB',mealPlanIds:q.mealPlanIds||[],adults:Number(q.adults),childrenCount:childAges.length,childAges,childAgesSignature:childAges.join(','),departureId:Number(q.departureId),countryId:Number(q.countryId),regionId:regionIds.length===1?regionIds[0]:null,regionIds,dateFrom:q.dateFrom,dateTo:q.dateTo,nightsFrom:Number(q.nightsFrom),nightsTo:Number(q.nightsTo),series:[{date:q.dateFrom,observed:true,minPrice:price}]};};
function canonicalMeals(h){
 h.data.catalog.meals.splice(0,h.data.catalog.meals.length,
  {id:3,name:'BB'},{id:4,name:'HB'},{id:7,name:'AI'},{id:9,name:'UAI'});
 h.data.catalog.mealPlans.splice(0,h.data.catalog.mealPlans.length,
  {id:2,code:'breakfast',nameRu:'Завтраки',nativeIds:['3']},
  {id:3,code:'half-board',nameRu:'Полупансион',nativeIds:['4']},
  {id:7,code:'all-inclusive',nameRu:'Всё включено',nativeIds:['7']},
  {id:8,code:'ultra-all-inclusive',nameRu:'Ультра всё включено',nativeIds:['9']});
 h.data.catalog.mealPlanAvailable=true;
}
test('known TV native meal and empty projections do not wait on the legacy menu',async()=>{
 const legacy=defer(),rows=live();rows[0].tours[0].meal={id:7,name:'Premium AI'};
 const h=harness({emptyPublic:true,publicResults:()=>rows,anex:()=>{},
  departures:()=>[{id:1,name:'Москва'}],api:action=>action==='meals'?legacy.promise:undefined,
  mealCatalogue:body=>canonicalMealCatalogue(body.provider)
 });
 await h.data.init();await h.start();
 assert.equal(h.data.needsOfferMeals([]),false);
 assert.equal(h.data.needsOfferMeals([{tours:[]}]),false);
 assert.equal(h.data.needsOfferMeals(live()),true);
 const polling=h.poll();
 try{
  await waitFor(()=>h.providers().includes('tourvisor'),'TV offers must publish with a canonical native ID');
  assert.equal(h.latest().flatMap(row=>row.offers).find(o=>o.provider==='tourvisor').mealPlanId,7);
 }finally{legacy.resolve([{id:7,name:'AI'}]);}
 await polling;
});
test('empty public form warms local choices once and both searches start before offer dictionaries resolve',async()=>{
 const cities=defer(),legacy=defer(),anexPlans=defer();
 let cityReads=0;
 const h=harness({emptyPublic:true,anex:()=>{},
  departures:()=>{cityReads++;return cities.promise;},
  api:action=>action==='meals'?legacy.promise:undefined,
  mealCatalogue:body=>body.provider==='anex'?anexPlans.promise:canonicalMealCatalogue(body.provider)
 });
 const plans=()=>h.mealCatalogCalls.map(call=>call.body.provider);
 await flush();
 assert.equal(cityReads,1);
 assert.deepEqual(plans(),['tourvisor']);
 assert.equal(h.destinationCalls.length,0);
 cities.resolve([{id:1,name:'Москва'}]);
 await flush();
 assert.deepEqual(h.destinationCalls.map(call=>call.params.departureId),['1'],'countries start before app init');
 assert.equal((await h.data.init()).origin,'Москва');
 assert.equal(cityReads,1);assert.equal(h.destinationCalls.length,1);
 assert.deepEqual(plans(),['tourvisor']);assert.equal(h.calls.length,0);assert.equal(h.anexCalls.length,0);
 const starting=h.start();
 await flush();
 assert.deepEqual(plans(),['tourvisor','anex']);
 assert.deepEqual(h.calls.map(call=>call.action),['meals','tv_token','tv_search']);
 assert.deepEqual(h.anexCalls.map(call=>call.action),['search']);
 await starting;
 const polling=h.poll();
 await flush();
 assert.equal(h.calls.at(-1).action,'tv_results');
 assert.equal(h.latest().length,0,'legacy labels are needed only at projection');
 legacy.resolve([{id:7,name:'AI'}]);
 await waitFor(()=>h.providers().includes('tourvisor'),'TV offers must publish while ANEX mapping is pending');
 assert.deepEqual(h.providers(),['tourvisor']);
 anexPlans.resolve(canonicalMealCatalogue('anex'));
 await polling;
 assert.deepEqual(h.providers(),['anex','tourvisor']);
 for(const offer of h.latest().flatMap(row=>row.offers))assert.equal(offer.mealPlanId,7);
});
test('cold init overlaps independent catalogues and only the latest origin becomes ready',async()=>{
 const cities=defer(),meals=defer(),plans=defer(),oldCountries=defer();
 let cityReads=0;
 const h=harness({
  departures:()=>{cityReads++;return cities.promise;},
  api:action=>{assert.equal(action,'meals');return meals.promise;},
  mealCatalogue:async body=>{await plans.promise;return canonicalMealCatalogue(body.provider);},
  destinations:(action,params)=>{assert.equal(action,'countries');if(params.departureId==='1')return oldCountries.promise;},
 });
 const first=h.data.init('Москва');
 await flush();
 assert.deepEqual(h.mealCatalogCalls.map(call=>call.body.provider),['tourvisor','anex']);
 assert.equal(h.calls.length,0,'no upstream catalogue call while the departure is unknown');
 assert.equal(h.destinationCalls.length,0);
 cities.resolve([{id:1,name:'Москва'},{id:2,name:'Казань'}]);
 await flush();
 assert.deepEqual(h.calls.map(call=>call.action),['meals']);
 assert.equal(h.destinationCalls[0].params.departureId,'1','country read starts with both kinds of meals still pending');
 let ready=false;
 const latest=h.data.init('Казань').then(catalog=>{ready=true;return catalog;});
 meals.resolve([{id:7,name:'AI'}]);
 await flush();
 assert.deepEqual(h.destinationCalls.map(call=>call.params.departureId),['1','2']);
 assert.equal(ready,false,'restored meal filters must wait for canonical provider identities');
 plans.resolve();
 assert.equal((await latest).origin,'Казань');
 oldCountries.reject(Error('old origin failed'));
 assert.equal(await first,null,'an obsolete country failure cannot replace the current origin or its status');
 assert.equal(cityReads,1);
 assert.deepEqual(h.calls.map(call=>call.action),['meals']);
 assert.equal(h.mealCatalogCalls.length,2);
 assert.equal(h.data.catalog.mealPlanAvailable,true);
});
test('departure failure spends no meal API call and late local reads cannot overwrite a retry',async()=>{
 const stale=defer();
 let retry=false;
 const h=harness({
  departures:()=>retry?[{id:1,name:'Москва'}]:[],
  api:action=>{if(action==='departures')return [];if(action==='meals')return [{id:7,name:'AI'}];},
  mealCatalogue:async body=>{if(!retry){await stale.promise;return null;}return canonicalMealCatalogue(body.provider);},
 });
 await assert.rejects(h.data.init(),/города вылета/);
 assert.deepEqual(h.calls.map(call=>call.action),['departures']);
 assert.equal(h.destinationCalls.length,0);
 retry=true;
 assert.equal((await h.data.init()).origin,'Москва');
 stale.resolve();
 await flush();
 assert.equal(h.data.catalog.mealPlanAvailable,true);
 assert.deepEqual(h.calls.map(call=>call.action),['departures','meals']);
 assert.equal(h.destinationCalls.length,1);
});
test('late resorts from a previous country catalogue cannot replace a current in-flight read',async()=>{
 const gates=[defer(),defer()];
 let regionReads=0;
 const h=harness({destinations:action=>{if(action==='regions')return gates[regionReads++].promise;}});
 const previous=h.data.regions('4');
 await h.data.countries('Москва');
 const current=h.data.regions('4');
 assert.equal(regionReads,2);
 const resort=name=>[{id:21,kind:'region',parentId:4,name,tourvisorIds:['21']}];
 gates[0].resolve(resort('Прежний'));
 await previous;
 assert.equal(h.data.catalog.regions['4'],undefined);
 const same=h.data.regions('4');
 assert.equal(regionReads,2,'the previous completion leaves the current deduplication entry intact');
 gates[1].resolve(resort('Текущий'));
 assert.equal((await current)[0].name,'Текущий');
 assert.equal((await same)[0].name,'Текущий');
 assert.equal(h.data.catalog.regions['4'][0].name,'Текущий');
});
test('init loads canonical meal authority through the exposed LOCAL reader action',async()=>{
 const h=harness({api:(action)=>{
  if(action==='meals')return [{id:3,name:'BB'},{id:4,name:'HB'},{id:7,name:'AI'},{id:9,name:'UAI'}];
 }});
 h.data.catalog.mealPlans.splice(0);h.data.catalog.mealPlanAvailable=false;h.data.catalog.mealPlanRevision=null;
 await h.data.init('Москва');
  assert.equal(h.mealCatalogCalls.length,2,'each provider reads its own accepted canonical mappings');
 assert.deepEqual(JSON.parse(JSON.stringify(h.mealCatalogCalls[0].body)),{action:'meal_catalog',provider:'tourvisor',scopeKey:'global'});
  assert.deepEqual(JSON.parse(JSON.stringify(h.mealCatalogCalls[1].body)),{action:'meal_catalog',provider:'anex',scopeKey:'global'});
 assert.equal(h.mealCatalogCalls[0].headers['X-Requested-With'],'AnyTourSearch3');
 assert.equal(h.mealCatalogCalls[0].headers['Content-Type'],'application/json');
 assert.equal(h.data.catalog.mealPlanAvailable,true);
 assert.deepEqual(Array.from(h.data.catalog.mealPlans,p=>[p.id,p.code,p.nameRu,[...p.nativeIds]]),[
  [2,'breakfast','Завтраки',['3']],[3,'half-board','Полупансион',['4']],
  [7,'all-inclusive','Всё включено',['7']],[8,'ultra-all-inclusive','Ультра всё включено',['9']]
 ]);
  assert.equal(h.anexCalls.length,0,'catalogue initialization starts no supplier search');
  assert.equal(h.calls.filter(call=>call.action==='search_start').length,0);
});
function breakfastAnex(body){
 const value=body.action==='expand'?expandedAnex(body):directAnex(body);
 value.data.hotels[0].tours.forEach(t=>{t.meal='BB';});
 return {response:{ok:true,json:async()=>value}};
}
for(const accepted of [true,false])test((accepted?'accepted ANEX native mapping':'explicit ANEX code policy')+' gives group and concrete breakfast the same numeric facet as Tourvisor',async()=>{
 const anexCatalogue=accepted?canonicalMealCatalogue('anex'):unmappedAnexMealCatalogue(),beforeCatalogue=JSON.stringify(anexCatalogue);
 const h=harness({mealCatalogue:body=>body.provider==='anex'?anexCatalogue:canonicalMealCatalogue(body.provider),anex:breakfastAnex,api:action=>{
  if(action==='meals')return [{id:3,name:'BB'},{id:4,name:'HB'},{id:7,name:'AI'},{id:9,name:'UAI'}];
  if(action==='search_results'){const rows=live();rows[0].tours[0].meal={id:3,name:'BB'};return rows;}
 }});
 await h.data.init();await h.start();await h.poll();
 const offers=h.latest().flatMap(row=>row.offers),group=offers.find(o=>o.provider==='anex'),tv=offers.find(o=>o.provider==='tourvisor');
 assert.equal(group.mealPlanId,2);assert.equal(group.mealPlanCode,'breakfast');assert.equal(group.mealFacet,'Завтраки');
 assert.equal(tv.mealPlanId,group.mealPlanId,'different supplier native values resolve the same accepted plan');
 assert.equal(h.data.supplierScope({meals:['Завтраки']}).meal,'3','ANEX BB never replaces Tourvisor native request identity');
 assert.equal(group.total,1490000);assert.equal(group.room,'STANDARD');assert.equal(group.raw.anexKind,'group_minimum');
 assert.equal(group.raw.searchMealPlanSource,accepted?'anytour-search-meal-v1':'anex-explicit-meal-code-v1');
 assert.equal(group.raw.searchMealPlanRevision,anexCatalogue.revision);
 const concrete=await h.data.expandAnexGroup(group);
 assert.equal(concrete.offers.length,2);
 for(const offer of concrete.offers){
  assert.equal(offer.mealPlanId,2);assert.equal(offer.mealPlanCode,'breakfast');assert.equal(offer.mealFacet,'Завтраки');
  assert.equal(offer.meal,'Завтраки');assert.equal(offer.raw.anexKind,'concrete');assert.equal(offer.day,group.day);assert.equal(offer.nights,group.nights);
  assert.equal(offer.raw.searchMealPlanSource,group.raw.searchMealPlanSource);assert.equal(offer.raw.searchMealPlanRevision,anexCatalogue.revision);
 }
 assert.deepEqual(h.anexCalls.map(call=>call.action),['search','expand'],'mapping reads do not replay supplier operations');
 assert.equal(JSON.stringify(anexCatalogue),beforeCatalogue,'source classification never writes or synthesizes native mappings');
});
for(const [name,mutate] of [
 ['unavailable with contradictory native relations',value=>{value.available=false;}],
 ['missing native relation',value=>{value.plans.forEach(plan=>plan.nativeIds=[]);} ],
 ['another provider',value=>{value.provider='tourvisor';}],
 ['another scope',value=>{value.scopeKey='operator:123';}],
 ['missing revision',value=>{value.revision=null;}],
 ['duplicate native identity',value=>{value.plans[2].nativeIds.push('BB');}],
 ['duplicate code',value=>{value.plans[2].code='breakfast';}],
 ['canonical definition conflict',value=>{value.plans[0].nameRu='Different canonical definition';}]
])test('ANEX breakfast stays unclassified through group and concrete when mapping is '+name,async()=>{
 const h=harness({anex:breakfastAnex,mealCatalogue:body=>{
  const value=canonicalMealCatalogue(body.provider);if(body.provider==='anex')mutate(value);return value;
 }});
 await h.data.init();assert.equal(h.data.catalog.mealPlanAvailable,true,'ANEX mapping failure preserves Tourvisor authority');
 await h.start();await h.poll();const group=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
 const concrete=await h.data.expandAnexGroup(group);
 for(const offer of [group,...concrete.offers]){
  assert.equal(offer.mealPlanId,null);assert.equal(offer.mealFacet,'');assert.equal(offer.meal,'Завтраки','display translation cannot invent canonical identity');
 }
 assert.deepEqual(h.anexCalls.map(call=>call.action),['search','expand']);
});
for(const native of ['3','On Request','High Class All Inclusive','Soft AI'])test('accepted ANEX mapping never guesses plan from unmapped native '+native,async()=>{
 const h=harness({mealCatalogue:body=>canonicalMealCatalogue(body.provider),anex:body=>{
  const value=directAnex(body);value.data.hotels[0].tours[0].meal=native;return {response:{ok:true,json:async()=>value}};
 }});
 await h.data.init();await h.start();await h.poll();const offer=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
 assert.equal(offer.mealPlanId,null);assert.equal(offer.mealFacet,'','TV native IDs and supplier display aliases grant no ANEX authority');
});
test('accepted ANEX UAI mapping stays separate from all-inclusive',async()=>{
 const h=harness({mealCatalogue:body=>canonicalMealCatalogue(body.provider),anex:body=>{
  const value=directAnex(body);value.data.hotels[0].tours[0].meal='UAI';return {response:{ok:true,json:async()=>value}};
 }});
 await h.data.init();await h.start();await h.poll();const offer=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
 assert.equal(offer.mealPlanId,8);assert.equal(offer.mealPlanCode,'ultra-all-inclusive');assert.notEqual(offer.mealPlanId,7);
});
test('Tourvisor meal catalogue failure does not remove independently accepted ANEX mapping',async()=>{
 const h=harness({anex:breakfastAnex,mealCatalogue:body=>{
  if(body.provider==='tourvisor')throw Error('Fictional catalogue unavailable');return canonicalMealCatalogue(body.provider);
 }});
 await h.data.init();assert.equal(h.data.catalog.mealPlanAvailable,false);
 await h.start();await h.poll();const group=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
 assert.equal(group.mealPlanId,2);assert.equal(group.mealFacet,'Завтраки');
});
for(const [native,id,code] of [['RO',1,'no-meals'],['BB',2,'breakfast'],['HB',3,'half-board'],['FB',5,'full-board'],['AI',7,'all-inclusive'],['UAI',8,'ultra-all-inclusive']])test('explicit ANEX code policy classifies only the exact standard code '+native,async()=>{
 const h=harness({mealCatalogue:body=>body.provider==='anex'?unmappedAnexMealCatalogue():canonicalMealCatalogue(body.provider),anex:body=>{
  const value=directAnex(body);value.data.hotels[0].tours[0].meal=native;return {response:{ok:true,json:async()=>value}};
 }});
 await h.data.init();await h.start();await h.poll();const offer=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
 assert.equal(offer.mealPlanId,id);assert.equal(offer.mealPlanCode,code);assert.equal(offer.raw.searchMealPlanSource,'anex-explicit-meal-code-v1');
});
for(const native of ['bb',' BB ','Breakfast','BB - Premium','Завтраки','AO','3','On Request','High Class All Inclusive','Soft AI'])test('explicit ANEX code policy rejects display aliases and unknown native '+JSON.stringify(native),async()=>{
 const h=harness({mealCatalogue:body=>body.provider==='anex'?unmappedAnexMealCatalogue():canonicalMealCatalogue(body.provider),anex:body=>{
  const value=directAnex(body);value.data.hotels[0].tours[0].meal=native;return {response:{ok:true,json:async()=>value}};
 }});
 await h.data.init();await h.start();await h.poll();const offer=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
 assert.equal(offer.mealPlanId,null);assert.equal(offer.mealFacet,'');assert.equal(offer.raw.searchMealPlanSource,undefined);
});
for(const [name,mutate] of [
 ['foreign provider',value=>{value.provider='tourvisor';}],
 ['foreign scope',value=>{value.scopeKey='operator:123';}],
 ['invalid revision',value=>{value.revision=null;}],
 ['duplicate canonical code',value=>{value.plans[6].code='breakfast';}],
 ['contradictory native relation',value=>{value.plans[1].nativeIds=['BB'];}],
 ['conflicting canonical definition',value=>{value.plans[1].nameRu='Another definition';}],
 ['conflicting canonical ID',value=>{value.plans[1].id=202;}]
])test('explicit ANEX code policy refuses '+name,async()=>{
 const h=harness({anex:breakfastAnex,mealCatalogue:body=>{
  if(body.provider!=='anex')return canonicalMealCatalogue(body.provider);const value=unmappedAnexMealCatalogue();mutate(value);return value;
 }});
 await h.data.init();await h.start();await h.poll();const group=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
 assert.equal(group.mealPlanId,null);assert.equal(group.raw.searchMealPlanSource,undefined);
});
test('explicit ANEX code policy reads the canonical ID from its own catalogue independently of Tourvisor',async()=>{
 const h=harness({anex:breakfastAnex,mealCatalogue:body=>{
  if(body.provider==='tourvisor')throw Error('Fictional catalogue unavailable');
  const value=unmappedAnexMealCatalogue();value.plans[1].id=202;return value;
 }});
 await h.data.init();assert.equal(h.data.catalog.mealPlans.length,0);
 await h.start();await h.poll();const group=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
 assert.equal(group.mealPlanId,202);assert.equal(group.mealPlanCode,'breakfast');assert.equal(group.raw.searchMealPlanSource,'anex-explicit-meal-code-v1');
 const concrete=await h.data.expandAnexGroup(group);assert.ok(concrete.offers.every(o=>o.mealPlanId===202));
});
test('canonical mealPlanId owns top-level taxonomy while raw meal stays detail',async()=>{
 const h=harness();canonicalMeals(h);
 const rows=h.data.project([{id:101,anytourHotelId:501,name:'FICTIONAL HOTEL 101',category:5,rating:4.7,images:[],tours:[
  {id:'mapped',provider:'tourvisor',price:150000,date:trip.from,nights:7,meal:{id:7,name:'Premium All Inclusive'},roomType:'STANDARD',operator:{name:'ANEX'}},
  {id:'unknown',provider:'tourvisor',price:160000,date:trip.from,nights:7,meal:{name:'On Request'},roomType:'STANDARD',operator:{name:'ANEX'}},
  {id:'local-plan',provider:'andromeda',price:170000,date:trip.from,nights:7,meal:{name:'Local&Healthy Ultra All Inclusive'},
   searchMealPlan:{id:8,code:'ultra-all-inclusive',nameRu:'Ультра всё включено'},roomType:'STANDARD',operator:{name:'FUN&SUN'}}
 ]}],trip);
 assert.equal(rows.length,1);
 const [mapped,unknown,localPlan]=rows[0].offers;
 assert.equal(mapped.mealPlanId,7);assert.equal(mapped.mealFacet,'Всё включено');assert.equal(mapped.meal,'Всё включено');
 assert.equal(mapped.mealRaw,'Premium All Inclusive','raw wording is retained separately from facet identity');
 assert.equal(unknown.mealPlanId,null);assert.equal(unknown.mealFacet,'');assert.equal(unknown.meal,'On Request','unknown raw fact remains detail only');
 assert.equal(localPlan.mealPlanId,8);assert.equal(localPlan.mealFacet,'Ультра всё включено');
 assert.equal(localPlan.mealRaw,'Local&Healthy Ultra All Inclusive');
 assert.equal(h.data.mealPlan({provider:'tourvisor',meal:{id:7,name:'anything'}},'tourvisor').id,7,'reviewed native ID is authoritative');
 assert.equal(h.data.mealPlan({provider:'tourvisor',meal:{name:'On Request'}},'tourvisor'),null,'raw label never invents a plan');
});
test('common breakfast spellings share the canonical Russian display label',async()=>{
 const h=harness();
 for(const label of ['BB','Breakfast','Bed & Breakfast','Bed and Breakfast','Завтраки']){
  assert.equal(h.data.meal(label),'Завтраки',label+' must not create a separate live facet');
 }
});
test('explicit no-meal spellings share the canonical Russian display label',async()=>{
 const h=harness();
 for(const label of ['RO','AO','Room Only','Accommodation Only','No Meal','Без питания','Без питания (Room only)']){
  assert.equal(h.data.meal(label),'Без питания',label+' must not create a separate live facet');
 }
});
test('explicit ultra-all spellings share the canonical Russian display label',async()=>{
 const h=harness();
 for(const label of ['UAI','Ultra All','Ultra All Inclusive','Ультра всё включено']){
  assert.equal(h.data.meal(label),'Ультра всё включено',label+' must not create a separate live facet');
 }
 assert.equal(h.data.meal('High Class All Inclusive'),'High Class All Inclusive','branded meal names stay raw without reviewed identity');
});
test('supplier meal scope uses reviewed canonical native IDs, not aliases',async()=>{
 const h=harness();canonicalMeals(h);
 const scope=filters=>h.data.supplierScope(filters);
 const covered=(previous,next)=>h.data.supplierScopeCovered(previous,next);
 const exact=scope({stars:[4],meals:['Полупансион']});
 assert.equal(exact.hotelCategory,'4');assert.equal(exact.meal,'4');
 assert.equal(h.data.params(trip,[],{meals:['Всё включено']}).meal,'7');
 assert.equal(h.data.params(trip,[],{meals:['Всё включено','Полупансион']}).meal,'','multi-plan OR stays broad upstream');
 h.data.catalog.mealPlans.find(p=>p.id===7).nativeIds=['7','70'];
 assert.equal(scope({meals:['Всё включено']}).meal,'','several reviewed native IDs stay broad upstream');
 assert.equal(covered(scope({stars:[4,5]}),scope({stars:[4]})),true);
 assert.equal(covered(scope({meals:['Полупансион']}),scope({})),false,'removing an exact upstream meal requires a broader search');
 assert.throws(()=>scope({meals:['Room Only']}),/канонического справочника/,'raw labels cannot enter supplier meal scope');
});
test('operator labels collapse known cross-provider aliases without touching source identity',async()=>{
 const h=harness();
 assert.equal(h.data.operator('Biblio Globus'),'Библио-Глобус');
 assert.equal(h.data.operator('Библио-Глобус'),'Библио-Глобус');
 assert.equal(h.data.operator('Intourist'),'Интурист');
 assert.equal(h.data.operator('Интурист'),'Интурист');
 assert.equal(h.data.operator('FUN SUN'),'FUN&SUN');
 assert.equal(h.data.operator('FUN&SUN (RU)'),'FUN&SUN');
 assert.equal(h.data.operator('Coral'),'Coral Travel');
 assert.equal(h.data.operator('Pegas Touristik'),'Pegas Touristik');
 assert.equal(h.data.operator('LOTI'),'LOTI');
});
test('hotel projection keeps parent region and displays the more specific subregion',async()=>{
 const h=harness();
 const rows=h.data.project([{id:101,anytourHotelId:501,name:'FICTIONAL HOTEL 101',category:5,rating:4.7,
  region:{name:'Анталья'},subRegion:{name:'Сиде'},images:[],tours:[{id:'geo-1',provider:'tourvisor',price:150000,date:trip.from,nights:7,meal:{name:'AI'},roomType:'STANDARD',operator:{name:'ANEX'}}]}],trip);
 assert.equal(rows.length,1);assert.equal(rows[0].region,'Анталья');assert.equal(rows[0].subRegion,'Сиде');assert.equal(rows[0].resort,'Сиде');
});
test('first search unions direct ANEX once and waits for it before complete',async()=>{
 const gate=defer();const h=harness({anex:async body=>{await gate.promise;return {response:{ok:true,json:async()=>directAnex(body)}};}});
 await h.start();assert.equal(h.anexCalls.length,1);assert.equal(h.anexCalls[0].action,'search');
 const completing=h.poll();await flush();assert.equal(h.events.some(e=>e.type==='complete'),false);
 gate.resolve();await completing;await flush();
 assert.deepEqual(h.providers(),['anex','tourvisor']);assert.equal(h.latest().length,1,'same canonical hotel is deduplicated');
 const final=h.events.filter(e=>e.type==='complete').at(-1);assert.equal(final.sources.anex.hotels,1);assert.equal(final.sources.anex.offers,1);
 assert.equal(final.sources.tourvisor.hotels,1);assert.equal(final.union.hotels,1);assert.ok(final.union.offers>=2);
 assert.equal(final.union.hotelsByProvider.anex,1);assert.equal(final.union.hotelsByProvider.tourvisor,1);assert.equal(final.union.providerSets['anex+tourvisor'],1);
 assert.ok(h.events.some(e=>e.type==='provider'&&e.provider==='anex'&&e.status==='complete'));
 await h.data.continueSearch();await flush();assert.equal(h.anexCalls.length,1,'Continue never replays direct ANEX');
});
for(const nativeMeal of ['AI','RO'])test('ANEX retained expansion keeps selected conditions across its original window: '+nativeMeal,async()=>{
 const h=harness({anex:async body=>{
  const value=body.action==='expand'?expandedAnex(body):directAnex(body);
  const tours=value.data.hotels[0].tours;tours.forEach(t=>{t.meal=nativeMeal;});
  if(body.action==='expand')tours.push({...tours[0],offer_ref:'anex_online:'+'3'.repeat(64),checkin:'2026-10-02',price:{amount:'1000000',currency:'RUB'}});
  return {response:{ok:true,json:async()=>value}};
 }});
 canonicalMeals(h);await h.start();await h.poll();
 const group=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');
 const result=await h.data.expandAnexGroup(group);
 assert.equal(result.offers.length,2,'another valid day in the retained first week is excluded from selected conditions');
 assert.ok(result.offers.every(o=>o.day===group.day&&o.nights===group.nights&&o.meal===group.meal));
 assert.deepEqual(h.anexCalls.map(c=>c.action),['search','expand'],'no replacement search or meal lookup');
 if(nativeMeal==='RO')assert.throws(()=>h.data.supplierScope({meals:[group.meal]}),/канонического/,'free-form supplier search still requires canonical meal identity');
});
test('ANEX retained expansion never substitutes a different valid day when the selected day disappears',async()=>{
 const h=harness({anex:async body=>{
  const value=body.action==='expand'?expandedAnex(body):directAnex(body);
  if(body.action==='expand')value.data.hotels[0].tours.forEach(t=>{t.checkin='2026-10-02';});
  return {response:{ok:true,json:async()=>value}};
 }});
 canonicalMeals(h);await h.start();await h.poll();const group=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');
 let failure;await assert.rejects(h.data.expandAnexGroup(group),error=>{failure=error;return error.code==='anex_expand_unconfirmed'&&error.retryable===false&&error.searchFailure?.clientPhase==='projection';});
 await assert.rejects(h.data.expandAnexGroup(group),error=>error===failure,'missing selected day cannot authorize replay');
 assert.deepEqual(h.anexCalls.map(c=>c.action),['search','expand']);
});
test('ANEX expands the retained group without a second initial search or a new generation',async()=>{
 const groupRef='anex_online:'+'b'.repeat(64),searchRef='a'.repeat(32);let initial;
 const h=harness({anex:async body=>{
  if(body.action==='search'){
   // The installed initial-week gate skips narrowed windows in the same generation.
   if(initial&&body.generation===initial.generation&&(body.params.dateFrom!==initial.params.dateFrom||body.params.dateTo!==initial.params.dateTo))
    return {response:{ok:true,json:async()=>({ok:true,data:{provider:'anex',generation:body.generation,date_range:{from:body.params.dateFrom,to:body.params.dateTo},hotels:[],skipped:true,skip_reason:'initial_week_only'}})}};
   initial=structuredClone(body);
   return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101,searchRef})}};
  }
  assert.equal(body.action,'expand');assert.equal(body.generation,initial.generation);
  assert.equal(body.search_ref,searchRef);assert.equal(body.offer_ref,groupRef);assert.equal(body.local_hotel_id,101);
  return {response:{ok:true,json:async()=>expandedAnex(body,{groupRef,searchRef,localId:101})}};
 }});
 canonicalMeals(h);await h.start();await h.poll();
 const offer=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');assert.ok(offer);assert.equal(offer.raw.anexKind,'group_minimum');
 const beforeTourvisor=h.calls.filter(call=>call.action==='search_start').length;
 const result=await h.data.expandAnexGroup(offer);
 assert.equal(h.calls.filter(call=>call.action==='search_start').length,beforeTourvisor,'verification must not launch Tourvisor');
 assert.deepEqual(h.anexCalls.map(call=>call.action),['search','expand'],'one initial search, then the existing selected-offer action');
 assert.equal(h.anexCalls[0].params.dateFrom,trip.from);assert.equal(h.anexCalls[0].params.dateTo,trip.to);
 assert.equal(result.offers[0].raw.searchRef,searchRef,'concrete offers retain the initial server context');
 assert.equal(result.hotelId,offer.hotelId);assert.equal(result.offers.length,2);
 assert.ok(result.offers.every(item=>item.provider==='anex'&&item.raw.anexKind==='concrete'&&item.raw.anexLocalHotelId===101));
});
for(const phase of ['initial','flight-choices','verified','failed'])test('ANEX expansion preserves same-search SAMO '+phase,async()=>{
 const groupRef='anex_online:'+'b'.repeat(64),verifyRef='a'.repeat(32);let verification=false;
 const h=harness({native:async body=>({response:{ok:true,json:async()=>directAndromeda(body)}}),
  andromedaQuote:async body=>({response:{ok:phase!=='failed',status:phase==='failed'?502:200,json:async()=>phase==='failed'
   ?{ok:false,failure_category:'supplier_rejected',failure_stage:'broninit',supplier_code:'1108'}
   :{ok:true,data:phase==='flight-choices'&&body.action==='quote'?andromedaChoice():andromedaVerified()}}}),
  anex:async body=>({response:{ok:true,json:async()=>body.action==='expand'?expandedAnex(body,{groupRef,searchRef:verifyRef})
   :directAnex(body,{offerRef:groupRef,searchRef:verification?verifyRef:'a'.repeat(32)})}})});
 canonicalMeals(h);await h.start();await h.poll();
 const offers=h.latest().flatMap(row=>row.offers),group=offers.find(o=>o.provider==='anex'),samo=offers.find(o=>o.provider==='andromeda');
 let retained;
 if(phase==='failed')await assert.rejects(h.data.verifyAndromeda(samo),error=>error.failureCategory==='supplier_rejected');
 else if(phase!=='initial')retained=await h.data.verifyAndromeda(samo);
 verification=true;await h.data.expandAnexGroup(group);
 if(phase==='failed'){
  await assert.rejects(h.data.verifyAndromeda(samo),error=>error.failureCategory==='supplier_rejected');
  assert.equal(h.andromedaQuoteCalls.length,1,'ANEX must not clear a terminal SAMO attempt or authorize replay');
 }else{
  const selection=phase==='flight-choices'?{provider:'andromeda',outbound_ref:'flight_'+'2'.repeat(32),return_ref:'flight_'+'3'.repeat(32)}:null;
  const result=await h.data.verifyAndromeda(samo,selection);
  assert.equal(result.finalPriceVerified,true,'another provider expansion must not expire a visible SAMO offer');
  if(phase==='verified')assert.strictEqual(result,retained,'completed quote survives opening another provider');
  assert.equal(h.andromedaQuoteCalls.length,phase==='flight-choices'?2:1);
 }
 assert.equal(h.nativeCalls.length,1,'no additional SAMO search');
 assert.equal(h.calls.filter(call=>call.action==='search_start').length,1,'one Tourvisor logical start');
 assert.deepEqual(h.andromedaQuoteCalls[0].params,h.nativeCalls[0].params,'original supplier scope is retained');
 if(phase==='initial'){
  await h.data.continueSearch();await flush();
  assert.equal(h.calls.filter(call=>call.action==='search_continue').length,1,'explicit continuation still belongs to the original search');
  assert.equal(h.calls.filter(call=>call.action==='search_start').length,1,'continuation does not create another search');
 }
 h.data.stop();
 await assert.rejects(h.data.verifyAndromeda(samo),/устарело/);
 const before=h.anexCalls.length;
 await assert.rejects(h.data.expandAnexGroup(group),/нельзя конкретизировать/);
 assert.equal(h.anexCalls.length,before,'old ANEX groups cannot restart after explicit Stop or a changed search');
});
test('duplicate pending ANEX expansion shares one response without aborting or restarting the same group',async()=>{
 const gate=defer(),verifyRef='a'.repeat(32);let verification=false,firstSignal=null;
 const h=harness({anex:async(body,signal)=>{
  if(body.action==='expand'&&!firstSignal){firstSignal=signal;await gate.promise;}
  return {response:{ok:true,json:async()=>body.action==='expand'?expandedAnex(body,{searchRef:verifyRef})
   :directAnex(body,{searchRef:verification?verifyRef:'a'.repeat(32)})}};
 }});
 canonicalMeals(h);await h.start();await h.poll();
 const group=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');verification=true;
 const pending=h.data.expandAnexGroup(group);
 await waitFor(()=>firstSignal!==null,'first expansion reaches its pending response');
 const duplicate=h.data.expandAnexGroup(group);
 assert.equal(firstSignal.aborted,false);assert.deepEqual(h.anexCalls.map(call=>call.action),['search','expand']);
 gate.resolve();const [current,same]=await Promise.all([pending,duplicate]);assert.strictEqual(same,current);assert.equal(current.offers.length,2);
 assert.equal(firstSignal.aborted,false);assert.deepEqual(h.anexCalls.map(call=>call.action),['search','expand']);
 h.data.stop();
});
test('expanded concrete ANEX offer verifies in the same provider session without Tourvisor fallback',async()=>{
 const groupRef='anex_online:'+'b'.repeat(64),verifyRef='a'.repeat(32);let verification=false;
 const h=harness({anex:async body=>{
  if(body.action==='search'&&verification)return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101,searchRef:verifyRef})}};
  if(body.action==='expand')return {response:{ok:true,json:async()=>expandedAnex(body,{groupRef,searchRef:verifyRef,localId:101})}};
  if(body.action==='offer')return {response:{ok:true,status:200,json:async()=>currentAnexConcrete(body)}};
  return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101})}};
 }});
 canonicalMeals(h);await h.start();await h.poll();
 const group=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');verification=true;
 const expanded=await h.data.expandAnexGroup(group),concrete=expanded.offers[0];assert.ok(concrete);
 assert.equal(concrete.raw.anexKind,'concrete');assert.equal(concrete.raw.anexSessionCurrent,true);
 const beforeTourvisor=h.calls.filter(call=>call.action==='search_start').length;
 const current=await h.data.verifyAnexConcrete(concrete);
 assert.equal(h.calls.filter(call=>call.action==='search_start').length,beforeTourvisor,'concrete verification never launches Tourvisor');
 const request=h.anexCalls.at(-1);assert.equal(request.action,'offer');assert.equal(request.generation,concrete.raw.anexGeneration);
 assert.equal(request.search_ref,verifyRef);assert.equal(request.offer_ref,concrete.raw.offerRef);assert.equal(request.local_hotel_id,101);
 assert.equal(current.state,'current');assert.equal(current.currentContextVerified,true);assert.equal(current.finalPriceReady,false);
 assert.equal(current.finalPrice,null);assert.equal(current.finalPriceVerified,false);
});
for(const [action,method] of [['offer','verifyAnexConcrete'],['flights','verifyAnexFlights'],['additional_prices','verifyAnexAdditional']]){
 for(const mode of ['invalid-json','rate-limit','timeout','superseded'])test(`ANEX ${action} preserves protocol, cleanup and ${mode} authority`,async()=>{
  const gate=defer();let target=false,signal=null;
  const h=harness({anex:async(body,requestSignal)=>{
   if(target&&body.action===action&&!signal){
    signal=requestSignal;
    if(mode==='timeout'||mode==='superseded')await gate.promise;
    return {response:{ok:mode!=='rate-limit',status:mode==='rate-limit'?429:200,json:async()=>{
     if(mode==='invalid-json')throw Error('PRIVATE malformed supplier reply');
     return currentAnexConcrete(body);
    }}};
   }
   return {response:{ok:true,status:200,json:async()=>body.action==='expand'?expandedAnex(body):body.action==='offer'?currentAnexConcrete(body):directAnex(body)}};
  }});
  canonicalMeals(h);await h.start();await h.poll();
  const group=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');
  const concrete=(await h.data.expandAnexGroup(group)).offers[0];
  if(action!=='offer')await h.data.verifyAnexConcrete(concrete);
  const timersBefore=[...h.timers.keys()],callsBefore=h.anexCalls.length;target=true;
  const pending=h.data[method](concrete);
  const rejected=assert.rejects(pending,error=>{
   assert.doesNotMatch(error.message,/PRIVATE/);
   assert.match(error.message,mode==='rate-limit'?/Лимит/:mode==='invalid-json'?/не смог|Не удалось/:/Условия поиска изменились/);
   return true;
  });
  await waitFor(()=>signal!==null,'one explicit verification request required');
  assert.equal(h.anexCalls.length,callsBefore+1);
  assert.equal(JSON.stringify(h.anexCalls.at(-1)),JSON.stringify({action,generation:concrete.raw.anexGeneration,
   search_ref:concrete.raw.searchRef,offer_ref:concrete.raw.offerRef,local_hotel_id:concrete.raw.anexLocalHotelId}));
  if(mode==='timeout'){
   const timeout=[...h.timers.values()].find(timer=>timer.delay===30000);assert.ok(timeout,'existing30s limit remains');
   timeout.fn();assert.equal(signal.aborted,true);gate.resolve();
  }else if(mode==='superseded'){
   await h.data.verifyAnexConcrete(concrete);assert.equal(signal.aborted,true,'explicit successor aborts the previous cycle');gate.resolve();
  }
  await rejected;
  assert.deepEqual([...h.timers.keys()],timersBefore,'all timers from either cycle are cleaned');
  const beforeReplay=h.anexCalls.length;
  if(action!=='offer')await assert.rejects(h.data[method](concrete),/уже запрашивались/);
  else if(mode!=='superseded')await assert.rejects(h.data.verifyAnexAdditional(concrete),/Сначала подтвердите/);
  assert.equal(h.anexCalls.length,beforeReplay,'failed authority never spends another follow-up');
 });
}
test('ANEX current authority requires exact envelope identity and the server top-level context',async()=>{
 for(const [name,mutate] of [
  ['missing context',v=>{delete v.context;}],
  ['old nested fixture',v=>{v.offer.context=v.context;delete v.context;}],
  ['unverified context',v=>{v.context.current_context_verified=false;}],
  ['expired context',v=>{v.context.status='expired';}],
  ['enabled context',v=>{v.context.selection_state='enabled';}],
  ['wrong generation',v=>{v.generation++;}],
  ['wrong search',v=>{v.search_ref='9'.repeat(32);}],
  ['wrong offer',v=>{v.offer_ref='anex_online:'+'9'.repeat(64);}],
  ['unearned final price',v=>{v.offer.final_price_verified=true;}]
 ]){
  const groupRef='anex_online:'+'b'.repeat(64),verifyRef='a'.repeat(32);let verification=false;
  const h=harness({anex:async body=>{
   if(body.action==='search'&&verification)return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101,searchRef:verifyRef})}};
   if(body.action==='expand')return {response:{ok:true,json:async()=>expandedAnex(body,{groupRef,searchRef:verifyRef,localId:101})}};
   if(body.action==='offer'){const value=currentAnexConcrete(body);mutate(value.data);return {response:{ok:true,status:200,json:async()=>value}};}
   return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101})}};
  }});
  canonicalMeals(h);await h.start();await h.poll();
  const group=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');verification=true;
  const concrete=(await h.data.expandAnexGroup(group)).offers[0];
  await assert.rejects(h.data.verifyAnexConcrete(concrete),/другого или устаревшего/,name);
  const before=h.anexCalls.length;
  await assert.rejects(h.data.verifyAnexAdditional(concrete),/Сначала подтвердите/,name);
  assert.equal(h.anexCalls.length,before,name+' must not authorize AdditionalPrices');
 }
});
test('ANEX current ready offer retains only the exact validated APD estimate without another read',async()=>{
 for(const [name,valid,mutate] of [
  ['positive',true,()=>{}],
  ['explicit zero',true,v=>{v.additional_prices=additionalAnexConcrete({}, {surcharge:'0',total:'1510000'}).data.additional_prices;v.finalPrice=v.price='1510000';}],
  ['missing evidence',false,v=>{delete v.additional_prices;}],
  ['empty evidence',false,v=>{v.additional_prices={application_state:'unknown',arithmetic_applied:false};}],
  ['different total',false,v=>{v.finalPrice=v.price='1530001';}],
  ['wrong arithmetic',false,v=>{v.additional_prices.party_surcharge.amount='20001';}],
  ['unearned final flag',false,v=>{v.additional_prices.final_price_verified=true;}],
  ['wrong currency',false,v=>{v.additional_prices.search_plus_additional.currency='USD';}],
  ['wrong offer',false,v=>{v.offer_ref='anex_online:'+'9'.repeat(64);}]
 ]){
  const h=harness({anex:async body=>{
   let value;
   if(body.action==='expand')value=expandedAnex(body);
   else if(body.action==='offer'){value=currentAnexConcrete(body,{ready:true});value.data.additional_prices=additionalAnexConcrete(body).data.additional_prices;mutate(value.data);}
   else value=directAnex(body,{searchRef:'c'.repeat(32)});
   return {response:{ok:true,status:200,json:async()=>value}};
  }});
  canonicalMeals(h);await h.start();await h.poll();
  const group=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex'),concrete=(await h.data.expandAnexGroup(group)).offers[0];
  if(valid){
   const result=await h.data.verifyAnexConcrete(concrete);
   assert.equal(result.finalPriceReady,true,name);assert.equal(result.finalPriceVerified,false,name);
   assert.equal(result.additionalPrices.calculatedTotal.amount,result.finalPrice.amount,name);
   assert.equal(result.additionalPrices.finalPriceVerified,false,name);assert(Object.isFrozen(result.additionalPrices),name);
   assert.equal(result.additionalPrices.partySurcharge.amount,name==='explicit zero'?'0':'20000');
  }else await assert.rejects(h.data.verifyAnexConcrete(concrete),/другого или устаревшего/,name);
  assert.equal(h.anexCalls.filter(c=>c.action==='additional_prices').length,0,name+' does not request APD');
 }
});
test('ANEX AdditionalPrices requires a current concrete receipt and is explicit no-replay',async()=>{
 const groupRef='anex_online:'+'b'.repeat(64),verifyRef='a'.repeat(32);let verification=false;
 const h=harness({anex:async body=>{
  if(body.action==='search'&&verification)return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101,searchRef:verifyRef})}};
  if(body.action==='expand')return {response:{ok:true,json:async()=>expandedAnex(body,{groupRef,searchRef:verifyRef,localId:101})}};
  if(body.action==='offer')return {response:{ok:true,status:200,json:async()=>currentAnexConcrete(body)}};
  if(body.action==='additional_prices')return {response:{ok:true,status:200,json:async()=>additionalAnexConcrete(body)}};
  return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101})}};
 }});
 canonicalMeals(h);await h.start();await h.poll();const group=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');verification=true;
 const concrete=(await h.data.expandAnexGroup(group)).offers[0];
 const before=h.anexCalls.length;
 await assert.rejects(h.data.verifyAnexAdditional(concrete),/Сначала подтвердите/);
 assert.equal(h.anexCalls.length,before,'AdditionalPrices cannot reach HTTP before current-offer receipt');
 await h.data.verifyAnexConcrete(concrete);
 const result=await h.data.verifyAnexAdditional(concrete);
 const request=h.anexCalls.at(-1);
 assert.deepEqual(Object.keys(request).sort(),['action','generation','local_hotel_id','offer_ref','search_ref']);
 assert.equal(request.action,'additional_prices');assert.equal(request.generation,concrete.raw.anexGeneration);
 assert.equal(request.search_ref,verifyRef);assert.equal(request.offer_ref,concrete.raw.offerRef);assert.equal(request.local_hotel_id,101);
 assert.equal(result.state,'additional_prices');assert.equal(result.finalPriceVerified,false);assert.equal(result.arithmeticApplied,true);
 assert.equal(result.applicationState,'applied');assert.equal(result.applicationReason,'applied');
 assert.deepEqual(JSON.parse(JSON.stringify(result.searchPrice)),{amount:'1510000',currency:'RUB'});
 assert.deepEqual(JSON.parse(JSON.stringify(result.partySurcharge)),{amount:'20000',currency:'RUB'});
 assert.deepEqual(JSON.parse(JSON.stringify(result.calculatedTotal)),{amount:'1530000',currency:'RUB'});
 const sent=h.anexCalls.length;
 await assert.rejects(h.data.verifyAnexAdditional(concrete),/уже запрашивались/);
 assert.equal(h.anexCalls.length,sent,'same AdditionalPrices request cannot replay in one browser generation');
});
test('ANEX AdditionalPrices failure keeps only bound fixed application diagnostics without replay',async()=>{
 const cases=[
  ['rate rows','additional_prices','unknown','rate_rows_unconfirmed',false,true],
  ['party','additional_prices','unknown','party_unconfirmed',false,true],
  ['money','additional_prices','unknown','money_unconfirmed',false,true],
  ['range','additional_prices','unknown','amount_out_of_range',false,true],
  ['applied invalid money','additional_prices','applied','applied',false,true],
  ['unknown private reason','additional_prices','unknown','private token URL',false,true],
  ['inconsistent reason','additional_prices','applied','money_unconfirmed',false,true],
  ['unavailable','additional_prices_unavailable','unknown','money_unconfirmed',false,true],
  ['unknown status','additional_prices_unknown','unknown','money_unconfirmed',false,true],
  ['unlisted status','quote_failed','unknown','money_unconfirmed',false,false],
  ['identity mismatch','additional_prices','unknown','money_unconfirmed',true,false]
 ];
 for(const [name,status,state,reason,mismatch,retained] of cases){
  const groupRef='anex_online:'+'b'.repeat(64),verifyRef='a'.repeat(32);let verification=false;
  const h=harness({anex:async body=>{
   let value;
   if(body.action==='search'&&verification)value=directAnex(body,{offerRef:groupRef,localId:101,searchRef:verifyRef});
   else if(body.action==='expand')value=expandedAnex(body,{groupRef,searchRef:verifyRef,localId:101});
   else if(body.action==='offer')value=currentAnexConcrete(body);
   else if(body.action==='additional_prices'){
    value=additionalAnexConcrete(body);value.data.status=status;
    value.data.additional_prices.application_state=state;value.data.additional_prices.application_reason=reason;
    value.data.additional_prices.search_plus_additional.amount='1540000';
    if(mismatch)value.data.offer_ref='anex_online:'+'9'.repeat(64);
   }else value=directAnex(body,{offerRef:groupRef,localId:101});
   return {response:{ok:true,status:207,json:async()=>value}};
  }});
  canonicalMeals(h);await h.start();await h.poll();
  const group=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');verification=true;
  const concrete=(await h.data.expandAnexGroup(group)).offers[0];await h.data.verifyAnexConcrete(concrete);
  await assert.rejects(h.data.verifyAnexAdditional(concrete),/применимый расчёт/,name);
  const expected={provider:'anex',action:'additional_prices',code:'quote_unconfirmed',httpStatus:207,responseStatus:status};
  if(status==='additional_prices'&&!mismatch){
   expected.applicationState=state;
   if(state==='unknown'&&['rate_rows_unconfirmed','party_unconfirmed','money_unconfirmed','amount_out_of_range'].includes(reason)
     ||state==='applied'&&reason==='applied')expected.applicationReason=reason;
  }
  assert.deepEqual(JSON.parse(JSON.stringify(h.quoteFailures)),retained?[expected]:[],name);
  assert.deepEqual(h.quoteWarnings,retained?['[AnyTour quote] '+JSON.stringify(expected)]:[],name);
  const sent=h.anexCalls.filter(call=>call.action==='additional_prices').length;
  await assert.rejects(h.data.verifyAnexAdditional(concrete),/уже запрашивались/,name+' no replay');
  assert.equal(h.anexCalls.filter(call=>call.action==='additional_prices').length,sent,name+' one request');
  assert.doesNotMatch(h.quoteWarnings.join(''),/private|secret|token|URL|offer_ref|search_ref/,name);
 }
});
test('ANEX accepts an evidenced zero surcharge but rejects missing or negative money',async()=>{
 for(const [surcharge,valid] of [['0',true],['0.0000',true],['-1',false],[null,false]]){
  const groupRef='anex_online:'+'b'.repeat(64),verifyRef='a'.repeat(32);let verification=false;
  const h=harness({anex:async body=>{
   if(body.action==='search'&&verification)return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101,searchRef:verifyRef})}};
   if(body.action==='expand')return {response:{ok:true,json:async()=>expandedAnex(body,{groupRef,searchRef:verifyRef,localId:101})}};
   if(body.action==='offer')return {response:{ok:true,status:200,json:async()=>currentAnexConcrete(body)}};
   if(body.action==='additional_prices')return {response:{ok:true,status:200,json:async()=>additionalAnexConcrete(body,{surcharge,total:'1510000'})}};
   return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101})}};
  }});
  canonicalMeals(h);await h.start();await h.poll();
  const group=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');verification=true;
  const concrete=(await h.data.expandAnexGroup(group)).offers[0];await h.data.verifyAnexConcrete(concrete);
  if(valid){
   const result=await h.data.verifyAnexAdditional(concrete);
   assert.equal(result.partySurcharge.amount,surcharge);assert.equal(result.calculatedTotal.amount,'1510000');
   assert.equal(result.finalPriceVerified,false);assert.equal(result.arithmeticApplied,true);
  }else await assert.rejects(h.data.verifyAnexAdditional(concrete),/применимый расчёт/);
  assert.equal(h.anexCalls.filter(call=>call.action==='additional_prices').length,1);
 }
});
test('ANEX AdditionalPrices rejects inconsistent server arithmetic',async()=>{
 const groupRef='anex_online:'+'b'.repeat(64),verifyRef='a'.repeat(32);let verification=false;
 const h=harness({anex:async body=>{
  if(body.action==='search'&&verification)return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101,searchRef:verifyRef})}};
  if(body.action==='expand')return {response:{ok:true,json:async()=>expandedAnex(body,{groupRef,searchRef:verifyRef,localId:101})}};
  if(body.action==='offer')return {response:{ok:true,status:200,json:async()=>currentAnexConcrete(body)}};
  if(body.action==='additional_prices')return {response:{ok:true,status:200,json:async()=>additionalAnexConcrete(body,{search:'1510000',surcharge:'20000',total:'1540000'})}};
  return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101})}};
 }});
 canonicalMeals(h);await h.start();await h.poll();const group=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');verification=true;
 const concrete=(await h.data.expandAnexGroup(group)).offers[0];await h.data.verifyAnexConcrete(concrete);
 await assert.rejects(h.data.verifyAnexAdditional(concrete),/применимый расчёт/);
 assert.equal(h.anexCalls.filter(call=>call.action==='additional_prices').length,1);
});
test('Stop aborts pending ANEX AdditionalPrices and invalidates its receipt',async()=>{
 const groupRef='anex_online:'+'b'.repeat(64),verifyRef='a'.repeat(32),gate=defer();let verification=false,additionalSignal=null;
 const h=harness({anex:async(body,signal)=>{
  if(body.action==='search'&&verification)return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101,searchRef:verifyRef})}};
  if(body.action==='expand')return {response:{ok:true,json:async()=>expandedAnex(body,{groupRef,searchRef:verifyRef,localId:101})}};
  if(body.action==='offer')return {response:{ok:true,status:200,json:async()=>currentAnexConcrete(body)}};
  if(body.action==='additional_prices'){additionalSignal=signal;await gate.promise;return {response:{ok:true,status:200,json:async()=>additionalAnexConcrete(body)}};}
  return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101})}};
 }});
 canonicalMeals(h);await h.start();await h.poll();const group=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');verification=true;
 const concrete=(await h.data.expandAnexGroup(group)).offers[0];await h.data.verifyAnexConcrete(concrete);
 const pending=h.data.verifyAnexAdditional(concrete);await waitFor(()=>additionalSignal!==null,'pending AdditionalPrices request required');
 assert.equal(additionalSignal.aborted,false);h.data.stop();assert.equal(additionalSignal.aborted,true);
 gate.resolve();await assert.rejects(pending,/Условия поиска изменились/);
 await assert.rejects(h.data.verifyAnexAdditional(concrete),/Сначала подтвердите/);
 assert.equal(h.anexCalls.filter(call=>call.action==='additional_prices').length,1,'stale AdditionalPrices is never replayed');
});
test('only exact-expanded session-current ANEX concrete rows can use provider follow-up',async()=>{
 const h=harness();const raw={selectionEnabled:false,anexKind:'concrete',anexLocalHotelId:101,anexGeneration:1,
  searchRef:'c'.repeat(32),offerRef:'anex_online:'+'1'.repeat(64),anexSessionCurrent:false};
 await assert.rejects(h.data.verifyAnexConcrete({cached:false,provider:'anex',raw}),/устарело/);
 assert.equal(h.anexCalls.length,0,'non-current concrete row cannot reach ANEX follow-up');
});
test('Stop aborts pending concrete ANEX verification and rejects stale response',async()=>{
 const groupRef='anex_online:'+'b'.repeat(64),verifyRef='a'.repeat(32),gate=defer();let verification=false,offerSignal=null;
 const h=harness({anex:async(body,signal)=>{
  if(body.action==='search'&&verification)return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101,searchRef:verifyRef})}};
  if(body.action==='expand')return {response:{ok:true,json:async()=>expandedAnex(body,{groupRef,searchRef:verifyRef,localId:101})}};
  if(body.action==='offer'){offerSignal=signal;await gate.promise;return {response:{ok:true,status:200,json:async()=>currentAnexConcrete(body)}};}
  return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101})}};
 }});
 canonicalMeals(h);await h.start();await h.poll();const group=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');verification=true;
 const concrete=(await h.data.expandAnexGroup(group)).offers[0],pending=h.data.verifyAnexConcrete(concrete);
 await waitFor(()=>offerSignal!==null,'pending concrete ANEX request required');assert.equal(offerSignal.aborted,false);
 h.data.stop();assert.equal(offerSignal.aborted,true);gate.resolve();await assert.rejects(pending,/Условия поиска изменились/);
 assert.equal(h.anexCalls.filter(call=>call.action==='offer').length,1,'stale concrete follow-up is never replayed');
});
test('Stop invalidates and aborts a pending direct ANEX group verification',async()=>{
 const groupRef='anex_online:'+'b'.repeat(64),verifyRef='a'.repeat(32),gate=defer();let verification=false,expandSignal=null;
 const h=harness({anex:async(body,signal)=>{
  if(body.action==='search'&&verification)return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101,searchRef:verifyRef})}};
  if(body.action==='expand'){expandSignal=signal;await gate.promise;return {response:{ok:true,json:async()=>expandedAnex(body,{groupRef,searchRef:verifyRef,localId:101})}};}
  return {response:{ok:true,json:async()=>directAnex(body,{offerRef:groupRef,localId:101})}};
 }});
 canonicalMeals(h);await h.start();await h.poll();
 const offer=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');assert.ok(offer);
 const before=JSON.stringify(h.latest());
 verification=true;const pending=h.data.expandAnexGroup(offer);
 await waitFor(()=>h.anexCalls.at(-1)?.action==='expand','pending ANEX expand request required');
 assert.ok(expandSignal);assert.equal(expandSignal.aborted,false);
 h.data.stop();assert.equal(expandSignal.aborted,true,'Stop aborts exact-provider verification immediately');
 gate.resolve();
 await assert.rejects(pending,/Условия поиска изменились/);
 assert.equal(JSON.stringify(h.latest()),before,'stale verification cannot mutate canonical result inventory');
 assert.equal(h.anexCalls.filter(call=>call.action==='expand').length,1,'stale verification is never replayed');
});
test('ANEX retained group expansion rejects foreign or unavailable response context',async()=>{
 for(const [name,mutate] of [
  ['foreign search',v=>{v.search_ref='f'.repeat(32);}],
  ['foreign group',v=>{v.offer_ref='anex_online:'+'f'.repeat(64);}],
  ['foreign generation',v=>{v.generation++;}],
  ['foreign hotel',v=>{v.hotels[0].local_id=102;}],
  ['expired context',v=>{v.status='expired';}],
  ['missing retained group',v=>{v.status='not_loaded';}],
  ['unknown expansion',v=>{v.status='expansion_unknown';}],
  ['empty expansion',v=>{v.hotels[0].tours=[];}],
  ['foreign concrete context',v=>{v.hotels[0].tours[0].search_ref='f'.repeat(32);}],
  ['day outside retained first week',v=>{v.hotels[0].tours[0].checkin='2026-10-06';}],
  ['foreign nights',v=>{v.hotels[0].tours[0].nights=9;}],
  ['foreign party',v=>{v.hotels[0].tours[0].adults=1;}]
 ]){
  const h=harness({anex:async body=>{
   const value=body.action==='expand'?expandedAnex(body):directAnex(body);
   if(body.action==='expand')mutate(value.data);
   return {response:{ok:true,json:async()=>value}};
  }});
  canonicalMeals(h);await h.start();await h.poll();const offer=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');
  let failure;await assert.rejects(h.data.expandAnexGroup(offer),error=>{failure=error;return error.code==='anex_expand_unconfirmed'&&error.retryable===false&&error.searchFailure?.clientPhase==='projection';},name);
  await assert.rejects(h.data.expandAnexGroup(offer),error=>error===failure,name+' cannot replay a locally unconfirmed projection');
  assert.deepEqual(h.anexCalls.map(call=>call.action),['search','expand'],name+' cannot trigger a replacement search');
 }
});
test('ANEX group without a valid retained search reference cannot reach HTTP',async()=>{
 const h=harness({anex:async body=>({response:{ok:true,json:async()=>directAnex(body)}})});
 canonicalMeals(h);await h.start();await h.poll();const offer=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='anex');
 for(const searchRef of [undefined,'','invalid']){
  const invalid=structuredClone(offer);invalid.raw.searchRef=searchRef;
  await assert.rejects(h.data.expandAnexGroup(invalid),/нельзя конкретизировать/);
 }
 assert.equal(h.anexCalls.length,1,'invalid identity never requests a new search or expansion');
});
test('direct ANEX failure preserves Tourvisor inventory',async()=>{
 const h=harness({anex:async()=>({response:{ok:false,status:503,json:async()=>({ok:false,error:'supplier_unavailable'})}})});
 await h.start();await h.poll();assert.ok(h.latest().length);assert.ok(h.providers().includes('tourvisor'));
 assert.ok(h.events.some(e=>e.type==='provider'&&e.provider==='anex'&&e.status==='error'));
 assert.ok(h.events.some(e=>e.type==='complete'));
});
test('direct ANEX rejects mismatched mapped hotel identity instead of inventing a link',async()=>{
 const h=harness({anex:async body=>{const payload=directAnex(body);payload.data.hotels[0].catalog.hotel_id=999;return {response:{ok:true,json:async()=>payload}};}});
 await h.start();await h.poll();assert.deepEqual(h.providers(),['tourvisor']);
 assert.ok(h.events.some(e=>e.type==='provider'&&e.provider==='anex'&&e.status==='error'));
});
test('first search sends accepted native resort IDs and preserves exact multi-star OR scope',async()=>{
 const h=harness({destinations:(action,p)=>action==='regions'?[
  {id:203,kind:'region',parentId:Number(p.countryId),name:'Сиде',russianName:'Сиде',slug:'side',revision:1,tourvisorIds:['23']},
  {id:202,kind:'region',parentId:Number(p.countryId),name:'Кемер',russianName:'Кемер',slug:'kemer',revision:1,tourvisorIds:['22']}
 ]:undefined});
 assert.throws(()=>h.data.params(trip,[],{resorts:['Сиде']}),/справочника/);
 await h.data.regions('4');await h.data.regions('4');
 assert.equal(h.data.params(trip,[],{stars:[4]}).hotelCategory,'4');
 assert.equal(h.data.params(trip,[],{stars:[2]}).hotelCategory,'2');
 for(const stars of [[0],[0,2],[5,0]]){
  assert.equal(h.data.params(trip,[],{stars}).hotelCategory,'','a missing local category never narrows the upstream OR selection');
  assert.equal(h.data.supplierScopeCovered(h.data.supplierScope({stars:[2]}),h.data.supplierScope({stars})),false);
 }
 assert.equal(h.data.params(trip,[],{stars:[3,5]}).hotelCategory,'');
 assert.equal(h.data.params(trip,[],{stars:[4,5]}).hotelCategory,'');
 await h.start({resorts:['Сиде','Кемер'],stars:[4,5]});
 assert.equal(h.destinationCalls.filter(c=>c.action==='regions').length,1);
 const p=h.calls.find(c=>c.action==='search_start').params;
 assert.deepEqual(Array.from(p.regionIds),['22','23']);assert.equal(p.hotelCategory,'');
 assert.equal(h.dbBodies.length,0,'live search does not query stored LOCAL offers');
 assert.throws(()=>h.data.params(trip,[],{resorts:['Неизвестный']}),/справочника/);
});
test('mixed region and subregion OR is split only for native providers and unioned',async()=>{
 const destinations=(action,p)=>action==='regions'?[
  {id:21,kind:'region',parentId:Number(p.countryId),name:'Белек',russianName:'Белек',slug:'belek',revision:1,tourvisorIds:['21'],subregions:[
   {id:2101,kind:'subregion',parentId:21,name:'Кадрие',russianName:'Кадрие',slug:'kadriye',revision:1,tourvisorIds:['2101']}
  ]}
 ]:undefined;
 const h=harness({
  destinations,database:(i,p)=>snapshot(p,[]),
  andromedaQuote:async body=>({response:{ok:true,status:200,json:async()=>({ok:true,data:andromedaVerified(body.params.regionIds.length?401:402)})}}),
  anex:async body=>{
   const region=body.params.regionIds.length>0;
   return {response:{ok:true,json:async()=>directAnex(body,{
    offerRef:'anex_online:'+(region?'3':'4').repeat(64),localId:region?301:302,searchRef:(region?'5':'6').repeat(32)
   })}};
  },
  native:async body=>{
   const region=body.params.regionIds.length>0;
   return {response:{ok:true,json:async()=>directAndromeda(body,{
    offerRef:'offer_'+(region?'7':'8').repeat(64),localId:region?401:402,searchRef:(region?'9':'a').repeat(64)
   })}};
  }
 });
 await h.data.regions('4');
 await h.start({resorts:['Белек','Кадрие'],min:0,max:null});
 // The terminal union below is for four projected branch profiles. Their
 // catalogue reads finish independently of the fixture's manual Tourvisor poll.
 const branchProfiles=[301,302,401,402].map(id=>profile(id).id);
 await waitFor(()=>branchProfiles.every(id=>h.latest().some(hotel=>hotel.id===id)),'both branches of each native provider must be visible before the terminal poll');
 await h.poll();await flush();
 const tv=h.calls.find(call=>call.action==='search_start').params;
 assert.deepEqual(Array.from(tv.regionIds),['21']);assert.deepEqual(Array.from(tv.subregionIds),['2101'],'Tourvisor keeps canonical mixed OR');
 assert.equal(h.dbBodies.length,0,'mixed live supplier scope does not query LOCAL offers');
 assert.equal(h.anexCalls.length,2,'ANEX receives one first-week request per destination branch');
 assert.deepEqual(h.anexCalls.map(call=>[Array.from(call.params.regionIds),Array.from(call.params.subregionIds)]),[
  [['21'],[]],[[],['2101']]
 ]);
 assert.equal(h.nativeCalls.length,2,'Andromeda receives one request per destination branch');
 assert.deepEqual(h.nativeCalls.map(call=>[Array.from(call.params.regionIds),Array.from(call.params.subregionIds)]),[
  [['21'],[]],[[],['2101']]
 ]);
 const complete=h.events.filter(event=>event.type==='complete').at(-1);assert.ok(complete);
 assert.equal(complete.sources.anex.status,'complete');assert.equal(complete.sources.anex.windowsTotal,2);
 assert.equal(complete.sources.andromeda.status,'complete');assert.equal(complete.sources.andromeda.branchesTotal,2);
 assert.equal(complete.union.offersByProvider.anex,2);assert.equal(complete.union.offersByProvider.andromeda,2);
 for(const offer of h.latest().flatMap(hotel=>hotel.offers).filter(offer=>offer.provider==='andromeda')){
  await h.data.verifyAndromeda(offer);
  const request=h.andromedaQuoteCalls.at(-1),original=h.nativeCalls.find(call=>(call.params.regionIds.length?'9':'a').repeat(64)===request.offer_context.search_ref);
  assert.deepEqual(request.params,original.params,'quote must retain the exact destination branch that issued this offer');
 }
});
test('mixed direct ANEX keeps a valid sibling branch when the first branch fails',async()=>{
 const destinations=(action,p)=>action==='regions'?[
  {id:21,kind:'region',parentId:Number(p.countryId),name:'Белек',russianName:'Белек',slug:'belek',revision:1,tourvisorIds:['21'],subregions:[
   {id:2101,kind:'subregion',parentId:21,name:'Кадрие',russianName:'Кадрие',slug:'kadriye',revision:1,tourvisorIds:['2101']}
  ]}
 ]:undefined;
 const h=harness({
  destinations,database:(i,p)=>snapshot(p,[]),
  anex:async body=>{
   if(body.params.regionIds.length)return {response:{ok:false,status:503,json:async()=>({ok:false,error:'supplier_unavailable'})}};
   return {response:{ok:true,json:async()=>directAnex(body,{offerRef:'anex_online:'+'f'.repeat(64),localId:302,searchRef:'e'.repeat(32)})}};
  }
 });
 await h.data.regions('4');
 await h.start({resorts:['Белек','Кадрие'],min:0,max:null});
 await waitFor(()=>h.providers().includes('anex'),'the sibling profile must be projected before checking its terminal union count');
 await h.poll();await flush();
 assert.equal(h.anexCalls.length,2,'both mixed destination branches are attempted');
 assert.deepEqual(h.anexCalls.map(call=>[Array.from(call.params.regionIds),Array.from(call.params.subregionIds)]),[
  [['21'],[]],[[],['2101']]
 ]);
 const final=h.events.filter(event=>event.type==='complete').at(-1);assert.ok(final);
 assert.equal(final.sources.anex.status,'partial');
 assert.equal(final.sources.anex.destinationBranchFailed,true);
 assert.equal(final.sources.anex.windowsLoaded,1);
 assert.equal(final.sources.anex.windowsTotal,2);
 assert.equal(final.sources.anex.offers,1);
 assert.equal(final.union.offersByProvider.anex,1,'valid sibling ANEX branch survives');
});
test('mixed Andromeda keeps a valid sibling branch when the first branch is malformed',async()=>{
 const destinations=(action,p)=>action==='regions'?[
  {id:21,kind:'region',parentId:Number(p.countryId),name:'Белек',russianName:'Белек',slug:'belek',revision:1,tourvisorIds:['21'],subregions:[
   {id:2101,kind:'subregion',parentId:21,name:'Кадрие',russianName:'Кадрие',slug:'kadriye',revision:1,tourvisorIds:['2101']}
  ]}
 ]:undefined;
 const h=harness({
  destinations,database:(i,p)=>snapshot(p,[]),
  native:async body=>{
   const region=body.params.regionIds.length>0,payload=directAndromeda(body,{
    offerRef:'offer_'+(region?'b':'c').repeat(64),localId:region?501:502,searchRef:(region?'d':'e').repeat(64)
   });
   if(region)payload.data.hotels[0].mapping_status='invalid';
   return {response:{ok:true,json:async()=>payload}};
  }
 });
 await h.data.regions('4');
 await h.start({resorts:['Белек','Кадрие'],min:0,max:null});await h.poll();await flush();
 assert.equal(h.nativeCalls.length,2);
 const offers=h.latest().flatMap(hotel=>hotel.offers).filter(offer=>offer.provider==='andromeda');
 assert.equal(offers.length,1,'valid sibling branch must survive malformed first branch');
 assert.equal(offers[0].hotelId,902);
 const complete=h.events.filter(event=>event.type==='complete').at(-1);assert.ok(complete);
 assert.equal(complete.sources.andromeda.status,'partial');
 assert.equal(complete.sources.andromeda.destinationBranchFailed,true);
 assert.equal(complete.sources.andromeda.branchesLoaded,1);
 assert.equal(complete.sources.andromeda.branchesTotal,2);
 assert.equal(complete.sources.andromeda.offers,1);
});
test('foreign and ambiguous resort catalogue does not silently drop a selected condition',async()=>{
 const h=harness({destinations:(action)=>action==='regions'?[
  {id:203,kind:'region',parentId:99,name:'Сиде',russianName:'Сиде',slug:'side',revision:1,tourvisorIds:['23']}
 ]:undefined});
 await assert.rejects(h.data.regions('4'),/справочник/);assert.equal(h.data.catalog.regions['4'],undefined);
 h.data.catalog.regions['4']=[
  {id:'203',name:'Сиде',tourvisorIds:['23']},{id:'204',name:'Сиде',tourvisorIds:['24']}
 ];
 assert.throws(()=>h.data.params(trip,[],{resorts:['Сиде']}),/справочника/);
});
test('TOP500 observation prices fill calendars even with empty normalized offer storage',async()=>{
 const h=harness({database:(i,p)=>snapshot(p,[]),observations:q=>observed(q)}),updates=[];
 const result=await h.data.calendarPrices(trip,trip.from,trip.to,new AbortController().signal,{},x=>updates.push(x));
 assert.equal(result.hotels.length,0);assert.equal(result.observations[0].price,97500);assert.equal(h.observationCalls.length,1);
 assert.equal(h.calls.length,0,'Calendar never starts supplier requests');assert.equal(h.latest().length,0,'Observation summaries are not selectable tours');
 assert.ok(updates.some(x=>x.observations.length===1));
});
test('observation prices survive failed LOCAL read and LOCAL prices survive failed observations',async()=>{
 const h=harness({database:()=>{throw Error('LOCAL unavailable');},observations:q=>observed(q)}),updates=[];
 const observationsOnly=await h.data.calendarPrices(trip,trip.from,trip.to,new AbortController().signal,{},x=>updates.push(x));
 assert.equal(observationsOnly.hotels.length,0);assert.equal(observationsOnly.observations.length,1);assert.equal(observationsOnly.partial,true);assert.ok(updates.some(x=>x.observations.length===1));
 const other=harness({observations:()=>{throw Error('observations unavailable');}}),kept=[];
 const localOnly=await other.data.calendarPrices(trip,trip.from,trip.to,new AbortController().signal,{},x=>kept.push(x));
 assert.equal(localOnly.hotels.length,1);assert.equal(localOnly.observations.length,0);assert.equal(localOnly.partial,true);assert.ok(kept.some(x=>x.hotels.length===1));
});
test('observation calendar keeps an exact inclusive budget with canonical meals',async()=>{
 const h=harness({database:(i,p)=>snapshot(p,[]),observations:q=>({...observed(q,97500.5),priceFrom:q.priceFrom,priceTo:q.priceTo})});
 canonicalMeals(h);
 const filters={min:97500.5,max:97500.5,meals:['Всё включено']};
 const result=await h.data.calendarPrices(trip,trip.from,trip.to,new AbortController().signal,filters);
 assert.equal(h.observationCalls.length,1,'budget must request exact historical prices instead of suppressing the calendar');
 assert.equal(result.observations[0].price,97500.5);
 assert.equal(h.observationCalls[0].priceFrom,97500.5);assert.equal(h.observationCalls[0].priceTo,97500.5);
 assert.deepEqual(h.observationCalls[0].mealPlanIds,[7]);assert.equal(h.calls.length,0);assert.equal(h.latest().length,0);
 for(const patch of [{priceFrom:null},{priceTo:200000},{priceTo:undefined},{series:[{date:trip.from,observed:true,minPrice:97500}]}]){
  const other=harness({observations:q=>({...observed(q,97500.5),priceFrom:q.priceFrom,priceTo:q.priceTo,...patch})});
  await assert.rejects(other.data.observedCalendar(trip,trip.from,trip.to,new AbortController().signal,{min:97500.5,max:97500.5}));
 }
 const zero=harness({observations:q=>({...observed(q),priceFrom:q.priceFrom,priceTo:q.priceTo,series:[{date:q.dateFrom,observed:false,minPrice:null}]})});
 assert.equal((await zero.data.observedCalendar(trip,trip.from,trip.to,new AbortController().signal,{max:0})).length,0);
 assert.equal(zero.observationCalls[0].priceTo,0,'zero budget is an explicit upper bound, not an unlimited request');
 const invalid=harness({observations:()=>assert.fail('invalid budget cannot query a broader calendar')});
 for(const filters of [{min:-1},{max:-1},{min:10,max:5},{max:NaN},{min:Infinity},{max:'100000'},{max:true},{max:1.234},{max:1e10}]){
  assert.equal((await invalid.data.observedCalendar(trip,trip.from,trip.to,new AbortController().signal,filters)).length,0);
 }
});
test('observation aggregates preserve exact party and canonical multi-resort OR scope',async()=>{
 const h=harness({observations:q=>observed(q)}),signal=new AbortController().signal;
 for(const f of [{stars:[5]},{meals:['AI']},{amenities:['3:15']},{hotelId:501},{q:'hotel'},{flight:['regular']},{operators:['ANEX']},{rating:true}]){
  assert.equal((await h.data.observedCalendar(trip,trip.from,trip.to,signal,f)).length,0);
 }
 assert.equal(h.observationCalls.length,0);
 const family={...trip,adults:1,ages:[7,3]};
 assert.equal((await h.data.observedCalendar(family,trip.from,trip.to,signal,{})).length,1);
 assert.equal(h.observationCalls[0].adults,'1');assert.equal(h.observationCalls[0].childs,'3,7');assert.deepEqual(h.observationCalls[0].regionIds,[]);
 h.data.catalog.regions['4']=[{id:'203',name:'Сиде',kind:'region',parentId:'4',tourvisorIds:['23']},{id:'202',name:'Кемер',kind:'region',parentId:'4',tourvisorIds:['22']}];
 await h.data.observedCalendar(trip,trip.from,trip.to,signal,{resorts:['Сиде']});
 assert.equal(h.observationCalls[1].regionId,'23');assert.deepEqual(h.observationCalls[1].regionIds,['23']);
 assert.equal(h.observationCalls[1].adults,'2');assert.equal(h.observationCalls[1].childs,'');
 await h.data.observedCalendar(trip,trip.from,trip.to,signal,{resorts:['Сиде','Кемер']});
 assert.deepEqual(h.observationCalls[2].regionIds,['22','23'],'multi-resort calendar sends canonical normalized OR scope');
 assert.equal(Object.hasOwn(h.observationCalls[2],'regionId'),false,'multi-resort request cannot collapse to one region');
});
test('observation response must match exact date night party and region scope',async()=>{
 for(const patch of [{countryId:99},{adults:1},{childrenCount:1},{childAges:[3]},{childAgesSignature:'3'},{nightsTo:9},{regionId:1},{regionIds:[1]},{dateFrom:'2026-01-01'},{cachedPriceIsFinal:true},{series:[{date:trip.from,observed:true,minPrice:0}]}]){
  const h=harness({observations:q=>({...observed(q),...patch})});
  await assert.rejects(h.data.observedCalendar(trip,trip.from,trip.to,new AbortController().signal,{}));
 }
 const scoped=harness({observations:q=>({...observed(q),regionIds:[22],regionId:22})});
 scoped.data.catalog.regions['4']=[{id:'203',name:'Сиде',kind:'region',parentId:'4',tourvisorIds:['23']},{id:'202',name:'Кемер',kind:'region',parentId:'4',tourvisorIds:['22']}];
 await assert.rejects(scoped.data.observedCalendar(trip,trip.from,trip.to,new AbortController().signal,{resorts:['Сиде','Кемер']}),
  /не соответствуют/,'a partial region echo cannot stand in for the selected OR scope');
});
test('aborted calendar cannot publish a late observation response into a new trip',async()=>{
 const gate=defer(),h=harness({database:(i,p)=>snapshot(p,[]),observations:async q=>{await gate.promise;return observed(q);}}),updates=[],controller=new AbortController();
 const pending=h.data.calendarPrices(trip,trip.from,trip.to,controller.signal,{},x=>updates.push(x));await flush();controller.abort();const n=updates.length;gate.resolve();
 await assert.rejects(pending,error=>error.name==='AbortError');assert.equal(updates.length,n);
});
test('hotel projection exposes saved structured amenities without inventing missing facts',()=>{
 const h=harness(),raw={...profile(101),hotelInformation:{services:{tags:[
  {id:5,name:'Услуги',items:[{id:23,name:'Бассейн'},{id:23,name:'Бассейн'},null]},
  {id:3,name:'Пляж',items:[{id:15,name:'Первая линия'}]},
  {id:7,name:'Доп.фильтры',items:[{id:46,name:'Гарантия мест'}]}
 ]}},tours:live()[0].tours};
 const projected=h.data.project([raw],trip)[0];
 assert.deepEqual(Array.from(projected.amenities,a=>a.key),['5:23','3:15']);
 assert.equal(projected.amenities[0].label,'Бассейн');assert.equal(projected.beach,null,'First line is not a measured distance');
 const missing=h.data.project([{...profile(102),description:'There might be a pool',tours:live()[0].tours}],trip)[0];
 assert.equal(missing.amenities.length,0,'No inference from prose or missing details');
 const app=fs.readFileSync(path.join(rootDir,'v2/prototype-search/app.js'),'utf8');
 const source=app.slice(app.indexOf('function hotelMatch('),app.indexOf('\nfunction hotelOffers('));
 const match=vm.runInNewContext('('+source+')',{ratingValue:h=>h.rating});
 const filters={hotelId:0,q:'',stars:[],resorts:[],amenities:['5:23','3:15']};
 assert.equal(match(projected,filters,trip,false),true);
 assert.equal(match({...projected,amenities:projected.amenities.slice(0,1)},filters,trip,false),false,'Selected amenities use AND on the same hotel');
 assert.equal(match(missing,filters,trip,false),false,'Unknown amenities are not positive matches');
 assert.equal(match(missing,{...filters,amenities:[]},trip,false),true,'Missing amenities do not hide unfiltered hotels');
});
test('unlimited and explicit premium budgets use the exact request',async()=>{
 const h=harness();assert.equal(h.data.params(trip).priceTo,'');
 for(const max of [600000,1500000,25000000])assert.equal(h.data.params(trip,[],{min:0,max}).priceTo,String(max));
 assert.equal(h.data.params(trip,[],{min:0,max:0}).priceTo,'0');
});
test('live search uses only Tourvisor ANEX and Andromeda while LOCAL stays calendar-only',async()=>{
 const h=harness({
  database:(i,p)=>snapshot(p,['tourvisor','anex','andromeda']),
  anex:async body=>({response:{ok:true,json:async()=>directAnex(body,{offerRef:'anex_online:'+'7'.repeat(64),localId:301,searchRef:'7'.repeat(32)})}}),
  native:async body=>({response:{ok:true,json:async()=>directAndromeda(body,{offerRef:'offer_'+'8'.repeat(64),localId:302,searchRef:'8'.repeat(64)})}})
 });
 await h.start();await h.poll();await flush();
 assert.equal(h.dbBodies.length,0,'stored offers are not read during live search');
 assert.deepEqual(h.providers(),['andromeda','anex','tourvisor']);
 const complete=h.events.filter(e=>e.type==='complete').at(-1);assert.ok(complete);
 assert.equal(complete.sources.database.status,'skipped');
 assert.equal(complete.union.offersByProvider['local-db'],undefined);
 const before=h.dbBodies.length;
 const calendar=await h.data.calendar(trip,trip.from,trip.from,new AbortController().signal,{});
 assert.equal(h.dbBodies.length,before+1,'calendar still reads LOCAL stored offers');
 assert.ok(calendar.length,'calendar can still use stored data');
});

test('cached URL resume restores conditions only and requires an explicit live search',async()=>{
 const h=harness({
  database:()=>assert.fail('cached resume must not read LOCAL offers'),
  native:async()=>assert.fail('cached resume must not call Andromeda'),
  anex:async()=>assert.fail('cached resume must not call ANEX')
 });
 await h.resume();
 assert.equal(h.dbBodies.length,0);assert.equal(h.calls.length,0);assert.equal(h.nativeCalls.length,0);assert.equal(h.anexCalls.length,0);
 assert.equal(h.latest().length,0,'cached resume does not expose stored tours as live inventory');
 const complete=h.events.filter(e=>e.type==='complete').at(-1);assert.ok(complete);
 assert.equal(complete.cachedResume,true);assert.equal(complete.canContinue,false);assert.equal(complete.sources.database.status,'skipped');
 assert.deepEqual(JSON.parse(JSON.stringify(complete.union)),{hotels:0,offers:0,hotelsByProvider:{},offersByProvider:{},providerSets:{}});
});

test('direct ANEX initial search is limited to the first seven days of a wider user range',async()=>{
 const search={...trip,to:'2026-10-19'};
 const h=harness({
  anex:async body=>({response:{ok:true,json:async()=>directAnex(body,{offerRef:'anex_online:'+'1'.repeat(64),localId:301,searchRef:'1'.repeat(32)})}}),
  database:(i,p)=>snapshot(p,[])
 });
 await h.data.search(structuredClone(search),event=>h.events.push(event),[],{min:0,max:null});await flush();
 await h.poll();await flush();
 assert.equal(h.anexCalls.length,1,'one user search must schedule only one direct ANEX supplier window');
 assert.deepEqual([h.anexCalls[0].params.dateFrom,h.anexCalls[0].params.dateTo],['2026-09-29','2026-10-05']);
 const receipt=h.events.filter(e=>e.type==='provider'&&e.provider==='anex'&&e.windowsLoaded===1).at(-1);
 assert.ok(receipt);
 assert.equal(receipt.status,'complete');assert.equal(receipt.windowsTotal,1);assert.equal(receipt.offers,1);
 const complete=h.events.filter(e=>e.type==='complete').at(-1);assert.ok(complete);
 assert.equal(complete.sources.anex.status,'complete');assert.equal(complete.sources.anex.windowsLoaded,1);assert.equal(complete.sources.anex.windowsTotal,1);
 assert.equal(h.latest().flatMap(hotel=>hotel.offers).filter(offer=>offer.provider==='anex').length,1);
});
test('direct Andromeda initial search is limited to the first seven days of a wider user range',async()=>{
 const search={...trip,to:'2026-10-19'};
 const h=harness({
  native:async body=>({response:{ok:true,json:async()=>directAndromeda(body,{offerRef:'offer_'+'4'.repeat(64),localId:304,searchRef:'4'.repeat(64)})}}),
  andromedaQuote:async body=>({response:{ok:true,status:200,json:async()=>({ok:true,data:body.action==='quote'?andromedaChoice(304):andromedaVerified(304)})}}),
  database:(i,p)=>snapshot(p,[])
 });
 await h.data.search(structuredClone(search),event=>h.events.push(event),[],{min:0,max:null});await flush();
 await h.poll();await flush();
 assert.equal(h.nativeCalls.length,1,'one user search must schedule only the first-week Andromeda supplier scope');
 assert.deepEqual([h.nativeCalls[0].params.dateFrom,h.nativeCalls[0].params.dateTo],['2026-09-29','2026-10-05']);
 const tv=h.calls.find(call=>call.action==='search_start');
 assert.ok(tv);assert.deepEqual([tv.params.dateFrom,tv.params.dateTo],['2026-09-29','2026-10-19'],'Tourvisor keeps the full user date range');
 assert.equal(h.dbBodies.length,0,'live search never reads LOCAL offers for the wide user range');
 const receipt=h.events.filter(e=>e.type==='provider'&&e.provider==='andromeda'&&e.pagesLoaded===1).at(-1);
 assert.ok(receipt);assert.equal(receipt.status,'complete');assert.equal(receipt.dateFrom,'2026-09-29');assert.equal(receipt.dateTo,'2026-10-05');
 const offer=h.latest().flatMap(hotel=>hotel.offers).find(item=>item.provider==='andromeda');
 await h.data.verifyAndromeda(offer);
 await h.data.verifyAndromeda(offer,{provider:'andromeda',outbound_ref:'flight_'+'2'.repeat(32),return_ref:'flight_'+'3'.repeat(32)});
 assert.equal(h.andromedaQuoteCalls.length,2);
 for(const request of h.andromedaQuoteCalls)assert.deepEqual(request.params,h.nativeCalls[0].params,'quote and selected flights must use the retained first-week search, not the wider Tourvisor range');
});

test('direct Andromeda keeps a shorter user range unchanged',async()=>{
 const search={...trip,to:'2026-10-03'};
 const h=harness({
  native:async body=>({response:{ok:true,json:async()=>directAndromeda(body,{offerRef:'offer_'+'5'.repeat(64),localId:305,searchRef:'5'.repeat(64)})}}),
  database:(i,p)=>snapshot(p,[])
 });
 await h.data.search(structuredClone(search),event=>h.events.push(event),[],{min:0,max:null});await flush();
 await h.poll();await flush();
 assert.equal(h.nativeCalls.length,1);
 assert.deepEqual([h.nativeCalls[0].params.dateFrom,h.nativeCalls[0].params.dateTo],[search.from,search.to]);
});

test('direct ANEX keeps a shorter user range unchanged',async()=>{
 const search={...trip,to:'2026-10-03'};
 const h=harness({
  anex:async body=>({response:{ok:true,json:async()=>directAnex(body,{offerRef:'anex_online:'+'2'.repeat(64),localId:302,searchRef:'2'.repeat(32)})}}),
  database:(i,p)=>snapshot(p,[])
 });
 await h.data.search(structuredClone(search),event=>h.events.push(event),[],{min:0,max:null});await flush();
 await h.poll();await flush();
 assert.equal(h.anexCalls.length,1);
 assert.deepEqual([h.anexCalls[0].params.dateFrom,h.anexCalls[0].params.dateTo],[search.from,search.to]);
});
test('Andromeda first page is immediately usable and later pages require explicit continuation',async()=>{
 const ref=page=>'offer_'+String(page).repeat(64);
 const h=harness({
  native:async body=>({response:{ok:true,json:async()=>directAndromeda(body,{offerRef:ref(body.page),localId:200+body.page,pagesCount:3,status:'complete'})}}),
  anex:async body=>({response:{ok:true,json:async()=>directAnex(body,{offerRef:'anex_online:'+'6'.repeat(64),localId:306,searchRef:'6'.repeat(32)})}}),
  database:(i,p)=>snapshot(p,[])
 });
 await h.start();await flush();
 assert.deepEqual(h.nativeCalls.map(call=>call.page),[1],'initial search must not drain Andromeda continuation pages');
 await h.poll();await flush();
 let complete=h.events.filter(e=>e.type==='complete').at(-1);assert.ok(complete);
 const ready=h.events.filter(e=>e.type==='provider'&&e.provider==='andromeda').at(-1);
 assert.equal(ready.status,'ready');assert.equal(ready.pagesLoaded,1);assert.equal(ready.pagesTotal,3);assert.equal(ready.offers,1);
 assert.equal(complete.sources.andromeda.status,'partial');assert.equal(complete.sources.andromeda.pagesLoaded,1);assert.equal(complete.canContinue,true);
 assert.equal(h.latest().flatMap(hotel=>hotel.offers).filter(offer=>offer.provider==='andromeda').length,1,'first page is selectable before continuation');
 await h.data.continueSearch();await flush();
 assert.deepEqual(h.nativeCalls.map(call=>call.page),[1,2],'one Continue click loads exactly one next Andromeda page per branch');
 complete=h.events.filter(e=>e.type==='complete').at(-1);assert.equal(complete.canContinue,true);
 assert.equal(h.latest().flatMap(hotel=>hotel.offers).filter(offer=>offer.provider==='andromeda').length,2);
 await h.data.continueSearch();await flush();
 assert.deepEqual(h.nativeCalls.map(call=>call.page),[1,2,3],'second Continue click loads the next page, never a background drain');
 complete=h.events.filter(e=>e.type==='complete').at(-1);assert.equal(complete.canContinue,false);
 assert.equal(complete.sources.andromeda.status,'complete');assert.equal(complete.sources.andromeda.pagesLoaded,3);assert.equal(complete.sources.andromeda.pagesTotal,3);
 assert.equal(h.latest().flatMap(hotel=>hotel.offers).filter(offer=>offer.provider==='andromeda').length,3);
 assert.equal(h.anexCalls.length,1,'Continue never replays direct ANEX initial inventory');
 assert.equal(h.calls.filter(c=>c.action==='search_continue').length,1,'Tourvisor continuation stops independently after it adds no inventory');
 assert.equal(h.dbBodies.length,0,'Andromeda continuation never rereads stored offers into the live union');
});
test('Andromeda continuation failure happens only after the button and preserves accepted first-page offers',async()=>{
 const ref=page=>'offer_'+String(page).repeat(64);
 const h=harness({
  native:async body=>body.page===1
   ?{response:{ok:true,json:async()=>directAndromeda(body,{offerRef:ref(1),localId:211,pagesCount:3,status:'complete'})}}
   :{response:{ok:false,status:503,json:async()=>({ok:false,error:'supplier_unavailable'})}},
  database:(i,p)=>snapshot(p,[])
 });
 await h.start();await flush();assert.deepEqual(h.nativeCalls.map(call=>call.page),[1]);
 await h.poll();await flush();
 const initial=h.events.filter(e=>e.type==='complete').at(-1);assert.equal(initial.canContinue,true);
 assert.ok(h.latest().flatMap(hotel=>hotel.offers).some(offer=>offer.provider==='andromeda'));
 await h.data.continueSearch();await flush();
 const receipt=h.events.filter(e=>e.type==='provider'&&e.provider==='andromeda'&&e.continuationFailed===true).at(-1);
 assert.deepEqual(h.nativeCalls.map(call=>call.page),[1,2]);assert.equal(receipt.status,'partial');
 assert.equal(receipt.pagesLoaded,1);assert.equal(receipt.pagesTotal,3);assert.equal(receipt.offers,1);
 assert.ok(h.latest().flatMap(hotel=>hotel.offers).some(offer=>offer.provider==='andromeda'),'failed continuation must not clear the accepted first page');
 const complete=h.events.filter(e=>e.type==='complete').at(-1);assert.ok(complete);
 assert.equal(complete.sources.andromeda.status,'partial');assert.equal(complete.sources.andromeda.continuationFailed,true);
 assert.equal(complete.canContinue,false,'failed branch is terminal for this search and is not replayed');
 assert.equal(await h.data.continueSearch(),false);assert.deepEqual(h.nativeCalls.map(call=>call.page),[1,2]);
});
test('stop aborts a pending explicit Andromeda continuation before another page is applied',async()=>{
 const page2=defer(),ref=page=>'offer_'+String(page).repeat(64);
 const h=harness({
  native:async body=>{
   if(body.page===2)await page2.promise;
   return {response:{ok:true,json:async()=>directAndromeda(body,{offerRef:ref(body.page),localId:220+body.page,pagesCount:3,status:'complete'})}};
  },
  database:(i,p)=>snapshot(p,[])
 });
 await h.start();await flush();await h.poll();await flush();
 assert.deepEqual(h.nativeCalls.map(call=>call.page),[1],'page 2 must not start before Continue');
 const pending=h.data.continueSearch();await waitFor(()=>h.nativeCalls.length===2,'explicit Continue must start page 2');
 const before=h.events.length;h.data.stop();page2.resolve();await pending;await flush();
 assert.deepEqual(h.nativeCalls.map(call=>call.page),[1,2],'stopped generation must never request page 3');
 assert.equal(h.events.length,before,'stopped generation must ignore the late continuation page');
});
test('native Andromeda offers are visible without any LOCAL live read',async()=>{
 const h=harness({
  browserCrypto:{subtle:{digest:async(...args)=>{await new Promise(resolve=>setTimeout(resolve,10));return crypto.webcrypto.subtle.digest(...args);}},getRandomValues:values=>crypto.webcrypto.getRandomValues(values)},
  native:async body=>({response:{ok:true,json:async()=>directAndromeda(body)}}),
  database:async()=>assert.fail('live search must not read LOCAL offers')
 });
 await h.start();await waitFor(()=>h.providers().includes('andromeda'),'successful native Andromeda must become visible directly');
 assert.ok(h.providers().includes('andromeda'));
 await h.poll();assert.deepEqual(h.providers(),['andromeda','tourvisor']);
 assert.equal(h.dbBodies.length,0);
 const final=h.events.filter(e=>e.type==='complete').at(-1);
 assert.equal(final.sources.andromeda.status,'complete');assert.equal(final.sources.andromeda.hotels,1);assert.equal(final.sources.andromeda.offers,1);
 assert.equal(final.union.hotelsByProvider.andromeda,1);assert.equal(final.union.offersByProvider.andromeda,1);
});
test('direct Andromeda verification uses exact same-provider quote without Tourvisor fallback',async()=>{
 const h=harness({
  native:async body=>({response:{ok:true,status:200,json:async()=>directAndromeda(body)}}),
  andromedaQuote:async body=>({response:{ok:true,status:200,json:async()=>({ok:true,data:andromedaVerified(101,'1499000')})}})
 });
 await h.start();await h.poll();
 const offer=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='andromeda');assert.ok(offer);
 const beforeTourvisor=h.calls.filter(call=>call.action==='search_start').length;
 const quote=await h.data.verifyAndromeda(offer);
 assert.equal(h.calls.filter(call=>call.action==='search_start').length,beforeTourvisor,'Andromeda verification never launches Tourvisor');
 assert.equal(h.andromedaQuoteCalls.length,1);
 const body=h.andromedaQuoteCalls[0],context=offer.raw.offer_context;
 assert.equal(body.action,'quote');assert.equal(body.generation,context.generation);assert.equal(body.page,context.page);
 assert.deepEqual(body.offer_context,{provider:'andromeda',search_ref:context.search_ref,generation:context.generation,page:context.page,offer_ref:context.offer_ref});
 assert.equal(body.listing_price_ref,'listing_'+'e'.repeat(64));assert.deepEqual(body.params,h.nativeCalls[0].params);
 assert.equal(Object.hasOwn(body,'price'),false);assert.equal(Object.hasOwn(body,'local_hotel_id'),false);
 assert.equal(quote.state,'quote_verified');assert.deepEqual(JSON.parse(JSON.stringify(quote.finalPrice)),{amount:'1499000',currency:'RUB'});
 assert.equal(quote.finalPriceVerified,true);assert.equal(quote.flightSelectionRequired,false);assert.equal(quote.flights.length,2);
 assert.ok(quote.flights.every(row=>!Object.hasOwn(row,'flightRef')),'verified public flights never invent continuation refs');
});
test('Andromeda flight choice continuation accepts only retained outbound and return refs',async()=>{
 let first=true;
 const h=harness({
  native:async body=>({response:{ok:true,status:200,json:async()=>directAndromeda(body)}}),
  andromedaQuote:async body=>{
   if(first){first=false;return {response:{ok:true,status:200,json:async()=>({ok:true,data:andromedaChoice(101)})}};}
   return {response:{ok:true,status:200,json:async()=>({ok:true,data:andromedaVerified(101,'1512345')})}};
  }
 });
 await h.start();await h.poll();
 const offer=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='andromeda');
 const pending=await h.data.verifyAndromeda(offer);
 assert.equal(pending.state,'flight_selection_required');assert.equal(pending.finalPrice,null);assert.equal(pending.flightSelectionRequired,true);
 assert.deepEqual(JSON.parse(JSON.stringify(pending.flights.map(row=>[row.direction,row.flightRef]))),[
  ['0','flight_'+'1'.repeat(32)],['0','flight_'+'2'.repeat(32)],['1','flight_'+'3'.repeat(32)]
 ]);
 await assert.rejects(h.data.verifyAndromeda(offer,{provider:'andromeda',outbound_ref:'flight_'+'9'.repeat(32),return_ref:'flight_'+'3'.repeat(32)}),/устарело/);
 assert.equal(h.andromedaQuoteCalls.length,1,'unknown opaque ref is rejected before HTTP');
 const verified=await h.data.verifyAndromeda(offer,{provider:'andromeda',outbound_ref:'flight_'+'2'.repeat(32),return_ref:'flight_'+'3'.repeat(32)});
 assert.equal(h.andromedaQuoteCalls.length,2);const continuation=h.andromedaQuoteCalls[1];
 assert.equal(continuation.action,'quote_select_flights');
 assert.deepEqual(JSON.parse(JSON.stringify(continuation.flight_selection)),{provider:'andromeda',outbound_ref:'flight_'+'2'.repeat(32),return_ref:'flight_'+'3'.repeat(32)});
 assert.equal(verified.state,'quote_verified');assert.equal(verified.finalPrice.amount,'1512345');
 assert.equal(await h.data.verifyAndromeda(offer,{provider:'andromeda',outbound_ref:'flight_'+'2'.repeat(32),return_ref:'flight_'+'3'.repeat(32)}),verified,'completed continuation reuses the receipt');
 assert.equal(await h.data.verifyAndromeda(offer),verified,'reopening retains the confirmed flight choice');
 assert.equal(h.andromedaQuoteCalls.length,2,'verified continuation cannot be replayed from cleared retained refs');
});
test('Andromeda retains one attempt per offer and one flight continuation',async()=>{
 const gate=defer();
 const h=harness({native:async body=>({response:{ok:true,status:200,json:async()=>directAndromeda(body)}}),
  andromedaQuote:async body=>{await gate.promise;return {response:{ok:true,status:200,json:async()=>({ok:true,data:andromedaVerified(101)})}};}});
 await h.start();await h.poll();const offer=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='andromeda');
 const first=h.data.verifyAndromeda(offer),second=h.data.verifyAndromeda(offer);
 // Attach rejection handlers before settling to report a duplicate abort as an assertion.
 const both=Promise.allSettled([first,second]);await flush();const requests=h.andromedaQuoteCalls.length;
 gate.resolve();const results=await both;
 assert.equal(requests,1,'double selection must share the first request');
 assert.ok(results.every(r=>r.status==='fulfilled'));
 assert.equal(results[0].value,results[1].value);
 assert.equal(await h.data.verifyAndromeda(offer),results[0].value,'reopening a confirmed offer reuses its exact receipt');
 assert.equal(h.andromedaQuoteCalls.length,1);
});
test('Andromeda first failure stays terminal and retains only safe diagnostic fields',async()=>{
 for(const failure of [
  {status:502,payload:{ok:false,error:'supplier_unavailable',failure_category:'supplier_auth'},category:'supplier_auth'},
  {status:422,payload:{ok:false,error:'quote_not_available'},category:'unavailable'},
  {status:429,payload:{ok:false,error:'monthly_quota_exhausted'},category:'limit'},
  {status:403,payload:{ok:false,error:'forbidden'},category:'access'},
  {status:502,payload:{ok:false,error:'private sid secret',failure_category:'private sid secret',message:'private sid secret'},category:'internal'},
  {status:0,category:'network'},
  {status:200,payload:{ok:true,data:{...andromedaVerified(101),final_price_verified:false}},category:'invalid_response'}
 ]){
  const h=harness({native:async body=>({response:{ok:true,status:200,json:async()=>directAndromeda(body)}}),
   andromedaQuote:async()=>{if(!failure.status)throw Error('private sid secret');return {response:{ok:failure.status===200,status:failure.status,json:async()=>failure.payload}};}});
  await h.start();await h.poll();const offer=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='andromeda');
  const first=await h.data.verifyAndromeda(offer).catch(e=>e),again=await h.data.verifyAndromeda(offer).catch(e=>e);
  assert.equal(h.andromedaQuoteCalls.length,1,'uncertain/failed quote must not be replayed');assert.equal(first,again);
  assert.equal(first.retryable,false);assert.equal(first.httpStatus,failure.status);assert.equal(first.failureCategory,failure.category);
  assert.doesNotMatch(first.message+JSON.stringify(first),/private|secret|sid/);
  assert(h.providers().includes('tourvisor'),'one failed quote must not remove other providers');
  await h.start();await h.poll();const fresh=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='andromeda');
  await h.data.verifyAndromeda(fresh).catch(()=>{});assert.equal(h.andromedaQuoteCalls.length,2,'only an explicit new search owns a new attempt');
  await assert.rejects(h.data.verifyAndromeda(offer),/устарело/);assert.equal(h.andromedaQuoteCalls.length,2);
 }
});
test('Andromeda rejection preserves bounded supplier facts through the browser diagnostic without replay',async()=>{
 for(const [phase,stage,code,expected,category='supplier_rejected'] of [
  ['initial','broninit','1108',{failureStage:'broninit',supplierCode:'1108'}],
  ['continuation','calc','E_PRICE',{failureStage:'calc',supplierCode:'E_PRICE'}],
  ['initial','get_flights','1110',{failureStage:'get_flights',supplierCode:'1110'}],
  ['initial','changeservice','x'.repeat(65),{failureStage:'changeservice'}],
  ['initial','broninit',1108,{failureStage:'broninit'}],
  ['initial','broninit','1108\n',{failureStage:'broninit'}],
  ['initial','broninit','private sid secret',{failureStage:'broninit'}],
  ['initial','private sid secret','1108',{}],
  ['initial','broninit','1108',{},'supplier_auth']
 ]){
  const h=harness({native:async body=>({response:{ok:true,status:200,json:async()=>directAndromeda(body)}}),
   andromedaQuote:async body=>({response:phase==='continuation'&&body.action==='quote'
    ?{ok:true,status:200,json:async()=>({ok:true,data:andromedaChoice(101)})}
    :{ok:false,status:502,json:async()=>({ok:false,failure_category:category,failure_stage:stage,supplier_code:code,
      message:'private sid secret',claimDocument:{secret:'private'},supplier_offer_id:'private'})}})});
  await h.start();await h.poll();const offer=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='andromeda');
  const selection={provider:'andromeda',outbound_ref:'flight_'+'1'.repeat(32),return_ref:'flight_'+'3'.repeat(32)};
  if(phase==='continuation')await h.data.verifyAndromeda(offer);
  const failure=await h.data.verifyAndromeda(offer,phase==='continuation'?selection:null).catch(error=>error);
  assert.equal(failure.failureStage,expected.failureStage);assert.equal(failure.supplierCode,expected.supplierCode);
  assert.equal(await h.data.verifyAndromeda(offer).catch(error=>error),failure,'reopening keeps the same failure facts');
  const diagnostic={provider:'andromeda',action:phase==='continuation'?'quote_select_flights':'quote',
   code:'quote_unconfirmed',httpStatus:502,failureCategory:category,...expected};
  assert.deepEqual(JSON.parse(JSON.stringify(h.quoteFailures)),[diagnostic],'one bounded diagnostic survives both quote stages');
  assert.deepEqual(h.quoteWarnings,['[AnyTour quote] '+JSON.stringify(diagnostic)]);
  assert.doesNotMatch(failure.message+JSON.stringify(failure)+JSON.stringify(h.quoteFailures),/private|secret|sid|claimDocument|supplier_offer_id/);
  assert.equal(h.andromedaQuoteCalls.length,phase==='continuation'?2:1,'diagnostics add no requests or retries');
 }
});
test('ANEX quote transport errors show safe text, clear the timer and cannot replay',async()=>{
 for(const mode of ['network','timeout','late','stopped']){
  const gate=defer();let signal;
  const h=harness({anex:async(body,requestSignal)=>{
   if(body.action==='quote_start'){
    signal=requestSignal;
    if(mode!=='late')signal.addEventListener('abort',()=>gate.reject(new DOMException('PRIVATE_ABORT','AbortError')),{once:true});
    return gate.promise;
   }
   const data=body.action==='search'?directAnex(body):body.action==='expand'?expandedAnex(body):currentAnexConcrete(body);
   return {response:{ok:true,status:200,json:async()=>data}};
  }});
  canonicalMeals(h);await h.start();await h.poll();
  const group=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
  const offer=(await h.data.expandAnexGroup(group)).offers[0];await h.data.verifyAnexConcrete(offer);
  const pending=h.data.verifyAnexPackage(offer).catch(e=>e);
  const timer=[...h.timers.values()].find(t=>t.delay===65000);assert.ok(timer);
  if(mode==='network')gate.reject(new TypeError('Failed to fetch PRIVATE_URL'));
  else if(mode==='stopped')h.data.stop();
  else{
   timer.fn();
   if(mode==='late')gate.resolve({response:{ok:true,status:200,json:async()=>({ok:true,data:{status:'quote_unknown'}})}});
  }
  const error=await pending;
  assert.equal(signal.aborted,mode!=='network');
  assert.match(error.message,mode==='stopped'?/Проверка прервана/:mode==='network'?/Не удалось получить ответ ANEX/:/Время ожидания ответа ANEX истекло/);
  assert.doesNotMatch(error.message+JSON.stringify(h.quoteWarnings),/PRIVATE|Failed to fetch|AbortError/);
  assert.ok(![...h.timers.values()].includes(timer));
  if(mode!=='stopped')assert.equal(await h.data.verifyAnexPackage(offer).catch(e=>e),error);
  assert.equal(h.anexCalls.filter(c=>c.action==='quote_start').length,1);
 }
});
test('ordinary ANEX quote failure preserves only fixed reasons without a diagnostic request or replay',async()=>{
 for(const reason of ['ANEX_QUOTE_IDENTITY_UNCONFIRMED','ANEX_QUOTE_HTTP_ERROR','ANEX_QUOTE_SUPPLIER_REJECTED',
  'ANEX_QUOTE_UNKNOWN','ANEX_QUOTE_HTTP_ERROR private sid secret','ANEX_TOKEN_PRIVATE']){
  const h=harness({anex:async body=>{
   const value=body.action==='search'?directAnex(body):body.action==='expand'?expandedAnex(body):
    body.action==='offer'?currentAnexConcrete(body):{ok:true,data:{...body,provider:'anex',status:'quote_failed',reason}};
   return {response:{ok:true,status:200,json:async()=>value}};
  }});
  canonicalMeals(h);await h.start();await h.poll();
  const group=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
  const concrete=(await h.data.expandAnexGroup(group)).offers[0];await h.data.verifyAnexConcrete(concrete);
  const before=h.anexCalls.length;
  const error=await h.data.verifyAnexPackage(concrete).catch(e=>e);
  assert.match(error.message,/ANEX не подтвердил/);
  assert.equal(await h.data.verifyAnexPackage(concrete).catch(e=>e),error);
  const known=['ANEX_QUOTE_IDENTITY_UNCONFIRMED','ANEX_QUOTE_HTTP_ERROR','ANEX_QUOTE_SUPPLIER_REJECTED','ANEX_QUOTE_UNKNOWN'].includes(reason);
  assert.deepEqual(h.quoteWarnings,['[AnyTour quote] '+JSON.stringify({provider:'anex',action:'quote_start',
   code:'quote_unconfirmed',httpStatus:200,...(known?{failureReason:reason}:{}),responseStatus:'quote_failed'})]);
  assert.equal(h.anexCalls.length,before+1);assert.equal(h.anexCalls.at(-1).action,'quote_start');
  assert.doesNotMatch(h.quoteWarnings.join(''),/private|secret|sid|TOKEN|offer_ref|search_ref/);
 }
});
test('ANEX identity diagnostics contain only fixed fields and classifications',async()=>{
 for(const reason of ['ANEX_QUOTE_IDENTITY_UNCONFIRMED','ANEX_QUOTE_HTTP_ERROR']){
  const h=harness({anex:async body=>{
   const value=body.action==='search'?directAnex(body):body.action==='expand'?expandedAnex(body):
    body.action==='offer'?currentAnexConcrete(body):{ok:true,data:{...body,provider:'anex',status:'quote_failed',reason,
     failure_stage:reason==='ANEX_QUOTE_IDENTITY_UNCONFIRMED'?'start':'private',
     identity_mismatches:{checkin:'format',children:'missing',meal:'mismatch',hotel:'private',private:'mismatch',room:{secret:'private'}}}};
   return {response:{ok:true,status:200,json:async()=>value}};
  }});
  canonicalMeals(h);await h.start();await h.poll();
  const group=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
  const concrete=(await h.data.expandAnexGroup(group)).offers[0];await h.data.verifyAnexConcrete(concrete);
  const before=h.anexCalls.length;
  const error=await h.data.verifyAnexPackage(concrete).catch(e=>e);
  assert.equal(await h.data.verifyAnexPackage(concrete).catch(e=>e),error);
  assert.deepEqual(JSON.parse(h.quoteWarnings[0].slice('[AnyTour quote] '.length)),{provider:'anex',action:'quote_start',
   code:'quote_unconfirmed',httpStatus:200,failureReason:reason,
   ...(reason==='ANEX_QUOTE_IDENTITY_UNCONFIRMED'?{identityMismatches:{checkin:'format',children:'missing',meal:'mismatch'},failureStage:'start'}:{}),responseStatus:'quote_failed'});
  assert.equal(h.anexCalls.length,before+1);
  assert.doesNotMatch(h.quoteWarnings.join(''),/private|secret/);
 }
});
test('ordinary ANEX failures log only fixed stages and bounded HTTP statuses without replay',async()=>{
 for(const [reason,stage,status,expected] of [
  ['ANEX_QUOTE_HTTP_ERROR','transports',503,{failureStage:'transports',supplierHttpStatus:503}],
  ['ANEX_QUOTE_HTTP_ERROR','start',401,{failureStage:'start',supplierHttpStatus:401}],
  ['ANEX_QUOTE_HTTP_ERROR','private',503,{supplierHttpStatus:503}],
  ['ANEX_QUOTE_HTTP_ERROR','calcfull','503',{failureStage:'calcfull'}],
  ['ANEX_QUOTE_HTTP_ERROR','SetTransport',600,{failureStage:'SetTransport'}],
  ['ANEX_QUOTE_HTTP_ERROR','start',99,{failureStage:'start'}],
  ['ANEX_QUOTE_HTTP_ERROR','start','private secret',{failureStage:'start'}],
  ['ANEX_QUOTE_TRANSPORT_ERROR','transports',503,{failureStage:'transports'}],
  ['ANEX_QUOTE_PRIVATE','start',503,{}]
 ]){
  const h=harness({anex:async body=>{
   const value=body.action==='search'?directAnex(body):body.action==='expand'?expandedAnex(body):
    body.action==='offer'?currentAnexConcrete(body):{ok:true,data:{...body,provider:'anex',status:'quote_failed',reason,
     failure_stage:stage,supplier_http_status:status,message:'private response body'}};
   return {response:{ok:true,status:200,json:async()=>value}};
  }});
  canonicalMeals(h);await h.start();await h.poll();
  const group=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
  const concrete=(await h.data.expandAnexGroup(group)).offers[0];await h.data.verifyAnexConcrete(concrete);
  const before=h.anexCalls.length;
  const error=await h.data.verifyAnexPackage(concrete).catch(e=>e);
  assert.equal(await h.data.verifyAnexPackage(concrete).catch(e=>e),error);
  assert.deepEqual(JSON.parse(h.quoteWarnings[0].slice('[AnyTour quote] '.length)),{provider:'anex',action:'quote_start',
   code:'quote_unconfirmed',httpStatus:200,...(reason!=='ANEX_QUOTE_PRIVATE'?{failureReason:reason}:{}),...expected,responseStatus:'quote_failed'});
  assert.equal(h.anexCalls.length,before+1);
  assert.doesNotMatch(h.quoteWarnings.join(''),/private|secret|PRIVATE|response body/);
 }
});
test('ANEX shows temporary unavailability only for the current package supplier 502 or 503 and never repeats it',async()=>{
 const message='Расчёт ANEX временно недоступен. Цена и наличие требуют уточнения.';
 const choice='anex_quote:'+'d'.repeat(64);
 for(const [stage,override,specific=false] of [
  ['start',{},true],['transports',{},true],['SetTransport',{},true],['calcfull',{},true],
  ['start',{reason:'ANEX_QUOTE_TRANSPORT_ERROR'}],['start',{supplier_http_status:'503'}],['start',{supplier_http_status:502},true],['start',{supplier_http_status:401}],
  ['start',{provider:'other'}],['start',{generation:-1}],['start',{search_ref:'foreign'}],['calcfull',{offer_ref:'foreign'}],
  ['start',{final_price_verified:true}],['start',{selection_state:'preview_only'}],['start',{status:'quote_unknown'}],
  ['start',{failure_stage:'calcfull'}],['calcfull',{failure_stage:'start'}],['start',{failure_stage:'unknown'}],
  ['start',{outer:true}]
 ]){
  const pair=['SetTransport','calcfull'].includes(stage);
  const h=harness({anex:async body=>{
   const identity={provider:'anex',generation:body.generation,search_ref:body.search_ref,offer_ref:body.offer_ref,
    selection_state:'disabled',final_price_verified:false,offer:null};
   const failed=body.action===(pair?'quote_calculate':'quote_start');
   const data={...identity,status:'quote_failed',reason:'ANEX_QUOTE_HTTP_ERROR',failure_stage:stage,
    supplier_http_status:503,repricing:{enabled:false,max_pairs:3,used_pairs:pair?1:0,remaining_pairs:0},...override};
   const value=body.action==='search'?directAnex(body):body.action==='expand'?expandedAnex(body):
    body.action==='offer'?currentAnexConcrete(body):failed?{ok:true,data}:{ok:true,data:{...identity,status:'quote_choices',
     choices:[{choice_ref:choice,legs:[{label:'OUT'},{label:'BACK'}]}]}};
   const outer=failed&&override.outer;
   return {response:{ok:!outer,status:outer?503:200,json:async()=>value}};
  }});
  canonicalMeals(h);await h.start();await h.poll();
  const group=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
  const concrete=(await h.data.expandAnexGroup(group)).offers[0];await h.data.verifyAnexConcrete(concrete);
  if(pair)assert.equal((await h.data.verifyAnexPackage(concrete)).state,'quote_choices');
  const before=h.anexCalls.length;
  const error=await h.data.verifyAnexPackage(concrete,pair?choice:null).catch(e=>e);
  if(specific)assert.equal(error.message,message);
  else assert.match(error.message,/ANEX не подтвердил/);
  assert.equal(await h.data.verifyAnexPackage(concrete).catch(e=>e),error);
  assert.equal(h.data.anexPackagePrices(concrete).length,0);
  assert.equal(h.anexCalls.length,before+1);
 }
});
test('ANEX ordinary rejection distinguishes fixed response states without exposing response content',async()=>{
 for(const status of ['quote_unavailable','quote_expired','quote_unknown','quote_selection_locked','expired','mismatch','not_loaded',
  'identity_unresolved','identity_changed','not_available','quote_choices','quote_verified','PRIVATE_SESSION_STATUS',null,{private:'secret'}]){
  const h=harness({anex:async body=>{
   const value=body.action==='search'?directAnex(body):body.action==='expand'?expandedAnex(body):
    body.action==='offer'?currentAnexConcrete(body):{ok:true,data:{...body,provider:'anex',status,message:'PRIVATE_RESPONSE'}};
   return {response:{ok:true,status:200,json:async()=>value}};
  }});
  canonicalMeals(h);await h.start();await h.poll();
  const group=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='anex');
  const concrete=(await h.data.expandAnexGroup(group)).offers[0];await h.data.verifyAnexConcrete(concrete);
  const before=h.anexCalls.length;const failure=await h.data.verifyAnexPackage(concrete).catch(e=>e);
  assert.match(failure.message,/ANEX не подтвердил/);
  assert.equal(await h.data.verifyAnexPackage(concrete).catch(e=>e),failure);
  const diagnostic=JSON.parse(h.quoteWarnings[0].slice('[AnyTour quote] '.length));
  assert.equal(diagnostic.responseStatus,typeof status==='string'&&!status.startsWith('PRIVATE')?status:'unknown');
  assert.equal(h.anexCalls.length,before+1);
  assert.doesNotMatch(h.quoteWarnings.join(''),/private|secret|PRIVATE|message/);
 }
});
test('SAMO continuation identifies fixed quote guards and rejects arbitrary reason text',async()=>{
 for(const reason of ['ANDROMEDA_SELECTED_FLIGHTS_INVALID','ANDROMEDA_FINAL_PRICE_MISSING',
  'ANDROMEDA_QUOTE_CHECKPOINT_INVALID','ANDROMEDA_TOKEN_PRIVATE','ANDROMEDA_SELECTED_FLIGHTS_INVALID private sid secret']){
  const h=harness({native:async body=>({response:{ok:true,status:200,json:async()=>directAndromeda(body)}}),
   andromedaQuote:async body=>({response:body.action==='quote'
    ?{ok:true,status:200,json:async()=>({ok:true,data:andromedaChoice(101)})}
    :{ok:false,status:502,json:async()=>({ok:false,failure_category:'quote_state',failure_reason:reason})}})});
  await h.start();await h.poll();const offer=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='andromeda');
  await h.data.verifyAndromeda(offer);
  const selection={provider:'andromeda',outbound_ref:'flight_'+'1'.repeat(32),return_ref:'flight_'+'3'.repeat(32)};
  const error=await h.data.verifyAndromeda(offer,selection).catch(e=>e);
  const known=['ANDROMEDA_SELECTED_FLIGHTS_INVALID','ANDROMEDA_FINAL_PRICE_MISSING','ANDROMEDA_QUOTE_CHECKPOINT_INVALID'].includes(reason);
  assert.equal(error.failureReason,known?reason:undefined);
  assert.equal(await h.data.verifyAndromeda(offer).catch(e=>e),error);
  assert.equal(h.quoteWarnings.length,1);assert.equal(h.quoteFailures.length,1);
  assert.equal(h.quoteFailures[0].failureReason,known?reason:undefined);
  assert.equal(h.quoteFailures[0].action,'quote_select_flights');
  assert.doesNotMatch(h.quoteWarnings.join(''),/private|secret|sid|TOKEN|offer_ref|search_ref/);
  assert.equal(h.andromedaQuoteCalls.length,2);
 }
});
test('failed flight confirmation cannot be restarted by reopening the offer or changing flights',async()=>{
 const h=harness({native:async body=>({response:{ok:true,status:200,json:async()=>directAndromeda(body)}}),
  andromedaQuote:async body=>({response:body.action==='quote'?{ok:true,status:200,json:async()=>({ok:true,data:andromedaChoice(101)})}:{ok:false,status:502,json:async()=>({ok:false,error:'supplier_unavailable',failure_category:'quote_state'})}})});
 await h.start();await h.poll();const offer=h.latest().flatMap(row=>row.offers).find(o=>o.provider==='andromeda');
 await h.data.verifyAndromeda(offer);
 const selection={provider:'andromeda',outbound_ref:'flight_'+'1'.repeat(32),return_ref:'flight_'+'3'.repeat(32)};
 const error=await h.data.verifyAndromeda(offer,selection).catch(e=>e);
 assert.equal(error.failureCategory,'quote_state');
 assert.equal(await h.data.verifyAndromeda(offer).catch(e=>e),error,'offer reopening retains continuation failure');
 await assert.rejects(h.data.verifyAndromeda(offer,{...selection,outbound_ref:'flight_'+'2'.repeat(32)}));
 assert.equal(h.andromedaQuoteCalls.length,2,'no second supplier continuation');
});
test('Stop aborts pending Andromeda quote and stale result cannot be accepted',async()=>{
 const gate=defer();let quoteSignal=null;
 const h=harness({
  native:async body=>({response:{ok:true,status:200,json:async()=>directAndromeda(body)}}),
  andromedaQuote:async(body,signal)=>{quoteSignal=signal;await gate.promise;return {response:{ok:true,status:200,json:async()=>({ok:true,data:andromedaVerified(101)})}};}
 });
 await h.start();await h.poll();
 const offer=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='andromeda');
 const pending=h.data.verifyAndromeda(offer);await waitFor(()=>quoteSignal!==null,'pending Andromeda quote required');
 assert.equal(quoteSignal.aborted,false);h.data.stop();assert.equal(quoteSignal.aborted,true);
 gate.resolve();await assert.rejects(pending,/Условия поиска изменились/);
});
test('Andromeda quote response fails closed on price, identity and flight-ref corruption',async()=>{
 const invalid=[
  {...andromedaVerified(102)},
  {...andromedaVerified(101),booking_enabled:true},
  {...andromedaVerified(101),final_price_verified:false},
  {...andromedaVerified(101),final_price:{amount:'0',currency:'RUB'}},
  {...andromedaVerified(101),final_price:{amount:'1000',currency:'USD'}},
  {...andromedaChoice(101),flights:[{...andromedaChoice(101).flights[0],flight_ref:'bad'}]},
  {...andromedaChoice(101),flights:andromedaChoice(101).flights.filter(row=>row.direction==='0')}
 ];
 for(const payload of invalid){
  const h=harness({
   native:async body=>({response:{ok:true,status:200,json:async()=>directAndromeda(body)}}),
   andromedaQuote:async()=>({response:{ok:true,status:200,json:async()=>({ok:true,data:payload})}})
  });
  await h.start();await h.poll();const offer=h.latest().flatMap(row=>row.offers).find(item=>item.provider==='andromeda');
  await assert.rejects(h.data.verifyAndromeda(offer),/некорректное подтверждение/);
 }
});
test('Andromeda failure is isolated from Tourvisor inventory',async()=>{
 const h=harness({native:async()=>({response:{ok:false,status:503,json:async()=>({ok:false,error:'supplier_unavailable'})}})});
 await h.start();await flush();await h.poll();assert.ok(h.latest().length);
 assert.ok(h.events.some(e=>e.type==='provider'&&e.provider==='andromeda'&&e.status==='error'));
 assert.ok(h.events.some(e=>e.type==='complete'));assert.equal(h.nativeCalls.length,1);
});
test('stopped generation ignores a late Andromeda completion without DB live reads',async()=>{
 const gate=defer();const h=harness({native:async body=>{await gate.promise;return {response:{ok:true,json:async()=>({ok:true,data:{provider:'andromeda',generation:body.generation,hotels:[]}})}};}});
 await h.start();assert.equal(h.nativeCalls.length,1);assert.equal(h.dbBodies.length,0);h.data.stop();gate.resolve();await flush();
 assert.equal(h.dbBodies.length,0);assert.equal(h.events.some(e=>e.type==='provider'&&e.status==='complete'),false);
});
test('127 hotels are requested and retained, not the former 100',async()=>{
 const h=harness({api:action=>action==='search_results'?live(127):undefined});await h.start();await h.poll();
 assert.equal(h.calls.find(c=>c.action==='search_results').params.limit,5000);assert.equal(h.latest().length,127);
});
test('continuation stops after a completed read adds no Tourvisor inventory',async()=>{
 const h=harness();await h.start();await h.poll();
 assert.equal(h.events.filter(e=>e.type==='complete').at(-1).canContinue,true);
 await h.data.continueSearch();await flush();
 const final=h.events.filter(e=>e.type==='complete').at(-1);
 assert.equal(final.continued,true);assert.equal(final.canContinue,false);
 assert.deepEqual(JSON.parse(JSON.stringify(final.continuationGrowth)),{before:{hotels:1,offers:1},after:{hotels:1,offers:1},grew:false});
 assert.equal(await h.data.continueSearch(),false);
 assert.equal(h.calls.filter(c=>c.action==='search_continue').length,1);
});
test('continuation remains available only while Tourvisor inventory grows',async()=>{
 let continued=0;
 const h=harness({api:(action)=>{
  if(action==='search_continue'){continued++;return {requestCount:1};}
  if(action==='search_results')return live(continued?2:1);
 }});
 await h.start();await h.poll();
 await h.data.continueSearch();await flush();
 let final=h.events.filter(e=>e.type==='complete').at(-1);
 assert.equal(final.canContinue,true);assert.equal(final.continuationGrowth.grew,true);
 assert.deepEqual(JSON.parse(JSON.stringify(final.continuationGrowth.before)),{hotels:1,offers:1});
 assert.deepEqual(JSON.parse(JSON.stringify(final.continuationGrowth.after)),{hotels:2,offers:2});
 await h.data.continueSearch();await flush();
 final=h.events.filter(e=>e.type==='complete').at(-1);
 assert.equal(final.canContinue,false);assert.equal(final.continuationGrowth.grew,false);
 assert.equal(await h.data.continueSearch(),false);
 assert.equal(h.calls.filter(c=>c.action==='search_continue').length,2);
});
test('continuation keeps search identity and synchronously rejects double click',async()=>{
 const pending=defer();const h=harness({api:action=>action==='search_continue'?pending.promise:undefined});await h.start();await h.poll();
 const first=h.data.continueSearch();assert.equal(await h.data.continueSearch(),false);pending.resolve({requestCount:1});await first;await flush();
 assert.equal(h.calls.filter(c=>c.action==='search_continue').length,1);assert.equal(h.calls.filter(c=>c.action==='search_start').length,1);assert.equal(h.searchId,9001);
 assert.equal(h.dbBodies.length,0,'Tourvisor continuation never rereads LOCAL live offers');assert.ok(h.events.some(e=>e.type==='loading'&&e.continued));
});
test('uncertain continuation response retries reads, not the supplier continuation',async()=>{
 const h=harness({api:action=>{if(action==='search_continue')throw Error('fixture response lost');}});await h.start();await h.poll();
 const before=JSON.stringify(h.latest());await h.data.continueSearch();assert.equal(JSON.stringify(h.latest()),before);
 assert.ok(h.events.at(-1).retryRead);await h.data.continueSearch();await flush();assert.equal(h.calls.filter(c=>c.action==='search_continue').length,1);
});
test('failed final results read is retried without replaying continuation',async()=>{
 let fail=false;const h=harness({api:action=>{if(action==='search_results'&&fail){fail=false;throw Error('fixture results unavailable');}}});
 await h.start();await h.poll();fail=true;await h.data.continueSearch();assert.ok(h.events.at(-1).retryRead);
 await h.data.continueSearch();await flush();assert.equal(h.calls.filter(c=>c.action==='search_continue').length,1);assert.ok(h.latest().length);
});
test('expired continuation retains inventory but blocks another request',async()=>{
 const h=harness({api:action=>{if(action==='search_continue')throw Object.assign(Error('expired'),{status:410});}});await h.start();await h.poll();
 await h.data.continueSearch();assert.equal(h.events.at(-1).canContinue,false);assert.equal(await h.data.continueSearch(),false);assert.ok(h.latest().length);
});
test('new generation rejects a previous pending continuation',async()=>{
 const pending=defer();const h=harness({api:action=>action==='search_continue'?pending.promise:undefined});await h.start();await h.poll();
 const old=h.data.continueSearch();await h.start();const count=h.events.length;pending.resolve({requestCount:1});await old;await flush();assert.equal(h.events.length,count);
 assert.equal(h.calls.filter(c=>c.action==='search_start').length,2);
});
test('stopping synchronously on loading starts no requests',async()=>{
 const h=harness({onEvent:(e,data)=>{if(e.type==='loading')data.stop();}});await h.start();
 assert.equal(h.calls.length,0);assert.equal(h.dbBodies.length,0);assert.equal(h.events.length,1);
});
test('stopping on progress starts no result read or completion',async()=>{
 const h=harness({onEvent:(e,data)=>{if(e.type==='progress')data.stop();}});await h.start();await h.poll();
 assert.equal(h.calls.filter(c=>c.action==='search_results').length,0);assert.equal(h.dbBodies.length,0);
 assert.equal(h.events.some(e=>e.type==='complete'),false);
});
test('stopping from a canonical render suppresses later callbacks',async()=>{
 const h=harness({onEvent:(e,data)=>{if(e.type==='results')data.stop();}});await h.start();await h.poll();
 const count=h.events.length;assert.ok(h.events.some(e=>e.type==='results'),'Tourvisor render must occur before Stop');
 await flush();assert.equal(h.events.length,count,'Stop blocks every later callback after the live render');
 assert.equal(h.events.some(e=>e.type==='complete'),false);assert.equal(h.events.some(e=>e.type==='database'),false);
});
// Calendar reuse is tested on the same real adapter/parser, with a controlled
// clock and explicit stored-listing expiries. These are not live price records.
const calendarFrom='2026-10-01',calendarTo='2026-10-31';
const calendarSnapshot=(params,expiresAt)=>{
 const data=snapshot(params,['tourvisor','anex','andromeda']);
 for(const group of data.hotels)for(const row of group.offers)row.expiresAt=expiresAt;
 return data;
};
const calendarRead=(h,signal,filters={},s=trip,from=calendarFrom,to=calendarTo)=>h.data.calendar(s,from,to,signal,filters);
test('calendar revisit reuses both successful windows without changing money or authority',async()=>{
 const now=Date.parse('2026-09-22T16:00:00Z');
 const h=harness({clock:()=>now,database:(i,p)=>calendarSnapshot(p,new Date(now+60000).toISOString())});
 const parser=h.win.AnyTourLocalDbProviderV1;let parses=0;
 h.win.AnyTourLocalDbProviderV1={...parser,parse(packet){parses++;return parser.parse(packet);}};
 const first=await calendarRead(h);assert.equal(h.dbBodies.length,2);const original=JSON.stringify(first);
 first[0].name='consumer mutation';first[0].offers[0].total=1;first[0].offers[0].raw.selectionEnabled=true;
 const second=await calendarRead(h);assert.equal(h.dbBodies.length,2,'Reopening the same month must not repeat successful DB reads');
 assert.equal(JSON.stringify(second),original);assert.equal(h.calls.length,0);assert.equal(h.nativeCalls.length,0);
 assert.equal(parses,2,'parse each response once and never parse a cached window');
 assert.ok(second.flatMap(hotel=>hotel.offers).every(o=>o.cached&&o.raw.selectionEnabled===false&&o.total===1500000));
});
test('failed second calendar window stays an error and retry reuses the first window only',async()=>{
 const now=Date.parse('2026-09-22T16:00:00Z');let fail=true;
 const h=harness({clock:()=>now,database:(i,p)=>{if(p.dateFrom==='2026-10-23'&&fail){fail=false;throw Error('fixture second window unavailable');}return calendarSnapshot(p,new Date(now+60000).toISOString());}});
 const firstWindows=[];
 await assert.rejects(h.data.calendar(trip,calendarFrom,calendarTo,undefined,{},(rows,window)=>firstWindows.push({rows,window})),/second window unavailable/);assert.equal(h.dbBodies.length,2);
 assert.equal(firstWindows.length,1,'The successful first window is delivered before a later window fails');
 assert.equal(firstWindows[0].rows.length,1);assert.equal(JSON.stringify(firstWindows[0].window),JSON.stringify({from:'2026-10-01',to:'2026-10-22',cached:false}));
 firstWindows[0].rows[0].name='consumer mutation';
 const retryWindows=[];
 const rows=await h.data.calendar(trip,calendarFrom,calendarTo,undefined,{},(windowRows,window)=>retryWindows.push({rows:windowRows,window}));assert.equal(h.dbBodies.length,3);assert.equal(rows.length,2);
 assert.equal(JSON.stringify(retryWindows.map(item=>item.window)),JSON.stringify([{from:'2026-10-01',to:'2026-10-22',cached:true},{from:'2026-10-23',to:'2026-10-31',cached:false}]));
 assert.notEqual(rows[0].name,'consumer mutation','Progressive consumer mutation cannot alter retained or returned rows');
 assert.deepEqual(h.dbBodies.map(p=>p.dateFrom),['2026-10-01','2026-10-23','2026-10-23']);
});
test('calendar reuse expires at the earliest listing expiry and at the thirty-second freshness bound',async()=>{
 for(const duration of [5000,86400000]){
  let now=Date.parse('2026-09-22T16:00:00Z');
  const h=harness({clock:()=>now,database:(i,p)=>{const data=calendarSnapshot(p,new Date(now+86400000).toISOString());data.hotels[0].offers[1].expiresAt=new Date(now+duration).toISOString();return data;}});
  await calendarRead(h,undefined,{},trip,calendarFrom,calendarFrom);
  now+=Math.min(duration,30000)-1;await calendarRead(h,undefined,{},trip,calendarFrom,calendarFrom);assert.equal(h.dbBodies.length,1);
  now++;await calendarRead(h,undefined,{},trip,calendarFrom,calendarFrom);assert.equal(h.dbBodies.length,2,'The exact expiry boundary must reread LOCAL');
 }
});
test('unknown expired malformed and empty calendar responses are never reused',async()=>{
 const now=Date.parse('2026-09-22T16:00:00Z');
 for(const expiry of [undefined,'not-a-time','2026-10-01T00:00:00',new Date(now).toISOString(),'empty']){
  const h=harness({clock:()=>now,database:(i,p)=>expiry==='empty'?snapshot(p,[]):calendarSnapshot(p,expiry)});
  await calendarRead(h,undefined,{},trip,calendarFrom,calendarFrom);await calendarRead(h,undefined,{},trip,calendarFrom,calendarFrom);
  assert.equal(h.dbBodies.length,2,String(expiry));
 }
});
test('calendar reuse is isolated by exact request criteria and retains fractional premium budgets',async()=>{
 const now=Date.parse('2026-09-22T16:00:00Z');
 const h=harness({clock:()=>now,database:(i,p)=>calendarSnapshot(p,new Date(now+60000).toISOString())});canonicalMeals(h);
 const variants=[{}, {max:600000}, {max:1500000.5}, {min:1000000,max:2000000}, {stars:[4]}, {stars:[5]}, {meals:['Всё включено']}, {meals:['Ультра всё включено']}];
 for(const filters of variants){await calendarRead(h,undefined,filters,trip,calendarFrom,calendarFrom);await calendarRead(h,undefined,filters,trip,calendarFrom,calendarFrom);}
 assert.equal(h.dbBodies.length,variants.length);assert.equal(h.dbBodies[2].priceTo,'1500000.5');
 for(const s of [{...trip,adults:3},{...trip,ages:[5]},{...trip,minNights:10,maxNights:10}])await calendarRead(h,undefined,{},s,calendarFrom,calendarFrom);
 assert.equal(h.dbBodies.length,variants.length+3);assert.equal(h.calls.length,0);
});
test('new search stop and live completion invalidate calendar reuse',async()=>{
 const now=Date.parse('2026-09-22T16:00:00Z');
 const h=harness({clock:()=>now,database:(i,p)=>calendarSnapshot(p,new Date(now+60000).toISOString())});
 const read=()=>calendarRead(h,undefined,{},trip,calendarFrom,calendarFrom);
 await read();await read();assert.equal(h.dbBodies.length,1);
 h.data.stop();await read();assert.equal(h.dbBodies.length,2);
 await h.start();const started=h.dbBodies.length;await read();assert.equal(h.dbBodies.length,started+1);
 await h.poll();const completed=h.dbBodies.length;await read();assert.equal(h.dbBodies.length,completed+1);
});
test('native completion invalidates a calendar window without a live DB reread or duplicate provider search',async()=>{
 const now=Date.parse('2026-09-22T16:00:00Z'),gate=defer();
 const h=harness({clock:()=>now,native:()=>gate.promise,database:(i,p)=>calendarSnapshot(p,new Date(now+60000).toISOString())});
 await h.start();await calendarRead(h,undefined,{},trip,calendarFrom,calendarFrom);const before=h.dbBodies.length;
 gate.resolve();await flush();assert.equal(h.dbBodies.length,before,'provider completion never rereads stored offers into live search');
 await calendarRead(h,undefined,{},trip,calendarFrom,calendarFrom);assert.equal(h.dbBodies.length,before+1,'next calendar read refreshes after cache invalidation');assert.equal(h.nativeCalls.length,1);
});
test('aborted or invalidated calendar requests cannot populate reusable results',async()=>{
 const now=Date.parse('2026-09-22T16:00:00Z');
 for(const abort of [true,false]){
 const gate=defer(),controller=new AbortController();
  const h=harness({clock:()=>now,database:(i,p)=>i===1?gate.promise:calendarSnapshot(p,new Date(now+60000).toISOString())});
  const delivered=[];
  const pending=h.data.calendar(trip,calendarFrom,calendarFrom,controller.signal,{},rows=>delivered.push(rows));await flush();
  if(abort)controller.abort();else h.data.stop();
  gate.resolve(calendarSnapshot(h.dbBodies[0],new Date(now+60000).toISOString()));
  if(abort)await assert.rejects(pending,{name:'AbortError'});else await pending;
  assert.equal(delivered.length,0,'Aborted or invalidated requests cannot progressively render stale rows');
  await calendarRead(h,undefined,{},trip,calendarFrom,calendarFrom);assert.equal(h.dbBodies.length,2);
  const cancelled=new AbortController();cancelled.abort();await assert.rejects(calendarRead(h,cancelled.signal,{},trip,calendarFrom,calendarFrom),{name:'AbortError'});
  assert.equal(h.dbBodies.length,2);
 }
});
test('calendar reuse has bounded entry and payload memory rather than an inventory cutoff',async()=>{
 const now=Date.parse('2026-09-22T16:00:00Z');
 const h=harness({clock:()=>now,database:(i,p)=>calendarSnapshot(p,new Date(now+60000).toISOString())});
 for(let day=1;day<=9;day++){const date='2026-10-'+String(day).padStart(2,'0');await calendarRead(h,undefined,{},trip,date,date);}
 await calendarRead(h,undefined,{},trip,'2026-10-09','2026-10-09');assert.equal(h.dbBodies.length,9);
 await calendarRead(h,undefined,{},trip,calendarFrom,calendarFrom);assert.equal(h.dbBodies.length,10,'The least recently used entry was evicted');
 const large=harness({clock:()=>now,database:(i,p)=>{const data=calendarSnapshot(p,new Date(now+60000).toISOString());data.hotels[0].hotel.description='x'.repeat(2200000);return data;}});
 const rows=await calendarRead(large,undefined,{},trip,calendarFrom,calendarFrom);assert.equal(rows.length,1,'Oversize valid results still return');
 await calendarRead(large,undefined,{},trip,calendarFrom,calendarFrom);assert.equal(large.dbBodies.length,2,'Oversize results are not retained in memory');
});

function cachedProviderSnapshot(params,provider,operatorName){
 const data=snapshot(params,[provider]),row=data.hotels[0].offers[0];
 row.listing.tour.party.child_ages=[];
 row.listing.operator={raw:operatorName,canonical_name:operatorName};
 return data;
}
test('accepted LOCAL stay labels survive actual tour selection without changing supplier facts',async()=>{
 const raw={id:'fictional-local-stay',provider:'tourvisor',price:129258,date:trip.from,nights:7,
  roomType:'standard land view',meal:{name:'AI',fullName:'AI - Все Включено'},operator:{name:'FUN&SUN'},
  localStay:{source:'anytour-hotel-stay-v2',room:{kind:'room',hotelId:501,id:11,revision:2,localKey:'room-11',nameRu:'Стандарт · территория'},
   meal:{kind:'meal',hotelId:501,id:12,revision:3,localKey:'meal-12',nameRu:'Программа питания отеля'}}};
 const original=JSON.stringify(raw),quoted={id:raw.id,price:129258,roomType:raw.roomType,meal:structuredClone(raw.meal)};
 const h=harness({api:action=>action==='tour'?structuredClone(quoted):undefined});await h.start();
 const initial=h.data.project([{id:501,name:'FICTIONAL LOCAL HOTEL',tours:[raw]}],trip)[0].offers[0];
 assert.equal(initial.room,'Стандарт · территория');assert.equal(initial.meal,'Программа питания отеля');
 for(const value of ['AI - Все Включено',{name:'AI',fullName:'AI - Все Включено'}])assert.equal(h.data.meal(value),'Всё включено');
 const visual=fs.readFileSync(path.join(rootDir,'v2/visual-search/app.js'),'utf8');
 const block=(start,end)=>{const a=visual.indexOf(start),b=visual.indexOf(end,a);assert(a>=0&&b>a);return visual.slice(a,b);};
 let contact=null,rendered=0;
 // This extracted preview owner runs in a browser window without public analytics.
 const ctx=vm.createContext({window:{},data:h.data,selectedOffer:initial,
  terminalOfferQuote:()=>false,isCurrentOfferRequest:()=>true,renderOfferProgress:()=>rendered++,openLeadPreview:o=>contact=o,
  esc:value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
  rangeText:(a,b)=>a+' → '+b,nightsText:n=>n+' ночей',guestsText:()=> '2 взрослых',icon:()=>'',
  offerQuoteFailure:(o,error)=>{throw error;}});
 vm.runInContext(block('const mealLabel=','const matchesMeal=')+block('function operatorLabel(','function operatorBadge(')+block('function chosenStayHTML(','function offerSelectionHint(')
  +block('async function quoteSelectedOffer(','async function openOffer('),ctx);
 const before=ctx.chosenStayHTML(initial),calls=h.calls.length;
 for(const operator of ['Туроператор уточняется',' On Request ',''])assert.doesNotMatch(ctx.chosenStayHTML({...initial,operator}),/<dt>Оператор<\/dt>/);
 assert.match(ctx.chosenStayHTML({...initial,operator:'Компания & партнёры'}),/<dt>Оператор<\/dt><dd>Компания &amp; партнёры<\/dd>/);
 await ctx.quoteSelectedOffer(initial,1);
 assert.equal(h.calls.length,calls+1,'one fictional quote only, no extra source reads');
 assert.equal(rendered,1);assert.equal(contact,ctx.selectedOffer,'the actual ordinary contact path consumes the same selected object');
 const selected=ctx.selectedOffer,after=ctx.chosenStayHTML(selected);
 for(const html of [before,after]){
  assert.match(html,/<dd>Стандарт · территория<\/dd>/);
  assert.match(html,/<dd>Программа питания отеля<\/dd>/);
 }
 assert.equal(selected.room,h.data.text(selected.tour.roomType),'raw room equality used by TV handoff remains intact');
 assert.equal(selected.meal,h.data.meal(selected.tour.meal),'raw meal equality used by TV handoff remains intact');
 assert.equal(selected.total,129258);assert.equal(selected.key,initial.key);assert.equal(selected.hotelId,501);
 assert.equal(JSON.stringify(selected.ages),JSON.stringify(initial.ages));assert.equal(selected.raw,raw);
 assert.equal(JSON.stringify(raw),original,'LOCAL presentation never rewrites supplier input/provenance');
 for(const [kind,field,quotedField,value]of [['room','room','roomType','different room'],['meal','meal','meal',{name:'BB'}]]){
  const tour={...selected.tour,[quotedField]:value},fallback=kind==='room'?h.data.text(value):h.data.meal(value);
  assert.equal(h.data.stayLabel({...selected,tour,[field]:fallback},kind),fallback,'changed quote fact cannot inherit an old LOCAL label');
 }
 for(const mutate of [
  o=>o.raw.localStay.source='unaccepted',o=>o.raw.localStay.room.hotelId=502,o=>o.raw.localStay.room.kind='meal',
  o=>o.raw.localStay.room.id=0,o=>o.raw.localStay.room.revision=0,o=>o.raw.localStay.room.localKey='',
  o=>o.tour.id='different-tour',o=>o.raw.roomType='different original room',
  o=>o.raw.localStay.room.nameRu='invalid\u0000label',o=>delete o.raw.localStay
 ]){
  const bad=structuredClone(selected);mutate(bad);
  assert.equal(h.data.stayLabel(bad,'room'),selected.room,'unaccepted, foreign or changed evidence stays verbatim');
 }
 const unknown={...selected,raw:{...raw,localStay:undefined}};
 assert.equal(h.data.stayLabel(unknown,'room'),'standard land view','no hotel-scoped mapping means no invented translation');
 for(const [kind,key,name,changed]of [['room','roomType','STANDARD','DELUXE'],['meal','meal','AI','UAI']]){
  const value={id:7,name,russianName:'Исходная подпись'},fallback=kind==='room'?h.data.text(value):h.data.meal(value);
  const sample={...selected,[kind]:fallback,raw:{...raw,[key]:value},tour:{...selected.tour,[key]:{...value}}};
  assert.notEqual(h.data.stayLabel(sample,kind),fallback,'matching complete raw fact may use the accepted LOCAL label');
  sample.tour[key].name=changed;
  assert.equal(h.data.stayLabel(sample,kind),fallback,'localized text cannot conceal a changed supplier name or qualifier');
 }
 assert.equal(h.data.stayLabel(selected,'invalid'),'');
 assert.equal(h.data.stayLabel({...selected,room:'On Request'},'room'),'On Request','changed displayed fact cannot be hidden');
 assert.equal(JSON.stringify(raw),original);
});

test('meal calendar requests exact canonical plans and refuses mismatched historical minima',async()=>{
 const h=harness({database:(i,p)=>snapshot(p,[]),observations:q=>observed(q,q.mealPlanIds.length?120000:50000)});
 await h.data.init();
 const signal=new AbortController().signal;
 const exact=await h.data.calendarPrices(trip,trip.from,trip.to,signal,{meals:['Всё включено']});
 assert.equal(exact.observations[0].price,120000);
 assert.deepEqual(h.observationCalls.at(-1).mealPlanIds,[7]);
 const before=h.observationCalls.length;
 const unknown=await h.data.calendarPrices(trip,trip.from,trip.to,signal,{meals:['Неизвестное питание']});
 assert.equal(unknown.observations.length,0);assert.equal(h.observationCalls.length,before);
 const bad=harness({database:(i,p)=>snapshot(p,[]),observations:q=>({...observed(q),mealPlanIds:[2]})});await bad.data.init();
 const rejected=await bad.data.calendarPrices(trip,trip.from,trip.to,signal,{meals:['Всё включено']});
 assert.equal(rejected.observations.length,0);assert.equal(rejected.partial,true);
});

// An unresolved fixture promise alone does not keep the Node event loop alive.
let pendingTest;
const incomplete=()=>{console.error('Unfinished inventory test:',pendingTest);process.exitCode=1;};
process.once('beforeExit',incomplete);
(async()=>{
 for(const [name,fn] of tests){
  pendingTest=name;
  await fn();
  console.log('PASS',name);
 }
 if(selectedBuild){
  assert(pairedFixtures>0);
  console.log('LIVE paired data and selected view fixtures',pairedFixtures);
 }
 console.log('SEARCH3_PROTOTYPE_INVENTORY_LIFECYCLE_OK',tests.length);
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>process.off('beforeExit',incomplete));
