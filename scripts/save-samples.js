// Saves real AI results for the sample conversations, so the inbox needs no live call.
// Usage: node scripts/save-samples.js [site-url]   (run again whenever a sample changes)
import { writeFile } from 'node:fs/promises';
import { CONVERSATIONS } from '../public/js/data.js';
import { daysBetween, todayInUAE, weekday } from '../public/js/dates.js';

const site = process.argv[2] ?? 'https://swiftroute-quickquote.vercel.app';
const SAYS_WEEKDAY = ['c3', 'c5']; // "Saturday", "Friday". The others say tomorrow or asap.
const today = todayInUAE();
const results = {};

for (const { id, messages } of CONVERSATIONS) {
  const res = await fetch(`${site}/api/parse`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }),
  });
  const { ok, fields, model, reason } = await res.json();
  if (!ok) throw new Error(`${id} failed: ${reason}. Nothing was saved.`);
  const { date, missing, ...rest } = fields;
  // Store the day relative to today, otherwise the samples would go out of date.
  const day = SAYS_WEEKDAY.includes(id) ? { weekday: weekday(date) } : { inDays: daysBetween(today, date) };
  results[id] = { model, ...rest, ...day };
}
await writeFile(new URL('../public/js/samples.json', import.meta.url), `${JSON.stringify(results, null, 2)}\n`);
console.log(JSON.stringify(results));
