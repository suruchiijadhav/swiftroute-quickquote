// Dates are plain YYYY-MM-DD strings. "Today" is always today in the UAE,
// wherever the person opening the demo happens to be.

const DAY = 86400000;
const toUTC = (iso) => Date.parse(`${iso}T00:00:00Z`);

export const todayInUAE = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);

export const addDays = (iso, n) => new Date(toUTC(iso) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / DAY);
export const weekday = (iso) => new Date(toUTC(iso)).getUTCDay();

export function isValidDate(iso) {
  return typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso)
    && !Number.isNaN(toUTC(iso)) && addDays(iso, 0) === iso;
}

export function dayLabel(iso, today) {
  const diff = daysBetween(today, iso);
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC',
  }).format(new Date(toUTC(iso)));
}
