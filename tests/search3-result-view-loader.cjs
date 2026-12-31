'use strict';
// Exercise the shipped controller with held script/sheet events. Inventory is
// merged by the real app while the result view is still absent.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),acorn=require('acorn');

function functions(file,names,closure=false){
 const text=fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
 return extract(text,names,closure);
}
function extract(text,names,closure){
 const tree=acorn.parse(text,{ecmaVersion:2022});
 const body=closure?tree.body.at(-1).expression.callee.body.body:tree.body;
 return names.map(name=>{
  const fn=body.find(n=>n.type==='FunctionDeclaration'&&n.id.name===name);
  assert(fn,'Missing '+name);
  return text.slice(fn.start,fn.end);
 }).join('\n');
}
// Picker recovery is needed even while the split card helpers are inert.
{
 const app=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8');
 const start=app.indexOf("document.addEventListener('error',event=>{");
 assert(start>0);
 const code=app.slice(start,app.indexOf('async function switchFixture(',start));
 for(const homeFormOnly of [true,false]){
  let handler,removed=0,stopped=0,called=0;
  vm.runInNewContext(code,{homeFormOnly,document:{addEventListener:(type,fn,capture)=>{
   assert.equal(type,'error');assert.equal(capture,true);handler=fn;
  }},updateCardPhotoState:()=>called++});
  const target={tagName:'IMG',isConnected:true,srcset:'/hotel-media-v1/ab/test-64.webp 1x',
   closest:()=>null,hasAttribute:k=>k==='srcset',removeAttribute:k=>{assert.equal(k,'srcset');removed++;}};
  handler({target,stopPropagation:()=>stopped++});
  assert.deepEqual([removed,stopped,called],[1,1,0]);
 }
}
// Apply the build's literal edit to the real cancel handler. No build or
// production assets need to run to reproduce an edit during the handoff.
function projectedCancel(){
 let code=functions('v2/visual-search/app.js',['cancelSearchEdit'],true);
 const compiler=functions('scripts/build/search3-js/result-views.cjs',['splitResults']);
 for(const statement of acorn.parse(compiler,{ecmaVersion:2022}).body[0].body.body){
  const call=statement.expression?.right;
  if(call?.callee?.name!=='replaceOnce')continue;
  const [,from,to]=call.arguments;
  if(from.type==='Literal'&&to.type==='Literal')code=code.replace(from.value,()=>to.value);
 }
 return code;
}
const source=new vm.Script(projectedCancel()+'\n'+functions('v2/visual-search/app.js',[
 'createPresentationLoader','mergeSearchResults','applyInventoryStatus','ordinarySearchView','mobileRunOptions'
],true)+'\n'+functions('scripts/build/search3-js/result-views.cjs',['resultController'])+
 '\nresultController("current","/result-view-v1.js?v=fixture",4,create=>create(),install)');
const settle=()=>new Promise(resolve=>setImmediate(resolve));

function fixture(width=390,actionHandler=n=>n+1){
 const scripts=[],links=[],messages=[],events={},paints=[],calls=[],timers=new Set();
 const form={hidden:false},button={addEventListener:(type,fn)=>{events[type]=fn;}};
 const results={before:node=>messages.push(node)};
 const compact=['/styles.css','/mobile-controls-v1.css'].map(resultSheet=>({
  dataset:{resultSheet},after(node){links.push(node);},remove(){this.removed=true;}
 }));
 const document={
  head:{append:node=>scripts.push(node)},hidden:false,body:{},
  addEventListener(type,fn){events[type]=fn;},
  removeEventListener(type,fn){if(events[type]===fn)delete events[type];},
  querySelectorAll:selector=>{
   assert.equal(selector,'link[rel=stylesheet][data-result-sheet]');
   return compact.filter(node=>!node.removed);
  },
  createElement:()=>({
   setAttribute(key,value){this[key]=value;},remove(){this.removed=true;},
   append(child){this.child=child;},contains(target){return !!target&&this.child===target;}
  })
 };
 document.activeElement=document.body;
 const connection={},noop=()=>{};
 const env={
  document,window:{},navigator:{connection},innerWidth:width,
  $:selector=>({'#search-form .search-submit':button,'#results':results,'#search-form':form})[selector],
  state:{hasSearched:false,onlyFavorites:false,favorites:[]},data:{live:true},searchResponse:{},
  hotels:[],operators:[],mealNames:{},selectedOffer:null,filterDraft:null,modalType:'',inlineSearchPicker:null,
  searchEditSession:null,catalogReady:true,urlStateHydrated:true,catalogError:false,publicUrlFailure:false,
  setTimeout(fn){timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn),
  renderResultHeadings:noop,renderSummary:()=>calls.push('summary'),refreshResultPickerPreviews:noop,updateNav:noop,
  updateURL:()=>calls.push('url'),updateSearchUI:()=>calls.push('update'),focusSubmittedResults:()=>calls.push('focus'),
  install:panel=>{assert.equal(panel,'filters');calls.push('install');},
  renderResults(options={}){
   if(before(options)||env.searchEditSession)return;
   env.renderedSearchStatus={response:env.searchResponse};
   paints.push({response:env.searchResponse,items:env.hotels,defer:!!options.deferFilterPanel});
  }
 };
 const [before,list,rooms,action]=source.runInNewContext(env);
 env.refreshOpenOfferList=list;env.refreshOpenHotelRooms=rooms;
 function ready(version='current'){
  env.window.AnyTourResultViewV1={version,create(){
   if(env.failMount)throw new Error('Renderer setup failed');
   calls.push('create');
   return [()=>{calls.push('panel');return 'filters';},()=>calls.push('list'),()=>calls.push('rooms'),actionHandler];
  }};
  scripts.at(-1).onload();
 }
 function submit(){
  form.hidden=true;env.state.hasSearched=true;env.searchResponse={pending:true};
  env.renderResults(env.mobileRunOptions(env.searchResponse));
 }
 function receive(id,operator){
  const event={hotels:[{id,offers:[{operator,meal:'Завтраки'}]}],hotelProfiles:'ready'};
  env.mergeSearchResults(event);
  env.applyInventoryStatus(env.searchResponse,event);
  env.renderResults();
 }
 function mounted({warm=false}={}){
  assert.deepEqual(calls.filter(c=>['create','panel','install'].includes(c)),['create','panel','install']);
  assert.equal(paints.length,1);assert.equal(messages.length,warm?0:1);
  if(!warm)assert.ok(messages[0].removed);
  assert.ok(compact.every(node=>node.removed));
  assert.equal(links.filter(node=>!node.removed&&node.media==='all').length,2);
  assert.equal(timers.size,0);
  assert.equal(action(9),10,'mounted actions return synchronously');
 }
 return {env,scripts,links,compact,messages,calls,paints,events,connection,ready,submit,receive,mounted,action,timers};
}

// Intercept the real projection immediately before the compiler separates
// the two closures. Keep the loader and its synchronous action gate in play.
async function checkSummary(){
 const {splitResults}=require('../scripts/build/search3-js/result-views.cjs');
 const start=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8')
  .replace(/const homeFormOnly=[^;]+;/,"if(window.V2_CONFIG.search3ContactMode!=='messenger-only')throw Error('Search3 LIVE build mismatch');const homeFormOnly=false;");
 const captured=new Error('captured summary projection');
 let code;
 await assert.rejects(splitResults({start,
  replaceOnce(text,from,to){assert.equal(text.split(from).length,2);return text.replace(from,()=>to);},
  partition(projected,actions){
   assert(actions.includes('renderResultSummary'));
   code=projected;throw captured;
  }
 }),error=>error===captured);
 const prompt='Задайте направление, даты и состав туристов — предложения появятся после поиска.';
 const owners=['renderResultSummary','resultDeliveryState','canRefineAvailableHotels','onlyProfileOmissions'];
 if(process.argv[2]){
  const read=file=>fs.readFileSync(path.resolve(process.argv[2],file),'utf8');
  const {entryApp,resultView}=JSON.parse(read('visual-search/asset-size.json'));
  for(const owner of owners)assert(entryApp.onDemand.moved.includes(owner),owner);
  const initial=read(entryApp.target),lazy=read(resultView.target);
  assert(initial.includes(prompt)&&!lazy.includes(prompt));
  const missing='Итог поиска пока не подтверждён';
  assert(!initial.includes(missing)&&lazy.includes(missing));
 }
 const summary={},node={setAttribute(){},classList:{toggle(){}}},blank=()=>'';
 let reads=0,calls=0;
 const state={search:{origin:'Москва',country:4}},$=key=>key==='#results-summary'?summary:node;
 // searchDeliveryIncomplete is also used by the initial budget picker.
 const render=vm.runInNewContext(extract(code,[...owners,'searchDeliveryIncomplete'],true)+'\nrenderResultSummary',{
  $,state,responseFor(search){assert.equal(search,state.search);reads++;return x.env.searchResponse;},
  hotelCountText:n=>n+' отель',get hotels(){return x.env.hotels;}
 });
 const x=fixture(390,render);
 const headings=vm.runInNewContext(extract(code,['renderResultHeadings'],true)+'\nrenderResultHeadings',{
  $,state,document:{body:node},countryNames:{4:'Турция'},destinationIds:()=>[],
  appliedDestination:()=>({country:4,resorts:[]}),appliedDestinationNameHTML:blank,destinationLabel:blank,
  departureScopeValue:blank,durationText:blank,appliedPartyLabel:blank,departureScopeText:blank,esc:blank,
  renderResultSummary(...args){calls++;return x.action(...args);}
 });
 x.env.renderResultHeadings=headings;
 x.env.renderResults({keepEmptyURL:true});
 assert.equal(summary.textContent,prompt);
 x.submit();x.receive(1,'ANEX');x.ready();x.links[0].onload();await settle();
 assert.equal(summary.textContent,prompt);
 assert.deepEqual([calls,reads,x.paints.length],[0,0,0],'no summary dispatch or provider reads before mount');
 x.links[1].onload();await settle();
 assert.equal(x.paints.length,1);
 headings(x.paints[0].items,2,false);
 assert.equal(summary.textContent,'1 отель · 2 варианта тура');
 assert.deepEqual([calls,reads],[1,1]);
 // Incremental updates use the same installed action without repainting headings.
 for(const [response,expected] of [
  [{pending:true,hotelProfiles:'loading'},'Загружаем данные отелей'],
  [{phase:'complete',hotelProfiles:'unavailable'},'Итог поиска пока не подтверждён'],
  [{phase:'complete',hotelProfiles:'unavailable',excludedOfferCount:1},'По выбранным фильтрам'],
  [{phase:'complete',providers:{anex:'error'}},''],
  [{phase:'complete',sources:{tourvisor:{status:'partial',continuationFailed:true}}},''],
  [{phase:'error'},'']
 ]){
  const previous=reads;
  x.env.searchResponse=response;summary.textContent='stale';
  x.action([],0,false);assert.equal(summary.textContent,expected);
  assert.equal(reads,previous+1);
 }
 const previous=reads;
 headings([],0,true);assert.equal(summary.textContent,prompt);
 assert.deepEqual([calls,reads],[1,previous]);
}

(async()=>{
 await checkSummary();
 const trusted={isTrusted:true};
 {
  const x=fixture();
  x.env.renderResults({keepEmptyURL:true});assert.deepEqual(x.calls,[]);
  x.events.pointerdown({isTrusted:false});
  x.events.click({isTrusted:true,target:{closest:()=>null}});
  x.env.document.hidden=true;x.events.focus(trusted);x.env.document.hidden=false;
  x.connection.saveData=true;x.events.pointerenter(trusted);x.connection.saveData=false;
  for(const type of ['slow-2g','2g','3g']){x.connection.effectiveType=type;x.events.pointerdown(trusted);}
  assert.equal(x.scripts.length+x.links.length+x.messages.length,0);
  assert.equal(x.action(9),undefined);
  x.connection.effectiveType='4g';
  x.events.click({isTrusted:true,target:{closest:selector=>selector.includes('#quick-stars button')}});
  assert.equal(x.scripts.length,1);assert.equal(x.events.click,undefined);
  x.events.pointerenter(trusted);x.events.pointerdown(trusted);x.events.focus(trusted);
  x.submit();x.receive(1,'ANEX');
  assert.equal(x.scripts.length,1);assert.equal(x.scripts[0].async,true);
  assert.deepEqual(x.links.map(node=>node.href),['/styles.css','/mobile-controls-v1.css']);
  assert.equal(x.messages.length,1);assert.equal(x.messages[0].role,'status');
  x.ready();x.links[1].onload();await settle();
  assert.equal(x.paints.length,0);assert.ok(!x.calls.includes('create'));
  x.receive(2,'Tourvisor');x.env.searchResponse.pending=false;x.env.renderResults();
  assert.deepEqual(x.env.operators,['Tourvisor']);assert.equal(x.env.hotels[0].id,2);
  assert.equal(x.env.hotels[0].offers[0].sourceMeal,'Завтраки');
  assert.ok(!x.calls.includes('rooms')&&!x.calls.includes('list'));
  x.links[0].onload();await settle();x.mounted();
  assert.equal(x.paints[0].response,x.env.searchResponse);
  assert.equal(x.paints[0].items,x.env.hotels);
  assert.equal(x.paints[0].response.pending,false);assert.equal(x.paints[0].response.currentInventory,true);
  assert.equal(x.paints[0].defer,true);assert.ok(x.calls.includes('focus'));
  x.receive(3,'ANEX');assert.equal(x.paints.length,2);
  assert.equal(x.calls.filter(c=>c==='install').length,1);assert.ok(x.calls.includes('rooms')&&x.calls.includes('list'));
 }
 // A fully prepared submission should fall through to the original renderer
 // immediately. afterStart and afterSubmit already own UI updates and focus.
 for(const width of [390,1440]){
  const x=fixture(width);
  x.events.focus(trusted);x.links.forEach(node=>node.onload());x.ready();await settle();
  x.env.renderResults({keepEmptyURL:true});
  assert.ok(x.links.every(node=>node.media==='not all')&&x.compact.every(node=>!node.removed));
  assert.equal(x.paints.length+x.messages.length+x.calls.length,0,'a pristine form stays compact after intent');
  x.env.renderResultHeadings=()=>x.calls.push('temporary headings');
  x.submit();x.mounted({warm:true});
  assert.equal(x.paints[0].defer,width===390);
  assert.deepEqual(x.calls,['create','panel','install'],'no temporary summary, URL write, UI refresh or focus');
  await settle();
  assert.deepEqual(x.calls,['create','panel','install'],'no additional deferred work');
  assert.equal(x.paints.length,1);
  x.receive(3,'ANEX');assert.equal(x.paints.length,2);
  assert.equal(x.calls.filter(c=>c==='install').length,1);
 }
 {
  const x=fixture();
  x.events.pointerdown(trusted);x.links.forEach(node=>node.onload());x.ready();await settle();
  x.env.failMount=true;x.submit();await settle();
  assert.equal(x.paints.length,0);assert.equal(x.messages.length,1);
  assert.ok(x.links.every(node=>node.media==='not all')&&x.compact.every(node=>!node.removed));
  const retry=x.messages[0].child;assert.equal(retry.textContent,'Повторить');
  x.env.failMount=false;
  x.receive(7,'ANEX');assert.equal(x.paints.length,0,'pending retry owns a failed mount');
  retry.onclick();await settle();x.mounted();
  assert.equal(x.paints[0].items[0].id,7);
  assert.equal(x.links.length,2);assert.equal(x.scripts.length,1);
 }
 {
  const x=fixture();
  x.events.click({isTrusted:true,target:{closest:selector=>selector.includes('#search-form .search-field')}});
  x.links.forEach(node=>node.onload());x.ready('stale');await settle();
  assert.equal(x.messages.length,0,'a failed speculative fetch must remain silent');
  x.submit();x.receive(1,'ANEX');const old=x.env.searchResponse;
  x.submit();x.receive(8,'Tourvisor');
  assert.equal(x.calls.filter(c=>c==='summary').length,2,'show the current route while waiting');
  assert.equal(x.scripts.length,2);assert.equal(x.links.length,2);
  x.ready();await settle();x.mounted();
  assert.notEqual(x.paints[0].response,old);assert.equal(x.paints[0].items[0].id,8);
 }
 // The first focus attempt can land on the empty results section while
 // there is not yet enough page height for scrollIntoView to move it.
 for(const width of [390,1280]){
  const x=fixture(width);x.submit();
  x.env.document.activeElement=x.env.$('#results');
  x.links.forEach(node=>node.onload());x.ready();await settle();x.mounted();
  assert.equal(x.calls.filter(c=>c==='focus').length,1,'restore the result position once the list is visible');
 }
 for(const edit of [env=>env.document.activeElement={},env=>env.modalType='dates',env=>env.searchEditSession={}]){
  const x=fixture();x.submit();edit(x.env);
  x.links.forEach(node=>node.onload());x.ready();await settle();
  assert.ok(!x.calls.includes('focus'),'do not steal focus while editing');
 }
 {
  const x=fixture(),env=x.env;
  const noop=()=>{};
  env.state.search={origin:'Москва'};
  Object.assign(env,{draft:{...env.state.search},structuredClone,agesNeedReview:false,filterBudgetEdit:null,
   draftDestination:null,restoreFocus:noop,collapseSearch:noop,renderFilters:noop,requestAnimationFrame:noop,
   renderedSearchStatus:null});
  x.submit();x.receive(1,'ANEX');env.searchEditSession={filters:{stars:[4]}};
  x.ready();x.links.forEach(node=>node.onload());await settle();
  assert.equal(x.paints.length,0,'avoid replacing an active draft');
  env.cancelSearchEdit();x.mounted();assert.equal(x.paints[0].items[0].id,1);
  env.searchEditSession={filters:{stars:[4]}};env.cancelSearchEdit();
  assert.equal(x.paints.length,1,'an already visible result set stays in place');
 }
 for(const failure of ['stale','error','timeout','css']){
  const x=fixture();x.connection.saveData=true;x.submit();
  if(failure==='stale')x.ready('stale');
  if(failure==='error')x.scripts[0].onerror();
  if(failure==='css'){x.ready();x.links[0].onerror();}
  else x.links[0].onload();
  await settle();
  assert.equal(x.messages[0].child,undefined,'wait for siblings before offering retry');
  x.links[1].onload();
  if(failure==='timeout')for(const fire of [...x.timers])fire();
  await settle();
  assert.equal(x.paints.length,0);assert.ok(!x.calls.includes('create'));
  assert.ok(x.compact.every(node=>!node.removed)&&x.links.every(node=>node.media==='not all'));
  const retry=x.messages[0].child;assert.equal(retry.textContent,'Повторить');
  x.env.document.activeElement=retry;retry.onclick();assert.ok(retry.disabled);
  x.receive(9,'ANEX');
  if(failure==='css'){
   assert.equal(x.scripts.length,1);assert.equal(x.links.length,3);assert.equal(x.links[2].href,x.links[0].href);
   x.links[2].onload();
  }else{
   assert.equal(x.scripts.length,2);assert.equal(x.links.length,2);
   x.ready();
  }
  await settle();x.mounted();assert.equal(x.paints[0].items[0].id,9);assert.ok(x.calls.includes('focus'));
 }
 console.log('PASS result loader: pristine summary, delivery updates, single mount, live inventory, mobile/desktop, CSS handoff, stale/error/timeout and targeted retries');
})().catch(error=>{console.error(error);process.exitCode=1;});
