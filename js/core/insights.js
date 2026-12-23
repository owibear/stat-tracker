// What the figures mean, and plain-language explanations of why they changed.
// Everything here is worked out from finance.js by fixed rules. Nothing is estimated and nothing leaves the browser.

import { ACCESSIBILITY, flows, positionAt, spendingByCategory } from './finance.js';
import { addDays } from './dates.js';
import { formatMoney, formatPercent } from './money.js';

/* ---------- Position measures: definition and breakdown ---------- */

export const POSITION = {
  netWorth: { label: 'Total net worth', tone: 'purple', icon: 'networth', good: 'up', text: 'Everything you own minus everything you owe, including money you can’t reach yet.' },
  accessible: { label: 'Accessible wealth', tone: 'teal', icon: 'unlock', good: 'up', text: 'Cash plus investments you could turn into cash before retirement. Debts are not subtracted.' },
  liquid: { label: 'Liquid net worth', tone: 'teal', icon: 'drop', good: 'up', text: 'Accessible wealth after paying off the debts set to count against it. Mortgages are left out unless you include them on the account.' },
  cash: { label: 'Available cash', tone: 'teal', icon: 'wallet', good: 'up', text: 'Money in chequing and savings accounts that you can spend today.' },
  debt: { label: 'Outstanding debt', tone: 'coral', icon: 'card', good: 'down', text: 'Everything you owe on cards, loans and mortgages.' },
  restricted: { label: 'Restricted retirement', tone: 'amber', icon: 'lock', good: 'up', text: 'Pensions and other savings meant for retirement. It counts toward net worth but not accessible wealth.' },
};

/** Colour and icon for each account group, used everywhere that group appears. */
export const GROUPS = {
  cash: { tone: 'teal', icon: 'wallet', text: 'Spend or withdraw today' },
  investment: { tone: 'purple', icon: 'networth', text: 'Can be sold or withdrawn before retirement' },
  non_liquid: { tone: 'slate', icon: 'box', text: 'Would have to be sold first' },
  restricted: { tone: 'amber', icon: 'lock', text: 'Held for retirement' },
  liability: { tone: 'coral', icon: 'card', text: 'What you owe' },
};
const USES = { netWorth: ['cash', 'investment', 'non_liquid', 'restricted', 'liability'], accessible: ['cash', 'investment'], liquid: ['cash', 'investment', 'liability'], cash: ['cash'], debt: ['liability'], restricted: ['restricted'] };

/** The account groups that make up a position measure, down to each account. The parts add up to the measure exactly. */
export function positionParts(book, key, date) {
  const flip = key === 'debt' ? -1 : 1, left = [];
  const groups = USES[key].map((g) => {
    const accounts = [];
    for (const a of book.accounts) {
      const raw = book.balance(a.id, date);
      if (a.accessibility !== g || raw == null) continue;
      const row = { id: a.id, name: a.name, type: a.type, archived: !!a.archived_at, cents: flip * book.toBase(raw, a.id) || 0 };
      if (key === 'liquid' && a.is_liability && !a.counts_against_liquid) left.push(row); else accounts.push(row);
    }
    accounts.sort((x, y) => Math.abs(y.cents) - Math.abs(x.cents));
    return { key: g, label: ACCESSIBILITY[g], accounts, cents: accounts.reduce((s, x) => s + x.cents, 0) };
  }).filter((g) => g.accounts.length);
  return { groups, leftOut: left, total: positionAt(book, date)[key] };
}

/* ---------- Comparing two periods ---------- */

/** Too small to mean anything: under a dollar, or under $25 and also under 1% of what it was. */
export const isNegligible = ({ cents, ratio }) => Math.abs(cents) < 100 || (Math.abs(cents) < 2500 && ratio != null && Math.abs(ratio) < 0.01);
/** Savings rate moves under half a percentage point are treated as unchanged. */
export const isSteadyRate = (now, before) => Math.abs(now - before) < 0.005;
export const formatPoints = (now, before) => `${Math.abs(Math.round((now - before) * 1000) / 10).toFixed(1)} points`;

/** The previous equivalent period, or null when records don't reach back to its first week. */
export const knownPrevious = (book, dates) => (dates.prev && book.firstTxn && addDays(book.firstTxn, -6) <= dates.prev.from ? dates.prev : null);

export function comparePeriods(book, cur, prev) {
  const now = flows(book, cur.from, cur.to), before = flows(book, prev.from, prev.to);
  const a = new Map(spendingByCategory(book, cur.from, cur.to).map((c) => [c.id, c])), b = new Map(spendingByCategory(book, prev.from, prev.to).map((c) => [c.id, c]));
  const categories = [...new Set([...a.keys(), ...b.keys()])]
    .map((id) => { const n = a.get(id)?.cents || 0, p = b.get(id)?.cents || 0; return { id, name: (a.get(id) || b.get(id)).name, now: n, before: p, delta: n - p }; })
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || x.name.localeCompare(y.name));
  return { now, before, categories, delta: now.surplus - before.surplus };
}

const article = (money) => { const g = money.replace('$', '').split(/[,.]/)[0]; return /^8/.test(g) || g === '11' || g === '18' ? 'an' : 'a'; };
const lower = (s) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const join = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

/**
 * Explains a change in surplus. Income going up or a category going down helps it; the reverse hurts it, and those
 * effects add up to the whole change. The biggest effect in the direction of the change is named as the main cause,
 * followed by up to two that pulled the other way, if each was at least a tenth as large.
 */
export function explainSurplus({ now, before, categories, delta }, label) {
  const money = (c) => formatMoney(Math.abs(c));
  const drivers = [{ name: 'income', effect: now.income - before.income, delta: now.income - before.income }, ...categories.map((c) => ({ name: `${lower(c.name)} spending`, effect: -c.delta, delta: c.delta }))].filter((d) => d.effect);
  const ranked = (sign) => drivers.filter((d) => Math.sign(d.effect) === sign).sort((x, y) => Math.abs(y.effect) - Math.abs(x.effect));
  const short = (d) => `${d.delta > 0 ? 'higher' : 'lower'} ${d.name}`;
  const small = isNegligible({ cents: delta, ratio: before.surplus > 0 ? delta / before.surplus : null });

  let headline;
  if (small) headline = `Your ${now.surplus < 0 ? 'shortfall' : 'surplus'} was about the same as in ${label}, at ${money(now.surplus)}.`;
  else if (now.surplus >= 0 && before.surplus >= 0) headline = `Your surplus ${delta > 0 ? 'increased' : 'decreased'} by ${money(delta)} compared with ${label}.`;
  else if (now.surplus >= 0) headline = `You kept ${money(now.surplus)} more than you spent, compared with a shortfall of ${money(before.surplus)} in ${label}.`;
  else if (before.surplus >= 0) headline = `You spent ${money(now.surplus)} more than you earned, compared with a surplus of ${money(before.surplus)} in ${label}.`;
  else headline = `Your shortfall ${delta > 0 ? 'shrank' : 'grew'} by ${money(delta)} compared with ${label}.`;

  let reason = '';
  if (small) {
    const up = ranked(1)[0], down = ranked(-1)[0];
    if (up && down && Math.min(Math.abs(up.effect), Math.abs(down.effect)) >= 2500) reason = `${short(up)[0].toUpperCase()}${short(up).slice(1)} was balanced by ${short(down)}.`;
  } else {
    const main = ranked(Math.sign(delta))[0], against = ranked(-Math.sign(delta)).filter((d) => Math.abs(d.effect) * 10 >= Math.abs(main.effect)).slice(0, 2);
    reason = `The largest contributor was ${article(money(main.delta))} ${money(main.delta)} ${main.delta > 0 ? 'increase' : 'decrease'} in ${main.name}${against.length ? `, partly offset by ${join(against.map(short))}` : ''}.`;
  }

  const r1 = now.savingsRate, r0 = before.savingsRate;
  const rate = r1 == null || r0 == null ? '' : isSteadyRate(r1, r0) ? `Your savings rate held steady at ${formatPercent(r1)}.`
    : `Your savings rate went from ${formatPercent(r0)} to ${formatPercent(r1)}, ${r1 > r0 ? 'up' : 'down'} ${formatPoints(r1, r0).replace('points', 'percentage points')}.`;
  return { headline, reason, rate, direction: small ? 0 : Math.sign(delta) };
}
