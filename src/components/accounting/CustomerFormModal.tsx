"use client";

import { useState } from "react";
import type { CustomerRow } from "@/lib/customers";
import { FormError } from "@/components/FormError";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { useSaveKey } from "@/components/useSaveKey";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

export default function CustomerFormModal({
  customer,
  onClose,
  onSaved,
}: {
  customer?: CustomerRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const [name, setName] = useState(customer?.name ?? "");
  const [contact, setContact] = useState(customer?.contact ?? "");
  const [email, setEmail] = useState(customer?.email ?? "");
  const [address, setAddress] = useState(customer?.address ?? "");
  const [vatin, setVatin] = useState(customer?.vatin ?? "");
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
      const res = await saveKey.send(customer ? `/api/customers/${customer.id}` : "/api/customers", customer ? "PATCH" : "POST", {
        name: name.trim(),
        contact: contact.trim(),
        email: email.trim(),
        address: address.trim(),
        vatin: vatin.trim(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save customer");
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
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{customer ? "Edit customer" : "New customer"}</h2>
        <button
          type="button"
          onClick={onClose}
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Name</label>
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Email</label>
        <input type="email" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Contact</label>
        <input className={inputClass} value={contact} onChange={(e) => setContact(e.target.value)} />
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Address</label>
        <input className={inputClass} value={address} onChange={(e) => setAddress(e.target.value)} />
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium">VAT number (VATIN, optional)</label>
        <input
          className={inputClass}
          value={vatin}
          onChange={(e) => setVatin(e.target.value)}
          placeholder="For a VAT-registered business customer"
          maxLength={30}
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
            disabled={saving}
            className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
          >
            <BusyLabel busy={saving} label="Saving...">Save</BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
