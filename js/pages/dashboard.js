import { html, useMemo } from 'preact';
import { TXN_TYPES, change, dailySpending, flows, inRange, monthlyFlows, netWorthHistory, positionAt, spendingByCategory } from '../core/finance.js';
import { addDays, addMonths, diffDays, formatDate, formatDay, formatMonth, formatMonthShort, maxDate, monthsBetween, startOfMonth, today } from '../core/dates.js';
import { formatMoney, formatPercent } from '../core/money.js';
import { ChartPanel, ColumnChart, LineChart, RankedBars } from '../charts.js';
import { Delta, Empty, Head, Panel, RangePicker, useApp } from '../ui.js';

const UP = 'var(--series-1)', OUT = 'var(--series-2)';

function useFigures() {
  const { book, dates } = useApp();
  return useMemo(() => {
    const now = today(), end = dates.to < now ? dates.to : now, before = addDays(dates.from, -1);
    const pos = positionAt(book, end), was = positionAt(book, before);
    const cur = flows(book, dates.from, dates.to);
    const enough = dates.prev && book.firstTxn && book.firstTxn <= dates.prev.from;
    const prev = enough ? flows(book, dates.prev.from, dates.prev.to) : null;
    const months = Math.max(1, monthsBetween(dates.from, dates.to).length);
    // Monthly charts need more than one month to say anything, so short ranges show the trailing twelve.
    const first = book.firstDate || dates.from;
    const monthFrom = months >= 3 ? maxDate(dates.from, first) : maxDate(startOfMonth(addMonths(end, -11)), startOfMonth(first));
    const newer = book.accounts.some((a) => a.opening_date > before && a.opening_date <= end);
    return { end, before, pos, was: was.tracked ? was : null, cur, prev, months, newer, monthly: monthFrom <= end ? monthlyFlows(book, monthFrom, end) : [], history: netWorthHistory(book, months >= 3 ? dates.from : maxDate(addMonths(end, -12), book.firstAccount || end), end),
      categories: spendingByCategory(book, dates.from, dates.to), daily: end >= dates.from ? dailySpending(book, maxDate(dates.from, first < end ? first : dates.from), end) : [] };
  }, [book, dates]);
}

function Metrics({ x }) {
  const { dates } = useApp();
  const since = x.was ? `since ${formatDay(x.before)}${x.newer ? ', incl. new accounts' : ''}` : 'No earlier balance to compare';
  const vs = x.prev ? `vs ${formatDay(dates.prev.from)} to ${formatDay(dates.prev.to)}` : dates.prev ? 'Not enough history to compare' : '';
  const stock = (k, goodWhen) => html`<${Delta} change=${x.was && change(x.pos[k], x.was[k])} goodWhen=${goodWhen} note=${since} />`;
  const flow = (k, goodWhen) => html`<${Delta} change=${x.prev && change(x.cur[k], x.prev[k])} goodWhen=${goodWhen} note=${vs} />`;
  const single = x.months === 1, name = (s) => (single ? `Monthly ${s}` : `${s[0].toUpperCase()}${s.slice(1)}`);
  const avg = (k) => (single ? null : html`<div class="small faint">${formatMoney(Math.round(x.cur[k] / x.months), { whole: true })} a month on average</div>`);
  const rate = x.cur.savingsRate, rateWas = x.prev?.savingsRate;
  const cells = [
    ['Total net worth', formatMoney(x.pos.netWorth), stock('netWorth')], ['Liquid net worth', formatMoney(x.pos.liquid), stock('liquid')],
    ['Available cash', formatMoney(x.pos.cash), stock('cash')], ['Total outstanding debt', formatMoney(x.pos.debt), stock('debt', 'down')],
    [name('income'), formatMoney(x.cur.income), flow('income'), avg('income')], [name('expenses'), formatMoney(x.cur.expenses), flow('expenses', 'down'), avg('expenses')],
    [name('surplus'), formatMoney(x.cur.surplus), flow('surplus'), avg('surplus')],
    ['Savings rate', formatPercent(rate), rate == null ? 'No income in this period' : rateWas != null ? html`<span class=${rate > rateWas ? 'up' : rate < rateWas ? 'down' : ''}>${rate >= rateWas ? '▲' : '▼'} ${Math.abs(Math.round((rate - rateWas) * 1000) / 10).toFixed(1)} points</span> ${vs}` : vs],
  ];
  return html`<div class="metrics">${cells.map(([l, v, s, a]) => html`<div class="metric"><div class="label">${l}</div><div class="value">${v}</div><div class="sub">${s}</div>${a}</div>`)}</div>`;
}

function Comparison() {
  const { book } = useApp();
  const now = today(), cur = startOfMonth(now), last = addMonths(cur, -1);
  const a = useMemo(() => {
    const thisF = flows(book, cur, now), sameF = flows(book, last, addMonths(now, -1));
    const c1 = new Map(spendingByCategory(book, cur, now).map((c) => [c.id, c])), c0 = new Map(spendingByCategory(book, last, addMonths(now, -1)).map((c) => [c.id, c]));
    const cats = [...new Set([...c1.keys(), ...c0.keys()])].map((id) => ({ name: (c1.get(id) || c0.get(id)).name, a: c1.get(id)?.cents || 0, b: c0.get(id)?.cents || 0 })).sort((p, q) => Math.abs(q.a - q.b) - Math.abs(p.a - p.b)).slice(0, 5);
    return { rows: [{ name: 'Income', a: thisF.income, b: sameF.income, good: 'up' }, { name: 'Expenses', a: thisF.expenses, b: sameF.expenses }, { name: 'Surplus', a: thisF.surplus, b: sameF.surplus, good: 'up' }], cats };
  }, [book]);
  const line = (r) => html`<tr key=${r.name}><td>${r.name}</td><td class="num">${formatMoney(r.a, { whole: true })}</td><td class="num muted">${formatMoney(r.b, { whole: true })}</td><td class="num"><${Delta} change=${change(r.a, r.b)} goodWhen=${r.good || 'down'} /></td></tr>`;
  if (!book.firstTxn || book.firstTxn > last) return html`<${Panel} title="Month over month" cls="c6"><${Empty}>This needs a full earlier month of transactions. The first one recorded is ${formatDate(book.firstTxn)}.<//><//>`;
  return html`<${Panel} title="Month over month" cls="c6" flush><table><thead><tr><th></th><th class="num">${formatDay(cur)}–${+now.slice(8)}</th><th class="num">${formatDay(last)}–${+addMonths(now, -1).slice(8)}</th><th class="num">Change</th></tr></thead><tbody>${a.rows.map(line)}${a.cats.length > 0 && html`<tr><td colspan="4" class="small faint">Categories that changed most</td></tr>`}${a.cats.map(line)}</tbody></table><//>`;
}

export function Dashboard() {
  const { book, data, dates, openEditor } = useApp();
  const x = useFigures();
  if (!data.accounts.length) return html`<${Head} title="Dashboard" /><${Panel}><${Empty} action=${html`<div class="row"><a class="btn primary" href="#/accounts">Add your accounts</a><a class="btn" href="#/settings/data">Load sample data</a></div>`}>Your financial position appears here once you add an account.<//><//>`;
  const spendTotal = x.categories.reduce((s, c) => s + c.cents, 0);
  const recent = data.transactions.filter((t) => inRange(t, dates.from, dates.to)).sort((a, b) => (a.txn_date < b.txn_date ? 1 : a.txn_date > b.txn_date ? -1 : a.id < b.id ? 1 : -1)).slice(0, 8);
  const monthLabel = (m) => `${formatMonth(m.key)}${m.partial ? ' (part)' : ''}`;
  const short = (d) => (diffDays(x.history[0].date, x.end) > 200 ? formatMonthShort(d) : formatDay(d));
  const top = x.categories.slice(0, 9), rest = x.categories.slice(9), q = `from=${dates.from}&to=${dates.to}`;
  const bars = [...top.map((c) => ({ ...c, href: `#/transactions?category=${c.id}&${q}` })), ...(rest.length ? [{ id: 'rest', name: `${rest.length} smaller`, cents: rest.reduce((s, c) => s + c.cents, 0), href: `#/transactions?${q}` }] : [])];
  const none = (text) => html`<${Empty}>${text}<//>`;
  return html`<${Head} title="Dashboard"><${RangePicker} /><//>
    <${Metrics} x=${x} />
    <div class="grid">
      <${ChartPanel} title="Net worth" cls="c8" table=${{ head: ['Date', 'Net worth', 'Assets', 'Debt'], rows: [...x.history].reverse().map((p) => [formatDate(p.date), formatMoney(p.netWorth), formatMoney(p.assets), formatMoney(p.debt)]) }}>${x.history.length > 1 ? html`<${LineChart} name="Net worth" height=${268} points=${x.history.map((p) => ({ label: formatDate(p.date), short: short(p.date), value: p.netWorth }))} />` : none('A history appears after your accounts have been open for more than a day.')}<//>
      <${Panel} title="Where it sits" cls="c4" flush><table><tbody>${[['Readily accessible cash', x.pos.cash], ['Accessible investments', x.pos.investments], ['Non-liquid assets', x.pos.nonLiquid], ['Restricted retirement', x.pos.restricted], ['Outstanding liabilities', -x.pos.debt]].map(([l, v]) => html`<tr><td class="muted">${l}</td><td class="num">${formatMoney(v)}</td></tr>`)}</tbody><tfoot><tr><td>Net worth</td><td class="num">${formatMoney(x.pos.netWorth)}</td></tr></tfoot></table>
        <table style="margin-top:10px"><tbody>${[['Debt principal paid', x.cur.loanPrincipal], ['Interest paid', x.cur.interestPaid], ['Investment contributions', x.cur.contributions]].map(([l, v]) => html`<tr><td class="muted">${l}</td><td class="num">${formatMoney(v)}</td></tr>`)}</tbody></table><//>
      <${ChartPanel} title="Income and expenses" cls="c6" legend=${[{ name: 'Income', color: UP }, { name: 'Expenses', color: OUT }]} table=${{ head: ['Month', 'Income', 'Expenses'], rows: [...x.monthly].reverse().map((m) => [monthLabel(m), formatMoney(m.income), formatMoney(m.expenses)]) }}>${x.monthly.some((m) => m.count) ? html`<${ColumnChart} label="Income and expenses by month" series=${[{ name: 'Income', color: UP }, { name: 'Expenses', color: OUT }]} rows=${x.monthly.map((m) => ({ label: monthLabel(m), short: formatMonthShort(m.key), values: [m.income, m.expenses] }))} />` : none('No transactions in these months.')}<//>
      <${ChartPanel} title="Monthly surplus" cls="c6" table=${{ head: ['Month', 'Surplus', 'Savings rate'], rows: [...x.monthly].reverse().map((m) => [monthLabel(m), formatMoney(m.surplus), formatPercent(m.savingsRate)]) }}>${x.monthly.some((m) => m.count) ? html`<${ColumnChart} label="Surplus by month" series=${[{ name: 'Surplus' }]} color=${(v) => (v < 0 ? '#eb6263' : UP)} rows=${x.monthly.map((m) => ({ label: monthLabel(m), short: formatMonthShort(m.key), values: [m.surplus] }))} />` : none('No transactions in these months.')}<//>
      <${Panel} title="Spending by category" cls="c6">${bars.length ? html`<${RankedBars} rows=${bars} total=${spendTotal} />` : none('No spending in this period.')}<//>
      <${Comparison} />
      <${ChartPanel} title="Daily spending" cls="c12" table=${{ head: ['Day', 'Spending'], rows: [...x.daily].reverse().filter((d) => d.cents).map((d) => [formatDate(d.date), formatMoney(d.cents)]) }}>${x.daily.some((d) => d.cents) ? html`<${ColumnChart} label="Spending by day" height=${180} series=${[{ name: 'Spending', color: OUT }]} rows=${x.daily.map((d) => ({ label: formatDate(d.date), short: formatDay(d.date), values: [d.cents] }))} />` : none('No spending in this period.')}<//>
      <${Panel} title="Recent transactions" cls="c12" flush actions=${html`<a class="link small" style="padding-right:4px" href="#/transactions">All transactions</a>`}>${recent.length ? html`<table><tbody>${recent.map((t) => { const a = book.accountById.get(t.account_id); return html`<tr key=${t.id} class="click" onClick=${() => openEditor({ mode: 'edit', txn: t })}><td style="white-space:nowrap" class="muted">${formatDate(t.txn_date)}</td><td><span class="main-text">${t.merchant || t.description || TXN_TYPES[t.type]}</span></td><td class="hide-sm muted">${book.categoryById.get(t.category_id)?.name || TXN_TYPES[t.type]}</td><td class="hide-sm muted">${a?.name}</td><td class="num">${formatMoney(t.amount_cents, { currency: a?.currency })}</td></tr>`; })}</tbody></table>` : none('No transactions in this period.')}<//>
    </div>`;
}
