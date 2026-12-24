# Stat Trax

A private, single-user financial intelligence app. It is a static site: no build step and nothing to install. Data lives in Supabase and is readable only by the owner's login.

## Run it

- **On the web:** put this folder's contents at the root of any static host, such as GitHub Pages.
- **On a Windows computer:** right-click `serve.ps1` and choose *Run with PowerShell*, then open http://localhost:3000. It uses only what ships with Windows.

Opening `index.html` directly from disk does not work, because browsers block modules on `file://`.

"Preview with sample data" on the sign-in page runs the whole app on fictional data in memory, without a login.

## Supabase settings to check

1. **Authentication > Sign In / Providers:** turn off *Allow new users to sign up*. The database already refuses everyone but the owner; this stops strangers from creating logins at all.
2. **Authentication > URL Configuration:** set *Site URL* to the app's address, and add it to *Redirect URLs*, or password-reset links will go to `localhost`.

## Layout

| Path | What it holds |
|---|---|
| `js/core/finance.js` | Every financial definition. Pages never do their own sums. |
| `js/core/money.js`, `dates.js` | Exact cents, exact calendar dates, period comparisons |
| `js/core/insights.js` | What each summary figure means, and the written change summaries |
| `js/core/patterns.js` | Merchants, repeating bills, unusual purchases, expected amounts, work rotation and paydays |
| `js/core/entry.js` | Form to transaction rows, and back |
| `js/core/importer.js` | CSV reading, column detection, rules, duplicate detection |
| `js/core/seed.js` | Starting categories and sample data |
| `js/start.js` | Starts the app, and recovers when a device has a mix of old and new files after an update |
| `js/backend.js` | Sign-in and database access (live, and in-memory preview) |
| `js/store.js` | Loaded data, and the only functions that change it |
| `js/ui.js`, `js/charts.js`, `css/app.css` | Design system |
| `js/pages/` | One file per page, plus `sheets.js` (the detail views) and `txn-row.js` (a transaction in a list) |
| `CHANGELOG.md` | What changed, what was fixed, and decisions made |
| `supabase/migrations/` | Database structure, in order |
| `sw.js` | Clears the previous app's offline copy from devices that used it. Keep it. |
| `tests/` | Open `/tests/index.html` to run them |

## Accounting rules

Amounts are whole cents, signed by their effect on the account. Liability balances are negative, so net worth is the sum of all balances.

| Measure | Definition |
|---|---|
| Income | Income transactions, plus interest earned on assets. Net pay only; gross and deductions are kept for reference. |
| Expenses | Expenses, minus refunds, plus interest charged |
| Surplus, savings rate | Income minus expenses; surplus divided by income |
| Never income or expense | Transfers, card and loan repayments, investment contributions, balance adjustments, opening balances, market value changes |
| Loan payment | The loan receives the full payment and a separate interest charge. Interest is an expense; principal reduces the debt. |
| Accessible wealth | Readily accessible cash plus accessible investments |
| Liquid net worth | Accessible wealth minus debts marked to count against it (all except mortgages by default) |

**Balances.** An account starts at its opening balance at the start of its opening date, and transactions from that day are added. A balance update is the true balance at the end of its day. The balance is set to it, and any amount the transactions don't explain is recorded as a market change or an unexplained difference. Transactions on or before that day are already inside it, so they can't be counted twice.

## Spending patterns

Each of these is a fixed rule. No AI service is involved.

| Pattern | Rule |
|---|---|
| Expected amount | The amount you set for a category, or else the median of up to six finished months before |
| Repeating bill | The same merchant at a steady weekly to yearly interval, at least three times (twice for yearly), with four in five amounts within 35% of the median. Transactions marked recurring skip the amount test. |
| Late, stopped | Past the expected date by a few days, or by more than half the interval |
| Charged twice | Same merchant, amount and account within two days, $20 or more |
| Unusual purchase | Well above your median at that merchant (five or more earlier purchases), or for that category (eight or more) |
| Month comparison | A month in progress is compared up to the same day of the other month |
| Work and time off | Average per day, counting days without spending. Needs two stretches of each. |
| After payday | Average per day over at least three complete pay periods |

## Database changes

Add a new numbered file to `supabase/migrations/` rather than editing an applied one.
