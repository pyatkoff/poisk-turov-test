// The host focuses the first new action, then scrolls the entire article
// with block:nearest. If the article is taller than the dialog, the focus
// ring can land outside it. For keyboard activation, use the price and
// action as the scroll target within that same host scroll.
(() => {
  'use strict';
  document.addEventListener('click', event => {
    const list = event.target.closest?.('#all-offers-list > button[data-action="group-more"]')?.parentElement;
    if (!list) return;
    let restoreMargin;
    function onFocus({target}) {
      const price = target.closest('.offer-price');
      if (!price || !target.matches('button[data-action="offer"]')) return;
      const article = price.closest('.grouped-offer');
      const body = list.closest('#modal-body');
      if (!article || !body || article.offsetHeight <= body.clientHeight) return;
      const pointer = event.detail > 0;
      const property = pointer ? 'scroll-margin-block-end' : 'scroll-margin-block-start';
      // Limit the host's nearest scroll to the first screen of a tall row
      // for a pointer, or to the price and action for Enter/Space.
      const inset = pointer ? article.offsetHeight - body.clientHeight :
        price.getBoundingClientRect().top - article.getBoundingClientRect().top - 8;
      if (inset <= 0) return;
      const previous = article.style.getPropertyValue(property);
      article.style.setProperty(property, -inset + 'px');
      restoreMargin = () => article.style.setProperty(property, previous);
      if (pointer) {
        // Keep the first new room in reading order. The next Tab reaches
        // the operator, then the offer, without adding a permanent stop.
        if (!article.hasAttribute('tabindex')) {
          article.tabIndex = -1;
          article.addEventListener('blur', () => article.removeAttribute('tabindex'), {once:true});
        }
        article.focus({preventScroll:true});
      }
    }
    list.addEventListener('focusin', onFocus, {once:true});
    requestAnimationFrame(() => {
      list.removeEventListener('focusin', onFocus);
      restoreMargin?.();
    });
  }, true);
})();
