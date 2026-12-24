// Shared building blocks. Every page uses these rather than its own markup for common things.

import { createContext, html, useContext, useEffect, useMemo, useRef, useState } from 'preact';
import { formatMoney, formatPercent } from './core/money.js';
import { RANGE_PRESETS } from './core/dates.js';
import { isNegligible } from './core/insights.js';

export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const PATHS = {
  dashboard: 'M3 3h7v8H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 15h7v6H3z', transactions: 'M4 7h13l-3-3M20 17H7l3 3', accounts: 'M3 10h18M5 10v8M10 10v8M14 10v8M19 10v8M3 21h18M12 3l9 5H3z',
  income: 'M12 4v14M6 12l6 6 6-6M4 21h16', expenses: 'M12 20V6M6 12l6-6 6 6M4 3h16', networth: 'M3 17l6-6 4 4 8-9M15 6h6v6', goals: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  forecasting: 'M3 20h18M4 15l5-4 3 2M14 11l2-2M18 7l2-2', analytics: 'M4 20V10M10 20V4M16 20v-8M21 20H3', reports: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7', settings: 'M3 7h9M20 7h1M3 17h1M12 17h9M16 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM8 21a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18', edit: 'M4 20h4L19 9l-4-4L4 16z', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', menu: 'M4 7h16M4 12h16M4 17h16',
  collapse: 'M4 4h16v16H4zM9 4v16', upload: 'M12 16V4M7 9l5-5 5 5M4 20h16', archive: 'M3 5h18v4H3zM5 9v11h14V9M10 13h4', restore: 'M4 12a8 8 0 1 0 3-6L4 8M4 4v4h4', warn: 'M12 4l9 16H3zM12 10v4M12 17v.5', signout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9', link: 'M9 15l6-6M8 11l-2 2a4 4 0 0 0 5 5l2-2M16 13l2-2a4 4 0 0 0-5-5l-2 2',
  check: 'M5 12l5 5 9-10', more: 'M4 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M18 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0', right: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7', filter: 'M4 6h16M7 12h10M10 18h4', select: 'M4 6l2 2 3-4M4 16l2 2 3-4M13 6h7M13 17h7', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5', wallet: 'M4 7h15v12H4zM4 7l11-4v4M15 13h.01', card: 'M3 6h18v13H3zM3 10h18M7 15h4', lock: 'M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3', unlock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 7.5-2',
  camera: 'M4 8h3.5L9 5h6l1.5 3H20v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', repeat: 'M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3',
  drop: 'M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z', box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8', piggy: 'M12 3v18M16 7H10a3 3 0 0 0 0 5h4a3 3 0 0 1 0 5H8',
};
export const Icon = ({ name, size = 16, cls }) => html`<svg class=${cls} width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${PATHS[name]} /></svg>`;
export const Logo = () => html`<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="1" width="22" height="22" rx="6" fill="var(--blue)" /><path d="M6 16l4-5 3 3 5-7" fill="none" stroke="var(--on-blue)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg>`;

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
  // A press that starts and ends on the backdrop closes read-only sheets. Forms stay open so nothing typed is lost.
  const down = useRef(false);
  const outside = (e) => { const r = ref.current.getBoundingClientRect(); return e.target === ref.current && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right); };
  return html`<dialog ref=${ref} class=${size} aria-label=${title} onPointerDown=${(e) => { down.current = outside(e); }} onClick=${(e) => { if (down.current && outside(e) && !ref.current.querySelector('form')) onClose(); }} onCancel=${(e) => { if (e.target !== ref.current) return; e.preventDefault(); onClose(); }}>
    <header><h2>${title}</h2><${IconButton} icon="close" label="Close" onClick=${onClose} /></header>${children}</dialog>`;
}

/* ---------- Figures and sections ---------- */

/** The tinted icon that identifies a kind of money. Tones: blue, teal, green, coral, purple, amber, slate. */
export const Chip = ({ icon, tone = 'slate', small }) => html`<span class=${`chip t-${tone} ${small ? 'sm' : ''}`}><${Icon} name=${icon} size=${small ? 14 : 17} /></span>`;

/** A titled band of related figures. `when` says which date or period they cover: 'now' for balances, 'period' for totals. */
export const Section = ({ title, when, kind = 'period', note, children }) => html`<section class="section" aria-label=${title}><header><h2>${title}</h2>${when && html`<span class="kind"><${Icon} name=${kind === 'now' ? 'clock' : 'calendar'} size=${13} />${when}</span>`}${note && html`<p>${note}</p>`}</header>${children}</section>`;

/** A supporting figure. The whole card opens its detail. */
export const Stat = ({ label, value, tone = 'slate', icon, sub, meter, onClick }) => html`<button type="button" class=${`stat t-${tone}`} onClick=${onClick}><${Chip} icon=${icon} tone=${tone} /><span class="label">${label}</span><${Icon} name="right" size=${14} /><span class="value">${value}</span>${meter != null && html`<span class="sub meter"><i style=${`width:${Math.round(Math.max(0, Math.min(1, meter)) * 100)}%`}></i></span>`}<span class="sub">${sub}</span></button>`;

/** A row that shows or hides what is under it. */
export const Expand = ({ open, onToggle, children }) => html`<button type="button" class="expand" aria-expanded=${open} onClick=${onToggle}><span class="grow">${children}</span><${Icon} name="down" size=${15} cls="chev" /></button>`;

/** True at or below a width. The default matches the phone layout in app.css. */
export function useNarrow(width = 760) {
  const q = useMemo(() => matchMedia(`(max-width: ${width}px)`), []), [on, setOn] = useState(q.matches);
  useEffect(() => { const f = () => setOn(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, [q]);
  return on;
}

/** Remembers a small display preference in this browser. */
export function useRemembered(key, initial) {
  const [v, setV] = useState(() => { try { return JSON.parse(localStorage.getItem(key)) ?? initial; } catch { return initial; } });
  return [v, (x) => { setV(x); localStorage.setItem(key, JSON.stringify(x)); }];
}

export const Panel = ({ title, actions, children, cls = '', flush }) => html`<section class=${`panel ${cls}`}>${(title || actions) && html`<header><h2>${title}</h2>${actions}</header>`}<div class=${flush ? 'flush' : 'body'}>${children}</div></section>`;
export const Empty = ({ children, action }) => html`<div class="empty"><div>${children}</div>${action}</div>`;
export const Head = ({ title, children }) => html`<div class="head"><h1>${title}</h1>${children}</div>`;

/** An amount. Colour is opt-in, for figures where direction carries meaning. */
export const Money = ({ cents, currency, plus, tone, whole }) => html`<span class=${tone ? (cents > 0 ? 'up' : cents < 0 ? 'down' : '') : ''}>${formatMoney(cents, { currency, plus, whole })}</span>`;

/**
 * Signed change with an arrow, so direction never depends on colour. goodWhen: 'up' or 'down'.
 * Changes too small to matter are neutral. `exact` always gives the full amount.
 */
export function Delta({ change, goodWhen = 'up', exact, compact, none = '' }) {
  if (!change) return html`<span class="faint">${none}</span>`;
  const { cents, ratio } = change, flat = isNegligible(change);
  if (cents === 0 || (flat && !exact)) return html`<span class="delta flat">${compact ? 'Same' : cents === 0 ? 'No change' : 'About the same'}</span>`;
  const cls = flat ? 'flat' : (cents > 0) === (goodWhen === 'up') ? 'up' : 'down', size = Math.abs(cents);
  return html`<span class=${`delta ${cls}`}>${cents > 0 ? '▲' : '▼'} ${formatMoney(size, { whole: compact || (!exact && size >= 100000) })}${ratio != null && !compact && ` (${formatPercent(Math.abs(ratio))})`}</span>`;
}

export function RangePicker() {
  const { range, setRange, dates } = useApp();
  // Moving one end past the other brings the other along, so the dates shown are always the dates used.
  const pick = (from, to, moved) => { if (from && to) setRange({ preset: 'custom', from: moved === 'to' && from > to ? to : from, to: moved === 'from' && from > to ? from : to }); };
  return html`<div class="row wrap">
    ${range.preset === 'custom' && html`<div class="row"><input type="date" required aria-label="From" value=${dates.from} onChange=${(e) => pick(e.target.value, dates.to, 'from')} /><span class="faint">to</span><input type="date" required aria-label="To" value=${dates.to} onChange=${(e) => pick(dates.from, e.target.value, 'to')} /></div>`}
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
