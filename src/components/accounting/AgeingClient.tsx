"use client";

import { useEffect, useState } from "react";
import { HudFrame } from "@/components/hud/HudFrame";
import { HudLoader } from "@/components/hud/Spinner";
import SectionLabel from "@/components/hud/SectionLabel";
import { AGE_BUCKETS, type AgeingSummary, type BucketAmounts } from "@/lib/ageingDisplay";
import type { AgeingReport } from "@/lib/ageing";
import { formatAmount } from "@/lib/moneyPrecision";

// Accounting → Money owed (0.5.70, A4 part 2): what customers owe us and
// what we owe vendors, by how long it's past due. Admin-level, like the
// Statements tab; read from /api/accounting/ageing when the tab opens.

const panelClass = "bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl overflow-x-auto";
const headClass = "px-3 py-2 text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40 text-right whitespace-nowrap";
const cellClass = "px-3 py-2 text-right tabular-nums whitespace-nowrap";
// Older money in stronger colours.
const BUCKET_TONE: Record<string, string> = {
  current: "",
  d1_30: "text-amber-700 dark:text-amber-300",
  d31_60: "text-orange-700 dark:text-orange-300",
  d61_90: "text-red-600 dark:text-red-400",
  d90_plus: "text-red-700 dark:text-red-300 font-semibold",
};

function Amount({ value, currency, bucket }: { value: number; currency: string; bucket?: string }) {
  if (!value) return <span className="text-black/20 dark:text-white/20">—</span>;
  return <span className={bucket ? BUCKET_TONE[bucket] : ""}>{formatAmount(value, currency)}</span>;
}

function BucketCells({ buckets, currency }: { buckets: BucketAmounts; currency: string }) {
  return (
    <>
      {AGE_BUCKETS.map((b) => (
        <td key={b.key} className={cellClass}>
          <Amount value={buckets[b.key]} currency={currency} bucket={b.key} />
        </td>
      ))}
    </>
  );
}

function AgeingSection({ title, partyLabel, summary, empty }: { title: string; partyLabel: string; summary: AgeingSummary; empty: string }) {
  return (
    <section className="mb-8">
      <SectionLabel>{title}</SectionLabel>
      {summary.rows.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">{empty}</p>
      ) : (
        <HudFrame corners="tl-br" className={panelClass}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-black/5 dark:border-white/10">
                <th className={`${headClass} text-left`}>{partyLabel}</th>
                {AGE_BUCKETS.map((b) => (
                  <th key={b.key} className={headClass}>
                    {b.label}
                  </th>
                ))}
                <th className={headClass}>Total</th>
              </tr>
            </thead>
            <tbody>
              {summary.rows.map((row) => (
                <tr key={`${row.party}|${row.currency}`} className="border-b border-black/5 dark:border-white/10 align-top">
                  <td className="px-3 py-2">
                    <details>
                      <summary className="cursor-pointer select-none">
                        <span className="font-medium">{row.party}</span>{" "}
                        <span className="text-xs text-black/40 dark:text-white/40">
                          {row.currency} · {row.documents.length} document{row.documents.length === 1 ? "" : "s"}
                        </span>
                      </summary>
                      <ul className="mt-1 ml-4 space-y-0.5 text-xs text-black/60 dark:text-white/60">
                        {row.documents.map((d) => (
                          <li key={d.id}>
                            {d.number} · {d.dueDate ? `due ${d.dueDate}` : `dated ${d.date}, no due date`} ·{" "}
                            <span className={BUCKET_TONE[d.bucket]}>
                              {d.daysPastDue > 0 ? `${d.daysPastDue} day${d.daysPastDue === 1 ? "" : "s"} late` : "not due yet"}
                            </span>{" "}
                            · {formatAmount(d.outstanding, d.currency)} {d.currency}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </td>
                  <BucketCells buckets={row.buckets} currency={row.currency} />
                  <td className={`${cellClass} font-semibold`}>{formatAmount(row.total, row.currency)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              {summary.totals.map((t) => (
                <tr key={t.currency} className="bg-black/[0.02] dark:bg-white/[0.03] font-semibold">
                  <td className="px-3 py-2">
                    Total {t.currency}{" "}
                    <span className="font-normal text-xs text-black/40 dark:text-white/40">
                      ({t.documents} document{t.documents === 1 ? "" : "s"})
                    </span>
                  </td>
                  <BucketCells buckets={t.buckets} currency={t.currency} />
                  <td className={cellClass}>{formatAmount(t.total, t.currency)}</td>
                </tr>
              ))}
            </tfoot>
          </table>
        </HudFrame>
      )}
    </section>
  );
}

export default function AgeingClient() {
  const [data, setData] = useState<AgeingReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/accounting/ageing")
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setError(body.error ?? "Couldn't load what's owed");
          return;
        }
        setData(body as AgeingReport);
      })
      .catch(() => {
        if (!cancelled) setError("Network error — check your connection and try again.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>;
  if (!data) return <HudLoader label="Adding up what's owed" />;

  return (
    <div>
      <p className="text-xs text-black/50 dark:text-white/50 mb-4">
        As of {data.today}, by days past each document&apos;s due date (its own date when it has none). Each currency is
        shown on its own.
      </p>
      <AgeingSection
        title="Customers owe us"
        partyLabel="Customer"
        summary={data.receivables}
        empty="No sent invoice is waiting for payment."
      />
      <AgeingSection title="We owe vendors" partyLabel="Vendor" summary={data.payables} empty="No vendor invoice is waiting for payment." />
    </div>
  );
}
