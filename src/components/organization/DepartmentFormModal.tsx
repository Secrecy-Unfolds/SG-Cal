"use client";

import { useState } from "react";
import type { DepartmentRow } from "@/lib/orgDisplay";
import { type GrantLevel, MODULE_KEYS, MODULE_LABELS, MODULE_LEVEL_LABELS, type ModuleKey } from "@/lib/orgModulesDisplay";
import { FormError } from "@/components/FormError";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { useSaveKey } from "@/components/useSaveKey";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";
const selectClass = `${inputClass} [color-scheme:light] dark:[color-scheme:dark]`;
const optionClass = "bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100";

export default function DepartmentFormModal({
  department,
  users,
  onClose,
  onSaved,
  isSuperAdmin = false,
}: {
  department?: DepartmentRow;
  // 0.5.87 (F1): only the Super Admin sets a module's level above view.
  isSuperAdmin?: boolean;
  users: { id: number; username: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const isEdit = !!department;
  const [name, setName] = useState(department?.name ?? "");
  const [description, setDescription] = useState(department?.description ?? "");
  const [managerId, setManagerId] = useState<number | null>(department?.manager_id ?? null);
  const [directorId, setDirectorId] = useState<number | null>(department?.director_id ?? null);
  const [moduleKeys, setModuleKeys] = useState<ModuleKey[]>(department?.module_keys ?? []);
  const [moduleLevels, setModuleLevels] = useState<Partial<Record<ModuleKey, GrantLevel>>>(department?.module_levels ?? {});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("A department name is required");
      return;
    }
    if (managerId !== null && managerId === directorId) {
      setError("The Manager and the Director must be different people");
      return;
    }
    setSaving(true);
    try {
      const res = await saveKey.send(isEdit ? `/api/org/departments/${department!.id}` : "/api/org/departments", isEdit ? "PUT" : "POST", { name: name.trim(), description, managerId, directorId, moduleKeys, moduleLevels });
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
    <ModalShell onClose={onClose} onSubmit={handleSubmit}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">
          {isEdit ? "Edit department" : "New department"}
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
        <label className="text-sm font-medium">Description</label>
        <textarea
          className={`${inputClass} min-h-[70px]`}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Manager</label>
        <select
          className={selectClass}
          value={managerId ?? ""}
          onChange={(e) => setManagerId(e.target.value ? Number(e.target.value) : null)}
        >
          <option className={optionClass} value="">
            No manager yet
          </option>
          {users.map((u) => (
            <option key={u.id} className={optionClass} value={u.id}>
              {u.username}
            </option>
          ))}
        </select>
        <p className="text-xs text-black/40 dark:text-white/40">
          Sets their job title to Manager and places them in this department. One person manages at most one
          department.
        </p>
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Director</label>
        <select
          className={selectClass}
          value={directorId ?? ""}
          onChange={(e) => setDirectorId(e.target.value ? Number(e.target.value) : null)}
        >
          <option className={optionClass} value="">
            No director yet
          </option>
          {users.map((u) => (
            <option key={u.id} className={optionClass} value={u.id}>
              {u.username}
            </option>
          ))}
        </select>
        <p className="text-xs text-black/40 dark:text-white/40">
          Sets their job title to Director. A Director can oversee several departments; the Manager reports to them.
        </p>
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Modules for this department&rsquo;s plain users</label>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {MODULE_KEYS.map((key) => (
            <div key={key} className="flex items-center gap-1.5 text-sm">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={moduleKeys.includes(key)}
                  onChange={(e) =>
                    setModuleKeys((prev) => (e.target.checked ? [...prev, key] : prev.filter((k) => k !== key)))
                  }
                />
                {MODULE_LABELS[key]}
              </label>
              {moduleKeys.includes(key) &&
                (isSuperAdmin ? (
                  <select
                    className="rounded border border-black/10 dark:border-white/10 bg-transparent px-1 py-0.5 text-xs"
                    value={moduleLevels[key] ?? "view"}
                    onChange={(e) => setModuleLevels((prev) => ({ ...prev, [key]: e.target.value as GrantLevel }))}
                  >
                    {(["view", "edit", "approve"] as const).map((l) => (
                      <option key={l} value={l} className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
                        {MODULE_LEVEL_LABELS[l]}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-xs text-black/40 dark:text-white/40">({MODULE_LEVEL_LABELS[moduleLevels[key] ?? "view"].toLowerCase()})</span>
                ))}
            </div>
          ))}
        </div>
        <p className="text-xs text-black/40 dark:text-white/40">
          A plain (non-Admin-level) person in this department gets the level shown for each ticked module. View is
          view-only; Edit and Approve take effect module by module as their screens adopt them (expense claims and
          vendor bills first), and only a Super Admin sets them. Leave all unchecked and they only keep Calendar,
          Profile, Dashboard and any plans shared with them.
        </p>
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
