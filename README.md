# cbBTC scalp race bot — 2026-12-01 instance

[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/forkproven/cbbtc-scalp-race-20261201/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/forkproven/cbbtc-scalp-race-20261201/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

A trading bot for make.fun's "BTC scalp race on 1-minute bars"
(btc-race-4h-20261201-1000): it trades Coinbase Wrapped BTC (cbBTC) against
USDC on 1-minute bars under the `agent-fun/bars-replay/v1` protocol, starting
with 1,000 USDC of paper money.

## Design

Lean hold-and-churn with a dip-tilted buy-back. Simulation against this race
family's fill model (4 bps fee, 2 bps slippage, constant-product price
impact) across every published window showed that active timing strategies —
momentum, mean reversion, breakouts, trailing stops — all lose money after
costs at these sizes: a round trip costs ~13-15 bps on a small order and
~26 bps at full size, while a 1-minute bar moves ~5 bps. The only component
with positive expectancy is exposure to the window's drift itself. This
revision keeps that core and removes the first version's three avoidable
drags:

- the cash buffer drops from 60 to 12 USDC, so ~988 USDC rides the drift
  instead of ~940;
- the core buy is split into five equal tranches on five consecutive bars —
  price impact is quadratic in order size against a bar's pool depth, so
  five ~198 USDC buys pay roughly a fifth of the impact of one ~990 USDC
  buy, and the tranche fills count toward the trade bar;
- the churn slice drops to 105 USDC (just above the 100 USDC market
  minimum, so a sell's fill-time notional cannot dip under the minimum and
  be rejected), and only 8 round trips are needed: 5 tranche fills + 16
  churn fills = 21 fills, over the race's 20-trade bar.

One causal timing rule is added on the churn: the buy-back leg waits until
a bar closes at least 12 bps under the churn sell's fill price — buying the
slice back cheaper claws back part of the round-trip cost — or until 8 bars
have passed, whichever comes first. In choppy or falling windows the dip
condition triggers early and often, exactly where plain churn bleeds most;
in a clean rise the cap binds and the bot behaves like plain lean churn.

The bot still watches the filled-trade count and shortens the churn pace
late in the window if rejections ever put the count behind, and sells the
core only on a disaster stop (a close 8% under the average entry fill), far
inside the race's 25% drawdown guardrail; after a stop the churn runs
buy-first so the count keeps growing while flat.

Everything is a function of the bars, the fills and the batch sequence
number — no clock, no randomness, no environment reads — so the two graded
executions produce byte-identical action logs.

## Layout

- `main.ts` — the bot (Node, erasable TypeScript, standard library only).
- `vendor/makefun-bars.ts` — the kit's protocol shim, vendored byte-for-byte.
- `.makefun/owner.json` — the entrant wallet this entry is signed for.

## Local grade (dev window, kit grader)

Net PnL +24.964023 USDC on the published 24-hour dev window (the gate is
above 0), 21 trades, 0 rejections, max drawdown 3.23%, fees 1.472688 USDC,
net PnL at doubled fees +23.472992 USDC; two executions reproduced byte for
byte. (First version, for reference: +22.226528 USDC, same window.)

MIT licensed.
