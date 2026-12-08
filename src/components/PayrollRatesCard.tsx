"use client";

import { useState } from "react";
import { HudFrame } from "@/components/hud/HudFrame";
import SectionLabel from "@/components/hud/SectionLabel";
import { FormError } from "@/components/FormError";
import type { PayRates } from "@/lib/payrollDisplay";

// Settings → Social insurance (0.5.92, payroll phase e; the user: rates in
// Settings, pre-filled with Oman's Social Protection Fund rates to confirm).

const inputClass = "w-28 rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm";

export default function PayrollRatesCard({ initial, baseCurrency }: { initial: PayRates & { confirmed: boolean }; baseCurrency: string }) {
  const [omaniEmployee, setOmaniEmployee] = useState(String(initial.omaniEmployee));
  const [omaniEmployer, setOmaniEmployer] = useState(String(initial.omaniEmployer));
  const [expatEmployer, setExpatEmployer] = useState(String(initial.expatEmployer));
  const [wageCap, setWageCap] = useState(initial.wageCap === null ? "" : String(initial.wageCap));
  const [confirmed, setConfirmed] = useState(initial.confirmed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/payroll/rates", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          omaniEmployee: Number(omaniEmployee),
          omaniEmployer: Number(omaniEmployer),
          expatEmployer: Number(expatEmployer),
          wageCap: wageCap.trim() === "" ? null : Number(wageCap),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Couldn't save the rates");
      else setConfirmed(true);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const field = (label: string, value: string, set: (v: string) => void, suffix: string) => (
    <div className="space-y-1">
      <label className="text-xs font-medium">{label}</label>
      <div className="flex items-center gap-1">
        <input className={inputClass} inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} />
        <span className="text-xs text-black/50 dark:text-white/50">{suffix}</span>
      </div>
    </div>
  );

  return (
    <HudFrame corners="all" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-6 space-y-4">
      <SectionLabel>Social insurance (payroll)</SectionLabel>
      <form onSubmit={save} className="space-y-3 text-sm">
        <p className="text-black/60 dark:text-white/60">
          Social Protection Fund contributions, worked out on basic pay plus fixed allowances, up to the monthly cap. Omani employees pay the
          employee rate from their pay; the company pays the employer rate on top.
        </p>
        {!confirmed && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            Pre-filled with the most commonly published figures (employer 14.5%, employee 8%, cap {baseCurrency} 3,000), which sources disagree on.
            Check them with the Fund or your payroll adviser, then save to confirm.
          </p>
        )}
        <div className="flex flex-wrap gap-4">
          {field("Omani, employee", omaniEmployee, setOmaniEmployee, "%")}
          {field("Omani, employer", omaniEmployer, setOmaniEmployer, "%")}
          {field("Expat, employer", expatEmployer, setExpatEmployer, "%")}
          {field("Monthly wage cap", wageCap, setWageCap, baseCurrency)}
        </div>
        <FormError message={error} />
        <div className="flex items-center gap-3">
          <span className="btn-glow inline-block">
            <button type="submit" disabled={busy} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
              {busy ? "Saving…" : confirmed ? "Save" : "Confirm and save"}
            </button>
          </span>
          {confirmed && <span className="text-xs text-green-700 dark:text-green-400">Confirmed.</span>}
        </div>
      </form>
    </HudFrame>
  );
}
