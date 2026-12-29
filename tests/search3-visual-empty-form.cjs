'use strict';
// Exercise the real form refresh and lookup implementation. The empty form
// should not scan the hotel list while the destination is still a country.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const read=file=>fs.readFileSync(__dirname+'/../v2/visual-search/'+file,'utf8');
const source=read('app.js'),dom=new JSDOM(read('index.html')),document=dom.window.document;
const $=q=>document.querySelector(q),$$=q=>Array.from(document.querySelectorAll(q));
const draft={country:'4',ages:[],origin:'Москва'};
const place={country:'4',resorts:[],hotelIds:[]};
let scans=0;
const ctx={
 $, $$,document, draft, state:{filters:{stars:[],meals:[]}},currentDraftDestination:()=>place,
 countryNames:{4:'Турция'},hotels:[{get id(){scans++;return 1},name:'Hotel',country:'4',resort:'Белек',stars:4,legacyIds:[1]}],destinationHotels:new Map(),
 updateCompactSearch(){},syncQuickCategories(){},draftSelectedDate:()=>null,
 departureRangeText:()=>'',durationText:()=>'',partyLabel:()=>'',nextSearchForm:null,mealFieldText:()=>'',budgetText:()=>'',
 homeNavigationPending:false,data:{preview:false},needsResortCatalog:()=>false,focusReference:()=>null,
 emptyInitialForm:true,urlStateHydrated:false,catalogReady:false,catalogError:'',publicUrlFailure:null,urlPartyIssues:[],agesNeedReview:false,hotelRestorePending:false
};
const extract=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));
vm.runInNewContext(['validIds','destinationIds','destinationHotel'].map(n=>source.match(new RegExp('^const '+n+'=.*$','m'))[0]).join('\n')+'\n'+extract('function destinationLabel(','function recentDestinations(')+extract('function updateSearchUI(','const normalizeSearch=')+'updateSearchUI();',ctx);
assert.equal(scans,0,'empty form must not walk hotels');
for(const key of ['departure','destination','dates','nights','guests'])assert.equal($('#search-form [data-action="'+key+'"]').disabled,['departure','destination'].includes(key),key);
ctx.urlStateHydrated=ctx.catalogReady=true;
place.hotelIds=[1];ctx.state.filters.stars=[5];ctx.updateSearchUI();
assert.equal($('#destination-detail').textContent,'Hotel');
assert.equal($('#country').title,'Hotel, Белек, Турция');
assert.equal($('#form-conflict').hidden,false);
assert.equal($('.search-submit').disabled,false);
place.hotelIds=[2];ctx.updateSearchUI();
assert.equal($('.search-submit').disabled,true);
assert($('#catalog-error [data-action="retry-hotel-restore"]'));
dom.window.close();
console.log('PASS empty form avoids catalogue scans, controls hydrate, selected and missing hotel states preserved');
