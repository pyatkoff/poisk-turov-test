'use strict';
// Run on the served home and search adapters. Both response orders must
// preserve a complete gallery at the same revision as the small lookup.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(process.argv[2]),thumb='https://static.tourvisor.ru/hotel_pics/verybig/4/one.jpg',more=thumb.replace('one','two');
const key='a'.repeat(32),short='/visual-search/hotel-suggestions-v1.php';
const record={catalog:'anytour',name:'A',region:{name:'Belek'},category:5,id:91,revision:5,primaryImage:thumb};
async function check(home,enable,fullFirst){
 const calls=[],entry=home?'home':'search',location=new URL('https://example.test/'+(home?'':'poisk-turov/'));
 const window={location,Search3CanonicalProfilesV1:{create:()=>({})},AnyTourPublicConfigV1:{valid:true,entry,profile:'live'},
  V2_CONFIG:{localTvCatalogEnabled:true,search3PublicEntry:'live',search3FormOnly:home},
  document:{querySelector:selector=>enable&&selector==='script[data-search3-suggestions="1"]'}};
 let resolve,notice;
 const seen=new Promise(r=>notice=r),hold=new Promise(r=>resolve=r);
 const fetch=async input=>{
  const u=new URL(input,location),brief=u.pathname===short;calls.push(u.pathname);
  let p;
  if(u.pathname==='/data/hotel-search-v1.php')p={items:[{id:7,country:{id:4}}]};
  else if(u.searchParams.get('legacyHotelIds[]')==='7'){
   p={source:'anytour-canonical-catalog',catalog:'anytour',requestedLegacyIds:[7],items:[record],links:[{legacyHotelId:7,anytourHotelId:91}]};
  }else{
   assert.equal(u.searchParams.get('oldLocalHotelIds[]'),'91');
   p={source:'anytour-local-tv-catalog-v1',catalog:'local-tv',requestedIds:[91],links:[{oldLocalId:91,tourvisorHotelId:7}],
    missingIds:[],items:[{...record,catalog:'local-tv',id:7,name:'Local',...(!brief&&{images:[thumb,more],description:'Full'})}]};
   notice();if(brief&&fullFirst)await hold;
  }
  return {ok:true,json:async()=>({ok:true,...p,...(brief&&{view:'suggest',suggestionSets:{[thumb]:key}})})};
 };
 const name=home?'home-data-v1.js':'public-data-v1.js';
 vm.runInNewContext(fs.readFileSync(path.join(home?root:process.argv[3]||root,'visual-search',name),'utf8'),{window,fetch,URL,URLSearchParams,AbortController,DOMException,setTimeout,clearTimeout});
 const api=window.AnyTourPrototypeData;
 api.catalog.countries.push({id:'4',tourvisorIds:['4'],name:'Турция'});
 let update;
 const changed=new Promise(r=>update=r);
 const rows=await api.lookupHotels('AA','4',new AbortController().signal,update);
 assert.equal(rows[0].id,91);
 await seen;
 if(fullFirst){assert(await api.refreshHotelContent([91]));resolve();}
 const [result]=await changed;
 assert.equal(result.name,'Local');
 assert.deepEqual([...result.legacyIds],['7']);
 assert.equal(calls.filter(s=>s===short).length,enable?2:0);
 if(enable){
  assert.equal(api.catalog.suggestionSets.get(thumb),key);
  assert(!api.catalog.photoSets?.has(thumb));
 }
 if(!home){
  if(!fullFirst)assert(await api.refreshHotelContent([91]));
  const complete=api.hotelPresentation(record,{country:'4'});
  assert.equal(complete.note,'Full');assert.deepEqual([...complete.photos],[thumb,more]);
  assert(calls.includes('/_preview/search3-next-candidate/data/local-tv-catalog-read-v1.php'));
 }
}
(async()=>{
 const timer=setTimeout(()=>{throw Error('Missing callback or merged reads');},5000);
 for(const home of [true,false])for(const enable of [true,false])await check(home,enable,false);
 await check(false,true,true);clearTimeout(timer);
 console.log('PASS lookup, same-revision full reads in both orders, legacy fallback');
})().catch(error=>{console.error(error);process.exit(1);});
