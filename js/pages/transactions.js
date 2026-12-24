import { html, useEffect, useMemo, useRef, useState } from 'preact';
import { TRANSFER_TYPES, TXN_TYPES, expenseOf, incomeOf, isOutsideContribution, matchTransfers, unmatchedTransfers } from '../core/finance.js';
import { blankForm, composeTxn, duplicateRows, groupOf, suggestCategory } from '../core/entry.js';
import { RANGE_PRESETS, formatDate, formatPeriod, maxDate, minDate, resolveRange, today } from '../core/dates.js';
import { formatMoney } from '../core/money.js';
import { AccountSelect, Button, CategorySelect, Empty, ErrorBox, Field, Head, Icon, IconButton, Panel, Select, useAccountOptions, useApp, useCategoryOptions, useNarrow, useSave } from '../ui.js';
import { lastAccount, rememberAccount } from './txn-editor.js';
import { TxnRow, balanceNote, isGain, titleOf } from './txn-row.js';

/** One line: type, Tab, Enter. Keeps the date and account for the next one. On a phone, the Add button does this job. */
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
      const note = balanceNote(book, rows);
      toast(`Added ${formatMoney(Math.abs(rows[0].amount_cents))}${note ? `. ${note}` : ''}`);
    });
    if (ok) { setF(fresh({ date: f.date, accountId: f.accountId, type: f.type })); setTouched(false); first.current?.focus(); }
  };
  const suggest = () => { if (!touched && !transfer) set({ categoryId: suggestCategory(f.merchant, data) || f.categoryId }); };
  return html`<${Panel} flush><form class="quick" aria-label="Quick entry" onSubmit=${save}>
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
const CLEAR = { q: '', preset: 'all', from: '', to: '', account: '', category: '', type: '', only: '' };
/** Filters matching the way Overview counts income and spending, which span more than one type. */
const KINDS = { spending: ['All spending', expenseOf], earnings: ['All income', incomeOf] };
const SORTS = [['date:-1', 'Newest first'], ['date:1', 'Oldest first'], ['amount:-1', 'Largest money in'], ['amount:1', 'Largest money out'], ['merchant:1', 'Merchant'], ['category:1', 'Category']];

export function Transactions() {
  const { data, book, actions, route, attempt, confirm, openEditor } = useApp();
  const p = route.params, narrow = useNarrow(), asList = useNarrow(1240);
  const fromParams = () => ({ ...CLEAR, q: p.q || '', preset: p.from || p.to ? 'custom' : 'all', from: p.from || '', to: p.to || '', account: p.account || '', category: p.category || '', type: p.type || '', only: p.only || '' });
  const [flt, setFlt] = useState(fromParams), [sort, setSort] = useState(['date', -1]), [shown, setShown] = useState(PAGE), [picked, setPicked] = useState(new Set());
  const [bulkCat, setBulkCat] = useState(''), [panel, setPanel] = useState(false), [picking, setPicking] = useState(false);
  useEffect(() => { setFlt(fromParams()); setPicked(new Set()); setShown(PAGE); }, [route.key]);
  const set = (patch) => { setFlt((x) => ({ ...x, ...patch })); setShown(PAGE); setPicked(new Set()); };

  const loose = useMemo(() => new Set(unmatchedTransfers(data.transactions).filter((t) => !isOutsideContribution(t)).map((t) => t.id)), [data.transactions]);
  const matches = useMemo(() => matchTransfers(data.transactions, book.accountById), [data.transactions, book]);
  const catName = (t) => { const c = book.categoryById.get(t.category_id), par = c && book.categoryById.get(c.parent_id); return c ? (par ? `${par.name} › ${c.name}` : c.name) : ''; };
  const partner = useMemo(() => { const m = new Map(); for (const t of data.transactions) if (t.transfer_group && TRANSFER_TYPES.has(t.type)) m.set(t.transfer_group, [...(m.get(t.transfer_group) || []), t]); return (t) => (t.transfer_group && TRANSFER_TYPES.has(t.type) ? m.get(t.transfer_group)?.find((x) => x.id !== t.id && x.account_id !== t.account_id) : null); }, [data.transactions]);

  // A custom range may be left open at either end, and works whichever way round it is entered.
  const range = useMemo(() => {
    if (flt.preset === 'all') return null;
    if (flt.preset !== 'custom') return resolveRange(flt.preset);
    if (!flt.from && !flt.to) return null;
    return flt.from && flt.to ? { from: minDate(flt.from, flt.to), to: maxDate(flt.from, flt.to) } : { from: flt.from || '0000-01-01', to: flt.to || '9999-12-31' };
  }, [flt.preset, flt.from, flt.to]);
  const rows = useMemo(() => {
    const words = flt.q.toLowerCase().split(/\s+/).filter(Boolean);
    const cats = flt.category && flt.category !== 'none' ? new Set([flt.category, ...data.categories.filter((c) => c.parent_id === flt.category).map((c) => c.id)]) : null;
    const spends = (t) => expenseOf(t, book.accountById.get(t.account_id)) !== 0;
    const isType = (t) => !flt.type || (KINDS[flt.type] ? KINDS[flt.type][1](t, book.accountById.get(t.account_id)) !== 0 : t.type === flt.type);
    const list = data.transactions.filter((t) => (!range || (t.txn_date >= range.from && t.txn_date <= range.to)) && (!flt.account || t.account_id === flt.account) && isType(t)
      && (!cats || cats.has(t.category_id)) && (flt.category !== 'none' || (!t.category_id && spends(t))) && (flt.only !== 'unmatched' || loose.has(t.id))
      && (!words.length || ((s) => words.every((w) => s.includes(w)))(`${t.merchant} ${t.description} ${t.notes} ${(t.tags || []).join(' ')} ${catName(t)} ${(Math.abs(t.amount_cents) / 100).toFixed(2)}`.toLowerCase())));
    const [key, dir] = sort;
    const val = { date: (t) => t.txn_date, merchant: (t) => (t.merchant || t.description).toLowerCase(), account: (t) => book.accountById.get(t.account_id)?.name.toLowerCase() || '', category: (t) => catName(t).toLowerCase() || '~', type: (t) => t.type, amount: (t) => t.amount_cents }[key];
    return list.map((t) => [val(t), t]).sort(([a, x], [b, y]) => (a < b ? -dir : a > b ? dir : x.txn_date < y.txn_date ? 1 : x.txn_date > y.txn_date ? -1 : x.id < y.id ? 1 : -1)).map(([, t]) => t);
  }, [data, book, flt, range, sort, loose]);
  const net = useMemo(() => rows.reduce((s, t) => s + book.toBase(t.amount_cents, t.account_id), 0), [rows, book]);

  const view = rows.slice(0, shown), chosen = rows.filter((t) => picked.has(t.id));
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const stopPicking = () => { setPicked(new Set()); setPicking(false); };
  const canCategorize = chosen.filter((t) => ['expense', 'refund', 'interest'].includes(t.type));
  const plural = (n) => `${n} transaction${n === 1 ? '' : 's'}`;
  const removeMany = async (list) => {
    const all = new Map(list.flatMap((t) => groupOf(t, data.transactions)).map((t) => [t.id, t]));
    const extra = all.size - list.length;
    if (!(await confirm({ title: `Delete ${plural(list.length)}?`, danger: true, action: 'Delete', body: `${extra > 0 ? `${extra} linked ${extra === 1 ? 'entry' : 'entries'} on the other side of a transfer or loan payment will be deleted too. ` : ''}This can’t be undone.` }))) return;
    if (await attempt(() => actions.deleteTxns([...all.keys()]), `Deleted ${plural(all.size)}`)) stopPicking();
  };
  const bulk = async (patch, list) => { if (await attempt(() => actions.patchTxns(list, patch), `Updated ${plural(list.length)}`)) { stopPicking(); setBulkCat(''); } };
  const pair = () => attempt(() => { const rowsToSave = matches.flatMap(([a, b]) => { const g = crypto.randomUUID(); return [{ ...a, transfer_group: g }, { ...b, transfer_group: g }]; }); return actions.saveTxns(rowsToSave, rowsToSave.map((t) => t.id)); }, `Matched ${matches.length} transfer${matches.length === 1 ? '' : 's'}`);
  const th = (id, label, cls) => html`<th class=${cls} aria-sort=${sort[0] === id ? (sort[1] > 0 ? 'ascending' : 'descending') : undefined}><button tabindex="0" onClick=${() => setSort([id, sort[0] === id ? -sort[1] : id === 'date' || id === 'amount' ? -1 : 1])}>${label}${sort[0] === id ? (sort[1] > 0 ? ' ↑' : ' ↓') : ''}</button></th>`;
  const accountOptions = useAccountOptions(flt.account || null), categoryOptions = useCategoryOptions('expense', flt.category || null);

  const dateLabel = !range ? '' : flt.preset !== 'custom' ? RANGE_PRESETS.find(([k]) => k === flt.preset)[1] : range.from === '0000-01-01' ? `Until ${formatDate(range.to)}` : range.to === '9999-12-31' ? `From ${formatDate(range.from)}` : formatPeriod(range);
  const active = [range && [dateLabel, { preset: 'all', from: '', to: '' }], flt.account && [book.accountById.get(flt.account)?.name || 'Account', { account: '' }],
    flt.category && [flt.category === 'none' ? 'Uncategorized' : book.categoryById.get(flt.category)?.name || 'Category', { category: '' }], flt.type && [KINDS[flt.type]?.[0] || TXN_TYPES[flt.type], { type: '' }], flt.only && ['One-sided transfers', { only: '' }]].filter(Boolean);
  const filtered = active.length > 0 || flt.q, on = (v) => (v ? 'set' : '');

  if (!data.accounts.length) return html`<${Head} title="Transactions" /><${Panel}><${Empty} action=${html`<a class="btn primary" href="#/accounts">Add an account</a>`}>Transactions belong to an account, so add one first.<//><//>`;
  return html`<${Head} title="Transactions">${asList && rows.length > 0 && html`<${Button} kind="ghost" icon=${picking ? 'close' : 'select'} onClick=${() => (picking ? stopPicking() : setPicking(true))}>${picking ? 'Done' : 'Select'}<//>`}${!narrow && html`<a class="btn" href="#/import"><${Icon} name="upload" size=${15} />Import CSV</a>`}<//>
    ${!narrow && html`<${QuickEntry} />`}
    ${matches.length > 0 && html`<div class="banner" style="margin-top:14px"><${Icon} name="link" /><span class="grow">${matches.length === 1 ? '1 pair looks' : `${matches.length} pairs look`} like two sides of the same transfer.</span><${Button} onClick=${pair}>Match ${matches.length === 1 ? 'it' : 'them'}<//></div>`}
    <div class="filters"><input class="search" type="search" aria-label="Search" placeholder=${narrow ? 'Search' : 'Search merchant, notes, tags or amount'} value=${flt.q} onInput=${(e) => set({ q: e.target.value })} />
      <button type="button" class="btn only-sm" aria-expanded=${panel} aria-pressed=${panel} onClick=${() => setPanel(!panel)}><${Icon} name="filter" size=${15} />Filters${active.length ? ` (${active.length})` : ''}</button>
      <div class=${`more ${panel ? 'show' : ''}`}>
        <${Select} aria-label="Dates" class=${on(range)} value=${flt.preset} options=${RANGE_PRESETS} onChange=${(preset) => set({ preset })} />
        ${flt.preset === 'custom' && html`<input type="date" aria-label="From" value=${flt.from} onChange=${(e) => set({ from: e.target.value })} /><input type="date" aria-label="To" value=${flt.to} onChange=${(e) => set({ to: e.target.value })} />`}
        <${Select} aria-label="Account" class=${on(flt.account)} value=${flt.account} placeholder="All accounts" options=${accountOptions} onChange=${(account) => set({ account })} />
        <${Select} aria-label="Category" class=${on(flt.category)} value=${flt.category} placeholder="All categories" options=${[['none', 'Uncategorized'], ...categoryOptions]} onChange=${(category) => set({ category })} />
        <${Select} aria-label="Type" class=${on(flt.type)} value=${flt.type} placeholder="All types" options=${[{ group: 'As counted on Overview', options: Object.entries(KINDS).map(([k, [l]]) => [k, l]) }, { group: 'Single type', options: Object.entries(TXN_TYPES) }]} onChange=${(type) => set({ type })} />
        ${asList && html`<${Select} aria-label="Sort" value=${sort.join(':')} options=${SORTS} onChange=${(v) => { const [k, d] = v.split(':'); setSort([k, +d]); }} />`}
        ${(loose.size > 0 || flt.only) && html`<${Button} aria-pressed=${flt.only === 'unmatched'} onClick=${() => set({ only: flt.only ? '' : 'unmatched' })}>One-sided transfers (${loose.size})<//>`}
        ${filtered && !narrow && html`<button type="button" class="link" onClick=${() => set(CLEAR)}>Clear filters</button>`}</div></div>
    ${active.length > 0 && html`<div class="chips only-sm">${active.map(([label, patch]) => html`<button type="button" key=${label} aria-label=${`Remove filter: ${label}`} onClick=${() => set(patch)}>${label}<${Icon} name="close" size=${12} /></button>`)}<button type="button" class="link" onClick=${() => set(CLEAR)}>Clear all</button></div>`}
    <${Panel} flush>
      ${rows.length > 0 && html`<div class="row small" style="padding:10px 16px;border-bottom:1px solid var(--line)"><span class="muted grow">${plural(rows.length)}</span><span class="muted">Net <b class="amt" style="color:var(--ink)">${formatMoney(net, { plus: true })}</b></span></div>`}
      ${(chosen.length > 0 || (picking && asList)) && html`<div class="bulk"><b>${chosen.length} selected</b>
        ${canCategorize.length > 0 && html`<${CategorySelect} aria-label="Category for selected" placeholder="Choose a category" value=${bulkCat} onChange=${setBulkCat} /><${Button} disabled=${!bulkCat} onClick=${() => bulk({ category_id: bulkCat }, canCategorize)}>Categorize ${canCategorize.length}<//>`}
        ${chosen.length > 0 ? html`<${Button} onClick=${() => bulk({ is_recurring: true }, chosen)}>Mark recurring<//><${Button} kind="danger" onClick=${() => removeMany(chosen)}>Delete<//>${!asList && html`<${Button} kind="ghost" onClick=${stopPicking}>Cancel<//>`}` : html`<span class="muted">Tap transactions to choose them.</span>`}</div>`}
      ${!rows.length ? html`<${Empty} action=${filtered && html`<${Button} onClick=${() => set(CLEAR)}>Clear filters<//>`}>${filtered ? 'No transactions match these filters.' : `No transactions yet. ${narrow ? 'Tap the plus button below' : 'Add one above'}, or import a CSV file from your bank.`}<//>`
      : asList ? html`<div class="list">${view.map((t) => html`<${TxnRow} key=${t.id} t=${t} plain pick=${picking ? { on: picked.has(t.id), toggle: () => toggle(t.id) } : null} />`)}</div>` : html`<table>
        <thead><tr><th><input type="checkbox" aria-label="Select all shown" checked=${view.length > 0 && view.every((t) => picked.has(t.id))} onChange=${(e) => setPicked(e.target.checked ? new Set(view.map((t) => t.id)) : new Set())} /></th>
          ${th('date', 'Date')}${th('merchant', 'Merchant')}${th('account', 'Account')}${th('category', 'Category')}${th('type', 'Type', 'hide-md')}${th('amount', 'Amount', 'num')}<th><span class="sr">Actions</span></th></tr></thead>
        <tbody>${view.map((t) => { const a = book.accountById.get(t.account_id), other = partner(t), edit = () => openEditor({ mode: 'edit', txn: t }); return html`<tr key=${t.id} class=${`click ${picked.has(t.id) ? 'sel' : ''}`} onClick=${edit}>
          <td onClick=${(e) => e.stopPropagation()}><input type="checkbox" aria-label=${`Select ${titleOf(t)}`} checked=${picked.has(t.id)} onChange=${() => toggle(t.id)} /></td>
          <td style="white-space:nowrap" class="muted">${formatDate(t.txn_date)}${t.txn_date > today() && html` <span class="tag warn">Upcoming</span>`}</td>
          <td><span class="main-text" style="font-weight:550">${titleOf(t)}</span>${(t.tags?.length > 0 || t.notes) && html`<span class="main-text small faint">${[...(t.tags || []).map((x) => `#${x}`), t.notes].filter(Boolean).join(' · ')}</span>`}</td>
          <td class="muted">${a?.name}</td>
          <td>${other ? html`<span class="muted">${t.amount_cents < 0 ? 'To' : 'From'} ${book.accountById.get(other.account_id)?.name}</span>` : isOutsideContribution(t) ? html`<span class="muted">From outside</span>` : loose.has(t.id) ? html`<span class="tag">One-sided</span>` : catName(t) || (['expense', 'refund'].includes(t.type) ? html`<span class="tag warn">Uncategorized</span>` : t.income_source_id ? html`<span class="muted">${data.income_sources.find((s) => s.id === t.income_source_id)?.name}</span>` : html`<span class="faint">—</span>`)}</td>
          <td class="hide-md muted">${TXN_TYPES[t.type]}</td>
          <td class=${`num ${isGain(t) ? 'up' : ''}`} style="font-weight:550">${formatMoney(t.amount_cents, { currency: a?.currency, plus: isGain(t) })}</td>
          <td><div class="actions"><${IconButton} icon="copy" label="Duplicate to today" onClick=${() => attempt(() => actions.saveTxns(duplicateRows(t, data.transactions, today())), 'Duplicated with today’s date')} /><${IconButton} icon="trash" label="Delete" onClick=${() => removeMany([t])} /></div></td></tr>`; })}</tbody></table>`}
      ${rows.length > shown && html`<div class="row" style="padding:10px 16px;border-top:1px solid var(--line)"><span class="faint small grow">Showing ${view.length} of ${rows.length}</span><${Button} onClick=${() => setShown(shown + PAGE * 2)}>Show more<//></div>`}
    <//>`;
}
