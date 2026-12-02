import React from "react";

export const CardSkeleton = ({ className = "" }) => (
  <div
    className={`h-full min-h-60 bg-[#0a0a0a] border border-white/5 rounded-2xl sm:rounded-[2rem] animate-pulse ${className}`}
  />
);

export const CardError = ({ error, onRetry }) => (
  <div className="h-full min-h-40 bg-[#0a0a0a] border border-red-500/20 rounded-2xl sm:rounded-[2rem] p-6 flex flex-col items-center justify-center gap-3 text-center">
    <p className="text-sm text-red-400">
      {error?.message ?? "Something went wrong"}
    </p>
    {onRetry && (
      <button
        onClick={onRetry}
        className="text-xs font-bold text-gray-300 hover:text-white"
      >
        Retry
      </button>
    )}
  </div>
);
