'use strict';
// Exercise the production form compiler without a network or a browser.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {initialFormWork,formHandoff}=require('../scripts/build/search3-js/result-views.cjs');
const {homeForm,homeIcons}=require('../scripts/build/search3-js/visual-entry.cjs');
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
  page.slice(page.indexOf("hydrate(homeFormOnly?'#modal [data-icon]'"),page.indexOf('if(!window.AnyTourPublicBootstrapV1?.selected)restoreURL(true)'));
 for(const homeFormOnly of [true,false])for(const mobile of [false,true])for(const modern of [false,true]){
  const writes=[],watch={matches:mobile};let widen;
  if(modern)watch.addEventListener=(type,fn,opts)=>{
   assert.equal(type,'change');assert.equal(opts.once,true);widen=fn;
  };
  vm.runInNewContext(setup,{
   homeFormOnly,$$:key=>[{dataset:{icon:'x'},set outerHTML(value){writes.push([key,value]);}}],
   icon:name=>name,matchMedia:query=>{assert.equal(query,'(max-width:760px)');return watch;}
  });
  assert.equal(writes.length,mobile&&modern?1:2);
  if(widen)widen();
  const first=homeFormOnly?'#modal [data-icon]':'#modal [data-icon],#compact-search [data-icon]';
  assert.deepEqual(writes,[[first,'x'],['#search-form [data-icon]','x']]);
 }
}
const expectedIcons=new Map();
// Keep literal picker icons as well as each icon dynamically read from
// a form or a dialog. Other controllers must retain the complete table.
{
 const read=name=>fs.readFileSync(path.resolve(__dirname,'../v2/visual-search',name),'utf8');
 const page=initialFormWork(formHandoff(read('app.js')),true);
 const html=read('index.html'),php=read('entry-v1.php');
 const slim=homeIcons(page,html,php);
 const table=s=>vm.runInNewContext(s.slice(s.indexOf('const paths ='),s.indexOf('const scrollBehavior='))+'paths');
 const full=table(page),kept=table(slim);
 const keys=new Set(['search','x','check','image','back','arrow']);
 for(const fragment of html.match(/<(form|dialog) id="(?:search-form|modal)"[\s\S]*?<\/\1>/g))
  for(const [,name]of fragment.matchAll(/data-icon="([a-z]+)"/g))keys.add(name);
 assert.deepEqual(Object.keys(kept).sort(),[...keys].sort());
 for(const name of keys)assert.equal(kept[name],full[name],name);
 assert.equal(Object.keys(full).length-keys.size,8);
 for(const [name,svg]of Object.entries(full))expectedIcons.set(name,{svg,home:keys.has(name)});
 assert.equal(homeIcons(page+"icon('heart')",html,php),page+"icon('heart')");
 assert.equal(homeIcons(page,html.replace('data-icon="x"','data-icon="info"'),php),page);
 assert.equal(homeIcons(page,html,php.replace('data-icon="[-a-z]+"','data-icon="food"')),page);
 assert.equal(homeIcons(page,html,php+'\n// unrelated change'),slim);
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
  for(const [key,{svg,home}]of expectedIcons)
   assert.equal(code.includes(svg),home||name!=='home-form-v1',name+' icon '+key);
  if(name==='home-form-v1'){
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
