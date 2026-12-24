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
| `js/core/schedule.js` | Entries that repeat on a schedule: due dates, and the transactions they become |
| `js/core/goals.js` | Progress toward goals, and how much of each account is set aside |
| `js/core/receipt.js`, `js/ocr.js`, `js/ocr-worker.js` | Reading a receipt photo on the device, and finding the store, date and total in it |
| `js/core/theme.js` | Your own colours, and the readable shades that go with them |
| `js/core/entry.js` | Form to transaction rows, and back |
| `js/core/importer.js` | CSV reading, column detection, rules, duplicate detection |
| `js/core/seed.js` | Starting categories and sample data |
| `js/start.js` | Starts the app, and recovers when a device has a mix of old and new files after an update |
| `js/backend.js` | Sign-in and database access (live, and in-memory preview) |
| `js/store.js` | Loaded data, and the only functions that change it |
| `js/ui.js`, `js/charts.js`, `css/app.css` | Design system |
| `js/pages/` | One file per page, plus `sheets.js` (the detail views), `schedules.js` (the repeating entry form), `receipt.js` (the photo part of the transaction form) and `txn-row.js` (a transaction in a list) |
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

**Repeating entries.** Each becomes an ordinary transaction dated on its due date. They are recorded when the app is open, including any that came due while it was closed; nothing runs in the background. Editing or deleting a recorded entry leaves the schedule alone, and deleting a schedule leaves its entries. A schedule and its date marker are saved in one step, so two devices can't record the same one twice. A repeating loan payment is recorded in full, without splitting out interest.

**Goals.** Setting money aside is a note about an account, not a transaction. It never changes a balance, net worth, income or expenses. What is left in an account is its balance minus what unfinished goals hold there. Finishing a goal releases its money.

## Receipts

The photo is read on your own device by Tesseract, an open-source reader, and is not sent to any reading service. The reader's files (about 7 MB) come from jsDelivr the first time, are pinned to one version, and are refused if they differ by a byte. A small copy of the photo is kept in a private Supabase bucket that only the owner's login can open. It is deleted along with its transaction. Backup files do not include the photos.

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

`0002` adds goals, repeating entries and private receipt photos. Backups made before it can still be restored.

Add a new numbered file to `supabase/migrations/` rather than editing an applied one.
