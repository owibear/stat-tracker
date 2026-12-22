// Holds everything loaded from the database and the only functions allowed to change it.

import { useMemo, useRef, useState } from 'preact';
import { TABLES } from './backend.js';
import { sampleData } from './core/seed.js';
import { createBook } from './core/finance.js';
import { today } from './core/dates.js';

const TXN_DEFAULTS = { merchant: '', description: '', category_id: null, income_source_id: null, gross_cents: null, deductions_cents: null, transfer_group: null,
  is_fixed: null, is_essential: null, is_recurring: null, is_planned: null, notes: '', tags: [], import_id: null, import_key: null, is_sample: false };
const cleanTxn = (t) => Object.fromEntries(['id', 'account_id', 'txn_date', 'amount_cents', 'type', ...Object.keys(TXN_DEFAULTS)].map((k) => [k, t[k] ?? TXN_DEFAULTS[k]]));

export function useStore(backend) {
  const [data, setData] = useState(null);
  const latest = useRef(null);
  const put = (fn) => { latest.current = fn(latest.current); setData(latest.current); };

  const actions = useMemo(() => {
    const load = async () => { const d = await backend.load(); put(() => d); return d; };
    /** Replaces rows by id in one atomic step on the server, then mirrors the result here. */
    const saveTxns = async (rows, deleteIds = [], imp = null) => {
      const clean = rows.map((r) => cleanTxn({ ...r, id: r.id || crypto.randomUUID() }));
      await backend.saveBatch(clean, deleteIds, imp);
      const gone = new Set([...deleteIds, ...clean.map((r) => r.id)]);
      put((d) => ({ ...d, transactions: d.transactions.filter((t) => !gone.has(t.id)).concat(clean), imports: imp ? [...d.imports, { ...imp, created_at: new Date().toISOString(), is_sample: false }] : d.imports }));
      return clean;
    };
    return {
      load, saveTxns,
      deleteTxns: (ids) => saveTxns([], ids),
      patchTxns: (list, patch) => saveTxns(list.map((t) => ({ ...t, ...patch })), list.map((t) => t.id)),
      async insert(table, row) {
        const [saved] = await backend.insert(table, [row]);
        put((d) => ({ ...d, [TABLES[table]]: [...d[TABLES[table]], saved] }));
        return saved;
      },
      async update(table, id, patch) {
        const saved = await backend.update(table, id, patch);
        put((d) => ({ ...d, [TABLES[table]]: d[TABLES[table]].map((r) => (r.id === id ? saved : r)) }));
        return saved;
      },
      /** Removing a record can clear references elsewhere, so reload to match the database exactly. */
      async remove(table, id) { await backend.remove(table, id); await load(); },
      async saveSettings(patch) {
        const settings = { ...latest.current.settings, ...patch };
        await backend.saveSettings(settings);
        put((d) => ({ ...d, settings }));
      },
      async loadSample() {
        const s = sampleData(today(), latest.current.categories);
        try {
          await backend.insert('accounts', s.accounts);
          await backend.insert('income_sources', s.income_sources);
          await backend.insert('balance_snapshots', s.snapshots);
          if (s.rules.length) await backend.insert('category_rules', s.rules);
          await backend.saveBatch(s.transactions);
        } catch (e) { await backend.removeSample().catch(() => {}); await load().catch(() => {}); throw e; }
        await load();
      },
      async removeSample() { await backend.removeSample(); await load(); },
      /** Always built from a fresh read, never from what happens to be on screen. */
      async backup() {
        const d = await backend.load();
        const tables = Object.fromEntries(Object.entries(TABLES).map(([t, name]) => [t, d[name]]));
        tables.app_settings = [{ data: d.settings, updated_at: new Date().toISOString() }];
        return { app: 'stat-trax', version: 1, exported_at: new Date().toISOString(), tables };
      },
      async restore(file) {
        if (file?.app !== 'stat-trax' || file.version !== 1 || !file.tables) throw new Error('That isn’t a Stat Trax backup file.');
        await backend.restore(file.tables);
        await load();
      },
    };
  }, [backend]);

  const book = useMemo(() => data && createBook({ accounts: data.accounts, transactions: data.transactions, snapshots: data.snapshots, categories: data.categories, rates: data.settings.rates || {} }), [data]);
  return { data, book, actions };
}
