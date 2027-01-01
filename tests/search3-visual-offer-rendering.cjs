// Site100 presentation composition replaces the earlier tour layout. Selected-offer objects and policy collaborators are unchanged; only inert unavailable markup is computed before frame assembly. The 8194 action-policy, terminal/error/stale recovery and mutation cases remain.
// Actual offer rendering and action policy, with surrounding formatting/data
// collaborators intercepted. No quote, supplier transport or lead submission.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const source=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8');
function offerOwner(source){const start=source.indexOf('function offerSelectionHint('),end=source.indexOf('function openFlightPicker(',start);assert(start>=0&&end>start);return source.slice(start,end);}
function contactLabels(source){
 const start=source.indexOf('function messengerContactOnly('),end=source.indexOf('function messengerReviewFixture(',start);
 return start>=0&&end>start?source.slice(start,end):'';
}
function owner(source){const start=source.indexOf('function terminalOfferQuote('),end=source.indexOf('function offerQuoteFailure(',start);assert(start>=0&&end>start);return (source.match(/^const unknownInfantCharge=.*$/m)?.[0]||'')+'\n'+source.slice(source.indexOf('function previewSet('),source.indexOf('const photoUrl='))+source.slice(start,end)+contactLabels(source)+offerOwner(source);}
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const moneyFormat=new Intl.NumberFormat('ru-RU',{minimumFractionDigits:1});
{
 const status=source.slice(source.indexOf('function selectedPriceStatus('),source.indexOf('function fuelDisclosureHTML('));
 const footer=source.slice(source.indexOf('function offerDetailFooterHTML('),source.indexOf('function tourHeroHTML('));
 const scope=vm.createContext({money:value=>value+' ₽'});
 vm.runInContext(source.match(/^const unknownInfantCharge=.*$/m)[0]+'\n'+status+footer,scope);
 const listing={provider:'anex',adults:2,ages:[1],total:121000,raw:{infantCharge:{status:'unknown'}}};
 const preview=scope.offerDetailFooterHTML(listing,'',scope.selectedPriceStatus(listing));
 const group={...listing,raw:{...listing.raw,anexKind:'group_minimum'}};
 assert.match(scope.offerDetailFooterHTML(group,'',scope.selectedPriceStatus(group)),/Цена из поиска<\/span><strong>от 121000 ₽/);
 assert.equal(scope.listingPriceText({...group,provider:'tourvisor'}),'121000 ₽');
 assert.equal(scope.listingPriceText({...group,raw:{anexKind:'concrete'}}),'121000 ₽');
 assert.match(preview,/Цена из поиска<\/span><strong>121000 ₽/);
 assert.match(preview,/Доплата за младенца уточняется/);assert.doesNotMatch(preview,/за всех/i);
 const verified=scope.offerDetailFooterHTML({total:157594},'','Подтверждённая цена');
 assert.match(verified,/За всех туристов<\/span><strong>157594 ₽/);assert.doesNotMatch(verified,/младенца/);
}
function observe(source,s){
 const calls=[],dom=new Map();const o={key:'offer<&"',provider:s.provider,hotelId:7,total:133500.5,operator:'Operator<&',room:'Room<&',ages:[0,17],day:'2026-10-14',returnDay:'2026-10-21',nights:7,
  loading:!!(s.flags&1),flightsLoading:!!(s.flags&2),quoteError:s.flags&4?'Ошибка<&':'',pricePending:!!(s.flags&8),
  tour:s.flags&16?{price:133500.5}:null,variants:s.flags&32?[{id:'pair'}]:[],flightChoiceId:s.flags&32?'0':'',
  quoteErrorTerminal:!!(s.flags&64),quoteErrorCode:s.flags&128?'offer_expired':'',flightsError:s.flags&256?'flight error':'',raw:{anexKind:s.group?'group_minimum':'concrete',...(s.session?{anexSessionCurrent:true}:{})}};
 if(s.viewOnly)o.onlineCheckUnavailable=true;
 const hotel={id:7,name:'Hotel<&"',resort:'Resort<&',country:'4',photos:s.noPhoto?[]:['photo<&']};
 const call=(name,fn)=>(...args)=>{calls.push([name,...args.map(x=>x===o?'OFFER':x===hotel?'HOTEL':x)]);return fn?fn(...args):'['+name+']';};
 const node=key=>{if(!dom.has(key))dom.set(key,{innerHTML:'initial',hidden:true,dataset:{},classList:{add:name=>calls.push(['classAdd',key,name])}});return dom.get(key);};
 const ctx={modalHistory:s.back?[{type:'all-offers'}]:[],hotelOffers:()=>s.other?[o,{key:'other'}]:[o],Math,Number,String,Array,JSON,selectedOffer:s.noOffer?null:o,countryNames:{'4':'Турция<&'},$:node,esc,
  data:{live:s.live,amount:call('amount',v=>Number(v)||null)},
  selectedTourHotel:call('selectedTourHotel',()=>s.noHotel?null:hotel),needsRefresh:call('needsRefresh',()=>s.unavailable),
  retainedProviderView:()=>null,rememberProviderView:call('rememberProviderView',()=>undefined),
  showModal:call('showModal',()=>undefined),flightPairFor:call('flightPairFor',x=>x.flightChoiceId?{id:'pair'}:null),
  money:call('money',v=>moneyFormat.format(Number(v))+' ₽'),
  guestsText:call('guestsText',()=> '2 взрослых · 2 ребёнка'),nightsText:call('nightsText',n=>n+' ночей'),
  photoUrl:call('photoUrl',h=>h.photos[0]),icon:call('icon',n=>'<i>'+n+'</i>'),
  window:{V2_CONFIG:s.publicMode?{search3ContactMode:'messenger-only'}:{},AnyTourPrototypeLead:{unavailableMarkup:call('unavailableMarkup',()=>'<offline-unavailable>')}}
 };
 for(const name of ['selectionStepsHTML','quotePriceChangeHTML','hotelStarsHTML','refreshOfferNotice','priceNote','chosenStayHTML','flightSummaryHTML','fuelDisclosureHTML','selectedPriceStatus','refreshOfferActionLabel'])ctx[name]=call(name);
 vm.createContext(ctx);(typeof source==='string'?new vm.Script(owner(source)):source).runInContext(ctx);ctx.renderRealOffer();
 return JSON.parse(JSON.stringify({calls,dom:[...dom].map(([key,n])=>[key,{html:n.innerHTML,hidden:n.hidden}]),selectedOffer:ctx.selectedOffer}));
}
const scenarios=[];
for(const provider of ['tourvisor','andromeda','anex','fixture'])for(const live of [false,true])for(const unavailable of [false,true])for(let flags=0;flags<512;flags++)scenarios.push({provider,live,unavailable,flags,noPhoto:!!(flags&16),group:!!(flags&32)});
scenarios.push({provider:'tourvisor',live:true,flags:0,noOffer:true},{provider:'tourvisor',live:true,flags:0,noHotel:true});
// Compile each source/mutation once; every scenario still receives a fresh VM
// context and executes the complete owner with the same observed collaborators.
function records(source){const script=new vm.Script(owner(source));return scenarios.map(s=>observe(script,s));}
// Remove only the approved hidden photo-error status and its one icon call
// before checking the original complete-frame pin. Keep every policy result,
// selected-offer value, footer and other collaborator invocation observable.
const photoFailureHTML='<div class="tour-photo-missing" role="status" aria-label="Фото не загрузилось" hidden><i>image</i><span>Сбой загрузки</span></div>';
function approvedFrame(rows,allowAbsent=false){return rows.map((record,index)=>{
 const s=scenarios[index],frame=record.calls.find(c=>c[0]==='showModal');
 if(s.noOffer||s.noHotel){assert(!frame);return record;}
 assert(frame,'complete tour frame remains observable');
 const count=frame[4].split(photoFailureHTML).length-1;
 if(s.noPhoto){assert.equal(count,0,'genuine missing photo keeps its original presentation');return record;}
 if(allowAbsent&&count===0)return record;
 assert.equal(count,1,'real photo has exactly the approved hidden recovery status');
 const expected={...record,calls:record.calls.map(c=>[...c])},photo=expected.calls.findIndex(c=>c[0]==='photoUrl');
 assert(photo>=0,'canonical photo lookup is retained');
 assert.deepEqual(expected.calls[photo+1],['icon','image'],'only the recovery status icon is added');
 expected.calls.splice(photo+1,1);
 expected.calls.find(c=>c[0]==='showModal')[4]=frame[4].replace(photoFailureHTML,'');
 return expected;
});}
const actual=records(source),digest=crypto.createHash('sha256').update(JSON.stringify(actual)).digest('hex'),i=process.argv.indexOf('--compare');
const flightGuard="${unavailable||terminalQuoteError?'':flightSummaryHTML(o)}";
assert(source.includes(flightGuard),'terminal flight presentation guard');
const baseline=records(source.replace(flightGuard,'${flightSummaryHTML(o)}'));
const historicalOwner="function offerSelectionHint(o,terminalQuoteError){\n if(o.loading)return 'Получаем цену и условия тура…';\n if(o.flightsLoading)return 'Загружаем варианты перелёта…';\n if(terminalQuoteError)return 'Выберите другой тур в результатах.';\n if(o.quoteError)return 'Повторите проверку предложения, чтобы продолжить.';\n if(o.pricePending)return 'Цена этого рейса не подтверждена. Можно выбрать другой или оставить рейс менеджеру.';\n if(o.flightsError)return 'Рейсы не загрузились — заявку можно оставить без них.';\n if(!o.tour)return 'Перед заявкой получим условия предложения. Рейс можно оставить менеджеру.';\n if(!o.variants?.length)return 'Рейсы не указаны — их уточнит менеджер.';\n return '';\n}\nfunction offerPrimaryActionHTML(o,h,unavailable,terminalQuoteError){\n if(terminalQuoteError)return o.quoteErrorTerminal\n  ?`<button class=\"primary\" data-action=\"all-offers\" data-id=\"${h.id}\">Выбрать другой тур</button>`\n  :'<button class=\"primary\" data-action=\"close-modal\">К результатам</button>';\n if(unavailable){\n  if(!data.live)return '<button class=\"primary\" data-action=\"close-modal\">К результатам</button>';\n  if(o.provider==='anex'&&o.raw?.anexKind==='concrete'&&o.raw?.anexSessionCurrent===true&&!o.quoteError)return `<button class=\"primary\" data-action=\"select-anex-tour\" ${o.loading?'disabled':''}>${o.loading?'Уточняем цену тура…':'Выбрать перелёт и уточнить цену'}</button>`;\n  const label=o.loading?'Проверяем предложение…':o.quoteError?'Повторить проверку':o.raw?.anexKind==='group_minimum'?'Показать конкретные туры':refreshOfferActionLabel(o);\n  return `<button class=\"primary\" data-action=\"refresh-hotel\" data-id=\"${h.id}\" ${o.loading?'disabled':''}>${label}</button>`;\n }\n if(o.quoteError)return `<button class=\"primary\" data-action=\"start-lead\" data-key=\"${esc(o.key)}\">Повторить проверку</button>`;\n if(o.loading)return '<button class=\"primary\" disabled>Проверяем предложение…</button>';\n if(o.flightsLoading)return '<button class=\"primary\" disabled>Загружаем рейсы…</button>';\n if(o.tour)return `<button class=\"primary\" data-action=\"confirm-tour\">${flightPairFor(o)&&!o.pricePending?'К заявке':'Оставить заявку · рейс уточнит менеджер'} ${icon('arrow')}</button>`;\n return `<button class=\"primary\" data-action=\"start-lead\" data-key=\"${esc(o.key)}\">К заявке ${icon('arrow')}</button>`;\n}\nfunction offerDetailBodyHTML(o,h,unavailable,terminalQuoteError,selectionHint){\n const withoutFlights=unavailable&&!terminalQuoteError&&o.provider==='anex'&&o.raw?.anexKind==='concrete'&&o.raw?.anexSessionCurrent===true?`<button class=\"text-button\" data-action=\"refresh-hotel\" data-id=\"${h.id}\" ${o.loading?'disabled':''}>Уточнить цену без выбора рейсов</button>`:'';\n const feedback=`${unavailable&&!terminalQuoteError?(data.live?`<p class=\"saved-tour-notice\">${esc(refreshOfferNotice(o))}</p>`:window.AnyTourPrototypeLead.unavailableMarkup(o)):''}${withoutFlights}${o.quoteError?`<p class=\"error-text\" role=\"alert\">${esc(o.quoteError)}</p>`:''}${o.pricePending?'<p class=\"error-text\" role=\"status\">Цена выбранного перелёта пока не подтверждена. Можно выбрать другой вариант или оставить рейс менеджеру.</p>':''}`;\n return `\n ${selectionStepsHTML(!o.tour||o.loading||o.quoteError?0:1)}${quotePriceChangeHTML(o)}${tourHeroHTML(h)}\n\n\n <div class=\"tour-layout\"><div class=\"tour-main-details\">${chosenStayHTML(o,true)}${feedback}${unavailable||terminalQuoteError?'':flightSummaryHTML(o)}</div>\n <aside class=\"tour-price-details\" aria-label=\"Состав и стоимость тура\"><div class=\"price-breakdown\"><h3>Цена и условия</h3><p class=\"price-party\">За ${guestsText(o)} · ${nightsText(o.nights)}</p><div class=\"price-line total\"><span>${o.quoteError?'Цена из выдачи':flightPairFor(o)?'С выбранным перелётом':'Цена предложения'}</span><strong id=\"detail-total\">${o.pricePending?'Уточняется':money(o.total)}</strong></div>${!unavailable?`<p class=\"price-assurance\">${icon('info')} ${o.quoteError?'Эта сумма не подтверждена после проверки.':o.provider==='fixture'?priceNote(o):o.loading?'Получаем цену предложения…':unavailable?priceNote(o):'Условия цены и наличие подтверждаются перед оформлением'}</p>`:''}${!unavailable&&selectionHint?`<p class=\"tour-selection-hint\" role=\"status\">${selectionHint}</p>`:''}${fuelDisclosureHTML(o)}</div></aside></div>`;\n}\nfunction offerDetailFooterHTML(o,footerAction,footerStatus){\n return `<div class=\"footer-total\"><span>${o.quoteError?'Цена из выдачи за всех':'За всех туристов'}</span><strong>${o.pricePending?'Цена уточняется':money(o.total)}</strong><small class=\"footer-price-status\">${footerStatus}</small></div>${footerAction}`;\n}\nfunction tourHeroHTML(h){return `<div class=\"tour-hero\">${h.photos?.length?`<img src=\"${esc(photoUrl(h))}\" alt=\"Фото ${esc(h.name)}\"><div class=\"tour-photo-missing\" role=\"status\" aria-label=\"Фото не загрузилось\" hidden>${icon('image')}<span>Сбой загрузки</span></div>`:`<div class=\"tour-photo-missing\">${icon('image')}<span>Нет фото</span></div>`}<div>${hotelStarsHTML(h)}<h3>${esc(h.name)}</h3><p>${esc(h.resort)}, ${esc(countryNames[h.country]||'')}</p></div></div>`;}\nfunction providerTourBodyHTML(o,h,flights,price,status){\n const changed=price===null?'':quotePriceChangeHTML({...o,quoteListingTotal:o.total,total:price,loading:false,quoteError:'',pricePending:false});\n return `${selectionStepsHTML(1)}${tourHeroHTML(h)}${changed}<div class=\"tour-layout\"><div class=\"tour-main-details\">${chosenStayHTML(o)}<section class=\"tour-section flight-summary\"><h3>${icon('plane')} Перелёт</h3>${flights}</section></div><aside class=\"tour-price-details\"><div class=\"price-breakdown\"><h3>Цена тура</h3><p class=\"price-party\">За ${guestsText(o)} · ${nightsText(o.nights)}</p><div class=\"price-line total\"><span>${esc(status)}</span><strong>${price===null?'Цена уточняется':money(price)}</strong></div><p class=\"price-assurance\">${price===null?'Полную стоимость получим для выбранного перелёта.':'Подтверждённая стоимость этого тура.'}</p></div></aside></div>`;\n}\nfunction providerApplicationBodyHTML(receipt,flights,hotelId){\n return `${selectionStepsHTML(2,{flightDeferred:!receipt.flights.length})}<div class=\"application-layout\"><div class=\"application-review\"><section class=\"application-choice\" aria-label=\"Выбранный тур\"><h3>${esc(receipt.hotel)}</h3><section class=\"chosen-stay\"><p class=\"chosen-trip\"><strong>${rangeText(receipt.day,addDays(receipt.day,receipt.nights))} · ${nightsText(receipt.nights)}</strong><span>${guestsText(receipt)}${receipt.ages.length?' · '+esc(childAgesLabel(receipt.ages,true)):''}</span></p><dl class=\"saved-stay-summary\"><div><dt>Номер</dt><dd>${esc(receipt.room)}</dd></div><div><dt>Питание</dt><dd>${esc(receipt.meal)}</dd></div><div><dt>Оператор</dt><dd>${esc(receipt.operator)}</dd></div></dl></section>${Number.isSafeInteger(hotelId)&&hotelId>0?`<button class=\"secondary\" data-action=\"all-offers\" data-id=\"${hotelId}\">Другие туры этого отеля</button>`:''}</section>${flights?`<details class=\"summary-flight-details\" ${innerWidth>760?'open':''}><summary><span class=\"selected-flight-summary\"><strong>${receipt.flights.length?'Выбранные рейсы':'Перелёт'}</strong>${receipt.flights.map(f=>`<span class=\"selected-flight-line\"><strong>${f.direction==='0'?'Туда':f.direction==='1'?'Обратно':'Рейс'}</strong> · ${esc(f.name||'Название не указано поставщиком')}</span>`).join('')}</span></summary>${flights}</details>`:'<p class=\"saved-flight-fallback\">Рейс уточнит менеджер.</p>'}${receipt.finalPriceVerified?'':'<p class=\"tour-selection-hint\">Расчётная стоимость требует подтверждения оператором.</p>'}</div><div class=\"application-contact\">${window.AnyTourPrototypeLead.markup()}</div></div>`;\n}\nfunction providerApplicationFooterHTML(receipt){return offerDetailFooterHTML({total:receipt.price},window.AnyTourPrototypeLead.action(),receipt.finalPriceVerified?'Подтверждённая цена выбранного тура':'Расчётная стоимость · требует подтверждения');}\nfunction renderRealOffer(){\n const o=selectedOffer,h=selectedTourHotel(o);if(!o||!h)return;\n const m=$('#modal'),busy=o.loading||o.flightsLoading;\n const returning=m.open&&modalType==='offer'&&m.dataset.offerKey===o.key?{scroll:$('#modal-body').scrollTop,focus:focusReference(document.activeElement,m),footer:$('#modal-footer').contains(document.activeElement)}:null;\n if(!returning)delete m.dataset.offerFocusKey;\n if(returning?.footer&&busy)m.dataset.offerFocusKey=o.key;\n // Resume a disabled action only if focus stayed on its pending fallback.\n const resumeAction=returning&&!busy&&m.dataset.offerFocusKey===o.key&&document.activeElement===$('#modal-title');\n if(!busy)delete m.dataset.offerFocusKey;\n if(o.provider==='tourvisor'&&data.amount(o.tour?.price)>0&&!needsRefresh(o)&&!o.loading&&!o.quoteError&&!o.flightsLoading)rememberProviderView(o,'tourvisor-selection');\n const unavailable=needsRefresh(o);\n const terminalQuoteError=o.quoteErrorTerminal===true||['offer_unavailable','offer_expired'].includes(o.quoteErrorCode);\n const selectionHint=offerSelectionHint(o,terminalQuoteError);\n showModal('offer','Ваш тур в деталях',o.loading?'ПРОВЕРЯЕМ ПРЕДЛОЖЕНИЕ':'ПРОВЕРЬТЕ УСЛОВИЯ',offerDetailBodyHTML(o,h,unavailable,terminalQuoteError,selectionHint),true);\n $('#modal').classList.add('tour-dialog');\n const footerAction=offerPrimaryActionHTML(o,h,unavailable,terminalQuoteError);\n const footerStatus=selectedPriceStatus(o);\n $('#modal-footer').hidden=false;$('#modal-footer').innerHTML=offerDetailFooterHTML(o,footerAction,footerStatus);\n m.dataset.offerKey=o.key;\n if(returning){restoreFocus(resumeAction?null:returning.focus,returning.footer||resumeAction?$('#modal-footer .primary:not(:disabled)')||$('#modal-title'):$('#modal-title'),m);$('#modal-body').scrollTop=returning.scroll;}\n}\n";
const historicalSource=source.replace(offerOwner(source),()=>historicalOwner).replace(flightGuard,'${flightSummaryHTML(o)}');
const historical=records(historicalSource);assert.equal(crypto.createHash('sha256').update(JSON.stringify(approvedFrame(historical))).digest('hex'),'b622b57c5d36aa7ea230bb5828db319698b24f151fac260e318a19ee8b0b26ad','unchanged historical complete journey-frame pin');
const {JSDOM}=require('jsdom'),footerDOM=new JSDOM('');for(let n=0;n<actual.length;n++){assert.deepEqual(actual[n].selectedOffer,historical[n].selectedOffer,'raw exact selected offer/money/flags remain untouched');const actions=r=>{const html=r.dom.find(([key])=>key==='#modal-footer')?.[1].html||'';footerDOM.window.document.body.innerHTML=html;const out=[...footerDOM.window.document.querySelectorAll('[data-action]')].map(e=>[e.dataset.action,e.dataset.key,e.disabled]);return out;};assert.deepEqual(actions(actual[n]),actions(historical[n]),'8194 exact footer application/recovery actions and gates retained');}footerDOM.window.close();

function expectedDelta(before){return before.map((record,index)=>{
 const s=scenarios[index];if(!s.unavailable&&!(s.flags&64)&&!(s.flags&128))return record;
 const expected=JSON.parse(JSON.stringify(record));expected.calls=expected.calls.filter(c=>c[0]!=='flightSummaryHTML');
 for(const c of expected.calls)if(c[0]==='showModal')c[4]=c[4].replace('[flightSummaryHTML]','');
 return expected;
});}
assert.deepEqual(actual,expectedDelta(baseline),'only terminal/unavailable flight block and its renderer invocation may disappear');
if(i>=0)assert.deepEqual(approvedFrame(actual),expectedDelta(approvedFrame(records(fs.readFileSync(process.argv[i+1],'utf8')),true)),'original/candidate exact intentional presentation delta');
// The public contact chooser opens only after price verification. The legacy
// form still has its original action and the same exact offer.
for(const [flags,action,publicText,legacyText] of [
 [0,'start-lead','Проверить цену','К заявке'],
 [4,'start-lead','Повторить проверку','Повторить проверку'],
 [16,'confirm-tour','Выбрать способ связи','Оставить заявку · рейс уточнит менеджер'],
 [16|32,'confirm-tour','Выбрать способ связи','К заявке'],
 [16|256,'confirm-tour','Выбрать способ связи','Оставить заявку · рейс уточнит менеджер']
]){
 const state={provider:'tourvisor',live:true,unavailable:false,flags};
 const original=observe(source,state),current=observe(source,{...state,publicMode:true});
 const footer=record=>record.dom.find(([key])=>key==='#modal-footer')[1].html;
 assert(footer(current).includes('data-action="'+action+'"'));
 assert(footer(current).includes(publicText));
 assert.equal(footer(current),footer(original).replace(legacyText,publicText));
 assert.deepEqual(current.selectedOffer,original.selectedOffer);
 assert.doesNotMatch(current.calls.find(c=>c[0]==='showModal')[4],/заявк/i);
}
const verified=observe(source,{provider:'tourvisor',live:true,unavailable:false,flags:16});
assert(verified.calls.some(c=>c[0]==='rememberProviderView'));
assert(verified.calls.find(c=>c[0]==='showModal')[4].includes('tour-layout'));
for(const flags of [0,1]){
 const direct=observe(source,{provider:'anex',live:true,unavailable:true,flags,session:true});
 const footer=direct.dom.find(([key])=>key==='#modal-footer')[1].html;
 assert.match(footer,/data-action="select-anex-tour"/,'current concrete ANEX has one primary flight-price path');
 assert.equal(footer.includes('disabled'),!!flags,'pending context blocks duplicate primary clicks');
 const body=direct.calls.find(c=>c[0]==='showModal')[4];
 assert.doesNotMatch(body,/saved-tour-notice/,'the current offer already identifies both price paths');
 assert.match(body,/Предварительный расчёт без выбора рейсов/,'optional no-flight route remains separate');
}
const loading=observe(source,{provider:'tourvisor',live:true,unavailable:false,flags:17});
assert(!loading.calls.some(c=>c[0]==='rememberProviderView'));
// A known restriction is a passive listing, not a failed/expired quote.
for(const [other,back,action] of [[false,false,'close-modal'],[true,false,'all-offers'],[true,true,'modal-back']]){
 const record=observe(source,{provider:'tourvisor',live:true,viewOnly:true,other,back,flags:0});
 const footer=record.dom.find(([key])=>key==='#modal-footer')[1].html;
 assert(footer.includes('data-action="'+action+'"'));
 assert.doesNotMatch(footer,/start-lead|refresh-hotel|confirm-tour|start-tour-flights/);
 assert(!record.calls.some(([name])=>['flightSummaryHTML','rememberProviderView','selectionStepsHTML'].includes(name)));
 assert.equal(record.selectedOffer.total,133500.5);
}
{
 const start=source.indexOf('function anexLegHTML('),end=source.indexOf('function openAnexPackageQuote(',start);
 assert(start>=0&&end>start);
 const leg=vm.runInNewContext(source.slice(start,end)+';anexLegHTML',{esc});
 const notice=vm.runInNewContext(source.slice(start,end)+';anexAirportNotice',{esc});
 // The airports at either end of a holiday can differ without a change during a connection.
 const outbound='Emirates · EK 130 · 09:55 · 18:00 · Домодедово · Дубай / Emirates · EK 374 · 22:20 · 07:30+1 · Дубай · Суварнабхуми Интернешнл';
 const inbound='Flydubai · EK(FZ) 2174 · 11:10 · 15:10 · Дон Муанг Интернешнл · Дубай / Flydubai · EK(FZ) 2144 · 00:35 · 06:50 · Дубай · Внуково';
 const trip=(out,back)=>notice([{label:out},{label:back}]);
 const roundTrip=trip(outbound,inbound);
 assert.match(roundTrip,/Разные аэропорты.*Бангкок.*прилёт — Суварнабхуми, вылет — Дон Муанг.*Москва.*вылет — Домодедово, прилёт — Внуково/);
 assert.doesNotMatch(roundTrip,/стыковк|пересадк|трансфер|доплат|смена аэропорта/i);
 assert.equal(notice([{direction:'1',label:inbound},{direction:'0',label:outbound}]),roundTrip);
 assert.equal(notice([{direction:'0',label:inbound},{direction:'0',label:outbound}]),'');
 assert.equal(trip(outbound,inbound.replace('Дон Муанг Интернешнл','BKK').replace('Внуково','Москва, Домодедово')),'');
 assert.equal(trip(outbound.replace('Домодедово','Москва, Шереметьево C'),inbound.replace('Дон Муанг Интернешнл','Бангкок, Бангкок').replace('Внуково','SVO')),'');
 assert.equal(trip(outbound.replace('09:55','—'),inbound),'');
 assert.doesNotMatch(trip(outbound,inbound.replace('Внуково','<VKO>')),/Москва|VKO/);
 const viaBeijing='Air China · CA 804 · 00:20 · 06:05 · Суварнабхуми Интернешнл · Дасин / Air China · CA 753 · 11:30 · 15:05 · Капитал · Шереметьево';
 const changed=notice([{direction:'1',label:viaBeijing}]);
 assert.match(changed,/anex-airport-change.*Обратно · смена аэропорта.*Дасин → Капитал/);
 assert.doesNotMatch(changed,/трансфер|виза|багаж|час|доплат/i);
 assert.match(notice([{label:viaBeijing.replace('Дасин','PEK').replace('Капитал','PKX')}]),/Туда · смена аэропорта/);
 for(const label of [viaBeijing.replace('Дасин','Капитал'),viaBeijing.replace('Дасин','PEK'),viaBeijing.replace('00:20','—'),viaBeijing.split(' / ')[0]])
  assert.equal(notice([{label}]),'');
 const uncertain=notice([{label:viaBeijing.replace('Дасин','<Терминал 1>').replace('Капитал','Терминал 2')}]);
 assert.match(uncertain,/проверьте стыковку.*&lt;Терминал 1&gt;/);
 assert.doesNotMatch(uncertain,/смена аэропорта|<Терминал/);
 const via='AJet · VF 276 · 02:50 · 07:15 · Москва A · Стамбул / AJet · VF 255 · 23:55 · 01:35+1 · Стамбул · Шарм-эль-Шейх';
 const html=leg(via);
 assert.equal((html.match(/Пересадка/g)||[]).length,1);
 assert.match(html,/Прилёт на следующий день/);
 assert.doesNotMatch(leg(via.replace('Стамбул /','Иной аэропорт /')),/Пересадка/);
 assert.doesNotMatch(leg(via.replace('VF 255','VF276')),/Пересадка/);
 assert.doesNotMatch(leg(via.replace('01:35+1','01:35+2')),/на следующий день/);
 assert.doesNotMatch(leg(via.replace('23:55','23:55+1')),/на следующий день/);
 assert.equal((html.match(/class="anex-segment"/g)||[]).length,2);
 for(const fact of via.split(/ · | \/ /))assert(html.includes(fact));
 for(const label of ['Рейс уточняется <&>',via.replace('02:50','—'),via.replace('02:50','28:10')])assert.equal(leg(label),esc(label));
 assert(leg(via.replace('Москва A','<Москва>')).includes('&lt;Москва&gt;'));
}
{
 const action={},offer={provider:'tourvisor',total:93951};
 const segment={number:'SU 000',departure:{time:'00:00'},arrival:{time:'00:00'}},pair={forward:[segment],backward:[segment]};
 const ctx={flightDraft:{base:offer,id:'0'},modalType:'flights',withFlightPair:o=>o,flightPairFor:()=>pair,
  $:s=>s==='.tour-fuel-disclosure'?null:s.includes('apply-flight')?action:{},money:String,flightDecisionText:()=>'',
  window:{AnyTourFlightDisplayV1:{departureMinute:()=>null}}};
 const code=source.slice(source.indexOf('function tourvisorFlightUncertain('),source.indexOf('function canExplainFlightPrice('))+source.slice(source.indexOf('function updateFlightPreview('),source.indexOf('function replaceFlightHistoryStep('));
 const render=vm.runInNewContext(code+';updateFlightPreview',ctx);
 render();assert.equal(action.textContent,'Выбрать вариант');
 offer.pricePending=true;render();assert.equal(action.textContent,'Оставить рейс менеджеру');
 offer.pricePending=false;segment.number='SU 125';segment.departure.time='08:40';segment.arrival.time='12:30';render();assert.equal(action.textContent,'Выбрать рейсы');
}
const terminal=observe(source,{provider:'anex',live:true,unavailable:true,flags:64});
assert(terminal.dom.find(([key])=>key==='#modal-footer')[1].html.includes('data-action="all-offers"'));
assert(!terminal.calls.some(c=>c[0]==='flightSummaryHTML'));
const flightError=observe(source,{provider:'tourvisor',live:true,unavailable:false,flags:16|256});
assert(flightError.calls.some(c=>c[0]==='flightSummaryHTML'),'available flight-error retains the retry block');
assert(flightError.dom.find(([key])=>key==='#modal-footer')[1].html.includes('data-action="confirm-tour"'),'available flight-error retains application');
assert.notDeepEqual(records(source.replace(flightGuard,'${flightSummaryHTML(o)}')),actual,'unavailable flight actions mutation detected');
assert.notDeepEqual(records(source.replace(flightGuard,"${unavailable?'':flightSummaryHTML(o)}")),actual,'terminal-only flight actions mutation detected');
assert.notDeepEqual(records(source.replace('value?.quoteErrorTerminal===true||','false||')),actual,'terminal action mutation detected');
assert.notDeepEqual(records(source.replace("o.provider==='tourvisor'&&!o.loading&&!o.flightsLoading","o.provider==='tourvisor'&&!o.flightsLoading")),actual,'retained selection guard mutation detected');
assert.notDeepEqual(records(source.replace("${o.pricePending?'Цена уточняется':listingPriceText(o)}","${listingPriceText(o)}")),actual,'pending price disclosure mutation detected');
console.log(`PASS offer rendering: ${actual.length} states, approved presentation and exact terminal-flight policy; actual digest ${digest}; supplier/lead HTTP 0`);

// Execute the actual asynchronous loader against controlled supplier responses.
// The real transport is never called; stale replies must not replace a new tour.
async function flightRecovery(){
 const checkSource=process.env.SEARCH3_FLIGHT_RECOVERY_SOURCE?fs.readFileSync(process.env.SEARCH3_FLIGHT_RECOVERY_SOURCE,'utf8'):source;
 const summary=contactLabels(checkSource)+checkSource.slice(checkSource.indexOf('function tourvisorFlightUncertain('),checkSource.indexOf('function cardFlightStatus('))+
  checkSource.slice(checkSource.indexOf('function flightSummaryHTML('),checkSource.indexOf('async function quoteSelectedOffer('));
 const loading=checkSource.slice(checkSource.indexOf('async function openOffer('),checkSource.indexOf('function leadReadyOffer('));
 function setup(){
  let resolve,reject;const response=new Promise((a,b)=>{resolve=a;reject=b;}),events=[],modal={open:true};
  const ctx={hotelDetailsView:null,selectedOffer:{key:'exact-tour',provider:'tourvisor',tour:{price:115764},total:115764,room:'standard room without balcony',variants:[]},selectionGeneration:7,modalType:'offer',andromedaApplicationDraft:null,
   data:{flights:()=>{events.push('request');return response;},text:String,amount:v=>Number(v)||null},$:()=>modal,Math,String,esc,retainedProviderView:()=>null,
   icon:()=>'',flightPairFor:o=>o.variants?.[Number(o.flightChoiceId)]||null,
   window:{AnyTourFlightPickerV18:{pairSummary:()=>'<pair>'}},legHTML:()=>'',savedFlightSummaryHTML:()=>'',
   withFlightPair:(o,id)=>({...o,flightChoiceId:id}),renderRealOffer:()=>events.push('render'),openFlightPicker:()=>events.push('picker'),
   restoreProviderView:()=>true,offerFromKey:()=>ctx.selectedOffer,needsRefresh:()=>false,quoteSelectedOffer:()=>{throw Error('cached quote must not be repeated');}};
  vm.createContext(ctx);vm.runInContext(summary+loading,ctx);return {ctx,resolve,reject,events,modal};
 }
 const success=setup(),pending=success.ctx.loadRealFlights(7,{chooseFlight:true});
 assert.match(success.ctx.flightSummaryHTML(success.ctx.selectedOffer),/role="status">Загружаем/);
 assert(!success.ctx.flightSummaryHTML(success.ctx.selectedOffer).includes('data-action="retry-flights"'),'pending request hides retry');
 success.resolve([{isDefault:true}]);await pending;
 assert.deepEqual(success.events,['render','request','render','picker'],'explicit retry opens loaded picker once');
 assert.equal(success.ctx.selectedOffer.total,115764);assert.equal(success.ctx.selectedOffer.room,'standard room without balcony');
 const passive=setup(),passivePending=passive.ctx.loadRealFlights();passive.resolve([{}]);await passivePending;
 assert(!passive.events.includes('picker'),'existing passive caller retains its navigation policy');
 const empty=setup(),emptyPending=empty.ctx.loadRealFlights(7,{chooseFlight:true});empty.resolve([]);await emptyPending;
 assert(!empty.events.includes('picker'));assert.match(empty.ctx.flightSummaryHTML(empty.ctx.selectedOffer),/role="status">Поставщик не передал варианты рейсов/);
 assert.match(empty.ctx.flightSummaryHTML(empty.ctx.selectedOffer),/оставить заявку/);assert.match(empty.ctx.flightSummaryHTML(empty.ctx.selectedOffer),/data-action="retry-flights"/);
 empty.ctx.window.V2_CONFIG={search3ContactMode:'messenger-only'};
 const noFlights=empty.ctx.flightSummaryHTML(empty.ctx.selectedOffer);
 assert.match(noFlights,/уточните рейс у менеджера/);assert.doesNotMatch(noFlights,/заявк/i);
 assert.match(noFlights,/data-action="retry-flights"/);
 const failure=setup(),failedPending=failure.ctx.loadRealFlights(7,{chooseFlight:true});failure.reject(Error('fixture failure'));await failedPending;
 assert(!failure.events.includes('picker'));assert.match(failure.ctx.flightSummaryHTML(failure.ctx.selectedOffer),/Не удалось загрузить рейсы/);
 for(const change of ['generation','closed','application','new-tour']){
  const stale=setup(),stalePending=stale.ctx.loadRealFlights(7,{chooseFlight:true});
  if(change==='generation')stale.ctx.selectionGeneration++;if(change==='closed')stale.modal.open=false;
  if(change==='application')stale.ctx.modalType='lead';if(change==='new-tour')stale.ctx.selectedOffer={key:'another-tour',total:999};
  const before=JSON.stringify(stale.ctx.selectedOffer);stale.resolve([{}]);await stalePending;
  assert.equal(JSON.stringify(stale.ctx.selectedOffer),before,change+' ignores late result');assert(!stale.events.includes('picker'));
 }
 const cached=setup(),cachedPending=cached.ctx.openOffer('exact-tour',null,true);cached.resolve([{}]);await cachedPending;
 assert.equal(cached.events.filter(e=>e==='request').length,1);assert.equal(cached.events.filter(e=>e==='picker').length,1,'cached tour with no variants loads and opens picker');
 console.log('PASS flight recovery: explicit success/empty/error, passive navigation, four stale replies, cached no-variant tour; supplier/lead HTTP 0');
}
flightRecovery().catch(error=>{console.error(error);process.exitCode=1;});
