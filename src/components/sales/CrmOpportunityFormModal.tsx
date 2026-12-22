"use client";

import { useState } from "react";
import { AnimatePresence } from "motion/react";
import ModalShell from "@/components/ModalShell";
import ConfirmModal from "@/components/ConfirmModal";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { CrmOpportunityRow, CrmOwnerOption } from "@/lib/crm";
import {
  CRM_SOURCES,
  CRM_SOURCE_LABELS,
  CRM_STAGES,
  CRM_STAGE_LABELS,
  probabilityForStage,
  type CrmSource,
  type CrmStage,
} from "@/lib/crmDisplay";
import { moneyStep } from "@/lib/moneyPrecision";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

export type CrmCustomerOption = { id: number; name: string };

// Add or edit an opportunity (0.5.114, Customer Relations part 2). From a
// customer's page the customer is fixed; from the pipeline it's chosen.
// The probability follows the stage until someone types their own.
export default function CrmOpportunityFormModal({
  opportunity,
  customer,
  customers,
  owners,
  defaultOwnerId,
  onClose,
  onSaved,
  onDeleted,
}: {
  opportunity?: CrmOpportunityRow;
  // a fixed customer (its page), or null to choose from `customers`
  customer: CrmCustomerOption | null;
  customers?: CrmCustomerOption[];
  owners: CrmOwnerOption[];
  defaultOwnerId?: number;
  onClose: () => void;
  onSaved: () => void;
  onDeleted?: () => void;
}) {
  const saveKey = useSaveKey();
  const [customerId, setCustomerId] = useState<string>(
    opportunity ? String(opportunity.customer_id) : customer ? String(customer.id) : ""
  );
  const [name, setName] = useState(opportunity?.name ?? "");
  const [offering, setOffering] = useState(opportunity?.offering ?? "");
  const [stage, setStage] = useState<CrmStage>(opportunity?.stage ?? "identified");
  const [value, setValue] = useState(opportunity ? String(Number(opportunity.value)) : "");
  const [currency, setCurrency] = useState(opportunity?.currency ?? "OMR");
  const [probability, setProbability] = useState(String(opportunity?.probability ?? probabilityForStage("identified", 10)));
  const [probabilityTouched, setProbabilityTouched] = useState(false);
  const [expectedCloseOn, setExpectedCloseOn] = useState(opportunity?.expected_close_on ?? "");
  const [ownerId, setOwnerId] = useState<string>(
    opportunity ? (opportunity.owner_id ? String(opportunity.owner_id) : "") : defaultOwnerId ? String(defaultOwnerId) : ""
  );
  const [source, setSource] = useState<CrmSource>(opportunity?.source ?? "direct");
  const [lostReason, setLostReason] = useState(opportunity?.lost_reason ?? "");
  const [notes, setNotes] = useState(opportunity?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  function changeStage(next: CrmStage) {
    setStage(next);
    if (!probabilityTouched) setProbability(String(probabilityForStage(next, Number(probability) || 0)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!customerId) {
      setError("Choose the customer");
      return;
    }
    if (!name.trim()) {
      setError("Name is required");
      return;
    }
    if (stage === "lost" && !lostReason.trim()) {
      setError("Say why it was lost");
      return;
    }
    setSaving(true);
    try {
      const body = {
        customerId: Number(customerId),
        name,
        offering,
        stage,
        value,
        currency,
        probability: Number(probability),
        expectedCloseOn,
        ownerId: ownerId ? Number(ownerId) : null,
        source,
        lostReason,
        notes,
      };
      const res = await saveKey.send(
        opportunity ? `/api/crm/opportunities/${opportunity.id}` : "/api/crm/opportunities",
        opportunity ? "PATCH" : "POST",
        body
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save this opportunity");
        return;
      }
      onSaved();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!opportunity || !onDeleted) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/opportunities/${opportunity.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to delete this opportunity");
        return;
      }
      setConfirmingDelete(false);
      onDeleted();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-lg">
        <div className="flex items-center justify-between">
          <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">
            {opportunity ? "Edit opportunity" : "New opportunity"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
          >
            ✕
          </button>
        </div>
        {opportunity || customer ? (
          <p className="text-xs text-black/50 dark:text-white/50 -mt-2">For {opportunity?.customer_name ?? customer?.name}</p>
        ) : (
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="opp-customer">
              Customer
            </label>
            <select id="opp-customer" className={inputClass} value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
              <option value="">Choose…</option>
              {(customers ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="opp-name">
            Name
          </label>
          <input
            id="opp-name"
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. 4 patrol USVs for the northern coast"
            autoFocus
            required
            maxLength={200}
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="opp-offering">
            What we&apos;re offering
          </label>
          <input
            id="opp-offering"
            className={inputClass}
            value={offering}
            onChange={(e) => setOffering(e.target.value)}
            placeholder="e.g. platform + surveillance package + 2 years' support"
            maxLength={1000}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="opp-stage">
              Stage
            </label>
            <select id="opp-stage" className={inputClass} value={stage} onChange={(e) => changeStage(e.target.value as CrmStage)}>
              {CRM_STAGES.map((s) => (
                <option key={s} value={s}>
                  {CRM_STAGE_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="opp-probability">
              Probability (%)
            </label>
            <input
              id="opp-probability"
              type="number"
              min={0}
              max={100}
              step={1}
              className={inputClass}
              value={probability}
              onChange={(e) => {
                setProbability(e.target.value);
                setProbabilityTouched(true);
              }}
            />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="opp-value">
              Value
            </label>
            <input
              id="opp-value"
              type="number"
              min={0}
              step={moneyStep(currency)}
              className={inputClass}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="0"
            />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="opp-currency">
              Currency
            </label>
            <input
              id="opp-currency"
              className={inputClass}
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              maxLength={3}
            />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="opp-close">
              Expected close
            </label>
            <input id="opp-close" type="date" className={inputClass} value={expectedCloseOn} onChange={(e) => setExpectedCloseOn(e.target.value)} />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="opp-owner">
              Owner
            </label>
            <select id="opp-owner" className={inputClass} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              <option value="">No owner</option>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="opp-source">
              Came from
            </label>
            <select id="opp-source" className={inputClass} value={source} onChange={(e) => setSource(e.target.value as CrmSource)}>
              {CRM_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {CRM_SOURCE_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
        </div>
        {stage === "lost" && (
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="opp-lost">
              Why was it lost?
            </label>
            <input
              id="opp-lost"
              className={inputClass}
              value={lostReason}
              onChange={(e) => setLostReason(e.target.value)}
              placeholder="e.g. price; a competitor's local partner; budget moved to next year"
              maxLength={1000}
            />
          </div>
        )}
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="opp-notes">
            Notes
          </label>
          <textarea id="opp-notes" className={`${inputClass} min-h-[60px]`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} />
        </div>

        <FormError message={error} />

        <div className="flex items-center justify-between pt-2">
          {opportunity && onDeleted ? (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setConfirmingDelete(true);
              }}
              className="text-sm text-red-600 dark:text-red-400"
            >
              Delete
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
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
        </div>
      </ModalShell>
      <AnimatePresence>
        {confirmingDelete && opportunity && (
          <ConfirmModal
            title="Delete opportunity"
            message={`Delete "${opportunity.name}"? This can't be undone. To keep it on record, move it to Lost instead.`}
            confirmLabel="Delete"
            loading={deleting}
            error={error}
            onConfirm={handleDelete}
            onCancel={() => setConfirmingDelete(false)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
