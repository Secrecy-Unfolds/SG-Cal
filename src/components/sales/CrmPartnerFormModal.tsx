"use client";

import { useState } from "react";
import { X } from "lucide-react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import type { CrmPartnerRow } from "@/lib/crmPartners";
import { CRM_ORG_TYPE_LABELS, type CrmOrgType } from "@/lib/crmDisplay";
import { CRM_MAX_AREAS, parseAreas } from "@/lib/crmProfileDisplay";
import {
  CRM_COMMISSION_BASES,
  CRM_COMMISSION_BASIS_LABELS,
  CRM_COVERED_TYPES,
  CRM_PARTNER_KINDS,
  CRM_PARTNER_KIND_LABELS,
  type CrmCommissionBasis,
  type CrmPartnerKind,
} from "@/lib/crmPartnersDisplay";
import { moneyStep } from "@/lib/moneyPrecision";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

// A partner's agreement (0.5.124, Customer Relations item 11): the kind,
// territory, customer types, exclusivity, usual commission, dates and the
// Oman commercial agency registration number.
export default function CrmPartnerFormModal({
  customer,
  partner,
  onClose,
  onSaved,
}: {
  customer: { id: number; name: string };
  partner: CrmPartnerRow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [kind, setKind] = useState<CrmPartnerKind>(partner?.kind ?? "agent");
  const [territories, setTerritories] = useState<string[]>(partner?.territories ?? []);
  const [newTerritory, setNewTerritory] = useState("");
  const [types, setTypes] = useState<CrmOrgType[]>(partner?.customer_types ?? []);
  const [exclusive, setExclusive] = useState(partner?.exclusive ?? false);
  const [basis, setBasis] = useState<CrmCommissionBasis>(partner?.commission_basis ?? (partner?.kind === "referral" ? "fixed" : "percent"));
  const [percent, setPercent] = useState(partner?.commission_percent ? String(Number(partner.commission_percent)) : "");
  const [amount, setAmount] = useState(partner?.commission_amount ?? "");
  const [currency, setCurrency] = useState(partner?.commission_currency ?? "OMR");
  const [startsOn, setStartsOn] = useState(partner?.starts_on ?? "");
  const [endsOn, setEndsOn] = useState(partner?.ends_on ?? "");
  const [registrationNo, setRegistrationNo] = useState(partner?.registration_no ?? "");
  const [notes, setNotes] = useState(partner?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function addTerritory() {
    setTerritories(parseAreas([...territories, ...newTerritory.split(",")]));
    setNewTerritory("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/crm/accounts/${customer.id}/partner`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          // Whatever is still typed in the box counts too.
          territories: parseAreas([...territories, ...newTerritory.split(",")]),
          customerTypes: types,
          exclusive,
          basis,
          percent,
          amount,
          currency,
          startsOn,
          endsOn,
          registrationNo,
          notes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save the agreement");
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
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-xl">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{partner ? "Partner agreement" : "Set up the partner agreement"}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 -mt-2">{customer.name}</p>

      <fieldset className="space-y-1">
        <legend className="text-sm font-medium mb-1">Kind of partner</legend>
        <div className="flex flex-wrap gap-4">
          {CRM_PARTNER_KINDS.map((k) => (
            <label key={k} className="flex items-center gap-2 text-sm">
              <input type="radio" name="partner-kind" checked={kind === k} onChange={() => setKind(k)} />
              {CRM_PARTNER_KIND_LABELS[k]}
            </label>
          ))}
        </div>
        <p className="text-xs text-black/40 dark:text-white/40">
          {kind === "agent" ? "Represents us to customers and earns a commission on the deals it brings." : "Passes us a lead and gets a finder's fee."}
        </p>
      </fieldset>

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="partner-territory">
          Territory
        </label>
        {territories.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 pb-1">
            {territories.map((t) => (
              <li key={t} className="inline-flex items-center gap-1 rounded-full bg-black/5 dark:bg-white/10 pl-2.5 pr-1 py-0.5 text-xs">
                {t}
                <button
                  type="button"
                  onClick={() => setTerritories(territories.filter((x) => x !== t))}
                  aria-label={`Remove ${t}`}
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
            id="partner-territory"
            className={inputClass}
            value={newTerritory}
            onChange={(e) => setNewTerritory(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addTerritory();
              }
            }}
            placeholder="e.g. Oman, UAE, Kenya"
            maxLength={400}
            disabled={territories.length >= CRM_MAX_AREAS}
          />
          <button
            type="button"
            onClick={addTerritory}
            disabled={!newTerritory.trim()}
            className="shrink-0 rounded-lg border border-black/10 dark:border-white/10 px-3 py-2 text-sm hover:bg-black/[0.03] dark:hover:bg-white/5 disabled:opacity-50"
          >
            Add
          </button>
        </div>
        <p className="text-xs text-black/40 dark:text-white/40">
          Countries, as written on customers (Country). Enter or Add; commas add several. A deal outside it shows a warning.
        </p>
      </div>

      <fieldset className="space-y-1">
        <legend className="text-sm font-medium mb-1">Customer types it covers</legend>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1">
          {CRM_COVERED_TYPES.map((t) => (
            <label key={t} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={types.includes(t)}
                onChange={(e) => setTypes(e.target.checked ? [...types, t] : types.filter((x) => x !== t))}
              />
              {CRM_ORG_TYPE_LABELS[t]}
            </label>
          ))}
        </div>
        <p className="text-xs text-black/40 dark:text-white/40">None ticked: any type.</p>
      </fieldset>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={exclusive} onChange={(e) => setExclusive(e.target.checked)} />
        Exclusive in its territory
      </label>

      <div className="space-y-2">
        <div className="text-sm font-medium">Usual commission</div>
        <div className="flex flex-wrap gap-4">
          {CRM_COMMISSION_BASES.map((b) => (
            <label key={b} className="flex items-center gap-2 text-sm">
              <input type="radio" name="partner-basis" checked={basis === b} onChange={() => setBasis(b)} />
              {CRM_COMMISSION_BASIS_LABELS[b]}
            </label>
          ))}
        </div>
        {basis === "percent" ? (
          <div className="flex items-center gap-2 max-w-[14rem]">
            <input
              id="partner-percent"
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
        <p className="text-xs text-black/40 dark:text-white/40">The starting point on each deal; a deal can have its own terms.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="partner-starts">
            Starts
          </label>
          <input id="partner-starts" type="date" className={inputClass} value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="partner-ends">
            Ends
          </label>
          <input id="partner-ends" type="date" className={inputClass} value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="partner-reg">
            Agency registration no.
          </label>
          <input
            id="partner-reg"
            className={inputClass}
            value={registrationNo}
            onChange={(e) => setRegistrationNo(e.target.value)}
            maxLength={100}
          />
        </div>
      </div>
      <p className="text-xs text-black/40 dark:text-white/40 -mt-1">
        With an end date and an account owner, the owner is emailed 60 days before it ends. Once ended, the partner can&apos;t go on new deals.
        The registration number is the Oman commercial agency one, if registered.
      </p>

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="partner-notes">
          Notes
        </label>
        <textarea
          id="partner-notes"
          className={`${inputClass} min-h-[60px]`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. paid within 30 days of our customer paying us"
          maxLength={4000}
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
