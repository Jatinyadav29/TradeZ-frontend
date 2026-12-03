import React, { useEffect, useState } from "react";
import TradesAnalytics from "../Components/trades/TradesAnalytics";
import MasterDataTable from "../Components/trades/MasterDataTable";
import TradeFormModal from "../Components/trades/TradeFormModal";
import ImportModal from "../Components/trades/ImportModal";
import EmptyTradesState from "../Components/trades/EmptyTradesState";
import {
  useDeleteTrade,
  useMe,
  useTradesInfinite,
} from "../api/hooks/useTrades";
import { useAppAuth } from "../api/auth-context";
import { useByAsset, useEquity } from "../api/hooks/useAnalytics";

const selectCls =
  "bg-[#111] border border-white/10 rounded-lg py-2 px-3 text-xs sm:text-sm text-gray-200 focus:outline-none focus:border-emerald-500/50";

const Trades = () => {
  const { isDemo } = useAppAuth();
  const [search, setSearch] = useState("");
  const [symbol, setSymbol] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [side, setSide] = useState("");
  const [result, setResult] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [importOpen, setImportOpen] = useState(false);

  // Debounce the ticker search into the API filter
  useEffect(() => {
    const t = setTimeout(() => setSymbol(search.trim()), 400);
    return () => clearTimeout(t);
  }, [search]);

  const query = useTradesInfinite({ symbol, side, result });
  const me = useMe();
  const del = useDeleteTrade();
  const trades = query.data?.trades ?? [];
  const filtered = !!(symbol || side || result);
  const noTradesAtAll = query.isSuccess && trades.length === 0 && !filtered;
  const equity = useEquity("ALL");
  const assets = useByAsset();
  const startingBalance =
    equity.data?.startingBalance ??
    me.data?.accounts?.[0]?.startingBalance ??
    0;

  const openAdd = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (trade) => {
    setEditing(trade);
    setFormOpen(true);
  };
  const remove = (trade) => {
    if (window.confirm(`Delete ${trade.symbol} trade? This can't be undone.`))
      del.mutate(trade._id);
  };

  return (
    <div className="w-full max-w-400 mx-auto pb-12 animate-in fade-in duration-500">
      <div className="mb-6 sm:mb-8">
        <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
          Trade History
        </h1>
        <p className="text-sm text-gray-500 mt-1 font-medium">
          Review, analyze, and journal your past executions.
        </p>
      </div>

      <TradesAnalytics
        equityPoints={equity.data?.points}
        startingBalance={startingBalance}
        assets={assets.data?.items}
      />

      <div className="bg-[#0a0a0a] border border-white/5 rounded-t-2xl sm:rounded-t-[2rem] p-4 sm:p-6 flex flex-col sm:flex-row items-center justify-between gap-4 border-b-0 relative z-10">
        <div className="flex items-center gap-4 w-full sm:w-auto">
          <div className="relative w-full sm:w-64 group">
            <svg
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 group-focus-within:text-emerald-500 transition-colors"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ticker..."
              className="w-full bg-[#111] border border-white/10 rounded-lg py-2 sm:py-2.5 pl-10 pr-4 text-xs sm:text-sm text-gray-200 focus:outline-none focus:border-emerald-500/50 transition-colors placeholder:text-gray-600"
            />
          </div>
          <span className="hidden lg:block text-xs font-medium text-gray-500 shrink-0">
            Showing {trades.length}
            {query.hasNextPage ? "+" : ""} executions
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0 hide-scrollbar">
          <button
            onClick={() => setShowFilters((v) => !v)}
            className={`flex items-center gap-2 px-3 py-2 sm:px-4 sm:py-2.5 bg-[#111] border hover:bg-white/5 rounded-lg text-xs sm:text-sm font-bold transition-colors shrink-0 ${side || result ? "border-emerald-500/40 text-emerald-400" : "border-white/10 text-gray-300"}`}
          >
            <svg
              className="w-4 h-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"
              />
            </svg>
            Filters
          </button>

          {!isDemo && (
            <button
              onClick={() => setImportOpen(true)}
              className="flex items-center gap-2 px-3 py-2 sm:px-4 sm:py-2.5 bg-[#111] border border-white/10 hover:bg-white/5 rounded-lg text-xs sm:text-sm font-bold text-gray-300 transition-colors shrink-0"
            >
              Import MT5 / CSV
            </button>
          )}

          <button
            onClick={openAdd}
            disabled={isDemo}
            title={isDemo ? "Sign up to add your own trades" : undefined}
            className="flex disabled:opacity-40 disabled:cursor-not-allowed items-center gap-1.5 px-3 py-2 sm:px-4 sm:py-2.5 bg-emerald-500 hover:bg-emerald-400 text-black rounded-lg text-xs sm:text-sm font-black transition-colors shadow-[0_0_15px_rgba(16,185,129,0.2)] shrink-0"
          >
            <svg
              className="w-4 h-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2.5}
                d="M12 4v16m8-8H4"
              />
            </svg>
            Add Trade
          </button>
        </div>
      </div>

      {showFilters && (
        <div className="bg-[#0a0a0a] border-x border-white/5 px-4 sm:px-6 pb-4 flex flex-wrap items-center gap-3 relative z-10">
          <select
            className={selectCls}
            value={side}
            onChange={(e) => setSide(e.target.value)}
            aria-label="Side"
          >
            <option value="">All sides</option>
            <option value="long">Long</option>
            <option value="short">Short</option>
          </select>
          <select
            className={selectCls}
            value={result}
            onChange={(e) => setResult(e.target.value)}
            aria-label="Result"
          >
            <option value="">All results</option>
            <option value="win">Wins</option>
            <option value="loss">Losses</option>
            <option value="breakeven">Break-even</option>
          </select>
          {(side || result) && (
            <button
              onClick={() => {
                setSide("");
                setResult("");
              }}
              className="text-xs font-bold text-gray-500 hover:text-white"
            >
              Clear
            </button>
          )}
        </div>
      )}

      <div className="bg-[#0a0a0a] border border-white/5 border-t-0 rounded-b-2xl sm:rounded-b-[2rem] p-6 text-center text-gray-500 min-h-100 flex flex-col items-center justify-center">
        {query.isPending ? (
          <p className="text-sm">Loading trades…</p>
        ) : query.isError ? (
          <p className="text-sm text-red-400">{query.error.message}</p>
        ) : noTradesAtAll ? (
          <EmptyTradesState
            bare
            onAdd={openAdd}
            onImport={() => setImportOpen(true)}
          />
        ) : (
          <MasterDataTable
            trades={trades}
            onEdit={isDemo ? undefined : openEdit}
            onDelete={isDemo ? undefined : remove}
          />
        )}
        {query.hasNextPage && (
          <button
            onClick={() => query.fetchNextPage()}
            disabled={query.isFetchingNextPage}
            className="mt-4 px-4 py-2 rounded-lg text-xs font-bold bg-[#111] border border-white/10 text-gray-300 hover:bg-white/5 disabled:opacity-50"
          >
            {query.isFetchingNextPage ? "Loading…" : "Load more"}
          </button>
        )}
      </div>

      <TradeFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        trade={editing}
      />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
};

export default Trades;
