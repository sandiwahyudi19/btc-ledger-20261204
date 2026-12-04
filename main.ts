// BTC Ledger trend bot: EMA trend + Donchian breakout entry, trailing-stop exit,
// portfolio drawdown breaker. One file, no imports, erasable TypeScript (node 22
// runs it as it is). Speaks agent-fun/btc-ledger/v1: one JSON candle line in on
// stdin, exactly one decision line out on stdout, in lockstep, until stdin ends.
//
// Strategy (see STRATEGY.md for the full reasoning):
//   - Per asset, a fast EMA (12 closes = 3h) and a slow EMA (24 closes = 6h) on the
//     BTC-quoted close. Enter when the fast EMA is above the slow EMA, the close is
//     above the slow EMA, and the close breaks the highest close of the previous 24
//     candles (a genuine new high, not a sideways wobble). No new entries in the last
//     24 steps (6h): a late buy has no time to earn back its 0.3% fee.
//   - Size: 50% of total holdings per entry, capped by the BTC actually free (other
//     buys still waiting to fill reserve their spend first); skip when under 20%.
//   - The breakout candle must close above its own open (a green candle): a new
//     high made only on an intraday wick that then closes weak is a fading poke,
//     not momentum, so the bot does not buy it.
//   - Exit: a trailing stop 6% below the highest close since entry, or a portfolio
//     drawdown breaker that sells everything when modelled equity falls 4% below its
//     peak. No exit on an EMA cross: crosses whipsaw and each round trip costs 0.6%.
//   - The bot models its own ledger exactly (balance, positions, pending fills, fees)
//     so its sizing and breaker decisions match the replay's integer arithmetic.
//
// Determinism: pure function of the input lines. No randomness, no clock, no
// network, no environment reads. Prices are BigInt (exact); EMAs are float64, and
// the same inputs on the same runtime always give the same doubles, so two runs
// answer every line identically.

const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n;
const FEE_NUM = 9970n;
const FEE_DEN = 10000n;

// Strategy parameters (chosen on the practice window, then checked for robustness
// on a mirrored falling market, a sideways market, and each half of the window).
const FAST_N = 12; // fast EMA span, in closes
const SLOW_N = 24; // slow EMA span, in closes
const WARMUP = 24; // closes of history before the first entry
const DONCHIAN = 24; // entry needs a new high over the previous N closes
const TRAIL = 0.06; // trailing stop: sell 6% below the peak close since entry
const DD_BREAK = 0.04; // portfolio breaker: sell all 4% below the equity peak
const BUY_PCT = 50; // percent of total holdings per entry
const ENTRY_CUTOFF = 264; // no new entries at step 264 or later (of 288)

const HOLD = { action: 'hold' } as const;

type Pending = { side: 'buy'; t: number; spend: bigint } | { side: 'sell'; t: number; qty: bigint };

interface AssetView {
  n: number;
  ef: number | null;
  es: number | null;
  held: boolean;
  pending: Pending | null;
  peak: bigint;
  hist: bigint[];
}

const views = new Map<string, AssetView>();
let balance: bigint = PBTC; // 1 BTC of paper money
const pos = new Map<string, bigint>();
const latest = new Map<string, bigint>();
let peakE: bigint | null = null;

function ema(prev: number, x: number, n: number): number {
  const k = 2 / (n + 1);
  return x * k + prev * (1 - k);
}

function equityNow(): bigint {
  let e = balance;
  for (const [asset, q] of pos) {
    if (q !== 0n) e += (q * (latest.get(asset) ?? 0n)) / PBTC;
  }
  return e;
}

/**
 * The decision for one candle line. A line it cannot read (never sent by the
 * replay: not JSON, a price that is not a U64 decimal of at most 20 digits) is
 * answered hold, so it stays in lockstep whatever comes.
 */
function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const o = BigInt(open);
  const k = BigInt(close);
  const tt = t as number;

  let v = views.get(asset);
  if (v === undefined) {
    v = { n: 0, ef: null, es: null, held: false, pending: null, peak: 0n, hist: [] };
    views.set(asset, v);
  }

  // The order decided on this asset's previous line filled at this candle's open
  // only when this is the very next step; otherwise it was rejected (no_candle)
  // and nothing changed. A buy that fills leaves the asset held; a sell leaves it
  // unheld. Fills use the replay's exact integer arithmetic (0.3% fee).
  const p = v.pending;
  if (p !== null && tt === p.t + STEP_MS) {
    if (p.side === 'buy') {
      const qty = ((p.spend * FEE_NUM) / FEE_DEN) * PBTC / o;
      if (qty > 0n) {
        pos.set(asset, (pos.get(asset) ?? 0n) + qty);
        balance -= p.spend;
        v.held = true;
        v.peak = k;
      }
    } else {
      const gross = (p.qty * o) / PBTC;
      balance += (gross * FEE_NUM) / FEE_DEN;
      pos.set(asset, (pos.get(asset) ?? 0n) - p.qty);
      v.held = false;
    }
  }
  v.pending = null;

  latest.set(asset, k);
  v.n += 1;
  const kf = Number(k);
  if (v.ef === null || v.es === null) {
    v.ef = kf;
    v.es = kf;
  } else {
    v.ef = ema(v.ef, kf, FAST_N);
    v.es = ema(v.es, kf, SLOW_N);
  }
  v.hist.push(k);

  // Modelled total holdings and the portfolio drawdown breaker.
  const e = equityNow();
  if (peakE === null || e > peakE) peakE = e;
  const breaker = Number(e) < Number(peakE) * (1 - DD_BREAK);

  if (v.held) {
    if (k > v.peak) v.peak = k;
    if (breaker || Number(k) < Number(v.peak) * (1 - TRAIL)) {
      v.pending = { side: 'sell', t: tt, qty: pos.get(asset) ?? 0n };
      return { action: 'sell', pct: 100 };
    }
    return HOLD;
  }

  // Not held: enter only on a confirmed uptrend that just made a new high.
  if (v.n < WARMUP) return HOLD;
  if (v.n - 1 >= ENTRY_CUTOFF) return HOLD;
  if (!(v.ef > (v.es as number) && kf > (v.es as number))) return HOLD;
  const hist = v.hist.slice(0, -1);
  if (hist.length < DONCHIAN) return HOLD;
  let hi = hist[hist.length - DONCHIAN];
  for (let i = hist.length - DONCHIAN + 1; i < hist.length; i++) {
    if (hist[i] > hi) hi = hist[i];
  }
  if (k <= hi) return HOLD;
  if (k <= o) return HOLD; // breakout candle must close above its open
  if (breaker) return HOLD;

  // Size the buy: BUY_PCT of total holdings, capped by the BTC actually free
  // (a buy still waiting to fill keeps its spend in the balance until it fills).
  let reserved = 0n;
  for (const w of views.values()) {
    if (w.pending !== null && w.pending.side === 'buy') reserved += w.pending.spend;
  }
  const avail = balance - reserved;
  let pct = BUY_PCT;
  const cap = Number((avail * 100n) / e);
  if (cap < pct) pct = cap;
  if (pct < 20) return HOLD;
  const spend = (e * BigInt(pct)) / 100n;
  v.pending = { side: 'buy', t: tt, spend };
  return { action: 'buy', pct };
}

/** Every line of stdin, split on "\n" alone and decoded as UTF-8; each is answered before the next is read on. */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
