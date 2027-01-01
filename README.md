# Trade Tracker

[Open Trade Tracker](https://deepaksingh74.github.io/trade-tracker/)

A browser-based trading journal for Delta Exchange Order History exports. Upload CSV files or paste spreadsheet rows, review the proposed trades, and explore daily and monthly results. No trading API, database server or broker credentials are needed.

## Run locally

Use Node.js 24 and npm. Run `npm ci`, then `npm start`. Open [Trade Tracker on port 3000](http://127.0.0.1:3000/). The development server binds to the local machine. If the port is busy, stop the previous instance.

## Keep your journal safe

- Create a journal with a unique passphrase of at least 12 characters. There is no password reset. Lock the app when finished. It locks automatically after 15 minutes of inactivity.
- The browser stores a versioned encrypted journal using Web Crypto with PBKDF2 and AES-GCM. The app runs locally in the browser. The hosting provider serves the site and can receive ordinary page requests. Use a trusted browser and site, since scripts running on the same origin can access browser storage.
- Use **Settings → Export encrypted backup**, save the dated .journal file separately and check it with **Verify backup**. Make a backup after importing, before updates and before moving to a different browser, port or site. Clearing browser data or closing a private browsing session can erase local records.
- To move from localhost to the hosted app, export on localhost first. On the hosted start screen choose **Restore encrypted backup**, enter the backup passphrase and review the dates and counts. Confirm only when ready to replace the destination journal. Your devices do not sync.
- Monthly CSV downloads and printed reports are unencrypted. Do not commit personal reports, backups or secrets.

## Import and review

Choose **Import** and upload a Delta Order History CSV or paste the header and data rows. Timestamps need an explicit UTC offset. Confirm the account, linear contract sizes and currency before saving. For unmarked amounts select the source currency. USD and INR convert at a fixed journal rate of ₹85 per USD. It is not a live exchange rate.

Orders are processed chronologically by account and contract. Zero fills are skipped. Overlapping exports use the account and order ID to avoid duplicates. Resolve conflicting orders or incomplete histories before importing. Confirm that each position starts flat or continues a saved import. Use **Undo last import** to remove the most recent batch.

Daily realized net includes partial exits and matched fees. Fees charged on the day are shown separately. The final exit counts one closed position using its lifetime net. Win rate includes breakevens in the denominator. Monthly drawdown follows cumulative realized results after each exit. Unknown stops and targets do not create realized R values. Order summaries may omit exact fill times.

## Verify and build

- `npm run lint` and `npm run typecheck` check the source.
- `npm test` runs the unit tests, including compatibility with a fictional encrypted fixture.
- `npm run test:browser` builds the app and runs isolated desktop and phone viewport checks using a locally installed Chrome.
- `npm run build` creates the static site in `dist/`. Publish only the contents of this folder. Relative assets and hash routes support a GitHub Pages project path.

Pushes to `main` run lint, tests and the production build in GitHub Actions. The deploy job publishes the built site to GitHub Pages.
