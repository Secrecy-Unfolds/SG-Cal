"use client";

import { useMemo, useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { CrmCommissionRow, CrmPartnerRow } from "@/lib/crmPartners";
import type { CrmOrgType } from "@/lib/crmDisplay";
import {
  CRM_COMMISSION_BASES,
  CRM_COMMISSION_BASIS_LABELS,
  CRM_PARTNER_KIND_LABELS,
  commissionAmount,
  coverageWarnings,
  partnerEligibility,
  type CrmCommissionBasis,
} from "@/lib/crmPartnersDisplay";
import { formatGroupedAmount, moneyStep } from "@/lib/moneyPrecision";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

type Deal = { id: number; name: string; value: string; currency: string; customerId: number; country: string; orgType: CrmOrgType };

// Puts a partner on a deal, or changes its terms there (0.5.124). The
// terms start from the partner's agreement; the partner can't change once
// it's on.
export default function CrmCommissionFormModal({
  deal,
  partners,
  commission,
  alreadyOn,
  today,
  onClose,
  onSaved,
}: {
  deal: Deal;
  partners: CrmPartnerRow[];
  commission: CrmCommissionRow | null;
  // Partners already on this deal (left out of the picker).
  alreadyOn: number[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const choices = useMemo(
    () => partners.filter((p) => p.customer_id !== deal.customerId && !alreadyOn.includes(p.customer_id)),
    [partners, deal.customerId, alreadyOn]
  );
  const firstEligible = choices.find((p) => partnerEligibility(p, today).ok);
  const [partnerId, setPartnerId] = useState<string>(commission ? String(commission.partner_id) : firstEligible ? String(firstEligible.customer_id) : "");
  const partner = commission
    ? partners.find((p) => p.customer_id === commission.partner_id) ?? null
    : choices.find((p) => String(p.customer_id) === partnerId) ?? null;

  const fromAgreement = (p: CrmPartnerRow | null) => ({
    basis: (p?.commission_basis ?? "percent") as CrmCommissionBasis,
    percent: p?.commission_percent ? String(Number(p.commission_percent)) : "",
    amount: p?.commission_amount ?? "",
    currency: p?.commission_basis === "fixed" ? p.commission_currency : deal.currency,
  });
  const start = commission
    ? {
        basis: commission.basis,
        percent: commission.percent ? String(Number(commission.percent)) : "",
        amount: commission.fixed_amount ?? "",
        currency: commission.basis === "fixed" ? commission.currency : deal.currency,
      }
    : fromAgreement(firstEligible ?? null);
  const [basis, setBasis] = useState<CrmCommissionBasis>(start.basis);
  const [percent, setPercent] = useState(start.percent);
  const [amount, setAmount] = useState(start.amount);
  const [currency, setCurrency] = useState(start.currency);
  const [notes, setNotes] = useState(commission?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function pick(id: string) {
    setPartnerId(id);
    const t = fromAgreement(choices.find((p) => String(p.customer_id) === id) ?? null);
    setBasis(t.basis);
    setPercent(t.percent);
    setAmount(t.amount);
    setCurrency(t.currency);
  }

  const warnings = partner ? coverageWarnings(partner, { country: deal.country, org_type: deal.orgType }) : [];
  const preview =
    basis === "percent" && Number(percent) > 0
      ? commissionAmount({ basis, percent, fixed_amount: null, currency: deal.currency }, { value: deal.value, currency: deal.currency })
      : null;
  const pickedIneligible = !commission && partner ? partnerEligibility(partner, today) : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = { partnerId: partnerId ? Number(partnerId) : null, basis, percent, amount, currency, notes };
      const res = await saveKey.send(
        commission ? `/api/crm/commissions/${commission.id}` : `/api/crm/opportunities/${deal.id}/commissions`,
        commission ? "PATCH" : "POST",
        body
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save");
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
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{commission ? "Commission terms" : "Add a partner"}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 -mt-2">{deal.name}</p>

      {commission ? (
        <div className="text-sm">
          <span className="font-medium">{commission.partner_name}</span>{" "}
          <span className="text-black/50 dark:text-white/50">· {CRM_PARTNER_KIND_LABELS[commission.partner_kind]}</span>
        </div>
      ) : choices.length === 0 ? (
        <p className="text-sm text-black/60 dark:text-white/60">
          No partner can be added. A partner is a customer of type Partner with an agreement; set one up on its page under Customers.
        </p>
      ) : (
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="commission-partner">
            Partner
          </label>
          <select id="commission-partner" className={inputClass} value={partnerId} onChange={(e) => pick(e.target.value)}>
            {!firstEligible && <option value="">Choose…</option>}
            {choices.map((p) => {
              const ok = partnerEligibility(p, today);
              return (
                <option key={p.customer_id} value={String(p.customer_id)} disabled={!ok.ok}>
                  {p.name} · {CRM_PARTNER_KIND_LABELS[p.kind]}
                  {ok.ok ? "" : ` (${ok.reason.charAt(0).toLowerCase()}${ok.reason.slice(1)})`}
                </option>
              );
            })}
          </select>
          {!firstEligible && (
            <p className="text-xs text-black/50 dark:text-white/50">
              None can go on deals yet: a partner needs its due diligence approved and an agreement that hasn&apos;t ended.
            </p>
          )}
          {pickedIneligible && !pickedIneligible.ok && <p className="text-xs text-red-700 dark:text-red-300">{pickedIneligible.reason}</p>}
        </div>
      )}

      {warnings.length > 0 && (
        <ul className="text-xs text-amber-700 dark:text-amber-300 list-disc pl-4 -mt-1">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}

      <div className="space-y-2">
        <div className="text-sm font-medium">Commission on this deal</div>
        <div className="flex flex-wrap gap-4">
          {CRM_COMMISSION_BASES.map((b) => (
            <label key={b} className="flex items-center gap-2 text-sm">
              <input type="radio" name="commission-basis" checked={basis === b} onChange={() => setBasis(b)} />
              {CRM_COMMISSION_BASIS_LABELS[b]}
            </label>
          ))}
        </div>
        {basis === "percent" ? (
          <div className="flex items-center gap-2 max-w-[14rem]">
            <input
              aria-label="Commission %"
              type="number"
              min={0}
              max={100}
              step="0.001"
              className={inputClass}
              value={percent}
              onChange={(e) => setPercent(e.target.value)}
              placeholder="e.g. 5"
            />
            <span className="text-sm text-black/60 dark:text-white/60 shrink-0">% before VAT</span>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2 max-w-sm">
            <input
              aria-label="Fixed fee"
              type="number"
              min={0}
              step={moneyStep(currency)}
              className={`${inputClass} col-span-2`}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Fee"
            />
            <input
              aria-label="Currency"
              className={inputClass}
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              maxLength={3}
            />
          </div>
        )}
        <p className="text-xs text-black/50 dark:text-white/50">
          {preview
            ? `Comes to ${formatGroupedAmount(preview.amount, preview.currency)} ${preview.currency} on the deal's value of ${formatGroupedAmount(
                deal.value,
                deal.currency
              )} ${deal.currency}; it follows the value until it's approved.`
            : "Earned once the deal is Won; approving it fixes the amount."}
        </p>
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="commission-notes">
          Notes
        </label>
        <textarea
          id="commission-notes"
          className={`${inputClass} min-h-[50px]`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. introduced us to the Navy's procurement office"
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
          <button
            type="submit"
            disabled={saving || (!commission && (!partner || (pickedIneligible !== null && !pickedIneligible.ok)))}
            className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
          >
            <BusyLabel busy={saving} label="Saving...">
              {commission ? "Save" : "Add partner"}
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
