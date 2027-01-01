'use strict';
// Build-only partition of the LIVE controller. The original controller remains
// available for preview, review and mixed releases. No runtime source parsing.
const assert=require('node:assert/strict');
const acorn=require('acorn'),terser=require('terser'),crypto=require('node:crypto');
const hash=code=>crypto.createHash('sha256').update(code).digest('hex');
const actions=[
 'openOffer','refreshHotel','loadRealFlights','openLeadWithQuote','openHotelFlights',
 'continueHotelOffer','acceptSelectedOfferPrice','openContactFlights','openFlightPicker',
 'renderFlightPicker','applyFlightPair','openAndromedaFlightChoice','openAndromedaApplicationPreview',
 'applyAndromedaFlightChoice','messengerPhone','messengerOpen','messengerCheck',
 'openAnexApplicationPreview','openAnexPackageQuote','loadAnexPackageQuote',
 'loadAnexFlightInventory','applyAnexAdditionalPrices','refreshLiveHotel','openLeadPreview','renderRealOffer',
 'openAnexConcreteCurrent','openAnexAdditionalEstimate','openAndromedaVerified',
 // Only a selected contact view can bind, rebind on Back or repaint on
 // expiry. In that case the module is already installed. Leave the timer
 // and the price checks in the controller, including on visibility changes.
 'bindMessenger','renderMessenger',
 // These callbacks re-enter synchronously after a selected view is installed.
 // A flight draft belongs to openFlightPicker, an exact target to refreshHotel.
 // Eager expiry footers never request the optional history or fuel breakdown.
 'updateFlightPreview','cancelFlightPicker','selectedTourOfferSnapshot',
 'fuelDisclosureHTML','quotePriceChangeHTML'
];
function replaceOnce(code,from,to){
 assert.equal(code.split(from).length,2,'LIVE controller boundary: '+from);
 return code.replace(from,()=>to);
}
// Inline party/budget pickers belong to the isolated migration preview.
// Public forms use the modal controls. Guard the actual form at runtime
// and close both writers of inline state before dead-code elimination.
// The complete app.js remains usable by either markup.
function modalForm(source){
 const marker="$('#search-form[data-next-inline-pickers]')";
 let code=replaceOnce(source,'const nextSearchForm='+marker+';',
  "if("+marker+")throw Error('Search3 LIVE form mismatch');const nextSearchForm=null;");
 for(const picker of ['openInlineSearchPicker(type,trigger,restore)','closeInlineSearchPicker({focus=false,handoff=false,fromHistory=false}={})']){
  const head='function '+picker+'{';
  code=replaceOnce(code,head,head+'if(!nextSearchForm)return;');
 }
 return code;
}
// Generate both halves from a single scope analysis. Only move functions
// reachable exclusively from the named actions. Shared helpers stay in core.
async function partition(code,roots=actions,selectedHelpers=[]){
 const ast=(await terser.minify(code,{compress:false,mangle:false,format:{ast:true,code:false}})).ast;
 ast.figure_out_scope({});
 const app=ast.body.at(-1).body.expression,defs=app.variables;
 assert.equal(app.TYPE,'Arrow');
 const functions=app.body.filter(s=>s.TYPE==='Defun');
 const owner=new Map(),edges=new Map();
 for(const [name,def] of defs){
  for(const ref of def.references){
   const fn=functions.find(f=>ref.start.pos>f.start.pos&&ref.start.pos<f.end.pos);
   if(!fn)continue;
   owner.set(ref,fn.name.name);
   if(!edges.has(fn.name.name))edges.set(fn.name.name,new Set());
   edges.get(fn.name.name).add(name);
  }
 }
 const moved=new Set(roots);
 for(const name of moved){
  assert.equal(defs.get(name)?.orig[0].TYPE,'SymbolDefun',name);
  for(const target of edges.get(name)||[])if(defs.get(target).orig[0].TYPE==='SymbolDefun')moved.add(target);
 }
 let size;
 do{
  size=moved.size;
  for(const name of moved)if(!roots.includes(name)&&defs.get(name).references.some(ref=>!moved.has(owner.get(ref))))moved.delete(name);
 }while(moved.size!==size);
 const deps=new Set();
 for(const name of moved)for(const dep of edges.get(name)||[])if(!moved.has(dep))deps.add(dep);
 // Verify the rewrite against a second parser. No implicit globals, textual
 // search/replace of identifiers or snapshots of mutable selection state.
 const positions=new Map(),tree=acorn.parse(code,{ecmaVersion:2022});
 function visit(node,parent){
  if(!node||typeof node!=='object')return;
  if(node.type==='Identifier')positions.set(node.start,{node,parent});
  for(const v of Object.values(node))if(Array.isArray(v))v.forEach(n=>visit(n,node));else visit(v,node);
 }
 visit(tree);
 // Outside the renderer these helpers must only be passed to the selected
 // view factory. Reject a future early call, capture or extra consumer.
 const tour=selectedHelpers.length&&tree.body.at(-1).expression.callee.body.body
  .flatMap(statement=>statement.declarations||[]).find(binding=>binding.id.elements?.[0]?.name==='warmTourView');
 for(const name of selectedHelpers){
  assert(roots.includes(name),name);
  const external=defs.get(name).references.filter(ref=>!moved.has(owner.get(ref)));
  assert.equal(external.length,1,'unexpected early reference to '+name);
  const {node,parent}=positions.get(external[0].start.pos);
  const connect=tour?.init?.arguments?.at(-1);
  assert(connect?.type==='ArrowFunctionExpression'&&connect.body===parent&&parent.type==='CallExpression'
   &&parent.callee.name===connect.params[0].name&&parent.arguments.includes(node),'unexpected selected-view binding: '+name);
 }
 const immutable=[],accessors=[],edits=new Map(),literals=[];
 assert(!code.includes('__tourState'));
 for(const name of deps){
  const def=defs.get(name),kind=def.orig[0].TYPE;
  assert.equal(def.orig.length,1,name);
  if(kind==='SymbolConst'||kind==='SymbolDefun'){immutable.push(name);continue;}
  assert.equal(kind,'SymbolLet',name);
  const slot=accessors.length;
  accessors.push('get '+slot+'(){return '+name+'},set '+slot+'(v){'+name+'=v}');
  for(const ref of def.references){
   const fn=owner.get(ref);
   if(!moved.has(fn))continue;
   const {node,parent}=positions.get(ref.start.pos);
   assert.equal(node.name,name);
   const shorthand=parent.type==='Property'&&parent.shorthand;
   if(shorthand)assert(parent.value===node&&parent.key.name===name&&!parent.computed,'unexpected shorthand '+name);
   assert(!(parent.type==='CallExpression'&&parent.callee===node),'mutable receiver '+name);
   if(!edits.has(fn))edits.set(fn,[]);
   edits.get(fn).push([node.start,node.end,(shorthand?name+':':'')+'__tourState['+slot+']']);
  }
 }
 // Public bridge/config fields are frozen. Only their verified LIVE pairing
 // can select this build. Keep all dynamic offer and inventory decisions.
 const facts={live:'true',preview:'false',scenario:"'live'"};
 if(roots===actions)for(const ref of defs.get('data').references){
  const {node,parent}=positions.get(ref.start.pos);
  if(parent.type!=='MemberExpression'||parent.object!==node||parent.computed||!Object.hasOwn(facts,parent.property.name))continue;
  const [a,b]=[parent.start,parent.end],value=facts[parent.property.name],name=owner.get(ref);
  assert.equal(code.slice(a,b),'data.'+parent.property.name);
  if(!moved.has(name)){literals.push([a,b,value]);continue;}
  if(!edits.has(name))edits.set(name,[]);
  edits.get(name).push([a,b,value]);
 }
 const blocks=[];
 let core=code;
 for(const fn of functions){
  const name=fn.name.name;
  if(!moved.has(name))continue;
  const a=fn.start.pos,b=fn.end.pos+1;
  assert.equal(code[b-1],'}');
  let block=code.slice(a,b);
  for(const [from,to,value] of (edits.get(name)||[]).sort((a,b)=>b[0]-a[0]))
   block=block.slice(0,from-a)+value+block.slice(to-a);
  blocks.push(block);
  literals.push([a,b,'']);
 }
 for(const [a,b,value]of literals.sort((a,b)=>b[0]-a[0]))core=core.slice(0,a)+value+core.slice(b);
 if(roots===actions)core=replaceOnce(core,"const fixtureScenario=homeFormOnly?null:$('#fixture-scenario');","const fixtureScenario=null;");
 const bind='('+[...immutable,'__tourState'].join(',')+')=>{\n'+blocks.join('\n')+'\nreturn ['+roots.join(',')+'];}';
 const args=[...immutable,'{'+accessors.join(',')+'}'].join(',');
 return {core,bind,args,moved};
}

// This function is printed into the app closure, never run in Node. Use the
// existing single-flight script loader, including timeout, removal and retry.
function viewController(version,url,count,connect){
 let views=null,sequence=0,warmed=false;
 const read=createPresentationLoader(
  ()=>window.AnyTourSelectedViewV1?.version===version?window.AnyTourSelectedViewV1:null,
  ()=>url,{timeout:'Tour view timeout',missing:'Tour view version mismatch',failed:'Tour view unavailable'},true);
 function load(){
  return read().then(owner=>views??=connect(owner.create));
 }
 // Start on opening a hotel or its list of offers. A failed warm-up must
 // never interrupt the search, replace a card or prevent an explicit retry.
 function warm(){
  if(warmed||views||document.hidden)return;
  const connection=window.navigator?.connection;
  if(connection?.saveData||['slow-2g','2g'].includes(connection?.effectiveType))return;
  warmed=true;load().catch(()=>{});
 }
 function invoke(index,args){
  if(views)return (0,views[index])(...args);
  const ticket=++sequence,run=searchResponse,selection=selectionGeneration,modal=modalType;
  const trigger=actionTrigger;
  const key=typeof args[0]==='string'?args[0]:selectedOffer?.hotelId===args[0]?selectedOffer?.key:null;
  const listing=key?offerFromKey(key):null;
  const current=()=>ticket===sequence&&run===searchResponse&&selection===selectionGeneration&&modal===modalType;
  return load().then(api=>{
   if(!current())return;
   if(listing){
    const now=offerFromKey(key);
    if(!now||now.raw!==listing.raw||now.total!==listing.total){
     toast('Предложение изменилось. Выберите тур ещё раз.');return;
    }
   }
   const prior=actionTrigger;
   if(trigger?.isConnected)actionTrigger=trigger;
   try{return (0,api[index])(...args);}finally{actionTrigger=prior;}
  },()=>{if(current())toast('Не удалось загрузить условия тура. Нажмите ещё раз.');});
 }
 return [warm,...Array.from({length:count},(_,i)=>(...args)=>invoke(i,args))];
}
// Only the checked LIVE controller reaches this projection. Before the
// first submit it owns the same editable destination as the landing form.
// Preserve the existing revalidation against the new city and the normal
// reset when editing an already submitted search.
function preserveDepartureDraft(source){
 return replaceOnce(source,`async function loadCountries(origin){
 const explicitDestination=homeFormOnly?draftDestination:null;
 const previousDestination=homeFormOnly?currentDraftDestination():null;`,
 `async function loadCountries(origin){
 const explicitDestination=state.hasSearched?null:draftDestination;
 const previousDestination=state.hasSearched?null:currentDraftDestination();`);
}
// The direct LIVE controller has already rejected the navigation-only
// form. A function returning a constant still leaves all four call sites
// and the landing page's country-retry markup in the minified picker.
// Only fold the calls after partitioning so deferred module ABIs stay put.
function directDestination(source){
 assert(source.includes("throw Error('Search3 LIVE build mismatch');const homeFormOnly=false;"),
  'direct destination requires the LIVE entry guard');
 let code=replaceOnce(source,`function homeDestinationWaitingForCatalogue(){
 return homeFormOnly&&!catalogReady&&Boolean(catalogDeparture);
}`,'');
 const call='homeDestinationWaitingForCatalogue()';
 for(const prefix of ['if(!destinationCountryList&&!','if(','if(!','const waiting=']){
  code=replaceOnce(code,prefix+call,prefix+'false');
 }
 assert(!code.includes('homeDestinationWaitingForCatalogue'),'review destination waiting callers');
 return code;
}
async function splitLive(source,pins,privateNames,group,units,panel,flight,adapter,entryNames=privateNames,viewPins=pins){
 const {core,bind,args,moved}=await partition(modalForm(source));
 // Gallery paths changed in the form, outside this lazy factory. Keep
 // open tabs compatible only for this exact owner, bindings and arguments.
 const identity=hash(JSON.stringify([viewPins,bind,args,actions]));
 const gallery=identity==='af2093b437a99ad6e506df438d8b3a54bd0a90c554eb46c871a4ed18c94ce184';
 const version=gallery?'b2be666390e67b386fa568c3f71853497e45027b3f8dd0ba866f1e16133b6a09':identity;
 const compact=async (code,form=false)=>{
  if(form)code=directDestination(code);
  const result=await terser.minify(code.replaceAll("window.V2_CONFIG?.search3ContactMode==='messenger-only'","true"),{
   compress:{defaults:false,inline:form,collapse_vars:true,dead_code:true,unused:true,join_vars:true,sequences:true,if_return:true,evaluate:true,conditionals:true,booleans:true,passes:4,
    ...(form?{reduce_funcs:true,arrows:true,computed_props:true,loops:true,switches:true,properties:true,negate_iife:true}:{}),
    reduce_vars:true,side_effects:true,keep_fnames:true,keep_fargs:true,pure_getters:false},
   mangle:{toplevel:false,eval:false,properties:false},keep_fnames:form?entryNames:privateNames,keep_classnames:true,
   format:{comments:/^!|@(?:license|preserve|cc_on)|copyright|source(?:mapping)?url/i,quote_style:0,keep_quoted_props:true,keep_numbers:true}
  });
  return group(result.code)+'\n';
 };
 // Preserve strict mode, and terminate each IIFE before the next owner.
 for(const method of require('./selected-data.cjs').methods){
  const access=new RegExp('\\.'+method+'\\s*\\(');
  assert(!access.test(core)&&access.test(bind),'selected API used before view: '+method);
 }
 const view=units.join('\n;\n')+'\n;\n'+await compact("'use strict';window.AnyTourSelectedViewV1=Object.freeze({adapterVersion:'"+adapter.version+"',createAdapter:"+adapter.bind+",version:'"+version+"',create:"+bind+"});");
 if(gallery)assert.equal(hash(view),'4a9217b2d140b378e32869c9c75aecb5279fbd81129634bed57686aac00b9f54',
  'Review tour-view-v4 before changing a deferred module used by open tabs');
 const url="visualResource('tour-view-v4.js')+'?v="+hash(view).slice(0,12)+"'";
 const controller='const [warmTourView,'+actions.join(',')+']=('+viewController.toString()+')("'+version+'",'+url+','+actions.length+',create=>create('+args+'));';
 let start=replaceOnce(core,'const popularity=window.AnyTourHotelPopularityV1;',controller+'\nconst popularity=window.AnyTourHotelPopularityV1;');
 // Do not compete for bandwidth with the first room or offer list.
 // The synchronous mount has finished before the optional script starts.
 // Direct actions still share the same single-flight loader.
 for(const boundary of [
  'const initialOffers=mountedOwner.openHotelDetails(view.id,roomState);',
  'const {hotel,offers}=api.renderOfferList(reset,full?full.filter(otherAnexOperator):all);'
 ])start=replaceOnce(start,boundary,boundary+'warmTourView();');
 start=require('./room-warm.cjs').addRoomWarmup(start,replaceOnce);
 const guard='const homeFormOnly=window.AnyTourPublicConfigV1?.valid===true&&window.V2_CONFIG?.search3FormOnly===true;';
 start=replaceOnce(start,guard,"if(!window.AnyTourPublicConfigV1?.valid||window.V2_CONFIG?.search3PublicEntry!=='live'||window.V2_CONFIG.search3ContactMode!=='messenger-only'||window.V2_CONFIG.search3FormOnly||data.live!==true||data.preview!==false||data.scenario!=='live')throw Error('Search3 LIVE build mismatch');const homeFormOnly=false;");
 const header=owners=>'/* Search3 liveapp '+[...owners,hash(view)].join(' ')+' */\n';
 // Keep the result ABI tied to the controller before this edit-only projection.
 // The real controller hash still guards the entry script in mixed releases.
 const resultOwner=header(viewPins)+await compact(start);
 start=preserveDepartureDraft(start);
 // The full LIVE receiver rejects the home-only form too. Apply the
 // same picker projection without changing the deferred view's owner.
 const {withoutPreviewStatus,messengerViewport,splitResults,fixedModalState}=require('./result-views.cjs');
 const receiver=messengerViewport(fixedModalState(start),replaceOnce);
 const app=header(pins)+await compact(withoutPreviewStatus(directDestination(receiver)));
 const entry=await splitResults({start,app,resultOwner,compact,partition,replaceOnce,hash,panel,flight});
 return {app,view,version,moved:[...moved],entry};
}
module.exports={splitLive,partition,modalForm,preserveDepartureDraft,directDestination};
