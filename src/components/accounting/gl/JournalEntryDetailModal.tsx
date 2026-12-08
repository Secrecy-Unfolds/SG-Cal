"use client";

import { useEffect, useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import { entryNumber, formatBase, sourceRef, type GlEntryDetail } from "@/lib/gl/glDisplay";
import { formatMoney } from "@/lib/procurementDisplay";

const INPUT =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent dark:[color-scheme:dark]";

// One journal entry and its lines (0.5.43). The Super Admin can reverse it:
// a posted entry is never edited or deleted.
export default function JournalEntryDetailModal({
  entryId,
  baseCurrency,
  today,
  isSuperAdmin,
  onClose,
  onOpenEntry,
  onReversed,
}: {
  entryId: number;
  baseCurrency: string;
  today: string;
  isSuperAdmin: boolean;
  onClose: () => void;
  onOpenEntry: (id: number) => void;
  onReversed: () => void;
}) {
  const saveKey = useSaveKey();
  const [entry, setEntry] = useState<GlEntryDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reversing, setReversing] = useState(false);
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setEntry(null);
    setLoadError(null);
    setReversing(false);
    fetch(`/api/gl/entries/${entryId}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) setLoadError(data.error ?? "Couldn't load the entry");
        else setEntry(data.entry);
      })
      .catch(() => {
        if (!cancelled) setLoadError("Network error — check your connection and try again.");
      });
    return () => {
      cancelled = true;
    };
  }, [entryId]);

  async function handleReverse(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!reason.trim()) {
      setError("Say why the entry is being reversed.");
      return;
    }
    setSaving(true);
    try {
      const res = await saveKey.post(`/api/gl/entries/${entryId}/reverse`, { date, reason: reason.trim() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to reverse the entry");
        return;
      }
      onReversed();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  const foreign = entry !== null && entry.currency !== baseCurrency;
  // Manual entries only (0.5.47): an automatic one follows its record.
  const canReverse =
    isSuperAdmin &&
    entry !== null &&
    entry.source_type === "manual" &&
    entry.reverses_entry_id === null &&
    entry.reversed_by_entry_id === null;

  return (
    <ModalShell onClose={onClose} onSubmit={reversing ? handleReverse : undefined} width="max-w-3xl">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{entryNumber(entryId)}</h2>
        <button type="button" onClick={onClose} className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70">
          ✕
        </button>
      </div>

      {loadError && <FormError message={loadError} />}
      {!entry && !loadError && <p className="text-sm text-black/50 dark:text-white/50">Loading…</p>}

      {entry && (
        <>
          <div className="text-sm space-y-1">
            <div className="font-medium">{entry.description || "No description"}</div>
            <div className="text-xs text-black/50 dark:text-white/50">
              {entry.entry_date} · {sourceRef(entry.source_type, entry.source_id)} · posted by {entry.created_by_username || "the system"} at{" "}
              {entry.created_at}
            </div>
            {entry.reverses_entry_id !== null && (
              <button type="button" onClick={() => onOpenEntry(entry.reverses_entry_id!)} className="text-xs text-accent hover:underline">
                Reverses {entryNumber(entry.reverses_entry_id)}
              </button>
            )}
            {entry.reversed_by_entry_id !== null && (
              <button type="button" onClick={() => onOpenEntry(entry.reversed_by_entry_id!)} className="text-xs text-amber-700 dark:text-amber-300 hover:underline">
                Reversed by {entryNumber(entry.reversed_by_entry_id)}
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40 text-left">
                  <th className="py-1 pr-3 font-normal">Account</th>
                  <th className="py-1 pr-3 font-normal">Description</th>
                  <th className="py-1 pr-3 font-normal text-right">Debit</th>
                  <th className="py-1 font-normal text-right">Credit</th>
                </tr>
              </thead>
              <tbody>
                {entry.lines.map((l) => (
                  <tr key={l.id} className="border-t border-black/5 dark:border-white/10 align-top">
                    <td className="py-2 pr-3">
                      <span className="font-mono text-xs text-black/50 dark:text-white/50">{l.account_code}</span> {l.account_name}
                    </td>
                    <td className="py-2 pr-3 text-black/60 dark:text-white/60">{l.description}</td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap">
                      {Number(l.debit) > 0 ? formatMoney(l.debit, l.currency) : ""}
                      {foreign && Number(l.debit) > 0 && (
                        <div className="text-xs text-black/50 dark:text-white/50">{formatBase(l.debit_base, baseCurrency)}</div>
                      )}
                    </td>
                    <td className="py-2 text-right whitespace-nowrap">
                      {Number(l.credit) > 0 ? formatMoney(l.credit, l.currency) : ""}
                      {foreign && Number(l.credit) > 0 && (
                        <div className="text-xs text-black/50 dark:text-white/50">{formatBase(l.credit_base, baseCurrency)}</div>
                      )}
                    </td>
                  </tr>
                ))}
                <tr className="border-t border-black/10 dark:border-white/20 font-medium">
                  <td className="py-2 pr-3" colSpan={2}>
                    Total
                  </td>
                  <td className="py-2 pr-3 text-right whitespace-nowrap">{formatMoney(entry.total, entry.currency)}</td>
                  <td className="py-2 text-right whitespace-nowrap">{formatMoney(entry.total, entry.currency)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {foreign && (
            <p className="text-xs text-black/50 dark:text-white/50">
              At {entry.lines[0]?.rate_to_base} {baseCurrency} per {entry.currency}: {formatBase(entry.total_base, baseCurrency)}.
            </p>
          )}

          {isSuperAdmin && entry.source_type !== "manual" && entry.reverses_entry_id === null && entry.reversed_by_entry_id === null && (
            <p className="text-xs text-black/50 dark:text-white/50 pt-2">
              Posted automatically. To correct it, change or delete {sourceRef(entry.source_type, entry.source_id)} itself: the
              journal follows the record.
            </p>
          )}

          {canReverse && !reversing && (
            <div className="flex justify-end pt-2">
              <button type="button" onClick={() => setReversing(true)} className="text-sm text-red-600 dark:text-red-400 hover:underline">
                Reverse this entry…
              </button>
            </div>
          )}

          {reversing && (
            <div className="space-y-3 border-t border-black/5 dark:border-white/10 pt-3">
              <p className="text-xs text-black/60 dark:text-white/60">
                Posts the mirror entry (every debit becomes a credit), so the two cancel out. The original stays in the
                journal.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-[10rem_1fr] gap-3">
                <div className="space-y-1">
                  <label className="text-sm font-medium" htmlFor="rev-date">
                    Reversal date
                  </label>
                  <input id="rev-date" type="date" className={INPUT} value={date} onChange={(e) => setDate(e.target.value)} required />
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium" htmlFor="rev-reason">
                    Reason
                  </label>
                  <input
                    id="rev-reason"
                    className={INPUT}
                    value={reason}
                    maxLength={300}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g. Posted to the wrong account"
                    autoFocus
                  />
                </div>
              </div>
              <FormError message={error} />
              <div className="flex justify-end gap-2">
                <span className="btn-glow inline-block">
                  <button
                    type="button"
                    onClick={() => setReversing(false)}
                    className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5"
                  >
                    Back
                  </button>
                </span>
                <span className="btn-glow inline-block">
                  <button type="submit" disabled={saving} className="bg-red-600 text-white btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
                    <BusyLabel busy={saving} label="Reversing...">
                      Reverse entry
                    </BusyLabel>
                  </button>
                </span>
              </div>
            </div>
          )}
        </>
      )}
    </ModalShell>
  );
}
