// Dip-buyback hold-and-churn — variant B for the cbBTC 1-minute scalp race
// (2026-12-01 instance).
//
// Variant A (lean core, tranched entry, minimum-cost churn) plus one causal
// timing rule on the churn: the buy-back leg of each churn round trip does
// not fire on the very next bar. It waits until a bar closes at least
// 12 bps under the churn sell's fill price — buying the slice back cheaper
// than it was sold claws back part of the round trip's ~15 bps cost — or
// until 8 bars have passed since the sell, whichever comes first. The cap
// keeps the slice's time out of the market short (at this window's average
// drift of ~0.2 bps per bar, 8 bars out costs ~2 bps of drift on a
// 105 USDC slice) and keeps the fill-count pace safe. In choppy or falling
// windows the dip condition triggers early and often, which is exactly
// where plain churn bleeds most; in a clean rise the cap binds and the
// variant behaves like variant A.
//
// Same thesis as the accepted entry (exposure to drift is the only positive-
// expectancy component; the trade-count bar is bought as cheaply as
// possible), with the three avoidable drags engineered down:
//
// 1. Cash buffer: 60 USDC -> 12 USDC. The uninvested cash misses the whole
//    window's drift; 12 USDC still covers the churn buy-back room because a
//    buy-back is funded by the slice sale that precedes it.
// 2. Entry impact: the core buy is split into 5 equal tranches on 5
//    consecutive bars. Price impact is quadratic in order size against a
//    bar's pool depth (~720k USDC here), so five ~198 USDC buys pay roughly
//    a fifth of the impact of one ~990 USDC buy. The tranche fills also
//    count toward the trade bar, so only 8 churn round trips are needed.
// 3. Churn slice: 110 -> 105 USDC (just above the market minimum), 8 round trips:
//    5 tranche fills + 16 churn fills = 21 fills, over the 20-trade bar.
//
// Everything else matches the accepted entry: churn on a slow fixed pace
// early in the window, a filled-count guard that shortens the pace late if
// rejections put the count behind, an 8% disaster stop on the core, and
// buy-first churn while flat after a stop. All decisions are causal
// functions of past bars, fills and the batch sequence: no clock, no
// randomness, price comparisons by cross-multiplied bigints, so the two
// graded runs match byte for byte.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const SLIP_BPS = 300;
const STOP_SLIP_BPS = 2_000;
const STOP_DROP_BPS = 800n;
/** Cash kept uninvested (quote units, USDC x1e6): the churn buy-back buffer. */
const CASH_KEEP = 12_000_000n;
/** Cash kept aside so a churn buy-back never strands on rounding. */
const CASH_BUFFER = 5_000_000n;
/**
 * The churn slice: 105 USDC in quote units. Sized just above the 100 USDC
 * market minimum on purpose: a sell's notional is valued at its fill price,
 * so a slice worth exactly 100 at decision time can land under the minimum
 * at the next open and be rejected (observed in this variant's first grade:
 * 44 rejections). 105 leaves ~5% of headroom for the one-bar move.
 */
const CHURN_NOTIONAL = 105_000_000n;
const MIN_NOTIONAL = 100_000_000n;
/** Number of entry tranches the core buy is split into. */
const TRANCHES = 5;
/** Filled trades to reach before churn stops starting new round trips. */
const FILL_TARGET = 21;
/** First churn round trip this many bars after the entry completes. */
const FIRST_CHURN_DELAY = 16;
const CHURN_PERIOD = 21;
/** No new churn round trip starts after this bar unless the count is behind. */
const LAST_CHURN_START = 232;

/** Buy the churn slice back once a close is this far under the sell fill. */
const BUYBACK_DIP_BPS = 9_988n; // close * 10000 <= sellPrice * 9988  (12 bps under)
/** Or buy it back anyway once this many bars have passed since the sell. */
const BUYBACK_MAX_WAIT = 8;

type CoreState = 'none' | 'entering' | 'in' | 'out';
type ChurnState = 'idle' | 'sell-sent' | 'buyback' | 'buyback-wait' | 'buy-sent' | 'sellback';

let core: CoreState = 'none';
let churn: ChurnState = 'idle';
let tranchesLeft = TRANCHES;
let trancheInFlight = false;
let entrySpendable = 0n;
let entryDoneBar = -1;
/** Sums over core buy fills, for the value-weighted average entry price. */
let coreBuyQty = 0n;
let coreBuyNotional = 0n;
let filledTrades = 0;
let churnQty = 0n;
/** Fill price and bar of the in-flight churn sell, for the buy-back rule. */
let churnSellPrice: bigint | null = null;
let churnSellBar = -1;
let nextChurn = -1;
let orderSeq = 0;

const cid = (tag: string): string => `${tag}${++orderSeq}`;

function churnPeriod(bar: number): number {
  if (bar > 215 && filledTrades < 20) return 4;
  if (bar > 190 && filledTrades < 18) return 6;
  return CHURN_PERIOD;
}

/** The asset quantity worth `value` quote units at `price`. */
function qtyForValue(state: BarsState, value: bigint, price: bigint): bigint {
  const s = state.symbols.get(SYMBOL)!;
  const num = value * 10n ** BigInt(s.qty_scale + s.price_scale);
  const den = price * 10n ** BigInt(state.hello.capital.quote_scale);
  return num / den;
}

/** Value-weighted average entry price of the core buys, in price units. */
function avgEntryPrice(state: BarsState): bigint | null {
  if (coreBuyQty <= 0n) return null;
  const s = state.symbols.get(SYMBOL)!;
  const num = coreBuyNotional * 10n ** BigInt(s.qty_scale + s.price_scale);
  const den = coreBuyQty * 10n ** BigInt(state.hello.capital.quote_scale);
  return num / den;
}

function foldFills(state: BarsState, batch: Batch): void {
  const bar = batch.seq - state.warmupBars;
  for (const f of batch.fills) {
    if (f.symbol !== SYMBOL) continue;
    if (f.status === 'filled' && !f.client_id.startsWith('_')) filledTrades++;
    if (f.client_id.startsWith('core-b')) {
      trancheInFlight = false;
      if (f.status === 'filled') {
        coreBuyQty += BigInt(f.qty);
        coreBuyNotional += BigInt(f.notional_quote_units);
        tranchesLeft--;
        if (tranchesLeft <= 0) {
          core = 'in';
          entryDoneBar = bar;
          nextChurn = bar + FIRST_CHURN_DELAY;
        }
      }
    } else if (f.client_id.startsWith('core-s')) {
      if (f.status === 'filled') {
        core = 'out';
        coreBuyQty = 0n;
        coreBuyNotional = 0n;
      } else if (f.status === 'rejected') {
        core = 'in';
      }
    } else if (f.client_id.startsWith('cs')) {
      if (f.status === 'filled') {
        churn = 'buyback-wait';
        churnSellPrice = BigInt(f.price);
        churnSellBar = bar;
      }
      else { churn = 'idle'; nextChurn = bar + 4; }
    } else if (f.client_id.startsWith('cb')) {
      if (f.status === 'filled') { churn = 'idle'; nextChurn = bar + churnPeriod(bar); }
      else { churn = 'buyback'; }
    } else if (f.client_id.startsWith('fb')) {
      if (f.status === 'filled') { churnQty = BigInt(f.qty); churn = 'sellback'; }
      else { churn = 'idle'; nextChurn = bar + 4; }
    } else if (f.client_id.startsWith('fs')) {
      if (f.status === 'filled') { churnQty = 0n; churn = 'idle'; nextChurn = bar + churnPeriod(bar); }
      else churn = 'sellback';
    }
  }
}

await runBars({
  onBatch(state, batch) {
    foldFills(state, batch);
    const orders: OrderInput[] = [];
    if (state.warmingUp) return orders;
    const close = state.close(SYMBOL);
    if (close === null) return orders;
    const pos = state.positions.get(SYMBOL);
    const held = pos?.qty ?? 0n;
    const bar = batch.seq - state.warmupBars;

    // Disaster stop: a close 8% under the average entry fill ends the core.
    // Only fired with no tranche or churn order in flight, so the sell
    // quantity can never collide with another order at the same open.
    if (core === 'in' && (churn === 'idle' || churn === 'buyback-wait') && held > 0n) {
      const avg = avgEntryPrice(state);
      if (avg !== null && close * 10_000n <= avg * (10_000n - STOP_DROP_BPS)) {
        orders.push({ side: 'sell', symbol: SYMBOL, qty: held, max_slippage_bps: STOP_SLIP_BPS, client_id: cid('core-s') });
        core = 'in'; // the fill fold flips it to 'out' on a fill, leaves 'in' on rejection
        churn = 'idle';
        churnQty = 0n;
        churnSellPrice = null;
        return orders;
      }
    }

    // Core entry: one tranche per bar until the spendable cash is in.
    if ((core === 'none' || core === 'entering') && !trancheInFlight) {
      if (core === 'none') {
        entrySpendable = state.cash - CASH_KEEP;
        if (entrySpendable < MIN_NOTIONAL) return orders;
        core = 'entering';
      }
      let amt = entrySpendable / BigInt(TRANCHES);
      const room = state.cash - CASH_KEEP;
      if (tranchesLeft <= 1 || amt > room) amt = room;
      if (amt >= MIN_NOTIONAL) {
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: amt, max_slippage_bps: SLIP_BPS, client_id: cid('core-b') });
        trancheInFlight = true;
      } else if (tranchesLeft <= 1) {
        // The remainder is dust under the market minimum: entry is done.
        core = 'in';
        entryDoneBar = bar;
        nextChurn = bar + FIRST_CHURN_DELAY;
        tranchesLeft = 0;
      }
      return orders;
    }
    if (core === 'none' || core === 'entering') return orders;

    // Churn buy-back timing: after a churn sell fills, wait for a close at
    // least 12 bps under the sell fill (buy the slice back cheaper) or for
    // the 8-bar cap, then promote to the buy-back below.
    if (churn === 'buyback-wait') {
      if (core !== 'in' || churnSellPrice === null) {
        churn = 'idle';
        churnSellPrice = null;
        nextChurn = bar + churnPeriod(bar);
      } else if (close * 10_000n <= churnSellPrice * BUYBACK_DIP_BPS || bar >= churnSellBar + BUYBACK_MAX_WAIT) {
        churn = 'buyback';
        churnSellPrice = null;
      } else {
        return orders;
      }
    }

    // Churn buy-back: the slice is bought back once the wait above releases it.
    if (churn === 'buyback' && core !== 'in') {
      churn = 'idle';
      nextChurn = bar + churnPeriod(bar);
    }
    if (churn === 'buyback') {
      let amt = CHURN_NOTIONAL;
      const room = state.cash - CASH_BUFFER;
      if (room < amt) amt = room;
      if (amt >= MIN_NOTIONAL) {
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: amt, max_slippage_bps: SLIP_BPS, client_id: cid('cb') });
        churn = 'idle'; // the fill fold schedules the next round trip
      } else {
        churn = 'idle';
        nextChurn = bar + churnPeriod(bar);
      }
      return orders;
    }

    // Flat churn sell-back: the slice bought while flat is sold one batch later.
    if (churn === 'sellback' && churnQty > 0n) {
      orders.push({ side: 'sell', symbol: SYMBOL, qty: churnQty, max_slippage_bps: SLIP_BPS, client_id: cid('fs') });
      churn = 'idle'; // the fill fold schedules the next round trip
      return orders;
    }

    // Start a churn round trip on pace, until the fill target is met.
    const behind = filledTrades < 20;
    if (churn === 'idle' && nextChurn >= 0 && bar >= nextChurn &&
        (filledTrades < FILL_TARGET || behind) &&
        (bar <= LAST_CHURN_START || (bar <= 236 && behind))) {
      if (core === 'in' && held > 0n) {
        const q = qtyForValue(state, CHURN_NOTIONAL, close);
        if (q > 0n && q < held) {
          orders.push({ side: 'sell', symbol: SYMBOL, qty: q, max_slippage_bps: SLIP_BPS, client_id: cid('cs') });
          churn = 'sell-sent';
        } else {
          nextChurn = bar + churnPeriod(bar);
        }
      } else if (core === 'out' && state.cash >= MIN_NOTIONAL + CASH_BUFFER) {
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: CHURN_NOTIONAL, max_slippage_bps: SLIP_BPS, client_id: cid('fb') });
        churn = 'buy-sent';
      }
    }
    return orders;
  },
});
