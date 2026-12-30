'use strict';
// Run the actual adapter with a held session and fictional inventory. No HTTP.
const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto').webcrypto;
const {fixture,trip}=require('./search3-visual-live-fixture.cjs');
const source=fs.readFileSync(require.resolve('../v2/prototype-search/data.js'),'utf8');
const gate=()=>{let open;const wait=new Promise(resolve=>{open=resolve;});return {wait,open};};

async function setup(replaceRows=false,initialTokenReply=null){
 const {json}=fixture(),log=[],saved=[],token=gate(),plans=gate(),done=gate();
 const fetch=async(url,options={})=>{
  const body=JSON.parse(options.body||'{}');
  const action=new URL(url,'https://fixture.invalid').searchParams.get('action')||body.action;
  if(action==='tv_token'){
   log.push(action);await token.wait;
   if(initialTokenReply){
    const {status,body}=initialTokenReply;initialTokenReply=null;
    return {ok:false,status,text:async()=>body};
   }
   return {ok:true,text:async()=>JSON.stringify({ok:true,provider:'tourvisor',csrf:'b'.repeat(64)})};
  }
  if(action==='tv_search'){
   log.push(action);
   return {ok:true,text:async()=>JSON.stringify({ok:true,data:{provider:'tourvisor',generation:1,search_ref:'c'.repeat(32),data:{searchId:123}}})};
  }
  if(action==='meal_catalog'&&body.provider==='anex'){log.push('anex_plans');await plans.wait;}
  if(action==='search')log.push('anex_search');
  const reply=await json(url,options);
  if(action==='search'){
   const hotel=reply.data.hotels[0],tour=hotel.tours[0];
   hotel.tours=Array.from({length:300},(_,i)=>({...tour,meal:i%2?'BB':'AI',offer_ref:'anex_online:'+i.toString(16).padStart(64,'0')}));
  }
  return {ok:true,json:async()=>reply};
 };
 let rowsRead=0;
 const labels=[{get id(){
  if(++rowsRead===1&&replaceRows)queueMicrotask(()=>{data.catalog.meals=labels.slice();});
  return 7;
 },name:'AI'}];
 const window={
  location:new URL('https://fixture.invalid/poisk-turov/'),document:{currentScript:{dataset:{search3Empty:'1'}}},
  AnyTourPublicConfigV1:{valid:true,profile:'live',entry:'search'},
  V2_CONFIG:{anexApi:'/_preview/search3-anex-candidate/api-anex-search3-preview.php',search3PublicEntry:'live',search3TVSessionEnabled:true},
  V2Runtime:{setSearchId(){},api:async action=>{log.push(action);return labels;}},
  Search3CanonicalProfilesV1:{create:()=>({reset(){},clearOffers(){},read(){return [];},refresh(){},upsertLegacyOffer(id,tour){saved.push(tour);}})},
  fetch,crypto,TextEncoder
 };
 vm.runInNewContext(source,{window,fetch,URL,URLSearchParams,AbortController,DOMException,structuredClone,crypto,TextEncoder,setTimeout(){},clearTimeout(){}});
 const data=window.AnyTourPrototypeData;
 await data.init();
 data.catalog.meals=labels;
 const start=()=>data.search(trip,event=>{
  if(event.type==='loading')log.push(event.type);
  if(event.provider==='anex'&&event.status!=='loading')done.open(event);
 },[],{meals:['Всё включено']});
 return {data,start,log,token,plans,done,saved,reads:()=>rowsRead};
}

test('one session, one legacy index per ANEX page and catalogue version',{timeout:5000},async()=>{
 const h=await setup();
 assert.deepEqual(h.log,[],'no speculative session before search');
 assert.equal(h.data.supplierScope({}).meal,'');
 assert.equal(h.data.observationScopeSupported(trip,{}),true);
 assert.equal(h.data.supplierScope({meals:['Всё включено']}).meal,'7');
 const starting=h.start();
 assert.deepEqual(h.log,['loading','meals','tv_token','anex_plans']);
 assert.equal(h.reads(),0,'request planning must not index legacy meal rows');
 h.token.open();await starting;
 assert.deepEqual(h.log.slice(4),['anex_search','tv_search'],'neither search waits for ANEX dictionary');
 assert.equal(h.saved.length,0);
 h.plans.open();
 const result=await h.done.wait;
 assert.equal(result.status,'complete');
 assert.equal(result.receivedOffers,300);
 assert.equal(result.scopeFilteredOffers,150);
 assert.equal(h.saved.length,150);
 assert.equal(h.reads(),1,'one legacy index for the entire accepted page, including selected meals');
 for(const [index,tour] of h.saved.entries()){
  assert.equal(tour.offerRef,'anex_online:'+(2*index).toString(16).padStart(64,'0'));
  assert.equal(tour.searchMealPlan.id,7);
  assert.equal(tour.meal.name,'Всё включено');
 }
 h.data.stop();

 const changed=await setup(true),second=changed.start();
 changed.token.open();changed.plans.open();await second;
 assert.equal((await changed.done.wait).status,'complete');
 assert.equal(changed.reads(),2,'late legacy catalogue replacement between digest batches must invalidate the index');
 assert.equal(changed.saved.length,150);
 changed.data.stop();
});
test('cancellation before or during session setup cannot launch supplier searches',{timeout:5000},async()=>{
 const early=await setup();
 await early.data.search(trip,()=>early.data.stop());
 assert.deepEqual(early.log,[],'cancellation during loading must not start a token request');
 const stale=await setup(),cancelled=stale.start();
 stale.data.stop();stale.token.open();stale.plans.open();await cancelled;
 assert.deepEqual(stale.log,['loading','meals','tv_token','anex_plans'],'cancelled run cannot start a supplier');
});

test('a shared session rejected with 503 can recover only on a new explicit search',{timeout:5000},async()=>{
 const h=await setup(false,{status:503,body:'{"ok":false}'});
 const requests=()=>h.log.filter(action=>['tv_token','anex_search','tv_search'].includes(action));
 const first=h.start(),second=h.start();
 assert.deepEqual(requests(),['tv_token'],'overlapping searches share the pending token');
 h.token.open();h.plans.open();await Promise.all([first,second]);
 assert.deepEqual(requests(),['tv_token'],'no automatic retry or supplier call after rejection');
 const retry=h.start(),latest=h.start();
 await Promise.all([retry,latest]);
 assert.deepEqual(requests(),['tv_token','tv_token','anex_search','tv_search'],'only the latest search launches both suppliers');
 assert.equal((await h.done.wait).status,'complete');
 await h.start();
 assert.deepEqual(requests(),['tv_token','tv_token','anex_search','tv_search','anex_search','tv_search'],'reuse a successful token');
 h.data.stop();
});

test('other token errors stay terminal, including ambiguous 503 replies',{timeout:5000},async()=>{
 for(const [status,body] of [[503,'<html>'],[503,'null'],[503,'{}'],[503,'{"ok":true}'],
    [503,'{"ok":false,"provider":"other"}'],[403,'{"ok":false}'],[429,'{"ok":false}']]){
  const h=await setup(false,{status,body});
  h.token.open();h.plans.open();await h.start();await h.start();
  assert.deepEqual(h.log.filter(action=>['tv_token','anex_search','tv_search'].includes(action)),['tv_token'],status+' '+body);
  h.data.stop();
 }
});
