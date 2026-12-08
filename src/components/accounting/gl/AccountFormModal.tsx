"use client";

import { useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import { GL_ACCOUNT_TYPE_LABELS, type GlAccountRow } from "@/lib/gl/glDisplay";

const INPUT =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent dark:[color-scheme:dark]";

// Add an account, or edit one (0.5.43). Super Admin only. A new account goes
// under a group and takes its type. An existing account's code, type and
// group stay fixed, since postings rely on them; its name, description and
// whether it's active can change.
export default function AccountFormModal({
  account,
  groups,
  onClose,
  onSaved,
}: {
  account: GlAccountRow | null;
  groups: GlAccountRow[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const saveKey = useSaveKey();
  const isNew = account === null;
  const [parentId, setParentId] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState(account?.name ?? "");
  const [description, setDescription] = useState(account?.description ?? "");
  const [isActive, setIsActive] = useState(account?.is_active ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = isNew
        ? await saveKey.post("/api/gl/accounts", { parentId: Number(parentId), code: code.trim(), name: name.trim(), description })
        : await fetch(`/api/gl/accounts/${account.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: name.trim(), description, isActive }),
          });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save the account");
        return;
      }
      onSaved(isNew ? "Account added" : "Account saved");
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
          {isNew ? "Add account" : `${account.code} ${account.is_group ? "group" : "account"}`}
        </h2>
        <button type="button" onClick={onClose} className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70">
          ✕
        </button>
      </div>

      {isNew ? (
        <>
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="acct-group">
              Group
            </label>
            <select id="acct-group" className={INPUT} value={parentId} onChange={(e) => setParentId(e.target.value)} required>
              <option value="">Choose the group it goes under…</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.code} {g.name} ({GL_ACCOUNT_TYPE_LABELS[g.account_type]})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="acct-code">
              Code
            </label>
            <input
              id="acct-code"
              className={`${INPUT} font-mono`}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="Four digits, e.g. 6510"
              inputMode="numeric"
              required
            />
          </div>
        </>
      ) : (
        <p className="text-xs text-black/50 dark:text-white/50">
          The code, type and group stay as they are: postings rely on them.
        </p>
      )}

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="acct-name">
          Name
        </label>
        <input id="acct-name" className={INPUT} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required autoFocus={!isNew} />
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="acct-description">
          Description <span className="font-normal text-black/40 dark:text-white/40">(optional)</span>
        </label>
        <textarea
          id="acct-description"
          className={INPUT}
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={500}
        />
      </div>

      {!isNew && !account.is_group && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} disabled={!!account.system_key} />
          Active
          {account.system_key && (
            <span className="text-xs text-black/50 dark:text-white/50">(automatic postings use it, so it stays active)</span>
          )}
        </label>
      )}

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
              {isNew ? "Add account" : "Save"}
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
