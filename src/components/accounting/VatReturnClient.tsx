"use client";

import { useEffect, useMemo, useState } from "react";
import { HudFrame } from "@/components/hud/HudFrame";
import { HudLoader } from "@/components/hud/Spinner";
import SectionLabel from "@/components/hud/SectionLabel";
import { formatMoney } from "@/lib/procurementDisplay";
import { toMuscatDateInput } from "@/lib/time";
import { VAT_TYPE_LABELS } from "@/lib/invoicesDisplay";
import { quarterKey, quarterLabel, recentQuarters, type ValueAndVat, type VatReturn } from "@/lib/vatReturnDisplay";

// Accounting → VAT return (0.5.76, A6 part 5): a quarter's return in the
// form's sections. Admin-level, like Statements; read from
// /api/accounting/vat-return. The VAT comes from the books; the values of
// sales and purchases from the documents. Box numbers come later.

const panelClass = "bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4";
const rowClass = "flex items-baseline justify-between gap-4 py-1.5 border-b border-black/5 dark:border-white/10 last:border-0 text-sm";
const numClass = "tabular-nums text-right w-36 shrink-0";

function Row({ label, line, currency, vat = true, strong = false }: { label: string; line: ValueAndVat; currency: string; vat?: boolean; strong?: boolean }) {
  return (
    <div className={`${rowClass} ${strong ? "font-semibold" : ""}`}>
      <span className="min-w-0">{label}</span>
      <span className="flex gap-4">
        <span className={numClass}>{formatMoney(line.value, currency)}</span>
        <span className={`${numClass} text-black/60 dark:text-white/60`}>{vat ? formatMoney(line.vat, currency) : "—"}</span>
      </span>
    </div>
  );
}

function Head() {
  return (
    <div className="flex justify-end gap-4 text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40 pb-1">
      <span className="w-36 text-right">Value (before VAT)</span>
      <span className="w-36 text-right">VAT</span>
    </div>
  );
}

export default function VatReturnClient() {
  const quarters = useMemo(() => recentQuarters(toMuscatDateInput(new Date())), []);
  const [quarter, setQuarter] = useState(quarterKey(quarters[0]));
  const [data, setData] = useState<VatReturn | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    fetch(`/api/accounting/vat-return?quarter=${quarter}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setError(body.error ?? "Couldn't load the VAT return");
          return;
        }
        setData(body as VatReturn);
      })
      .catch(() => {
        if (!cancelled) setError("Network error — check your connection and try again.");
      });
    return () => {
      cancelled = true;
    };
  }, [quarter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Quarter</label>
          <select
            value={quarter}
            onChange={(e) => setQuarter(e.target.value)}
            className="rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm"
          >
            {quarters.map((q) => (
              <option key={quarterKey(q)} value={quarterKey(q)} className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
                {quarterLabel(q)}
              </option>
            ))}
          </select>
        </div>
        {data && (
          <p className="text-xs text-black/50 dark:text-white/50 pb-2">
            {data.from} to {data.to}, in {data.baseCurrency}. Laid out in the return form&apos;s sections; the box numbers
            will follow.
          </p>
        )}
      </div>

      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!error && !data && <HudLoader label="Working out the VAT return" />}

      {data && (
        <>
          <HudFrame corners="tl-br" className={panelClass}>
            <SectionLabel>Sales (supplies in Oman)</SectionLabel>
            <Head />
            <Row label={VAT_TYPE_LABELS.standard} line={data.sales.standard} currency={data.baseCurrency} />
            <Row label={VAT_TYPE_LABELS.zero_rated} line={data.sales.zeroRated} currency={data.baseCurrency} vat={false} />
            <Row label={VAT_TYPE_LABELS.exempt} line={data.sales.exempt} currency={data.baseCurrency} vat={false} />
            <Row label="Total sales" line={data.sales.total} currency={data.baseCurrency} strong />
          </HudFrame>

          <HudFrame corners="tl-br" className={panelClass}>
            <SectionLabel>Purchases</SectionLabel>
            <Head />
            <Row label={`${VAT_TYPE_LABELS.standard} (VAT reclaimable)`} line={data.purchases.standard} currency={data.baseCurrency} />
            <Row label="Zero-rated or exempt" line={data.purchases.other} currency={data.baseCurrency} vat={false} />
            <Row label="Total purchases" line={data.purchases.total} currency={data.baseCurrency} strong />
          </HudFrame>

          <HudFrame corners="all" className={panelClass}>
            <SectionLabel>VAT for the quarter (from the books)</SectionLabel>
            <div className={rowClass}>
              <span>VAT due on sales (Output VAT)</span>
              <span className={numClass}>{formatMoney(data.books.outputVat, data.baseCurrency)}</span>
            </div>
            <div className={rowClass}>
              <span>VAT reclaimable on purchases (Input VAT)</span>
              <span className={numClass}>{formatMoney(data.books.inputVat, data.baseCurrency)}</span>
            </div>
            <div className={`${rowClass} text-base font-semibold`}>
              <span>{data.net >= 0 ? "Net VAT to pay" : "Net VAT to reclaim"}</span>
              <span className={`${numClass} ${data.net > 0 ? "text-red-600 dark:text-red-400" : data.net < 0 ? "text-green-700 dark:text-green-400" : ""}`}>
                {formatMoney(Math.abs(data.net), data.baseCurrency)}
              </span>
            </div>
            {(data.differences.output !== 0 || data.differences.input !== 0) && (
              <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">
                The books and the documents don&apos;t agree:
                {data.differences.output !== 0 ? ` Output VAT differs by ${formatMoney(data.differences.output, data.baseCurrency)}.` : ""}
                {data.differences.input !== 0 ? ` Input VAT differs by ${formatMoney(data.differences.input, data.baseCurrency)}.` : ""} A
                manual journal entry, a record still waiting to post, or history not yet converted can cause it. Check before
                filing.
              </p>
            )}
            {data.unconverted.length > 0 && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                Left out for want of an exchange rate (set it in Settings): {data.unconverted.map((d) => `${d.source} (${d.currency})`).join(", ")}.
              </p>
            )}
          </HudFrame>

          <details className={panelClass}>
            <summary className="cursor-pointer text-sm font-medium">
              The documents ({data.documents.length})
            </summary>
            {data.documents.length === 0 ? (
              <p className="mt-2 text-sm text-black/50 dark:text-white/50">None in this quarter.</p>
            ) : (
              <ul className="mt-2 space-y-0.5 text-xs text-black/70 dark:text-white/70">
                {data.documents.map((d, i) => (
                  <li key={`${d.source}-${d.vatType}-${i}`}>
                    {d.kind === "sale" ? "Sale" : "Purchase"} · {d.date} · {d.source} · {d.party} · {VAT_TYPE_LABELS[d.vatType]} ·{" "}
                    {formatMoney(d.value, d.currency)}
                    {d.vat ? ` + VAT ${formatMoney(d.vat, d.currency)}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </details>
        </>
      )}
    </div>
  );
}
