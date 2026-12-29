'use strict';
// Run the real compiled home adapter, canonical reader, and native ID checks.
// All requests and script completions remain in this VM.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const vm=require('node:vm'),crypto=require('node:crypto'),zlib=require('node:zlib');
const {projectedAPI,privateFunctionBindings}=require('../scripts/build/search3-js/visual-entry.cjs');
const {parsed}=require('../scripts/build/search3-js/compact.cjs');
const read=f=>fs.readFileSync(path.resolve(__dirname,'../v2',f),'utf8');
const compiled=process.argv[2]&&path.resolve(process.argv[2]);
const asset=f=>compiled?fs.readFileSync(path.join(compiled,f),'utf8'):read(f);
const owner=asset('search3-canonical-profiles-v1.js'),source=read('prototype-search/data.js');
const digest=text=>crypto.createHash('sha256').update(text).digest('hex');
const options={scope:'home',namespace:'AnyTourPrototypeData',extra:'navigationOnly:true,',
 names:['init','countries','regions','stop','lookupHotels','restoreHotel','catalog','date','text','meal','stayLabel'],
 privateNames:privateFunctionBindings(parsed(source).tree,{preserveFunctions:['andromedaPoint','normalizeAndromedaQuote']})};
function fixture(code,{legacy=false,valid=true,mismatch=false}={}){
 const scripts=[],calls=[],timeouts=new Set();
 const item={catalog:'anytour',id:501,revision:1,name:'Отель',category:5};
 const root={URL,URLSearchParams,AbortController,DOMException,addEventListener(){},location:new URL('https://home.invalid/'),
  V2_CONFIG:{search3FormOnly:true,search3PublicEntry:'live'},AnyTourPublicConfigV1:{valid,profile:'live',entry:'home'},
  setTimeout(fn,ms){if(ms===5000){timeouts.add(fn);return fn}return setTimeout(fn,ms)},
  clearTimeout(timer){if(!timeouts.delete(timer))clearTimeout(timer)},
  document:{head:{append(el){scripts.push(el)}},createElement(tag){
   assert.equal(tag,'script');return {remove(){this.removed=true}};
  }},
  fetch:async input=>{
   const url=new URL(input,'https://home.invalid/'),q=url.searchParams;
   assert.equal(url.origin,'https://home.invalid');
   calls.push(url.pathname+url.search);
   let data;
   if(q.get('anytourHotelId')==='501')data={source:'anytour-canonical-catalog',catalog:'anytour',item:mismatch?{...item,id:999}:item};
   else if(q.get('countryId')==='4')data={items:[{id:101,country:{id:4}}]};
   else if(q.get('legacyHotelIds[]')==='101')data={source:'anytour-canonical-catalog',catalog:'anytour',items:[item],
    requestedLegacyIds:['101'],links:[{legacyHotelId:101,anytourHotelId:501}],missingLegacyIds:[]};
   else if(q.get('oldLocalHotelIds[]')==='501')data={source:'anytour-local-tv-catalog-v1',catalog:'local-tv',
    requestedIds:[501],items:[],links:[],missingIds:[501]};
   else throw Error('Unexpected request '+url);
   return {ok:true,json:async()=>({ok:true,...data})};
  }};
 root.window=root;vm.createContext(root);
 if(legacy)vm.runInContext(owner,root);
 vm.runInContext(code,root);
 const api=root.AnyTourPrototypeData;
 api.catalog.countries.push({id:'4',name:'Турция',tourvisorIds:['4']});
 function load(){
  const script=scripts.at(-1);
  assert.equal(script.src,'/search3-canonical-profiles-v1.js?v='+digest(owner).slice(0,12));
  assert.equal(script.integrity,'sha256-'+Buffer.from(digest(owner),'hex').toString('base64'));
  vm.runInContext(owner,root);script.onload();
  assert(script.removed);
 }
 return {scripts,calls,timeouts,load,restore:()=>api.restoreHotel(501,'4'),lookup:()=>api.lookupHotels('Отель','4')};
}
(async()=>{
 const pins=[digest(source),digest('form'),digest('lifecycle'),digest('bridge')];
 const legacy=await projectedAPI(source,{...options,hashes:pins});
 const current=compiled?asset('visual-search/home-data-v1.js'):await projectedAPI(source,{...options,hashes:[...pins,digest(owner)]});
 assert(current.split('\n',1)[0].endsWith(' '+digest(owner)+' */'),'canonical file pin');
 const old=fixture(legacy,{legacy:true}),baseline=await old.restore();
 assert.equal(old.scripts.length,0);assert.equal(baseline.id,501);assert.deepEqual(Array.from(baseline.legacyIds),['101']);
 const main=fixture(current);
 assert.equal((await main.lookup())[0].id,501);
 assert.equal(main.scripts.length,0,'autocomplete does not require the reader');
 const first=main.restore(),second=main.restore();
 assert.equal(main.scripts.length,1);main.load();
 for(const value of [await first,await second,await main.restore()])assert.equal(JSON.stringify(value),JSON.stringify(baseline));
 assert.equal(main.scripts.length,1);assert.equal(main.timeouts.size,0);
 assert.equal(main.calls.filter(url=>url.includes('anytourHotelId=501')).length,2,'coalesce active reads, recheck later');
 for(const failure of ['network','missing','timeout']){
  const f=fixture(current),pending=f.restore(),script=f.scripts[0];
  if(failure==='timeout')[...f.timeouts][0]();
  else if(failure==='network')script.onerror();
  else script.onload();
  await assert.rejects(pending,/Hotel catalogue unavailable/);
  assert(script.removed);assert.equal(f.calls.length,0);
  const retry=f.restore();assert.equal(f.scripts.length,2);f.load();
  assert.equal((await retry).id,501);
 }
 const mismatch=fixture(current,{mismatch:true}),wrong=mismatch.restore();mismatch.load();
 await assert.rejects(wrong,/Invalid own profile response/);
 assert.equal(mismatch.calls.length,1,'an invalid own ID cannot start matching');
 const invalid=fixture(current,{valid:false});
 await assert.rejects(invalid.restore(),/Hotel catalogue unavailable/);
 assert.equal(invalid.scripts.length,0);
 const saved=zlib.gzipSync(legacy).length+zlib.gzipSync(owner).length-zlib.gzipSync(current).length;
 assert(saved>3000);
 console.log('PASS home-only profile loading, canonical own/native restore, coalescing, pin, retry, timeout, invalid config, eager fallback');
})().catch(error=>{console.error(error);process.exitCode=1});
