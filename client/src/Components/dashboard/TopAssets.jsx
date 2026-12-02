import React from "react";

/** Best and worst instruments by net P&L (replaces the mock leaderboard until real users opt in). */
const TopAssets = ({ items }) => {
  const best = items.slice(0, 3);
  const worst =
    items.length > 3
      ? items
          .slice(-2)
          .reverse()
          .filter((a) => a.netPnl < 0)
      : [];
  const max = Math.max(...items.map((a) => Math.abs(a.netPnl)), 1);

  const Row = ({ a }) => {
    const up = a.netPnl >= 0;
    return (
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-[#111] border border-white/10 flex items-center justify-center font-bold text-[10px] text-white shrink-0">
          {a.symbol.substring(0, 2)}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-bold text-white text-sm truncate">
              {a.symbol}
            </span>
            <span
              className={`font-mono font-black text-sm ${up ? "text-emerald-400" : "text-red-400"}`}
            >
              {up ? "+" : "-"}$
              {Math.abs(a.netPnl).toLocaleString(undefined, {
                maximumFractionDigits: 0,
              })}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 bg-[#111] rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full ${up ? "bg-emerald-500" : "bg-red-500"}`}
              style={{ width: `${(Math.abs(a.netPnl) / max) * 100}%` }}
            />
          </div>
          <span className="text-[10px] text-gray-500 font-medium">
            {a.trades} trades · {a.winRate.toFixed(0)}% win rate
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="h-full bg-[#0a0a0a] border border-white/5 rounded-2xl sm:rounded-[2rem] p-5 sm:p-6 shadow-2xl flex flex-col">
      <div className="mb-6">
        <h3 className="text-xl sm:text-2xl font-black text-white tracking-tight">
          Asset Performance
        </h3>
        <p className="text-xs text-gray-500 font-medium mt-0.5">
          Where your P&L comes from
        </p>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-gray-500 m-auto">No trades yet.</p>
      ) : (
        <div className="flex flex-col gap-5">
          {best.map((a) => (
            <Row key={a.symbol} a={a} />
          ))}
          {worst.length > 0 && (
            <>
              <div className="border-t border-white/5" />
              {worst.map((a) => (
                <Row key={a.symbol} a={a} />
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default TopAssets;
