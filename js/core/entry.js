// Turns what is typed into a form into transaction rows, and back again. Shared by quick entry and the full editor.

import { ACCOUNT_TYPES, TRANSFER_TYPES, buildTransfer } from './finance.js';
import { findRule, normalizeText } from './importer.js';
import { centsToInput, parseCents } from './money.js';
import { isDate } from './dates.js';

const FLAGS = ['is_fixed', 'is_essential', 'is_recurring', 'is_planned'];
/** Types where you choose whether money came in or went out. */
export const EITHER_WAY = new Set(['interest', 'balance_adjustment']);

export const blankForm = (over = {}) => ({ type: 'expense', date: '', merchant: '', description: '', amount: '', accountId: '', fromId: '', toId: '', received: '', interest: '', interestCategoryId: '',
  categoryId: '', sourceId: '', gross: '', deductions: '', direction: 'out', notes: '', tags: '', is_fixed: null, is_essential: null, is_recurring: null, is_planned: null, ...over });

/** The rows saved together with this one. */
export const groupOf = (t, transactions) => (t.transfer_group ? transactions.filter((x) => x.transfer_group === t.transfer_group) : [t]);
const legs = (group) => ({ out: group.find((t) => TRANSFER_TYPES.has(t.type) && t.amount_cents < 0), in: group.find((t) => TRANSFER_TYPES.has(t.type) && t.amount_cents > 0), interest: group.find((t) => t.type === 'interest') });

export function formFromTxn(t, transactions) {
  const g = legs(groupOf(t, transactions));
  const main = g.out || g.in || t;
  const f = blankForm({ type: t.type, date: t.txn_date, merchant: main.merchant, description: main.description, amount: centsToInput(Math.abs(t.amount_cents)), accountId: t.account_id,
    categoryId: t.category_id || '', sourceId: t.income_source_id || '', gross: centsToInput(t.gross_cents), deductions: centsToInput(t.deductions_cents),
    direction: t.amount_cents > 0 ? 'in' : 'out', notes: main.notes, tags: (main.tags || []).join(', '), ...Object.fromEntries(FLAGS.map((k) => [k, main[k] ?? null])) });
  if (g.out || g.in) {
    Object.assign(f, { type: main.type, date: main.txn_date, amount: centsToInput(Math.abs(main.amount_cents)), fromId: g.out?.account_id || '', toId: g.in?.account_id || '', categoryId: '' });
    if (g.out && g.in && g.in.amount_cents !== -g.out.amount_cents) f.received = centsToInput(g.in.amount_cents);
    if (g.interest) Object.assign(f, { interest: centsToInput(Math.abs(g.interest.amount_cents)), interestCategoryId: g.interest.category_id || '' });
  }
  return f;
}

const need = (ok, msg) => { if (!ok) throw new Error(msg); };
const positive = (text, what) => { const c = parseCents(text); need(c != null && c > 0, `Check ${what}. It has to be a number greater than zero, such as 24.50.`); return c; };
const optional = (text, what) => { if (!String(text).trim()) return null; const c = parseCents(text); need(c != null && c >= 0, `${what} isn’t a valid amount.`); return c; };

/**
 * Validates a form and returns the rows to save and the ids they replace.
 * Import fingerprints and dates on existing rows are kept, so editing never defeats duplicate detection.
 */
export function composeTxn(f, { accountById, transactions, existing = null, uid = () => crypto.randomUUID() }) {
  need(isDate(f.date), 'Enter a valid date.');
  const shared = { merchant: f.merchant.trim(), description: f.description.trim(), notes: f.notes.trim(), tags: [...new Set(f.tags.split(',').map((s) => s.trim()).filter(Boolean))], ...Object.fromEntries(FLAGS.map((k) => [k, f[k] ?? null])) };
  const group = existing ? groupOf(existing, transactions) : [];
  const old = legs(group);
  const keep = (row, prev) => ({ category_id: null, income_source_id: null, gross_cents: null, deductions_cents: null, transfer_group: null, import_id: prev?.import_id ?? null, import_key: prev?.import_key ?? null, is_sample: prev?.is_sample ?? false, recurring_id: prev?.recurring_id ?? null, receipt_path: prev?.receipt_path ?? null, ...row, id: prev?.id || uid() });
  const deleteIds = group.map((t) => t.id);

  if (TRANSFER_TYPES.has(f.type)) {
    const cents = positive(f.amount, 'the amount');
    need(f.fromId || f.toId, 'Choose at least one account.');
    // An imported purchase or deposit being turned into a transfer becomes the side on its own account.
    if (existing && !old.out && !old.in) old[existing.account_id === f.toId ? 'in' : 'out'] = existing;
    if (f.fromId && f.toId) {
      const from = accountById.get(f.fromId), to = accountById.get(f.toId);
      const cross = from.currency !== to.currency;
      const receivedCents = cross ? positive(f.received, `the amount received in ${to.currency}`) : cents;
      const interestCents = f.type === 'debt_repayment' && ACCOUNT_TYPES[to.type].loan ? optional(f.interest, 'Interest') || 0 : 0;
      if (f.type === 'debt_repayment') need(to.is_liability, 'A debt repayment has to go to a credit card, loan or other liability.');
      const rows = buildTransfer({ id: existing?.transfer_group || uid(), type: f.type, date: f.date, fromId: f.fromId, toId: f.toId, cents, receivedCents, interestCents, interestCategoryId: f.interestCategoryId || null, shared });
      const main = old.out || old.in;
      return { deleteIds, rows: rows.map((r, i) => {
        const prev = [old.out, old.in, old.interest][i];
        const row = keep(r, prev);
        if (prev && main && prev !== main) { // the second side keeps its own bank date and text unless you changed them
          if (f.date === main.txn_date) row.txn_date = prev.txn_date;
          if (shared.merchant === main.merchant) row.merchant = prev.merchant;
          if (shared.description === main.description) row.description = prev.description;
        }
        return row;
      }) };
    }
    const prev = (f.fromId ? old.out : old.in) || (group.length === 1 ? existing : null);
    return { deleteIds, rows: [keep({ ...shared, txn_date: f.date, type: f.type, account_id: f.fromId || f.toId, amount_cents: f.fromId ? -cents : cents }, prev), ...unpaired(group, prev)] };
  }

  need(f.accountId, 'Choose an account.');
  const account = accountById.get(f.accountId);
  const row = { ...shared, txn_date: f.date, type: f.type, account_id: f.accountId };
  if (f.type === 'income') {
    const gross = optional(f.gross, 'Gross pay'), ded = optional(f.deductions, 'Deductions');
    if (gross != null || ded != null) {
      need(gross != null && ded != null, 'Enter both gross pay and deductions, or leave both empty.');
      need(gross > ded, 'Gross pay has to be more than the deductions.');
      Object.assign(row, { gross_cents: gross, deductions_cents: ded, amount_cents: gross - ded });
    } else row.amount_cents = positive(f.amount, 'the amount');
    row.income_source_id = f.sourceId || null;
  } else {
    const cents = positive(f.amount, 'the amount');
    row.amount_cents = f.type === 'expense' || (EITHER_WAY.has(f.type) && f.direction === 'out') ? -cents : cents;
    if (f.type !== 'balance_adjustment' && !(f.type === 'interest' && !account.is_liability && f.direction === 'in')) row.category_id = f.categoryId || null;
  }
  return { deleteIds, rows: [keep(row, existing), ...unpaired(group, existing)] };
}
/** When a transfer stops being one, an imported other side is still real bank activity: keep it, without a partner. */
const unpaired = (group, used) => group.filter((t) => t.id !== used?.id && t.import_key).map((t) => ({ ...t, transfer_group: null }));

/** Fresh copies of a transaction, or of both sides of a transfer, ready to save. */
export function duplicateRows(t, transactions, date, uid = () => crypto.randomUUID()) {
  const group = t.transfer_group ? uid() : null;
  return groupOf(t, transactions).map((x) => ({ ...x, id: uid(), txn_date: date, transfer_group: group, import_id: null, import_key: null, recurring_id: null, receipt_path: null }));
}

/** Category for a merchant: a rule first, then whatever you last used for it. */
export function suggestCategory(merchant, { rules, transactions }) {
  const key = normalizeText(merchant);
  if (!key) return null;
  const rule = findRule(rules, { merchant, description: '' });
  if (rule) return rule.category_id;
  let best = null;
  for (const t of transactions) if (t.category_id && normalizeText(t.merchant) === key && (!best || t.txn_date > best.txn_date)) best = t;
  return best?.category_id || null;
}
