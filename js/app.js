import { html, render, useCallback, useEffect, useErrorBoundary, useMemo, useRef, useState } from 'preact';
import { auth, liveBackend, previewBackend } from './backend.js';
import { useStore } from './store.js';
import { resolveRange, today } from './core/dates.js';
import { applyTheme, rememberTheme, rememberedTheme } from './core/theme.js';
import { AppContext, Button, Empty, ErrorBox, Field, Head, Icon, Logo, Modal, Panel } from './ui.js';
import { Dashboard } from './pages/dashboard.js';
import { Transactions } from './pages/transactions.js';
import { Accounts } from './pages/accounts.js';
import { Income } from './pages/income.js';
import { Expenses } from './pages/expenses.js';
import { Goals } from './pages/goals.js';
import { Analytics } from './pages/analytics.js';
import { ImportPage } from './pages/import.js';
import { Settings } from './pages/settings.js';
import { TxnEditor } from './pages/txn-editor.js';
import { RecurringForm } from './pages/schedules.js';

/** Working pages, in sidebar groups. Pages still to be built are in PLANNED and stay out of the way until they work. */
const NAV = [
  ['', [['dashboard', 'Overview']]],
  ['Financial management', [['transactions', 'Transactions'], ['accounts', 'Accounts'], ['income', 'Income'], ['expenses', 'Expenses'], ['import', 'Import CSV', 'upload']]],
  ['Financial planning', [['goals', 'Goals']]],
  ['Financial intelligence', [['analytics', 'Analytics']]],
  ['Configuration', [['settings', 'Settings']]],
];
/** What the phone's More menu holds: every working page that isn't already on the bar. */
const MORE = [['income', 'Income'], ['expenses', 'Expenses'], ['goals', 'Goals'], ['analytics', 'Analytics'], ['import', 'Import CSV', 'upload'], ['settings', 'Settings']];
const PLANNED = {
  networth: ['Net Worth', 'Asset and liability history, and what drove each change. For now, net worth history is on Overview and balances are in Accounts.'],
  forecasting: ['Forecasting', 'Projected net worth, goal dates and what-if scenarios.'],
  reports: ['Reports', 'Monthly summaries that explain what changed and why.'],
};
const PAGES = { dashboard: Dashboard, transactions: Transactions, accounts: Accounts, income: Income, expenses: Expenses, goals: Goals, analytics: Analytics, import: ImportPage, settings: Settings };

function useRoute() {
  const read = () => { const [path, q] = location.hash.replace(/^#\/?/, '').split('?'); const [page, sub] = path.split('/'); return { page: page || 'dashboard', sub, params: Object.fromEntries(new URLSearchParams(q || '')), key: location.hash }; };
  const [route, setRoute] = useState(read);
  useEffect(() => { const f = () => { setRoute(read()); window.scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return route;
}
const remember = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };

const current = (on) => (on ? 'page' : undefined);

function Sidebar({ page, narrow, setNarrow, onExit, live }) {
  const [plans, setPlans] = useState(!!PLANNED[page]);
  return html`<aside class="side">
      <a class="brand" href="#/dashboard"><${Logo} /><span class="text">Stat Trax</span></a>
      <nav aria-label="Main">${NAV.map(([group, items]) => html`${group && html`<div class="group">${group}</div>`}${items.map(([id, label, icon]) => html`
        <a class="item" href=${`#/${id}`} title=${label} aria-current=${current(page === id)}><${Icon} name=${icon || id} /><span class="text">${label}</span></a>`)}`)}
        <div class="plans" style="margin-top:14px"><button class="item planned" aria-expanded=${plans} onClick=${() => setPlans(!plans)}><span>In development</span><${Icon} name="down" size=${14} cls="chev" /></button>
          ${plans && Object.entries(PLANNED).map(([id, [label]]) => html`<a class="item planned" href=${`#/${id}`} aria-current=${current(page === id)}><${Icon} name=${id} /><span class="text">${label}</span></a>`)}</div></nav>
      <div class="foot"><button class="item" onClick=${() => setNarrow(!narrow)} title=${narrow ? 'Expand sidebar' : 'Collapse sidebar'}><${Icon} name="collapse" /><span class="text">Collapse</span></button>
        <button class="item" onClick=${onExit} title=${live ? 'Sign out' : 'Leave preview'}><${Icon} name="signout" /><span class="text">${live ? 'Sign out' : 'Leave preview'}</span></button></div>
    </aside>`;
}

/** Phone navigation: the four places used most, with adding a transaction under the thumb. */
function TabBar({ page, onAdd, onMore, menu }) {
  const tab = (id, label) => html`<a href=${`#/${id}`} aria-current=${current(page === id)}><${Icon} name=${id} size=${21} />${label}</a>`;
  return html`<nav class="tabbar" aria-label="Main">${tab('dashboard', 'Overview')}${tab('transactions', 'Transactions')}
    <button class="add" aria-label="Add transaction" onClick=${onAdd}><span><${Icon} name="plus" size=${23} /></span></button>
    ${tab('accounts', 'Accounts')}<button aria-current=${current(page !== 'dashboard' && page !== 'transactions' && page !== 'accounts')} aria-expanded=${menu} onClick=${onMore}><${Icon} name="more" size=${21} />More</button></nav>`;
}
function MoreMenu({ page, onClose, onExit, live }) {
  return html`<${Modal} title="More" onClose=${onClose}><nav class="menu-list" aria-label="More pages">${MORE.map(([id, label, icon]) => html`<a href=${`#/${id}`} aria-current=${current(page === id)} onClick=${onClose}><${Icon} name=${icon || id} size=${20} />${label}</a>`)}
    <div class="rule"></div><button onClick=${() => { onClose(); onExit(); }}><${Icon} name="signout" size=${20} />${live ? 'Sign out' : 'Leave preview'}</button><div class="rule"></div></nav>
    <div class="plan-list small"><span>In development</span>${Object.entries(PLANNED).map(([id, [label]]) => html`<div><${Icon} name=${id} size=${17} />${label}</div>`)}</div><//>`;
}

/** Keeps a fault on one page from blanking the whole app. */
function Guard({ children }) {
  const [error, reset] = useErrorBoundary((e) => console.error(e));
  return error ? html`<div style="padding-top:60px"><${Panel}><${Empty} action=${html`<div class="row"><${Button} kind="primary" onClick=${reset}>Try again<//><${Button} onClick=${() => location.reload()}>Reload the app<//></div>`}>This page ran into a problem. Your saved data isn’t affected.<p class="small faint" style="margin-top:8px;overflow-wrap:anywhere">Details: ${error?.message || String(error)}</p><//><//></div>` : children;
}
const Loading = () => html`<div aria-label="Loading" role="status"><div class="head"><div class="skeleton" style="width:150px;height:24px"></div></div><div class="wealth"><div class="skeleton" style="height:300px"></div><div class="stats">${[1, 2, 3, 4].map(() => html`<div class="skeleton" style="height:72px"></div>`)}</div></div></div>`;

function Main({ backend, onExit, onSignedOut }) {
  const { data, book, actions } = useStore(backend);
  const route = useRoute();
  const [fail, setFail] = useState(null), [toasts, setToasts] = useState([]), [ask, setAsk] = useState(null), [editor, setEditor] = useState(null), [schedule, setSchedule] = useState(null), [menu, setMenu] = useState(false);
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

  // An app left open overnight has to move on to the new day, or money due today would still look upcoming.
  const [day, setDay] = useState(today);
  useEffect(() => { const f = () => setDay(today()), timer = setInterval(f, 60000); document.addEventListener('visibilitychange', f); addEventListener('pageshow', f); return () => { clearInterval(timer); document.removeEventListener('visibilitychange', f); removeEventListener('pageshow', f); }; }, []);

  // Bills, pay and transfers on a schedule are recorded once their day has come, however long the app was closed.
  useEffect(() => {
    if (!data) return;
    actions.recordDue(day).then((r) => {
      if (!r) return;
      if (r.count) toast(r.count === 1 ? `Recorded ${r.names[0]}` : r.names.length === 1 ? `Recorded ${r.names[0]}, ${r.count} times` : `Recorded ${r.count} repeating entries`);
      r.errors.forEach((e) => toast(`Couldn’t record ${e}`, true));
    }).catch((e) => { if (!onError(e)) toast(e.message, true); });
  }, [data?.recurring, day]);

  const colors = data?.settings.colors;
  useEffect(() => { if (data) { applyTheme(colors); if (backend.live) rememberTheme(colors); } }, [!data, colors]);
  useEffect(() => () => applyTheme(rememberedTheme()), []);

  const dates = useMemo(() => resolveRange(range.preset, { now: day, first: book?.firstDate, from: range.from, to: range.to }), [range, book, day]);
  const ctx = { data, book, actions, route, range, setRange, dates, day, toast, confirm, attempt, onError, openEditor: setEditor, openRecurring: setSchedule, live: backend.live };
  const add = () => { if (data?.accounts.length) return setEditor({ mode: 'new' }); if (data) { location.hash = '#/accounts'; toast('Add an account first, then its transactions.'); } };
  const Page = PAGES[route.page];
  const planned = PLANNED[route.page];
  const hasSample = data?.accounts.some((a) => a.is_sample) || data?.transactions.some((t) => t.is_sample);

  return html`<${AppContext.Provider} value=${ctx}><div class=${`shell ${narrow ? 'narrow' : ''}`}>
    <${Sidebar} page=${route.page} narrow=${narrow} setNarrow=${setNarrow} onExit=${onExit} live=${backend.live} />
    <div style="min-width:0">
    <main class="main">
      ${data && !backend.live && html`<div class="banner top"><${Icon} name="warn" /><span class="grow">Preview with fictional data. Changes stay in this tab and are lost when you close it.</span></div>`}
      ${data && backend.live && hasSample && route.page !== 'settings' && html`<div class="banner top"><${Icon} name="warn" /><span class="grow">Sample data is loaded, so these figures include fictional accounts.</span><a class="btn" href="#/settings/data">Remove sample data</a></div>`}
      ${data && book.missingRates.length > 0 && html`<div class="banner warn top"><${Icon} name="warn" /><span class="grow">No exchange rate is set for ${book.missingRates.join(', ')}, so those accounts are left out of totals.</span><a class="btn" href="#/settings/currency">Set rate</a></div>`}
      ${fail ? html`<div style="padding-top:60px"><${Empty} action=${html`<div class="row">${!fail.notOwner && html`<${Button} kind="primary" onClick=${load}>Try again<//>`}<${Button} onClick=${onExit}>Sign out<//></div>`}>${fail.message}<//></div>`
      : !data ? html`<${Loading} />`
      : Page ? html`<${Guard} key=${route.page}><${Page} /><//>`
      : html`<${Head} title=${planned?.[0] || 'Page not found'} /><${Panel}><${Empty} action=${!planned && html`<a class="btn" href="#/dashboard">Go to Overview</a>`}>${planned ? html`<p style="color:var(--ink);font-weight:600;margin-bottom:6px">In development</p><p style="max-width:440px">${planned[1]}</p>` : 'That address doesn’t match a page.'}<//><//>`}
    </main></div>
    <${TabBar} page=${route.page} onAdd=${add} onMore=${() => setMenu(true)} menu=${menu} />
    ${menu && html`<${MoreMenu} page=${route.page} onClose=${() => setMenu(false)} onExit=${onExit} live=${backend.live} />`}
    ${editor && html`<${TxnEditor} key=${editor.txn?.id || 'new'} ...${editor} onClose=${() => setEditor(null)} />`}
    ${schedule && html`<${RecurringForm} key=${schedule.item?.id || 'new'} ...${schedule} onClose=${() => setSchedule(null)} />`}
    ${ask && html`<${Modal} title=${ask.title} size="slim" onClose=${() => { ask.resolve(false); setAsk(null); }}><div class="content">${ask.body}</div><footer><${Button} onClick=${() => { ask.resolve(false); setAsk(null); }}>Cancel<//><${Button} kind=${ask.danger ? 'danger' : 'primary'} onClick=${() => { ask.resolve(true); setAsk(null); }}>${ask.action}<//></footer><//>`}
    <${Toasts} items=${toasts} />
  </div><//>`;
}

/** Messages. Only while a dialog is open do they need the browser's top layer, to be visible above it. */
function Toasts({ items }) {
  const ref = useRef();
  useEffect(() => { const el = ref.current; el.removeAttribute('popover'); if (items.length && el.showPopover && document.querySelector('dialog[open]')) { el.setAttribute('popover', 'manual'); el.showPopover(); } }, [items]);
  return html`<div class="toasts" ref=${ref} role="status">${items.map((t) => html`<div class=${`toast ${t.bad ? 'bad' : ''}`} key=${t.id}>${t.text}</div>`)}</div>`;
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
applyTheme(rememberedTheme());
const box = document.getElementById('app');
box.replaceChildren(); // the "Loading" line from index.html
render(html`<${Guard}><${Root} /><//>`, box);
