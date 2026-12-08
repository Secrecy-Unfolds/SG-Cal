"use client";

import { useState } from "react";
import CurrencySelect from "@/components/CurrencySelect";
import type { InvestmentRow } from "@/lib/investors";
import { toMuscatDateInput } from "@/lib/time";
import { FormError } from "@/components/FormError";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { useSaveKey } from "@/components/useSaveKey";
import { moneyStep } from "@/lib/moneyPrecision";
import type { BankAccountOption } from "@/lib/financialAccounts";
import BankAccountSelect, { bankAccountIdOf } from "@/components/accounting/BankAccountSelect";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

export default function PayoutFormModal({
  investment,
  bankAccounts,
  onClose,
  onSaved,
}: {
  investment: InvestmentRow;
  // 0.5.64: the "Paid from" choices.
  bankAccounts: BankAccountOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [date, setDate] = useState(toMuscatDateInput(new Date()));
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState(investment.currency);
  const [bankAccount, setBankAccount] = useState("");
  const saveKey = useSaveKey();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amountNum = Number(amount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setError("Enter a positive amount");
      return;
    }
    setSaving(true);
    try {
      const res = await saveKey.post(`/api/investments/${investment.id}/payouts`, {
        amount: amountNum,
        currency,
        date,
        financialAccountId: bankAccountIdOf(bankAccount),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save payout");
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
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Record payout</h2>
        <button
          type="button"
          onClick={onClose}
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
        <div className="space-y-1">
          <label className="text-sm font-medium">Currency</label>
          <CurrencySelect className={inputClass} value={currency} onChange={setCurrency} />
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Paid from</label>
        <BankAccountSelect accounts={bankAccounts} currency={currency} value={bankAccount} onChange={setBankAccount} className={inputClass} />
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Amount</label>
        <input type="number" step={moneyStep(currency)} className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} required />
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
