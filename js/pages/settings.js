import { html, useEffect, useMemo, useRef, useState } from 'preact';
import { auth } from '../backend.js';
import { CLASSIFICATIONS, TXN_TYPES } from '../core/finance.js';
import { applyRule, findRule, ruleMatches, toCsv } from '../core/importer.js';
import { centsToInput, formatRate, parseRate } from '../core/money.js';
import { formatDate, today } from '../core/dates.js';
import { COLORS, applyTheme, contrast, themeVars } from '../core/theme.js';
import { Button, CategorySelect, Check, Empty, ErrorBox, Field, Head, IconButton, Modal, Panel, Select, downloadFile, useApp, useSave } from '../ui.js';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* ---------- Categories ---------- */
function CategoryForm({ category, parentId, tools, onClose }) {
  const { data, actions, toast } = useApp();
  const { busy, error, run } = useSave();
  const parent0 = data.categories.find((c) => c.id === parentId);
  const [f, setF] = useState(() => category ? { ...category, parent_id: category.parent_id || '' } : { name: '', parent_id: parentId || '', ...Object.fromEntries(CLASSIFICATIONS.map(([k]) => [k, parent0?.[k] ?? false])) });
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const hasSubs = category && data.categories.some((c) => c.parent_id === category.id);
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const row = { name: f.name.trim(), parent_id: f.parent_id || null, ...Object.fromEntries(CLASSIFICATIONS.map(([k]) => [k, f[k]])) };
      if (data.categories.some((c) => c.id !== category?.id && c.parent_id === row.parent_id && c.name.toLowerCase() === row.name.toLowerCase())) throw new Error('There’s already a category with that name here. It may be archived.');
      if (category) await actions.update('categories', category.id, row); else await actions.insert('categories', { ...row, kind: 'expense', sort_order: 1000 });
      toast('Category saved'); onClose();
    });
  };
  return html`<${Modal} title=${category ? 'Edit category' : 'Add category'} onClose=${onClose}><form onSubmit=${save}><div class="content form"><${ErrorBox}>${error}<//>
    <${Field} label="Name"><input required maxlength="80" value=${f.name} onInput=${(e) => set({ name: e.target.value })} /><//>
    <${Field} label="Inside" hint=${hasSubs ? 'It has subcategories, so it stays at the top level.' : null}><${Select} disabled=${hasSubs} value=${f.parent_id} placeholder="Top level" options=${data.categories.filter((c) => !c.parent_id && c.id !== category?.id && !c.archived_at).map((c) => [c.id, c.name])} onChange=${(parent_id) => set({ parent_id })} /><//>
    ${CLASSIFICATIONS.map(([k, yes, no]) => html`<${Field} label=${`${yes} or ${no.toLowerCase()}`}><${Select} value=${String(f[k])} options=${[['true', yes], ['false', no]]} onChange=${(v) => set({ [k]: v === 'true' })} /><//>`)}
    <p class="full small faint">These are defaults for the category. Any transaction can override them.</p>
    ${tools && html`<div class="row wrap full"><${Button} disabled=${!tools.up} onClick=${() => { onClose(); tools.up(); }}>Move up<//><${Button} disabled=${!tools.down} onClick=${() => { onClose(); tools.down(); }}>Move down<//>${tools.sub && html`<${Button} onClick=${tools.sub}>Add subcategory<//>`}<${Button} onClick=${() => { onClose(); tools.archive(); }}>${category.archived_at ? 'Restore' : 'Archive'}<//></div>`}
  </div><footer><${Button} onClick=${onClose}>Cancel<//><${Button} kind="primary" type="submit" busy=${busy}>Save<//></footer></form><//>`;
}

function Categories() {
  const { data, actions, attempt } = useApp();
  const [form, setForm] = useState(null), [archived, setArchived] = useState(false);
  const order = (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name);
  const visible = data.categories.filter((c) => archived || !c.archived_at);
  const tops = visible.filter((c) => !c.parent_id || !visible.some((p) => p.id === c.parent_id)).sort(order);
  const used = useMemo(() => { const m = new Map(); for (const t of data.transactions) if (t.category_id) m.set(t.category_id, (m.get(t.category_id) || 0) + 1); return m; }, [data.transactions]);
  const move = (list, i, by) => attempt(async () => {
    const next = [...list]; [next[i], next[i + by]] = [next[i + by], next[i]];
    for (const [k, c] of next.entries()) if (c.sort_order !== k * 10) await actions.update('categories', c.id, { sort_order: k * 10 });
  });
  const setArchivedAt = (c) => attempt(() => actions.update('categories', c.id, { archived_at: c.archived_at ? null : new Date().toISOString() }), c.archived_at ? 'Category restored' : 'Category archived');
  // On a phone the row shows one button, and the category's form holds the rest.
  const row = (c, i, list, sub) => html`<tr key=${c.id} class=${c.archived_at ? 'off' : ''}><td class="lead" style=${sub ? 'padding-left:38px' : 'font-weight:550'}>${sub && html`<span class="only-sm faint">└ </span>`}<span style=${sub ? 'font-weight:400' : ''}>${c.name}</span></td><td class="gone small faint">${CLASSIFICATIONS.map(([k, y, n]) => (c[k] ? y : n)).join(', ')}</td><td class="gone num small faint">${used.get(c.id) || ''}</td>
    <td class="end"><div class="only-sm"><${IconButton} icon="edit" label=${`Edit ${c.name}`} onClick=${() => setForm({ category: c, tools: { up: i > 0 && (() => move(list, i, -1)), down: i < list.length - 1 && (() => move(list, i, 1)), sub: !sub && !c.archived_at && (() => setForm({ parentId: c.id })), archive: () => setArchivedAt(c) } })} /></div><div class="actions hide-sm"><button class="btn ghost icon" aria-label=${`Move ${c.name} up`} disabled=${!i} onClick=${() => move(list, i, -1)}>↑</button><button class="btn ghost icon" aria-label=${`Move ${c.name} down`} disabled=${i === list.length - 1} onClick=${() => move(list, i, 1)}>↓</button>
      ${!sub && !c.archived_at && html`<${IconButton} icon="plus" label=${`Add a subcategory to ${c.name}`} onClick=${() => setForm({ parentId: c.id })} />`}<${IconButton} icon="edit" label=${`Edit ${c.name}`} onClick=${() => setForm({ category: c })} />
      <${IconButton} icon=${c.archived_at ? 'restore' : 'archive'} label=${`${c.archived_at ? 'Restore' : 'Archive'} ${c.name}`} onClick=${() => setArchivedAt(c)} /></div></td></tr>`;
  return html`<${Panel} title="Categories" flush actions=${html`<${Button} kind="ghost" onClick=${() => setArchived(!archived)}>${archived ? 'Hide archived' : 'Show archived'}<//><${Button} onClick=${() => setForm({})}>Add category<//>`}>
    <table class="fold tight"><thead><tr><th>Name</th><th>Defaults</th><th class="num">Used</th><th></th></tr></thead><tbody>${tops.map((c, i) => { const subs = visible.filter((s) => s.parent_id === c.id).sort(order); return html`${row(c, i, tops, false)}${subs.map((s, j) => row(s, j, subs, true))}`; })}</tbody></table>
    ${form && html`<${CategoryForm} key=${form.category?.id || form.parentId || 'new'} ...${form} onClose=${() => setForm(null)} />`}<//>`;
}

/* ---------- Rules ---------- */
const FIELDS = [['either', 'Merchant or description'], ['merchant', 'Merchant'], ['description', 'Description']], MATCH = [['contains', 'contains'], ['starts_with', 'starts with'], ['equals', 'is exactly']];
function RuleForm({ rule, onClose }) {
  const { data, actions, toast } = useApp();
  const { busy, error, run } = useSave();
  const [f, setF] = useState(() => rule ? { ...rule, set_merchant: rule.set_merchant || '', set_type: rule.set_type || '' } : { field: 'either', match: 'contains', pattern: '', category_id: '', set_type: '', set_merchant: '', priority: 100, enabled: true });
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const hits = useMemo(() => (f.pattern.trim() ? data.transactions.filter((t) => ruleMatches({ ...f, enabled: true }, t)).length : null), [f, data.transactions]);
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      if (!f.category_id) throw new Error('Choose a category.');
      const row = { field: f.field, match: f.match, pattern: f.pattern.trim(), category_id: f.category_id, set_type: f.set_type || null, set_merchant: f.set_merchant.trim() || null, priority: +f.priority || 0, enabled: f.enabled };
      if (rule) await actions.update('category_rules', rule.id, row); else await actions.insert('category_rules', row);
      toast('Rule saved'); onClose();
    });
  };
  return html`<${Modal} title=${rule ? 'Edit rule' : 'Add rule'} onClose=${onClose}><form onSubmit=${save}><div class="content form"><${ErrorBox}>${error}<//>
    <${Field} label="When"><${Select} value=${f.field} options=${FIELDS} onChange=${(field) => set({ field })} /><//><${Field} label="Match"><${Select} value=${f.match} options=${MATCH} onChange=${(match) => set({ match })} /><//>
    <${Field} label="Text" full hint=${hits == null ? 'Capitals, accents and punctuation are ignored.' : `Matches ${plural(hits, 'recorded transaction')}.`}><input required maxlength="200" value=${f.pattern} onInput=${(e) => set({ pattern: e.target.value })} /><//>
    <${Field} label="Set category"><${CategorySelect} placeholder="Choose…" value=${f.category_id} onChange=${(category_id) => set({ category_id })} /><//><${Field} label="Set type (optional)"><${Select} value=${f.set_type} placeholder="Leave as detected" options=${Object.entries(TXN_TYPES)} onChange=${(set_type) => set({ set_type })} /><//>
    <${Field} label="Rename merchant to (optional)"><input value=${f.set_merchant} onInput=${(e) => set({ set_merchant: e.target.value })} /><//><${Field} label="Priority" hint="When several rules match, the lowest number wins."><input type="number" min="0" max="9999" value=${f.priority} onInput=${(e) => set({ priority: e.target.value })} /><//>
    <${Check} full checked=${f.enabled} onChange=${(enabled) => set({ enabled })}>Use this rule<//>
  </div><footer><${Button} onClick=${onClose}>Cancel<//><${Button} kind="primary" type="submit" busy=${busy}>Save<//></footer></form><//>`;
}
function Rules() {
  const { data, book, actions, attempt, confirm } = useApp();
  const [form, setForm] = useState(null);
  const todo = useMemo(() => data.transactions.filter((t) => !t.category_id && ['expense', 'refund'].includes(t.type) && findRule(data.rules, t)), [data.transactions, data.rules]);
  const apply = () => attempt(() => { const rows = todo.map((t) => { const { rule_id, ...r } = applyRule(data.rules, t); return r; }); return actions.saveTxns(rows, todo.map((t) => t.id)); }, `Categorized ${plural(todo.length, 'transaction')}`);
  const rules = [...data.rules].sort((a, b) => a.priority - b.priority || a.pattern.localeCompare(b.pattern));
  return html`<${Panel} title="Automatic categorization" flush actions=${html`${todo.length > 0 && html`<${Button} onClick=${apply}>Apply to ${todo.length} uncategorized<//>`}<${Button} onClick=${() => setForm({})}>Add rule<//>`}>
    ${rules.length ? html`<table class="fold"><thead><tr><th>When</th><th>Category</th><th>Also sets</th><th></th></tr></thead><tbody>${rules.map((r) => html`<tr key=${r.id} class=${r.enabled ? '' : 'off'}><td class="lead" style="font-weight:400">${FIELDS.find(([k]) => k === r.field)[1]} ${MATCH.find(([k]) => k === r.match)[1]} <b>${r.pattern}</b></td><td class="under" data-l="Category:">${book.categoryById.get(r.category_id)?.name}</td><td class=${r.set_type || r.set_merchant ? 'under muted' : 'gone'} data-l="Also sets:">${[r.set_type && TXN_TYPES[r.set_type], r.set_merchant].filter(Boolean).join(', ')}</td>
      <td class="end"><div class="actions"><${IconButton} icon="edit" label="Edit rule" onClick=${() => setForm({ rule: r })} /><${IconButton} icon="trash" label="Delete rule" onClick=${async () => { if (await confirm({ title: 'Delete this rule?', danger: true, action: 'Delete', body: 'Transactions it already categorized keep their categories.' })) attempt(() => actions.remove('category_rules', r.id), 'Rule deleted'); }} /></div></td></tr>`)}</tbody></table>`
      : html`<${Empty}>Rules categorize imported and quickly entered transactions for you. You can also create one while editing a transaction.<//>`}
    ${form && html`<${RuleForm} ...${form} onClose=${() => setForm(null)} />`}<//>`;
}

/* ---------- Import formats ---------- */
function Formats() {
  const { data, book, actions, attempt, confirm } = useApp();
  return html`<${Panel} title="Saved import formats" flush>${data.profiles.length ? html`<table class="fold"><thead><tr><th>Name</th><th>Used for</th><th></th></tr></thead><tbody>${data.profiles.map((p) => html`<tr key=${p.id}><td class="lead">${p.name}</td><td class="under muted">${book.accountById.get(p.account_id)?.name || 'Any account'}</td><td class="end"><div class="actions"><${IconButton} icon="trash" label="Delete format" onClick=${async () => { if (await confirm({ title: `Delete ${p.name}?`, danger: true, action: 'Delete', body: 'Transactions already imported with it are not affected.' })) attempt(() => actions.remove('import_profiles', p.id), 'Format deleted'); }} /></div></td></tr>`)}</tbody></table>`
    : html`<${Empty} action=${html`<a class="btn" href="#/import">Import a CSV</a>`}>Name the column settings while importing a file, and they’re kept here for next time.<//>`}<//>`;
}

/* ---------- Currency ---------- */
function Currency() {
  const { data, actions, toast } = useApp();
  const { busy, error, run } = useSave();
  const codes = [...new Set([...data.accounts.map((a) => a.currency), ...Object.keys(data.settings.rates || {})])].filter((c) => c !== 'CAD').sort();
  const [f, setF] = useState(() => Object.fromEntries(codes.map((c) => [c, formatRate(data.settings.rates?.[c])])));
  const save = (e) => { e.preventDefault(); run(async () => { const rates = {}; for (const c of codes) { if (!(f[c] || '').trim()) continue; const r = parseRate(f[c]); if (!r) throw new Error(`The ${c} rate isn’t a valid number.`); rates[c] = r; } await actions.saveSettings({ rates }); toast('Rates saved'); }); };
  return html`<${Panel} title="Exchange rates">${codes.length ? html`<form class="stack" style="max-width:360px" onSubmit=${save}><${ErrorBox}>${error}<//><p class="muted">Totals are in Canadian dollars. These rates are applied to all dates, including past ones.</p>${codes.map((c) => html`<${Field} label=${`1 ${c} in CAD`}><input inputmode="decimal" placeholder="0.0000" value=${f[c] || ''} onInput=${(e) => setF({ ...f, [c]: e.target.value })} /><//>`)}<div><${Button} kind="primary" type="submit" busy=${busy}>Save<//></div></form>` : html`<${Empty}>All your accounts are in Canadian dollars. Rates appear here once you add an account in another currency.<//>`}<//>`;
}

/* ---------- Colors ---------- */
function Colors() {
  const { data, actions, attempt, confirm } = useApp();
  const saved = data.settings.colors || {}, [now, setNow] = useState(saved), timer = useRef(0), waiting = useRef(null), latest = useRef(saved);
  const store = async () => { clearTimeout(timer.current); const next = waiting.current; waiting.current = null; if (next && !(await attempt(() => actions.saveSettings({ colors: next })))) { latest.current = saved; setNow(saved); applyTheme(saved); } };
  // The page changes while you drag. It's saved once you settle on a colour.
  const show = (next) => { latest.current = next; setNow(next); applyTheme(next); waiting.current = next; clearTimeout(timer.current); timer.current = setTimeout(store, 500); };
  useEffect(() => () => { store(); }, []);
  const changed = Object.keys(now).length > 0, surface = themeVars(now)['--surface'] || '#151b26';
  const set = (k, v) => { const next = { ...latest.current, [k]: v.toLowerCase() }; if (next[k] === COLORS[k][1]) delete next[k]; show(next); };
  const reset = async () => { if (await confirm({ title: 'Go back to the default colors?', action: 'Use default colors', body: 'Every color you picked will be replaced.' })) show({}); };
  const row = (k) => { const [label, normal, text] = COLORS[k], v = now[k] || normal, faint = !['background', 'sidebar'].includes(k) && contrast(v, surface) < 1.9; return html`<div class="color-row" key=${k}><input type="color" aria-label=${label} value=${v} onInput=${(e) => set(k, e.target.value)} /><div class="grow"><div style="font-weight:550">${label}</div><div class="small faint">${text}</div>${faint && html`<div class="small" style="color:var(--amber-text)">Hard to see against the panels</div>`}</div>${now[k] && html`<${Button} kind="ghost" onClick=${() => set(k, normal)}>Default<//>`}</div>`; };
  return html`<div class="stack"><${Panel} title="Page" flush actions=${changed && html`<${Button} icon="restore" onClick=${reset}>Use default colors<//>`}>${['background', 'sidebar'].map(row)}<//>
    <${Panel} title="Colors" flush>${Object.keys(COLORS).filter((k) => !['background', 'sidebar'].includes(k)).map(row)}<//></div>`;
}

/* ---------- Data ---------- */
function DataTab() {
  const { data, book, actions, attempt, confirm, toast, onError } = useApp();
  const [busy, setBusy] = useState('');
  const work = async (name, fn, done) => { setBusy(name); await attempt(fn, done); setBusy(''); };
  const sampleN = data.accounts.filter((a) => a.is_sample).length + data.transactions.filter((t) => t.is_sample).length;
  const isEmpty = !data.accounts.length && !data.transactions.length;
  const exportCsv = () => {
    const head = ['Date', 'Merchant', 'Description', 'Amount', 'Currency', 'Account', 'Type', 'Category', 'Subcategory', 'Gross', 'Deductions', 'Recurring', 'Tags', 'Notes'];
    const rows = [...data.transactions].sort((a, b) => (a.txn_date < b.txn_date ? -1 : 1)).map((t) => { const a = book.accountById.get(t.account_id), c = book.categoryById.get(t.category_id), p = c && book.categoryById.get(c.parent_id); return [t.txn_date, t.merchant, t.description, centsToInput(t.amount_cents), a?.currency, a?.name, TXN_TYPES[t.type], (p || c)?.name, p ? c.name : '', centsToInput(t.gross_cents), centsToInput(t.deductions_cents), (t.is_recurring ?? c?.is_recurring) ? 'Yes' : 'No', (t.tags || []).join('; '), t.notes]; });
    downloadFile(`stat-trax-transactions-${today()}.csv`, '\uFEFF' + toCsv([head, ...rows]), 'text/csv');
  };
  const restore = async (file) => {
    if (!file) return;
    let parsed;
    try { parsed = JSON.parse(await file.text()); if (parsed?.app !== 'stat-trax') throw 0; } catch { return toast('That file isn’t a Stat Trax backup.', true); }
    if (await confirm({ title: 'Restore this backup?', action: 'Restore', body: `It was made on ${formatDate(String(parsed.exported_at || '').slice(0, 10)) || 'an unknown date'}. Your current categories, rules and settings will be replaced.` })) work('restore', () => actions.restore(parsed), 'Backup restored');
  };
  return html`<div class="stack">
    <${Panel} title="Sample data"><div class="row wrap"><p class="muted grow">${sampleN ? `${plural(sampleN, 'fictional record')} loaded. Removing them leaves your own accounts, transactions and categories alone.` : 'Fourteen months of fictional accounts and transactions for trying the app out. It can be removed in one step.'}</p>
      ${sampleN ? html`<${Button} kind="danger" busy=${busy === 'sample'} onClick=${async () => { if (await confirm({ title: 'Remove sample data?', danger: true, action: 'Remove', body: 'All fictional accounts, transactions, income sources and rules will be deleted.' })) work('sample', actions.removeSample, 'Sample data removed'); }}>Remove sample data<//>` : html`<${Button} busy=${busy === 'sample'} onClick=${() => work('sample', actions.loadSample, 'Sample data loaded')}>Load sample data<//>`}</div><//>
    <${Panel} title="Backup"><div class="stack"><div class="row wrap"><p class="muted grow">A copy of everything in the app except receipt photos, which can be restored. It isn’t encrypted, so keep it somewhere private.</p><${Button} busy=${busy === 'backup'} onClick=${() => work('backup', async () => downloadFile(`stat-trax-backup-${today()}.json`, JSON.stringify(await actions.backup()), 'application/json'), 'Backup downloaded')}>Download backup<//></div>
      <div class="row wrap"><p class="muted grow">All transactions as a spreadsheet file.</p><${Button} disabled=${!data.transactions.length} onClick=${exportCsv}>Export CSV<//></div>
      <div class="row wrap"><p class="muted grow">${isEmpty ? 'Restore from a backup file.' : 'A backup can only be restored when there are no accounts or transactions, so it can’t overwrite anything.'}</p>${isEmpty && html`<label class="btn">${busy === 'restore' ? 'Working…' : 'Restore backup'}<input class="sr" type="file" accept=".json" onChange=${(e) => { restore(e.target.files[0]); e.target.value = ''; }} /></label>`}</div></div><//></div>`;
}

/* ---------- Sign-in ---------- */
function SignInTab() {
  const { toast, live } = useApp();
  const { busy, error, run } = useSave();
  const [pw, setPw] = useState('');
  if (!live) return html`<${Panel}><${Empty}>There’s no login in the preview.<//><//>`;
  return html`<${Panel} title="Password"><form class="stack" style="max-width:320px" onSubmit=${(e) => { e.preventDefault(); run(async () => { await auth.setPassword(pw); setPw(''); toast('Password changed'); }); }}><${ErrorBox}>${error}<//><p class="muted">Signed in as ${auth.session()?.user.email}</p><${Field} label="New password" hint="At least 12 characters."><input type="password" autocomplete="new-password" minlength="12" required value=${pw} onInput=${(e) => setPw(e.target.value)} /><//><div><${Button} kind="primary" type="submit" busy=${busy}>Change password<//></div></form><//>`;
}

const TABS = [['categories', 'Categories', Categories], ['colors', 'Colors', Colors], ['rules', 'Rules', Rules], ['formats', 'Import formats', Formats], ['currency', 'Currency', Currency], ['data', 'Data and backup', DataTab], ['signin', 'Sign-in', SignInTab]];
export function Settings() {
  const { route } = useApp();
  const [id, , Tab] = TABS.find(([k]) => k === route.sub) || TABS[0], nav = useRef();
  // The tabs scroll sideways on a phone, so bring the open one into view.
  useEffect(() => { const el = nav.current, on = el.querySelector('[aria-current]'); el.scrollLeft = on.offsetLeft - el.offsetLeft - 60; }, [id]);
  return html`<${Head} title="Settings" /><nav class="tabs" ref=${nav} aria-label="Settings">${TABS.map(([k, label]) => html`<a key=${k} href=${`#/settings/${k}`} aria-current=${k === id ? 'page' : undefined}>${label}</a>`)}</nav><${Tab} key=${id} />`;
}
