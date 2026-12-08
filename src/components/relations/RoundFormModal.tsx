"use client";

import { useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import CurrencySelect from "@/components/CurrencySelect";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { RoundRow } from "@/lib/fundingRounds";
import { ROUND_STATUSES, ROUND_STATUS_LABELS, ROUND_TYPES, ROUND_TYPE_LABELS, groupedAmount, type RoundStatus, type RoundType } from "@/lib/relationsDisplay";
import { moneyStep } from "@/lib/moneyPrecision";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

// A funding round (0.5.102): new or edited. Saved: the round.
export default function RoundFormModal({
  round,
  onClose,
  onSaved,
}: {
  round?: RoundRow;
  onClose: () => void;
  onSaved: (round: RoundRow) => void;
}) {
  const saveKey = useSaveKey();
  const [name, setName] = useState(round?.name ?? "");
  const [roundType, setRoundType] = useState<RoundType>(round?.round_type ?? "equity");
  const [target, setTarget] = useState(round?.target_amount ? String(Number(round.target_amount)) : "");
  const [currency, setCurrency] = useState(round?.currency ?? "OMR");
  const [preMoney, setPreMoney] = useState(round?.pre_money_valuation ? String(Number(round.pre_money_valuation)) : "");
  const [pct, setPct] = useState(round?.equity_offered_pct ? String(Number(round.equity_offered_pct)) : "");
  const [opensOn, setOpensOn] = useState(round?.opens_on ?? "");
  const [closesOn, setClosesOn] = useState(round?.closes_on ?? "");
  const [status, setStatus] = useState<RoundStatus>(round?.status ?? "planned");
  const [notes, setNotes] = useState(round?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const t = Number(target);
  const p = Number(preMoney);
  const implied = roundType === "equity" && t > 0 && p > 0 ? (t / (p + t)) * 100 : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = {
        name: name.trim(),
        roundType,
        targetAmount: target === "" ? null : Number(target),
        currency,
        preMoneyValuation: preMoney === "" ? null : Number(preMoney),
        equityOfferedPct: pct === "" ? null : Number(pct),
        opensOn: opensOn || null,
        closesOn: closesOn || null,
        status,
        notes: notes.trim(),
      };
      const res = await saveKey.send(round ? `/api/relations/rounds/${round.id}` : "/api/relations/rounds", round ? "PATCH" : "POST", body);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save the round");
        return;
      }
      onSaved(data.round as RoundRow);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-xl">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{round ? "Edit round" : "New funding round"}</h2>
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
        <div className="space-y-1">
          <label className="text-sm font-medium">Name</label>
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Seed" autoFocus required maxLength={120} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Type</label>
          <select className={inputClass} value={roundType} onChange={(e) => setRoundType(e.target.value as RoundType)}>
            {ROUND_TYPES.map((r) => (
              <option key={r} value={r}>
                {ROUND_TYPE_LABELS[r]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Target</label>
          <input
            type="number"
            min="0"
            step={moneyStep(currency)}
            className={inputClass}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            required
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Currency</label>
          <CurrencySelect value={currency} onChange={setCurrency} className={inputClass} />
        </div>
        {roundType === "equity" && (
          <>
            <div className="space-y-1">
              <label className="text-sm font-medium">Pre-money valuation</label>
              <input
                type="number"
                min="0"
                step={moneyStep(currency)}
                className={inputClass}
                value={preMoney}
                onChange={(e) => setPreMoney(e.target.value)}
                placeholder="Optional"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">% of the company offered</label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.001"
                className={inputClass}
                value={pct}
                onChange={(e) => setPct(e.target.value)}
                placeholder="Optional"
              />
            </div>
            {implied !== null && (
              <p className="sm:col-span-2 text-xs text-black/50 dark:text-white/50 -mt-1">
                At this valuation the target buys {implied.toFixed(2)}% (post-money {groupedAmount(p + t, currency)} {currency}).
              </p>
            )}
          </>
        )}
        <div className="space-y-1">
          <label className="text-sm font-medium">Opens on</label>
          <input type="date" className={inputClass} value={opensOn} onChange={(e) => setOpensOn(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Target close</label>
          <input type="date" className={inputClass} value={closesOn} onChange={(e) => setClosesOn(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Status</label>
          <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as RoundStatus)}>
            {ROUND_STATUSES.map((s) => (
              <option key={s} value={s}>
                {ROUND_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1 sm:col-span-2">
          <label className="text-sm font-medium">Notes</label>
          <textarea
            className={`${inputClass} min-h-[70px]`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. use of funds, lead investor terms"
            maxLength={5000}
          />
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
