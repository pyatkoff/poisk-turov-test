'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');

module.exports = async function captureCanonicalNextJourney(page, output, viewport) {
  const screen = await page.evaluate(() => ({
    width:innerWidth, height:innerHeight, dpr:devicePixelRatio, touch:navigator.maxTouchPoints>0,
    route:location.pathname, entry:window.AnyTourPublicConfigV1?.entry,
    profile:window.AnyTourPublicConfigV1?.profile,
    api:window.V2_CONFIG?.api, anexApi:window.V2_CONFIG?.anexApi
  }));
  assert.deepEqual([screen.width,screen.height],[viewport.width,viewport.height]);
  assert.equal(screen.route,'/_preview/search3-next-candidate/poisk-turov/');
  assert.equal(screen.entry,'search');
  assert.equal(screen.profile,'review');
  assert.equal(screen.api,null);
  assert.equal(screen.anexApi,null);
  const handheld=viewport.width===430;
  assert.equal(screen.touch,handheld);
  assert.equal(screen.dpr,handheld?3:1);
  const action=locator=>handheld?locator.tap():locator.click();
  const firstPrice=page.locator('#hotel-900001 .starting-price strong');
  const value=async locator=>Number((await locator.textContent()).replace(/\D/g,''));
  const frames=[];
  async function frame(stage){
    const name='canonical-next-journey-'+viewport.width+'x'+viewport.height+'-'+stage+'.png';
    await page.screenshot({path:path.join(output,name),animations:'disabled'});
    frames.push({stage,name});
  }
  await firstPrice.waitFor();
  assert.equal(await value(firstPrice),186400);
  await frame('results');

  await action(page.locator('#hotel-900001 h3 [data-action="hotel-details"]'));
  const roomCard=page.locator('#modal[open] .room-offer-choice[data-offer-key="demo-flight-24"]');
  const room=roomCard.locator('[data-action="select-hotel-offer"][data-key="demo-flight-24"]');
  await room.waitFor();
  await room.scrollIntoViewIfNeeded();
  const roomFlightAction=roomCard.locator('[data-action="hotel-flights"]');
  assert.equal(await room.getAttribute('aria-pressed'),'false','opening the hotel title does not select a tour');
  assert.equal(await roomFlightAction.count(),0,'the optional flight choice belongs to the selected tour');
  await frame('hotel');

  await action(room);
  const application=page.locator('#modal[open] .application-review-card');
  await application.waitFor();
  const footer=page.locator('#modal-footer .footer-total>strong');
  assert.equal(await value(footer),186400);
  const retained=room.and(page.locator('[aria-pressed="true"]'));
  const continueTour=page.locator('#modal[open] #hotel-detail-offers[data-action="continue-hotel-offer"]');
  const reopenApplication=async()=>{
    await action(continueTour);
    await application.waitFor();
  };
  await action(page.locator('#messenger-entry [data-action="modal-back"]'));
  await retained.waitFor();
  assert.equal(await roomFlightAction.textContent(),'Выбрать рейсы · необязательно');
  await reopenApplication();
  assert.equal(await value(footer),186400);
  const contactFlights=page.locator('#modal[open] [data-action="contact-flights"]');
  await action(contactFlights);
  const flight=page.locator('#tour-flight-options [name="flight-pair"][value="2"]');
  await flight.waitFor();
  await action(flight);
  assert.equal(await flight.isChecked(),true);
  const pairIdentity=option=>option.evaluate(row=>({
    index:row.dataset.flightIndex,
    flights:row.dataset.flightSearch,
    routes:row.querySelector('.flight-compact-routes').textContent.trim(),
    total:Number(row.dataset.flightPrice)
  }));
  const selectedPair=await pairIdentity(page.locator('#tour-flight-options [data-flight-index="2"]'));
  assert.equal(selectedPair.total,189000);
  await frame('flight');
  await action(page.locator('#modal[open] [data-action="apply-flight"]'));

  await application.waitFor();
  const breakdown=page.locator('#modal .application-price-breakdown');
  const total=breakdown.locator('[data-price-part="total"] dd');
  await total.waitFor();
  const readPriceParts=async()=>Object.fromEntries(await Promise.all(
    ['tour','flight','total'].map(async key=>[key,await value(breakdown.locator('[data-price-part="'+key+'"] dd'))])
  ));
  const priceParts=await readPriceParts();
  assert.deepEqual(priceParts,{tour:186400,flight:2600,total:189000});
  assert.equal(await value(footer),189000);
  const selectedTimes=await application.locator('.summary-flight-times').innerText();
  assert.match(selectedTimes,/07:10[\s\S]*09:10/);
  await frame('application');
  await breakdown.scrollIntoViewIfNeeded();
  await frame('price');

  await action(page.locator('#messenger-entry [data-action="modal-back"]'));
  await retained.waitFor();
  assert.equal(await roomFlightAction.textContent(),'Изменить рейсы');
  const roomTotal=page.locator('#modal[open] #hotel-detail-min');
  assert.equal(await value(roomTotal),189000);
  await frame('return');

  const openRoomFlights=async()=>{
    await action(roomFlightAction);
    const checked=page.locator('#tour-flight-options [name="flight-pair"]:checked');
    await checked.waitFor();
    assert.equal(await checked.inputValue(),selectedPair.index);
    assert.deepEqual(await pairIdentity(page.locator('#tour-flight-options [data-flight-index="2"]')),selectedPair);
    return checked;
  };
  const alternate=page.locator('#tour-flight-options [name="flight-pair"][value="1"]');
  const applyFlights=page.locator('#modal[open] [data-action="apply-flight"]');

  const checked=await openRoomFlights();
  await checked.scrollIntoViewIfNeeded();
  await frame('retained-flights');
  await action(alternate);
  assert.equal(await value(page.locator('#flight-total')),187700);
  const cancelFlights=page.locator('#modal-footer .tour-flight-actions [data-action="modal-back"]');
  await action(cancelFlights);
  await retained.waitFor();
  assert.equal(await roomFlightAction.textContent(),'Изменить рейсы');
  assert.equal(await value(roomTotal),189000);
  await reopenApplication();
  assert.equal(await application.locator('.summary-flight-times').innerText(),selectedTimes);
  assert.equal(await value(footer),189000);
  assert.deepEqual(await readPriceParts(),priceParts);
  await frame('flight-change-cancelled');

  await action(page.locator('#messenger-entry [data-action="modal-back"]'));
  await openRoomFlights();
  await action(alternate);
  const changedPair=await pairIdentity(page.locator('#tour-flight-options [data-flight-index="1"]'));
  assert.notEqual(changedPair.flights,selectedPair.flights);
  assert.equal(changedPair.total,187700);
  await action(applyFlights);
  await retained.waitFor();
  assert.equal(await roomFlightAction.textContent(),'Изменить рейсы');
  assert.equal(await value(roomTotal),187700);
  await reopenApplication();
  const changedTimes=await application.locator('.summary-flight-times').innerText();
  assert.match(changedTimes,/06:05[\s\S]*08:05/);
  assert.equal(await value(footer),187700);
  const changedPriceParts=await readPriceParts();
  assert.deepEqual(changedPriceParts,{tour:186400,flight:1300,total:187700});
  await frame('flight-change-applied');

  // Closing the entire dialog and using browser Forward restores a standalone flight draft.
  const restoreFlightDraft=async()=>{
    await action(contactFlights);
    await flight.waitFor();
    await action(flight);
    assert.equal(await value(page.locator('#flight-total')),189000);
    await action(page.locator('#modal [data-action="close-modal"]'));
    await page.locator('#modal').waitFor({state:'hidden'});
    const historyKey='anytour.prototype.v18.ui.v1';
    await page.waitForFunction(key=>!history.state?.[key],historyKey);
    await page.evaluate(()=>history.forward());
    await cancelFlights.waitFor();
    assert.equal(await flight.isChecked(),true);
    assert.equal(await value(page.locator('#flight-total')),189000);
  };
  await restoreFlightDraft();
  await frame('flight-history-draft');

  await action(cancelFlights);
  const continueRestoredTour=page.locator('#modal[open] [data-action="confirm-tour"]');
  await continueRestoredTour.waitFor();
  assert.equal(await value(footer),187700);
  await frame('flight-history-return');
  await action(continueRestoredTour);
  await application.waitFor();
  assert.equal(await application.locator('.summary-flight-times').innerText(),changedTimes);
  assert.equal(await value(footer),187700);
  assert.deepEqual(await readPriceParts(),changedPriceParts);
  await frame('flight-history-application');

  await restoreFlightDraft();
  await action(applyFlights);
  await continueRestoredTour.waitFor();
  assert.equal(await page.locator('#modal-back').isHidden(),true,'an orphaned picker must not remain in modal history');
  assert.equal(await value(footer),189000);
  await action(continueRestoredTour);
  await application.waitFor();
  assert.equal(await application.locator('.summary-flight-times').innerText(),selectedTimes);
  assert.equal(await value(footer),189000);
  assert.deepEqual(await readPriceParts(),priceParts);

  return {screen,frames,priceParts,retained:true,selectedPair,retainedPrice:189000,changedPair,changedPriceParts,historyCancel:true,historyApply:true,supplierRequests:0,leadSent:0};
};
