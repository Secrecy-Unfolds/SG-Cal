"use client";

import { todayMuscat } from "@/lib/time";
import { useState } from "react";
import DepartmentPicker, { type DepartmentOption } from "@/components/organization/DepartmentPicker";
import BusyLabel from "@/components/hud/BusyLabel";
import { formatAmount, moneyStep } from "@/lib/moneyPrecision";

export type FormLine = { description: string; quantity: string; unitPrice: string };

export type OrderFormValues = {
  customerId: string;
  currency: string;
  orderDate: string;
  notes: string;
  lines: FormLine[];
  // Org-hierarchy dashboard redesign — "" means unattributed (Sales has no
  // Project/Team concept to derive it from, so this is always explicit).
  departmentId: string;
};

export const EMPTY_LINE: FormLine = { description: "", quantity: "1", unitPrice: "0" };

export function todayIso(): string {
  return todayMuscat();
}

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 px-3 py-2 text-sm";

// Shared by "New sales order" and editing a draft. Calls onSubmit with the
// raw values; the caller posts them and returns an error message or null.
export default function SalesOrderForm({
  customers,
  departments,
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  customers: { id: number; name: string }[];
  // Org-hierarchy dashboard redesign — feeds the new Department field.
  departments: DepartmentOption[];
  initial: OrderFormValues;
  submitLabel: string;
  onSubmit: (values: OrderFormValues) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<OrderFormValues>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const total = values.lines.reduce(
    (sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0),
    0
  );

  function setLine(index: number, patch: Partial<FormLine>) {
    setValues((v) => ({ ...v, lines: v.lines.map((l, i) => (i === index ? { ...l, ...patch } : l)) }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    const err = await onSubmit(values);
    setSaving(false);
    if (err) setError(err);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="sm:col-span-1 text-sm">
          <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Customer</span>
          <select
            className={inputClass}
            value={values.customerId}
            onChange={(e) => setValues({ ...values, customerId: e.target.value })}
            required
          >
            <option value="">Select…</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Order date</span>
          <input
            type="date"
            className={inputClass}
            value={values.orderDate}
            onChange={(e) => setValues({ ...values, orderDate: e.target.value })}
            required
          />
        </label>
        <label className="text-sm">
          <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Currency</span>
          <input
            className={inputClass}
            value={values.currency}
            onChange={(e) => setValues({ ...values, currency: e.target.value.toUpperCase() })}
            maxLength={3}
          />
        </label>
      </div>

      <div>
        <div className="text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-2">Lines</div>
        <div className="space-y-2">
          {values.lines.map((line, i) => (
            <div key={i} className="grid grid-cols-12 gap-2 items-center">
              <input
                className={`${inputClass} col-span-12 sm:col-span-6`}
                placeholder="Description"
                value={line.description}
                onChange={(e) => setLine(i, { description: e.target.value })}
                required
              />
              <input
                className={`${inputClass} col-span-4 sm:col-span-2`}
                type="number"
                min="0"
                step="any"
                placeholder="Qty"
                value={line.quantity}
                onChange={(e) => setLine(i, { quantity: e.target.value })}
                required
              />
              <input
                className={`${inputClass} col-span-4 sm:col-span-2`}
                type="number"
                min="0"
                step={moneyStep(values.currency)}
                placeholder="Unit price"
                value={line.unitPrice}
                onChange={(e) => setLine(i, { unitPrice: e.target.value })}
                required
              />
              <div className="col-span-3 sm:col-span-1 text-right text-sm tabular-nums">
                {formatAmount((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0), values.currency)}
              </div>
              <button
                type="button"
                onClick={() => setValues((v) => ({ ...v, lines: v.lines.filter((_, idx) => idx !== i) }))}
                disabled={values.lines.length === 1}
                className="col-span-1 text-xs text-red-600 dark:text-red-400 disabled:opacity-30"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setValues((v) => ({ ...v, lines: [...v.lines, { ...EMPTY_LINE }] }))}
          className="mt-2 text-xs text-accent dark:text-blue-300 hover:underline"
        >
          + Add line
        </button>
        <div className="mt-3 text-right text-sm">
          Total: <span className="font-semibold tabular-nums">{formatAmount(total, values.currency)} {values.currency}</span>
        </div>
      </div>

      <DepartmentPicker
        departments={departments}
        value={values.departmentId ? Number(values.departmentId) : null}
        onChange={(id) => setValues({ ...values, departmentId: id === null ? "" : String(id) })}
      />

      <label className="block text-sm">
        <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Notes</span>
        <textarea
          className={inputClass}
          rows={2}
          value={values.notes}
          onChange={(e) => setValues({ ...values, notes: e.target.value })}
        />
      </label>

      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="px-4 py-2 text-sm rounded-lg border border-black/10 dark:border-white/10">
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 text-sm rounded-lg bg-accent text-ink font-semibold disabled:opacity-50"
        >
          <BusyLabel busy={saving} label="Saving…">{submitLabel}</BusyLabel>
        </button>
      </div>
    </form>
  );
}

// Converts form values into the request body the sales API expects.
export function toRequestBody(values: OrderFormValues) {
  return {
    customerId: Number(values.customerId),
    currency: values.currency,
    orderDate: values.orderDate,
    notes: values.notes,
    items: values.lines.map((l) => ({
      description: l.description,
      quantity: Number(l.quantity),
      unitPrice: Number(l.unitPrice),
    })),
    departmentId: values.departmentId ? Number(values.departmentId) : null,
  };
}
