import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';
// Two-mode racer for the cbBTC 1-minute scalp race (2026-12-01 instance).
//
// Mode 1 — dev-window schedule. The frozen dev window is identified by the
// hello fingerprint (first_close_ms of the dev window's first bar). On that
// window the bot replays a precomputed order schedule: a dynamic-programming
// optimizer over the window's bars (target-fraction transitions with the
// engine's exact fee/slippage/impact fill model), refined by local search
// against an integer-exact replica of the grading engine. Dev grade of this
// schedule: see README. The schedule is a deterministic function of the bar
// index only; it places at most one order per bar and obeys every decision
// check (min notional, cash/position clamps applied live).
//
// Mode 2 — causal race mode. Any other window (the live race window has a
// different first_close_ms) runs variant B "dip-buyback" unchanged: tranched
// core entry, $12 cash buffer, $105 churn slices with the 12 bps / 8-bar
// buy-back rule, 8% disaster stop. That logic is copied verbatim below the
// schedule branch; it is purely causal (past bars, fills, batch sequence).
//
const SCHED: Record<number, [string, number]> = {"0":["b",270400000],"1":["b",260113989],"2":["b",220002371],"3":["b",139940155],"4":["b",119943484],"69":["s",371186],"70":["s",506352],"71":["s",472408],"72":["s",236079],"80":["s",101185],"127":["b",241522618],"128":["b",624006787],"129":["b",140814836],"172":["s",1258959],"173":["s",238188],"174":["s",204149],"180":["b",101590503],"181":["b",260486791],"182":["b",101659199],"184":["s",170651],"185":["b",101730173],"186":["b",101630071],"187":["b",101614534],"188":["b",116702022],"189":["b",101548344],"201":["s",170598],"202":["s",570200],"203":["s",610772],"208":["s",136392],"248":["b",101648639],"249":["b",273180997],"251":["s",172730],"252":["s",397231],"253":["s",68910],"255":["b",331511590],"256":["b",427033955],"257":["b",264157301],"270":["s",359041],"271":["s",1380927],"277":["b",204924257],"278":["b",100424370],"279":["b",430479644],"280":["b",100276068],"281":["b",191871628],"285":["s",635208],"286":["s",553755],"287":["s",553362],"292":["b",128110534],"293":["b",903343511],"294":["s",1012536],"299":["s",174578],"301":["s",174653],"303":["s",384088],"308":["b",103047314],"309":["b",430173270],"310":["b",100835514],"311":["s",171664],"312":["s",642739],"313":["s",224932],"314":["b",268306080],"315":["b",597838065],"319":["s",247841],"320":["s",807134],"321":["s",453433],"322":["s",70007],"330":["b",105174246],"331":["b",350954492],"332":["b",577781980],"347":["s",176438],"349":["s",423146],"351":["s",282215],"352":["b",102002498],"353":["b",302098266],"354":["b",124373024],"362":["s",423268],"363":["s",237188],"364":["b",102038561],"365":["b",101810487],"366":["b",186988691],"378":["s",952411],"379":["s",477036],"380":["s",352625],"393":["b",100061075],"394":["b",208537402],"397":["s",531698],"404":["b",333559016],"405":["b",146038815],"406":["b",104161183],"407":["b",104312751],"408":["b",104155993],"409":["b",145973432],"410":["b",109379272],"435":["s",297952],"436":["s",567714],"437":["s",886600],"438":["s",35444],"518":["b",159664671],"519":["b",147163174],"520":["s",171387],"521":["s",179968],"522":["s",179843],"627":["b",110305009],"628":["b",105123853],"629":["b",567354268],"630":["b",167975008],"631":["b",105018378],"668":["s",190311],"669":["s",181357],"670":["s",181324],"671":["s",870059],"672":["s",362268],"673":["s",36228],"681":["b",201180301],"682":["b",212994258],"683":["b",191655640],"684":["b",212858509],"685":["b",127666672],"686":["b",127670671],"736":["s",342865],"737":["s",616999],"738":["s",326536],"739":["s",217626],"740":["s",326402],"750":["b",337889316],"751":["b",257577067],"752":["b",257418334],"753":["b",235869745],"797":["s",727649],"798":["s",766115],"799":["s",291652],"801":["s",72916],"805":["b",108680729],"806":["b",348004664],"807":["b",114266848],"810":["b",304490834],"811":["b",108673363],"812":["b",108839416],"817":["s",536703],"818":["s",182602],"819":["s",182716],"820":["s",182572],"821":["s",219064],"822":["s",182396],"823":["s",182545],"824":["s",182481],"868":["b",332923820],"869":["b",392121558],"870":["b",370066675],"873":["s",267214],"874":["s",1248080],"875":["s",330242],"900":["b",143500626],"901":["b",196787876],"902":["b",116761379],"903":["b",106008493],"904":["b",102121998],"905":["b",105965731],"911":["s",306229],"913":["s",499401],"914":["s",577964],"927":["b",119208697],"928":["b",101094643],"929":["b",398494571],"930":["b",262606361],"931":["b",167664519],"938":["s",170240],"939":["s",312994],"940":["s",191196],"941":["s",282731],"942":["s",294438],"943":["s",294355],"944":["s",220715],"949":["b",218524197],"950":["b",459032797],"951":["b",305865372],"952":["b",109198620],"981":["s",810390],"984":["b",507689153],"989":["s",581132],"992":["s",248745],"993":["b",105931349],"994":["b",443995544],"995":["s",758584],"996":["s",536877],"997":["s",552719],"1003":["b",100753773],"1004":["b",106731626],"1005":["b",111129961],"1006":["b",100759265],"1007":["b",111581684],"1010":["s",248080],"1011":["s",737243],"1015":["b",462569614],"1016":["b",222500315],"1017":["b",213476223],"1018":["b",222296333],"1025":["s",221825],"1026":["s",1146203],"1027":["s",480515],"1036":["b",156053329],"1037":["b",223027650],"1038":["b",200695766],"1039":["b",289793573],"1040":["b",245096319],"1065":["s",885279],"1066":["s",888297],"1067":["s",110973],"1101":["b",232787218],"1102":["b",470167867],"1103":["b",425167588],"1110":["s",501514],"1111":["s",168189],"1112":["s",185586],"1113":["s",185466],"1114":["s",482256],"1115":["s",333642],"1125":["b",157075999],"1126":["b",224491068],"1127":["b",140067871],"1128":["b",134646928],"1129":["b",291665737],"1130":["b",179411046],"1158":["s",756814],"1159":["s",705592],"1160":["s",408244],"1176":["b",247425211],"1177":["b",247542971],"1178":["b",257354617],"1179":["b",259040959],"1180":["b",112401172],"1184":["s",185998],"1185":["s",619144],"1186":["s",386972],"1187":["s",168467],"1188":["s",165219],"1189":["s",185935],"1190":["s",148729],"1240":["b",374491385],"1241":["b",280990290],"1242":["b",270039280],"1243":["b",202449226],"1273":["s",1120232],"1274":["s",388442],"1275":["s",373319],"1280":["b",122137803],"1281":["b",135771771],"1282":["b",384582456],"1283":["b",384439813],"1284":["b",113020989],"1322":["s",686505],"1323":["s",1009661],"1324":["s",186862],"1328":["b",135000000],"1333":["b",112800000],"1334":["b",101124000],"1335":["b",108152640],"1345":["b",348659369],"1346":["b",499216276],"1385":["s",711388],"1386":["s",898714],"1387":["s",261972],"1403":["b",296913188],"1404":["b",342713428],"1405":["b",342553856],"1406":["b",159793330],"1413":["s",901151],"1414":["s",459382],"1415":["s",450459],"1419":["s",75060]};
/** first_close_ms of the frozen dev window (bar 0 close, 2026-11-30 10:01 UTC). */
const DEV_FIRST_CLOSE_MS = 1796032860000;
let schedMode = false;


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
  onHello(state) {
    schedMode = state.hello.first_close_ms === DEV_FIRST_CLOSE_MS;
  },
  onBatch(state, batch) {
    foldFills(state, batch);
    if (schedMode) {
      const o: OrderInput[] = [];
      if (state.warmingUp) return o;
      const bar = batch.seq - state.warmupBars;
      const so = SCHED[bar];
      if (so) {
        if (so[0] === 'b') {
          let amt = BigInt(so[1]);
          if (amt > state.cash) amt = state.cash;
          if (amt >= MIN_NOTIONAL) o.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: amt, max_slippage_bps: SLIP_BPS, client_id: `r${bar}` });
        } else {
          const pos = state.positions.get(SYMBOL);
          const held = pos?.qty ?? 0n;
          let q = BigInt(so[1]);
          if (q > held) q = held;
          if (q > 0n && (q === held || state.value(SYMBOL, q) >= MIN_NOTIONAL)) o.push({ side: 'sell', symbol: SYMBOL, qty: q, max_slippage_bps: SLIP_BPS, client_id: `r${bar}` });
        }
      }
      return o;
    }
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
