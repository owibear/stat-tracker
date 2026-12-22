import { html, useMemo, useState } from 'preact';
import { ACCESSIBILITY, ACCOUNT_TYPES, positionAt } from '../core/finance.js';
import { addMonths, formatDate, formatDay, isDate, maxDate, today } from '../core/dates.js';
import { centsToInput, formatMoney, parseCents } from '../core/money.js';
import { LineChart } from '../charts.js';
import { Button, Check, Empty, ErrorBox, Field, Head, IconButton, Modal, Panel, Select, useApp, useSave } from '../ui.js';

const MARKET = new Set(['tfsa', 'fhsa', 'rrsp', 'dcpp', 'investment', 'other_asset']);

function AccountForm({ account, onClose }) {
  const { actions, toast, data } = useApp();
  const { busy, error, run } = useSave();
  const [f, setF] = useState(() => account ? { ...account, opening: centsToInput(account.is_liability ? -account.opening_balance_cents : account.opening_balance_cents) }
    : { name: '', institution: '', type: 'chequing', opening: '', opening_date: today(), currency: 'CAD', accessibility: 'cash', counts_against_liquid: true, notes: '' });
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const liability = ACCOUNT_TYPES[f.type].liability;
  const locked = account && data.transactions.some((t) => t.account_id === account.id);
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const cents = parseCents(f.opening || '0');
      if (cents == null) throw new Error('Opening balance isn’t a valid amount.');
      if (!isDate(f.opening_date)) throw new Error('Enter a valid opening date.');
      if (!/^[A-Z]{3}$/.test(f.currency)) throw new Error('Use a three-letter currency code, such as CAD or USD.');
      const row = { name: f.name.trim(), institution: f.institution.trim(), type: f.type, opening_balance_cents: cents === 0 ? 0 : liability ? -cents : cents, opening_date: f.opening_date, currency: f.currency,
        is_liability: liability, accessibility: liability ? 'liability' : f.accessibility, counts_against_liquid: f.counts_against_liquid, notes: f.notes.trim() };
      if (account) await actions.update('accounts', account.id, row); else await actions.insert('accounts', { ...row, sort_order: data.accounts.length });
      toast(account ? 'Account saved' : 'Account added');
      onClose();
    });
  };
  const types = Object.entries(ACCOUNT_TYPES).filter(([, t]) => !locked || t.liability === account.is_liability).map(([k, t]) => [k, t.label]);
  return html`<${Modal} title=${account ? 'Edit account' : 'Add account'} onClose=${onClose}><form onSubmit=${save}><div class="content form"><${ErrorBox}>${error}<//>
    <${Field} label="Name"><input required maxlength="120" value=${f.name} onInput=${(e) => set({ name: e.target.value })} /><//>
    <${Field} label="Financial institution"><input maxlength="120" value=${f.institution} onInput=${(e) => set({ institution: e.target.value })} /><//>
    <${Field} label="Type"><${Select} value=${f.type} options=${types} onChange=${(type) => set({ type, accessibility: ACCOUNT_TYPES[type].access, counts_against_liquid: type !== 'mortgage' })} /><//>
    ${liability ? html`<${Field} label="Designation"><input disabled value="Liability" /><//>` : html`<${Field} label="Accessibility"><${Select} value=${f.accessibility} options=${Object.entries(ACCESSIBILITY).filter(([k]) => k !== 'liability')} onChange=${(accessibility) => set({ accessibility })} /><//>`}
    <${Field} label=${liability ? 'Amount owed at opening' : 'Opening balance'}><input inputmode="decimal" placeholder="0.00" value=${f.opening} onInput=${(e) => set({ opening: e.target.value })} /><//>
    <${Field} label="Opening date"><input type="date" required value=${f.opening_date} onInput=${(e) => set({ opening_date: e.target.value })} /><//>
    <p class="full small faint">The opening balance is the balance at the start of the opening date. Transactions from that day on are added to it.</p>
    <${Field} label="Currency" hint=${locked ? 'Can’t change once there are transactions.' : null}><input required maxlength="3" disabled=${locked} value=${f.currency} onInput=${(e) => set({ currency: e.target.value.toUpperCase() })} /><//><span></span>
    ${liability && html`<${Check} full checked=${f.counts_against_liquid} onChange=${(counts_against_liquid) => set({ counts_against_liquid })}>Subtract this debt from liquid net worth<//>`}
    <${Field} label="Notes" full><textarea value=${f.notes} onInput=${(e) => set({ notes: e.target.value })}></textarea><//>
  </div><footer><${Button} onClick=${onClose}>Cancel<//><${Button} kind="primary" type="submit" busy=${busy}>Save<//></footer></form><//>`;
}

function BalanceForm({ account, snapshot, onClose }) {
  const { actions, book, toast } = useApp();
  const { busy, error, run } = useSave();
  const sign = account.is_liability ? -1 : 1, market = MARKET.has(account.type);
  const [f, setF] = useState(() => snapshot ? { date: snapshot.as_of, balance: centsToInput(sign * snapshot.balance_cents), kind: snapshot.kind, notes: snapshot.notes } : { date: today(), balance: '', kind: market ? 'valuation' : 'reconciliation', notes: '' });
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const typed = parseCents(f.balance), recorded = isDate(f.date) && !snapshot ? book.balance(account.id, f.date) : null;
  const diff = typed != null && recorded != null ? sign * typed - recorded : null;
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      if (typed == null) throw new Error('Enter the balance as an amount.');
      if (f.date < account.opening_date) throw new Error(`Choose a date on or after the opening date, ${formatDate(account.opening_date)}.`);
      if (f.date > today()) throw new Error('The date can’t be in the future.');
      const row = { as_of: f.date, balance_cents: typed === 0 ? 0 : sign * typed, kind: f.kind, notes: f.notes.trim() };
      if (snapshot) await actions.update('balance_snapshots', snapshot.id, row); else await actions.insert('balance_snapshots', { account_id: account.id, ...row });
      toast('Balance updated');
      onClose();
    });
  };
  return html`<${Modal} title=${snapshot ? 'Edit balance' : `Update balance: ${account.name}`} size="slim" onClose=${onClose}><form onSubmit=${save}><div class="content stack"><${ErrorBox}>${error}<//>
    <${Field} label="Balance at the end of"><input type="date" required value=${f.date} onInput=${(e) => set({ date: e.target.value })} /><//>
    <${Field} label=${account.is_liability ? 'Amount owed' : 'Balance'}><input autofocus inputmode="decimal" placeholder="0.00" required value=${f.balance} onInput=${(e) => set({ balance: e.target.value })} /><//>
    <${Field} label="Reason"><${Select} value=${f.kind} options=${[['valuation', 'Market value changed'], ['reconciliation', 'Matching my statement']]} onChange=${(kind) => set({ kind })} /><//>
    ${diff != null && html`<p class="small muted">${diff === 0 ? 'This matches your recorded transactions.' : html`Recorded transactions give ${formatMoney(sign * recorded)}. The difference of ${formatMoney(diff, { plus: true })} will show as ${f.kind === 'valuation' ? 'a change in market value' : 'an unexplained difference'}, not as income or spending.`}</p>`}
    <${Field} label="Notes"><input value=${f.notes} onInput=${(e) => set({ notes: e.target.value })} /><//>
  </div><footer><${Button} onClick=${onClose}>Cancel<//><${Button} kind="primary" type="submit" busy=${busy}>Save<//></footer></form><//>`;
}

function AccountDetail({ account, onClose, onEdit, onBalance }) {
  const { book, data, actions, attempt, confirm } = useApp();
  const sign = account.is_liability ? -1 : 1, now = today(), currency = account.currency;
  const points = useMemo(() => {
    const start = maxDate(account.opening_date, addMonths(now, -12)), ledger = book.ledgers.get(account.id), out = [];
    const span = Math.max(1, (Date.parse(now) - Date.parse(start)) / 86400000), step = Math.max(1, Math.ceil(span / 60));
    for (let t = Date.parse(now); t >= Date.parse(start); t -= step * 86400000) { const d = new Date(t).toISOString().slice(0, 10); out.unshift({ label: formatDate(d), short: formatDay(d), value: sign * ledger.at(d) }); }
    return out;
  }, [book, account]);
  const snaps = data.snapshots.filter((s) => s.account_id === account.id).sort((a, b) => (a.as_of < b.as_of ? 1 : -1));
  const gaps = new Map(book.ledgers.get(account.id).gaps.map((g) => [g.date, g.amount]));
  const count = data.transactions.filter((t) => t.account_id === account.id).length;
  const balance = book.balance(account.id, now) ?? 0;
  const archive = async () => {
    if (!account.archived_at && balance !== 0 && !(await confirm({ title: 'Archive this account?', action: 'Archive', body: `It still has a balance of ${formatMoney(sign * balance, { currency })}, which will keep counting toward your net worth. If the account is closed, update its balance to zero first.` }))) return;
    if (await attempt(() => actions.update('accounts', account.id, { archived_at: account.archived_at ? null : new Date().toISOString() }), account.archived_at ? 'Account restored' : 'Account archived')) onClose();
  };
  const remove = async () => { if (await confirm({ title: `Delete ${account.name}?`, danger: true, action: 'Delete', body: 'The account and its balance history will be deleted. This can’t be undone.' })) if (await attempt(() => actions.remove('accounts', account.id), 'Account deleted')) onClose(); };
  const removeSnap = async (s) => { if (await confirm({ title: 'Delete this balance?', danger: true, action: 'Delete', body: 'Later balances will be recalculated from transactions.' })) attempt(() => actions.remove('balance_snapshots', s.id), 'Balance deleted'); };
  return html`<${Modal} title=${account.name} size="wide" onClose=${onClose}><div class="content stack">
    <div class="row wrap" style="gap:28px"><div><div class="muted small">${account.is_liability ? 'Owing' : 'Balance'}</div><div style="font-size:24px;font-weight:600">${formatMoney(sign * balance, { currency })}</div></div>
      <div class="muted small">${ACCOUNT_TYPES[account.type].label}${account.institution && `, ${account.institution}`}<br />Opened ${formatDate(account.opening_date)} at ${formatMoney(sign * account.opening_balance_cents, { currency })}</div>
      <a class="link" style="margin-left:auto" href=${`#/transactions?account=${account.id}`} onClick=${onClose}>${count} transaction${count === 1 ? '' : 's'}</a></div>
    ${account.notes && html`<p class="muted">${account.notes}</p>`}
    ${points.length > 1 && html`<${LineChart} points=${points} name=${account.is_liability ? 'Owing' : 'Balance'} height=${190} />`}
    <div><div class="row" style="margin-bottom:6px"><h2 class="grow">Balance updates</h2><${Button} onClick=${() => onBalance(null)}>Update balance<//></div>
      ${snaps.length ? html`<div style="max-height:220px;overflow:auto"><table><thead><tr><th>Date</th><th>Reason</th><th class="num">Balance</th><th class="num">Not from transactions</th><th></th></tr></thead><tbody>${snaps.map((s) => html`<tr key=${s.id}><td>${formatDate(s.as_of)}</td><td class="muted">${s.kind === 'valuation' ? 'Market value' : 'Statement'}${s.notes && `: ${s.notes}`}</td><td class="num">${formatMoney(sign * s.balance_cents, { currency })}</td><td class="num muted">${gaps.has(s.as_of) ? formatMoney(gaps.get(s.as_of), { currency, plus: true }) : '—'}</td><td><div class="actions"><${IconButton} icon="edit" label="Edit balance" onClick=${() => onBalance(s)} /><${IconButton} icon="trash" label="Delete balance" onClick=${() => removeSnap(s)} /></div></td></tr>`)}</tbody></table></div>` : html`<p class="muted small">None yet. Update the balance to match a statement or record a new market value.</p>`}</div>
  </div><footer>${count === 0 && html`<${Button} kind="danger left" onClick=${remove}>Delete<//>`}<${Button} icon=${account.archived_at ? 'restore' : 'archive'} onClick=${archive}>${account.archived_at ? 'Restore' : 'Archive'}<//><${Button} icon="edit" onClick=${onEdit}>Edit<//></footer><//>`;
}

export function Accounts() {
  const { data, book } = useApp();
  const [open, setOpen] = useState(null), [form, setForm] = useState(null), [snap, setSnap] = useState(null), [archived, setArchived] = useState(false);
  const now = today(), p = positionAt(book, now), openAccount = data.accounts.find((a) => a.id === open);
  const last = useMemo(() => { const m = new Map(); const see = (id, d) => { if (d <= now && (!m.has(id) || m.get(id) < d)) m.set(id, d); }; data.transactions.forEach((t) => see(t.account_id, t.txn_date)); data.snapshots.forEach((s) => see(s.account_id, s.as_of)); return m; }, [data]);
  const groups = Object.entries(ACCESSIBILITY).map(([key, label]) => ({ key, label, list: data.accounts.filter((a) => a.accessibility === key && (archived || !a.archived_at)).sort((a, b) => a.sort_order - b.sort_order) })).filter((g) => g.list.length);
  const totals = { cash: p.cash, investment: p.investments, non_liquid: p.nonLiquid, restricted: p.restricted, liability: -p.debt };
  const hidden = data.accounts.filter((a) => a.archived_at).length;
  return html`<${Head} title="Accounts">${hidden > 0 && html`<${Button} kind="ghost" onClick=${() => setArchived(!archived)}>${archived ? 'Hide archived' : `Show archived (${hidden})`}<//>`}<${Button} kind="primary" icon="plus" onClick=${() => setForm({})}>Add account<//><//>
    ${!data.accounts.length ? html`<${Panel}><${Empty} action=${html`<div class="row"><${Button} kind="primary" onClick=${() => setForm({})}>Add account<//><a class="btn" href="#/settings/data">Load sample data</a></div>`}>Add your bank accounts, cards, investments and loans with their current balances.<//><//>` : html`
    <div class="metrics">${[['Net worth', p.netWorth], ['Accessible wealth', p.accessible, 'Cash and accessible investments'], ['Liquid net worth', p.liquid, 'Accessible wealth minus debts'], ['Restricted retirement', p.restricted]].map(([l, v, s]) => html`<div class="metric"><div class="label">${l}</div><div class="value">${formatMoney(v)}</div><div class="sub">${s}</div></div>`)}</div>
    <div class="stack">${groups.map((g) => html`<${Panel} key=${g.key} flush title=${g.label} actions=${html`<b class="num" style="padding-right:4px">${formatMoney(totals[g.key])}</b>`}><table><tbody>${g.list.map((a) => { const b = book.balance(a.id, now); return html`<tr key=${a.id} class=${`click ${a.archived_at ? 'off' : ''}`} onClick=${() => setOpen(a.id)}>
      <td style="width:46%"><button class="link" style="color:var(--ink);text-align:left">${a.name}</button>${a.is_sample && html` <span class="tag">Sample</span>`}${a.archived_at && html` <span class="tag">Archived</span>`}<div class="small faint">${[ACCOUNT_TYPES[a.type].label, a.institution].filter(Boolean).join(', ')}</div></td>
      <td class="hide-sm small faint">${last.has(a.id) ? `Last activity ${formatDate(last.get(a.id))}` : 'No activity yet'}</td>
      <td class="num">${b == null ? html`<span class="faint">Opens ${formatDate(a.opening_date)}</span>` : formatMoney(b, { currency: a.currency })}</td></tr>`; })}</tbody></table><//>`)}</div>`}
    ${openAccount && html`<${AccountDetail} key=${open} account=${openAccount} onClose=${() => setOpen(null)} onEdit=${() => setForm({ account: openAccount })} onBalance=${(s) => setSnap({ account: openAccount, snapshot: s })} />`}
    ${form && html`<${AccountForm} account=${form.account} onClose=${() => setForm(null)} />`}
    ${snap && html`<${BalanceForm} ...${snap} onClose=${() => setSnap(null)} />`}`;
}
