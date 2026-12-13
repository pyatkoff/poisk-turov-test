'use strict';
// Offline DOM controls for the Design 2.1 candidate. No supplier data or network.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '../scripts/deploy/design21');

async function check(browser, width, height) {
  const page = await browser.newPage({viewport:{width,height}, serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => route.abort());
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    #modal-body {height:350px;overflow:auto;overflow-anchor:none}
    .anex-pair-option {display:block;min-height:110px}
    .room-offer-choice {padding:8px}
    #modal-footer {display:flex;gap:10px}
    .anex-application-price {display:grid;grid-template-columns:1.3fr 1fr;min-width:0}
    .anex-application-listing {grid-column:2;grid-row:1 / span 2}
    .anex-application-listing strong {display:block}
  </style><main id="modal-body"></main>`);
  for (const file of ['flights.css', 'candidate/ui.css']) await page.addStyleTag({path:path.join(root,file)});
  await page.addScriptTag({path:path.join(root,'candidate/flights.js')});
  const result = await page.evaluate(async () => {
    const body = document.querySelector('#modal-body');
    const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));
    const selected = () => body.querySelector('input:checked');
    const filter = () => body.querySelector('.at21-find select');
    const ids = Array.from({length:10}, (_,i) => i+1);
    const render = order => {
      body.innerHTML = '<div class="anex-package-options">' + order.map(id =>
        `<label class="anex-pair-option">
          <input type="radio" name="anex-package-choice" value="${id}" ${id===6?'checked':''}>
          <div class="anex-package-leg"><div class="flight-option-leg">${id%2?'Jet':'Sky'} · SU 10${id} · 10:00 · 14:25 · SVO · AYT</div></div>
        </label>`).join('') + '</div><div style="height:600px"></div>';
    };
    // The pinned dialog restores the pair's row, before the observer runs.
    const position = () => selected().closest('label').getBoundingClientRect().top;
    const restore = async order => {
      const previous = position();
      render(order);
      selected().focus({preventScroll:true});
      body.scrollTop += position() - previous;
      await frame();
      return {delta:position()-previous, choice:selected().value, filter:filter().value,
        focused:selected()===document.activeElement};
    };
    render(ids);
    await frame();
    filter().value='sky-10:00';
    filter().dispatchEvent(new Event('change'));
    selected().scrollIntoView({block:'center'});
    const pending = await restore(ids);
    const reordered = await restore([3,1,2,4,5,6,7,8,9,10]);
    render(ids.slice(0,5));
    await frame();
    render(ids);
    await frame();
    const reset = filter().value;
    const row = price => `<div class="room-offer-choice"><div class="hotel-room-price">
      <strong>${price} ₽</strong><button aria-label="Подробности тура: Номер, ${price} ₽">Выбрать</button>
    </div></div>`;
    body.innerHTML = '<div style="height:500px"></div><div class="room-offer-list">'+
      row(50000)+row(51000)+'</div><div style="height:600px"></div>';
    body.scrollTop=420;
    const button=body.querySelector('button');
    button.focus({preventScroll:true});
    const top=button.getBoundingClientRect().top;
    await frame();
    const roomDelta=button.getBoundingClientRect().top-top;
    const note=!!body.querySelector('.at21-compare');
    document.body.className='application-dialog';
    document.body.insertAdjacentHTML('beforeend',`<footer id="modal-footer">
      <div class="footer-total anex-application-price"><span>Подтверждённая цена за всех</span>
      <strong>135 678,9 ₽</strong><div class="anex-application-listing">
      <span>Предварительная цена в выдаче</span><strong>121 000 ₽</strong></div></div>
      <button class="primary">Проверить заявку</button></footer>`);
    const sums = [...document.querySelectorAll('footer strong')].map(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getClientRects().length;
    });
    return {pending,reordered,reset,roomDelta,note,sums};
  });
  assert.deepEqual(errors,[]);
  for (const state of [result.pending,result.reordered]) {
    assert.ok(Math.abs(state.delta)<=1,JSON.stringify(state));
    assert.equal(state.filter,'sky-10:00');
    assert.equal(state.choice,'6');
    assert.ok(state.focused);
  }
  assert.equal(result.reset,'');
  assert.ok(result.note && Math.abs(result.roomDelta)<=1);
  assert.deepEqual(result.sums,[1,1]);
  console.log('PASS',width,height,result);
  await page.close();
}

// Keep the supplier's original status node, even though the host renders
// progress after the fieldset and a terminal refusal before it.
async function checkQuoteMessages(browser) {
  const page = await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*', route=>route.abort());
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    * {box-sizing:border-box}
    body {margin:0;padding:16px;font-family:Arial,sans-serif}
    section {display:grid;gap:8px;grid-template-columns:minmax(0,1fr)}
    p {margin:0;font-size:.875rem;line-height:1.5}
    fieldset {min-width:0;margin:0;height:200px}
    .error-text {padding:12px}
    </style><div class="tour-dialog"><section class="flight-summary"></section></div>`);
  await page.addStyleTag({path:path.join(root,'candidate/ui.css')});
  for (const [width,size] of [[390,16],[430,20],[320,24],[900,16]]) {
    await page.setViewportSize({width,height:844});
    const {ready,pending,failed,long,other} = await page.evaluate(size=>{
      document.documentElement.style.fontSize=size+'px';
      const host=document.querySelector('section');
      const list='<fieldset class="anex-package-options"><legend>Перелёт туда и обратно</legend></fieldset>';
      const render=markup=>{
        host.innerHTML=markup;
        const field=host.querySelector('fieldset').getBoundingClientRect();
        const message=host.querySelector('p');
        const rect=message.getBoundingClientRect();
        return {y:field.top,bottom:field.bottom,end:rect.bottom,clip:getComputedStyle(message).clipPath,
          height:rect.height,overflow:message.scrollWidth-message.clientWidth,
          alerts:host.querySelectorAll('[role="alert"]').length};
      };
      const text='ANEX не подтвердил расчёт выбранного тура. Цена и наличие требуют уточнения.';
      const alert='<p role="alert" id="anex-package-status" class="error-text">';
      return {
        ready:render('<p id="anex-flight-price-status">Выберите перелёт для расчёта полной цены тура.</p>'+
          list+'<p role="status" id="anex-package-status"></p>'),
        pending:render(list+'<p role="status" class="at21-quote-live" id="anex-package-status">'+
          'Уточняем полную цену тура с выбранным перелётом…</p>'),
        failed:render(alert+text+'</p>'+list),
        long:render(alert+(text+' ').repeat(5)+'</p>'+list),
        other:render(list+alert+text+'</p>')
      };
    },size);
    for (const state of [ready,pending,failed,long]) {
      assert.ok(state.end<=state.y && state.height>0 && state.overflow<=1,JSON.stringify({width,state}));
      assert.equal(state.clip,'none');
    }
    assert.equal(ready.y,pending.y);
    assert.equal(pending.y,failed.y);
    assert.equal(ready.bottom,pending.bottom);
    assert.equal(failed.alerts,1);
    assert.ok(long.height>failed.height);
    assert.ok(other.end>other.bottom,'non-terminal messages stay below the list');
  }
  await page.close();
  console.log('PASS quote message position, wrapping and isolation');
}

async function checkSelectionSummary(browser) {
  const page = await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*', route => route.abort());
  const fallback = 'Рейс пока не выбран';
  const hint = 'Перелёт — в деталях тура';
  const key = 'anex%3Atest';
  const warning = 'Цена и условия требуют проверки';
  const source = 'Цена из выдачи · требует проверки';
  const labels = (caption, status, amount) =>
    `<span>${caption}</span><strong>${amount}</strong><small>${status}</small>`;
  const panel = (text, selected = key, offer = selected, price = labels(warning,source,'123 000 ₽')) =>
    `<section class="current-card-selection" data-selected-key="${selected}">
      <button data-card-selection="true" data-action="offer" data-key="${offer}">123 000 ₽</button>
      <div class="card-selection-price">${price}</div>
      <div class="card-selection-trip"><p>26 дек</p><p>${text}</p></div>
    </section>`;
  const card = html => `<article class="hotel-card">${html}</article>`;
  await page.setContent('<main id="cards">'+card(panel(fallback))+'</main>');
  const lines = page.locator('.card-selection-trip p:last-child');
  const prices = page.locator('.card-selection-price');
  const priceText = () => prices.evaluateAll(nodes => nodes.map(node => [...node.children].map(el => el.textContent)));
  const revised = ['Цена из поиска', '123 000 ₽', 'Проверка цены и условий — в\u00a0деталях'];
  const original = [warning, '123 000 ₽', source];
  const button = await page.locator('button').elementHandle();
  await page.addScriptTag({path:path.join(root,'candidate/cards.js')});
  assert.deepEqual(await lines.allTextContents(),[hint]);
  assert.deepEqual(await priceText(),[revised]);
  assert.ok(await button.evaluate(el => el === document.querySelector('button') && el.textContent === '123 000 ₽'));
  const itinerary = 'SU 422 · 10:25';
  const alert = 'Срок действия цены истёк';
  const controls = [
    panel(fallback), panel(itinerary), panel(alert), panel(fallback,'other%3Atest'),
    panel(fallback,key,'anex%3Aother'), panel('<mark>'+fallback+'</mark>'),
    panel(fallback).replace(/<button.*?<\/button>/,'')
  ];
  await page.locator('#cards').evaluate((el,html) => { el.innerHTML = html; },controls.map(card).join(''));
  assert.deepEqual(await lines.allTextContents(),[hint,itinerary,alert,fallback,fallback,fallback,fallback]);
  assert.equal(await page.locator('mark').count(),1);
  assert.deepEqual(await priceText(),[revised,revised,revised,original,original,revised,original]);
  for (const text of [itinerary,fallback,fallback]) {
    await page.locator('section').first().evaluate((el,html) => { el.outerHTML = html; },panel(text));
    assert.equal(await lines.first().textContent(),text === itinerary ? itinerary : hint);
    assert.equal(await lines.count(),controls.length);
    assert.deepEqual((await priceText())[0],revised);
  }
  for (const [caption,status,amount = '123 000 ₽'] of [
    [warning,source,'Уточняется'],
    ['За всех туристов',source], [warning,'Цена из выдачи · не подтверждена'],
    [warning,'Доплата за младенца уточняется'], [warning,'Цена после актуализации'],
    [warning,'<b>'+source+'</b>'], ['<b>'+warning+'</b>',source]
  ]) {
    const price = labels(caption,status,amount);
    const html = panel(fallback,key,key,price);
    await page.locator('#cards').evaluate((el,html) => { el.innerHTML = html; },html);
    assert.equal(await prices.innerHTML(),price);
  }
  await page.close();
  console.log('PASS ANEX selection summary, refresh and provider isolation');
}

async function checkBudgetCurrency(browser) {
  const page = await browser.newPage({viewport:{width:430,height:932},serviceWorkers:'block'});
  await page.route('**/*', route => route.abort());
  await page.setContent(`<!doctype html><html lang="ru"><meta charset="utf-8">
    <style>body {font:16px Arial} dialog {width:360px} small {font-size:1em}</style>
    <dialog open class="tour-dialog"><div id="modal-body">
      <div id="anex-package-status"></div>
      <p class="quote-price-change" role="status">
        <span>В поиске 123 000 ₽ → после проверки 1 234 567,89 ₽</span>
        <small class="anex-budget-warning"><strong>На 954 567,89 ₽ выше вашего бюджета</strong> (до 280 000 ₽).</small>
      </p>
    </div><div id="modal-footer"></div></dialog></html>`);
  await page.addScriptTag({path:path.join(root,'candidate/flights.js')});
  const result = await page.evaluate(() => {
    const dialog = document.querySelector('dialog'), body = document.querySelector('#modal-body');
    const warning = dialog.querySelector('small'), strong = warning.querySelector('strong');
    const quote = dialog.querySelector('p');
    const initial = quote.textContent;
    const render = () => window.AnyTourFlights21.enhance(body);
    render();
    const stable = initial === quote.textContent && strong === warning.querySelector('strong');
    const compare = quote.querySelector('span').textContent;
    dialog.className = 'application-dialog';
    const price = document.createElement('div');
    price.className = 'anex-application-price';
    document.querySelector('#modal-footer').append(price);
    const locations = [price.parentNode,body].map(parent => {
      parent.append(price);
      price.innerHTML = '<small class="anex-budget-warning"><strong>На 1 000 ₽ выше бюджета</strong> (до 280 000 ₽).</small>';
      render();
      return price.textContent;
    });
    body.innerHTML = '<p class="quote-price-change" role="status"><span>Другая цена 100 ₽</span></p>';
    dialog.className = 'tour-dialog';
    render();
    return {stable,compare,budget:warning.textContent,locations,other:body.textContent};
  });
  assert.ok(result.stable);
  assert.equal(result.compare,'В поиске 123 000 ₽ → после проверки 1 234 567,89 ₽');
  assert.equal(result.budget,'На 954 567,89 ₽ выше вашего бюджета (до 280 000 ₽).');
  for (const text of result.locations) assert.equal(text,'На 1 000 ₽ выше бюджета (до 280 000 ₽).');
  assert.equal(result.other,'Другая цена 100 ₽');
  await page.close();
  console.log('PASS currency, budget, repeated render and other provider isolation');
}

async function checkSearchAmount(browser) {
  const page = await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*', route => route.abort());
  await page.setContent('<dialog open class="tour-dialog"><div id="modal-body"></div><footer id="modal-footer"></footer></dialog>');
  await page.addScriptTag({path:path.join(root,'candidate/flights.js')});
  const source = 'Цена из выдачи · требует проверки';
  const revised = ['Цена из поиска','За всех · требует проверки'];
  const render = async (action, status = source, amount = '121 000 ₽', caption = 'За всех туристов') => {
    const total = '<div class="footer-total selected-tour-total"><span>'+caption+'</span>'+
      '<strong id="detail-total">'+amount+'</strong><small class="footer-price-status">'+status+'</small>'+
      '<details open><summary>Детали цены</summary>Сборы</details></div>';
    return page.evaluate(async ({total,action}) => {
      const body = document.querySelector('#modal-body'), footer = document.querySelector('#modal-footer');
      body.replaceChildren(document.createElement('section'));
      footer.innerHTML = total+'<button data-action='+action+'>Далее</button>';
      const price = footer.firstChild, value = price.querySelector('strong'), details = price.lastChild;
      await Promise.resolve();
      const labels = () => [price.firstChild.innerHTML,price.querySelector('small').innerHTML];
      const first = labels();
      body.append(price);
      await Promise.resolve();
      return [first,labels(),value===price.querySelector('strong') && details===price.lastChild && details.open];
    },{total,action});
  };
  const select = 'select-anex-tour', caption = 'За всех туристов';
  assert.deepEqual(await render(select),[revised,revised,true]);
  for (const [action, status, amount, title = caption] of [
    [select,source,'Цена уточняется'],
    [select,source,undefined,'<em>'+caption+'</em>'],
    [select,'<em>'+source+'</em>'],
    [select,'Доплата за младенца уточняется'],
    [select,'Цена после актуализации'],
    [select+' disabled',source],
    ['anex-application-preview',source]
  ]) {
    assert.deepEqual(await render(action,status,amount,title),[[title,status],[title,status],true]);
  }
  assert.deepEqual(await render(select),[revised,revised,true]);
  await page.close();
  console.log('PASS search amount, status guards and disclosure after return');
}

// The host measures the price in both positions before deciding where
// it fits. A much taller docked price can repeatedly reverse that decision.
async function checkTourPrice(browser) {
  const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  await page.route('**/*', route => route.abort());
  await page.setContent(`<!doctype html><html lang="ru"><meta charset="utf-8">
    <style>
      html {font:32px Arial,sans-serif}
      body {margin:0 16px}
      .footer-total {overflow-wrap:anywhere}
      #modal-footer .footer-total {display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px}
      #modal-footer strong {grid-area:1/2/3/3}
      span,small {display:block;font-size:.875rem}
      strong {font-size:1.625rem;letter-spacing:-.04em}
    </style>
    <div class="tour-dialog">
      <div id="modal-body"></div>
      <div id="modal-footer">
        <div class="footer-total selected-tour-total">
          <span>За всех туристов</span><strong>121 000 ₽</strong>
          <small>Цена из выдачи · требует проверки</small>
        </div>
        <button data-action="select-anex-tour">Выбрать перелёт и уточнить цену</button>
      </div>
    </div></html>`);
  await page.addStyleTag({path:path.join(root,'candidate/ui.css')});
  for (const width of [390,430,320]) {
    await page.setViewportSize({width,height:844});
    const sizes = await page.evaluate(() => {
      const total = document.querySelector('.footer-total');
      const stats = () => {
        const lines = tag => {
          const range = document.createRange();
          range.selectNodeContents(total.querySelector(tag));
          return range.getClientRects().length;
        };
        return [total.offsetHeight,lines('span'),lines('strong'),total.scrollWidth-total.clientWidth];
      };
      const docked = stats();
      document.querySelector('#modal-body').append(total);
      const scrolling = stats();
      document.querySelector('#modal-footer').prepend(total);
      return [docked,scrolling];
    });
    assert.deepEqual(sizes[0].slice(1),[1,1,0]);
    assert.deepEqual(sizes[0],sizes[1]);
  }
  await page.close();
  console.log('PASS stable search price before reopening ANEX flights');
}

async function checkConfirmationTitle(browser) {
  const page = await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*', route => route.abort());
  await page.setContent(`<!doctype html><html lang="ru"><meta charset="utf-8">
    <style>
      body {margin:0;font-family:Arial,sans-serif}
      .modal-header {display:grid;grid-template-columns:44px minmax(0,1fr) 44px;
        gap:12px;align-items:center;padding:10px 16px}
      .modal-header > div {min-width:0}
      .modal-header button {width:44px;height:44px}
      h2 {font-size:1.375rem;line-height:1.3;overflow-wrap:anywhere;margin:0}
    </style>
    <div id="modal" class="tour-dialog">
      <div class="modal-header">
        <button id="modal-back">←</button>
        <div><h2 id="modal-title">Цена тура подтверждена</h2></div>
        <button data-action="close-modal">×</button>
      </div>
      <p id="anex-package-status"></p>
      <div id="modal-footer"><button data-action="anex-application-preview">К заявке</button></div>
    </div></html>`);
  await page.addStyleTag({path:path.join(root,'candidate/ui.css')});
  for (const [width,size,confirmed,below] of [
    [390,32,true,true],[430,32,true,true],[390,16,true,false],
    [430,32,false,false],[760,32,true,false],[1280,32,true,false]
  ]) {
    await page.setViewportSize({width,height:844});
    const result = await page.evaluate(({size,confirmed}) => {
      document.documentElement.style.fontSize = size+'px';
      document.querySelector('#modal-footer button').dataset.action =
        confirmed ? 'anex-application-preview' : 'anex-package-calculate';
      const title = document.querySelector('#modal-title');
      const range = document.createRange();
      range.setStart(title.firstChild,title.textContent.lastIndexOf(' ')+1);
      range.setEnd(title.firstChild,title.textContent.length);
      const controls = [...document.querySelectorAll('.modal-header button')];
      const visible = controls.every(button => {
        const r = button.getBoundingClientRect();
        return r.width >= 44 && r.height >= 44 && button.contains(document.elementFromPoint(r.x+22,r.y+22));
      });
      return {visible,lines:range.getClientRects().length,size:parseFloat(getComputedStyle(title).fontSize),
        below:controls.every(b => title.getBoundingClientRect().top >= b.getBoundingClientRect().bottom)};
    },{size,confirmed});
    assert.equal(result.below,below);
    assert.ok(result.visible);
    assert.equal(result.size,1.375*size);
    if (confirmed) assert.equal(result.lines,1);
  }
  await page.close();
  console.log('PASS confirmed quote title, controls and calculation isolation');
}

async function checkReturningBudget(browser) {
  const page = await browser.newPage({viewport:{width:430,height:980},serviceWorkers:'block'});
  await page.route('**/*', route => route.abort());
  await page.setContent(`<!doctype html><style>
    #modal-body {height:640px;overflow:auto;overflow-anchor:none}
    .anex-application-price {height:480px}
    .anex-budget-warning {display:block;height:120px}
  </style><dialog open class="application-dialog">
    <div id="modal-body">
      <div style="height:1400px"><input name="phone"></div>
      <div class="anex-application-price"><div style="height:360px">Цена</div>
        <small class="anex-budget-warning">Превышение бюджета</small></div>
    </div><div id="modal-footer"></div>
  </dialog>`);
  await page.addScriptTag({path:path.join(root,'candidate/flights.js')});
  for (const mode of ['end','near','same-frame','up','focus','replaced','oversize','no-warning']) {
    const result = await page.evaluate(async mode => {
      const body = document.querySelector('#modal-body');
      const footer = document.querySelector('#modal-footer');
      const price = body.querySelector('.anex-application-price');
      const warning = price.querySelector('small');
      const settle = () => new Promise(resolve => requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      document.activeElement.blur();
      warning.classList.toggle('anex-budget-warning',mode!=='no-warning');
      body.style.height = '640px';
      body.scrollTop = 0;
      await settle();
      body.scrollTop = body.scrollHeight - body.clientHeight - (mode==='near'?20:0);
      await settle();
      // Docking clamps scrollTop. A later resize leaves a gap without user input.
      if (mode==='same-frame') body.scrollTop -= 250;
      footer.append(price);
      body.style.height = '260px';
      await settle();
      body.style.height = '225px';
      if (mode==='up') body.scrollTop -= 90;
      if (mode==='focus') body.querySelector('input').focus({preventScroll:true});
      await settle();
      const before = body.scrollTop;
      if (mode==='replaced') price.replaceWith(price.cloneNode(true));
      body.append(footer.firstElementChild);
      body.style.height = mode==='oversize'?'420px':'640px';
      await settle();
      return {before,after:body.scrollTop,remaining:body.scrollHeight-body.clientHeight-body.scrollTop};
    },mode);
    if (mode==='end') assert.equal(result.remaining,0);
    else assert.equal(result.after,result.before,mode);
  }
  await page.close();
  console.log('PASS budget follows only a previously read end of the application');
}

async function checkCommentLabel(browser) {
  const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><style>
    html {font-size:32px}
    #modal-body {width:350px;height:650px;overflow:auto;overflow-anchor:none}
    label {display:block;font-size:28px;line-height:42px}
    textarea {display:block;box-sizing:border-box;font:32px/1.5 Arial}
    .application-dialog #prototype-lead-form textarea.input {height:auto;min-height:96px;resize:vertical}
    .application-dialog #modal-body #prototype-lead-form .input {padding:10px 12px}
  </style><dialog open class="application-dialog">
    <div id="modal-body"><div style="height:900px"></div>
      <form id="prototype-lead-form"><div class="form-row"><label>Комментарий<br>(необязательно)
        <textarea class="input" name="comment" rows="3"></textarea></label></div></form>
      <div style="height:700px"></div>
      <div class="anex-application-price"><small class="anex-budget-warning">Выше бюджета</small></div>
    </div><div id="modal-footer"></div>
  </dialog>`);
  await page.addStyleTag({path:path.join(root,'candidate/ui.css')});
  await page.addScriptTag({path:path.join(root,'candidate/flights.js')});
  const inspect = (height,manual=0) => page.evaluate(async ({height,manual}) => {
    const body = document.querySelector('#modal-body'), price = document.querySelector('.anex-application-price');
    const field = body.querySelector('textarea'), rect = el => el.getBoundingClientRect();
    const settle = () => new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    body.append(price);
    body.style.height = '650px';
    field.style.height = manual ? manual+'px' : '';
    body.scrollTop = 0;
    await settle();
    field.scrollIntoView({block:'center'});
    await settle();
    const initial = rect(field).height;
    document.querySelector('#modal-footer').append(price);
    body.style.height = height+'px';
    await settle();
    return {initial,height:rect(field).height,top:rect(field.closest('label')).top-rect(body).top,
      bottom:rect(body).bottom-rect(field).bottom,lines:(field.clientHeight-
        2*parseFloat(getComputedStyle(field).paddingBlockStart))/parseFloat(getComputedStyle(field).lineHeight)};
  },{height,manual});
  for (const height of [208,227,261]) {
    const result = await inspect(height);
    assert.ok(result.top>=0 && result.bottom>=0,JSON.stringify(result));
    assert.equal(result.initial,result.height);
    assert.ok(result.lines>=2);
  }
  const resized = await inspect(227,190);
  assert.equal(resized.height,190);
  assert.ok(resized.bottom>=0 && resized.bottom<5);
  await page.evaluate(()=>document.querySelector('small').remove());
  assert.equal((await inspect(300)).lines,3);
  await page.close();
  console.log('PASS mobile comment label, two readable lines and manual resize');
}

async function checkPinnedApplication(browser) {
  const page = await browser.newPage({viewport:{width:430,height:970},serviceWorkers:'block'});
  await page.route('**/*', route => route.abort());
  await page.setContent(`<!doctype html><style>
    #modal-body {height:700px;overflow:auto;overflow-anchor:none}
    textarea {display:block;height:150px}
  </style><dialog open class="application-dialog">
    <div id="modal-body"><div style="height:900px"></div>
      <textarea name="comment"></textarea><div style="height:700px"></div>
      <div class="footer-total anex-application-price">Цена</div>
    </div><div id="modal-footer"></div>
  </dialog>`);
  await page.addScriptTag({path:path.join(root,'candidate/flights.js')});
  const run = (scroll,active=false,anex=true) => page.evaluate(async args => {
    const body = document.querySelector('#modal-body');
    const price = document.querySelector('.footer-total');
    const field = body.querySelector('textarea');
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    field.blur();
    price.classList.toggle('anex-application-price',args.anex);
    body.append(price);
    body.style.height = '700px';
    body.scrollTop = 0;
    await frame();
    if (args.active) field.focus({preventScroll:true});
    body.scrollTop = args.scroll;
    await frame();
    await frame();
    document.querySelector('#modal-footer').append(price);
    body.style.height = '240px';
    await frame();
    const rect = field.getBoundingClientRect(), view = body.getBoundingClientRect();
    return {scroll:body.scrollTop, visible:rect.top>=view.top && rect.bottom<=view.bottom,
      active:document.activeElement===field};
  },{scroll,active,anex});
  const centered = await run(630);
  assert.ok(centered.visible && !centered.active);
  assert.equal((await run(860)).scroll,860); // already visible
  assert.equal((await run(470)).scroll,470); // visible near the bottom, outside the middle third
  assert.equal((await run(0)).scroll,0); // no reading position
  assert.equal((await run(1070)).scroll,1070); // reading past the field
  assert.equal((await run(630,true)).scroll,630); // host owns focus
  assert.equal((await run(630,false,false)).scroll,630);
  await page.close();
  console.log('PASS manual reading position when application price docks');
}

async function checkApplicationPrice(browser) {
  const page = await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
  await page.route('**/*', route => route.abort());
  await page.setContent(`<!doctype html><html lang="ru"><meta charset="utf-8">
    <style>
      body {font-family:Arial,sans-serif}
      .footer-total {display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)}
      .footer-total > strong {font-size:1.75rem;overflow-wrap:anywhere}
      .anex-application-listing {grid-column:2;grid-row:1 / span 2}
    </style>
    <div class="application-dialog"><footer id="modal-footer">
      <div class="footer-total anex-application-price" style="width:587px;flex:none">
        <span>Подтверждённая цена за всех</span><strong>1 234 567,89 ₽</strong>
        <div class="anex-application-listing"><span>Предварительная цена в выдаче</span>
          <strong>123 000 ₽</strong></div>
      </div>
    </footer></div></html>`);
  await page.addStyleTag({path:path.join(root,'candidate/ui.css')});
  for (const size of [16,32]) {
    const amounts = await page.evaluate(size => {
      document.documentElement.style.fontSize = size+'px';
      return [...document.querySelectorAll('strong')].map(e => {
        const range = document.createRange();
        range.selectNodeContents(e);
        const [first] = range.getClientRects();
        return {lines:range.getClientRects().length,bottom:first.bottom,top:first.top};
      });
    },size);
    assert.deepEqual(amounts.map(a => a.lines),[1,1]);
    assert.equal(amounts[0].bottom <= amounts[1].top,size===32);
  }
  // Real desktop footer: the review action competes with the price for width.
  await page.addStyleTag({content:`
    body {margin:0}
    #modal-footer {display:flex;flex-wrap:wrap;gap:20px;align-items:center}
    #modal-footer .footer-total {flex:1 1 270px;min-width:0}
    #modal-footer .footer-total > strong {letter-spacing:-.03em}
    #modal-footer .primary {box-sizing:border-box;padding:12px 24px;font:bold 1rem Arial}
  `});
  await page.evaluate(() => {
    document.querySelector('.footer-total').removeAttribute('style');
    const button = document.createElement('button');
    button.className = 'primary';
    button.textContent = 'Проверить заявку';
    document.querySelector('#modal-footer').append(button);
  });
  for (const [width,size] of [[761,32],[820,32],[761,28],[761,16],[1280,32]]) {
    await page.setViewportSize({width,height:900});
    const layout = await page.evaluate(size => {
      document.documentElement.style.fontSize = size+'px';
      const footer = document.querySelector('#modal-footer');
      footer.style.width = (innerWidth-90)+'px';
      const button = footer.querySelector('button');
      const price = footer.querySelector('strong');
      const lines = el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length;
      };
      return [lines(price), lines(button), footer.scrollWidth <= footer.clientWidth,
        button.scrollWidth <= button.clientWidth, price.getBoundingClientRect().right <= button.getBoundingClientRect().left];
    },size);
    assert.deepEqual(layout,[1, width <= 820 && size >= 28 ? 2 : 1, true, true, true], width+' / '+size);
  }
  await page.close();
  console.log('PASS desktop application price and cents at 200%');
}

async function checkBudgetBreakdown(browser) {
  const page = await browser.newPage({viewport:{width:430,height:932},serviceWorkers:'block'});
  await page.route('**/*', route => route.abort());
  await page.setContent(`<!doctype html><html lang="ru"><meta charset="utf-8">
    <style>
      body {font-family:Arial,sans-serif;margin:16px}
      .footer-total {display:grid;gap:2px;font-size:.875rem}
      .anex-application-listing {display:grid}
    </style>
    <div class="application-dialog"><div id="modal-body"></div><div id="modal-footer">
      <div class="footer-total anex-application-price">
        <span>Подтверждённая цена за всех</span><strong>1 234 567,89 ₽</strong>
        <div class="anex-application-listing"><span>Предварительная цена в выдаче</span>
          <strong>123 000 ₽</strong></div>
        <small>Цена тура с перелётом</small>
        <small class="anex-budget-warning">Выше вашего бюджета</small>
      </div>
    </div></div></html>`);
  await page.addStyleTag({path:path.join(root,'candidate/ui.css')});
  for (const parent of ['modal-footer','modal-body']) {
    for (const size of [16,32]) {
      const result = await page.evaluate(({parent,size}) => {
        document.documentElement.style.fontSize = size+'px';
        const price = document.querySelector('.footer-total');
        document.getElementById(parent).append(price);
        const gaps = [...price.querySelectorAll('.anex-application-listing,.anex-budget-warning')]
          .map(e => e.getBoundingClientRect().top - e.previousElementSibling.getBoundingClientRect().bottom);
        const lines = [...price.querySelectorAll('strong')].map(e => {
          const range = document.createRange();
          range.selectNodeContents(e);
          return range.getClientRects().length;
        });
        return {gaps,lines,overflow:price.scrollWidth-price.clientWidth};
      },{parent,size});
      assert.deepEqual(result.lines,[1,1]);
      assert.equal(result.overflow,0);
      for (const gap of result.gaps) assert.equal(gap >= 12,size===32,parent+' at '+size+'px');
    }
  }
  await page.close();
  console.log('PASS mobile budget and comparison in both price locations');
}

async function checkStaySummary(browser, dialog) {
  const page = await browser.newPage({serviceWorkers:'block',locale:'ru-RU'});
  await page.route('**/*', route => route.abort());
  const fields = [['Номер','Семейный номер с видом на море'],['Питание','Всё включено'],
    ['Размещение','Двое взрослых'],['Оператор','ANEX']];
  await page.setContent(`<!doctype html><html lang="ru"><meta charset="utf-8">
    <div class="${dialog}"><section class="chosen-stay">
      <dl class="saved-stay-summary">${fields.map(([key,value]) =>
        `<div><dt>${key}</dt><dd>${value}</dd></div>`).join('')}</dl>
    </section></div></html>`);
  // Standalone runs use the host's fixed label column without a donor bundle.
  if (process.argv[2]) {
    for (const file of ['styles.css','mobile-controls-v1.css','ui.css']) {
      await page.addStyleTag({path:path.join(process.argv[2],'visual-search',file)});
    }
  } else {
    await page.addStyleTag({content:`
      body {font-family:Arial,sans-serif}
      .saved-stay-summary > div {display:grid;grid-template-columns:100px minmax(0,1fr);gap:12px}
      dt,dd {font-size:.875rem;line-height:1.5;margin:0;min-width:0;overflow-wrap:anywhere}
    `});
    await page.addStyleTag({path:path.join(root,'candidate/ui.css')});
  }
  for (const [width,size,stack] of [
    [258,16,false],[326,16,false],[326,20,false],[366,24,false],
    [326,32,true],[358,32,true],[366,32,true],[398,32,true],[600,32,false]
  ]) {
    const rows = await page.evaluate(({width,size}) => {
      document.documentElement.style.fontSize = size+'px';
      document.querySelector('.chosen-stay').style.width = width+'px';
      return [...document.querySelectorAll('dt')].map(dt => {
        const dd = dt.nextElementSibling;
        const a = dt.getBoundingClientRect(), b = dd.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(dt);
        return {label:dt.textContent, lines:range.getClientRects().length,
          stacked:b.top >= a.bottom, side:b.left >= a.right,
          overflow:Math.max(dt.scrollWidth-dt.clientWidth,dd.scrollWidth-dd.clientWidth)};
      });
    },{width,size});
    for (const row of rows) {
      assert.equal(row.lines,1,`${row.label} at ${width}px / ${size}px`);
      assert.equal(row.stacked,stack);
      assert.equal(row.side,!stack);
      assert.ok(row.overflow <= 1);
    }
  }
  await page.close();
  console.log('PASS stay labels and values at normal and enlarged text sizes', dialog);
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  try {
    await checkCommentLabel(browser);
    await checkReturningBudget(browser);
    await checkPinnedApplication(browser);
    await checkBudgetCurrency(browser);
    await checkSearchAmount(browser);
    await checkTourPrice(browser);
    await checkConfirmationTitle(browser);
    await checkApplicationPrice(browser);
    await checkBudgetBreakdown(browser);
    await checkStaySummary(browser,'application-dialog');
    await checkStaySummary(browser,'tour-dialog');
    await checkSelectionSummary(browser);
    await checkQuoteMessages(browser);
    for (const size of [[390,844],[430,932],[1280,720],[1440,900]]) await check(browser,...size);
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
