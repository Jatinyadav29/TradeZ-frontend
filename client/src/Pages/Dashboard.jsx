import React, { useMemo, useState } from "react";
import { useSelector } from "react-redux";

import StatsPanel from "../Components/dashboard/StatsPanel";
import PerformanceChart from "../Components/dashboard/PerformanceChart";
import TradingObjectives from "../Components/dashboard/TradingObjectives";
import MonthlyPnL from "../Components/dashboard/MonthlyPnL";
import TopAssets from "../Components/dashboard/TopAssets";
import OrderFlowPnL from "../Components/dashboard/OrderFlowPnL";
import AIInsights from "../Components/dashboard/AIInsights";
import EmptyTradesState from "../Components/trades/EmptyTradesState";
import TradeFormModal from "../Components/trades/TradeFormModal";
import ImportModal from "../Components/trades/ImportModal";
import {
  CardError,
  CardSkeleton,
} from "../Components/dashboard/DashboardStates";
import {
  useByAsset,
  useCalendar,
  useEquity,
  useRecentTrades,
  useRisk,
  useSummary,
} from "../api/hooks/useAnalytics";
import { useMe } from "../api/hooks/useTrades";
import { useInsights } from "../api/hooks/useInsights";

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/** Every number on this page comes from /api/v1/analytics (Phase 2); the AI Insight card from /insights. */
const Dashboard = () => {
  const accountId = useSelector((s) => s.ui.accountId) ?? undefined;
  const [month, setMonth] = useState(thisMonth);
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const summary = useSummary(accountId);
  const equity = useEquity("ALL", accountId);
  const risk = useRisk(accountId);
  const calendar = useCalendar(month, accountId);
  const assets = useByAsset(accountId);
  const recent = useRecentTrades(8);
  const insights = useInsights(accountId);
  const me = useMe();
  const account =
    me.data?.accounts?.find((a) => a._id === accountId) ??
    me.data?.accounts?.[0];

  const chartData = useMemo(() => {
    const pts = equity.data?.points ?? [];
    if (pts.length === 0) return [];
    const start = {
      date: "Start",
      rawDate: null,
      balance: equity.data.startingBalance,
      pnl: 0,
    };
    return [
      start,
      ...pts.map((p) => ({
        date: new Date(`${p.date}T00:00:00`).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
        }),
        rawDate: p.date,
        balance: p.equity,
        pnl: p.pnl,
      })),
    ];
  }, [equity.data]);

  const calendarDays = useMemo(() => {
    const [y, m] = month.split("-").map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const byDate = new Map((calendar.data?.days ?? []).map((d) => [d.date, d]));
    return Array.from({ length: daysInMonth }, (_, i) => {
      const date = `${month}-${String(i + 1).padStart(2, "0")}`;
      const d = byDate.get(date);
      return {
        day: i + 1,
        date,
        pnl: d?.pnl ?? 0,
        hasTrades: !!d,
        trades: d?.trades ?? 0,
      };
    });
  }, [calendar.data, month]);

  const recentExecutions = recent.data ?? [];
  const maxAbsPnl = Math.max(
    ...recentExecutions.map((t) => Math.abs(t.pnl)),
    1,
  );

  const shiftMonth = (delta) => {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const s = summary.data;
  const noTrades = s?.trades === 0;

  return (
    <div className="w-full max-w-400 mx-auto space-y-6 sm:space-y-8 pb-12 animate-in fade-in duration-500">
      {summary.isError ? (
        <CardError error={summary.error} onRetry={summary.refetch} />
      ) : !s ? (
        <CardSkeleton className="min-h-32" />
      ) : (
        <StatsPanel
          accountBalance={s.balance}
          totalPnL={s.netPnl}
          roi={s.roi ?? 0}
          winRate={s.winRate}
          tradesCount={s.trades}
          profitFactor={
            s.profitFactor === null
              ? s.trades
                ? "MAX"
                : "—"
              : s.profitFactor.toFixed(2)
          }
        />
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 h-full">
          {noTrades ? (
            <EmptyTradesState
              onAdd={() => setFormOpen(true)}
              onImport={() => setImportOpen(true)}
            />
          ) : equity.isError ? (
            <CardError error={equity.error} onRetry={equity.refetch} />
          ) : !equity.data ? (
            <CardSkeleton />
          ) : (
            <PerformanceChart chartData={chartData} />
          )}
        </div>
        <div className="xl:col-span-1 h-full">
          {risk.isError ? (
            <CardError error={risk.error} onRetry={risk.refetch} />
          ) : !risk.data ? (
            <CardSkeleton />
          ) : (
            <TradingObjectives risk={risk.data} phase={account?.phase} />
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 h-full">
          {calendar.isError ? (
            <CardError error={calendar.error} onRetry={calendar.refetch} />
          ) : (
            <MonthlyPnL
              month={month}
              calendarDays={calendarDays}
              onPrev={() => shiftMonth(-1)}
              onNext={() => shiftMonth(1)}
              canGoNext={month < thisMonth()}
            />
          )}
        </div>
        <div className="xl:col-span-1 h-full">
          {assets.isError ? (
            <CardError error={assets.error} onRetry={assets.refetch} />
          ) : !assets.data ? (
            <CardSkeleton />
          ) : (
            <TopAssets items={assets.data.items} />
          )}
        </div>
      </div>

      {!noTrades &&
        (insights.isError ? (
          <CardError error={insights.error} onRetry={insights.refetch} />
        ) : !insights.data ? (
          <CardSkeleton className="min-h-48" />
        ) : (
          <AIInsights card={insights.data} />
        ))}

      {recentExecutions.length > 0 && (
        <OrderFlowPnL
          recentExecutions={recentExecutions}
          maxAbsPnl={maxAbsPnl}
        />
      )}

      <TradeFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        trade={null}
      />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
};

export default Dashboard;
