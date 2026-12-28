// Ordered cold-list inventory and same-render work, without supplier/lead/DOM I/O.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'../v2/visual-search');
const source=fs.readFileSync(path.join(root,'offer-list-v1.js'),'utf8');
const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
const priceOwner=app.match(/^function isAnexMinimum.*\nfunction listingPriceText.*$/m)[0];
const listingPriceText=vm.runInNewContext(priceOwner+'\nlistingPriceText',{money:String});
const keySource=app.match(/const offerGroupKey=[^;]+;/)?.[0];
const noteSource=app.match(/const sharedOfferNote=[\s\S]*?};/)?.[0];
assert(keySource&&noteSource,'use the actual unchanged application collaborators');
const infantSource=app.match(/^const unknownInfantCharge=[^\n]+/m)[0];
const helpers=vm.runInNewContext(keySource+noteSource+infantSource+'({offerGroupKey,sharedOfferNote,unknownInfantCharge})',{offerMetaNote:o=>o.note});
const key=helpers.offerGroupKey;
function referenceInventory(hotels,hotelOffers,offerView,offerGroupKey){
 const h=hotels.find(h=>h.id===offerView.id),all=hotelOffers(h);
 const filtered=all.filter(o=>(!offerView.departure||o.day===offerView.departure)&&(!offerView.flight||o.flight===offerView.flight)&&(!offerView.room||o.room===offerView.room)&&(!offerView.meal||o.meal===offerView.meal));
 const sorted=[...filtered].sort((a,b)=>offerView.sort==='date'?a.day.localeCompare(b.day)||a.total-b.total:a.total-b.total||a.day.localeCompare(b.day));
 const groups=[...new Set(sorted.map(offerGroupKey))].map(key=>({key,offers:sorted.filter(o=>offerGroupKey(o)===key)}));
 return {h,all,filtered,groups};
}
function referenceScope(offers){
 let comparisons=0;
 const nights=[...new Set(offers.map(o=>String(o.nights)))],days=[...new Set(offers.map(o=>o.day))];
 const compare=(a,b)=>{comparisons++;return a.day.localeCompare(b.day);};
 const value=nights.join(' / ')+' · '+(days.length===1?offers[0].day:'Вылеты '+[...offers].sort(compare)[0].day+'/'+[...offers].sort(compare).at(-1).day);
 return {value,comparisons};
}
function groupScope(code,offers){
 const start=code.indexOf('function offerGroupScope('),end=code.indexOf('function renderOfferList(',start);
 assert(start>=0&&end>start,'group scope owner boundary');
 const work={comparisons:0},ctx={Set,String,work,nightsText:String,dateText:String,rangeText:(a,b)=>a+'/'+b,compare:(a,b)=>{work.comparisons++;return String(a).localeCompare(String(b));}};
 const measuredOwner=code.slice(start,end).replaceAll('day.localeCompare(','compare(day,');
 vm.createContext(ctx);vm.runInContext(measuredOwner+'globalThis.scopeOwner=offerGroupScope;',ctx);
 return {value:ctx.scopeOwner(offers),comparisons:work.comparisons};
}
const refinementFields=['departure','flight','room','meal'];
const refinementValue=(offer,field)=>field==='departure'?offer.day:offer[field];
function referenceRefinementCounts(all,view,options){
 const work={visits:0,predicates:0},counts={};
 for(const field of refinementFields){
  counts[field]=new Map(options[field].map(value=>[value,all.filter(offer=>{work.visits++;return refinementFields.every(current=>{work.predicates++;const selected=current===field?value:view[current];return !selected||refinementValue(offer,current)===selected;});}).length]));
 }
 return {counts,work};
}
function refinementInventory(code,all,view={departure:'',flight:'',room:'',meal:''},measure=false){
 const start=code.indexOf('function offerRefinementInventory('),end=code.indexOf('function offerGroupScope(',start);
 assert(start>=0&&end>start,'refinement value inventory owner boundary');
 const work={visits:0,predicates:0},ctx={Map,Set,offerRefinementFields:refinementFields,offerView:view,work};
 const owner=measure?code.slice(start,end)
  .replace('  const offer=all[i],values=','  work.visits++;const offer=all[i],values=')
  .replace('   const selected=offerView[offerRefinementFields[index]];','   work.predicates++;const selected=offerView[offerRefinementFields[index]];'):code.slice(start,end);
 vm.createContext(ctx);vm.runInContext(owner+'globalThis.inventoryOwner=offerRefinementInventory;',ctx);
 return {inventory:ctx.inventoryOwner(all),work};
}
function referenceRefinementValues(all,repeats=1){
 let inventory;
 for(let pass=0;pass<repeats;pass++)inventory=new Map(refinementFields.map(field=>{const values=[...new Set(all.map(offer=>refinementValue(offer,field)))];return [field,{values,hasChoice:values.length>1}];}));
 return inventory;
}
function referenceRefinementInventory(all,view){
 const inventory=referenceRefinementValues(all),options=Object.fromEntries(refinementFields.map(field=>{const values=['',...inventory.get(field).values];if(view[field]&&!values.includes(view[field]))values.push(view[field]);return [field,values];}));
 const counts=referenceRefinementCounts(all,view,options).counts;
 for(const field of refinementFields)inventory.get(field).counts=counts[field];
 return inventory;
}
function sameRefinementInventory(actual,expected){for(const field of refinementFields){assert.deepEqual([...actual.get(field).values],[...expected.get(field).values],field+' ordered values');assert.equal(actual.get(field).hasChoice,expected.get(field).hasChoice,field+' visibility');}}
function sameCounts(actual,expected){for(const field of refinementFields)assert.deepEqual([...actual.get(field).counts],[...expected[field]],field+' option counts');}
function inventory(code,rows,view){
 const start=code.indexOf('function offerListInventory('),end=code.indexOf('function renderOfferList(',start);
 assert(start>=0&&end>start);
 let keyCalls=0;const h={id:1,rows},ctx={hotels:[h],hotelOffers:hotel=>hotel?.rows||[],offerView:view,offerGroupKey:o=>{keyCalls++;return key(o);}};
 vm.createContext(ctx);vm.runInContext(code.slice(start,end),ctx);
 return {value:ctx.offerListInventory(),keyCalls,h};
}
function sameReferences(actual,expected){
 assert.strictEqual(actual.h,expected.h);assert.strictEqual(actual.all,expected.all);
 assert.equal(actual.filtered.length,expected.filtered.length);
 actual.filtered.forEach((o,i)=>assert.strictEqual(o,expected.filtered[i]));
 assert.equal(actual.groups.length,expected.groups.length);
 actual.groups.forEach((g,i)=>{assert.equal(g.key,expected.groups[i].key);assert.equal(g.offers.length,expected.groups[i].offers.length);g.offers.forEach((o,j)=>assert.strictEqual(o,expected.groups[i].offers[j]));});
}
const baseView=()=>({id:1,sort:'price',departure:'',flight:'',room:'',meal:'',open:[],limits:{}});
const offer=(i,group=i%50)=>Object.freeze({key:'offer-'+i,variant:i,room:group===0?'__proto__':group===1?'Номер <&"':'room-'+group,meal:group%2?'AI':'BB',day:'2026-10-'+(10+i%3),returnDay:'2026-10-'+(17+i%3),total:100000+i%11,nights:7,flight:i%2?'charter':'regular',operator:'fixture',placement:'2',note:'same',raw:Object.freeze({id:i})});
const rows=Object.freeze(Array.from({length:1000},(_,i)=>offer(i)));
let cases=0;
for(const sort of ['date','price'])for(const departure of ['','2026-10-11','missing'])for(const flight of ['','charter'])for(const room of ['','room-3'])for(const meal of ['','AI']){
 const view={...baseView(),sort,departure,flight,room,meal};
 const actual=inventory(source,rows,view),expected=referenceInventory([actual.h],h=>h.rows,view,key);
 sameReferences(actual.value,expected);assert.equal(actual.keyCalls,expected.filtered.length,'exactly one key per retained offer');cases++;
}
const sparse=[];sparse.length=9;sparse[2]=offer(2);sparse[6]=sparse[2];
const proto=Object.create(Array.prototype);proto[4]=offer(4);Object.setPrototypeOf(sparse,proto);Object.freeze(sparse);
for(const special of [Object.freeze([]),Object.freeze([offer(0)]),sparse,Object.freeze([offer(1),offer(0),offer(1)]),Object.freeze([{...offer(0),room:'a|b',meal:'c'},{...offer(1),room:'a',meal:'b|c'}])]){
 for(const sort of ['price','date']){
  const view={...baseView(),sort},actual=inventory(source,special,view);
  sameReferences(actual.value,referenceInventory([actual.h],h=>h.rows,view,key));cases++;
 }
}
const measured=inventory(source,rows,baseView());let beforeCalls=0;
referenceInventory([measured.h],h=>h.rows,baseView(),o=>{beforeCalls++;return key(o);});
assert.equal(beforeCalls,51000);assert.equal(measured.keyCalls,1000);
// Native sparse/inherited/initial-length filtering remains a list contract.
// The comparison-only ungrouped path and its discarded-work oracle are retired.
let sparseCases=0,seed=78231;
const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
for(let round=0;round<500;round++){
 const all=[];all.length=round%121;
 for(let i=0;i<all.length;i++)if(random()>.21)all[i]=offer(round*127+i,(round+i)%50);
 if(round%7===0&&all.length>3){const proto=Object.create(Array.prototype);proto[1]=offer(round*127+999,49);Object.setPrototypeOf(all,proto);}
 const view={...baseView(),departure:round%3?'missing':'',flight:round%4?'':'charter',room:round%5?'':'room-3',meal:round%6?'':'AI'};
 const actual=inventory(source,all,view);sameReferences(actual.value,referenceInventory([actual.h],h=>h.rows,view,key));assert.equal(actual.keyCalls,actual.value.filtered.length);sparseCases++;
}
{
 const first=offer(10001),appended=offer(10002),all=[];Object.defineProperty(all,0,{configurable:true,get(){all.push(appended);return first;}});all.length=1;
 const view=baseView(),actual=inventory(source,all,view);
 assert.equal(all.length,2,'fixture appends during native filter');assert.equal(actual.value.filtered.length,1,'native initial length is retained');assert.strictEqual(actual.value.filtered[0],first);assert.strictEqual(actual.value.groups[0].offers[0],first);assert.equal(actual.keyCalls,1);sparseCases++;
}
const keyedSort=" const keyed=filtered.length<2?filtered.map(offer=>({offer})):filtered.map((offer,index)=>({offer,index,total:offer.total,day:offer.day}));\n keyed.sort((a,b)=>offerView.sort==='date'?a.day.localeCompare(b.day)||a.total-b.total||a.index-b.index:a.total-b.total||a.day.localeCompare(b.day)||a.index-b.index);\n const sorted=keyed.map(item=>item.offer);";
const legacySort=source.replace(keyedSort," const sorted=[...filtered].sort((a,b)=>offerView.sort==='date'?a.day.localeCompare(b.day)||a.total-b.total:a.total-b.total||a.day.localeCompare(b.day));");assert.notEqual(legacySort,source,'cached sort-key owner boundary');
function measuredSort(code,sort){
 let seed=78231,totalReads=0,dayReads=0;const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
 const all=Array.from({length:1000},(_,id)=>{const total=Math.floor(random()*100000),day='2026-10-'+String(1+id%20).padStart(2,'0');return {id,key:'sort-'+id,variant:id,room:'same',meal:'AI',flight:'regular',get total(){totalReads++;return total},get day(){dayReads++;return day}};});
 const value=inventory(code,all,{...baseView(),sort}).value;return {totalReads,dayReads,order:Array.from(value.groups[0].offers,offer=>offer.id)};
}
const sortReads={};
for(const sort of ['price','date']){
 const before=measuredSort(legacySort,sort),after=measuredSort(source,sort);assert.deepEqual(after.order,before.order,sort+' cached keys retain exact stable raw order');assert.equal(after.totalReads,1000);assert.equal(after.dayReads,1000);assert(before.totalReads+before.dayReads>(after.totalReads+after.dayReads)*4);sortReads[sort]={before:[before.totalReads,before.dayReads],after:[after.totalReads,after.dayReads]};
}
{
 let reads=0;const single={id:1,key:'single',variant:1,room:'same',meal:'AI',flight:'regular',get total(){reads++;return 1},get day(){reads++;return '2026-10-01'}};inventory(source,[single],baseView());assert.equal(reads,0,'zero/one-row native sort still reads no sort keys');
}
const dayCases=[
 ['2026-10-12'],
 ['2026-10-12','2026-10-11'],
 ['2026-10-12','2026-10-11','2026-10-12'],
 ['2026-10-10','2026-10-12','2026-10-11'],
 ['é','e\u0301','é'],
 ['e\u0301','é','e\u0301'],
 ['Я','я','Я'],
 ['2026-10-12','2026-10-10','2026-10-12','2026-10-11'],
 ['b','a','c','a','b']
],nightCases=[[7],[7,8],[8,7,8],[7,10,14],[7,7,8,10,8]];
let scopeCases=0;
for(const days of dayCases)for(const nights of nightCases)for(let rotation=0;rotation<3;rotation++){
 const length=Math.max(days.length,nights.length),offers=Array.from({length},(_,i)=>({day:days[(i+rotation)%days.length],nights:nights[(i+rotation)%nights.length]}));
 assert.deepEqual(groupScope(source,offers).value,referenceScope(offers).value,'scope keeps native stable date range and nights order');scopeCases++;
}
const measuredScope=Array.from({length:1000},(_,i)=>({day:'2026-'+String((i*37)%997).padStart(3,'0'),nights:7+i%4}));
const previousScope=referenceScope(measuredScope),currentScope=groupScope(source,measuredScope);
assert.equal(currentScope.value,previousScope.value);assert(previousScope.comparisons>currentScope.comparisons*4,'single pass removes full date sorts');
assert.equal(groupScope(source,Array.from({length:1000},()=>({day:'same',nights:7}))).comparisons,0,'all-one-day scope performs no locale comparisons');
assert.throws(()=>{const mutated=source.replace('else if(day.localeCompare(latest)>=0)','else if(day.localeCompare(latest)>0)');for(const days of [['é','e\u0301'],['e\u0301','é']]){const offers=days.map((day,i)=>({day,nights:7+i}));assert.equal(groupScope(mutated,offers).value,referenceScope(offers).value);}},'stable equivalent last-date mutation detected');
const refinementRows=Array.from({length:1000},(_,i)=>({day:'2026-10-'+String(1+i%20).padStart(2,'0'),flight:i%2?'charter':'regular',room:'room-'+i%25,meal:['RO','BB','HB','FB','AI'][i%5]}));
const refinementOptions=Object.fromEntries(refinementFields.map(field=>[field,['',...new Set(refinementRows.map(offer=>refinementValue(offer,field)))]]));
let refinementCases=0;
for(let i=0;i<500;i++){
 const all=refinementRows.slice(0,1+i*37%120),view={...baseView(),departure:i%3?refinementRows[i%all.length].day:'',flight:i%4?refinementRows[i*3%all.length].flight:'',room:i%5?refinementRows[i*7%all.length].room:'',meal:i%6?refinementRows[i*11%all.length].meal:''};
 if(i%17===0)view.room='absent';
 const options=Object.fromEntries(refinementFields.map(field=>{const values=['',...new Set(all.map(offer=>refinementValue(offer,field)))];if(view[field]&&!values.includes(view[field]))values.push(view[field]);return [field,values];}));
 sameCounts(refinementInventory(source,all,view).inventory,referenceRefinementCounts(all,view,options).counts);refinementCases++;
}
const refinementSparse=[];refinementSparse.length=9;refinementSparse[2]=refinementRows[2];refinementSparse[6]=refinementRows[6];
const refinementProto=Object.create(Array.prototype);refinementProto[4]=refinementRows[4];Object.setPrototypeOf(refinementSparse,refinementProto);
const sparseRefinements=refinementInventory(source,refinementSparse,baseView()).inventory,sparseRefinementOptions=Object.fromEntries(refinementFields.map(field=>[field,['',...sparseRefinements.get(field).values]]));
const sparseReferenceCounts=referenceRefinementCounts(refinementSparse,baseView(),sparseRefinementOptions).counts;for(const field of refinementFields)sparseReferenceCounts[field].set(undefined,0);
sameCounts(sparseRefinements,sparseReferenceCounts);refinementCases++;
const previousRefinements=referenceRefinementCounts(refinementRows,{...baseView(),departure:refinementRows[2].day,flight:'regular',room:'room-7',meal:'AI'},refinementOptions);
const refinementView={...baseView(),departure:refinementRows[2].day,flight:'regular',room:'room-7',meal:'AI'},currentRefinements=refinementInventory(source,refinementRows,refinementView,true);
sameCounts(currentRefinements.inventory,previousRefinements.counts);assert.equal(previousRefinements.work.visits,56000);assert.equal(currentRefinements.work.visits,1000);assert.equal(previousRefinements.work.predicates,62670);assert.equal(currentRefinements.work.predicates,4000);
for(const values of [refinementRows.slice(0,120),refinementSparse,[]])sameRefinementInventory(refinementInventory(source,values,baseView()).inventory,referenceRefinementInventory(values,baseView()));
let refinementValueReads=0;
const trackedRefinementRows=Array.from({length:1000},(_,i)=>{const day='2026-10-'+String(1+i%20).padStart(2,'0'),flight=i%2?'charter':'regular',room='room-'+i%25,meal=['RO','BB','HB','FB','AI'][i%5];return {get day(){refinementValueReads++;return day},get flight(){refinementValueReads++;return flight},get room(){refinementValueReads++;return room},get meal(){refinementValueReads++;return meal}};});
referenceRefinementValues(trackedRefinementRows,3);const firstRenderValueReads=refinementValueReads;refinementValueReads=0;
referenceRefinementValues(trackedRefinementRows,2);const repeatedRenderValueReads=refinementValueReads;refinementValueReads=0;
const trackedCurrent=refinementInventory(source,trackedRefinementRows,refinementView);sameRefinementInventory(trackedCurrent.inventory,referenceRefinementInventory(refinementRows,refinementView));const currentValueReads=refinementValueReads;
assert.equal(firstRenderValueReads,12000);assert.equal(repeatedRenderValueReads,8000);assert.equal(currentValueReads,4000);
assert(source.includes('<select id="offer-departure"><option value="">Все даты</option></select>'),'mount defers refinement enumeration to the render owner');
// Render both actual owner variants against the same deterministic DOM boundary.
// The reference restores the old repeated note, heading and refinement inventory work.
// Keep the retired predicate explicitly: the predecessor must not borrow new counts.
const referenceRefinementPredicate="function matchesOfferRefinements(o,view=offerView){return offerRefinementFields.every(field=>!view[field]||(field==='departure'?o.day:o[field])===view[field]);}\n";
const recoveryCount="currentRefinementInventory.get(field).counts.get('')";
assert(source.includes(recoveryCount),'recovery reads the same-render refinement inventory');
const legacyRecoveryRenderer=source
 .replace('function offerRefinementRecovery(all){',referenceRefinementPredicate+'function offerRefinementRecovery(all){')
 .replace(recoveryCount,"all.filter(o=>matchesOfferRefinements(o,{...offerView,[field]:''})).length");
const hoisted=" const commonNote=reuseRows?currentCommonNote:groups.length?sharedOfferNote(all):'';\n";
assert(source.includes(hoisted));
const legacyNotes=legacyRecoveryRenderer.replace(hoisted," const commonNote=reuseRows?currentCommonNote:'';\n")
 .replace('entry=offerRowEntry(o,commonNote);','entry=offerRowEntry(o,currentCommonNote=sharedOfferNote(all));');
const legacyCounts=legacyNotes
 .replace('  const counts=currentRefinementInventory.get(field).counts;\n','')
 .replace('   option.textContent=`${option.dataset.baseLabel} · ${offerCountText(counts.get(option.value)||0)}`;','   const count=all.filter(o=>matchesOfferRefinements(o,{...offerView,[field]:option.value})).length;\n   option.textContent=`${option.dataset.baseLabel} · ${offerCountText(count)}`;')
 .replace('   option.textContent=comparing?option.dataset.baseLabel:`${option.dataset.baseLabel} · ${offerCountText(counts.get(option.value))}`;','   const count=all.filter(o=>matchesOfferRefinements(o,{...offerView,[field]:option.value})).length;\n   option.textContent=comparing?option.dataset.baseLabel:`${option.dataset.baseLabel} · ${offerCountText(count)}`;');
const legacyRenderer=legacyCounts.replace('${offerGroupScope(offers)}</small>','${[...new Set(offers.map(o=>nightsText(o.nights)))].join(\' / \')} · ${[...new Set(offers.map(o=>o.day))].length===1?dateText(first.day):\'Вылеты \'+rangeText([...offers].sort((a,b)=>a.day.localeCompare(b.day))[0].day,[...offers].sort((a,b)=>a.day.localeCompare(b.day)).at(-1).day)}</small>');
const legacyValueRenderer=source
 .replace('  const hasChoice=currentRefinementInventory.get(field).hasChoice;','  const hasChoice=new Set(all.map(o=>field===\'departure\'?o.day:o[field])).size>1;')
 .replace("  const select=$('#offer-'+field),values=[...currentRefinementInventory.get(field).values];","  const select=$('#offer-'+field),values=[...new Set(all.map(o=>field==='departure'?o.day:o[field]))];");
assert.notEqual(legacyValueRenderer,source,'refinement value inventory legacy boundary');
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const unesc=v=>v.replace(/&quot;|&#39;|&lt;|&gt;|&amp;/g,c=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"}[c]));
function render(code,all,view,shortlist=false,reset=false,mount=false,precomputed,collaborators={}){
 const dom=new Map(),events=[];let noteCalls=0,noteVisits=0,keyCalls=0,hotelCalls=0,rowMarkupCalls=0,appendCalls=0,currentRows=all,mounted=!mount;
 const node=name=>{if(name==='#offer-count'&&!mounted)return null;if(!dom.has(name)){
  let html='',heading=null;const classes=new Set(),style={},label={hidden:false},n={hidden:false,open:false,textContent:'',value:'',options:[{value:'',textContent:'Any',dataset:{}}],classList:{contains:c=>classes.has(c),toggle:(c,on)=>on?classes.add(c):classes.delete(c)},style:{setProperty:(k,v)=>{style[k]=v;}},closest:()=>label};
  if(name.startsWith('#group-')){const scope={hidden:false},minimum={hidden:false},arrowClasses=new Set(),arrow={classList:{toggle:(c,on)=>on?arrowClasses.add(c):arrowClasses.delete(c)}};heading={dataset:{value:name.slice(7)},matches:s=>s==='[data-action="offer-group"]',querySelector:s=>s==='.offer-group-scope'?scope:s==='.offer-group-min>strong'?minimum:s==='.rotate-arrow'?arrow:null,setAttribute:(key,value)=>{if(key==='aria-expanded')heading.expanded=value},focus:()=>{heading.focused=true},scope,minimum,arrowClasses,expanded:'false',focused:false};n.previousElementSibling=heading;}
  Object.defineProperty(n,'innerHTML',{get:()=>html,set:v=>{html=v;if(name==='#modal-body')mounted=true;if(name.startsWith('#offer-'))n.options=[...v.matchAll(/<option value="([^"]*)"[^>]*>(.*?)<\/option>/g)].map(m=>({value:unesc(m[1]),textContent:unesc(m[2]),dataset:{}}));}});
  n.snapshot=()=>({html,hidden:n.hidden,open:n.open,text:n.textContent,value:n.value,options:n.options,classes:[...classes],style,label,heading:heading&&{expanded:heading.expanded,focused:heading.focused,scopeHidden:heading.scope.hidden,minimumHidden:heading.minimum.hidden,arrowClasses:[...heading.arrowClasses]}});dom.set(name,n);
 }return dom.get(name);};
 const context={$:node,$$:()=>[],byId:id=>node('#'+id),hotels:[{id:1,resort:'Resort'}],hotelOffers:()=>{hotelCalls++;return currentRows;},offerGroupKey:o=>{keyCalls++;return key(o);},offerView:structuredClone(view),offerRefinementFields:['departure','flight','room','meal'],innerWidth:1440,optionalShortlistEnabled:shortlist,state:{search:{origin:'Москва',from:'2026-10-10',minNights:7}},mealNames:{},esc,
  paintGeneratedRoots:(container,entries)=>{container.innerHTML=entries.map(entry=>entry.markup).join('');},appendGeneratedRoots:(container,entries)=>{appendCalls++;container.innerHTML=container.innerHTML.replace(/<button class="text-button group-more"[\s\S]*?<\/button>$/,'')+entries.map(entry=>entry.markup).join('');return true;},
  retainedSelectionPrice:()=>null,
  sharedOfferNote:input=>{assert.strictEqual(input,currentRows,'shared note uses current all, not filtered/group rows');noteCalls++;noteVisits+=input.length;return helpers.sharedOfferNote(input);},offerMetaNote:o=>o.note,
  mealLabel:o=>o.meal,flightLabel:o=>o.flight,needsRefresh:()=>false,unknownInfantCharge:helpers.unknownInfantCharge,cardPriceNote:()=>'',dateText:String,nightsText:String,offerCountText:String,money:String,listingPriceText,rangeText:(a,b)=>a+'/'+b,durationText:()=>'',guestsText:()=>'',icon:()=>'',offerActionLabel:()=>{rowMarkupCalls++;return '';},offerSearchContext:()=>'',operatorBadge:String,selectionStepsHTML:()=>'',rememberUIRoute:()=>events.push('route'),renderComparisonFooter:()=>events.push('comparison'),setComparisonQuotes:values=>events.push(['quotes',values.map(o=>o.key)])};
 Object.assign(context,collaborators);
 const sandbox={window:{}};vm.createContext(sandbox);vm.runInContext(code,sandbox);
 const api=sandbox.window.AnyTourOfferList.create(context);api.renderOfferList(reset,precomputed);
 const snapshot=()=>JSON.parse(JSON.stringify({dom:[...dom].map(([k,n])=>[k,n.snapshot()]),events,view:context.offerView}));
 return {snapshot:snapshot(),noteCalls,noteVisits,keyCalls,hotelCalls,rowMarkupCalls,currentSnapshot:snapshot,
  more:groupKey=>{const shown=context.offerView.limits[groupKey]||4;context.offerView.limits[groupKey]=shown+8;assert(api.renderMoreGroup(groupKey,shown,{}));return snapshot();},
  paginate:(groupKey,count,incremental=true)=>{const before={hotelCalls,rowMarkupCalls},renderPage=shown=>incremental&&api.renderMoreGroup?api.renderMoreGroup(groupKey,shown,{}):api.renderOfferList(false);let shown=4;for(let limit=12;limit<count;limit+=8){context.offerView.limits[groupKey]=Math.min(count,limit);renderPage(shown);shown=limit;}if(count>4){context.offerView.limits[groupKey]=count;renderPage(shown);}return {hotelCalls:hotelCalls-before.hotelCalls,rowMarkupCalls:rowMarkupCalls-before.rowMarkupCalls};},
  toggle:(groupKey,incremental=true)=>{const before={hotelCalls,rowMarkupCalls,appendCalls};context.offerView.open=context.offerView.open.includes(groupKey)?context.offerView.open.filter(key=>key!==groupKey):[...context.offerView.open,groupKey];if(!incremental||api.renderOfferGroup?.(groupKey)!==true)api.renderOfferList(false);return {hotelCalls:hotelCalls-before.hotelCalls,rowMarkupCalls:rowMarkupCalls-before.rowMarkupCalls,appendCalls:appendCalls-before.appendCalls};},
  rerender:(nextRows,changes={})=>{currentRows=nextRows;Object.assign(context.offerView,changes);const previousCalls=hotelCalls;api.renderOfferList(false);return {snapshot:snapshot(),hotelCalls:hotelCalls-previousCalls};}};
}
// Shown in the same list on 6 February. Preserve the dates on each row if
// any later page or currently filtered room differs from the shared itinerary.
{
 const stay={day:'2027-02-06',returnDay:'2027-02-13',nights:7,search:{from:'2027-02-06',to:'2027-02-06',minNights:7,maxNights:7}};
 const rows=Array.from({length:6},(_,i)=>({...offer(i,2),...stay,room:'Garden or Pool View',total:106159+i}));
 const view=baseView(),read=items=>new Map(render(source,items,view,false,false,true).snapshot.dom);
 const expanded=rows.map((o,i)=>({...o,adults:2,ages:[],provider:'anex',raw:{anexKind:'concrete'},
  meal:'BB',room:i===5?'Junior Suite':'Deluxe',note:i===5?'other':'Цена из текущего поиска · требует подтверждения'}));
 const compare=read(expanded),firstPage=compare.get('#all-offers-list').html;
 assert.match(firstPage,/<strong>Deluxe<\/strong>/);
 assert.doesNotMatch(firstPage,/>BB<|✓ Выбран/);
 assert.match(compare.get('.offer-list-context p').text,/ · BB$/);
 assert.match(firstPage,/Цена требует проверки/);
 assert.match(compare.get('#offer-price-note').text,/^Цены за двоих/);
 assert.doesNotMatch(read(expanded.map((o,i)=>i===5?{...o,meal:'AI'}:o)).get('#all-offers-list').html,/<strong>Deluxe/);
 // Happy Life Village on 3 February. The 3 all-inclusive options were
 // Tourvisor offers on later pages, outside the 18 concrete ANEX options.
 const mixedPlans=Array.from({length:24},(_,i)=>({...expanded[i%6],key:'mix-'+i,
  ...(i>=18?{provider:'tourvisor',raw:{}}:{}),meal:i>=21?'Всё включено':'Полупансион'}));
 const plans=items=>read(items).get('#offer-meal-choices');
 assert.match(plans(mixedPlans).html,/Полупансион <span>21<\/span>/);
 assert.match(plans(mixedPlans).html,/Всё включено <span>3<\/span>/);
 assert.match(read(mixedPlans).get('#offer-price-note').text,/^Цены за двоих/);
 const onlyAI=new Map(render(source,mixedPlans,{...baseView(),meal:'Всё включено'},false,false,true).snapshot.dom);
 assert.equal((onlyAI.get('#all-offers-list').html.match(/data-offer-key="mix-/g)||[]).length,3);
 assert.doesNotMatch(onlyAI.get('#all-offers-list').html,/Полупансион/);
 for(const patch of [{meal:'Питание уточняется'},{meal:'Завтраки'},{nights:8}]){
  assert(plans(mixedPlans.map((o,i)=>i===23?{...o,...patch}:o)).hidden);
 }
 const initialPlans=mixedPlans.map(o=>({...o,raw:{}}));
 assert.match(plans(initialPlans).html,/Всё включено <span>3<\/span>/);
 assert(plans(initialPlans.map(o=>({...o,search:{...o.search,to:'2027-02-08'}}))).hidden);
 const shared=read(rows),markup=shared.get('#all-offers-list').html;
 assert.match(shared.get('.offer-list-context p').text,/2027-02-06 → 2027-02-13 · 7/);
 assert.equal((markup.match(/class="offer grouped-offer shared-stay/g)||[]).length,4);
 assert.doesNotMatch(markup,/class="offer-departure"/);
 assert.match(markup,/data-offer-key="offer-0".*106159/);
 for(const patch of [{returnDay:'2027-02-14'},{day:'2027-02-07'},{nights:8},{returnDay:null}]){
  const mixed=read([...rows,{...rows[5],...patch,key:'later'}]).get('#all-offers-list').html;
  assert.equal((mixed.match(/class="offer-departure"/g)||[]).length,4);
  assert.doesNotMatch(mixed,/shared-stay/);
 }
 for(const delta of [{from:'2027-02-04'},{to:'2027-02-07'},{minNights:6},{maxNights:9}]){
  const ranged=rows.map(o=>({...o,search:{...stay.search,...delta}}));
  assert.doesNotMatch(read(ranged).get('#all-offers-list').html,/shared-stay/);
 }
 view.room=rows[0].room;
 const filtered=read([...rows,{...rows[0],room:'Other',nights:8,key:'hidden'}]);
 assert.doesNotMatch(filtered.get('#all-offers-list').html,/shared-stay/);
 assert.match(read([rows[0]]).get('#all-offers-list').html,/offer-departure/);
 console.log('PASS identical itinerary once, different day, return or nights retain each stay across pages and filters');
}
// One response in Phuket contained eight RO packages and eight BB packages.
// Keep the search filters independent from the selected local meal.
{
 const rows=Array.from({length:20},(_,i)=>({...offer(i),meal:i%2?'Завтраки':'Без питания',
  room:'Superior',flight:i<16?'regular':'charter',alternativeMeal:i<16&&!!(i%2)}));
 const read=(all,refinements)=>new Map(render(source,all,{...baseView(),...refinements},false,false,true).snapshot.dom);
 const meal='Завтраки',tabs='#offer-meal-choices',list='#all-offers-list';
 const initial=read(rows,{meal});
 assert.match(initial.get(tabs).html,/data-meal="" aria-pressed="false"[^>]*>Все <span>20<\/span>/);
 assert.match(initial.get(tabs).html,/data-meal="Завтраки" aria-pressed="true"[^>]*>Завтраки <span>10<\/span>/);
 const party=(adults,ages)=>read(rows.map((row,i)=>({...row,adults,ages,note:i%2?'check':'flights'})),{meal}).get('#offer-price-note').text;
 assert.match(party(2,[]),/^Цены за двоих · сборы/);
 assert.match(party(2,[5]),/^Цены за всех · сборы/);
 assert.match(party(1,[]),/^Цены за всех · сборы/);
 assert.equal(initial.get('#offer-meal').value,meal);
 assert.doesNotMatch(initial.get('#offer-local-selected').html,/data-field="meal"/);
 assert.doesNotMatch(initial.get(list).html,/Без питания/);
 const refined=read(rows,{meal,flight:'regular'});
 assert.match(refined.get(tabs).html,/Все <span>16<\/span>/);
 assert.match(refined.get(tabs).html,/Завтраки <span>8<\/span>/);
 assert.match(refined.get('#offer-local-selected').html,/data-field="flight"/);
 assert.equal(read(rows.map(row=>({...row,alternativeMeal:false})),{}).get(tabs).hidden,true);
 assert.equal(read([...rows,{...offer(21),meal:'Полупансион'}],{}).get(tabs).hidden,true);
 assert.equal(read(rows.filter(row=>row.meal===meal),{}).get(tabs).hidden,true);
}
// The recovery shortcut can only target a currently rendered, different operator.
{
 const refused={...offer(0),key:'refused',hotelId:1,provider:'anex',operator:'ANEX',total:106159,raw:{anexKind:'concrete'}};
 const group={...refused,key:'group',total:107904,raw:{anexKind:'group_minimum'}};
 const alternative={...refused,key:'next',total:108000};
 const other={...refused,key:'other',operator:'Библио-Глобус',provider:'tourvisor',total:124625};
 const rows=[refused,group,alternative,other];
 const show=(items,selectedOffer=refused)=>render(source,items,{...baseView(),id:1},false,false,true,undefined,
  {selectedOffer,unconfirmedOfferQuote:o=>o===refused?'ANEX не подтвердил цену':''}).snapshot.dom.find(([id])=>id==='#all-offers-list')[1].html;
 assert.match(show(rows),/data-action="other-operator" data-key="other"/);
 assert.match(show(rows),/>от 107904<\/strong>/);
 assert.doesNotMatch(show(rows),/>от (106159|108000|124625)</);
 assert.doesNotMatch(show(rows,null),/other-operator/);
 assert.doesNotMatch(show(rows.slice(0,3)),/other-operator/);
 assert.doesNotMatch(show([refused,other]),/other-operator/);
}
// Jomtien, first results: identical meals, an unresolved flight, and another
// room that can still be selected. Keep both supplier totals intact.
{
 const one={...offer(0),adults:2,ages:[],provider:'tourvisor',hotelId:1,room:'deluxe room',operator:'Библио-Глобус',meal:'Завтраки',raw:{},total:216997,
  day:'2027-02-18',returnDay:'2027-02-25',nights:7,search:{from:'2027-02-18',to:'2027-02-18',minNights:7,maxNights:7}};
 const two={...one,key:'junior',raw:{},room:'junior suite',total:224271};
 const result=render(source,[one,two],{...baseView(),id:1},false,false,true,undefined,{
  selectedOffer:{...one,quoteErrorTerminal:true,flightCheckFailed:true},sameSelectedTourConditions:()=>true,
  unconfirmedOfferQuote:o=>o===one?'Рейсы не подтверждены':''
 });
 const dom=new Map(result.snapshot.dom),markup=dom.get('#all-offers-list').html;
 assert.match(dom.get('.offer-list-context p').text,/Завтраки$/);
 assert.match(markup,/unconfirmed.*Рейсы не подтверждены.*216997.*Подробнее/);
 assert.match(markup,/junior suite.*224271/);
 assert.doesNotMatch(markup,/✓ Выбран|is-selected|Смотреть тур/);
 assert.equal((markup.match(/class="secondary"/g)||[]).length,1);
}
// Equal visible conditions do not establish which service costs extra.
// Preserve each exact offer and its full price without implying a surcharge.
{
 const collaborators={data:{scenario:'snapshot'}};
 const unsupported=/offer-price-difference|дороже|выше минимума|причина разницы|доплата за вариант/i;
 const list=rows=>render(source,rows,baseView(),false,false,true,undefined,collaborators).snapshot.dom.find(([id])=>id==='#all-offers-list')[1].html;
 const archive=JSON.parse(fs.readFileSync(path.join(root,'fixtures/live-search-2026-09-23.json'),'utf8'));
 {
  const labels=vm.runInNewContext(app.slice(app.indexOf("const mealLabel="),app.indexOf("const matchesMeal="))+"({displayMealLabel,roomLabel})",{data:{}});
  const rows=archive.hotels.find(h=>h.id===3217).offers.map(o=>({...o,day:o.dates.split(' → ')[0],returnDay:o.dates.split(' → ')[1],nights:7,total:Number(o.price.replace(/\D/g,''))}));
  const {room,meal}=rows[0],view={...baseView(),room,meal};
  const {snapshot}=render(source,rows,view,false,false,true,undefined,{...collaborators,...labels,mealNames:{[meal]:meal}});
  const dom=new Map(snapshot.dom);
  assert.equal(dom.get('#offer-filter-summary').text,'Номер уточняется · Питание уточняется');
  assert.doesNotMatch(dom.get('#offer-local-selected').html,/on request|Номер: Номер|Питание: Питание/i);
  assert.doesNotMatch(dom.get('#all-offers-list').html,/on request/i);
  assert.equal(dom.get('#offer-room').value,room);
  assert.equal(dom.get('#offer-meal').value,meal);
  assert.equal(dom.get('#offer-count').text,'2');
 }
 {
  const unknown={...offer(0),key:'unknown',room:'Standard',meal:'AI',flight:'unknown',operator:'Туроператор уточняется',total:87644};
  const empty={...unknown,key:'empty',operator:'',total:89202};
  const named={...empty,key:'named',operator:'ANEX'};
  const show=rows=>render(source,rows,baseView(),false,false,true,undefined,{
   ...collaborators,operatorLabel:name=>name==='Туроператор уточняется'?'':name,operatorBadge:name=>'[operator:'+name+']',
   flightLabel:o=>o.flight==='regular'?'Регулярный':''
  }).snapshot.dom.find(([id])=>id==='#all-offers-list')[1].html;
  for(const rows of [[unknown,empty],[unknown,named]]){
   const html=show(rows);
   assert.doesNotMatch(html,unsupported);
   assert.doesNotMatch(html,/Туроператор уточняется|aria-label=",|, ,|\[operator:\]/);
   assert.equal((html.match(/class="offer-flight-details"/g)||[]).length,rows.includes(named)?1:0,'no empty flight or operator block');
   for(const o of rows){
    const row=html.split('data-offer-key="'+o.key+'"')[1].split('</article>')[0];
    assert(row.includes('aria-label="'+(o===named?'ANEX, ':'')+'Standard, '+o.day+'"'));
    assert.equal(row.includes('[operator:ANEX]'),o===named);
    assert(row.includes('data-key="'+o.key+'" aria-label="Смотреть тур: Standard, AI, '+o.day+', '+(o===named?'ANEX, ':'')+o.total+'"'));
    assert(row.includes('>'+o.total+'</strong>'));
   }
  }
  const different=show([{...unknown,flight:'regular'}, {...empty,note:'Цена требует проверки'}]);
  assert.match(different,/class="flight-tag regular">Регулярный<\/span>/);
  assert.match(different,/<small>Цена требует проверки<\/small>/);
  assert.doesNotMatch(different,/\[operator:/);
 }
 let pairs=0;
 for(const hotel of archive.hotels){
  const rows=hotel.offers.map(o=>Object.freeze({...o,hotelId:hotel.id,day:o.dates.split(' → ')[0],returnDay:o.dates.split(' → ')[1],
   total:Number(o.price.replace(/\D/g,'')),nights:7,adults:2,note:'snapshot',cached:true}));
  for(const higher of rows){
   const lower=rows.find(o=>o.total<higher.total&&['dates','party','room','meal','flight','operator'].every(field=>o[field]===higher[field]));
   if(!lower)continue;
   const html=list(rows),markup=o=>html.split('data-offer-key="'+esc(o.key)+'"')[1].split('</article>')[0];
   assert.doesNotMatch(html,unsupported,hotel.name);
   assert(html.indexOf('data-offer-key="'+esc(lower.key)+'"')<html.indexOf('data-offer-key="'+esc(higher.key)+'"'));
   for(const row of [lower,higher]){
    const body=markup(row);
    assert(body.includes('data-key="'+esc(row.key)+'"'));
    assert(body.includes('aria-label="'+row.total+' за всех туристов">'+row.total+'</strong>'));
    assert(body.includes('Смотреть тур'));
   }
   pairs++;
  }
 }
 assert.equal(pairs,38);
 const low={...offer(0),key:'low',total:205000.33,hotelId:123,origin:'Москва',adults:2,ages:[7]};
 const high={...low,key:'high',total:205000.43};
 const exact=list([high,low]);
 assert.match(exact,/>205000\.33<.*>205000\.43</);
 assert.doesNotMatch(exact,unsupported);
 for(const change of [{total:low.total},{total:0},{total:NaN},{day:'2026-10-12'},{returnDay:'2026-10-20'},{nights:9},
  {hotelId:321},{origin:'Казань'},{adults:3},{ages:[8]},{operator:'other'},{placement:'TWIN'},{room:'suite'},{meal:'other'},
  {flight:'unknown'},{note:'other'},{pricePending:true},{quoteError:true},{raw:{anexKind:'group_minimum'}},
  {provider:'anex',raw:{infantCharge:{status:'unknown'}}}]){
  assert.doesNotMatch(list([low,{...high,...change}]),unsupported,JSON.stringify(change));
 }
 collaborators.selectedOffer={...high,provider:'anex'};
 collaborators.retainedSelectionPrice=()=>({total:238000,note:'Подтверждённая цена'});
 const selected=list([low,collaborators.selectedOffer]);
 assert.match(selected,/is-selected.*Подтверждённая цена.*238000/);
 assert.doesNotMatch(selected,unsupported);
 assert.doesNotMatch(selected,/205000\.43/);
 assert.equal(selected.match(/Подтверждённая цена/g).length,1);
 console.log('PASS offer list: 38 historical pairs, separate keys, exact totals and cents without inferred surcharges');
}
// Optional before/after proof uses the old owner only when explicitly supplied.
// CI remains self-contained; its independent reference algorithms stay above.
const compareIndex=process.argv.indexOf('--compare'),priorSource=compareIndex>=0?fs.readFileSync(process.argv[compareIndex+1],'utf8'):null;
function retainedListSnapshot(snapshot){
 const {mode,...view}=snapshot.view;
 return {...snapshot,view,dom:snapshot.dom.filter(([key])=>key!=='#modal'&&key!=='#offer-comparison-dates').map(([key,node])=>[key,{...node,html:node.html.replace(/<button class="text-button compare-tour-link" data-action="compare-tour" data-key="[^"]*">Сравнить на эти даты<\/button>/g,'')}]),events:snapshot.events.filter(event=>!Array.isArray(event)||event[0]!=='quotes')};
}
let renders=0;
for(const all of [rows.slice(0,100),rows.slice(0,1),[],rows.slice(0,25).map((o,i)=>({...o,note:i%2?'different':'same'}))])for(const sort of ['price','date'])for(const departure of ['','missing'])for(const reset of [false,true]){
 const view={...baseView(),sort,departure},before=render(legacyRenderer,all,view,true,reset),after=render(source,all,view,true,reset);
 assert.deepEqual(after.snapshot,before.snapshot,'render output and view state unchanged');
 assert.deepEqual(after.snapshot,render(legacyValueRenderer,all,view,true,reset).snapshot,'single refinement inventory preserves full render output and view state');
 assert.equal(after.noteCalls,before.noteCalls?1:0,'one same-render note, zero for empty list');renders++;
 if(priorSource){
  const previous=render(priorSource,all,{...view,mode:'list'},true,reset);
  assert.deepEqual(retainedListSnapshot(after.snapshot),retainedListSnapshot(previous.snapshot),'before/after list markup, refinements, state and route output');
  assert.deepEqual([after.noteCalls,after.noteVisits,after.keyCalls],[previous.noteCalls,previous.noteVisits,previous.keyCalls],'retained same-render list work');
 }
}
// Near matches differ in exactly one selected field: recovery must keep their
// independent counts/order, including missing choices, sparse and inherited rows.
const recoveryView={...baseView(),departure:'2026-10-10',flight:'regular',room:'wanted',meal:'AI'};
const recoveryRows=refinementFields.flatMap((field,i)=>Array.from({length:i+1},(_,j)=>({...offer(30000+i*10+j),day:recoveryView.departure,flight:recoveryView.flight,room:recoveryView.room,meal:recoveryView.meal,[field==='departure'?'day':field]:'other-'+field})));
const recoverySparse=[];recoverySparse.length=15;recoverySparse[2]=recoveryRows[0];recoverySparse[7]=recoveryRows[3];
const recoveryProto=Object.create(Array.prototype);recoveryProto[4]=recoveryRows[1];Object.setPrototypeOf(recoverySparse,recoveryProto);
const recoveryHTML=snapshot=>snapshot.dom.find(([selector])=>selector==='#all-offers-list')[1].html;
let recoveryCases=0;
for(const all of [recoveryRows,recoverySparse,[]])for(const view of [baseView(),recoveryView,{...recoveryView,room:'missing'},{...recoveryView,room:'missing',meal:'missing'},{...baseView(),room:'missing'}])for(const reset of [false,true]){
 const previous=render(legacyRecoveryRenderer,all,view,false,reset),current=render(source,all,view,false,reset);
 assert.deepEqual(current.snapshot,previous.snapshot,'recovery keeps exact markup, counts, order and view state');recoveryCases++;
}
const recoveryInitial=render(source,recoveryRows,recoveryView),previousRecovery=render(legacyRecoveryRenderer,recoveryRows,recoveryView);
assert.deepEqual([...recoveryHTML(recoveryInitial.snapshot).matchAll(/data-field="([^"]+)"[^>]*>[^<]* · (\d+)<\/button>/g)].map(match=>[match[1],Number(match[2])]),refinementFields.map((field,i)=>[field,i+1]));
for(const [all,changes] of [[recoveryRows.slice(1),{}],[recoveryRows,{room:'missing',meal:'missing'}],[[],{}],[recoveryRows,{...baseView(),departure:recoveryView.departure}],[recoveryRows,recoveryView]]){
 assert.deepEqual(recoveryInitial.rerender(all,changes).snapshot,previousRecovery.rerender(all,changes).snapshot,'later rows and refinements recalculate recovery from this invocation');recoveryCases++;
}
const recoveryWorkRows=Array.from({length:1000},(_,i)=>({...recoveryRows[i%recoveryRows.length],key:'recovery-'+i}));
const recoveryReads={before:0,after:0},trackRecovery=side=>new Proxy(recoveryWorkRows,{get(target,property,receiver){if(typeof property==='string'&&/^(0|[1-9]\d*)$/.test(property))recoveryReads[side]++;return Reflect.get(target,property,receiver);}});
assert.deepEqual(render(source,trackRecovery('after'),recoveryView).snapshot,render(legacyRecoveryRenderer,trackRecovery('before'),recoveryView).snapshot);
assert.equal(recoveryReads.before-recoveryReads.after,4000,'four selected fields no longer rescan 1000 rows for recovery');
console.log(`PASS offer recovery: ${recoveryCases} exact render/current-input states; 1000-row full render array reads ${recoveryReads.before}→${recoveryReads.after}, repeated recovery visits 4000→0`);
{
 const listing={...offer(0),key:'anex-family',provider:'anex',room:'ANEX room',total:107581,note:'Цена из поиска · доплата за младенца уточняется',raw:{infantCharge:{status:'unknown'}}};
 const other={...listing,key:'other-family',provider:'tourvisor',room:'Other room',note:'Рейсы и багаж — при выборе',raw:{}};
 const page=render(source,[other],baseView(),false,false,true);
 const node=(snapshot,selector)=>snapshot.dom.find(([key])=>key===selector)[1];
 const rowsHTML=snapshot=>node(snapshot,'#all-offers-list').html;
 assert.doesNotMatch(node(page.snapshot,'#modal-body').html,/Все цены за всех туристов/);
 const sole=page.rerender([listing]).snapshot;
 assert.equal(node(sole,'#offer-price-note').text,listing.note,'provider refresh updates the common qualification');
 assert.match(rowsHTML(sole),/107581 · доплата за младенца уточняется/);
 for(const [room,unknown,regular] of [['',true,true],[listing.room,true,false],[other.room,false,true]]){
  const mixed=page.rerender([other,listing],{room}).snapshot,html=rowsHTML(mixed);
  assert.equal(html.includes('107581 · доплата за младенца уточняется'),unknown,'only the unresolved row retains its warning');
  assert.equal(html.includes('107581 за всех туристов'),regular,'equal totals do not transfer price status between suppliers');
  assert.equal(node(mixed,'#offer-price-note').text,'Сборы уточняются при выборе');
  if(unknown)assert(html.includes(listing.note),'mixed results display the exact listing note on its row');
 }
}
const before=render(legacyRenderer,rows,baseView()),after=render(source,rows,baseView());
assert.equal(before.noteCalls,200);assert.equal(after.noteCalls,1);assert.equal(before.noteVisits,200000);assert.equal(after.noteVisits,1000);
assert.deepEqual(after.snapshot,before.snapshot);
// Mount the actual public cold owner. A fresh render owns one inventory; later
// prices and refinement changes must recalculate it instead of reusing old rows.
let invocationCases=0;
for(const all of [[],rows.slice(0,1),rows.slice(0,2),rows]){
 const current=render(source,all,baseView(),false,false,true);
 assert.equal(current.hotelCalls,1,'mount and list share this invocation inventory');
 const restored=render(source,all,baseView(),false,false,true,all);assert.equal(restored.hotelCalls,0,'warm restored rows skip the duplicate owner inventory');assert.deepEqual(restored.snapshot,current.snapshot,'warm restored inventory preserves exact public DOM/view/route output');
 if(priorSource){const previous=render(priorSource,all,baseView(),false,false,true);assert.equal(previous.hotelCalls,2,'measured prior mount plus render');assert.deepEqual(current.snapshot,previous.snapshot,'public mount output and view unchanged');}
 const updated=all.map(o=>({...o,total:o.total+765432}));
 const next=current.rerender(updated,{flight:'regular'}),fresh=render(source,updated,{...baseView(),flight:'regular'},false,false,true);
 assert.equal(next.hotelCalls,1,'refinement reads fresh normalized rows once');
 for(const selector of ['#all-offers-list','#offer-count','#offer-flight'])assert.deepEqual(next.snapshot.dom.find(([key])=>key===selector),fresh.snapshot.dom.find(([key])=>key===selector),'later result/refinement matches fresh mount: '+selector);
 invocationCases+=2;
}
console.log(`PASS cold list invocation: ${invocationCases} actual mount/refinement/fresh-result states; mount hotelOffers calls 2→1; raw current rows and updated prices retained`);
// A mixed hotel has many cheap options in the same room and more expensive
// alternatives. Expanding the flat list must append the next sorted offers.
{
 const standard={...offer(0),day:'2027-01-20',room:'standard room garden view',meal:'Ультра всё включено'};
 const prices=[78088,82119,82363,82421,83812,83870,83960];
 const variants=prices.map((total,i)=>({...standard,key:'standard-'+i,total,nights:[5,6,5,6,5,6,7][i]}));
 const russian=['стандартный номер','номер делюкс','КЛУБНЫЙ НОМЕР'].map((room,i)=>({...standard,key:'other-'+i,room,total:89656+i}));
 const all=[...russian,...variants].reverse(),page=render(source,all,baseView());
 const shown=snapshot=>[...recoveryHTML(snapshot).matchAll(/data-offer-key="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(shown(page.snapshot),variants.map(o=>o.key),'the first seven rows include the cheaper seven-night option');
 const expanded=page.more(key(standard));
 assert.deepEqual(shown(expanded),[...variants,...russian].map(o=>o.key));
 assert.deepEqual(shown(render(source,all,expanded.view).snapshot),shown(expanded),'restored limits give the same visible rows');
 for(const {room} of russian){
  assert(recoveryHTML(expanded).includes('<p>'+room+'</p>'));
  const refined=render(source,all,{...baseView(),room}).snapshot;
  assert.equal(shown(refined).length,1);
  assert(!new Map(refined.dom).get('#offer-local-selected').html.includes('Номер: '+room));
 }
 assert(recoveryHTML(expanded).includes('<span class="card-room-label">Номер</span> '+standard.room));
 const dense=Array.from({length:34},(_,i)=>({...standard,key:'dense-'+i,total:80000+i,day:i%2?'2027-01-21':'2027-01-20',room:i<17?'A':'B'})).reverse();
 for(const sort of ['price','date']){
  const ordered=[...dense].sort((a,b)=>(sort==='date'?a.day.localeCompare(b.day):0)||a.total-b.total).map(o=>o.key);
  const list=render(source,dense,{...baseView(),sort});let snapshot=list.snapshot;
  for(let size=8;size<dense.length;size+=8){
   assert.deepEqual(shown(snapshot),ordered.slice(0,size));
   const controls=[...recoveryHTML(snapshot).matchAll(/data-action="group-more" data-value="([^"]+)"/g)];
   assert.equal(controls.length,1);snapshot=list.more(controls[0][1]);
   assert.deepEqual(shown(render(source,dense,snapshot.view).snapshot),shown(snapshot));
  }
  assert.deepEqual(shown(snapshot),ordered);assert.doesNotMatch(recoveryHTML(snapshot),/group-more/);
 }
}
const paginationRows=Array.from({length:500},(_,i)=>({...offer(20000+i),room:'one-room',meal:'AI'}));
const paginationView=baseView(),paginationKey=key(paginationRows[0]),fullPagination=render(source,paginationRows,paginationView,false,false,true),incrementalPagination=render(source,paginationRows,paginationView,false,false,true);
const fullPaginationWork=fullPagination.paginate(paginationKey,500,false),incrementalPaginationWork=incrementalPagination.paginate(paginationKey,500,true);
assert.equal(fullPagination.rowMarkupCalls+fullPaginationWork.rowMarkupCalls,15876,'500-row full-render reference rebuilds every visible row on each page');
assert.equal(fullPagination.hotelCalls+fullPaginationWork.hotelCalls,63,'500-row full-render reference rebuilds the full inventory for all 63 renders');
assert.equal(incrementalPagination.rowMarkupCalls+incrementalPaginationWork.rowMarkupCalls,500,'incremental owner builds each visible row once');
assert.equal(incrementalPagination.hotelCalls+incrementalPaginationWork.hotelCalls,1,'incremental owner retains only the immediately preceding full inventory');
assert.deepEqual(incrementalPagination.currentSnapshot(),fullPagination.currentSnapshot(),'incremental and repeated full-render pagination finish with exact DOM/view/route output');
console.log(`PASS cold group pagination: 500 rows, inventory visits 31500→500, row markups 15876→500; exact final public-owner DOM/view/route output`);
// Approved Site100 exposes exact offers immediately. Room/meal groups and their
// lazy pagination remain covered separately by hotel-details-rendering/browser.
assert.equal(fullPagination.currentSnapshot().dom.find(([selector])=>selector==='#all-offers-list')[1].html.includes('offer-group-heading'),false,'flat list does not hide exact offers behind a group disclosure');
assert.equal(incrementalPagination.currentSnapshot().dom.some(([selector])=>selector.startsWith('#group-')),false,'flat offer list has no obsolete group bodies');
assert.equal(incrementalPagination.currentSnapshot().dom.find(([selector])=>selector==='#all-offers-list')[1].html.match(/data-offer-key=/g).length,500,'every paginated exact offer remains visible');
console.log('PASS approved flat offer list: exact offers shown without room-group disclosures; independent hotel room groups retained');
const forbiddenRefinementInventory=source.replace('function offerRefinementInventory(all){','function offerRefinementInventory(all){throw new Error("required list refinement inventory");');
assert.throws(()=>render(forbiddenRefinementInventory,rows,baseView(),true),'list rendering still needs refinement inventory');
const reversed=source.replace('groups.push(group)','groups.unshift(group)');assert.notEqual(reversed,source);
const reversedResult=inventory(reversed,rows,baseView());
assert.throws(()=>sameReferences(reversedResult.value,referenceInventory([reversedResult.h],h=>h.rows,baseView(),key)),'reversed group order mutation detected');
const copied=source.replace('group.offers.push(offer)','group.offers.push({...offer})');assert.notEqual(copied,source);
const copiedResult=inventory(copied,rows,baseView());
assert.throws(()=>sameReferences(copiedResult.value,referenceInventory([copiedResult.h],h=>h.rows,baseView(),key)),'raw identity mutation detected');
console.log(`PASS cold offer-list inventory: ${cases} grouping, ${scopeCases} heading, ${refinementCases} refinement, ${sparseCases} sparse/inherited/initial-length list reference cases; ${renders} render states; key calls ${beforeCalls}→${measured.keyCalls}; list sort total/day reads price ${sortReads.price.before.join('/')}→${sortReads.price.after.join('/')}, date ${sortReads.date.before.join('/')}→${sortReads.date.after.join('/')}; heading localeCompare ${previousScope.comparisons}→${currentScope.comparisons}; refinement visits ${previousRefinements.work.visits}→${currentRefinements.work.visits}, predicates ${previousRefinements.work.predicates}→${currentRefinements.work.predicates}; refinement value reads first ${firstRenderValueReads}→${currentValueReads}, repeated ${repeatedRenderValueReads}→${currentValueReads}; shared note calls ${before.noteCalls}→${after.noteCalls}, visits ${before.noteVisits}→${after.noteVisits}; supplier/lead HTTP 0`);
