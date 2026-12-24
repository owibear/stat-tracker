import { html, useMemo, useState } from 'preact';
import { ACCESSIBILITY, ACCOUNT_TYPES, accountStatement, positionAt, upcomingByAccount } from '../core/finance.js';
import { setAside } from '../core/goals.js';
import { GROUPS } from '../core/insights.js';
import { addDays, addMonths, diffDays, formatDate, formatDay, isDate, maxDate, startOfMonth, today } from '../core/dates.js';
import { centsToInput, formatMoney, parseCents } from '../core/money.js';
import { LineChart } from '../charts.js';
import { Button, Check, Chip, Empty, ErrorBox, Expand, Field, Head, Icon, IconButton, Modal, Panel, Section, Select, useApp, useRemembered, useSave } from '../ui.js';
import { PositionSheet, Sums, Wealth, historyPoints } from './sheets.js';
import { TxnRow, newestFirst } from './txn-row.js';

const MARKET = new Set(['tfsa', 'fhsa', 'rrsp', 'dcpp', 'investment', 'other_asset']);

function AccountForm({ account, onClose }) {
  const { actions, toast, data } = useApp();
  const { busy, error, run } = useSave();
  const [f, setF] = useState(() => account ? { ...account, opening: centsToInput(account.is_liability ? -account.opening_balance_cents : account.opening_balance_cents) }
    : { name: '', institution: '', type: 'chequing', opening: '', opening_date: today(), currency: 'CAD', accessibility: 'cash', counts_against_liquid: true, notes: '' });
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const liability = ACCOUNT_TYPES[f.type].liability;
  const locked = account && [...data.transactions, ...data.snapshots].some((t) => t.account_id === account.id);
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
    <${Field} label="Type"><${Select} value=${f.type} options=${types} onChange=${(type) => set({ type, accessibility: ACCOUNT_TYPES[type].access, counts_against_liquid: type !== 'mortgage' })} /><//>
    <${Field} label=${liability ? 'Amount owed at opening' : 'Opening balance'}><input inputmode="decimal" placeholder="0.00" value=${f.opening} onInput=${(e) => set({ opening: e.target.value })} /><//>
    <${Field} label="Opening date"><input type="date" required value=${f.opening_date} onInput=${(e) => set({ opening_date: e.target.value })} /><//>
    <p class="full small faint">The opening balance is the balance at the start of the opening date. Transactions from that day on are added to it.</p>
    ${liability ? html`<${Check} full checked=${f.counts_against_liquid} onChange=${(counts_against_liquid) => set({ counts_against_liquid })}>Subtract this debt from liquid net worth<//>`
      : html`<${Field} label="Accessibility" full hint=${ACCOUNT_TYPES[f.type].rule}><${Select} value=${f.accessibility} options=${Object.entries(ACCESSIBILITY).filter(([k]) => k !== 'liability')} onChange=${(accessibility) => set({ accessibility })} /><//>`}
    <${Field} label="Financial institution (optional)"><input maxlength="120" value=${f.institution} onInput=${(e) => set({ institution: e.target.value })} /><//>
    <${Field} label="Currency" hint=${locked ? 'Can’t change once there are transactions or balance updates.' : null}><input required maxlength="3" disabled=${locked} value=${f.currency} onInput=${(e) => set({ currency: e.target.value.toUpperCase() })} /><//>
    <${Field} label="Notes (optional)" full><textarea value=${f.notes} onInput=${(e) => set({ notes: e.target.value })}></textarea><//>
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
    <${Field} label=${account.is_liability ? 'Amount owed' : 'Balance'}><input autofocus inputmode="decimal" placeholder="0.00" required value=${f.balance} onInput=${(e) => set({ balance: e.target.value })} /><//>
    <${Field} label="At the end of"><input type="date" required value=${f.date} onInput=${(e) => set({ date: e.target.value })} /><//>
    <${Field} label="Reason"><${Select} value=${f.kind} options=${[['valuation', 'Market value changed'], ['reconciliation', 'Matching my statement']]} onChange=${(kind) => set({ kind })} /><//>
    ${diff != null && html`<p class="small muted">${diff === 0 ? 'This matches your recorded transactions.' : html`Recorded transactions give ${formatMoney(sign * recorded)}. The difference of ${formatMoney(diff, { plus: true })} will show as ${f.kind === 'valuation' ? 'a change in market value' : 'an unexplained difference'}, not as income or spending.`}</p>`}
    <${Field} label="Notes (optional)"><input value=${f.notes} onInput=${(e) => set({ notes: e.target.value })} /><//>
  </div><footer><${Button} onClick=${onClose}>Cancel<//><${Button} kind="primary" type="submit" busy=${busy}>Save<//></footer></form><//>`;
}

function AccountDetail({ account, onClose, onEdit, onBalance }) {
  const { book, data, actions, attempt, confirm, openEditor } = useApp();
  const [calc, setCalc] = useState(false), [updates, setUpdates] = useState(false);
  const owes = account.is_liability, sign = owes ? -1 : 1, now = today(), currency = account.currency, g = GROUPS[account.accessibility], type = ACCOUNT_TYPES[account.type];
  const history = useMemo(() => {
    const start = maxDate(account.opening_date, addMonths(now, -12)), ledger = book.ledgers.get(account.id), out = [], step = Math.max(1, Math.ceil(diffDays(start, now) / 60));
    for (let d = now; d >= start; d = addDays(d, -step)) out.unshift({ date: d, balance: sign * ledger.at(d) });
    return historyPoints(out, 'balance');
  }, [book, account, now]);
  const snaps = data.snapshots.filter((s) => s.account_id === account.id).sort((a, b) => (a.as_of < b.as_of ? 1 : -1));
  const gaps = new Map(book.ledgers.get(account.id).gaps.map((x) => [x.date, x.amount]));
  const txns = useMemo(() => data.transactions.filter((t) => t.account_id === account.id).sort(newestFirst), [data.transactions, account.id]), count = txns.length;
  const balance = book.balance(account.id, now) ?? 0, s = accountStatement(book, account, now);
  const soon = upcomingByAccount(book, now).get(account.id), held = useMemo(() => setAside(book, data.goals, data.moves, now).get(account.id), [book, data.goals, data.moves, account.id, now]);
  const archive = async () => {
    if (!account.archived_at && balance !== 0 && !(await confirm({ title: 'Archive this account?', action: 'Archive', body: `It still has a balance of ${formatMoney(sign * balance, { currency })}, which will keep counting toward your net worth. If the account is closed, update its balance to zero first.` }))) return;
    if (await attempt(() => actions.update('accounts', account.id, { archived_at: account.archived_at ? null : new Date().toISOString() }), account.archived_at ? 'Account restored' : 'Account archived')) onClose();
  };
  const remove = async () => { if (await confirm({ title: `Delete ${account.name}?`, danger: true, action: 'Delete', body: 'The account and its balance history will be deleted. This can’t be undone.' })) if (await attempt(() => actions.remove('accounts', account.id), 'Account deleted')) onClose(); };
  const removeSnap = async (x) => { if (await confirm({ title: 'Delete this balance?', danger: true, action: 'Delete', body: 'Later balances will be recalculated from transactions.' })) attempt(() => actions.remove('balance_snapshots', x.id), 'Balance deleted'); };
  // A liability is stored as a negative balance. Shown as an amount owed, charges add to it and payments reduce it.
  const parts = s && (owes ? [['Owed when opened', -s.opening], ['Purchases, interest and other charges', -s.moneyOut], ['Payments and refunds', -s.moneyIn]] : [['Opening balance', s.opening], ['Money in', s.moneyIn], ['Money out', s.moneyOut]]);
  return html`<${Modal} title=${account.name} onClose=${onClose}><div class="content stack">
    <div class="row" style="gap:14px;align-items:flex-start"><${Chip} icon=${g.icon} tone=${g.tone} /><div class="grow"><div class="muted small">${owes ? 'Owing today' : 'Balance today'}</div><div class="big">${formatMoney(sign * balance, { currency })}</div>
      ${held && html`<div class="small" style=${held.left < 0 ? 'color:var(--amber-text)' : ''}>${formatMoney(held.cents, { currency })} set aside for goals, ${held.left < 0 ? `${formatMoney(-held.left, { currency })} more than it holds` : `${formatMoney(held.left, { currency })} left`}</div>`}
      ${soon && html`<div class="small" style="color:var(--amber-text)">${formatMoney(soon.cents, { currency, plus: true })} upcoming, ${soon.count > 1 ? `${soon.count} entries, next` : 'on'} ${formatDate(soon.next)}</div>`}
      ${currency !== 'CAD' && html`<div class="faint small">${formatMoney(sign * book.toBase(balance, account.id))} in Canadian dollars</div>`}<div class="muted small">${[type.label, account.institution, account.archived_at && 'Archived'].filter(Boolean).join(' · ')}</div></div></div>
    ${history.points.length > 1 && html`<${LineChart} name=${owes ? 'Owing' : 'Balance'} color=${`var(--${g.tone})`} height=${176} ...${history} />`}
    <div class=${`aside t-${g.tone}`}><b style="color:var(--ink)">${ACCESSIBILITY[account.accessibility]}.</b> ${owes ? (account.counts_against_liquid ? 'Subtracted from both total and liquid net worth.' : 'Subtracted from total net worth, but not from liquid net worth.') : type.rule || `${g.text}.`}</div>
    ${s && html`<div class="box"><${Expand} open=${calc} onToggle=${() => setCalc(!calc)}>How this balance is worked out<//>${calc && html`<div style="padding:2px 16px 8px"><${Sums} currency=${currency} rows=${[...parts, ['Market value changes', sign * s.valuation], ['Differences from statements', sign * s.reconciliation], [owes ? 'Owing today' : 'Balance today', sign * s.balance, 'sum']]} /><p class="small faint" style="padding:4px 0 6px">Opened ${formatDate(account.opening_date)}. Counts recorded transactions up to today.</p></div>`}
      <${Expand} open=${updates} onToggle=${() => setUpdates(!updates)}>Balance updates (${snaps.length})<//>${updates && (snaps.length ? html`<div style="max-height:260px;overflow:auto"><table class="fold"><thead><tr><th>Date</th><th class="num">Balance</th><th class="num">Difference</th><th></th></tr></thead><tbody>${snaps.map((x) => html`<tr key=${x.id}><td class="lead">${formatDate(x.as_of)}<div class="small faint" style="font-weight:400">${x.kind === 'valuation' ? 'Market value' : 'Statement'}${x.notes && `: ${x.notes}`}</div></td><td class="num end">${formatMoney(sign * x.balance_cents, { currency })}</td><td class="num u1 muted" data-l="Not from transactions:">${gaps.has(x.as_of) ? formatMoney(sign * gaps.get(x.as_of), { currency, plus: true }) : '—'}</td><td class="u2"><div class="actions"><${IconButton} icon="edit" label="Edit balance" onClick=${() => onBalance(x)} /><${IconButton} icon="trash" label="Delete balance" onClick=${() => removeSnap(x)} /></div></td></tr>`)}</tbody></table></div>` : html`<p class="muted small" style="padding:4px 16px 14px">None yet. Update the balance to match a statement or record a new market value.</p>`)}</div>`}
    ${held && html`<div><div class="row"><h3 class="grow" style="margin:0">Set aside for goals</h3><a class="link small" href="#/goals" onClick=${onClose}>Open Goals</a></div><${Sums} currency=${currency} rows=${[['Balance today', balance], ...held.goals.map((g) => [g.goal.name, -g.cents, 'in']), ['Left', held.left, 'sum']]} /></div>`}
    <div><div class="row" style="margin-bottom:8px"><h3 class="grow" style="margin:0">Transactions</h3>${count > 0 && html`<a class="link small" href=${`#/transactions?account=${account.id}`} onClick=${onClose}>View all ${count}</a>`}</div>
      ${count ? html`<div class="box list">${txns.slice(0, 5).map((t) => html`<${TxnRow} key=${t.id} t=${t} plain="account" />`)}</div>` : html`<p class="muted small">None recorded in this account yet.</p>`}
      ${!account.archived_at && html`<div style="margin-top:10px"><${Button} icon="plus" onClick=${() => openEditor({ mode: 'new', preset: { accountId: account.id } })}>Add transaction<//></div>`}</div>
    ${account.notes && html`<div><h3>Notes</h3><p class="muted">${account.notes}</p></div>`}
  </div><footer>${count === 0 && html`<${Button} kind="danger left" onClick=${remove}>Delete<//>`}<${Button} icon=${account.archived_at ? 'restore' : 'archive'} onClick=${archive}>${account.archived_at ? 'Restore' : 'Archive'}<//><${Button} icon="edit" onClick=${onEdit}>Edit<//><${Button} kind="primary" onClick=${() => onBalance(null)}>Update balance<//></footer><//>`;
}

export function Accounts() {
  const { data, book } = useApp();
  const [open, setOpen] = useState(null), [form, setForm] = useState(null), [snap, setSnap] = useState(null), [archived, setArchived] = useState(false), [measure, setMeasure] = useState(null);
  const [shut, setShut] = useRemembered('stat-trax-groups', {});
  const now = today(), before = addDays(startOfMonth(now), -1), openAccount = data.accounts.find((a) => a.id === open);
  const p = useMemo(() => positionAt(book, now), [book, now]), was = useMemo(() => { const w = positionAt(book, before); return w.tracked ? w : null; }, [book, before]);
  const last = useMemo(() => { const m = new Map(); const see = (id, d) => { if (d <= now && (!m.has(id) || m.get(id) < d)) m.set(id, d); }; data.transactions.forEach((t) => see(t.account_id, t.txn_date)); data.snapshots.forEach((s) => see(s.account_id, s.as_of)); return m; }, [data]);
  const soon = useMemo(() => upcomingByAccount(book, now), [book, now]), held = useMemo(() => setAside(book, data.goals, data.moves, now), [book, data.goals, data.moves, now]);
  const inBase = (a) => book.toBase(book.balance(a.id, now) ?? 0, a.id);
  const groups = Object.entries(ACCESSIBILITY).map(([key, label]) => {
    const all = data.accounts.filter((a) => a.accessibility === key).sort((a, b) => !!a.archived_at - !!b.archived_at || a.sort_order - b.sort_order), list = all.filter((a) => archived || !a.archived_at);
    return { key, label, list, live: all.filter((a) => !a.archived_at).length, total: all.reduce((s, a) => s + inBase(a), 0), tucked: all.filter((a) => !list.includes(a)).reduce((s, a) => s + inBase(a), 0) };
  }).filter((g) => g.list.length || g.tucked);
  const hidden = data.accounts.filter((a) => a.archived_at).length;
  return html`<${Head} title="Accounts">${hidden > 0 && html`<${Button} kind="ghost" onClick=${() => setArchived(!archived)}>${archived ? 'Hide archived' : `Show archived (${hidden})`}<//>`}<${Button} kind="primary" icon="plus" onClick=${() => setForm({})}>Add account<//><//>
    ${!data.accounts.length ? html`<${Panel}><${Empty} action=${html`<div class="row wrap" style="justify-content:center"><${Button} kind="primary" onClick=${() => setForm({})}>Add account<//><a class="btn" href="#/settings/data">Load sample data</a></div>`}>Add your bank accounts, cards, investments and loans with their current balances.<//><//>` : html`
    <${Section} title="Summary" kind="now" when="Balances today" note=${was ? `Change since ${formatDate(before)}` : null}><${Wealth} pos=${p} was=${was} stats=${['accessible', 'liquid', 'cash', 'restricted']} onOpen=${setMeasure} /><//>
    <${Section} title="All accounts"><div class="stack" style="gap:12px">${groups.map((g) => { const look = GROUPS[g.key], on = !shut[g.key]; return html`<section key=${g.key} class=${`panel t-${look.tone}`} aria-label=${g.label}>
      <button type="button" class="group-head" aria-expanded=${on} onClick=${() => setShut({ ...shut, [g.key]: on })}><${Chip} icon=${look.icon} tone=${look.tone} /><span class="grow"><span class="name">${g.label}</span><span class="small faint">${g.live} account${g.live === 1 ? '' : 's'}<span class="hide-sm"> · ${look.text}</span></span></span><span class="value">${formatMoney(g.total)}</span><${Icon} name="down" size=${16} cls="chev" /></button>
      ${on && html`<div class="list" style="border-top:1px solid var(--line)">${g.list.map((a) => { const b = book.balance(a.id, now), cad = a.currency === 'CAD'; return html`<button type="button" key=${a.id} class=${`item-row plain ${a.archived_at ? 'off' : ''}`} onClick=${() => setOpen(a.id)}>
          <span class="main"><span class="title">${a.name}</span><span class="meta">${[ACCOUNT_TYPES[a.type].label, a.institution, ACCOUNT_TYPES[a.type].conditional && a.accessibility !== 'restricted' && 'withdrawal conditions', a.is_sample && 'sample', a.archived_at && 'archived'].filter(Boolean).join(' · ')}</span></span>
          <span class="amt">${b == null ? html`<span class="faint" style="font-weight:400">Opens ${formatDate(a.opening_date)}</span>` : formatMoney(b, { currency: a.currency })}<small>${!cad && b != null ? `${formatMoney(book.toBase(b, a.id))} CAD` : last.has(a.id) ? `Updated ${formatDay(last.get(a.id))}` : ''}</small>${held.has(a.id) && html`<small style=${held.get(a.id).left < 0 ? 'color:var(--amber-text)' : ''}>${formatMoney(held.get(a.id).cents, { currency: a.currency })} for goals</small>`}${soon.has(a.id) && html`<small style="color:var(--amber-text)">${formatMoney(soon.get(a.id).cents, { currency: a.currency, plus: true })} upcoming</small>`}</span><${Icon} name="right" size=${14} /></button>`; })}
        ${g.tucked !== 0 && html`<div class="small faint" style="padding:10px 16px;border-top:1px solid var(--line)">The total includes ${formatMoney(g.tucked)} in archived accounts. <button type="button" class="link" onClick=${() => setArchived(true)}>Show them</button></div>`}</div>`}</section>`; })}</div><//>`}
    ${measure && html`<${PositionSheet} id=${measure} date=${now} before=${before} onClose=${() => setMeasure(null)} />`}
    ${openAccount && html`<${AccountDetail} key=${open} account=${openAccount} onClose=${() => setOpen(null)} onEdit=${() => setForm({ account: openAccount })} onBalance=${(s) => setSnap({ account: openAccount, snapshot: s })} />`}
    ${form && html`<${AccountForm} account=${form.account} onClose=${() => setForm(null)} />`}
    ${snap && html`<${BalanceForm} ...${snap} onClose=${() => setSnap(null)} />`}`;
}
