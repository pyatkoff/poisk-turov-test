'use strict';
// Run the actual startup and calendar owners with explicit animation frames.
// No provider, network or browser is needed.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/../v2/visual-search/app.js','utf8');
function section(first,last){
 const a=source.indexOf(first),b=source.indexOf(last,a);
 assert(a>=0&&b>a,first);
 return source.slice(a,b);
}
function frames(){
 const queue=[];
 return {requestAnimationFrame:cb=>queue.push(cb),paint:()=>queue.splice(0).forEach(cb=>cb())};
}
function startup(width,extra={}){
 const log=[],nodes=new Map();
 function $(key){
  if(!nodes.has(key))nodes.set(key,{setAttribute(){}});
  return nodes.get(key);
 }
 $('#search-form').hidden=true;
 $('#search').getBoundingClientRect=()=>({bottom:60});
 $('.drawer-trigger').getBoundingClientRect=()=>({top:90,bottom:120});
 $('#compact-search').getBoundingClientRect=()=>({bottom:60});
 Object.defineProperty($('#compact-search'),'offsetHeight',{get(){log.push('measure');return 60}});
 $('#results').scrollIntoView=()=>log.push('scroll');
 $('#results').focus=()=>log.push('focus');
 const ctx={...frames(),$,$$:()=>[],window:{},hotels:[],data:{live:true},renderedSearchStatus:null,
  selectedOffer:null,filterDraft:null,modalType:null,inlineSearchPicker:null,searchEditSession:null,
  compactSearchFrame:0,innerWidth:width,innerHeight:840,homeFormOnly:false,emptyInitialForm:false,
  state:{hasSearched:true,filters:{meals:[]}},draft:{origin:'Москва',ages:[]},urlPartyIssues:[],agesNeedReview:false,
  catalogReady:true,urlStateHydrated:true,catalogError:'',publicUrlFailure:null,homeNavigationPending:false,
  document:{body:{classList:{toggle(){}}},documentElement:{style:{setProperty(){},removeProperty(){}}}},
  currentDraftDestination:()=>({country:'4',resorts:[]}),countryNames:{4:'Турция'},destinationIds:()=>[],
  destinationLabel:()=>'',destinationHotel(){},draftSelectedDate:()=>null,nextSearchForm:null,
  departureRangeText:()=>'',durationText:()=>'',partyLabel:()=>'',mealFieldText:()=>'',budgetText:()=>'',
  needsResortCatalog:()=>false,syncQuickCategories(){},renderCatalogError(){},renderResults(){log.push('render')},...extra};
 const handlers=vm.runInNewContext(section('function updateSearchUI(','function renderCatalogError(')
  +section('function focusSubmittedResults(','const searchLifecycle=')
  +section('function updateCompactSearch(','if(!homeFormOnly){\naddEventListener')
  +'\n({'+section(' afterStart(response){',' afterFailure(')+'})',ctx);
 handlers.afterStart({pending:true});
 assert.equal($('#origin-label').textContent,'Москва','draft controls are still refreshed immediately');
 return {ctx,log,$};
}
{
 const {ctx,log}=startup(390);
 assert.deepEqual(log,['render']);
 ctx.focusSubmittedResults();
 ctx.scheduleCompactSearch(); // An inventory or resize arrived before the same paint.
 ctx.paint();
 assert.deepEqual(log,['render','measure','scroll','focus']);
}
{
 const {ctx,log,$}=startup(390);
 ctx.focusSubmittedResults();$('#search-form').hidden=false;ctx.paint();
 assert(!log.includes('focus')&&!log.includes('scroll'),'reopening the form retains focus');
}
{
 const {ctx,log}=startup(390);
 ctx.paint();assert.deepEqual(log,['render','measure'],'direct URL entry also measures the bar');
 assert.deepEqual(startup(1280).log,['render','measure'],'desktop retains its initial synchronous update');
 for(const extra of [{filterDraft:{}},{searchEditSession:{}},{modalType:'dates'},{inlineSearchPicker:{}}]){
  assert.deepEqual(startup(390,extra).log,['render','measure'],'active edits keep the immediate update path');
 }
}
async function calendar(){
 const requests=[],log=[];
 let copies=0;
 const ctx={...frames(),AbortController,structuredClone(value){copies++;return structuredClone(value)},
  catalogReady:true,state:{hasSearched:true,search:{country:'4'},filters:{resorts:[]}},resultCalendar:{},
  needsResortCatalog:()=>false,renderedResultItems:[],data:{calendarPrices(s,from,to,signal,filters,show){
   return new Promise((resolve,reject)=>requests.push({show,resolve,reject,signal,filters}));
  }},
  resultCalendarSnapshot:(request,snapshot)=>{request.value=snapshot.value},
  renderCalendarStrip:()=>log.push([ctx.resultCalendar.phase,ctx.resultCalendar.value])};
 vm.runInNewContext(section('function loadResultCalendar(','function resultCalendarModel('),ctx);
 ctx.loadResultCalendar();ctx.loadResultCalendar();
 assert.equal(requests.length,1);assert.equal(copies,2,'unchanged scope skips cloning search and filters');
 const first=requests[0];
 first.show({value:1});first.show({value:2});ctx.paint();
 assert.deepEqual(log,[['loading',2]],'progress remains visible while waiting for slower sources');
 first.show({value:3});first.show({value:4});first.resolve({value:4});
 await Promise.resolve();ctx.paint();
 assert.deepEqual(log,[['loading',2],['complete',4]],'the final reply supersedes both intermediate updates');
 ctx.state.filters.resorts.push('A');ctx.loadResultCalendar();
 assert.deepEqual(first.filters.resorts,[],'in-flight scope stays isolated from edits');
 const second=requests[1];second.show({value:5});
 ctx.state.filters.resorts.push('B');ctx.loadResultCalendar();
 assert(second.signal.aborted);
 second.resolve({value:6});await Promise.resolve();ctx.paint();
 assert.equal(log.length,2,'a superseded scope cannot update the calendar');
 const third=requests[2];third.show({value:7});third.resolve({value:8,partial:true});
 await Promise.resolve();ctx.paint();
 assert.deepEqual(log.slice(2),[['partial',8]]);
 ctx.state.filters.resorts=[];ctx.loadResultCalendar();
 requests[3].show({value:9});ctx.resultCalendar.controller.abort();ctx.paint();
 assert.equal(log.length,3,'aborted progress cannot paint');
 ctx.state.filters.resorts=['D'];ctx.loadResultCalendar();
 requests[4].show({value:10});requests[4].reject(new Error('calendar unavailable'));
 await Promise.resolve();await Promise.resolve();ctx.paint();
 assert.deepEqual(log.slice(3),[['error',undefined]],'failed scopes cannot replay pending rows over the error state');
}
calendar().then(()=>console.log('PASS first-card form, focus, compact bar and calendar frame scheduling'));
