"use client";

import { useCallback, useEffect, useState } from "react";
import { HudFrame } from "@/components/hud/HudFrame";
import { HudLoader } from "@/components/hud/Spinner";
import { formatMoney } from "@/lib/procurementDisplay";
import { STEP_KIND_LABELS } from "@/lib/approvalsDisplay";
import type { ApprovalQueueItem } from "@/lib/approvals";
import type { PaymentRunRow } from "@/lib/paymentRuns";
import type { BatchRow } from "@/lib/payrollBatches";
import Link from "next/link";

// The approvals waiting for you (0.5.88, F6 phase b): approve, or reject
// with a reason. The last approval approves the expense, which then posts.

export default function ApprovalsClient() {
  const [items, setItems] = useState<ApprovalQueueItem[] | null>(null);
  // 0.5.91 (A3): payment runs waiting for release; a link for the accountant.
  const [runs, setRuns] = useState<PaymentRunRow[]>([]);
  const [canPrepareRuns, setCanPrepareRuns] = useState(false);
  // 0.5.93: payroll waiting for this person, and a Payroll link.
  const [payroll, setPayroll] = useState<BatchRow[]>([]);
  const [hasPayroll, setHasPayroll] = useState(false);
  const [comments, setComments] = useState<Record<number, string>>({});
  const [working, setWorking] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/approvals");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Couldn't load your approvals");
      else {
        setItems(data.items);
        setRuns(data.runs ?? []);
        setCanPrepareRuns(!!data.canPrepareRuns);
        setPayroll(data.payroll ?? []);
        setHasPayroll(!!data.hasPayroll);
      }
    } catch {
      setError("Network error — check your connection and try again.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(item: ApprovalQueueItem, decision: "approve" | "reject") {
    setWorking(item.step.id);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/approvals/${item.step.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, comment: comments[item.step.id] ?? "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Couldn't record the decision");
      else {
        const what = item.expense.description || item.expense.category || "The expense";
        setMessage(
          decision === "reject" ? `${what}: rejected` : data.final === "approved" ? `${what}: approved, and it's in the books` : `${what}: approved; it goes to the next approver`
        );
        await load();
      }
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(null);
    }
  }

  if (!items) return error ? <p className="text-sm text-red-600 dark:text-red-400">{error}</p> : <HudLoader label="Loading your approvals" />;

  return (
    <div className="space-y-3">
      {message && <p className="text-sm text-green-700 dark:text-green-400">{message}</p>}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {runs.length > 0 && (
        <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-amber-500/30 rounded-xl p-4 space-y-1 text-sm">
          <div className="font-medium">Payment runs to release</div>
          {runs.map((r) => (
            <div key={r.id} className="text-black/70 dark:text-white/70">
              Run #{r.id}: {r.items} payment{r.items === 1 ? "" : "s"}, {formatMoney(r.total, r.currency)}, paid {r.pay_date} from {r.financial_account_name ?? "—"} (by{" "}
              {r.created_by_username})
            </div>
          ))}
          <Link href="/accounting?tab=payment-runs" className="inline-block text-xs text-accent hover:underline">
            Open Payment runs to release them →
          </Link>
        </HudFrame>
      )}
      {payroll.length > 0 && (
        <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-amber-500/30 rounded-xl p-4 space-y-1 text-sm">
          <div className="font-medium">Payroll waiting for you</div>
          {payroll.map((p) => (
            <div key={p.id} className="text-black/70 dark:text-white/70">
              {p.run_month.slice(0, 7)}: {p.people} people, {p.status === "submitted" ? "to verify" : "to release"} (prepared by {p.prepared_by_username ?? "—"})
            </div>
          ))}
          <Link href="/payroll" className="inline-block text-xs text-accent hover:underline">
            Open Payroll →
          </Link>
        </HudFrame>
      )}
      {hasPayroll && payroll.length === 0 && (
        <Link href="/payroll" className="mr-4 inline-block text-xs text-accent hover:underline">
          Payroll →
        </Link>
      )}
      {canPrepareRuns && (
        <Link href="/accounting?tab=payment-runs" className="inline-block text-xs text-accent hover:underline">
          Prepare payment runs →
        </Link>
      )}
      {items.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No expenses are waiting for your approval.</p>
      ) : (
        items.map((item) => {
          const e = item.expense;
          const total = parseFloat(e.amount) + (e.taxable && e.vat_amount ? parseFloat(e.vat_amount) : 0);
          return (
            <HudFrame key={item.step.id} corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4 space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="font-medium">{e.description || e.category || "Expense"}</div>
                <div className="tabular-nums font-medium">{formatMoney(total, e.currency)}</div>
              </div>
              <div className="text-xs text-black/50 dark:text-white/50">
                Expense · {e.date}
                {e.category ? ` · ${e.category}` : ""}
                {e.taxable && e.vat_amount ? ` · ${formatMoney(e.amount, e.currency)} + VAT ${formatMoney(e.vat_amount, e.currency)}` : ""} · entered by{" "}
                {e.created_by_username ?? "someone"} · step {item.step.step_no}: {STEP_KIND_LABELS[item.step.kind]}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className="flex-1 min-w-[12rem] rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-1.5 text-sm"
                  placeholder="Comment (needed to reject)"
                  value={comments[item.step.id] ?? ""}
                  maxLength={500}
                  onChange={(ev) => setComments((c) => ({ ...c, [item.step.id]: ev.target.value }))}
                />
                <button
                  onClick={() => decide(item, "approve")}
                  disabled={working === item.step.id}
                  className="text-xs rounded-lg px-3 py-1.5 bg-green-600/10 text-green-700 dark:text-green-300 hover:bg-green-600/20 disabled:opacity-50"
                >
                  Approve
                </button>
                <button
                  onClick={() => decide(item, "reject")}
                  disabled={working === item.step.id || !(comments[item.step.id] ?? "").trim()}
                  className="text-xs rounded-lg px-3 py-1.5 bg-red-600/10 text-red-700 dark:text-red-300 hover:bg-red-600/20 disabled:opacity-50"
                >
                  Reject
                </button>
              </div>
            </HudFrame>
          );
        })
      )}
    </div>
  );
}
