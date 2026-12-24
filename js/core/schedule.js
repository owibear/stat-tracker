// Entries that repeat on a schedule you set: when they fall due, and the transactions they become.
// (Bills the app notices by itself are in patterns.js.)

import { ACCOUNT_TYPES, TRANSFER_TYPES } from './finance.js';
import { blankForm, composeTxn } from './entry.js';
import { addDays, addMonths, isDate, maxDate } from './dates.js';
import { centsToInput } from './money.js';

/** name: [label, times a year] */
export const FREQUENCIES = { weekly: ['Every week', 52], biweekly: ['Every two weeks', 26], monthly: ['Every month', 12], quarterly: ['Every three months', 4], yearly: ['Every year', 1] };
export const RECURRING_TYPES = { expense: 'Bill or expense', income: 'Income', transfer: 'Transfer', investment_contribution: 'Investment contribution', debt_repayment: 'Debt repayment' };

/** The nth due date. Always counted from the first, so a bill due on the 31st returns to the 31st after February. */
export function occurrence({ frequency, start_date }, n) {
  if (frequency === 'weekly' || frequency === 'biweekly') return addDays(start_date, n * (frequency === 'weekly' ? 7 : 14));
  return addMonths(start_date, n * { monthly: 1, quarterly: 3, yearly: 12 }[frequency]);
}

/** Due dates after `after` (or from the start when null) up to and including `to`. */
export function dueBetween(item, after, to) {
  const out = [], last = item.end_date && item.end_date < to ? item.end_date : to;
  for (let n = 0; n < 6000; n++) {
    const d = occurrence(item, n);
    if (d > last) break;
    if (!after || d > after) out.push(d);
  }
  return out;
}
/** What still has to be recorded today. Nothing while paused. */
export const dueNow = (item, now) => (item.paused ? [] : dueBetween(item, item.recorded_through, now));

/** The next date that hasn't been recorded and isn't past, or null once the schedule has ended or while it is paused. */
export function nextDue(item, now) {
  if (item.paused) return null;
  const after = item.recorded_through ? maxDate(item.recorded_through, addDays(now, -1)) : addDays(now, -1);
  for (let n = 0; n < 6000; n++) {
    const d = occurrence(item, n);
    if (item.end_date && d > item.end_date) return null;
    if (d > after) return d;
  }
  return null;
}
export const perMonth = (item) => Math.round((item.amount_cents * FREQUENCIES[item.frequency][1]) / 12);

/** The transactions for one due date. They are ordinary entries: editing or deleting one leaves the schedule alone. */
export function rowsForDate(item, date, { accountById, uid = () => crypto.randomUUID() }) {
  const moves = TRANSFER_TYPES.has(item.type);
  const form = blankForm({ type: item.type, date, merchant: item.name, amount: centsToInput(item.amount_cents), notes: item.notes || '', is_recurring: true, sourceId: item.income_source_id || '', categoryId: item.category_id || '',
    ...(moves ? { fromId: item.account_id, toId: item.to_account_id } : { accountId: item.account_id }) });
  return composeTxn(form, { accountById, transactions: [], uid }).rows.map((r) => ({ ...r, recurring_id: item.id, is_sample: !!item.is_sample }));
}

const need = (ok, msg) => { if (!ok) throw new Error(msg); };
/** Checks what was typed and returns the record to save. `cents` is the amount already read from the form. */
export function composeRecurring(f, cents, accountById) {
  const moves = TRANSFER_TYPES.has(f.type), from = accountById.get(f.accountId), to = accountById.get(f.toId);
  need(f.name.trim(), 'Enter a name, such as Rent.');
  need(cents > 0, 'Enter an amount greater than zero, such as 1450.');
  need(from, 'Choose an account.');
  need(isDate(f.start), 'Enter a valid first date.');
  need(!f.end || (isDate(f.end) && f.end >= f.start), 'The last date has to be on or after the first.');
  if (moves) {
    need(to && to.id !== from.id, 'Choose two different accounts.');
    need(from.currency === to.currency, 'A repeating transfer needs two accounts in the same currency.');
    need(f.type !== 'debt_repayment' || to.is_liability, 'A debt repayment has to go to a credit card, loan or other liability.');
  }
  return { name: f.name.trim(), type: f.type, account_id: from.id, to_account_id: moves ? to.id : null, amount_cents: cents, category_id: f.type === 'expense' ? f.categoryId || null : null, income_source_id: f.type === 'income' ? f.sourceId || null : null,
    notes: (f.notes || '').trim(), frequency: f.frequency, start_date: f.start, end_date: f.end || null };
}
/** True when part of each payment is interest, which a schedule can't know in advance. */
export const hidesInterest = (type, to) => type === 'debt_repayment' && !!to && !!ACCOUNT_TYPES[to.type].loan;
