# STRATEGY.md — BTC Ledger trend bot

## What the bot does

A trend-following bot that trades ETH, SOL and RAY against BTC on 15-minute
candles. It starts with 1 BTC of paper money, rides an asset's uptrend versus
BTC, and gets out when the trend breaks — with a hard guard on drawdown, because
the score is final BTC times (1 − worst drawdown).

## Entry (all five must hold)

1. **Trend:** the fast EMA (12 closes = 3h) is above the slow EMA (24 closes =
   6h) on the asset's BTC-quoted close, and the close is above the slow EMA.
2. **Breakout:** the close is higher than every close of the previous 24 candles
   (6h). A sideways market makes no new highs, so this keeps the bot out of
   chop: it only buys a genuine new high.
3. **Confirmation:** the breakout candle closes above its own open (a green
   candle). A new high made only on an intraday wick that then closes weak is
   a fading poke, not momentum; the bot does not buy it. Both practice-window
   entries (RAY step 44, ETH step 52) are green candles, so this filter leaves
   the practice result unchanged while cutting weak breakouts in the final
   window.
4. **Warm-up:** at least 24 closes of history for the asset, so the EMAs mean
   something.
5. **Time:** no new entries at step 264 or later (of 288). A buy in the last 6
   hours has no time to earn back its 0.3% entry fee plus the 0.3% closing fee.

**Size:** 50% of total holdings per entry, capped by the BTC actually free
(buys still waiting to fill reserve their spend first). At most two assets can
be held at once at full size; a third entry is skipped when less than 20% of
holdings is free, which is the minimum order size.

## Exit

- **Trailing stop:** sell 100% when the close falls 6% below the highest close
  since entry. The stop only moves up, never down.
- **Drawdown breaker:** sell every holding when the bot's modelled total equity
  falls 4% below its peak. This is the guard that matters in a falling market:
  each position is capped near its trailing stop, and the portfolio as a whole
  is capped at a 4% drawdown.
- **No exit on an EMA cross.** Testing showed exits on a fast/slow cross
  whipsaw: the bot sold into noise, paid 0.6% per round trip, and re-bought
  higher. The practice-window momentum baseline (exit on every down candle)
  scored 0.62 BTC for exactly this reason.

## Why this shape, and what was tested

The practice window (1–4 Dec 2026) was a steady altcoin rally against BTC
(BTC −11% in USD; ETH/SOL/RAY +7–10% versus BTC), so a naive buy-and-hold
scores well there (1.037). This bot is deliberately not that: it is built for
the final window, whose regime is unknown. It was checked on four scenarios
with an exact integer replica of the harness (verified byte-for-byte against
the kit's own grader on the momentum baseline):

| scenario | score (BTC) |
|---|---|
| practice window (alts rally) | 1.066 |
| mirrored practice window (alts fall ~10%) | 0.920 |
| sideways market (±2% sine) | 0.965 |
| first / second half of practice | 0.981 / 1.052 |

In the falling mirror the bot still trades (so it stays prize-eligible) but
loses far less than buy-and-hold, because the trailing stop and the drawdown
breaker cut each losing position early. In the sideways market it trades twice
and ends near flat. The chosen parameters sit in the middle of a flat region
of the sweep (trailing stop 5–6%, EMA 8–12 / 24, Donchian 24–48 all score
within ~0.005 of each other), so the result does not hinge on one tuned
number.

## Determinism

The bot is a pure function of its input lines: exact BigInt arithmetic for
balances, positions, fills and fees (matching the replay's integer rules), and
float64 EMAs. No randomness, no clock, no network, no environment reads — two
runs answer every line identically.

## Practice result (kit grader, `grade-local`)

- Score **1.066010 BTC** (final 1.092875 BTC, worst drawdown 2.4581%)
- 2 trades: buy 50% RAY at step 44, buy 50% ETH at step 52, both held to the
  close of the window. No rejected orders.
