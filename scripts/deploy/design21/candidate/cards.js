/* Preserve the reader's position during progressive results. Never change
   ranking, the displayed inventory, data or the focus owned by the page. */
(() => {
  'use strict';
  const cards = document.getElementById('cards');
  if (!cards || !window.ResizeObserver) return;
  // ANEX keeps its calculation separately. The generic fallback cannot
  // distinguish an unselected flight from a quote the user can reopen.
  const selection = '.current-card-selection[data-selected-key^="anex%3A"]';
  const pricePanels = selection + ', .current-card-selection[data-selected-key^="tourvisor%3A"]';
  // The entry price covers the hotel's matching tours. It can equal the
  // selection, even with different meals. Leave special warnings intact.
  const restoreCaption = new WeakMap();
  function describeHotelPrice(panel) {
    const card = panel.parentElement;
    if (!card) return;
    // Filtering can leave one matching tour alongside a saved one.
    // Only the saved panel knows whether it was excluded.
    const excluded = panel.querySelector('.card-selection-filter-note');
    const variants = panel.matches(selection) && card.querySelector(':scope > .hotel-more.has-variants');
    if (!variants && !excluded) return;
    const label = card.querySelector(':scope > .hotel-price > .starting-price > span');
    if (label?.childNodes.length !== 1 || label.firstChild.nodeType !== Node.TEXT_NODE) return;
    const text = label.firstChild;
    const original = text.data;
    const guests = /^За (\d+ взр\.(?: \+ \d+ реб\.)?) · весь тур$/.exec(original);
    if (!guests) return;
    // Equal amounts or room names need not mean the same tour. Only
    // distinguish it when the terms and the price button agree.
    const minimum = card.querySelector(':scope > .card-minimum-offer')?.dataset.minimumKey;
    const entry = card.querySelector(':scope > .hotel-price > [data-card-entry="true"][data-action="offer"]');
    const other = minimum && minimum === entry?.dataset.key && minimum !== panel.dataset.selectedKey;
    if (!variants && !other) return;
    const caption = (other ? 'Другой тур' : 'Туры в отель') + ' · ' + guests[1].replace(' + ', ', ');
    text.data = caption;
    // The host can remove just the selection, keeping the rest of the card.
    restoreCaption.set(panel, () => {
      if (text.data === caption) text.data = original;
    });
  }

  function describeSelection(panel) {
    const button = panel.querySelector('[data-card-selection="true"][data-action="offer"]');
    if (button?.dataset.key !== panel.dataset.selectedKey) return;
    describeHotelPrice(panel);
    // The heading already has a flex gap. A literal separator would
    // start a new line when the hotel wraps below the selection label.
    const hotel = panel.querySelector('.card-selection-copy > strong > .card-selection-hotel');
    if (hotel?.childNodes.length === 1 && hotel.firstChild.nodeType === Node.TEXT_NODE &&
        hotel.firstChild.data.startsWith('· ')) {
      hotel.firstChild.deleteData(0, 2);
    }
    if (!panel.matches(selection)) return;
    // The search amount can coexist with a different quote in the dialog.
    // Only clarify the two generic labels. Keep specific statuses intact.
    const price = panel.querySelector('.card-selection-price');
    const caption = price?.querySelector(':scope > span');
    const status = price?.querySelector(':scope > small');
    if (caption?.textContent === 'Цена и условия требуют проверки' &&
        status?.textContent === 'Цена из выдачи · требует проверки' &&
        !caption.childElementCount && !status.childElementCount &&
        price.querySelector(':scope > strong')?.textContent.includes('₽')) {
      price.classList.add('at21-search-price');
      caption.textContent = 'Цена из поиска';
      status.textContent = 'Проверка цены и условий — в\u00a0деталях';
    }
    const line = panel.querySelector('.card-selection-trip > p:last-child');
    if (line && !line.childElementCount && line.textContent === 'Рейс пока не выбран') {
      line.textContent = 'Перелёт — в деталях тура';
    }
  }

  // Filter changes take the reader back to the results heading. A saved
  // tour can still be present much further down, beside a matching offer.
  // Keep navigation outside the host's replaceable filter chips.
  function excludedSelection() {
    const panels = cards.querySelectorAll(':scope > article.hotel-card > .current-card-selection');
    if (panels.length !== 1) return;
    const panel = panels[0];
    if (!panel.matches(pricePanels) || !panel.parentElement.matches('.hotel-card ~ .hotel-card') ||
        !panel.querySelector('.card-selection-filter-note')) return;
    const action = panel.querySelector('[data-card-selection="true"][data-action="offer"]');
    if (action?.dataset.key === panel.dataset.selectedKey) return panel;
  }

  let shortcut;
  function syncShortcut() {
    const panel = excludedSelection();
    if (!panel) {
      shortcut?.remove();
      shortcut = null;
      return;
    }
    if (shortcut) return;
    shortcut = document.createElement('div');
    shortcut.className = 'at21-jump-selection';
    const label = document.createElement('span');
    label.textContent = 'Выбранный тур не подходит под фильтры';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'К выбору ↓';
    button.addEventListener('click', () => {
      if (document.querySelector('dialog[open], #filter-panel.open')) return;
      // Re-read the live selection after sorting or refreshing the list.
      const current = excludedSelection();
      if (!current || !current.offsetHeight) return;
      // With large text the title can fill the screen. Keep the warning
      // and the action together between the search header and bottom bar.
      if (current.offsetHeight + 160 > innerHeight) {
        const note = current.querySelector('.card-selection-filter-note').getBoundingClientRect();
        const action = current.querySelector('[data-card-selection="true"]').getBoundingClientRect();
        const top = Math.min(note.top, action.top);
        const bottom = Math.max(note.bottom, action.bottom);
        window.scrollBy({top:(top + bottom - innerHeight) / 2, behavior:'instant'});
      } else {
        current.scrollIntoView({block:'center', behavior:'instant'});
      }
    });
    shortcut.append(label, button);
    cards.before(shortcut);
  }

  // On "more", the host can rebuild edited cards from the markup cached
  // before the dialog opened. Keep the live panel for this append only.
  // A full render caches the first selection with the hotel. A later
  // selection-only render changes just the panel. Remember the original
  // before decorating it, for comparison only, never for insertion.
  const initialSelection = new WeakMap();
  function rememberCard(card) {
    if (card.nodeType !== 1 || !card.matches('article.hotel-card') || initialSelection.has(card)) return;
    const panel = card.firstElementChild;
    initialSelection.set(card, panel?.matches(pricePanels) ? panel.outerHTML : null);
  }

  let pendingAppend;
  cards.addEventListener('click', event => {
    const more = event.target.closest('[data-action="more-cards"]');
    if (!more || more !== cards.lastElementChild) return;
    const panels = cards.querySelectorAll('.current-card-selection');
    if (panels.length !== 1 || !panels[0].matches(pricePanels)) return;
    const panel = panels[0];
    const old = panel.parentElement;
    const prefix = Array.from(cards.children).slice(0, -1);
    const index = prefix.indexOf(old);
    if (index < 0 || !old.matches('article.hotel-card[data-hotel-id]') ||
        old.id !== 'hotel-' + old.dataset.hotelId) return;
    const attempt = {more, prefix, index, panel, key:panel.dataset.selectedKey,
      y:scrollY, height:panel.getBoundingClientRect().height,
      url:location.href, sort:document.getElementById('sort')?.value};
    pendingAppend = attempt;
    setTimeout(() => {
      if (pendingAppend === attempt) pendingAppend = null;
    }, 0);
  }, true);

  function keepSelectionOnAppend(records) {
    if (!pendingAppend) return;
    const {more, prefix, index, panel, key, url, sort, y, height} = pendingAppend;
    pendingAppend = null;
    const old = prefix[index];
    const current = Array.from(cards.children);
    const next = current[index];
    const removed = records.some(r => r.target === cards && r.removedNodes[0] === more);
    if (!removed || more.isConnected || url !== location.href ||
        sort !== document.getElementById('sort')?.value ||
        panel.parentElement !== old || panel.dataset.selectedKey !== key ||
        panel.querySelector('[data-card-selection="true"][data-action="offer"]')?.dataset.key !== key ||
        !current[prefix.length]?.matches('article.hotel-card') ||
        prefix.some((card, i) => !card.id || card.id !== current[i].id)) return;

    const entry = card => card.querySelector(':scope > .hotel-price > [data-card-entry="true"]')?.dataset.key;
    const minimum = card => card.querySelector(':scope > .card-minimum-offer')?.dataset.minimumKey;
    const price = card => card.querySelector(':scope > .hotel-price .starting-price strong')?.textContent;
    const terms = card => card.querySelector(':scope > .hotel-price .price-trip-summary')?.textContent;
    function matchingReplacement(before, after) {
      return before && !before.isConnected && before.matches('article.hotel-card[data-hotel-id]') &&
        before.id === 'hotel-' + before.dataset.hotelId &&
        after.matches('article.hotel-card') && after.dataset.hotelId === before.dataset.hotelId &&
        current.filter(card => card.id === before.id).length === 1 &&
        records.some(r => r.target === cards && r.removedNodes.length === 1 && r.addedNodes.length === 1 &&
          r.removedNodes[0] === before && r.addedNodes[0] === after) &&
        entry(before) && price(before) && entry(before) === entry(after) && price(before) === price(after) &&
        minimum(before) === minimum(after) && terms(before) === terms(after);
    }
    if (!matchingReplacement(old, next)) return;
    const panels = cards.querySelectorAll('.current-card-selection');
    const replay = panels[0];
    // More can also rebuild the previous hotel after a switch. Only
    // discard its exact original panel if both replacements are proven.
    if (replay) {
      const owner = replay.parentElement;
      const previous = prefix[current.indexOf(owner)];
      if (panels.length !== 1 || replay !== owner.firstElementChild ||
          replay.dataset.selectedKey === key || replay.outerHTML !== initialSelection.get(previous) ||
          replay.querySelector('[data-card-selection="true"][data-action="offer"]')?.dataset.key !==
            replay.dataset.selectedKey) return;
      if (owner !== next && (!matchingReplacement(previous, owner) ||
          previous.querySelector('.current-card-selection'))) return;
      replay.remove();
    }
    // The old photo and rating carried the matching space for this offset.
    // Use normal flow on the new card, whose gallery may have changed.
    if (panel.classList.contains('at21-above-photo')) {
      resetPhotoAction(panel);
      if (placed?.panel === panel) {
        placed.above = false;
        placed.fit = null;
      }
    }
    next.prepend(panel);
    // Focusing the first appended hotel forces layout while the panel is
    // missing. Undo only a synchronous upward clamp within its height.
    if (scrollY < y && y - scrollY <= height + 1) {
      window.scrollTo({top:y, behavior:'instant'});
    }
  }

  // Results can replace whole cards or just the selection on dialog close.
  let placed;
  for (const card of cards.children) rememberCard(card);
  cards.querySelectorAll(pricePanels).forEach(describeSelection);
  syncShortcut();
  new MutationObserver(records => {
    for (const record of records) {
      if (record.target === cards) record.addedNodes.forEach(rememberCard);
    }
    keepSelectionOnAppend(records);
    for (const record of records) {
      for (const node of record.removedNodes) {
        restoreCaption.get(node)?.();
        restoreCaption.delete(node);
      }
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches(pricePanels)) describeSelection(node);
        else if (node.matches('article.hotel-card')) node.querySelectorAll(pricePanels).forEach(describeSelection);
      }
    }
    syncShortcut();
    // A gallery close rebuilds the selection without another offer click.
    // Carry the layout only across a replacement in this mutation batch.
    if (placed && !cards.contains(placed.panel)) {
      const previous = placed;
      const {panel, anchor} = previous;
      if (previous.bar) summary.classList.remove('at21-brief');
      placed = null;
      if ((previous.captionOnly || panel.classList.contains('at21-resume')) &&
          panel.dataset.selectedKey === anchor.key) {
        placeResume(anchor, previous);
      }
    }
  }).observe(cards, {childList:true, subtree:true});

  const mobile = matchMedia('(max-width:760px)');
  // On narrow screens a wrapped summary can be taller than half its
  // width. Use its aspect ratio so hiding browser chrome won't pin it
  // back over the selection. Mobile results also have an edit action below.
  const summary = document.getElementById('compact-search');
  if (summary) {
    new ResizeObserver(() => {
      const height = summary.offsetHeight;
      summary.classList.toggle('at21-tall', mobile.matches && height > summary.offsetWidth / 2);
      // A route or font can wrap without a scroll or window resize.
      const filters = document.getElementById('filter-panel');
      if (filters) filters.style.setProperty('--at21-summary-height', height + 'px');
      refitAbovePhoto();
    }).observe(summary);
  }

  let opened, returned;
  let prior, lastY = scrollY, lastMove = -Infinity;
  // Never start a correction during a swipe. Our own instant scroll can also
  // emit a scroll event between two profile batches, so remember its destination.
  window.addEventListener('scroll', () => {
    if (lastY === scrollY) return;
    lastY = scrollY;
    lastMove = performance.now();
    // On a width change the browser may anchor the hotel before resize fires.
    // Let refitAbovePhoto check the edge of the selection in that case.
    if (placed?.fit && placed.anchor.width === innerWidth && scrollY !== placed.fit.scroll) {
      const {panel, fit} = placed;
      if (fit.single && Math.abs(panel.getBoundingClientRect().bottom - fit.edge) <= 1) fit.scroll = scrollY;
      else placed.fit = null;
    }
    if (placed?.above && placed.anchor.width === innerWidth) placed.above.onScroll?.();
    if (placed?.bar) {
      const rect = placed.action.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= placed.bar || placed.anchor.url !== location.search) restoreBar();
    }
    // Native anchoring may change scrollY after resize while leaving the
    // panel exactly where it was. Only release it if the reader moved.
    if (returned?.desktop && returned.width === innerWidth) {
      const box = selectedBox(returned);
      if (!box || Math.abs(box.rect.top - returned.currentTop) > 1) returned = null;
    }
  }, {passive:true});

  // The host restores the card's old Y on popstate. After rotation the
  // selection can fall outside the viewport in either direction.
  const landscape = matchMedia('(orientation: landscape)');
  cards.addEventListener('click', event => {
    const entry = event.target.closest('[data-card-entry="true"], [data-card-selection="true"]')
      ?.closest('article.hotel-card');
    if (placed?.bar && entry && entry.id !== placed.anchor.id) restoreBar();
    if (entry) {
      opened = {id:entry.id, url:location.search, width:innerWidth, entry:true};
      return;
    }
    const button = event.target.closest('[data-action="hotel-details"], [data-action="all-offers"]');
    const card = button?.closest('article.hotel-card');
    const wide = landscape.matches;
    const list = button?.dataset.action === 'all-offers'
      ? {width:innerWidth, size:parseFloat(getComputedStyle(document.documentElement).fontSize)} : null;
    if (card && !mobile.matches && matchMedia('(pointer: fine)').matches) {
      opened = {id:card.id, url:location.search, desktop:true, list};
      return;
    }
    // Landscape phones can use the desktop layout. Require touch input
    // there and a mobile portrait viewport on return.
    opened = card && (wide ? matchMedia('(pointer: coarse)').matches : mobile.matches)
      ? {id:card.id, url:location.search, width:innerWidth, wide, list} : null;
  }, true);

  // The standard header can return as soon as it no longer covers the action.
  function restoreBar() {
    summary.classList.remove('at21-brief');
    placed.bar = 0;
  }

  // A mobile header can scroll away only if editing is still available below.
  function canReleaseBar() {
    return mobile.matches && summary?.matches('body.mobile-results > .compact-search') &&
      getComputedStyle(summary).position === 'sticky' &&
      !!document.querySelector('.mobile-bottom [data-action="top"]')?.offsetHeight;
  }

  function tryBrief(top, actionTop, previousBar) {
    if (mobile.matches ? !canReleaseBar() :
        !summary?.classList.contains('compact-search') || getComputedStyle(summary).position !== 'fixed') return 0;
    summary.classList.add('at21-brief');
    if ((previousBar && mobile.matches) || summary.getBoundingClientRect().bottom <= actionTop) return previousBar || top;
    summary.classList.remove('at21-brief');
    return 0;
  }

  const restoreAction = new WeakMap();
  function resetPhotoAction(panel) {
    panel.classList.remove('at21-above-photo', 'at21-cropped');
    restoreAction.get(panel)?.();
    restoreAction.delete(panel);
  }

  // The selected room may be offscreen while a different meal is visible
  // beside the photo. Confirm the split against the button's own description:
  // a room name may itself contain the separator.
  function distinctMeal(panel, action) {
    const minimum = panel.parentElement.querySelector(':scope > .card-minimum-offer');
    const other = minimum?.querySelector('.card-meal-line > span')?.textContent;
    const text = action.firstChild;
    if (!other || !minimum.dataset.minimumKey || minimum.dataset.minimumKey === action.dataset.key ||
        action.dataset.key !== panel.dataset.selectedKey || text?.nodeType !== Node.TEXT_NODE ||
        text.data.trim() !== 'Продолжить выбор') return;
    const copy = panel.querySelector('.card-selection-copy > p')?.textContent;
    const date = panel.querySelector('.card-selection-trip > p:first-child')?.textContent.split(' → ')[0];
    const label = action.getAttribute('aria-label');
    if (!copy || !date || !label) return;
    const split = copy.lastIndexOf(' · ');
    if (split <= 0) return;
    const meal = copy.slice(split + 3);
    if (!meal || meal === other || !label.endsWith(', ' + copy.slice(0, split) + ', ' + meal + ', ' + date)) return;
    return meal;
  }

  function showSelectedMeal(panel, action, rect) {
    const meal = distinctMeal(panel, action);
    if (!meal) return;
    const text = action.firstChild;
    const original = text.data;
    const caption = 'Продолжить ' + meal.replace(/ /g, '\u00a0') + ' ';
    text.data = caption;
    const after = action.getBoundingClientRect();
    if (after.height !== rect.height || after.width !== rect.width ||
        action.scrollWidth > action.clientWidth || action.scrollHeight > action.clientHeight) {
      text.data = original;
      return;
    }
    restoreAction.set(panel, () => {
      if (text.data === caption) text.data = original;
    });
  }

  // On phones a sticky header can hide the selected terms while a
  // different meal is visible below the photo. Keep both facts on one line.
  function showHiddenMeal(panel, action, top, bottom, onPrice = false) {
    if (!mobile.matches) return false;
    const hint = panel.querySelector(onPrice ? ':scope > .at21-search-price > span' : '.card-selection-trip > p:last-child');
    const original = onPrice ? 'Цена из поиска' : 'Перелёт — в деталях тура';
    if (hint?.childNodes.length !== 1 || hint.firstChild.data !== original) return false;
    const meal = distinctMeal(panel, action);
    const copy = panel.querySelector('.card-selection-copy > p')?.getBoundingClientRect();
    if (!meal || !copy?.height || copy.bottom > top) return false;
    const before = hint.getBoundingClientRect();
    if (!before.height || before.top < top || before.bottom > bottom) return false;
    const text = hint.firstChild;
    const caption = onPrice ? original + ' · ' + meal : meal + ' · ' + original;
    text.data = caption;
    const after = hint.getBoundingClientRect();
    if (after.height !== before.height || after.width !== before.width ||
        after.height > parseFloat(getComputedStyle(hint).lineHeight) + 1 || hint.scrollWidth > hint.clientWidth) {
      text.data = original;
      return false;
    }
    restoreAction.set(panel, () => {
      if (text.data === caption) text.data = original;
    });
    return true;
  }

  // If even the compact header covers the last row, use the space above
  // a tall desktop photo. Never cover the image controls or grow the card.
  function abovePhoto(panel, action, top, bottom, preferredTop) {
    if (mobile.matches || !top || !summary?.matches('.compact-search') ||
        getComputedStyle(summary).position !== 'fixed' ||
        panel.parentElement.matches('.compact-gallery')) return false;
    const photos = panel.nextElementSibling;
    if (!photos?.matches('.hotel-photos')) return false;
    const missing = photos.classList.contains('photo-unavailable');
    if (missing !== panel.parentElement.classList.contains('no-hotel-photo')) return false;
    const image = photos.querySelector(':scope > .hotel-image-wrap');
    if (!image) return false;
    const frame = image.getBoundingClientRect();
    const button = action.getBoundingClientRect();
    const covered = Math.max(0, top - frame.top);
    const spare = Math.min(frame.height - 200, bottom - frame.top) - covered - button.height - 16;
    // A tall photo may start above the viewport. Its hidden portion is
    // already included in covered. Keep placeholders and narrow layouts unchanged.
    if (frame.top < 0 && (missing || innerWidth <= 1100)) return false;
    if (frame.width < button.width + 16 || spare < 0) return false;
    // On a blank placeholder, allow a small scroll before the header reaches
    // the action. Keep the full image area available on real galleries.
    const extra = preferredTop == null ? (missing ? button.height : 0) : preferredTop - frame.top - covered - 8;
    const gap = covered + Math.min(spare, Math.max(0, extra));
    const space = gap + button.height + 16;
    // The score shares the heading row with the hotel name. Only borrow
    // empty space in this column, without making the row taller.
    const score = panel.parentElement.querySelector(':scope > .hotel-info-top > .rating-block');
    if (score?.previousElementSibling) {
      const badge = score.getBoundingClientRect();
      const room = score.previousElementSibling.getBoundingClientRect().bottom - badge.bottom;
      const offset = Math.max(0, Math.min(room, top + 8 - badge.top));
      score.style.setProperty('--at21-score-offset', offset + 'px');
    }
    photos.style.setProperty('--at21-space', space + 'px');
    panel.style.setProperty('--at21-x', (frame.left + (frame.width - button.width) / 2 - button.left) + 'px');
    const offset = frame.top + gap + 8 - button.top;
    panel.style.setProperty('--at21-y', offset + 'px');
    panel.classList.toggle('at21-cropped', covered > 0 && !missing && innerWidth > 1100);
    panel.classList.add('at21-above-photo');
    const after = image.getBoundingClientRect();
    const placedButton = action.getBoundingClientRect();
    if (Math.abs(after.bottom - frame.bottom) <= 1 && after.height >= 200 &&
        placedButton.top >= top && placedButton.bottom <= bottom &&
        placedButton.bottom <= after.top && placedButton.left >= after.left && placedButton.right <= after.right) {
      if (!covered || missing || innerWidth <= 1100) return {};
      // As the hidden part scrolls back into view, give it back to the photo.
      // Move the button and the photo edge together, never the card or scrollY.
      showSelectedMeal(panel, action, placedButton);
      let restored = 0;
      return {visible:true, onScroll() {
        if (!panel.isConnected || !panel.classList.contains('at21-above-photo')) return;
        const shift = photos.getBoundingClientRect().top - frame.top;
        const delta = Math.min(covered, Math.max(0, shift));
        const y = placedButton.top + shift - delta;
        this.visible = y + placedButton.height > top && y < innerHeight;
        if (delta === restored) return;
        restored = delta;
        photos.style.setProperty('--at21-space', (space - delta) + 'px');
        panel.style.setProperty('--at21-y', (offset - delta) + 'px');
      }};
    }
    resetPhotoAction(panel);
    return false;
  }

  // At large text sizes the search price can look like the confirmed
  // quote when only the lower part of the selection is on screen.
  function showPriceCaption(panel, top, bottom, preserveOrder) {
    const price = panel.querySelector(':scope > .at21-search-price');
    if (!price || price.children.length !== 3) return false;
    const [caption, amount, note] = price.children;
    const box = price.getBoundingClientRect();
    // During a gallery repaint only an equivalent selection can keep
    // its layout while the host is restoring the scroll position.
    if (!preserveOrder && (box.top >= top || box.bottom > bottom ||
        box.top + note.getBoundingClientRect().height < top)) return false;
    price.classList.add('at21-caption-last');
    if (Math.abs(price.getBoundingClientRect().height - box.height) > 1 ||
        (!preserveOrder && (amount.getBoundingClientRect().top < top || caption.getBoundingClientRect().bottom > bottom))) {
      price.classList.remove('at21-caption-last');
      return false;
    }
    return true;
  }

  // A stacked button may clear the header while the amount above it
  // is hidden. Move both below the trip only if the full group fits.
  function fitStackedPrice(panel, action, button, top, bottom) {
    if (!mobile.matches || !top || button.top < top || button.bottom > bottom) return false;
    const price = panel.querySelector(':scope > .at21-search-price');
    const amount = price?.querySelector(':scope > strong')?.getBoundingClientRect();
    if (!amount?.height || price.getBoundingClientRect().bottom > button.top) return false;
    if (amount.top >= top || panel.classList.contains('at21-resume')) return false;
    const height = panel.getBoundingClientRect().height;
    panel.classList.add('at21-resume', 'at21-stacked');
    const flight = panel.querySelector('.card-selection-trip > p:last-child')?.getBoundingClientRect();
    const box = price.getBoundingClientRect();
    const after = action.getBoundingClientRect();
    if (flight?.top >= top && flight.bottom <= box.top && box.bottom <= after.top && after.bottom <= bottom &&
        after.width === button.width && after.height === button.height &&
        panel.getBoundingClientRect().height === height && price.scrollWidth <= price.clientWidth) return true;
    panel.classList.remove('at21-resume', 'at21-stacked');
    return false;
  }

  // Entry through "Номера и цены" can leave only the tail of the
  // selection visible. Keep the hotel anchored and use that space.
  function placeResume(anchor, previous) {
    if (anchor.url !== location.search || anchor.width !== innerWidth ||
        document.querySelector('dialog[open], #filter-panel.open')) return;
    const card = document.getElementById(anchor.id);
    const panel = card?.querySelector(selection);
    const action = panel?.querySelector('[data-card-selection="true"][data-action="offer"]');
    if (!action || !cards.contains(panel) || action.dataset.key !== anchor.key ||
        panel.dataset.selectedKey !== anchor.key || panel.classList.contains('at21-room')) return;
    // The host can reuse this panel after reopening the same offer.
    resetPhotoAction(panel);
    if (panel.classList.contains('at21-stacked')) panel.classList.remove('at21-stacked', 'at21-resume');
    // Keep the compact list layout through an equivalent gallery repaint.
    if (previous?.tight) {
      panel.classList.add('at21-tight');
      if (Math.abs(panel.getBoundingClientRect().height - previous.height) <= 1) {
        if (previous.captionLast) showPriceCaption(panel, 0, innerHeight, true);
        placed = {...previous, panel};
        return;
      }
      panel.classList.remove('at21-tight');
    }
    const before = panel.getBoundingClientRect();
    // During a full repaint the hotel can briefly sit above the viewport.
    // Keep the existing order for an equivalent panel until layout settles.
    const preserve = previous && Math.abs(before.height - previous.height) <= 1;
    const header = document.getElementById('compact-search')?.getBoundingClientRect();
    const top = header?.top <= 0 ? Math.max(0, header.bottom) : 0;
    const button = action.getBoundingClientRect();
    if (!preserve && before.bottom <= 0 && innerWidth <= 1100) return;
    const footer = document.querySelector('.mobile-bottom')?.getBoundingClientRect();
    const bottom = footer?.height ? Math.min(innerHeight, footer.top) : innerHeight;
    if (preserve ? previous.captionOnly : button.top >= top) {
      const captionLast = showPriceCaption(panel, top, bottom, preserve && previous.captionLast);
      if (!captionLast && fitStackedPrice(panel, action, button, top, bottom)) {
        showHiddenMeal(panel, action, top, bottom, true);
        placed = {panel, anchor, height:before.height, captionOnly:true};
      } else if (showHiddenMeal(panel, action, top, bottom) || captionLast) {
        placed = {panel, anchor, height:before.height, captionOnly:true, captionLast};
      }
      return;
    }
    panel.classList.add('at21-resume');
    let after = action.getBoundingClientRect();
    // When only a sliver of the selection is visible, use one button's
    // worth of the photo. Keep the title and the rest of the list still.
    const partial = before.bottom > top && after.top < top && (after.top < 0 || !canReleaseBar());
    const frame = (preserve ? previous.compact : partial) && mobile.matches &&
      !card.matches('.compact-gallery,.no-hotel-photo') &&
      panel.nextElementSibling?.matches('.hotel-photos:not(.photo-unavailable)') &&
      panel.nextElementSibling.querySelector(':scope > .hotel-image-wrap');
    if (frame) {
      const end = frame.getBoundingClientRect().bottom;
      panel.classList.add('at21-room');
      const photo = frame.getBoundingClientRect();
      after = action.getBoundingClientRect();
      if (Math.abs(photo.bottom - end) > 1 || photo.height < 110 || after.bottom > photo.top) {
        panel.classList.remove('at21-room', 'at21-resume');
        return;
      }
    }
    if ((!preserve && ((mobile.matches && after.top < 0) || after.bottom > bottom)) ||
        (!frame && Math.abs(panel.getBoundingClientRect().height - before.height) > 1)) {
      panel.classList.remove('at21-room', 'at21-resume');
      return;
    }
    let bar = 0, above = false;
    if (preserve && mobile.matches ? previous.bar : after.top < top) {
      if (after.top >= 0 || mobile.matches) bar = tryBrief(top, after.top, preserve && previous.bar);
      if (!bar) {
        above = abovePhoto(panel, action, top, bottom);
        if (!above && !preserve) {
          panel.classList.remove('at21-room', 'at21-resume');
          return;
        }
      }
    }
    const edge = bar ? Math.max(0, summary.getBoundingClientRect().bottom) : top;
    const captionLast = showPriceCaption(panel, edge, bottom, preserve && previous.captionLast);
    showHiddenMeal(panel, action, edge, bottom);
    placed = {panel, anchor, height:before.height, compact:!!frame, bar, above, action, captionLast};
    if (above) placed.fit = {
      scroll:scrollY, header:top, y:action.getBoundingClientRect().top,
      edge:panel.getBoundingClientRect().bottom
    };
    // Closing the gallery can move the card in either direction for one
    // frame. Recheck desktop clearance at the restored scroll position.
    if (preserve && !mobile.matches && (previous.bar || previous.above || after.top < top)) {
      const pending = placed;
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        if (placed !== pending || !cards.contains(panel) || anchor.url !== location.search ||
            anchor.width !== innerWidth || panel.dataset.selectedKey !== anchor.key ||
            document.querySelector('dialog[open], #filter-panel.open')) return;
        if (pending.bar) restoreBar();
        placed = null;
        panel.classList.remove('at21-resume');
        resetPhotoAction(panel);
        placeResume(anchor);
      }));
    }
  }

  // A newly selected tour grows the card below the restored anchor. Only
  // reclaim space for a partially covered list button, without scrolling.
  function fitList(anchor, panel, resume, box) {
    const button = document.activeElement;
    const rect = button.getBoundingClientRect();
    if (rect.top >= box.bottom || rect.bottom <= box.bottom ||
        panel.classList.contains('at21-resume')) return;
    if (resume.getBoundingClientRect().top < box.top || (!mobile.matches && !box.visible)) return;
    panel.classList.add('at21-tight');
    if (button.getBoundingClientRect().bottom > box.bottom - 4 ||
        resume.getBoundingClientRect().top < box.top) {
      panel.classList.remove('at21-tight');
      return;
    }
    placed = {panel, anchor, tight:true, captionOnly:true,
      captionLast:!!panel.querySelector('.at21-caption-last'), height:panel.getBoundingClientRect().height};
  }

  // A taller card can put its list button behind the navigation even
  // though the host restored the exact card position. Leave any selection
  // to the normal return path and move only enough to uncover the button.
  function revealListButton(anchor) {
    if (returned !== anchor) return;
    returned = null;
    const button = document.activeElement;
    const card = button?.closest('#cards article.hotel-card');
    if (!card || card.id !== anchor.id || anchor.url !== location.search ||
        anchor.list.width !== innerWidth || !button.matches('[data-action="all-offers"]') ||
        card.querySelector('.current-card-selection') ||
        document.querySelector('dialog[open], #filter-panel.open')) return;
    const footer = document.querySelector('.mobile-bottom')?.getBoundingClientRect();
    const bottom = footer?.height ? Math.min(innerHeight,footer.top) : innerHeight;
    const rect = button.getBoundingClientRect();
    if (!rect.height || rect.bottom <= bottom) return;
    const header = summary?.getBoundingClientRect();
    const top = header?.top <= 0 ? Math.max(0,header.bottom) : 0;
    const room = bottom - top - rect.height;
    if (room < 0) return;
    const pad = Math.min(12, room / 2);
    window.scrollBy({top:Math.ceil(rect.bottom - bottom + pad),behavior:'instant'});
    lastY = scrollY;
  }

  function selectedBox(anchor) {
    if (returned !== anchor || anchor.url !== location.search ||
        document.querySelector('dialog[open], #filter-panel.open')) return;
    const card = document.activeElement?.closest('#cards article.hotel-card');
    const panel = card?.querySelector('.current-card-selection[data-selected-key]');
    if (card?.id !== anchor.id || !panel || panel.dataset.selectedKey !== anchor.key) return;
    const header = document.getElementById('compact-search')?.getBoundingClientRect();
    const footer = document.querySelector('.mobile-bottom')?.getBoundingClientRect();
    const top = header?.top <= 0 ? Math.max(0, header.bottom) : 0;
    const bottom = footer?.height ? Math.min(innerHeight, footer.top) : innerHeight;
    const rect = panel.getBoundingClientRect();
    if (!rect.height || bottom <= top) return;
    return {top, bottom, rect, visible:rect.top >= top - 1 && rect.bottom <= bottom + 1};
  }

  function revealSelection(anchor) {
    const box = selectedBox(anchor);
    if (!box || box.visible) return;
    const {top,bottom,rect} = box;
    const pad = Math.min(12, Math.max(0, (bottom - top - rect.height) / 2));
    window.scrollBy({top:rect.top - top - pad, behavior:'instant'});
    lastY = scrollY;
  }

  window.addEventListener('popstate', () => {
    returned = null;
    if (!opened || document.querySelector('dialog[open]')) return;
    const anchor = opened;
    opened = null;
    if (anchor.entry) {
      anchor.key = document.getElementById(anchor.id)?.querySelector(selection)?.dataset.selectedKey;
      if (!anchor.key) return;
      // app.js registers first and restores scroll in its frame callback.
      // Measure after that callback, before painting the old button position.
      returned = anchor;
      requestAnimationFrame(()=>{
        if (returned !== anchor) return;
        placeResume(anchor);
        returned = null;
      });
      return;
    }
    if (anchor.list?.width === innerWidth &&
        parseFloat(getComputedStyle(document.documentElement).fontSize) > anchor.list.size &&
        !document.getElementById(anchor.id)?.querySelector('.current-card-selection')) {
      returned = anchor;
      requestAnimationFrame(()=>revealListButton(anchor));
      return;
    }
    // The price caption can be hidden even when the action is visible.
    // Fit both controls before paint, keeping the restored hotel anchored.
    const fromList = anchor.list?.width === innerWidth;
    if (anchor.desktop || fromList) {
      const panel = document.getElementById(anchor.id)?.querySelector(selection);
      if (!panel) return;
      anchor.key = panel.dataset.selectedKey;
      returned = anchor;
      requestAnimationFrame(()=>{
        if (returned !== anchor) return;
        if (fromList && anchor.list.width === innerWidth && document.activeElement?.matches('[data-action="all-offers"]')) {
          const box = selectedBox(anchor);
          const action = panel.querySelector('[data-card-selection="true"][data-action="offer"]');
          if (box && panel.isConnected && action && action.dataset.key === anchor.key) {
            anchor.width = anchor.list.width;
            placeResume(anchor);
            fitList(anchor, panel, action, box);
          }
        }
        if (!anchor.desktop) { returned = null; return; }
        // Retain only a fully visible desktop selection on resize.
        requestAnimationFrame(()=>{
          if (returned !== anchor) return;
          const box = selectedBox(anchor);
          if (!box?.visible) { returned = null; return; }
          Object.assign(anchor,{width:innerWidth, originalTop:box.rect.top, currentTop:box.rect.top});
        });
      });
      return;
    }
    if (landscape.matches === anchor.wide || innerWidth === anchor.width) return;
    if (anchor.wide && !mobile.matches) return;
    const panel = document.getElementById(anchor.id)?.querySelector('.current-card-selection');
    if (!panel?.dataset.selectedKey) return;
    anchor.key = panel.dataset.selectedKey;
    returned = anchor;
    requestAnimationFrame(() => {
      if (landscape.matches !== anchor.wide) revealSelection(anchor);
    });
  });
  // Keep the same target under a wrapping header until the reader scrolls.
  // Measure the unmodified photo and reuse the original Y whenever it fits.
  function refitAbovePhoto() {
    if (!placed?.above && !placed?.fit) return;
    const {anchor, panel, action, above} = placed;
    let {fit} = placed;
    const resized = anchor.width !== innerWidth;
    if (!resized && !fit) return;
    const top = summary.getBoundingClientRect().bottom;
    if (!resized && fit.header === top) return;
    // Earlier hotels and the selection itself can rewrap. The boundary
    // between the selection and the photo stays put under native anchoring.
    let edge = panel.getBoundingClientRect().bottom;
    // After manual scrolling, only refit a still-visible cropped action.
    // Do not restore the old scroll position or follow it to another layout.
    if (!fit && resized && above?.visible && innerWidth > 1100) {
      fit = {scroll:scrollY, edge, interacted:true};
    }
    const anchored = resized && fit && Math.abs(edge - fit.edge) <= 1;
    // Keep the text stable during the intermediate layout. Replacing it
    // while measuring the unmodified photo can change the scroll anchor.
    const keepMeal = restoreAction.has(panel) && innerWidth > 1100 && fit &&
      action.scrollWidth <= action.clientWidth && action.scrollHeight <= action.clientHeight;
    if (keepMeal) panel.classList.remove('at21-above-photo');
    else resetPhotoAction(panel);
    placed.above = false;
    // Stacking the columns changes both the scroll offset and the panel
    // edge. Follow only the same visible choice until the first gesture.
    const single = mobile.matches;
    const follow = resized && fit && !fit.interacted && (single || fit.single);
    if (!fit || (!follow && !anchored && scrollY !== fit.scroll) ||
        (single && fit.interacted) || anchor.url !== location.search ||
        !cards.contains(panel) || panel.parentElement.id !== anchor.id || !panel.contains(action) ||
        panel.dataset.selectedKey !== anchor.key || action.dataset.key !== anchor.key ||
        document.querySelector('dialog[open], #filter-panel.open, #search-form:not([hidden])')) {
      if (keepMeal) resetPhotoAction(panel);
      placed.fit = null;
      return;
    }
    if (follow) {
      const footer = document.querySelector('.mobile-bottom')?.getBoundingClientRect();
      const bottom = footer?.height ? Math.min(innerHeight, footer.top) : innerHeight;
      const boundary = Math.max(0, top);
      const button = action.getBoundingClientRect();
      const room = bottom - boundary - button.height;
      if (!button.height || !button.width || room < 0) {
        placed.fit = null;
        return;
      }
      if (button.top < boundary || button.bottom > bottom) {
        // Show the offer with its action when it fits, otherwise keep
        // the last rows and the whole button clear of the bottom bar.
        const pad = Math.min(8, room / 2);
        const offset = button.top - panel.getBoundingClientRect().top;
        const y = Math.min(boundary + pad + offset, bottom - pad - button.height);
        window.scrollBy({top:button.top - y, behavior:'instant'});
        lastY = scrollY;
        edge = panel.getBoundingClientRect().bottom;
      }
      fit.single = single;
    }
    // A direct width jump can rewrap earlier hotels without native anchoring.
    // Recover the visible photo boundary only if the whole selection slipped
    // above the viewport and the reader hasn't interacted since the return.
    if (!follow && resized && above && !fit.interacted && edge < 0 && fit.edge >= 0 &&
        scrollY === fit.scroll && top > 0 && action.getBoundingClientRect().height) {
      window.scrollBy({top:edge - fit.edge, behavior:'instant'});
      lastY = scrollY;
      edge = panel.getBoundingClientRect().bottom;
    }
    // The column may be too short for just one layout. Retain the preferred
    // position while the same selection and scroll position are current.
    anchor.width = innerWidth;
    fit.header = top;
    fit.scroll = scrollY;
    fit.edge = edge;
    // With filters closed, use the available photo space on either side of the breakpoint.
    if (action.getBoundingClientRect().top < top) {
      const footer = document.querySelector('.mobile-bottom')?.getBoundingClientRect();
      const bottom = footer?.height ? Math.min(innerHeight, footer.top) : innerHeight;
      placed.above = abovePhoto(panel, action, top, bottom, fit.y);
    }
    if (keepMeal && !placed.above?.onScroll) {
      restoreAction.get(panel)?.();
      restoreAction.delete(panel);
    }
  }

  // A split desktop window can change the height of every earlier card
  // without changing orientation. Track only width, until the reader moves.
  window.addEventListener('resize', () => {
    // Revert a mobile hint before it can wrap at the new width. The
    // desktop photo action has its own resize handling below.
    if (placed && !placed.above && placed.anchor.width !== innerWidth) {
      const {panel} = placed;
      if (restoreAction.has(panel)) resetPhotoAction(panel);
      if (panel.classList.contains('at21-stacked')) panel.classList.remove('at21-stacked', 'at21-resume');
    }
    refitAbovePhoto();
    if (placed?.bar && placed.anchor.width !== innerWidth) restoreBar();
    if (placed?.tight && placed.anchor.width !== innerWidth) {
      placed.panel.classList.remove('at21-tight');
      placed.tight = false;
    }
    // A different width can put the price and action on the same row.
    if (placed?.compact && placed.anchor.width !== innerWidth) {
      placed.panel.classList.remove('at21-room');
      placed.compact = false;
    }
    const anchor = returned;
    if (!anchor?.desktop || !anchor.width || anchor.width === innerWidth) return;
    const box = selectedBox(anchor);
    if (!box || box.rect.height > box.bottom - box.top) { returned = null; return; }
    const y = Math.max(box.top, Math.min(anchor.originalTop, box.bottom - box.rect.height));
    if (Math.abs(box.rect.top - y) > 1) {
      window.scrollBy({top:box.rect.top - y, behavior:'instant'});
      lastY = scrollY;
    }
    anchor.width = innerWidth;
    anchor.currentTop = y;
  });
  // Follow the selection once back to the opening orientation, unless
  // a gesture has already taken priority.
  landscape.addEventListener('change', () => {
    if (!returned || returned.desktop || landscape.matches !== returned.wide) return;
    const anchor = returned;
    requestAnimationFrame(() => {
      if (landscape.matches === anchor.wide) revealSelection(anchor);
      if (returned === anchor) returned = null;
    });
  });
  let lastInput = -Infinity;
  // A long press can outlive the node's :active state during replacement.
  let pressingMore = false;
  for (const type of ['pointerup','pointercancel','blur']) {
    window.addEventListener(type, () => { pressingMore = false; });
  }
  for (const type of ['pointerdown','wheel','touchstart']) {
    window.addEventListener(type, event => {
      if (type === 'pointerdown') pressingMore = !!event.target.closest?.('#cards > .load-more-cards');
      lastInput = performance.now();
      returned = null;
      if (placed?.fit) {
        if (innerWidth <= 1100) placed.fit = null;
        else placed.fit.interacted = true;
      }
    }, {capture:true, passive:true});
  }

  const byPrice = () => document.getElementById('sort')?.value === 'price' &&
    document.getElementById('mobile-sort')?.value === 'price';
  const reset = () => { prior = null; };
  window.addEventListener('popstate', reset);
  document.addEventListener('submit', reset, true);
  document.addEventListener('change', event => {
    if (event.target.matches('#sort, #mobile-sort, #filter-panel input')) reset();
  }, true);

  function measure() {
    const price = byPrice();
    if (!mobile.matches && !price) return null;
    const bounds = cards.getBoundingClientRect();
    if (!bounds.height) return null;
    const ids = [], missing = new Map(), rows = new Map(), compact = new Set();
    for (const card of cards.children) {
      if (!card.matches('article.hotel-card')) continue;
      ids.push(card.id);
      if (price) {
        const rect = card.getBoundingClientRect();
        rows.set(card.id, {top:rect.top + scrollY, bottom:rect.bottom + scrollY});
      }
      if (!mobile.matches) continue;
      if (card.classList.contains('compact-gallery')) compact.add(card.id);
      if (!card.classList.contains('no-hotel-photo')) continue;
      const strip = card.querySelector('.hotel-photos.photo-unavailable');
      if (!strip) continue;
      const rect = strip.getBoundingClientRect();
      missing.set(card.id, {bottom:rect.bottom + scrollY, height:rect.height});
    }
    const pending = !!document.querySelector('#search-status:not([hidden]) [data-action="stop-search"]');
    const header = summary && getComputedStyle(summary).top !== 'auto' ? summary.getBoundingClientRect().height : 0;
    const footer = document.querySelector('.mobile-bottom')?.getBoundingClientRect().height || 0;
    const last = pending && price && cards.lastElementChild?.matches('.load-more-cards')
      ? cards.lastElementChild.previousElementSibling : null;
    const entry = last?.querySelector(':scope > .hotel-price > .primary');
    const tail = entry && !last.querySelector(':scope > .hotel-more.has-variants')
      ? {id:last.id, key:entry.dataset.key, buttonTop:entry.getBoundingClientRect().top + scrollY} : null;
    return {missing, ids, rows, pending, tail, compact, header, footer, width:bounds.width, url:location.search,
            top:bounds.top + scrollY, bottom:bounds.bottom + scrollY};
  }

  // If only the lower edge of a placeholder remains below the sticky header,
  // keep that edge fixed. Never scroll its visible centre out of view.
  const pastPhoto = (strip, top) => strip && strip.bottom - strip.height / 2 <= top;

  // A placeholder already being read becomes a thumbnail in the same slot.
  // Carry this choice across fresh markup for that result, never to new hotels.
  function keepVisiblePhotos(records) {
    if (!mobile.matches || !prior || prior.url !== location.search) return;
    const top = lastY + (lastY > prior.top ? prior.header : 0);
    const end = lastY + innerHeight - prior.footer;
    for (const record of records) for (const card of record.addedNodes) {
      if (card.nodeType !== 1 || !card.matches('article.hotel-card:not(.no-hotel-photo)')) continue;
      const old = prior.missing.get(card.id);
      if (prior.compact.has(card.id) ||
          (old && !pastPhoto(old, top) && old.bottom - old.height / 2 < end)) {
        card.classList.add('compact-gallery');
      }
    }
  }

  // Check rows independently so unrelated height changes cannot cancel out.
  function rowGrowth(before, after, id, readingTop) {
    const old = before.rows.get(id), row = after.rows.get(id);
    const strip = before.missing.get(id);
    let extra = 0;
    if (strip && !after.missing.has(id) && !after.compact.has(id)) {
      if (!pastPhoto(strip, readingTop)) return null;
      const gallery = document.getElementById(id)?.querySelector('.hotel-photos:not(.photo-unavailable)');
      if (!gallery) return null;
      extra = gallery.getBoundingClientRect().height - strip.height;
      if (extra <= 0) return null;
    }
    const change = (row.bottom - row.top) - (old.bottom - old.top);
    return Math.abs(change - extra) <= 1 ? extra : null;
  }

  // A single results batch can insert hotels and fill in missing photos.
  // Only follow a stable prefix of the old list through the reading point.
  function batchShift(before, after, readingTop, startY) {
    if (!before.pending || !before.rows.size || !after.rows.size ||
        before.rows.size !== before.ids.length || after.rows.size !== after.ids.length) return 0;
    const bar = document.querySelector('.mobile-bottom')?.getBoundingClientRect();
    const end = startY + (bar?.height ? Math.min(bar.top, innerHeight) : innerHeight);
    const middle = (readingTop + end) / 2;
    const focus = document.activeElement?.closest('#cards article.hotel-card')?.id;
    let anchor;
    for (const [id, row] of before.rows) {
      if (row.bottom <= readingTop || row.top >= end) continue;
      if (id === focus) { anchor = id; break; }
      // In a gap, keep the preceding visible row as the reading point.
      if (row.top <= middle) anchor = id;
    }
    if (!anchor || anchor === before.ids[0] || !after.rows.has(anchor)) return 0;
    let kept = 0, inserted = 0, growth = 0;
    for (const [index,id] of after.ids.entries()) {
      if (id === anchor) break;
      if (before.rows.has(id)) {
        if (id !== before.ids[kept++]) return 0;
        const extra = rowGrowth(before, after, id, readingTop);
        if (extra === null) return 0;
        growth += extra;
      } else {
        inserted += after.rows.get(after.ids[index+1]).top - after.rows.get(id).top;
      }
    }
    if (before.ids[kept] !== anchor) return 0;
    // When the reader is already below the anchor's own photo, preserve
    // the text and action beneath it, not the off-screen top of the card.
    const own = pastPhoto(before.missing.get(anchor), readingTop)
      ? rowGrowth(before, after, anchor, readingTop) : 0;
    if (own === null || !(inserted || growth || own)) return 0;
    const shift = after.rows.get(anchor).top - before.rows.get(anchor).top;
    const listMove = after.top - before.top;
    if (Math.abs(shift - listMove - inserted - growth) > 1) return 0;

    // The last batch may also collapse the progress banner. Depending on frame
    // timing, native scroll anchoring may already have absorbed that movement.
    const nativeMove = scrollY - startY;
    const finished = !after.pending && listMove < 0;
    if (Math.abs(listMove) > 1 && !finished) return 0;
    // Restoring keyboard focus may round the scroll offset by one CSS pixel.
    const rounded = focus === anchor && Math.abs(nativeMove) <= 1;
    if (nativeMove && !rounded && !(finished && Math.abs(nativeMove - listMove) <= 1)) return 0;
    return shift + own - nativeMove;
  }

  // Chromium may anchor the persistent pagination button when the last
  // article is replaced. Undo only the exact movement due to its new link.
  function keepLastOffer(before, after, covered) {
    const {tail, startY} = before;
    if (!before.pending || !tail?.key || startY === undefined ||
        scrollY <= startY || performance.now() - Math.max(lastInput,before.lastMove) < 120 ||
        Math.abs(after.top - before.top) > 1 || scrollY + innerHeight >= document.documentElement.scrollHeight - 1 ||
        pressingMore || cards.matches(':active') || !cards.lastElementChild?.matches('.load-more-cards:not(:hover, :focus)')) return;
    const old = before.rows.get(tail.id), row = after.rows.get(tail.id);
    if (!old || !row || Math.abs(old.top - row.top) > 1) return;
    const card = document.getElementById(tail.id);
    const entry = card?.querySelector(':scope > .hotel-price > .primary');
    const link = card?.querySelector(':scope > .hotel-more.has-variants');
    if (!link || entry?.dataset.key !== tail.key) return;
    const growth = row.bottom - old.bottom;
    const height = link.getBoundingClientRect().height;
    // A change in the price panel's padding can absorb part of the link.
    if (growth <= 1 || growth > height + 1 ||
        Math.abs(scrollY - startY - growth) > 1) return;
    const button = entry.getBoundingClientRect();
    const y = tail.buttonTop - startY;
    const delta = button.top - y;
    if (y < covered || y + button.height > innerHeight - after.footer ||
        delta >= -1 || -delta > height + 1) return;
    window.scrollBy({top:delta,behavior:'instant'});
    lastY = scrollY;
  }

  const layout = new ResizeObserver(() => {
    const before = prior;
    prior = measure();
    // A focus restore or native scroll anchor may have already handled this
    // resize. Do not compete with a move, navigation, dialog or new result set.
    if (!prior || !before || prior.width !== before.width ||
        prior.url !== before.url ||
        document.querySelector('dialog[open], #filter-panel.open, #search-form:not([hidden])')) return;

    // The sticky search summary can fully cover a strip with positive viewport Y.
    const header = document.getElementById('compact-search')?.getBoundingClientRect();
    const covered = header?.top <= 0 ? Math.max(0, header.bottom) : 0;
    if (prior.ids.join(',') !== before.ids.join(',')) {
      const startY = before.startY ?? lastY;
      if (startY <= before.top || startY >= before.bottom ||
          performance.now() - (before.lastMove ?? lastMove) < 100) return;
      const shift = batchShift(before, prior, startY + covered, startY);
      if (shift > 1) {
        window.scrollBy({top:shift,behavior:'instant'});
        lastY = scrollY;
      }
      return;
    }
    keepLastOffer(before, prior, covered);
    if (!before.missing.size || Math.abs(prior.top - before.top) > 1 ||
        lastY <= before.top || lastY >= before.bottom || lastY !== scrollY ||
        performance.now() - lastMove < 100) return;
    const readingTop = lastY + covered;
    let growth = 0, delta = 0;
    for (const [id, old] of before.missing) {
      if (old.bottom > readingTop) break;
      if (prior.missing.has(id)) continue;
      const gallery = document.getElementById(id)?.querySelector('.hotel-photos:not(.photo-unavailable)');
      if (!gallery) return;
      const rect = gallery.getBoundingClientRect();
      growth += rect.height - old.height;
      delta = rect.bottom - (old.bottom - lastY);
    }
    // Do not overcorrect if another gallery above the reader also disappeared.
    for (const [id, strip] of prior.missing) {
      if (!before.missing.has(id) && strip.bottom - delta <= readingTop) return;
    }
    // Ignore unrelated geometry changes and any move already absorbed by the browser.
    if (growth > 1 && Math.abs(delta - growth) <= 1) {
      window.scrollBy({top:delta,behavior:'instant'});
      lastY = scrollY;
    }
  });
  layout.observe(cards);
  // Growth above and shrinkage below can cancel out. Re-arm the size observation
  // on card replacement so both cases use the same post-layout, pre-paint pass.
  new MutationObserver(records => {
    if (!mobile.matches && !byPrice()) return;
    keepVisiblePhotos(records);
    // Record the pre-layout position before Chromium can dispatch a native
    // scroll event for a disappearing banner. Never read layout in this callback.
    if (prior?.rows.size && prior.startY === undefined) {
      prior.startY = lastY;
      prior.lastMove = lastMove;
    }
    layout.unobserve(cards);
    layout.observe(cards);
  }).observe(cards,{childList:true});
})();
