# Volatility desk and journal

A single-page app for Hyperliquid perps: ATR, ADR and session ranges for each market, a scanner for breakout rules (which failed their 2021-2023 test, see `backtest/plan-2021-2023.md`), a trade journal that records every stop as a percentage of 5-day ADR, and a review page.

Everything is in `index.html`, with no build step. Open it in a browser, or serve it with GitHub Pages from the root of `main`.

Prices come from Hyperliquid's public API. Trades are kept in the browser's local storage and are never sent anywhere or stored in this repository. Do not commit journal backups here.

## Backtest

`backtest/fetch.js` downloads 4-hour candles into `data/` under the current folder. `node backtest/run.js <that folder>` runs the breakout rules with the same functions the app uses and writes `result.json`, which is pasted into `index.html` between the `BACKTEST` marks.
