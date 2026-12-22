"use client";

import { useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { CrmQuoteItemRow, CrmQuoteRow } from "@/lib/crmQuotes";
import { quoteLineAmounts, quoteTotals } from "@/lib/crmDisplay";
import { VAT_TYPES, VAT_TYPE_LABELS, type VatType } from "@/lib/invoicesDisplay";
import { formatAmount, moneyStep } from "@/lib/moneyPrecision";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

type Line = { description: string; quantity: string; unitPrice: string; discountPct: string; vatType: VatType };

const EMPTY_LINE: Line = { description: "", quantity: "1", unitPrice: "", discountPct: "", vatType: "standard" };

function linesFrom(items: CrmQuoteItemRow[]): Line[] {
  return items.map((i) => ({
    description: i.description,
    quantity: String(Number(i.quantity)),
    unitPrice: String(Number(i.unit_price)),
    discountPct: Number(i.discount_pct) > 0 ? String(Number(i.discount_pct)) : "",
    vatType: i.vat_type,
  }));
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Write a quotation (0.5.117): a new version (starting from the latest
// one's lines and terms, if any) or a draft being edited.
export default function CrmQuoteFormModal({
  opportunityId,
  quote,
  items,
  startFrom,
  defaultCurrency,
  today,
  onClose,
  onSaved,
}: {
  opportunityId: number;
  // the draft being edited, or undefined for a new version
  quote?: CrmQuoteRow;
  items: CrmQuoteItemRow[];
  // for a new version: the latest version to copy, if any
  startFrom?: CrmQuoteRow;
  defaultCurrency: string;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const base = quote ?? startFrom;
  const [currency, setCurrency] = useState(base?.currency ?? defaultCurrency);
  const [quoteDate, setQuoteDate] = useState(quote?.quote_date ?? today);
  const [validUntil, setValidUntil] = useState(quote ? quote.valid_until ?? "" : addDays(today, 30));
  const [terms, setTerms] = useState(base?.terms ?? "");
  const [notes, setNotes] = useState(quote?.notes ?? "");
  const [lines, setLines] = useState<Line[]>(base && items.length > 0 ? linesFrom(items) : [{ ...EMPTY_LINE }]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const numeric = lines.map((l) => ({
    quantity: Number(l.quantity) || 0,
    unitPrice: Number(l.unitPrice) || 0,
    discountPct: Number(l.discountPct) || 0,
    vatType: l.vatType,
  }));
  const totals = quoteTotals(numeric, currency || "OMR");

  function setLine(i: number, patch: Partial<Line>) {
    setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = {
        currency,
        quoteDate,
        validUntil,
        terms,
        notes,
        lines: lines.map((l) => ({
          description: l.description,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discountPct: l.discountPct,
          vatType: l.vatType,
        })),
      };
      const res = await saveKey.send(quote ? `/api/crm/quotes/${quote.id}` : `/api/crm/opportunities/${opportunityId}/quotes`, quote ? "PATCH" : "POST", body);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save the quotation");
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
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-4xl">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">
          {quote ? `Edit ${quote.quote_number}` : startFrom ? `New version (from ${startFrom.quote_number})` : "New quotation"}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="quote-date">
            Date
          </label>
          <input id="quote-date" type="date" className={inputClass} value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} required />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="quote-valid">
            Valid until
          </label>
          <input id="quote-valid" type="date" className={inputClass} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="quote-currency">
            Currency
          </label>
          <input id="quote-currency" className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} maxLength={3} />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
            <tr>
              <th className="py-1 pr-2 font-medium">Description</th>
              <th className="py-1 pr-2 font-medium w-20">Qty</th>
              <th className="py-1 pr-2 font-medium w-28">Unit price</th>
              <th className="py-1 pr-2 font-medium w-20">Disc. %</th>
              <th className="py-1 pr-2 font-medium w-36">VAT</th>
              <th className="py-1 pr-2 font-medium w-28 text-right">Amount</th>
              <th className="py-1 w-8" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const a = quoteLineAmounts(numeric[i], currency || "OMR");
              return (
                <tr key={i} className="align-top">
                  <td className="py-1 pr-2">
                    <input
                      aria-label={`Line ${i + 1} description`}
                      className={inputClass}
                      value={l.description}
                      onChange={(e) => setLine(i, { description: e.target.value })}
                      maxLength={1000}
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <input
                      aria-label={`Line ${i + 1} quantity`}
                      type="number"
                      min={0}
                      step="0.01"
                      className={inputClass}
                      value={l.quantity}
                      onChange={(e) => setLine(i, { quantity: e.target.value })}
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <input
                      aria-label={`Line ${i + 1} unit price`}
                      type="number"
                      min={0}
                      step={moneyStep(currency)}
                      className={inputClass}
                      value={l.unitPrice}
                      onChange={(e) => setLine(i, { unitPrice: e.target.value })}
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <input
                      aria-label={`Line ${i + 1} discount`}
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      className={inputClass}
                      value={l.discountPct}
                      onChange={(e) => setLine(i, { discountPct: e.target.value })}
                      placeholder="0"
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <select
                      aria-label={`Line ${i + 1} VAT`}
                      className={inputClass}
                      value={l.vatType}
                      onChange={(e) => setLine(i, { vatType: e.target.value as VatType })}
                    >
                      {VAT_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {VAT_TYPE_LABELS[t]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-1 pr-2 text-right tabular-nums pt-2.5">{formatAmount(a.net, currency || "OMR")}</td>
                  <td className="py-1">
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLines(lines.filter((_, j) => j !== i))}
                        aria-label={`Remove line ${i + 1}`}
                        className="mt-1.5 text-black/40 dark:text-white/40 hover:text-red-600"
                      >
                        ✕
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button type="button" onClick={() => setLines([...lines, { ...EMPTY_LINE }])} className="text-sm text-accent dark:text-blue-300 hover:underline self-start">
        + Add line
      </button>

      <div className="text-sm tabular-nums space-y-0.5 text-right">
        {totals.discount > 0 && (
          <div className="text-black/60 dark:text-white/60">
            Before discount {formatAmount(totals.gross, currency || "OMR")} · Discount −{formatAmount(totals.discount, currency || "OMR")}
          </div>
        )}
        <div className="text-black/60 dark:text-white/60">
          Subtotal {formatAmount(totals.subtotal, currency || "OMR")} · VAT {formatAmount(totals.vat, currency || "OMR")}
        </div>
        <div className="font-semibold">
          Total {formatAmount(totals.total, currency || "OMR")} {currency}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="quote-terms">
            Terms (on the PDF)
          </label>
          <textarea
            id="quote-terms"
            className={`${inputClass} min-h-[70px]`}
            value={terms}
            onChange={(e) => setTerms(e.target.value)}
            placeholder="e.g. 50% on order, 50% on delivery; delivery 16 weeks; 2-year warranty"
            maxLength={4000}
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="quote-notes">
            Notes (on the PDF)
          </label>
          <textarea id="quote-notes" className={`${inputClass} min-h-[70px]`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} />
        </div>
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
          <button type="submit" disabled={saving} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
            <BusyLabel busy={saving} label="Saving...">
              {quote ? "Save" : "Save as draft"}
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
