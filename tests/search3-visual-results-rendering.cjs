// Site100 accepted always-open price tape/month/year and flat exact-offer markup replace v147 presentation. Independent grouping/note reference, data sequences, pagination/draft/ownership mutations remain.
// Observe the actual result, calendar and offer-list owners at DOM/data boundaries.
// Baseline is app blob 33bee027, before the combined structural extraction.
// No application bootstrap, supplier transport, quote or lead submission executes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const cold=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/offer-list-v1.js'),'utf8');
const app=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8');
const source=app+'\n'+section(cold,'function offerListInventory(','function mountOfferList(');
const copy=x=>JSON.parse(JSON.stringify(x));
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function resultHandlers(ctx){
 const status=section(source,'function applyInventoryStatus(','const searchLifecycle=');
 return vm.runInContext(status+'\n({'+section(source,' afterEvent(event,response){',' afterFailure')+'})',ctx);
}
function section(source,first,last){const a=source.indexOf(first),b=source.indexOf(last,a);assert(a>=0&&b>a,'actual owner boundaries');return source.slice(a,b);}
// Recover only the initial cover, within this exact hotel's photo list.
{
 const {JSDOM}=require('jsdom'),dom=new JSDOM('<div id="cards"></div>'),d=dom.window.document;
 const h={id:234,photos:['a.jpg','b.jpg','c.jpg','d.jpg']},state={photoIndexes:{}};
 const ctx={data:{catalog:{}},hotels:[h],state,generatedRootBindings:new WeakMap(),photoUrl:(hotel,index)=>hotel.photos[index],icon:()=>''};
 const api=vm.runInNewContext(section(app,'function previewSet(','const photoUrl=')+section(app,'const loadedCardImages=','function paintResultCards(')+';({cover:recoveredCover,index:cardPhotoIndex,restore:restoreCardCovers,fail:failCardPhoto,ready:showCardPhoto,set:setCardPhotoIndex})',ctx);
 const mount=()=>{
  state.photoIndexes={};state.recoveredCovers=new Map();
  d.querySelector('#cards').innerHTML='<article class="hotel-card" id="hotel-234" data-hotel-id="234"><div class="hotel-photos"><div class="hotel-image-wrap"><span class="photo-missing-label"></span><img class="hotel-image" src="a.jpg"><span class="photo-index">1</span></div>'+h.photos.map(src=>'<button class="card-thumb"><img src="'+src+'"></button>').join('')+'</div></article>';
  return d.querySelector('.hotel-image');
 };
 let img=mount();
 ctx.data.catalog.photoSets=new Map([['a.jpg','0'.repeat(32)],['b.jpg','wrong-key']]);
 api.set(img,h,0);assert(img.srcset.includes('-384.webp 1x')&&img.srcset.includes('-768.webp 2x'));
 assert.equal(img.getAttribute('src'),'a.jpg');
 api.set(img,h,1);assert.equal(img.hasAttribute('srcset'),false);
 assert.equal(img.getAttribute('src'),'b.jpg');
 ctx.data.catalog.photoSets.clear();
 img=mount();Object.defineProperty(d.querySelectorAll('.card-thumb img')[2],'naturalWidth',{value:850});
 api.fail(img);assert.equal(img.getAttribute('src'),'c.jpg');assert.equal(api.index(h),2);
 assert.equal(d.querySelector('.photo-index').textContent,'3');assert.equal(d.querySelector('.card-thumb[aria-pressed=true] img').getAttribute('src'),'c.jpg');
 api.ready(img);assert(!d.querySelector('.photo-loading,.photo-failed,.compact-photo'));
 api.set(img,h,1);api.fail(img);assert.equal(img.getAttribute('src'),'b.jpg','manual choice retained');assert(!d.querySelector('.compact-photo'));
 img=mount();api.fail(img);
 const replacement=img.cloneNode();replacement.src='a.jpg';img.replaceWith(replacement);img=replacement;
 api.restore(d.querySelector('#cards'),[{hotel:h}]);assert.equal(img.getAttribute('src'),'b.jpg');
 assert.equal(api.index(h),1);api.fail(img);assert.equal(api.index(h),2);
 assert.equal(state.photoIndexes[234],undefined,'automatic recovery is distinct from manual selection');
 assert.equal(api.cover(h),null,'a candidate is not a decoded cover');
 Object.defineProperty(img,'naturalWidth',{configurable:true,value:600});api.ready(img);
 assert.equal(api.cover(h).src,'c.jpg');
 api.set(img,h,3);
 api.restore(d.querySelector('#cards'),[{hotel:h}]);
 assert.equal(img.getAttribute('src'),'d.jpg','repaint respects manual browsing');
 assert.equal(api.cover(h).src,'c.jpg','the verified fallback survives manual browsing');
 assert.equal(api.cover({...h,id:235}),null,'no sharing between hotels');
 assert.equal(api.cover({...h,photos:['new.jpg','b.jpg','c.jpg']}),null,'a new primary image resets the cover');
 assert.equal(api.cover({...h,photos:['a.jpg','b.jpg','new.jpg']}),null,'a new alternative cannot reuse the old approval');
 img=mount();api.fail(img);api.fail(img);
 const originalPhotos=h.photos;
 h.photos=['changed.jpg','b.jpg','c.jpg'];assert.equal(api.index(h),0,'changed first URL starts a new cover');
 h.photos=originalPhotos;api.fail(img);
 assert.equal(img.getAttribute('src'),'c.jpg');assert(d.querySelector('.compact-photo .photo-failed'));
 assert.equal(d.querySelector('.hotel-image-wrap').getAttribute('aria-busy'),'false');
 img=mount();state.photoIndexes[234]=0;api.fail(img);assert.equal(img.getAttribute('src'),'a.jpg','explicit first image is not auto-advanced');
 img=mount();h.photos=['a.jpg','a.jpg','b.jpg','c.jpg'];api.fail(img);assert.equal(api.index(h),2,'skip duplicate first URL');
 img=mount();h.photos=['new.jpg','next.jpg'];api.fail(img);assert.equal(img.getAttribute('src'),'a.jpg','stale cover cannot advance a different catalogue');
 img=mount();h.photos=['a.jpg'];api.fail(img);assert(d.querySelector('.compact-photo'));
 dom.window.close();
 console.log('PASS hotel cover fallback: cached alternative, two-attempt limit, manual selection, single photo and catalogue change');
}
// Compare long ANEX itineraries without selecting a new quote.
{
 const {JSDOM}=require('jsdom'),dom=new JSDOM('<div id="modal"><div id="modal-body"></div><div id="modal-footer"></div></div>');
 const document=dom.window.document,$=selector=>document.querySelector(selector),$$=selector=>[...document.querySelectorAll(selector)];
 const out='AJet · VF 278 · 06:00 · 10:25 · Внуково · Сабиха Гёкчен / AJet · VF 255 · 23:55 · 01:35+1 · Сабиха Гёкчен · Шарм-эль-Шейх';
 const back='AJet · VF 256 · 05:10 · 09:00 · Шарм-эль-Шейх · Сабиха Гёкчен / AJet · VF 275 · 18:05 · 21:35 · Сабиха Гёкчен · Внуково';
 const choices=Array.from({length:40},(_,i)=>({choiceRef:'pair-'+i,legs:[{label:out.replace('06:00',i?'02:50':'06:00').replace('VF 278','VF '+(278+i))},{label:back}]}));
 const offer={raw:{},total:100751},view={choice:'pair-0',editing:true},result={state:'quote_choices',choices,repricing:{enabled:true,remaining_pairs:2}};
 const context={document,$,$$,esc,modalType:'anex-quote',selectedOffer:offer,selectedTourHotel:()=>({}),retainedProviderView:()=>view,
  rememberProviderView:(_,type,res)=>{view.result=res;},data:{anexPackagePrices:()=>[{choiceRef:'pair-0',finalPrice:{amount:100140}}]},
  providerTourBodyHTML:(_,hotel,flights)=>flights,showModal:(_,title,tag,content)=>{$('#modal-body').innerHTML=content;},
  unknownInfantCharge:()=>false,anexBudgetWarningHTML:()=>'',offerDetailFooterHTML:(_,actions)=>actions,money:n=>n+' ₽',syncDestinationViewport:()=>{}};
 const {render,overview}=vm.runInNewContext(section(app,'const offerCountText=','const offerSearchContext=')+section(app,'function anexLegHTML(','async function loadAnexPackageQuote(')+';({render:openAnexPackageQuote,overview:anexPairOverview})',context);
 const selected=()=>$('[name="anex-package-choice"]:checked').value;
 let changes=0;
 document.addEventListener('change',()=>changes++);
 context.modalHistory=[];
 context.offerRefinementFields=['departure','flight','room','meal'];
 context.selectedTourHotel=()=>({id:501});
 context.hotelOffers=()=>[offer];
 render(offer,null,'Цена не подтверждена');
 assert(!$('.anex-alternatives'),'single offer has no alternative');
 assert($('#modal-footer .primary[data-action="return-to-results"]'));
 assert.doesNotMatch($('#modal-footer').textContent,/Не удалось подтвердить/,'the failure is explained once');
 context.unknownInfantCharge=()=>true;
 render(offer,null,'Цена не подтверждена');
 assert.match($('#modal-footer').textContent,/доплата за младенца уточняется/);
 assert.doesNotMatch($('#modal-footer').textContent,/за всех/);
 context.unknownInfantCharge=()=>false;
 assert($('#modal-footer [data-action="return-to-results"]'));
 context.hotelOffers=()=>[offer,{key:'other',room:'Sea View',day:'2027-01-26'}];
 const route={id:501,room:'Standard',departure:'2027-01-26'};
 context.modalHistory.push({type:'all-offers',route});
 render(offer,null,'Цена не подтверждена');
 assert(!$('.anex-alternatives'),'returning to one filtered room must not promise a different one');
 route.room='';
 render(offer,null,'Цена не подтверждена');
 assert($('#modal-footer .primary.anex-alternatives[data-action="all-offers"]'));
 assert(!$('#modal-footer [data-action="anex-application-preview"]'));
 assert.equal($('.anex-alternatives').dataset.scope,'all');
 context.operatorLabel=name=>name==='Туроператор уточняется'?'':name;
 const same={key:'same',day:'2027-01-26',provider:'tourvisor',operator:'ANEX'};
 const separate={...same,key:'different',operator:'Библио-Глобус'};
 context.hotelOffers=()=>[offer,same,{...same,key:'unknown',operator:'Туроператор уточняется'},{...separate,day:'2027-01-27'}];
 render(offer,null,'Цена не подтверждена');
 assert.equal($('.anex-alternatives').dataset.scope,'all','a different source, unknown brand or filtered-out tour cannot promise a different operator');
 context.hotelOffers=()=>[offer,same,separate];
 render(offer,null,'Цена не подтверждена');
 assert.equal($('.anex-alternatives').dataset.scope,'other');
 assert.equal($('.anex-alternatives').textContent,'Показать 1 тур');
 assert.match($('.anex-search-price').textContent,/Цена из поиска за всех.*100751 ₽/);
 assert.doesNotMatch($('#modal-footer').textContent,/₽/,'the ANEX listing price must stay separate from the alternatives action');
 assert.equal($('.anex-other-tours span').textContent,'Библио-Глобус · 1 тур');
 route.meal='HB';
 const match={...separate,meal:'HB'};
 context.hotelOffers=()=>[offer,same,match,{...match,key:'k2'},{...match,key:'k3',meal:'AI',operator:'Another'}];
 render(offer,null,'Цена не подтверждена');
 assert.equal($('.anex-other-tours span').textContent,'Библио-Глобус · 2 тура');
 route.meal='';
 render(offer,null,'Цена не подтверждена');
 assert.equal($('.anex-other-tours span').textContent,'Другие операторы · 3 тура');
 context.hotelOffers=()=>[offer,{...separate,operator:'<i>brand</i>'}];
 render(offer,null,'Цена не подтверждена');
 assert.equal($('.anex-other-tours span').textContent,'<i>brand</i> · 1 тур');
 assert(!$('.anex-other-tours i'));

 render(offer,null,'',true);
 assert(!$('.anex-alternatives'),'checking a package is not a refusal');
 assert($('#anex-package-status progress:not([value])'),'initial flight check is indeterminate');
 assert(!$('#modal-footer [data-action="anex-application-preview"]'));
 render(offer,result);
 assert(!$('#anex-package-status progress'));
 assert.equal($$('.anex-package-options>.anex-pair-option').length,3);
 assert.equal($$('.anex-more-options>.anex-pair-option').length,37);
 assert.deepEqual($$('[name="anex-package-choice"]').map(el=>el.value),choices.map(c=>c.choiceRef));
 assert.match($('#anex-flight-price-status').textContent,/При смене варианта.*Осталось 2 проверки/);
 const first=$('.anex-pair-option');
 assert.match(first.querySelector('.anex-route-overview').textContent,/06:00 → 01:35\+1.*Пересадка · Сабиха Гёкчен.*05:10 → 21:35/);
 assert.equal(first.querySelector('.flight-option-price strong').textContent,'100140 ₽');
 $('.anex-more-options>summary').click();
 const last=$$('.anex-route-details').at(-1);
 assert(!last.closest('label'));
 assert.match(last.closest('.flight-option').querySelector('.anex-route-overview').textContent,/VF 317 · VF 255/);
 assert.doesNotMatch(first.querySelector('.anex-route-overview').textContent,/VF 278/);
 last.querySelector('summary').click();
 assert(last.open);assert.equal(changes,0);assert.equal(selected(),'pair-0');
 assert.equal(last.querySelectorAll('.anex-segment').length,4);
 assert.match(last.textContent,/VF 317.*VF 255.*Прилёт на следующий день/);
 assert(!last.closest('.flight-option').querySelector('.flight-option-price strong'));
 $('#modal-body').scrollTop=850;
 render(offer,result,'',true);
 assert.equal($('#modal-body').scrollTop,850);
 assert.equal($('.anex-route-details[open]').closest('.flight-option').querySelector('input').value,'pair-39');
 assert($('.anex-more-options').open);assert.equal(selected(),'pair-0');
 $$('.anex-route-brief b').at(-1).click();
 assert.equal(changes,1);assert.equal(selected(),'pair-39');
 for(const label of [out.replace('06:00','00:00'),out.replace('VF 278','VF 000'),out.replace('23:55','09:20'),out.replace('10:25','10:25+1'),out.replace('01:35+1','01:35+2'),out.replace('VF 255','VF278'),out.replace('Сабиха Гёкчен /','Другой аэропорт /'),'Время уточняется']){
  assert.equal(overview([{label},{label:back}]),'');
 }
 assert(!overview([{label:out}]));
 assert(!overview([{label:out.split(' / ')[0]},{label:back.split(' / ')[0]}]));
 assert(overview([{label:out.replace('Внуково','<Внуково>')},{label:back}]).includes('&lt;Внуково&gt;'));
 const differentStop={choiceRef:'changed-stop',legs:[{label:out.replace('23:55','22:40')},{label:back}]};
 render(offer,{...result,choices:[choices[0],differentStop,...choices.slice(2)]});
 assert.equal($$('.anex-route-details').length,38,'if flight numbers also match, expose the differing stop times');
 assert.match($$('.anex-pair-option')[1].textContent,/22:40/);
 render(offer,{...result,repricing:{enabled:true,remaining_pairs:1}});
 assert.match($('#anex-flight-price-status').textContent,/Осталась 1 проверка/);
 for(const limited of [{...result,repricing:{enabled:true,remaining_pairs:0}},{...result,anexChecksExhausted:true}]){
  render(offer,limited);
  assert.match($('#anex-flight-price-status').textContent,/Проверки закончились.*Выберите вариант с ценой/);
  assert.equal($('.flight-option-price strong').textContent,'100140 ₽');
  assert.equal($$('.flight-option-price').at(-1).textContent,'Цена тура не проверена');
  assert(!$('#modal-footer [data-action="anex-package-calculate"]'));
  render(offer,limited,'Проверены три варианта перелёта. Выберите один из них.');
  assert(!$('#anex-flight-price-status'));assert(!$('#modal-footer [data-action="anex-package-calculate"]'));
 }
 render(offer,{...result,choices:choices.slice(0,3),repricing:{enabled:false}});
 assert(!$('.anex-route-details'));assert.equal($$('.anex-segment').length,12);
 assert.doesNotMatch($('#anex-flight-price-status').textContent,/При смене варианта/);
 // Two distinct ANEX prices may use the exact same public itinerary.
 // Keep all choices, including nonadjacent ones, with their own quote IDs.
 const night=back.replace('18:05','06:05');
 const duplicate={...choices[0],choiceRef:'own-price',legs:[{label:out},{label:night}]};
 const unpriced={...duplicate,choiceRef:'unpriced'};
 const changedTimes={...duplicate,choiceRef:'other-time',legs:[{label:out.replace('23:55','22:40')},{label:night}]};
 const otherCarrier={...duplicate,choiceRef:'carrier',legs:[{label:out.replace('AJet','Example <A>')},{label:night}]};
 const unique={...duplicate,choiceRef:'pair-0'};
 const matches=[unique,changedTimes,otherCarrier,choices[4],duplicate,unpriced];
 // The first fare for a timetable stays visible; disclosing the rest never
 // selects a different pair or spends another quote.
 context.data.anexPackagePrices=()=>[];
 view.choice='pair-0';
 render(offer,{...result,choices:matches});
 const extra='.anex-schedule-options',beforeOpen=changes;
 assert.equal($(extra).open,false);assert.equal($$(extra+' input').length,2);
 assert.match($(extra+'>summary').textContent,/с этими рейсами · 2/);
 $(extra+'>summary').click();assert($(extra).open);assert.equal(changes,beforeOpen);assert.equal(selected(),'pair-0');
 render(offer,{...result,choices:matches},'',true);
 assert($(extra).open);assert.equal(selected(),'pair-0');
 $(extra).open=false;
 view.choice='unpriced';render(offer,{...result,choices:matches});
 assert($(extra).open,'a restored selection must not be hidden');assert.equal(selected(),'unpriced');
 $(extra).open=false;
 context.data.anexPackagePrices=()=>[{choiceRef:'pair-0',finalPrice:{amount:100140}},{choiceRef:'own-price',finalPrice:{amount:99000}}];
 view.choice='own-price';
 const repeated={...result,choices:matches};
 render(offer,repeated);
 const radios=()=>$$('[name="anex-package-choice"]');
 assert.equal($('.anex-package-options legend').textContent,'Расписания · 4 Варианты · 6');
 assert.equal($$('.anex-itinerary').length,4);
 assert.equal($$('.anex-same-schedule').length,2);
 assert.deepEqual(radios().map(r=>r.value).sort(),matches.map(c=>c.choiceRef).sort());
 assert.equal(selected(),'own-price');
 assert.equal($('#modal-body a'),null);
 const selectedRow=$('[name="anex-package-choice"]:checked').closest('.anex-same-schedule');
 assert.equal(selectedRow.querySelector('.flight-option-price strong').textContent,'99000 ₽');
 assert.equal($('.anex-shared-schedule .flight-option-price strong').textContent,'100140 ₽');
 assert.equal($('[value="unpriced"]').closest('.flight-option').querySelector('.flight-option-price'),null);
 const itinerary=$('#'+selectedRow.querySelector('input').getAttribute('aria-describedby'));
 assert.match(itinerary.textContent,/06:00 → 10:25.*23:55 → 01:35\+1.*05:10 → 09:00.*06:05 → 21:35/);
 assert.equal(itinerary.querySelectorAll('.anex-timed-leg').length,2);
 assert.equal($$('.anex-timed-leg a').length,0);
 assert.match($('[value="other-time"]').closest('.flight-option').textContent,/22:40/);
 const warning='уточните дату вылета';
 const noteCount=el=>el.textContent.toLowerCase().split(warning).length-1;
 assert.equal(noteCount(itinerary),1,'an earlier onward clock is ambiguous only on the return connection');
 const nChanges=changes;
 $('.anex-shared-schedule .anex-route-details summary').click();
 assert.equal(noteCount($('.anex-shared-schedule .anex-route-details')),1,'expanded route retains the warning');
 assert.equal(selected(),'own-price');assert.equal(changes,nChanges,'no reprice on disclosure');
 render(offer,repeated,'',true);
 assert.equal(selected(),'own-price');
 assert($('.anex-shared-schedule .anex-route-details').open);
 assert(!$('.flight-option-price strong'),'no stale price while waiting');
 const unknown=matches.map(c=>({...c,legs:[{label:'Рейс уточняется'},{label:night}]}));
 render(offer,{...result,choices:unknown});
 assert(!$('.anex-shared-schedule'),'unknown flights never count as a matching schedule');
 render(offer,{...result,choices:matches.map(c=>({...c,legs:[{label:out.replace('06:00','00:00')},{label:back}]}))});
 assert(!$('.anex-shared-schedule'),'placeholder times do not identify a schedule');

 // Same-airport connection in the Egypt quotation. Segment dates are absent.
 const leg=vm.runInContext('anexLegHTML',context);
 const place=vm.runInContext('anexPlaceHTML',context);
 assert.equal(place('Бангкок, Бангкок'),'Бангкок');
 assert.equal(place('Абу-Даби, Абу-Даби A'),'Абу-Даби A');
 assert.equal(place('Шарм Эль Шейх, Шарм-эль-Шейх 2'),'Шарм-эль-Шейх 2');
 for(const name of ['Москва, Шереметьево C','Пекин, Пекин Дасин','Бангкок, Don Mueang 0','City, City Centre','<A>, Airport','A, A, B'])assert.equal(place(name),esc(name));
 // The first Flydubai journey spans two differently numbered Dubai labels.
 // Do not infer the connection date, a duration, or an airport transfer.
 const dx='Flydubai · FZ 990 · 16:15 · 23:00 · Москва, Внуково A · Дубай, Дубай 2 / Flydubai · FZ 1583 · 01:35 · 11:05 · Дубай, Дубай 3 · Бангкок, Don Mueang 0';
 const rd='Flydubai · FZ 1584 · 12:05 · 16:15 · Бангкок, Don Mueang 0 · Дубай, Дубай 3 / Flydubai · FZ 969 · 01:35 · 06:20 · Дубай, Дубай 2 · Москва, Внуково A';
 const twice=[{label:dx},{label:rd}],snapshot=JSON.stringify(twice);
 const segmentTimes=vm.runInContext('anexSegmentTimes',context),notice=vm.runInContext('anexAirportNotice',context);
 const contact=vm.runInContext('anexContactRoute',context);
 assert.match(contact(dx),/16:15 → 23:00.*01:35 → 11:05.*Дубай 2 → Дубай 3.*Уточните дату вылета/);
 assert.doesNotMatch(contact(dx),/Бангкок, Бангкок|Дубай, Дубай/);
 assert.match(contact(out),/06:00 → 10:25.*23:55 → 01:35\+1/);
 assert.doesNotMatch(contact(out),/Уточните дату вылета/);
 assert.equal(contact('Нестандартное название'),'');
 assert.equal(contact(out.replace('06:00','00:00')),'');
 assert.equal(contact(out.replace('Сабиха Гёкчен','Другой аэропорт')),'');
 assert.match(contact(out.replace('Внуково','<VKO>')),/&lt;VKO&gt;/);
 assert.equal(notice(twice),'');
 for(const view of [leg(dx)+leg(rd),segmentTimes(twice)]){
  assert.match(view,/FZ 990.*Дубай 2 → Дубай 3.*FZ 1583.*FZ 1584.*Дубай 3 → Дубай 2.*FZ 969/);
  assert.equal((view.match(/уточните дату вылета/gi)||[]).length,2);
  assert.match(view,/Дубай 2 → Дубай 3<br><b>Уточните дату вылета/);
  assert.doesNotMatch(view,/смена аэропорта|следующий день|часов|автобус/);
 }
 assert.equal(JSON.stringify(twice),snapshot);
 const later=dx.replace('23:00','14:00').replace('01:35','22:45').replace('11:05','08:15+1');
 assert.doesNotMatch(leg(later),/уточните дату вылета/i);
 assert.match(leg(later),/Дубай 2 → Дубай 3.*08:15\+1/);
 for(const other of ['Дубай, Аль-Мактум 3','Дубай, Дубай 30','Москва, Внуково A']){
  const mixed=dx.replace('Дубай, Дубай 3',other);
  assert.match(notice([{label:mixed}]),/проверьте стыковку/);
  assert.doesNotMatch(leg(mixed),/Пересадка/);
 }
 const repeatedCity=back.replaceAll('Сабиха Гёкчен','Абу-Даби, Абу-Даби A').replace('Шарм-эль-Шейх','Бангкок, Бангкок');
 assert.match(leg(repeatedCity),/Бангкок → Абу-Даби A.*Абу-Даби A → Внуково/);
 assert.doesNotMatch(leg(repeatedCity),/Бангкок, Бангкок|Абу-Даби, Абу-Даби/);
 const egypt=back.replace('VF 275','VF 277').replace('18:05','00:45').replace('21:35','05:00');
 const details=document.createElement('div');
 details.innerHTML=leg(egypt);
 assert.equal(noteCount(details),1);
 assert.match(details.textContent,/09:00.*Пересадка.*уточните дату вылета.*00:45 → 05:00/);
 assert.doesNotMatch(details.textContent,/\+1|следующий день|часов/);
 for(const safe of [back,egypt.replace('00:45','00:45+1'),egypt.replace('09:00','09:00+1'),egypt.replace('00:45','00:00'),
  egypt.replace('00:45','09:00'),egypt.replace('VF 277','VF 256'),egypt.replace('VF 277','VF 000'),
  egypt.replace('00:45','2027-02-24 · 00:45'),egypt.replace('00:45 · 05:00 · Сабиха Гёкчен','00:45 · 05:00 · Другой аэропорт')]){
  details.innerHTML=leg(safe);assert.equal(noteCount(details),0,safe);
 }
 // Confirmed price changes remain visible next to the fixed purchase action.
 // Special cases keep the full warning in the body.
 view.editing=false;
 Object.assign(context,{countryNames:{},state:{search:{}},mealLabel:()=>'',messengerAvailable:()=>false,contactActionLabel:x=>x,
  providerTourBodyHTML:(_o,_h,_flights,_price,_editing,_budget,_failed,inFooter)=>inFooter?'compact':'full',
  offerDetailFooterHTML:(_o,actions,status)=>status+actions});
 const accepted=amount=>({state:'quote_verified',finalPriceVerified:true,expiresAt:Date.now()/1000+120,
  choice:choices[0],finalPrice:{amount,currency:'RUB'}});
 const listed={...offer,total:153182};
 render(listed,accepted(160179));
 assert.equal($('#modal-body').textContent,'compact');
 assert.equal($('.anex-was b').textContent,'Цена выросла');
 assert.match($('.anex-was').textContent,/В поиске 153182 ₽/);
 assert($('#modal-footer [data-action="anex-application-preview"]'));
 render(listed,accepted(151000));
 assert(!$('.anex-was b'));assert.equal($('.anex-was').textContent,'В поиске 153182 ₽');
 render(listed,accepted(153182));
 assert(!$('.anex-was'));
 for(const reason of ['budget','acceptance','infant']){
  context.anexBudgetWarningHTML=()=>reason==='budget'?'over':'';
  context.unknownInfantCharge=()=>reason==='infant';
  render({...listed,priceAcceptancePending:reason==='acceptance'},accepted(160179));
  assert.equal($('#modal-body').textContent,'full',reason);assert(!$('.anex-was'));
 }

 dom.window.close();
 console.log('PASS ANEX comparison: 40 ordered pairs, independent detail disclosure, retained selection and safe fallback');
}
// The search status uses current delivery state without rendering source receipts.
// Execute the real presentation owner without HTTP.
{
 const {JSDOM}=require('jsdom'),dom=new JSDOM('<div id="search-status"></div><div id="search-more"></div><div id="cards"></div>'),d=dom.window.document;
 const context={document:d,MutationObserver:dom.window.MutationObserver,$:selector=>d.querySelector(selector),state:{hasSearched:true},data:{live:true},hotels:[{offers:[{provider:'tourvisor'},{provider:'anex'},{provider:'anex'}]}],
  searchResponse:{phase:'complete',pending:false,canContinue:true,currentInventory:true,providers:{tourvisor:'complete',anex:'partial'},sources:{tourvisor:{offers:99},anex:{offers:88}},union:{offersByProvider:{tourvisor:7,anex:6}}},
  sameSelectedTourConditions:()=>false,needsRefresh:()=>false,icon:()=>'',esc,
  clearSearchTimers(){this.stops=(this.stops||0)+1;},searchLifecycle:{invalidate(){}},renderResults(){}};
 vm.createContext(context);
 vm.runInContext(section(app,'const offerCountText=','const offerSearchContext=')+section(app,'const generatedRootBindings=','function appendGeneratedRoots(')+section(app,'function terminalizeSearchForVerification(','function prepareSearchRun('),context);
 const render=(items=[{}])=>context.renderSearchStatus(items,3),notice=()=>d.querySelector('#search-status');
 const plain=()=>assert.doesNotMatch(notice().textContent,/Tourvisor|ANEX|SAMO|Вариантов до фильтров/i);
 let providerReads=0;
 Object.defineProperty(context.hotels[0].offers[0],'provider',{get(){providerReads++;return 'tourvisor';}});
 const partialResponse=context.searchResponse;
 context.searchResponse={phase:'complete',currentInventory:true,providers:{tourvisor:'complete',anex:'complete'}};
 render();
 assert(notice().hidden);
 assert.equal(providerReads,0,'a hidden completed status does not read any offer providers');
 context.searchResponse.hotelProfiles='unavailable';
 for(const [count,title] of [[1,'1 тур не показан'],[2,'2 тура не показаны'],[11,'11 туров не показаны'],[21,'21 тур не показан']]){
  context.searchResponse.excludedOfferCount=count;render();
  assert.equal(notice().querySelector('summary strong').textContent,title);
  assert.match(notice().querySelector('p').textContent,/карточк/);
  assert.equal(notice().querySelector('[data-action="retry-search"]'),null);
 }
 context.data.canRecheckMissingHotels=()=>true;
 context.searchResponse.excludedOfferCount=1;render();
 const check=()=>notice().querySelector('[data-action="recheck-hotels"]');
 assert.equal(check().textContent,'Проверить данные отеля');assert.equal(notice().querySelector('[data-action="retry-search"]'),null);
 context.searchResponse.canContinue=true;context.searchResponse.excludedOfferCount=33;render();
 assert.equal(check().textContent,'Проверить данные отелей');
 assert(d.querySelector('#search-more [data-action="continue-search"]'));
 context.searchResponse.profileCheck='loading';render();assert(check().disabled);
 context.searchResponse.profileCheck='unchanged';render();assert(!check());assert.match(notice().textContent,/Данные пока недоступны/);
 assert.equal(notice().querySelectorAll('p').length,1);
 context.searchResponse.profileCheck='failed';render();assert(!check());assert.match(notice().textContent,/Найденные туры сохранены/);
 delete context.searchResponse.profileCheck;context.searchResponse.canContinue=false;
 context.searchResponse.providers.tourvisor='error';context.searchResponse.sources={tourvisor:{status:'error',failure:{stage:'results',code:'response_limit'}}};
 render();assert(!check());assert.match(notice().textContent,/большого числа предложений/);
 assert.match(notice().textContent,/33 тура не показаны/);assert.doesNotMatch(notice().textContent,/response_limit|Tourvisor/);
 context.searchResponse.sources={};context.searchResponse.providers.tourvisor='complete';
 delete context.data.canRecheckMissingHotels;
 context.state.onlyFavorites=true;context.searchResponse.excludedOfferCount=1;render();
 assert.match(notice().querySelector('summary').textContent,/Во всём поиске · 1 тур не показан/);
 assert.match(notice().querySelector('p').textContent,/до применения фильтров/);
 context.state.onlyFavorites=false;
 context.searchResponse.excludedOfferCount=undefined;render();
 assert.ok(notice().querySelector('[data-action="retry-search"]'),'failed profile reads remain recoverable');
 context.searchResponse.excludedOfferCount=1;context.searchResponse.providers.anex='error';render();
 assert.match(notice().textContent,/Получены не все предложения/);
 assert.ok(notice().querySelector('[data-action="retry-search"]'));
 context.searchResponse.sources={anex:{status:'error',failure:{stage:'search',code:'supplier_timeout',detail:'PRIVATE'}}};render();
 assert.match(notice().textContent,/не ответил вовремя/);
 assert.match(notice().textContent,/1 тур не показан из-за отсутствия данных об отеле/);
 assert.doesNotMatch(notice().textContent,/PRIVATE|ANEX|supplier_timeout/);
 assert.ok(notice().querySelector('[data-action="retry-search"]'));
 context.searchResponse.excludedOfferCount=undefined;render();
 assert.doesNotMatch(notice().textContent,/не показан/);
 context.searchResponse.sources.anex.failure.code='unknown';render();
 assert.doesNotMatch(notice().textContent,/не ответил вовремя/);
 context.searchResponse={phase:'loading',pending:true,currentInventory:true,providers:{}};
 render();
 assert(!notice().hidden);
 assert.equal(providerReads,0,'without source rows there is no count to display');
 context.searchResponse=partialResponse;
 render();
 assert.equal(providerReads,0,'the public notice does not scan offer sources');
 assert.equal(notice().querySelector('summary strong').textContent,'Получена часть предложений');plain();
 assert.ok(notice().querySelector('[data-action="continue-search"]'),'partial notice offers the action its message names');
 assert.equal(notice().querySelector('[data-action="retry-search"]'),null,'available continuation is not presented as restart');
 notice().querySelector('details').open=true;notice().querySelector('[data-action="continue-search"]').focus();
 context.hotels[0].offers.push({provider:'tourvisor'});render();
 plain();
 assert.equal(notice().querySelector('details').open,true);assert.equal(d.activeElement.dataset.action,'continue-search','progressive repaint preserves the active continuation');
 context.hotels[0].offers.splice(1,1,{provider:'anex'},{provider:'anex'});render();
 plain();
 context.searchResponse.retryRead=true;render();assert.equal(notice().querySelector('[data-action="continue-search"]').textContent,'Проверить результат','uncertain operation retains read-only recovery label');
 context.searchResponse.canContinue=false;render();assert.ok(notice().querySelector('[data-action="retry-search"]'),'exhausted/error recovery keeps the explicit restart');
 context.terminalizeSearchForVerification();render();assert.match(notice().textContent,/Найденные туры сохранены/);assert.doesNotMatch(notice().textContent,/Поиск остановлен/,'entering tour conditions is not attributed to user Stop');
 context.stopSearch();render();assert.match(notice().textContent,/Поиск остановлен/,'explicit Stop remains truthful');
 context.searchResponse={phase:'complete',canContinue:true,providers:{tourvisor:'partial'}};render();notice().querySelector('[data-action="continue-search"]').focus();
 context.searchResponse={phase:'loading',pending:true,providers:{tourvisor:'loading'}};render([]);assert.ok(notice().querySelector('[data-action="stop-search"]'));assert.equal(notice().querySelector('[data-action="continue-search"]'),null);
 const placeholder=d.querySelector('#cards .search-skeleton'),spinner=notice().querySelector('.search-progress-spinner'),stop=d.activeElement;
 assert(placeholder&&spinner);
 const waitingChanges=new dom.window.MutationObserver(()=>{});waitingChanges.observe(notice(),{subtree:true,childList:true});
 for(const progress of [15,30,45,60]){context.searchResponse.message='Получаем предложения · '+progress+'%';render([]);}
 assert.strictEqual(d.querySelector('#cards .search-skeleton'),placeholder,'progress retains the skeleton');
 assert.strictEqual(notice().querySelector('.search-progress-spinner'),spinner,'equivalent progress retains its spinner');
 assert.strictEqual(d.activeElement,stop,'equivalent progress retains the focused element');
 assert.equal(waitingChanges.takeRecords().length,0,'equivalent progress does not replace status markup');waitingChanges.disconnect();
 assert.equal(d.activeElement.dataset.action,'stop-search','continuation keeps keyboard focus on the available pending action');assert.equal(notice().querySelector('h3').textContent,'Ищем туры');plain();
 context.searchResponse.currentInventory=true;render([]);plain();context.hotels=[];
 const cardAction=d.createElement('button');d.body.append(cardAction);cardAction.focus();
 context.searchResponse.currentInventory=false;render();assert.equal(notice().querySelector('details'),null,'previous-run cards leave the initial search status expanded');
 context.searchResponse.currentInventory=true;render();
 assert.equal(notice().querySelector('details').open,false);assert.match(notice().querySelector('summary').textContent,/Туры найдены, поиск продолжается/);
 assert.strictEqual(d.activeElement,cardAction);assert(notice().querySelector('[data-action="stop-search"]'));assert(notice().querySelector('[data-action="edit-search"]'));assert.equal(notice().querySelector('[data-action="retry-search"]'),null);
 const progressDetails=notice().querySelector('details');progressDetails.open=true;
 const stopWhilePartial=progressDetails.querySelector('[data-action="stop-search"]');stopWhilePartial.focus();render();
 assert.strictEqual(notice().querySelector('details'),progressDetails);assert(progressDetails.open);
 assert.strictEqual(d.activeElement,stopWhilePartial,'progress retains the open details and focused action');
 context.searchResponse.providers.anex='error';render();assert.equal(notice().querySelector('details'),null);plain();assert.equal(d.activeElement.dataset.action,'stop-search');
 delete context.searchResponse.providers.anex;render();assert(notice().querySelector('details').open,'a focused action remains visible when the panel becomes compact');assert.equal(d.activeElement.dataset.action,'stop-search');
 context.searchResponse.exactRefresh=true;render();assert.equal(notice().querySelector('details'),null,'a pending exact refresh keeps its full context');
 for(const status of ['unknown','error','partial']){context.searchResponse={phase:'error',pending:false,providers:{tourvisor:status}};render([]);plain();}
 context.searchResponse={phase:'complete',providers:{tourvisor:'complete',anex:'error'}};render();assert.equal(notice().querySelector('summary strong').textContent,'Получены не все предложения');plain();
 context.searchResponse={phase:'complete',pending:false,providers:{tourvisor:'error',anex:'error'},canContinue:true,retryRead:true};
 render([]);
 assert.equal(notice().querySelector('h3').textContent,'Туры не загрузились');
 assert.equal(notice().querySelector('[data-action="continue-search"]').textContent,'Проверить результат');
 assert.equal(d.querySelectorAll('[data-action="continue-search"]').length,1);
 assert.equal(d.querySelector('[data-action="retry-search"]'),null,'retained read must not turn into a fresh supplier start');
 context.searchResponse={phase:'complete',currentInventory:true,canContinue:true,retryRead:true,providers:{tourvisor:'partial'}};
 render([{}]);
 d.querySelector('#search-more [data-action="continue-search"]').focus();
 d.querySelector('#cards').innerHTML='<div class="recovery-empty"><button data-action="continue-search">Проверить результат</button></div>';
 render([]);
 assert.equal(d.querySelectorAll('[data-action="continue-search"]').length,1,'a settled empty result has one recovery action');
 assert.equal(d.activeElement,d.querySelector('#cards button'),'moving recovery into the empty result preserves focus');
 assert.equal(d.activeElement.textContent,'Проверить результат','uncertain submission still recovers by read');
 assert.equal(notice().querySelector('[data-action="edit-search"]').textContent,'Изменить условия');
 d.querySelector('#cards').innerHTML='<div class="recovery-empty"><button data-action="retry-search">Повторить поиск</button></div>';
 context.searchResponse.canContinue=false;render([]);
 assert.equal(d.querySelectorAll('[data-action="retry-search"]').length,1,'retry also belongs to the empty result');
 d.querySelector('#cards').replaceChildren();
 context.searchResponse={phase:'error',providers:{tourvisor:'error'}};render([]);
 assert.equal(notice().querySelector('[data-action="retry-search"]').textContent,'Повторить поиск','without an empty-state action the status owns recovery');
 context.data.live=false;context.searchResponse={phase:'complete',pending:false,canContinue:true,providers:{tourvisor:'partial'},sources:{tourvisor:{offers:4}}};render();assert.equal(notice().querySelector('summary strong').textContent,'Получена часть предложений');plain();
 dom.window.close();console.log('PASS current result status: unified progress, colocated continuation, retained/user-stop distinction, focus and recovery labels; no HTTP');
}
const requestLabels=vm.runInNewContext(`(()=>{${section(app,'const mealLabel=','const matchesMeal=')}return {mealLabel,displayMealLabel,roomLabel};})()`,{String,data:{}});
// Site197 alert presentation must leave the canonical failure and retry policy intact.
{
 const context={data:{live:true}};vm.createContext(context);
 vm.runInContext(section(app,'function offerQuoteErrorText(','function offerDetailBodyHTML('),context);
 const cases=[['offer_expired',false,false,'Срок предложения истёк. Выберите другой тур.'],['offer_unavailable',false,false,'Этот тур больше недоступен. Выберите другой вариант.'],['',true,false,'Не удалось подтвердить этот тур. Выберите другой вариант.'],['price_unknown',false,false,'Итоговая цена выбранного тура не подтверждена. Повторите проверку.'],['network_error',false,false,'Не удалось проверить цену и наличие тура. Повторите проверку.']];
 for(const [code,terminal,unavailable,expected]of cases){const offer=Object.freeze({quoteErrorCode:code,quoteError:'HTTP500 internal<&>',key:'exact-offer',total:199900}),before=JSON.stringify(offer);assert.equal(context.offerQuoteErrorText(offer,terminal,unavailable),expected);assert.equal(JSON.stringify(offer),before);}
 context.data.live=false;assert.equal(context.offerQuoteErrorText({quoteError:'raw'},false,true),'Не удалось подтвердить актуальность тура. Вернитесь к результатам.');
 console.log('PASS quote alert projection: customer recovery text, raw exact failure/amount untouched; no transport');
}
{
 const context={};vm.createContext(context);vm.runInContext(app.match(/^const operatorAssets=[^\n]+/m)[0]+'\n'+section(app,'function cardOperatorLayoutClass(','function minimumOfferSummary('),context);
 for(const [name,expected]of [['ANEX',' logo-operator compact-operator'],['TUI',' compact-operator short-operator'],['Длинный туроператор без логотипа',''],['',''],[null,'']])assert.equal(context.cardOperatorLayoutClass(name),expected);
}
for(const value of ['On Request','on request','  ON REQUEST  ']){
 assert.equal(requestLabels.displayMealLabel({meal:value}),'Питание уточняется');assert.equal(requestLabels.roomLabel({room:value}),'Номер уточняется');
}
assert.equal(requestLabels.mealLabel({meal:'On Request'}),'On Request','raw meal identity remains unchanged');
assert.equal(requestLabels.displayMealLabel({meal:'Upon Request'}),'Upon Request');assert.equal(requestLabels.roomLabel({room:'Request'}),'Request','unconfirmed near matches are not rewritten');
const requestSummary=vm.runInNewContext(`(()=>{${section(app,'function cardOperatorLayoutClass(','function selectionStepsHTML(')}return minimumOfferSummary({key:'request',day:'2026-10-01',returnDay:'2026-10-08',nights:7,flight:'regular',meal:'On Request',room:'On Request',operator:'Operator'});})()`,{
 flightLabel:()=> 'Регулярный',esc:String,dateText:String,nightsText:n=>n+' ночей',displayMealLabel:()=> 'Питание уточняется',icon:()=>'',roomLabel:()=> 'Номер уточняется',operatorBadge:()=>'',operatorAssets:{}
});
const requestSummaryText=requestSummary.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
assert.match(requestSummaryText,/Номер уточняется/);assert.doesNotMatch(requestSummaryText,/Номер Номер уточняется/,'result card does not duplicate the room label');
for(const name of ['andromedaApplicationReceipt','anexApplicationReceipt']){
 const owner=section(app,`function ${name}(`,name==='andromedaApplicationReceipt'?'function openAndromedaVerified(':'function openAnexApplicationPreview(');
 assert.match(owner,/meal:String\(mealLabel\(o\)\|\|''\)/,name+' keeps the raw lead receipt owner');assert.doesNotMatch(owner,/displayMealLabel|roomLabel/,name+' receipt has no presentation projection');
}
const appliedPartyLabel=vm.runInNewContext(
 section(app,'const childAgeText =','const childAgesLabel =')+section(app,'const partyLabel=','function finishFilterPicker()')+'\nappliedPartyLabel'
);
function generatedRootOwner(source){return source.includes('const generatedRootBindings=')?section(source,'const generatedRootBindings=','function renderSummary(){'):'';}
function homeModeOwner(source){return (source.match(/^const homeFormOnly=[^\n]+/m)?.[0]||'')+'\n';}
function owner(source,kind){
 if(kind==='results'){const first=source.includes("let renderedCardLimit=24,renderedCardScope='',renderedResultItems=[],renderedCardEntries=[];")?"let renderedCardLimit=24,renderedCardScope='',renderedResultItems=[],renderedCardEntries=[];":source.includes("let renderedCardLimit=24,renderedCardScope='',renderedResultItems=[];")?"let renderedCardLimit=24,renderedCardScope='',renderedResultItems=[];":source.includes("let renderedCardLimit=24,renderedCardScope='',resultCardObserver=null;")?"let renderedCardLimit=24,renderedCardScope='',resultCardObserver=null;":"let renderedCardLimit=24,renderedCardScope='';";return section(source,'function previewSet(','const photoUrl=')+homeModeOwner(source)+generatedRootOwner(source)+section(source,first,'function syncFilters(')+(source.includes('function resultDeliveryState(')?section(source,'function resultDeliveryState(','function prepareSearchRun('):'');}
 if(kind==='calendar')return generatedRootOwner(source)+section(source,source.includes('function resultCalendarModel(){')?'function resultCalendarModel(){':'function renderCalendarStrip(','function renderActive(');
 const first=source.includes('function offerListInventory(')?'function offerListInventory(':'function renderOfferList(reset=false){';
 const start=source.indexOf(first),end=source.indexOf('function confirmTour(){',start);return end<0?source.slice(start):source.slice(start,end);
}
function observe(source,s){
 const trace=[],nodes=new Map();let ctx;
 const record=(name,...args)=>trace.push([name,...args]);
 const call=(name,fn)=>(...args)=>{record(name,...args);return fn?.(...args);};
 function node(key){
  if(nodes.has(key))return nodes.get(key);
  const classes=new Set();
  const target={id:key==='#anchor'?'hotel-1':key,value:'old',textContent:'old',innerHTML:'<old>',hidden:false,title:'old',open:false,children:[],firstChild:null,childElementCount:0,options:s.optionsCurrent?[{value:''},{value:'2026-10-14'},{value:'2026-10-15'}]:[],dataset:{action:s.noAction?undefined:'offer'},
   contains:x=>!!s.focus&&x===node('#active'),
   closest:()=>s.noAnchor?null:node('#anchor'),
   getBoundingClientRect:()=>({top:key==='#next-anchor'?s.nextTop??130:100}),
   querySelector:selector=>{record('query',key,selector);return s.noFallback?null:node(key+':'+selector);},
   setAttribute:(k,v)=>record('attribute',key,k,v),
   classList:{toggle:(k,v)=>{record('classToggle',key,k,v);v?classes.add(k):classes.delete(k);},contains:k=>classes.has(k)}
  };
  const n=new Proxy(target,{set:(t,k,v)=>{record('write',key,k,v);t[k]=v;return true;}});nodes.set(key,n);return n;
 }
 const search={origin:'Москва<&',country:'4',from:'2026-10-14',to:s.singleDay?'2026-10-14':'2026-10-16',minNights:7,maxNights:10,adults:2,ages:s.ages??[0,17]};
 const items=Array.from({length:s.count??2},(_,i)=>({hotel:{id:i+1},offers:Array.from({length:i===0?s.total??2:1},(_,j)=>({key:`${i}:${j}`}))}));
 ctx={Math,Number,String,Array,Map,Set,WeakMap,WeakSet,JSON,esc,$:node,$$:selector=>[node(selector+'0'),node(selector+'1')],MutationObserver:class{observe(){}takeRecords(){return[];}},
   selectedOffer:null,sameSelectedTourConditions:()=>false,currentRowEntries:new Map(),currentCommonNote:'',currentInventory:null,dateObj:d=>new Date(d+'T12:00:00Z'),state:{search,filters:{meal:['AI']},selectedDate:s.selected?'2026-10-15':'',sort:s.sort||'price',hasSearched:!s.pristine,onlyFavorites:!!s.favorites},
   draft:{...search,ages:s.draftAges??search.ages},appliedPartyLabel,searchEditSession:!!s.draft,filterDraft:!!s.filterDraft,modalType:s.modal||'',inlineSearchPicker:null,data:{scenario:'live',preview:true},operators:['tourvisor','anex'],searchResponse:{key:s.stale?'old':'current',phase:s.phase||'complete',pending:true},
  document:{activeElement:node('#active'),body:node('body'),getElementById:id=>{record('getElementById',id);return s.anchorMissing?null:node('#next-anchor');}},
  CSS:{escape:x=>'escaped-'+x},scrollY:400,window:{scrollTo:call('scrollTo'),...(s.home?{AnyTourPublicConfigV1:{valid:!s.invalidHomeConfig},V2_CONFIG:{search3FormOnly:true}}:{})},
  __items:items,searchKey:call('searchKey',()=> 'current'),clearSearchTimers:call('clearSearchTimers'),sortResultItems:()=>items,resultInventory:()=>{record('results');if(s.inventoryVisits)for(const item of items)record('inventoryItem',item.hotel.id);return {items,total:items.reduce((sum,row)=>sum+row.offers.length,0),ratingCounts:undefined};},
  appliedDestination:call('appliedDestination',()=>source.slice(source.indexOf('function renderResultHeadings('),source.indexOf('function paintResultCards(')).includes('destinationIds')?{kind:'resort',id:9,country:'4',resorts:[],hotelIds:[]}:{kind:'resort',id:9}),destinationIds:()=>[],destinationLabel:call('destinationLabel',()=> 'Кемер'),countryNames:{'4':'Турция'},
  dateText:call('dateText',d=>'date:'+d),dateLong:call('dateLong',d=>'long:'+d),rangeText:call('rangeText',(a,b)=>a+' — '+b),durationText:call('durationText',()=> '7–10 ночей'),guestsText:call('guestsText',()=> '2 взрослых · дети 0/17'),departureScopeText:call('departureScopeText',()=> 'даты поиска'),departureScopeValue:call('departureScopeValue',()=>s.selected?ctx.dateText('2026-10-15'):ctx.rangeText(search.from,search.to)),
  responseFor:call('responseFor',()=>({phase:s.phase||'complete'})),hotelCountText:call('hotelCountText',n=>n+' отелей'),
  cardHTML:call('cardHTML',r=>`<card id="${r.hotel.id}">${r.offers.length}</card>`),emptyResultsHTML:call('emptyResultsHTML',()=>'<empty>'),
  focusReference:call('focusReference',()=>({selector:'#old',top:17})),restoreFocus:call('restoreFocus'),
  resultCalendar:{hotels:[{id:9}],observations:[{day:'2026-10-14',price:12}],phase:s.phase||'complete'},hotels:[{id:1,name:'Hotel<&',resort:'Кемер'}],
  addDays:call('addDays',d=>new Date(Date.parse(d)+86400000).toISOString().slice(0,10)),
  calendarMinimum:call('calendarMinimum',day=>s.prices?.[Number(day.slice(-2))-14]??null),
  calendarSourceLabel:call('calendarSourceLabel',()=> 'Найденные цены'),calendarScope:call('calendarScope',()=>({destination:'Кемер',filters:s.noFilters?[]:['meal']})),money:call('money',n=>n+' ₽'),
  catalogReady:false,urlStateHydrated:false,catalogError:"",publicUrlFailure:null,
  optionalShortlistEnabled:!!s.shortlist,innerWidth:s.mobile?390:1280,
  offerView:{id:1,departure:s.departure||'',flight:s.flight||'',room:s.room||'',meal:s.meal||'',sort:s.sort||'price',open:['r1-AI'],limits:{'r1-AI':s.groupLimit??4}},
  offerRefinementFields:['departure','flight','room','meal'],mealNames:{AI:'Всё включено'},comparisonQuotes:[{key:'old'}]
 };
 for(const name of ['renderFilters','updateFacetCounts','syncFilterResetState','updateDrawerPreview','updateBudgetPreview','updateMealCounts','updateMealPicker','renderCalendarStrip','renderActive','updateNav','renderSummary','updateURL','renderSearchStatus','loadResultCalendar','refreshEmptyCalendarContext','renderOfferRefinements','renderTourComparison','rememberUIRoute'])ctx[name]=call(name);
 ctx.renderActive=()=>record('renderActive');
 ctx.updateDrawerPreview=count=>count===undefined?record('updateDrawerPreview'):record('updateDrawerPreview',count);
 ctx.syncResultSortControls=call('syncResultSortControls');
 ctx.renderCalendarStrip=inventory=>{if(inventory)assert.strictEqual(inventory,items,'calendar can reuse the exact current result inventory');record('renderCalendarStrip');};
 const offers=s.empty?[]:Array.from({length:8},(_,i)=>({key:'o'+i,day:i%2?'2026-10-15':'2026-10-14',returnDay:i%2?'2026-10-22':'2026-10-21',nights:i%2?7:8,total:i%3?100000+i:100000,room:i%2?'r2':'r1',meal:i%3?'AI':'BB',flight:i%2?'regular':'charter',operator:'Operator<&'}));
 ctx.hotelOffers=call('hotelOffers',()=>offers);
 ctx.offerGroupKey=call('offerGroupKey',o=>o.room+'-'+o.meal);
 ctx.offerRefinementLabel=call('offerRefinementLabel',(field,value)=>field+':'+value);
 for(const name of ['flightLabel','offerSearchContext','offerCountText','nightsText','operatorBadge','offerMetaNote','offerActionLabel','icon','mealLabel','offerRefinementRecovery'])ctx[name]=call(name,v=>name+':'+(v?.key??v?.operator??v?.meal??v??''));
 ctx.operatorLabel=name=>name;ctx.displayMealLabel=o=>Object.keys(o).length===1?o.meal||'Питание уточняется':ctx.mealLabel(o);ctx.roomLabel=o=>o.room||'Номер уточняется';
 ctx.listingPriceText=(o,total)=>ctx.money(total);
 ctx.unconfirmedOfferQuote=()=>'';
 ctx.unknownInfantCharge=()=>false;
 ctx.sharedOfferNote=call('sharedOfferNote',()=>s.shared?'Общее примечание':'');
 ctx.byId=id=>node('#'+id);
 ctx.paintGeneratedRoots=(container,entries)=>{container.innerHTML=entries.map(entry=>entry.markup).join('');};
 ctx.appendGeneratedRoots=(container,entries)=>{container.innerHTML+=entries.map(entry=>entry.markup).join('');};
 // DOM identities are represented as stable names in collaborator traces.
 for(const name of ['focusReference','restoreFocus'])ctx[name]=(...args)=>{record(name,...args.map(x=>x?.id||x));return name==='focusReference'?{selector:'#old',top:17}:undefined;};
 // The optimized bulk port supplies the same price sequence to this DOM owner.
 // The real bulk algorithm is characterized in calendar-inventory.cjs.
 ctx.calendarMinimums=(days,options,observations)=>days.map(day=>ctx.calendarMinimum(day,options,observations));
 ctx.setComparisonQuotes=value=>{ctx.comparisonQuotes=value;};
 const destinationNameOwner=s.kind==='results'&&source.includes('function appliedDestinationNameHTML(')?section(source,'function appliedDestinationNameHTML(','function collapseSearch('):'';
 const observedOwner=destinationNameOwner+owner(source,s.kind);
 if(observedOwner.includes('offerView.mode'))ctx.offerView.mode='list';
  ctx.partyLabel=()=> '2 взрослых';ctx.shortAmount=n=>String(n);
  node('#calendar-selected-date').parentElement=node('#calendar-selection');
 vm.createContext(ctx);vm.runInContext(section(app,'const dayFormatter=','const money =')+'\n'+app.match(/^const formatDate=[^\n]+/m)[0]+'\n'+app.match(/^const departureRangeText=[^\n]+/m)[0],ctx);vm.runInContext(observedOwner,ctx);
 // Compare the fully expanded price strip to the historical data oracle.
 // The compact summary and its toggle are exercised by the canonical browser route.
 if(s.kind==='calendar'&&s.singleDay&&!s.mobile&&observedOwner.includes("let expandedResultCalendarDay=")){
  vm.runInContext('expandedResultCalendarDay=state.search.from;',ctx);
  ctx.syncSingleDayCalendarSummary=()=>{};
 }
 if(observedOwner.includes('appendGeneratedRoots(cards,entries,more)'))ctx.appendGeneratedRoots=(container,entries)=>record('appendGeneratedRoots',entries.length);
 if(s.kind==='results'){
  if(s.sameScope)vm.runInContext("renderedCardScope=JSON.stringify([state.search,state.filters,state.selectedDate,state.sort,state.onlyFavorites,data.scenario]);renderedCardLimit=48;",ctx);
  ctx.renderResults({keepFilters:!!s.keepFilters});
  if(s.reorder){
   const count=name=>trace.filter(entry=>entry[0]===name).length;
   const sort=()=>{trace.length=0;ctx.renderResults({keepFilters:true,reorderOnly:true});};
   ctx.state.sort='rating';sort();
   for(const name of ['results','renderCalendarStrip','updateFacetCounts','renderSearchStatus'])assert.equal(count(name),0,name+' is independent of display order');
   assert.equal(count('syncResultSortControls'),1);
   assert.equal(count('updateURL'),1);
   assert(count('cardHTML')>0,'the sort paints the current cards');
   ctx.hotels=[...ctx.hotels];ctx.state.sort='price';sort();
   assert.equal(count('results'),1,'new source inventory is collected before sorting');
   assert.equal(count('renderCalendarStrip'),1);
   ctx.filterDraft={};ctx.state.sort='rating';sort();
   assert.equal(count('results'),1,'an open draft keeps its full refresh path');
   assert.equal(count('updateDrawerPreview'),1);
  }
  if(s.emptyProgressive){
   Object.assign(ctx,{updateSearchUI:call('updateSearchUI'),refreshCalendarPrices:call('refreshCalendarPrices'),renderGallery:call('renderGallery')});
   ctx.emptyResultsHTML=call('emptyResultsHTML',()=>ctx.searchResponse.pending?'<empty loading>':'<empty complete>');
   const handlers=resultHandlers(ctx);
   const event=type=>handlers.afterEvent({type},ctx.searchResponse);
   const count=name=>trace.filter(entry=>entry[0]===name).length;
   ctx.hotels=[];ctx.searchResponse={key:'current',pending:true,phase:'loading'};trace.length=0;
   event('loading');assert.equal(count('results'),1);
   ctx.hotels=[];event('results');
   assert.equal(count('results'),1,'a pending empty snapshot keeps the current inventory');
   assert.equal(count('renderCalendarStrip'),1);
   assert(ctx.searchResponse.currentInventory);
   ctx.searchResponse.pending=false;ctx.searchResponse.phase='complete';
   event('complete');
   assert.equal(count('results'),1,'terminal empty delivery does not repeat inventory/layout work');
   assert.equal(node('#cards').innerHTML,'<empty complete>','terminal empty delivery paints recovery');
   items.push({hotel:{id:3},offers:[{key:'first'}]});ctx.hotels=[items[0].hotel];event('results');
   assert.equal(count('results'),2,'a late canonical profile paints its first card immediately');
   assert.equal(node('#cards').innerHTML,'<card id="3">1</card>');
   items.length=0;ctx.hotels=[];ctx.searchResponse.pending=true;event('results');
   assert.equal(count('results'),3,'an empty snapshot clears a previously populated inventory');
   ctx.inlineSearchPicker={type:'budget'};ctx.hotels=[];event('results');
   assert.equal(count('results'),4,'an open picker retains its existing update path');
  }
  if(s.collapsedResults){
   Object.assign(ctx,{updateSearchUI:call('updateSearchUI'),updateCompactSearch:call('updateCompactSearch'),
    refreshCalendarPrices:call('refreshCalendarPrices'),renderGallery:call('renderGallery'),
    catalogReady:true,urlStateHydrated:true,catalogError:'',publicUrlFailure:null});
   ctx.data.live=true;node('#search-form').hidden=true;
   const wrapper=node('#messenger-return button[form="search-form"]'),lookup=ctx.$;
   let retainedSubmit=false;
   ctx.$=selector=>selector===wrapper.id&&!retainedSubmit?null:lookup(selector);
   const frames=[];
   ctx.compactSearchFrame=0;
   ctx.requestAnimationFrame=callback=>frames.push(callback);
   vm.runInContext(section(source,'function scheduleCompactSearch()', 'if(!homeFormOnly){\naddEventListener'),ctx);
   const handlers=resultHandlers(ctx);
   const receive=(type='results')=>{
    trace.length=0;
    handlers.afterEvent({type},ctx.searchResponse);
    return trace.map(row=>row[0]);
   };
   const simple=receive();
   for(const name of ['results','renderCalendarStrip','renderFilters'])assert(simple.includes(name),name+' is still refreshed');
   assert(!simple.includes('updateCompactSearch'),'do not measure the sticky bar during a card write');
   receive();
   assert.equal(frames.length,1,'coalesce two updates before paint');
   frames.shift()();
   assert.equal(trace.filter(row=>row[0]==='updateCompactSearch').length,1,'the sticky bar is measured on the next frame');
   assert(!simple.includes('updateSearchUI'),'ordinary live inventory does not rewrite a hidden draft');
   ctx.innerWidth=430;
   const closedMobile=receive();
   assert(closedMobile.includes('cardHTML'),'the closed mobile drawer does not delay cards');
   assert(!closedMobile.includes('renderFilters'),'the closed mobile drawer postpones facet presentation');
   assert.equal(frames.length,1);frames.shift()();
   ctx.filterDraft={};
   const openMobile=receive();
   assert(openMobile.includes('renderFilters'),'progressive results refresh the open mobile drawer');
   assert(openMobile.includes('updateDrawerPreview'),'the open drawer keeps its current matching count');
   ctx.filterDraft=null;
   ctx.innerWidth=1280;
   for(const [name,open,close] of [
    ['open form',()=>{node('#search-form').hidden=false;},()=>{node('#search-form').hidden=true;}],
    ['edited form',()=>{ctx.searchEditSession={};},()=>{ctx.searchEditSession=null;}],
    ['filter drawer',()=>{ctx.filterDraft={};},()=>{ctx.filterDraft=null;}],
    ['date modal',()=>{ctx.modalType='dates';},()=>{ctx.modalType='';}],
    ['inline picker',()=>{ctx.inlineSearchPicker={type:'budget'};},()=>{ctx.inlineSearchPicker=null;}],
    ['selected tariff',()=>{ctx.selectedOffer={key:'selected'};},()=>{ctx.selectedOffer=null;}],
    ['exact refresh',()=>{ctx.searchResponse.exactRefresh=true;},()=>{ctx.searchResponse.exactRefresh=false;}],
    ['catalog hydration',()=>{ctx.urlStateHydrated=false;},()=>{ctx.urlStateHydrated=true;}],
    ['catalog failure',()=>{ctx.catalogError='fixture';},()=>{ctx.catalogError='';}],
    ['messenger return',()=>{retainedSubmit=true;},()=>{retainedSubmit=false;}],
    ['review mode',()=>{ctx.data.live=false;},()=>{ctx.data.live=true;}]
   ]){
    open();const updated=receive();assert(updated.includes('updateSearchUI'),name+' preserves the form owner');
    assert(!updated.includes('updateCompactSearch'),name+' uses the full form owner');
    assert.equal(frames.length,0,name+' does not schedule another measurement');close();
   }
   assert(receive('loading').includes('updateSearchUI'),'search start still refreshes the form');
  }
  if(s.progressive){
   Object.assign(ctx,{updateSearchUI:call('updateSearchUI'),refreshCalendarPrices:call('refreshCalendarPrices'),renderGallery:call('renderGallery')});
   // Both retained arrow and current method syntax share this named owner boundary.
   const handlers=resultHandlers(ctx);
   const event=type=>handlers.afterEvent({type},ctx.searchResponse);
   const count=name=>trace.filter(entry=>entry[0]===name).length;
   ctx.searchResponse={key:'current',pending:true};trace.length=0;
   event('loading');event('provider');event('provider');event('provider');handlers.afterStart(ctx.searchResponse);event('progress');
   assert.equal(count('results'),1,'synchronous loading followed by statuses and afterStart only lays out the initial scope once');
   assert.equal(count('renderSearchStatus'),5,'each pending source/progress update reaches its status owner');
   items.push({hotel:{id:3},offers:[{key:'third'}]});event('results');assert(ctx.searchResponse.currentInventory);
   assert.equal(count('results'),2,'incoming inventory is visible during its own event');
   event('provider');assert.equal(count('results'),2);assert.equal(trace.at(-1)[0],'renderSearchStatus');assert.equal(trace.at(-1)[2],4,'the status receives the updated filtered offer total');
   ctx.modalType='dates';event('progress');assert.equal(count('results'),2);assert.equal(count('refreshCalendarPrices'),1,'the open result date picker follows pending progress');
   ctx.searchEditSession=true;event('provider');
   assert.equal(count('results'),2,'an edited form retains the existing inventory');assert.equal(count('refreshCalendarPrices'),2,'active date/draft refresh is preserved');
   ctx.modalType='';ctx.searchEditSession=false;
   for(const type of ['complete','error','coverage-gap','loading']){ctx.searchResponse.pending=type==='loading';event(type);}
   assert.equal(count('results'),6,'terminal messages, coverage changes and renewed loading keep their full presentation');
   ctx.searchResponse={key:'current',pending:true};handlers.afterStart(ctx.searchResponse);assert.equal(count('results'),7,'a caller that has not synchronously emitted loading gets its initial layout');
   Object.assign(ctx.searchResponse,{pending:false,phase:'complete',currentInventory:true});
   const visibleResultStatus=count('renderSearchStatus');event('complete');
   assert.equal(count('results'),7,'completion of a populated search reuses the rendered inventory');
   assert.equal(count('renderSearchStatus'),visibleResultStatus+1,'completion still paints source status and continuation');
   ctx.searchResponse.exactRefresh=true;event('complete');assert.equal(count('results'),8,'exact refresh keeps full presentation');
   ctx.searchResponse.exactRefresh=false;ctx.selectedOffer={key:'checked'};event('complete');assert.equal(count('results'),9,'a selected tour keeps the existing refresh path');
   ctx.selectedOffer=null;ctx.filterDraft=true;event('complete');assert.equal(count('results'),10,'an open filter draft keeps its preview refresh');
  }
 }else if(s.kind==='calendar')ctx.renderCalendarStrip();else ctx.renderOfferList(!!s.reset);
 let retainedIdentity=null;
 if(s.paginate||s.paginateAll){
  trace.length=0;
  const more=()=>{if(observedOwner.includes('function renderMoreResultCards(){'))ctx.renderMoreResultCards();else vm.runInContext('renderedCardLimit+=24;renderResults({keepFilters:true});',ctx);};
  if(observedOwner.includes('renderedResultItems'))retainedIdentity=vm.runInContext('renderedResultItems===__items',ctx);
  if(s.paginateAll)while(vm.runInContext('renderedCardLimit',ctx)<(s.count??0))more();else more();
 }
 const dom=[...nodes].map(([key,n])=>[key,{value:n.value,textContent:n.textContent,innerHTML:n.innerHTML,hidden:n.hidden,title:n.title,open:n.open}]);
 return copy({trace,dom,state:ctx.state,response:ctx.searchResponse,view:ctx.offerView,comparisonQuotes:ctx.comparisonQuotes,
  cards:s.kind==='results'?vm.runInContext('({limit:renderedCardLimit,scope:renderedCardScope})',ctx):null,...(s.paginate||s.paginateAll?{retainedIdentity}:{})});
}
const scenarios=[];const add=(name,s)=>scenarios.push({name,...s});
for(const draft of [false,true])for(const keepFilters of [false,true])for(const modal of ['', 'budget','meals'])for(const filterDraft of [false,true])add(`filter:${draft}:${keepFilters}:${modal}:${filterDraft}`,{kind:'results',draft,keepFilters,modal,filterDraft});
for(const count of [0,1,2,25,49])for(const pristine of [false,true])for(const phase of ['error','complete'])add(`results:${count}:${pristine}:${phase}`,{kind:'results',count,pristine,phase,selected:true,stale:true});
for(const sameScope of [false,true])for(const focus of [false,true])for(const variant of ['normal','noAnchor','noAction','anchorMissing','noFallback'])add(`focus:${sameScope}:${focus}:${variant}`,{kind:'results',count:49,sameScope,focus,[variant]:true});
for(const total of [1,2,4,5,11,12,14,21,22,24,25])add('plural:'+total,{kind:'results',count:1,total});
for(const phase of ['loading','error','partial','complete'])for(const prices of [[null,null,null],[100,100,100],[100,null,250]])for(const selected of [false,true])add(`calendar:${phase}:${prices}:${selected}`,{kind:'calendar',phase,prices,selected});
add('one date no filters',{kind:'calendar',singleDay:true,noFilters:true,prices:[120]});
for(const shortlist of [false,true])for(const sort of ['date','price'])for(const reset of [false,true])for(const filters of [{},{departure:'2026-10-14'},{flight:'regular',room:'r2',meal:'AI'},{departure:'missing',flight:'charter',room:'missing',meal:'BB'}])add(`offers:${shortlist}:${sort}:${reset}:${JSON.stringify(filters)}`,{kind:'offers',shortlist,sort,reset,...filters});
add('empty offers',{kind:'offers',empty:true,reset:true});add('shared note mobile',{kind:'offers',shared:true,mobile:true});
function records(source,groupLimit=4){return scenarios.map(s=>({name:s.name,result:observe(source,{...s,groupLimit})}));}
const i=process.argv.indexOf('--compare');
// O29 changes only two pure-work traces. Keep the original oracle and compare
// every retained DOM/state write and every other collaborator. The comparison
// removal below explicitly projects the verified historical oracle.
const groupStart=cold.indexOf(' const groups=[],byKey=new Map();'),groupEnd=cold.indexOf('\n return {h,all,filtered,groups,sorted};',groupStart);
assert(groupStart>=0&&groupEnd>groupStart,'current grouping boundary');
const oldGrouping=' const groups=[...new Set(sorted.map(offerGroupKey))].map(key=>({key,offers:sorted.filter(o=>offerGroupKey(o)===key)}));';
let oldCold=(cold.slice(0,groupStart)+oldGrouping+cold.slice(groupEnd))
 .replace(" const commonNote=groups.length?sharedOfferNote(all):'';\n"," const commonNote='';\n")
 .replace('  const entries=offers.slice(0,limit).map(o=>offerRowEntry(o,commonNote));','  const groupNote=sharedOfferNote(all),entries=offers.slice(0,limit).map(o=>offerRowEntry(o,groupNote));')
 .replace("offerListInventory(offerView.mode!=='compare'||reset)",'offerListInventory()');
// Reconstruct the prior raw presentation only for the historical oracle.
// Runtime filtering/grouping still keeps these exact raw values; the current
// owner changes only the labels shown for the confirmed On Request sentinel.
oldCold=oldCold
 .replace("$('.offer-list-context p').textContent=`", "$('.offer-list-context p').textContent=`${inventory.h.name} · ")
 .replace("function offerRefinementLabel(field,value){return field==='departure'?dateText(value):field==='flight'?flightLabel({flight:value}):field==='meal'?displayMealLabel({meal:value}):field==='room'?roomLabel({room:value}):value;}","function offerRefinementLabel(field,value){return field==='departure'?dateText(value):field==='flight'?flightLabel({flight:value}):field==='meal'?value:value;}")
 .replaceAll('displayMealLabel(o)','mealLabel(o)').replaceAll('roomLabel(o)','o.room')
 .replace("offerView.room?roomLabel({room:offerView.room}):''","offerView.room")
 .replace("displayMealLabel({meal:typeof mealName==='string'?mealName:offerView.meal})","mealNames[offerView.meal]||offerView.meal")
 .replaceAll('roomLabel(group.offers[0])','group.offers[0].room')
 .replaceAll('displayMealLabel(group.offers[0])','mealLabel(group.offers[0])');
const scopeStart=oldCold.indexOf('function offerGroupScope('),scopeEnd=oldCold.indexOf('function offerRowEntry(',scopeStart);
if(scopeStart>=0){
 assert(scopeEnd>scopeStart,'current heading scope boundary');
 oldCold=(oldCold.slice(0,scopeStart)+oldCold.slice(scopeEnd))
  .replace('${offerGroupScope(offers)}</small>','${[...new Set(offers.map(o=>nightsText(o.nights)))].join(\' / \')} · ${[...new Set(offers.map(o=>o.day))].length===1?dateText(first.day):\'Вылеты \'+rangeText([...offers].sort((a,b)=>a.day.localeCompare(b.day))[0].day,[...offers].sort((a,b)=>a.day.localeCompare(b.day)).at(-1).day)}</small>');
}
// Normalize only observations of the explicitly removed comparison feature.
// The reduced historical digest below is derived from the verified 7a4e93b
// baseline (which passed the original e76ff507 oracle), never from new output.
const retiredNodes=new Set(['#modal','#offer-comparison-dates','[data-action="offer-view"]0','[data-action="offer-view"]1']);
const stripComparisonAction=html=>html.replace(/<button class="text-button compare-tour-link" data-action="compare-tour" data-key="[^"]*">Сравнить на эти даты<\/button>/g,'');
function visibleRecords(rows){return rows.map((row,index)=>{
 if(scenarios[index].kind!=='offers')return {...row,result:{...row.result,trace:row.result.trace.map(call=>call[0]==='updateMealPicker'?call.slice(0,1):call)}};
 const {comparisonQuotes,...result}=row.result,{mode,...view}=result.view,groups=result.dom.filter(([key])=>key.startsWith('#group-'));
 const list=result.dom.find(([key])=>key==='#all-offers-list');let listHTML=list?.[1].innerHTML||'';
 for(const [key,dom] of groups){const id=key.slice(1),needle=new RegExp(`(<div id="${id.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}" class="offer-group-body"[^>]*>)(</div>)`);listHTML=listHTML.replace(needle,`$1${dom.innerHTML}$2`);}
 const listWrite=result.trace.find(call=>call[0]==='write'&&call[1]==='#all-offers-list'&&call[2]==='innerHTML');
 const trace=result.trace.filter(call=>call[0]!=='offerGroupKey'&&call[0]!=='sharedOfferNote'&&!retiredNodes.has(call[1])&&!(call[0]==='write'&&(call[1]==='#all-offers-list'||String(call[1]).startsWith('#group-')))).map(call=>call[0]==='renderOfferRefinements'?call.slice(0,2):call);
 if(listWrite)trace.push([...listWrite.slice(0,3),stripComparisonAction(listHTML)]);
 return {...row,result:{...result,view,dom:result.dom.filter(([key])=>!retiredNodes.has(key)&&!key.startsWith('#group-')).map(([key,dom])=>[key,{...dom,innerHTML:stripComparisonAction(key==='#all-offers-list'?listHTML:dom.innerHTML)}]),trace}};
 });}
const actual=visibleRecords(records(source)),digest=crypto.createHash('sha256').update(JSON.stringify(actual)).digest('hex');
// Historical presentation from installed source7691cc4, preserved as an input.
// Whole Site185 approval changes only headings/calendar units in this harness;
// all data, state, inventory, pagination and other DOM observations stay pinned.
const historicalHeading="function renderResultHeadings(items,total,pristine){\n $('#results').classList.toggle('results-pristine',pristine);document.body.classList.toggle('results-pristine-active',pristine);\n $('#compact-route').textContent=`${state.search.origin} → ${destinationLabel(appliedDestination())}`;\n $('#compact-details').textContent=`Вылет ${rangeText(state.search.from,state.search.to)} · ${durationText()} · ${partyLabel(state.search)}`;\n\n $('#route-label').textContent=`${esc(state.search.origin)} → ${esc(countryNames[state.search.country]||'')} · ${departureScopeText()}`;\n $('#results-title').textContent=pristine?'Ваш следующий отдых':state.onlyFavorites?'Ваши избранные отели':`Отели и туры · ${countryNames[state.search.country]||'Выберите направление'}`;\n const failed=!pristine&&!items.length&&responseFor(state.search).phase==='error';\n $('#results-summary').textContent=pristine?'Задайте направление, даты и состав туристов — предложения появятся после поиска.':failed?`Результаты не получены · ${durationText()} · ${guestsText()}`:`${hotelCountText(items.length)} · ${total} ${total%10===1&&total%100!==11?'вариант':total%10>=2&&total%10<=4&&(total%100<12||total%100>14)?'варианта':'вариантов'} тура`;\n const canSort=items.length>1;$('.sort-label').hidden=!canSort;$('.mobile-sort').hidden=!canSort;\n}";
const historicalCalendar="function renderCalendarStrip(){\n const refreshBase=resultCalendar.refreshBase===true;resultCalendar.refreshBase=false;\n loadResultCalendar();\n if(refreshBase)prepareResultCalendarBase();\n const model=resultCalendarModel(),{s,source,scope}=model;\n $('#calendar-units').textContent=`От, тыс. ₽ · весь тур за ${partyLabel(s)}`;\n const monthName=day=>dateObj(day).toLocaleDateString('ru-RU',{month:'long',timeZone:'UTC'}),fromYear=s.from.slice(0,4),toYear=s.to.slice(0,4);\n const monthRange=s.from.slice(0,7)===s.to.slice(0,7)?`${monthName(s.from)} ${fromYear}`:fromYear===toYear?`${monthName(s.from)} — ${monthName(s.to)} ${toYear}`:`${monthName(s.from)} ${fromYear} — ${monthName(s.to)} ${toYear}`;\n $('#calendar-month-label').textContent=monthRange.charAt(0).toLocaleUpperCase('ru-RU')+monthRange.slice(1);\n $('#calendar-caption').textContent=source;$('#calendar-caption').title=`${scope.destination} · ${guestsText(s)} · ${durationText(s)}${scope.filters.length?' · с выбранными фильтрами':''}`;\n const strip=$('#price-strip');strip.setAttribute('aria-busy',String(resultCalendar.phase==='loading'));\n paintCalendarStrip(strip,calendarStripEntries(model));\n const minimumDay=model.days[model.prices.indexOf(model.min)];\n $('#calendar-minimum-legend').textContent=Number.isFinite(model.min)?`Минимум: ${dateText(minimumDay)} · ${money(model.min)}`:'';\n $('#calendar-minimum-legend').hidden=!Number.isFinite(model.min);\n $('#calendar-selected-date').textContent=state.selectedDate?`Вылет ${dateLong(state.selectedDate)}`:'';\n $('#calendar-selected-date').parentElement.hidden=!state.selectedDate;\n $('#clear-date').hidden=!state.selectedDate;\n refreshEmptyCalendarContext();\n}";
const historicalSource=source.replace(section(source,'function renderResultHeadings(','function paintResultCards('),()=>historicalHeading+'\n').replace(section(source,'function renderCalendarStrip(','function renderActive('),()=>historicalCalendar+'\n');
// Preserve the original artificial one-row group cap for the pinned digest.
// Compare the full DOM and trace at the actual four-row starting depth.
// The mixed-group pagination sequence has an independent inventory regression.
const oldPage=` const visibleKeys=new Set(groups.flatMap(({key,offers})=>offers.slice(0,offerView.limits[key]||4).map(o=>o.key)));
 const entries=sorted.filter(o=>visibleKeys.has(o.key)).map(o=>{let entry=currentRowEntries.get(o.key);if(!entry){entry=offerRowEntry(o,commonNote);currentRowEntries.set(o.key,entry);}return entry;});
 for(const group of groups){const limit=offerView.limits[group.key]||4;if(group.offers.length>limit)entries.push({offerKey:'more-'+group.key,markup:\`<button class="text-button group-more" data-action="group-more" data-value="\${esc(group.key)}">Ещё варианты: \${esc(roomLabel(group.offers[0]))}, \${esc(mealLabel(group.offers[0]))} (\${group.offers.length-limit}) \${icon('arrow')}</button>\`});}
`;
oldCold=oldCold.replace(section(oldCold,' let visible=0,nextGroup;', " const host=$('#all-offers-list');"),()=>oldPage);
const priorSource=historicalSource.replace(section(cold,'function offerListInventory(','function mountOfferList('),()=>section(oldCold,'function offerListInventory(','function mountOfferList('));
const baseline=visibleRecords(records(priorSource));
const baselineDigest=crypto.createHash('sha256').update(JSON.stringify(visibleRecords(records(priorSource,1)))).digest('hex');
assert.equal(baselineDigest,'c0e286c389ad802506a675500cfd7ce6f684de941c9674309ab141d357c4fd24','unchanged historical result/calendar/list oracle');
const headingNodes=new Set(['#compact-route','#compact-details','#compact-search .secondary[data-action="top"]','#route-label','#results-title','#results-summary','.sort-label','.mobile-sort']);
function stableObservations(rows){return rows.map((row,index)=>{
 const r=copy(row.result),scenario=scenarios[index];
 if(scenario.kind==='offers'){
  // The dialog title owns the hotel name. Only the historical context line
  // repeated it. Check the exact prefix before comparing the full remaining text.
  const selector='.offer-list-context p',prefix='Hotel<& · ';
  const context=r.dom.find(([key])=>key===selector)[1];
  const write=r.trace.find(c=>c[0]==='write'&&c[1]===selector&&c[2]==='textContent');
  assert.equal(write[3],context.textContent);
  assert.equal(context.textContent.includes('Hotel<&'),rows===baseline);
  if(rows===baseline){
   assert.ok(context.textContent.startsWith(prefix));
   write[3]=context.textContent=context.textContent.slice(prefix.length);
  }
 }
 if(scenario.kind==='results'&&!scenario.draft){
  const begin=r.trace.findIndex(c=>c[0]==='classToggle'&&c[1]==='#results'&&c[2]==='results-pristine'),end=r.trace.findIndex(c=>c[0]==='write'&&c[1]==='.mobile-sort'&&c[2]==='hidden');
  assert(begin>=0&&end>begin,'isolated presentation heading boundary');
  r.trace.splice(begin,end-begin+1);r.dom=r.dom.filter(([key])=>!headingNodes.has(key));
 }
 if(scenario.kind==='calendar'){
  for(const c of r.trace)if(c[0]==='write'&&c[1]==='#calendar-units'&&c[2]==='textContent')c[3]='approved whole-tour unit label';
  for(const [key,n]of r.dom)if(key==='#calendar-units')n.textContent='approved whole-tour unit label';
  // The new mobile disclosure is separately exercised by the actual calendar
  // runner. Preserve this historical price/data oracle and remove only its
  // explicitly new display nodes; every price/date/state observation remains.
  // The selected day replaces the global legend with its own amount. Keep
  // comparing every strip price, source, legend value and selected state.
  const nodes=new Map(r.dom),selected=nodes.get('#calendar-selected-date'),legend=nodes.get('#calendar-minimum-legend');
  assert.equal(nodes.get('#calendar-selection').hidden,!scenario.selected);
  if(scenario.selected){
   const amount=scenario.prices[1];
   assert.equal(selected.textContent,rows===baseline?'Вылет long:2026-10-15':amount===null?'':'От '+amount+' ₽');
   if(rows===actual)assert.equal(legend.hidden,true);
   const writes=r.trace.filter(c=>c[0]==='write'&&c[1]==='#calendar-minimum-legend'&&c[2]==='hidden');
   assert.equal(writes.length,rows===baseline?1:2);
   if(rows===actual){
    const extra=r.trace.indexOf(writes[1]);
    if(amount!==null)assert.deepEqual(r.trace[extra+1],['money',amount]);
    r.trace.splice(extra,amount===null?1:2);
   }
   legend.hidden=writes[0][3];
   r.trace=r.trace.filter(c=>!(c[0]==='dateLong'&&c[1]==='2026-10-15'));
  }else assert.equal(selected.textContent,'');
  const disclosureNodes=new Set(['#calendar-selection','#calendar-selected-date','.result-calendar-disclosure','#calendar-preview','#price-calendar .result-date-heading','#price-calendar','#result-calendar-range']);
  r.trace=r.trace.filter(c=>!disclosureNodes.has(c[1]));r.dom=r.dom.filter(([key])=>!disclosureNodes.has(key));
 }
 return {...row,result:r};
});}
assert.deepEqual(stableObservations(actual),stableObservations(baseline),'only heading, unit and selected-day presentation may change');
for(const [index,row]of actual.entries()){
 const scenario=scenarios[index];if(scenario.kind!=='results'||scenario.draft)continue;
 const nodes=new Map(row.result.dom),day=scenario.selected?'date:2026-10-15':'2026-10-14 — 2026-10-16';
 assert.equal(nodes.get('#compact-route').textContent,'Москва<& → Турция');
 assert.equal(nodes.get('#compact-route').title,'Москва<& → Кемер');
 assert.equal(nodes.get('#compact-details').textContent,'Вылет '+day+' · 7–10 ночей · 2 взр. · 2 реб. (до года, 17 лет)');
 assert.equal(nodes.get('#results-title').textContent,scenario.pristine?'Ваш следующий отдых':'Отели и туры');
 assert(row.result.trace.some(c=>c[0]==='attribute'&&c[1]==='#compact-search .secondary[data-action="top"]'&&c[2]==='aria-label'&&c[3]==='Изменить поиск: Москва<& → Кемер'));
}
if(i>=0){
 const coldIndex=process.argv.indexOf('--compare-offer-list');
 const reference=fs.readFileSync(process.argv[i+1],'utf8')+(coldIndex>=0?'\n'+section(fs.readFileSync(process.argv[coldIndex+1],'utf8'),'function offerListInventory(','function mountOfferList('):'');
 assert.deepEqual(actual,visibleRecords(records(reference)),'before/after retained result/calendar/offer-list observations');
}
const original=actual.find(r=>r.name==='filter:true:false::false').result;
assert(!original.trace.some(x=>['results','updateURL','cardHTML'].includes(x[0])),'editing form preserves cards and URL');
const changed=mutated=>JSON.stringify(visibleRecords(records(mutated)))!==JSON.stringify(actual);
assert(changed(source.replaceAll('if(searchEditSession){','if(false&&searchEditSession){')),'draft guard mutation detected');
assert(changed(source.replaceAll('renderedCardLimit=24;','renderedCardLimit=25;')),'card reset mutation detected');
assert(changed(source.replace('!offerView.departure||o.day===offerView.departure', 'true||o.day===offerView.departure')),'list departure scope mutation detected');
console.log(`PASS result/calendar/offer-list: ${actual.length} DOM/collaborator/state observations; digest ${digest}; draft/focus/date mutations detected; supplier and lead HTTP 0`);
const homeResults=observe(source,{kind:'results',home:true,pristine:true});
assert.equal(homeResults.dom.find(([key])=>key==='#results')[1].hidden,true,'validated Home form mode hides result presentation');
assert(!homeResults.trace.some(([name])=>['results','cardHTML','renderSearchStatus','loadResultCalendar'].includes(name)),'Home form mode never enters result inventory or its presentation owners');
assert.equal(homeResults.trace.filter(([name])=>name==='updateURL').length,1,'Home retains the shared URL boundary');
assert.equal(observe(source,{kind:'results',home:true,invalidHomeConfig:true}).trace.filter(([name])=>name==='results').length,1,'an unvalidated Home flag cannot enable form-only mode');
observe(source,{kind:'results',count:2,progressive:true});
observe(source,{kind:'results',count:2,collapsedResults:true});
observe(source,{kind:'results',count:0,emptyProgressive:true});
console.log('PASS progressive result presentation: one initial scope, immediate new inventory, retained status counts, edits, continuation and terminal states');
observe(source,{kind:'results',count:3,reorder:true});
console.log('PASS sort-only render retains current inventory, refreshes new rows, and keeps the full draft path');

// Loading another card page used to repeat the entire result inventory and
// page-level rendering cascade. Compare the actual fast path against that
// immediately preceding owner while keeping the same 1,000 raw item objects.
const paginationDeclaration="let renderedCardLimit=24,renderedCardScope='',renderedResultItems=[];";
const paginationHelper=section(source,'function renderMoreResultCards(){','function renderResults(');
assert(source.includes(paginationDeclaration)&&source.includes(paginationHelper),'pagination fast-path owner');
const previousPaginationSource=source
 .replace(paginationHelper,'')
 .replace(';renderedResultItems=items;',';');
const paginationScenario={kind:'results',count:1000,keepFilters:true,paginate:true,inventoryVisits:true};
const previousPagination=observe(previousPaginationSource,paginationScenario),currentPagination=observe(source,paginationScenario);
const calls=(result,name)=>result.trace.filter(call=>call[0]===name).length;
assert.equal(calls(previousPagination,'inventoryItem'),1000,'previous load-more re-walks every result item');
assert.equal(calls(currentPagination,'inventoryItem'),0,'fast load-more performs no result inventory walk');
for(const name of ['results','renderCalendarStrip','renderActive','updateNav','renderSummary','updateURL','renderSearchStatus']){
 assert.equal(calls(previousPagination,name),1,`previous load-more repeats ${name}`);
 assert.equal(calls(currentPagination,name),0,`fast load-more skips ${name}`);
}
assert.equal(previousPagination.cards.limit,48);assert.equal(currentPagination.cards.limit,48);
assert.equal(currentPagination.retainedIdentity,true,'fast path retains the exact current raw result array');
assert.equal(calls(previousPagination,'cardHTML'),48);assert.equal(calls(currentPagination,'cardHTML'),24,'only the newly exposed card page builds markup');
console.log('PASS result pagination: 1,000→0 result inventory visits; 7→0 whole-page collaborator calls; 24→48 cards with exact current raw array identity/order; supplier and lead HTTP 0');

// Across all 1,000 retained results, rebuilding every already displayed card
// makes pagination work grow quadratically. Reconstruct the immediately prior
// O41 card reconciler and compare exact final DOM with append-only markup work.
const priorEntryHelper='function renderMoreResultCards(){const next=renderedCardLimit;renderedCardLimit+=24;renderResultCards(renderedResultItems);return next;}\n';
const previousEntrySource=source.replace(paginationHelper,priorEntryHelper);
assert.notEqual(previousEntrySource,source,'prior card pagination owner reconstructed');
const allPages={kind:'results',count:1000,keepFilters:true,paginateAll:true};
const previousEntries=observe(previousEntrySource,allPages),currentEntries=observe(source,allPages);
assert.equal(calls(previousEntries,'cardHTML'),21640,'prior pagination rebuilds every displayed card page');
assert.equal(calls(currentEntries,'cardHTML'),976,'append path builds each newly exposed card exactly once');
assert.equal(currentEntries.retainedIdentity,true,'all pages retain exact raw result array identity');
console.log('PASS result pagination markup inventory: cumulative 1,000-result cardHTML evaluations 21,640→976; raw array identity retained; no wall-clock claim');

// Result cards previously re-read a valid rating through six ratingValue calls;
// the validator itself also observed the property four times per call. Compare
// the actual card owner with that previous implementation, including markup and
// unusual rating values, while counting getter reads independently.
const currentRatingValue='const ratingValue=h=>{const rating=h.rating;return Number.isFinite(rating)&&rating>0&&rating<=5?rating:null;};';
const currentRatingText="const ratingText=h=>{const rating=ratingValue(h);return rating===null?'—':ratingFormatter.format(rating);};";
const previousRatingValue='const ratingValue=h=>Number.isFinite(h.rating)&&h.rating>0&&h.rating<=5?h.rating:null;';
const previousRatingText="const ratingText=h=>ratingValue(h)===null?'—':ratingFormatter.format(ratingValue(h));";
function previousCardSource(code){
 const card=section(code,'function cardHTML(','function refreshOpenHotelRooms('),legacy=card
  .replace('function cardHTML({hotel:h,offers,rating=ratingValue(h)},priorityPhoto=false){','function cardHTML({hotel:h,offers},priorityPhoto=false){')
  .replace(",ratingLabel=rating===null?'—':ratingFormatter.format(rating)",'')
  .replace('${rating!==null?', '${ratingValue(h)!==null?')
  .replaceAll('${ratingLabel}', '${ratingText(h)}')
  .replace('${rating>=4.5?', '${ratingValue(h)>=4.5?');
 assert.notEqual(card,legacy,'previous card owner reconstructed');
 return code.replace(currentRatingValue,previousRatingValue).replace(currentRatingText,previousRatingText).replace(card,legacy);
}
function cardRatingOwner(code){
 const work={evaluations:0,reads:0},state={openHotel:null,photoIndexes:{},favorites:[]},ctx={Number,Intl,work,state,optionalShortlistEnabled:false,popularity:null,countryNames:{'4':'Турция'},ratingFormatter:new Intl.NumberFormat('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1}),
  dateText:x=>x,nightsText:x=>String(x),mealLabel:requestLabels.mealLabel,displayMealLabel:requestLabels.displayMealLabel,selectedOffer:null,sameSelectedTourConditions:()=>false,searchKey:()=>'',needsRefresh:()=>false,savedFlightLegs:()=>[],savedFlightTextPlain:()=>'',selectedPriceStatus:()=>'',esc,icon:name=>`<i>${name}</i>`,photoUrl:()=>'/hotel.jpg',hotelStarsHTML:h=>`<stars>${h.stars}</stars>`,hotelHighlightsHTML:()=> 'Пляж рядом',minimumOfferSummary:()=>'<minimum></minimum>',guestsText:()=> '2 взр.',money:value=>value+' ₽',cardPriceNote:()=> 'Цена подтверждена',offerActionLabel:()=> 'Выбрать'};
 const ratingLine=code.includes(currentRatingValue)?'const ratingValue=h=>{work.evaluations++;const rating=h.rating;return Number.isFinite(rating)&&rating>0&&rating<=5?rating:null;}':'const ratingValue=h=>{work.evaluations++;return Number.isFinite(h.rating)&&h.rating>0&&h.rating<=5?h.rating:null;}';
 ctx.partyLabel=()=> '2 взрослых';ctx.shortAmount=n=>String(n);
 const infantChargeSource=code.match(/^const unknownInfantCharge=[^\n]+/m)[0];
 ctx.data={};vm.createContext(ctx);vm.runInContext(section(code,'function previewSet(','const photoUrl=')+section(code,'function cardOpensRooms(','function cardHTML(')+infantChargeSource+'\n'+ratingLine+'\n'+(code.includes(currentRatingText)?currentRatingText:previousRatingText)+'\n'+section(code,'function cardHTML(','function refreshOpenHotelRooms('),ctx);
 const render=(value,index=1,provided=false)=>{const hotel={id:index,name:'Hotel <& '+index,resort:'Кемер',country:'4',stars:5,photos:[],offers:[]};Object.defineProperty(hotel,'rating',{get(){work.reads++;return value;}});const row={hotel,offers:[{key:'tour-'+index,total:100000}]};if(provided)row.rating=Number.isFinite(value)&&value>0&&value<=5?value:null;return ctx.cardHTML(row);};
 ctx.operatorLabel=name=>name;ctx.offerCountText=n=>n+' тура';
 return {work,render,card:row=>ctx.cardHTML(row),context:ctx,setFilters:f=>{state.filters=f;}};
}
const previousCard=cardRatingOwner(previousCardSource(source)),currentCard=cardRatingOwner(source);
{
 const listing=Object.freeze({key:'placeholder',day:'2026-10-01',returnDay:'2026-10-08',nights:7,total:215413,meal:'On Request'});
 const markup=currentCard.card({hotel:{id:3217,name:'CARUS CAPPADOCIA',country:'4',stars:3,photos:[],offers:[listing]},offers:[listing]});
 assert.match(markup,/class="price-trip-summary">.*Питание уточняется<\/p>/);
 assert.match(markup,/data-card-entry="true"[^>]+aria-label="[^"]*Питание уточняется"/);
 assert.doesNotMatch(markup,/on request/i);
}
for(const value of [null,undefined,NaN,-1,0,4.49,4.5,5,5.1,Infinity])assert.equal(currentCard.render(value),previousCard.render(value),'card rating markup '+String(value));
previousCard.work.evaluations=previousCard.work.reads=currentCard.work.evaluations=currentCard.work.reads=0;
for(let index=0;index<1000;index++)assert.equal(currentCard.render(4.5,index),previousCard.render(4.5,index),'rated card markup '+index);
assert.deepEqual(previousCard.work,{evaluations:6000,reads:24000});assert.deepEqual(currentCard.work,{evaluations:1000,reads:1000});
assert.notEqual(cardRatingOwner(source.replace('rating>=4.5','rating>4.5')).render(4.5),currentCard.render(4.5),'excellent threshold mutation detected');
console.log('PASS card rating snapshot: 1000 exact markup references; ratingValue evaluations 6000 → 1000; raw rating reads 24000 → 1000; null/zero/out-of-range semantics retained');

// Result rows already carry the rating snapshot used by filtering and sorting.
// Rendering those same rows must reuse it, while direct card callers retain the
// exact standalone normalization fallback characterized above.
function previousInventoryCardSource(code){
 const card=section(code,'function cardHTML(','function refreshOpenHotelRooms('),legacy=card
  .replace('function cardHTML({hotel:h,offers,rating=ratingValue(h)},priorityPhoto=false){','function cardHTML({hotel:h,offers},priorityPhoto=false){')
  .replace(",ratingLabel=rating===null?'—':ratingFormatter.format(rating)",",rating=ratingValue(h),ratingLabel=rating===null?'—':ratingFormatter.format(rating)");
 assert.notEqual(card,legacy,'previous inventory-to-card owner reconstructed');
 return code.replace(card,legacy);
}
const previousInventoryCard=cardRatingOwner(previousInventoryCardSource(source)),inventoryCard=cardRatingOwner(source);
for(const value of [null,undefined,NaN,-1,0,4.49,4.5,5,5.1,Infinity])assert.equal(inventoryCard.render(value,1,true),previousInventoryCard.render(value,1,true),'inventory card rating markup '+String(value));
previousInventoryCard.work.evaluations=previousInventoryCard.work.reads=inventoryCard.work.evaluations=inventoryCard.work.reads=0;
for(let index=0;index<1000;index++)assert.equal(inventoryCard.render(4.5,index,true),previousInventoryCard.render(4.5,index,true),'inventory rated card markup '+index);
assert.deepEqual(previousInventoryCard.work,{evaluations:1000,reads:1000});assert.deepEqual(inventoryCard.work,{evaluations:0,reads:0});
assert(source.includes('markup:priorityPhoto?cardHTML(item,true):cardHTML(item)'),'first-result rendering retains the complete inventory row when prioritizing its image');
assert.notEqual(cardRatingOwner(source.replace('function cardHTML({hotel:h,offers,rating=ratingValue(h)},priorityPhoto=false){','function cardHTML({hotel:h,offers,rating=null},priorityPhoto=false){')).render(4.5),inventoryCard.render(4.5),'standalone rating fallback mutation detected');
console.log('PASS inventory-to-card rating reuse: 1000 exact markup references; render-stage ratingValue evaluations/reads 1000 → 0; direct card fallback and unusual-rating semantics retained');
const {JSDOM}=require('jsdom');

// Restore the exact 22ce523 full-card owner before using its old passive-return
// path as the reference. The fixed pin prevents a changed helper from silently
// changing both sides of this comparison.
{
 const helper=section(source,'function currentCardSelectionHTML(','function cardHTML('),card=section(source,'function cardHTML(','function refreshOpenHotelRooms(');
 const selectedBody=helper.slice(helper.indexOf(' const current='),helper.lastIndexOf('\n}')).replace(' return current?',' const currentHTML=current?');
 // The pinned predecessor formatted these labels inline.
 const labels={hotelName:'esc(h.name)',priceText:'money(o.total)',departureText:'dateText(o.day)',stayText:'nightsText(o.nights)',mealText:'esc(displayMealLabel(o))'};
 const expandedCard=card
  .replace(',priorityPhoto=false','')
  .replace(`loading="\${priorityPhoto?'eager':'lazy'}"\${priorityPhoto?' fetchpriority="high"':''}`,'loading="lazy"')
  .replace(`\${priorityPhoto?' fetchpriority="low"':''}`,'')
  .replace('returnText=dateText(o.returnDay),','')
  .replace('${returnText}', '${dateText(o.returnDay)}')
  .replace('minimumOfferSummary(o,departureText,returnText,stayText)','minimumOfferSummary(o)')
  .replace(' const hotelName=esc(h.name),priceText=money(o.total);\n const departureText=dateText(o.day),stayText=nightsText(o.nights),mealText=esc(displayMealLabel(o));\n','')
  .replace(/\$\{(hotelName|priceText|departureText|stayText|mealText)\}/g,(_,label)=>'${'+labels[label]+'}');
 const previousCard=expandedCard.replace(",ratingLabel=rating===null?'—':ratingFormatter.format(rating);",",ratingLabel=rating===null?'—':ratingFormatter.format(rating),listing=h.offers.find(row=>row.key===selectedOffer?.key);").replace(' const currentHTML=currentCardSelectionHTML(h,offers);',selectedBody);
 // Reverse only the display changes for the byte pin. Both render paths below
 // use the current presentation, including its shared-date marker and status.
 const pinnedCard=previousCard
  .replace('${previewAttribute(photoUrl(h,photoIndex),true)}','')
  .replace('${previewAttribute(p)}','')
  .replace("matchesResultSearch(selectedOffer)","searchKey(selectedOffer.search||{})===searchKey(state.search)")
  .replace(" const unconfirmed=current&&unconfirmedOfferQuote(listing);\n if(unconfirmed)return unconfirmedCardHTML(h,listing,unconfirmed,currentVisible,offers[0]?.key===key);\n","")
  .replace("o.cached?'За '+guestsText(o):","")
  .replaceAll('${esc(displayMealLabel(o))}','${esc(mealLabel(o))}')
  .replace(" const price=current&&retainedSelectionPrice(listing);\n","")
  .replace("${price?.expiresAt?` data-price-expires=\"${price.expiresAt}\"`:''}","")
  .replace("cardFlightStatus(current,price)","cardFlightStatus(current)")
  .replace("  <div class=\"card-selection-price\"><span>${currentNeedsCheck&&!price?'Цена из поиска':'За всех туристов'}</span><strong>${price?.expired?'Требует проверки':current.loading||current.pricePending?'Уточняется':money(price?.total??current.total)}</strong><small>${esc(price?.note||selectedPriceStatus(current,true,true))}</small></div>","  <div class=\"card-selection-price\"><span>${currentNeedsCheck?'Цена и условия требуют проверки':'За всех туристов'}</span><strong>${current.loading||current.pricePending?'Уточняется':money(current.total)}</strong><small>${esc(selectedPriceStatus(current,true,true))}</small></div>")
  .replace("<span class=\"listing-dates\">","")
  .replace(" · </span>${esc(mealLabel(o))}"," · ${esc(mealLabel(o))}")
  .replace(" const first=offers[0],sharedDates=current&&first&&current.day===first.day&&current.returnDay===first.returnDay&&current.nights===first.nights;"," const currentLegs=current?savedFlightLegs(current):[],currentFlight=currentLegs.length?currentLegs.map((leg,i)=>(i?'Обратно':'Туда')+' '+flightDateText(leg.departureDate)+' '+leg.times).join(' · '):current?savedFlightTextPlain(current):'';")
  .replace("${sharedDates?' data-shared-dates':''}","")
  .replace("<span class=\"card-selection-flight\">${cardFlightStatus(current)}</span>","")
  .replace("\n   <p class=\"card-selection-trip\">${departureRangeText(current.day,current.returnDay)} · ${nightsText(current.nights)} · ${esc(partyLabel(current))}${operatorLabel(current.operator)?' · '+esc(current.operator):''}</p>\n   ","")
  .replace("selectedPriceStatus(current,true,true)","selectedPriceStatus(current)")
  .replace(">Продолжить ${icon('arrow')}</button>",">Продолжить выбор ${icon('arrow')}</button>\n  <div class=\"card-selection-trip\"><p>${dateText(current.day)} → ${dateText(current.returnDay)} · ${nightsText(current.nights)} · ${esc(guestsText(current))}${current.operator?' · '+esc(current.operator):''}</p><p>${esc(currentFlight)}</p></div>")
  .replace('${unconfirmedInfant?\'\':\'<span class="listing-price-label">Цена в поиске</span>\'}','').replace('<span class="card-selection-hotel">${esc(h.name)}</span>','<span class="card-selection-hotel">· ${esc(h.name)}</span>');
 assert.equal(crypto.createHash('sha256').update(pinnedCard).digest('hex'),'af3569cc4e438663810f0dc8804b8b8ebb25c710960d343d34d73ea2b881d0dc','exact predecessor full-card bytes, including selection predicates and markup');
 const previousSelection=` if(selectionOnly){
  for(const card of $$('#cards .hotel-card')){
   const item=items.find(row=>row.hotel.id===Number(card.dataset.hotelId));if(!item)continue;
   const template=document.createElement('template');template.innerHTML=cardHTML(item);
   const next=template.content.querySelector('.current-card-selection'),previous=card.querySelector('.current-card-selection');
   if(next){if(previous)previous.replaceWith(next);else card.prepend(next);}else previous?.remove();
  }
  return;
 }`;
 const previous=source.replace(helper,'').replace(card,()=>previousCard).replace(section(source,' if(selectionOnly){','\n\n const cards='),()=>previousSelection);
 assert.equal(crypto.createHash('sha256').update(section(previous,' if(selectionOnly){','\n\n const cards=')).digest('hex'),'4efc8480921922e47444a49b6a7ce14f5d87eec1e9a392f691a10071e28365de','exact predecessor passive-return branch');
 const search={origin:'Москва',country:'4',from:'2026-11-10',to:'2026-11-12',minNights:7,maxNights:7,adults:2,ages:[0,8]};
 const items=Array.from({length:24},(_,i)=>{
  const hotel={id:i+1,name:'Отель <& "'+i,resort:'Кемер',country:'4',stars:5,rating:4.5,photos:['/one.jpg','/two.jpg','/three.jpg','/four.jpg','/five.jpg']};
  hotel.offers=[0,1].map(j=>({key:'tour-'+i+'-'+j,hotelId:hotel.id,total:160000+i*1000+j*27000,day:'2026-11-10',returnDay:'2026-11-17',nights:7,adults:2,ages:[0,8],room:'Номер <& '+j,placement:'2+2',meal:'Всё включено',operator:'Туроператор',flight:'regular',provider:'tourvisor',raw:{fixture:i*2+j},search}));
  return {hotel,offers:hotel.offers,rating:4.5};
 });
 function selectionDOM(code){
  const {context:ctx}=cardRatingOwner(code),dom=new JSDOM('<main id="results"><div id="cards"></div></main>'),document=dom.window.document,cards=document.querySelector('#cards'),work={cards:0,templates:0};
  Object.assign(ctx,{document,window:dom.window,$:s=>document.querySelector(s),$$:s=>[...document.querySelectorAll(s)],data:{scenario:'fixture'},roomLabel:requestLabels.roomLabel,displayMealLabel:requestLabels.displayMealLabel,flightDateText:String,savedFlightLegs:o=>o.fixtureLegs||[],savedFlightTextPlain:()=> 'Рейс через менеджера',selectedPriceStatus:()=> 'Проверенные условия',needsRefresh:o=>!!o.stale});
  Object.assign(ctx,{departureRangeText:(from,to)=>from+' / '+to,retainedProviderView:()=>null});
  vm.runInContext(code.match(/^const flightPairFor=[^\n]+/m)[0],ctx);
  Object.assign(ctx.state,{search,filters:{},selectedDate:null,sort:'price',onlyFavorites:false});
  vm.runInContext(code.match(/^const searchKey=[^\n]+/m)[0]+'\n'+code.match(/^function sameSelectedTourConditions[^\n]+/m)[0]+'\n'+owner(code,'results'),ctx);
  const renderCard=ctx.cardHTML;ctx.cardHTML=row=>{work.cards++;return renderCard(row);};
  const createElement=document.createElement.bind(document);document.createElement=tag=>{if(tag==='template')work.templates++;return createElement(tag);};
  cards.innerHTML=items.map(ctx.cardHTML).join('');
  const articles=[...cards.children],photos=[...cards.querySelectorAll('img')],buttons=[...cards.querySelectorAll('button')],focused=buttons[5];focused.focus();
  const withoutSelection=()=>{const copy=cards.cloneNode(true);copy.querySelectorAll('.current-card-selection').forEach(node=>node.remove());return copy.innerHTML;},original=withoutSelection();
  return {cards,update:(selected,rows=items)=>{
   ctx.selectedOffer=selected;const fullMarkup=rows.map(ctx.cardHTML).join('');work.cards=work.templates=0;
   ctx.renderResultCards(rows,{selectionOnly:true});
   articles.forEach((node,i)=>assert.strictEqual(cards.children[i],node,'passive return retains each live article'));
   photos.forEach((node,i)=>assert.strictEqual(cards.querySelectorAll('img')[i],node,'passive return retains each live photo'));
   buttons.forEach(node=>assert(cards.contains(node),'passive return retains existing controls'));
   assert.strictEqual(document.activeElement,focused,'focus outside the selected strip remains on the same control');assert.equal(withoutSelection(),original,'all other card markup stays unchanged');
   return {html:cards.innerHTML,fullMarkup,work:{...work}};
  },close:()=>dom.window.close()};
 }
 const selected={...items[0].offers[1],total:187700,quoteListingTotal:items[0].offers[1].total},filtered=items.map(item=>({...item,offers:[item.offers[0]]}));
 const cases=[['none',null,0],['selected',selected,1],['repeat',selected,1],['flight legs',{...selected,flightChoiceId:0,variants:[validPair()],fixtureLegs:[{departureDate:'2026-11-10',times:'10:00–14:00'},{departureDate:'2026-11-17',times:'15:00–19:00'}]},1],
  ...['loading','flightsLoading','pricePending','quoteError','stale'].map(flag=>[flag,{...selected,[flag]:true},1]),
  ...['anex','andromeda'].map(provider=>[provider,{...selected,provider},1]),
  ['zero listing fallback',{...selected,quoteListingTotal:0},1],['missing listing fallback',{...selected,quoteListingTotal:undefined},1],
  ['raw identity mismatch',{...selected,raw:{...selected.raw}},0],['conditions mismatch',{...selected,room:'Другой номер'},0],['search mismatch',{...selected,search:{...search,country:'9'}},0],['listing total drift',{...selected,quoteListingTotal:selected.quoteListingTotal+1},0],
  ['outside filtered offers',selected,1,filtered],['restore selected',selected,1],['missing inventory row',{...selected,total:190000},0,items.slice(1)],['move selection',{...items[1].offers[1]},1],['clear selection',null,0]];
 const status=cardRatingOwner(source).context;
 status.data={variantPrice:()=>selected.total};
 vm.runInContext(source.match(/^const flightPairFor=[^\n]+/m)[0]+'\n'+section(source,'function withFlightPair(','function legHTML(')+section(source,'function anexQuoteExpired(','// Reflect the retained receipt'),status);
 function validPair(){
  const segment=(number,from,to)=>({number,departure:{time:from},arrival:{time:to}});
  return {forward:[segment('SU 123','00:00','04:05')],backward:[segment('SU 124','20:00','00:00')]};
 }
 const variant=validPair(),offer={...selected,variants:[variant]};
 const auto=status.withFlightPair(offer,0,true),manual=status.withFlightPair(auto,0);
 assert.equal(status.cardFlightStatus(auto),'Рейсы в расчёте');
 assert.equal(status.cardFlightStatus(manual),'Рейсы выбраны');
 assert.equal(status.flightSelectionHeading(manual,variant),'Перелёт выбран');
 const midnight={...variant.forward[0],arrival:{time:'00:00'}},placeholder={...midnight,number:'SU000'};
 assert.equal(status.cardFlightStatus({...manual,variants:[{...variant,forward:[midnight]}]}),'Рейсы выбраны');
 for(const change of [{forward:[placeholder]},{backward:[{...placeholder,number:'SU 000'}]},{forward:[...variant.forward,placeholder]},
  {forward:[null]},{forward:[{}]},{backward:[{...midnight,number:''}]},{forward:[{...midnight,departure:{}}]},
  {backward:[{...midnight,arrival:{time:'25:00'}}]},{backward:[]}]){
  const pair={...variant,...change};
  for(const current of [auto,manual]){
   assert.equal(status.cardFlightStatus({...current,variants:[pair]}),'Перелёт уточняется');
   assert.equal(status.flightSelectionHeading(current,pair),'Перелёт уточняется');
  }
 }
 assert.equal(status.cardFlightStatus({...selected,savedFlightText:'Рейс уточнит менеджер'}),'Рейс уточнит менеджер');
 for(const patch of [{cached:true},{flightsLoading:true},{priceAcceptancePending:true},{quoteError:true},{tour:{expiresAt:1}},{flightChoiceId:null},{variants:[{...variant,backward:[]}]}]){
  assert.equal(status.cardFlightStatus({...manual,...patch,savedFlightText:'10:00–14:00'}),'Перелёт уточняется');
 }
 // Direct provider listings intentionally disable the Tourvisor selection path.
 const direct={...selected,total:121000,quoteListingTotal:121000,provider:'anex',raw:{anexKind:'concrete',anexSessionCurrent:true,selectionEnabled:false}};
 const result={state:'quote_verified',expiresAt:Math.floor(Date.now()/1000)+3600,finalPriceVerified:true,finalPrice:{amount:'135678.90',currency:'RUB'},choice:{choiceRef:'pair',legs:[{},{}]}};
 const quote={type:'anex-quote',offer:direct,choice:'pair',result};
 vm.runInContext(source.match(/^const searchKey=[^\n]+/m)[0]+'\n'+source.match(/^function sameSelectedTourConditions[^\n]+/m)[0],status);
 status.selectedOffer=direct;status.state.search=search;
 // Reopening the exact flight failure must never mark another date, price or room.
 const failedTV={...direct,key:'flight-check',provider:'tourvisor',total:216997,quoteListingTotal:216997,raw:{},flightCheckFailed:true,quoteErrorTerminal:true};
 status.retainedProviderView=()=>({type:'tourvisor-selection',offer:failedTV});
 assert.equal(status.unconfirmedOfferQuote(failedTV),'Рейсы не подтверждены');
 for(const patch of [{hotelId:1011},{raw:{}},{key:'new'},{cached:true},{total:216998},{room:'other room'},{day:'2027-02-19'},{onlineCheckUnavailable:true}]){
  assert.equal(status.unconfirmedOfferQuote({...failedTV,...patch}),'');
 }
 for(const change of [{flightCheckFailed:false},{quoteErrorTerminal:false},{search:{...search,ages:[]}}]){
  status.retainedProviderView=()=>({type:'tourvisor-selection',offer:{...failedTV,...change}});
  assert.equal(status.unconfirmedOfferQuote(failedTV),'');
 }
 const expanded={...direct,expandedFrom:vm.runInContext('searchKey(state.search)',status),
  search:{...search,from:direct.day,to:direct.day,minNights:direct.nights,maxNights:direct.nights}};
 assert(status.matchesResultSearch(expanded),'exact stay belongs to the original range');
 for(const patch of [{expandedFrom:'other'},{search:{...expanded.search,to:search.to}},{search:{...expanded.search,ages:[]}},
  {provider:'tourvisor'},{raw:{...direct.raw,anexSessionCurrent:false}}]){
  assert.equal(status.matchesResultSearch({...expanded,...patch}),false);
 }
 const refusal={type:'anex-quote',offer:direct,error:'transport error'};
 status.retainedProviderView=()=>refusal;
 assert.equal(status.unconfirmedAnexQuote(direct),'ANEX не подтвердил цену');
 assert.equal(status.retainedSelectionPrice(direct),null,'a failed check cannot validate the amount');
 for(const patch of [{pending:true},{result},{sealed:true},{priceExpired:true},{error:''},{type:'anex-current'},
  {offer:{...direct,total:direct.total+1}},{offer:{...direct,room:'Suite'}},{offer:{...direct,search:{...search,country:'9'}}}]){
  status.retainedProviderView=()=>({...refusal,...patch});
  assert.equal(status.unconfirmedAnexQuote(direct),'');
 }
 status.retainedProviderView=()=>quote;
 const price=status.retainedSelectionPrice(direct);
 assert.equal(price.total,135678.9);
 assert.equal(status.cardFlightStatus(direct,price),'Рейсы в расчёте');
 assert.equal(status.retainedSelectionPrice({...direct,total:direct.total+1}),null);
 assert.equal(status.retainedSelectionPrice({...direct,raw:{...direct.raw}}),null);
 for(const patch of [{choice:'other'},{sealed:true},{pending:true},{editing:true,choice:'new'},{error:'retry'},{result:{...result,expiresAt:null}},
  {result:{...result,finalPriceVerified:false}},{result:{...result,choice:{...result.choice,legs:[{}]}}},
  {result:{...result,finalPrice:{amount:'135678.90',currency:'EUR'}}},{result:{...result,repricing:{enabled:true}}}]){
  status.retainedProviderView=()=>({...quote,...patch});
  assert.equal(status.retainedSelectionPrice(direct),null);
 }
 for(const patch of [{priceExpired:true},{result:{...result,expiresAt:1}}]){
  status.retainedProviderView=()=>({...quote,...patch});
  const expired=status.retainedSelectionPrice(direct);
  assert(expired.expired);assert.equal(status.cardFlightStatus(direct,expired),'Перелёт уточняется');
 }
 const current=selectionDOM(source),reference=selectionDOM(previous),initial=JSON.stringify(items);
 try{
  const differentDates=[{...items[0],offers:[{...items[0].offers[0],day:'2026-11-11',returnDay:'2026-11-18'},selected]}];
  current.update(selected,differentDates);
  assert(!current.cards.querySelector('.current-card-selection').hasAttribute('data-shared-dates'),'the cheaper alternative keeps different dates');
  for(const [name,choice,templates,rows=items] of cases){
   const before=JSON.stringify(choice),actual=current.update(choice,rows),expected=reference.update(choice,rows);
   assert.equal(actual.fullMarkup,expected.fullMarkup,name+' full-card markup matches pinned predecessor');assert.equal(actual.html,expected.html,name+' passive-return DOM matches old full-card extraction');
   assert.deepEqual(expected.work,{cards:rows.length,templates:rows.length},name+' old path rebuilds and parses every matching card');assert.deepEqual(actual.work,{cards:0,templates},name+' new path builds only nonempty selected strips');
   assert.equal(JSON.stringify(choice),before,name+' selected offer untouched');assert.equal(JSON.stringify(items),initial,name+' raw hotels and offers untouched');
   const strip=current.cards.querySelector('.current-card-selection');
   if(name==='selected'){assert.equal(strip.dataset.selectedKey,selected.key);assert.equal(strip.parentElement.querySelector('.listing-price-label').textContent,'Цена в поиске');assert(!strip.querySelector('.card-selection-hotel').textContent.startsWith('·'));assert.equal(strip.parentElement.firstElementChild,strip);assert.equal(strip.querySelector('.card-selection-price strong').textContent,'187700 ₽');assert.equal(current.cards.querySelector('.starting-price strong').textContent,'160000 ₽');}
   if(name==='flight legs'||name==='selected'){
    assert.equal(strip.querySelector('.card-selection-flight').textContent,name==='flight legs'?'Рейсы выбраны':'Перелёт уточняется');
    assert.equal(strip.textContent.split(selected.day).length,2);
    assert.equal(strip.textContent.split(selected.returnDay).length,2);
    assert.doesNotMatch(strip.textContent,/\d{1,2}:\d{2}/);
    assert(strip.hasAttribute('data-shared-dates'));
   }
   if(name==='outside filtered offers')assert.match(strip.textContent,/Не входит в текущие фильтры/);
   if(name==='missing inventory row')assert.equal(strip.querySelector('.card-selection-price strong').textContent,'187700 ₽','missing item preserves the prior strip through the existing continue guard');
  }
 }finally{current.close();reference.close();}
 console.log(`PASS passive selected-card return: ${cases.length} exact predecessor/full-card/DOM states; 24 full card renders→0, templates24→1 selected / 0 empty; original articles/photos/controls/focus and raw inputs retained; supplier/lead HTTP 0`);
}

{
 const owner=cardRatingOwner(source),hotel={id:42,name:'Hotel',resort:'Кемер',country:'4',stars:4,photos:[],
  amenities:[{key:'3:11',label:'Детский клуб',filterable:true},{key:'1:22',label:'Пляж <&',filterable:true},
   {key:'local-service:9',label:'Услуга из описания',filterable:false}],family:true,beach:90};
 const offer={key:'verified-listing',total:120000,nights:7};
 hotel.offers=[offer];
 const render=filters=>{owner.setFilters(filters);return JSDOM.fragment(owner.card({hotel,offers:[offer]}));};
 const reasons=doc=>[...doc.querySelectorAll('.hotel-match-line li')].map(e=>e.textContent);
 const both=render({amenities:['3:11','1:22','local-service:9'],family:true,beach:true});
 assert.deepEqual(reasons(both),['Детский клуб','Пляж <&','90 м до пляжа']);
 assert.equal(both.querySelector('.hotel-match-facts').nextElementSibling.className.trim(),'hotel-price');
 assert.deepEqual(reasons(render({amenities:['1:22']})),['Пляж <&']);
 hotel.beach=null;
 assert.deepEqual(reasons(render({amenities:['3:99'],beach:true,spa:true})),[]);
 assert.equal(render({meals:['Завтраки'],stars:[4]}).querySelector('.hotel-facts').textContent,'Пляж рядом');
 let extraReads=0;
 hotel.amenities.push(
  {key:'3:12',label:'Детский клуб',filterable:true},
  {key:'2:11',label:'Бассейн',filterable:true},
  {get key(){extraReads++;return '2:12';},label:'Детский бассейн',filterable:true}
 );
 const limited=render({amenities:['3:11','3:12','1:22','2:11','2:12'],family:true});
 assert.deepEqual(reasons(limited),['Детский клуб','Пляж <&','Бассейн']);
 assert.equal(extraReads,0,'three distinct visible reasons are sufficient even when more amenities are selected');
}

{
 const owner=cardRatingOwner(source),representative={key:'representative',total:120000,nights:7};
 let otherOfferLookups=0;
 const hotel={id:500,name:'Отель',resort:'Кемер',country:'4',stars:4,photos:[],offers:[
  representative,...Array.from({length:120},(_,i)=>({get key(){otherOfferLookups++;return 'unused-'+i;}}))
 ]};
 const html=JSDOM.fragment(owner.card({hotel,offers:[representative],rating:null}));
 assert(!html.querySelector('.current-card-selection'),'no current-tour block before choosing a tour');
 assert(html.querySelector('.starting-price strong'),'ordinary card price remains available');
 assert.equal(otherOfferLookups,0,'initial card render skips current-tour inspection when no tour is selected');
}
{
 const ctx=vm.createContext({esc,plainHotelText:value=>value||''});
 vm.runInContext(section(source,'function hotelHighlightsHTML(','function cardOpensRooms('),ctx);
 const highlights=hotel=>[...JSDOM.fragment(ctx.hotelHighlightsHTML(hotel)).querySelectorAll('li')].map(li=>li.textContent);
 const intro='Состоит из двух одноэтажных зданий. В отеле нет оборудованных номеров для гостей с ограниченными физическими возможностями.';
 const deposit='В отеле взимается депозит, обязательный, только наличными, только в батах.';
 assert.equal(JSDOM.fragment(ctx.hotelHighlightsHTML({raw:{description:intro+' '+deposit}})).textContent,intro+' '+deposit);
 const next='Дальше <img src=x> '+('Описание отеля и размещения '.repeat(7)).trim();
 const long=JSDOM.fragment(ctx.hotelHighlightsHTML({raw:{description:intro+' '+deposit+' '+next}}));
 assert(!long.querySelector('img'));
 assert.equal(long.querySelector('details>span').textContent,next);
 assert(long.querySelector('summary').textContent.includes(deposit));
 const stay='Количество номеров: 60\nЗаселение после 14:00:00\nВыезд до 12:00:00';
 assert.deepEqual(highlights({raw:{description:stay}}),['60 номеров','Заезд после 14:00','Выезд до 12:00']);
 for(const [count,unit] of [[1,'номер'],[2,'номера'],[11,'номеров'],[114,'номеров'],[121,'номер']]){
  assert.equal(highlights({raw:{description:stay.replace('60',String(count))}})[0],count+' '+unit);
 }
 for(const value of [stay+' по запросу',stay.replace('14:00:00','14:00:30'),stay.replace('12:00:00','25:00:00')]){
  assert.equal(JSDOM.fragment(ctx.hotelHighlightsHTML({raw:{description:value}})).textContent,value);
 }
 const amenities=[
  {groupId:8,label:'Бассейн'},
  {groupId:3,label:'Детский клуб <&>'},
  {groupId:1,label:'Детский клуб <&>'},
  {groupId:1,label:'Песчаный пляж'},
  {groupId:1,label:'Первая линия'},
  {groupId:1,label:'Пляжное кафе'},
  {groupId:3,label:''},
 ];
 assert.deepEqual(highlights({amenities}),['Детский клуб <&>','Песчаный пляж','Первая линия']);
 assert.deepEqual(highlights({amenities:[],raw:{description:'Пляж рядом · Виды на море · Виды на море'}}),['Пляж рядом','Виды на море']);
 assert.deepEqual(highlights({amenities:[{groupId:99,label:'Двор'},{groupId:2,label:'Терраса'},{groupId:100,label:'Сад'}]}),['Терраса','Двор','Сад']);
}
// Site224 card entry: presentation must retain the representative exact key and
// the separate list owner, without advertising alternatives after local filtering.
{
 const owner=cardRatingOwner(source),hotel={id:501,name:'Hotel <& family',resort:'Кемер',country:'4',stars:5,rating:4.5,photos:[],offers:[]};
 for(const provider of ['tourvisor','anex','fixture']){
  const first={key:provider+'%3Aexact-b',provider,total:125500,day:'2026-11-08',nights:7},other={key:provider+'%3Aexact-a',provider,total:119000,day:'2026-11-07',nights:7};
  hotel.offers=[other,first,{key:'outside-current-filter',total:99000}];
  const row={hotel,offers:[first,other],rating:4.5},before=JSON.stringify(row),html=owner.card(row);
  const primary=html.match(/<button class="primary"[^>]*data-card-entry="true"[^>]*>[\s\S]*?<\/button>/)?.[0];assert(primary);
  assert.match(primary,/data-action="offer"/,'card keeps the existing provider dispatch');
  assert(primary.includes('data-key="'+first.key+'"'),'clicked representative key is preserved, not replaced by hotel minimum');
  assert(primary.includes(provider==='fixture'?'Смотреть тур':'Номера и цены'),'label describes the actual existing route');
  assert(primary.includes('125500 ₽')&&primary.includes('2026-11-08'),'price and dates belong to the same representative');
  if(provider==='tourvisor'){
   const cached=JSDOM.fragment(owner.card({...row,offers:[{...first,cached:true}]}));
   assert.equal(cached.querySelector('.starting-price>span').textContent,'За 2 взр.');
  }
  const infantOffer={...first,raw:{infantCharge:{status:'unknown'}}};
  const infantCard=JSDOM.fragment(owner.card({...row,offers:[infantOffer]}));
  assert.equal(infantCard.querySelector('.starting-price>span').textContent,provider==='anex'?'Цена из поиска за 2 взр.':'За 2 взр. · весь тур');
  if(provider==='anex')assert.match(infantCard.querySelector('.fuel-note').textContent,/не подтвердил, входит ли доплата за младенца/);
  const more=html.match(/<div class="hotel-more has-variants">([\s\S]*?)<\/div>/)?.[1];assert(more);
  assert.equal((more.match(/<button /g)||[]).length,1,'only the subordinate list action remains in the card footer');
  assert.match(more,/class="text-button card-all-offers"/);assert.match(more,/data-action="all-offers" data-id="501"/);
  assert.match(more,/Туры списком \(2\)/,'count refers to this filtered offer array, not all hotel records');
  assert.equal((html.match(/data-action="hotel-details"/g)||[]).length,1,'hotel-name entry preserves information without a duplicate action');
  assert(html.includes('aria-label="Об отеле: Hotel &lt;&amp; family"'));
  assert.equal(JSON.stringify(row),before,'rendering cannot change offer identity, order, amounts or hotel inventory');
  const single=owner.card({hotel,offers:[first],rating:4.5});
  assert(!single.includes('card-all-offers')&&!single.includes('hotel-more'),'one current offer has no phantom list action or empty footer');
 }
 console.log('PASS Site224 card entry: live rooms/legacy distinction, representative key/price/date, independent filtered list, single-choice and unchanged inventory');
}

// Compare the actual summary owner with uncached full replacement. The pinned
// markup digest comes from the pre-O34 owner; DOM identity/work is checked apart
// from the generated strings, including edits made outside the application.
function summaryDOM({full=false,code=source}={}){
 const dom=new JSDOM('<section id="search"><form id="search-form"></form><div class="intro"></div><div id="applied-search"></div></section>'),document=dom.window.document,summary=document.querySelector('#applied-search');let parsed=0;
 const createElement=document.createElement.bind(document);document.createElement=tag=>{if(String(tag).toLowerCase()==='template')parsed++;return createElement(tag);};
 const ctx={document,Map,WeakMap,WeakSet,Array,JSON,Number,MutationObserver:dom.window.MutationObserver,esc,appliedPartyLabel,
  $:selector=>document.querySelector(selector),icon:name=>`<i data-icon="${name}"></i>`,
  state:{search:{origin:'Москва',country:'4',from:'2026-10-12',to:'2026-10-18',minNights:7,maxNights:7,adults:2,ages:[]},filters:{stars:[],meals:[],min:0,max:null}},
  destinationIds:()=>[],hotelCountText:n=>n+' отелей',countryNames:{'4':'Турция','1':'Египет','9':'Направление'},appliedDestination:()=>section(code,'function renderSummary(){','function editSearch(){').includes('destinationIds')?{country:ctx.state.search.country,resorts:[],hotelIds:[]}:ctx.state.search.country,destinationLabel:country=>({'4':'Турция','1':'Египет','9':'Направление <&"'}[country]||country),
  updateCompactSearch:()=>{},closeInlineSearchPicker:()=>{},departureScopeLabel:()=> 'Вылет',departureScopeValue:s=>s.from+' — '+s.to,
  durationText:()=>ctx.state.search.minNights+'–'+ctx.state.search.maxNights+' ночей',guestsText:()=>ctx.state.search.adults+' взрослых · '+ctx.state.search.ages.join('/'),
  budgetLabel:f=>f.min+'–'+(f.max??'любой'),filterCount:()=>ctx.state.filters.stars.length+ctx.state.filters.meals.length+(ctx.state.filters.min?1:0)+(ctx.state.filters.max===null?0:1)};
 if(full)ctx.paintGeneratedRoots=(container,entries)=>{container.innerHTML=entries.map(entry=>entry.markup).join('');};
 ctx.partyLabel=()=> '2 взрослых';ctx.shortAmount=n=>String(n);
 vm.createContext(ctx);vm.runInContext((full?'':generatedRootOwner(code))+section(code,'function renderSummary(){','function editSearch(){'),ctx);
 const observer=new dom.window.MutationObserver(()=>{});observer.observe(summary,{childList:true});
 return {dom,ctx,summary,render:()=>{ctx.renderSummary();return observer.takeRecords();},parsed:()=>parsed,
  close:()=>{observer.disconnect();dom.window.close();}};
}
{
 const current=summaryDOM(),draftAges=[13];
 try{
  const {ctx,summary}=current;
  vm.runInContext(app.match(/^const guestsText=[^\n]+/m)[0],ctx);
  const checks=[
   {ages:[7],desktop:'2 взр. · 1 реб. (7 лет)',mobile:'2 взр. · 1 реб. (7 лет)'},
   {ages:[10],desktop:'2 взр. · 1 реб. (10 лет)',mobile:'2 взр. · 1 реб. (10 лет)'},
   {ages:[0,10],desktop:'2 взр. · 2 реб. (до года, 10 лет)',mobile:'2 взр. · 2 реб. (до года, 10 лет)'},
   {ages:[],desktop:'2 взр.',mobile:'2 взрослых'}
  ];
  for(const {ages,desktop,mobile} of checks){
   ctx.state.search.ages=ages;ctx.draft={...ctx.state.search,ages:draftAges};current.render();
   const party=[...summary.querySelectorAll('.applied-trip dt')].find(node=>node.textContent==='Туристы');
   assert.equal(party.nextElementSibling.textContent,desktop,'desktop recap shows the applied party');
   const heading=observe(source,{kind:'results',ages,draftAges});
   assert.equal(new Map(heading.dom).get('#compact-details').textContent,'Вылет 2026-10-14 — 2026-10-16 · 7–10 ночей · '+mobile,'compact recap shows the applied party');
  }
 }finally{current.close();}
}
const subtreeElements=(records,key)=>records.reduce((sum,record)=>sum+[...record[key]].reduce((n,node)=>n+(node.nodeType===1?1+node.querySelectorAll('*').length:0),0),0);
{
 const current=summaryDOM(),{ctx,summary}=current,hotel='Coast Club <b>Семейный</b> & "Spa"';
 try{
  ctx.document.body.insertAdjacentHTML('beforeend','<div id="compact-search"><strong id="compact-route"></strong><span id="compact-details"></span><button class="secondary" data-action="top"></button></div><div id="results"><span id="route-label"></span><h2 id="results-title"></h2><p id="results-summary"></p><span class="sort-label"></span><span class="mobile-sort"></span></div>');
  Object.assign(ctx,{destinationIds:d=>d.hotelIds,destinationHotel:id=>id===501?{name:hotel,country:'4',resort:'Белек'}:null,
   hotelRestorePending:true,hotelCountText:n=>n===1?'1 отель':n+' отеля',responseFor:()=>({phase:'complete'}),catalogReady:true,departureScopeValue:()=> '12–18 октября',departureScopeText:()=> 'Вылет 12–18 октября'});
  vm.runInContext(section(app,'function destinationLabel(','function recentDestinations(')+section(app,'function resultDeliveryState(','function prepareSearchRun(')+section(app,'function renderResultSummary(','function paintResultCards('),ctx);
  const cases=[
   {hotelIds:[501],resorts:[],name:hotel,route:'Турция'},
   {hotelIds:[],resorts:['Кемер'],name:'Кемер',route:'Турция'},
   {hotelIds:[501,502],resorts:[],count:'2 отеля',route:'Турция'},
   {hotelIds:[],resorts:['Кемер','Белек'],count:'2 курорта',route:'Турция · 2 курорта'},
   {hotelIds:[502],resorts:[],count:'1 отель',route:'Турция'},
   {hotelIds:[],resorts:[],count:'',route:'Турция'}
  ];
  for(const {hotelIds,resorts,name,count,route} of cases){
   ctx.appliedDestination=()=>({country:'4',hotelId:hotelIds.length===1?hotelIds[0]:0,hotelIds,resorts});
   current.render();ctx.renderResultHeadings([{}],1,false);
   const compact=ctx.$('#compact-details');
   assert.equal(summary.querySelector('.applied-route strong').textContent,'Москва→'+route);
   assert.equal(ctx.$('#compact-route').textContent,'Москва → Турция');
   for(const view of [summary,compact]){
    const label=view.querySelector('.applied-destination-name');
    assert.equal(label?.textContent,name);assert.equal(label?.title,name);
   }
   assert(compact.textContent.startsWith((name||count||'')+(name||count?' · ':'')+'Вылет 12–18 октября'));
   assert(compact.textContent.includes('2 взрослых'));
  }
 }finally{current.close();}
}
const summaryBaseline=i>=0?fs.readFileSync(process.argv[i+1],'utf8'):source;
const historicalSummary="function renderSummary(){const s=state.search;paintGeneratedRoots($('#applied-search'),[{id:'',markup:`<div class=\"applied-main\"><div class=\"applied-route\"><span class=\"summary-icon\">${icon('plane')}</span><div><small>Маршрут</small><strong>${esc(s.origin)}<span>→</span>${esc(destinationLabel(appliedDestination()))}</strong></div></div><dl class=\"applied-trip\"><div><dt>${departureScopeLabel(s)}</dt><dd>${departureScopeValue(s)}</dd></div><div><dt>Отдых</dt><dd>${durationText()}</dd></div><div><dt>Туристы</dt><dd>${guestsText()}</dd></div></dl><button class=\"secondary\" data-action=\"edit-search\" aria-controls=\"search-form\" aria-expanded=\"false\">${icon('sliders')} Изменить поиск</button></div>`}]);}";
const historicalSummarySource=source.replace(section(source,'function renderSummary(){','function editSearch(){'),()=>historicalSummary+'\n');
{
 const current=summaryDOM(),legacy=summaryDOM({full:true,code:summaryBaseline});
 try{
  current.render();legacy.render();assert.equal(current.summary.innerHTML,legacy.summary.innerHTML,'original summary markup');
  const roots=[...current.summary.children],focused=current.summary.querySelector('[data-action="edit-search"]');focused.focus();
  const elements=current.summary.querySelectorAll('*').length;let removed=0,inserted=0,oldRemoved=0,oldInserted=0;
  for(let round=0;round<10;round++){
   const records=current.render(),oldRecords=legacy.render();removed+=subtreeElements(records,'removedNodes');inserted+=subtreeElements(records,'addedNodes');oldRemoved+=subtreeElements(oldRecords,'removedNodes');oldInserted+=subtreeElements(oldRecords,'addedNodes');
  }
  assert.equal(oldRemoved,elements*10);assert.equal(oldInserted,elements*10);assert.equal(removed,0);assert.equal(inserted,0);assert.equal(current.parsed(),0);
  roots.forEach((node,index)=>assert.strictEqual(current.summary.children[index],node));
  assert.strictEqual(current.ctx.document.activeElement,focused,'unchanged summary action focus survives');
  current.ctx.state.filters.max=150000;legacy.ctx.state.filters.max=150000;const changed=current.render();legacy.render();
  assert.equal(changed.flatMap(record=>[...record.removedNodes]).length,0,'approved compact summary keeps filter edits in chips and form');assert.equal(current.parsed(),0);assert.strictEqual(current.summary.firstElementChild,roots[0]);assert.strictEqual(current.ctx.document.activeElement,focused);
  assert.equal(current.summary.innerHTML,legacy.summary.innerHTML,'changed budget equals original full render');
  current.summary.querySelector('.applied-route strong').firstChild.data='stale';current.render();assert.equal(current.summary.innerHTML,legacy.summary.innerHTML,'character-data edit is repaired');
  current.summary.querySelector('[data-action="edit-search"]').setAttribute('aria-expanded','true');current.render();assert.equal(current.summary.innerHTML,legacy.summary.innerHTML,'live attribute edit is repaired');
  current.summary.appendChild(current.ctx.document.createElement('aside'));current.render();assert.equal(current.summary.innerHTML,legacy.summary.innerHTML,'extra root is removed');
  current.summary.querySelector('.applied-route').remove();current.render();assert.equal(current.summary.innerHTML,legacy.summary.innerHTML,'missing subtree is repaired');
  current.ctx.collapseSearch();assert.equal(current.ctx.document.querySelector('#search-form').hidden,true);assert.equal(current.ctx.document.querySelector('.intro').hidden,true);assert.equal(current.summary.hidden,false);assert(current.ctx.document.querySelector('#search').classList.contains('search-collapsed'));
  console.log(`PASS applied summary: ten unchanged refreshes remove/insert ${oldRemoved}→0/${oldInserted}→0 elements; filter change retains the compact summary; focus, collapse and live-DOM repair retained`);
 }finally{current.close();legacy.close();}
}
{
 const current=summaryDOM(),legacy=summaryDOM({full:true,code:summaryBaseline}),historical=summaryDOM({full:true,code:historicalSummarySource}),markup=[];let seed=34567;
 const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
 try{
  for(let round=0;round<100;round++){
   const state={search:{origin:['Москва','Гранд <&"','A\nB','Αθήνα'][round%4],country:['4','1','9'][round%3],from:'2026-10-'+String(1+round%27).padStart(2,'0'),to:'2026-11-'+String(1+round%27).padStart(2,'0'),minNights:1+Math.floor(random()*14),maxNights:15+Math.floor(random()*7),adults:1+Math.floor(random()*5),ages:[[],[0],[2,17],[0,8,17]][round%4]},filters:{stars:[[],[5],[5,3],[4,5]][round%4].slice(),meals:[[],['AI'],['BB','UAI'],['Питание <&"']][round%4].slice(),min:round%2?50000+round:0,max:round%3?150000+round:null}};
   current.ctx.state=state;legacy.ctx.state=structuredClone(state);const before=JSON.stringify(state);current.render();legacy.render();
   assert.equal(current.summary.innerHTML,legacy.summary.innerHTML,'changed search/filter summary equals uncached rendering');assert.equal(JSON.stringify(state),before,'summary preserves raw search/filter values and order');
   historical.ctx.state=structuredClone(state);historical.render();markup.push(historical.summary.innerHTML);
  }
  const digest=crypto.createHash('sha256').update(JSON.stringify(markup)).digest('hex');
  assert.equal(digest,'8d70225f024d799e8be04095f7d1693906daee940ba212b594c1799e11458c01','approved compact summary for 100 search/filter states');
  historical.close();console.log('PASS summary parity: 100 original search/filter/escaping/party states; digest '+digest+'; raw input order preserved');
 }finally{current.close();legacy.close();}
}
// Identical keys in independent containers must never share a dirty/markup
// binding. Also prove that invalidation is needed, rather than testing a cache.
{
 const dom=new JSDOM('<div id="a"></div><div id="b"></div>'),document=dom.window.document,ctx={document,Map,WeakMap,WeakSet,MutationObserver:dom.window.MutationObserver};
 ctx.partyLabel=()=> '2 взрослых';ctx.shortAmount=n=>String(n);
 vm.createContext(ctx);vm.runInContext(generatedRootOwner(source),ctx);
 const a=document.querySelector('#a'),b=document.querySelector('#b'),entries=[{id:'same',markup:'<button id="same">Current</button>'}];
 try{
 ctx.paintGeneratedRoots(a,entries);ctx.paintGeneratedRoots(b,entries);const other=b.firstChild;a.firstChild.textContent='stale';ctx.paintGeneratedRoots(a,entries);ctx.paintGeneratedRoots(b,entries);
  assert.equal(a.textContent,'Current');assert.strictEqual(b.firstChild,other,'container bindings are independent');
  const clean=a.firstChild;assert.equal(ctx.appendGeneratedRoots(a,[]),true);assert.strictEqual(a.firstChild,clean,'empty append keeps an unchanged generated root');
  a.firstChild.textContent='dirty';const dirty=a.firstChild;assert.equal(ctx.appendGeneratedRoots(a,[]),true);assert.notStrictEqual(a.firstChild,dirty,'empty append replaces a known externally dirtied root');assert.equal(a.textContent,'Current');
  a.append(document.createElement('span'));assert.equal(ctx.appendGeneratedRoots(a,[]),false,'an unknown inserted root fails closed for a full-render fallback');
  assert.equal(ctx.appendGeneratedRoots(document.createElement('div'),[]),false,'an unbound root fails closed');
 }finally{dom.window.close();}
 const mutated=summaryDOM({code:source.replace('previous&&!dirty.has(previous)&&known.get(previous)===markup?previous:parseGeneratedRoot(markup)','previous&&known.get(previous)===markup?previous:parseGeneratedRoot(markup)')});
 try{mutated.render();mutated.summary.querySelector('.applied-route strong').textContent='stale';mutated.render();assert.equal(mutated.summary.querySelector('.applied-route strong').textContent,'stale','missing mutation invalidation is detected');}finally{mutated.close();}
}

// Progressive calendar updates keep exact full-render markup, but unchanged
// date roots must survive provider/status refreshes. Live-only edits still
// invalidate the generated-markup binding and are repaired on the next pass.
function calendarDOM(code=source){
 const dom=new JSDOM('<section id="price-calendar"><button class="result-calendar-disclosure"></button><span id="result-calendar-range"></span><div class="result-date-heading"><p id="calendar-units"></p><p id="calendar-month-label"></p></div><div id="calendar-preview"><p id="calendar-minimum-legend"></p><div><span id="calendar-selected-date"></span></div><p id="calendar-caption"></p><div id="price-strip"></div><button id="clear-date"></button></div></section>'),document=dom.window.document,strip=document.querySelector('#price-strip');
 let prices=Array.from({length:21},(_,i)=>100000+i*1000),parsed=0,formattedDates=0;
 const createElement=document.createElement.bind(document);document.createElement=tag=>{if(String(tag).toLowerCase()==='template')parsed++;return createElement(tag);};
 const addDays=(day,n)=>{const date=new Date(day+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+n);return date.toISOString().slice(0,10);};
 const ctx={document,Map,WeakMap,WeakSet,Array,JSON,Number,Math,MutationObserver:dom.window.MutationObserver,innerWidth:1280,data:{scenario:'fixture'},
  state:{search:{from:'2026-10-01',to:'2026-10-21',ages:[]},filters:{meals:['AI']},selectedDate:null},hotels:[],resultCalendar:{hotels:[],observations:[],remotePrices:[],observationPrices:[],phase:'complete'},
  $:selector=>document.querySelector(selector),addDays,calendarMinimums:days=>days.map((_,i)=>prices[i]??null),calendarSourceLabel:()=> 'Найденные цены',
  calendarScope:()=>({destination:'Турция <&',filters:['meal']}),guestsText:()=> '2 взрослых',durationText:()=> '7–10 ночей',dateLong:day=>{formattedDates++;return 'long:'+day;},dateText:day=>'date:'+day,money:value=>value+' ₽',
  dateObj:day=>new Date(day+'T12:00:00Z'),rangeText:(from,to)=>from+' — '+to,loadResultCalendar:()=>{},refreshEmptyCalendarContext:()=>{}};
 ctx.partyLabel=()=> '2 взрослых';ctx.shortAmount=n=>String(n);
 vm.createContext(ctx);vm.runInContext(section(app,'const dayFormatter=','const money =')+'\n'+app.match(/^const formatDate=[^\n]+/m)[0]+'\n'+app.match(/^const departureRangeText=[^\n]+/m)[0],ctx);vm.runInContext(owner(code,'calendar'),ctx);
 const observer=new dom.window.MutationObserver(()=>{});observer.observe(strip,{childList:true});
 return {dom,ctx,strip,render:(...args)=>{ctx.renderCalendarStrip(...args);return observer.takeRecords();},parsed:()=>parsed,formattedDates:()=>formattedDates,
  setPrice:(index,value)=>{prices[index]=value;},setPrices:value=>{prices=value.slice();},markup:()=>vm.runInContext('calendarStripHTML(resultCalendarModel())',ctx),
  close:()=>{observer.disconnect();dom.window.close();}};
}
{
 const family=calendarDOM();
 try{
  family.setPrice(1,100000);
  const units=family.ctx.document.querySelector('#calendar-units');
  for(const [ages,expected] of [[[],'От, тыс. ₽ · весь тур'],[[1],'От, тыс. ₽ · доплата за младенца уточняется'],[[7,0],'От, тыс. ₽ · доплата за младенца уточняется'],[[2],'От, тыс. ₽ · весь тур']]){
   family.ctx.state.search.ages=ages;family.render();
   assert.equal(units.textContent,expected);
   assert.equal(family.strip.querySelectorAll('.date-price.best').length,2,'both tied daily minima retain their amounts regardless of party');
  }
 }finally{family.close();}
}
{
 const calendar=calendarDOM();
 try{
  const {ctx,strip}=calendar,items=[{offers:[{day:'2026-10-01',total:97000},{day:'2026-10-02',total:88000}]}];
  vm.runInContext(section(source,'function resultCalendarDays(','function resultCalendarSnapshot(')+section(source,'function positivePriceMinimum2(','function calendarMinimums('),ctx);
  ctx.data.scenario='live';
  const saved={day:'2026-10-01',total:69499,cached:true,key:'observation'};
  const current={...saved,cached:false,key:'live'};
  ctx.resultCalendar.remotePrices=[];ctx.resultCalendar.observationPrices=[];
  for(const [offers,source] of [[[saved],'saved'],[[saved,current],'results'],[[current,saved],'results'],[[{...current,total:70000},saved],'saved']]){
   const rows=offers.map(o=>({offers:[o]}));
   ctx.state.selectedDate=null;calendar.render(rows);ctx.state.selectedDate=saved.day;calendar.render(rows,true);
   const target=ctx.document.querySelector('#calendar-selected-date');
   assert.equal(ctx.resultCalendarModel().minimumSource,source);
   assert.equal(target.querySelector('button')?.dataset.key,source==='saved'?'observation':'live');
   if(source==='saved')assert.equal(target.textContent,'Посмотреть вариант');
  }
  ctx.state.selectedDate=null;ctx.state.search.to=saved.day;vm.runInContext('expandedResultCalendarDay=state.search.from',ctx);
  calendar.render([{offers:[saved]}]);assert.match(strip.textContent,/Ранее от 69499/);
  vm.runInContext('resultCalendarMobile=true',ctx);ctx.syncResultCalendarDisclosure();
  const text=selector=>ctx.document.querySelector(selector).textContent,range=()=>text('#result-calendar-range');
  const calendarClass=value=>ctx.document.querySelector('#price-calendar').classList.contains(value);
  assert.match(range(),/ранее от 69499/);
  const exact=price=>calendar.render([{offers:[{...current,total:price}]}]);
  exact(159059);
  assert.match(range(),/· от 159059\u00a0₽$/,'mobile summary uses the current inventory, including changes on the same day');
  ctx.state.search.ages=[1];exact(159059);assert.match(range(),/доплата за младенца уточняется$/);
  ctx.state.search.ages=[];
  ctx.toggleResultCalendarDisclosure();assert.doesNotMatch(range(),/159059/,'open calendar owns the amount');
  ctx.toggleResultCalendarDisclosure();
  ctx.resultCalendar.remotePrices=[149999];exact(159059);assert.match(range(),/ранее от 149999\u00a0₽$/,'cheaper saved amount keeps its source');
  ctx.resultCalendar.remotePrices=[];
  ctx.searchResponse={pending:false};
  for(const amount of [null,0,-1,'69499',NaN,Infinity]){
   ctx.resultCalendar.remotePrices=[amount];calendar.render([]);
   assert.match(range(),/нет цены по фильтрам$/);assert.doesNotMatch(range(),/₽/);
   exact(159059);assert.match(range(),/· от 159059\u00a0₽$/,'invalid calendar data cannot replace a live price');
  }
  ctx.resultCalendar.remotePrices=[];
  ctx.searchResponse.pending=true;exact(null);assert.match(range(),/цена уточняется$/);
  ctx.searchResponse.pending=false;
  vm.runInContext('resultCalendarMobile=false;expandedResultCalendarDay=""',ctx);
  const compact=()=>text('#result-calendar-compact-price');
  exact(null);assert.equal(compact(),'Нет цены по фильтрам');assert(calendarClass('no-minimum'));
  assert.doesNotMatch(text('#result-calendar-compact-note'),/Найденные цены|весь тур/);
  ctx.resultCalendar.phase='loading';exact(null);assert.equal(compact(),'Цена уточняется');
  ctx.resultCalendar.phase='error';exact(null);assert.equal(compact(),'Цена неизвестна');
  assert.match(text('#result-calendar-compact-note'),/База цен временно недоступна/);
  ctx.resultCalendar.phase='complete';exact(159059);assert.equal(compact(),'от 159059 ₽');assert(!calendarClass('no-minimum'));
  vm.runInContext('expandedResultCalendarDay=state.search.from',ctx);
  calendar.render([{offers:[saved]}]);
  ctx.resultCalendar.remotePrices=[60000];ctx.state.selectedDate=saved.day;
  calendar.render([{offers:[saved]}],true);
  assert.equal(ctx.document.querySelector('#calendar-selected-date button'),null,'a past calendar price alone cannot open a tour');
  ctx.state.search.to='2026-10-21';ctx.resultCalendar.remotePrices=[];
  ctx.state.selectedDate=null;ctx.data.scenario='fixture';
  let calls=0;
  const calculate=ctx.prepareResultCalendarBase;
  ctx.prepareResultCalendarBase=(inventory)=>{calls++;return calculate(inventory);};
  const prices=()=>Array.from(strip.querySelectorAll('strong'),node=>node.textContent);
  calendar.render(items);
  const initial=prices();
  ctx.state.selectedDate='2026-10-01';
  calendar.render(items.slice(0,1),true);
  assert.equal(strip.firstElementChild.getAttribute('aria-pressed'),'true');
  assert.deepEqual(prices(),initial,'selecting one date keeps prices across the full range');
  ctx.state.selectedDate=null;
  calendar.render(items,true);
  assert.equal(strip.firstElementChild.getAttribute('aria-pressed'),'false');
  assert.deepEqual(prices(),initial,'clearing selection keeps prices across the full range');
  assert.equal(calls,1,'date-only renders reuse the prepared base');
  calendar.render([{offers:[{day:'2026-10-01',total:76000}]}]);
  assert.equal(calls,2,'a regular render refreshes the base from current offers');
  assert.equal(prices()[0],'76000');
  ctx.state.selectedDate='2026-10-01';
  ctx.loadResultCalendar=()=>{ctx.resultCalendar={basePrices:[],remotePrices:[],observationPrices:[],phase:'loading'};};
  calendar.setPrice(0,71000);
  calendar.render(items,true);
  assert.equal(calls,3,'date-only renders prepare the base if the calendar request changed');
  assert.equal(prices()[0],'71000');
 }finally{calendar.close();}
}
const calendarRoots=(records,key)=>records.reduce((sum,record)=>sum+[...record[key]].filter(node=>node.matches?.('.date-price')).length,0);
{
 const current=calendarDOM(),legacy=calendarDOM(source.replace('paintCalendarStrip(strip,calendarStripEntries(model));','strip.innerHTML=calendarStripHTML(model);'));
 try{
  current.render();legacy.render();let removed=0,inserted=0,legacyRemoved=0,legacyInserted=0;
  const initialFormats=current.formattedDates();assert.equal(initialFormats,21,'each initial date has a label');
  const original=[...current.strip.children],focused=original[5];focused.focus();
  for(let i=0;i<10;i++){
   const records=current.render(),legacyRecords=legacy.render();
   removed+=calendarRoots(records,'removedNodes');inserted+=calendarRoots(records,'addedNodes');legacyRemoved+=calendarRoots(legacyRecords,'removedNodes');legacyInserted+=calendarRoots(legacyRecords,'addedNodes');
  }
  assert.equal(legacyRemoved,210,'legacy ten-refresh baseline removes every date root');assert.equal(legacyInserted,210,'legacy ten-refresh baseline inserts every date root');
  assert.equal(removed,0,'ten unchanged refreshes remove no date roots');assert.equal(inserted,0,'ten unchanged refreshes insert no date roots');assert.equal(current.parsed(),0,'unchanged refreshes parse no date roots');
  assert.equal(current.formattedDates(),initialFormats,'ten unchanged refreshes reuse every date label');
  original.forEach((node,index)=>assert.strictEqual(current.strip.children[index],node));assert.strictEqual(current.ctx.document.activeElement,focused,'unchanged focused date survives');
  current.setPrice(10,110500);legacy.setPrice(10,110500);const changed=current.render();legacy.render();
  assert.equal(calendarRoots(changed,'removedNodes'),1,'one non-extreme price change removes one date');assert.equal(calendarRoots(changed,'addedNodes'),1,'one non-extreme price change inserts one date');assert.equal(current.parsed(),1,'one non-extreme price change parses one date');
  assert.equal(current.strip.innerHTML,legacy.strip.innerHTML,'changed-price markup matches a full render');
  assert.equal(current.formattedDates(),initialFormats,'a new price still reuses the day label');
  current.setPrice(11,91000);legacy.setPrice(11,91000);current.render();legacy.render();
  assert.equal(current.strip.querySelector('.best').dataset.date,'2026-10-12','a new minimum also clears the old highlight');
  assert.equal(current.strip.querySelectorAll('.best').length,1);
  current.ctx.state.selectedDate='2026-10-06';legacy.ctx.state.selectedDate='2026-10-06';current.render();legacy.render();
  assert.equal(current.strip.innerHTML,legacy.strip.innerHTML,'selected date markup/aria matches a full render');assert.equal(current.strip.querySelector('[data-date="2026-10-06"]').getAttribute('aria-pressed'),'true');
  current.strip.querySelector('[data-date="2026-10-12"] strong').textContent='stale';current.render();
  assert.notEqual(current.strip.querySelector('[data-date="2026-10-12"] strong').textContent,'stale','live-only date mutation is repaired');
  console.log('PASS progressive calendar: 10 unchanged 21-day updates remove/insert 210→0 roots; one non-extreme price change parses/replaces 1; exact markup, focus, selection and stale-DOM repair retained');
 }finally{current.close();legacy.close();}
}
{
 const current=calendarDOM(),reference=new JSDOM('<div id="price-strip"></div>'),expected=reference.window.document.querySelector('#price-strip');let seed=97531;
 const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
 try{
  for(let round=0;round<90;round++){
   const length=1+Math.floor(random()*31),prices=Array.from({length},()=>random()<.2?null:Math.floor(random()*20)*1000+.5);
   current.ctx.state.search.to=new Date(Date.parse('2026-10-01T00:00:00Z')+(length-1)*86400000).toISOString().slice(0,10);current.ctx.state.selectedDate=random()<.5?null:'2026-10-'+String(1+Math.floor(random()*length)).padStart(2,'0');current.ctx.resultCalendar.phase=['loading','error','partial','complete'][round%4];current.setPrices(prices);
   const before=JSON.stringify(prices);current.render();
   const singleDay=length===1&&typeof current.ctx.toggleResultCalendarDisclosure==='function';
   if(singleDay){
    assert.equal(current.ctx.document.querySelector('.result-calendar-disclosure').getAttribute('aria-expanded'),'false');
    current.ctx.toggleResultCalendarDisclosure();
   }
   expected.innerHTML=current.markup();assert.equal(current.strip.innerHTML,expected.innerHTML,'progressive calendar DOM equals uncached full markup');assert.equal(JSON.stringify(prices),before,'calendar rendering preserves price inputs');
   if(singleDay)current.ctx.toggleResultCalendarDisclosure();
  }
 }finally{current.close();reference.window.close();}
 console.log('PASS calendar DOM parity: 90 ranges/price-null/minimum/selection/phase sequences; raw price order unchanged; supplier/lead HTTP 0');
}

// Progressive updates must keep current markup while retaining unchanged live
// articles and photos. Compare against the old full-innerHTML DOM independently.
function cardDOM(code=source){
 const dom=new JSDOM('<main id="results"><div id="cards"></div></main>'),document=dom.window.document,cards=document.querySelector('#cards');let parsed=0,cardCalls=0;
 const createElement=document.createElement.bind(document);document.createElement=tag=>{if(String(tag).toLowerCase()==='template')parsed++;return createElement(tag);};
 const ctx={document,Map,WeakMap,WeakSet,Array,JSON,Number,Math,CSS:{escape:s=>String(s)},MutationObserver:dom.window.MutationObserver,scrollY:400,
  window:{scrollTo:()=>{}},$:s=>document.querySelector(s),data:{scenario:'live'},
  state:{search:{country:'4'},filters:{meals:[]},selectedDate:null,sort:'price',onlyFavorites:false},
  cardHTML:({hotel:h,offers})=>{cardCalls++;return `<article class="hotel-card" id="hotel-${h.id}" data-hotel-id="${h.id}"><img src="/photo-${h.photo||0}.jpg" alt="${esc(h.name)}"><h3>${esc(h.name)}</h3><strong>${offers[0].total}</strong><button data-action="offer" data-key="${offers[0].key}">Тур</button></article>`;},
  emptyResultsHTML:()=>'<p class="empty">Нет подходящих туров</p>'};
 dom.window.HTMLElement.prototype.getClientRects=function(){return [{}];};
 dom.window.HTMLElement.prototype.getBoundingClientRect=function(){return {top:100};};
 ctx.partyLabel=()=> '2 взрослых';ctx.shortAmount=n=>String(n);
 vm.createContext(ctx);vm.runInContext(owner(code,'results')+'\n'+section(code,'function focusReference(','function capturePageReturn('),ctx);
 const observer=new dom.window.MutationObserver(()=>{});observer.observe(cards,{childList:true});
 return {dom,ctx,cards,render:items=>{ctx.renderResultCards(items);return observer.takeRecords();},parsed:()=>parsed,
  cardCalls:()=>cardCalls,more:()=>vm.runInContext('renderedCardLimit+=24;',ctx),paginate:items=>{ctx.__items=items;vm.runInContext('renderedResultItems=__items;renderMoreResultCards();',ctx);return observer.takeRecords();},close:()=>{observer.disconnect();dom.window.close();}};
}
const entry=(id,total=100000+id)=>({hotel:{id,name:'Hotel <& '+id,photo:id%3},offers:[{key:'tour-'+id,total}]});
const removedArticles=records=>records.reduce((sum,r)=>sum+[...r.removedNodes].filter(n=>n.matches?.('.hotel-card')).length,0);
{
 const h=cardDOM(),items=Array.from({length:55},(_,i)=>entry(i+1)),before=JSON.stringify(items);
 try{
  h.render(items);const original=[...h.cards.querySelectorAll('.hotel-card')],photo=original[3].querySelector('img'),focus=original[3].querySelector('button');focus.focus();
  assert.equal(original.length,24);assert.equal(h.cards.querySelector('[data-action="more-cards"] span').textContent,'Показано 24 из 55');
  for(let i=0;i<10;i++)assert.equal(removedArticles(h.render(items)),0,'unchanged provider/status refresh removes no articles');
  assert.equal(h.parsed(),0,'ten unchanged 24-card refreshes parse zero card/load-more roots');
  original.forEach(n=>assert.strictEqual(h.cards.querySelector('#'+n.id),n));assert.strictEqual(original[3].querySelector('img'),photo);assert.strictEqual(h.ctx.document.activeElement,focus);
  const changed=items.map((e,i)=>i===3?{...e,offers:[{...e.offers[0],total:133500.5}]}:e);
  assert.equal(removedArticles(h.render(changed)),1,'one changed current price replaces only its article');
  assert.equal(h.parsed(),1,'one price change parses exactly its changed article');
  assert.equal(h.cards.querySelector('#hotel-4 strong').textContent,'133500.5');assert.notStrictEqual(h.cards.querySelector('#hotel-4'),original[3]);assert.equal(h.ctx.document.activeElement.dataset.key,'tour-4','focused action restored on replaced article');
  original.filter((_,i)=>i!==3).forEach(n=>assert.strictEqual(h.cards.querySelector('#'+n.id),n));
  const current=[...h.cards.querySelectorAll('.hotel-card')];h.more();assert.equal(removedArticles(h.render(changed)),0,'load more retains the first 24 articles');assert.equal(h.cards.querySelectorAll('.hotel-card').length,48);current.forEach(n=>assert.strictEqual(h.cards.querySelector('#'+n.id),n));
  const reordered=[...changed].reverse();h.render(reordered);assert.deepEqual([...h.cards.querySelectorAll('.hotel-card')].map(n=>n.dataset.hotelId),reordered.slice(0,48).map(e=>String(e.hotel.id)),'sort follows current result order');
  h.ctx.state.filters.meals=['AI'];const reset=h.render(reordered);assert.equal(h.cards.querySelectorAll('.hotel-card').length,24,'changed filter scope resets the existing limit');assert.equal(removedArticles(reset),48,'changed search/filter scope retains the original full replacement path');
  h.render([]);assert.equal(h.cards.innerHTML,h.ctx.emptyResultsHTML());h.render(items.slice(0,1));assert.equal(h.cards.querySelectorAll('.hotel-card').length,1);assert.equal(h.cards.querySelector('[data-action="more-cards"]'),null);
  assert.equal(JSON.stringify(items),before,'render preserves raw hotel/offer inputs');
  console.log('PASS progressive cards: 10 unchanged 24-card updates parse 250→0 roots and remove 240→0 articles; one price update parses/replaces 1; photo/focus/order/load-more/filter reset retained; no wall-clock or whole-page timing claim');
 }finally{h.close();}
}
{
 const current=cardDOM(),previous=cardDOM(previousEntrySource),items=Array.from({length:1000},(_,i)=>entry(i+1));
 try{
 current.render(items);previous.render(items);const retained=[...current.cards.querySelectorAll('.hotel-card')];
  retained[0].querySelector('strong').textContent='stale price';
  while(current.cards.querySelector('[data-action="more-cards"]'))current.paginate(items);
  while(previous.cards.querySelector('[data-action="more-cards"]'))previous.paginate(items);
  assert.equal(current.cardCalls(),1000,'append path builds every card exactly once including initial page');
  assert.equal(previous.cardCalls(),21664,'prior path repeatedly rebuilds already displayed card markup');
  assert.equal(current.cards.innerHTML,previous.cards.innerHTML,'all-page final DOM exactly matches prior reconciliation');
  assert.deepEqual([...current.cards.querySelectorAll('.hotel-card')].map(card=>card.dataset.hotelId),items.map(item=>String(item.hotel.id)),'all-page order remains exact');
  assert.equal(current.cards.querySelector('#hotel-1 strong').textContent,'100001','append path repairs externally dirtied retained markup');
  retained.slice(1).forEach(card=>assert.strictEqual(current.cards.querySelector('#'+card.id),card,'clean initial live articles retain identity through all pages'));
 }finally{current.close();previous.close();}
 console.log('PASS all-page pagination DOM: 1,000 exact cards/order; clean live identity and stale-DOM repair retained; cardHTML including initial page 21,664→1,000');
}
{
 const h=cardDOM(),reference=new JSDOM('<div id="cards"></div>'),expected=reference.window.document.querySelector('#cards');let seed=12345;
 const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
 try{
  for(let i=0;i<90;i++){
   const items=Array.from({length:Math.floor(random()*35)},()=>{const id=Math.floor(random()*18)+1,e=entry(id,Math.floor(random()*10)*100+.5);e.hotel.name=['Hotel <&','Гранд "Отель"','A\nB'][i%3]+id;e.hotel.photo=Math.floor(random()*4);return e;});
   const html=items.length?items.slice(0,24).map(h.ctx.cardHTML).join('')+(items.length>24?`<button type="button" class="secondary load-more-cards" data-action="more-cards">Показать ещё ${Math.min(24,items.length-24)} отеля <span>Показано 24 из ${items.length}</span></button>`:''):h.ctx.emptyResultsHTML();
   expected.innerHTML=html;h.render(items);assert.equal(h.cards.innerHTML,expected.innerHTML,'actual DOM equals uncached full rendering, including duplicate IDs/Unicode/escaping/empty states');
  }
  // Live-only DOM edits are repaired by exact equality, never trusted as a cache.
  const items=[entry(1),entry(2)];h.render(items);h.cards.querySelector('#hotel-1 strong').textContent='stale price';h.cards.querySelector('#hotel-2 img').src='/stale.jpg';h.render(items);
  assert.equal(h.cards.querySelector('#hotel-1 strong').textContent,'100001');assert.equal(h.cards.querySelector('#hotel-2 img').getAttribute('src'),'/photo-2.jpg');
 }finally{h.close();reference.window.close();}
 const mutated=cardDOM(source.replace('previous&&!dirty.has(previous)&&known.get(previous)===markup?previous:parseGeneratedRoot(markup)','previous||parseGeneratedRoot(markup)'));
 try{mutated.render([entry(1,100)]);mutated.render([entry(1,200)]);assert.notEqual(mutated.cards.querySelector('strong').textContent,'200','stale-node-reuse mutation is detected');}finally{mutated.close();}
 console.log('PASS actual DOM parity: 90 progressive sequences; duplicate IDs, escaping, empty/repopulation, stale DOM edits and equality mutation covered; supplier/lead HTTP 0');
}

// Run the actual ranking owner against the previous comparator independently.
// Sort keys may be reused within one call, never across changing result data.
const popularityCode=fs.readFileSync(path.resolve(__dirname,'../v2/prototype-search/hotel-popularity-v1.js'),'utf8');
function rankingOwner(code=source){
 const work={score:0,rank:0,offers:0,rating:0};
 const ctx={window:{AnyTourTopHotelLegacyIds:[5,2,9,5,0,'bad',7]},hotels:[],state:{sort:'recommended',search:{},filters:{}},work,
  hotelOfferPredicateForDates:()=>()=>true,
  hotelOffers:h=>{work.offers++;return h.offers||[];}};
 ctx.partyLabel=()=> '2 взрослых';ctx.shortAmount=n=>String(n);
 vm.createContext(ctx);vm.runInContext(popularityCode,ctx);ctx.popularity=ctx.window.AnyTourHotelPopularityV1;
 const ratingLine=code.match(/^const ratingValue=[^\n]+/m)[0].replace('const ratingValue=','const actualRatingValue=');
 vm.runInContext(ratingLine+'\nfunction ratingValue(h){work.rating++;return actualRatingValue(h)}\n'+section(code,'function recommendedHotelScore(','function calendarMinimums('),ctx);
 vm.runInContext('const scoreOwner=recommendedHotelScore,rankOwner=recommendedHotelRank;recommendedHotelScore=(...args)=>{work.score++;return scoreOwner(...args);};recommendedHotelRank=h=>{work.rank++;return rankOwner(h);};',ctx);
 return {ctx,work,run:()=>{work.score=work.rank=work.offers=work.rating=0;return ctx.results();}};
}
function previousRanking(hotels,sort,popularity){
 const rating=h=>Number.isFinite(h.rating)&&h.rating>0&&h.rating<=5?h.rating:null;
 const score=h=>(rating(h)??0)+(h.beach!==null&&h.beach<=150?.2:0)+(popularity?.boost(h)||0);
 const rank=h=>{const value=popularity?.rank(h);return Number.isInteger(value)?value:Number.MAX_SAFE_INTEGER;};
 return hotels.map(h=>({hotel:h,offers:h.offers||[]})).filter(r=>r.offers.length).sort((a,b)=>sort==='price'?a.offers[0].total-b.offers[0].total:sort==='rating'?(rating(b.hotel)??0)-(rating(a.hotel)??0):score(b.hotel)-score(a.hotel)||rank(a.hotel)-rank(b.hotel)||a.offers[0].total-b.offers[0].total);
}
const ranking=rankingOwner(),rankingRecords=[];
function checkRanking(label,rows,sort){
 const before=structuredClone(rows);ranking.ctx.hotels=rows;ranking.ctx.state.sort=sort;
 const actual=ranking.run(),expected=previousRanking(rows,sort,ranking.ctx.popularity);
 assert.equal(actual.length,expected.length,label+' membership');
 actual.forEach((row,i)=>{assert.strictEqual(row.hotel,expected[i].hotel,label+' raw hotel/order');assert.strictEqual(row.offers,expected[i].offers,label+' raw offer array');});
 assert.deepEqual(rows,before,label+' never sorts or decorates source objects');
 assert.equal(ranking.work.offers,rows.length,label+' one current inventory read per hotel');
 if(!process.argv.includes('--capture')){
  const ranked=sort!=='price'&&sort!=='rating'&&actual.length>1;
  assert.equal(ranking.work.score,ranked?actual.length:0,label+' bounded score work');
  assert.equal(ranking.work.rank,ranked?actual.length:0,label+' bounded rank work');
 }
 rankingRecords.push([label,actual.map(r=>[r.hotel.id,r.offers[0].key])]);return actual;
}
const sortModes=['recommended','price','rating','unknown',''];
let rankingSeed=24681357;
const rankingRandom=()=>((rankingSeed=(rankingSeed*1664525+1013904223)>>>0)/4294967296);
function rankingRows(n){
 const rows=Array.from({length:n},(_,i)=>({id:i%11, rating:[null,NaN,-1,0,4.5,5,6,Infinity][i%8],beach:[null,0,150,151,undefined][i%5],
  legacyIds:[[],[2,5,'9',0,-1],['bad'],[7],null,[99],[9,9]][i%7],
  offers:i%9===0?[]:[{key:'tour-'+i,total:[100,.5,100,200,NaN,Infinity][i%6]}]}));
 for(let i=rows.length-1;i>0;i--){const j=Math.floor(rankingRandom()*(i+1));[rows[i],rows[j]]=[rows[j],rows[i]];}return rows;
}
for(let round=0;round<12;round++)for(const n of [0,1,2,17,64])for(const sort of sortModes)checkRanking(round+':'+n+':'+sort,rankingRows(n),sort);
const progressive=rankingRows(35);progressive.push(progressive[3]);
for(let i=0;i<20;i++){
 const row=progressive[i%progressive.length];row.rating=i%2?5:1;row.legacyIds=[i%2?5:2];row.offers=[{key:'current-'+i,total:i*100+.5}];
 if(i%4===0)progressive.reverse();for(const sort of sortModes)checkRanking('progressive:'+i+':'+sort,progressive,sort);
}
const tied=Array.from({length:8},(_,i)=>({id:i,rating:4,beach:null,legacyIds:[],offers:[{key:'tie-'+i,total:100}]}));
assert.deepEqual(Array.from(checkRanking('stable ties',tied,'recommended'),r=>r.hotel.id),tied.map(h=>h.id));
const workRows=rankingRows(500).map((h,i)=>({...h,offers:[{key:'work-'+i,total:i%5*100+100}]}));
const previousRatingSnapshotSource=source
 .replace('function recommendedHotelScore(h,rating=ratingValue(h)){return (rating??0)', 'function recommendedHotelScore(h){return (ratingValue(h)??0)')
 .replace('key:rating?(row.rating??0)', 'key:rating?(ratingValue(row.hotel)??0)')
 .replace('recommendedHotelScore(row.hotel,row.rating)', 'recommendedHotelScore(row.hotel)')
 .replace('const hotelRating=ratingValue(h),rated=hotelRating>=4.5', 'const rated=ratingValue(h)>=4.5')
 .replace('value.items.push({hotel:h,offers,rating:hotelRating})', 'value.items.push({hotel:h,offers})');
const previousRatingSnapshot=rankingOwner(previousRatingSnapshotSource);previousRatingSnapshot.ctx.hotels=workRows;previousRatingSnapshot.ctx.state.sort='recommended';previousRatingSnapshot.run();
const oldRanking=rankingOwner(source.replace(section(source,'function results(){','function calendarMinimums('),'function results(){return hotels.map(h=>({hotel:h,offers:hotelOffers(h)})).filter(r=>r.offers.length).sort((a,b)=>state.sort===\'price\'?a.offers[0].total-b.offers[0].total:state.sort===\'rating\'?(ratingValue(b.hotel)??0)-(ratingValue(a.hotel)??0):recommendedHotelScore(b.hotel)-recommendedHotelScore(a.hotel)||recommendedHotelRank(a.hotel)-recommendedHotelRank(b.hotel)||a.offers[0].total-b.offers[0].total);}\n'));
oldRanking.ctx.hotels=workRows;oldRanking.run();checkRanking('500-hotel work',workRows,'recommended');
const rankingDigest=crypto.createHash('sha256').update(JSON.stringify(rankingRecords)).digest('hex');
assert.equal(rankingDigest,'0caebd4a34f08845d2ac70a75d763440b218c0e74c18f7cca295fbf33193fd92','pre-optimization ranking digest');
assert(oldRanking.work.score>ranking.work.score*10&&oldRanking.work.rank>ranking.work.rank*8,'bounded recommended-ranking work');
assert.deepEqual([previousRatingSnapshot.work.rating,ranking.work.rating],[1000,500],'inventory rating snapshot reused by recommended sorting');
const rankMutation=rankingOwner(source.replace('a.rank-b.rank','b.rank-a.rank'));
rankMutation.ctx.hotels=[2,5].map(id=>({id,rating:4,beach:null,legacyIds:[id],offers:[{key:'rank-'+id,total:100}]}));
assert.notDeepEqual(Array.from(rankMutation.run(),r=>r.hotel.id),previousRanking(rankMutation.ctx.hotels,'recommended',rankMutation.ctx.popularity).map(r=>r.hotel.id),'popularity tie-break mutation detected');
console.log('PASS actual result ranking: '+rankingRecords.length+' independent order/reference/progressive observations; digest '+rankingDigest+'; score work '+oldRanking.work.score+' → '+ranking.work.score+', rank work '+oldRanking.work.rank+' → '+ranking.work.rank+', 500-hotel ratingValue calls '+previousRatingSnapshot.work.rating+' → '+ranking.work.rating+'; supplier/lead HTTP 0');

// Normalized child ages are at most three integers in 0..17. Keep the exact
// legacy sorted-JSON fallback for any other iterable, but avoid allocating and
// sorting normalized arrays once for the search and once per checked offer.
const previousTouristAgesKey='function touristAgesKey(){return null;}\nconst touristAgesFallback=ages=>JSON.stringify([...ages].sort());\n';
function agePredicateOwner(code=source){
 const work={sorts:0},ctx={Array,JSON,Number,Object,String,work,matchesMeal:()=>true};
 ctx.partyLabel=()=> '2 взрослых';ctx.shortAmount=n=>String(n);
 vm.createContext(ctx);
 const owner=section(code,'function touristAgesKey(','function hotelOffers(').replace('const touristAgesFallback=ages=>JSON.stringify([...ages].sort());','const touristAgesFallback=ages=>{work.sorts++;return JSON.stringify([...ages].sort());};');
 vm.runInContext(owner+'\nglobalThis.ageKey=ages=>touristAgesKey(ages)??touristAgesFallback(ages);globalThis.agePredicate=hotelOfferPredicate;',ctx);
 const baseSearch={origin:'Москва',country:'4',from:'2026-10-12',to:'2026-10-18',minNights:7,maxNights:7,adults:2,ages:[]};
 const filters={meals:[],min:0,max:null,operators:[],flight:[]};
 return {ctx,work,key:ages=>ctx.ageKey(ages),predicate:ages=>ctx.agePredicate({...baseSearch,ages},filters,baseSearch.from,baseSearch.to),run:(offers,ages)=>{work.sorts=0;const predicate=ctx.agePredicate({...baseSearch,ages},filters,baseSearch.from,baseSearch.to);const rows=offers.filter(predicate);return {rows,sorts:work.sorts};}};
}
const legacyAgeSource=source.replace(section(source,'function touristAgesKey(','function hotelOfferPredicate('),previousTouristAgesKey);
const ageOwner=agePredicateOwner(),legacyAgeOwner=agePredicateOwner(legacyAgeSource);
const ageOffer=ages=>({search:{origin:'Москва',country:'4'},adults:2,ages,day:'2026-10-14',nights:7,meal:'AI',total:100000,operator:'Operator',flight:'regular'});
const normalizedAges=[[]];
for(const first of [0,1,2,9,10,17])normalizedAges.push([first]);
for(const first of [0,1,2,9,10,17])for(const second of [0,1,2,9,10,17])normalizedAges.push([first,second]);
for(const first of [0,1,2,9,10,17])for(const second of [0,1,2,9,10,17])for(const third of [0,1,2,9,10,17])normalizedAges.push([first,second,third]);
for(const left of normalizedAges)for(const right of normalizedAges)assert.equal(ageOwner.key(left)===ageOwner.key(right),legacyAgeOwner.key(left)===legacyAgeOwner.key(right),'normalized age-key equivalence '+JSON.stringify(left)+' / '+JSON.stringify(right));
const fallbackAges=[[1.5],['1'],[0,1,2,3],[-1],[18],[NaN],[null],Array(1),new Uint8Array([0,17])];
for(const searchAges of [...normalizedAges.slice(0,30),...fallbackAges]){
 const offers=[...normalizedAges.slice(0,40),...fallbackAges].map(ageOffer),before=offers.map(offer=>Array.from(offer.ages));
 const expected=legacyAgeOwner.run(offers,searchAges).rows,actual=ageOwner.run(offers,searchAges).rows;
 assert.deepEqual(actual.map(offer=>offers.indexOf(offer)),expected.map(offer=>offers.indexOf(offer)),'age predicate reference parity '+JSON.stringify(Array.from(searchAges)));
 actual.forEach((offer,index)=>assert.strictEqual(offer,expected[index],'raw offer identity '+index));
 assert.deepEqual(offers.map(offer=>Array.from(offer.ages)),before,'age arrays remain unmodified');
}
const mutable=ageOffer([0,17]),currentPredicate=ageOwner.predicate([17,0]),legacyPredicate=legacyAgeOwner.predicate([17,0]);
assert.equal(currentPredicate(mutable),legacyPredicate(mutable));mutable.ages[1]=16;assert.equal(currentPredicate(mutable),legacyPredicate(mutable));mutable.ages.reverse();assert.equal(currentPredicate(mutable),legacyPredicate(mutable));mutable.ages.splice(0,2,17,0);assert.equal(currentPredicate(mutable),legacyPredicate(mutable));
const ageWork=Array.from({length:1000},()=>ageOffer([17,0]));
const oldAgeWork=legacyAgeOwner.run(ageWork,[0,17]),newAgeWork=ageOwner.run(ageWork,[0,17]);
assert.deepEqual(newAgeWork.rows,oldAgeWork.rows,'1000-offer normalized age membership retained');
assert.deepEqual([oldAgeWork.sorts,newAgeWork.sorts],[1001,0],'normalized age sorts removed');
console.log('PASS tourist age keys: '+normalizedAges.length+' normalized keys with pairwise legacy equivalence, '+fallbackAges.length+' fallback shapes and live mutation parity; age-array sorts '+oldAgeWork.sorts+' → '+newAgeWork.sorts+' for 1000 offers; raw offer/age identity retained');

// Price/rating result sorts snapshot the active key once per retained row.
// Compare the actual owner against its previous direct-comparator behavior so
// ties, unusual numeric values and raw row identity/order stay independently guarded.
const previousResultSort=`function sortResultItems(items){
 if(items.length<2)return items;
 if(state.sort==='price')return items.sort((a,b)=>a.offers[0].total-b.offers[0].total);
 if(state.sort==='rating')return items.sort((a,b)=>(ratingValue(b.hotel)??0)-(ratingValue(a.hotel)??0));
 const ranked=items.map(row=>({row,score:recommendedHotelScore(row.hotel),rank:recommendedHotelRank(row.hotel)}));
 ranked.sort((a,b)=>b.score-a.score||a.rank-b.rank||a.row.offers[0].total-b.row.offers[0].total);
 return ranked.map(item=>item.row);
}`;
function resultSortOwner(code=source){
 const work={total:0,rating:0},ctx={Array,Number,Object,state:{sort:'price'},work};
 const ratingLine=code.match(/^const ratingValue=[^\n]+/m)[0].replace('const ratingValue=','const actualRatingValue=');
 ctx.partyLabel=()=> '2 взрослых';ctx.shortAmount=n=>String(n);
 vm.createContext(ctx);vm.runInContext(ratingLine+'\nfunction ratingValue(h){work.rating++;return actualRatingValue(h)}\n'+section(code,'function sortResultItems(','function resultInventory(')+'\nglobalThis.sortOwner=sortResultItems;',ctx);
 return {ctx,work,run:(items,sort)=>{work.total=work.rating=0;ctx.state.sort=sort;const actual=ctx.sortOwner(items);return {actual,work:{...work}};}};
}
const resultSort=resultSortOwner(),previousSort=resultSortOwner(source.replace(section(source,'function sortResultItems(','function resultInventory('),previousResultSort+'\n'));
let resultSortSeed=20261002;
const resultSortRandom=()=>((resultSortSeed=resultSortSeed*48271%2147483647)/2147483647);
function resultSortRows(n,work,validRatings=false){
 const rows=Array.from({length:n},(_,index)=>{
  const value={total:Math.floor(resultSortRandom()*100000)+index%17,rating:(validRatings?[4.1,4.5,4.8,5,4.3]:[null,NaN,-1,0,4.5,5,6,Infinity])[index%(validRatings?5:8)]},offer={},hotel={id:index};
  Object.defineProperty(offer,'total',{get(){work.total++;return value.total;}});
  Object.defineProperty(hotel,'rating',{get(){return value.rating;}});
  const rating=Number.isFinite(value.rating)&&value.rating>0&&value.rating<=5?value.rating:null;
  return {hotel,offers:[offer],rating,value};
 });
 for(let index=rows.length-1;index>0;index--){const swap=Math.floor(resultSortRandom()*(index+1));[rows[index],rows[swap]]=[rows[swap],rows[index]];}return rows;
}
for(let round=0;round<100;round++)for(const length of [0,1,2,17,64])for(const sort of ['price','rating']){
 const rows=resultSortRows(length,resultSort.work),legacyRows=rows.slice();
 const expected=previousSort.run(legacyRows,sort).actual,actual=resultSort.run(rows,sort).actual;
 assert.strictEqual(actual,rows,round+':'+length+':'+sort+' preserves the input array owner');
 assert.strictEqual(expected,legacyRows,round+':'+length+':'+sort+' legacy comparison mutates its input array');
 actual.forEach((row,index)=>assert.strictEqual(row,expected[index],round+':'+length+':'+sort+' raw row identity/order'));
}
resultSortSeed=20261002;const priceLegacy=resultSortRows(1000,previousSort.work),oldPriceResult=previousSort.run(priceLegacy,'price'),oldPrice=oldPriceResult.work;
resultSortSeed=20261002;const priceRows=resultSortRows(1000,resultSort.work),newPriceResult=resultSort.run(priceRows,'price'),newPrice=newPriceResult.work;
assert.deepEqual(Array.from(newPriceResult.actual,row=>row.hotel.id),Array.from(oldPriceResult.actual,row=>row.hotel.id),'1000-row price order retained');
resultSortSeed=20261002;const ratingLegacy=resultSortRows(1000,previousSort.work,true),oldRatingResult=previousSort.run(ratingLegacy,'rating'),oldRating=oldRatingResult.work;
resultSortSeed=20261002;const ratingRows=resultSortRows(1000,resultSort.work,true),newRatingResult=resultSort.run(ratingRows,'rating'),newRating=newRatingResult.work;
assert.deepEqual(Array.from(newRatingResult.actual,row=>row.hotel.id),Array.from(oldRatingResult.actual,row=>row.hotel.id),'1000-row rating order retained');
assert.deepEqual([oldPrice.total,newPrice.total],[17292,1000],'price total reads are one per retained row');
assert.deepEqual([oldRating.rating,newRating.rating],[11656,0],'rating sort reuses the inventory rating key');
assert.equal(newPrice.rating,0);assert.equal(newRating.total,0);
console.log('PASS result price/rating sort keys: 1000 randomized/tie/sparse-number reference sorts; price total reads '+oldPrice.total+' → '+newPrice.total+', rating-sort ratingValue calls '+oldRating.rating+' → '+newRating.rating+'; raw row/array identity and zero/one semantics retained');
{
 const exact=resultSortOwner(),previous=resultSortOwner(source.replace(section(source,'function sortResultItems(','function resultInventory('),previousResultSort+'\n'));
 for(const {ctx} of [exact,previous]){
  ctx.recommendedHotelScore=hotel=>hotel.score;
  ctx.recommendedHotelRank=hotel=>hotel.rank;
 }
 const dense=(work,n)=>Array.from({length:n},(_,id)=>{
  const hotel={id,score:4.5,rank:Number.MAX_SAFE_INTEGER},value={total:100000+(id*67)%101};
  return {hotel,value,offers:[{get total(){work.total++;return value.total;}}]};
 });
 const same=owner=>dense(owner.work,150);
 const before=same(previous),after=same(exact);
 const ids=value=>Array.from(value.actual,row=>row.hotel.id);
 const old=previous.run(before,'recommended'),current=exact.run(after,'recommended');
 assert.deepEqual(ids(current),ids(old),'tie price, stable order and duplicate-price semantics');
 assert.equal(current.work.total,150,'read each tied representative price once per render');
 assert(old.work.total>current.work.total);
 after[149].value.total=97000;before[149].value.total=97000;
 const updated=ids(exact.run(after,'recommended'));
 assert.equal(updated[0],149,'a later quote is visible on the next ranking call');
 assert.deepEqual(updated,ids(previous.run(before,'recommended')));
 const unique=after.slice(0,30);unique.forEach(({hotel},i)=>hotel.rank=i);
 assert.equal(exact.run(unique,'recommended').work.total,0,'distinct ranks do not require reading prices');
}

// Hotel/tour comparison and its comparison-only render-work oracle are retired.
// Favorite, result, calendar and offer-list inventories remain characterized.
// Final facets consume normalized offers after duplicate hotel IDs overwrite.
// Keep the pre-pass owner as a reference; source DTO getters must finish before
// the final inventory begins. No transport or application bootstrap runs here.
const previousMergeOwner=`function mergeSearchResults(event){
 const incoming=new Map(event.hotels.map(h=>[h.id,{...h,offers:h.offers.map(o=>({...o,sourceMeal:o.sourceMeal??o.meal,meal:String(o.meal||'Питание уточняется')}))}]));
 hotels=hotels.filter(h=>state.favorites.includes(h.id)).map(h=>({...h,offers:[]}));
 hotels=[...new Map([...hotels,...incoming.values()].map(h=>[h.id,h])).values()];
 operators.splice(0,operators.length,...new Set(hotels.flatMap(h=>h.offers.map(o=>o.operator))));
 hotels.forEach(h=>h.offers.forEach(o=>{if(!data.live)mealNames[o.meal]=o.meal;else if(Number.isSafeInteger(o.mealPlanId)&&o.mealPlanId>0&&o.mealFacet){const previous=mealNames[o.mealFacet];if(previous===undefined||previous===o.mealPlanId)mealNames[o.mealFacet]=o.mealPlanId;}}));
 refreshOpenOfferList();refreshOpenHotelRooms();
}`;
const currentMergeOwner=section(source,'function mergeSearchResults(event){','function commitSearchDraft(');
function mergeFixture(sparse=false,mutating=false){
 const trace=[],offer=(key,operator,meal,id,facet)=>({key,operator,meal,mealPlanId:id,mealFacet:facet,total:100000});
 const offers=[offer('first','First','AI',1,'Всё включено'),offer('second','Second','BB',2,'Завтрак'),offer('conflict','First','UAI',3,'Всё включено'),offer('empty',undefined,'',0,''),offer('invalid',null,'RO',NaN,'Без питания')];
 if(sparse){delete offers[1];const inherited=Object.create(Array.prototype);inherited[1]=offer('inherited','Inherited','BB',2,'Завтрак');Object.setPrototypeOf(offers,inherited);offers.length=8;}
 if(mutating){
  Object.defineProperty(offers[0],'operator',{enumerable:true,get(){trace.push('source operator first');offers[2].meal='changed while normalizing';delete offers[3];offers[6]=offer('filled','Filled','RO',4,'Без питания');offers.push(offer('appended','Appended','AI',1,'Всё включено'));return 'First';}});
  Object.defineProperty(offers[2],'meal',{enumerable:true,configurable:true,get(){trace.push('source meal conflict');return 'changed while normalizing';},set(){}});
 }
 return {trace,initial:[{id:9,name:'removed',offers:[offer('old','Old','Old',99,'Старое')]},{id:2,name:'favorite',offers:[offer('saved','Saved','Saved',99,'Старое')]},{id:7,name:'retired comparison placeholder',offers:[]}],event:{hotels:[{id:3,name:'superseded',offers:[offer('discarded','Discarded','Discarded',9,'Discarded')]},{id:2,name:'incoming favorite',offers:[]},{id:3,name:'final',offers}]} };
}
function observeMerge(code,{live=false,sparse=false,mutating=false,count=0}={}){
 const fixture=mergeFixture(sparse,mutating),calls=[],work={elementReads:0,intermediate:0};
 if(count)fixture.event.hotels=[{id:3,offers:Array.from({length:count},(_,i)=>({key:'o'+i,operator:'Operator '+i%3,meal:i%2?'AI':'BB',mealPlanId:i%2?1:2,mealFacet:i%2?'Всё включено':'Завтрак'}))}];
 const ctx={hotels:fixture.initial,state:{favorites:[2]},data:{live},operators:['old'],mealNames:{'Из каталога':77},work,
  refreshOpenOfferList:()=>calls.push('offers'),refreshOpenHotelRooms:()=>calls.push('rooms')};
 const operatorsRef=ctx.operators,mealsRef=ctx.mealNames;ctx.partyLabel=()=> '2 взрослых';ctx.shortAmount=n=>String(n);
 vm.createContext(ctx);
 vm.runInContext(`let mapCount=0;const NativeMap=Map;Map=class extends NativeMap{constructor(entries){super();this.search3MapIndex=++mapCount;if(entries)for(const entry of entries)this.set(entry[0],entry[1]);}set(key,hotel){if(this.search3MapIndex===2&&hotel?.offers)hotel.offers=new Proxy(hotel.offers,{get(target,key,receiver){if(typeof key==='string'&&/^[0-9]+$/.test(key))work.elementReads++;return Reflect.get(target,key,receiver);}});return super.set(key,hotel);}};
 const nativeFlatMap=Array.prototype.flatMap;Array.prototype.flatMap=function(...args){const result=nativeFlatMap.apply(this,args);work.intermediate+=result.length;return result;};`,ctx);
 vm.runInContext(code,ctx);ctx.mergeSearchResults(fixture.event);
 const measured={...work};assert.strictEqual(ctx.operators,operatorsRef);assert.strictEqual(ctx.mealNames,mealsRef);
 assert.deepEqual(calls,['offers','rooms'],'open views refresh after the completed final facets');
 const snapshot=copy({hotels:ctx.hotels,operators:ctx.operators,meals:ctx.mealNames,trace:fixture.trace,calls});
 const final=ctx.hotels.find(h=>h.id===3);
 final?.offers.forEach(o=>assert(!fixture.event.hotels.some(h=>h.offers.includes(o)),'normalization retains its cloned offer ownership'));
 return {snapshot,measured};
}
for(const live of [false,true])for(const sparse of [false,true])for(const mutating of [false,true]){
 const options={live,sparse,mutating},actual=observeMerge(currentMergeOwner,options),previous=observeMerge(previousMergeOwner,options);
 assert.deepEqual(actual.snapshot,previous.snapshot,JSON.stringify(options)+' normalized final values/order/source getter reads');
 assert.deepEqual(actual.snapshot.hotels.map(h=>h.id),[2,3],'favorite placeholder and duplicate hotel position retained; comparison-only placeholder is discarded');
 assert(!actual.snapshot.operators.includes('Discarded')&&!actual.snapshot.operators.includes('Old')&&!actual.snapshot.operators.includes('Saved'),'only final offers supply operator facets');
 assert(!Object.hasOwn(actual.snapshot.meals,'Discarded'),'superseded duplicate hotel never supplies meal facets');
 if(live){assert.equal(actual.snapshot.meals['Всё включено'],1,'first accepted meal identity survives a conflicting ID');assert.equal(actual.snapshot.meals['Из каталога'],77);}
}
for(const live of [false,true]){
 const options={live,count:1000},actual=observeMerge(currentMergeOwner,options),previous=observeMerge(previousMergeOwner,options);
 assert.deepEqual(actual.snapshot,previous.snapshot,'1000 normalized offers retain complete final output');
 assert.deepEqual([previous.measured.elementReads,actual.measured.elementReads],[2000,1000],'one final offer read per element');
 assert.deepEqual([previous.measured.intermediate,actual.measured.intermediate],[1000,0],'flatMap offer intermediate removed');
}
for(const mutation of [
 currentMergeOwner.replace('resultOperators.add(o.operator);',''),
 currentMergeOwner.replace('previous===undefined||previous===o.mealPlanId','true'),
 currentMergeOwner.replace('incoming.forEach(h=>merged.set(h.id,h));','event.hotels.forEach(h=>merged.set(h.id,h));')
])assert.throws(()=>assert.deepEqual(observeMerge(mutation,{live:true}).snapshot,observeMerge(previousMergeOwner,{live:true}).snapshot),'reference guard rejects changed operators, conflicting meals or raw duplicate input');
console.log('PASS final merge inventory: normalized duplicate/saved/sparse/inherited/getter-mutation parity; 1000 offers read 2000→1000, flatMap intermediate 1000→0 in preview/live; no supplier/lead HTTP');
require('./search3-visual-rating-render-inventory.cjs');

// Run the approved whole form and exact-offer return against actual runtime scripts.
require('./search3-visual-approved-interface.cjs');
