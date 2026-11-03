"use client";

import { useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import ConfirmModal from "@/components/ConfirmModal";
import { FormError } from "@/components/FormError";
import { FACILITY_TYPES, FACILITY_TYPE_LABELS, type FacilityRow, type FacilityType } from "@/lib/orgDisplay";
import ModalShell from "@/components/ModalShell";
import { AnimatePresence } from "motion/react";
import BusyLabel from "@/components/hud/BusyLabel";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

function FacilityFormModal({
  facility,
  onClose,
  onSaved,
}: {
  facility?: FacilityRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = !!facility;
  const [name, setName] = useState(facility?.name ?? "");
  const [address, setAddress] = useState(facility?.address ?? "");
  const [facilityType, setFacilityType] = useState<FacilityType>(facility?.facility_type ?? "office");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("A facility name is required");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(isEdit ? `/api/org/facilities/${facility!.id}` : "/api/org/facilities", {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), address: address.trim(), facilityType }),
      });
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
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-sm" scroll={false}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">
          {isEdit ? "Edit facility" : "New facility"}
        </h2>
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
        <label className="text-sm font-medium">Type</label>
        <select
          className={inputClass}
          value={facilityType}
          onChange={(e) => setFacilityType(e.target.value as FacilityType)}
        >
          {FACILITY_TYPES.map((t) => (
            <option key={t} value={t}>
              {FACILITY_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Address</label>
        <input className={inputClass} value={address} onChange={(e) => setAddress(e.target.value)} />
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

export default function FacilitiesClient({ facilities }: { facilities: FacilityRow[] }) {
  const router = useAppRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<FacilityRow | null>(null);
  const [deleting, setDeleting] = useState<FacilityRow | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function afterChange() {
    setShowCreate(false);
    setEditing(null);
    router.refresh("Facility saved");
  }

  async function handleDelete() {
    if (!deleting) return;
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(`/api/org/facilities/${deleting.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to delete");
        return;
      }
      setDeleting(null);
      router.refresh("Facility deleted", "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div>
      <div className="flex justify-between items-center gap-3 mb-3">
        <p className="text-xs text-black/50 dark:text-white/50">
          Physical sites — offices, warehouses, vessels. Optional: Inventory items and Attendance check-ins can
          reference one, alongside the existing free-text location.
        </p>
        <span className="btn-glow inline-block shrink-0">
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium"
          >
            + New facility
          </button>
        </span>
      </div>
      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}

      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="text-left text-xs text-black/40 dark:text-white/40 border-b border-black/5 dark:border-white/10">
              <th className="py-2 pr-4 font-medium">Name</th>
              <th className="py-2 pr-4 font-medium">Type</th>
              <th className="py-2 pr-4 font-medium">Address</th>
              <th className="py-2 pr-4 font-medium">In use</th>
              <th className="py-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {facilities.length === 0 && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-xs text-black/40 dark:text-white/40">
                  No facilities yet.
                </td>
              </tr>
            )}
            {facilities.map((f) => (
              <tr key={f.id} className="border-b border-black/5 dark:border-white/10 last:border-b-0">
                <td className="py-2 pr-4 font-medium">{f.name}</td>
                <td className="py-2 pr-4 text-black/60 dark:text-white/60">{FACILITY_TYPE_LABELS[f.facility_type]}</td>
                <td className="py-2 pr-4 text-black/60 dark:text-white/60">{f.address || "—"}</td>
                <td className="py-2 pr-4 text-black/60 dark:text-white/60">{f.usage_count}</td>
                <td className="py-2 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => setEditing(f)}
                    className="text-xs text-accent dark:text-blue-300 hover:underline mr-3"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(f)}
                    className="text-xs text-red-600 dark:text-red-400 hover:underline"
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <AnimatePresence>
        {showCreate && <FacilityFormModal onClose={() => setShowCreate(false)} onSaved={afterChange} />}
      </AnimatePresence>
      <AnimatePresence>
        {editing && <FacilityFormModal facility={editing} onClose={() => setEditing(null)} onSaved={afterChange} />}
      </AnimatePresence>
      <AnimatePresence>
        {deleting && (
          <ConfirmModal
            title="Delete facility"
            message={`Delete "${deleting.name}"? ${
              deleting.usage_count > 0
                ? `${deleting.usage_count} reference${deleting.usage_count === 1 ? "" : "s"} (inventory items, check-ins, or an employee's usual facility) will be cleared, not deleted.`
                : "Nothing references it."
            }`}
            confirmLabel="Delete"
            loading={working}
            error={error}
            onConfirm={handleDelete}
            onCancel={() => setDeleting(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
