import type { AssetClass } from "./instruments.js";

/**
 * Deterministic demo-trade generator (pure: same seed + endDate → same trades).
 * Patterns are planted on purpose so analytics and AI insights have something real to find:
 *  - London/Overlap sessions win more often than Asia
 *  - Fridays are weaker
 *  - after two losses in a row, the next trade is worse (tilt) → visible losing streaks
 */

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface InstrumentSpec {
  symbol: string;
  assetClass: AssetClass;
  price: number;
  /** stop distance range, in price units */
  stop: [number, number];
  /** fee per unit of qty (or fraction of notional when `feeNotional`) */
  fee: number;
  feeNotional?: boolean;
  decimals: number;
  weekends?: boolean;
  weight: number;
}

const INSTRUMENTS: InstrumentSpec[] = [
  {
    symbol: "EUR/USD",
    assetClass: "forex",
    price: 1.085,
    stop: [0.0012, 0.004],
    fee: 0.00007,
    decimals: 5,
    weight: 5,
  },
  {
    symbol: "GBP/USD",
    assetClass: "forex",
    price: 1.27,
    stop: [0.0015, 0.005],
    fee: 0.00007,
    decimals: 5,
    weight: 3,
  },
  {
    symbol: "AUD/USD",
    assetClass: "forex",
    price: 0.66,
    stop: [0.001, 0.003],
    fee: 0.00007,
    decimals: 5,
    weight: 2,
  },
  {
    symbol: "XAU/USD",
    assetClass: "commodity",
    price: 2350,
    stop: [4, 15],
    fee: 0.07,
    decimals: 2,
    weight: 4,
  },
  {
    symbol: "BTC/USD",
    assetClass: "crypto",
    price: 62_000,
    stop: [250, 1200],
    fee: 0.0004,
    feeNotional: true,
    decimals: 2,
    weekends: true,
    weight: 4,
  },
  {
    symbol: "ETH/USD",
    assetClass: "crypto",
    price: 3100,
    stop: [15, 70],
    fee: 0.0004,
    feeNotional: true,
    decimals: 2,
    weekends: true,
    weight: 2,
  },
  {
    symbol: "NVDA",
    assetClass: "stock",
    price: 900,
    stop: [3, 14],
    fee: 0.005,
    decimals: 2,
    weight: 3,
  },
  {
    symbol: "AAPL",
    assetClass: "stock",
    price: 190,
    stop: [0.8, 3],
    fee: 0.005,
    decimals: 2,
    weight: 2,
  },
  {
    symbol: "TSLA",
    assetClass: "stock",
    price: 180,
    stop: [1.5, 6],
    fee: 0.005,
    decimals: 2,
    weight: 2,
  },
  {
    symbol: "US30",
    assetClass: "index",
    price: 39_000,
    stop: [40, 160],
    fee: 0.5,
    decimals: 1,
    weight: 3,
  },
];

const SETUPS = ["Breakout", "Pullback", "Reversal", "Range", "News"];
// UTC hour windows a human would trade in; stocks/indices only during the US session.
const HOURS_ANY = [1, 2, 3, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17, 18];
const HOURS_US = [13, 14, 15, 16, 17, 18, 19];
const SESSION_EDGE: Record<string, number> = { asia: -0.07, london: 0.05, overlap: 0.06, ny: 0.0 };

export interface SeedTrade {
  symbol: string;
  assetClass: AssetClass;
  side: "long" | "short";
  entryPrice: number;
  exitPrice: number;
  qty: number;
  stopLoss: number;
  takeProfit: number | null;
  fees: number;
  openedAt: Date;
  closedAt: Date;
  setup: string;
  tags: string[];
}

function sessionOf(h: number) {
  if (h >= 7 && h < 12) return "london";
  if (h >= 12 && h < 16) return "overlap";
  if (h >= 16 && h < 21) return "ny";
  return "asia";
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

export function generateDemoTrades(opts: { count?: number; seed?: number; endDate?: Date } = {}) {
  const count = opts.count ?? 2200;
  const rand = mulberry32(opts.seed ?? 29);
  const end = opts.endDate ?? new Date();
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
  const between = (a: number, b: number) => a + rand() * (b - a);
  const totalWeight = INSTRUMENTS.reduce((s, i) => s + i.weight, 0);
  const pickInstrument = () => {
    let r = rand() * totalWeight;
    for (const i of INSTRUMENTS) if ((r -= i.weight) <= 0) return i;
    return INSTRUMENTS[0]!;
  };

  const prices = new Map(INSTRUMENTS.map((i) => [i.symbol, i.price]));
  const trades: SeedTrade[] = [];
  let lossStreak = 0;

  // Walk backwards day by day from endDate until we have enough trades, then reverse.
  const day = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));
  const days: { date: Date; n: number }[] = [];
  let planned = 0;
  while (planned < count) {
    day.setUTCDate(day.getUTCDate() - 1);
    const dow = day.getUTCDay();
    const weekend = dow === 0 || dow === 6;
    if (rand() < (weekend ? 0.15 : 0.78)) {
      const n = weekend ? 1 + Math.floor(rand() * 2) : 2 + Math.floor(rand() * 6);
      days.push({ date: new Date(day), n });
      planned += n;
    }
  }
  days.reverse();

  for (const { date, n } of days) {
    const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
    // Pick instruments + hours first, then trade them in time order (streaks stay chronological).
    const slots = Array.from({ length: n }, () => {
      let inst = pickInstrument();
      while (weekend && !inst.weekends) inst = pickInstrument();
      const usOnly = inst.assetClass === "stock" || inst.assetClass === "index";
      return { inst, hour: pick(usOnly ? HOURS_US : HOURS_ANY) };
    }).sort((a, b) => a.hour - b.hour);

    for (const { inst, hour } of slots) {
      if (trades.length >= count) break;

      // drift the price a little (random walk), floor at 20% of the base price
      const p0 = prices.get(inst.symbol)!;
      const p = Math.max(inst.price * 0.2, p0 * (1 + (rand() - 0.5) * 0.02));
      prices.set(inst.symbol, p);

      const side = rand() < 0.55 ? "long" : "short";
      const dir = side === "long" ? 1 : -1;
      const stopDist = between(inst.stop[0], inst.stop[1]);
      const riskUsd = between(100, 300);
      const qty = riskUsd / stopDist;

      let pWin = 0.46 + SESSION_EDGE[sessionOf(hour)]!;
      if (date.getUTCDay() === 5) pWin -= 0.08;
      if (lossStreak >= 2) pWin -= 0.12;
      const win = rand() < pWin;
      let r: number;
      if (win) r = rand() < 0.15 ? between(2.5, 4) : between(0.3, 2.2);
      else r = rand() < 0.08 ? between(-2, -1.2) : between(-1.05, -0.25);
      if (rand() < 0.03) r = 0; // scratch trade
      lossStreak = r < 0 ? lossStreak + 1 : 0;

      const entry = round(p, inst.decimals);
      const exit = round(Math.max(entry + dir * r * stopDist, 10 ** -inst.decimals), inst.decimals);
      const stopLoss = round(entry - dir * stopDist, inst.decimals);
      const tpR = between(1.5, 3);
      const takeProfit = rand() < 0.7 ? round(entry + dir * tpR * stopDist, inst.decimals) : null;
      const feeRaw = inst.feeNotional ? inst.fee * entry * qty * 2 : inst.fee * qty;

      const openedAt = new Date(date);
      openedAt.setUTCHours(hour, Math.floor(rand() * 60), Math.floor(rand() * 60), 0);
      const minutes = Math.round(between(3, rand() < 0.2 ? 600 : 180));
      const closedAt = new Date(openedAt.getTime() + minutes * 60_000);

      const tags: string[] = [];
      if (rand() < 0.15) tags.push("A+");
      if (lossStreak >= 3 && rand() < 0.5) tags.push("Revenge");
      if (rand() < 0.06) tags.push("FOMO");

      trades.push({
        symbol: inst.symbol,
        assetClass: inst.assetClass,
        side,
        entryPrice: entry,
        exitPrice: Math.max(exit, 10 ** -inst.decimals),
        qty:
          round(qty, inst.assetClass === "crypto" ? 4 : inst.assetClass === "forex" ? 0 : 2) || 1,
        stopLoss: stopLoss > 0 ? stopLoss : round(entry * 0.5, inst.decimals),
        takeProfit: takeProfit && takeProfit > 0 ? takeProfit : null,
        fees: round(feeRaw, 2),
        openedAt,
        closedAt,
        setup: pick(SETUPS),
        tags,
      });
    }
  }
  return trades;
}
