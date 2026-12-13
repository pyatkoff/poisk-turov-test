// Keep the applied meal field short without changing filters or hotel counts.
(() => {
  'use strict';
  const field = document.getElementById('quick-meal');
  const label = document.getElementById('meal-label');
  const dialog = document.getElementById('modal');
  if (!field || !label || !dialog) return;

  let selection = '';
  let summary = '';
  // Read the picker's actual count before the host closes it. A supplier
  // name can contain a separator, so never infer the count from the title.
  dialog.addEventListener('click', event => {
    if (!event.target.closest('[data-action="apply-meals"]')) return;
    const names = dialog.querySelector('#meal-selection-status')?.textContent;
    const checked = dialog.querySelectorAll('[data-meal-choice]:checked');
    selection = '';
    if (!names || checked.length < 3) return;
    const first = Array.from(checked).find(input => names.startsWith(input.value + ' · '));
    if (!first) return;
    selection = names;
    summary = first.value + ' и ещё\u00a0' + (checked.length - 1);
  }, true);

  // The host rewrites both text and title when other fields change.
  // Leave its full title, accessible name and unrecognized selections intact.
  new MutationObserver(() => {
    if (selection && field.title === selection && label.textContent === selection) {
      label.textContent = summary;
    }
  }).observe(field, {attributeFilter:['title']});
})();
