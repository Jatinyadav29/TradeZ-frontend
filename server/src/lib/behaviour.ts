/**
 * Behaviour stats over closed trades in time order (pure): streaks, results right after losses, and the
 * average R of winners vs losers. Input rows come from sequencePipeline.
 */

export interface SeqTrade {
  pnl: number;
  r: number | null;
}

export interface BehaviourStats {
  longestWinStreak: number;
  longestLossStreak: number;
  /** Positive = current run of wins, negative = current run of losses, 0 = last trade breakeven / none. */
  currentStreak: number;
  avgRWinners: number | null;
  avgRLosers: number | null;
  /** Trades taken right after a losing trade. */
  afterLoss: { trades: number; winRate: number | null };
  /** Trades taken right after two losing trades in a row. */
  afterTwoLosses: { trades: number; winRate: number | null };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);

export function behaviourStats(seq: readonly SeqTrade[]): BehaviourStats {
  let longestWin = 0;
  let longestLoss = 0;
  let run = 0; // signed
  let afterLoss = 0;
  let afterLossWins = 0;
  let afterTwo = 0;
  let afterTwoWins = 0;
  const rWin: number[] = [];
  const rLoss: number[] = [];

  seq.forEach((t, i) => {
    const prev = seq[i - 1];
    const prev2 = seq[i - 2];
    if (prev && prev.pnl < 0) {
      afterLoss++;
      if (t.pnl > 0) afterLossWins++;
      if (prev2 && prev2.pnl < 0) {
        afterTwo++;
        if (t.pnl > 0) afterTwoWins++;
      }
    }
    if (t.pnl > 0) {
      run = run > 0 ? run + 1 : 1;
      if (t.r !== null) rWin.push(t.r);
    } else if (t.pnl < 0) {
      run = run < 0 ? run - 1 : -1;
      if (t.r !== null) rLoss.push(t.r);
    } else {
      run = 0;
    }
    longestWin = Math.max(longestWin, run);
    longestLoss = Math.max(longestLoss, -run);
  });

  return {
    longestWinStreak: longestWin,
    longestLossStreak: longestLoss,
    currentStreak: run,
    avgRWinners: mean(rWin),
    avgRLosers: mean(rLoss),
    afterLoss: { trades: afterLoss, winRate: pct(afterLossWins, afterLoss) },
    afterTwoLosses: { trades: afterTwo, winRate: pct(afterTwoWins, afterTwo) },
  };
}
