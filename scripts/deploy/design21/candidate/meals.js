// Keep the applied meal field short without changing filters or hotel counts.
(() => {
  'use strict';
  const field = document.getElementById('quick-meal');
  const label = document.getElementById('meal-label');
  const dialog = document.getElementById('modal');
  if (!field || !label || !dialog) return;

  let selection = '';
  let summary = '';
  const compact = (first, count) => first + ' и ещё\u00a0' + (count - 1);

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
    summary = compact(first.value, checked.length);
  }, true);

  // The host rewrites both text and title when other fields change.
  // Leave its full title, accessible name and unrecognized selections intact.
  function summarize() {
    const names = field.title;
    if (!names || label.textContent !== names) return;
    if (selection === names) {
      label.textContent = summary;
      return;
    }
    // On load or cancel the URL describes the saved search. While editing
    // it can differ from the form, so require a complete match in order.
    const meals = new URLSearchParams(location.search).get('meals')?.split('|');
    if (!meals || meals.length < 3 || meals.join(' · ') !== names) return;
    if (meals.every(Boolean) && new Set(meals).size === meals.length) {
      label.textContent = compact(meals[0], meals.length);
    }
  }
  new MutationObserver(summarize).observe(field, {attributeFilter:['title']});
  summarize();
})();
