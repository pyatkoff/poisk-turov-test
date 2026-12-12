/* Preserve the reader's position during progressive results. Never change
   ranking, the displayed inventory, data or the focus owned by the page. */
(() => {
  'use strict';
  const cards = document.getElementById('cards');
  if (!cards || !window.ResizeObserver) return;
  // ANEX keeps its calculation separately. The generic fallback cannot
  // distinguish an unselected flight from a quote the user can reopen.
  const selection = '.current-card-selection[data-selected-key^="anex%3A"]';
  function describeFlight(panel) {
    const button = panel.querySelector('[data-card-selection="true"][data-action="offer"]');
    if (button?.dataset.key !== panel.dataset.selectedKey) return;
    const line = panel.querySelector('.card-selection-trip > p:last-child');
    if (line && !line.childElementCount && line.textContent === 'Рейс пока не выбран') {
      line.textContent = 'Перелёт — в деталях тура';
    }
  }

  // Results can replace whole cards or just the selection on dialog close.
  cards.querySelectorAll(selection).forEach(describeFlight);
  new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches(selection)) describeFlight(node);
        else if (node.matches('article.hotel-card')) node.querySelectorAll(selection).forEach(describeFlight);
      }
    }
  }).observe(cards, {childList:true, subtree:true});

  const mobile = matchMedia('(max-width:760px)');
  let prior, lastY = scrollY, lastMove = -Infinity;
  // Never start a correction during a swipe. Our own instant scroll can also
  // emit a scroll event between two profile batches, so remember its destination.
  window.addEventListener('scroll', () => {
    if (lastY === scrollY) return;
    lastY = scrollY;
    lastMove = performance.now();
  }, {passive:true});

  // The host restores the card's old Y on popstate. After rotation the
  // selection can fall outside the viewport in either direction.
  const landscape = matchMedia('(orientation: landscape)');
  let opened, returned;
  cards.addEventListener('click', event => {
    const button = event.target.closest('[data-action="hotel-details"], [data-action="all-offers"]');
    const card = button?.closest('article.hotel-card');
    const wide = landscape.matches;
    // Landscape phones can use the desktop layout. Require touch input
    // there and a mobile portrait viewport on return.
    opened = card && (wide ? matchMedia('(pointer: coarse)').matches : mobile.matches)
      ? {id:card.id, url:location.search, width:innerWidth, wide} : null;
  }, true);

  function revealSelection(anchor) {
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
    if (!rect.height || bottom <= top || (rect.top >= top - 1 && rect.bottom <= bottom + 1)) return;
    const pad = Math.min(12, Math.max(0, (bottom - top - rect.height) / 2));
    window.scrollBy({top:rect.top - top - pad, behavior:'instant'});
    lastY = scrollY;
  }

  window.addEventListener('popstate', () => {
    returned = null;
    if (!opened || document.querySelector('dialog[open]')) return;
    const anchor = opened;
    opened = null;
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
  // Follow the selection once back to the opening orientation, unless
  // a gesture has already taken priority.
  landscape.addEventListener('change', () => {
    if (!returned || landscape.matches !== returned.wide) return;
    const anchor = returned;
    requestAnimationFrame(() => {
      if (landscape.matches === anchor.wide) revealSelection(anchor);
      if (returned === anchor) returned = null;
    });
  });
  for (const type of ['pointerdown','wheel','touchstart']) {
    window.addEventListener(type, () => { returned = null; }, {capture:true, passive:true});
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
    const header = document.getElementById('compact-search')?.getBoundingClientRect().height || 0;
    const footer = document.querySelector('.mobile-bottom')?.getBoundingClientRect().height || 0;
    return {missing, ids, rows, pending, compact, header, footer, width:bounds.width, url:location.search,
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
