// Client-safe Invoice constants/types — no server-only imports.

import { roundMoney, thousandths } from "@/lib/moneyPrecision";
import { DEFAULT_VAT_RATE, vatAmountFor } from "@/lib/accountingDisplay";

export type InvoiceStatus = "draft" | "sent" | "paid";

export const INVOICE_STATUSES: InvoiceStatus[] = ["draft", "sent", "paid"];

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  paid: "Paid",
};

export const INVOICE_STATUS_BADGE_CLASS: Record<InvoiceStatus, string> = {
  draft: "bg-black/5 dark:bg-white/10 text-black/50 dark:text-white/50",
  sent: "bg-accent/10 dark:bg-accent/20 text-accent dark:text-blue-300",
  paid: "bg-green-500/10 dark:bg-green-500/20 text-green-700 dark:text-green-300",
};

export function isInvoiceStatus(value: unknown): value is InvoiceStatus {
  return INVOICE_STATUSES.includes(value as InvoiceStatus);
}

// "Overdue" is a display-only derived state (status is still 'sent'
// underneath) — nothing flips a stored status for it, matching the app's
// "compute live, don't store derived state" convention. See
// lib/invoices.ts's IssuedInvoiceRow.
export function isInvoiceOverdue(status: InvoiceStatus, dueDate: string | null, todayKey: string): boolean {
  return status === "sent" && dueDate !== null && dueDate < todayKey;
}

// What's been paid towards an invoice and what's still due (0.5.69, A4 part
// 1), in its currency's decimals. Payments add up in `received`; an invoice
// paid the old way (one Mark paid before 0.5.69) has none, but is paid in
// full.
export function invoiceBalance(inv: { status: InvoiceStatus; total: string; received: string; currency: string }): {
  paid: number;
  due: number;
} {
  const total = parseFloat(inv.total) || 0;
  const received = parseFloat(inv.received) || 0;
  const paid = inv.status === "paid" && received === 0 ? total : received;
  return { paid: roundMoney(paid, inv.currency), due: Math.max(0, roundMoney(total - paid, inv.currency)) };
}

// One invoice line's amount before VAT and its VAT (0.5.72, A6 part 1), the
// way the server saves them: quantity × unit price to the currency's
// decimals, then the VAT on that (vatAmountFor).
export function lineAmounts(quantity: number, unitPrice: number, vatRate: number, currency: string): { net: number; vat: number } {
  const net = roundMoney((Number.isFinite(quantity) ? quantity : 0) * (Number.isFinite(unitPrice) ? unitPrice : 0), currency);
  return { net, vat: vatRate > 0 ? vatAmountFor(net, vatRate, currency) : 0 };
}

// An invoice's subtotal, VAT and total due from its lines.
export function invoiceTotals(
  lines: { quantity: number; unitPrice: number; vatRate: number }[],
  currency: string
): { subtotal: number; vat: number; total: number } {
  let net = 0;
  let vat = 0;
  for (const l of lines) {
    const a = lineAmounts(l.quantity, l.unitPrice, l.vatRate, currency);
    net += thousandths(a.net);
    vat += thousandths(a.vat);
  }
  return { subtotal: net / 1000, vat: vat / 1000, total: (net + vat) / 1000 };
}

// An invoice line's VAT type (0.5.73, A6 part 2). The VAT return keeps
// zero-rated and exempt supplies apart and leaves out what's outside its
// scope; only a standard line carries VAT, at Oman's standard rate.
export const VAT_TYPES = ["standard", "zero_rated", "exempt", "out_of_scope"] as const;
export type VatType = (typeof VAT_TYPES)[number];
export const VAT_TYPE_LABELS: Record<VatType, string> = {
  standard: `Standard ${DEFAULT_VAT_RATE}%`,
  zero_rated: "Zero-rated (0%)",
  exempt: "Exempt",
  out_of_scope: "Outside scope",
};

export function isVatType(value: unknown): value is VatType {
  return typeof value === "string" && (VAT_TYPES as readonly string[]).includes(value);
}

// The rate a line of this type is charged at (%).
export function vatRateFor(type: VatType): number {
  return type === "standard" ? DEFAULT_VAT_RATE : 0;
}

// The VAT part of a payment towards an invoice, in thousandths (0.5.81):
// the invoice's VAT in proportion to what's been received so far with this
// payment, rounded once over the running total, less the VAT parts already
// recorded. So the parts add up to the invoice's VAT exactly once it's paid
// in full, however it was split. The rest of the payment is income.
export function paymentVatPart(p: { totalTh: number; vatTh: number; receivedTh: number; vatReceivedTh: number; paymentTh: number }): number {
  if (p.totalTh <= 0 || p.vatTh <= 0 || p.paymentTh <= 0) return 0;
  // BigInt: amounts up to a trillion times a VAT that size overflow a double.
  const num = BigInt(p.receivedTh + p.paymentTh) * BigInt(p.vatTh);
  const total = BigInt(p.totalTh);
  const two = BigInt(2);
  const cumulative = Number((num * two + total) / (two * total));
  return Math.min(p.paymentTh, Math.max(0, Math.min(p.vatTh, cumulative) - p.vatReceivedTh));
}
