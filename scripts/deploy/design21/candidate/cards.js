/* An empty mobile photo strip can become a gallery on a later inventory update.
   Preserve the text below it only if the user is already reading past the strip. */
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

  function measure() {
    if (!mobile.matches) return null;
    const bounds = cards.getBoundingClientRect();
    if (!bounds.height) return null;
    const ids = [], missing = new Map();
    for (const card of cards.children) {
      if (!card.matches('article.hotel-card')) continue;
      ids.push(card.id);
      if (!card.classList.contains('no-hotel-photo')) continue;
      const strip = card.querySelector('.hotel-photos.photo-unavailable');
      if (!strip) continue;
      const rect = strip.getBoundingClientRect();
      missing.set(card.id, {bottom:rect.bottom + scrollY, height:rect.height});
    }
    return {missing, order:ids.join(','), width:bounds.width, url:location.search,
            top:bounds.top + scrollY, bottom:bounds.bottom + scrollY};
  }

  const layout = new ResizeObserver(() => {
    const before = prior;
    prior = measure();
    // A focus restore or native scroll anchor may have already handled this
    // resize. Do not compete with a move, navigation, dialog or new result set.
    if (!prior || !before || !before.missing.size || prior.width !== before.width ||
        prior.order !== before.order || prior.url !== before.url ||
        Math.abs(prior.top - before.top) > 1 || lastY <= before.top || lastY >= before.bottom ||
        lastY !== scrollY || performance.now() - lastMove < 100 ||
        document.querySelector('dialog[open], #filter-panel.open, #search-form:not([hidden])')) return;

    // The sticky search summary can fully cover a strip with positive viewport Y.
    const header = document.getElementById('compact-search')?.getBoundingClientRect();
    const readingTop = lastY + (header?.top <= 0 ? Math.max(0, header.bottom) : 0);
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
    if (!mobile.matches) return;
    layout.unobserve(cards);
    layout.observe(cards);
  }).observe(cards,{childList:true});
})();
