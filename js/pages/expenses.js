// Expenses: where the money goes, what was expected, who it goes to, and which bills repeat.

import { html, useMemo, useState } from 'preact';
import { change, classify, expenseOf, flows, inRange } from '../core/finance.js';
import { CADENCES, classSplit, expectedMonth, merchantKey, merchants, recurring } from '../core/patterns.js';
import { nextDue, perMonth } from '../core/schedule.js';
import { normalizeText } from '../core/importer.js';
import { knownPrevious } from '../core/insights.js';
import { diffDays, formatDate, formatDay, formatMonth, formatPeriod, minDate, monthKey, monthsBetween } from '../core/dates.js';
import { centsToInput, formatMoney, formatPercent, parseCents } from '../core/money.js';
import { Button, Chip, Delta, Empty, ErrorBox, Expand, Field, Head, Modal, Panel, RangePicker, Section, Select, Stat, useApp, useSave } from '../ui.js';
import { Categories } from './dashboard.js';
import { CategorySheet, FlowSheet, ListSheet, MerchantSheet } from './sheets.js';
import { PhotoButton } from './receipt.js';
import { ScheduleRow, sortSchedules } from './schedules.js';

const pct = (part, total) => (total > 0 ? formatPercent(Math.max(0, part) / total) : '—');

/** Months with records, newest first, for choosing one. */
export const monthOptions = (book, day) => monthsBetween(book.firstTxn && book.firstTxn < day ? book.firstTxn : day, day).reverse().slice(0, 36).map((k) => [k, `${formatMonth(k)}${k === monthKey(day) ? ' so far' : ''}`]);

/** The same spending split four ways. Each side opens its transactions. */
function Kinds({ split, total, onOpen }) {
  const side = (s, yes) => { const cents = yes ? s.yesCents : s.noCents, label = yes ? s.yes : s.no; return html`<button type="button" class="link" onClick=${() => onOpen(s, yes)}><span class="k-name">${label}</span><b>${formatMoney(cents)}</b> <span class="faint">${pct(cents, total)}</span></button>`; };
  return html`<${Panel} title="Kind of spending" cls="c5">${total > 0 ? html`<div class="stack">${split.map((s) => html`<div class="kind-split" key=${s.key}><div class="row">${side(s, true)}<span class="grow"></span>${side(s, false)}</div>
      <div class="split-bar" aria-hidden="true"><i style=${`flex:${Math.max(0, s.yesCents)}`}></i><i class="alt" style=${`flex:${Math.max(0, s.noCents)}`}></i></div>${s.unsetCents !== 0 && html`<p class="small faint">${formatMoney(s.unsetCents)} isn’t marked either way.</p>`}</div>`)}
    <p class="small faint">Set by each category in Settings, unless a transaction says otherwise.</p></div>` : html`<${Empty}>No spending in this period.<//>`}<//>`;
}

function ExpectedForm({ row, onClose, onTransactions }) {
  const { data, actions, toast } = useApp();
  const { busy, error, run } = useSave();
  const chosen = data.settings.expected || {};
  const [id, setId] = useState(row?.id || ''), [text, setText] = useState(row?.set ? centsToInput(row.expected) : '');
  const store = async (next, done) => { if (await run(() => actions.saveSettings({ expected: next }))) { toast(done); onClose(); } };
  const save = (e) => {
    e.preventDefault();
    const cents = parseCents(text);
    if (!id || cents == null || cents < 0) return run(async () => { throw new Error(id ? 'Enter an amount of zero or more, such as 400.' : 'Choose a category.'); });
    store({ ...chosen, [id]: cents }, 'Expected amount saved');
  };
  return html`<${Modal} title=${row ? row.name : 'Set an expected amount'} size="slim" onClose=${onClose}><form onSubmit=${save}><div class="content stack"><${ErrorBox}>${error}<//>
    ${!row && html`<${Field} label="Category"><${Select} value=${id} placeholder="Choose…" options=${data.categories.filter((c) => !c.parent_id && !c.archived_at && c.kind === 'expense').map((c) => [c.id, c.name])} onChange=${setId} /><//>`}
    <${Field} label="Expected each month" hint=${row?.typical != null ? `Typical for you: ${formatMoney(row.typical)}` : 'Applies to every month.'}><input inputmode="decimal" placeholder=${row?.typical != null ? centsToInput(row.typical) : '0.00'} value=${text} onInput=${(e) => setText(e.target.value)} /><//>
    <div class="row wrap">${row?.set && html`<${Button} onClick=${() => { const { [row.id]: gone, ...rest } = chosen; store(rest, 'Using your typical amount'); }}>Use my typical amount<//>`}${row && row.actual !== 0 && html`<button type="button" class="link" onClick=${onTransactions}>See this month’s transactions</button>`}</div>
  </div><footer><${Button} onClick=${onClose}>Cancel<//><${Button} kind="primary" type="submit" busy=${busy}>Save<//></footer></form><//>`;
}

function Expected({ open }) {
  const { book, data, day } = useApp();
  const options = useMemo(() => monthOptions(book, day), [book, day]);
  const [pick, setPick] = useState(null), [form, setForm] = useState(null), key = options.some(([k]) => k === pick) ? pick : options[0][0];
  const x = useMemo(() => expectedMonth(book, key, data.settings.expected, day), [book, key, data.settings.expected, day]);
  const gap = x.usualByNow == null ? null : x.actual - x.usualByNow, left = x.expected == null ? null : x.expected - x.actual;
  const about = gap != null && Math.abs(gap) < Math.max(2500, x.usualByNow * 0.05);
  return html`<${Section} title="Expected and actual" when=${`${formatMonth(key)}${x.running ? ' so far' : ''}`} note=${x.months ? `Typical amounts are your median over ${x.months === 1 ? 'the one full month' : `${x.months} full months`} before` : null}>
    <${Panel} flush title=${x.expected != null ? html`${formatMoney(x.actual)} <span class="faint" style="font-weight:400">of ${formatMoney(x.expected)} expected</span>` : 'By category'} actions=${html`<${Select} aria-label="Month" style="width:auto" value=${key} options=${options} onChange=${setPick} /><${Button} onClick=${() => setForm({})}>Set an amount<//>`}>
      ${x.expected != null && html`<div class="lead-text"><p>${gap != null && (about ? `That’s about what you’ve usually spent by ${formatDay(x.to)}.` : `You’ve usually spent ${formatMoney(x.usualByNow)} by the same day of the month, so you’re ${formatMoney(Math.abs(gap))} ${gap > 0 ? 'ahead of' : 'below'} your usual pace.`)} ${left >= 0 ? (x.running ? `${formatMoney(left)} of the expected amount is left.` : `You spent ${formatMoney(left)} less than expected.`) : `You’ve spent ${formatMoney(-left)} more than expected${x.running ? ' for the whole month' : ''}.`}</p></div>`}
      ${x.rows.length ? html`<div class="bar-list">${x.rows.map((r) => { const over = r.expected != null && r.actual > r.expected; return html`<button type="button" class="bar-row pace" key=${r.id} onClick=${() => (r.id === 'none' ? open({ kind: 'category', id: 'none', name: r.name, range: { from: x.from, to: x.to } }) : setForm({ row: r }))}>
          <span class="t">${r.name}${r.set && html` <span class="tag t-blue">Your amount</span>`}</span><span class="bar track"><i class="b" style=${`width:${Math.max(0, Math.min(100, r.expected ? (r.actual / r.expected) * 100 : r.actual > 0 ? 100 : 0))}%`}></i></span>
          <span class="num">${formatMoney(r.actual)}${r.expected != null && html` <span class="faint">of ${formatMoney(r.expected, { whole: true })}</span>`}</span><span class="num d">${r.expected == null ? '' : over ? html`<span class="down">▲ ${formatMoney(r.actual - r.expected, { whole: true })} over</span>` : html`<span class="muted">${formatMoney(r.expected - r.actual, { whole: true })} ${x.running ? 'left' : 'under'}</span>`}</span></button>`; })}</div>`
        : html`<${Empty}>${x.expected == null ? 'Once you have a full month of spending, your typical amounts appear here. You can also set your own now.' : 'Nothing expected and nothing spent.'}<//>`}<//>
    ${form && html`<${ExpectedForm} row=${form.row} onClose=${() => setForm(null)} onTransactions=${() => { const r = form.row; setForm(null); open({ kind: 'category', id: r.id, name: r.name, range: { from: x.from, to: x.to } }); }} />`}<//>`;
}

function Merchants({ prev, open }) {
  const { book, dates } = useApp();
  const [all, setAll] = useState(false);
  const list = useMemo(() => merchants(book, dates.from, dates.to, prev), [book, dates, prev]), max = Math.max(1, ...list.map((m) => m.cents));
  return html`<${Panel} title="Where you spend" cls="c6" flush actions=${list.length > 0 && html`<span class="muted small" style="padding-right:4px">${list.length} merchant${list.length === 1 ? '' : 's'}</span>`}>${!list.length ? html`<${Empty}>No spending in this period.<//>` : html`<div class="bar-list">${list.slice(0, all ? 200 : 8).map((m) => html`<button type="button" class="bar-row" key=${m.key} onClick=${() => open({ kind: 'merchant', id: m.key })}>
      <span class="t">${m.name}</span><span class="bar"><i class="b" style=${`width:${Math.max(0, (m.cents / max) * 100)}%`}></i></span><span class="num">${formatMoney(m.cents)}</span><span class="num d faint">${m.count ? `${m.count}×` : 'refund'}</span></button>`)}</div>
    ${list.length > 8 && html`<${Expand} open=${all} onToggle=${() => setAll(!all)}>${all ? 'Show fewer' : list.length > 200 ? 'Show the top 200' : `Show all ${list.length}`}<//>`}`}<//>`;
}

function Bills({ open }) {
  const { book, data, day, actions, attempt, openRecurring } = useApp();
  const [old, setOld] = useState(false), ignored = data.settings.notRecurring || [];
  const mine = useMemo(() => sortSchedules(data.recurring.filter((r) => r.type !== 'income'), day), [data.recurring, day]);
  // A bill that's already on a schedule isn't also listed as one the app noticed.
  const list = useMemo(() => { const ids = new Set(mine.map((r) => r.id)), known = new Set([...mine.map((r) => normalizeText(r.name)), ...data.transactions.filter((t) => ids.has(t.recurring_id)).map(merchantKey)]); return recurring(book, day, ignored).filter((b) => !known.has(b.key)); }, [book, day, mine, data.settings.notRecurring]), live = list.filter((b) => b.status !== 'stopped'), stopped = list.filter((b) => b.status === 'stopped');
  const month = live.reduce((s, b) => s + b.perMonth, 0) + mine.filter((r) => r.type === 'expense' && nextDue(r, day)).reduce((s, r) => s + book.toBase(perMonth(r), r.account_id), 0);
  const row = (b) => { const n = diffDays(day, b.next); return html`<button type="button" class="item-row" key=${`${b.key}${b.expected}`} onClick=${() => open({ kind: 'merchant', id: b.key, bill: b })}><${Chip} icon="calendar" tone=${b.status === 'active' ? 'coral' : b.status === 'late' ? 'amber' : 'slate'} /><span class="main"><span class="title">${b.name}</span><span class="meta">${CADENCES[b.cadence][0]} · ${b.status === 'stopped' ? `last seen ${formatDate(b.last)}` : b.status === 'late' ? html`<b style="color:var(--amber-text)">expected ${formatDay(b.next)}, not recorded yet</b>` : n <= 0 ? 'due about now' : `next about ${formatDay(b.next)}`}${b.was && html` · <b style=${`color:var(--${b.lastCents > b.was ? 'coral' : 'green'}-text)`}>${b.lastCents > b.was ? 'up' : 'down'} from ${formatMoney(b.was)}</b>`}</span></span><span class="amt">${formatMoney(b.expected)}${b.cadence !== 'monthly' && html`<small>${formatMoney(b.perMonth)} a month</small>`}</span></button>`; };
  return html`<${Panel} title="Repeating bills" cls="c6" flush actions=${html`<${Button} onClick=${() => openRecurring({ preset: { type: 'expense' } })}>Add bill<//>`}>
    ${month > 0 && html`<p class="muted small" style="padding:0 16px 10px">About ${formatMoney(month, { whole: true })} a month, ${formatMoney(month * 12, { whole: true })} a year</p>`}
    ${mine.length > 0 && html`<h3 class="list-title">Recorded for you</h3><div class="list">${mine.map((r) => html`<${ScheduleRow} key=${r.id} item=${r} />`)}</div>`}
    ${live.length > 0 && html`<h3 class="list-title">Noticed in your spending</h3><div class="list">${live.map(row)}</div>`}
    ${!mine.length && !live.length && html`<${Empty}>Add rent, insurance or a subscription once and it’s recorded for you on its date. Bills you record yourself also appear here once they show a steady pattern.<//>`}
    ${stopped.length > 0 && html`<${Expand} open=${old} onToggle=${() => setOld(!old)}>${stopped.length} that look${stopped.length === 1 ? 's' : ''} to have stopped<//>${old && html`<div class="list">${stopped.map(row)}</div>`}`}
    ${ignored.length > 0 && html`<div class="small faint" style="padding:10px 16px;border-top:1px solid var(--line)">${ignored.length} marked as not repeating. <button type="button" class="link" onClick=${() => attempt(() => actions.saveSettings({ notRecurring: [] }), 'Looking at every merchant again')}>Look again</button></div>`}<//>`;
}

export function Expenses() {
  const { book, data, dates, day, openEditor } = useApp();
  const [sheet, setSheet] = useState(null), prev = useMemo(() => knownPrevious(book, dates), [book, dates]);
  const x = useMemo(() => { const now = flows(book, dates.from, dates.to), end = minDate(dates.to, day), from = book.firstTxn && book.firstTxn > dates.from ? book.firstTxn : dates.from; return { now, was: prev && flows(book, prev.from, prev.to), split: classSplit(book, dates.from, dates.to), wasSplit: prev && classSplit(book, prev.from, prev.to), days: from <= end ? diffDays(from, end) + 1 : 0 }; }, [book, dates, prev, day]);
  const need = x.split.find((s) => s.key === 'is_essential'), needWas = x.wasSplit?.find((s) => s.key === 'is_essential'), daily = x.days ? Math.round(x.now.expenses / x.days) : 0, prevDays = prev ? diffDays(prev.from, prev.to) + 1 : 1;
  const delta = (now, was) => (was == null ? null : html`<${Delta} change=${change(now, was)} goodWhen="down" />`), close = () => setSheet(null);
  const kind = (s, yes) => setSheet({ kind: 'list', title: `${yes ? s.yes : s.no} spending`, test: (t) => classify(t, s.key, book.categoryById.get(t.category_id)) === yes });
  const listed = sheet?.kind === 'list' ? data.transactions.filter((t) => inRange(t, dates.from, dates.to) && expenseOf(t, book.accountById.get(t.account_id)) && sheet.test(t)) : null;
  if (!data.accounts.length) return html`<${Head} title="Expenses" /><${Panel}><${Empty} action=${html`<a class="btn primary" href="#/accounts">Add an account</a>`}>Add an account and record some spending to see where it goes.<//><//>`;
  return html`<${Head} title="Expenses"><${RangePicker} /><${PhotoButton} camera onFile=${(photo) => openEditor({ mode: 'new', preset: { type: 'expense' }, photo })}>Scan receipt<//><${Button} kind="primary" icon="plus" onClick=${() => openEditor({ mode: 'new', preset: { type: 'expense' } })}>Add expense<//><//>
    <${Section} title="Summary" when=${formatPeriod(dates)} note=${prev ? `Compared with ${formatPeriod(prev)}` : null}><div class="stats">
      <${Stat} label="Spent" icon="expenses" tone="coral" value=${formatMoney(x.now.expenses)} sub=${delta(x.now.expenses, x.was?.expenses)} onClick=${() => setSheet({ kind: 'flow' })} />
      <${Stat} label="Average per day" icon="calendar" tone="coral" value=${formatMoney(daily)} sub=${x.was ? delta(daily, Math.round(x.was.expenses / prevDays)) : `Over ${x.days} day${x.days === 1 ? '' : 's'}`} onClick=${() => { location.hash = '#/analytics'; }} />
      <${Stat} label="Essential" icon="lock" tone="slate" value=${formatMoney(need.yesCents)} sub=${delta(need.yesCents, needWas?.yesCents)} onClick=${() => kind(need, true)} />
      <${Stat} label="Discretionary" icon="unlock" tone="coral" value=${formatMoney(need.noCents)} sub=${delta(need.noCents, needWas?.noCents)} onClick=${() => kind(need, false)} /></div><//>
    <${Section} title="Breakdown" when=${formatPeriod(dates)}><div class="grid"><${Categories} x=${{ prev }} cls="c7" open=${setSheet} /><${Kinds} split=${x.split} total=${x.now.expenses} onOpen=${kind} /></div><//>
    <${Expected} open=${setSheet} />
    <${Section} title="Merchants and bills" when=${formatPeriod(dates)} note="Repeating bills always use the past 13 months"><div class="grid"><${Merchants} prev=${prev} open=${setSheet} /><${Bills} open=${setSheet} /></div><//>
    ${sheet?.kind === 'flow' && html`<${FlowSheet} id="expenses" range=${dates} prev=${prev} onClose=${close} />`}
    ${sheet?.kind === 'category' && html`<${CategorySheet} ...${sheet} onClose=${close} />`}
    ${sheet?.kind === 'merchant' && html`<${MerchantSheet} ...${sheet} onClose=${close} />`}
    ${listed && html`<${ListSheet} title=${sheet.title} when=${formatPeriod(dates)} list=${listed} onClose=${close} />`}`;
}
