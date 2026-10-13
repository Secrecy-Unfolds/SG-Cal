"use client";

import { useState } from "react";
import { countLeaveDays, countLeaveDaysInYear, formatDays, type LeaveBalance } from "@/lib/hrDisplay";
import { FormError } from "@/components/FormError";
import { useCloseOnEscape } from "@/components/useCloseOnEscape";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

export default function LeaveRequestModal({
  balance,
  holidays,
  onClose,
  onSaved,
}: {
  balance: LeaveBalance | null;
  holidays: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  useCloseOnEscape(onClose);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Live preview: working days = Sun-Thu minus public holidays. Warn-only
  // when it's more than what's left — the request can still be submitted.
  const validRange = !!startDate && !!endDate && endDate >= startDate;
  const days = validRange ? countLeaveDays(startDate, endDate, holidays) : null;
  const year = startDate ? Number(startDate.slice(0, 4)) : null;
  const daysInYear = validRange && year ? countLeaveDaysInYear(startDate, endDate, holidays, year) : 0;
  const remaining = balance && year === balance.year ? balance.remaining : null;
  const exceeds = remaining !== null && daysInYear > remaining;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!startDate || !endDate) {
      setError("Start and end date are required");
      return;
    }
    if (endDate < startDate) {
      setError("End date must be on or after the start date");
      return;
    }
    if (days === 0) {
      setError("That range has no working days — weekends (Fri/Sat) and public holidays don't count as leave");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/hr/leave-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startDate, endDate, reason: reason.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to submit request");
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
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center px-4 z-50">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-white dark:bg-neutral-900 rounded-2xl shadow-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Request leave</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
          >
            ✕
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-sm font-medium">Start date</label>
            <input
              type="date"
              className={`${inputClass} dark:[color-scheme:dark]`}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium">End date</label>
            <input
              type="date"
              className={`${inputClass} dark:[color-scheme:dark]`}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              min={startDate}
              required
            />
          </div>
        </div>

        {days !== null && (
          <div
            className={`rounded-lg px-3 py-2 text-xs ${
              days === 0 || exceeds
                ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                : "bg-black/[0.03] dark:bg-white/5 text-black/60 dark:text-white/60"
            }`}
          >
            <strong>{formatDays(days)}</strong> of leave (Sun&ndash;Thu, excluding public holidays).
            {remaining !== null &&
              (exceeds
                ? ` This is more than your remaining balance of ${formatDays(remaining)} — you can still submit it, and your approver will see that.`
                : ` You have ${formatDays(remaining)} left this year.`)}
          </div>
        )}

        <div className="space-y-1">
          <label className="text-sm font-medium">Reason (optional)</label>
          <textarea
            className={`${inputClass} min-h-[80px]`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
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
            <button
              type="submit"
              disabled={saving}
              className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              {saving ? "Submitting..." : "Submit request"}
            </button>
          </span>
        </div>
      </form>
    </div>
  );
}
