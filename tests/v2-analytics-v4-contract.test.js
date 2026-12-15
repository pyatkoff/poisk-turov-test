'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../v2/analytics-v4.js'), 'utf8');

class EventSurface {
    constructor() {
        this.listeners = new Map();
    }

    addEventListener(type, listener) {
        const listeners = this.listeners.get(type) ?? [];
        listeners.push(listener);
        this.listeners.set(type, listeners);
    }

    dispatchEvent(event) {
        for (const listener of this.listeners.get(event.type) ?? []) listener(event);
    }
}

function fixture(counter) {
    const window = new EventSurface();
    const document = new EventSurface();
    const calls = [];
    let now = 100;
    window.V2_CONFIG = { metrikaCounter: counter };
    window.dataLayer = [];
    window.ym = (...args) => calls.push(args);
    document.createElement = () => assert.fail('Contract checks must use the stubbed analytics sink');
    const context = vm.createContext({
        window,
        document,
        performance: { now: () => now },
        CustomEvent: class {
            constructor(type, { detail }) {
                this.type = type;
                this.detail = detail;
            }
        },
    });
    const load = () => vm.runInContext(source, context);
    load();
    return {
        window, document, calls, load,
        advance: (elapsed) => { now += elapsed; },
        emit: (type, detail) => window.dispatchEvent({ type, detail }),
    };
}

function eventData(events) {
    return JSON.parse(JSON.stringify(events));
}

test('the Search3 events keep their payloads and publish a single goal each', () => {
    const { window, document, calls, load, advance, emit } = fixture(123);
    const localEvents = [];
    window.addEventListener('v2:analytics', (event) => localEvents.push(event.detail.name));
    load();

    emit('v2:search-started', { searchId: 7 });
    advance(280);
    emit('v2:search-complete', { searchId: 7, items: [{}, {}] });
    emit('v2:search-continued', { searchId: 7, previousResultsCount: 2, addedResultsCount: 1 });
    emit('v2:lead-submitted', { searchId: 7, tourId: 'T7', leadId: 9, deduplicated: true, phone: 'private' });
    document.dispatchEvent({
        type: 'click',
        target: {
            closest: () => ({
                textContent: 'Об отеле',
                closest: () => ({ dataset: { hotelId: 'H7' } }),
            }),
        },
    });

    const names = ['search_started', 'search_complete', 'search_continued', 'lead_submitted', 'hotel_open'];
    assert.equal(window.V2Analytics.version, 4);
    assert.deepEqual(localEvents, names);
    assert.deepEqual(eventData(window.dataLayer), [
        { event: 'v2_search_started', v2_event: names[0], v2: { searchId: 7 } },
        { event: 'v2_search_complete', v2_event: names[1], v2: { searchId: 7, durationMs: 280, resultsCount: 2 } },
        { event: 'v2_search_continued', v2_event: names[2], v2: { searchId: 7, previousResultsCount: 2, addedResultsCount: 1 } },
        { event: 'v2_lead_submitted', v2_event: names[3], v2: { searchId: 7, tourId: 'T7', leadId: 9, deduplicated: true } },
        { event: 'v2_hotel_open', v2_event: names[4], v2: { hotelId: 'H7' } },
    ]);
    assert.deepEqual(eventData(calls[0]), [123, 'init', {
        clickmap: true, trackLinks: true, accurateTrackBounce: true, webvisor: false,
    }]);
    assert.deepEqual(calls.slice(1).map(([counter, action, goal]) => [counter, action, goal]),
        names.map((name) => [123, 'reachGoal', 'V2_' + name.toUpperCase()]));
    assert.deepEqual(eventData(calls.slice(1).map((call) => call[3])), eventData(window.dataLayer.map((event) => event.v2)));
});

test('missing Metrika configuration keeps local events and rejects private fields', () => {
    const { window, calls } = fixture(0);
    window.V2Analytics.track('tour_selected', {
        tourId: 'T'.repeat(200), hotel: { name: 'nested' }, phone: 'private', price: 250,
    });
    assert.deepEqual(calls, []);
    assert.deepEqual(eventData(window.dataLayer[0].v2), { tourId: 'T'.repeat(160), price: 250 });
});
