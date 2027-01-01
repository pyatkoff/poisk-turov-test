'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm'),zlib=require('node:zlib');
const {compile,groupBlockConstants,privateFunctionBindings,stylesheetInventory}=require('../scripts/build/search3-js/visual-entry.cjs');
const {parsed}=require('../scripts/build/search3-js/compact.cjs');
const {compactFormDeclarations,printCSS,parsed:parsedCSS}=require('../scripts/build/search3-js/compact-css.cjs');
const root=path.resolve(process.argv[2]||'v2'),manifest=JSON.parse(fs.readFileSync(path.join(root,'visual-search/asset-size.json')));
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
// The whole-site archive keeps the public variants outside the review graph.
const overlay=path.join(root,'visual-search/live-artifacts');
if(fs.existsSync(overlay)){
 const expected=['search3-local-db-provider-v1.js',...['entry-app-v1.js','entry-bootstrap-v1.js','entry-styles-v1.css',
  'public-app-v1.js','public-bootstrap-v1.js','public-calendar-receipt-v1.js','public-data-v1.js',
  'public-profiles-v1.js','result-styles-v2.js'].map(name=>'visual-search/'+name)];
 assert.deepEqual(fs.readdirSync(overlay,{recursive:true}).sort(),['visual-search',...expected].sort());
 for(const file of expected){
  const filename=path.join(overlay,file);
  assert(fs.lstatSync(filename).isFile());
  const code=fs.readFileSync(filename,'utf8');
  if(file.endsWith('.js'))new vm.Script(code,{filename:file});
  else parsedCSS(code);
  if(!file.endsWith('bootstrap-v1.js')&&!file.startsWith('search3-local-'))
   assert.match(code,/^\/\* Search3 [a-z]+ [a-f0-9]{64} /,file);
 }
 require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,'search3-suggestion-isolation.cjs'),root,overlay],{stdio:'inherit'});
}
for(const file of manifest.files){
 const code=fs.readFileSync(path.join(root,file.target));assert.equal(hash(code),file.sha256,file.target+' exact served bytes');
 assert.equal(code.length,file.served);assert(file.served<=file.raw,'no raw growth');new vm.Script(code.toString(),{filename:file.target});
}
assert(manifest.totals.live.gzip_after<manifest.totals.live.gzip_before*0.90,'measurable initial transfer reduction');
assert.deepEqual(manifest.graphs.live,require('../scripts/build/search3-js/visual-entry.cjs').inventory(root).live,'source order/dependencies unchanged');
assert.deepEqual(manifest.graphs.ondemand,['./offer-list-v1.js','./hotel-details-v1.js','./flight-picker-ui-v1.js']);
for(const src of manifest.graphs.ondemand)assert(!manifest.graphs.live.includes(src)&&!manifest.graphs.offline.includes(src),'cold owner is absent from both initial graphs');
for(const name of ['live','offline'])for(const key of ['raw','served','gzip_before','gzip_after'])assert.equal(manifest.totals['complete_'+name][key],manifest.totals[name][key]+manifest.totals.ondemand[key],'full-load bytes include the cold owner');
// The existing JS graph remains unchanged; actual visual stylesheets have their
// own exact byte/AST accounting, rather than being counted as executable files.
assert.equal(manifest.css.schema,1);
assert.match(manifest.css.policy,/styles.css also removes overridden declarations/);
assert.deepEqual(manifest.css.graphs,stylesheetInventory(root));
assert.deepEqual(manifest.css.files.map(file=>file.src),['./styles.css','./mobile-controls-v1.css','../site-header-v2.css']);
for(const file of manifest.css.files){
 const readable=fs.readFileSync(path.resolve(__dirname,'../v2',file.source)),served=fs.readFileSync(path.join(root,file.target));
 assert.equal(hash(readable),file.source_sha256,file.source+' exact readable owner');
 assert.equal(hash(served),file.sha256,file.target+' exact served stylesheet');
 assert.equal(readable.length,file.raw);assert.equal(served.length,file.served);
 assert.equal(zlib.gzipSync(readable,{level:9}).length,file.gzip_before);
 assert.equal(zlib.gzipSync(served,{level:9}).length,file.gzip_after);
 assert(file.served<=file.raw,'no served stylesheet growth');
 const printed=printCSS(readable.toString());
 assert.deepEqual(parsedCSS(printed),parsedCSS(readable.toString()),file.target+' exact initial print');
 assert.equal(printCSS(readable.toString()),printed,'stylesheet printing deterministic');
 const full=file.target==='visual-search/styles.css';
 const expected=full?compactFormDeclarations(printed):printed;
 assert.equal(served.toString(),expected,file.target+' only the permitted cascade reduction');
 if(full)assert.equal(compactFormDeclarations(expected),expected,'full sheet optimization is stable');
}
// The public site keeps its already compact header. The offline LIVE builder
// retains MAIN's readable header. Check each whole trio, just as PHP does.
{
 const [full,mobile,header]=manifest.css.files;
 const critical=fs.readFileSync(path.join(root,'visual-search/initial-form-v1.css'),'utf8');
 const lines=critical.split('\n',2);
 for(const owner of [header.sha256,header.source_sha256]){
  const trio=[full.sha256,mobile.sha256,owner].map(h=>h.slice(0,12)).join(' ');
  assert(lines.includes('/* Search3 '+trio+' */'),'missing verified first paint CSS trio '+trio);
 }
}
for(const key of ['raw','served','gzip_before','gzip_after'])assert.equal(manifest.css.totals.initial[key],manifest.css.files.reduce((sum,file)=>sum+file[key],0),'initial CSS totals include the canonical shared header transfer');
assert(manifest.css.totals.initial.served<manifest.css.totals.initial.raw,'actual initial stylesheet bytes reduced');
assert(manifest.css.totals.initial.gzip_after<manifest.css.totals.initial.gzip_before,'actual stylesheet local gzip reduced');
// Escaped selectors, media conditions, calc/custom-property token spacing and
// quoted punctuation must survive ordinary whitespace/comment removal.
const cssProbe=String.raw`/*! @license AnyTour stylesheet probe */
@media (max-width: 760px) {
 .hotel\:title > [data-label="Два слова"] {
  --tokens: red/**/blue;
  width: calc(100% - 2px);
  content: "a ; b { c }";
 }
}`;
const printedCSSProbe=printCSS(cssProbe);
assert.deepEqual(parsedCSS(printedCSSProbe),parsedCSS(cssProbe),'syntax-sensitive CSS tokens remain exact');
assert(printedCSSProbe.includes('/*! @license AnyTour stylesheet probe */'),'protected bang notice retained');
assert(printedCSSProbe.includes('--tokens: red/**/blue'),'raw custom-property token boundary retained');
assert(printedCSSProbe.includes('calc(100% - 2px)'),'calc spacing retained');
assert.equal(printCSS(cssProbe),printedCSSProbe,'CSS probe output deterministic');
for(const notice of ['/* Copyright AnyTour */','/* @license AnyTour */','/*# sourceMappingURL=visual-search.css.map */']){
 const protectedCSS=notice+'\n.x { color: red; }\n';
 assert.equal(printCSS(protectedCSS),protectedCSS,'protected ordinary notice keeps its exact position and asset bytes');
}
// Exercise syntax-sensitive cases independently from the application fixtures:
// global/API names, function.name/length, numeric and Unicode keys, __proto__,
// side-effect order, signed zero, direct eval, labels and tagged template raw text.
const probe=String.raw`/*! Copyright AnyTour */
var publicValue=7;var result;
(function(){
 let calls=[];function api(first,second){calls.push(first);return second;}
 const key='__proto__',short={ [key]:23 },plain={__proto__:null,'4':'numeric','Питание':'AI'};
 const tagged=(parts,...values)=>[parts.raw,parts,values];
 const raw=tagged\`escaped\\n\${publicValue}\`;
 let observed='';outer:for(let n=0;n<3;n++){if(n===1)continue outer;observed+=n;}
 function evalScope(){let named=41;return eval('named+1');}
 result={api:api(1,2),calls,name:api.name,arity:api.length,keys:Object.keys(plain),short:short[key],proto:Object.getPrototypeOf(plain)===null,negative:Object.is(-0,-0),raw,observed,eval:evalScope(),publicValue};
})();`;
async function disabledSourceAPI(file){
 const window={Search3CanonicalProfilesV1:{create(){return {}}},crypto:{getRandomValues(a){a[0]=4;return a;}},
  V2_CONFIG:Object.freeze({andromedaApi:null,andromedaQuoteApi:null})};
 vm.runInNewContext(fs.readFileSync(path.join(root,file),'utf8'),{window,URL,setTimeout,clearTimeout,structuredClone});
 const adapter=window.AnyTourPrototypeData;
 assert(Object.isFrozen(adapter));
 // Inlining price helpers must not duplicate reads or treat a zero fuel
 // surcharge as absent. Exercise both the shared and public adapters.
 const reads=[];
 const flight={get price(){reads.push('price');return {get value(){reads.push('value');return '125000'}}}};
 assert.equal(adapter.variantPrice(null,flight),125000);
 assert.deepEqual(reads,['price','value']);
 assert.equal(adapter.variantPrice(null,{price:0}),null);
 const tour={get fuelCharge(){reads.push('tour');return 3000}};
 assert.equal(adapter.fuel(tour,{fuelCharge:{value:0}}),0);
 assert.equal(adapter.fuel(tour,{fuelCharge:''}),null);
 assert.equal(adapter.fuel(tour,{}),3000);
 assert.deepEqual(reads,['price','value','tour']);
 const api=Reflect.ownKeys(adapter).map(k=>[k,typeof adapter[k],adapter[k]?.name,adapter[k]?.length]);
 if(file===manifest.liveData.target){
  // Loading the wrong tour bundle must never run a check or poison a retry.
  let calls=0;
  await assert.rejects(adapter.quote({}),/Selected adapter mismatch/);
  window.AnyTourSelectedViewV1={adapterVersion:'stale',createAdapter(){calls++;}};
  await assert.rejects(adapter.verifyAnexPackage({}),/Selected adapter mismatch/);
  assert.equal(calls,0);
  vm.runInNewContext(fs.readFileSync(path.join(root,manifest.tourView.target),'utf8'),{window});
  assert.equal(window.AnyTourSelectedViewV1.adapterVersion,manifest.liveData.onDemand.version);
  await assert.rejects(adapter.verifyAnexPackage(null),e=>!e.message.includes('adapter mismatch'));
 }
 for(const offer of [null,{}, {provider:'andromeda',raw:{quoteRequired:true}}]){
  assert.equal(adapter.hasAndromedaQuoteAttempt(offer),false);
  await assert.rejects(adapter.verifyAndromeda(offer),e=>e.code==='offer_expired'&&e.retryable===false);
 }
 // A valid base offer still gets validated and cloned. With no endpoint
 // there is no quote attempt and even a supplied flight pair stays unread.
 const generation=adapter.stop(),ref='offer_'+'b'.repeat(64),observed=[];
 const raw={selectionEnabled:false,quoteRequired:true,offerRef:ref,andromedaLocalHotelId:1,
  offer_context:{provider:'andromeda',search_ref:'c'.repeat(64),generation,page:1,offer_ref:ref},
  andromedaSearchParams:{get country(){observed.push('clone');return 4;}},
  get listing_price_ref(){observed.push('listing');return '';}};
 const disabled={provider:'andromeda',raw};
 assert.equal(adapter.hasAndromedaQuoteAttempt(disabled),false);
 const flightPair={get provider(){throw Error('disabled flight pair inspected');}};
 await assert.rejects(adapter.verifyAndromeda(disabled,flightPair),e=>e.code==='offer_expired'&&e.retryable===false);
 assert.deepEqual(observed,['clone','listing','clone','listing']);
 const invalid={get raw(){throw Error('base offer read');}};
 assert.throws(()=>adapter.hasAndromedaQuoteAttempt(invalid),/base offer read/);
 await assert.rejects(adapter.verifyAndromeda(invalid),/base offer read/);
 return {api,continued:await adapter.continueSearch(),stopped:adapter.stop()};
}
(async()=>{
 const {liveApp,tourView,entryApp,resultView}=manifest;
 const full=manifest.files.find(f=>f.target==='visual-search/app.js');
 for(const part of [liveApp,tourView,entryApp,resultView]){
  const body=fs.readFileSync(path.join(root,part.target));
  assert.equal(part.source_sha256,full.source_sha256);
  assert.equal(hash(body),part.sha256);
  assert.equal(body.length,part.served);
  assert.equal(zlib.gzipSync(body,{level:9}).length,part.gzip);
  new vm.Script(body.toString(),{filename:part.target});
 }
 const {deferred}=liveApp.onDemand;
 assert.deepEqual(deferred,['prototype-search/messenger-context-v1.js','prototype-search/messenger-flow-v1.js']);
 const units=deferred.map(target=>fs.readFileSync(path.join(root,target),'utf8'));
 const selected=fs.readFileSync(path.join(root,tourView.target),'utf8');
 assert(selected.startsWith(units.join('\n;\n')+'\n;\n'),'use exact messenger owners in order');
 const parents=[full.target,'visual-search/public-config-v1.js','visual-search/live-bridge.js',manifest.liveData.target,manifest.contact.target,...deferred,tourView.target];
 const liveCode=fs.readFileSync(path.join(root,liveApp.target),'utf8');
 assert(liveCode.startsWith('/* Search3 liveapp '+parents.map(name=>hash(fs.readFileSync(path.join(root,name)))).join(' ')+' */\n'));
 assert(liveCode.includes(tourView.sha256.slice(0,12)));
 assert.equal(liveApp.onDemand.target,tourView.target);
 assert(liveApp.gzip<full.gzip_after*.82,'reduce the initial app by at least 18%');
 const total=full.gzip_after+units.reduce((bytes,code)=>bytes+zlib.gzipSync(code,{level:9}).length,0);
 // The selected view now includes the eight offer-only transport methods.
 // Charge both halves to the same budget, including the previous 35,491 B
 // adapter. Also cap the initial half and check every deferred export.
 assert(liveApp.gzip+tourView.gzip+manifest.liveData.gzip<total*1.02+35491,'limit total cost including selected tours');
 assert(manifest.liveData.gzip<28000&&entryApp.gzip<47000,'keep selected operations out of the empty form');
 const adapter=manifest.liveData.onDemand;
 assert.equal(adapter.target,tourView.target);
 const target={};vm.runInNewContext(selected,{window:target});
 assert.equal(adapter.version,target.AnyTourSelectedViewV1.adapterVersion);
 assert.equal(typeof target.AnyTourSelectedViewV1.createAdapter,'function');
 for(const name of ['quote','flights','verifyAnexFlights','verifyAnexAdditional','verifyAnexConcrete','verifyAnexPackage','messengerHandoff','expandAnexGroup']){
  assert(adapter.moved.includes(name),name);
 }
 for(const name of ['init','calendarPrices','search','stop','requireOfferMeals','lookupHotels'])assert(!adapter.moved.includes(name),name);
 // The clean entry can only pair with its own controller, filters and
 // renderer. Bound initial savings and the total cost after activation.
 const entry=fs.readFileSync(path.join(root,entryApp.target),'utf8');
 for(const form of [entry,fs.readFileSync(path.join(root,manifest.home.target),'utf8')]){
  assert(form.includes('[data-search3-early]'),'respect ready field handoff');
  assert(!form.includes('#fixture-description')&&!form.includes('anytour:data-status'),'skip preview-only descriptions');
 }
 assert(fs.readFileSync(path.join(root,full.target),'utf8').includes('#fixture-description'),'preserve prototype tools');
 const result=fs.readFileSync(path.join(root,resultView.target),'utf8');
 const panel=fs.readFileSync(path.join(root,'visual-search/filter-panel-v1.js'),'utf8');
 const flightOwner=fs.readFileSync(path.join(root,'visual-search/flight-picker-v18.js'),'utf8');
 assert.equal(entryApp.target,'visual-search/entry-app-v1.js');
 assert.equal(resultView.target,'visual-search/result-view-v5.js');
 assert.equal(tourView.target,'visual-search/tour-view-v4.js');
 // Existing tabs still request the previous generation by filename.
 // Neither new controller may accidentally send them to a changed module.
 for(const code of [liveCode,entry]){
  assert(code.includes('tour-view-v4.js'));
  assert.doesNotMatch(code,/(?:tour|result)-view-v[123]\.js/);
 }
 assert(entry.includes('result-view-v5.js'));
 assert.equal(entryApp.onDemand.target,resultView.target);
 assert(entry.startsWith('/* Search3 entryapp '+[liveApp.sha256,hash(panel),hash(flightOwner),resultView.sha256].join(' ')+' */\n'));
 assert(result.startsWith(panel+'\n;\n'+flightOwner+'\n;\n'));
 assert(!entry.includes('AnyTourFlightPickerV18'));
 const resultContext={window:{}};
 vm.runInNewContext(result,resultContext);
 assert.equal(typeof resultContext.window.AnyTourFlightPickerV18.pairSummary,'function');
 assert.equal(resultContext.window.AnyTourFlightDisplayV1.calendarDay('2026-10-13'),'2026-10-13');
 assert.equal(resultContext.window.AnyTourResultViewV1.version,entryApp.onDemand.version);
 assert(entry.includes(resultView.sha256.slice(0,12)));
 assert(entry.includes(entryApp.onDemand.version)&&result.includes(entryApp.onDemand.version));
 assert(!entry.includes('result-view-v4.js'));
 assert(entry.includes('Количество отелей появится вместе с результатами.'));
 assert(!entry.includes('Ближайшая цена среди загруженных туров'));
 assert(result.includes('Ближайшая цена среди загруженных туров'));
 for(const name of ['updateMealCounts','renderMealInventory','renderBudgetInventory','minimumHotelOfferTotal',
  'countMatchingHotels','matchingHotelPlan','countFacetOptions','facetCountPlan','createResultPanel','renderReadyResults','renderResultCards','renderHotelDetails','openFilters','renderGallery','resultModalRoute','anexApplicationReloadRecord','flightDateText','priceNote','offerActionLabel','cardPriceNote','roomLabel'])
  assert(entryApp.onDemand.moved.includes(name),name);
 for(const name of ['openMeals','openBudget','updateBudgetPreview','updateMealPicker','renderResults','renderResultHeadings','refreshResultPickerPreviews','openDates','mergeSearchResults','prepareSearchRun','bootRealData','openGuests'])
  assert(!entryApp.onDemand.moved.includes(name),name);
 assert(entryApp.gzip<liveApp.gzip*.66,'keep initial controller at least a third smaller');
 // Keep the original result budget even though the view now carries the flight display.
 assert(entryApp.gzip+resultView.gzip<(liveApp.gzip+zlib.gzipSync(panel,{level:9}).length)*1.06,
  'limit JS after loading the result page');
 const liveData=manifest.liveData,fullData='prototype-search/data.js';
 const config='visual-search/public-config-v1.js',contents=fs.readFileSync(path.join(root,liveData.target));
 assert.equal(liveData.target,'visual-search/public-data-v1.js');
 assert.equal(hash(contents),liveData.sha256);
 assert.equal(liveData.gzip,zlib.gzipSync(contents,{level:9}).length);
 const pins=[fullData,config].map(name=>hash(fs.readFileSync(path.join(root,name)))).join(' ');
 assert(contents.toString().startsWith('/* Search3 selecteddata '+pins+' */\n'));
 assert(liveData.gzip<manifest.files.find(f=>f.target===fullData).gzip_after*.9);
 assert.deepEqual(await disabledSourceAPI(liveData.target),await disabledSourceAPI(fullData));
 assert(contents.includes('QUOTE_TRANSPORT_UNCONFIRMED'),'retain ANEX diagnostics');
 for(const marker of ['andromedaBranches','QUOTE_CHECKPOINT_CHANGED','quote_select_flights']){
  assert(fs.readFileSync(path.join(root,fullData)).includes(marker)&&!contents.includes(marker),
   marker+' must only be removed on the disabled public transport');
 }
 // Keep the literal tagged template in this test source despite outer quoting.
 const original=probe.replaceAll('\\`','`').replaceAll('\\${','${');const output=await compile(original);
 function run(code){const context={};vm.runInNewContext(code,context);return JSON.parse(JSON.stringify({result:context.result,publicValue:context.publicValue}));}
 assert.deepEqual(run(output),run(original),'compiler preserves observable JS semantics');assert(output.includes('Copyright AnyTour'),'legal notice retained');
 assert.equal(await compile(original),output,'deterministic output');
 // Names observable through public values or reflection remain intact. Only
 // immediate-IIFE declarations referenced exclusively as callees are eligible.
 const blockProbe=`var result;(()=>{const calls=[];const a=calls.push(3);const [b]=[calls.push(a)];const {c}={c:b};result={calls,a,b,c}})();`;
 const grouped=groupBlockConstants(blockProbe);
 assert(grouped.length<blockProbe.length,'adjacent block const statements share one keyword');
 assert.deepEqual(run(grouped),run(blockProbe),'declaration order, destructuring and side effects are preserved');
 assert.equal(groupBlockConstants(grouped),grouped);
 const temporal='(()=>{const a=b;const b=1;})();';
 assert.throws(()=>run(groupBlockConstants(temporal)),{name:'ReferenceError'});
 const writable='var result;(()=>{let a;let [b]=[3];let c=b++;a=c;result=[a,b,c]})();';
 assert(groupBlockConstants(writable).length<writable.length);
 assert.deepEqual(run(groupBlockConstants(writable)),run(writable));
 assert.throws(()=>run(groupBlockConstants(temporal.replaceAll('const','let'))),{name:'ReferenceError'});
 assert.equal(groupBlockConstants('{let a;/*! keep */let b;}'),'{let a;/*! keep */let b;}');
 for(const bound of ['const a=1;const b=2;', '{const a=1;/*! license */const b=2;}', '{const a=1;let b=2;}', '{const a=1;{const b=2;}}','{const a=1;foo();const b=2;}']){
  assert.equal(groupBlockConstants(bound),bound,'only inner adjacent block declarations may be grouped');
 }
 const privateProbe=`var result,publicApi;(function(){
 function privateOperation(a,b){return a+b;}
 function publicOperation(a){return privateOperation(a,3);}
 function observedOperation(a){return a;}
 const callback=observedOperation;
 result={value:publicOperation(4),callback:callback(5),name:callback.name,arity:callback.length};
 publicApi={publicOperation};})();`;
 const names=code=>privateFunctionBindings(parsed(code).tree);
 assert.deepEqual(names(privateProbe),['privateOperation'],'only unobserved, nonescaping callee is eligible');
 const compact=await compile(privateProbe,{privateFunctions:true});
 assert.deepEqual(run(compact),run(privateProbe),'private shortening preserves returned values and observed API names/arity');
 const apiContext={};vm.runInNewContext(compact,apiContext);assert.equal(apiContext.publicApi.publicOperation.name,'publicOperation');assert.equal(apiContext.publicApi.publicOperation.length,1);
 assert(!compact.includes('function privateOperation('),'private declaration shortened');
 assert(compact.includes('function publicOperation(')&&compact.includes('function observedOperation('),'escaping/observed names retained');
 assert.equal(await compile(privateProbe,{privateFunctions:true}),compact,'private output deterministic');
 assert((await compile(privateProbe)).includes('function privateOperation('),'default name contract unchanged');
 assert((await compile(privateProbe,{privateFunctions:true,preserveFunctions:['privateOperation']})).includes('function privateOperation('),'observed instrumentation name remains available');
 for(const observation of ['privateOperation.name','privateOperation.length','privateOperation.toString()','publicApi=privateOperation','[privateOperation]','{privateOperation}','privateOperation.bind(null)','Reflect.get(privateOperation,"name")']){
  assert.deepEqual(names(privateProbe.replace('result={value:',observation+';result={value:')),[],'observation/escape excludes private binding: '+observation);
 }
 for(const dynamic of ['eval("privateOperation.name")','window["eval"]("privateOperation.name")','Function("return 1")()','callback.caller','callback.callee','new Error().stack']){
  assert.deepEqual(names(privateProbe.replace('result={value:',dynamic+';result={value:')),[],'dynamic lookup/reflection bails out: '+dynamic);
 }
 assert.deepEqual(names(privateProbe.replace('return a+b;','function inner(privateOperation){return privateOperation(1);};return a+b;')),[],'shadow binding keeps names');
 const parameterProbe=privateProbe.replace('(function(){','(function(namespace){').replace('publicApi={publicOperation};})();','namespace.publicApi={publicOperation};})(globalThis);');
 assert.deepEqual(names(parameterProbe),['privateOperation'],'namespace parameter does not expose private callees');
 const parameterOutput=await compile(parameterProbe,{privateFunctions:true});
 assert.deepEqual(run(parameterOutput),run(parameterProbe),'namespace wrapper preserves observable values');
 const parameterContext={};vm.runInNewContext(parameterOutput,parameterContext);
 assert.equal(parameterContext.publicApi.publicOperation.name,'publicOperation');assert.equal(parameterContext.publicApi.publicOperation.length,1);
 assert(!parameterOutput.includes('function privateOperation('),'namespace-private declaration shortened');
 assert.equal(await compile(parameterProbe,{privateFunctions:true}),parameterOutput);
 const argumentProbe=`var result,publicApi,effects=[];(function(namespace){
 function privateOperation(value){effects.push('body');return value;}
 result={value:privateOperation(7),effects};namespace.publicApi={};})((effects.push('argument'),globalThis));`;
 assert.deepEqual(names(argumentProbe),['privateOperation']);
 assert.deepEqual(run(await compile(argumentProbe,{privateFunctions:true})),run(argumentProbe),'wrapper argument side effects retain exact execution order');
 for(const parameter of ['privateOperation','{argument}','argument=1'])assert.deepEqual(names(privateProbe.replace('(function(){','(function('+parameter+'){')),[],'shadow/default/destructuring wrapper keeps names');
 assert.deepEqual(names(privateProbe+'(function(){})();'),[],'multiple wrapper scopes are not mixed');
 const arrowProbe=`var result;(()=>{
  const localArrow=x=>x+5, exposedArrow=x=>x, observedArrow=x=>x, make=x=>x;
  let mutable=x=>x;
  result={v:localArrow(8), exposedArrow, observed:observedArrow.name, length:observedArrow.length,
   x:mutable(0),shadow:(make=>make(2))(value=>value),y:make(1)};
 })();`;
 assert.deepEqual(names(arrowProbe),['localArrow'],'only direct const arrow calls with unobserved names');
 const shortened=await compile(arrowProbe,{privateFunctions:true}),ctx={};
 assert(!shortened.includes('localArrow')&&shortened.includes('mutable'));
 assert.deepEqual(run(shortened),run(arrowProbe));
 vm.runInNewContext(shortened,ctx);
 assert.equal(ctx.result.exposedArrow.name,'exposedArrow');
 assert.deepEqual(names(arrowProbe.replace('result={','eval("");result={')),[]);
 assert.deepEqual(names(arrowProbe.replace('result={','result={fn:localArrow,')),[]);
 const fields='var locationName="Test";var result={locationName:locationName};';
 assert.match(await compile(fields),/\{locationName\}/);
 const setter='var __proto__={ok:1};var temp={__proto__:__proto__};var result=[temp.ok,Object.keys(temp)];';
 assert.deepEqual(run(await compile(setter)),run(setter),'__proto__ must remain a prototype setter');
 const app=manifest.files.find(file=>file.target==='visual-search/app.js');
 assert(app.private_function_bindings.length>200,'actual eligible private app declarations recorded');
 const additional=['tour-controller-v4.js','prototype-search/data.js','search3-local-db-provider-v1.js','visual-search/local-db-parser.js','visual-search/flight-picker-v18.js',
 'visual-search/public-url-v1.js','visual-search/public-bootstrap-v1.js','visual-search/public-config-v1.js',
 'prototype-search/calendar-exact-hotel-v1.js','prototype-search/source-receipt-v1.js'];
 for(const file of manifest.files)if(file!==app){
  if(file.target==='visual-search/public-config-v1.js'){
   // Only direct private calls may change. The exposed helpers keep their names.
   assert.deepEqual(file.private_function_bindings,['receiveForm','startCatalogReads']);
  }
  if(additional.includes(file.target))assert(file.private_function_bindings.length>0,'bounded derived asset records eligible declarations');
  else assert.deepEqual(file.private_function_bindings,[],'assets outside the allowlist retain function names');
 }
 // Observe actual namespace APIs and request/payload/presentation behavior in
 // fresh VMs, without instrumenting or modifying any readable runtime source.
 const apiNames={'visual-search/public-config-v1.js':'AnyTourPublicConfigV1','prototype-search/calendar-exact-hotel-v1.js':'AnyTourPrototypeData',
  'prototype-search/source-receipt-v1.js':'AnyTourPrototypeData','visual-search/public-bootstrap-v1.js':'AnyTourPublicBootstrapV1',
  'visual-search/public-url-v1.js':'AnyTourPublicSearchURLV1','tour-controller-v4.js':'V2TourController','prototype-search/data.js':'AnyTourPrototypeData',
  'search3-local-db-provider-v1.js':'AnyTourLocalDbProviderV1','visual-search/local-db-parser.js':'AnyTourLocalDbProviderV1','visual-search/flight-picker-v18.js':'AnyTourFlightPickerV18'};
 function observeAsset(code,target){
  const events=[],http=[],location={protocol:'https:',hostname:'anytoour.ru',pathname:'/_preview/search3-next-candidate/visual-search/',origin:'https://anytoour.ru',href:'https://anytoour.ru/_preview/search3-next-candidate/visual-search/',search:''};
  const rejectHTTP=()=>{http.push('unexpected');throw Error('no HTTP permitted');};
  const document={cookie:'',addEventListener:type=>events.push('document:'+type),querySelector:()=>null};
  const window={location,V2_CONFIG:{},V2Runtime:{state:{searchId:17},api:rejectHTTP},fetch:rejectHTTP,
   Search3CanonicalProfilesV1:{create:()=>({})},V2LeadSearchContext:{enrichPayload:payload=>payload},addEventListener:type=>events.push('window:'+type)};
  const host={dataset:{}};
  if(target==='visual-search/public-config-v1.js'){
   const config={schemaVersion:1,profile:'live',scenario:'family',publicBase:'/poisk-turov/',resourceBase:'/visual-search/',
    api:'/api-v2.php',leadApi:'/_preview/search3-next-candidate/preview-lead-disabled.php',
    anexApi:'/_preview/search3-anex-candidate/api-anex-search3-preview.php',metrikaCounter:0};
   Object.assign(location,{
    pathname:config.publicBase,search:'?searched=1',href:'https://anytoour.ru/poisk-turov/?searched=1'});
   window.document=document;
   document.currentScript={dataset:{search3PublicConfig:JSON.stringify(config),search3Receive:'separate'},
    nextElementSibling:{addEventListener:type=>events.push('mapper:'+type)}};
  }
  if(apiNames[target]==='AnyTourPrototypeData'&&target!=='prototype-search/data.js'){
   document.getElementById=id=>id==='results'?host:null;
   window.AnyTourLocalDbProviderV1={parse:rejectHTTP};
   window.AnyTourPrototypeData=Object.freeze({
    search(query,emit){emit({type:'results',hotels:[{id:7,legacyIds:['12','12','-1']}]});emit({type:'complete',sources:{tourvisor:{status:'complete',hotels:1,offers:2}}});return query;},
    calendarPrices:()=>17,resumeCached(){},params:rejectHTTP,sameScope:rejectHTTP,project:rejectHTTP
   });
  }
  const context=vm.createContext({window,document,location,URL,URLSearchParams,AbortController,structuredClone,setTimeout,clearTimeout,fetch:rejectHTTP});
  for(const part of Array.isArray(code)?code:[code])vm.runInContext(part,context,{filename:target});
  const api=window[apiNames[target]];assert(api,target+' exposes the existing namespace');
  const descriptors=Reflect.ownKeys(api).map(key=>{const d=Object.getOwnPropertyDescriptor(api,key),v=api[key];return {key,enumerable:d.enumerable,configurable:d.configurable,writable:d.writable,
   get:d.get&&{name:d.get.name,arity:d.get.length},set:d.set&&{name:d.set.name,arity:d.set.length},
   type:typeof v,value:typeof v==='function'?{name:v.name,arity:v.length}:v};});
  let behavior;
  if(target==='prototype-search/data.js'){
   api.catalog.departures=[{id:1,name:'Москва'}];api.catalog.countries=[{id:4,name:'Турция',tourvisorIds:['4']}];
   const request=api.params({origin:'Москва',country:'4',from:'2026-10-13',to:'2026-10-19',minNights:7,maxNights:7,adults:2,ages:[12,4]},['101'],{stars:[5],min:50000,max:180000});
   behavior={request,sameScope:api.sameScope(request,{...request,scopeVersion:1}),
    amounts:[null,'',0,-1,133500.5,'133500.5',{value:'7.5'},Infinity].map(value=>api.amount(value)),
    dates:['13.10.2026','2026-10-13','invalid'].map(value=>api.date(value)),meals:['AI','UAI','BB','RO','Код от поставщика'].map(value=>api.meal(value)),
    fuel:[api.fuel({fuelCharge:0}),api.fuel({fuelCharge:20},{fuelCharge:0}),api.fuel({}),api.fuel({fuelCharge:{value:'20.5'}})]};
  }else if(target==='prototype-search/calendar-exact-hotel-v1.js'){
   assert.equal(api.__calendarExactHotelV1,true);
   const updates=[];
   api.calendarPrices({},null,null,null,{hotelId:1},snapshot=>updates.push(snapshot));
   assert.deepEqual(updates,[{hotels:[],observations:[],partial:true}]);
   behavior={updates,ordinary:api.calendarPrices({})};
  }else if(target==='prototype-search/source-receipt-v1.js'){
   assert.equal(api.__searchReceiptV1,true);
   const packets=[],query=api.search('fixture',event=>packets.push(event));
   const receipt=JSON.parse(host.dataset.searchReceipt);
   assert.equal(receipt.phase,'complete');
   behavior={packets,query,receipt};
  }else if(target==='visual-search/public-config-v1.js'){
   assert.equal(api.valid,true);
   assert.equal(typeof api.readForm,'function');
   assert.equal(typeof api.confirmedPlans,'function');
   assert.deepEqual(events,['mapper:load'],'defer catalog reads until URL validation');
   behavior={config:window.V2_CONFIG,asset:api.asset('entry-app-v1.js')};
  }else if(target==='tour-controller-v4.js'){
   const session=api.createLeadSession({tour:{id:'fixture',price:120000,adults:2,nights:7,date:'2026-10-13',hotel:{name:'Вымышленный отель'}},searchId:17,search:{},flight:null});
   const values=new Map([['name','Тест'],['phone','+7 000 000-00-00'],['comment','Проверка'],['consent','1']]);
   behavior={payload:session.payload({get:key=>values.get(key)}),frozen:Object.isFrozen(session)};
  }else if(target==='visual-search/public-url-v1.js'){
   behavior=['','origin=Moscow&country=4','country=4&date_from=2027-03-03','from=1&scenario=live','unknown=1']
    .map(query=>api.inspect(query));
  }else if(target==='visual-search/public-bootstrap-v1.js'){
   behavior={selected:api.selected,started:api.started,navigating:api.navigating,run:api.takeRun()};
   api.cancelPreview();
  }else if(target.includes('local-db'))behavior={outsideLocal:api.localCandidate(),endpoint:api.endpoint(),invalid:[api.parse(null),api.parse({}),api.offerTour({},'1')]};
  else behavior={summary:api.selectionSummary({variants:[]},null),allowances:[0,20,null].map(baggage=>api.allowanceValue({baggage},'baggage'))};
  assert.equal(http.length,0,'no supplier/lead HTTP while inspecting public APIs');
  return JSON.parse(JSON.stringify({descriptors,frozen:Object.isFrozen(api),events,behavior}));
 }
 for(const target of additional){
  const readable=fs.readFileSync(path.resolve(__dirname,'../v2',target),'utf8'),served=fs.readFileSync(path.join(root,target),'utf8');
  assert.deepEqual(observeAsset(served,target),observeAsset(readable,target),target+' retains public names/arity/descriptors and behavior');
 }
 if(manifest.publicCalendarReceipt){
  const pair=manifest.publicCalendarReceipt;
  const targets=['prototype-search/calendar-exact-hotel-v1.js','prototype-search/source-receipt-v1.js'];
  const parts=targets.map(target=>fs.readFileSync(path.join(root,target),'utf8'));
  const served=fs.readFileSync(path.join(root,pair.target),'utf8');
  assert.equal(hash(served),pair.sha256);
  assert.equal(served,'/* Search3 calendarreceipt '+parts.map(hash).join(' ')+' */\n'+parts.join('\n;\n'));
  for(const level of [6,9]){
   const size=code=>zlib.gzipSync(code,{level}).length;
   assert(size(served)<size(parts[0])+size(parts[1]),'pair must reduce transfer including pins');
  }
  // Run the same calendar and receipt exercises against both arrangements.
  for(const target of targets)assert.deepEqual(observeAsset(served,target),observeAsset(parts,target),target+' keeps both wrappers and behavior');
 }
 // Exercise the real compiled catalog, bridge and lifecycle without a lead
 // runtime. Neither a submitted form nor a programmatic run can start a search.
 // Track the actual landing bundles. A smaller full app does not imply
 // a smaller home, which must not include the result-only drawer.
 for(const [asset,limit] of [[manifest.home,35000],[manifest.home.data,9000],[manifest.home.styles,13500],[manifest.home.mobileStyles,800],
  [manifest.home.standalone,36500],[manifest.home.standalone.data,14000]]){
  const payload=fs.readFileSync(path.join(root,asset.target));
  assert.equal(hash(payload),asset.sha256);
  assert.equal(zlib.gzipSync(payload,{level:9}).length,asset.gzip);
  assert(asset.gzip<=limit,asset.target+' exceeds form gzip budget: '+asset.gzip);
 }
 const landing=fs.readFileSync(path.join(root,manifest.home.target),'utf8');
 for(const name of ['apply-meals','star','any-stars','budget-preset','destination-hotel-image'])assert(landing.includes(name),name);
 for(const name of ['category-filters','toggle-filter-section','hotel-profile-photo-status','AnyTourFilterPanelV1'])assert(!landing.includes(name),name);
 const standalone=manifest.home.standalone;
 const readVariant=asset=>fs.readFileSync(path.join(root,asset.target),'utf8');
 assert(!landing.includes('.calendarPrices('));
 assert(readVariant(standalone).includes('.calendarPrices('),'search keeps the local price calendar');
 assert(readVariant(standalone.data).includes('observationScopeSupported'));
 assert(!readVariant(manifest.home.data).includes('price_calendar'));
 assert(readVariant(standalone.data).includes('price_calendar'));
 const home=manifest.home.data,code=fs.readFileSync(path.join(root,home.target),'utf8');
 assert.equal(hash(code),home.sha256);
 assert.equal(Buffer.byteLength(code),home.served);
 assert.equal(zlib.gzipSync(code,{level:9}).length,home.gzip);
 assert(home.gzip<manifest.files.find(f=>f.target===home.source).gzip_after*0.5);
 const location={pathname:'/',search:'',origin:'https://example.test',href:'https://example.test/'};
 const window={location,V2_CONFIG:{search3FormOnly:true},V2Runtime:{},Search3CanonicalProfilesV1:{create:()=>({})}};
 const document={getElementById:()=>null},env={window,location,document,URL,URLSearchParams,AbortController,structuredClone,clearTimeout,setTimeout,queueMicrotask};
 for(const target of [home.target,'prototype-search/search-lifecycle-v1.js','visual-search/live-bridge.js']){
  vm.runInNewContext(fs.readFileSync(path.join(root,target),'utf8'),env,{filename:target});
 }
 const data=window.AnyTourPrototypeData;
 assert.equal(data.navigationOnly,true);
 for(const key of ['init','regions','countries','lookupHotels','restoreHotel','stop','date','text','meal','stayLabel'])assert.equal(typeof data[key],'function',key);
 for(const key of ['search','quote','verifyAnexPackage','leadSession','resumeCached'])assert(!(key in data),key);
 assert.equal(window.AnyTourPrototypeLead,undefined);
 let submit,commits=0;
 const options={form:{addEventListener(name,fn){if(name==='submit')submit=fn;}},data,
  prepare(){assert.fail('navigation cannot start supplier work');},currentKey:()=>'',commit(){commits++;return {};}};
 const {create}=window.AnyTourPrototypeSearchLifecycleV1;
 assert.throws(()=>create({...options,data:{}}),/dependencies/);
 assert.throws(()=>create({...options,commit:null}),/dependencies/);
 const lifecycle=create(options);
 assert(lifecycle.bind());assert(!lifecycle.bind());
 submit({preventDefault(){}});assert.equal(commits,1);assert.equal(lifecycle.run(),false);
 const contact=manifest.contact,contactCode=fs.readFileSync(path.join(root,contact.target),'utf8');
 assert.equal(hash(contactCode),contact.sha256);
 assert(contact.gzip<manifest.files.find(f=>f.target===contact.source).gzip_after*0.5);
 const receiver={...window,AnyTourPrototypeData:{},V2_CONFIG:{search3ContactMode:'messenger-only',leadApi:'/preview-lead-disabled.php'}};
 const receiverEnv={...env,window:receiver};
 vm.runInNewContext(contactCode,receiverEnv);
 assert.deepEqual(Object.keys(receiver.AnyTourPrototypeLead),['reset']);
 vm.runInNewContext(fs.readFileSync(path.join(root,'visual-search/live-bridge.js'),'utf8'),receiverEnv);
 const lead=receiver.AnyTourPrototypeLead;
 assert.equal(typeof lead.unavailableMarkup,'function');
 assert.equal(lead.canApply({tour:{},provider:'tourvisor',total:100}),true);
 assert.equal(lead.canApply({tour:{},provider:'tourvisor',total:100,pricePending:true}),false);
 lead.reset();assert.equal(lead.bind,undefined);
 const dataCode=fs.readFileSync(path.join(root,'prototype-search/data.js'),'utf8');
 for(const name of ['andromedaPoint','normalizeAndromedaQuote'])assert(dataCode.includes('function '+name+'('),'canonical parser oracle retains observed '+name);

 console.log('PASS compiled visual assets: '+manifest.files.length+' exact JS files; public API/template/eval/arithmetic probes; '+JSON.stringify(manifest.totals)+'; CSS '+manifest.css.files.length+' checked stylesheets '+JSON.stringify(manifest.css.totals));
})().catch(e=>{console.error(e);process.exitCode=1});
