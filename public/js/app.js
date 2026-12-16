import { CITIES, CONVERSATIONS, ITEMS, SLOTS, TEMPLATE } from './data.js';
import { addDays, dayLabel, todayInUAE, weekday } from './dates.js';
import { findMissing, normalise, parseConversation } from './parser.js';
import { checkAvailability, outOfArea, outOfAreaMessage, priceQuote, quoteMessage } from './pricing.js';

const $ = (id) => document.getElementById(id);
const today = todayInUAE;
const SHOW_RULES_AFTER_MS = 5000; // staff never wait longer than this for a quote
const LLM_TIMEOUT_MS = 14000; // a late AI answer can still replace it until here

const OUTAGE = 'Internet is down, so the built-in rules read this message.';
const BUSY = 'AI is busy right now, so the built-in rules quoted this. Pricing is identical either way.';
const SAVED = 'Saved AI result for this sample. Your own messages are read live.';
const STATUS_CLASS = { New: 'new', 'Needs info': 'warn', 'Out of area': 'bad', Quoted: '', Approved: 'ok' };

// fields: current (editable) values. null means the thread needs parsing.
const convs = CONVERSATIONS.map((c) => ({ ...c, messages: [...c.messages], status: 'New', fields: null, run: 0 }));
// Real AI results for the sample conversations, saved by scripts/save-samples.js.
const samples = await fetch('js/samples.json').then((res) => res.json()).catch(() => ({}));
let current = convs[0];
let guests = 0;

// Text always goes in as text nodes, so customer messages can never inject HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

/* ---------- parsing ---------- */

// Only an untouched sample uses its saved result. Once a customer reply is added, the AI reads it live.
function savedResult(conv) {
  const s = samples[conv.id];
  const sample = CONVERSATIONS.find((c) => c.id === conv.id);
  const replies = (c) => c.messages.filter((m) => m.from === 'customer').length;
  if (!s || !sample || replies(conv) !== replies(sample)) return null;
  const now = today();
  const date = addDays(now, s.inDays ?? ((s.weekday - weekday(now) + 7) % 7 || 7));
  return normalise({ ...s, date }, now);
}

async function askLLM(conv) {
  if ($('outage').checked || !navigator.onLine) return { reason: 'outage' };
  const saved = savedResult(conv);
  if (saved) return { fields: saved, saved: true };
  try {
    const res = await fetch('/api/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: conv.messages.map(({ from, text }) => ({ from, text })) }),
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    });
    const data = await res.json();
    return data.ok ? { fields: data.fields } : { reason: 'busy' };
  } catch {
    return { reason: 'busy' };
  }
}

async function parse(conv) {
  const run = ++conv.run; // a newer reply or an outage switch makes this run stale
  Object.assign(conv, { fields: null, approved: null, edited: false, movedFrom: null });
  if (conv === current) renderQuote();
  const answer = askLLM(conv);
  const slow = new Promise((resolve) => { setTimeout(resolve, SHOW_RULES_AFTER_MS, { reason: 'slow' }); });
  const first = await Promise.race([answer, slow]);
  if (run !== conv.run) return;
  show(conv, first);
  if (first.reason !== 'slow') return;

  const late = await answer;
  if (run !== conv.run) return;
  // Do not pull the form out from under someone who is using it.
  const busy = conv === current && document.activeElement?.closest('.fields');
  show(conv, busy ? { reason: 'busy' } : late, busy);
}

function show(conv, { fields, reason, saved }, keepForm = false) {
  conv.fields = fields ?? (keepForm ? conv.fields : parseConversation(conv.messages, today()));
  conv.source = fields ? 'ai' : 'rules';
  conv.reason = fields ? (saved ? SAVED : null) : reason === 'outage' ? OUTAGE : BUSY;
  conv.waiting = reason === 'slow';
  conv.canRetry = reason === 'busy';
  updateStatus(conv);
  if (conv === current && !keepForm) {
    renderQuote();
    $('live').textContent = `${conv.name}: ${conv.status}`;
  }
}

// Once staff edit or approve, a late AI answer must not change the quote.
function settle(conv) {
  if (!conv.waiting) return;
  conv.run += 1;
  conv.waiting = false;
}

function stateOf(f) {
  if (outOfArea(f).length) return 'out';
  if (f.otherItems.length && !f.items.length) return 'manual';
  return findMissing(f).length ? 'missing' : 'quote';
}

function updateStatus(conv) {
  conv.status = conv.approved ? 'Approved' : { out: 'Out of area', quote: 'Quoted' }[stateOf(conv.fields)] ?? 'Needs info';
  renderList();
}

/* ---------- inbox and chat ---------- */

function renderList() {
  const focused = document.activeElement?.dataset?.conv;
  $('list').replaceChildren(...convs.map((c) => {
    const last = c.messages.at(-1);
    const button = el('button', { type: 'button', onclick: () => open(c, true) },
      el('span', { className: 'who', textContent: c.name }),
      el('span', { className: 'time', textContent: last.time }),
      el('span', { className: 'preview', textContent: last.text }),
      el('span', { className: `badge ${STATUS_CLASS[c.status]}`, textContent: c.status }));
    button.dataset.conv = c.id;
    if (c === current) button.setAttribute('aria-current', 'true');
    return el('li', {}, button);
  }));
  if (focused) $('list').querySelector(`[data-conv="${focused}"]`)?.focus();
}

function renderThread() {
  $('chat-name').textContent = current.name;
  $('thread').replaceChildren(...current.messages.map((m) =>
    el('div', { className: `msg ${m.from}` },
      el('small', { textContent: `${m.from === 'staff' ? 'SwiftRoute' : current.name}, ${m.time}` }), m.text)));
  $('thread').scrollTop = $('thread').scrollHeight;
}

function open(conv, scroll = false) {
  if (conv !== current) $('reply-text').value = '';
  current = conv;
  renderList();
  renderThread();
  if (conv.fields) renderQuote();
  else parse(conv);
  if (scroll && matchMedia('(max-width: 720px)').matches) $('chat').scrollIntoView();
}

const clock = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' });

function addMessage(conv, from, text) {
  conv.messages.push({ from, text, time: clock() });
  renderList();
  if (conv === current) renderThread();
}

/* ---------- quote card ---------- */

function renderQuote() {
  const conv = current;
  const f = conv.fields;
  if (!f) {
    $('quote').replaceChildren(el('p', { textContent: 'Reading the conversation…' }));
    return;
  }
  const badges = el('div', { className: 'badges' },
    el('span', { className: `badge ${conv.source === 'ai' ? 'new' : 'warn'}`, textContent: conv.source === 'ai' ? 'AI parsed' : 'Offline estimate' }),
    conv.edited ? el('span', { className: 'badge', textContent: 'Edited by staff' }) : null);
  $('quote').replaceChildren(
    el('div', { className: 'quote-head' }, el('h2', { textContent: 'Quote' }), badges,
      conv.reason ? el('p', { className: 'why', textContent: conv.reason }) : null,
      conv.canRetry && !conv.edited && !conv.approved
        ? el('button', { type: 'button', className: 'quiet retry', textContent: 'Try AI again', onclick: () => parse(conv) }) : null),
    renderFields(conv),
    renderResult(conv));
}

// Any staff edit reprices at once and withdraws an earlier approval.
function edit(conv, change, focusKey) {
  settle(conv);
  Object.assign(conv.fields, change);
  Object.assign(conv, { edited: true, approved: null, movedFrom: null });
  updateStatus(conv);
  renderQuote();
  if (focusKey) $('quote').querySelector(`[data-key="${focusKey}"]`)?.focus();
}

function select(conv, key, label, options, blank) {
  const value = conv.fields[key];
  const input = el('select', { onchange: (e) => edit(conv, { [key]: e.target.value || null }, key) },
    new Option(blank, ''), ...options.map((o) => new Option(o[0].toUpperCase() + o.slice(1), o)));
  input.value = value ?? '';
  return field(label, input, key, key !== 'slot' && !value);
}

function field(label, input, key, needed) {
  input.dataset.key = key;
  if (needed) input.className = 'need';
  return el('label', {}, el('span', { textContent: label }), input);
}

function renderFields(conv) {
  const f = conv.fields;
  const places = [...CITIES, ...new Set(outOfArea(f))];
  const date = el('input', {
    type: 'date', min: today(), value: f.date ?? '',
    onchange: (e) => edit(conv, { date: e.target.value >= today() ? e.target.value : null }, 'date'),
  });
  const setItems = (items, unclearQty, key) => edit(conv, { items, unclearQty }, key);
  const rows = f.items.map((item, i) => {
    const qty = el('input', {
      type: 'number', min: 1, max: 999, value: item.qty,
      onchange: (e) => {
        const n = Math.min(999, Math.max(1, Math.floor(Number(e.target.value)) || 1));
        setItems(f.items.map((x, j) => (j === i ? { ...x, qty: n } : x)), f.unclearQty.filter((t) => t !== item.type), `qty-${item.type}`);
      },
    });
    qty.dataset.key = `qty-${item.type}`;
    qty.setAttribute('aria-label', `Quantity of ${ITEMS[item.type].plural}`);
    const remove = el('button', {
      type: 'button', className: 'quiet', textContent: 'Remove',
      onclick: () => setItems(f.items.filter((_, j) => j !== i), f.unclearQty.filter((t) => t !== item.type), 'add'),
    });
    remove.setAttribute('aria-label', `Remove ${item.type}`);
    return el('div', { className: 'item' }, qty, el('span', { textContent: item.qty === 1 ? item.type : ITEMS[item.type].plural }), remove);
  });
  const add = el('select', {
    className: f.items.length ? '' : 'need',
    onchange: (e) => setItems([...f.items, { type: e.target.value, qty: 1 }], f.unclearQty, `qty-${e.target.value}`),
  }, new Option('Add an item…', ''), ...Object.keys(ITEMS).filter((t) => !f.items.some((i) => i.type === t)).map((t) => new Option(t, t)));
  add.dataset.key = 'add';
  add.setAttribute('aria-label', 'Add an item');

  const fragile = el('input', { type: 'checkbox', checked: f.fragile, onchange: (e) => edit(conv, { fragile: e.target.checked }, 'fragile') });
  fragile.dataset.key = 'fragile';
  return el('div', { className: 'fields' },
    select(conv, 'from', 'From', places, 'Not given'),
    select(conv, 'to', 'To', places, 'Not given'),
    field('Date', date, 'date', !f.date),
    select(conv, 'slot', 'Time', SLOTS, 'Any time'),
    el('div', { className: 'items' }, el('span', { textContent: 'Items' }), ...rows, rows.length === Object.keys(ITEMS).length ? null : add),
    el('label', { className: 'check' }, fragile, 'Fragile'));
}

const note = (text, ok) => el('p', { className: `note ${ok ? 'ok' : ''}`, textContent: text });

function renderResult(conv) {
  const f = conv.fields;
  const box = el('div', { className: 'result' });
  const state = stateOf(f);
  const firstName = conv.guest ? 'there' : conv.name.split(' ')[0];

  if (f.otherItems.length && state !== 'out') box.append(note(`Not in the price list: ${f.otherItems.join(', ')}. ${state === 'quote' ? 'The total below does not include it.' : 'Price this by hand.'}`));
  if (state === 'manual') return box;
  if (state === 'out') {
    box.append(note(`${outOfArea(f).join(' and ')} is outside the service area, so there is no quote. Send a polite reply instead.`),
      ...outgoing(conv, outOfAreaMessage(firstName, f)));
    return box;
  }
  if (state === 'missing') {
    const names = { date: 'date', items: 'items', from: 'pickup city', to: 'delivery city' };
    box.append(note(`Missing: ${findMissing(f).map((k) => names[k]).join(', ')}. Send the booking template, or fill in the details above.`),
      ...outgoing(conv, TEMPLATE));
    return box;
  }

  const q = priceQuote(f, today());
  const free = checkAvailability(f, today());
  if (f.unclearQty.length) box.append(note(`The customer did not say how many ${f.unclearQty.map((t) => ITEMS[t].plural).join(' or ')}. Priced as 1, please check.`));
  const lines = el('dl', { className: 'lines' });
  const line = (label, amount, cls = '') => lines.append(
    el('dt', { className: cls, textContent: label }), el('dd', { className: cls, textContent: amount }));
  line('Vehicle', q.vehicle[0].toUpperCase() + q.vehicle.slice(1));
  q.lines.forEach((l) => line(l.label, l.amount));
  line('Total', `AED ${q.total}`, 'total');
  box.append(lines, note(free.text, free.ok));

  if (conv.approved) {
    box.append(...outgoing(conv, conv.approved));
  } else if (free.ok) {
    box.append(el('button', {
      type: 'button', className: 'primary', textContent: 'Approve quote',
      onclick: () => {
        settle(conv);
        conv.approved = quoteMessage(firstName, f, today(), conv.movedFrom);
        updateStatus(conv);
        renderQuote();
        $('quote').querySelector('.actions .primary')?.focus();
      },
    }));
  } else if (free.free.length) {
    box.append(el('div', { className: 'actions' }, ...free.free.map((slot, i) => el('button', {
      type: 'button', className: i ? '' : 'primary', textContent: `Move to ${slot}`,
      onclick: () => {
        const movedFrom = `${dayLabel(f.date, today())} ${f.slot}`;
        edit(conv, { slot });
        conv.movedFrom = movedFrom;
        $('quote').querySelector('.result .primary')?.focus();
      },
    }))));
  }
  return box;
}

// Every outgoing message gets Copy and Open in WhatsApp. Using either logs it in the chat once.
function outgoing(conv, text) {
  const log = () => {
    if (conv.messages.at(-1).text !== text) addMessage(conv, 'staff', text);
  };
  const copy = el('button', { type: 'button', textContent: 'Copy' });
  copy.onclick = async () => {
    const ok = await copyText(text);
    copy.textContent = ok ? 'Copied' : 'Select the text to copy';
    if (ok) log();
    setTimeout(() => { copy.textContent = 'Copy'; }, 1800);
  };
  return [
    el('div', { className: 'out', textContent: text }),
    el('div', { className: 'actions' },
      el('a', {
        className: 'button primary', target: '_blank', rel: 'noopener', textContent: 'Open in WhatsApp',
        href: `https://wa.me/${conv.phone}?text=${encodeURIComponent(text)}`, onclick: log,
      }), copy),
    el('p', { className: 'hint', textContent: 'The phone number is fake, so WhatsApp may say it is not valid.' }),
  ];
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = el('textarea', { value: text, className: 'sr' });
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

/* ---------- events ---------- */

$('reply-form').onsubmit = (e) => {
  e.preventDefault();
  const text = $('reply-text').value.trim();
  if (!text) return;
  $('reply-text').value = '';
  addMessage(current, 'customer', text);
  parse(current);
};

$('try-form').onsubmit = (e) => {
  e.preventDefault();
  const text = $('try-text').value.trim();
  if (!text) return;
  $('try-text').value = '';
  guests += 1;
  const conv = {
    id: `g${guests}`, name: `Your message ${guests}`, guest: true, phone: '971500000001',
    messages: [{ from: 'customer', time: clock(), text }], status: 'New', fields: null, run: 0,
  };
  convs.unshift(conv);
  open(conv, true);
};

// Enter sends, Shift+Enter adds a line.
for (const id of ['reply-text', 'try-text']) {
  $(id).onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.target.form.requestSubmit(); }
  };
}

// Re-read open quotes with the other parser, but keep anything staff edited or approved.
$('outage').onchange = () => {
  $('outage-bar').hidden = !$('outage').checked;
  for (const c of convs) {
    if (c.edited || c.approved) continue;
    c.run += 1;
    c.fields = null;
  }
  open(current);
};

$('howto-close').onclick = () => $('howto').remove();

$('outage').checked = false; // browsers may restore the old switch position on reload
open(current);
