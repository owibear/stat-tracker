import * as M from '../js/core/money.js';
import * as D from '../js/core/dates.js';
import * as F from '../js/core/finance.js';
import * as I from '../js/core/importer.js';
import * as E from '../js/core/entry.js';
import * as N from '../js/core/insights.js';
import * as P from '../js/core/patterns.js';
import { defaultCategories, sampleData, seededRandom } from '../js/core/seed.js';

const results = [];
const test = (name, fn) => { try { fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: e.message }); } };
const eq = (got, want, what = '') => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a !== b) throw new Error(`${what} expected ${b}, got ${a}`);
};
const throws = (fn) => { try { fn(); } catch { return; } throw new Error('expected an error'); };

/* ---------- helpers ---------- */
let n = 0;
const uid = () => `id${++n}`;
const acct = (id, type, opening = 0, extra = {}) => ({ id, type, name: id, currency: 'CAD', opening_balance_cents: opening, opening_date: '2026-01-01',
  is_liability: F.ACCOUNT_TYPES[type].liability, accessibility: F.ACCOUNT_TYPES[type].access, counts_against_liquid: true, ...extra });
const tx = (account_id, txn_date, amount_cents, type, extra = {}) => ({ id: uid(), account_id, txn_date, amount_cents, type, category_id: null, merchant: '', description: '', ...extra });
const book = (accounts, transactions = [], extra = {}) => F.createBook({ accounts, transactions, snapshots: [], categories: [], ...extra });
const nw = (b, d = '2026-12-31') => F.positionAt(b, d).netWorth;
const year = (b) => F.flows(b, '2026-01-01', '2026-12-31');

/* ---------- money ---------- */
test('Money: parses bank amount styles exactly', () => {
  const cases = [['1,234.56', 123456], ['$12', 1200], ['(40.00)', -4000], ['40.00-', -4000], ['-40', -4000], ['12.50 CR', 1250], ['12.50 DR', -1250],
    ['.5', 50], ['1.234,56', 123456], ['1 234,56', 123456], ['12,5', 1250], ['1,234', 123400], ['\u22125.10', -510], ['0.00', 0], ['19.990', 1999], ['CAD 7.00', 700]];
  for (const [t, c] of cases) eq(M.parseCents(t), c, t);
});
test('Money: refuses text it cannot read exactly', () => { for (const t of ['', 'abc', '1.234', '1,23,4', '12.3.4', '--', '$', '2026-01-01']) eq(M.parseCents(t), null, t); });
test('Money: no floating-point drift', () => {
  eq(M.parseCents('0.10') + M.parseCents('0.20'), 30);
  eq(M.parseCents('1.15'), 115); eq(M.parseCents('4.35'), 435); eq(M.parseCents('90071992547409.91'), 9007199254740991);
});
test('Money: formatting', () => { eq(M.formatMoney(-123456), '−$1,234.56'); eq(M.formatMoney(5), '$0.05'); eq(M.formatMoney(100, { plus: true }), '+$1.00'); eq(M.centsToInput(-5), '-0.05'); eq(M.formatMoney(-20, { whole: true }), '$0'); });
test('Money: currency conversion is exact', () => { eq(M.parseRate('1.3725'), 1372500); eq(M.convertCents(10000, 1372500), 13725); eq(M.convertCents(-1, 1500000), -2); eq(M.convertCents(9e14, 1372500), 1235250000000000); });

/* ---------- dates ---------- */
test('Dates: month arithmetic clamps', () => { eq(D.addMonths('2026-03-31', -1), '2026-02-28'); eq(D.addMonths('2024-01-31', 1), '2024-02-29'); eq(D.addMonths('2026-01-15', -1), '2025-12-15'); });
test('Dates: previous period compares like with like', () => {
  eq(D.resolveRange('this_month', { now: '2026-12-22' }), { from: '2026-12-01', to: '2026-12-22', prev: { from: '2026-11-01', to: '2026-11-22' } });
  eq(D.resolveRange('last_month', { now: '2026-12-22' }), { from: '2026-11-01', to: '2026-11-30', prev: { from: '2026-10-01', to: '2026-10-31' } });
  eq(D.resolveRange('last_3', { now: '2026-12-22' }).from, '2026-10-01');
  eq(D.resolveRange('custom', { now: '2026-12-22', from: '2026-03-01', to: '2026-03-10' }).prev, { from: '2026-02-19', to: '2026-02-28' });
  eq(D.resolveRange('all', { now: '2026-12-22', first: '2025-05-05' }), { from: '2025-05-05', to: '2026-12-22', prev: null });
});
test('Dates: detects formats and flags ambiguity', () => {
  eq(D.detectDateFormat(['2026-01-05']), { format: 'YMD', ambiguous: false });
  eq(D.detectDateFormat(['01/05/2026', '01/25/2026']), { format: 'MDY', ambiguous: false });
  eq(D.detectDateFormat(['05/01/2026', '25/01/2026']), { format: 'DMY', ambiguous: false });
  eq(D.detectDateFormat(['01/05/2026']), { format: 'MDY', ambiguous: true });
  eq(D.detectDateFormat(['20260105']).format, 'COMPACT'); eq(D.detectDateFormat(['5 Jan 2026', '05-Feb-26']).format, 'TEXT');
  eq(D.parseDate('02/30/2026', 'MDY'), null);
});

/* ---------- accounting rules ---------- */
test('Transfers between own accounts are neither income nor expense', () => {
  const rows = F.buildTransfer({ id: 'g', type: 'transfer', date: '2026-02-01', fromId: 'chq', toId: 'sav', cents: 50000 });
  const b = book([acct('chq', 'chequing', 100000), acct('sav', 'savings', 0)], rows);
  const f = year(b);
  eq([f.income, f.expenses, nw(b)], [0, 0, 100000]);
  eq([b.balance('chq', '2026-12-31'), b.balance('sav', '2026-12-31')], [50000, 50000]);
});
test('Card purchase is the expense; paying the card is not a second one', () => {
  const pay = F.buildTransfer({ id: 'g', type: 'debt_repayment', date: '2026-02-20', fromId: 'chq', toId: 'visa', cents: 8000 });
  const b = book([acct('chq', 'chequing', 100000), acct('visa', 'credit_card', 0)], [tx('visa', '2026-02-03', -8000, 'expense'), ...pay]);
  eq([year(b).expenses, year(b).debtPayments, nw(b), b.balance('visa', '2026-12-31')], [8000, 8000, 92000, 0]);
  eq(F.positionAt(b, '2026-02-10').debt, 8000);
});
test('Investment contributions move money, they do not spend it', () => {
  const b = book([acct('chq', 'chequing', 100000), acct('tfsa', 'tfsa', 0)], F.buildTransfer({ id: 'g', type: 'investment_contribution', date: '2026-02-01', fromId: 'chq', toId: 'tfsa', cents: 30000 }));
  eq([year(b).expenses, year(b).income, year(b).contributions, nw(b)], [0, 0, 30000, 100000]);
});
test('Loan payment splits principal from interest', () => {
  const b = book([acct('chq', 'chequing', 100000), acct('loan', 'vehicle_loan', -500000)],
    F.buildTransfer({ id: 'g', type: 'debt_repayment', date: '2026-02-01', fromId: 'chq', toId: 'loan', cents: 45000, interestCents: 5000 }));
  const f = year(b);
  eq([f.expenses, f.interestPaid, f.loanPrincipal, f.debtPayments], [5000, 5000, 40000, 45000]);
  eq([b.balance('loan', '2026-12-31'), b.balance('chq', '2026-12-31'), nw(b)], [-460000, 55000, -405000]);
});
test('Refund reduces its own category', () => {
  const cats = [{ id: 'shop', name: 'Shopping', parent_id: null }, { id: 'cloth', name: 'Clothing', parent_id: 'shop' }];
  const b = book([acct('visa', 'credit_card', 0)], [tx('visa', '2026-02-01', -10000, 'expense', { category_id: 'cloth' }), tx('visa', '2026-02-05', 4000, 'refund', { category_id: 'cloth' })], { categories: cats });
  eq([year(b).expenses, year(b).income], [6000, 0]);
  const s = F.spendingByCategory(b, '2026-01-01', '2026-12-31');
  eq([s.length, s[0].name, s[0].cents, s[0].subs.get('Clothing')], [1, 'Shopping', 6000, 6000]);
});
test('Opening balances are not income', () => { const b = book([acct('chq', 'chequing', 500000)]); eq([year(b).income, nw(b)], [0, 500000]); });
test('Interest: earned on savings is income, charged on a card is an expense', () => {
  const b = book([acct('sav', 'savings', 0), acct('visa', 'credit_card', 0)], [tx('sav', '2026-02-01', 500, 'interest'), tx('visa', '2026-02-01', -700, 'interest'), tx('visa', '2026-02-02', 200, 'interest')]);
  eq([year(b).income, year(b).expenses], [500, 500]);
});
test('Balance adjustments are neither income nor expense', () => { const b = book([acct('chq', 'chequing', 0)], [tx('chq', '2026-02-01', 1234, 'balance_adjustment')]); eq([year(b).income, year(b).expenses, nw(b)], [0, 0, 1234]); });
test('Savings rate', () => {
  const b = book([acct('chq', 'chequing', 0)], [tx('chq', '2026-02-01', 100000, 'income'), tx('chq', '2026-02-02', -75000, 'expense')]);
  eq([year(b).surplus, year(b).savingsRate], [25000, 0.25]); eq(F.flows(b, '2026-03-01', '2026-03-31').savingsRate, null);
});
test('Payroll deductions are recorded but never counted twice', () => {
  const src = [{ id: 's', name: 'Job', kind: 'employment' }];
  const b = book([acct('chq', 'chequing', 0)], [tx('chq', '2026-02-01', 300000, 'income', { gross_cents: 420000, deductions_cents: 120000, income_source_id: 's' })]);
  const s = F.incomeSummary(b, src, '2026-01-01', '2026-12-31');
  eq([year(b).income, year(b).expenses, s.total.net, s.total.gross, s.total.deductions], [300000, 0, 300000, 420000, 120000]);
});

/* ---------- balances and valuations ---------- */
const snap = (account_id, as_of, balance_cents, kind = 'valuation') => ({ id: uid(), account_id, as_of, balance_cents, kind });
test('Valuation does not double count contributions', () => {
  const t = [tx('tfsa', '2026-01-10', 10000, 'investment_contribution'), tx('tfsa', '2026-02-10', 5000, 'investment_contribution')];
  const b = book([acct('tfsa', 'tfsa', 100000)], t, { snapshots: [snap('tfsa', '2026-01-31', 112000)] });
  eq(b.balance('tfsa', '2026-01-30'), 110000); eq(b.balance('tfsa', '2026-01-31'), 112000); eq(b.balance('tfsa', '2026-02-28'), 117000);
  const x = F.explainChange(b, '2026-01-05', '2026-02-28');
  eq([x.contributions, x.valuation, x.total], [15000, 2000, 17000]);
});
test('A late transaction before a reconciliation shrinks the gap, not the balance', () => {
  const a = acct('chq', 'chequing', 100000), s = [snap('chq', '2026-01-31', 90000, 'reconciliation')];
  const before = book([a], [], { snapshots: s }), after = book([a], [tx('chq', '2026-01-20', -10000, 'expense')], { snapshots: s });
  eq([before.balance('chq', '2026-02-10'), after.balance('chq', '2026-02-10')], [90000, 90000]);
  eq([before.ledgers.get('chq').gaps[0].amount, after.ledgers.get('chq').gaps.length], [-10000, 0]);
});
test('Transactions before the opening date count as spending but do not move the balance', () => {
  const b = book([acct('chq', 'chequing', 100000, { opening_date: '2026-06-01' })], [tx('chq', '2026-05-01', -5000, 'expense'), tx('chq', '2026-06-01', -1000, 'expense')]);
  eq([year(b).expenses, b.balance('chq', '2026-05-31'), b.balance('chq', '2026-06-30')], [6000, null, 99000]);
});
test('Liquid net worth excludes pension and non-liquid assets', () => {
  const b = book([acct('chq', 'chequing', 1000), acct('tfsa', 'tfsa', 2000), acct('dcpp', 'dcpp', 40000), acct('truck', 'other_asset', 30000), acct('visa', 'credit_card', -500), acct('mort', 'mortgage', -9000, { counts_against_liquid: false })]);
  const p = F.positionAt(b, '2026-12-31');
  eq([p.netWorth, p.accessible, p.liquid, p.restricted, p.nonLiquid, p.debt, p.cash], [63500, 3000, 2500, 40000, 30000, 9500, 1000]);
});
test('Foreign accounts convert, and a missing rate is reported rather than guessed', () => {
  const a = [acct('usd', 'savings', 10000, { currency: 'USD' })];
  eq(nw(book(a, [], { rates: { USD: 1372500 } })), 13725);
  const b = book(a); eq([nw(b), b.missingRates], [0, ['USD']]);
});
test('Transfer builder refuses impossible transfers', () => {
  throws(() => F.buildTransfer({ id: 'g', type: 'transfer', date: '2026-01-01', fromId: 'a', toId: 'a', cents: 1 }));
  throws(() => F.buildTransfer({ id: 'g', type: 'transfer', date: '2026-01-01', fromId: 'a', toId: 'b', cents: 0 }));
  throws(() => F.buildTransfer({ id: 'g', type: 'debt_repayment', date: '2026-01-01', fromId: 'a', toId: 'b', cents: 100, interestCents: 101 }));
});
test('Matching pairs clear transfers and leaves ambiguous ones alone', () => {
  const accts = new Map([['a', acct('a', 'chequing')], ['b', acct('b', 'credit_card')], ['c', acct('c', 'savings')]]);
  const clear = [tx('a', '2026-01-10', -5000, 'debt_repayment'), tx('b', '2026-01-11', 5000, 'debt_repayment')];
  eq(F.matchTransfers(clear, accts).length, 1);
  eq(F.matchTransfers([...clear, tx('c', '2026-01-11', 5000, 'transfer')], accts).length, 0);
  eq(F.matchTransfers([clear[0], tx('b', '2026-01-20', 5000, 'debt_repayment')], accts).length, 0);
});
test('Paydays', () => {
  eq(F.nextPayday({ schedule: 'biweekly', anchor_date: '2026-12-04' }, '2026-12-22'), '2027-01-01');
  eq(F.nextPayday({ schedule: 'biweekly', anchor_date: '2026-12-04' }, '2026-12-18'), '2026-12-18');
  eq(F.nextPayday({ schedule: 'monthly', anchor_date: '2026-01-31' }, '2026-02-10'), '2026-02-28');
  eq(F.nextPayday({ schedule: 'irregular' }, '2026-02-10'), null);
});

/* ---------- identities over random and sample data ---------- */
test('Net worth change always equals the sum of its parts (300 random books)', () => {
  const r = seededRandom(7), types = Object.keys(F.ACCOUNT_TYPES), kinds = Object.keys(F.TXN_TYPES), day = () => D.addDays('2026-01-01', Math.floor(r() * 300));
  for (let i = 0; i < 300; i++) {
    const accounts = Array.from({ length: 4 }, (_, k) => acct(`a${k}`, types[Math.floor(r() * types.length)], Math.round((r() - 0.3) * 1e6), { opening_date: day() }));
    const t = Array.from({ length: 40 }, () => {
      const type = kinds[Math.floor(r() * kinds.length)], c = 1 + Math.floor(r() * 50000);
      return tx(`a${Math.floor(r() * 4)}`, day(), type === 'expense' ? -c : type === 'income' || type === 'refund' ? c : r() < 0.5 ? c : -c, type);
    });
    const snapshots = Array.from({ length: 5 }, () => snap(`a${Math.floor(r() * 4)}`, day(), Math.round(r() * 1e6), r() < 0.5 ? 'valuation' : 'reconciliation'));
    const b = book(accounts, t, { snapshots: snapshots.filter((s, k) => snapshots.findIndex((q) => q.account_id === s.account_id && q.as_of === s.as_of) === k) });
    const from = day(), to = D.addDays(from, Math.floor(r() * 90));
    eq(F.explainChange(b, from, to).total, nw(b, to) - nw(b, from), `book ${i}`);
  }
});
const cats = defaultCategories(uid);
const sample = sampleData('2026-12-22', cats, uid);
const sb = F.createBook({ ...sample, categories: cats });
test('Sample data: views agree with each other', () => {
  const [from, to] = ['2025-11-01', '2026-12-22'], f = F.flows(sb, from, to), sum = (l, k) => l.reduce((s, x) => s + x[k], 0);
  const m = F.monthlyFlows(sb, from, to);
  eq([sum(m, 'income'), sum(m, 'expenses'), sum(m, 'surplus')], [f.income, f.expenses, f.surplus]);
  eq(sum(F.spendingByCategory(sb, from, to), 'cents'), f.expenses, 'categories');
  eq(sum(F.dailySpending(sb, from, to), 'cents'), f.expenses, 'daily');
  eq(F.explainChange(sb, '2025-10-31', to).total, nw(sb, to));
  eq(F.explainChange(sb, from, to).transfers, 0, 'paired transfers cancel');
});
test('Sample data: every row is valid and flagged for removal', () => {
  for (const t of sample.transactions) {
    if (!t.is_sample || !Number.isInteger(t.amount_cents) || !t.amount_cents) throw new Error(JSON.stringify(t));
    if ((t.type === 'expense' && t.amount_cents > 0) || (['income', 'refund'].includes(t.type) && t.amount_cents < 0)) throw new Error('sign');
    if (t.gross_cents != null && t.gross_cents - t.deductions_cents !== t.amount_cents) throw new Error('gross');
    if (t.type === 'expense' && !t.category_id) throw new Error(`no category: ${t.merchant}`);
  }
  for (const k of ['accounts', 'income_sources', 'snapshots', 'rules']) if (!sample[k].every((x) => x.is_sample)) throw new Error(k);
});
test('Sample data: the card is cleared on payment day', () => eq(sb.balance(sample.accounts[2].id, '2026-11-20') <= 0 && sb.balance(sample.accounts[2].id, '2026-11-20') > -50000, true));

/* ---------- CSV ---------- */
const visa = acct('v', 'credit_card'), chq = acct('c', 'chequing');
const load = (text, a, rules) => { const rows = I.parseCsv(text), cfg = I.detectConfig(rows, { isLiability: a.is_liability }); return { cfg, out: I.mapRows(rows, cfg, a, rules) }; };
const brief = (o) => o.map((m) => (m.error ? `${m.line}:${m.error}` : [m.txn.txn_date, m.txn.amount_cents, m.txn.type]));
test('CSV: quotes, embedded commas and line breaks', () => {
  eq(I.parseCsv('a,"b, ""c""\r\nd",e\r\n\r\nf,,g'), [['a', 'b, "c"\r\nd', 'e'], ['f', '', 'g']]);
  eq(I.parseCsv('\uFEFFa;b;c\n1;2;3'), [['a', 'b', 'c'], ['1', '2', '3']]);
});
test('CSV: no header, separate debit and credit columns', () => {
  const { cfg, out } = load('12/18/2026,TIM HORTONS #2231,4.50,,1200.00\n12/19/2026,PAYROLL DEPOSIT,,3120.44,4320.44\n12/20/2026,VISA PAYMENT,500.00,,3820.44', chq);
  eq([cfg.headerRow, cfg.dateFormat, cfg.columns.debit, cfg.columns.credit], [-1, 'MDY', 2, 3]);
  eq(brief(out), [['2026-12-18', -450, 'expense'], ['2026-12-19', 312044, 'income'], ['2026-12-20', -50000, 'debt_repayment']]);
  eq(out[0].txn.merchant, 'Tim Hortons');
});
test('CSV: header with signed amount and two description columns', () => {
  const { cfg, out } = load('"Account Type","Account Number","Transaction Date","Cheque Number","Description 1","Description 2","CAD$","USD$"\nChequing,000-1,12/1/2026,,"RENT","ACME PROPERTY",-1450.00,\nChequing,000-1,12/15/2026,,"TRANSFER","TO SAVINGS",-300.00,', chq);
  eq([cfg.headerRow, cfg.columns.date, cfg.columns.description, cfg.columns.description2, cfg.columns.amount], [0, 2, 4, 5, 6]);
  eq(brief(out), [['2026-12-01', -145000, 'expense'], ['2026-12-15', -30000, 'transfer']]);
});
test('CSV: card export with positive purchases and lines above the header', () => {
  const { cfg, out } = load('Card statement\nPrepared 2026\n\nTransaction Date;Description;Amount\n18 Dec 2026;NOODLE BAR;24,10\n19 Dec 2026;FUEL STOP;60,00\n20 Dec 2026;PAYMENT THANK YOU;-500,00\n21 Dec 2026;OUTFITTERS;-89,95', visa);
  eq([cfg.amountSign, cfg.dateFormat], ['positive_out', 'TEXT']);
  eq(brief(out), [['2026-12-18', -2410, 'expense'], ['2026-12-19', -6000, 'expense'], ['2026-12-20', 50000, 'debt_repayment'], ['2026-12-21', 8995, 'refund']]);
});
test('CSV: unreadable rows are reported, not dropped', () => {
  const { out } = load('Date,Description,Amount\n2026-12-01,OK,-5.00\nbad,Oops,-5.00\n2026-12-02,Oops,abc\n2026-12-03,Zero,0.00', chq);
  eq(brief(out), [['2026-12-01', -500, 'expense'], '3:Date not readable', '4:Amount not readable', '5:Amount is zero']);
});
test('Duplicates: re-importing a file finds every row; identical same-day purchases both survive', () => {
  const csv = 'Date,Description,Amount\n2026-12-01,COFFEE,-4.50\n2026-12-01,COFFEE,-4.50\n2026-12-02,LUNCH,-12.00';
  const first = I.markDuplicates(load(csv, chq).out, [], 'c'); eq(first.map((m) => m.duplicate), [null, null, null]);
  const stored = first.map((m) => ({ ...m.txn, id: uid(), merchant: 'Renamed later', txn_date: '2026-12-09' }));
  eq(I.markDuplicates(load(csv, chq).out, stored, 'c').map((m) => m.duplicate), ['exact', 'exact', 'exact']);
  eq(I.markDuplicates(load(csv + '\n2026-12-01,COFFEE,-4.50', chq).out, stored, 'c').map((m) => m.duplicate), ['exact', 'exact', 'exact', null]);
  eq(I.markDuplicates(load(csv, chq).out, stored, 'other').map((m) => m.duplicate), [null, null, null]);
});
test('Duplicates: a manual entry within three days is flagged as possible, once', () => {
  const manual = [tx('c', '2026-12-03', -450, 'expense')];
  const out = I.markDuplicates(load('Date,Description,Amount\n2026-12-01,COFFEE,-4.50\n2026-12-01,COFFEE,-4.50', chq).out, manual, 'c');
  eq(out.map((m) => m.duplicate), ['possible', null]);
});
test('Rules: priority, specificity and safe types', () => {
  const rule = (o) => ({ field: 'either', match: 'contains', priority: 100, enabled: true, set_type: null, set_merchant: null, ...o });
  const rules = [rule({ id: 1, pattern: 'uber', category_id: 'ride' }), rule({ id: 2, pattern: 'Uber Eats', category_id: 'food' }), rule({ id: 3, pattern: 'coffee', category_id: 'x', enabled: false })];
  const t = (merchant, amount_cents = -100) => ({ merchant, description: '', amount_cents, type: amount_cents < 0 ? 'expense' : 'refund', category_id: null });
  eq(I.applyRule(rules, t('UBER *EATS TORONTO')).category_id, 'food'); eq(I.applyRule(rules, t('UBER TRIP')).category_id, 'ride'); eq(I.applyRule(rules, t('COFFEE')).category_id, null);
  eq(I.applyRule([rule({ pattern: 'uber', category_id: 'r', set_type: 'expense' })], t('UBER', 500)).type, 'refund');
  eq(I.ruleMatches(rule({ pattern: 'cafe', match: 'equals', field: 'merchant' }), { merchant: 'Café!', description: '' }), true);
});
/* ---------- forms to rows ---------- */
const accts = new Map([['c', chq], ['v', visa], ['l', acct('l', 'vehicle_loan', -100000)], ['u', acct('u', 'savings', 0, { currency: 'USD' })]]);
const compose = (f, existing = null, transactions = []) => E.composeTxn(E.blankForm({ date: '2026-12-01', ...f }), { accountById: accts, transactions, existing, uid });
test('Entry: turning an imported card payment into a transfer keeps its bank fingerprint', () => {
  const bank = tx('c', '2026-12-01', -5000, 'expense', { import_id: 'imp', import_key: 'k1', tags: [], notes: '' });
  const f = { ...E.formFromTxn(bank, [bank]), type: 'debt_repayment', fromId: 'c', toId: 'v' };
  const { rows, deleteIds } = compose(f, bank, [bank]);
  eq([deleteIds, rows.length, rows[0].id, rows[0].import_key, rows[1].import_key, rows[1].amount_cents], [[bank.id], 2, bank.id, 'k1', null, 5000]);
});
test('Entry: opening and saving a transfer or loan payment changes nothing', () => {
  const shared = { merchant: 'Pay', description: '', notes: '', tags: ['a'], is_recurring: true };
  const rows = F.buildTransfer({ id: 'g', type: 'debt_repayment', date: '2026-12-01', fromId: 'c', toId: 'l', cents: 30000, interestCents: 4500, interestCategoryId: 'x', shared }).map((r) => ({ category_id: null, ...r, id: uid() }));
  rows[1].txn_date = '2026-12-03'; rows[1].merchant = 'Received'; rows[1].import_key = 'k2';
  for (const open of rows) {
    const again = E.composeTxn(E.formFromTxn(open, rows), { accountById: accts, transactions: rows, existing: open, uid }).rows;
    for (const k of ['id', 'account_id', 'txn_date', 'amount_cents', 'type', 'category_id', 'transfer_group', 'merchant']) eq(again.map((r) => r[k]), rows.map((r) => r[k]), k);
    eq(again[1].import_key, 'k2');
  }
});
test('Entry: changing a transfer to an expense keeps an imported other side', () => {
  const rows = F.buildTransfer({ id: 'g', type: 'transfer', date: '2026-12-01', fromId: 'c', toId: 'v', cents: 100, shared: { merchant: '', description: '', notes: '', tags: [] } }).map((r) => ({ ...r, id: uid() }));
  const as = () => compose({ type: 'expense', accountId: 'c', amount: '1' }, rows[0], rows).rows;
  eq(as().length, 1); rows[1].import_key = 'k'; eq(as().map((r) => [r.amount_cents, r.transfer_group]), [[-100, null], [100, null]]);
});
test('Entry: signs, currencies and required fields', () => {
  eq(compose({ type: 'expense', accountId: 'c', amount: '12.5' }).rows[0].amount_cents, -1250); eq(compose({ type: 'refund', accountId: 'v', amount: '5' }).rows[0].amount_cents, 500);
  eq(compose({ type: 'interest', accountId: 'c', amount: '5', direction: 'in' }).rows[0].amount_cents, 500);
  eq(compose({ type: 'income', accountId: 'c', gross: '2000', deductions: '500' }).rows[0].amount_cents, 150000);
  eq(compose({ type: 'transfer', fromId: 'c', toId: 'u', amount: '137.25', received: '100' }).rows.map((r) => r.amount_cents), [-13725, 10000]);
  for (const bad of [{ accountId: 'c', amount: '0' }, { accountId: 'c', amount: '-5' }, { amount: '5' }, { type: 'income', accountId: 'c', gross: '100' }, { type: 'income', accountId: 'c', gross: '100', deductions: '200' }, { type: 'transfer', fromId: 'c', toId: 'u', amount: '5' }, { type: 'debt_repayment', fromId: 'v', toId: 'c', amount: '5' }, { accountId: 'c', amount: '5', date: '2026-02-30' }]) throws(() => compose(bad));
});
test('Entry: duplicating a transfer copies both sides under a new link', () => {
  const rows = F.buildTransfer({ id: 'g', type: 'transfer', date: '2026-01-01', fromId: 'c', toId: 'v', cents: 100 }).map((r) => ({ ...r, id: uid(), import_key: 'k' }));
  const d = E.duplicateRows(rows[0], rows, '2026-12-22', uid);
  eq([d.length, d[0].transfer_group === d[1].transfer_group, d[0].transfer_group !== 'g', d[0].import_key, d[1].txn_date], [2, true, true, null, '2026-12-22']);
});

test('CSV export defuses spreadsheet formulas', () => { eq(I.csvCell('=SUM(A1)'), "'=SUM(A1)"); eq(I.csvCell('-12.50'), '-12.50'); eq(I.csvCell('a,"b"'), '"a,""b"""'); });
test('Merchant clean-up', () => { eq(I.cleanMerchant('POS PURCHASE SAVE-MORE FOODS  EDMONTON AB'), 'Save-More Foods'); eq(I.cleanMerchant('Netflix.com'), 'Netflix.com'); eq(I.cleanMerchant('#12'), '#12'); });

/* ---------- summaries, breakdowns and filters ---------- */
const tot = (l, k = 'cents') => l.reduce((s, x) => s + x[k], 0);
test('Breakdowns: the parts of every position measure add up to it', () => {
  for (const d of ['2025-12-31', '2026-06-15', '2026-12-22']) for (const k of Object.keys(N.POSITION)) {
    const p = N.positionParts(sb, k, d);
    eq(tot(p.groups), p.total, `${k} ${d}`); for (const g of p.groups) eq(tot(g.accounts), g.cents, g.key);
  }
  const m = book([acct('c', 'chequing', 500), acct('m', 'mortgage', -900, { counts_against_liquid: false })]), p = N.positionParts(m, 'liquid', '2026-02-01');
  eq([p.total, tot(p.groups), p.leftOut.map((a) => a.cents)], [500, 500, [-900]]);
});
test('Breakdowns: every account statement adds up to its balance', () => {
  for (const d of ['2025-11-15', '2026-07-04', '2026-12-22']) for (const a of sample.accounts) { const s = F.accountStatement(sb, a, d); eq(s.opening + s.moneyIn + s.moneyOut + s.valuation + s.reconciliation, s.balance, a.name); }
});
test('Daily spending: purchases, refunds and filters reconcile with the total', () => {
  const [from, to] = ['2026-01-01', '2026-12-22'], all = F.dailySpending(sb, from, to), f = F.flows(sb, from, to);
  eq([tot(all, 'spent') - tot(all, 'refunded'), tot(all, 'refunded')], [f.expenses, f.refunds]);
  if (all.some((d) => d.spent < 0 || d.refunded < 0)) throw new Error('negative bar');
  const rent = sb.categories.find((c) => c.name === 'Rent').id;
  const cut = (k) => F.dailySpending(sb, from, to, k), hidden = sb.transactions.filter((t) => t.txn_date >= from && t.txn_date <= to && F.expenseOf(t, sb.accountById.get(t.account_id)) && !F.SPEND_FILTERS.everyday.test(t, sb.categoryById.get(t.category_id)));
  eq(tot(cut('everyday')) + hidden.reduce((s, t) => s - t.amount_cents, 0), f.expenses); eq(hidden.some((t) => t.category_id === rent), true);
  eq(F.SPEND_FILTERS.discretionary.test({}, undefined), true, 'uncategorized is never hidden');
  eq(F.SPEND_FILTERS.discretionary.test({ is_essential: false }, { is_essential: true }), true, 'a transaction overrides its category');
});
test('Averages: only finished months with records count', () => {
  const b = book([acct('c', 'chequing')], [tx('c', '2026-09-20', -100, 'expense'), tx('c', '2026-10-05', -300, 'expense'), tx('c', '2026-11-05', -500, 'expense'), tx('c', '2026-12-05', -9900, 'expense')]);
  const m = F.completeMonths(b, '2026-01-01', '2026-12-22', '2026-12-22');
  eq([m.map((x) => x.key), F.monthlyAverage(m, 'expenses')], [['2026-10', '2026-11'], 400]);
  eq(F.monthlyAverage(F.completeMonths(b, '2026-12-01', '2026-12-22', '2026-12-22'), 'expenses'), null);
  eq(F.completeMonths(b, '2026-11-01', '2026-12-31', '2026-12-22').map((x) => x.key), ['2026-11'], 'a month still running');
});
const two = (now, before) => { // each: [income, { category: spent }]
  const cs = [...new Set([...Object.keys(now[1]), ...Object.keys(before[1])])].map((id) => ({ id, name: id, parent_id: null }));
  const mk = ([inc, sp], d) => [...(inc ? [tx('c', d, inc, 'income')] : []), ...Object.entries(sp).map(([k, v]) => tx('c', d, -v, 'expense', { category_id: k }))];
  return N.explainSurplus(N.comparePeriods(book([acct('c', 'chequing')], [...mk(now, '2026-02-05'), ...mk(before, '2026-01-05')], { categories: cs }), { from: '2026-02-01', to: '2026-02-28' }, { from: '2026-01-01', to: '2026-01-31' }), 'Jan 2026');
};
test('Summary: names the main cause and what offset it', () => {
  const s = two([600000, { Housing: 345000, Groceries: 30000 }], [500000, { Housing: 145000, Groceries: 75660 }]);
  eq(s.headline, 'Your surplus decreased by $543.40 compared with Jan 2026.');
  eq(s.reason, 'The largest contributor was a $2,000.00 increase in housing spending, partly offset by higher income and lower groceries spending.');
  eq(s.rate, 'Your savings rate went from 55.9% to 37.5%, down 18.4 percentage points.');
});
test('Summary: shortfalls, articles and no false offsets', () => {
  eq(two([100000, { Dining: 180000 }], [100000, { Dining: 100000 }]).headline, 'You spent $800.00 more than you earned, compared with a surplus of $0.00 in Jan 2026.');
  eq(two([100000, { Dining: 180000 }], [100000, { Dining: 100000 }]).reason, 'The largest contributor was an $800.00 increase in dining spending.');
  eq(two([100000, { Dining: 50000 }], [0, { Dining: 50000 }]).headline, 'You kept $500.00 more than you spent, compared with a shortfall of $500.00 in Jan 2026.');
  eq(two([100000, { Dining: 50010, Fuel: 990 }], [100000, { Dining: 60000, Fuel: 100 }]).reason, 'The largest contributor was a $99.90 decrease in dining spending.');
});
test('Summary: tiny changes are neutral', () => {
  const s = two([400000, { Rent: 100000, Fuel: 20000 }], [300000, { Rent: 1000, Fuel: 20000 }]);
  eq([s.direction, s.headline, s.reason], [0, 'Your surplus was about the same as in Jan 2026, at $2,800.00.', 'Higher income was balanced by higher rent spending.']);
  eq([N.isNegligible({ cents: 99, ratio: null }), N.isNegligible({ cents: 2400, ratio: 0.2 }), N.isNegligible({ cents: 2400, ratio: 0.002 }), N.isNegligible({ cents: -543400, ratio: 0.001 })], [true, false, true, false]);
});
test('Summary: the effects always add up to the change in surplus', () => {
  for (let m = 1; m < 12; m++) {
    const r = (k) => { const s = `2026-${String(k).padStart(2, '0')}-01`; return { from: s, to: D.endOfMonth(s) }; }, c = N.comparePeriods(sb, r(m + 1), r(m));
    eq(c.now.income - c.before.income - tot(c.categories, 'delta'), c.delta, `month ${m}`);
    if (/undefined|NaN|null/.test(Object.values(N.explainSurplus(c, 'x')).join(' '))) throw new Error('gap in the sentence');
  }
});
test('Dates: periods are described briefly', () => {
  const p = (from, to) => D.formatPeriod({ from, to }, '2026-12-22');
  eq([p('2026-11-01', '2026-11-22'), p('2026-11-01', '2026-11-30'), p('2026-10-01', '2026-12-22'), p('2025-11-01', '2025-11-22'), p('2025-12-30', '2026-01-03'), p('2026-12-01', '2026-12-01')],
    ['Nov 1 to 22', 'Nov 2026', 'Oct 1 to Dec 22', 'Nov 1 to 22, 2025', 'Dec 30, 2025 to Jan 3, 2026', 'Dec 1']);
});

test('Entries that will not move the balance today say why', () => {
  const b = book([acct('c', 'chequing', 1000, { opening_date: '2026-12-10' }), acct('s', 'savings')], [tx('c', '2026-12-24', 305305, 'income'), tx('c', '2026-12-28', -5305, 'expense'), tx('c', '2026-12-23', 100, 'income')], { snapshots: [snap('s', '2026-12-20', 500)] });
  const why = (id, d) => { const r = F.uncountedReason(b, { account_id: id, txn_date: d }, '2026-12-23'); return r && [r.kind, r.date]; };
  eq([why('c', '2026-12-24'), why('c', '2026-12-23'), why('c', '2026-12-09'), why('s', '2026-12-20'), why('s', '2026-12-21'), why('', '2026-12-24')], [['future', '2026-12-24'], null, ['opening', '2026-12-10'], ['snapshot', '2026-12-20'], null, null]);
  eq([...F.upcomingByAccount(b, '2026-12-23')], [['c', { cents: 300000, count: 2, next: '2026-12-24' }]]);
  eq([b.balance('c', '2026-12-23'), b.balance('c', '2026-12-24')], [1100, 306405]);
});

/* ---------- spending patterns ---------- */
const catsP = [{ id: 'food', name: 'Food', parent_id: null }, { id: 'cafe', name: 'Coffee', parent_id: 'food' }, { id: 'home', name: 'Home', parent_id: null, is_fixed: true, is_recurring: true }];
const buy = (d, who, cents, category_id = 'food', extra = {}) => tx('v', d, -cents, 'expense', { merchant: who, category_id, ...extra });
const shop = (list) => book([acct('v', 'credit_card'), acct('c', 'chequing')], list, { categories: catsP });
test('Patterns: merchants, classifications and month comparisons add up to total expenses', () => {
  for (const [from, to] of [['2026-12-01', '2026-12-22'], ['2025-11-01', '2026-12-22']]) {
    const all = F.flows(sb, from, to).expenses;
    eq(tot(P.merchants(sb, from, to)), all, 'merchants');
    for (const s of P.classSplit(sb, from, to)) eq(s.yesCents + s.noCents + s.unsetCents, all, s.key);
    const w = P.rotationSpending(sb, sample.rotation, from, to); eq([w.work.cents + w.off.cents, w.work.days + w.off.days, tot(w.categories, 'work') + tot(w.categories, 'off')], [all, D.diffDays(from, to) + 1, all]);
  }
  const m = P.compareMonth(sb, '2026-12', '2026-12-22');
  eq([m.cur, m.month, m.year], [{ from: '2026-12-01', to: '2026-12-22' }, { from: '2026-11-01', to: '2026-11-22' }, { from: '2025-12-01', to: '2025-12-22' }]);
  for (const k of ['now', 'month', 'year']) eq(tot(m.rows, k), m.total[k], k);
  eq([P.compareMonth(sb, '2026-02', '2026-12-22').cur.to, P.compareMonth(sb, '2026-02', '2026-12-22').year], ['2026-02-28', null]);
});
test('Patterns: merchant names differing only in punctuation are one merchant, and refunds reduce it', () => {
  const m = P.merchants(shop([buy('2026-01-02', 'Joe’s Café', 1000), buy('2026-01-09', 'JOE S CAFE', 3000), tx('v', '2026-01-10', 500, 'refund', { merchant: 'Joe’s Cafe' })]), '2026-01-01', '2026-01-31');
  eq([m.length, m[0].cents, m[0].count, m[0].average], [1, 3500, 2, 2000]);
});
test('Recurring: finds steady bills, and leaves groceries, fuel and coffee alone', () => {
  const r = P.recurring(sb, '2026-12-22'), names = r.map((x) => x.name).sort();
  eq(names, ['City Power & Gas', 'Foothills Insurance', 'Iron Room Gym', 'Northline Mobile', 'Prairie Property Management', 'Streambox']);
  eq(r.every((x) => x.cadence === 'monthly' && x.status === 'active' && x.next > '2026-12-22'), true); eq(r.find((x) => x.name === 'Streambox').next, '2027-01-09');
  eq(P.recurring(sb, '2026-12-22', ['STREAMBOX']).length, 5);
});
test('Recurring: price changes, late and stopped bills, month ends and other rhythms', () => {
  const run = (dates, c, now, who = 'Bill') => P.recurring(shop(dates.map((d, i) => buy(d, who, Array.isArray(c) ? c[i] : c))), now)[0];
  const up = run(['2026-01-05', '2026-02-05', '2026-03-05', '2026-04-05'], [1000, 1000, 1000, 1300], '2026-04-10'); eq([up.was, up.expected, up.perYear, up.next], [1000, 1300, 15600, '2026-05-05']);
  eq(run(['2026-01-05', '2026-02-05', '2026-03-05'], 1000, '2026-04-13').status, 'late'); eq(run(['2026-01-05', '2026-02-05', '2026-03-05'], 1000, '2026-05-01').status, 'stopped');
  eq(run(['2025-12-31', '2026-01-31', '2026-02-28'], 1000, '2026-03-02').next, '2026-03-31');
  eq(run(['2026-01-01', '2026-02-02', '2026-02-28'], 1000, '2026-03-02').next, '2026-04-02', 'paid early');
  eq(run(['2026-01-02', '2026-01-16', '2026-01-30', '2026-02-13'], 1000, '2026-02-14').cadence, 'biweekly'); eq(run(['2025-03-01', '2026-03-02'], 9900, '2026-03-05').cadence, 'yearly');
  eq(run(['2026-01-05', '2026-01-09', '2026-02-20'], 1000, '2026-03-01') ?? null, null); eq(run(['2026-01-05', '2026-02-05'], 1000, '2026-02-10') ?? null, null, 'twice is not a pattern');
  const two = P.recurring(shop([1, 2, 3, 4].flatMap((m) => [buy(`2026-0${m}-03`, 'App Shop', 499), buy(`2026-0${m}-17`, 'App Shop', 1999)])), '2026-04-20'); eq(two.map((x) => x.expected).sort((a, b) => a - b), [499, 1999]);
});
test('Unusual: flags a big purchase, a double charge and a category outlier, once each', () => {
  const base = [1, 2, 3, 4, 5, 6].map((k) => buy(`2026-01-0${k}`, 'Grocer', 5000 + k * 100)), more = ['A', 'B', 'C'].map((n, k) => buy(`2026-01-1${k}`, n, 4000));
  const b = shop([...base, ...more, buy('2026-02-01', 'Grocer', 20000), buy('2026-02-03', 'Tools', 3000), buy('2026-02-04', 'Tools', 3000), buy('2026-02-10', 'New Place', 40000), buy('2026-02-12', 'Grocer', 5600)]);
  const u = P.unusual(b, '2026-02-01', '2026-02-28'); eq(u.map((x) => [x.t.merchant, x.kind]), [['New Place', 'category'], ['Grocer', 'merchant'], ['Tools', 'twice']]);
  eq(P.unusual(b, '2026-02-01', '2026-02-28', [u[0].t.id]).length, 2); eq(P.unusual(shop([buy('2026-02-01', 'X', 900000)]), '2026-02-01', '2026-02-28'), [], 'no history, no claim');
});
test('Expected: your own amount wins, otherwise the median of finished months', () => {
  const b = shop([['2026-01-02', 100], ['2026-02-02', 300], ['2026-03-02', 200], ['2026-04-02', 150], ['2026-04-20', 999]].map(([d, c]) => buy(d, 'x', c)));
  const e = P.expectedMonth(b, '2026-04', {}, '2026-04-10'); eq([e.months, e.running, e.expected, e.actual, e.usualByNow], [3, true, 200, 150, 200]);
  const o = P.expectedMonth(b, '2026-04', { food: 500, home: 0, gone: 7 }, '2026-04-30'); eq([o.expected, o.actual, o.rows.map((r) => [r.id, r.set])], [500, 1149, [['food', true], ['home', true]]]);
  eq(P.expectedMonth(b, '2026-01', {}, '2026-04-10').expected, null);
  const s = P.expectedMonth(sb, '2026-12', {}, '2026-12-22'); eq([s.actual, s.months], [F.flows(sb, '2026-12-01', '2026-12-22').expenses, 6]);
});
test('Rotation: the cycle runs both ways from its start, and averages count quiet days', () => {
  const r = { start: '2026-03-08', on: 7, off: 7 }; eq(['2026-03-08', '2026-03-14', '2026-03-15', '2026-03-21', '2026-03-22', '2026-03-07', '2026-02-28', '2026-02-22'].map((d) => P.isWorkDay(r, d)), [true, true, false, false, true, false, true, true]);
  const w = P.rotationSpending(shop([buy('2026-03-08', 'x', 700), buy('2026-03-15', 'x', 1400), buy('2026-03-16', 'x', 1400)]), r, '2026-03-08', '2026-04-04'); eq([w.work.perDay, w.off.perDay, w.off.count, w.enough], [50, 200, 2, true]);
  eq([P.isRotation(null), P.isRotation({ start: '', on: 7, off: 7 }), P.isRotation({ start: '2026-01-01', on: 0, off: 7 }), P.isRotation(r)], [false, false, false, true]);
});
test('Payday: averages complete pay periods only', () => {
  const pays = ['2026-01-02', '2026-01-16', '2026-01-30', '2026-02-13', '2026-02-27'], b = shop([...pays.map((d) => tx('c', d, 100000, 'income', { income_source_id: 'j' })), ...pays.slice(0, 4).map((d) => buy(D.addDays(d, 1), 'x', 3000)), buy('2026-02-28', 'x', 99900)]);
  const p = P.paydayPattern(b, [{ id: 'j', schedule: 'biweekly' }], '2026-01-01', '2026-02-28'); eq([p.periods, p.length, p.days[1].cents, p.early, p.later], [4, 14, 3000, 1000, 0]);
  eq(P.paydayPattern(b, [{ id: 'j', schedule: 'biweekly' }], '2026-02-01', '2026-02-28').days, []); eq(P.paydays(b, [{ id: 'j', schedule: 'irregular' }], '2026-12-31'), []);
});
test('Calendar: shading splits spending days evenly', () => { const s = P.heatSteps([0, 100, 200, 300, 400, 500000]); eq([0, 100, 200, 500000].map((v) => P.heatLevel(v, s)), [0, 1, 2, 5]); eq([P.heatSteps([5, 6]), P.heatLevel(5, null)], [null, 3]); });
test('Patterns: an empty book breaks nothing', () => {
  const b = book([]); eq([P.recurring(b, '2026-01-01'), P.unusual(b, '2026-01-01', '2026-01-31'), P.merchants(b, '2026-01-01', '2026-01-31'), P.compareMonth(b, '2026-01', '2026-01-31').rows, P.expectedMonth(b, '2026-01', {}, '2026-01-31').rows, P.paydayPattern(b, [], '2026-01-01', '2026-01-31').days], [[], [], [], [], [], []]);
});

/* ---------- markup ---------- */
// Chrome accepts width="2"height="2" in a template; Safari refuses to draw it, which blanked the app on iPhones.
const glued = /="[^"$\n]*"[\w-]+|=\$\{[^{}`\n]*\}[\w-]+/;
const files = ['app', 'ui', 'charts', ...['accounts', 'dashboard', 'import', 'income', 'expenses', 'analytics', 'settings', 'sheets', 'transactions', 'txn-editor', 'txn-row'].map((f) => `pages/${f}`)];
const sources = await Promise.all(files.map(async (f) => { const r = await fetch(`../js/${f}.js`, { cache: 'no-store' }); return r.ok ? r.text() : null; }));
test('Markup: there is a space between every pair of attributes', () => {
  eq([glued.test('a="2"b="3"'), glued.test('a=${x}b="3"'), glued.test('a="2" b=${x} c="3"')], [true, true, false]);
  sources.forEach((text, i) => { if (!text) throw new Error(`could not read ${files[i]}.js`); eq(text.match(glued)?.[0] ?? null, null, files[i]); });
});

export default results;
