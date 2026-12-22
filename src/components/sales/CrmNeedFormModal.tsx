"use client";

import { useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { CrmOpportunityRow } from "@/lib/crm";
import type { CrmNeedRow } from "@/lib/crmProfile";
import { CRM_STAGE_LABELS } from "@/lib/crmDisplay";
import { CRM_NEED_PRIORITIES, CRM_NEED_PRIORITY_LABELS, type CrmNeedPriority } from "@/lib/crmProfileDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

// A customer's mission need, and the opportunity that answers it, if any
// (0.5.120, Customer Relations item 8). Without one it's something to chase.
export default function CrmNeedFormModal({
  customerId,
  customerName,
  need,
  opportunities,
  onClose,
  onSaved,
}: {
  customerId: number;
  customerName: string;
  need?: CrmNeedRow;
  // This customer's opportunities, to pick the one that answers it.
  opportunities: CrmOpportunityRow[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const [text, setText] = useState(need?.need ?? "");
  const [priority, setPriority] = useState<CrmNeedPriority>(need?.priority ?? "medium");
  const [opportunityId, setOpportunityId] = useState(need?.opportunity_id ? String(need.opportunity_id) : "");
  const [notes, setNotes] = useState(need?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!text.trim()) {
      setError("Say what they need");
      return;
    }
    setSaving(true);
    try {
      const body = { need: text, priority, opportunityId, notes };
      const res = await saveKey.send(need ? `/api/crm/needs/${need.id}` : `/api/crm/accounts/${customerId}/needs`, need ? "PATCH" : "POST", body);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save this need");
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
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{need ? "Edit need" : "Add a need"}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 -mt-2">{customerName}</p>

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-need">
          What they need
        </label>
        <input
          id="crm-need"
          className={inputClass}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="e.g. coastal surveillance at night, search and rescue, anti-smuggling"
          maxLength={300}
          autoFocus
          required
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-need-priority">
            Priority
          </label>
          <select id="crm-need-priority" className={inputClass} value={priority} onChange={(e) => setPriority(e.target.value as CrmNeedPriority)}>
            {CRM_NEED_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {CRM_NEED_PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1 sm:col-span-2">
          <label className="text-sm font-medium" htmlFor="crm-need-opportunity">
            Answered by
          </label>
          <select id="crm-need-opportunity" className={inputClass} value={opportunityId} onChange={(e) => setOpportunityId(e.target.value)}>
            <option value="">No opportunity yet (to chase)</option>
            {opportunities.map((o) => (
              <option key={o.id} value={String(o.id)}>
                {o.name} ({CRM_STAGE_LABELS[o.stage]})
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-need-notes">
          Notes
        </label>
        <textarea
          id="crm-need-notes"
          className={`${inputClass} min-h-[60px]`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. raised by the Commander at the IDEX meeting; range at least 40 nm"
          maxLength={2000}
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
