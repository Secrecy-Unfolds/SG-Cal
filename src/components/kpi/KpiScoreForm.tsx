"use client";

import { useState } from "react";
import BusyLabel from "@/components/hud/BusyLabel";

export type KpiScoreFormValues = { score: string; comment: string };

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 px-3 py-2 text-sm";

// 1-5, matching the CHECK constraint on kpis.score (db/schema.sql).
const SCORES = [1, 2, 3, 4, 5];

export default function KpiScoreForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: KpiScoreFormValues;
  submitLabel: string;
  onSubmit: (values: KpiScoreFormValues) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    const err = await onSubmit(values);
    setSaving(false);
    if (err) setError(err);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <label className="block text-sm">
        <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Score (1-5)</span>
        <select className={inputClass} value={values.score} onChange={(e) => setValues({ ...values, score: e.target.value })} required>
          <option value="">Select…</option>
          {SCORES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Comment</span>
        <textarea className={inputClass} rows={2} value={values.comment} onChange={(e) => setValues({ ...values, comment: e.target.value })} />
      </label>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="px-4 py-2 text-sm rounded-lg border border-black/10 dark:border-white/10">
          Cancel
        </button>
        <button type="submit" disabled={saving} className="px-4 py-2 text-sm rounded-lg bg-accent text-ink font-semibold disabled:opacity-50">
          <BusyLabel busy={saving} label="Saving…">{submitLabel}</BusyLabel>
        </button>
      </div>
    </form>
  );
}
