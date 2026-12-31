'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const production=process.argv[2]==='--public-provider';
const owner=path.join(__dirname,'..','v2','search3-local-db-provider-v1.js');
const source=fs.readFileSync(production?process.argv[3]:owner,'utf8');
const sandbox={};
if(production)sandbox.window=sandbox;
vm.runInNewContext(source,sandbox,{filename:'search3-local-db-provider-v1.js'});
const local=sandbox.AnyTourLocalDbProviderV1;
const digest=char=>char.repeat(64);

function stored(char='b'){
 return {
  provider:'tourvisor',legacyHotelId:'201',price:'100000',currency:'RUB',
  listing:{
   schema_version:1,provider:'tourvisor',currency:'RUB',selection_state:'refresh_required',booking_enabled:false,
   listingPriceReady:true,listingPrice:{amount:'100000',currency:'RUB'},
   identity:{offer_ref_digest:digest(char),search_ref_digest:digest('c'),provider_hotel_ref_digest:digest('d')},
   tour:{checkin:'2026-10-01',nights:7,party:{adults:2,children:0},meal:{raw:'AI'},room:{raw:'Standard'},placement:{raw:'2 ADL'}},
   operator:{raw:'ANEX',canonical_name:'ANEX'}
  }
 };
}
function payload(offers){
 return {source:'anytour-db-first-results-v1',scopeVersion:1,scopeDigest:digest('a'),selectionAuthority:false,
  hotels:[{anytourHotelId:'101',hotel:{catalog:'anytour',id:'101',name:'Valid hotel'},offers}]};
}

test('projection-local malformed row is withheld while a valid DB-first sibling survives',()=>{
 const valid=stored('b'),bad=stored('e');bad.listing.tour.checkin='bad-date';
 const data=payload([valid,bad]);
 const parsed=local.parse(data);
 assert.ok(parsed);
 assert.equal(parsed.hotels.length,1);
 assert.equal(parsed.offerCount,1);
 assert.equal(parsed.withheldOfferCount,1);
 assert.equal(parsed.hotels[0].offers[0].tour.offerIdentityDigest,digest('b'));

 const calls=[];
 const owner={
  clearOffers(source){calls.push(['clear',source]);},
  upsertHotel(hotel){calls.push(['hotel',hotel.id]);},
  upsertOffer(hotelId,tour,meta){calls.push(['offer',hotelId,tour.offerIdentityDigest,meta.source]);},
  refresh(){calls.push(['refresh']);}
 };
 const applied=local.apply(owner,data);
 assert.ok(applied);
 assert.deepEqual(calls.map(row=>row[0]),['clear','hotel','offer','refresh']);
 assert.equal(calls[2][2],digest('b'));
});

test('listing and identity authority stay snapshot-fail-closed',()=>{
 assert.equal(local.offerTour.length,2);
 const legacy=stored('e');delete legacy.listing.identity;
 assert.equal(local.offerTour(legacy,'101'),null);
 const kept=local.parse(payload([legacy,stored()]));
 assert.equal(kept.withheldOfferCount,1);
 assert.equal(kept.offerCount,1);
 for(const change of [
  l=>l.identity=null,l=>l.identity.offer_ref_digest='bad',l=>l.identity.search_ref_digest='bad',
  l=>l.identity.provider_hotel_ref_digest='bad',l=>l.selection_state='enabled',
  l=>l.listingPrice.amount='1',l=>l.listingPriceState='final_verified'
 ]){
  const row=stored('e');change(row.listing);
  assert.equal(local.offerTour(row,'101'),null);
  assert.equal(local.parse(payload([stored(),row])),null);
 }
 for(const bad of [{selectionAuthority:true},{scopeDigest:'bad'},{scopeVersion:2}])
  assert.equal(local.parse({...payload([stored()]),...bad}),null);
});

test('valid cached rows check identity, price state and optional meal membership once',()=>{
 const row=stored(),plan={id:7,code:'all-inclusive',nameRu:'Всё включено'};
 Object.assign(row.listing,{listingPriceState:'final_ready_estimate',priceConfirmationRequired:false,
  quoteState:'unknown',finalPriceVerified:false});
 row.stayMatch={source:'anytour-hotel-stay-v2',exactScope:true,meal:{status:'accepted',
  canonical:{kind:'meal',id:42,hotelId:101,nameRu:'Питание',localKey:'ai',revision:3}}};
 row.searchMeal={source:'anytour-search-meal-v1',hotelId:101,conceptId:42,conceptRevision:3,plan};
 const expected=local.offerTour(row,'101');
 assert.deepEqual({...expected.searchMealPlan},plan);
 assert.equal(expected.listingPriceState,'final_ready_estimate');
 assert.equal(expected.selectionEnabled,false);
 const stale=structuredClone(row);stale.listing.identity.offer_ref_digest=digest('f');stale.searchMeal.conceptRevision++;
 // Count reads of fields needed only for validation, independent of minified helper names.
 const reads={};
 for(const [obj,key] of [[row.listing.identity,'provider_hotel_ref_digest'],[row.listing,'listingPriceState'],[row,'searchMeal']]){
  const value=obj[key];reads[key]=0;
  Object.defineProperty(obj,key,{get(){reads[key]++;return value;}});
 }
 const [valid,outdated,plain]=local.parse(payload([row,stale,stored('e')])).hotels[0].offers;
 assert.deepEqual(reads,{provider_hotel_ref_digest:1,listingPriceState:1,searchMeal:1});
 assert.deepEqual(valid.tour,expected);
 for(const item of [outdated,plain]){
  assert.equal(item.tour.searchMealPlan,undefined);
  assert.equal(item.tour.meal.name,'AI');
 }
});

if(production)test('public LOCAL retains the frozen API, validated offers and public endpoint guard',()=>{
 const original={};
 vm.runInNewContext(fs.readFileSync(owner,'utf8'),original);
 const descriptor=api=>Object.keys(api).map(k=>[k,typeof api[k]==='function'?[api[k].name,api[k].length]:api[k]]);
 assert.ok(Object.isFrozen(local));
 assert.deepEqual(descriptor(local),descriptor(original.AnyTourLocalDbProviderV1));
 assert.equal(local.localCandidate(),false);
 assert.equal(local.endpoint(),null);
 const data=payload([stored()]);
 assert.deepEqual(structuredClone(local.parse(data)),structuredClone(original.AnyTourLocalDbProviderV1.parse(data)));
});
