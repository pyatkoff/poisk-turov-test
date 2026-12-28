'use strict';
// Pure rendering characterization. Fictional pairs, no browser/provider/lead I/O.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const sourcePath = path.resolve(__dirname, '../v2/visual-search/flight-picker-v18.js');
const source = fs.readFileSync(sourcePath, 'utf8')+'\n'+fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/flight-picker-ui-v1.js'),'utf8');
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const text = value => value == null ? '' : String(value);
function freeze(value) {
  if (value && typeof value === 'object') {Object.values(value).forEach(freeze); Object.freeze(value);}
  return value;
}
const segment = (extra = {}) => ({company: 'Example Air', number: 'EX 101', baggage: 20, carryOn: '5 кг',
  ...extra, departure: {port: 'AAA', time: '09:10', date: '2026-10-01', ...extra.departure},
  arrival: {port: 'BBB', time: '12:20', date: '2026-10-01', ...extra.arrival}});
const pair = (forward, backward, total = 123456.5) => ({forward, backward, testTotal: total});
const cases = freeze([
  ['same-carrier', pair([segment()], [segment()])],
  ['different-carriers', pair([segment()], [segment({company: 'Return Air'})])],
  ['missing-carriers', pair([segment({company: ''})], [segment({company: null})])],
  ['missing-routes', {testTotal: null}],
  ['empty-routes', pair([], [], null)],
  ['one-direction', pair([segment()], [], 110000)],
  ['different-bags', pair([segment()], [segment({baggage:15})])],
  ['connections', pair([segment(), segment({departure: {port: 'BBB'}, arrival: {port: 'CCC'}})], [segment()])],
  ['airport-change', pair([segment(), segment({departure: {port: 'XXX'}, arrival: {port: 'CCC'}})], [segment()])],
  ['placeholder', pair([segment({number: 'EX000', baggage: 0, carryOn: '0', departure: {time: '00:00'}, arrival: {time: '00:00'}})], [segment()])],
  ['overnight', pair([segment({departure: {time: '23:10'}, arrival: {time: '03:20', date: '2026-10-02'}})], [segment()])],
  ['unknown-facts', pair([segment({baggage: null, carryOn: null, departure: {port: '', time: '', date: ''}})], [segment({baggage: -1, arrival: {port: '', date: 'not-a-date'}})])],
  ['mixed-allowances', pair([segment({baggage: 0, carryOn: '0'}), segment({baggage: 15})], [segment({baggage: 23})])],
  ['escaped-labels', pair([segment({company: '<script>"A"&B</script>', departure: {port: '<AAA>'}})], [segment({company: '<script>"A"&B</script>', arrival: {port: 'B&"C"'}})])]
]);
const alternative = freeze(pair([segment({company: 'Alternative Air'})], [segment({company: 'Alternative Air'})], 130000));
const routes = (html, end) => {
  const start = html.indexOf('<div class="flight-compact-routes">');
  const stop = html.indexOf(end, start);
  assert.ok(start >= 0 && stop > start, 'expected existing route wrapper');
  return html.slice(start, stop);
};
function checkReopenedPrices(api, candidate, helpers, legacy) {
  const offer = {tour: {id: 'reopened'}, quoteListingTotal: 120000, total: 130000,
    flightChoiceId: '1', variants: [candidate, alternative]};
  const labels = (checked, listing) => {
    const reopened = {...offer, tour: {...offer.tour, price: checked}, quoteListingTotal: listing};
    const html = api.render(reopened, reopened.flightChoiceId, {...helpers, amount: value => Number(value?.value ?? value)});
    return Array.from(html.matchAll(/<span data-flight-difference>([^<]*)<\/span>/g), match => match[1]);
  };
  for (const checked of [123456.5, {value: '123456.50', currency: 'RUB'}]) {
    assert.deepEqual(labels(checked, offer.quoteListingTotal), ['Без доплаты', '+6543.50 ₽ к туру']);
  }
  assert.deepEqual(labels({value: 0}, 123456.5), ['Без доплаты', '+6543.50 ₽ к туру']);
  assert.deepEqual(labels(undefined, 0), [legacy ? 'На 6543.50 ₽ дешевле выбранного' : '', 'Выбрано']);
  if (!legacy) assert.deepEqual(labels(null, undefined), ['', 'Выбрано']);
}
function collect(code, legacy = false) {
  const window = {};
  vm.runInNewContext(code, {window}, {filename: sourcePath});
  const api = window.AnyTourFlightPickerV18;
  assert.equal(Object.isFrozen(api), true);
  assert.deepEqual(Object.keys(api), ['render', 'bind', 'pairSummary', 'selectionSummary', 'allowanceValue', 'directionAllowance']);
  const output = [];
  for (const [name, candidate] of cases) {
    const priceCalls = [], fuelCalls = [];
    const helpers = {esc, text, money: n => Number(n).toFixed(2) + ' ₽',
      price(tour, variant) {priceCalls.push([tour.id, variant.testTotal]); return variant.testTotal;},
      legHTML: (segments, label) => `<p>${esc(label)}: ${esc(JSON.stringify(segments || []))}</p>`,
      fuelText(offer) {fuelCalls.push([offer.tour.id, offer.flightChoiceId]); return 'уточняется';}
    };
    if (name === 'same-carrier') {
      checkReopenedPrices(api, candidate, helpers, legacy);
      priceCalls.length = 0; fuelCalls.length = 0;
    }
    const summary = api.pairSummary(candidate, helpers);
    const summaryRoutes = routes(summary, '<div class="chosen-flight-allowances">');
    assert.equal(priceCalls.length, 0, 'summary cannot calculate a price');
    assert.equal(fuelCalls.length, 0, 'summary cannot query fuel');
    if (name === 'same-carrier') {
      assert.equal((summary.match(/flight-pair-carriers/g) || []).length, 1);
      assert.equal((summary.match(/flight-route-carrier/g) || []).length, 0);
    }
    if (name === 'different-carriers') {
      assert.equal((summary.match(/flight-route-carrier/g) || []).length, 2);
      assert.equal(summary.includes('flight-pair-carriers'), false);
    }
    if (name === 'missing-routes' || name === 'empty-routes') assert.equal((summary.match(/Расписание уточняется/g) || []).length, 2);
    if (name === 'connections') assert.ok(summary.includes('Пересадка: BBB'));
    if (name === 'airport-change') assert.ok(summary.includes('Пересадка: BBB / XXX'));
    if (name === 'placeholder') assert.ok(summary.includes('Время уточняется'));
    if (name === 'escaped-labels') {assert.ok(summary.includes('&lt;script&gt;')); assert.ok(!summary.includes('<script>'));}
    output.push({name, summary});
    for (const selected of [null, '0', '1', '12', '99']) {
      priceCalls.length = 0; fuelCalls.length = 0;
      const offer = freeze({tour: {id: name}, total:123456.5, variants: [candidate, alternative]});
      const html = api.render(offer, selected, helpers);
      const [brief, second] = Array.from(html.matchAll(/<div class="flight-comparison">(.+?)<\/div>/g), match => match[1]);
      assert.ok(second.includes('+6543.50 ₽ к туру'), 'drafting a different pair keeps the original tour price as its reference');
      if (name === 'same-carrier') assert.match(brief, /Без доплаты.*Вылет 09:10.*Багаж 20 кг/);
      if (name === 'different-bags') assert.match(brief, /Багаж туда — 20 кг, обратно — 15 кг/);
      if (name === 'mixed-allowances') assert.match(brief, /Разный багаж по участкам/);
      if (name === 'one-direction') assert.match(brief, /data-flight-difference="unknown"><\/span>.*Багаж туда — 20 кг, обратно — уточняется/);
      if (name === 'placeholder') assert.doesNotMatch(brief, /Без доплаты|к туру|выбранного/);
      if (name === 'missing-routes') assert.match(brief, /data-flight-difference><\/span><span>Вылет уточняется<\/span><span>Багаж уточняется/);
      if (name === 'placeholder') assert.match(brief, /Вылет уточняется.*Багаж туда — уточняется, обратно — 20 кг/);
      assert.equal(routes(html, '<div class="flight-price">'), summaryRoutes, `${name}: picker/summary route parity`);
      assert.equal((html.match(/class="flight-option flight-option-compact"/g) || []).length, 2);
      assert.ok(html.includes('data-flight-index="0"')); assert.ok(html.includes('data-flight-index="1"'));
      assert.equal(html.includes('value="0" checked'), selected === '0');
      assert.equal(html.includes('value="1" checked'), selected === '1');
      const expected = offer.variants.map(pair => [name, pair.testTotal]);
      const selectedCall = expected[selected];
      if (legacy && selectedCall) expected.unshift(selectedCall);
      assert.deepEqual(priceCalls, expected, 'one price lookup per option, in provider order');
      // Keep the historical record of the now redundant selected-pair lookup
      // only in the comparison snapshot, after checking every real call.
      const pinnedCalls = !legacy && selectedCall ? [selectedCall, ...priceCalls] : [...priceCalls];
      assert.deepEqual(fuelCalls, [[name, '0'], [name, '1']]);
      if (name === 'escaped-labels') assert.ok(!html.includes('<script>'));
      output.push({name, selected, html, selection: api.selectionSummary(offer, selected), priceCalls: pinnedCalls, fuelCalls: [...fuelCalls]});
    }
  }
  return output;
}
// A single available flight is different from one matching a multi-pair filter.
{
  const {JSDOM}=require('jsdom'),dom=new JSDOM('<main></main>',{runScripts:'outside-only'});
  const w=dom.window,host=w.document.querySelector('main');
  w.eval(source);w.matchMedia=()=>({matches:false});
  const api=w.AnyTourFlightPickerV18;
  const helpers={esc,text,price:(_,v)=>v.testTotal,money:String,fuelText:()=>'',legHTML:()=>''};
  const dated=(date,end)=>segment({departure:{date},arrival:{date:end},baggage:0,carryOn:'0'});
  const appSource=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8');
  const uncertain=vm.runInNewContext(appSource.slice(appSource.indexOf('function tourvisorFlightUncertain('),appSource.indexOf('function canExplainFlightPrice('))+';tourvisorFlightUncertain',{window:w});
  const overnight=(date,time='08:20 +1',from='31.03.2027')=>uncertain({provider:'tourvisor'},pair([segment({number:'SU270',departure:{time:'19:20',date:from},arrival:{time,date}})],[segment()]));
  assert.equal(overnight('01.04.2027'),false);
  for(const [date,time,confirmed] of [['01.04.2027','08:20 +1',true],['2027-04-01','08:20+1',true],['31.03.2027','08:20 +1',false],['','08:20 +1',false],['01.04.2027','25:20 +1',false]]) {
    const nightPair=pair([segment({number:'SU270',departure:{time:'19:20',date:'31.03.2027'},arrival:{time,date}})],[segment()]);
    host.innerHTML=w.AnyTourFlightDisplayV1.pairRoutes(nightPair,helpers);
    assert.equal(!!host.querySelector('.flight-arrival-next sup'),confirmed);
    assert.equal(host.querySelector('strong').textContent,'19:20 → '+(confirmed?'08:20 +1':time));
  }
  assert.equal(overnight('2027-01-01','08:20+1','20261231'),false);
  for(const date of ['31.03.2027','02.04.2027','','32.03.2027'])assert.equal(overnight(date),true);
  for(const time of ['25:00 +1','08:55+2','08:00 +1?'])assert.equal(overnight('01.04.2027',time),true);
  // The checked package may change by a ruble while the flight is free.
  const decision=vm.runInNewContext(appSource.slice(appSource.indexOf('function flightDecisionText('),appSource.indexOf('function updateFlightPreview('))+';flightDecisionText',
    {window:w,data:{text,amount:Number},flightPairFor:o=>o.variants[0],canExplainFlightPrice:()=>true,money:n=>n+' ₽'});
  const fare=freeze({variants:[alternative,alternative],total:124713,tour:{price:124713},quoteListingTotal:124712});
  assert.match(decision(fare,'Цена за весь тур'),/^В поиске 124712 ₽ · Перелёт без доплаты/);
  assert.doesNotMatch(decision(fare,''),/дороже|[+]1 ₽|прежняя/);
  assert.doesNotMatch(decision({...fare,quoteListingTotal:124713},''),/В поиске/);
  assert.match(decision({...fare,total:124813},''),/В поиске 124712 ₽ · Выбранный перелёт [+]100 ₽ к туру/);
  const direct=freeze(pair([dated('31.03.2027','01.04.2027')],[dated('10.04.2027','10.04.2027')]));
  host.innerHTML=api.render({variants:[direct],tour:{price:direct.testTotal}},'0',helpers);
  api.bind(host,String,{query:'previous airline',direct:true,baggage:true,forward:'morning',panel:true,expanded:[0]});
  assert.equal(host.querySelector('.flight-filter-panel').hidden,true);
  assert.equal(host.querySelector('.flight-result-summary').hidden,true);
  assert.equal(host.querySelector('.flight-option').hidden,false);
  assert(host.querySelector('.flight-option details').open);
  assert(host.querySelector('[name="flight-pair"]').checked);
  assert.equal(host.querySelector('.flight-comparison').textContent,'Без доплатыБез багажа');
  assert.equal(host.querySelector('.flight-allowances').textContent,'Без ручной клади');
  assert.deepEqual([...host.querySelectorAll('time')].map(t=>t.dateTime),['2027-03-31','2027-04-01','2027-04-10']);
  assert.match(host.textContent,/31 мар.*1 апр/);
  const summary=api.pairSummary(direct,helpers);
  assert.doesNotMatch(summary,/Багаж: без|Ручная кладь: без/);
  assert.match(summary,/Без багажа.*Без ручной клади/);
  const dates=(a,b)=>{host.innerHTML=api.pairSummary(pair([dated(a,b)],[]),helpers);return host.querySelector('.flight-route-date').textContent;};
  assert.equal(dates('29.02.2028','2028-02-29'),'29 февр');
  assert.equal(dates('29.02.2027','29.02.2027'),'29.02.2027');
  assert.equal(dates('01.04.2027','02.04.2027'),'1 → 2 апр');
  assert.equal(dates('01.04.2027','01.04.2028'),'1 апр 2027 → 1 апр 2028');
  assert.equal(dates('<em>','<em>'),'<em>');
  const second=pair([segment({company:'Air Two'})],[segment()]);
  host.innerHTML=api.render({variants:[direct,second],tour:{price:direct.testTotal}},'0',helpers);
  api.bind(host,String,{query:'Air Two'});
  assert.equal(host.querySelectorAll('.flight-option:not([hidden])').length,1);
  assert.equal(host.querySelector('.flight-filter-panel').hidden,false);
  assert.equal(host.querySelector('.flight-result-summary').hidden,false);
  dom.window.close();
}
const output = collect(source);
{
  // Use the real adapter and UI formatters. A different active row must not
  // change whether the fee is included in this pair's own price.
  const app = fs.readFileSync(path.resolve(__dirname, '../v2/visual-search/app.js'), 'utf8');
  const adapter = fs.readFileSync(path.resolve(__dirname, '../v2/prototype-search/data.js'), 'utf8');
  const window = {Search3CanonicalProfilesV1:{create:()=>({})}};
  vm.runInNewContext(adapter, {window});
  vm.runInNewContext(source, {window});
  const data = window.AnyTourPrototypeData;
  const ui = {data,esc,money:n=>n+' ₽',unknownInfantCharge:()=>false,tourvisorFlightUncertain:()=>false};
  vm.runInNewContext(app.slice(app.indexOf('const flightPairFor='),app.indexOf('function offerFromKey('))+
    app.slice(app.indexOf('function fuelAmount('),app.indexOf('function withFlightPair(')),ui);
  const variants = [120000,138000].map((price,i)=>({
    forward:[segment()],backward:[segment()],price:{value:price,currency:'RUB'},fuelCharge:{value:3000+i,currency:'RUB'}
  }));
  const base = freeze({provider:'tourvisor',tour:{price:120000,fuelCharge:0},variants,flightChoiceId:'0',total:120000});
  const helpers = {esc,text,money:ui.money,price:data.variantPrice,amount:data.amount,legHTML:()=>'',fuelText:ui.fuelText};
  for (const id of ['0','1']) {
    const o = {...base,flightChoiceId:id,total:variants[id].price.value};
    const html = window.AnyTourFlightPickerV18.render(o,id,helpers);
    for (const fee of [3000,3001]) assert(html.includes(fee+' ₽ · включён в цену'));
    assert.match(ui.fuelDisclosureHTML(o),/уже входит/);
  }
  const checkUnknown = o=>{
    assert.equal(ui.fuelText(o),'Сбор уточняется');
    assert.doesNotMatch(ui.fuelDisclosureHTML(o),/₽|Без доплаты|включён|доплаты нет/);
    assert.equal(ui.selectedPriceStatus(o,true,true),'Топливный сбор уточняется');
  };
  const selected = (variant,patch={})=>({...base,variants:[{price:120000,...variant}],...patch});
  checkUnknown(selected({})); // A tour-level zero says nothing about a specific flight.
  checkUnknown(selected({fuelCharge:{value:333,currency:'USD'}}));
  checkUnknown(selected({price:{value:120000,currency:'EUR'},fuelCharge:0}));
  checkUnknown(selected({fuelCharge:0},{cached:true}));
  checkUnknown(selected({fuelCharge:0},{total:130000}));
  assert.equal(ui.fuelText(selected({fuelCharge:0})),'Без доплаты по сбору');
  const inherited = {tour:{price:120000,fuelCharge:20686}};
  assert.equal(ui.fuelText(selected({},inherited)),'20686 ₽ в данных тура · включение в цену уточняется');
  checkUnknown(selected({fuelCharge:null},inherited));
  checkUnknown(selected({},{tour:{price:120000,fuelCharge:{value:333,currency:'USD'}}}));
}
{
  const window = {};
  vm.runInNewContext(source, {window});
  const variant = (out, back, total, extra = {}) => pair([segment({number:out,...extra})], [segment({number:back})], total);
  const first = variant('EX 101','EX 102',120000), second = variant('EX 201','EX 202',133500.5);
  const compare = (...variants) => {
    let prices=0;
    const html = window.AnyTourFlightPickerV18.render(freeze({tour:{price:120000},variants}),null,{
      esc,text,money:n=>n+' ₽',price:(_,v)=>{prices++;return v.testTotal;},legHTML:()=>'',fuelText:()=>''
    });
    assert.equal(prices,variants.length,'grouping visible facts makes no extra price calls');
    assert.doesNotMatch(html,/<script>|<img/i);
    return Array.from(html.matchAll(/<div class="flight-comparison">(.+?)<\/div>/g), m=>m[1]);
  };
  const labels = compare(first,second);
  assert.match(labels[0],/Без доплаты.*EX 101 \/ EX 102/);
  assert.match(labels[1],/\+13500\.5 ₽ к туру.*EX 201 \/ EX 202/);
  assert.doesNotMatch(labels.join(''),/Вылет 09:10|Условия тарифа/);
  for (const [out,back] of [['EX 101','EX102'],['',''],[null,null],['<img src=x>','<script>'],['EX000','EX000']]) {
    const comparisons = compare(variant(out,back,120000),variant(out,back,130000));
    for (const label of comparisons) {
      assert.match(label,/Условия тарифа уточняются/);
      assert.doesNotMatch(label,/Без доплаты|к туру|выбранного/);
    }
  }
  assert.match(compare(first,variant('EX101','EX102',125000))[0],/Условия тарифа уточняются/);
  assert.match(compare(first,variant('EX 101','EX 102',125000),second)[0],/EX 101 \/ EX 102.*Условия тарифа уточняются/);
  for (const extra of [{departure:{time:'07:10'}},{company:'Other Air'},{baggage:15},{carryOn:'10 кг'}]) {
    assert.match(compare(first,variant('EX 201','EX 202',130000,extra))[0],/Вылет 09:10.*Багаж 20 кг/);
  }
  assert.match(compare(first,variant('EX 201','EX 202',null))[0],/Вылет 09:10/);
  // The same supplier object can be visible in a different quote. Keep the
  // decision local to the rendered inventory; no global or price-key matching.
  const owner=window.AnyTourFlightPickerUIV1;
  const ambiguous={tour:{price:120000},variants:[first,variant('EX101','EX102',125000),second]};
  const distinct={tour:{price:120000},variants:[first,second]};
  const helpers={esc,text,money:n=>n+' ₽',price:(_,v)=>v.testTotal,legHTML:()=>'',fuelText:()=>''};
  assert.equal(owner.priceDifferenceAvailable(ambiguous,first),false,'a restored unrendered list cannot explain a price difference yet');
  const mixed=owner.render(ambiguous,'0',helpers);
  assert.match(mixed,/125000 ₽/);assert.match(mixed,/133500.5 ₽/);
  assert.doesNotMatch(mixed,/\+5000 ₽|Без доплаты/);
  assert.match(mixed,/\+13500\.5 ₽ к туру/);
  owner.render(distinct,'0',helpers);
  assert.deepEqual(ambiguous.variants.map(pair=>owner.priceDifferenceAvailable(ambiguous,pair)),[false,false,true]);
  assert.deepEqual(distinct.variants.map(pair=>owner.priceDifferenceAvailable(distinct,pair)),[true,true]);
  // Egypt: the hotel package has no published times in either direction.
  // Never label the higher total for a timed flight as an identified fee.
  const blank=segment({number:'SU000',departure:{time:'00:00'},arrival:{time:'00:00'},baggage:0,carryOn:''});
  const unscheduled=freeze(pair([blank],[blank],120000));
  const unknownBase={tour:{price:120000},variants:[unscheduled,second]};
  const unconfirmed=owner.render(unknownBase,'1',helpers);
  assert.match(unconfirmed,/120000 ₽/);assert.match(unconfirmed,/133500.5 ₽/);
  assert.doesNotMatch(unconfirmed,/Без доплаты|к туру|Вылет уточняется/);
  assert.equal((unconfirmed.match(/Время вылета туда и обратно уточняется/g)||[]).length,1);
  assert.match(unconfirmed,/EX 201 \/ EX 202/,'show the pair numbers instead of repeating its departure clock');
  assert.equal(owner.priceDifferenceAvailable(unknownBase,second),false);
  assert.equal(owner.priceDifferenceAvailable(distinct,second),true);
  const overnightBase=variant('EX 104','EX 103',120000,{departure:{time:'00:00'}});
  assert.match(compare(overnightBase,second)[1],/\+13500\.5 ₽ к туру/,'real midnight is not missing');
  assert.match(compare(unscheduled,first,second)[2],/\+13500\.5 ₽ к туру/,'a known flight at base price restores the comparison');
  const incomplete=variant('EX201','EX202',130000,{arrival:{time:''}});
  const offer={tour:{price:120000},variants:[first,incomplete]};
  const html=owner.render(offer,'1',{...helpers,tourvisorFlightUncertain:(o,pair)=>o===offer&&pair===incomplete});
  assert.match(html,/130000 ₽/);assert.doesNotMatch(html,/\+10000 ₽/);
  assert.equal(owner.priceDifferenceAvailable(offer,incomplete),false);
  assert.equal(owner.priceDifferenceAvailable(offer,first),true);
  for (const field of ['baggage','carryOn']) {
    const partial=variant('EX101','EX102',130000,{[field]:null});
    for (const variants of [[first,partial,second],[partial,first,second]]) {
      const o={tour:{price:120000},variants};
      const mixed=owner.render(o,'1',helpers);
      assert.match(mixed,/130000 ₽/);
      assert.doesNotMatch(mixed,/\+10000 ₽|Без доплаты/);
      assert.match(mixed,/\+13500\.5 ₽ к туру/);
      assert.deepEqual(variants.map(v=>owner.priceDifferenceAvailable(o,v)),[false,false,true]);
    }
    const explicit=variant('EX101','EX102',130000,{[field]:field==='baggage'?30:'10 кг'});
    assert.match(compare(first,explicit)[1],/\+10000 ₽ к туру/,'known different allowances can explain the choice');
  }


}
{
  const app = fs.readFileSync(path.resolve(__dirname, '../v2/visual-search/app.js'), 'utf8');
  const detailsSource=app.slice(app.indexOf('function finalFlightDetailsHTML('),app.indexOf('\n}',app.indexOf('function finalFlightDetailsHTML('))+2);
  const describe=new Function('savedFlightLegs','savedFlightSummaryHTML','contactFlightAllowance','messengerContactOnly','innerWidth','esc',detailsSource+';return finalFlightDetailsHTML;')(
    o=>o.map(times=>({times})),()=>'',()=>'',()=>false,390,x=>x);
  assert.equal((describe(['Время уточняется','Время уточняется']).match(/уточняется/g)||[]).length,1);
  assert.match(describe(['— → —','08:00 → 11:45']),/Туда · время уточняется.*Обратно 08:00 → 11:45/);
  assert.match(describe(['00:00 → 05:30','Расписание уточняется']),/Туда 00:00 → 05:30.*Обратно · время уточняется/);
  const start = app.indexOf('function contactFlightAllowance('), end = app.indexOf('function finalFlightDetailsHTML(', start);
  assert.ok(start >= 0 && end > start);
  const window = {};
  vm.runInNewContext(source, {window});
  const summary = vm.runInNewContext('(' + app.slice(start, end).trim() + ')', {window});
  const pairs = Object.fromEntries(cases);
  assert.equal(summary(pairs['same-carrier'], 'baggage', 'Багаж'), 'Багаж 20 кг');
  assert.equal(summary(pairs['same-carrier'], 'carryOn', 'Ручная кладь'), 'Ручная кладь 5 кг');
  assert.equal(summary(pairs['different-bags'], 'baggage', 'Багаж'), 'Багаж туда — 20 кг, обратно — 15 кг');
  assert.equal(summary(pairs['placeholder'], 'baggage', 'Багаж'), 'Багаж туда — уточняется, обратно — 20 кг');
  assert.equal(summary(pairs['mixed-allowances'], 'carryOn', 'Ручная кладь'), 'Ручная кладь различается по участкам');
  assert.equal(summary(pairs['unknown-facts'], 'baggage', 'Багаж'), 'Багаж уточняется');
  const noBags = pair([segment({baggage: 0, carryOn: '0'})], [segment({baggage: 0, carryOn: '0'})]);
  assert.equal(summary(noBags, 'baggage', 'Багаж'), 'Без багажа');
  assert.equal(summary(noBags, 'carryOn', 'Ручная кладь'), 'Без ручной клади');
}
if (process.argv[2]) {
  assert.equal(process.argv[2], '--compare', 'expected --compare /path/to/exact-baseline.js');
  assert.ok(process.argv[3], 'baseline path required');
  const baseline = collect(fs.readFileSync(process.argv[3], 'utf8'), true);
  assert.deepEqual(output, baseline, 'rendered bytes or normalized price/fuel invocation facts changed');
  console.log(`PASS: all ${output.length} normalized rendering records match the baseline.`);
}
console.log(`PASS: ${cases.length} pair cases / ${output.length} rendering records; picker/summary route parity, indices, escaping, price/fuel invocation facts; provider HTTP=0, real leads=0.`);
console.log('SHA256:', crypto.createHash('sha256').update(JSON.stringify(output)).digest('hex'));
