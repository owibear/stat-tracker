// Overview: four bands, each answering one question. Every figure opens the detail behind it (sheets.js).

import { html, useMemo, useState } from 'preact';
import { SPEND_FILTERS, change, dailySpending, explainChange, flows, inRange, monthlyFlows, netWorthHistory, positionAt, spendingByCategory } from '../core/finance.js';
import { comparePeriods, explainSurplus, knownPrevious } from '../core/insights.js';
import { addDays, addMonths, diffDays, formatDate, formatDay, formatMonth, formatMonthShort, formatPeriod, maxDate, monthsBetween, resolveRange, startOfMonth, today } from '../core/dates.js';
import { formatMoney, formatPercent } from '../core/money.js';
import { ChartPanel, ColumnChart, DataTable, LineChart, ViewToggle } from '../charts.js';
import { Chip, Delta, Empty, Expand, Head, Panel, RangePicker, Section, Segmented, Stat, useApp } from '../ui.js';
import { CategorySheet, FLOWS, FlowSheet, MonthSheet, PositionSheet, SpendSheet, Sums, Wealth, historyPoints, pointsDelta } from './sheets.js';
import { TxnRow, newestFirst, oncePerTransfer } from './txn-row.js';

const none = (text) => html`<${Empty}>${text}<//>`;

function useFigures() {
  const { book, dates, day } = useApp();
  return useMemo(() => {
    const now = day, end = dates.to < now ? dates.to : now, before = addDays(dates.from, -1), first = book.firstDate || dates.from;
    const was = positionAt(book, before), months = monthsBetween(dates.from, dates.to).length;
    // Monthly charts need more than one month to say anything, so short ranges show the trailing twelve.
    const monthFrom = months >= 3 ? maxDate(dates.from, startOfMonth(first)) : maxDate(startOfMonth(addMonths(end, -11)), startOfMonth(first));
    const prev = knownPrevious(book, dates);
    // All time has nothing before it, so its summary compares this month with last.
    const recent = dates.prev ? { from: dates.from, to: dates.to, prev } : (() => { const m = resolveRange('this_month'); return { from: m.from, to: m.to, prev: knownPrevious(book, m) }; })();
    return {
      end, before, prev, recent, pos: positionAt(book, end), was: was.tracked ? was : null, added: book.accounts.some((a) => a.opening_date > before && a.opening_date <= end),
      cur: flows(book, dates.from, dates.to), old: prev && flows(book, prev.from, prev.to),
      monthly: monthFrom <= end ? monthlyFlows(book, monthFrom, end) : [],
      history: netWorthHistory(book, months >= 3 ? dates.from : maxDate(addMonths(end, -12), book.firstAccount || end), end),
      dayFrom: maxDate(dates.from, first < end ? first : dates.from),
    };
  }, [book, dates, day]);
}

/** Why the surplus changed, in a sentence or two, with the complete comparison underneath. */
function Story({ x, open: openSheet }) {
  const { book } = useApp();
  const [open, setOpen] = useState(false), { from, to, prev } = x.recent;
  const c = useMemo(() => prev && comparePeriods(book, { from, to }, prev), [book, from, to, prev]);
  if (!c) return html`<${Panel} title="What changed">${none('Once an earlier period has records, a summary here explains what changed and why.')}<//>`;
  const s = explainSurplus(c, 'the previous period'), n = diffDays(from, to) + 1, m = diffDays(prev.from, prev.to) + 1;
  const a = formatPeriod({ from, to }), b = formatPeriod(prev);
  const row = (name, now, was, delta, onClick) => html`<tr key=${name}><td class="lead">${onClick ? html`<button type="button" class="link" onClick=${onClick}>${name}</button>` : name}</td><td class="num end">${now}</td><td class="num u1 muted" data-l=${`${b}:`}>${was}</td><td class="num u2">${delta}</td></tr>`;
  const money = (name, now, was, good, onClick) => row(name, formatMoney(now), formatMoney(was), html`<${Delta} exact change=${change(now, was)} goodWhen=${good} />`, onClick);
  return html`<section class="panel" aria-label="What changed"><div class="story"><${Chip} icon=${s.direction < 0 ? 'expenses' : s.direction > 0 ? 'networth' : 'transactions'} tone=${s.direction < 0 ? 'coral' : s.direction > 0 ? 'green' : 'slate'} /><div>
      <p class="lead">${s.headline}</p>${(s.reason || s.rate) && html`<p>${[s.reason, s.rate].filter(Boolean).join(' ')}</p>`}
      <p class="small faint">${a} compared with ${b}${n !== m ? ` (${n} days and ${m} days)` : ''}</p></div></div>
    <${Expand} open=${open} onToggle=${() => setOpen(!open)}>${open ? 'Hide full comparison' : 'Full comparison'}<//>
    ${open && html`<div class="flush"><table class="fold"><thead><tr><th></th><th class="num">${a}</th><th class="num">${b}</th><th class="num">Change</th></tr></thead><tbody>
      ${money('Income', c.now.income, c.before.income, 'up')}${money('Expenses', c.now.expenses, c.before.expenses, 'down')}${money('Surplus', c.now.surplus, c.before.surplus, 'up')}
      ${row('Savings rate', formatPercent(c.now.savingsRate), formatPercent(c.before.savingsRate), pointsDelta(c.now.savingsRate, c.before.savingsRate) || '—')}
      ${c.categories.length > 0 && html`<tr class="split"><td colspan="4" class="under">Spending by category, largest change first</td></tr>`}
      ${c.categories.map((k) => money(k.name, k.now, k.before, 'down', () => openSheet({ kind: 'category', id: k.id, name: k.name, range: { from, to }, prev })))}</tbody></table></div>`}</section>`;
}

export function Categories({ x, open, cls = 'c5' }) {
  const { book, dates } = useApp();
  const [all, setAll] = useState(false);
  const { list, was, max, total } = useMemo(() => {
    const l = spendingByCategory(book, dates.from, dates.to);
    return { list: l, was: x.prev && new Map(spendingByCategory(book, x.prev.from, x.prev.to).map((c) => [c.id, c.cents])), max: Math.max(1, ...l.map((c) => c.cents)), total: l.reduce((s, c) => s + c.cents, 0) };
  }, [book, dates, x.prev]);
  const shown = all ? list : list.slice(0, 7);
  return html`<${Panel} title="Where it went" cls=${cls} flush actions=${list.length > 0 && html`<span class="muted small" style="padding-right:4px">${formatMoney(total)} in total</span>`}>
    ${!list.length ? none('No spending in this period.') : html`<div class="bar-list">${shown.map((c) => html`<button type="button" key=${c.id} class="bar-row" onClick=${() => open({ kind: 'category', id: c.id, name: c.name, range: dates, prev: x.prev })}>
      <span class="t">${c.name}</span><span class="bar"><i class="b" style=${`width:${Math.max(0, (c.cents / max) * 100)}%`}></i></span><span class="num">${formatMoney(c.cents)}</span><span class="num d">${was ? html`<${Delta} compact change=${change(c.cents, was.get(c.id) || 0)} goodWhen="down" />` : html`<span class="faint">${formatPercent(total > 0 ? c.cents / total : null)}</span>`}</span></button>`)}</div>
      ${list.length > 7 && html`<${Expand} open=${all} onToggle=${() => setAll(!all)}>${all ? 'Show fewer' : `Show all ${list.length} categories`}<//>`}`}<//>`;
}

/** Purchases per day, or per week once the range is too long for days to be readable. */
function Daily({ x, open }) {
  const { book } = useApp();
  const [filter, setFilter] = useState('all');
  const { rows, shown, all, refunds, weekly } = useMemo(() => {
    if (x.end < x.dayFrom) return { rows: [], shown: 0, all: 0, refunds: 0 };
    const days = dailySpending(book, x.dayFrom, x.end, filter), week = days.length > 92, sum = (l, k) => l.reduce((s, d) => s + d[k], 0), out = [];
    if (!week) for (const d of days) out.push({ ...d, from: d.date, to: d.date });
    else for (let i = days.length; i > 0; i -= 7) { const part = days.slice(Math.max(0, i - 7), i); out.unshift({ from: part[0].date, to: part[part.length - 1].date, cents: sum(part, 'cents'), spent: sum(part, 'spent'), refunded: sum(part, 'refunded'), partial: part.length < 7 }); }
    return { rows: out, shown: sum(days, 'cents'), all: filter === 'all' ? sum(days, 'cents') : sum(dailySpending(book, x.dayFrom, x.end), 'cents'), refunds: sum(days, 'refunded'), weekly: week };
  }, [book, x, filter]);
  const name = (d) => (weekly ? formatPeriod(d) : formatDate(d.from));
  const note = [filter !== 'all' && `Showing ${formatMoney(shown)} of ${formatMoney(all)}. ${formatMoney(all - shown)} of ${SPEND_FILTERS[filter].hides} is hidden from this chart only.`, refunds > 0 && `Columns are purchases before ${formatMoney(refunds)} in refunds.`].filter(Boolean).join(' ');
  return html`<${ChartPanel} title=${weekly ? 'Spending by week' : 'Spending by day'} cls="c7" note=${note && html`<span class=${filter !== 'all' ? 'note on' : 'note'}>${note}</span>`}
    controls=${html`<${Segmented} label="Which spending to show" value=${filter} onChange=${setFilter} options=${Object.entries(SPEND_FILTERS).map(([k, f]) => [k, f.label])} />`}
    table=${{ head: [weekly ? 'Week' : 'Day', 'Purchases', 'Refunds', 'Net'], rows: [...rows].reverse().filter((d) => d.spent || d.refunded).map((d) => [name(d), formatMoney(d.spent), formatMoney(d.refunded), formatMoney(d.cents)]) }}>
    ${rows.some((d) => d.spent || d.refunded) ? html`<${ColumnChart} label=${weekly ? 'Spending by week' : 'Spending by day'} height=${236} series=${[{ name: 'Purchases', color: 'var(--coral)' }]} onPick=${(i) => open({ kind: 'spend', from: rows[i].from, to: rows[i].to, filter })}
      rows=${rows.map((d) => ({ label: name(d), short: formatDay(d.from), values: [d.spent], extra: d.refunded ? [[formatMoney(d.refunded), 'Refunded']] : [] }))} />` : none(filter === 'all' ? 'No spending in this period.' : 'Nothing matches this filter in this period.')}<//>`;
}

export function Dashboard() {
  const { book, data, dates } = useApp();
  const x = useFigures(), [sheet, setSheet] = useState(null), [view, setView] = useState('chart');
  const why = useMemo(() => x.was && explainChange(book, x.before, x.end), [book, x]);
  if (!data.accounts.length) return html`<${Head} title="Overview" /><${Panel}><${Empty} action=${html`<div class="row wrap" style="justify-content:center"><a class="btn primary" href="#/accounts">Add your accounts</a><a class="btn" href="#/settings/data">Load sample data</a></div>`}>Your financial position appears here once you add an account.<//><//>`;

  const close = () => setSheet(null), { cur, old } = x, period = formatPeriod(dates);
  // Entries dated after today are in no total yet, so the next few are listed first: saved money must never look lost.
  const soon = dates.to === today() ? oncePerTransfer(data.transactions.filter((t) => t.txn_date > dates.to)).sort(newestFirst).slice(-3) : [];
  const recent = [...soon, ...oncePerTransfer(data.transactions.filter((t) => inRange(t, dates.from, dates.to))).sort(newestFirst).slice(0, 7 - soon.length)];
  const monthName = (m) => `${formatMonth(m.key)}${m.partial ? (m.to === today() ? ' so far' : ', part') : ''}`, hasMonths = x.monthly.some((m) => m.count);
  const faded = x.monthly.some((m) => m.partial) ? 'Faded months are incomplete.' : null;
  const pickMonth = (i) => setSheet({ kind: 'month', month: x.monthly[i] });
  const months = (value) => x.monthly.map((m) => ({ label: monthName(m), short: formatMonthShort(m.key), values: value(m), partial: m.partial }));
  const pair = [{ name: 'Income', color: 'var(--green)' }, { name: 'Expenses', color: 'var(--coral)', striped: true }];
  const flow = (id) => { const m = FLOWS[id], rate = id === 'savingsRate', bad = cur.surplus < 0 && id !== 'income'; return html`<${Stat} key=${id} label=${m.label} icon=${m.icon} tone=${bad ? 'coral' : m.tone} value=${rate ? formatPercent(cur[id]) : formatMoney(cur[id])} meter=${rate ? cur[id] ?? 0 : null}
    sub=${old ? (rate ? pointsDelta(cur[id], old[id]) : html`<${Delta} change=${change(cur[id], old[id])} goodWhen=${m.good} />`) : null} onClick=${() => setSheet({ kind: 'flow', id })} />`; };
  const h = historyPoints(x.history, 'netWorth');
  const also = [['Loan principal paid', cur.loanPrincipal], ['Interest charged', cur.interestPaid], ['Paid into investments and pensions', cur.contributions]];

  return html`<${Head} title="Overview"><${RangePicker} /><//>
    <${Section} title="Wealth" kind="now" when=${x.end === today() ? 'Balances today' : `Balances on ${formatDate(x.end)}`} note=${x.was ? `Change since ${formatDate(x.before)}${x.added ? ', including accounts added since' : ''}` : `No balances before ${formatDate(dates.from)} to compare with`}>
      <${Wealth} pos=${x.pos} was=${x.was} stats=${['accessible', 'liquid', 'cash', 'debt']} onOpen=${(id) => setSheet({ kind: 'position', id })} controls=${h.points.length > 1 && html`<${ViewToggle} label="Net worth" view=${view} setView=${setView} />`}>
        <div style="margin-top:12px">${h.points.length < 2 ? html`<p class="faint small">A history appears after your accounts have been open for more than a day.</p>` : view === 'chart' ? html`<${LineChart} name="Net worth" height=${196} ...${h} />`
          : html`<div class="plain-scroll"><${DataTable} head=${['Date', 'Net worth', 'Assets', 'Debt']} rows=${[...x.history].reverse().map((p) => [formatDate(p.date), formatMoney(p.netWorth), formatMoney(p.assets), formatMoney(p.debt)])} /></div>`}</div><//>
    <//>
    <${Section} title="Cash flow" when=${period} note=${x.prev ? `Compared with ${formatPeriod(x.prev)}` : dates.prev ? 'No earlier period to compare with yet' : null}><div class="stack" style="gap:14px">
      <div class="stats">${Object.keys(FLOWS).map(flow)}</div>
      <${Story} x=${x} open=${setSheet} />
      <div class="grid">
        <${ChartPanel} title="Income and expenses" cls="c6" legend=${pair} note=${faded} table=${{ head: ['Month', 'Income', 'Expenses'], rows: [...x.monthly].reverse().map((m) => [monthName(m), formatMoney(m.income), formatMoney(m.expenses)]) }}>${hasMonths ? html`<${ColumnChart} label="Income and expenses by month" series=${pair} rows=${months((m) => [m.income, m.expenses])} onPick=${pickMonth} />` : none('No transactions in these months.')}<//>
        <${ChartPanel} title="Monthly surplus" cls="c6" note=${faded} table=${{ head: ['Month', 'Surplus', 'Savings rate'], rows: [...x.monthly].reverse().map((m) => [monthName(m), formatMoney(m.surplus), formatPercent(m.savingsRate)]) }}>${hasMonths ? html`<${ColumnChart} label="Surplus by month" series=${[{ name: 'Surplus' }]} color=${(v) => (v < 0 ? 'var(--coral)' : 'var(--green)')} rows=${months((m) => [m.surplus])} onPick=${pickMonth} />` : none('No transactions in these months.')}<//>
      </div></div><//>
    <${Section} title="Spending" when=${period} note=${x.prev ? `Compared with ${formatPeriod(x.prev)}` : null}><div class="grid"><${Categories} x=${x} open=${setSheet} /><${Daily} x=${x} open=${setSheet} /></div><//>
    <${Section} title="Recent activity" when=${period}><div class="grid">
      <${Panel} title="Transactions" cls="c7" flush actions=${html`<a class="link small" style="padding:0 4px" href="#/transactions">All transactions</a>`}>${recent.length ? html`<div class="list">${recent.map((t) => html`<${TxnRow} key=${t.id} t=${t} />`)}</div>` : none('No transactions in this period.')}<//>
      <${Panel} title="What moved net worth" cls="c5">${why ? html`<${Sums} rows=${[['Income', why.income], ['Expenses', why.expenses], ['Paid in from outside', why.contributions], ['Market value changes', why.valuation], ['Statement differences', why.reconciliation], ['Balance adjustments', why.adjustments], ['One-sided transfers', why.transfers], ['Accounts opened', why.opened], ['Change in net worth', why.total, 'sum']]} />` : none('This appears once there are balances from before the period.')}
        ${also.some(([, v]) => v) && html`<div style="margin-top:14px"><h3 class="small muted" style="font-weight:500">Also in this period</h3><${Sums} rows=${also} /></div>`}<//>
    </div><//>
    ${sheet?.kind === 'position' && html`<${PositionSheet} id=${sheet.id} date=${x.end} before=${x.before} onClose=${close} />`}
    ${sheet?.kind === 'flow' && html`<${FlowSheet} id=${sheet.id} range=${dates} prev=${x.prev} onClose=${close} />`}
    ${sheet?.kind === 'category' && html`<${CategorySheet} ...${sheet} onClose=${close} />`}
    ${sheet?.kind === 'spend' && html`<${SpendSheet} ...${sheet} onClose=${close} />`}
    ${sheet?.kind === 'month' && html`<${MonthSheet} month=${sheet.month} onClose=${close} />`}`;
}
