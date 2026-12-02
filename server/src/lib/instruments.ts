import type { ASSET_CLASSES } from "../models/Trade.js";

export type AssetClass = (typeof ASSET_CLASSES)[number];

const CURRENCIES = new Set([
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "AUD",
  "NZD",
  "CAD",
  "CHF",
  "SGD",
  "HKD",
  "NOK",
  "SEK",
  "DKK",
  "PLN",
  "MXN",
  "ZAR",
  "TRY",
  "CNH",
  "INR",
]);
const CRYPTO = [
  "BTC",
  "ETH",
  "SOL",
  "XRP",
  "DOGE",
  "ADA",
  "LTC",
  "BNB",
  "DOT",
  "AVAX",
  "LINK",
  "MATIC",
];
const QUOTES = ["USDT", "USDC", "USD", "EUR", "BTC"];
const COMMODITY: Record<string, number> = {
  XAU: 100,
  XAG: 5000,
  XPT: 100,
  WTI: 100,
  BRENT: 100,
  OIL: 100,
  USOIL: 100,
  UKOIL: 100,
  NGAS: 10_000,
};
const INDICES = new Set([
  "US30",
  "US500",
  "SPX500",
  "NAS100",
  "US100",
  "USTEC",
  "GER40",
  "GER30",
  "DE40",
  "UK100",
  "FRA40",
  "JP225",
  "JPN225",
  "AUS200",
  "HK50",
  "EU50",
  "STOXX50",
]);

/** Strip broker suffixes like "EURUSD.m", "EURUSDm", "BTCUSD#". */
function clean(raw: string): string {
  const base = raw.trim().split(/[.#]/)[0] ?? "";
  // "EURUSDm" → "EURUSD"; but an all-lowercase "eurusd" is kept whole.
  const stripped = /[A-Z]/.test(base) ? base.replace(/[a-z]+$/, "") : base;
  return stripped.toUpperCase();
}

export interface Instrument {
  symbol: string;
  assetClass: AssetClass;
  /** Units per 1.0 lot (MT4/MT5 volume → qty). */
  contractSize: number;
}

export function classifySymbol(raw: string): Instrument {
  const s = clean(raw);
  const bare = s.replace("/", "");

  for (const base of CRYPTO) {
    if (bare.startsWith(base)) {
      const quote = bare.slice(base.length);
      if (quote === "" || QUOTES.includes(quote)) {
        return { symbol: quote ? `${base}/${quote}` : base, assetClass: "crypto", contractSize: 1 };
      }
    }
  }
  for (const [code, size] of Object.entries(COMMODITY)) {
    if (bare.startsWith(code)) {
      const quote = bare.slice(code.length);
      return {
        symbol: quote ? `${code}/${quote}` : code,
        assetClass: "commodity",
        contractSize: size,
      };
    }
  }
  if (bare === "GOLD") return { symbol: "XAU/USD", assetClass: "commodity", contractSize: 100 };
  if (bare === "SILVER") return { symbol: "XAG/USD", assetClass: "commodity", contractSize: 5000 };
  if (INDICES.has(bare)) return { symbol: bare, assetClass: "index", contractSize: 1 };
  if (bare.length === 6 && CURRENCIES.has(bare.slice(0, 3)) && CURRENCIES.has(bare.slice(3))) {
    return {
      symbol: `${bare.slice(0, 3)}/${bare.slice(3)}`,
      assetClass: "forex",
      contractSize: 100_000,
    };
  }
  return { symbol: s, assetClass: "stock", contractSize: 1 };
}
