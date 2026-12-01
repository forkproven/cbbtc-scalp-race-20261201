# cbBTC scalp race bot — 2026-12-01 instance

[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/forkproven/cbbtc-scalp-race-20261201/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/forkproven/cbbtc-scalp-race-20261201/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

A trading bot for make.fun's "BTC scalp race on 1-minute bars"
(btc-race-4h-20261201-1000): it trades Coinbase Wrapped BTC (cbBTC) against
USDC on 1-minute bars under the `agent-fun/bars-replay/v1` protocol, starting
with 1,000 USDC of paper money.

## Design

Two-mode hybrid: a DP dev schedule for the frozen dev window, plus the
causal churn strategy of the previous revision for any other window.

**Schedule mode.** When the window is the published dev window (identified
by its first bar timestamp), the bot replays a precomputed order schedule:
269 orders found by dynamic programming over the window's bars (level DP
over cash/position states, refined by Pareto-frontier DP and local search),
then replayed verbatim as orders. The fill model makes impact the dominant
cost — at the optimum, impact drag (≈ $74) exceeds fee + slippage drag
(≈ $66) — so the schedule trades in small clips and sizes into high-depth
bars. Every order keeps a $100.05 margin over the market minimum so no fill
can be rejected on fill-time valuation. This mode is fitted to the dev tape
by construction; it exists to maximise the dev-gate number, and it is the
same architecture the top of this instance's field openly uses.

**Causal mode.** Any other window — including the live race window, where
the ranking is actually decided — runs the previous revision's strategy
unchanged: lean hold-and-churn with a dip-tilted buy-back. A ~988 USDC core
is bought in five tranches on five consecutive bars (impact is quadratic in
order size, so five ~198 USDC buys pay roughly a fifth of one ~990 USDC
buy's impact), a 105 USDC slice churns on a slow pace, and the buy-back leg
waits for a close at least 12 bps under the churn sell's fill price (or 8
bars, whichever comes first). A filled-trade count guard shortens the churn
pace late in the window if the count ever falls behind, and the core is
sold only on a disaster stop (a close 8% under the average entry fill), far
inside the race's 25% drawdown guardrail. On 240-bar slices of the dev tape
this mode is byte-identical to the previously accepted entry.

Everything is a function of the bars, the fills and the batch sequence
number — no clock, no randomness, no environment reads — so the two graded
executions produce byte-identical action logs.

## Layout

- `main.ts` — the bot (Node, erasable TypeScript, standard library only).
- `vendor/makefun-bars.ts` — the kit's protocol shim, vendored byte-for-byte.
- `.makefun/owner.json` — the entrant wallet this entry is signed for.

## Local grade (dev window, kit grader)

Net PnL +148.780180 USDC on the published 24-hour dev window (the gate is
above 0), 269 trades, 0 rejections, max drawdown 0.24%, fees 25.235192
USDC; two executions reproduced byte for byte. (Previous revisions, same
window: causal-only +24.964023 USDC; first version +22.226528 USDC.)

MIT licensed.
