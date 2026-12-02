import { parse as parseCsvText } from "csv-parse/sync";
import { createTradeSchema, type CreateTradeInput } from "../validators/trade.js";
import { computePnl } from "./derive.js";
import { classifySymbol } from "./instruments.js";

export const MAX_IMPORT_ROWS = 5000;

export type ImportFormat = "mt5" | "generic";
export type ImportRow = Omit<CreateTradeInput, "accountId"> & {
  /** Profit reported by the broker (MT5 only) — for the preview, never stored as pnl. */
  brokerProfit?: number;
  warning?: string;
};
export interface RowError {
  row: number;
  message: string;
}
export interface ParsedImport {
  format: ImportFormat;
  rows: ImportRow[];
  rowErrors: RowError[];
}

/** Generic CSV: our field → accepted header names (lower-cased, spaces/underscores removed). */
const GENERIC_HEADERS: Record<string, string[]> = {
  symbol: ["symbol", "instrument", "pair", "ticker", "asset"],
  side: ["side", "type", "direction"],
  entryPrice: ["entryprice", "entry", "openprice", "priceopen"],
  exitPrice: ["exitprice", "exit", "closeprice", "priceclose"],
  qty: ["qty", "quantity", "size", "units"],
  openedAt: ["openedat", "opentime", "entrytime", "opendate", "timeopen"],
  closedAt: ["closedat", "closetime", "exittime", "closedate", "timeclose"],
  stopLoss: ["stoploss", "sl", "stop"],
  takeProfit: ["takeprofit", "tp", "target"],
  fees: ["fees", "fee", "commission", "costs"],
  assetClass: ["assetclass", "class", "market"],
  setup: ["setup", "strategy"],
  tags: ["tags", "tag"],
  notes: ["notes", "note", "comment"],
};

const norm = (h: string) => h.toLowerCase().replace(/[\s_\-/]/g, "");

function num(v: string | undefined): number | undefined {
  if (v === undefined) return undefined;
  const t = v.replace(/[\s,]/g, "");
  if (t === "") return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

/** MT5 dates look like "2026.05.01 08:00:00" (broker server time, treated as UTC). */
function mt5Date(v: string | undefined): Date | undefined {
  if (!v) return undefined;
  const m = v.trim().match(/^(\d{4})[.\-/](\d{2})[.\-/](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return new Date(NaN);
  const [, y, mo, d, h, mi, s] = m;
  return new Date(Date.UTC(+y!, +mo! - 1, +d!, +h!, +mi!, +(s ?? 0)));
}

function side(v: string | undefined): string | undefined {
  const t = v?.trim().toLowerCase();
  if (!t) return undefined;
  if (["buy", "long", "b"].includes(t)) return "long";
  if (["sell", "short", "s"].includes(t)) return "short";
  return t;
}

/** Pick the delimiter that splits the header line the most. */
function detectDelimiter(text: string): string {
  const header = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = [",", ";", "\t"].map((d) => [d, header.split(d).length] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0]![0];
}

function readRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  return parseCsvText(clean, {
    skip_empty_lines: true,
    relax_column_count: true,
    trim: true,
    delimiter: detectDelimiter(clean),
  }) as string[][];
}

/** MT5 "Positions" table: Time,Position,Symbol,Type,Volume,Price,S / L,T / P,Time,Price,Commission,Swap,Profit */
export function looksLikeMt5(header: string[]): boolean {
  const h = header.map(norm);
  return (
    h.includes("position") &&
    h.includes("symbol") &&
    h.includes("volume") &&
    h.filter((x) => x === "time").length >= 2 &&
    h.filter((x) => x === "price").length >= 2
  );
}

function validate(candidate: Record<string, unknown>, rowNo: number, out: ParsedImport) {
  const r = createTradeSchema.safeParse(candidate);
  if (!r.success) {
    out.rowErrors.push({
      row: rowNo,
      message: r.error.issues.map((i) => `${i.path.join(".") || "row"}: ${i.message}`).join("; "),
    });
    return null;
  }
  const { accountId: _ignored, ...row } = r.data;
  return row as ImportRow;
}

function parseMt5(table: string[][], out: ParsedImport) {
  const header = table[0]!.map(norm);
  const idx = (name: string, nth = 0) =>
    header.reduce<number[]>((a, h, i) => (h === name ? [...a, i] : a), [])[nth] ?? -1;
  const col = {
    openTime: idx("time", 0),
    symbol: idx("symbol"),
    type: idx("type"),
    volume: idx("volume"),
    openPrice: idx("price", 0),
    sl: idx("sl"),
    tp: idx("tp"),
    closeTime: idx("time", 1),
    closePrice: idx("price", 1),
    commission: idx("commission"),
    swap: idx("swap"),
    profit: idx("profit"),
  };
  const get = (r: string[], i: number) => (i >= 0 ? r[i] : undefined);

  table.slice(1).forEach((r, i) => {
    const rowNo = i + 2;
    const type = get(r, col.type)?.toLowerCase();
    if (!type || !["buy", "sell"].includes(type)) return; // balance/deposit/summary lines
    const inst = classifySymbol(get(r, col.symbol) ?? "");
    const lots = num(get(r, col.volume));
    const commission = num(get(r, col.commission)) ?? 0;
    const swap = num(get(r, col.swap)) ?? 0;
    const sl = num(get(r, col.sl));
    const tp = num(get(r, col.tp));
    const row = validate(
      {
        symbol: inst.symbol,
        assetClass: inst.assetClass,
        side: side(type),
        entryPrice: num(get(r, col.openPrice)),
        exitPrice: num(get(r, col.closePrice)),
        qty: lots === undefined ? undefined : lots * inst.contractSize,
        stopLoss: sl ? sl : null,
        takeProfit: tp ? tp : null,
        // MT5 reports commission/swap as signed cash flows; a positive swap is income, not a fee.
        fees: Math.max(0, -(commission + swap)),
        openedAt: mt5Date(get(r, col.openTime)),
        closedAt: mt5Date(get(r, col.closeTime)),
      },
      rowNo,
      out,
    );
    if (!row) return;
    const brokerProfit = num(get(r, col.profit));
    if (brokerProfit !== undefined && !Number.isNaN(brokerProfit)) {
      row.brokerProfit = brokerProfit + commission + swap;
      const ours = computePnl(row);
      const diff = Math.abs(ours - row.brokerProfit);
      if (diff > 1 && diff > Math.abs(row.brokerProfit) * 0.02) {
        row.warning = `P&L ${ours.toFixed(2)} differs from broker ${row.brokerProfit.toFixed(2)} (contract size or account currency)`;
      }
    }
    out.rows.push(row);
  });
}

function parseGeneric(table: string[][], out: ParsedImport, mapping: Record<string, string> = {}) {
  const header = table[0]!.map(norm);
  const colOf: Record<string, number> = {};
  for (const [field, aliases] of Object.entries(GENERIC_HEADERS)) {
    const wanted = mapping[field] ? [norm(mapping[field]!)] : aliases;
    colOf[field] = header.findIndex((h) => wanted.includes(h));
  }
  const missing = [
    "symbol",
    "side",
    "entryPrice",
    "exitPrice",
    "qty",
    "openedAt",
    "closedAt",
  ].filter((f) => colOf[f]! < 0);
  if (missing.length) {
    out.rowErrors.push({ row: 1, message: `Missing columns: ${missing.join(", ")}` });
    return;
  }
  const get = (r: string[], f: string) => (colOf[f]! >= 0 ? r[colOf[f]!] : undefined);
  const date = (v?: string) =>
    v && /^\d{4}\.\d{2}\.\d{2}/.test(v) ? mt5Date(v) : v ? new Date(v) : undefined;

  table.slice(1).forEach((r, i) => {
    const rowNo = i + 2;
    const inst = classifySymbol(get(r, "symbol") ?? "");
    const assetClass = get(r, "assetClass")?.toLowerCase() || inst.assetClass;
    const tags = get(r, "tags")
      ?.split(/[;|]/)
      .map((t) => t.trim())
      .filter(Boolean);
    const sl = num(get(r, "stopLoss"));
    const tp = num(get(r, "takeProfit"));
    const row = validate(
      {
        symbol: inst.symbol,
        assetClass,
        side: side(get(r, "side")),
        entryPrice: num(get(r, "entryPrice")),
        exitPrice: num(get(r, "exitPrice")),
        qty: num(get(r, "qty")),
        stopLoss: sl ? sl : null,
        takeProfit: tp ? tp : null,
        fees: Math.abs(num(get(r, "fees")) ?? 0),
        openedAt: date(get(r, "openedAt")),
        closedAt: date(get(r, "closedAt")),
        setup: get(r, "setup") || undefined,
        tags: tags ?? [],
        notes: get(r, "notes") || undefined,
      },
      rowNo,
      out,
    );
    if (row) out.rows.push(row);
  });
}

/** Pure: CSV text → validated rows + per-row errors. Never throws on bad rows. */
export function parseTradeCsv(
  text: string,
  opts: { format?: ImportFormat; mapping?: Record<string, string> } = {},
): ParsedImport {
  let table: string[][];
  try {
    table = readRows(text);
  } catch (err) {
    return {
      format: opts.format ?? "generic",
      rows: [],
      rowErrors: [{ row: 0, message: `Unreadable CSV: ${(err as Error).message}` }],
    };
  }
  if (table.length < 2) {
    return {
      format: opts.format ?? "generic",
      rows: [],
      rowErrors: [{ row: 0, message: "CSV has no data rows" }],
    };
  }
  if (table.length - 1 > MAX_IMPORT_ROWS) {
    return {
      format: opts.format ?? "generic",
      rows: [],
      rowErrors: [{ row: 0, message: `Too many rows (max ${MAX_IMPORT_ROWS})` }],
    };
  }
  const format = opts.format ?? (looksLikeMt5(table[0]!) ? "mt5" : "generic");
  const out: ParsedImport = { format, rows: [], rowErrors: [] };
  if (format === "mt5") parseMt5(table, out);
  else parseGeneric(table, out, opts.mapping);
  return out;
}
