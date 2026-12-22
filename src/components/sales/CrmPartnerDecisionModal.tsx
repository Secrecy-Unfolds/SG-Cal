"use client";

import { useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import type { CrmPartnerRow } from "@/lib/crmPartners";
import { CRM_DD_CHECKS, allChecksDone } from "@/lib/crmPartnersDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

// Approve or reject a partner's due diligence (0.5.124). Approve on Sales.
// Approving needs all three checks ticked; rejecting needs a reason.
export default function CrmPartnerDecisionModal({
  partner,
  onClose,
  onSaved,
}: {
  partner: CrmPartnerRow;
  onClose: () => void;
  onSaved: (decision: "approved" | "rejected") => void;
}) {
  const canApprove = allChecksDone(partner);
  const [decision, setDecision] = useState<"approved" | "rejected">(canApprove ? "approved" : "rejected");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ticks = [partner.dd_background, partner.dd_no_officials, partner.dd_anti_bribery];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/crm/accounts/${partner.customer_id}/partner/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, note }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save the decision");
        return;
      }
      onSaved(decision);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-lg">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Decide on due diligence</h2>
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

      <ul className="space-y-1 text-sm">
        {CRM_DD_CHECKS.map((c, i) => (
          <li key={c.key} className={ticks[i] ? "" : "text-black/50 dark:text-white/50"}>
            {ticks[i] ? "✓" : "✗"} {c.label}
          </li>
        ))}
      </ul>
      {partner.dd_notes && <p className="text-xs text-black/60 dark:text-white/60 whitespace-pre-wrap -mt-1">{partner.dd_notes}</p>}

      <fieldset className="space-y-1">
        <div className="flex flex-wrap gap-4">
          <label className={`flex items-center gap-2 text-sm ${canApprove ? "" : "opacity-50"}`}>
            <input type="radio" name="dd-decision" checked={decision === "approved"} disabled={!canApprove} onChange={() => setDecision("approved")} />
            Approve
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="dd-decision" checked={decision === "rejected"} onChange={() => setDecision("rejected")} />
            Reject
          </label>
        </div>
        {!canApprove && <p className="text-xs text-black/50 dark:text-white/50">All three checks must be ticked before it can be approved.</p>}
      </fieldset>

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="dd-decision-note">
          {decision === "rejected" ? "Why it's rejected" : "Note (optional)"}
        </label>
        <textarea
          id="dd-decision-note"
          className={`${inputClass} min-h-[60px]`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={2000}
          required={decision === "rejected"}
        />
      </div>
      <p className="text-xs text-black/50 dark:text-white/50">
        {decision === "approved"
          ? "Once approved it can be put on deals. Deals it's already on keep it either way."
          : "A rejected partner can't be put on deals. It can be approved later, once the checks are done."}
      </p>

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
              {decision === "approved" ? "Approve" : "Reject"}
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
