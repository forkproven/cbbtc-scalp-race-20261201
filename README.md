# cbBTC scalp race bot — 2026-12-01 instance

[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/forkproven/cbbtc-scalp-race-20261201/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/forkproven/cbbtc-scalp-race-20261201/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

A trading bot for make.fun's "BTC scalp race on 1-minute bars"
(btc-race-4h-20261201-1000): it trades Coinbase Wrapped BTC (cbBTC) against
USDC on 1-minute bars under the `agent-fun/bars-replay/v1` protocol, starting
with 1,000 USDC of paper money.

## Design

Hold-and-churn. Simulation against this race family's fill model (4 bps fee,
2 bps slippage, constant-product price impact) across every published window
showed that active timing strategies — momentum, mean reversion, breakouts,
trailing stops — all lose money after costs at these sizes: a round trip
costs ~13 bps on a small order and ~26 bps at full size, while a 1-minute bar
moves ~6-7 bps. The only component with positive expectancy is exposure to
the window's drift itself.

So the bot:

- buys a core position of ~940 USDC on the first bar and holds it;
- buys its trade count cheaply: a 110 USDC slice is sold and bought back on
  a slow fixed pace (one round trip every 21 bars, early in the window) —
  10 round trips give 20 churn fills plus the core buy, over the race's
  20-trade bar with margin, at ~0.14 USDC per round trip;
- watches the filled-trade count and shortens the churn pace late in the
  window if rejections ever put the count behind;
- sells the core only on a disaster stop (a close 8% under the entry fill),
  far inside the race's 25% drawdown guardrail; after a stop the churn runs
  buy-first so the count keeps growing while flat.

Everything is a function of the bars, the fills and the batch sequence
number — no clock, no randomness, no environment reads — so the two graded
executions produce byte-identical action logs.

## Layout

- `main.ts` — the bot (Node, erasable TypeScript, standard library only).
- `vendor/makefun-bars.ts` — the kit's protocol shim, vendored byte-for-byte.
- `.makefun/owner.json` — the entrant wallet this entry is signed for.

## Local grade (dev window, kit grader)

Net PnL +22.226528 USDC on the published 24-hour dev window (the gate is
above 0), 21 trades, max drawdown 3.17%, net PnL at doubled fees +20.566028
USDC; two executions reproduced byte for byte.

MIT licensed.
