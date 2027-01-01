'use strict';
// The clean page owns editing, transport, inventory merging and analytics.
// Keep the original synchronous renderer intact on results and deep links.
// These helpers are shared by results and the selected tour. The clean
// controller only passes references to the selected-tour factory. That
// factory runs after mounting results, so both consumers keep synchronous
// access through the existing result actions, including after a retry.
const selectedHelpers=[
 'tourvisorContactExpiry','sameSelectedTourConditions',
 'offerQuoteErrorText','rememberProviderView','selectionStepsHTML',
 'tourvisorFlightUncertain','canExplainFlightPrice','fuelAmount','fuelIncludedInPrice','fuelText',
 'leadReadyOffer','hasSelectedHotelFlights','withFlightPair','otherAnexOperator',
 'messengerActive','anexAdditionalUnconfirmed','contactActionLabel','messengerContactOnly',
 'needsRefresh','refreshOfferActionLabel','refreshOfferNotice','priceNote','roomLabel',
 'flightDateText','flightPairFor','offerCountText','previousOfferListStep','isAnexMinimum'
];
const actions=[
 'createResultPanel','renderReadyResults','resultModalRoute','providerHistoryRoute','anexApplicationReloadRecord',
 'renderResultCards','renderCalendarStrip','renderActive','renderSearchStatus',
 'renderMoreResultCards','renderFavorites','openAllOffers','renderOfferList',
 'renderHotelDetails','openHotelDetails','renderGallery','refreshOpenHotelRooms',
 'refreshOpenOfferList','syncHotelOfferSelection','openGallery','openFavorites',
 'refreshProviderQuoteExpiry',
 'handleResultFilterInput','handleResultFilterAction','handleResultFilterChange',
 'editFilterBudget','openFilters','closeFilters','updateDrawerPreview','recheckHotelCards',
 'syncResultCalendarDisclosure','stepGallery','showCardPhoto','failCardPhoto',
 'renderRefinedOfferList','renderHotelRooms','syncHotelSectionNavigation','positionHotelRooms',
 'restoreProviderHistoryRoute','restoreHotelDetailStep','reopenResultRoute','restoreProviderView',
 'selectedTourHotel','handleOfferChoiceChange','handleOfferRefinementChange',
 'retainedSelectionPrice','selectedPriceStatus','matchesResultSearch','flightDecisionText',
 'legHTML','anexApplicationReceipt','andromedaApplicationReceipt','andromedaQuoteCurrent',
 'offerFromKey','deferHotelFlight','offerDetailFooterHTML',
 'renderMoreOfferGroup','renderOfferGroup','confirmTour',
 'calendarStripEntries','refreshSavedView','toggleFavorite',
 'resultInventory','setCardThumbState','setHotelProfilePhotoState','updateCardPhotoState',
 'syncDrawerViewport','syncPriceViewport','renderResultSummary',
 'updateMealCounts','renderMealInventory','renderBudgetInventory',
 ...selectedHelpers
];

// Printed inside the public controller by splitResults. Do not retain a
// supplier event or duplicate a search while waiting for presentation.
// The canonical data adapter continues merging providers independently.
function resultController(version,url,count,connect,install){
 let views,pending,ready,waiting,displayed;
 const read=createPresentationLoader(
  ()=>window.AnyTourResultViewV1?.version===version?window.AnyTourResultViewV1:null,
  ()=>url,{timeout:'Results timeout',missing:'Results version mismatch',failed:'Results unavailable'},true);
 const sheets=new Map();
 function sheet(old){
  if(sheets.has(old))return sheets.get(old);
  const loaded=new Promise((resolve,reject)=>{
   const node=document.createElement('link');
   const timer=setTimeout(()=>done(false),15000);
   function done(ok){
    clearTimeout(timer);
    node.onload=node.onerror=null;
    if(ok)resolve(()=>{node.media='all';old.remove();});
    else{node.remove();sheets.delete(old);reject(new Error('Results stylesheet unavailable'));}
   }
   node.rel='stylesheet';
   node.media='not all';
   node.onload=()=>done(true);
   node.onerror=()=>done(false);
   node.href=old.dataset.resultSheet;
   old.after(node);
  });
  sheets.set(old,loaded);
  return loaded;
 }
 // Only the pinned inline form has a matching style module. Stage both
 // sheets before showing hotels. Old pages keep their ordinary link loader.
 const base=$('style[data-search3-base]');
 const moduleURL=base?.dataset.styleModule;
 const expand=moduleURL&&createPresentationLoader(
  ()=>window.AnyTourResultStylesV1?.url===new URL(moduleURL,location.href).href?window.AnyTourResultStylesV1:null,
  ()=>moduleURL,{timeout:'Styles timeout',missing:'Styles version mismatch',failed:'Styles unavailable'},true);
 async function expanded(){
  let node;
  try{
   const module=await expand();
   const css=module.expand(base.textContent);
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(css));
   if(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')!==module.sha)throw Error('Style mismatch');
   node=document.createElement('style');
   node.media='not all';node.dataset.search3Expanded='';node.textContent=css;
   base.after(node);
   if(!node.sheet?.cssRules.length)throw Error('Styles blocked');
   return ()=>{node.media='all';base.remove();};
  }catch{
   // Stale styles, CSP or a failed module must not strand the search.
   node?.remove();
   return external();
  }
 }
 const fallback=[];
 async function external(){
  if(!fallback.length){
   for(const url of [base.dataset.fullSheet,base.dataset.fullMobile]){
    const link=document.createElement('link');
    link.dataset.resultSheet=url;
    (fallback.at(-1)||base).after(link);fallback.push(link);
   }
  }
  const done=await Promise.all(fallback.map(sheet));
  return ()=>{for(const activate of done)activate();base.remove();};
 }
 let prepared;
 function styles(){
  if(!prepared)prepared=expanded().catch(error=>{prepared=null;throw error;});
  return prepared;
 }
 // Await all siblings even on failure. Retry only missing resources.
 function prepare(){
  if(!pending){
   const links=expand?[styles()]:Array.from(document.querySelectorAll('link[rel=stylesheet][data-result-sheet]'),sheet);
   pending=Promise.allSettled([read(),...links]).then(results=>{
    const missed=results.find(r=>r.status==='rejected');
    if(missed)throw missed.reason;
    return ready=results.map(r=>r.value);
   }).catch(error=>{pending=null;throw error;});
  }
  return pending;
 }
 // Pointer or keyboard intent may bring presentation forward. No inventory
 // or price request can run here. Keep the compact cascade until submission.
 function intent(ev){
  if(!ev.isTrusted||pending||document.hidden||navigator.connection?.saveData
     ||['slow-2g','2g','3g'].includes(navigator.connection?.effectiveType))return;
  prepare().catch(()=>{});
 }
 const button=$('#search-form .search-submit');
 for(const event of ['pointerenter','pointerdown','focus'])button.addEventListener(event,intent);
 // An explicit choice in the form gives a head start even on touch screens.
 // Waiting for the search click alone can put a cold transfer on its path.
 function choice(ev){
  if(ev.target.closest?.('#quick-stars button,#search-form .search-field,#search-form .quick-field'))intent(ev);
  if(pending)document.removeEventListener('click',choice,true);
 }
 document.addEventListener('click',choice,true);
 function mount([renderer,...activate]){
  const next=connect(renderer.create);
  install(next[0]());
  for(const apply of activate)apply();
  views=next;
 }
 function load(){return prepare().then(mount);}
 function show(failed=false){
  if(waiting)return;
  const message=document.createElement('div');
  message.className='wrap picker-caption results-wait';
  message.setAttribute('role','status');
  message.textContent='Подбираем туры…';
  $('#results').before(message);
  waiting=message;
  function paint(){
   // The submit handler may have focused the empty section before the
   // document was tall enough to scroll. Realign only if it still owns focus.
   const active=document.activeElement;
   const focused=message.contains(active)||active===document.body||active===$('#results');
   message.remove();waiting=null;
   renderResults(mobileRunOptions(searchResponse));
   // On desktop, share the sticky header measurement with the focus frame.
   // The mobile layout needs its route bar and clearance as the cards mount.
   updateSearchUI(innerWidth>1100);
   if(focused&&!modalType&&!searchEditSession)focusSubmittedResults();
  }
  function retry(){
   message.textContent='Не удалось загрузить список отелей. ';
   const button=document.createElement('button');
   button.type='button';button.className='text-button';button.textContent='Повторить';
   button.onclick=()=>{
    button.disabled=true;
    load().then(paint,retry);
   };
   message.append(button);
  }
  if(failed)retry();else load().then(paint,retry);
 }
 function beforeResults(options){
  if(views)return false;
  const pristine=!state.hasSearched&&!state.onlyFavorites;
  // An intentional edit can finish loading the whole view before submit.
  // Leave the URL, summary, focus and UI refresh to the regular renderer.
  let failed=false;
  if(!pristine&&!waiting&&ready){
   try{mount(ready);return false;}catch{failed=true;}
  }
  if(!options.keepEmptyURL)updateURL();
  if(!waiting||displayed!==searchResponse){
   displayed=searchResponse;
   // During the handoff the empty layout keeps the drawer and sort controls
   // hidden. The temporary status is separate from the results subtree.
   renderResultHeadings([],0,true);
   updateNav();
   if(!pristine){renderSummary();show(failed);}
  }
  refreshResultPickerPreviews();
  return true;
 }
 // No result surface exists before the first paint. Selection-only refreshes,
 // modal teardown and visibility checks can then safely do nothing.
 return [beforeResults,...Array.from({length:count-1},(_,i)=>(...args)=>views&&(0,views[i+1])(...args))];
}

// The filter owner previously installed observers while the drawer was
// still hidden. Bind it once alongside the result list. Only passive resize
// and draft star changes can touch panel methods before the first result.
function deferPanel(code,replaceOnce){
 const fields='facetQueries,expandedFilterSections,syncFilterSections,setFilterSectionOpen,applyFacetSearch,updateFacetCounts,settleFilterRoots,renderFilterNavigation,jumpToFilterSection,renderFilters';
 const begin='const {'+fields+'}=homeFormOnly?{}:window.AnyTourFilterPanelV1.create({';
 const wrappers=fields.split(',').slice(2).map(key=>key+'=(...args)=>resultPanel?.'+key+'(...args)');
 const prefix='let resultPanel,facetQueries,expandedFilterSections;const '+wrappers.join(',')+';';
 code=replaceOnce(code,begin,prefix+'function createResultPanel(){return window.AnyTourFilterPanelV1.create({');
 const end='getHotels:()=>hotels,getFilterDraft:()=>filterDraft,getViewportWidth:()=>innerWidth\n});';
 return replaceOnce(code,end,end+'}');
}
// The clean form has no hotel or selected-tour controls. Move only the
// reviewed cases to the existing synchronous action handler, keeping the
// original event listener, trigger, IDs and action order. Search, retry,
// modal navigation and the destination picker remain available immediately.
function deferHotelActions(code,replaceOnce){
 const assert=require('node:assert/strict');
 const start=code.indexOf(" case 'refresh-expired-tour':"),end=code.indexOf(" case 'favorite':toggleFavorite");
 const slot=" case 'select-date':selectDate(b.dataset.date);break;";
 assert(start>0&&end>start&&code.includes('function handleResultFilterAction(action,b,id){')
  &&code.includes('if(!homeFormOnly&&handleResultFilterAction(action,b,id))return;'),'result click boundary');
 const cases=code.slice(start,end);
 const handler=require('acorn').parse('switch(action){'+cases+'}',{ecmaVersion:2022}).body[0];
 const expected=`refresh-expired-tour refresh-expired-package hotel-details accept-selected-price change-room hotel-gallery
  hotel-room-offers hotel-detail-offers hotel-section clear-hotel-room-meal card-photo-index card-photo all-offers
  retry-hotel-details retry-offer-list offer-flights start-tour-flights other-operator offer-group group-more
  remove-offer-filter offer-meal-choice include-anex reset-offer-filters hotel-flights defer-hotel-flight contact-flights
  select-hotel-offer continue-hotel-offer calendar-offer offer start-lead confirm-tour andromeda-application-preview
  anex-application-preview messenger-open messenger-phone messenger-other messenger-check apply-andromeda-flights
  anex-additional-prices anex-flights anex-package-quote anex-package-calculate edit-andromeda-flights edit-anex-flights
  gallery gallery-next gallery-prev gallery-index gallery-retry`;
 assert.deepEqual(handler.cases.map(item=>item.test?.value),expected.split(/\s+/),'review any new result actions');
 assert(!/\b(?:this|arguments|e|var)\b/.test(cases),'unexpected event scope in result actions');
 return replaceOnce(replaceOnce(code,cases,''),slot,slot+'\n'+cases);
}
// Keep the lazy module's binding order and version stable for open tabs.
// Its accessor for inlineSearchPicker prevents dead-code elimination in
// the entry bundle. Only fold reads after proving both writers are inert.
function fixedModalState(source){
 const assert=require('node:assert/strict');
 const tree=require('acorn').parse(source,{ecmaVersion:2022});
 const body=tree.body.at(-1).expression.callee.body.body;
 const owners=['openInlineSearchPicker','closeInlineSearchPicker'];
 const disabled=body.filter(node=>node.type==='FunctionDeclaration'&&owners.includes(node.id.name));
 assert.deepEqual(disabled.map(fn=>fn.id.name).sort(),owners.sort(),'inline writers changed');
 assert(source.includes("if($('#search-form[data-next-inline-pickers]'))throw Error('Search3 LIVE form mismatch');const nextSearchForm=null;"),'modal form guard');
 for(const fn of disabled)assert(source.startsWith('{if(!nextSearchForm)return;',fn.body.start),'inline writer must be disabled');
 const edits=[];
 function visit(node,parent){
  if(!node?.type)return;
  if(node.type==='Identifier'&&node.name==='inlineSearchPicker'){
   if(disabled.some(fn=>fn.body.start<node.start&&node.end<fn.body.end))return;
   if(parent.type==='VariableDeclarator'&&parent.id===node&&parent.init?.type==='Literal'&&parent.init.value===null)return;
   if(parent.type==='MemberExpression'&&parent.object===node&&!parent.computed){
    if(parent.optional&&parent.property.name==='type')edits.push([node.start,parent.end]);
    return;
   }
   assert(['UnaryExpression','IfStatement'].includes(parent.type),'unreviewed picker reference '+parent.type);
  }
  for(const value of Object.values(node))if(Array.isArray(value))value.forEach(n=>visit(n,node));else visit(value,node);
 }
 visit(tree);
 for(const [a,b] of edits.reverse())source=source.slice(0,a)+'(void 0)'+source.slice(b);
 return source;
}
// History for rooms, gallery and offers can only exist after the first
// result mount. Keep the pickers and route fallback in the initial form.
function deferResultHistory(code,replaceOnce){
 const start=code.indexOf(" if(!homeFormOnly){\n  if(type==='flights'){const o=flightDraft?.base");
 const end=code.indexOf(" if(type==='dates')return {type,source:dateContext",start);
 if(start<0||end<=start)throw Error('Missing result history block');
 const block=code.slice(start,end);
 require('node:assert/strict').deepEqual(Array.from(block.matchAll(/if\(type==='([^']+)'/g),m=>m[1]),
  ['flights','selected-tour','offer','all-offers','hotel-details','hotel-details','gallery']);
 const head='function uiRoute(){';
 return replaceOnce(replaceOnce(code,block,' const detail=resultModalRoute(type);if(detail)return detail;\n'),
  head,'function resultModalRoute(type){'+block+'}\n'+head);
}
// Offer-only formatters are lexical arrows. Expose just these reviewed
// functions to the same dependency analysis as the other declarations.
// A new eager caller keeps its helper in the entry or fails the selected
// view guard. Preserve the original parameters and expression verbatim.
function offerFunctions(source){
 const assert=require('node:assert/strict');
 const names=new Set([
  'flightDateText','flightLabel','needsRefresh','offerActionLabel','refreshOfferActionLabel',
  'refreshOfferNotice','cachedPriceNote','priceNote','cardPriceNote','offerMetaNote',
  'roomLabel','ratingText','flightPairFor','offerGroupKey','sharedOfferNote',
  'offerCountText','offerSearchContext','byId','countMatchingHotels'
 ]);
 const tree=require('acorn').parse(source,{ecmaVersion:2022});
 const body=tree.body.at(-1).expression.callee.body.body;
 for(const node of body.slice().reverse()){
  if(node.type!=='VariableDeclaration'||!names.has(node.declarations[0].id.name))continue;
  const [{id,init}]=node.declarations;
  assert(node.kind==='const'&&node.declarations.length===1&&init.type==='ArrowFunctionExpression'
   &&!init.async&&init.params.every(p=>p.type==='Identifier'),id.name);
  const text=source.slice(init.body.start,init.body.end);
  assert(!/\b(?:this|super|arguments)\b/.test(text),id.name);
  const block=init.expression?'{return ('+text+');}':text;
  source=source.slice(0,node.start)+'function '+id.name+'('+init.params.map(p=>p.name).join(',')+')'+block+source.slice(node.end);
  names.delete(id.name);
 }
 assert.equal(names.size,0,'missing offer formatters: '+[...names]);
 return source;
}
// The filter drawer and the two price footers can only be opened after
// mounting results. Leave keyboard handling for the form in the entry and
// keep the exact order of DOM reads and writes once the view is connected.
const applicationViewport="application=['selected-tour','provider-application','anex-application'].includes(modalType)&&!!m.querySelector('#prototype-lead-form')";
const consentViewport=`const agreement=m.classList.contains('application-dialog')&&field.matches('input[type="checkbox"][name="consent"]');`;
function viewportProjection(code,home=false){
 const start=code.indexOf('function syncDestinationViewport(){');
 if(home&&start<0)return code;
 const end=code.indexOf("window.visualViewport?.addEventListener('resize',syncDestinationViewport);",start);
 const owner=code.slice(start,end);
 if(start<0||end<=start||require('node:crypto').createHash('sha256').update(owner).digest('hex')!=='e5855f48f8ceef4416a2b480aed38e6636573f3de79f07f2482a989c99a31570')
  throw Error('Review changed viewport owner before splitting result handlers');
 const drawer=owner.indexOf(" const panel=$('#filter-panel'),drawerKeyboard=");
 const shared=owner.indexOf(" m.classList.toggle('viewport-keyboard',!!keyboard);");
 const price=owner.indexOf(' // When the fixed price consumes');
 const focus=owner.indexOf(' if(m.open&&(v?.scale||1)<=1.01){');
 const view=home?'':'function syncDrawerViewport(v){'+owner.slice(drawer,shared)+'}\nfunction syncPriceViewport(m){'+owner.slice(price,focus)+'}\n';
 const dialog=owner.slice(0,drawer);
 // The home form navigates on submit. It never mounts the contact form.
 const prefix=home?dialog.replace(applicationViewport,'application=false'):dialog;
 const fields=home?owner.slice(focus).replace(consentViewport,'const agreement=false;'):owner.slice(focus);
 return code.slice(0,start)+prefix+(home?'':' syncDrawerViewport(v);\n')+
  owner.slice(shared,price)+(home?'':' syncPriceViewport(m);\n')+fields+view+code.slice(end);
}
// The guarded public controller renders only messenger actions in the
// contact dialog. Neither a lead form nor its phone field can consume
// viewport space. Keep the separate price handling in the tour dialog.
function messengerViewport(source,replaceOnce){
 if(!source.includes("window.V2_CONFIG.search3ContactMode!=='messenger-only'")||
    !source.includes("throw Error('Search3 LIVE build mismatch');const homeFormOnly=false;"))
  throw Error('Messenger viewport requires the LIVE contact guard');
 source=replaceOnce(source,applicationViewport,'application=false');
 source=replaceOnce(source,consentViewport,'const agreement=false;');
 return replaceOnce(source,
  `const price=m.querySelector('.footer-total'),phone=body.querySelector('[name="phone"]');
  if(price&&phone&&body.clientHeight>0&&price.getBoundingClientRect().height>0){`,
  'if(false){');
}
function withoutPreviewStatus(source){
 const assert=require('node:assert/strict');
 // The public renderer removes the prototype tools, including on the
 // full LIVE receiver. Preserve the status UI in the prototype itself.
 const listener="window.addEventListener('anytour:data-status',()=>updateFixtureDescription());";
 const init=source.indexOf('async function bootRealData(){');
 const done=source.indexOf("document.addEventListener('click'",init);
 const bootBody=source.slice(init,done);
 assert(init>=0&&done>init&&bootBody.split('updateFixtureDescription();').length===4&&
  source.split(listener).length===2,'review prototype description owner');
 return (source.slice(0,init)+bootBody.replaceAll('updateFixtureDescription();','void 0;')+source.slice(done))
  .replace(listener,'');
}
// The two empty LIVE forms can have a validated, editable preview before
// their controller arrives. Never reset that country to the placeholder or
// disable the focused picker while prepare() claims the resolved catalogue.
// A slow read, retry, changed route or submitted preview keeps the busy UI.
function formHandoff(source){
 const assert=require('node:assert/strict');
 source=withoutPreviewStatus(source);
 const start=source.indexOf('function updateSearchUI(deferCompact=false){');
 const end=source.indexOf('function renderCatalogError(',start);
 const boot="$$('[data-action=\"retry-catalog\"]').forEach(button=>button.disabled=true);updateSearchUI();";
 assert(start>=0&&end>start&&source.split(boot).length===2,'form handoff owner changed');
 const input=source.slice(start,end);
 // Replace writes only to plain labels. Keep their evaluation order and
 // replace any nested markup, even if its visible text happens to match.
 const labels=['origin-label','destination-label','destination-detail','dates-label',
  'nights-label','guests-label','guests-detail','form-conflict','meal-label','budget-label'];
 const body=require('acorn').parse(input,{ecmaVersion:2022}).body[0].body;
 const edits=[];
 for(const statement of body.body){
  const assign=statement.expression;
  if(assign?.type!=='AssignmentExpression'||assign.operator!=='='||assign.left.property?.name!=='textContent')continue;
  const target=assign.left.object;
  const id=/^\$\('#([a-z-]+)'\)$/.exec(input.slice(target.start,target.end))?.[1];
  if(id)edits.push({id,start:assign.start,end:assign.end,value:input.slice(assign.right.start,assign.right.end)});
 }
 assert.deepEqual(edits.map(e=>e.id),labels,'review changed form labels');
 let output=input;
 for(const {id,start,end,value}of edits.reverse()){
  output=output.slice(0,start)+"label('"+id+"',("+value+"))"+output.slice(end);
 }
 assert(!/\b(?:function|let|const|var) label\b/.test(input)&&!source.includes('function label('),'form label name collision');
 function label(id,value){
  const node=document.getElementById(id);
  if(node.firstElementChild||node.textContent!==value)node.textContent=value;
 }
 const code=source.slice(0,start)+label.toString()+'\n'+output+source.slice(end);
 const ready=`emptyInitialForm&&!savedTourReturn&&!catalogLoadGeneration&&publicBootstrap?.selected&&$('#search-form[data-search3-early][aria-busy="false"]')`;
 return code.replace(boot,()=>boot.replace('updateSearchUI();','if(!('+ready+'))updateSearchUI();'));
}
// Limit this projection to home-form and entry-app. The full public
// controller, stale-build fallback and both deferred views stay intact.
function initialFormWork(code,home=false){
 const assert=require('node:assert/strict');
 function change(before,after){
  assert.equal(code.split(before).length,2,'review startup owner '+before);
  code=code.replace(before,()=>after);
 }
 // The two empty-page controllers share this picker. Keep country and
 // hotel identity checks, cancellation and the complete server response.
 // Start the timer before painting "searching" so a slow frame counts
 // towards the typing delay. Paste and explicit retries still run at once.
 change("generation};renderDestination(delay===100);\n const current=()=>{const parent=modalHistory.at(-1)",
  "generation};\n const current=()=>{const parent=modalHistory.at(-1)");
 change(" },delay);\n}\nfunction appliedDestination()",
  " },delay===100&&q.length>=5?60:delay);renderDestination(delay===100);\n}\nfunction appliedDestination()");
 // Let native lazy loading discover the first indexed row during insertion.
 // Additional pages never compete with it. Avoid a simultaneous JPEG src:
 // changing it on a WebP failure can cause a second request for the same set.
 change("entries=matches.slice(start,limit).map(h=>{","entries=matches.slice(start,limit).map((h,index)=>{");
 change("const defer=!set&&","const first=set&&!start&&!index,defer=!first&&(");
 change(".test(url)&&typeof IntersectionObserver==='function';", ".test(url)||set)&&typeof IntersectionObserver==='function';");
 change('class="destination-hotel-image"${set} ${defer?', 'class="destination-hotel-image"${defer?"":set} ${first?\'fetchpriority="high" data-original\':set&&!defer?"data-original":defer?');
 change("e.markup.includes(' data-original=')", "e.markup.includes('fetchpriority=\"low\" data-original=')");
 change("if(!img.hasAttribute('src')&&!img.observed)", "if(!img.srcset&&!img.hasAttribute('src')&&!img.observed)");
 // Keep the existing stagger for unindexed originals only. A stale observer
 // entry can arrive after a new input, pagination or closing the dialog.
 change('    if(!isIntersecting)continue;',`    if(!img.isConnected||!img.closest('dialog[open]')){observer.unobserve(img);continue;}
    if(!isIntersecting)continue;
    const set=previewSet(img.dataset.original);
    if(set){observer.unobserve(img);img.srcset=set;continue;}`);
 // The existing bootstrap handles picker images with src. A srcset-only
 // image owns its recovery even when the optional bootstrap is absent.
 change("  const restore=()=>img.removeAttribute('srcset');",`  const restore=()=>img.removeAttribute('srcset');
  if(img.matches('.destination-hotel-image[data-original]:not([src])')){
   const url=img.dataset.original;
   img.removeAttribute('data-original');
   data.catalog.photoSets?.delete(url);
   setTimeout(()=>{
    if(img.isConnected&&img.closest('dialog[open]')&&!img.srcset&&!img.hasAttribute('src')){
     img.fetchPriority='low';img.src=url;
    }
   },750);
  }`);
 // The mobile sheet hides all five field icons. Render them once when
 // widening the viewport.
 change("const hydrate = () => $$('[data-icon]')","const hydrate = selector => $$(selector)");
 change("hydrate();if(!window.AnyTourPublicBootstrapV1?.selected)",`
 const phoneIcons=matchMedia('(max-width:760px)');
 const paint=()=>hydrate('#search-form [data-icon]');
 if(phoneIcons.matches&&phoneIcons.addEventListener)phoneIcons.addEventListener('change',paint,{once:true});
 else paint();
 if(!window.AnyTourPublicBootstrapV1?.selected)`);
 // Both regions start hidden. Resolve their static icons on first use
 // before opening the dialog or measuring the newly visible compact bar.
 change('function showModal(type,title,kicker,body,wide=false,deferOpen=false){',
  "function showModal(type,title,kicker,body,wide=false,deferOpen=false){hydrate('#modal [data-icon]');");
 // Reuse the snapshot already used for submit and the labels during
 // this synchronous update. Never cache it across edits or retries.
 change("title=destinationLabel(place,true);","title=destinationLabel(place,true),selectedDay=draftSelectedDate();");
 change("draftSelectedDate()?departureRangeText(draftSelectedDate(),draftSelectedDate())",
  "selectedDay?departureRangeText(selectedDay,selectedDay)");
 assert.equal(code.split('renderCatalogError(').length,3,'review catalog error callers');
 change(" renderCatalogError(regionsMissing);"," renderCatalogError(regionsMissing,ids,place.country);");
 change("function renderCatalogError(regionsMissing){","function renderCatalogError(regionsMissing,ids,country){");
 change("destinationIds(currentDraftDestination()).some(","ids.some(");
 change("regionsMissing&&resortLoads.get(currentDraftDestination().country)","regionsMissing&&resortLoads.get(country)");
 // No error region is necessary during a pristine, successful bootstrap.
 // Once present, retain the original retry, focus and clearing path.
 change(" let node=$('#catalog-error');",` let node=$('#catalog-error');
 if(!node&&!regionsMissing&&!publicUrlFailure&&!catalogError&&!ids.length){
  $('#country').setAttribute('aria-busy',String(!catalogReady));return;
 }`);
 // Both halves of each option are the same escaped city. Do not elide
 // its explicit value: repeated whitespace must survive form submission.
 change('c.departures.map(x=>`<option value="${esc(data.text(x))}">${esc(data.text(x))}</option>`)',
  'c.departures.map(x=>{const name=esc(data.text(x));return `<option value="${name}">${name}</option>`})');
 if(home){
  // The landing form omits rating and calendar prices. Only annotate
  // calls to the known closure factory, never the Intl constructors.
  assert(code.includes(`function lazyFormatter(Formatter,options){
 let formatter;
 return {format:value=>(formatter??=new Formatter('ru-RU',options)).format(value)};
}`),'review lazy formatters');
  for(const name of ['ratingFormatter','calendarMonthFormatter']){
   change('const '+name+'=lazyFormatter(', 'const '+name+'=/*@__PURE__*/lazyFormatter(');
  }
  // The navigation form never owns a running inventory or the price
  // inputs from the results sidebar. Its budget and meal pickers still
  // validate the draft, without computing discarded inventory counts.
  assert(code.includes("let searchResponse={key:'',phase:'complete',operators:[...operators],pending:false};"));
  assert(code.includes("function prepareSearchRun(options={}){\n if(homeFormOnly)return null;"));
  assert.equal(code.split('filterBudgetEdit={').length,3,'review results budget owner');
  change(" if(searchResponse.pending||Object.values(searchResponse.providers||{}).includes('loading'))stopSearch();",'');
  change(` if(currentFilterBudgetEdit(state.filters)){
  const budget=readBudgetFields($('#min-price'),$('#max-price'));
  if(!budget.valid){showFilterBudgetValidity(budget);$(budget.invalidMin?'#min-price':'#max-price').focus();return false;}
 }`, '');
  change("const model=mealPreviewModel(),preview=$('#meal-result-preview');",
   "const model=null,preview=$('#meal-result-preview');");
  change(" const changed=draftTripChanged();\n if(homeFormOnly||!state.hasSearched||changed)",
   " if(homeFormOnly||!state.hasSearched)");
  // The landing form navigates instead of starting local inventory. Its
  // commit always returns false before the lifecycle can call afterSubmit.
  // Keep the initial compact-bar reset and the pageshow handoff intact.
  assert(code.includes('if(committed===false||!homeFormOnly)return committed;'));
  change('  return false;\n },\n afterSubmit:started=>{if(started)focusSubmittedResults();}',
   '  return false;\n }');
  change(' if(deferCompact)scheduleCompactSearch();else updateCompactSearch();','');
  change(` const returnSubmit=$('#messenger-return button[form="search-form"]');
 if(returnSubmit)returnSubmit.disabled=$('.search-submit').disabled;`, '');
  // The only history steps on this route are form pickers. Keep the
  // snapshot, route, scroll and ordinary focus restoration for nested
  // pickers. Room navigation and disclosure state belong to results.
  change(`$('#modal-body').addEventListener('toggle',event=>{if(modalType==='hotel-details'&&event.target.matches('.room-overview,.hotel-room-more'))rememberUIRoute();},true);`, '');
  change(` const labels={'hotel-details':'К отелю','all-offers':'К вариантам тура',offer:'К деталям тура',flights:'К перелётам',gallery:'К фотографиям',favorites:'В избранное','selected-tour':'К выбранному туру'};
 const label=labels[previous?.type]||'Назад';`, " const label='Назад';");
  change("const roomKey=modalType==='hotel-details'&&", "const roomKey=false&&");
  change("const cards=modalType==='hotel-details'?body.querySelector('.hotel-room-cards'):null;", 'const cards=null;');
  change("if(!['all-offers','hotel-details'].includes(previous.type))selectedOffer=previous.offer;", 'selectedOffer=previous.offer;');
  change("if(previous.type==='hotel-details'&&active?.dataset?.action==='select-hotel-offer'&&modalBody.contains(active)){", 'if(false){');
  change(",recovery=$('#budget-recovery')",'');
  change('recovery.hidden=true;','');
  change('<button type="button" class="text-button" id="budget-recovery" data-action="budget-adjust-max" hidden></button>','');
  // Budget recovery belongs to results only. The landing picker returns
  // before generating this button and always navigates for inventory.
  assert(code.includes('if(homeFormOnly||!state.hasSearched){preview.textContent='));
  change(` case 'budget-adjust-max':
 case 'apply-budget':{
  const showMatches=action==='budget-adjust-max';
  if(showMatches){
    if((modalType!=='budget'&&inlineSearchPicker?.type!=='budget')||b.hidden)break;
   $('#budget-max').value=b.dataset.value;
  }`, " case 'apply-budget':{");
  change("   if(inlineSearchPicker?.type==='budget')closeInlineSearchPicker({focus:!showMatches});\n  if(showMatches){searchEditSession=null;draftDestination=null;collapseSearch();}",
   "   if(inlineSearchPicker?.type==='budget')closeInlineSearchPicker({focus:true});");
 }else{
  change(" if(bar.hidden)rootStyle.removeProperty('--compact-search-clearance');",
   " if(!bar.hidden)hydrate('#compact-search [data-icon]');\n if(bar.hidden)rootStyle.removeProperty('--compact-search-clearance');");
  // On direct entry the result controls become visible only after the
  // renderer has mounted. This is the common path for warm, cold and retry.
  change('function mount([renderer,...activate]){',"function mount([renderer,...activate]){hydrate('[data-icon]');");
  // Scroll and resize already schedule a measurement. Let the first
  // observer delivery decide if an initially hidden bar needs one too.
  change('if(!measure&&emptyInitialForm&&!state.hasSearched&&bar.hidden&&!location.search&&!location.hash&&!history.state){\n  scheduleCompactSearch();return;\n }',
   'if(!measure&&emptyInitialForm&&!state.hasSearched&&bar.hidden&&!location.search&&!location.hash&&!history.state)return;');
  change("new IntersectionObserver(scheduleCompactSearch,{threshold:0}).observe($('#search'));",
   "new IntersectionObserver(rows=>{if(!$('#compact-search').hidden||rows.at(-1).boundingClientRect.bottom<=88)scheduleCompactSearch();}).observe($('#search'));");
 }
 return code;
}
// The pickers stay interactive on an empty form. Their counts and price
// suggestions need the result inventory. Before mount the action proxies
// return undefined. The normal render refreshes any open picker on mount.
function deferPickerInventory(code,replaceOnce){
 const waiting="preview.textContent='Количество отелей появится вместе с результатами.';";
 const meal=' const count=selectedCount??countMatchingHotels(model),complete=responseFor(state.search).phase===\'complete\';';
 code=replaceOnce(code,meal,
  ' if(!renderMealInventory(model,selectedCount,preview))'+waiting+
  '\n}\nfunction renderMealInventory(model,selectedCount,preview){\n'+meal);
 const mealEnd=" preview.classList.toggle('meal-preview-empty',count===0);";
 code=replaceOnce(code,mealEnd,mealEnd+'\n return true;');
 const budget=' const model={...appliedFilterModel(),filters:{...pickerFilters(),min,max}};';
 const args='min,max,preview,recovery,apply,priceScope';
 code=replaceOnce(code,budget,
  ' if(!renderBudgetInventory('+args+'))'+waiting+
  '\n}\nfunction renderBudgetInventory('+args+'){\n'+budget);
 code=replaceOnce(code,"Количество появится по мере загрузки.';return;}",
  "Количество появится по мере загрузки.';return true;}");
 return replaceOnce(code,'recovery.hidden=false;\n }\n}\nfunction openBudget(',
  'recovery.hidden=false;\n }\n return true;\n}\nfunction openBudget(');
}
async function splitResults({start,app,resultOwner=app,compact,partition,replaceOnce,hash,panel,flight}){
 start=deferPickerInventory(start,replaceOnce);
 start=messengerViewport(viewportProjection(start),replaceOnce);
 start=offerFunctions(deferResultHistory(start,replaceOnce));
 start=deferHotelActions(deferPanel(start,replaceOnce),replaceOnce);
 // On this empty LIVE route only, beforeResults owns every pre-mount
 // transition. The full list sort and paint are needed only after mount.
 start=replaceOnce(start,'function renderResults(options={}){',
  'function renderResults(options={}){if(!beforeResults(options))renderReadyResults(options);}\nfunction renderReadyResults(options){');
 // Only the pristine heading exists before mount. Keep its text here and
 // move provider status, partial-delivery and count formatting together.
 // The incremental summary callback also requires a painted result status.
 const empty="$('#results-summary').textContent=";
 const prompt="'Задайте направление, даты и состав туристов — предложения появятся после поиска.'";
 start=replaceOnce(start,empty+'pristine?'+prompt+':',empty);
 start=replaceOnce(start,'failed=!pristine&&!items.length&&resultDeliveryState(', 'failed=!items.length&&resultDeliveryState(');
 start=replaceOnce(start,'renderResultSummary(items,total,pristine);',
  'if(pristine)'+empty+prompt+';else renderResultSummary(items,total,false);');
 // Include controller references in the partition graph. Its real arguments
 // (view hash and bindings) only become available after partitioning.
 const anchor='const popularity=window.AnyTourHotelPopularityV1;';
 const marker='void ('+resultController.toString()+');';
 start=replaceOnce(start,anchor,marker+'\n'+anchor);
 const {core,bind,args,moved}=await partition(start,actions,selectedHelpers);
 if(/AnyTourFlight(?:DisplayV1|PickerV18)|flightDateText\s*\(/.test(core))throw Error('Unexpected early flight dependency');
 // Gallery paths changed in the form, outside this lazy factory. Keep
 // open tabs compatible only for this exact owner, bindings and arguments.
 const identity=hash(JSON.stringify([hash(resultOwner),hash(panel),hash(flight),bind,args,actions]));
 const gallery=identity==='1624ce641d7606602463f641b81b211dd448fad16b61fa15f0253f4a7a220991';
 const version=gallery?'b30374b4507c93a71ab3270763eb3186b5075ac58d266d63740384c846be3260':identity;
 const view=panel+'\n;\n'+flight+'\n;\n'+await compact("'use strict';window.AnyTourResultViewV1=Object.freeze({version:'"+version+"',create:"+bind+"});");
 if(gallery)require('node:assert/strict').equal(hash(view),'30026fd0c2a7c1dc9d5777f170b1d63cd5b5738d7649737fc7951b071c93f1bf',
  'Review result-view-v5 before changing a deferred module used by open tabs');
 const url="visualResource('result-view-v5.js')+'?v="+hash(view).slice(0,12)+"'";
 const install='panel=>{resultPanel=panel;({facetQueries,expandedFilterSections}=panel);}';
 const controller='const [beforeResults,'+actions.slice(1).join(',')+']=('+resultController.toString()+')("'+version+'",'+url+','+actions.length+',create=>create('+args+'),'+install+');';
 let initial=formHandoff(replaceOnce(fixedModalState(core),marker,controller));
 // Apply the same scheduling when the renderer is already available at
 // submit. Keep the desktop filter panel synchronous and deep links intact.
 initial=replaceOnce(initial,'renderResults(options);updateSearchUI(options?.deferFilterPanel);',
  'renderResults(options);updateSearchUI(true);');
 // The traveller may open the editor during loading. In that case the
 // regular renderer deliberately leaves the previous cards untouched.
 // If no cards have ever been painted, cancel must paint that snapshot.
 initial=replaceOnce(initial,'updateSearchUI();collapseSearch();renderFilters();updateURL();',
  'updateSearchUI();collapseSearch();if(saved&&!renderedSearchStatus)renderResults();else{renderFilters();updateURL();}');
 return {app:'/* Search3 entryapp '+hash(app)+' '+hash(panel)+' '+hash(flight)+' '+hash(view)+' */\n'+await compact(initialFormWork(initial),true),view,version,moved:[...moved]};
}
module.exports={initialFormWork,formHandoff,withoutPreviewStatus,viewportProjection,messengerViewport,splitResults,deferHotelActions,fixedModalState};
