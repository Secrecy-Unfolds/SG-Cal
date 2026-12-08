"use client";

import { useId, useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { RelationOrgRow, OwnerOption } from "@/lib/relations";
import {
  INVESTOR_TYPE_SUGGESTIONS,
  RELATION_KIND_LABELS,
  RELATION_PRIORITIES,
  RELATION_PRIORITY_LABELS,
  RELATION_STATUSES,
  RELATION_STATUS_HINTS,
  RELATION_STATUS_LABELS,
  type RelationKind,
  type RelationPriority,
  type RelationStatus,
} from "@/lib/relationsDisplay";
import { SUPPORTER_TYPES, SUPPORTER_TYPE_LABELS } from "@/lib/governmentSupportDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

// Adds an investor or government body to Investor & Government Relations, or
// edits one (0.5.100). Saved: the organization as the server returned it.
export default function RelationOrgFormModal({
  kind,
  org,
  owners,
  defaultOwnerId,
  onClose,
  onSaved,
}: {
  kind: RelationKind;
  org?: RelationOrgRow;
  owners: OwnerOption[];
  // A new one is owned by whoever adds it, unless they change it.
  defaultOwnerId?: number | null;
  onClose: () => void;
  onSaved: (org: RelationOrgRow) => void;
}) {
  const saveKey = useSaveKey();
  const listId = useId();
  const [name, setName] = useState(org?.name ?? "");
  const [type, setType] = useState(org?.type ?? (kind === "government" ? "ministry" : ""));
  const [status, setStatus] = useState<RelationStatus>(org?.status ?? "prospect");
  const [priority, setPriority] = useState<RelationPriority>(org?.priority ?? "medium");
  const [ownerId, setOwnerId] = useState(String(org ? (org.owner_id ?? "") : (defaultOwnerId ?? "")));
  const [website, setWebsite] = useState(org?.website ?? "");
  const [email, setEmail] = useState(org?.email ?? "");
  const [phone, setPhone] = useState(org?.phone ?? "");
  const [location, setLocation] = useState(org?.location ?? "");
  const [source, setSource] = useState(org?.source ?? "");
  const [ndaSignedOn, setNdaSignedOn] = useState(org?.nda_signed_on ?? "");
  const [notes, setNotes] = useState(org?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const thing = RELATION_KIND_LABELS[kind].toLowerCase();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Name is required");
      return;
    }
    setSaving(true);
    try {
      const body = {
        kind,
        name: name.trim(),
        type: type.trim(),
        status,
        priority,
        ownerId: ownerId ? Number(ownerId) : null,
        website: website.trim(),
        email: email.trim(),
        phone: phone.trim(),
        location: location.trim(),
        source: source.trim(),
        ndaSignedOn: ndaSignedOn || null,
        notes: notes.trim(),
      };
      const res = await saveKey.send(org ? `/api/relations/orgs/${org.id}` : "/api/relations/orgs", org ? "PATCH" : "POST", body);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? `Failed to save the ${thing}`);
        return;
      }
      onSaved(data.org as RelationOrgRow);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-2xl">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">
          {org ? `Edit ${thing}` : `New ${thing}`}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1 sm:col-span-2">
          <label className="text-sm font-medium">Name</label>
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} autoFocus required maxLength={200} />
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium">Type</label>
          {kind === "government" ? (
            <select className={inputClass} value={type} onChange={(e) => setType(e.target.value)}>
              {SUPPORTER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {SUPPORTER_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          ) : (
            <>
              <input
                className={inputClass}
                value={type}
                onChange={(e) => setType(e.target.value)}
                list={listId}
                placeholder="e.g. Venture capital"
                maxLength={100}
              />
              <datalist id={listId}>
                {INVESTOR_TYPE_SUGGESTIONS.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </>
          )}
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium">Relationship owner</label>
          <select className={inputClass} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            <option value="">No owner yet</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium">Status</label>
          <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as RelationStatus)}>
            {RELATION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {RELATION_STATUS_LABELS[s]}: {RELATION_STATUS_HINTS[s].toLowerCase()}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium">Priority</label>
          <select className={inputClass} value={priority} onChange={(e) => setPriority(e.target.value as RelationPriority)}>
            {RELATION_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {RELATION_PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium">Website</label>
          <input className={inputClass} value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="example.com" maxLength={300} />
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium">General email</label>
          <input type="email" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} />
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium">General phone</label>
          <input className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={60} />
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium">Location</label>
          <input
            className={inputClass}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="City, country"
            maxLength={200}
          />
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium">How we met</label>
          <input
            className={inputClass}
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="e.g. an exhibition, a referral by …"
            maxLength={300}
          />
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium">NDA signed on</label>
          <input type="date" className={inputClass} value={ndaSignedOn} onChange={(e) => setNdaSignedOn(e.target.value)} />
        </div>

        <div className="space-y-1 sm:col-span-2">
          <label className="text-sm font-medium">Notes</label>
          <textarea className={`${inputClass} min-h-[90px]`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} />
        </div>
      </div>

      {!org && (
        <p className="text-xs text-black/50 dark:text-white/50">
          Accounting won&apos;t see this {thing} until you send it there, from its page.
        </p>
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
              Save
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
