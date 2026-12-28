// Cold presentation owner. The application supplies its current view and helpers.
(function(){
'use strict';
function create(context){
 const {$,$$,selectedOffer,sameSelectedTourConditions,retainedSelectionPrice,unconfirmedOfferQuote,data,appendGeneratedRoots,byId,cardPriceNote,unknownInfantCharge,dateText,durationText,mealLabel,displayMealLabel=mealLabel,esc,flightLabel,guestsText,hotelOffers,hotels,icon,innerWidth,mealNames,money,listingPriceText,needsRefresh,nightsText,offerActionLabel,offerCountText,offerGroupKey,offerMetaNote,offerRefinementFields,offerSearchContext,offerView,operatorLabel=name=>name,operatorBadge,paintGeneratedRoots,rangeText,rememberUIRoute,roomLabel=o=>o.room||'Номер уточняется',sharedOfferNote,selectionStepsHTML}=context;
const offerRefinementLabels={departure:'Дата',flight:'Перелёт',room:'Номер',meal:'Питание'};
const offerRefinementAny={departure:'Любая дата',flight:'Любой перелёт',room:'Любой номер',meal:'Любое питание'};
let currentRefinementInventory;
let currentInventory,currentCommonNote='',currentRowEntries=new Map();
function offerRefinementLabel(field,value){return field==='departure'?dateText(value):field==='flight'?flightLabel({flight:value}):field==='meal'?displayMealLabel({meal:value}):field==='room'?roomLabel({room:value}):value;}
// For two meal plans on the same itinerary the comparison belongs next to the rooms.
// Both controls use the same local refinement and intersect the other filters.
function renderOfferMealChoices(all){
 const node=$('#offer-meal-choices'),{values,counts}=currentRefinementInventory.get('meal');
 // An exact stay can include different meal plans from different operators.
 // This is a list filter only. It never implies an upgrade of the same tour.
 const show=values.length===2&&values.every(value=>value&&!/уточняется/i.test(offerRefinementLabel('meal',value)))
  &&offerRefinementLabel('meal',values[0])!==offerRefinementLabel('meal',values[1])
  &&(!offerView.meal||values.includes(offerView.meal))&&(currentInventory.sharedStay||all.some(row=>row.alternativeMeal));
 node.hidden=!show;
 node.innerHTML=show?['',...values].map(value=>{
  const label=value?offerRefinementLabel('meal',value):'Все',count=counts.get(value)||0;
  return `<button type="button" data-action="offer-meal-choice" data-meal="${esc(value)}" aria-pressed="${offerView.meal===value}" ${!count&&value?'disabled':''}>${esc(label)} <span>${count}</span></button>`;
 }).join(''):'';
 return show;
}
function renderOfferRefinements(all){
 const quickMeal=renderOfferMealChoices(all);
 currentInventory.mealSwitch=quickMeal;
 const reset=$('.offer-reset');
 reset.textContent=quickMeal?'Сбросить':'Сбросить фильтры туров';
 const selected=field=>offerView[field]&&!(quickMeal&&field==='meal');
 if(quickMeal&&offerView.meal){
  const count=offerRefinementFields.filter(selected).length;
  $('#offer-local-filter-count').textContent=count?'('+count+')':'';
 }
 const host=$('#offer-local-selected');
 const scope=offerView.withoutAnex?`<button type="button" class="active-filter" data-action="include-anex" aria-label="Показать также туры ANEX"><span>Без ANEX</span>${icon('x')}</button>`:'';
 host.hidden=!scope&&!offerRefinementFields.some(selected);
 host.innerHTML=scope+offerRefinementFields.filter(selected).map(field=>{
  const label=offerRefinementLabels[field],value=offerRefinementLabel(field,offerView[field]);
  const text=separator=>esc(value===label+' уточняется'||field==='room'&&namesRoom(value)?value:label+separator+value);
  return `<button type="button" class="active-filter" data-action="remove-offer-filter" data-field="${field}" aria-label="Убрать условие: ${text(' — ')}"><span>${text(': ')}</span>${icon('x')}</button>`;
 }).join('');
 const visibleFields=[];
 for(const field of offerRefinementFields){
  const select=$('#offer-'+field);
  const hasChoice=currentRefinementInventory.get(field).hasChoice;
  const visible=!(quickMeal&&field==='meal')&&(hasChoice||!!offerView[field]);
  select.closest('label').hidden=!visible;if(visible)visibleFields.push(field);
  const counts=currentRefinementInventory.get(field).counts;
  for(const option of select.options){
   if(!option.dataset.baseLabel)option.dataset.baseLabel=option.textContent;
   option.textContent=`${option.dataset.baseLabel} · ${offerCountText(counts.get(option.value)||0)}`;
  }
 }
 $('.offer-filter-disclosure').hidden=!visibleFields.length;
 $('.offer-controls').style.setProperty('--offer-filter-columns',Math.min(2,visibleFields.length)||1);
 if(!offerRefinementFields.some(selected))$('#offer-filter-summary').textContent=visibleFields.map(field=>offerRefinementLabels[field]).join(' · ');
}
function offerRefinementRecovery(all){
 const choices=offerRefinementFields.filter(field=>offerView[field]).map(field=>({field,count:currentRefinementInventory.get(field).counts.get('')})).filter(choice=>choice.count);
 return choices.length?`<p>Можно убрать одно условие, сохранив остальные:</p><div class="offer-recovery-actions">${choices.map(({field,count})=>`<button type="button" class="secondary" data-action="remove-offer-filter" data-field="${field}">${offerRefinementAny[field]} · ${offerCountText(count)}</button>`).join('')}</div>`:'<p>Измените условия выбора тура. Даты поездки и туристы в основном поиске сохранятся.</p>';
}
function offerListInventory(precomputed){
 const h=hotels.find(h=>h.id===offerView.id),all=Array.isArray(precomputed)?precomputed:hotelOffers(h),filtered=all.filter(o=>(!offerView.departure||o.day===offerView.departure)&&(!offerView.flight||o.flight===offerView.flight)&&(!offerView.room||o.room===offerView.room)&&(!offerView.meal||o.meal===offerView.meal));
 const keyed=filtered.length<2?filtered.map(offer=>({offer})):filtered.map((offer,index)=>({offer,index,total:offer.total,day:offer.day}));
 keyed.sort((a,b)=>offerView.sort==='date'?a.day.localeCompare(b.day)||a.total-b.total||a.index-b.index:a.total-b.total||a.day.localeCompare(b.day)||a.index-b.index);
 const sorted=keyed.map(item=>item.offer);
 const groups=[],byKey=new Map();
 for(const offer of sorted){
  const key=offerGroupKey(offer);let group=byKey.get(key);
  if(!group){group={key,offers:[]};byKey.set(key,group);groups.push(group);}
  group.offers.push(offer);
 }
 return {h,all,filtered,groups,sorted};
}
function offerRefinementInventory(all){
 const inventory=new Map(offerRefinementFields.map(field=>[field,{values:[],seen:new Set(),counts:new Map([['',0]])}])),length=all.length;
 for(let i=0;i<length;i++){
  if(!(i in all)){for(const entry of inventory.values())if(!entry.seen.has(undefined)){entry.seen.add(undefined);entry.values.push(undefined);entry.counts.set(undefined,0);}continue;}
  const offer=all[i],values=offerRefinementFields.map(field=>field==='departure'?offer.day:offer[field]);let mismatches=0,mismatch=-1;
  for(let index=0;index<offerRefinementFields.length;index++){
   const selected=offerView[offerRefinementFields[index]];if(selected&&values[index]!==selected){mismatches++;mismatch=index;}
  }
  for(let index=0;index<offerRefinementFields.length;index++){
   const entry=inventory.get(offerRefinementFields[index]),value=values[index];
   if(!entry.seen.has(value)){entry.seen.add(value);entry.values.push(value);if(value!==''&&!entry.counts.has(value))entry.counts.set(value,0);}
   if(mismatches===0||(mismatches===1&&mismatch===index)){
    entry.counts.set('',entry.counts.get('')+1);
    if(value!=='')entry.counts.set(value,(entry.counts.get(value)||0)+1);
   }
  }
 }
 for(const field of offerRefinementFields){const entry=inventory.get(field),selected=offerView[field];if(selected&&!entry.counts.has(selected))entry.counts.set(selected,0);entry.hasChoice=entry.values.length>1;delete entry.seen;}
 return inventory;
}
function offerGroupScope(offers){
 const nights=[],seenNights=new Set(),firstDay=offers[0].day;let earliest=firstDay,latest=firstDay,sameDay=true;
 for(const offer of offers){
  const night=nightsText(offer.nights);if(!seenNights.has(night)){seenNights.add(night);nights.push(night);}
  const day=offer.day;if(day===firstDay){if(sameDay)continue;}else sameDay=false;
  const earliestOrder=day.localeCompare(earliest);
  if(earliestOrder<0)earliest=day;else if(day.localeCompare(latest)>=0)latest=day;
 }
 return `${nights.join(' / ')} · ${sameDay?dateText(firstDay):'Вылеты '+rangeText(earliest,latest)}`;
}
function offerRowEntry(listing,commonNote){
 const active=!listing.onlineCheckUnavailable&&selectedOffer?.key===listing.key;
 const retained=active?retainedSelectionPrice(listing):null;
 const unconfirmed=unconfirmedOfferQuote?.(listing);
 const chosen=!unconfirmed&&(!!retained||(active&&listing.raw===selectedOffer.raw&&(listing.cached||!['anex','andromeda'].includes(listing.provider))
  &&sameSelectedTourConditions(listing,selectedOffer)&&(selectedOffer.quoteListingTotal||selectedOffer.total)===listing.total
  &&!selectedOffer.loading&&!selectedOffer.flightsLoading&&!selectedOffer.pricePending));
 const o=chosen&&!retained?selectedOffer:listing,total=retained?.total??o.total;
 const actionLabel=unconfirmed?'Подробнее':chosen||data?.scenario==='snapshot'?'Смотреть тур':o.provider==='anex'&&o.raw?.anexKind==='group_minimum'&&!o.onlineCheckUnavailable&&!o.cached?'Условия тура':offerActionLabel(o);
 const roomText=roomLabel(o),roomValue=roomText==='Номер уточняется'?'уточняется':roomText;
 const conditions=()=>{
  const meal=`<p>${icon('food')}${esc(displayMealLabel(o))}</p>`;
  const room=currentInventory.roomFirst?`<p><strong>${esc(roomText)}</strong></p>`:`<p>${namesRoom(roomValue)?'':'<span class="card-room-label">Номер</span> '}${esc(roomValue)}</p>`;
  return currentInventory.commonMeal?room:currentInventory.roomFirst?room+meal:meal+room;
 };
 const status=retained?.note?` · ${esc(retained.note)}`:'';
 const operator=operatorLabel(o.operator);
 const flightDetails=()=>{
  const flight=flightLabel(o)?`<span class="flight-tag ${o.flight}">${flightLabel(o)}</span>`:'';
  const badge=operator?operatorBadge(operator):'';
  const fullNote=unconfirmed||(commonNote||retained?.note?'':offerMetaNote(o));
  const note=(currentInventory.mealSwitch||currentInventory.roomFirst)&&fullNote==='Цена из текущего поиска · требует подтверждения'?'Цена требует проверки':fullNote;
  return flight||badge||note?`<div class="offer-flight-details">${flight}${badge}${note?`<small>${esc(note)}</small>`:''}</div>`:'';
 };
 const priceText=()=>retained?.expired?'Требует проверки':listingPriceText(o,total);
 const shared=currentInventory.sharedStay;
 const badge=chosen?`<span class="offer-selected" role="status">✓ Выбран${status}</span>`:'';
 const dates=()=>shared?'':`<div class="offer-departure"><strong>${dateText(o.day)} → ${dateText(o.returnDay)} · ${nightsText(o.nights)}</strong>${badge}</div>`;
 return {offerKey:o.key,markup:`<article class="offer grouped-offer${shared?' shared-stay':''}${unconfirmed?' unconfirmed':''}${chosen?' is-selected':''}" data-offer-key="${esc(o.key)}" aria-label="${operator?esc(operator)+', ':''}${esc(roomText)}, ${dateText(o.day)}${chosen?', выбранный тур':''}">${dates()}<div class="offer-conditions">${shared?badge:''}${conditions()}</div>${flightDetails()}<div class="offer-price"><strong aria-label="${esc(priceText())}${retained?.expired?'':unknownInfantCharge(o)?' · доплата за младенца уточняется':' за всех туристов'}">${priceText()}</strong><button class="${unconfirmed||o.onlineCheckUnavailable?'secondary':'primary'}" data-action="offer" data-key="${esc(o.key)}" aria-label="${actionLabel}: ${esc(roomText)}, ${esc(displayMealLabel(o))}, ${dateText(o.day)}, ${operator?esc(operator)+', ':''}${priceText()}">${actionLabel} ${icon('arrow')}</button></div></article>`};
}
function namesRoom(label){return /(?:^|\s)номер(?=$|[\s,.(])/iu.test(label);}
function renderOfferList(reset=false,inventory=offerListInventory(),reuseRows=false){
 const {all,filtered,groups,sorted}=inventory;
 currentInventory=inventory;
 if(!reuseRows){currentRowEntries=new Map();
 // Keep the requested period when the user searched a range. Share dates
 // only for an exact stay across the full list, including later pages.
 const first=all[0];
 inventory.sharedStay=all.length>1&&!!first?.day&&!!first.returnDay&&Number.isInteger(first.nights)&&first.nights>0
  &&all.every(o=>o.day===first.day&&o.returnDay===first.returnDay&&o.nights===first.nights
   &&o.search?.from===o.day&&o.search.to===o.day&&o.search.minNights===o.nights&&o.search.maxNights===o.nights);
 // Compare rooms first only when the itinerary and meal match across every page.
 inventory.roomFirst=inventory.sharedStay&&!!first.meal&&all.every(o=>o.meal===first.meal)&&all.some(o=>o.room!==first.room);
 const meal=inventory.roomFirst?displayMealLabel(first):'';
 inventory.commonMeal=meal&&!/уточняется/i.test(meal)&&all.every(o=>displayMealLabel(o)===meal)?meal:'';
 const stay=()=>inventory.sharedStay
  ?`${dateText(first.day)} → ${dateText(first.returnDay)} · ${nightsText(first.nights)}`
  :`${offerSearchContext()} · ${durationText()}`;

 currentRefinementInventory=offerRefinementInventory(all);
 for(const field of offerRefinementFields){
  const select=$('#offer-'+field),values=[...currentRefinementInventory.get(field).values].filter(value=>field!=='flight'||flightLabel({flight:value}));
  if(offerView[field]&&!values.includes(offerView[field]))values.push(offerView[field]);
  if(field==='departure')values.sort();
  if(JSON.stringify([...select.options].map(o=>o.value))!==JSON.stringify(['',...values]))select.innerHTML=`<option value="">${field==='departure'?'Все даты':field==='meal'?'Любое':'Любой'}</option>`+values.map(value=>`<option value="${esc(value)}">${esc(offerRefinementLabel(field,value))}</option>`).join('');
 }
 if(reset){offerView.open=groups.length===1?[groups[0].key]:[];offerView.limits={};}
 for(const name of ['departure','flight','room','meal','sort'])$('#offer-'+name).value=offerView[name];
 $('#offer-sort-label').hidden=new Set(filtered.map(o=>o.day)).size<2;
 const mealName=mealNames[offerView.meal];
 $('.offer-departure-filter').hidden=false;const localCount=['departure','flight','room','meal'].filter(k=>offerView[k]).length;$('.offer-reset').hidden=localCount+(offerView.withoutAnex?1:0)<2||!filtered.length;$('#offer-local-filter-count').textContent=localCount?'('+localCount+')':'';$('#offer-filter-summary').textContent=[offerView.departure?dateText(offerView.departure):'',offerView.flight?flightLabel({flight:offerView.flight}):'',offerView.room?roomLabel({room:offerView.room}):'',offerView.meal?displayMealLabel({meal:typeof mealName==='string'?mealName:offerView.meal}):''].filter(Boolean).join(' · ')||'Дата, перелёт, номер и питание';$('.offer-list-context p').textContent=`${stay()} · ${guestsText()}${inventory.commonMeal?' · '+inventory.commonMeal:''}`;
 renderOfferRefinements(all);
 $('#modal-footer').hidden=true;$('#modal-footer').innerHTML='';rememberUIRoute();
 $('#offer-count').textContent=offerCountText(filtered.length);
 }
 const commonNote=reuseRows?currentCommonNote:groups.length?sharedOfferNote(all):'';
 currentCommonNote=commonNote;
 // Keep the existing per-group history keys and initial page size. Each
 // expansion extends the sorted list, never inserting cheaper rows above it.
 let visible=0,nextGroup;
 for(const {key,offers} of groups){
  const limit=offerView.limits[key]||4;
  visible+=Math.min(4,offers.length)+Math.max(0,limit-4);
  if(!nextGroup&&offers.length>limit)nextGroup=key;
 }
 const page=sorted.slice(0,visible);
 const entries=page.map(o=>{let entry=currentRowEntries.get(o.key);if(!entry){entry=offerRowEntry(o,commonNote);currentRowEntries.set(o.key,entry);}return entry;});
 if(visible<sorted.length&&nextGroup)entries.push({offerKey:'more-'+nextGroup,markup:`<button class="text-button group-more" data-action="group-more" data-value="${esc(nextGroup)}">Показать ещё ${offerCountText(Math.min(8,sorted.length-visible))} ${icon('arrow')}</button>`});
 if(!offerView.withoutAnex&&selectedOffer?.provider==='anex'&&selectedOffer.hotelId===offerView.id&&unconfirmedOfferQuote?.(selectedOffer)){
  const current=operatorLabel(selectedOffer.operator);
  const target=current&&page.findIndex(item=>{
   const name=operatorLabel(item.operator);
   return name&&name!==current;
  });
  if(target>=3)entries.unshift({offerKey:'other-operator',markup:`<button type="button" class="text-button operator-shortcut" data-action="other-operator" data-key="${esc(page[target].key)}">К турам других операторов ${icon('arrow')}</button>`});
 }
 const host=$('#all-offers-list');if(entries.length)paintGeneratedRoots(host,entries,true,'offerKey');else host.innerHTML=`<div class="destination-empty offer-recovery-empty"><h3>Нет такого сочетания</h3>${offerRefinementRecovery(all)}<button class="text-button" data-action="reset-offer-filters">Сбросить все условия выбора тура</button></div>`;
}
function renderMoreGroup(key,shown,remove){const group=currentInventory?.groups.find(group=>group.key===key);if(!group||shown<0||shown>group.offers.length)return false;renderOfferList(false,currentInventory,true);rememberUIRoute();return true;}
function renderOfferGroup(){return false;}
function mountOfferList({all}){
 $('#modal-body').innerHTML=`${all.some(o=>!o.onlineCheckUnavailable&&!needsRefresh(o))?selectionStepsHTML(0):''}<div class="offer-list-context"><p></p><span>${icon('info')} <span id="offer-price-note"></span></span></div><details class="offer-filter-disclosure"><summary><span>Фильтры туров <span id="offer-local-filter-count"></span></span><small class="sr-only" id="offer-filter-summary"></small></summary><div class="offer-controls"><label class="offer-departure-filter">Дата вылета<select id="offer-departure"><option value="">Все даты</option></select></label><label>Перелёт<select id="offer-flight"><option value="">Любой</option></select></label><label>Номер<select id="offer-room"><option value="">Любой</option></select></label><label>Питание<select id="offer-meal"><option value="">Любое</option></select></label></div></details><div id="offer-local-selected" class="offer-local-selected" aria-label="Условия выбора тура" hidden></div><div class="offer-list-toolbar"><span id="offer-count" aria-live="polite" tabindex="-1"></span><label id="offer-sort-label"><span class="sr-only">Сортировать туры</span><select id="offer-sort"><option value="price">Сначала дешевле</option><option value="date">По дате вылета</option></select></label></div><div id="offer-meal-choices" role="group" aria-label="Питание" hidden></div><button class="text-button offer-reset" data-action="reset-offer-filters" hidden>Сбросить фильтры туров</button><div id="all-offers-list"></div>`;
}
 return {renderOfferList:(reset,precomputed)=>{const inventory=offerListInventory(precomputed);
  if(!$('#offer-count'))mountOfferList(inventory);renderOfferList(reset,inventory);
  const party=inventory.all[0]?.adults===2&&inventory.all[0].ages?.length===0?'Цены за двоих':'Цены за всех';
  const scope=inventory.mealSwitch||inventory.roomFirst?party+' · сборы уточняются при выборе':'Сборы уточняются при выборе';
  $('#offer-price-note').textContent=currentCommonNote||(inventory.all.some(o=>o.onlineCheckUnavailable)?'Цены за весь тур для всех туристов':inventory.all.every(needsRefresh)?'Цены и наличие требуют проверки':scope);
  return {hotel:inventory.h,offers:inventory.all};
 },renderMoreGroup,renderOfferGroup};
}
window.AnyTourOfferList={create};
})();
