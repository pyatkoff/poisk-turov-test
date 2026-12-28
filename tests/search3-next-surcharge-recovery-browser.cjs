'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {exactAssets, startServer} = require('./search3-next-compact-calendar.cjs');

const offerKey = 'demo-anex-surcharge-recovery';
const profiles = [
  {width: 430, height: 932, dpr: 3, touch: true},
  {width: 1280, height: 720, dpr: 1, touch: false}
];

function useRejectedAnexPrice({searchPath, offerKey, failure}) {
  if (location.pathname !== searchPath) return;
  let adapter;
  Object.defineProperty(window, 'AnyTourPrototypeData', {
    configurable: true,
    get: () => adapter,
    set(data) {
      if (!data.preview || data.scenario !== 'family') {
        adapter = data;
        return;
      }
      const descriptors = Object.getOwnPropertyDescriptors(data);
      const search = descriptors.search.value;
      const calls = window.__anexRecoveryCalls = {search: 0, current: 0, surcharge: 0, package: 0};
      let checkAnex = false;
      window.__allowAnexRecoveryTest = () => { checkAnex = true; };
      descriptors.live = {get: () => checkAnex};
      descriptors.search.value = async function(conditions, emit, ...rest) {
        calls.search++;
        return Reflect.apply(search, this, [conditions, event => {
          if (event.type !== 'results') return emit(event);
          const demo = event.hotels[0], original = demo.offers[0];
          const offer = {...original, key: offerKey, provider: 'anex', operator: 'ANEX · демо', flight: 'charter',
            raw: {selectionEnabled: false, anexKind: 'concrete', anexSessionCurrent: true}};
          emit({...event, hotels: [
            {...demo, offers: [offer]},
            {...demo, id: 900002, name: 'Palm Garden · демо', offers: [
              {...original, key: 'demo-loaded-alternative', hotelId: 900002, total: 199000}
            ]}
          ]});
        }, ...rest]);
      };
      descriptors.verifyAnexConcrete = {value: async () => {
        checkAnex = false;
        calls.current++;
        return {state: 'current'};
      }};
      descriptors.verifyAnexAdditional = {value: async () => {
        calls.surcharge++;
        if (failure === 'package') return {state: 'additional_prices_unconfirmed'};
        throw Error('Нет подтверждённых обязательных доплат');
      }};
      descriptors.verifyAnexPackage = {value: async (_offer, choice) => {
        calls.package++;
        if (choice) throw Error('Не удалось подтвердить цену с выбранным перелётом.');
        return {state: 'quote_choices', choices: [
          {choiceRef: 'first-demo-pair', legs: [{label: 'Демо 101 · 07:10'}, {label: 'Демо 102 · 12:20'}]},
          {choiceRef: 'second-demo-pair', legs: [{label: 'Демо 201 · 09:00'}, {label: 'Демо 202 · 15:10'}]}
        ]};
      }};
      adapter = Object.freeze(Object.create(Object.getPrototypeOf(data), descriptors));
    }
  });
}

async function sample(browser, server, paths, profile, output, failure) {
  const origin = server.origin;
  const context = await browser.newContext({
    viewport: {width: profile.width, height: profile.height},
    deviceScaleFactor: profile.dpr, hasTouch: profile.touch, isMobile: profile.touch,
    reducedMotion: 'reduce', serviceWorkers: 'block', proxy: {server: origin, bypass: '127.0.0.1'}
  });
  try {
    const page = await context.newPage(), requests = [], errors = [];
    await context.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin && request.method() === 'GET') return route.continue();
      requests.push([request.method(), url.origin, url.pathname]);
      return route.abort();
    });
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(useRejectedAnexPrice, {searchPath: paths.search, offerKey, failure});
    const day = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
    const query = new URLSearchParams({
      scenario: 'family', origin: 'Москва', country: '4', from: day, to: day,
      minNights: '7', maxNights: '7', adults: '2', ages: '8', meals: 'Всё включено', max: '240000'
    });
    assert.equal((await page.goto(origin + paths.home + '?' + query, {waitUntil: 'domcontentloaded'})).status(), 200);
    const activate = locator => profile.touch ? locator.tap() : locator.click();
    await Promise.all([
      page.waitForURL(url => url.pathname === paths.search),
      activate(page.locator('#search-form .search-submit:not(:disabled)'))
    ]);
    const results = page.locator('#results');
    const card = page.locator('#hotel-900001'), alternative = page.locator('#hotel-900002');
    const modal = page.locator('#modal[open]');
    const price = await card.locator('.starting-price strong').innerText();
    await alternative.waitFor({state: 'visible'});
    await page.waitForFunction(() => window.__anexRecoveryCalls?.search === 1);
    const initialAddress = page.url();
    const before = new URL(initialAddress).searchParams;
    for (const key of ['from', 'to', 'minNights', 'maxNights', 'adults', 'ages', 'meals', 'max']) {
      assert.equal(before.get(key), query.get(key), key);
    }
    const currentFilters = () => page.locator('#active-filters').innerText();
    const filters = await currentFilters();
    assert.match(filters, /Всё включено/);
    assert.match(filters, /240[\s\u00a0]000/);
    const summary = page.locator(profile.touch ? '#compact-search' : '#applied-search');
    const criteria = await summary.innerText();
    assert.match(criteria, /8 лет/);
    await activate(card.locator('[data-card-entry][data-action="offer"]'));
    const choice = modal.locator('.room-offer-choice [data-action="select-hotel-offer"][data-key="' + offerKey + '"]');
    await choice.waitFor({state: 'visible'});
    await page.evaluate(() => window.__allowAnexRecoveryTest());
    await activate(choice);
    if (failure === 'package') {
      await activate(modal.locator('[data-action="anex-package-quote"]'));
      await activate(modal.locator('[name="anex-package-choice"]').last());
      await activate(modal.locator('[data-action="anex-package-calculate"]'));
    }
    const recovery = modal.getByRole('button', {name: 'К результатам поиска', exact: true});
    await recovery.waitFor({state: 'visible', timeout: 8000});
    assert.equal(await recovery.isEnabled(), true);
    const footerText = await modal.locator('#modal-footer').innerText();
    assert.match(footerText, /Цена из поиска за всех[\s\S]*186[\s\u00a0]400/);
    if (failure === 'package') {
      assert.match(footerText, /Не удалось подтвердить полную цену тура/);
      assert.equal(await modal.locator('[name="anex-package-choice"]:checked').inputValue(), 'second-demo-pair');
      assert.equal(await modal.locator('[data-action="anex-package-calculate"], [data-action="anex-application-preview"]').count(), 0);
    } else {
      assert.match(footerText, /Не удалось подтвердить обязательные доплаты/);
    }
    assert.equal(await modal.locator('[data-action="anex-additional-prices"]').count(), 0);
    const bounds = await recovery.boundingBox();
    assert(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.width >= 44 && bounds.height >= 44 &&
      bounds.x + bounds.width <= profile.width + 0.5 && bounds.y + bounds.height <= profile.height + 0.5);
    const footer = modal.locator('#modal-footer');
    const priceBlock = footer.locator('.footer-total');
    const caption = await priceBlock.locator('span').first().boundingBox();
    const amount = await priceBlock.locator('strong').first().boundingBox();
    assert(caption && amount && caption.y < amount.y, 'the search-price label precedes the amount');
    assert(Math.abs(caption.x - amount.x) <= 1, 'the price and its label have the same left edge');
    if (profile.touch) {
      const area = await footer.boundingBox(), copy = await priceBlock.boundingBox();
      assert(area && copy && bounds.y >= copy.y + copy.height &&
        bounds.width >= area.width - 36, 'the iPhone action sits under the price at full width');
    }
    await page.evaluate(() => document.fonts.ready);
    const blockedShot = 'canonical-next-' + failure + '-unconfirmed-' + profile.width + '.png';
    await page.screenshot({path: path.join(output, blockedShot), animations: 'disabled'});

    await activate(recovery);
    await modal.waitFor({state: 'hidden'});
    await page.waitForFunction(() => !history.state?.['anytour.prototype.v18.ui.v1']);
    await results.waitFor({state: 'visible'});
    await alternative.waitFor({state: 'visible'});
    assert.equal(page.url(), initialAddress);
    assert.equal(await currentFilters(), filters);
    assert.equal(await summary.innerText(), criteria);
    assert.equal(await card.locator('.starting-price strong').innerText(), price);
    const calls = {search: 1, current: 1, surcharge: 1, package: failure === 'package' ? 2 : 0};
    assert.deepEqual(await page.evaluate(() => window.__anexRecoveryCalls), calls);
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const returnedShot = 'canonical-next-' + failure + '-returned-' + profile.width + '.png';
    await page.screenshot({path: path.join(output, returnedShot), animations: 'disabled'});
    return {profile, failure, conditions: Object.fromEntries(before), price, blockedShot, returnedShot, calls,
      externalRequests: requests.length};
  } finally {
    await context.close();
  }
}

module.exports = async function verifySurchargeRecovery(browser, nextHome, output) {
  const assets = exactAssets(nextHome);
  const paths = {home: nextHome.prefix + '/', search: nextHome.prefix + '/poisk-turov/'};
  const server = await startServer(nextHome, assets, paths);
  try {
    const samples = [];
    for (const failure of ['surcharge', 'package']) {
      for (const profile of profiles) samples.push(await sample(browser, server, paths, profile, output, failure));
    }
    assert.deepEqual(server.rejected, []);
    fs.writeFileSync(path.join(output, 'canonical-next-surcharge-recovery.json'), JSON.stringify({
      runnerCommit: process.env.SEARCH3_SOURCE_SHA, appSha: assets.appSha, sheetSha: assets.sheetSha,
      browser: browser.version(), samples
    }, null, 2) + '\n');
    return samples;
  } finally {
    await server.close();
  }
};
