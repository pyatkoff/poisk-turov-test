'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { gzipSync } = require('node:zlib');
const { compile } = require('../scripts/build/search3-js/visual-entry.cjs');
const { exactAssets, startServer } = require('./search3-next-compact-calendar.cjs');

const screens = [
  { width: 430, height: 932, dpr: 3, touch: true },
  { width: 1280, height: 720, dpr: 1, touch: false }
];
const changes = [
  [
    " $$('.room-offer-choice').forEach(row=>{",
    " // A supplied comparison describes the newly rendered room prices.\n const freshUnselected=!!comparison&&!selected&&!hotelDetailsView?.entryKey;\n if(!freshUnselected)$$('.room-offer-choice').forEach(row=>{"
  ],
  [
    " const cards=$('.hotel-room-cards');\n if(cards)comparison=hotelDetailsOwner().syncRoomPriceComparison(cards,offers,comparison);",
    " const cards=freshUnselected?null:$('.hotel-room-cards');\n if(cards)comparison=hotelDetailsOwner().syncRoomPriceComparison(cards,offers,comparison);"
  ]
];
const moduleFile = 'visual-search/hotel-details-v1.js';
const baselineModuleSha = '2dd3accbec2a7e6cf05288a855b28a6d0f373e3000fd2640c82ef37a0e11d6d4';
const candidateModuleSha = 'd0554ac2fa262e29f4d522bee40646561c6718ba7c841dee88c5ac483cb133da';
const moduleEdits = [
  [' if(deferred.length){\n  const cards=roomCards',
   ' if(deferred.length){\n  const canReuseRoomPrices=()=>!preferredOfferKey&&!context.hotelOfferDraft&&!context.selectedOffer;\n  const initialRoomPrices=canReuseRoomPrices();\n  const cards=roomCards'],
  ['    syncHotelOfferSelection(id,allOffers,{meal,preserveFlights:true});',
   '    if(!initialRoomPrices||!canReuseRoomPrices())syncHotelOfferSelection(id,allOffers,{meal,preserveFlights:true});']
];
const hotelSelector = '#hotel-900001';
const entrySelector = hotelSelector + ' h3 [data-action="hotel-details"]';
const rowSelector = '.room-offer-choice';
const future = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const query = new URLSearchParams({
  scenario: 'family', searched: '1', origin: 'Москва', country: '4',
  from: future(14), to: future(20), minNights: '7', maxNights: '7',
  adults: '3', ages: '0,12', stars: '4|5', meals: 'Всё включено', max: '240000'
});
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const settle = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
const amount = async loc => Number((await loc.textContent()).replace(/\D/g, ''));

function fixture(searchPath) {
  if (location.pathname !== searchPath) return;
  let adapter;
  Object.defineProperty(window, 'AnyTourPrototypeData', {
    configurable: true,
    get: () => adapter,
    set(data) {
      const descriptors = Object.getOwnPropertyDescriptors(data);
      const search = descriptors.search?.value;
      if (typeof search !== 'function') {
        adapter = data;
        return;
      }
      descriptors.search = { ...descriptors.search, value(query, emit, ...args) {
        return Reflect.apply(search, this, [query, event => {
          if (event?.type !== 'results') return emit(event);
          const hotel = event.hotels.find(row => row.id === 900001);
          if (!hotel?.offers?.[0]) throw Error('Missing seed for 250 hotel variants');
          const seed = hotel.offers[0];
          const offers = Array.from({ length: 250 }, (_, index) => ({
            ...seed, key: 'room-probe-' + index, room: 'Учебный номер ' + (1 + Math.floor(index / 10)),
            total: seed.total + index * 100
          }));
          return emit({ ...event, hotels: event.hotels.map(row => row === hotel ? { ...row, offers } : row) });
        }, ...args]);
      } };
      adapter = Object.freeze(Object.create(Object.getPrototypeOf(data), descriptors));
    }
  });
}

function observe({ entry, row }) {
  const modal = document.querySelector('#modal');
  const body = document.querySelector('#modal-body');
  const timing = window.freshRoomTiming = {};
  const observer = new MutationObserver(() => {
    if (!modal.open) return;
    if (body.querySelectorAll(row).length !== 50) return;
    timing.dom = performance.now() - timing.click;
    observer.disconnect();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      timing.frame = performance.now() - timing.click;
      timing.focus = document.activeElement.id;
      timing.rows = body.querySelectorAll(row).length;
    }));
  });
  function start(event) {
    if (!event.isTrusted || !event.target.closest(entry)) return;
    timing.click = performance.now();
    observer.observe(body, { childList: true, subtree: true });
    document.removeEventListener('click', start, true);
  }
  document.addEventListener('click', start, true);
}

function observeDisclosure(rowSelector) {
  const more = document.querySelector('details.hotel-room-card .hotel-room-more');
  const target = more.querySelector('summary');
  const result = window.denseRevealTiming = {};
  const observer = new MutationObserver(() => {
    if (more.querySelectorAll(rowSelector).length !== 8) return;
    result.dom = performance.now() - result.click;
    observer.disconnect();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      result.frame = performance.now() - result.click;
      result.visible = more.open && [...more.querySelectorAll(rowSelector)].every(row => row.getBoundingClientRect().height > 0);
    }));
  });
  function start(event) {
    if (!event.isTrusted || !target.contains(event.target)) return;
    result.click = performance.now();
    observer.observe(more, { childList: true, subtree: true });
    document.removeEventListener('click', start, true);
  }
  document.addEventListener('click', start, true);
}

async function measure(browser, instance, searchPath, screen, cpu, exercise, ownerSha) {
  const context = await browser.newContext({
    viewport: { width: screen.width, height: screen.height }, deviceScaleFactor: screen.dpr,
    hasTouch: screen.touch, isMobile: screen.touch, serviceWorkers: 'block', reducedMotion: 'reduce',
    proxy: { server: instance.origin, bypass: '127.0.0.1' }
  });
  const page = await context.newPage(), requests = [], rejected = [], errors = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== instance.origin || request.method() !== 'GET') rejected.push([request.method(), url.pathname]);
    if (url.pathname.endsWith('/visual-search/hotel-details-v1.js')) requests.push(url.searchParams.get('v'));
  });
  page.on('pageerror', error => errors.push(error.message));
  const action = loc => screen.touch ? loc.tap() : loc.click();
  try {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    await page.addInitScript(fixture, searchPath);
    assert.equal((await page.goto(instance.origin + searchPath + '?' + query, { waitUntil: 'domcontentloaded' })).status(), 200);
    const entry = page.locator(entrySelector), modal = page.locator('#modal');
    const room = page.locator('details.hotel-room-card').first();
    const rows = page.locator(rowSelector), minimum = page.locator('#hotel-detail-min');
    await entry.waitFor();
    assert.deepEqual(await page.evaluate(() => [innerWidth,innerHeight,devicePixelRatio,navigator.maxTouchPoints>0]),
      [screen.width,screen.height,screen.dpr,screen.touch]);
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(requests, []);
    async function open() {
      await entry.scrollIntoViewIfNeeded();
      await settle(page);
      await page.evaluate(observe, { entry: entrySelector, row: rowSelector });
      await action(entry);
      await page.waitForFunction(() => Number.isFinite(window.freshRoomTiming?.frame));
      const stats = await page.evaluate(() => {
        const { dom, frame, focus, rows } = window.freshRoomTiming;
        return { dom, frame, focus, rows };
      });
      assert(stats.frame >= stats.dom && stats.dom > 0);
      assert.equal(stats.focus, 'modal-title');
      assert.equal(stats.rows, 50);
      assert.equal(await page.locator('details.hotel-room-card').count(), 25);
      assert.match(await page.locator('#hotel-room-count').textContent(), /25.*250/);
      assert.equal(await amount(minimum), 186400);
      assert.deepEqual(requests, [ownerSha.slice(0, 12)]);
      return stats;
    }
    const cold = await open();
    await action(modal.locator('[data-action="close-modal"]').first());
    await page.waitForFunction(() => !document.querySelector('#modal').open);
    const warm = await open();
    if (!(await room.evaluate(node => node.open))) await action(room.locator(':scope > summary'));
    const more = room.locator('.hotel-room-more > summary');
    await more.scrollIntoViewIfNeeded();
    await settle(page);
    await page.evaluate(observeDisclosure, rowSelector);
    await action(more);
    await page.waitForFunction(() => Number.isFinite(window.denseRevealTiming?.frame));
    const reveal = await page.evaluate(() => {
      const { dom, frame, visible } = window.denseRevealTiming;
      return { dom, frame, visible };
    });
    assert(reveal.visible && reveal.frame >= reveal.dom && reveal.dom > 0);
    assert.equal(await rows.count(), 58);
    const added = room.locator('.hotel-room-more ' + rowSelector);
    assert.equal(await added.count(), 8);
    assert.equal(await amount(minimum), 186400);
    let disclosure;
    if (exercise) {
      const offer = room.locator('.hotel-room-more [data-action="select-hotel-offer"][data-key="room-probe-2"]');
      await action(offer);
      await page.locator('.application-review-card').waitFor();
      const quote = await amount(page.locator('#modal-footer .footer-total>strong'));
      assert.equal(quote, 186600);
      await action(page.locator('#messenger-entry [data-action="modal-back"]'));
      await page.waitForFunction(() => !!document.querySelector('#hotel-room-count')
        && !!document.querySelector('[data-action="select-hotel-offer"][data-key="room-probe-2"]'));
      disclosure = { visibleRows: 58, quote, returned: true };
    }
    assert.deepEqual(rejected, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(instance.rejected, []);
    return { cold, warm, reveal, disclosure };
  } finally { await context.close(); }
}

module.exports = async function compareDenseRoomDisclosure(browser, nextHome, output, installed) {
  const assets = exactAssets(nextHome), root = path.resolve(__dirname, '..');
  assert.equal(assets.appSha, installed.compiledApp);
  assert.equal(assets.sheetSha, installed.css);
  assert.deepEqual(execFileSync('git', ['diff','--name-only', installed.release, 'HEAD'], { cwd: root, encoding: 'utf8' }).trim().split('\n').sort(),
    ['tests/search3-entry-owner-browser.cjs', 'tests/search3-next-hotel-dense-reveal-ab.cjs']);
  const source = execFileSync('git', ['show', installed.source + ':v2/visual-search/app.js'], { cwd: root, encoding: 'utf8' });
  assert.equal(sha(source), installed.rawApp);
  assert.equal(sha(await compile(source, { privateFunctions: true })), installed.compiledApp);
  const first = source.indexOf('function syncHotelOfferSelection(');
  const last = source.indexOf('\nfunction ', first + 10);
  assert(first >= 0 && last > first);
  let owner = source.slice(first, last);
  for (const [before, after] of changes) {
    assert.equal(owner.split(before).length, 2, before);
    owner = owner.replace(before, () => after);
  }
  const raw = source.slice(0, first) + owner + source.slice(last);
  const built = await compile(raw, { privateFunctions: true });
  const appSha = sha(built);
  assert.equal(appSha, installed.candidate);
  const installedModule = fs.readFileSync(path.join(nextHome.payload, moduleFile));
  const originalModule = execFileSync('git', ['show', installed.source + ':v2/' + moduleFile], { cwd: root, encoding: 'utf8' });
  assert.equal(sha(originalModule), '9d638bb40b2cf0a16d7f334d7ecb45ab80783fdb0f1c7e91e9857c6e01bea0ca');
  assert.equal(sha(installedModule), baselineModuleSha);
  assert.equal(sha(await compile(originalModule)), baselineModuleSha);
  let updatedModule = originalModule;
  for (const [before, after] of moduleEdits) {
    assert.equal(updatedModule.split(before).length, 2, before);
    updatedModule = updatedModule.replace(before, () => after);
  }
  assert.equal(sha(updatedModule), 'e64a691bc47a2daf62d77dd4dfb1ec2b32f633293a626db7299e7a7e356abdc7');
  const builtModule = await compile(updatedModule);
  assert.equal(sha(builtModule), candidateModuleSha);
  const appUrl = assets.appUrl.replace(assets.appSha.slice(0, 12), appSha.slice(0, 12));
  const previousModuleVersion = 'hotel-details-v1.js?v=' + baselineModuleSha.slice(0,12);
  const nextModuleVersion = 'hotel-details-v1.js?v=' + candidateModuleSha.slice(0,12);
  assert.equal(assets.search.split(previousModuleVersion).length, 2);
  const redirect = html => html.replace(assets.appUrl, appUrl).replace(previousModuleVersion, nextModuleVersion);
  const changed = { ...assets, code: built, appSha, appUrl, home: redirect(assets.home), search: redirect(assets.search) };
  const routes = { home: nextHome.prefix + '/', search: nextHome.prefix + '/poisk-turov/' };
  const tempRoot = fs.realpathSync(os.tmpdir());
  const candidatePayload = fs.mkdtempSync(path.join(tempRoot,'search3-dense-reveal-'));
  assert.equal(path.dirname(fs.realpathSync(candidatePayload)), tempRoot);
  try {
    fs.cpSync(nextHome.payload, candidatePayload, { recursive: true });
    fs.writeFileSync(path.join(candidatePayload, moduleFile), builtModule);
    const before = await startServer(nextHome, assets, routes);
    try {
    const after = await startServer({ ...nextHome, payload: candidatePayload }, changed, routes);
    try {
      const groups = [];
      for (const screen of screens) for (const cpu of [1, 4]) {
        const A = exercise => measure(browser, before, routes.search, screen, cpu, exercise, baselineModuleSha);
        const B = exercise => measure(browser, after, routes.search, screen, cpu, exercise, candidateModuleSha);
        const exerciseA = await A(true), exerciseB = await B(true);
        assert.deepEqual(exerciseA.disclosure, exerciseB.disclosure);
        const pairs = [];
        for (let index = 0; index < 8; index++) {
          if (index % 2 === 0) pairs.push({ first: 'before', before: await A(false), after: await B(false) });
          else {
            const candidate = await B(false);
            pairs.push({ first: 'after', before: await A(false), after: candidate });
          }
        }
        groups.push({ screen, cpu, offers: 250, groups: 25, disclosure: exerciseA.disclosure, pairs });
        console.log('HOTEL_DENSE_ROOM_REVEAL_AB ' + JSON.stringify({ width: screen.width, cpu, pairs: pairs.length }));
      }
      fs.writeFileSync(path.join(output, 'canonical-next-hotel-dense-reveal-ab.json'), JSON.stringify({
        runner: process.env.SEARCH3_SOURCE_SHA, installed, appSha, candidateRaw: sha(raw),
        browser: browser.version(), gzip: [gzipSync(assets.code).length, gzipSync(built).length],
        module: {before:baselineModuleSha, after:candidateModuleSha, gzip:[gzipSync(installedModule).length,gzipSync(builtModule).length]}, groups
      }, null, 2) + '\n');
    } finally { await after.close(); }
    } finally { await before.close(); }
  } finally {
    if (path.dirname(fs.realpathSync(candidatePayload)) === tempRoot) fs.rmSync(candidatePayload, { recursive:true, force:true });
  }
};
