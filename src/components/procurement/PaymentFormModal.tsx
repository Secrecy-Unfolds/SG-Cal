"use client";

import { todayMuscat } from "@/lib/time";
import { useState } from "react";
import type { VendorInvoiceRow } from "@/lib/vendorInvoices";
import { formatMoney } from "@/lib/procurementDisplay";
import { FormError } from "@/components/FormError";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { useSaveKey } from "@/components/useSaveKey";
import { moneyStep } from "@/lib/moneyPrecision";
import type { BankAccountOption } from "@/lib/financialAccounts";
import BankAccountSelect, { bankAccountIdOf } from "@/components/accounting/BankAccountSelect";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

export default function PaymentFormModal({
  invoice,
  bankAccounts,
  onClose,
  onSaved,
}: {
  invoice: VendorInvoiceRow;
  // 0.5.63: the "Paid from" choices (bank and cash accounts).
  bankAccounts: BankAccountOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [amount, setAmount] = useState(String(invoice.outstanding_balance));
  const [date, setDate] = useState(todayMuscat());
  const [method, setMethod] = useState("");
  const [reference, setReference] = useState("");
  const [paidFrom, setPaidFrom] = useState("");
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
      const res = await saveKey.post(`/api/vendor-invoices/${invoice.id}/payments`, {
        amount: amountNum,
        date,
        method,
        reference,
        financialAccountId: bankAccountIdOf(paidFrom),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to log payment");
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
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Log payment</h2>
        <button
          type="button"
          onClick={onClose}
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>

      <p className="text-xs text-black/40 dark:text-white/40">
        Outstanding balance: {formatMoney(invoice.outstanding_balance, invoice.currency)}. A single
        invoice can be paid across several payments.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Amount ({invoice.currency})</label>
          <input
            type="number"
            min={0}
            step={moneyStep(invoice.currency)}
            className={inputClass}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Date</label>
          <input
            type="date"
            className={`${inputClass} dark:[color-scheme:dark]`}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Method</label>
          <input className={inputClass} value={method} onChange={(e) => setMethod(e.target.value)} placeholder="e.g. Bank transfer" />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Reference</label>
          <input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} />
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Paid from</label>
        <BankAccountSelect
          accounts={bankAccounts}
          currency={invoice.currency}
          value={paidFrom}
          onChange={setPaidFrom}
          className={inputClass}
        />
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
