'use strict';
// Isolate the terminal, return-only placeholder from other quote states.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const assets = path.resolve(process.argv[2], 'visual-search');

async function check(page, mode) {
  const result = await page.evaluate(async mode=>{
    const dialog = document.querySelector('dialog');
    const body = document.querySelector('main');
    const footer = document.querySelector('footer');
    dialog.className = mode==='other' ? 'application-dialog' : 'tour-dialog';
    const total = '<div class="footer-total"><span>За всех туристов</span>'+
      '<strong>Цена уточняется</strong><small class="footer-price-status">Цена требует подтверждения</small></div>';
    body.innerHTML = '<section class="flight-summary"><p id="anex-package-status" class="error-text" role="alert">Ошибка проверки</p></section>';
    footer.innerHTML = total+'<button data-action="return-to-results">К результатам поиска</button>';
    const alert = body.querySelector('p');
    const item = footer.querySelector('.footer-total');
    const button = footer.querySelector('button');
    if (mode==='moved') body.append(item);
    if (mode==='pending') alert.setAttribute('role','status');
    if (mode==='empty') alert.textContent='';
    if (mode==='amount') item.querySelector('strong').textContent='200 000 ₽';
    if (mode==='extra') item.append('200 000 ₽');
    if (mode==='live') item.setAttribute('aria-live','polite');
    if (mode==='expired') item.querySelector('small').textContent='Срок подтверждения цены истёк';
    if (mode==='options') body.insertAdjacentHTML('beforeend','<fieldset class="anex-package-options"></fieldset>');
    if (mode==='retry') footer.insertAdjacentHTML('beforeend','<button data-action="anex-package-calculate">Уточнить</button>');
    if (mode==='preview') button.dataset.action='anex-application-preview';
    button.focus();
    const original = footer.innerHTML;
    const message = alert.outerHTML;
    const settle = ()=>new Promise(resolve=>requestAnimationFrame(()=>resolve()));
    await settle();
    body.append(document.createElement('hr'));
    await settle();
    const notices = footer.querySelectorAll('.at21-no-quote');
    return {
      unchanged:footer.innerHTML===original,
      message:alert.isConnected && alert.outerHTML===message,
      focused:document.activeElement===button,
      count:notices.length,
      text:notices[0]?.innerText,
      stale:dialog.textContent.includes('Цена уточняется'),
      alerts:dialog.querySelectorAll('[role="alert"]').length
    };
  },mode);
  assert.ok(result.focused && result.message, mode);
  const terminal = mode==='footer' || mode==='moved';
  assert.equal(result.unchanged,!terminal,mode);
  assert.equal(result.count,terminal?1:0,mode);
  if (terminal) {
    assert.equal(result.text,'Цена не подтверждена');
    assert.equal(result.stale,false);
    assert.equal(result.alerts,1);
  }
  console.log('PASS unconfirmed',mode);
}
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM||undefined});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>r.abort());
    await page.setContent('<dialog id="modal"><main id="modal-body"></main><footer id="modal-footer"></footer></dialog>');
    await page.addScriptTag({path:path.join(assets,'flights.js')});
    await page.evaluate(()=>document.querySelector('dialog').showModal());
    for (const mode of ['footer','moved','pending','empty','amount','extra','live','expired','options','retry','preview','other']) {
      await check(page,mode);
    }
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
