'use strict';
// Offline CSS regression using the local_candidate=True bundle, with the
// same label structure as the ANEX quote and no supplier or API calls.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const assets = path.resolve(process.argv[2], 'visual-search');

const out = 'Jet · SU 108 · 10:00 · 14:25 · Москва SVO · Стамбул IST / Sky · SU 256 · 16:00 · 17:20 · Стамбул IST · Анталья AYT';
const back = 'Sky · SU 208 · 16:00 · 20:30 · Анталья AYT · Москва SVO';
const unknown = 'Обратный перелёт уточняется';
const different = out.replace('Стамбул IST /', 'Стамбул SAW /');
const incomplete = out.replace('Стамбул IST /', 'Стамбул /');

function row(id, flight, price, outbound = out) {
  return `<label class="flight-option anex-pair-option">
    <div class="flight-option-heading">
      <input type="radio" name="anex-package-choice" value="${id}" ${id===1?'checked':''}>
      <span>
        <span class="flight-option-caption"><strong>Вариант ${id}</strong>
          <em class="flight-option-selected">Выбрано</em></span>
        <span class="anex-package-leg"><strong>Туда</strong><small class="flight-option-leg">${outbound}</small></span>
        <span class="anex-package-leg"><strong>Обратно</strong><small class="flight-option-leg">${flight}</small></span>
        <small class="flight-option-price">${price}</small>
      </span>
    </div>
  </label>`;
}

async function shortQuote(browser) {
  const page=await browser.newPage({viewport:{width:1280,height:560}});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><html style="font-size:32px">
    <dialog id="modal" class="wide-dialog tour-dialog tour-flight-editing">
      <div class="modal-header">
        <button class="icon-button" id="modal-back" data-action="modal-back"></button>
        <div><p class="eyebrow" id="modal-kicker">ANEX · АКТУАЛИЗАЦИЯ</p>
          <h2 id="modal-title">Перелёт и цена тура</h2></div>
        <button class="icon-button" data-action="close-modal"></button>
      </div>
      <div id="modal-body"><div style="height:1600px"></div></div>
      <div id="modal-footer">
        <div class="footer-total"><span>За всех туристов</span><strong>Нужен расчёт</strong>
          <small class="footer-price-status at21-choice-note">Выбран вариант 40</small></div>
        <button class="primary" data-action="anex-package-calculate">Уточнить цену варианта 40</button>
      </div>
    </dialog>`);
  for (const file of ['styles.css','mobile-controls-v1.css','ui.css','flights.css']) {
    await page.addStyleTag({path:path.join(assets,file)});
  }
  await page.evaluate(()=>document.querySelector('dialog').showModal());
  for (const confirmed of [false,true]) {
    if (confirmed) await page.evaluate(()=>{
      document.querySelector('dialog').classList.remove('tour-flight-editing');
      document.querySelector('#modal-title').textContent='Цена тура подтверждена';
      document.querySelector('strong').textContent='1\u00a0312\u00a0975,5 ₽';
      const status=document.querySelector('small');
      status.classList.remove('at21-choice-note');
      status.textContent='Подтверждённая цена';
      const button=document.querySelector('.primary');
      button.dataset.action='anex-application-preview';
      button.textContent='К заявке';
    });
    const result=await page.evaluate(()=>{
      const q=s=>document.querySelector(s);
      const amount=q('strong');
      const b=q('#modal-body').getBoundingClientRect();
      const targets=[...document.querySelectorAll('button')].every(e=>{
        const r=e.getBoundingClientRect();
        return r.height>=44 && r.width>=44 && r.top>=0 && r.bottom<=innerHeight &&
          e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      });
      return {targets,height:b.height,priceTop:amount.getBoundingClientRect().top-b.bottom,
        lines:Math.round(amount.offsetHeight/parseFloat(getComputedStyle(amount).lineHeight)),
        fits:[...document.querySelectorAll('dialog, .modal-header, #modal-footer, strong, small, button')]
          .every(e=>e.scrollWidth<=e.clientWidth+1)};
    });
    assert.ok(result.height>=(confirmed?360:300) && result.priceTop>=0 &&
      result.targets && result.fits && result.lines===1,JSON.stringify(result));
  }
  await page.close();
  console.log('PASS short desktop quote and confirmed total with enlarged text');
}

async function shortApplication(browser) {
  const page = await browser.newPage({viewport:{width:390,height:844}});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><html style="font-size:32px">
    <dialog id="modal" class="wide-dialog application-dialog viewport-keyboard application-keyboard application-scrolling-price"
        style="--modal-viewport-height:254px;--modal-viewport-top:8px" open>
      <div class="modal-header">
        <button class="icon-button" id="modal-back" data-action="modal-back"></button>
        <div><h2 id="modal-title">Заявка на тур</h2></div>
        <button class="icon-button" data-action="close-modal"></button>
      </div>
      <div id="modal-body"><div style="height:600px"></div><div class="anex-application-price">Цена</div></div>
      <div id="modal-footer"><button class="primary">Проверить заявку</button></div>
    </dialog>`);
  for (const file of ['styles.css','mobile-controls-v1.css','ui.css','flights.css']) {
    await page.addStyleTag({path:path.join(assets,file)});
  }
  for (const width of [390,430,320]) {
    await page.setViewportSize({width,height:844});
    const size = await page.evaluate(()=>{
      const title = document.querySelector('#modal-title');
      const buttons = [...document.querySelectorAll('.modal-header button')];
      return {
        lines: Math.round(title.offsetHeight / parseFloat(getComputedStyle(title).lineHeight)),
        width: title.scrollWidth-title.clientWidth,
        targets: buttons.every(b=>b.offsetHeight>=44 && b.offsetWidth>=44),
        body: document.querySelector('#modal-body').clientHeight
      };
    });
    let last=0;
    for (const height of [254,280,300,304,308,312,316,320,340]) {
      const available = await page.locator('#modal').evaluate((el,h)=>{
        el.style.setProperty('--modal-viewport-height',h+'px');
        return el.querySelector('#modal-body').clientHeight;
      },height);
      assert.ok(available>=last,'body shrank during expansion at '+height+': '+last+' to '+available);
      last=available;
    }
    await page.locator('#modal').evaluate(el=>el.style.setProperty('--modal-viewport-height','254px'));
    assert.equal(size.lines,1,'one line between back and close at '+width);
    assert.ok(size.targets && size.width<=1,'complete title and both controls at '+width);
    assert.ok(size.body>=(width>=390?134:86),'room for a 70px field and focus ring at '+width);
  }
  await page.close();
  console.log('PASS short mobile application at 200%');
}

async function phoneHint(browser) {
  const page = await browser.newPage({viewport:{width:1280,height:720}});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><style>
    dialog { margin:0; width:min(500px,100vw); border:0; padding:0; }
    #modal-body { height:calc(100vh - 300px); overflow:auto; overflow-anchor:none; }
    label, input { display:block; line-height:30px; }
    input { height:50px; padding:0; border:0; }
    p { margin:20px 0 0; height:40px; }
  </style><dialog class="application-dialog" open>
    <div id="modal-body">
      <div style="height:180px"></div>
      <label>Телефон<input name="phone" aria-describedby="prototype-phone-hint"></label>
      <p id="prototype-phone-hint">Введите номер с кодом страны или города.</p>
      <div style="height:500px"></div>
    </div><div id="modal-footer"><div class="anex-application-price">Цена</div></div>
  </dialog>`);
  await page.addScriptTag({path:path.join(assets,'flights.js')});
  const body = page.locator('#modal-body');
  const resize = async (height,width=1280)=>{
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    return body.evaluate(el=>el.scrollTop);
  };
  await page.locator('input').click();
  assert.equal(await resize(660),0,'the whole hint fits');
  assert.equal(await resize(570),58,'keep the phone hint above the pinned price');
  assert.equal(await page.evaluate(()=>document.activeElement.name),'phone');
  assert.equal(await resize(720),58,'no recenter on grow');
  await body.evaluate(el=>el.scrollTop=330);
  assert.equal(await resize(570),330,'do not pull the user back from the route');
  await body.evaluate(el=>el.scrollTop=0);
  assert.equal(await resize(430),0,'prioritize the input when the entire block does not fit');
  await resize(720);
  await page.locator('input').blur();
  assert.equal(await resize(570),0,'no adjustment without focus');
  await resize(720);
  await page.locator('input').click();
  await page.locator('.anex-application-price').evaluate(el=>el.classList.remove('anex-application-price'));
  assert.equal(await resize(570),0,'leave other applications alone');
  await resize(720);
  await page.locator('#modal-footer > div').evaluate(el=>el.classList.add('anex-application-price'));

  // A mobile overlay can reduce the body without changing innerHeight.
  await resize(720,390);
  const panel = async height=>{
    await body.evaluate((el,h)=>el.style.height=h+'px',height);
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    return body.evaluate(el=>el.scrollTop);
  };
  assert.equal(await panel(210),118,'mobile label, field and hint stay together');
  assert.equal(await panel(420),118,'expansion does not recenter');
  await body.evaluate(el=>{
    el.append(document.querySelector('.anex-application-price'));
    el.scrollTop=0;
  });
  assert.equal(await panel(230),98,'also reveal the hint with an inline price');
  await body.evaluate(el=>el.scrollTop=340);
  assert.equal(await panel(205),340,'no extra scroll after leaving the phone');
  await panel(420);
  await body.evaluate(el=>el.scrollTop=0);
  assert.equal(await panel(145),0,'do not sacrifice the input for the hint');
  await panel(90);
  await body.evaluate(el=>el.scrollTop=202); // input 8px below the top, label clipped
  assert.equal(await panel(200),172,'restore the label when there is room again');
  await panel(90);
  await body.evaluate(el=>el.scrollTop=300);
  assert.equal(await panel(420),300,'do not follow a scrolled-away input on expansion');
  await body.evaluate(el=>el.scrollTop=0);
  await page.locator('input').blur();
  assert.equal(await panel(240),0,'no correction after focus leaves');
  await panel(420);
  await page.locator('input').click();
  await page.locator('.anex-application-price').evaluate(el=>el.remove());
  assert.equal(await panel(230),0,'leave other mobile forms alone');

  await page.close();
  console.log('PASS desktop and mobile phone hint on shorter windows');
}

async function readSummary(browser) {
  const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><style>
    dialog { margin:0; width:350px; border:0; padding:0; }
    #modal-body { height:270px; overflow:auto; overflow-anchor:none; }
    summary { height:56px; }
    p { margin:0; }
    .at21-segment { display:block; height:150px; }
  </style><dialog class="application-dialog" open>
    <div id="modal-body">
      <div style="height:214px"><input name="name"></div>
      <details class="summary-flight-details">
        <summary><span class="selected-flight-summary">Выбранные рейсы</span></summary>
        <p class="at21-leg"><span class="at21-segment">SU 101</span><span class="at21-segment">SU 202</span></p>
      </details>
      <div style="height:500px"></div>
      <div class="anex-application-price">Цена</div>
    </div><div id="modal-footer"></div>
  </dialog>`);
  await page.addScriptTag({path:path.join(assets,'flights.js')});
  const frame = ()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  const body = page.locator('#modal-body');
  const position = ()=>body.evaluate(el=>el.scrollTop);
  await page.touchscreen.tap(100,240);
  await frame();
  assert.equal(await position(),150,'only reveal the missing part of the first flight');
  const dock = async (center,field=false)=>{
    await page.evaluate(({center,field})=>{
      const body = document.querySelector('#modal-body');
      body.append(document.querySelector('.anex-application-price'));
      body.style.height = '480px';
      document.querySelector(field ? 'input' : 'summary').focus({preventScroll:true});
      body.scrollTop = 495-center; // second flight centre in the document
    },{center,field});
    await frame();
    await page.evaluate(()=>{
      document.querySelector('#modal-body').style.height = '270px';
      document.querySelector('#modal-footer').append(document.querySelector('.anex-application-price'));
    });
    await frame();
    return position();
  };
  assert.equal(await dock(310),300,'the pinned total must not cover the flight being read');
  assert.equal(await dock(180),315,'leave an already visible flight alone');
  assert.equal(await dock(305,true),190,'do not move away from a focused input');
  await body.evaluate(el=>el.scrollTop=210);
  await frame();
  await page.touchscreen.tap(100,22);
  await frame();
  assert.equal(await position(),210,'no movement on close');
  await page.touchscreen.tap(100,22);
  await frame();
  assert.equal(await position(),210,'no movement when there is enough space');

  await page.setViewportSize({width:1280,height:720});
  const details = page.locator('details');
  const summary = page.locator('summary');
  const reset = async ()=>{
    await details.evaluate(el=>{ el.open = false; });
    await body.evaluate(el=>el.scrollTop=0);
    await frame();
  };
  await reset();
  await details.evaluate(el=>{ el.open = true; });
  await frame();
  assert.equal(await position(),0,'leave automatic desktop expansion alone');
  await reset();
  await summary.evaluate(el=>el.click());
  await frame();
  assert.equal(await position(),0,'no movement for a scripted click');
  await reset();
  await summary.evaluate(el=>el.addEventListener('click',e=>e.preventDefault(),{once:true}));
  await page.mouse.click(100,240);
  await frame();
  assert.equal(await details.evaluate(el=>el.open),false);
  assert.equal(await position(),0,'no movement on cancelled click');
  await page.mouse.click(100,240);
  await frame();
  assert.equal(await details.evaluate(el=>el.open),true);
  assert.equal(await position(),150,'desktop click reveals just the first flight');
  for (const open of [false,true]) {
    await page.mouse.click(100,90);
    await frame();
    assert.equal(await details.evaluate(el=>el.open),open);
    assert.equal(await position(),150,'closing or reopening with enough space');
  }
  await reset();
  await summary.evaluate(el=>el.addEventListener('click',()=>{
    document.querySelector('#modal-body').scrollTop = 50;
  },{once:true}));
  await page.mouse.click(100,240);
  await frame();
  assert.equal(await position(),50,'respect intervening scroll');
  await page.close();
  console.log('PASS lower-edge disclosure, reading a connection, focus and close');
}

async function mobileSummary(browser) {
  const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  const make = (label,full) => `<details class="summary-flight-details">
    <summary><span class="selected-flight-summary"><strong>Выбранные рейсы</strong>
      <span class="selected-flight-line"><strong>Туда</strong> · ${out}</span>
      <span class="selected-flight-line"><strong>Обратно</strong> · ${label}</span>
    </span></summary>
    <p><strong>Туда</strong><br>${out}</p><p><strong>Обратно</strong><br>${full}</p>
  </details>`;
  await page.setContent(`<!doctype html><html lang="ru"><main>
    <div class="application-dialog"><div class="anex-application-price"></div><div id="modal-body">
      ${make(back,back)}${make(back,out)}${make(unknown,unknown)}
      <details class="summary-flight-details"><summary><span class="summary-flight-times">
        <span class="selected-flight-line">Ручная кладь</span></span></summary></details>
    </div></div><div class="application-dialog">${make(back,back)}</div></main></html>`);
  for (const file of ['styles.css','ui.css','flights.css'])
    await page.addStyleTag({path:path.join(assets,file)});
  await page.addStyleTag({content:'html{font-size:32px} main{width:350px}'});
  const lines = page.locator('.selected-flight-line');
  const original = await lines.allTextContents();
  await page.addScriptTag({path:path.join(assets,'flights.js')});
  await page.evaluate(()=>window.AnyTourFlights21.enhance(document));
  assert.deepEqual(await lines.allTextContents(),original);
  assert.deepEqual(await lines.locator('.at21-flight-id').allTextContents(),['SU 108','SU 256','SU 208']);
  assert.deepEqual(await lines.evaluateAll(els=>els.map(e=>getComputedStyle(e).fontSize)),
    ['28px','28px','28px','28px','28px','28px','14px','14px','14px']);
  const first = page.locator('details').first();
  assert.ok((await first.innerText()).includes('SU 208'));
  assert.ok(!(await first.innerText()).includes('Анталья'));
  await first.locator('.at21-flight-id').last().tap();
  assert.deepEqual(await first.locator('p:visible').allTextContents(),['Туда'+out,'Обратно'+back]);
  assert.equal(await first.locator('.selected-flight-line:visible').count(),0);
  await first.locator('summary').tap();
  await page.setViewportSize({width:761,height:900});
  assert.ok((await first.innerText()).includes('Анталья'));
  assert.deepEqual(await lines.allTextContents(),original);

  // Open the chosen connection at 200% text, with and without a scrollbar.
  await page.setViewportSize({width:320,height:568});
  const latin = require('node:fs').readFileSync(path.join(assets,'assets/inter-latin.woff2'));
  await page.addStyleTag({content:`
    @font-face { font-family: TestInter; font-weight:100 900; src:url(data:font/woff2;base64,${latin.toString('base64')}); }
    .at21-segment { font-family: TestInter, sans-serif; }`});
  await page.evaluate(()=>document.fonts.load('700 32px TestInter'));
  const overnight = out.replace('14:25','00:55+1').replace('16:00 · 17:20','02:10+1 · 04:40+1');
  await first.evaluate((details,text)=>{
    const leg = document.createElement('p');
    leg.innerHTML = '<strong>Туда</strong><br>'+text;
    details.querySelector('p').replaceWith(leg);
    details.open = true;
    window.AnyTourFlights21.enhance(document);
  },overnight);
  const leg = first.locator('p').first();
  for (const width of [243,255,256,258]) {
    await leg.evaluate((el,w)=>el.style.width=w+'px',width);
    const segment = leg.locator('.at21-segment').nth(1);
    const clocks = await segment.evaluate(el=>{
      const bounds = node=>{
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getBoundingClientRect();
      };
      return [...el.querySelectorAll('.at21-from-time,.at21-to-time')].map((time,i)=>{
        const box = time.getBoundingClientRect();
        const digits = bounds(time.firstChild);
        const day = bounds(time.querySelector('.at21-day'));
        const city = bounds(el.querySelector(i ? '.at21-destination' : '.at21-origin'));
        return {text:time.textContent, top:digits.top, stacked:day.top>digits.bottom-1,
          fits:Math.min(digits.left,day.left)>=box.left-1 && Math.max(digits.right,day.right)<=box.right+1,
          clear:day.bottom<city.top};
      });
    });
    assert.deepEqual(clocks.map(c=>c.text),['02:10+1','04:40+1']);
    assert.equal(clocks[0].top,clocks[1].top);
    assert.ok(clocks.every(c=>c.fits && c.clear),JSON.stringify({width,clocks}));
    assert.ok(clocks.every(c=>c.stacked===(width<256)),JSON.stringify({width,clocks}));
  }

  // The longest word can fit the route even when it cannot fit half of it.
  const cyrillic = require('node:fs').readFileSync(path.join(assets,'assets/inter-cyrillic.woff2'));
  await page.addStyleTag({content:`@font-face {
    font-family:TestInter; font-weight:100 900; unicode-range:U+0400-04FF;
    src:url(data:font/woff2;base64,${cyrillic.toString('base64')});
  }`});
  await page.evaluate(()=>document.fonts.load('450 26px TestInter','Екатеринбург'));
  for (const space of [' ','\u00a0','\u202f']) {
    const route = overnight.replace('Москва SVO','Екатеринбург'+space+'SVX')
      .replace('Стамбул IST · Анталья AYT','Стамбул'+space+'SAW · Новосибирск'+space+'OVB');
    await leg.evaluate((el,text)=>{
      el.innerHTML = '<strong>Туда</strong><br>'+text;
      window.AnyTourFlights21.enhance(document);
    },route);
    assert.equal(await leg.textContent(),'Туда'+route);
    assert.deepEqual(await leg.locator('.at21-code').allTextContents(),['IST','SAW']);
    for (const width of [243,258,328,368]) {
      const fit = await leg.evaluate((el,w)=>{
        el.style.width = w+'px';
        return [...el.querySelectorAll('.at21-segment')].every(row=>{
          const flight = row.querySelector('.at21-carrier').getBoundingClientRect();
          return [...row.querySelectorAll('.at21-origin,.at21-destination')].every(city=>{
            const word = document.createRange();
            word.setStart(city.firstChild,0);
            word.setEnd(city.firstChild,city.textContent.split(/\s/)[0].length);
            return word.getClientRects().length===1 && city.scrollWidth<=city.clientWidth+1 &&
              city.getBoundingClientRect().bottom<=flight.top;
          });
        });
      },width);
      assert.ok(fit,JSON.stringify({route,width}));
    }
  }
  await page.close();
  console.log('PASS mobile application summary, text size, full route and provider isolation');
}

async function joinedCodes(browser) {
  const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  const direct = back.replace('Москва SVO','Стамбул\u00a0SAW');
  const transfer = different.replaceAll('Стамбул ','Стамбул\u202f');
  await page.setContent(`<!doctype html><html lang="ru"><main id="modal-body">
    <div class="anex-package-options">${row(1,back,'')}${row(2,direct,'',transfer)}</div>
    <div class="flight-summary"><div id="anex-package-status"></div>
      <p><strong>Туда</strong><br>${transfer}</p></div>
    <div class="application-dialog"><details class="summary-flight-details" open>
      <summary>Перелёт</summary><p><strong>Туда</strong><br>${different}</p>
      <p><strong>Обратно</strong><br>${direct}</p>
    </details></div></main></html>`);
  await page.addStyleTag({content:`.at21-origin,.at21-destination {
    display:block; font:22px Arial; overflow-wrap:anywhere; width:var(--column);
  }`});
  await page.addScriptTag({path:path.join(assets,'flights.js')});
  const option = page.locator('.anex-pair-option').last();
  await page.evaluate(()=>window.AnyTourFlights21.enhance(document));
  assert.deepEqual(await option.locator('.flight-option-leg').allTextContents(),[transfer,direct]);
  assert.deepEqual(await option.locator('.at21-code').allTextContents(),['SAW','IST']);
  const summaries = page.locator('p.at21-leg');
  assert.deepEqual(await summaries.allTextContents(),['Туда'+transfer,'Туда'+different,'Обратно'+direct]);
  assert.deepEqual(await summaries.locator('.at21-code').allTextContents(),['SAW','IST','SAW','IST']);
  assert.equal(await summaries.locator('.at21-via').count(),0);
  const splits = await page.locator('.at21-origin,.at21-destination').evaluateAll(fields=>{
    const errors = [];
    for (const width of [110,120,130,140,150,160]) {
      document.body.style.setProperty('--column',width+'px');
      for (const field of fields) {
        if (!field.textContent.startsWith('Стамбул')) continue;
        const text = field.lastChild.nodeType === Node.TEXT_NODE ? field.lastChild : field.lastChild.lastChild;
        const code = document.createRange();
        code.setStart(text,text.length-3);
        code.setEnd(text,text.length);
        if (code.getClientRects().length !== 1 || field.scrollWidth > width+1)
          errors.push([field.textContent,width]);
      }
    }
    return errors;
  });
  assert.deepEqual(splits,[]);
  await option.locator('.at21-destination').last().click();
  assert.ok(await option.locator('input').isChecked());
  await page.addStyleTag({path:path.join(assets,'ui.css')});
  for (const summary of [summaries.first(),summaries.nth(1)]) {
    const style = await summary.locator('.at21-code').first().evaluate(e=>{
      const css = getComputedStyle(e);
      return [css.fontWeight,css.backgroundColor,css.whiteSpace];
    });
    assert.deepEqual(style,['700','rgb(255, 237, 199)','nowrap']);
  }
  const variants = [out,incomplete,different.replace('SAW','(SAW)'),different.replace('SAW','saw'),unknown];
  const details = page.locator('.summary-flight-details');
  await details.evaluate((el,labels)=>{
    for (const label of labels) {
      const p = document.createElement('p');
      const title = document.createElement('strong');
      title.textContent = 'Обратно';
      p.append(title,document.createElement('br'),label);
      el.append(p);
    }
    window.AnyTourFlights21.enhance(document);
    window.AnyTourFlights21.enhance(document);
  },variants);
  assert.deepEqual(await details.locator('p').allTextContents(),
    ['Туда'+different,'Обратно'+direct,...variants.map(text=>'Обратно'+text)]);
  assert.deepEqual(await details.locator('.at21-code,.at21-via').allTextContents(),['SAW','IST']);
  await page.close();
  console.log('PASS joined airport codes stay intact on direct and connecting flights');
}

async function compareStops(browser) {
  const page = await browser.newPage({viewport:{width:1280,height:720},serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  const other = out.replaceAll('Стамбул IST','Стамбул\u00a0SAW');
  const onward = out + ' / Jet · SU 902 · 23:55 · 01:25+1 · Анталья AYT · Сочи AER';
  const legs = [out,other,different,incomplete,back,onward,out.replaceAll('IST','(IST)')];
  await page.setContent(`<!doctype html><html lang="ru"><div class="tour-dialog">
    <main id="modal-body"><div class="flight-summary">
      <fieldset class="flight-options anex-package-options">
        ${legs.map((leg,i)=>row(i+1,back,'',leg)).join('')}
      </fieldset>
    </div></main></div></html>`);
  for (const file of ['styles.css','mobile-controls-v1.css','ui.css','flights.css']) {
    await page.addStyleTag({path:path.join(assets,file)});
  }
  const options = page.locator('.anex-pair-option');
  await page.addScriptTag({path:path.join(assets,'flights.js')});
  await options.first().locator('.at21-leg').first().waitFor();
  const via = options.locator('.at21-via');
  const codes = ['IST','IST','SAW','SAW','IST','IST','AYT','AYT'];
  assert.deepEqual(await via.allTextContents(),codes);
  assert.deepEqual(await options.locator('.at21-code').allTextContents(),['SAW','IST']);
  const outbound = options.locator('.flight-option-caption + .anex-package-leg .flight-option-leg');
  assert.deepEqual(await outbound.allTextContents(),legs);
  const summary = page.locator('.flight-summary');
  for (const width of [831,832,960]) {
    await summary.evaluate((el,w)=>{el.style.width=w+'px';},width);
    // Compare like-for-like arrivals with and without an explicit next day.
    const arrivals = await options.evaluateAll(rows=>[rows[4],rows[5]].map(row=>{
      const times = row.querySelector('.anex-package-leg').querySelectorAll('.at21-to-time');
      const clock = times[times.length-1];
      const range = document.createRange();
      range.setStart(clock.firstChild,0);
      range.setEnd(clock.firstChild,5);
      const digits = range.getBoundingClientRect();
      const day = clock.querySelector('.at21-day')?.getBoundingClientRect();
      return {x:digits.left, text:clock.textContent,
        fits:day && day.left>=digits.right && day.right<=clock.getBoundingClientRect().right+1};
    }));
    assert.deepEqual(arrivals.map(a=>a.text),['20:30','01:25+1']);
    if (width>=832) {
      assert.ok(Math.abs(arrivals[0].x-arrivals[1].x)<1,'Align arrival times across days');
      assert.ok(arrivals[1].fits);
    }
    const states = await via.evaluateAll(nodes=>nodes.map(e=>({
      weight:getComputedStyle(e).fontWeight, original:getComputedStyle(e.parentElement).fontWeight,
      background:getComputedStyle(e).backgroundColor, lines:e.getClientRects().length
    })));
    for (const state of states) {
      assert.equal(state.weight,width>=832?'650':state.original);
      assert.equal(state.background,'rgba(0, 0, 0, 0)');
      assert.equal(state.lines,1);
    }
  }
  await via.nth(2).click();
  assert.equal(await page.locator('input:checked').inputValue(),'2');
  await page.evaluate(()=>window.AnyTourFlights21.enhance(document.querySelector('#modal-body')));
  assert.deepEqual(await via.allTextContents(),codes);
  await page.close();
  console.log('PASS adjacent connection codes and column threshold');
}

async function check(browser, width, height, size, columns) {
  const page = await browser.newPage({viewport:{width,height}, serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => route.abort());
  await page.setContent(`<!doctype html><html lang="ru"><meta charset="utf-8">
    <style>html{font-size:${size}px!important} #modal-body{max-width:1000px}</style>
    <div class="tour-dialog" ${width===320?'id="modal"':''}>
    ${width===320?'<div class="modal-header"><h2 id="modal-title" style="width:176px">Цена тура подтверждена</h2></div>':''}
    <main id="modal-body" ${width===320?'style="padding-inline:16px"':''}>
    <div class="flight-summary"><fieldset class="flight-options anex-package-options">
      ${row(1,back,'Цена тура с этими рейсами требует расчёта')}
      ${row(2,back.replace('208','209'),'<strong>102 000 ₽</strong> Весь тур за всех',different)}
      ${row(3,unknown,'Цена не подтверждена',incomplete)}
    </fieldset></div></main></div></html>`);
  for (const file of ['styles.css','mobile-controls-v1.css','ui.css','flights.css']) {
    await page.addStyleTag({path:path.join(assets,file)});
  }
  await page.addScriptTag({path:path.join(assets,'flights.js')});
  const rows = page.locator('.anex-pair-option');
  await rows.first().locator('.at21-segment').first().waitFor();
  const measure = () => rows.evaluateAll((nodes,short) => nodes.map(node => {
    const rect = e => e.getBoundingClientRect();
    const [a,b] = [...node.querySelectorAll('.anex-package-leg')].map(rect);
    const price = rect(node.querySelector('.flight-option-price'));
    return {
      // The short viewport can scroll the document during keyboard navigation.
      top:rect(node).top+(short?scrollY:0), bottom:rect(node).bottom+(short?scrollY:0),
      side:a.right <= b.left && a.top === b.top && price.bottom <= a.top,
      stacked:a.bottom <= b.top && b.bottom <= price.top,
      overflow:node.scrollWidth-node.clientWidth,
      legs:[...node.querySelectorAll('.flight-option-leg')].map(el=>el.textContent)
    };
  }),width===320 || size===24);
  const before = await measure();
  const returns = rows.locator('.anex-package-leg + .anex-package-leg > strong');
  const labels = () => returns.evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el,'::before').content));
  const ids = await labels();
  assert.deepEqual(await returns.allTextContents(),['Обратно','Обратно','Обратно']);
  assert.equal(ids[2],'none','unparsed return');
  if (columns) assert.deepEqual(ids,['none','none','none']);
  else assert.ok(ids[0].includes('Вариант 1') && ids[1].includes('Вариант 2'));
  const prompt = 'Цена тура с этими рейсами требует расчёта';
  const prices = rows.locator('.flight-option-price');
  const tags = () => prices.evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el,'::before').content));
  const initial = await tags();
  assert.deepEqual(initial.slice(1),['none','none'],'amount and failure stay intact');
  assert.equal(await prices.first().textContent(),prompt);
  assert.equal(await prices.first().innerText(),columns ? prompt : 'Цена тура требует расчёта');
  if (columns) assert.equal(initial[0],'none');
  else assert.ok(initial[0].includes('Вариант 1'));
  const note=rows.first().locator('.at21-segment + .at21-segment .at21-from-time');
  assert.ok(await note.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'connection date overflow');
  if(width===320) {
    const lines=await page.locator('#modal-title').evaluate(el=>
      el.getBoundingClientRect().height/parseFloat(getComputedStyle(el).lineHeight));
    assert.ok(lines<=2.01,'split confirmation title');
  }
  assert.deepEqual(before[0].legs,[out,back]);
  assert.deepEqual(before[1].legs,[different,back.replace('208','209')]);
  assert.deepEqual(before[2].legs,[incomplete,unknown]);
  const codes = rows.locator('.at21-code');
  assert.deepEqual(await codes.allTextContents(),['SAW','IST']);
  assert.ok(await codes.evaluateAll(nodes=>nodes.every(e=>
    e.getClientRects().length===1 && getComputedStyle(e).fontWeight==='700')));
  assert.ok(before[2].stacked,'unparsed return must keep its own line');
  for (const item of before.slice(0,2)) {
    assert.ok(columns ? item.side : item.stacked,'directions and price layout');
    assert.ok(item.overflow<=1,'horizontal overflow');
  }
  if (columns) assert.ok(before[1].bottom-before[0].top <= 453,'two complete options');
  await rows.nth(1).locator('.at21-code').first().click();
  const checked = page.locator('input:checked');
  assert.equal(await checked.inputValue(),'2');
  await rows.first().locator('.anex-package-leg').last().click();
  assert.equal(await checked.inputValue(),'1');
  await rows.nth(1).locator('.anex-package-leg').last().click();
  assert.equal(await checked.inputValue(),'2');
  assert.equal(await rows.nth(1).locator('.flight-option-price strong').innerText(),'102 000 ₽');
  await checked.press('ArrowUp');
  assert.equal(await checked.inputValue(),'1');
  assert.deepEqual(await measure(),before);
  // Visible order and selected radio must not supply the return caption.
  await rows.first().evaluate(el=>{el.hidden=true;});
  await rows.nth(1).evaluate(el=>{
    el.querySelector('.flight-option-caption strong').textContent='Вариант 21';
    window.AnyTourFlights21.enhance();
  });
  if (!columns) assert.ok((await labels())[1].includes('Вариант 21'));
  await returns.nth(1).click();
  assert.equal(await checked.inputValue(),'2');
  await rows.nth(1).evaluate(el=>{
    el.querySelector('.flight-option-caption strong').textContent='Другой маршрут';
    window.AnyTourFlights21.enhance();
  });
  assert.equal(await returns.nth(1).getAttribute('data-at21-pair'),null);
  await rows.nth(1).evaluate((el,text)=>{
    el.querySelector('.flight-option-caption strong').textContent='Вариант 40';
    el.querySelector('.flight-option-price').textContent=text;
    window.AnyTourFlights21.enhance();
    window.AnyTourFlights21.enhance();
  },prompt);
  const price = prices.nth(1);
  assert.equal(await price.textContent(),prompt);
  assert.equal(await price.locator('.at21-prompt-detail').count(),1);
  if (!columns) {
    assert.ok((await tags())[1].includes('Вариант 40'));
    await rows.last().locator('input').check();
    await price.click({position:{x:12,y:15}});
    assert.equal(await checked.inputValue(),'2');
  }
  await rows.first().evaluate(el=>el.remove());
  await rows.last().evaluate(el=>el.remove());
  await page.evaluate(()=>window.AnyTourFlights21.enhance());
  assert.deepEqual(await tags(),['none']);
  assert.equal(await prices.first().innerText(),prompt);
  assert.deepEqual(errors,[]);
  console.log('PASS pairs',width,height,size);
  await page.close();
}

async function middleFixture(browser,viewport,size) {
  const page = await browser.newPage({viewport,serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  const triple = different.replace('16:00 · 17:20','23:15 · 00:35+1')+' / '+back;
  const long = triple.replace('Sky','Длинное название перевозчика');
  await page.setContent(`<!doctype html><html lang="ru"><style>html{font-size:${size}px!important}</style>
    <div class="tour-dialog"><main id="modal-body"><div class="flight-summary">
    <fieldset class="flight-options anex-package-options">
      ${row(1,back,'',out)}
      ${row(40,triple,'',triple)}
      ${row(3,long,'',triple.replace('23:15','23:15+1'))}
    </fieldset></div></main></div></html>`);
  for (const file of ['styles.css','mobile-controls-v1.css','ui.css','flights.css']) {
    await page.addStyleTag({path:path.join(assets,file)});
  }
  await page.addScriptTag({path:path.join(assets,'flights.js')});
  const rows = page.locator('.anex-pair-option');
  const pair = rows.nth(1);
  await pair.locator('.at21-segment').first().waitFor();
  await rows.first().evaluate(el=>{el.hidden=true;});
  return {page,rows,pair,triple};
}

async function phoneMiddle(browser) {
  const {page,rows,pair,triple} = await middleFixture(browser,{width:430,height:932},32);
  const notes = pair.locator('.at21-middle-note');
  assert.equal(await notes.count(),2);
  for (const width of [280,288,298,338,368,380,392,450,512,513]) {
    await pair.locator('.at21-leg').evaluateAll((legs,w)=>{
      for (const leg of legs) leg.style.width=w+'px';
    },width);
    const layout = await notes.evaluateAll(nodes=>nodes.map(note=>{
      const segment = note.closest('.at21-segment');
      const rect = selector=>segment.querySelector(selector).getBoundingClientRect();
      const box = note.getBoundingClientRect();
      const text = getComputedStyle(note,'::after').content;
      const clear = box.top>=rect('.at21-to-time').bottom &&
        box.bottom<=rect('.at21-destination').top && note.scrollWidth<=note.clientWidth+1 &&
        note.scrollHeight<=note.clientHeight+1;
      const height = segment.getBoundingClientRect().height;
      const label = note.dataset.at21Middle;
      delete note.dataset.at21Middle;
      const same = segment.getBoundingClientRect().height===height;
      note.dataset.at21Middle=label;
      return {text,clear,same};
    }));
    assert.ok(layout.every(r=>r.same && (r.text==='none' || r.clear)),JSON.stringify({width,layout}));
    if (width===298 || width===338) {
      assert.ok(layout[0].text.includes('Туда · Вариант 40') &&
        layout[1].text.includes('Обратно · Вариант 40'),JSON.stringify({width,layout}));
      await notes.first().click();
      assert.equal(await page.locator('input:checked').inputValue(),'40');
    }
    if (width===392 || width===450 || width===512) {
      assert.ok(layout[0].text.includes('Туда · №40') &&
        layout[1].text.includes('Обратно · №40'),JSON.stringify({width,layout}));
    }
    if (width<288 || width>512) assert.ok(layout.every(r=>r.text==='none'));
  }
  // At 175% the date fits one line on a 430px phone. A different
  // selected pair must not supply the caption after a list refresh.
  await page.evaluate(()=>document.documentElement.style.setProperty('font-size','28px','important'));
  await pair.locator('.at21-leg').evaluateAll(legs=>legs.forEach(el=>el.style.width='342px'));
  const labels = () => notes.evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n,'::after').content));
  await rows.last().locator('input').check();
  for (const caption of ['Вариант 24','Вариант 88','Другой маршрут']) {
    await pair.evaluate((el,value)=>{
      el.querySelector('.flight-option-caption strong').textContent=value;
      window.AnyTourFlights21.enhance();
    },caption);
    if (caption==='Другой маршрут') {
      assert.deepEqual(await labels(),['none','none']);
      assert.equal(await pair.locator('[data-at21-short]').count(),0);
    } else {
      const ids=await labels();
      assert.ok(ids[0].includes('Туда · №'+caption.slice(-2)) &&
        ids[1].includes('Обратно · №'+caption.slice(-2)));
      if (caption==='Вариант 24') {
        assert.equal(await page.locator('input:checked').inputValue(),'3');
        await notes.last().click();
        assert.equal(await page.locator('input:checked').inputValue(),'40');
      }
    }
  }
  await page.evaluate(()=>document.documentElement.style.setProperty('font-size','32px','important'));
  // A next-day marker at both ends leaves no date row under the clocks.
  const overnight = triple.replace('23:15 · 00:35+1','01:15+1 · 02:35+1')
    .replace('Стамбул IST · Анталья AYT','Стамбул аэропорт имени Сабихи Гёкчен SAW · Анкара международный аэропорт Эсенбога ESB');
  await page.locator('.anex-package-options').evaluate((list,html)=>{
    list.innerHTML=html;
    window.AnyTourFlights21.enhance();
  },row(1,out,'',out)+row(40,overnight,'',overnight)+row(3,back,'',overnight.replace('02:35+1','02:35')));
  assert.equal(await rows.first().locator('.at21-middle-note').count(),0);
  const caption = el=>getComputedStyle(el,'::after').content;
  assert.equal(await rows.last().locator('.at21-middle-note').evaluate(caption),'none');
  // The stacked carrier layout ends at 16rem. Exercise both sides,
  // including a 430px phone at 150% and 175% text size.
  for (const [size,width] of [[32,302],[32,342],[24,342],[28,448],[28,449],[28,342]]) {
    await page.evaluate(px=>document.documentElement.style.setProperty('font-size',px+'px','important'),size);
    await pair.locator('.at21-leg').evaluateAll((legs,w)=>{
      for (const leg of legs) leg.style.width=w+'px';
    },width);
    if (width>16*size) {
      assert.deepEqual(await labels(),['none','none']);
      continue;
    }
    for (const [i,direction] of ['Туда','Обратно'].entries()) {
      const note = notes.nth(i);
      assert.ok((await note.evaluate(caption)).includes(direction+' · Вариант 40'));
      assert.ok(await note.evaluate(el=>{
        const seg = el.closest('.at21-segment');
        const box = s=>seg.querySelector(s).getBoundingClientRect();
        const rect = el.getBoundingClientRect();
        return rect.height>0 && rect.height<=28 && el.scrollWidth<=el.clientWidth+1 &&
          seg.querySelectorAll('.at21-day').length===2 &&
          rect.bottom<=Math.min(box('.at21-from-time').top,box('.at21-to-time').top) &&
          box('.at21-from-time').right<box('.at21-to-time').left &&
          Math.max(box('.at21-origin').bottom,box('.at21-destination').bottom)<=box('.at21-carrier-line').top &&
          seg.scrollWidth<=seg.clientWidth+1;
      }));
    }
  }
  assert.equal(await page.locator('input:checked').inputValue(),'1');
  await notes.last().click();
  await page.evaluate(()=>window.AnyTourFlights21.enhance());
  assert.equal(await page.locator('input:checked').inputValue(),'40');
  assert.deepEqual(await pair.locator('.flight-option-leg').allTextContents(),[overnight,overnight]);
  // Two +1 markers cannot share the clock row at 200% on a 320px phone.
  await page.evaluate(()=>document.documentElement.style.setProperty('font-size','32px','important'));
  await pair.locator('.at21-leg').evaluateAll(legs=>legs.forEach(el=>el.style.width='232px'));
  const clocks = pair.locator('.at21-segment:has(.at21-from-time .at21-day)');
  assert.equal(await clocks.count(),2);
  assert.ok(await clocks.evaluateAll(nodes=>nodes.every(segment=>{
    const box = selector=>segment.querySelector(selector).getBoundingClientRect();
    return segment.scrollWidth<=segment.clientWidth+1 &&
      box('.at21-from-time').right<box('.at21-to-time').left &&
      ['.at21-from-time','.at21-to-time'].every(selector=>{
        const marker=box(selector+' .at21-day');
        return marker.top>box(selector).top && marker.bottom<=box('.at21-origin').top;
      });
  })));
  await pair.locator('.at21-leg').evaluateAll(legs=>legs.forEach(el=>el.style.width='342px'));
  await page.evaluate(()=>document.documentElement.style.setProperty('font-size','16px','important'));
  assert.deepEqual(await notes.evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el,'::after').content)),['none','none']);
  await page.close();
  console.log('PASS phone middle segments');
}

async function desktopOvernight(browser) {
  const {page,rows,pair,triple} = await middleFixture(browser,{width:1280,height:720},32);
  const overnight = triple.replace('23:15 · 00:35+1','01:15+1 · 02:35+1');
  const long = overnight.replace('Sky','Длинное наименование авиакомпании');
  await page.locator('.anex-package-options').evaluate((list,html)=>{
    list.innerHTML=html;
    window.AnyTourFlights21.enhance();
  },row(1,out,'',out)+row(40,overnight,'',long)+row(3,back,'',overnight.replace('02:35+1','02:35')));
  const notes = pair.locator('.at21-middle-note');
  const captions = () => notes.evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el,'::after').content));
  assert.equal(await rows.last().locator('.at21-middle-note').evaluate(el=>getComputedStyle(el,'::after').content),'none');
  for (const [width,height,expect] of [[1280,801,false],[1099,720,false],[1100,800,true],[1280,720,true]]) {
    await page.setViewportSize({width,height});
    const text = await captions();
    if (!expect) {
      assert.deepEqual(text,['none','none']);
      continue;
    }
    assert.ok(text[0].includes('Туда · Вариант 40') && text[1].includes('Обратно · Вариант 40'));
    assert.ok(await notes.evaluateAll(nodes=>nodes.every(note=>{
      const seg = note.closest('.at21-segment');
      const time = s=>{
        const range = document.createRange();
        range.selectNodeContents(seg.querySelector(s));
        return range.getBoundingClientRect();
      };
      const line = note.previousElementSibling.getBoundingClientRect();
      const box = note.getBoundingClientRect();
      return Math.min(line.left,box.left)>time('.at21-from-time').right &&
        Math.max(line.right,box.right)<time('.at21-to-time').left &&
        (line.right<box.left || line.bottom<=box.top) && box.height>0 &&
        box.bottom<=seg.querySelector('.at21-destination').getBoundingClientRect().top &&
        note.scrollWidth<=note.clientWidth+1;
    })));
  }
  // The transparent part of the arrival grid cell can be on top.
  // Click the visible coordinates and verify the native label target.
  await notes.first().evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const point = await notes.first().evaluate(el=>{
    const box = el.getBoundingClientRect();
    const x = box.left+box.width/2, y = box.top+box.height/2;
    const label = el.closest('label');
    return {x,y,inside:label.contains(document.elementFromPoint(x,y))};
  });
  assert.ok(point.inside);
  await page.mouse.click(point.x,point.y);
  assert.equal(await page.locator('input:checked').inputValue(),'40');
  assert.deepEqual(await pair.locator('.flight-option-leg').allTextContents(),[long,overnight]);
  await page.close();
  console.log('PASS desktop overnight middle flight');
}

async function middle(browser) {
  const {page,rows,pair,triple} = await middleFixture(browser,{width:932,height:430},24);
  const labels = () => pair.locator('.at21-middle-note').evaluateAll(nodes=>nodes.map(el=>
    getComputedStyle(el,'::after').content).filter(label=>label!=='none'));
  const segments = pair.locator('.at21-segment:nth-child(2)');
  assert.equal(await segments.count(),2);
  const height = () => segments.evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().height));
  const withLabels = await height();
  assert.equal(await pair.evaluate(el=>{
    const changes = new MutationObserver(()=>{});
    changes.observe(el,{subtree:true,attributeFilter:['data-at21-middle']});
    window.AnyTourFlights21.enhance();
    const count = changes.takeRecords().length;
    changes.disconnect();
    return count;
  }),0,'unchanged labels should not trigger a new layout');
  assert.deepEqual(await pair.locator('.flight-option-leg').allTextContents(),[triple,triple]);
  assert.ok(await segments.evaluateAll(nodes=>nodes.every(el=>{
    const rect = s=>el.querySelector(s).getBoundingClientRect();
    const carrier = rect('.at21-carrier');
    const range = document.createRange();
    range.selectNodeContents(el.querySelector('.at21-to-time'));
    return carrier.left-rect('.at21-from-time').left >= 7*24 &&
      carrier.right < range.getBoundingClientRect().left && el.scrollWidth<=el.clientWidth+1;
  })));
  for (const caption of ['Вариант 40','Вариант 23','Другой маршрут']) {
    await pair.evaluate((el,value)=>{
      el.querySelector('.flight-option-caption strong').textContent=value;
      window.AnyTourFlights21.enhance();
      window.AnyTourFlights21.enhance();
    },caption);
    const ids = await labels();
    if (caption.startsWith('Вариант')) {
      assert.equal(ids.length,2);
      assert.ok(ids[0].includes('Туда · '+caption) && ids[1].includes('Обратно · '+caption));
      await page.setViewportSize({width:932,height:501});
      assert.deepEqual(await labels(),[]);
      assert.deepEqual(await height(),withLabels);
      await page.setViewportSize({width:932,height:430});
    } else assert.deepEqual(ids,[]);
  }

  // The second line belongs to the carrier first. Check actual wrapping
  // with the same number of characters and different glyph widths.
  const last = rows.last();
  const extra = last.locator('.at21-middle-note');
  const notes = () => extra.evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el,'::after').content));
  assert.equal(await extra.count(),2);
  assert.equal((await notes())[0],'none','departure already includes +1');
  assert.ok((await notes())[1].includes('Обратно · Вариант 3'));
  const line = last.locator('.at21-carrier-line').last();
  for (const glyph of ['Ш','i','Ш']) {
    await line.evaluate((el,g)=>{el.firstChild.data=g.repeat(36)+' · ';},glyph);
    const route = last.locator('.at21-segment:nth-child(2)').last();
    const marked = await route.boundingBox();
    const wraps = await line.evaluate(el=>el.offsetHeight>parseFloat(getComputedStyle(el).lineHeight)+1);
    assert.equal(wraps,glyph==='Ш');
    assert.equal((await notes())[1].includes('Вариант 3'),!wraps);
    await page.setViewportSize({width:932,height:501});
    assert.deepEqual(await notes(),['none','none']);
    assert.equal((await route.boundingBox()).height,marked.height);
    await page.setViewportSize({width:932,height:430});
  }

  // At the narrowest supported width keep the wrapped name clear of
  // the departure date and the arrival time, even with wide glyphs.
  await last.locator('.at21-leg').last().evaluate(el=>{el.style.width='26rem';});
  assert.ok(await line.evaluate(el=>{
    const segment=el.closest('.at21-segment').getBoundingClientRect();
    const text=el.getBoundingClientRect();
    const rem=parseFloat(getComputedStyle(document.documentElement).fontSize);
    return text.left-segment.left>=6*rem-1 && segment.right-text.right>=4.5*rem-1 &&
      el.scrollWidth<=el.clientWidth+1;
  }));
  assert.equal((await notes())[1],'none');

  // With two columns only long routes need the extra caption on a short screen.
  await page.locator('.anex-package-options').evaluate((list,html)=>{
    document.documentElement.style.setProperty('font-size','16px','important');
    list.innerHTML=html;
    window.AnyTourFlights21.enhance();
  },row(1,out,'',out)+row(40,back,'',triple)+row(24,triple,'',back)+row(5,unknown,'',triple));
  const headings = rows.locator('.anex-package-leg + .anex-package-leg > strong');
  const captions = () => headings.evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el,'::before').content));
  const geometry = () => rows.evaluateAll(nodes=>nodes.slice(0,3).map(el=>{
    const [a,b]=[...el.querySelectorAll('.anex-package-leg')].map(e=>e.getBoundingClientRect());
    const title=el.querySelector('.anex-package-leg + .anex-package-leg > strong');
    return [a.right<=b.left && a.top===b.top,el.offsetHeight,title.offsetHeight,title.scrollWidth-title.clientWidth];
  }));
  await page.setViewportSize({width:932,height:501});
  const tall=await geometry();
  assert.ok(tall.every(([side,,,overflow])=>side && overflow<=1));
  assert.deepEqual(await captions(),['none','none','none','none']);
  await page.setViewportSize({width:932,height:500});
  assert.deepEqual(await geometry(),tall);
  assert.equal((await captions())[0],'none','two segments per direction');
  await rows.first().evaluate(el=>{el.hidden=true;window.AnyTourFlights21.enhance();});
  const short=await captions();
  assert.equal(short[0],'none');
  assert.ok(short[1].includes('Вариант 40') && short[2].includes('Вариант 24'));
  assert.equal(short[3],'none');
  await headings.nth(1).click({position:{x:90,y:8}});
  assert.equal(await page.locator('input:checked').inputValue(),'40');
  await page.close();
  console.log('PASS middle segments');
}

// Exercise the host dialog itself. The fixed-width fixture above still
// covers the stacked fallback when its container cannot grow.
async function enlargedDialog(browser) {
  const page = await browser.newPage({viewport:{width:1280,height:720},serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  const prompt = 'Цена тура с этими рейсами требует расчёта';
  const inbound = 'Sky · SU 244 · 06:00 · 07:45 · Анталья AYT · Стамбул IST / '+
    'Северные авиалинии · SU 422 · 23:05 · 00:25+1 · Стамбул SAW · Сочи AER / '+
    'Jet · SU 327 · 07:30 · 11:55 · Сочи AER · Москва SVO';
  const other = inbound.replace('SU 422 · 23:05 · 00:25+1 · Стамбул SAW','SU 424 · 21:40 · 23:00 · Стамбул IST');
  await page.setContent(`<!doctype html><html lang="ru"><meta charset="utf-8">
    <dialog id="modal" class="tour-dialog tour-flight-editing" open>
      <main id="modal-body"><div class="flight-summary">
        <fieldset class="flight-options anex-package-options">
          ${row(1,inbound,prompt)}${row(2,other,prompt)}
        </fieldset>
      </div></main>
    </dialog></html>`);
  for (const file of ['styles.css','mobile-controls-v1.css','ui.css','flights.css']) {
    await page.addStyleTag({path:path.join(assets,file)});
  }
  await page.evaluate(()=>history.replaceState({'anytour.prototype.v18.ui.v1':{type:'anex-quote',key:'pairs'}},''));
  await page.addScriptTag({path:path.join(assets,'flights.js')});
  await page.locator('.at21-segment').first().waitFor();
  const dialog = page.locator('#modal');
  for (const [width,size,expected,side] of [[1280,16,1000,true],[1280,20,1200,true],
      [1440,24,1400,true],[1280,24,1240,false],[1280,20,1200,true]]) {
    await page.setViewportSize({width,height:720});
    await page.evaluate(px=>document.documentElement.style.setProperty('font-size',px+'px','important'),size);
    const result = await dialog.evaluate(el=>{
      const pairs = [...el.querySelectorAll('.anex-pair-option')];
      const legs = pairs.map(pair=>pair.querySelectorAll('.anex-package-leg'));
      const segments = legs.map(pair=>pair[1].querySelectorAll('.at21-segment')[1].getBoundingClientRect());
      return {room:document.documentElement.clientWidth-40,width:el.getBoundingClientRect().width,
        span:segments[1].bottom-segments[0].top,
        side:legs.map(([a,b])=>a.getBoundingClientRect().right<=b.getBoundingClientRect().left),
        overflow:pairs.some(pair=>pair.scrollWidth>pair.clientWidth+1)};
    });
    assert.equal(result.width,Math.min(result.room,expected));
    assert.deepEqual(result.side,[side,side]);
    const emphasis = await dialog.locator('.at21-via').first().evaluate(code=>
      getComputedStyle(code).fontWeight !== getComputedStyle(code.parentElement).fontWeight);
    assert.equal(emphasis,side);
    assert.equal(result.overflow,false);
    if (size===20) assert.ok(result.span<=432,JSON.stringify(result));
  }
  await dialog.evaluate(el=>el.classList.remove('tour-flight-editing'));
  assert.equal((await dialog.boundingBox()).width,1000);
  await dialog.evaluate(el=>{
    el.querySelector('.anex-pair-option:last-child').remove();
    el.classList.add('tour-flight-editing');
  });
  assert.equal((await dialog.boundingBox()).width,1000);
  // Read a different return while the first pair remains selected.
  const list = page.locator('.anex-package-options');
  await list.evaluate((el,html)=>{
    const next = el.cloneNode(false);
    next.innerHTML=html;
    el.replaceWith(next);
  },
    Array.from({length:8},(_,i)=>row(i+1,i===4?other:inbound,prompt)).join(''));
  const segment = page.locator('.at21-segment').filter({hasText:'SU 424'});
  await segment.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const position = ()=>segment.evaluate(el=>{
    const r = el.getBoundingClientRect(), box = document.querySelector('#modal-body').getBoundingClientRect();
    return {top:r.top-box.top,space:box.bottom-r.bottom};
  });
  const painted = ()=>page.evaluate(()=>new Promise(resolve=>{
    requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)));
  }));
  await painted();
  const start = await position();
  assert.ok(start.top>0 && start.space>0,JSON.stringify(start));
  for (const width of [1120,1280]) {
    await page.setViewportSize({width,height:720});
    await painted();
    const result = await position();
    assert.ok(result.top>=0 && result.space>=0,JSON.stringify(result));
    assert.equal(await list.locator('input:checked').inputValue(),'1');
    if (width===1280) assert.ok(Math.abs(result.top-start.top)<=1);
  }
  // At large text the selected pair can be several screens away.
  // Identify the visible connection without adding height or changing selection.
  const note = segment.locator('.at21-middle-note');
  const label = ()=>note.evaluate(el=>getComputedStyle(el,'::after').content);
  assert.equal(await label(),'none');
  await page.evaluate(()=>document.documentElement.style.setProperty('font-size','32px','important'));
  await page.setViewportSize({width:1280,height:801});
  await painted();
  assert.equal(await label(),'none');
  const carrierLimit = ()=>note.evaluate(el=>getComputedStyle(el.parentElement).maxWidth);
  const limit = await carrierLimit();
  const before = await segment.boundingBox();
  for (const height of [800,720]) {
    await page.setViewportSize({width:1280,height});
    await painted();
    assert.ok((await label()).includes('Обратно · Вариант 5'));
    assert.equal(await carrierLimit(),limit);
    assert.equal((await segment.boundingBox()).height,before.height);
    assert.ok(await note.evaluate(el=>el.clientWidth>=el.scrollWidth && el.clientHeight>=el.scrollHeight));
    assert.equal(await list.locator('input:checked').inputValue(),'1');
  }
  await segment.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const box = await note.boundingBox();
  await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
  assert.equal(await list.locator('input:checked').inputValue(),'5');
  await page.setViewportSize({width:1440,height:900});
  assert.equal(await label(),'none');
  await page.close();
  console.log('PASS enlarged ANEX dialog and adjacent return segments');
}

async function choiceSize(browser) {
  const page = await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<!doctype html><html lang="ru">
    <dialog id="modal" class="tour-dialog" open>
      <main id="modal-body"></main>
      <footer id="modal-footer"><div class="footer-total">
        <span>За всех туристов</span><strong>Нужен расчёт</strong>
        <small class="footer-price-status at21-choice-note">Выбран вариант 1</small>
      </div><button class="primary" data-action="anex-package-calculate">Уточнить цену варианта 1</button></footer>
    </dialog></html>`);
  for (const file of ['styles.css','mobile-controls-v1.css','ui.css','flights.css']) {
    await page.addStyleTag({path:path.join(assets,file)});
  }
  for (const [width,height,parent] of [[1280,720,'modal-footer'],[761,430,'modal-body']]) {
    await page.setViewportSize({width,height});
    for (const size of [16,32]) {
      const results = await page.evaluate(({size,parent})=>{
        document.documentElement.style.setProperty('font-size',size+'px','important');
        const total = document.querySelector('.footer-total');
        document.getElementById(parent).prepend(total);
        const note = total.querySelector('small');
        return [false,true].map(pending=>{
          total.querySelector('strong').textContent=pending?'Уточняем цену':'Нужен расчёт';
          note.textContent='Выбран вариант '+(pending?40:1);
          const rect=note.getBoundingClientRect();
          return {font:parseFloat(getComputedStyle(note).fontSize),height:total.offsetHeight,
            clear:rect.top>=total.querySelector('strong').getBoundingClientRect().bottom &&
              rect.bottom<=total.getBoundingClientRect().bottom+1 && note.scrollWidth<=note.clientWidth+1};
        });
      },{size,parent});
      assert.deepEqual(results.map(r=>r.font),[size*.75,size*.75]);
      assert.ok(results.every(r=>r.clear),JSON.stringify(results));
      assert.equal(results[0].height,results[1].height);
    }
  }
  await page.close();
  console.log('PASS selected pair text scaling in footer and body');
}

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  try {
    await shortQuote(browser);
    await shortApplication(browser);
    await phoneHint(browser);
    await readSummary(browser);
    await mobileSummary(browser);
    await joinedCodes(browser);
    await compareStops(browser);
    await desktopOvernight(browser);
    await phoneMiddle(browser);
    await choiceSize(browser);
    await enlargedDialog(browser);
    await middle(browser);
    for (const args of [[1280,720,16,true],[1440,900,16,true],[1280,720,20,false],
                        [320,568,20,false],[390,844,24,false],[390,844,16,false],[430,932,16,false]]) await check(browser,...args);
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
