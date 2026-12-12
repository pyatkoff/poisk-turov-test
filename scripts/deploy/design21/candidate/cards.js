/* Preserve the reader's position during progressive results. Never change
   ranking, the displayed inventory, data or the focus owned by the page. */
(() => {
  'use strict';
  const cards = document.getElementById('cards');
  if (!cards || !window.ResizeObserver) return;
  const mobile = matchMedia('(max-width:760px)');
  let prior, lastY = scrollY, lastMove = -Infinity;
  // Never start a correction during a swipe. Our own instant scroll can also
  // emit a scroll event between two profile batches, so remember its destination.
  window.addEventListener('scroll', () => {
    if (lastY === scrollY) return;
    lastY = scrollY;
    lastMove = performance.now();
  }, {passive:true});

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
    const ids = [], missing = new Map(), rows = new Map();
    for (const card of cards.children) {
      if (!card.matches('article.hotel-card')) continue;
      ids.push(card.id);
      if (price) {
        const rect = card.getBoundingClientRect();
        rows.set(card.id, {top:rect.top + scrollY, bottom:rect.bottom + scrollY});
      }
      if (!mobile.matches || !card.classList.contains('no-hotel-photo')) continue;
      const strip = card.querySelector('.hotel-photos.photo-unavailable');
      if (!strip) continue;
      const rect = strip.getBoundingClientRect();
      missing.set(card.id, {bottom:rect.bottom + scrollY, height:rect.height});
    }
    const pending = !!document.querySelector('#search-status:not([hidden]) [data-action="stop-search"]');
    return {missing, ids, rows, pending, width:bounds.width, url:location.search,
            top:bounds.top + scrollY, bottom:bounds.bottom + scrollY};
  }

  // Follow an already visible result only for insertions above it. Previously
  // displayed hotels must still be in the same order through the reading point.
  function insertionShift(before, after, readingTop, startY) {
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
      if (row.top <= middle && row.bottom >= middle) anchor = id;
    }
    if (!anchor || anchor === before.ids[0] || !after.rows.has(anchor)) return 0;
    let kept = 0, inserted = 0;
    for (const [index,id] of after.ids.entries()) {
      if (id === anchor) break;
      if (before.rows.has(id)) {
        if (id !== before.ids[kept++]) return 0;
      } else {
        inserted += after.rows.get(after.ids[index+1]).top - after.rows.get(id).top;
      }
    }
    if (!inserted || before.ids[kept] !== anchor) return 0;
    const shift = after.rows.get(anchor).top - before.rows.get(anchor).top;
    const listMove = after.top - before.top;
    if (Math.abs(shift - listMove - inserted) > 1) return 0;

    // The last batch may also collapse the progress banner. Depending on frame
    // timing, native scroll anchoring may already have absorbed that movement.
    const nativeMove = scrollY - startY;
    const finished = !after.pending && listMove < 0;
    if (Math.abs(listMove) > 1 && !finished) return 0;
    if (nativeMove && !(finished && Math.abs(nativeMove - listMove) <= 1)) return 0;
    return shift - nativeMove;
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
      const shift = insertionShift(before, prior, startY + covered, startY);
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
  new MutationObserver(() => {
    if (!mobile.matches && !byPrice()) return;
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
