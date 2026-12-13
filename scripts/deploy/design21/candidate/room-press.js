// Chromium drops a native mouse click if the pressed node is removed,
// even when it is immediately reinserted. Keep an identical single-offer
// article connected while refreshing its neighbours. Never replay input.
function renderRoomCards(cards, html) {
  const action = '.room-offer-choice[aria-current="true"] button[data-action="offer"]:enabled';
  const held = cards.querySelector(action + ':active');
  const article = held?.closest('article.hotel-room-card');
  const matching = list => [...list.querySelectorAll('button[data-action="offer"]')]
    .filter(button => button.dataset.key === held.dataset.key);
  if (!held?.dataset.key || article?.parentElement !== cards ||
      article.querySelectorAll('.room-offer-choice').length !== 1 || matching(cards).length !== 1) {
    cards.innerHTML = html;
    return;
  }

  const fresh = cards.cloneNode(false);
  fresh.innerHTML = html;
  const matches = matching(fresh);
  const replacement = matches.length === 1 && matches[0].matches(action) &&
    matches[0].closest('article.hotel-room-card');
  if (replacement?.parentElement === fresh) {
    // The host moves the selected price action after rendering. Compare
    // the complete markup in that same state, including labels and price.
    const copy = replacement.cloneNode(true);
    const marker = copy.querySelector('.room-choice-selected');
    const price = copy.querySelector('.hotel-room-price [data-action="select-hotel-offer"]');
    if (marker && price) marker.append(price);
    if (article.isEqualNode(copy)) {
      while (cards.firstChild !== article) cards.firstChild.remove();
      while (cards.lastChild !== article) cards.lastChild.remove();
      while (fresh.firstChild !== replacement) article.before(fresh.firstChild);
      while (fresh.lastChild !== replacement) article.after(fresh.lastChild);
      return;
    }
  }
  cards.replaceChildren(...fresh.childNodes);
}
