'use strict';
// Exercise the real form listener, lifecycle, merge and render orchestration.
// Only the transport and leaf DOM painters are replaced.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.resolve(__dirname,'../v2',file),'utf8');
const app=read('visual-search/app.js');
function part(first,last){
 const start=app.indexOf(first),end=app.indexOf(last,start);
 assert(start>=0&&end>start,'missing owner '+first);
 return app.slice(start,end);
}
const source=[
 read('prototype-search/search-lifecycle-v1.js'),
 part('function collapseSearch(','function editSearch('),
 part('let renderedCardLimit=','function renderResultSummary('),
 part('function renderResults(','function syncFilters('),
 part('function prepareSearchRun(','// Delegated events retain')
].join('\n');

function fixture(innerWidth,mode='loading'){
 const log=[],frames=[],requests=[],record=name=>()=>log.push(name);
 let submit,receive;
 const node={classList:{add(){},remove(){}},focus(){},scrollIntoView(){}};
 const form={hidden:false,addEventListener(type,listener){if(type==='submit')submit=listener;}};
 const controls={'#search-form':form,'.search-submit':{disabled:false},'#origin':{value:'Казань'}};
 const filters={stars:[4,5],meals:['AI'],resorts:['Белек'],hotelIds:[],min:50000,max:190000};
 const draft={origin:'Москва',country:'4',from:'2027-06-05',to:'2027-06-10',minNights:7,maxNights:9,adults:2,ages:[6]};
 const ctx={innerWidth,structuredClone,document:{body:node},window:{AnyTourPrototypeLead:{reset(){}}},
  $:key=>key.startsWith('#messenger-return')?null:controls[key]||node,requestAnimationFrame:cb=>frames.push(cb),
  state:{filters,search:structuredClone(draft),favorites:[]},draft,draftDestination:null,
  homeFormOnly:false,homeNavigationPending:false,catalogReady:true,urlStateHydrated:true,
  urlPartyIssues:[],catalogError:'',publicUrlFailure:null,searchEditSession:null,
  modalType:'',inlineSearchPicker:null,filterDraft:null,selectionGeneration:0,
  resultCalendar:{},providerViews:new Map(),hotels:[],operators:[],mealNames:{},selectedOffer:null,searchResponse:null,
  andromedaQuoteDraft:null,andromedaApplicationDraft:null,anexCurrentDraft:null,
  currentFilterBudgetEdit:()=>false,draftSelectedDate:()=>draft.from,searchKey:JSON.stringify,
  destinationIds:f=>f.hotelIds,needsResortCatalog:()=>false,appliedDestination:()=>filters,
  data:{live:true,search(search,callback,hotels,scope){
   log.push('start');requests.push(structuredClone({search,hotels,scope}));receive=callback;
   if(mode==='throw')throw Error('offline');
   if(mode==='loading')callback({type:'loading'});
   log.push('transport');
  }},
  resultInventory:()=>({items:ctx.hotels,total:ctx.hotels.length}),sortResultItems:items=>items,
  renderResultCards:items=>log.push('cards:'+items.length),
  renderSearchStatus:()=>log.push('status:'+ctx.searchResponse.phase)
 };
 for(const name of ['clearSavedTourReturn','rememberDestination','closeInlineSearchPicker','updateURL','renderSummary',
  'updateNav','renderFilters','updateCompactSearch','scheduleCompactSearch','updateSearchUI','renderResultHeadings','renderCalendarStrip',
  'renderActive','refreshOpenOfferList','refreshOpenHotelRooms','openGuests'])ctx[name]=record(name);
 vm.createContext(ctx);vm.runInContext(source,ctx);
 return {ctx,log,requests,frames,controls,submit,deliver:event=>receive(event),dirty:()=>vm.runInContext('mobileFiltersNeedRefresh',ctx)};
}

// Autostart must return to the editor exactly once, without touching a later
// dependency after an earlier check already identified an unresolved field.
for(const blocked of ['party','resort','hotel']){
 const {ctx,log,requests}=fixture(390);
 ctx.state.hasSearched=true;
 ctx.state.filters.hotelIds=[42];
 if(blocked==='party')ctx.urlPartyIssues=['invalid-adults'];
 ctx.needsResortCatalog=()=>{log.push('resort');return blocked==='resort';};
 ctx.destinationHotel=()=>{log.push('hotel');return {legacyIds:[]};};
 ctx.editSearch=()=>log.push('edit');
 ctx.renderResults=()=>log.push('render');
 assert.equal(ctx.prepareSearchRun(),null);
 assert.equal(ctx.state.hasSearched,false);
 const reads=blocked==='party'?[]:blocked==='resort'?['resort']:['resort','hotel'];
 assert.deepEqual(log,[...reads,'edit','render','updateSearchUI'],blocked);
 assert.deepEqual(requests,[]);
}

for(const width of [390,1100,1280]){
 const {ctx,log,submit,requests,frames,controls,deliver,dirty}=fixture(width);
 assert.equal(submit(),true);
 assert.equal(controls['#search-form'].hidden,true);
 assert.deepEqual(requests,[{search:{...ctx.draft,origin:'Казань'},hotels:[],scope:ctx.state.filters}]);
 assert.equal(ctx.state.selectedDate,ctx.draft.from);
 const observed=log.filter(name=>['start','transport','renderFilters','renderSummary','updateCompactSearch','updateNav','updateSearchUI','status:loading'].includes(name));
 assert.deepEqual(observed,['start','transport','updateNav','renderSummary',...(width>1100?['renderFilters']:[]),'status:loading','updateSearchUI']);
 assert.equal(dirty(),width<=1100);
 assert.equal(frames.length,1,'result focus is still requested');
 log.length=0;
 deliver({type:'results',hotels:[{id:42,offers:[{operator:'ANEX',total:152000}]}]});
 assert(log.includes('cards:1'),'first available hotel is painted before the next animation frame');
 assert.equal(log.includes('renderFilters'),width>1100);
 assert.equal(dirty(),width<=1100);
 assert.equal(requests.length,1);
}
for(const mode of ['silent','throw']){
 const {log,submit}=fixture(390,mode);
 assert.equal(submit(),mode==='silent');
 for(const name of ['updateNav','renderSummary','updateSearchUI',mode==='silent'?'status:loading':'status:error'])
  assert.equal(log.filter(entry=>entry===name).length,1,mode+' '+name);
}
{
 const {controls,requests,submit}=fixture(390);
 controls['.search-submit'].disabled=true;
 assert.equal(submit(),false);
 assert.equal(requests.length,0);
 assert.equal(controls['#search-form'].hidden,false);
}
console.log('PASS real submit lifecycle, 390/1100/1280, first batch, disabled submit, missing loading and synchronous failure. No network.');
