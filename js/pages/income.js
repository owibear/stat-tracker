import { html, useMemo, useState } from 'preact';
import { INCOME_KINDS, SCHEDULES, incomeOf, incomeSummary, nextPayday } from '../core/finance.js';
import { formatDate, inRangeSafe, monthsBetween, today } from '../core/dates.js';
import { centsToInput, formatMoney, formatPercent, parseCents } from '../core/money.js';
import { Button, Empty, ErrorBox, Field, Head, IconButton, Modal, Panel, RangePicker, Select, useApp, useSave } from '../ui.js';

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
  const { data, book, dates, actions, attempt, openEditor } = useApp();
  const [form, setForm] = useState(null);
  const s = useMemo(() => incomeSummary(book, data.income_sources, dates.from, dates.to), [book, data.income_sources, dates]);
  const months = Math.max(1, monthsBetween(dates.from, dates.to).length);
  const list = useMemo(() => data.transactions.filter((t) => inRangeSafe(t.txn_date, dates) && incomeOf(t, book.accountById.get(t.account_id))).sort((a, b) => (a.txn_date < b.txn_date ? 1 : -1)).slice(0, 100), [data.transactions, book, dates]);
  const sources = [...data.income_sources].sort((a, b) => !!a.archived_at - !!b.archived_at || a.name.localeCompare(b.name));
  const nameOf = (id) => data.income_sources.find((x) => x.id === id)?.name;
  return html`<${Head} title="Income"><${RangePicker} /><${Button} kind="primary" icon="plus" disabled=${!data.accounts.length} onClick=${() => openEditor({ mode: 'new', preset: { type: 'income' } })}>Record income<//><//>
    <div class="metrics">${[['Net income', formatMoney(s.total.net), `${s.total.count} payment${s.total.count === 1 ? '' : 's'}`], ['Monthly average', formatMoney(Math.round(s.total.net / months)), months > 1 ? `Over ${months} calendar months` : 'Over this month'],
      ['Gross pay', s.total.withGross ? formatMoney(s.total.gross) : '—', s.total.withGross ? `From ${s.total.withGross} payment${s.total.withGross === 1 ? '' : 's'} with gross recorded` : 'No gross pay recorded'], ['Payroll deductions', s.total.withGross ? formatMoney(s.total.deductions) : '—', s.total.withGross ? `${formatPercent(s.total.deductions / s.total.gross)} of gross, not counted as spending` : '']].map(([l, v, sub]) => html`<div class="metric"><div class="label">${l}</div><div class="value">${v}</div><div class="sub">${sub}</div></div>`)}</div>
    <div class="stack">
      <${Panel} title="Income sources" flush actions=${html`<${Button} onClick=${() => setForm({})}>Add source<//>`}>${sources.length ? html`<table><thead><tr><th>Source</th><th class="hide-sm">Schedule</th><th>Next payday</th><th class="num">This period</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${sources.map((x) => { const next = x.archived_at ? null : nextPayday(x, today()); return html`<tr key=${x.id} class=${x.archived_at ? 'off' : ''}><td>${x.name}${x.is_sample && html` <span class="tag">Sample</span>`}<div class="small faint">${INCOME_KINDS[x.kind]}</div></td><td class="hide-sm muted">${x.schedule === 'custom' ? `Every ${x.interval_days} days` : SCHEDULES[x.schedule]}</td><td>${next ? formatDate(next) : html`<span class="faint">—</span>`}${next && x.expected_net_cents != null && html`<div class="small faint">About ${formatMoney(x.expected_net_cents)}</div>`}</td><td class="num">${formatMoney(s.rows.find((r) => r.id === x.id)?.net || 0)}</td>
        <td><div class="actions"><${IconButton} icon="edit" label="Edit source" onClick=${() => setForm({ source: x })} /><${IconButton} icon=${x.archived_at ? 'restore' : 'archive'} label=${x.archived_at ? 'Restore source' : 'Archive source'} onClick=${() => attempt(() => actions.update('income_sources', x.id, { archived_at: x.archived_at ? null : new Date().toISOString() }), x.archived_at ? 'Source restored' : 'Source archived')} /></div></td></tr>`; })}</tbody></table>` : html`<${Empty}>Add your employer and any other sources to track them separately.<//>`}<//>
      <${Panel} title="Payments" flush>${list.length ? html`<table><thead><tr><th>Date</th><th>From</th><th class="hide-sm num">Gross</th><th class="hide-sm num">Deductions</th><th class="num">Net</th></tr></thead><tbody>${list.map((t) => html`<tr key=${t.id} class="click" onClick=${() => openEditor({ mode: 'edit', txn: t })}><td style="white-space:nowrap">${formatDate(t.txn_date)}</td><td><span class="main-text">${t.merchant || t.description || 'Income'}</span><span class="small faint">${nameOf(t.income_source_id) || (t.type === 'interest' ? 'Interest earned' : 'No source')}</span></td><td class="hide-sm num muted">${formatMoney(t.gross_cents)}</td><td class="hide-sm num muted">${formatMoney(t.deductions_cents)}</td><td class="num">${formatMoney(t.amount_cents, { currency: book.accountById.get(t.account_id)?.currency })}</td></tr>`)}</tbody></table>` : html`<${Empty}>No income recorded in this period.<//>`}<//>
    </div>
    ${form && html`<${SourceForm} source=${form.source} onClose=${() => setForm(null)} />`}`;
}
