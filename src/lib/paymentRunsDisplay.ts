// Payment runs (0.5.91, A3 phase d; the user, 2026-12-06: the accountant
// puts approved items into a run, the CEO or the Super Admin releases it,
// only then is it recorded and posted; the transfer itself is made in the
// bank). Client-safe and pure.

export type PaymentRunStatus = "draft" | "submitted" | "released" | "cancelled";
export const PAYMENT_RUN_STATUS_LABELS: Record<PaymentRunStatus, string> = {
  draft: "Draft",
  submitted: "Waiting for release",
  released: "Released",
  cancelled: "Cancelled",
};

export type PaymentRunItemKind = "vendor_bill" | "investor_payout";
export const PAYMENT_RUN_ITEM_LABELS: Record<PaymentRunItemKind, string> = {
  vendor_bill: "Vendor bill",
  investor_payout: "Investor payout",
};

// What's left to put in a run for a bill, in thousandths: what's still owed
// less what other open runs (draft or waiting for release) already hold.
export function billAvailableTh(owedTh: number, inOtherOpenRunsTh: number): number {
  return Math.max(0, owedTh - inOtherOpenRunsTh);
}

// A run's total, in thousandths.
export function runTotalTh(items: { amount: string | number }[]): number {
  return items.reduce((s, i) => s + Math.round(Number(i.amount) * 1000), 0);
}

// Why an item's amount can't go in (null when it can): positive, and for a
// bill no more than is left to pay.
export function itemAmountError(amountTh: number, availableTh: number | null): string | null {
  if (!Number.isFinite(amountTh) || amountTh <= 0) return "Enter a positive amount.";
  if (availableTh !== null && amountTh > availableTh) return `That's more than is left to pay on it (${(availableTh / 1000).toFixed(3)}).`;
  return null;
}
