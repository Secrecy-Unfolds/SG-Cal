"use client";

import { useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { CrmOwnerOption } from "@/lib/crm";
import type { CrmLeadRow } from "@/lib/crmEvents";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

// A person met at an event (0.5.121, Customer Relations item 10): quick to
// fill at the stand; only the name is needed.
export default function CrmLeadFormModal({
  eventId,
  eventName,
  lead,
  staff,
  myId,
  onClose,
  onSaved,
}: {
  eventId: number;
  eventName: string;
  lead?: CrmLeadRow;
  staff: CrmOwnerOption[];
  myId: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const [personName, setPersonName] = useState(lead?.person_name ?? "");
  const [organization, setOrganization] = useState(lead?.organization ?? "");
  const [title, setTitle] = useState(lead?.title ?? "");
  const [email, setEmail] = useState(lead?.email ?? "");
  const [phone, setPhone] = useState(lead?.phone ?? "");
  const [interest, setInterest] = useState(lead?.interest ?? "");
  const [notes, setNotes] = useState(lead?.notes ?? "");
  const [ownerId, setOwnerId] = useState(lead ? (lead.owner_id ? String(lead.owner_id) : "") : String(myId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!personName.trim()) {
      setError("The person's name is required");
      return;
    }
    setSaving(true);
    try {
      const body = { personName, organization, title, email, phone, interest, notes, ownerId };
      const res = await saveKey.send(lead ? `/api/crm/leads/${lead.id}` : `/api/crm/events/${eventId}/leads`, lead ? "PATCH" : "POST", body);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save this lead");
        return;
      }
      onSaved();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  const field = (id: string, label: string, value: string, set: (v: string) => void, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-1">
      <label className="text-sm font-medium" htmlFor={id}>
        {label}
      </label>
      <input id={id} className={inputClass} value={value} onChange={(e) => set(e.target.value)} {...extra} />
    </div>
  );

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{lead ? "Edit lead" : "Add a lead"}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 -mt-2">Met at {eventName}</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {field("crm-lead-name", "Name", personName, setPersonName, { autoFocus: true, required: true, maxLength: 200 })}
        {field("crm-lead-org", "Organization", organization, setOrganization, { maxLength: 200, placeholder: "e.g. Royal Navy of Oman" })}
        {field("crm-lead-title", "Title or rank", title, setTitle, { maxLength: 200 })}
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-lead-owner">
            Owner (follows it up)
          </label>
          <select id="crm-lead-owner" className={inputClass} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            <option value="">No owner</option>
            {staff.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.name}
                {s.id === myId ? " (you)" : ""}
              </option>
            ))}
          </select>
        </div>
        {field("crm-lead-email", "Email", email, setEmail, { type: "email", maxLength: 200 })}
        {field("crm-lead-phone", "Phone", phone, setPhone, { maxLength: 60 })}
      </div>
      {field("crm-lead-interest", "Interested in", interest, setInterest, { maxLength: 500, placeholder: "e.g. two interceptors for the Musandam coast" })}
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-lead-notes">
          Notes
        </label>
        <textarea
          id="crm-lead-notes"
          className={`${inputClass} min-h-[60px]`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. wants a demo in March; budget approved next year"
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
