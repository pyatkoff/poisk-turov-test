// The host focuses the first new action, then scrolls the entire article
// with block:nearest. Keep that path for nearby offers. A distant insertion
// can otherwise leave focus off screen while unrelated prices slide past.
(() => {
  'use strict';

  function revealDistantOffer(article, body) {
    const row = article.getBoundingClientRect();
    const margin = getComputedStyle(article);
    const padding = getComputedStyle(body);
    const box = body.getBoundingClientRect();
    const top = box.top + body.clientTop;
    const bottom = box.bottom - (parseFloat(padding.borderBottomWidth) || 0);
    const start = row.top - (parseFloat(margin.scrollMarginTop) || 0)
      - top - (parseFloat(padding.scrollPaddingTop) || 0);
    const end = row.bottom + (parseFloat(margin.scrollMarginBottom) || 0)
      - bottom + (parseFloat(padding.scrollPaddingBottom) || 0);
    // Opposite signs mean the target fits inside or spans the viewport.
    if (start * end <= 0) return;
    const distance = Math.abs(start) < Math.abs(end) ? start : end;
    if (Math.abs(distance) <= body.clientHeight) return;

    // Align the nearest edge before the host requests smooth scrolling.
    // Reduced motion already uses an instant scroll in the host.
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      body.scrollBy({top:distance, behavior:'instant'});
    }
    const active = document.activeElement;
    if (!article.contains(active)) return;
    article.classList.add('at21-arrival');
    active.addEventListener('blur', () => article.classList.remove('at21-arrival'), {once:true});
  }

  function prepareTallOffer(article, price, body, pointer) {
    // Limit the host's nearest scroll to the first screen of a tall row
    // for a pointer, or to the price and action for Enter/Space.
    const property = pointer ? 'scroll-margin-block-end' : 'scroll-margin-block-start';
    const inset = pointer ? article.offsetHeight - body.clientHeight :
      price.getBoundingClientRect().top - article.getBoundingClientRect().top - 8;
    if (inset <= 0) return;
    const previous = article.style.getPropertyValue(property);
    article.style.setProperty(property, -inset + 'px');
    requestAnimationFrame(() => article.style.setProperty(property, previous));
    if (pointer) {
      // Keep the first new room in reading order, without a permanent stop.
      if (!article.hasAttribute('tabindex')) {
        article.tabIndex = -1;
        article.addEventListener('blur', () => article.removeAttribute('tabindex'), {once:true});
      }
      article.focus({preventScroll:true});
    }
  }

  // Native Tab scrolling uses a CSS margin estimated for a wrapped action.
  // Reclaim unused space for the meal or room name without losing focus.
  document.addEventListener('keydown', event => {
    if (event.key !== 'Tab' || !event.isTrusted || event.altKey || event.ctrlKey || event.metaKey ||
        !matchMedia('(max-width:760px)').matches) return;
    const dialog = event.target.closest?.('html:not(.quality-text-200) #modal.offers-dialog:not(.tour-comparison-dialog)');
    if (!dialog) return;
    function onFocus({target}) {
      if (event.defaultPrevented || !target.matches('#all-offers-list > .grouped-offer .offer-price button[data-action="offer"]:focus-visible')) return;
      const body = target.closest('#modal-body');
      const conditions = target.closest('.grouped-offer').querySelector('.offer-conditions');
      const meal = conditions?.querySelector('p:not(:has(.card-room-label))');
      if (!body || !meal || !meal.offsetHeight) return;
      const box = body.getBoundingClientRect();
      const top = box.top + body.clientTop;
      let hidden = top - meal.getBoundingClientRect().top;
      if (hidden <= 0) return;
      const style = getComputedStyle(target);
      const outline = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      const spare = box.bottom - target.getBoundingClientRect().bottom - outline;
      if (spare < hidden) {
        // On tall rows even the label can take a separate line.
        const label = conditions.querySelector('.card-room-label');
        if (!label || spare <= 0) return;
        const name = document.createRange();
        name.selectNodeContents(label.parentNode);
        name.setStartAfter(label);
        // Similar rooms may differ only at the end. Show as many
        // complete lines as fit above the action and its focus ring.
        const line = Array.from(name.getClientRects()).find(rect =>
          rect.width > 0 && top - rect.top <= spare);
        if (!line || line.top >= top) return;
        hidden = top - line.top;
      }
      body.scrollBy({top:-Math.round(hidden), behavior:'instant'});
    }
    dialog.addEventListener('focusin', onFocus, {once:true});
    requestAnimationFrame(() => dialog.removeEventListener('focusin', onFocus));
  });

  document.addEventListener('click', event => {
    const list = event.target.closest?.('#all-offers-list > button[data-action="group-more"]')?.parentElement;
    if (!list) return;
    function onFocus({target}) {
      const price = target.closest('.offer-price');
      if (!price || !target.matches('button[data-action="offer"]')) return;
      const article = price.closest('.grouped-offer');
      const body = list.closest('#modal-body');
      if (!article || !body) return;
      if (article.offsetHeight > body.clientHeight) {
        prepareTallOffer(article, price, body, event.detail > 0);
      }
      revealDistantOffer(article, body);
    }
    list.addEventListener('focusin', onFocus, {once:true});
    requestAnimationFrame(() => list.removeEventListener('focusin', onFocus));
  }, true);
})();
