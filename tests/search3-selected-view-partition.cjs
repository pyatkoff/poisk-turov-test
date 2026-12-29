'use strict';
// Exercise the generated dependency bridge and the two re-entrant paths.
// No browser or transport. Run from a checkout with the build dependencies.
const assert=require('node:assert/strict'),vm=require('node:vm');
const fs=require('node:fs'),path=require('node:path'),acorn=require('acorn');
const {partition,modalForm}=require('../scripts/build/search3-js/live-views.cjs');
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
const app=read('v2/visual-search/app.js'),compiler=read('scripts/build/search3-js/live-views.cjs');
const parse=code=>acorn.parse(code,{ecmaVersion:2022});
const outer=code=>parse(code).body.at(-1).expression.callee.body.body;
function declaration(code,nodes,name){
 const fn=nodes.find(node=>node.type==='FunctionDeclaration'&&node.id.name===name);
 assert(fn,'Missing '+name);return code.slice(fn.start,fn.end);
}
async function run(){
 const {core,bind,args,moved}=await partition(modalForm(app));
 const callbacks=['selectedTourOfferSnapshot','fuelDisclosureHTML','quotePriceChangeHTML','updateFlightPreview','cancelFlightPicker'];
 for(const name of callbacks)assert(moved.has(name),name);
 for(const name of ['openHotelDetails','renderHotelDetails','syncHotelOfferSelection','refreshProviderQuoteExpiry','offerDetailFooterHTML'])
  assert(!moved.has(name),'eager owner '+name);
 // Fail closed on any new early call site. Only the deferred refresh sets an
 // exact target, only a mounted picker has a flight draft, and expiry renders
 // a simple footer with no historical quote or fuel breakdown.
 const counts={};
 function inspect(node){
  if(!node||typeof node!=='object')return;
  if(node.type==='CallExpression'&&node.callee.type==='Identifier'){
   const name=node.callee.name;
   if(callbacks.includes(name)||name==='offerDetailFooterHTML')counts[name]=(counts[name]||0)+1;
   if(name==='offerDetailFooterHTML')assert.equal(node.arguments.length,3,'no details in eager expiry footer');
  }
  for(const child of Object.values(node))inspect(child);
 }
 inspect(parse(core));
 for(const name of [...callbacks,'offerDetailFooterHTML'])assert.equal(counts[name],1,name);
 assert(!core.includes('exactRefreshTarget:'));
 assert(core.includes('if(options.exactRefreshTarget)searchResponse.exactRefreshTarget=selectedTourOfferSnapshot(options.exactRefreshTarget)'));
 assert(core.includes('if(!homeFormOnly&&modalType===\'flights\')cancelFlightPicker();'));
 assert(core.includes("else if(t.name==='flight-pair'&&flightDraft){flightDraft.id=t.value;updateFlightPreview();}"));
 assert(core.includes("const history=showCostDetails?quotePriceChangeHTML("));
 assert(core.includes("showCostDetails?fuelDisclosureHTML(o):''"));
 assert(!core.includes("showModal('flights'"));assert(!core.includes('flightDraft={'));

 const loader=declaration(app,outer(app),'createPresentationLoader');
 const controller=declaration(compiler,parse(compiler).body,'viewController');
 const footer=declaration(core,outer(core),'offerDetailFooterHTML');
 const prepare=declaration(core,outer(core),'prepareSearchRun');
 const create=parse(bind).body[0].expression;
 const names=create.body.body.at(-1).argument.elements.map(item=>item.name);
 const immutable=Object.fromEntries(create.params.slice(0,-1).map(item=>[item.name,null]));
 const scripts=[],inputs={},reads=[],nop=()=>{},target={hotelId:101,key:'X',raw:{},day:'2027-01-21',
  nights:7,adults:2,ages:[5],total:114000,operator:'ANEX',meal:'AI',search:{origin:'Москва',country:'4'}};
 const ctx=vm.createContext({...immutable,window:{AnyTourPrototypeLead:{reset:nop},AnyTourFlightPickerV18:{selectionSummary:()=>'summary'}},setTimeout,clearTimeout,structuredClone,
  document:{createElement:()=>({remove:nop}),head:{append:s=>scripts.push(s)}},
  $:key=>inputs[key]??={scrollIntoView:nop},money:String,esc:String,unknownInfantCharge:()=>false,listingPriceText:o=>String(o.total),
  fuelAmount:()=>null,data:{live:true,preview:false,params:nop,amount:x=>Number(x)||null},flightPairFor:()=>null,addDays:()=> '2027-01-28',
  searchResponse:{},selectionGeneration:0,actionTrigger:null,selectedOffer:target,offerFromKey:()=>target,
  selectedTourHotel:()=>({legacyIds:[101]}),modalType:'hotel-details',modalHistory:[{}],flightDraft:null,
  defaultFilters:()=>({}),closeModal:nop,updateSearchUI:nop,updateURL:nop,renderFilters:nop,scrollBehavior:()=> 'auto',
  state:{},draft:{},draftDestination:null,needsRefresh:()=>true,homeFormOnly:false,urlPartyIssues:[],
  needsResortCatalog:()=>false,appliedDestination:nop,destinationIds:()=>[],clearSavedTourReturn:nop,
  resultCalendar:{},providerViews:new Map(),operators:[],collapseSearch:nop,searchKey:JSON.stringify,
  withFlightPair:()=>null,modalBack:()=>{ctx.modalType='hotel-details';},toast:assert.fail});
 ctx.runSearch=options=>{
  reads.push(options);
  ctx.prepareSearchRun(options);
 };
 vm.runInContext([loader,controller,footer,prepare,
  'const [warmView,'+names.join(',')+']=viewController("current","/tour-view-v1.js",'+names.length+',create=>create('+args+'));',
  'window.install=()=>{window.AnyTourSelectedViewV1={version:"current",create:'+bind+'};}'].join('\n'),ctx);
 const call=expr=>vm.runInContext(expr,ctx);
 const simple=call('offerDetailFooterHTML({pricePending:true},"retry","expired")');
 assert(simple.includes('Цена уточняется'));assert.equal(scripts.length,0);
 call('warmView()');
 const pending=call('refreshHotel(101,true)');
 assert.equal(scripts.length,1);assert.equal(reads.length,0);
 ctx.window.install();scripts[0].onload();await pending;
 assert.equal(reads.length,1);
 const snapshot=ctx.searchResponse.exactRefreshTarget;
 assert.deepEqual(JSON.parse(JSON.stringify(snapshot)),JSON.parse(JSON.stringify(reads[0].exactRefreshTarget)));
 assert.equal(snapshot.total,target.total);assert.equal(snapshot.adults,2);assert.equal(snapshot.ages[0],5);
 assert.equal(snapshot.savedFlightText,'Рейс пока не выбран');assert.equal(snapshot.then,undefined);
 const detail=call('offerDetailFooterHTML({total:110000,quoteListingTotal:105000},"next","ok",true)');
 assert(detail.includes('105000')&&detail.includes('tour-fuel-disclosure')&&!detail.includes('[object Promise]'));
 ctx.flightDraft={base:target,id:'0'};ctx.modalType='flights';
 assert.equal(call('updateFlightPreview()'),undefined);
 assert.equal(inputs['#flight-total'].textContent,'Выберите пару');
 assert.equal(call('cancelFlightPicker()'),undefined);
 assert.equal(ctx.flightDraft,null);assert.equal(ctx.modalType,'hotel-details');
 assert.equal(scripts.length,1);
 console.log('PASS selected-view bridge: one cold load, synchronous exact refresh, price breakdown, expiry, flight edits and Back.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
