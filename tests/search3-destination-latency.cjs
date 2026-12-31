'use strict';
// Deterministic clock and deliberately uncooperative transport for stale responses.
const assert = require('node:assert/strict');
const source = require('node:fs').readFileSync(require.resolve('../v2/visual-search/app.js'), 'utf8');
const line = name => source.split('\n').find(row => row.startsWith('function ' + name + '('));
const timers = new Map(), calls = [], input = {id:'destination-query'};
const hotels = new Map(), saved = [];
const context = {
  rememberUIRoute: () => saved.push(input.value),
  $: () => input, destinationHotels: hotels, AbortController,
  setTimeout(fn, delay) { timers.set(fn, delay); return fn; },
  clearTimeout(fn) { timers.delete(fn); },
  data: {lookupHotels(query, country, signal, onContent) {
    return new Promise(resolve => calls.push({query, signal, onContent, resolve}));
  }}
};
require('node:vm').runInNewContext(`
  let destinationTimer, destinationRequest, destinationLookup={}, destinationCountryList=false,
      destinationResolvedQuery, destinationHotelLimit;
  const destinationChoice={country:'4'}, catalogLoadGeneration=1, countryNames={4:'Турция'},
    modalType='destination', modalHistory=[], homeFormOnly=true, destinationHotelPageSize=8,
    renderDestination=()=>{}, homeDestinationWaitingForCatalogue=()=>false, normalizeSearch=q=>q.toLowerCase();
  ${line('cancelDestinationLookup')}
  ${source.slice(source.indexOf('function lookupDestination('), source.indexOf('function appliedDestination()'))}
  ${line('handleBudgetMealDestinationInput')}
`, context);
function type(value, inputType='insertText') {
  input.value=value;
  context.handleBudgetMealDestinationInput({target:input, inputType});
}
function tick(delay) {
  const pending = [...timers].filter(([,ms])=>ms<15000);
  assert.deepEqual(pending.map(([,ms])=>ms), [delay]);
  const fn=pending[0][0];
  timers.delete(fn);
  return fn();
}
(async()=>{
  type('R');
  assert.equal(timers.size,0);
  for (const q of ['Ri','Rix','Rixo','Rixos']) type(q);
  const old=tick(100);
  assert.deepEqual(calls.map(c=>c.query),['Rixos']);
  type('Belek','insertFromPaste');
  assert.ok(calls[0].signal.aborted);
  const latest=tick(0);
  calls[1].resolve([{id:2}]);
  await latest;
  calls[0].onContent([{id:1}]);
  calls[0].resolve([{id:1}]);
  await old;
  assert.deepEqual([...hotels.keys()],[2]);
  type('Belek ');
  type(' Belek ');
  type('Belek');
  assert.deepEqual(saved,['Belek ',' Belek ','Belek']);
  assert.equal(calls.length,2);
  assert(!calls[1].signal.aborted);
  assert.deepEqual([...hotels.keys()],[2]);
  assert.equal(timers.size,0);
  console.log('PASS destination burst, paste, cancellation and stale responses');
})().catch(error=>{console.error(error);process.exitCode=1;});
