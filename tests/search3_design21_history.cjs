'use strict';
// A same-document Back / Forward with a host that owns all radio state.
// This deliberately registers the host popstate listener before the candidate.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '../scripts/deploy/design21');

async function check(browser, width, height) {
  const page = await browser.newPage({viewport:{width,height}, serviceWorkers:'block'});
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', r => r.request().isNavigationRequest()
    ? r.fulfill({contentType:'text/html',body:`<!doctype html><meta charset="utf-8">
      <style>#modal-body{height:380px;overflow:auto;overflow-anchor:none}
      .anex-pair-option{display:block;min-height:140px}</style>
      <dialog id="modal"><button data-action="close-modal">Закрыть</button><main id="modal-body"></main></dialog>`})
    : r.abort());
  await page.goto('https://history.invalid/');
  await page.addStyleTag({path:path.join(root,'flights.css')});
  await page.addStyleTag({path:path.join(root,'candidate/ui.css')});
  await page.evaluate(() => {
    const dialog = document.querySelector('dialog');
    const body = document.querySelector('main');
    const route = 'anytour.prototype.v18.ui.v1';
    window.changes = 0;
    window.fixture = {key:'same',choice:40,changed:false,broken:false};
    document.addEventListener('change', e => { if (e.target.type==='radio') window.changes++; });
    window.showList = () => {
      const {key,choice,changed,broken,count=40,singleGroup,duplicate} = window.fixture;
      history.replaceState({[route]:{type:'anex-quote',key}},'');
      const leg = text => `<div class="anex-package-leg"><div class="flight-option-leg">${text}</div></div>`;
      const rows = Array.from({length:count},(_,index) => {
        const n = index+1;
        const out = broken && n===1 ? 'Рейс пока неизвестен' :
          `${!singleGroup && n%2?'Jet':'Sky'} · SU ${100+n} · 10:00 · 14:00 · SVO · IST / Sky · SU 500 · 16:00 · 17:30 · IST · AYT`;
        return `<label class="anex-pair-option"><input type="radio" name="anex-package-choice"
          value="${changed && n===1?'other':duplicate && n===1?2:n}" ${choice===n?'checked':''}>
          <span class="flight-option-caption"><strong>Вариант ${n}</strong><em class="flight-option-selected">Выбрано</em></span>
          <small class="flight-option-price">Цена тура с этими рейсами требует расчёта</small>
          ${leg(out)}${leg('Air · SU 700 · 10:00 · 15:00 · AYT · SVO')}</label>`;
      });
      body.innerHTML='<div class="anex-package-options">'+rows.join('')+'</div><div style="height:500px"></div>';
      dialog.showModal();
      body.scrollTop=0;
    };
    window.addEventListener('popstate', e => {
      if (e.state?.[route]) window.showList();
      else {dialog.close();body.replaceChildren();}
    });
    history.pushState({},'');
  });
  await page.addScriptTag({path:path.join(root,'candidate/flights.js')});
  await page.evaluate(() => window.showList());
  const filter = page.locator('.at21-find select');
  const radio = n => page.locator('input[value="'+n+'"]');
  const position = n => radio(n).evaluate(el=>el.getBoundingClientRect().top);
  const traverse = async (updates={},whileClosed) => {
    await page.goBack();
    await page.locator('dialog').waitFor({state:'hidden'});
    if (whileClosed) await whileClosed();
    await page.evaluate(props=>Object.assign(window.fixture,props),updates);
    await page.goForward();
    await page.locator('dialog[open]').waitFor();
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
  };
  await filter.selectOption('sky-10:00');
  for (const n of [40,8]) {
    await radio(n).evaluate(el=>{
      el.scrollIntoView({block:'center'});
      if(el.checked)el.focus({preventScroll:true});
    });
    const top = await position(n);
    await traverse();
    assert.equal(await filter.inputValue(),'sky-10:00');
    assert.equal(await page.locator('.anex-pair-option:visible').count(),20);
    assert.ok(await radio(40).isChecked());
    assert.ok(Math.abs(await position(n)-top)<=1,'reading position #'+n);
    if (n===40) assert.ok(await radio(n).evaluate(el=>document.activeElement===el));
  }
  // Portrait -> landscape changes the available height. The user can read
  // another pair while the host keeps #40 selected. The first test also
  // exercises a round trip with no user scroll between the two turns.
  if (width < height) {
    const style = await page.addStyleTag({content:
      '@media(orientation:landscape){#modal-body{height:135px}.anex-pair-option{min-height:270px}}'});
    const body = page.locator('main');
    const settle = () => page.evaluate(()=>new Promise(resolve=>{
      let frames=5;
      const tick=()=>--frames ? requestAnimationFrame(tick) : resolve(true);
      requestAnimationFrame(tick);
    }));
    const turn = async landscape => {
      await page.setViewportSize(landscape ? {width:height,height:width} : {width,height});
      await settle();
      assert.equal(await filter.inputValue(),'sky-10:00');
      assert.ok(await radio(40).isChecked());
    };
    const visible = el => el.evaluate(node=>{
      const box=node.closest('main').getBoundingClientRect(), r=node.getBoundingClientRect();
      return r.height>0 && r.top>=box.top-1 && r.bottom<=box.bottom+1;
    });
    const centre = async el=>{
      await el.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
      await settle();
    };
    const leg = radio(8).locator('..').locator('.at21-segment').last();
    for (const el of [radio(8),leg]) {
      await centre(el);
      const start=await body.evaluate(node=>node.scrollTop);
      const geometry = () => el.evaluate(node=>{
        const m=node.closest('main'), box=m.getBoundingClientRect(), r=node.getBoundingClientRect();
        const at = delta => document.elementFromPoint(box.left+box.width/2,box.top+box.height/2+delta)
          ?.closest('label')?.querySelector('input')?.value;
        return {viewport:[innerWidth,innerHeight],scale:visualViewport.scale,body:[box.width,box.height],
          scroll:m.scrollTop,top:r.top-box.top,height:r.height,at:[at(0),at(80)],tag:node.tagName};
      });
      // Chrome can deliver close from the previous history entry after
      // Forward. Exercise that order even in versions that dispatch it early.
      if (width===430) await page.evaluate(()=>document.querySelector('dialog').dispatchEvent(new Event('close')));
      const before = await geometry();
      await turn(true);
      const after = await geometry();
      console.log('rotation',JSON.stringify({before,after}));
      assert.ok(await visible(el),'reading #8 after rotation');
      await turn(false);
      assert.ok(Math.abs(await body.evaluate(node=>node.scrollTop)-start)<=1,'round trip');
    }
    // At a filtered card boundary the price belongs to #6, not the
    // hidden #7. Exercise the short layout with the heading below centre.
    const prompt = radio(6).locator('..').locator('.flight-option-price');
    await prompt.evaluate(el=>{
      el.dataset.at21Prompt='Вариант 6';
      el.parentNode.style.position='relative';
      el.style.cssText='position:absolute;bottom:0;left:0';
    });
    await centre(radio(8));
    await body.evaluate(el=>el.scrollTop-=24);
    await settle();
    const start = await position(8);
    assert.ok(await visible(prompt));
    await turn(true);
    assert.ok(await visible(prompt) && await visible(radio(8)), 'filtered boundary after turn');
    await turn(false);
    assert.ok(Math.abs(await position(8)-start)<=1, 'filtered boundary round trip');
    await centre(radio(8));
    // The browser may report the new width before the shorter viewport.
    await page.setViewportSize({width:height,height});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(true))));
    await turn(true);
    assert.ok(await visible(radio(8)),'staged rotation');
    await centre(radio(12));
    await turn(false);
    assert.ok(await visible(radio(12)),'manual scroll supersedes the old position');
    await body.evaluate(node=>node.scrollTop=0);
    await settle();
    await turn(true);
    assert.equal(await body.evaluate(node=>node.scrollTop),0);
    await turn(false);
    await style.evaluate(el=>el.remove());
  }
  // A host redraw can clamp the temporary unformatted list to a different
  // position. Keep a visible selection in place through the calculation.
  await page.evaluate(()=>{
    const dialog=document.querySelector('dialog');
    const body=document.querySelector('main');
    const footer=document.createElement('footer');
    footer.id='modal-footer';
    dialog.append(footer);
    window.renderQuote=(pending=false)=>{
      window.showList();
      body.insertAdjacentHTML('beforeend','<p role="status" id="anex-package-status">'+
        (pending?'Уточняем полную цену тура с выбранным перелётом…':'')+'</p>');
      footer.innerHTML='<div class="footer-total"><strong>Цена уточняется</strong>'+
        '<small class="footer-price-status">'+(pending?'Уточняем полную цену тура…':'Цена требует подтверждения')+
        '</small></div><button data-action="anex-package-calculate" '+(pending?'disabled':'')+
        '>Уточнить цену с этими рейсами</button>';
    };
    footer.addEventListener('click',e=>{
      if (e.target.dataset.action==='return-to-results') {
        dialog.close();
        return;
      }
      if (window.ignore) return;
      if (window.other) window.fixture.key='other';
      window.renderQuote(true);
    });
    window.renderQuote();
  });
  const calculate=page.locator('[data-action="anex-package-calculate"]');
  const prepare=async()=>{
    await filter.selectOption('sky-10:00');
    await radio(40).evaluate(el=>el.scrollIntoView({block:'center'}));
    assert.equal(await page.locator('footer strong').innerText(),'Нужен расчёт');
    return position(40);
  };
  const initial=await prepare();
  await calculate.click();
  assert.ok(await calculate.isDisabled());
  assert.equal(await calculate.innerText(),'Расчёт варианта\u00a040…');
  assert.equal(await filter.inputValue(),'sky-10:00');
  assert.ok(Math.abs(await position(40)-initial)<=1);
  assert.ok(await radio(40).isChecked());
  // The error replaces the list and inserts an alert above it. Model the
  // host's synchronous position restore before the filter is re-applied.
  await page.evaluate(()=>{
    window.rejectQuote=(mode)=>{
      const body=document.querySelector('main');
      const scroll=body.scrollTop;
      const checked=body.querySelector('input:checked');
      const rowTop=checked.closest('label').getBoundingClientRect().top;
      if (mode==='different') window.fixture.key='another';
      window.showList();
      body.insertAdjacentHTML('afterbegin','<p id="anex-package-status" role="alert">Ответ поставщика</p>');
      document.querySelector('footer').innerHTML='<div class="footer-total">'+
        '<span>Цена из поиска за всех</span><strong>123 456 ₽</strong>'+
        '<small>Не удалось подтвердить полную цену тура.</small></div>'+
        '<button data-action="return-to-results">К результатам поиска</button>';
      if (mode==='moved') body.append(document.querySelector('footer .footer-total'));
      body.scrollTop=scroll;
      if (mode==='selected') {
        body.scrollTop+=body.querySelector('input:checked').closest('label').getBoundingClientRect().top-rowTop;
      }
    };
  });
  for (const mode of ['selected','reading','moved','immediate','top','different']) {
    if (mode!=='selected') {
      await page.evaluate(()=>window.renderQuote());
      await prepare();
      await calculate.click();
    }
    const n=mode==='selected'?40:8;
    if (mode==='reading'||mode==='moved') {
      await radio(n).evaluate(el=>el.scrollIntoView({block:'center'}));
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>done(true))));
    }
    const before=await radio(n).evaluate((el,mode)=>{
      if (mode==='immediate') el.scrollIntoView({block:'center'});
      if (mode==='top'||mode==='different') document.querySelector('main').scrollTop=0;
      const top=el.getBoundingClientRect().top;
      window.rejectQuote(mode);
      return top;
    },mode);
    assert.equal(await page.getByRole('alert').innerText(),'Ответ поставщика');
    const assertOutcome=async parent=>{
      const status=page.locator('footer :is(small,.at21-decline-status):visible');
      assert.equal(await status.count(),1);
      assert.equal(await status.innerText(),'Вариант 40 · Цена не подтверждена');
      assert.equal(await page.locator(parent+' > .footer-total strong').innerText(),'123 456 ₽');
      assert.equal(await page.locator(parent+' > .footer-total span').innerText(),'Цена из поиска за всех');
      assert.equal(await page.getByRole('alert').count(),1);
    };
    await assertOutcome(mode==='moved'?'main':'footer');
    assert.equal(await page.locator('footer button').innerText(),'К результатам поиска');
    assert.ok(await radio(40).isChecked());
    assert.equal(await page.locator('main.at21-pricing').count(),0);
    if (mode==='top'||mode==='different') {
      assert.equal(await page.locator('main').evaluate(el=>el.scrollTop),0);
    } else {
      assert.equal(await filter.inputValue(),'sky-10:00');
      const after=await position(n);
      assert.ok(Math.abs(after-before)<=1,'rejected quote '+mode+' '+before+' to '+after);
    }
    if (mode==='moved') {
      // Resizing the host relocates the same price without redrawing its buttons.
      for (const parent of ['footer','main','footer']) {
        await page.evaluate(where=>{
          const total=document.querySelector('.footer-total');
          const target=document.querySelector(where);
          if (where==='main') target.append(total);
          else target.prepend(total);
        },parent);
        await assertOutcome(parent);
      }
    }
  }
  const closeToResults=()=>page.evaluate(()=>{
    const dialog=document.querySelector('dialog');
    return new Promise(resolve=>{
      dialog.addEventListener('close',()=>resolve(true),{once:true});
      document.querySelector('[data-action="return-to-results"]').click();
    });
  });
  // At the bottom of a short scrollport the radio is offscreen. Replace
  // the pending total with a shorter summary, then simulate a taller CTA.
  if (width===390) {
    const sizing=await page.addStyleTag({content:
      'main#modal-body{height:210px} .anex-pair-option{min-height:320px}'+
      'main>.footer-total{margin-top:20px;padding-top:16px}'+
      'main>#anex-package-status{height:40px;margin:0} footer{height:90px}'});
    // The middle of a tall pair can fill the entire viewport. Keep that
    // pair on calculate, then follow a new reading position while waiting.
    await page.evaluate(()=>{
      window.fixture.key='same';
      window.renderQuote();
    });
    await filter.selectOption('sky-10:00');
    const readMiddle=async n=>{
      await radio(n).evaluate(el=>{
        el.closest('label').scrollIntoView({block:'center',behavior:'instant'});
        return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))));
      });
      assert.ok(await radio(n).evaluate(el=>{
        const box=el.closest('main').getBoundingClientRect();
        const row=el.closest('label').getBoundingClientRect();
        return el.getBoundingClientRect().bottom<box.top && row.bottom>box.bottom;
      }));
      return position(n);
    };
    // Back and Forward can reopen a tall unselected pair without a visible
    // radio. The filter and checked flight must survive both traversals.
    const original=await readMiddle(8);
    for (let turn=0;turn<2;turn++) {
      // The header can wrap differently when opened from the results.
      await traverse({},()=>page.locator('main').evaluate((el,pass)=>{
        el.style.marginTop=pass?'':'28px';
      },turn));
      assert.equal(await filter.inputValue(),'sky-10:00');
      assert.ok(await radio(40).isChecked());
      assert.ok(Math.abs(await position(8)-original)<=1,'tall pair on Forward');
    }
    // A new layout invalidates the pixel offset, not the route filter.
    const bodyWidth=await page.locator('main').evaluate(el=>el.clientWidth);
    await traverse({},()=>page.locator('main').evaluate((el,w)=>el.style.width=w+'px',bodyWidth-44));
    assert.equal(await filter.inputValue(),'sky-10:00');
    assert.ok(await radio(40).isChecked());
    assert.equal(await page.locator('main').evaluate(el=>el.scrollTop),0);
    await page.locator('main').evaluate(el=>el.style.removeProperty('width'));
    await readMiddle(8);
    await traverse({key:'changed'});
    assert.equal(await page.locator('main').evaluate(el=>el.scrollTop),0);
    await page.evaluate(()=>{
      window.fixture.key='same';
      window.renderQuote();
    });
    await filter.selectOption('sky-10:00');
    const reading=await readMiddle(8);
    await calculate.click();
    assert.ok(await calculate.isDisabled());
    assert.ok(Math.abs(await position(8)-reading)<=1,'tall pair on calculate');
    const moved=await readMiddle(12);
    await page.evaluate(()=>window.rejectQuote('reading'));
    assert.ok(Math.abs(await position(12)-moved)<=1,'tall pair after scrolling during quote');
    assert.equal(await filter.inputValue(),'sky-10:00');
    assert.ok(await radio(40).isChecked());
    for (const grow of [false,true]) {
      await page.evaluate(()=>{
        window.fixture.key='same';
        window.renderQuote(true);
        const body=document.querySelector('main');
        body.querySelector('.anex-package-options + div').remove();
        body.prepend(document.querySelector('#anex-package-status'));
        const total=document.querySelector('footer .footer-total');
        total.style.height='105px';
        body.append(total);
      });
      await filter.selectOption('sky-10:00');
      const body=page.locator('main');
      await body.evaluate(el=>{
        el.scrollTop=el.scrollHeight;
        return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))));
      });
      const before=await position(40);
      assert.ok(before < await body.evaluate(el=>el.getBoundingClientRect().top));
      for (let attempt=0;attempt<3;attempt++) {
        if (attempt) await closeToResults();
        await page.evaluate(grow=>{
          const body=document.querySelector('main'), scroll=body.scrollTop;
          window.rejectQuote('moved');
          body.querySelector('.anex-package-options + div').remove();
          body.querySelector('.footer-total').style.height=grow?'125px':'72px';
          body.scrollTop=scroll;
        },grow);
        const after=await position(40);
        assert.ok(Math.abs(after-before)<=1,'last pair '+before+' to '+after);
        assert.equal(await filter.inputValue(),'sky-10:00');
        assert.ok(await radio(40).isChecked());
        assert.ok(await body.evaluate(el=>{
          const price=el.querySelector('.footer-total strong').getBoundingClientRect();
          const b=el.getBoundingClientRect();
          return price.top>=b.top && price.bottom<=b.bottom+1 &&
            el.scrollHeight-el.clientHeight-el.scrollTop<=1;
        }));
      }
    }
    await sizing.evaluate(el=>el.remove());
  }
  // The host closes immediately and reopens the rejected quote without
  // another calculation. A different context must not inherit the filter.
  for (const mode of ['same','partial','offer','choice','set','search','fresh']) {
    await page.evaluate(()=>{
      Object.assign(window.fixture,{key:'same',choice:40,changed:false});
      history.replaceState(history.state,'','?adults=2');
      window.renderQuote();
      window.rejectQuote('reading');
    });
    await filter.selectOption('sky-10:00');
    const y=await radio(8).evaluate((el,partial)=>{
      const body=document.querySelector('main');
      if (partial) body.style.height='84px';
      el.scrollIntoView({block:'center'});
      if (partial) body.scrollTop+=65;
      return el.getBoundingClientRect().top;
    },mode==='partial');
    await closeToResults();
    await page.evaluate(mode=>{
      if (mode==='offer') window.fixture.key='different';
      if (mode==='choice') window.fixture.choice=38;
      if (mode==='set') window.fixture.changed=true;
      if (mode==='search') history.replaceState(history.state,'','?adults=3');
      if (mode==='fresh') window.renderQuote();
      else window.rejectQuote('reading');
    },mode);
    const match=mode==='same'||mode==='partial';
    assert.equal(await filter.inputValue(),match?'sky-10:00':'',mode);
    assert.ok(await radio(mode==='choice'?38:40).isChecked());
    if (match) assert.ok(Math.abs(await position(8)-y)<=1,'reopen '+mode);
    else assert.equal(await page.locator('main').evaluate(el=>el.scrollTop),0,mode);
    await page.locator('main').evaluate(el=>el.style.removeProperty('height'));
  }
  // Short lists and lists with one outbound group have no filter. Their
  // position still belongs to a specific quote, selection and set of IDs.
  for (const mode of ['two','five','one-group','choice','set','duplicate','search','unknown']) {
    const count=mode==='two'?2:mode==='one-group'?10:5;
    await page.evaluate(({count,mode})=>{
      window.fixture={key:'short',choice:count,count,singleGroup:mode==='one-group',
        duplicate:mode==='duplicate',broken:mode==='unknown'};
      history.replaceState(history.state,'','?adults=2');
      window.renderQuote();
      window.rejectQuote('reading');
    },{count,mode});
    assert.equal(await filter.count(),0);
    await radio(count).evaluate(el=>el.scrollIntoView({block:'center'}));
    const before=await page.locator('main').evaluate(body=>body.scrollTop);
    assert.ok(before>0,mode);
    await closeToResults();
    await page.evaluate(mode=>{
      if (mode==='choice') window.fixture.choice=3;
      if (mode==='set') window.fixture.changed=true;
      if (mode==='search') history.replaceState(history.state,'','?adults=3');
      window.renderQuote();
      window.rejectQuote('reading');
    },mode);
    const match=['two','five','one-group'].includes(mode);
    assert.equal(await page.locator('main').evaluate(body=>body.scrollTop),match?before:0,mode);
    assert.ok(await radio(mode==='choice'?3:count).isChecked());
    assert.equal(await filter.count(),0);
    assert.equal(await page.getByRole('alert').count(),1);
  }
  await page.evaluate(()=>{window.fixture={key:'same',choice:40};});
  // The same controls can be reached via browser traversal while still
  // open. Do not apply a rejection snapshot to different search conditions.
  await page.evaluate(()=>{
    history.replaceState(history.state,'','?adults=3');
    history.pushState(history.state,'','?adults=2');
    window.rejectQuote('reading');
    window.addEventListener('popstate',()=>window.rejectQuote('reading'),{once:true});
  });
  await filter.selectOption('sky-10:00');
  await page.goBack();
  assert.equal(new URL(page.url()).search,'?adults=3');
  assert.equal(await filter.inputValue(),'');
  await page.evaluate(()=>{window.fixture.key='same';});
  // Ignore a late redraw after an unhandled click and a new offer with
  // identical choices. Neither should be pulled down to the last radio.
  for (const mode of ['ignore','other','offscreen']) {
    await page.evaluate(mode=>{
      window.ignore=mode==='ignore';
      window.other=mode==='other';
      window.renderQuote();
    },mode);
    await prepare();
    if (mode==='offscreen') await page.locator('main').evaluate(el=>el.scrollTop=0);
    await calculate.click();
    if (mode==='ignore') await page.evaluate(()=>new Promise(done=>setTimeout(()=>{
      window.renderQuote(true);
      done(true);
    },0)));
    assert.equal(await page.locator('main').evaluate(el=>el.scrollTop),0,mode);
  }
  await page.evaluate(()=>{
    const status=document.querySelector('#anex-package-status');
    status.role='alert';
    status.textContent='Попробуйте позже';
    document.querySelector('footer strong').textContent='123 456 ₽';
    document.querySelector('main').append(document.createElement('span'));
  });
  assert.equal(await page.locator('footer strong').innerText(),'123 456 ₽');
  assert.equal(await page.getByRole('alert').innerText(),'Попробуйте позже');
  await page.evaluate(()=>{
    window.quoteFooter=document.querySelector('footer');
    window.quoteFooter.remove();
    window.fixture.key='same';
    window.showList();
  });
  await traverse({key:'different'});
  assert.equal(await filter.inputValue(),'');
  await filter.selectOption('sky-10:00');
  await traverse({changed:true});
  assert.equal(await filter.inputValue(),'');
  await filter.selectOption('sky-10:00');
  await traverse({choice:38});
  assert.equal(await filter.inputValue(),'');
  assert.ok(await radio(38).isChecked());
  await traverse({broken:true});
  assert.equal(await filter.count(),0,'do not derive the outbound filter from a return leg');
  assert.equal(await page.locator('.anex-pair-option:visible').count(),40);
  assert.equal(await page.evaluate(()=>window.changes),0);
  // When a previously pinned choice disappears, keep the new radio in view.
  await page.evaluate(()=>{
    Object.assign(window.fixture,{choice:1,broken:false,changed:false});
    window.showList();
  });
  await filter.selectOption('sky-10:00');
  assert.equal(await page.locator('.anex-pair-option:visible').count(),21);
  await radio(40).evaluate(el=>el.scrollIntoView({block:'center'}));
  const badge=page.locator('.anex-pair-option:has(input:checked) .flight-option-selected');
  assert.equal(await badge.innerText(),'Выбрано · вне фильтра');
  const beforePick=await position(40);
  await radio(40).check();
  assert.equal(await badge.innerText(),'Выбрано');
  assert.equal(await page.locator('.flight-option-selected span').count(),0);
  assert.equal(await page.locator('.anex-pair-option:visible').count(),20);
  assert.ok(Math.abs(await position(40)-beforePick)<=1,'choice jumped after unpinning');
  // Comparing other pairs does not change which pair the footer will price.
  await page.evaluate(()=>{
    window.ignore=window.other=false;
    document.querySelector('dialog').append(window.quoteFooter);
    Object.assign(window.fixture,{choice:1,key:'comparison'});
    window.renderQuote();
  });
  // At this width one digit fits on the first line, but two wrap.
  await page.addStyleTag({content:'#modal-footer button{font:12px monospace;width:24ch;padding:0;border:0}'});
  const buttonHeight=()=>calculate.evaluate(el=>el.offsetHeight);
  const note=page.locator('.footer-price-status');
  assert.equal(await note.innerText(),'Выбран вариант 1');
  const singleDigitHeight=await buttonHeight();
  assert.equal(await calculate.innerText(),'Уточнить цену варианта\u00a01');
  const reserved=await calculate.getAttribute('data-at21-label');
  assert.match(reserved,/варианта\u00a0\d{2}$/);
  await filter.selectOption('sky-10:00');
  await radio(18).check();
  assert.equal(await note.innerText(),'Выбран вариант 18');
  assert.equal(await calculate.innerText(),'Уточнить цену варианта\u00a018');
  assert.equal(await buttonHeight(),singleDigitHeight);
  await page.evaluate(()=>{window.fixture.choice=18;});
  await radio(30).evaluate(el=>el.scrollIntoView({block:'center'}));
  const reading=await position(30);
  assert.ok(await position(18)<0);
  await calculate.click();
  assert.equal(await note.innerText(),'Выбран вариант 18');
  assert.equal(await calculate.innerText(),'Расчёт варианта\u00a018…');
  assert.equal(await calculate.getAttribute('data-at21-label'),reserved);
  assert.equal(await buttonHeight(),singleDigitHeight);
  assert.ok(await calculate.isDisabled());
  assert.equal(await filter.inputValue(),'sky-10:00');
  assert.ok(await radio(18).isChecked());
  assert.ok(Math.abs(await position(30)-reading)<=1,'browsed pair jumped on calculation');
  await page.evaluate(()=>{window.fixture.choice=null;window.renderQuote();});
  assert.equal(await note.innerText(),'С выбранными рейсами');
  assert.equal(await calculate.innerText(),'Уточнить цену с этими рейсами');
  await radio(2).check();
  await radio(4).evaluate(el=>el.closest('label').querySelector('strong').textContent='Другой рейс');
  await radio(4).check();
  assert.equal(await calculate.innerText(),'Уточнить цену с этими рейсами');
  await calculate.evaluate(el=>el.textContent='Другое действие');
  await radio(6).check();
  assert.equal(await calculate.innerText(),'Другое действие');
  assert.deepEqual(errors,[]);
  console.log('PASS history, quote, rejection, reading, isolation, unknown outbound',width,height);
  await page.close();
}

async function largeText(browser) {
  const page=await browser.newPage({viewport:{width:320,height:660}});
  await page.setContent(`<!doctype html><meta charset="utf-8">
    <style>
      html{font-size:20px}
      dialog{width:288px;padding:0}
      .footer-total{display:grid;grid-template-columns:minmax(0,1fr) auto;overflow-wrap:anywhere}
      .primary{width:100%;font:inherit;padding:12px}
    </style>
    <dialog class="tour-dialog" open><main id="modal-body"></main><footer id="modal-footer"></footer></dialog>`);
  await page.addStyleTag({path:path.join(root,'candidate/ui.css')});
  await page.addScriptTag({path:path.join(root,'candidate/flights.js')});
  for (const parent of ['footer','main']) {
    const render=async pending=>{
      await page.evaluate(({parent,pending})=>{
        const body=document.querySelector('main');
        body.innerHTML='<p id="anex-package-status" role="status">'+
          (pending?'Уточняем полную цену тура с выбранным перелётом…':'')+'</p>';
        document.querySelector('footer').innerHTML='<button class="primary" data-action="anex-package-calculate" '+
          (pending?'disabled':'')+'>Уточнить цену с этими рейсами</button>';
        document.querySelector(parent).insertAdjacentHTML('afterbegin',
          '<div class="footer-total"><span>За всех туристов</span><strong>Цена уточняется</strong>'+
          '<small class="footer-price-status">'+(pending?'Уточняем полную цену тура…':'Цена требует подтверждения')+
          '</small></div>');
      },{parent,pending});
      assert.equal(await page.locator('strong').innerText(),pending?'Уточняем цену':'Нужен расчёт');
      return page.evaluate(()=>['.footer-total','button'].map(s=>document.querySelector(s).offsetHeight));
    };
    const ready=await render(false);
    assert.equal(await page.locator('.footer-total').evaluate(e=>getComputedStyle(e).display),'flex');
    assert.deepEqual(await render(true),ready);
    assert.equal(await page.getByRole('button',{name:'Идёт расчёт…',exact:true}).count(),1);
  }
  await page.close();
  console.log('PASS large text, moved total, progress name and height');
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  try {
    await largeText(browser);
    for (const size of [[390,844],[430,932],[1280,720],[1440,900]]) await check(browser,...size);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
