"use client";

import { useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { CrmContactRow } from "@/lib/crm";
import { CRM_DECISION_ROLES, CRM_DECISION_ROLE_LABELS, type CrmDecisionRole } from "@/lib/crmDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

// A person at a customer or prospect, with their part in the buying
// decision (0.5.113).
export default function CrmContactFormModal({
  customerId,
  customerName,
  contact,
  isFirst,
  onClose,
  onSaved,
}: {
  customerId: number;
  customerName: string;
  contact?: CrmContactRow;
  // The first person added becomes the main contact anyway.
  isFirst: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const [name, setName] = useState(contact?.name ?? "");
  const [title, setTitle] = useState(contact?.title ?? "");
  const [decisionRole, setDecisionRole] = useState<CrmDecisionRole>(contact?.decision_role ?? "other");
  const [email, setEmail] = useState(contact?.email ?? "");
  const [phone, setPhone] = useState(contact?.phone ?? "");
  const [notes, setNotes] = useState(contact?.notes ?? "");
  const [isPrimary, setIsPrimary] = useState(contact?.is_primary ?? isFirst);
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
      const body = { name, title, decisionRole, email, phone, notes, isPrimary };
      const res = await saveKey.send(
        contact ? `/api/crm/contacts/${contact.id}` : `/api/crm/accounts/${customerId}/contacts`,
        contact ? "PATCH" : "POST",
        body
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save this person");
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
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{contact ? "Edit person" : "Add a person"}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 -mt-2">At {customerName}</p>

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-person-name">
          Name
        </label>
        <input
          id="crm-person-name"
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
          required
          maxLength={200}
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-person-title">
            Title or rank
          </label>
          <input
            id="crm-person-title"
            className={inputClass}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Commander, Head of Procurement"
            maxLength={200}
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-person-role">
            Role in the decision
          </label>
          <select
            id="crm-person-role"
            className={inputClass}
            value={decisionRole}
            onChange={(e) => setDecisionRole(e.target.value as CrmDecisionRole)}
          >
            {CRM_DECISION_ROLES.map((r) => (
              <option key={r} value={r}>
                {CRM_DECISION_ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-person-email">
            Email
          </label>
          <input id="crm-person-email" type="email" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-person-phone">
            Phone
          </label>
          <input id="crm-person-phone" className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={60} />
        </div>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-person-notes">
          Notes
        </label>
        <textarea
          id="crm-person-notes"
          className={`${inputClass} min-h-[70px]`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. signs off on anything above 100,000 OMR; prefers a call"
          maxLength={2000}
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={isPrimary} onChange={(e) => setIsPrimary(e.target.checked)} disabled={isFirst && !contact} />
        Main contact
        {isFirst && !contact && <span className="text-xs text-black/40 dark:text-white/40">(the first person added is)</span>}
      </label>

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
