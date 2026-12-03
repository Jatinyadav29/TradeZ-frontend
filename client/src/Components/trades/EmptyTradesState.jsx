import React from "react";
import { useAppAuth } from "../../api/auth-context";
import ExploreDemoButton from "../ExploreDemoButton";

const primaryBtn =
  "flex items-center justify-center gap-1.5 px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-black rounded-lg text-xs sm:text-sm font-black transition-colors shadow-[0_0_15px_rgba(16,185,129,0.2)]";
const secondaryBtn =
  "flex items-center justify-center gap-2 px-4 py-2.5 bg-[#111] border border-white/10 hover:bg-white/5 rounded-lg text-xs sm:text-sm font-bold text-gray-300 transition-colors w-full sm:w-auto";

/**
 * Shown when the user has no trades yet: next steps instead of empty charts.
 * `bare` drops the card chrome when it sits inside an existing card (Trades table).
 */
const EmptyTradesState = ({ onAdd, onImport, bare = false }) => {
  const { isDemo, isSignedIn } = useAppAuth();
  const canWrite = !isDemo; // demo is read-only (ADR-3)

  return (
    <section
      aria-label="No trades yet"
      className={
        bare
          ? "w-full flex flex-col items-center justify-center text-center py-10"
          : "h-full min-h-60 bg-[#0a0a0a] border border-white/5 rounded-2xl sm:rounded-[2rem] p-6 sm:p-8 shadow-2xl relative overflow-hidden flex flex-col items-center justify-center text-center"
      }
    >
      <div className="w-12 h-12 mb-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
        <svg
          className="w-6 h-6 text-emerald-500"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M3 17l6-6 4 4 8-8M14 7h7v7"
          />
        </svg>
      </div>
      <h3 className="text-lg sm:text-xl font-black text-white tracking-tight">
        No trades yet
      </h3>
      <p className="text-xs sm:text-sm text-gray-500 mt-1 font-medium max-w-sm">
        {canWrite
          ? "Log a trade or import your broker history. Your stats, equity curve and calendar fill in from there."
          : "This demo account has no trades to show."}
      </p>

      <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3 w-full sm:w-auto">
        {canWrite && (
          <>
            <button type="button" onClick={onAdd} className={primaryBtn}>
              <svg
                className="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2.5}
                  d="M12 4v16m8-8H4"
                />
              </svg>
              Add your first trade
            </button>
            <button type="button" onClick={onImport} className={secondaryBtn}>
              Import MT5 / CSV
            </button>
          </>
        )}
        {!isSignedIn && !isDemo && (
          <ExploreDemoButton className={secondaryBtn}>
            Explore the demo
          </ExploreDemoButton>
        )}
      </div>
    </section>
  );
};

export default EmptyTradesState;
