"use client";

import { todayMuscat } from "@/lib/time";
import { useState } from "react";
import type { PurchaseOrderRow } from "@/lib/purchaseOrders";
import CurrencySelect from "@/components/CurrencySelect";
import { FormError } from "@/components/FormError";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { useSaveKey } from "@/components/useSaveKey";
import { moneyStep } from "@/lib/moneyPrecision";
import { VAT_TYPES, VAT_TYPE_LABELS, vatRateFor, type VatType } from "@/lib/invoicesDisplay";
import { vatAmountFor } from "@/lib/accountingDisplay";
import { formatMoney } from "@/lib/procurementDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

export default function VendorInvoiceFormModal({
  po,
  onClose,
  onSaved,
}: {
  po: PurchaseOrderRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(todayMuscat());
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState(po.currency);
  const [dueDate, setDueDate] = useState("");
  // 0.5.74 (A6 part 3): its VAT, standard for a new one.
  const [vatType, setVatType] = useState<VatType>("standard");
  const typedAmount = Number(amount);
  const vatPreview =
    amount !== "" && Number.isFinite(typedAmount) && typedAmount > 0 && vatRateFor(vatType) > 0
      ? vatAmountFor(typedAmount, vatRateFor(vatType), currency)
      : null;
  const saveKey = useSaveKey();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amountNum = Number(amount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setError("A positive amount is required");
      return;
    }
    setSaving(true);
    try {
      const res = await saveKey.post(`/api/purchase-orders/${po.id}/invoices`, {
        invoiceNumber,
        invoiceDate,
        amount: amountNum,
        currency,
        dueDate: dueDate || null,
        vatType,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to log invoice");
        return;
      }
      onSaved();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Log invoice</h2>
        <button
          type="button"
          onClick={onClose}
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>

      <p className="text-xs text-black/40 dark:text-white/40">
        This posts the actual Accounting expense for what the vendor billed — the amount you
        enter here, not a recomputed estimate.
      </p>

      <div className="space-y-1">
        <label className="text-sm font-medium">Invoice number</label>
        <input className={inputClass} value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Invoice date</label>
          <input
            type="date"
            className={`${inputClass} dark:[color-scheme:dark]`}
            value={invoiceDate}
            onChange={(e) => setInvoiceDate(e.target.value)}
            required
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Due date</label>
          <input
            type="date"
            className={`${inputClass} dark:[color-scheme:dark]`}
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Amount (before VAT)</label>
          <input
            type="number"
            min={0}
            step={moneyStep(currency)}
            className={inputClass}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Currency</label>
          <CurrencySelect className={inputClass} value={currency} onChange={setCurrency} />
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">VAT</label>
        <select className={inputClass} value={vatType} onChange={(e) => setVatType(e.target.value as VatType)}>
          {VAT_TYPES.map((t) => (
            <option key={t} value={t} className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
              {VAT_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <p className="text-xs text-black/50 dark:text-white/50">
          {vatPreview !== null
            ? `VAT ${formatMoney(vatPreview, currency)} · Total owed ${formatMoney(typedAmount + vatPreview, currency)}`
            : "No VAT on this invoice."}
        </p>
      </div>

      <FormError message={error} />

      <div className="flex justify-end gap-2 pt-2">
        <span className="btn-glow inline-block">
          <button
            type="button"
            onClick={onClose}
            className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5"
          >
            Cancel
          </button>
        </span>
        <span className="btn-glow inline-block">
          <button
            type="submit"
            disabled={saving}
            className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
          >
            <BusyLabel busy={saving} label="Saving...">Save</BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
