import { html, useMemo, useState } from 'preact';
import { ACCOUNT_TYPES, CLASSIFICATIONS, TRANSFER_TYPES, TXN_TYPES } from '../core/finance.js';
import { EITHER_WAY, blankForm, composeTxn, formFromTxn, groupOf, suggestCategory } from '../core/entry.js';
import { findRule, ruleMatches } from '../core/importer.js';
import { formatMoney, parseCents } from '../core/money.js';
import { today } from '../core/dates.js';
import { balanceNote } from './txn-row.js';
import { AccountSelect, Button, CategorySelect, Check, ErrorBox, Expand, Field, Modal, Segmented, Select, useAccountOptions, useApp, useSave } from '../ui.js';

const TYPE_OPTIONS = Object.entries(TXN_TYPES);
const LAST_ACCOUNT = 'stat-trax-last-account';
export const lastAccount = (accounts) => { const id = localStorage.getItem(LAST_ACCOUNT); return accounts.some((a) => a.id === id && !a.archived_at) ? id : ''; };
export const rememberAccount = (id) => id && localStorage.setItem(LAST_ACCOUNT, id);

/** Full transaction form. mode: 'new' or 'edit'; `preset` fills a new form. */
export function TxnEditor({ mode, txn, preset, onClose }) {
  const { data, book, actions, toast, confirm } = useApp();
  const [f, setF] = useState(() => (txn ? formFromTxn(txn, data.transactions) : blankForm({ date: today(), accountId: lastAccount(data.accounts), ...preset })));
  const [touchedCategory, setTouched] = useState(!!(txn || f.categoryId)), [always, setAlways] = useState(false);
  const { busy, error, run } = useSave();
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const input = (key, props = {}) => html`<input ...${props} value=${f[key]} onInput=${(e) => set({ [key]: e.target.value })} />`;
  const money = (key, props) => input(key, { inputmode: 'decimal', placeholder: '0.00', ...props });

  const transfer = TRANSFER_TYPES.has(f.type);
  const from = book.accountById.get(f.fromId), to = book.accountById.get(f.toId), account = book.accountById.get(f.accountId);
  const cross = from && to && from.currency !== to.currency;
  const loanPay = f.type === 'debt_repayment' && to && ACCOUNT_TYPES[to.type].loan && f.fromId;
  const earns = f.type === 'interest' && !account?.is_liability && f.direction === 'in';
  const hasCategory = !transfer && f.type !== 'income' && f.type !== 'balance_adjustment' && !earns;
  const gross = parseCents(f.gross), ded = parseCents(f.deductions);
  const category = book.categoryById.get(f.categoryId);

  const probe = { merchant: f.merchant, description: '' };
  const ruleWanted = hasCategory && f.categoryId && f.merchant.trim().length > 1 && findRule(data.rules, probe)?.category_id !== f.categoryId;
  const alsoFix = useMemo(() => (ruleWanted ? data.transactions.filter((t) => t.id !== txn?.id && !t.category_id && ['expense', 'refund'].includes(t.type) && ruleMatches({ field: 'either', match: 'contains', pattern: f.merchant }, t)) : []), [ruleWanted, f.merchant, data.transactions]);
  const accountOptions = useAccountOptions();

  const setType = (type) => {
    const patch = { type };
    if (TRANSFER_TYPES.has(type) && !transfer && f.accountId && !f.fromId && !f.toId) patch[txn && txn.amount_cents > 0 ? 'toId' : 'fromId'] = f.accountId;
    if (!TRANSFER_TYPES.has(type) && transfer) patch.accountId = txn?.account_id || f.fromId || f.toId;
    set(patch);
  };
  const note = balanceNote(book, (transfer ? [f.fromId, f.toId] : [f.accountId]).map((id) => ({ account_id: id, txn_date: f.date })));
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const { rows, deleteIds } = composeTxn(f, { accountById: book.accountById, transactions: data.transactions, existing: mode === 'edit' ? txn : null });
      await actions.saveTxns(rows, deleteIds);
      rememberAccount(f.accountId || f.fromId);
      if (always && ruleWanted) {
        await actions.insert('category_rules', { field: 'either', match: 'contains', pattern: f.merchant.trim(), category_id: f.categoryId });
        if (alsoFix.length) await actions.patchTxns(alsoFix, { category_id: f.categoryId });
      }
      toast(`${mode === 'edit' ? 'Changes saved' : 'Transaction added'}${note ? `. ${note}` : ''}`);
      onClose();
    });
  };
  const remove = async () => {
    const group = groupOf(txn, data.transactions);
    if (await confirm({ title: 'Delete transaction?', danger: true, action: 'Delete', body: group.length > 1 ? 'Both sides of this transfer will be deleted. This can’t be undone.' : 'This can’t be undone.' }))
      if (await run(() => actions.deleteTxns(group.map((t) => t.id)))) { toast('Transaction deleted'); onClose(); }
  };

  const outside = { transfer: 'Not recorded', investment_contribution: 'Outside this app (for example, your employer)', debt_repayment: 'Not recorded' }[f.type];
  // What most entries need comes first. The rest waits under "More details", which says how much of it is filled in.
  const detailKeys = ['description', 'tags', 'notes', 'is_recurring', ...(hasCategory ? CLASSIFICATIONS.map(([k]) => k).filter((k) => k !== 'is_recurring') : [])], filled = detailKeys.filter((k) => f[k] != null && String(f[k]).trim() !== '').length;
  const [more, setMore] = useState(false);
  const date = html`<${Field} label="Date"><input type="date" required value=${f.date} onInput=${(e) => set({ date: e.target.value })} /><//>`;
  const amount = (label) => html`<${Field} label=${label}>${money('amount', { required: true, autofocus: mode === 'new' })}<//>`;
  return html`<${Modal} title=${mode === 'edit' ? 'Edit transaction' : 'Add transaction'} onClose=${onClose}><form onSubmit=${save}><div class="content form pair">
    <${ErrorBox}>${error}<//>
    <${Field} label="Type"><${Select} value=${f.type} options=${TYPE_OPTIONS} onChange=${setType} /><//>
    ${transfer ? html`${amount(loanPay ? 'Total payment' : cross ? `Amount sent (${from.currency})` : 'Amount')}
      <${Field} label="From" cls="full-sm"><${Select} value=${f.fromId} options=${accountOptions} placeholder=${outside} onChange=${(fromId) => set({ fromId })} /><//>
      <${Field} label="To" cls="full-sm"><${Select} value=${f.toId} options=${accountOptions} placeholder="Not recorded" onChange=${(toId) => set({ toId })} /><//>
      ${cross && html`<${Field} label=${`Amount received (${to.currency})`}>${money('received', { required: true })}<//>`}
      ${loanPay && html`<${Field} label="Interest portion" hint=${parseCents(f.amount) > 0 && parseCents(f.interest) >= 0 && f.interest ? `Principal: ${formatMoney(parseCents(f.amount) - parseCents(f.interest))}` : 'Only the interest counts as an expense.'}>${money('interest')}<//>
        ${parseCents(f.interest) > 0 && html`<${Field} label="Interest category"><${CategorySelect} value=${f.interestCategoryId} onChange=${(interestCategoryId) => set({ interestCategoryId })} /><//>`}`}`
    : html`
      ${f.type === 'income' && (f.gross || f.deductions) ? html`<${Field} label="Net deposited"><input disabled value=${gross != null && ded != null ? formatMoney(gross - ded) : ''} placeholder="Gross minus deductions" /><//>` : amount(account && account.currency !== 'CAD' ? `Amount (${account.currency})` : 'Amount')}
      ${EITHER_WAY.has(f.type) && html`<div class="field"><span>Direction</span><${Segmented} label="Direction" value=${f.direction} onChange=${(direction) => set({ direction })} options=${f.type === 'interest' ? [['out', 'Charged'], ['in', 'Earned']] : [['out', 'Decrease'], ['in', 'Increase']]} /></div>`}
      <${Field} label="Account" cls="full-sm"><${AccountSelect} required value=${f.accountId} onChange=${(accountId) => set({ accountId })} /><//>
      ${f.type === 'income' && html`<${Field} label="Income source" cls="full-sm"><${Select} value=${f.sourceId} placeholder="No source" options=${data.income_sources.filter((s) => !s.archived_at || s.id === f.sourceId).map((s) => [s.id, s.name])} onChange=${(sourceId) => set({ sourceId })} /><//>
        <${Field} label="Gross pay (optional)">${money('gross')}<//><${Field} label="Payroll deductions (optional)">${money('deductions')}<//>`}`}
    <${Field} label="Merchant or payee" cls="full-sm">${input('merchant', { maxlength: 200, onBlur: () => { if (!touchedCategory && hasCategory) set({ categoryId: suggestCategory(f.merchant, data) || '' }); } })}<//>
    ${hasCategory && html`<${Field} label="Category" cls="full-sm"><${CategorySelect} value=${f.categoryId} onChange=${(categoryId) => { setTouched(true); set({ categoryId }); }} /><//>`}
    ${date}
    ${note && html`<p class="full small" role="status" style="color:var(--amber);margin:0">${note}</p>`}
    ${ruleWanted && html`<${Check} full checked=${always} onChange=${setAlways}>Always use this category for “${f.merchant.trim()}”${alsoFix.length ? `, including ${alsoFix.length} uncategorized transaction${alsoFix.length > 1 ? 's' : ''} already recorded` : ''}<//>`}
    <div class="box full"><${Expand} open=${more} onToggle=${() => setMore(!more)}>More details${filled ? html` <span class="faint" style="font-weight:400">(${filled} filled in)</span>` : ''}<//>${more && html`<div class="form" style="padding:4px 14px 16px">
    <${Field} label="Description" full>${input('description', { maxlength: 500 })}<//>
    ${hasCategory && CLASSIFICATIONS.map(([key, yes, no]) => html`<${Field} label=${`${yes} or ${no.toLowerCase()}`}><${Select} value=${f[key] == null ? '' : String(f[key])} onChange=${(v) => set({ [key]: v === '' ? null : v === 'true' })}
      placeholder=${category ? `Category default (${category[key] ? yes : no})` : 'Not set'} options=${[['true', yes], ['false', no]]} /><//>`)}
    ${!hasCategory && html`<${Check} full checked=${f.is_recurring === true} onChange=${(v) => set({ is_recurring: v || null })}>Recurring<//>`}
    <${Field} label="Tags" full hint="Separate with commas.">${input('tags')}<//>
    <${Field} label="Notes" full><textarea value=${f.notes} onInput=${(e) => set({ notes: e.target.value })}></textarea><//></div>`}</div>
  </div><footer>${mode === 'edit' && html`<${Button} kind="danger left" onClick=${remove}>Delete<//>`}<${Button} onClick=${onClose}>Cancel<//><${Button} kind="primary" type="submit" busy=${busy}>Save<//></footer></form><//>`;
}
