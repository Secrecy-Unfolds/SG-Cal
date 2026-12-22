"use client";

import { useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import type { CrmLeadRow } from "@/lib/crmEvents";
import { CRM_ORG_TYPES, CRM_ORG_TYPE_LABELS, type CrmOrgType } from "@/lib/crmDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

// Turns a lead into a customer's person in one step (0.5.121, Customer
// Relations item 10): a new prospect, or an existing customer (picked for
// you when the organization's name matches one), and maybe an opportunity
// whose source is the event. All or nothing.
export default function CrmLeadConvertModal({
  lead,
  eventName,
  eventCurrency,
  customers,
  onClose,
  onSaved,
}: {
  lead: CrmLeadRow;
  eventName: string;
  eventCurrency: string;
  customers: { id: number; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const match = lead.organization ? customers.find((c) => c.name.trim().toLowerCase() === lead.organization.trim().toLowerCase()) : undefined;
  const [target, setTarget] = useState<"new" | "existing">(match ? "existing" : "new");
  const [customerId, setCustomerId] = useState(match ? String(match.id) : "");
  const [customerName, setCustomerName] = useState(lead.organization || lead.person_name);
  const [orgType, setOrgType] = useState<CrmOrgType>("other");
  const [country, setCountry] = useState("");
  const [addPerson, setAddPerson] = useState(true);
  const [startOpportunity, setStartOpportunity] = useState(false);
  const [opportunityName, setOpportunityName] = useState(lead.interest || `${lead.organization || lead.person_name}: lead from ${eventName}`);
  const [opportunityValue, setOpportunityValue] = useState("");
  const [opportunityCurrency, setOpportunityCurrency] = useState(eventCurrency);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/crm/leads/${lead.id}/convert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target,
          customerId,
          customerName,
          orgType,
          country,
          addPerson,
          startOpportunity,
          opportunityName,
          opportunityValue,
          opportunityCurrency,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't convert this lead");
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
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Convert lead</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 -mt-2">
        {lead.person_name}
        {lead.organization ? `, ${lead.organization}` : ""} · met at {eventName}
      </p>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium mb-1">Customer</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="crm-convert-target" checked={target === "new"} onChange={() => setTarget("new")} />
          A new prospect
        </label>
        {target === "new" && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pl-6">
            <div className="space-y-1 sm:col-span-3">
              <label className="text-xs font-medium" htmlFor="crm-convert-name">
                Name
              </label>
              <input id="crm-convert-name" className={inputClass} value={customerName} onChange={(e) => setCustomerName(e.target.value)} maxLength={200} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <label className="text-xs font-medium" htmlFor="crm-convert-type">
                Type
              </label>
              <select id="crm-convert-type" className={inputClass} value={orgType} onChange={(e) => setOrgType(e.target.value as CrmOrgType)}>
                {CRM_ORG_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {CRM_ORG_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium" htmlFor="crm-convert-country">
                Country
              </label>
              <input id="crm-convert-country" className={inputClass} value={country} onChange={(e) => setCountry(e.target.value)} maxLength={100} />
            </div>
          </div>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="crm-convert-target" checked={target === "existing"} onChange={() => setTarget("existing")} disabled={customers.length === 0} />
          An existing customer
          {match && <span className="text-xs text-black/40 dark:text-white/40">(“{match.name}” matches the organization)</span>}
        </label>
        {target === "existing" && (
          <div className="pl-6">
            <select className={inputClass} value={customerId} onChange={(e) => setCustomerId(e.target.value)} aria-label="Existing customer">
              <option value="">Choose…</option>
              {customers.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </fieldset>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={addPerson} onChange={(e) => setAddPerson(e.target.checked)} />
        Add {lead.person_name} as a person there (title, email, phone and notes come along)
      </label>

      <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={startOpportunity} onChange={(e) => setStartOpportunity(e.target.checked)} />
          Also start an opportunity (stage Identified, source Exhibition, linked to this event)
        </label>
        {startOpportunity && (
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pl-6">
            <div className="space-y-1 sm:col-span-4">
              <label className="text-xs font-medium" htmlFor="crm-convert-opp">
                Opportunity name
              </label>
              <input id="crm-convert-opp" className={inputClass} value={opportunityName} onChange={(e) => setOpportunityName(e.target.value)} maxLength={200} />
            </div>
            <div className="space-y-1 sm:col-span-3">
              <label className="text-xs font-medium" htmlFor="crm-convert-value">
                Estimated value
              </label>
              <input
                id="crm-convert-value"
                type="number"
                min={0}
                step="0.001"
                className={inputClass}
                value={opportunityValue}
                onChange={(e) => setOpportunityValue(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium" htmlFor="crm-convert-currency">
                Currency
              </label>
              <input
                id="crm-convert-currency"
                className={`${inputClass} uppercase`}
                value={opportunityCurrency}
                onChange={(e) => setOpportunityCurrency(e.target.value)}
                maxLength={3}
              />
            </div>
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
          <button type="submit" disabled={saving} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
            <BusyLabel busy={saving} label="Converting...">
              Convert
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
