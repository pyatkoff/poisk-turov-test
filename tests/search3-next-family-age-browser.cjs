'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {exactAssets, startServer} = require('./search3-next-compact-calendar.cjs');

const property = {id: 4496, name: 'TUI MAGIC LIFE BODRUM ADULT ONLY16+'};
const restrictedOfferKey = 'demo-flight-24-adults-only-fixture';
const historyKey = 'anytour.prototype.v18.ui.v1';
const profiles = [
  {width: 430, height: 932, dpr: 3, touch: true},
  {width: 1280, height: 720, dpr: 1, touch: false}
];

function withAgeRestrictedHotel({searchPath, property, pinnedOnly = false}) {
  if (location.pathname !== searchPath) return;
  let adapter;
  Object.defineProperty(window, 'AnyTourPrototypeData', {
    configurable: true,
    get: () => adapter,
    set(data) {
      const descriptors = Object.getOwnPropertyDescriptors(data);
      const original = descriptors.search.value;
      if (pinnedOnly) {
        window.__pinnedAgeSearches = [];
        const restore = descriptors.restoreHotel.value;
        descriptors.restoreHotel.value = async function(id, ...rest) {
          if (Number(id) !== property.id) return Reflect.apply(restore, this, [id, ...rest]);
          const sample = await Reflect.apply(restore, this, [900001, ...rest]);
          return {...sample, ...property, legacyIds: [property.id]};
        };
      }
      descriptors.search.value = async function(search, emit, ...rest) {
        const ids = rest[1]?.hotelIds || rest[0] || [];
        if (pinnedOnly) window.__pinnedAgeSearches.push(Array.from(ids));
        return Reflect.apply(original, this, [search, event => {
          if (event.type !== 'results' || (pinnedOnly && !ids.includes(property.id))) return emit(event);
          const familyHotel = event.hotels[0];
          if (!familyHotel?.offers?.length) throw Error('Missing ordinary family fixture');
          const restrictedHotel = structuredClone(familyHotel);
          Object.assign(restrictedHotel, property);
          restrictedHotel.offers = restrictedHotel.offers.map(offer => ({
            ...offer, hotelId: property.id, key: offer.key + '-adults-only-fixture'
          }));
          return emit({...event, hotels: pinnedOnly ? [restrictedHotel] : [...event.hotels, restrictedHotel]});
        }, ...rest]);
      };
      adapter = Object.freeze(Object.create(Object.getPrototypeOf(data), descriptors));
    }
  });
}

async function sample(browser, server, paths, profile, age, output) {
  const origin = server.origin;
  const context = await browser.newContext({
    viewport: {width: profile.width, height: profile.height},
    deviceScaleFactor: profile.dpr, hasTouch: profile.touch, isMobile: profile.touch,
    reducedMotion: 'reduce', serviceWorkers: 'block', proxy: {server: origin, bypass: '127.0.0.1'}
  });
  try {
    const page = await context.newPage(), unexpected = [], errors = [];
    await context.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin && request.method() === 'GET') return route.continue();
      unexpected.push([request.method(), url.origin, url.pathname]);
      return route.abort();
    });
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(withAgeRestrictedHotel, {searchPath: paths.search, property});

    const query = new URLSearchParams({
      scenario: 'family', origin: 'Москва', country: '4', from: '2026-12-09', to: '2026-12-09',
      minNights: '7', maxNights: '7', adults: '2', ages: String(age), meals: 'Всё включено', max: '240000'
    });
    assert.equal((await page.goto(origin + paths.home + '?' + query, {waitUntil: 'domcontentloaded'})).status(), 200);
    const activate = locator => profile.touch ? locator.tap() : locator.click();
    const find = page.locator('#search-form .search-submit:not(:disabled)');
    await Promise.all([page.waitForURL(url => url.pathname === paths.search), activate(find)]);
    const applied = new URL(page.url()).searchParams;
    assert.equal(applied.get('ages'), String(age));
    assert.equal(applied.get('max'), '240000');
    const cards = page.locator('#cards');
    const family = cards.locator('#hotel-900001'), restricted = cards.locator('#hotel-' + property.id);
    await family.waitFor({state: 'visible'});
    await page.waitForFunction(() => document.querySelector('#search-status')?.hidden === true);
    await page.evaluate(() => document.fonts.ready);

    const eligible = age >= 16;
    const restrictedVisible = await restricted.isVisible();
    assert.equal(restrictedVisible, eligible);
    assert.equal(await cards.locator('.hotel-card').count(), eligible ? 2 : 1);
    if (eligible) assert.equal(await restricted.locator('.hotel-card-name').textContent(), property.name);
    const screenshot = 'canonical-next-family-age-' + profile.width + '-' + age + '.png';
    const shot = await page.screenshot({path: path.join(output, screenshot), fullPage: true, animations: 'disabled'});
    const familyPrice = await family.locator('.starting-price strong').innerText();
    let returned = false;
    let rejectedSavedOffer = false;
    if (age === 8) {
      await activate(family.locator('[data-card-entry][data-action="offer"]'));
      await page.locator('#modal[open] #modal-title').waitFor({state: 'visible'});
      await page.goBack({waitUntil: 'commit'});
      await page.locator('#modal').waitFor({state:'hidden'});
      await page.goForward({waitUntil: 'commit'});
      await page.locator('#modal[open] #modal-title').waitFor({state: 'visible'});
      assert.match(await page.locator('#modal[open]').textContent(), /Azure Bay Resort/);
      await activate(page.getByRole('button', {name: 'Закрыть окно', exact: true}));
      await page.locator('#modal').waitFor({state:'hidden'});
      await page.waitForFunction(key => !history.state?.[key], historyKey);
      assert.equal(await family.locator('.starting-price strong').innerText(), familyPrice);
      assert.equal(new URL(page.url()).searchParams.get('ages'), String(age));
      assert.equal(new URL(page.url()).searchParams.get('max'), '240000');
      returned = true;

      // Recreate an old history entry for the now hidden offer and let the
      // real history handler resolve it using the current inventory.
      await page.evaluate(({historyKey, restrictedOfferKey}) => {
        window.__familyAgeHistoryEvents = [];
        addEventListener('popstate', event => window.__familyAgeHistoryEvents.push(event.state?.[historyKey]?.key || ''));
        history.pushState({...history.state, [historyKey]: {type:'offer', key:restrictedOfferKey}}, '', location.href);
        history.back();
      }, {historyKey, restrictedOfferKey});
      await page.waitForFunction(() => window.__familyAgeHistoryEvents.length === 1);
      await page.goForward({waitUntil: 'commit'});
      await page.waitForFunction(({historyKey, restrictedOfferKey}) =>
        window.__familyAgeHistoryEvents.includes(restrictedOfferKey)
        && !history.state?.[historyKey] && !document.querySelector('#modal').open,
      {historyKey, restrictedOfferKey});
      rejectedSavedOffer = true;
    }
    if (age === 16) {
      await activate(restricted.locator('[data-card-entry][data-action="offer"]'));
      await page.locator('#modal[open] #modal-title').waitFor({state:'visible'});
      assert.match(await page.locator('#modal[open]').textContent(), /TUI MAGIC LIFE BODRUM/);
    }
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    return {profile, age, restrictedVisible, familyPrice, returned, rejectedSavedOffer,
      screenshot, sha256: createHash('sha256').update(shot).digest('hex')};
  } finally {
    await context.close();
  }
}

module.exports = async function verifyFamilyAge(browser, nextHome, output) {
  const assets = exactAssets(nextHome);
  const paths = {home: nextHome.prefix + '/', search: nextHome.prefix + '/poisk-turov/'};
  const server = await startServer(nextHome, assets, paths);
  try {
    const samples = [];
    for (const profile of profiles) {
      for (const age of [8, 15, 16, 17]) samples.push(await sample(browser, server, paths, profile, age, output));
    }
    assert.deepEqual(server.rejected, []);
    fs.writeFileSync(path.join(output, 'canonical-next-family-age.json'), JSON.stringify({
      runnerCommit: process.env.SEARCH3_SOURCE_SHA, appSha: assets.appSha, sheetSha: assets.sheetSha,
      browser: browser.version(), fixture: 'ordinary family offer and an age-restricted test copy', samples
    }, null, 2) + '\n');
  } finally {
    await server.close();
  }
};

async function capturePinnedEmpty(browser, server, searchPath, profile, output) {
  const origin = server.origin;
  const context = await browser.newContext({
    viewport: {width: profile.width, height: profile.height},
    deviceScaleFactor: profile.dpr, hasTouch: profile.touch, isMobile: profile.touch,
    reducedMotion: 'reduce', serviceWorkers: 'block', proxy: {server: origin, bypass: '127.0.0.1'}
  });
  try {
    const page = await context.newPage(), unexpected = [], errors = [];
    await context.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin && request.method() === 'GET') return route.continue();
      unexpected.push([request.method(), url.pathname]);
      return route.abort();
    });
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(withAgeRestrictedHotel, {searchPath, property, pinnedOnly: true});

    const day = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
    const query = new URLSearchParams({
      scenario: 'family', searched: '1', origin: 'Москва', country: '4', from: day, to: day,
      minNights: '7', maxNights: '7', adults: '2', ages: '8', hotels: String(property.id),
      meals: 'Всё включено', max: '240000'
    });
    const address = origin + searchPath + '?' + query;
    assert.equal((await page.goto(address, {waitUntil: 'domcontentloaded'})).status(), 200);
    const empty = page.locator('#cards .recovery-empty');
    await empty.getByRole('heading', {name: 'Этот отель принимает гостей с 16 лет'}).waitFor();
    const selected = page.locator('#active-filters [data-key="hotelIds"][data-value="4496"] .active-filter-label');
    await selected.waitFor({state: 'visible'});
    assert.equal(await selected.textContent(), property.name);
    const summary = page.locator(profile.touch ? '#compact-search' : '#applied-search');
    const guests = await summary.innerText();
    assert.match(guests, /8 лет/);
    assert.equal(await page.locator('#cards .hotel-card').count(), 0);

    const prompt = await empty.innerText();
    assert.match(prompt, /с\u00a016\u00a0лет/);
    assert.match(prompt, /Даты, питание и бюджет сохранятся/);
    assert.doesNotMatch(prompt, /Выбрать другие даты/);
    const primary = empty.getByRole('button', {name: 'Выбрать другой отель'});
    const secondary = empty.getByRole('button', {name: 'Изменить поиск'});
    if (profile.touch) {
      const alignment = await secondary.evaluate(button => {
        const text = document.createRange();
        text.selectNodeContents(button);
        const box = button.getBoundingClientRect(), label = text.getBoundingClientRect();
        return Math.abs((box.left + box.right - label.left - label.right) / 2);
      });
      assert(alignment < 2, 'secondary recovery label is centered on the phone');
    }
    const activate = target => profile.touch ? target.tap() : target.click();
    const searches = () => page.evaluate(() => window.__pinnedAgeSearches);
    const conditionKeys = ['origin', 'country', 'from', 'to', 'minNights', 'maxNights', 'adults', 'ages', 'hotel', 'meals', 'max'];
    const conditions = () => {
      const params = new URL(page.url()).searchParams;
      return Object.fromEntries(conditionKeys.map(key => [key, params.get(key)]));
    };
    const before = conditions();
    assert.equal(before.ages, '8');
    assert.equal(before.hotel, '4496');
    assert.equal(before.max, '240000');
    await page.evaluate(() => document.fonts.ready);
    const screenshot = 'canonical-next-pinned-age-empty-' + profile.width + '.png';
    const shot = await page.screenshot({path: path.join(output, screenshot), animations: 'disabled'});
    assert.deepEqual(await searches(), [[4496]]);
    await activate(secondary);
    const form = page.locator('#search-form');
    await form.waitFor({state: 'visible'});
    assert.match(await form.locator('#country').innerText(), /ADULT ONLY16\+/);
    await activate(form.locator('#search-return'));
    assert.deepEqual(conditions(), before);

    const picker = page.locator('#modal[open].destination-dialog');
    const close = picker.getByRole('button', {name: 'Закрыть окно'});
    await activate(primary);
    await picker.getByRole('heading', {name: 'Куда поедем?'}).waitFor({state: 'visible'});
    assert.equal(await picker.locator('#destination-selection [data-id="4496"]').count(), 0);
    await activate(close);
    await picker.waitFor({state: 'hidden'});
    assert.match(await form.locator('#country').innerText(), /ADULT ONLY16\+/);
    await activate(form.locator('#search-return'));
    await primary.waitFor({state: 'visible'});
    assert.deepEqual(conditions(), before);
    assert.deepEqual(await searches(), [[4496]]);

    await activate(primary);
    await picker.locator('#destination-query').fill('Azure Bay');
    const replacement = picker.locator('#destination-hotel-900001');
    await replacement.waitFor({state: 'visible'});
    await activate(replacement);
    assert.equal(await replacement.getAttribute('aria-pressed'), 'true');
    const pickerScreenshot = 'canonical-next-pinned-age-picker-' + profile.width + '.png';
    await page.screenshot({path: path.join(output, pickerScreenshot), animations: 'disabled'});
    await activate(picker.locator('[data-action="apply-destination"]'));
    await picker.waitFor({state: 'hidden'});
    assert.match(await form.locator('#country').innerText(), /Azure Bay/);
    assert.match(await form.locator('#guests-detail').innerText(), /8 лет/);
    assert.match(await form.locator('#meal-label').innerText(), /Всё включено/);
    assert.match(await form.locator('#budget-label').innerText(), /240[\s\u00a0]000/);
    assert.deepEqual(conditions(), before);
    assert.deepEqual(await searches(), [[4496]]);

    await activate(form.getByRole('button', {name: 'Найти туры'}));
    const familyHotel = page.locator('#cards .hotel-card').filter({hasText: /Azure Bay Resort/});
    await familyHotel.first().waitFor({state: 'visible'});
    assert.deepEqual(conditions(), {...before, hotel: '900001'});
    assert.deepEqual(await searches(), [[4496], [900001]]);
    assert.equal(await page.locator('#active-filters [data-key="hotelIds"][data-value="4496"]').count(), 0);
    const resultScreenshot = 'canonical-next-pinned-age-replaced-' + profile.width + '.png';
    await page.screenshot({path: path.join(output, resultScreenshot), animations: 'disabled'});
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    return {profile, guests, selected: property.name, prompt, before, after: conditions(), searches: await searches(),
      screenshot, sha256: createHash('sha256').update(shot).digest('hex'), pickerScreenshot, resultScreenshot};
  } finally {
    await context.close();
  }
}

module.exports.verifyPinnedEmpty = async function verifyPinnedEmpty(browser, nextHome, output) {
  const assets = exactAssets(nextHome);
  const paths = {home: nextHome.prefix + '/', search: nextHome.prefix + '/poisk-turov/'};
  const server = await startServer(nextHome, assets, paths);
  try {
    const samples = [];
    for (const profile of profiles) samples.push(await capturePinnedEmpty(browser, server, paths.search, profile, output));
    assert.deepEqual(server.rejected, []);
    fs.writeFileSync(path.join(output, 'canonical-next-pinned-age-empty.json'), JSON.stringify({
      runnerCommit: process.env.SEARCH3_SOURCE_SHA, appSha: assets.appSha, sheetSha: assets.sheetSha,
      browser: browser.version(), fixture: 'one explicitly selected 16+ property and a child aged 8', samples
    }, null, 2) + '\n');
  } finally {
    await server.close();
  }
};
