"use client";

import { useCallback, useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import ConfirmModal from "@/components/ConfirmModal";
import InvoiceFormModal from "@/components/accounting/InvoiceFormModal";
import type { CustomerRow } from "@/lib/customers";
import type { InvoiceLineItemRow, IssuedInvoiceRow } from "@/lib/invoices";
import type { PaginatedResult } from "@/lib/pagination";
import type { ProjectWithTeams } from "@/lib/projects";
import { INVOICE_STATUS_BADGE_CLASS, INVOICE_STATUS_LABELS, invoiceBalance, isInvoiceOverdue } from "@/lib/invoicesDisplay";
import { moneyStep } from "@/lib/moneyPrecision";
import { useSaveKey } from "@/components/useSaveKey";
import { formatMoney } from "@/lib/procurementDisplay";
import { toMuscatDateInput } from "@/lib/time";
import { HudFrame } from "@/components/hud/HudFrame";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import { AnimatePresence } from "motion/react";
import type { BankAccountOption } from "@/lib/financialAccounts";
import ModalShell from "@/components/ModalShell";
import BankAccountSelect, { bankAccountIdOf } from "@/components/accounting/BankAccountSelect";
import { FormError } from "@/components/FormError";
import BusyLabel from "@/components/hud/BusyLabel";

// The toast each row action ends with.
const INVOICE_ACTION_DONE = {
  "mark-sent": "Invoice marked sent",
  "mark-paid": "Invoice marked paid",
  email: "Invoice emailed",
} as const;

export default function InvoicesClient({
  initial,
  bankAccounts,
  customers,
  projects,
  isAdmin,
}: {
  initial: PaginatedResult<IssuedInvoiceRow>;
  // 0.5.63: Mark paid asks which bank or cash account it was paid into, when
  // there's one in the invoice's currency.
  bankAccounts: BankAccountOption[];
  // Full, unpaginated list — the "add a customer first" empty-state check
  // and the New/Edit Invoice modal's customer picker both need every
  // customer, not just whatever page the Customers sub-tab happens to be on.
  customers: CustomerRow[];
  // v4 per-record narrowing — feeds the New Invoice modal's Team/Project picker.
  projects: ProjectWithTeams[];
  isAdmin: boolean;
}) {
  const router = useAppRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<{ invoice: IssuedInvoiceRow; lineItems: InvoiceLineItemRow[] } | null>(null);
  const [deleting, setDeleting] = useState<IssuedInvoiceRow | null>(null);
  const [working, setWorking] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [payingInvoice, setPayingInvoice] = useState<IssuedInvoiceRow | null>(null);
  // 0.5.69 (A4 part 1): a payment of part or all of what's due.
  const [recording, setRecording] = useState<IssuedInvoiceRow | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payDate, setPayDate] = useState(toMuscatDateInput(new Date()));
  const [payInto, setPayInto] = useState("");
  const [payNote, setPayNote] = useState("");
  const [recordError, setRecordError] = useState<string | null>(null);
  const [recordSaving, setRecordSaving] = useState(false);
  const saveKey = useSaveKey();
  const [paidInto, setPaidInto] = useState("");
  const [payError, setPayError] = useState<string | null>(null);
  const todayKey = toMuscatDateInput(new Date());

  const fetchPage = useCallback(async (page: number, pageSize: number) => {
    const res = await fetch(`/api/invoices?page=${page}&pageSize=${pageSize}`);
    if (!res.ok) throw new Error("fetch failed");
    const data = await res.json();
    return { rows: data.invoices as IssuedInvoiceRow[], total: data.total as number };
  }, []);

  const {
    pageItems,
    page,
    setPage,
    totalPages,
    totalCount,
    loading,
    error: pageError,
  } = useServerPagination(initial, fetchPage);

  async function loadForEdit(invoice: IssuedInvoiceRow) {
    setError(null);
    let res: Response;
    try {
      res = await fetch(`/api/invoices/${invoice.id}`);
    } catch {
      setError("Network error — check your connection and try again.");
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error ?? "Failed to load invoice");
      return;
    }
    setEditing({ invoice: data.invoice, lineItems: data.lineItems });
  }

  // `body` is Mark paid's choice of account; the dialog shows `report`'s
  // errors when it's open, the list shows them otherwise.
  async function handleAction(
    invoice: IssuedInvoiceRow,
    action: "mark-sent" | "mark-paid" | "email",
    body?: { financialAccountId: number | null },
    report: (message: string) => void = setError
  ): Promise<boolean> {
    setWorking(invoice.id);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${invoice.id}/${action}`, {
        method: "POST",
        ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        report(data.error ?? "Action failed");
        return false;
      }
      router.refresh(INVOICE_ACTION_DONE[action]);
      return true;
    } catch {
      report("Network error — check your connection and try again.");
      return false;
    } finally {
      setWorking(null);
    }
  }

  // Mark paid: straight away when no bank or cash account is in the
  // invoice's currency (it goes to Bank — main), else ask which one.
  function startMarkPaid(invoice: IssuedInvoiceRow) {
    const code = invoice.currency.toUpperCase();
    if (!bankAccounts.some((a) => a.currency.toUpperCase() === code)) {
      void handleAction(invoice, "mark-paid");
      return;
    }
    setPaidInto("");
    setPayError(null);
    setPayingInvoice(invoice);
  }

  function startRecordPayment(invoice: IssuedInvoiceRow) {
    // A fresh key per opening: the dialog is reused for every invoice.
    saveKey.reset();
    setPayAmount(String(invoiceBalance(invoice).due));
    setPayDate(toMuscatDateInput(new Date()));
    setPayInto("");
    setPayNote("");
    setRecordError(null);
    setRecording(invoice);
  }

  async function confirmRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!recording) return;
    const amount = Number(payAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setRecordError("Enter a positive amount");
      return;
    }
    setRecordSaving(true);
    setRecordError(null);
    try {
      const res = await saveKey.post(`/api/invoices/${recording.id}/payments`, {
        amount,
        date: payDate,
        financialAccountId: bankAccountIdOf(payInto),
        note: payNote.trim(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRecordError(data.error ?? "Failed to record the payment");
        return;
      }
      setRecording(null);
      router.refresh("Payment recorded");
    } catch {
      setRecordError("Network error — check your connection and try again.");
    } finally {
      setRecordSaving(false);
    }
  }

  async function confirmMarkPaid(e: React.FormEvent) {
    e.preventDefault();
    if (!payingInvoice) return;
    setPayError(null);
    const ok = await handleAction(payingInvoice, "mark-paid", { financialAccountId: bankAccountIdOf(paidInto) }, setPayError);
    if (ok) setPayingInvoice(null);
  }

  async function handleDelete() {
    if (!deleting) return;
    setWorking(deleting.id);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${deleting.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to delete invoice");
        return;
      }
      setDeleting(null);
      router.refresh("Invoice deleted", "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(null);
    }
  }

  return (
    <div>
      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-4">{error}</p>}

      {isAdmin && (
        <div className="flex justify-end mb-4">
          <span className="btn-glow inline-block">
            <button
              onClick={() => setShowCreate(true)}
              disabled={customers.length === 0}
              className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              + New Invoice
            </button>
          </span>
        </div>
      )}

      {isAdmin && customers.length === 0 && (
        <p className="text-xs text-black/50 dark:text-white/50 mb-4">Add a customer first, from the Customers sub-tab.</p>
      )}

      {pageError && <p className="text-sm text-red-600 dark:text-red-400 mb-4">{pageError}</p>}

      {totalCount === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No invoices yet.</p>
      ) : (
        <div className="space-y-2">
          {pageItems.map((inv) => {
            const overdue = isInvoiceOverdue(inv.status, inv.due_date, todayKey);
            const balance = invoiceBalance(inv);
            const partlyPaid = inv.status !== "paid" && balance.paid > 0;
            // 0.5.69: an invoice with payments can't be edited or deleted.
            const canEdit = inv.status !== "paid" && balance.paid === 0;
            return (
              <HudFrame
                key={inv.id}
                corners="tl-br"
                className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span
                      className={`shrink-0 inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 ${INVOICE_STATUS_BADGE_CLASS[inv.status]}`}
                    >
                      {INVOICE_STATUS_LABELS[inv.status]}
                    </span>
                    {overdue && (
                      <span className="shrink-0 inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 bg-red-500/10 dark:bg-red-500/20 text-red-700 dark:text-red-300">
                        Overdue
                      </span>
                    )}
                    <span className="min-w-0 truncate text-sm font-medium">
                      {inv.invoice_number} — {inv.customer_name}
                    </span>
                  </div>
                  <div className="text-xs text-black/50 dark:text-white/50 truncate">
                    {inv.date}
                    {inv.due_date ? ` · due ${inv.due_date}` : ""}
                    {partlyPaid ? ` · paid ${formatMoney(balance.paid, inv.currency)}, ${formatMoney(balance.due, inv.currency)} still due` : ""}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <span className="text-sm font-medium">{formatMoney(inv.total, inv.currency)}</span>
                  <a
                    href={`/api/invoices/${inv.id}/pdf`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-accent hover:underline"
                  >
                    PDF
                  </a>
                  {isAdmin && inv.status !== "paid" && (
                    <button
                      onClick={() => handleAction(inv, "email")}
                      disabled={working === inv.id}
                      className="text-xs text-accent hover:underline disabled:opacity-50"
                    >
                      Email
                    </button>
                  )}
                  {isAdmin && inv.status === "draft" && (
                    <button
                      onClick={() => handleAction(inv, "mark-sent")}
                      disabled={working === inv.id}
                      className="text-xs text-accent hover:underline disabled:opacity-50"
                    >
                      Mark sent
                    </button>
                  )}
                  {isAdmin && inv.status !== "paid" && (
                    <button
                      onClick={() => startRecordPayment(inv)}
                      disabled={working === inv.id}
                      className="text-xs text-green-600 dark:text-green-400 hover:underline disabled:opacity-50"
                    >
                      Record payment
                    </button>
                  )}
                  {isAdmin && inv.status !== "paid" && (
                    <button
                      onClick={() => startMarkPaid(inv)}
                      disabled={working === inv.id}
                      className="text-xs text-green-600 dark:text-green-400 hover:underline disabled:opacity-50"
                    >
                      Mark paid
                    </button>
                  )}
                  {isAdmin && canEdit && (
                    <button onClick={() => loadForEdit(inv)} className="text-xs text-accent hover:underline">
                      Edit
                    </button>
                  )}
                  {isAdmin && canEdit && (
                    <button onClick={() => setDeleting(inv)} className="text-xs text-red-600 dark:text-red-400 hover:underline">
                      Delete
                    </button>
                  )}
                </div>
              </HudFrame>
            );
          })}
        </div>
      )}
      <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />

      <AnimatePresence>
        {isAdmin && recording && (
          <ModalShell onClose={() => setRecording(null)} onSubmit={confirmRecordPayment}>
            <div className="flex items-center justify-between">
              <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Record payment</h2>
              <button
                type="button"
                onClick={() => setRecording(null)}
                className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
              >
                ✕
              </button>
            </div>
            <p className="text-sm text-black/60 dark:text-white/60">
              {recording.invoice_number} · {formatMoney(invoiceBalance(recording).due, recording.currency)} still due of{" "}
              {formatMoney(recording.total, recording.currency)}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-sm font-medium">Amount ({recording.currency})</label>
                <input
                  type="number"
                  min={0}
                  step={moneyStep(recording.currency)}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  required
                  className="w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium">Date</label>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent dark:[color-scheme:dark]"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">Paid into</label>
              <BankAccountSelect
                accounts={bankAccounts}
                currency={recording.currency}
                value={payInto}
                onChange={setPayInto}
                className="w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">Note (optional)</label>
              <input
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                maxLength={120}
                placeholder="e.g. Bank transfer, ref 4471"
                className="w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>
            <FormError message={recordError} />
            <div className="flex justify-end gap-2 pt-2">
              <span className="btn-glow inline-block">
                <button
                  type="button"
                  onClick={() => setRecording(null)}
                  className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5"
                >
                  Cancel
                </button>
              </span>
              <span className="btn-glow inline-block">
                <button
                  type="submit"
                  disabled={recordSaving}
                  className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
                >
                  <BusyLabel busy={recordSaving} label="Saving…">
                    Record payment
                  </BusyLabel>
                </button>
              </span>
            </div>
          </ModalShell>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {isAdmin && payingInvoice && (
          <ModalShell onClose={() => setPayingInvoice(null)} onSubmit={confirmMarkPaid}>
            <div className="flex items-center justify-between">
              <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Mark paid</h2>
              <button
                type="button"
                onClick={() => setPayingInvoice(null)}
                className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
              >
                ✕
              </button>
            </div>
            <p className="text-sm text-black/60 dark:text-white/60">
              {payingInvoice.invoice_number} · records the {formatMoney(invoiceBalance(payingInvoice).due, payingInvoice.currency)} still
              due as one payment, dated today
            </p>
            <div className="space-y-1">
              <label className="text-sm font-medium">Paid into</label>
              <BankAccountSelect
                accounts={bankAccounts}
                currency={payingInvoice.currency}
                value={paidInto}
                onChange={setPaidInto}
                className="w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>
            <FormError message={payError} />
            <div className="flex justify-end gap-2 pt-2">
              <span className="btn-glow inline-block">
                <button
                  type="button"
                  onClick={() => setPayingInvoice(null)}
                  className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5"
                >
                  Cancel
                </button>
              </span>
              <span className="btn-glow inline-block">
                <button
                  type="submit"
                  disabled={working === payingInvoice.id}
                  className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
                >
                  <BusyLabel busy={working === payingInvoice.id} label="Saving…">
                    Mark paid
                  </BusyLabel>
                </button>
              </span>
            </div>
          </ModalShell>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {isAdmin && showCreate && (
          <InvoiceFormModal
            customers={customers}
            projects={projects}
            onClose={() => setShowCreate(false)}
            onSaved={() => {
              setShowCreate(false);
              router.refresh("Invoice created");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {isAdmin && editing && (
          <InvoiceFormModal
            invoice={editing.invoice}
            lineItems={editing.lineItems}
            customers={customers}
            projects={projects}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              router.refresh("Invoice saved");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deleting && (
          <ConfirmModal
            title="Delete invoice"
            message={`Delete "${deleting.invoice_number}"?`}
            confirmLabel="Delete"
            loading={working === deleting.id}
            error={error}
            onConfirm={handleDelete}
            onCancel={() => setDeleting(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
