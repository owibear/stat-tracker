// Starting categories, and fictional sample data. Every sample row is flagged is_sample so it can be removed in one step.

import { addDays, addMonths, diffDays, endOfMonth, startOfMonth } from './dates.js';
import { buildTransfer } from './finance.js';

const F = 'is_fixed', E = 'is_essential', R = 'is_recurring', P = 'is_planned';
const TREE = [
  ['Housing', [F, E, R, P], ['Rent', 'Home maintenance', 'Furnishings']],
  ['Transportation', [E], ['Fuel', 'Parking', 'Vehicle maintenance', 'Transit and flights']],
  ['Groceries', [E, R, P], []],
  ['Dining', [], ['Restaurants', 'Coffee', 'Delivery']],
  ['Shopping', [], ['Clothing', 'Electronics', 'Household']],
  ['Entertainment', [], ['Events', 'Games', 'Alcohol and bars']],
  ['Insurance', [F, E, R, P], ['Vehicle insurance', 'Tenant or home insurance', 'Life and disability']],
  ['Utilities', [E, R, P], ['Mobile phone', 'Internet', 'Electricity and gas']],
  ['Subscriptions', [F, R, P], ['Streaming', 'Software']],
  ['Health and fitness', [E], ['Gym', 'Medical and dental', 'Pharmacy']],
  ['Personal development', [P], ['Courses', 'Books']],
  ['Business', [], []],
  ['Interest and fees', [R], ['Loan interest', 'Credit card interest', 'Bank fees']],
  ['Miscellaneous', [], ['Gifts', 'Travel']],
];

/** @param {() => string} uid */
export function defaultCategories(uid = () => crypto.randomUUID()) {
  const out = [];
  const flags = (on) => Object.fromEntries([F, E, R, P].map((k) => [k, on.includes(k)]));
  TREE.forEach(([name, on, subs], i) => {
    const id = uid();
    out.push({ id, parent_id: null, name, kind: 'expense', ...flags(on), sort_order: i * 10, archived_at: null });
    subs.forEach((s, j) => out.push({ id: uid(), parent_id: id, name: s, kind: 'expense', ...flags(on), sort_order: j * 10, archived_at: null }));
  });
  return out;
}

/** A small repeatable random generator, so sample data and tests are the same every time. */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * About fourteen months of fictional history: biweekly pay, a seven-on seven-off camp rotation, a card paid
 * from chequing, a vehicle loan with interest, TFSA and FHSA contributions, and a matched pension.
 */
export function sampleData(now, categories, uid = () => crypto.randomUUID()) {
  const rnd = seededRandom(20261);
  const between = (lo, hi) => Math.round((lo + rnd() * (hi - lo)) * 100);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const cat = (name) => categories.find((c) => c.name === name && !c.archived_at)?.id ?? null;
  const start = startOfMonth(addMonths(now, -13));
  const s = { is_sample: true };

  const account = (name, institution, type, opening, access, extra = {}) => ({ id: uid(), name, institution, type,
    opening_balance_cents: opening, opening_date: start, currency: 'CAD', is_liability: access === 'liability', accessibility: access,
    counts_against_liquid: true, notes: '', sort_order: 0, archived_at: null, ...s, ...extra });
  const chq = account('Everyday chequing', 'Sample Bank', 'chequing', 412050, 'cash');
  const sav = account('Emergency fund', 'Sample Bank', 'savings', 680000, 'cash');
  const visa = account('Cashback Visa', 'Sample Bank', 'credit_card', -84215, 'liability');
  const tfsa = account('TFSA', 'Sample Invest', 'tfsa', 940000, 'investment');
  const fhsa = account('FHSA', 'Sample Invest', 'fhsa', 400000, 'investment');
  const dcpp = account('Workplace pension', 'Sample Life', 'dcpp', 1865000, 'restricted');
  const truck = account('Truck', '', 'other_asset', 3150000, 'non_liquid');
  const loan = account('Truck loan', 'Sample Credit', 'vehicle_loan', -2645000, 'liability');
  const accounts = [chq, sav, visa, tfsa, fhsa, dcpp, truck, loan].map((a, i) => ({ ...a, sort_order: i }));

  const firstPay = addDays(start, 4);
  const source = (name, kind, schedule, extra = {}) => ({ id: uid(), name, kind, schedule, interval_days: null, anchor_date: null, expected_net_cents: null, archived_at: null, ...s, ...extra });
  const job = source('Site operations', 'employment', 'biweekly', { anchor_date: firstPay, expected_net_cents: 312000 });
  const side = source('Weekend photography', 'side', 'irregular');
  const income_sources = [job, side];

  const transactions = [];
  const add = (t) => transactions.push({ id: uid(), merchant: '', description: '', category_id: null, income_source_id: null, gross_cents: null,
    deductions_cents: null, transfer_group: null, is_fixed: null, is_essential: null, is_recurring: null, is_planned: null, notes: '', tags: [],
    import_id: null, import_key: null, ...s, ...t });
  const spend = (date, acct, merchant, cents, category, extra = {}) => add({ txn_date: date, account_id: acct.id, merchant, amount_cents: -cents, type: 'expense', category_id: cat(category), ...extra });
  const move = (args) => buildTransfer({ id: uid(), ...args }).forEach(add);

  let raise = 0, loanOwing = 2645000, cardOwing = 84215;
  for (let d = start; d <= now; d = addDays(d, 1)) {
    const n = diffDays(start, d), dom = +d.slice(8, 10);
    const atCamp = Math.floor(n / 7) % 2 === 0;
    const card = (m, c, k, extra) => { spend(d, visa, m, c, k, extra); cardOwing += c; };

    if (n >= 4 && (n - 4) % 14 === 0) {
      if (n > 200) raise = 9000;
      const overtime = rnd() < 0.35 ? between(180, 620) : 0;
      const gross = 432000 + raise + overtime;
      const deductions = Math.round((gross * 278) / 1000);
      add({ txn_date: d, account_id: chq.id, merchant: 'Site operations payroll', amount_cents: gross - deductions, type: 'income', income_source_id: job.id,
        gross_cents: gross, deductions_cents: deductions, is_recurring: true, notes: overtime ? 'Includes overtime' : '' });
      const pension = Math.round((gross * 5) / 100);
      add({ txn_date: d, account_id: dcpp.id, merchant: 'Workplace pension', description: 'Employee and employer contributions', amount_cents: pension * 2, type: 'investment_contribution' });
      move({ type: 'transfer', date: d, fromId: chq.id, toId: sav.id, cents: 30000, shared: { merchant: 'Transfer to emergency fund' } });
      if (loanOwing > 0) {
        const interest = Math.round((loanOwing * 649 * 14) / (10000 * 365));
        move({ type: 'debt_repayment', date: d, fromId: chq.id, toId: loan.id, cents: 28650, interestCents: interest, interestCategoryId: cat('Loan interest'), shared: { merchant: 'Truck loan payment' } });
        loanOwing -= 28650 - interest;
      }
    }
    if (dom === 1) spend(d, chq, 'Prairie Property Management', 145000, 'Rent', { is_recurring: true });
    if (dom === 3) spend(d, chq, 'Foothills Insurance', 18740, 'Vehicle insurance', { is_recurring: true });
    if (dom === 6) card('Northline Mobile', 7345, 'Mobile phone', { is_recurring: true });
    if (dom === 9) card('Streambox', 1899, 'Streaming', { is_recurring: true });
    if (dom === 12) card('Iron Room Gym', 5250, 'Gym', { is_recurring: true });
    if (dom === 15) {
      move({ type: 'investment_contribution', date: d, fromId: chq.id, toId: tfsa.id, cents: 40000, shared: { merchant: 'TFSA contribution' } });
      move({ type: 'investment_contribution', date: d, fromId: chq.id, toId: fhsa.id, cents: 50000, shared: { merchant: 'FHSA contribution' } });
    }
    if (dom === 18) spend(d, chq, 'City Power & Gas', between(74, 148), 'Electricity and gas', { is_recurring: true });
    if (dom === 20 && cardOwing > 0) { move({ type: 'debt_repayment', date: d, fromId: chq.id, toId: visa.id, cents: cardOwing, shared: { merchant: 'Visa payment' } }); cardOwing = 0; }

    if (atCamp) {
      if (rnd() < 0.12) card('Camp Commissary', between(6, 28), 'Dining');
      if (rnd() < 0.05) card('Online Marketplace', between(18, 120), 'Household');
    } else {
      if (rnd() < 0.42) card(pick(['Save-More Foods', 'Corner Market', 'Valley Grocers']), between(24, 142), 'Groceries');
      if (rnd() < 0.5) card(pick(['Bluebird Coffee', 'Daily Grind']), between(4, 13), 'Coffee');
      if (rnd() < 0.38) card(pick(['Smokehouse 22', 'Noodle Bar', 'The Local']), between(19, 96), 'Restaurants');
      if (rnd() < 0.28) card(pick(['Highway Fuels', 'Petro Stop']), between(58, 124), 'Fuel');
      if (rnd() < 0.14) card(pick(['Trail Outfitters', 'Online Marketplace', 'Metro Electronics']), between(32, 285), pick(['Clothing', 'Electronics', 'Household']));
      if (rnd() < 0.13) card(pick(['Arena Tickets', 'Riverside Pub', 'Cinema North']), between(22, 130), pick(['Events', 'Alcohol and bars']));
    }
    if (n % 97 === 60) { add({ txn_date: d, account_id: visa.id, merchant: 'Trail Outfitters', description: 'Return', amount_cents: 8995, type: 'refund', category_id: cat('Clothing') }); cardOwing -= 8995; }
    if (n % 61 === 33) add({ txn_date: d, account_id: chq.id, merchant: 'Portrait session', amount_cents: between(150, 420), type: 'income', income_source_id: side.id });
    if (d === endOfMonth(d)) add({ txn_date: d, account_id: sav.id, merchant: 'Savings interest', amount_cents: between(11, 24), type: 'interest' });
  }

  // Month-end market values, about 0.6% a month on average.
  const snapshots = [];
  for (const [a, vol] of [[tfsa, 0.03], [fhsa, 0.02], [dcpp, 0.025]]) {
    let bal = a.opening_balance_cents, from = start;
    for (let m = start; endOfMonth(m) <= now; m = addMonths(m, 1)) {
      const e = endOfMonth(m);
      bal += transactions.filter((t) => t.account_id === a.id && t.txn_date >= from && t.txn_date <= e).reduce((x, t) => x + t.amount_cents, 0);
      bal = Math.round((bal * Math.round(100000 * (1.006 + (rnd() - 0.45) * vol))) / 100000);
      snapshots.push({ id: uid(), account_id: a.id, as_of: e, balance_cents: bal, kind: 'valuation', notes: '', ...s });
      from = addDays(e, 1);
    }
  }
  for (const back of [9, 3]) {
    const e = endOfMonth(addMonths(startOfMonth(now), -back));
    if (e > start) snapshots.push({ id: uid(), account_id: truck.id, as_of: e, balance_cents: back === 9 ? 2985000 : 2810000, kind: 'valuation', notes: 'Estimated resale value', ...s });
  }
  const rule = (pattern, category) => ({ id: uid(), field: 'either', match: 'contains', pattern, category_id: cat(category), set_type: null, set_merchant: null, priority: 100, enabled: true, ...s });
  const rules = [rule('Bluebird Coffee', 'Coffee'), rule('Highway Fuels', 'Fuel'), rule('Save-More', 'Groceries'), rule('Streambox', 'Streaming')].filter((r) => r.category_id);
  // Two bills on a schedule. Everything up to today is already in the history above.
  const repeat = (name, acct, cents, category, day) => ({ id: uid(), name, type: 'expense', account_id: acct.id, to_account_id: null, amount_cents: cents, category_id: cat(category), income_source_id: null, notes: '', frequency: 'monthly', start_date: addDays(start, day - 1), end_date: null, paused: false, recorded_through: now, ...s });
  const recurring = [repeat('Prairie Property Management', chq, 145000, 'Rent', 1), repeat('Northline Mobile', visa, 7345, 'Mobile phone', 6)];
  for (const r of recurring) for (const t of transactions) if (t.merchant === r.name) t.recurring_id = r.id;

  const goal = (name, target_cents, target_date, i) => ({ id: uid(), name, target_cents, target_date, notes: '', sort_order: i, archived_at: null, ...s });
  const goals = [goal('Three months of expenses', 1200000, null, 0), goal('House down payment', 6000000, addMonths(startOfMonth(now), 30), 1), goal('Trip to Japan', 450000, addMonths(startOfMonth(now), 9), 2)];
  const aside = (g, acct, cents, back) => ({ id: uid(), goal_id: goals[g].id, account_id: acct.id, amount_cents: cents, move_date: addMonths(now, -back), notes: '', ...s });
  const moves = [aside(0, sav, 500000, 11), aside(0, sav, 250000, 5), aside(1, fhsa, 700000, 8), aside(1, fhsa, 250000, 3), aside(1, tfsa, 600000, 6), aside(1, sav, 150000, 2), aside(2, sav, 120000, 4), aside(2, chq, 60000, 1)];
  return { accounts, income_sources, transactions, snapshots, rules, recurring, goals, moves, rotation: { start, on: 7, off: 7 } };
}
