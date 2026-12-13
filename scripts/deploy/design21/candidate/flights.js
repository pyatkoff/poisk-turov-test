/* Presentation only. Keep the existing radio controls, labels, dialogs and receipt. */
(() => {
  'use strict';
  const option = '.anex-package-options .anex-pair-option .anex-package-leg > .flight-option-leg, ' +
                 '.replay21 .anex-pair-option .anex-package-leg > .flight-option-leg';
  const summary = '.flight-summary > p, .summary-flight-details > p';
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d(?:\+1)?$/;
  const number = /^[A-Z0-9А-Я]{2,3}(?:\([A-Z0-9А-Я]{2,3}\))?[ \u00a0-]?\d{1,5}[A-ZА-Я]?$/iu;

  // Match only the observed six-field ANEX format. Preserve the separators verbatim.
  // Never infer dates, connections, airports, baggage or a fare from this label.
  function parseLeg(label) {
    if (!label || label.length > 6000) return null;
    const sections = label.split(/(\s+\/\s+)/u);
    const rows = [];
    for (let i = 0; i < sections.length; i += 2) {
      const fields = sections[i].split(/(\s+·\s+)/u);
      if (fields.length !== 11 || !number.test(fields[2]) ||
          !time.test(fields[4]) || !time.test(fields[6]) ||
          [fields[0], fields[8], fields[10]].some(v => !v.trim() || /[·/]/u.test(v))) return null;
      rows.push([fields.slice(0, 3).join(''), ...fields.slice(3), sections[i+1] || '']);
    }
    return rows;
  }

  // The labels are free text. Compare only literal suffixes within one leg
  // without asserting a transfer, airport identity or a change of terminal.
  function compareCodes(arrival, departure, markEqual) {
    const code = /(?:^|\s)([A-Z]{3})$/u;
    const left = arrival.textContent.match(code)?.[1];
    const right = departure.textContent.match(code)?.[1];
    if (!left || !right || (!markEqual && left === right)) return;
    for (const field of [arrival, departure]) {
      const text = field.firstChild;
      const mark = document.createElement('span');
      mark.className = left === right ? 'at21-via' : 'at21-code';
      mark.append(text.length === 3 ? text : text.splitText(text.length - 3));
      field.append(mark);
    }
  }

  const slot = ['carrier','separator','from-time','separator','to-time',
                'separator','origin','separator','destination','separator'];
  function enhance(host) {
    if (host.classList.contains('at21-leg')) {
      if (host.querySelector(':scope > .at21-segment')) return;
      host.classList.remove('at21-leg');
    }
    const isOption = host.matches(option);
    if (!isOption && (host.childNodes.length !== 3 ||
        host.firstChild.nodeName !== 'STRONG' ||
        !/^(?:Туда|Обратно)$/.test(host.firstChild.textContent.trim()) ||
        host.firstChild.nextSibling.nodeName !== 'BR' ||
        !(host.closest('.flight-summary')?.querySelector('#anex-package-status') ||
          host.closest('.application-dialog .summary-flight-details')))) return;
    if (isOption && host.childNodes.length !== 1) return;
    const source = host.lastChild;
    if (!source || source.nodeType !== Node.TEXT_NODE) return;
    const rows = parseLeg(source.data);
    if (!rows) return;

    // Split the actual source into inline runs, so textContent and the accessible
    // name remain complete. No duplicate/hidden copy of the itinerary.
    const group = document.createDocumentFragment();
    const joinedCode = /[\u00a0\u202f][A-Z]{3}(?:\s|$)/u.test(source.data);
    let remaining = source;
    let arrival;
    for (const fields of rows) {
      const row = document.createElement('span');
      row.className = 'at21-segment';
      fields.forEach((value,i) => {
        if (!value) return;
        const field = document.createElement('span');
        field.className = 'at21-' + slot[i];
        const tail = value.length < remaining.length ? remaining.splitText(value.length) : null;
        // Keep the entire carrier code together. Only mark an explicit +1,
        // without inferring any dates from the ordering of the clock times.
        const offset = slot[i] === 'carrier' ? value.match(/\s+·\s+/u)?.[0] : null;
        const cut = offset ? value.indexOf(offset) + offset.length :
          (slot[i].endsWith('-time') && value.endsWith('+1') ? 5 : 0);
        if (cut) {
          const suffix = document.createElement('span');
          suffix.className = offset ? 'at21-number' : 'at21-day';
          suffix.append(remaining.splitText(cut));
          field.append(remaining, suffix);
        } else field.append(remaining);
        if (slot[i] === 'origin' && arrival) compareCodes(arrival, field, isOption);
        if (slot[i] === 'destination') arrival = field;
        remaining = tail;
        row.append(field);
      });
      group.append(row);
    }
    // A non-breaking space can force an emergency wrap inside the code.
    // Keep the original separator and any comparison mark intact.
    if (joinedCode) {
      for (const field of group.querySelectorAll('.at21-origin,.at21-destination')) {
        if (!/[\u00a0\u202f][A-Z]{3}$/u.test(field.textContent)) continue;
        const code = field.lastElementChild || field.firstChild.splitText(field.firstChild.length - 3);
        field.insertBefore(document.createElement('wbr'), code);
      }
    }
    host.append(group);
    host.classList.add('at21-leg');
  }

  // ANEX rebuilds this fieldset during a quote. Only retain the filter for the same choices.
  let savedFilter = null;
  // Only remember the last list in this tab. The host owns history and the
  // checked radio. A popstate handler sees the destination, so associate the
  // offer with its list while it is still open.
  const pickers = new WeakMap();
  const replacementPoints = new WeakMap();
  let returnPoint = null;
  function pinHeading(row, body) {
    // Sticky offsets start at the scrollport's padding edge in this layout.
    row.style.setProperty('--at21-inset',getComputedStyle(body).paddingTop);
    row.classList.add('at21-reading');
  }
  function listPoint(body, calculating = false, allowPartial = false) {
    const list = body.querySelector('.anex-package-options');
    const picker = pickers.get(list);
    if (!picker || !body.closest('dialog[open]')) return;
    const {key,signature,select,details} = picker;
    const box = body.getBoundingClientRect();
    const footer = body.closest('dialog').querySelector('#modal-footer');
    const bottom = footer?.offsetHeight ? Math.min(box.bottom,footer.getBoundingClientRect().top) : box.bottom;
    const inputs = [...list.querySelectorAll('input[name="anex-package-choice"]')];
    const checked = inputs.find(input=>input.checked);
    const visible = input=>{
      const rect = input.getBoundingClientRect();
      // A pointer can activate a partially covered radio. Restore only
      // as far as needed to bring the entire native control into view.
      if (allowPartial && input === checked) return rect.height && rect.bottom > box.top && rect.top < bottom;
      return rect.height && rect.top >= box.top && rect.bottom <= bottom;
    };
    // A manual calculation may start while comparing other pairs. Keep
    // the reading position without bringing the chosen row back on screen.
    if (calculating && (!checked || (!visible(checked) && (allowPartial || !body.scrollTop)))) return;
    const anchor = checked && visible(checked) ? checked : inputs.find(visible);
    // A sticky control is stationary while its flight scrolls underneath.
    // Use the ordinary row coordinate for that choice across quote redraws.
    const pinned = anchor?.closest('.at21-reading');
    const back = pinned?.querySelectorAll('.anex-package-leg')[1]?.getBoundingClientRect();
    const keepBack = back && back.bottom <= bottom + 0.5 &&
      back.top >= pinned.querySelector('.flight-option-caption').getBoundingClientRect().bottom + 5;
    return {key,signature,query:location.search,width:box.width,scroll:body.scrollTop,bodyTop:box.top,
      filter:select?.value ?? '',open:details?.open,choice:checked?.value,
      anchor:anchor?.value,pinned:!!pinned,keepBack,top:anchor && (pinned || anchor).getBoundingClientRect().top - box.top,
      focused:!calculating && anchor === document.activeElement,calculating};
  }
  const declinedTotal = ':is(#modal-footer,#modal-body) > .footer-total.at21-declined';
  // At large text sizes the reader may see only the middle of a single
  // pair. Track that label by choice ID without moving the checked radio.
  function rememberReadingRow(body,point) {
    if (!point?.scroll || point.anchor || !point.choice) return;
    const box = body.getBoundingClientRect();
    const row = document.elementFromPoint(box.left + box.width/2, box.top + box.height/2)
      ?.closest('label.anex-pair-option');
    if (!row || !body.contains(row)) return;
    const input = row.querySelector('input[name="anex-package-choice"]');
    if (!input?.value) return;
    Object.assign(point,{anchor:input.value,byRow:true,top:row.getBoundingClientRect().top-box.top});
  }
  function rememberList(body, reason = 'navigation') {
    const calculating = reason !== 'navigation';
    const point = listPoint(body,calculating,reason === 'radio');
    if (!point) return;
    if (reason === 'calculate') rememberReadingRow(body,point);
    if (calculating && !point.anchor) return;
    if (!calculating && body.closest('dialog')?.querySelector(declinedTotal)) {
      if (!point.choice) return;
      point.reopenQuery = location.search;
      rememberTail(body,point);
      // A short screen can show only the lower half of a pair, without
      // any visible radio. Anchor that row by identity, not list index.
      if (!point.anchor && point.scroll) {
        const bounds = body.getBoundingClientRect();
        const row = [...body.querySelectorAll('.anex-pair-option')].find(el=>{
          const rect = el.getBoundingClientRect();
          return rect.height && rect.bottom > bounds.top && rect.top < bounds.bottom;
        });
        if (row) {
          point.anchor = row.querySelector('input[name="anex-package-choice"]')?.value;
          point.byRow = true;
          point.top = row.getBoundingClientRect().top - bounds.top;
        }
      }
    } else if (!calculating) {
      rememberReadingRow(body,point);
    }
    if (reason === 'radio') point.automatic = true;
    returnPoint = point;
    if (!calculating) savedFilter = null;
    else {
      // A calculation redraws synchronously. Never replay an ignored click
      // on a later response or when the user opens the same offer again.
      const snapshot = returnPoint;
      setTimeout(()=>{if (returnPoint === snapshot) returnPoint = null;},0);
    }
  }
  // A short viewport can end inside a tall pair with every radio offscreen.
  // Remember the last row and the price only while the user is reading them.
  function rememberTail(body,point) {
    if (!point?.scroll || point.anchor) return;
    const price = body.querySelector(':scope > .footer-total strong')?.getBoundingClientRect();
    const box = body.getBoundingClientRect();
    if (!price?.height || price.top >= box.bottom || price.bottom <= box.top) return;
    const row = [...body.querySelectorAll('.anex-pair-option')].reverse().find(el=>el.offsetHeight);
    if (!row || row.getBoundingClientRect().bottom <= box.top) return;
    Object.assign(point,{anchor:row.querySelector('input')?.value,byRow:true,
      top:row.getBoundingClientRect().top-box.top,
      tail:{width:box.width,price:price.top,end:body.scrollHeight-body.clientHeight-point.scroll <= 1}});
  }
  function restoreTail(body,tail,target) {
    const total = body.querySelector(':scope > .footer-total.at21-declined');
    const price = total?.querySelector('strong');
    const box = body.getBoundingClientRect();
    if (!price || box.width !== tail.width) return false;
    const limit = body.scrollHeight - body.clientHeight;
    const gap = Math.round(target - limit);
    if (gap && Math.abs(gap) < box.height && (gap > 0 || tail.end)) {
      // Divide lost scroll range around the total so neither the last leg
      // nor the amount jumps. Keep the entire summary above the controls.
      const shift = body.scrollTop - limit;
      const room = total.getBoundingClientRect().top + shift - box.top;
      const style = getComputedStyle(total);
      const margin = parseFloat(style.marginTop);
      const padding = parseFloat(style.paddingTop);
      const after = Math.max(0, Math.min(room, gap + Math.max(0,margin-8),
        price.getBoundingClientRect().top + shift - tail.price));
      const before = margin + gap - after;
      // At large font sizes the controls can grow more than the summary
      // shrinks. Spend existing whitespace first, without hiding the price.
      const trim = Math.max(0, Math.min(8-before, padding-4));
      total.classList.add('at21-tail');
      total.style.setProperty('--at21-before', Math.max(Math.min(8,margin),before) + 'px');
      total.style.setProperty('--at21-padding', (padding-trim) + 'px');
      total.style.setProperty('--at21-after', after + 'px');
    }
    // If the error controls grew, stay at the end only for a reader who
    // was already there. Never pull someone browsing up the list back down.
    body.scrollTop = tail.end ? body.scrollHeight : target;
    return true;
  }
  function captureFailure(body,point) {
    if (!point || !body.scrollTop) return;
    const list = body.querySelector('.anex-package-options');
    const checked = list?.querySelector('input[name="anex-package-choice"]:checked');
    if (!checked || !body.querySelector('#anex-package-status[role="alert"]')) return;
    // The response can beat the scroll event. When the selected radio is
    // offscreen, the host copies the latest scrollTop into its raw list.
    // Otherwise it restores the selected label, even if the last scroll
    // we observed was still showing a different pair.
    const rect = checked.getBoundingClientRect();
    const box = body.getBoundingClientRect();
    const copiedRow = point.byRow && !point.tail &&
      Math.abs(Math.min(point.scroll,body.scrollHeight-body.clientHeight)-body.scrollTop) <= 1;
    const anchored = !copiedRow && rect.height && rect.top >= box.top && rect.bottom <= box.bottom;
    // The raw unformatted list can itself be shorter than the saved offset.
    // Accept only that exact clamp, never an unrelated intervening scroll.
    if (point.tail) {
      const expected = Math.min(point.scroll, body.scrollHeight - body.clientHeight);
      if (anchored || Math.abs(expected - body.scrollTop) > 1) return;
    }
    if (!anchored && !point.anchor) return;
    // A compact error footer can also move a vertically centred dialog.
    const top = anchored ? checked.closest('.anex-pair-option').getBoundingClientRect().top
                         : point.bodyTop + point.top + (point.tail || copiedRow ? 0 : point.scroll - body.scrollTop);
    replacementPoints.set(list,{...point,top,anchor:anchored ? point.choice : point.anchor,
      byRow:anchored || point.byRow,failed:true,focused:false});
  }
  const pricePrompt = 'Цена тура с этими рейсами требует расчёта';
  function failedQuote(body,footer,total) {
    const note = total?.querySelector('small');
    const selected = body.querySelector('.anex-pair-option input[name="anex-package-choice"]:checked');
    const row = selected?.closest('.anex-pair-option');
    const caption = row?.querySelector('.flight-option-caption strong')?.textContent;
    if (!body.querySelector('#anex-package-status[role="alert"]') ||
        !footer?.querySelector('[data-action="return-to-results"]') ||
        note?.textContent !== 'Не удалось подтвердить полную цену тура.' ||
        total.querySelector('span')?.textContent !== 'Цена из поиска за всех' ||
        !/^Вариант [0-9]+$/.test(caption)) return;
    // Keep the original amount, provider alert and return action intact.
    note.textContent = caption + ' · Цена не подтверждена';
    total.prepend(note);
    total.classList.add('at21-declined');
    // The host can move the total during render or on later resizes. Only
    // one copy is displayed at a time. The host owns the sole live alert.
    const status = document.createElement('div');
    status.className = 'at21-decline-status';
    status.textContent = note.textContent;
    footer.prepend(status);
    const price = row.querySelector('.flight-option-price');
    if (price?.textContent === pricePrompt) {
      price.textContent = 'Цена не подтверждена';
    }
  }
  // A failed recalculation can replace the entire selector with an alert.
  // Only the placeholder is expendable. The host moves totals on rotation,
  // so keep the outcome beside the return action and leave the alert alone.
  function unconfirmedTotal(body,footer,total) {
    if (!total || total.matches('[aria-live],[role]') || !body.closest('dialog.tour-dialog[open]') ||
        body.querySelector('.anex-package-options') ||
        !body.querySelector('.flight-summary > #anex-package-status.error-text[role="alert"]')?.textContent.trim() ||
        !footer?.querySelector(':scope > button[data-action="return-to-results"]:only-of-type') ||
        footer.querySelector('[data-action]:not([data-action="return-to-results"])')) return;
    const [label,title,note] = total.children;
    if (total.childNodes.length !== 3 || total.children.length !== 3 ||
        !label.matches('span') || !title.matches('strong') ||
        !note.matches('small.footer-price-status') || label.textContent !== 'За всех туристов' ||
        title.textContent !== 'Цена уточняется' || note.textContent !== 'Цена требует подтверждения') return;
    title.textContent = 'Цена не подтверждена';
    title.classList.add('at21-no-quote');
    footer.prepend(title);
    total.remove();
  }
  const calculateLabel = 'Уточнить цену с этими рейсами';
  function choiceNote(body, note, button) {
    const checked = body.querySelector('.anex-package-options input[name="anex-package-choice"]:checked');
    const caption = checked?.closest('label.anex-pair-option')?.querySelector('.flight-option-caption > strong');
    const number = caption?.textContent.match(/^Вариант ([1-9]\d*)$/)?.[1];
    const text = number ? 'Выбран вариант ' + number : 'С выбранными рейсами';
    if (note.textContent !== text) note.textContent = text;

    // Only change the host's original action or our own previous label.
    const previous = button.querySelector(':scope > span.at21-choice-label:only-child');
    if (!previous && (button.childElementCount || button.textContent !== calculateLabel)) return;
    const ready = number ? 'Уточнить цену варианта\u00a0' + number : calculateLabel;
    const waiting = number ? 'Расчёт варианта\u00a0' + number + '…' : 'Идёт расчёт…';
    // Reserve both digits even for pair 1, including while calculating.
    button.dataset.at21Label = number ? 'Уточнить цену варианта\u00a000' : calculateLabel;
    const label = previous || document.createElement('span');
    label.className = 'at21-choice-label';
    label.textContent = button.disabled ? waiting : ready;
    if (!previous) button.replaceChildren(label);
    if (button.disabled) button.classList.add('at21-calculating');
  }
  // Back can show the original offer while a different flight quote still
  // exists. Name the source of this amount without inferring quote state.
  function searchAmount(body,footer,total) {
    if (!total?.matches('.selected-tour-total') ||
        (total.parentElement !== footer && total.parentElement !== body) ||
        !body.closest('dialog.tour-dialog[open]') ||
        !footer?.querySelector(':scope > button[data-action="select-anex-tour"]:enabled') ||
        total.querySelector('.quote-price-change')) return;
    const caption = total.querySelector(':scope > span');
    const note = total.querySelector(':scope > small.footer-price-status');
    if (caption?.textContent !== 'За всех туристов' || caption.childElementCount ||
        note?.textContent !== 'Цена из выдачи · требует проверки' || note.childElementCount ||
        !total.querySelector(':scope > strong#detail-total')?.textContent.includes('₽')) return;
    caption.textContent = 'Цена из поиска';
    caption.classList.add('at21-price-source');
    note.textContent = 'За всех · требует проверки';
  }
  function quoteFooter(body) {
    const footer = body.closest('dialog[open]')?.querySelector('#modal-footer');
    const button = footer?.querySelector('[data-action="anex-package-calculate"]');
    const total = footer?.querySelector('.footer-total') || body.querySelector(':scope > .footer-total');
    searchAmount(body,footer,total);
    failedQuote(body,footer,total);
    unconfirmedTotal(body,footer,total);
    const title = total?.querySelector(':scope > strong');
    const note = total?.querySelector('.footer-price-status');
    const status = body.querySelector('#anex-package-status[role="status"]');
    if (!button || !status || title?.textContent !== 'Цена уточняется') return;
    if (!button.disabled && !status.textContent && note?.textContent === 'Цена требует подтверждения') {
      title.textContent = 'Нужен расчёт';
    } else if (button.disabled && note?.textContent === 'Уточняем полную цену тура…' &&
               status.textContent === 'Уточняем полную цену тура с выбранным перелётом…' &&
               !button.childElementCount && button.textContent === calculateLabel) {
      title.textContent = 'Уточняем цену';
      status.classList.add('at21-quote-live');
    } else return;
    note.classList.add('at21-choice-note');
    choiceNote(body, note, button);
  }
  function addRouteFilter(list, {routes, groups, meta, details, signature}) {
    const box=document.createElement('div'),select=document.createElement('select'),help=document.createElement('small');
    box.className='at21-find';help.setAttribute('role','status');
    select.setAttribute('aria-label','Перевозчик и время первого вылета');
    select.add(new Option('Все вылеты ('+routes.length+')',''));
    for(const [key,value] of groups)select.add(new Option(value.name+' ('+value.count+')',key));
    const wasOpen=details?.open;
    // The active filter can be several screens above the pinned choice.
    const exception = document.createElement('span');
    exception.textContent = ' · вне фильтра';
    const apply=()=>{
      let kept=-1,matched=0;
      routes.forEach((row,i)=>{
        const visible=!select.value||meta[i]===select.value;
        const chosen=row.querySelector('input:checked');
        if(!visible&&chosen)kept=i;
        if(visible)matched++;
        row.classList.toggle('at21-not-in-group',!visible&&!chosen);
      });
      if(details){
        details.open=select.value?true:wasOpen||!!details.querySelector('input:checked');
        details.classList.toggle('at21-opened',!!select.value);
      }
      exception.remove();
      if (kept >= 0) routes[kept].querySelector('.flight-option-selected')?.append(exception);
      help.textContent=kept<0?'':'Найдено '+matched+'. Выбранный вариант №'+(kept+1)+' также оставлен в списке.';
      help.hidden=!help.textContent;
    };
    select.addEventListener('change',()=>{
      savedFilter = signature && select.value ? {signature, value:select.value} : null;
      apply();
    });
    list.addEventListener('change',e=>{
      if (!select.value || !e.target.matches('input[type="radio"][name="anex-package-choice"]:checked')) return;
      // The previous choice may be pinned above the filtered results.
      // Removing it and its hint must not scroll the new choice offscreen.
      const body = list.closest('#modal-body');
      const ref = e.target.closest('.at21-reading') || e.target;
      const before = e.target.getBoundingClientRect();
      const top = ref.getBoundingClientRect().top;
      const box = body?.getBoundingClientRect();
      apply();
      if (box && before.height && before.top >= box.top && before.bottom <= box.bottom) {
        const delta = ref.getBoundingClientRect().top - top;
        if (Math.abs(delta) >= 0.5) body.scrollTop += delta;
      }
    });
    help.hidden=true;box.append(select,help);routes[0].before(box);
    return {select,apply};
  }
  function routeFilter(list){
    if (pickers.has(list) || list.querySelector('.at21-find')) return;
    const routes=[...list.querySelectorAll('label.anex-pair-option')];
    if (!routes.length) {savedFilter=null;returnPoint=null;return;}
    const groups=new Map();
    const meta=routes.map(row=>{
      const first=row.querySelector('.anex-package-leg')?.querySelector('.at21-segment');
      if(!first)return null;
      const flight=first.querySelector('.at21-carrier').textContent.split('·')[0].trim();
      const when=first.querySelector('.at21-from-time').textContent;
      const key=flight.toLowerCase()+'-'+when;
      if(!groups.has(key))groups.set(key,{name:flight+' · '+when,count:0});
      groups.get(key).count++;
      return key;
    });
    if(meta.includes(null)){savedFilter=null;returnPoint=null;return;}
    const ids = routes.map(row=>row.querySelector('input[name="anex-package-choice"]')?.value);
    // Supplier order may change while the same pairs are being priced.
    const signature = ids.every(Boolean) && new Set(ids).size===ids.length
      ? JSON.stringify(ids.map((id,i)=>[id,meta[i]]).sort(([a],[b])=>a<b?-1:a>b?1:0))
      : null;
    // Tracking a pair belongs to the list, even when filtering adds no value.
    const details = list.querySelector('details.anex-more-options');
    const filter = routes.length >= 6 && groups.size >= 2
      ? addRouteFilter(list, {routes, groups, meta, details, signature}) : null;
    const select = filter?.select;
    if (select && signature && savedFilter?.signature===signature && groups.has(savedFilter.value)) {
      select.value=savedFilter.value;
      filter.apply();
    } else savedFilter=null;
    // showModal publishes the route in a microtask. Restore geometry only
    // after its synchronous scroll correction and our own row formatting.
    queueMicrotask(()=>{
      if (!list.isConnected || pickers.has(list)) return;
      const saved = replacementPoints.get(list) || returnPoint;
      replacementPoints.delete(list);
      returnPoint = null;
      const route = history.state?.['anytour.prototype.v18.ui.v1'];
      if (!signature || route?.type !== 'anex-quote' || !route.key) return;
      pickers.set(list,{key:route.key,signature,select,details});
      if (saved?.key !== route.key || saved.signature !== signature ||
          saved.choice !== list.querySelector('input:checked')?.value) return;
      if (saved.filter && (!select || !groups.has(saved.filter))) return;
      const reopening = saved.reopenQuery !== undefined;
      if (reopening && saved.reopenQuery !== location.search) return;
      const readingRow = saved.byRow && !reopening && !saved.failed && !saved.calculating;
      if (readingRow && saved.query !== location.search) return;
      if ((reopening || saved.failed) && !list.closest('dialog[open]')?.querySelector(declinedTotal)) return;
      const currentFilter = select?.value ?? '';
      if (saved.automatic) {
        const dialog = list.closest('dialog[open]');
        const footer = dialog?.querySelector('#modal-footer');
        const width = list.closest('#modal-body')?.getBoundingClientRect().width;
        if (currentFilter !== saved.filter || saved.query !== location.search ||
            width !== saved.width || saved.open !== details?.open ||
            !footer?.querySelector('[data-action="anex-package-calculate"]:disabled, [data-action="anex-application-preview"]')) return;
      } else if (saved.failed) {
        if (currentFilter !== saved.filter) return;
      } else if (saved.calculating) {
        // The host can clamp scrollTop against the temporary unfiltered
        // list. Use the position before click only for this pending render.
        if (currentFilter !== saved.filter ||
            !list.closest('dialog[open]')?.querySelector('#modal-footer [data-action="anex-package-calculate"]:disabled')) return;
      } else if (filter) {
        select.value = saved.filter;
        savedFilter = saved.filter ? {signature,value:saved.filter} : null;
        filter.apply();
      }
      // Without a filter the host can collapse the remaining pairs during
      // a redraw. Reveal a previously expanded row before measuring it.
      if (details && saved.open && (!filter || (!saved.failed && !saved.calculating))) {
        details.open = true;
      }
      const anchor = routes[ids.indexOf(saved.anchor)]?.querySelector('input[name="anex-package-choice"]');
      const body = list.closest('#modal-body');
      if (!body || !anchor?.getClientRects().length) return;
      const reference = saved.byRow || saved.pinned ? anchor.closest('.anex-pair-option') : anchor;
      if (saved.pinned && anchor.checked) pinHeading(reference,body);
      // A confirmed title can wrap onto another line. Use the viewport
      // coordinate unless the new header or footer would hide the radio.
      const bounds = body.getBoundingClientRect();
      let desired = saved.failed ? saved.top : bounds.top + saved.top;
      if (readingRow) {
        // Keep the filter across resizes, but only reuse a row offset at
        // the same width. A shorter title can still move the list itself.
        if (saved.width !== bounds.width) return;
        desired = saved.bodyTop + saved.top;
      }
      if (saved.automatic) {
        const bottom = Math.min(bounds.bottom, body.closest('dialog').querySelector('#modal-footer').getBoundingClientRect().top);
        desired = saved.pinned ? saved.bodyTop + saved.top :
          Math.max(bounds.top, Math.min(bottom - anchor.offsetHeight, saved.bodyTop + saved.top));
        // The pending footer can grow. Avoid clipping a previously visible
        // return flight, but do not undo a deliberate scroll past the leg.
        if (saved.keepBack) {
          const back = reference.querySelectorAll('.anex-package-leg')[1]?.getBoundingClientRect();
          const heading = reference.querySelector('.flight-option-caption');
          const start = bounds.top + (heading?.offsetHeight || 0) + 12;
          if (back && back.height <= bottom - start) {
            const offset = back.top - reference.getBoundingClientRect().top;
            desired = Math.max(start - offset, Math.min(bottom - back.height - offset,desired));
          }
        }
      }
      const target = body.scrollTop + reference.getBoundingClientRect().top - desired;
      if (saved.tail && restoreTail(body,saved.tail,target)) return;
      // The selected pair's price note may wrap onto fewer lines during
      // calculation or refusal, reducing the available scroll range.
      const missing = target - (body.scrollHeight - body.clientHeight);
      // Reopening rebuilds the list without its earlier bottom allowance.
      // Never add a whole blank viewport after a resize or a reorder.
      if (missing > 0.5 && (saved.failed || ((reopening || saved.calculating) && missing < body.clientHeight))) {
        list.style.marginBottom = (parseFloat(getComputedStyle(list).marginBottom) + Math.ceil(missing)) + 'px';
      }
      body.scrollTop = target;
      if (saved.focused) anchor.focus({preventScroll:true});
    });
  }
  function duplicatePrices(root){
    for(const list of root.querySelectorAll('.room-offer-list')){
      if(list.querySelector('.at21-compare'))continue;
      const rows=[...list.querySelectorAll('.room-offer-choice')];
      const info=rows.map(row=>{
        const text=row.querySelector('[aria-label^="Подробности тура:"]')?.getAttribute('aria-label')||'';
        return text.replace(/,\s*[\d\s]+\s*₽\s*$/u,'');
      });
      const prices=rows.map(r=>r.querySelector('.hotel-room-price strong')?.textContent.trim());
      if(rows.length<2||!info[0]||info.some(x=>x!==info[0])||prices.some(x=>!x)||new Set(prices).size<2)continue;
      const hint=document.createElement('div');
      hint.className='at21-compare';
      hint.textContent='Даты, питание и оператор совпадают. Причина разницы в цене не указана.';
      list.prepend(hint);
      const more=list.querySelector('.room-more-closed');
      const count=Number(more?.textContent.match(/\d+/)?.[0]);
      const unit=count%100>=11&&count%100<=14?'вариантов':count%10===1?'вариант':count%10>=2&&count%10<=4?'варианта':'вариантов';
      if(count&&more)more.textContent='Ещё '+count+' '+unit+' цены';
    }
  }

  // Preserve the exact prompt for failedQuote. Only shorten it visually
  // where the price follows both legs, far from the option heading.
  function markPricePrompt(pair, caption) {
    const price = pair.querySelector('.flight-option-price');
    if (!price) return;
    if (!caption || price.textContent !== pricePrompt) {
      delete price.dataset.at21Prompt;
      return;
    }
    if (!price.childElementCount) {
      const detail = document.createElement('span');
      detail.className = 'at21-prompt-detail';
      detail.textContent = 'с этими рейсами ';
      price.replaceChildren('Цена тура ', detail, 'требует расчёта');
    }
    if (price.querySelector(':scope > .at21-prompt-detail')) price.dataset.at21Prompt = caption;
  }

  // In short landscape views the middle flight can fill the whole
  // reading area. Only annotate flights between two other segments.
  function markMiddleFlights(pair, caption) {
    // Rewriting even identical captions invalidates the container layout
    // of every middle segment when the host refreshes a long list.
    const stale = new Set(pair.querySelectorAll('[data-at21-middle]'));
    const legs = caption ? pair.querySelectorAll('.anex-package-leg') : [];
    for (const leg of legs) {
      const direction = leg.querySelector(':scope > strong')?.textContent;
      if (direction !== 'Туда' && direction !== 'Обратно') continue;
      const segments = leg.querySelectorAll('.at21-segment');
      for (let i = 1; i < segments.length - 1; i++) {
        const carrier = segments[i].querySelector('.at21-carrier');
        if (!carrier) continue;
        let note = carrier.querySelector('.at21-middle-note');
        if (!note) {
          // Keep the original label intact. CSS can use the space left
          // below it only if the actual name and flight number fit.
          const line = document.createElement('span');
          line.className = 'at21-carrier-line';
          line.append(...carrier.childNodes);
          note = document.createElement('span');
          note.className = 'at21-middle-note';
          carrier.append(line, note);
        }
        stale.delete(note);
        const label = direction + ' · ' + caption;
        if (note.dataset.at21Middle !== label) {
          note.dataset.at21Middle = label;
          note.dataset.at21Short = direction + ' · ' + caption.replace('Вариант ', '№');
        }
      }
    }
    for (const note of stale) {
      delete note.dataset.at21Middle;
      delete note.dataset.at21Short;
    }
  }

  // In stacked itineraries the option heading may be a screen above
  // the return leg. Repeat its own caption, never the filtered row index.
  function markReturnLegs(list) {
    const pairs = list.querySelectorAll('label.anex-pair-option');
    for (const pair of pairs) {
      const heading = pair.querySelector('.anex-package-leg + .anex-package-leg > strong');
      const caption = pair.querySelector('.flight-option-caption > strong')?.textContent;
      if (pairs.length > 1 && heading?.textContent === 'Обратно' &&
          /^Вариант [1-9]\d?$/.test(caption) &&
          pair.querySelectorAll('.flight-option-leg.at21-leg').length === 2 &&
          pair.querySelector('.at21-segment + .at21-segment')) {
        heading.dataset.at21Pair = caption;
      } else if (heading) delete heading.dataset.at21Pair;
      markPricePrompt(pair, heading?.dataset.at21Pair);
      markMiddleFlights(pair, heading?.dataset.at21Pair);
    }
  }

  // Only shorten a duplicate if the full, parsed itinerary is in the same
  // disclosure. Keep the original text in order for wider layouts.
  function markFlightNumbers(details) {
    if (!details.closest('.application-dialog')?.querySelector('.anex-application-price')) return;
    const lines = details.querySelectorAll(':scope > summary > .selected-flight-summary > .selected-flight-line');
    const legs = details.querySelectorAll(':scope > p.at21-leg');
    if (!lines.length || lines.length !== legs.length) return;
    const groups = [];
    for (const [i,line] of lines.entries()) {
      const source = line.lastChild;
      if (line.childNodes.length !== 2 || line.firstChild.nodeName !== 'STRONG' ||
          source.nodeType !== Node.TEXT_NODE || !source.data.startsWith(' · ')) return;
      const text = source.data.slice(3);
      const leg = legs[i];
      if (leg.firstChild.textContent !== line.firstChild.textContent ||
          leg.textContent !== line.firstChild.textContent + text) return;
      const group = document.createDocumentFragment();
      const append = (name,value) => {
        const part = document.createElement('span');
        part.className = name;
        part.textContent = value;
        group.append(part);
      };
      append('at21-context',' · ');
      for (const segment of leg.querySelectorAll(':scope > .at21-segment')) {
        const carrier = segment.querySelector(':scope > .at21-carrier');
        const number = carrier?.querySelector(':scope > .at21-number');
        if (!number) return;
        append('at21-context',carrier.firstChild.textContent);
        append('at21-flight-id',number.textContent);
        append('at21-context',segment.textContent.slice(carrier.textContent.length));
      }
      if (group.textContent !== source.data) return;
      groups.push(group);
    }
    lines.forEach((line,i)=>line.lastChild.replaceWith(groups[i]));
  }

  const selector = option + ', ' + summary;
  // The host already groups thousands. Keep the currency and budget
  // qualifier attached without replacing the status or its emphasis.
  function groupQuoteAmounts(root) {
    const dialog = root.closest?.('dialog[open]');
    if (!dialog) return;
    const scope = dialog.matches('.tour-dialog') && root.querySelector('#anex-package-status')
      ? root.querySelector('p.quote-price-change[role="status"]')
      : dialog.querySelector(':scope.application-dialog .anex-application-price');
    if (!scope) return;
    for (const el of scope.querySelectorAll(':scope > span, .anex-budget-warning, .anex-budget-warning > strong')) {
      for (const node of el.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE) continue;
        const text = node.data.replace(/(\d) (?=₽)/gu,'$1\u00a0').replace(/\(до (?=\d)/gu,'(до\u00a0');
        if (text !== node.data) node.data = text;
      }
    }
  }
  function draw(root = document.getElementById('modal-body')) {
    if (!root) return;
    if (root.matches?.(selector)) enhance(root);
    else root.querySelectorAll(selector).forEach(enhance);
    root.querySelectorAll('.anex-package-options').forEach(list => {
      markReturnLegs(list);
      routeFilter(list);
    });
    root.querySelectorAll('.summary-flight-details').forEach(markFlightNumbers);
    groupQuoteAmounts(root);
    duplicatePrices(root);
  }
  // The dialog has already restored its scroll position when the observer runs.
  // Adding a comparison note or filtering the rebuilt rows changes it again.
  function drawInPlace(body) {
    quoteFooter(body);
    const focused = document.activeElement;
    const radio = 'input[name="anex-package-choice"]';
    const target = body.contains(focused) && focused.matches(radio + ', .room-offer-choice button')
      ? focused : body.querySelector(radio + ':checked');
    if (!target || (!body.scrollTop && target !== focused)) return draw(body);
    const rect = target.getBoundingClientRect();
    const bounds = body.getBoundingClientRect();
    if (!rect.height || rect.top < bounds.top || rect.bottom > bounds.bottom) return draw(body);
    const anchor = target.closest('.anex-pair-option') || target;
    const top = anchor.getBoundingClientRect().top;
    draw(body);
    const after = anchor.getBoundingClientRect();
    if (after.height && Math.abs(after.top - top) >= 0.5) body.scrollTop += after.top - top;
  }
  // The standalone viewer can call this after updating only a nested list.
  window.AnyTourFlights21 = Object.freeze({enhance: draw});
  // The host moves the total between the footer and the scrolling body on
  // short screens. Keep the reading position independently of the selection.
  function followViewport(body, dialog) {
    let width = innerWidth, landscape = innerWidth > innerHeight;
    let point, adjusted, settling;
    function sideBySide(target) {
      const [out,back] = target.closest('.anex-pair-option')?.querySelectorAll('.anex-package-leg') || [];
      if (!back) return;
      const a = out.getBoundingClientRect(), b = back.getBoundingClientRect();
      if (a.width && b.width) return a.right <= b.left;
    }
    function capture() {
      if (settling || width !== innerWidth || !dialog.open) return;
      if (adjusted === body.scrollTop && point?.list.isConnected) return;
      if (adjusted != null && point?.pending && !point.list.isConnected && reconnect()) {
        restore(point.reflow);
        return;
      }
      adjusted = point = null;
      if (!body.scrollTop) return;
      const list = body.querySelector('.anex-package-options');
      const picker = pickers.get(list);
      if (!picker) return;
      const box = body.getBoundingClientRect();
      const centre = box.top + box.height / 2;
      // Only inspect the rows at the reading line and just below it. The
      // centre can fall in the gap immediately before a variant heading.
      const at = y => document.elementFromPoint(box.left + box.width/2, y)?.closest('.anex-pair-option');
      const row = at(centre);
      const below = at(centre + Math.min(80,box.height/3));
      const centred = [];
      let target, distance = Infinity;
      for (const card of new Set([row,below])) {
        if (!card || !list.contains(card)) continue;
        for (const el of card.querySelectorAll('input,.at21-segment')) {
          const r = el.getBoundingClientRect();
          if (!r.height || r.top >= box.bottom || r.bottom <= box.top) continue;
          if (r.top <= centre && centre <= r.bottom && el.matches('.at21-segment')) centred.push(el);
          const gap = Math.abs(r.top + r.height/2 - centre);
          if (gap < distance) {target=el;distance=gap;}
        }
      }
      if (!target) return;
      // At the end of a tall card the last leg may not reach the centre.
      const end = body.scrollHeight - body.clientHeight - body.scrollTop <= 1;
      if (end && !target.matches('input')) {
        const segments = target.closest('.anex-pair-option').querySelectorAll('.at21-segment');
        target = segments[segments.length-1] || target;
      }
      const atPrice = end && !!body.querySelector(':scope > .footer-total');
      const top = target.getBoundingClientRect().top - box.top;
      // Distinguish a break between cards from a centred flight. Keep
      // the same target for the return trip and across a quote refusal.
      const boundary = target.matches('input') && top > box.height / 2;
      const columns = sideBySide(target);
      const peer = columns && centred.includes(target) && centred.find(el=>el!==target);
      point = {list,target,width,atPrice,top,boundary,columns,peer,
        query:location.search,pending:body.classList.contains('at21-pricing'),
        filter:picker.select?.value,open:picker.details?.open,choice:list.querySelector('input:checked')};
    }
    // A refusal can replace the pending list between the resize and its
    // next paint. Rebind only a matching pair from that same calculation.
    function reconnect() {
      const list = body.querySelector('.anex-package-options');
      const old = pickers.get(point.list), current = pickers.get(list);
      if (!current || current.key !== old.key || current.signature !== old.signature ||
          !dialog.querySelector(declinedTotal) || !point.choice ||
          list.querySelector('input:checked')?.value !== point.choice.value) return false;
      const row = point.target.closest('.anex-pair-option');
      const id = row.querySelector('input').value;
      const radio = [...list.querySelectorAll('input')].find(el=>el.value===id);
      if (!radio) return false;
      const oldSegments = [...row.querySelectorAll('.at21-segment')];
      const segments = radio.closest('.anex-pair-option').querySelectorAll('.at21-segment');
      const index = oldSegments.indexOf(point.target);
      const target = index < 0 ? radio : segments[index];
      const peer = segments[oldSegments.indexOf(point.peer)];
      if (!target) return false;
      Object.assign(point,{list,target,peer,choice:list.querySelector('input:checked'),pending:false});
      return true;
    }
    function cancel() {
      clearTimeout(settling);
      settling = adjusted = point = null;
      width = innerWidth;
      landscape = innerWidth > innerHeight;
    }
    function restore(reflow = false) {
      if (point?.pending && !point.list.isConnected) reconnect();
      const picker = pickers.get(point?.list);
      if (!picker || !dialog.open || point.query !== location.search || !body.contains(point.target) ||
          point.filter !== picker.select?.value || point.open !== picker.details?.open ||
          point.choice !== point.list.querySelector('input:checked') ||
          (window.visualViewport && visualViewport.scale !== 1)) return cancel();
      const box = body.getBoundingClientRect(), rect = point.target.getBoundingClientRect();
      if (!rect.height) return cancel();
      const row = point.target.closest('.anex-pair-option');
      const heading = point.target.matches('input');
      // On a landscape phone leave room below the heading for the first leg.
      const offset = heading ? rect.top - row.getBoundingClientRect().top + 2
                             : (box.height - rect.height) / 2;
      let top = width === point.width ? point.top : offset;
      if (landscape && width !== point.width && !point.atPrice) {
        if (point.boundary) {
          // Price and heading straddle the reading line. Only keep a
          // stacked prompt here, never a price in the other column.
          let previous = row.previousElementSibling;
          while (previous?.matches('.at21-not-in-group,[hidden]')) previous = previous.previousElementSibling;
          const price = previous?.querySelector('.flight-option-price[data-at21-prompt]')?.getBoundingClientRect();
          if (price?.height && price.top >= previous.querySelector('.anex-package-leg')?.getBoundingClientRect().bottom &&
              rect.bottom - price.top < box.height - 16) {
            top = Math.max(top, rect.top - price.top + 8);
          }
        } else if (!heading && point.target === row.querySelector('.at21-segment')) {
          // Keep the first flight identifiable if its heading also fits.
          const start = rect.top - row.getBoundingClientRect().top + 2;
          if (start + rect.height <= box.height - 2) top = Math.max(top, start);
        }
      }
      point.columns = sideBySide(point.target);
      point.reflow = reflow;
      // The reading line can cross two flights. Keep both in view when
      // stacking them, without changing the selected pair or its filter.
      if (reflow && !point.columns && point.peer && row.contains(point.peer)) {
        const other = point.peer.getBoundingClientRect();
        const low = Math.max(0, rect.top - other.top);
        const high = box.height - (Math.max(rect.bottom,other.bottom) - rect.top);
        if (low <= high) {
          const inset = Math.min(8,(high-low)/2);
          top = Math.max(low+inset,Math.min(high-inset,top));
        }
      }
      if (point.atPrice) body.scrollTop = body.scrollHeight;
      else body.scrollTop += rect.top - box.top - top;
      adjusted = body.scrollTop;
    }
    window.addEventListener('resize',()=>{
      // Some browsers publish width and height separately. Allow the second
      // resize to complete a turn without snapping on a desktop width change.
      if (width === innerWidth && !settling) return;
      clearTimeout(settling);
      settling = null;
      width = innerWidth;
      if (!point) {landscape = innerWidth > innerHeight;return;}
      if (landscape === (innerWidth > innerHeight)) {
        const columns = sideBySide(point.target);
        if (columns != null && point.columns != null && columns !== point.columns) {
          restore(true);
          return;
        }
        // The drag can continue past the column change. Keep the original
        // reading point until the user scrolls or interacts with the list.
        if (point.reflow && adjusted === body.scrollTop && point.list.isConnected) return;
        settling = setTimeout(()=>{settling = adjusted = null;capture();},600);
        return;
      }
      landscape = innerWidth > innerHeight;
      // Correct during resize, before the first frame in the new layout.
      restore();
    });
    body.addEventListener('scroll',capture,{passive:true});
    body.addEventListener('toggle',capture,true);
    for (const event of ['pointerdown','wheel','keydown','change']) {
      dialog.addEventListener(event, ()=>{
        if (!settling && adjusted == null && event !== 'change') return;
        cancel();
        requestAnimationFrame(capture);
      }, {passive:true,capture:true});
    }
    dialog.addEventListener('close',()=>{
      // A queued close may arrive after Forward reopened the same dialog.
      // Keep the new list's reading point, never a detached predecessor.
      if (dialog.open && point?.list.isConnected) return;
      cancel();
      if (dialog.open) capture();
    });
    return capture;
  }
  // A supplier may insert cheaper rooms in several batches. The host
  // preserves scrollTop but replaces the buttons, including the one being
  // pressed. Follow the visible selection without replaying any input.
  function followSelectedRoom(body, dialog) {
    const selected = '.room-offer-choice[aria-current="true"] [data-action="select-hotel-offer"]';
    let button, point, release;
    function detailsOf(choice) {
      const link = choice.closest('.room-offer-choice')?.querySelector('[data-action="offer"]');
      return link?.dataset.key === choice.dataset.key ? link : null;
    }
    function visibleRect(action) {
      const rect = action?.getBoundingClientRect();
      if (!rect?.height) return null;
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return action.contains(hit) ? rect : null;
    }
    function capture() {
      point = null;
      if (!button?.isConnected || !dialog.open || window.visualViewport?.scale > 1) return;
      // The sticky total can cover the selection while its details link
      // is still in view. Measure the same action on both renders.
      const choice = visibleRect(button);
      const rect = choice || visibleRect(detailsOf(button));
      if (!rect) return;
      point = {cards:button.closest('.hotel-room-cards'), key:button.dataset.key,
        offset:rect.top + body.scrollTop, scroll:body.scrollTop, width:body.clientWidth,
        details:!choice, label:button.getAttribute('aria-label')};
    }
    function reset() {
      button = point = null;
      release?.();
      release = null;
    }
    body.addEventListener('scroll', capture, {passive:true});
    body.addEventListener('change', reset, true);
    dialog.addEventListener('close', reset);
    window.addEventListener('resize', reset);
    return listChanged => {
      const cards = body.querySelector('.hotel-room-cards');
      const next = cards?.querySelector(selected);
      if (!next) return reset();
      if (next === button && !listChanged) return capture();
      const saved = point;
      if (!saved?.key || saved.cards !== cards || next.dataset.key !== saved.key ||
          next.getAttribute('aria-label') !== saved.label) {
        reset();
        button = next;
        capture();
        return;
      }
      button = next;
      point = null;
      // Finish after the host's own queued restoration. Measure the change
      // in content coordinates, so any intervening swipe is still applied.
      queueMicrotask(() => {
        if (button !== next || !next.isConnected) return;
        const anchor = saved.details ? detailsOf(next) : next;
        if (!dialog.open || body.clientWidth !== saved.width || !anchor?.offsetHeight) return reset();
        const shift = anchor.getBoundingClientRect().top + body.scrollTop - saved.offset;
        // If a cheaper room disappears, the browser may already have
        // clamped the old position to the shorter list. Count that movement
        // once. Away from the end, keep any intervening user scroll.
        const clamped = shift < 0 && body.scrollTop < saved.scroll &&
          body.scrollTop >= body.scrollHeight - body.clientHeight - 0.5;
        const target = Math.max(0, (clamped ? saved.scroll : body.scrollTop) + shift);
        // Removing the previous allowance can clamp scrollTop immediately.
        // Save the absolute destination first, even for an identical batch.
        release?.();
        release = null;
        const missing = target - (body.scrollHeight - body.clientHeight);
        const section = cards.closest('.hotel-room-section');
        if (section && missing > 0) {
          const original = section.style.marginBottom;
          const margin = parseFloat(getComputedStyle(section).marginBottom) || 0;
          section.style.marginBottom = (margin + Math.ceil(missing)) + 'px';
          release = () => { section.style.marginBottom = original; };
        }
        if (Math.abs(body.scrollTop - target) >= 0.5) body.scrollTop = target;
        capture();
      });
    };
  }
  // A touch click can land on a newly rendered row at the original coordinates.
  // Compare the actual offer, not DOM identity. Never synthesize or replay input.
  function guardRoomTouches(body, dialog) {
    let press, notice, highlighted, shown, timer, anchor, late, mealRepeat;
    const repeatWindow = 1500;
    const mealWindow = 500;
    const disclosureTails = new WeakMap();
    let returnSpace, reading, visit = 0;
    // Compare the full description except for its displayed trailing amount.
    // A matching key alone is insufficient after a supplier refresh.
    function terms(offer) {
      if (!offer.price || !offer.label?.endsWith(offer.price)) return null;
      return offer.label.slice(0,-offer.price.length);
    }
    function rememberAction(offer) {
      const rect = offer.button.getBoundingClientRect();
      const area = body.getBoundingClientRect();
      const y = rect.top + rect.height / 2;
      if (!offer.button.contains(document.elementFromPoint(rect.left + rect.width / 2,y))) return;
      anchor = {rect, y:y-area.top, scroll:body.scrollTop, width:body.clientWidth,
        meal:body.querySelector('#hotel-room-meal')?.value};
    }
    function mealNotice(previous, priceChanged) {
      notice.classList.add('at21-meal-change');
      notice.textContent = priceChanged ? 'Изменились питание и цена. Проверьте тур.' :
        previous.length <= 24 ?
        'Питание изменилось. Было «' + previous + '».' : 'Питание изменилось. Проверьте новый вариант.';
    }
    function revealMovedOffer(next) {
      const more = next.row.closest('details.hotel-room-more');
      if (!anchor || !dialog.open || next.button.disabled || next.room !== shown.room ||
          next.row.closest('details.room-overview:not([open])') ||
          !next.row.querySelector('.room-offer-conditions') ||
          anchor.width !== body.clientWidth ||
          anchor.meal !== body.querySelector('#hotel-room-meal')?.value) return false;
      // Removing the temporary tail can clamp the old scroll position.
      const maxScroll = body.scrollHeight - body.clientHeight;
      if (Math.abs(body.scrollTop - Math.min(maxScroll,anchor.scroll)) > 1) return false;
      const point = anchor;
      if (shown.meal && next.meal && next.meal !== shown.meal && next.button.getClientRects().length) {
        // A different meal isn't the same tariff, even when its key was reused.
        mealNotice(shown.meal,shown.price !== next.price);
        point.changed = true;
        point.until = performance.now() + repeatWindow;
        clearTimeout(timer);
        timer = setTimeout(dismiss,5000);
        attach(next);
        // The host may realign the selected room after laying out this notice.
        // Compare future gestures with that settled position.
        requestAnimationFrame(()=>{
          if (anchor === point && shown === next) point.scroll = body.scrollTop;
        });
        return true;
      }
      if (point.changed || next.meal !== shown.meal || !terms(shown) ||
          terms(shown) !== terms(next)) return false;
      const firstMove = !point.revealed;
      if (firstMove) {
        if (!more || more.open || !more.querySelector('summary')?.getClientRects().length) return false;
        more.open = true;
        point.revealed = true;
        // A second poll can arrive after the initial message expires. Allow
        // one reading interval from disclosure, never extend it on later polls.
        clearTimeout(timer);
        timer = setTimeout(expireReveal,5000);
      } else if (!next.button.getClientRects().length) return false;
      if (next.price !== shown.price) notice.textContent = 'Цена снова изменилась. Проверьте сумму.';
      else if (firstMove) notice.textContent = 'Тариф переместился. Проверьте условия.';
      attach(next);
      // Host and selected-room scroll restoration run in microtasks. Keep
      // the same button under the finger, without replaying the cancelled tap.
      requestAnimationFrame(()=>{
        if (anchor !== point || shown !== next || !dialog.open || !next.button.isConnected ||
            body.clientWidth !== point.width || !next.button.getClientRects().length) return;
        const rect = next.button.getBoundingClientRect();
        const delta = rect.top + rect.height / 2 - body.getBoundingClientRect().top - point.y;
        const target = body.scrollTop + delta;
        const missing = target - (body.scrollHeight - body.clientHeight);
        // At the end of the list allow just enough travel for this render.
        if (missing > .5) {
          const tail = document.createElement('div');
          tail.setAttribute('aria-hidden','true');
          tail.style.height = Math.ceil(missing) + 'px';
          next.cards.append(tail);
          point.tail = tail;
          disclosureTails.set(next.cards,tail);
        }
        if (Math.abs(delta) >= .5) body.scrollTop = target;
        point.scroll = body.scrollTop;
        point.rect = next.button.getBoundingClientRect();
      });
      return true;
    }
    const sameOffer = (a,b) => a && b &&
      ['key','action','label','price','meal','room'].every(k=>a[k] === b[k]);
    const refresh = new MutationObserver(()=>{
      if (highlighted?.isConnected && sameOffer(shown,read(shown.button))) return;
      // A new batch replaces the whole group, even when only a sibling changed.
      // Only track one unambiguous match within the same list.
      if (!notice?.classList.contains('at21-inline') || !shown.cards.isConnected) return dismiss();
      const next = findOffer(shown);
      if (next && revealMovedOffer(next)) return;
      if (!sameOffer(shown,next) || !next.button.getClientRects().length || !attach(next)) dismiss();
    });
    function findOffer(previous) {
      const matches = [...previous.cards.querySelectorAll('button[data-key]')].filter(b=>
        b.dataset.key === previous.key && b.dataset.action === previous.action);
      return matches.length === 1 ? read(matches[0]) : null;
    }
    function read(target) {
      const button = target.closest?.('button[data-action="offer"],button[data-action="select-hotel-offer"]');
      const row = button?.closest('.hotel-room-cards .room-offer-choice');
      if (!row || !body.contains(row) || !button.dataset.key) return null;
      return {
        row, button, cards:row.closest('.hotel-room-cards'), key:button.dataset.key, action:button.dataset.action,
        label:button.getAttribute('aria-label'),
        price:row.querySelector('.hotel-room-price strong')?.textContent,
        meal:row.querySelector('.room-offer-meal')?.textContent,
        room:row.closest('.hotel-room-card')?.dataset.room
      };
    }
    // Replacing the cards also removes our disclosure spacer. Restore only
    // a bottom clamp, never a change of row position within the content.
    function restoreDisclosureSpace(next,{tail,scroll,rect}) {
      if (!tail || tail.isConnected || body.scrollTop >= scroll ||
          body.scrollTop < body.scrollHeight - body.clientHeight - .5) return;
      const now = next.button.getBoundingClientRect();
      const lost = scroll - body.scrollTop;
      if (Math.abs(now.top - rect.top - lost) > 1 || Math.abs(now.height - rect.height) > 1 ||
          Math.abs(now.left - rect.left) > 1 || Math.abs(now.width - rect.width) > 1) return;
      // Reuse the original allowance, including the grid gap. A shorter
      // list for unrelated reasons must not create a larger empty area.
      next.cards.append(tail);
      const extra = body.scrollHeight - body.clientHeight - scroll;
      if (extra < 0) {
        tail.remove();
        return;
      }
      if (extra > 0) tail.style.height = Math.max(0,tail.offsetHeight - extra) + 'px';
      disclosureTails.set(next.cards,tail);
      body.scrollTop = scroll;
      return true;
    }
    // The modal stack saves the empty list shell and rebuilds its children
    // on Back. Tag only this visit, without retaining the old hotel tree.
    function context(cards) {
      return {
        hotel:body.querySelector('.hotel-section-nav')?.dataset.hotelId,
        mealFilter:body.querySelector('#hotel-room-meal')?.value,
        selected:cards.querySelector('[aria-current=true][data-offer-key]')?.dataset.offerKey,
        query:location.search, width:body.clientWidth, height:body.clientHeight
      };
    }
    body.addEventListener('click',event=>{
      const offer = read(event.target);
      if (!dialog.open || !event.isTrusted || event.defaultPrevented || !offer) return;
      if (offer.action === 'select-hotel-offer') {
        // The quote footer will show its own before/after amounts.
        offer.row.querySelector('.at21-prior-price')?.remove();
        return;
      }
      const {cards,row,button,...signature} = offer;
      const tail = disclosureTails.get(cards);
      const disclosed = !!row.closest('details.hotel-room-more[open]');
      if ((!disclosed && tail?.parentNode !== cards) || button.disabled) return;
      const view = context(cards);
      if (!view.hotel) return;
      const id = String(++visit);
      cards.dataset.at21Return = id;
      returnSpace = {...signature,id,view,disclosed,tail:tail?.parentNode === cards ? tail.cloneNode(false) : null,
        rect:button.getBoundingClientRect(),scroll:body.scrollTop};
      setTimeout(()=>{
        if (cards.dataset.at21Return === id) delete cards.dataset.at21Return;
        if (returnSpace?.id === id && cards.isConnected) returnSpace = null;
      },0);
    },true);
    const cancelReturn = ()=>{ returnSpace = null; };
    dialog.addEventListener('close',cancelReturn);
    window.addEventListener('resize',cancelReturn);
    // A tariff can move out of "more tours" when its price changes. Keep
    // both actions in place only when all other conditions still match.
    function followPromotedOffer(next,saved) {
      if (!saved.disclosed || next.row.closest('details.hotel-room-more') ||
          next.room !== saved.room || next.price === saved.price || !terms(saved) ||
          window.visualViewport?.scale > 1) return;
      const {rect,scroll} = saved;
      const max = body.scrollHeight - body.clientHeight;
      if (Math.abs(body.scrollTop - Math.min(scroll,max)) > 1) return;
      const now = next.button.getBoundingClientRect();
      if (next.meal !== saved.meal) {
        // A reused key with a new meal is no longer the original tariff.
        // Leave the list alone. Only a quick touch displaced onto another
        // action in this room should reveal the change, once.
        if (!next.meal || !saved.meal || !terms(saved).includes(saved.meal) ||
            terms(saved).replace(saved.meal,next.meal) !== terms(next) || now.bottom >= rect.top) return;
        late = {...saved,cards:next.cards,updated:next.button,scroll:body.scrollTop,
          until:performance.now()+mealWindow};
        clearTimeout(timer);
        timer = setTimeout(forget,mealWindow);
        return;
      }
      if (terms(next) !== terms(saved)) return;
      const target = body.scrollTop + now.top - rect.top;
      if (target < 0 || target >= body.scrollTop - 1 ||
          ['left','width','height'].some(k=>Math.abs(now[k]-rect[k]) > 1)) return;
      body.scrollTop = target;
      const conditions = next.row.querySelector('.room-offer-conditions');
      if (!conditions) return;
      const hint = document.createElement('span');
      hint.className = 'room-update-notice at21-inline at21-prior-price';
      hint.textContent = 'Было ' + saved.price;
      const height = next.row.offsetHeight;
      conditions.append(hint);
      const after = next.button.getBoundingClientRect();
      if (next.row.offsetHeight !== height || Math.abs(after.top-rect.top)>1 ||
          Math.abs(after.left-rect.left)>1 || hint.scrollWidth > hint.clientWidth + 1) hint.remove();
    }
    function restoreReading(cards,saved,refreshing=false) {
      const view = context(cards);
      if (Object.keys(view).some(k=>view[k] !== saved.view[k])) return;
      const next = findOffer({...saved,cards});
      if (!next || next.button.disabled || !next.button.getClientRects().length) return;
      if (!sameOffer(saved,next)) {
        // The host and selected-room tracker restore their scroll in
        // microtasks. Resolve the reading position after those writes.
        if (refreshing) queueMicrotask(()=>{
          if (dialog.open && body.contains(next.button)) followPromotedOffer(next,saved);
        });
        return;
      }
      restoreDisclosureSpace(next,saved);
      const rect = next.button.getBoundingClientRect();
      if (Math.abs(body.scrollTop - saved.scroll) <= 1 &&
          ['top','left','width','height'].every(k=>Math.abs(rect[k]-saved.rect[k]) <= 1) &&
          next.button.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2))) {
        const price = next.row.querySelector('button[data-action="select-hotel-offer"]');
        const box = price?.getBoundingClientRect();
        const priceRect = box && !price.disabled && price.dataset.key === saved.key &&
          price.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)) ? box : null;
        reading = {cards,saved:{...saved,priceRect},button:next.button};
      }
    }
    function restoreRoomReturn() {
      // After Back a later batch can drop the spacer again. Track only the
      // restored list, independently of the short repeat-tap protection.
      if (reading) {
        const {cards,saved} = reading;
        if (dialog.open && body.contains(cards)) {
          if (reading.button.isConnected) return;
          reading = null;
          return restoreReading(cards,saved,true);
        }
        reading = null;
      }
      if (!returnSpace || !dialog.open) return;
      const cards = body.querySelector('.hotel-room-cards[data-at21-return]');
      if (!cards || disclosureTails.has(cards)) return;
      const saved = returnSpace;
      returnSpace = null;
      const id = cards.dataset.at21Return;
      delete cards.dataset.at21Return;
      if (id === saved.id) restoreReading(cards,saved);
    }
    // A sibling-only update can rebuild every button. Keep the original
    // deadline and hit area until the visible offer actually changes.
    const replacement = new MutationObserver(()=>{
      if (!late || late.updated || late.button.isConnected) return;
      const next = findOffer(late);
      const unchanged = sameOffer(late,next);
      if (unchanged) restoreDisclosureSpace(next,late);
      if (unchanged && Math.abs(body.scrollTop - late.scroll) <= 1) {
        const rect = next.button.getBoundingClientRect();
        if (['left','right','top','bottom'].every(k=>Math.abs(rect[k] - late.rect[k]) <= 1) &&
            next.button.contains(document.elementFromPoint(rect.left + rect.width/2,rect.top + rect.height/2))) {
          late.button = next.button;
          return;
        }
      }
      replacement.disconnect();
      late.until = performance.now() + repeatWindow;
      clearTimeout(timer);
      timer = setTimeout(forget,repeatWindow);
    });
    function forget() {
      reading = anchor = late = mealRepeat = null;
      replacement.disconnect();
    }
    function expireReveal() {
      const offer = shown;
      const tail = anchor?.tail;
      const idle = anchor && offer?.button.isConnected &&
        Math.abs(body.scrollTop - anchor.scroll) <= 1;
      dismiss();
      if (!idle) return;
      const rect = offer.button.getBoundingClientRect();
      if (!offer.button.contains(document.elementFromPoint(rect.left + rect.width/2,rect.top + rect.height/2))) return;
      late = {...offer, rect, tail, scroll:body.scrollTop};
      replacement.observe(offer.cards,{childList:true});
      timer = setTimeout(forget,60000);
    }
    function dismiss() {
      forget();
      refresh.disconnect();
      notice?.remove();
      highlighted?.classList.remove('at21-updated');
      clearTimeout(timer);
      notice = highlighted = shown = anchor = null;
    }
    function attach(next) {
      const conditions = next.row.querySelector('.room-offer-conditions');
      if (!conditions) return false;
      shown = next;
      highlighted = next.row;
      highlighted.classList.add('at21-updated');
      conditions.append(notice);
      return true;
    }
    function explain(old, next) {
      if (!dialog.open || !body.querySelector('.hotel-room-cards')) return;
      const same = old && next && next.key === old.key && next.room === old.room;
      notice = document.createElement('div');
      notice.className = 'room-update-notice';
      notice.setAttribute('role','status');
      const card = next?.row.closest('.hotel-room-card');
      const grouped = card?.querySelectorAll('.room-offer-choice').length > 1;
      const changedPrice = same && next.price && old.price !== next.price;
      if (grouped && attach(next)) {
        notice.classList.add('at21-inline');
        notice.textContent = !same ? 'Список изменился. Выберите тур ещё раз.' :
          changedPrice ? 'Цена изменилась. Нажмите ещё раз.' :
          'Условия изменились. Нажмите ещё раз.';
        if (same && old.meal && next.meal && old.meal !== next.meal) mealNotice(old.meal,changedPrice);
        // Reveal only the clipped part, once. A later batch must not scroll
        // the hotel back to a message the traveller has already read.
        const area = body.getBoundingClientRect();
        const hint = notice.getBoundingClientRect();
        const nav = body.querySelector('nav [data-action="hotel-section"]')?.closest('nav');
        const top = Math.max(area.top,nav?.getBoundingClientRect().bottom ?? area.top);
        if (hint.bottom > area.bottom) body.scrollTop += Math.ceil(hint.bottom - area.bottom + 4);
        else if (hint.top < top) body.scrollTop -= Math.ceil(top - hint.top + 4);
      } else {
        notice.textContent = !same ? 'Список изменился. Выберите тур ещё раз.' :
          changedPrice ? 'Новая цена тура — ' + next.price.replace(/\s+/gu,'\u00a0') + '. Нажмите ещё раз.' :
          'Условия тура изменились. Проверьте их и нажмите ещё раз.';
        dialog.append(notice);
        const area = body.getBoundingClientRect();
        const box = (grouped ? next.row : card || next?.row)?.getBoundingClientRect();
        const height = notice.offsetHeight;
        const above = box && box.top - height - 8;
        const top = !box ? area.top + 8 : above >= area.top ? above :
          Math.min(box.bottom + 8, area.bottom - height - 8);
        notice.style.top = (top - dialog.getBoundingClientRect().top - dialog.clientTop) + 'px';
        if (same) {
          shown = next;
          highlighted = next.row;
          highlighted.classList.add('at21-updated');
        }
      }
      if (grouped && same && shown) rememberAction(next);
      if (shown) refresh.observe(body,{childList:true,subtree:true,characterData:true});
      timer = setTimeout(dismiss, 5000);
    }
    function reset() {
      press = null;
      dismiss();
    }
    dialog.addEventListener('close',reset);
    window.addEventListener('blur',reset);
    window.addEventListener('resize',forget);
    body.addEventListener('wheel',forget,{passive:true});
    body.addEventListener('change',forget);
    body.addEventListener('scroll',()=>{
      if (mealRepeat && Math.abs(body.scrollTop - mealRepeat.scroll) > 1) mealRepeat = null;
      if (reading && Math.abs(body.scrollTop - reading.saved.scroll) > 1) reading = null;
      if (late && (!late.until || late.updated) && Math.abs(body.scrollTop - late.scroll) > 1) forget();
    },{passive:true});
    window.addEventListener('pointerdown',event=>{
      if (!event.isPrimary) return;
      // Revealing the new meal may leave the other offer, disclosure or space under
      // the finger. Use the actual touch target, including browser hit slop.
      const repeat = mealRepeat;
      mealRepeat = null;
      if (repeat && event.pointerType === 'touch' && event.timeStamp < repeat.until &&
          Math.hypot(event.clientX - repeat.x,event.clientY - repeat.y) <= 12 &&
          Math.abs(body.scrollTop - repeat.scroll) <= 1 && repeat.row === shown?.row &&
          repeat.row.isConnected && repeat.card.contains(event.target)) {
        const target = event.target.closest('button,a,input,label,summary,[data-action]');
        if (!target || target === repeat.displaced || (target === repeat.summary && target.parentElement.open)) {
          press = {repeat:true,id:event.pointerId,x:event.clientX,y:event.clientY,time:event.timeStamp};
          return;
        }
      }
      // Ignore one repeat on the former button if the meal has changed.
      const inside = (point,rect=point?.rect) => rect && event.pointerType === 'touch' && performance.now() < point.until &&
        event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom;
      const stale = anchor?.changed && inside(anchor) && shown.cards.contains(event.target) &&
        body.clientWidth === anchor.width && Math.abs(body.scrollTop - anchor.scroll) <= 1;
      const valid = !late?.updated || (late.updated.isConnected && Math.abs(body.scrollTop-late.scroll) <= 1);
      const previous = valid && (inside(late) || (late?.priceRect && inside(late,late.priceRect))) ? late : null;
      if (stale) anchor = null;
      else reset();
      if (event.pointerType !== 'touch') return;
      const offer = read(event.target);
      // A different tariff has just taken the place of the old button.
      const displaced = previous && previous.cards.contains(event.target) &&
        event.target.closest('.hotel-room-card')?.dataset.room === previous.room &&
        ((offer && offer.key !== previous.key) || event.target.closest('.hotel-room-more > summary'));
      const moved = displaced && findOffer(previous);
      const changedMeal = moved && previous.updated === moved.button ? previous : null;
      const blank = body.contains(event.target) && event.target.closest?.('.hotel-room-cards') &&
        !event.target.closest('button,a,input,label,[data-action]');
      if (offer || blank || stale || moved) press = {offer, stale, moved, changedMeal, id:event.pointerId, x:event.clientX, y:event.clientY, time:event.timeStamp};
    },{capture:true,passive:true});
    window.addEventListener('pointerup',event=>{
      if (event.pointerId === press?.id) press.time = event.timeStamp;
    },true);
    window.addEventListener('pointercancel',event=>{
      if (event.pointerId === press?.id) reset();
    },true);
    window.addEventListener('click',event=>{
      if (!press || !event.isTrusted || !event.detail) return;
      // Older compatibility clicks are MouseEvents without a pointer ID.
      if (event.pointerType) {
        if (event.pointerType !== 'touch' || event.pointerId !== press.id) return;
      } else if (event.timeStamp - press.time > 1500 ||
          Math.hypot(event.clientX - press.x,event.clientY - press.y) > 24) return;
      const {offer:old, stale, moved, changedMeal, repeat, x, y} = press;
      press = null;
      const next = read(event.target);
      if (!repeat && !stale && !moved && ((!old && !next) || sameOffer(old,next))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (repeat) return;
      if (stale) {
        // The repeat can hit an unrelated row or its disclosure. Keep the
        // explanation on the row whose meal changed, never on the neighbour.
        if (notice) notice.textContent = 'Проверьте новое питание и выберите тур.';
        return;
      }
      if (moved) {
        // Point back to the original offer, not the row that replaced it.
        const current = findOffer(moved);
        if (changedMeal && current?.button === changedMeal.updated && sameOffer(current,moved)) {
          explain(changedMeal,current);
          // Bring meal, amount and explanation below the sticky section tabs.
          const top = Math.max(body.getBoundingClientRect().top,
            body.querySelector('.hotel-section-nav')?.getBoundingClientRect().bottom || 0);
          const delta = current.row.getBoundingClientRect().top - top - 8;
          if (delta < 0) body.scrollTop += Math.floor(delta);
          // Start at the reveal, even if the original click was queued.
          const card = current.row.closest('.hotel-room-card');
          if (card && shown === current) {
            mealRepeat = {card,row:current.row,scroll:body.scrollTop,x,y,until:performance.now()+400,
              displaced:old?.button,summary:card.querySelector('.hotel-room-more[open] > summary')};
          }
        } else explain(null,current?.button.getClientRects().length ? current : next);
        return;
      }
      explain(old,next);
    },true);
    return restoreRoomReturn;
  }
  // Docking the quote can cover the field being read even as the viewport
  // grows. Record only the scroll geometry, and inspect controls once per move.
  function followApplication(body, dialog) {
    // Opening a long, unparsed summary can remove several screens above
    // the tap. Keep the disclosure and the start of the route in view.
    const revealFirst = (details, desktop)=>{
      if (!details.matches('.summary-flight-details[open]') ||
          !dialog.matches('.application-dialog[open]') || !dialog.querySelector('.anex-application-price')) return;
      const title = details.querySelector(':scope > summary:has(> .selected-flight-summary)');
      if (!title) return;
      const view = body.getBoundingClientRect();
      const delta = title.getBoundingClientRect().top - view.top;
      if (delta < 0) {
        if (!desktop) body.scrollTop += delta;
        return;
      }
      // Reveal only the missing part of the first flight, keeping the title.
      const first = details.querySelector(':scope > p.at21-leg > .at21-segment');
      if (!first || (window.visualViewport?.scale || 1) > 1.01) return;
      const hidden = first.getBoundingClientRect().bottom - view.bottom;
      if (hidden > 0) body.scrollTop += Math.min(Math.floor(delta), Math.ceil(hidden));
    };
    body.addEventListener('toggle',event=>{
      if (innerWidth <= 760) revealFirst(event.target,false);
    },true);
    // Desktop starts expanded and shares scroll with the contact form.
    // Wait for native disclosure only on a user's explicit reopen.
    body.addEventListener('click',event=>{
      if (innerWidth <= 760 || !event.isTrusted || event.button !== 0 || event.detail < 1) return;
      const title = event.target.closest('.summary-flight-details:not([open]) > summary');
      if (!title) return;
      const details = title.parentElement, top = body.scrollTop, width = innerWidth;
      requestAnimationFrame(()=>{
        if (event.defaultPrevented || width !== innerWidth || top !== body.scrollTop ||
            !body.contains(details) || title.parentElement !== details ||
            (body.contains(document.activeElement) && !title.contains(document.activeElement))) return;
        revealFirst(details,true);
      });
    },true);
    let reading, docked;
    const sameView = width => dialog.matches('.application-dialog[open]') &&
      innerWidth === width && (window.visualViewport?.scale || 1) <= 1.01;
    // The built-in guard keeps the input in view. Include the format hint
    // only if the entire group fits, without moving a scrolled-away field.
    function revealPhoneHint(width, previousHeight, restoreLabel = false) {
      const phone = document.activeElement;
      if (!sameView(width) || !body.contains(phone) ||
          !phone.matches('input[name="phone"][aria-describedby~="prototype-phone-hint"]') ||
          !dialog.querySelector('.anex-application-price')) return;
      const label = phone.closest('label');
      const hint = body.querySelector('#prototype-phone-hint');
      if (!label || !hint || !hint.getClientRects().length) return;
      const view = body.getBoundingClientRect();
      const top = label.getBoundingClientRect().top;
      const bottom = hint.getBoundingClientRect().bottom;
      // A shallow form can fit only the input. On expansion or rotation,
      // restore its label only at the host field guard's 8px inset.
      if (restoreLabel) {
        const input = phone.getBoundingClientRect();
        const inset = input.top - view.top;
        if (top < view.top && Math.abs(inset - 8) <= 1 &&
            input.bottom - top <= view.height - 16) {
          body.scrollTop -= Math.ceil(view.top - top + 8);
        }
        return;
      }
      if (top < view.top || bottom <= view.bottom || bottom - top > view.height - 16) return;
      if (previousHeight != null) {
        if (phone.getBoundingClientRect().bottom > view.top + previousHeight + 1) return;
      } else if (top >= view.bottom || !dialog.querySelector('#modal-footer .anex-application-price')) return;
      body.scrollTop += Math.ceil(bottom - view.bottom + 8);
    }
    let lastWidth = innerWidth, lastHeight = innerHeight;
    window.addEventListener('resize',()=>{
      if (innerWidth > 760 && innerHeight < lastHeight) revealPhoneHint(lastWidth);
      lastWidth = innerWidth;
      lastHeight = innerHeight;
    });
    // On phones the visible viewport may shrink without a window resize.
    // Measure the actual scroll area after the price moves into or out of it.
    if (window.ResizeObserver) {
      let width = innerWidth, height = 0;
      new ResizeObserver(()=>{
        const next = body.clientHeight;
        if (height > 0 && next > 0 && (next > height || width !== innerWidth)) {
          revealPhoneHint(innerWidth,height,true);
        }
        else if (innerWidth <= 760 && next > 0 && next < height) revealPhoneHint(width,height);
        width = innerWidth;
        height = next;
      }).observe(body);
    }
    const current = width => sameView(width) && !body.contains(document.activeElement);
    body.addEventListener('scroll',()=>{
      reading = null;
      if (docked && body.scrollTop !== docked.top) docked = null;
      if (innerWidth > 760 || !dialog.matches('.application-dialog[open]')) return;
      const price = body.lastElementChild;
      if (price?.matches('.anex-application-price') && body.scrollTop > 0) {
        const top = body.scrollTop, height = body.clientHeight;
        reading = {price,top,height,width:innerWidth,end:Math.abs(body.scrollHeight-height-top)<=1};
      }
    },{passive:true});
    return records=>{
      // Only resume an already read total. Reaching the last form field
      // while the price is pinned does not mean the user read the warning.
      if (docked && records.some(r=>r.target===body)) {
        const {price,top,width} = docked;
        docked = null;
        if (current(width) && body.scrollTop === top && body.lastElementChild === price) {
          const warning = price.querySelector('.anex-budget-warning');
          const bounds = body.getBoundingClientRect();
          if (warning && price.getBoundingClientRect().height <= bounds.height &&
              warning.getBoundingClientRect().bottom > bounds.bottom) body.scrollTop = body.scrollHeight;
        }
      }
      if (!reading || !records.some(r=>r.target===body && [...r.removedNodes].includes(reading.price))) return;
      const {price,top,height,width,end} = reading;
      reading = null;
      if (!sameView(width) || price.parentElement?.id !== 'modal-footer' || !dialog.contains(price)) return;
      // A tap leaves focus on the disclosure while the user scrolls through
      // the itinerary. Protect only a previously visible flight near the
      // middle of the reading area that the newly pinned quote would cover.
      const focus = document.activeElement;
      const summary = '.summary-flight-details[open]';
      if (!end && body.scrollTop === top && (!body.contains(focus) || focus.matches(summary+' > summary'))) {
        const view = body.getBoundingClientRect();
        if (view.height < height) {
          for (const leg of body.querySelectorAll(summary+' > p.at21-leg > .at21-segment')) {
            const rect = leg.getBoundingClientRect();
            const center = rect.top + rect.height / 2 - view.top;
            if (rect.height <= view.height && rect.top >= view.top && rect.bottom <= view.top + height &&
                Math.abs(center - height / 2) <= height / 5 && center > view.height) {
              body.scrollTop += Math.ceil(rect.bottom - view.bottom);
              return;
            }
          }
        }
      }
      if (!current(width)) return;
      // Moving the total can clamp scrollTop. Remember the new position
      // before the field guard rejects that clamp as a changed scroll.
      if (end && price.querySelector('.anex-budget-warning')) {
        const limit = Math.max(0,body.scrollHeight-body.clientHeight);
        if (Math.abs(body.scrollTop-Math.min(top,limit))<=1) docked = {price,top:body.scrollTop,width};
        return;
      }
      if (body.scrollTop !== top) return;
      const view = body.getBoundingClientRect();
      if (view.height >= height) return;
      let best, distance = height / 6;
      for (const field of body.querySelectorAll('input[name="name"],input[name="phone"],textarea[name="comment"],input[name="consent"]')) {
        const rect = field.getBoundingClientRect();
        if (!rect.height || rect.top < view.top || rect.bottom > view.top + height) continue;
        const center = rect.top + rect.height / 2 - view.top;
        const delta = Math.abs(center - height / 2);
        if (delta < distance) {
          best = {field,center,rect};
          distance = delta;
        }
      }
      if (best && best.rect.bottom > view.bottom && best.rect.height <= view.height) {
        // Keep the optional comment's label with the field when possible.
        // For a manually enlarged field, preserve its lower edge first.
        const label = best.field.matches('textarea[name="comment"]') && best.field.closest('label');
        const top = label && label.getBoundingClientRect().top;
        if (label && top >= view.top && top < best.rect.top) {
          const center = (top + best.rect.bottom - view.top - view.bottom) / 2;
          body.scrollTop += Math.max(center, Math.ceil(best.rect.bottom - view.bottom));
        } else {
          body.scrollTop += best.center - view.height / 2;
        }
      }
    };
  }

  function mount() {
    const body = document.getElementById('modal-body');
    if (!body) return;
    const dialog = body.closest('dialog');
    const restoreField = dialog && followApplication(body,dialog);
    const restoreRoom = dialog && guardRoomTouches(body,dialog);
    // Measurements are local to one layout and route filter.
    const resetTail = ()=>dialog?.querySelector('.footer-total.at21-tail')?.classList.remove('at21-tail');
    window.addEventListener('resize',resetTail);
    body.addEventListener('change',resetTail);
    const captureViewport = dialog && followViewport(body,dialog);
    const refreshRoom = dialog && followSelectedRoom(body,dialog);
    // A user can read other pairs during the request. Sample only while the
    // pending list is mounted and consume the point on its immediate replacement.
    let pending = null;
    function trackReading() {
      if (!pending?.list.isConnected) return;
      pending.point = listPoint(body);
      rememberTail(body,pending.point);
      rememberReadingRow(body,pending.point);
    }
    body.addEventListener('scroll',trackReading,{passive:true});
    // A click on the lower leg can focus an offscreen radio and centre it
    // before change fires. Reveal just the row header before native activation.
    body.addEventListener('click',event=>{
      if (!event.detail || event.defaultPrevented) return;
      const label = event.target.closest('label.anex-pair-option');
      const radio = label?.control;
      if (!radio || radio === event.target ||
          !radio.matches('input[type="radio"][name="anex-package-choice"]:enabled')) return;
      const box = body.getBoundingClientRect();
      const rect = radio.getBoundingClientRect();
      if (rect.height && rect.bottom <= box.top) {
        const row = label.getBoundingClientRect();
        if (row.bottom <= box.top) return;
        const leg = event.target.closest('.anex-package-leg')?.getBoundingClientRect();
        const caption = label.querySelector('.flight-option-caption');
        // When the tapped flight cannot fit under the original heading,
        // keep the actual controls in their own columns above the flight.
        if (leg && caption && leg.bottom - row.top > box.height &&
            pickers.has(label.closest('.anex-package-options'))) {
          pinHeading(label,body);
          const start = box.top + caption.offsetHeight + 12;
          const end = box.bottom - leg.height;
          if (start <= end) body.scrollTop += leg.top - Math.max(start, Math.min(end,leg.top));
          else if (event.clientY < start) body.scrollTop += event.clientY - start;
          return;
        }
        body.scrollTop += row.top - box.top;
      }
    });
    body.addEventListener('change',event=>{
      trackReading();
      // Selecting a radio can itself start a synchronous quote. The list
      // filter has already run, but the host has not replaced the rows yet.
      if (event.target.matches('input[type="radio"][name="anex-package-choice"]:checked:enabled')) {
        // Manual selection changes the radio without rebuilding the footer.
        const note = dialog?.querySelector('.footer-total .at21-choice-note');
        const button = dialog?.querySelector('#modal-footer [data-action="anex-package-calculate"]:enabled');
        if (note && button && dialog.open && dialog.dataset.quoteExpired !== '1') {
          choiceNote(body, note, button);
        }
        for (const row of body.querySelectorAll('.at21-reading')) {
          if (row.contains(event.target)) continue;
          row.classList.remove('at21-reading');
          row.style.removeProperty('--at21-inset');
        }
        rememberList(body,'radio');
      }
    });
    dialog?.addEventListener('close',()=>{
      savedFilter=null;
      pending=null;
      body.classList.remove('at21-pricing');
    });
    dialog?.addEventListener('click',event=>{
      if (event.target.closest('[data-action="anex-package-calculate"]:enabled')) rememberList(body,'calculate');
      // Return to results can close the dialog before the history traversal.
      if (event.target.closest('#modal-back,[data-action="close-modal"],[data-action="return-to-results"]')) {
        rememberList(body);
      }
    },true);
    dialog?.addEventListener('keydown',event=>{
      if (event.key==='Escape') rememberList(body);
    },true);
    // The app consumes popstate before this overlay. Capture the old dialog
    // at traversal start, without intercepting navigation or writing history.
    window.navigation?.addEventListener('navigate',event=>{
      if (event.navigationType==='traverse') rememberList(body);
    });
    // Search3 replaces the contents of #modal-body on every quote or dialog change.
    // Observe just this boundary, never the whole search results tree.
    new MutationObserver(records=>{
      restoreField?.(records);
      // A pressed room can stay connected while a sibling disappears.
      const roomsChanged = records.some(r=>r.target.matches?.('.hotel-room-cards'));
      if (!roomsChanged && !records.some(r=>r.target===body || [...r.addedNodes].some(n=>n.nodeType===1&&
        (n.matches('.room-offer-list,.anex-pair-option,.room-offer-choice')||n.querySelector('.room-offer-list,.anex-pair-option'))))) return;
      if (pending && !pending.list.isConnected) {
        const {point} = pending;
        const next = body.querySelector('.anex-package-options');
        // The pending view may have been scrolled while waiting. Keep only
        // the latest visible row when the price arrives in the same list.
        if (next && point?.choice && point.anchor && !point.byRow &&
            dialog?.querySelector('#modal-footer [data-action="anex-application-preview"]')) {
          replacementPoints.set(next,{...point,automatic:true,calculating:true,focused:false});
        } else captureFailure(body,point);
      }
      pending = null;
      body.classList.remove('at21-pricing');
      drawInPlace(body);
      if (refreshRoom) refreshRoom(roomsChanged);
      restoreRoom?.();
      if (captureViewport) queueMicrotask(captureViewport);
      const list = body.querySelector('.anex-package-options');
      if (list && dialog?.querySelector('#modal-footer .at21-calculating:disabled')) {
        body.classList.add('at21-pricing');
        pending = {list};
        queueMicrotask(trackReading);
      }
    }).observe(body, {childList:true,subtree:true});
    draw(body);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true});
  else mount();
})();
