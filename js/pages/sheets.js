// The second level of detail. Every summary figure opens one of these: what it means, how it was worked out,
// how it changed, and a way through to the accounts or transactions behind it.

import { html, useMemo, useState } from 'preact';
import { ACCOUNT_TYPES, SPEND_FILTERS, change, completeMonths, expenseOf, explainChange, flows, incomeSummary, inRange, monthlyAverage, monthlyFlows, netWorthHistory, positionAt } from '../core/finance.js';
import { CADENCES, merchantKey } from '../core/patterns.js';
import { GROUPS, POSITION, formatPoints, isSteadyRate, positionParts } from '../core/insights.js';
import { addMonths, formatDate, formatDay, formatMonth, formatMonthShort, formatPeriod, maxDate, monthsBetween, startOfMonth, today } from '../core/dates.js';
import { centsToInput, formatMoney, formatPercent } from '../core/money.js';
import { ColumnChart, LineChart, monthMarks } from '../charts.js';
import { Delta, Empty, Expand, Modal, Stat, Icon, useApp } from '../ui.js';
import { TxnRow, newestFirst } from './txn-row.js';

/** rows: [label, cents, 'sum' | 'in' | undefined]. Zero rows are left out unless they are a total. */
export const Sums = ({ rows, currency }) => html`<dl class="kv">${rows.filter(([, v, k]) => v || k === 'sum').map(([l, v, k]) => html`<dt class=${k}>${l}</dt><dd class=${k}>${typeof v === 'number' ? formatMoney(v, { currency }) : v}</dd>`)}</dl>`;
const href = (o) => `#/transactions?${new URLSearchParams(Object.entries(o).filter(([, v]) => v))}`;
const count = (n, w = 'transaction') => `${n} ${w}${n === 1 ? '' : 's'}`;
export const pointsDelta = (now, was) => (now == null || was == null ? null : isSteadyRate(now, was) ? html`<span class="delta flat">About the same</span>` : html`<span class=${`delta ${now > was ? 'up' : 'down'}`}>${now > was ? '▲' : '▼'} ${formatPoints(now, was)}</span>`);

/** Labels for a history chart: month names once it covers more than a season, days otherwise. */
export function historyPoints(list, key) {
  const long = list.length > 1 && Date.parse(list[list.length - 1].date) - Date.parse(list[0].date) > 100 * 86400000;
  return { points: list.map((p) => ({ label: formatDate(p.date), short: long ? formatMonthShort(p.date) : formatDay(p.date), value: p[key] })), marks: long ? monthMarks(list.map((p) => p.date)) : null };
}

/* ---------- A balance on a date ---------- */

/** `before` is the date to compare with, or null. */
export function PositionSheet({ id, date, before, onClose }) {
  const { book } = useApp();
  const m = POSITION[id], sign = id === 'debt' ? -1 : 1;
  const { parts, was, why, history } = useMemo(() => {
    const p0 = before && positionAt(book, before), old = p0?.tracked ? p0[id] : null;
    return { parts: positionParts(book, id, date), was: old, why: id === 'netWorth' && old != null ? explainChange(book, before, date) : null, history: netWorthHistory(book, maxDate(addMonths(date, -12), book.firstAccount || date), date) };
  }, [book, id, date, before]);
  const conditional = parts.groups.flatMap((g) => g.accounts).filter((a) => ACCOUNT_TYPES[a.type].conditional && a.cents);
  const h = historyPoints(history, id);
  return html`<${Modal} title=${m.label} onClose=${onClose}><div class="content stack">
    <div><div class="muted small">${date === today() ? 'Today' : `On ${formatDate(date)}`}</div><div class="big">${formatMoney(parts.total)}</div>
      ${was != null ? html`<div><${Delta} exact change=${change(parts.total, was)} goodWhen=${m.good} /> <span class="faint">since ${formatDate(before)}, when it was ${formatMoney(was)}</span></div>` : before && html`<div class="faint">No balance on ${formatDate(before)} to compare with.</div>`}</div>
    <p class="muted">${m.text}</p>
    ${h.points.length > 1 && html`<${LineChart} name=${m.label} color=${`var(--${m.tone})`} height=${170} ...${h} />`}
    <div><h3>How it’s calculated</h3><${Sums} rows=${[...parts.groups.flatMap((g) => [...(parts.groups.length > 1 ? [[g.label, g.cents]] : []), ...g.accounts.map((a) => [`${a.name}${a.archived ? ' (archived)' : ''}`, a.cents, parts.groups.length > 1 ? 'in' : undefined])]), [m.label, parts.total, 'sum']]} />
      ${parts.leftOut.length > 0 && html`<p class="small faint" style="margin-top:6px">Not subtracted: ${parts.leftOut.map((a) => `${a.name}, ${formatMoney(-a.cents)}`).join('; ')}. You can change this by editing the account.</p>`}</div>
    ${conditional.length > 0 && ['accessible', 'liquid'].includes(id) && html`<div class="aside t-amber">${conditional.map((a) => `${a.name} (${formatMoney(sign * a.cents)})`).join(' and ')} ${conditional.length === 1 ? 'has' : 'have'} withdrawal conditions. ${ACCOUNT_TYPES[conditional[0].type].rule} To leave it out of this figure, edit the account and change its accessibility.</div>`}
    ${why && html`<div><h3>What changed since ${formatDay(before)}</h3><${Sums} rows=${[['Income', why.income], ['Expenses', why.expenses], ['Paid in from outside, such as pension contributions', why.contributions], ['Market value changes', why.valuation], ['Statement differences', why.reconciliation], ['Balance adjustments', why.adjustments], ['One-sided transfers', why.transfers], ['Accounts opened', why.opened], ['Change in net worth', why.total, 'sum']]} /></div>`}
  </div><footer><a class="btn" href="#/accounts" onClick=${onClose}>Open Accounts</a></footer><//>`;
}

/* ---------- A total over a period ---------- */

export const FLOWS = {
  income: { label: 'Income', tone: 'green', icon: 'income', good: 'up', text: 'Pay and other money earned, after deductions, plus interest you received. Transfers between your own accounts don’t count.' },
  expenses: { label: 'Expenses', tone: 'coral', icon: 'expenses', good: 'down', text: 'Purchases and interest charged, minus refunds. Card purchases count on the day you buy, so paying the card isn’t counted again.' },
  surplus: { label: 'Surplus', tone: 'green', icon: 'piggy', good: 'up', text: 'Income minus expenses: what was left to save, invest or pay down debt.' },
  savingsRate: { label: 'Savings rate', tone: 'green', icon: 'goals', good: 'up', text: 'The share of your income that you didn’t spend. It’s surplus divided by income.' },
};

export function FlowSheet({ id, range, prev, onClose }) {
  const { book, data } = useApp();
  const m = FLOWS[id], rate = id === 'savingsRate';
  const x = useMemo(() => {
    const end = range.to < today() ? range.to : today(), first = maxDate(startOfMonth(addMonths(end, -11)), startOfMonth(book.firstTxn || end));
    return { now: flows(book, range.from, range.to), was: prev && flows(book, prev.from, prev.to), sources: id === 'income' ? incomeSummary(book, data.income_sources, range.from, range.to) : null, done: completeMonths(book, range.from, range.to), months: first <= end ? monthlyFlows(book, first, end) : [] };
  }, [book, data.income_sources, id, range, prev]);
  const { now, was, done } = x, show = (v) => (rate ? formatPercent(v) : formatMoney(v));
  const avg = rate ? null : monthlyAverage(done, id);
  const calc = { income: x.sources && [...x.sources.rows.map((r) => [r.name, r.net]), ['Income', now.income, 'sum']], expenses: [['Purchases', now.expenses - now.interestPaid + now.refunds], ['Interest charged', now.interestPaid], ['Refunds', -now.refunds], ['Expenses', now.expenses, 'sum']],
    surplus: [['Income', now.income], ['Expenses', -now.expenses], ['Surplus', now.surplus, 'sum']], savingsRate: [['Surplus', now.surplus], ['Income', now.income], ['Surplus ÷ income', formatPercent(now.savingsRate), 'sum']] }[id];
  const moved = [['Credit card payments', now.cardPayments], ['Loan principal paid', now.loanPrincipal], ['Paid into investments and pensions', now.contributions]].filter(([, v]) => v);
  const gross = x.sources?.total.withGross ? x.sources.total : null;
  const link = id === 'income' ? { type: 'earnings' } : id === 'expenses' ? { type: 'spending' } : null;
  return html`<${Modal} title=${m.label} onClose=${onClose}><div class="content stack">
    <div><div class="muted small">${formatPeriod(range)}</div><div class="big">${show(now[id])}</div>
      ${was ? html`<div>${rate ? pointsDelta(now[id], was[id]) || html`<span class="faint">No income to compare</span>` : html`<${Delta} exact change=${change(now[id], was[id])} goodWhen=${m.good} />`} <span class="faint">compared with ${show(was[id])} for ${formatPeriod(prev)}</span></div>` : html`<div class="faint">There isn’t an earlier period with records to compare with.</div>`}</div>
    <p class="muted">${m.text}</p>
    ${!rate && x.months.length > 1 && html`<${ColumnChart} label=${`${m.label} by month`} height=${170} series=${[{ name: m.label, color: `var(--${m.tone})` }]} color=${id === 'surplus' ? (v) => (v < 0 ? 'var(--coral)' : 'var(--green)') : null} rows=${x.months.map((k) => ({ label: `${formatMonth(k.key)}${k.partial ? ' so far' : ''}`, short: formatMonthShort(k.key), values: [k[id]], partial: k.partial }))} />`}
    <div><h3>How it’s calculated</h3><${Sums} rows=${calc} /></div>
    ${avg != null && html`<${Sums} rows=${[[`Monthly average over ${done.length === 1 ? formatMonth(done[0].key) : `${done.length} full months`}`, avg]]} />`}
    ${gross && html`<div><h3>Pay before deductions</h3><${Sums} rows=${[[`Gross, from ${count(gross.withGross, 'payment')}`, gross.gross], ['Payroll deductions', -gross.deductions], ['Net from those payments', gross.gross - gross.deductions, 'sum']]} /></div>`}
    ${id !== 'income' && moved.length > 0 && html`<div><h3>Not counted as spending</h3><${Sums} rows=${moved} /></div>`}
  </div><footer>${link ? html`<a class="btn" href=${href({ ...link, from: range.from, to: range.to })} onClick=${onClose}>View transactions</a>` : html`<a class="btn" href=${href({ from: range.from, to: range.to })} onClick=${onClose}>View transactions</a>`}</footer><//>`;
}

/* ---------- One category, one day, one month ---------- */

const spendingIn = (book, data, test) => data.transactions.filter((t) => test(t) && expenseOf(t, book.accountById.get(t.account_id))).sort(newestFirst);

export function CategorySheet({ id, name, range, prev, onClose }) {
  const { book, data } = useApp();
  const { list, now, was, subs } = useMemo(() => {
    const top = (t) => { const c = book.categoryById.get(t.category_id); return (c?.parent_id && book.categoryById.has(c.parent_id) ? c.parent_id : c?.id) || 'none'; };
    const pick = (r) => spendingIn(book, data, (t) => inRange(t, r.from, r.to) && top(t) === id), sum = (l) => l.reduce((s, t) => s - book.toBase(t.amount_cents, t.account_id), 0);
    const cur = pick(range), old = prev ? pick(prev) : [], bySub = (l) => { const m = new Map(); for (const t of l) m.set(t.category_id === id ? '' : t.category_id, (m.get(t.category_id === id ? '' : t.category_id) || 0) - book.toBase(t.amount_cents, t.account_id)); return m; };
    const a = bySub(cur), b = bySub(old);
    return { list: cur, now: sum(cur), was: prev ? sum(old) : null, subs: [...new Set([...a.keys(), ...b.keys()])].map((k) => ({ name: k ? book.categoryById.get(k)?.name : `${name}, no subcategory`, now: a.get(k) || 0, was: b.get(k) || 0 })).sort((p, q) => q.now - p.now) };
  }, [book, data, id, range, prev]);
  const [all, setAll] = useState(false);
  return html`<${Modal} title=${name} onClose=${onClose}><div class="content stack">
    <div><div class="muted small">Spending, ${formatPeriod(range)}</div><div class="big">${formatMoney(now)}</div>${was != null && html`<div><${Delta} exact change=${change(now, was)} goodWhen="down" /> <span class="faint">compared with ${formatMoney(was)} for ${formatPeriod(prev)}</span></div>`}</div>
    ${subs.length > 1 && html`<div><h3>Subcategories</h3><dl class="kv">${subs.map((s) => html`<dt>${s.name}${was != null && html`<div class="small"><${Delta} exact change=${change(s.now, s.was)} goodWhen="down" /></div>`}</dt><dd>${formatMoney(s.now)}</dd>`)}</dl></div>`}
    ${list.length > 0 && html`<div><h3>${count(list.length)}</h3><div class="box list">${list.slice(0, all ? 200 : 6).map((t) => html`<${TxnRow} key=${t.id} t=${t} />`)}${list.length > 6 && !all && html`<${Expand} open=${false} onToggle=${() => setAll(true)}>Show all ${list.length}<//>`}</div></div>`}
  </div><footer><a class="btn" href=${href({ category: id, from: range.from, to: range.to })} onClick=${onClose}>Open in Transactions</a></footer><//>`;
}

/** Spending on one day, or in one week of a long range. */
export function SpendSheet({ from, to, filter, onClose }) {
  const { book, data } = useApp();
  const list = spendingIn(book, data, (t) => inRange(t, from, to)), shown = list.filter((t) => SPEND_FILTERS[filter].test(t, book.categoryById.get(t.category_id)));
  const sum = (l) => l.reduce((s, t) => s - book.toBase(t.amount_cents, t.account_id), 0);
  return html`<${Modal} title=${`Spending, ${from === to ? formatDate(from) : formatPeriod({ from, to })}`} onClose=${onClose}><div class="content stack">
    <div><div class="big">${formatMoney(sum(shown))}</div>${shown.length < list.length && html`<div class="faint">${count(list.length - shown.length)} hidden by the ${SPEND_FILTERS[filter].label} filter. The full total is ${formatMoney(sum(list))}.</div>`}</div>
    ${shown.length ? html`<div class="box list">${shown.map((t) => html`<${TxnRow} key=${t.id} t=${t} />`)}</div>` : html`<${Empty}>No spending to show here.<//>`}
  </div><footer><a class="btn" href=${href({ from, to })} onClick=${onClose}>All activity in Transactions</a></footer><//>`;
}

export function MonthSheet({ month, onClose }) {
  const { setRange } = useApp();
  return html`<${Modal} title=${`${formatMonth(month.key)}${month.partial ? ` (${formatPeriod(month)} only)` : ''}`} size="slim" onClose=${onClose}><div class="content stack"><${Sums} rows=${[['Income', month.income || '$0.00'], ['Expenses', -month.expenses || '$0.00'], ['Surplus', month.surplus, 'sum'], ['Savings rate', formatPercent(month.savingsRate)]]} />
    ${(month.interestPaid || month.loanPrincipal || month.contributions) > 0 && html`<${Sums} rows=${[['Interest charged, included above', month.interestPaid], ['Loan principal paid', month.loanPrincipal], ['Paid into investments and pensions', month.contributions]]} />`}
  </div><footer><button type="button" class="btn" onClick=${() => { setRange({ preset: 'custom', from: month.from, to: month.to }); onClose(); }}>Show this period</button><a class="btn" href=${href({ from: month.from, to: month.to })} onClick=${onClose}>Transactions</a></footer><//>`;
}

/* ---------- One merchant, and any list of purchases ---------- */

/** `id` is the merchant key from patterns.js. `bill` adds what is known about a repeating bill. */
export function MerchantSheet({ id, bill, onClose }) {
  const { book, data, day, actions, attempt, openRecurring } = useApp();
  const [all, setAll] = useState(false);
  // Expected amounts are in Canadian dollars, so a bill in another currency starts from what it last cost there.
  const automate = () => { const t = x.list[0], cad = book.accountById.get(t.account_id).currency === 'CAD'; onClose(); openRecurring({ preset: { type: 'expense', name: x.name, amount: centsToInput(cad ? bill.expected : Math.abs(t.amount_cents)), accountId: t.account_id, categoryId: t.category_id || '', frequency: bill.cadence, start: bill.next } }); };
  const x = useMemo(() => {
    const list = spendingIn(book, data, (t) => merchantKey(t) === id), from = maxDate(startOfMonth(addMonths(day, -11)), startOfMonth(book.firstTxn || day)), cents = (t) => -book.toBase(t.amount_cents, t.account_id);
    const year = list.filter((t) => t.txn_date >= from && t.txn_date <= day), buys = year.filter((t) => cents(t) > 0), total = year.reduce((s, t) => s + cents(t), 0);
    return { list, from, total, buys: buys.length, average: buys.length ? Math.round(buys.reduce((s, t) => s + cents(t), 0) / buys.length) : 0, name: list[0]?.merchant || list[0]?.description || 'No merchant name',
      months: from <= day ? monthsBetween(from, day).map((key) => ({ key, cents: year.filter((t) => t.txn_date.startsWith(key)).reduce((s, t) => s + cents(t), 0) })) : [] };
  }, [book, data, id, day]);
  const notBill = async () => { if (await attempt(() => actions.saveSettings({ notRecurring: [...new Set([...(data.settings.notRecurring || []), id])] }), 'Removed from repeating bills')) onClose(); };
  return html`<${Modal} title=${x.name} onClose=${onClose}><div class="content stack">
    <div><div class="muted small">Spent, ${formatPeriod({ from: x.from, to: day })}</div><div class="big">${formatMoney(x.total)}</div><div class="faint">${count(x.buys, 'purchase')}${x.buys > 1 ? `, ${formatMoney(x.average)} on average` : ''}</div></div>
    ${bill && html`<div class="box" style="padding:4px 14px"><dl class="kv"><dt>Repeats</dt><dd>${CADENCES[bill.cadence][0]}</dd><dt>${bill.status === 'stopped' ? 'Last charged' : 'Next expected'}</dt><dd>${formatDate(bill.status === 'stopped' ? bill.last : bill.next)}</dd><dt>Amount</dt><dd>${formatMoney(bill.expected)}${bill.was ? html` <span class="faint">was ${formatMoney(bill.was)}</span>` : ''}</dd><dt>Cost per year</dt><dd>${formatMoney(bill.perYear)}</dd></dl></div>`}
    ${x.months.length > 1 && html`<${ColumnChart} label=${`${x.name} by month`} height=${160} series=${[{ name: 'Spent', color: 'var(--coral)' }]} rows=${x.months.map((m) => ({ label: formatMonth(m.key), short: formatMonthShort(m.key), values: [m.cents], partial: day.startsWith(m.key) }))} />`}
    ${x.list.length > 0 && html`<div><h3>All ${count(x.list.length)}</h3><div class="box list">${x.list.slice(0, all ? 200 : 6).map((t) => html`<${TxnRow} key=${t.id} t=${t} />`)}${x.list.length > 6 && !all && html`<${Expand} open=${false} onToggle=${() => setAll(true)}>Show ${x.list.length > 200 ? 'the latest 200' : `all ${x.list.length}`}<//>`}</div></div>`}
  </div><footer>${bill && html`<button type="button" class="btn left" onClick=${notBill}>Not a repeating bill</button>`}${bill && bill.status !== 'stopped' && html`<button type="button" class="btn" onClick=${automate}>Record it for me</button>`}<a class="btn" href=${href({ q: x.name })} onClick=${onClose}>Open in Transactions</a></footer><//>`;
}

export function ListSheet({ title, when, list, onClose }) {
  const { book } = useApp();
  const [all, setAll] = useState(false), sorted = useMemo(() => [...list].sort((a, b) => Math.abs(b.amount_cents) - Math.abs(a.amount_cents)), [list]);
  return html`<${Modal} title=${title} onClose=${onClose}><div class="content stack"><div><div class="muted small">${when}</div><div class="big">${formatMoney(list.reduce((s, t) => s - book.toBase(t.amount_cents, t.account_id), 0))}</div><div class="faint">${count(list.length)}${list.length > 1 ? ', largest first' : ''}</div></div>
    ${sorted.length ? html`<div class="box list">${sorted.slice(0, all ? 200 : 12).map((t) => html`<${TxnRow} key=${t.id} t=${t} />`)}${sorted.length > 12 && !all && html`<${Expand} open=${false} onToggle=${() => setAll(true)}>Show ${sorted.length > 200 ? 'the largest 200' : `all ${sorted.length}`}<//>`}</div>` : html`<${Empty}>Nothing to show in this period.<//>`}</div><//>`;
}

/* ---------- The wealth summary shared by Overview and Accounts ---------- */

const MIX = [['cash', 'Cash', 'cash'], ['investment', 'Investments', 'investments'], ['non_liquid', 'Non-liquid', 'nonLiquid'], ['restricted', 'Restricted', 'restricted']];
export const Mix = ({ pos }) => (pos.assets > 0 ? html`<div class="mix" role="img" aria-label="What your assets are made of">${MIX.filter(([, , k]) => pos[k] > 0).map(([g, , k]) => html`<i class=${`t-${GROUPS[g].tone}`} style=${`flex:${pos[k]}`}></i>`)}</div>
  <div class="mix-key">${MIX.filter(([, , k]) => pos[k]).map(([g, label, k]) => html`<div class=${`t-${GROUPS[g].tone}`}><span>${label}</span><b>${formatMoney(pos[k], { whole: true })}${pos[k] > 0 && html` <span class="faint" style="font-weight:400">${Math.round((pos[k] / pos.assets) * 100)}%</span>`}</b></div>`)}</div>` : null);

/** The net worth card with its supporting figures. Children go inside the main card, such as a chart. */
export function Wealth({ pos, was, stats, controls, onOpen, children }) {
  return html`<div class=${`wealth ${children ? '' : 'flat'}`}><div class="panel hero tinted t-purple"><div class="top"><button type="button" class="open" onClick=${() => onOpen('netWorth')}><span class="label">Total net worth <${Icon} name="right" size=${14} /></span><div class=${`value ${formatMoney(pos.netWorth).length > 11 ? 'long' : ''}`}>${formatMoney(pos.netWorth)}</div>${was && html`<${Delta} change=${change(pos.netWorth, was.netWorth)} />`}</button>${controls}</div>${children}<${Mix} pos=${pos} /></div>
    <div class="stats">${stats.map((k) => html`<${Stat} key=${k} label=${POSITION[k].label} tone=${POSITION[k].tone} icon=${POSITION[k].icon} value=${formatMoney(pos[k])} sub=${was ? html`<${Delta} change=${change(pos[k], was[k])} goodWhen=${POSITION[k].good} />` : null} onClick=${() => onOpen(k)} />`)}</div></div>`;
}