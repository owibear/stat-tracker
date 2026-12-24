import { html, useMemo, useState } from 'preact';
import { INCOME_KINDS, SCHEDULES, change, completeMonths, incomeOf, incomeSummary, monthlyAverage, nextPayday } from '../core/finance.js';
import { knownPrevious } from '../core/insights.js';
import { formatDate, formatMonth, formatPeriod, inRangeSafe, today } from '../core/dates.js';
import { centsToInput, formatMoney, formatPercent, parseCents } from '../core/money.js';
import { Button, Delta, Empty, ErrorBox, Field, Head, IconButton, Modal, Panel, RangePicker, Section, Select, Stat, useApp, useSave } from '../ui.js';
import { FlowSheet } from './sheets.js';
import { ScheduleRow, sortSchedules } from './schedules.js';
import { newestFirst } from './txn-row.js';

function SourceForm({ source, onClose }) {
  const { actions, toast } = useApp();
  const { busy, error, run } = useSave();
  const [f, setF] = useState(() => source ? { ...source, expected: centsToInput(source.expected_net_cents), interval: source.interval_days || '', anchor_date: source.anchor_date || '' } : { name: '', kind: 'employment', schedule: 'biweekly', anchor_date: '', interval: '', expected: '' });
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const expected = f.expected.trim() ? parseCents(f.expected) : null;
      if (f.expected.trim() && !(expected >= 0 && expected != null)) throw new Error('Expected pay isn’t a valid amount.');
      const row = { name: f.name.trim(), kind: f.kind, schedule: f.schedule, anchor_date: f.schedule === 'irregular' ? null : f.anchor_date, interval_days: f.schedule === 'custom' ? +f.interval : null, expected_net_cents: expected };
      if (source) await actions.update('income_sources', source.id, row); else await actions.insert('income_sources', row);
      toast('Income source saved'); onClose();
    });
  };
  return html`<${Modal} title=${source ? 'Edit income source' : 'Add income source'} onClose=${onClose}><form onSubmit=${save}><div class="content form"><${ErrorBox}>${error}<//>
    <${Field} label="Name"><input required maxlength="120" value=${f.name} onInput=${(e) => set({ name: e.target.value })} /><//>
    <${Field} label="Kind"><${Select} value=${f.kind} options=${Object.entries(INCOME_KINDS)} onChange=${(kind) => set({ kind })} /><//>
    <${Field} label="Schedule"><${Select} value=${f.schedule} options=${Object.entries(SCHEDULES)} onChange=${(schedule) => set({ schedule })} /><//>
    <${Field} label="Expected net pay (optional)"><input inputmode="decimal" placeholder="0.00" value=${f.expected} onInput=${(e) => set({ expected: e.target.value })} /><//>
    ${f.schedule !== 'irregular' && html`<${Field} label="A known payday" hint="Later paydays are counted from this one."><input type="date" required value=${f.anchor_date} onInput=${(e) => set({ anchor_date: e.target.value })} /><//>`}
    ${f.schedule === 'custom' && html`<${Field} label="Days between payments"><input type="number" min="1" max="366" required value=${f.interval} onInput=${(e) => set({ interval: e.target.value })} /><//>`}
  </div><footer><${Button} onClick=${onClose}>Cancel<//><${Button} kind="primary" type="submit" busy=${busy}>Save<//></footer></form><//>`;
}

export function Income() {
  const { data, book, dates, day, actions, attempt, openEditor, openRecurring } = useApp();
  const [form, setForm] = useState(null), [detail, setDetail] = useState(false), [shown, setShown] = useState(25);
  const s = useMemo(() => incomeSummary(book, data.income_sources, dates.from, dates.to), [book, data.income_sources, dates]);
  const prev = useMemo(() => knownPrevious(book, dates), [book, dates]), was = useMemo(() => prev && incomeSummary(book, data.income_sources, prev.from, prev.to).total, [book, data.income_sources, prev]);
  const done = useMemo(() => completeMonths(book, dates.from, dates.to), [book, dates]), average = monthlyAverage(done, 'income');
  const list = useMemo(() => data.transactions.filter((t) => inRangeSafe(t.txn_date, dates) && incomeOf(t, book.accountById.get(t.account_id))).sort(newestFirst), [data.transactions, book, dates]);
  const sources = [...data.income_sources].sort((a, b) => !!a.archived_at - !!b.archived_at || a.name.localeCompare(b.name));
  const nameOf = (id) => data.income_sources.find((x) => x.id === id)?.name, count = (n) => `${n} payment${n === 1 ? '' : 's'}`;
  const cards = [['Net income', 'income', formatMoney(s.total.net), was ? html`<${Delta} change=${change(s.total.net, was.net)} />` : count(s.total.count)],
    ['Monthly average', 'calendar', average == null ? '—' : formatMoney(average), average == null ? 'Needs a full month' : done.length === 1 ? formatMonth(done[0].key) : `Over ${done.length} full months`],
    ['Gross pay', 'wallet', s.total.withGross ? formatMoney(s.total.gross) : '—', s.total.withGross ? `From ${count(s.total.withGross)}` : 'None recorded'],
    ['Payroll deductions', 'reports', s.total.withGross ? formatMoney(s.total.deductions) : '—', s.total.withGross ? `${formatPercent(s.total.deductions / s.total.gross)} of gross` : '']];
  const plan = (x) => (x.schedule === 'custom' ? `Every ${x.interval_days} days` : SCHEDULES[x.schedule]);
  return html`<${Head} title="Income"><${RangePicker} /><${Button} kind="primary" icon="plus" disabled=${!data.accounts.length} onClick=${() => openEditor({ mode: 'new', preset: { type: 'income' } })}>Record income<//><//>
    <${Section} title="Summary" when=${formatPeriod(dates)} note=${prev ? `Compared with ${formatPeriod(prev)}` : null}><div class="stats">${cards.map(([label, icon, value, sub]) => html`<${Stat} key=${label} label=${label} icon=${icon} tone="green" value=${value} sub=${sub} onClick=${() => setDetail(true)} />`)}</div><//>
    <div class="stack">
      <${Panel} title="Income sources" flush actions=${html`<${Button} onClick=${() => setForm({})}>Add source<//>`}>${sources.length ? html`<table class="fold"><thead><tr><th>Source</th><th class="hide-md">Schedule</th><th>Next payday</th><th class="num">This period</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${sources.map((x) => { const next = x.archived_at ? null : nextPayday(x, today()); return html`<tr key=${x.id} class=${x.archived_at ? 'off' : ''}>
        <td class="lead"><span style="font-weight:550">${x.name}</span>${x.is_sample && html` <span class="tag">Sample</span>`}<div class="small faint" style="font-weight:400">${INCOME_KINDS[x.kind]}<span class="only-md">, ${plan(x).toLowerCase()}</span></div></td><td class="gone hide-md muted">${plan(x)}</td>
        <td class="u1" data-l=${next ? 'Next:' : null}>${next ? formatDate(next) : html`<span class="faint hide-sm">—</span>`}${next && x.expected_net_cents != null && html`<div class="small faint">About ${formatMoney(x.expected_net_cents)}</div>`}</td><td class="num end">${formatMoney(s.rows.find((r) => r.id === x.id)?.net || 0)}</td>
        <td class="u2"><div class="actions"><${IconButton} icon="edit" label=${`Edit ${x.name}`} onClick=${() => setForm({ source: x })} /><${IconButton} icon=${x.archived_at ? 'restore' : 'archive'} label=${`${x.archived_at ? 'Restore' : 'Archive'} ${x.name}`} onClick=${() => attempt(() => actions.update('income_sources', x.id, { archived_at: x.archived_at ? null : new Date().toISOString() }), x.archived_at ? 'Source restored' : 'Source archived')} /></div></td></tr>`; })}</tbody></table>` : html`<${Empty}>Add your employer and any other sources to track them separately.<//>`}<//>
      <${Panel} title="Repeating income" flush actions=${html`<${Button} disabled=${!data.accounts.length} onClick=${() => openRecurring({ preset: { type: 'income' } })}>Add repeating income<//>`}>${data.recurring.some((r) => r.type === 'income') ? html`<div class="list">${sortSchedules(data.recurring.filter((r) => r.type === 'income'), day).map((r) => html`<${ScheduleRow} key=${r.id} item=${r} />`)}</div>` : html`<${Empty}>Income that’s the same each time can be recorded for you on its date.<//>`}<//>
      <${Panel} title="Payments" flush actions=${list.length > 0 && html`<span class="muted small" style="padding-right:4px">${count(list.length)}</span>`}>${list.length ? html`<table class="fold"><thead><tr><th>Date</th><th>From</th><th class="num">Gross</th><th class="num hide-md">Deductions</th><th class="num">Net</th></tr></thead><tbody>${list.slice(0, shown).map((t) => html`<tr key=${t.id} class="click" onClick=${() => openEditor({ mode: 'edit', txn: t })}>
        <td class="gone muted" style="white-space:nowrap">${formatDate(t.txn_date)}</td><td class="lead"><button type="button" class="link main-text" style="color:var(--ink);font-weight:550;max-width:100%">${t.merchant || t.description || 'Income'}</button><span class="small faint" style="font-weight:400"><span class="only-sm">${formatDate(t.txn_date)}, </span>${nameOf(t.income_source_id) || (t.type === 'interest' ? 'Interest earned' : 'No source')}</span></td>
        <td class="gone num muted">${formatMoney(t.gross_cents)}</td><td class="gone hide-md num muted">${formatMoney(t.deductions_cents)}</td><td class="num end up" style="font-weight:550">${formatMoney(t.amount_cents, { currency: book.accountById.get(t.account_id)?.currency, plus: true })}</td></tr>`)}</tbody></table>
        ${list.length > shown && html`<div class="row" style="padding:10px 16px;border-top:1px solid var(--line)"><span class="faint small grow">Showing ${shown} of ${list.length}</span><${Button} onClick=${() => setShown(shown + 100)}>Show more<//></div>`}` : html`<${Empty}>No income recorded in this period.<//>`}<//>
    </div>
    ${detail && html`<${FlowSheet} id="income" range=${dates} prev=${prev} onClose=${() => setDetail(false)} />`}
    ${form && html`<${SourceForm} source=${form.source} onClose=${() => setForm(null)} />`}`;
}
