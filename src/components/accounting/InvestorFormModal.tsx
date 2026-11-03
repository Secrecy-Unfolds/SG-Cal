"use client";

import { useState } from "react";
import type { InvestorRow } from "@/lib/investors";
import { FormError } from "@/components/FormError";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

export default function InvestorFormModal({
  investor,
  onClose,
  onSaved,
}: {
  investor?: InvestorRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(investor?.name ?? "");
  const [entityType, setEntityType] = useState(investor?.entity_type ?? "");
  const [contact, setContact] = useState(investor?.contact ?? "");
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
      const res = await fetch(investor ? `/api/investors/${investor.id}` : "/api/investors", {
        method: investor ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), entityType: entityType.trim(), contact: contact.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save investor");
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
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{investor ? "Edit investor" : "New investor"}</h2>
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
        <label className="text-sm font-medium">Entity type</label>
        <input
          className={inputClass}
          placeholder="Individual, company, fund, etc."
          value={entityType}
          onChange={(e) => setEntityType(e.target.value)}
        />
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Contact</label>
        <input className={inputClass} value={contact} onChange={(e) => setContact(e.target.value)} />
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
