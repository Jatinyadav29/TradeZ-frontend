import React, { useState } from "react";
import { LineChart, Line, ResponsiveContainer, YAxis } from "recharts";
import { useMarketQuotes } from "../../api/hooks/useMarket";

const TABS = { Forex: "forex", Crypto: "crypto", Indices: "indices" };

/** Shown next to the name whenever a price isn't live (never a frozen number as live). */
const STATUS_LABEL = {
  delayed: "Delayed",
  closed: "Market closed",
  stale: "Stale",
  unavailable: "Unavailable",
};

const WatchlistTable = () => {
  const [activeTab, setActiveTab] = useState("Forex");
  const { rows: activeData, isLoading, isError } = useMarketQuotes(TABS[activeTab]);

  return (
    <div className="h-full bg-[#0a0a0a] border border-white/5 rounded-2xl sm:rounded-[2rem] shadow-2xl flex flex-col overflow-hidden">
      <div className="p-5 sm:p-6 border-b border-white/5">
        <h3 className="text-xl sm:text-2xl font-black text-white tracking-tight">
          Market Overview
        </h3>
        <p className="text-xs sm:text-sm text-gray-500 mt-1 font-medium">
          Live quotes and 7-day trends.
        </p>

        <div className="flex items-center gap-2 mt-6 overflow-x-auto hide-scrollbar pb-1">
          {Object.keys(TABS).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap ${
                activeTab === tab
                  ? "bg-white/10 text-white"
                  : "bg-[#111] text-gray-500 hover:text-gray-300 hover:bg-white/5"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto hide-scrollbar">
        <table className="w-full text-left border-collapse min-w-125">
          <thead className="sticky top-0 z-10 bg-[#0a0a0a]/95 backdrop-blur-xl">
            <tr className="border-b border-white/10 text-gray-500">
              <th className="py-3 px-6 text-[10px] font-bold uppercase tracking-widest">
                Symbol
              </th>
              <th className="py-3 px-6 text-[10px] font-bold uppercase tracking-widest text-right">
                Price
              </th>
              <th className="py-3 px-6 text-[10px] font-bold uppercase tracking-widest text-right">
                24h Change
              </th>
              <th className="py-3 px-6 text-[10px] font-bold uppercase tracking-widest text-center w-32">
                7D Trend
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {(isLoading || isError) && (
              <tr>
                <td colSpan={4} className="py-8 px-6 text-center text-xs text-gray-500 font-medium">
                  {isError ? "Market data is unavailable right now." : "Loading quotes…"}
                </td>
              </tr>
            )}
            {activeData.map((asset) => {
              const isPositive = asset.isUp;
              const statusLabel = STATUS_LABEL[asset.status];
              const colorClass = isPositive
                ? "text-emerald-400"
                : "text-red-400";
              const strokeColor = isPositive ? "#10b981" : "#ef4444";

              return (
                <tr
                  key={asset.symbol}
                  className="hover:bg-white/2 transition-colors group cursor-pointer"
                >
                  <td className="py-3 sm:py-4 px-6">
                    <div className="flex flex-col">
                      <span className="font-bold text-white text-sm">
                        {asset.symbol}
                      </span>
                      <span className="text-[10px] text-gray-500 font-medium truncate w-32 sm:w-auto">
                        {asset.name}
                        {statusLabel && (
                          <span
                            data-testid={`status-${asset.symbol}`}
                            className={
                              asset.status === "stale"
                                ? "text-yellow-500"
                                : "text-gray-600"
                            }
                          >
                            {" · "}
                            {statusLabel}
                          </span>
                        )}
                      </span>
                    </div>
                  </td>

                  <td className="py-3 sm:py-4 px-6 text-right font-mono font-bold text-sm text-gray-200">
                    {asset.price === null
                      ? "—"
                      : `${activeTab === "Forex" ? "" : "$"}${asset.price.toLocaleString(
                          undefined,
                          {
                            minimumFractionDigits: asset.decimals,
                            maximumFractionDigits: asset.decimals,
                          },
                        )}`}
                  </td>

                  <td className="py-3 sm:py-4 px-6 text-right">
                    <span
                      className={`inline-flex items-center justify-end font-mono font-black text-xs sm:text-sm ${colorClass}`}
                    >
                      {asset.changePercent === null
                        ? "—"
                        : `${isPositive ? "+" : ""}${asset.changePercent.toFixed(2)}%`}
                    </span>
                  </td>

                  <td className="py-3 sm:py-4 px-6 w-32 h-14">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={asset.sparkline}>
                        <YAxis domain={["dataMin", "dataMax"]} hide />
                        <Line
                          type="monotone"
                          dataKey="price"
                          stroke={strokeColor}
                          strokeWidth={2}
                          dot={false}
                          isAnimationActive={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default WatchlistTable;
