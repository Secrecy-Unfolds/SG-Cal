"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import { HudFrame } from "@/components/hud/HudFrame";
import ConfirmModal from "@/components/ConfirmModal";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useAppRouter } from "@/components/useAppRouter";
import CrmQuoteFormModal from "@/components/sales/CrmQuoteFormModal";
import type { CrmQuoteItemRow, CrmQuoteRow } from "@/lib/crmQuotes";
import { CRM_QUOTE_STATUS_BADGE, CRM_QUOTE_STATUS_LABELS, quoteShownStatus } from "@/lib/crmDisplay";
import { formatAmount } from "@/lib/moneyPrecision";
import { formatDateOnly } from "@/lib/procurementDisplay";

type Confirming = { kind: "send" | "accept" | "delete"; quote: CrmQuoteRow } | null;

// An opportunity's quotations (0.5.117, Customer Relations item 5): every
// version, newest first, with what can be done to each.
export default function CrmQuotesCard({
  opportunity,
  quotes,
  items,
  today,
  canEdit,
}: {
  opportunity: { id: number; name: string; currency: string; stage: string };
  quotes: CrmQuoteRow[];
  items: CrmQuoteItemRow[];
  today: string;
  canEdit: boolean;
}) {
  const router = useAppRouter();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CrmQuoteRow | null>(null);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [rejecting, setRejecting] = useState<CrmQuoteRow | null>(null);
  const [reason, setReason] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const latest = quotes[0];
  const itemsOf = (q: CrmQuoteRow | undefined) => (q ? items.filter((i) => i.quote_id === q.id) : []);
  const accepted = quotes.find((q) => q.status === "accepted");

  async function act(q: CrmQuoteRow, action: "send" | "accept" | "reject", extra: Record<string, string> = {}): Promise<boolean> {
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/quotes/${q.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "That didn't work");
        return false;
      }
      router.refresh(
        action === "send" ? `${q.quote_number} marked sent` : action === "accept" ? `${q.quote_number} accepted: draft sales order made` : `${q.quote_number} marked rejected`,
        action === "reject" ? "neutral" : "success"
      );
      return true;
    } catch {
      setError("Network error — check your connection and try again.");
      return false;
    } finally {
      setWorking(false);
    }
  }

  async function remove(q: CrmQuoteRow): Promise<boolean> {
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/quotes/${q.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't delete it");
        return false;
      }
      router.refresh(`${q.quote_number} deleted`, "neutral");
      return true;
    } catch {
      setError("Network error — check your connection and try again.");
      return false;
    } finally {
      setWorking(false);
    }
  }

  return (
    <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5 mt-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide">Quotations ({quotes.length})</h2>
        {canEdit && !accepted && (
          <button type="button" onClick={() => setCreating(true)} className="text-sm text-accent dark:text-blue-300 hover:underline">
            {latest ? "+ New version" : "+ New quotation"}
          </button>
        )}
      </div>
      {error && !confirming && !rejecting && <p className="text-sm text-red-600 dark:text-red-400 mb-2">{error}</p>}

      {quotes.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">None yet.</p>
      ) : (
        <ul className="divide-y divide-black/5 dark:divide-white/10">
          {quotes.map((q) => {
            const shown = quoteShownStatus(q.status, q.valid_until, today);
            return (
              <li key={q.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium flex flex-wrap items-center gap-2">
                    {q.quote_number}
                    <span className={`px-2 py-0.5 rounded-full text-xs font-normal ${CRM_QUOTE_STATUS_BADGE[shown]}`}>
                      {CRM_QUOTE_STATUS_LABELS[shown]}
                    </span>
                  </div>
                  <div className="text-xs text-black/50 dark:text-white/50">
                    {formatDateOnly(q.quote_date)}
                    {q.valid_until ? ` · valid until ${formatDateOnly(q.valid_until)}` : ""}
                    {q.decided_by_name && (q.status === "accepted" || q.status === "rejected") ? ` · ${q.status} by ${q.decided_by_name}` : ""}
                  </div>
                  {q.status === "rejected" && q.reject_reason && (
                    <div className="text-xs text-red-700/80 dark:text-red-300/80">Rejected: {q.reject_reason}</div>
                  )}
                  {q.sales_order_id && (
                    <div className="text-xs">
                      Sales order:{" "}
                      <Link href={`/sales/orders/${q.sales_order_id}`} className="text-accent dark:text-blue-300 hover:underline">
                        {q.sales_order_number}
                      </Link>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs shrink-0">
                  <span className="tabular-nums text-sm">
                    {formatAmount(q.total, q.currency)} {q.currency}
                  </span>
                  <a href={`/api/crm/quotes/${q.id}/pdf`} target="_blank" rel="noopener noreferrer" className="text-accent dark:text-blue-300 hover:underline">
                    PDF
                  </a>
                  {canEdit && q.status === "draft" && (
                    <>
                      <button type="button" onClick={() => setEditing(q)} className="text-accent dark:text-blue-300 hover:underline">
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setConfirming({ kind: "send", quote: q });
                        }}
                        className="text-accent dark:text-blue-300 hover:underline"
                      >
                        Mark sent
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setConfirming({ kind: "delete", quote: q });
                        }}
                        className="text-red-600 dark:text-red-400 hover:underline"
                      >
                        Delete
                      </button>
                    </>
                  )}
                  {canEdit && shown === "sent" && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setConfirming({ kind: "accept", quote: q });
                        }}
                        className="text-green-700 dark:text-green-300 hover:underline"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setReason("");
                          setRejecting(q);
                        }}
                        className="text-red-600 dark:text-red-400 hover:underline"
                      >
                        Reject
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <AnimatePresence>
        {(creating || editing) && (
          <CrmQuoteFormModal
            opportunityId={opportunity.id}
            quote={editing ?? undefined}
            items={editing ? itemsOf(editing) : itemsOf(latest)}
            startFrom={editing ? undefined : latest}
            defaultCurrency={opportunity.currency}
            today={today}
            onClose={() => {
              setCreating(false);
              setEditing(null);
            }}
            onSaved={() => {
              const wasEdit = editing !== null;
              setCreating(false);
              setEditing(null);
              router.refresh(wasEdit ? "Quotation saved" : "Quotation drafted");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {confirming && (
          <ConfirmModal
            title={confirming.kind === "send" ? "Mark as sent" : confirming.kind === "accept" ? "Accept quotation" : "Delete quotation"}
            message={
              confirming.kind === "send"
                ? `Mark ${confirming.quote.quote_number} as sent to the customer? It can't be changed after this (make a new version instead). Any older open version becomes Superseded.`
                : confirming.kind === "accept"
                  ? `The customer accepted ${confirming.quote.quote_number}? This makes a draft sales order with its lines (for Admin-level to confirm and invoice), marks "${opportunity.name}" Won at this quotation's value before VAT, and sends the customer to Accounting.`
                  : `Delete the draft ${confirming.quote.quote_number}? This can't be undone.`
            }
            confirmLabel={confirming.kind === "send" ? "Mark sent" : confirming.kind === "accept" ? "Accept" : "Delete"}
            danger={confirming.kind === "delete"}
            loading={working}
            error={error}
            onConfirm={async () => {
              const ok = confirming.kind === "delete" ? await remove(confirming.quote) : await act(confirming.quote, confirming.kind);
              if (ok) setConfirming(null);
            }}
            onCancel={() => setConfirming(null)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {rejecting && (
          <ModalShell
            onClose={() => !working && setRejecting(null)}
            onSubmit={async (e) => {
              e.preventDefault();
              if (await act(rejecting, "reject", { reason })) setRejecting(null);
            }}
            width="max-w-sm"
            layer="z-[60]"
          >
            <h2 className="text-lg font-heading font-semibold uppercase tracking-wide">Mark rejected</h2>
            <p className="text-sm text-black/60 dark:text-white/60">{rejecting.quote_number} was turned down by the customer.</p>
            <div className="space-y-1">
              <label className="text-sm font-medium" htmlFor="reject-reason">
                Why? (optional)
              </label>
              <input
                id="reject-reason"
                className="w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. price too high; asked for a cheaper option"
                maxLength={1000}
                autoFocus
              />
            </div>
            <p className="text-xs text-black/50 dark:text-white/50">The opportunity stays open: make a new version, or move it to Lost.</p>
            <FormError message={error} />
            <div className="flex justify-end gap-2 pt-2">
              <span className="btn-glow inline-block">
                <button
                  type="button"
                  onClick={() => setRejecting(null)}
                  disabled={working}
                  className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5 disabled:opacity-50"
                >
                  Cancel
                </button>
              </span>
              <span className="btn-glow-red inline-block">
                <button type="submit" disabled={working} className="btn-skew px-4 py-2 text-sm font-medium bg-red-600 text-white disabled:opacity-50">
                  <BusyLabel busy={working} label="Saving...">
                    Mark rejected
                  </BusyLabel>
                </button>
              </span>
            </div>
          </ModalShell>
        )}
      </AnimatePresence>
    </HudFrame>
  );
}
