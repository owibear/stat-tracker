import { html, useMemo, useState } from 'preact';
import { TXN_TYPES } from '../core/finance.js';
import { detectConfig, mapRows, markDuplicates, parseCsv } from '../core/importer.js';
import { DATE_FORMATS, formatDate } from '../core/dates.js';
import { formatMoney } from '../core/money.js';
import { AccountSelect, Button, CategorySelect, Check, Empty, ErrorBox, Field, Head, Panel, Select, useApp, useNarrow, useSave } from '../ui.js';

const SPLIT = 'split', SINGLE = 'single';
const allowed = (cents) => Object.entries(TXN_TYPES).filter(([k]) => (cents > 0 ? k !== 'expense' : k !== 'income' && k !== 'refund'));

/** Banks still export Windows-1252 files, which show up as broken characters when read as UTF-8. */
async function readText(file) {
  const bytes = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  return utf8.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(bytes) : utf8;
}

export function ImportPage() {
  const { data, book, actions, toast, confirm, attempt } = useApp();
  const live = data.accounts.filter((a) => !a.archived_at);
  const [accountId, setAccountId] = useState(live.length === 1 ? live[0].id : ''), [file, setFile] = useState(null), [cfg, setCfg] = useState(null), [ambiguous, setAmbiguous] = useState(false);
  const [profileId, setProfileId] = useState(''), [profileName, setProfileName] = useState(''), [edits, setEdits] = useState({}), [limit, setLimit] = useState(200), [editing, setEditing] = useState(null);
  const narrow = useNarrow();
  const { busy, error, run, setError } = useSave();
  const account = book.accountById.get(accountId);

  /** A saved format for this account wins, as long as it fits the file. Otherwise detect one. */
  const configure = (rows, acct, forced) => {
    setEdits({}); setLimit(200);
    const fits = (p) => Math.max(...Object.values(p.config.columns).filter((c) => c != null)) < Math.max(...rows.map((r) => r.length));
    const profile = forced !== undefined ? data.profiles.find((p) => p.id === forced) : data.profiles.find((p) => p.account_id === acct.id && fits(p));
    if (profile) { setCfg(profile.config); setAmbiguous(false); setProfileId(profile.id); return; }
    const { dateAmbiguous, ...found } = detectConfig(rows, { isLiability: acct.is_liability });
    setCfg(found); setAmbiguous(dateAmbiguous); setProfileId('');
  };
  const choose = async (f) => {
    if (!f) return;
    setError('');
    if (f.size > 15e6) return setError('That file is larger than 15 MB. Export a shorter date range.');
    const rows = parseCsv(await readText(f));
    if (rows.length < 1 || Math.max(...rows.map((r) => r.length)) < 2) { setFile(null); return setError('No columns were found in that file. Export it from your bank as CSV.'); }
    setFile({ name: f.name, rows });
    if (account) configure(rows, account);
  };
  const setAccount = (id) => { setAccountId(id); const a = book.accountById.get(id); if (file && a) configure(file.rows, a); };
  const patch = (p) => { setCfg((c) => ({ ...c, ...p })); setEdits({}); };
  const col = (k, v) => patch({ columns: { ...cfg.columns, [k]: v === '' ? null : +v } });

  const width = file ? Math.max(...file.rows.map((r) => r.length)) : 0;
  const header = cfg && cfg.headerRow >= 0 ? file?.rows[cfg.headerRow] : null;
  const sampleRow = file && cfg ? file.rows[cfg.headerRow + 1] : null;
  const columnOptions = Array.from({ length: width }, (_, i) => [String(i), header?.[i] || `Column ${i + 1}${sampleRow?.[i] ? `: ${sampleRow[i].slice(0, 24)}` : ''}`]);
  const style = cfg && (cfg.columns.debit != null || cfg.columns.credit != null) ? SPLIT : SINGLE;
  const ready = cfg && cfg.columns.date != null && cfg.dateFormat && (cfg.columns.description != null || cfg.columns.merchant != null) && (style === SPLIT ? cfg.columns.debit != null && cfg.columns.credit != null : cfg.columns.amount != null);

  const mapped = useMemo(() => (file && account && ready ? markDuplicates(mapRows(file.rows, cfg, account, data.rules), data.transactions, account.id) : []), [file, account, cfg, ready, data.rules, data.transactions]);
  const rows = mapped.map((m, i) => { const e = edits[i] || {}; return m.error ? m : { ...m, include: e.include ?? !m.duplicate, txn: { ...m.txn, type: e.type ?? m.txn.type, category_id: e.category_id !== undefined ? e.category_id : m.txn.category_id } }; });
  const edit = (i, p) => setEdits((x) => ({ ...x, [i]: { ...x[i], ...p } }));
  const good = rows.filter((r) => !r.error), chosen = good.filter((r) => r.include), bad = rows.filter((r) => r.error), dupes = good.filter((r) => r.duplicate);
  const early = account ? chosen.filter((r) => r.txn.txn_date < account.opening_date).length : 0;
  const net = chosen.reduce((s, r) => s + r.txn.amount_cents, 0);
  const canHaveCategory = (r) => ['expense', 'refund', 'interest'].includes(r.txn.type);

  const submit = () => run(async () => {
    const id = crypto.randomUUID();
    const txns = chosen.map((r) => ({ ...r.txn, category_id: canHaveCategory(r) ? r.txn.category_id : null, import_id: id }));
    await actions.saveTxns(txns, [], { id, account_id: account.id, filename: file.name, row_count: rows.length, imported_count: txns.length, duplicate_count: dupes.length });
    if (profileName.trim()) await attempt(() => actions.insert('import_profiles', { name: profileName.trim(), account_id: account.id, config: cfg }));
    toast(`Imported ${txns.length} transaction${txns.length === 1 ? '' : 's'}`);
    location.hash = `#/transactions?account=${account.id}`;
  });
  const undo = async (imp) => {
    const n = data.transactions.filter((t) => t.import_id === imp.id).length;
    if (await confirm({ title: 'Undo this import?', danger: true, action: 'Delete transactions', body: `The ${n} transaction${n === 1 ? '' : 's'} still recorded from ${imp.filename} will be deleted, including any changes you made to them. This can’t be undone.` })) attempt(() => actions.remove('imports', imp.id), 'Import undone');
  };

  if (!live.length) return html`<${Head} title="Import CSV" /><${Panel}><${Empty} action=${html`<a class="btn primary" href="#/accounts">Add an account</a>`}>Add the account this file belongs to first.<//><//>`;
  const history = [...data.imports].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return html`<${Head} title="Import CSV" /><div class="stack">
    <${Panel} title="File"><div class="form"><${ErrorBox}>${error}<//>
      <${Field} label="Account this file is from"><${AccountSelect} value=${accountId} onChange=${setAccount} /><//>
      <${Field} label="CSV file" hint="The file is read in your browser. Only the transactions you import are saved."><input type="file" accept=".csv,.txt,.tsv,text/csv" style="padding:4px 6px" onChange=${(e) => choose(e.target.files[0])} /><//></div><//>
    ${file && account && cfg && html`<${Panel} title="Columns" actions=${data.profiles.length > 0 && html`<${Select} aria-label="Saved format" style="width:auto" value=${profileId} placeholder="Detected automatically" options=${data.profiles.map((p) => [p.id, p.name])} onChange=${(id) => configure(file.rows, account, id)} />`}><div class="form">
      <${Field} label="Date"><${Select} value=${cfg.columns.date?.toString()} placeholder="Choose…" options=${columnOptions} onChange=${(v) => col('date', v)} /><//>
      <${Field} label="Date format"><${Select} value=${cfg.dateFormat} placeholder="Choose…" options=${DATE_FORMATS} onChange=${(dateFormat) => { setAmbiguous(false); patch({ dateFormat }); }} /><//>
      ${ambiguous && html`<div class="banner warn full" style="margin:0">These dates could be month first or day first. Check the format against your statement.</div>`}
      <${Field} label="Description"><${Select} value=${cfg.columns.description?.toString()} placeholder="Not in this file" options=${columnOptions} onChange=${(v) => col('description', v)} /><//>
      <${Field} label="Second description (optional)"><${Select} value=${cfg.columns.description2?.toString()} placeholder="Not in this file" options=${columnOptions} onChange=${(v) => col('description2', v)} /><//>
      <${Field} label="Merchant (optional)"><${Select} value=${cfg.columns.merchant?.toString()} placeholder="Taken from the description" options=${columnOptions} onChange=${(v) => col('merchant', v)} /><//>
      <${Field} label="Amounts are in"><${Select} value=${style} options=${[[SINGLE, 'One column'], [SPLIT, 'Separate debit and credit columns']]} onChange=${(v) => patch({ columns: { ...cfg.columns, amount: v === SPLIT ? null : 0, debit: v === SPLIT ? 0 : null, credit: v === SPLIT ? 0 : null } })} /><//>
      ${style === SPLIT ? html`<${Field} label="Debit (money out)"><${Select} value=${cfg.columns.debit?.toString()} placeholder="Choose…" options=${columnOptions} onChange=${(v) => col('debit', v)} /><//><${Field} label="Credit (money in)"><${Select} value=${cfg.columns.credit?.toString()} placeholder="Choose…" options=${columnOptions} onChange=${(v) => col('credit', v)} /><//>`
        : html`<${Field} label="Amount"><${Select} value=${cfg.columns.amount?.toString()} placeholder="Choose…" options=${columnOptions} onChange=${(v) => col('amount', v)} /><//><${Field} label=${account.is_liability ? 'Purchases appear as' : 'Money out appears as'}><${Select} value=${cfg.amountSign} options=${[['negative_out', 'Negative numbers'], ['positive_out', 'Positive numbers']]} onChange=${(amountSign) => patch({ amountSign })} /><//>`}
      <${Field} label="Data starts after"><${Select} value=${String(cfg.headerRow)} options=${[['-1', 'No header row'], ...file.rows.slice(0, 15).map((r, i) => [String(i), `Line ${i + 1}: ${r.filter(Boolean).join(', ').slice(0, 50)}`])]} onChange=${(v) => patch({ headerRow: +v })} /><//>
      ${!profileId && html`<${Field} label="Save these settings as (optional)" hint="Reused the next time you import into this account."><input maxlength="120" placeholder=${`${account.institution || account.name} CSV`} value=${profileName} onInput=${(e) => setProfileName(e.target.value)} /><//>`}
    </div><//>`}
    ${file && account && cfg && !ready && html`<${Panel}><${Empty}>Choose the date, description and amount columns to see a preview.<//><//>`}
    ${rows.length > 0 && html`<${Panel} title="Review" flush actions=${html`<${Button} kind="primary" busy=${busy} disabled=${!chosen.length} onClick=${submit}>Import ${chosen.length}<//>`}>
      <div style="padding:0 14px 12px" class="stack tight"><div class="muted">${chosen.length} to import, ${formatMoney(net, { currency: account.currency, plus: true })} in total. ${dupes.length > 0 && `${dupes.length} look${dupes.length === 1 ? 's' : ''} already recorded and ${dupes.length === 1 ? 'is' : 'are'} unchecked. `}${bad.length > 0 && html`<span class="error">${bad.length} row${bad.length === 1 ? '' : 's'} can’t be read and won’t be imported.</span>`}</div>
        ${early > 0 && html`<div class="small faint">${early} ${early === 1 ? 'is' : 'are'} dated before this account’s opening date. ${early === 1 ? 'It counts' : 'They count'} as income or spending but won’t change its balance.</div>`}</div>
      ${narrow && html`<div style="padding:0 16px 12px"><${Check} checked=${good.length > 0 && chosen.length === good.length} onChange=${(on) => setEdits((x) => Object.fromEntries(rows.map((r, i) => [i, { ...x[i], include: on }])))}>Include all ${good.length}<//></div>`}
      <table class="fold picking"><thead><tr><th><input type="checkbox" aria-label="Include all" checked=${good.length > 0 && chosen.length === good.length} onChange=${(e) => setEdits((x) => Object.fromEntries(rows.map((r, i) => [i, { ...x[i], include: e.target.checked }])))} /></th><th>Date</th><th>Merchant</th><th>Type</th><th>Category</th><th class="num">Amount</th></tr></thead>
        <tbody>${rows.slice(0, limit).map((r, i) => r.error ? html`<tr key=${i}><td class="gone"></td><td class="under"><span class="tag bad">Line ${r.line}</span></td><td class="under" colspan="3"><span class="error">${r.error}</span><span class="main-text small faint">${r.raw.join(', ')}</span></td><td class="gone"></td></tr>`
          : html`<tr key=${i} class=${r.include ? '' : 'off'}><td class="pick"><input type="checkbox" aria-label=${`Include ${r.txn.merchant}`} checked=${r.include} onChange=${(e) => edit(i, { include: e.target.checked })} /></td><td class="gone" style="white-space:nowrap">${formatDate(r.txn.txn_date)}</td>
            <td class="lead"><span class="main-text">${r.txn.merchant}</span><span class="main-text small faint" style="font-weight:400"><span class="only-sm">${formatDate(r.txn.txn_date)}. </span>${r.duplicate === 'exact' ? 'Already imported' : r.duplicate ? `Possible match: ${r.match.merchant || 'entry'} on ${formatDate(r.match.txn_date)}` : r.txn.description !== r.txn.merchant && r.txn.description}</span>
              ${narrow && editing !== i && html`<button type="button" class="link small" onClick=${() => setEditing(i)}>${[TXN_TYPES[r.txn.type], canHaveCategory(r) && (book.categoryById.get(r.txn.category_id)?.name || 'Uncategorized')].filter(Boolean).join(' · ')}</button>`}</td>
            <td class="under">${(!narrow || editing === i) && html`<${Select} aria-label="Type" style="min-width:130px" value=${r.txn.type} options=${allowed(r.txn.amount_cents)} onChange=${(type) => edit(i, { type })} />`}</td><td class="under">${(!narrow || editing === i) && canHaveCategory(r) && html`<${CategorySelect} aria-label="Category" style="min-width:140px" value=${r.txn.category_id} onChange=${(v) => edit(i, { category_id: v || null })} />`}</td><td class="num end">${formatMoney(r.txn.amount_cents, { currency: account.currency })}</td></tr>`)}</tbody></table>
      ${rows.length > limit && html`<div style="padding:10px 14px"><${Button} onClick=${() => setLimit(limit + 400)}>Show ${rows.length - limit} more<//></div>`}<//>`}
    <${Panel} title="Import history" flush>${history.length ? html`<table class="fold"><thead><tr><th>Imported</th><th>File</th><th>Account</th><th class="num">Added</th><th class="num">Duplicates</th><th></th></tr></thead><tbody>${history.map((h) => html`<tr key=${h.id}><td class="under" style="white-space:nowrap">${new Date(h.created_at).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' })}<span class="only-sm">, ${book.accountById.get(h.account_id)?.name}, ${h.imported_count} added</span></td><td class="lead"><span class="main-text">${h.filename}</span></td><td class="gone muted">${book.accountById.get(h.account_id)?.name}</td><td class="gone num">${h.imported_count}</td><td class="gone num">${h.duplicate_count}</td><td class="num end"><${Button} onClick=${() => undo(h)}>Undo<//></td></tr>`)}</tbody></table>` : html`<${Empty}>Files you import are listed here, and each import can be undone.<//>`}<//>
  </div>`;
}
