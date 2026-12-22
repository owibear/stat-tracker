// Shared building blocks. Every page uses these rather than its own markup for common things.

import { createContext, html, useContext, useEffect, useMemo, useRef, useState } from 'preact';
import { formatMoney, formatPercent } from './core/money.js';
import { RANGE_PRESETS } from './core/dates.js';

export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const PATHS = {
  dashboard: 'M3 3h7v8H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 15h7v6H3z', transactions: 'M4 7h13l-3-3M20 17H7l3 3', accounts: 'M3 10h18M5 10v8M10 10v8M14 10v8M19 10v8M3 21h18M12 3l9 5H3z',
  income: 'M12 4v14M6 12l6 6 6-6M4 21h16', expenses: 'M12 20V6M6 12l6-6 6 6M4 3h16', networth: 'M3 17l6-6 4 4 8-9M15 6h6v6', goals: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  forecasting: 'M3 20h18M4 15l5-4 3 2M14 11l2-2M18 7l2-2', analytics: 'M4 20V10M10 20V4M16 20v-8M21 20H3', reports: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7', settings: 'M3 7h9M20 7h1M3 17h1M12 17h9M16 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM8 21a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18', edit: 'M4 20h4L19 9l-4-4L4 16z', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', menu: 'M4 7h16M4 12h16M4 17h16',
  collapse: 'M4 4h16v16H4zM9 4v16', upload: 'M12 16V4M7 9l5-5 5 5M4 20h16', archive: 'M3 5h18v4H3zM5 9v11h14V9M10 13h4', restore: 'M4 12a8 8 0 1 0 3-6L4 8M4 4v4h4', warn: 'M12 4l9 16H3zM12 10v4M12 17v.5', signout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9', link: 'M9 15l6-6M8 11l-2 2a4 4 0 0 0 5 5l2-2M16 13l2-2a4 4 0 0 0-5-5l-2 2',
};
export const Icon = ({ name, size = 16 }) => html`<svg width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${PATHS[name]} /></svg>`;
export const Logo = () => html`<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="1" width="22" height="22" rx="5" fill="#2370cd" /><path d="M6 16l4-5 3 3 5-7" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>`;

export const Button = ({ kind = '', icon, children, busy, ...rest }) => html`
  <button type="button" ...${rest} class=${`btn ${kind}`} disabled=${busy || rest.disabled}>${icon && html`<${Icon} name=${icon} size=${15} />`}${busy ? 'Working…' : children}</button>`;
export const IconButton = ({ icon, label, onClick }) => html`
  <button type="button" class="btn ghost icon" title=${label} aria-label=${label} onClick=${(e) => { e.stopPropagation(); onClick(e); }}><${Icon} name=${icon} size=${15} /></button>`;

export const Field = ({ label, hint, full, children, cls = '' }) => html`<label class=${`field ${full ? 'full' : ''} ${cls}`}><span>${label}</span>${children}${hint && html`<span class="hint">${hint}</span>`}</label>`;
export const Check = ({ checked, onChange, children, full }) => html`<label class=${`check ${full ? 'full' : ''}`}><input type="checkbox" checked=${checked} onChange=${(e) => onChange(e.target.checked)} /><span>${children}</span></label>`;
/** options: [value, label] pairs, or { group, options }. */
export const Select = ({ value, onChange, options, placeholder, ...rest }) => html`
  <select ...${rest} value=${value ?? ''} onChange=${(e) => onChange(e.target.value)}>
    ${placeholder != null && html`<option value="" selected=${!value}>${placeholder}</option>`}
    ${options.map((o) => (o.group ? html`<optgroup label=${o.group}>${o.options.map(([v, l]) => html`<option value=${v} selected=${v === value}>${l}</option>`)}</optgroup>` : html`<option value=${o[0]} selected=${o[0] === value}>${o[1]}</option>`))}
  </select>`;
export const Segmented = ({ value, onChange, options, label }) => html`<div class="seg" role="group" aria-label=${label}>${options.map(([v, l]) => html`<button type="button" aria-pressed=${v === value} onClick=${() => onChange(v)}>${l}</button>`)}</div>`;

/** Category options with subcategories indented under their parent. Archived ones appear only if already chosen. */
export function useCategoryOptions(kind = 'expense', keep = null) {
  const { data } = useApp();
  return useMemo(() => {
    const live = data.categories.filter((c) => c.kind === kind && (!c.archived_at || c.id === keep));
    const by = (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name);
    const ids = new Set(live.map((c) => c.id));
    return live.filter((c) => !c.parent_id || !ids.has(c.parent_id)).sort(by)
      .flatMap((p) => [[p.id, p.name], ...live.filter((c) => c.parent_id === p.id).sort(by).map((c) => [c.id, `\u00a0\u00a0\u00a0${c.name}`])]);
  }, [data.categories, kind, keep]);
}
export const CategorySelect = ({ value, onChange, placeholder = 'Uncategorized', kind, ...rest }) => html`<${Select} ...${rest} value=${value} onChange=${onChange} placeholder=${placeholder} options=${useCategoryOptions(kind, value)} />`;
export function useAccountOptions(keep = null) {
  const { data } = useApp();
  return useMemo(() => data.accounts.filter((a) => !a.archived_at || a.id === keep).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)).map((a) => [a.id, a.currency === 'CAD' ? a.name : `${a.name} (${a.currency})`]), [data.accounts, keep]);
}
export const AccountSelect = ({ value, onChange, placeholder = 'Choose…', ...rest }) => html`<${Select} ...${rest} value=${value} onChange=${onChange} placeholder=${placeholder} options=${useAccountOptions(value)} />`;

export function Modal({ title, onClose, children, size = '' }) {
  const ref = useRef();
  useEffect(() => {
    const d = ref.current;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return html`<dialog ref=${ref} class=${size} aria-label=${title} onCancel=${(e) => { if (e.target !== ref.current) return; e.preventDefault(); onClose(); }}>
    <header><h2>${title}</h2><${IconButton} icon="close" label="Close" onClick=${onClose} /></header>${children}</dialog>`;
}

export const Panel = ({ title, actions, children, cls = '', flush }) => html`<section class=${`panel ${cls}`}>${(title || actions) && html`<header><h2>${title}</h2>${actions}</header>`}<div class=${flush ? 'flush' : 'body'}>${children}</div></section>`;
export const Empty = ({ children, action }) => html`<div class="empty"><div>${children}</div>${action}</div>`;
export const Head = ({ title, children }) => html`<div class="head"><h1>${title}</h1>${children}</div>`;

/** An amount. Colour is opt-in, for figures where direction carries meaning. */
export const Money = ({ cents, currency, plus, tone, whole }) => html`<span class=${tone ? (cents > 0 ? 'up' : cents < 0 ? 'down' : '') : ''}>${formatMoney(cents, { currency, plus, whole })}</span>`;

/** Signed change with an arrow, so direction never depends on colour. goodWhen: 'up' or 'down'. */
export function Delta({ change, goodWhen = 'up', note }) {
  if (!change) return html`<span class="faint">${note}</span>`;
  const { cents, ratio } = change;
  const cls = cents === 0 ? '' : (cents > 0) === (goodWhen === 'up') ? 'up' : 'down';
  return html`<span><span class=${cls}>${cents === 0 ? 'No change' : html`${cents > 0 ? '▲' : '▼'} ${formatMoney(Math.abs(cents), { whole: Math.abs(cents) >= 100000 })}${ratio != null && ` (${formatPercent(Math.abs(ratio))})`}`}</span> ${note}</span>`;
}

export function RangePicker() {
  const { range, setRange, dates } = useApp();
  return html`<div class="row wrap">
    ${range.preset === 'custom' && html`<div class="row"><input type="date" aria-label="From" value=${range.from || dates.from} onChange=${(e) => setRange({ ...range, from: e.target.value })} /><span class="faint">to</span><input type="date" aria-label="To" value=${range.to || dates.to} onChange=${(e) => setRange({ ...range, to: e.target.value })} /></div>`}
    <${Select} aria-label="Date range" style="width:auto" value=${range.preset} options=${RANGE_PRESETS} onChange=${(preset) => setRange(preset === 'custom' ? { preset, from: dates.from, to: dates.to } : { preset })} /></div>`;
}

/** Runs an async save with a busy flag and an inline error message. */
export function useSave() {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const { onError } = useApp();
  const run = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); return true; } catch (e) { if (!onError(e)) setError(e.message); return false; } finally { setBusy(false); }
  };
  return { busy, error, run, setError };
}
export const ErrorBox = ({ children }) => (children ? html`<div class="error-box full" role="alert">${children}</div>` : null);

export function downloadFile(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
