import type { AssetClass } from "./types.js";

export interface Instrument {
  /** Our symbol, shown in the UI and used for rooms/keys. */
  symbol: string;
  name: string;
  assetClass: AssetClass;
  source: "binance" | "twelvedata";
  /** Symbol as the provider spells it. */
  providerSymbol: string;
  /** Decimals the UI shows. */
  decimals: number;
}

/**
 * The instruments TradeZ shows (ADR-26). Indices are ETFs that track them — Twelve Data's free plan
 * has no index symbols, and an ETF price must never be labelled as the index.
 */
export const CATALOG: readonly Instrument[] = [
  {
    symbol: "BTC/USD",
    name: "Bitcoin",
    assetClass: "crypto",
    source: "binance",
    providerSymbol: "BTCUSDT",
    decimals: 2,
  },
  {
    symbol: "ETH/USD",
    name: "Ethereum",
    assetClass: "crypto",
    source: "binance",
    providerSymbol: "ETHUSDT",
    decimals: 2,
  },
  {
    symbol: "SOL/USD",
    name: "Solana",
    assetClass: "crypto",
    source: "binance",
    providerSymbol: "SOLUSDT",
    decimals: 2,
  },
  {
    symbol: "EUR/USD",
    name: "Euro / US Dollar",
    assetClass: "forex",
    source: "twelvedata",
    providerSymbol: "EUR/USD",
    decimals: 4,
  },
  {
    symbol: "GBP/USD",
    name: "British Pound / US Dollar",
    assetClass: "forex",
    source: "twelvedata",
    providerSymbol: "GBP/USD",
    decimals: 4,
  },
  {
    symbol: "USD/JPY",
    name: "US Dollar / Japanese Yen",
    assetClass: "forex",
    source: "twelvedata",
    providerSymbol: "USD/JPY",
    decimals: 2,
  },
  {
    symbol: "AUD/USD",
    name: "Australian Dollar / US Dollar",
    assetClass: "forex",
    source: "twelvedata",
    providerSymbol: "AUD/USD",
    decimals: 4,
  },
  {
    symbol: "USD/CAD",
    name: "US Dollar / Canadian Dollar",
    assetClass: "forex",
    source: "twelvedata",
    providerSymbol: "USD/CAD",
    decimals: 4,
  },
  {
    symbol: "SPY",
    name: "S&P 500 ETF (SPDR)",
    assetClass: "indices",
    source: "twelvedata",
    providerSymbol: "SPY",
    decimals: 2,
  },
  {
    symbol: "DIA",
    name: "Dow Jones ETF (SPDR)",
    assetClass: "indices",
    source: "twelvedata",
    providerSymbol: "DIA",
    decimals: 2,
  },
  {
    symbol: "QQQ",
    name: "Nasdaq-100 ETF (Invesco)",
    assetClass: "indices",
    source: "twelvedata",
    providerSymbol: "QQQ",
    decimals: 2,
  },
];

const bySymbol = new Map(CATALOG.map((i) => [i.symbol, i]));

export const instrument = (symbol: string) => bySymbol.get(symbol);
export const isCatalogSymbol = (symbol: string) => bySymbol.has(symbol);
export const instrumentsOf = (assetClass?: AssetClass) =>
  assetClass ? CATALOG.filter((i) => i.assetClass === assetClass) : [...CATALOG];
export const instrumentsFrom = (source: Instrument["source"]) =>
  CATALOG.filter((i) => i.source === source);
