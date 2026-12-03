import React from "react";

const SEVERITY = {
  good: {
    dot: "bg-emerald-500",
    ring: "border-emerald-500/20 bg-emerald-500/5",
    label: "text-emerald-400",
  },
  warning: {
    dot: "bg-amber-500",
    ring: "border-amber-500/20 bg-amber-500/5",
    label: "text-amber-400",
  },
  info: {
    dot: "bg-blue-500",
    ring: "border-blue-500/20 bg-blue-500/5",
    label: "text-blue-400",
  },
};

/** Observations from GET /insights: written by the model from computed stats, or by fixed rules. */
const AIInsights = ({ card }) => (
  <div className="h-full bg-[#0a0a0a] border border-white/5 rounded-2xl sm:rounded-[2rem] p-5 sm:p-6 shadow-2xl flex flex-col">
    <div className="flex items-start justify-between gap-4 mb-6">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-blue-500/10 flex items-center justify-center border border-blue-500/20 text-blue-500 shrink-0">
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
            />
          </svg>
        </div>
        <div>
          <h3 className="text-xl sm:text-2xl font-black text-white tracking-tight">
            AI Insight
          </h3>
          <p className="text-xs text-gray-500 font-medium mt-0.5">
            {card.basis}
          </p>
        </div>
      </div>
      <span
        title={card.model ?? "Computed by fixed rules"}
        className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-widest border shrink-0 ${
          card.isAi
            ? "bg-blue-500/10 text-blue-400 border-blue-500/20"
            : "bg-white/5 text-gray-400 border-white/10"
        }`}
      >
        {card.sourceLabel}
      </span>
    </div>

    <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {card.items.map((it) => {
        const s = SEVERITY[it.severity] ?? SEVERITY.info;
        return (
          <li
            key={it.key}
            className={`rounded-xl border p-4 ${s.ring}`}
            data-severity={it.severity}
          >
            <div className="flex items-center gap-2 mb-1.5">
              <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
              <p className={`text-sm font-bold ${s.label}`}>{it.title}</p>
            </div>
            <p className="text-sm text-gray-300 leading-snug">{it.body}</p>
          </li>
        );
      })}
    </ul>

    {card.note && (
      <p className="text-[11px] text-gray-500 font-medium mt-4">{card.note}</p>
    )}
  </div>
);

export default AIInsights;
