'use strict';
// Exercise the two real home-only compiler paths without staging a full release.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const vm=require('node:vm'),zlib=require('node:zlib');
const {parsed}=require('../scripts/build/search3-js/compact.cjs');
const {homeForm,navigationForm,projectedAPI,privateFunctionBindings,syntax}=require('../scripts/build/search3-js/visual-entry.cjs');
const read=file=>fs.readFileSync(path.resolve(__dirname,'../v2',file),'utf8');
const gzip=code=>zlib.gzipSync(code,{level:9}).length;
const names=['init','countries','regions','stop','lookupHotels','restoreHotel','catalog','date','text','meal','stayLabel'];
const options={scope:'home',namespace:'AnyTourPrototypeData',extra:'navigationOnly:true,',names,hashes:['catalog','form','lifecycle','bridge']};

async function exercise(code){
 const calls=[],profile={catalog:'anytour',id:501,revision:1,name:'Отель',category:5};
 const root={URL,URLSearchParams,AbortController,DOMException,setTimeout,clearTimeout,addEventListener(){},location:new URL('https://home.invalid/'),
  V2_CONFIG:{search3FormOnly:true,search3PublicEntry:'live'},AnyTourPublicConfigV1:{valid:true,entry:'home'},
  fetch:async input=>{
   const url=new URL(input,'https://home.invalid/'),q=url.searchParams;
   calls.push(url.pathname+url.search);
   let data;
   if(q.get('anytourHotelId')==='501')data={source:'anytour-canonical-catalog',catalog:'anytour',item:profile};
   else if(q.get('countryId')==='4')data={items:[{id:101,country:{id:4}}]};
   else if(q.get('legacyHotelIds[]')==='101')data={source:'anytour-canonical-catalog',catalog:'anytour',items:[profile],
    requestedLegacyIds:['101'],links:[{legacyHotelId:101,anytourHotelId:501}],missingLegacyIds:[]};
   else if(q.get('oldLocalHotelIds[]')==='501')data={source:'anytour-local-tv-catalog-v1',catalog:'local-tv',
    requestedIds:[501],items:[],links:[],missingIds:[501]};
   else throw Error('Unexpected request '+url);
   return {ok:true,json:async()=>({ok:true,...data})};
  }};
 root.window=root;vm.createContext(root);
 vm.runInContext(read('search3-canonical-profiles-v1.js'),root);
 vm.runInContext(code,root);
 const api=root.AnyTourPrototypeData;
 assert(Object.isFrozen(api));assert.equal(api.navigationOnly,true);
 assert.deepEqual(Object.keys(api),['navigationOnly',...names]);
 api.catalog.countries.push({id:'4',name:'Турция',tourvisorIds:['4']});
 assert.equal((await api.lookupHotels('О','4')).length,0);
 const hotel=await api.restoreHotel(501,'4');
 assert.equal(hotel.id,501);assert.deepEqual(Array.from(hotel.legacyIds),['101']);
 const pending=api.lookupHotels('Отель','4');api.stop();
 await assert.rejects(pending,{name:'AbortError'});
 return JSON.stringify({calls,hotel,meal:api.meal('AI'),date:api.date('09.08.2027'),methods:names.map(k=>[k,api[k].name,api[k].length])});
}

(async()=>{
 const data=read('prototype-search/data.js');
 const shortNames=privateFunctionBindings(parsed(data).tree,{preserveFunctions:['andromedaPoint','normalizeAndromedaQuote']});
 const prev=await projectedAPI(data,{...options,scope:'baseline'});
 const after=await projectedAPI(data,options);
 assert.match(prev,/normalizeAnexFlights/);
 assert.match(prev,/function publish\(/);
 assert.doesNotMatch(after,/function (publish|offer|queueHotelContent)\(/);
 await assert.rejects(projectedAPI(data.replace('!context||!activeSearch','!context'),options),/refresh must be inert/);
 const compact=await projectedAPI(data,{...options,privateNames:shortNames});
 assert.equal(await exercise(compact),await exercise(after));
 assert.deepEqual(syntax(parsed(compact).tree,true),syntax(parsed(after).tree,true));
 assert(gzip(compact)<gzip(after));
 const standalone=await projectedAPI(data,{...options,privateNames:shortNames,scope:'standalone',names:[...names,'calendarPrices','observationScopeSupported']});
 assert.match(standalone,/function calendarPrices\(/);
 assert.match(standalone,/function restoreHotel\(/);
 assert.doesNotMatch(after,/normalizeAnex(Concrete|Flights|Additional)|tv_invalid_flights|ANEX_SEARCH_NOT_STARTED/);
 assert.equal(await exercise(after),await exercise(prev));
 assert(gzip(after)<gzip(prev));

 // A reachable table must survive. Never assume a getter, spread or call is inert.
 const fixture=source=>'(function(root){'+source+';function init(){return tvFailureCodes.has("active")}root.AnyTourPrototypeData=Object.freeze({init});})(window);';
 const probe=async source=>projectedAPI(fixture(source),{...options,names:['init']});
 const sample=await probe('const tvFailureCodes=new Set(["active"]),anexSearchFailureCodes=new Set(["dead"]);'+
  'const anexFollowUps=Object.freeze({value:root.getValue()}),anexSearchDiagnosticEnums=Object.freeze({...root.source}),anexClientGuards=new Set([root.checked])');
 assert.doesNotMatch(sample,/dead/);
 assert.match(sample,/Object\.freeze\(\{value:/);
 assert.match(sample,/Object\.freeze\(\{\.\.\./);
 const events=[],window={getValue(){events.push('call')},source:{get x(){events.push('spread')}},get checked(){events.push('getter')}};
 vm.runInNewContext(sample,{window});
 assert.equal(window.AnyTourPrototypeData.init(),true);
 assert.deepEqual(events,['call','spread','getter']);
 const shadow=await probe('const Set=root.factory,tvFailureCodes=new Set(["active"]),anexSearchFailureCodes=new Set(["observed"])');
 assert.match(shadow,/observed/);

 // Compare real submit, cancellation, single binding and generation
 // coalescing with the original navigation-only lifecycle.
 const source=read('prototype-search/search-lifecycle-v1.js');
 const marker='/* owner */\n';
 const compactLifecycle=await navigationForm(marker,source);
 assert(compactLifecycle.includes('/* Search3 navigation */'));
 assert.equal(await navigationForm(marker,source+' '),marker);
 assert(!compactLifecycle.includes('coverageGap'));
 async function verifyNavigation(code){
  const events=[],data={navigationOnly:true},window={AnyTourPrototypeData:data};
  vm.runInNewContext(code,{window,queueMicrotask});
  let submit,allowed=true;
  const form={addEventListener(type,fn){assert.equal(type,'submit');submit=fn;},
   requestSubmit(){events.push('request');submit({preventDefault(){events.push('prevent')}});}};
  const life=window.AnyTourPrototypeSearchLifecycleV1.create({data,form,canSubmit:()=>allowed,prepare(){assert.fail();},
   commit(){events.push('commit');},currentKey(){assert.fail();},afterSubmit:ok=>events.push(ok)});
  assert(life.bind());assert(!life.bind());assert.equal(life.run(),false);
  life.requestSubmit();life.invalidate();await Promise.resolve();assert.deepEqual(events,[]);
  life.requestSubmit();life.requestSubmit();await Promise.resolve();
  allowed=false;form.requestSubmit();
  assert.deepEqual(events,['request','prevent','commit',false,'request','prevent']);
 }
 await verifyNavigation(source);await verifyNavigation(compactLifecycle);
 for(const window of [{},{AnyTourPrototypeData:{navigationOnly:false}}]){
  vm.runInNewContext(compactLifecycle,{window});
  assert.equal(window.AnyTourPrototypeSearchLifecycleV1,undefined);
 }
 const app=read('visual-search/app.js'),privateNames=privateFunctionBindings(parsed(app).tree);
 const before=await homeForm(app,'owner'),optimized=await homeForm(app,'owner',privateNames);
 assert.deepEqual(syntax(parsed(optimized).tree,true),syntax(parsed(before).tree,true),'only private names change');
 assert(gzip(optimized)<gzip(before));
 console.log('PASS home projection, lookup/restore, cancellation, observable allocations and form syntax. gzip savings:',gzip(prev)-gzip(after),gzip(after)-gzip(compact),gzip(before)-gzip(optimized));
})().catch(error=>{console.error(error);process.exitCode=1;});
