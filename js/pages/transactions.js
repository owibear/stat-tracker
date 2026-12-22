import { html, useEffect, useMemo, useRef, useState } from 'preact';
import { TRANSFER_TYPES, TXN_TYPES, isOutsideContribution, matchTransfers, unmatchedTransfers } from '../core/finance.js';
import { blankForm, composeTxn, duplicateRows, groupOf, suggestCategory } from '../core/entry.js';
import { RANGE_PRESETS, formatDate, resolveRange, today } from '../core/dates.js';
import { formatMoney } from '../core/money.js';
import { AccountSelect, Button, CategorySelect, Empty, ErrorBox, Field, Head, IconButton, Panel, Select, useAccountOptions, useApp, useCategoryOptions, useSave } from '../ui.js';
import { lastAccount, rememberAccount } from './txn-editor.js';

/** One line: type, Tab, Enter. Keeps the date and account for the next one. */
function QuickEntry() {
  const { data, book, actions, toast, openEditor } = useApp();
  const fresh = (keep = {}) => blankForm({ date: today(), accountId: lastAccount(data.accounts), ...keep });
  const [f, setF] = useState(fresh), [touched, setTouched] = useState(false);
  const first = useRef();
  const { busy, error, run } = useSave();
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const transfer = TRANSFER_TYPES.has(f.type);
  const merchants = useMemo(() => [...new Set([...data.transactions].sort((a, b) => (a.txn_date < b.txn_date ? 1 : -1)).map((t) => t.merchant).filter(Boolean))].slice(0, 200), [data.transactions]);
  const save = async (e) => {
    e.preventDefault();
    const ok = await run(async () => {
      const { rows } = composeTxn(transfer ? { ...f, fromId: f.accountId } : f, { accountById: book.accountById, transactions: data.transactions });
      await actions.saveTxns(rows);
      rememberAccount(f.accountId);
      toast(`Added ${formatMoney(Math.abs(rows[0].amount_cents))}`);
    });
    if (ok) { setF(fresh({ date: f.date, accountId: f.accountId, type: f.type })); setTouched(false); first.current?.focus(); }
  };
  const suggest = () => { if (!touched && !transfer) set({ categoryId: suggestCategory(f.merchant, data) || f.categoryId }); };
  return html`<${Panel} flush><form class="quick" onSubmit=${save}>
    <${Field} label="Date"><input type="date" required value=${f.date} onInput=${(e) => set({ date: e.target.value })} /><//>
    <${Field} label="Merchant" cls="wide"><input ref=${first} list="merchants" value=${f.merchant} onInput=${(e) => set({ merchant: e.target.value })} onBlur=${suggest} /><datalist id="merchants">${merchants.map((m) => html`<option value=${m} />`)}</datalist><//>
    <${Field} label="Amount"><input inputmode="decimal" placeholder="0.00" required value=${f.amount} onInput=${(e) => set({ amount: e.target.value })} /><//>
    <${Field} label="Type"><${Select} value=${f.type} options=${Object.entries(TXN_TYPES).filter(([k]) => k !== 'interest' && k !== 'balance_adjustment')} onChange=${(type) => set({ type })} /><//>
    <${Field} label=${transfer ? 'From' : 'Account'}><${AccountSelect} required value=${f.accountId} onChange=${(accountId) => set({ accountId })} /><//>
    ${transfer ? html`<${Field} label="To"><${AccountSelect} required value=${f.toId} onChange=${(toId) => set({ toId })} /><//>`
      : f.type === 'income' ? html`<${Field} label="Income source"><${Select} value=${f.sourceId} placeholder="No source" options=${data.income_sources.filter((s) => !s.archived_at).map((s) => [s.id, s.name])} onChange=${(sourceId) => set({ sourceId })} /><//>`
      : html`<${Field} label="Category"><${CategorySelect} value=${f.categoryId} onChange=${(categoryId) => { setTouched(true); set({ categoryId }); }} /><//>`}
    <div class="row"><${Button} kind="primary" type="submit" busy=${busy}>Add<//><${Button} onClick=${() => openEditor({ mode: 'new', preset: transfer ? { ...f, fromId: f.accountId } : f })}>More<//></div>
    ${error && html`<div style="grid-column:1/-1"><${ErrorBox}>${error}<//></div>`}
  </form><//>`;
}

const PAGE = 100;
export function Transactions() {
  const { data, book, actions, route, attempt, confirm, openEditor } = useApp();
  const p = route.params;
  const fromParams = () => ({ q: p.q || '', preset: p.from ? 'custom' : 'all', from: p.from || '', to: p.to || '', account: p.account || '', category: p.category || '', type: p.type || '', only: p.only || '' });
  const [flt, setFlt] = useState(fromParams), [sort, setSort] = useState(['date', -1]), [shown, setShown] = useState(PAGE), [picked, setPicked] = useState(new Set());
  const [bulkCat, setBulkCat] = useState('');
  useEffect(() => { setFlt(fromParams()); setPicked(new Set()); }, [route.key]);
  const set = (patch) => { setFlt((x) => ({ ...x, ...patch })); setShown(PAGE); setPicked(new Set()); };

  const loose = useMemo(() => new Set(unmatchedTransfers(data.transactions).filter((t) => !isOutsideContribution(t)).map((t) => t.id)), [data.transactions]);
  const matches = useMemo(() => matchTransfers(data.transactions, book.accountById), [data.transactions, book]);
  const catName = (t) => { const c = book.categoryById.get(t.category_id), par = c && book.categoryById.get(c.parent_id); return c ? (par ? `${par.name} › ${c.name}` : c.name) : ''; };
  const partner = useMemo(() => { const m = new Map(); for (const t of data.transactions) if (t.transfer_group && TRANSFER_TYPES.has(t.type)) m.set(t.transfer_group, [...(m.get(t.transfer_group) || []), t]); return (t) => (t.transfer_group && TRANSFER_TYPES.has(t.type) ? m.get(t.transfer_group)?.find((x) => x.id !== t.id && x.account_id !== t.account_id) : null); }, [data.transactions]);

  const rows = useMemo(() => {
    const r = flt.preset === 'all' ? null : resolveRange(flt.preset, { from: flt.from, to: flt.to });
    const words = flt.q.toLowerCase().split(/\s+/).filter(Boolean);
    const cats = flt.category && flt.category !== 'none' ? new Set([flt.category, ...data.categories.filter((c) => c.parent_id === flt.category).map((c) => c.id)]) : null;
    const spendType = (t) => ['expense', 'refund'].includes(t.type) || (t.type === 'interest' && (book.accountById.get(t.account_id)?.is_liability || t.amount_cents < 0));
    const list = data.transactions.filter((t) => (!r || (t.txn_date >= r.from && t.txn_date <= r.to)) && (!flt.account || t.account_id === flt.account) && (!flt.type || t.type === flt.type)
      && (!cats || cats.has(t.category_id)) && (flt.category !== 'none' || (!t.category_id && spendType(t))) && (flt.only !== 'unmatched' || loose.has(t.id))
      && (!words.length || ((s) => words.every((w) => s.includes(w)))(`${t.merchant} ${t.description} ${t.notes} ${(t.tags || []).join(' ')} ${catName(t)} ${(Math.abs(t.amount_cents) / 100).toFixed(2)}`.toLowerCase())));
    const [key, dir] = sort;
    const val = { date: (t) => t.txn_date, merchant: (t) => (t.merchant || t.description).toLowerCase(), account: (t) => book.accountById.get(t.account_id)?.name.toLowerCase() || '', category: (t) => catName(t).toLowerCase() || '~', type: (t) => t.type, amount: (t) => t.amount_cents }[key];
    return list.map((t) => [val(t), t]).sort(([a, x], [b, y]) => (a < b ? -dir : a > b ? dir : x.txn_date < y.txn_date ? 1 : x.txn_date > y.txn_date ? -1 : x.id < y.id ? 1 : -1)).map(([, t]) => t);
  }, [data, book, flt, sort, loose]);

  const view = rows.slice(0, shown), chosen = rows.filter((t) => picked.has(t.id));
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const canCategorize = chosen.filter((t) => ['expense', 'refund', 'interest'].includes(t.type));
  const plural = (n) => `${n} transaction${n === 1 ? '' : 's'}`;
  const removeMany = async (list) => {
    const all = new Map(list.flatMap((t) => groupOf(t, data.transactions)).map((t) => [t.id, t]));
    const extra = all.size - list.length;
    if (!(await confirm({ title: `Delete ${plural(list.length)}?`, danger: true, action: 'Delete', body: `${extra > 0 ? `${extra} linked ${extra === 1 ? 'entry' : 'entries'} on the other side of a transfer or loan payment will be deleted too. ` : ''}This can’t be undone.` }))) return;
    if (await attempt(() => actions.deleteTxns([...all.keys()]), `Deleted ${plural(all.size)}`)) setPicked(new Set());
  };
  const bulk = async (patch, list) => { if (await attempt(() => actions.patchTxns(list, patch), `Updated ${plural(list.length)}`)) { setPicked(new Set()); setBulkCat(''); } };
  const pair = () => attempt(() => { const rowsToSave = matches.flatMap(([a, b]) => { const g = crypto.randomUUID(); return [{ ...a, transfer_group: g }, { ...b, transfer_group: g }]; }); return actions.saveTxns(rowsToSave, rowsToSave.map((t) => t.id)); }, `Matched ${matches.length} transfer${matches.length === 1 ? '' : 's'}`);
  const th = (id, label, cls) => html`<th class=${cls} aria-sort=${sort[0] === id ? (sort[1] > 0 ? 'ascending' : 'descending') : undefined}><button tabindex="0" onClick=${() => setSort([id, sort[0] === id ? -sort[1] : id === 'date' || id === 'amount' ? -1 : 1])}>${label}${sort[0] === id ? (sort[1] > 0 ? ' ↑' : ' ↓') : ''}</button></th>`;
  const filtered = flt.q || flt.preset !== 'all' || flt.account || flt.category || flt.type || flt.only;
  const accountOptions = useAccountOptions(), categoryOptions = useCategoryOptions();

  if (!data.accounts.length) return html`<${Head} title="Transactions" /><${Panel}><${Empty} action=${html`<a class="btn primary" href="#/accounts">Add an account</a>`}>Transactions belong to an account, so add one first.<//><//>`;
  return html`<${Head} title="Transactions"><a class="btn" href="#/import">Import CSV</a><//>
    <${QuickEntry} />
    ${matches.length > 0 && html`<div class="banner" style="margin-top:14px"><span class="grow">${matches.length === 1 ? '1 pair looks' : `${matches.length} pairs look`} like two sides of the same transfer.</span><${Button} icon="link" onClick=${pair}>Match ${matches.length === 1 ? 'it' : 'them'}<//></div>`}
    <div class="filters"><input class="search" type="search" aria-label="Search" placeholder="Search merchant, notes, tags or amount" value=${flt.q} onInput=${(e) => set({ q: e.target.value })} />
      <${Select} aria-label="Dates" value=${flt.preset} options=${RANGE_PRESETS} onChange=${(preset) => set({ preset })} />
      ${flt.preset === 'custom' && html`<input type="date" aria-label="From" value=${flt.from} onChange=${(e) => set({ from: e.target.value })} /><input type="date" aria-label="To" value=${flt.to} onChange=${(e) => set({ to: e.target.value })} />`}
      <${Select} aria-label="Account" value=${flt.account} placeholder="All accounts" options=${accountOptions} onChange=${(account) => set({ account })} />
      <${Select} aria-label="Category" value=${flt.category} placeholder="All categories" options=${[['none', 'Uncategorized'], ...categoryOptions]} onChange=${(category) => set({ category })} />
      <${Select} aria-label="Type" value=${flt.type} placeholder="All types" options=${Object.entries(TXN_TYPES)} onChange=${(type) => set({ type })} />
      ${(loose.size > 0 || flt.only) && html`<${Button} aria-pressed=${flt.only === 'unmatched'} onClick=${() => set({ only: flt.only ? '' : 'unmatched' })}>${flt.only ? 'Show all' : `One-sided transfers (${loose.size})`}<//>`}
      ${filtered && html`<button class="link" onClick=${() => set({ q: '', preset: 'all', from: '', to: '', account: '', category: '', type: '', only: '' })}>Clear filters</button>`}</div>
    <${Panel} flush>
      ${chosen.length > 0 && html`<div class="bulk"><b>${chosen.length} selected</b>
        ${canCategorize.length > 0 && html`<${CategorySelect} aria-label="Category for selected" placeholder="Choose a category" value=${bulkCat} onChange=${setBulkCat} /><${Button} disabled=${!bulkCat} onClick=${() => bulk({ category_id: bulkCat }, canCategorize)}>Categorize ${canCategorize.length}<//>`}
        <${Button} onClick=${() => bulk({ is_recurring: true }, chosen)}>Mark recurring<//><${Button} kind="danger" onClick=${() => removeMany(chosen)}>Delete<//><${Button} kind="ghost" onClick=${() => setPicked(new Set())}>Cancel<//></div>`}
      ${!rows.length ? html`<${Empty}>${filtered ? 'No transactions match these filters.' : 'No transactions yet. Add one above, or import a CSV file from your bank.'}<//>` : html`<table>
        <thead><tr><th><input type="checkbox" aria-label="Select all shown" checked=${view.length > 0 && view.every((t) => picked.has(t.id))} onChange=${(e) => setPicked(e.target.checked ? new Set(view.map((t) => t.id)) : new Set())} /></th>
          ${th('date', 'Date')}${th('merchant', 'Merchant')}${th('account', 'Account', 'hide-sm')}${th('category', 'Category', 'hide-sm')}${th('type', 'Type', 'hide-sm')}${th('amount', 'Amount', 'num')}<th class="hide-sm"><span class="sr">Actions</span></th></tr></thead>
        <tbody>${view.map((t) => { const a = book.accountById.get(t.account_id), other = partner(t), edit = () => openEditor({ mode: 'edit', txn: t }); return html`<tr key=${t.id} class=${`click ${picked.has(t.id) ? 'sel' : ''}`} onClick=${edit}>
          <td onClick=${(e) => e.stopPropagation()}><input type="checkbox" aria-label=${`Select ${t.merchant || 'transaction'}`} checked=${picked.has(t.id)} onChange=${() => toggle(t.id)} /></td>
          <td style="white-space:nowrap">${formatDate(t.txn_date)}</td>
          <td><span class="main-text">${t.merchant || t.description || TXN_TYPES[t.type]}</span>${(t.tags?.length > 0 || t.notes) && html`<span class="main-text small faint">${[...(t.tags || []).map((x) => `#${x}`), t.notes].filter(Boolean).join(' · ')}</span>`}</td>
          <td class="hide-sm muted">${a?.name}</td>
          <td class="hide-sm">${other ? html`<span class="muted">${t.amount_cents < 0 ? 'To' : 'From'} ${book.accountById.get(other.account_id)?.name}</span>` : isOutsideContribution(t) ? html`<span class="muted">From outside</span>` : loose.has(t.id) ? html`<span class="tag">One-sided</span>` : catName(t) || (['expense', 'refund'].includes(t.type) ? html`<span class="tag warn">Uncategorized</span>` : t.income_source_id ? html`<span class="muted">${data.income_sources.find((s) => s.id === t.income_source_id)?.name}</span>` : html`<span class="faint">—</span>`)}</td>
          <td class="hide-sm muted">${TXN_TYPES[t.type]}</td>
          <td class=${`num ${['income', 'refund'].includes(t.type) || (t.type === 'interest' && t.amount_cents > 0) ? 'up' : ''}`}>${formatMoney(t.amount_cents, { currency: a?.currency })}</td>
          <td class="hide-sm"><div class="actions"><${IconButton} icon="edit" label="Edit" onClick=${edit} /><${IconButton} icon="copy" label="Duplicate to today" onClick=${() => attempt(() => actions.saveTxns(duplicateRows(t, data.transactions, today())), 'Duplicated with today’s date')} /><${IconButton} icon="trash" label="Delete" onClick=${() => removeMany([t])} /></div></td></tr>`; })}</tbody></table>`}
      ${rows.length > 0 && html`<div class="row" style="padding:10px 14px;border-top:1px solid var(--line)"><span class="faint small grow">Showing ${view.length} of ${rows.length}</span>${rows.length > shown && html`<${Button} onClick=${() => setShown(shown + PAGE * 2)}>Show more<//>`}</div>`}
    <//>`;
}
