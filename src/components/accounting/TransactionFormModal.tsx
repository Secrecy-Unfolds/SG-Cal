"use client";

import { useRef, useState } from "react";
import CurrencySelect from "@/components/CurrencySelect";
import type { TransactionType } from "@/lib/accounting";
import type { FinancialAccountRow } from "@/lib/financialAccounts";
import type { ProjectWithTeams } from "@/lib/projects";
import { DEFAULT_VAT_RATE, vatAmountFor } from "@/lib/accountingDisplay";
import { formatMoney } from "@/lib/procurementDisplay";
import { toMuscatDateInput } from "@/lib/time";
import TeamProjectPicker, { type TeamProjectValue } from "@/components/organization/TeamProjectPicker";
import DepartmentPicker, { type DepartmentOption } from "@/components/organization/DepartmentPicker";
import { FormError } from "@/components/FormError";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { useSaveKey } from "@/components/useSaveKey";
import LedgerAccountSelect from "@/components/accounting/gl/LedgerAccountSelect";
import type { GlAccountRow } from "@/lib/gl/glDisplay";
import { moneyStep } from "@/lib/moneyPrecision";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

export default function TransactionFormModal({
  financialAccounts,
  projects,
  departments,
  myDepartmentId,
  onClose,
  onSaved,
  expenseClaim = false,
}: {
  // 0.5.89 (A2): a staff member's expense claim: expense only, and it waits
  // for approval (over a threshold) and the accountant's check.
  expenseClaim?: boolean;
  financialAccounts: FinancialAccountRow[];
  projects: ProjectWithTeams[];
  // Org-hierarchy dashboard redesign — every department, for the new
  // Department field (DepartmentPicker). myDepartmentId pre-selects the
  // creating user's own department when they have one; still editable,
  // since e.g. an Accounting officer might post an expense on behalf of
  // another department.
  departments: DepartmentOption[];
  myDepartmentId: number | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [date, setDate] = useState(toMuscatDateInput(new Date()));
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("OMR");
  const [type, setType] = useState<TransactionType>("expense");
  const [category, setCategory] = useState("");
  // 0.5.45: the ledger account it posts to. Choosing one fills in the
  // category with its name while the category is empty or still that
  // filled-in name (budgets match on the category text).
  const [glAccountId, setGlAccountId] = useState<number | null>(null);
  const [autoCategory, setAutoCategory] = useState("");
  const [financialAccountId, setFinancialAccountId] = useState<string>("");
  const [taxable, setTaxable] = useState(false);
  const [vatRate, setVatRate] = useState(String(DEFAULT_VAT_RATE));
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const saveKey = useSaveKey();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [teamProject, setTeamProject] = useState<TeamProjectValue>({ projectId: null, teamId: null });
  const [departmentId, setDepartmentId] = useState<number | null>(myDepartmentId);
  const selectedProject = projects.find((p) => p.id === teamProject.projectId) ?? null;
  // 0.5.56: the amount is the price before VAT; the bank moves amount + VAT.
  // Shown as it's typed, so a receipt's total isn't entered as the amount.
  const typedAmount = Number(amount);
  const typedRate = Number(vatRate);
  const vatPreview =
    taxable && amount !== "" && vatRate !== "" && Number.isFinite(typedAmount) && typedAmount > 0 && Number.isFinite(typedRate) && typedRate >= 0
      ? vatAmountFor(typedAmount, typedRate, currency)
      : null;

  async function handleAttachmentChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/accounting/upload", { method: "POST", body: formData });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to upload attachment");
        return;
      }
      setAttachmentUrl(data.url);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function chooseType(next: TransactionType) {
    if (next === type) return;
    setType(next);
    setGlAccountId(null);
    if (category === autoCategory) {
      setCategory("");
      setAutoCategory("");
    }
  }

  function chooseAccount(account: GlAccountRow | null) {
    setGlAccountId(account?.id ?? null);
    if (account && (!category.trim() || category === autoCategory)) {
      setCategory(account.name);
      setAutoCategory(account.name);
    }
  }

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
    const vatRateNum = taxable ? Number(vatRate) : null;
    if (taxable && (!Number.isFinite(vatRateNum) || vatRateNum! < 0)) {
      setError("Enter a valid VAT rate");
      return;
    }
    setSaving(true);
    try {
      const res = await saveKey.post("/api/accounting/transactions", {
        date,
        description: description.trim(),
        amount: amountNum,
        currency,
        type,
        category: category.trim(),
        glAccountId,
        financialAccountId: financialAccountId ? Number(financialAccountId) : null,
        attachmentUrl,
        taxable,
        vatRate: vatRateNum,
        projectId: teamProject.projectId,
        teamId: teamProject.teamId,
        departmentId: selectedProject ? selectedProject.department_id : departmentId,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save transaction");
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
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{expenseClaim ? "Expense claim" : "New transaction"}</h2>
        <button
          type="button"
          onClick={onClose}
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      {expenseClaim && (
        <p className="text-xs text-black/50 dark:text-white/50">
          Your claim goes to your manager (and the CEO or Super Admin) if it&apos;s over the approval amounts, then the accountant checks it.
          It counts in the books once they&apos;ve approved it. Attach the receipt.
        </p>
      )}

      <div className="flex rounded-lg border border-black/10 dark:border-white/10 p-1 text-sm">
        <span className="btn-glow flex-1">
          <button
            type="button"
            onClick={() => chooseType("expense")}
            className={`w-full btn-skew py-1.5 font-medium transition-colors ${
              type === "expense" ? "bg-accent text-ink" : "text-black/50 dark:text-white/50"
            }`}
          >
            Expense
          </button>
        </span>
        {!expenseClaim && (
        <span className="btn-glow flex-1">
          <button
            type="button"
            onClick={() => chooseType("income")}
            className={`w-full btn-skew py-1.5 font-medium transition-colors ${
              type === "income" ? "bg-accent text-ink" : "text-black/50 dark:text-white/50"
            }`}
          >
            Income
          </button>
        </span>
        )}
      </div>

      <LedgerAccountSelect type={type} value={glAccountId} onChange={chooseAccount} className={inputClass} />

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
          <label className="text-sm font-medium">Category (optional)</label>
          <input className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)} />
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Description</label>
        <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} autoFocus />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">{taxable ? "Amount (before VAT)" : "Amount"}</label>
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
        <label className="text-sm font-medium">Paid from / into (optional)</label>
        <select className={inputClass} value={financialAccountId} onChange={(e) => setFinancialAccountId(e.target.value)}>
          <option value="" className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
            Unassigned
          </option>
          {financialAccounts.map((a) => (
            <option key={a.id} value={a.id} className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
              {a.name} ({a.currency})
            </option>
          ))}
        </select>
      </div>

      <TeamProjectPicker projects={projects} value={teamProject} onChange={setTeamProject} />
      <DepartmentPicker
        departments={departments}
        value={departmentId}
        onChange={setDepartmentId}
        derivedFrom={selectedProject?.department_name ?? null}
      />

      <div className="space-y-1">
        <label className="text-sm font-medium">Attachment (optional)</label>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf"
          onChange={handleAttachmentChange}
          disabled={uploading}
          className="w-full text-sm"
        />
        {uploading && <p className="text-xs text-black/40 dark:text-white/40 mt-1">Uploading…</p>}
        {attachmentUrl && !uploading && <p className="text-xs text-green-600 dark:text-green-400 mt-1">Attached</p>}
      </div>

      <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={taxable} onChange={(e) => setTaxable(e.target.checked)} />
          Taxable (VAT)
        </label>
        {taxable && (
          <div className="space-y-1">
            <label className="text-sm font-medium">VAT rate (%)</label>
            <input type="number" step="0.01" className={inputClass} value={vatRate} onChange={(e) => setVatRate(e.target.value)} />
            <p className="text-xs text-black/50 dark:text-white/50">
              {vatPreview !== null
                ? `VAT ${formatMoney(vatPreview, currency)} · Total ${type === "income" ? "received" : "paid"} ${formatMoney(
                    typedAmount + vatPreview,
                    currency
                  )}`
                : "Enter the amount before VAT; the VAT is added on top."}
            </p>
          </div>
        )}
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
            disabled={saving || uploading}
            className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
          >
            <BusyLabel busy={saving} label="Saving...">Save</BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
