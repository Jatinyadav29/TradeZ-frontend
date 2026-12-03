import React, { useState, useMemo } from "react";
import { useEconomicCalendar } from "../../api/hooks/useMarket";
import { timezoneLabel } from "../../api/adapters";

const EconomicCalendar = () => {
  const [activeTime, setActiveTime] = useState("Today");

  const [activeImpacts, setActiveImpacts] = useState(
    new Set(["High", "Medium", "Low"]),
  );

  const toggleImpact = (impact) => {
    const newImpacts = new Set(activeImpacts);
    if (newImpacts.has(impact)) {
      newImpacts.delete(impact);
    } else {
      newImpacts.add(impact);
    }
    setActiveImpacts(newImpacts);
  };

  const { data, isLoading, isError } = useEconomicCalendar();
  const unavailable = isError || data?.status === "unavailable";
  const filteredEvents = useMemo(() => {
    const allEvents = data?.events ?? [];
    return allEvents.filter((ev) => {
      const matchesTime =
        activeTime === "All" ||
        ev.day === activeTime ||
        (activeTime === "This Week" &&
          ev.day !== "Today" &&
          ev.day !== "Tomorrow");
      const matchesImpact = activeImpacts.has(ev.impact);

      return matchesTime && matchesImpact;
    });
  }, [data, activeTime, activeImpacts]);

  const getImpactColor = (impact) => {
    switch (impact) {
      case "High":
        return "bg-red-500";
      case "Medium":
        return "bg-yellow-500";
      case "Low":
        return "bg-emerald-500";
      default:
        return "bg-gray-500";
    }
  };

  const getImpactBadgeStyle = (impact) => {
    switch (impact) {
      case "High":
        return "bg-red-500/10 text-red-400 border-red-500/20";
      case "Medium":
        return "bg-yellow-500/10 text-yellow-400 border-yellow-500/20";
      case "Low":
        return "bg-emerald-500/10 text-emerald-400 border-emerald-500/20";
      default:
        return "bg-gray-500/10 text-gray-400 border-gray-500/20";
    }
  };

  return (
    <div className="h-full bg-[#0a0a0a] border border-white/5 rounded-2xl sm:rounded-[2rem] shadow-2xl flex flex-col overflow-hidden">
      <div className="p-5 sm:p-6 border-b border-white/5 shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-xl sm:text-2xl font-black text-white tracking-tight">
              Economic Calendar
            </h3>
            <p className="text-xs sm:text-sm text-gray-500 mt-1 font-medium">
              Track high-impact events moving the markets.
            </p>
          </div>

          <div className="flex items-center gap-2 text-[10px] sm:text-xs font-bold text-gray-400 bg-[#111] border border-white/10 px-3 py-1.5 rounded-lg w-fit">
            <span className="flex h-2 w-2 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
            {data?.timezone ? timezoneLabel(data.timezone) : "—"}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mt-6">
          <div className="flex bg-[#111] border border-white/10 rounded-lg p-1 w-full sm:w-auto overflow-x-auto hide-scrollbar">
            {["Today", "Tomorrow", "This Week", "All"].map((time) => (
              <button
                key={time}
                onClick={() => setActiveTime(time)}
                className={`flex-1 sm:flex-none px-3 sm:px-5 py-2 text-[10px] sm:text-xs font-bold rounded-md transition-all whitespace-nowrap ${
                  activeTime === time
                    ? "bg-white/10 text-white shadow-sm"
                    : "text-gray-500 hover:text-gray-300 hover:bg-white/5"
                }`}
              >
                {time}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 sm:gap-3 px-1 sm:px-4 sm:border-l border-white/10 overflow-x-auto hide-scrollbar pb-1 sm:pb-0">
            {["High", "Medium", "Low"].map((impact) => {
              const isActive = activeImpacts.has(impact);
              return (
                <button
                  key={impact}
                  onClick={() => toggleImpact(impact)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all border ${
                    isActive
                      ? "bg-white/5 border-white/10 text-white shadow-sm"
                      : "bg-transparent border-transparent text-gray-600 hover:bg-white/5"
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full transition-opacity ${getImpactColor(impact)} ${isActive ? "opacity-100" : "opacity-30"}`}
                  ></span>
                  {impact}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto hide-scrollbar p-2 sm:p-4 relative">
        {filteredEvents.length === 0 && !isLoading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-500 p-6 text-center">
            <svg
              className="w-12 h-12 mb-3 opacity-30"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <p className="font-bold text-sm">
              {unavailable
                ? "The economic calendar is unavailable right now."
                : "No events match your filters."}
            </p>
            <p className="text-xs mt-1 opacity-70">
              {unavailable
                ? "It refreshes every few hours — check back soon."
                : "Try adjusting the time or impact toggles above."}
            </p>
          </div>
        )}

        <div className="flex flex-col gap-2">
          {filteredEvents.map((ev) => (
            <div
              key={ev.id}
              className="grid grid-cols-1 md:grid-cols-12 items-center gap-4 p-4 rounded-xl bg-transparent hover:bg-white/2 border border-transparent hover:border-white/5 transition-all group"
            >
              <div className="md:col-span-4 flex items-center gap-3 sm:gap-4">
                <span className="text-[10px] sm:text-xs font-bold text-gray-500 w-16 shrink-0">
                  {ev.time}
                </span>

                <div className="flex items-center gap-2 w-16 shrink-0">
                  <div className="w-5 h-5 rounded-sm bg-white/10 text-[8px] flex items-center justify-center font-bold text-white shrink-0">
                    {ev.country}
                  </div>
                  <span className="text-xs sm:text-sm font-bold text-white">
                    {ev.currency}
                  </span>
                </div>

                <span
                  className={`px-2 py-0.5 rounded text-[9px] sm:text-[10px] font-black uppercase tracking-widest w-16 text-center shrink-0 border ${getImpactBadgeStyle(ev.impact)}`}
                >
                  {ev.impact}
                </span>
              </div>

              <div className="md:col-span-4">
                <span className="text-xs sm:text-sm font-bold text-gray-200 group-hover:text-emerald-400 transition-colors cursor-pointer line-clamp-2 md:line-clamp-1">
                  {ev.event}
                </span>
              </div>

              <div className="md:col-span-4 grid grid-cols-3 gap-2 border-t border-white/5 md:border-t-0 pt-3 md:pt-0">
                <div className="flex flex-col md:items-end">
                  <span className="text-[9px] sm:text-[10px] text-gray-600 font-bold uppercase tracking-widest">
                    Actual
                  </span>
                  <span
                    className={`text-xs sm:text-sm font-mono font-bold ${ev.actual !== "-" ? "text-emerald-400" : "text-white"}`}
                  >
                    {ev.actual}
                  </span>
                </div>
                <div className="flex flex-col md:items-end">
                  <span className="text-[9px] sm:text-[10px] text-gray-600 font-bold uppercase tracking-widest">
                    Forecast
                  </span>
                  <span className="text-xs sm:text-sm font-mono font-bold text-gray-400">
                    {ev.forecast}
                  </span>
                </div>
                <div className="flex flex-col md:items-end">
                  <span className="text-[9px] sm:text-[10px] text-gray-600 font-bold uppercase tracking-widest">
                    Previous
                  </span>
                  <span className="text-xs sm:text-sm font-mono font-bold text-gray-400">
                    {ev.previous}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default EconomicCalendar;
