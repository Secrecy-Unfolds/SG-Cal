"use client";

import { useState } from "react";
import { X } from "lucide-react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import type { CrmAccountRow } from "@/lib/crm";
import { CRM_MAX_AREAS, MONTH_NAMES, parseAreas } from "@/lib/crmProfileDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

function MonthSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <select id={id} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Not known</option>
      {MONTH_NAMES.map((m, i) => (
        <option key={m} value={String(i + 1)}>
          {m}
        </option>
      ))}
    </select>
  );
}

// A customer's budget cycle and the areas they operate in (0.5.120, Customer
// Relations item 8).
export default function CrmProfileFormModal({
  account,
  onClose,
  onSaved,
}: {
  account: CrmAccountRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const asText = (m: number | null) => (m === null ? "" : String(m));
  const [fiscal, setFiscal] = useState(asText(account.fiscal_year_start_month));
  const [prep, setPrep] = useState(asText(account.budget_prep_month));
  const [approval, setApproval] = useState(asText(account.budget_approval_month));
  const [notes, setNotes] = useState(account.budget_notes);
  const [areas, setAreas] = useState<string[]>(account.operating_areas);
  const [newArea, setNewArea] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Commas split several at once; a repeat (any letter case) is dropped.
  function addArea() {
    const next = parseAreas([...areas, ...newArea.split(",")]);
    setAreas(next);
    setNewArea("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      // Whatever is still typed in the box counts too.
      const operatingAreas = parseAreas([...areas, ...newArea.split(",")]);
      const res = await fetch(`/api/crm/accounts/${account.id}/profile`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fiscalYearStartMonth: fiscal,
          budgetPrepMonth: prep,
          budgetApprovalMonth: approval,
          budgetNotes: notes,
          operatingAreas,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save the profile");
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
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-lg">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Budget cycle and areas</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 -mt-2">{account.name}</p>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-fiscal">
            Fiscal year starts
          </label>
          <MonthSelect id="crm-fiscal" value={fiscal} onChange={setFiscal} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-prep">
            Budget prepared
          </label>
          <MonthSelect id="crm-prep" value={prep} onChange={setPrep} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-approval">
            Budget approved
          </label>
          <MonthSelect id="crm-approval" value={approval} onChange={setApproval} />
        </div>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 -mt-1">
        With the preparation month set, the account owner is emailed 8 weeks before it each year, and the Sales Dashboard lists it in the 90 days
        before.
      </p>
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-budget-notes">
          Budget notes
        </label>
        <textarea
          id="crm-budget-notes"
          className={`${inputClass} min-h-[60px]`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. requests go to the Ministry in June; big buys need the Tender Board"
          maxLength={2000}
        />
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-area">
          Operating areas
        </label>
        {areas.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 pb-1">
            {areas.map((a) => (
              <li key={a} className="inline-flex items-center gap-1 rounded-full bg-black/5 dark:bg-white/10 pl-2.5 pr-1 py-0.5 text-xs">
                {a}
                <button
                  type="button"
                  onClick={() => setAreas(areas.filter((x) => x !== a))}
                  aria-label={`Remove ${a}`}
                  className="rounded-full p-0.5 text-black/50 dark:text-white/50 hover:text-red-600 dark:hover:text-red-400"
                >
                  <X size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <input
            id="crm-area"
            className={inputClass}
            value={newArea}
            onChange={(e) => setNewArea(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addArea();
              }
            }}
            placeholder="e.g. Musandam, Gulf of Oman, Port of Duqm"
            maxLength={400}
            disabled={areas.length >= CRM_MAX_AREAS}
          />
          <button
            type="button"
            onClick={addArea}
            disabled={!newArea.trim()}
            className="shrink-0 rounded-lg border border-black/10 dark:border-white/10 px-3 py-2 text-sm hover:bg-black/[0.03] dark:hover:bg-white/5 disabled:opacity-50"
          >
            Add
          </button>
        </div>
        <p className="text-xs text-black/40 dark:text-white/40">Sea areas, coasts and ports. Enter or Add; commas add several.</p>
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
          <button type="submit" disabled={saving} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
            <BusyLabel busy={saving} label="Saving...">
              Save
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
