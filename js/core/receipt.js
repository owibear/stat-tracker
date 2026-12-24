// Picks the store, date and total out of the text read from a receipt photo. Fixed rules, no guessing beyond them:
// anything that can't be found is left empty for you to fill in.

import { addDays, makeDate } from './dates.js';
import { normalizeText } from './importer.js';

const AMOUNT = /(?<![\d.,/-])\$?\s?(\d{1,3}(?:[ ,]\d{3})+|\d{1,6})\s?[.,]\s?(\d{2})(?![\d%/]|[.,-]\d)/g;
/** Letters that are easily read in place of digits, corrected only where a number is expected. */
const digits = (s) => s.replace(/(?<=[\d$.,/-]\s?)[oO](?=[\d.,/-]|\b)/g, '0').replace(/(?<=\d[.,]?)[lI|](?=\d)/g, '1').replace(/(?<=[\d][.,]\d?)[sS](?=\d|\b)/g, '5');
const amountsIn = (line) => [...digits(line).matchAll(AMOUNT)].map((m) => +m[1].replace(/[ ,]/g, '') * 100 + +m[2]);
const plain = (line) => normalizeText(line.replace(/0(?=[a-z])|(?<=[a-z])0/gi, 'o').replace(/1(?=[a-z])|(?<=[a-z])1/gi, 'l')).toLowerCase();

const NOT_TOTAL = /\b(sub ?total|soustotal|sous total|total (tax|taxes|items?|savings?|saved|discounts?|number|qty|points|gst|hst|pst|qst)|tax(es)? total|items? total|you saved|savings?|points?|change|cash|tendered|tip|gratuity)\b/;
const TOTAL = /\b(grand total|total|tota|amount due|balance due|amount paid|montant)\b/;
const PAID = /\b(visa|mastercard|debit|interac|amex|purchase|amount|approved|card)\b/;

function findTotal(lines) {
  const totals = [], paid = [], all = [];
  let named = false;
  lines.forEach((line, i) => {
    const text = plain(line), here = amountsIn(line);
    if (!/\b(change|cash|tendered|saved|savings?|points?)\b/.test(text)) all.push(...here);
    if (NOT_TOTAL.test(text)) return;
    named ||= TOTAL.test(text);
    // On some receipts the amount is printed under the word.
    const next = amountsIn(lines[i + 1] || ''), found = here.length ? here : TOTAL.test(text) && next.length === 1 && !/[a-z]{4}/.test(plain(lines[i + 1])) ? next : [];
    if (!found.length) return;
    if (TOTAL.test(text)) totals.push(found[found.length - 1]); else if (PAID.test(text)) paid.push(found[found.length - 1]);
  });
  const best = (l) => (l.length ? Math.max(...l) : null), total = best(totals);
  // The largest total is the one after tax and tip. If there is a total line but its amount can't be read, some other
  // amount on the receipt would only be wrong, so nothing is filled in.
  return { cents: total || best(paid) || (named ? null : best(all)) || null, sure: total > 0 && !(best(paid) > total) };
}

const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const monthNo = (s) => 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(s.slice(0, 3).toLowerCase()) / 3 + 1;
/** Dates on receipts come in every order, so each reading that is a real, recent date is considered and the latest one wins. */
function findDate(lines, now) {
  const oldest = addDays(now, -550), out = [];
  const year = (y) => (y.length === 2 ? 2000 + +y : +y);
  const take = (...options) => { const ok = [...new Set(options.filter((d) => d && d <= now && d >= oldest))].sort(); if (ok.length) out.push({ date: ok[ok.length - 1], sure: ok.length === 1 }); };
  for (const raw of lines) {
    const line = digits(raw);
    for (const [, a, b, c] of line.matchAll(/(?<!\d)(\d{4}|\d{1,2})\s?[/.-]\s?(\d{1,2})\s?[/.-]\s?(\d{4}|\d{2})(?!\d)/g)) {
      if (a.length === 4) take(makeDate(+a, +b, +c)); else if (c.length === 4) take(makeDate(+c, +a, +b), makeDate(+c, +b, +a));
      else take(makeDate(year(c), +a, +b), makeDate(year(c), +b, +a), makeDate(year(a), +b, +c));
    }
    for (const [, m, d, y] of line.matchAll(new RegExp(`\\b(${MONTH})\\b[a-z]*\\.?\\s?(\\d{1,2})(?:st|nd|rd|th)?(?:,\\s?|\\s|/)'?(\\d{4}|\\d{2})(?!\\d|:)`, 'gi'))) take(makeDate(year(y), monthNo(m), +d));
    for (const [, d, m, y] of line.matchAll(new RegExp(`(?<!\\d)(\\d{1,2})[ -]?(${MONTH})\\.?[ -,]*'?(\\d{4}|\\d{2})(?!\\d|:)`, 'gi'))) take(makeDate(year(y), monthNo(m), +d));
  }
  return out[0] || { date: null, sure: false };
}

const NOISE = /\b(receipt|invoice|welcome|thank|customer|copy|store|order|table|server|cashier|tel|phone|www|http|com|ca|gst|hst|date|time|street|st|ave|avenue|road|rd|blvd|drive|dr|hwy|unit|suite|alberta|ontario|canada|open|hours|manager|duplicate|sale|purchase|transaction)\b/;
const tidy = (s) => { const t = s.replace(/[^\p{L}\p{N}&'’.\- ]+/gu, ' ').replace(/\s+(#|no\.?)?\s*\d{2,}\s*$/i, '').replace(/^[\s.\-'’]+|[\s.\-'’]+$/g, '').replace(/\s+/g, ' ').trim(); return t === t.toUpperCase() ? t.toLowerCase().replace(/(^|[\s\-&.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : t; };

/** `known` are the merchant names already used, most recent first. One of those printed near the top beats any other reading. */
function findStore(lines, known) {
  const top = lines.slice(0, 12), text = ` ${top.map(plain).join(' ')} `;
  const seen = known.filter((n) => plain(n).length >= 4 && text.includes(` ${plain(n)} `)).sort((a, b) => plain(b).length - plain(a).length)[0];
  if (seen) return seen;
  const line = top.slice(0, 7).find((l) => { const t = plain(l), letters = (l.match(/\p{L}/gu) || []).length; return letters >= 3 && letters >= l.replace(/\s/g, '').length * 0.6 && !NOISE.test(t) && !amountsIn(l).length; });
  return line ? tidy(line.replace(/\s{4,}\S{1,2}$/, '').replace(/ ?- ?(?=\p{L})/gu, (d) => (d.length === 2 ? '-' : d))).replace(/\b(ltd|inc|corp|ltee)\b\.?$/i, '').trim().slice(0, 80) : '';
}

/** Two readings of the same photo: the first one counts, and the second fills in what it missed or wasn't sure of. */
export function mergeReceipts(a, b) {
  const date = a.date ? a : b, total = a.totalSure || (a.cents && !b.totalSure) ? a : b;
  return { merchant: a.merchant || b.merchant, date: date.date, dateSure: date.dateSure, cents: total.cents, totalSure: total.totalSure };
}
export const isComplete = (r) => !!(r.merchant && r.date && r.cents && r.totalSure);

/** @returns {{merchant: string, date: string|null, dateSure: boolean, cents: number|null, totalSure: boolean}} */
export function parseReceipt(text, { now, known = [] }) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const total = findTotal(lines), date = findDate(lines, now);
  return { merchant: findStore(lines, known), date: date.date, dateSure: date.sure, cents: total.cents, totalSure: total.sure };
}
