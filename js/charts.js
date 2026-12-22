// Small SVG charts: one axis, hairline grid, hover and keyboard readout, and a table view for every chart.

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

/** Shared frame: scales, grid, x labels, pointer and arrow-key tracking, tooltip. */
function Frame({ n, lo, hi, height, xLabel, label, tip, mode, children }) {
  const [ref, w] = useWidth(), [at, setAt] = useState(null);
  const tk = ticks(lo, hi), y0 = tk[0], y1 = tk[tk.length - 1];
  const iw = Math.max(0, w - PAD.l - PAD.r), ih = height - PAD.t - PAD.b;
  const y = (v) => PAD.t + ih - ((v - y0) / (y1 - y0)) * ih;
  const band = iw / Math.max(1, n);
  const x = mode === 'line' ? (i) => PAD.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw) : (i) => PAD.l + band * (i + 0.5);
  const every = Math.max(1, Math.ceil((n * 62) / Math.max(1, iw)));
  const find = (e) => {
    const px = e.clientX - ref.current.getBoundingClientRect().left - PAD.l;
    const i = mode === 'line' ? Math.round((px / iw) * (n - 1)) : Math.floor(px / band);
    setAt(Math.max(0, Math.min(n - 1, i)));
  };
  const key = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); setAt((a) => Math.max(0, Math.min(n - 1, (a ?? n) + step))); } else if (e.key === 'Escape') setAt(null);
  };
  const i = at != null && at < n ? at : null;
  return html`<div class="chart" ref=${ref} style=${`height:${height}px`}>
    ${w > 0 && html`<svg height=${height} viewBox=${`0 0 ${w} ${height}`} role="img" aria-label=${label} tabindex="0" onPointerMove=${find} onPointerDown=${find} onPointerLeave=${() => setAt(null)} onKeyDown=${key} onBlur=${() => setAt(null)}>
      ${tk.map((v) => html`<g key=${v}><line x1=${PAD.l} x2=${w - PAD.r} y1=${y(v)} y2=${y(v)} stroke=${v === 0 ? 'var(--axis)' : 'var(--grid)'} /><text x=${PAD.l - 8} y=${y(v) + 4} text-anchor="end">${formatCompact(v)}</text></g>`)}
      ${Array.from({ length: n }, (_, k) => k).filter((k) => (n - 1 - k) % every === 0).map((k) => html`<text key=${`x${k}`} x=${x(k)} y=${height - 6} text-anchor=${mode === 'line' && k === n - 1 && n > 1 ? 'end' : 'middle'}>${xLabel(k)}</text>`)}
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

/** points: [{ label, short, value }] */
export function LineChart({ points, name, height = 230 }) {
  const v = points.map((p) => p.value), min = Math.min(...v), max = Math.max(...v), room = (max - min) * 0.08 || Math.abs(max) * 0.05 || 100;
  return html`<${Frame} mode="line" n=${points.length} lo=${min - (min >= 0 && min - room < 0 ? min : room)} hi=${max + room / 2} height=${height} label=${name} xLabel=${(i) => points[i].short}
    tip=${(i) => html`<div class="muted">${points[i].label}</div><${TipRow} color="var(--series-1)" value=${formatMoney(points[i].value)} name=${name} />`}>
    ${({ x, y, hover, h }) => {
      const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(''), last = points.length - 1, m = hover ?? last;
      return html`<path d=${`${d}L${x(last)},${h - PAD.b}L${x(0)},${h - PAD.b}Z`} fill="var(--series-1)" opacity=".1" /><path d=${d} fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
        ${hover != null && html`<line x1=${x(hover)} x2=${x(hover)} y1=${PAD.t} y2=${h - PAD.b} stroke="var(--axis)" />`}<circle cx=${x(m)} cy=${y(points[m].value)} r="4.5" fill="var(--series-1)" stroke="var(--surface)" stroke-width="2" />`;
    }}<//>`;
}

/** rows: [{ label, short, values: number[] }], series: [{ name, color }]. One series may carry negatives. */
export function ColumnChart({ rows, series, height = 210, label, color }) {
  const all = rows.flatMap((r) => r.values);
  return html`<${Frame} mode="band" n=${rows.length} lo=${Math.min(0, ...all)} hi=${Math.max(0, ...all, 100)} height=${height} label=${label} xLabel=${(i) => rows[i].short}
    tip=${(i) => html`<div class="muted">${rows[i].label}</div>${series.map((s, k) => html`<${TipRow} color=${color ? color(rows[i].values[k]) : s.color} value=${formatMoney(rows[i].values[k])} name=${s.name} />`)}`}>
    ${({ x, y, band, base, hover }) => {
      const gap = band > 8 ? 2 : band > 3 ? 1 : 0, w = Math.max(1, Math.min(24, (band * (series.length > 1 ? 0.72 : 0.7) - gap * (series.length - 1)) / series.length)), total = w * series.length + gap * (series.length - 1);
      return rows.map((r, i) => r.values.map((v, k) => (v ? html`<path key=${`${i}-${k}`} d=${column(x(i) - total / 2 + k * (w + gap), w, base, y(v))} fill=${color ? color(v) : series[k].color} opacity=${hover == null || hover === i ? 1 : 0.55} />` : null)));
    }}<//>`;
}

export const Legend = ({ items }) => html`<div class="legend">${items.map((s) => html`<span><i style=${`background:${s.color}`}></i>${s.name}</span>`)}</div>`;

/** Ranked horizontal bars. One hue: the length carries the value. */
export const RankedBars = ({ rows, total }) => {
  const max = Math.max(...rows.map((r) => r.cents), 1);
  return html`<div class="bars">${rows.map((r) => html`<a key=${r.id} href=${r.href}><span class="t muted">${r.name}</span><span><span class="b" style=${`display:block;width:${(Math.max(0, r.cents) / max) * 100}%`}></span></span><span class="num">${formatMoney(r.cents, { whole: true })}</span><span class="num faint share">${total > 0 ? `${Math.round((r.cents / total) * 100)}%` : ''}</span></a>`)}</div>`;
};

/** A panel with a chart and its table twin. table: { head: string[], rows: any[][] } with money already formatted. */
export function ChartPanel({ title, cls, table, legend, children }) {
  const [view, setView] = useState('chart');
  return html`<${Panel} title=${title} cls=${cls} actions=${html`${legend && view === 'chart' && html`<${Legend} items=${legend} />`}<${Segmented} label=${`${title} view`} value=${view} onChange=${setView} options=${[['chart', 'Chart'], ['table', 'Table']]} />`}>
    ${view === 'chart' ? children : html`<div style="max-height:300px;overflow:auto"><table><thead><tr>${table.head.map((h, i) => html`<th class=${i ? 'num' : ''}>${h}</th>`)}</tr></thead><tbody>${table.rows.map((r) => html`<tr>${r.map((c, i) => html`<td class=${i ? 'num' : ''}>${c}</td>`)}</tr>`)}</tbody></table></div>`}<//>`;
}
