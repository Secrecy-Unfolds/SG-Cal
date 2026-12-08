"use client";

import { useState } from "react";
import CurrencySelect from "@/components/CurrencySelect";
import type { RecurringExpenseRow } from "@/lib/recurringExpenses";
import type { RecurringExpenseFrequency } from "@/lib/accountingDisplay";
import { RECURRING_EXPENSE_FREQUENCIES, RECURRING_EXPENSE_FREQUENCY_LABELS } from "@/lib/accountingDisplay";
import type { ProjectWithTeams } from "@/lib/projects";
import { toMuscatDateInput } from "@/lib/time";
import TeamProjectPicker, { type TeamProjectValue } from "@/components/organization/TeamProjectPicker";
import { FormError } from "@/components/FormError";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { useSaveKey } from "@/components/useSaveKey";
import LedgerAccountSelect from "@/components/accounting/gl/LedgerAccountSelect";
import type { GlAccountRow } from "@/lib/gl/glDisplay";
import { moneyStep } from "@/lib/moneyPrecision";
import type { BankAccountOption } from "@/lib/financialAccounts";
import BankAccountSelect, { bankAccountIdOf } from "@/components/accounting/BankAccountSelect";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

export default function RecurringExpenseFormModal({
  recurring,
  projects,
  bankAccounts,
  onClose,
  onSaved,
}: {
  recurring?: RecurringExpenseRow;
  projects: ProjectWithTeams[];
  // 0.5.65: the "Paid from" choices.
  bankAccounts: BankAccountOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const [description, setDescription] = useState(recurring?.description ?? "");
  const [category, setCategory] = useState(recurring?.category ?? "");
  // 0.5.45: the ledger account each posted occurrence goes to. Choosing one
  // fills in the category with its name while the category is empty or
  // still that filled-in name.
  const [glAccountId, setGlAccountId] = useState<number | null>(recurring?.gl_account_id ?? null);
  const [autoCategory, setAutoCategory] = useState("");

  function chooseAccount(account: GlAccountRow | null) {
    setGlAccountId(account?.id ?? null);
    if (account && (!category.trim() || category === autoCategory)) {
      setCategory(account.name);
      setAutoCategory(account.name);
    }
  }
  const [amount, setAmount] = useState(recurring ? recurring.amount : "");
  const [currency, setCurrency] = useState(recurring?.currency ?? "OMR");
  const [bankAccount, setBankAccount] = useState(recurring?.financial_account_id ? String(recurring.financial_account_id) : "");
  const [frequency, setFrequency] = useState<RecurringExpenseFrequency>(recurring?.frequency ?? "monthly");
  const [nextRunDate, setNextRunDate] = useState(recurring?.next_run_date ?? toMuscatDateInput(new Date()));
  const [active, setActive] = useState(recurring?.active ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [teamProject, setTeamProject] = useState<TeamProjectValue>({ projectId: null, teamId: null });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (glAccountId === null) {
      setError("Choose a ledger account");
      return;
    }
    const amountNum = Number(amount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setError("Enter a positive amount");
      return;
    }
    setSaving(true);
    try {
      const res = await saveKey.send(recurring ? `/api/recurring-expenses/${recurring.id}` : "/api/recurring-expenses", recurring ? "PATCH" : "POST", {
          description: description.trim(),
          category: category.trim(),
          glAccountId,
          amount: amountNum,
          currency,
          financialAccountId: bankAccountIdOf(bankAccount),
          frequency,
          nextRunDate,
          ...(recurring ? { active } : { projectId: teamProject.projectId, teamId: teamProject.teamId }),
        });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save recurring expense");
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
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">
          {recurring ? "Edit recurring expense" : "New recurring expense"}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Description</label>
        <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} autoFocus />
      </div>

      <LedgerAccountSelect type="expense" value={glAccountId} onChange={chooseAccount} className={inputClass} />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Category (optional)</label>
          <input className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Frequency</label>
          <select className={inputClass} value={frequency} onChange={(e) => setFrequency(e.target.value as RecurringExpenseFrequency)}>
            {RECURRING_EXPENSE_FREQUENCIES.map((f) => (
              <option key={f} value={f} className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
                {RECURRING_EXPENSE_FREQUENCY_LABELS[f]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Amount</label>
          <input
            type="number"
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
        <label className="text-sm font-medium">Paid from</label>
        <BankAccountSelect accounts={bankAccounts} currency={currency} value={bankAccount} onChange={setBankAccount} className={inputClass} />
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">{recurring ? "Next run date" : "First run date"}</label>
        <input
          type="date"
          className={`${inputClass} dark:[color-scheme:dark]`}
          value={nextRunDate}
          onChange={(e) => setNextRunDate(e.target.value)}
          required
        />
      </div>

      {!recurring && <TeamProjectPicker projects={projects} value={teamProject} onChange={setTeamProject} />}

      {recurring && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Active
        </label>
      )}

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
