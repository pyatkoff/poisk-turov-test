/* Presentation only. NEXT still chooses the hotel, the facts and the filter matches. */
(() => {
  'use strict';

  const pictograms = [
    [/wi[\s‑–-]?fi|вай[\s‑–-]?фай|беспроводной интернет/iu,
      'M2 8a16 16 0 0 1 20 0M5.5 12a11 11 0 0 1 13 0M9 16a5 5 0 0 1 6 0M12 19h.1'],
    [/детск(?:ий|ая|ие|ого|ой|ое)\s+(?:клуб|площадк|комнат|анимац|игр|меню)|мини[\s‑–-]?клуб|для детей/iu,
      'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9 11h.1M15 11h.1M9 15q3 3 6 0M12 3q-3 3 0 4 2 .3 2-1'],
    [/бассейн|аквапарк|водн(?:ая|ые) горк/iu,
      'M7 14V6a2 2 0 0 1 4 0M14 14V6a2 2 0 0 1 4 0M7 9h7M7 12h7M2 16q2.5 2 5 0t5 0 5 0 5 0M2 20q2.5 2 5 0t5 0 5 0 5 0'],
    [/пляж|береговая линия|линия моря|[1-3][\s‑–-]*я линия|первая линия|до моря/iu,
      'M3 11a9 9 0 0 1 18 0H3Zm5 0q1-9 4-9t4 9m-4 0v9m-9 1q8-3 18 0'],
    [/трансфер|шаттл|автобус/iu,
      'M6 3h12q2 0 2 2v12q0 2-2 2H6q-2 0-2-2V5q0-2 2-2ZM4 12h16M8 16h.1M16 16h.1M7 19v2m10-2v2'],
    [/ресторан|кафе|завтрак|питание|шведский стол|(?:^|\s)бар(?:ы|\s|$)/iu,
      'M4 3v6a3 3 0 0 0 6 0V3M7 3v18M19 3c-3 1-5 5-5 10h5m0-10v18'],
    [/спа[\s‑–-]?центр|(?:^|\s)spa(?:$|[\s‑–-])|массаж|сауна|хамм?ам/iu,
      'M12 20C6 20 3 16 2 9c6 0 10 5 10 11Zm0 0c6 0 9-4 10-11-6 0-10 5-10 11ZM7 10q1-5 5-8 4 3 5 8'],
    [/фитнес|тренаж[её]рный зал|спортзал/iu,
      'M2 12h2m4 0h8m4 0h2M4 7h4v10H4zM16 7h4v10h-4z'],
    [/парковк|автостоянк/iu,
      'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM10 17V7h3a3 3 0 1 1 0 6h-3']
  ];

  // Only fully specified inventory and check-in/out clauses, never hotel policies or amenities.
  const operational = /(?:^|[\s.,;·|])(?:количество\s+номеров\s*:\s*\d{1,5}|(?:заселение\s+после|выезд\s+до)\s*:?\s*(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)(?=$|\s|[.,;·|…])/giu;
  function summary(text) {
    const clean = text.replace(operational, (part, at) => {
      const after = text.slice(at + part.length).trimStart();
      if (after && !/^[.,;·|…А-ЯЁA-Z]/u.test(after)
          && !/^(?:количество номеров|заселение после|выезд до)/iu.test(after)) return part;
      return ' ';
    });
    if (clean === text) return text;
    return clean.replace(/^[\s.,;·|…]+/u, '').replace(/[\s,;·|]+$/u, '')
      .replace(/([.,;·|])\s*[,.;·|]+/gu, '$1').replace(/\s+([.,;])/gu, '$1').replace(/\s+/gu, ' ').trim();
  }

  function decorate(el) {
    const text = el.textContent.trim();
    if (!text || text.length > 65 || /(?:^|\s)(?:без|нет|не|отсутствует|закрыт)/iu.test(text)) return;
    const icon = pictograms.find(([rx]) => rx.test(text));
    if (!icon) return;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'fact-symbol');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', icon[1]);
    svg.append(path);
    el.prepend(svg);
  }

  function enhance(card) {
    if (card.nodeType !== 1 || !card.matches('article.hotel-card')) return;
    const facts = card.querySelector(':scope > .hotel-facts');
    if (!facts || facts.hasAttribute('data-facts-ready')) return;
    facts.setAttribute('data-facts-ready', '');
    const matched = facts.classList.contains('hotel-match-facts');
    const items = facts.querySelectorAll(matched
      ? '.hotel-match-line > ul > li'
      : ':scope > .hotel-highlight-list > li, :scope > span');
    let shown = 0;
    for (const item of items) {
      if (!matched && !item.childElementCount) {
        const original = item.textContent;
        const clean = summary(original);
        if (!clean.trim()) { item.hidden = true; continue; }
        if (clean !== original) item.textContent = clean;
      }
      if (item.localName === 'li') decorate(item);
      shown++;
    }
    if (items.length && !shown) facts.hidden = true;
  }

  function init() {
    const cards = document.querySelector('#results #cards');
    if (!cards) return;
    for (const card of cards.children) enhance(card);
    // NEXT inserts and reorders complete article nodes directly inside #cards.
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) enhance(node);
    }).observe(cards, { childList: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
  else init();
})();
