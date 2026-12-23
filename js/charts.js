// Small SVG charts: one axis, hairline grid, hover, touch and keyboard readout, and a table view for every chart.

import { html, useLayoutEffect, useRef, useState } from 'preact';
import { formatCompact, formatMoney } from './core/money.js';
import { Panel, Segmented } from './ui.js';

function useWidth() {
  const ref = useRef(), [w, setW] = useState(0);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    setW(Math.round(ref.current.clientWidth));
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Round tick values in cents covering lo..hi. */
export function ticks(lo, hi, count = 4) {
  if (hi === lo) hi = lo + 100;
  const raw = (hi - lo) / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(100, [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw));
  const out = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step; v += step) out.push(Math.round(v));
  return out;
}

const PAD = { l: 52, r: 10, t: 10, b: 24 };
const LABEL = 62; // the least room an x label needs

/**
 * Shared frame: scales, grid, x labels, pointer and arrow-key tracking, tooltip.
 * `marks` limits x labels to those indexes. With `onPick`, a click, tap or Enter opens the detail for that point.
 */
function Frame({ n, lo, hi, height, xLabel, marks, label, tip, mode, onPick, children }) {
  const [ref, w] = useWidth(), [at, setAt] = useState(null);
  const tk = ticks(lo, hi, height < 170 ? 3 : 4), y0 = tk[0], y1 = tk[tk.length - 1];
  const iw = Math.max(0, w - PAD.l - PAD.r), ih = height - PAD.t - PAD.b;
  const y = (v) => PAD.t + ih - ((v - y0) / (y1 - y0)) * ih;
  const band = iw / Math.max(1, n);
  const x = mode === 'line' ? (i) => PAD.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw) : (i) => PAD.l + band * (i + 0.5);
  // Newest first, so the latest label is always kept, and skip any that would touch the one before.
  const shown = [], atEdge = (k) => x(k) > w - PAD.r - 24;
  for (const k of (marks || Array.from({ length: n }, (_, i) => i)).slice().reverse()) if (!shown.length || x(shown[shown.length - 1]) - x(k) >= LABEL + (atEdge(shown[shown.length - 1]) ? 24 : 0)) shown.push(k);
  const locate = (e) => {
    const px = e.clientX - ref.current.getBoundingClientRect().left - PAD.l;
    return Math.max(0, Math.min(n - 1, mode === 'line' ? Math.round((px / iw) * (n - 1)) : Math.floor(px / band)));
  };
  const find = (e) => setAt(locate(e));
  const key = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); setAt((a) => Math.max(0, Math.min(n - 1, (a ?? (step < 0 ? n : -1)) + step))); }
    else if ((e.key === 'Enter' || e.key === ' ') && onPick && at != null) { e.preventDefault(); onPick(at); }
    else if (e.key === 'Escape' && at != null) { e.stopPropagation(); setAt(null); }
  };
  const i = at != null && at < n ? at : null;
  return html`<div class="chart" ref=${ref} style=${`height:${height}px`}>
    ${w > 0 && html`<svg class=${onPick ? 'pick' : ''} height=${height} viewBox=${`0 0 ${w} ${height}`} role="img" aria-label=${`${label}. Use the arrow keys to read values${onPick ? ' and Enter for details' : ''}.`} tabindex="0" onPointerMove=${find} onPointerDown=${find} onPointerLeave=${() => setAt(null)} onKeyDown=${key} onBlur=${() => setAt(null)} onClick=${onPick && ((e) => onPick(locate(e)))}>
      ${mode === 'band' && i != null && html`<rect x=${x(i) - band / 2} y=${PAD.t} width=${band} height=${ih} rx="3" fill="var(--raised)" />`}
      ${tk.map((v) => html`<g key=${v}><line x1=${PAD.l} x2=${w - PAD.r} y1=${y(v)} y2=${y(v)} stroke=${v === 0 ? 'var(--axis)' : 'var(--grid)'} /><text x=${PAD.l - 8} y=${y(v) + 4} text-anchor="end">${formatCompact(v)}</text></g>`)}
      ${shown.map((k) => html`<text key=${`x${k}`} x=${x(k)} y=${height - 6} text-anchor=${atEdge(k) ? 'end' : 'middle'}>${xLabel(k)}</text>`)}
      ${children({ x, y, band, base: y(Math.max(y0, 0)), hover: i, h: height })}
    </svg>`}
    ${i != null && html`<div class="tip" role="status" style=${x(i) > w / 2 ? `right:${w - x(i) + 12}px` : `left:${x(i) + 12}px`}>${tip(i)}</div>`}
  </div>`;
}
const TipRow = ({ color, value, name }) => html`<div>${color && html`<i class="k" style=${`background:${color}`}></i>`}<b>${value}</b><span class="n">${name}</span></div>`;

/** A column with a rounded data end and a square baseline. */
function column(x, w, base, end) {
  const h = Math.abs(end - base), r = Math.min(4, h, w / 2), s = end < base ? 1 : -1;
  return `M${x},${base}V${end + s * r}Q${x},${end} ${x + r},${end}H${x + w - r}Q${x + w},${end} ${x + w},${end + s * r}V${base}Z`;
}

/** The first point of each month, for labelling long histories without repeating a month. */
export const monthMarks = (dates) => dates.map((d, i) => (i && d.slice(0, 7) !== dates[i - 1].slice(0, 7) ? i : -1)).filter((i) => i >= 0);

/** points: [{ label, short, value }] */
export function LineChart({ points, name, height = 230, color = 'var(--purple)', marks }) {
  const v = points.map((p) => p.value), min = Math.min(...v), max = Math.max(...v), room = (max - min) * 0.08 || Math.abs(max) * 0.05 || 100;
  return html`<${Frame} mode="line" n=${points.length} lo=${min - (min >= 0 && min - room < 0 ? min : room)} hi=${max + (max <= 0 && max + room / 2 > 0 ? -max : room / 2)} height=${height} label=${name} marks=${marks?.length ? marks : null} xLabel=${(i) => points[i].short}
    tip=${(i) => html`<div class="muted">${points[i].label}</div><${TipRow} color=${color} value=${formatMoney(points[i].value)} name=${name} />`}>
    ${({ x, y, hover, h }) => {
      const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(''), last = points.length - 1, m = hover ?? last;
      return html`<path d=${`${d}L${x(last)},${h - PAD.b}L${x(0)},${h - PAD.b}Z`} fill=${color} opacity=".1" /><path d=${d} fill="none" stroke=${color} stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round" />
        ${hover != null && html`<line x1=${x(hover)} x2=${x(hover)} y1=${PAD.t} y2=${h - PAD.b} stroke="var(--axis)" />`}<circle cx=${x(m)} cy=${y(points[m].value)} r="4.5" fill=${color} stroke="var(--surface)" stroke-width="2" />`;
    }}<//>`;
}

/**
 * rows: [{ label, short, values: number[], partial?, extra?: [value, name][] }], series: [{ name, color, striped? }].
 * A partial row (a month still running) is drawn faded with a dashed outline. Striped keeps two series apart
 * for people who can't tell their colours apart.
 */
export function ColumnChart({ rows, series, height = 210, label, color, onPick }) {
  const id = useRef(`s${Math.random().toString(36).slice(2)}`).current, all = rows.flatMap((r) => r.values);
  return html`<${Frame} mode="band" n=${rows.length} lo=${Math.min(0, ...all)} hi=${Math.max(0, ...all, 100)} height=${height} label=${label} xLabel=${(i) => rows[i].short} onPick=${onPick}
    tip=${(i) => html`<div class="muted">${rows[i].label}</div>${series.map((s, k) => html`<${TipRow} color=${color ? color(rows[i].values[k]) : s.color} value=${formatMoney(rows[i].values[k])} name=${s.name} />`)}${(rows[i].extra || []).map(([v, n]) => html`<${TipRow} value=${v} name=${n} />`)}`}>
    ${({ x, y, band, base, hover }) => {
      const gap = band > 8 ? 2 : band > 3 ? 1 : 0, w = Math.max(1, Math.min(26, (band * (series.length > 1 ? 0.72 : 0.7) - gap * (series.length - 1)) / series.length)), total = w * series.length + gap * (series.length - 1);
      return html`<defs>${series.map((s, k) => s.striped && html`<pattern id=${`${id}${k}`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill=${s.color} opacity=".42" /><rect width="2.6" height="5" fill=${s.color} /></pattern>`)}</defs>
        ${rows.map((r, i) => r.values.map((v, k) => { if (!v) return null; const c = color ? color(v) : series[k].color; return html`<path key=${`${i}-${k}`} d=${column(x(i) - total / 2 + k * (w + gap), w, base, y(v))} fill=${series[k].striped ? `url(#${id}${k})` : c} fill-opacity=${r.partial ? 0.45 : 1} stroke=${r.partial ? c : 'none'} stroke-dasharray="3 2" opacity=${hover == null || hover === i ? 1 : 0.6} />`; }))}`;
    }}<//>`;
}

export const Legend = ({ items }) => html`<div class="legend">${items.map((s) => html`<span><i class=${s.striped ? 'striped' : ''} style=${`--c:${s.color}`}></i>${s.name}</span>`)}</div>`;

/** A panel with a chart and its table twin. table: { head: string[], rows: any[][] } with money already formatted. */
export function ChartPanel({ title, cls, table, legend, note, controls, children }) {
  const [view, setView] = useState('chart');
  return html`<${Panel} title=${title} cls=${cls} actions=${html`${controls}<${ViewToggle} label=${title} view=${view} setView=${setView} />`}>
    ${(note || (legend && view === 'chart')) && html`<div class="row wrap" style="gap:4px 16px;margin-bottom:10px">${legend && view === 'chart' && html`<${Legend} items=${legend} />`}${note && html`<span class="note">${note}</span>`}</div>`}
    ${view === 'chart' ? children : html`<${DataTable} ...${table} />`}<//>`;
}
export const ViewToggle = ({ label, view, setView }) => html`<${Segmented} label=${`${label} view`} value=${view} onChange=${setView} options=${[['chart', 'Chart'], ['table', 'Table']]} />`;
export const DataTable = ({ head, rows }) => html`<div class="scroll"><table><thead><tr>${head.map((h, i) => html`<th class=${i ? 'num' : ''}>${h}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${r.map((c, i) => html`<td class=${i ? 'num' : ''} style=${i ? null : 'white-space:nowrap'}>${c}</td>`)}</tr>`)}</tbody></table></div>`;
