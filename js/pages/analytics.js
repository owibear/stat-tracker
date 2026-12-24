// Analytics: what stands out, how months compare, and how spending follows the calendar, the work rotation and paydays.

import { html, useMemo, useState } from 'preact';
import { SPEND_FILTERS, change, dailySpending, monthlyFlows } from '../core/finance.js';
import { compareMonth, heatLevel, heatSteps, isRotation, isWorkDay, median, paydayPattern, rotationSpending, unusual } from '../core/patterns.js';
import { MONTHS, addDays, addMonths, daysInMonth, diffDays, endOfMonth, formatDate, formatDay, formatMonth, formatMonthShort, formatPeriod, isDate, maxDate, minDate, monthsBetween, startOfMonth } from '../core/dates.js';
import { formatMoney } from '../core/money.js';
import { ChartPanel, ColumnChart } from '../charts.js';
import { Button, Delta, Empty, ErrorBox, Expand, Field, Head, IconButton, Modal, Panel, RangePicker, Section, Segmented, Select, useApp, useNarrow, useSave } from '../ui.js';
import { monthOptions } from './expenses.js';
import { CategorySheet, SpendSheet } from './sheets.js';
import { TxnRow } from './txn-row.js';

const FILTERS = Object.entries(SPEND_FILTERS).map(([k, f]) => [k, f.label]);
const Filter = ({ value, onChange }) => html`<${Segmented} label="Which spending to count" value=${value} onChange=${onChange} options=${FILTERS} />`;

/** Patterns need more than a few weeks, so a short range is widened to the six months ending with it. */
function studyRange(book, dates, day) {
  const to = minDate(dates.to, day), from = diffDays(dates.from, to) >= 89 ? dates.from : addDays(to, -181), first = book.firstTxn || to;
  return { from: minDate(maxDate(from, first), to), to };
}

/* ---------- What stands out ---------- */
function Unusual() {
  const { book, data, dates, day, actions, attempt } = useApp();
  const done = data.settings.expectedTxns || [], to = minDate(dates.to, day), [all, setAll] = useState(false);
  const { list, hidden } = useMemo(() => { const every = dates.from <= to ? unusual(book, dates.from, to) : [], skip = new Set(done); return { list: every.filter((x) => !skip.has(x.t.id)), hidden: every.filter((x) => skip.has(x.t.id)).map((x) => x.t.id) }; }, [book, dates, to, data.settings.expectedTxns]);
  const keep = (ids) => { const live = new Set(data.transactions.map((t) => t.id)); return actions.saveSettings({ expectedTxns: ids.filter((id) => live.has(id)) }); };
  const why = (x) => (x.kind === 'twice' ? `Same amount and merchant as ${formatDay(x.other.date)}. Check that you weren’t charged twice.` : x.kind === 'merchant' ? `You usually spend about ${formatMoney(x.typical)} here.` : `Purchases in ${x.category?.name || 'this category'} are usually about ${formatMoney(x.typical)}.`);
  return html`<${Section} title="Worth a look" when=${formatPeriod(dates)} note="Purchases that stand out from your own history"><${Panel} flush>
    ${list.length ? html`<div class="list">${list.slice(0, all ? 100 : 6).map((x) => html`<div class="flagged" key=${x.t.id}><div><${TxnRow} t=${x.t} /><p class="small">${why(x)}</p></div><${IconButton} icon="check" label="This was expected" onClick=${() => attempt(() => keep([...done, x.t.id]), 'Marked as expected')} /></div>`)}</div>${list.length > 6 && html`<${Expand} open=${all} onToggle=${() => setAll(!all)}>${all ? 'Show fewer' : `Show all ${Math.min(100, list.length)}`}<//>`}`
      : html`<${Empty}>${book.firstTxn && diffDays(book.firstTxn, to) > 45 ? 'Nothing unusual in this period.' : 'This compares each purchase with your earlier ones, so it needs a month or two of history first.'}<//>`}
    ${hidden.length > 0 && html`<div class="small faint" style="padding:10px 16px;border-top:1px solid var(--line)">${hidden.length} marked as expected. <button type="button" class="link" onClick=${() => { const h = new Set(hidden); attempt(() => keep(done.filter((id) => !h.has(id))), 'Showing them again'); }}>Show again</button></div>`}<//><//>`;
}

/* ---------- Month against month ---------- */
function Compare({ open }) {
  const { book, day } = useApp();
  const options = useMemo(() => monthOptions(book, day), [book, day]), [pick, setPick] = useState(null), [against, setAgainst] = useState('month');
  const key = options.some(([k]) => k === pick) ? pick : options[0][0], x = useMemo(() => compareMonth(book, key, day), [book, key, day]);
  const months = useMemo(() => { const from = maxDate(startOfMonth(addMonths(day, -12)), startOfMonth(book.firstTxn || day)); return from <= day ? monthlyFlows(book, from, day) : []; }, [book, day]);
  const range = x[against], a = formatPeriod(x.cur), b = range && formatPeriod(range), wasTotal = x.total[against];
  const rows = [...x.rows].map((r) => ({ ...r, was: r[against] || 0 })).filter((r) => r.now || (range && r.was)).sort((p, q) => (range ? Math.abs(q.now - q.was) - Math.abs(p.now - p.was) : q.now - p.now));
  const line = (name, now, was, cls, onClick) => html`<tr key=${name} class=${cls}><td class="lead">${onClick ? html`<button type="button" class="link" onClick=${onClick}>${name}</button>` : name}</td><td class="num end">${formatMoney(now)}</td>${range && html`<td class="num u1 muted" data-l=${`${b}:`}>${formatMoney(was)}</td><td class="num u2"><${Delta} exact change=${change(now, was)} goodWhen="down" /></td>`}</tr>`;
  const named = (m) => `${formatMonth(m.key)}${m.to === day && m.partial ? ' so far' : m.partial ? ', part' : ''}`;
  return html`<${Section} title="Compare months" when=${`${formatMonth(key)}${x.running ? ' so far' : ''}`} note=${range ? `Compared with ${b}` : null}><div class="grid">
    <${ChartPanel} title="Spending by month" cls="c6" note=${months.some((m) => m.partial) ? 'Faded months are incomplete.' : null} table=${{ head: ['Month', 'Spent'], rows: [...months].reverse().map((m) => [named(m), formatMoney(m.expenses)]) }}>${months.some((m) => m.expenses) ? html`<${ColumnChart} label="Spending by month" height=${250} series=${[{ name: 'Spent', color: 'var(--coral)' }]} rows=${months.map((m) => ({ label: named(m), short: formatMonthShort(m.key), values: [m.expenses], partial: m.partial }))} onPick=${(i) => setPick(months[i].key)} />` : html`<${Empty}>No spending recorded yet.<//>`}<//>
    <${Panel} title="By category" cls="c6" flush actions=${html`<${Select} aria-label="Month to compare" style="width:auto" value=${key} options=${options} onChange=${setPick} /><${Segmented} label="Compare with" value=${against} onChange=${setAgainst} options=${[['month', 'Month before'], ['year', 'Year before']]} />`}>
      ${!range && html`<div class="lead-text"><p class="muted">${against === 'year' ? `There are no records from ${formatMonth(addMonths(`${key}-01`, -12))} to compare with yet.` : 'There are no records from the month before to compare with.'}</p></div>`}
      ${rows.length ? html`<div class="tall"><table class="fold"><thead><tr><th>Category</th><th class="num">${a}</th>${range && html`<th class="num">${b}</th><th class="num">Change</th>`}</tr></thead><tbody>${line('All spending', x.total.now, wasTotal || 0, 'total')}${rows.map((r) => line(r.name, r.now, r.was, '', () => open({ kind: 'category', id: r.id, name: r.name, range: x.cur, prev: range })))}</tbody></table></div>` : html`<${Empty}>No spending in this month.<//>`}<//></div><//>`;
}

/* ---------- Calendar ---------- */
function Calendar({ open }) {
  const { book, data, dates, day } = useApp();
  const narrow = useNarrow(), [filter, setFilter] = useState('all'), rotation = data.settings.rotation, on = isRotation(rotation);
  // A short range is widened to three months on a computer, where there's room to see a pattern. At most a year is drawn.
  const last = startOfMonth(minDate(dates.to, day)), first = maxDate(minDate(startOfMonth(dates.from), narrow ? last : addMonths(last, -2)), addMonths(last, -11)), to = minDate(endOfMonth(last), day);
  const x = useMemo(() => { const days = dailySpending(book, first, to, filter); return { byDate: new Map(days.map((d) => [d.date, d])), steps: heatSteps(days.map((d) => d.cents)), days }; }, [book, first, to, filter]);
  const month = (key) => { const start = `${key}-01`, lead = new Date(`${start}T00:00:00Z`).getUTCDay(), n = daysInMonth(+key.slice(0, 4), +key.slice(5, 7)), total = x.days.filter((d) => d.date.startsWith(key)).reduce((s, d) => s + d.cents, 0);
    return html`<div class="cal" key=${key} role="group" aria-label=${formatMonth(key)}><div class="row"><b class="grow">${formatMonth(key)}</b><span class="muted small num">${formatMoney(total)}</span></div><div class="cal-grid">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => html`<span class="dow" key=${`w${i}`} aria-hidden="true">${d}</span>`)}${Array.from({ length: n }, (_, i) => { const date = addDays(start, i), d = x.byDate.get(date), level = d ? heatLevel(d.cents, x.steps) : 0, work = on && isWorkDay(rotation, date);
      return html`<button type="button" key=${date} disabled=${!d} class=${`day l${level} ${work ? 'work' : ''} ${date === day ? 'now' : ''}`} style=${i ? null : `grid-column-start:${lead + 1}`} title=${d ? `${formatDate(date)}: ${formatMoney(d.cents)}` : null} aria-label=${`${formatDate(date)}, ${d ? `${formatMoney(d.cents)} spent` : 'not reached yet'}${work ? ', work day' : ''}`} onClick=${() => open({ kind: 'spend', from: date, to: date, filter })}>${i + 1}</button>`; })}</div></div>`; };
  const key = html`<span class="heat-key">Less${[1, 2, 3, 4, 5].map((l) => html`<i class=${`day l${l}`} key=${l}></i>`)}More${on && html`<span class="work-key"><i></i>Work day</span>`}</span>`;
  return html`<${Section} title="Calendar" when=${formatPeriod({ from: first, to })} note="Each day compared with your other days"><${ChartPanel} title="Spending by day" note=${key} controls=${html`<${Filter} value=${filter} onChange=${setFilter} />`}
    table=${{ head: ['Day', 'Spent'], rows: [...x.days].reverse().filter((d) => d.cents).map((d) => [formatDate(d.date), formatMoney(d.cents)]) }}><div class="cals">${monthsBetween(first, to).reverse().map(month)}</div><//><//>`;
}

/* ---------- Work rotation ---------- */
function RotationForm({ rotation, onClose }) {
  const { actions, toast, day } = useApp();
  const { busy, error, run } = useSave();
  const [f, setF] = useState(() => ({ start: rotation?.start || '', on: String(rotation?.on || 7), off: String(rotation?.off || 7) })), set = (p) => setF((x) => ({ ...x, ...p }));
  const r = { start: f.start, on: Math.round(+f.on), off: Math.round(+f.off) }, good = isDate(f.start) && r.on >= 1 && r.on <= 60 && r.off >= 1 && r.off <= 60;
  const save = (e) => { e.preventDefault(); run(async () => { if (!good) throw new Error('Enter the first day of a work stretch, and between 1 and 60 days on and off.'); await actions.saveSettings({ rotation: r }); toast('Rotation saved'); onClose(); }); };
  return html`<${Modal} title="Work rotation" size="slim" onClose=${onClose}><form onSubmit=${save}><div class="content form pair"><${ErrorBox}>${error}<//>
    <${Field} full label="First day of any work stretch" hint="Past or upcoming. The rest is counted from it."><input type="date" required value=${f.start} onInput=${(e) => set({ start: e.target.value })} /><//>
    <${Field} label="Days on"><input type="number" inputmode="numeric" min="1" max="60" required value=${f.on} onInput=${(e) => set({ on: e.target.value })} /><//><${Field} label="Days off"><input type="number" inputmode="numeric" min="1" max="60" required value=${f.off} onInput=${(e) => set({ off: e.target.value })} /><//>
    ${good && html`<p class="full small muted" role="status">That makes today, ${formatDay(day)}, a ${isWorkDay(r, day) ? 'work day' : 'day off'}.</p>`}
  </div><footer>${rotation && html`<${Button} kind="danger left" onClick=${async () => { if (await run(() => actions.saveSettings({ rotation: null }))) { toast('Rotation removed'); onClose(); } }}>Remove<//>`}<${Button} onClick=${onClose}>Cancel<//><${Button} kind="primary" type="submit" busy=${busy}>Save<//></footer></form><//>`;
}

function Rotation({ range, open }) {
  const { book, data } = useApp();
  const r = data.settings.rotation, on = isRotation(r), [form, setForm] = useState(false), [filter, setFilter] = useState('everyday');
  const x = useMemo(() => (on ? rotationSpending(book, r, range.from, range.to, filter) : null), [book, r, on, range.from, range.to, filter]);
  const edit = html`<${Button} onClick=${() => setForm(true)}>${on ? 'Edit rotation' : 'Set up rotation'}<//>`, spent = x && x.work.cents + x.off.cents > 0;
  const gap = x ? x.off.perDay - x.work.perDay : 0, same = x && Math.abs(gap) < Math.max(200, Math.max(x.work.perDay, x.off.perDay) * 0.1), top = x ? Math.max(1, ...x.categories.flatMap((c) => [c.workPerDay, c.offPerDay])) : 1;
  const cats = x ? x.categories.filter((c) => Math.max(c.workPerDay, c.offPerDay) >= 1).slice(0, 8) : [];
  const bar = (v, cls) => html`<span class="duo-line"><i class=${`b ${cls}`} style=${`width:${Math.max(0, (v / top) * 100) * 0.68}%`}></i><span class="num">${formatMoney(v)}</span></span>`;
  return html`<${Section} title="Work and time off" when=${formatPeriod(range)} note=${on ? `${r.on} days on, ${r.off} days off` : null}><${Panel} title="Average spending per day" actions=${on ? html`<${Filter} value=${filter} onChange=${setFilter} />${edit}` : null}>
    ${!on ? html`<${Empty} action=${edit}>Tell the app your rotation, such as seven days on and seven off, to compare what you spend at work with what you spend at home.<//>` : !spent || !x.enough ? html`<${Empty}>This needs at least two stretches of work and two of time off with spending recorded.<//>` : html`<div class="stack">
      <div class="versus"><div><span class="muted small"><i class="k alt"></i>Work days</span><div class="big">${formatMoney(x.work.perDay)}</div><span class="faint small">${x.work.count} purchases over ${x.work.days} days</span></div><div><span class="muted small"><i class="k"></i>Days off</span><div class="big">${formatMoney(x.off.perDay)}</div><span class="faint small">${x.off.count} purchases over ${x.off.days} days</span></div></div>
      <p>${same ? 'You spend about the same per day at work and at home.' : `You spend ${formatMoney(Math.abs(gap))} a day more ${gap > 0 ? 'on your days off' : 'while you’re at work'}.`} That’s about ${formatMoney(x.work.perDay * r.on, { whole: true })} for a ${r.on}-day work stretch and ${formatMoney(x.off.perDay * r.off, { whole: true })} for ${r.off} days off.</p>
      <div class="duo">${cats.map((c) => html`<button type="button" key=${c.id} onClick=${() => open({ kind: 'category', id: c.id, name: c.name, range })}><span class="t">${c.name}</span><span>${bar(c.workPerDay, 'alt')}${bar(c.offPerDay, '')}</span></button>`)}</div>
      <p class="small faint">${filter === 'everyday' ? 'Fixed bills such as rent are left out, because the day they fall on isn’t a choice. ' : ''}Days with no spending count toward the averages.</p></div>`}<//>
    ${form && html`<${RotationForm} rotation=${on ? r : null} onClose=${() => setForm(false)} />`}<//>`;
}

/* ---------- Paydays ---------- */
function Payday({ range }) {
  const { book, data } = useApp();
  const [filter, setFilter] = useState('everyday'), r = data.settings.rotation;
  const x = useMemo(() => paydayPattern(book, data.income_sources, range.from, range.to, filter), [book, data.income_sources, range.from, range.to, filter]);
  const name = (d) => (d.offset === 0 ? 'Payday' : `${d.offset} day${d.offset === 1 ? '' : 's'} after`), gap = x.early - x.later, same = Math.abs(gap) < Math.max(200, Math.max(x.early, x.later) * 0.1);
  // Pay and rotation on the same cycle always line up the same way, so one can't be told from the other.
  const tangled = x.days.length > 0 && isRotation(r) && x.length % (r.on + r.off) === 0;
  return html`<${Section} title="After payday" when=${x.days.length ? formatPeriod({ from: x.from, to: x.to }) : formatPeriod(range)} note=${x.days.length ? `Averages over ${x.periods} pay periods` : null}><${ChartPanel} title="Average spending after each payday" controls=${html`<${Filter} value=${filter} onChange=${setFilter} />`} table=${{ head: ['Day', 'Average spent'], rows: x.days.map((d) => [name(d), formatMoney(d.cents)]) }}>
    ${x.days.length ? html`<div class="stack"><p>${same ? `Payday doesn’t seem to change much: you spend about ${formatMoney(x.early)} a day in the first three days and ${formatMoney(x.later)} after that.` : `You spend ${formatMoney(x.early)} a day in the first three days after being paid, and ${formatMoney(x.later)} a day after that.`}</p>
      <${ColumnChart} label="Average spending after payday" height=${210} series=${[{ name: 'Average spent', color: 'var(--coral)' }]} rows=${x.days.map((d) => ({ label: name(d), short: d.offset === 0 ? 'Payday' : `+${d.offset}`, values: [d.cents] }))} />
      ${tangled && html`<p class="aside t-amber">Your pay and your work rotation both repeat every ${x.length === r.on + r.off ? x.length : `${r.on + r.off}`} days, so payday always falls at the same point in your rotation. This pattern may come from your days off rather than from being paid.</p>`}</div>`
      : html`<${Empty}>This needs at least three full pay periods. Record your pay as income to build it up${x.periods ? `. So far there ${x.periods === 1 ? 'is 1' : `are ${x.periods}`}` : ''}.<//>`}<//><//>`;
}

export function Analytics() {
  const { book, data, dates, day } = useApp();
  const [sheet, setSheet] = useState(null), close = () => setSheet(null), range = useMemo(() => studyRange(book, dates, day), [book, dates, day]);
  if (!data.accounts.length) return html`<${Head} title="Analytics" /><${Panel}><${Empty} action=${html`<a class="btn primary" href="#/accounts">Add an account</a>`}>Patterns appear here once you have some spending recorded.<//><//>`;
  return html`<${Head} title="Analytics"><${RangePicker} /><//>
    <${Unusual} /><${Compare} open=${setSheet} /><${Calendar} open=${setSheet} /><${Rotation} range=${range} open=${setSheet} /><${Payday} range=${range} />
    ${sheet?.kind === 'category' && html`<${CategorySheet} ...${sheet} onClose=${close} />`}
    ${sheet?.kind === 'spend' && html`<${SpendSheet} ...${sheet} onClose=${close} />`}`;
}
