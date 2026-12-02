import React, { useEffect, useState } from "react";
import Modal from "./Modal";
import { fromFormValues, toFormValues } from "../../api/adapters";
import { useCreateTrade, useUpdateTrade } from "../../api/hooks/useTrades";

const input =
  "w-full bg-[#111] border border-white/10 rounded-lg py-2 px-3 text-sm text-gray-200 focus:outline-none focus:border-emerald-500/50 placeholder:text-gray-600";
const label =
  "text-[10px] text-gray-500 font-bold uppercase tracking-widest mb-1 block";

const Field = ({ name, children, error, className = "" }) => (
  <label className={`block ${className}`}>
    <span className={label}>{name}</span>
    {children}
    {error && (
      <span className="text-[11px] text-red-400 mt-1 block">{error}</span>
    )}
  </label>
);

/** Add or edit a trade. P&L, R and session are calculated by the server. */
const TradeFormModal = ({ open, onClose, trade }) => {
  const isEdit = !!trade;
  const [values, setValues] = useState(() => toFormValues(trade));
  const create = useCreateTrade();
  const update = useUpdateTrade();
  const mutation = isEdit ? update : create;

  useEffect(() => {
    if (open) {
      setValues(toFormValues(trade));
      create.reset();
      update.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trade]);

  const set = (k) => (e) => setValues((v) => ({ ...v, [k]: e.target.value }));
  const fieldErrors = Object.fromEntries(
    (mutation.error?.details ?? []).map((d) => [d.path, d.message]),
  );

  const submit = async (e) => {
    e.preventDefault();
    const body = fromFormValues(values);
    try {
      if (isEdit) await update.mutateAsync({ id: trade._id, body });
      else await create.mutateAsync(body);
      onClose();
    } catch {
      /* shown below */
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? "Edit trade" : "Add trade"}
    >
      <form onSubmit={submit} className="grid grid-cols-2 gap-4">
        <Field name="Symbol" error={fieldErrors.symbol}>
          <input
            className={input}
            value={values.symbol}
            onChange={set("symbol")}
            placeholder="EUR/USD"
            required
          />
        </Field>
        <Field name="Asset class" error={fieldErrors.assetClass}>
          <select
            className={input}
            value={values.assetClass}
            onChange={set("assetClass")}
          >
            <option value="forex">Forex</option>
            <option value="crypto">Crypto</option>
            <option value="stock">Stock</option>
            <option value="index">Index</option>
            <option value="commodity">Commodity</option>
          </select>
        </Field>
        <Field name="Side" error={fieldErrors.side} className="col-span-2">
          <div className="grid grid-cols-2 gap-2">
            {["long", "short"].map((s) => (
              <button
                type="button"
                key={s}
                onClick={() => setValues((v) => ({ ...v, side: s }))}
                className={`py-2 rounded-lg text-xs font-black uppercase tracking-wider border transition-colors ${
                  values.side === s
                    ? s === "long"
                      ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/40"
                      : "bg-red-500/15 text-red-400 border-red-500/40"
                    : "bg-[#111] text-gray-500 border-white/10 hover:text-gray-300"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </Field>
        <Field name="Entry price" error={fieldErrors.entryPrice}>
          <input
            className={input}
            type="number"
            step="any"
            min="0"
            value={values.entryPrice}
            onChange={set("entryPrice")}
            required
          />
        </Field>
        <Field name="Exit price" error={fieldErrors.exitPrice}>
          <input
            className={input}
            type="number"
            step="any"
            min="0"
            value={values.exitPrice}
            onChange={set("exitPrice")}
            required
          />
        </Field>
        <Field name="Quantity (units)" error={fieldErrors.qty}>
          <input
            className={input}
            type="number"
            step="any"
            min="0"
            value={values.qty}
            onChange={set("qty")}
            placeholder="1 lot EUR/USD = 100000"
            required
          />
        </Field>
        <Field name="Fees" error={fieldErrors.fees}>
          <input
            className={input}
            type="number"
            step="any"
            min="0"
            value={values.fees}
            onChange={set("fees")}
          />
        </Field>
        <Field name="Stop loss" error={fieldErrors.stopLoss}>
          <input
            className={input}
            type="number"
            step="any"
            min="0"
            value={values.stopLoss}
            onChange={set("stopLoss")}
            placeholder="optional — enables R"
          />
        </Field>
        <Field name="Take profit" error={fieldErrors.takeProfit}>
          <input
            className={input}
            type="number"
            step="any"
            min="0"
            value={values.takeProfit}
            onChange={set("takeProfit")}
            placeholder="optional"
          />
        </Field>
        <Field name="Opened" error={fieldErrors.openedAt}>
          <input
            className={input}
            type="datetime-local"
            value={values.openedAt}
            onChange={set("openedAt")}
            required
          />
        </Field>
        <Field name="Closed" error={fieldErrors.closedAt}>
          <input
            className={input}
            type="datetime-local"
            value={values.closedAt}
            onChange={set("closedAt")}
            required
          />
        </Field>
        <Field name="Setup" error={fieldErrors.setup}>
          <input
            className={input}
            value={values.setup}
            onChange={set("setup")}
            placeholder="Breakout"
          />
        </Field>
        <Field name="Tags" error={fieldErrors.tags}>
          <input
            className={input}
            value={values.tags}
            onChange={set("tags")}
            placeholder="A+, news"
          />
        </Field>
        <Field name="Notes" error={fieldErrors.notes} className="col-span-2">
          <textarea
            className={`${input} min-h-20`}
            value={values.notes}
            onChange={set("notes")}
          />
        </Field>

        {mutation.error && !mutation.error.details && (
          <p className="col-span-2 text-sm text-red-400">
            {mutation.error.message}
          </p>
        )}

        <div className="col-span-2 flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-lg text-sm font-bold text-gray-300 bg-[#111] border border-white/10 hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="px-5 py-2.5 rounded-lg text-sm font-black text-black bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50"
          >
            {mutation.isPending
              ? "Saving…"
              : isEdit
                ? "Save changes"
                : "Add trade"}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default TradeFormModal;
