// CSV reading, column detection, type and category suggestions, and duplicate detection.
// Pure functions: nothing here touches the page or the database.

import { detectDateFormat, diffDays, parseDate } from './dates.js';
import { parseCents } from './money.js';

/* ---------- CSV ---------- */

export function detectDelimiter(text) {
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim()).slice(0, 15);
  let best = ',', bestScore = 0;
  for (const d of [',', ';', '\t', '|']) {
    const counts = lines.map((l) => l.replace(/"[^"]*"/g, '').split(d).length - 1).filter((n) => n > 0);
    const score = counts.length * Math.min(...(counts.length ? counts : [0]));
    if (score > bestScore) { best = d; bestScore = score; }
  }
  return best;
}

/** RFC 4180 parser: quoted fields, doubled quotes, and line breaks inside quotes. */
export function parseCsv(text, delimiter = detectDelimiter(text)) {
  const s = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], field = '', quoted = false;
  const endField = () => { row.push(field.trim()); field = ''; };
  const endRow = () => { endField(); if (row.some((c) => c !== '')) rows.push(row); row = []; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += c;
    } else if (c === '"' && field.trim() === '') { field = ''; quoted = true; }
    else if (c === delimiter) endField();
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; endRow(); }
    else field += c;
  }
  if (field !== '' || row.length) endRow();
  return rows;
}

/* ---------- Column detection ---------- */

const HEADER_HINTS = {
  date: [/^transaction date$/i, /^date$/i, /trans.*date/i, /date/i],
  debit: [/^debit/i, /withdraw/i, /money out/i, /paid out/i, /retrait/i],
  credit: [/^credit(?!.*card)/i, /deposit/i, /money in/i, /paid in/i, /d[ée]p[ôo]t/i],
  amount: [/^amount$/i, /amount/i, /^cad\$?$/i, /montant/i, /value/i],
  merchant: [/merchant/i, /payee/i, /^name$/i, /vendor/i],
  description: [/^description( 1)?$/i, /descr/i, /details/i, /memo/i, /narrative/i, /transaction$/i],
  description2: [/^description 2$/i, /sub-?description/i, /^memo$/i],
};
const PAYMENT_TEXT = /PAYMENT|PAIEMENT|THANK YOU|MERCI|PYMT/;
const anyDate = (v) => ['YMD', 'MDY', 'DMY', 'COMPACT', 'TEXT'].some((f) => parseDate(v, f));

/**
 * Suggests a full import configuration for a file.
 * @returns {{headerRow: number, columns: Record<string, number|null>, dateFormat: string|null, dateAmbiguous: boolean, amountSign: string}}
 *   headerRow is -1 when the file has no header line.
 */
export function detectConfig(rows, { isLiability = false } = {}) {
  const columns = { date: null, merchant: null, description: null, description2: null, amount: null, debit: null, credit: null };
  const firstData = rows.findIndex((r) => r.length > 1 && r.some(anyDate) && r.some((c) => parseCents(c) != null && !anyDate(c)));
  let headerRow = -1;
  for (let i = Math.min(firstData < 0 ? rows.length : firstData, 30) - 1; i >= 0; i--) {
    if (rows[i].length > 1 && rows[i].some((c) => /date/i.test(c))) { headerRow = i; break; }
  }
  const data = rows.slice(firstData < 0 ? headerRow + 1 : firstData);
  if (headerRow >= 0) {
    const used = new Set();
    for (const key of ['date', 'debit', 'credit', 'amount', 'merchant', 'description', 'description2']) {
      for (const re of HEADER_HINTS[key]) {
        const i = rows[headerRow].findIndex((h, n) => !used.has(n) && re.test(h));
        if (i >= 0) { columns[key] = i; used.add(i); break; }
      }
    }
    if (columns.debit == null || columns.credit == null) {
      if (columns.amount != null) { columns.debit = null; columns.credit = null; }
    } else columns.amount = null;
  } else if (data.length) {
    const width = Math.max(...data.map((r) => r.length));
    const col = (i) => data.slice(0, 60).map((r) => r[i] ?? '');
    const filled = (i) => col(i).filter(Boolean);
    for (let i = 0; i < width && columns.date == null; i++) if (filled(i).length && filled(i).every(anyDate)) columns.date = i;
    const numeric = [];
    for (let i = 0; i < width; i++) if (i !== columns.date && filled(i).length && filled(i).every((v) => parseCents(v) != null && !anyDate(v))) numeric.push(i);
    // Two neighbouring columns where each row fills exactly one are debit and credit (TD and CIBC style).
    const pair = numeric.find((i) => numeric.includes(i + 1) && col(i).every((v, r) => !!v !== !!(col(i + 1)[r])));
    if (pair != null) { columns.debit = pair; columns.credit = pair + 1; } else if (numeric.length) columns.amount = numeric[0];
    let bestLen = 0;
    for (let i = 0; i < width; i++) {
      if (i === columns.date || numeric.includes(i)) continue;
      const len = filled(i).reduce((s, v) => s + v.length, 0);
      if (len > bestLen) { bestLen = len; columns.description = i; }
    }
  }
  const { format, ambiguous } = columns.date == null ? { format: null, ambiguous: false }
    : detectDateFormat(data.map((r) => r[columns.date]).filter((v) => v && anyDate(v)));
  // Card exports often list purchases as positive numbers. A payment row settles it: its sign is the opposite
  // of a purchase's. Without one, assume the more common sign is purchases.
  let amountSign = 'negative_out';
  if (columns.amount != null && isLiability) {
    const v = data.map((r) => ({ n: parseCents(r[columns.amount]), pay: PAYMENT_TEXT.test(normalizeText(r.join(' '))) })).filter((x) => x.n);
    const pays = v.filter((x) => x.pay);
    const purchases = pays.length ? -pays.reduce((s, x) => s + Math.sign(x.n), 0) : v.reduce((s, x) => s + Math.sign(x.n), 0);
    if (purchases > 0) amountSign = 'positive_out';
  }
  return { headerRow, columns, dateFormat: format, dateAmbiguous: ambiguous, amountSign };
}

/* ---------- Text cleaning ---------- */

export const normalizeText = (s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

/** "TIM HORTONS #2231 CALGARY AB" -> "Tim Hortons". Falls back to the original text. */
export function cleanMerchant(text) {
  const raw = String(text ?? '').trim();
  let s = raw.replace(/^(?:(?:POS\b|PURCHASE\b|VISA DEBIT\b|INTERAC PURCHASE\b|CONTACTLESS\b|PREAUTHORIZED DEBIT\b|SQ ?\*|TST ?\*|PAYPAL ?\*)[\s-]*)+/i, '');
  s = s.split(/\s{2,}|\s#|#\d|\s\d{3,}/)[0].replace(/\s+(AB|BC|SK|MB|ON|QC|NB|NS|PE|NL|YT|NT|NU)$/i, '').replace(/[\s*_-]+$/, '').trim();
  if (s.length < 2) s = raw;
  return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s&/.-])([a-zà-ÿ])/g, (_, p, c) => p + c.toUpperCase()) : s;
}

/* ---------- Rules ---------- */

export function ruleMatches(rule, t) {
  const p = normalizeText(rule.pattern);
  if (!p || rule.enabled === false) return false;
  const texts = rule.field === 'merchant' ? [t.merchant] : rule.field === 'description' ? [t.description] : [t.merchant, t.description];
  return texts.map(normalizeText).some((x) => (rule.match === 'equals' ? x === p : rule.match === 'starts_with' ? x.startsWith(p) : x.includes(p)));
}
/** Lowest priority number wins; ties go to the longer, more specific pattern. */
export function findRule(rules, t) {
  let best = null;
  for (const r of rules) {
    if (!ruleMatches(r, t)) continue;
    if (!best || r.priority < best.priority || (r.priority === best.priority && r.pattern.length > best.pattern.length)) best = r;
  }
  return best;
}
const signAllows = (type, cents) => !((type === 'expense' && cents > 0) || ((type === 'income' || type === 'refund') && cents < 0));

/** Applies the best rule. A rule can never give a transaction a type its sign contradicts. */
export function applyRule(rules, t) {
  const r = findRule(rules, t);
  if (!r) return t;
  const type = r.set_type && signAllows(r.set_type, t.amount_cents) ? r.set_type : t.type;
  return { ...t, category_id: r.category_id, type, merchant: r.set_merchant || t.merchant, rule_id: r.id };
}

/* ---------- Type suggestion ---------- */

/** A first guess at what a bank row is. Always shown for review before importing. */
export function suggestType(cents, text, account) {
  const s = normalizeText(text);
  const has = (re) => re.test(s);
  if (has(/\bINTEREST\b/) && !has(/E TRANSFER|ETRANSFER/)) return 'interest';
  if (account?.is_liability) {
    if (cents < 0) return 'expense';
    return has(PAYMENT_TEXT) ? 'debt_repayment' : 'refund';
  }
  const person = has(/E TRANSFER|ETRANSFER|INTERAC/);
  if (cents < 0) {
    if (has(/VISA|MASTERCARD|MASTER CARD|AMEX|AMERICAN EXPRESS|CREDIT CARD|LOAN|LINE OF CREDIT/) && has(/PAYMENT|PYMT|PMT|BILL|PAY\b/)) return 'debt_repayment';
    if (!person && has(/TFSA|FHSA|RRSP|WEALTHSIMPLE|QUESTRADE|INVEST/)) return 'investment_contribution';
    if (!person && has(/TRANSFER|\bTFR\b|\bXFER\b/)) return 'transfer';
    return 'expense';
  }
  if (!person && has(/TRANSFER|\bTFR\b|\bXFER\b/)) return 'transfer';
  if (has(/REFUND|REVERSAL|RETURN\b/)) return 'refund';
  return 'income';
}

/* ---------- Rows to transactions ---------- */

export const importKey = (date, cents, text) => `${date}|${cents}|${normalizeText(text)}`;

/**
 * Turns raw rows into reviewable transactions. Rows that cannot be read are returned with an error, never dropped silently.
 */
export function mapRows(rows, config, account, rules = []) {
  const c = config.columns;
  const cell = (r, i) => (i == null ? '' : r[i] ?? '');
  return rows.slice(config.headerRow + 1).map((r, i) => {
    const line = config.headerRow + 2 + i;
    const date = parseDate(cell(r, c.date), config.dateFormat);
    const description = [cell(r, c.description), cell(r, c.description2)].filter(Boolean).join(' ');
    let cents = null, problem = null;
    if (c.debit != null || c.credit != null) {
      const dt = cell(r, c.debit), ct = cell(r, c.credit);
      const d = dt ? parseCents(dt) : 0, k = ct ? parseCents(ct) : 0;
      if (d == null || k == null) problem = 'Amount not readable';
      else if (d && k) problem = 'Has both a debit and a credit';
      else cents = Math.abs(k) - Math.abs(d);
    } else {
      cents = parseCents(cell(r, c.amount));
      if (cents == null) problem = 'Amount not readable';
      else if (config.amountSign === 'positive_out') cents = cents === 0 ? 0 : -cents;
    }
    if (!date) problem = 'Date not readable';
    else if (!problem && cents === 0) problem = 'Amount is zero';
    if (problem) return { line, raw: r, error: problem };
    const label = cell(r, c.merchant) || description;
    const base = { account_id: account.id, txn_date: date, merchant: cleanMerchant(label), description, amount_cents: cents,
      type: suggestType(cents, `${label} ${description}`, account), category_id: null };
    return { line, raw: r, txn: { ...applyRule(rules, base), import_key: importKey(date, cents, description || label) } };
  });
}

/**
 * Marks duplicates against what is already stored.
 *  - exact: the same bank row was imported before. Counted, so two identical coffees on one day both survive
 *    the first import and are both recognized the second time.
 *  - possible: a transaction you entered yourself, or the other side of a recorded transfer, with the same
 *    amount in the same account within 3 days.
 */
export function markDuplicates(mapped, existing, accountId) {
  const mine = existing.filter((t) => t.account_id === accountId);
  const seen = new Map();
  for (const t of mine) if (t.import_key) seen.set(t.import_key, (seen.get(t.import_key) || 0) + 1);
  const manual = mine.filter((t) => !t.import_key);
  const claimed = new Set();
  return mapped.map((m) => {
    if (m.error) return m;
    const left = seen.get(m.txn.import_key) || 0;
    if (left) { seen.set(m.txn.import_key, left - 1); return { ...m, duplicate: 'exact' }; }
    const near = manual.filter((t) => !claimed.has(t.id) && t.amount_cents === m.txn.amount_cents && Math.abs(diffDays(t.txn_date, m.txn.txn_date)) <= 3)
      .sort((a, b) => Math.abs(diffDays(a.txn_date, m.txn.txn_date)) - Math.abs(diffDays(b.txn_date, m.txn.txn_date)))[0];
    if (near) { claimed.add(near.id); return { ...m, duplicate: 'possible', match: near }; }
    return { ...m, duplicate: null };
  });
}

/* ---------- CSV export ---------- */

/** Quotes a cell, and defuses text a spreadsheet would run as a formula. */
export function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
