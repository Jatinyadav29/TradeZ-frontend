import React, { useState } from "react";
import Modal from "./Modal";
import { useImportCommit, useImportPreview } from "../../api/hooks/useTrades";

const fmt = (n) => (n >= 0 ? "+" : "-") + "$" + Math.abs(n).toFixed(2);

/** CSV import: upload → preview (counts, errors, sample) → commit. */
const ImportModal = ({ open, onClose }) => {
  const [file, setFile] = useState(null);
  const preview = useImportPreview();
  const commit = useImportCommit();
  const p = preview.data;

  const close = () => {
    setFile(null);
    preview.reset();
    commit.reset();
    onClose();
  };

  return (
    <Modal open={open} onClose={close} title="Import trades from CSV" wide>
      {!commit.data && (
        <>
          <p className="text-sm text-gray-400 mb-4">
            Supports the MT5{" "}
            <span className="text-gray-200">History → Positions</span> export,
            or any CSV with columns for symbol, side, entry, exit, quantity,
            open time and close time.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                preview.reset();
              }}
              className="text-sm text-gray-300 file:mr-3 file:px-4 file:py-2 file:rounded-lg file:border-0 file:bg-white/5 file:text-gray-200 file:font-bold hover:file:bg-white/10"
            />
            <button
              disabled={!file || preview.isPending}
              onClick={() => preview.mutate({ file })}
              className="px-4 py-2 rounded-lg text-sm font-bold bg-[#111] border border-white/10 text-gray-200 hover:bg-white/5 disabled:opacity-40"
            >
              {preview.isPending ? "Reading…" : "Preview"}
            </button>
          </div>
          {preview.error && (
            <p className="text-sm text-red-400 mt-3">{preview.error.message}</p>
          )}
        </>
      )}

      {p && !commit.data && (
        <div className="mt-6 space-y-4">
          <div className="grid grid-cols-3 gap-3 text-center">
            <Stat label="Ready" value={p.validCount} tone="text-emerald-400" />
            <Stat
              label="Errors"
              value={p.errorCount}
              tone={p.errorCount ? "text-red-400" : "text-gray-400"}
            />
            <Stat
              label="Format"
              value={p.format.toUpperCase()}
              tone="text-gray-200"
            />
          </div>

          {p.errors.length > 0 && (
            <div className="bg-red-500/5 border border-red-500/20 rounded-lg p-3 max-h-32 overflow-y-auto text-xs text-red-300 font-mono space-y-1">
              {p.errors.map((e) => (
                <div key={`${e.row}-${e.message}`}>
                  Row {e.row}: {e.message}
                </div>
              ))}
            </div>
          )}

          {p.sample.length > 0 && (
            <div className="border border-white/5 rounded-lg overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-gray-500 uppercase tracking-widest text-[10px]">
                  <tr className="border-b border-white/5">
                    {[
                      "Symbol",
                      "Side",
                      "Qty",
                      "Entry",
                      "Exit",
                      "Closed",
                      "P&L",
                    ].map((h) => (
                      <th key={h} className="py-2 px-3 text-left">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-gray-300 font-mono">
                  {p.sample.map((t, i) => {
                    const pnl =
                      (t.exitPrice - t.entryPrice) *
                        t.qty *
                        (t.side === "long" ? 1 : -1) -
                      (t.fees ?? 0);
                    return (
                      <tr key={i} title={t.warning ?? ""}>
                        <td className="py-1.5 px-3 font-sans font-bold text-white">
                          {t.symbol}
                        </td>
                        <td className="py-1.5 px-3">{t.side}</td>
                        <td className="py-1.5 px-3">{t.qty}</td>
                        <td className="py-1.5 px-3">{t.entryPrice}</td>
                        <td className="py-1.5 px-3">{t.exitPrice}</td>
                        <td className="py-1.5 px-3">
                          {new Date(t.closedAt).toLocaleString()}
                        </td>
                        <td
                          className={`py-1.5 px-3 ${pnl >= 0 ? "text-emerald-400" : "text-red-400"}`}
                        >
                          {fmt(pnl)}
                          {t.warning ? " ⚠" : ""}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {p.validCount > p.sample.length && (
                <p className="text-[11px] text-gray-500 px-3 py-2">
                  Showing {p.sample.length} of {p.validCount} rows.
                </p>
              )}
            </div>
          )}

          <div className="flex justify-end gap-3">
            <button
              onClick={close}
              className="px-4 py-2.5 rounded-lg text-sm font-bold text-gray-300 bg-[#111] border border-white/10 hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              disabled={p.validCount === 0 || commit.isPending}
              onClick={() => commit.mutate(p.batchId)}
              className="px-5 py-2.5 rounded-lg text-sm font-black text-black bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40"
            >
              {commit.isPending
                ? "Importing…"
                : `Import ${p.validCount} trades`}
            </button>
          </div>
          {commit.error && (
            <p className="text-sm text-red-400">{commit.error.message}</p>
          )}
        </div>
      )}

      {commit.data && (
        <div className="text-center py-6">
          <p className="text-2xl font-black text-emerald-400">
            {commit.data.imported} trades imported
          </p>
          <button
            onClick={close}
            className="mt-6 px-5 py-2.5 rounded-lg text-sm font-black text-black bg-emerald-500 hover:bg-emerald-400"
          >
            Done
          </button>
        </div>
      )}
    </Modal>
  );
};

const Stat = ({ label, value, tone }) => (
  <div className="bg-[#111] border border-white/5 rounded-lg py-3">
    <div className={`text-xl font-black ${tone}`}>{value}</div>
    <div className="text-[10px] text-gray-500 font-bold uppercase tracking-widest mt-1">
      {label}
    </div>
  </div>
);

export default ImportModal;
