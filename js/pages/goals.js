// Goals: how far along each one is, and which accounts hold the money set aside for it.

import { html, useMemo, useState } from 'preact';
import { accountLooks, canHold, checkMove, freeIn, goalProgress, setAside } from '../core/goals.js';
import { formatDate, formatDay, isDate, today } from '../core/dates.js';
import { centsToInput, formatMoney, formatPercent, parseCents } from '../core/money.js';
import { Button, Empty, ErrorBox, Expand, Field, Head, IconButton, Modal, Panel, Section, Segmented, Select, Stat, useApp, useSave } from '../ui.js';

/** Everything the page and the sheets need, worked out once. */
export function useGoals() {
  const { data, book, day } = useApp();
  return useMemo(() => ({ list: goalProgress(book, [...data.goals].sort((a, b) => a.sort_order - b.sort_order || (a.created_at < b.created_at ? -1 : 1)), data.moves, day), held: setAside(book, data.goals, data.moves, day), looks: accountLooks(data.accounts) }), [data, book, day]);
}

/** One segment for each account, in that account's colour. Past the target, the bar shows shares of what was saved. */
function GoalBar({ x, looks }) {
  const whole = Math.max(x.goal.target_cents, x.saved), at = Math.max(0, Math.min(100, Math.round(x.ratio * 100)));
  return html`<div class="goal-bar" role="img" aria-label=${`${at}% of the way`}>${x.parts.filter((p) => p.base > 0).map((p) => { const l = looks.get(p.id) || { tone: 'slate' }; return html`<i key=${p.id} class=${`t-${l.tone} ${l.striped ? 'striped' : ''}`} style=${`width:${(p.base / whole) * 100}%`} title=${`${p.account.name}: ${formatMoney(p.cents, { currency: p.account.currency })}`}></i>`; })}</div>`;
}
const Dot = ({ look }) => html`<i class=${`dot t-${look?.tone || 'slate'} ${look?.striped ? 'striped' : ''}`}></i>`;
const Sources = ({ x, looks }) => html`<ul class="sources">${x.parts.map((p) => html`<li key=${p.id}><${Dot} look=${looks.get(p.id)} /><span>${p.account.name}</span><b>${formatMoney(p.cents, { currency: p.account.currency })}</b></li>`)}</ul>`;
const status = (x) => (x.goal.archived_at ? 'Finished' : x.reached ? 'Reached' : x.overdue ? `${formatMoney(x.left)} to go. The date was ${formatDate(x.goal.target_date)}.` : x.perMonth ? `${formatMoney(x.left)} to go, about ${formatMoney(x.perMonth, { whole: true })} a month until ${formatDate(x.goal.target_date)}` : `${formatMoney(x.left)} to go`);

function GoalForm({ goal, onClose }) {
  const { data, actions, toast } = useApp();
  const { busy, error, run } = useSave();
  const [f, setF] = useState(() => (goal ? { name: goal.name, target: centsToInput(goal.target_cents), date: goal.target_date || '', notes: goal.notes } : { name: '', target: '', date: '', notes: '' }));
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const cents = parseCents(f.target);
      if (!(cents > 0)) throw new Error('Enter a target greater than zero, such as 5000.');
      if (f.date && !isDate(f.date)) throw new Error('Enter a valid date, or leave it empty.');
      const row = { name: f.name.trim(), target_cents: cents, target_date: f.date || null, notes: f.notes.trim() };
      if (goal) await actions.update('goals', goal.id, row); else await actions.insert('goals', { ...row, sort_order: data.goals.length });
      toast(goal ? 'Goal saved' : 'Goal added'); onClose();
    });
  };
  return html`<${Modal} title=${goal ? 'Edit goal' : 'Add goal'} size="slim" onClose=${onClose}><form onSubmit=${save}><div class="content stack"><${ErrorBox}>${error}<//>
    <${Field} label="Name"><input required maxlength="120" autofocus=${!goal} value=${f.name} onInput=${(e) => set({ name: e.target.value })} /><//>
    <${Field} label="Target"><input required inputmode="decimal" placeholder="0.00" value=${f.target} onInput=${(e) => set({ target: e.target.value })} /><//>
    <${Field} label="Reach it by (optional)"><input type="date" value=${f.date} onInput=${(e) => set({ date: e.target.value })} /><//>
    <${Field} label="Notes (optional)"><input value=${f.notes} onInput=${(e) => set({ notes: e.target.value })} /><//>
  </div><footer><${Button} onClick=${onClose}>Cancel<//><${Button} kind="primary" type="submit" busy=${busy}>Save<//></footer></form><//>`;
}

/** Sets money aside for a goal from an account you choose, or releases it. */
function MoveForm({ x, out: startOut, onClose }) {
  const { data, book, day, actions, toast } = useApp();
  const { held } = useGoals(), { busy, error, run } = useSave();
  const inGoal = (id) => x.parts.find((p) => p.id === id)?.cents || 0;
  const accounts = data.accounts.filter((a) => canHold(a) && (!a.archived_at || inGoal(a.id))).sort((a, b) => a.sort_order - b.sort_order);
  const [out, setOut] = useState(!!startOut), [f, setF] = useState({ accountId: startOut && x.parts.length === 1 ? x.parts[0].id : '', amount: '', date: today(), notes: '' });
  const set = (p) => setF((y) => ({ ...y, ...p })), account = book.accountById.get(f.accountId), money = (c) => formatMoney(c, { currency: account?.currency });
  const free = account ? freeIn(book, held, account.id, day) : 0, most = account ? (out ? inGoal(account.id) : Math.max(0, free)) : 0;
  const options = accounts.filter((a) => !out || inGoal(a.id)).map((a) => [a.id, `${a.name} (${formatMoney(out ? inGoal(a.id) : freeIn(book, held, a.id, day), { currency: a.currency })})`]);
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const cents = checkMove({ out, cents: parseCents(f.amount), free, inGoal: most, account, format: money });
      if (!isDate(f.date) || f.date > today()) throw new Error('Choose a date up to today.');
      await actions.insert('goal_moves', { goal_id: x.goal.id, account_id: account.id, amount_cents: cents, move_date: f.date, notes: f.notes.trim() });
      toast(out ? `${money(-cents)} released from ${x.goal.name}` : `${money(cents)} set aside for ${x.goal.name}`); onClose();
    });
  };
  return html`<${Modal} title=${x.goal.name} size="slim" onClose=${onClose}><form onSubmit=${save}><div class="content stack"><${ErrorBox}>${error}<//>
    ${x.parts.length > 0 && html`<div><${Segmented} label="Direction" value=${out ? 'out' : 'in'} onChange=${(v) => { setOut(v === 'out'); set({ accountId: '' }); }} options=${[['in', 'Add money'], ['out', 'Take money out']]} /></div>`}
    <${Field} label=${out ? 'Release from' : 'Set aside from'} hint=${account ? null : out ? 'The amount this goal holds in each account is shown.' : 'The amount not already set aside is shown.'}><${Select} required value=${f.accountId} placeholder="Choose…" options=${options} onChange=${(accountId) => set({ accountId })} /><//>
    <${Field} label="Amount"><input required inputmode="decimal" placeholder="0.00" value=${f.amount} onInput=${(e) => set({ amount: e.target.value })} /><//>
    ${most > 0 && html`<div class="row wrap"><button type="button" class="link" onClick=${() => set({ amount: centsToInput(most) })}>Use all ${money(most)}</button>${!out && x.left > 0 && x.left < most && account.currency === 'CAD' && html`<button type="button" class="link" onClick=${() => set({ amount: centsToInput(x.left) })}>Just enough: ${money(x.left)}</button>`}</div>`}
    <${Field} label="Date"><input type="date" required max=${today()} value=${f.date} onInput=${(e) => set({ date: e.target.value })} /><//>
    <${Field} label="Notes (optional)"><input value=${f.notes} onInput=${(e) => set({ notes: e.target.value })} /><//>
    <p class="small faint">The money stays in the account. Balances and net worth don’t change.</p>
  </div><footer><${Button} onClick=${onClose}>Cancel<//><${Button} kind="primary" type="submit" busy=${busy}>${out ? 'Release' : 'Set aside'}<//></footer></form><//>`;
}

function GoalSheet({ x, looks, onEdit, onMove, onClose }) {
  const { data, book, actions, attempt, confirm } = useApp();
  const [all, setAll] = useState(false), g = x.goal;
  const moves = data.moves.filter((m) => m.goal_id === g.id).sort((a, b) => (a.move_date < b.move_date ? 1 : a.move_date > b.move_date ? -1 : (a.created_at || '9') < (b.created_at || '9') ? 1 : -1));
  const finish = async () => {
    if (!g.archived_at && x.saved > 0 && !(await confirm({ title: `Finish ${g.name}?`, action: 'Finish', body: `The ${formatMoney(x.saved)} set aside for it becomes available in your accounts again. Its history is kept.` }))) return;
    if (await attempt(() => actions.update('goals', g.id, { archived_at: g.archived_at ? null : new Date().toISOString() }), g.archived_at ? 'Goal reopened' : 'Goal finished')) onClose();
  };
  const remove = async () => { if (await confirm({ title: `Delete ${g.name}?`, danger: true, action: 'Delete', body: `The goal and its history will be deleted. ${x.saved > 0 && !g.archived_at ? 'The money it holds becomes available in your accounts again. ' : ''}No transactions are affected.` })) if (await attempt(() => actions.remove('goals', g.id), 'Goal deleted')) onClose(); };
  const undo = async (m) => { if (await confirm({ title: 'Delete this entry?', danger: true, action: 'Delete', body: `${formatMoney(Math.abs(m.amount_cents), { currency: book.accountById.get(m.account_id)?.currency })} ${m.amount_cents > 0 ? 'will no longer be set aside for' : 'will be set aside again for'} this goal.` })) attempt(() => actions.remove('goal_moves', m.id), 'Entry deleted'); };
  return html`<${Modal} title=${g.name} onClose=${onClose}><div class="content stack">
    <div><div class="muted small">${g.archived_at ? 'Finished. It no longer holds any money.' : 'Set aside'}</div><div class="big">${formatMoney(x.saved)}</div><div class="muted">of ${formatMoney(g.target_cents)} (${formatPercent(x.ratio)})</div></div>
    <${GoalBar} x=${x} looks=${looks} />
    ${!g.archived_at && html`<p class=${x.overdue ? '' : 'muted'} style=${x.overdue ? 'color:var(--amber-text)' : ''}>${status(x)}</p>`}
    ${x.parts.length > 0 && html`<div><h3>Where the money is</h3><${Sources} x=${x} looks=${looks} /></div>`}
    <div><h3>History</h3>${moves.length ? html`<div class="box"><table><tbody>${moves.slice(0, all ? 500 : 6).map((m) => { const a = book.accountById.get(m.account_id); return html`<tr key=${m.id}><td>${formatDate(m.move_date)}<div class="small faint">${[a?.name, m.notes].filter(Boolean).join(' · ')}</div></td><td class="num">${formatMoney(m.amount_cents, { currency: a?.currency, plus: true })}</td><td><div class="actions"><${IconButton} icon="trash" label="Delete entry" onClick=${() => undo(m)} /></div></td></tr>`; })}</tbody></table>${moves.length > 6 && !all && html`<${Expand} open=${false} onToggle=${() => setAll(true)}>Show all ${moves.length}<//>`}</div>` : html`<p class="muted small">Nothing set aside yet.</p>`}</div>
    ${g.notes && html`<div><h3>Notes</h3><p class="muted">${g.notes}</p></div>`}
    <div class="row wrap"><${Button} icon="edit" onClick=${onEdit}>Edit<//><${Button} icon=${g.archived_at ? 'restore' : 'check'} onClick=${finish}>${g.archived_at ? 'Reopen' : 'Finish'}<//><${Button} kind="danger" onClick=${remove}>Delete<//></div>
  </div>${!g.archived_at && html`<footer>${x.parts.length > 0 && html`<${Button} onClick=${() => onMove(true)}>Take money out<//>`}<${Button} kind="primary" icon="plus" onClick=${() => onMove(false)}>Add money<//></footer>`}<//>`;
}

/** Every account that holds money for goals: how much is spoken for and how much is left. */
function HeldSheet({ held, looks, onClose }) {
  return html`<${Modal} title="Money set aside" onClose=${onClose}><div class="content stack"><p class="muted">Set-aside money stays in its account. It still counts in the balance and in net worth, so nothing is counted twice.</p>
    ${[...held.values()].map((h) => { const money = (c) => formatMoney(c, { currency: h.account.currency }); return html`<div key=${h.account.id}><h3><${Dot} look=${looks.get(h.account.id)} />${h.account.name}</h3><dl class="kv"><dt>Balance</dt><dd>${money(h.balance)}</dd>${h.goals.map((g) => html`<dt class="in">${g.goal.name}</dt><dd class="in">${money(-g.cents)}</dd>`)}<dt class="sum">Left</dt><dd class="sum">${money(h.left)}</dd></dl></div>`; })}
    ${!held.size && html`<${Empty}>No money is set aside yet.<//>`}</div><//>`;
}

export function Goals() {
  const { data, book, day } = useApp();
  const { list, held, looks } = useGoals();
  const [open, setOpen] = useState(null), [form, setForm] = useState(null), [move, setMove] = useState(null), [sheet, setSheet] = useState(false), [old, setOld] = useState(false);
  const live = list.filter((x) => !x.goal.archived_at), done = list.filter((x) => x.goal.archived_at), current = list.find((x) => x.goal.id === open), moving = move && list.find((x) => x.goal.id === move.id);
  const total = live.reduce((s, x) => s + x.saved, 0), left = live.reduce((s, x) => s + x.left, 0), over = [...held.values()].filter((h) => h.left < 0);
  const cash = data.accounts.filter((a) => a.accessibility === 'cash').reduce((s, a) => s + book.toBase(freeIn(book, held, a.id, day), a.id), 0);
  const card = (x) => html`<section class="panel goal" key=${x.goal.id} aria-label=${x.goal.name}><button type="button" class="open" onClick=${() => setOpen(x.goal.id)}><span class="name">${x.goal.name}</span><span class="pct">${formatPercent(Math.max(0, x.ratio))}</span>
      <span class="sums"><b>${formatMoney(x.saved)}</b> <span class="muted">of ${formatMoney(x.goal.target_cents)}</span></span></button>
    <${GoalBar} x=${x} looks=${looks} />${x.parts.length > 0 && html`<${Sources} x=${x} looks=${looks} />`}
    <div class="foot"><p class="small" style=${`color:var(--${x.reached ? 'green-text' : x.overdue ? 'amber-text' : 'ink-3'})`}>${status(x)}</p>${!x.goal.archived_at && html`<${Button} icon="plus" onClick=${() => setMove({ id: x.goal.id })}>Add money<//>`}</div></section>`;
  if (!data.accounts.length) return html`<${Head} title="Goals" /><${Panel}><${Empty} action=${html`<a class="btn primary" href="#/accounts">Add an account</a>`}>Goals set aside money in your accounts, so add an account first.<//><//>`;
  return html`<${Head} title="Goals"><${Button} kind="primary" icon="plus" onClick=${() => setForm({})}>Add goal<//><//>
    ${!list.length ? html`<${Panel}><${Empty} action=${html`<${Button} kind="primary" onClick=${() => setForm({})}>Add goal<//>`}>Name what you’re saving for and how much it takes, then set money aside for it from any account.<//><//>` : html`
    ${over.map((h) => html`<div class="banner warn" key=${h.account.id} style="margin-top:14px"><span class="grow">${h.account.name} holds ${formatMoney(h.balance, { currency: h.account.currency })}, but ${formatMoney(h.cents, { currency: h.account.currency })} of it is set aside. Take ${formatMoney(-h.left, { currency: h.account.currency })} out of a goal to match.</span></div>`)}
    <${Section} title="Summary" kind="now" when="Today"><div class="stats three">
      <${Stat} label="Set aside" icon="goals" tone="blue" value=${formatMoney(total)} sub=${`For ${live.length} goal${live.length === 1 ? '' : 's'}`} onClick=${() => setSheet(true)} />
      <${Stat} label="Still to go" icon="right" tone="slate" value=${formatMoney(left)} sub="Across all goals" onClick=${() => setSheet(true)} />
      <${Stat} label="Cash not set aside" icon="wallet" tone="teal" value=${formatMoney(cash)} sub="In chequing and savings" onClick=${() => setSheet(true)} /></div><//>
    <${Section} title="Your goals">${live.length ? html`<div class="goals">${live.map(card)}</div>` : html`<${Panel}><${Empty}>Every goal is finished.<//><//>`}<//>
    ${done.length > 0 && html`<div class="box" style="margin-bottom:30px"><${Expand} open=${old} onToggle=${() => setOld(!old)}>Finished goals (${done.length})<//>${old && html`<div class="list">${done.map((x) => html`<button type="button" class="item-row plain" key=${x.goal.id} onClick=${() => setOpen(x.goal.id)}><span class="main"><span class="title">${x.goal.name}</span><span class="meta">Finished ${formatDay(x.goal.archived_at.slice(0, 10))}</span></span><span class="amt">${formatMoney(x.saved)}</span></button>`)}</div>`}</div>`}`}
    ${sheet && html`<${HeldSheet} held=${held} looks=${looks} onClose=${() => setSheet(false)} />`}
    ${current && html`<${GoalSheet} key=${open} x=${current} looks=${looks} onEdit=${() => setForm({ goal: current.goal })} onMove=${(out) => setMove({ id: open, out })} onClose=${() => setOpen(null)} />`}
    ${form && html`<${GoalForm} goal=${form.goal} onClose=${() => setForm(null)} />`}
    ${moving && html`<${MoveForm} x=${moving} out=${move.out} onClose=${() => setMove(null)} />`}`;
}
