// Your own colours. The defaults live in css/app.css; this only overrides what you changed, and works out the shades
// that go with it (panels, borders, text) so everything stays readable on any background.

/** key: [label, default, what it colours] */
export const COLORS = {
  background: ['Background', '#0a0d13', 'The page, with panels and borders matched to it'],
  sidebar: ['Sidebar', '#0f141d', 'The menu, and the bar at the bottom on a phone'],
  blue: ['Buttons and links', '#4f9cf9', 'Buttons, links and whatever is selected'],
  green: ['Income', '#34d399', 'Pay, refunds and improvements'],
  coral: ['Expenses and debt', '#fb7185', 'Spending, money owed and declines'],
  teal: ['Cash', '#2dd4bf', 'Cash and accessible money'],
  purple: ['Investments', '#a78bfa', 'Investments and net worth'],
  amber: ['Restricted and upcoming', '#fbbf24', 'Restricted money, warnings and upcoming entries'],
  slate: ['Transfers and other', '#7f90a8', 'Transfers and non-liquid assets'],
};
const ACCENTS = ['blue', 'green', 'coral', 'teal', 'purple', 'amber', 'slate'];
export const isHex = (s) => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
export const mix = (a, b, share) => { const p = rgb(a), q = rgb(b); return hex(p.map((v, i) => v + (q[i] - v) * share)); };
const luminance = (h) => { const [r, g, b] = rgb(h).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** WCAG contrast: 4.5 is the least for text, 3 for shapes. */
export const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

const LIGHT = '#eef2f8', DARK = '#10151e';
/** The usual text colours, or pure white or black on a mid-tone where those fall short. */
const inkFor = (bg) => { const best = (a, b) => (contrast(a, bg) >= contrast(b, bg) ? a : b), usual = best(LIGHT, DARK); return contrast(usual, bg) >= 4.6 ? usual : best('#ffffff', '#000000'); };
/** The colour itself when it reads well enough on every given background, otherwise the closest shade that does. */
function readable(color, grounds, least, ink = inkFor(grounds[0])) {
  for (let s = 0; s <= 1; s += 0.05) { const c = mix(color, ink, s); if (grounds.every((g) => contrast(c, g) >= least)) return c; }
  return ink;
}

/** Surfaces and text for a page background or a sidebar. */
function neutrals(base) {
  const ink = inkFor(base), dark = luminance(ink) > 0.5, away = dark ? '#000000' : '#ffffff';
  // Panels are a step lighter than the page. On a mid-tone they step away from the text instead, until it reads well.
  let surface = mix(base, '#ffffff', dark ? 0.05 : 0.55);
  while (contrast(ink, surface) < 9 && surface !== away) { const next = mix(surface, away, 0.12); if (next === surface) break; surface = next; }
  const step = (n) => mix(surface, ink, n), raised = step(0.05), hover = step(0.1);
  return { ink, dark, surface, raised, hover, field: mix(surface, dark ? '#000000' : '#ffffff', dark ? 0.35 : 0.6), line: step(0.11), strong: step(0.24), edge: step(0.34), grid: step(0.09), axis: step(0.3),
    ink2: readable(step(0.66), [surface, base, hover], 5.5, ink), ink3: readable(step(0.5), [surface, base, raised], 4.5, ink) };
}

/** CSS variables for a set of chosen colours: { blue: '#…', … }. Empty when nothing was changed. */
export function themeVars(chosen = {}) {
  const own = (k) => isHex(chosen[k]) && chosen[k].toLowerCase() !== COLORS[k][1], pick = (k) => (own(k) ? chosen[k].toLowerCase() : COLORS[k][1]), v = {};
  const page = own('background') ? neutrals(pick('background')) : null, nav = own('sidebar') ? neutrals(pick('sidebar')) : null;
  if (page) Object.assign(v, { '--plane': pick('background'), '--surface': page.surface, '--raised': page.raised, '--hover': page.hover, '--field': page.field, '--line': page.line, '--line-strong': page.strong, '--edge': page.edge, '--edge-2': page.edge, '--grid': page.grid, '--axis': page.axis, '--ink': page.ink, '--ink-2': page.ink2, '--ink-3': page.ink3, 'color-scheme': page.dark ? 'dark' : 'light' });
  if (nav) Object.assign(v, { '--nav': pick('sidebar'), '--nav-ink': nav.ink, '--nav-ink-2': nav.ink2, '--nav-ink-3': nav.ink3, '--nav-raised': mix(pick('sidebar'), nav.ink, 0.1), '--nav-line': mix(pick('sidebar'), nav.ink, 0.13), '--nav-line-strong': mix(pick('sidebar'), nav.ink, 0.24) });
  const ink = page?.ink || LIGHT, surface = page?.surface || '#151b26', raised = page?.raised || '#1e2634';
  for (const k of ACCENTS) {
    if (own(k)) v[`--${k}`] = pick(k);
    if (own(k) || page) v[`--${k}-text`] = readable(pick(k), [surface, raised], 4.5);
  }
  const tint = (k, share, ground = surface) => mix(ground, pick(k), share), strongText = (k, grounds) => readable(mix(pick(k), ink, 0.45), grounds, 4.5);
  if (own('blue') || page) Object.assign(v, { '--link': readable(mix(pick('blue'), ink, 0.25), [surface, raised, page ? pick('background') : COLORS.background[1]], 4.5, ink), '--blue-ink': strongText('blue', [tint('blue', 0.24), tint('blue', 0.17)]) });
  if (own('blue')) Object.assign(v, { '--blue-hi': mix(pick('blue'), '#ffffff', 0.18), '--on-blue': contrast('#07101e', pick('blue')) >= contrast('#ffffff', pick('blue')) ? '#07101e' : '#ffffff' });
  if (own('blue') || nav) { const ground = pick('sidebar'), navInk = nav?.ink || LIGHT; v['--nav-active'] = v['--nav-active-2'] = readable(mix(pick('blue'), navInk, 0.5), [ground, mix(ground, pick('blue'), 0.17)], 4.5, navInk); }
  if (own('coral') || page) Object.assign(v, { '--coral-ink': strongText('coral', [tint('coral', 0.22), tint('coral', 0.1)]), '--coral-ink-2': strongText('coral', [tint('coral', 0.11)]), '--on-coral': contrast('#10060a', pick('coral')) >= contrast('#ffffff', pick('coral')) ? '#10060a' : '#ffffff' });
  if (own('amber') || page) v['--amber-ink'] = strongText('amber', [surface, tint('amber', 0.1)]);
  return v;
}

let applied = [];
export function applyTheme(chosen, root = document.documentElement) {
  const v = themeVars(chosen);
  for (const k of applied) if (!(k in v)) root.style.removeProperty(k);
  for (const [k, x] of Object.entries(v)) root.style.setProperty(k, x);
  applied = Object.keys(v);
  root.classList.toggle('light', v['color-scheme'] === 'light');
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', v['--nav'] || COLORS.sidebar[1]);
}

/** Kept in this browser too, so your colours are there from the first moment instead of after your data loads. */
const KEY = 'stat-trax-colors';
export const rememberTheme = (chosen) => { try { chosen && Object.keys(chosen).length ? localStorage.setItem(KEY, JSON.stringify(chosen)) : localStorage.removeItem(KEY); } catch { /* storage is off */ } };
export const rememberedTheme = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
