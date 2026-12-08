"use client";

import { useState } from "react";
import { countLeaveDays, countLeaveDaysInYear, formatDays, type LeaveBalance } from "@/lib/hrDisplay";
import { FormError } from "@/components/FormError";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { useSaveKey } from "@/components/useSaveKey";
import { LEAVE_TYPES, LEAVE_TYPE_LABELS, type LeaveType } from "@/lib/payrollDisplay";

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
  const saveKey = useSaveKey();
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState("");
  // 0.5.92 (payroll): unpaid leave is deducted from pay; sick and unpaid
  // don't use the annual allowance.
  const [leaveType, setLeaveType] = useState<LeaveType>("annual");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Live preview: working days = Sun-Thu minus public holidays. Warn-only
  // when it's more than what's left — the request can still be submitted.
  const validRange = !!startDate && !!endDate && endDate >= startDate;
  const days = validRange ? countLeaveDays(startDate, endDate, holidays) : null;
  const year = startDate ? Number(startDate.slice(0, 4)) : null;
  const daysInYear = validRange && year ? countLeaveDaysInYear(startDate, endDate, holidays, year) : 0;
  const remaining = balance && year === balance.year ? balance.remaining : null;
  const exceeds = leaveType === "annual" && (remaining !== null && daysInYear > remaining);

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
      const res = await saveKey.post("/api/hr/leave-requests", { startDate, endDate, reason: reason.trim(), leaveType });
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
    <ModalShell onClose={onClose} onSubmit={handleSubmit}>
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

      <div className="space-y-1">
        <label className="text-sm font-medium">Type</label>
        <select
          className={inputClass}
          value={leaveType}
          onChange={(e) => setLeaveType(e.target.value as LeaveType)}
        >
          {LEAVE_TYPES.map((t) => (
            <option key={t} value={t} className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
              {LEAVE_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        {leaveType === "unpaid" && (
          <p className="text-xs text-black/50 dark:text-white/50">Unpaid leave is deducted from that month&apos;s pay (basic ÷ 30 per day).</p>
        )}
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
            <BusyLabel busy={saving} label="Submitting...">Submit request</BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
