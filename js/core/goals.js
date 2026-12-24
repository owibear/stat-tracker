// Goals: money set aside inside your accounts. It never leaves the account, so balances, net worth, income and
// spending are the same with or without goals. A move is positive when money is set aside and negative when released.

import { diffDays } from './dates.js';

const add = (map, key, cents) => map.set(key, (map.get(key) || 0) + cents);

/** Every goal with what is set aside for it, by account. Amounts in `parts` are in the account's currency; `base` and totals are in CAD. */
export function goalProgress(book, goals, moves, now) {
  const byGoal = new Map(goals.map((g) => [g.id, new Map()]));
  for (const m of moves) if (m.move_date <= now && byGoal.has(m.goal_id)) add(byGoal.get(m.goal_id), m.account_id, m.amount_cents);
  return goals.map((goal) => {
    const parts = [...byGoal.get(goal.id)].filter(([, cents]) => cents !== 0).map(([id, cents]) => ({ id, account: book.accountById.get(id), cents, base: book.toBase(cents, id) })).filter((p) => p.account).sort((a, b) => b.base - a.base);
    const saved = parts.reduce((s, p) => s + p.base, 0);
    return { goal, parts, saved, left: Math.max(0, goal.target_cents - saved), ratio: saved / goal.target_cents, reached: saved >= goal.target_cents, ...pace(goal, saved, now) };
  });
}

/** What it takes to reach a goal by its date: simple division over the time left, not a forecast. */
function pace(goal, saved, now) {
  const left = goal.target_cents - saved;
  if (!goal.target_date || left <= 0) return { months: null, perMonth: null, overdue: false };
  if (goal.target_date <= now) return { months: 0, perMonth: null, overdue: true };
  const months = Math.max(1, Math.round(diffDays(now, goal.target_date) / 30.4375));
  return { months, perMonth: Math.ceil(left / months), overdue: false };
}

/** Per account, in its own currency: the balance, what unfinished goals hold, and what is left. Only accounts that hold something. */
export function setAside(book, goals, moves, now) {
  const live = new Map(goals.filter((g) => !g.archived_at).map((g) => [g.id, g])), held = new Map();
  for (const m of moves) if (m.move_date <= now && live.has(m.goal_id)) { if (!held.has(m.account_id)) held.set(m.account_id, new Map()); add(held.get(m.account_id), m.goal_id, m.amount_cents); }
  const out = new Map();
  for (const [id, byGoal] of held) {
    const list = [...byGoal].filter(([, c]) => c !== 0).map(([g, cents]) => ({ goal: live.get(g), cents })).sort((a, b) => b.cents - a.cents), cents = list.reduce((s, x) => s + x.cents, 0);
    if (!list.length || !book.accountById.has(id)) continue;
    const balance = book.balance(id, now) ?? 0;
    out.set(id, { account: book.accountById.get(id), goals: list, cents, balance, left: balance - cents });
  }
  return out;
}
/** What an account has that no goal holds. */
export const freeIn = (book, held, id, now) => held.get(id)?.left ?? book.balance(id, now) ?? 0;

/** Money can be set aside in anything you own that holds money. */
export const canHold = (a) => !a.is_liability && a.accessibility !== 'non_liquid';

/** Checks one move before it is saved. `free` and `inGoal` are in the account's currency. Returns the signed amount. */
export function checkMove({ out, cents, free, inGoal, account, format }) {
  if (!account) throw new Error('Choose an account.');
  if (!(cents > 0)) throw new Error('Enter an amount greater than zero, such as 200.');
  if (out && cents > inGoal) throw new Error(inGoal > 0 ? `This goal only holds ${format(inGoal)} in ${account.name}.` : `This goal has no money in ${account.name}.`);
  if (!out && cents > free) throw new Error(free > 0 ? `${account.name} has ${format(free)} that isn’t already set aside. Enter that or less.` : `${account.name} has nothing left to set aside.`);
  return out ? -cents : cents;
}

/**
 * Colour follows the account, so the same one looks the same in every goal. Green is left out because it is too close to
 * teal, and blue comes striped at first because plain blue and purple look the same with some kinds of colour blindness.
 */
const LOOKS = [['teal'], ['purple'], ['amber'], ['blue', 1], ['slate'], ['teal', 1], ['amber', 1], ['slate', 1], ['blue'], ['purple', 1]];
export function accountLooks(accounts) {
  const list = accounts.filter(canHold).sort((a, b) => a.sort_order - b.sort_order || (a.id < b.id ? -1 : 1));
  return new Map(list.map((a, i) => [a.id, { tone: LOOKS[i % LOOKS.length][0], striped: !!LOOKS[i % LOOKS.length][1] }]));
}
