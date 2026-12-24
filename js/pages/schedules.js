// Bills, pay and transfers that record themselves: the form, and the row that lists one.

import { html, useMemo, useState } from 'preact';
import { TRANSFER_TYPES } from '../core/finance.js';
import { FREQUENCIES, RECURRING_TYPES, composeRecurring, dueBetween, hidesInterest, nextDue, perMonth } from '../core/schedule.js';
import { suggestCategory } from '../core/entry.js';
import { addDays, formatDate, formatDay, isDate, today } from '../core/dates.js';
import { centsToInput, formatMoney, parseCents } from '../core/money.js';
import { AccountSelect, Button, CategorySelect, Check, Chip, ErrorBox, Field, Modal, Select, useApp, useSave } from '../ui.js';

export const FREQUENCY_OPTIONS = Object.entries(FREQUENCIES).map(([k, [label]]) => [k, label]);
const LOOK = { expense: ['repeat', 'coral'], income: ['repeat', 'green'], transfer: ['transactions', 'slate'], investment_contribution: ['networth', 'purple'], debt_repayment: ['card', 'slate'] };

/** "3 entries now, Oct 1 to Dec 1", or an empty string when nothing is due yet. */
export function dueNote(dates) {
  if (!dates.length) return '';
  return dates.length === 1 ? `the one due ${formatDate(dates[0])}` : `${dates.length} entries already due, ${formatDate(dates[0])} to ${formatDate(dates[dates.length - 1])}`;
}

/** `item` edits a schedule; `preset` fills a new one. */
export function RecurringForm({ item, preset, onClose }) {
  const { data, book, day, actions, toast, confirm } = useApp();
  const { busy, error, run } = useSave();
  const [f, setF] = useState(() => (item ? { type: item.type, name: item.name, amount: centsToInput(item.amount_cents), accountId: item.account_id, toId: item.to_account_id || '', categoryId: item.category_id || '', sourceId: item.income_source_id || '', frequency: item.frequency, start: item.start_date, end: item.end_date || '', notes: item.notes, paused: item.paused }
    : { type: 'expense', name: '', amount: '', accountId: '', toId: '', categoryId: '', sourceId: '', frequency: 'monthly', start: today(), end: '', notes: '', paused: false, ...preset }));
  const [touched, setTouched] = useState(!!(item || preset?.categoryId));
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const moves = TRANSFER_TYPES.has(f.type), to = book.accountById.get(f.toId), account = book.accountById.get(f.accountId);
  const draft = isDate(f.start) && (!f.end || isDate(f.end)) ? { frequency: f.frequency, start_date: f.start, end_date: f.end || null, recorded_through: item?.recorded_through ?? null, paused: false } : null;
  const due = useMemo(() => (draft && !f.paused && !item?.paused ? dueBetween(draft, draft.recorded_through, day) : []), [f.start, f.end, f.frequency, f.paused, day]), next = draft && !f.paused ? nextDue(draft, day) : null;
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const row = { ...composeRecurring(f, parseCents(f.amount), book.accountById), paused: f.paused };
      if (item) {
        // Starting again after a pause skips what would have come due in the meantime.
        if (item.paused && !f.paused) { const y = addDays(day, -1); row.recorded_through = !item.recorded_through || item.recorded_through < y ? y : item.recorded_through; }
        await actions.update('recurring_items', item.id, row);
      } else await actions.insert('recurring_items', row);
      toast(item ? 'Schedule saved' : 'Repeating entry added'); onClose();
    });
  };
  const remove = async () => {
    if (await confirm({ title: `Stop recording ${item.name}?`, danger: true, action: 'Delete schedule', body: 'Nothing more will be recorded. Entries already in your transactions stay.' }))
      if (await run(() => actions.remove('recurring_items', item.id))) { toast('Schedule deleted'); onClose(); }
  };
  return html`<${Modal} title=${item ? 'Edit repeating entry' : 'Add repeating entry'} onClose=${onClose}><form onSubmit=${save}><div class="content form pair"><${ErrorBox}>${error}<//>
    <${Field} label="Type"><${Select} value=${f.type} options=${Object.entries(RECURRING_TYPES)} onChange=${(type) => set({ type })} /><//>
    <${Field} label=${account && account.currency !== 'CAD' ? `Amount (${account.currency})` : 'Amount'}><input inputmode="decimal" placeholder="0.00" required autofocus=${!item} value=${f.amount} onInput=${(e) => set({ amount: e.target.value })} /><//>
    <${Field} label="Name" cls="full-sm"><input required maxlength="200" value=${f.name} onInput=${(e) => set({ name: e.target.value })} onBlur=${() => { if (!touched && f.type === 'expense' && f.name.trim()) set({ categoryId: suggestCategory(f.name, data) || '' }); }} /><//>
    <${Field} label=${moves ? 'From' : f.type === 'income' ? 'Paid into' : 'Paid from'} cls="full-sm"><${AccountSelect} required value=${f.accountId} onChange=${(accountId) => set({ accountId })} /><//>
    ${moves && html`<${Field} label="To" cls="full-sm"><${AccountSelect} required value=${f.toId} onChange=${(toId) => set({ toId })} /><//>`}
    ${f.type === 'expense' && html`<${Field} label="Category" cls="full-sm"><${CategorySelect} value=${f.categoryId} onChange=${(categoryId) => { setTouched(true); set({ categoryId }); }} /><//>`}
    ${f.type === 'income' && html`<${Field} label="Income source" cls="full-sm"><${Select} value=${f.sourceId} placeholder="No source" options=${data.income_sources.filter((s) => !s.archived_at || s.id === f.sourceId).map((s) => [s.id, s.name])} onChange=${(sourceId) => set({ sourceId })} /><//>`}
    <${Field} label="Repeats" cls="full-sm"><${Select} value=${f.frequency} options=${FREQUENCY_OPTIONS} onChange=${(frequency) => set({ frequency })} /><//>
    <${Field} label="First date"><input type="date" required value=${f.start} onInput=${(e) => set({ start: e.target.value })} /><//>
    <${Field} label="Last date (optional)"><input type="date" value=${f.end} onInput=${(e) => set({ end: e.target.value })} /><//>
    <${Field} label="Notes (optional)" full><input value=${f.notes} onInput=${(e) => set({ notes: e.target.value })} /><//>
    ${item && html`<${Check} full checked=${f.paused} onChange=${(paused) => set({ paused })}>Paused<//>`}
    ${due.length > 0 && html`<p class="full small" role="status" style="color:var(--amber-text);margin:0">Saving also records ${dueNote(due)}.</p>`}
    ${!f.paused && html`<p class="full small faint" style="margin:0">${next ? `Next on ${formatDate(next)}. ` : draft && f.end ? 'No dates are left. ' : ''}Each one is recorded on its date, the next time the app is open.${hidesInterest(f.type, to) ? ' The full payment counts toward the balance owed; edit the recorded payment to split out interest.' : ''}</p>`}
  </div><footer>${item && html`<${Button} kind="danger left" onClick=${remove}>Delete<//>`}<${Button} onClick=${onClose}>Cancel<//><${Button} kind="primary" type="submit" busy=${busy}>Save<//></footer></form><//>`;
}

export function ScheduleRow({ item }) {
  const { book, day, openRecurring } = useApp();
  const next = nextDue(item, day), [icon, tone] = LOOK[item.type], from = book.accountById.get(item.account_id), to = book.accountById.get(item.to_account_id);
  const when = item.paused ? 'paused' : next ? `next ${next.slice(0, 4) === day.slice(0, 4) ? formatDay(next) : formatDate(next)}` : `ended ${formatDate(item.end_date)}`;
  return html`<button type="button" class=${`item-row ${item.paused || !next ? 'off' : ''}`} onClick=${() => openRecurring({ item })}><${Chip} icon=${icon} tone=${tone} /><span class="main"><span class="title">${item.name}</span><span class="meta">${FREQUENCIES[item.frequency][0]} · ${when} · ${to ? `${from?.name} to ${to.name}` : from?.name}</span></span>
    <span class="amt">${formatMoney(item.amount_cents, { currency: from?.currency })}${item.frequency !== 'monthly' && html`<small>${formatMoney(perMonth(item), { currency: from?.currency })} a month</small>`}</span></button>`;
}
/** Soonest first, with paused and ended ones last. */
export const sortSchedules = (list, day) => list.map((i) => [nextDue(i, day) || '9999', i]).sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x.name.localeCompare(y.name))).map(([, i]) => i);
