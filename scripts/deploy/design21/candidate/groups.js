// The host focuses the first new action, then scrolls the entire article
// with block:nearest. If the article is taller than the dialog, the focus
// ring can land outside it. For keyboard activation, use the price and
// action as the scroll target within that same host scroll.
(() => {
  'use strict';
  document.addEventListener('click', event => {
    if (event.detail !== 0) return;
    const list = event.target.closest?.('#all-offers-list > button[data-action="group-more"]')?.parentElement;
    if (!list) return;
    let row;
    function onFocus({target}) {
      const price = target.closest('.offer-price');
      if (!price || !target.matches('button[data-action="offer"]')) return;
      const article = price.closest('.grouped-offer');
      const body = list.closest('#modal-body');
      if (!article || !body || article.offsetHeight <= body.clientHeight) return;
      const inset = price.getBoundingClientRect().top - article.getBoundingClientRect().top - 8;
      if (inset <= 0) return;
      row = article;
      row.style.scrollMarginBlockStart = -inset + 'px';
    }
    list.addEventListener('focusin', onFocus, {once:true});
    requestAnimationFrame(() => {
      list.removeEventListener('focusin', onFocus);
      row?.style.removeProperty('scroll-margin-block-start');
    });
  }, true);
})();
