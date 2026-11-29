'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {exactAssets, startServer} = require('./search3-next-compact-calendar.cjs');

const property = {id: 4496, name: 'TUI MAGIC LIFE BODRUM ADULT ONLY16+'};
const profiles = [
  {width: 430, height: 932, dpr: 3, touch: true},
  {width: 1280, height: 720, dpr: 1, touch: false}
];

function withAgeRestrictedHotel({searchPath, property}) {
  if (location.pathname !== searchPath) return;
  let adapter;
  Object.defineProperty(window, 'AnyTourPrototypeData', {
    configurable: true,
    get: () => adapter,
    set(data) {
      const descriptors = Object.getOwnPropertyDescriptors(data);
      const original = descriptors.search.value;
      descriptors.search.value = async function(search, emit, ...rest) {
        return Reflect.apply(original, this, [search, event => {
          if (event.type !== 'results') return emit(event);
          const familyHotel = event.hotels[0];
          if (!familyHotel?.offers?.length) throw Error('Missing ordinary family fixture');
          const restrictedHotel = structuredClone(familyHotel);
          Object.assign(restrictedHotel, property);
          restrictedHotel.offers = restrictedHotel.offers.map(offer => ({
            ...offer, hotelId: property.id, key: offer.key + '-adults-only-fixture'
          }));
          return emit({...event, hotels: [...event.hotels, restrictedHotel]});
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

    // This diagnostic records the current behavior on the installed baseline.
    const restrictedName = restricted.locator('.hotel-card-name');
    await restrictedName.waitFor({state: 'visible'});
    assert.equal(await restrictedName.textContent(), property.name);
    const screenshot = 'canonical-next-family-age-' + profile.width + '-' + age + '.png';
    const shot = await page.screenshot({path: path.join(output, screenshot), fullPage: true, animations: 'disabled'});
    const familyPrice = await family.locator('.starting-price strong').innerText();
    let returned = false;
    if (age === 8) {
      await activate(family.locator('[data-card-entry][data-action="offer"]'));
      await page.locator('#modal[open] #modal-title').waitFor({state: 'visible'});
      await activate(page.getByRole('button', {name: 'Закрыть окно', exact: true}));
      await page.locator('#modal').waitFor({state:'hidden'});
      assert.equal(await family.locator('.starting-price strong').innerText(), familyPrice);
      assert.equal(new URL(page.url()).searchParams.get('ages'), String(age));
      assert.equal(new URL(page.url()).searchParams.get('max'), '240000');
      returned = true;
    }
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    return {profile, age, restrictedVisible: await restricted.isVisible(), familyPrice, returned,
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
