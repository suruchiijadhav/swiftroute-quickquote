// Prices come only from the tables in data.js, never from the LLM.

import { CITIES, FARES, FULLY_BOOKED, ITEMS, SLOTS, SURCHARGES } from './data.js';
import { dayLabel, daysBetween } from './dates.js';

const capital = (s) => s[0].toUpperCase() + s.slice(1);
export const itemLabel = ({ type, qty }) => `${qty} ${qty === 1 ? type : ITEMS[type].plural}`;
export const outOfArea = (f) => [f.from, f.to].filter((p) => p && !CITIES.includes(p));
export const routeLabel = (f) => (f.from === f.to ? `within ${f.from}` : `${f.from} to ${f.to}`);

export function vehicleFor(items) {
  const sizes = items.map((i) => ITEMS[i.type].size);
  if (sizes.includes('large')) return 'truck';
  return sizes.every((s) => s === 'small') ? 'bike' : 'van';
}

export function priceQuote(f, today) {
  const fare = FARES.find(([a, b]) => (a === f.from && b === f.to) || (a === f.to && b === f.from))[2];
  const lines = [{ label: capital(routeLabel(f)), amount: fare }];
  for (const i of f.items) lines.push({ label: capital(itemLabel(i)), amount: ITEMS[i.type].fee * i.qty });
  // Both percentages apply to fare + items, so they never compound.
  const base = lines.reduce((sum, l) => sum + l.amount, 0);
  if (f.date === today) lines.push({ label: 'Same-day +50%', amount: Math.round(base * SURCHARGES.sameDay) });
  if (f.slot === 'morning') lines.push({ label: 'Morning slot +10%', amount: Math.round(base * SURCHARGES.morning) });
  if (f.fragile) lines.push({ label: 'Fragile handling', amount: SURCHARGES.fragile });
  return { lines, total: lines.reduce((sum, l) => sum + l.amount, 0), vehicle: vehicleFor(f.items) };
}

export function checkAvailability(f, today) {
  const vehicle = vehicleFor(f.items);
  const day = daysBetween(today, f.date);
  const label = capital(dayLabel(f.date, today));
  const free = SLOTS.filter((slot) => !FULLY_BOOKED.some((b) => b.day === day && b.slot === slot && b.vehicle === vehicle));
  const allFree = free.length === SLOTS.length;
  if (f.slot && !free.includes(f.slot)) {
    return {
      ok: false, free,
      text: `${label} ${f.slot} is fully booked for ${vehicle}s, ${free.length ? `${free.join(' and ')} ${free.length > 1 ? 'are' : 'is'} available` : 'please pick another day'}`,
    };
  }
  if (f.slot) return { ok: true, free, text: `${label} ${f.slot} is available` };
  return { ok: free.length > 0, free, text: allFree ? `${label} is available, any time` : `${label}: ${free.join(' or ')} only` };
}

export function quoteMessage(name, f, today, movedFrom) {
  const { total } = priceQuote(f, today);
  const { free } = checkAvailability(f, today);
  const when = dayLabel(f.date, today) + (f.slot ? ` ${f.slot}` : free.length < SLOTS.length ? ` (${free.join(' or ')})` : '');
  return [
    `Hi ${name}, thanks for contacting SwiftRoute!`,
    '',
    movedFrom ? `${capital(movedFrom)} is fully booked, but we can do ${when}.` : null,
    `Items: ${f.items.map(itemLabel).join(', ')}${f.fragile ? ' (fragile)' : ''}`,
    `Route: ${routeLabel(f)}`,
    `When: ${when}`,
    `Total: AED ${total}`,
    f.otherItems.length ? `Not included: ${f.otherItems.join(', ')}. We will confirm that price separately.` : null,
    '',
    'Reply YES to confirm your booking.',
  ].filter((l) => l !== null).join('\n');
}

export const outOfAreaMessage = (name, f) =>
  `Hi ${name}, thanks for contacting SwiftRoute! Sorry, we don't cover ${outOfArea(f).join(' or ')} yet. We deliver within and between Dubai, Abu Dhabi and Sharjah, so if we can help with any of those, just let us know.`;
