// Actual calendar/matching owners: price parity, input identity and scan budget.
// No bootstrap, provider transport or lead code executes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const source=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8');
const defaultFilters=()=>({hotelId:0,q:'',stars:[],meals:[],resorts:[],operators:[],flight:[],amenities:[],min:0,max:null,rating:false,beach:false,family:false,spa:false});
const day=i=>new Date(Date.UTC(2026,9,28+i)).toISOString().slice(0,10);
function fixture(){return Array.from({length:12},(_,i)=>({id:i+1,country:i===11?'9':'4',name:'Hotel '+i,subRegion:i%2?'Кемер':'Анталья',region:'Анталья',resort:'Кемер',stars:i%4+2,rating:i%3?4.8:3.2,beach:i%2?100:null,family:!!(i%2),spa:!!(i%3),amenities:i%2?[{key:'pool'}]:[],offers:Array.from({length:18},(_,j)=>({key:i+':'+j,search:{origin:j===17?'Казань':'Москва',country:j===16?'9':'4'},adults:j===15?3:2,ages:j===14?[0]:j===13?['17',0]:j===12?[17,0]:[0,17],day:day(j%7),nights:j===11?10:7,meal:j%2?'AI':'BB',mealPlanId:j%2?7:3,total:j===0?0:j===1?Infinity:100000+i*100+j*10,operator:j%2?'A':'B',flight:j%2?'charter':'regular'}))}));}
function section(source,first,last){const a=source.indexOf(first),b=source.indexOf(last,a);assert(a>=0&&b>a,first);return source.slice(a,b);}
const resizeStart="window.addEventListener('resize',()=>{\n";
const resizeResultCalendar=section(source,resizeStart," if(innerWidth>1100").slice(resizeStart.length);
function setResultCalendarWidth(context,width){
 context.homeFormOnly=false;context.innerWidth=width;
 vm.runInContext(resizeResultCalendar,context);
}
// Freeze the real clock, but retain native local calendar fields in each zone.
// Execute both connected owners; neither bootstrap nor a supplier runs here.
{
 const bridge=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/live-bridge.js'),'utf8'),clock=section(source,'const dateObj =','const formatDate='),period=source.match(/^const startDay=[^\n]+/m)[0],restore=section(source,'function parseURLParty(','let compactSearchFrame='),previousTZ=process.env.TZ,NativeDate=Date,rows=[];
 const cases=[
  ['Europe/Kaliningrad','2026-10-18T22:30:00Z','2026-10-20','2026-11-02','2026-11-08'],
  ['Europe/Kaliningrad','2026-10-19T09:00:00Z','2026-10-20','2026-11-02','2026-11-08'],
  ['America/Los_Angeles','2026-10-19T06:30:00Z','2026-10-19','2026-11-01','2026-11-07'],
  ['Europe/Kaliningrad','2026-12-31T22:30:00Z','2027-01-02','2027-01-15','2027-01-21'],
  ['America/Los_Angeles','2027-01-01T07:30:00Z','2027-01-01','2027-01-14','2027-01-20'],
  ['Pacific/Kiritimati','2026-12-31T10:30:00Z','2027-01-02','2027-01-15','2027-01-21'],
  ['America/Los_Angeles','2026-03-02T07:30:00Z','2026-03-02','2026-03-15','2026-03-21'],
  ['Europe/Berlin','2026-10-22T22:30:00Z','2026-10-24','2026-11-06','2026-11-12'],
  ['UTC','2026-10-19T00:30:00Z','2026-10-20','2026-11-02','2026-11-08']
 ];
 try{for(const [zone,instant,min,from,to] of cases){
  process.env.TZ=zone;const now=NativeDate.parse(instant);class FrozenDate extends NativeDate{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
  const window={AnyTourPrototypeData:{},AnyTourPrototypeLead:{}},context={Date:FrozenDate,window,document:{getElementById:()=>null},data:{date:value=>value},URLSearchParams,structuredClone,state:{search:{},selectedDate:null},location:{search:''}};
  vm.createContext(context);vm.runInContext(bridge,context);vm.runInContext(clock+'\n'+period+'\n'+restore+'\nglobalThis.clockPeriod={startDay,endDay};globalThis.dateOnly=[iso(dateObj("2026-12-31")),addDays("2026-12-31",1),addDays("2028-02-28",1),addDays("2026-03-28",2)];',context);
  const initial=window.AnyTourPrototypeData.initialSearch;rows.push({zone,instant,actual:[context.clockPeriod.startDay,initial.from,initial.to],expected:[min,from,to]});
  assert.deepEqual(Array.from(context.dateOnly),['2026-12-31','2027-01-01','2028-02-29','2026-03-30'],'UTC date-only arithmetic is independent of the local clock');
  context.state.search={...initial};context.location.search='?'+new URLSearchParams({from,to,date:from,minNights:'7',maxNights:'10',adults:'3',ages:'0,17'});context.restoreURL(true);assert.deepEqual(JSON.parse(JSON.stringify(context.state.search)),{...initial,from,to,minNights:7,maxNights:10,adults:3,ages:[0,17]},'explicit valid URL dates and party remain exact');assert.equal(context.state.selectedDate,from);assert.deepEqual(JSON.parse(JSON.stringify(context.draft)),JSON.parse(JSON.stringify(context.state.search)));
  const saved={...context,data:{clockStart:'2026-09-24',date:value=>value},state:{search:{...initial},selectedDate:null},location:{search:'?from=2026-10-01&to=2026-10-07&date=2026-10-03&adults=2&ages=0,8'}};vm.createContext(saved);vm.runInContext(clock+'\n'+period+'\n'+restore+'\nglobalThis.snapshotStart=startDay;',saved);saved.restoreURL(true);assert.equal(saved.snapshotStart,'2026-09-24');assert.equal(saved.state.search.from,'2026-10-01');assert.equal(saved.state.search.to,'2026-10-07');assert.equal(saved.state.selectedDate,'2026-10-03');assert.deepEqual(Array.from(saved.state.search.ages),[0,8]);
 }}finally{if(previousTZ===undefined)delete process.env.TZ;else process.env.TZ=previousTZ;}
 assert.deepEqual(rows.map(row=>row.actual),rows.map(row=>row.expected),'real-clock minimum/default dates follow local civil days across midnight, month/year and DST boundaries');
 console.log('PASS local civil calendar day: '+rows.length+' native timezone/frozen-clock cases, actual app/bridge owners, UTC date-only/leap/year arithmetic, explicit URL/party and snapshot clockStart retained; supplier/lead HTTP0');
}
// Exercise the actual mobile disclosure without bootstrap/network suppliers.
// The UI preference is independent of the applied dates, prices and URL.
{
 const nodes=new Map(),node=()=>({hidden:false,textContent:'',attrs:{},classList:{values:new Set(),toggle(k,v){v?this.values.add(k):this.values.delete(k);}},setAttribute(k,v){this.attrs[k]=v;}});
 for(const key of ['.result-calendar-disclosure','#calendar-preview','#price-calendar .result-date-heading','#price-calendar','#result-calendar-range'])nodes.set(key,node());
 const state={search:{from:'2026-10-27',to:'2026-11-02',adults:2,ages:[0,8]},selectedDate:null,filters:{meals:['AI']},offers:[{key:'exact-a',total:198600}]},before=JSON.stringify(state);
 const context={innerWidth:390,state,$:key=>{assert(nodes.has(key),key);return nodes.get(key);},departureRangeText:(from,to)=>from+' — '+to,location:{href:'unchanged'},updateURL:()=>assert.fail('disclosure must not write URL'),startSearch:()=>assert.fail('disclosure must not start a supplier search')};
 vm.createContext(context);vm.runInContext(section(source,'let resultCalendarExpanded=false;','function renderCalendarStrip('),context);
 const button=nodes.get('.result-calendar-disclosure'),preview=nodes.get('#calendar-preview'),heading=nodes.get('#price-calendar .result-date-heading');
 const toggle=source.match(/case 'toggle-result-calendar':([^]*?)break;/);assert(toggle,'existing action dispatcher owns the disclosure');
 const act=()=>vm.runInContext(toggle[1],context);
 for(const width of [360,390,430,760]){setResultCalendarWidth(context,width);assert.equal(button.hidden,false);assert.equal(button.attrs['aria-expanded'],'false');assert.equal(preview.hidden,true);assert.equal(heading.hidden,true);assert.match(nodes.get('#result-calendar-range').textContent,/2026/);}
 act();assert.equal(button.attrs['aria-expanded'],'true');assert.equal(preview.hidden,false);assert.equal(heading.hidden,false);
 context.syncResultCalendarDisclosure();assert.equal(preview.hidden,false,'late data/rerender keeps explicit expansion');
 for(const width of [761,768,1280]){setResultCalendarWidth(context,width);assert.equal(button.hidden,true);assert.equal(preview.hidden,false,'desktop rail stays open');}
 setResultCalendarWidth(context,390);assert.equal(button.attrs['aria-expanded'],'true','return to mobile retains the explicit preference');
 act();assert.equal(preview.hidden,true);setResultCalendarWidth(context,1280);assert.equal(preview.hidden,false);setResultCalendarWidth(context,360);assert.equal(preview.hidden,true,'desktop does not rewrite collapsed mobile preference');
 assert.equal(JSON.stringify(state),before);assert.equal(context.location.href,'unchanged');
 state.selectedDate='2026-10-29';context.syncResultCalendarDisclosure();assert.match(nodes.get('#result-calendar-range').textContent,/2026-10-29 — 2026-10-29/,'collapsed context follows the actual applied single date');assert.equal(preview.hidden,true);
 console.log('PASS result calendar disclosure: seven widths including the 760px breakpoint, default collapsed/current range, explicit toggle, late rerender, responsive preference, selected-day context; source data/URL/supplier operations unchanged');
}
{
 const nodes=new Map(),node=key=>{
  if(!nodes.has(key))nodes.set(key,{classList:{toggle(){}},attributes:{},setAttribute(name,value){this.attributes[name]=value;},parentElement:{}});
  return nodes.get(key);
 };
 const search={from:'2026-10-27',to:'2026-10-29'},days=['2026-10-27','2026-10-28','2026-10-29'],painted=[];
 let prices=[null,180000,null],loads=0,emptyRefreshes=0;
 const context={innerWidth:430,$:node,state:{search,selectedDate:null},resultCalendar:{phase:'loading'},
  loadResultCalendar:()=>loads++,resultCalendarModel:()=>({s:search,days,prices,min:Math.min(...prices.filter(Number.isFinite)),source:'Найденные цены',scope:{destination:'Турция',filters:[]}}),
  calendarPriceUnits:()=>'',formatDate:()=> 'октябрь',calendarMonthFormatter:null,dateObj:String,guestsText:()=>'',durationText:()=>'',dateText:String,dateLong:String,money:String,
  departureRangeText:(from,to)=>from+' — '+to,calendarStripEntries:model=>model.prices,
  paintCalendarStrip:(strip,entries)=>{assert.strictEqual(strip,node('#price-strip'));painted.push(entries);},
  refreshEmptyCalendarContext:()=>emptyRefreshes++,updateURL:()=>assert.fail('calendar disclosure must not write URL')};
 vm.createContext(context);vm.runInContext(section(source,'let resultCalendarExpanded=false;','const mobileDetailFilterKeys'),context);
 const toggle=source.match(/case 'toggle-result-calendar':([^]*?)break;/);
 const act=()=>vm.runInContext(toggle[1],context);
 context.renderCalendarStrip();prices=[170000,180000,null];context.resultCalendar.phase='complete';context.renderCalendarStrip();
 assert.deepEqual(painted,[],'collapsed mobile range does not paint intermediate calendar prices');
 assert.equal(node('#price-strip').attributes['aria-busy'],'false');
 assert.equal(node('#result-calendar-range').textContent,'2026-10-27 — 2026-10-29 · 2026');
 act();assert.deepEqual(painted,[[170000,180000,null]],'opening paints only the latest prices');
 context.syncResultCalendarDisclosure();assert.equal(painted.length,1,'repeated disclosure sync does not repaint the same snapshot');
 prices=[165000,180000,177000];context.renderCalendarStrip();
 assert.deepEqual(painted.at(-1),prices,'updated prices paint immediately while visible');
 act();prices=[161000,180000,177000];context.renderCalendarStrip();
 assert.equal(painted.length,2);
 setResultCalendarWidth(context,1280);assert.deepEqual(painted.at(-1),prices,'resizing to desktop restores current prices');
 assert.equal(loads,4,'the disclosure and resize do not repeat price requests');assert.equal(emptyRefreshes,4);
}
// Keep a flight card visible on a short viewport by moving the existing price
// into the same inner scroll flow. Other tour modes retain the 200px policy.
{
 const block=section(source," if(m.open&&m.classList.contains('tour-dialog')){"," if(m.open&&(v?.scale||1)<=1.01){");
 const run=(editing,height)=>{
  const values=new Set(['tour-dialog',...(editing?['tour-flight-editing']:[])]),body={clientHeight:height,append(el){el.parentElement=this;}},footer={prepend(el){el.parentElement=this;}},price={parentElement:footer,getBoundingClientRect:()=>({height:87})};
  const m={open:true,classList:{contains:k=>values.has(k),toggle(k,v){v?values.add(k):values.delete(k);},remove:k=>values.delete(k)},querySelector:()=>price};
  const context={innerWidth:360,body,footer,m};vm.createContext(context);const update=()=>vm.runInContext(block,context);update();return {body,footer,price,values,update};
 };
 const short=run(true,231);assert.strictEqual(short.price.parentElement,short.body,'short flight choice moves price to preserve list space');short.body.clientHeight=338;short.update();assert.strictEqual(short.price.parentElement,short.body,'height subtraction and hysteresis avoid observer oscillation');short.body.clientHeight=700;short.update();assert.strictEqual(short.price.parentElement,short.footer,'a tall flight viewport restores the fixed price');
 const ordinary=run(false,231);assert.strictEqual(ordinary.price.parentElement,ordinary.footer,'ordinary selected tour retains its existing 200px decision');
 console.log('PASS flight viewport allowance: short list retains scroll-flow price, existing subtraction/hysteresis, tall recovery and other-tour200 policy');
}
// Execute the connected reveal owner: initial selection stays visible
// through late ordinary price notices, until the user takes over the view.
{
 const run=(revealSelection,{top=620,bottom=670,missing=false,width=1280}={})=>{
  const listeners=new Map(),geometry={bottom:400,notice:0},body={scrollTop:97,getBoundingClientRect:()=>({top:100,bottom:geometry.bottom}),addEventListener:(event,fn)=>listeners.set('body:'+event,fn)},modal={addEventListener:(event,fn)=>listeners.set('modal:'+event,fn)};
  const selected=missing?null:{getBoundingClientRect:()=>({top:top+geometry.notice-body.scrollTop,bottom:bottom+geometry.notice-body.scrollTop})};
  const draft={from:'2026-10-27',to:'2026-11-02',phase:0};
  const dateContext={source:'form'};
  const context={innerWidth:width,modalType:'dates',dateContext,calendarOpeningAnchor:null,calendarMonth:'2026-10-01',dateDraft:draft,$:selector=>selector==='#modal'?modal:selector==='#modal-body'?body:selector.includes('data-date=')?selected:null};
  vm.createContext(context);vm.runInContext(section(source,'// Initial price notices may change','let dateContext='),context);vm.runInContext(section(source,'function revealCalendarMonth(',source.includes('function syncCalendarScopeDisclosure(')?'function syncCalendarScopeDisclosure(':'function calendarPriceInventory('),context);
  context.revealCalendarMonth(revealSelection);
  assert.deepEqual(draft,{from:'2026-10-27',to:'2026-11-02',phase:0},'reveal never changes the chosen range');
  return {context,body,geometry,listeners,get scroll(){return body.scrollTop;},get selected(){return selected?.getBoundingClientRect();}};
 };
 const short=run(true);assert(short.selected.top>=100&&short.selected.bottom<=400,'selected departure is visible on initial short-desktop open');
 short.geometry.bottom-=20;short.context.revealCalendarMonth(true,true);assert(short.selected.bottom<=short.geometry.bottom,'late price footer growth retains the initial visible departure');
 short.geometry.notice=26;short.context.revealCalendarMonth(true,true);assert(short.selected.bottom<=short.geometry.bottom,'late error notice retains the initial visible departure');
 const settled=short.scroll;short.context.revealCalendarMonth(true,true);assert.equal(short.scroll,settled,'unchanged geometry does not restart the scroll');
 for(const event of ['pointerdown','wheel','touchstart','keydown','focusin']){const owned=run(true),scroll=owned.scroll;owned.listeners.get('modal:'+event)();owned.geometry.notice=26;owned.context.revealCalendarMonth(true,true);assert.equal(owned.scroll,scroll,event+' keeps the user view during late prices');}
 const manual=run(true);manual.body.scrollTop-=80;manual.listeners.get('body:scroll')();const manualScroll=manual.scroll;manual.geometry.notice=26;manual.context.revealCalendarMonth(true,true);assert.equal(manual.scroll,manualScroll,'manual scroll wins over a late response');
 const chosen=run(true);chosen.context.dateDraft.from='2026-10-28';const chosenScroll=chosen.scroll;chosen.geometry.notice=26;chosen.context.revealCalendarMonth(true,true);assert.equal(chosen.scroll,chosenScroll,'a new selected range disables the old opening anchor');
 const restored=run(false);restored.body.scrollTop=83;restored.geometry.notice=26;restored.context.revealCalendarMonth(true,true);assert.equal(restored.scroll,83,'history/explicit month scope is never re-anchored by prices');
 const mobile=run(false,{width:390});mobile.body.scrollTop=83;mobile.context.revealCalendarMonth(true,true);assert.equal(mobile.scroll,83,'mobile keeps its existing month scroll owner');
 assert.equal(run(false).scroll,0,'explicit month navigation preserves the existing month-top behavior');
 assert.equal(run(true,{top:220,bottom:270}).scroll,0,'a visible selected date does not cause unnecessary scrolling');
 assert.equal(run(true,{missing:true}).scroll,0,'missing or disabled date does not invent a selection');
 console.log('PASS ordinary selected-date reveal: short-desktop initial/late footer/error, user scroll/focus/action ownership, unchanged mobile/history/month scope and exact range retained');
}
const facetSection=source=>section(source,source.includes('function facetCountPlan(')?'function facetCountPlan(':'function countFacetOptions(','const hotelCountText=');
const matchingCountSection=source=>source.includes('function matchingHotelPlan(')?section(source,'function matchingHotelPlan(','// Facet counts'):source.match(/^const countMatchingHotels=[^\n]+/m)[0];
function make(source,hotels){
 const state={search:{origin:'Москва',country:'4',from:day(0),to:day(6),minNights:7,maxNights:7,adults:2,ages:[0,17]},filters:defaultFilters(),selectedDate:day(2),onlyFavorites:true,favorites:[1]};
 const context={hotels,state,data:{live:false,observationScopeSupported:()=>context.supported},supported:true,mealNames:{AI:7,BB:3},matchesHotelQuery:(h,q)=>!q||h.name.includes(q),ratingValue:h=>h.rating};
 context.destinationIds=f=>f?.hotelIds?.length?f.hotelIds:f?.hotelId?[f.hotelId]:[];
 vm.createContext(context);
 vm.runInContext(source.match(/^const matchesMeal=[^\n]+/m)[0]+'\n'+section(source,'const hotelPlaces=','function recommendedHotelScore('),context);
 if(source.includes('function calendarMinimums('))vm.runInContext(section(source,source.includes('function positivePriceMinimum2(')?'function positivePriceMinimum2(':'function calendarMinimums(','function filterCount('),context);
 else vm.runInContext(section(source,'function minimumForDay(','function filterCount('),context);
 vm.runInContext('const originalHotelOffers=hotelOffers;hotelOffers=function(...args){globalThis.scans++;return originalHotelOffers(...args);};',context);
 context.scans=0;
 context.run=(days,options,observations)=>{context.scans=0;return Array.from(context.calendarMinimums?context.calendarMinimums(days,options,observations):days.map(d=>context.calendarMinimum(d,options,observations)));};
 return context;
}
// Original per-day algorithm remains the independent reference for focused CI.
function reference(ctx,days,options,observations){
 const search=options.search||ctx.state.search,filters=options.filters||ctx.state.filters;
 return days.map(date=>{let min=Infinity;for(const h of options.calendarHotels||ctx.hotels){const offers=ctx.hotelOffers(h,{...options,day:date,ignoreDate:true,onlyFavorites:false});if(offers.length)min=Math.min(min,offers[0].total);}const actual=Number.isFinite(min)?min:null,saved=ctx.supported?observations.find(p=>p.date===date)?.price:null,values=[actual,saved].filter(x=>Number.isFinite(x)&&x>0);return values.length?Math.min(...values):null;});
}
const variants=[{},...Object.entries({hotelId:2,q:'Hotel 1',stars:[3],meals:['AI'],resorts:['Кемер'],operators:['A'],flight:['charter'],amenities:['pool'],min:100050,max:100900,rating:true,beach:true,family:true,spa:true}).map(([k,v])=>({[k]:v}))];
function records(source,checkReference=true){
 const hotels=fixture(),before=JSON.stringify(hotels),ctx=make(source,hotels),out=[];
 for(const filters of variants)for(const live of [false,true])for(const supported of [false,true])for(const width of [1,3,7]){
  ctx.state.filters={...defaultFilters(),...filters};ctx.data.live=live;ctx.supported=supported;
  const days=Array.from({length:width},(_,i)=>day(i));
  const observations=[{date:day(0),price:0},{date:day(0),price:1},{date:day(1),price:90000.5},{date:day(2),price:NaN},{date:day(2),price:1},{date:day(3),price:Infinity}];
  const options=out.length%2?{calendarHotels:[...hotels,hotels[0]],onlyFavorites:true,selectedDate:day(5),day:day(5)}:{};
  const actual=ctx.run(days,options,observations),scans=ctx.scans;
  if(checkReference)assert.deepEqual(actual,reference(ctx,days,options,observations),'per-day price contract');
  if(source.includes('function calendarMinimums('))assert.equal(scans,(options.calendarHotels||hotels).length,'one scan per hotel regardless of day count');
  out.push(actual);
 }
 // Empty/unsorted/duplicated dates and explicit alternative search/filter scope.
 for(const days of [[],[day(6),day(0),day(6)]]){
  const options={search:{...ctx.state.search,from:day(2),to:day(3),ages:[17,0],adults:3},filters:defaultFilters(),calendarHotels:hotels.slice(0,4)};
  const actual=ctx.run(days,options,[]);if(checkReference)assert.deepEqual(actual,reference(ctx,days,options,[]));out.push(actual);
 }
 assert.equal(JSON.stringify(hotels),before,'loaded objects and offer order unchanged');
 assert.strictEqual(ctx.hotels[0],hotels[0]);assert.strictEqual(ctx.hotels[0].offers[0],hotels[0].offers[0]);
 return out;
}
const actual=records(source),digest=crypto.createHash('sha256').update(JSON.stringify(actual)).digest('hex'),compare=process.argv.indexOf('--compare');
if(compare>=0)assert.deepEqual(actual,records(fs.readFileSync(process.argv[compare+1],'utf8')),'actual original/candidate algorithms');
assert.equal(digest,'53766c9a1cd0fd38f3ee6f9a203889169462400fb9738c3f2ee697e3b2a6fad1','pinned original price sequences');
const changed=mutated=>JSON.stringify(records(mutated,false))!==JSON.stringify(actual);
assert(changed(source.replace('if(!saved.has(point.date))','if(true)')),'first duplicate saved observation matters');
assert(changed(source.replace('ignoreDate:true,onlyFavorites:false','ignoreDate:true,onlyFavorites:true')),'calendar ignores shortlist');
assert(changed(source.replace('if(destinationIds(f).length<2&&data.observationScopeSupported(s,f))','if(true)')),'unsupported saved scope remains excluded');

// The two fixed-arity merge owners replace only ephemeral candidate/filter
// arrays. Keep the native validation order and every positive finite result.
{
 const helperSource=section(source,'function positivePriceMinimum2(','function calendarMinimums('),finiteReads=[];
 const context={Number:{isFinite:value=>{finiteReads.push(value);return Number.isFinite(value)}},resultCalendar:null};context.destinationIds=f=>f?.hotelIds?.length?f.hotelIds:f?.hotelId?[f.hotelId]:[];
 vm.createContext(context);
 vm.runInContext(helperSource+'\n'+section(source,'function resultCalendarPrices(','function calendarStripEntries(')+'globalThis.minimum2=positivePriceMinimum2;globalThis.minimum3=positivePriceMinimum3;globalThis.prices=resultCalendarPrices;',context);
 const reference=values=>{const valid=values.filter(value=>Number.isFinite(value)&&value>0);return valid.length?Math.min(...valid):null;};
 const values=[undefined,null,NaN,Infinity,-Infinity,-1,-Number.MIN_VALUE,0,-0,Number.MIN_VALUE,1,1.5,Number.MAX_VALUE];
 for(const first of values)for(const second of values){finiteReads.length=0;assert.equal(context.minimum2(first,second),reference([first,second]));assert.deepEqual(finiteReads,[first,second],'two-price validation stays left-to-right and once per value');}
 for(const first of values)for(const second of values)for(const third of values){finiteReads.length=0;assert.equal(context.minimum3(first,second,third),reference([first,second,third]));assert.deepEqual(finiteReads,[first,second,third],'three-price validation stays left-to-right and once per value');}
 const reads=[],priced=(label,value)=>Object.defineProperty([],0,{get(){reads.push(label);return value}});
 context.resultCalendar={basePrices:priced('base',9),remotePrices:priced('remote',7),observationPrices:priced('observation',8)};finiteReads.length=0;
 assert.deepEqual(Array.from(context.prices([day(0)])),[7]);assert.deepEqual(reads,['base','remote','observation']);assert.deepEqual(finiteReads,[9,7,8]);
 const inherited=new Array(3),prototype=Object.create(Array.prototype);prototype[1]='inherited';Object.setPrototypeOf(inherited,prototype);reads.length=0;finiteReads.length=0;
 context.resultCalendar={basePrices:Object.defineProperty([],1,{get(){reads.push('base');return 9}}),remotePrices:Object.defineProperty([],1,{get(){reads.push('remote');return 7}}),observationPrices:Object.defineProperty([],1,{get(){reads.push('observation');return 8}})};
 const sparse=Array.from(context.prices(inherited));assert.deepEqual(sparse,[undefined,7,undefined]);assert.equal(reads.length,3,'one inherited day reads each price source once');
 const growing=[day(0)];let appended=false;Object.defineProperty(growing,0,{get(){if(!appended){appended=true;growing.push(day(1))}return day(0)}});reads.length=0;finiteReads.length=0;
 context.resultCalendar={basePrices:priced('base',9),remotePrices:priced('remote',7),observationPrices:priced('observation',8)};
 const initial=Array.from(context.prices(growing));assert.deepEqual(initial,[7]);assert.equal(growing.length,2,'native map retains the initial day length');assert.equal(reads.length,3);
 assert(!helperSource.includes('.filter(')&&!helperSource.includes('...'),'fixed-arity price merge creates no candidate/filter arrays');
 console.log('PASS fixed-arity price merge: exhaustive 2-way + 3-way values; getter/validation order, sparse/inherited/initial-length map semantics; paired 21-day candidate/filter arrays 84->0');
}

// Month rendering owns positive finite prices or null. Preserve native filter
// membership/getter behavior while dropping its per-month minimum buffer.
{
 const owner=source.match(/^function minimumKnownPrice\([^\n]+/m)?.[0];assert(owner,'month minimum owner');const context={};context.destinationIds=f=>f?.hotelIds?.length?f.hotelIds:f?.hotelId?[f.hotelId]:[];
 vm.createContext(context);vm.runInContext(owner+';globalThis.minimumKnownPrice=minimumKnownPrice;',context);
 const reference=prices=>Math.min(...prices.filter(price=>price!==null)),values=[null,Number.MIN_VALUE,1,1.5,Number.MAX_VALUE];
 assert.equal(context.minimumKnownPrice([]),Infinity,'an empty/unknown month retains the native empty minimum');
 for(const first of values)for(const second of values)for(const third of values){const prices=[first,second,third];assert.equal(context.minimumKnownPrice(prices),reference(prices));}
 let reads=0;const tied=()=>[0,1].map(index=>Object.defineProperty({},'price',{get(){reads++;return 7}})).map(row=>row.price);reads=0;assert.equal(context.minimumKnownPrice(tied()),7);assert.equal(reads,2,'candidate reads each source value once');reads=0;assert.equal(reference(tied()),7);assert.equal(reads,2,'native baseline reads each source value once');
 const inherited=new Array(3),prototype=Object.create(Array.prototype);prototype[1]=5;Object.setPrototypeOf(inherited,prototype);assert.equal(context.minimumKnownPrice(inherited),5,'inherited native membership retained');
 const growing=[9];let appended=false;Object.defineProperty(growing,0,{get(){if(!appended){appended=true;growing.push(1)}return 9}});assert.equal(context.minimumKnownPrice(growing),9);assert.equal(growing.length,2,'native reduce retains the initial month length');assert.equal(context.minimumKnownPrice(growing),1,'the next render observes the appended price');
 assert.equal((source.match(/minimumKnownPrice\(prices\)/g)||[]).length,3,'both month-rendering consumers share one owner');assert(!source.includes('Math.min(...prices.filter(p=>p!==null))'),'month render creates no filtered minimum buffer');
 const full=Array.from({length:181},(_,index)=>index+1);assert.equal(context.minimumKnownPrice(full),1);
 console.log('PASS month price minimum: seven-month fully priced refresh filter arrays 7->0, logical price visits 362->181; exact empty/tie/sparse/inherited/initial-length behavior; source reads and DOM visits unchanged');
}
if(process.argv.includes('--benchmark')){
 assert(compare>=0,'benchmark needs actual original');const perf=require('node:perf_hooks').performance;
 const hotels=Array.from({length:1047},(_,i)=>{const h=fixture()[1];h.id=i+1;h.offers=h.offers.filter(o=>Number.isFinite(o.total)&&o.total>0);return h;});
 const days=Array.from({length:7},(_,i)=>day(i)),original=make(fs.readFileSync(process.argv[compare+1],'utf8'),hotels),candidate=make(source,hotels);
 const measure=ctx=>{ctx.run(days,{},[]);const times=[];let scans;for(let i=0;i<9;i++){const start=perf.now();ctx.run(days,{},[]);times.push(perf.now()-start);scans=ctx.scans;}return {medianMs:times.sort((a,b)=>a-b)[4],scans};};
 assert.deepEqual(candidate.run(days,{},[]),original.run(days,{},[]));
 const before=measure(original),after=measure(candidate);console.log(JSON.stringify({workload:'1047 synthetic hotels, seven dates, nine warm runs',before,after,speedup:before.medianMs/after.medianMs,wholePageTiming:false}));
}
console.log(`PASS calendar inventory: ${actual.length} original price sequences; digest ${digest}; raw inputs retained, one hotel scan, duplicate/favorite/saved-scope mutations detected; supplier/lead HTTP 0`);

// Filter counts need existence only; normal consumers retain every sorted offer.
{
 const hs=fixture(),ctx=make(source,hs);
 for(const filters of variants)for(const selectedDate of [null,day(2)])for(const onlyFavorites of [false,true]){
  ctx.state.filters={...defaultFilters(),...filters};
  for(const h of hs){const options={selectedDate,onlyFavorites},all=ctx.hotelOffers(h,options),first=ctx.hotelOffers(h,{...options,firstOnly:true});assert.equal(first.length,all.length?1:0);if(first.length)assert(all.includes(first[0]),'raw identity retained');}
 }
 const h=fixture()[1];h.offers=Array.from({length:1000},(_,i)=>({...h.offers[2],key:String(i),total:100000+i}));
 const budget=make(source,[h]);
 vm.runInContext('globalThis.ageCalls=0;const ageKey=touristAgesKey;touristAgesKey=(...args)=>{ageCalls++;return ageKey(...args)};',budget);
 const options={selectedDate:day(2),onlyFavorites:false};
 assert.equal(budget.hotelOffers(h,{...options,firstOnly:true}).length,1);
 assert.equal(budget.ageCalls,2,'existence stops on first match');
 budget.ageCalls=0;const full=budget.hotelOffers(h,options);
 assert.equal(full.length,1000);assert.equal(budget.ageCalls,1001,'search ages canonicalized once per call');
 assert.strictEqual(full[0],h.offers[0]);assert.strictEqual(full[999],h.offers[999]);
 console.log('PASS filter existence: 720 hotel/filter/date/shortlist cases; first-only age canonicalizations 2000->2, full 2000->1001; raw references and sorted output retained');
}

// Recovery renders at most three positive candidates. Once that visible result is
// full, later scalar hotel counts cannot affect markup, order or recovery models.
{
 const active=()=>({filters:{...defaultFilters(),max:100000,min:50000,q:'Hotel',meals:['AI'],stars:[5],flight:['regular'],operators:['A'],beach:true,rating:true,family:true,spa:true,resorts:['Кемер'],hotelId:1,amenities:Array.from({length:20},(_,i)=>'amenity:'+i)},onlyFavorites:true,selectedDate:day(2)});
 const run=(candidate,model,outcomes,verifyUntouched=true,matchBudget=false)=>{
  let calls=0,hotelVisits=0,minimumScans=0;const amenityReads=[],inventory=Array.from({length:100},(_,id)=>({id}));
  const context={destinationIds:f=>f?.hotelIds?.length?f.hotelIds:f?.hotelId?[f.hotelId]:[],setDestinationIds:(f,ids)=>{f.hotelIds=ids;f.hotelId=ids.length===1?ids[0]:0;},structuredClone,countMatchingHotels:()=>{const result=outcomes[calls++]??0;for(const hotel of inventory){assert(hotel);hotelVisits++;}return result;},countMatchingHotelGroups:models=>{const start=calls;calls+=models.length;for(const hotel of inventory){assert(hotel);hotelVisits++;}return models.map((_,i)=>outcomes[start+i]??0);},hotels:inventory,hotelOffers:hotel=>{minimumScans++;return matchBudget&&hotel.id===0?{total:200000}:null},money:value=>value+' ₽',amenityNames:{get:key=>{amenityReads.push(key);return {label:String(key)}}},rangeText:()=>'',state:{search:{from:day(0),to:day(6)}},defaultFilters};
  const recovery=new Function(...Object.keys(context),section(candidate,candidate.includes('function minimumHotelOfferTotal(')?'function minimumHotelOfferTotal(':'function recoverySuggestions(','function recoveryHTML')+';return recoverySuggestions;')(...Object.values(context));
  const before=verifyUntouched?structuredClone(model):null,rows=recovery(model);if(verifyUntouched)assert.deepEqual(model,before,'recovery keeps the caller model untouched');
  return {rows,calls,hotelVisits,minimumScans,amenityReads};
 };
 const saturated=run(source,active(),Array(40).fill(1),true,true);
 assert.deepEqual(saturated.rows.map(row=>row.key),['budget','minimum','q']);assert.deepEqual(saturated.rows.map(row=>row.count),[1,1,1]);
 assert.equal(saturated.calls,2,'budget with a known count does not repeat its membership pass');assert.equal(saturated.hotelVisits,100);assert.equal(saturated.minimumScans,100,'budget minimum keeps its separate exact scan');
 assert.equal(saturated.rows[0].model.filters.max,200000);assert.equal(saturated.rows[1].model.filters.min,0);assert.equal(saturated.rows[2].model.filters.q,'');

 const partialOutcomes=Array(35).fill(0);partialOutcomes[0]=2;partialOutcomes[4]=4;
 const partial=run(source,active(),partialOutcomes);
 assert.deepEqual(partial.rows.map(row=>[row.key,row.count]),[['minimum',2],['flight',4]]);
 assert.equal(partial.calls,34,'fewer than three positive candidates still inspect every applicable recovery');assert.equal(partial.hotelVisits,1300,'thirteen priority chunks replace 35 full source traversals');
 const laterThird=[...partialOutcomes];laterThird[7]=6;laterThird[11]=8;
 const bounded=run(source,active(),laterThird);
 assert.deepEqual(bounded.rows.map(row=>[row.key,row.count]),[['minimum',2],['flight',4],['rating',6]]);
 assert.equal(bounded.calls,8,'the first three positive candidates retain priority and stop later scalar counts');assert.equal(bounded.hotelVisits,300,'three priority chunks replace nine full source traversals');assert.equal(bounded.rows[1].model.filters.flight.length,0);assert.equal(bounded.rows[2].model.filters.rating,false);

 const reset=run(source,{filters:defaultFilters(),onlyFavorites:false,selectedDate:null},[7]);
 assert.deepEqual(reset.rows.map(row=>row.key),['reset']);assert.equal(reset.calls,1);assert.deepEqual(reset.rows[0].model.filters,defaultFilters());

 const inherited=new Array(2),prototype=Object.create(Array.prototype);prototype[1]='inherited';Object.setPrototypeOf(inherited,prototype);
 const oddModel={filters:{...defaultFilters(),amenities:inherited},onlyFavorites:false,selectedDate:null},odd=run(source,oddModel,Array(4).fill(0));
 assert.deepEqual(odd.amenityReads,[undefined,'inherited']);assert.strictEqual(oddModel.filters.amenities,inherited);assert.equal(1 in inherited,true);
 const growing=['first'];let appended=false;Object.defineProperty(growing,0,{enumerable:true,get(){if(!appended){appended=true;growing.push('appended')}return 'first'}});
 const grown=run(source,{filters:{...defaultFilters(),amenities:growing},onlyFavorites:false,selectedDate:null},Array(5).fill(0),false);
 assert.deepEqual(grown.amenityReads,['first','appended']);assert.equal(growing.length,2,'live amenity growth remains visible to the same native iterator');
 console.log(`PASS recovery count chunks: saturated visits 300->${saturated.hotelVisits}, later-third 900->${bounded.hotelVisits}, partial 3500->${partial.hotelVisits}; exact first-three priority/count/models, budget minimum scan, caller/raw sparse/inherited/live-growth parity; supplier/lead HTTP 0`);
}

// Empty-calendar copy needs the first lowest positive in-range observation, not a
// fully sorted copy. Keep native filter membership and the raw observation tie.
{
 const owner=candidate=>new Function('data','state','resultCalendar','money','esc','dateText',section(candidate,'function emptyCalendarContext(){','function refreshEmptyCalendarContext')+';return emptyCalendarContext;');
 const run=(candidate,observations,{selectedDate=null,supported=true}={})=>{
  const state={selectedDate,search:{from:day(0),to:day(6)},filters:defaultFilters()},data={scenario:'live',observationScopeSupported:()=>supported},resultCalendar={observations},selected=[];
  const context={data,state,resultCalendar,money:value=>{selected.push(value);return value+' ₽'},esc:String,dateText:value=>'date:'+value};
  const html=owner(candidate)(...Object.values(context))();return {html,selected};
 };
 const reference=(observations,{selectedDate=null,supported=true}={})=>{
  if(!supported)return {html:'',selected:[]};const from=selectedDate||day(0),to=selectedDate||day(6),selected=[];
  const point=observations.filter(p=>p.date>=from&&p.date<=to&&Number.isFinite(p.price)&&p.price>0).sort((a,b)=>a.price-b.price)[0];if(!point)return {html:'',selected};
  const observed=/^\d{4}-\d{2}-\d{2}/.test(point.observedAt||'')?' · найдена date:'+point.observedAt.slice(0,10):'';selected.push(point.price);
  return {html:`<strong>В календаре — от ${point.price} ₽${observed}</strong><p>Это ранее сохранённая цена. Предложений по ней в текущем поиске нет.</p>`,selected};
 };
 const cases=[[],[{date:day(0),price:0},{date:day(1),price:NaN},{date:day(2),price:Infinity}],[{date:day(-1),price:1},{date:day(7),price:2}],[{date:day(1),price:90000,observedAt:'bad'},{date:day(2),price:70000,observedAt:'2026-10-01T10:00:00Z'}],[{date:day(1),price:70000,observedAt:'2026-10-02'},{date:day(2),price:70000,observedAt:'2026-10-03'}]];
 for(const observations of cases)for(const options of [{},{selectedDate:day(2)},{supported:false}])assert.deepEqual(run(source,observations,options),reference(observations,options),'empty calendar minimum/markup parity');
 const inherited={date:day(2),price:3,observedAt:'2026-10-04'},sparse=new Array(3),prototype=Object.create(Array.prototype);prototype[1]=inherited;sparse[2]={date:day(2),price:4};Object.setPrototypeOf(sparse,prototype);
 assert.deepEqual(run(source,sparse),reference(sparse),'sparse/inherited filter membership retained');assert.deepEqual(run(source,sparse).selected,[3],'minimum keeps inherited raw observation value');
 const appended={date:day(2),price:1},growing=[{date:day(2),observedAt:'2026-10-05'}, {date:day(2),price:5}];let pushed=false;Object.defineProperty(growing[0],'price',{enumerable:true,get(){if(!pushed){pushed=true;growing.push(appended)}return 6}});
 assert.deepEqual(run(source,growing).selected,[5],'filter captures initial observation length');assert.deepEqual(run(source,growing).selected,[1],'next call observes appended observation');
 const inserted={date:day(2),price:2},live=new Array(2);live[0]={date:day(2),get price(){live[1]=inserted;return 7}};assert.deepEqual(run(source,live).selected,[2],'native filter observes a later index filled during iteration');
 let seed=123456789,reads=0;const values=Array.from({length:1000},(_,i)=>i+1);for(let i=values.length-1;i>0;i--){seed=(seed*1664525+1013904223)>>>0;const j=seed%(i+1);[values[i],values[j]]=[values[j],values[i]];}
 const measured=values.map((price,index)=>({date:day(index%7),observedAt:'2026-10-01',get price(){reads++;return price}}));reads=0;const expected=reference(measured),sortedReads=reads;reads=0;const actualMinimum=run(source,measured),minimumReads=reads;assert.deepEqual(actualMinimum,expected);assert.deepEqual(actualMinimum.selected,[1]);assert.equal(minimumReads,3999);assert.equal(sortedReads,19242);assert(minimumReads<sortedReads/4);
 console.log(`PASS empty calendar minimum: 1000 observations price reads ${sortedReads}->${minimumReads}; exact markup/tie/date scope; sparse/inherited/initial-length/live-edit filter behavior retained`);
}

// Budget recovery needs the sorted comparator minimum, without materializing or
// sorting every matching offer. Keep native filter length/hole/inheritance facts.
{
 assert.equal((source.match(/minimumOnly:'raw'/g)||[]).length,1,'rounded recovery keeps one raw-minimum mode');
 assert.equal((source.match(/minimumHotelOfferTotal\(model(?:,hotelMinimums|,null,budgetPreview)?\)/g)||[]).length,2,'one owner serves recovery suggestions and budget preview');
 let seed=7,reads=0;const random=()=>((seed=seed*48271%2147483647)/2147483647),hs=[];
 for(let hotel=0;hotel<10;hotel++){
  const h=fixture()[1],base=h.offers[2];h.id=hotel+1;h.offers=Array.from({length:100},(_,index)=>{const row={...base,key:hotel+':'+index},total=Math.floor(random()*100000)+index,date=day(index%7);Object.defineProperty(row,'total',{enumerable:true,get(){reads++;return total}});Object.defineProperty(row,'day',{enumerable:true,get(){reads++;return date}});return row;});hs.push(h);
 }
 const ctx=make(source,hs),options={selectedDate:null,onlyFavorites:false},order=hs.map(h=>h.offers.map(o=>o.key).join(','));
 reads=0;const sorted=hs.map(h=>ctx.hotelOffers(h,options)[0]),sortedReads=reads;reads=0;const minimum=hs.map(h=>ctx.hotelOffers(h,{...options,minimumOnly:true})[0]),minimumReads=reads;
 const predicateReads=10*100*3,sortedKeyReads=sortedReads-predicateReads,minimumKeyReads=minimumReads-predicateReads;assert.deepEqual(minimum.map(o=>o.key),sorted.map(o=>o.key),'minimum-only keeps total/day comparator results');assert(minimum.every((o,index)=>hs[index].offers.includes(o)),'minimum-only returns raw offer references');assert.deepEqual(hs.map(h=>h.offers.map(o=>o.key).join(',')),order,'minimum-only preserves raw offer order');assert(minimumKeyReads<sortedKeyReads/3,'minimum scan removes repeated sort-key reads');
 const base=fixture()[1].offers[2],tieFirst={...base,key:'tie-first',total:90000,day:day(2)},tieSecond={...base,key:'tie-second',total:90000,day:day(2)},earlier={...base,key:'earlier',total:90000,day:day(1)},high={...base,key:'high',total:120000,day:day(0)},h=fixture()[1];
 h.offers=[high,tieFirst,tieSecond];const ties=make(source,[h]);assert.strictEqual(ties.hotelOffers(h,{...options,minimumOnly:true})[0],tieFirst,'exact ties keep first raw object');h.offers.push(earlier);assert.strictEqual(ties.hotelOffers(h,{...options,minimumOnly:true})[0],earlier,'equal price keeps earlier day');earlier.total=130000;assert.strictEqual(ties.hotelOffers(h,{...options,minimumOnly:true})[0],tieFirst,'same-array edits are recalculated');
 const inherited={...base,key:'inherited',total:80000,day:day(2)},sparse=new Array(4),prototype=Object.create(Array.prototype);prototype[2]=inherited;sparse[0]=high;Object.setPrototypeOf(sparse,prototype);h.offers=sparse;assert.strictEqual(ties.hotelOffers(h,{...options,minimumOnly:true})[0],inherited,'sparse/inherited rows retain native filter membership');
 const pushed={...base,key:'pushed',total:1,day:day(2)},initialA={...base,key:'initial-a',day:day(2)},initialB={...base,key:'initial-b',total:100000,day:day(2)},growing=[initialA,initialB];let appended=false;Object.defineProperty(initialA,'total',{enumerable:true,get(){if(!appended){appended=true;growing.push(pushed)}return 110000}});h.offers=growing;assert.strictEqual(ties.hotelOffers(h,{...options,minimumOnly:true})[0],initialB,'scan captures initial array length');assert.strictEqual(ties.hotelOffers(h,{...options,minimumOnly:true})[0],pushed,'next call observes appended row');
 const rawHotel=fixture()[1],raw=make(source,[rawHotel]),expectedRaw=raw.hotelOffers(rawHotel,{...options,minimumOnly:true})[0];assert.strictEqual(raw.hotelOffers(rawHotel,{...options,minimumOnly:'raw'}),expectedRaw,'raw minimum returns the same winning offer identity without a wrapper');assert.strictEqual(raw.hotelOffers(null,{...options,minimumOnly:'raw'}),null);assert.strictEqual(raw.hotelOffers({...rawHotel,country:'9'},{...options,minimumOnly:'raw'}),null);
 const inventoryOwner=candidate=>new Function('hotels','hotelOffers',section(candidate,'function minimumHotelOfferTotal(','function recoverySuggestions(')+';return minimumHotelOfferTotal;');
 const lateFirst={total:300000},second={total:250000},late={total:200000},inventory=new Array(3),inventoryPrototype=Object.create(Array.prototype);inventory[0]={offer:lateFirst};inventoryPrototype[1]={offer:second};Object.setPrototypeOf(inventory,inventoryPrototype);inventory[2]={offer:late};let inventoryScans=0;const minimumTotal=inventoryOwner(source)(inventory,(hotel,scanOptions)=>{inventoryScans++;assert.equal(scanOptions.minimumOnly,'raw');if(hotel.offer===late){lateFirst.total=100000;inventory.push({offer:{total:1}})}return hotel.offer;})({filters:{max:1}});
 assert.equal(minimumTotal,100000,'offer totals remain observed after the full hotel scan');assert.equal(inventoryScans,3,'sparse/inherited membership retained and appended hotel waits for the next call');assert.equal(inventory.length,4);
 const thousand=Array.from({length:1000},(_,index)=>({offer:{total:200000+index}}));let thousandScans=0;assert.equal(inventoryOwner(source)(thousand,hotel=>{thousandScans++;return hotel.offer})({filters:{max:1}}),200000);assert.equal(thousandScans,1000);
 console.log(`PASS offer minimum inventory: 10x100 predicate reads ${predicateReads}->${predicateReads}; comparator keys ${sortedKeyReads}->${minimumKeyReads}; recovery prepass arrays 1003->1 at 1000 hotels with visits 1000->${thousandScans}; tie/sparse/inherited/initial-length/delayed-edit guards; raw identity/order retained`);
}

// Budget count must equal applying the proposed ceiling with all other conditions intact.
{
 const base=fixture()[1].offers[2],prices=[[146201,147001],[147000,149000],[147001,147002],[148000,149001]],rows=prices.map(([one,two],i)=>({
  ...fixture()[1],id:i+1,offers:[
   {...base,meal:'AI',day:day(0),total:one},
   {...base,meal:'AI',day:day(0),total:two},
   {...base,meal:'AI',day:day(1),total:151500+i*400},
   {...base,meal:'BB',day:day(0),total:120000+i*1300}
  ]
 }));
 const ctx=make(source,rows);
 Object.assign(ctx,{structuredClone,defaultFilters,money:value=>value+' ₽',rangeText:()=>'',amenityNames:new Map()});
 vm.runInContext(matchingCountSection(source)+section(source,'function minimumHotelOfferTotal(','function recoveryHTML')+'\nglobalThis.countAfterApply=countMatchingHotels;',ctx);
 const budgets=[];
 for(const selectedDate of [null,day(0),day(1),day(2)])for(const meals of [[],['AI'],['BB']])for(const min of [0,145000,147001])for(const max of [1,146000,147000,160000]){
  const model={filters:{...defaultFilters(),min,max,meals},selectedDate,onlyFavorites:false},initial=JSON.stringify(model);
  const matches=rows.flatMap(h=>ctx.hotelOffers(h,{...model,filters:{...model.filters,max:null}}));
  const minimum=Math.min(...matches.map(o=>o.total)),ceiling=Math.ceil(minimum/1000)*1000;
  const expected=matches.length&&minimum>max?{ceiling,count:ctx.countAfterApply({...model,filters:{...model.filters,max:ceiling}})}:null;
  const budgetPreview={count:null},shownMinimum=ctx.minimumHotelOfferTotal(model,null,budgetPreview);
  assert.equal(budgetPreview.count,ctx.countAfterApply(model),'preview preserves the current in-budget count');
  assert.equal(shownMinimum,!budgetPreview.count&&matches.length?minimum:null,'preview exposes the exact qualifying price only when nothing fits');
  const selected=ctx.recoverySuggestions(model).find(choice=>choice.key==='budget');
  assert.equal(!!selected,!!expected);
  if(expected){
   assert.equal(selected.model.filters.max,expected.ceiling);
   assert.equal(selected.count,expected.count);
   assert.equal(selected.title,'Бюджет до '+expected.ceiling+' ₽');
   assert.deepEqual(JSON.parse(JSON.stringify(selected.model)),{...model,filters:{...model.filters,max:expected.ceiling}});
  }
  assert.equal(JSON.stringify(model),initial);budgets.push(selected?.count??0);
 }
 assert.equal(budgets.length,144);
 console.log('PASS rounded budget recovery: 144 date, meals and bounds combinations match actual applied membership; multiple offers count once');
}

// Exercise hotel membership with the actual query normalizer, not only prices.
function membership(source){
 const hs=fixture(),ctx=make(source,hs),before=JSON.stringify(hs),rows=[];
 vm.runInContext(section(source,'const normalizeSearch=','const destinationHotels=')+'\n'+matchingCountSection(source)+'\nglobalThis.matchingCount=countMatchingHotels;',ctx);
 const choices=[...variants,{q:'  HOTEL--1 '},{q:'неизвестный'},{resorts:['неизвестный','Кемер']},{resorts:[' Анталья ']},{resorts:['Анталья','Анталья']}];
 for(const a of choices)for(const b of choices)for(const selectedDate of [null,day(2)])for(const onlyFavorites of [false,true]){
  const filters={...defaultFilters(),...a,...b},model={filters,selectedDate,onlyFavorites};
  const ids=hs.filter(h=>ctx.hotelOffers(h,{...model,firstOnly:true}).length).map(h=>h.id);
  assert.equal(ctx.matchingCount(model),ids.length,'scalar count matches membership');rows.push(ids);
 }
 assert.equal(JSON.stringify(hs),before,'membership preserves raw inputs');return rows;
}
{
 const rows=membership(source),hash=crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
 assert.equal(hash,'bea2e770dcfadef635f51c7f05e9359a5edc74e42f964e008c3596e8d2f10e11','pinned original hotel membership');
 if(compare>=0)assert.deepEqual(rows,membership(fs.readFileSync(process.argv[compare+1],'utf8')),'original/candidate hotel membership');
 assert.notDeepEqual(rows,membership(source.replace('!f.resorts.length||f.resorts.some','true||f.resorts.some')),'resort predicate mutation detected');
 assert(source.includes("(h.offers||[]).find(matches)!==undefined"),'scalar counts use native existence membership');
 assert.throws(()=>membership(source.replace("(h.offers||[]).find(matches)!==undefined",'false')),/scalar count matches membership/,'offer-existence mutation detected');
 const hs=Array.from({length:1047},(_,i)=>({...fixture()[1],id:i+1})),ctx=make(source,hs);
 vm.runInContext('globalThis.placeCalls=0;const RealSet=Set;globalThis.Set=class extends RealSet{constructor(...args){super(...args);placeCalls++;}};',ctx);
 for(let i=0;i<30;i++)for(const h of hs)ctx.hotelOffers(h,{onlyFavorites:false,firstOnly:true});
 assert.equal(ctx.placeCalls,0,'empty resort filter allocates no place inventories');
 ctx.hotelOffers(hs[0],{onlyFavorites:false,filters:{...defaultFilters(),resorts:['missing','Кемер']},firstOnly:true});
 assert.equal(ctx.placeCalls,1,'multi-resort predicate computes places once per hotel');

 // Scalar counts need only membership. Compile the invariant predicate once
 // and do not allocate a singleton offer array for every matching hotel.
 const base=fixture()[1].offers[2],perfHotels=Array.from({length:100},(_,i)=>({...fixture()[1],id:i+1,offers:Array.from({length:100},(_,j)=>({...base,key:i+':'+j}))})),perf=make(source,perfHotels),model={filters:defaultFilters(),selectedDate:null,onlyFavorites:false};
 vm.runInContext(matchingCountSection(source)+'\nglobalThis.matchingCount=countMatchingHotels;globalThis.referenceCount=model=>hotels.reduce((count,h)=>count+Number(hotelOffers(h,{...model,firstOnly:true}).length>0),0);globalThis.offerCalls=0;const baseOffers=hotelOffers;hotelOffers=(...args)=>{offerCalls++;return baseOffers(...args)};globalThis.ageCalls=0;const ageKey=touristAgesKey;touristAgesKey=(...args)=>{ageCalls++;return ageKey(...args)};',perf);
 let beforeCount=0;for(let i=0;i<12;i++)beforeCount+=perf.referenceCount(model);const beforeAges=perf.ageCalls,beforeCalls=perf.offerCalls;
 perf.ageCalls=0;perf.offerCalls=0;let afterCount=0;for(let i=0;i<12;i++)afterCount+=perf.matchingCount(model);const afterAges=perf.ageCalls,afterCalls=perf.offerCalls;
 assert.equal(afterCount,beforeCount);assert.deepEqual({beforeAges,afterAges,beforeCalls,afterCalls},{beforeAges:2400,afterAges:1212,beforeCalls:1200,afterCalls:0});
 const rawOrder=perfHotels.map(h=>h.offers),rawOffers=perfHotels.map(h=>h.offers[0]);perf.matchingCount(model);perfHotels.forEach((h,i)=>{assert.strictEqual(h.offers,rawOrder[i]);assert.strictEqual(h.offers[0],rawOffers[i]);});

 // Recovery batches prepare the same scalar plans, then share only the native
 // top-level hotel reduce. Counts, offer membership and input references stay exact.
 let sourceVisits=0;const observedHotels=new Proxy(perfHotels,{get(target,key,receiver){if(typeof key==='string'&&/^\d+$/.test(key))sourceVisits++;return Reflect.get(target,key,receiver);}}),batched=make(source,observedHotels),groupModels=variants.slice(0,12).map(filters=>({filters:{...defaultFilters(),...filters},selectedDate:null,onlyFavorites:false}));
 vm.runInContext(matchingCountSection(source)+'\nglobalThis.matchingCount=countMatchingHotels;globalThis.groupCounts=countMatchingHotelGroups;',batched);
 sourceVisits=0;const groupedCounts=batched.groupCounts(groupModels),groupedVisits=sourceVisits;sourceVisits=0;const scalarCounts=groupModels.map(batched.matchingCount),scalarVisits=sourceVisits;
 assert.deepEqual(groupedCounts,scalarCounts,'batched recovery counts equal standalone scalar counts');assert.deepEqual([scalarVisits,groupedVisits],[1200,100],'twelve recovery models share one top-level source traversal');
 perfHotels.forEach((h,i)=>{assert.strictEqual(h.offers,rawOrder[i]);assert.strictEqual(h.offers[0],rawOffers[i]);});

 // Recalculate every invocation and retain native find semantics for unusual
 // arrays instead of adding a persistent or normalized cache.
 const live=make(source,[{...fixture()[1],offers:[base]}]);vm.runInContext(matchingCountSection(source)+'\nglobalThis.matchingCount=countMatchingHotels;globalThis.referenceCount=model=>hotels.reduce((count,h)=>count+Number(hotelOffers(h,{...model,firstOnly:true}).length>0),0);',live);
 const compareCount=()=>assert.equal(live.matchingCount(model),live.referenceCount(model));compareCount();live.hotels[0].offers[0].search.origin='Казань';compareCount();live.hotels[0].offers[0].search.origin='Москва';live.state.search.origin='Казань';compareCount();live.state.search.origin='Москва';
 const inherited=[];Object.setPrototypeOf(inherited,Object.assign(Object.create(Array.prototype),{0:base}));inherited.length=1;live.hotels[0].offers=inherited;compareCount();
 const sparse=new Array(2);live.hotels[0].offers=sparse;const observe=fn=>{try{return {value:fn()}}catch(error){return {name:error.name,message:error.message}}};assert.deepEqual(observe(()=>live.matchingCount(model)),observe(()=>live.referenceCount(model)),'sparse-array error semantics');
 const makeGrowing=()=>{const appended={...base,key:'appended',search:{...base.search}},growing=[{...base,key:'first',search:{...base.search}}];let pushed=false;Object.defineProperty(growing[0].search,'origin',{get(){if(!pushed){pushed=true;growing.push(appended)}return 'Казань'}});return growing;};
 const actualGrowing=makeGrowing();live.hotels[0].offers=actualGrowing;const actualFirst=live.matchingCount(model);assert.equal(actualGrowing.length,2);const referenceGrowing=makeGrowing();live.hotels[0].offers=referenceGrowing;const referenceFirst=live.referenceCount(model);assert.equal(referenceGrowing.length,2);assert.equal(actualFirst,referenceFirst,'find captures initial array length');live.hotels[0].offers=actualGrowing;compareCount();
 console.log(`PASS hotel membership: ${rows.length} model cases; digest ${hash}; 31410 unused resort inventories -> 0; scalar ages ${beforeAges}->${afterAges}, hotelOffers/singleton arrays ${beforeCalls}->${afterCalls}; grouped recovery source visits ${scalarVisits}->${groupedVisits}; live/sparse/inherited/initial-length and raw identity/order retained`);
}

function expandedCalendar(source){
 const hs=fixture(),ctx=make(source,hs),rows=[];
 ctx.calendarHotels=[hs[1],hs[0]];ctx.startDay=day(0);ctx.endDay=day(6);ctx.datePrices=new Map();
 ctx.calendarObservations=[{date:day(0),price:0},{date:day(1),price:90000},{date:day(1),price:89000},{date:day(2),price:NaN},{date:day(7),price:1}];
 vm.runInContext(section(source,source.includes('function calendarPriceInventory(')?'function calendarPriceInventory(':'function refreshCalendarPriceCache(){','function calendarPrice('),ctx);
 for(const filters of variants)for(const supported of [false,true]){
  ctx.dateContext={search:ctx.state.search,filters:{...defaultFilters(),...filters}};ctx.supported=supported;ctx.refreshCalendarPriceCache();
  rows.push(Array.from({length:7},(_,i)=>ctx.datePrices.get(day(i))??null));
 }
 return rows;
}
{
 const rows=expandedCalendar(source),hash=crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');if(compare>=0)assert.deepEqual(rows,expandedCalendar(fs.readFileSync(process.argv[compare+1],'utf8')),'expanded calendar price parity');
 assert.equal(hash,'b3d315ee46ea6ba1e7eeb5c657afffa370f5be2042a74a85b07debd532521423','pinned original expanded calendar prices');
 const hs=fixture(),ctx=make(source,hs),raw=hs[1].offers;
 const options={selectedDate:null,onlyFavorites:false},all=ctx.hotelOffers(hs[1],options),unordered=ctx.hotelOffers(hs[1],{...options,sort:false});
 assert.deepEqual(Array.from(unordered).sort((a,b)=>a.total-b.total||a.day.localeCompare(b.day)),Array.from(all),'same raw offers after ordering');
 assert(unordered.every(o=>raw.includes(o)),'unordered offers retain references');
 let sorts=0;for(const h of hs)h.offers.filter=function(...args){const rows=Array.prototype.filter.apply(this,args);rows.sort=function(...args){sorts++;return Array.prototype.sort.apply(this,args)};return rows;};
 ctx.run([day(0),day(1),day(2)],{},[]);assert.equal(sorts,0,'calendar does not sort offer arrays');
 Object.assign(ctx,{calendarHotels:[hs[1]],startDay:day(0),endDay:day(6),datePrices:new Map(),calendarObservations:[],dateContext:{search:ctx.state.search,filters:defaultFilters()}});
 vm.runInContext(section(source,source.includes('function calendarPriceInventory(')?'function calendarPriceInventory(':'function refreshCalendarPriceCache(){','function calendarPrice('),ctx);ctx.refreshCalendarPriceCache();assert.equal(sorts,0,'expanded calendar does not sort offer arrays');
 ctx.hotelOffers(hs[1],options);assert.equal(sorts,1,'normal offer consumers remain sorted');
 console.log(`PASS calendar ordering: ${rows.length} expanded price sequences; digest ${hash}; raw membership retained; per-hotel calendar sorts removed, normal sorting retained`);
}

// Progressive calendar callbacks replace one month at a time. Rebuilding only
// that month's exact inventory must match the former accumulated global owner
// after every callback, including a replacement that removes the cheapest row.
if(source.includes('function calendarPriceInventory(')){
 const pricedHotel=(id,date,total)=>{const hotel=fixture()[1],offer={...hotel.offers[2],key:String(id),day:date,total};hotel.id=id;hotel.offers=[offer];return hotel;};
 const base=Array.from({length:1000},(_,id)=>pricedHotel('base-'+id,day(id%7),120000+id)),ctx=make(source,base);
 ctx.startDay='2026-09-24';ctx.endDay='2027-03-23';ctx.dateContext={search:ctx.state.search,filters:defaultFilters()};
 vm.runInContext(section(source,'function calendarPriceInventory(','function prepareCalendarBasePrices(')+'globalThis.priceInventory=calendarPriceInventory;',ctx);
 const monthNames=['2026-09','2026-10','2026-11','2026-12','2027-01','2027-02','2027-03'],windowCounts=[1,2,2,2,2,2,2],events=[];
 const windowRows=(month,window)=>Array.from({length:100},(_,id)=>pricedHotel(month+'-'+window+'-'+id,month+'-'+String(id%20+1).padStart(2,'0'),100000+window*1000+id));
 for(let index=0;index<monthNames.length;index++){
  const month=monthNames[index];let monthHotels=[];
  for(let window=0;window<windowCounts[index];window++){monthHotels=monthHotels.concat(windowRows(month,window));events.push({month,phase:'window',hotels:monthHotels,observations:[]});}
  const observations=[{date:month+'-01',price:80000+index}];events.push({month,phase:'observation',hotels:monthHotels,observations});events.push({month,phase:'terminal',hotels:monthHotels,observations});
 }
 const merge=inventories=>{const out=new Map();for(const inventory of inventories)for(const [date,price]of inventory)out.set(date,Math.min(out.get(date)??Infinity,price));return out;};
 const snapshots=new Map(),monthInventories=new Map(),baseInventory=ctx.priceInventory(base,[],ctx.dateContext);ctx.scans=0;
 const progressive=[];
 for(const event of events){
  snapshots.set(event.month,event);const current=ctx.priceInventory([...base,...[...snapshots.values()].flatMap(row=>row.hotels)],[...snapshots.values()].flatMap(row=>row.observations),ctx.dateContext);
  progressive.push(Array.from(current));
 }
 const currentCallbackVisits=ctx.scans;ctx.scans=0;
 for(let index=0;index<events.length;index++){
  const event=events[index];monthInventories.set(event.month,ctx.priceInventory(event.hotels,event.observations,ctx.dateContext));
  assert.equal(JSON.stringify(Array.from(merge([baseInventory,...monthInventories.values()]))),JSON.stringify(progressive[index]),event.month+' '+event.phase+' progressive price parity');
 }
 const monthCallbackVisits=ctx.scans;
 assert.deepEqual([events.length,currentCallbackVisits,monthCallbackVisits],[27,45900,4500]);
 const replacementMonth='2026-10',cheap=pricedHotel('cheap','2026-10-10',50000),expensive=pricedHotel('expensive','2026-10-10',90000);
 monthInventories.set(replacementMonth,ctx.priceInventory([cheap,expensive],[],ctx.dateContext));assert.equal(merge(monthInventories.values()).get('2026-10-10'),50000);
 monthInventories.set(replacementMonth,ctx.priceInventory([expensive],[],ctx.dateContext));assert.equal(merge(monthInventories.values()).get('2026-10-10'),90000,'same-month replacement can raise the minimum');
 const inherited=Object.create(Array.prototype);inherited[1]=cheap;const sparse=new Array(2);Object.setPrototypeOf(sparse,inherited);ctx.scans=0;assert.equal(ctx.priceInventory(sparse,[],ctx.dateContext).get('2026-10-10'),50000);assert.equal(ctx.scans,2,'sparse/inherited hotel membership matches spread semantics');
 const growing=[cheap];let appended=false;const originalOffers=ctx.hotelOffers;ctx.hotelOffers=(hotel,options)=>{if(!appended){appended=true;growing.push(expensive);}return originalOffers(hotel,options);};ctx.scans=0;ctx.priceInventory(growing,[],ctx.dateContext);assert.deepEqual([ctx.scans,growing.length],[1,2],'hotel source membership is fixed before offer access');ctx.priceInventory(growing,[],ctx.dateContext);assert.equal(ctx.scans,3,'next inventory observes appended hotel');
 assert.equal(JSON.stringify(base).includes('calendar'),false,'raw hotels remain unannotated');
 console.log(`PASS month-local calendar inventories: callback visits ${currentCallbackVisits}->${monthCallbackVisits}; full open path 47900->5500; 27 progressive maps, exact replacement minimum, sparse/inherited/initial-length and raw input parity; supplier/lead HTTP 0`);
}

// The compact result strip has its own progressive owner. Keep the current
// results inventory stable between remote callbacks, but replace every remote
// inventory exactly and rebuild the base on every real result render.
if(source.includes('function resultCalendarSnapshot(')){
 const pricedHotel=(id,date,total)=>{const hotel=fixture()[1],offer={...hotel.offers[2],key:String(id),day:date,total};hotel.id=id;hotel.offers=[offer];return hotel;};
 const base=Array.from({length:1000},(_,id)=>pricedHotel('base-'+id,day(id%7),120000+id)),remote=Array.from({length:100},(_,id)=>pricedHotel('remote-'+id,day(id%7),90000+id));
 const owner=make(source,base),reference=make(source,base),days=Array.from({length:7},(_,index)=>day(index));
 Object.assign(owner,{addDays:(date,n)=>day(Math.round((Date.parse(date)-Date.parse(day(0)))/86400000)+n),calendarSourceLabel:()=>'',calendarScope:()=>({destination:'',filters:[]}),guestsText:()=>'',durationText:()=>''});
 vm.runInContext(section(source,'function resultCalendarDays(','function calendarStripEntries('),owner);
 const reset=()=>owner.resultCalendar={key:'scope',search:structuredClone(owner.state.search),filters:structuredClone(owner.state.filters),hotels:[],observations:[],basePrices:[],remotePrices:[],observationPrices:[],phase:'loading',controller:null};
 const model=(refreshBase=false)=>{if(refreshBase)owner.prepareResultCalendarBase();return owner.resultCalendarModel();};
 const expected=(snapshot)=>Array.from(reference.calendarMinimums(days,{calendarHotels:[...owner.hotels,...snapshot.hotels]},snapshot.observations));
 const run=events=>{
  reset();owner.scans=0;const maps=[Array.from(model(true).prices)];assert.deepEqual(maps[0],expected({hotels:[],observations:[]}));
  for(const snapshot of events){const before=JSON.stringify(snapshot),hotelRows=snapshot.hotels,observationRows=snapshot.observations;owner.resultCalendarSnapshot(owner.resultCalendar,snapshot);assert.strictEqual(owner.resultCalendar.hotels,hotelRows);assert.strictEqual(owner.resultCalendar.observations,observationRows);assert.equal(JSON.stringify(snapshot),before,'progressive snapshot and raw order remain untouched');maps.push(Array.from(model().prices));assert.deepEqual(maps.at(-1),expected(snapshot),'progressive result-calendar price parity');}
  return {maps,visits:owner.scans};
 };
 const observations=[{date:day(0),price:80000},{date:day(0),price:70000},{date:day(1),price:Infinity}];
 const observationsFirst=run([{hotels:[],observations},{hotels:remote,observations},{hotels:remote,observations}]);
 const calendarFirst=run([{hotels:remote,observations:[]},{hotels:remote,observations},{hotels:remote,observations}]);
 assert.deepEqual([observationsFirst.maps.length,observationsFirst.visits,calendarFirst.maps.length,calendarFirst.visits],[4,1200,4,1300]);
 const cheap=pricedHotel('cheap',day(2),50000),expensive=pricedHotel('expensive',day(2),90000);reset();model(true);owner.resultCalendarSnapshot(owner.resultCalendar,{hotels:[cheap,expensive],observations:[]});assert.equal(model().prices[2],50000);owner.resultCalendarSnapshot(owner.resultCalendar,{hotels:[expensive],observations:[]});assert.equal(model().prices[2],90000,'full remote replacement can raise the minimum');
 owner.state.selectedDate=null;owner.state.onlyFavorites=false;
 const workBefore=owner.scans;
 const filtered=owner.hotels.map(hotel=>({offers:owner.hotelOffers(hotel)})),workAfterFilter=owner.scans;
 assert.equal(workAfterFilter-workBefore,1000);
 reset();owner.prepareResultCalendarBase(filtered);
 assert.deepEqual(Array.from(model().prices),expected({hotels:[],observations:[]}),'calendar reuses offers with exactly the full date/scope');
 assert.equal(owner.scans,workAfterFilter,'reusing the current view performs no second hotel scan');
 owner.state.selectedDate=day(3);owner.prepareResultCalendarBase(filtered.slice(0,1));
 assert.deepEqual(Array.from(model().prices),expected({hotels:[],observations:[]}),'selected date does not narrow the result-calendar base');
 assert.equal(owner.scans,workAfterFilter+1000);delete owner.state.selectedDate;
 owner.state.onlyFavorites=true;owner.prepareResultCalendarBase([]);
 assert.deepEqual(Array.from(model().prices),expected({hotels:[],observations:[]}),'favorites do not narrow the result-calendar base');
 assert.equal(owner.scans,workAfterFilter+2000);owner.state.onlyFavorites=false;
 owner.data.scenario='live';
 reset();
 owner.resultCalendar.phase='complete';
 owner.calendarSourceLabel=()=>'Цены из прошлых поисков · уточняются';
 const current=model(true);
 assert.equal(current.source,'Цены из выдачи · уточняются','a minimum from loaded results must not be presented as archival');
 assert.equal(current.minimumSource,'results');
 owner.resultCalendarSnapshot(owner.resultCalendar,{hotels:[],observations});
 const mixed=model();
 assert.equal(mixed.source,'Выдача и сохранённые цены · уточняются');
 assert.equal(mixed.minimumSource,'saved');
 assert.equal(mixed.min,80000);
 owner.resultCalendarSnapshot(owner.resultCalendar,{hotels:[],observations:[{date:day(0),price:120000}]});
 assert.equal(model().minimumSource,'results','when the amounts coincide, the result is available in the loaded list');
 owner.resultCalendar.phase='partial';
 owner.resultCalendarSnapshot(owner.resultCalendar,{hotels:[],observations});
 assert.match(model().source,/временно недоступна/,'partial storage status remains visible');
 assert.equal(model().minimumSource,'saved');
 owner.data.scenario='fixture';
 assert.equal(model().minimumSource,'','the demo keeps its own price labels');
 reset();model(true);
 const priorBase=model().prices;owner.hotels=[pricedHotel('generation',day(3),40000)];assert.deepEqual(model().prices,priorBase,'progressive callback does not rescan the stable base');assert.equal(model(true).prices[3],40000,'real result render rebuilds the base generation');
 reset();assert(model().prices.every(price=>price===null),'new request starts without an inherited inventory');assert.equal(model(true).prices[3],40000,'new request rebuilds only the current result generation');
 const inherited=pricedHotel('inherited',day(4),30000),sparse=new Array(1);Object.setPrototypeOf(sparse,Object.assign(Object.create(Array.prototype),{0:inherited}));owner.scans=0;owner.resultCalendarSnapshot(owner.resultCalendar,{hotels:sparse,observations:[]});assert.equal(model().prices[4],30000);assert.equal(owner.scans,1,'remote inventory keeps sparse/inherited source membership');
 console.log(`PASS result-calendar inventories: observations-first visits 4200->${observationsFirst.visits}; calendar-first 4300->${calendarFirst.visits}; 8/8 progressive maps, base-generation/reset isolation, exact remote replacement, sparse/inherited and raw identity/order; supplier/lead HTTP 0`);
}

// Batch facet counts are compared with independent scalar existence counts.
function facetCountRecords(candidate,checkReference=true){
 const hs=fixture(),ctx=make(candidate,hs),before=JSON.stringify(hs),rows=[];
 ctx.mealNames.alias=7;ctx.mealNames.invalid='7';
 vm.runInContext(matchingCountSection(candidate)+'\n'+facetSection(candidate)+'\nglobalThis.facetCounts=countFacetOptions;',ctx);
 const values={operators:['A','B','missing'],meals:['AI','BB','alias','missing'],flight:['regular','charter','unknown'],resorts:['Кемер','Анталья','missing'],stars:[2,3,4,5,9]};
 for(const filters of variants)for(const live of [false,true])for(const selectedDate of [null,day(2)])for(const onlyFavorites of [false,true]){
  ctx.data.live=live;const model={filters:{...defaultFilters(),...filters},selectedDate,onlyFavorites};
  for(const [group,options]of Object.entries(values)){
   const selectedInventory={count:null},actual=ctx.facetCounts(model,group,options,selectedInventory);
   const expected=options.map(value=>hs.filter(h=>ctx.hotelOffers(h,{...model,filters:{...model.filters,[group]:[value]},firstOnly:true}).length).length);
   const selectedExpected=hs.filter(h=>ctx.hotelOffers(h,{...model,firstOnly:true}).length).length;
   if(checkReference)assert.equal(selectedInventory.count,selectedExpected,'selected facet inventory: '+group);
   const counts=options.map(value=>actual.get(value));if(checkReference)assert.deepEqual(counts,expected,'scalar facet counts: '+group);rows.push(counts);
  }
 }
 assert.equal(JSON.stringify(hs),before,'facet counting preserves raw objects and offer order');
 const model={filters:defaultFilters(),selectedDate:null,onlyFavorites:false};
 assert.equal(ctx.facetCounts(model,'operators',[]).size,0,'empty options');
 const nil=make(candidate,[null,undefined]);vm.runInContext(facetSection(candidate)+'\nglobalThis.facetCounts=countFacetOptions;',nil);
 assert.equal(nil.facetCounts(model,'operators',['A']).get('A'),0,'nullable entries retain hotelOffers semantics');
 assert.equal(ctx.facetCounts(model,'operators',['A','A']).size,1,'duplicate options do not multiply counts');
 for(const amenities of [[],['pool'],['pool','missing']]){
  const amenityModel={...model,filters:{...model.filters,amenities}},options=['pool','missing'],selectedInventory={count:null},actual=ctx.facetCounts(amenityModel,'amenities',options,selectedInventory);
  const expected=options.map(value=>hs.filter(h=>ctx.hotelOffers(h,{...amenityModel,filters:{...amenityModel.filters,amenities:[...new Set([...amenities,value])]},firstOnly:true}).length).length);
  assert.deepEqual(options.map(value=>actual.get(value)),expected,'amenity AND selection keeps scalar counts');
  assert.equal(selectedInventory.count,hs.filter(h=>ctx.hotelOffers(h,{...amenityModel,firstOnly:true}).length).length,'amenity selected-model inventory');
 }
 ctx.data.live=true;assert.equal(ctx.facetCounts(model,'meals',['invalid']).get('invalid'),0,'numeric string is not a canonical meal identity');
 return rows;
}
{
 const rows=facetCountRecords(source),hash=crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
 assert.equal(hash,'2029aef32f0a35ffeac388a0db3df79d1e1ae2fb31a01cf436c1b80c91de2b52','original scalar facet-count sequences');
 const hotelGuard=source.includes('if(!hotelMatch(h,filters,s,model.onlyFavorites??state.onlyFavorites))return;')?'if(!hotelMatch(h,filters,s,model.onlyFavorites??state.onlyFavorites))return;':'if(!hotelMatch(h,filters,s,model.onlyFavorites??state.onlyFavorites))continue;';
 for(const [from,to]of [['remaining.delete(key);',''],['if(!matches(o))continue;',''],[hotelGuard,'']]){
  assert(source.includes(from),'actual facet mutation boundary');
  assert.notDeepEqual(facetCountRecords(source.replace(from,to),false),rows,'facet predicate/deduplication mutation detected');
 }
 // Reuse the same hotel and model after updates: this pass has no persistent cache.
 const h=fixture()[1],ctx=make(source,[h]),model={filters:defaultFilters(),selectedDate:null,onlyFavorites:false};
 vm.runInContext(facetSection(source)+'\nglobalThis.facetCounts=countFacetOptions;',ctx);
 const options=['new','A','B'],read=()=>options.map(value=>ctx.facetCounts(model,'operators',options).get(value));
 assert.deepEqual(read(),[0,1,1]);h.offers.push({...h.offers[2],operator:'new'});
 assert.deepEqual(read(),[1,1,1],'new response contributions are counted');
 model.filters.min=Infinity;assert.deepEqual(read(),[0,1,0],'filter edits are recalculated');
 model.filters.min=0;ctx.state.search.origin='другое';assert.deepEqual(read(),[0,0,0],'new search scope is recalculated');
 // Deterministic work budget; this is not whole-page or production timing.
 const hs=Array.from({length:100},(_,i)=>{const h=fixture()[1];return {...h,id:i+1,offers:Array.from({length:1000},(_,j)=>({...h.offers[2],key:i+':'+j,operator:'OP'+(j%40),total:100000+j}))};});
 const work=make(source,hs),values=Array.from({length:40},(_,i)=>'OP'+i),scope={filters:defaultFilters(),selectedDate:null,onlyFavorites:false};
 vm.runInContext(matchingCountSection(source)+'\n'+facetSection(source)+'\nglobalThis.matchingCount=countMatchingHotels;globalThis.facetCounts=countFacetOptions;globalThis.ageCalls=0;const ageKey=touristAgesKey;touristAgesKey=(...args)=>{ageCalls++;return ageKey(...args)};',work);
 const original=values.map(value=>hs.filter(h=>work.hotelOffers(h,{...scope,filters:{...scope.filters,operators:[value]},firstOnly:true}).length).length),before=work.ageCalls;
 work.ageCalls=0;for(let i=0;i<12;i++)assert.equal(work.matchingCount(scope),100);const redundant=work.ageCalls;
 work.ageCalls=0;const selectedInventory={count:null},batched=work.facetCounts(scope,'operators',values,selectedInventory),after=work.ageCalls;
 assert.deepEqual(values.map(value=>batched.get(value)),original);assert.equal(before,86000);assert.equal(after,4001);
 assert.equal(selectedInventory.count,100,'batched inventory exposes the exact selected-model count');assert.equal(redundant,1212,'twelve redundant scalar counts canonicalize party ages once per pass and match');
 work.ageCalls=0;const missing=work.facetCounts(scope,'operators',[...values,'missing']);assert.equal(missing.get('missing'),0);assert.equal(work.ageCalls,4001,'already-counted identities do not repeat predicate work');
 vm.runInContext('const originalFacetPredicate=hotelOfferPredicate;hotelOfferPredicate=function(...args){globalThis.facetPredicateCalls++;return originalFacetPredicate(...args)};',work);work.facetPredicateCalls=0;
 for(const [group,options]of Object.entries({meals:['AI','BB'],operators:['A','B'],flight:['regular','charter']}))work.facetCounts(scope,group,options);
 assert.equal(work.facetPredicateCalls,3,'one invariant offer predicate per non-hotel facet pass');

 // Amenity options share one hotel/offer traversal while retaining the exact
 // selected-amenity AND contract and native offer existence behavior.
 const amenityValues=Array.from({length:20},(_,i)=>'amenity:'+i),amenityHotels=Array.from({length:100},(_,i)=>{const h=fixture()[1],base=h.offers[2];return {...h,id:i+1,amenities:amenityValues.map(key=>({key})),offers:Array.from({length:100},(_,j)=>({...base,key:i+':'+j}))};});
 const amenities=make(source,amenityHotels),amenityScope={filters:{...defaultFilters(),amenities:amenityValues.slice(0,2)},selectedDate:null,onlyFavorites:false};
 vm.runInContext(matchingCountSection(source)+'\n'+facetSection(source)+'\nglobalThis.matchingCount=countMatchingHotels;globalThis.facetCounts=countFacetOptions;globalThis.hotelVisits=0;globalThis.offerChecks=0;globalThis.ageCalls=0;const baseHotelMatch=hotelMatch;hotelMatch=(...args)=>{hotelVisits++;return baseHotelMatch(...args)};const basePredicate=hotelOfferPredicate;hotelOfferPredicate=(...args)=>{const predicate=basePredicate(...args);return offer=>{offerChecks++;return predicate(offer)}};const ageKey=touristAgesKey;touristAgesKey=(...args)=>{ageCalls++;return ageKey(...args)};',amenities);
 const reference=amenityValues.map(value=>amenities.matchingCount({...amenityScope,filters:{...amenityScope.filters,amenities:[...new Set([...amenityScope.filters.amenities,value])]}})),scalarWork={hotelVisits:amenities.hotelVisits,offerChecks:amenities.offerChecks,ageCalls:amenities.ageCalls};
 amenities.hotelVisits=0;amenities.offerChecks=0;amenities.ageCalls=0;const amenitySelection={count:null},inventory=amenities.facetCounts(amenityScope,'amenities',amenityValues,amenitySelection),inventoryWork={hotelVisits:amenities.hotelVisits,offerChecks:amenities.offerChecks,ageCalls:amenities.ageCalls};
 assert.deepEqual(amenityValues.map(value=>inventory.get(value)),reference,'batched amenity counts match independent scalar membership');assert.equal(amenitySelection.count,100,'selected amenities expose exact selected-model count');
 assert.deepEqual(scalarWork,{hotelVisits:2000,offerChecks:2000,ageCalls:2020});assert.deepEqual(inventoryWork,{hotelVisits:100,offerChecks:100,ageCalls:101});
 const unusual=fixture()[1],inherited={key:'inherited'},sparse=new Array(2),prototype=Object.create(Array.prototype);prototype[1]=inherited;Object.setPrototypeOf(sparse,prototype);unusual.amenities=sparse;const odd=make(source,[unusual]);vm.runInContext(facetSection(source)+'\nglobalThis.facetCounts=countFacetOptions;',odd);assert.equal(odd.facetCounts({...amenityScope,filters:{...amenityScope.filters,amenities:[]}},'amenities',['inherited']).get('inherited'),1,'inherited amenity membership retained');
 const appended={key:'appended'},growing=[{key:'first'}];let pushed=false;Object.defineProperty(growing[0],'key',{get(){if(!pushed){pushed=true;growing.push(appended)}return 'first'}});unusual.amenities=growing;assert.equal(odd.facetCounts({...amenityScope,filters:{...amenityScope.filters,amenities:[]}},'amenities',['appended']).get('appended'),0,'amenity scan captures initial array length');assert.equal(odd.facetCounts({...amenityScope,filters:{...amenityScope.filters,amenities:[]}},'amenities',['appended']).get('appended'),1,'next amenity pass observes appended rows');

 // Filter rendering asks for several independent facet inventories at once.
 // Feed the exact existing plans through one source traversal and compare every
 // group with the standalone owner before accepting the operation reduction.
 const groupedRows=Array.from({length:1000},(_,i)=>{const h=fixture()[i%12];return {...h,id:i+1,offers:h.offers.map(o=>({...o,key:i+':'+o.key}))};}),groupedModel={filters:{...defaultFilters(),stars:[3],meals:['AI'],resorts:['Кемер'],operators:['A'],amenities:['pool']},selectedDate:null,onlyFavorites:false};
 let sourceReads=0;const observedRows=new Proxy(groupedRows,{get(target,key,receiver){if(typeof key==='string'&&/^\d+$/.test(key))sourceReads++;return Reflect.get(target,key,receiver);}}),grouped=make(source,observedRows);
 vm.runInContext(matchingCountSection(source)+'\n'+facetSection(source)+'\nglobalThis.facetCounts=countFacetOptions;globalThis.facetGroups=countFacetOptionGroups;globalThis.places=hotelPlaces;',grouped);
 const requests=new Map([['stars',[2,3,4,5]],['meals',['AI','BB']],['resorts',['Кемер','Анталья']],['operators',['A','B']],['amenities',['pool','missing']]]),standalone=new Map();let standaloneSelected={count:null};
 sourceReads=0;for(const [group,options] of requests){const selection=standaloneSelected.count===null?standaloneSelected:null;standalone.set(group,grouped.facetCounts(groupedModel,group,options,selection));}const standaloneReads=sourceReads;
 sourceReads=0;const groupedSelected={count:null},combined=grouped.facetGroups(groupedModel,requests,groupedSelected),combinedReads=sourceReads;
 for(const [group,options] of requests)assert.deepEqual(options.map(value=>combined.get(group).get(value)),options.map(value=>standalone.get(group).get(value)),'multi-facet parity: '+group);
 assert.equal(groupedSelected.count,standaloneSelected.count,'multi-facet selected-model count parity');assert.deepEqual([standaloneReads,combinedReads],[5000,1000],'five complete source traversals become one');
 const discover=(h,add)=>{if(!h||h.country!==grouped.state.search.country)return;if(Number.isInteger(h.stars)&&h.stars>=1&&h.stars<=5)add('stars',h.stars);for(const resort of grouped.places(h))add('resorts',resort);for(const fact of h.amenities||[])if(fact?.filterable!==false)add('amenities',fact.key);};
 const discoveredGroups=()=>new Map([['stars',[...groupedModel.filters.stars]],['meals',['AI','BB']],['resorts',[...groupedModel.filters.resorts]],['operators',['A','B']],['amenities',[...groupedModel.filters.amenities]]]);
 sourceReads=0;const legacyGroups=discoveredGroups();for(const h of observedRows)discover(h,(group,value)=>{const values=legacyGroups.get(group);if(!values.includes(value))values.push(value);});grouped.facetGroups(groupedModel,legacyGroups);const separateDiscoveryReads=sourceReads;
 sourceReads=0;const dynamicSelected={count:null},dynamic=grouped.facetGroups(groupedModel,discoveredGroups(),dynamicSelected,discover),dynamicReads=sourceReads;
 for(const [group,counts] of dynamic){const options=[...counts.keys()],reference=grouped.facetCounts(groupedModel,group,options);assert.deepEqual(options.map(value=>counts.get(value)),options.map(value=>reference.get(value)),'dynamic discovery/count parity: '+group);}
 assert.equal(dynamicSelected.count,standaloneSelected.count,'dynamic discovery preserves selected-model count');assert.deepEqual([separateDiscoveryReads,dynamicReads],[2000,1000],'presentation discovery and grouped counts share one source traversal');
 const roomGroups=new Map([['stars',[2,3,4,5]],['resorts',['Кемер','Анталья']]]);
 for(const stars of [[],[3]])for(const resorts of [[],['Кемер']]){
  const scope={...groupedModel,filters:{...groupedModel.filters,stars,resorts,meals:['AI'],max:130000}};
  grouped.scans=0;
  const selectedTogether={count:null},both=grouped.facetGroups(scope,roomGroups,selectedTogether);
  assert.equal(grouped.scans,stars.length||resorts.length?2000:1000,'share eligibility only when neither facet narrows the search');
  const selectedSeparately={count:null};
  for(const [group,options] of roomGroups){
   const counts=grouped.facetCounts(scope,group,options,group==='stars'?selectedSeparately:null);
   assert.deepEqual([...both.get(group)],[...counts],'shared eligibility preserves independent '+group+' counts with meal and budget');
  }
  assert.equal(selectedTogether.count,selectedSeparately.count,'draft preview keeps the selected hotel count');
 }
 const beforeGrouped=JSON.stringify(groupedRows),freshModel={...groupedModel,filters:defaultFilters()};groupedRows[0].offers.push({...groupedRows[0].offers[2],key:'fresh',operator:'NEW'});requests.set('operators',['A','B','NEW']);assert.equal(grouped.facetGroups(freshModel,requests).get('operators').get('NEW'),1,'later refresh observes newly appended offer');assert.notEqual(JSON.stringify(groupedRows),beforeGrouped,'fixture mutation is external to the inventory');
 const inheritedHotel={...fixture()[1],id:9999},sparseHotels=new Array(2),hotelPrototype=Object.create(Array.prototype);hotelPrototype[1]=inheritedHotel;Object.setPrototypeOf(sparseHotels,hotelPrototype);const sparseContext=make(source,sparseHotels);vm.runInContext(facetSection(source)+'\nglobalThis.facetCounts=countFacetOptions;globalThis.facetGroups=countFacetOptionGroups;',sparseContext);const sparseRequests=new Map([['operators',['A']],['stars',[inheritedHotel.stars]]]);for(const [group,options] of sparseRequests)assert.deepEqual(options.map(value=>sparseContext.facetGroups(groupedModel,sparseRequests).get(group).get(value)),options.map(value=>sparseContext.facetCounts(groupedModel,group,options).get(value)),'sparse/inherited source parity: '+group);
 console.log(`PASS facet count inventory: 2160 scalar comparisons; digest ${hash}; incremental/filter/scope/alias/deduplication/selected-count guards; operator ages ${before}->${after}, redundant selected-count ${redundant}->0; amenity visits ${scalarWork.hotelVisits}->${inventoryWork.hotelVisits}, offer checks ${scalarWork.offerChecks}->${inventoryWork.offerChecks}, age canonicalizations ${scalarWork.ageCalls}->${inventoryWork.ageCalls}; predicate constructions 300->${work.facetPredicateCalls}; supplier/lead HTTP 0`);
 console.log(`WORK multi-facet source visits ${standaloneReads}->${combinedReads}; five group counts and selected-model parity retained; no cross-refresh cache`);
 console.log(`WORK shared presentation/count source visits ${separateDiscoveryReads}->${dynamicReads}; dynamic star/resort/amenity options and exact counts retained`);
}
