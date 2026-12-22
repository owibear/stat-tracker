import { html, render, useCallback, useEffect, useMemo, useRef, useState } from 'preact';
import { auth, liveBackend, previewBackend } from './backend.js';
import { useStore } from './store.js';
import { resolveRange } from './core/dates.js';
import { AppContext, Button, Empty, ErrorBox, Field, Head, Icon, IconButton, Logo, Modal, Panel } from './ui.js';
import { Dashboard } from './pages/dashboard.js';
import { Transactions } from './pages/transactions.js';
import { Accounts } from './pages/accounts.js';
import { Income } from './pages/income.js';
import { ImportPage } from './pages/import.js';
import { Settings } from './pages/settings.js';
import { TxnEditor } from './pages/txn-editor.js';

const NAV = [
  ['Overview', [['dashboard', 'Dashboard']]],
  ['Financial management', [['transactions', 'Transactions'], ['accounts', 'Accounts'], ['income', 'Income'], ['expenses', 'Expenses', 1], ['networth', 'Net Worth', 1]]],
  ['Financial planning', [['goals', 'Goals', 1], ['forecasting', 'Forecasting', 1]]],
  ['Financial intelligence', [['analytics', 'Analytics', 1], ['reports', 'Reports', 1]]],
  ['Configuration', [['settings', 'Settings']]],
];
const PLANNED = {
  expenses: ['Expenses', 'Fixed and variable breakdowns, planned against actual, and recurring bills. For now, spending by category is on the dashboard.'],
  networth: ['Net Worth', 'Asset and liability history, and what drove each change. For now, net worth history is on the dashboard and balances are in Accounts.'],
  goals: ['Goals', 'Emergency fund, house down payment and debt payoff targets with progress.'],
  forecasting: ['Forecasting', 'Projected net worth, goal dates and what-if scenarios.'],
  analytics: ['Analytics', 'Spending patterns, merchant trends, and work weeks compared with weeks off.'],
  reports: ['Reports', 'Monthly summaries that explain what changed and why.'],
};
const PAGES = { dashboard: Dashboard, transactions: Transactions, accounts: Accounts, income: Income, import: ImportPage, settings: Settings };

function useRoute() {
  const read = () => { const [path, q] = location.hash.replace(/^#\/?/, '').split('?'); const [page, sub] = path.split('/'); return { page: page || 'dashboard', sub, params: Object.fromEntries(new URLSearchParams(q || '')), key: location.hash }; };
  const [route, setRoute] = useState(read);
  useEffect(() => { const f = () => { setRoute(read()); window.scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return route;
}
const remember = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };

function Sidebar({ page, narrow, setNarrow, open, close, onExit, live }) {
  return html`<aside class=${`side ${open ? 'open' : ''}`}>
      <a class="brand" href="#/dashboard" onClick=${close}><${Logo} /><span class="text">Stat Trax</span></a>
      <nav aria-label="Main">${NAV.map(([group, items]) => html`<div class="group">${group}</div>${items.map(([id, label, soon]) => html`
        <a class="item" href=${`#/${id}`} title=${label} aria-current=${page === id || (id === 'transactions' && page === 'import') ? 'page' : undefined} onClick=${close}><${Icon} name=${id} /><span class="text">${label}</span>${soon && html`<span class="soon">Soon</span>`}</a>`)}`)}</nav>
      <div class="foot"><button class="item collapse" onClick=${() => setNarrow(!narrow)} title=${narrow ? 'Expand sidebar' : 'Collapse sidebar'}><${Icon} name="collapse" /><span class="text">Collapse</span></button>
        <button class="item" onClick=${onExit} title=${live ? 'Sign out' : 'Leave preview'}><${Icon} name="signout" /><span class="text">${live ? 'Sign out' : 'Leave preview'}</span></button></div>
    </aside><div class="scrim" onClick=${close}></div>`;
}

function Main({ backend, onExit, onSignedOut }) {
  const { data, book, actions } = useStore(backend);
  const route = useRoute();
  const [fail, setFail] = useState(null), [toasts, setToasts] = useState([]), [ask, setAsk] = useState(null), [editor, setEditor] = useState(null), [menu, setMenu] = useState(false);
  const [narrow, setNarrowState] = useState(() => remember('stat-trax-narrow', false)), [range, setRangeState] = useState(() => remember('stat-trax-range', { preset: 'this_month' }));
  const setNarrow = (v) => { setNarrowState(v); localStorage.setItem('stat-trax-narrow', v); };
  const setRange = (r) => { setRangeState(r); localStorage.setItem('stat-trax-range', JSON.stringify(r)); };
  const nextId = useRef(0);
  const toast = useCallback((text, bad) => { const id = ++nextId.current; setToasts((t) => [...t, { id, text, bad }]); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), bad ? 8000 : 3500); }, []);
  /** Returns true when the error was handled by leaving the page (signed out). */
  const onError = useCallback((e) => { console.error(e); if (e.signedOut) { onSignedOut(e.message); return true; } return false; }, []);
  const attempt = useCallback(async (fn, done) => { try { await fn(); if (done) toast(done); return true; } catch (e) { if (!onError(e)) toast(e.message, true); return false; } }, []);
  const confirm = useCallback((opts) => new Promise((resolve) => setAsk({ ...opts, resolve })), []);
  const load = () => { setFail(null); actions.load().catch((e) => { if (!onError(e)) setFail(e); }); };
  useEffect(load, [actions]);

  const dates = useMemo(() => resolveRange(range.preset, { first: book?.firstDate, from: range.from, to: range.to }), [range, book]);
  const ctx = { data, book, actions, route, range, setRange, dates, toast, confirm, attempt, onError, openEditor: setEditor, live: backend.live };
  const Page = PAGES[route.page];
  const planned = PLANNED[route.page];
  const hasSample = data?.accounts.some((a) => a.is_sample) || data?.transactions.some((t) => t.is_sample);

  return html`<${AppContext.Provider} value=${ctx}><div class=${`shell ${narrow ? 'narrow' : ''}`}>
    <${Sidebar} page=${route.page} narrow=${narrow} setNarrow=${setNarrow} open=${menu} close=${() => setMenu(false)} onExit=${onExit} live=${backend.live} />
    <div><div class="topbar"><${IconButton} icon="menu" label="Open menu" onClick=${() => setMenu(true)} /><span>Stat Trax</span>${data?.accounts.length > 0 && html`<${Button} kind="primary" icon="plus" onClick=${() => setEditor({ mode: 'new' })}>Add<//>`}</div>
    <main class="main">
      ${data && !backend.live && html`<div class="banner" style="margin-top:14px"><${Icon} name="warn" /><span class="grow">Preview with fictional data. Changes stay in this tab and are lost when you close it.</span></div>`}
      ${data && backend.live && hasSample && route.page !== 'settings' && html`<div class="banner" style="margin-top:14px"><${Icon} name="warn" /><span class="grow">Sample data is loaded, so these figures include fictional accounts.</span><a class="btn" href="#/settings/data">Remove sample data</a></div>`}
      ${data && book.missingRates.length > 0 && html`<div class="banner warn" style="margin-top:14px"><${Icon} name="warn" /><span class="grow">No exchange rate is set for ${book.missingRates.join(', ')}, so those accounts are left out of totals.</span><a class="btn" href="#/settings/currency">Set rate</a></div>`}
      ${fail ? html`<div style="padding-top:60px"><${Empty} action=${html`<div class="row">${!fail.notOwner && html`<${Button} kind="primary" onClick=${load}>Try again<//>`}<${Button} onClick=${onExit}>Sign out<//></div>`}>${fail.message}<//></div>`
      : !data ? html`<div class="stack" style="padding-top:70px" aria-label="Loading">${[40, 100, 100, 70].map((w) => html`<div class="skeleton" style=${`width:${w}%`}></div>`)}</div>`
      : Page ? html`<${Page} key=${route.page} />`
      : html`<${Head} title=${planned?.[0] || 'Page not found'} /><${Panel}><${Empty} action=${!planned && html`<a class="btn" href="#/dashboard">Go to dashboard</a>`}>${planned ? html`<p style="color:var(--ink);margin-bottom:6px">Under development</p><p style="max-width:440px">${planned[1]}</p>` : 'That address doesn’t match a page.'}<//><//>`}
    </main></div>
    ${editor && html`<${TxnEditor} key=${editor.txn?.id || 'new'} ...${editor} onClose=${() => setEditor(null)} />`}
    ${ask && html`<${Modal} title=${ask.title} size="slim" onClose=${() => { ask.resolve(false); setAsk(null); }}><div class="content">${ask.body}</div><footer><${Button} onClick=${() => { ask.resolve(false); setAsk(null); }}>Cancel<//><${Button} kind=${ask.danger ? 'danger' : 'primary'} onClick=${() => { ask.resolve(true); setAsk(null); }}>${ask.action}<//></footer><//>`}
    <${Toasts} items=${toasts} />
  </div><//>`;
}

/** Shown in the top layer, so messages are visible above an open dialog. */
function Toasts({ items }) {
  const ref = useRef();
  useEffect(() => { const el = ref.current; if (!el.showPopover) return; if (el.matches(':popover-open')) el.hidePopover(); if (items.length) el.showPopover(); }, [items]);
  return html`<div class="toasts" popover="manual" ref=${ref} role="status">${items.map((t) => html`<div class=${`toast ${t.bad ? 'bad' : ''}`} key=${t.id}>${t.text}</div>`)}</div>`;
}

function SignIn({ message, onDone, onPreview }) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [mode, setMode] = useState('in'), [error, setError] = useState(message || ''), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError(''); setNote('');
    // Read the fields themselves: a password manager can fill and submit before the page re-renders.
    const { email: emailBox, password: passwordBox } = e.target.elements, address = emailBox.value.trim();
    try {
      if (mode === 'in') { await auth.signIn(address, passwordBox.value); onDone(); return; }
      await auth.sendReset(address); setNote('If that address has an account, a reset link is on its way.');
    } catch (err) { setError(err.message); }
    setBusy(false);
  };
  return html`<div class="gate"><form onSubmit=${submit}><div class="row" style="margin-bottom:6px"><${Logo} /><h1>Stat Trax</h1></div>
    <${ErrorBox}>${error}<//>${note && html`<div class="banner" style="margin:0" role="status">${note}</div>`}
    <${Field} label="Email"><input type="email" name="email" autocomplete="username" required value=${email} onInput=${(e) => setEmail(e.target.value)} /><//>
    ${mode === 'in' && html`<${Field} label="Password"><input type="password" name="password" autocomplete="current-password" required value=${password} onInput=${(e) => setPassword(e.target.value)} /><//>`}
    <${Button} kind="primary" type="submit" busy=${busy}>${mode === 'in' ? 'Sign in' : 'Send reset link'}<//>
    <div class="row small" style="justify-content:space-between"><button type="button" class="link" onClick=${() => { setMode(mode === 'in' ? 'reset' : 'in'); setError(''); setNote(''); }}>${mode === 'in' ? 'Forgot password' : 'Back to sign in'}</button><button type="button" class="link" onClick=${onPreview}>Preview with sample data</button></div>
  </form></div>`;
}

function NewPassword({ onDone }) {
  const [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const submit = async (e) => { e.preventDefault(); setBusy(true); setError(''); try { await auth.setPassword(password); onDone(); } catch (err) { setError(err.message); setBusy(false); } };
  return html`<div class="gate"><form onSubmit=${submit}><h1>Choose a new password</h1><${ErrorBox}>${error}<//><${Field} label="New password" hint="At least 12 characters."><input type="password" autocomplete="new-password" minlength="12" required value=${password} onInput=${(e) => setPassword(e.target.value)} /><//><${Button} kind="primary" type="submit" busy=${busy}>Save password<//></form></div>`;
}

function Root() {
  const [view, setView] = useState('start'), [message, setMessage] = useState(''), [preview, setPreview] = useState(null);
  useEffect(() => {
    auth.consumeLink().then((r) => { if (r?.recovery) return setView('password'); if (r?.error) setMessage(r.error); setView(auth.session() ? 'live' : 'signin'); })
      .catch((e) => { setMessage(e.message); setView('signin'); });
  }, []);
  const toSignIn = (msg = '') => { setMessage(msg); setPreview(null); setView('signin'); };
  if (view === 'live') return html`<${Main} key="live" backend=${liveBackend} onSignedOut=${toSignIn} onExit=${async () => { await auth.signOut(); toSignIn(); }} />`;
  if (view === 'preview') return html`<${Main} key="preview" backend=${preview} onSignedOut=${toSignIn} onExit=${() => toSignIn()} />`;
  if (view === 'password') return html`<${NewPassword} onDone=${() => setView('live')} />`;
  if (view === 'signin') return html`<${SignIn} message=${message} onDone=${() => setView('live')} onPreview=${() => { setPreview(previewBackend()); setView('preview'); }} />`;
  return null;
}
render(html`<${Root} />`, document.getElementById('app'));
