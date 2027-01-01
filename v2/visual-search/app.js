'use strict';
(() => {
// Use the ID index for plain selectors on standards-mode pages.
const plainIdSelector=/^#[A-Za-z_][A-Za-z0-9_-]*$/;
const $ = s => typeof s==='string'&&s[0]==='#'&&plainIdSelector.test(s)&&document.compatMode==='CSS1Compat'?document.getElementById(s.slice(1)):document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
// Optional shortlisting is paused by the owner. Keep stored choices intact, but
// keep every visible route focused on search → hotel → exact tour.
const optionalShortlistEnabled=false;
const paths = {
 sort:'<path d="M8 4v16m-4-4 4 4 4-4M14 5h6M14 10h4M14 15h2"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v1"/>',
 suitcase:'<rect x="4" y="6" width="16" height="15" rx="3"/><path d="M9 6V3h6v3M8 10v7M16 10v7"/>',
 search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
 plane:'<path d="m22 2-7 20-4-9-9-4L22 2Z M11 13l6-6"/>',
 pin:'<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18M8 15h2M14 15h2"/>',
 moon:'<path d="M20 14a9 9 0 0 1-10-10A9 9 0 1 0 20 14Z"/>',
 users:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M21 21v-2a6 6 0 0 0-3-5"/>',
 heart:'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',
 sliders:'<path d="M4 6h6m4 0h6M4 12h11m4 0h1M4 18h1m4 0h11"/><circle cx="12" cy="6" r="2"/><circle cx="17" cy="12" r="2"/><circle cx="7" cy="18" r="2"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 shield:'<path d="m12 3 8 3v6c0 6-8 10-8 10S4 18 4 12V6l8-3Z M8 12l3 3 5-6"/>',
 waves:'<path d="M2 7q2-3 5 0t5 0 5 0 5 0M2 13q2-3 5 0t5 0 5 0 5 0M2 19q2-3 5 0t5 0 5 0 5 0"/>',
 x:'<path d="m6 6 12 12M6 18 18 6"/>',
 image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m21 15-5-5L5 21"/>',
 arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
 back:'<path d="M20 12H4m6-6-6 6 6 6"/>',
 food:'<path d="M5 3v7m3-7v7M3 3v7q2.5 4 5 0M5.5 13v9M17 22V3q-6 6 0 10"/>'
};
const scrollBehavior=()=>matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
const icon = n => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${paths[n]||paths.check}</svg>`;
const hydrate = () => $$('[data-icon]').forEach(el=>{el.outerHTML=icon(el.dataset.icon)});
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Reuse presentation formatters across cards and calendar cells.
const amountFormatter=lazyFormatter(Intl.NumberFormat,{maximumFractionDigits:2});
const calendarAmountFormatter=lazyFormatter(Intl.NumberFormat,{useGrouping:false,minimumFractionDigits:1,maximumFractionDigits:1});
const shortAmountFormatter=lazyFormatter(Intl.NumberFormat,{maximumFractionDigits:1});
const ratingFormatter=lazyFormatter(Intl.NumberFormat,{minimumFractionDigits:1,maximumFractionDigits:1});
const dayFormatter=lazyFormatter(Intl.DateTimeFormat,{day:'numeric',month:'short',timeZone:'UTC'});
const fullDayFormatter=lazyFormatter(Intl.DateTimeFormat,{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const monthFormatter=lazyFormatter(Intl.DateTimeFormat,{month:'long',year:'numeric',timeZone:'UTC'});
const departureDayFormatter=lazyFormatter(Intl.DateTimeFormat,{day:'numeric',month:'long',timeZone:'UTC'});
const calendarMonthFormatter=lazyFormatter(Intl.DateTimeFormat,{month:'long',timeZone:'UTC'});
// A clean form only needs the date range. Construct other ICU formatters
// on first use and keep them for all subsequent calendar cells and cards.
function lazyFormatter(Formatter,options){
 let formatter;
 return {format:value=>(formatter??=new Formatter('ru-RU',options)).format(value)};
}
const money = n => amountFormatter.format(Number(n))+' ₽';
const shortAmount = (n,calendar=false) => calendar?(n>=1000000?String(Math.round(n/1000)):calendarAmountFormatter.format(n/1000)):shortAmountFormatter.format(n/1000);
const shortMoney = n => shortAmount(n)+' тыс.';
const dateObj = s=>new Date(s+'T12:00:00Z');
const iso = d=>d.toISOString().slice(0,10);
const localDay = d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const addDays = (s,n)=>iso(new Date(dateObj(s).getTime()+n*86400000));
const formatDate=(formatter,date)=>Number.isNaN(date.getTime())?'Invalid Date':formatter.format(date);
const dateText = s=>formatDate(dayFormatter,dateObj(s)).replace('.','');
const dateLong = s=>formatDate(fullDayFormatter,dateObj(s));
const flightDateText = s=>{const iso=window.AnyTourFlightDisplayV1.calendarDay(s);return iso?dateText(iso):String(s||'Дата уточняется');};
const rangeText = (a,b)=>a===b?dateText(a):a.slice(0,4)!==b.slice(0,4)?`${dateText(a)} ${a.slice(0,4)} — ${dateText(b)} ${b.slice(0,4)}`:`${dateText(a)} — ${dateText(b)}`;
const departureRangeText=(a,b)=>a.slice(0,7)===b.slice(0,7)?(a===b?'':Number(a.slice(8))+'–')+formatDate(departureDayFormatter,dateObj(b)):rangeText(a,b);
const nightsText = n=>`${n} ${n%10===1&&n!==11?'ночь':n%10>=2&&n%10<=4&&(n<12||n>14)?'ночи':'ночей'}`;
const childAgeText = n=>n===null?'возраст не указан':n===0?'до года':`${n} ${n%10===1&&n!==11?'год':n%10>=2&&n%10<=4&&(n<12||n>14)?'года':'лет'}`;
const childAgesText = ages=>ages.map(childAgeText).join(', ');
const childAgesLabel = (ages,lowercase=false)=>`${lowercase?'возраст':'Возраст'} ${ages.length===1?'ребёнка':'детей'}: ${childAgesText(ages)}`;
const countryNames={};
const mealNames={};
const amenityNames=new Map();
let linkedAmenityLabels=new Map();
const operators=[];
const data=window.AnyTourPrototypeData;
const homeFormOnly=window.AnyTourPublicConfigV1?.valid===true&&window.V2_CONFIG?.search3FormOnly===true;
// The standalone navigation form also has access to the local price calendar.
const omitCalendarPrices=homeFormOnly;
if(homeFormOnly&&window.V2_CONFIG.search3PublicBase==='/_preview/search3-next-candidate/poisk-turov/'){
 const budget=$('#quick-budget');
 budget?.closest('.home-search-more')?.replaceWith(budget);
}
const nextSearchForm=$('#search-form[data-next-inline-pickers]');
let inlineSearchPicker=null;
let homeNavigationPending=homeFormOnly&&window.AnyTourPublicBootstrapV1?.navigating===true;
const visualResource=name=>window.AnyTourPublicConfigV1?.valid?window.AnyTourPublicConfigV1.asset(name):'./'+name;
const popularity=window.AnyTourHotelPopularityV1;
const flightLabel=o=>o?.flight==='regular'?'Регулярный':o?.flight==='charter'?'Чартер':'';
const needsRefresh=o=>o.cached||(!data.preview&&o.provider!=='tourvisor')||o.raw?.selectionEnabled===false;
const offerActionLabel=o=>o.onlineCheckUnavailable?'Условия тура':data.preview||!needsRefresh(o)?'Выбрать тур':isAnexMinimum(o)?'Подробнее':'Смотреть условия';
const refreshOfferActionLabel=o=>o.cached?'Найти актуальные туры':'Проверить этот тур';
const refreshOfferNotice=o=>o.onlineCheckUnavailable
 ?'Для этого тура нельзя проверить цену, наличие мест и рейсы онлайн. Условия приведены для сравнения.'
 :data.live&&isAnexMinimum(o)&&!o.cached
 ?'Выберите вариант тура, чтобы проверить рейсы и итоговую стоимость.'
 :o.cached&&data.live
 ?'Тур найден ранее. Обновите поиск, чтобы проверить цену, наличие мест и рейсы.'
 :data.live?'Предложение из текущего поиска. Проверьте цену, наличие и рейсы для этих условий.':'Снимок от 23.09.2026. Цена и наличие не обновляются.';
const aboutDisclosureHTML=()=>data.live
 ? '<p class="modal-intro">В выдаче — предложения подключённых поставщиков. Календарь показывает ранее найденные цены и помогает выбрать даты.</p><p class="modal-intro">При выборе тура проверяем у поставщика стоимость, наличие мест и условия перелёта. Рядом с суммой указано, подтверждена ли цена.</p><p class="modal-intro">Чтобы передать выбранный тур менеджеру, откройте Telegram или MAX из заявки и запустите бота.</p>'
 : '<p class="modal-intro">В этом сценарии используются сохранённые предложения и учебные примеры. Цены, наличие мест и рейсы приведены для знакомства с поиском.</p><p class="modal-intro">Заявка в этом режиме учебная. Она позволяет проверить выбор тура и возврат к нему.</p>';
const cachedPriceNote=o=>data.scenario==='live'?'Цена из базы AnyTour · наличие требует проверки':'Цена из снимка 23.09.2026 · наличие не проверяется';
const unknownInfantCharge=o=>o?.provider==='anex'&&o.raw?.infantCharge?.status==='unknown';
const priceNote=o=>o.onlineCheckUnavailable?'Без онлайн-проверки цены и рейсов':o.provider==='recorded'?(o.recordingKind==='demo'?'Демонстрационная запись · не для бронирования':'Загруженная запись · не для бронирования'):o.provider==='fixture'?'Демонстрационная цена · не для бронирования':o.cached?cachedPriceNote(o):unknownInfantCharge(o)?'Цена из поиска · доплата за младенца уточняется':needsRefresh(o)?'Цена из текущего поиска · требует подтверждения':'Цена предложения · сборы уточняются';
const cardPriceNote=o=>o.provider==='recorded'?(o.recordingKind==='demo'?'Демо · не для бронирования':'Запись · не для бронирования'):o.provider==='fixture'?'Демо · не для бронирования':o.cached?(data.scenario==='live'?'Цена из базы · требует проверки':'Снимок · цена требует проверки'):priceNote(o);
const offerMetaNote=o=>o.onlineCheckUnavailable?priceNote(o):anexQuoteExpired(retainedProviderView(o))?'Срок действия цены истёк':needsRefresh(o)?priceNote(o):'Рейсы и багаж — при выборе';
// Meal identities and names are provided by the data adapter; UI does not map supplier aliases.
const mealLabel=o=>o.meal||'Питание уточняется';
// "On Request" is a supplier availability placeholder, not a room/meal identity.
const requestPlaceholder=value=>String(value??'').trim().toLocaleLowerCase('ru-RU')==='on request';
const displayMealLabel=o=>requestPlaceholder(o?.meal)?'Питание уточняется':data.stayLabel?.(o,'meal')||mealLabel(o);
const mealFilterLabel=meal=>displayMealLabel({meal});
const mealFieldText=meals=>meals.map(meal=>requestPlaceholder(meal)?'Уточняется':meal).join(' · ');
const roomLabel=o=>requestPlaceholder(o?.room)?'Номер уточняется':data.stayLabel?.(o,'room')||o?.room||'Номер уточняется';
const matchesMeal=(o,labels)=>!labels.length||(data.live?labels.some(label=>Number.isSafeInteger(mealNames[label])&&mealNames[label]===o.mealPlanId):labels.includes(o.meal));
// Keep src as the original for gallery identity, manual navigation and failure recovery.
function previewSet(url,cover=false,markup=false){
 // The gallery index prefixes new four-size variants with v:. Picker-only
 // thumbnails live alongside them but must never become full-size covers.
 const small=!cover&&data.catalog?.suggestionSets?.get(url);
 const key=typeof small==='string'&&/^[a-f0-9]{32}$/.test(small)?'v:'+small:data.catalog?.photoSets?.get(url);
 if(typeof key!=='string'||!/^(?:v:)?[a-f0-9]{32}$/.test(key))return '';
 const base=key.startsWith('v:')?'/visual-search/hotel-'+key.slice(2)+'-':'/hotel-media-v1/'+key.slice(0,2)+'/'+key+'-';
 const set=base+(cover?384:64)+'.webp 1x, '+base+(cover?768:128)+'.webp 2x';
 // Manual navigation writes srcset directly. Keep the comparison markup
 // stable on redraw, where parseGeneratedRoot filters failed sets.
 return cover&&!markup&&generatedRootBindings.failedSets?.has(window.devicePixelRatio+set)?'':set;
}
function previewAttribute(url,cover){
 const set=previewSet(url,cover,true);
 return set?' srcset="'+set+'"':'';
}
const photoUrl=(h,i=recoveredCover(h)?.index??0)=>h.photos[i]||visualResource('assets/photo-unavailable.svg');
const operatorAssets={'ANEX':'anex.svg','Coral Travel':'coral-travel.png','FUN&SUN':'fun-sun.svg','Библио-Глобус':'biblio-globus.svg','LOTI':'loti.png'};
// The adapter keeps the original operator for offer identity. Only display real names.
function operatorLabel(name){
 const value=typeof name==='string'?name.trim():'';
 return value&&!requestPlaceholder(value)&&!/^туроператор уточняется$/i.test(value)?name:'';
}
function operatorBadge(name){if(!operatorLabel(name))return '';const file=operatorAssets[name],label='Туроператор: '+name;return `<button type="button" class="operator-logo ${file?'':'operator-text'}" data-action="operator-info" data-operator="${esc(name)}" aria-label="${esc(label)}" title="${esc(label)}">${file?`<img src="${visualResource('assets/operators/'+file)}" alt="">`:esc(name)}<span class="operator-tooltip" aria-hidden="true">${esc(label)}</span></button>`;}
function cardOperatorLayoutClass(name){
 if(operatorAssets[name])return ' logo-operator compact-operator';
 return typeof name==='string'&&name.trim().length>0&&name.trim().length<=18?' compact-operator short-operator':'';
}
function minimumOfferSummary(o,departureText=dateText(o.day),returnText=dateText(o.returnDay),stayText=nightsText(o.nights)){
 const roomText=roomLabel(o),flight=flightLabel(o),badge=operatorBadge(o.operator);
 const namedRoom=roomText!=='Номер уточняется'&&/(?:^|\s)номер(?=$|[\s,.(])/iu.test(roomText);
 const transport=flight||badge?`<div class="card-offer-flight">${flight?`<span class="flight-tag ${o.flight}">${flight}</span>`:''}${badge}</div>`:'';
 return `<div class="card-minimum-offer${badge&&!flight?' room-operator-inline':''}${badge?cardOperatorLayoutClass(o.operator):''}" data-minimum-key="${esc(o.key)}" aria-label="Условия тура по указанной цене"><strong><time datetime="${esc(o.day)}">${departureText}</time> → <time datetime="${esc(o.returnDay)}">${returnText}</time> · ${stayText}</strong><p class="card-meal-line">${icon('food')}<span>${esc(displayMealLabel(o))}</span></p><p class="card-room">${namedRoom?'':'<span class="card-room-label">Номер</span> '}${esc(roomText==='Номер уточняется'?'уточняется':roomText)}</p>${transport}</div>`;
}
function selectionStepsHTML(step,{flightDeferred=false,contactLabel=null}={}){
 const config=window.V2_CONFIG;
 const contact=contactLabel||(config?.search3ContactMode==='messenger-only'||config?.search3MessengerEnabled===true?'Связь':'Заявка');
 return `<ol class="selection-steps" aria-label="Этапы выбора тура">${['Номер и питание',flightDeferred?'Перелёт позже':'Перелёт',esc(contact)].map((label,i)=>{const deferred=flightDeferred&&i===1;return `<li ${i===step?'aria-current="step"':''} class="${i===step?'current':i<step&&!deferred?'previous':''}"><span aria-hidden="true">${i+1}</span>${label}</li>`;}).join('')}</ol>`;
}
const startDay=data.clockStart||addDays(localDay(new Date()),1),endDay=addDays(startDay,180);
let hotels=[];
let resultCalendar={key:null,hotels:[],observations:[],basePrices:[],remotePrices:[],observationPrices:[],phase:'idle',controller:null};

const defaultFilters=()=>({hotelId:0,hotelIds:[],q:'',stars:[],meals:[],resorts:[],operators:[],flight:[],amenities:[],min:0,max:null,rating:false,beach:false,family:false,spa:false});
const getStored=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const saveStored=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value))}catch{toast('Сохранение в браузере недоступно; выбор останется до перезагрузки.')}};
const validIds=ids=>Array.isArray(ids)?[...new Set(ids.filter(id=>Number.isSafeInteger(id)&&id>0))].slice(0,20):[];
const state={search:structuredClone(data.initialSearch),filters:defaultFilters(),selectedDate:null,sort:'recommended',favorites:[],onlyFavorites:false,hasSearched:false,photoIndexes:{}};
const modalHistory=[];let restoringModal=false;
let draftDestination=null,destinationChoice=null,draft=structuredClone(state.search),modalType='',guestDraft={},nightsDraft={},dateDraft={},calendarMonth=startDay.slice(0,7)+'-01',gallery={id:null,index:0},selectedOffer=null,hotelOfferDraft=null,searchTimer=null,searchStageTimer=null,hotelRoomObserver=null,urlStateHydrated=false;
let searchResponse={key:'',phase:'complete',operators:[...operators],pending:false};
const searchKey=s=>JSON.stringify([s.origin,s.country,s.from,s.to,s.minNights,s.maxNights,s.adults,s.ages]);
const responseFor=s=>searchResponse.key===searchKey(s)?searchResponse:{phase:'complete',operators,pending:false};
const ratingValue=h=>{const rating=h.rating;return Number.isFinite(rating)&&rating>0&&rating<=5?rating:null;};
const ratingText=h=>{const rating=ratingValue(h);return rating===null?'—':ratingFormatter.format(rating);};
function hotelStarsHTML(h){const stars=Number(h?.stars);if(!Number.isInteger(stars)||stars<1||stars>5)return'';const label=stars===1?'1 звезда':stars<5?stars+' звезды':stars+' звёзд';return `<div class="hotel-stars" aria-label="${label}">${'★'.repeat(stars)}</div>`;}
const guestsText=(s=state.search)=>`${s.adults} взр.${s.ages.length?' + '+s.ages.length+' реб.':''}`;
const durationText=(s=state.search)=>s.minNights===s.maxNights?nightsText(s.minNights):`${s.minNights}–${s.maxNights} ночей`;
const departureScopeLabel=(s=state.search,selected=state.selectedDate)=>selected||s.from===s.to?'Вылет':'Даты вылета';
const departureScopeValue=(s=state.search,selected=state.selectedDate)=>selected?dateText(selected):rangeText(s.from,s.to);
const departureScopeText=(s=state.search,selected=state.selectedDate)=>`${departureScopeLabel(s,selected)} ${departureScopeValue(s,selected)}`;
function parseURLParty(params,fallback){
 const issues=[],current=fallback&&typeof fallback==='object'?fallback:{adults:2,ages:[]};let adults=current.adults,ages=Array.isArray(current.ages)?[...current.ages]:[];
 if(params.has('adults')){const raw=String(params.get('adults')??'');if(/^[1-6]$/.test(raw))adults=Number(raw);else issues.push('invalid-adults');}
 if(params.has('ages')){const raw=String(params.get('ages')??'');if(raw==='')ages=[];else{const tokens=raw.split(',');if(tokens.length>3)issues.push('too-many-children');else{ages=tokens.map(token=>/^\d+$/.test(token)&&Number(token)<=17?Number(token):null);if(ages.some(age=>age===null))issues.push('invalid-child-age');}}}
 return{adults,ages,issues};
}
function urlPartyReviewText(issues,guest=false){
 const set=new Set(issues),adults=set.has('invalid-adults'),tooMany=set.has('too-many-children'),childAge=set.has('invalid-child-age');
 if(tooMany)return adults?(guest?'В ссылке неверно указано число взрослых и больше 3 детей. Укажите поддерживаемый состав: от 1 до 6 взрослых и до 3 детей.':'Состав туристов в ссылке не поддерживается. Укажите от 1 до 6 взрослых и до 3 детей.'):(guest?'В ссылке больше 3 детей. Укажите поддерживаемый состав: до 3 детей.':'В ссылке больше 3 детей. Измените состав туристов перед поиском.');
 if(adults&&childAge)return guest?'В ссылке неверно указано число взрослых и не все возрасты детей. Проверьте весь состав туристов.':'Состав туристов в ссылке нужно проверить. Укажите число взрослых и возраст каждого ребёнка.';
 if(adults)return guest?'В ссылке неверно указано число взрослых. Укажите от 1 до 6.':'Количество взрослых в ссылке нужно проверить. Укажите от 1 до 6.';
 return guest?'Ссылка не содержит полный возраст детей. Уточните каждый пропуск перед поиском.':'Состав туристов в ссылке нужно проверить. Укажите возраст каждого ребёнка.';
}
function restoreURL(tripOnly=false,query=location.search){
 const p=new URLSearchParams(query),s=state.search;
 if(!tripOnly){
  if(countryNames[p.get('country')])s.country=p.get('country');
  if(data.catalog.departures.some(x=>data.text(x)===p.get('origin')))s.origin=p.get('origin');
 }
 const valid=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')&&v>=startDay&&v<=endDay&&data.date(v)===v;
 if(valid(p.get('from'))&&valid(p.get('to'))&&p.get('from')<=p.get('to')&&(dateObj(p.get('to'))-dateObj(p.get('from')))/86400000<=21){s.from=p.get('from');s.to=p.get('to');}
 const selectedDay=p.get('date');state.selectedDate=valid(selectedDay)&&selectedDay>=s.from&&selectedDay<=s.to?selectedDay:null;
 for(const k of ['minNights','maxNights']){const n=Number(p.get(k));if(Number.isInteger(n)&&n>=1&&n<=28)s[k]=n;}
 if(s.maxNights<s.minNights||s.maxNights-s.minNights>10)s.maxNights=s.minNights;
 const party=parseURLParty(p,s);s.adults=party.adults;s.ages=party.ages;urlPartyIssues=party.issues;
 // Dates and party need no catalogue; identities and filters still restore only after init.
 if(tripOnly){draft=structuredClone(s);return;}
 const f=state.filters;
 const hotelId=p.get('hotel');if(/^[1-9]\d*$/.test(hotelId||'')&&Number.isSafeInteger(Number(hotelId)))f.hotelId=Number(hotelId);
 f.hotelIds=validIds((p.get('hotels')||'').split('|').map(Number));
 // The hotel model stores a missing category as 0. Keep URL and button value "0" reserved for all categories.
 f.stars=[...new Set((p.get('stars')||'').split('|').filter(v=>v==='unrated'||/^[1-5]$/.test(v)).map(v=>v==='unrated'?0:Number(v)))];
 for(const k of ['min','max'])if(p.has(k)&&p.get(k).trim()!==''&&Number.isFinite(Number(p.get(k))))f[k]=Math.max(0,Number(p.get(k)));
 if(f.max!==null&&f.min>f.max)f.min=f.max;
 f.meals=[...new Set((p.get('meals')||'').split('|').filter(Boolean).map(data.meal).filter(Boolean))];
 for(const k of ['resorts','operators'])f[k]=[...new Set((p.get(k)||'').split('|').filter(k==='operators'?operatorLabel:Boolean))];
 f.amenities=[...new Set((p.get('amenities')||'').split('|').filter(x=>/^(1|2|3|5|8):[1-9]\d*$/.test(x)))];
 linkedAmenityLabels=restoreAmenityLabels(p.get('amenityLabels'),f.amenities);
 f.flight=[...new Set((p.get('flight')||'').split('|').filter(value=>['charter','regular'].includes(value)))];
 f.q=p.get('q')||'';
 for(const key of ['rating','beach','family','spa'])f[key]=p.get(key)==='1';
 if(['recommended','price','rating'].includes(p.get('sort')))state.sort=p.get('sort');
 if(destinationIds(f).length){setDestinationIds(f,destinationIds(f));f.resorts=[];}
 $('#sort').value=state.sort;
 state.hasSearched=false;draft=structuredClone(s);
}
let compactSearchFrame=0;
const homeAgeReviewKey='anytour.search3.home-age-review.v1';
let searchEditSession=null,agesNeedReview=homeFormOnly&&history.state?.[homeAgeReviewKey]===true,urlPartyIssues=[],departureChoice='',destinationPending=null,destinationCountryList=false,ageChoice=null;
const destinationIds=d=>validIds(d?.hotelIds?.length?d.hotelIds:d?.hotelId?[d.hotelId]:[]);
function setDestinationIds(d,ids){d.hotelIds=validIds(ids);d.hotelId=d.hotelIds.length===1?d.hotelIds[0]:0;}
const pickerFilters=()=>state.filters;
const partyLabel=s=>s.ages.length?`${s.adults} взр. · ${s.ages.length} реб.`:`${s.adults} ${s.adults===1?'взрослый':'взрослых'}`;
function nextPartyLabel({adults,ages}){
 const count=ages.length,adultLabel=adults===1?'взрослый':'взрослых';
 return `${adults} ${adultLabel}`+(count?` и ${count} ${count===1?'ребёнок':'ребёнка'}`:'');
}
const appliedPartyLabel=s=>s.ages.length?`${partyLabel(s)} (${childAgesText(s.ages)})`:partyLabel(s);
function finishFilterPicker(){applyQuickFilters();}
function cancelPicker(){if(['child-age','destination-replace'].includes(modalType))modalBack();else closeModal();}
function searchURLParameters(searched=state.hasSearched){
 const p=new URLSearchParams(),current=new URLSearchParams(location.search);
 const place=homeFormOnly&&!state.hasSearched?currentDraftDestination():null;
 const countryChanged=place&&place.country!==state.search.country;
 const f=place&&(draftDestination||countryChanged)
  ?{...state.filters,resorts:place.resorts,hotelId:place.hotelId,hotelIds:place.hotelIds,q:''}:state.filters;
 // Confirmed Home conditions survive refresh without starting a search.
 const search=state.hasSearched?state.search:{...state.search,adults:draft.adults,ages:draft.ages};
 if(place){
  const {origin,from,to,minNights,maxNights}=draft;
  Object.assign(search,{origin,country:place.country,from,to,minNights,maxNights});
 }
 // The canonical lead payload reads these existing attribution fields from the current URL.
 for(const key of ['yclid','utm_source','utm_medium','utm_campaign','utm_content','utm_term'])if(current.has(key))p.set(key,current.get(key));
 p.set('scenario',data.scenario);
 for(const [k,v] of Object.entries(search))p.set(k,Array.isArray(v)?v.join(','):v);
 if(state.selectedDate)p.set('date',state.selectedDate);
 if(searched)p.set('searched','1');
 if(state.onlyFavorites&&!countryChanged)p.set('favorites','1');
 if(f.stars.length)p.set('stars',f.stars.map(n=>n===0?'unrated':n).join('|'));
 for(const k of ['meals','resorts','operators','flight','amenities'])if(f[k].length)p.set(k,f[k].join('|'));
 const labels=f.amenities.map(key=>[key,amenityLabel(key)]).filter(([,label])=>label);
 if(labels.length)p.set('amenityLabels',JSON.stringify(Object.fromEntries(labels)));
 for(const k of ['beach','rating','family','spa'])if(f[k])p.set(k,'1');
 if(f.hotelId)p.set('hotel',f.hotelId);
 const ids=destinationIds(f);
 if(ids.length>1)p.set('hotels',ids.join('|'));
 if(f.q)p.set('q',f.q);
 if(f.min)p.set('min',f.min);
 if(f.max!==null)p.set('max',f.max);
 if(state.sort!=='recommended')p.set('sort',state.sort);
 return p;
}
function updateURL(){
 if(searchEditSession||!urlStateHydrated||homeFormOnly&&!catalogReady)return;
 const query='?'+searchURLParameters(state.hasSearched&&!homeFormOnly).toString();
 const current=history.state,ageReview=homeFormOnly&&agesNeedReview&&draft.ages.length>0;
 const reviewChanged=homeFormOnly&&(current?.[homeAgeReviewKey]===true)!==ageReview;
 if(reviewChanged||location.search!==query||location.hash)
  history.replaceState(reviewChanged?{...current,[homeAgeReviewKey]:ageReview}:current,'',query);
}
const generatedRootBindings=new WeakMap();
// Bind exact, freshly generated markup to each live root. One observer per
// container invalidates only roots edited outside this painter.
function parseGeneratedRoot(markup,target=document.createElement('template')){
 // Strip a rejected variant only at insertion. Keep the comparison markup
 // unchanged so an identical update preserves the existing image and focus.
 const failed=generatedRootBindings.failedSets;
 target.innerHTML=failed?markup.replace(/ srcset="((?:\/hotel-media-v1\/|\/visual-search\/hotel-)[^"]+)"/g,(attr,set)=>failed.has(window.devicePixelRatio+set)?'':attr):markup;
 return target.content?.firstElementChild;
}
function paintGeneratedRoots(container,entries,sameScope=true,field='id'){
 let binding=generatedRootBindings.get(container);
 if(!binding){
  const markup=new WeakMap(),dirty=new WeakSet();
  const mark=records=>{for(const record of records){let root=record.target.nodeType===1?record.target:record.target.parentElement;while(root&&root.parentNode!==container)root=root.parentElement;if(root&&root.parentNode===container)dirty.add(root);}};
  const observer=new MutationObserver(mark);observer.observe(container,{subtree:true,childList:true,attributes:true,characterData:true});
  binding={markup,dirty,mark,observer};generatedRootBindings.set(container,binding);
 }else binding.mark(binding.observer.takeRecords());
 const {markup:known,dirty,observer}=binding;
 if(!sameScope||!container.childElementCount){parseGeneratedRoot(entries.map(entry=>entry.markup).join(''),container);[...container.children].forEach((node,index)=>known.set(node,entries[index]?.markup));observer.takeRecords();return;}
 const keyed=new Map();for(const node of container.children){const key=field==='id'?node.id:field==='day'?node.dataset.date:node.dataset[field];if(key&&!keyed.has(key))keyed.set(key,node);}
 let cursor=container.firstChild;
 for(const entry of entries){
  const key=entry[field],markup=entry.markup,previous=field==='day'||key?keyed.get(key):cursor;keyed.delete(key);
  const node=previous&&!dirty.has(previous)&&known.get(previous)===markup?previous:parseGeneratedRoot(markup);
  known.set(node,markup);dirty.delete(node);
  if(node===cursor)cursor=cursor.nextSibling;
  else if(cursor&&previous===cursor){container.replaceChild(node,cursor);cursor=node.nextSibling;}
  else container.insertBefore(node,cursor);
 }
 while(cursor){const next=cursor.nextSibling;cursor.remove();cursor=next;}
 observer.takeRecords();
}
function appendGeneratedRoots(container,entries,remove){
 const binding=generatedRootBindings.get(container);let settled=!!binding;if(binding)binding.mark(binding.observer.takeRecords());
 if(binding)for(const node of [...container.children])if(node!==remove){const markup=binding.markup.get(node);if(!markup){settled=false;continue}if(binding.dirty.has(node)){const fresh=parseGeneratedRoot(markup);binding.markup.set(fresh,markup);binding.dirty.delete(node);container.replaceChild(fresh,node);}}
 if(remove){binding?.dirty.delete(remove);remove.remove();}
 for(const entry of entries){const node=parseGeneratedRoot(entry.markup);binding?.markup.set(node,entry.markup);container.append(node);}
 binding?.observer.takeRecords();
 return settled;
}
function renderSummary(){
 const s=state.search,d=appliedDestination(),ids=destinationIds(d),name=appliedDestinationNameHTML(d,ids);
 const route=(ids.length||name)&&countryNames[d.country]||destinationLabel(d);
 const caption=name||('Маршрут'+(ids.length?' · '+hotelCountText(ids.length):''));
 paintGeneratedRoots($('#applied-search'),[{id:'',markup:`<div class="applied-main"><div class="applied-route"><span class="summary-icon">${icon('plane')}</span><div><small>${caption}</small><strong>${esc(s.origin)}<span>→</span>${esc(route)}</strong></div></div><dl class="applied-trip"><div><dt>${departureScopeLabel(s)}</dt><dd>${departureScopeValue(s)}</dd></div><div><dt>Отдых</dt><dd>${durationText()}</dd></div><div><dt>Туристы</dt><dd>${s.ages.length?appliedPartyLabel(s):guestsText(s)}</dd></div></dl><button class="secondary" data-action="edit-search" aria-label="Изменить поиск: ${esc(s.origin)} → ${esc(destinationLabel(d,true))}" aria-controls="search-form" aria-expanded="false">${icon('sliders')} Изменить поиск</button></div>`}]);
}
function appliedDestinationNameHTML(d,ids){
 const name=ids.length===1?destinationHotel(ids[0])?.name:!ids.length&&d.resorts.length===1?d.resorts[0]:'';
 return name?`<span class="applied-destination-name" title="${esc(name)}">${esc(name)}</span>`:'';
}
function collapseSearch(renderFollows=false){
 closeInlineSearchPicker();$('#search-form').hidden=true;$('.intro').hidden=true;$('#applied-search').hidden=false;$('#search').classList.add('search-collapsed');document.body.classList.remove('search-editing','form-visible');
 // On submit the synchronous result render owns the summary and sticky bar.
 // Measuring here would force layout before the supplier request can start.
 if(!renderFollows){renderSummary();updateCompactSearch();}
}
function editSearch(){
 if(searchResponse.pending||Object.values(searchResponse.providers||{}).includes('loading'))stopSearch();if(!homeFormOnly&&innerWidth<=1100)closeFilters();
 $('#results').classList.remove('filters-requested');
 if(!homeFormOnly&&state.hasSearched&&mobileFiltersNeedRefresh){renderFilters();mobileFiltersNeedRefresh=false;}
 if(state.hasSearched&&!searchEditSession){
  searchEditSession={filters:structuredClone(state.filters),selectedDate:state.selectedDate,onlyFavorites:state.onlyFavorites,y:scrollY,focus:focusReference(actionTrigger||document.activeElement)};
  draft=structuredClone(state.search);draftDestination=null;
 }
 $('#search-return').hidden=!state.hasSearched;$('#search-edit-note').hidden=!state.hasSearched;
 $('#page-title').textContent=state.hasSearched?'Изменить поиск':'Подберём ваш отдых';
 $('#search-form').hidden=false;$('.intro').hidden=false;$('#applied-search').hidden=true;$('#search').classList.remove('search-collapsed');document.body.classList.add('search-editing');
 updateSearchUI();$('#search').scrollIntoView({behavior:scrollBehavior(),block:'start'});$('#departure-button').focus({preventScroll:true});
}
function cancelSearchEdit(){
 agesNeedReview=false;
 const saved=searchEditSession,originChanged=draft.origin!==state.search.origin;searchEditSession=null;
 if(saved){state.filters=saved.filters;state.selectedDate=saved.selectedDate;state.onlyFavorites=saved.onlyFavorites;}
 draft=structuredClone(state.search);draftDestination=null;filterBudgetEdit=null;
 updateSearchUI();collapseSearch();renderFilters();updateURL();
 if(originChanged)loadCountries(draft.origin);
 restoreFocus(saved?.focus,innerWidth<=760?$('#compact-search [data-action="top"]:last-child'):$('#applied-search [data-action="edit-search"]'));
 if(saved)requestAnimationFrame(()=>window.scrollTo({top:saved.y,behavior:'instant'}));
}
const hotelPlaces=h=>[...new Set([h.subRegion,h.region,h.resort].map(value=>String(value||'').trim()).filter(Boolean))];
function blockingHotelAge(hotel,ages){
 if(!Array.isArray(ages)||!ages.length||typeof hotel?.name!=='string')return 0;
 // A suffix belongs to the current hotel name. Exclude historical names and room descriptions.
 const name=hotel.name.replace(/\(\s*(?:ex|бывш)\.[^)]*\)/gi,'');
 const minimum=Number(/\badults?[\s-]+only[\s:–—(-]*([1-9]\d?)\s*\+[\s)\]]*$/i.exec(name)?.[1]);
 return minimum>0&&ages.some(age=>Number.isInteger(age)&&age>=0&&age<minimum)?minimum:0;
}
function hotelMatch(h,f=state.filters,s=state.search,onlyFavorites=state.onlyFavorites){
 const places=f.resorts.length?hotelPlaces(h):null;
 return h.country===s.country&&(!destinationIds(f).length||destinationIds(f).includes(h.id))
  &&matchesHotelQuery(h,f.q)
  &&(!f.stars.length||f.stars.includes(h.stars))
  &&(!f.resorts.length||f.resorts.some(resort=>places.includes(resort)))
  &&(f.amenities||[]).every(key=>(h.amenities||[]).some(a=>a.key===key))
  &&(!f.rating||ratingValue(h)>=4.5)&&(!f.beach||h.beach!==null&&h.beach<=150)&&(!f.family||h.family)&&(!f.spa||h.spa)
  &&(!onlyFavorites||s.country!==state.search.country||state.favorites.includes(h.id))
  &&!blockingHotelAge(h,s.ages);
}
function touristAgesKey(ages){
 if(!Array.isArray(ages)||ages.length>3)return null;
 let key=0;for(const age of ages){if(!Number.isInteger(age)||age<0||age>17)return null;key+=4**age;}return key;
}
const touristAgesFallback=ages=>JSON.stringify([...ages].sort());
function hotelOfferPredicate(s,f,from,to){
 const ages=touristAgesKey(s.ages);let fallbackAges=ages===null?touristAgesFallback(s.ages):null;
 const sameAges=o=>{const key=touristAgesKey(o.ages);if(ages!==null&&key!==null)return key===ages;fallbackAges??=touristAgesFallback(s.ages);return touristAgesFallback(o.ages)===fallbackAges;};
 return o=>o.search.origin===s.origin&&o.search.country===s.country&&o.adults===s.adults&&sameAges(o)&&o.day>=from&&o.day<=to&&o.nights>=s.minNights&&o.nights<=s.maxNights&&matchesMeal(o,f.meals)&&o.total>=f.min&&(f.max===null||o.total<=f.max)&&(!f.operators.length||f.operators.includes(o.operator))&&(!f.flight.length||f.flight.includes(o.flight));
}
function hotelOffers(h,options={}){
 const rawMinimum=options.minimumOnly==='raw';
 if(!h)return rawMinimum?null:[];
 const s=options.search||state.search,f=options.filters||state.filters;
 if(!hotelMatch(h,f,s,options.onlyFavorites??state.onlyFavorites))return rawMinimum?null:[];
 const matches=options.offerMatches||hotelOfferPredicateForDates(s,f,options),compare=(a,b)=>a.total-b.total||a.day.localeCompare(b.day);
 if(options.minimumOnly){let offer=null;const rows=h.offers||[];for(let index=0,length=rows.length;index<length;index++){if(!(index in rows))continue;const row=rows[index];if(matches(row)&&(!offer||compare(row,offer)<0))offer=row;}return rawMinimum?offer:offer?[offer]:[];}
 if(options.firstOnly){const offer=(h.offers||[]).find(matches);return offer?[offer]:[];}
 const offers=(h.offers||[]).filter(matches);
 return options.sort===false?offers:offers.sort(compare);
}
function hotelOfferPredicateForDates(search,filters,options={}){
 const selected=Object.hasOwn(options,'selectedDate')?options.selectedDate:state.selectedDate;
 const day=options.day||(!options.ignoreDate&&selected);
 return hotelOfferPredicate(search,filters,day||search.from,day||search.to);
}
function recommendedHotelScore(h,rating=ratingValue(h)){return (rating??0)+(h.beach!==null&&h.beach<=150?.2:0)+(popularity?.boost(h)||0);}
function recommendedHotelRank(h){const rank=popularity?.rank(h);return Number.isInteger(rank)?rank:Number.MAX_SAFE_INTEGER;}
function sortResultItems(items){
 if(items.length<2)return items;
 if(state.sort==='price'||state.sort==='rating'){
  const rating=state.sort==='rating',direction=rating?-1:1;
  const ranked=items.map((row,index)=>({row,index,key:rating?(row.rating??0):row.offers[0].total}));
  ranked.sort((a,b)=>direction*(a.key-b.key)||a.index-b.index);
  for(let index=0;index<items.length;index++)items[index]=ranked[index].row;
  return items;
 }
 // Rank only this current inventory, so progressive prices/profiles stay fresh.
 const ranked=items.map(row=>({row,score:recommendedHotelScore(row.hotel,row.rating),rank:recommendedHotelRank(row.hotel),price:undefined}));
 const tiePrice=item=>item.price??=item.row.offers[0].total;
 ranked.sort((a,b)=>b.score-a.score||a.rank-b.rank||tiePrice(a)-tiePrice(b));
 return ranked.map(item=>item.row);
}
function resultInventory({sort=true}={}){
 const rating=!!state.filters?.rating,filters=rating?{...state.filters,rating:false}:state.filters;
 const options={filters,offerMatches:hotelOfferPredicateForDates(state.search,filters)};
 const firstOnly={...options,firstOnly:true};
 const inventory=hotels.reduce((value,h)=>{
  const hotelRating=ratingValue(h),rated=hotelRating>=4.5,offers=hotelOffers(h,rating&&!rated?firstOnly:options);
  const offerCount=offers.length;if(!offerCount)return value;
  value.ratingCounts.total++;if(rated)value.ratingCounts.rating++;
  if(!rating||rated){value.items.push({hotel:h,offers,rating:hotelRating});value.total+=offerCount;}
  return value;
 },{items:[],total:0,ratingCounts:{total:0,rating:0}});
 if(sort)inventory.items=sortResultItems(inventory.items);
 return inventory;
}
function results(){return resultInventory().items;}
function positivePriceMinimum2(first,second){
 let minimum=null;
 if(Number.isFinite(first)&&first>0)minimum=first;
 if(Number.isFinite(second)&&second>0&&(minimum===null||second<minimum))minimum=second;
 return minimum;
}
function positivePriceMinimum3(first,second,third){
 let minimum=positivePriceMinimum2(first,second);
 if(Number.isFinite(third)&&third>0&&(minimum===null||third<minimum))minimum=third;
 return minimum;
}
function minimumKnownPrice(prices){return prices.reduce((minimum,price)=>price!==null&&price<minimum?price:minimum,Infinity);}
function addCalendarOfferMinimum(minimums,day,total,savedDays,cached=false){
 const previous=minimums.get(day)??Infinity;
 minimums.set(day,Math.min(previous,total));
 // A current offer wins a tie with a saved observation, regardless of provider order.
 if(savedDays&&total<=previous){
  if(!cached)savedDays.delete(day);
  else if(total<previous)savedDays.add(day);
 }
}
function calendarMinimums(days,options={},observations=[]){
 if(!days.length)return[];
 const s=options.search||state.search,f=options.filters||state.filters,span=[...days].sort(),requested=new Set(days),minimums=new Map(),saved=new Map();
 const search={...s,from:span[0],to:span.at(-1)};
 for(const h of options.calendarHotels||hotels)for(const o of hotelOffers(h,{...options,search,day:'',selectedDate:null,ignoreDate:true,onlyFavorites:false,sort:false})){
  if(requested.has(o.day))addCalendarOfferMinimum(minimums,o.day,o.total,options.savedDays,o.cached);
 }
 // Keep the first saved observation for a date, just as the old find() did.
 if(destinationIds(f).length<2&&data.observationScopeSupported(s,f))for(const point of observations)if(!saved.has(point.date))saved.set(point.date,point.price);
 return days.map(day=>positivePriceMinimum2(minimums.get(day),saved.get(day)));
}
function filterCount(){return destinationIds(state.filters).length+Object.entries(state.filters).filter(([k])=>!['hotelId','hotelIds'].includes(k)).reduce((n,[k,v])=>n+(Array.isArray(v)?v.length:k==='max'?(v!==null?1:0):k==='min'?(v>0?1:0):v?1:0),0);}
function toast(msg){const t=$('#toast');t.textContent=msg;t.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.hidden=true,3600);}
const draftSelectedDate=()=>draft.from===state.search.from&&draft.to===state.search.to?state.selectedDate:null;
function syncQuickCategories(pending){
 const host=$('#quick-stars'),stars=state.filters.stars;
 // Keep the initial form short. When editing results, expose any additional active filters so they can be removed.
 for(const n of [1,2,0]){
  const value=n===0?'unrated':String(n),existing=host.querySelector(`[data-value="${value}"]`);
  if(!stars.includes(n)){if(existing===document.activeElement)host.querySelector('[data-action="any-stars"]').focus({preventScroll:true});existing?.remove();continue;}
  if(existing)continue;
  const button=document.createElement('button');
  button.type='button';button.dataset.action='star';button.dataset.value=value;button.className='quick-extra-star';
  button.textContent=n===0?'Без категории':n+'★';button.disabled=pending;
  host.append(button);
 }
 for(const button of host.querySelectorAll('button')){
  const value=button.dataset.value;
  const active=button.dataset.action==='any-stars'?!stars.length:stars.includes(value==='unrated'?0:Number(value));
  button.setAttribute('aria-pressed',active);button.classList.toggle('active',active);
 }
}
// On a clean entry the traveller can edit trip details while destinations load.
// Deep links and saved selections must finish restoration before accepting edits.
const emptyInitialForm=window.AnyTourPublicConfigV1?.valid===true&&window.V2_CONFIG?.search3PublicEntry==='live'
 &&$('#search-form').hasAttribute('data-search3-empty')&&!location.search&&!location.hash&&!history.state;
function updateSearchUI(deferCompact=false){
 document.body.classList.toggle('form-visible',!$('#search-form').hidden);
 if(deferCompact)scheduleCompactSearch();else updateCompactSearch();
 const hydrationPending=!urlStateHydrated;
 $('#search-form').setAttribute('aria-busy',String(hydrationPending&&!catalogError));
 $$('.intro [data-action="filters"],#search-form .field-button,#quick-stars button,#quick-meal,#quick-budget').forEach(control=>{
  const editable=emptyInitialForm&&!catalogError&&['guests','nights','dates','star','any-stars','budget'].includes(control.dataset.action);
  control.disabled=hydrationPending&&!editable;
 });

 $('#origin').value=draft.origin;$('#origin-label').textContent=draft.origin;$('#departure-button').setAttribute('aria-label','Город вылета: '+draft.origin);
 const place=currentDraftDestination(),ids=destinationIds(place),title=destinationLabel(place,true);
 $('#destination-label').textContent=countryNames[place.country]||(emptyInitialForm&&hydrationPending&&!catalogError?'Загрузка…':destinationLabel(place));$('#destination-detail').textContent=ids.length?ids.map(id=>destinationHotel(id)?.name||'Выбранный отель').join(' · '):place.resorts.join(', ')||'Вся страна';
 $('#country').title=title;$('#country').setAttribute('aria-label','Направление: '+title);
 $('#dates-label').textContent=draftSelectedDate()?departureRangeText(draftSelectedDate(),draftSelectedDate()):departureRangeText(draft.from,draft.to);$('#nights-label').textContent=durationText(draft);$('#guests-label').textContent=nextSearchForm?nextPartyLabel(draft):partyLabel(draft);
 const ages=draft.ages.map(age=>age===null?'Возраст не указан':age===0?'До 1 года':childAgeText(age));
 $('#guests-detail').hidden=!ages.length;
 $('#guests-detail').textContent=nextSearchForm?ages.join(' · '):ages.length===3?ages[0]+', '+(draft.ages[1]>=5&&draft.ages[2]>=5?draft.ages[1]:ages[1])+' и '+ages[2]:ages.join(' и ');
 const ageNote=$('#form-ages-recheck');
 ageNote.hidden=!urlPartyIssues.length&&(!agesNeedReview||!ages.length);
 ageNote.textContent=urlPartyIssues.length?urlPartyReviewText(urlPartyIssues):'Проверьте возраст детей на дату возвращения';
 const conflict=ids.map(destinationHotel).filter(h=>h&&state.filters.stars.length&&!state.filters.stars.includes(h.stars));$('#form-conflict').hidden=!conflict.length;$('#form-conflict').textContent=conflict.length?`${conflict[0].stars?conflict[0].stars+'★':'Категория не указана'} у ${conflict[0].name} · выбраны ${state.filters.stars.map(n=>n===0?'«Без категории»':n+'★').join(' и ')}. Измените категории или выберите другой отель.`:'';
 syncQuickCategories(hydrationPending);
 const meals=mealFieldText(state.filters.meals);$('#meal-label').textContent=meals||'Любое';$('#quick-meal').setAttribute('aria-label','Питание: '+(meals||'любое'));$('#quick-meal').title=meals||'Любое питание';
 const budget=budgetText();
 $('#budget-label').textContent=budget;
 const regionsMissing=catalogReady&&needsResortCatalog(place);
 if(regionsMissing&&!resortLoads.has(place.country))loadResorts(place.country);
 $('.search-submit').disabled=homeNavigationPending||!catalogReady||regionsMissing||!data.preview&&ids.some(id=>!destinationHotel(id)?.legacyIds.length);
 const returnSubmit=$('#messenger-return button[form="search-form"]');
 if(returnSubmit)returnSubmit.disabled=$('.search-submit').disabled;
 renderCatalogError(regionsMissing);
}
function renderCatalogError(regionsMissing){
 let node=$('#catalog-error');
 if(!node){node=document.createElement('p');node.id='catalog-error';node.className='error-text';node.setAttribute('role','alert');$('#search-form .search-primary').before(node);}
 if(publicUrlFailure){node.hidden=false;node.setAttribute('role','alert');node.classList.add('error-text');node.classList.remove('picker-caption');node.innerHTML=publicUrlFailureHTML();$('#country').setAttribute('aria-busy','false');return;}
 const focus=focusReference(document.activeElement,node),retrying=node.dataset.catalogRetry==='pending',bootstrapPending=retrying&&!catalogReady&&!catalogError;
 const bootstrapFailed=!!catalogError&&!urlStateHydrated,countryFailed=!!catalogError&&!!catalogDeparture,hotelMissing=urlStateHydrated&&!data.preview&&destinationIds(currentDraftDestination()).some(id=>!destinationHotel(id)?.legacyIds.length);
 const restoring=hotelMissing&&hotelRestorePending&&!countryFailed;
 const regionsLoading=!countryFailed&&regionsMissing&&resortLoads.get(currentDraftDestination().country)!=='error';
 const waiting=bootstrapPending||restoring||regionsLoading;
 node.hidden=!bootstrapPending&&!bootstrapFailed&&!countryFailed&&!hotelMissing&&!regionsMissing;node.setAttribute('role',waiting?'status':'alert');node.classList.toggle('error-text',!waiting);node.classList.toggle('picker-caption',waiting);
 node.innerHTML=node.hidden?'':bootstrapPending?'Загружаем направления. Параметры поездки сохранены.':bootstrapFailed?'Не удалось загрузить направления. Параметры поездки сохранены. <button type="button" class="secondary" data-action="retry-catalog">Повторить загрузку</button>':countryFailed?`${esc(catalogError)} <button type="button" class="text-button" data-action="retry-countries">Повторить загрузку направлений</button>`:restoring?'Восстанавливаем выбранные отели…':'Не удалось загрузить все выбранные отели. Выбор сохранён. <button type="button" class="text-button" data-action="retry-hotel-restore">Повторить загрузку отелей</button>';
 if(regionsMissing&&!countryFailed)node.innerHTML=regionsLoading?'Загружаем выбранные курорты…':'Не удалось загрузить курорты. Выбор сохранён. <button type="button" class="text-button" data-action="retry-selected-resorts">Повторить загрузку курортов</button>';
 if(retrying&&!bootstrapPending)delete node.dataset.catalogRetry;
 if(focus)restoreFocus(bootstrapPending||retrying?null:focus,node.hidden?$('#country'):bootstrapPending?node:node.querySelector('[data-action="retry-catalog"]')||node,node.hidden?document:node);
 $('#country').setAttribute('aria-busy',String(!catalogReady&&!catalogError));
}
const normalizeSearch=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/ё/g,'е').trim();
const normalizeHotelQuery=value=>normalizeSearch(value).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const hotelQueryCache=new WeakMap();let lastHotelQuery=null,lastHotelWords=[];
function matchesHotelQuery(h,query){
 if(query!==lastHotelQuery){lastHotelQuery=query;lastHotelWords=normalizeHotelQuery(query).split(' ').filter(Boolean);}
 if(!lastHotelWords.length)return true;
 // Hotel identity is stable for this loaded object; a new response supplies new objects.
 if(!hotelQueryCache.has(h))hotelQueryCache.set(h,normalizeHotelQuery([h.name,...hotelPlaces(h)].join(' ')));
 const text=hotelQueryCache.get(h);return lastHotelWords.every(word=>text.includes(word));
}

const destinationHotels=new Map();
const destinationHotel=id=>hotels.find(h=>h.id===id&&h.legacyIds.length)||destinationHotels.get(id)||hotels.find(h=>h.id===id);
let destinationLookup={status:'idle',rows:[]},destinationRequest=null,destinationTimer=null,catalogError='',catalogReady=false,hotelRestorePending=false,catalogLoadGeneration=0,catalogDeparture='',publicUrlFailure=null;
function publicUrlFailureHTML(){return `${esc(publicUrlFailure.message)} <a href="${esc(publicUrlFailure.fallback)}">Открыть прежний поиск с этими условиями</a>`;}
function updateFixtureDescription(value=data.describe()){const node=$('#fixture-description');if(node)node.textContent=value;}
function cancelDestinationLookup(){clearTimeout(destinationTimer);destinationRequest?.abort();destinationRequest=null;destinationLookup={status:'idle',rows:[]};}
function syncDestinationViewport(){
 const m=$('#modal'),v=window.visualViewport,application=['selected-tour','provider-application','anex-application'].includes(modalType)&&!!m.querySelector('#prototype-lead-form'),keyboard=m.open&&innerWidth<=760&&v&&(v.scale||1)<=1.01&&Number.isFinite(v.height)&&v.height<innerHeight-120;
 const panel=$('#filter-panel'),drawerKeyboard=panel.classList.contains('open')&&innerWidth<=1100&&v&&(v.scale||1)<=1.01&&v.height<innerHeight-120;
 panel.classList.toggle('viewport-keyboard',!!drawerKeyboard);
 if(drawerKeyboard){panel.style.setProperty('--filter-viewport-top',(v.offsetTop+8)+'px');panel.style.setProperty('--filter-viewport-bottom',Math.max(0,innerHeight-v.offsetTop-v.height+8)+'px');panel.style.setProperty('--filter-viewport-height',Math.max(0,v.height-16)+'px');}
 else{panel.style.removeProperty('--filter-viewport-top');panel.style.removeProperty('--filter-viewport-bottom');panel.style.removeProperty('--filter-viewport-height');}
 if(drawerKeyboard){
  const active=document.activeElement;
  if(panel.contains(active)&&active.matches('input,textarea')){const box=active.getBoundingClientRect(),visible=panel.getBoundingClientRect(),top=Math.max(visible.top,panel.querySelector('.filter-top').getBoundingClientRect().bottom),bottom=panel.classList.contains('filter-detail-open')?visible.bottom:Math.min(visible.bottom,panel.querySelector('.mobile-filter-footer').getBoundingClientRect().top);if(box.top<top)panel.scrollTop-=top-box.top;else if(box.bottom>bottom)panel.scrollTop+=box.bottom-bottom;}
 }
 m.classList.toggle('viewport-keyboard',!!keyboard);
 m.classList.toggle('destination-keyboard',!!keyboard&&modalType==='destination');m.classList.toggle('application-keyboard',!!keyboard&&application);
 if(keyboard){m.style.setProperty('--modal-viewport-top',(Math.max(0,v.offsetTop||0)+8)+'px');m.style.setProperty('--modal-viewport-height',Math.max(0,v.height-16)+'px');}
 else{m.style.removeProperty('--modal-viewport-top');m.style.removeProperty('--modal-viewport-height');}
 // When the fixed price consumes the contact viewport, keep that same price
 // in the inner scroll flow and reserve only the existing action at the bottom.
 // Subtract its height when already moved so ResizeObserver cannot oscillate.
 const body=$('#modal-body'),footer=$('#modal-footer');
 if(m.open&&m.classList.contains('application-dialog')){
  const price=m.querySelector('.footer-total'),phone=body.querySelector('[name="phone"]');
  if(price&&phone&&body.clientHeight>0&&price.getBoundingClientRect().height>0){
   const label=phone.closest('.rehearsal-field,.form-row label'),hint=body.querySelector('#rehearsal-phone-hint,#prototype-phone-hint'),error=body.querySelector('#rehearsal-phone-error,#prototype-phone-error');
   const top=label?.getBoundingClientRect().top??phone.getBoundingClientRect().top;
   const last=error&&!error.hidden?error:hint||phone;
   const required=Math.max(200,last.getBoundingClientRect().bottom-top+32);
   const inBody=price.parentElement===body;
   const fixedSpace=body.clientHeight-(inBody?price.getBoundingClientRect().height+20:0);
   const scrollingPrice=fixedSpace<required+(inBody?24:0);
   m.classList.toggle('application-scrolling-price',scrollingPrice);
   if(scrollingPrice&&!inBody)body.append(price);
   else if(!scrollingPrice&&inBody)footer.prepend(price);
  }
 }
 else m.classList.remove('application-scrolling-price');
 if(m.open&&m.classList.contains('tour-dialog')){
  const price=m.querySelector('.footer-total');
  if(price&&body.clientHeight>0&&price.getBoundingClientRect().height>0){
   const inBody=price.parentElement===body;
   const fixedSpace=body.clientHeight-(inBody?price.getBoundingClientRect().height+20:0);
   const scrollingPrice=(innerWidth<=760||m.classList.contains('tour-flight-editing'))&&fixedSpace<(m.classList.contains('tour-flight-editing')?280:200)+(inBody?24:0);
   m.classList.toggle('tour-scrolling-price',scrollingPrice);
   if(scrollingPrice&&!inBody)body.append(price);
   else if(!scrollingPrice&&inBody)footer.prepend(price);
  }
 }
 else m.classList.remove('tour-scrolling-price');
 if(m.open&&(v?.scale||1)<=1.01){
  // Keep keyboard-induced viewport panning inside the same modal body. No
  // refocus, root scrolling or replacement of the current contact/draft node.
  requestAnimationFrame(()=>{
   if(!m.open||(window.visualViewport?.scale||1)>1.01)return;
   const field=document.activeElement,body=$('#modal-body');
   const agreement=m.classList.contains('application-dialog')&&field.matches('input[type="checkbox"][name="consent"]');
   if(!body.contains(field)||(!agreement&&!field.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]),textarea,[contenteditable="true"]')))return;
   const rect=field.getBoundingClientRect(),view=body.getBoundingClientRect();
   if(view.height<=0)return;
   if(rect.top<view.top+8||rect.height>view.height-16)body.scrollTop+=rect.top-view.top-8;
   else if(rect.bottom>view.bottom-8)body.scrollTop+=rect.bottom-view.bottom+8;
  });
 }
}
window.visualViewport?.addEventListener('resize',syncDestinationViewport);
window.visualViewport?.addEventListener('scroll',syncDestinationViewport);
$('#modal').addEventListener('focusin',syncDestinationViewport);
if(window.ResizeObserver)new ResizeObserver(syncDestinationViewport).observe($('#modal-body'));
function homeDestinationWaitingForCatalogue(){
 return homeFormOnly&&!catalogReady&&Boolean(catalogDeparture);
}
function lookupDestination(delay=0){
 const rawQuery=$('#destination-query').value,q=rawQuery.trim(),country=destinationChoice.country,generation=catalogLoadGeneration;
 const {status,requestQuery}=destinationLookup;
 if(!destinationCountryList&&!homeDestinationWaitingForCatalogue()&&(status==='loading'||status==='complete')
  &&requestQuery===q&&destinationLookup.rawQuery!==rawQuery&&destinationLookup.country===country
  &&destinationLookup.generation===generation&&!destinationRequest?.signal.aborted){
  // Preserve the exact input for Back/Forward, even when the lookup key is unchanged.
  destinationLookup.rawQuery=rawQuery;rememberUIRoute();return;
 }
 destinationCountryList=false;cancelDestinationLookup();destinationResolvedQuery='';destinationHotelLimit=destinationHotelPageSize;$('#modal-body').scrollTop=0;
 if(homeDestinationWaitingForCatalogue()||!countryNames[country]||q.length<2){renderDestination();return;}
 const request=new AbortController();destinationRequest=request;destinationLookup={status:'loading',rows:[],requestQuery:q,rawQuery,country,generation};renderDestination(delay===100);
 const current=()=>{const parent=modalHistory.at(-1),query=modalType==='destination'?$('#destination-query')?.value:modalType==='destination-replace'&&parent?.type==='destination'&&parent.route?.choice?.country===country?parent.route.query:null;return destinationRequest===request&&generation===catalogLoadGeneration&&destinationChoice?.country===country&&typeof query==='string'&&query.trim()===q;};
 const receive=rows=>{if(request.signal.aborted||!current())return;rows.forEach(h=>destinationHotels.set(h.id,h));destinationLookup={...destinationLookup,status:'complete',rows,query:normalizeSearch(q)};};
 destinationTimer=setTimeout(async()=>{const timeout=setTimeout(()=>request.abort(),15000);try{
  const rows=await data.lookupHotels(q,country,request.signal,rows=>{receive(rows);if(current()&&modalType==='destination')renderDestination();});receive(rows);
 }catch(error){if(!current())return;destinationLookup={status:'error',rows:[]};}
 finally{clearTimeout(timeout);if(current()&&modalType==='destination')renderDestination();}
 },delay);
}
function appliedDestination(){return {country:state.search.country,resorts:[...state.filters.resorts],hotelId:state.filters.hotelId,hotelIds:destinationIds(state.filters)};}
const resortLoads=new Map();
const destinationResortPreviewLimit=6;
const destinationHotelPageSize=8;
let destinationResortsExpanded=false,destinationSelectionExpanded=false,destinationHotelLimit=destinationHotelPageSize,destinationResolvedQuery='',destinationMatchItems=[];
function needsResortCatalog(place){return data.live&&place.resorts.length>0&&!Array.isArray(data.catalog.regions[place.country]);}
async function loadResorts(country){
 if(!country||!countryNames[country])return;
 const catalog=data.catalog.regions,generation=catalogLoadGeneration;
 resortLoads.set(country,'loading');
 let status='complete';
 try{await data.regions(country);}catch{status='error';}
 if(catalog!==data.catalog.regions||generation!==catalogLoadGeneration)return;
 resortLoads.set(country,status);
 if(urlStateHydrated&&currentDraftDestination().country===country&&currentDraftDestination().resorts.length)updateSearchUI();
 if(modalType==='destination'&&destinationChoice?.country===country)renderDestination();
}
function currentDraftDestination(){return draftDestination||{country:draft.country,resorts:draft.country===state.search.country?[...state.filters.resorts]:[],hotelId:draft.country===state.search.country?state.filters.hotelId:0,hotelIds:draft.country===state.search.country?destinationIds(state.filters):[]};}
function destinationLabel(d,full=false){
 const ids=destinationIds(d),country=countryNames[d.country]||'';
 if(ids.length>1)return full?`${country} · ${ids.map(id=>destinationHotel(id)?.name||'Выбранный отель').join(', ')}`:`${country} · ${hotelCountText(ids.length)}`;
 const h=ids.length&&destinationHotel(ids[0]);
 if(h)return full?`${h.name}, ${h.resort}, ${countryNames[h.country]||''}`:h.name;
 if(d.hotelId)return hotelRestorePending?'Восстанавливаем отель…':'Выбранный отель недоступен';
 if(d.resorts.length)return full&&country?`${country} · ${d.resorts.join(', ')}`:d.resorts.length===1?d.resorts[0]:`${country?country+' · ':''}${d.resorts.length} ${d.resorts.length<5?'курорта':'курортов'}`;
 return country||(!catalogReady&&!catalogError?'Загружаем направления…':'Выберите направление');
}
function recentDestinations(preserveUnread=false){
 const saved=getStored('anytour.prototype.v18.destinations.v1',[]);
 return (Array.isArray(saved)?saved:[]).filter(d=>{
  if(!d||!countryNames[d.country]||!Array.isArray(d.resorts))return false;
  const rows=data.catalog.regions[d.country];
  return d.resorts.every(name=>typeof name==='string'&&name.length>0&&(rows?rows.some(row=>row.name===name):preserveUnread))&&destinationIds(d).every(id=>destinationHotel(id)?.country===d.country);
 }).slice(0,3);
}
function rememberDestination(){const d=appliedDestination(),key=x=>JSON.stringify([x.country,[...x.resorts].sort(),destinationIds(x)]);saveStored('anytour.prototype.v18.destinations.v1',[d,...recentDestinations(true).filter(x=>key(x)!==key(d))].slice(0,3));}
function restoredDestinationChoice(value){
 const fallback=structuredClone(currentDraftDestination());if(!value||typeof value!=='object')return fallback;
 const country=String(value.country||'');if(!/^[1-9][0-9]*$/.test(country)||catalogReady&&!countryNames[country])return fallback;
 const ids=destinationIds(value).filter(id=>!destinationHotel(id)||destinationHotel(id).country===country),resorts=Array.isArray(value.resorts)?[...new Set(value.resorts.filter(v=>typeof v==='string'&&v.length<=120))].slice(0,20):[];
 return {country,resorts:ids.length?[]:resorts,hotelId:ids.length===1?ids[0]:0,hotelIds:ids};
}
function pickerFooter(type,html){
 $('#modal').classList.add(type+'-dialog');
 const footer=$('#modal-footer');
 footer.hidden=false;
 footer.innerHTML=html;
}
function pickerSummary(name,hint,label){
 pickerFooter(name==='age'?'child-age':name,`<div class="picker-summary"><strong id="${name}-summary"></strong>${hint}</div><button class="primary picker-apply" data-action="apply-${name}">${label}</button>`);
}
function openDeparture(restore=null){
 departureChoice=data.catalog.departures.some(x=>data.text(x)===restore?.choice)?restore.choice:draft.origin;
 showModal('departure','Город вылета','',`<div class="destination-search"><label class="sr-only" for="departure-query">Город вылета</label>${icon('search')}<input class="input" id="departure-query" type="search" placeholder="Город вылета" autocomplete="off"><button class="icon-button destination-clear" data-action="clear-departure-query" aria-label="Очистить запрос города" hidden>${icon('x')}</button></div><div id="departure-results"></div>`);
 pickerSummary('departure','<small id="departure-choice-status"></small>','Выбрать город');
 $('#departure-query').value=boundedHistoryText(restore?.query,'');renderDepartures();if(innerWidth>760)$('#departure-query').focus({preventScroll:true});
}
function departureOptions(){
 const query=normalizeSearch($('#departure-query').value);
 const cities=[...new Set(data.catalog.departures.map(data.text))].filter(city=>normalizeSearch(city).includes(query));
 return {query,cities,choice:cities.includes(departureChoice)?departureChoice:null};
}
function renderDepartures(){
 const {query,cities,choice}=departureOptions();
 const rows=names=>names.map(city=>`<button type="button" class="destination-row" data-action="choose-departure" data-value="${esc(city)}" aria-pressed="${city===choice}"><span>${esc(city)}</span><span class="choice-check ${city===choice?'active':''}">${city===choice?icon('check'):''}</span></button>`).join('');
 const first=rows(cities.filter(city=>city===draft.origin)),rest=rows(cities.filter(city=>city!==draft.origin));
 $('#departure-results').innerHTML=(first?`<section class="destination-section"><h3>Текущий город</h3>${first}</section>`:'')+(rest?`<section class="destination-section"><h3>Другие города</h3>${rest}</section>`:'')||'<div class="destination-empty" role="status"><h3>Нет совпадений</h3><p>Проверьте название или сократите запрос. Выбранный город сохранён.</p><button class="text-button" data-action="clear-departure-query">Очистить запрос</button></div>';
 $('#departure-summary').textContent=departureChoice;
 $('#departure-choice-status').textContent=departureChoice===draft.origin?'Сейчас в поиске':'Новый город вылета';
 $('[data-action="apply-departure"]').disabled=!choice;$('[data-action="clear-departure-query"]').hidden=!query;rememberUIRoute();
}

document.addEventListener('input',event=>{if(event.target.id==='departure-query')renderDepartures();});
const primaryDestinations=['Турция','Египет','ОАЭ','Таиланд','Вьетнам','Мальдивы','Шри-Ланка','Китай','Абхазия','Россия'];
const destinationOrder=(a,b)=>{const rank=name=>{const i=primaryDestinations.indexOf(name);return i<0?100:i;};return rank(a)-rank(b)||a.localeCompare(b,'ru');};
function resortGroups(query,country){
 const parents=[],childrenByCountry=new Map();
 for(const row of Object.values(data.catalog.regions).flat()){
  if(row.kind!=='subregion'){parents.push(row);continue;}
  let childrenByParent=childrenByCountry.get(row.country);
  if(!childrenByParent){childrenByParent=new Map();childrenByCountry.set(row.country,childrenByParent);}
  const parentId=String(row.parentId),children=childrenByParent.get(parentId);
  if(children)children.push(row);else childrenByParent.set(parentId,[row]);
 }
 return parents.map(parent=>({parent,children:childrenByCountry.get(parent.country)?.get(String(parent.id))||[]}))
 .filter(group=>query?[group.parent,...group.children].some(r=>normalizeSearch(r.name+' '+countryNames[r.country]).includes(query)):group.parent.country===country)
 .sort((a,b)=>a.parent.name.localeCompare(b.parent.name,'ru'));
}
function resortChoiceHTML(r,selectedCountry,selectedResorts,context=''){
 const selected=selectedCountry===r.country&&selectedResorts.includes(r.name);
 return `<button type="button" class="destination-row" data-action="destination-resort" data-country="${r.country}" data-value="${esc(r.name)}" aria-pressed="${selected}"><span class="choice-check">${selected?icon('check'):''}</span><span><strong>${esc(r.name)}</strong>${context?`<small>${esc(context)}</small>`:''}</span></button>`;
}
function openDestination(restore=null){
 cancelDestinationLookup();destinationPending=null;destinationCountryList=restore?.countries===true;destinationResortsExpanded=restore?.expanded===true;destinationHotelLimit=Number.isInteger(restore?.limit)?Math.min(80,Math.max(destinationHotelPageSize,restore.limit)):destinationHotelPageSize;
 destinationResolvedQuery='';destinationChoice=restoredDestinationChoice(restore?.choice);
 destinationSelectionExpanded=typeof restore?.selectionExpanded==='boolean'?restore.selectionExpanded:innerWidth>760;
 showModal('destination','Куда поедем?','',`<div class="destination-search-sticky"><div class="destination-search"><label class="sr-only" for="destination-query">Страна, курорт или отель</label>${icon('search')}<input class="input" type="search" id="destination-query" placeholder="Страна, курорт или отель" autocomplete="off" aria-controls="destination-results"><button class="icon-button destination-clear" data-action="clear-destination-query" aria-label="Очистить поиск направления" hidden>${icon('x')}</button></div><p id="destination-scope" class="picker-caption">Отели — в выбранной стране</p></div><div id="destination-country-context"></div><details id="destination-selection" class="destination-selection"><summary class="destination-selection-heading"></summary><div class="destination-selected-resorts"></div><p class="picker-caption"></p></details><div id="destination-results" aria-live="polite"></div>`);
 pickerSummary('destination','<small class="destination-apply-context"></small>','Выбрать направление');
 $('#destination-selection').open=destinationSelectionExpanded;$('#destination-query').value=boundedHistoryText(restore?.query,'');
 if(restore&&$('#destination-query').value.trim().length>=2&&!destinationCountryList){const limit=destinationHotelLimit;lookupDestination();destinationHotelLimit=limit;}else renderDestination();
 if(!homeDestinationWaitingForCatalogue()&&!Array.isArray(data.catalog.regions[destinationChoice.country]))loadResorts(destinationChoice.country);
 if(Number.isFinite(restore?.scroll)&&restore.scroll>=0)$('#modal-body').scrollTop=restore.scroll;
 if(innerWidth>760)$('#destination-query').focus({preventScroll:true});
}
function requestDestination(next,whole=false){
 const old=destinationChoice,changed=old.country!==next.country||old.resorts.length&&destinationIds(next).length||destinationIds(old).length&&next.resorts.length,qualifiers=old.resorts.length||destinationIds(old).length;
 if(qualifiers&&(changed||whole)){
  destinationPending=next;showModal('destination-replace','Изменить направление?','',`<p class="modal-intro">Прежний выбор будет снят:</p><p class="replacement-value">${esc(destinationLabel(old,true))}</p><p class="modal-intro">Новый выбор:</p><p class="replacement-value">${esc(destinationLabel(next,true))}</p><p class="picker-caption">Город, даты, ночи и туристы сохранятся.</p><button class="secondary" data-action="keep-destination">Оставить прежний выбор</button>`);pickerFooter('destination-replace','<button class="primary picker-apply" data-action="confirm-destination">Заменить направление</button>');return;
 }
 settleDestinationChoice(next);
}
function settleDestinationChoice(next){
 const changed=destinationChoice.country!==next.country;
 destinationChoice=next;destinationResolvedQuery=normalizeSearch($('#destination-query').value);destinationCountryList=false;
 renderDestination();loadResorts(next.country);if(changed)lookupDestination();
}
function destinationNameMatches(hotel,words){const name=normalizeHotelQuery(hotel.name);return words.every(word=>name.includes(word));}
function rankDestinationHotels(hotels,words){
 // Preserve provider order inside both name and location matches.
 const preferred=[],other=[];
 for(const hotel of hotels)(destinationNameMatches(hotel,words)?preferred:other).push(hotel);
 return preferred.concat(other);
}
function destinationHotelEntries(matches,start=0,limit=destinationHotelLimit){
 const ids=destinationIds(destinationChoice),entries=matches.slice(start,limit).map(h=>{
  const url=h.photos?.length?photoUrl(h):'',set=url?previewAttribute(url):'';
  const defer=!set&&/\.jpe?g(?:[?#]|$)/i.test(url)&&typeof IntersectionObserver==='function';
  return {id:'destination-hotel-'+h.id,markup:`<button id="destination-hotel-${h.id}" class="destination-row destination-hotel" data-action="destination-hotel" data-id="${h.id}" aria-pressed="${ids.includes(h.id)}"><span class="destination-hotel-photo" aria-hidden="true">${icon('image')}<span>${defer?'':'Нет фото'}</span>${h.photos?.length?`<img class="destination-hotel-image"${set} ${defer?'fetchpriority="low" data-original':'src'}="${esc(url)}" alt="" loading="lazy" decoding="async" width="64" height="64">`:''}</span><span class="destination-hotel-copy"><strong>${esc(h.name)}</strong><small>${esc(h.resort)}, ${esc(countryNames[h.country]||'')}</small>${hotelStarsHTML(h)}</span><span class="choice-check">${ids.includes(h.id)?icon('check'):''}</span></button>`};
 });
 // An unindexed 64px suggestion can otherwise start a full hotel JPEG.
 // Only load visible rows that survive typing, scrolling and closing the picker.
 if(entries.some(e=>e.markup.includes(' data-original=')))queueMicrotask(()=>{
  const observer=new IntersectionObserver(rows=>{
   let delay=750;
   for(const {target:img,isIntersecting} of rows){
    clearTimeout(img.photoTimer);
    if(!isIntersecting)continue;
    img.photoTimer=setTimeout(()=>{
     observer.unobserve(img);
     if(img.isConnected&&img.closest('dialog[open]'))img.src=img.dataset.original;
    },delay);
    delay+=250;
   }
  });
  for(const img of document.querySelectorAll('#destination-hotel-results img[data-original]')){
   if(!img.hasAttribute('src')&&!img.observed){img.observed=true;observer.observe(img);}
  }
 });
 if(matches.length>limit)entries.push({id:'destination-more-hotels',markup:'<button id="destination-more-hotels" class="secondary destination-list-toggle" data-action="destination-more-hotels">Показать ещё отели</button>'});return entries;
}
function renderMoreDestinationHotels(){
 const next=destinationHotelLimit,section=$('#destination-results .destination-section:last-of-type');destinationHotelLimit+=destinationHotelPageSize;
 if(!section||!destinationMatchItems.length){renderDestination();return next;}
 const last=section.lastElementChild,more=last?.matches('[data-action="destination-more-hotels"]')?last:null;
 appendGeneratedRoots(section,destinationHotelEntries(destinationMatchItems,next,destinationHotelLimit),more);rememberUIRoute();return next;
}
function renderDestination(typing=false){
 // lookupDestination already reset the scroll position. Capture the new
 // query before pending results invalidate layout, not after rebuilding them.
 if(typing)rememberUIRoute();
 const queryField=$('#destination-query'),
  scope=$('#destination-scope'),
  countryContext=$('#destination-country-context'),
  selection=$('#destination-selection'),
  results=$('#destination-results'),
  clearQuery=$('[data-action="clear-destination-query"]'),
  summary=$('#destination-summary');
 const waiting=homeDestinationWaitingForCatalogue();
 queryField.disabled=waiting;
 scope.hidden=waiting;
 if(waiting){
  destinationMatchItems=[];
  clearQuery.hidden=true;
  countryContext.replaceChildren();
  selection.hidden=true;
  results.innerHTML=catalogError
   ? `<div class="destination-empty"><p>${esc(catalogError)}</p><button type="button" class="secondary" data-action="retry-countries">Повторить загрузку направлений</button></div>`
   : '<p role="status">Загружаем направления…</p>';
  summary.textContent=catalogDeparture;
  $('.destination-apply-context').textContent='';
  $('[data-action="apply-destination"]').disabled=true;
  rememberUIRoute();
  return;
 }
 const root=selection.contains(document.activeElement)?selection:countryContext.contains(document.activeElement)?countryContext:results,focus=focusReference(document.activeElement,root);
 destinationMatchItems=[];
 const d=destinationChoice,q=normalizeSearch(queryField.value),ids=destinationIds(d);
 queryField.setAttribute('aria-busy',String(destinationLookup.status==='loading'));
 clearQuery.hidden=!q;
 countryContext.innerHTML=`<div class="destination-current-country"><strong>${q.length>=2?'Отели: ':''}${esc(countryNames[d.country]||'Направление')}</strong><button class="text-button" data-action="destination-countries" aria-expanded="${destinationCountryList}">Изменить</button></div>`;
 // Typing changes the query, not the selected places. Catalogue updates,
 // retries and completed lookups still refresh every label and action.
 if(!typing){
  scope.textContent='Отели — '+(countryNames[d.country]||'в выбранной стране')+' · страны и курорты можно выбрать по названию';
  selection.hidden=!ids.length&&!d.resorts.length;
  const focused=selection.contains(document.activeElement)?document.activeElement:null;destinationSelectionExpanded=selection.open;selection.querySelector('summary').textContent='Выбрано: '+(ids.length?hotelCountText(ids.length):d.resorts.length+' '+(d.resorts.length===1?'курорт':d.resorts.length<5?'курорта':'курортов'));
  selection.querySelector('.destination-selected-resorts').innerHTML=`${ids.length?ids.map(id=>{const name=destinationHotel(id)?.name;return `<button data-action="destination-remove" data-id="${id}" aria-label="${esc(name?'Убрать отель '+name:'Убрать выбранный отель')}"><span>${esc(name||'Выбранный отель')}</span>${icon('x')}</button>`;}).join(''):d.resorts.map(r=>`<button data-action="destination-remove" data-value="${esc(r)}" aria-label="Убрать курорт ${esc(r)}"><span>${esc(r)}</span>${icon('x')}</button>`).join('')}`;selection.querySelector('.picker-caption').textContent=ids.length?'Любой из выбранных отелей':'Любой из выбранных курортов';
  if(focused&&!focused.isConnected)(focused.dataset.id?selection.querySelector('[data-id="'+focused.dataset.id+'"]'):selection.querySelector('[data-value="'+CSS.escape(focused.dataset.value||'')+'"]'))?.focus({preventScroll:true});
 }
 let html='';const countryRows=Object.entries(countryNames).filter(([k,n])=>destinationCountryList||q&&normalizeSearch(n).includes(q)).sort((a,b)=>destinationOrder(a[1],b[1]));
 if(countryRows.length)html+=`<section class="destination-section"><h3>Страны</h3>${countryRows.map(([k,n])=>`<button class="destination-row" data-action="destination-country" data-value="${k}"><span><strong>${esc(n)}</strong><small>Страна${k===d.country?' · текущий выбор':''}</small></span><span class="chevron">›</span></button>`).join('')}</section>`;
 if(!q&&!destinationCountryList)html+=`<button class="destination-row" data-action="destination-all" aria-pressed="${!ids.length&&!d.resorts.length}"><span><strong>Вся страна</strong><small>Все курорты и отели ${esc(countryNames[d.country])}</small></span><span class="choice-check">${!ids.length&&!d.resorts.length?icon('check'):''}</span></button>`;
 const groups=resortGroups(q,d.country),visible=q||destinationResortsExpanded?groups:groups.filter((g,i)=>i<destinationResortPreviewLimit||[g.parent,...g.children].some(r=>d.resorts.includes(r.name)));
 if(visible.length&&!destinationCountryList)html+=`<section class="destination-section"><h3>Курорты${q?'':' · '+esc(countryNames[d.country])}</h3>${visible.map(({parent,children})=>`${resortChoiceHTML(parent,d.country,d.resorts,q?'Курорт · '+countryNames[parent.country]:'')}${children.filter(r=>q||d.resorts.includes(r.name)).map(r=>resortChoiceHTML(r,d.country,d.resorts,'Курорт · '+countryNames[r.country])).join('')}`).join('')}${!q&&groups.length>destinationResortPreviewLimit?`<button class="secondary destination-list-toggle" data-action="toggle-destination-resorts" aria-expanded="${destinationResortsExpanded}">${destinationResortsExpanded?'Свернуть список':'Все курорты ('+groups.length+')'}</button>`:''}</section>`;
 const currentRows=destinationLookup.status==='complete'&&destinationLookup.query===q&&destinationLookup.country===d.country?destinationLookup.rows.filter(h=>String(h.country)===String(d.country)):[];
 const words=normalizeHotelQuery(q).split(' ').filter(Boolean),matches=destinationMatchItems=q.length>=2&&!destinationCountryList?rankDestinationHotels([...new Map([...hotels,...destinationHotels.values()].filter(h=>String(h.country)===String(d.country)&&matchesHotelQuery(h,q)).concat(currentRows).map(h=>[h.id,h])).values()],words):[];
 if(matches.length)html+='<section id="destination-hotel-results" class="destination-section"></section>';
 if(!q&&!destinationCountryList)html+='<p class="picker-caption">Для отеля введите название выше</p>';
 if(catalogReady&&data.live&&!destinationCountryList&&!Array.isArray(data.catalog.regions[d.country])){
  html+=resortLoads.get(d.country)==='error'?'<div class="destination-empty" role="status"><p>Не удалось загрузить курорты.</p><button type="button" class="secondary" data-action="retry-resorts">Повторить загрузку курортов</button></div>':'<p role="status">Загружаем курорты…</p>';
 }
 if(destinationLookup.status==='loading'&&!destinationCountryList)html+=`<p role="status">Ищем отели · ${esc(countryNames[d.country]||'выбранная страна')}…</p>`;
 if(destinationLookup.status==='error')html+='<div class="destination-empty" role="status"><p>Не удалось загрузить отели. Запрос и выбранное направление сохранены.</p><button class="secondary" data-action="retry-destination">Повторить</button></div>';
 results.innerHTML=html||'<div class="destination-empty" role="status"><h3>Совпадений нет</h3><p>Проверьте название или сократите запрос. Выбранное направление сохранено.</p><button class="text-button" data-action="clear-destination-query">Очистить запрос</button></div>';
 if(matches.length)paintGeneratedRoots($('#destination-hotel-results'),[{id:'destination-hotels-heading',markup:`<h3 id="destination-hotels-heading">Отели · ${matches.length} в списке</h3>`},...destinationHotelEntries(matches)],false);
 restoreFocus(focus,null,root);
 if(typing)return;
 summary.textContent=ids.length>1?`${countryNames[d.country]} · ${hotelCountText(ids.length)}`:destinationLabel(d,true);$('.destination-apply-context').textContent=ids.length?'Любой из выбранных отелей':d.resorts.length?'Любой из выбранных курортов':'Все курорты и отели страны';const apply=$('[data-action="apply-destination"]');apply.textContent=ids.length===1?'Выбрать отель':ids.length?'Выбрать отели ('+ids.length+')':d.resorts.length?'Выбрать курорты':'Выбрать страну';apply.disabled=!catalogReady||!countryNames[d.country];rememberUIRoute();
}
function updateNav(){
 $('#favorites-results').hidden=!optionalShortlistEnabled||!state.favorites.length;$('#favorites-results-count').textContent=state.favorites.length;
 $('#selected-tour-nav').hidden=true;$$('.selected-tour-shortcut').forEach(b=>b.hidden=true);$('.mobile-bottom>[data-action="top"]').hidden=false;
 const saved=$('#favorites-nav');saved.hidden=!optionalShortlistEnabled;
 if(!optionalShortlistEnabled)return;
 saved.innerHTML=`${icon('heart')}<span class="nav-label">Избранное</span>${state.favorites.length?`<span class="saved-dot">${state.favorites.length}</span>`:''}`;saved.setAttribute('aria-label',`Избранное: ${state.favorites.length}`);

}
let filterDraft=null,emptySuggestions=[],drawerSuggestions=[],filterBudgetEdit=null;
const appliedFilterModel=()=>({filters:state.filters,onlyFavorites:state.onlyFavorites,selectedDate:state.selectedDate});
const editingFilterModel=()=>filterDraft||appliedFilterModel();
function matchingHotelPlan(model){
 const s=model.search||state.search,f=model.filters||state.filters;
 const selected=Object.hasOwn(model,'selectedDate')?model.selectedDate:state.selectedDate,day=model.day||(!model.ignoreDate&&selected);
 const fits=hotelOfferPredicate(s,f,day||s.from,day||s.to),onlyFavorites=model.onlyFavorites??state.onlyFavorites;
 const matches=model.acceptPrice?offer=>fits(offer)&&model.acceptPrice(offer.total,offer):fits;
 return h=>hotelMatch(h,f,s,onlyFavorites)&&(h.offers||[]).find(matches)!==undefined;
}
const countMatchingHotels=model=>{const matches=matchingHotelPlan(model);return hotels.reduce((count,h)=>count+Number(matches(h)),0);};
function countMatchingHotelGroups(models){const plans=models.map(matchingHotelPlan);return hotels.reduce((counts,h)=>{for(let i=0;i<plans.length;i++)counts[i]+=Number(plans[i](h));return counts;},models.map(()=>0));}
// Facet counts are per hotel, so stop after each requested identity is found.
// Keep the inventory local to this pass: later responses and edits recalculate it.
function facetCountPlan(model,group,values,selectedInventory=null,dynamic=false){
 const supported=['meals','operators','flight','resorts','stars','amenities'].includes(group),hotelFacet=['resorts','stars','amenities'].includes(group),counts=new Map(values.map(value=>[value,0]));
 if(!counts.size&&!(dynamic&&hotelFacet))return counts;
 if(!supported)return new Map(values.map(value=>[value,countMatchingHotels({...model,filters:{...model.filters,[group]:[value]}})]));
 const selectedValues=model.filters[group]||[],filters={...model.filters,[group]:[]},s=model.search||state.search,wanted=new Map(),selectedKeys=new Set();
 if(selectedInventory)selectedInventory.count=0;
 const selectedDate=Object.hasOwn(model,'selectedDate')?model.selectedDate:state.selectedDate;
 const from=model.day||(selectedDate&&!model.ignoreDate?selectedDate:s.from),to=model.day||(selectedDate&&!model.ignoreDate?selectedDate:s.to);
 if(!hotelFacet){
  for(const value of counts.keys()){
   const key=group==='meals'&&data.live?mealNames[value]:value;if(group==='meals'&&data.live&&!Number.isSafeInteger(key))continue;
   if(!wanted.has(key))wanted.set(key,[]);wanted.get(key).push(value);
  }
  for(const value of selectedValues){const key=group==='meals'&&data.live?mealNames[value]:value;if(group!=='meals'||!data.live||Number.isSafeInteger(key))selectedKeys.add(key);}
  if(!wanted.size)return counts;
 }
 const matches=!hotelFacet||group==='amenities'?hotelOfferPredicate(s,filters,from,to):null;
 const visit=(h,sharedHotelMatch)=>{
  if(!h)return;
  if(hotelFacet){
   if(group==='amenities'){
    if(!hotelMatch(h,filters,s,model.onlyFavorites??state.onlyFavorites)||(h.offers||[]).find(matches)===undefined)return;
   }else if(!(sharedHotelMatch??(hotelOffers(h,{...model,filters,firstOnly:true}).length>0)))return;
   let facts;if(group==='resorts')facts=hotelPlaces(h);else if(group==='stars')facts=[h.stars];else{facts=new Set();(h.amenities||[]).forEach(value=>facts.add(value.key));}
   const selectedMatch=group==='amenities'?selectedValues.every(value=>facts.has(value)):!selectedValues.length||selectedValues.some(value=>facts.includes(value));
   if(selectedInventory&&selectedMatch)selectedInventory.count++;
   if(group==='amenities'&&!selectedMatch)return;
   for(const value of new Set(facts))if(counts.has(value))counts.set(value,counts.get(value)+1);
   return;
  }
  if(!hotelMatch(h,filters,s,model.onlyFavorites??state.onlyFavorites))return;
  const remaining=new Set(wanted.keys());let selectedMatch=false;
  for(const o of h.offers||[]){
   const key=group==='meals'?(data.live?o.mealPlanId:o.meal):group==='operators'?o.operator:o.flight;
   const pendingCount=remaining.has(key),pendingSelection=selectedInventory&&!selectedMatch&&(!selectedValues.length||selectedKeys.has(key));
   if(!pendingCount&&!pendingSelection)continue;
   if(!matches(o))continue;
   if(pendingSelection){selectedMatch=true;selectedInventory.count++;}
   if(!pendingCount)continue;
   for(const value of wanted.get(key))counts.set(value,counts.get(value)+1);
   remaining.delete(key);if(!remaining.size&&(!selectedInventory||selectedMatch))break;
  }
 };
 const add=value=>{if(dynamic&&hotelFacet&&!counts.has(value))counts.set(value,0);};
 return {counts,visit,add};
}
function countFacetOptions(model,group,values,selectedInventory=null){
 const plan=facetCountPlan(model,group,values,selectedInventory);if(plan instanceof Map)return plan;
 for(const h of hotels)plan.visit(h);
 return plan.counts;
}
function countFacetOptionGroups(model,groups,selectedInventory=null,discover=null){
 const counts=new Map(),plans=[],plansByGroup=new Map();let selected=false;
 for(const [group,values] of groups){
  const selection=selectedInventory&&!selected?selectedInventory:null,plan=facetCountPlan(model,group,values,selection,!!discover);
  if(plan instanceof Map){counts.set(group,plan);continue;}
  if(selection)selected=true;counts.set(group,plan.counts);plans.push(plan);plansByGroup.set(group,plan);
 }
 const stars=plansByGroup.get('stars'),resorts=plansByGroup.get('resorts');
 // Excluding either empty selection yields the same offer predicate for this pass.
 const sharedHotelOptions=stars&&resorts&&!model.filters.stars.length&&!model.filters.resorts.length?{...model,firstOnly:true}:null;
 for(const h of hotels){
  discover?.(h,(group,value)=>plansByGroup.get(group)?.add(value));
  const sharedHotelMatch=sharedHotelOptions&&h?hotelOffers(h,sharedHotelOptions).length>0:undefined;
  for(const plan of plans)plan.visit(h,plan===stars||plan===resorts?sharedHotelMatch:undefined);
 }
 return counts;
}
const hotelCountText=n=>`${n} ${n%10===1&&n%100!==11?'отель':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'отеля':'отелей'}`;
function restoreAmenityLabels(value,keys){
 if(!value)return new Map();
 let labels;
 try{labels=JSON.parse(value);}catch{return new Map();}
 return new Map(keys.flatMap(key=>{
  const label=typeof labels?.[key]==='string'?labels[key].trim():'';
  return label&&label.length<=160?[[key,label]]:[];
 }));
}
function amenityLabel(key){return amenityNames.get(key)?.label||linkedAmenityLabels.get(key)||'';}
function filterChipData(model=appliedFilterModel()){
 const f=model.filters,chips=[];
 if(f.amenities?.length)rememberMissingAmenityNames(f.amenities);
 for(const key of f.amenities||[])chips.push({key:'amenities',value:key,label:amenityLabel(key)||'Удобство отеля'});
 if(model.selectedDate)chips.push({key:'date',value:'',label:`Вылет ${dateText(model.selectedDate)}`});
 if(model.onlyFavorites)chips.push({key:'favorites',value:'',label:'Только избранное'});
 for(const id of destinationIds(f))chips.push({key:'hotelIds',value:id,label:destinationHotel(id)?.name||'Выбранный отель'});
 if(f.q)chips.push({key:'q',value:'',label:`Отель: ${f.q}`});
 for(const key of ['stars','meals','resorts','operators','flight'])f[key].forEach(value=>chips.push({key,value,label:key==='stars'?(value===0?'Без категории':value+' ★'):key==='flight'?(value==='charter'?'Чартер':'Регулярный рейс'):key==='meals'?mealFilterLabel(value):value}));
 for(const [key,label] of [['beach','Первая линия'],['rating','Рейтинг 4,5+'],['family','Детский клуб'],['spa','Спа-центр']])if(f[key])chips.push({key,value:'',label});
 if(f.min>0||f.max!==null)chips.push({key:'price',value:'',label:budgetLabel(f)});
 return chips;
}
function rememberMissingAmenityNames(keys){
 const missing=new Set(keys.filter(key=>!amenityNames.get(key)?.label));
 if(!missing.size)return;
 // Shared links restore the keys before the filter panel has inventoried the hotels.
 for(const hotel of hotels){
  if(hotel.country!==state.search.country)continue;
  for(const fact of hotel.amenities||[]){
   if(fact?.filterable===true&&fact.label&&missing.delete(fact.key))amenityNames.set(fact.key,fact);
  }
  if(!missing.size)return;
 }
}
function removeModelFilter(model,key,value){const f=model.filters;if(key==='hotelId'||key==='hotelIds')setDestinationIds(f,destinationIds(f).filter(id=>String(id)!==String(value)));else if(key==='date')model.selectedDate=null;else if(key==='favorites')model.onlyFavorites=false;else if(key==='price'){f.min=0;f.max=null}else if(Array.isArray(f[key]))f[key]=f[key].filter(x=>String(x)!==String(value));else f[key]=key==='q'?'':key==='hotelId'?0:false;}
function minimumHotelOfferTotal(model,hotelMinimums=null,budgetPreview=null){
 const filters={...model.filters,max:null};
 if(budgetPreview){
  const max=model.filters.max;
  let minimum=null,minimumNeedsInfantPrice=false;
  // Keep the first in-budget match per hotel. If none fits, this pass has
  // already seen every higher-priced offer that meets the other conditions.
  budgetPreview.count=countMatchingHotels({...model,filters,acceptPrice(total,offer){
   const needsInfantPrice=budgetPreview.needsInfantPrice?.(offer)===true;
   if(total<=max){
    budgetPreview.infantPriceUnconfirmed||=needsInfantPrice;
    return true;
   }
   if(minimum===null||total<minimum){
    minimum=total;
    minimumNeedsInfantPrice=needsInfantPrice;
   }else if(total===minimum)minimumNeedsInfantPrice&&=needsInfantPrice;
   return false;
  }});
  if(budgetPreview.count)return null;
  budgetPreview.infantPriceUnconfirmed=minimumNeedsInfantPrice;
  return minimum;
 }
 const options={...model,filters,minimumOnly:'raw'},offers=[];
 for(let index=0,length=hotels.length;index<length;index++){if(!(index in hotels))continue;const offer=hotelOffers(hotels[index],options);if(offer)offers.push(offer);}
 if(!offers.length)return null;
 let minimum=Infinity;
 for(const offer of offers){
  const total=offer.total;minimum=Math.min(minimum,total);hotelMinimums?.push(total);
 }
 return minimum;
}
function recoverySuggestions(model){
 const f=model.filters,candidates=[];
 const count=(specs)=>{if(!specs.length)return false;const models=specs.map(spec=>{const next=structuredClone(model);spec.change(next);return next;}),counts=countMatchingHotelGroups(models);for(let i=0;i<specs.length&&candidates.length<3;i++)if(counts[i]){const {key,title,description}=specs[i];candidates.push({key,title,description,count:counts[i],model:models[i]});}return candidates.length===3;};
 if(f.max!==null){
  const hotelMinimums=[],minimum=minimumHotelOfferTotal(model,hotelMinimums);
  if(minimum!==null&&minimum>f.max){
   const ceiling=Math.ceil(minimum/1000)*1000;
   // A hotel qualifies under the new ceiling exactly when its cheapest matching offer does.
   const available=hotelMinimums.reduce((total,price)=>total+Number(price<=ceiling),0);
   if(available){
    const next=structuredClone(model);next.filters.max=ceiling;
    candidates.push({key:'budget',title:`Бюджет до ${money(ceiling)}`,description:undefined,count:available,model:next});
   }
  }
 }
 const first=[];
 if(f.min>0)first.push({key:'minimum',title:`Убрать бюджет «от ${money(f.min)}»`,change:m=>m.filters.min=0});
 if(f.q)first.push({key:'q',title:'Убрать поиск по названию',change:m=>m.filters.q=''});
 if(count(first))return candidates;
 const batch=[];
 for(const [key,title] of [['meals','Любое питание'],['stars','Любая категория отеля'],['flight','Любой тип перелёта'],['operators','Любой туроператор'],['beach','Без условия «Первая линия»'],['rating','Без ограничения по рейтингу'],['family','Без условия «Детский клуб»'],['spa','Без условия «Спа-центр»'],['resorts','Все курорты направления'],['hotelIds','Другие отели в направлении']])if(key==='hotelIds'?destinationIds(f).length:Array.isArray(f[key])?f[key].length:f[key]){batch.push({key,title,change:m=>key==='hotelIds'?setDestinationIds(m.filters,[]):m.filters[key]=Array.isArray(f[key])?[]:false});if(batch.length===3){if(count(batch.splice(0)))return candidates;}}
 if(count(batch.splice(0)))return candidates;
 for(const key of f.amenities||[]){batch.push({key:'amenity:'+key,title:`Без условия «${amenityNames.get(key)?.label||'Удобство отеля'}»`,change:m=>m.filters.amenities=m.filters.amenities.filter(x=>x!==key)});if(batch.length===3){if(count(batch.splice(0)))return candidates;}}
 if(count(batch.splice(0)))return candidates;
 if(model.onlyFavorites)batch.push({key:'favorites',title:'Показать и несохранённые отели',change:m=>m.onlyFavorites=false});
 if(model.selectedDate)batch.push({key:'date',title:`Все даты: ${rangeText(state.search.from,state.search.to)}`,description:'В пределах выбранного диапазона вылета',change:m=>m.selectedDate=null});
 if(count(batch))return candidates;
 if(!candidates.length)count([{key:'reset',title:'Сбросить все фильтры',description:'Город, страна, диапазон дат и туристы сохранятся',change:m=>{m.filters=defaultFilters();m.onlyFavorites=false;m.selectedDate=null}}]);
 return candidates;
}
function recoveryHTML(choices,source){
 if(!choices.length)return '';
 const buttons=choices.map((c,i)=>{
  const detail=c.description?`<small>${esc(c.description)}</small>`:'';
  return `<button class="recovery-choice" data-action="recover-filters" data-source="${source}" data-recovery-key="${c.key}" data-value="${i}"><span><strong>${esc(c.title)}</strong>${detail}</span><span class="recovery-count">${hotelCountText(c.count)} ${icon('arrow')}</span></button>`;
 });
 return `<div class="recovery-options">${buttons.join('')}</div>`;
}
function recoveryIntro(choices){
 return choices.some(choice=>!choice.description)?'<p>Измените одно условие. Остальные сохранятся.</p>':'';
}
function syncFilterResetState(model=editingFilterModel()){
 const active=filterChipData(model).length>0||!!currentFilterBudgetEdit(model.filters)&&!readBudgetFields($('#min-price'),$('#max-price')).valid;
 $$('#filter-panel [data-action="reset"]').forEach(button=>{button.disabled=!active;button.setAttribute('aria-label',active?'Сбросить выбранные фильтры':'Сбросить — фильтры не выбраны');});
}
function searchDeliveryIncomplete(response){
 if(response.pending||response.phase!=='complete'||response.coverageGap||response.databaseError||response.hotelProfiles)return true;
 return Object.keys({...response.sources,...response.providers}).some(key=>{
  const source=response.sources?.[key],status=response.providers?.[key]||source?.status;
  return !['complete','ready','skipped'].includes(status);
 });
}
// A confirmed catalogue omission does not prevent local refinement of
// the visible hotels. Failed, pending and partial deliveries still own retry.
function onlyProfileOmissions(response){
 if(response.hotelProfiles!=='unavailable'||response.exactRefresh||response.retryRead||
    !Number.isSafeInteger(response.excludedOfferCount)||response.excludedOfferCount<1)return false;
 return !searchDeliveryIncomplete({...response,hotelProfiles:undefined});
}
function canRefineAvailableHotels(response){
 return onlyProfileOmissions(response)&&hotels.some(h=>h.offers?.length);
}
// The normal status notice disappears at zero matches, and the mobile
// drawer owns a separate draft. Keep a single catalogue check in reach
// when the traveller is looking for a hotel by name or resort.
function nameSearchRecovery(model,response){
 if(!model.filters.q?.trim())return null;
 const count=response.excludedOfferCount,check=profileCheckControl(response,count);
 if(!check)return null;
 const text=check.feedback||'В общей выдаче '+offerCountText(count)+' без данных '+(count===1?'об отеле.':'об отелях.');
 return {text,button:check.button};
}
function emptyCalendarContext(){
 if(data.scenario!=='live'||!data.observationScopeSupported(state.search,state.filters))return '';
 const from=state.selectedDate||state.search.from,to=state.selectedDate||state.search.to;
 const point=resultCalendar.observations.filter(p=>p.date>=from&&p.date<=to&&Number.isFinite(p.price)&&p.price>0).reduce((minimum,p)=>!minimum||p.price<minimum.price?p:minimum,null);
 if(!point)return '';
 const observed=/^\d{4}-\d{2}-\d{2}/.test(point.observedAt||'')?' · найдена '+dateText(point.observedAt.slice(0,10)):'';
 return `<strong>В календаре — от ${money(point.price)}${esc(observed)}</strong><p>Это ранее сохранённая цена. Предложений по ней в текущем поиске нет.</p>`;
}
function refreshEmptyCalendarContext(){const node=$('[data-empty-calendar]');if(!node)return;const html=emptyCalendarContext();node.hidden=!html;if(node.innerHTML!==html)node.innerHTML=html;}
function emptyResultsHTML(){
 if(!state.hasSearched){
  if(!urlStateHydrated&&!catalogError)return emptyInitialForm?'':`<div class="empty pristine-empty" role="status">${icon('search')}<h3>Готовим поиск…</h3><p>Загружаем направления и сохранённые параметры поездки.</p></div>`;
  const d=currentDraftDestination();
  if(!data.preview&&destinationIds(d).some(id=>!destinationHotel(id)?.legacyIds.length))return `<div class="empty pristine-empty" role="status">${icon('info')}<h3>${hotelRestorePending?'Восстанавливаем выбранные отели…':'Не удалось восстановить выбранные отели'}</h3><p>Параметры поездки сохранены.${hotelRestorePending?'':' Повторите загрузку или выберите отель заново.'}</p>${hotelRestorePending?'':`<div class="empty-actions"><button class="secondary" data-action="retry-hotel-restore">Повторить загрузку отелей</button><button class="text-button" data-action="destination">Выбрать другой отель</button></div>`}</div>`;
  return '';
 }
 const model=appliedFilterModel(),chips=filterChipData(model),response=responseFor(state.search);
 if(resultDeliveryState(response,true).failed){emptySuggestions=[];return '';}
 if(response.hotelProfiles==='loading'){
  emptySuggestions=[];
  return `<div class="empty recovery-empty" role="status">${icon('search')}<h3>Загружаем данные отелей</h3><p>Туры уже найдены. Карточки появятся после загрузки данных.</p><p class="empty-preserved">Даты, туристы и фильтры сохранены.</p></div>`;
 }
 if(chips.length&&canRefineAvailableHotels(response)){
  emptySuggestions=recoverySuggestions(model);
  const check=nameSearchRecovery(model,response);
  const intro=check?`<div class="name-search-recovery"><span>${check.text}</span>${check.button}</div>`
   :(emptySuggestions.length?recoveryIntro(emptySuggestions):'<p>Попробуйте убрать одно из выбранных условий.</p>');
  return `<div class="empty recovery-empty" role="status">${icon('search')}<h3>Среди доступных туров нет совпадений</h3>${intro}${recoveryHTML(emptySuggestions,'results')}<p class="empty-preserved">Даты и состав туристов сохранятся. Новый поиск не нужен.</p><div class="empty-actions"><button class="secondary" data-action="reset">Сбросить фильтры</button><button class="text-button" data-action="edit-search">Изменить поиск</button></div></div>`;
 }
 // If no card is available the compact notice is hidden. Reuse its
 // catalogue-only action here, after the available-hotel filter recovery.
 const check=onlyProfileOmissions(response)&&profileCheckControl(response,response.excludedOfferCount);
 if(check){
  emptySuggestions=[];
  const one=response.excludedOfferCount===1;
  const title=one?'Карточка отеля пока недоступна':'Карточки отелей пока недоступны';
  const tally=(chips.length?'До применения фильтров':'В поиске')+' — '+offerCountText(response.excludedOfferCount)+'.';
  const action=check.button||(!response.canContinue?'<button class="secondary" data-action="retry-search">Повторить поиск</button>':'');
  const message=response.profileCheck==='unchanged'?'Проверили ещё раз. Можно изменить условия или вернуться позже.':check.feedback||'Даты, туристы и фильтры сохранены.';
  return `<div class="empty recovery-empty" role="status">${icon('info')}<h3>${title}</h3><p>${tally} ${message}</p>${action}</div>`;
 }
 if(searchDeliveryIncomplete(response)){emptySuggestions=[];return `<div class="empty recovery-empty" role="status">${icon('search')}<h3>${response.pending?'Подбираем туры по вашим условиям':response.hotelProfiles==='unavailable'?'Данные части отелей недоступны':'Поиск пока не завершён'}</h3><p>${response.pending?'Предложения появятся здесь по мере загрузки.':response.hotelProfiles==='unavailable'?'Часть найденных туров пока нельзя показать.':'Отсутствие результатов пока не означает, что подходящих туров нет.'}</p><p class="empty-preserved">Даты, туристы и фильтры сохранены.</p>${response.pending?'':response.canContinue?`<button class="secondary" data-action="continue-search">${response.retryRead?'Проверить результат':'Продолжить поиск'}</button>`:'<button class="secondary" data-action="retry-search">Повторить поиск</button>'}</div>`;}
 const ids=destinationIds(model.filters);
 const minimumAge=ids.length===1?blockingHotelAge(destinationHotel(ids[0]),state.search.ages):0;
 if(minimumAge){
  emptySuggestions=[];
  return `<div class="empty recovery-empty hotel-age-recovery">${icon('search')}<h3>Этот отель принимает гостей с&nbsp;${childAgeText(minimumAge).replace(' ','&nbsp;')}</h3><p>Выберите другой отель для вашей семьи. Даты, питание и бюджет сохранятся.</p><div class="empty-actions"><button class="primary" data-action="replace-age-restricted-hotel">Выбрать другой отель</button><button class="text-button" data-action="edit-search">Изменить поиск</button></div></div>`;
 }
 emptySuggestions=recoverySuggestions(model);
 const intro=emptySuggestions.length?recoveryIntro(emptySuggestions):'<p>Попробуйте другие даты или направление.</p>';
 const calendarContext=emptyCalendarContext();
 return `<div class="empty recovery-empty">${icon('search')}<h3>Подходящих предложений пока нет</h3>${intro}<div class="empty-calendar-context" data-empty-calendar ${calendarContext?'':'hidden'}>${calendarContext}</div>${recoveryHTML(emptySuggestions,'results')}<p class="empty-preserved">${emptySuggestions.length?'Количество отелей рассчитано по уже загруженным предложениям.':'По текущему запросу нет доступных предложений среди загруженных данных.'}</p><div class="empty-actions"><button class="primary" data-action="calendar">Выбрать другие даты</button>${chips.length?'<button class="secondary" data-action="reset">Сбросить фильтры</button>':''}<button class="text-button" data-action="edit-search">Изменить поиск</button></div></div>`;}
function updateDrawerPreview(knownCount){
 if(!filterDraft)return;
 const count=knownCount??countMatchingHotels(filterDraft),chips=filterChipData(filterDraft),pristine=!state.hasSearched&&!state.onlyFavorites,response=responseFor(state.search);
 const refine=!pristine&&!count&&chips.length>0&&canRefineAvailableHotels(response);
 const incomplete=!pristine&&!refine&&searchDeliveryIncomplete(response);
 syncFilterResetState(filterDraft);
 $('#filter-preview-count').textContent=pristine?'Условия для следующего поиска':count?`${hotelCountText(count)} по выбранным условиям`:refine?'Среди доступных туров нет совпадений':'По выбранным условиям туров нет';
 $('#drawer-context').textContent=`${esc(countryNames[state.search.country]||'')} · ${departureScopeText()} · ${durationText()} · ${guestsText()}`;
 paintGeneratedRoots($('#drawer-selected'),chips.map(c=>({id:'',markup:`<button class="active-filter" data-action="remove-draft-filter" data-key="${c.key}" data-value="${esc(c.value)}" aria-label="Убрать: ${esc(c.label)}">${esc(c.label)}${icon('x')}</button>`})));
 drawerSuggestions=count||pristine||incomplete?[]:recoverySuggestions(filterDraft);
 const visibleSuggestions=drawerSuggestions.slice(0,2);
 const check=refine&&!searchEditSession?nameSearchRecovery(filterDraft,response):'';
 const recoveryBlocks=[check?`<p role="status">${check.text}</p>`:recoveryIntro(visibleSuggestions),recoveryHTML(visibleSuggestions,'drawer')];
 paintGeneratedRoots($('#drawer-recovery'),recoveryBlocks.filter(Boolean).map(markup=>({id:'',markup})));
 if(incomplete){$('#filter-preview-count').textContent=count?`${hotelCountText(count)} среди полученных предложений`:response.hotelProfiles==='loading'?'Загружаем данные отелей':'Результат поиска пока не подтверждён';$('#drawer-recovery').innerHTML=count?'':`<p>${response.pending?'Поиск ещё идёт. Условия можно сохранить и дождаться предложений.':response.hotelProfiles==='loading'?'Условия можно сохранить и дождаться предложений.':'Получены не все предложения. Условия можно сохранить без изменений.'}</p>`;}
 const canRecover=!count&&drawerSuggestions.length>0,button=$('#apply-filters');button.dataset.action=canRecover?'review-filter-recovery':'apply-filters';button.textContent=canRecover?'Как вернуть отели':pristine||!count?'Сохранить условия':`Показать отели (${count})`;button.setAttribute('aria-describedby','filter-preview-count');
 showFilterBudgetValidity(readBudgetFields($('#min-price'),$('#max-price')));
 button.removeAttribute('aria-busy');
 if(check&&!button.disabled){
  const checking=response.profileCheck==='loading';
  button.dataset.action=check.button?'recheck-hotels':'edit-hotel-query';
  button.textContent=checking?'Проверяем данные…':check.button?'Проверить данные':'Изменить название';
  if(checking){button.disabled=true;button.setAttribute('aria-busy','true');}
 }
 if(searchEditSession){
  $('#filter-preview-count').textContent='Условия для нового поиска';
  $('#drawer-context').textContent=`${destinationLabel(currentDraftDestination())} · ${rangeText(draft.from,draft.to)} · ${durationText(draft)} · ${guestsText(draft)}`;
  drawerSuggestions=[];$('#drawer-recovery').innerHTML='';button.dataset.action='apply-filters';
  if(!button.disabled)button.textContent='Сохранить условия';
 }
}
function revealFilteredResults(){
 if(innerWidth<=1100||!state.hasSearched||searchEditSession||filterDraft)return;
 const results=$('#results');
 if(results.getBoundingClientRect().top<0)results.scrollIntoView({behavior:scrollBehavior(),block:'start'});
}
function filterEdited(rebuild=false){if(homeFormOnly){syncFilters();return}if(filterDraft){updateDrawerPreview(rebuild?renderFilters():updateFacetCounts());rememberUIRoute();settleFilterRoots($('#filters'));return}if(rebuild)syncFilters({reuseFilteredCards:true});else{renderResults({keepFilters:true,reuseFilteredCards:true});updateSearchUI()}settleFilterRoots($('#filters'));revealFilteredResults();}
function compareMealLabels(a,b){
 const order=['Всё включено','Ультра всё включено','Завтраки','Полупансион','Полный пансион','Без питания'],rank=label=>order.includes(label)?order.indexOf(label):100;
 return rank(a)-rank(b)||a.localeCompare(b,'ru');
}
const {facetQueries,expandedFilterSections,syncFilterSections,setFilterSectionOpen,applyFacetSearch,updateFacetCounts,settleFilterRoots,renderFilterNavigation,jumpToFilterSection,renderFilters}=homeFormOnly?{}:window.AnyTourFilterPanelV1.create({
 $,$$,esc,icon,state,data,compareMealLabels,mealFilterLabel,editingFilterModel,currentFilterBudgetEdit,readBudgetFields,budgetLabel,normalizeSearch,hotelCountText,countMatchingHotels,countFacetOptions,countFacetOptionGroups,amenityNames,searchKey,budgetScale,mealNames,ratingValue,hotelPlaces,operators,operatorLabel,syncFilterResetState,showFilterBudgetValidity,
 getHotels:()=>hotels,getFilterDraft:()=>filterDraft,getViewportWidth:()=>innerWidth
});


// Source HTML stays inert. Parsing through a detached template decodes named,
// decimal and hexadecimal entities without executing encoded supplier markup.
function hotelContentText(value){
 if(typeof value!=='string'&&typeof value!=='number')return '';
 const template=document.createElement('template');template.innerHTML=String(value);
 template.content.querySelectorAll('script,style,iframe,object,embed,svg,math,template').forEach(node=>node.remove());
 template.content.querySelectorAll('br').forEach(node=>node.replaceWith('\n'));
 template.content.querySelectorAll('p,div,li,ul,ol,tr,h1,h2,h3,h4,section').forEach(node=>node.append('\n'));
 return (template.content.textContent||'').replace(/[\u200B\uFEFF]/g,'').split('\n').map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean).join('\n');
}
const plainHotelText=value=>hotelContentText(value).replace(/\s+/g,' ').trim();


function hotelHighlights(h){
 const priority=[3,1,5,8,2],facts=[...(h.amenities||[])].sort((a,b)=>priority.indexOf(a.groupId)-priority.indexOf(b.groupId));
 if(facts.length)return [...new Set(facts.map(a=>a.label))].slice(0,4).join(' · ');
 const place=plainHotelText(h.raw?.description||h.raw?.place);return place.length>160?place.slice(0,157).replace(/\s+\S*$/,'')+'…':place;
}


function budgetScale(f){
 let high=Math.max(1000,f.min,f.max??0);
 for(const h of hotels)for(const o of h.offers||[])if(Number.isFinite(o.total)&&o.total>high)high=o.total;
 return Math.ceil(high/1000)*1000;
}
function syncBudgetControls(f){
 filterBudgetEdit=null;
 $('#min-price').value=f.min||'';$('#max-price').value=f.max??'';
 const range=$('#price-range'),high=budgetScale(f);range.min=f.min;range.max=high;range.value=f.max??high;
 range.setAttribute('aria-valuetext',budgetLabel(f));
 showFilterBudgetValidity(readBudgetFields($('#min-price'),$('#max-price')));
}
function currentFilterBudgetEdit(f){return filterBudgetEdit?.filters===f&&filterBudgetEdit.scope===searchKey(state.search)&&filterBudgetEdit.appliedMin===f.min&&filterBudgetEdit.appliedMax===f.max?filterBudgetEdit:null;}
function showFilterBudgetValidity(budget){
 const error=$('#filter-budget-error');if(!error)return;
 $('#min-price').setAttribute('aria-invalid',String(budget.invalidMin));$('#max-price').setAttribute('aria-invalid',String(budget.invalidMax));
 error.hidden=budget.valid;error.textContent=budgetErrorText(budget);$('#price-range').disabled=!budget.valid;
 if(!budget.valid)setFilterSectionOpen(error.closest('.filter-group'),true);
 if(filterDraft){const button=$('#apply-filters');button.disabled=!budget.valid;if(!budget.valid){button.textContent='Исправьте бюджет';button.setAttribute('aria-describedby','filter-budget-error');$('#filter-preview-count').textContent='Бюджет пока не применён';$('#drawer-recovery').innerHTML='';drawerSuggestions=[];}}
}
function editFilterBudget(){
 const low=$('#min-price'),high=$('#max-price'),f=editingFilterModel().filters,budget=readBudgetFields(low,high);
 const changed=budget.valid&&(f.min!==budget.min||f.max!==budget.max);
 if(budget.valid){f.min=budget.min;f.max=budget.max;const range=$('#price-range');range.min=f.min;range.max=budgetScale(f);range.value=f.max??range.max;range.setAttribute('aria-valuetext',budgetLabel(f));}
 filterBudgetEdit={filters:f,scope:searchKey(state.search),appliedMin:f.min,appliedMax:f.max,minText:low.value,maxText:high.value};
 if(changed)filterEdited();else if(filterDraft)updateDrawerPreview();
 showFilterBudgetValidity(budget);syncFilterSections();syncFilterResetState();if(filterDraft)rememberUIRoute();return budget;
}


function resultCalendarDays(s){const days=[];for(let day=s.from;day<=s.to;day=addDays(day,1))days.push(day);return days;}
function resultCalendarSnapshot(request,snapshot){
 request.hotels=snapshot.hotels;request.observations=snapshot.observations;
 const days=resultCalendarDays(request.search),options={search:request.search,filters:request.filters};
 request.remotePrices=calendarMinimums(days,{...options,calendarHotels:snapshot.hotels},[]);
 request.observationPrices=calendarMinimums(days,{...options,calendarHotels:[]},snapshot.observations);
}
function loadResultCalendar(){
 if(!catalogReady||!state.hasSearched)return;
 const key=JSON.stringify([state.search,state.filters]);if(resultCalendar.key===key)return;
 const s=structuredClone(state.search),filters=structuredClone(state.filters);
 resultCalendar.controller?.abort();const request={key,search:s,filters,hotels:[],observations:[],basePrices:[],remotePrices:[],observationPrices:[],phase:'loading',controller:new AbortController()};resultCalendar=request;
 // Each update includes earlier rows. Only the latest snapshot can paint
 // this frame, and the final reply supersedes any queued progress.
 let pending;
 const show=snapshot=>{
  if(resultCalendar!==request)return;
  if(!pending)requestAnimationFrame(()=>{
   const latest=pending;pending=null;
   if(resultCalendar!==request||request.phase!=='loading'||request.controller.signal.aborted)return;
   resultCalendarSnapshot(request,latest);renderCalendarStrip(renderedResultItems,true);
  });
  pending=snapshot;
 };
 const read=()=>data.calendarPrices(s,s.from,s.to,request.controller.signal,filters,show);
 const prices=needsResortCatalog({country:s.country,resorts:filters.resorts})?loadResorts(s.country).then(()=>resultCalendar===request?read():null):read();
 prices.then(snapshot=>{
  if(resultCalendar!==request)return;resultCalendarSnapshot(request,snapshot);request.phase=snapshot.partial?'partial':'complete';renderCalendarStrip(renderedResultItems,true);
 }).catch(error=>{if(resultCalendar!==request||error.name==='AbortError')return;request.phase='error';renderCalendarStrip(renderedResultItems,true);});
}
function resultCalendarModel(){
 const s=state.search,days=[];for(let day=s.from;day<=s.to;day=addDays(day,1))days.push(day);
 const prices=Array.isArray(resultCalendar.basePrices)?resultCalendarPrices(days):calendarMinimums(days,{calendarHotels:[...hotels,...resultCalendar.hotels]},resultCalendar.observations),known=prices.filter(p=>p!==null),min=Math.min(...known),max=Math.max(...known);
 const priceSources=data.scenario==='live'&&Array.isArray(resultCalendar.basePrices)?prices.map((price,index)=>{
  if(!Number.isFinite(price))return '';
  return price===resultCalendar.basePrices?.[index]&&!resultCalendar.savedDays?.has(days[index])?'results':'saved';
 }):[];
 const minimumSource=priceSources[prices.indexOf(min)]||'';
 const hasResultPrices=priceSources.includes('results'),hasSavedPrices=priceSources.includes('saved');
 const source=resultCalendar.phase==='loading'?'Открываем сохранённые цены…':resultCalendar.phase==='error'?'База цен временно недоступна · показаны найденные предложения':resultCalendar.phase==='partial'?'Часть базы цен временно недоступна · показаны доступные цены и найденные предложения':!hasResultPrices?calendarSourceLabel():hasSavedPrices?'Выдача и сохранённые цены · уточняются':'Цены из выдачи · уточняются';
 const scope=calendarScope({search:s,filters:state.filters});
 return {s,days,prices,min,max,source,scope,minimumSource,priceSources};
}
function prepareResultCalendarBase(items=null){
 const days=resultCalendarDays(state.search),savedDays=new Set();
 resultCalendar.savedDays=savedDays;
 // The strip spans every departure and ignores favorites. Reuse visible offers only at that same scope.
 if(!items||state.selectedDate||state.onlyFavorites){
  resultCalendar.basePrices=calendarMinimums(days,{calendarHotels:hotels,savedDays},[]);return;
 }
 const minimums=new Map();
 for(const {offers} of items)for(const offer of offers)addCalendarOfferMinimum(minimums,offer.day,offer.total,savedDays,offer.cached);
 resultCalendar.basePrices=days.map(day=>positivePriceMinimum2(minimums.get(day),null));
}
function resultCalendarPrices(days){
 return days.map((_,index)=>positivePriceMinimum3(resultCalendar.basePrices[index],resultCalendar.remotePrices[index],resultCalendar.observationPrices[index]));
}
function calendarPriceUnits(search,includeParty=false,fullPrice=false){
 const infant=search.ages.some(age=>age===0||age===1);
 if(fullPrice)return infant?'Доплата за младенца уточняется':'За всех туристов';
 if(infant)return 'От, тыс. ₽ · доплата за младенца уточняется';
 return includeParty?`От, тыс. ₽ · весь тур за ${partyLabel(search)}`:'От, тыс. ₽ · весь тур';
}
let calendarStripEntryCache=new Map();
function calendarStripEntries({days,prices,min,priceSources=[]}){
 const next=new Map();
 const entries=days.map((day,index)=>{
  const price=prices[index],selected=state.selectedDate===day,best=price!==null&&price===min,saved=priceSources[index]==='saved';
  const previous=calendarStripEntryCache.get(day),fullPrice=saved&&days.length===1;
  let row=previous;
  if(!previous||!Object.is(previous.price,price)||previous.selected!==selected||previous.best!==best||previous.saved!==saved||previous.fullPrice!==fullPrice){
   const dateLabel=previous?.dateLabel??dateLong(day);
   row={day,price,selected,best,saved,fullPrice,dateLabel,markup:`<button class="date-price ${saved?'calendar-saved-price':best?'best':''} ${selected?'selected':''}" data-action="select-date" data-date="${day}" aria-pressed="${selected}" aria-label="Вылет ${dateLabel}${price!==null?', от '+money(price)+(saved?', сохранённая цена, уточняется':''):', цена не сохранена; дату можно выбрать'}${selected?', выбрано; нажмите ещё раз, чтобы вернуть все даты':''}"><span class="date">${fullPrice?dateText(day):Number(day.slice(-2))}</span><strong>${price===null?'—':fullPrice?'Ранее от '+money(price):shortAmount(price,true)}</strong></button>`};
  }
  next.set(day,row);
  return row;
 });
 calendarStripEntryCache=next;
 return entries;
}
function calendarStripHTML(model){return calendarStripEntries(model).map(entry=>entry.markup).join('');}
function paintCalendarStrip(strip,entries){paintGeneratedRoots(strip,entries,true,'day');}
let resultCalendarExpanded=false;
let expandedResultCalendarDay='';
let compactResultCalendarSummary=null;
let deferredCalendarStrip=null;
let resultCalendarMobile;
function isResultCalendarMobile(){
 return resultCalendarMobile??=(innerWidth<=760);
}
function isResultCalendarCollapsed(){
 const {from,to}=state.search;
 return isResultCalendarMobile()?!resultCalendarExpanded:from===to&&expandedResultCalendarDay!==from;
}
function syncSingleDayCalendarSummary(button,day,expanded){
 if(!button.querySelector('.result-calendar-single-summary')){
  button.insertAdjacentHTML('beforeend','<span class="result-calendar-single-summary"><strong>Даты и цены</strong><span id="result-calendar-compact-note"></span></span><span class="result-calendar-single-price"><span id="result-calendar-compact-day"></span><strong id="result-calendar-compact-price"></strong></span><span class="result-calendar-single-action"><span id="result-calendar-compact-action"></span><span aria-hidden="true">⌄</span></span>');
 }
 const summary=compactResultCalendarSummary?.day===day?compactResultCalendarSummary:null;
 $('#result-calendar-compact-note').textContent=summary?.note||'';
 $('#result-calendar-compact-day').textContent=dateText(day);
 $('#result-calendar-compact-price').textContent=summary?.price?(summary.saved?'Ранее от ':'от ')+money(summary.price):summary?.missing||'Цена уточняется';
 $('#price-calendar').classList.toggle('no-minimum',!summary?.price);
 $('#result-calendar-compact-action').textContent=expanded?'Свернуть':'Календарь';
}
function toggleResultCalendarDisclosure(){
 const {from,to}=state.search;
 if(isResultCalendarMobile())resultCalendarExpanded=!resultCalendarExpanded;
 else if(from===to)expandedResultCalendarDay=expandedResultCalendarDay===from?'':from;
 syncResultCalendarDisclosure();
}
function syncResultCalendarDisclosure(){
 const s=state.search,mobile=isResultCalendarMobile(),singleDay=!mobile&&s.from===s.to;
 if(s.from!==s.to)expandedResultCalendarDay='';
 const expanded=!isResultCalendarCollapsed(),button=$('.result-calendar-disclosure');
 button.hidden=!mobile&&!singleDay;button.setAttribute('aria-expanded',String(expanded));button.setAttribute('aria-label',(expanded?'Свернуть':'Развернуть')+' даты и цены');
 button.setAttribute('aria-describedby',singleDay?'result-calendar-compact-note result-calendar-compact-day result-calendar-compact-price':'result-calendar-range');
 $('#calendar-preview').hidden=!expanded;$('#price-calendar .result-date-heading').hidden=!expanded;
 const calendar=$('#price-calendar');
 calendar.classList.toggle('calendar-expanded',expanded);
 calendar.classList.toggle('calendar-single-day',singleDay);
 if(singleDay)syncSingleDayCalendarSummary(button,s.from,expanded);
 const from=state.selectedDate||s.from,to=state.selectedDate||s.to;
 // A range minimum may belong to another day. Only quote a single, matching departure.
 const summary=mobile&&!expanded&&s.from===s.to&&compactResultCalendarSummary?.day===s.from?compactResultCalendarSummary:null;
 const detail=summary?.price&&summary.source
  ?(summary.saved?'ранее от ':'от ')+money(summary.price).replace(/ /g,'\u00a0')+summary.supplement
  :summary?.missing?.toLowerCase();
 $('#result-calendar-range').textContent=departureRangeText(from,to)+(from.slice(0,4)===to.slice(0,4)?' · '+from.slice(0,4):'')+
  (detail?' · '+detail:'');
 if(expanded&&deferredCalendarStrip){
  paintCalendarStrip($('#price-strip'),calendarStripEntries(deferredCalendarStrip));
  deferredCalendarStrip=null;
 }
}
function renderCalendarStrip(items=null,reuseBase=false){
 loadResultCalendar();
 // Date selection only narrows the cards. The strip keeps the full search range.
 if(items&&(!reuseBase||!resultCalendar.basePrices.length))prepareResultCalendarBase(items);
 const model=resultCalendarModel(),{s,source,scope}=model;
 const singleSaved=s.from===s.to&&model.minimumSource==='saved',units=calendarPriceUnits(s,false,singleSaved);
 const first=model.prices[0],price=Number.isFinite(first)&&first>0?first:null;
 const missing=s.from===s.to&&data.scenario==='live'&&!price
  ?resultCalendar.phase==='loading'||searchResponse.pending?'Цена уточняется'
   :resultCalendar.phase==='complete'&&scope.filters.length?'Нет цены по фильтрам':'Цена неизвестна'
  :'';
 const caption=missing&&resultCalendar.phase==='complete'?missing:source==='Демонстрационная цена'?'Демо-цены':source;
 compactResultCalendarSummary=s.from===s.to?{
  day:s.from,price,saved:singleSaved,source:model.minimumSource,missing,
  supplement:price&&s.ages.some(age=>age===0||age===1)?' · доплата за младенца уточняется':'',
  note:missing?(resultCalendar.phase==='error'||resultCalendar.phase==='partial'?source:''):[caption,singleSaved?'':units.split(' · ')[1]].filter(Boolean).join(' · ')
 }:null;
 $('#calendar-units').textContent=units;
 const monthName=day=>formatDate(calendarMonthFormatter,dateObj(day)),fromYear=s.from.slice(0,4),toYear=s.to.slice(0,4);
 const monthRange=s.from.slice(0,7)===s.to.slice(0,7)?`${monthName(s.from)} ${fromYear}`:fromYear===toYear?`${monthName(s.from)} — ${monthName(s.to)} ${toYear}`:`${monthName(s.from)} ${fromYear} — ${monthName(s.to)} ${toYear}`;
 $('#calendar-month-label').textContent=monthRange.charAt(0).toLocaleUpperCase('ru-RU')+monthRange.slice(1);
 $('#calendar-caption').textContent=caption;$('#calendar-caption').title=`${scope.destination} · ${guestsText(s)} · ${durationText(s)}${scope.filters.length?' · с выбранными фильтрами':''}`;
 const strip=$('#price-strip');strip.setAttribute('aria-busy',String(resultCalendar.phase==='loading'));
 if(isResultCalendarCollapsed())deferredCalendarStrip=model;
 else{
  paintCalendarStrip(strip,calendarStripEntries(model));
  deferredCalendarStrip=null;
 }
 const minimumDay=model.days[model.prices.indexOf(model.min)];
 const minimumLabel=model.minimumSource==='saved'?'Сохранённый минимум':model.minimumSource==='results'?'Минимум по выдаче':'Минимум';
 $('#calendar-minimum-legend').textContent=Number.isFinite(model.min)?`${minimumLabel}: ${dateText(minimumDay)} · ${money(model.min)}`:'';
 $('#calendar-minimum-legend').hidden=singleSaved||!Number.isFinite(model.min);
 $('#price-calendar').classList.toggle('saved-minimum',model.minimumSource==='saved');
 const selected=$('#calendar-selected-date'),day=state.selectedDate,index=model.days.indexOf(day);
 const saved=model.priceSources?.[index]==='saved',amount=model.prices[index];
 // Preserve navigation when that exact saved option is present. Calendar-only observations have no tour to open.
 const match=day&&Number.isFinite(amount)&&items?.find(({offers})=>offers[0].day===day&&offers[0].total===amount&&
  (data.scenario!=='live'||!!offers[0].cached===saved))?.offers[0];
 selected.parentElement.hidden=!day;
 if(day){
  $('#calendar-minimum-legend').hidden=true;
  const label=saved?(match?'Посмотреть вариант':'Ранее от '+money(amount)):match?'Показать тур за '+money(amount):Number.isFinite(amount)?'От '+money(amount):'';
  if(match){
   const action=selected.querySelector('button')||document.createElement('button');
   action.type='button';action.className='text-button calendar-offer';action.dataset.action='calendar-offer';
   action.dataset.key=match.key;action.dataset.cardEntry='true';
   action.textContent=label;
   if(!action.isConnected)selected.replaceChildren(action);
  }else selected.textContent=label;
 }else selected.textContent='';
 $('#clear-date').hidden=!state.selectedDate;
 syncResultCalendarDisclosure();
 refreshEmptyCalendarContext();
}
const mobileDetailFilterKeys=new Set(['amenities','favorites','hotelId','hotelIds','q','resorts','operators','flight','spa']);
function syncResultSortControls(){
 $('#sort').value=state.sort;$('#mobile-sort').value=state.sort;
 const sortLabel=state.sort==='price'?'Дешевле':state.sort==='rating'?'Рейтинг':'Сортировка';
 $('#mobile-sort-label').textContent=sortLabel;$('.mobile-sort').classList.toggle('active',state.sort!=='recommended');
}
function renderActive(ratingCounts){const f=state.filters,chips=filterChipData(),activeFilters=$('#active-filters');
 activeFilters.classList.toggle('has-amenity-labels', (f.amenities||[]).some(key=>amenityLabel(key)));
 syncResultSortControls();
 const entries=chips.map(c=>({id:'',markup:`<button class="active-filter${c.key==='hotelIds'?' hotel-filter':''}" data-action="remove-filter" data-key="${c.key}" data-value="${esc(c.value)}" aria-label="Убрать: ${esc(c.label)}"${c.key==='hotelIds'?` title="${esc(c.label)}"`:''}>${c.key==='hotelIds'?`<span class="active-filter-label">${esc(c.label)}</span>`:esc(c.label)}${icon('x')}</button>`}));
 paintGeneratedRoots(activeFilters,entries);
 for(const key of ['beach','rating','family']){$('#'+key+'-chip').classList.toggle('active',f[key]);$('#'+key+'-chip').setAttribute('aria-pressed',f[key])}
 const ratingTotal=ratingCounts.total,ratingCount=ratingCounts.rating,ratingChip=$('#rating-chip');
 ratingChip.hidden=!f.rating&&(ratingCount===0||ratingCount===ratingTotal);
 $('#rating-chip-count').textContent=ratingChip.hidden?'':`· ${ratingCount}`;
 ratingChip.setAttribute('aria-label',`${f.rating?'Убрать фильтр':'Показать'}: рейтинг от 4,5 — ${hotelCountText(ratingCount)}`);
 const n=filterCount();$('#mobile-count').textContent=n?`(${n})`:'';$('#drawer-filter-count').textContent=n?`(${n})`:'';return ratingCounts;
}
function hotelHighlightsHTML(h){
 const priority=[3,1,5,8,2],groups=[],maximumHighlights=3;
 for(const fact of h.amenities||[]){
  const {label}=fact;
  if(!label)continue;
  const rank=priority.indexOf(fact.groupId);
  const group=groups[rank<0?priority.length:rank]??=new Set();
  if(group.size<maximumHighlights)group.add(label);
 }
 if(groups.length){
  const labels=new Set();
  // The first three unique labels in each group suffice for the first three overall.
  for(const group of groups){
   for(const label of group||[])labels.add(label);
   if(labels.size>=maximumHighlights)break;
  }
  return `<ul class="hotel-highlight-list" aria-label="Удобства отеля">${[...labels].slice(0,maximumHighlights).map(label=>`<li>${esc(label)}</li>`).join('')}</ul>`;
 }
 const place=plainHotelText(h.raw?.description||h.raw?.place);
 // Some profiles contain only a room count and literal check-in/out fields.
 // Recognise the complete block only. Do not truncate meaningful seconds or prose.
 const stay=/^Количество номеров:\s*([1-9]\d{0,4})\s+Заселение после\s+((?:[01]\d|2[0-3]):[0-5]\d)(?::00)?\s+Выезд до\s+((?:[01]\d|2[0-3]):[0-5]\d)(?::00)?$/i.exec(place.replace(/\s+/g,' '));
 if(stay){
  const n=Number(stay[1]),unit=n%10===1&&n%100!==11?'номер':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'номера':'номеров';
  return `<ul class="hotel-highlight-list" aria-label="Об отеле"><li>${n} ${unit}</li><li>Заезд после ${stay[2]}</li><li>Выезд до ${stay[3]}</li></ul>`;
 }
 const capturedFacts=place.split(' · ').map(label=>label.trim()).filter(Boolean);
 if(capturedFacts.length>1&&capturedFacts.every(label=>label.length<=56))return `<ul class="hotel-highlight-list" aria-label="Особенности отеля">${[...new Set(capturedFacts)].slice(0,3).map(label=>`<li>${esc(label)}</li>`).join('')}</ul>`;
 if(!place)return '';
 // Never cut a deposit or renovation warning mid-sentence. Keep the
 // remainder available in-place without opening another search or dialog.
 if(place.length<=220)return `<span>${esc(place)}</span>`;
 const stops=[...place.slice(0,221).matchAll(/[.!?](?=\s+[А-ЯЁA-Z])/gu)];
 const end=(stops.at(-1)?.index??-1)+1;
 const lead=end?place.slice(0,end):'';
 return `<details class="hotel-description"><summary>${lead?esc(lead)+' ':''}<span class="more">${lead?'Читать дальше':'Описание отеля'}</span><span class="less">Свернуть</span></summary><span>${esc(place.slice(end).trim())}</span></details>`;
}
function cardOpensRooms(offer){
 return ['tourvisor','anex'].includes(offer?.provider)||offer?.provider==='fixture'&&offer.raw?.previewRooms===true;
}
function hotelMatchFactsHTML(h,f){
 if(!f||(!f.amenities?.length&&!f.family&&!f.beach&&!f.spa))return '';
 const maximumFacts=3,facts=new Set();
 if(f.amenities?.length){
  for(const key of f.amenities){
   const fact=h.amenities?.find(a=>a.key===key&&a.filterable&&a.label);
   if(fact)facts.add(fact.label);
   if(facts.size===maximumFacts)break;
  }
 }
 if(f.family&&h.family===true)facts.add('Детский клуб');
 if(f.beach&&Number.isFinite(h.beach)&&h.beach>0&&h.beach<=150)facts.add(h.beach+' м до пляжа');
 if(f.spa&&h.spa===true)facts.add('Спа-центр');
 if(!facts.size)return '';
 return `<div class="hotel-facts hotel-match-facts"><div class="hotel-match-line"><strong>По вашим условиям</strong><ul aria-label="Совпадения с фильтрами">${[...facts].slice(0,maximumFacts).map(fact=>`<li>${esc(fact)}</li>`).join('')}</ul></div></div>`;
}
// A direct provider's selectionEnabled=false protects the listing. Only its
// retained, matching quote can supply a price for the selected tour.
function retainedSelectionPrice(listing){
 const o=selectedOffer;
 if(listing&&o?.provider==='tourvisor'&&listing.key===o.key&&listing.raw===o.raw&&o.tour){
  const receipt=tourvisorContactExpiry(o);
  if(receipt?.expired&&sameSelectedTourConditions(listing,o)&&(o.quoteListingTotal||o.total)===listing.total&&searchKey(o.search||{})===searchKey(state.search))return receipt;
  return null;
 }
 if(!listing||!o||!['anex','andromeda'].includes(o.provider)||o.cached||listing.cached||!o.raw||
  listing.key!==o.key||listing.raw!==o.raw||listing.provider!==o.provider||!sameSelectedTourConditions(listing,o)||
  (o.quoteListingTotal||o.total)!==listing.total||!matchesResultSearch(o)||
  o.loading||o.flightsLoading||o.pricePending||o.priceAcceptancePending||o.quoteError||o.flightsError)return null;
 const view=retainedProviderView(o),result=view?.result;
 // An open editor may still hold a verified pair. Match the exact choice below.
 if(!result||view.pending||view.error||view.sealed||view.offer?.total!==listing.total||
  !sameSelectedTourConditions(view.offer,o))return null;
 if(view.type==='anex-additional'&&o.provider==='anex'){
  const estimate=anexApplicationReceipt(o,result,selectedTourHotel(o));
  return estimate?{total:estimate.price,note:'Расчётная цена · итог уточняется'}:null;
 }
 const {expiresAt}=result,total=Number(result.finalPrice?.amount);
 if(result.state!=='quote_verified'||result.finalPriceVerified!==true||result.finalPrice?.currency!=='RUB'||
  !Number.isFinite(total)||total<=0||!Number.isSafeInteger(expiresAt)||expiresAt<=0)return null;
 const expired=view.priceExpired===true||expiresAt*1000<=Date.now();
 let hasFlights=false;
 if(o.provider==='anex'){
  if(view.type!=='anex-quote'||o.raw.anexKind!=='concrete'||o.raw.anexSessionCurrent!==true||
   !view.choice||result.choice?.choiceRef!==view.choice||result.choice.legs?.length!==2)return null;
  if(!expired&&result.repricing?.enabled===true&&!data.anexPackagePrices?.(o)?.some(row=>row.choiceRef===view.choice&&
   row.finalPrice?.amount===result.finalPrice.amount&&row.finalPrice.currency==='RUB'&&row.expiresAt===expiresAt))return null;
  hasFlights=true;
 }else{
  if(!['andromeda-verified','andromeda-flights'].includes(view.type))return null;
  if(!expired&&!andromedaApplicationReceipt(o,result,selectedTourHotel(o)))return null;
  hasFlights=['0','1'].every(direction=>result.flights?.some(leg=>leg.direction===direction));
 }
 if(expired)return {expired:true,total:listing.total,note:'Срок подтверждения цены истёк'};
 return {total,expiresAt,hasFlights,note:'Подтверждённая цена'};
}
// A prepared contact has a server deadline for this quote and exact flight
// choice. It does not expire the hotel, another pair or a new search.
const tourvisorContactDeadlines=new WeakMap();
function tourvisorContactExpiry(o,deadline){
 if(o?.provider!=='tourvisor'||!o.tour||o.quoteError||o.pricePending)return null;
 let choices=tourvisorContactDeadlines.get(o.tour);
 if(!choices&&!Number.isSafeInteger(deadline))return null;
 if(!choices){choices=new Map();tourvisorContactDeadlines.set(o.tour,choices);}
 const pair=flightPairFor(o);
 if(Number.isSafeInteger(deadline))choices.set(pair,Math.min(choices.get(pair)??deadline,deadline));
 const expiresAt=choices.get(pair);
 if(expiresAt===undefined)return null;
 return expiresAt*1000>Date.now()?{expiresAt}:{expired:true,note:'Срок проверки цены истёк'};
}
function matchesResultSearch(o){
 const current=searchKey(state.search),scope=searchKey(o.search||{});
 if(!o.expandedFrom)return scope===current;
 if(o.expandedFrom!==current||o.provider!=='anex'||o.raw?.anexKind!=='concrete'||!o.raw.anexSessionCurrent)return false;
 return scope===searchKey({...state.search,from:o.day,to:o.day,minNights:o.nights,maxNights:o.nights});
}
// An unsuccessful check is a navigation result, never a price receipt.
// Keep it on this exact offer even when another offer becomes the selection.
function unconfirmedAnexQuote(o){
 if(o?.provider!=='anex'||o.cached||o.onlineCheckUnavailable||o.raw?.anexKind!=='concrete'||o.raw.anexSessionCurrent!==true)return '';
 const view=retainedProviderView(o);
 // A failed single-pair calculation can retain a read-only route, never a price.
 const closedPair=view?.result?.state==='quote_choices'&&view.result.choices?.length===1&&
  (view.sealed||view.result.repricing?.enabled!==true);
 if(view?.type!=='anex-quote'||!view.error||view.pending||view.priceExpired||
  ((view.sealed||view.result)&&!closedPair)||
  view.offer.total!==o.total||!sameSelectedTourConditions(view.offer,o)||!matchesResultSearch(view.offer))return '';
 return 'ANEX не подтвердил цену'+(unknownInfantCharge(o)?' · доплата за младенца уточняется':'');
}
// Keep an unsuccessful flight check with its exact search row. A replacement
// listing, even with the same hotel or key, needs its own independent result.
function unconfirmedOfferQuote(o){
 if(o?.provider!=='tourvisor')return unconfirmedAnexQuote(o);
 if(!o.raw||o.cached||o.onlineCheckUnavailable)return '';
 const view=retainedProviderView(o),failed=view?.offer;
 if(view?.type!=='tourvisor-selection'||!failed?.flightCheckFailed||!failed.quoteErrorTerminal||
    failed.raw!==o.raw||failed.key!==o.key||failed.provider!==o.provider||
    (failed.quoteListingTotal||failed.total)!==o.total||!sameSelectedTourConditions(o,failed)||!matchesResultSearch(failed))return '';
 return 'Рейсы не подтверждены';
}
function tourvisorFlightUncertain(o,pair){
 if(o.provider!=='tourvisor')return false;
 const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
 for(const segments of [pair.forward,pair.backward]){
  if(!Array.isArray(segments)||!segments.length)return true;
  for(const segment of segments){
   const number=String(segment?.number||'').replace(/\s/g,''),from=segment?.departure?.time,to=segment?.arrival?.time;
   // Tourvisor can suffix the arrival clock with +1. Accept it only
   // when both of the supplier's calendar dates corroborate that offset.
   const overnight=/^(?:[01]\d|2[0-3]):[0-5]\d ?\+1$/.test(to)&&window.AnyTourFlightDisplayV1.nextDayArrival(segment);
   if(!/\d/.test(number)||!time.test(from)||(!time.test(to)&&!overnight))return true;
   if(/000$/.test(number)&&from==='00:00'&&to.startsWith('00:00'))return true;
  }
 }
 return false;
}
function canExplainFlightPrice(o,pair){
 if(!pair||tourvisorFlightUncertain(o,pair))return false;
 // The picker compares the actual routes, numbers and baggage visible to the traveller.
 return window.AnyTourFlightPickerUIV1?.priceDifferenceAvailable?.(o,pair)??(o.variants?.length===1);
}
function flightSelectionHeading(o,pair){
 return !pair?'Перелёт':tourvisorFlightUncertain(o,pair)?'Перелёт уточняется':'Перелёт выбран';
}
function cardFlightStatus(o,price){
 const unknown='Перелёт уточняется';
 if(price?.expired)return unknown;
 if(['anex','andromeda'].includes(o.provider))return price?.hasFlights?'Рейсы в расчёте':unknown;
 if(o.cached||o.raw?.selectionEnabled===false||o.loading||o.flightsLoading||o.pricePending||o.priceAcceptancePending||o.quoteError||o.flightsError)return unknown;
 const pair=flightPairFor(o);
 if(!pair)return o.savedFlightText==='Рейс уточнит менеджер'?o.savedFlightText:unknown;
 if(tourvisorFlightUncertain(o,pair))return unknown;
 if(!pair.forward?.length||!pair.backward?.length||[o.tour,pair].some(item=>item?.expiresAt>0&&item.expiresAt*1000<=Date.now()))return unknown;
 return o.automaticFlightChoice?'Рейсы в расчёте':'Рейсы выбраны';
}
function unconfirmedCardHTML(h,o,note,visible,minimum){
 // The minimum already has its price and itinerary directly below this notice.
 const details=minimum?'':`<p>${esc(roomLabel(o))} · ${esc(displayMealLabel(o))}</p>
   <p class="card-selection-trip">${departureRangeText(o.day,o.returnDay)} · ${nightsText(o.nights)} · ${esc(partyLabel(o))}${operatorLabel(o.operator)?' · '+esc(o.operator):''}</p>
   ${visible?'':'<small class="card-selection-filter-note">Не входит в текущие фильтры</small>'}`;
 return `<section class="current-card-selection" aria-label="Результат проверки тура" data-selected-key="${esc(o.key)}" data-unconfirmed${minimum?' data-unconfirmed-minimum':''}>
  <div class="card-selection-copy"><strong>${icon('info')}${esc(note)}</strong>${details}</div>
  ${minimum?'':`<div class="card-selection-price"><span>Цена из поиска</span><strong>${money(o.total)}</strong></div>`}
  <button class="secondary" data-action="offer" data-card-selection="true" data-key="${esc(o.key)}" aria-label="Подробнее о проверке: ${esc(h.name)}, ${esc(roomLabel(o))}, ${esc(displayMealLabel(o))}, ${dateText(o.day)}, ${money(o.total)}">Подробнее ${icon('arrow')}</button>
 </section>`;
}
function currentCardSelectionHTML(h,offers){
 if(!selectedOffer||selectedOffer.onlineCheckUnavailable)return '';
 const key=selectedOffer.key,listing=h.offers.find(row=>row.key===key);
 const current=listing&&listing.raw===selectedOffer?.raw&&sameSelectedTourConditions(listing,selectedOffer)&&matchesResultSearch(selectedOffer)&&(selectedOffer.quoteListingTotal||listing.total)===listing.total?selectedOffer:null;
 const currentVisible=current&&offers.some(row=>row.key===current.key),currentNeedsCheck=current&&(['anex','andromeda'].includes(current.provider)||current.loading||current.flightsLoading||current.pricePending||current.quoteError||needsRefresh(current));
 const unconfirmed=current&&unconfirmedOfferQuote(listing);
 if(unconfirmed)return unconfirmedCardHTML(h,listing,unconfirmed,currentVisible,offers[0]?.key===key);
 const price=current&&retainedSelectionPrice(listing);
 const first=offers[0],sharedDates=current&&first&&current.day===first.day&&current.returnDay===first.returnDay&&current.nights===first.nights;
 return current?`<section class="current-card-selection" aria-label="Ваш выбранный тур" data-selected-key="${esc(current.key)}"${price?.expiresAt?` data-price-expires="${price.expiresAt}"`:''}${sharedDates?' data-shared-dates':''}>
  <div class="card-selection-copy"><strong>${icon('check')} Ваш выбор <span class="card-selection-flight">${cardFlightStatus(current,price)}</span><span class="card-selection-hotel">${esc(h.name)}</span></strong>
   <p>${esc(roomLabel(current))} · ${esc(displayMealLabel(current))}</p>
   <p class="card-selection-trip">${departureRangeText(current.day,current.returnDay)} · ${nightsText(current.nights)} · ${esc(partyLabel(current))}${operatorLabel(current.operator)?' · '+esc(current.operator):''}</p>
   ${currentVisible?'':'<small class="card-selection-filter-note">Не входит в текущие фильтры</small>'}</div>
  <div class="card-selection-price"><span>${currentNeedsCheck&&!price?'Цена из поиска':'За всех туристов'}</span><strong>${price?.expired?'Требует проверки':current.loading||current.pricePending?'Уточняется':money(price?.total??current.total)}</strong><small>${esc(price?.note||selectedPriceStatus(current,true,true))}</small></div>
  <button class="secondary" data-action="offer" data-card-selection="true" data-key="${esc(current.key)}" aria-label="Продолжить выбранный тур: ${esc(h.name)}, ${esc(roomLabel(current))}, ${esc(displayMealLabel(current))}, ${dateText(current.day)}">Продолжить ${icon('arrow')}</button>
 </section>`:'';
}
function cardHTML({hotel:h,offers,rating=ratingValue(h)},priorityPhoto=false){
 const cardEntryLabel=cardOpensRooms(offers[0])?'Номера и цены':'Смотреть тур';
 const o=offers[0],ratingLabel=rating===null?'—':ratingFormatter.format(rating);
 const hotelName=esc(h.name),priceText=money(o.total);
 const departureText=dateText(o.day),returnText=dateText(o.returnDay),stayText=nightsText(o.nights),mealText=esc(displayMealLabel(o));
 const matchFacts=hotelMatchFactsHTML(h,state.filters);
 const unconfirmedInfant=unknownInfantCharge(o)&&!o.cached;
 const currentHTML=currentCardSelectionHTML(h,offers);
 const multiplePhotos=h.photos.length>1,previewPhotos=multiplePhotos?h.photos.slice(0,h.photos.length>4?3:4):[];
 const photoIndex=Math.min(state.photoIndexes[h.id]||0,Math.max(0,h.photos.length-1)),popularityBadge=popularity?.badge(h)||'',shortlistActions=optionalShortlistEnabled?`<button class="favorite-button ${state.favorites.includes(h.id)?'active':''}" data-action="favorite" data-id="${h.id}" aria-pressed="${state.favorites.includes(h.id)}" aria-label="${state.favorites.includes(h.id)?'Убрать из избранного':'В избранное'}: ${hotelName}">${icon('heart')}</button>`:'';return `<article class="hotel-card${h.photos.length?'':' no-hotel-photo'}" id="hotel-${h.id}" data-hotel-id="${h.id}">${currentHTML}
 <div class="hotel-photos ${h.photos.length?'':'photo-unavailable'}"><div class="hotel-image-wrap"><span class="photo-missing-label" role="status">${icon('image')}${h.photos.length?'Фото не загрузилось':'Нет фотографий'}</span><button class="hotel-image-button" data-action="gallery" data-id="${h.id}" ${h.photos.length?'':'disabled'} aria-label="${multiplePhotos?'Открыть фотографии':h.photos.length?'Увеличить фото':'Фото пока недоступны:'} ${hotelName}"><img class="hotel-image"${previewAttribute(photoUrl(h,photoIndex),true)} src="${esc(photoUrl(h,photoIndex))}" alt="Фото отеля ${hotelName}" loading="${priorityPhoto?'eager':'lazy'}"${priorityPhoto?' fetchpriority="high"':''} width="700" height="500"><span class="photo-count"${multiplePhotos?'':' hidden'}>${icon('image')} <span class="photo-index">${h.photos.length?photoIndex+1:0}</span> / ${h.photos.length}</span></button>${shortlistActions}${multiplePhotos?`<button class="card-photo-arrow prev" data-action="card-photo" data-id="${h.id}" data-dir="-1" aria-label="Предыдущее фото ${hotelName}">${icon('back')}</button><button class="card-photo-arrow next" data-action="card-photo" data-id="${h.id}" data-dir="1" aria-label="Следующее фото ${hotelName}">${icon('arrow')}</button>`:''}</div><div class="card-thumbs"${multiplePhotos?'':' hidden'}>${previewPhotos.map((p,i)=>`<button class="card-thumb ${photoIndex===i?'active':''}" data-action="card-photo-index" data-id="${h.id}" data-value="${i}" aria-label="Показать фото ${i+1} отеля ${hotelName}" aria-pressed="${photoIndex===i}">${icon('image')}<img${previewAttribute(p)} src="${esc(p)}" alt="" loading="lazy"${priorityPhoto?' fetchpriority="low"':''} width="150" height="100"></button>`).join('')}${h.photos.length>4?`<button class="card-more-photos" data-action="gallery" data-id="${h.id}" aria-label="Все ${h.photos.length} фотографий отеля ${hotelName}">${icon('image')}<span>Все ${h.photos.length}</span></button>`:''}</div></div>
 <div class="hotel-info-top"><div>${popularityBadge?`<span class="hotel-popularity-badge" title="Входит в TOP500 продаваемых отелей">${esc(popularityBadge)}</span>`:'' }<h3><button data-action="hotel-details" data-id="${h.id}" title="${hotelName}" aria-label="Об отеле: ${hotelName}"><span class="hotel-card-name">${hotelName}</span>${icon('arrow')}</button></h3><div class="hotel-card-meta">${hotelStarsHTML(h)}<div class="hotel-location">${icon('pin')}<span>${esc(h.resort)}, ${esc(countryNames[h.country]||'')}</span></div></div></div>${rating!==null?`<div class="rating-block" aria-label="Оценка гостей ${ratingLabel} из 5"><strong>${ratingLabel}<small>/ 5</small></strong><span>${rating>=4.5?'Отлично':'Оценка гостей'}</span></div>`:''}</div>
 ${matchFacts}<div class="hotel-price ${o.total>=1000000?'price-wide':''}"><div class="starting-price"><span>${unconfirmedInfant?'Цена из поиска за '+guestsText(o):o.cached?'За '+guestsText(o):'За '+guestsText(o)+' · весь тур'}</span>${unconfirmedInfant?'':'<span class="listing-price-label">Цена в поиске</span>'}${offers.some(offer=>offer.total>o.total)?'<small class="starting-from">от</small> ':''}<strong>${priceText}</strong></div><p class="price-trip-summary"><span class="listing-dates"><time datetime="${esc(o.day)}">${departureText}</time> → <time datetime="${esc(o.returnDay)}">${returnText}</time> · ${stayText} · </span>${mealText}</p><span class="fuel-note">${icon('info')} ${unconfirmedInfant?'ANEX пока не подтвердил, входит ли доплата за младенца':cardPriceNote(o)}</span><button class="primary" data-action="offer" data-card-entry="true" data-key="${esc(o.key)}" aria-label="${cardEntryLabel}: ${hotelName}, ${priceText}, ${departureText}, ${stayText}, ${mealText}"><span>${cardEntryLabel}</span></button></div>
 ${offers.length>1?`<div class="hotel-more has-variants"><button class="text-button card-all-offers" data-action="all-offers" data-id="${h.id}" aria-label="Туры списком: ${hotelName}, ${offerCountText(offers.length)}">Туры списком (${offers.length}) ${icon('arrow')}</button></div>`:''}${matchFacts?'':`<div class="hotel-facts">${hotelHighlightsHTML(h)}</div>`}${minimumOfferSummary(o,departureText,returnText,stayText)}</article>`;}


function refreshOpenHotelRooms(){
 if(modalType!=='hotel-details')return;
 hotelDetailsView?.syncPhotos?.(hotels.find(h=>h.id===hotelDetailsView.id));
 const body=$('#modal-body'),nav=body.querySelector('.hotel-section-nav'),id=Number(nav?.dataset.hotelId);if(!id)return;
 const focused=document.activeElement,focus=focusReference(focused,body),scroll=body.scrollTop;
 const openRooms=[...body.querySelectorAll('.room-overview[open],article.hotel-room-card')].map(room=>room.dataset.room);
 const expandedMore=[...body.querySelectorAll('.hotel-room-more[open]')].map(more=>more.closest('[data-room]').dataset.room);
 const summaryRoom=focused?.matches('summary')?focused.closest('[data-room]')?.dataset.room:null;
 const summaryMore=focused?.parentElement?.classList.contains('hotel-room-more');
 renderHotelRooms(id,$('#hotel-room-meal')?.value||'',openRooms,null,{expandedMore,preferredOfferKey:focused?.dataset?.key||hotelDetailsView?.entryKey});
 for(const room of body.querySelectorAll('.hotel-room-card[data-room]'))if(expandedMore.includes(room.dataset.room)){const more=room.querySelector('.hotel-room-more');if(more)more.open=true;}
 body.querySelector('.room-offer-choice[aria-current="true"]')?.closest('.hotel-room-more')?.setAttribute('open','');
 if(summaryRoom!==null&&summaryRoom!==undefined){const room=[...body.querySelectorAll('.hotel-room-card[data-room]')].find(room=>room.dataset.room===summaryRoom);room?.querySelector(summaryMore?'.hotel-room-more>summary':':scope>summary')?.focus({preventScroll:true});}
 else if(focus&&document.activeElement!==focus.element)restoreFocus(focus,$('#hotel-room-count'),body);
 body.scrollTop=scroll;
 // The queued section update can resize the scrollport by hiding or showing the footer.
 // Finish the passive refresh before the next input, preserving deliberate entry into a room.
 if(!hotelDetailsView?.roomEntryPending)queueMicrotask(()=>{
  if(body.contains(nav)&&body.scrollTop!==scroll)body.scrollTop=scroll;
 });
}
function syncHotelFlightSelection(row,listing,preserve=false,fresh=false){
 let preview=row.querySelector('.room-flight-preview');
 const o=listing&&hotelOfferCheckActive(listing.key)&&selectedOffer?.raw===listing.raw?selectedOffer:listing;
 if(!listing||listing.onlineCheckUnavailable||['anex','andromeda'].includes(listing.provider)||needsRefresh(listing)||terminalOfferQuote(o)){if(preview){const price=row.querySelector('.hotel-room-price>strong');if(price&&preview.dataset.listingPrice)price.textContent=preview.dataset.listingPrice;preview.remove();}return;}
 if(!preview){preview=document.createElement('div');preview.className='room-flight-preview';preview.dataset.listingPrice=row.querySelector('.hotel-room-price>strong')?.textContent||'';row.append(preview);}
 if(!fresh){const price=row.querySelector('.hotel-room-price>strong');if(price)price.textContent=o.pricePending?'Цена уточняется':money(o.total);}
 if(o.loading||o.flightsLoading){preview.innerHTML=`<p role="status">${o.loading?'Проверяем цену тура…':'Получаем варианты перелёта…'}</p>`;return;}
 if(o.priceAcceptancePending){preview.innerHTML='';return;}
 if(!o.hotelFlightPreview){
  const label=hasSelectedHotelFlights(o)?(o.variants?.length===1?'Посмотреть рейсы':'Изменить рейсы'):'Выбрать рейсы · необязательно';
  preview.innerHTML=`<button type="button" class="text-button" data-action="hotel-flights" data-key="${esc(o.key)}">${label}</button>`;return;
 }
 if(preserve&&preview.querySelector('.hotel-flight-inline'))return;
 const key=o.key,raw=o.raw,run=selectionGeneration;
 const current=()=>preview.isConnected&&hotelOfferCheckActive(key)&&selectedOffer?.raw===raw&&selectionGeneration===run;
 const manager=`<button type="button" class="text-button" data-action="defer-hotel-flight" data-key="${esc(key)}">Оставить выбор рейсов менеджеру</button>`;
 if(o.quoteError||!o.tour){preview.innerHTML=`<p role="status">${esc(o.quoteError||'Сначала проверим цену тура.')}</p>`;return;}
 if(!o.variants?.length){preview.innerHTML=`<p role="status">${esc(o.flightsError||'Варианты рейсов пока не переданы.')}</p><button type="button" class="secondary" data-action="hotel-flights" data-key="${esc(key)}">Повторить загрузку рейсов</button>${manager}`;return;}
 const paint=()=>{if(!current())return;preview.innerHTML=`<section class="tour-section flight-summary"><h3>Перелёт</h3><div class="hotel-flight-inline" data-key="${esc(key)}">${window.AnyTourFlightPickerV18.render(o,o.flightChoiceId,{esc,money,text:data.text,price:data.variantPrice,amount:data.amount,legHTML,fuelText,tourvisorFlightUncertain})}</div>${manager}</section>`;let ui;ui=window.AnyTourFlightPickerV18.bind(preview.querySelector('.hotel-flight-inline'),money,o.flightPickerState?.view,()=>{if(current()&&ui){selectedOffer.flightPickerState={view:ui.snapshot()};rememberUIRoute();}});};
 if(window.AnyTourFlightPickerUIV1){paint();return;}
 preview.innerHTML='<p role="status">Загружаем выбор рейсов…</p>';
 loadFlightPicker().then(paint,()=>{if(current())preview.innerHTML=`<p role="alert">Не удалось открыть выбор рейсов.</p><button type="button" class="secondary" data-action="hotel-flights" data-key="${esc(key)}">Повторить загрузку</button>${manager}`;});
}
function selectHotelFlight(key,id){
 if(!hotelOfferCheckActive(key)||selectedOffer.loading||selectedOffer.flightsLoading||terminalOfferQuote(selectedOffer))return;
 const next=withFlightPair(selectedOffer,id);if(!next)return;
 selectedOffer=next;if(next.provider==='tourvisor')rememberProviderView(next,'tourvisor-selection');syncHotelOfferSelection(next.hotelId,undefined,{preserveFlights:true});rememberUIRoute();
 window.AnyTourPublicAnalyticsV1?.flight(next,flightPairFor(next),Number(next.flightChoiceId));
}
function deferHotelFlight(key){
 if(!hotelOfferCheckActive(key)||selectedOffer.loading||selectedOffer.flightsLoading||selectedOffer.quoteError||terminalOfferQuote(selectedOffer))return;
 const o=selectedOffer,ready=leadReadyOffer({...o,flightChoiceId:null,variants:[]});if(!ready)return;
 selectedOffer={...ready,variants:o.variants||[],hotelFlightPreview:false};if(selectedOffer.provider==='tourvisor')rememberProviderView(selectedOffer,'tourvisor-selection');syncHotelOfferSelection(o.hotelId);rememberUIRoute();
}
function syncHotelOfferSelection(id,inventory=hotelOffers(hotels.find(h=>h.id===id)),{preserveFlights=false,roomPrices,meal=$('#hotel-room-meal')?.value||''}={}){
 const offers=meal?inventory.filter(offer=>offer.meal===meal):inventory;
 let selected=offers.find(o=>hotelOfferDraft?.hotelId===id&&hotelOfferDraft.key===o.key)||null;
 const unconfirmed=unconfirmedOfferQuote(selected);
 let priceStatus=unconfirmed||(selected?cardPriceNote(selected):'');
 if(selected&&selected.raw===selectedOffer?.raw&&searchKey(selectedOffer?.search||{})===searchKey(state.search)&&!selectedOffer?.pricePending&&!['anex','andromeda'].includes(selectedOffer?.provider)&&selectedOffer?.key===selected.key&&sameSelectedTourConditions(selected,selectedOffer)&&(selectedOffer.quoteListingTotal||selectedOffer.total)===selected.total&&!selectedOffer.loading&&!selectedOffer.flightsLoading&&!selectedOffer.quoteError){selected=selectedOffer;priceStatus=selectedPriceStatus(selected);}
 // A fresh list already owns every label, action and listing price. A card
 // entry can add a flight preview to its row without reformatting all rooms.
 const freshUnselected=!!roomPrices&&!selected;
 if(freshUnselected&&hotelDetailsView?.entryKey){
  const entry=offers.find(o=>o.key===hotelDetailsView.entryKey);
  const row=entry&&$$('.room-offer-choice').find(el=>el.dataset.offerKey===entry.key);
  if(row)syncHotelFlightSelection(row,entry,preserveFlights,true);
 }
 if(!freshUnselected)$$('.room-offer-choice').forEach(row=>{
  const active=row.dataset.offerKey===selected?.key,chosen=active&&!unconfirmed;
  row.classList.toggle('selected',chosen);
  if(active)row.setAttribute('aria-current','true');else row.removeAttribute('aria-current');
  const label=row.querySelector('.room-choice-selected'),panel=row.querySelector('.hotel-room-price');
  const button=row.querySelector('[data-action="select-hotel-offer"]');if(!button)return;
  const focused=button.ownerDocument?.activeElement===button;
  if(chosen&&label&&button.parentElement!==label)label.append(button);
  else if(!chosen&&panel&&button.parentElement!==panel)panel.insertBefore(button,panel.querySelector('.room-offer-price-status'));
  if(label)label.hidden=!chosen;if(panel)panel.hidden=chosen;
  if(focused&&button.ownerDocument.activeElement!==button)button.focus({preventScroll:true});
  const details=button.dataset?.unconfirmed==='true',viewOnly=details||button.dataset?.viewOnly==='true';
  const secondary=viewOnly||!!selected&&!unconfirmed;
  button.classList.toggle('primary',!secondary);button.classList.toggle('secondary',secondary);button.setAttribute('aria-pressed',String(active));button.textContent=details?'Подробнее':active?'✓ Ваш выбранный тур':viewOnly?'Условия тура':data.scenario==='snapshot'?'Смотреть тур':'Проверить цену';button.disabled=!!(active&&(selectedOffer?.loading||selectedOffer?.flightsLoading||selectedOffer?.priceAcceptancePending));
  const entry=!selected&&row.dataset.offerKey===hotelDetailsView?.entryKey?offers.find(o=>o.key===row.dataset.offerKey):null;
  syncHotelFlightSelection(row,active?selected:entry,preserveFlights);
 });
 const cards=freshUnselected?null:$('.hotel-room-cards');
 if(cards)roomPrices=hotelDetailsOwner().syncRoomPrices(cards,offers,roomPrices);
 const total=$('#hotel-detail-min'),status=$('#hotel-detail-price-status'),button=$('#hotel-detail-offers');if(!total||!status||!button)return;
 delete button.dataset.unconfirmed;
 const caption=total.previousElementSibling;if(caption)caption.textContent=selected?[roomLabel(selected),displayMealLabel(selected),guestsText(selected)].join(' · '):'Весь тур · '+guestsText();
 if(selected){
  total.textContent=listingPriceText(selected);status.textContent=selected.raw?.prototypeConditions?selectedPriceStatus(selected):priceStatus;
  button.disabled=false;button.dataset.action='continue-hotel-offer';button.dataset.key=selected.key;button.textContent=data.scenario==='snapshot'?'Смотреть тур'
   :needsRefresh(selected)&&selected.provider!=='anex'?'Проверить условия'
   :data.amount(selected.tour?.price)&&!needsRefresh(selected)?contactActionLabel('Продолжить'):'Проверить тур';
  const retained=retainedSelectionPrice(selected);
  if(retained){
   total.textContent=retained.expired?'Требует проверки':money(retained.total);
   status.textContent=retained.note;
   button.textContent=retained.expired?'Посмотреть условия':'Продолжить';
   // An additional-price estimate is not a verified package. Messenger handoff
   // requires an explicit flight check, while the ordinary form accepts estimates.
   if(selected.provider==='anex'&&retainedProviderView(selectedOffer)?.type==='anex-additional'){
    const checkFlights=messengerContactOnly();
    status.textContent=checkFlights?'Расчётная цена за всех · итог и рейсы требуют проверки':'Расчётная стоимость за всех · итог и рейсы подтвердит менеджер';
    button.dataset.action=checkFlights?'anex-package-quote':'anex-application-preview';
    button.textContent=checkFlights?'Уточнить цену и рейсы':'К заявке по расчётной цене';
   }
  }else if(unconfirmed){
   button.dataset.unconfirmed='true';button.textContent='Подробнее';
  }else if(hotelOfferCheckActive(selected.key)){
   const current=selectedOffer,view=retainedProviderView(current);
   if(current.hotelFlightPreview){total.textContent=current.pricePending?'Цена уточняется':money(current.total);button.disabled=!!(current.loading||current.flightsLoading||current.pricePending||current.quoteError);status.textContent=current.pricePending?'Цена выбранной пары не передана. Выберите другую или оставьте рейсы менеджеру.':flightDecisionText(current,selectedPriceStatus(current));}
   if(current.loading){status.textContent='Проверяем выбранный вариант…';button.disabled=true;button.textContent='Проверяем цену…';}
   else if(current.priceAcceptancePending){total.textContent=money(current.total);status.textContent=`Цена изменилась. В поиске было ${money(current.quoteListingTotal)}.`;button.dataset.action='accept-selected-price';button.textContent='Принять новую цену';}
   else if(current.quoteError){status.textContent=offerQuoteErrorText(current,terminalOfferQuote(current),needsRefresh(current));button.disabled=false;if(terminalOfferQuote(current)){button.dataset.action='close-modal';delete button.dataset.key;button.textContent='К результатам';}else button.textContent='Повторить проверку';}
   else if(view?.type==='anex-current'){
    if(view.error){
     if(caption)caption.textContent='Цена из поиска за всех';
     status.textContent=view.error;
     button.disabled=false;button.dataset.action='return-to-results';delete button.dataset.key;
     button.textContent='К результатам поиска';
    }else{
     const unconfirmed=anexAdditionalUnconfirmed(view);
     status.textContent=view.pending?'Уточняем обязательные доплаты…':unconfirmed?'ANEX не передал ставки доплат · полная цена пока не подтверждена':current.raw?.infantCharge?.status==='unknown'?'Цена из поиска ANEX · доплата за младенца уточняется':'Цена из поиска ANEX · доплаты требуют проверки';
     button.disabled=!!view.pending;button.dataset.action=unconfirmed?'anex-package-quote':'anex-additional-prices';button.textContent=view.pending?'Уточняем доплаты…':unconfirmed?'Уточнить полную цену и рейсы':'Проверить доплаты и продолжить';
    }
   }
  }
 }else{
  const lowest=roomPrices?roomPrices.lowest:offers.length&&{total:offers[0].total,note:cardPriceNote(offers[0])};
  total.textContent=lowest?(offers.length>1||isAnexMinimum(offers[0])?'от ':'')+money(lowest.total):offers.length?'Цена уточняется':'Нет предложений';
  status.textContent=offers.length?(lowest?lowest.note+' · ':'')+'Выберите вариант из списка':'Измените даты или фильтры';
  button.disabled=!offers.length;button.dataset.action='hotel-section';button.dataset.target='hotel-rooms-heading';delete button.dataset.key;button.textContent=offers.length?'Выбрать номер':'Нет вариантов';
  // A single result is actionable from the overview, but is still unselected.
  if(offers.length===1){
   const only=offers[0];
   if(caption)caption.textContent=[roomLabel(only),displayMealLabel(only),guestsText(only)].join(' · ');
   status.textContent=lowest?.note||'';
   button.dataset.action='select-hotel-offer';button.dataset.key=only.key;delete button.dataset.target;
   button.textContent=unconfirmedOfferQuote(only)?'Подробнее':only.onlineCheckUnavailable?'Условия тура':data.scenario==='snapshot'?'Смотреть тур':'Проверить цену';
  }
  if(!offers.length&&inventory.length){
   status.textContent='Есть варианты на эти даты с другим питанием';
   button.disabled=false;button.dataset.action='clear-hotel-room-meal';button.textContent='Показать с любым питанием';
  }
 }
}
function observeHotelRoomChoices(){
 hotelRoomObserver?.disconnect();hotelRoomObserver=null;
 const footer=$('#modal-footer');if(footer)footer.hidden=false;
}
$('#modal-body').addEventListener('toggle',event=>{if(modalType==='hotel-details'&&event.target.matches('.room-overview,.hotel-room-more'))rememberUIRoute();},true);
let hotelNavigationFrame=0;
function syncHotelSectionNavigation(){
 if(modalType!=='hotel-details')return;
 const body=$('#modal-body'),nav=$('.hotel-section-nav');if(!nav)return;
 const links=[...nav.querySelectorAll('[data-target]')],threshold=body.getBoundingClientRect().top+nav.offsetHeight+28;
 const scroll=body.scrollTop,height=body.clientHeight;
 let current=links[0];
 for(const link of links){const target=document.getElementById(link.dataset.target);if(target&&target.getBoundingClientRect().top<=threshold)current=link;}
 // Count the gap before the rooms as part of the room list. A small upward
 // scroll must not bring back the jump footer while the profile is above the reading line.
 const rooms=body.querySelector('.hotel-room-section');
 if(rooms?.previousElementSibling?.getBoundingClientRect().bottom<=threshold||
    body.scrollHeight>height&&scroll+height>=body.scrollHeight-3)current=links.at(-1);
 for(const link of links){
  if(link===current){if(link.getAttribute('aria-current')!=='location')link.setAttribute('aria-current','location');}
  else if(link.hasAttribute('aria-current'))link.removeAttribute('aria-current');
 }
 // Hiding the room jump footer enlarges the viewport and can lower its maximum scroll offset.
 if(!rooms)return;
 const reserved=parseFloat(rooms.style.marginBottom)||0,newHeight=body.clientHeight;
 if(!reserved&&newHeight<=height)return;
 const naturalMax=Math.max(0,body.scrollHeight-reserved-newHeight);
 const needed=Math.min(reserved+Math.max(0,newHeight-height),Math.max(0,Math.ceil(scroll-naturalMax)));
 if(needed!==reserved)rooms.style.marginBottom=needed?needed+'px':'';
 if(needed&&body.scrollTop!==scroll)body.scrollTop=scroll;
}
function scheduleHotelNavigation(){
 if(modalType!=='hotel-details'||hotelNavigationFrame)return;
 hotelNavigationFrame=requestAnimationFrame(()=>{hotelNavigationFrame=0;syncHotelSectionNavigation();});
}
if(!homeFormOnly){
 $('#modal-body').addEventListener('scroll',scheduleHotelNavigation,{passive:true});
 $('#modal-body').addEventListener('toggle',scheduleHotelNavigation,true);
 addEventListener('resize',scheduleHotelNavigation);
}

// Share only the cold script lifecycle; each view keeps its own currentness,
// synchronous warm render, asset identity and failure messages.
function createPresentationLoader(owner,source,errors,async=false){
 let load=null;
 return ()=>{
  const available=owner();if(available)return Promise.resolve(available);
  if(load)return load;
  load=new Promise((resolve,reject)=>{
   const script=document.createElement('script');let finished=false;
   const finish=error=>{if(finished)return;finished=true;clearTimeout(timer);script.onload=script.onerror=null;script.remove();if(error){load=null;reject(error);}else resolve(owner());};
   const timer=setTimeout(()=>finish(new Error(errors.timeout)),15000);
   script.onload=()=>finish(owner()?null:new Error(errors.missing));
   script.onerror=()=>finish(new Error(errors.failed));
   script.src=source();if(async)script.async=true;document.head.append(script);
  });
  return load;
 };
}

// The hotel shell enters history immediately; its presentation loads on demand.
let hotelDetailsRequest=0,hotelDetailsView=null;
const hotelDetailsAsset=document.head.dataset.hotelDetailsSrc;
const loadHotelDetails=createPresentationLoader(
 ()=>window.AnyTourHotelDetails?.create?window.AnyTourHotelDetails:null,
 ()=>hotelDetailsAsset,
 {timeout:'Hotel details load timed out',missing:'Hotel details owner missing',failed:'Hotel details load failed'}
);
function offerInventoryScope(){
 return JSON.stringify([state.search,state.filters,state.selectedDate,state.onlyFavorites,state.onlyFavorites?state.favorites:null,data.scenario]);
}
function captureOfferInventory(hotel,offers){
 return {hotel,offers,hotels,source:hotel.offers,scope:offerInventoryScope()};
}
function retainedOfferRows(inventory){
 if(!inventory||inventory.hotels!==hotels||inventory.hotel.offers!==inventory.source||inventory.scope!==offerInventoryScope())return null;
 return inventory.offers;
}
function hotelDetailsOwner(saveRoute=rememberUIRoute){return window.AnyTourHotelDetails.create({get hotelOfferDraft(){return hotelOfferDraft;},set hotelOfferDraft(value){hotelOfferDraft=value;},get selectedOffer(){return selectedOffer&&matchesResultSearch(selectedOffer)?selectedOffer:null;},sameSelectedTourConditions,selectedPriceStatus,retainedSelectionPrice,unconfirmedOfferQuote,needsRefresh,recoveredCover,previewAttribute,operatorBadge,operatorLabel,syncHotelOfferSelection,$,$$,data,hotels,modalType,plainHotelText,esc,hotelOffers,mealLabel,displayMealLabel,roomLabel,dateText,nightsText,flightLabel,guestsText,money,listingPriceText,icon,offerCountText,cardPriceNote,observeHotelRoomChoices,syncHotelSectionNavigation,rememberUIRoute:saveRoute,ratingValue,ratingText,departureScopeText,durationText});}
function renderHotelRooms(id,meal='',restoredRooms=null,initialOffers=null,roomState){
 if(!window.AnyTourHotelDetails?.create||modalType!=='hotel-details'||!$('#hotel-room-count')||Number($('.hotel-section-nav')?.dataset.hotelId)!==id)return;
 const rendered=hotelDetailsOwner().renderHotelRooms(id,meal,restoredRooms,initialOffers,roomState);
 if(rendered&&hotelDetailsView?.id===id)hotelDetailsView.roomInventory=captureOfferInventory(rendered.hotel,rendered.offers);
}
function refineHotelRoomMeal(id,meal=''){
 const view=hotelDetailsView,offers=view?.id===id?retainedOfferRows(view.roomInventory):null;
 renderHotelRooms(id,meal,null,offers);
}
function openHotelDetails(id,restored=null){
 const h=hotels.find(h=>h.id===id);if(!h)return;
 if(!restored)window.AnyTourPublicAnalyticsV1?.hotel(h);
 if(restored?.entryOfferKey){
  if(hotelOfferDraft){cancelHotelOfferCheck();selectionGeneration++;hotelOfferDraft=null;}
  const saved=h.offers?.find(o=>o.key===selectedOffer?.key&&o.hotelId===id);
  if(saved&&saved.raw===selectedOffer.raw&&sameSelectedTourConditions(saved,selectedOffer)&&matchesResultSearch(selectedOffer)&&(selectedOffer.quoteListingTotal||selectedOffer.total)===saved.total&&(selectedOffer.tour||selectedOffer.quoteError||retainedProviderView(selectedOffer)))hotelOfferDraft={hotelId:id,key:saved.key};
 }
 hotelDetailsView={id,restored,entryKey:restored?.entryOfferKey};
 const pendingOwner=window.AnyTourHotelDetails?.create?null:loadHotelDetails();
 pendingOwner?.catch(()=>{});
 // A warmed card can mount while the dialog is still hidden. A cold
 // entry keeps its loading state and retry button visible immediately.
 const ready=!pendingOwner&&restored?.entryOfferKey&&!$('#modal').open;
 const reveal=showModal('hotel-details',h.name,`${h.resort} · ${h.stars?h.stars+' ★':'Категория не указана'}`,ready?'':`<nav class="hotel-section-nav" data-hotel-id="${h.id}" aria-label="Разделы отеля"></nav><div id="hotel-details-load" aria-live="polite"></div>`,true,ready);
 $('#modal').classList.add('hotel-details-dialog');renderHotelDetails(pendingOwner,reveal);
}
function renderHotelDetails(pendingOwner=null,reveal=null){
 const view=hotelDetailsView,request=++hotelDetailsRequest;
 const localRefresh=window.V2_CONFIG?.localTvCatalogEnabled===true&&typeof data.refreshHotelContent==='function';
 const sameView=()=>hotelDetailsView===view&&request===hotelDetailsRequest&&(reveal||$('#modal').open);
 const current=()=>modalType==='hotel-details'&&sameView();
 let mountedOwner=null,entryScroll=null,profile=null,profilePending=false;
 const render=()=>{
  if(!current())return;
  const hotel=hotels.find(h=>h.id===view.id);if(!hotel)return;
  // The initial room render precedes restoring disclosures and positioning.
  // Read scrollTop for history once, after the final layout.
  mountedOwner=hotelDetailsOwner(()=>{});
  const restored=view.restored;
  const roomState={meal:restored?.meal,rooms:Array.isArray(restored?.rooms)?restored.rooms:null,expandedMore:Array.isArray(restored?.more)?restored.more:[],preferredOfferKey:restored?.entryOfferKey};
  const initialOffers=mountedOwner.openHotelDetails(view.id,roomState);
  profile=hotel;
  view.syncPhotos=h=>{
   if(!current()||h?.id!==view.id||!h.photos)return;
   const before=profile.photos;
   if(!profilePending&&before?.length===h.photos.length&&before.slice(0,3).every((src,i)=>src===h.photos[i]))return;
   profile={...profile,photos:h.photos};profilePending=false;
   mountedOwner.refreshHotelProfile(profile,entryScroll);
  };
  view.roomInventory=captureOfferInventory(hotel,initialOffers);
  view.restored=null;
  if(restored){
   if(Array.isArray(restored.more)&&restored.more.length)for(const room of $$('.hotel-room-card[data-room]'))if(restored.more.includes(room.dataset.room)){const more=room.querySelector('.hotel-room-more');if(more)more.open=true;}
   if(Number.isFinite(restored.scroll)&&restored.scroll>=0)$('#modal-body').scrollTop=restored.scroll;
  }
  if(restored?.entryOfferKey){
   const entry=initialOffers.find(o=>o.key===restored.entryOfferKey);
   const group=isAnexMinimum(entry);
   const row=entry&&!group?$$('.room-offer-choice').find(choice=>choice.dataset.offerKey===entry.key):null;
   if(row){
    const room=row.closest('.room-overview');if(room)room.open=true;
    row.closest('.hotel-room-more')?.setAttribute('open','');
   }
   view.roomEntryPending=group;
   if(reveal){
    // Use the room layout from the first style calculation. Otherwise a
    // jump button is laid out and then discarded on the first scroll.
    $('.hotel-section-nav [data-target="hotel-rooms-heading"]')?.setAttribute('aria-current','location');
    reveal();reveal=null;if(!current())return;
   }
   positionHotelRooms(row);
   if(localRefresh)entryScroll=$('#modal-body')?.scrollTop??null;
   rememberUIRoute();
   if(group){
    hotelOfferDraft={hotelId:view.id,key:entry.key};selectedOffer={...entry};view.checkKey=entry.key;
    refreshLiveHotel(view.id);
   }
  }else rememberUIRoute();
 };
 const refreshContent=async()=>{
  let target,source;
  try{
   if(!await data.refreshHotelContent([view.id],hotels.find(h=>h.id===view.id)?.raw)||!sameView())return;
   if(!current()&&!(modalType==='gallery'&&gallery.id===view.id&&modalHistory.at(-1)?.type==='hotel-details'))return;
   target=hotels.find(h=>h.id===view.id);source=target&&data.hotelPresentation?.(target.raw,state.search);
  }catch{return;}
  if(!source||source.id!==view.id)return;
  const offers=target.offers;Object.assign(target,source);target.offers=offers;
  view.roomInventory=null;
  profile=target;profilePending=!current();
  if(profilePending)renderGallery();else mountedOwner?.refreshHotelProfile(target,entryScroll);
  renderResults({keepFilters:true,keepCalendar:true});
 };
 const failed=()=>{
  if(!current())return;
  ($('#hotel-details-load')||$('#modal-body')).innerHTML='<div role="alert"><p>Не удалось загрузить подробности отеля.</p><button class="secondary" data-action="retry-hotel-details">Попробовать ещё раз</button></div>';
  $('#modal-footer').hidden=true;
  reveal?.();reveal=null;
 };
 const mount=()=>{try{render();}catch{failed();}};
 if(window.AnyTourHotelDetails?.create)mount();
 else{
  $('#hotel-details-load').innerHTML='<p role="status">Загружаем подробности отеля…</p>';
  (pendingOwner||loadHotelDetails()).then(mount,failed);
 }
 if(localRefresh)refreshContent();
}

function positionHotelRooms(row=null){
 const body=$('#modal-body'),target=$('#hotel-rooms-heading');if(!body||!target)return;
 const offset=body.scrollTop-body.getBoundingClientRect().top,inset=($('.hotel-section-nav')?.offsetHeight||0)+16;
 let top=target.getBoundingClientRect().top+offset-inset;
 const button=row?.querySelector('[data-action="select-hotel-offer"]');
 if(button){
  const buttonBottom=button.getBoundingClientRect().bottom+offset;
  if(buttonBottom>top+body.clientHeight)top=Math.max(row.getBoundingClientRect().top+offset-inset,buttonBottom-body.clientHeight+16);
 }
 // The room owner synchronises navigation in the mount microtask.
 body.scrollTo({top:Math.max(0,top),behavior:'auto'});
}

let renderedCardLimit=24,renderedCardScope='',renderedResultItems=[];
let renderedSearchStatus=null,renderedResultSource=null;
let mobileFiltersNeedRefresh=false;
function refreshResultFilters(options,ratingCounts){
 if(options.deferFilterPanel===true)return;
 const ratingCount=filterDraft?undefined:ratingCounts?.rating;
 if(!options.keepFilters)return ratingCount===undefined?renderFilters():renderFilters(ratingCount);
 const selectedCount=ratingCount===undefined?updateFacetCounts():updateFacetCounts(ratingCount);
 syncFilterResetState();
 return selectedCount;
}
function refreshResultPickerPreviews(drawerCount){
 if(!homeFormOnly&&filterDraft)updateDrawerPreview(drawerCount);if(modalType==='budget'||!modalType&&inlineSearchPicker?.type==='budget')updateBudgetPreview();if(modalType==='meals')updateMealPicker(updateMealCounts());
}
function renderResultSummary(items,total,pristine){
 const response=responseFor(state.search),failed=!pristine&&!items.length&&resultDeliveryState(response,true).failed;
 $('#results-summary').textContent=pristine?'Задайте направление, даты и состав туристов — предложения появятся после поиска.':failed?'':!items.length&&response.hotelProfiles==='loading'?'Загружаем данные отелей':!items.length&&response.hotelProfiles==='unavailable'?(response.excludedOfferCount&&canRefineAvailableHotels(response)?'По выбранным фильтрам':'Итог поиска пока не подтверждён'):`${hotelCountText(items.length)} · ${total} ${total%10===1&&total%100!==11?'вариант':total%10>=2&&total%10<=4&&(total%100<12||total%100>14)?'варианта':'вариантов'} тура`;
}
function renderResultHeadings(items,total,pristine){
 $('#results').classList.toggle('results-pristine',pristine);document.body.classList.toggle('results-pristine-active',pristine);
 const destination=appliedDestination(),ids=destinationIds(destination),selection=ids.length?hotelCountText(ids.length):destination.resorts.length?`${destination.resorts.length} ${destination.resorts.length===1?'курорт':destination.resorts.length<5?'курорта':'курортов'}`:'';
 $('#compact-route').textContent=`${state.search.origin} → ${countryNames[destination.country]||destinationLabel(destination)}`;
 $('#compact-search .secondary[data-action="top"]').setAttribute('aria-label',`Изменить поиск: ${state.search.origin} → ${destinationLabel(destination,true)}`);
 $('#compact-route').title=`${state.search.origin} → ${destinationLabel(destination,true)}`;
 const name=appliedDestinationNameHTML(destination,ids),trip=`Вылет ${departureScopeValue()} · ${durationText()} · ${appliedPartyLabel(state.search)}`;
 if(name)$('#compact-details').innerHTML=name+' · '+esc(trip);
 else $('#compact-details').textContent=(selection?selection+' · ':'')+trip;

 $('#route-label').textContent=`${esc(state.search.origin)} → ${esc(countryNames[state.search.country]||'')} · ${departureScopeText()}`;
 $('#results-title').textContent=pristine?'Ваш следующий отдых':state.onlyFavorites?'Ваши избранные отели':'Отели и туры';
 renderResultSummary(items,total,pristine);
 const canSort=items.length>1;$('.sort-label').hidden=!canSort;$('.mobile-sort').hidden=!canSort;
}
// Once a real photo has appeared, keep the full frame stable while browsing
// other photos, even if a later one fails. Replaced cards start independently.
const loadedCardImages=new WeakSet();
// Only reuse a decoded fallback for the same hotel and unchanged photo URLs.
// A choice in the gallery must never change the inventory or its numbering.
function recoveredCover(h){
 const cover=state.recoveredCovers?.get(h.id);
 return cover?.ready&&h.photos[0]===cover.first&&h.photos[cover.index]===cover.src?cover:null;
}
function cardPhotoIndex(h){
 if(!h?.photos?.length)return 0;
 const recovery=state.recoveredCovers?.get(h.id);
 const fallback=recovery&&h.photos[0]===recovery.first&&h.photos[recovery.index]===recovery.src?recovery.index:0;
 return Math.min(state.photoIndexes[h.id]??fallback,h.photos.length-1);
}
function setCardPhotoIndex(image,h,index,failed=null){
 const photos=image.closest('.hotel-photos');
 if(failed){
  state.recoveredCovers??=new Map();
  state.recoveredCovers.set(h.id,{first:h.photos[0],index,src:h.photos[index],failed,ready:false});
 }else{
  // A manual gallery position and the known-good cover serve different views.
  if(!recoveredCover(h))state.recoveredCovers?.delete(h.id);
  state.photoIndexes[h.id]=index;
 }
 photos.classList.remove('photo-failed');photos.classList.add('photo-loading');
 photos.querySelector('.hotel-image-wrap').setAttribute('aria-busy','true');
 photos.querySelector('.photo-missing-label').innerHTML=icon('image')+'Загружаем фото…';
 photos.querySelector('.photo-index').textContent=index+1;
 photos.querySelectorAll('.card-thumb').forEach((el,i)=>{
  el.classList.toggle('active',i===index);el.setAttribute('aria-pressed',String(i===index));
 });
 const url=photoUrl(h,index),set=previewSet(url,true);
 if(set)image.srcset=set;else image.removeAttribute('srcset');
 image.src=url;
 if(image.complete&&image.naturalWidth>0)showCardPhoto(image);
}
function tryCardCover(image,photos){
 const id=Number(photos.closest('.hotel-card').dataset.hotelId);
 if(loadedCardImages.has(image)||state.photoIndexes[id]!==undefined)return false;
 const hotel=hotels.find(h=>h.id===id),current=cardPhotoIndex(hotel);
 if(!hotel||hotel.photos.length<2||hotel.photos[current]!==image.getAttribute('src'))return false;
 // Rendering another batch may replace the image element during recovery.
 const tried=current?state.recoveredCovers.get(id).failed:new Set();
 tried.add(hotel.photos[current]);
 if(tried.size>=3)return false;
 const thumbs=photos.querySelectorAll('.card-thumb img');
 const usable=index=>hotel.photos[index]&&!tried.has(hotel.photos[index])&&!thumbs[index]?.hidden;
 let next=hotel.photos.findIndex((url,index)=>usable(index)&&thumbs[index]?.naturalWidth>0&&thumbs[index].getAttribute('src')===url);
 if(next<0)next=hotel.photos.findIndex((_,index)=>usable(index));
 if(next<0)return false;
 setCardPhotoIndex(image,hotel,next,tried);
 return true;
}
// An image load or error is local UI state. Keep it across identical batches,
// while preserving earlier edits from other owners for the normal repaint.
function updateCardPhotoState(image,update,rejected){
 if(rejected){
  const failed=generatedRootBindings.failedSets??=new Set();
  if(failed.size<64)failed.add(window.devicePixelRatio+rejected);
 }
 const binding=generatedRootBindings.get(image.closest('#cards'));
 if(!binding){update();return;}
 binding.mark(binding.observer.takeRecords());
 try{update();}finally{binding.observer.takeRecords();}
}
function setCardThumbState(img,failed){
 updateCardPhotoState(img,()=>{
  const button=img.parentElement;
  if(img.hidden===failed)return;
  const label=button.getAttribute('aria-label').replace(/ · Фото не загрузилось$/,'');
  button.setAttribute('aria-label',label+(failed?' · Фото не загрузилось':''));
  img.hidden=failed;
 });
}
function showCardPhoto(image){
 loadedCardImages.add(image);
 releaseFirstCardThumbnails(image);
 const photos=image.closest('.hotel-photos');
 if(!photos?.matches('.photo-loading,.photo-failed'))return;
 const cover=state.recoveredCovers?.get(Number(photos.closest('.hotel-card').dataset.hotelId));
 if(cover&&image.getAttribute('src')===cover.src&&image.naturalWidth>0)cover.ready=true;
 photos.closest('.hotel-card').classList.remove('compact-photo');
 photos.classList.remove('photo-loading','photo-failed');
 photos.querySelector('.hotel-image-wrap').setAttribute('aria-busy','false');
}
function failCardPhoto(image){
 releaseFirstCardThumbnails(image);
 const photos=image.closest('.hotel-photos');
 if(!photos||photos.classList.contains('photo-unavailable'))return;
 if(image.complete&&image.naturalWidth>0){showCardPhoto(image);return;}
 if(tryCardCover(image,photos))return;
 const cover=state.recoveredCovers?.get(Number(photos.closest('.hotel-card').dataset.hotelId));
 if(cover&&image.getAttribute('src')===cover.src)cover.ready=false;
 if(!loadedCardImages.has(image))photos.closest('.hotel-card').classList.add('compact-photo');
 photos.classList.remove('photo-loading');
 photos.classList.add('photo-failed');
 photos.querySelector('.hotel-image-wrap').setAttribute('aria-busy','false');
 photos.querySelector('.photo-missing-label').innerHTML=icon('image')+'Фото не загрузилось';
}
function restoreCardCovers(cards,items){
 for(const {hotel:h} of items){
  const recovery=state.recoveredCovers.get(h.id);if(!recovery)continue;
  if(state.photoIndexes[h.id]!==undefined){
   if(!recoveredCover(h))state.recoveredCovers.delete(h.id);
   continue;
  }
  if(cardPhotoIndex(h)!==recovery.index){state.recoveredCovers.delete(h.id);continue;}
  const image=cards.querySelector('#hotel-'+h.id+' .hotel-image');
  if(image&&image.getAttribute('src')===recovery.first)updateCardPhotoState(image,()=>setCardPhotoIndex(image,h,recovery.index,recovery.failed));
 }
}
function releaseFirstCardThumbnails(image){
 const cards=image.closest('#cards');
 if(cards?.classList.contains('lead-photo-pending')&&image.closest('.hotel-card')===cards.firstElementChild){
  cards.classList.remove('lead-photo-pending');
 }
}
function paintResultCards(cards,entries,sameScope){
 // The loading or empty placeholder cannot be reused as a hotel card. Insert
 // the first populated set in one parse, then retain keys on later updates.
 const replacesPlaceholder=sameScope&&entries[0]?.id&&cards.childElementCount>0&&!cards.querySelector('.hotel-card');
 paintGeneratedRoots(cards,entries,sameScope&&!replacesPlaceholder);
}
function renderResultCards(items,{selectionOnly=false,reuseFilteredCards=false}={}){
 // Share selection markup with the full card renderer, retaining cards, controls and focus.
 // Closing a tour is a passive presentation update, never a new search.
 if(selectionOnly){
  const cards=$$('#cards .hotel-card');
  const visibleItems=new Map();
  for(const card of cards){
   const id=Number(card.dataset.hotelId);
   if(!Number.isNaN(id))visibleItems.set(id,null);
  }
  let unmatched=visibleItems.size;
  if(!unmatched)return;
  for(const item of items){
   const id=item.hotel.id;
   if(visibleItems.get(id)!==null)continue;
   visibleItems.set(id,item);
   if(!--unmatched)break;
  }
  for(const card of cards){
   const item=visibleItems.get(Number(card.dataset.hotelId));if(!item)continue;
   const markup=currentCardSelectionHTML(item.hotel,item.offers);let next=null;
   if(markup){const template=document.createElement('template');template.innerHTML=markup;next=template.content.querySelector('.current-card-selection');}
   const previous=card.querySelector('.current-card-selection');
   if(next){if(previous)previous.replaceWith(next);else card.prepend(next);}else previous?.remove();
  }
  return;
 }

 const cards=$('#cards'),cardScope=JSON.stringify([state.search,state.filters,state.selectedDate,state.sort,state.onlyFavorites,data.scenario]),sameCardScope=cardScope===renderedCardScope;
 const active=document.activeElement,activeInCards=sameCardScope&&cards.contains(active),focus=activeInCards?focusReference(active,cards):null,focusAction=activeInCards?active.dataset.action:null;
 const anchor=activeInCards?active.closest('.hotel-card'):null,anchorId=anchor?.id||'',anchorTop=anchor?.getBoundingClientRect().top,anchorScroll=scrollY;
 if(!sameCardScope){renderedCardScope=cardScope;renderedCardLimit=24;}
 const prioritizePhoto=items[0]?.hotel.photos?.length>1&&innerWidth>760;
 if(prioritizePhoto||cards.classList.contains('lead-photo-pending'))cards.classList.toggle('lead-photo-pending',prioritizePhoto);
 const entries=items.slice(0,renderedCardLimit).map((item,index)=>{
  const priorityPhoto=index===0&&!!item.hotel.photos?.length;
  return {id:`hotel-${item.hotel.id}`,markup:priorityPhoto?cardHTML(item,true):cardHTML(item)};
 });
 if(!items.length){
  const markup=emptyResultsHTML();
  if(markup)entries.push({id:'',markup});
 }
 if(items.length>renderedCardLimit)entries.push({id:'',markup:`<button type="button" class="secondary load-more-cards" data-action="more-cards">Показать ещё ${Math.min(24,items.length-renderedCardLimit)} отеля <span>Показано ${Math.min(renderedCardLimit,items.length)} из ${items.length}</span></button>`});
 if(reuseFilteredCards&&!sameCardScope){
  const visibleIds=new Set(entries.map(entry=>entry.id));
  for(const card of [...cards.children])if(card.id&&!visibleIds.has(card.id))card.remove();
 }
 paintResultCards(cards,entries,sameCardScope||reuseFilteredCards);
 if(state.recoveredCovers?.size)restoreCardCovers(cards,items.slice(0,renderedCardLimit));
 if(prioritizePhoto){
  const image=cards.firstElementChild?.querySelector('.hotel-image');
  // A retained failed cover will not dispatch another error for the same URL.
  if((image?.complete&&image.naturalWidth>0)||image?.closest('.hotel-photos.photo-failed,.hotel-photos.photo-loading'))releaseFirstCardThumbnails(image);
 }
 if(focus){
  const nextAnchor=anchorId?document.getElementById(anchorId):null,fallback=nextAnchor?.querySelector(focusAction?`[data-action="${CSS.escape(focusAction)}"]`:'button')||nextAnchor?.querySelector('button')||cards.querySelector('[data-action="more-cards"]')||$('#results');
  restoreFocus(focus,fallback,cards);
  if(nextAnchor&&Number.isFinite(anchorTop))window.scrollTo({top:anchorScroll+nextAnchor.getBoundingClientRect().top-anchorTop,behavior:'instant'});
 }
}
function renderMoreResultCards(){
 const next=renderedCardLimit;renderedCardLimit+=24;
 const entries=renderedResultItems.slice(next,renderedCardLimit).map(item=>({id:`hotel-${item.hotel.id}`,markup:cardHTML(item)}));
 if(renderedResultItems.length>renderedCardLimit)entries.push({id:'',markup:`<button type="button" class="secondary load-more-cards" data-action="more-cards">Показать ещё ${Math.min(24,renderedResultItems.length-renderedCardLimit)} отеля <span>Показано ${Math.min(renderedCardLimit,renderedResultItems.length)} из ${renderedResultItems.length}</span></button>`});
 const cards=$('#cards'),last=cards.lastElementChild,more=last?.matches('[data-action="more-cards"]')?last:null;appendGeneratedRoots(cards,entries,more);
 if(state.recoveredCovers?.size)restoreCardCovers(cards,renderedResultItems.slice(next,renderedCardLimit));
 return next;
}
function renderResults(options={}){
 if(homeFormOnly){$('#results').hidden=true;if(!options.keepEmptyURL)updateURL();refreshResultPickerPreviews();return;}
 // A changed form is a draft, not a new result set. Keep cards, pagination and
 // the shareable URL intact until Search; child pickers may still preview counts.
 if(searchEditSession){
  renderedResultSource=null;
  refreshResultPickerPreviews(refreshResultFilters(options));
  return;
 }
 if(searchResponse.key&&searchResponse.key!==searchKey(state.search)){clearSearchTimers();searchResponse={key:searchKey(state.search),phase:'complete',operators:[...operators],pending:false};}
 if(options.reorderOnly&&!filterDraft&&!modalType&&!inlineSearchPicker&&renderedResultSource?.hotels===hotels
     &&renderedResultSource.items.length>1&&renderedSearchStatus?.response===searchResponse){
  renderedResultItems=sortResultItems(renderedResultSource.items.slice());
  renderResultCards(renderedResultItems);syncResultSortControls();updateURL();return;
 }
 // Keep source order for ties independent of whichever order is currently displayed.
 const inventory=resultInventory({sort:false}),items=sortResultItems(inventory.items.slice()),total=inventory.total,pristine=!state.hasSearched&&!state.onlyFavorites;
 const reuseFilteredCards=options.reuseFilteredCards===true&&renderedResultSource?.hotels===hotels;
 renderedResultSource={hotels,items:inventory.items};renderedResultItems=items;
 renderResultHeadings(items,total,pristine);
 if(reuseFilteredCards)renderResultCards(items,{reuseFilteredCards});else renderResultCards(items);
 $('#apply-filters').textContent=pristine?'Сохранить условия':`Показать отели (${items.length})`;
 renderCalendarStrip(items,options.reuseCalendarBase);renderActive(inventory.ratingCounts);updateNav();renderSummary();if(!options.keepEmptyURL)updateURL();
 const drawerCount=refreshResultFilters(options,inventory.ratingCounts);
 if(!options.keepFilters)mobileFiltersNeedRefresh=options.deferFilterPanel===true;
 renderSearchStatus(items,total);refreshResultPickerPreviews(drawerCount);
 renderedSearchStatus={response:searchResponse,total};
}
function syncFilters(options){renderResults(options);updateSearchUI();}
function applyQuickFilters(){
 const showResults=state.hasSearched&&$('#search-form').hidden;
 if(showResults)pageReturn=null;
 syncFilters();closeModal();
 if(showResults)requestAnimationFrame(()=>{$('#results').scrollIntoView({behavior:scrollBehavior(),block:'start'});$('#results').focus({preventScroll:true});});
}

// One browser-history entry belongs to an open dialog/drawer session. Nested
// Back consumes the in-memory step before reusing that entry; closing consumes
// it altogether. Forward only reuses current-search outcomes held in memory;
// reload/history never authorizes a request or price. Keep search parameters canonical.
const uiHistoryKey='anytour.prototype.v18.ui.v1';
const anexApplicationReloadKey='anytour.prototype.v18.anex-application.v1';
const messengerReturnTTL=30*60*1000;
const messengerReturnRoutes=['selected-tour','anex-application'];
let savedTourReturn=null;
function publicMessengerReturn(){
 const config=window.AnyTourPublicConfigV1;
 return config?.valid===true&&config.profile==='live'&&config.entry==='search';
}
function messengerReturnScope(){
 // The return stays bound to this URL's applied search. Never copy attribution,
 // arbitrary search text, supplier context or the bot URL into the history DTO.
 const query=new URLSearchParams(location.search);
 return JSON.stringify(['origin','country','from','to','date','minNights','maxNights','adults','ages',
  'hotel','hotels','stars','meals','resorts','operators','flight','amenities','min','max','sort','rating','beach','family','spa'].map(key=>query.get(key)));
}
function messengerReturnSummary(value){
 const label=(v,max=160)=>typeof v==='string'&&v.trim()&&v.length<=max?v:null;
 const hotel=label(value?.hotel,300),origin=label(value?.origin),day=value?.day,nights=value?.nights,adults=value?.adults,ages=value?.ages;
 if(!hotel||!origin||typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)
  ||!Number.isInteger(nights)||nights<1||nights>28||!Number.isInteger(adults)||adults<1||adults>6
  ||!Array.isArray(ages)||ages.length>3||!ages.every(age=>Number.isInteger(age)&&age>=0&&age<=17))return null;
 const date=Date.parse(day+'T12:00:00Z');if(!Number.isFinite(date)||new Date(date).toISOString().slice(0,10)!==day)return null;
 const legs=arr=>Array.isArray(arr)&&arr.length>0&&arr.length<=16&&arr.every(leg=>label(leg,1000))?arr:null;
 const flight=value.flight,selected=flight==='selected',outward=legs(value.outward),inward=legs(value.inward);
 if(selected&&(!outward||!inward)||!selected&&flight!=='manager-deferred')return null;
 return {hotel,origin,day,nights,adults,ages,room:label(value.room,500),meal:label(value.meal,300),placement:label(value.placement,500),
  flight,outward:selected?outward:[],inward:selected?inward:[]};
}
function rememberMessengerDeparture(observation){
 if(!publicMessengerReturn()||!state.hasSearched||!uiHistoryOpen)return;
 const route=history.state?.[uiHistoryKey];
 if(!messengerReturnRoutes.includes(route?.type)||route.type!==modalType||!route.key||route.key!==selectedOffer?.key)return;
 const flightLabels=legs=>Array.isArray(legs)?legs.map(leg=>leg?.label):null;
 const tour=messengerReturnSummary({hotel:observation.hotel?.name,origin:observation.trip?.origin,day:observation.trip?.departure,
  nights:observation.trip?.nights,adults:observation.trip?.adults,ages:observation.trip?.childAges,room:observation.stay?.room,
  meal:observation.stay?.meal,placement:observation.stay?.placement,flight:observation.flights?.state,
  outward:flightLabels(observation.flights?.outward),inward:flightLabels(observation.flights?.inward)});
 const record={version:1,at:Date.now(),scope:messengerReturnScope(),tour};
 history.replaceState({...history.state,[uiHistoryKey]:{...route,messengerExit:true,messengerReturn:record}},'',location.href);
}
function readMessengerReturn(route){
 if(!publicMessengerReturn()||performance.getEntriesByType?.('navigation')?.[0]?.type!=='back_forward'
  ||!messengerReturnRoutes.includes(route?.type)||!route.key||route.messengerExit!==true)return null;
 const record=route.messengerReturn,age=Date.now()-record?.at;
 const fresh=record?.version===1&&Number.isSafeInteger(record.at)&&age>=0&&age<=messengerReturnTTL&&record.scope===messengerReturnScope();
 // A recognized return without a usable summary is still passive.
 return {tour:fresh?messengerReturnSummary(record.tour):null};
}
function anexApplicationReloadRecord(){
 const receipt=anexApplicationDraft;
 if(receipt?.provider!=='anex'||selectedOffer?.provider!=='anex'||!receipt.offerRef||receipt.offerRef!==selectedOffer.raw?.offerRef)return null;
 const names=direction=>receipt.flights.filter(f=>f.direction===direction).map(f=>f.name);
 // Persist display facts only. A reload cannot restore price authority or consent.
 const tour=messengerReturnSummary({hotel:receipt.hotel,origin:receipt.departure||selectedOffer.origin||state.search.origin,
  day:receipt.day,nights:receipt.nights,adults:receipt.adults,ages:receipt.ages,room:receipt.room,meal:receipt.meal,
  flight:receipt.flights.length?'selected':'manager-deferred',outward:names('0'),inward:names('1')});
 return tour?{version:1,scope:messengerReturnScope(),tour,
  destination:[...new Set([receipt.resort,receipt.country].filter(Boolean))].join(', ').slice(0,300),budget:budgetLabel(state.filters)}:null;
}
function readAnexApplicationReload(route){
 if(route?.type!=='anex-application'||performance.getEntriesByType?.('navigation')?.[0]?.type!=='reload')return null;
 const record=history.state?.[anexApplicationReloadKey];
 if(record&&record.scope!==messengerReturnScope())return null;
 const tour=record?.version===1?messengerReturnSummary(record.tour):null;
 return {tour,anexReload:true,
  destination:boundedHistoryText(record?.destination,'',300),budget:boundedHistoryText(record?.budget,'')};
}
function savedTourReturnHTML(){
 const {tour,anexReload,destination,budget}=savedTourReturn;
 const route=tour&&destination?`${tour.origin} → ${destination}`:tour?.origin;
 const dates=tour&&anexReload?rangeText(tour.day,addDays(tour.day,tour.nights)):tour&&dateText(tour.day);
 const trip=tour?`<p>${esc(route)} · ${esc(dates)} · ${esc(nightsText(tour.nights))} · ${esc(appliedPartyLabel(tour))}</p>`:'';
 const meal=tour?.meal&&(anexReload?tour.meal:data.meal(tour.meal));
 const stay=tour?[tour.room,meal,tour.placement].filter(Boolean).map(esc).join(' · '):'';
 const savedBudget=tour&&budget?`<p>Бюджет поиска: ${esc(budget)}</p>`:'';
 const flights=tour?.flight==='selected'?`<p>Туда: ${tour.outward.map(esc).join(' / ')}</p><p>Обратно: ${tour.inward.map(esc).join(' / ')}</p>`
  :tour?'<p>Перелёт оставлен на потом.</p>':'';
 return `<section id="messenger-return" class="empty pristine-empty" aria-labelledby="messenger-return-title">${icon('suitcase')}<h3 id="messenger-return-title">${tour?'Выбранный тур: '+esc(tour.hotel):'Условия поиска сохранены'}</h3>${trip}${stay?'<p>'+stay+'</p>':''}${flights}${savedBudget}<p>${tour?'Это условия ранее выбранного тура. Цена и наличие требуют новой проверки.':'Не удалось восстановить выбранный тур. Можно найти актуальные варианты по сохранённым условиям.'}</p><button class="primary" type="submit" form="search-form"${$('.search-submit').disabled?' disabled':''}>Найти актуальные туры</button></section>`;
}
function showSavedTourReturn(){
 if($('#messenger-return'))return;
 $('#search-form').insertAdjacentHTML('beforebegin',savedTourReturnHTML());
 const reveal=()=>requestAnimationFrame(()=>$('#messenger-return')?.scrollIntoView({behavior:'instant',block:'nearest'}));
 if(document.readyState==='complete')reveal();else addEventListener('pageshow',reveal,{once:true});
}
function clearSavedTourReturn(){
 if(!savedTourReturn)return;
 const reload=savedTourReturn.anexReload,savedRoute=history.state?.[uiHistoryKey];
 savedTourReturn=null;$('#messenger-return')?.remove();
 if(savedRoute?.messengerExit===true||reload){
  const next={...history.state};delete next[uiHistoryKey];delete next[anexApplicationReloadKey];try{history.replaceState(next,'',location.href);}catch{}
 }
}
let uiHistoryOpen=false,uiHistoryClosing=false,restoringUIHistory=false,handlingUIBack=false,actionTrigger=null,pageReturn=null,pendingPageReturn=null;
function focusReference(element,root=document){
 if(!element||element===document.body||element===document.documentElement||!root.contains(element))return null;
 let selector=element.id?'#'+CSS.escape(element.id):'';
 if(!selector&&element.dataset?.action){selector='[data-action="'+CSS.escape(element.dataset.action)+'"]';for(const key of ['id','key','value','room','index'])if(element.dataset[key]!==undefined)selector+='[data-'+key+'="'+CSS.escape(element.dataset[key])+'"]';const card=element.closest('.hotel-card');if(card)selector='#'+CSS.escape(card.id)+' '+selector;}
 if(!selector&&element.matches('input[name="flight-pair"]'))selector='input[name="flight-pair"][value="'+CSS.escape(element.value)+'"]';
 if(!selector)for(const attribute of ['data-flight-query','data-flight-filter','data-flight-time','data-flight-sort','data-flight-show-results','data-flight-selected','data-flight-load-more'])if(element.hasAttribute(attribute)){selector='['+attribute+(element.getAttribute(attribute)?'="'+CSS.escape(element.getAttribute(attribute))+'"':'')+']';break;}
 const scroller=root.querySelector?.('#modal-body'),top=scroller?.contains(element)?element.getBoundingClientRect().top-scroller.getBoundingClientRect().top:null;
 return {element,selector,top};
}
function restoreFocus(reference,fallback,root=document){
 const element=reference?.element?.isConnected&&root.contains(reference.element)?reference.element:reference?.selector?root.querySelector(reference.selector):null;
 const target=element&&element.getClientRects().length&&!element.matches(':disabled')?element:fallback;
 if(target){if(!target.matches('button,input,select,a,[tabindex]'))target.tabIndex=-1;target.focus({preventScroll:true});}
}
function capturePageReturn(){
 const trigger=actionTrigger||document.activeElement,card=trigger?.closest('.hotel-card');
 pageReturn={focus:focusReference(trigger),y:scrollY,card:card?.id,top:card?.getBoundingClientRect().top,url:location.search};
}
function boundedHistoryStrings(value,{max=20,pattern=null}={}){
 if(!Array.isArray(value)||value.length>max)return null;
 const strings=[...new Set(value)];
 return strings.every(item=>typeof item==='string'&&item.length>0&&item.length<=120&&(!pattern||pattern.test(item)))?strings:null;
}
function filterHistorySnapshot(model){
 if(!model?.filters)return null;const f=model.filters;
 return {filters:{hotelId:f.hotelId,hotelIds:destinationIds(f),q:f.q,stars:[...f.stars],meals:[...f.meals],resorts:[...f.resorts],operators:[...f.operators],flight:[...f.flight],amenities:[...f.amenities],min:f.min,max:f.max,rating:f.rating,beach:f.beach,family:f.family,spa:f.spa},onlyFavorites:model.onlyFavorites===true,selectedDate:model.selectedDate||null};
}
function restoreFilterHistoryModel(value){
 if(!value||typeof value!=='object'||!value.filters||typeof value.filters!=='object'||typeof value.onlyFavorites!=='boolean')return null;
 const f=value.filters,stars=Array.isArray(f.stars)&&f.stars.length<=6&&f.stars.every(n=>Number.isInteger(n)&&n>=0&&n<=5)?[...new Set(f.stars)]:null;
 const meals=boundedHistoryStrings(f.meals),resorts=boundedHistoryStrings(f.resorts),operators=boundedHistoryStrings(f.operators),flight=boundedHistoryStrings(f.flight,{pattern:/^(charter|regular)$/}),amenities=boundedHistoryStrings(f.amenities,{pattern:/^(1|2|3|5|8):[1-9]\d*$/});
 const hotelId=Number.isSafeInteger(f.hotelId)&&f.hotelId>=0?f.hotelId:null,q=typeof f.q==='string'&&f.q.length<=200?f.q:null,min=Number.isFinite(f.min)&&f.min>=0&&f.min<=1e12?f.min:null,max=f.max===null?null:Number.isFinite(f.max)&&f.max>=0&&f.max<=1e12?f.max:NaN;
 const flags=['rating','beach','family','spa'];
 if(hotelId===null||q===null||stars===null||meals===null||resorts===null||operators===null||flight===null||amenities===null||min===null||Number.isNaN(max)||max!==null&&min>max||flags.some(key=>typeof f[key]!=='boolean'))return null;
 const selected=value.selectedDate===null?null:typeof value.selectedDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value.selectedDate)&&value.selectedDate>=state.search.from&&value.selectedDate<=state.search.to?value.selectedDate:null;
 if(value.selectedDate!==null&&selected===null)return null;
 return {filters:{hotelId,hotelIds:validIds(f.hotelIds||[]),q,stars,meals,resorts,operators:operators.filter(operatorLabel),flight,amenities,min,max,...Object.fromEntries(flags.map(key=>[key,f[key]]))},onlyFavorites:value.onlyFavorites,selectedDate:selected};
}
const boundedHistoryText=(value,fallback,max=120)=>typeof value==='string'&&value.length<=max?value:fallback;
function finishPageReturn(saved){
 requestAnimationFrame(()=>{
  if(uiHistoryOpen||$('#modal').open||filterDraft)return;
  if(saved&&saved.url===location.search){const card=saved.card?document.getElementById(saved.card):null;const y=card?scrollY+card.getBoundingClientRect().top-saved.top:saved.y;window.scrollTo({top:y,behavior:'instant'});}
  requestAnimationFrame(()=>{if(!uiHistoryOpen&&!uiHistoryClosing)history.scrollRestoration='auto';});
 });
}
function restorePageReturn(){
 const saved=pageReturn;pageReturn=null;if(saved)restoreFocus(saved.focus,$('#results'));
 if(uiHistoryClosing)pendingPageReturn=saved;else finishPageReturn(saved);
}
function providerHistoryRoute(type){return {type,key:selectedOffer?.key,scroll:$('#modal-body').scrollTop,...(type==='andromeda-flights'?{outbound:$('[name="andromeda-outbound"]:checked')?.value,inbound:$('[name="andromeda-return"]:checked')?.value}:{}),...(type==='anex-quote'?{choice:$('[name="anex-package-choice"]:checked')?.value}:{})};}
function uiRoute(){
 if(!homeFormOnly&&$('#filter-panel').classList.contains('open')){const budget=currentFilterBudgetEdit(filterDraft?.filters);return {type:'filters',draft:filterHistorySnapshot(filterDraft),budget:budget?{minText:budget.minText,maxText:budget.maxText}:null,sections:[...expandedFilterSections],scroll:$('#filter-panel').scrollTop,overviewScroll:Number($('#filter-panel').dataset.overviewScroll)||0};}
 if(inlineSearchPicker?.type==='guests')return {type:'inline-guests',draft:restoredGuestDraft(guestDraft)};
 if(inlineSearchPicker?.type==='budget')return {type:'inline-budget',minText:$('#budget-min').value,maxText:$('#budget-max').value};
 const type=modalType;
 if(!homeFormOnly&&['andromeda-flights','andromeda-verified','provider-application','anex-current','anex-additional','anex-quote','anex-application'].includes(type))return providerHistoryRoute(type);
 if(type==='departure')return {type,choice:departureChoice,query:$('#departure-query')?.value||''};
 if(type==='destination')return {type,choice:{country:destinationChoice?.country,resorts:[...(destinationChoice?.resorts||[])],hotelId:destinationChoice?.hotelId||0,hotelIds:destinationIds(destinationChoice)},countries:destinationCountryList,query:$('#destination-query')?.value||'',resolvedQuery:destinationResolvedQuery,expanded:destinationResortsExpanded,selectionExpanded:$('#destination-selection')?.open===true,limit:destinationHotelLimit,scroll:$('#modal-body').scrollTop};
 if(type==='child-age')return {type,guest:structuredClone(guestDraft),choice:{...ageChoice}};
 if(type==='guests')return {type,draft:{adults:guestDraft.adults,ages:[...(guestDraft.ages||[])]}};
 if(type==='nights')return {type,draft:{min:nightsDraft.min,max:nightsDraft.max,phase:nightsDraft.phase===1?1:0}};
 if(!homeFormOnly){
  if(type==='flights'){const o=flightDraft?.base,view=flightDraft?.ui?.snapshot(),focused=focusReference(document.activeElement,$('#modal')),focus=focused?.selector?{selector:focused.selector,top:focused.top}:null,scroll=$('#modal-body').scrollTop;if(o&&view)o.flightPickerState={view,focus,scroll};return {type,key:o?.key,flightChoiceId:flightDraft?.id,view,focus,scroll};}
  if(type==='selected-tour')return {type,key:selectedOffer?.key,reviewOpen:$('.application-review')?.open===true,scroll:$('#modal-body').scrollTop};
  if(type==='offer')return {type,key:selectedOffer?.key,flightChoiceId:selectedOffer?.flightChoiceId};
  if(type==='all-offers')return {type,id:offerView?.id,...(offerView?.withoutAnex?{withoutAnex:true}:{}),departure:offerView?.departure,flight:offerView?.flight,room:offerView?.room,meal:offerView?.meal,sort:offerView?.sort,open:[...(offerView?.open||[])],limits:{...(offerView?.limits||{})},filtersOpen:$('.offer-filter-disclosure')?.open===true,scroll:$('#modal-body').scrollTop};
  if(type==='hotel-details'&&hotelDetailsView?.restored&&!$('#hotel-room-count'))return {...hotelDetailsView.restored,type,id:hotelDetailsView.id};
  if(type==='hotel-details')return {type,offerKey:hotelOfferDraft?.key||'',id:Number($('.hotel-section-nav')?.dataset.hotelId)||null,meal:$('#hotel-room-meal')?.value||'',rooms:$$('.room-overview[open]').map(el=>el.dataset.room),more:$$('#modal-body .hotel-room-more[open]').map(el=>el.closest('[data-room]').dataset.room),scroll:$('#modal-body').scrollTop};
  if(type==='gallery')return {type,id:gallery.id,index:gallery.index};
 }
 if(type==='dates')return {type,source:dateContext?.source,draft:{from:dateDraft.from,to:dateDraft.to,phase:dateDraft.phase===1?1:0},month:calendarMonth,scroll:$('#modal-body').scrollTop};
 if(type==='meals')return {type,meals:[...mealDraft],query:$('#meal-query')?.value||'',scroll:$('#modal-body').scrollTop};
 if(type==='budget')return {type,minText:$('#budget-min')?.value||'',maxText:$('#budget-max')?.value||'',scroll:$('#modal-body').scrollTop};
 return {type};
}
function rememberUIRoute(){
 if(!uiHistoryOpen||uiHistoryClosing||handlingUIBack)return;
 const current=history.state,route=uiRoute();
 const snapshot=!homeFormOnly&&route.type==='anex-application'?anexApplicationReloadRecord():null;
 if(JSON.stringify(current?.[uiHistoryKey])===JSON.stringify(route)
  &&JSON.stringify(current?.[anexApplicationReloadKey]??null)===JSON.stringify(snapshot))return;
 const next={...current,[uiHistoryKey]:route};
 if(snapshot)next[anexApplicationReloadKey]=snapshot;else delete next[anexApplicationReloadKey];
 history.replaceState(next,'',location.href);
}
function enterUIHistory(){
 if(uiHistoryOpen)return;
 uiHistoryOpen=true;capturePageReturn();history.scrollRestoration='manual';
 if(!restoringUIHistory&&!uiHistoryClosing)history.pushState({...history.state,[uiHistoryKey]:{type:'pending'}},'',location.href);
}
function leaveUIHistory(fromHistory=false){
 if(!uiHistoryOpen)return;
 if(!fromHistory)rememberUIRoute();uiHistoryOpen=false;
 if(!fromHistory&&history.state?.[uiHistoryKey]){uiHistoryClosing=true;history.back();}
}
function restoreProviderHistoryRoute(route){
  const o=offerFromKey(route.key),view=retainedProviderView(o),provider=route.type.startsWith('anex-')?'anex':'andromeda';
  // History is a passive locator, never authority for a price or supplier request.
  if(o?.provider!==provider||!view||!view.type.startsWith(provider+'-'))return false;
  if(route.type==='provider-application'&&view.type!=='andromeda-verified'&&!(view.type==='andromeda-flights'&&view.result?.repricing?.enabled===true&&view.result?.state==='quote_verified'&&!view.pending)||route.type==='anex-application'&&view.type!=='anex-additional'&&!(view.type==='anex-quote'&&view.result?.state==='quote_verified'))return false;
  if(view.type==='andromeda-flights'){selectedOffer=view.offer;renderRealOffer();}
  if(!restoreProviderView(o))return false;
  if(modalType==='andromeda-flights'&&!view.pending&&view.result?.repricing?.enabled!==true)for(const [name,value] of [['andromeda-outbound',route.outbound],['andromeda-return',route.inbound]]){const input=$$('[name="'+name+'"]').find(el=>el.value===value);if(input){input.checked=true;rememberAndromedaFlightChoice(input);}}
  if(modalType==='anex-quote'&&!view.pending&&!view.error&&view.result?.repricing?.enabled!==true){const input=$$('[name="anex-package-choice"]').find(el=>el.value===route.choice);if(input){input.checked=true;retainedProviderView(o).choice=input.value;}}
  if(route.type==='provider-application')openAndromedaApplicationPreview();
  if(route.type==='anex-application')openAnexApplicationPreview();
  const methods=route.type==='anex-application'&&$('#messenger-methods');
  if(methods&&!methods.hidden)$('#modal-body').scrollTop=0;
  else if(Number.isFinite(route.scroll)&&route.scroll>=0)$('#modal-body').scrollTop=route.scroll;
  return true;
}
function reopenUIRoute(route){
 if(!route||typeof route!=='object')return false;
 const hotel=hotels.find(h=>h.id===route.id);
 switch(route.type){
 case 'filters':if(homeFormOnly||innerWidth>1100)return false;openFilters(route);break;
 case 'departure':openDeparture(route);break;
 case 'destination':openDestination(route);break;
 case 'child-age':{openGuests({draft:route.guest});const index=route.choice?.index;if(Number.isInteger(index)&&index>=0&&index<guestDraft.ages.length){$('[data-action="child-age"][data-index="'+index+'"]')?.focus({preventScroll:true});openChildAge(index,route.choice?.value);}break;}
 case 'guests':openGuests(route);break;
 case 'nights':openNights(route);break;
 case 'dates':openDates(route.source==='results'?'results':'form',route);if(Number.isFinite(route.scroll)&&route.scroll>=0)$('#modal-body').scrollTop=route.scroll;break;
 case 'meals':openMeals(route);break;
 case 'budget':openBudget(route);break;
 case 'inline-guests':
 case 'inline-budget':{
  if(!nextSearchForm||nextSearchForm.hidden)return false;
  const type=route.type.slice('inline-'.length);
  openInlineSearchPicker(type,nextSearchForm.querySelector('[data-action="'+type+'"]'),route);
  break;
 }
 default:return homeFormOnly?false:reopenResultRoute(route,hotel);
 }
 return true;
}
function reopenResultRoute(route,hotel){
 switch(route.type){
 case 'andromeda-flights':case 'andromeda-verified':case 'provider-application':case 'anex-current':case 'anex-additional':case 'anex-quote':case 'anex-application':{
  if(!restoreProviderHistoryRoute(route))return false;
  break;
 }
 case 'selected-tour':{
  if(!route.key||selectedOffer?.key!==route.key||blockingHotelAge(selectedTourHotel(selectedOffer),selectedOffer.ages))return false;
  if(terminalOfferQuote(selectedOffer)){renderRealOffer();break;}
  openLeadPreview();const review=$('.application-review');if(review&&typeof route.reviewOpen==='boolean')review.open=route.reviewOpen;if(Number.isFinite(route.scroll)&&route.scroll>=0)$('#modal-body').scrollTop=route.scroll;break;
 }
 case 'flights':{
  const o=offerFromKey(route.key),retained=selectedOffer?.key===route.key?selectedOffer:retainedProviderView(o)?.offer;
  if(!o||!retained||retained.raw!==o.raw)return false;
  if(terminalOfferQuote(retained)){selectedOffer=retained;renderRealOffer();break;}
  if(retained.loading||retained.flightsLoading||needsRefresh(retained)||!retained.variants?.length)return false;
  selectedOffer=retained;openFlightPicker(route);break;
 }
 case 'favorites':openFavorites();break;
 case 'hotel-details':{if(!hotel)return false;const choice=offerFromKey(route.offerKey);hotelOfferDraft=choice?.hotelId===hotel.id?{hotelId:hotel.id,key:choice.key}:null;openHotelDetails(hotel.id,route);break;}
 case 'all-offers':{
  if(!hotel)return false;openAllOffers(hotel.id,route);
  const filters=$('.offer-filter-disclosure');if(filters)filters.open=route.filtersOpen===true;
  if(Number.isFinite(route.scroll)&&route.scroll>=0)$('#modal-body').scrollTop=route.scroll;break;
 }
 case 'gallery':if(!hotel)return false;openGallery(hotel.id,Number.isInteger(route.index)&&route.index>=0&&route.index<hotel.photos.length?route.index:0);break;
 case 'offer':{
  const o=offerFromKey(route.key);if(!o)return false;
  const retained=selectedOffer?.key===route.key?selectedOffer:retainedProviderView(o)?.offer;
  selectedOffer=retained&&!retained.loading&&!retained.flightsLoading?retained:{...o,quoteError:needsRefresh(o)?'':'Проверьте актуальность тура, чтобы продолжить выбор.'};
  renderRealOffer();break;
 }
 case 'about':$('[data-action="about"]').click();break;
 default:return false;
 }
 return true;
}
function restoreHistoryView(route){
 // Let the browser finish its history/document transition before changing the
 // top layer or focus. This also captures the restored page position correctly.
 requestAnimationFrame(()=>{
  if(uiHistoryOpen||JSON.stringify(history.state?.[uiHistoryKey])!==JSON.stringify(route))return;
  restoringUIHistory=true;const restored=reopenUIRoute(route);restoringUIHistory=false;
  if(!restored){const next={...history.state};delete next[uiHistoryKey];history.replaceState(next,'',location.href);}
  updateURL();
 });
}
addEventListener('popstate',e=>{
 if(uiHistoryClosing){uiHistoryClosing=false;const saved=pendingPageReturn;pendingPageReturn=null;updateURL();if(uiHistoryOpen){history.pushState({...history.state,[uiHistoryKey]:uiRoute()},'',location.href);}else finishPageReturn(saved);return;}
 if(uiHistoryOpen){
  if($('#modal').open&&modalHistory.length){handlingUIBack=true;modalBack();handlingUIBack=false;history.pushState({...history.state,[uiHistoryKey]:uiRoute()},'',location.href);}
  else if(!homeFormOnly&&$('#filter-panel').classList.contains('filter-detail-open')){handlingUIBack=true;setFilterSectionOpen($('.filter-operator-group'),false);handlingUIBack=false;history.pushState({...history.state,[uiHistoryKey]:uiRoute()},'',location.href);}
  else if($('#modal').open)closeModal({fromHistory:true});
  else if(inlineSearchPicker)closeInlineSearchPicker({focus:true,fromHistory:true});
  else if(!homeFormOnly)closeFilters({fromHistory:true});
  updateURL();return;
 }
 if(e.state?.[uiHistoryKey]){restoreHistoryView(e.state[uiHistoryKey]);return;}
 updateURL();
});
function updateModalBack(){
 const previous=modalHistory.at(-1),button=$('#modal-back');button.hidden=!previous;
 const labels={'hotel-details':'К отелю','all-offers':'К вариантам тура',offer:'К деталям тура',flights:'К перелётам',gallery:'К фотографиям',favorites:'В избранное','selected-tour':'К выбранному туру'};
 const label=labels[previous?.type]||'Назад';
 button.setAttribute('aria-label',label);button.title=previous?label+': '+previous.title:label;
 $('#modal-back-label').textContent=label;
}
function captureModalStep(m){
 const roomKey=modalType==='hotel-details'&&(['continue-hotel-offer','offer','anex-application-preview','anex-package-quote'].includes(actionTrigger?.dataset.action)||!actionTrigger&&hotelOfferCheckActive(selectedOffer?.key))?(actionTrigger?.dataset.key||hotelOfferDraft?.key):null;
 const returningRoom=roomKey&&$$('#modal-body [data-action="select-hotel-offer"]').find(row=>row.dataset.key===roomKey);
 const title=$('#modal-title').textContent,kicker=$('#modal-kicker').textContent;
 const body=$('#modal-body'),currentHTML=body.innerHTML;
 const cards=modalType==='hotel-details'?body.querySelector('.hotel-room-cards'):null;
 let bodyHTML=currentHTML,roomDisclosure=null;
 // Return rebuilds current prices from inventory. Save the shell and disclosures without replaying old price rows.
 if(cards?.firstChild){
  bodyHTML=currentHTML.replace(cards.outerHTML,()=>cards.cloneNode(false).outerHTML);
  if(bodyHTML!==currentHTML)roomDisclosure={openRooms:[...cards.querySelectorAll('.room-overview[open],article.hotel-room-card')].map(room=>room.dataset.room),
   expandedMore:[...cards.querySelectorAll('.hotel-room-more[open]')].map(more=>more.closest('[data-room]').dataset.room)};
 }
 return {type:modalType,title,kicker,body:bodyHTML,footer:$('#modal-footer').innerHTML,footerHidden:$('#modal-footer').hidden,className:m.className,scroll:body.scrollTop,gallery:{...gallery},offer:selectedOffer,route:uiRoute(),focus:focusReference(returningRoom||actionTrigger||document.activeElement,m),...(roomDisclosure?{roomDisclosure}:{})};
}
function restoreModalStepSnapshot(previous){
 $('#modal').className=previous.className;$('#modal-footer').innerHTML=previous.footer;$('#modal-footer').hidden=previous.footerHidden;gallery=previous.gallery;
 // Offer and room lists are passive views: returning must not undo chosen flights.
 if(!['all-offers','hotel-details'].includes(previous.type))selectedOffer=previous.offer;
 updateModalBack();syncDestinationViewport();
}
function restoreHotelDetailStep(previous){
  const id=Number($('.hotel-section-nav')?.dataset.hotelId),h=hotels.find(h=>h.id===id);
  hotelDetailsView?.syncPhotos?.(h);
  const trigger=previous.focus?.element;
  if(trigger?.dataset?.action==='hotel-gallery'){
   const src=trigger.querySelector('img')?.getAttribute('src');
   const tile=src&&$$('.hotel-profile-photo').find(button=>button.querySelector('img')?.getAttribute('src')===src);
   previous.focus={...previous.focus,element:tile||$('.hotel-all-photos'),selector:''};
  }
  const inventory=hotelOffers(h),meal=$('#hotel-room-meal')?.value||'';
  const openRooms=previous.roomDisclosure?.openRooms??$$('.room-overview[open],article.hotel-room-card').map(room=>room.dataset.room);
  const expandedMore=previous.roomDisclosure?.expandedMore??$$('.hotel-room-more[open]').map(more=>more.closest('[data-room]').dataset.room);
  renderHotelRooms(id,meal&&inventory.some(o=>o.meal===meal)?meal:'',openRooms,inventory,{expandedMore,preferredOfferKey:previous.focus?.element?.dataset?.key});
  for(const room of $$('.hotel-room-card[data-room]'))if(expandedMore.includes(room.dataset.room)){const more=room.querySelector('.hotel-room-more');if(more)more.open=true;}
  const returningOffer=previous.focus?.selector?$('#modal-body').querySelector(previous.focus.selector):null;
  if(returningOffer?.matches('[data-action="offer"],[data-action="select-hotel-offer"]'))returningOffer.closest('.hotel-room-more')?.setAttribute('open','');
}
function restoreModalStepFocus(previous){
 const modalBody=$('#modal-body');restoreFocus(previous.focus,$('#modal-title'),$('#modal'));modalBody.scrollTop=previous.scroll;
 if(Number.isFinite(previous.focus?.top)&&modalBody.contains(document.activeElement)){const top=document.activeElement.getBoundingClientRect().top-modalBody.getBoundingClientRect().top;modalBody.scrollTop+=top-previous.focus.top;}
 // Selecting a room moves its action and can reveal a new footer. Keep the
 // saved position unless the focused action would sit behind the tabs or footer.
 const active=document.activeElement;
 if(previous.type==='hotel-details'&&active?.dataset?.action==='select-hotel-offer'&&modalBody.contains(active)){
  const body=modalBody.getBoundingClientRect(),button=active.getBoundingClientRect();
  const top=Math.max(body.top,modalBody.querySelector('.hotel-section-nav')?.getBoundingClientRect().bottom??body.top);
  if(button.bottom>body.bottom)modalBody.scrollTop+=Math.ceil(button.bottom-body.bottom)+8;
  else if(button.top<top)modalBody.scrollTop-=Math.ceil(top-button.top)+8;
 }
}
function showModal(type,title,kicker,body,wide=false,deferOpen=false){
 closeInlineSearchPicker({handoff:true});
 if(!homeFormOnly&&type!=='hotel-details')cancelHotelOfferCheck();
 hotelRoomObserver?.disconnect();hotelRoomObserver=null;const m=$('#modal'),newStep=!m.open||modalType!==type;
 if(!m.open){modalHistory.length=0;enterUIHistory();}
 else if(!restoringModal&&modalType!==type){modalHistory.push(captureModalStep(m));}
 modalType=type;updateModalBack();m.className=type==='gallery'?'gallery-dialog':wide?'wide-dialog':type==='dates'?'dates-dialog':'';$('#modal-title').textContent=title;$('#modal-kicker').textContent=kicker;m.classList.toggle('form-picker', ['departure','destination','destination-replace','dates','nights','guests','child-age','meals','budget'].includes(type));$('#modal-body').innerHTML=body;$('#modal-footer').innerHTML='';$('#modal-footer').hidden=true;
 // Reset scroll once the real content is mounted. A write to the empty
 // dialog can force a synchronous layout before showModal measures it.
 const reveal=()=>{
  // Lock the page before the native dialog computes its first layout.
  document.body.style.overflow='hidden';
  if(!m.open)m.showModal();
  m.scrollTop=0;$('#modal-body').scrollTop=0;
  delete m.dataset.quoteExpired;syncDestinationViewport();
  if(newStep&&!restoringModal)$('#modal-title').focus({preventScroll:true});
  queueMicrotask(rememberUIRoute);if(!homeFormOnly)queueMicrotask(refreshProviderQuoteExpiry);
 };
 if(deferOpen)return reveal;
 reveal();
}
function closeModal({fromHistory=false}={}){
 if(!homeFormOnly)cancelHotelOfferCheck();
 selectionGeneration++;calendarRequest?.abort();calendarObserver?.disconnect();hotelRoomObserver?.disconnect();hotelRoomObserver=null;cancelDestinationLookup();
 const m=$('#modal');if(!m.open)return;
 clearTimeout(providerQuoteExpiryTimer);leaveUIHistory(fromHistory);modalType='';hotelOfferDraft=null;destinationPending=null;modalHistory.length=0;m.close();syncDestinationViewport();document.body.style.overflow=$('#filter-panel').classList.contains('open')?'hidden':'';
 if(!homeFormOnly)renderResultCards(renderedResultItems,{selectionOnly:true});
 restorePageReturn();
 if(!homeFormOnly&&['anex','andromeda','tourvisor'].includes(selectedOffer?.provider))refreshProviderQuoteExpiry();
}
function restoreFormPicker(previous){
 if(previous.type==='guests')renderGuests();
 if(previous.type==='destination'){$('#destination-query').value=previous.route?.query||'';renderDestination();}
}
function modalBack(renderSelectedTour=null){
 if(!homeFormOnly)cancelHotelOfferCheck();
 if(!homeFormOnly&&modalType==='flights')uiRoute();
 let previous=modalHistory.pop();
 if(!homeFormOnly){
  while(previous&&['andromeda-flights','anex-current'].includes(previous.type)&&retainedProviderView(previous.offer)?.type!==previous.type)previous=modalHistory.pop();
  if(!previous){if(window.V2_CONFIG?.search3ContactMode==='messenger-only'&&modalType==='selected-tour'&&selectedOffer)renderRealOffer();return;}
  if(['selected-tour','flights'].includes(previous.type)&&terminalOfferQuote(previous.offer)){
   selectedOffer=previous.offer;restoringModal=true;renderRealOffer();restoringModal=false;rememberUIRoute();return;
  }
  restoringModal=true;
  if(previous.type==='selected-tour'&&renderSelectedTour){
   gallery=previous.gallery;
   try{renderSelectedTour();}finally{restoringModal=false;}
   $('#modal-title').focus({preventScroll:true});rememberUIRoute();return true;
  }
 }else{
  if(!previous)return;
  restoringModal=true;
 }
 showModal(previous.type,previous.title,previous.kicker,previous.body,previous.className==='wide-dialog');
 restoreModalStepSnapshot(previous);
 if(homeFormOnly){
  restoringModal=false;restoreFormPicker(previous);restoreModalStepFocus(previous);syncDestinationViewport();rememberUIRoute();
  return;
 }
 if(previous.type==='offer')renderRealOffer();
 if(previous.type==='flights')openFlightPicker(previous.route);
 if(['andromeda-flights','andromeda-verified','anex-current','anex-additional','anex-quote','provider-application','anex-application'].includes(previous.type)){
  restoreProviderView(selectedOffer);
  if(previous.type==='provider-application')openAndromedaApplicationPreview();
  if(previous.type==='anex-application')openAnexApplicationPreview();
 }
 restoreFormPicker(previous);
 if(previous.type==='hotel-details')restoreHotelDetailStep(previous);
 restoringModal=false;if(previous.type==='all-offers'&&offerView)renderOfferList();if(previous.type==='favorites')renderFavorites();if(previous.type==='selected-tour'){if(window.V2_CONFIG?.search3ContactMode==='messenger-only')bindMessenger();else window.AnyTourPrototypeLead.bind(selectedOffer);}
 restoreModalStepFocus(previous);syncDestinationViewport();
 syncHotelSectionNavigation();refreshProviderQuoteExpiry();rememberUIRoute();
}
$('#modal').addEventListener('cancel',e=>{e.preventDefault();cancelPicker();});
$('#modal').addEventListener('click',e=>{if(e.target===$('#modal')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeModal()}});
let calendarHotels=[],calendarObservations=[],calendarRequest=null,calendarObserver=null,calendarMobile=null,calendarLoads=new Map(),calendarBasePrices=new Map(),calendarMonthPrices=new Map(),calendarPriceContext=null,calendarOpeningAnchor=null;
// Initial price notices may change the calendar height. User interaction owns
// the view as soon as scrolling, focus or a picker action starts.
for(const event of ['pointerdown','wheel','touchstart','keydown','focusin'])$('#modal').addEventListener(event,()=>{calendarOpeningAnchor=null;},{capture:true,passive:true});
$('#modal-body').addEventListener('scroll',()=>{if(calendarOpeningAnchor&&Math.abs($('#modal-body').scrollTop-calendarOpeningAnchor.scroll)>1)calendarOpeningAnchor=null;},{passive:true});
let dateContext=null,datePrices=new Map(),mealDraft=[];
function budgetLabel(f){return f.max===null?(f.min?'От '+money(f.min):'Без ограничений'):f.min?`${money(f.min)} — ${money(f.max)}`:'До '+money(f.max);}
const budgetText=()=>budgetLabel(state.filters);
function createDateContext(source='form'){
 const s=source==='results'?state.search:draft,filters=structuredClone(state.filters);
 if(source==='form'&&draftDestination){filters.resorts=[...draftDestination.resorts];filters.hotelId=draftDestination.hotelId;filters.hotelIds=destinationIds(draftDestination);filters.q='';}else if(s.country!==state.search.country){filters.resorts=[];filters.hotelId=0;filters.hotelIds=[];filters.q='';}
 return {source,search:structuredClone(s),filters};
}
const dateContextLabel=s=>`Вылет: ${s.origin} · ${guestsText(s)} · ${durationText(s)}`;
function calendarScope(ctx){
 const place={country:ctx.search.country,hotelId:ctx.filters.hotelId,hotelIds:destinationIds(ctx.filters),resorts:ctx.filters.resorts};
 return {destination:destinationLabel(place),fullDestination:destinationLabel(place,true),filters:filterChipData({filters:ctx.filters}).filter(chip=>!['hotelId','hotelIds','resorts'].includes(chip.key))};
}
const calendarSourceLabel=()=>data.scenario==='live'?'Цены из прошлых поисков · уточняются':data.scenario==='snapshot'?'Снимок 23.09 · без обновления':data.scenario==='recorded'?(hotels.some(h=>h.offers?.some(o=>o.recordingKind==='demo'))?'Демонстрационная запись':'Цена из загруженной записи'):'Демонстрационная цена';
function renderCalendarScope(){
 const ctx=dateContext,scope=calendarScope(ctx),node=$('.calendar-context');if(!node)return;
 if(omitCalendarPrices){
  const route=ctx.search.origin+' → '+scope.destination;
  const details=[route,guestsText(ctx.search),...scope.filters.map(chip=>chip.label)];
  node.innerHTML='<p class="picker-caption">'+esc(details.join(' · '))+'</p>';
  return;
 }
 node.innerHTML=`<p class="picker-caption">${esc(dateContextLabel(ctx.search))}</p>`+((destinationIds(ctx.filters).length||ctx.filters.resorts.length||scope.filters.length)?`<p class="picker-caption">Цены: ${esc(scope.destination)}${scope.filters.length?' · '+scope.filters.map(chip=>esc(chip.label)).join(' · '):''}</p>`:'');
}
function draftTripChanged(){
 const place=currentDraftDestination();
 return searchKey(draft)!==searchKey(state.search)||destinationIds(place).join('|')!==destinationIds(state.filters).join('|')
  ||JSON.stringify(place.resorts)!==JSON.stringify(state.filters.resorts);
}
function mealPreviewModel(){
 const changed=draftTripChanged();
 if(!state.hasSearched||changed||responseFor(state.search).phase==='error')return null;
 return {...appliedFilterModel(),filters:{...pickerFilters(),meals:[...mealDraft]}};
}
function updateMealCounts(){
 if(homeFormOnly)return;
 const model=mealPreviewModel(),rows=$$('.meal-option'),selectedInventory=model?{count:null}:null,counts=model?countFacetOptions(model,'meals',rows.map(row=>row.querySelector('input').value).filter(Boolean),selectedInventory):null;
 rows.forEach(row=>{row.querySelector('.meal-hotel-count')?.remove();if(!model)return;const value=row.querySelector('input').value,count=value?counts.get(value):countMatchingHotels({...model,filters:{...model.filters,meals:[]}});row.insertAdjacentHTML('beforeend',`<span class="meal-hotel-count" aria-label="${hotelCountText(count)}">${count}</span>`);});
 return selectedInventory?.count;
}
function updateMealPicker(selectedCount=null,queryOnly=false){
 const query=($('#meal-query')?.value||'').trim().toLocaleLowerCase('ru-RU');let visible=0;
 $$('.meal-option').forEach(row=>{
  const value=row.querySelector('input').value,label=value&&mealFilterLabel(value);
  const code=row.querySelector('small')?.textContent.toLowerCase();
  row.hidden=!!label&&!label.toLocaleLowerCase('ru-RU').includes(query)&&code!==query;
  if(label&&!row.hidden)visible++;
 });
 $('#meal-no-match').hidden=visible>0;
 if($('#meal-clear-query'))$('#meal-clear-query').hidden=!query;
 if(queryOnly)return;
 $('#meal-selection-status').textContent=mealDraft.map(mealFilterLabel).join(' · ')||'Любое питание';
 const model=mealPreviewModel(),preview=$('#meal-result-preview');
 preview.classList.remove('meal-preview-empty');
 if(homeFormOnly||!model){preview.textContent='Любой выбранный вариант';return;}
 const count=selectedCount??countMatchingHotels(model),complete=responseFor(state.search).phase==='complete';
 preview.textContent=count?`${hotelCountText(count)} · по загруженной выдаче`:complete?'Нет отелей с таким питанием и остальными условиями.':'В загруженной части выдачи пока нет подходящих отелей.';
 preview.classList.toggle('meal-preview-empty',count===0);
}
function openMeals(restore=null){
 const restoredMeals=boundedHistoryStrings(restore?.meals);
 mealDraft=restoredMeals??[...pickerFilters().meals];
 const choices=[...new Set([...Object.keys(mealNames),...mealDraft])].sort(compareMealLabels);
 showModal('meals','Питание','УСЛОВИЯ ТУРА',`<p class="modal-intro">Можно выбрать несколько вариантов.</p><div class="meal-search">${icon('search')}<label><span class="sr-only">Найти тип питания</span><input id="meal-query" type="search" placeholder="Найти тип питания" autocomplete="off"></label><button type="button" id="meal-clear-query" class="text-button" data-action="clear-meal-query" hidden>Сбросить поиск</button></div><div class="meal-options">${[['','Любое питание'],...choices.map(m=>[m,mealFilterLabel(m)])].map(([v,label])=>`<label class="meal-option"><input type="checkbox" data-meal-choice value="${esc(v)}" ${v?mealDraft.includes(v)?'checked':'':!mealDraft.length?'checked':''}><span><strong>${esc(label)}</strong>${v?`<small>${esc({'Всё включено':'AI','Ультра всё включено':'UAI','Завтраки':'BB','Полупансион':'HB','Полный пансион':'FB','Без питания':'RO'}[v]||'')}</small>`:''}</span></label>`).join('')}</div><p id="meal-no-match" class="meal-no-match" hidden>Такого названия нет. Попробуйте другое или сбросьте поиск.</p>`);
 $('#modal').classList.add('meals-dialog');$('#modal-footer').hidden=false;$('#modal-footer').innerHTML='<div class="meal-result-summary" role="status" aria-live="polite"><strong id="meal-result-preview"></strong><span id="meal-selection-status"></span></div><button class="primary picker-apply" data-action="apply-meals">Применить</button>';
 if($('#meal-query'))$('#meal-query').value=boundedHistoryText(restore?.query,'');
 updateMealPicker(updateMealCounts());
 if(Number.isFinite(restore?.scroll)&&restore.scroll>=0)$('#modal-body').scrollTop=restore.scroll;
}
function parseBudgetAmount(value,empty){
 const text=String(value).trim();if(!text)return empty;
 if(!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)$/.test(text))return NaN;
 const n=Number(text.replace(/[ \u00a0\u202f]/g,''));return Number.isSafeInteger(n)?n:NaN;
}
function readBudgetFields(low,high){
 const min=parseBudgetAmount(low.value,0),max=parseBudgetAmount(high.value,null);
 const invalidMin=!Number.isFinite(min)||min<0,invalidMax=max!==null&&(!Number.isFinite(max)||max<0||!invalidMin&&min>max);
 return {min,max,invalidMin,invalidMax,valid:!invalidMin&&!invalidMax};
}
function readBudget(){return readBudgetFields($('#budget-min'),$('#budget-max'));}
function budgetErrorText(budget){return budget.valid?'':budget.invalidMin?'Введите целую сумму в рублях без точки и запятой.':!Number.isFinite(budget.max)||budget.max<0?'Введите целую сумму в рублях без точки и запятой.':'Сумма «До» должна быть не меньше суммы «От».';}
function updateBudgetPreview(){
 if(modalType!=='budget'&&inlineSearchPicker?.type!=='budget')return;
 const budget=readBudget(),{min,max,valid}=budget,preview=$('#budget-preview'),recovery=$('#budget-recovery'),apply=$('[data-action="apply-budget"]');
 $('#budget-min').setAttribute('aria-invalid',String(budget.invalidMin));$('#budget-max').setAttribute('aria-invalid',String(budget.invalidMax));
 $('#budget-error').textContent=budgetErrorText(budget);
 const summary=$('#budget-summary');
 if(summary)summary.textContent=valid?budgetLabel(budget):budgetErrorText(budget);
 const priceScope=$('#budget-price-note');
 priceScope.textContent='Цены и наличие уточняются при выборе тура.';
 apply.disabled=!valid;recovery.hidden=true;apply.textContent='Применить бюджет';
 $$('[data-action="budget-preset"]').forEach(button=>{const selected=valid&&min===0&&(button.dataset.value===''?max===null:max===Number(button.dataset.value));button.classList.toggle('active',selected);button.setAttribute('aria-pressed',String(selected));});
 if(!valid){preview.textContent='Исправьте сумму, чтобы увидеть варианты.';return;}
 const changed=draftTripChanged();
 if(homeFormOnly||!state.hasSearched||changed){preview.textContent='Количество отелей появится после поиска с новыми условиями поездки.';return;}
 const model={...appliedFilterModel(),filters:{...pickerFilters(),min,max}};
 const response=responseFor(state.search),finished=response.phase==='complete'&&!response.hotelProfiles;
 const canSuggest=max!==null&&(finished||response.currentInventory&&response.phase!=='error')&&response.hotelProfiles!=='loading'&&!$('.search-submit').disabled;
 const budgetPreview={count:null,infantPriceUnconfirmed:false,
  needsInfantPrice:offer=>unknownInfantCharge(offer)&&!offer.cached};
 const minimum=canSuggest?minimumHotelOfferTotal(model,null,budgetPreview):null;
 const count=budgetPreview.count??countMatchingHotels({...model,acceptPrice(_total,offer){
  budgetPreview.infantPriceUnconfirmed||=budgetPreview.needsInfantPrice(offer);
  return true;
 }});
 if(!count&&response.hotelProfiles==='loading'){preview.textContent='Загружаем данные отелей. Количество появится по мере загрузки.';return;}
 const incomplete=!count&&searchDeliveryIncomplete(response);
 preview.textContent=count?`${hotelCountText(count)} в этом бюджете · по загруженной выдаче`:incomplete
  ?'В загруженной части выдачи пока нет отелей в этом бюджете.'
  :'В этом бюджете нет отелей с выбранными условиями.';
 if(count){
  apply.textContent=`Применить · ${hotelCountText(count)}`;
  if(budgetPreview.infantPriceUnconfirmed)priceScope.textContent='Доплата за младенца уточняется. Итог может измениться при выборе тура.';
 }
 const canRecover=!count&&minimum!==null&&minimum>max;
 if(finished&&incomplete&&!canRecover){
  priceScope.textContent='Получены не все предложения. В загруженной части выдачи пока нет отелей в этом бюджете.';
  preview.textContent='';
 }
 if(canRecover){
  const ceiling=Math.ceil(minimum);
  preview.textContent=budgetPreview.infantPriceUnconfirmed
   ?'Ближайшая цена из выдачи — '+money(minimum)+'. Доплата за младенца уточняется.'
   :'Ближайшая цена среди загруженных туров с вашими условиями — '+money(minimum)+'.';
  recovery.dataset.value=ceiling;recovery.textContent=`Показать отели до ${money(ceiling)}`;recovery.hidden=false;
 }
}
function openBudget(restore=null){
 showModal('budget','Бюджет','',budgetPickerFields(restore));
 pickerSummary('budget','<small>Бюджет за весь тур и всех туристов</small>','Применить бюджет');updateBudgetPreview();
 if(Number.isFinite(restore?.scroll)&&restore.scroll>=0)$('#modal-body').scrollTop=restore.scroll;
}
function budgetPickerFields(restore){
 const minText=boundedHistoryText(restore?.minText,pickerFilters().min?String(pickerFilters().min):'',32),maxText=boundedHistoryText(restore?.maxText,String(pickerFilters().max??''),32);
 return `<div class="form-row"><label>От, ₽<input type="text" inputmode="numeric" class="input" id="budget-min" placeholder="Без минимума" value="${esc(minText)}" aria-describedby="budget-error"></label><label>До, ₽<input type="text" inputmode="numeric" class="input" id="budget-max" placeholder="Без максимума" value="${esc(maxText)}" aria-describedby="budget-error"></label></div><p class="error-text" id="budget-error" role="alert"></p><div class="budget-presets">${[150000,200000,null].map(n=>`<button type="button" class="chip" data-action="budget-preset" data-value="${n??''}" aria-pressed="false">${n===null?'Без ограничений':'До '+money(n)}</button>`).join('')}</div><div class="budget-feedback"><p id="budget-preview" role="status" aria-live="polite"></p><button type="button" class="text-button" id="budget-recovery" data-action="budget-adjust-max" hidden></button></div><p class="budget-price-note" id="budget-price-note">Цены и наличие уточняются при выборе тура.</p>`;
}

function prepareDatePicker(source,restore){
 calendarOpeningAnchor=null;
 dateContext=createDateContext(source);const s=dateContext.search,selectedDay=source==='results'?state.selectedDate:draftSelectedDate();
 const restoredDraft=restore?.draft&&typeof restore.draft==='object'?{from:String(restore.draft.from||''),to:String(restore.draft.to||''),phase:restore.draft.phase===1?1:0}:null;
 dateDraft=restoredDraft&&!dateRangeError(restoredDraft)?restoredDraft:{from:selectedDay||s.from,to:selectedDay||s.to,phase:0};
 const firstMonth=startDay.slice(0,7)+'-01',lastMonth=endDay.slice(0,7)+'-01',restoredMonth=String(restore?.month||'');
 datePrices=new Map();calendarLoads=new Map();calendarHotels=[];calendarObservations=[];calendarBasePrices=new Map();calendarMonthPrices=new Map();calendarPriceContext=null;calendarMonth=/^\d{4}-\d{2}-01$/.test(restoredMonth)&&restoredMonth>=firstMonth&&restoredMonth<=lastMonth?restoredMonth:dateDraft.from.slice(0,7)+'-01';
}
function openDates(source='form',restore=null){
 prepareDatePicker(source,restore);
 showModal('dates','Даты вылета','',`<div class="date-choice-tools"><strong id="date-selection-label"></strong><p id="date-selection-hint" aria-live="polite"></p><div class="calendar-context"></div><span data-calendar-load-status hidden></span><div class="calendar-legend" role="status" hidden><span></span></div>${omitCalendarPrices?'':`<p class="picker-caption calendar-units">${esc(calendarPriceUnits(dateContext.search,true))}</p>`}</div><div id="date-calendar"></div>`);
 renderCalendarScope();
 $('#modal-footer').hidden=false;$('#modal-footer').innerHTML=`<div class="date-footer">${omitCalendarPrices?'':`<p class="picker-caption date-missing-price">— цена на эту дату пока неизвестна.</p><div id="date-selection-price" class="date-selection-price" aria-live="polite"></div><p class="picker-caption date-source">${esc(calendarSourceLabel())}</p>`}<p class="error-text" id="date-error" role="alert"></p><button class="primary picker-apply" data-action="apply-dates"></button></div>`;
 if(!omitCalendarPrices)refreshCalendarPriceCache();
 renderDateCalendar();
 syncCalendarViewport();revealCalendarMonth(!restore);loadCalendarPrices();
}
function syncCalendarViewport(){
 const modal=$('#modal'),tools=$('.date-choice-tools'),expanded=innerWidth<=760&&!!$('.calendar-scope')?.open;
 tools.classList.toggle('scope-expanded',expanded);
 if(innerWidth<=760&&!expanded)modal.style.setProperty('--calendar-context-height',tools.offsetHeight+12+'px');
 else modal.style.removeProperty('--calendar-context-height');
}
function revealCalendarMonth(revealSelection=false,preserveOpening=false){
 const body=$('#modal-body'),month=$(`#date-calendar [data-month="${calendarMonth}"]`);
 if(preserveOpening){
  const anchor=calendarOpeningAnchor;
  if(!anchor||innerWidth<=760||modalType!=='dates'||anchor.context!==dateContext||anchor.from!==dateDraft.from||anchor.to!==dateDraft.to||anchor.month!==calendarMonth||Math.abs(body.scrollTop-anchor.scroll)>1){calendarOpeningAnchor=null;return;}
 }
 if(innerWidth>760){
  if(!preserveOpening)body.scrollTop=0;
  // Keep the initial selection visible through price/footer geometry changes,
  // only while the user has not taken ownership of the scroll or focus.
  const view=body.getBoundingClientRect(),selected=revealSelection&&view.bottom>view.top?$(`#date-calendar [data-date="${dateDraft.from}"]:not(:disabled)`):null;
  if(selected){const day=selected.getBoundingClientRect();if(day.bottom>view.bottom-12)body.scrollTop+=day.bottom-view.bottom+12;}
  calendarOpeningAnchor=selected?{context:dateContext,from:dateDraft.from,to:dateDraft.to,month:calendarMonth,scroll:body.scrollTop}:null;
  return;
 }
 if($('.calendar-scope')?.open)return;
 if(month){
  const tools=$('.date-choice-tools'),pinned=tools.offsetHeight&&getComputedStyle(tools).position==='sticky';
  body.scrollTop=Math.max(0,body.scrollTop+month.getBoundingClientRect().top-body.getBoundingClientRect().top-(pinned?tools.offsetHeight:0)-12);
  // In the single-column short layout, the month heading alone can fill the viewport.
  if(revealSelection&&!pinned){
   const selected=month.querySelector(`[data-date="${dateDraft.from}"]:not(:disabled)`);
   if(selected){
    const overflow=selected.getBoundingClientRect().bottom-body.getBoundingClientRect().bottom;
    if(overflow>0)body.scrollTop+=overflow+8;
   }
  }
 }
}
function calendarPriceInventory(hotelRows,observationRows,ctx=dateContext){
 const prices=new Map(),s={...ctx.search,from:startDay,to:endDay},f=ctx.filters;
 const add=(day,price)=>{if(day>=startDay&&day<=endDay&&Number.isFinite(price)&&price>0)prices.set(day,Math.min(prices.get(day)??Infinity,price));};
 // Snapshot the source membership before offer access: preserve the previous
 // spread semantics for sparse/inherited arrays and mid-scan source growth.
 for(const h of [...hotelRows])for(const o of hotelOffers(h,{search:s,filters:f,selectedDate:null,onlyFavorites:false,sort:false}))add(o.day,o.total);
 if(data.observationScopeSupported(s,f))for(const point of observationRows)add(point.date,point.price);
 return prices;
}
function applyCalendarPriceInventories(){
 datePrices.clear();
 for(const prices of [calendarBasePrices,...calendarMonthPrices.values()])for(const [day,price]of prices)datePrices.set(day,Math.min(datePrices.get(day)??Infinity,price));
}
function prepareCalendarBasePrices(ctx){
 calendarPriceContext=ctx;calendarBasePrices=calendarPriceInventory(hotels,[],ctx);calendarMonthPrices=new Map();applyCalendarPriceInventories();
}
function refreshCalendarPriceCache(){
 const prices=calendarPriceInventory([...hotels,...calendarHotels],calendarObservations,dateContext);datePrices.clear();for(const [day,price]of prices)datePrices.set(day,price);
 if(!calendarHotels.length&&!calendarObservations.length){calendarPriceContext=dateContext;calendarBasePrices=new Map(prices);calendarMonthPrices=new Map();}
}
function calendarPrice(day){return omitCalendarPrices?null:datePrices.get(day)??null;}
function monthFrame(month){
 const date=dateObj(month),first=(date.getUTCDay()+6)%7,count=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate(),heading=formatDate(monthFormatter,date);
 const prices=Array.from({length:count},(_,i)=>{const d=month.slice(0,8)+String(i+1).padStart(2,'0');return d>=startDay&&d<=endDay?calendarPrice(d):null}),cheapest=minimumKnownPrice(prices);
 let days='<span></span>'.repeat(first);
 for(let n=1;n<=count;n++){const day=month.slice(0,8)+String(n).padStart(2,'0'),valid=day>=startDay&&day<=endDay,price=prices[n-1];days+=`<button class="month-day ${price!==null&&price===cheapest?'is-cheap':''}" data-action="day-pick" data-date="${day}" ${!valid?'disabled':''} aria-label="${dateLong(day)}${price!==null?', от '+money(price):valid&&!omitCalendarPrices?', цена пока неизвестна':''}"><span>${n}</span><small>${price!==null?shortAmount(price,true):valid&&!omitCalendarPrices?'—':''}</small></button>`;}
 return `<section class="calendar-month" data-month="${month}"><h3>${heading.charAt(0).toUpperCase()+heading.slice(1)}</h3><div class="month-grid">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d=>`<span class="weekday">${d}</span>`).join('')}${days}</div></section>`;
}
function renderDateCalendar(){
 const host=$('#date-calendar'),active=document.activeElement,focus=active?.matches('[data-action="month-prev"],[data-action="month-next"]')?focusReference(active,host):null;
 calendarMobile=innerWidth<=760;
 const months=[],first=startDay.slice(0,7)+'-01',last=endDay.slice(0,7)+'-01',next=dateObj(calendarMonth);next.setUTCMonth(next.getUTCMonth()+1);
 if(innerWidth<=760){for(let m=first;m<=last;){months.push(m);const d=dateObj(m);d.setUTCMonth(d.getUTCMonth()+1);m=iso(d);}}else{months.push(calendarMonth);if(iso(next)<=last)months.push(iso(next));}
 host.innerHTML=`${innerWidth<=760?'':`<div class="calendar-navigation"><button class="icon-button" data-action="month-prev" aria-label="Предыдущий месяц" ${calendarMonth<=first?'disabled':''}>${icon('back')}</button><button class="icon-button" data-action="month-next" aria-label="Следующий месяц" ${calendarMonth>=last?'disabled':''}>${icon('arrow')}</button></div>`}<div class="calendar-months">${months.map(monthFrame).join('')}</div>`;
 updateDateSelection();if(focus)restoreFocus(focus,$('#modal-title'),$('#modal'));
}
function dateRangeError(range){if(!range?.from||!range?.to)return 'Укажите обе даты вылета.';if(range.from<startDay||range.to>endDay)return 'Выберите даты в доступном периоде календаря.';if(range.from>range.to)return 'Конец диапазона должен быть не раньше начала.';if((dateObj(range.to)-dateObj(range.from))/86400000>21)return 'Период может включать не больше 22 дат. Выберите конец ближе к началу.';return '';}
function updateDateSelection(){
 $('#date-selection-label').textContent=(dateDraft.from===dateDraft.to?'Вылет ':'Диапазон ')+departureRangeText(dateDraft.from,dateDraft.to)+' · '+durationText(dateContext.search);
 $$('[data-action="day-pick"]').forEach(b=>{const d=b.dataset.date,active=d===dateDraft.from||d===dateDraft.to;b.classList.toggle('active',active);b.classList.toggle('in-range',d>dateDraft.from&&d<dateDraft.to);b.setAttribute('aria-pressed',active||d>dateDraft.from&&d<dateDraft.to)});
 $('[data-action="apply-dates"]').textContent=dateDraft.from&&dateDraft.to?(data.live&&dateContext?.source==='results'?'Найти туры: ':'Применить ')+departureRangeText(dateDraft.from,dateDraft.to):'Выберите обе даты';
 const hint=$('#date-selection-hint');hint.hidden=false;hint.textContent=dateDraft.phase?'Выберите конец диапазона.':'Выберите дату или диапазон.';
 renderDateSelectionPrice();
 const error=dateRangeError(dateDraft);
 $('[data-action="apply-dates"]').disabled=!!error;$('#date-error').textContent=error;
}
function calendarSelectionPhase(){
 if(!catalogReady)return catalogError?'error':'loading';
 if(dateRangeError(dateDraft))return 'invalid';
 const phases=new Set();for(let day=dateDraft.from;day<=dateDraft.to;day=addDays(day,1))phases.add(calendarLoads.get(day.slice(0,7)+'-01')||'idle');
 return phases.has('loading')?'loading':phases.has('error')?'error':phases.has('idle')?'idle':'complete';
}
function dateSelectionPriceModel(){
 if(omitCalendarPrices){const error=dateRangeError(dateDraft);return {values:[],phase:error?'invalid':'complete',note:error||'Можно выбрать одну дату или диапазон вылетов.'};}
 const from=dateDraft.from,to=dateDraft.to,values=[];
 if(from&&to&&from<=to&&(dateObj(to)-dateObj(from))/86400000<=21){for(let day=from;day<=to;day=addDays(day,1)){const p=calendarPrice(day);if(Number.isFinite(p)&&p>0)values.push({day,price:p});}}
 const phase=calendarSelectionPhase();
 const note=phase==='loading'?'Загружаем подсказки цен…':phase==='error'?'Даты можно выбрать без цены.':phase==='idle'?'Подсказка цены ещё не загружена.':phase==='invalid'?'Выберите корректные даты вылета.':'Поиск покажет, есть ли туры на выбранные даты.';
 return {values,phase,note};
}
function dateSelectionPriceHTML({values,phase,note}){
 const minimum=values.reduce((best,value)=>!best||value.price<best.price?value:best,null);
 if(minimum){
  const label=phase==='error'?'Минимум среди загруженных цен':'Минимум';
  return `<span class="calendar-minimum">${label}: ${dateText(minimum.day)} · <strong>${money(minimum.price)}</strong>${phase==='loading'?'<small>Загрузка продолжается.</small>':''}</span>`;
 }
 if(phase==='complete'||phase==='error')return `<span>${note}</span>`;
 return `<span>${note}<small>${phase==='invalid'?'':'Даты можно выбрать, не дожидаясь цены.'}</small></span>`;
}
function renderDateSelectionPrice(){
 const node=$('#date-selection-price');if(!node)return;const model=dateSelectionPriceModel();
 node.setAttribute('aria-busy',String(model.phase==='loading'));
 node.innerHTML=dateSelectionPriceHTML(model);
}
function openCalendar(){openDates('results');}
function restoredGuestDraft(value){
 const fallback={adults:draft.adults,ages:[...draft.ages]};if(!value||typeof value!=='object')return fallback;
 const adults=Number(value.adults),ages=Array.isArray(value.ages)?value.ages:[];
 if(!Number.isInteger(adults)||adults<1||adults>6||ages.length>3||ages.some(age=>age!==null&&(!Number.isInteger(age)||age<0||age>17)))return fallback;
 return {adults,ages:[...ages]};
}
function closeInlineSearchPicker({focus=false,handoff=false,fromHistory=false}={}){
 if(!inlineSearchPicker)return;
 const {panel,trigger}=inlineSearchPicker;
 if(!handoff)leaveUIHistory(fromHistory);
 inlineSearchPicker=null;
 trigger.setAttribute('aria-expanded','false');
 panel.hidden=true;
 panel.replaceChildren();
 if(!handoff)restorePageReturn();
 if(focus)trigger.focus({preventScroll:true});
}
function guestOptions(start,end,selected,label=String){
 return Array.from({length:end-start+1},(_,i)=>{
  const value=start+i;
  return `<option value="${value}"${value===selected?' selected':''}>${label(value)}</option>`;
 }).join('');
}
function renderInlineGuestAges(){
 $('#inline-guest-ages').innerHTML=guestDraft.ages.map((age,index)=>
  `<label>Возраст ребёнка ${index+1}<select data-inline-child-age="${index}">${age===null?'<option value="" selected>Укажите возраст</option>':'<option value="">Укажите возраст</option>'}${guestOptions(0,17,age,n=>n===0?'До 1 года':childAgeText(n))}</select></label>`).join('');
}
function updateInlineGuestValidity(){
 const missingAge=guestDraft.ages.includes(null);
 $('[data-action="apply-guests"]').disabled=missingAge;
 $('#guest-error').textContent=missingAge?'Укажите возраст каждого ребёнка.':'';
}
function openInlineSearchPicker(type,trigger,restore){
 if(inlineSearchPicker?.type===type)return;
 closeInlineSearchPicker({handoff:true});
 enterUIHistory();
 const panel=document.getElementById(trigger.getAttribute('aria-controls'));
 inlineSearchPicker={type,trigger,panel};
 trigger.setAttribute('aria-expanded','true');
 panel.hidden=false;
 const budget=type==='budget',title=budget?'Бюджет за весь тур':'Состав туристов';
 if(!budget)guestDraft=restoredGuestDraft(restore?.draft);
 const fields=budget?budgetPickerFields(restore):
  `<div class="inline-search-fields">
    <label>Взрослые<select id="inline-adults">${guestOptions(1,6,guestDraft.adults)}</select></label>
    <label>Дети<select id="inline-children">${guestOptions(0,3,guestDraft.ages.length)}</select></label>
   </div>
   <div class="inline-search-fields" id="inline-guest-ages"></div>
   <p class="picker-caption">Возраст детей на дату возвращения.</p>
   <p class="error-text" id="guest-error" role="status"></p>`;
 panel.innerHTML=`<h3>${title}</h3>${fields}
  <div class="inline-search-actions">
   <button type="button" class="primary" data-action="apply-${type}">${budget?'Применить бюджет':'Готово'}</button>
   <button type="button" class="secondary" data-action="cancel-inline-search-picker">Отмена</button>
  </div>`;
 if(budget)updateBudgetPreview();
 else{renderInlineGuestAges();updateInlineGuestValidity();}
 rememberUIRoute();
}
function toggleInlineSearchPicker(type,trigger){
 if(inlineSearchPicker?.type===type)closeInlineSearchPicker({focus:true});
 else openInlineSearchPicker(type,trigger);
}
function initInlineSearchPickers(){
 if(!nextSearchForm)return;
 nextSearchForm.classList.add('search-form-next');
 for(const [type,selector] of [['guests','[data-action="guests"]'],['budget','#quick-budget']]){
  const trigger=nextSearchForm.querySelector(selector),panel=document.createElement('section');
  panel.id='inline-search-'+type;
  panel.className='inline-search-picker';
  panel.hidden=true;
  panel.setAttribute('aria-label',type==='guests'?'Состав туристов':'Бюджет за весь тур');
  trigger.setAttribute('aria-controls',panel.id);
  trigger.setAttribute('aria-expanded','false');
  const anchor=type==='guests'?trigger.closest('.search-primary'):trigger;
  anchor.after(panel);
 }
 nextSearchForm.addEventListener('keydown',event=>{
  if(!inlineSearchPicker?.panel.contains(event.target))return;
  if(event.key==='Escape'){event.preventDefault();closeInlineSearchPicker({focus:true});}
  if(event.key==='Enter'&&event.target.matches('#budget-min,#budget-max')){
   event.preventDefault();
   inlineSearchPicker.panel.querySelector('[data-action="apply-budget"]').click();
  }
 });
}
function openGuests(restore=null){
 guestDraft=restoredGuestDraft(restore?.draft);showModal('guests','Туристы','','');pickerFooter('guests','<div class="guest-footer"><div class="guest-selection" role="status" aria-live="polite"><strong id="guest-count-summary"></strong><span id="guest-selection-hint"></span></div><button class="primary picker-apply" data-action="apply-guests">Выбрать туристов</button></div>');renderGuests();
}
function updateGuestSelection(){
 const g=guestDraft,missing=g.ages.map((age,i)=>age===null?i+1:null).filter(Boolean);
 $('#guest-count-summary').textContent=partyLabel(g);
 $('#guest-selection-hint').textContent=missing.length?'Укажите возраст '+(missing.length===1?'ребёнка '+missing[0]:'детей '+missing.join(', ')):g.ages.length?childAgesLabel(g.ages):'Цена тура рассчитывается за всех туристов';
 $('[data-action="apply-guests"]').disabled=!!missing.length;
}
function guestCounter(type,title,hint,person,plural,count,min,max){
 return `<div class="counter-row"><div><strong>${title}</strong><small>${hint}</small></div><div class="counter"><button data-action="${type}-minus" aria-label="Убрать ${person}" ${count<=min?'disabled':''}>−</button><output aria-label="Количество ${plural}">${count}</output><button data-action="${type}-plus" aria-label="Добавить ${person}" ${count>=max?'disabled':''}>+</button></div></div>`;
}
function renderGuests(){
 const body=$('#modal-body'),focused=focusReference(document.activeElement,body),g=guestDraft;
 const adults=guestCounter('adults','Взрослые','От 18 лет','взрослого','взрослых',g.adults,1,6);
 const children=guestCounter('children','Дети','До 18 лет','ребёнка','детей',g.ages.length,0,3);
 body.innerHTML=adults+children+`<div class="ages">${g.ages.map((age,i)=>`<div class="guest-age-row"><button class="guest-age-choice" data-action="child-age" data-index="${i}" aria-label="Возраст ребёнка ${i+1}"><small>Ребёнок ${i+1}</small><span>${age===null?'Укажите возраст':age===0?'До 1 года':childAgeText(age)}</span><span class="chevron">›</span></button><button class="icon-button" type="button" data-action="remove-child" data-index="${i}" aria-label="Убрать ребёнка ${i+1}">${icon('x')}</button></div>`).join('')}</div><p class="guest-age-help" id="guest-age-help">${urlPartyIssues.length?urlPartyReviewText(urlPartyIssues,true):agesNeedReview?'Даты или ночи изменены. Проверьте возраст детей на возвращение.':g.ages.length?'Укажите возраст на дату возвращения. Она зависит от выбранного тура.':'Можно добавить до 3 детей. Возраст нужен для каждого ребёнка.'}</p><p class="error-text" id="guest-error" role="alert"></p>`;
 updateGuestSelection();if(focused){const opposite={'adults-plus':'adults-minus','adults-minus':'adults-plus','children-plus':'children-minus','children-minus':'children-plus'};restoreFocus(focused,body.querySelector('[data-action="'+opposite[focused.element?.dataset.action]+'"]:not(:disabled)')||$('#modal-title'),body);}rememberUIRoute();
}
function openChildAge(index,value=undefined){
 if(!Number.isInteger(index)||index<0||index>=guestDraft.ages.length)return;ageChoice={index,value:value===undefined?guestDraft.ages[index]:Number.isInteger(value)&&value>=0&&value<=17?value:null};
 showModal('child-age','Возраст ребёнка '+(index+1),'',`<p class="modal-intro">Возраст на дату возвращения</p><p class="picker-caption">Дата возвращения зависит от выбранного тура.</p><div class="age-grid">${Array.from({length:18},(_,n)=>`<button data-action="age-pick" data-value="${n}" aria-pressed="${ageChoice.value===n}" aria-label="${n===0?'До 1 года':childAgeText(n)}">${n===0?'<span>До 1</span><small>года</small>':n}</button>`).join('')}</div><p class="picker-caption">«Выбрать возраст» вернёт к туристам. «Назад» сохранит прежний возраст.</p>`);pickerSummary('age','<small>Для ребёнка '+(index+1)+'</small>','Выбрать возраст');updateAgeChoice();
}
function updateAgeChoice(){const n=ageChoice.value;$$('[data-action="age-pick"]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.value===n)));$('#age-summary').textContent=n===null?'Укажите возраст':n===0?'До 1 года':childAgeText(n);$('[data-action="apply-age"]').disabled=n===null;rememberUIRoute();}

function restoredNightsDraft(value){
 const fallback={min:draft.minNights,max:draft.maxNights,phase:0};if(!value||typeof value!=='object')return fallback;
 const min=Number(value.min),max=Number(value.max);if(!Number.isInteger(min)||!Number.isInteger(max)||min<1||max>28||min>max||max-min>10)return fallback;
 return {min,max,phase:value.phase===1?1:0};
}
function openNights(restore=null){nightsDraft=restoredNightsDraft(restore?.draft);showModal('nights','Количество ночей','',`<p class="modal-intro">Нажмите одно число для точной длительности или два — для диапазона.</p><div class="night-grid" aria-label="Количество ночей">${Array.from({length:28},(_,i)=>`<button data-action="night-pick" data-value="${i+1}" aria-label="${nightsText(i+1)}">${i+1}</button>`).join('')}</div><p class="picker-caption">Даты вылета не изменятся</p><h3 class="picker-subtitle">Быстрый выбор</h3><div class="nights-options">${[7,10,14,21].map(n=>`<button data-action="night-preset" data-value="${n}">${nightsText(n)}</button>`).join('')}</div>`);pickerFooter('nights','<div class="nights-footer"><p class="night-selection" aria-live="polite"></p><p class="error-text" id="night-error" role="alert" hidden></p><button class="primary picker-apply" data-action="apply-nights"></button></div>');renderNightSelection();}
function renderNightSelection(){$('#night-error').hidden=!nightsDraft.error;$('#night-error').textContent=nightsDraft.error||'';$$('.night-grid button').forEach(b=>{const n=+b.dataset.value,active=n===nightsDraft.min||n===nightsDraft.max;b.classList.toggle('active',active);b.classList.toggle('in-range',n>nightsDraft.min&&n<nightsDraft.max);b.setAttribute('aria-pressed',n>=nightsDraft.min&&n<=nightsDraft.max)});$$('.nights-options button').forEach(b=>b.setAttribute('aria-pressed',nightsDraft.min===+b.dataset.value&&nightsDraft.max===+b.dataset.value));const label=durationText({minNights:nightsDraft.min,maxNights:nightsDraft.max});$('.night-selection').textContent=nightsDraft.phase?'Выберите вторую границу или подтвердите '+label:'Выбрано: '+label;$('[data-action="apply-nights"]').textContent='Выбрать '+label;rememberUIRoute();}
const galleryPhotoSources=new WeakMap();
function openGallery(id,index=0){const h=hotels.find(x=>x.id===id);if(!h?.photos.length){toast('Фотографии этого отеля пока недоступны.');return;}showModal('gallery',h.name,'ФОТОГРАФИИ ОТЕЛЯ','');gallery={id,index};renderGallery();}
function stepGallery(direction){
 const count=hotels.find(h=>h.id===gallery.id)?.photos.length||0;
 if(count<2)return false;
 gallery.index=(gallery.index+direction+count)%count;renderGallery();return true;
}
function renderGallery(retry=false){
 const h=hotels.find(x=>x.id===gallery.id);
 if(!h?.photos.length){gallery.index=0;$('#modal-body').innerHTML='<div class="gallery-stage photo-failed"><div class="gallery-state"><p role="status">Фото пока недоступны. Можно вернуться к отелю и продолжить выбор тура.</p></div></div>';rememberUIRoute();return;}
 const body=$('#modal-body');let stage=$('.gallery-stage');
 const previous=stage?.dataset.hotelId===String(h.id)?galleryPhotoSources.get(stage):null;
 const changed=!previous||previous.length!==h.photos.length||previous.some((src,i)=>src!==h.photos[i]);
 if(previous&&changed){const selected=h.photos.indexOf(previous[gallery.index]);if(selected>=0)gallery.index=selected;}
 gallery.index=Number.isInteger(gallery.index)?Math.max(0,Math.min(gallery.index,h.photos.length-1)):0;
 if(!stage||stage.dataset.hotelId!==String(h.id)){
  body.innerHTML=`<div class="gallery-stage" data-hotel-id="${h.id}"><img id="gallery-image" draggable="false"><div class="gallery-state"><p role="status" aria-live="polite"></p><button class="secondary" data-action="gallery-retry" hidden>Повторить загрузку фото</button></div><button class="icon-button gallery-arrow prev" data-action="gallery-prev" aria-label="Предыдущее фото">${icon('back')}</button><button class="icon-button gallery-arrow next" data-action="gallery-next" aria-label="Следующее фото">${icon('arrow')}</button><span data-gallery-count></span></div><div class="gallery-thumbs" role="group" aria-label="Выбор фотографии"></div>`;
  stage=$('.gallery-stage');
 }
 const strip=$('.gallery-thumbs'),count=$('[data-gallery-count]'),multiple=h.photos.length>1;
 const focused=document.activeElement,restoreThumbFocus=changed&&strip.contains(focused);
 if(changed){
  if(!multiple&&(restoreThumbFocus||stage.contains(focused)&&focused.matches('.gallery-arrow')))$('#modal-title').focus({preventScroll:true});
  for(const arrow of stage.querySelectorAll('.gallery-arrow'))arrow.hidden=!multiple;
  count.hidden=!multiple;strip.hidden=!multiple;
  // Match thumbnails by source. A late photo batch can append or reorder
  // pictures while the selected image or a thumbnail is still loading.
  const buttons=new Map([...strip.children].map(button=>[button.querySelector('img').getAttribute('src'),button]));
  const sources=multiple?h.photos:[];
  sources.forEach((src,i)=>{
   let button=buttons.get(src);
   if(!button){
    button=document.createElement('button');button.dataset.action='gallery-index';
    button.innerHTML=`<span class="gallery-thumb-placeholder" aria-hidden="true">${icon('image')}</span><img alt="" loading="lazy">`;
   }
   const thumb=button.querySelector('img'),label=`Фото ${i+1}`;
   button.dataset.value=String(i);
   const describe=()=>button.setAttribute('aria-label',label+(thumb.hidden?' пока не загрузилось':''));
   thumb.onload=()=>{thumb.hidden=false;describe();};
   thumb.onerror=()=>{thumb.hidden=true;describe();};
   describe();
   if(!buttons.delete(src)){
    const set=previewSet(src);
    if(set)thumb.srcset=set;
    thumb.setAttribute('src',src);
   }
   if(strip.children[i]!==button)strip.insertBefore(button,strip.children[i]||null);
  });
  while(strip.children.length>sources.length)strip.lastElementChild.remove();
  galleryPhotoSources.set(stage,[...h.photos]);
 }
 const img=$('#gallery-image'),status=stage.querySelector('[role="status"]'),retryButton=stage.querySelector('[data-action="gallery-retry"]');
 const current=()=>modalType==='gallery'&&gallery.id===h.id&&$('#gallery-image')===img;
 const failure=multiple?'Не удалось загрузить это фото. Можно открыть другое или повторить загрузку.':'Не удалось загрузить фото.';
 if(changed&&stage.classList.contains('photo-failed'))status.textContent=failure;
 img.onload=()=>{if(!current()||!img.complete||!img.naturalWidth)return;stage.setAttribute('aria-busy','false');stage.classList.remove('photo-failed');status.textContent='';retryButton.hidden=true;img.hidden=false;};
 img.onerror=()=>{if(!current())return;stage.setAttribute('aria-busy','false');stage.classList.add('photo-failed');status.textContent=failure;retryButton.hidden=false;};
 const src=photoUrl(h,gallery.index),index=String(gallery.index);
 img.alt=multiple?`Фото ${gallery.index+1} из ${h.photos.length} отеля ${h.name}`:`Фото отеля ${h.name}`;
 img.dataset.photoIndex=index;
 if(retry||img.getAttribute('src')!==src){
  if(document.activeElement===retryButton)(multiple?stage.querySelector('.gallery-arrow.next'):$('#modal-title')).focus({preventScroll:true});
  stage.setAttribute('aria-busy','true');stage.classList.remove('photo-failed');status.textContent='Загружаем фото…';retryButton.hidden=true;img.hidden=false;
  if(retry){img.removeAttribute('src');const thumb=$(`.gallery-thumbs [data-value="${gallery.index}"] img`);if(thumb?.hidden){thumb.loading='eager';thumb.removeAttribute('src');thumb.setAttribute('src',src);}}img.setAttribute('src',src);if(img.complete&&img.naturalWidth)img.onload();
 }
 count.textContent=multiple?`${gallery.index+1} / ${h.photos.length}`:'';
 for(const button of $$('.gallery-thumbs button')){const active=Number(button.dataset.value)===gallery.index;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));}
 if(multiple){
  const active=strip.querySelector('.active'),bounds=strip.getBoundingClientRect(),photo=active.getBoundingClientRect();
  if(photo.left<bounds.left+12)strip.scrollLeft+=photo.left-bounds.left-12;else if(photo.right>bounds.right-12)strip.scrollLeft+=photo.right-bounds.right+12;
  if(restoreThumbFocus||strip.contains(document.activeElement)&&document.activeElement!==active)active.focus({preventScroll:true});
 }
 rememberUIRoute();
}
let flightDraft=null,andromedaQuoteDraft=null,andromedaApplicationDraft=null,anexCurrentDraft=null,anexApplicationDraft=null,selectionGeneration=0;
// Retain only this search's direct-provider outcomes for navigation; never persist them.
const providerViews=new Map();
function retainedProviderView(o){const view=providerViews.get(o?.key);return view&&view.offer.raw===o.raw&&offerFromKey(o.key)?.raw===o.raw?view:null;}
function anexQuoteExpired(view){
 return view?.type==='anex-quote'&&(view.priceExpired===true||view.result?.state==='quote_verified'&&view.result.expiresAt*1000<=Date.now());
}
// Reflect the retained receipt's deadline in this dialog. The canonical adapter
// still owns attempts, caches and price authority; expiry never starts a request.
let providerQuoteExpiryTimer=null;
function refreshProviderQuoteExpiry(){
 clearTimeout(providerQuoteExpiryTimer);providerQuoteExpiryTimer=null;
 if(typeof document==='undefined')return;
 const modal=$('#modal');
 const tv=selectedOffer?.provider==='tourvisor';
 if(!modal?.open||modalType==='hotel-details'||modalType==='all-offers'||tv&&modalType==='offer'){
  if(!tv&&!['anex','andromeda'].includes(selectedOffer?.provider))return;
  const price=tv?tourvisorContactExpiry(selectedOffer):retainedSelectionPrice(offerFromKey(selectedOffer.key));
  if(price?.expiresAt){
   providerQuoteExpiryTimer=setTimeout(refreshProviderQuoteExpiry,Math.min(Math.max(0,price.expiresAt*1000-Date.now()),2147483647));
  }else if(price?.expired){
   // Expire only the summary, keeping the focused continue button in place.
   const strip=$(tv?'.current-card-selection':'.current-card-selection[data-price-expires]');
   if(strip&&strip.dataset.selectedKey===selectedOffer.key){
    strip.removeAttribute('data-price-expires');
    strip.querySelector('.card-selection-price strong').textContent='Требует проверки';
    strip.querySelector('.card-selection-price small').textContent=price.note;
    strip.querySelector('.card-selection-flight').textContent=cardFlightStatus(selectedOffer,price);
   }
   if(modal?.open&&modalType==='hotel-details'&&hotelDetailsView?.id===selectedOffer.hotelId)syncHotelOfferSelection(selectedOffer.hotelId);
   if(modal?.open&&modalType==='all-offers')refreshOpenOfferList();
   if(modal?.open&&modalType==='offer'&&modal.dataset.quoteExpired!=='1'){
    modal.dataset.quoteExpired='1';
    const footer=$('#modal-footer'),flightAction=$('#modal-body .flight-summary button[data-action]');
    const focused=footer.contains(document.activeElement)||document.activeElement===flightAction;
    if(flightAction)flightAction.hidden=true;
    const missing=$('#modal-body .flight-summary .tour-missing');
    if(missing)missing.textContent='Чтобы уточнить рейсы, обновите поиск.';
    footer.innerHTML=`<div class="footer-total"><span>За всех туристов</span><strong id="detail-total">Требует проверки</strong><small class="footer-price-status">${price.note}</small></div><button class="primary" data-action="refresh-expired-tour">Обновить поиск</button>`;
    if(focused)footer.querySelector('.primary').focus({preventScroll:true});
   }
  }
  return;
 }
 const offer=selectedOffer,view=retainedProviderView(offer);
 const tourvisorContact=modalType==='selected-tour'&&offer?.provider==='tourvisor'&&messengerUi&&messengerActive(messengerUi);
 const deadline=tourvisorContact?messengerUi.priceExpiresAt:view?.result?.expiresAt;
 if(!Number.isSafeInteger(deadline)||!tourvisorContact&&!['andromeda-flights','andromeda-verified','provider-application','anex-quote','anex-application'].includes(modalType))return;
 if(tourvisorContact&&messengerOwners.selection.isCurrent(messengerUi.snapshot))tourvisorContactExpiry(offer,deadline);
 const remaining=deadline*1000-Date.now();
 if(remaining>0){providerQuoteExpiryTimer=setTimeout(refreshProviderQuoteExpiry,Math.min(remaining,2147483647));return;}
 if(modal.dataset.quoteExpired==='1')return;
 modal.dataset.quoteExpired='1';
 const body=$('#modal-body'),active=document.activeElement,focus=focusReference(active,modal),top=body.contains(active)?active.getBoundingClientRect().top-body.getBoundingClientRect().top:null,scroll=body.scrollTop;
 const form=$('#prototype-lead-form'),consent=form?.elements.consent;
 if(consent){consent.checked=false;consent.dispatchEvent(new Event('input',{bubbles:true}));delete form.dataset.checked;}
 for(const input of $$('[name="andromeda-outbound"],[name="andromeda-return"],[name="anex-package-choice"]'))input.disabled=true;
 for(const button of $$('#modal [type="submit"],#modal [data-action="apply-andromeda-flights"],#modal [data-action="anex-package-calculate"],#modal [data-action="edit-anex-flights"],#modal [data-action="edit-andromeda-flights"],#modal [data-action="contact-flights"]'))button.disabled=true;
 const total=$('#modal-body .price-line.total strong');if(total)total.textContent='Срок истёк';
 const priceStatus=$('#modal-body .price-line.total span');if(priceStatus)priceStatus.textContent='Цена больше не подтверждена';
 const assurance=$('#modal-body .price-assurance');if(assurance)assurance.textContent='Эта цена больше не подтверждена.';
 for(const price of $$('#modal-body .flight-option-price'))price.textContent='Цена тура с этими рейсами больше не подтверждена';
 for(const status of $$('#anex-flight-price-status,#andromeda-flight-price-status'))status.textContent='Срок подтверждения цены истёк';
 for(const changed of $$('#modal-body .quote-price-change'))changed.hidden=true;
 for(const price of $$('#modal-body > .footer-total'))price.remove();
 const message=form?.querySelector('.lead-message');if(message)message.textContent='';
 // Keep the contact step's heading stable; the alert and footer announce expiry
 // without moving the active field when enlarged text changes the title height.
 if(!form)$('#modal-title').textContent='Цена требует проверки';
 const expiryText=tourvisorContact?'Срок проверки цены истёк':'Срок подтверждения цены истёк';
 const phoneAction=tourvisorContact?$('#messenger-entry [data-action="messenger-phone"]'):null;
 if(phoneAction)phoneAction.hidden=true;
 if(!tourvisorContact)body.insertAdjacentHTML('beforeend',`<p id="provider-price-expiry" class="error-text" role="alert">${expiryText}. Выберите другой тур или выполните новый поиск.${form?' Контакты сохранены.':''}</p>`);
 else if(form&&!form.closest('[hidden]'))body.insertAdjacentHTML('beforeend','<p id="provider-price-expiry" class="error-text" role="alert">Срок проверки цены истёк. Контакты сохранены.</p>');
 const recovery=`<button class="primary" data-action="all-offers" data-id="${offer.hotelId}">К вариантам тура</button>`;
 $('#modal-footer').innerHTML=tourvisorContact
  ?`<div class="footer-total"><span>Цена за всех туристов</span><strong>Требует проверки</strong><small class="footer-price-status">${expiryText}</small></div>${recovery}`
  :offerDetailFooterHTML({total:null,pricePending:true},recovery,expiryText);
 if(messengerUi&&messengerActive(messengerUi))renderMessenger(messengerUi,{state:'expired'});
 // Keep contact input nodes and their viewport position. A removed footer action
 // receives the existing recovery action, without moving an active contact field.
 restoreFocus(focus,$('#modal-footer [data-action="all-offers"]'),modal);body.scrollTop=scroll;
 if(Number.isFinite(top)&&body.contains(document.activeElement))body.scrollTop+=document.activeElement.getBoundingClientRect().top-body.getBoundingClientRect().top-top;
 rememberUIRoute();
}
function rememberProviderView(o,type,result,error='',pending=false){
 const previous=retainedProviderView(o),repricing=result?.repricing?.enabled===true;
 if(o&&o.raw&&offerFromKey(o.key)?.raw===o.raw)providerViews.set(o.key,{offer:{...o,loading:false},type,result,error,pending,
  ...(o.provider==='andromeda'&&result&&previous?.result===result&&previous.acceptedApplicationPrice?{acceptedApplicationPrice:previous.acceptedApplicationPrice}:{}),
  ...(type==='anex-quote'?{choice:previous?.choice||result?.choice?.choiceRef}:{}),
  ...(repricing?{editing:previous?.editing===true,sealed:previous?.sealed===true}:{}),
  ...(type.startsWith('andromeda-')&&repricing?{outbound:previous?.outbound||result.flights?.find(f=>f.direction==='0')?.flightRef,inbound:previous?.inbound||result.flights?.find(f=>f.direction==='1')?.flightRef}:
   type==='andromeda-flights'&&previous?.type===type&&previous.result===result?{outbound:previous.outbound,inbound:previous.inbound}:{})});
}
function anexAdditionalUnconfirmed(view){return view?.type==='anex-current'&&view.result?.additionalPrices?.state==='additional_prices_unconfirmed';}
function rememberAndromedaFlightChoice(input){
 const view=retainedProviderView(selectedOffer),direction=input.name==='andromeda-outbound'?'0':'1',repricing=view?.result?.repricing?.enabled===true;
 const flights=repricing?view.result.flightChoices||view.result.flights:view?.result?.flights,field=direction==='0'?'outbound':'inbound';
 if(view?.type!=='andromeda-flights'||view.sealed||view.pending&&!repricing||!input.checked||!flights.some(f=>f.direction===direction&&f.flightRef===input.value)||view[field]===input.value)return false;
 view[field]=input.value;if(repricing){view.editing=true;andromedaApplicationDraft=null;}return true;
}
function restoreProviderView(o){
 const view=retainedProviderView(o);if(!view)return false;
 selectedOffer=view.offer;
 if(view.type==='tourvisor-selection'||view.type==='anex-selection')renderRealOffer();
 if(view.type==='andromeda-flights')openAndromedaFlightChoice(view.offer,view.result);
 if(view.type==='andromeda-verified')openAndromedaVerified(view.offer,view.result);
 if(view.type==='anex-current'){
  openAnexConcreteCurrent(view.offer,view.result);
  if(view.pending){const note=$('#anex-additional-error');if(note)note.textContent='Уточняем обязательные доплаты…';}
 }
 if(view.type==='anex-additional')openAnexAdditionalEstimate(view.offer,view.result);
 if(view.type==='anex-quote')openAnexPackageQuote(view.offer,view.result,view.error,view.pending);
 return true;
}
const flightPairFor=o=>!['string','number'].includes(typeof o?.flightChoiceId)||!/^(0|[1-9]\d*)$/.test(String(o.flightChoiceId))?null:o.variants?.[Number(o.flightChoiceId)]||null;
function offerFromKey(key){
 for(let i=0,length=hotels.length;i<length;i++){
  if(!(i in hotels))continue;
  const hotel=hotels[i],offers=hotel.offers||[];
  for(let j=0,count=offers.length;j<count;j++)if(j in offers&&offers[j].key===key){
   const offer=offers[j];return blockingHotelAge(hotel,offer.ages)?null:offer;
  }
 }
 return null;
}

function flightAllowanceText(o,field){
 const v=flightPairFor(o);if(!v)return typeof o.savedFlightAllowance?.[field]==='string'?o.savedFlightAllowance[field]:'Уточняется после выбора и проверки рейсов';
 return [['forward','Туда'],['backward','Обратно']].map(([key,label])=>label+': '+window.AnyTourFlightPickerV18.directionAllowance(v[key],field)).join(' · ');
}
function fuelAmount(o){
 const pair=flightPairFor(o),inherited=pair&&!Object.hasOwn(pair,'fuelCharge');
 // Check the currency before the data adapter reduces a money object to a number.
 if(!rubFuelSource(pair||o.tour)||inherited&&!rubFuelSource(o.tour))return null;
 const raw=pair||o.savedFuelAmount===undefined?data.fuel(o.tour,pair):o.savedFuelAmount;
 if(!['number','string'].includes(typeof raw)||String(raw).trim()==='')return null;
 const n=Number(raw);
 if(!Number.isFinite(n)||n<0)return null;
 // Only a zero belonging to this priced option can promise no fuel surcharge.
 if(n===0&&(inherited||o.cached||o.provider==='tourvisor'&&!fuelIncludedInPrice(o)))return null;
 return n;
}
function rubFuelSource(source){
 return [source?.currency,source?.price?.currency,source?.fuelCharge?.currency].every(value=>value===undefined||value==='RUB');
}
function fuelIncludedInPrice(o){
 if(o.provider!=='tourvisor'||o.cached||o.quoteError||o.pricePending)return false;
 // Tourvisor supplies the total. Apply its contract only to fuel reported by
 // the same priced tour/flight pair, never to an inherited fee or another API.
 const priced=flightPairFor(o)||o.tour,price=data.amount(priced?.price),fuel=data.fuel(priced);
 if(!rubFuelSource(priced))return false;
 return price>0&&price===data.amount(o.total)&&fuel!==null&&fuel<=price;
}
function fuelText(o){
 const n=fuelAmount(o);
 if(n===null)return 'Сбор уточняется';
 if(n===0)return 'Без доплаты по сбору';
 const pair=flightPairFor(o);
 if(pair&&!Object.hasOwn(pair,'fuelCharge'))return money(n)+' в данных тура · включение в цену уточняется';
 return money(n)+(fuelIncludedInPrice(o)?' · включён в цену':' · включение в цену уточняется');
}
function selectedPriceStatus(o,includeFuel=true,compactCard=false){
 if(o?.onlineCheckUnavailable)return 'Цена из поиска · без онлайн-проверки';
 if(o?.priceAcceptancePending)return 'Цена после актуализации';
 if(unknownInfantCharge(o))return 'Доплата за младенца уточняется';
 if(o.provider==='fixture'&&o.raw?.prototypeConditions)return o.loading?'Проверяем условия · демо':o.quoteError?'Цена не подтверждена · демо':o.tour?'Условия проверены · демо':'Цена из выдачи · демо';
 if(o.provider==='fixture')return 'Демонстрационная цена';
 if(o.provider==='recorded')return 'Цена из записи';
 if(o.quoteError)return compactCard?'Не подтверждена':'Цена из выдачи · не подтверждена';
 if(o.cached&&data.live)return 'Цена из базы · требует проверки';
 if(!o.tour)return compactCard?'Требует проверки':'Цена из выдачи · требует проверки';
 const pair=flightPairFor(o);
 if(!pair)return compactCard?'Цена предложения':'Цена предложения · перелёт уточняется';
 const label=!compactCard&&tourvisorFlightUncertain(o,pair)?'Перелёт уточняется':'Цена с выбранными рейсами';
 if(!includeFuel)return label;
 const fuel=fuelAmount(o);
 if(compactCard)return fuel===0?'Без топливной доплаты':fuel===null?'Топливный сбор уточняется':fuelIncludedInPrice(o)?'Сбор включён':'Включение сбора уточняется';
 return label+(fuel===0?' · без топливной доплаты':fuel===null?'':fuelIncludedInPrice(o)?' · сбор включён':' · включение сбора уточняется');
}
function fuelDisclosureHTML(o){
 if(o.cached&&data.live&&!o.tour)return '';
 const amount=fuelAmount(o);
 let summary='<span>Детали цены</span>';
 let description='Разбивка по сборам не указана.';
 if(amount!==null){
  summary=`<span>Топливный сбор</span><strong>${esc(fuelText(o))}</strong>`;
  if(amount===0)description='По этому предложению топливной доплаты нет.';
  else if(fuelIncludedInPrice(o))description='Топливный сбор уже входит в показанную цену.';
  else description='Не указано, входит ли сбор в цену предложения или оплачивается дополнительно.';
 }
 return `<details class="tour-fuel-disclosure"><summary id="detail-fuel-summary">${summary}</summary><p>${description}</p></details>`;
}
function withFlightPair(o,id,automaticFlightChoice=false){
 const variant=flightPairFor({...o,flightChoiceId:id});if(!variant)return null;
 const price=data.variantPrice(o.tour,variant);
 return {...o,flightChoiceId:String(id),automaticFlightChoice,total:price,pricePending:!price,savedFlightText:undefined,savedFlightLegs:undefined,savedFlightAllowance:undefined,savedFuelAmount:undefined};
}
function legHTML(segments,label){
 if(!segments?.length)return `<div class="flight-leg"><strong>${label}</strong><p class="tour-missing">Расписание пока не предоставлено.</p></div>`;
 return segments.map((f,i)=>{const d=f.departure||{},a=f.arrival||{},placeholder=/000$/.test(String(f.number||'').replace(/\s/g,''))&&d.time==='00:00'&&a.time==='00:00';const bag=window.AnyTourFlightPickerV18.allowanceValue(f,'baggage'),carryOn=window.AnyTourFlightPickerV18.allowanceValue(f,'carryOn');return `<div class="flight-leg"><div class="flight-leg-label"><strong>${i?'Пересадка · ':''}${label}</strong><span>${esc(data.text(f.company))} ${esc(placeholder?'Рейс уточняется':f.number||'')}</span></div><div class="flight-timeline"><div><strong>${esc(placeholder?'—':d.time||'—')}</strong><span>${esc(data.text(d.port))}</span><small>${esc(flightDateText(d.date))}</small></div><div class="flight-duration"><i>${icon('plane')}</i><span>${esc(f.plane||'')}</span></div><div><strong>${esc(placeholder?'—':a.time||'—')}</strong><span>${esc(data.text(a.port))}</span><small>${esc(flightDateText(a.date))}</small></div></div><div class="flight-included"><span>${icon('suitcase')} ${esc(window.AnyTourFlightDisplayV1.allowanceLabel(bag,'baggage'))}</span><span>${esc(window.AnyTourFlightDisplayV1.allowanceLabel(carryOn,'carryOn'))}</span></div></div>`;}).join('');
}
function flightSummaryHTML(o,editing=false){
 if(editing)return `<section class="tour-section flight-summary" id="tour-flight-edit"><div class="tour-section-heading"><h3>${icon('plane')} Варианты перелёта</h3></div><p class="flight-picker-note">${o.provider==='fixture'?'Демо · ':''}Время местное</p><span class="sr-only" id="flight-selected-summary" aria-live="polite"></span><div id="tour-flight-options">${window.AnyTourFlightPickerV18.render(o,flightDraft.id,{esc,money,text:data.text,price:data.variantPrice,amount:data.amount,legHTML,fuelText,tourvisorFlightUncertain})}</div></section>`;
 const v=flightPairFor(o),canChoose=o.variants?.length;
 const heading=v&&tourvisorFlightUncertain(o,v)?'Перелёт':flightSelectionHeading(o,v);
 const action=o.priceAcceptancePending||v&&canChoose===1&&!o.pricePending?'':canChoose?`<button class="secondary" data-action="choose-flight">${v?'Изменить рейсы':'Выбрать рейсы'} ${icon('arrow')}</button>`:o.flightsLoading||o.loading?'':o.tour?'<button class="secondary" data-action="retry-flights">Уточнить рейсы</button>':`<button class="secondary" data-action="start-tour-flights" data-key="${esc(o.key)}">Уточнить рейсы ${icon('arrow')}</button>`;
 const content=o.flightsLoading?'<p role="status">Загружаем варианты рейсов…</p>':v?`${window.AnyTourFlightPickerV18.pairSummary(v,{esc,text:data.text})}<details class="tour-flight-details"><summary>Детали рейсов</summary><div>${legHTML(v.forward,'Туда')+legHTML(v.backward,'Обратно')}</div></details>`:o.flightsLoaded&&!o.variants?.length?`<p class="tour-missing" role="status">${esc(o.flightsError||(messengerContactOnly()?'Поставщик не передал варианты рейсов. Попробуйте ещё раз или уточните рейс у менеджера.':'Поставщик не передал варианты рейсов. Можно повторить проверку или оставить заявку — рейс уточнит менеджер.'))}</p>`:o.savedFlightText==='Рейс уточнит менеджер'&&!o.savedFlightLegs?.length?`<p class="tour-missing" role="status">${messengerContactOnly()?'Рейс уточнит менеджер.':'Рейс уточнит менеджер. Выбранной пары пока нет.'}</p>`:o.savedFlightText&&o.savedFlightText!=='Рейс пока не выбран'?'<p class="saved-flight-notice">Сохранённый перелёт · расписание требует проверки</p>'+savedFlightSummaryHTML(o):`<p class="tour-missing">${esc(o.flightsError||'Рейс можно уточнить сейчас или оставить менеджеру.')}</p>`;
 return `<section class="tour-section flight-summary"><div class="tour-section-heading"><h3>${icon('plane')} ${heading}</h3>${action}</div>${content}</section>`;
}
// Only the current, still-open selection may consume an asynchronous response.
function hotelOfferCheckActive(key){
 return modalType==='hotel-details'&&hotelDetailsView?.checkKey===key&&hotelOfferDraft?.key===key&&Number($('.hotel-section-nav')?.dataset.hotelId)===selectedOffer?.hotelId;
}
function contactFlightActive(key){return modalType==='selected-tour'&&selectedOffer?.key===key&&selectedOffer.contactFlightEditing===true&&!!$('.application-flight-overview');}
function cancelHotelOfferCheck(){
 if(contactFlightActive(selectedOffer?.key)&&selectedOffer.flightsLoading){selectionGeneration++;selectedOffer={...selectedOffer,flightsLoading:false,contactFlightEditing:false};return;}
 if(!hotelOfferCheckActive(selectedOffer?.key)||!selectedOffer?.loading&&!selectedOffer?.flightsLoading)return;
 selectionGeneration++;
 selectedOffer={...selectedOffer,loading:false,flightsLoading:false,quoteError:'Проверка прервана. Нажмите «К заявке», чтобы продолжить.',quoteErrorCode:'interrupted',quoteErrorTerminal:false};
}
function renderOfferProgress({beforeApplication=false}={}){
 if(contactFlightActive(selectedOffer?.key)){if(terminalOfferQuote(selectedOffer)){selectedOffer={...selectedOffer,contactFlightEditing:false};renderRealOffer();}else renderContactFlightProgress();return;}
 if(!hotelOfferCheckActive(selectedOffer?.key)){renderRealOffer();return;}
 if(selectedOffer.provider==='tourvisor'&&!selectedOffer.loading&&!selectedOffer.flightsLoading&&!selectedOffer.quoteError&&data.amount(selectedOffer.tour?.price)>0&&!needsRefresh(selectedOffer))rememberProviderView(selectedOffer,'tourvisor-selection');
 const application=beforeApplication?leadReadyOffer(selectedOffer):null;
 if(application&&selectedTourHotel(selectedOffer)&&!needsRefresh(selectedOffer)&&window.AnyTourPrototypeLead.canApply(application))return;
 syncHotelOfferSelection(selectedOffer.hotelId);
}
function isCurrentOfferRequest(run,key){
 return run===selectionGeneration&&$('#modal').open&&(modalType==='offer'||hotelOfferCheckActive(key)||contactFlightActive(key))&&selectedOffer?.key===key;
}
function terminalOfferQuote(o){
 const terminal=value=>value?.quoteErrorTerminal===true||['offer_unavailable','offer_expired'].includes(value?.quoteErrorCode);
 return terminal(o)||terminal(retainedProviderView(o)?.offer);
}
function offerQuoteFailure(o,error){
 const terminal=error?.retryable===false;
 return {...o,quoteError:error.message,quoteErrorCode:String(error?.code||''),quoteErrorTerminal:terminal,loading:false,
  ...(terminal?{total:data.amount(o.quoteListingTotal)||o.total,tour:null,variants:[],flightChoiceId:null,pricePending:false,flightsLoading:false}: {})};
}
async function quoteSelectedOffer(initial,run,{chooseFlight=false,inlineFlights=false}={}){
 if(initial.onlineCheckUnavailable||terminalOfferQuote(initial))return;
 try{
  const tour=await data.quote(initial);
  if(!isCurrentOfferRequest(run,initial.key))return;
  const flightState=chooseFlight?{flightsLoading:true}:{flightsLoading:false,flightsError:'',variants:[],flightChoiceId:null};
  selectedOffer={...initial,tour,quoteListingTotal:initial.total,
   total:data.amount(tour.price)||initial.total,room:data.text(tour.roomType)||initial.room,
   meal:data.meal(tour.meal)||initial.meal,loading:false,quoteError:'',quoteErrorCode:'',quoteErrorTerminal:false,priceAcceptancePending:!chooseFlight&&!!data.amount(tour.price)&&data.amount(tour.price)!==initial.total,...flightState};
  window.AnyTourPublicAnalyticsV1?.tour(selectedOffer,selectedTourHotel(selectedOffer),countryNames[initial.search?.country||state.search.country]);
  renderOfferProgress({beforeApplication:!chooseFlight&&!selectedOffer.priceAcceptancePending});
  if(selectedOffer.priceAcceptancePending)return;
  if(chooseFlight){
   await loadRealFlights(run,{preserveChoice:inlineFlights});
   if(!inlineFlights&&isCurrentOfferRequest(run,initial.key)&&selectedOffer?.variants?.length)openFlightPicker();
  }else openLeadPreview(selectedOffer);
 }catch(error){
  const failed=offerQuoteFailure(initial,error),listing=offerFromKey(initial.key);
  if(initial.provider==='tourvisor'&&(failed.quoteErrorTerminal||['offer_unavailable','offer_expired'].includes(failed.quoteErrorCode))
   &&listing?.raw===initial.raw&&sameSelectedTourConditions(listing,initial)
   &&searchKey(initial.search||{})===searchKey(state.search)&&listing.total===(initial.quoteListingTotal||initial.total))rememberProviderView(failed,'tourvisor-selection');
  if(isCurrentOfferRequest(run,initial.key)){
   selectedOffer=failed;
   renderOfferProgress();
  }
 }
}
async function openOffer(key,restored=null,chooseFlight=false){
 const initial=restored||offerFromKey(key);if(!initial)return;
 if(restored&&blockingHotelAge(selectedTourHotel(initial),initial.ages))return;
 if(hotelDetailsView)hotelDetailsView.checkKey=null;
 andromedaApplicationDraft=null;const run=++selectionGeneration;selectedOffer={...initial};if(restoreProviderView(initial)){if(chooseFlight){if(selectedOffer?.variants?.length)openFlightPicker();else if(modalType==='offer'&&selectedOffer?.tour)await loadRealFlights(run,{chooseFlight:true});}return;}renderRealOffer();
 if(needsRefresh(initial)){
  if(initial.provider==='andromeda'&&data.hasAndromedaQuoteAttempt?.(initial))await refreshHotel(initial.hotelId);
  return;
 }
 if(!chooseFlight||initial.onlineCheckUnavailable)return;
 selectedOffer.loading=true;renderRealOffer();
 await quoteSelectedOffer(initial,run,{chooseFlight:true});
}
async function loadRealFlights(run=selectionGeneration,{chooseFlight=false,preserveChoice=false}={}){
 const o=selectedOffer;if(!o?.tour||terminalOfferQuote(o))return;
 selectedOffer.flightsLoading=true;renderOfferProgress();
 try{
  const variants=await data.flights(o.tour);
  if(!isCurrentOfferRequest(run,o.key))return;
  const index=Math.max(0,variants.findIndex(v=>v.isDefault));
  selectedOffer={...selectedOffer,variants,flightsLoaded:true,flightsLoading:false,flightsError:''};
  if(variants.length&&!preserveChoice){const chosen=withFlightPair(selectedOffer,String(index),true);if(!chosen)throw new Error('Вариант перелёта недоступен.');selectedOffer=chosen;}
  const picker=variants.length&&selectedOffer.contactFlightEditing&&!window.AnyTourFlightPickerUIV1?loadFlightPicker():null;
  picker?.catch(()=>{});
  window.AnyTourPublicAnalyticsV1?.flight(selectedOffer,flightPairFor(selectedOffer),Number(selectedOffer.flightChoiceId));
  renderOfferProgress();
  if(chooseFlight&&variants.length)openFlightPicker();
  if(picker)return {picker};
 }catch(error){
  if(isCurrentOfferRequest(run,o.key)){
   selectedOffer=error?.retryable===false?offerQuoteFailure(selectedOffer,error):{...selectedOffer,flightsLoading:false,flightsError:'Не удалось загрузить рейсы. Попробуйте ещё раз.'};
   if(o.provider==='tourvisor'&&error?.retryable===false&&error.code==='tourvisor_session_unavailable'){
    const listing=offerFromKey(o.key);
    if(listing?.raw===o.raw&&sameSelectedTourConditions(listing,o)&&matchesResultSearch(o)&&listing.total===(o.quoteListingTotal||o.total)){
     selectedOffer={...selectedOffer,flightCheckFailed:true};
     rememberProviderView(selectedOffer,'tourvisor-selection');
    }
   }
   renderOfferProgress();
  }
 }
}
function leadReadyOffer(o){
 const quoted=data.amount(o?.tour?.price);if(!o?.tour||!quoted||o.priceAcceptancePending||terminalOfferQuote(o))return null;
 const pair=flightPairFor(o);
 if(pair&&!o.pricePending&&!o.flightsLoading&&!o.flightsError)return o;
 return {...o,total:quoted,pricePending:false,flightChoiceId:null,variants:[],flightsLoading:false,flightsError:'',savedFlightText:'Рейс уточнит менеджер',savedFlightLegs:[]};
}
function hasSelectedHotelFlights(o){
 return !!flightPairFor(o)&&!o.pricePending&&!o.quoteError&&!o.flightsError;
}
function paintSelectedHotelRoom(id){syncHotelOfferSelection(id);rememberUIRoute();}
async function openLeadWithQuote(key,listing=offerFromKey(key),paintRoom=false){
 if(!listing||listing.onlineCheckUnavailable)return;
 const retained=selectedOffer?.key===key&&selectedOffer.raw===listing.raw&&sameSelectedTourConditions(listing,selectedOffer)&&searchKey(selectedOffer.search||{})===searchKey(state.search)&&(selectedOffer.quoteListingTotal||selectedOffer.total)===listing.total?selectedOffer:null;
 const initial=retained||listing;
 if(needsRefresh(initial)||initial.loading||initial.flightsLoading||initial.priceAcceptancePending){
  if(paintRoom)paintSelectedHotelRoom(listing.hotelId);
  return;
 }
 if(terminalOfferQuote(initial)){
  const failed=retainedProviderView(initial)?.offer;if(failed?.quoteErrorTerminal===true)selectedOffer=failed;
  renderOfferProgress();if(paintRoom)rememberUIRoute();return;
 }
 if(leadReadyOffer(initial)){if(paintRoom)paintSelectedHotelRoom(listing.hotelId);openLeadPreview(initial);return;}
 const run=++selectionGeneration;selectedOffer={...initial,loading:true,quoteError:''};renderOfferProgress();
 if(paintRoom)rememberUIRoute();
 await quoteSelectedOffer(initial,run);
}

async function openHotelFlights(key){
 const listing=offerFromKey(key),id=Number($('.hotel-section-nav')?.dataset.hotelId);
 if(!listing||listing.onlineCheckUnavailable||listing.hotelId!==id||needsRefresh(listing)||['anex','andromeda'].includes(listing.provider))return;
 if(hotelOfferDraft?.key!==key){
  if(hotelOfferDraft||hotelDetailsView?.entryKey!==key)return;
  hotelOfferDraft={hotelId:id,key};
 }
 const retained=retainedHotelOffer(key,listing);
 if(retained?.loading||retained?.flightsLoading||retained?.priceAcceptancePending||terminalOfferQuote(retained||listing))return;
 hotelDetailsView.checkKey=key;
 if(retained&&!retained.hotelFlightPreview&&hasSelectedHotelFlights(retained)){
  selectedOffer=retained;
  openFlightPicker();return;
 }
 selectedOffer={...(retained||listing),hotelFlightPreview:true};
 const run=++selectionGeneration;
 if(selectedOffer.tour&&!selectedOffer.quoteError){if(selectedOffer.flightsLoaded&&selectedOffer.variants?.length&&!selectedOffer.flightsError){renderOfferProgress();return;}await loadRealFlights(run,{preserveChoice:true});return;}
 const initial=selectedOffer;selectedOffer={...initial,loading:true,quoteError:''};renderOfferProgress();
 await quoteSelectedOffer(initial,run,{chooseFlight:true,inlineFlights:true});
}
function continueHotelOffer(key,listing=offerFromKey(key),paintRoom=false){
 const id=Number($('.hotel-section-nav')?.dataset.hotelId);
 if(!listing||listing.hotelId!==id||hotelOfferDraft?.key!==key)return;
 const retained=retainedHotelOffer(key,listing);
 if(retained?.loading||retained?.flightsLoading||retained?.priceAcceptancePending||retained?.hotelFlightPreview&&retained.pricePending){
  if(paintRoom)paintSelectedHotelRoom(id);
  return;
 }
 hotelDetailsView.checkKey=key;selectedOffer=retained||{...listing};
 if(needsRefresh(selectedOffer)){
  if(paintRoom)paintSelectedHotelRoom(id);
  if(data.live&&selectedOffer.provider==='anex')refreshLiveHotel(id,{selectFlights:selectedOffer.flight==='regular'&&selectedOffer.raw?.anexKind==='concrete'&&selectedOffer.raw?.anexSessionCurrent===true});
  else if(data.live&&listing.provider==='andromeda'&&!listing.cached&&!selectedOffer.cached&&listing.raw?.quoteRequired===true)refreshLiveHotel(id);
  else openOffer(key,retained);
 }else openLeadWithQuote(key,listing,paintRoom);
}
function retainedHotelOffer(key,listing){
 const previous=selectedOffer;
 return previous?.key===key&&previous.raw===listing.raw&&sameSelectedTourConditions(listing,previous)&&searchKey(previous.search||{})===searchKey(state.search)&&(previous.quoteListingTotal||previous.total)===listing.total?previous:null;
}
function acceptSelectedOfferPrice(key){
 const o=selectedOffer,listing=offerFromKey(key);
 if(!$('#modal').open||!(modalType==='offer'||hotelOfferCheckActive(key))||!o?.priceAcceptancePending||!listing||!retainedHotelOffer(key,listing)||needsRefresh(o)||o.loading||o.flightsLoading||terminalOfferQuote(o)||!data.amount(o.tour?.price)||data.amount(o.tour.price)!==o.total)return;
 selectedOffer={...o,priceAcceptancePending:false};if(selectedOffer.provider==='tourvisor')rememberProviderView(selectedOffer,'tourvisor-selection');openLeadWithQuote(key);
}
function anexBudgetWarningHTML(price){
 const limit=state.filters.max;
 if(!Number.isFinite(price)||!Number.isFinite(limit)||limit<=0||price<=limit)return '';
 return `<small class="anex-budget-warning"><strong>На ${money(price-limit)} выше вашего бюджета</strong> (до ${money(limit)}).</small>`;
}
function quotePriceChangeHTML(o,compact=false,checkedTotal=data.amount(o?.tour?.price),besideTotal=false,budgetWarning=''){
 const before=data.amount(o?.quoteListingTotal),checked=data.amount(checkedTotal),after=o?.pricePending?null:data.amount(o?.total);
 if(o?.loading||o?.quoteError||!after)return '';
 const warningOnly=budgetWarning?`<p class="quote-price-change${compact?' compact':''}" role="status">${budgetWarning}</p>`:'';
 if(!before)return warningOnly;
 const pair=flightPairFor(o),quoteChanged=!!checked&&checked!==before,pairChanged=!!pair&&after!==(checked??before);
 if(!quoteChanged&&!pairChanged&&before===after)return warningOnly;
 const listing='Этот тур в поиске '+money(before);
 if(besideTotal){
  const history=[];
  if(before!==after)history.push(listing);
  if(quoteChanged&&checked!==after)history.push('После проверки '+money(checked));
  return history.length?`<p class="tour-price-history" role="status">${history.join(' · ')}</p>`:'';
 }
 const party=compact?'за всех':'за всех туристов',facts=[],uncertain=pairChanged&&tourvisorFlightUncertain(o,pair);
 if(quoteChanged)facts.push(`<span>${listing} → после проверки ${money(checked)} ${party}.</span>`);
 if(uncertain)facts.push(`<span>${quoteChanged?'Текущий итог ':listing+' → текущий итог '}${money(after)} ${party}.</span>`);
 else if(pairChanged)facts.push(`<span>${quoteChanged?'С выбранной парой ':listing+' → с выбранной парой '}${money(after)} ${party}.</span>`);
 else if(!quoteChanged)facts.push(`<span>${listing} → выбранный вариант ${money(after)} ${party}.</span>`);
 else if(after!==checked)facts.push(`<span>Текущий итог ${money(after)} ${party}.</span>`);
 const title=o.priceAcceptancePending||quoteChanged&&!pairChanged?'Цена изменилась после проверки':uncertain?'Перелёт уточняется':pairChanged?'Цена с выбранным перелётом':'Цена выбранного варианта';
 return `<p class="quote-price-change${compact?' compact':''}" role="status"><strong>${title}</strong>${facts.join('')}${budgetWarning}${o.priceAcceptancePending?'<span>Подтвердите новую цену, чтобы продолжить. Другой тур не подставлен.</span>':''}</p>`;
}
function applicationCostHTML(title,rows){
 const lines=rows.map(([key,label,value])=>`<div data-price-part="${key}"><dt>${label}</dt><dd>${value}</dd></div>`);
 return `<section class="quote-price-change application-cost" aria-label="Состав стоимости тура"><strong>${title}</strong><dl class="application-price-breakdown">${lines.join('')}</dl></section>`;
}
function applicationPriceBreakdownHTML(o,totalInFooter=false){
 const listing=data.amount(o?.quoteListingTotal),quote=data.amount(o?.tour?.price),total=data.amount(o?.total);
 if(!listing||!quote||!total||o.loading||o.quoteError||o.pricePending||o.priceAcceptancePending)return '';
 const pair=flightPairFor(o);
 const currencies=[o.tour.price?.currency,o.tour.currency,pair?.price?.currency,pair?.currency];
 if(currencies.some(currency=>currency&&currency!=='RUB'))return '';
 if(pair?data.amount(pair.price)!==total:quote!==total)return '';
 const difference=(a,b)=>Math.round((a-b)*100)/100;
 const quoteChanged=quote!==listing,flightChange=difference(total,quote);
 if(!pair&&!quoteChanged){
  if(o.provider!=='tourvisor'||o.cached||listing!==quote)return '';
  const fuel=fuelAmount(o);
  const note=fuel===null?'Топливный сбор уточняется.':fuel===0?'Без топливной доплаты.':fuelIncludedInPrice(o)?'Топливный сбор включён.':'Неизвестно, входит ли топливный сбор в цену.';
  const amount=totalInFooter?'':`<strong>${money(total)} за всех</strong>`;
  return `<section class="quote-price-change application-cost" aria-label="Результат проверки цены"><div class="application-quote-total"><strong>Цена как в поиске</strong>${amount}</div><p class="application-quote-note">${note} Выбор рейса может изменить цену.</p></section>`;
 }
 const signedMoney=value=>(value>0?'+':'−')+money(Math.abs(value));
 const sameAsSearch=totalInFooter&&listing===total;
 const rows=sameAsSearch?[]:[['tour','Тур в поиске',money(listing)]];
 if(quoteChanged&&quote!==total)rows.push(['operator','После проверки',money(quote)]);
 const uncertain=pair&&tourvisorFlightUncertain(o,pair);
 if(pair){
  if(canExplainFlightPrice(o,pair))rows.push(['flight','Выбранный перелёт',flightChange?signedMoney(flightChange):'Без доплаты']);
  else rows.push(['flight','Перелёт',uncertain?'Уточняется':'Тариф уточняется']);
 }
 if(!totalInFooter)rows.push(['total','Итого за всех',money(total)]);
 const title=sameAsSearch?'Итог совпадает с ценой в поиске':uncertain?'Стоимость тура':pair?'Цена с выбранным перелётом':'Цена изменилась после проверки';
 return applicationCostHTML(title,rows);
}
function anexEstimateBreakdownHTML(receipt,view){
 const result=view?.result,offer=view?.offer,raw=offer?.raw;
 if(view?.type!=='anex-additional'||view.pending||view.error||!raw||receipt.provider!=='anex'||receipt.priceKind!=='estimate'||receipt.finalPriceVerified!==false
  ||receipt.offerRef!==raw.offerRef||receipt.searchRef!==raw.searchRef||receipt.generation!==raw.anexGeneration||receipt.localHotelId!==Number(raw.anexLocalHotelId)
  ||receipt.adults!==offer.adults||JSON.stringify(receipt.ages)!==JSON.stringify(offer.ages||[]))return '';
 if(result?.state!=='additional_prices'||result.arithmeticApplied!==true||result.finalPriceVerified!==false||receipt.currency!=='RUB')return '';
 const facts=[result.searchPrice,result.partySurcharge,result.calculatedTotal];
 if(facts.some(fact=>fact?.currency!=='RUB'||typeof fact.amount!=='string'||!fact.amount.trim()))return '';
 const [search,surcharge,total]=facts.map(fact=>Number(fact.amount));
 if(!(search>0&&surcharge>=0&&total===receipt.price)||Math.round(search*100)+Math.round(surcharge*100)!==Math.round(total*100))return '';
 return applicationCostHTML('Состав цены ANEX',[
  ['tour','Тур в поиске',money(search)],
  ['party','Обязательная доплата за состав туристов',(surcharge?'+' : '')+money(surcharge)],
  ['total','Расчётная сумма',money(total)]
 ]);
}
function chosenStayHTML(o,editable=false){
 const placement=data.text(o.tour?.placement)||o.placement;
 const alternatives=editable&&hotelOffers(selectedTourHotel(o)).length>1;
 return `<section class="chosen-stay" aria-label="Выбранные условия тура"><p class="chosen-trip"><strong>${rangeText(o.day,o.returnDay)} · ${nightsText(o.nights)}</strong><span>${guestsText(o)}${o.ages?.length?' · '+esc(childAgesLabel(o.ages,true)):''}</span></p><dl class="saved-stay-summary"><div><dt>Номер</dt><dd>${esc(roomLabel(o))}</dd></div><div><dt>Питание</dt><dd>${esc(displayMealLabel(o))}</dd></div>${placement?`<div><dt>Размещение</dt><dd>${esc(placement)}</dd></div>`:''}${operatorLabel(o.operator)?`<div><dt>Оператор</dt><dd>${esc(o.operator)}</dd></div>`:''}</dl>${alternatives?'<button class="text-button change-room" data-action="change-room">Другие номера и питание '+icon('arrow')+'</button>':''}</section>`;
}
function offerSelectionHint(o,terminalQuoteError){
 if(o.loading)return 'Получаем цену и условия тура…';
 if(o.flightsLoading)return 'Загружаем варианты перелёта…';
 if(o.priceAcceptancePending)return 'Новая цена ещё не принята. Сначала подтвердите её или вернитесь к вариантам.';
 if(terminalQuoteError||o.quoteError)return '';
 if(o.pricePending)return 'Цена этого рейса не подтверждена. Можно выбрать другой или оставить рейс менеджеру.';
 if(o.flightsError)return messengerContactOnly()?'Рейсы не загрузились. Их можно уточнить у менеджера.':'Рейсы не загрузились — заявку можно оставить без них.';
 if(!o.tour)return messengerContactOnly()?'Проверим цену и наличие перед выбором способа связи.':'Перед заявкой проверим цену и наличие.';
 if(!o.variants?.length)return '';
 return '';
}
function offerPrimaryActionHTML(o,h,unavailable,terminalQuoteError){
 if(o.onlineCheckUnavailable){
  if(!hotelOffers(h).some(row=>!row.onlineCheckUnavailable))return '<button class="primary" data-action="close-modal">К результатам</button>';
  if(modalHistory.at(-1)?.type==='all-offers')return '<button class="primary" data-action="modal-back">К турам отеля</button>';
  return `<button class="primary" data-action="all-offers" data-id="${h.id}">Другие туры отеля</button>`;
 }
 if(terminalQuoteError)return o.quoteErrorTerminal
  ?`<button class="primary" data-action="all-offers" data-id="${h.id}">Выбрать другой тур</button>`
  :'<button class="primary" data-action="close-modal">К результатам</button>';
 if(unavailable){
  if(!data.live)return '<button class="primary" data-action="close-modal">К результатам</button>';
  if(canChooseAnexFlights(o))return `<button class="primary" data-action="select-anex-tour" ${o.loading?'disabled':''}>${o.loading?'Уточняем цену тура…':'Выбрать перелёт и уточнить цену'}</button>`;
  const label=o.loading?'Проверяем предложение…':o.quoteError?'Повторить проверку':isAnexMinimum(o)?'Показать варианты тура':refreshOfferActionLabel(o);
  return `<button class="primary" data-action="refresh-hotel" data-id="${h.id}" ${o.loading?'disabled':''}>${label}</button>`;
 }
 if(o.priceAcceptancePending)return `<button class="primary" data-action="accept-selected-price" data-key="${esc(o.key)}">Принять новую цену</button>`;
 if(o.quoteError)return `<button class="primary" data-action="start-lead" data-key="${esc(o.key)}">Повторить проверку</button>`;
 if(o.loading)return '<button class="primary" disabled>Проверяем предложение…</button>';
 if(o.flightsLoading)return '<button class="primary" disabled>Загружаем рейсы…</button>';
 if(o.tour)return `<button class="primary" data-action="confirm-tour">${contactActionLabel(flightPairFor(o)&&!o.pricePending?'К заявке':'Оставить заявку · рейс уточнит менеджер')} ${icon('arrow')}</button>`;
 return `<button class="primary" data-action="start-lead" data-key="${esc(o.key)}">${messengerContactOnly()?'Проверить цену':'К заявке'} ${icon('arrow')}</button>`;
}
function offerQuoteErrorText(o,terminalQuoteError,unavailable){
 // Keep the original failure on the offer; only its customer-facing alert changes.
 if(o.quoteErrorCode==='offer_expired')return 'Срок предложения истёк. Выберите другой тур.';
 if(o.quoteErrorCode==='offer_unavailable')return 'Этот тур больше недоступен. Выберите другой вариант.';
 if(terminalQuoteError&&o.provider==='tourvisor'&&o.flightCheckFailed)return 'Не удалось подтвердить рейсы для этого тура. Выберите другой вариант.';
 if(terminalQuoteError)return 'Не удалось подтвердить этот тур. Выберите другой вариант.';
 if(unavailable&&!data.live)return 'Не удалось подтвердить актуальность тура. Вернитесь к результатам.';
 if(o.quoteErrorCode==='price_unknown')return 'Итоговая цена выбранного тура не подтверждена. Повторите проверку.';
 return 'Не удалось проверить цену и наличие тура. Повторите проверку.';
}
function canChooseAnexFlights(o){
 return data.live&&!o.onlineCheckUnavailable&&!o.quoteError&&o.provider==='anex'&&o.raw?.anexKind==='concrete'&&o.raw?.anexSessionCurrent===true;
}
function offerDetailBodyHTML(o,h,unavailable,terminalQuoteError,selectionHint,flightEditing=false,flightContent=null,checkedTotal=undefined){
 const withoutFlights=unavailable&&!terminalQuoteError&&canChooseAnexFlights(o)?`<button class="text-button" data-action="refresh-hotel" data-id="${h.id}" ${o.loading?'disabled':''}>Предварительный расчёт без выбора рейсов</button>`:'';
 const feedback=`${unavailable&&!terminalQuoteError&&!withoutFlights&&!o.quoteError?(data.live?`<p class="saved-tour-notice">${esc(refreshOfferNotice(o))}</p>`:window.AnyTourPrototypeLead.unavailableMarkup(o)):''}${withoutFlights}${o.quoteError?`<p class="error-text" role="alert">${esc(offerQuoteErrorText(o,terminalQuoteError,unavailable))}</p>`:''}${o.pricePending&&!flightEditing?'<p class="error-text" role="status">Цена выбранного перелёта пока не подтверждена. Можно выбрать другой вариант или оставить рейс менеджеру.</p>':''}`;
 if(flightEditing)return `<div class="tour-layout"><div class="tour-main-details"><details class="tour-flight-context"><summary><strong class="tour-flight-hotel">${esc(h.name)}</strong><small><b>${rangeText(o.day,o.returnDay)} · ${nightsText(o.nights)}</b><span>${guestsText(o)}</span></small><span class="tour-flight-context-toggle">О туре</span></summary>${tourHeroHTML(h,true)}${chosenStayHTML(o)}${o.ages?.length?`<p class="tour-flight-ages">${esc(childAgesLabel(o.ages,true))}</p>`:''}<p class="price-assurance">${esc(priceNote(o))}</p>${quotePriceChangeHTML(o,true,checkedTotal)}${flightContent===null?fuelDisclosureHTML(o):''}</details></div>${flightContent===null?flightSummaryHTML(o,true):flightContent}</div>`;
 return `
 ${unavailable?'':selectionStepsHTML(!o.tour||o.loading||o.quoteError?0:1)}<div class="tour-layout tour-overview"><div class="tour-main-details">${tourHeroHTML(h)}
 ${chosenStayHTML(o,true)}${feedback}${!unavailable&&selectionHint&&!o.pricePending&&!o.flightsLoading&&!o.flightsError&&!o.priceAcceptancePending?`<p class="tour-selection-hint" role="status">${selectionHint}</p>`:''}</div>
 ${unavailable||terminalQuoteError?'':flightSummaryHTML(o)}</div>`;
}
function offerDetailFooterHTML(o,footerAction,footerStatus,showCostDetails=false){
 const history=showCostDetails?quotePriceChangeHTML(o,true,undefined,true):'';
 const scope=unknownInfantCharge(o)?'Цена из поиска':'За всех туристов';
 return `<div class="footer-total${showCostDetails?' selected-tour-total':''}${history?' quote-price-change':''}"><span>${scope}</span><strong${showCostDetails?' id="detail-total"':''}>${o.pricePending?'Цена уточняется':listingPriceText(o)}</strong><small class="footer-price-status">${footerStatus}</small>${history}${showCostDetails?fuelDisclosureHTML(o):''}</div>${footerAction}`;
}
function isAnexMinimum(o){return o?.provider==='anex'&&o.raw?.anexKind==='group_minimum';}
function listingPriceText(o,total=o.total){return (isAnexMinimum(o)?'от ':'')+money(total);}
function tourHeroHTML(h,compact=false){const url=h.photos?.length?photoUrl(h):null;return `<div class="tour-hero">${url?`<img${previewAttribute(url,true)} src="${esc(url)}" alt="Фото ${esc(h.name)}"><div class="tour-photo-missing" role="status" aria-label="Фото не загрузилось" hidden>${icon('image')}<span>Сбой загрузки</span></div>`:`<div class="tour-photo-missing">${icon('image')}<span>Нет фото</span></div>`}<div>${compact?'':`<h3>${esc(h.name)}</h3>`}<div class="tour-hotel-location">${hotelStarsHTML(h)}<p>${esc(h.resort)}, ${esc(countryNames[h.country]||'')}</p></div></div></div>`;}
function providerTourBodyHTML(o,h,flights,price,flightEditing=false,budgetWarning='',unconfirmed=false,priceInFooter=false){
 const changed=price===null||priceInFooter?'':quotePriceChangeHTML({...o,quoteListingTotal:o.total,total:price,loading:false,quoteError:'',pricePending:false},false,price,false,budgetWarning);
 if(flightEditing)return (budgetWarning?`<p class="quote-price-change compact" role="status">${budgetWarning}</p>`:'')+offerDetailBodyHTML({...o,quoteListingTotal:o.total,total:price,loading:false,quoteError:'',pricePending:price===null},h,false,false,'',true,`<section class="tour-section flight-summary"><h3 class="tour-section-heading">${icon('plane')} Варианты перелёта</h3>${flights}</section>`,price);
 return `${selectionStepsHTML(1,{contactLabel:o.provider==='anex'&&messengerAvailable(anexApplicationDraft)?'Связь':null})}${changed}<div class="tour-layout tour-overview"><div class="tour-main-details">${tourHeroHTML(h)}${chosenStayHTML(o)}</div><section class="tour-section flight-summary">${unconfirmed?'':`<h3>${icon('plane')} Перелёт</h3>`}${flights}</section></div>`;
}
function applicationRouteHTML(departure,resort,country){
 const destination=[...new Set([resort,country].filter(Boolean))].join(', ');
 if(!departure&&!destination)return '';
 const route=departure&&destination?departure+' → '+destination:departure?'Город вылета: '+departure:'Направление: '+destination;
 return `<p class="application-route">${esc(route)}</p>`;
}
function applicationLayoutHTML(recap,contact,more){
 return `<div class="application-layout application-summary application-review-card"><div class="application-recap">${recap}</div><div class="application-contact">${contact}</div><div class="application-more">${more}</div></div>`;
}
function providerApplicationBodyHTML(receipt,flights,hotelId,breakdown='',routeNotice=''){
 const selected=selectedOffer;
 const receiptDeparture=receipt.offerRef&&receipt.offerRef===selected?.raw?.offerRef?(selected.origin||selected.search?.origin):'';
 const recap=`<section class="application-choice" aria-label="Выбранный тур"><h3>${esc(receipt.hotel)}</h3>${applicationRouteHTML(receipt.departure||receiptDeparture,receipt.resort,receipt.country)}<section class="chosen-stay"><p class="chosen-trip"><strong>${rangeText(receipt.day,addDays(receipt.day,receipt.nights))} · ${nightsText(receipt.nights)}</strong><span>${guestsText(receipt)}${receipt.ages.length?' · '+esc(childAgesLabel(receipt.ages,true)):''}</span></p><dl class="saved-stay-summary"><div><dt>Номер</dt><dd>${esc(receipt.room)}</dd></div><div><dt>Питание</dt><dd>${esc(receipt.meal)}</dd></div>${operatorLabel(receipt.operator)?`<div><dt>Оператор</dt><dd>${esc(receipt.operator)}</dd></div>`:''}</dl></section>${routeNotice}</section>${breakdown}`;
 const flightLines=!flights||routeNotice?'':receipt.flights.map(f=>{
  const direction=f.direction==='0'?'Туда':f.direction==='1'?'Обратно':'Рейс';
  const compact=receipt.provider==='anex'&&receipt.finalPriceVerified?anexContactRoute(f.name):'';
  return `<span class="selected-flight-line"><strong>${direction}</strong>${compact||' · '+esc(f.name||'Название не указано поставщиком')}</span>`;
 }).join('');
 const more=`${Number.isSafeInteger(hotelId)&&hotelId>0?`<button class="secondary" data-action="all-offers" data-id="${hotelId}">Другие туры этого отеля</button>`:''}${flights?`<details class="summary-flight-details" ${innerWidth>760?'open':''}><summary><span class="selected-flight-summary"><strong>${receipt.flights.length?'Выбранные рейсы':'Перелёт'}</strong>${flightLines}</span></summary>${flights}</details>`:'<p class="saved-flight-fallback">Рейс уточнит менеджер.</p>'}${receipt.finalPriceVerified?'':'<p class="tour-selection-hint">Расчётная стоимость требует подтверждения оператором.</p>'}`;
 return `${selectionStepsHTML(2,{flightDeferred:!receipt.flights.length,contactLabel:window.V2_CONFIG?.search3ContactMode==='messenger-only'||messengerAvailable(receipt)?'Связь':null})}${applicationLayoutHTML(recap,messengerContactHTML(receipt),more)}`;
}
function providerApplicationFooterHTML(receipt,listingPrice=null,budgetWarning=''){
 const action=window.V2_CONFIG?.search3ContactMode==='messenger-only'?'':messengerAvailable(receipt)?window.AnyTourPrototypeLead.action().replace('<button','<button data-messenger-phone-submit hidden'):window.AnyTourPrototypeLead.action();
 if(receipt.provider==='anex'&&receipt.finalPriceVerified===true){
  const listing=Number.isFinite(listingPrice)&&listingPrice>0&&listingPrice!==receipt.price
   ?`<div class="anex-application-listing"><span>Цена в поиске</span><strong>${money(listingPrice)}</strong></div>`:'';
  // The contact step belongs to this exact verified package. A previously
  // viewed flight pair neither changes this receipt nor establishes a fee.
  return `<div class="footer-total anex-application-price"><span>Итого за всех</span><strong>${money(receipt.price)}</strong>${listing}<small class="footer-price-status">ANEX подтвердил цену с перелётом.</small>${budgetWarning}</div>${action}`;
 }
 return offerDetailFooterHTML({total:receipt.price},action,receipt.finalPriceVerified?'Подтверждённая цена выбранного тура':'Расчётная стоимость · требует подтверждения');
}
function renderRealOffer(){
 const denied=retainedProviderView(selectedOffer)?.offer;if(denied?.quoteErrorTerminal===true)selectedOffer=denied;
 const o=selectedOffer,h=selectedTourHotel(o);if(!o||!h)return;
 window.AnyTourPublicAnalyticsV1?.tour(o,h,countryNames[h.country]);
 window.AnyTourPrototypeLead.observeSelection?.(leadReadyOffer(o)||o);
 const m=$('#modal'),busy=o.loading||o.flightsLoading;
 const returning=m.open&&modalType==='offer'&&m.dataset.offerKey===o.key?{scroll:$('#modal-body').scrollTop,focus:focusReference(document.activeElement,m),footer:$('#modal-footer').contains(document.activeElement),fuelOpen:!!m.querySelector('.tour-fuel-disclosure[open]')}:null;
 if(!returning)delete m.dataset.offerFocusKey;
 if(returning?.footer&&busy)m.dataset.offerFocusKey=o.key;
 // Resume a disabled action only if focus stayed on its pending fallback.
 const resumeAction=returning&&!busy&&m.dataset.offerFocusKey===o.key&&document.activeElement===$('#modal-title');
 if(!busy)delete m.dataset.offerFocusKey;
 if(o.provider==='tourvisor'&&!o.loading&&!o.flightsLoading&&(o.quoteErrorTerminal===true||data.amount(o.tour?.price)>0&&!needsRefresh(o)&&!o.quoteError))rememberProviderView(o,'tourvisor-selection');
 const unavailable=!!o.onlineCheckUnavailable||needsRefresh(o);
 const terminalQuoteError=terminalOfferQuote(o);
 const selectionHint=offerSelectionHint(o,terminalQuoteError);
 showModal('offer',o.onlineCheckUnavailable||isAnexMinimum(o)?'Условия тура':'Ваш тур в деталях',o.onlineCheckUnavailable?'ДЛЯ СРАВНЕНИЯ':o.loading?'ПРОВЕРЯЕМ ПРЕДЛОЖЕНИЕ':'ПРОВЕРЬТЕ УСЛОВИЯ',offerDetailBodyHTML(o,h,unavailable,terminalQuoteError,selectionHint),true);
 $('#modal').classList.add('tour-dialog');
 const footerAction=offerPrimaryActionHTML(o,h,unavailable,terminalQuoteError);
 const footerStatus=selectedPriceStatus(o,false);
 $('#modal-footer').hidden=false;$('#modal-footer').innerHTML=offerDetailFooterHTML(o,footerAction,footerStatus,true);
 m.dataset.offerKey=o.key;
 if(returning){const fuel=m.querySelector('.tour-fuel-disclosure');if(fuel)fuel.open=returning.fuelOpen;restoreFocus(resumeAction?null:returning.focus,returning.footer||resumeAction?$('#modal-footer .primary:not(:disabled)')||$('#modal-title'):$('#modal-title'),m);$('#modal-body').scrollTop=returning.scroll;}
}
function openFlightPicker(restore=null,pendingPicker=null){
 if(!selectedOffer?.variants?.length||terminalOfferQuote(selectedOffer))return;const saved=restore||selectedOffer.flightPickerState,id=restore?.flightChoiceId;
 flightDraft={base:selectedOffer,id:id!==null&&id!==undefined&&selectedOffer.variants[Number(id)]?String(id):selectedOffer.flightChoiceId,restore:saved};
 showModal('flights',selectedOffer.variants.length===1?'Перелёт по туру':'Выберите перелёт','','<div class="empty" role="status">Загружаем варианты перелёта…</div>',true);
 $('#modal').classList.add('tour-dialog','tour-flight-editing');
 $('#modal-title').tabIndex=-1;$('#modal-title').focus({preventScroll:true});$('#modal-body').scrollTop=0;
 renderFlightPicker(pendingPicker);
}
let flightPickerRequest=0;
const loadFlightPicker=createPresentationLoader(
 ()=>window.AnyTourFlightPickerUIV1,
 ()=>document.head.dataset.flightPickerSrc||'./flight-picker-ui-v1.js',
 {timeout:'Не удалось загрузить варианты перелёта.',missing:'Варианты перелёта недоступны.',failed:'Не удалось загрузить варианты перелёта.'},true
);
function renderFlightPicker(pendingPicker=null){
 const view=flightDraft,request=++flightPickerRequest;if(!view)return;
 const current=()=>request===flightPickerRequest&&flightDraft===view&&selectedOffer===view.base&&modalType==='flights'&&$('#modal').open;
 const paint=()=>{if(!current())return;const o=view.base;
  const h=selectedTourHotel(o);if(!h)return;
  $('#modal-body').innerHTML=offerDetailBodyHTML(o,h,false,false,'',true);
 view.ui=window.AnyTourFlightPickerV18.bind($('#tour-flight-options'),money,view.restore?.view,()=>{if(current())rememberUIRoute();});
 $('#modal').classList.add('tour-dialog','tour-flight-editing');$('#modal-footer').hidden=false;
 $('#modal-footer').innerHTML=offerDetailFooterHTML(o,'<div class="tour-flight-actions"><button type="button" class="secondary" data-action="modal-back">Отмена</button><button class="primary" data-action="apply-flight">Выбрать рейсы</button></div>','Предварительный выбор · подтвердите');
 $('#modal-footer .footer-total>strong').id='flight-total';$('#modal-footer .footer-price-status').id='flight-price-change';$('#flight-price-change').setAttribute('aria-live','polite');updateFlightPreview();syncDestinationViewport();

  if(view.restore){restoreFocus(view.restore.focus,$('#modal-title'),$('#modal'));if(Number.isFinite(view.restore.scroll)&&view.restore.scroll>=0)$('#modal-body').scrollTop=view.restore.scroll;}
  rememberUIRoute();
 };
 if(window.AnyTourFlightPickerUIV1){paint();return;}
 $('#modal-body').innerHTML='<div class="empty" role="status">Загружаем варианты перелёта…</div>';$('#modal-footer').hidden=true;
 (pendingPicker||loadFlightPicker()).then(paint,()=>{if(current())$('#modal-body').innerHTML='<div class="empty" role="alert"><p>Не удалось загрузить варианты перелёта.</p><button class="secondary" data-action="retry-flight-picker">Повторить загрузку</button></div>';});
}
function flightDecisionText(offer,priceStatus){
 const pair=flightPairFor(offer);
 if(!pair||offer.pricePending)return priceStatus;
 const departure=pair.forward?.[0]?.departure;
 let airport=data.text(departure?.port);
 const code=/^(?:Москва\s*·\s*)?(SVO|VKO|DME|ZIA)$/i.exec(airport)?.[1].toUpperCase();
 if(code){
  const names={SVO:'Шереметьево',VKO:'Внуково',DME:'Домодедово',ZIA:'Жуковский'};
  airport=names[code]+' ('+code+')';
 }
 const time=window.AnyTourFlightDisplayV1.departureMinute(pair.forward)===null?'':departure.time;
 const outbound=[airport,time].filter(Boolean).join(', ');
 const allowance=window.AnyTourFlightDisplayV1.pairAllowance(pair,'baggage');
 const variableBaggage=[pair.forward,pair.backward].some(legs=>new Set((legs||[]).map(leg=>window.AnyTourFlightPickerV18.allowanceValue(leg,'baggage'))).size>1);
 const baggage=variableBaggage?'Багаж различается по участкам':allowance==='без багажа'?'Без багажа':'Багаж: '+allowance;
 // Use the same checked base as the fare row, even when replacing an earlier selection.
 const quote=data.amount(offer.tour?.price);
 const delta=quote&&canExplainFlightPrice(offer,pair)?Math.round((offer.total-quote)*100)/100:null;
 let change=priceStatus;
 if(delta===0)change='Перелёт без доплаты';
 if(delta)change='Выбранный перелёт '+(delta>0?'+':'−')+money(Math.abs(delta))+' к туру';
 const listing=data.amount(offer.quoteListingTotal);
 const previous=listing&&quote&&listing!==quote?'В поиске '+money(listing):'';
 if(offer.provider==='tourvisor'&&!time&&window.AnyTourFlightDisplayV1.departureMinute(pair.backward)===null){
  return [previous||change,allowance==='уточняется'?'Время и багаж уточняются':baggage].filter(Boolean).join(' · ');
 }
 if(offer.variants?.length===1)return previous||(delta===0?'Цена с перелётом':change);
 return [previous,change,baggage,outbound?'Вылет: '+outbound:'Вылет уточняется'].filter(Boolean).join(' · ');
}
function updateFlightPreview(){
 if(!flightDraft||modalType!=='flights')return;
 const o=withFlightPair(flightDraft.base,flightDraft.id),action=$('[data-action="apply-flight"]');
 const pair=o&&flightPairFor(o);
 $('#flight-selected-summary').textContent=pair&&[pair.forward,pair.backward].every(legs=>window.AnyTourFlightDisplayV1.departureMinute(legs)===null)
  ?'Время вылета в обе стороны уточняется':window.AnyTourFlightPickerV18.selectionSummary(flightDraft.base,flightDraft.id);
 if(!o){
  $('#flight-total').textContent='Выберите пару';
  $('#flight-price-change').textContent='Итог зависит от выбранных рейсов';
  action.disabled=true;action.textContent='Выбрать рейсы';return;
 }
 $('#flight-total').textContent=o.pricePending?'Цена уточняется':money(o.total);
 $('#flight-price-change').textContent=o.pricePending?'Цена пары не подтверждена':flightDecisionText(o,'Цена за весь тур');
 const fuel=$('.tour-fuel-disclosure'),fuelOpen=fuel?.open;
 if(fuel){fuel.outerHTML=fuelDisclosureHTML(o);$('.tour-fuel-disclosure').open=fuelOpen;}
 action.disabled=false;
 action.textContent=o.pricePending?'Оставить рейс менеджеру':pair&&tourvisorFlightUncertain(o,pair)?'Выбрать вариант':'Выбрать рейсы';
}

function replaceFlightHistoryStep(renderTour){
 // Forward can restore the flight picker without a previous dialog to pop.
 restoringModal=true;
 try{renderTour();}finally{restoringModal=false;}
 $('#modal-title').focus({preventScroll:true});
 rememberUIRoute();
}
function cancelFlightPicker(){
 if(modalType!=='flights'||!flightDraft)return;
 if(!modalHistory.length){
  flightDraft=null;
  replaceFlightHistoryStep(renderRealOffer);
  return;
 }
 modalBack();
 if(modalType!=='flights')flightDraft=null;
}
function applyFlightPair(){
 if(!flightDraft||terminalOfferQuote(flightDraft.base))return;
 const applied=withFlightPair(flightDraft.base,flightDraft.id);if(!applied)return;
 const managerFallback=applied.pricePending;
 const quoted=data.amount(flightDraft.base.tour?.price)||data.amount(flightDraft.base.quoteListingTotal)||data.amount(flightDraft.base.total);
 const next=managerFallback?{...flightDraft.base,total:quoted,pricePending:false,flightChoiceId:null,savedFlightText:'Рейс уточнит менеджер',savedFlightLegs:[],savedFlightAllowance:undefined,savedFuelAmount:undefined}:applied;
 const previousType=modalHistory.at(-1)?.type,contactReturn=previousType==='selected-tour',hotelReturn=previousType==='hotel-details';
 rememberUIRoute();next.flightPickerState=flightDraft.base.flightPickerState;
 if(contactReturn){
  // Back to this tour's details must keep the pair explicitly applied in contact.
  for(const previous of modalHistory){
   const o=previous.offer;
   if(previous.type==='offer'&&o?.key===next.key&&o.raw===next.raw&&sameSelectedTourConditions(o,next)&&searchKey(o.search||{})===searchKey(next.search||{}))previous.offer=next;
  }
 }
 flightDraft=null;
 const renderAppliedSelection=()=>{
  selectedOffer=next;
  if(next.provider==='tourvisor'&&!next.loading&&!next.flightsLoading&&data.amount(next.tour?.price)>0&&!needsRefresh(next)&&!next.quoteError)rememberProviderView(next,'tourvisor-selection');
  if(contactReturn)openLeadPreview(next);else if(!hotelReturn)renderOfferProgress();
 };
 // Rebuild the room with the applied pair before restoring focus to its action.
 if(!previousType)replaceFlightHistoryStep(renderAppliedSelection);
 else if(hotelReturn){renderAppliedSelection();modalBack();}
 else if(!modalBack(contactReturn?renderAppliedSelection:null))renderAppliedSelection();
 window.AnyTourPublicAnalyticsV1?.flight(next,flightPairFor(next),Number(next.flightChoiceId));
}
function flightConnectionText(segments){return (segments||[]).slice(0,-1).map((segment,i)=>[...new Set([data.text(segment.arrival?.port),data.text(segments[i+1]?.departure?.port)].filter(Boolean))].join(' / ')||'Аэропорт уточняется').join('; ');}
function savedFlightTextPlain(o){
 if(o?.savedFlightText)return String(o.savedFlightText);const v=flightPairFor(o);if(!v)return 'Рейс пока не выбран';
 return [['forward','Туда'],['backward','Обратно']].map(([key,label])=>{
  const segments=v[key]||[];if(!segments.length)return label+': расписание уточняется';
  const placeholder=segments.some(f=>/000$/.test(String(f.number||'').replace(/\s/g,''))&&f.departure?.time==='00:00'&&f.arrival?.time==='00:00');
  const point=p=>[p?.date,placeholder?'время уточняется':p?.time,data.text(p?.port)].filter(Boolean).join(' ');
  const route=point(segments[0].departure)+' → '+point(segments.at(-1).arrival);
  const carriers=[...new Set(segments.map(f=>data.text(f.company)).filter(Boolean))].join(' / ');
  const numbers=placeholder?'номер рейса уточняется':segments.map(f=>f.number).filter(Boolean).join(' / ');
  return label+': '+[route,carriers,numbers,segments.length>1?'Пересадка: '+flightConnectionText(segments):'без пересадок'].filter(Boolean).join(' · ');
 }).join('\n');
}
function savedFlightLegs(o){
 const pair=flightPairFor(o);
 const legs=pair?['forward','backward'].map(key=>{
  const segments=pair[key]||[],first=segments[0]?.departure,last=segments.at(-1)?.arrival;
  const placeholder=segments.some(f=>/000$/.test(String(f.number||'').replace(/\s/g,''))&&f.departure?.time==='00:00'&&f.arrival?.time==='00:00');
  return {departureDate:first?.date||'',arrivalDate:last?.date||'',times:!segments.length?'Расписание уточняется':placeholder?'Время уточняется':(first?.time||'—')+' → '+(last?.time||'—'),route:segments.length?(data.text(first?.port)||'Аэропорт уточняется')+' → '+(data.text(last?.port)||'Аэропорт уточняется'):'',carrier:[...new Set(segments.map(f=>data.text(f.company)).filter(Boolean))].join(' / '),numbers:placeholder?'Номер рейса уточняется':segments.map(f=>f.number).filter(Boolean).join(' / '),connections:flightConnectionText(segments),baggage:window.AnyTourFlightPickerV18.directionAllowance(segments,'baggage'),carryOn:window.AnyTourFlightPickerV18.directionAllowance(segments,'carryOn'),stops:!segments.length?'':segments.length===1?'Без пересадок':segments.length===2?'1 пересадка':(segments.length-1)+' пересадки'};
 }):o?.savedFlightLegs;
 if(!Array.isArray(legs))return [];
 return legs.slice(0,2).filter(leg=>leg&&typeof leg==='object'&&typeof leg.times==='string').map(leg=>Object.fromEntries(['departureDate','arrivalDate','times','route','carrier','numbers','stops','connections','baggage','carryOn'].map(key=>[key,String(leg[key]||'').slice(0,500)])));
}
function savedFlightSummaryHTML(o){
 const legs=savedFlightLegs(o);if(!legs.length)return `<p class="saved-flight-fallback">${esc(savedFlightTextPlain(o))}</p>`;
 const date=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)?dateText(value):value;
 return `<div class="saved-flight-summary" aria-label="Выбранный перелёт">${legs.map((leg,i)=>`<section class="saved-flight-leg"><header><strong>${i?'Обратно':'Туда'}</strong><span>${esc(date(leg.departureDate))}${leg.arrivalDate&&leg.arrivalDate!==leg.departureDate?' → '+esc(date(leg.arrivalDate)):''}</span></header><strong class="saved-flight-times">${esc(leg.times)}</strong><p>${esc(leg.route)}</p><small>${esc([leg.carrier,leg.numbers,leg.stops].filter(Boolean).join(' · '))}</small>${leg.connections?`<p class="saved-flight-connection">Пересадка: ${esc(leg.connections)}</p>`:''}<dl class="saved-flight-allowances"><div><dt>Багаж</dt><dd>${esc(leg.baggage||'уточняется')}</dd></div><div><dt>Ручная кладь</dt><dd>${esc(leg.carryOn||'уточняется')}</dd></div></dl></section>`).join('')}</div>`;
}
function contactFlightAllowance(pair,field,label){
 const {allowanceValue,directionAllowance}=window.AnyTourFlightPickerV18;
 const directions=[pair.forward,pair.backward];
 if(directions.some(legs=>new Set((legs||[]).map(leg=>allowanceValue(leg,field))).size>1))return label+' различается по участкам';
 const [outbound,inbound]=directions.map(legs=>directionAllowance(legs,field));
 if(outbound!==inbound)return label+' туда — '+outbound+', обратно — '+inbound;
 if(outbound==='без багажа')return 'Без багажа';
 if(outbound==='без ручной клади')return 'Без ручной клади';
 return label+' '+outbound;
}
function finalFlightDetailsHTML(o,pair){
 const legs=savedFlightLegs(o);if(!legs.length)return savedFlightSummaryHTML(o);
 const unknown=leg=>['Время уточняется','Расписание уточняется','— → —'].includes(leg.times);
 const summary=legs.length===2&&legs.every(unknown)?'<span>Время вылета уточняется</span>'
  :legs.map((leg,i)=>`<span>${i?'Обратно':'Туда'} ${unknown(leg)?'· время уточняется':esc(leg.times)}</span>`).join(' ');
 const baggage=contactFlightAllowance(pair,'baggage','Багаж'),carryOn=contactFlightAllowance(pair,'carryOn','Ручная кладь');
 return `<details class="summary-flight-details" ${innerWidth>760&&!(messengerContactOnly()&&data.live)?'open':''}><summary><span>Рейсы и багаж</span><small class="summary-flight-times">${summary}<span class="selected-flight-line">${esc(baggage)} · ${esc(carryOn)}</span></small></summary>${savedFlightSummaryHTML(o)}</details>`;
}
function andromedaFlightRoute(f){
 const point=p=>[data.text(p?.town),data.text(p?.port)].filter(Boolean).join(' · ')||'Аэропорт уточняется';
 const day=data.date(f?.datebeg);return `<div class="flight-leg"><div class="flight-leg-label"><strong>${f.direction==='0'?'Туда':'Обратно'}</strong><span>${esc(f.name||'Рейс уточняется')}</span></div><div class="flight-timeline"><div><strong>${day?dateText(day):'—'}</strong><span>${esc(point(f.departure))}</span></div><div class="flight-duration"><i>${icon('plane')}</i><span>${esc(f.class||'')}</span></div><div><strong>${day?dateText(day):'—'}</strong><span>${esc(point(f.arrival))}</span></div></div></div>`;
}
function andromedaQuoteCurrent(quote){return Number.isSafeInteger(quote?.expiresAt)&&quote.expiresAt*1000>Date.now();}
function andromedaApplicationAction(o,receipt){
 const changed=Number(o.total)!==receipt.price;
 return `<button class="primary" data-action="andromeda-application-preview"${changed?` data-accept-price="${receipt.price}"`:''}>${changed?`Принять ${money(receipt.price)} и ${messengerContactOnly()?'выбрать способ связи':'к заявке'}`:contactActionLabel('К заявке')} ${icon('arrow')}</button>`;
}
function showAndromedaExpired(o){
 providerViews.delete(o?.key);andromedaQuoteDraft=null;andromedaApplicationDraft=null;
 selectedOffer={...o,loading:false,quoteError:'Срок подтверждения тура истёк. Выполните новый поиск.',quoteErrorCode:'offer_expired',quoteErrorTerminal:true};
 renderRealOffer();
}
function andromedaFlightPriceHTML(f){
 const fact=f.transportMarkupReported;
 if(!fact)return '<small>Доплата не указана</small>';
 const value=Number(fact.amount).toLocaleString('ru-RU',{maximumFractionDigits:2}),currency={RUB:'₽',USD:'$',EUR:'€'}[fact.currency]||fact.currency;
 return `<small>Доплата оператора: ${esc(value)} ${esc(currency)}</small>`;
}
function openAndromedaFlightChoice(o,quote){
 if(!andromedaQuoteCurrent(quote)){showAndromedaExpired(o);return;}
 const repricing=quote.repricing?.enabled===true,flights=repricing?quote.flightChoices||quote.flights:quote.flights;
 const h=selectedTourHotel(o),outbound=flights.filter(f=>f.direction==='0'),inbound=flights.filter(f=>f.direction==='1');
 if(!h||!outbound.length||!inbound.length){selectedOffer={...o,loading:false,quoteError:'Andromeda не вернул полный выбор перелёта.'};renderRealOffer();return;}
 const previous=retainedProviderView(o),body=$('#modal-body'),samePicker=repricing&&modalType==='andromeda-flights'&&selectedOffer?.raw===o.raw;
 const focused=samePicker?document.activeElement:null,focusName=focused?.name,focusValue=focused?.value,scroll=body.scrollTop;let anchor=null;
 if(samePicker&&!previous?.sealed){
  const bounds=body.getBoundingClientRect(),bottom=Math.min(bounds.bottom,$('#modal-footer').getBoundingClientRect().top);
  for(const input of [focused,...$$('[name="andromeda-outbound"]:checked,[name="andromeda-return"]:checked')]){
   if(!input?.matches('[name="andromeda-outbound"],[name="andromeda-return"]'))continue;
   const row=input.closest('.flight-option'),rect=row?.getBoundingClientRect();
   if(rect?.height>0&&rect.top>=bounds.top&&rect.bottom<=bottom){anchor={name:input.name,value:input.value,top:rect.top};break;}
  }
 }
 rememberProviderView(o,'andromeda-flights',quote,previous?.error||'',previous?.pending);andromedaQuoteDraft={offer:o,quote};
 const view=retainedProviderView(o),receipt=repricing&&!view.pending&&!view.error&&!view.sealed?andromedaApplicationReceipt(o,quote,h):null;
 if(repricing)andromedaApplicationDraft=receipt;
 const sealed=repricing&&view.sealed,price=receipt?.price??null,status=sealed?view.error||'Цена и наличие тура пока неизвестны.':receipt?'Подтверждённая цена':view.pending?'Уточняем полную цену тура…':'Цена требует подтверждения';
 const direction=(flights,caption,name)=>`<fieldset class="flight-options"><legend>${caption}</legend>${flights.map((f,i)=>`<label class="flight-option"><div class="flight-option-heading"><input type="radio" name="andromeda-${name}" value="${esc(f.flightRef)}" ${i===0?'checked':''}><span><strong>${esc(f.name||'Рейс '+(i+1))}</strong><small>${esc([data.text(f.departure?.port),data.text(f.arrival?.port)].filter(Boolean).join(' → '))}</small>${andromedaFlightPriceHTML(f)}</span></div></label>`).join('')}</fieldset>`;
 const options=`<p class="flight-picker-note">Выберите один рейс туда и один обратно. Доплаты показаны в валюте оператора. Одна общая доплата может повторяться у обоих рейсов — они не складываются.</p>${direction(outbound,'Туда','outbound')}${direction(inbound,'Обратно','return')}<p class="flight-picker-note" id="andromeda-flight-price-status" role="status">${receipt?'Подтверждённая цена выбранного тура':sealed?esc(status):view.pending?'Уточняем полную цену тура с выбранными рейсами…':'Итоговая цена тура пока не подтверждена. Проверьте выбранные рейсы.'}</p>${sealed?'':`<p class="error-text" id="andromeda-quote-error" role="alert">${esc(view.error||'')}</p>`}`;
 showModal('andromeda-flights',sealed?'Цена тура не подтверждена':receipt?'Тур подтверждён':'Выберите перелёт','ANDROMEDA · ПРОВЕРКА ТУРА',repricing?(sealed?`<p class="error-text" id="andromeda-quote-error" role="alert">${esc(status)}</p>`:'')+providerTourBodyHTML(o,h,options,price):`<div class="flight-picker-context"><strong>${esc(h.name)}</strong><span>${dateText(o.day)} · ${nightsText(o.nights)} · ${guestsText(o)}</span></div>${options}`,true);
 $('#modal').classList.add(repricing?'tour-dialog':'flight-picker-dialog');$('#modal-footer').hidden=false;
 $('#modal-footer').innerHTML=repricing?offerDetailFooterHTML({total:price,pricePending:price===null},sealed?`<button class="primary" data-action="all-offers" data-id="${h.id}">К вариантам тура</button>`:receipt?andromedaApplicationAction(o,receipt):'<button class="primary" data-action="apply-andromeda-flights">Проверить выбранные рейсы</button>',esc(status)):'<button class="secondary" data-action="modal-back">Отмена</button><button class="primary" data-action="apply-andromeda-flights">Проверить выбранные рейсы</button>';
 for(const [name,value] of [['andromeda-outbound',view.outbound],['andromeda-return',view.inbound]]){
  const inputs=$$('[name="'+name+'"]'),chosen=inputs.find(input=>input.value===value);
  if(chosen)chosen.checked=true;
  inputs.forEach(input=>input.disabled=!!view.sealed||!!view.pending&&!repricing);
 }
 const apply=$('[data-action="apply-andromeda-flights"]');if(apply)apply.disabled=!!view.pending||!!view.sealed;
 if(sealed)body.scrollTop=0;
 else if(samePicker){
  if(focusName)$$('[name="'+focusName+'"]')?.find(input=>input.value===focusValue)?.focus({preventScroll:true});
  body.scrollTop=scroll;
  const input=anchor&&$$('[name="'+anchor.name+'"]')?.find(input=>input.value===anchor.value);
  if(input)body.scrollTop+=input.closest('.flight-option').getBoundingClientRect().top-anchor.top;
 }
}
function andromedaApplicationReceipt(o,quote,h){
 const price=Number(quote?.finalPrice?.amount),offerRef=String(o?.raw?.offerRef||o?.raw?.offer_context?.offer_ref||'');
 if(!o||!h||!andromedaQuoteCurrent(quote)||quote?.state!=='quote_verified'||quote?.finalPriceVerified!==true||quote?.flightSelectionRequired!==false
   ||quote?.finalPrice?.currency!=='RUB'||!Number.isFinite(price)||price<=0||!(/^offer_[a-f0-9]{64}$/).test(offerRef)
   ||!Array.isArray(quote.flights))return null;
 const view=retainedProviderView(o);
 if(quote.repricing?.enabled===true&&view&&(view.sealed||quote.flights.length!==2||quote.flights.find(f=>f.direction==='0')?.flightRef!==view.outbound||quote.flights.find(f=>f.direction==='1')?.flightRef!==view.inbound))return null;
 return Object.freeze({provider:'andromeda',offerRef,priceKind:'verified',finalPriceVerified:true,expiresAt:quote.expiresAt,departure:String(o.origin||state.search.origin||''),hotel:String(h.name||''),country:String(countryNames[h.country]||''),
  resort:String(h.resort||''),day:o.day,nights:o.nights,adults:o.adults,ages:Object.freeze([...(o.ages||[])]),
  room:String(o.room||''),meal:String(mealLabel(o)||''),operator:String(o.operator||''),price,currency:'RUB',
  flights:Object.freeze(quote.flights.map(f=>Object.freeze({direction:String(f.direction||''),name:String(f.name||''),
    datebeg:String(f.datebeg||''),dateend:String(f.dateend||''),class:String(f.class||''),
    departure:f.departure?structuredClone(f.departure):null,arrival:f.arrival?structuredClone(f.arrival):null})))});
}
function openAndromedaVerified(o,quote){
 if(!andromedaQuoteCurrent(quote)){showAndromedaExpired(o);return;}
 const h=selectedTourHotel(o),receipt=andromedaApplicationReceipt(o,quote,h),price=Number(quote.finalPrice?.amount);
 if(!receipt){selectedOffer={...o,loading:false,quoteError:'Andromeda не подтвердил итоговую цену.'};renderRealOffer();return;}
 rememberProviderView(o,'andromeda-verified',quote);andromedaQuoteDraft=null;andromedaApplicationDraft=receipt;selectedOffer={...o,loading:false};
 showModal('andromeda-verified','Тур подтверждён','ПЕРЕЛЁТ И ПОЛНАЯ ЦЕНА',providerTourBodyHTML(o,h,quote.flights.map(andromedaFlightRoute).join(''),price),true);
 $('#modal').classList.add('tour-dialog');$('#modal-footer').hidden=false;$('#modal-footer').innerHTML=offerDetailFooterHTML({total:price},(quote.repricing?.enabled===true&&quote.flightChoices?.length>2?'<button class="secondary" data-action="edit-andromeda-flights">Изменить рейсы</button>':'')+andromedaApplicationAction(o,receipt),'Подтверждённая цена выбранного тура');
}
function openAndromedaApplicationPreview(acceptedPrice){
 const receipt=andromedaApplicationDraft,view=retainedProviderView(selectedOffer);if(!receipt||!view||!['andromeda-verified','andromeda-flights'].includes(modalType)||view.pending||view.error||view.sealed||view.result?.state!=='quote_verified'||modalType==='andromeda-flights'&&view.result?.repricing?.enabled!==true)return;
 const current=andromedaApplicationReceipt(selectedOffer,view.result,selectedTourHotel(selectedOffer));if(!current||current.offerRef!==receipt.offerRef||current.price!==receipt.price)return;
 if(!andromedaQuoteCurrent(receipt)){showAndromedaExpired(selectedOffer);return;}
 if(Number(selectedOffer.total)!==current.price&&view.acceptedApplicationPrice!==current.price){
  if(acceptedPrice!==String(current.price))return;
  view.acceptedApplicationPrice=current.price;
 }
 const flights=receipt.flights.length?receipt.flights.map(f=>andromedaFlightRoute(f)).join(''):'<p class="tour-missing">Рейсы не указаны поставщиком в подтверждённом ответе.</p>';
 const contactOnly=window.V2_CONFIG?.search3ContactMode==='messenger-only';
 showModal('provider-application',contactOnly?'Связь по туру':'Заявка на тур',contactOnly?'ВЫБРАННЫЙ ТУР':'ПРОВЕРКА БЕЗ ОТПРАВКИ',providerApplicationBodyHTML(receipt,flights,selectedTourHotel(selectedOffer)?.id),true);
 $('#modal').classList.add('application-dialog');$('#modal-footer').hidden=false;$('#modal-footer').innerHTML=providerApplicationFooterHTML(receipt);
 if(contactOnly)bindMessenger();else window.AnyTourPrototypeLead.bindProviderApplication(receipt);
}
async function applyAndromedaFlightChoice(){
 const draft=andromedaQuoteDraft,repricing=draft?.quote?.repricing?.enabled===true,view=retainedProviderView(draft?.offer);if(!draft||modalType!=='andromeda-flights'||view?.sealed||view?.pending&&!repricing)return;
 const outbound=$('input[name="andromeda-outbound"]:checked')?.value,back=$('input[name="andromeda-return"]:checked')?.value;
 if(!outbound||!back)return;
 selectionGeneration++;const button=$('[data-action="apply-andromeda-flights"]');if(button)button.disabled=true;andromedaApplicationDraft=null;
 $('#andromeda-quote-error').textContent='';
 rememberProviderView(draft.offer,'andromeda-flights',draft.quote,'',true);
 if(repricing)openAndromedaFlightChoice(draft.offer,draft.quote);
 else{$('#andromeda-flight-price-status').textContent='Уточняем полную цену тура с выбранными рейсами…';$$('[name="andromeda-outbound"],[name="andromeda-return"]').forEach(input=>input.disabled=true);}
 try{
  const quote=await data.verifyAndromeda(draft.offer,{provider:'andromeda',outbound_ref:outbound,return_ref:back});
  if(repricing){const current=retainedProviderView(draft.offer);if(!current||current.outbound!==outbound||current.inbound!==back)return;}
  if(quote.state!=='quote_verified')throw new Error('Andromeda не подтвердил выбранный перелёт.');
  rememberProviderView(draft.offer,'andromeda-verified',quote);
  if(!$('#modal').open||modalType!=='andromeda-flights'||selectedOffer?.raw!==draft.offer.raw)return;
  if(repricing&&retainedProviderView(draft.offer)?.editing)openAndromedaFlightChoice(draft.offer,quote);else openAndromedaVerified(draft.offer,quote);
 }catch(error){
  if(repricing){
   const current=retainedProviderView(draft.offer);if(error.code==='quote_superseded'||!current)return;
   if(error.code!=='quote_pair_budget_exhausted'&&!(error.code==='quote_operation_pending'&&error.retryable===true)){
    current.sealed=true;rememberProviderView(draft.offer,'andromeda-flights',current.result,error.message);andromedaApplicationDraft=null;
    if($('#modal').open&&['andromeda-flights','andromeda-verified'].includes(modalType)&&selectedOffer?.raw===draft.offer.raw)openAndromedaFlightChoice(draft.offer,current.result);
    return;
   }
   if(current.outbound!==outbound||current.inbound!==back)return;
   rememberProviderView(draft.offer,'andromeda-flights',draft.quote,error.message);
   if($('#modal').open&&modalType==='andromeda-flights'&&selectedOffer?.raw===draft.offer.raw)openAndromedaFlightChoice(draft.offer,draft.quote);
   return;
  }
  if(retainedProviderView(draft.offer)){if(error.retryable===false)providerViews.delete(draft.offer.key);else rememberProviderView(draft.offer,'andromeda-flights',draft.quote);}
  if($('#modal').open&&modalType==='andromeda-flights'&&selectedOffer?.raw===draft.offer.raw){
   if(error.retryable===false){
    andromedaQuoteDraft=null;selectedOffer={...draft.offer,loading:false,quoteError:error.message,quoteErrorCode:error.code,quoteErrorTerminal:true};renderRealOffer();
   }else{$('#andromeda-quote-error').textContent=error.message;$('#andromeda-flight-price-status').textContent='Полная цена тура пока не подтверждена.';button.disabled=false;$$('[name="andromeda-outbound"],[name="andromeda-return"]').forEach(input=>input.disabled=false);}
  }
 }
}
function anexApplicationReceipt(o,result,h){
 const raw=o?.raw,price=Number(result?.calculatedTotal?.amount);
 if(!o||!h||o.provider!=='anex'||raw?.anexKind!=='concrete'||raw?.anexSessionCurrent!==true
   ||!(/^anex_online:[a-f0-9]{64}$/).test(String(raw.offerRef||''))||!(/^[a-f0-9]{32}$/).test(String(raw.searchRef||''))
   ||!Number.isInteger(raw.anexGeneration)||raw.anexGeneration<1||!Number.isSafeInteger(Number(raw.anexLocalHotelId))
   ||Number(raw.anexLocalHotelId)<1||result?.state!=='additional_prices'||result?.finalPriceVerified!==false
   ||result?.arithmeticApplied!==true||result?.calculatedTotal?.currency!=='RUB'||!Number.isFinite(price)||price<=0)return null;
 return Object.freeze({provider:'anex',offerRef:String(raw.offerRef),searchRef:String(raw.searchRef),generation:raw.anexGeneration,
  localHotelId:Number(raw.anexLocalHotelId),priceKind:'estimate',finalPriceVerified:false,hotel:String(h.name||''),
  country:String(countryNames[h.country]||''),resort:String(h.resort||''),day:o.day,nights:o.nights,adults:o.adults,
  ages:Object.freeze([...(o.ages||[])]),room:String(o.room||''),meal:String(mealLabel(o)||''),operator:String(o.operator||'ANEX'),
  price,currency:'RUB',flights:Object.freeze([])});
}
let messengerOwners=null,messengerUi=null;
function messengerContactOnly(){return window.V2_CONFIG?.search3ContactMode==='messenger-only';}
function contactActionLabel(fallback){return messengerContactOnly()?'Выбрать способ связи':fallback;}
function messengerReviewFixture(){
 return messengerContactOnly()&&window.V2_CONFIG?.search3PublicEntry==='review'&&data.preview===true&&data.live!==true?data.messengerContactPreview:null;
}
function messengerUnavailableText(){return 'Переход в Telegram и MAX сейчас недоступен. Выбранный тур сохранён. Можно вернуться к его условиям.';}
function messengerAvailable(receipt){
 return data.live===true&&window.V2_CONFIG?.search3MessengerEnabled===true&&typeof data.messengerHandoff==='function'
  &&!!window.AnyTourSearch3MessengerContextV1&&!!window.AnyTourSearch3MessengerFlowV1
  &&(receipt===anexApplicationDraft&&receipt?.finalPriceVerified===true
    ||receipt?.provider==='tourvisor'&&!!data.tourvisorHandoffSelection?.(receipt,selectedTourHotel(receipt)));
}
function messengerInput(){
 const o=selectedOffer,h=selectedTourHotel(o);
 if(!$('#modal').open||!h)return null;
 if(modalType==='selected-tour'){
  const ready=leadReadyOffer(o),selection=ready&&data.tourvisorHandoffSelection?.(ready,h);
  if(!selection||!messengerAvailable(ready))return null;
  const pair=flightPairFor(ready),deadlines=[ready.tour?.expiresAt,pair?.expiresAt].filter(value=>Number.isSafeInteger(value)&&value>0);
  return {revision:selectionGeneration,offer:ready,hotel:h,selector:selection.selector,requestParty:selection.party,
   price:{state:'checked',currency:'RUB',description:'Цена Tourvisor за всю группу; окончательный расчёт не подтверждён.',expiresAt:deadlines.length?Math.min(...deadlines):null}};
 }
 const r=anexApplicationDraft,v=retainedProviderView(o);
 if(modalType!=='anex-application'||!messengerAvailable(r)||o.loading||o.flightsLoading||o.quoteError
  ||v?.type!=='anex-quote'||v.pending||v.error||v.sealed||v.result?.state!=='quote_verified'
  ||v.choice!==r.choiceRef||Number(v.result.finalPrice?.amount)!==r.price)return null;
 return {revision:selectionGeneration,offer:o,hotel:h,application:r,
  price:{state:'checked',currency:'RUB',description:'Цена с выбранными рейсами',expiresAt:r.expiresAt}};
}
function messengerContactHTML(receipt){
 const only=messengerContactOnly(),review=messengerReviewFixture(),available=messengerAvailable(receipt);
 if(!available&&!only)return window.AnyTourPrototypeLead.markup();
 const title=only&&!review?'Выберите мессенджер':'Как вам удобнее продолжить?';
 const intro=review?'Выберите мессенджер, чтобы посмотреть пример перехода.':only?'':'Передадим выбранный тур в диалог. Номер телефона для этого не нужен.';
 const status=review?review.ready:only&&!available?messengerUnavailableText():'Подготавливаем переход…';
 const checkAction='<button id="messenger-check" class="text-button" data-action="messenger-check" hidden>Проверить переход</button>';
 const recoveryActions=only?`<div class="messenger-recovery-actions">${checkAction}<button class="text-button" data-action="modal-back">Вернуться к туру</button></div>`:checkAction;
 return `<section id="messenger-entry" class="messenger-entry"${only?' data-search3-public-contact="messenger-only"':''}${review?' data-search3-review-messenger="true"':''}><div id="messenger-methods"><h3>${title}</h3>${intro?`<p class="modal-intro">${intro}</p>`:''}<div class="messenger-methods"><button class="primary" data-action="messenger-open" data-platform="telegram" disabled>Telegram</button><button class="secondary" data-action="messenger-open" data-platform="max" disabled>MAX</button>${only?'':'<button class="text-button" data-action="messenger-phone">По телефону</button>'}</div><p id="messenger-status" class="modal-intro" role="status" aria-live="polite">${status}</p>${recoveryActions}</div>${only?'':`<div id="messenger-phone" hidden>${window.AnyTourPrototypeLead.markup()}<button class="text-button" data-action="messenger-other">Другой способ связи</button></div>`}</section>`;
}
function sameMessengerReview(observation,snapshot){
 if(!observation||observation.source!==snapshot.source||observation.hotel?.uiId!==snapshot.hotel.uiId||observation.hotel?.name!==snapshot.hotel.name
  ||observation.price?.currency!==snapshot.price.currency||Number(observation.price?.amount)!==Number(snapshot.price.amount))return false;
 for(const field of ['origin','departure','nights','adults'])if(observation.trip?.[field]!==snapshot.trip[field])return false;
 for(const field of ['room','meal'])if(observation.stay?.[field]!==snapshot.stay[field])return false;
 return JSON.stringify(observation.trip?.childAges)===JSON.stringify(snapshot.trip.childAges)&&JSON.stringify(observation.flights)===JSON.stringify(snapshot.flights);
}
function messengerActive(ui){
 return messengerUi===ui&&ui.scope===$('#messenger-entry')&&ui.scope.isConnected&&$('#modal').open&&['anex-application','selected-tour'].includes(modalType);
}
function showPhoneAlternative(scope,available){
 if(messengerContactOnly())return;
 const methods=scope.querySelector('#messenger-methods'),phone=scope.querySelector('[data-action="messenger-phone"]');
 if(!phone)return;
 methods.classList.toggle('phone-alternative',available);
 const heading=scope.querySelector('#messenger-methods > h3'),back=scope.querySelector('[data-action="messenger-other"]');
 if(heading)heading.textContent=available?'Обратный звонок':'Как вам удобнее продолжить?';
 if(back)back.textContent=available?'Свернуть форму':'Другой способ связи';
 phone.className=available?'primary':'text-button';
 phone.textContent=available?'Оставить номер':'По телефону';
}
function renderMessenger(ui,result){
 if(!messengerActive(ui))return;
 if(ui.demo){
  const current=ui.offer===selectedOffer&&ui.revision===selectionGeneration;
  for(const button of ui.scope.querySelectorAll('[data-action="messenger-open"]'))button.disabled=!current||result.state!=='prepared';
  ui.scope.querySelector('#messenger-status').textContent=current?(result.state==='prepared'?ui.demo.ready:ui.demo.unavailable):'Условия тура изменились. Вернитесь к выбору тура.';
  ui.scope.querySelector('#messenger-check').hidden=true;
  return;
 }
 const modal=$('#modal'),tourvisor=ui.snapshot.source==='tourvisor';
 const matched=result.observation&&sameMessengerReview(result.observation,ui.snapshot);
 if(tourvisor&&modal.dataset?.quoteExpired!=='1'){
  // The prepared observation supplies the deadline when the UI quote has none.
  const deadlines=[ui.snapshot.price.expiresAt,matched?result.observation.price.expiresAt:null,ui.priceExpiresAt].filter(Number.isSafeInteger);
  const observedPriceExpired=result.state==='expired'&&!result.observation;
  ui.priceExpiresAt=observedPriceExpired?0:deadlines.length?Math.min(...deadlines):null;
  refreshProviderQuoteExpiry();
 }
 const current=messengerOwners.selection.isCurrent(ui.snapshot),quoteExpired=modal.dataset?.quoteExpired==='1';
 const state=quoteExpired?'expired':current?result.state:'stale';
 const ready=matched&&['prepared','ready'].includes(state);
 for(const button of ui.scope.querySelectorAll('[data-action="messenger-open"]'))button.disabled=!ready||ui.busy;
 const messages={preparing:'Подготавливаем переход…',pending:'Подготавливаем ссылку…',prepared:'Выбранный тур готов к передаче.',ready:'Выбранный тур готов к передаче.',
  unknown:'Пока не удалось подтвердить переход. Проверьте его состояние.',missing:'Переход не подтверждён. Можно выбрать другой способ связи.',
  unavailable:'Не удалось подготовить переход. Можно связаться по телефону или вернуться к выбору тура.',
  revoked:'Переход отменён.',revoke_unknown:'Уточняем отмену перехода.',expired:'Срок перехода истёк.',stale:'Условия тура изменились. Вернитесь к выбору тура.'};
 const reasonMessages={handoff_limit:'Достигнут лимит переходов. Можно связаться по телефону.',
  handoff_stale:'Срок перехода истёк. Вернитесь к выбору тура.',handoff_session_changed:'Условия тура изменились. Вернитесь к выбору тура.',
  retained_fact_missing:'Не удалось подготовить выбранный тур для передачи. Можно связаться по телефону или вернуться к выбору тура.',
  forbidden:'Сессия поиска недоступна. Вернитесь к выбору тура.',
  signer_unavailable:'Telegram и MAX сейчас недоступны. Можно связаться по телефону.',
  temporarily_unavailable:'Telegram и MAX сейчас недоступны. Можно связаться по телефону.'};
 if(messengerContactOnly()){
  messages.prepared=messages.ready='Запустите бота. Номер телефона не нужен.';
  messages.unknown='Не удалось подтвердить переход. Проверьте его состояние или вернитесь к выбранному туру.';
  messages.missing='Переход не подтверждён. Вернитесь к выбранному туру.';messages.unavailable=messengerUnavailableText();
  for(const key of ['handoff_limit','retained_fact_missing','signer_unavailable','temporarily_unavailable'])reasonMessages[key]=messages.unavailable;
 }
 const reason=state==='unavailable'?reasonMessages[result.failure?.code]:null;
 const status=ui.scope.querySelector('#messenger-status');
 status.textContent=quoteExpired?(tourvisor?'Срок проверки цены истёк. Вернитесь к вариантам тура.':'Срок подтверждения цены истёк. Вернитесь к вариантам тура.')
  :matched||!result.observation?reason||messages[state]||messages.unavailable:'Условия тура изменились. Вернитесь к выбору тура.';
 const check=ui.scope.querySelector('#messenger-check');
 // A status check needs an existing operation. Do not disguise another freeze as a check.
 check.hidden=!current||ui.busy||!result.canCheck||!['unknown','unavailable','revoke_unknown'].includes(state);check.disabled=ui.busy;
 // A failed handoff must not keep promising delivery. A pending operation,
 // expired price or changed session keeps its own recovery path.
 const fallback=state==='unavailable'&&!ui.busy&&check.hidden&&(matched||!result.observation)
  &&!['forbidden','handoff_stale','handoff_session_changed'].includes(result.failure?.code);
 showPhoneAlternative(ui.scope,fallback);
}
function bindMessenger(){
 const scope=$('#messenger-entry');if(!scope)return;
 const demo=messengerReviewFixture();
 if(demo){
  const ui={scope,demo,offer:selectedOffer,revision:selectionGeneration,intent:0,busy:false,mode:'bots'};messengerUi=ui;
  renderMessenger(ui,{state:'prepared'});return;
 }
 try{
  if(!messengerOwners){
   const selection=window.AnyTourSearch3MessengerContextV1.createSession(messengerInput);
   messengerOwners={selection,flow:window.AnyTourSearch3MessengerFlowV1.createSession({selection,request:(action,fields)=>data.messengerHandoff(action,fields)})};
  }
  const ui={scope,snapshot:messengerOwners.selection.capture(),intent:0,busy:false,mode:'bots'};messengerUi=ui;
  // This contact-entry intent freezes only. A bot click is the separate CREATE.
  messengerOwners.flow.prepare(ui.snapshot).then(result=>renderMessenger(ui,result));
 }catch{showPhoneAlternative(scope,true);scope.querySelector('#messenger-status').textContent=messengerContactOnly()?messengerUnavailableText():'Не удалось подготовить переход. Можно выбрать другой способ связи.';}
}
function messengerPhone(show){
 if(messengerContactOnly())return;
 const scope=$('#messenger-entry');if(!scope)return;
 if(messengerUi?.scope===scope){messengerUi.intent++;messengerUi.mode=show?'phone':'bots';}
 scope.querySelector('#messenger-methods').hidden=show;scope.querySelector('#messenger-phone').hidden=!show;
 const submit=$('[data-messenger-phone-submit]');if(submit)submit.hidden=!show;
 if(show){
  const phone=scope.querySelector('[name="phone"]');
  phone?.focus({preventScroll:true});
  phone?.scrollIntoView?.({block:'nearest',behavior:'instant'});
 }
 else{
  if(messengerUi?.scope===scope)renderMessenger(messengerUi,messengerOwners.flow.view(messengerUi.snapshot));
  $('#modal-body').scrollTop=0;
 }
}
async function messengerOpen(platform){
 const ui=messengerUi;if(!ui||!messengerActive(ui)||ui.mode!=='bots'||ui.busy||!['telegram','max'].includes(platform))return;
 if(ui.demo){renderMessenger(ui,{state:'unavailable'});return;}
 const intent=++ui.intent;ui.busy=true;renderMessenger(ui,messengerOwners.flow.view(ui.snapshot));
 try{
  let result=messengerOwners.flow.view(ui.snapshot);
  if(!sameMessengerReview(result.observation,ui.snapshot))return;
  if(!result.links)result=await messengerOwners.flow.create(ui.snapshot);
  if(!messengerActive(ui)||ui.mode!=='bots'||ui.intent!==intent)return;
  const link=messengerOwners.flow.link(ui.snapshot,platform);
  if(link&&sameMessengerReview(result.observation,ui.snapshot)){
   try{rememberMessengerDeparture(result.observation);}catch{}
   window.location.assign(link);
  }
 }finally{ui.busy=false;renderMessenger(ui,messengerOwners.flow.view(ui.snapshot));}
}
async function messengerCheck(){
 const ui=messengerUi;if(!ui||!messengerActive(ui)||ui.busy||ui.demo)return;
 ui.busy=true;renderMessenger(ui,messengerOwners.flow.view(ui.snapshot));
 try{
  const state=messengerOwners.flow.view(ui.snapshot);if(!state.canCheck)return;
  renderMessenger(ui,await messengerOwners.flow.status(ui.snapshot));
 }finally{ui.busy=false;renderMessenger(ui,messengerOwners.flow.view(ui.snapshot));}
}
function openAnexApplicationPreview(){
 const receipt=anexApplicationDraft;if(!receipt)return;
 const contactOnly=window.V2_CONFIG?.search3ContactMode==='messenger-only';
 const view=retainedProviderView(selectedOffer);if(receipt.finalPriceVerified===true&&(modalType!=='anex-quote'||view?.type!=='anex-quote'||view.pending||view.error||view.sealed||view.result?.state!=='quote_verified'||view.choice!==receipt.choiceRef||Number(view.result.finalPrice?.amount)!==receipt.price))return;
 if(receipt.finalPriceVerified===true){
  if(receipt.expiresAt*1000<=Date.now()){openAnexPackageQuote(selectedOffer,view.result);return;}
  window.AnyTourPublicAnalyticsV1?.provider(receipt);
  showModal('anex-application',contactOnly?'Связь по туру':messengerAvailable(receipt)?'Связь по выбранному туру':'Заявка на тур',contactOnly||messengerAvailable(receipt)?'ВЫБРАННЫЙ ТУР':'ПРОВЕРКА БЕЗ ОТПРАВКИ',providerApplicationBodyHTML(receipt,receipt.flights.map(f=>`<p><strong>${f.direction==='0'?'Туда':'Обратно'}</strong><br>${anexLegHTML(f.name)}</p>`).join(''),selectedTourHotel(selectedOffer)?.id,'',anexAirportNotice(receipt.flights.map(f=>({direction:f.direction,label:f.name})))),true);
  $('#modal').classList.add('application-dialog');$('#modal-footer').hidden=false;$('#modal-footer').innerHTML=providerApplicationFooterHTML(receipt,selectedOffer?.total,anexBudgetWarningHTML(receipt.price));
  if(!contactOnly)window.AnyTourPrototypeLead.bindProviderApplication(receipt);bindMessenger();return;
 }
 showModal('anex-application',contactOnly?'Связь по туру':'Заявка на тур','ANEX · РАСЧЁТНАЯ СТОИМОСТЬ',providerApplicationBodyHTML(receipt,'',selectedTourHotel(selectedOffer)?.id,anexEstimateBreakdownHTML(receipt,view)),true);
 $('#modal').classList.add('application-dialog');$('#modal-footer').hidden=false;$('#modal-footer').innerHTML=providerApplicationFooterHTML(receipt);
 if(contactOnly)bindMessenger();else window.AnyTourPrototypeLead.bindProviderApplication(receipt);
}
function openExpiredAnexPackage(o,h){
 const s=state.search,f=state.filters;
 const conditions=[
  ['Маршрут',s.origin+' → '+destinationLabel(appliedDestination(),true)],
  [departureScopeLabel(s),departureScopeValue(s)],
  ['Отдых',durationText(s)],
  ['Туристы',appliedPartyLabel(s)],
  ['Питание',mealFieldText(f.meals)||'Любое'],
  ['Бюджет',budgetLabel(f)]
 ];
 selectedOffer={...o,loading:false};anexApplicationDraft=null;
 providerViews.set(o.key,{offer:selectedOffer,type:'anex-quote',result:null,priceExpired:true});
 showModal('anex-quote','Срок действия цены истёк','ВЫБРАННЫЙ ТУР',
  `<div class="expired-package"><p class="expired-package-stay"><strong>${esc(h.name)}</strong> · ${esc(roomLabel(o))}</p><p id="anex-package-status" class="saved-tour-notice" role="status">Посмотрите другие варианты тура или обновите поиск с теми же условиями.</p><section aria-labelledby="expired-package-search"><h3 id="expired-package-search">Ваш поиск</h3><dl class="saved-stay-summary">${conditions.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl></section></div>`,true);
 $('#modal').classList.add('tour-dialog','expired-package-dialog');
 const footer=$('#modal-footer');footer.hidden=false;
 footer.innerHTML=`<button class="primary" data-action="all-offers" data-id="${h.id}">К вариантам тура</button><button class="secondary" data-action="refresh-expired-package">Обновить поиск</button>`;
 $('#modal-title').focus({preventScroll:true});
}
const anexFlightViews=new WeakMap();
// Only lay out the complete, unambiguous ANEX label. Opaque labels are kept verbatim.
function anexLegHTML(label){
 const segments=anexSegments(label);
 if(!segments)return esc(label);
 return segments.map(([carrier,number,from,to,origin,destination],index)=>{
  const overnight=to.endsWith('+1')&&!from.includes('+');
  return `<span class="anex-segment">${anexTransferNote(segments,index)}<span class="anex-schedule"><b>${esc(from)} → ${esc(to)}</b> <span>${esc(carrier)} · ${esc(number)}</span></span><span>${anexPlaceHTML(origin)} → ${anexPlaceHTML(destination)}</span>${overnight?'<span class="anex-leg-note">Прилёт на следующий день</span>':''}</span>`;
 }).join('');
}
// Presentation only. Keep the original labels for airport comparisons,
// itinerary grouping and the exact flight data passed to the application.
function anexPlaceHTML(value){
 const parts=value.split(',').map(p=>p.trim());
 if(parts.length!==2||!parts[0])return esc(value);
 const [city,airport]=parts;
 const normalized=s=>s.toLowerCase().replace(/[-\s]+/g,' ');
 const name=airport.replace(/ (?:[A-ZА-Я]|\d{1,2})$/u,'');
 return esc(normalized(city)===normalized(airport)||normalized(city)===normalized(name)?airport:value);
}
function anexSegments(label){
 const segments=String(label||'').split(' / ').map(row=>row.split(' · '));
 const time=/^(?:[01]\d|2[0-3]):[0-5]\d(?:\+\d+)?$/;
 return segments.every(fields=>fields.length===6&&fields.every(Boolean)&&time.test(fields[2])&&time.test(fields[3]))?segments:null;
}
function anexRoundTripNotice(legs){
 // These are the endpoints of two journeys, not a connection. City-only
 // labels (including "Бангкок, Бангкок") do not identify an airport.
 if(legs.length!==2)return '';
 const directed=legs.some(leg=>leg.direction!=null);
 const route=i=>anexSegments((directed?legs.find(leg=>leg.direction===String(i)):legs[i])?.label);
 const out=route(0),back=route(1);
 if(!out||!back)return '';
 const endpoint=value=>{
  const label=value.trim().replace(/\s+/g,' ').toUpperCase();
  if(/^(?:БАНГКОК,? )?(?:СУВАРНАБХУМИ(?: ИНТЕРНЕШНЛ)?|BKK)$/.test(label))return ['Бангкок','Суварнабхуми'];
  if(/^(?:БАНГКОК,? )?(?:ДОН МУАНГ(?: ИНТЕРНЕШНЛ)?|DMK)$/.test(label))return ['Бангкок','Дон Муанг'];
  const name=label.replace(/^МОСКВА,? /,'');
  if(/^(?:ДОМОДЕДОВО|DME)$/.test(name))return ['Москва','Домодедово'];
  if(/^(?:ВНУКОВО|VKO)$/.test(name))return ['Москва','Внуково'];
  if(/^(?:ШЕРЕМЕТЬЕВО(?: [A-FАВСДЕ])?|SVO)$/.test(name))return ['Москва','Шереметьево'];
  return null;
 };
 const compare=(a,b,away)=>{
  const left=endpoint(a),right=endpoint(b);
  if(!left||!right||left[0]!==right[0]||left[1]===right[1])return '';
  return `<span><b>${left[0]}</b> · ${away?'прилёт':'вылет'} — ${left[1]}, ${away?'вылет':'прилёт'} — ${right[1]}</span>`;
 };
 const notes=compare(out[out.length-1][5],back[0][4],true)+compare(out[0][4],back[back.length-1][5],false);
 return notes?`<span class="anex-connection-alert anex-round-trip"><strong>Разные аэропорты</strong>${notes}</span>`:'';
}
function anexAirportNotice(legs){
 // A terminal suffix or a spelling change alone is not evidence of an
 // airport transfer. Preserve the supplied labels and never infer timing.
 const airport=value=>{
  const label=value.trim().replace(/\s+/g,' ').toUpperCase();
  if(/^(?:ПЕКИН,? )?(?:ДАСИН|DAXING|PKX)$/.test(label))return 'PKX';
  if(/^(?:ПЕКИН,? )?(?:КАПИТАЛ|ШОУДУ|CAPITAL|PEK)$/.test(label))return 'PEK';
  return '';
 };
 return anexRoundTripNotice(legs)+legs.map((leg,i)=>{
  const route=anexSegments(leg.label);
  if(!route||route.length<2)return '';
  return route.slice(1).map((next,n)=>{
   const previous=route[n],arrival=previous[5].trim(),departure=next[4].trim();
   if(!arrival||!departure||arrival.toLowerCase()===departure.toLowerCase())return '';
   // This connection is called out on the actual segment, including both labels.
   if(anexConnection(route,n+1,true))return '';
   const a=airport(arrival),b=airport(departure);
   if(a&&a===b)return '';
   const change=!!(a&&b);
   const direction=leg.direction==='0'?'Туда':leg.direction==='1'?'Обратно':i?'Обратно':'Туда';
   return `<span class="anex-connection-alert${change?' anex-airport-change':''}"><strong>${direction} · ${change?'смена аэропорта':'проверьте стыковку'}</strong><span>${esc(arrival)} → ${esc(departure)}</span></span>`;
  }).join('');
 }).join('');
}
function anexConnection(segments,index,includeTerminals=false){
 const previous=segments[index-1],next=segments[index],code=value=>value.replace(/\s+/g,'').toUpperCase();
 if(!previous||!/[1-9]/.test(previous[1])||!/[1-9]/.test(next[1])||code(previous[1])===code(next[1]))return false;
 if(previous[5]===next[4])return true;
 // Preserve the operator's two Dubai labels. Never generalise a city
 // prefix to other airports, or collapse the change in short overviews.
 return includeTerminals&&[previous[5],next[4]].every(label=>/^Дубай, Дубай [23]$/.test(label));
}
function anexTransferNote(segments,index,withAirport=false){
 if(!anexConnection(segments,index,true))return '';
 const arrival=segments[index-1][3],departure=segments[index][2];
 // An earlier clock at the same stop is ambiguous without calendar dates.
 // Never infer a day offset or a layover duration from the displayed times.
 const unclear=arrival.length===5&&departure.length===5&&departure!=='00:00'&&departure<arrival;
 const into=segments[index-1][5],outOf=segments[index][4];
 const stop=into!==outOf?' · '+anexPlaceHTML(into)+' → '+anexPlaceHTML(outOf):withAirport?' · '+anexPlaceHTML(into):'';
 const note=unclear?(withAirport||into!==outOf?'<br><b>Уточните дату вылета</b>':' · <b>уточните дату вылета</b>'):'';
 return `<span class="anex-leg-note">Пересадка${stop}${note}</span>`;
}
// A receipt has no dates for individual connections. Keep both local clocks
// and the supplier's day markers, without inventing a through-flight time.
function anexContactRoute(label){
 const route=anexSegments(label);
 if(route?.length!==2||!anexConnection(route,1,true)||!route.every(([,number,from,to])=>/[1-9]/.test(number)&&!from.startsWith('00:00')&&!to.startsWith('00:00')))return '';
 const times=route.map(([,,from,to])=>`<b>${esc(from)} → ${esc(to)}</b>`).join(' · ');
 return `<span class="anex-contact-route"><span>${anexPlaceHTML(route[0][4])} → ${anexPlaceHTML(route[1][5])}</span><span>${times}</span>${anexTransferNote(route,1,true)}</span>`;
}
function anexRouteComparable(route){
 if(!route||route.length>2)return false;
 return route.every((segment,i)=>{
  const [,number,from,to]=segment;
  if(!/[1-9]/.test(number)||from.startsWith('00:00')||to.startsWith('00:00'))return false;
  // A change of day is explicit only on the last arrival.
  if(from.includes('+')||to.includes('+')&&!(i===route.length-1&&to.endsWith('+1')))return false;
  return !i||anexConnection(route,i)&&route[i-1][3]<from;
 });
}
function anexPairOverview(legs,showCodes=false){
 if(legs.length!==2)return '';
 const routes=legs.map(leg=>anexSegments(leg.label));
 if(!routes.every(anexRouteComparable)||!routes.some(route=>route.length===2))return '';
 return routes.map((route,i)=>{
  const first=route[0],last=route[route.length-1];
  const via=route.length===2?`<span>Пересадка · ${anexPlaceHTML(first[5])}</span>`:'';
  const codes=showCodes?`<span>${route.map(segment=>esc(segment[1])).join(' · ')}</span>`:'';
  return `<span class="anex-route-brief"><span><strong>${i?'Обратно':'Туда'}</strong> <b>${esc(first[2])} → ${esc(last[3])}</b></span><span>${anexPlaceHTML(first[4])} → ${anexPlaceHTML(last[5])}</span>${via}${codes}</span>`;
 }).join('');
}
function anexPairBriefs(choices){
 if(choices.length<=3)return [];
 const times=choices.map(c=>anexPairOverview(c.legs));
 const briefs=times.map((label,i)=>label&&times.indexOf(label)!==times.lastIndexOf(label)?anexPairOverview(choices[i].legs,true):label);
 // Matching flight numbers can still hide different connection times.
 return briefs.map((label,i)=>label&&briefs.some((other,j)=>other===label&&choices[i].legs.some((leg,n)=>leg.label!==choices[j].legs[n].label))?'':label);
}
// A shared timetable identifies only the displayed flights. The supplier
// may still price each choice differently, so keep every radio and receipt.
function anexScheduleGroups(choices){
 const groups=[],bySchedule=new Map();
 choices.forEach((c,i)=>{
  const labels=c.legs.map(leg=>leg.label);
  const complete=choices.length>3&&labels.length===2&&labels.every(label=>
   anexSegments(label)?.every(([,number,from,to])=>/[1-9]/.test(number)&&!from.startsWith('00:00')&&!to.startsWith('00:00')));
  const key=complete?JSON.stringify(labels):null;
  let group=key&&bySchedule.get(key);
  if(!group){group=[];groups.push(group);if(key)bySchedule.set(key,group);}
  group.push(i);
 });
 return groups;
}
function anexSegmentTimes(legs){
 // Keep both clocks on each side of a connection. Comparing local clocks
 // across midnight does not establish a date or a layover duration.
 const routes=legs.map(leg=>anexSegments(leg.label));
 if(routes.length!==2||!routes.every(r=>r?.length===2&&anexConnection(r,1,true)
  &&r.every(([,number,from,to])=>/[1-9]/.test(number)&&!from.includes('+')&&!from.startsWith('00:00')&&!to.startsWith('00:00')&&(!to.includes('+')||to.endsWith('+1')))))return '';
 return routes.map((route,i)=>`<span class="anex-timed-leg"><strong>${i?'Обратно':'Туда'}</strong><span>${anexPlaceHTML(route[0][4])} → ${anexPlaceHTML(route[1][5])}</span>${route.map(([carrier,number,from,to],index)=>`<span class="anex-schedule"><b>${esc(from)} → ${esc(to)}</b> <span>${esc(carrier)} · ${esc(number)}</span></span>${index?'':anexTransferNote(route,1,true)}`).join('')}</span>`).join('');
}
function anexPairRowHTML(c,i,{brief,expanded,checked,disabled,priceHTML,sharedWith=null}){
 const shared=sharedWith!==null;
 const route=shared?'':c.legs.map((leg,n)=>`<span class="anex-package-leg"><strong>${n?'Обратно':'Туда'}</strong><small class="flight-option-leg">${anexLegHTML(leg.label)}</small></span>`).join('');
 const itinerary=shared
  ?`<small>Те же рейсы, что в варианте ${sharedWith+1}.${!priceHTML?' Цена проверяется отдельно.':''}</small>`
  :`<span class="anex-itinerary" id="anex-itinerary-${i}">${anexAirportNotice(c.legs)}${brief?`<span class="anex-route-overview">${brief}</span>`:route}</span>`;
 const heading=`<input type="radio" name="anex-package-choice" value="${esc(c.choiceRef)}" ${checked?'checked':''} ${disabled?'disabled':''}${shared?` aria-describedby="anex-itinerary-${sharedWith}"`:''}><span><span class="flight-option-caption"><strong>Вариант ${i+1}</strong><em class="flight-option-selected">Выбрано</em></span>${itinerary}${priceHTML?`<small class="flight-option-price">${priceHTML}</small>`:''}</span>`;
 if(shared)return `<label class="flight-option anex-pair-option anex-same-schedule"><span class="flight-option-heading">${heading}</span></label>`;
 if(!brief)return `<label class="flight-option anex-pair-option"><div class="flight-option-heading">${heading}</div></label>`;
 return `<div class="flight-option anex-pair-option anex-comparison"><label class="flight-option-heading">${heading}</label><details class="anex-route-details" ${expanded?'open':''}><summary>Все рейсы маршрута</summary>${route}</details></div>`;
}
function previousOfferListStep(id){
 return [...modalHistory].reverse().find(step=>step.type==='all-offers'&&step.route?.id===id);
}
function otherAnexOperator(item){
 // The data adapter resolves ANEX aliases across sources. A different feed alone
 // never makes the offer a different operator, and a missing name proves nothing.
 if(item.provider==='anex'||!item.operator)return false;
 const name=operatorLabel(item.operator);
 return !!name&&name!=='ANEX';
}
function alternativeTours(h,o){
 const route=previousOfferListStep(h.id)?.route;
 let alternative=false,count=0;
 const operators=new Set();
 for(const item of hotelOffers(h,{sort:false})){
  if(item.key===o.key||route&&offerRefinementFields.some(field=>route[field]&&route[field]!==item[field==='departure'?'day':field]))continue;
  alternative=true;
  if(otherAnexOperator(item)){count++;operators.add(item.operator.trim());}
 }
 return count?{scope:'other',count,operator:operators.size===1?[...operators][0]:''}:alternative?{scope:'all'}:null;
}
function openAnexPackageQuote(o,result,error='',pending=false){
 const h=selectedTourHotel(o);if(!h)return;
 const previous=retainedProviderView(o);
 if(previous?.priceExpired===true||(result?.state==='quote_verified'&&result.expiresAt*1000<=Date.now())){openExpiredAnexPackage(o,h);return;}
 const body=$('#modal-body'),samePicker=typeof modalType!=='undefined'&&modalType==='anex-quote'&&selectedOffer?.raw===o.raw&&(previous?.result?.repricing?.enabled!==true||!previous.sealed)&&!!body.querySelector('[name="anex-package-choice"]');
 const focused=samePicker?document.activeElement:null,focusName=focused?.name,focusValue=focused?.value,scroll=body.scrollTop,moreOpen=typeof modalType!=='undefined'&&modalType==='anex-quote'&&selectedOffer?.raw===o.raw&&body.querySelector('.anex-more-options')?.open===true;let anchor=null;
 if(samePicker){
  const bounds=body.getBoundingClientRect(),bottom=Math.min(bounds.bottom,$('#modal-footer').getBoundingClientRect().top);
  for(const input of [focused,$('[name="anex-package-choice"]:checked')]){
   if(!input?.matches('[name="anex-package-choice"]'))continue;
   const row=input.closest('.flight-option'),rect=row?.getBoundingClientRect(),control=input.getBoundingClientRect();
   if(rect?.height>0&&control.height>0&&control.top>=bounds.top&&control.bottom<=bottom){anchor={value:input.value,top:rect.top};break;}
  }
 }
 rememberProviderView(o,'anex-quote',result,error,pending);selectedOffer={...o,loading:false};anexApplicationDraft=null;
 const view=retainedProviderView(o),repricing=result?.repricing?.enabled===true&&!view?.sealed;
 const knownPrices=repricing&&!pending?data.anexPackagePrices?.(o)||[]:[];
 const verified=result?.state==='quote_verified'&&result.finalPriceVerified===true&&!pending&&!error&&!view?.sealed&&(!repricing||view&&(!view.choice||view.choice===result.choice.choiceRef)
  &&knownPrices.some(row=>row.choiceRef===result.choice.choiceRef&&row.finalPrice.amount===result.finalPrice.amount&&row.finalPrice.currency==='RUB'));
 if(verified){
  const raw=o.raw;anexApplicationDraft=Object.freeze({provider:'anex',offerRef:raw.offerRef,searchRef:raw.searchRef,generation:raw.anexGeneration,
   departure:String(o.origin||state.search.origin||''),localHotelId:Number(raw.anexLocalHotelId),priceKind:'verified',finalPriceVerified:true,choiceRef:result.choice.choiceRef,expiresAt:result.expiresAt,
   hotel:String(h.name||''),country:String(countryNames[h.country]||''),resort:String(h.resort||''),day:o.day,nights:o.nights,adults:o.adults,
   ages:Object.freeze([...(o.ages||[])]),room:String(o.room||''),meal:String(mealLabel(o)||''),operator:'ANEX',
   price:Number(result.finalPrice.amount),currency:'RUB',flights:Object.freeze(result.choice.legs.map((leg,i)=>Object.freeze({direction:String(i),name:leg.label})))});
 }
 const choices=result?.state==='quote_choices'||repricing&&view?.editing?result?.choices||[]:[];
 const choice=choices.find(c=>c.choiceRef===view?.choice)?.choiceRef||result?.choice?.choiceRef||choices[0]?.choiceRef;
 if(view)view.choice=choice;
 const price=verified?Number(result.finalPrice.amount):null,status=verified?'Подтверждённая цена':pending?'Уточняем полную цену тура…':'Цена требует подтверждения';
 const canCalculate=choices.length&&(repricing||!error)&&!view?.sealed;
 const recoverToResults=error&&!verified&&!canCalculate;
 const failedPair=recoverToResults&&choices.length===1,checkingPair=pending&&choices.length===1&&!error;
 const remaining=repricing?result.anexChecksExhausted?0:result.repricing.remaining_pairs:null;
 const exhausted=remaining===0;
 let priceHint=verified?'Цена выбранного варианта подтверждена. Можно выбрать другие рейсы.':'Выберите перелёт для расчёта полной цены тура.';
 if(repricing&&choices.length>1){
  const limit=remaining===1?' Осталась 1 проверка.':remaining>1?` Осталось ${remaining} проверки.`:'';
  priceHint=exhausted?'Проверки закончились.'+(knownPrices.length?' Выберите вариант с ценой.':'')
   :(verified?'Цена подтверждена. ':'')+'При смене варианта сразу уточним цену тура.'+limit;
 }
 const expandedRoutes=new Set(samePicker?Array.from(body.querySelectorAll('.anex-route-details[open]'),el=>el.closest('.anex-pair-option').querySelector('input').value):[]);
 const groups=anexScheduleGroups(choices),grouped=groups.length<choices.length;
 const briefs=anexPairBriefs(choices);
 const renderChoice=(i,sharedWith=null)=>{
  const c=choices[i],checked=c.choiceRef===choice;
  const amount=knownPrices.find(row=>row.choiceRef===c.choiceRef)?.finalPrice.amount??(verified&&checked?price:null);
  const priceHTML=checkingPair?'':amount!==null?`<strong>${money(Number(amount))}</strong> Весь тур за всех`
   :pending&&checked?'Уточняем цену тура с этими рейсами…':exhausted?'Цена тура не проверена'
   :grouped&&repricing&&!error&&!pending?'':'Цена тура с этими рейсами требует расчёта';
  return anexPairRowHTML(c,i,{
   brief:briefs[i]||(grouped&&sharedWith===null?anexSegmentTimes(c.legs):''),sharedWith,priceHTML,
   expanded:expandedRoutes.has(c.choiceRef),checked,disabled:view?.sealed||checkingPair||!repricing&&(pending||error)
  });
 };
 // Browsing another price for the same flights must not select it.
 // Keep the exact choice visible during recalculation and when returning.
 const openSchedules=new Set(samePicker?Array.from(body.querySelectorAll('.anex-schedule-options[open]'),el=>el.querySelector('input').value):[]);
 const rows=failedPair?[]:groups.map(([first,...rest])=>{
  const main=renderChoice(first);
  if(!rest.length)return main;
  const selected=rest.find(i=>choices[i].choiceRef===choice);
  const show=selected!==undefined||openSchedules.has(choices[rest[0]].choiceRef)||rest.some(i=>knownPrices.some(row=>row.choiceRef===choices[i].choiceRef));
  const title=selected===undefined?'Другие варианты с этими рейсами · '+rest.length:'Выбран вариант '+(selected+1)+' с этими рейсами';
  const alternatives=rest.map(i=>renderChoice(i,first)).join('');
  return `<div class="anex-shared-schedule">${main}<details class="anex-schedule-options" ${show?'open':''}><summary>${title}</summary>${alternatives}</details></div>`;
 });
 const activeGroup=groups.findIndex(indices=>indices.some(i=>choices[i].choiceRef===choice));
 const additional=rows.length>3?`<details class="anex-more-options" ${moreOpen||activeGroup>=3?'open':''}><summary>${grouped?'Другие расписания':'Другие варианты'} · ${rows.length-3}</summary>${rows.slice(3).join('')}</details>`:'';
 const waitingForFlights=pending&&!choices.length&&!error;
 const flightStatus=waitingForFlights
  ?'<div id="anex-package-status" class="anex-price-wait" role="status"><strong>ANEX проверяет рейсы и цену тура</strong><span>Ответ может занять около минуты.</span><progress aria-label="Проверка рейсов и цены"></progress></div>'
  :`<p id="anex-package-status" class="${error?'error-text':''}" role="${error?'alert':'status'}">${esc(error||(pending?'Уточняем полную цену тура с выбранным перелётом…':''))}</p>`;
 const recovery=recoverToResults&&(failedPair||!choices.length&&!view?.sealed)&&alternativeTours(h,o);
 const alternatives=recovery
  ?`<button type="button" class="primary anex-alternatives" data-action="all-offers" data-id="${h.id}" data-scope="${recovery.scope}">${recovery.count?'Показать '+offerCountText(recovery.count):'Другие туры в этом отеле'}</button>`:'';
 const suggestion=recovery?.count?`<div class="anex-other-tours"><strong>В этом же отеле</strong><span>${esc(recovery.operator||'Другие операторы')} · ${offerCountText(recovery.count)}</span></div>`:'';
 const route=failedPair?choices[0]:verified&&!view?.editing?result.choice:null;
 const labelInSummary=suggestion&&!choices.length&&!view?.sealed;
 const priceLabel=recoverToResults&&unknownInfantCharge(o)?'Цена из поиска · доплата за младенца уточняется':'Цена из поиска за всех';
 const listing=labelInSummary?`<p class="anex-search-price"><span>${priceLabel}</span> <b>${money(o.total)}</b></p>`:'';
 const flights=(recoverToResults?listing+flightStatus+suggestion:'')+(route?anexAirportNotice(route.legs)+route.legs.map((leg,i)=>`<p><strong>${i?'Обратно':'Туда'}</strong><br>${anexLegHTML(leg.label)}</p>`).join('')
   :choices.length?`${pending||error?'':`<p id="anex-flight-price-status">${esc(priceHint)}</p>`}<fieldset class="flight-options anex-package-options"><legend>${grouped?`Расписания · ${groups.length} <span>Варианты · ${choices.length}</span>`:'Перелёт туда и обратно'}</legend>${rows.slice(0,3).join('')}${additional}</fieldset>`:'')
   +(recoverToResults||checkingPair?'':flightStatus);
 const budgetWarning=anexBudgetWarningHTML(price);
 // Keep both prices visible while scrolling the itinerary. A budget
 // warning or a required confirmation keeps its full explanation.
 const priceInFooter=verified&&!view?.editing&&price>0&&o.total>0&&price!==o.total&&!budgetWarning&&!o.priceAcceptancePending&&!unknownInfantCharge(o);
 const increased=priceInFooter&&price>o.total;
 const priceStatus=priceInFooter?`<span class="anex-was" role="status">${increased?'<b>Цена выросла</b> ':''}В поиске ${money(o.total)}</span>`:status;
 const content=providerTourBodyHTML(o,h,flights,price,choices.length>0,budgetWarning,recoverToResults,priceInFooter);
 showModal('anex-quote',verified?'Цена тура подтверждена':recoverToResults?'Проверка тура':'Перелёт и цена тура','ANEX · АКТУАЛИЗАЦИЯ',content,true);
 $('#modal').classList.add('tour-dialog');const footer=$('#modal-footer');footer.hidden=false;
 const calculateButton=`<button class="primary" data-action="anex-package-calculate" ${pending?'disabled':''}>Уточнить цену с этими рейсами</button>`;
 const backToOffers=`<button class="secondary" data-action="all-offers" data-id="${h.id}">К вариантам</button>`;
 if(waitingForFlights){
  footer.innerHTML=backToOffers;
 }else if(checkingPair){
  footer.innerHTML='<button class="primary" data-action="anex-package-calculate" disabled><span id="anex-package-status" role="status">Уточняем полную цену тура…</span></button>';
 }else if(canCalculate&&!exhausted&&!pending&&!error&&!verified){
  // Choosing a pair does not mean a calculation is already in progress.
  footer.innerHTML=calculateButton;
 }else if(recoverToResults){
  const returnAction=`<button class="${alternatives?'secondary':'primary'}" data-action="return-to-results">К результатам поиска</button>`;
  const actions=alternatives?`<div class="anex-recovery-actions">${alternatives}${returnAction}</div>`:returnAction;
  footer.innerHTML=failedPair||labelInSummary?actions:view?.sealed
   ?offerDetailFooterHTML({total:null,pricePending:true},actions,status)
   :`<div class="footer-total"><span>${priceLabel}</span><strong>${money(o.total)}</strong>${choices.length?'<small>Не удалось подтвердить полную цену тура.</small>':''}</div>${actions}`;
 }else{
  footer.innerHTML=offerDetailFooterHTML({total:price,pricePending:price===null},verified?(repricing&&!view?.editing&&result.choices?.length>1?'<button class="secondary" data-action="edit-anex-flights">Изменить рейсы</button>':'')+`<button class="primary" data-action="anex-application-preview">${contactActionLabel(messengerAvailable(anexApplicationDraft)?'Продолжить':'К заявке')}</button>`:canCalculate&&!exhausted?calculateButton:backToOffers,priceStatus);
 }
 if(choices.length){$('#modal').classList.add('tour-flight-editing');syncDestinationViewport();}
 if(samePicker&&(repricing?view?.editing:pending||error)){
  if(focusName)$$('[name="'+focusName+'"]')?.find(input=>input.value===focusValue)?.focus({preventScroll:true});
  body.scrollTop=scroll;
  const input=anchor&&$$('[name="anex-package-choice"]').find(input=>input.value===anchor.value);
  if(input)body.scrollTop+=input.closest('.flight-option').getBoundingClientRect().top-anchor.top;
 }
}
async function loadAnexPackageQuote(calculate=false,{fromOffer=false}={}){
 const o=selectedOffer,view=retainedProviderView(o),repricing=view?.result?.repricing?.enabled===true;if(!o||o.provider!=='anex'||view?.sealed||view?.pending&&!repricing)return;
 if(!calculate&&!fromOffer&&hotelOfferCheckActive(o.key)&&!view?.error&&!terminalOfferQuote(o)
   &&(anexAdditionalUnconfirmed(view)||view?.type==='anex-additional'&&messengerContactOnly()&&retainedSelectionPrice(offerFromKey(o.key))))fromOffer=true;
 if(calculate&&modalType!=='anex-quote'||!calculate&&!['anex-current','anex-additional'].includes(modalType)&&!(fromOffer&&(modalType==='offer'||hotelOfferCheckActive(o.key))))return;
 let choice=calculate?$('[name="anex-package-choice"]:checked')?.value:null;if(calculate&&!choice)return;
 let old=calculate?view?.result:null;openAnexPackageQuote(o,old,'',true);
 const requestedView=retainedProviderView(o),run=selectionGeneration;
 try{
  let result=await data.verifyAnexPackage(o,choice);
  if(!calculate&&result.state==='quote_choices'&&result.choices.length===1&&run===selectionGeneration
    &&retainedProviderView(o)===requestedView&&$('#modal').open&&modalType==='anex-quote'&&selectedOffer?.raw===o.raw){
   old=result;choice=result.choices[0].choiceRef;openAnexPackageQuote(o,result,'',true);
   result=await data.verifyAnexPackage(o,choice);
  }
  if(calculate&&repricing&&retainedProviderView(o)?.choice!==choice)return;
  rememberProviderView(o,'anex-quote',result);
  if($('#modal').open&&selectedOffer?.raw===o.raw&&modalType==='anex-quote')openAnexPackageQuote(o,result);
 }catch(error){
  if(!calculate&&!old&&error.code==='quote_operation_pending'&&error.retryable===true&&['anex-current','anex-additional'].includes(view?.type)){
   if(retainedProviderView(o)!==requestedView)return;
   providerViews.set(o.key,view);
   if($('#modal').open&&selectedOffer?.raw===o.raw&&modalType==='anex-quote'){restoreProviderView(o);toast(error.message);}
   return;
  }
  // Automatic calculation starts in the same action as the inventory request.
  // Its repricing capability comes from that inventory, not from the prior view.
  if(choice&&old?.repricing?.enabled===true){
   const current=retainedProviderView(o);if(error.code==='quote_superseded'||!current)return;
   if(error.code!=='quote_pair_budget_exhausted'&&!(error.code==='quote_operation_pending'&&error.retryable===true)){
    current.sealed=true;rememberProviderView(o,'anex-quote',current.result,error.message);anexApplicationDraft=null;
    if($('#modal').open&&selectedOffer?.raw===o.raw&&modalType==='anex-quote')openAnexPackageQuote(o,current.result,error.message);
    return;
   }
   if(current.choice!==choice)return;
   // A late supplier lock can supersede the limit on the last successful quote.
   if(error.code==='quote_pair_budget_exhausted'&&old)old={...old,anexChecksExhausted:true};
  }
  rememberProviderView(o,'anex-quote',old,error.message);
  if($('#modal').open&&selectedOffer?.raw===o.raw&&modalType==='anex-quote')openAnexPackageQuote(o,old,error.message);
 }
}
function anexFlightInventoryHTML(o){
 const view=anexFlightViews.get(o.raw);
 if(!view)return `<h3>Перелёт ANEX</h3><p>Рейсы можно запросить независимо от расчёта доплат.</p><button class="secondary" data-action="anex-flights" ${retainedProviderView(o)?.pending?'disabled':''}>Показать рейсы ANEX</button>`;
 if(view.pending)return '<h3>Перелёт ANEX</h3><p role="status">Загружаем рейсы…</p>';
 if(view.error)return `<h3>Перелёт ANEX</h3><p class="error-text" role="alert">${esc(view.error)} Повторный запрос автоматически не выполняется.</p>`;
 const result=view.result,point=p=>[p.airportCode||p.airport,p.time].filter(Boolean).join(' · ')||'Расписание уточняется';
 const availability={Y:'Есть места',N:'Нет мест',R:'Под запрос'};
 const routes=result.routes.map(route=>`<details open><summary>${esc([flightDateText(route.date),route.from,route.to].filter(Boolean).join(' · ')||'Направление уточняется')}</summary>${route.options.length?route.options.map(option=>`<div class="verification-tour"><strong>${esc([option.name,option.carrier].filter(Boolean).join(' · ')||'Рейс уточняется')}</strong><span>${esc(point(option.departure))} → ${esc(point(option.arrival))}</span>${option.classes.map(item=>`<span>${esc(item.name||'Класс уточняется')} · ${availability[item.availability]||'Места уточняются'} · Багаж: ${esc(item.baggage??'не указан')} · Ручная кладь: ${esc(item.handBaggage??'не указана')}</span>`).join('')}</div>`).join(''):'<p>Варианты рейсов не получены.</p>'}</details>`).join('');
 return `<h3>Перелёт ANEX</h3>${routes||'<p>ANEX не вернул варианты рейсов для этого предложения.</p>'}${result.truncated?'<p>Показана часть вариантов поставщика.</p>':''}<p class="modal-intro">Это варианты перелёта, не выбранные рейсы. Их включение в цену и итоговая стоимость тура пока не подтверждены.</p>`;
}
function renderAnexFlightInventory(){
 if(!selectedOffer||!['anex-current','anex-additional'].includes(modalType))return;
 let section=$('#anex-flight-inventory');
 if(!section){$('#modal-body').insertAdjacentHTML('beforeend','<section id="anex-flight-inventory" aria-label="Перелёт ANEX"></section>');section=$('#anex-flight-inventory');}
 const view=retainedProviderView(selectedOffer),unconfirmed=anexAdditionalUnconfirmed(view);
 const failed=modalType==='anex-current'&&view?.type==='anex-current'&&view.error;
 section.innerHTML=(unconfirmed||failed?'':`<p><button class="primary" data-action="anex-package-quote" ${view?.pending?'disabled':''}>Актуализировать тур и выбрать перелёт</button></p>`)+anexFlightInventoryHTML(selectedOffer);
 if(failed){
  $('#modal-footer').innerHTML=`<div class="footer-total"><span>Цена из поиска за всех</span><strong>${money(view.offer.total)}</strong><small role="status">${esc(view.error)}</small></div><button class="primary" data-action="return-to-results">К результатам поиска</button>`;
  return;
 }
 const apd=$('[data-action="anex-additional-prices"]');
 if(apd)apd.disabled=!!(view?.pending||view?.error||anexFlightViews.get(selectedOffer.raw)?.pending);
}
async function loadAnexFlightInventory(){
 const o=selectedOffer;
 if(!o||!['anex-current','anex-additional'].includes(modalType)||retainedProviderView(o)?.pending||anexFlightViews.has(o.raw))return;
 anexFlightViews.set(o.raw,{pending:true});renderAnexFlightInventory();
 try{const result=await data.verifyAnexFlights(o);anexFlightViews.set(o.raw,{result});}
 catch(error){anexFlightViews.set(o.raw,{error:error.message});}
 if($('#modal').open&&selectedOffer?.raw===o.raw)renderAnexFlightInventory();
}
function openAnexConcreteCurrent(o,current){
 if(current?.finalPriceReady===true&&current.additionalPrices){selectedOffer={...o,loading:false};openAnexAdditionalEstimate(o,current.additionalPrices);return;}
 const h=selectedTourHotel(o),price=Number(o.total);
 if(!h||!Number.isFinite(price)||price<=0){selectedOffer={...o,loading:false,quoteError:'ANEX не вернул корректную цену предложения.'};renderRealOffer();return;}
 rememberProviderView(o,'anex-current',current,retainedProviderView(o)?.error,retainedProviderView(o)?.pending);selectedOffer={...o,loading:false};anexApplicationDraft=null;anexCurrentDraft={offer:o,current};
 if(hotelOfferCheckActive(o.key)){renderOfferProgress();return;}
 showModal('anex-current','Предложение ANEX','ANEX · ТУР ИЗ ТЕКУЩЕГО ПОИСКА',`<div class="verification-tour"><strong>${esc(h.name)}</strong><span>${dateText(o.day)} · ${nightsText(o.nights)} · ${guestsText(o)}</span><span>${esc(roomLabel(o))} · ${esc(displayMealLabel(o))}</span><strong>${money(price)}</strong></div><p class="modal-intro">Предложение относится к текущему поиску. Это проверка контекста, а не пересчёт стоимости у ANEX. Показана цена из поиска; обязательные доплаты и итоговая цена ещё требуют подтверждения.${o.raw?.infantCharge?.status==='unknown'?' Доплата за младенца и её включение в цену пока неизвестны.':''}</p><p class="error-text" id="anex-additional-error" role="alert"></p>`,true);
 const unconfirmed=anexAdditionalUnconfirmed(retainedProviderView(o));
 if(unconfirmed){const note=$('#anex-additional-error');note.className='modal-intro';note.setAttribute('role','status');note.textContent='ANEX не передал ставки доплат. Их размер и полная цена пока неизвестны. Можно отдельно уточнить полную цену тура с перелётом.';}
 $('#modal-footer').hidden=false;$('#modal-footer').innerHTML=`<button class="secondary" data-action="all-offers" data-id="${h.id}">К вариантам</button><button class="primary" data-action="${unconfirmed?'anex-package-quote':'anex-additional-prices'}">${unconfirmed?'Уточнить полную цену и рейсы':'Уточнить обязательные доплаты'}</button>`;
 renderAnexFlightInventory();
}
function openAnexAdditionalEstimate(o,result){
 const h=selectedTourHotel(o),search=Number(result?.searchPrice?.amount),surcharge=Number(result?.partySurcharge?.amount),total=Number(result?.calculatedTotal?.amount);
 if(!h||![search,total].every(value=>Number.isFinite(value)&&value>0)||!Number.isFinite(surcharge)||surcharge<0){throw new Error('ANEX вернул некорректный расчёт доплат.');}
 rememberProviderView(o,'anex-additional',result);anexCurrentDraft=null;anexApplicationDraft=anexApplicationReceipt(o,result,h);
 if(hotelOfferCheckActive(o.key)){renderOfferProgress();return;}
 showModal('anex-additional','Доплаты ANEX рассчитаны','ANEX · ОБЯЗАТЕЛЬНЫЕ ДОПЛАТЫ',`<div class="verification-tour"><strong>${esc(h.name)}</strong><span>${dateText(o.day)} · ${nightsText(o.nights)} · ${guestsText(o)}</span><span>${esc(roomLabel(o))} · ${esc(displayMealLabel(o))}</span></div><div class="price-breakdown"><div class="price-line"><span>Цена из поиска ANEX</span><strong>${money(search)}</strong></div><div class="price-line"><span>Обязательная доплата за состав туристов</span><strong>${money(surcharge)}</strong></div><div class="price-line total"><span>Расчётная сумма с доплатой</span><strong>${money(total)}</strong></div></div><p class="modal-intro">Доплата и сумма рассчитаны сервером по данным ANEX для этого конкретного предложения. Это расчёт обязательных доплат, а не финально подтверждённая цена бронирования.</p>${messengerContactOnly()?'':'<p class="modal-intro">Можно проверить контактные данные для заявки. Реальная отправка в этой preview-версии отключена.</p>'}`,true);
 $('#modal-footer').hidden=false;$('#modal-footer').innerHTML=`<button class="secondary" data-action="all-offers" data-id="${h.id}">К вариантам</button>${anexApplicationDraft?`<button class="primary" data-action="anex-application-preview">${contactActionLabel('К заявке')}</button>`:'<button class="primary" data-action="close-modal">Готово</button>'}`;
 renderAnexFlightInventory();
}
async function applyAnexAdditionalPrices(){
 const draft=anexCurrentDraft,inline=hotelOfferCheckActive(draft?.offer.key),view=retainedProviderView(draft?.offer);
 if(!draft||modalType!=='anex-current'&&!inline||anexFlightViews.get(draft.offer.raw)?.pending||view?.pending||view?.error||anexAdditionalUnconfirmed(view))return;
 selectionGeneration++;const button=$('[data-action="anex-additional-prices"]');if(button)button.disabled=true;
 const error=$('#anex-additional-error');if(error)error.textContent='';
 rememberProviderView(draft.offer,'anex-current',draft.current,'',true);
 if(inline)renderOfferProgress();else renderAnexFlightInventory();
 try{
  const result=await data.verifyAnexAdditional(draft.offer);
  if(result.state==='additional_prices_unconfirmed'){
   const current={...draft.current,additionalPrices:result};
   rememberProviderView(draft.offer,'anex-current',current);
   if($('#modal').open&&(modalType==='anex-current'||hotelOfferCheckActive(draft.offer.key))&&selectedOffer?.raw===draft.offer.raw)openAnexConcreteCurrent(draft.offer,current);
   return;
  }
  rememberProviderView(draft.offer,'anex-additional',result);
  if(!$('#modal').open||modalType!=='anex-current'&&!hotelOfferCheckActive(draft.offer.key)||selectedOffer?.raw!==draft.offer.raw)return;
  openAnexAdditionalEstimate(draft.offer,result);
 }catch{
  rememberProviderView(draft.offer,'anex-current',draft.current,'Не удалось подтвердить обязательные доплаты. Можно выбрать другой тур.');
 }finally{if(selectedOffer?.raw===draft.offer.raw){if(hotelOfferCheckActive(draft.offer.key))renderOfferProgress();else renderAnexFlightInventory();}}
}
async function refreshLiveHotel(id,{selectFlights=false,continueSoleFlight=false}={}){
 const o=selectedOffer,h=selectedTourHotel(o);
 if(!o||o.hotelId!==id||!needsRefresh(o)||!h){toast('Не удалось определить варианты отеля. Повторите общий поиск.');return;}
 if(terminalOfferQuote(o)){renderOfferProgress();return;}
 const view=retainedProviderView(o);
 if(restoreProviderView(o)){
  if(selectFlights&&(['anex-current','anex-additional'].includes(modalType)
    ||hotelOfferCheckActive(o.key)&&['anex-current','anex-additional'].includes(view?.type)&&!view.error&&!view.pending)
   ||unknownInfantCharge(o)&&hotelOfferCheckActive(o.key)&&retainedProviderView(o)?.type==='anex-current')await loadAnexPackageQuote(false,{fromOffer:true});
  return;
 }
 if(o.provider==='anex'&&o.raw?.anexKind==='concrete'&&o.raw?.anexSessionCurrent===true){
  const inline=hotelOfferCheckActive(o.key),run=++selectionGeneration;selectedOffer={...o,loading:true,quoteError:''};renderOfferProgress();
  try{
   const current=await data.verifyAnexConcrete(o);
   rememberProviderView(o,'anex-current',current);
   if(!isCurrentOfferRequest(run,o.key))return;
   if(selectFlights||inline&&unknownInfantCharge(o)){selectedOffer={...o,loading:false};await loadAnexPackageQuote(false,{fromOffer:true});}
   else{openAnexConcreteCurrent(o,current);if(inline&&hotelOfferCheckActive(o.key)&&anexCurrentDraft)await applyAnexAdditionalPrices();}
  }catch(error){
   if(isCurrentOfferRequest(run,o.key)){
    selectedOffer=offerQuoteFailure(o,error);renderOfferProgress();
   }
  }
  return;
 }
 if(o.provider==='andromeda'&&o.raw?.quoteRequired===true){
  const run=++selectionGeneration;selectedOffer={...o,loading:true,quoteError:''};renderOfferProgress();
  try{
   const quote=await data.verifyAndromeda(o);
   if(!isCurrentOfferRequest(run,o.key))return;
   selectedOffer={...o,loading:false};
   if(quote.state==='flight_selection_required'){
    openAndromedaFlightChoice(o,quote);
    if(continueSoleFlight&&quote.flights.length===2&&quote.flights.filter(f=>f.direction==='0').length===1&&quote.flights.filter(f=>f.direction==='1').length===1)await applyAndromedaFlightChoice();
   }else openAndromedaVerified(o,quote);
  }catch(error){
   if(isCurrentOfferRequest(run,o.key)){
    selectedOffer={...o,loading:false,quoteError:error.message,quoteErrorCode:error.code,quoteErrorTerminal:error.retryable===false};renderRealOffer();
   }
  }
  return;
 }
 if(o.provider==='anex'&&o.raw?.anexKind==='group_minimum'){
  const inline=hotelOfferCheckActive(o.key),view=hotelDetailsView;
  const run=++selectionGeneration;terminalizeSearchForVerification();renderResults({keepFilters:true});
  selectedOffer={...o,loading:true,quoteError:''};renderOfferProgress();
  try{
   const expanded=await data.expandAnexGroup(o);
   if(!isCurrentOfferRequest(run,o.key))return;
   // Expansion narrows both ranges to the selected stay. Keep the parent
   // search identity on the UI rows without modifying the provider's scope.
   const expandedFrom=searchKey(o.search);
   // The selected meal must have an exact match of its own. Additional
   // packages stay selectable by their own key and never replace that match.
   const alternatives=expanded.otherMeals||[];
   const concrete=[...expanded.offers,...alternatives].map((item,i)=>({
    ...item,expandedFrom,...(i>=expanded.offers.length?{alternativeMeal:true}:{})
   }));
   const keys=new Set(concrete.map(item=>item.key));
   h.offers=[...h.offers.filter(item=>item.key!==o.key&&!keys.has(item.key)),...concrete];
   selectedOffer={...o,loading:false};renderResults({keepFilters:true});
   if(inline){view.checkKey=null;hotelOfferDraft=null;refreshOpenHotelRooms();if(view.roomEntryPending){view.roomEntryPending=false;positionHotelRooms();}}
   else if(concrete.length===1&&concrete[0].raw?.anexKind==='concrete')openOffer(concrete[0].key);
   else openAllOffers(id,{flight:'',room:'',meal:alternatives.length?o.meal:'',sort:'price'});
  }catch(error){
   const failed=offerQuoteFailure(o,error);
   if(failed.quoteErrorTerminal)rememberProviderView(failed,'anex-selection');
   if(isCurrentOfferRequest(run,o.key)){selectedOffer=failed;renderOfferProgress();}
  }
  return;
 }
 refreshHotel(id,true);
}
function refreshHotel(id,freshSearch=false,options={}){
 if(data.live&&!freshSearch)return refreshLiveHotel(id,options);
 const o=selectedOffer,h=selectedTourHotel(o);
 if(!o||o.hotelId!==id||!needsRefresh(o)||!data.preview&&!h?.legacyIds.length){toast('Не удалось определить варианты отеля. Повторите общий поиск.');return;}
 const next={...structuredClone(o.search),from:o.day,to:o.day,minNights:o.nights,maxNights:o.nights,adults:o.adults,ages:[...o.ages]};
 const exactFilters=defaultFilters();exactFilters.hotelId=id;if(o.meal&&!/уточняется/i.test(o.meal))exactFilters.meals=[o.meal];if(o.operator&&!/уточняется/i.test(o.operator))exactFilters.operators=[o.operator];if(['regular','charter'].includes(o.flight))exactFilters.flight=[o.flight];
 try{data.params(next,h.legacyIds,exactFilters);}catch(error){toast(error.message);return;}
 closeModal();state.search=next;draft=structuredClone(next);draftDestination=null;state.filters=exactFilters;state.selectedDate=null;
 updateSearchUI();updateURL();renderFilters();runSearch({hotelIds:h.legacyIds,exactRefresh:true,exactRefreshTarget:selectedTourOfferSnapshot(o)});
 $('#search-status').scrollIntoView({behavior:scrollBehavior(),block:'start'});
}
function contactFlightSummaryHTML(o){
 const pair=flightPairFor(o);
 if(o.provider==='tourvisor'&&o.flightsLoaded&&!o.flightsError&&!o.variants?.length&&!selectedOffer?.variants?.length){
  return '<section class="application-flight-overview" aria-label="Перелёт выбранного тура"><div class="application-flight-heading"><h3>Перелёт</h3></div><p role="status">Оператор пока не передал рейсы. Перелёт уточнит менеджер.</p></section>';
 }
 const deferred=messengerContactOnly()&&data.live?'Рейс уточнит менеджер.':'Рейс уточнит менеджер. Выбранной пары пока нет.';
 return `<section class="application-flight-overview" aria-label="Перелёт выбранного тура"><div class="application-flight-heading"><h3>${flightSelectionHeading(o,pair)}</h3><button type="button" class="text-button" data-action="contact-flights" data-key="${esc(o.key)}">${pair&&o.variants?.length!==1?'Изменить рейсы':'Посмотреть рейсы'}</button></div>${pair?finalFlightDetailsHTML(o,pair):`<p role="status">${esc(o.flightsError||deferred)}</p>`}</section>`;
}
function renderContactFlightProgress(){
 const section=$('.application-flight-overview');if(!section||modalType!=='selected-tour')return;
 section.outerHTML=selectedOffer.flightsLoading?'<section class="application-flight-overview" aria-label="Перелёт выбранного тура"><p role="status">Загружаем варианты рейсов…</p></section>':contactFlightSummaryHTML(selectedOffer);
}
async function openContactFlights(key){
 const o=selectedOffer,listing=offerFromKey(key);
 if(modalType!=='selected-tour'||o?.key!==key||!listing||listing.raw!==o.raw||!sameSelectedTourConditions(listing,o)||searchKey(o.search||{})!==searchKey(state.search)||(o.quoteListingTotal||o.total)!==listing.total||needsRefresh(o)||terminalOfferQuote(o)||!leadReadyOffer(o)||!window.AnyTourPrototypeLead.canApply(leadReadyOffer(o))||o.loading||o.flightsLoading)return;
 if(o.variants?.length){openFlightPicker();return;}
 const run=++selectionGeneration;selectedOffer={...o,contactFlightEditing:true};
 const prepared=await loadRealFlights(run,{preserveChoice:true});
 if(!isCurrentOfferRequest(run,key)||!contactFlightActive(key))return;
 selectedOffer={...selectedOffer,contactFlightEditing:false};
 if(selectedOffer.variants?.length){openFlightPicker(null,prepared?.picker);return;}
 renderContactFlightProgress();
 if(selectedOffer.provider==='tourvisor'&&selectedOffer.flightsLoaded&&!selectedOffer.flightsError){
  rememberProviderView(selectedOffer,'tourvisor-selection');
  // Loading inventory advanced the selection revision. Rebind the unchanged
  // deferred choice just as cancelling a populated picker would.
  if(messengerUi&&messengerActive(messengerUi)&&!$('#modal').dataset.quoteExpired)bindMessenger();
 }
}
function openLeadPreview(source=selectedOffer){
 const current=source,h=selectedTourHotel(current),o=leadReadyOffer(current);if(!current||!h||!o)return;if(needsRefresh(current)||!window.AnyTourPrototypeLead.canApply(o)){renderRealOffer();return;}
 if(tourvisorContactExpiry(o)?.expired){renderRealOffer();return;}
 const contactOnly=window.V2_CONFIG?.search3ContactMode==='messenger-only',messenger=contactOnly||messengerAvailable(o);
 const otherStay=h.offers?.length>1&&hotelOffers(h,{sort:false}).some(offer=>offer.key!==o.key&&(roomLabel(offer)!==roomLabel(o)||displayMealLabel(offer)!==displayMealLabel(o)));
 const recap=`<header class="application-review-heading"><strong>${esc(h.name)}</strong>${applicationRouteHTML(o.origin||o.search?.origin,h.resort,countryNames[h.country])}<span>${rangeText(o.day,o.returnDay)} · ${nightsText(o.nights)}</span><small>${guestsText(o)}${o.ages?.length?' · '+childAgesLabel(o.ages,true):''}</small><span class="application-review-stay">${esc(roomLabel(o))} · ${esc(displayMealLabel(o))}</span></header>${applicationPriceBreakdownHTML(o,data.live&&(contactOnly||o.provider==='tourvisor'))}`;
 const more=`<details class="application-review"><summary><span class="application-review-toggle">Подробности тура</span></summary><dl class="saved-stay-summary">${operatorLabel(o.operator)?`<div><dt>Туроператор</dt><dd>${esc(o.operator)}</dd></div>`:''}${data.text(o.tour?.placement)||o.placement?`<div><dt>Размещение</dt><dd>${esc(data.text(o.tour?.placement)||o.placement)}</dd></div>`:''}</dl>${data.live?fuelDisclosureHTML(o):''}</details>${contactFlightSummaryHTML(o)}${otherStay?'<div class="application-change-actions"><button type="button" class="text-button" data-action="change-room">Изменить номер и питание</button></div>':''}`;
 const contact=messenger?messengerContactHTML(o):window.AnyTourPrototypeLead.markup(o);
 showModal('selected-tour',contactOnly?'Связь по туру':messenger?'Связь по выбранному туру':'Заявка на тур',messenger?'ВЫБРАННЫЙ ТУР':data.live?'ПРОВЕРКА БЕЗ ОТПРАВКИ':'УЧЕБНЫЙ СЦЕНАРИЙ',`${selectionStepsHTML(2,{flightDeferred:!flightPairFor(o),contactLabel:messenger?'Связь':null})}${applicationLayoutHTML(recap,contact,more)}`);
 $('#modal').classList.add('application-dialog');
 const form=$('#prototype-lead-form'),demo=form?.querySelector('.rehearsal-demo');if(demo)form.append(demo);
 $('#modal-footer').hidden=false;$('#modal-footer').innerHTML=`<div class="footer-total summary-price"><span>За всех туристов</span><strong>${money(o.total)}</strong><small>${selectedPriceStatus(o)}</small></div>${contactOnly?'':messenger?window.AnyTourPrototypeLead.action(o).replace('<button','<button data-messenger-phone-submit hidden'):window.AnyTourPrototypeLead.action(o)}`;
 if(!contactOnly)window.AnyTourPrototypeLead.bind(o);
 bindMessenger();
 syncDestinationViewport();
}

let offerView=null;
const offerGroupKey=o=>encodeURIComponent(o.room+'|'+o.meal);
function restoredOfferGroups(open,value,offers){
 const limits={},entries=value&&typeof value==='object'&&!Array.isArray(value)?Object.entries(value).slice(0,100):[];
 if((!open||!open.length)&&!entries.length)return {open:[],limits};
 const sizes=new Map();for(const offer of offers){const key=offerGroupKey(offer);sizes.set(key,(sizes.get(key)||0)+1);}
 for(const [key,limit] of entries){
  const size=sizes.get(key),max=Math.min(500,(size||0)+7);
  if(size>4&&Number.isInteger(limit)&&limit>=12&&(limit-4)%8===0&&limit<=max)limits[key]=limit;
 }
 return {open:open?open.filter(key=>sizes.has(key)):[],limits};
}
const sharedOfferNote=offers=>{const notes=[...new Set(offers.map(offerMetaNote))];return notes.length===1?notes[0]:'';};
function openAllOffers(id,restored=null,recover=false){
 const h=hotels.find(h=>h.id===id),all=restored?hotelOffers(h):null;
 offerView={id,departure:'',flight:'',room:'',meal:'',sort:'price',open:[],limits:{}};
 if(restored?.withoutAnex===true)offerView.withoutAnex=true;
 if(restored||recover)offerListRestores.set(offerView,{...restored,recover});
 if(restored){for(const [name,values] of Object.entries({departure:['',...all.map(o=>o.day)],flight:['','regular','charter','unknown'],room:['',...all.map(o=>o.room)],meal:['',...all.map(o=>o.meal)],sort:['price','date']}))if(values.includes(restored[name]))offerView[name]=restored[name];}
 const restoredOpen=restored?boundedHistoryStrings(restored.open):null;
 if(restored){const groups=restoredOfferGroups(restoredOpen,restored.limits,all);offerView.open=groups.open;offerView.limits=groups.limits;}
 showModal('all-offers',h.name,'ВЫБЕРИТЕ КОНКРЕТНЫЙ ТУР','<div id="all-offers-list" aria-live="polite"></div>',true);
 $('#modal').classList.add('offers-dialog');renderOfferList(restoredOpen===null,all);
}
const offerCountText=n=>`${n} ${n%10===1&&n%100!==11?'тур':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'тура':'туров'}`;
const offerSearchContext=()=>state.selectedDate?`Вылет ${dateText(state.selectedDate)}`:state.search.from===state.search.to?`Вылет ${dateText(state.search.from)}`:`Период вылета: ${dateText(state.search.from)} — ${dateText(state.search.to)}`;





const offerRefinementFields=['departure','flight','room','meal'];


function refreshOpenOfferList(){
 if(modalType!=='all-offers'||!offerView)return;
 const body=$('#modal-body'),focus=focusReference(document.activeElement,body),scroll=body.scrollTop;
 renderOfferList();
 if(focus&&document.activeElement!==focus.element)restoreFocus(focus,$('#offer-count'),body);
 body.scrollTop=scroll;
}


// Keep the modal shell/history synchronous; fetch only its cold list renderer.
let offerListRequest=0,offerListPage=null;
const offerListRestores=new WeakMap();
const offerListAsset=document.head.dataset.offerListSrc;
const byId=id=>document.getElementById(id);
const loadOfferList=createPresentationLoader(
 ()=>window.AnyTourOfferList?.create?window.AnyTourOfferList:null,
 ()=>offerListAsset,
 {timeout:'Offer list load timed out',missing:'Offer list owner missing',failed:'Offer list load failed'}
);
function renderRefinedOfferList(){
 const page=offerListPage;
 const all=modalType==='all-offers'&&page?.view===offerView?retainedOfferRows(page.inventory):null;
 renderOfferList(true,all);
}
function renderOfferList(reset=false,initialAll=null){
 offerListPage=null;
 const view=offerView,request=++offerListRequest;
 const current=()=>offerView===view&&request===offerListRequest&&modalType==='all-offers'&&$('#modal').open;
 const render=(owner,all=null)=>{
  if(!current())return;
  const api=owner.create({$,$$,selectedOffer,sameSelectedTourConditions,retainedSelectionPrice,unconfirmedOfferQuote,data,appendGeneratedRoots,byId,cardPriceNote,unknownInfantCharge,dateText,durationText,mealLabel,displayMealLabel,esc,flightLabel,guestsText,hotelOffers,hotels,icon,innerWidth,mealNames,money,listingPriceText,needsRefresh,nightsText,offerActionLabel,offerCountText,offerGroupKey,offerMetaNote,offerRefinementFields,offerSearchContext,offerView,operatorBadge,operatorLabel,paintGeneratedRoots,rangeText,rememberUIRoute,roomLabel,sharedOfferNote,selectionStepsHTML});
  // Scope the list before deriving facets, counts and pages. Retain the full
  // inventory so removing the scope never fetches or loses an offer.
  const full=view.withoutAnex?(all||hotelOffers(hotels.find(h=>h.id===view.id))):null;
  const {hotel,offers}=api.renderOfferList(reset,full?full.filter(otherAnexOperator):all);
  offerListPage={view,api,inventory:captureOfferInventory(hotel,full||offers)};
  const restored=offerListRestores.get(view);if(restored){offerListRestores.delete(view);const filters=$('.offer-filter-disclosure');if(filters)filters.open=restored.filtersOpen===true;if(Number.isFinite(restored.scroll)&&restored.scroll>=0)$('#modal-body').scrollTop=restored.scroll;
   if(restored.recover){
    const shortcut=$('#all-offers-list .operator-shortcut');
    const target=shortcut||$('#all-offers-list .grouped-offer:not(.unconfirmed) [data-action="offer"]');
    if(target){
     target.focus({preventScroll:true});
     (shortcut||target.closest('.grouped-offer')).scrollIntoView({block:'nearest',behavior:'instant'});
    }
   }
   rememberUIRoute();}
 };
 if(window.AnyTourOfferList?.create){render(window.AnyTourOfferList,initialAll);return;}
 $('#all-offers-list').innerHTML='<p role="status">Загружаем варианты тура…</p>';
 loadOfferList().then(render).catch(()=>{if(current())$('#all-offers-list').innerHTML='<div role="alert"><p>Не удалось загрузить варианты тура.</p><button class="secondary" data-action="retry-offer-list">Попробовать ещё раз</button></div>';});
}
function renderMoreOfferGroup(key,shown,remove){return offerListPage?.view===offerView&&offerListPage.api.renderMoreGroup?.(key,shown,remove)===true;}
function renderOfferGroup(key){return offerListPage?.view===offerView&&offerListPage.api.renderOfferGroup?.(key)===true;}
function confirmTour(){openLeadPreview();}
function selectedTourHotel(o){return hotels.find(h=>h.id===o?.hotelId)||null;}
function selectedTourOfferSnapshot(o){
 const search=o?.search||{},day=String(o?.day||''),nights=Number(o?.nights),adults=Number(o?.adults),hotelId=Number(o?.hotelId),total=Number(o?.total);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isSafeInteger(hotelId)||hotelId<1||!Number.isInteger(nights)||nights<1||!Number.isInteger(adults)||adults<1||!Number.isFinite(total)||total<=0)return null;
 const ages=Array.isArray(o.ages)?o.ages.filter(age=>Number.isInteger(age)&&age>=0&&age<=17).slice(0,3):[];
 return {key:String(o.key||''),hotelId,day,nights,returnDay:addDays(day,nights),variant:Number.isInteger(o.variant)?o.variant:0,total,room:String(o.room||'Номер уточняется'),placement:String(o.placement||''),adults,ages,origin:String(o.origin||search.origin||''),meal:String(o.meal||'Питание уточняется'),operator:String(o.operator||'Туроператор уточняется'),flight:['regular','charter'].includes(o.flight)?o.flight:'unknown',cached:true,provider:String(o.provider||'local'),raw:{selectionEnabled:false},search:{origin:String(search.origin||o.origin||''),country:String(search.country||''),from:String(search.from||day),to:String(search.to||day),minNights:Number(search.minNights)||nights,maxNights:Number(search.maxNights)||nights,adults,ages:[...ages]},savedFuelAmount:fuelAmount(o),savedFlightAllowance:{baggage:flightAllowanceText(o,'baggage'),carryOn:flightAllowanceText(o,'carryOn')},flightChoiceId:null,tour:null,variants:[],savedFlightText:savedFlightTextPlain(o),savedFlightLegs:savedFlightLegs(o),loading:false,flightsLoading:false,pricePending:false};
}
function sameSelectedTourConditions(o,target){return !!o&&!!target&&o.hotelId===target.hotelId&&o.day===target.day&&o.nights===target.nights&&o.adults===target.adults&&JSON.stringify(o.ages||[])===JSON.stringify(target.ages||[])&&o.room===target.room&&String(o.placement||'')===String(target.placement||'')&&String(o.origin||o.search?.origin||'')===String(target.origin||target.search?.origin||'')&&o.meal===target.meal&&o.operator===target.operator&&o.flight===target.flight;}

function savedHotelPhoto(h,className){
 if(!h.photos?.length)return `<div class="${className} saved-photo-missing">${icon('image')}<span>Нет фотографий</span></div>`;
 return `<button class="${className}" data-action="gallery" data-id="${h.id}" aria-label="Фотографии ${esc(h.name)}"><img src="${esc(photoUrl(h))}" alt="${esc(h.name)}"></button>`;
}
function savedContext(compact=false,showPriceHelp=true){return `<div class="saved-context"><strong>${esc(state.search.origin)} → ${esc(countryNames[state.search.country]||'')}</strong><span>${departureScopeText()} · ${durationText()} · ${guestsText()}</span>${!showPriceHelp?'':compact?`<details class="saved-explanation"><summary>О ценах и сохранении</summary><p>Цены за всех туристов${filterCount()||state.onlyFavorites?' с учётом текущих фильтров':''}. Актуальность и состав цены — в условиях предложения. Список сохраняется в этом браузере.</p></details>`:`<small>Цены за всех туристов${filterCount()||state.onlyFavorites?' с учётом текущих фильтров':''}. Актуальность и состав цены — в условиях предложения.</small>`}</div>`;}
function savedAvailability(h){const offers=hotelOffers(h);return {hotel:h,offers,offer:offers[0],reason:h.country!==state.search.country?'Другое направление':'Нет туров по текущим фильтрам'};}
function savedRecovery(h){return `<button class="secondary saved-recovery" data-action="show-hotel" data-id="${h.id}">${h.country!==state.search.country?'Новый поиск':'Снять фильтры'}</button>`;}
function refreshSavedView(type,focusSelector){const scroll=$('#modal-body').scrollTop;renderFavorites();$('#modal-body').scrollTop=scroll;if(focusSelector)($(focusSelector)||$('#modal-body button')||$('#modal-title')).focus({preventScroll:true});}
function toggleFavorite(id){const index=state.favorites.indexOf(id);if(index<0)state.favorites.push(id);else state.favorites.splice(index,1);saveStored('anytour.prototype.v18.favorites.v1',state.favorites);updateNav();$$(`[data-action="favorite"][data-id="${id}"]`).forEach(b=>{b.classList.toggle('active',index<0);b.setAttribute('aria-pressed',index<0);const h=hotels.find(h=>h.id===id);b.setAttribute('aria-label',`${index<0?'Убрать из избранного':'В избранное'}: ${esc(h.name)}`)});if(state.onlyFavorites)renderResults({keepFilters:true});if(modalType==='favorites')refreshSavedView('favorites',`#modal-body [data-action="favorite"][data-id="${id}"]`);toast(index<0?'Отель добавлен в избранное':'Отель удалён из избранного');}
function openFavorites(){showModal('favorites','Избранные отели','ВАШ КОРОТКИЙ СПИСОК','',true);renderFavorites();}
function renderFavorites(){
 const entries=state.favorites.map(id=>savedAvailability(hotels.find(h=>h.id===id)));
 $('#modal').classList.add('favorites-dialog');$('#modal-kicker').textContent=`ИЗБРАННОЕ · ${entries.length} ${entries.length===1?'ОТЕЛЬ':entries.length<5?'ОТЕЛЯ':'ОТЕЛЕЙ'}`;
 if(!entries.length){$('#modal-body').innerHTML=`<div class="saved-empty">${icon('heart')}<h3>Сохраните понравившиеся отели</h3><p>Нажмите на сердечко на фотографии. Здесь можно будет сравнить цены и выбрать тур.</p><button class="primary" data-action="close-modal">К отелям</button></div>`;$('#modal-footer').hidden=true;return;}
 $('#modal-body').innerHTML=`${savedContext(true)}<div class="favorite-list">${entries.map(({hotel:h,offer:o,offers,reason})=>`<article class="favorite-item" data-saved-hotel="${h.id}">${savedHotelPhoto(h,'favorite-photo')}<div class="favorite-info"><span class="favorite-stars">${h.stars?h.stars+' ★':'Категория не указана'}${ratingValue(h)!==null?`<span>${ratingText(h)} / 5</span>`:''}</span><h3><button data-action="hotel-details" data-id="${h.id}">${esc(h.name)}</button></h3><p>${esc(h.resort)}, ${esc(countryNames[h.country]||'')}</p></div><button class="icon-button favorite-remove" data-action="favorite" data-id="${h.id}" aria-label="Удалить ${esc(h.name)} из избранного">${icon('x')}</button><div class="favorite-summary">${o?`<div class="favorite-price-line"><strong class="saved-price">${money(o.total)}</strong><button class="primary" data-action="offer" data-key="${esc(o.key)}">Этот тур ${icon('arrow')}</button></div><span class="favorite-party">За ${guestsText(o)}</span><span>${esc(cardPriceNote(o))}</span><p>${dateText(o.day)} → ${dateText(o.returnDay)} · ${nightsText(o.nights)}</p><p>${esc(displayMealLabel(o))} · ${flightLabel(o)}</p><p class="favorite-room"><span>Номер</span> ${esc(roomLabel(o))}</p>`:`<strong class="saved-unavailable">${reason}</strong><p>Отель остаётся в избранном.</p>`}</div><div class="favorite-actions">${o?`${offers.length>1?`<button class="text-button favorite-all-offers" data-action="all-offers" data-id="${h.id}">Все туры отеля (${offers.length})</button>`:''}`:savedRecovery(h)}</div></article>`).join('')}</div>${entries.some(e=>!e.offer)?'<p class="saved-recovery-hint">Новый поиск меняет направление и снимает фильтры. Даты и туристы сохраняются.</p>':''}`;
 $('#modal-footer').hidden=false;$('#modal-footer').innerHTML=`<button class="secondary" data-action="only-favorites">Избранное в выдаче</button>`;
}
function openFilters(restore=null){if(innerWidth>1100){$('#results').classList.add('filters-requested');$('#filter-panel').scrollIntoView({behavior:scrollBehavior(),block:'start'});$('#hotel-query').focus({preventScroll:true});return}if(filterDraft)return;enterUIHistory();const restored=restoreFilterHistoryModel(restore?.draft);expandedFilterSections.clear();const sections=boundedHistoryStrings(restore?.sections,{max:30});if(restored&&sections)sections.forEach(key=>expandedFilterSections.add(key));filterDraft=restored||structuredClone(appliedFilterModel());const budget=restored&&restore?.budget&&typeof restore.budget==='object'?restore.budget:null;if(budget){filterBudgetEdit={filters:filterDraft.filters,scope:searchKey(state.search),appliedMin:filterDraft.filters.min,appliedMax:filterDraft.filters.max,minText:boundedHistoryText(budget.minText,String(filterDraft.filters.min),32),maxText:boundedHistoryText(budget.maxText,String(filterDraft.filters.max??''),32)}}updateDrawerPreview(renderFilters());mobileFiltersNeedRefresh=false;$('#filter-panel').classList.add('open');$('#filter-panel').setAttribute('role','dialog');$('#filter-panel').setAttribute('aria-modal','true');$('#filter-backdrop').hidden=false;document.body.style.overflow='hidden';$('main>.search-section').inert=true;$('.header').inert=true;$('.results-heading').inert=true;$('.results-main').inert=true;$('.footer').inert=true;$('.mobile-bottom').inert=true;$('#compact-search').inert=true;$('#filter-panel').scrollTop=restored&&Number.isFinite(restore?.scroll)&&restore.scroll>=0?restore.scroll:0;$('.mobile-close').focus({preventScroll:true});syncDestinationViewport();queueMicrotask(rememberUIRoute);}
function closeFilters({apply=false,fromHistory=false,adapt=false}={}){const wasOpen=$('#filter-panel').classList.contains('open');if(!wasOpen)return;let budget=null;if(apply){budget=editFilterBudget();if(!budget.valid&&!adapt){$(budget.invalidMin?'#min-price':'#max-price').focus();return;}}leaveUIHistory(fromHistory);const next=apply?filterDraft:null;filterDraft=null;drawerSuggestions=[];facetQueries.clear();$('#filter-panel').classList.remove('open');$('#filter-panel').removeAttribute('role');$('#filter-panel').removeAttribute('aria-modal');$('#filter-backdrop').hidden=true;document.body.style.overflow='';$$('[inert]').forEach(e=>e.inert=false);if(next){pageReturn=null;state.filters=next.filters;state.onlyFavorites=next.onlyFavorites;state.selectedDate=next.selectedDate;syncFilters({reuseFilteredCards:true});if(budget&&!budget.valid){$(budget.invalidMin?'#min-price':'#max-price').focus({preventScroll:true})}else{const pristine=!!searchEditSession||!state.hasSearched&&!state.onlyFavorites;$(pristine?'#search':'#results').scrollIntoView({behavior:scrollBehavior(),block:'start'});$(pristine?'.search-submit':'#results').focus({preventScroll:true})}}else{renderFilters();restorePageReturn();}syncDestinationViewport();}
if(!homeFormOnly)$('#filter-backdrop').addEventListener('click',closeFilters);
function selectDate(day,fromMonth=false){if(fromMonth&&(day<state.search.from||day>state.search.to)){state.search.from=day;state.search.to=day;draft.from=day;draft.to=day}state.selectedDate=!fromMonth&&state.selectedDate===day?null:day;updateSearchUI();renderResults({keepFilters:true,reuseCalendarBase:!fromMonth});updateURL();if(fromMonth)closeModal();else $(`#price-strip [data-date="${day}"]`)?.focus({preventScroll:true});}
function resetFilters(){
 const restoreResults=document.activeElement?.matches('#cards [data-action="reset"]'),fromRail=!!document.activeElement?.closest('#filter-panel'),returnScroll=scrollY;
 state.filters=defaultFilters();state.onlyFavorites=false;state.selectedDate=null;syncFilters();updateURL();
 // Removing active chips can temporarily clamp bottom-of-page scroll before
 // cards appear. Restore that position and the removed action's keyboard destination.
 if(restoreResults&&document.activeElement===document.body){$('#results').focus({preventScroll:true});if(scrollY!==returnScroll)window.scrollTo({top:returnScroll,behavior:'instant'});}
 if(fromRail)revealFilteredResults();
}
function clearSearchTimers(){data.stop();clearTimeout(searchTimer);clearTimeout(searchStageTimer);}
function terminalizeSearchForVerification(reason='verification'){
 // Freeze the UI snapshot; an in-flight provider publish must not replace expanded offers.
 searchLifecycle.invalidate?.();
 if(searchResponse.providers)for(const key of Object.keys(searchResponse.providers))if(searchResponse.providers[key]==='loading')searchResponse.providers[key]='cancelled';
 searchResponse.pending=false;searchResponse.hotelProfiles=undefined;delete searchResponse.excludedOfferCount;searchResponse.canContinue=false;searchResponse.retryRead=false;searchResponse.phase='cancelled';searchResponse.stopReason=reason;
}
function stopSearch(){clearSearchTimers();terminalizeSearchForVerification('user');renderResults({keepFilters:true});}
function profileCheckControl(r,count){
 if(!count||!data.live||(!r.profileCheck&&!data.canRecheckMissingHotels?.()))return null;
 const check=r.profileCheck;
 const feedback=check==='failed'?'Не удалось проверить данные. Найденные туры сохранены.'
  :check==='unchanged'?'Проверили ещё раз. Данные пока недоступны.'
  :check==='updated'?'Часть карточек восстановлена.':null;
 const button=feedback?'':`<button class="secondary" data-action="recheck-hotels" ${check?'disabled aria-busy="true"':''}>${check?'Проверяем данные…':'Проверить данные '+(count===1?'отеля':'отелей')}</button>`;
 return {feedback,button};
}
async function recheckHotelCards(){
 const r=searchResponse;
 if(!data.live||r.profileCheck||!onlyProfileOmissions(r)||!data.canRecheckMissingHotels?.())return;
 r.profileCheck='loading';
 const redraw=()=>{
  if(!searchEditSession&&filterDraft)updateDrawerPreview();
  if(!searchEditSession&&!renderedResultItems.length&&renderedSearchStatus?.response===r)renderResultCards(renderedResultItems);
  renderSearchStatus(renderedResultItems,renderedSearchStatus?.total||0);
 };
 redraw();
 let outcome;
 try{outcome=await data.recheckMissingHotels();}catch{outcome={status:'failed'};}
 if(r!==searchResponse||r.phase!=='complete'||r.pending||r.profileCheck!=='loading'||outcome.status==='stale'){
  if(r.profileCheck==='loading')delete r.profileCheck;
  if(r===searchResponse&&!r.pending)redraw();
  return;
 }
 r.profileCheck=outcome.status;
 if(outcome.status==='updated'&&outcome.restored>0){
  toast('Добавлено в результаты поиска · '+offerCountText(outcome.restored));
 }
 redraw();
}
function renderSearchStatus(items,total){
 const r=searchResponse,node=$('#search-status'),more=$('#search-more'),exactMatch=r.exactRefreshTarget&&items.some(item=>item.offers.some(o=>!needsRefresh(o)&&sameSelectedTourConditions(o,r.exactRefreshTarget))),noCurrent=r.phase==='complete'&&r.exactRefresh&&!r.hotelProfiles&&!exactMatch;
 const details=node.querySelector('details'),focused=document.activeElement,summaryFocused=node.querySelector('summary')===focused,focusedAction=node.contains(focused)?focused?.dataset.action:null,continueFocused=more.contains(focused)&&focused?.dataset.action==='continue-search';
 const {providerPending,providerFailure,partialDelivery,unconfirmed,receivedToursOutsideFilters,failed}=resultDeliveryState(r,!items.length);
 const partialError=providerFailure||r.databaseError,profileUnavailable=r.hotelProfiles==='unavailable'&&items.length>0,hasNotice=partialError||partialDelivery||profileUnavailable||unconfirmed,fallback=r.databaseError&&items.length>0;
 // When the empty result already offers recovery, keep that one action beside the explanation.
 const recoveryAction=r.canContinue?'continue-search':'retry-search';
 const emptyRecovery=state.hasSearched&&!items.length&&!r.pending&&!providerPending&&$('#cards .recovery-empty [data-action="'+recoveryAction+'"]');
 more.hidden=!state.hasSearched||r.pending||!r.canContinue||!!emptyRecovery||failed;
 if(more.hidden){if(more.hasChildNodes())more.replaceChildren();}
 else paintGeneratedRoots(more,[
  {id:'',markup:`<div class="search-status-top"><div><h3>Другие варианты</h3><p>${r.resultLimitReached?'Получена большая выборка. Уточните условия, чтобы увидеть другие предложения.':'Найденные туры и фильтры сохранятся.'}</p></div></div>`},
  {id:'',markup:`<div class="search-status-actions"><button class="secondary" data-action="continue-search">${r.retryRead?'Проверить результат':'Продолжить поиск'}</button></div>`}
 ]);
 if(continueFocused&&document.activeElement!==focused)(emptyRecovery||more.querySelector('[data-action="continue-search"]'))?.focus({preventScroll:true});
 node.hidden=!state.hasSearched||r.phase==='complete'&&!noCurrent&&!providerPending&&!hasNotice;
 const searching=r.pending||providerPending,progressive=searching&&items.length>0&&r.currentInventory===true&&!r.coverageGap&&!r.exactRefresh&&!partialError&&!unconfirmed;
 node.classList.toggle('search-status-compact',progressive||!searching&&items.length>0&&!noCurrent);
 if(node.hidden)return;
 node.dataset.state=failed||providerFailure?'error':hasNotice?'partial':'loading';
 const retained=r.phase==='cancelled'&&r.stopReason==='verification',continueAction=!r.pending&&!providerPending&&r.canContinue?`<button class="secondary" data-action="continue-search">${r.retryRead?'Проверить результат':'Продолжить поиск'}</button>`:'';
 // A confirmed catalogue omission counts only received offers. It never
 // measures a supplier timeout or removes the recovery actions for that failure.
 const omitted=profileUnavailable&&r.phase==='complete'&&!searching&&!unconfirmed&&!r.coverageGap&&!r.exactRefresh
  &&Number.isSafeInteger(r.excludedOfferCount)&&r.excludedOfferCount>0?r.excludedOfferCount:0;
 const excluded=!partialError&&!partialDelivery?omitted:0;
 const refining=omitted&&(state.selectedDate||state.onlyFavorites||state.filters&&filterCount()>0);
 const countLabel=omitted?offerCountText(omitted)+(omitted%10===1&&omitted%100!==11?' не показан':' не показаны'):'';
 const resultLimit=providerFailure&&r.sources?.tourvisor?.status==='error'
  &&r.sources.tourvisor.failure?.stage==='results'&&r.sources.tourvisor.failure.code==='response_limit';
 const timedOut=providerFailure&&r.sources?.anex?.status==='error'&&r.sources.anex.failure?.stage==='search'&&r.sources.anex.failure.code==='supplier_timeout';
 const omission=omitted&&!excluded?' '+countLabel+(omitted===1?' из-за отсутствия данных об отеле.':' из-за нехватки данных об отелях.')+(refining?' Число указано до применения фильтров.':''):'';
 const title=r.coverageGap?'Условия стали шире поиска':failed?'Туры не загрузились':noCurrent?'Актуальные варианты пока не найдены':r.pending?(r.continued?'Продолжаем поиск':'Ищем туры'):providerPending?(items.length?'Туры найдены, поиск продолжается':'Ищем туры'):fallback?'Показаны сохранённые туры':retained?'Найденные туры сохранены':r.phase==='cancelled'?'Поиск остановлен':partialError?'Получены не все предложения':partialDelivery?'Получена часть предложений':excluded?(refining?'Во всём поиске · ':'')+countLabel:profileUnavailable?'Данные части отелей недоступны':unconfirmed?'Статус поиска требует проверки':'Поиск не завершён';
 const available=items.length?'Уже найденные туры доступны для выбора.':receivedToursOutsideFilters
  ?'В полученной части нет туров с выбранными фильтрами.':'Отсутствие результатов пока не означает, что подходящих туров нет.';
 const message=r.coverageGap?r.message:failed&&resultLimit?'Слишком много предложений. Выберите курорт или отель и запустите поиск снова.':failed?'Даты, туристы и фильтры сохранены. '+(r.canContinue?(r.retryRead?'Можно проверить результат предыдущего запроса.':'Можно продолжить поиск.'):'Попробуйте ещё раз.'):noCurrent?'Тот же тур — город вылета, отель, дата, ночи, состав туристов, номер, размещение, питание, туроператор и тип перелёта — пока не найден. Другие предложения ниже показаны только как альтернативы и не заменяют сохранённый выбор.':r.pending?(r.message?.startsWith('Получаем предложения · ')?'Предложения добавляются по мере получения.':r.message||'Предложения добавляются по мере получения.'):providerPending?(items.length?'Часть предложений ещё загружается. Уже найденные туры доступны ниже.':'Предложения добавляются по мере получения.'):fallback?(r.message||'База сейчас не отвечает. Ниже показаны сохранённые предложения; цену и наличие нужно проверить.'):retained?'Вы открыли условия тура. Найденные предложения и фильтры сохранены — можно продолжить выбор.':r.phase==='cancelled'?'Полученные предложения сохранены. Новый запрос начнётся только по нажатию «Повторить поиск».':partialError&&resultLimit?'Из-за большого числа предложений загрузилась только часть туров. '+(items.length?'Уточните курорт или отель.':available)+omission:partialError?(timedOut?'Один из туроператоров не ответил вовремя.':'Часть предложений сейчас недоступна.')+omission+' '+available:partialDelivery?(r.canContinue?(r.retryRead?'Чтобы проверить результат предыдущего запроса, нажмите «Проверить результат». ':'Чтобы запросить ещё варианты, нажмите «Продолжить поиск». '):'Получена только часть предложений. ')+available+omission:excluded?(excluded===1?'Для этого тура недоступна карточка отеля.':'Для этих туров недоступны карточки отелей.')+(refining?' Число указано до применения фильтров.':' Остальные предложения можно выбирать.'):profileUnavailable?'Показаны туры по отелям с доступными данными.':unconfirmed?'Не удалось подтвердить полноту выдачи. '+available:r.message||'Поиск можно повторить с выбранными условиями.';
 if(node.classList.contains('search-status-compact')){
  const compact=details||document.createElement('details');
  if(!details){compact.open=!!focusedAction;node.replaceChildren(compact);}
  const action=progressive?'<button class="text-button" data-action="stop-search">Остановить поиск</button>':continueAction||'<button class="text-button" data-action="retry-search">Повторить поиск</button>';
  const entries=[
   {id:'',markup:`<summary>${icon('info')}<strong>${progressive?'Туры найдены, поиск продолжается':esc(title)}</strong><span>${excluded?'Почему?':'Подробнее'}</span></summary>`},
   {id:'',markup:`<p>${esc(message)}</p>`}
  ];
  const check=profileCheckControl(r,excluded);
  if(check){
   if(check.feedback)entries[1]={id:'',markup:`<p role="status">${check.feedback}</p>`};
   else entries.push({id:'',markup:`<div class="search-status-actions">${check.button}</div>`});
  }else if(!excluded||continueAction){
   const edit='<button class="text-button" data-action="edit-search">Изменить поиск</button>';
   entries.push({id:'',markup:`<div class="search-status-actions">${resultLimit?edit+action:action+edit}</div>`});
  }
  paintGeneratedRoots(compact,entries);
  if(document.activeElement===focused)return;
  if(summaryFocused)compact.querySelector('summary').focus({preventScroll:true});
  else if(['continue-search','stop-search','retry-search','edit-search','recheck-hotels'].includes(focusedAction)){
   const target=node.querySelector(`[data-action="${focusedAction}"]`)||(progressive?node.querySelector('[data-action="stop-search"]'):node.querySelector('summary'));target.focus({preventScroll:true});
  }
  return;
 }
 const entries=[{id:'',markup:`<div class="search-status-top"><div><h3>${r.pending||providerPending?'<span class="search-progress-spinner" aria-hidden="true"></span>':icon('info')}${esc(title)}</h3><p>${esc(message)}</p></div></div>`}];
 entries.push({id:'',markup:`<div class="search-status-actions">${r.pending||providerPending?'<button class="secondary" data-action="stop-search">Остановить поиск</button>':emptyRecovery?'':continueAction||'<button class="primary" data-action="retry-search">Повторить поиск</button>'}<button class="text-button" data-action="edit-search">Изменить условия</button></div>`});
 paintGeneratedRoots(node,entries,!details);
 if(document.activeElement!==focused){
  if(summaryFocused)node.querySelector('.search-status-actions button')?.focus({preventScroll:true});
  if(['continue-search','stop-search','retry-search','edit-search'].includes(focusedAction))(node.querySelector(`[data-action="${focusedAction}"]`)||(focusedAction===recoveryAction?emptyRecovery:null)||(focusedAction==='continue-search'?node.querySelector('[data-action="stop-search"]'):null))?.focus({preventScroll:true});
 }
 if(!items.length&&r.pending){
  const cards=$('#cards');
  if(!cards.firstElementChild?.classList.contains('search-skeleton'))cards.innerHTML=Array.from({length:2},()=>'<div class="search-skeleton" aria-hidden="true"><div class="skeleton-photo"></div><div class="skeleton-lines"><i></i><i></i><i></i></div></div>').join('');
 }
}

// Keep the heading, empty state and retry action in agreement when all reads settle.
function resultDeliveryState(r,empty){
 const sourceStates=['tourvisor','anex','andromeda'].flatMap(key=>{
  const source=r.sources?.[key],status=r.providers?.[key]||source?.status;
  if(!status||status==='skipped')return [];
  const failed=status==='error'||status==='partial'&&(source?.continuationFailed===true||source?.destinationBranchFailed===true);
  return [{status,failed}];
 });
 const providerStates=Object.values(r.providers||{}),providerPending=providerStates.includes('loading'),providerFailure=providerStates.includes('error')||sourceStates.some(source=>source.failed),partialDelivery=providerStates.includes('partial'),unconfirmed=sourceStates.some(source=>!['loading','error','partial','complete','ready','cancelled'].includes(source.status));
 const finishedWithProviderError=r.phase==='complete'&&providerFailure;
 const receivedToursOutsideFilters=empty&&finishedWithProviderError&&!r.exactRefresh&&r.currentInventory
  &&hotels.some(hotel=>hotel.offers?.length);
 const failed=empty&&!r.pending&&!providerPending&&(r.phase==='error'||finishedWithProviderError&&!receivedToursOutsideFilters);
 return {providerPending,providerFailure,partialDelivery,unconfirmed,receivedToursOutsideFilters,failed};
}
function prepareSearchRun(options={}){
 if(homeFormOnly)return null;
 if(urlPartyIssues.length||needsResortCatalog(appliedDestination())||
    !data.preview&&destinationIds(state.filters).some(id=>!destinationHotel(id)?.legacyIds.length)){
  state.hasSearched=false;editSearch();renderResults();updateSearchUI();return null;
 }
 clearSavedTourReturn();
 resultCalendar.controller?.abort();resultCalendar={key:null,hotels:[],observations:[],basePrices:[],remotePrices:[],observationPrices:[],phase:'idle',controller:null};
 selectionGeneration++;providerViews.clear();selectedOffer=null;andromedaQuoteDraft=null;andromedaApplicationDraft=null;anexCurrentDraft=null;window.AnyTourPrototypeLead.reset();state.hasSearched=true;
 const key=searchKey(state.search);searchResponse={key,phase:'loading',operators:[],pending:true,exactRefresh:options.exactRefresh===true};collapseSearch(true);
 if(options.exactRefreshTarget)searchResponse.exactRefreshTarget=selectedTourOfferSnapshot(options.exactRefreshTarget);
 return {search:state.search,filters:structuredClone(state.filters),hotelIds:options.hotelIds||destinationIds(state.filters).flatMap(id=>destinationHotel(id)?.legacyIds||[]),response:searchResponse};
}
function mergeSearchResults(event){
 const incoming=new Map(),received=event.hotels;let sparse=false;
 for(let index=0,length=received.length;index<length;index++){
  if(!(index in received)){sparse=true;continue}
  const h=received[index];incoming.set(h.id,{...h,offers:h.offers.map(o=>({...o,sourceMeal:o.sourceMeal??o.meal,meal:String(o.meal||'Питание уточняется')}))});
 }
 if(sparse)throw new TypeError('Iterator value undefined is not an entry object');
 const retained=hotels.filter(h=>state.favorites.includes(h.id)),merged=new Map();
 retained.forEach(h=>{const copy={...h,offers:[]};merged.set(copy.id,copy)});
 incoming.forEach(h=>merged.set(h.id,h));
 hotels=[...merged.values()];
 const resultOperators=new Set();
 hotels.forEach(h=>h.offers.forEach(o=>{resultOperators.add(o.operator);if(!data.live)mealNames[o.meal]=o.meal;else if(Number.isSafeInteger(o.mealPlanId)&&o.mealPlanId>0&&o.mealFacet){const previous=mealNames[o.mealFacet];if(previous===undefined||previous===o.mealPlanId)mealNames[o.mealFacet]=o.mealPlanId;}}));
 operators.splice(0,operators.length,...resultOperators);
 refreshOpenOfferList();
 refreshOpenHotelRooms();
}
function commitSearchDraft(){
 if(urlPartyIssues.length){
  if(nextSearchForm)openInlineSearchPicker('guests',nextSearchForm.querySelector('[data-action="guests"]'));
  else openGuests();
  return false;
 }
 if(currentFilterBudgetEdit(state.filters)){
  const budget=readBudgetFields($('#min-price'),$('#max-price'));
  if(!budget.valid){showFilterBudgetValidity(budget);$(budget.invalidMin?'#min-price':'#max-price').focus();return false;}
 }
 searchEditSession=null;
 closeInlineSearchPicker();
 const selectedDay=draftSelectedDate();
 draft.origin=$('#origin').value;const countryChanged=draft.country!==state.search.country;state.search=structuredClone(draft);state.hasSearched=!homeFormOnly;
 const f=state.filters;
 if(countryChanged){f.resorts=[];f.hotelId=0;f.hotelIds=[];f.q='';state.onlyFavorites=false;}
 if(draftDestination){f.resorts=[...draftDestination.resorts];f.hotelId=draftDestination.hotelId;f.hotelIds=destinationIds(draftDestination);f.q='';draftDestination=null;}
 rememberDestination();state.selectedDate=selectedDay;state.openHotel=null;updateURL();
 return {};
}
function focusSubmittedResults(){
 // Share the pre-scroll measurement with the loading view and early batches.
 scheduleCompactSearch();
 requestAnimationFrame(()=>{
  if(!$('#search-form').hidden)return;
  $('#results').scrollIntoView({behavior:'instant',block:'start'});$('#results').focus({preventScroll:true});
 });
}
function applyInventoryStatus(response,event){
 response.currentInventory=true;response.hotelProfiles=event.hotelProfiles;
 if(event.hotelProfiles==='unavailable'&&Number.isSafeInteger(event.excludedOfferCount)&&event.excludedOfferCount>0)response.excludedOfferCount=event.excludedOfferCount;
 else delete response.excludedOfferCount;
}
function ordinarySearchView(response){
 return !response.exactRefresh&&!selectedOffer&&!filterDraft&&!modalType&&!inlineSearchPicker;
}
function mobileRunOptions(response){
 if(ordinarySearchView(response)&&catalogReady&&urlStateHydrated&&!catalogError&&!publicUrlFailure&&!searchEditSession
    &&innerWidth<=1100&&$('#search-form').hidden)return {deferFilterPanel:true};
}
const searchLifecycle=(window.AnyTourPublicBootstrapV1?.attachLifecycle||window.AnyTourPrototypeSearchLifecycleV1.create)({
 form:$('#search-form'),
 data,
 events:document,
 canSubmit:()=>!$('.search-submit').disabled,
 supplierFilters:()=>structuredClone(state.filters),
 prepare:prepareSearchRun,
 currentKey:()=>searchKey(state.search),
 ...(homeFormOnly?{}:{
 onResults:mergeSearchResults,
 afterEvent(event,response){
  if(event?.type==='loading')delete response.profileCheck;
  const pendingStatus=response.pending&&(event?.type==='provider'||event?.type==='progress');
  const receivedResults=event?.type==='results';
  const profileChanged=receivedResults&&response.hotelProfiles!==event.hotelProfiles;
  if(receivedResults)applyInventoryStatus(response,event);
  const ordinaryResults=ordinarySearchView(response);
  // A fresh run emits loading synchronously. afterStart paints in the same
  // turn, once the transport has started. Continuations have no afterStart.
  const paintOnStart=event?.type==='loading'&&response.phase==='loading'&&data.live&&!event.continued&&!event.cachedResume
   &&ordinaryResults&&!searchEditSession&&renderedSearchStatus?.response!==response;
  // A provider can return tours before their canonical hotel profiles arrive.
  // While both inventories are empty, the current loading view still applies.
  const unchangedEmpty=ordinaryResults&&receivedResults&&(response.pending||profileChanged)
   &&hotels.length===0&&renderedResultSource?.hotels.length===0;
  const finished=ordinaryResults&&event?.type==='complete'&&response.phase==='complete'&&response.currentInventory===true;
  if(!searchEditSession&&renderedSearchStatus?.response===response&&(pendingStatus||unchangedEmpty||finished)){
   if(unchangedEmpty)renderedResultSource.hotels=hotels;
   if((finished&&!renderedResultItems.length)||(unchangedEmpty&&profileChanged)){
    renderResultSummary(renderedResultItems,renderedSearchStatus.total,false);
    if(!response.pending)renderResultCards(renderedResultItems);
   }
   renderSearchStatus(renderedResultItems,renderedSearchStatus.total);
  }else if(!paintOnStart){
   renderResults(receivedResults||event?.type==='loading'&&data.live?mobileRunOptions(response):undefined);
   // A new inventory updates the results and compact header. The collapsed
   // form still owns the draft, which is refreshed when it opens or changes.
   const collapsedResults=receivedResults&&ordinaryResults&&data.live&&!searchEditSession
    &&catalogReady&&urlStateHydrated&&!catalogError&&!publicUrlFailure&&$('#search-form').hidden
    &&!$('#messenger-return button[form="search-form"]');
   // Several batches can update the cards before the next paint. Measure
   // the sticky bar once, after those writes, just as on scroll and resize.
   if(collapsedResults)scheduleCompactSearch();else updateSearchUI();
  }
  window.AnyTourPublicAnalyticsV1?.event(event,response,{searchId:data.searchId,resultsCount:hotels.length});
  if(modalType==='dates')refreshCalendarPrices();
  if(event?.type==='results'&&modalType==='gallery')renderGallery();
 },
 afterStart(response){
  if(renderedSearchStatus?.response!==response){
   const options=data.live?mobileRunOptions(response):undefined;
   renderResults(options);updateSearchUI(options?.deferFilterPanel);
  }
  window.AnyTourPublicAnalyticsV1?.start(response,{searchId:data.searchId,resultsCount:hotels.length});
 },
 afterFailure(error,response){renderResults();updateSearchUI();window.AnyTourPublicAnalyticsV1?.failure(error,response,{searchId:data.searchId,resultsCount:hotels.length});},
 }),
 commit(event){
  if(event?.submitter?.matches('.search-submit')&&$('#search-form').hidden)return false;
  if(homeNavigationPending)return false;
  const committed=commitSearchDraft();
  if(committed===false||!homeFormOnly)return committed;
  // Persist this document's confirmed conditions without authorizing a search.
  // Only the canonical destination receives searched=1 and owns supplier starts.
  const target=new URL(window.V2_CONFIG.search3PublicBase,location.origin);
  target.search=searchURLParameters(true).toString();
  homeNavigationPending=true;updateSearchUI();
  try{location.assign(target.href);}catch(error){homeNavigationPending=false;updateSearchUI();toast('Не удалось открыть поиск. Попробуйте ещё раз.');}
  return false;
 },
 afterSubmit:started=>{if(started)focusSubmittedResults();}
});
function runSearch(options={}){return searchLifecycle.run(options);}
searchLifecycle.bind();
// Delegated events retain one registration and the original callback order.
function handleOfferChoiceChange(t){
 if(t.name==='andromeda-outbound'||t.name==='andromeda-return'){const changed=rememberAndromedaFlightChoice(t);rememberUIRoute();if(changed&&retainedProviderView(selectedOffer)?.result?.repricing?.enabled===true)applyAndromedaFlightChoice();}
 if(t.id==='hotel-room-meal')refineHotelRoomMeal(+t.dataset.id,t.value);
 if(t.name==='flight-pair'&&modalType==='hotel-details'){const owner=t.closest('.hotel-flight-inline');if(owner)selectHotelFlight(owner.dataset.key,t.value);}
 else if(t.name==='flight-pair'&&flightDraft){flightDraft.id=t.value;updateFlightPreview();}
}
function handleOfferRefinementChange(t){
 if(t.name==='anex-package-choice'){const view=retainedProviderView(selectedOffer),repricing=view?.result?.repricing?.enabled===true;if(view?.type==='anex-quote'&&!view.sealed&&(!view.pending&&!view.error||repricing)&&view.result?.choices?.some(c=>c.choiceRef===t.value)&&view.choice!==t.value){view.choice=t.value;if(repricing){view.editing=true;anexApplicationDraft=null;loadAnexPackageQuote(true);}}rememberUIRoute();}
 if(['offer-departure','offer-flight','offer-room','offer-meal','offer-sort'].includes(t.id)){offerView[t.id.replace('offer-','')]=t.value;renderRefinedOfferList()}
}
function handleResultFilterChange(t){
 if(t.id==='sort'||t.id==='mobile-sort'){if(!['recommended','price','rating'].includes(t.value))return true;state.sort=t.value;window.AnyTourPublicAnalyticsV1?.sort(t.value);renderResults({keepFilters:true,reorderOnly:true});if(t.id==='mobile-sort'){$('#cards').scrollIntoView({behavior:scrollBehavior(),block:'start'});toast(t.options[t.selectedIndex].textContent)}}
 if(t.id==='filter-section-jump'){jumpToFilterSection(t.value);return true;}
 if(t.dataset.filter){const arr=editingFilterModel().filters[t.dataset.filter],idx=arr.indexOf(t.value);if(t.checked&&idx<0)arr.push(t.value);if(!t.checked&&idx>=0)arr.splice(idx,1);filterEdited()}
 if(t.dataset.filter){const host=t.closest('.facet-options');if(host)applyFacetSearch(host);}
 if(t.dataset.filterBool){editingFilterModel().filters[t.dataset.filterBool]=t.checked;filterEdited()}
 if(['min-price','max-price'].includes(t.id))editFilterBudget();
}
function handlePartyMealChange(t){
 if(inlineSearchPicker?.type==='guests'&&inlineSearchPicker.panel.contains(t)){
  if(t.id==='inline-adults')guestDraft.adults=Number(t.value);
  if(t.id==='inline-children'){
   const count=Number(t.value),saved=guestDraft.ages;
   guestDraft.ages=Array.from({length:count},(_,i)=>saved[i]??null);
   renderInlineGuestAges();
  }
  if(t.hasAttribute('data-inline-child-age'))guestDraft.ages[Number(t.dataset.inlineChildAge)]=t.value===''?null:Number(t.value);
  updateInlineGuestValidity();
  rememberUIRoute();
  return;
 }
 if(t.dataset.childAge!==undefined){guestDraft.ages[+t.dataset.childAge]=t.value===''?null:+t.value;if(t.value!==''){t.removeAttribute('aria-invalid');t.removeAttribute('aria-describedby');}if(guestDraft.ages.every(a=>a!==null))$('#guest-error').textContent='';updateGuestSelection();rememberUIRoute();}
 if(t.hasAttribute('data-meal-choice')){if(!t.value)mealDraft=[];else{mealDraft=t.checked?[...new Set([...mealDraft,t.value])]:mealDraft.filter(v=>v!==t.value)}$$('[data-meal-choice]').forEach(c=>c.checked=c.value?mealDraft.includes(c.value):!mealDraft.length);updateMealPicker();rememberUIRoute()}
}
function handleBudgetMealDestinationInput(e){if(!homeFormOnly&&['min-price','max-price'].includes(e.target.id))editFilterBudget();if(e.target.id==='budget-min'||e.target.id==='budget-max'){updateBudgetPreview();rememberUIRoute()}if(e.target.id==='meal-query'){updateMealPicker(null,true);rememberUIRoute()}if(e.target.id==='destination-query')lookupDestination(e.inputType==='insertFromPaste'?0:100);}
function handleResultFilterInput(e){if(e.target.id==='hotel-query'){editingFilterModel().filters.q=e.target.value;$('.clear-hotel-query').hidden=!e.target.value;filterEdited()}if(e.target.id==='price-range'){const f=editingFilterModel().filters;f.max=Number(e.target.value)>=Number(e.target.max)?null:Number(e.target.value);if(f.max!==null)f.max=Math.max(f.min,f.max);syncBudgetControls(f);filterEdited()}}
function handleSearchParameterAction(action,b,id){
 switch(action){
 case 'departure':openDeparture();break;
 case 'choose-departure':departureChoice=b.dataset.value;renderDepartures();break;
 case 'clear-departure-query':$('#departure-query').value='';renderDepartures();break;
 case 'apply-departure':{if(modalType!=='departure')break;const {choice:city}=departureOptions();if(!city)break;const saved=getStored('anytour.departures.v1',[]);saveStored('anytour.departures.v1',[city,...(Array.isArray(saved)?saved:[]).filter(x=>x!==city)].slice(0,3));closeModal();if(city!==draft.origin){$('#origin').value=city;$('#origin').dispatchEvent(new Event('change',{bubbles:true}));}break;}

 case 'destination':openDestination();break;
 case 'retry-destination':lookupDestination();break;
 case 'destination-countries':destinationCountryList=!destinationCountryList;renderDestination();break;
 case 'destination-country':requestDestination({country:b.dataset.value,resorts:[],hotelId:0,hotelIds:[]},true);break;

 case 'retry-resorts':loadResorts(destinationChoice.country);break;
 case 'retry-selected-resorts':loadResorts(currentDraftDestination().country);updateSearchUI();break;
 case 'destination-all':requestDestination({country:destinationChoice.country,resorts:[],hotelId:0,hotelIds:[]},true);break;

 case 'clear-destination-query':cancelDestinationLookup();destinationResolvedQuery='';destinationHotelLimit=destinationHotelPageSize;$('#destination-query').value='';renderDestination();$('#modal-body').scrollTop=0;$('#destination-query').focus({preventScroll:true});break;
 case 'destination-remove':{
  const focused=document.activeElement===b,index=focused?$$('#destination-selection [data-action="destination-remove"]').indexOf(b):-1;
  if(b.dataset.id)setDestinationIds(destinationChoice,destinationIds(destinationChoice).filter(x=>x!==id));else destinationChoice.resorts=destinationChoice.resorts.filter(r=>r!==b.dataset.value);
  renderDestination();if(focused){
   const remaining=$$('#destination-selection [data-action="destination-remove"]');
   restoreFocus(focusReference(remaining[Math.max(0,Math.min(index,remaining.length-1))]),$('[data-action="apply-destination"]'));
  }
  break
 }

 case 'destination-more-hotels':{const next=renderMoreDestinationHotels();const firstNew=$$('.destination-hotel')[next];firstNew?.focus({preventScroll:true});firstNew?.scrollIntoView({block:'nearest',behavior:'instant'});break}
 case 'toggle-destination-resorts':destinationResortsExpanded=!destinationResortsExpanded;renderDestination();$('[data-action="toggle-destination-resorts"]')?.focus({preventScroll:true});break;
 case 'destination-resort':{const r=b.dataset.value,c=b.dataset.country,old=destinationChoice;requestDestination({country:c,resorts:old.country===c&&!destinationIds(old).length?(old.resorts.includes(r)?old.resorts.filter(x=>x!==r):[...old.resorts,r]):[r],hotelId:0,hotelIds:[]});break}
 case 'destination-hotel':{const h=destinationHotel(id);if(!h)break;const ids=destinationChoice.country===h.country?destinationIds(destinationChoice):[],next={country:h.country,resorts:[],hotelId:0,hotelIds:[]};setDestinationIds(next,ids.includes(id)?ids.filter(x=>x!==id):[...ids,id]);requestDestination(next);break}
 case 'confirm-destination':if(destinationPending){const next=destinationPending;destinationPending=null;modalBack();settleDestinationChoice(next);}break;
 case 'keep-destination':destinationPending=null;modalBack();break;

 case 'destination-recent':cancelDestinationLookup();destinationResortsExpanded=false;destinationChoice=structuredClone(recentDestinations()[+b.dataset.value]);$('#destination-query').value='';renderDestination();break;
 case 'replace-age-restricted-hotel':editSearch();openDestination({choice:{country:draft.country}});break;
 case 'apply-destination':draftDestination=structuredClone(destinationChoice);draft.country=destinationChoice.country;closeModal();updateSearchUI();if(!state.hasSearched)renderResults();break;
 case 'retry-hotel-restore':restoreURLHotel();break;
 case 'retry-countries':loadCountries(draft.origin);break;
 case 'child-age':openChildAge(Number(b.dataset.index));break;
 case 'age-pick':ageChoice.value=+b.dataset.value;updateAgeChoice();break;
 case 'apply-age':if(ageChoice.value!==null){guestDraft.ages[ageChoice.index]=ageChoice.value;modalBack();}break;
 case 'dates':openDates();break;case 'meals':openMeals();break;
 case 'budget':if(b.id==='quick-budget'&&nextSearchForm)toggleInlineSearchPicker('budget',b);else openBudget();break;
 case 'cancel-inline-search-picker':closeInlineSearchPicker({focus:true});break;
 case 'clear-meal-query':$('#meal-query').value='';updateMealPicker(null,true);$('#meal-query').focus();break;
 case 'budget-preset':$('#budget-min').value=0;$('#budget-max').value=b.dataset.value;updateBudgetPreview();rememberUIRoute();break;
 case 'budget-adjust-max':
 case 'apply-budget':{
  const showMatches=action==='budget-adjust-max';
  if(showMatches){
    if((modalType!=='budget'&&inlineSearchPicker?.type!=='budget')||b.hidden)break;
   $('#budget-max').value=b.dataset.value;
  }
  const budget=readBudget();
  if(!budget.valid){updateBudgetPreview();$(budget.invalidMin?'#budget-min':'#budget-max').focus();return true}
  filterBudgetEdit=null;pickerFilters().min=budget.min;pickerFilters().max=budget.max;
   if(inlineSearchPicker?.type==='budget')closeInlineSearchPicker({focus:!showMatches});
  if(showMatches){searchEditSession=null;draftDestination=null;collapseSearch();}
  finishFilterPicker();break;
 }
 case 'nights':openNights();break;
 case 'guests':if(nextSearchForm?.contains(b))toggleInlineSearchPicker('guests',b);else openGuests();break;
 case 'calendar':openCalendar();break;
 case 'top':case 'edit-search':b.closest('.at-global-header__mobile')?.removeAttribute('open');editSearch();break;
 case 'cancel-search-edit':if(!homeFormOnly)cancelSearchEdit();break;
 case 'month-prev':case 'month-next':{const d=dateObj(calendarMonth);d.setUTCMonth(d.getUTCMonth()+(action==='month-next'?1:-1));calendarMonth=iso(d);renderDateCalendar();revealCalendarMonth();loadCalendarPrices();rememberUIRoute();break}
 case 'day-pick':{const day=b.dataset.date;if(dateDraft.phase===0){dateDraft.from=day;dateDraft.to=day;dateDraft.phase=1}else{const range={from:day<dateDraft.from?day:dateDraft.from,to:day<dateDraft.from?dateDraft.from:day};if(dateRangeError(range)){$('#date-error').textContent='Период может включать не больше 22 дат. Осталась выбрана первая дата.';break;}dateDraft.from=range.from;dateDraft.to=range.to;dateDraft.phase=0}updateDateSelection();rememberUIRoute();break}
 case 'apply-dates':{const {from,to}=dateDraft;if(!from||!to||from<startDay||to>endDay||from>to||(dateObj(to)-dateObj(from))/86400000>21){$('#date-error').textContent='Выберите корректный диапазон не больше 21 дня между датами.';return true}const refreshResults=dateContext.source==='results'&&(from!==dateContext.search.from||to!==dateContext.search.to);agesNeedReview=agesNeedReview||draft.ages.length>0&&(draft.from!==from||draft.to!==to);draft.from=from;draft.to=to;if(dateContext.source==='results'){state.search.from=from;state.search.to=to;state.selectedDate=from===to?from:null;state.openHotel=null;renderResults({keepFilters:true})}else if(state.selectedDate){state.selectedDate=null;renderResults({keepFilters:true})}closeModal();updateSearchUI();if(homeFormOnly)updateURL();if(refreshResults)searchLifecycle.requestSubmit();break}
 case 'adults-minus':guestDraft.adults=Math.max(1,guestDraft.adults-1);renderGuests();break;
 case 'adults-plus':guestDraft.adults=Math.min(6,guestDraft.adults+1);renderGuests();break;
 case 'children-minus':guestDraft.ages.pop();renderGuests();break;
 case 'children-plus':if(guestDraft.ages.length<3)guestDraft.ages.push(null);renderGuests();break;
 case 'remove-child':{const index=Number(b.dataset.index);if(!Number.isInteger(index)||index<0||index>=guestDraft.ages.length)break;guestDraft.ages.splice(index,1);renderGuests();const target=$('[data-action="child-age"][data-index="'+Math.min(index,guestDraft.ages.length-1)+'"]')||$('[data-action="children-plus"]');target.focus();break;}
 case 'apply-guests':{
  if(guestDraft.ages.includes(null)){$('#guest-error').textContent='Укажите возраст каждого ребёнка.';return true}
  draft.adults=guestDraft.adults;draft.ages=[...guestDraft.ages];agesNeedReview=false;urlPartyIssues=[];
  if(inlineSearchPicker?.type==='guests')closeInlineSearchPicker({focus:true});
  else closeModal();
  updateSearchUI();if(!state.hasSearched)updateURL();break;
 }

 case 'night-pick':{const n=+b.dataset.value;if(nightsDraft.phase===1&&Math.abs(n-nightsDraft.min)>10){nightsDraft.error=`Слишком широкий диапазон. Выберите вторую границу от ${Math.max(1,nightsDraft.min-10)} до ${Math.min(28,nightsDraft.min+10)} ночей.`;renderNightSelection();break;}nightsDraft.error='';if(nightsDraft.phase===0){nightsDraft.min=n;nightsDraft.max=n;nightsDraft.phase=1}else{nightsDraft.max=Math.max(nightsDraft.min,n);nightsDraft.min=Math.min(nightsDraft.min,n);nightsDraft.phase=0}renderNightSelection();break}
 case 'night-preset':nightsDraft={min:+b.dataset.value,max:+b.dataset.value,phase:0};renderNightSelection();break;
 case 'apply-nights':agesNeedReview=agesNeedReview||draft.ages.length>0&&(draft.minNights!==nightsDraft.min||draft.maxNights!==nightsDraft.max);draft.minNights=nightsDraft.min;draft.maxNights=nightsDraft.max;closeModal();updateSearchUI();if(homeFormOnly)updateURL();break;
 // These choices are shared by the landing form and the results drawer.
 case 'apply-meals':pickerFilters().meals=[...mealDraft];finishFilterPicker();break;
 case 'any-stars':state.filters.stars=[];syncFilters();break;
 case 'star':{
  const value=b.dataset.value,stars=(b.closest('#filter-panel')?editingFilterModel().filters:state.filters).stars;
  if(value==='0')stars.length=0;
  else if(value==='unrated'||/^[1-5]$/.test(value)){
   const n=value==='unrated'?0:Number(value),index=stars.indexOf(n);
   if(index<0)stars.push(n);else stars.splice(index,1);
  }else break;
  filterEdited(true);if(filterDraft)$(`#filter-panel [data-action="star"][data-value="${value}"]`)?.focus({preventScroll:true});break;
 }
 default:return false;
 }
 return true;
}
function handleResultFilterAction(action,b,id){
 switch(action){
 case 'category-filters':{openFilters();const heading=$('#filters .star-options')?.closest('.filter-group')?.querySelector('h4');if(heading)jumpToFilterSection(heading.id);break;}
 case 'toggle-filter-section':{const group=b.closest('.filter-group');setFilterSectionOpen(group,b.getAttribute('aria-expanded')!=='true');rememberUIRoute();break;}
 case 'back-filter-overview':setFilterSectionOpen($('.filter-operator-group'),false);rememberUIRoute();break;
 case 'clear-facet-query':{const host=b.closest('.facet-options'),input=host.querySelector('[data-facet-search]');facetQueries.delete(host.dataset.facetOptions);input.value='';applyFacetSearch(host);input.focus({preventScroll:true});break;}
 case 'remove-facet-choice':{const host=b.closest('.facet-options'),group=host.dataset.facetOptions,f=editingFilterModel().filters;f[group]=f[group].filter(value=>value!==b.dataset.value);host.querySelectorAll('[data-filter]').forEach(input=>input.checked=f[group].includes(input.value));filterEdited();applyFacetSearch(host);host.querySelector('[data-facet-search]').focus({preventScroll:true});break;}
 case 'clear-hotel-query':editingFilterModel().filters.q='';$('#hotel-query').value='';$('.clear-hotel-query').hidden=true;filterEdited();$('#hotel-query').focus({preventScroll:true});break;
 case 'filters':if(!$('#search-form').hidden)openFormFilters();else openFilters();break;case 'close-filters':closeFilters();break;case 'apply-filters':closeFilters({apply:true});break;
 case 'edit-hotel-query':if(filterDraft){$('#hotel-query').focus();$('#hotel-query').select();}break;
 case 'review-filter-recovery':if(filterDraft)jumpToFilterSection('drawer-recovery');break;
 case 'reset':if(filterDraft&&b.closest('#filter-panel')){filterDraft={filters:defaultFilters(),onlyFavorites:false,selectedDate:null};syncBudgetControls(filterDraft.filters);$('#hotel-query').value=filterDraft.filters.q;filterEdited(true)}else resetFilters();break;
 case 'all-hotels':state.onlyFavorites=false;renderResults();break;
 case 'preset':state.filters[b.dataset.preset]=!state.filters[b.dataset.preset];syncFilters();break;
 case 'remove-filter':{const model=appliedFilterModel();removeModelFilter(model,b.dataset.key,b.dataset.value);state.onlyFavorites=model.onlyFavorites;state.selectedDate=model.selectedDate;syncFilters();break}
 case 'remove-draft-filter':if(filterDraft){removeModelFilter(filterDraft,b.dataset.key,b.dataset.value);filterEdited(true);$('#filter-panel .mobile-close').focus({preventScroll:true})}break;
 case 'recover-filters':{const choice=(b.dataset.source==='drawer'?drawerSuggestions:emptySuggestions)[+b.dataset.value];if(!choice)break;if(b.dataset.source==='drawer'&&filterDraft){filterDraft=structuredClone(choice.model);syncBudgetControls(filterDraft.filters);$('#hotel-query').value=filterDraft.filters.q;filterEdited(true);$('#apply-filters').focus({preventScroll:true})}else{state.filters=structuredClone(choice.model.filters);state.onlyFavorites=choice.model.onlyFavorites;state.selectedDate=choice.model.selectedDate;syncFilters();$('#results').scrollIntoView({behavior:scrollBehavior(),block:'start'});$('#results').focus({preventScroll:true})}break;}
 case 'clear-date':state.selectedDate=null;renderResults({keepFilters:true,reuseCalendarBase:true});updateSearchUI();break;
 case 'select-date':selectDate(b.dataset.date);break;
 default:return false;
 }
 return true;
}
document.addEventListener('change',e=>{const t=e.target;
 if(!homeFormOnly)handleOfferChoiceChange(t);
 if(t.id==='origin'){draft.origin=t.value;loadCountries(t.value);}
 if(!homeFormOnly)handleOfferRefinementChange(t);
 if(!homeFormOnly&&handleResultFilterChange(t))return;
 handlePartyMealChange(t);
});
document.addEventListener('input',e=>{handleBudgetMealDestinationInput(e);if(!homeFormOnly)handleResultFilterInput(e);});
document.addEventListener('click',e=>{const b=e.target.closest('[data-action]');if(!b||b.disabled)return;actionTrigger=b;queueMicrotask(()=>{if(actionTrigger===b)actionTrigger=null;});const action=b.dataset.action,id=+b.dataset.id;
 if(handleSearchParameterAction(action,b,id))return;
 if(!homeFormOnly&&handleResultFilterAction(action,b,id))return;
 if(action==='close-modal'){cancelPicker();return;}
 if(action==='modal-back'){if(!homeFormOnly&&modalType==='flights')cancelFlightPicker();else modalBack();return;}
 if(homeFormOnly)return;
 switch(action){
 case 'toggle-result-calendar':toggleResultCalendarDisclosure();break;
 case 'choose-flight':openFlightPicker();break;case 'apply-flight':applyFlightPair();break;
 case 'select-anex-tour':if(selectedOffer)refreshLiveHotel(selectedOffer.hotelId,{selectFlights:true});break;
 case 'retry-flight-picker':if(modalType==='flights')renderFlightPicker();break;
 case 'recheck-hotels':recheckHotelCards();break;
 case 'retry-search':if(!searchResponse.pending)runSearch({retain:true,exactRefresh:searchResponse.exactRefresh});break;
 case 'continue-search':if(!searchResponse.pending&&searchResponse.canContinue)data.continueSearch();break;
 case 'stop-search':stopSearch();break;

 case 'return-to-results':closeModal();break;
 case 'refresh-expired-tour':
  if(modalType==='offer'&&tourvisorContactExpiry(selectedOffer)?.expired){
   if(searchResponse.pending){toast('Поиск ещё идёт. Дождитесь результатов.');break;}
   closeModal();runSearch();$('#results').focus({preventScroll:true});
  }
  break;
 case 'refresh-expired-package':
  if(modalType==='anex-quote'&&anexQuoteExpired(retainedProviderView(selectedOffer))&&!searchResponse.pending){
   closeModal();runSearch();$('#results').focus({preventScroll:true});
  }
  break;
 case 'hotel-details':openHotelDetails(id,b.dataset.target||'');break;
 case 'accept-selected-price':acceptSelectedOfferPrice(b.dataset.key);break;
 case 'change-room':{const previous=modalHistory.at(-1);if(['hotel-details','all-offers'].includes(previous?.type))modalBack();else if(selectedOffer)openAllOffers(selectedOffer.hotelId);break;}
 case 'hotel-gallery':{
  const src=b.querySelector('img')?.getAttribute('src');
  const hotel=hotels.find(h=>h.id===id);
  const index=src?hotel?.photos.indexOf(src):hotel?(recoveredCover(hotel)?.index??0):-1;
  if(index>=0)openGallery(id,index);else toast('Это фото больше недоступно.');
  break;
 }
 case 'hotel-room-offers':openAllOffers(id);offerView.room=b.dataset.room;offerView.meal=b.dataset.meal||'';renderOfferList(true);break;
 case 'hotel-detail-offers':openAllOffers(id);offerView.meal=b.dataset.meal||'';renderOfferList(true);break;
 case 'hotel-section':{
  if(hotelDetailsView)hotelDetailsView.roomEntryPending=false;
  const body=$('#modal-body'),target=body.querySelector('#'+CSS.escape(b.dataset.target));
  if(!target)break;
  target.focus({preventScroll:true});
  // The clipped photo heading receives focus, but only its gallery scrolls with the body.
  const anchor=target.closest('.hotel-photo-section')||target;
  const top=anchor.getBoundingClientRect().top-body.getBoundingClientRect().top+body.scrollTop-($('.hotel-section-nav')?.offsetHeight||0)-16;
  body.scrollTo({top:Math.max(0,top),behavior:scrollBehavior()});
  break;
 }
 case 'clear-hotel-room-meal':{const meal=$('#hotel-room-meal');if(meal&&modalType==='hotel-details'){refineHotelRoomMeal(Number(meal.dataset.id));positionHotelRooms();meal.focus({preventScroll:true});}break;}
 case 'card-photo-index':case 'card-photo':{
  const h=hotels.find(h=>h.id===id);if(!h||h.photos.length<2)break;
  const current=cardPhotoIndex(h);
  const index=action==='card-photo-index'?+b.dataset.value:(current+(+b.dataset.dir)+h.photos.length)%h.photos.length;
  const image=$('#hotel-'+id+' .hotel-image');if(!image)break;
  setCardPhotoIndex(image,h,index);
  break;
 }

 case 'all-offers':{
  const view=retainedProviderView(selectedOffer);
  const expiredPackage=modalType==='anex-quote'&&anexQuoteExpired(view);
  if(selectedOffer?.hotelId===id&&(expiredPackage||modalType==='andromeda-flights'&&view?.sealed&&view.result?.repricing?.enabled===true)){
   let index=-1;for(let i=modalHistory.length-1;i>=0;i--)if(modalHistory[i].type==='all-offers'&&modalHistory[i].route?.id===id){index=i;break;}
   const previous=index>=0?modalHistory[index]:null;
   if(previous)modalHistory.length=index;
   else{
    const quoteSteps=expiredPackage?['anex-current','anex-additional','anex-quote','anex-application']:['andromeda-flights','andromeda-verified','provider-application'];
    for(let i=modalHistory.length-1;i>=0;i--)if(quoteSteps.includes(modalHistory[i].type)&&modalHistory[i].offer?.raw===selectedOffer.raw)modalHistory.splice(i,1);
   }
   restoringModal=true;
   try{if(previous)reopenUIRoute(previous.route);else openAllOffers(id,offerView?.id===id?{...offerView}:null);}finally{restoringModal=false;}
   if(previous)restoreModalStepFocus(previous);rememberUIRoute();
  }else{
   const returning=selectedOffer?.hotelId===id&&['offer','flights','selected-tour','andromeda-flights','andromeda-verified','provider-application','anex-current','anex-additional','anex-quote','anex-application'].includes(modalType);
   const previous=returning?previousOfferListStep(id):null;
   const recover=modalType==='anex-quote'&&b.classList.contains('anex-alternatives');
   const source=previous?.route||null;
   const route=recover&&b.dataset.scope==='other'
    ?{...source,withoutAnex:true,scroll:0,filtersOpen:false,open:[],limits:{}}:source;
   openAllOffers(id,route,recover);
   if(previous&&!recover){restoreModalStepFocus(previous);rememberUIRoute();}
  }
  break;
 }
 case 'retry-hotel-details':if(modalType==='hotel-details')renderHotelDetails();break;
 case 'retry-offer-list':if(modalType==='all-offers')renderOfferList(true);break;
 case 'offer-flights':case 'start-tour-flights':openOffer(b.dataset.key,null,true);break;
 case 'other-operator':{
  if(modalType!=='all-offers')break;
  const row=$$('#all-offers-list .grouped-offer').find(el=>el.dataset.offerKey===b.dataset.key);
  if(row){row.querySelector('[data-action="offer"]').focus({preventScroll:true});row.scrollIntoView({behavior:scrollBehavior(),block:'start'});}
  break;
 }
 case 'offer-group':{const key=b.dataset.value;offerView.open=offerView.open.includes(key)?offerView.open.filter(x=>x!==key):[...offerView.open,key];if(!renderOfferGroup(key))renderOfferList();byId('group-'+key)?.previousElementSibling?.focus({preventScroll:true});break}
 case 'group-more':{const key=b.dataset.value,body=$('#modal-body'),scroll=body.scrollTop,shown=offerView.limits[key]||4,previous=new Set($$('#all-offers-list .grouped-offer').map(row=>row.dataset.offerKey));offerView.limits[key]=shown+8;if(!renderMoreOfferGroup(key,shown,b))renderOfferList();body.scrollTop=scroll;const firstNew=$$('#all-offers-list .grouped-offer').find(row=>!previous.has(row.dataset.offerKey));firstNew?.querySelector('[data-action="offer"]')?.focus({preventScroll:true});firstNew?.scrollIntoView({behavior:scrollBehavior(),block:'nearest'});break;}
 case 'remove-offer-filter':if(offerRefinementFields.includes(b.dataset.field)&&offerView){offerView[b.dataset.field]='';renderRefinedOfferList();$('#offer-count').focus();}break;
 case 'offer-meal-choice':{
  if(modalType!=='all-offers'||!offerView||b.disabled)break;
  const value=b.dataset.meal;
  if(![...$('#offer-meal').options].some(o=>o.value===value))break;
  offerView.meal=value;renderRefinedOfferList();
  $('#offer-meal-choices [aria-pressed="true"]')?.focus({preventScroll:true});
  break;
 }
 case 'include-anex':
  if(modalType==='all-offers'&&offerView?.withoutAnex){
   delete offerView.withoutAnex;renderRefinedOfferList();$('#offer-count').focus({preventScroll:true});
  }
  break;
 case 'reset-offer-filters':delete offerView.withoutAnex;offerView.departure='';offerView.flight='';offerView.room='';offerView.meal='';renderRefinedOfferList();break;
 case 'hotel-flights':openHotelFlights(b.dataset.key);break;
 case 'defer-hotel-flight':deferHotelFlight(b.dataset.key);break;
 case 'contact-flights':openContactFlights(b.dataset.key);break;
 case 'select-hotel-offer':{
  const o=offerFromKey(b.dataset.key),id=Number($('.hotel-section-nav')?.dataset.hotelId);
  if(!o||o.hotelId!==id)break;
  if(o.onlineCheckUnavailable){openOffer(o.key);break;}
  if(hotelOfferDraft?.key!==o.key){cancelHotelOfferCheck();selectionGeneration++;}
  hotelOfferDraft={hotelId:id,key:o.key};
  const quoteWithRoomStatus=o.provider==='tourvisor';
  if(!quoteWithRoomStatus){syncHotelOfferSelection(id);rememberUIRoute();}
  continueHotelOffer(o.key,o,quoteWithRoomStatus);break;
 }
 case 'continue-hotel-offer':continueHotelOffer(hotelOfferDraft?.key||b.dataset.key);break;
case 'calendar-offer':
case 'offer':{const key=b.dataset.key,o=offerFromKey(key);if(b.dataset.cardEntry&&cardOpensRooms(o)){openHotelDetails(o.hotelId,{entryOfferKey:key});break;}const retained=!b.dataset.cardEntry&&o&&['fixture','recorded'].includes(o.provider)&&o.raw===selectedOffer?.raw&&selectedOffer?.key===key&&sameSelectedTourConditions(o,selectedOffer)&&searchKey(selectedOffer.search||{})===searchKey(state.search)&&(selectedOffer.quoteListingTotal||o.total)===o.total&&!selectedOffer.loading&&!selectedOffer.flightsLoading&&!selectedOffer.quoteError?selectedOffer:null;openOffer(key,retained);break;}case 'start-lead':openLeadWithQuote(b.dataset.key);break;case 'confirm-tour':confirmTour();break;case 'andromeda-application-preview':openAndromedaApplicationPreview(b.dataset.acceptPrice);break;case 'anex-application-preview':openAnexApplicationPreview();break;case 'messenger-open':messengerOpen(b.dataset.platform);break;case 'messenger-phone':messengerPhone(true);break;case 'messenger-other':messengerPhone(false);break;case 'messenger-check':messengerCheck();break;case 'apply-andromeda-flights':applyAndromedaFlightChoice();break;case 'anex-additional-prices':applyAnexAdditionalPrices();break;case 'anex-flights':loadAnexFlightInventory();break;case 'anex-package-quote':loadAnexPackageQuote();break;case 'anex-package-calculate':loadAnexPackageQuote(true);break;
 case 'edit-andromeda-flights':{const view=retainedProviderView(selectedOffer);if(view?.result?.repricing?.enabled===true&&!view.pending&&!view.sealed){view.editing=true;openAndromedaFlightChoice(selectedOffer,view.result);}break;}
 case 'edit-anex-flights':{const view=retainedProviderView(selectedOffer);if(view?.result?.repricing?.enabled===true&&!view.pending&&!view.sealed){view.editing=true;openAnexPackageQuote(selectedOffer,view.result);}break;}
 case 'gallery':openGallery(id,cardPhotoIndex(hotels.find(h=>h.id===id)));break;case 'gallery-next':case 'gallery-prev':stepGallery(action==='gallery-next'?1:-1);break;
 case 'gallery-index':gallery.index=+b.dataset.value;renderGallery();break;case 'gallery-retry':renderGallery(true);break;
 case 'favorite':toggleFavorite(id);break;case 'favorites':openFavorites();break;
 case 'only-favorites':state.onlyFavorites=true;closeModal();renderResults();$('#results').scrollIntoView({behavior:scrollBehavior()});break;
 case 'show-hotel':{const h=hotels.find(h=>h.id===id);state.search.country=h.country;draft=structuredClone(state.search);draftDestination=null;state.filters=defaultFilters();state.filters.hotelId=h.id;state.onlyFavorites=false;state.selectedDate=null;closeModal();syncFilters();updateURL();$('#results').scrollIntoView({behavior:scrollBehavior()});break}
 case 'operator-info':toast('Туроператор: '+b.dataset.operator);break;
 case 'about':showModal('about','О данных','',aboutDisclosureHTML());break;
 }
});
if(!homeFormOnly){
document.addEventListener('keydown',e=>{
 if(modalType==='gallery'&&['ArrowLeft','ArrowRight'].includes(e.key)&&stepGallery(e.key==='ArrowRight'?1:-1))e.preventDefault();
 if($('#filter-panel').classList.contains('open')){if(e.key==='Escape'){e.preventDefault();if($('#filter-panel').classList.contains('filter-detail-open')){setFilterSectionOpen($('.filter-operator-group'),false);rememberUIRoute();}else closeFilters()}if(e.key==='Tab'){const els=$$('#filter-panel button:not([disabled]),#filter-panel input,#filter-panel select').filter(el=>el.getClientRects().length),first=els[0],last=els.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}}
});
window.addEventListener('focus',refreshProviderQuoteExpiry);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshProviderQuoteExpiry();});
let touchStart=null;
$('#modal-body').addEventListener('touchstart',e=>{touchStart=null;if(modalType==='gallery'&&e.touches.length===1&&e.target.closest('.gallery-stage')&&!e.target.closest('button'))touchStart={x:e.touches[0].clientX,y:e.touches[0].clientY,id:gallery.id};},{passive:true});
$('#modal-body').addEventListener('touchcancel',()=>{touchStart=null;},{passive:true});
$('#modal-body').addEventListener('touchend',e=>{const start=touchStart;touchStart=null;if(modalType!=='gallery'||!start||start.id!==gallery.id||!e.changedTouches.length)return;const dx=e.changedTouches[0].clientX-start.x,dy=e.changedTouches[0].clientY-start.y;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.5)stepGallery(dx<0?1:-1);},{passive:true});
}
window.addEventListener('resize',()=>{
 if(!homeFormOnly){
  resultCalendarMobile=undefined;
  syncResultCalendarDisclosure();
 }
 if(innerWidth>1100&&!homeFormOnly&&!filterDraft&&(mobileFiltersNeedRefresh||!catalogReady&&!$('#filters').childElementCount)){
  renderFilters();mobileFiltersNeedRefresh=false;
 }
 if(!homeFormOnly&&innerWidth>1100&&$('#filter-panel').classList.contains('open'))closeFilters({apply:true,adapt:true});
 syncDestinationViewport();
 if(modalType!=='dates')return;
 if(calendarMobile!==(innerWidth<=760)){renderDateCalendar();syncCalendarViewport();revealCalendarMonth();loadCalendarPrices();}
 else syncCalendarViewport();
});

function refreshCalendarPrices(){
 if(typeof calendarPriceContext==='undefined'||calendarPriceContext!==dateContext)refreshCalendarPriceCache();
 else{calendarBasePrices=calendarPriceInventory(hotels,[],dateContext);applyCalendarPriceInventories();}
 renderCalendarPrices();
}
function renderCalendarPrices(){
 if(!omitCalendarPrices){
  $$('#date-calendar .calendar-month').forEach(month=>{
   const cells=[...month.querySelectorAll('.month-day:not([disabled])')],prices=cells.map(b=>calendarPrice(b.dataset.date)),min=minimumKnownPrice(prices);
   cells.forEach((b,i)=>{const price=prices[i];b.classList.toggle('is-cheap',price!==null&&price===min);b.querySelector('small').textContent=price===null?'—':shortAmount(price,true);b.setAttribute('aria-label',dateLong(b.dataset.date)+(price===null?', цена пока неизвестна':', от '+money(price)));});
  });
 }
 renderDateSelectionPrice();
}
function loadCalendarPrices(){
 if(omitCalendarPrices){$('.date-choice-tools').setAttribute('aria-busy','false');return;}
 calendarRequest?.abort();calendarObserver?.disconnect();calendarRequest=new AbortController();const controller=calendarRequest,ctx=dateContext,loads=new Map();calendarLoads=loads;
 calendarHotels=[];calendarObservations=[];if(calendarPriceContext!==ctx)prepareCalendarBasePrices(ctx);else{calendarMonthPrices=new Map();applyCalendarPriceInventories();}renderCalendarPrices();revealCalendarMonth(true,true);
 if(!catalogReady){$('.date-choice-tools').setAttribute('aria-busy',String(!catalogError));$('[data-calendar-load-status]').hidden=false;$('[data-calendar-load-status]').textContent=catalogError?'Не удалось загрузить цены.':'Загружаем направления…';revealCalendarMonth(true,true);return;}
 const legend=()=>{if(controller.signal.aborted||dateContext!==ctx||modalType!=='dates')return;const phases=[...loads.values()],node=$('.calendar-legend'),loading=phases.includes('loading');$('.date-choice-tools').setAttribute('aria-busy',String(loading));$('[data-calendar-load-status]').textContent=loading?'Открываем цены…':'Весь тур · тыс. ₽';node.hidden=!phases.includes('error');node.querySelector('span').textContent=phases.includes('error')?'Не все цены загрузились.':'';renderDateSelectionPrice();revealCalendarMonth(true,true);if(!loading)calendarOpeningAnchor=null;};
 const read=async month=>{
  if(loads.has(month)||controller.signal.aborted)return;loads.set(month,'loading');legend();
  const from=month<startDay?startDay:month,next=dateObj(month);next.setUTCMonth(next.getUTCMonth()+1);next.setUTCDate(0);const to=iso(next)>endDay?endDay:iso(next);
  const show=snapshot=>{if(controller.signal.aborted||dateContext!==ctx||modalType!=='dates')return;calendarMonthPrices.set(month,calendarPriceInventory(snapshot.hotels,snapshot.observations,ctx));applyCalendarPriceInventories();renderCalendarPrices();revealCalendarMonth(true,true);};
  try{const snapshot=await data.calendarPrices(ctx.search,from,to,controller.signal,ctx.filters,show);if(controller.signal.aborted||dateContext!==ctx||modalType!=='dates')return;show(snapshot);loads.set(month,snapshot.partial?'error':'complete');legend();}
  catch(error){if(error.name!=='AbortError'){loads.set(month,'error');legend();}}
 };
 // Desktop displays two months; mobile reads each month as it comes into view.
 if(innerWidth>760)$$('#date-calendar .calendar-month').forEach(m=>read(m.dataset.month));
 else{calendarObserver=new IntersectionObserver(entries=>entries.filter(e=>e.isIntersecting).forEach(e=>read(e.target.dataset.month)),{root:$('#modal-body'),rootMargin:'120px 0px'});$$('#date-calendar .calendar-month').forEach(m=>calendarObserver.observe(m));}
}

function applyCatalog(c){
 if(!c)return;Object.keys(countryNames).forEach(k=>delete countryNames[k]);c.countries.forEach(x=>countryNames[String(x.id)]=data.text(x));
 resortLoads.clear();
 $('#origin').innerHTML=c.departures.map(x=>`<option value="${esc(data.text(x))}">${esc(data.text(x))}</option>`).join('');
 if(data.live){Object.keys(mealNames).forEach(key=>delete mealNames[key]);data.catalog.mealPlans.filter(plan=>plan.nativeIds?.length).forEach(plan=>{mealNames[plan.nameRu]=plan.id;});}
 else data.catalog.meals.forEach(x=>{const label=data.meal(x);if(label)mealNames[label]=label;});
 draft.origin=c.origin;if(!countryNames[draft.country])draft.country=String(c.countries.find(x=>data.text(x)==='Турция')?.id||c.countries[0].id);
 draftDestination=null;
}
async function loadCountries(origin){
 const explicitDestination=homeFormOnly?draftDestination:null;
 const previousDestination=homeFormOnly?currentDraftDestination():null;
 const run=++catalogLoadGeneration;catalogReady=false;catalogError='';catalogDeparture=origin;updateSearchUI();
 if(modalType==='destination')renderDestination();
 try{
  const c=await data.countries(origin);if(!c||run!==catalogLoadGeneration||draft.origin!==origin)return;
  applyCatalog(c);
  const sameCountry=previousDestination&&previousDestination.country===draft.country;
  const carryResorts=sameCountry&&previousDestination.resorts.length>0;
  if(explicitDestination||carryResorts){
   draftDestination=sameCountry?previousDestination:{country:draft.country,resorts:[],hotelId:0,hotelIds:[]};
  }
  if(!homeFormOnly||!data.live||carryResorts){updateSearchUI();await loadResorts(draft.country);}
  if(run!==catalogLoadGeneration||draft.origin!==origin)return;
  if(carryResorts){
   const regions=data.catalog.regions[draft.country];
   if(!Array.isArray(regions))throw new Error('Не удалось проверить выбранные курорты.');
   const available=new Set(regions.map(region=>region.name));
   const resorts=previousDestination.resorts.filter(name=>available.has(name));
   draftDestination={...previousDestination,resorts};
  }
  catalogReady=true;catalogDeparture='';updateSearchUI();if(homeFormOnly)updateURL();
  if(modalType==='destination'){
   destinationChoice=structuredClone(currentDraftDestination());
   if(!resortLoads.has(destinationChoice.country))loadResorts(destinationChoice.country);
   lookupDestination();
  }
  if(modalType==='dates'){dateContext=createDateContext(dateContext.source);renderCalendarScope();loadCalendarPrices();}
 }catch(error){
  if(run!==catalogLoadGeneration||draft.origin!==origin)return;
  catalogError='Не удалось загрузить направления для города «'+origin+'». Выберите другой город или повторите загрузку.';updateSearchUI();
  if(modalType==='destination')renderDestination();
  if(modalType==='dates')loadCalendarPrices();
 }
}
async function restoreSavedHotels(){
 const favorites=validIds(getStored('anytour.prototype.v18.favorites.v1',[])),ids=favorites;if(!ids.length)return;const rows=await data.savedHotels(ids,state.search);if(state.hasSearched)return;hotels=rows;state.favorites=favorites.filter(id=>rows.some(h=>h.id===id));updateNav();
}
async function restoreURLHotel(){
 const place=currentDraftDestination(),ids=destinationIds(place),country=place.country;
 if(!ids.length||hotelRestorePending)return;
 const origin=draft.origin,generation=catalogLoadGeneration,key=JSON.stringify(ids);
 const current=()=>{
  const currentPlace=currentDraftDestination();
  const sameSelection=currentPlace.country===country&&JSON.stringify(destinationIds(currentPlace))===key;
  return sameSelection&&(homeFormOnly||generation===catalogLoadGeneration&&draft.origin===origin);
 };
 hotelRestorePending=true;updateSearchUI();renderResults();
 try{await Promise.all(ids.filter(id=>!destinationHotel(id)?.legacyIds.length).map(async id=>{
  try{const h=await data.restoreHotel(id,country);if(current()&&h.id===id&&String(h.country)===String(country)&&h.legacyIds?.length)destinationHotels.set(id,h);}
  catch{/* Keep every unresolved selected ID for explicit retry or reselection. */}
 }));}
 finally{hotelRestorePending=false;updateSearchUI();renderResults();if(modalType==='destination')renderDestination();}
}
async function bootRealData(){
 const publicBootstrap=window.AnyTourPublicBootstrapV1;
 const retryFocused=document.activeElement?.matches('[data-action="retry-catalog"]'),errorNode=$('#catalog-error');
 if(!urlStateHydrated&&catalogError&&errorNode)errorNode.dataset.catalogRetry='pending';
 catalogReady=false;$('.search-submit').disabled=true;catalogError='';publicUrlFailure=null;$$('[data-action="retry-catalog"]').forEach(button=>button.disabled=true);updateSearchUI();if(modalType==='destination')renderDestination();
 if(retryFocused&&!errorNode?.hidden)restoreFocus(null,errorNode);
 const run=++catalogLoadGeneration,params=new URLSearchParams(location.search);
 try{
  const prepared=publicBootstrap?.selected?await publicBootstrap.prepare(data,{query:location.search,origin:draft.origin,startDay,endDay}):null;
  const catalog=publicBootstrap?.selected?prepared?.catalog:await data.init(params.get('origin')||draft.origin);
  if(!catalog||run!==catalogLoadGeneration)return;
  const fresh=emptyInitialForm&&prepared?.namespace==='empty'&&!prepared.query&&!prepared.autoSearch&&!savedTourReturn;
  applyCatalog(catalog);state.search=structuredClone(draft);
  // Never reapply blank URL defaults over a draft edited while the catalogue loaded.
  if(!fresh)restoreURL(false,prepared?prepared.query:location.search);
  urlStateHydrated=true;
  if(prepared?.rewrite)history.replaceState(history.state,'',location.pathname+(prepared.query?'?'+prepared.query:'')+location.hash);
  // A whole-country search binds only the country ID. Restored resorts need their native IDs before search.
  if(!data.live||state.filters.resorts.length){updateSearchUI();await loadResorts(state.search.country);}
  if(run!==catalogLoadGeneration)return;
  // Rendering can serialize a real early edit into the URL. Check the
  // original route first and keep unedited reloads on the single-read path.
  const pristine=fresh&&!location.search&&!location.hash&&!history.state;
  const early=publicBootstrap?.takeRun?.();
  if(!homeFormOnly&&early){
   if(!pristine){searchLifecycle.invalidate();data.stop();}
   else{
    draft=structuredClone(early.search);state.search=structuredClone(draft);
    state.filters.stars=early.stars;state.hasSearched=true;
    searchResponse=early.response;
    if(early.latest){
     mergeSearchResults(early.latest);applyInventoryStatus(searchResponse,early.latest);
    }
    catalogReady=true;rememberDestination();collapseSearch(true);renderResults({deferFilterPanel:innerWidth<=1100&&!filterDraft&&!modalType&&!inlineSearchPicker});updateSearchUI();updateFixtureDescription();
    focusSubmittedResults();
    return;
   }
  }
  const keepEmptyURL=pristine&&!filterCount()&&!state.selectedDate&&searchKey(draft)===searchKey(data.initialSearch);
  catalogReady=true;
  // A handoff without a hotel needs no further network restoration. Let
  // the lifecycle paint its loading state instead of a transient empty page.
  const immediateSearch=!homeFormOnly&&data.live&&prepared?.autoSearch&&!state.hasSearched&&!savedTourReturn
   &&!searchEditSession&&!filterDraft&&!modalType&&!inlineSearchPicker&&!destinationIds(currentDraftDestination()).length;
  if(!immediateSearch){updateSearchUI();renderResults({keepEmptyURL});}
  if(modalType==='destination'){
   if(!countryNames[destinationChoice.country])destinationChoice=structuredClone(currentDraftDestination());
   if(!resortLoads.has(destinationChoice.country))loadResorts(destinationChoice.country);
   lookupDestination();
  }
  if(modalType==='dates'){dateContext=createDateContext(dateContext?.source==='results'?'results':'form');renderCalendarScope();loadCalendarPrices();}
  // No saved hotel, URL search or result filters to restore on this path.
  if(fresh){
   updateFixtureDescription();
   if(pristine&&!modalType&&!document.hidden){
    if(prepared.picker==='departure')openDeparture();
    if(prepared.picker==='destination')openDestination();
    if(prepared.picker==='dates')openDates();
    if(prepared.picker==='nights')openNights();
    if(prepared.picker==='guests')openGuests();
    if(prepared.picker==='meals')openMeals();
    if(prepared.picker==='budget')openBudget();
   }
   return;
  }
  await restoreURLHotel();
  if(!data.live&&!homeFormOnly)await restoreSavedHotels();
  if(run!==catalogLoadGeneration)return;
  updateFixtureDescription();
  if(homeFormOnly){state.hasSearched=false;renderResults();updateSearchUI();return;}
  if(savedTourReturn){showSavedTourReturn();return;}
  if(state.hasSearched)return;
  if(data.live||data.scenario==='journey'){
   const requestedSearch=prepared?prepared.autoSearch:new URLSearchParams(location.search).get('searched')==='1';
   // prepareSearchRun resets the calendar. Let the lifecycle render the
   // requested search once, after that reset, including failures.
   state.hasSearched=requestedSearch;
   if(!requestedSearch)renderResults();
   if(!immediateSearch)updateSearchUI();
   if(requestedSearch)runSearch();
  }else{state.hasSearched=true;runSearch();}
 }
 catch(error){if(run!==catalogLoadGeneration)return;publicUrlFailure=error.publicSearchURL===true?error:null;catalogError=error.message;updateSearchUI();$('#cards').innerHTML=emptyInitialForm&&!publicUrlFailure?'':publicUrlFailure?`<div class="empty"><h3>Не удалось открыть условия ссылки</h3><p>${publicUrlFailureHTML()}</p></div>`:`<div class="empty"><h3>Не удалось загрузить направления</h3><p>${esc(error.message)}</p><button class="primary" data-action="retry-catalog">Повторить</button></div>`;if(modalType==='destination')renderDestination();}
}
document.addEventListener('click',event=>{
 const b=event.target.closest('[data-action]');if(!b||b.disabled)return;
 if(b.dataset.action==='retry-catalog'&&catalogError)bootRealData();
 if(homeFormOnly)return;
 if(b.dataset.action==='refresh-hotel')refreshHotel(Number(b.dataset.id),false,{continueSoleFlight:true});
 if(b.dataset.action==='retry-flights')loadRealFlights(selectionGeneration,{chooseFlight:true});
});
function setHotelProfilePhotoState(image,state){
 const tile=image.parentElement;
 if(!tile?.classList.contains('hotel-profile-photo')||tile.dataset.photoState===state)return;
 tile.dataset.photoState=state;
 const failure=' · Фото не загрузилось';
 const label=tile.getAttribute('aria-label');
 tile.setAttribute('aria-label',state==='failed'?label+failure:label.replace(/ · Фото не загрузилось$/,''));
 tile.querySelector('.hotel-profile-photo-status span').textContent=state==='failed'?'Фото не загрузилось':'Загружаем фото';
}
if(!homeFormOnly)document.addEventListener('load',event=>{const img=event.target;if(img.tagName!=='IMG'||!img.isConnected||img.naturalWidth<=0)return;setHotelProfilePhotoState(img,'ready');if(img.classList.contains('hotel-image'))updateCardPhotoState(img,()=>showCardPhoto(img));if(img.parentElement?.classList.contains('tour-hero')&&img.hidden){const fallback=img.nextElementSibling;if(fallback?.classList.contains('tour-photo-missing')){img.hidden=false;fallback.hidden=true;}}if(img.parentElement?.classList.contains('card-thumb'))setCardThumbState(img,false);},true);
document.addEventListener('error',event=>{
 const img=event.target;
 if(img.tagName!=='IMG'||!img.isConnected)return;
 if(img.hasAttribute('srcset')&&(img.srcset.startsWith('/hotel-media-v1/')||img.srcset.startsWith('/visual-search/hotel-'))){
  if(img.srcset.startsWith('/visual-search/hotel-'))data.catalog.suggestionSets?.delete(img.dataset.original||img.src);
  // Try the original once before normal cover recovery or a missing-photo label.
  const restore=()=>img.removeAttribute('srcset');
  // Picker images can fail before the lazy result module has mounted.
  if(homeFormOnly||!img.closest('#cards'))restore();else updateCardPhotoState(img,restore,img.srcset);
  event.stopPropagation();return;
 }
 if(img.classList.contains('destination-hotel-image')){img.hidden=true;return;}
 if(homeFormOnly)return;
 const parent=img.parentElement;
 if(parent?.classList.contains('operator-logo')&&parent.dataset.operator){
  parent.classList.add('operator-text');
  img.replaceWith(parent.dataset.operator);
  return;
 }
 setHotelProfilePhotoState(img,'failed');
 if(parent?.classList.contains('tour-hero')){
  const fallback=img.nextElementSibling;
  if(fallback?.classList.contains('tour-photo-missing')){img.hidden=true;fallback.hidden=false;}
  return;
 }
 if(img.classList.contains('hotel-image'))updateCardPhotoState(img,()=>failCardPhoto(img));
 if(parent?.classList.contains('card-thumb'))setCardThumbState(img,true);
},true);

async function switchFixture(value){
 if(window.AnyTourPublicBootstrapV1?.selected)return;
 if(data.live||value==='live'||value==='journey'||data.scenario==='journey'){clearSearchTimers();location.assign(location.pathname.replace(/index\.html$/,'')+(value==='live'?'':'?scenario='+encodeURIComponent(value)));return;}
 searchEditSession=null;urlPartyIssues=[];
 clearSearchTimers();closeModal();window.AnyTourPrototypeLead.reset();await data.setScenario(value);hotels=[];destinationHotels.clear();state.search=structuredClone(data.initialSearch);draft=structuredClone(state.search);state.filters=defaultFilters();state.selectedDate=null;state.favorites=[];state.onlyFavorites=false;state.hasSearched=false;draftDestination=null;
 for(const key of Object.keys(mealNames))delete mealNames[key];operators.splice(0);applyCatalog(await data.init());catalogReady=true;updateFixtureDescription();updateSearchUI();state.hasSearched=true;runSearch();
}
window.addEventListener('anytour:data-status',()=>updateFixtureDescription());
const fixtureScenario=homeFormOnly?null:$('#fixture-scenario');
if(fixtureScenario){fixtureScenario.value=data.scenario;fixtureScenario.addEventListener('change',event=>switchFixture(event.target.value).catch(error=>{catalogReady=false;toast(error.message);updateFixtureDescription(error.message);}));}
if(!homeFormOnly)document.addEventListener('click',event=>{if(event.target.closest('[data-action="more-cards"]')){const next=renderMoreResultCards();$('#cards').children[next]?.querySelector('button')?.focus({preventScroll:true});}});

const initialUIRoute=history.state?.[uiHistoryKey];
savedTourReturn=homeFormOnly?null:readMessengerReturn(initialUIRoute)||readAnexApplicationReload(initialUIRoute);
const earlyStars=window.AnyTourSearch3StartV1?.finish?.();
if(emptyInitialForm&&!savedTourReturn&&earlyStars?.length)state.filters.stars=earlyStars;
initInlineSearchPickers();
hydrate();if(!window.AnyTourPublicBootstrapV1?.selected)restoreURL(true);
if(!emptyInitialForm)renderResults({deferFilterPanel:!homeFormOnly&&innerWidth<=1100});
bootRealData();
if(initialUIRoute&&!savedTourReturn)addEventListener('pageshow',()=>restoreHistoryView(initialUIRoute),{once:true});
if(homeFormOnly)addEventListener('pageshow',event=>{
 // The clean landing form already rendered its draft during boot. Return
 // navigation still needs to release the pending handoff and restore the UI.
 if(emptyInitialForm&&!event.persisted&&!homeNavigationPending&&!state.hasSearched)return;
 if(event.persisted||!window.AnyTourPublicBootstrapV1?.navigating)homeNavigationPending=false;
 state.hasSearched=false;updateSearchUI();
});
// The trip bar follows this document's viewport, including in the responsive preview.
function updateCompactSearch(measure=false){
 const bar=$('#compact-search'),rootStyle=document.documentElement.style;
 if(homeFormOnly){bar.hidden=true;rootStyle.removeProperty('--compact-search-clearance');return;}
 // Boot and catalogue hydration can rewrite the same empty form before
 // paint. Measure its hidden bar once in the existing scroll/resize frame.
 if(!measure&&emptyInitialForm&&!state.hasSearched&&bar.hidden&&!location.search&&!location.hash&&!history.state){
  scheduleCompactSearch();return;
 }
 const mobileResults=innerWidth<=760&&state.hasSearched&&$('#search-form').hidden&&!searchEditSession;
 document.body.classList.toggle('mobile-results',mobileResults);
 bar.hidden=!mobileResults&&$('#search').getBoundingClientRect().bottom>88;
 // Keep the bottom shortcuts available once the inline filters scroll behind the sticky route.
 const filters=mobileResults&&$('.drawer-trigger')?.getBoundingClientRect();
 const inlineVisible=filters&&filters.top>=bar.getBoundingClientRect().bottom&&filters.bottom<=innerHeight;
 document.body.classList.toggle('mobile-bottom-suspended',Boolean(inlineVisible));
 if(bar.hidden)rootStyle.removeProperty('--compact-search-clearance');
 else rootStyle.setProperty('--compact-search-clearance',(bar.offsetHeight+8)+'px');
}
function scheduleCompactSearch(){
 if(!compactSearchFrame)compactSearchFrame=requestAnimationFrame(()=>{compactSearchFrame=0;updateCompactSearch(true);});
}
if(!homeFormOnly){
addEventListener('scroll',scheduleCompactSearch,{passive:true});
addEventListener('resize',scheduleCompactSearch);
new IntersectionObserver(scheduleCompactSearch,{threshold:0}).observe($('#search'));
}
updateCompactSearch();
})();
