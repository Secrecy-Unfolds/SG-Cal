"use client";

import { useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import type { CrmTenderRow } from "@/lib/crmTenders";
import { CRM_ISSUING_BODIES } from "@/lib/crmDisplay";
import { moneyStep } from "@/lib/moneyPrecision";
import { toMuscatDateInput, toMuscatTimeInput } from "@/lib/time";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

// A tender opportunity's details (0.5.116): reference, who issues it, the
// deadlines and the bid bond. The decision is its own dialog.
export default function CrmTenderFormModal({
  opportunityId,
  tender,
  onClose,
  onSaved,
}: {
  opportunityId: number;
  tender: CrmTenderRow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const deadline = tender?.submission_deadline ? new Date(tender.submission_deadline) : null;
  const [reference, setReference] = useState(tender?.reference ?? "");
  const [issuingBody, setIssuingBody] = useState(tender?.issuing_body ?? "");
  const [submissionDate, setSubmissionDate] = useState(deadline ? toMuscatDateInput(deadline) : "");
  const [submissionTime, setSubmissionTime] = useState(deadline ? toMuscatTimeInput(deadline) : "12:00");
  const [clarification, setClarification] = useState(tender?.clarification_deadline ?? "");
  const [bondRequired, setBondRequired] = useState(tender?.bid_bond_required ?? false);
  const [bondAmount, setBondAmount] = useState(tender?.bid_bond_amount ? String(Number(tender.bid_bond_amount)) : "");
  const [bondCurrency, setBondCurrency] = useState(tender?.bid_bond_currency ?? "OMR");
  const [notes, setNotes] = useState(tender?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/opportunities/${opportunityId}/tender`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reference,
          issuingBody,
          submissionDate,
          submissionTime,
          clarificationDeadline: clarification,
          bidBondRequired: bondRequired,
          bidBondAmount: bondAmount,
          bidBondCurrency: bondCurrency,
          notes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save the tender details");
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
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Tender details</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="tender-ref">
            Tender reference
          </label>
          <input id="tender-ref" className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} maxLength={200} autoFocus />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="tender-body">
            Issued by
          </label>
          <input
            id="tender-body"
            className={inputClass}
            value={issuingBody}
            onChange={(e) => setIssuingBody(e.target.value)}
            list="tender-bodies"
            placeholder="e.g. Tender Board (Esnad)"
            maxLength={200}
          />
          <datalist id="tender-bodies">
            {CRM_ISSUING_BODIES.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="tender-date">
            Submission deadline
          </label>
          <input id="tender-date" type="date" className={inputClass} value={submissionDate} onChange={(e) => setSubmissionDate(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="tender-time">
            Time (Muscat)
          </label>
          <input
            id="tender-time"
            type="time"
            className={inputClass}
            value={submissionTime}
            onChange={(e) => setSubmissionTime(e.target.value)}
            disabled={!submissionDate}
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="tender-clar">
            Questions due by
          </label>
          <input id="tender-clar" type="date" className={inputClass} value={clarification} onChange={(e) => setClarification(e.target.value)} />
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={bondRequired} onChange={(e) => setBondRequired(e.target.checked)} />
        A bid bond is required
      </label>
      {bondRequired && (
        <div className="grid grid-cols-3 gap-3">
          <div className="space-y-1 col-span-2">
            <label className="text-sm font-medium" htmlFor="tender-bond">
              Bid bond amount
            </label>
            <input
              id="tender-bond"
              type="number"
              min={0}
              step={moneyStep(bondCurrency)}
              className={inputClass}
              value={bondAmount}
              onChange={(e) => setBondAmount(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="tender-bond-cur">
              Currency
            </label>
            <input
              id="tender-bond-cur"
              className={inputClass}
              value={bondCurrency}
              onChange={(e) => setBondCurrency(e.target.value.toUpperCase())}
              maxLength={3}
            />
          </div>
        </div>
      )}
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="tender-notes">
          Notes
        </label>
        <textarea
          id="tender-notes"
          className={`${inputClass} min-h-[60px]`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. local agent required; samples to deliver; site visit on 10 Jan"
          maxLength={4000}
        />
      </div>
      {submissionDate && (
        <p className="text-xs text-black/50 dark:text-white/50">
          The opportunity&apos;s owner is emailed a week before and on the day, until it&apos;s decided No bid or closed.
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
