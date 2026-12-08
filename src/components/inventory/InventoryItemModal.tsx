"use client";

import { useEffect, useState } from "react";
import ConfirmModal from "@/components/ConfirmModal";
import CurrencySelect from "@/components/CurrencySelect";
import type { InventoryItemRow } from "@/lib/inventory";
import type { ProjectWithTeams } from "@/lib/projects";
import { ASSET_TYPES, ASSET_TYPE_LABELS, computeDepreciatedValue, type AssetType } from "@/lib/inventoryDisplay";
import TeamProjectPicker, { type TeamProjectValue } from "@/components/organization/TeamProjectPicker";
import DepartmentPicker, { type DepartmentOption } from "@/components/organization/DepartmentPicker";
import { FACILITY_TYPE_LABELS, type FacilityRow } from "@/lib/orgDisplay";
import { FormError } from "@/components/FormError";
import ModalShell from "@/components/ModalShell";
import { AnimatePresence } from "motion/react";
import BusyLabel from "@/components/hud/BusyLabel";
import { useSaveKey } from "@/components/useSaveKey";
import { formatAmount, moneyStep } from "@/lib/moneyPrecision";
import { isEquipmentAccount } from "@/lib/fixedAssetsDisplay";
import type { GlAccountRow } from "@/lib/gl/glDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

export default function InventoryItemModal({
  item,
  projects,
  departments,
  myDepartmentId,
  facilities,
  onClose,
  onSaved,
  onDeleted,
}: {
  item?: InventoryItemRow;
  // v4 per-record narrowing — feeds the optional Team/Project picker,
  // shown only when creating a new item. updateInventoryItem() doesn't
  // re-tag an existing row (see lib/inventory.ts), so editing an item
  // doesn't offer this picker.
  projects: ProjectWithTeams[];
  // Org-hierarchy dashboard redesign — feeds the Department field, same
  // create-only scope as the Team/Project picker above.
  departments: DepartmentOption[];
  myDepartmentId: number | null;
  // Facilities scoping (2026-10-12) — feeds the optional Facility select,
  // alongside (not replacing) the free-text Location field below.
  facilities: FacilityRow[];
  onClose: () => void;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const saveKey = useSaveKey();
  const isEdit = !!item;

  const [name, setName] = useState(item?.name ?? "");
  const [assetType, setAssetType] = useState<AssetType>(item?.asset_type ?? "consumable");
  const [quantity, setQuantity] = useState(item?.quantity ?? 1);
  const [quantityUnit, setQuantityUnit] = useState(item?.quantity_unit ?? "pcs");
  const [purchaseCost, setPurchaseCost] = useState(item?.purchase_cost ?? "");
  const [currency, setCurrency] = useState(item?.currency ?? "OMR");
  const [purchaseDate, setPurchaseDate] = useState(item?.purchase_date ?? "");
  const [currentValue, setCurrentValue] = useState(item?.current_value ?? "");
  const [usefulLifeMonths, setUsefulLifeMonths] = useState(item?.useful_life_months ?? "");
  const [location, setLocation] = useState(item?.location ?? "");
  const [facilityId, setFacilityId] = useState(item?.facility_id ? String(item.facility_id) : "");
  const [notes, setNotes] = useState(item?.notes ?? "");
  // 0.5.84 (A7): where a depreciating asset's cost sits in the books.
  const [equipmentAccountId, setEquipmentAccountId] = useState<number | null>(item?.gl_account_id ?? null);
  const [equipmentAccounts, setEquipmentAccounts] = useState<GlAccountRow[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [teamProject, setTeamProject] = useState<TeamProjectValue>({ projectId: null, teamId: null });
  const [departmentId, setDepartmentId] = useState<number | null>(myDepartmentId);
  const selectedProject = projects.find((p) => p.id === teamProject.projectId) ?? null;

  const isDepreciating = assetType === "depreciating";
  useEffect(() => {
    if (!isDepreciating || equipmentAccounts) return;
    let live = true;
    fetch("/api/gl/accounts")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (live && res.ok) setEquipmentAccounts((data.accounts as GlAccountRow[]).filter(isEquipmentAccount));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [isDepreciating, equipmentAccounts]);
  const liveDepreciatedValue =
    isDepreciating && purchaseCost !== "" && purchaseDate && usefulLifeMonths !== ""
      ? computeDepreciatedValue(Number(purchaseCost), purchaseDate, Number(usefulLifeMonths), currency)
      : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Name is required");
      return;
    }
    setSaving(true);
    try {
      const res = await saveKey.send(isEdit ? `/api/inventory/${item!.id}` : "/api/inventory", isEdit ? "PUT" : "POST", {
          name: name.trim(),
          assetType,
          quantity,
          quantityUnit,
          purchaseCost: purchaseCost === "" ? null : Number(purchaseCost),
          currency,
          purchaseDate: purchaseDate || null,
          // For depreciating assets this is a snapshot only — lib/inventory.ts
          // recomputes it live from purchase cost/date/useful life on every
          // read, so what's sent here never actually shows once useful life
          // is set. Falls back to purchase cost until it can be computed.
          currentValue: isDepreciating
            ? liveDepreciatedValue ?? (purchaseCost === "" ? null : Number(purchaseCost))
            : currentValue === ""
            ? null
            : Number(currentValue),
          usefulLifeMonths: isDepreciating && usefulLifeMonths !== "" ? Number(usefulLifeMonths) : null,
          equipmentAccountId: isDepreciating ? equipmentAccountId : null,
          location,
          facilityId: facilityId === "" ? null : Number(facilityId),
          notes,
          ...(isEdit
            ? {}
            : {
                projectId: teamProject.projectId,
                teamId: teamProject.teamId,
                departmentId: selectedProject ? selectedProject.department_id : departmentId,
              }),
        });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save item");
        return;
      }
      onSaved();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!item) return;
    setConfirmingDelete(false);
    setDeleting(true);
    try {
      const res = await fetch(`/api/inventory/${item.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to delete item");
        return;
      }
      onDeleted();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <ModalShell onClose={onClose} onSubmit={handleSubmit}>
        <div className="flex items-center justify-between">
          <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{isEdit ? "Edit item" : "New item"}</h2>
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
          <label className="text-sm font-medium">Asset type</label>
          <select
            className={`${inputClass} [color-scheme:light] dark:[color-scheme:dark]`}
            value={assetType}
            onChange={(e) => setAssetType(e.target.value as AssetType)}
          >
            {ASSET_TYPES.map((t) => (
              <option
                key={t}
                className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100"
                value={t}
              >
                {ASSET_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-sm font-medium">Quantity</label>
            <input
              type="number"
              min={1}
              className={inputClass}
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
            />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium">Unit</label>
            <input className={inputClass} value={quantityUnit} onChange={(e) => setQuantityUnit(e.target.value)} />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-sm font-medium">Purchase cost</label>
            <input
              type="number"
              step={moneyStep(currency)}
              className={inputClass}
              value={purchaseCost}
              onChange={(e) => setPurchaseCost(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium">Currency</label>
            <CurrencySelect className={inputClass} value={currency} onChange={setCurrency} />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-sm font-medium">Purchase date</label>
            <input
              type="date"
              className={`${inputClass} dark:[color-scheme:dark]`}
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
            />
          </div>
          {isDepreciating ? (
            <div className="space-y-1">
              <label className="text-sm font-medium">Useful life (months)</label>
              <input
                type="number"
                min={1}
                className={inputClass}
                value={usefulLifeMonths}
                onChange={(e) => setUsefulLifeMonths(e.target.value === "" ? "" : Number(e.target.value))}
              />
            </div>
          ) : (
            <div className="space-y-1">
              <label className="text-sm font-medium">Current value</label>
              <input
                type="number"
                step={moneyStep(currency)}
                className={inputClass}
                value={currentValue}
                onChange={(e) => setCurrentValue(e.target.value)}
              />
            </div>
          )}
        </div>

        {isDepreciating && (
          <div className="space-y-1">
            <label className="text-sm font-medium">Equipment account</label>
            <select
              className={inputClass}
              value={equipmentAccountId ?? ""}
              onChange={(e) => setEquipmentAccountId(Number(e.target.value) || null)}
            >
              <option value="" className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
                {equipmentAccounts ? "Choose where its cost sits in the books" : "Loading accounts…"}
              </option>
              {item?.gl_account_id && equipmentAccounts && !equipmentAccounts.some((a) => a.id === item.gl_account_id) && (
                <option value={item.gl_account_id} className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
                  {item.gl_account_label ?? `Account #${item.gl_account_id}`}
                </option>
              )}
              {(equipmentAccounts ?? []).map((a) => (
                <option key={a.id} value={a.id} className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
                  {a.code} {a.name}
                </option>
              ))}
            </select>
            <p className="text-xs text-black/50 dark:text-white/50">
              {equipmentAccountId
                ? "Its cost sits in this account, not in expenses, and reaches expenses through monthly depreciation."
                : "Without one it isn't in the ledger's books: its purchase counts as an expense and nothing depreciates."}
            </p>
          </div>
        )}

        {isDepreciating && (
          <div className="space-y-1">
            <label className="text-sm font-medium">Current value</label>
            <input
              type="text"
              disabled
              className={`${inputClass} opacity-60 cursor-not-allowed`}
              value={
                liveDepreciatedValue !== null
                  ? formatAmount(liveDepreciatedValue, currency)
                  : "Set purchase cost, date, and useful life to compute"
              }
            />
            <p className="text-xs text-black/40 dark:text-white/40">
              Computed automatically (straight-line) — not manually editable for depreciating assets.
            </p>
          </div>
        )}

        <div className="space-y-1">
          <label className="text-sm font-medium">Location</label>
          <input className={inputClass} value={location} onChange={(e) => setLocation(e.target.value)} />
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium">Facility</label>
          <select
            className={`${inputClass} [color-scheme:light] dark:[color-scheme:dark]`}
            value={facilityId}
            onChange={(e) => setFacilityId(e.target.value)}
          >
            <option value="" className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
              No facility
            </option>
            {facilities.map((f) => (
              <option
                key={f.id}
                value={f.id}
                className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100"
              >
                {f.name} ({FACILITY_TYPE_LABELS[f.facility_type]})
              </option>
            ))}
          </select>
          <p className="text-xs text-black/40 dark:text-white/40">
            Optional — alongside Location above, not a replacement for it.
          </p>
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium">Notes</label>
          <textarea className={`${inputClass} min-h-[60px]`} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        {!isEdit && (
          <>
            <TeamProjectPicker projects={projects} value={teamProject} onChange={setTeamProject} />
            <DepartmentPicker
              departments={departments}
              value={departmentId}
              onChange={setDepartmentId}
              derivedFrom={selectedProject?.department_name ?? null}
            />
          </>
        )}

        <FormError message={error} />

        <div className="flex items-center justify-between pt-2">
          {isEdit ? (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              disabled={deleting}
              className="text-sm text-red-600 dark:text-red-400 disabled:opacity-50"
            >
              <BusyLabel busy={deleting} label="Deleting...">Delete</BusyLabel>
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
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
        </div>
      </ModalShell>

      <AnimatePresence>
        {confirmingDelete && item && (
          <ConfirmModal
            title="Delete item"
            message={`Delete "${item.name}" from inventory?`}
            confirmLabel="Delete"
            loading={deleting}
            onConfirm={handleDelete}
            onCancel={() => setConfirmingDelete(false)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
