"use client";

import { useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { CrmAccountRow, CrmOwnerOption } from "@/lib/crm";
import {
  CRM_ORG_TYPES,
  CRM_ORG_TYPE_LABELS,
  CRM_STATUSES,
  CRM_STATUS_LABELS,
  type CrmOrgType,
  type CrmStatus,
} from "@/lib/crmDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

// Add or edit a customer or prospect (0.5.113). One added here stays out
// of Accounting until it's handed over; the name, contact, email, address
// and VAT number are the ones Accounting will see then.
export default function CrmAccountFormModal({
  account,
  owners,
  defaultOwnerId,
  onClose,
  onSaved,
}: {
  account?: CrmAccountRow;
  owners: CrmOwnerOption[];
  defaultOwnerId?: number;
  onClose: () => void;
  onSaved: (account: CrmAccountRow) => void;
}) {
  const saveKey = useSaveKey();
  const [name, setName] = useState(account?.name ?? "");
  const [orgType, setOrgType] = useState<CrmOrgType>(account?.org_type ?? "other");
  const [status, setStatus] = useState<CrmStatus>(account?.status ?? "prospect");
  const [country, setCountry] = useState(account?.country ?? "Oman");
  const [ownerId, setOwnerId] = useState<string>(
    account ? (account.owner_id ? String(account.owner_id) : "") : defaultOwnerId ? String(defaultOwnerId) : ""
  );
  const [contact, setContact] = useState(account?.contact ?? "");
  const [email, setEmail] = useState(account?.email ?? "");
  const [phone, setPhone] = useState(account?.phone ?? "");
  const [website, setWebsite] = useState(account?.website ?? "");
  const [address, setAddress] = useState(account?.address ?? "");
  const [vatin, setVatin] = useState(account?.vatin ?? "");
  const [notes, setNotes] = useState(account?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Name is required");
      return;
    }
    setSaving(true);
    try {
      const body = {
        name,
        orgType,
        status,
        country,
        ownerId: ownerId ? Number(ownerId) : null,
        contact,
        email,
        phone,
        website,
        address,
        vatin,
        notes,
      };
      const res = await saveKey.send(account ? `/api/crm/accounts/${account.id}` : "/api/crm/accounts", account ? "PATCH" : "POST", body);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save this customer");
        return;
      }
      onSaved(data.account);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-lg">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{account ? "Edit customer" : "New customer"}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      {!account && (
        <p className="text-xs text-black/50 dark:text-white/50 -mt-2">
          Accounting won&apos;t see it until you send it there, or its first sales order is confirmed.
        </p>
      )}

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-name">
          Name
        </label>
        <input
          id="crm-name"
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Royal Navy of Oman"
          autoFocus
          required
          maxLength={200}
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-type">
            Type
          </label>
          <select id="crm-type" className={inputClass} value={orgType} onChange={(e) => setOrgType(e.target.value as CrmOrgType)}>
            {CRM_ORG_TYPES.map((t) => (
              <option key={t} value={t}>
                {CRM_ORG_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-status">
            Status
          </label>
          <select id="crm-status" className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as CrmStatus)}>
            {CRM_STATUSES.map((s) => (
              <option key={s} value={s}>
                {CRM_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-country">
            Country
          </label>
          <input id="crm-country" className={inputClass} value={country} onChange={(e) => setCountry(e.target.value)} maxLength={100} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-owner">
            Account owner
          </label>
          <select id="crm-owner" className={inputClass} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            <option value="">No owner</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-email">
            Email
          </label>
          <input id="crm-email" type="email" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-phone">
            Phone
          </label>
          <input id="crm-phone" className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={60} />
        </div>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-contact">
          Contact line
        </label>
        <input
          id="crm-contact"
          className={inputClass}
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          placeholder="Who Accounting deals with, e.g. Finance Directorate, +968 …"
          maxLength={200}
        />
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-website">
          Website
        </label>
        <input id="crm-website" className={inputClass} value={website} onChange={(e) => setWebsite(e.target.value)} maxLength={300} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1 sm:col-span-2">
          <label className="text-sm font-medium" htmlFor="crm-address">
            Address
          </label>
          <input id="crm-address" className={inputClass} value={address} onChange={(e) => setAddress(e.target.value)} maxLength={500} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-vatin">
            VAT number
          </label>
          <input id="crm-vatin" className={inputClass} value={vatin} onChange={(e) => setVatin(e.target.value)} maxLength={30} />
        </div>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-notes">
          Notes
        </label>
        <textarea
          id="crm-notes"
          className={`${inputClass} min-h-[70px]`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. fleet renewal planned for 2027; met at the maritime expo"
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
