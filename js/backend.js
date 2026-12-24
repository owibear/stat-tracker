// Two interchangeable backends: the live one (Supabase over HTTPS) and an in-memory one for the sample preview.
// Pages never call either directly; they go through the store.

import { SUPABASE_KEY, SUPABASE_URL } from './config.js';
import { defaultCategories, sampleData } from './core/seed.js';
import { today } from './core/dates.js';

/** Table name -> name used in the app. Listed in an order that satisfies foreign keys. */
export const TABLES = {
  accounts: 'accounts', categories: 'categories', income_sources: 'income_sources', import_profiles: 'profiles', imports: 'imports',
  recurring_items: 'recurring', transactions: 'transactions', balance_snapshots: 'snapshots', category_rules: 'rules', goals: 'goals', goal_moves: 'moves', app_settings: 'settings',
};
const SESSION_KEY = 'stat-trax-session';

/* ---------- Sign-in ---------- */

const readSession = () => { try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch { return null; } };
const writeSession = (s) => (s ? localStorage.setItem(SESSION_KEY, JSON.stringify(s)) : localStorage.removeItem(SESSION_KEY));

async function authFetch(path, body, { token, method = 'POST' } = {}) {
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
      method, headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw new Error('Can’t reach the server. Check your connection and try again.'); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = json.error_code || json.code;
    const e = new Error(code === 'invalid_credentials' ? 'That email and password don’t match.'
      : res.status === 429 ? 'Too many attempts. Wait a minute and try again.' : json.msg || json.error_description || `Sign-in service error (${res.status}).`);
    e.status = res.status;
    throw e;
  }
  return json;
}
const toSession = (j) => ({ access_token: j.access_token, refresh_token: j.refresh_token, user: { id: j.user.id, email: j.user.email }, expires_at: Math.floor(Date.now() / 1000) + (j.expires_in || 3600) });

export const auth = {
  session: readSession,
  async signIn(email, password) { writeSession(toSession(await authFetch('token?grant_type=password', { email, password }))); },
  async signOut() {
    const s = readSession();
    writeSession(null);
    if (s) await authFetch('logout?scope=local', null, { token: s.access_token }).catch(() => {});
  },
  sendReset: (email) => authFetch(`recover?redirect_to=${encodeURIComponent(location.origin + location.pathname)}`, { email }),
  setPassword: async (password) => authFetch('user', { password }, { token: await freshToken(), method: 'PUT' }),
  /** Picks up the session a password-reset link puts in the address. Returns 'recovery', an error message, or null. */
  async consumeLink() {
    const p = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (!p.has('access_token') && !p.has('error_description')) return null;
    history.replaceState(null, '', location.pathname + location.search);
    if (p.has('error_description')) return { error: p.get('error_description') };
    if (p.get('type') !== 'recovery') return null;
    const user = await authFetch('user', null, { token: p.get('access_token'), method: 'GET' });
    writeSession(toSession({ access_token: p.get('access_token'), refresh_token: p.get('refresh_token'), expires_in: +p.get('expires_in'), user }));
    return { recovery: true };
  },
};

/** Returns a valid access token, refreshing it at most once even with several tabs open. */
async function freshToken() {
  const ok = (s) => s && s.expires_at - 60 > Date.now() / 1000;
  let s = readSession();
  if (!s) throw signedOut();
  if (ok(s)) return s.access_token;
  const refresh = async () => {
    s = readSession();
    if (ok(s)) return s.access_token;
    if (!s) throw signedOut();
    try {
      const next = toSession(await authFetch('token?grant_type=refresh_token', { refresh_token: s.refresh_token }));
      writeSession(next);
      return next.access_token;
    } catch (e) {
      if (e.status >= 400 && e.status < 500 && e.status !== 429) { writeSession(null); throw signedOut(); }
      throw e;
    }
  };
  return navigator.locks ? navigator.locks.request('stat-trax-refresh', refresh) : refresh();
}
const signedOut = () => Object.assign(new Error('You’ve been signed out. Sign in again to continue.'), { signedOut: true });

/* ---------- Live backend ---------- */

/** Receipt photos: a private bucket, one folder for the owner. Reading one takes the same sign-in as everything else. */
async function storage(path, { method = 'GET', body, type } = {}) {
  const token = await freshToken();
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/storage/v1/object/${path}`, { method, headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, ...(type && { 'Content-Type': type }) }, body });
  } catch { throw new Error('Can’t reach the photo storage. Check your connection and try again.'); }
  if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(`Photo storage error: ${j.message || res.status}.`); }
  return res;
}

const FRIENDLY = {
  23503: 'This is still used by other records, so it can’t be removed.',
  23505: 'One with the same name or date already exists.',
  23514: 'That combination of values isn’t valid.',
  42501: 'This login doesn’t have access to that data.',
};

async function rest(path, { method = 'GET', body, headers = {} } = {}) {
  const token = await freshToken();
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      method, headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch { throw new Error('Can’t reach the database. Nothing was saved. Check your connection and try again.'); }
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    if (res.status === 401) { writeSession(null); throw signedOut(); }
    throw new Error(j.code === 'P0001' ? j.message : FRIENDLY[j.code] || j.message || `Database error (${res.status}).`);
  }
  return res;
}

async function readAll(table) {
  const out = [];
  const order = table === 'app_settings' ? 'user_id' : 'id';
  for (;;) {
    const res = await rest(`${table}?select=*&order=${order}&limit=1000&offset=${out.length}`, { headers: { Prefer: 'count=exact' } });
    const rows = await res.json();
    out.push(...rows);
    const total = Number((res.headers.get('Content-Range') || '').split('/')[1]);
    if (!rows.length || out.length >= total) return out;
  }
}
const returning = { Prefer: 'return=representation' };

export const liveBackend = {
  live: true,
  async load() {
    const owner = await (await rest('app_owner?select=user_id')).json();
    if (!owner.length) throw Object.assign(new Error('This login isn’t the owner of this app.'), { notOwner: true });
    const names = Object.keys(TABLES);
    const lists = await Promise.all(names.map(readAll));
    const data = Object.fromEntries(names.map((t, i) => [TABLES[t], lists[i]]));
    data.settings = data.settings[0]?.data || {};
    if (!data.categories.length) data.categories = await this.insert('categories', defaultCategories());
    return data;
  },
  insert: async (table, rows) => (await rest(table, { method: 'POST', body: rows, headers: returning })).json(),
  update: async (table, id, patch) => (await (await rest(`${table}?id=eq.${id}`, { method: 'PATCH', body: patch, headers: returning })).json())[0],
  remove: async (table, id) => { await rest(`${table}?id=eq.${id}`, { method: 'DELETE' }); },
  saveBatch: async (rows, deleteIds = [], imp = null) => { await rest('rpc/save_batch', { method: 'POST', body: { p_rows: rows, p_delete: deleteIds, p_import: imp } }); },
  /** Returns false when another device has already recorded these. */
  recordRecurring: async (id, from, through, rows) => (await rest('rpc/record_recurring', { method: 'POST', body: { p_id: id, p_from: from, p_through: through, p_rows: rows } })).json(),
  async savePhoto(blob) { const path = `${readSession().user.id}/${crypto.randomUUID()}.jpg`; await storage(`receipts/${path}`, { method: 'POST', body: blob, type: 'image/jpeg' }); return path; },
  getPhoto: async (path) => (await storage(`authenticated/receipts/${path}`)).blob(),
  removePhotos: async (paths) => { await storage('receipts', { method: 'DELETE', body: JSON.stringify({ prefixes: paths }), type: 'application/json' }); },
  saveSettings: async (data) => { await rest('app_settings?on_conflict=user_id', { method: 'POST', body: { data }, headers: { Prefer: 'resolution=merge-duplicates' } }); },
  removeSample: async () => { await rest('rpc/remove_sample_data', { method: 'POST', body: {} }); },
  async restore(backup) {
    const uid = readSession().user.id;
    const p = Object.fromEntries(Object.keys(TABLES).map((t) => [t, (backup[t] || []).map((r) => ({ ...r, user_id: uid }))]));
    await rest('rpc/restore_backup', { method: 'POST', body: { p } });
  },
};

/* ---------- Preview backend: fictional data, kept in memory, never sent anywhere ---------- */

export function previewBackend() {
  const copy = (x) => structuredClone(x);
  const stamp = (r) => ({ created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...r });
  const categories = defaultCategories();
  const s = sampleData(today(), categories), photos = new Map();
  let db = { accounts: s.accounts, categories, income_sources: s.income_sources, import_profiles: [], imports: [], recurring_items: s.recurring, goals: s.goals, goal_moves: s.moves, transactions: s.transactions, balance_snapshots: s.snapshots, category_rules: s.rules, app_settings: [{ data: { rotation: s.rotation } }] };
  const wait = () => new Promise((r) => setTimeout(r, 30));
  return {
    live: false,
    async load() {
      await wait();
      const data = Object.fromEntries(Object.entries(TABLES).map(([t, name]) => [name, copy(db[t])]));
      data.settings = data.settings[0]?.data || {};
      return data;
    },
    async insert(table, rows) {
      await wait();
      const add = [].concat(rows).map((r) => stamp({ id: crypto.randomUUID(), is_sample: false, archived_at: null, ...r }));
      if (table === 'balance_snapshots' && add.some((r) => db[table].some((q) => q.account_id === r.account_id && q.as_of === r.as_of))) throw new Error(FRIENDLY[23505]);
      db[table].push(...copy(add));
      return add;
    },
    async update(table, id, patch) { await wait(); const r = db[table].find((x) => x.id === id); Object.assign(r, copy(patch)); return copy(r); },
    async remove(table, id) {
      await wait();
      if (table === 'accounts') {
        if ([...db.transactions, ...db.goal_moves, ...db.recurring_items].some((t) => t.account_id === id || t.to_account_id === id)) throw new Error(FRIENDLY[23503]);
        db.balance_snapshots = db.balance_snapshots.filter((x) => x.account_id !== id);
      }
      if (table === 'goals') db.goal_moves = db.goal_moves.filter((m) => m.goal_id !== id);
      if (table === 'recurring_items') db.transactions.forEach((t) => { if (t.recurring_id === id) t.recurring_id = null; });
      if (table === 'imports') db.transactions = db.transactions.filter((t) => t.import_id !== id);
      if (table === 'categories') {
        if (db.categories.some((c) => c.parent_id === id)) throw new Error(FRIENDLY[23503]);
        [...db.transactions, ...db.recurring_items].forEach((t) => { if (t.category_id === id) t.category_id = null; });
        db.category_rules = db.category_rules.filter((r) => r.category_id !== id);
      }
      db[table] = db[table].filter((x) => x.id !== id);
    },
    async saveBatch(rows, deleteIds = [], imp = null) {
      await wait();
      const gone = new Set(deleteIds);
      db.transactions = db.transactions.filter((t) => !gone.has(t.id)).concat(copy(rows).map(stamp));
      if (imp) db.imports.push(stamp({ ...imp, is_sample: false }));
    },
    async recordRecurring(id, from, through, rows) {
      await wait();
      const item = db.recurring_items.find((r) => r.id === id);
      if (!item || item.paused || (item.recorded_through ?? null) !== (from ?? null)) return false;
      item.recorded_through = through;
      await this.saveBatch(rows);
      return true;
    },
    async savePhoto(blob) { await wait(); const path = `preview/${crypto.randomUUID()}.jpg`; photos.set(path, blob); return path; },
    async getPhoto(path) { await wait(); if (!photos.has(path)) throw new Error('That photo isn’t in this preview.'); return photos.get(path); },
    async removePhotos(paths) { await wait(); paths.forEach((p) => photos.delete(p)); },
    async saveSettings(data) { await wait(); db.app_settings = [{ data: copy(data) }]; },
    async removeSample() {
      await wait();
      const ids = new Set(db.accounts.filter((a) => a.is_sample).map((a) => a.id));
      if (db.transactions.some((t) => ids.has(t.account_id) && !t.is_sample)) throw new Error('Some of your own transactions are in sample accounts. Move or delete them first.');
      db.recurring_items = db.recurring_items.filter((r) => !r.is_sample && !ids.has(r.account_id) && !ids.has(r.to_account_id));
      db.goal_moves = db.goal_moves.filter((m) => !m.is_sample && !ids.has(m.account_id));
      for (const t of ['transactions', 'imports', 'balance_snapshots', 'category_rules', 'goals', 'income_sources', 'accounts']) db[t] = db[t].filter((r) => !r.is_sample);
    },
    async restore(backup) {
      await wait();
      if (db.accounts.length || db.transactions.length) throw new Error('A backup can only be restored when there are no accounts or transactions.');
      db = Object.fromEntries(Object.keys(TABLES).map((t) => [t, copy(backup[t] || [])]));
    },
  };
}
