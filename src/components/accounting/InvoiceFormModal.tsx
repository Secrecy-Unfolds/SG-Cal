"use client";

import { useState } from "react";
import CurrencySelect from "@/components/CurrencySelect";
import type { CustomerRow } from "@/lib/customers";
import type { InvoiceLineItemRow, IssuedInvoiceRow } from "@/lib/invoices";
import type { ProjectWithTeams } from "@/lib/projects";
import { formatMoney } from "@/lib/procurementDisplay";
import { toMuscatDateInput } from "@/lib/time";
import TeamProjectPicker, { type TeamProjectValue } from "@/components/organization/TeamProjectPicker";
import { FormError } from "@/components/FormError";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { useSaveKey } from "@/components/useSaveKey";
import LedgerAccountSelect from "@/components/accounting/gl/LedgerAccountSelect";
import { moneyStep } from "@/lib/moneyPrecision";
import { VAT_TYPES, VAT_TYPE_LABELS, invoiceTotals, lineAmounts, vatRateFor, type VatType } from "@/lib/invoicesDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

// 0.5.72 / 0.5.73 (A6): each line has a VAT type, standard for a new line.
type DraftLine = { description: string; quantity: string; unitPrice: string; vatType: VatType };
const NEW_LINE = (): DraftLine => ({ description: "", quantity: "1", unitPrice: "", vatType: "standard" });

function toDraftLines(lineItems?: InvoiceLineItemRow[]): DraftLine[] {
  if (!lineItems || lineItems.length === 0) return [NEW_LINE()];
  return lineItems.map((li) => ({
    description: li.description,
    quantity: li.quantity,
    unitPrice: li.unit_price,
    vatType: li.vat_type ?? (Number(li.vat_rate) > 0 ? "standard" : "out_of_scope"),
  }));
}

export default function InvoiceFormModal({
  invoice,
  lineItems,
  customers,
  projects,
  onClose,
  onSaved,
}: {
  invoice?: IssuedInvoiceRow;
  lineItems?: InvoiceLineItemRow[];
  customers: CustomerRow[];
  projects: ProjectWithTeams[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [customerId, setCustomerId] = useState<string>(invoice ? String(invoice.customer_id) : customers[0] ? String(customers[0].id) : "");
  const [currency, setCurrency] = useState(invoice?.currency ?? "OMR");
  const [date, setDate] = useState(invoice?.date ?? toMuscatDateInput(new Date()));
  const [dueDate, setDueDate] = useState(invoice?.due_date ?? "");
  const [supplyDate, setSupplyDate] = useState(invoice?.supply_date ?? "");
  // 0.5.46: the income account its revenue posts to in the General Ledger.
  const [glAccountId, setGlAccountId] = useState<number | null>(invoice?.gl_account_id ?? null);
  const [lines, setLines] = useState<DraftLine[]>(toDraftLines(lineItems));
  const saveKey = useSaveKey();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [teamProject, setTeamProject] = useState<TeamProjectValue>({ projectId: null, teamId: null });

  const totals = invoiceTotals(
    lines.map((l) => ({ quantity: Number(l.quantity), unitPrice: Number(l.unitPrice), vatRate: vatRateFor(l.vatType) })),
    currency
  );

  function updateLine(i: number, patch: Partial<DraftLine>) {
    setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }

  function addLine() {
    setLines((prev) => [...prev, NEW_LINE()]);
  }

  function removeLine(i: number) {
    setLines((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== i) : prev));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!customerId) {
      setError("Select a customer");
      return;
    }
    if (glAccountId === null) {
      setError("Choose a ledger account");
      return;
    }
    const parsedLines = lines.map((l) => ({
      description: l.description.trim(),
      quantity: Number(l.quantity),
      unitPrice: Number(l.unitPrice),
      vatType: l.vatType,
    }));
    if (parsedLines.some((l) => !Number.isFinite(l.quantity) || l.quantity <= 0 || !Number.isFinite(l.unitPrice) || l.unitPrice < 0)) {
      setError("Each line needs a positive quantity and a non-negative unit price");
      return;
    }
    setSaving(true);
    try {
      const fields = { customerId: Number(customerId), currency, date, dueDate: dueDate || null, supplyDate: supplyDate || null, lineItems: parsedLines, glAccountId };
      // A new invoice goes out with this form's save key, so a retry after a
      // lost reply doesn't create it twice; an edit is safe to repeat as is.
      const res = invoice
        ? await fetch(`/api/invoices/${invoice.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(fields),
          })
        : await saveKey.post("/api/invoices", {
            ...fields,
            projectId: teamProject.projectId,
            teamId: teamProject.teamId,
          });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save invoice");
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
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-2xl">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{invoice ? "Edit invoice" : "New invoice"}</h2>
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
          <label className="text-sm font-medium">Customer</label>
          <select className={inputClass} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            {customers.length === 0 && (
              <option value="" className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
                No customers yet
              </option>
            )}
            {customers.map((c) => (
              <option key={c.id} value={c.id} className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Currency</label>
          <CurrencySelect className={inputClass} value={currency} onChange={setCurrency} />
        </div>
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
          <label className="text-sm font-medium">Due date (optional)</label>
          <input
            type="date"
            className={`${inputClass} dark:[color-scheme:dark]`}
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </div>
      </div>

      <div className="space-y-1 max-w-[50%]">
        <label className="text-sm font-medium">Date of supply (optional)</label>
        <input
          type="date"
          className={`${inputClass} dark:[color-scheme:dark]`}
          value={supplyDate}
          onChange={(e) => setSupplyDate(e.target.value)}
          title="When the goods or services were supplied, if not on the invoice date. Shown on a tax invoice."
        />
      </div>

      <LedgerAccountSelect type="income" value={glAccountId} onChange={(a) => setGlAccountId(a?.id ?? null)} className={inputClass} />

      {!invoice && <TeamProjectPicker projects={projects} value={teamProject} onChange={setTeamProject} />}

      <div className="space-y-2">
        <label className="text-sm font-medium">Line items</label>
        {lines.map((line, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input
              className={`${inputClass} flex-1 min-w-[140px]`}
              placeholder="Description"
              value={line.description}
              onChange={(e) => updateLine(i, { description: e.target.value })}
            />
            <input
              type="number"
              step="0.01"
              className={`${inputClass} w-20`}
              placeholder="Qty"
              value={line.quantity}
              onChange={(e) => updateLine(i, { quantity: e.target.value })}
            />
            <input
              type="number"
              step={moneyStep(currency)}
              className={`${inputClass} w-28`}
              placeholder="Unit price"
              value={line.unitPrice}
              onChange={(e) => updateLine(i, { unitPrice: e.target.value })}
            />
            <select
              className={`${inputClass} w-36`}
              aria-label="VAT"
              title="The line's VAT: standard 5%, zero-rated, exempt, or outside the scope of VAT"
              value={line.vatType}
              onChange={(e) => updateLine(i, { vatType: e.target.value as VatType })}
            >
              {VAT_TYPES.map((t) => (
                <option key={t} value={t} className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
                  {VAT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
            <span className="text-xs text-black/50 dark:text-white/50 w-24 text-right shrink-0">
              {formatMoney(lineAmounts(Number(line.quantity), Number(line.unitPrice), 0, currency).net, currency)}
            </span>
            <button
              type="button"
              onClick={() => removeLine(i)}
              disabled={lines.length === 1}
              className="text-xs text-red-600 dark:text-red-400 hover:underline disabled:opacity-30 shrink-0"
            >
              Remove
            </button>
          </div>
        ))}
        <button type="button" onClick={addLine} className="text-xs text-accent hover:underline">
          + Add line
        </button>
      </div>

      <div className="flex flex-col items-end gap-0.5 text-sm">
        <span className="text-black/60 dark:text-white/60">Subtotal (before VAT): {formatMoney(totals.subtotal, currency)}</span>
        <span className="text-black/60 dark:text-white/60">VAT: {formatMoney(totals.vat, currency)}</span>
        <span className="font-semibold">Total due: {formatMoney(totals.total, currency)}</span>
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
            disabled={saving || customers.length === 0}
            className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
          >
            <BusyLabel busy={saving} label="Saving...">Save</BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
