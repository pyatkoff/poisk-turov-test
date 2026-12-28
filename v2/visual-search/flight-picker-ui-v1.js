'use strict';
// Cold picker presentation. The eager summary owns shared route/allowance facts.
(() => {
 const {departureMinute,allowanceLabel,pairAllowance,pairRoutes}=window.AnyTourFlightDisplayV1;
function departurePeriod(segments) {
    const minutes = departureMinute(segments);
    return minutes === null ? 'unknown' : minutes < 360 ? 'night' : minutes < 720 ? 'morning' : minutes < 1080 ? 'day' : 'evening';
  }
// Share the picker decision with the tour footer and contact recap. Index by
// this exact variant inventory, independently of another search or price check.
const hiddenDifferences = new WeakMap();
function priceDifferenceAvailable(o, pair) {
    const hidden = hiddenDifferences.get(o.variants);
    return hidden ? !hidden.has(pair) : o.variants?.length === 1;
  }
function priceDifference(total, selected, money, tourPrice) {
    if (tourPrice > 0) {
      if (!(total > 0)) return '';
      const delta = total - tourPrice;
      return delta === 0 ? 'Без доплаты' : (delta > 0 ? '+' : '−') + money(Math.abs(delta)) + ' к туру';
    }
    if (!(total > 0)) return 'Выбор после уточнения цены';
    // A selected pair is not a base tour price and cannot establish a surcharge.
    return selected ? 'Выбрано' : '';
  }
function comparisonBaggage(pair) {
    const {allowanceValue, directionAllowance} = window.AnyTourFlightPickerV18;
    if ([pair.forward, pair.backward].some(legs =>
      new Set((legs || []).map(leg => allowanceValue(leg, 'baggage'))).size > 1)) return 'Разный багаж по участкам';
    const outbound = directionAllowance(pair.forward, 'baggage');
    const inbound = directionAllowance(pair.backward, 'baggage');
    if (outbound !== inbound) return `Багаж туда — ${outbound}, обратно — ${inbound}`;
    return outbound === 'без багажа' ? 'Без багажа' : 'Багаж ' + outbound;
  }
function flightNumbers(pair) {
    const number = leg => {
      if (!['string','number'].includes(typeof leg.number)) return '';
      const code = String(leg.number).trim().replace(/\s+/g,' ').toUpperCase();
      if (!/^[A-ZА-ЯЁ0-9][A-ZА-ЯЁ0-9 -]{0,23}$/.test(code) || !/[1-9]/.test(code)) return '';
      return /000$/.test(code) && leg.departure?.time === '00:00' && leg.arrival?.time === '00:00' ? '' : code;
    };
    const direction = legs => {
      const codes = (legs || []).map(number);
      return codes.every(Boolean) ? codes.join(' + ') : '';
    };
    const out = direction(pair.forward), back = direction(pair.backward);
    if (!out || !back) return '';
    return out + ' / ' + back;
  }
function timeFilters() {
    return `<details class="flight-time-filters"><summary>Время вылета и сортировка <span data-flight-time-count></span></summary><div class="flight-time-fields">${[['forward','Туда'],['backward','Обратно']].map(([direction,label])=>`<label>${label}<select data-flight-time="${direction}"><option value="">Любое время</option><option value="night">Ночью · 00:00–05:59</option><option value="morning">Утром · 06:00–11:59</option><option value="day">Днём · 12:00–17:59</option><option value="evening">Вечером · 18:00–23:59</option><option value="unknown">Время уточняется</option></select></label>`).join('')}</div><label class="flight-sort-label">Порядок<select data-flight-sort><option value="price">Сначала дешевле</option><option value="original">Исходный порядок</option></select></label><p>Время местное. Для перелёта с пересадкой учитывается вылет первого рейса.</p></details>`;
  }
function render(o, selected, helpers) {
    const {esc, money, price, legHTML, fuelText} = helpers;
    const amount = helpers.amount || Number;
    // Once a pair is applied, total includes that flight's price adjustment.
    const initialTotal = o.flightChoiceId == null ? o.total : null;
    const tourPrice = [o.tour?.price, o.quoteListingTotal, initialTotal].map(amount).find(value => Number.isFinite(value) && value > 0) || 0;
    // Group only the facts visible before opening details. Reuse the route markup
    // and the original price call, retaining each supplier index and price.
    const groups = new Map(), faresByFlight = new Map();
    const {allowanceValue} = window.AnyTourFlightPickerV18;
    const choices = o.variants.map(v => {
      const total = price(o.tour, v), routes = pairRoutes(v, helpers);
      const baggage = comparisonBaggage(v), carryOn = allowanceLabel(pairAllowance(v, 'carryOn'), 'carryOn');
      const key = JSON.stringify([routes,baggage,carryOn]);
      if (!groups.has(key)) groups.set(key, new Map());
      const group = groups.get(key), numbers = total > 0 ? flightNumbers(v) : '';
      const numberKey = numbers.replace(/ /g,'');
      if (total > 0) {
        if (!group.has(numberKey)) group.set(numberKey, new Set());
        group.get(numberKey).add(total);
      }
      // A missing allowance must not be interpreted as a different fare.
      // Compare the same physical pair even when the displayed bag labels differ.
      let fares;
      if (numbers) {
        const flightKey = JSON.stringify([routes,numberKey]);
        if (!faresByFlight.has(flightKey)) faresByFlight.set(flightKey,{total,varies:false,partial:false});
        fares = faresByFlight.get(flightKey);
        fares.varies ||= fares.total !== total;
        fares.partial ||= [v.forward,v.backward].some(legs => legs.some(leg =>
          allowanceValue(leg,'baggage') === 'уточняется' || allowanceValue(leg,'carryOn') === 'уточняется'));
      }
      return {v,total,routes,baggage,carryOn,group,numbers,numberKey,fares};
    });
    // A total is still actionable when the operator has not explained why two
    // indistinguishable fares differ. Never infer a surcharge from that alone.
    // When the base fare only has a placeholder in both directions there
    // is no known itinerary to compare with the more expensive flights.
    const unspecified = v => v.forward?.length && v.backward?.length &&
      departureMinute(v.forward) === null && departureMinute(v.backward) === null;
    const base = tourPrice > 0 ? choices.filter(row => row.total === tourPrice) : [];
    const unknownBase = base.length > 0 && base.every(({v,numbers}) => !numbers && unspecified(v));
    const hidden = new WeakSet();
    for (const {v,total,group,numbers,numberKey,fares} of choices) {
      const unclearFare = group.get(numberKey)?.size > 1 || (fares?.varies && fares.partial);
      if (total > 0 && (unknownBase || !numbers || unclearFare || helpers.tourvisorFlightUncertain?.(o,v))) hidden.add(v);
    }
    hiddenDifferences.set(o.variants, hidden);
    const single = choices.length === 1;
    return `<details class="flight-filter-panel"${single?' hidden':''}><summary>Фильтры и сортировка <span data-flight-filter-count></span></summary><div class="flight-filter-panel-body"><div class="flight-search-row"><label><span class="sr-only">Найти авиакомпанию, рейс или аэропорт</span><input type="search" data-flight-query placeholder="Авиакомпания, рейс или аэропорт" autocomplete="off"></label></div><div class="flight-picker-tools"><div class="flight-quick-filters"><label><input type="checkbox" data-flight-filter="direct"> Без пересадок</label><label><input type="checkbox" data-flight-filter="baggage"> С багажом</label></div></div>${timeFilters()}<button type="button" class="primary flight-filter-apply" data-flight-show-results>Показать варианты</button></div></details><div class="flight-result-summary"${single?' hidden':''}><p class="flight-filter-state" aria-live="polite"></p><button type="button" class="text-button" data-flight-selected>К выбранному</button></div><fieldset class="flight-options flight-options-compact" data-tour-price="${esc(tourPrice)}"><legend class="sr-only">Пары рейсов туда и обратно. Цена всего тура за всех туристов.</legend>${choices.map(({v,total,routes,baggage,carryOn,group,numbers,numberKey}, i) => {
      const bags = [...(v.forward || []), ...(v.backward || [])].map(f => f.baggage);
      const departure = departureMinute(v.forward) === null ? 'Вылет уточняется' : 'Вылет ' + v.forward[0].departure.time;
      const compare = priceDifferenceAvailable(o,v);
      const difference = compare ? priceDifference(total, String(i) === String(selected), money, tourPrice) : '';
      const bag = allowanceLabel(pairAllowance(v, 'baggage'), 'baggage');
      const sameNumbers = group.get(numberKey)?.size > 1;
      const similar = total > 0 && (group.size > 1 || sameNumbers);
      const codes = numbers && (group.size > 1 || unknownBase) ? `<span><span class="sr-only">Рейсы туда и обратно: </span>${esc(numbers)}</span>` : '';
      const comparison = similar
        ? codes + (!codes || sameNumbers ? '<span>Условия тарифа уточняются</span>' : '')
        : (codes || (single || unspecified(v) ? '' : `<span>${esc(departure)}</span>`)) + `<span>${esc(baggage)}</span>`;
      return `<article class="flight-option flight-option-compact" data-flight-index="${i}" data-flight-forward-time="${departurePeriod(v.forward)}" data-flight-backward-time="${departurePeriod(v.backward)}" data-flight-search="${esc([...(v.forward||[]),...(v.backward||[])].map(f=>[helpers.text(f.company),f.number,helpers.text(f.departure?.port),helpers.text(f.arrival?.port)].filter(Boolean).join(' ')).join(' '))}" data-flight-price="${total || ''}" data-flight-direct="${v.forward?.length === 1 && v.backward?.length === 1}" data-flight-baggage="${!!v.forward?.length && !!v.backward?.length && bags.every(n => Number(n) > 0)}"><label class="flight-choice-row"><input type="radio" name="flight-pair" value="${i}" ${String(i) === String(selected) ? 'checked' : ''}><span class="sr-only">Вариант ${i + 1}.</span>${routes}<div class="flight-price"><strong>${total ? money(total) : 'Цена уточняется'}</strong><small>весь тур за всех</small></div><div class="flight-comparison"><span data-flight-difference${compare?'':'="unknown"'}>${esc(difference)}</span>${comparison}</div></label><details><summary aria-label="Подробнее о варианте ${i + 1}: ${esc(bag)}. ${esc(carryOn)}"><span class="flight-allowances">${similar?`<span>${esc(baggage)}</span>`:''}<span>${esc(carryOn)}</span></span><span class="flight-details-label">Подробнее</span></summary><div class="flight-expanded">${legHTML(v.forward, 'Туда') + legHTML(v.backward, 'Обратно')}<p>Топливный сбор: ${fuelText({...o, flightChoiceId: String(i), total, pricePending: !total})}</p></div></details></article>`;
    }).join('')}</fieldset><button type="button" class="secondary flight-load-more" data-flight-load-more hidden></button>`;
  }
function bind(container, money = value => value.toLocaleString('ru-RU') + ' ₽', restored = null, changed = null) {
    const list=container.querySelector('.flight-options'),rows=[...list.querySelectorAll('.flight-option')];
    container.querySelector('.flight-filter-panel').open=false;
    const status=container.querySelector('.flight-filter-state'),query=container.querySelector('[data-flight-query]'),selectedButton=container.querySelector('[data-flight-selected]'),loadMore=container.querySelector('[data-flight-load-more]');
    const pageSize=matchMedia('(max-width:760px)').matches?4:6;let visibleLimit=Number.isSafeInteger(restored?.limit)?Math.max(pageSize,Math.min(rows.length,restored.limit)):pageSize;
    // A previous multi-option filter must never hide the sole pair.
    if(restored && rows.length !== 1){
      query.value=typeof restored.query==='string'?restored.query.slice(0,1024):'';
      for(const name of ['direct','baggage'])container.querySelector('[data-flight-filter="'+name+'"]').checked=restored[name]===true;
      for(const name of ['forward','backward']){const control=container.querySelector('[data-flight-time="'+name+'"]');control.value=[...control.options].some(option=>option.value===restored[name])?restored[name]:'';}
      container.querySelector('[data-flight-sort]').value=restored.sort==='original'?'original':'price';
      container.querySelector('.flight-filter-panel').open=restored.panel===true;
      container.querySelector('.flight-time-filters').open=restored.timePanel===true;
    }
    if(restored)for(const row of rows)row.querySelector('details').open=Array.isArray(restored.expanded)&&restored.expanded.includes(Number(row.dataset.flightIndex));
    const normalize=value=>String(value).toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s+/g,' ').trim();
    const resetFilters=()=>{container.querySelectorAll('[data-flight-filter]').forEach(x=>x.checked=false);container.querySelectorAll('[data-flight-time]').forEach(x=>x.value='');query.value='';};
    const orderKeys=rows.map(row=>({row}));let ordered=[],lastSort;
    function orderRows(sort){
      let changed=sort!==lastSort;
      for(const key of orderKeys){
        const index=key.row.dataset.flightIndex,price=sort==='price'?key.row.dataset.flightPrice:null;
        if(index!==key.index||price!==key.price){key.index=index;key.price=price;changed=true;}
      }
      if(changed){
        // Start from the bind inventory to retain stable ties after a key change.
        ordered=[...orderKeys].sort((a,b)=>sort==='price'?((Number(a.price)||Infinity)-(Number(b.price)||Infinity))||Number(a.index)-Number(b.index):Number(a.index)-Number(b.index)).map(key=>key.row);lastSort=sort;
      }
      return ordered;
    }
    function update(resetLimit=false){
      if(resetLimit)visibleLimit=pageSize;
      const direct=container.querySelector('[data-flight-filter="direct"]').checked,baggage=container.querySelector('[data-flight-filter="baggage"]').checked;
      const sort=container.querySelector('[data-flight-sort]').value,terms=normalize(query.value).split(' ').filter(Boolean);
      const forward=container.querySelector('[data-flight-time=forward]').value,backward=container.querySelector('[data-flight-time=backward]').value;
      const timeCount=Number(!!forward)+Number(!!backward);container.querySelector('[data-flight-time-count]').textContent=timeCount?'· '+timeCount+(timeCount===1?' условие':' условия'):'';
      const filterCount=Number(direct)+Number(baggage)+Number(!!terms.length)+timeCount;
      const filterBadge=container.querySelector('[data-flight-filter-count]');filterBadge.textContent=filterCount?'· '+filterCount:'';filterBadge.setAttribute('aria-label',filterCount?'Активных фильтров: '+filterCount:'');
      const ordered=orderRows(sort);
      const matching=[];let hiddenSelection=false,selectedBeyondLimit=false;
      for(const row of ordered){const search=terms.length?normalize(row.dataset.flightSearch):'';const match=terms.every(term=>search.includes(term))&&(!direct||row.dataset.flightDirect==='true')&&(!baggage||row.dataset.flightBaggage==='true')&&(!forward||row.dataset.flightForwardTime===forward)&&(!backward||row.dataset.flightBackwardTime===backward);row.dataset.flightMatch=String(match);if(match)matching.push(row);else if(row.querySelector('input:checked'))hiddenSelection=true;}
      // Inspect actual child nodes, including text and unowned nodes, before reuse.
      const nodes=list.childNodes,offset=nodes.length-ordered.length;
      if(ordered.some((row,index)=>nodes[offset+index]!==row))ordered.forEach(row=>list.append(row));
      matching.forEach((row,index)=>{row.hidden=index>=visibleLimit;if(row.hidden&&row.querySelector('input:checked'))selectedBeyondLimit=true;});
      ordered.filter(row=>row.dataset.flightMatch!=='true').forEach(row=>row.hidden=true);
      const shown=Math.min(visibleLimit,matching.length),remaining=Math.max(0,matching.length-shown);
      container.querySelector('[data-flight-show-results]').textContent='Показать варианты · '+matching.length;
      status.replaceChildren(document.createTextNode(matching.length?`Показано ${shown} из ${matching.length}`:'Нет вариантов с такими условиями'));
      if(hiddenSelection)status.append(document.createTextNode(' · Выбранный перелёт скрыт фильтрами.'));
      else if(selectedBeyondLimit)status.append(document.createTextNode(' · Выбранный перелёт ниже в списке.'));
      loadMore.hidden=!remaining;loadMore.textContent=remaining?`Показать ещё ${Math.min(pageSize,remaining)}${remaining>pageSize?' · останется '+(remaining-pageSize):''}`:'';
      const selectedRow=list.querySelector('input:checked')?.closest('.flight-option');
      const tourPrice=Number(list.dataset?.tourPrice);
      rows.forEach(row=>{
        const label=row.querySelector('[data-flight-difference]');
        if(label.dataset?.flightDifference!=='unknown')label.textContent=priceDifference(Number(row.dataset.flightPrice),row===selectedRow,money,tourPrice);
      });
      const firstVisible=matching.find(row=>!row.hidden);
      selectedButton.hidden=!selectedRow||(!hiddenSelection&&!selectedBeyondLimit&&selectedRow===firstVisible);
      selectedButton.textContent=hiddenSelection?'Сбросить фильтры и показать выбранный':'К выбранному';
      if(selectedBeyondLimit)selectedButton.textContent='Показать выбранный';
      if(direct||baggage||terms.length||timeCount){const reset=document.createElement('button');reset.type='button';reset.className='text-button';reset.textContent='Сбросить';reset.onclick=()=>{const focused=document.activeElement===reset;resetFilters();update(true);if(focused)container.querySelector('.flight-filter-panel>summary').focus({preventScroll:true});};status.append(reset);}
      if(changed)queueMicrotask(changed);
    }
    query.addEventListener('input',()=>update(true));
    container.querySelector('[data-flight-show-results]').addEventListener('click',()=>{const panel=container.querySelector('.flight-filter-panel');panel.open=false;panel.querySelector('summary').focus({preventScroll:true});container.scrollTop=0;});
    loadMore.addEventListener('click',()=>{visibleLimit+=pageSize;update();const firstNew=[...list.querySelectorAll('.flight-option:not([hidden])')][visibleLimit-pageSize];firstNew?.querySelector('input')?.focus({preventScroll:true});firstNew?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'nearest'});});
    selectedButton.addEventListener('click',()=>{const chosen=list.querySelector('input:checked');if(!chosen)return;const row=chosen.closest('.flight-option');if(row.dataset.flightMatch!=='true'){resetFilters();visibleLimit=pageSize;update();}if(row.hidden){const position=[...list.querySelectorAll('.flight-option[data-flight-match="true"]')].indexOf(row);visibleLimit=Math.max(visibleLimit,position+1);update();}chosen.focus({preventScroll:true});row.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'nearest'});});
    container.addEventListener('change',event=>{
      const focused=event.target;
      if(focused.name!=='flight-pair')return;
      update();focused.focus({preventScroll:true});
      // Changing the total can resize the sticky footer. Keep the chosen
      // itinerary above it without scrolling the page or an inline picker.
      if(container.id==='tour-flight-options')window.requestAnimationFrame?.(()=>{
        const body=container.closest('#modal-body'),row=focused.closest('.flight-choice-row');
        if(!body||!row||!focused.isConnected||!focused.checked)return;
        const bounds=body.getBoundingClientRect(),box=row.getBoundingClientRect();
        const bottom=Math.min(bounds.bottom,body.closest('dialog')?.querySelector('#modal-footer')?.getBoundingClientRect().top??bounds.bottom);
        if(box.height>bottom-bounds.top)return;
        if(box.bottom>bottom)body.scrollTop+=box.bottom-bottom+4;
        else if(box.top<bounds.top)body.scrollTop-=bounds.top-box.top+4;
      });
    });
    container.querySelectorAll('[data-flight-filter],[data-flight-sort],[data-flight-time]').forEach(control=>control.addEventListener('change',()=>update(true)));
    if(changed)container.addEventListener('toggle',changed,true);update();
    return Object.freeze({snapshot:()=>({query:query.value,direct:container.querySelector('[data-flight-filter="direct"]').checked,baggage:container.querySelector('[data-flight-filter="baggage"]').checked,forward:container.querySelector('[data-flight-time="forward"]').value,backward:container.querySelector('[data-flight-time="backward"]').value,sort:container.querySelector('[data-flight-sort]').value,panel:container.querySelector('.flight-filter-panel').open,timePanel:container.querySelector('.flight-time-filters').open,limit:visibleLimit,expanded:rows.filter(row=>row.querySelector('details').open).map(row=>Number(row.dataset.flightIndex))})});
  }
 window.AnyTourFlightPickerUIV1=Object.freeze({render,bind,priceDifferenceAvailable});
})();
