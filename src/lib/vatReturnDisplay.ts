// The VAT return (0.5.76, A6 part 5, docs/erp-v6-roadmap.md): quarterly, as
// Oman files it; laid out in the return form's sections (supplies and
// output VAT, purchases and input VAT, the net to pay). The box numbers are
// to be added once the current form is confirmed. Client-safe and pure;
// lib/vatReturn.ts reads the documents and the books.
//
// Decided with the user (2026-12-05): the VAT itself comes from the books
// (the Output VAT and Input VAT accounts), so the return matches the ledger;
// the values of supplies and purchases come from the documents, by VAT type.
// Where the documents' VAT and the books' differ, the return says so.

import { thousandths } from "@/lib/moneyPrecision";
import type { VatType } from "@/lib/invoicesDisplay";

export type Quarter = { year: number; q: 1 | 2 | 3 | 4 };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const quarterKey = (qt: Quarter) => `${qt.year}-Q${qt.q}`;

export function parseQuarterKey(value: string | null | undefined): Quarter | null {
  const m = /^(\d{4})-Q([1-4])$/.exec((value ?? "").trim());
  return m ? { year: Number(m[1]), q: Number(m[2]) as Quarter["q"] } : null;
}

export function quarterOf(dateISO: string): Quarter {
  const year = Number(dateISO.slice(0, 4));
  const month = Number(dateISO.slice(5, 7));
  return { year, q: (Math.floor((month - 1) / 3) + 1) as Quarter["q"] };
}

// First and last day, "YYYY-MM-DD".
export function quarterRange(qt: Quarter): { from: string; to: string } {
  const firstMonth = (qt.q - 1) * 3 + 1;
  const lastDay = new Date(Date.UTC(qt.year, firstMonth + 2, 0)).getUTCDate();
  const mm = (n: number) => String(n).padStart(2, "0");
  return { from: `${qt.year}-${mm(firstMonth)}-01`, to: `${qt.year}-${mm(firstMonth + 2)}-${mm(lastDay)}` };
}

// "Q4 2026 (Oct–Dec)"
export function quarterLabel(qt: Quarter): string {
  const first = (qt.q - 1) * 3;
  return `Q${qt.q} ${qt.year} (${MONTHS[first]}–${MONTHS[first + 2]})`;
}

// The quarter `today` falls in, then the ones before it.
export function recentQuarters(today: string, count = 8): Quarter[] {
  let qt = quarterOf(today);
  const out: Quarter[] = [];
  for (let i = 0; i < count; i++) {
    out.push(qt);
    qt = qt.q === 1 ? { year: qt.year - 1, q: 4 } : { year: qt.year, q: (qt.q - 1) as Quarter["q"] };
  }
  return out;
}

// One document's part of the return: a customer invoice's lines of one VAT
// type, a vendor invoice, or a taxable ledger row typed in by hand. `value`
// is before VAT; base* are in the base currency (null: no exchange rate).
export type VatDocument = {
  kind: "sale" | "purchase";
  vatType: VatType;
  source: string;
  party: string;
  date: string;
  currency: string;
  value: number;
  vat: number;
  baseValue: number | null;
  baseVat: number | null;
};

export type ValueAndVat = { value: number; vat: number };

export type VatReturn = {
  quarter: string;
  label: string;
  from: string;
  to: string;
  baseCurrency: string;
  sales: { standard: ValueAndVat; zeroRated: ValueAndVat; exempt: ValueAndVat; total: ValueAndVat };
  purchases: { standard: ValueAndVat; other: ValueAndVat; total: ValueAndVat };
  // From the books' Output VAT and Input VAT accounts.
  books: { outputVat: number; inputVat: number };
  // Output less input VAT, from the books: above 0 is to pay, below 0 to
  // reclaim.
  net: number;
  // The books less the documents' VAT; 0 when they agree.
  differences: { output: number; input: number };
  // Documents left out for want of an exchange rate.
  unconverted: VatDocument[];
  documents: VatDocument[];
};

export function buildVatReturn(args: {
  quarter: Quarter;
  baseCurrency: string;
  documents: VatDocument[];
  books: { outputVat: number; inputVat: number };
}): VatReturn {
  const th = { sStd: [0, 0], sZero: [0, 0], sExempt: [0, 0], pStd: [0, 0], pOther: [0, 0] };
  const unconverted: VatDocument[] = [];
  for (const d of args.documents) {
    if (d.baseValue === null || d.baseVat === null) {
      unconverted.push(d);
      continue;
    }
    const v = thousandths(d.baseValue);
    const t = thousandths(d.baseVat);
    const slot =
      d.kind === "sale"
        ? d.vatType === "standard"
          ? th.sStd
          : d.vatType === "zero_rated"
            ? th.sZero
            : d.vatType === "exempt"
              ? th.sExempt
              : null
        : d.vatType === "standard"
          ? th.pStd
          : d.vatType === "out_of_scope"
            ? null
            : th.pOther;
    if (!slot) continue;
    slot[0] += v;
    slot[1] += t;
  }
  const pair = ([v, t]: number[]): ValueAndVat => ({ value: v / 1000, vat: t / 1000 });
  const sum = (...ps: number[][]) => [ps.reduce((s, p) => s + p[0], 0), ps.reduce((s, p) => s + p[1], 0)];
  const outputTh = thousandths(args.books.outputVat);
  const inputTh = thousandths(args.books.inputVat);
  const salesVatTh = th.sStd[1] + th.sZero[1] + th.sExempt[1];
  const purchaseVatTh = th.pStd[1] + th.pOther[1];
  return {
    quarter: quarterKey(args.quarter),
    label: quarterLabel(args.quarter),
    ...quarterRange(args.quarter),
    baseCurrency: args.baseCurrency,
    sales: {
      standard: pair(th.sStd),
      zeroRated: pair(th.sZero),
      exempt: pair(th.sExempt),
      total: pair(sum(th.sStd, th.sZero, th.sExempt)),
    },
    purchases: { standard: pair(th.pStd), other: pair(th.pOther), total: pair(sum(th.pStd, th.pOther)) },
    books: { outputVat: outputTh / 1000, inputVat: inputTh / 1000 },
    net: (outputTh - inputTh) / 1000,
    differences: { output: (outputTh - salesVatTh) / 1000, input: (inputTh - purchaseVatTh) / 1000 },
    unconverted,
    documents: args.documents,
  };
}
