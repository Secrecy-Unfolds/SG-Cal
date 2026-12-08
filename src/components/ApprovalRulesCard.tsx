"use client";

import { useState } from "react";
import { HudFrame } from "@/components/hud/HudFrame";
import SectionLabel from "@/components/hud/SectionLabel";
import { FormError } from "@/components/FormError";
import type { ApprovalRule } from "@/lib/approvalsDisplay";

// Settings → Approvals (0.5.88, F6 phase b; the user: "thresholds set in
// Settings"): above what amount an expense needs the person's manager, and
// above what it also needs the CEO or the Super Admin. Empty = never.

const inputClass = "w-40 rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm";

export default function ApprovalRulesCard({ initial, baseCurrency }: { initial: ApprovalRule; baseCurrency: string }) {
  const [manager, setManager] = useState(initial.managerAbove === null ? "" : String(initial.managerAbove));
  const [executive, setExecutive] = useState(initial.executiveAbove === null ? "" : String(initial.executiveAbove));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch("/api/approvals/rules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expense: { managerAbove: manager.trim() || null, executiveAbove: executive.trim() || null } }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Couldn't save the approval rules");
      else setSaved(true);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <HudFrame corners="all" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-6 space-y-4">
      <SectionLabel>Approvals</SectionLabel>
      <form onSubmit={save} className="space-y-3 text-sm">
        <p className="text-black/60 dark:text-white/60">
          An expense (amount + VAT, in {baseCurrency}) above the first amount needs the approval of the person&apos;s manager; above the second, the
          CEO or the Super Admin too. Someone without a manager goes straight to the CEO or Super Admin. The Super Admin&apos;s own entries need
          none. Leave an amount empty for never.
        </p>
        <div className="flex flex-wrap gap-4">
          <div className="space-y-1">
            <label className="text-xs font-medium">Manager, above</label>
            <input className={inputClass} inputMode="decimal" value={manager} onChange={(e) => setManager(e.target.value)} placeholder="never" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">CEO or Super Admin, above</label>
            <input className={inputClass} inputMode="decimal" value={executive} onChange={(e) => setExecutive(e.target.value)} placeholder="never" />
          </div>
        </div>
        <FormError message={error} />
        <div className="flex items-center gap-3">
          <span className="btn-glow inline-block">
            <button type="submit" disabled={busy} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
              {busy ? "Saving…" : "Save"}
            </button>
          </span>
          {saved && <span className="text-xs text-green-700 dark:text-green-400">Saved. New expenses follow these.</span>}
        </div>
      </form>
    </HudFrame>
  );
}
