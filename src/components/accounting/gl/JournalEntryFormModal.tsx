"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import { AccountOptions } from "@/components/accounting/gl/AccountOptions";
import { validateEntryLines, type GlAccountRow } from "@/lib/gl/glDisplay";
import { currencyDecimals, moneyStep, thousandths } from "@/lib/moneyPrecision";

const INPUT =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent dark:[color-scheme:dark]";

type DraftLine = { key: number; accountId: string; description: string; debit: string; credit: string };

let nextKey = 1;
const blankLine = (): DraftLine => ({ key: nextKey++, accountId: "", description: "", debit: "", credit: "" });

// A typed amount in whole thousandths (0.5.57: the baisa; it was cents).
function toThousandths(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? thousandths(n) : 0;
}

// A manual journal entry (0.5.43). Super Admin only (the route checks it).
// Every line is in the entry's one currency; the server converts to the
// base currency at that month's rate and the database checks the balance.
export default function JournalEntryFormModal({
  accounts,
  baseCurrency,
  currencies,
  today,
  onClose,
  onSaved,
}: {
  accounts: GlAccountRow[];
  baseCurrency: string;
  currencies: string[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const [date, setDate] = useState(today);
  const [description, setDescription] = useState("");
  const [currency, setCurrency] = useState(baseCurrency);
  const [lines, setLines] = useState<DraftLine[]>(() => [blankLine(), blankLine()]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const debits = lines.reduce((s, l) => s + toThousandths(l.debit), 0);
  const credits = lines.reduce((s, l) => s + toThousandths(l.credit), 0);
  const difference = debits - credits;
  const decimals = currencyDecimals(currency);
  const show = (th: number) => (th / 1000).toFixed(decimals);

  function update(key: number, patch: Partial<DraftLine>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const payloadLines = lines
      .filter((l) => l.accountId || l.debit || l.credit || l.description.trim())
      .map((l) => ({
        accountId: Number(l.accountId),
        description: l.description.trim(),
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0,
      }));
    const problem = validateEntryLines(payloadLines, currency);
    if (problem) {
      setError(problem);
      return;
    }
    if (!description.trim()) {
      setError("Say what the entry is for.");
      return;
    }
    setSaving(true);
    try {
      const res = await saveKey.post("/api/gl/entries", { date, description: description.trim(), currency, lines: payloadLines });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to post the entry");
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
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-4xl">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Manual journal entry</h2>
        <button type="button" onClick={onClose} className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70">
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50">
        Debits must equal credits. Once posted, an entry can&rsquo;t be edited or deleted, only reversed.
        {currency !== baseCurrency && ` It's converted to ${baseCurrency} at the rate for its month.`}
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-[10rem_1fr_7rem] gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="je-date">
            Date
          </label>
          <input id="je-date" type="date" className={INPUT} value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="je-description">
            Description
          </label>
          <input
            id="je-description"
            className={INPUT}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Opening bank balance, correction of …"
            maxLength={500}
            autoFocus
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="je-currency">
            Currency
          </label>
          <select id="je-currency" className={INPUT} value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-2">
        <div className="hidden sm:grid grid-cols-[minmax(0,2fr)_minmax(0,2fr)_7rem_7rem_2rem] gap-2 text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40 px-1">
          <span>Account</span>
          <span>Line description</span>
          <span className="text-right">Debit</span>
          <span className="text-right">Credit</span>
          <span />
        </div>
        {lines.map((l, i) => (
          <div key={l.key} className="grid grid-cols-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_7rem_7rem_2rem] gap-2 items-center">
            <select
              aria-label={`Line ${i + 1} account`}
              className={INPUT}
              value={l.accountId}
              onChange={(e) => update(l.key, { accountId: e.target.value })}
            >
              <option value="">Choose an account…</option>
              <AccountOptions accounts={accounts} />
            </select>
            <input
              aria-label={`Line ${i + 1} description`}
              className={INPUT}
              value={l.description}
              maxLength={300}
              onChange={(e) => update(l.key, { description: e.target.value })}
            />
            <input
              aria-label={`Line ${i + 1} debit`}
              className={`${INPUT} text-right`}
              type="number"
              min="0"
              step={moneyStep(currency)}
              inputMode="decimal"
              value={l.debit}
              onChange={(e) => update(l.key, { debit: e.target.value, credit: e.target.value ? "" : l.credit })}
            />
            <input
              aria-label={`Line ${i + 1} credit`}
              className={`${INPUT} text-right`}
              type="number"
              min="0"
              step={moneyStep(currency)}
              inputMode="decimal"
              value={l.credit}
              onChange={(e) => update(l.key, { credit: e.target.value, debit: e.target.value ? "" : l.debit })}
            />
            <button
              type="button"
              aria-label={`Remove line ${i + 1}`}
              disabled={lines.length <= 2}
              onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
              className="justify-self-end text-black/40 dark:text-white/40 hover:text-red-600 disabled:opacity-30"
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setLines((prev) => [...prev, blankLine()])}
          className="flex items-center gap-1 text-xs text-accent hover:underline"
        >
          <Plus size={14} /> Add line
        </button>
      </div>

      <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 text-sm border-t border-black/5 dark:border-white/10 pt-3">
        <span>
          Debits <strong>{show(debits)}</strong>
        </span>
        <span>
          Credits <strong>{show(credits)}</strong>
        </span>
        <span className={difference === 0 ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}>
          {difference === 0 ? "Balanced" : `Off by ${show(Math.abs(difference))} ${currency}`}
        </span>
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
            <BusyLabel busy={saving} label="Posting...">
              Post entry
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
