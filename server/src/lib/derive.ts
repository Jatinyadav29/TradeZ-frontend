/**
 * Derived trade fields. Computed on the server only — client values are ignored (ADR-4).
 * `qty` is in units of the traded instrument (not lots).
 */
export type Side = "long" | "short";
export type Session = "Asia" | "London" | "Overlap" | "New York";

export interface PnlInput {
  side: Side;
  entryPrice: number;
  exitPrice: number;
  qty: number;
  fees?: number;
}

export function computePnl({ side, entryPrice, exitPrice, qty, fees = 0 }: PnlInput): number {
  const direction = side === "long" ? 1 : -1;
  return (exitPrice - entryPrice) * qty * direction - fees;
}

/** R multiple = pnl ÷ initial risk. Null when there is no stop or the risk is zero. */
export function computeRMultiple(
  pnl: number,
  entryPrice: number,
  qty: number,
  stopLoss?: number | null,
): number | null {
  if (stopLoss === undefined || stopLoss === null) return null;
  const risk = Math.abs(entryPrice - stopLoss) * qty;
  if (risk === 0) return null;
  return pnl / risk;
}

/**
 * Market session from the trade's open time (UTC hour):
 * Asia 21–07, London 07–12, Overlap (London + NY) 12–16, New York 16–21.
 */
export function computeSession(openedAt: Date): Session {
  const h = openedAt.getUTCHours();
  if (h >= 7 && h < 12) return "London";
  if (h >= 12 && h < 16) return "Overlap";
  if (h >= 16 && h < 21) return "New York";
  return "Asia";
}

export interface DerivableTrade extends PnlInput {
  stopLoss?: number | null;
  openedAt: Date;
}

export function deriveTradeFields(t: DerivableTrade) {
  const pnl = computePnl(t);
  return {
    pnl,
    rMultiple: computeRMultiple(pnl, t.entryPrice, t.qty, t.stopLoss),
    session: computeSession(t.openedAt),
  };
}
