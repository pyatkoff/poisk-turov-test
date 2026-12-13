// The inline editor offers two limits. Keep the user's own upper bound
// visible on the standard action when the host offers a higher price.
(() => {
  'use strict';
  const panel = document.getElementById('inline-search-budget');
  if (!panel) return;
  const rubles = new Intl.NumberFormat('ru-RU');
  function labelLimit() {
    // The host resets the button text and validates both fields before
    // revealing recovery. Leave its errors and live hotel counts intact.
    if (panel.hidden || !panel.querySelector('#budget-recovery:not([hidden])')) return;
    const apply = panel.querySelector('[data-action="apply-budget"]');
    if (apply?.textContent !== 'Применить бюджет' || apply.disabled) return;
    const digits = panel.querySelector('#budget-max')?.value.replace(/\s/g, '');
    if (!digits) return;
    apply.textContent = 'Оставить лимит ' + rubles.format(Number(digits)) + '\u00a0₽';
  }
  new MutationObserver(labelLimit).observe(panel, {
    subtree:true, childList:true, attributeFilter:['hidden']
  });
  labelLimit();
})();
