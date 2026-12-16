// Rule-based parser. Runs in the browser, so it works with no internet.
// The LLM endpoint returns exactly the same shape:
// { from, to, date, slot, items: [{type, qty}], otherItems: [], unclearQty: [], fragile, missing: [] }

import { CITIES, ITEMS, SLOTS } from './data.js';
import { addDays, isValidDate, weekday } from './dates.js';

const ITEM_WORDS = {
  document: 'documents?|docs?|papers|paperwork|envelopes?|letters?|passports?',
  parcel: 'parcels?|parcles?|packages?|packets?|pkgs?',
  box: 'box|boxes|boxs|bxs?|cartons?|cartns?|cartoons|ctns?|crates?',
  TV: 'tvs?|televisions?|telly|tellies',
  'washing machine': 'wash(?:ing|ng|in) ?machines?|washers?',
  fridge: 'fridges?|frid?ges?|refrigerators?|refridgerators?|freezers?',
  sofa: 'sofas?|couch|couches|settees?',
  bed: 'beds?(?! ?(?:room|apartment|flat|villa))',
};

// Common things people move that have no price yet. Staff must see these,
// otherwise the quote would silently leave them out.
const UNPRICED = 'pianos?|wardrobes?|cupboards?|(?:dining |coffee )?tables?|desks?|chairs?|dishwashers?|ovens?|cookers?|microwaves?|bicycles?|motorbikes?|treadmills?|mattress(?:es)?|carpets?|rugs?|mirrors?|paintings?|suitcases?|acs?|air conditioners?|plants?';

const PLACES = {
  Dubai: 'dubai marina|dubai|dxb|dubia|duabi|deira|business bay|bur dubai|downtown|marina|jlt|jvc|al quoz|jumeirah|al barsha|jebel ali',
  'Abu Dhabi': 'abu ?dh?abi|auh|^ad$|ad(?= to\\b| ?[->→])|(?<=(?:to|from|frm|dubai|dxb|sharjah|shj|[:>→-]) ?)ad|mussafah|khalifa city|yas island|al reem',
  Sharjah: 'sharjah|sharja|sharjha|shj|al majaz|al qasimia',
  'Al Ain': 'al ?ain',
  Ajman: 'ajman',
  'Ras Al Khaimah': 'ras al khaimah|rak',
  Fujairah: 'fujairah',
  'Umm Al Quwain': 'umm al quwain|uaq',
  Oman: 'oman|muscat',
  Qatar: 'qatar|doha',
  'Saudi Arabia': 'saudi(?: arabia)?|riyadh|jeddah|ksa',
};

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, couple: 2 };
const NUM = `\\d{1,3}|${Object.keys(NUMBERS).join('|')}`;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sun(?:day)?', 'mon(?:day)?', 'tue(?:s|sday)?', 'wed(?:nesday)?', 'thu(?:r|rs|rsday)?', 'fri(?:day)?', 'sat(?:urday)?'];

const toNumber = (w) => NUMBERS[w] ?? Number(w);

function findAll(text, dictionary) {
  const found = [];
  for (const [name, words] of Object.entries(dictionary)) {
    for (const m of text.matchAll(new RegExp(`\\b(?:${words})\\b`, 'g'))) {
      found.push({ name, start: m.index, end: m.index + m[0].length, word: m[0] });
    }
  }
  // Left to right, longest first, dropping overlaps ("dubai marina" beats "marina").
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  let end = -1;
  return found.filter((f) => (f.start < end ? false : ((end = f.end), true)));
}

function parseItems(text) {
  // Sizes look like quantities: "2 seater sofa", "55 inch tv", "5kg parcel", "9am".
  const clean = text
    .replace(/\bhalf (?:a )?dozen\b/g, '6')
    .replace(/\b(?:(\d+|an?) )?dozen\b/g, (_, n) => String((Number(n) || 1) * 12))
    .replace(/\b\d+(?:\.\d+)?[ -]?(?:seaters?|inch(?:es)?|"|kgs?|cm|m|am|pm|door)(?![a-z])/g, ' ');
  const items = new Map();
  const vague = []; // "some boxes": plural, but no number given
  const removed = [];
  const matches = findAll(clean, ITEM_WORDS);
  let prevEnd = 0;
  for (const m of matches) {
    const gap = clean.slice(prevEnd, m.start);
    prevEnd = m.end;
    const before = gap.match(new RegExp(`\\b(${NUM})\\s*(?:x\\s*|\\*\\s*)?((?:[a-z-]+\\s+){0,2})$`));
    const after = clean.slice(m.end).match(/^\s*(?:(?:x|\*|:)\s*(\d{1,3})\b|(\d{1,3})(?=\s*(?:[,;&+\n]|and\b|$)))/);
    let qty = null;
    if (before && !/\b(and|to|from|with|plus|or|for|in|at|on)\b/.test(before[2])) qty = toNumber(before[1]);
    else if (after) qty = Number(after[1] ?? after[2]);
    else if (/\b(?:no|not|without|cancel|remove|forget)\s+(?:the |any |my )?$/.test(gap)) {
      removed.push(m.name);
      continue;
    }
    const seen = items.get(m.name);
    if (qty) items.set(m.name, (seen ?? 0) + qty);
    else if (seen === undefined) {
      items.set(m.name, null); // mentioned, no number
      if (/s$/.test(m.word)) vague.push(m.name);
    }
  }
  const others = findAll(clean, { other: UNPRICED }).map((m) => m.word);
  return { items, removed, others, vague: vague.filter((t) => items.get(t) === null) };
}

const FILLER = '(?:(?:the|my|our|an?|office|home|house|villa|flat|apartment|warehouse|shop|in|at|near)\\s+)*';
const ROLE = new RegExp(`(?:^|[^a-z0-9])(from|frm|fm|pick ?up|collect(?:ion)?|to|2|drop ?off|deliver(?:y)?)\\s*[:\\-]?\\s*${FILLER}$`);

function parseRoute(text, state) {
  const mentions = [];
  let prevEnd = 0;
  for (const m of findAll(text, PLACES)) {
    const gap = text.slice(prevEnd, m.start);
    const prev = mentions.at(-1);
    prevEnd = m.end;
    if (prev && prev.name === m.name && /^[\s,]*(?:in )?$/.test(gap)) continue; // "Deira, Dubai"
    let role = null;
    const r = gap.match(ROLE);
    if (r) role = /^(from|frm|fm|pick|coll)/.test(r[1]) ? 'from' : 'to';
    else if (prev && /^\s*(?:-+>?|→|>)\s*$/.test(gap)) role = 'to'; // "Dubai - Sharjah"
    else if (/\b(?:within|inside|around)\s+$/.test(gap)) role = 'both';
    mentions.push({ name: m.name, role });
  }
  if (!mentions.length) return;

  const both = mentions.find((m) => m.role === 'both');
  if (both) { state.from = state.to = both.name; return; }

  const from = mentions.findLast((m) => m.role === 'from')?.name;
  const to = mentions.findLast((m) => m.role === 'to')?.name;
  const loose = mentions.filter((m) => !m.role).map((m) => m.name);
  if (from) state.from = from;
  if (to) state.to = to;
  if (!from && loose.length && (to || loose.length > 1 || !state.from)) state.from = loose.shift();
  if (!to && loose.length && (from || !state.to)) state.to = loose.shift();
}

function parseDate(text, today) {
  const build = (day, month) => {
    const year = Number(today.slice(0, 4));
    for (const y of [year, year + 1]) {
      const iso = `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (isValidDate(iso) && iso >= today) return iso;
    }
    return null;
  };
  const month = `(${MONTHS.join('|')})[a-z]*`;
  let m;
  if ((m = text.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${month}\\b`)))) return build(+m[1], MONTHS.indexOf(m[2]) + 1);
  if ((m = text.match(new RegExp(`\\b${month} (\\d{1,2})(?:st|nd|rd|th)?\\b`)))) return build(+m[2], MONTHS.indexOf(m[1]) + 1);
  if ((m = text.match(/\b(\d{1,2})\/(\d{1,2})\b/)) && m[0] !== '24/7') return build(+m[1], +m[2]);
  if (/\bday after (?:tomorrow|tmrw?|tmw)\b/.test(text)) return addDays(today, 2);
  if (/\b(?:tomorrow|tommorow|tommorrow|tomorow|tmrw?|tmw|tomo|2moro)\b/.test(text)) return addDays(today, 1);
  for (let d = 0; d < 7; d++) {
    if (new RegExp(`\\b${DAYS[d]}\\b`).test(text)) {
      // "Saturday" said on a Saturday means next Saturday; same-day people say "today".
      return addDays(today, (d - weekday(today) + 7) % 7 || 7);
    }
  }
  if (/\b(?:today|tonight|asap|urgent(?:ly)?|same[ -]?day|right now|immediately|right away)\b/.test(text)) return today;
  return null;
}

function parseSlot(text) {
  const t = text.replace(/\bgood (?:morning|afternoon|evening)\b/g, ' '); // a greeting, not a time
  if (/\b(?:morning|mrng|mornin|before noon)\b|\b\d{1,2}(?::\d\d)? ?am\b/.test(t)) return 'morning';
  if (/\b(?:afternoon|aftrnoon|noon)\b|\b(?:12|[1-5])(?::\d\d)? ?pm\b/.test(t)) return 'afternoon';
  if (/\b(?:evening|evng|tonight|night)\b|\b(?:[6-9]|1[01])(?::\d\d)? ?pm\b/.test(t)) return 'evening';
  return null;
}

export function findMissing(f) {
  const missing = [];
  if (!f.date) missing.push('date');
  if (!f.items.length) missing.push('items');
  if (!f.from) missing.push('from');
  if (!f.to) missing.push('to');
  return missing;
}

// Reads every customer message in order. Later messages override earlier ones.
export function parseConversation(messages, today) {
  const state = { from: null, to: null, date: null, slot: null, fragile: false };
  let items = new Map();
  let others = [];
  const unclear = new Set();
  for (const msg of messages) {
    if (msg.from !== 'customer') continue;
    const text = msg.text.toLowerCase().replace(/[’']/g, '');
    const found = parseItems(text);
    // A filled-in booking template is the full list, so it replaces earlier guesses.
    if (/\bitems?\s*:/.test(text) && (found.items.size || found.others.length)) {
      items = new Map();
      others = [];
      unclear.clear();
    }
    for (const [type, qty] of found.items) {
      if (qty) unclear.delete(type);
      else if (!items.has(type) && found.vague.includes(type)) unclear.add(type);
      if (qty || !items.has(type)) items.set(type, qty ?? 1);
    }
    found.removed.forEach((type) => items.delete(type));
    others.push(...found.others);
    parseRoute(text, state);
    state.date = parseDate(text, today) ?? state.date;
    state.slot = parseSlot(text) ?? state.slot;
    if (/\b(?:not|isnt|arent|nothing) fragile\b/.test(text)) state.fragile = false;
    else if (/\b(?:fragile|glass|breakable|delicate|handle with care)\b/.test(text)) state.fragile = true;
  }
  return normalise({ ...state, items: [...items].map(([type, qty]) => ({ type, qty })), otherItems: others, unclearQty: [...unclear] }, today);
}

// One gate for both parsers: anything outside the known shape is dropped.
export function normalise(raw, today) {
  const place = (p) => {
    if (typeof p !== 'string' || !p.trim()) return null;
    const name = p.trim().slice(0, 40);
    // An LLM sometimes returns "Business Bay" instead of Dubai, so use the same place list as the rules.
    return CITIES.find((c) => c.toLowerCase() === name.toLowerCase())
      ?? findAll(name.toLowerCase(), PLACES).at(-1)?.name ?? name;
  };
  const counts = new Map();
  for (const it of Array.isArray(raw?.items) ? raw.items : []) {
    const type = Object.keys(ITEMS).find((k) => k.toLowerCase() === String(it?.type).toLowerCase());
    const qty = Math.min(999, Math.floor(Number(it?.qty ?? 1)));
    if (type && qty >= 1) counts.set(type, (counts.get(type) ?? 0) + qty);
  }
  const other = (Array.isArray(raw?.otherItems) ? raw.otherItems : [])
    .filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim().slice(0, 40));
  // An LLM sometimes files a priced item ("box") under otherItems.
  const priced = (s) => Object.keys(ITEMS).find((k) => [k, ITEMS[k].plural].some((w) => w.toLowerCase() === s.toLowerCase()));
  for (const s of other) if (priced(s) && !counts.has(priced(s))) counts.set(priced(s), 1);
  // It may also list "some boxes" only as unclear. Never lose an item: count it as 1 and flag it.
  const unclear = (Array.isArray(raw?.unclearQty) ? raw.unclearQty : []).filter((t) => Object.hasOwn(ITEMS, t));
  for (const t of unclear) if (!counts.has(t)) counts.set(t, 1);
  const f = {
    from: place(raw?.from),
    to: place(raw?.to),
    date: isValidDate(raw?.date) && raw.date >= today ? raw.date : null,
    slot: SLOTS.includes(raw?.slot) ? raw.slot : null,
    items: [...counts].map(([type, qty]) => ({ type, qty })),
    otherItems: [...new Set(other.filter((s) => !priced(s)))].slice(0, 10),
    unclearQty: [...new Set(unclear)],
    fragile: raw?.fragile === true,
  };
  return { ...f, missing: findMissing(f) };
}

// The rules double-check the AI. It reads odd wording better, but it can get a
// weekday wrong, drop an item or miss a correction, and the rules rarely do.
export function crossCheck(ai, messages, today) {
  const rules = parseConversation(messages, today);
  const customer = messages.filter((m) => m.from === 'customer');
  const reply = customer.length > 1 ? parseConversation(customer.slice(-1), today) : null;
  const newRoute = reply?.from && reply?.to ? reply : null; // the latest reply states a full route
  const lost = rules.items.filter((r) => !ai.items.some((i) => i.type === r.type));
  return normalise({
    ...ai,
    from: newRoute?.from ?? ai.from ?? rules.from,
    to: newRoute?.to ?? ai.to ?? rules.to,
    date: rules.date ?? ai.date,
    slot: ai.slot ?? rules.slot,
    items: [...ai.items, ...lost],
    unclearQty: [...ai.unclearQty, ...rules.unclearQty.filter((t) => lost.some((i) => i.type === t))],
  }, today);
}
