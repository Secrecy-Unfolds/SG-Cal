"use client";

import { useState } from "react";
import BusyLabel from "@/components/hud/BusyLabel";

export type KpiGoalFormValues = { title: string; description: string; target: string; weight: string };

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 px-3 py-2 text-sm";

export default function KpiGoalForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: KpiGoalFormValues;
  submitLabel: string;
  onSubmit: (values: KpiGoalFormValues) => Promise<string | null>;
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
        <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Title</span>
        <input className={inputClass} value={values.title} onChange={(e) => setValues({ ...values, title: e.target.value })} required />
      </label>
      <label className="block text-sm">
        <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Description</span>
        <textarea
          className={inputClass}
          rows={2}
          value={values.description}
          onChange={(e) => setValues({ ...values, description: e.target.value })}
        />
      </label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-sm">
          <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Target (optional)</span>
          <input className={inputClass} value={values.target} onChange={(e) => setValues({ ...values, target: e.target.value })} placeholder="e.g. close 12 deals" />
        </label>
        <label className="text-sm">
          <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Weight (optional)</span>
          <input
            className={inputClass}
            type="number"
            min="0"
            step="any"
            value={values.weight}
            onChange={(e) => setValues({ ...values, weight: e.target.value })}
            placeholder="equal weight if left blank"
          />
        </label>
      </div>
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
