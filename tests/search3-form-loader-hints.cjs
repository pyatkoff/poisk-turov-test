'use strict';
// Exercise the production form compiler without a network or a browser.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {initialFormWork,formHandoff}=require('../scripts/build/search3-js/result-views.cjs');
const {homeForm,projectLanding,navigationForm}=require('../scripts/build/search3-js/visual-entry.cjs');
const {directDestination}=require('../scripts/build/search3-js/live-views.cjs');
// The waiting view belongs to home. Direct search must still fetch resorts,
// debounce lookups and display a genuine country error outside the picker.
{
 const source=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8');
 assert.throws(()=>directDestination(source),/LIVE entry guard/);
 const live=source.replace(/const homeFormOnly=[^;]+;/,
  "if(window.V2_CONFIG.search3FormOnly)throw Error('Search3 LIVE build mismatch');const homeFormOnly=false;");
 const entry=directDestination(live);
 assert(!entry.includes('homeDestinationWaitingForCatalogue'));
 assert(entry.includes('if(false||!countryNames[country]||q.length<2)'));
 assert(entry.includes('if(!false&&!Array.isArray(data.catalog.regions[destinationChoice.country]))loadResorts'));
 assert(entry.includes('const waiting=false;'));
 assert.throws(()=>directDestination(live.replace('homeFormOnly&&!catalogReady&&Boolean(catalogDeparture)','!catalogReady')),/LIVE controller boundary/);
 assert.throws(()=>directDestination(live+'\nconst alias=homeDestinationWaitingForCatalogue;'),/review destination waiting callers/);
}
// Only the navigation-only home omits the inventory-dependent button.
// Use its real icon emitter to check the mobile breakpoint and fallback.
{
 const app=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8');
 const landingForm=source=>initialFormWork(source,true);
 const page=landingForm(app);
 assert.throws(()=>landingForm(page),/startup owner/);
 assert.throws(()=>landingForm(app+app),/startup owner/);
 assert.throws(()=>landingForm(app.replace('homeFormOnly||!state.hasSearched||changed','changed')));
 assert.doesNotMatch(page,/case 'budget-adjust-max':/);
 assert.match(page,/case 'apply-budget':/);
 const setup=page.slice(page.indexOf('const hydrate ='),page.indexOf('const esc ='))+
  page.slice(page.indexOf('const phoneIcons=matchMedia('),page.indexOf('if(!window.AnyTourPublicBootstrapV1?.selected)restoreURL(true)'));
 for(const homeFormOnly of [true,false])for(const mobile of [false,true])for(const modern of [false,true]){
  const writes=[],watch={matches:mobile};let widen;
  if(modern)watch.addEventListener=(type,fn,opts)=>{
   assert.equal(type,'change');assert.equal(opts.once,true);widen=fn;
  };
  vm.runInNewContext(setup,{
   homeFormOnly,$$:key=>[{dataset:{icon:'x'},set outerHTML(value){writes.push([key,value]);}}],
   icon:name=>name,matchMedia:query=>{assert.equal(query,'(max-width:760px)');return watch;}
  });
  assert.equal(writes.length,mobile&&modern?0:1);
  if(widen)widen();
  assert.deepEqual(writes,[['#search-form [data-icon]','x']]);
 }
 assert.match(page,/function showModal\([^)]*\)\{hydrate\('#modal \[data-icon\]'\);/);
 assert(!page.includes('budget-recovery'));
 const field={setAttribute(k,v){this[k]=v}};
 const ctx={catalogReady:false,catalogError:'',publicUrlFailure:null,currentDraftDestination(){throw Error("unexpected second draft read")},
  $:key=>key==='#country'?field:null,document:{createElement(){throw Error('error region needed')}}};
 const error=page.slice(page.indexOf('function renderCatalogError('),page.indexOf('const normalizeSearch='));
 vm.runInNewContext(error,ctx);
 ctx.renderCatalogError(false,[]);assert.equal(field['aria-busy'],'true');
 ctx.catalogReady=true;ctx.renderCatalogError(false,[]);assert.equal(field['aria-busy'],'false');
 assert.throws(()=>ctx.renderCatalogError(true,[]),/error region needed/);
 assert.throws(()=>ctx.renderCatalogError(false,[123]),/error region needed/);
 assert.throws(()=>landingForm(app+'\nrenderCatalogError(true);'),/catalog error callers/);
 assert.throws(()=>landingForm(app.replace('let formatter;', 'let formatter=sideEffect();')),/review lazy formatters/);
 ctx.catalogError='failed';assert.throws(()=>ctx.renderCatalogError(false,[]),/error region needed/);
}
// The landing route can open another picker over a destination or guest
// picker. Its Back button must retain the original form snapshot and focus.
{
 const app=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8');
 const home=initialFormWork(app,true);
 assert.throws(()=>initialFormWork(app.replace('if(committed===false||!homeFormOnly)','if(!committed)'),true));
 assert.throws(()=>initialFormWork(app.replace('if(started)focusSubmittedResults();','focusSubmittedResults();'),true));
 function snapshot(source,modalType){
  const back={setAttribute(name,value){this[name]=value}},body={
   innerHTML:'<button>Выбрать</button>',scrollTop:64,contains:()=>true,getBoundingClientRect:()=>({top:20})
  };
  const trigger={getBoundingClientRect:()=>({top:58})},footer={innerHTML:'Готово',hidden:false};
  const nodes={'#modal':{className:'form-picker'},'#modal-body':body,'#modal-title':{textContent:'Выбор'},
   '#modal-kicker':{textContent:''},'#modal-footer':footer,'#modal-back':back,'#modal-back-label':{}};
  const ctx={modalType,modalHistory:[],gallery:{},selectedOffer:null,document:{activeElement:trigger},
   actionTrigger:trigger,$:key=>nodes[key],uiRoute:()=>({type:modalType,query:'Rixos'}),
   focusReference:element=>{assert.equal(element,trigger);return {top:30};},
   restoreFocus:focus=>assert.equal(focus.top,30),syncDestinationViewport(){}};
  vm.runInNewContext(source.slice(source.indexOf('function updateModalBack('),source.indexOf('function showModal(')),ctx);
  const step=ctx.captureModalStep(nodes['#modal']);
  ctx.modalHistory.push(step);ctx.updateModalBack();
  assert.equal(back['aria-label'],'Назад');assert.equal(back.title,'Назад: Выбор');
  ctx.modalHistory.pop();body.scrollTop=0;footer.hidden=true;
  ctx.restoreModalStepSnapshot(step);ctx.restoreModalStepFocus(step);
  assert.equal(body.scrollTop,72);assert.equal(footer.hidden,false);assert.equal(back.hidden,true);
  return JSON.parse(JSON.stringify(step));
 }
 for(const type of ['destination','guests'])assert.deepEqual(snapshot(home,type),snapshot(app,type));
}
const expectedIcons=new Map();
// Keep literal picker icons as well as each icon dynamically read from
// a form or a dialog. Other controllers must retain the complete table.
{
 const read=name=>fs.readFileSync(path.resolve(__dirname,'../v2/visual-search',name),'utf8');
 const page=initialFormWork(formHandoff(read('app.js')),true);
 const html=read('index.html'),php=read('entry-v1.php');
 const slim=projectLanding(page,html,php);
 // The projection must not alter writes, the query handoff, URL state
 // from history, or an unreviewed controller that can own a result.
 const writes=code=>code.match(/\bstate\.hasSearched\s*=[^=][^;]*/g);
 assert.deepEqual(writes(slim),writes(page));
 assert(!slim.match(/(?<!\.)\bstate\.hasSearched\b(?!\s*=[^=])/));
 assert(slim.includes('searchURLParameters(true)'));
 const unknown=page.replace('hasSearched:false','hasSearched:true');
 assert.notEqual(unknown,page);
 assert.equal(projectLanding(unknown,html,php),unknown);
 const table=s=>vm.runInNewContext(s.slice(s.indexOf('const paths ='),s.indexOf('const scrollBehavior='))+'paths');
 const full=table(page),kept=table(slim);
 const keys=new Set(['search','x','check','image','back','arrow']);
 for(const fragment of html.match(/<(form|dialog) id="(?:search-form|modal)"[\s\S]*?<\/\1>/g))
  for(const [,name]of fragment.matchAll(/data-icon="([a-z]+)"/g))keys.add(name);
 assert.deepEqual(Object.keys(kept).sort(),[...keys].sort());
 for(const name of keys)assert.equal(kept[name],full[name],name);
 assert.equal(Object.keys(full).length-keys.size,8);
 for(const [name,svg]of Object.entries(full))expectedIcons.set(name,{svg,home:keys.has(name)});
 assert.equal(projectLanding(page+"icon('heart')",html,php),page+"icon('heart')");
 assert.equal(projectLanding(page,html.replace('data-icon="x"','data-icon="info"'),php),page);
 assert.equal(projectLanding(page,html,php.replace('data-icon="[-a-z]+"','data-icon="food"')),page);
 assert.equal(projectLanding(page,html,php+'\n// unrelated change'),slim);
}
// The split controller hydrates the remaining icons before rendering a
// result. An ordinary first observer delivery needs no second layout read.
{
 const app=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8');
 const compiler=fs.readFileSync(path.resolve(__dirname,'../scripts/build/search3-js/result-views.cjs'),'utf8');
 const mount=compiler.slice(compiler.indexOf(' function mount('),compiler.indexOf(' function load(){return prepare()'));
 const projected=initialFormWork(app+'\n'+mount);
 assert.match(projected,/function mount\(\[renderer,\.\.\.activate\]\)\{hydrate\('\[data-icon\]'\);/);
 const start=projected.indexOf('function updateCompactSearch(');
 const end=projected.indexOf('\n})();',start);
 let observed,scheduled=0,reads=0;
 const bar={hidden:true},search={getBoundingClientRect(){reads++;return {bottom:114}}};
 const ctx={emptyInitialForm:true,homeFormOnly:false,location:{search:'',hash:''},history:{state:null},innerWidth:390,
  compactSearchFrame:0,state:{hasSearched:false},document:{documentElement:{style:{}}},addEventListener(){},
  $:selector=>selector==='#compact-search'?bar:search,requestAnimationFrame:()=>++scheduled,
  IntersectionObserver:class{constructor(fn){observed=fn}observe(node){assert.equal(node,search)}}};
 vm.runInNewContext(projected.slice(start,end),ctx);
 observed([{boundingClientRect:{bottom:114}}]);assert.equal(reads,0);assert.equal(scheduled,0);
 observed([{boundingClientRect:{bottom:88}}]);assert.equal(scheduled,1);
 const painted=[];
 ctx.hydrate=selector=>painted.push(selector);
 ctx.document.body={classList:{toggle(){}}};
 ctx.document.documentElement.style={setProperty(){},removeProperty(){}};
 ctx.updateCompactSearch(true);assert.deepEqual(painted,[]);
 search.getBoundingClientRect=()=>({bottom:80});
 ctx.updateCompactSearch(true);assert.deepEqual(painted,['#compact-search [data-icon]']);

}
// The public entry and the home page use the same search-as-you-type
// projection. Time spent rendering the pending state counts as typing time.
{
 const app=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8');
 const compiler=fs.readFileSync(path.resolve(__dirname,'../scripts/build/search3-js/result-views.cjs'),'utf8');
 const mount=compiler.slice(compiler.indexOf(' function mount('),compiler.indexOf(' function load(){return prepare()'));
 for(const home of [true,false]){
  const source=initialFormWork(app+'\n'+mount,home);
  const input={value:''},timers=new Map(),paint=[],history=[],typing=[],saved=[];
  const ctx={AbortController,$:()=>input,destinationChoice:{country:'4'},catalogLoadGeneration:1,
   countryNames:{4:'Турция'},destinationLookup:{},destinationCountryList:false,destinationRequest:null,
   destinationTimer:null,destinationHotelPageSize:8,destinationHotels:new Map(),
   rememberUIRoute:()=>saved.push(input.value),homeDestinationWaitingForCatalogue:()=>false,renderDestination:inputOnly=>{paint.push(timers.size);typing.push(inputOnly===true)},
   clearTimeout(key){timers.delete(key)},setTimeout(fn,delay){timers.set(fn,delay);return fn}};
  const slice=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>=0&&j>i,a);return source.slice(i,j);};
  vm.runInNewContext(slice('function cancelDestinationLookup(','function syncDestinationViewport(')+
   slice('function lookupDestination(','function appliedDestination('),ctx);
  for(const [text,ms] of [['R',null],['Ri',100],['Rix',100],['Rixo',100],['Rixos',60],['Rixos ',60],['Rixos B',60]]){
   input.value=text;ctx.lookupDestination(100);
   assert.deepEqual([...timers.values()],ms===null?[]:[ms]);history.push(ctx.destinationRequest);
  }
  assert.deepEqual(saved,['Rixos '],'save untrimmed input without repainting or restarting the timer');
  assert.equal(history[4],history[5]);
  assert(history[4].signal.aborted);
  assert.deepEqual(paint,[0,1,1,1,1,1]);
  input.value='Belek';ctx.lookupDestination(0);
  assert.deepEqual([...timers.values()],[0]);
  assert.deepEqual(typing,[false,true,true,true,true,true,false],'only pending keyboard searches skip selection paint');
  const explicit=ctx.destinationRequest;
  ctx.lookupDestination(100);
  assert(explicit.signal.aborted&&ctx.destinationRequest!==explicit,'same raw query can request a fresh result');
 }
}
const controls=['openDates','openDeparture','openDestination','openGuests','openNights','openMeals','openBudget','commitSearchDraft'];
const fixture=`(()=>{
 const homeFormOnly=window.AnyTourPublicConfigV1?.valid===true&&window.V2_CONFIG?.search3FormOnly===true;
 const omitCalendarPrices=homeFormOnly;
 const nextSearchForm=$('#search-form[data-next-inline-pickers]');
 function openInlineSearchPicker(type,trigger,restore){}
 function closeInlineSearchPicker({focus=false,handoff=false,fromHistory=false}={}){}
 ${controls.map(name=>'function '+name+'(){}').join(' ')}
 window.controls=[${controls.join(',')}];
 function createPresentationLoader(owner,source,errors,async=false){
 let load=null;
 return ()=>{return load??=owner();};
 }
 const unused=createPresentationLoader(()=>window.read('unused'),window.read('argument'));
 const used=createPresentationLoader(()=>window.read('used'));
 window.open=used;
})();`;
async function check(source,expected,pruned){
 const actions=[],window={AnyTourPublicConfigV1:{valid:true},V2_CONFIG:{search3FormOnly:true},read:key=>actions.push(key)};
 const code=await homeForm(source,'owner');
 assert.equal(code.includes('unused'),!pruned);
 vm.runInNewContext(code,{window,$:()=>null});
 assert.deepEqual(actions,expected);
 window.open();window.open();
 assert.deepEqual(actions,[...expected,'used']);
}
(async()=>{
 await check(fixture,['argument'],true);
 await check(fixture.replace('let load=null;','let load=null;window.read("eager");'),['argument','eager','eager'],false);
 await check(fixture.replace('async=false','async=window.read("default")'),['argument','default','default'],false);
 await check(fixture.replace('window.open=used;','window.open=used;window.factory=createPresentationLoader;'),['argument'],false);
 const root=path.resolve(process.argv[2]||'v2','visual-search');
 for(const name of ['app','entry-app-v1','public-app-v1','home-form-v1','search-form-v1']){
  const code=fs.readFileSync(path.join(root,name+'.js'),'utf8');
  assert.equal(code.includes('applied-main'),name!=='home-form-v1',name+' applied results summary');
  // The navigation helper still accepts the optional afterSubmit hook.
  // Check its complete bytes, then verify the app never registers that hook.
  if(name==='home-form-v1'){
   const lifecycle=fs.readFileSync(path.resolve(__dirname,'../v2/prototype-search/search-lifecycle-v1.js'),'utf8');
   const header=code.slice(0,code.indexOf('\n')+1);
   const prefix=await navigationForm(header,lifecycle);
   assert(prefix.includes('/* Search3 navigation */')&&code.startsWith(prefix));
   assert(!code.slice(prefix.length).includes('afterSubmit'));
  }else assert(code.includes('afterSubmit'));
  for(const marker of ['#messenger-return','scheduleCompactSearch','К отелю','continue-hotel-offer','roomDisclosure'])
   assert.equal(code.includes(marker),name!=='home-form-v1',name+' result-only control '+marker);
  for(const [key,{svg,home}]of expectedIcons)
   assert.equal(code.includes(svg),home||name!=='home-form-v1',name+' icon '+key);
  if(name==='public-app-v1')assert.doesNotMatch(code,/#fixture-description|anytour:data-status/);
  if(name==='public-app-v1'||name==='entry-app-v1'||name==='home-form-v1'){
   assert.equal(code.includes('class="secondary" data-action="retry-countries">Повторить загрузку направлений'),name==='home-form-v1',
    name+' landing destination waiting view');
   assert(code.includes('class="text-button" data-action="retry-countries"')&&code.includes('retry-resorts'),name+' catalog recovery');
  }
  if(name==='entry-app-v1'||name==='home-form-v1'){
   for(const helper of ['syncDestinationViewport','rememberUIRoute','hotelCountText','countMatchingHotels','paintGeneratedRoots'])
    assert(!code.includes('function '+helper+'('),name+' callback '+helper);
   assert(code.includes('#budget-error')&&code.includes('#budget-summary')&&code.includes('#meal-result-preview'));
   for(const marker of ['#filter-budget-error','excludedOfferCount','budget-recovery'])
    assert.equal(code.includes(marker),name==='entry-app-v1',name+' result controls '+marker);
  }
  if(name==='home-form-v1'){
   const dialogs=[...code.matchAll(/\bshowModal\("([^"]+)"/g)].map(m=>m[1]);
   assert.deepEqual([...new Set(dialogs)].sort(),['budget','child-age','dates','departure','destination','destination-replace','guests','meals','nights']);
   assert(code.includes('--compact-search-clearance'),'initial compact bar reset');
   assert(code.includes('pageshow'),'return from a search on the landing form');
   assert.deepEqual(code.match(/\.hasSearched[^,;)]+/g),Array(4).fill('.hasSearched=!1'));
   assert(!code.includes('Изменить поиск'),'landing form never edits a local results page');
   const icons=[...code.matchAll(/\bicon\("([a-z]+)"\)/g)].map(m=>m[1]);
   const dynamic=code.replace(/\bicon\("[a-z]+"\)/g,'').match(/\bicon\([^)]+\)/g);
   assert.equal(dynamic?.length,1);
   assert.match(dynamic[0],/^icon\([\w$]+\.dataset\.icon\)$/);
   assert.deepEqual([...new Set(icons)].sort(),['arrow','back','check','image','search','x']);
  }
  assert.equal(code.includes('#modal [data-icon]'),name==='home-form-v1'||name==='entry-app-v1',name+' initial icons');
  for(const marker of ['flightPickerSrc','Hotel details load timed out','Offer list load timed out'])
   assert.equal(code.includes(marker),!name.endsWith('-form-v1'),name+' '+marker);
 }
 console.log('PASS navigation-only forms drop unused loaders, preserving reachable calls, eager effects and result/fallback owners');
})().catch(error=>{console.error(error);process.exitCode=1;});
