# Changes

## Goals, repeating entries, receipts and colours (December 2026)

Database change: `supabase/migrations/0002_goals_recurring_receipts.sql`. It only adds; existing records are untouched.

### New

- **Repeating entries.** Rent, bills, pay and transfers are recorded on their date. Set one up under Expenses, under Income, or with *Repeats* when adding a transaction. A bill the app has noticed can be switched over with *Record it for me*.
- **Add expense** button on the Expenses page.
- **Goals.** Set money aside from any account, or while recording pay. Each goal shows which accounts its money is in, and each account shows how much is set aside and how much is left.
- **Receipts.** Take or choose a photo and the store, date and total are filled in to check. The photo stays with the transaction.
- **Colours.** Settings has a colour picker for the background, the sidebar and each colour in use, with a way back to the defaults. Text and borders adjust to stay readable.

### Known limits

- Repeating entries are recorded when the app is next opened, not while it is closed.
- A receipt that is crumpled, faded or handwritten may not be read. Anything that can't be found is left empty.
- Backup files don't include receipt photos.
- Net Worth, Forecasting and Reports are still in development.

## Phase 2: spending analytics (December 2026)

No database change. New preferences (work rotation, expected amounts, dismissed items) are kept with your other settings and are part of the backup.

### New

- **Expenses page.** Spending by category and by kind, expected against actual for each month, every merchant, and repeating bills with their next date, price changes and yearly cost.
- **Analytics page.** Purchases that stand out, any month against the month before or the same month last year, a calendar shaded by daily spending, spending at work against time off, and spending after each payday.
- **Work rotation.** Any number of days on and off, counted from the first day of one work stretch.
- Each part says so when there isn't enough history, instead of guessing. The rules are listed in the README.

### Fixed

- The message shown after deleting could be squeezed into a tall, narrow line on iPhones. Messages and phone dialogs now have a set width.
- An app left open overnight kept using the day before, so money due that day still looked upcoming.
- Transactions on the same day were listed in no particular order. The latest entered is now first.
- An account with balance updates but no transactions could be switched between asset and debt, which would have reversed its balances.
- Changing the merchant while adding a transaction could leave the first merchant's category selected.
- Choosing a file that isn't a backup could fail without a message.

### Known limits

- Net Worth, Goals, Forecasting and Reports were still in development.

## Phase 1.5: interface refinement (December 2026)

No database change. Sign-in, saving and loading code is the same as in Phase 1.

### New

- Colour has one meaning everywhere: blue for actions, teal for accessible money, green for income, coral for expenses and debt, purple for investments and net worth, amber for restricted money and warnings.
- Overview is split into Wealth, Cash flow, Spending and Recent activity. Each says whether it shows balances today or a period.
- Every summary figure opens its meaning, its calculation, its history, and the accounts or transactions behind it.
- A written summary of what changed, calculated from the same figures as the comparison table. No AI service is involved.
- Phones have a bottom navigation bar, sheets that open from the bottom, and lists in place of wide tables.
- Accounts are in collapsible groups, and each account shows how its balance was worked out.
- Charts have a table view, and incomplete months are faded. Daily spending can be filtered, and says what it is hiding.

### Fixed

- Monthly averages were divided by partial and empty months. They now use complete months only.
- Archived accounts counted in group totals but weren't listed, so groups didn't add up. The archived amount is now stated.
- A custom date range with a blank or reversed date silently showed this month.
- A custom range of whole months was compared with a period of different length. It now compares with the same number of whole months.
- Refunds could pull the daily spending chart below zero. Refunds are now shown separately.
- Long charts repeated month names without a year.
- The comparison table on Overview ignored the selected date range.
- "Card and loan payments" included loan principal that was also listed on its own line. Card payments and loan principal are now separate.
- Tables could be cut off, or make the page scroll sideways, on phones and tablets.
- An entry dated after today was saved but left out of balances and Overview without a word. It is now marked "Upcoming", shown on its account, and the form says when it will count. The form also says when an entry is before an account's opening date, or already inside a balance you entered.
- The app showed only a black screen on iPhones. The logo had a missing space in its code, which Safari refuses to draw.
- Just after an update, a device holding a mix of old and new files showed a blank screen. The app now fetches fresh files and restarts, or explains what is wrong.

### Decisions

- **Financial definitions are unchanged.** The measures in the README still apply.
- **FHSA stays under accessible investments.** The money can be withdrawn before retirement, but a withdrawal that isn't for a qualifying home is taxed. The account now carries a "withdrawal conditions" note. The grouping can be changed on any account.
- **Expense bars are striped beside income bars**, because green and coral are hard to tell apart with some kinds of colour blindness.
- **Changes too small to matter are shown in grey** rather than as good or bad. The exact figures stay in the table.

### Known limits

- The app needs a connection. It does not work offline.
- Changes made on another device appear after a reload.
