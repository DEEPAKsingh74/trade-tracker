# Trade tracker

An import-only journal for Delta Exchange Order History. Upload a monthly CSV or paste comma-separated or tab-separated data with headers. Review each local trading day or the full month. No broker connection, API key, database or backend.

**Status** — Steps 1 through 8 complete. [Trade Tracker is live on GitHub Pages](https://deepaksingh74.github.io/trade-tracker/). Earlier manual trades and capital records remain in encrypted backups for compatibility and are excluded from current reports.

## 1. Confirm how you trade

- [x] Multiple markets, units, lots and contracts. Support long and short intraday and swing trades with partial exits.
- [x] Default to INR with conversion between currencies. Preserve original imported amounts and currencies.
- [x] Accept local Delta Exchange Order History files or pasted reports. No account connection.

### Confirmed choices

- [x] Use the device time zone for daily and monthly boundaries. Preserve original timestamps and offsets when importing.
- [x] Default to INR. Use the fixed journal rate of 1 USD = ₹85 in both directions.
- [x] Exclude capital movements and manual trades from analysis.
- [x] Plan for passphrase-encrypted browser storage and encrypted file transfers. No database, live exchange connection or background sync.
- [x] When both SL and TP are missing, label planned risk to reward as assumed 1:3. Keep actual prices unknown. The ratio alone cannot determine cash risk or realized R.

## 2. Build the app shell

- [x] Initialize Git and a static React + TypeScript project with Vite. Add linting, type checks, Vitest, and production build scripts. Ignore private data, exports, and local settings.
- [x] Create responsive Daily, Monthly, Import and Settings views with an Import CSV button. Use hash navigation so refreshing a project page works on static hosting.
- [x] Design the main flow. Open on the last imported trading date or today for an empty journal, move between dates, return to today, and open a day from its month. Keep the selected symbol filter visible.
- [x] Add keyboard navigation, labeled controls, legible numbers, and explicit Wins / Losses labels.

## 3. Define records and calculations

- [x] Store accounts, instruments (market, contract, size, quantity unit, settlement currency, point value), positions and timestamped fills with stable IDs, side, executed quantity, price, charges, source, initial SL, TP, risk-to-reward source, notes and tags. Snapshot contract terms. Flag unsupported payoff types.
- [x] Validate positive sizes and valid prices. Validate initial stops against direction, allow actual exits beyond SL and leave unknown prices blank. If only one of SL or TP is provided, preserve that value and flag the missing one. Exclude missing risk from R statistics and show coverage.
- [x] Track signed quantity and weighted average cost per account and contract. Support scaling in, partial exits, full closes and reversals. Allocate entry fees proportionally, with any rounding remainder on final exit. Preserve actual fee dates for account balances.
- [x] Attribute realized P&L per exit on its local date. Count one win/loss per flat-to-flat position on final close using lifetime net. Show closed-position statistics separately from period realized P&L. Use lifetime results of positions closed in the period for expectancy and profit factor. Include all partial realizations in drawdown.
- [x] Preserve original amounts and currencies. Multiply USD by 85 for INR and divide INR by 85 for USD. Flag other currencies for review and withhold incomplete totals.
- [x] Use decimal arithmetic with a documented currency rounding rule. Calculate results from saved inputs on each change.

| Measure | Definition |
| --- | --- |
| Exposure per point | Matched quantity × size per lot or contract × point value per underlying unit |
| Gross P&L | (Exit − entry) × exposure per point for longs. Reverse the price difference for shorts |
| Net P&L | Gross P&L − total costs |
| Initial risk | Sum of absolute entry-to-initial-stop distances × respective entry exposures, excluding costs |
| R multiple | Net P&L ÷ initial risk |
| Win / loss / breakeven | Positive / negative / zero net P&L at reporting precision |
| Win rate / loss rate | Wins / closed trades and losses / closed trades, each as a percentage. Breakevens stay in the denominator |
| Total gains / total losses | Sum of positive net results and absolute sum of negative net results |
| Profit factor | Total gains ÷ total losses |
| Expectancy | Lifetime net of closed trades ÷ closed trades |
| Maximum drawdown | Largest decline from a prior peak in cumulative realized net P&L including partial exits, starting at zero within the selected period |

- [x] Show “—” with an explanation for undefined ratios. Sort by exit time with a stable tie-breaker for drawdown and streaks. Breakevens end a streak.
- [x] Verify a long from 100 to 110 with SL 95, quantity 2, point value 1 and costs 2 gives +18 net and +1.8R. A short from 100 to 105 with SL 105, quantity 2 and no costs gives −10 and −1R. Add a breakeven and expect +8 total, 33.33% wins, and 1.8 profit factor.

### Calculation conventions

- [x] Input amounts remain decimal strings in the original currency. Calculations use 48 significant digits. Round each closed position’s lifetime result to two reporting-currency decimals, half away from zero, for outcome counts, gains, losses, profit factor and expectancy. Round balances and realized totals only for display. Partial fee allocations truncate at 18 decimal places and carry the remainder forward.
- [x] Process timestamps in absolute order, then by event ID. Group by device-local date.
- [x] Only linear instruments with known INR or USD settlement are supported. Unknown sides, units, capital event types and unsupported currencies block calculation for review. No guessed prices, unsupported FX conversions or inferred cash risk.

### 3a. Currency controls

- [x] Detect USD and INR from labeled columns, a Currency field or marked amounts. Require the source currency for unmarked rows. Never infer it from the contract symbol. Block conflicting units within an order.
- [x] Use ₹85 per USD when matching positions across monthly files. Keep source units in encrypted storage. Switching the display currency leaves original fills intact.

## 4. Save and recover the journal

- [x] Keep a versioned journal in browser localStorage. Use a reviewed encryption implementation with authenticated encryption and passphrase-based key derivation. Persist only encrypted journal content and required encryption metadata. Keep the passphrase out of storage and logs.
- [x] Add create, unlock, lock, and inactivity lock. Explain that forgotten passphrases cannot be reset. Keep decrypted data in memory only while unlocked.
- [x] Detect blocked storage, full storage, conflicting tabs, invalid data, and unsupported versions. Preserve previous data on failure and clearly mark unsaved edits.
- [x] Export a dated encrypted backup covering fills, import IDs, capital events, conversion settings, trades and settings. Show the last requested export date and remind after changes and at month-end. Explain private browsing, clearing site data, and changing devices or domains.
- [x] Restore a backup by validating and previewing dates and counts before replacement. Offer to export the current journal first and require explicit confirmation. Never overwrite on a wrong passphrase or invalid file.
- [x] Test a full round trip in a fresh browser profile, including settings, notes, open trades, and identical report totals. Store backups separately from the browser and outside the repository.

### Local journal and recovery

- [x] Use HTTPS or localhost with browser storage, Web Crypto and Web Locks enabled. Create a journal with a unique passphrase of at least 12 characters. Keep the passphrase separately. No reset or recovery service exists.
- [x] Version 1 uses browser Web Crypto with PBKDF2-HMAC-SHA-256 (600,000 iterations and a random 16-byte salt) and AES-256-GCM with a fresh 12-byte IV per encryption. Only ciphertext and envelope metadata go into localStorage. Lock manually or after 15 minutes of inactivity. Unsubmitted drafts are discarded.
- [x] Use Settings → Export encrypted backup. Verify the dated .journal file reached a separate location outside the repository. The displayed time records the download request. The browser cannot confirm that you kept the file.
- [x] Use Settings → Verify backup to check the saved file and its passphrase locally. Verification compares the journal, import IDs and settings without writing to storage. A valid but different file may be an older backup.
- [x] Restore from the start screen or Settings. Enter the backup passphrase and check dates, counts and reporting currency. Export the current copy before confirming replacement. The restored journal uses the backup passphrase.
- [x] Verification used fictional data in isolated Chrome profiles. Checked read-only verification with matching and different files, replacement, fresh restore, open positions, account totals, notes, import IDs, settings, manual and idle lock, full storage and competing writes. Unit tests also cover invalid records, unsupported versions, damaged files and wrong passphrases.

## 5. Review a day

- [x] Select a calendar day or choose Review last day after an import. Show entries, exits, carried positions and remaining quantities at day-end.
- [x] Show closed counts, wins, losses, breakevens, win rate, gains, losses, fees and realized net. Filter by symbol or direction.
- [x] Review imported orders as read-only data. Use Undo last import and reimport a corrected report when needed.

### 5a. Delta CSV workflow

- [x] Inspect sample schema. Closed orders can have zero fills. Use Filled/Remaining and Exec.Price, never requested quantity or status alone.
- [x] Validate against the sample privately. Check the order count, unfilled rows, executed orders, closed positions and remaining quantities. Keep the actual export outside the project.
- [x] Preview local file in memory. Parse quoted CSV, validate headers and numeric fields, preserve time offsets, sort chronologically and group by account and contract. Assume flat only when confirmed.
- [x] Sum exchange Net P&L across entries and exits. Reconcile Realised P&L and Trading Fees without subtracting fees twice. Keep Cashflow separate. Confirm currency and price units before conversion. Stop Price alone cannot establish original SL.
- [x] Handle incomplete histories, conflicting timestamps, reversals, changed orders and overlapping exports. Match prior positions, deduplicate by account and Order ID, and request review for uncertain matches. Order summaries may lack individual fill times.
- [x] Show ignored rows, errors, open quantities and proposed trades before confirmation. Commit atomically with undo and preserve manual notes. Never upload or commit source files.
- [x] Test synthetic partial fills across months, duplicate files, malformed rows, cancellations and open positions. Verify sample in memory without adding personal records to Git.
- [x] Test a position opened in one month and closed in two parts across two months. Verify each exit contributes only its own realized result, all fees are counted once and the trade counts once in the final month.

Choose **Import → Upload file** or **Paste data**. Confirm source units and quantities before saving. BTCUSD and XAUTUSD default to 0.001 units per contract based on the sample. Check the terms for each file. Only linear contracts are supported.

The importer matches existing Delta positions within the selected account. It blocks conflicting orders, simultaneous fills in a contract and unreconciled P&L. Order summaries cannot establish individual execution times or an original SL. Review the starting positions before confirming. **Undo last import** removes the most recent batch and its order IDs, including after a reload.

## 6. Analyze a month

- [x] Add month navigation and a calendar with daily net P&L and closed counts. Distinguish no trades from a zero result. Select a date to inspect its trades.
- [x] Calculate monthly totals from individual closed trades using the same rules as Daily. Include daily summary measures, loss rate, average win and loss, largest win and loss, expectancy, profit factor, average R, and total R.
- [x] Show cumulative realized P&L, maximum drawdown, longest winning and losing streaks, profitable and losing days, flat days with exits, and best and worst days.
- [x] Compare symbols and directions by trade count, win rate, fees, net P&L, and average R. Let users drill into the underlying trades. Apply filters consistently across summaries, charts, and tables.
- [x] Make past months available on demand without a scheduled job. Label the current month as month-to-date. Add a printable monthly report and optional plaintext CSV export with a privacy warning and spreadsheet formula protection.

Open **Monthly** to choose a month. Select a calendar day or fill date to review the filtered daily journal. Select a symbol or direction to narrow the report and see its fills.

The curve shows cumulative realized net at day-end. Drawdown uses every exit, including partial exits. Win rate uses the month’s closed positions. Best and worst days consider days with exits. The current month includes records through the device-local date.

**Print** opens the browser print dialog. **Export CSV** downloads the filtered fills in plaintext after a privacy warning. Keep the CSV private. For recovery, use the encrypted backup in Settings.

## 7. Verify before release

- [x] Test the assumed 1:3 label, explicit SL and TP, only one provided and imported stops of uncertain purpose. Confirm no invented fill prices or realized R values.
- [x] Verify USD 10 converts to ₹850 and back. Test dates across device time zones and daylight saving changes.
- [x] Test short and long trades, fractional prices, multipliers, fees turning a gain into a loss, no trades, only open trades, all wins, all losses, breakevens, and drawdown from an initial loss.
- [x] Test midnight, month and year boundaries, leap days, overnight positions, edits and deletions. Reconcile monthly totals against daily totals and per-symbol totals. Verify win rate uses counts across the month.
- [x] Test mobile and desktop entry, reload, lock, recovery, failed saves, and backup compatibility after a schema update.
- [x] Bundle assets locally. Avoid analytics and third-party scripts. Render notes as text. Inspect browser network traffic and storage to verify trade data and passphrases stay off the network and out of persistent plaintext.
- [x] Run lint, type checks, tests, and production build. Test the built app at its intended URL path.

### Verification results

- Lint, type checks and production build passed. All 56 tests passed in each of Asia/Kolkata, America/New_York and Pacific/Auckland. The fictional Step 4 backup opened and survived resaving with the extended fill schema.
- The sample Delta report reconciled in memory across closed trades, including fees, daily totals, symbol totals and direction totals. No source CSV was added to the project.
- Run `npm run test:browser` with local Chrome installed to rebuild and test the production assets at the local `/trade-tracker/` path. The 1280 px and 375 px profiles passed entry, navigation, reload, restore, lock and failed-save checks. These are viewport tests in headless Chrome. The live site passed the same viewport checks. Physical phones remain untested.
- The browser run observed only 36 static GET requests for the HTML, JavaScript and CSS. Storage inspection found only the encrypted journal envelope in localStorage. An HTML-like status field rendered as text.

## 8. Release

- [x] Published the reviewed source on the public main branch. GitHub Actions deploys only the built site to GitHub Pages with HTTPS enforced.
- [x] Reviewed the hosting origin. The standard GitHub Pages project address shares its origin with other projects on the same username.github.io host. Only host trusted projects on that origin.
- [x] Verified the live build with fictional data at desktop and phone widths, including file import, paste, navigation, encrypted saving, reload, restore, lock and failed saves. [Deployment run](https://github.com/DEEPAKsingh74/trade-tracker/actions/runs/53161066213).
- [x] Documented setup, calculations, backup routine and restore procedure in README. Export a separate encrypted backup before moving from localhost or upgrading. Local storage does not follow a change of address.

## Hosting and storage references

- [GitHub Pages availability and static hosting](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
- [GitHub Pages HTTPS and public visibility](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https)
- [MDN localStorage scope and persistence](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)
- [OWASP browser storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#storage-apis)
