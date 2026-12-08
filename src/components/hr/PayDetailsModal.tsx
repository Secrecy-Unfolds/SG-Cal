"use client";

import { useEffect, useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { HudLoader } from "@/components/hud/Spinner";
import { FormError } from "@/components/FormError";

// HR → Users → Pay details (0.5.92, payroll phase e): a person's bank account
// for salaries and their fixed monthly allowances (added every month). Seen
// only by HR, the accountant and the releaser; changed by HR.

const inputClass = "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm";

export default function PayDetailsModal({ user, onClose, onSaved }: { user: { id: number; username: string }; onClose: () => void; onSaved: () => void }) {
  const [loaded, setLoaded] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [bankName, setBankName] = useState("");
  const [iban, setIban] = useState("");
  const [allowances, setAllowances] = useState<{ label: string; amount: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/hr/employees/${user.id}/pay`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) setError(data.error ?? "Couldn't load the pay details");
        else {
          setBankName(data.pay.bank_name);
          setIban(data.pay.iban);
          setAllowances(data.pay.allowances.map((a: { label: string; amount: string }) => ({ label: a.label, amount: a.amount })));
          setCanEdit(data.canEdit);
          setLoaded(true);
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
      const res = await fetch(`/api/hr/employees/${user.id}/pay`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bankName, iban, allowances: allowances.map((a) => ({ label: a.label, amount: Number(a.amount) })) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Couldn't save the pay details");
      else onSaved();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={save}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Pay details · {user.username}</h2>
        <button type="button" onClick={onClose} className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70">
          ✕
        </button>
      </div>
      {!loaded ? (
        !error && <HudLoader label="Loading" />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-sm font-medium">Bank</label>
              <input className={inputClass} value={bankName} disabled={!canEdit} onChange={(e) => setBankName(e.target.value)} placeholder="e.g. Bank Muscat" />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">IBAN</label>
              <input className={inputClass} value={iban} disabled={!canEdit} onChange={(e) => setIban(e.target.value)} placeholder="OM.." />
            </div>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium">Fixed monthly allowances</label>
            {allowances.length === 0 && <p className="text-xs text-black/50 dark:text-white/50">None.</p>}
            {allowances.map((a, i) => (
              <div key={i} className="flex gap-2">
                <input
                  className={inputClass}
                  value={a.label}
                  disabled={!canEdit}
                  placeholder="e.g. Housing"
                  onChange={(e) => setAllowances((list) => list.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                />
                <input
                  className={`${inputClass} w-32`}
                  inputMode="decimal"
                  value={a.amount}
                  disabled={!canEdit}
                  placeholder="Amount"
                  onChange={(e) => setAllowances((list) => list.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                />
                {canEdit && (
                  <button type="button" onClick={() => setAllowances((list) => list.filter((_, j) => j !== i))} className="text-xs text-red-600 dark:text-red-400 hover:underline">
                    Remove
                  </button>
                )}
              </div>
            ))}
            {canEdit && (
              <button type="button" onClick={() => setAllowances((list) => [...list, { label: "", amount: "" }])} className="text-xs text-accent hover:underline">
                + Add an allowance
              </button>
            )}
          </div>
          <p className="text-xs text-black/50 dark:text-white/50">
            Allowances are paid every month with the basic salary, in the salary&apos;s currency, and count for social insurance. Only HR, the
            accountant and the releaser see these details.
          </p>
        </>
      )}
      <FormError message={error} />
      <div className="flex justify-end gap-2 pt-2">
        <span className="btn-glow inline-block">
          <button type="button" onClick={onClose} className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5">
            {canEdit ? "Cancel" : "Close"}
          </button>
        </span>
        {canEdit && (
          <span className="btn-glow inline-block">
            <button type="submit" disabled={busy || !loaded} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
              <BusyLabel busy={busy} label="Saving…">
                Save
              </BusyLabel>
            </button>
          </span>
        )}
      </div>
    </ModalShell>
  );
}
