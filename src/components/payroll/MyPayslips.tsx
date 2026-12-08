"use client";

import { useEffect, useState } from "react";
import { HudFrame } from "@/components/hud/HudFrame";
import SectionLabel from "@/components/hud/SectionLabel";
import { formatMoney } from "@/lib/procurementDisplay";

// Profile → My payslips (0.5.94, payroll part 3; the user: each employee
// sees their own under Profile). Nothing shows until a month is released.

type Slip = { id: number; run_month: string; pay_date: string | null; net: string; currency: string };

export default function MyPayslips() {
  const [slips, setSlips] = useState<Slip[] | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/payroll/payslips")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (live && res.ok) setSlips(data.payslips);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  if (!slips || slips.length === 0) return null;
  return (
    <section className="mt-6">
      <SectionLabel>My payslips</SectionLabel>
      <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4">
        <ul className="space-y-1 text-sm">
          {slips.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3">
              <span>
                {new Date(`${s.run_month}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })} · net{" "}
                {formatMoney(s.net, s.currency)}
                {s.pay_date ? ` · paid ${s.pay_date}` : ""}
              </span>
              <a href={`/api/payroll/payslips/${s.id}`} className="text-xs text-accent hover:underline">
                Payslip (PDF)
              </a>
            </li>
          ))}
        </ul>
      </HudFrame>
    </section>
  );
}
