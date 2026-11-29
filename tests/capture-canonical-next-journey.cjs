'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');

module.exports = async function captureWithoutFlight(page, output, viewport) {
  const screen = await page.evaluate(() => ({
    width:innerWidth,height:innerHeight,dpr:devicePixelRatio,touch:navigator.maxTouchPoints>0,
    route:location.pathname,profile:AnyTourPublicConfigV1.profile,api:V2_CONFIG.api,anexApi:V2_CONFIG.anexApi
  }));
  const touch = viewport.width === 430;
  assert.deepEqual(screen, {width:viewport.width,height:viewport.height,dpr:touch?3:1,touch,
    route:'/_preview/search3-next-candidate/poisk-turov/',profile:'review',api:null,anexApi:null});
  const click = locator => touch ? locator.tap() : locator.click();
  const card = page.locator('#hotel-900001');
  const offerKey = 'demo-flight-24';
  const room = page.locator('#modal[open] [data-action="select-hotel-offer"][data-key="'+offerKey+'"]');
  const footer = page.locator('#modal[open] #modal-footer .footer-total > strong');
  const current = card.locator('.current-card-selection');
  const frames = [];
  const amount = async locator => Number((await locator.textContent()).replace(/\D/g, ''));
  const firstPrice = card.locator('.starting-price strong');
  async function frame(stage) {
    const name = 'next-no-flight-'+viewport.width+'x'+viewport.height+'-'+stage+'.png';
    await page.screenshot({path:path.join(output,name),animations:'disabled'});
    frames.push({stage,name});
  }
  const readResults = () => page.evaluate(() => ({
    url: location.pathname+location.search,
    filters: Array.from(document.querySelectorAll('#active-filters .active-filter'), element => element.textContent.replace(/\s+/g,' ').trim()),
    count: document.querySelectorAll('#cards .hotel-card').length,
    conditions: document.querySelector('#applied-search').textContent.replace(/\s+/g,' ').trim()
  }));
  await firstPrice.waitFor();
  await page.locator('#active-filters .active-filter').first().waitFor();
  const before = await readResults();
  const params = new URLSearchParams(before.url.split('?')[1]);
  assert.deepEqual(['stars','meals','max','adults','ages','from','to'].map(key=>params.get(key)),
    ['4|5','Всё включено','240000','3','0,12','2026-10-01','2026-10-07']);
  assert.equal(before.count,1);
  assert.equal(before.filters.length,4);
  assert.match(before.filters.join(' '),/4\s*★.*5\s*★.*Всё включено.*240\s*000/s);
  const listingTotal=await amount(firstPrice);
  assert.equal(listingTotal,186400);
  await frame('results');
  await click(card.locator('h3 [data-action="hotel-details"]'));
  await room.waitFor();
  await room.scrollIntoViewIfNeeded();
  await frame('room');

  await click(room);
  const summary = page.locator('#modal[open] .application-review-card');
  const flight = summary.locator('.application-flight-overview');
  await summary.waitFor();
  const flightStatus = (await flight.textContent()).replace(/\s+/g,' ').trim();
  assert.match(flightStatus,/Рейс уточнит менеджер/);
  assert.equal(await flight.locator('[data-action="contact-flights"]').getAttribute('data-key'),offerKey);
  assert.equal(await page.locator('#modal[open] [name="flight-pair"]:checked').count(),0);
  const applicationTotal=await amount(footer);
  assert.equal(applicationTotal,listingTotal);
  const summaryText=(await summary.textContent()).replace(/\s+/g,' ').trim();
  assert.match(summaryText,/Azure Bay Resort/);
  assert.match(summaryText,/Standard/);
  assert.match(summaryText,/3 взр\..*2 реб\..*(?:до года|до 1 года).*12 лет/i);
  await frame('application');
  await flight.scrollIntoViewIfNeeded();
  await frame('no-flight');

  await click(page.locator('#messenger-entry [data-action="modal-back"]'));
  await room.waitFor();
  assert.equal(await room.getAttribute('aria-pressed'),'true');
  const roomText=(await room.locator('xpath=ancestor::*[contains(@class,"room-offer-choice")][1]').textContent()).replace(/\s+/g,' ').trim();
  assert.match(roomText,/186\s*400\s*₽/);
  await room.scrollIntoViewIfNeeded();
  await frame('returned-tour');

  await click(page.locator('#modal[open] .modal-header [data-action="close-modal"]'));
  await page.locator('#modal[open]').waitFor({state:'hidden'});
  await current.waitFor();
  assert.equal(await current.getAttribute('data-selected-key'),offerKey);
  assert.match((await current.textContent()).replace(/\s+/g,' '),/186\s*400\s*₽/);
  const after = await readResults();
  assert.deepEqual(after,before,'return preserves applied filters, trip, URL and results');
  assert.equal(await amount(firstPrice),listingTotal);
  const searchStarts = await page.evaluate(() => window.__homeReviewSearches.length);
  assert.equal(searchStarts,1,'return does not repeat the fixture search');
  await page.evaluate(() => scrollTo({top:0,behavior:'instant'}));
  await frame('returned-results');

  return {screen,frames,hotelId:900001,offerKey,applicationTotal,listingTotal,flightStatus,roomText,
    selectedAfterReturn:await current.getAttribute('data-selected-key'),returnedTotal:await amount(firstPrice),
    before,after,searchStarts,supplierRequests:0,leadSent:0};
};
