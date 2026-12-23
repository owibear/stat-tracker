// Calendar dates are "YYYY-MM-DD" strings, which sort correctly and carry no time zone.

const pad = (n) => String(n).padStart(2, '0');
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12

export function makeDate(y, m, d) {
  if (!(y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m))) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
export function isDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  return !!m && makeDate(+m[1], +m[2], +m[3]) === s;
}
export function today() {
  const n = new Date();
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
}
const toUtc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const fromUtc = (t) => new Date(t).toISOString().slice(0, 10);

export const addDays = (s, n) => fromUtc(toUtc(s) + n * 86400000);
export const diffDays = (a, b) => Math.round((toUtc(b) - toUtc(a)) / 86400000);

/** Adds months, clamping to the last day: Mar 31 minus one month is Feb 28 or 29. */
export function addMonths(s, n) {
  const total = +s.slice(0, 4) * 12 + (+s.slice(5, 7) - 1) + n;
  const y = Math.floor(total / 12), m = (total % 12) + 1;
  return `${y}-${pad(m)}-${pad(Math.min(+s.slice(8, 10), daysInMonth(y, m)))}`;
}
export const monthKey = (s) => s.slice(0, 7);
export const startOfMonth = (s) => `${s.slice(0, 7)}-01`;
export const endOfMonth = (s) => `${s.slice(0, 7)}-${pad(daysInMonth(+s.slice(0, 4), +s.slice(5, 7)))}`;
export const minDate = (a, b) => (a < b ? a : b);
export const maxDate = (a, b) => (a > b ? a : b);

export const inRangeSafe = (d, { from, to }) => d >= from && d <= to;

export function monthsBetween(from, to) {
  const out = [];
  for (let m = startOfMonth(from); m <= to; m = addMonths(m, 1)) out.push(monthKey(m));
  return out;
}
export function daysBetween(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export const formatDate = (s) => (s ? `${MONTHS[+s.slice(5, 7) - 1]} ${+s.slice(8, 10)}, ${s.slice(0, 4)}` : '—');
export const formatDay = (s) => `${MONTHS[+s.slice(5, 7) - 1]} ${+s.slice(8, 10)}`;
export const formatMonth = (key) => `${MONTHS[+key.slice(5, 7) - 1]} ${key.slice(0, 4)}`;
export const formatMonthShort = (key) => `${MONTHS[+key.slice(5, 7) - 1]} ’${key.slice(2, 4)}`;

/** A period in as few words as it needs: "Nov 1 to 22", "Nov 2026", "Oct 1 to Dec 22". The year appears unless it is this one. */
export function formatPeriod({ from, to }, now = today()) {
  const other = from.slice(0, 4) !== now.slice(0, 4) || to.slice(0, 4) !== now.slice(0, 4), year = other ? `, ${to.slice(0, 4)}` : '';
  if (from === to) return `${formatDay(from)}${year}`;
  if (from === startOfMonth(from) && to === endOfMonth(from)) return formatMonth(from);
  if (monthKey(from) === monthKey(to)) return `${formatDay(from)} to ${+to.slice(8, 10)}${year}`;
  return from.slice(0, 4) !== to.slice(0, 4) ? `${formatDate(from)} to ${formatDate(to)}` : `${formatDay(from)} to ${formatDay(to)}${year}`;
}

export const RANGE_PRESETS = [
  ['this_month', 'This month'], ['last_month', 'Last month'], ['last_3', 'Last 3 months'],
  ['last_6', 'Last 6 months'], ['this_year', 'This year'], ['all', 'All time'], ['custom', 'Custom'],
];

/**
 * Turns a preset into real dates, plus the previous equivalent period.
 * Running periods compare like with like: Dec 1-22 is compared with Nov 1-22, not all of November.
 * "Last 3/6 months" means the current month to date plus the months before it.
 * @param {string} preset
 * @param {{now?: string, first?: string|null, from?: string, to?: string}} opts first = earliest recorded date
 */
export function resolveRange(preset, { now = today(), first = null, from, to } = {}) {
  const month0 = startOfMonth(now);
  const running = (start, back) => ({ from: start, to: now, prev: { from: addMonths(start, -back), to: addMonths(now, -back) } });
  switch (preset) {
    case 'last_month': {
      const start = addMonths(month0, -1), before = addMonths(month0, -2);
      return { from: start, to: endOfMonth(start), prev: { from: before, to: endOfMonth(before) } };
    }
    case 'last_3': return running(addMonths(month0, -2), 3);
    case 'last_6': return running(addMonths(month0, -5), 6);
    case 'this_year': return running(`${now.slice(0, 4)}-01-01`, 12);
    case 'all': return { from: first && first < now ? first : month0, to: now, prev: null };
    case 'custom': {
      if (!isDate(from) || !isDate(to) || from > to) return resolveRange('this_month', { now });
      // Whole calendar months are compared with the same number of whole months before them.
      if (from === startOfMonth(from) && to === endOfMonth(to)) return { from, to, prev: { from: addMonths(from, -monthsBetween(from, to).length), to: addDays(from, -1) } };
      const len = diffDays(from, to) + 1;
      return { from, to, prev: { from: addDays(from, -len), to: addDays(from, -1) } };
    }
    default: return running(month0, 1);
  }
}

const MONTH_NAMES = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };

export const DATE_FORMATS = [
  ['YMD', 'YYYY-MM-DD'], ['MDY', 'MM/DD/YYYY'], ['DMY', 'DD/MM/YYYY'], ['COMPACT', 'YYYYMMDD'], ['TEXT', 'Dec 22, 2026 or 22 Dec 2026'],
];

/** Parses one date in a known format; null when it does not fit. */
export function parseDate(text, format) {
  const s = String(text ?? '').trim().replace(/[T ]\d{1,2}:\d{2}.*$/, '');
  const year = (y) => (y.length === 2 ? 2000 + +y : +y);
  let m;
  switch (format) {
    case 'YMD': m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s); return m && makeDate(+m[1], +m[2], +m[3]);
    case 'MDY': m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(s); return m && makeDate(year(m[3]), +m[1], +m[2]);
    case 'DMY': m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(s); return m && makeDate(year(m[3]), +m[2], +m[1]);
    case 'COMPACT': m = /^(\d{4})(\d{2})(\d{2})$/.exec(s); return m && makeDate(+m[1], +m[2], +m[3]);
    case 'TEXT': {
      m = /^([A-Za-z]+)\.?[ -](\d{1,2}),?[ -](\d{4}|\d{2})$/.exec(s);
      if (m && MONTH_NAMES[m[1].toLowerCase()]) return makeDate(year(m[3]), MONTH_NAMES[m[1].toLowerCase()], +m[2]);
      m = /^(\d{1,2})[ -]([A-Za-z]+)\.?,?[ -](\d{4}|\d{2})$/.exec(s);
      return m && MONTH_NAMES[m[2].toLowerCase()] ? makeDate(year(m[3]), MONTH_NAMES[m[2].toLowerCase()], +m[1]) : null;
    }
    default: return null;
  }
}

/**
 * Finds the format that reads every value in a column.
 * `ambiguous` is true when day/month order cannot be told apart (every day is 12 or less).
 */
export function detectDateFormat(values) {
  const vals = values.map((v) => String(v ?? '').trim()).filter(Boolean);
  if (!vals.length) return { format: null, ambiguous: false };
  const fits = DATE_FORMATS.map(([f]) => f).filter((f) => vals.every((v) => parseDate(v, f)));
  return { format: fits[0] || null, ambiguous: fits.includes('MDY') && fits.includes('DMY') };
}
