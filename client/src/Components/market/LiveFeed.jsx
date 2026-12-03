import React, { useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useMarketQuotes } from "../../api/hooks/useMarket";

const fmt = (q) =>
  q.price.toLocaleString(undefined, {
    minimumFractionDigits: q.decimals,
    maximumFractionDigits: q.decimals,
  });

const LiveFeed = () => {
  const tickerRef = useRef(null);
  const { rows } = useMarketQuotes();
  const marketData = rows.filter((q) => q.price !== null);

  useGSAP(() => {
    gsap.to(tickerRef.current, {
      xPercent: -50,
      repeat: -1,
      duration: 25,
      ease: "none",
    });
  });
  return (
    <div className="w-full bg-white/5 backdrop-blur-md border-b border-white/10 overflow-hidden py-3 z-50">
      <div ref={tickerRef} className="flex w-max whitespace-nowrap">
        {[...marketData, ...marketData].map((stock, index) => (
          <div
            key={index}
            className={`flex items-center gap-2 px-8 text-sm md:text-base tracking-wider
              ${
                stock.status === "stale"
                  ? "text-gray-500"
                  : stock.isUp
                    ? "text-emerald-400"
                    : "text-red-500"
              }
            `}
          >
            <span className="text-white">{stock.symbol}</span>

            <span>{fmt(stock)}</span>
            <span>
              {stock.isUp ? "↑" : "↓"} ({stock.changePercent?.toFixed(2)}%)
            </span>
            {stock.status === "stale" && <span className="text-xs">stale</span>}
          </div>
        ))}
      </div>
    </div>
  );
};

export default LiveFeed;
