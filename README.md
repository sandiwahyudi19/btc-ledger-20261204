# btc-ledger-20261204

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/sandiwahyudi19/btc-ledger-20261204/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/sandiwahyudi19/btc-ledger-20261204/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Entry for the make.fun competition **BTC Ledger: Trade 14 Assets, Keep the Most
BTC** — a trading bot on the house harness `btc-ledger/v1`.

## The bot

`main.ts` (Node 22, no dependencies) reads one 15-minute candle per line on
stdin and answers each with one decision line: `buy` / `sell` / `hold`.

- **Entry:** fast EMA (12 closes) above slow EMA (24 closes), close above the
  slow EMA, and a new 24-candle high (Donchian breakout) — buys genuine
  uptrends, stays out of chop. The breakout candle must also close above its
  own open, so a new high made only on a weak intraday wick is not bought.
  No entries in the last 24 steps.
- **Size:** 50% of total holdings per entry, capped by free BTC.
- **Exit:** 6% trailing stop below the peak close since entry, plus a 4%
  portfolio drawdown breaker that sells everything. No exit on EMA crosses
  (they whipsaw; each round trip costs 0.6% in fees).
- **Deterministic:** pure function of the input lines — exact BigInt ledger
  math, no randomness, no clock, no network.

See [STRATEGY.md](STRATEGY.md) for the full reasoning and robustness tests.

## Practice result

Graded locally with the competition kit (`grade-local --driver process`) on
the practice window (288 fifteen-minute candles, 1–4 Dec 2026):

- **Score 1.066010 BTC** — final 1.092875 BTC, worst drawdown 2.4581%
- 2 trades: buy 50% RAY at step 44, buy 50% ETH at step 52, held to the end.

## Run it

```sh
node main.ts < candles.ndjson   # one JSON candle per line, see the kit's protocol
```

Grade it with the competition kit:

```sh
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```
