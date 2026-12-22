"use client";

import { useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { CrmAssetRow } from "@/lib/crmProfile";
import { CRM_ASSET_TYPES, CRM_ASSET_TYPE_LABELS, type CrmAssetType } from "@/lib/crmProfileDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

// An asset in a customer's fleet: what it is, how many, who made it (ours or
// a competitor's), and when it went into service and is due for replacement
// (0.5.120, Customer Relations item 8).
export default function CrmAssetFormModal({
  customerId,
  customerName,
  asset,
  onClose,
  onSaved,
}: {
  customerId: number;
  customerName: string;
  asset?: CrmAssetRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const [assetType, setAssetType] = useState<CrmAssetType>(asset?.asset_type ?? "patrol_boat");
  const [model, setModel] = useState(asset?.model ?? "");
  const [quantity, setQuantity] = useState(String(asset?.quantity ?? 1));
  const [maker, setMaker] = useState(asset?.maker ?? "");
  const [isOurs, setIsOurs] = useState(asset?.is_ours ?? false);
  const [inServiceYear, setInServiceYear] = useState(asset?.in_service_year ? String(asset.in_service_year) : "");
  const [replacementYear, setReplacementYear] = useState(asset?.replacement_year ? String(asset.replacement_year) : "");
  const [notes, setNotes] = useState(asset?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = { assetType, model, quantity, maker, isOurs, inServiceYear, replacementYear, notes };
      const res = await saveKey.send(asset ? `/api/crm/assets/${asset.id}` : `/api/crm/accounts/${customerId}/assets`, asset ? "PATCH" : "POST", body);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save this asset");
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
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{asset ? "Edit asset" : "Add an asset"}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 -mt-2">In {customerName}&apos;s fleet</p>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1 sm:col-span-2">
          <label className="text-sm font-medium" htmlFor="crm-asset-type">
            Type
          </label>
          <select id="crm-asset-type" className={inputClass} value={assetType} onChange={(e) => setAssetType(e.target.value as CrmAssetType)}>
            {CRM_ASSET_TYPES.map((t) => (
              <option key={t} value={t}>
                {CRM_ASSET_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-asset-qty">
            How many
          </label>
          <input
            id="crm-asset-qty"
            type="number"
            min={1}
            max={10000}
            step={1}
            className={inputClass}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            required
          />
        </div>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-asset-model">
          Class or model
        </label>
        <input
          id="crm-asset-model"
          className={inputClass}
          value={model}
          onChange={(e) => setModel(e.target.value)}
          placeholder="e.g. 38 m fast patrol boat"
          maxLength={200}
          autoFocus
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-asset-maker">
            Maker
          </label>
          <input id="crm-asset-maker" className={inputClass} value={maker} onChange={(e) => setMaker(e.target.value)} maxLength={200} />
        </div>
        <label className="flex items-center gap-2 text-sm pb-2">
          <input type="checkbox" checked={isOurs} onChange={(e) => setIsOurs(e.target.checked)} />
          Ours (we supplied it)
        </label>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-asset-service">
            In service since
          </label>
          <input
            id="crm-asset-service"
            type="number"
            min={1950}
            max={2100}
            step={1}
            className={inputClass}
            value={inServiceYear}
            onChange={(e) => setInServiceYear(e.target.value)}
            placeholder="Year"
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-asset-replace">
            Replacement due
          </label>
          <input
            id="crm-asset-replace"
            type="number"
            min={1950}
            max={2100}
            step={1}
            className={inputClass}
            value={replacementYear}
            onChange={(e) => setReplacementYear(e.target.value)}
            placeholder="Year"
          />
        </div>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-asset-notes">
          Notes
        </label>
        <textarea
          id="crm-asset-notes"
          className={`${inputClass} min-h-[60px]`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. two of them laid up; mid-life refit planned"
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
