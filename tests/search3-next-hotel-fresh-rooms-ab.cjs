'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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

async function measure(browser, instance, searchPath, screen, cpu, exercise) {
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
      assert.deepEqual(requests, ['2dd3accbec2a']);
      return stats;
    }
    const cold = await open();
    await action(modal.locator('[data-action="close-modal"]').first());
    await page.waitForFunction(() => !document.querySelector('#modal').open);
    const warm = await open();
    let disclosure;
    if (exercise) {
      if (!(await room.evaluate(node => node.open))) await action(room.locator(':scope > summary'));
      await action(room.locator('.hotel-room-more > summary'));
      await page.waitForFunction(() => document.querySelectorAll('.room-offer-choice').length === 58);
      const added = room.locator('.hotel-room-more ' + rowSelector);
      assert.equal(await added.count(), 8);
      const first = room.locator('[data-action="select-hotel-offer"][data-key="room-probe-0"]');
      await action(first);
      await page.locator('.application-review-card').waitFor();
      const quote = await amount(page.locator('#modal-footer .footer-total>strong'));
      assert.equal(quote, 186400);
      await action(page.locator('#messenger-entry [data-action="modal-back"]'));
      await page.waitForFunction(() => !!document.querySelector('#hotel-room-count')
        && !!document.querySelector('[data-action="select-hotel-offer"][data-key="room-probe-0"]'));
      assert.equal(await amount(minimum), 186400);
      disclosure = { visibleRows: 58, quote, returned: true };
    }
    assert.deepEqual(rejected, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(instance.rejected, []);
    return { cold, warm, disclosure };
  } finally { await context.close(); }
}

module.exports = async function compareFreshRooms(browser, nextHome, output, installed) {
  const assets = exactAssets(nextHome), root = path.resolve(__dirname, '..');
  assert.equal(assets.appSha, installed.compiledApp);
  assert.equal(assets.sheetSha, installed.css);
  assert.deepEqual(execFileSync('git', ['diff','--name-only', installed.release, 'HEAD'], { cwd: root, encoding: 'utf8' }).trim().split('\n').sort(),
    ['tests/search3-entry-owner-browser.cjs', 'tests/search3-next-hotel-fresh-rooms-ab.cjs']);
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
  const appUrl = assets.appUrl.replace(assets.appSha.slice(0, 12), appSha.slice(0, 12));
  const redirect = html => html.replace(assets.appUrl, appUrl);
  const changed = { ...assets, code: built, appSha, appUrl, home: redirect(assets.home), search: redirect(assets.search) };
  const routes = { home: nextHome.prefix + '/', search: nextHome.prefix + '/poisk-turov/' };
  const before = await startServer(nextHome, assets, routes);
  try {
    const after = await startServer(nextHome, changed, routes);
    try {
      const groups = [];
      for (const screen of screens) for (const cpu of [1, 4]) {
        const A = exercise => measure(browser, before, routes.search, screen, cpu, exercise);
        const B = exercise => measure(browser, after, routes.search, screen, cpu, exercise);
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
        console.log('HOTEL_FRESH_ROOM_AB ' + JSON.stringify({ width: screen.width, cpu, pairs: pairs.length }));
      }
      fs.writeFileSync(path.join(output, 'canonical-next-hotel-fresh-rooms-ab.json'), JSON.stringify({
        runner: process.env.SEARCH3_SOURCE_SHA, installed, appSha, candidateRaw: sha(raw),
        browser: browser.version(), gzip: [gzipSync(assets.code).length, gzipSync(built).length], groups
      }, null, 2) + '\n');
    } finally { await after.close(); }
  } finally { await before.close(); }
};