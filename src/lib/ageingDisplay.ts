// Ageing (0.5.70, A4 part 2, docs/erp-v6-roadmap.md): open customer invoices
// and vendor invoices grouped by how long they're past their due date.
// Client-safe and pure, so it's unit-tested; lib/ageing.ts reads the
// documents.
//
// Scoped with the user (2026-12-05): groups by days past the due date (not
// due yet, 1–30, 31–60, 61–90, over 90); a document with no due date is due
// on its own date. Amounts add up in whole thousandths (the rial's baisa),
// per currency: currencies are never added together.

import { thousandths } from "@/lib/moneyPrecision";

export const AGE_BUCKETS = [
  { key: "current", label: "Not due yet" },
  { key: "d1_30", label: "1–30 days" },
  { key: "d31_60", label: "31–60 days" },
  { key: "d61_90", label: "61–90 days" },
  { key: "d90_plus", label: "Over 90 days" },
] as const;
export type AgeBucket = (typeof AGE_BUCKETS)[number]["key"];

// Days from the due date (else the document's date) to `today`, both
// "YYYY-MM-DD": 0 on the due date, negative before it.
export function daysPastDue(date: string, dueDate: string | null, today: string): number {
  const due = Date.parse(`${(dueDate ?? date).slice(0, 10)}T00:00:00Z`);
  const now = Date.parse(`${today.slice(0, 10)}T00:00:00Z`);
  return Math.round((now - due) / 86_400_000);
}

export function bucketFor(days: number): AgeBucket {
  if (days <= 0) return "current";
  if (days <= 30) return "d1_30";
  if (days <= 60) return "d31_60";
  if (days <= 90) return "d61_90";
  return "d90_plus";
}

// One document still (partly) unpaid.
export type OpenDocument = {
  id: number;
  number: string;
  party: string; // the customer or the vendor
  currency: string;
  date: string;
  dueDate: string | null;
  outstanding: number;
};

export type AgedDocument = OpenDocument & { daysPastDue: number; bucket: AgeBucket };
export type BucketAmounts = Record<AgeBucket, number>;

// One customer's or vendor's open documents in one currency.
export type AgeingRow = { party: string; currency: string; buckets: BucketAmounts; total: number; documents: AgedDocument[] };
export type AgeingTotal = { currency: string; buckets: BucketAmounts; total: number; documents: number };
export type AgeingSummary = { rows: AgeingRow[]; totals: AgeingTotal[] };

const zero = (): BucketAmounts => ({ current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 });

// Groups open documents per party and currency, the most overdue money
// first; totals per currency. A document with nothing outstanding is left
// out.
export function buildAgeing(docs: OpenDocument[], today: string): AgeingSummary {
  type Acc = { party: string; currency: string; th: BucketAmounts; documents: AgedDocument[] };
  const rows = new Map<string, Acc>();
  const totals = new Map<string, { th: BucketAmounts; documents: number }>();
  for (const doc of docs) {
    const th = thousandths(doc.outstanding);
    if (th <= 0) continue;
    const days = daysPastDue(doc.date, doc.dueDate, today);
    const bucket = bucketFor(days);
    const key = `${doc.party}\u0000${doc.currency}`;
    const row = rows.get(key) ?? { party: doc.party, currency: doc.currency, th: zero(), documents: [] };
    row.th[bucket] += th;
    row.documents.push({ ...doc, outstanding: th / 1000, daysPastDue: days, bucket });
    rows.set(key, row);
    const total = totals.get(doc.currency) ?? { th: zero(), documents: 0 };
    total.th[bucket] += th;
    total.documents++;
    totals.set(doc.currency, total);
  }
  const toAmounts = (th: BucketAmounts): BucketAmounts =>
    Object.fromEntries(Object.entries(th).map(([k, v]) => [k, v / 1000])) as BucketAmounts;
  const sum = (th: BucketAmounts) => Object.values(th).reduce((s, v) => s + v, 0);
  // Most overdue first: by the oldest group with money in it, then by total.
  const weight = (th: BucketAmounts) => AGE_BUCKETS.map((b) => th[b.key]).reverse();
  return {
    rows: [...rows.values()]
      .sort((a, b) => {
        const wa = weight(a.th);
        const wb = weight(b.th);
        for (let i = 0; i < wa.length; i++) if (wa[i] !== wb[i]) return wb[i] - wa[i];
        return a.party.localeCompare(b.party) || a.currency.localeCompare(b.currency);
      })
      .map((r) => ({
        party: r.party,
        currency: r.currency,
        buckets: toAmounts(r.th),
        total: sum(r.th) / 1000,
        documents: r.documents.sort((a, b) => b.daysPastDue - a.daysPastDue || a.number.localeCompare(b.number)),
      })),
    totals: [...totals.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, t]) => ({ currency, buckets: toAmounts(t.th), total: sum(t.th) / 1000, documents: t.documents })),
  };
}
