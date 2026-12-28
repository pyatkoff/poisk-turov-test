'use strict';
// Pure, data-agnostic UI renderer. Variant indices always remain supplier indices.
(() => {
  const hasPlaceholder = segments => (segments || []).some(f => /000$/.test(String(f.number || '').replace(/\s/g, '')) && f.departure?.time === '00:00' && f.arrival?.time === '00:00');
  function allowanceValue(f, field) {
    const raw = f[field];
    if (raw == null || String(raw).trim() === '' || hasPlaceholder([f]) && Number(raw) === 0) return 'уточняется';
    if (field === 'carryOn') return String(raw) === '0' ? 'без ручной клади' : String(raw);
    const n = Number(raw);return !Number.isFinite(n) || n < 0 ? 'уточняется' : n === 0 ? 'без багажа' : n + ' кг';
  }
  function directionAllowance(segments, field) {
    const values = (segments || []).map(f => allowanceValue(f, field));
    return !values.length ? 'уточняется' : new Set(values).size === 1 ? values[0] : values.map((value, i) => `${i + 1}-й рейс — ${value}`).join('; ');
  }
  function pairAllowance(pair, field) {
    const forward = directionAllowance(pair.forward, field), backward = directionAllowance(pair.backward, field);
    return forward === backward ? forward : `туда: ${forward} · обратно: ${backward}`;
  }
  const carriersFor = (segments, helpers) => [...new Set((segments || []).map(f => helpers.text(f.company)).filter(Boolean))].join(' / ');
  function departureMinute(segments) {
    const time = segments?.[0]?.departure?.time;
    if (hasPlaceholder(segments) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time || '')) return null;
    const [hours, minutes] = time.split(':').map(Number);return hours * 60 + minutes;
  }

  function selectionSummary(o, id) {
    const pair = id == null ? null : o.variants?.[Number(id)];if (!pair) return 'Перелёт пока не выбран';
    const time = segments => departureMinute(segments) === null ? 'время уточняется' : segments[0].departure.time;
    return `Вылет туда ${time(pair.forward)} · обратно ${time(pair.backward)}`;
  }

  // Suppliers use both ISO and local dates. Only compress real calendar
  // dates, and keep the full year in the markup used to compare routes.
  function calendarDay(value) {
    const iso = String(value || '').replace(/^(\d{2})\.(\d{2})\.(\d{4})$/, '$3-$2-$1').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    const date = new Date(iso + 'T12:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso) ? iso : '';
  }
  function nextDayArrival(segment) {
    const from = calendarDay(segment.departure?.date), to = calendarDay(segment.arrival?.date);
    return !!from && !!to && Date.parse(to) - Date.parse(from) === 86400000;
  }
  function routeDates(start, end, esc) {
    const from = calendarDay(start), to = calendarDay(end);
    const sameMonth = from && to && from.slice(0,7) === to.slice(0,7);
    const crossYear = from && to && from.slice(0,4) !== to.slice(0,4);
    const stamp = (iso, raw, dayOnly=false) => {
      if (!iso) return esc(raw || 'Дата уточняется');
      const date = new Date(iso + 'T12:00:00Z');
      const label = dayOnly ? date.getUTCDate() : date.toLocaleDateString('ru-RU', {day:'numeric',month:'short',timeZone:'UTC'}).replace('.', '');
      return `<time datetime="${iso}">${label}${crossYear ? ' ' + iso.slice(0,4) : ''}</time>`;
    };
    if (!end || start === end || (from && from === to)) return stamp(from,start);
    return stamp(from,start,sameMonth) + ' → ' + stamp(to,end);
  }
  function allowanceLabel(value, field) {
    if (value === 'без багажа') return 'Без багажа';
    if (value === 'без ручной клади') return 'Без ручной клади';
    return (field === 'baggage' ? 'Багаж: ' : 'Ручная кладь: ') + value;
  }
  function route(segments, label, helpers, showCarrier, sharedTimeNotice) {
    const {esc, text} = helpers;
    if (!segments?.length) return `<div class="flight-compact-leg"><span>${label}</span><strong>Расписание уточняется</strong></div>`;
    const first = segments[0], last = segments.at(-1), d = first.departure || {}, a = last.arrival || {};
    const placeholder = hasPlaceholder(segments);
    const stops = segments.length === 1 ? 'Без пересадок' : `${segments.length - 1} ${segments.length === 2 ? 'пересадка' : 'пересадки'}`;
    const connections = segments.slice(0,-1).map((segment, i) => {const arrival = text(segment.arrival?.port), departure = text(segments[i + 1].departure?.port);return arrival && departure && arrival === departure ? arrival : [arrival || 'Аэропорт прилёта уточняется', departure || 'Аэропорт вылета уточняется'].join(' / ');});
    const arrival = /^(?:[01]\d|2[0-3]):[0-5]\d ?\+1$/.test(a.time) && nextDayArrival(last)
      ? `<span class="flight-arrival-next">${esc(a.time.slice(0,5))}<sup title="Прилёт на следующий день"> +1</sup></span>`
      : esc(a.time || '—');
    const times = placeholder ? 'Время уточняется' : esc(d.time || '—') + ' → ' + arrival;
    return `<div class="flight-compact-leg"><div class="flight-leg-meta"><span class="flight-direction">${label}</span><span class="flight-route-date">${routeDates(d.date,a.date,esc)}</span><span class="flight-route-stops">${esc(stops)}</span></div>${sharedTimeNotice?'':`<strong>${times}</strong>`}<small class="flight-route-airports">${esc(text(d.port) || 'Аэропорт уточняется')} → ${esc(text(a.port) || 'Аэропорт уточняется')}</small>${connections.length?`<small class="flight-route-connection">${connections.length===1?'Пересадка':'Пересадки'}: ${esc(connections.join('; '))}</small>`:''}${showCarrier?`<small class="flight-route-carrier">${esc(carriersFor(segments, helpers) || 'Авиакомпания уточняется')}</small>`:''}</div>`;
  }
  // The picker and the selected summary share exactly the same route markup.
  function pairRoutes(pair, helpers) {
    const {esc} = helpers;
    const forwardCarriers=carriersFor(pair.forward,helpers),backwardCarriers=carriersFor(pair.backward,helpers);
    const sharedCarrier=forwardCarriers&&forwardCarriers===backwardCarriers;
    const unknownBoth=hasPlaceholder(pair.forward)&&hasPlaceholder(pair.backward);
    const notice=unknownBoth?'<strong class="flight-time-unknown">Время вылета туда и обратно уточняется</strong>':'';
    return `<div class="flight-compact-routes">${notice}${route(pair.forward,'Туда',helpers,!sharedCarrier,unknownBoth)}${route(pair.backward,'Обратно',helpers,!sharedCarrier,unknownBoth)}${sharedCarrier?`<small class="flight-pair-carriers">${esc(forwardCarriers)}</small>`:''}</div>`;
  }
  function pairSummary(pair, helpers) {
    const {esc} = helpers;
    const awaiting=hasPlaceholder(pair.forward)&&hasPlaceholder(pair.backward);
    return `<div class="chosen-flight-pair">${pairRoutes(pair, helpers)}<div class="chosen-flight-allowances"><span>${esc(allowanceLabel(pairAllowance(pair,'baggage'),'baggage'))}</span><span>${esc(allowanceLabel(pairAllowance(pair,'carryOn'),'carryOn'))}</span></div>${awaiting?'':'<p class="flight-demo-note">Время местное</p>'}</div>`;
  }

  // Compatibility entrypoints become usable after the UI owner is loaded.
  function render(o,selected,helpers){return window.AnyTourFlightPickerUIV1.render(o,selected,helpers);}
  function bind(container,money=value=>value.toLocaleString('ru-RU')+' ₽',restored=null,changed=null){return window.AnyTourFlightPickerUIV1.bind(container,money,restored,changed);}
  window.AnyTourFlightDisplayV1=Object.freeze({departureMinute,pairAllowance,pairRoutes,allowanceLabel,calendarDay,nextDayArrival});
  window.AnyTourFlightPickerV18 = Object.freeze({render,bind,pairSummary,selectionSummary,allowanceValue,directionAllowance});
})();
