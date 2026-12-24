// The single source of truth for every financial definition in the app. Pages must not do their own sums.
//
// Signs: an amount is its effect on the account. Money in is positive, money out is negative.
// A liability's balance is negative, so net worth is simply the sum of all balances.

import { addDays, addMonths, diffDays, endOfMonth, minDate, monthKey, monthsBetween, startOfMonth, today } from './dates.js';
import { convertCents } from './money.js';

export const ACCOUNT_TYPES = {
  chequing: { label: 'Chequing account', liability: false, access: 'cash' },
  savings: { label: 'Savings account', liability: false, access: 'cash' },
  credit_card: { label: 'Credit card', liability: true, access: 'liability' },
  tfsa: { label: 'TFSA', liability: false, access: 'investment', rule: 'Withdrawals are tax-free at any time. The contribution room comes back on January 1 of the next year.' },
  fhsa: { label: 'FHSA', liability: false, access: 'investment', conditional: true, rule: 'Tax-free only when withdrawn for a qualifying first home. Any other withdrawal is taxed as income, and the contribution room is not returned.' },
  rrsp: { label: 'RRSP', liability: false, access: 'restricted', rule: 'Withdrawals are taxed as income, apart from the Home Buyers’ Plan and the Lifelong Learning Plan.' },
  dcpp: { label: 'Defined contribution pension', liability: false, access: 'restricted', rule: 'Generally locked in until retirement, with few exceptions.' },
  investment: { label: 'General investment account', liability: false, access: 'investment' },
  vehicle_loan: { label: 'Vehicle loan', liability: true, access: 'liability', loan: true },
  mortgage: { label: 'Mortgage', liability: true, access: 'liability', loan: true },
  other_asset: { label: 'Other asset', liability: false, access: 'non_liquid' },
  other_liability: { label: 'Other liability', liability: true, access: 'liability', loan: true },
};
export const ACCESSIBILITY = {
  cash: 'Readily accessible cash',
  investment: 'Accessible investments',
  non_liquid: 'Non-liquid assets',
  restricted: 'Restricted retirement',
  liability: 'Outstanding liabilities',
};
export const TXN_TYPES = {
  expense: 'Expense', income: 'Income', refund: 'Refund', transfer: 'Transfer',
  investment_contribution: 'Investment contribution', debt_repayment: 'Debt repayment',
  interest: 'Interest', balance_adjustment: 'Balance adjustment',
};
/** Types that move money between your own accounts. Never income, never an expense. */
export const TRANSFER_TYPES = new Set(['transfer', 'investment_contribution', 'debt_repayment']);
export const INCOME_KINDS = {
  employment: 'Employment', overtime: 'Overtime', bonus: 'Bonus', business: 'Business income',
  side: 'Side income', investment: 'Investment income', other: 'Other income',
};
export const SCHEDULES = { weekly: 'Weekly', biweekly: 'Every two weeks', monthly: 'Monthly', custom: 'Custom interval', irregular: 'Irregular' };
export const CLASSIFICATIONS = [
  ['is_fixed', 'Fixed', 'Variable'], ['is_essential', 'Essential', 'Discretionary'],
  ['is_recurring', 'Recurring', 'Irregular'], ['is_planned', 'Planned', 'Unplanned'],
];

/* ---------- What one transaction means ---------- */

/** Income in cents contributed by a transaction, in the account's currency. */
export function incomeOf(t, account) {
  if (t.type === 'income') return t.amount_cents;
  if (t.type === 'interest' && !account?.is_liability && t.amount_cents > 0) return t.amount_cents;
  return 0;
}
/** Spending in cents. Refunds are negative spending, so they reduce the category they belong to. */
export function expenseOf(t, account) {
  if (t.type === 'expense' || t.type === 'refund') return -t.amount_cents;
  if (t.type === 'interest' && (account?.is_liability || t.amount_cents < 0)) return -t.amount_cents;
  return 0;
}
/** A transaction's own classification, falling back to its category's setting. */
export function classify(t, field, category) {
  return t[field] ?? category?.[field] ?? null;
}

/* ---------- Balances ---------- */

/**
 * Walks one account through time.
 *
 * The opening balance is the balance at the start of opening_date. Transactions from that day on are added.
 * A snapshot (reconciliation or valuation) is the true balance at the end of its day: the balance is set to it,
 * and whatever the transactions had not explained is recorded as a gap. Transactions dated on or before a
 * snapshot are therefore already inside it and can never be counted twice.
 *
 * @returns {{at: (date: string) => number|null, gaps: {date: string, amount: number, kind: string}[]}}
 *   `at` returns null before the account was opened.
 */
export function buildLedger(account, txns, snapshots) {
  const days = new Map();
  const day = (d) => days.get(d) || days.set(d, { sum: 0, snap: null }).get(d);
  for (const t of txns) if (t.txn_date >= account.opening_date) day(t.txn_date).sum += t.amount_cents;
  for (const s of snapshots) if (s.as_of >= account.opening_date) day(s.as_of).snap = s;
  const dates = [...days.keys()].sort();
  const balances = [];
  const gaps = [];
  let bal = account.opening_balance_cents;
  for (const d of dates) {
    const { sum, snap } = days.get(d);
    bal += sum;
    if (snap) {
      if (snap.balance_cents !== bal) gaps.push({ date: d, amount: snap.balance_cents - bal, kind: snap.kind, account_id: account.id });
      bal = snap.balance_cents;
    }
    balances.push(bal);
  }
  return {
    gaps,
    at(date) {
      if (date < account.opening_date) return null;
      let lo = 0, hi = dates.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (dates[mid] <= date) lo = mid + 1; else hi = mid; }
      return lo ? balances[lo - 1] : account.opening_balance_cents;
    },
  };
}

/* ---------- The book: all data, indexed once ---------- */

/**
 * @param {{accounts: any[], transactions: any[], snapshots: any[], categories: any[], rates?: Record<string, number>}} data
 *   rates maps a currency to millionths of a Canadian dollar, for example { USD: 1372500 }.
 */
export function createBook({ accounts, transactions, snapshots, categories, rates = {} }) {
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const byAccount = new Map(accounts.map((a) => [a.id, { txns: [], snaps: [] }]));
  for (const t of transactions) byAccount.get(t.account_id)?.txns.push(t);
  for (const s of snapshots) byAccount.get(s.account_id)?.snaps.push(s);
  const ledgers = new Map(accounts.map((a) => [a.id, buildLedger(a, byAccount.get(a.id).txns, byAccount.get(a.id).snaps)]));

  const missingRates = [...new Set(accounts.map((a) => a.currency))].filter((c) => c !== 'CAD' && !rates[c]);
  /** Account currency to CAD. Returns 0 when no rate is set; missingRates tells the page to say so. */
  const toBase = (cents, accountId) => {
    const c = accountById.get(accountId)?.currency || 'CAD';
    return c === 'CAD' ? cents : rates[c] ? convertCents(cents, rates[c]) : 0;
  };

  const firstOf = (list, key) => list.reduce((m, x) => (!m || x[key] < m ? x[key] : m), null);
  const firstTxn = firstOf(transactions, 'txn_date');
  const firstAccount = firstOf(accounts, 'opening_date');
  return {
    accounts, transactions, snapshots, categories, accountById, categoryById, ledgers, missingRates, toBase,
    firstTxn, firstAccount, firstDate: [firstTxn, firstAccount].filter(Boolean).sort()[0] || null,
    balance: (id, date) => ledgers.get(id)?.at(date) ?? null,
  };
}

/** Every position measure on one date, in CAD. */
export function positionAt(book, date) {
  const p = { assets: 0, liabilities: 0, netWorth: 0, cash: 0, investments: 0, nonLiquid: 0, restricted: 0, accessible: 0, liquid: 0, debt: 0, tracked: 0 };
  let liquidDebt = 0;
  for (const a of book.accounts) {
    const raw = book.balance(a.id, date);
    if (raw == null) continue;
    p.tracked++;
    const b = book.toBase(raw, a.id);
    if (a.is_liability) {
      p.liabilities -= b;
      if (a.counts_against_liquid) liquidDebt += b;
    } else {
      p.assets += b;
      if (a.accessibility === 'cash') p.cash += b;
      else if (a.accessibility === 'investment') p.investments += b;
      else if (a.accessibility === 'restricted') p.restricted += b;
      else p.nonLiquid += b;
    }
  }
  p.netWorth = p.assets - p.liabilities;
  p.debt = p.liabilities;
  p.accessible = p.cash + p.investments;
  p.liquid = p.accessible + liquidDebt;
  return p;
}

/* ---------- Flows over a period ---------- */

export const inRange = (t, from, to) => t.txn_date >= from && t.txn_date <= to;

/** Income, spending and where the money went between two dates inclusive, in CAD. */
export function flows(book, from, to) {
  const f = { income: 0, expenses: 0, refunds: 0, interestPaid: 0, debtPayments: 0, cardPayments: 0, loanPrincipal: 0, contributions: 0, count: 0 };
  for (const t of book.transactions) {
    if (!inRange(t, from, to)) continue;
    const a = book.accountById.get(t.account_id);
    if (!a) continue;
    f.count++;
    const amt = book.toBase(t.amount_cents, a.id);
    f.income += incomeOf(t, a) ? amt : 0;
    f.expenses += expenseOf(t, a) ? -amt : 0;
    if (t.type === 'refund') f.refunds += amt;
    if (t.type === 'interest' && expenseOf(t, a)) f.interestPaid -= amt;
    const loan = ACCOUNT_TYPES[a.type]?.loan;
    if (t.type === 'debt_repayment' && a.is_liability) { f.debtPayments += amt; f[loan ? 'loanPrincipal' : 'cardPayments'] += amt; }
    if (t.type === 'interest' && loan) f.loanPrincipal += amt;
    if (t.type === 'investment_contribution' && !a.is_liability && (a.accessibility === 'investment' || a.accessibility === 'restricted')) f.contributions += amt;
  }
  f.surplus = f.income - f.expenses;
  f.savingsRate = f.income > 0 ? f.surplus / f.income : null;
  return f;
}

/**
 * Explains the change in net worth between the end of `start` and the end of `end`.
 * The parts always add up to the change exactly; that identity is covered by the tests.
 */
export function explainChange(book, start, end) {
  const x = { income: 0, expenses: 0, contributions: 0, transfers: 0, adjustments: 0, valuation: 0, reconciliation: 0, opened: 0 };
  for (const a of book.accounts) {
    if (a.opening_date > end) continue;
    if (a.opening_date > start) x.opened += book.toBase(a.opening_balance_cents, a.id);
    for (const g of book.ledgers.get(a.id).gaps) {
      if (g.date > start && g.date <= end) x[g.kind === 'valuation' ? 'valuation' : 'reconciliation'] += book.toBase(g.amount, a.id);
    }
  }
  for (const t of book.transactions) {
    const a = book.accountById.get(t.account_id);
    if (!a || t.txn_date <= start || t.txn_date > end || t.txn_date < a.opening_date) continue;
    const amt = book.toBase(t.amount_cents, a.id);
    if (incomeOf(t, a)) x.income += amt;
    else if (expenseOf(t, a)) x.expenses += amt;
    else if (t.type === 'investment_contribution') x.contributions += amt;
    else if (t.type === 'balance_adjustment') x.adjustments += amt;
    else x.transfers += amt;
  }
  x.total = Object.values(x).reduce((s, v) => s + v, 0);
  return x;
}

/** Spending by top-level category, largest first. Subcategories roll up; `subs` keeps the detail. */
export function spendingByCategory(book, from, to) {
  const out = new Map();
  for (const t of book.transactions) {
    if (!inRange(t, from, to)) continue;
    const a = book.accountById.get(t.account_id);
    if (!a || !expenseOf(t, a)) continue;
    const amt = -book.toBase(t.amount_cents, a.id);
    const cat = book.categoryById.get(t.category_id);
    const top = cat?.parent_id ? book.categoryById.get(cat.parent_id) || cat : cat;
    const key = top?.id || 'none';
    const row = out.get(key) || out.set(key, { id: key, name: top?.name || 'Uncategorized', cents: 0, count: 0, subs: new Map() }).get(key);
    row.cents += amt;
    row.count++;
    const sub = cat && cat !== top ? cat.name : '';
    row.subs.set(sub, (row.subs.get(sub) || 0) + amt);
  }
  return [...out.values()].sort((p, q) => q.cents - p.cents);
}

/** One row per calendar month touching the range, each covering only the days inside it. */
export function monthlyFlows(book, from, to) {
  return monthsBetween(from, to).map((key) => {
    const start = `${key}-01` < from ? from : `${key}-01`;
    const end = minDate(endOfMonth(`${key}-01`), to);
    return { key, from: start, to: end, partial: start !== `${key}-01` || end !== endOfMonth(`${key}-01`), ...flows(book, start, end) };
  });
}

/**
 * Ways to narrow a spending chart while investigating. They never change a total: whatever a filter hides is
 * reported next to the chart. Purchases with no category have no classification, so they are always shown.
 */
export const SPEND_FILTERS = {
  all: { label: 'All', hides: '', test: () => true },
  discretionary: { label: 'Discretionary', hides: 'essential spending', test: (t, c) => classify(t, 'is_essential', c) !== true },
  everyday: { label: 'No fixed bills', hides: 'fixed recurring bills', test: (t, c) => !(classify(t, 'is_fixed', c) === true && classify(t, 'is_recurring', c) === true) },
};

/** Spending per day, including days with none. `cents` is purchases minus refunds; the two are also kept apart. */
export function dailySpending(book, from, to, filter = 'all') {
  const n = diffDays(from, to) + 1, { test } = SPEND_FILTERS[filter];
  const out = Array.from({ length: n }, (_, i) => ({ date: addDays(from, i), cents: 0, spent: 0, refunded: 0, count: 0 }));
  for (const t of book.transactions) {
    if (!inRange(t, from, to)) continue;
    const a = book.accountById.get(t.account_id);
    if (!a || !expenseOf(t, a) || !test(t, book.categoryById.get(t.category_id))) continue;
    const amt = -book.toBase(t.amount_cents, a.id), d = out[diffDays(from, t.txn_date)];
    d.cents += amt;
    d.count++;
    if (amt > 0) d.spent += amt; else d.refunded -= amt;
  }
  return out;
}

/**
 * Whole, finished calendar months inside a range that have records from their first week on.
 * Averages use only these, so a month in progress or one from before you started recording can't drag them down.
 */
export function completeMonths(book, from, to, now = today()) {
  if (!book.firstTxn) return [];
  const known = addDays(book.firstTxn, -6);
  return monthlyFlows(book, from, to).filter((m) => !m.partial && m.to <= now && m.from >= known);
}
/** The mean of one measure over those months, or null when there are none. */
export const monthlyAverage = (months, key) => (months.length ? Math.round(months.reduce((s, m) => s + m[key], 0) / months.length) : null);

/** How an account got from its opening balance to its balance on a date. The parts always add up exactly. */
export function accountStatement(book, account, date) {
  const x = { opening: account.opening_balance_cents, moneyIn: 0, moneyOut: 0, valuation: 0, reconciliation: 0, balance: book.balance(account.id, date) };
  if (x.balance == null) return null;
  for (const t of book.transactions) {
    if (t.account_id !== account.id || t.txn_date < account.opening_date || t.txn_date > date) continue;
    x[t.amount_cents > 0 ? 'moneyIn' : 'moneyOut'] += t.amount_cents;
  }
  for (const g of book.ledgers.get(account.id).gaps) if (g.date <= date) x[g.kind === 'valuation' ? 'valuation' : 'reconciliation'] += g.amount;
  return x;
}

/**
 * Why a transaction is saved but doesn't move its account's balance today, or null when it does.
 * 'future': dated after today. 'opening': before the account's opening balance. 'snapshot': already inside a balance you entered.
 */
export function uncountedReason(book, { account_id, txn_date }, now = today()) {
  const a = book.accountById.get(account_id);
  if (!a || !txn_date) return null;
  if (txn_date > now) return { kind: 'future', date: txn_date, account: a };
  if (txn_date < a.opening_date) return { kind: 'opening', date: a.opening_date, account: a };
  const date = book.snapshots.reduce((m, s) => (s.account_id === account_id && s.as_of >= txn_date && s.as_of <= now && (!m || s.as_of > m) ? s.as_of : m), null);
  return date && { kind: 'snapshot', date, account: a };
}
/** Recorded transactions dated after today, per account: their sum in the account's currency, how many, and the next date. */
export function upcomingByAccount(book, now = today()) {
  const out = new Map();
  for (const t of book.transactions) {
    if (t.txn_date <= now) continue;
    const u = out.get(t.account_id) || out.set(t.account_id, { cents: 0, count: 0, next: t.txn_date }).get(t.account_id);
    u.cents += t.amount_cents; u.count++; u.next = minDate(u.next, t.txn_date);
  }
  return out;
}

/** Net worth points for a chart: daily for short ranges, then weekly, then month ends. */
export function netWorthHistory(book, from, to) {
  if (!book.firstAccount || book.firstAccount > to) return [];
  const start = from < book.firstAccount ? book.firstAccount : from;
  const n = diffDays(start, to);
  const dates = [];
  if (n <= 92) for (let d = start; d <= to; d = addDays(d, 1)) dates.push(d);
  else if (n <= 400) { for (let d = to; d >= start; d = addDays(d, -7)) dates.unshift(d); if (dates[0] !== start) dates.unshift(start); }
  else {
    dates.push(start);
    for (let m = startOfMonth(start); m <= to; m = addMonths(m, 1)) { const e = minDate(endOfMonth(m), to); if (e > dates[dates.length - 1]) dates.push(e); }
  }
  return dates.map((date) => ({ date, ...positionAt(book, date) }));
}

/** Change between two values. The ratio is null when the base is zero or negative, where a percentage misleads. */
export function change(now, before) {
  if (now == null || before == null) return null;
  return { cents: now - before, ratio: before > 0 ? (now - before) / before : null };
}

/* ---------- Building and pairing transfers ---------- */

/**
 * Creates every row for a movement between two of your accounts.
 * With loan interest, the loan receives the full payment and a separate interest charge, so only the
 * principal reduces the debt and only the interest counts as an expense.
 */
export function buildTransfer({ id, type, date, fromId, toId, cents, receivedCents = cents, interestCents = 0, interestCategoryId = null, shared = {} }) {
  if (!(cents > 0) || !(receivedCents > 0)) throw new Error('Enter an amount greater than zero.');
  if (!fromId || !toId || fromId === toId) throw new Error('Choose two different accounts.');
  if (interestCents < 0 || interestCents > receivedCents) throw new Error('Interest cannot be more than the payment.');
  const base = { ...shared, txn_date: date, type, transfer_group: id };
  const rows = [
    { ...base, account_id: fromId, amount_cents: -cents },
    { ...base, account_id: toId, amount_cents: receivedCents },
  ];
  if (interestCents) rows.push({ ...base, account_id: toId, type: 'interest', amount_cents: -interestCents, category_id: interestCategoryId });
  return rows;
}

/** Transfer-type rows with no partner. Usually the other account has not been imported yet. */
export function unmatchedTransfers(transactions) {
  const sizes = new Map();
  for (const t of transactions) if (t.transfer_group) sizes.set(t.transfer_group, (sizes.get(t.transfer_group) || 0) + 1);
  return transactions.filter((t) => TRANSFER_TYPES.has(t.type) && (sizes.get(t.transfer_group) || 0) < 2);
}

/** Money paid straight into an investment or pension from outside, such as payroll deductions and employer matching. */
export const isOutsideContribution = (t) => t.type === 'investment_contribution' && t.amount_cents > 0 && !t.transfer_group;

/**
 * Pairs unmatched rows that are clearly two sides of one movement: opposite amounts, different accounts,
 * same currency, at most `maxDays` apart. A row with two equally close partners is left for you to decide.
 */
export function matchTransfers(transactions, accountById, maxDays = 4) {
  const open = unmatchedTransfers(transactions);
  const outs = open.filter((t) => t.amount_cents < 0), ins = open.filter((t) => t.amount_cents > 0);
  const options = (t, pool) => {
    const c = pool.filter((u) => u.account_id !== t.account_id && u.amount_cents === -t.amount_cents
      && accountById.get(u.account_id)?.currency === accountById.get(t.account_id)?.currency
      && Math.abs(diffDays(t.txn_date, u.txn_date)) <= maxDays)
      .map((u) => ({ u, d: Math.abs(diffDays(t.txn_date, u.txn_date)) })).sort((a, b) => a.d - b.d);
    return c.length && (c.length === 1 || c[0].d < c[1].d) ? c[0].u : null;
  };
  return outs.map((o) => [o, options(o, ins)]).filter(([o, i]) => i && options(i, outs) === o);
}

/* ---------- Income schedules ---------- */

/** The next expected payday on or after `now`, or null for irregular income. */
export function nextPayday(source, now) {
  if (source.schedule === 'irregular' || !source.anchor_date) return null;
  if (source.schedule === 'monthly') {
    for (let i = 0; ; i++) { const d = addMonths(source.anchor_date, i); if (d >= now) return d; }
  }
  const step = { weekly: 7, biweekly: 14, custom: source.interval_days }[source.schedule];
  const behind = diffDays(source.anchor_date, now);
  return addDays(source.anchor_date, behind <= 0 ? 0 : Math.ceil(behind / step) * step);
}

/** Income by source or kind for a period: net, gross and deductions kept apart so nothing is counted twice. */
export function incomeSummary(book, sources, from, to) {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const rows = new Map();
  const total = { net: 0, gross: 0, deductions: 0, withGross: 0, count: 0 };
  for (const t of book.transactions) {
    if (!inRange(t, from, to)) continue;
    const a = book.accountById.get(t.account_id);
    if (!a || !incomeOf(t, a)) continue;
    const src = byId.get(t.income_source_id);
    const key = src?.id || (t.type === 'interest' ? 'interest' : 'none');
    const r = rows.get(key) || rows.set(key, { id: key, name: src?.name || (key === 'interest' ? 'Interest earned' : 'No source set'), kind: src?.kind || null, net: 0, gross: 0, deductions: 0, count: 0 }).get(key);
    const net = book.toBase(t.amount_cents, a.id);
    r.net += net; r.count++; total.net += net; total.count++;
    if (t.gross_cents != null) {
      const ded = book.toBase(t.deductions_cents, a.id);
      r.gross += net + ded; r.deductions += ded; total.gross += net + ded; total.deductions += ded; total.withGross++;
    }
  }
  return { total, rows: [...rows.values()].sort((p, q) => q.net - p.net) };
}

export { monthKey };
