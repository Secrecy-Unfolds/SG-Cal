"use client";

import { useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import type { CrmPartnerRow } from "@/lib/crmPartners";
import { CRM_DD_CHECKS, type CrmDdCheck } from "@/lib/crmPartnersDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

// A partner's due-diligence checks and notes (0.5.124). Unticking a check
// of an approved partner sends it back to pending.
export default function CrmDueDiligenceModal({
  partner,
  onClose,
  onSaved,
}: {
  partner: CrmPartnerRow;
  onClose: () => void;
  onSaved: (reopened: boolean) => void;
}) {
  const [checks, setChecks] = useState<Record<CrmDdCheck, boolean>>({
    background: partner.dd_background,
    noOfficials: partner.dd_no_officials,
    antiBribery: partner.dd_anti_bribery,
  });
  const [notes, setNotes] = useState(partner.dd_notes);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allTicked = checks.background && checks.noOfficials && checks.antiBribery;
  const reopens = partner.dd_decision === "approved" && !allTicked;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/crm/accounts/${partner.customer_id}/partner/due-diligence`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...checks, notes }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save the checks");
        return;
      }
      onSaved(reopens);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-lg">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Due diligence</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 -mt-2">{partner.name}</p>

      <div className="space-y-3">
        {CRM_DD_CHECKS.map((c) => (
          <label key={c.key} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={checks[c.key]}
              onChange={(e) => setChecks({ ...checks, [c.key]: e.target.checked })}
            />
            <span>
              {c.label}
              <span className="block text-xs text-black/50 dark:text-white/50">{c.hint}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="dd-notes">
          Notes
        </label>
        <textarea
          id="dd-notes"
          className={`${inputClass} min-h-[70px]`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="What was checked, by whom, and where the evidence is kept"
          maxLength={4000}
        />
      </div>

      {reopens && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          It&apos;s approved now. With a check unticked it goes back to pending and has to be approved again before it can go on new deals.
        </p>
      )}
      {!reopens && partner.dd_decision !== "approved" && (
        <p className="text-xs text-black/50 dark:text-white/50">
          With all three ticked, someone who can approve in Sales (Admin-level by default) approves it.
        </p>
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
