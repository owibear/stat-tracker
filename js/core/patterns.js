// Spending patterns: merchants, repeating bills, unusual purchases, typical months, paydays and work rotations.
// What counts as spending always comes from finance.js. Every pattern here is a fixed rule, written down beside it.

import { CLASSIFICATIONS, SPEND_FILTERS, classify, completeMonths, expenseOf, flows, inRange, spendingByCategory } from './finance.js';
import { addDays, addMonths, diffDays, endOfMonth, minDate, startOfMonth } from './dates.js';
import { normalizeText } from './importer.js';

export function median(list) {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}
const sum = (list, key = 'cents') => list.reduce((s, x) => s + x[key], 0);
const group = (list, keyOf) => { const m = new Map(); for (const x of list) { const k = keyOf(x); if (m.has(k)) m.get(k).push(x); else m.set(k, [x]); } return m; };

/** Every transaction that counts as spending. `cents` is in CAD: purchases are positive, refunds negative. */
export function spending(book, from, to, filter = 'all') {
  const { test } = SPEND_FILTERS[filter], out = [];
  for (const t of book.transactions) {
    if (!inRange(t, from, to)) continue;
    const a = book.accountById.get(t.account_id), category = book.categoryById.get(t.category_id);
    if (!a || !expenseOf(t, a) || !test(t, category)) continue;
    out.push({ t, date: t.txn_date, cents: -book.toBase(t.amount_cents, a.id), category });
  }
  return out;
}
/** Spelling differences in capitals, accents and punctuation don't make a different merchant. */
export const merchantKey = (t) => normalizeText(t.merchant || t.description);
const topOf = (book, c) => (c?.parent_id ? book.categoryById.get(c.parent_id) || c : c);

/* ---------- Breakdowns ---------- */

/** Spending split each of the four ways: fixed or variable, essential or not, and so on. The parts add up to the total. */
export function classSplit(book, from, to) {
  const list = spending(book, from, to);
  return CLASSIFICATIONS.map(([key, yes, no]) => {
    const r = { key, yes, no, yesCents: 0, noCents: 0, unsetCents: 0 };
    for (const x of list) { const v = classify(x.t, key, x.category); r[v === true ? 'yesCents' : v === false ? 'noCents' : 'unsetCents'] += x.cents; }
    return r;
  });
}

/** Spending by merchant, largest first. The rows add up to total expenses. */
export function merchants(book, from, to, prev = null) {
  const before = prev && new Map([...group(spending(book, prev.from, prev.to), (x) => merchantKey(x.t))].map(([k, l]) => [k, sum(l)]));
  return [...group(spending(book, from, to), (x) => merchantKey(x.t))].map(([key, list]) => {
    list.sort((a, b) => (a.date < b.date ? -1 : 1));
    const buys = list.filter((x) => x.cents > 0), last = list[list.length - 1];
    return { key, name: last.t.merchant || last.t.description || 'No merchant name', cents: sum(list), count: buys.length, average: buys.length ? Math.round(sum(buys) / buys.length) : 0, last: last.date, before: before ? before.get(key) || 0 : null };
  }).sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
}

/* ---------- One month against others ---------- */

/** True when records reach back to the first week of a period. Before that, a comparison would only show missing data. */
const known = (book, r) => (book.firstTxn && addDays(book.firstTxn, -6) <= r.from ? r : null);

/** A month beside the month before and the same month a year earlier. A month still running is compared up to the same day. */
export function compareMonth(book, key, now) {
  const from = `${key}-01`, end = endOfMonth(from), cur = { from, to: minDate(end, now) }, running = cur.to < end;
  const back = (n) => { const f = addMonths(from, -n); return known(book, { from: f, to: running ? addMonths(cur.to, -n) : endOfMonth(f) }); };
  const month = back(1), year = back(12), read = (r) => r && new Map(spendingByCategory(book, r.from, r.to).map((c) => [c.id, c]));
  const a = read(cur), b = read(month), c = read(year), ids = new Set([a, b, c].flatMap((m) => (m ? [...m.keys()] : [])));
  const rows = [...ids].map((id) => ({ id, name: (a.get(id) || b?.get(id) || c?.get(id)).name, now: a.get(id)?.cents || 0, month: b && (b.get(id)?.cents || 0), year: c && (c.get(id)?.cents || 0) })).sort((x, y) => y.now - x.now || x.name.localeCompare(y.name));
  const total = (r) => r && flows(book, r.from, r.to).expenses;
  return { cur, running, month, year, rows, total: { now: total(cur), month: total(month), year: total(year) } };
}

/* ---------- Expected and actual ---------- */

/**
 * What each top-level category was expected to cost in a month, beside what it did.
 * The expected amount is the one you set, or else the median of up to six finished months before it. A median ignores
 * a single odd month. `usualByNow` is the median spent by the same day of those months, for judging a month in progress.
 */
export function expectedMonth(book, key, chosen, now) {
  const from = `${key}-01`, end = endOfMonth(from), to = minDate(end, now), running = to < end;
  const before = completeMonths(book, addMonths(from, -6), addDays(from, -1), now);
  const totals = before.map((m) => new Map(spendingByCategory(book, m.from, m.to).map((c) => [c.id, c.cents])));
  const actual = new Map(spendingByCategory(book, from, to).map((c) => [c.id, c.cents]));
  const own = Object.keys(chosen || {}).filter((id) => book.categoryById.has(id));
  const rows = [...new Set([...actual.keys(), ...own, ...totals.flatMap((m) => [...m.keys()])])].map((id) => {
    const typical = before.length ? Math.max(0, median(totals.map((m) => m.get(id) || 0))) : null, set = own.includes(id);
    return { id, name: book.categoryById.get(id)?.name || 'Uncategorized', typical, set, expected: set ? chosen[id] : typical, actual: actual.get(id) || 0 };
  }).filter((r) => r.expected || r.actual || r.set).sort((a, b) => (b.expected || 0) - (a.expected || 0) || b.actual - a.actual || a.name.localeCompare(b.name));
  const day = +to.slice(8, 10);
  return { from, to, running, months: before.length, rows, actual: rows.reduce((s, r) => s + r.actual, 0), expected: rows.some((r) => r.expected != null) ? rows.reduce((s, r) => s + (r.expected || 0), 0) : null,
    usualByNow: running && before.length ? median(before.map((m) => flows(book, m.from, minDate(addDays(m.from, day - 1), m.to)).expenses)) : null };
}

/* ---------- Repeating bills ---------- */

/** name: [days between, days of slack, times a year, days late before it's worth mentioning] */
export const CADENCES = { weekly: ['Weekly', 7, 1, 52, 3], biweekly: ['Every two weeks', 14, 2, 26, 4], monthly: ['Monthly', 30.4, 5, 12, 6], quarterly: ['Every three months', 91, 8, 4, 14], yearly: ['Yearly', 365, 14, 1, 30] };

/** The rhythm of a list of dates, or null. At least three in four gaps have to fit it, so one missed month is forgiven. */
export function cadenceOf(dates) {
  const gaps = dates.slice(1).map((d, i) => diffDays(dates[i], d));
  if (!gaps.length) return null;
  const mid = median(gaps);
  for (const [key, [, days, slack]] of Object.entries(CADENCES)) {
    const fits = (g) => Math.abs(g - days) <= slack;
    if (fits(mid) && dates.length >= (key === 'yearly' ? 2 : 3) && gaps.filter(fits).length >= gaps.length * 0.75) return key;
  }
  return null;
}
function nextDate(cadence, days, last) {
  if (cadence === 'weekly' || cadence === 'biweekly') return addDays(last, CADENCES[cadence][1]);
  // Monthly bills keep their usual day even if the last one was early or late over a weekend.
  const step = { monthly: 1, quarterly: 3, yearly: 12 }[cadence], usual = median(days.map((d) => +d.slice(8, 10)));
  const on = (n) => { const m = startOfMonth(addMonths(startOfMonth(last), n)); return minDate(addDays(m, usual - 1), endOfMonth(m)); };
  return diffDays(last, on(step)) < CADENCES[cadence][1] * 0.6 ? on(step + 1) : on(step);
}

/**
 * Finds bills and subscriptions: the same merchant, at a steady interval, for a similar amount. Amounts count as similar
 * when four in five are within 35% of the median, which allows for utilities but not for groceries. That test is skipped
 * for transactions you marked recurring yourself. A merchant with two subscriptions is split by amount.
 */
export function recurring(book, now, ignored = []) {
  const skip = new Set(ignored), out = [];
  const buys = spending(book, addDays(now, -400), now).filter((x) => x.t.type === 'expense' && merchantKey(x.t));
  for (const [key, all] of group(buys, (x) => merchantKey(x.t))) {
    if (skip.has(key)) continue;
    const read = (list, tight) => {
      const days = [...group(list, (x) => x.date)].map(([date, l]) => ({ date, cents: sum(l) })).sort((a, b) => (a.date < b.date ? -1 : 1));
      const cadence = cadenceOf(days.map((d) => d.date)), mid = median(days.map((d) => d.cents)), limit = tight ? 0.1 : 0.35;
      const steady = days.filter((d) => Math.abs(d.cents - mid) <= mid * limit).length >= days.length * 0.8 || (!tight && list.filter((x) => x.t.is_recurring === true).length * 2 > list.length);
      if (!cadence || !steady) return null;
      const last = days[days.length - 1], prior = days.slice(0, -1).slice(-3).map((d) => d.cents), was = median(prior);
      const [, gap, , perYear, grace] = CADENCES[cadence], next = nextDate(cadence, days.map((d) => d.date), last.date), late = diffDays(next, now);
      const typical = median(days.slice(-3).map((d) => d.cents)), level = prior.every((c) => Math.abs(c - was) <= was * 0.02);
      const changed = level && Math.abs(last.cents - was) >= 100 && Math.abs(last.cents - was) >= was * 0.02;
      const latest = list.reduce((m, x) => (x.date >= m.date ? x : m));
      // After a price change, the new price is what to expect next.
      const expected = changed ? last.cents : typical;
      return { key, name: latest.t.merchant || latest.t.description, category: latest.category, cadence, expected, count: days.length, last: last.date, lastCents: last.cents, next, was: changed ? was : null,
        status: late > Math.max(grace, gap * 0.5) ? 'stopped' : late > grace ? 'late' : 'active', perMonth: Math.round((expected * perYear) / 12), perYear: expected * perYear };
    };
    const whole = read(all, false);
    if (whole) { out.push(whole); continue; }
    const piles = [];
    for (const x of [...all].sort((a, b) => a.cents - b.cents)) { const p = piles[piles.length - 1]; if (p && x.cents <= p[0].cents * 1.1) p.push(x); else piles.push([x]); }
    // Only a pile big enough to be a rhythm of its own counts, so repeat visits at a similar price aren't mistaken for one.
    for (const p of piles) { const r = p.length >= 4 && p.length * 2 >= Math.min(all.length, 24) && read(p, true); if (r) out.push(r); }
  }
  return out.sort((a, b) => (a.next < b.next ? -1 : a.next > b.next ? 1 : b.expected - a.expected));
}

/* ---------- Unusual purchases ---------- */

const spread = (list, mid) => 1.4826 * median(list.map((c) => Math.abs(c - mid)));

/**
 * Purchases that stand out from your own history of up to a year before each one:
 *  - twice: the same merchant, amount and account within two days, for $20 or more
 *  - merchant: well above what you usually spend there, after five or more earlier purchases
 *  - category: far above what a purchase in that category usually costs, after eight or more
 * Each is listed once, for the first reason that applies.
 */
export function unusual(book, from, to, dismissed = []) {
  const skip = new Set(dismissed), out = [];
  const buys = spending(book, addDays(from, -365), to).filter((x) => x.t.type === 'expense' && x.cents > 0).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.t.id < b.t.id ? -1 : 1));
  const byMerchant = group(buys, (x) => merchantKey(x.t)), byCategory = group(buys, (x) => x.t.category_id || '');
  buys.forEach((x, i) => { x.i = i; });
  for (const x of buys) {
    if (x.date < from || skip.has(x.t.id)) continue;
    const key = merchantKey(x.t), since = addDays(x.date, -365), earlier = (l) => l.filter((y) => y.i < x.i && y.date >= since);
    const there = key ? earlier(byMerchant.get(key)) : [];
    const twin = x.cents >= 2000 && there.find((y) => y.cents === x.cents && y.t.account_id === x.t.account_id && diffDays(y.date, x.date) <= 2);
    if (twin) { out.push({ ...x, kind: 'twice', typical: 0, other: twin }); continue; }
    if (there.length >= 5) {
      const mid = median(there.map((y) => y.cents)), limit = Math.max(mid + 3 * spread(there.map((y) => y.cents), mid), mid * 1.6);
      if (x.cents > limit && x.cents - mid >= 2000) out.push({ ...x, kind: 'merchant', typical: mid });
      continue;
    }
    const like = x.t.category_id ? earlier(byCategory.get(x.t.category_id)) : [];
    if (like.length >= 8) {
      const mid = median(like.map((y) => y.cents)), limit = Math.max(mid + 4 * spread(like.map((y) => y.cents), mid), mid * 2.5);
      if (x.cents > limit && x.cents - mid >= 5000) out.push({ ...x, kind: 'category', typical: mid });
    }
  }
  return out.sort((a, b) => b.cents - b.typical - (a.cents - a.typical));
}

/* ---------- Calendar ---------- */

/** Four amounts that split days with spending into five even groups, so one large bill doesn't wash out the rest. */
export function heatSteps(values) {
  const v = values.filter((c) => c > 0).sort((a, b) => a - b);
  return v.length < 5 ? null : [0.2, 0.4, 0.6, 0.8].map((q) => v[Math.floor(q * (v.length - 1))]);
}
export const heatLevel = (cents, steps) => (cents <= 0 ? 0 : !steps ? 3 : 1 + steps.filter((s) => cents > s).length);

/* ---------- Work rotation ---------- */

/** rotation: { start, on, off }. `start` is the first day of any stretch of work; days before it follow the same cycle. */
export const isRotation = (r) => !!(r && /^\d{4}-\d{2}-\d{2}$/.test(r.start || '') && r.on >= 1 && r.off >= 1);
export function isWorkDay(r, date) { const n = r.on + r.off; return ((diffDays(r.start, date) % n) + n) % n < r.on; }

/** Average daily spending on work days and days off, in total and by category. Days without spending count too. */
export function rotationSpending(book, r, from, to, filter = 'all') {
  const side = () => ({ days: 0, cents: 0, count: 0, perDay: 0 }), work = side(), off = side(), cats = new Map();
  for (let d = from; d <= to; d = addDays(d, 1)) (isWorkDay(r, d) ? work : off).days++;
  for (const x of spending(book, from, to, filter)) {
    const on = isWorkDay(r, x.date), s = on ? work : off, c = topOf(book, x.category), id = c?.id || 'none';
    s.cents += x.cents; if (x.cents > 0) s.count++;
    const row = cats.get(id) || cats.set(id, { id, name: c?.name || 'Uncategorized', work: 0, off: 0 }).get(id);
    row[on ? 'work' : 'off'] += x.cents;
  }
  const per = (c, s) => (s.days ? Math.round(c / s.days) : 0);
  work.perDay = per(work.cents, work); off.perDay = per(off.cents, off);
  return { work, off, enough: work.days >= r.on * 2 && off.days >= r.off * 2, categories: [...cats.values()].map((c) => ({ ...c, workPerDay: per(c.work, work), offPerDay: per(c.off, off) })).sort((a, b) => b.work + b.off - a.work - a.off) };
}

/* ---------- Paydays ---------- */

/** Paydays from the scheduled source with the most payments, or from all pay without a source when none has three. */
export function paydays(book, sources, to) {
  const pay = book.transactions.filter((t) => t.type === 'income' && t.txn_date <= to), dates = (l) => [...new Set(l.map((t) => t.txn_date))].sort();
  const lists = sources.filter((s) => s.schedule !== 'irregular').map((s) => dates(pay.filter((t) => t.income_source_id === s.id))).sort((a, b) => b.length - a.length);
  return lists[0]?.length >= 3 ? lists[0] : dates(pay.filter((t) => !t.income_source_id));
}

/**
 * Average spending on payday and each day after it, over complete pay periods of 5 to 35 days.
 * `early` covers payday and the two days after; `later` covers the rest of the period.
 */
export function paydayPattern(book, sources, from, to, filter = 'all') {
  const p = paydays(book, sources, to), periods = p.slice(1).map((next, i) => ({ from: p[i], to: addDays(next, -1), n: diffDays(p[i], next) })).filter((c) => c.from >= from && c.n >= 5 && c.n <= 35);
  if (periods.length < 3) return { periods: periods.length, days: [] };
  const spent = new Map();
  for (const x of spending(book, from, to, filter)) spent.set(x.date, (spent.get(x.date) || 0) + x.cents);
  const length = median(periods.map((c) => c.n)), days = Array.from({ length }, (_, offset) => ({ offset, sum: 0, n: 0 })), part = { early: [0, 0], later: [0, 0] };
  for (const c of periods) for (let k = 0; k < c.n; k++) {
    const v = spent.get(addDays(c.from, k)) || 0, q = part[k < 3 ? 'early' : 'later'];
    q[0] += v; q[1]++;
    if (k < length) { days[k].sum += v; days[k].n++; }
  }
  const avg = ([s, n]) => (n ? Math.round(s / n) : 0);
  return { periods: periods.length, length, from: periods[0].from, to: periods[periods.length - 1].to, days: days.map((d) => ({ offset: d.offset, cents: avg([d.sum, d.n]) })), early: avg(part.early), later: avg(part.later) };
}
