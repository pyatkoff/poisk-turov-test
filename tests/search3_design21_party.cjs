'use strict';
// Run with the directory produced by build(..., local_candidate=True) and
// the fixture directory v2/visual-search containing the 2026-09-23 snapshot.
// No server required. Only the local page and its static assets are served.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

const [bundle,fixtures] = process.argv.slice(2);
assert.ok(bundle && fixtures, 'Expected local candidate directory and v2/visual-search fixture directory');
const origin = 'https://party.invalid';
const prefix = '/_preview/search3-design-21/';
const html = fs.readFileSync(path.join(bundle,'poisk-turov/index.php'),'utf8').split('?>\n').at(-1);
const adapter = fs.readFileSync(path.join(fixtures,'fixture-data.js'),'utf8');
const snapshot = 'fixtures/live-search-2026-09-23.json';
const recorded = fs.readFileSync(path.join(fixtures,snapshot));

async function checkMeals(page,scale) {
  const open = page.locator('#quick-meal');
  const dialog = page.locator('#modal.meals-dialog');
  const options = dialog.locator('.meal-option');
  const query = dialog.locator('#meal-query');
  const selected = ()=>dialog.locator('[data-meal-choice]:checked').evaluateAll(nodes=>nodes.map(el=>el.value));
  await open.tap();
  await options.first().waitFor();
  const size = selector=>dialog.locator(selector).first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
  assert.equal(await size('.meal-option strong'),scale*.875);
  assert.equal(await size('#meal-result-preview'),scale*.75);
  await query.fill('UAI');
  await dialog.locator('.meal-option:visible').last().tap();
  await dialog.locator('#meal-clear-query').tap();
  await options.nth(1).tap();
  const both = ['Всё включено','Ультра всё включено'];
  assert.deepEqual(await selected(),both);
  await dialog.locator('[data-action="apply-meals"]').tap();
  await dialog.waitFor({state:'hidden'});
  await open.tap();
  await options.first().waitFor();
  assert.deepEqual(await selected(),both);
  await options.evaluateAll(rows=>rows.slice(3).forEach(row=>row.click()));
  assert.equal((await selected()).length,await options.count()-1);
  const fits = await dialog.evaluate(root=>{
    const body = root.querySelector('#modal-body');
    const action = root.querySelector('.picker-apply').getBoundingClientRect();
    const bounds = root.getBoundingClientRect();
    const normal = getComputedStyle(root.querySelector('.meal-option')).backgroundColor;
    const chosen = getComputedStyle(root.querySelector('.meal-option:has(input:checked)')).backgroundColor;
    return normal!==chosen && body.clientHeight>=100 && action.height>=44 &&
      action.bottom<=bounds.bottom && action.left>=bounds.left && action.right<=bounds.right &&
      [root,body,root.querySelector('#modal-footer')].every(el=>el.scrollWidth<=el.clientWidth+1);
  });
  assert.ok(fits,'meal options and Apply must remain reachable');
  await dialog.locator('[data-action="close-modal"]').tap();
  await dialog.waitFor({state:'hidden'});
  await open.tap();
  await options.first().waitFor();
  assert.deepEqual(await selected(),both);
  const label = open.locator('#meal-label');
  assert.equal(await label.textContent(),[both[1],both[0]].join(' · '));
  await options.evaluateAll(rows=>rows.slice(3).forEach(row=>row.click()));
  const all = await selected();
  const names = await dialog.locator('#meal-selection-status').textContent();
  await dialog.locator('[data-action="apply-meals"]').tap();
  await dialog.waitFor({state:'hidden'});
  assert.equal(await label.textContent(),both[1]+' и ещё\u00a0'+(all.length-1));
  assert.equal(await open.getAttribute('title'),names);
  assert.equal(await open.getAttribute('aria-label'),'Питание: '+names);
  await open.tap();
  await options.first().waitFor();
  assert.deepEqual(await selected(),all);
  await options.first().tap();
  await dialog.locator('[data-action="apply-meals"]').tap();
  await dialog.waitFor({state:'hidden'});
}

async function checkBudget(page,scale) {
  const open = page.locator('#quick-budget');
  const panel = page.locator('#inline-search-budget');
  const min = panel.locator('#budget-min'), max = panel.locator('#budget-max');
  const apply = panel.locator('[data-action="apply-budget"]');
  const cancel = panel.locator('[data-action="cancel-inline-search-picker"]');
  await open.tap();
  await min.fill('8 888 888');
  await max.fill('888888');
  assert.ok(await apply.isDisabled());
  assert.match(await panel.locator('#budget-error').innerText(),/не меньше/);
  await max.fill('98 888 888');
  assert.ok(await apply.isEnabled());
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  for (const field of [min,max]) {
    const fits = await field.evaluate(input=>input.scrollWidth<=input.clientWidth+1 && input.scrollLeft<=1);
    assert.ok(fits,'full amount must fit at '+scale+'px');
  }
  assert.equal(await apply.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)),scale*.875);
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await apply.tap();
  await panel.waitFor({state:'hidden'});
  assert.match((await open.innerText()).replace(/\s/g,''),/8888888₽—98888888₽/);
  await open.tap();
  await panel.locator('[data-action="budget-preset"][data-value="150000"]').tap();
  assert.equal(await max.inputValue(),'150000');
  await cancel.tap();
  await open.tap();
  assert.deepEqual([await min.inputValue(),await max.inputValue()],['8888888','98888888']);
  await cancel.tap();
}

async function check(browser,width,height,scale) {
  const page = await browser.newPage({viewport:{width,height},locale:'ru-RU',
    isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(4500);
  await page.route('**/*',route=>{
    const request = route.request(), url = new URL(request.url());
    if (request.method() !== 'GET' || url.origin !== origin || !url.pathname.startsWith(prefix)) {
      if (request.resourceType() !== 'image') errors.push(request.method()+' '+url.pathname);
      return route.abort();
    }
    const file = url.pathname.slice(prefix.length);
    if (file === 'poisk-turov/') return route.fulfill({contentType:'text/html',body:html});
    if (file === 'visual-search/'+snapshot) return route.fulfill({contentType:'application/json',body:recorded});
    const local = path.join(bundle,file);
    if (file === 'visual-search/app.js') {
      return route.fulfill({contentType:'application/javascript',body:adapter+'\n'+fs.readFileSync(local,'utf8')});
    }
    if (fs.existsSync(local) && fs.statSync(local).isFile()) return route.fulfill({path:local});
    return route.abort();
  });
  const first = s=>page.locator(s).first();
  const tap = action=>first('[data-action="'+action+'"]:visible').tap();
  await page.goto(origin+prefix+'poisk-turov/',{timeout:25000});
  const card = first('#cards .hotel-card');
  await card.waitFor({timeout:25000});
  await page.addStyleTag({content:'html{font-size:'+scale+'px!important}'});
  const initial = await card.getAttribute('id'), initialUrl = page.url();
  await first('[data-action="edit-search"]:visible,[data-action="top"]:visible').tap();
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  const actions = await page.locator('#search-form').evaluate(form=>
    ['.search-submit','#search-return','#search-edit-note'].map(selector=>{
      const el = form.querySelector(selector);
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect(), box = el.getBoundingClientRect();
      if (!(box.width && text.left>=box.left-1 && text.right<=box.right+1 &&
            text.top>=box.top-1 && text.bottom<=box.bottom+1)) {
        throw new Error('clipped search action '+selector);
      }
      return parseFloat(getComputedStyle(el).fontSize);
    }));
  assert.deepEqual(actions,[15,13,12].map(px=>px*scale/16));
  await checkMeals(page,scale);
  const stars = first('#quick-stars');
  const pressed = () => stars.locator('[aria-pressed=true]').allTextContents();
  const buttons = await stars.locator('button').evaluateAll(nodes=>nodes.map(el=>{
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect(), box = el.getBoundingClientRect();
    return {
      size:parseFloat(getComputedStyle(el).fontSize),
      fits:box.width>=44 && box.height>=44 && text.left>=box.left && text.right<=box.right
        && text.top>=box.top && text.bottom<=box.bottom
    };
  }));
  assert.deepEqual(buttons,Array(4).fill({size:scale*.75,fits:true}));
  assert.equal(await first('.quick-category legend').evaluate(el=>parseFloat(getComputedStyle(el).fontSize)),scale*.875);
  assert.deepEqual(await pressed(),['Любая']);
  await stars.locator('[data-value="5"]').tap();
  await stars.locator('[data-value="3"]').tap();
  assert.deepEqual(await pressed(),['3★','5★']);
  await stars.locator('[data-action="any-stars"]').tap();
  assert.deepEqual(await pressed(),['Любая']);
  if (width===390 && scale===32) {
    await first('#quick-budget').tap();
    const budget = first('#inline-search-budget');
    await budget.locator('#budget-min').fill('');
    await budget.locator('#budget-max').fill('1');
    const recovery = budget.locator('#budget-recovery');
    assert.ok(await recovery.isVisible());
    const apply = budget.locator('[data-action="apply-budget"]');
    const label = async ()=> (await apply.innerText()).replace(/\s+/g,' ');
    assert.equal(await label(),'Оставить лимит 1 ₽');
    await budget.locator('#budget-min').fill('50000');
    assert.ok(await apply.isDisabled());
    assert.equal(await label(),'Применить бюджет');
    await budget.locator('#budget-max').fill('75 000');
    assert.equal(await label(),'Оставить лимит 75 000 ₽');
    const suggested = await recovery.getAttribute('data-value');
    assert.ok(Number(suggested)>75000);
    await apply.tap();
    assert.ok(await first('#search-form').isVisible());
    assert.equal(page.url(),initialUrl);
    await first('#quick-budget').tap();
    assert.equal(await budget.locator('#budget-min').inputValue(),'50000');
    assert.equal(await budget.locator('#budget-max').inputValue(),'75000');
    assert.equal(await label(),'Оставить лимит 75 000 ₽');
    assert.equal(await recovery.getAttribute('data-value'),suggested);
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    const caps = await budget.locator('[data-action="budget-preset"]').evaluateAll(elements=>
      elements.slice(0,2).map(el=>{
        const {left,right,top,height} = el.getBoundingClientRect();
        return {left,right,top,height,overflow:el.scrollWidth-el.clientWidth};
      }));
    assert.equal(caps[0].top,caps[1].top,'both price caps should fit on the first row');
    assert.ok(caps[1].left-caps[0].right>=8);
    assert.ok(caps.every(c=>c.height>=44 && c.overflow<=1));
    await budget.locator('[data-action="budget-preset"][data-value="200000"]').tap();
    assert.ok(await recovery.isHidden());
    assert.match(await budget.locator('[data-action="apply-budget"]').innerText(),/отел/);
    await tap('cancel-inline-search-picker');
  }
  await tap('guests');
  const count = first('#inline-children');
  const age = i=>first('[data-inline-child-age="'+i+'"]');
  const done = first('[data-action="apply-guests"]');
  const panel = first('#inline-search-guests');
  const adults = first('#inline-adults');
  await adults.selectOption('4');
  await count.selectOption('3');
  assert.ok(await done.isDisabled());
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  const layout = await panel.evaluate(root=>{
    const buttons = [...root.querySelectorAll('button')];
    const [apply,cancel] = buttons.map(b=>b.getBoundingClientRect());
    const [adults,children] = [...root.querySelectorAll('.inline-search-fields select')];
    return {
      sizes: [...buttons,root.querySelector('#guest-error')].map(e=>parseFloat(getComputedStyle(e).fontSize)),
      fit: buttons.every(b=>b.offsetHeight>=44 && b.scrollWidth<=b.clientWidth+1)
        && root.scrollWidth<=root.clientWidth+1,
      gap: children.getBoundingClientRect().left-adults.getBoundingClientRect().right,
      sameRow: apply.top===cancel.top && apply.right<=cancel.left
    };
  });
  assert.deepEqual(layout.sizes,Array(3).fill(.875*scale));
  assert.ok(layout.fit && layout.gap>=7 && layout.sameRow,JSON.stringify(layout));
  for (const [index,value] of ['0','17','8'].entries()) {
    const room = await age(index).evaluate(select=>{
      const css = getComputedStyle(select), ctx = document.createElement('canvas').getContext('2d');
      ctx.font = css.fontSize+' '+css.fontFamily;
      return select.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
        - ctx.measureText(select.selectedOptions[0].text).width;
    });
    assert.ok(room>=20,'insufficient space for native arrow, '+room+' px at '+width);
    await age(index).selectOption(value);
  }
  assert.ok(await done.isEnabled());
  await count.selectOption('2');
  assert.equal(await age(1).inputValue(),'17');
  await count.selectOption('3');
  assert.equal(await age(2).inputValue(),'');
  assert.ok(await done.isDisabled());
  await age(2).selectOption('8');
  await tap('apply-guests');
  const party = await page.locator('#guests-label,#guests-detail').evaluateAll(nodes=>
    nodes.map(el=>{
      const box = el.closest('button').getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      return {size:parseFloat(getComputedStyle(el).fontSize),
        fits:text.width>0 && text.left>=box.left && text.right<=box.right &&
          text.top>=box.top && text.bottom<=box.bottom};
    }));
  assert.deepEqual(party,[{size:scale,fits:true},{size:scale*.8125,fits:true}]);
  await tap('guests');
  await adults.selectOption('1');
  await count.selectOption('0');
  await tap('cancel-inline-search-picker');
  await tap('guests');
  assert.equal(await adults.inputValue(),'4');
  assert.equal(await count.inputValue(),'3');
  for (const [i,value] of ['0','17','8'].entries()) assert.equal(await age(i).inputValue(),value);
  await tap('cancel-inline-search-picker');
  await tap('dates');
  const day = id=>first('[data-action="day-pick"][data-date="2026-10-'+id+'"]');
  if (width===568) {
    assert.ok(await day('03').evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }),'selected month is covered');
  }
  await day('03').tap();
  await day('27').tap();
  assert.match(await first('#date-error').innerText(),/22/);
  await day('05').tap();
  await tap('apply-dates');
  assert.match(await first('#dates-label').innerText(),/3–5/);
  const notice = first('#form-ages-recheck');
  assert.ok(await notice.isVisible());
  const warning = await notice.boundingBox();
  assert.ok(warning.y+warning.height <= (await first('.search-submit').boundingBox()).y);
  await tap('guests');
  for (const [i,value] of ['0','17','8'].entries()) assert.equal(await age(i).inputValue(),value);
  await age(0).selectOption('1');
  await tap('apply-guests');
  assert.ok(await notice.isHidden());
  assert.match(await first('#guests-detail').innerText(),/1 год · 17 лет · 8 лет/);
  await checkBudget(page,scale);
  await first('#search-return').tap();
  await first('#search-form').waitFor({state:'hidden'});
  assert.equal(page.url(), initialUrl);
  assert.equal(await card.getAttribute('id'),initial);
  if (width===390 && scale===32) {
    // At the desktop breakpoint the category column is narrower than on mobile.
    await page.setViewportSize({width:761,height:720});
    const linked = ['Ультра всё включено','Всё включено','Завтраки','Полупансион','Полный пансион'];
    const checkLinkedMeals = async()=>{
      assert.equal(await first('#meal-label').textContent(),linked[0]+' и ещё\u00a04');
      assert.equal(await first('#quick-meal').getAttribute('title'),linked.join(' · '));
      assert.equal(await first('#quick-meal').getAttribute('aria-label'),'Питание: '+linked.join(' · '));
    };
    await page.goto(origin+prefix+'poisk-turov/?stars=4%7C5&meals='+encodeURIComponent(linked.join('|')),{timeout:25000});
    await card.waitFor({timeout:25000});
    await page.addStyleTag({content:'html{font-size:32px!important}'});
    const edit = first('[data-action="edit-search"]:visible,[data-action="top"]:visible');
    const saved = [page.url(),await card.getAttribute('id')];
    await edit.tap();
    await checkLinkedMeals();
    assert.deepEqual(await pressed(),['4★','5★']);
    const [any,three,four,five] = await stars.locator('button').evaluateAll(nodes=>
      nodes.map(el=>el.getBoundingClientRect().toJSON()));
    assert.ok(any.y===three.y && four.y===five.y && four.y>=any.bottom);
    assert.ok(Math.abs(any.width-three.width)<1 && any.x===four.x && three.x===five.x);
    await first('#quick-meal').tap();
    const meals = first('#modal.meals-dialog');
    await meals.locator('.meal-option:has(input[value="Всё включено"]:checked)').tap();
    await meals.locator('[data-action="apply-meals"]').tap();
    await meals.waitFor({state:'hidden'});
    assert.equal(await first('#meal-label').textContent(),linked[0]+' и ещё\u00a03');
    await stars.locator('[data-action="any-stars"]').tap();
    await stars.locator('[data-value="3"]').tap();
    assert.deepEqual(await pressed(),['3★']);
    const draft = linked.filter(name=>name!=='Всё включено').join(' · ');
    assert.equal(await first('#quick-meal').getAttribute('title'),draft);
    assert.equal(await first('#quick-meal').getAttribute('aria-label'),'Питание: '+draft);
    assert.equal(page.url(),saved[0]);
    await first('#search-return').tap();
    await first('#search-form').waitFor({state:'hidden'});
    assert.deepEqual([page.url(),await card.getAttribute('id')],saved);
    await edit.tap();
    await checkLinkedMeals();
    assert.deepEqual(await pressed(),['4★','5★']);
    // Stress only the displayed label. The fixture catalog contains Moscow.
    const originLabel = first('#origin-label');
    const savedOrigin = await originLabel.textContent();
    // A long departure must not move the dates into the destination row.
    for (const w of [568,640]) {
      await page.setViewportSize({width:w,height:360});
      for (const city of [savedOrigin,'Минеральные Воды','Петропавловск-Камчатский']) {
        await originLabel.evaluate((el,name)=>el.textContent=name,city);
        const [from,to,dates,nights,guests] = await page.locator('.search-primary > .search-field')
          .evaluateAll(els=>els.map(el=>el.getBoundingClientRect().toJSON()));
        assert.ok(dates.top>=to.bottom && guests.top>=nights.bottom,'Keep route and dates separate at '+w);
        if (w===640) {
          assert.equal(from.top,to.top);
          assert.equal(dates.top,nights.top);
        }
      }
    }
    for (const [w,px,city] of [[1101,16,'Екатеринбург'],[1366,20,'Минеральные Воды'],[336,16,'Минеральные Воды']]) {
      await page.setViewportSize({width:w,height:720});
      await page.evaluate(px=>document.documentElement.style.setProperty('font-size',px+'px','important'),px);
      const intact = await originLabel.evaluate((el,name)=>{
        el.textContent = name;
        const range = document.createRange();
        range.setStart(el.firstChild,0);
        range.setEnd(el.firstChild,name.split(' ')[0].length);
        return range.getClientRects().length===1 && el.scrollWidth<=el.clientWidth+1;
      },city);
      assert.ok(intact,city+' must not split inside a word at '+w);
    }
    await originLabel.evaluate((el,name)=>el.textContent=name,savedOrigin);
    await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
    // At the first wide breakpoint enlarged text used to split even short words.
    await page.setViewportSize({width:1101,height:720});
    for (const selector of ['#origin-label','#nights-label']) {
      assert.ok(await first(selector).evaluate(el=>{
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length===1;
      }),selector+' should fit on one line');
    }
    assert.equal(await first('#guests-label').evaluate(el=>parseFloat(getComputedStyle(el).fontSize)),scale);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS family, invalid range, correction, cancel',width,height,scale);
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  try {
    for (const size of [[390,844,32],[320,568,32],[390,844,16],[568,320,16],[320,568,20],[430,932,20]]) await check(browser,...size);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
