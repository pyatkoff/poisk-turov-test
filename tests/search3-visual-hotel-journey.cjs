'use strict';
// Execute the connected owners with deferred responses, without DOM emulation
// or supplier access. Browser geometry is covered by the existing compiled gate.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'../v2/visual-search/app.js'),'utf8');
function slice(from,to){const a=app.indexOf(from),b=app.indexOf(to,a+from.length);assert(a>=0&&b>a,from);return app.slice(a,b);}
const priceOwner=slice('function isAnexMinimum(','function tourHeroHTML(');
const owners=priceOwner+slice('function hotelOfferCheckActive(','async function openOffer(')
 +slice('const unknownInfantCharge=','const priceNote=')
 +slice('function anexAdditionalUnconfirmed(','function rememberAndromedaFlightChoice(')
 +slice('function restoreProviderView(','const flightPairFor=')
 +slice('function leadReadyOffer(','function quotePriceChangeHTML(')
 +slice('function anexApplicationReceipt(','function openAnexApplicationPreview(')
 +slice('function openAnexConcreteCurrent(','function refreshHotel(');
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
function setup(provider='tourvisor',kind='concrete'){
 const search={origin:'Москва',country:'4',adults:2,ages:[0,8]},raw={anexKind:kind,anexSessionCurrent:true,offerRef:'anex_online:'+'a'.repeat(64),searchRef:'b'.repeat(32),anexGeneration:1,anexLocalHotelId:1};
 const listing={key:'one',hotelId:1,provider,raw,search,total:198600,room:'Family',meal:'AI',day:'2027-04-18',nights:7,adults:2,ages:[0,8]};
 const hotel={id:1,offers:[listing]},calls={quote:0,flights:0,expand:0,verify:0,additional:0,contacts:0,offerScreens:0,lists:0,rooms:0,roomSyncs:0},views=new Map();
 const nodes={'#modal':{open:true},'.hotel-section-nav':{dataset:{hotelId:'1'}},'#modal-footer':{hidden:false,innerHTML:''},'#hotel-detail-min':{textContent:''}};
 // The preview browser has window even when the optional public analytics owner is absent.
 const c={window:{AnyTourPrototypeLead:{canApply:()=>true}},console,Number,Set,Map,Promise,selectedOffer:{...listing},hotelOfferDraft:{hotelId:1,key:'one'},hotelDetailsView:{id:1,checkKey:'one'},modalType:'hotel-details',selectionGeneration:0,state:{search},anexCurrentDraft:null,anexApplicationDraft:null,anexFlightViews:new WeakMap(),hotels:[hotel],
  $:selector=>nodes[selector],data:{live:true,amount:v=>Number.isFinite(Number(v))&&Number(v)>0?Number(v):null,text:v=>String(v||''),meal:v=>v,quote:async()=>{calls.quote++;return {price:198600};},flights:async()=>{calls.flights++;throw Error('flight requests are optional');},verifyAnexConcrete:async()=>{calls.verify++;return {state:'current'};},verifyAnexAdditional:async()=>{calls.additional++;return {state:'additional_prices',finalPriceVerified:false,arithmeticApplied:true,searchPrice:{amount:198600},partySurcharge:{amount:700},calculatedTotal:{amount:199300,currency:'RUB'}};},expandAnexGroup:async()=>{calls.expand++;return {offers:[{...listing,key:'room',raw:{...raw,anexKind:'concrete'}}]};}},
  offerFromKey:key=>hotel.offers.find(o=>o.key===key),selectedTourHotel:()=>hotel,searchKey:s=>JSON.stringify(s),sameSelectedTourConditions:(a,b)=>a.room===b.room&&a.meal===b.meal&&a.day===b.day&&a.adults===b.adults&&JSON.stringify(a.ages)===JSON.stringify(b.ages),needsRefresh:o=>o.provider==='anex',flightPairFor:o=>o.variants?.[Number(o.flightChoiceId)]||null,
  retainedProviderView:o=>views.get(o?.key),rememberProviderView:(o,type,result,error='',pending=false)=>views.set(o.key,{offer:o,type,result,error,pending}),
  restoreProviderView:o=>{const v=views.get(o.key);if(!v)return false;c.selectedOffer=v.offer;if(v.type==='anex-current')c.openAnexConcreteCurrent(v.offer,v.result);if(v.type==='anex-additional')c.openAnexAdditionalEstimate(v.offer,v.result);return true;},
  renderRealOffer:()=>{calls.offerScreens++;c.modalType='offer';},syncHotelOfferSelection:()=>{calls.roomSyncs++;},openLeadPreview:o=>{calls.contacts++;calls.contactOffer=o;c.modalType='selected-tour';},openOffer:()=>{calls.offerScreens++;},loadRealFlights:async()=>{calls.flights++;},openFlightPicker:()=>{calls.flights++;},
  terminalizeSearchForVerification:()=>{},renderResults:()=>{},refreshOpenHotelRooms:()=>calls.rooms++,positionHotelRooms:()=>{},openAllOffers:()=>calls.lists++,toast:()=>{},refreshHotel:()=>{},openAnexPackageQuote:()=>{},loadAnexPackageQuote:async()=>{},renderAnexFlightInventory:()=>{},rememberUIRoute:()=>{},
  anexApplicationReceipt:(o,result)=>({price:Number(result.calculatedTotal.amount),finalPriceVerified:false,priceKind:'estimate'}),countryNames:{'4':'Турция'},mealLabel:o=>o.meal,esc:v=>v,money:v=>String(v),roomLabel:o=>o.room,displayMealLabel:o=>o.meal,dateText:v=>v,nightsText:v=>v,guestsText:()=> '2 взрослых и 2 ребёнка',showModal:()=>{calls.offerScreens++;}
 };
 vm.createContext(c);vm.runInContext(owners,c);return {c,calls,listing,hotel,views,nodes};
}
async function verifyAndromedaRoomQuote(){
 for(const outcome of ['verified','flights','unavailable','close','back','cached']){
  const {c,listing,calls,nodes}=setup('andromeda'),gate=deferred(),seen=[];
  listing.raw.quoteRequired=true;listing.raw.selectionEnabled=false;listing.cached=outcome==='cached';
  c.needsRefresh=()=>true;c.data.verifyAndromeda=o=>{assert.strictEqual(o.raw,listing.raw);calls.quote++;return gate.promise;};
  c.openAndromedaVerified=(o,quote)=>seen.push([o.key,quote.state]);
  c.openAndromedaFlightChoice=(o,quote)=>seen.push([o.key,quote.state]);
  c.applyAndromedaFlightChoice=()=>assert.fail('the room click cannot accept even a sole flight pair');
  assert.equal(calls.quote,0);
  c.continueHotelOffer(listing.key);
  if(outcome==='cached'){assert.equal(calls.quote,0);continue;}
  assert.equal(calls.quote,1);assert.equal(c.selectedOffer.loading,true);
  c.continueHotelOffer(listing.key);assert.equal(calls.quote,1,'repeated room intent shares the pending selection');
  if(outcome==='close')nodes['#modal'].open=false;
  if(outcome==='back')c.modalType='all-offers';
  if(outcome==='unavailable')gate.reject(Object.assign(Error('Тур недоступен'),{code:'offer_unavailable',retryable:false}));
  else gate.resolve(outcome==='flights'?{state:'flight_selection_required',flights:[{direction:'0'},{direction:'1'}]}:{state:'quote_verified'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.contacts,0);
  if(outcome==='unavailable')assert.equal(c.selectedOffer.quoteErrorTerminal,true);
  assert.deepEqual(seen,outcome==='verified'?[[listing.key,'quote_verified']]:outcome==='flights'?[[listing.key,'flight_selection_required']]:[]);
 }
 const {c,listing,nodes}=setup('andromeda'),view={type:'andromeda-verified',result:{state:'quote_verified'}};
 let applications=0;
 Object.assign(c,{icon:()=>'',andromedaQuoteCurrent:()=>true,andromedaApplicationReceipt:()=>c.andromedaApplicationDraft,
  retainedProviderView:()=>view,providerApplicationBodyHTML:()=>'',providerApplicationFooterHTML:()=>'',
  window:{AnyTourPrototypeLead:{bindProviderApplication:()=>applications++}},showModal:type=>{c.modalType=type;}});
 nodes['#modal'].classList={add(){}};
 vm.runInContext(slice('function andromedaApplicationAction(','function showAndromedaExpired(')
  +slice('function openAndromedaApplicationPreview(','async function applyAndromedaFlightChoice('),c);
 for(const delta of [100,-100,0]){
  c.modalType='andromeda-verified';delete view.acceptedApplicationPrice;
  const price=listing.total+delta,receipt=c.andromedaApplicationDraft={price,offerRef:'one',flights:[]},before=applications;
  const action=c.andromedaApplicationAction(listing,receipt);
  if(delta){
   assert.ok(action.includes('data-accept-price="'+price+'"'));assert.ok(action.includes('Принять'));
   c.openAndromedaApplicationPreview();c.openAndromedaApplicationPreview(String(listing.total));assert.equal(applications,before);
   c.openAndromedaApplicationPreview(String(price));assert.equal(view.acceptedApplicationPrice,price);
  }else{assert.ok(!action.includes('data-accept-price'));c.openAndromedaApplicationPreview();}
  assert.equal(applications,before+1);
 }
 console.log('PASS one explicit Andromeda room check, pending/close/back/cache, explicit flight selection and exact changed price acceptance');
}
function verifyResultCardEntry(){
 const dispatcher=slice("case 'offer':{const key=b.dataset.key", "case 'start-lead':");
 for(const provider of ['tourvisor','anex','andromeda','fixture'])for(const cardEntry of [false,true]){
  const clicked={key:'clicked-second',hotelId:7,provider,raw:{},total:90000},first={...clicked,key:'other-first',raw:{}},previous={key:'old',hotelId:9,raw:{}};
  const calls=[],c={b:{dataset:{key:clicked.key,...(cardEntry?{cardEntry:'true'}:{})}},hotelOfferDraft:{hotelId:9,key:'old'},selectionGeneration:3,selectedOffer:previous,state:{search:{}},
   offerFromKey:key=>[first,clicked].find(o=>o.key===key),cancelHotelOfferCheck:()=>calls.push('cancel'),
   openHotelDetails:(id,route)=>calls.push({type:'rooms',id,route,draft:c.hotelOfferDraft}),openOffer:(key,retained)=>calls.push({type:'offer',key,retained}),sameSelectedTourConditions:()=>false,searchKey:()=>''};
  vm.createContext(c);vm.runInContext(slice("function cardOpensRooms(","function cardHTML(")+"function dispatch(){switch('offer'){"+dispatcher+"}}",c);c.dispatch();
  if(cardEntry&&['tourvisor','anex'].includes(provider)){
   const entry=calls.find(x=>x?.type==='rooms');assert(entry,provider+' result card enters existing hotel rooms');assert.equal(entry.id,7);assert.equal(entry.route.entryOfferKey,clicked.key);
   assert.equal(c.hotelOfferDraft.key,'old','the result card delegates entry without selecting a room');
   assert.equal(calls.some(x=>x?.type==='offer'),false);
  }else assert.equal(calls.at(-1).type,'offer','explicit details and unsupported sources retain their old route');
  assert.strictEqual(c.selectedOffer,previous,'entry does not mint or overwrite a quote, flight choice or browser price');
 }
 const room={open:false},other={open:false},more={setAttribute:(name,value)=>{more[name]=value;}},key='clicked-second';
 const steps=[];
 const row={dataset:{offerKey:key},closest:selector=>selector==='.room-overview'?room:selector==='.hotel-room-more'?more:null};
 const hotel={id:7,offers:[{key:'first',provider:'tourvisor'},{key,provider:'tourvisor'}]};
 const c={window:{V2_CONFIG:{},AnyTourHotelDetails:{create(){}}},data:{},hotelDetailsRequest:0,hotelDetailsView:{id:7,restored:{entryOfferKey:key}},selectedOffer:null,hotels:[hotel],modalType:'hotel-details',
  $:selector=>selector==='#modal'?{open:true}:null,$$:selector=>selector==='.room-offer-choice'?[{dataset:{offerKey:'first'},closest:()=>other},row]:[],
  hotelDetailsOwner:(save=c.rememberUIRoute)=>({openHotelDetails:()=>{save();return hotel.offers;}}),captureOfferInventory:(hotel,offers)=>({hotel,offers}),renderHotelRooms(){},
  rememberUIRoute(){steps.push('history');},positionHotelRooms(anchor){assert.strictEqual(anchor,row,'scroll to the same offer that was opened');steps.push('position');}};
 vm.createContext(c);vm.runInContext(priceOwner+slice('function openHotelDetails(id,','function positionHotelRooms('),c);c.renderHotelDetails();
 assert.equal(room.open,true,'the clicked room is expanded after the lazy hotel owner renders');assert.equal(other.open,false,'other rooms are not expanded');assert.equal(more.open,'','clicked tail offer is not hidden in More');
 // Opening the list anchors the clicked offer without marking an unverified room as chosen.
 hotel.offers[1]={key,provider:'anex',raw:{anexKind:'concrete'}};
 c.hotelOfferDraft={hotelId:7,key:'first'};c.selectionGeneration=4;c.cancelHotelOfferCheck=()=>{};
 c.showModal=()=>{};c.$=selector=>selector==='#modal'?{open:true,classList:{add(){}}}:null;
 room.open=false;delete more.open;c.openHotelDetails(7,{entryOfferKey:key});
 assert.equal(c.hotelOfferDraft,null);assert.equal(c.hotelDetailsView.entryKey,key,'the clicked offer is an entry anchor until a room is chosen');assert.equal(c.selectionGeneration,5);
 assert.equal(room.open,true);assert.equal(more.open,'');assert.equal(c.hotelDetailsView.roomEntryPending,false);
 assert.deepEqual(steps,['position','history','position','history'],'do not measure the collapsed layout to save an intermediate history state');
 // Simulate fresh rows with no selected price. The untouched row deliberately
 // has no controls and the quoted amount cannot be rewritten.
 for(const provider of ['tourvisor','anex']){
  const previews=[],price=Object.freeze({textContent:'от 90 000 ₽'});
  const clicked={dataset:{offerKey:key},append:el=>previews.push(el),querySelector:s=>s==='.hotel-room-price>strong'?price:null};
  const fresh={hotelDetailsView:{entryKey:key},hotelOfferDraft:null,$:()=>null,$$:()=>[{dataset:{offerKey:'other'}},clicked],
   document:{createElement:()=>({dataset:{}})},unconfirmedOfferQuote:()=>false,needsRefresh:()=>false,terminalOfferQuote:()=>false,
   hotelOfferCheckActive:()=>false,hasSelectedHotelFlights:()=>false,esc:s=>s};
  vm.runInNewContext(slice('function syncHotelFlightSelection(','function selectHotelFlight(')+slice('function syncHotelOfferSelection(','function observeHotelRoomChoices('),fresh);
  fresh.syncHotelOfferSelection(7,[{key:'other'},{key,provider}],{roomPrices:{}});
  assert.equal(previews.length,Number(provider==='tourvisor'));
  if(previews.length){
   assert.match(previews[0].innerHTML,/data-action="hotel-flights" data-key="clicked-second"/);
   assert.equal(previews[0].dataset.listingPrice,price.textContent);
  }
 }
 let top=null;
 const body={scrollTop:0,clientHeight:380,getBoundingClientRect:()=>({top:10}),scrollTo:position=>{top=position.top;}};
 c.$=selector=>({'#modal-body':body,'#hotel-rooms-heading':{getBoundingClientRect:()=>({top:100})},'.hotel-section-nav':{offsetHeight:40}})[selector];
 c.syncHotelSectionNavigation=()=>{};vm.runInContext(slice('function positionHotelRooms(','let renderedCardLimit='),c);
 const anchor=(start,bottom)=>({getBoundingClientRect:()=>({top:start}),querySelector:()=>({getBoundingClientRect:()=>({bottom})})});
 c.positionHotelRooms(anchor(150,290));assert.equal(top,34,'a nearby selected offer keeps the section heading in view');
 c.positionHotelRooms(anchor(1000,1550));assert(top>=1000-10-56&&1550-10-top<=body.clientHeight,'the action of a long tail offer is visible');
 console.log('PASS exact TV and ANEX result-card rooms entry; selected key, room and scroll target agree; supplier calls0');
}
async function verifyRoomReveal(){
 const code=priceOwner+slice('function openHotelDetails(id,','function positionHotelRooms(')+slice('function showModal(','function closeModal(');
 for(const mode of ['warm','cold','retry','closed','render-error','cold-error']){
  let failures=mode==='render-error'?2:mode==='cold-error'?1:0;
  const steps=[],gate=deferred(),noop=()=>{},owner={create:noop},key='card-offer';
  const hotel={id:7,name:'Hotel',offers:[{key,provider:'tourvisor',hotelId:7}]};
  const body={set scrollTop(value){
   assert(modal.open,'do not flush layout on a closed dialog');
   assert.equal(value,0);
  }},loading={},row={dataset:{offerKey:key},closest:()=>null};
  const modal={open:false,dataset:{},classList:{add:noop,toggle:noop},showModal(){
   assert(!this.open);assert.equal(c.document.body.style.overflow,'hidden');this.open=true;
   steps.push(body.innerHTML.includes('room-offer-choice')?'show rows':'show shell');
  }};
  const nodes={'#modal':modal,'#modal-title':{focus:()=>steps.push('focus')},'#modal-kicker':{},
   '#modal-footer':{},'#modal-body':body,'#hotel-details-load':mode==='render-error'?null:loading};
  const c={window:{AnyTourHotelDetails:['warm','render-error'].includes(mode)?owner:null},document:{body:{style:{}}},data:{},hotels:[hotel],
   $:s=>nodes[s],$$:s=>s==='.room-offer-choice'?[row]:[],hotelDetailsView:null,hotelDetailsRequest:0,hotelOfferDraft:null,
   selectedOffer:null,homeFormOnly:false,modalType:'',modalHistory:[],restoringModal:false,hotelRoomObserver:null,
   enterUIHistory:noop,closeInlineSearchPicker:noop,updateModalBack:noop,hydrate:()=>assert.fail('static icons were already mounted at startup'),syncDestinationViewport:noop,
   queueMicrotask,rememberUIRoute:noop,refreshProviderQuoteExpiry:noop,captureOfferInventory:noop,loadHotelDetails:()=>gate.promise,
   hotelDetailsOwner:()=>({openHotelDetails(id,state){
    assert.equal(id,7);assert.equal(state.preferredOfferKey,key);
    if(failures-- > 0)throw Error('mount failed');
    body.innerHTML='<div class="room-offer-choice"></div>';steps.push('mount');return hotel.offers;
   }}),
   positionHotelRooms(anchor){assert(modal.open);assert.equal(anchor,row);steps.push('position');}};
  vm.runInNewContext(code,c);c.openHotelDetails(7,{entryOfferKey:key});
  if(mode==='warm'){
   assert.deepEqual(steps,['mount','show rows','focus','position']);continue;
  }
  if(mode==='render-error'){
   assert(modal.open);assert.match(body.innerHTML,/retry-hotel-details/);
   c.renderHotelDetails();assert.match(body.innerHTML,/retry-hotel-details/);
   c.renderHotelDetails();
   assert.deepEqual(steps,['show shell','focus','mount','position']);continue;
  }
  assert.deepEqual(steps,['show shell','focus']);assert.match(body.innerHTML,/hotel-details-load/);
  assert.match(loading.innerHTML,/role="status"/);
  if(mode==='closed')modal.open=false;
  if(mode==='retry'){
   gate.reject(Error('offline'));await new Promise(resolve=>setImmediate(resolve));
   assert.match(loading.innerHTML,/retry-hotel-details/);
   c.window.AnyTourHotelDetails=owner;c.renderHotelDetails();
  }else{
   c.window.AnyTourHotelDetails=owner;gate.resolve(owner);await new Promise(resolve=>setImmediate(resolve));
  }
  if(mode==='cold-error'){assert.match(loading.innerHTML,/retry-hotel-details/);c.renderHotelDetails();}
  assert.deepEqual(steps,mode==='closed'?['show shell','focus']:['show shell','focus','mount','position']);
 }
 console.log('PASS warm rooms mounted before reveal, cold loading shell, retry and late close');
}
async function verifyChoiceComposition(){
 const {c,listing,nodes,calls}=setup();
 const panel={hidden:false,insertBefore:node=>{node.parentElement=panel;},querySelector:()=>null},label={hidden:true,append:node=>{node.parentElement=label;}},classes=new Set(),choice={textContent:'',classList:{toggle(){}},setAttribute(){}};
 const row={dataset:{offerKey:listing.key},classList:{toggle:(name,on)=>on?classes.add(name):classes.delete(name)},setAttribute(){},removeAttribute(){},querySelector:selector=>({'.hotel-room-price':panel,'.room-choice-selected':label,'[data-action="select-hotel-offer"]':choice})[selector]};
 nodes['#hotel-detail-price-status']={textContent:''};nodes['#hotel-detail-offers']={dataset:{},disabled:false,textContent:''};
 Object.assign(c,{$$:()=>[row],hotelOffers:()=>[listing],cardPriceNote:()=> 'Цена из выдачи · требует проверки',syncHotelFlightSelection(){},fuelAmount:()=>null,fuelIncludedInPrice:()=>false,offerQuoteErrorText:()=> 'Предложение недоступно'});
 vm.runInContext(priceOwner+slice('function retainedSelectionPrice(','function cardFlightStatus(')+slice('function selectedPriceStatus(','function fuelDisclosureHTML(')+slice('function syncHotelOfferSelection(','function observeHotelRoomChoices('),c);
 const sync=()=>c.syncHotelOfferSelection(1,[listing]),button=nodes['#hotel-detail-offers'],status=nodes['#hotel-detail-price-status'];
 sync();assert.equal(panel.hidden,true);assert.equal(label.hidden,false);assert.strictEqual(choice.parentElement,label,'same selected toggle stays visible as the ordinary return anchor');assert.equal(button.textContent,'Проверить тур');assert.equal(status.textContent,'Цена из выдачи · требует проверки');assert.equal(status.textContent.includes(listing.room),false,'row facts are not duplicated in the price status');
 c.selectedOffer={...listing,tour:{price:198600},quoteListingTotal:198600};sync();assert.equal(button.textContent,'Продолжить');assert.equal(status.textContent,'Цена предложения · перелёт уточняется');
 c.window.V2_CONFIG={search3ContactMode:'messenger-only'};sync();
 assert.equal(button.textContent,'Выбрать способ связи');assert.equal(button.dataset.action,'continue-hotel-offer');assert.equal(button.dataset.key,listing.key);
 c.data.scenario='snapshot';sync();assert.equal(button.textContent,'Смотреть тур');
 delete c.data.scenario;delete c.window.V2_CONFIG;
 c.selectedOffer={...c.selectedOffer,hotelFlightPreview:true,pricePending:true};sync();assert.equal(button.disabled,true);assert.equal(nodes['#hotel-detail-min'].textContent,'Цена уточняется');assert.match(status.textContent,/Цена выбранной пары не передана/);
 c.selectedOffer={...listing,quoteError:'expired',quoteErrorTerminal:true};sync();assert.equal(button.disabled,false);assert.equal(button.textContent,'К результатам');assert.equal(button.dataset.action,'close-modal');assert.equal(button.dataset.key,undefined,'terminal recovery cannot replay the quote');
 c.selectedOffer={...listing,quoteError:'temporary'};sync();assert.equal(button.disabled,false);assert.equal(button.textContent,'Повторить проверку');assert.equal(button.dataset.action,'continue-hotel-offer');assert.equal(button.dataset.key,listing.key,'a temporary failure retains its explicit retry');
 c.selectedOffer={...listing,tour:{price:198600},quoteListingTotal:198600};sync();assert.equal(button.textContent,'Продолжить');assert.equal(button.dataset.action,'continue-hotel-offer');
 c.hotelOfferDraft=null;sync();assert.equal(panel.hidden,false,'alternatives recover their own comparable price/action');assert.equal(label.hidden,true);assert.strictEqual(choice.parentElement,panel,'unselected toggle returns to its original price panel');
 const breakfast={...listing,key:'breakfast',meal:'BB',total:235000};
 c.hotelOffers=()=>[listing,breakfast];nodes['#hotel-room-meal']={value:'BB'};c.syncHotelOfferSelection(1);
 assert.equal(nodes['#hotel-detail-min'].textContent,'235000','footer price stays inside the current meal filter when refreshed');
 nodes['#hotel-room-meal'].value='HB';c.syncHotelOfferSelection(1);
 assert.equal(button.dataset.action,'clear-hotel-room-meal');assert.equal(button.disabled,false);assert.match(status.textContent,/с другим питанием/);
 assert.equal(nodes['#hotel-detail-min'].textContent,'Нет предложений','an alternative meal cannot supply a price for the missing choice');
 const control=nodes['#hotel-room-meal'];control.dataset={id:'1'};let focused=false;control.focus=()=>{focused=true;};
 c.refineHotelRoomMeal=(id,meal='')=>{assert.equal(id,1);control.value=meal;c.syncHotelOfferSelection(id);};
 const recovery=app.match(/^ case 'clear-hotel-room-meal':[^\n]+/m)[0];
 vm.runInContext(`switch('clear-hotel-room-meal'){${recovery}}`,c);
 assert.equal(control.value,'');assert(focused);assert.equal(button.dataset.action,'hotel-section');assert.equal(calls.quote+calls.expand+calls.flights,0);
 for(const outcome of ['healthy','empty','error']){
  const {c,calls,listing}=setup();c.selectedOffer={...listing,tour:{price:198600},quoteListingTotal:198600,flightsLoaded:true,variants:outcome==='empty'?[]:[{}],flightsError:outcome==='error'?'temporary':''};
  await c.openHotelFlights('one');assert.equal(calls.quote,0);assert.equal(calls.flights,Number(outcome!=='healthy'),outcome+' uses the existing explicit retry owner');assert.equal(c.selectedOffer.flightChoiceId,undefined,'inventory reopening never chooses a default');
 }
 console.log('PASS approved Site220 receiver: single selected total, current check/continue, unknown/terminal guards, alternative prices and healthy-only cached optional flights');
}
async function verifyTerminalRecovery(){
 for(const outcome of ['unavailable','expired','retained','loading','flights-loading','temporary','ready']){
  const {c,calls,listing,views}=setup(),price={textContent:'198600'},preview={dataset:{listingPrice:'198600'},innerHTML:'<button data-action="hotel-flights">old action</button>',removed:false,remove(){this.removed=true;},querySelector:()=>({})};
  const row={querySelector:selector=>selector==='.room-flight-preview'?(preview.removed?null:preview):selector==='.hotel-room-price>strong'?price:null,append(){}};
  c.document={createElement:()=>preview};
  vm.runInContext(slice('function syncHotelFlightSelection(','function selectHotelFlight('),c);
  if(['unavailable','expired'].includes(outcome))c.selectedOffer={...listing,quoteError:outcome,quoteErrorCode:'offer_'+outcome};
  if(outcome==='retained')views.set(listing.key,{offer:{...listing,quoteError:'unconfirmed',quoteErrorTerminal:true}});
  if(outcome==='loading')c.selectedOffer={...listing,loading:true};
  if(outcome==='flights-loading')c.selectedOffer={...listing,tour:{price:198600},flightsLoading:true,hotelFlightPreview:true};
  if(outcome==='temporary')c.selectedOffer={...listing,quoteError:'temporary'};
  if(outcome==='ready')c.selectedOffer={...listing,tour:{price:198600}};
  c.syncHotelFlightSelection(row,listing,true);
  if(['unavailable','expired','retained'].includes(outcome)){
   assert.equal(preview.removed,true,outcome+' removes the unusable flight invitation');await c.openHotelFlights(listing.key);assert.equal(calls.quote,0);assert.equal(calls.flights,0,'terminal noReplay guard stays authoritative');
  }else if(['loading','flights-loading'].includes(outcome)){
   assert.doesNotMatch(preview.innerHTML,/data-action="hotel-flights"/,'a pending check is a status, never an inert action');assert.match(preview.innerHTML,/role="status"/);assert.match(preview.innerHTML,outcome==='loading'?/Проверяем цену тура/:/Получаем варианты перелёта/,'pending status precedes picker preservation');
  }else assert.match(preview.innerHTML,/data-action="hotel-flights"/,'ordinary optional flight choice remains available after '+outcome);
 }
 console.log('PASS terminal room recovery: unavailable/expired/retained remove inert flights; pending status; temporary retry and successful optional choice retained; supplier/lead calls0');
}
async function verifySite215Journey(){
 const {JSDOM,VirtualConsole}=require('jsdom');
const root=path.resolve(__dirname,'../v2/visual-search');
const pause=()=>new Promise(resolve=>setTimeout(resolve,20));
async function run(width,lazy=false){
 const faults=[],reads=[],counts={quote:0,flights:0},vc=new VirtualConsole();vc.on('jsdomError',e=>faults.push(e.message));
 const dom=new JSDOM(fs.readFileSync(root+'/index.html','utf8'),{url:'https://fixture.test/?scenario=flights&searched=1',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc}),w=dom.window,d=w.document;
 try{
  w.CSS={escape:v=>String(v).replace(/[^a-zA-Z0-9_-]/g,x=>'\\'+x)};w.structuredClone=structuredClone;w.innerWidth=width;w.innerHeight=900;w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=function(){};
  w.IntersectionObserver=class{observe(){}disconnect(){}unobserve(){}};w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  w.matchMedia=q=>({matches:/max-width/.test(q)?width<=Number(q.match(/\d+/)?.[0]||0):/min-width/.test(q)?width>=Number(q.match(/\d+/)?.[0]||0):false,addEventListener(){},removeEventListener(){}});
  w.fetch=async input=>{const u=new URL(input,w.location.href);assert.equal(u.origin,'https://fixture.test');assert.equal(u.pathname,'/fixtures/live-search-2026-09-23.json');reads.push(u.pathname);return {ok:true,json:async()=>JSON.parse(fs.readFileSync(root+u.pathname,'utf8'))};};
  for(const f of ['fixture-data.js','local-db-parser.js','recorded-data.js','../prototype-search/search-lifecycle-v1.js','flight-picker-v18.js','preview-lead.js','filter-panel-v1.js','offer-list-v1.js','hotel-details-v1.js','flight-picker-ui-v1.js'])w.eval(fs.readFileSync(root+'/'+f,'utf8'));
  const data=w.AnyTourPrototypeData,emptyRetry=width===430&&!lazy;w.AnyTourPrototypeData={...data,quote:async(...args)=>{counts.quote++;return data.quote(...args);},flights:async(...args)=>{counts.flights++;if(emptyRetry&&counts.flights===1)return [];return data.flights(...args);}};
  w.eval(fs.readFileSync(root+'/app.js','utf8'));await pause();await pause();
  const get=s=>{const n=d.querySelector(s);assert(n,s);return n;},click=s=>get(s).click(),settle=async predicate=>{for(let i=0;i<100&&!predicate();i++)await pause();assert(predicate(),'asynchronous selection settled');};
  click('.hotel-card [data-action="hotel-details"]');await pause();
  click('[data-action="select-hotel-offer"]');
  const key=get('.room-offer-choice.selected').dataset.offerKey;
  await settle(()=>d.querySelector('#prototype-lead-form'));assert.equal(counts.quote,1,'one explicit exact-room action reaches checked contacts');assert.equal(counts.flights,0,'ordinary manager path never fetches flights');
  if(!lazy){
   click('[data-action="modal-back"]');await settle(()=>d.querySelector('.room-offer-choice.selected'));
   click('.room-offer-choice.selected [data-action="hotel-flights"]');if(emptyRetry){await settle(()=>counts.flights===1&&d.querySelector('.room-flight-preview [data-action="hotel-flights"]'));click('.room-flight-preview [data-action="hotel-flights"]');}await settle(()=>d.querySelector('.hotel-flight-inline [name="flight-pair"]'));
   assert.equal(get('#modal-title').textContent.includes('Ваш тур'),false,'inline flights do not insert another offer screen');
   assert.equal(d.querySelectorAll('.hotel-flight-inline [name="flight-pair"]:checked').length,0,'loading inventory never commits a default pair');
   click('.hotel-flight-inline [name="flight-pair"][value="23"]');assert.equal(get('#hotel-detail-offers').disabled,true,'unknown pair price cannot continue');assert.equal(get('#hotel-detail-min').textContent,'Цена уточняется');
   click('[data-action="defer-hotel-flight"]');assert.equal(get('.room-offer-choice.selected .hotel-room-price>strong').textContent,get('#hotel-detail-min').textContent,'manager fallback restores the same checked amount in row and footer');
   click('.room-offer-choice.selected [data-action="hotel-flights"]');await settle(()=>d.querySelector('.hotel-flight-inline [name="flight-pair"]'));
   click('.hotel-flight-inline [name="flight-pair"][value="1"]');const value=get('#hotel-detail-min').textContent;
   assert.equal(get('.room-offer-choice.selected').dataset.offerKey,key);click('#hotel-detail-offers');await settle(()=>d.querySelector('#prototype-lead-form'));
   assert(get('#modal-footer').textContent.includes(value),'same whole-tour pair amount reaches contacts');
  }
  const form=get('#prototype-lead-form'),phone=get('[name="phone"]');phone.value='70000001234';phone.dispatchEvent(new w.Event('input',{bubbles:true}));get('[name="consent"]').checked=true;get('[name="consent"]').dispatchEvent(new w.Event('input',{bubbles:true}));
  const previous=get('#modal-footer').textContent,requests={...counts};
  if(lazy==='terminal'){w.AnyTourPrototypeData.flights=async()=>{counts.flights++;throw Object.assign(Error('expired'),{code:'offer_expired',retryable:false});};click('[data-action="contact-flights"]');await settle(()=>!d.querySelector('#prototype-lead-form')&&d.querySelector('#modal-body .error-text[role="alert"]'));assert.match(get('#modal-body .error-text[role="alert"]').textContent,/Срок предложения истёк/);assert.equal(d.querySelectorAll('[data-action="confirm-tour"],#modal [type="submit"]').length,0,'expired quote has no eligible application');assert.deepEqual(faults,[]);return {width,lazy,terminal_price_revoked:true,supplier_requests:0,lead_requests:0};}
  if(typeof lazy==='string'){
   let resolve;const gate=new Promise(r=>resolve=r);w.AnyTourPrototypeData.flights=async(...args)=>{counts.flights++;await gate;return data.flights(...args);};
   click('[data-action="contact-flights"]');assert.strictEqual(get('#prototype-lead-form'),form,'lazy loading preserves the same form nodes');assert.equal(get('[name="phone"]').value,'70000001234');assert.equal(get('#modal-footer').textContent,previous);
   click('[data-action="'+(lazy==='late-back'?'modal-back':'close-modal')+'"]');resolve();await pause();await pause();assert.equal(d.querySelectorAll('#tour-flight-options').length,0,'late inventory cannot reopen the editor');
   if(lazy==='late-back'){click('#hotel-detail-offers');await settle(()=>d.querySelector('#prototype-lead-form'));assert.equal(get('[name="phone"]').value,'70000001234');}
   assert.equal(counts.quote,1);assert.equal(counts.flights,1);assert.deepEqual(faults,[]);return {width,lazy,late_reply_rejected:true,form_node_preserved:true,supplier_requests:0,lead_requests:0};
  }
  click('[data-action="contact-flights"]');await settle(()=>d.querySelector('#tour-flight-options [name="flight-pair"]'));
  assert.equal(counts.quote,requests.quote,'contact editing reuses current quote');assert.equal(counts.flights,requests.flights+Number(lazy),'known inventory is reused; lazy inventory loaded once');
  const chosen=get('[name="flight-pair"][value="2"]');chosen.click();click('[data-action="modal-back"]');
  assert(get('#prototype-lead-form'),'Cancel returns straight to contacts');assert.equal(get('#modal-footer').textContent,previous);assert.equal(get('[name="phone"]').value,'70000001234');assert.equal(get('[name="consent"]').checked,true,'Cancel retains the original consent identity');
  click('[data-action="contact-flights"]');await settle(()=>d.querySelector('#tour-flight-options [name="flight-pair"]'));click('[name="flight-pair"][value="2"]');const changed=get('#flight-total').textContent;click('[data-action="apply-flight"]');
  assert(get('#prototype-lead-form'),'Apply returns straight to contacts without room confirmation');assert(get('#modal-footer').textContent.includes(changed));assert.equal(get('[name="phone"]').value,'70000001234');assert.equal(get('[name="consent"]').checked,false,'changed pair resets separate consent');
  assert.equal(counts.quote,1);assert.equal(counts.flights,1+Number(emptyRetry));assert.deepEqual(faults,[]);assert.deepEqual(reads,['/fixtures/live-search-2026-09-23.json']);
  return {width,lazy,key,counts,contact_apply_cancel:true,phone_retained:true,consent_reset:true,supplier_requests:0,lead_requests:0};
 }catch(error){console.error('JOURNEY FAILURE',width,lazy,error,faults);throw error;}finally{await pause();dom.window.close();}
}
 const records=[];for(const width of [430,1280])for(const lazy of [false,true])records.push(await run(width,lazy));for(const lazy of ['late-back','late-close','terminal'])records.push(await run(430,lazy));
 console.log('PASS actual Site215 UI boundary: '+JSON.stringify(records));
}

async function run(){
 {const {c,listing,views}=setup();vm.runInContext(slice('function selectHotelFlight(','function syncHotelOfferSelection('),c);c.syncHotelOfferSelection=()=>{};c.withFlightPair=(o,id)=>({...o,flightChoiceId:id,total:201000,pricePending:false});c.selectedOffer={...listing,tour:{price:198600},quoteListingTotal:198600,variants:[{}]};c.selectHotelFlight('one','0');assert.equal(views.get('one').type,'tourvisor-selection');assert.equal(views.get('one').offer.total,201000,'explicit inline pair reaches the existing retained view used on reopen');c.deferHotelFlight('one');assert.equal(views.get('one').offer.total,198600);assert.equal(views.get('one').offer.flightChoiceId,null,'explicit manager choice replaces the retained priced pair without new quote');}
 {const {c,calls}=setup();await c.openLeadWithQuote('one');assert.equal(calls.quote,1);assert.equal(calls.flights,0);assert.equal(calls.offerScreens,0);assert.equal(calls.contacts,1);assert.equal(calls.contactOffer.total,198600);assert.equal(calls.roomSyncs,1,'ready application skips the redundant room update');}
 {const {c,calls,views,listing}=setup();c.data.quote=async()=>{calls.quote++;return {price:199000};};await c.openLeadWithQuote('one');assert.equal(calls.contacts,0);assert.equal(c.selectedOffer.priceAcceptancePending,true);assert.equal(calls.roomSyncs,2,'changed quote updates the room before acceptance');c.acceptSelectedOfferPrice('one');assert.equal(calls.contacts,1);assert.equal(calls.contactOffer.total,199000);assert.equal(views.get('one').offer.priceAcceptancePending,false,'explicit acceptance replaces the retained pending status');c.modalType='hotel-details';c.selectedOffer={...listing};assert(c.restoreProviderView(listing));await c.openLeadWithQuote('one');assert.equal(calls.quote,1,'ordinary Back/reopen retains the same accepted exact price');assert.equal(calls.contacts,2);assert.equal(calls.contactOffer.total,199000);}
 for(const mismatch of ['raw','search','price','room','party','closed','unknown','amount']){
  const {c,calls,listing,nodes}=setup();c.selectedOffer={...listing,tour:{price:199000},total:199000,quoteListingTotal:listing.total,priceAcceptancePending:true};
  if(mismatch==='raw')c.selectedOffer.raw={};if(mismatch==='search')c.state.search={...listing.search,origin:'Казань'};if(mismatch==='price')listing.total++;if(mismatch==='room')c.selectedOffer.room='Other';if(mismatch==='party')c.selectedOffer.ages=[8];if(mismatch==='closed')nodes['#modal'].open=false;if(mismatch==='unknown')c.selectedOffer.tour.price=null;if(mismatch==='amount')c.selectedOffer.tour.price=200000;
  c.acceptSelectedOfferPrice('one');assert.equal(calls.contacts,0,mismatch+' cannot accept a stale or unknown amount');assert.equal(calls.quote,0,'acceptance never starts a replacement quote');assert.equal(c.selectedOffer.priceAcceptancePending,true);
 }
 {const {c,calls,listing}=setup();const pair={price:201000};c.selectedOffer={...listing,tour:{price:198600},quoteListingTotal:198600,total:201000,variants:[pair],flightChoiceId:'0'};await c.openLeadWithQuote('one');assert.equal(calls.quote,0);assert.equal(calls.contacts,1);assert.equal(calls.contactOffer.total,201000,'reuse the exact selected pair total');}
 for(const mismatch of ['raw','search','room','party','price']){
  const {c,calls,listing}=setup();c.selectedOffer={...listing,tour:{price:1},quoteListingTotal:198600};
  if(mismatch==='raw')c.selectedOffer.raw={};if(mismatch==='search')c.selectedOffer.search={...listing.search,origin:'Казань'};if(mismatch==='room')c.selectedOffer.room='Standard';if(mismatch==='party')c.selectedOffer.ages=[8];if(mismatch==='price')c.selectedOffer.quoteListingTotal=111;
  await c.openLeadWithQuote('one');assert.equal(calls.quote,1,mismatch+' cannot borrow an earlier price');assert.equal(calls.contactOffer.total,198600);
 }
 for(const interrupt of ['close','new-selection','new-generation']){
  const {c,calls,nodes}=setup(),gate=deferred();c.data.quote=()=>{calls.quote++;return gate.promise;};
  const pending=c.openLeadWithQuote('one');await c.openLeadWithQuote('one');assert.equal(calls.quote,1,'double action shares the current pending intent');
  if(interrupt==='close'){c.cancelHotelOfferCheck();nodes['#modal'].open=false;}if(interrupt==='new-selection')c.hotelOfferDraft={hotelId:1,key:'other'};if(interrupt==='new-generation')c.selectionGeneration++;
  gate.resolve({price:199000});await pending;assert.equal(calls.contacts,0,'late quote after '+interrupt+' cannot navigate');if(interrupt==='close'){assert.equal(c.selectedOffer.loading,false);nodes['#modal'].open=true;c.data.quote=async()=>({price:199000});await c.openLeadWithQuote('one');assert.equal(calls.contacts,0,'changed quote cannot silently continue after close');c.acceptSelectedOfferPrice('one');assert.equal(calls.contacts,1,'explicit re-entry accepts only its own changed amount');}
 }
 {const {c,calls}=setup();c.data.quote=async()=>{calls.quote++;throw Object.assign(Error('expired'),{code:'offer_expired',retryable:false});};await c.openLeadWithQuote('one');await c.openLeadWithQuote('one');assert.equal(calls.quote,1,'terminal quote is not replayed');assert.equal(calls.contacts,0);assert.equal(calls.offerScreens,0);assert.equal(c.selectedOffer.quoteErrorTerminal,true);}
 for(const outcome of ['success','expired','unknown']){
  const {c,calls,listing,hotel}=setup(),gate=deferred(),quoted={price:199000};let wire=0;
  hotel.offers.push({...listing,key:'two',room:'Other',raw:{...listing.raw}});
  if(outcome==='expired'){
   const canonical=fs.readFileSync(path.join(__dirname,'../v2/prototype-search/data.js'),'utf8');
   const take=(from,to)=>{const a=canonical.indexOf(from),b=canonical.indexOf(to,a+from.length);assert(a>=0&&b>a);return canonical.slice(a,b);};
   Object.assign(listing.raw,{id:'123',operator:'Biblio-Globus',selectionEnabled:true});
   Object.assign(c,{URL,URLSearchParams,AbortController,setTimeout,clearTimeout,location:{href:'https://example.invalid/preview/'},generation:1,searchId:123,quoteReceipts:new WeakMap(),amount:c.data.amount});
   c.window={V2_CONFIG:{api:'https://example.invalid/api.php'},fetch:()=>{wire++;return gate.promise;}};
   // This isolated fixture exercises the retained, unmarked root protocol.
   // Include its actual adapter wrapper; no fake transport or private opt-in.
   c.root=c.window;c.activeSearch=null;
   vm.runInContext(fs.readFileSync(path.join(__dirname,'../v2/runtime-v3.js'),'utf8'),c);c.rt=c.window.V2Runtime;
   vm.runInContext(take('function nativeEndpoint(','const anexSearchFailureCodes')+take('function assertTourvisorRecalculationSupported(','const image =')+take('function tourvisorQuoteFailure(','async function flights('),c);
   c.data.quote=o=>{calls.quote++;return c.quote(o);};
  }else c.data.quote=()=>{calls.quote++;wire++;return calls.quote===1?gate.promise:Promise.resolve(quoted);};
  vm.runInContext("function selectRoom(key){const b={dataset:{key}};switch('select-hotel-offer'){"+slice("case 'select-hotel-offer':","case 'continue-hotel-offer':")+'}}',c);
  const other=deferred(),originalQuote=c.data.quote;c.data.quote=o=>{if(o.key==='two'){calls.quote++;return other.promise;}return originalQuote(o);};
  const pending=c.openLeadWithQuote('one');assert.equal(c.selectedOffer.loading,true);
  c.selectRoom('two');assert.equal(c.selectedOffer.key,'two');assert.equal(c.selectedOffer.loading,true,'explicit B action owns its independent pending state');assert.equal(calls.quote,2,'one quote intent per explicitly clicked exact room');
  if(outcome==='success')gate.resolve(quoted);
  else if(outcome==='expired')gate.resolve({ok:false,status:410,json:async()=>({error:'expired'}),clone(){return this;}});
  else gate.reject(Object.assign(Error('uncertain result'),{code:'quote_unknown',retryable:false}));
  await pending;assert.equal(calls.contacts,0,'old A completion cannot navigate from B');
  c.selectRoom('one');assert.equal(c.hotelOfferCheckActive('one'),true);await new Promise(resolve=>setImmediate(resolve));
  c.continueHotelOffer('one');await new Promise(resolve=>setImmediate(resolve));
  assert.strictEqual(c.selectedOffer.raw,listing.raw);
  if(outcome==='success'){assert.equal(wire,2,'explicit known-success recheck is not a retained-cache or HTTP saving claim');assert.equal(calls.quote,3);assert.equal(calls.contacts,0,'the rechecked changed price awaits explicit acceptance');c.acceptSelectedOfferPrice('one');assert.equal(calls.contacts,1);assert.strictEqual(calls.contactOffer.tour,quoted);assert.equal(calls.contactOffer.total,199000);}
  else{assert.equal(wire,1,'inactive terminal result cannot replay');assert.equal(calls.quote,2);assert.equal(calls.contacts,0);assert.equal(c.selectedOffer.quoteErrorTerminal,true);if(outcome==='expired')assert.equal(c.selectedOffer.quoteErrorCode,'offer_expired');c.continueHotelOffer('one');await new Promise(resolve=>setImmediate(resolve));assert.equal(calls.quote,2,'terminal/UNKNOWN A remains sealed; only unrelated B owns its withheld request');}
  const contacts=calls.contacts;other.resolve({price:777777});await new Promise(resolve=>setImmediate(resolve));assert.equal(calls.contacts,contacts,'late B cannot navigate after reselecting A');assert.equal(c.selectedOffer.key,'one');
 }
 for(const changed of ['raw','search','price','room']){
  const {c,calls,listing,hotel,views}=setup(),gate=deferred();c.data.quote=()=>{calls.quote++;return gate.promise;};
  const pending=c.openLeadWithQuote('one');c.selectionGeneration++;
  if(changed==='raw')hotel.offers[0]={...listing,raw:{...listing.raw}};
  if(changed==='search')c.state.search={...listing.search,origin:'Казань'};
  if(changed==='price')listing.total++;
  if(changed==='room')listing.room='Other';
  gate.reject(Object.assign(Error('expired old identity'),{code:'offer_expired',retryable:false}));await pending;
  assert.equal(views.size,0,'late terminal result cannot seal changed '+changed);assert.equal(calls.contacts,0);
 }
 {const {c,calls,listing,hotel}=setup('anex'),gate=deferred();let wire=0,request;
  hotel.offers.push({...listing,key:'two',room:'Other',raw:{...listing.raw}});
  c.data.verifyAnexConcrete=()=>{calls.verify++;if(!request){wire++;request=gate.promise;}return request;};
  vm.runInContext("function selectRoom(key){const b={dataset:{key}};switch('select-hotel-offer'){"+slice("case 'select-hotel-offer':","case 'continue-hotel-offer':")+'}}',c);
  const other=deferred(),originalVerify=c.data.verifyAnexConcrete;c.data.verifyAnexConcrete=o=>o.key==='two'?other.promise:originalVerify(o);
  const pending=c.refreshLiveHotel(1);c.selectRoom('two');assert.equal(c.selectedOffer.key,'two');assert.equal(c.selectedOffer.loading,true);
  gate.resolve({state:'current'});await pending;assert.equal(calls.additional,0,'abandoned ANEX context cannot start additional pricing');
  c.selectRoom('one');c.continueHotelOffer('one');await new Promise(resolve=>setImmediate(resolve));
  assert.equal(wire,1);assert.equal(calls.verify,1,'the retained ANEX context is restored without another current check');assert.equal(calls.additional,0);assert.equal(c.selectedOffer.loading,false);
  await c.applyAnexAdditionalPrices();assert.equal(calls.additional,1);assert.equal(c.anexApplicationDraft.price,199300);assert.equal(c.anexApplicationDraft.finalPriceVerified,false);assert.equal(calls.offerScreens,0);other.resolve({state:'current'});await new Promise(resolve=>setImmediate(resolve));assert.equal(c.selectedOffer.key,'one','late unrelated ANEX selection cannot replace current A');
 }
 {const {c,calls}=setup();c.data.quote=async()=>{calls.quote++;if(calls.quote===1)throw Error('temporary');return {price:199000};};await c.openLeadWithQuote('one');assert.equal(calls.contacts,0);await c.openLeadWithQuote('one');assert.equal(calls.contacts,0,'changed retry price awaits explicit acceptance');c.acceptSelectedOfferPrice('one');assert.equal(calls.contacts,1,'explicit retry and price acceptance recover');assert.equal(calls.quote,2);}
 {const {c,calls,hotel}=setup('anex','group_minimum');await c.refreshLiveHotel(1);assert.equal(calls.expand,1);assert.equal(hotel.offers.length,1);assert.equal(hotel.offers[0].raw.anexKind,'concrete');assert.equal(calls.rooms,1);assert.equal(calls.lists,0,'expansion stays in the same hotel');assert.equal(calls.offerScreens,0);assert.equal(c.modalType,'hotel-details');}
 {const {c,calls,hotel,nodes}=setup('anex','group_minimum'),gate=deferred();c.data.expandAnexGroup=()=>{calls.expand++;return gate.promise;};const pending=c.refreshLiveHotel(1);nodes['#modal'].open=false;gate.resolve({offers:[]});await pending;assert.equal(hotel.offers.length,1);assert.equal(calls.rooms,0,'closed hotel is not replaced by a late expansion');}
 {const {c,calls}=setup('anex');await c.refreshLiveHotel(1);assert.equal(calls.verify,1);assert.equal(calls.additional,1);assert.equal(calls.offerScreens,0,'current/additional checks stay inline');assert.equal(calls.flights,0);assert.equal(c.anexApplicationDraft.price,199300);assert.equal(c.anexApplicationDraft.finalPriceVerified,false,'calculated estimate never becomes verified');assert.equal(calls.contacts,0,'changed estimate needs a deliberate continue');await c.refreshLiveHotel(1);assert.equal(calls.verify,1);assert.equal(calls.additional,1,'return reuses the retained result');}
 {const {c,calls,views,listing}=setup('anex');views.set('one',{offer:listing,type:'anex-current',result:{state:'current'},error:'UNKNOWN',pending:false});await c.refreshLiveHotel(1);assert.equal(calls.verify,0);assert.equal(calls.additional,0,'an UNKNOWN current result is never retried automatically');}
 verifyResultCardEntry();
 await verifyRoomReveal();
 await verifyAndromedaRoomQuote();
 await verifyChoiceComposition();
 await verifyTerminalRecovery();
 await verifySite215Journey();
 console.log('PASS hotel journey: exact price/pair reuse, foreign raw/search/room/party/price rejection, double intent, late/closed selection, A-B-A canonical TV/runtime deferred410 noReplay, explicit success recheck, terminal/UNKNOWN and retained ANEX recovery, inline group/current/estimate and no mandatory flights; supplier/lead calls 0');
}
module.exports=run;module.exports.verifyResultCardEntry=verifyResultCardEntry;module.exports.verifyChoiceComposition=verifyChoiceComposition;module.exports.verifyTerminalRecovery=verifyTerminalRecovery;if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});
