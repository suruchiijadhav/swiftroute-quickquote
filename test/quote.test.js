import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONVERSATIONS } from '../public/js/data.js';
import { todayInUAE } from '../public/js/dates.js';
import { crossCheck, parseConversation, normalise } from '../public/js/parser.js';
import { checkAvailability, outOfArea, priceQuote, quoteMessage } from '../public/js/pricing.js';

const TODAY = '2026-12-16'; // a Wednesday
const parse = (...texts) => parseConversation(texts.map((text) => ({ from: 'customer', text })), TODAY);
const dummy = (id) => parseConversation(CONVERSATIONS.find((c) => c.id === id).messages, TODAY);
const items = (f) => Object.fromEntries(f.items.map((i) => [i.type, i.qty]));

test('1: boxes and fridge hit the fully booked truck slot', () => {
  const f = dummy('c1');
  assert.deepEqual([f.from, f.to, f.date, f.slot], ['Dubai', 'Abu Dhabi', '2026-12-17', 'morning']);
  assert.deepEqual(items(f), { box: 3, fridge: 1 });
  const q = priceQuote(f, TODAY);
  assert.equal(q.vehicle, 'truck');
  assert.equal(q.total, 402); // 220 + 45 + 100 = 365, +10% = 36.5 rounded to 37
  const a = checkAvailability(f, TODAY);
  assert.equal(a.ok, false);
  assert.match(a.text, /^Tomorrow morning is fully booked for trucks, afternoon/);
  const moved = { ...f, slot: 'afternoon' };
  assert.equal(priceQuote(moved, TODAY).total, 365);
  assert.match(quoteMessage('Omar', moved, TODAY, 'tomorrow morning'), /Tomorrow morning is fully booked, but we can do tomorrow afternoon/);
});

test('2: messy text', () => {
  const f = dummy('c2');
  assert.deepEqual([f.from, f.to, f.date, f.slot], ['Sharjah', 'Dubai', '2026-12-17', null]);
  assert.deepEqual(items(f), { box: 2, 'washing machine': 1 });
  assert.equal(priceQuote(f, TODAY).total, 200);
  assert.deepEqual(checkAvailability(f, TODAY).free, ['afternoon', 'evening']);
});

test('3: filled template does not double count the sofa', () => {
  const f = dummy('c3');
  assert.deepEqual([f.from, f.to, f.date], ['Dubai', 'Sharjah', '2026-12-19']);
  assert.deepEqual(items(f), { sofa: 1, box: 2 });
  assert.equal(priceQuote(f, TODAY).total, 240);
});

test('3: before the reply, everything but the item is missing', () => {
  assert.deepEqual(parse('how much to move my sofa?').missing, ['date', 'from', 'to']);
});

test('4: neighbourhoods, bike, same-day surcharge', () => {
  const f = dummy('c4');
  assert.deepEqual([f.from, f.to, f.date], ['Dubai', 'Dubai', TODAY]);
  const q = priceQuote(f, TODAY);
  assert.deepEqual([q.vehicle, q.total], ['bike', 90]);
});

test('5: Al Ain is out of area', () => {
  assert.deepEqual(outOfArea(dummy('c5')), ['Al Ain']);
});

test('dummy conversations price the same on every day of the week', () => {
  for (let d = 14; d < 21; d++) {
    const today = `2026-12-${d}`;
    const total = (id) => priceQuote(parseConversation(CONVERSATIONS.find((c) => c.id === id).messages, today), today).total;
    assert.deepEqual(['c1', 'c2', 'c3', 'c4'].map(total), [402, 200, 240, 90]);
  }
});

test('routes', () => {
  const route = (...t) => { const f = parse(...t); return [f.from, f.to]; };
  assert.deepEqual(route('I need to move a fridge Dubai to Sharjah'), ['Dubai', 'Sharjah']);
  assert.deepEqual(route('deliver to Sharjah from my office in Abu Dhabi'), ['Abu Dhabi', 'Sharjah']);
  assert.deepEqual(route('Fridge - Dubai - Sharjah'), ['Dubai', 'Sharjah']);
  assert.deepEqual(route('box from Deira, Dubai to AD'), ['Dubai', 'Abu Dhabi']);
  assert.deepEqual(route('a parcel within Sharjah'), ['Sharjah', 'Sharjah']);
  assert.deepEqual(route('pick up from dubai', 'Sharjah'), ['Dubai', 'Sharjah']);
  assert.deepEqual(route('box to Al Ain from Dubai', 'ok, to Sharjah instead'), ['Dubai', 'Sharjah']);
  assert.deepEqual(route('box Dubai to Sharjah', 'sorry, Dubai to Abu Dhabi'), ['Dubai', 'Abu Dhabi']);
});

test('quantities', () => {
  assert.deepEqual(items(parse('a 2 seater sofa, 55 inch tv and two small boxes')), { sofa: 1, TV: 1, box: 2 });
  assert.deepEqual(items(parse('3 boxes fridge')), { box: 3, fridge: 1 });
  assert.deepEqual(items(parse('boxes x4, 1x bed')), { box: 4, bed: 1 });
  assert.deepEqual(items(parse('3 boxes', 'the boxes are fragile')), { box: 3 });
  assert.deepEqual(items(parse('3 boxes and a fridge', 'make it 5 boxes, no fridge')), { box: 5 });
  assert.deepEqual(items(parse('from my 2 bedroom flat')), {});
  assert.deepEqual(parse('2 boxes and a piano').otherItems, ['piano']);
});

test('timing', () => {
  const when = (t) => { const f = parse(t); return [f.date, f.slot]; };
  assert.deepEqual(when('Good morning, pick up tomorrow'), ['2026-12-17', null]);
  assert.deepEqual(when('day after tomorrow at 3pm'), ['2026-12-18', 'afternoon']);
  assert.deepEqual(when('I need a quote today for Friday evening'), ['2026-12-18', 'evening']);
  assert.deepEqual(when('20 Dec, 9am'), ['2026-12-20', 'morning']);
  assert.deepEqual(when('on 5/1'), ['2027-01-05', null]);
  assert.deepEqual(when('whenever'), [null, null]);
  assert.equal(todayInUAE(new Date('2026-12-16T21:00:00Z')), '2026-12-17');
});

test('fragile adds 25, parcels alone go by bike', () => {
  const f = parse('2 fragile parcels within Dubai tomorrow');
  assert.deepEqual([priceQuote(f, TODAY).total, priceQuote(f, TODAY).vehicle], [105, 'bike']);
  assert.equal(parse('2 parcels, not fragile').fragile, false);
});

test('normalise drops junk an LLM might return', () => {
  const f = normalise({ from: 'dubai', to: 5, date: '2020-01-01', slot: 'midnight', price: 1, items: [{ type: 'Fridge', qty: -2 }, { type: 'gold' }, { type: 'tv' }] }, TODAY);
  assert.deepEqual(f, { from: 'Dubai', to: null, date: null, slot: null, items: [{ type: 'TV', qty: 1 }], otherItems: [], unclearQty: [], fragile: false, missing: ['date', 'to'] });
  assert.equal(normalise(null, TODAY).missing.length, 4);
});

test('found by probing with unseen messages', () => {
  assert.deepEqual(items(parse('a dozen boxes and half a dozen parcels')), { box: 12, parcel: 6 });
  assert.deepEqual(items(parse('2 dozen boxes')), { box: 24 });
  assert.deepEqual(items(parse('boxes 3, fridge 1, dubai to shj')), { box: 3, fridge: 1 });
  assert.equal(parse('Pls send ad for job').from, null);
  assert.equal(parse('tv from AD to Dubai').from, 'Abu Dhabi');
  assert.equal(parse('tv DXB to AD').to, 'Abu Dhabi');
});

test('the customer is told about items that are not in the price', () => {
  const f = parse('2 boxes and a piano, Dubai to Sharjah tomorrow');
  assert.match(quoteMessage('Sam', f, TODAY), /Not included: piano/);
});

test('plural with no number is flagged until the customer gives one', () => {
  assert.deepEqual(parse('some boxes and a sofa').unclearQty, ['box']);
  assert.deepEqual(parse('some boxes', '4 boxes').unclearQty, []);
});

test('neighbourhoods returned by an LLM become cities', () => {
  const to = (p) => normalise({ to: p }, TODAY).to;
  assert.deepEqual(['Business Bay', 'Deira, Dubai', 'Yas Island', 'Al Ain', 'London'].map(to), ['Dubai', 'Dubai', 'Abu Dhabi', 'Al Ain', 'London']);
});

test('saved AI results match what the rules read from each sample', () => {
  const samples = JSON.parse(readFileSync(new URL('../public/js/samples.json', import.meta.url)));
  for (const { id } of CONVERSATIONS) {
    const { from, to, slot, fragile, items } = samples[id];
    const rules = dummy(id);
    const sorted = (list) => [...list].sort((a, b) => a.type.localeCompare(b.type));
    assert.deepEqual({ from, to, slot, fragile }, { from: rules.from, to: rules.to, slot: rules.slot, fragile: rules.fragile }, id);
    assert.deepEqual(sorted(items), sorted(rules.items), id);
  }
});

test('an item an LLM lists only as unclear is kept and flagged', () => {
  const f = normalise({ items: [], otherItems: ['laptop'], unclearQty: ['box', 'gold'] }, TODAY);
  assert.deepEqual([items(f), f.unclearQty, f.otherItems], [{ box: 1 }, ['box'], ['laptop']]);
});

test('the rules correct real mistakes the AI made on the live site', () => {
  const check = (raw, ...texts) => crossCheck(normalise(raw, TODAY), texts.map((text) => ({ from: 'customer', text })), TODAY);
  assert.equal(check({ date: '2026-12-22', items: [] }, 'some boxes on friday morning').date, '2026-12-18');
  assert.deepEqual(items(check({ items: [] }, 'how much for a fridge?')), { fridge: 1 });
  const f = check({ from: 'Dubai', to: 'Al Ain', items: [{ type: 'box', qty: 2 }] }, '2 boxes to Al Ain on Friday?', 'ok then from Dubai to Sharjah');
  assert.deepEqual([f.from, f.to], ['Dubai', 'Sharjah']);
});

test('the AI still wins where it reads more than the rules', () => {
  const f = crossCheck(normalise({ from: 'Dubai', to: 'London', items: [{ type: 'box', qty: 4 }], otherItems: ['laptop'] }, TODAY),
    [{ from: 'customer', text: 'four or so boxes and a laptop from Dubai to London' }], TODAY);
  assert.deepEqual([f.to, items(f), f.otherItems], ['London', { box: 4 }, ['laptop']]);
});
