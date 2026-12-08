"use client";

import { useEffect, useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import CurrencySelect from "@/components/CurrencySelect";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { RequestRow } from "@/lib/governmentRequests";
import type { OwnerOption, RelationOrgRow } from "@/lib/relations";
import { REQUEST_KINDS, REQUEST_KIND_LABELS, type RequestKind } from "@/lib/relationsDisplay";
import { moneyStep } from "@/lib/moneyPrecision";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

// A request to a government body (0.5.103): new (for a given body, or one
// picked here) or edited. Saved: the request.
export default function RequestFormModal({
  request,
  org,
  owners,
  onClose,
  onSaved,
}: {
  request?: RequestRow;
  // The body it's for, when opened from the body's page.
  org?: { id: number; name: string };
  owners: OwnerOption[];
  onClose: () => void;
  onSaved: (request: RequestRow) => void;
}) {
  const saveKey = useSaveKey();
  const fixedOrg = request ? { id: request.org_id, name: request.org_name } : org;
  const [bodyQuery, setBodyQuery] = useState("");
  const [bodies, setBodies] = useState<RelationOrgRow[]>([]);
  const [picked, setPicked] = useState<{ id: number; name: string } | null>(fixedOrg ?? null);
  const [kind, setKind] = useState<RequestKind>(request?.kind ?? "grant");
  const [title, setTitle] = useState(request?.title ?? "");
  const [reference, setReference] = useState(request?.reference ?? "");
  const [currency, setCurrency] = useState(request?.currency ?? "OMR");
  const [amount, setAmount] = useState(request?.amount_requested ? String(Number(request.amount_requested)) : "");
  const [ownerId, setOwnerId] = useState(request ? String(request.owner_id ?? "") : "");
  const [notes, setNotes] = useState(request?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasFixedOrg = Boolean(fixedOrg);
  useEffect(() => {
    if (hasFixedOrg) return;
    const t = setTimeout(async () => {
      const params = new URLSearchParams({ kind: "government", pageSize: "30" });
      if (bodyQuery.trim()) params.set("search", bodyQuery.trim());
      try {
        const res = await fetch(`/api/relations/orgs?${params}`);
        const data = await res.json();
        if (res.ok) setBodies(data.orgs as RelationOrgRow[]);
      } catch {
        setError("Network error — check your connection and try again.");
      }
    }, 250);
    return () => clearTimeout(t);
  }, [bodyQuery, hasFixedOrg]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!picked) {
      setError("Pick the government body");
      return;
    }
    setSaving(true);
    try {
      const body = {
        orgId: picked.id,
        kind,
        title: title.trim(),
        reference: reference.trim(),
        currency,
        amountRequested: amount === "" ? null : Number(amount),
        ownerId: ownerId ? Number(ownerId) : null,
        notes: notes.trim(),
      };
      const res = await saveKey.send(request ? `/api/relations/requests/${request.id}` : "/api/relations/requests", request ? "PATCH" : "POST", body);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save the request");
        return;
      }
      onSaved(data.request as RequestRow);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-xl">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{request ? "Edit request" : "New government request"}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>

      {fixedOrg ? (
        <p className="text-xs text-black/50 dark:text-white/50 -mt-2">To {fixedOrg.name}</p>
      ) : (
        <div className="space-y-1">
          <label className="text-sm font-medium">Government body</label>
          <input
            className={inputClass}
            value={bodyQuery}
            onChange={(e) => {
              setBodyQuery(e.target.value);
              setPicked(null);
            }}
            placeholder="Search the Government bodies list…"
            autoFocus
          />
          <div className="max-h-36 overflow-y-auto rounded-lg border border-black/10 dark:border-white/10 divide-y divide-black/5 dark:divide-white/10">
            {bodies.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => setPicked({ id: o.id, name: o.name })}
                className={`w-full text-left px-3 py-2 text-sm ${picked?.id === o.id ? "bg-accent/10 text-accent dark:text-blue-300" : "hover:bg-black/[0.03] dark:hover:bg-white/5"}`}
              >
                {o.name}
              </button>
            ))}
            {bodies.length === 0 && <p className="px-3 py-2 text-xs text-black/40 dark:text-white/40">No body matches. Add new ones under Government bodies first.</p>}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Kind</label>
          <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as RequestKind)}>
            {REQUEST_KINDS.map((k) => (
              <option key={k} value={k}>
                {REQUEST_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Their reference</label>
          <input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Application no., optional" maxLength={100} />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <label className="text-sm font-medium">What&apos;s requested</label>
          <input
            className={inputClass}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. R&D grant for the AMP sensor package"
            required
            maxLength={200}
            autoFocus={Boolean(fixedOrg)}
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Amount requested</label>
          <input type="number" min="0" step={moneyStep(currency)} className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Optional" />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Currency</label>
          <CurrencySelect value={currency} onChange={setCurrency} className={inputClass} />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <label className="text-sm font-medium">Owner</label>
          <select className={inputClass} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            <option value="">{request ? "No owner" : "The relationship owner"}</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1 sm:col-span-2">
          <label className="text-sm font-medium">Notes</label>
          <textarea className={`${inputClass} min-h-[70px]`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} />
        </div>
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
