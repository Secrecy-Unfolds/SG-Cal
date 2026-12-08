import { GlError } from "@/lib/gl/errors";
import { thousandths } from "@/lib/moneyPrecision";
import type { GlSystemKey } from "@/lib/gl/glDisplay";
import type { GlPostLine } from "@/lib/gl/journal";

// The posting rules (0.5.45, docs/erp-v6-roadmap.md "F4 build plan", slice
// 2): what journal entry a source record implies, as it stands now. No
// database access here, so the rules are unit-tested on their own
// (postingRules.test.ts); lib/gl/postings.ts reads the record and makes the
// journal match what these return.

// The accounts automatic postings use, by role (gl_accounts.system_key).
export type SystemAccounts = Partial<Record<GlSystemKey, number>>;

// One entry a source should have. A source can have more than one (an
// invoice is sent, then paid), told apart by `event`.
export type DesiredEntry = {
  event: string;
  date: string;
  description: string;
  currency: string;
  lines: GlPostLine[];
};

function account(sys: SystemAccounts, key: GlSystemKey): number {
  const id = sys[key];
  if (!id) throw new GlError(`The chart of accounts has no account for "${key}". Restore it before posting.`, 409);
  return id;
}

// Amounts are added up in whole thousandths (thousandths() in
// lib/moneyPrecision.ts; 0.5.57: the rial's baisa. Before, whole cents,
// which turned 12.345 OMR into 12.35).
const money = (th: number) => th / 1000;

// A depreciating inventory item bought on a purchase order, with the
// equipment account its cost sits in (0.5.84, A7). openedWithCost: the
// opening entry already brought its cost into the books (its purchase
// wasn't in the ledger then).
export type PoAsset = { accountId: number; cost: string; currency: string; openedWithCost: boolean };

// Where a purchase's cost goes (0.5.84, A7; the user: an asset's cost goes
// on the balance sheet, not to expenses). Each depreciating asset bought on
// the order takes its cost into its equipment account, in order, up to the
// purchase's amount; the rest goes to Materials and components used, as
// every purchase did before (0.5.50). An asset whose cost the opening entry
// already brought in takes Retained earnings instead: the opening put it on
// the balance sheet against Retained earnings, and this offsets that. Asset
// costs in another currency can't be compared, so then the whole purchase
// goes to the first asset's account.
export function purchaseDebits(amountTh: number, currency: string, assets: PoAsset[] | undefined, sys: SystemAccounts): { accountId: number; th: number }[] {
  const list = assets ?? [];
  const target = (a: PoAsset) => (a.openedWithCost ? account(sys, "retained_earnings") : a.accountId);
  if (amountTh <= 0) return [];
  if (list.length === 0) return [{ accountId: account(sys, "materials_expense"), th: amountTh }];
  const same = list.filter((a) => a.currency.trim().toUpperCase() === currency.trim().toUpperCase());
  if (same.length === 0) return [{ accountId: target(list[0]), th: amountTh }];
  const out = new Map<number, number>();
  let left = amountTh;
  for (const a of same) {
    if (left <= 0) break;
    const th = Math.min(left, Math.max(0, thousandths(a.cost)));
    if (th <= 0) continue;
    out.set(target(a), (out.get(target(a)) ?? 0) + th);
    left -= th;
  }
  if (left > 0) {
    const materials = account(sys, "materials_expense");
    out.set(materials, (out.get(materials) ?? 0) + left);
  }
  return [...out].map(([accountId, th]) => ({ accountId, th }));
}

// An accounting_transactions row, with what posting it needs to know.
export type TransactionSource = {
  id: number;
  date: string;
  description: string;
  category: string;
  amount: string;
  currency: string;
  type: "income" | "expense";
  status: string;
  taxable: boolean;
  vat_amount: string | null;
  gl_account_id: number | null;
  // Where its category is mapped (gl_category_map, 0.5.47), for a row with
  // no account of its own.
  mapped_gl_account_id?: number | null;
  payroll_run_id: number | null;
  purchase_order_id: number | null;
  department_id: number | null;
  project_id: number | null;
  team_id: number | null;
  // The ledger account of the bank or cash account it was paid from or into.
  bank_gl_account_id: number | null;
  // Rows a customer invoice or a vendor invoice posted: those documents post
  // them, with receivables and payables (slice 2, part 2).
  from_invoice: boolean;
  from_vendor_invoice: boolean;
  // 0.5.69: a payment towards this customer invoice (A4 part 1). It clears
  // receivables instead of earning income: the invoice earned it when sent.
  // 0.5.81: its row holds the part before VAT and the VAT apart; both clear
  // receivables (the invoice booked its Output VAT when sent).
  customer_invoice_id?: number | null;
  // 0.5.84 (A7): depreciating assets bought on its purchase order.
  po_assets?: PoAsset[];
  // 0.5.93 (payroll): a row a released payroll batch made; the batch's own
  // entries post its money (salaries, social insurance, the payment).
  from_payroll_batch?: boolean;
};

// An income or expense transaction, once approved:
// - expense: debit its account (and Input VAT), credit the bank or cash
//   account it was paid from (else Bank — main);
// - income: debit the bank or cash account, credit its account (and Output
//   VAT).
// The amount is before VAT (the app adds VAT on top: vat_amount = amount ×
// rate), so the bank side is amount + VAT. Its account is the one chosen on
// the form; a payroll salary posts to Salaries and wages; a purchase-order
// expense to Materials and components used (0.5.50; inventory before); a
// row with none to where its category is mapped
// (0.5.47), else Suspense, for the accountant to clear. Pending, rejected
// and deleted rows have no entry.
export function transactionEntries(t: TransactionSource | null, sys: SystemAccounts): DesiredEntry[] {
  if (!t || t.status !== "approved" || t.from_invoice || t.from_vendor_invoice || t.from_payroll_batch) return [];
  const net = thousandths(t.amount);
  if (net <= 0) return [];
  const vat = t.taxable ? Math.max(0, thousandths(t.vat_amount)) : 0;
  const tags = { departmentId: t.department_id, projectId: t.project_id, teamId: t.team_id };

  let counter: number;
  let note = t.category;
  // 0.5.84 (A7): a purchase order's cost, split between its assets'
  // equipment accounts and Materials and components used.
  let purchase: { accountId: number; th: number }[] | null = null;
  if (t.customer_invoice_id) {
    counter = account(sys, "receivables");
    note = "";
  } else if (t.payroll_run_id !== null) counter = account(sys, "salaries_expense");
  else if (t.gl_account_id !== null) counter = t.gl_account_id;
  // 0.5.50: purchases are expensed when bought (the user's choice), not
  // held as stock, until inventory usage is tracked.
  else if (t.purchase_order_id !== null && t.type === "expense") {
    counter = account(sys, "materials_expense");
    purchase = purchaseDebits(net, t.currency, t.po_assets, sys);
  } else if (t.mapped_gl_account_id) counter = t.mapped_gl_account_id;
  else {
    counter = account(sys, "suspense");
    note = `No ledger account chosen${t.category ? ` (category: ${t.category})` : ""}`;
  }
  const bank = t.bank_gl_account_id ?? account(sys, "bank_default");

  const lines: GlPostLine[] =
    t.type === "expense"
      ? [
          ...(purchase ?? [{ accountId: counter, th: net }]).map((d) => ({ accountId: d.accountId, description: note, debit: money(d.th), credit: 0, ...tags })),
          ...(vat > 0 ? [{ accountId: account(sys, "vat_input"), description: "Input VAT", debit: money(vat), credit: 0, ...tags }] : []),
          { accountId: bank, description: "", debit: 0, credit: money(net + vat), ...tags },
        ]
      : t.customer_invoice_id
        ? [
            { accountId: bank, description: "", debit: money(net + vat), credit: 0, ...tags },
            { accountId: counter, description: note, debit: 0, credit: money(net + vat), ...tags },
          ]
        : [
            { accountId: bank, description: "", debit: money(net + vat), credit: 0, ...tags },
            { accountId: counter, description: note, debit: 0, credit: money(net), ...tags },
            ...(vat > 0 ? [{ accountId: account(sys, "vat_output"), description: "Output VAT", debit: 0, credit: money(vat), ...tags }] : []),
          ];

  const fallback = t.type === "income" ? "Income" : "Expense";
  return [{ event: "posted", date: t.date, description: t.description || t.category || fallback, currency: t.currency, lines }];
}

// A posted entry as the journal holds it, for comparing with what the source
// implies now.
export type LiveEntry = {
  id: number;
  event: string;
  date: string;
  currency: string;
  lines: {
    accountId: number;
    debit: string | number;
    credit: string | number;
    departmentId: number | null;
    projectId: number | null;
    teamId: number | null;
  }[];
};

type Tagged = { departmentId?: number | null; projectId?: number | null; teamId?: number | null };

// A cost-center tag the record no longer has still matches (0.5.47): deleting
// a Department, Project or Team clears it on the record, and posted lines
// keep the tag they were posted with (db/schema.sql's gl_journal_lines)
// rather than being reversed and re-posted, which a closed month would
// refuse. A tag changed to another one is a change.
const tagMatches = (live: number | null | undefined, want: number | null | undefined) =>
  want === null || want === undefined || live === want;
const tagCount = (l: Tagged) => [l.departmentId, l.projectId, l.teamId].filter((t) => t !== null && t !== undefined).length;

// Whether a posted entry already says what the source implies: the same
// date, currency, accounts, amounts and cost-center tags. Descriptions are
// left out, so retyping a description doesn't reverse and re-post.
export function sameEntry(live: LiveEntry, desired: DesiredEntry): boolean {
  if (live.date !== desired.date || live.currency !== desired.currency) return false;
  if (live.lines.length !== desired.lines.length) return false;
  const left = [...live.lines];
  // The most specific lines first, so a tag-less one can't take a line a
  // tagged one needs.
  const wanted = [...desired.lines].sort((a, b) => tagCount(b) - tagCount(a));
  for (const d of wanted) {
    const i = left.findIndex(
      (l) =>
        l.accountId === d.accountId &&
        thousandths(l.debit) === thousandths(d.debit) &&
        thousandths(l.credit) === thousandths(d.credit) &&
        tagMatches(l.departmentId, d.departmentId) &&
        tagMatches(l.projectId, d.projectId) &&
        tagMatches(l.teamId, d.teamId)
    );
    if (i < 0) return false;
    left.splice(i, 1);
  }
  return true;
}

// ---- Slice 2 part 2 (0.5.46): the documents. ----

type Tags = { departmentId: number | null; projectId: number | null; teamId: number | null };

const NO_TAGS: Tags = { departmentId: null, projectId: null, teamId: null };

function twoLines(
  debit: number,
  credit: number,
  amountCents: number,
  tags: Tags,
  notes: { debit?: string; credit?: string } = {}
): GlPostLine[] {
  return [
    { accountId: debit, description: notes.debit ?? "", debit: money(amountCents), credit: 0, ...tags },
    { accountId: credit, description: notes.credit ?? "", debit: 0, credit: money(amountCents), ...tags },
  ];
}

// A customer invoice (issued_invoices), with what posting it needs.
export type InvoiceSource = {
  id: number;
  invoice_number: string;
  customer_name: string;
  date: string;
  currency: string;
  status: string; // draft | sent | paid
  total: string; // the total due: its lines plus their VAT (0.5.72)
  // 0.5.72 (A6 part 1): its lines' VAT, credited to Output VAT.
  vat?: string;
  gl_account_id: number | null; // the income account chosen on the form
  project_id: number | null;
  team_id: number | null;
  // When it was paid: the date of the ledger row Mark paid created, else the
  // day it was marked paid.
  paid_date: string | null;
  paid_bank_gl_account_id: number | null;
  // 0.5.69: paid through payments (A4 part 1), which post themselves.
  has_payments?: boolean;
};

// Accrual basis (the user's choice, 2026-11-28): revenue counts when the
// invoice is issued, not when it's paid.
// - sent (and still once paid): receivables against its income account,
//   on the invoice's date;
// - paid: the bank against receivables, on the day it was paid.
// A draft posts nothing. No income account chosen: Suspense.
export function invoiceEntries(inv: InvoiceSource | null, sys: SystemAccounts): DesiredEntry[] {
  if (!inv || (inv.status !== "sent" && inv.status !== "paid")) return [];
  const total = thousandths(inv.total);
  if (total <= 0) return [];
  const tags: Tags = { departmentId: null, projectId: inv.project_id, teamId: inv.team_id };
  const label = `${inv.invoice_number} — ${inv.customer_name}`;
  const receivables = account(sys, "receivables");
  const revenue = inv.gl_account_id ?? account(sys, "suspense");
  const revenueNote = inv.gl_account_id === null ? "No income account chosen" : "";
  // 0.5.72: with VAT, receivables get the total due, revenue the part
  // before VAT, and Output VAT the rest.
  const vat = Math.min(Math.max(0, thousandths(inv.vat ?? 0)), total);
  const sentLines: GlPostLine[] =
    vat > 0
      ? [
          { accountId: receivables, description: "", debit: money(total), credit: 0, ...tags },
          { accountId: revenue, description: revenueNote, debit: 0, credit: money(total - vat), ...tags },
          { accountId: account(sys, "vat_output"), description: "Output VAT", debit: 0, credit: money(vat), ...tags },
        ]
      : twoLines(receivables, revenue, total, tags, revenueNote ? { credit: revenueNote } : {});
  const out: DesiredEntry[] = [
    {
      event: "sent",
      date: inv.date,
      description: label,
      currency: inv.currency,
      lines: sentLines,
    },
  ];
  // Paid the old way (one "Mark paid" before 0.5.69): the payment posts
  // here. Paid through payments: each one posts itself.
  if (inv.status === "paid" && !inv.has_payments) {
    const bank = inv.paid_bank_gl_account_id ?? account(sys, "bank_default");
    out.push({
      event: "paid",
      date: inv.paid_date ?? inv.date,
      description: `${label}: paid`,
      currency: inv.currency,
      lines: twoLines(bank, receivables, total, tags),
    });
  }
  return out;
}

// A vendor invoice on a purchase order (vendor_invoices).
export type VendorInvoiceSource = {
  id: number;
  invoice_number: string;
  date: string;
  amount: string; // before VAT
  // 0.5.74 (A6 part 3): its VAT, debited to Input VAT.
  vat_amount?: string;
  currency: string;
  po_id: number;
  product_name: string;
  vendor_name: string;
  department_id: number | null;
  project_id: number | null;
  team_id: number | null;
  // 0.5.84 (A7): depreciating assets bought on its purchase order.
  po_assets?: PoAsset[];
  // 0.5.90 (A2): a staff member's bill posts once approved.
  status?: string;
};

// Recorded: what was bought goes to inventory (Raw materials and
// components), owed to the vendor in payables, on the invoice's date.
// 0.5.84 (A7): a depreciating asset's cost goes to its equipment account
// instead (purchaseDebits).
// 0.5.74: its VAT goes to Input VAT, and payables get the total owed.
export function vendorInvoiceEntries(v: VendorInvoiceSource | null, sys: SystemAccounts): DesiredEntry[] {
  if (!v || (v.status !== undefined && v.status !== "approved")) return [];
  const amount = thousandths(v.amount);
  if (amount <= 0) return [];
  const vat = Math.max(0, thousandths(v.vat_amount ?? 0));
  const tags: Tags = { departmentId: v.department_id, projectId: v.project_id, teamId: v.team_id };
  const description = `${v.product_name} (PO #${v.po_id}, ${v.vendor_name})${v.invoice_number ? `: invoice ${v.invoice_number}` : ""}`;
  return [
    {
      event: "recorded",
      date: v.date,
      description,
      currency: v.currency,
      // Expensed when bought (0.5.50, the user's choice), not held as
      // stock, until inventory usage is tracked.
      lines: [
        ...purchaseDebits(amount, v.currency, v.po_assets, sys).map((d) => ({ accountId: d.accountId, description: "", debit: money(d.th), credit: 0, ...tags })),
        ...(vat > 0 ? [{ accountId: account(sys, "vat_input"), description: "Input VAT", debit: money(vat), credit: 0, ...tags }] : []),
        { accountId: account(sys, "payables"), description: "", debit: 0, credit: money(amount + vat), ...tags },
      ],
    },
  ];
}

// A payment against a vendor invoice (vendor_payments), in the invoice's
// currency.
export type VendorPaymentSource = {
  id: number;
  date: string;
  amount: string;
  currency: string;
  invoice_number: string;
  po_id: number;
  vendor_name: string;
  department_id: number | null;
  project_id: number | null;
  team_id: number | null;
  // 0.5.63: the ledger account of the bank or cash account it was paid
  // from; none = Bank — main.
  bank_gl_account_id?: number | null;
};

// Paid: payables against the bank it was paid from (Bank — main when none
// was chosen), on the payment's date.
export function vendorPaymentEntries(p: VendorPaymentSource | null, sys: SystemAccounts): DesiredEntry[] {
  if (!p) return [];
  const amount = thousandths(p.amount);
  if (amount <= 0) return [];
  const tags: Tags = { departmentId: p.department_id, projectId: p.project_id, teamId: p.team_id };
  return [
    {
      event: "paid",
      date: p.date,
      description: `Payment to ${p.vendor_name} (PO #${p.po_id}${p.invoice_number ? `, invoice ${p.invoice_number}` : ""})`,
      currency: p.currency,
      lines: twoLines(account(sys, "payables"), p.bank_gl_account_id ?? account(sys, "bank_default"), amount, tags),
    },
  ];
}

// A capital ledger entry (capital_entries): money put into SeaGuard.
export type CapitalEntrySource = {
  id: number;
  source: string; // owner | loan | investor | government | grant | other
  amount: string;
  currency: string;
  date: string;
  description: string;
  // When an investment created it: equity or a loan.
  investment_type: string | null;
  // 0.5.64: the ledger account of the bank or cash account it came into;
  // none = Bank — main.
  bank_gl_account_id?: number | null;
};

const CAPITAL_LABELS: Record<string, string> = {
  owner: "Owner contribution",
  loan: "Loan",
  investor: "Investment",
  government: "Government support",
  grant: "Grant",
  other: "Capital",
};

// The bank against where the money came from:
// - an owner's money: Owner contributions;
// - a loan: Bank loans;
// - an investor's: Share capital for equity, Investor loans for a loan;
// - government support or a grant: Government grants and support (income);
// - anything else, or an investor's money with no investment record:
//   Suspense, for the accountant to place.
// A negative amount (money taken back out) posts the other way round.
export function capitalEntryEntries(c: CapitalEntrySource | null, sys: SystemAccounts): DesiredEntry[] {
  if (!c) return [];
  const signed = thousandths(c.amount);
  if (signed === 0) return [];
  let counter: number;
  let note = "";
  if (c.source === "owner") counter = account(sys, "owner_contributions");
  else if (c.source === "loan") counter = account(sys, "bank_loans");
  else if (c.source === "investor" && c.investment_type === "equity") counter = account(sys, "share_capital");
  else if (c.source === "investor" && c.investment_type === "loan") counter = account(sys, "investor_loans");
  else if (c.source === "government" || c.source === "grant") counter = account(sys, "government_grants");
  else {
    counter = account(sys, "suspense");
    note = c.source === "investor" ? "Investor money with no investment record: equity or a loan?" : "Capital from another source: to be placed";
  }
  const bank = c.bank_gl_account_id ?? account(sys, "bank_default");
  const amount = Math.abs(signed);
  const lines =
    signed > 0 ? twoLines(bank, counter, amount, NO_TAGS, { credit: note }) : twoLines(counter, bank, amount, NO_TAGS, { debit: note });
  return [
    {
      event: "received",
      date: c.date,
      description: c.description || CAPITAL_LABELS[c.source] || "Capital",
      currency: c.currency,
      lines,
    },
  ];
}

// A payout to an investor (investment_payouts).
export type PayoutSource = {
  id: number;
  amount: string;
  currency: string;
  date: string;
  investment_type: string; // equity | loan
  investor_name: string;
  // 0.5.64: the ledger account of the bank or cash account it was paid
  // from; none = Bank — main.
  bank_gl_account_id?: number | null;
};

// Repaying a loan reduces Investor loans; paying out on equity is a
// distribution. Against the bank. All of a loan payout is taken as
// principal: the app records no interest split yet.
export function payoutEntries(p: PayoutSource | null, sys: SystemAccounts): DesiredEntry[] {
  if (!p) return [];
  const amount = thousandths(p.amount);
  if (amount <= 0) return [];
  // A loan's payouts are its interest, an expense (the user, 2026-12-01),
  // not repayments of the loan itself; equity's are distributions.
  const loan = p.investment_type === "loan";
  const counter = loan ? account(sys, "interest_expense") : account(sys, "distributions");
  return [
    {
      event: "paid",
      date: p.date,
      description: loan ? `Interest to ${p.investor_name}` : `Payout to ${p.investor_name}`,
      currency: p.currency,
      lines: twoLines(counter, p.bank_gl_account_id ?? account(sys, "bank_default"), amount, NO_TAGS),
    },
  ];
}
