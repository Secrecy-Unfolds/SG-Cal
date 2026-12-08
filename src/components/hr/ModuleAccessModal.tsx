"use client";

import { useEffect, useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { HudLoader } from "@/components/hud/Spinner";
import { FormError } from "@/components/FormError";
import {
  MODULE_LABELS,
  MODULE_LEVEL_LABELS,
  effectiveLevel,
  type GrantLevel,
  type ModuleKey,
  type ModuleLevel,
} from "@/lib/orgModulesDisplay";

// HR → Users → Module access (0.5.87, F1 phase a): what a person's
// Departments give them per module, and the Super Admin's grant on top (the
// user, 2026-12-06). "Approve" on Accounting makes them the accountant.

type Access = { key: ModuleKey; department: ModuleLevel; grant: GrantLevel | null };
const optionClass = "bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100";

export default function ModuleAccessModal({ user, onClose, onSaved }: { user: { id: number; username: string }; onClose: () => void; onSaved: () => void }) {
  const [modules, setModules] = useState<Access[] | null>(null);
  const [grants, setGrants] = useState<Partial<Record<ModuleKey, GrantLevel | null>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/users/${user.id}/module-access`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) setError(data.error ?? "Couldn't load module access");
        else {
          setModules(data.modules);
          setGrants(Object.fromEntries((data.modules as Access[]).map((m) => [m.key, m.grant])));
        }
      })
      .catch(() => live && setError("Network error — check your connection and try again."));
    return () => {
      live = false;
    };
  }, [user.id]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/users/${user.id}/module-access`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grants }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't save module access");
        return;
      }
      onSaved();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={save}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Module access · {user.username}</h2>
        <button type="button" onClick={onClose} className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70">
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50">
        Their Departments set a level for each module; a grant here adds to it (the higher one counts). Approve on Accounting makes them the
        accountant. Edit and Approve take effect as each module&apos;s screens adopt them, expense claims and vendor bills first.
      </p>
      {!modules ? (
        !error && <HudLoader label="Loading" />
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40">
              <th className="text-left py-1">Module</th>
              <th className="text-left py-1">From Departments</th>
              <th className="text-left py-1">Grant</th>
              <th className="text-left py-1">Has</th>
            </tr>
          </thead>
          <tbody>
            {modules.map((m) => {
              const grant = grants[m.key] ?? null;
              const has = effectiveLevel({ adminLevel: false, departmentLevels: [m.department], grant });
              return (
                <tr key={m.key} className="border-t border-black/5 dark:border-white/10">
                  <td className="py-1.5">{MODULE_LABELS[m.key]}</td>
                  <td className="py-1.5 text-black/60 dark:text-white/60">{MODULE_LEVEL_LABELS[m.department]}</td>
                  <td className="py-1.5">
                    <select
                      className="rounded border border-black/10 dark:border-white/10 bg-transparent px-1 py-0.5 text-xs"
                      value={grant ?? "none"}
                      onChange={(e) => setGrants((g) => ({ ...g, [m.key]: e.target.value === "none" ? null : (e.target.value as GrantLevel) }))}
                    >
                      <option value="none" className={optionClass}>
                        No grant
                      </option>
                      {(["view", "edit", "approve"] as const).map((l) => (
                        <option key={l} value={l} className={optionClass}>
                          {MODULE_LEVEL_LABELS[l]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-1.5 font-medium">{MODULE_LEVEL_LABELS[has]}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <FormError message={error} />
      <div className="flex justify-end gap-2 pt-2">
        <span className="btn-glow inline-block">
          <button type="button" onClick={onClose} className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5">
            Cancel
          </button>
        </span>
        <span className="btn-glow inline-block">
          <button type="submit" disabled={busy || !modules} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
            <BusyLabel busy={busy} label="Saving…">
              Save
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
