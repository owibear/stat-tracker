// One transaction in a list. Used on Overview, in accounts, in detail sheets, and for the whole Transactions page on a phone.

import { html } from 'preact';
import { TRANSFER_TYPES, TXN_TYPES, isOutsideContribution, uncountedReason } from '../core/finance.js';
import { formatDay, formatDate, today } from '../core/dates.js';
import { formatMoney } from '../core/money.js';
import { Chip, Icon, useApp } from '../ui.js';

const LOOK = { expense: ['expenses', 'coral'], income: ['income', 'green'], refund: ['restore', 'green'], transfer: ['transactions', 'slate'], investment_contribution: ['networth', 'purple'], debt_repayment: ['card', 'slate'], interest: ['drop', 'coral'], balance_adjustment: ['edit', 'slate'] };
const lookOf = (t) => (t.type === 'interest' && t.amount_cents > 0 ? ['income', 'green'] : LOOK[t.type]);
export const isGain = (t) => ['income', 'refund'].includes(t.type) || (t.type === 'interest' && t.amount_cents > 0);
/** By date, then by when it was entered. One saved since the app opened has no entry time yet, which makes it the newest. */
const entered = (t) => t.created_at || '9999';
export const newestFirst = (a, b) => (a.txn_date < b.txn_date ? 1 : a.txn_date > b.txn_date ? -1 : entered(a) < entered(b) ? 1 : entered(a) > entered(b) ? -1 : a.id < b.id ? 1 : -1);
export const titleOf = (t) => t.merchant || t.description || TXN_TYPES[t.type];

/** Says, before and after saving, when an entry won't change the balance today. Empty when it will. */
export function balanceNote(book, rows) {
  const r = rows.map((t) => uncountedReason(book, t)).find(Boolean);
  if (!r) return '';
  if (r.kind === 'future') return `This is dated after today, so it will show as upcoming and be added to the balance on ${formatDate(r.date)}.`;
  if (r.kind === 'opening') return `This is before ${r.account.name}’s opening date, ${formatDate(r.date)}. It counts in income and spending, but the balance won’t change.`;
  return `You entered ${r.account.name}’s balance for ${formatDate(r.date)}, which already includes everything up to then, so the balance won’t change.`;
}

/** Keeps one row for each movement between accounts: the side the money left, or the only side there is. */
export function oncePerTransfer(list) {
  const left = new Set(list.filter((t) => t.transfer_group && TRANSFER_TYPES.has(t.type) && t.amount_cents < 0).map((t) => t.transfer_group));
  return list.filter((t) => !(t.transfer_group && TRANSFER_TYPES.has(t.type) && t.amount_cents > 0 && left.has(t.transfer_group)));
}

/**
 * `plain` shows the row as it affects its own account, for lists where each side of a transfer is its own row.
 * 'account' also leaves the account's name out. `pick` turns the row into a choice: { on, toggle }.
 */
export function TxnRow({ t, plain, pick }) {
  const { book, data, openEditor } = useApp();
  const a = book.accountById.get(t.account_id), [icon, tone] = lookOf(t), moves = TRANSFER_TYPES.has(t.type);
  const other = moves && t.transfer_group && data.transactions.find((x) => x.transfer_group === t.transfer_group && x.id !== t.id && x.account_id !== t.account_id && TRANSFER_TYPES.has(x.type));
  const b = other && book.accountById.get(other.account_id);
  const kind = moves ? (isOutsideContribution(t) ? 'From outside' : 'One-sided transfer') : book.categoryById.get(t.category_id)?.name || (['expense', 'refund'].includes(t.type) ? 'Uncategorized' : TXN_TYPES[t.type]);
  const where = other ? (plain === 'account' ? `${t.amount_cents < 0 ? 'To' : 'From'} ${b?.name}` : t.amount_cents < 0 ? `${a?.name} to ${b?.name}` : plain ? `${a?.name} from ${b?.name}` : `${b?.name} to ${a?.name}`)
    : [kind, plain !== 'account' && a?.name].filter(Boolean).join(' · ');
  const day = t.txn_date.slice(0, 4) === today().slice(0, 4) ? formatDay(t.txn_date) : formatDate(t.txn_date);
  return html`<button type="button" class=${`item-row ${pick?.on ? 'on' : ''}`} aria-pressed=${pick ? pick.on : undefined} onClick=${pick ? pick.toggle : () => openEditor({ mode: 'edit', txn: t })}>${pick ? html`<span class="tick"><${Icon} name="check" size=${18} /></span>` : html`<${Chip} icon=${icon} tone=${tone} />`}<span class="main"><span class="title">${titleOf(t)}</span><span class="meta">${t.txn_date > today() && html`<b style="color:var(--amber-text)">Upcoming</b> · `}${day} · ${where}${t.receipt_path && ' · Receipt'}</span></span>
    <span class=${`amt ${isGain(t) ? 'up' : ''}`}>${formatMoney(other && !plain ? Math.abs(t.amount_cents) : t.amount_cents, { currency: a?.currency, plus: isGain(t) })}</span></button>`;
}
