"use client";

import { useCallback, useEffect, useState } from "react";
import { HudFrame } from "@/components/hud/HudFrame";
import { HudLoader } from "@/components/hud/Spinner";
import SectionLabel from "@/components/hud/SectionLabel";
import { formatMoney } from "@/lib/procurementDisplay";
import { toMuscatDateInput } from "@/lib/time";
import { PAYMENT_RUN_ITEM_LABELS, PAYMENT_RUN_STATUS_LABELS } from "@/lib/paymentRunsDisplay";
import type { BankAccountOption } from "@/lib/financialAccounts";
import type { PaymentRunItemRow, PaymentRunRow } from "@/lib/paymentRuns";

// Accounting → Payment runs (0.5.91, A3 phase d; the user: the accountant
// puts approved items into a run, the CEO or the Super Admin releases it,
// only then is it recorded and posted; the transfer is made in the bank).

const inputClass = "rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm";
const optionClass = "bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100";
const cellClass = "px-2 py-1.5 whitespace-nowrap";

type Roles = { canPrepare: boolean; canRelease: boolean };
type Candidates = { bills: { id: number; label: string; owed: number; available: number }[]; investments: { id: number; label: string }[] };
type Opened = { run: PaymentRunRow; items: PaymentRunItemRow[]; candidates: Candidates | null; roles: Roles };

const statusClass: Record<string, string> = {
  draft: "bg-black/5 dark:bg-white/10",
  submitted: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  released: "bg-green-500/10 text-green-700 dark:text-green-300",
  cancelled: "bg-red-500/10 text-red-700 dark:text-red-300",
};

export default function PaymentRunsClient({ bankAccounts, myId, isSuperAdmin }: { bankAccounts: BankAccountOption[]; myId: number; isSuperAdmin: boolean }) {
  const [runs, setRuns] = useState<PaymentRunRow[] | null>(null);
  const [roles, setRoles] = useState<Roles | null>(null);
  const [open, setOpen] = useState<Opened | null>(null);
  const [creating, setCreating] = useState(false);
  const [accountId, setAccountId] = useState<number | null>(bankAccounts[0]?.id ?? null);
  const [payDate, setPayDate] = useState(toMuscatDateInput(new Date()));
  const [note, setNote] = useState("");
  const [billId, setBillId] = useState<number | null>(null);
  const [billAmount, setBillAmount] = useState("");
  const [investmentId, setInvestmentId] = useState<number | null>(null);
  const [payoutAmount, setPayoutAmount] = useState("");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/payment-runs").catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) {
      setError(data.error ?? "Couldn't load the payment runs");
      return;
    }
    setRuns(data.runs);
    setRoles(data.roles);
  }, []);

  const openRun = useCallback(async (id: number) => {
    const res = await fetch(`/api/payment-runs/${id}`).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) {
      setError(data.error ?? "Couldn't open the run");
      return;
    }
    setOpen(data);
    setBillId(null);
    setBillAmount("");
    setInvestmentId(null);
    setPayoutAmount("");
    setComment("");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function send(url: string, method: string, body: unknown, done: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't do that");
        return false;
      }
      setMessage(done);
      return true;
    } catch {
      setError("Network error — check your connection and try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!accountId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/payment-runs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ financialAccountId: accountId, payDate, note }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Couldn't create the run");
      else {
        setCreating(false);
        setNote("");
        await load();
        await openRun(data.id);
      }
    } finally {
      setBusy(false);
    }
  }

  async function act(action: "submit" | "return" | "cancel" | "release") {
    if (!open) return;
    const labels = { submit: "Submitted for release", return: "Returned to draft", cancel: "Cancelled", release: "Released: the payments are recorded and posted. Make the transfers in the bank." };
    if (await send(`/api/payment-runs/${open.run.id}/action`, "POST", { action, comment }, labels[action])) {
      await load();
      await openRun(open.run.id);
    }
  }

  if (!runs || !roles) return error ? <p className="text-sm text-red-600 dark:text-red-400">{error}</p> : <HudLoader label="Loading payment runs" />;

  const r = open?.run;
  const money = (n: number | string, c: string) => formatMoney(n, c);
  return (
    <div className="space-y-4">
      <p className="text-sm text-black/60 dark:text-white/60">
        Money goes out in payment runs: the accountant puts approved vendor bills and investor payouts into a run, paid from one bank account on one
        date; the CEO or the Super Admin releases it, which records the payments and posts them. The transfers themselves are made in the bank.
      </p>
      {message && <p className="text-sm text-green-700 dark:text-green-400">{message}</p>}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      {roles.canPrepare &&
        (creating ? (
          <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4">
            <form onSubmit={create} className="flex flex-wrap items-end gap-3 text-sm">
              <div className="space-y-1">
                <label className="text-xs font-medium">Paid from</label>
                <select className={inputClass} value={accountId ?? ""} onChange={(e) => setAccountId(Number(e.target.value) || null)}>
                  {bankAccounts.map((a) => (
                    <option key={a.id} value={a.id} className={optionClass}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Pay date</label>
                <input type="date" className={`${inputClass} dark:[color-scheme:dark]`} value={payDate} onChange={(e) => setPayDate(e.target.value)} />
              </div>
              <div className="space-y-1 flex-1 min-w-[12rem]">
                <label className="text-xs font-medium">Note</label>
                <input className={`${inputClass} w-full`} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. December suppliers" />
              </div>
              <button type="submit" disabled={busy || !accountId} className="bg-accent text-ink rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50">
                Create
              </button>
              <button type="button" onClick={() => setCreating(false)} className="text-xs text-black/50 dark:text-white/50 hover:underline">
                Cancel
              </button>
            </form>
          </HudFrame>
        ) : (
          <span className="btn-glow inline-block">
            <button onClick={() => setCreating(true)} disabled={bankAccounts.length === 0} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
              + New payment run
            </button>
          </span>
        ))}

      <section>
        <SectionLabel>Payment runs</SectionLabel>
        {runs.length === 0 ? (
          <p className="text-sm text-black/50 dark:text-white/50">No payment runs yet.</p>
        ) : (
          <div className="space-y-2">
            {runs.map((run) => (
              <button
                key={run.id}
                onClick={() => openRun(run.id)}
                className={`w-full text-left bg-white dark:bg-neutral-900 border rounded-xl p-3 text-sm ${open?.run.id === run.id ? "border-accent" : "border-black/5 dark:border-white/10"}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    Run #{run.id} · {run.pay_date} · {run.financial_account_name ?? "no account"}
                    <span className={`ml-2 text-[10px] uppercase tracking-wide rounded-full px-2 py-0.5 ${statusClass[run.status]}`}>
                      {PAYMENT_RUN_STATUS_LABELS[run.status]}
                    </span>
                  </span>
                  <span className="tabular-nums">{money(run.total, run.currency)}</span>
                </div>
                <div className="text-xs text-black/50 dark:text-white/50">
                  {run.items} payment{run.items === 1 ? "" : "s"} · by {run.created_by_username}
                  {run.released_by_username ? ` · released by ${run.released_by_username}` : ""}
                  {run.note ? ` · ${run.note}` : ""}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {open && r && (
        <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4 space-y-3 text-sm">
          <div className="font-medium">
            Run #{r.id}: {PAYMENT_RUN_STATUS_LABELS[r.status]} · paid from {r.financial_account_name ?? "—"} on {r.pay_date} · total {money(r.total, r.currency)}
          </div>
          {r.status === "draft" && r.return_comment && (
            <p className="text-xs text-amber-700 dark:text-amber-300">Returned: {r.return_comment}</p>
          )}
          {open.items.length === 0 ? (
            <p className="text-xs text-black/50 dark:text-white/50">No payments in it yet.</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {open.items.map((i) => (
                  <tr key={i.id} className="border-t border-black/5 dark:border-white/10">
                    <td className={cellClass}>{PAYMENT_RUN_ITEM_LABELS[i.kind]}</td>
                    <td className={`${cellClass} whitespace-normal`}>{i.label}</td>
                    <td className={`${cellClass} text-right tabular-nums`}>{money(i.amount, r.currency)}</td>
                    <td className={cellClass}>
                      {r.status === "draft" && open.roles.canPrepare && (
                        <button
                          onClick={async () => {
                            if (await send(`/api/payment-runs/${r.id}/items?itemId=${i.id}`, "DELETE", undefined, "Removed")) {
                              await load();
                              await openRun(r.id);
                            }
                          }}
                          disabled={busy}
                          className="text-xs text-red-600 dark:text-red-400 hover:underline"
                        >
                          Remove
                        </button>
                      )}
                      {i.vendor_payment_id ? <span className="text-xs text-green-700 dark:text-green-400">paid</span> : null}
                      {i.payout_id ? <span className="text-xs text-green-700 dark:text-green-400">paid</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {r.status === "draft" && open.roles.canPrepare && open.candidates && (
            <div className="space-y-2 border-t border-black/5 dark:border-white/10 pt-3">
              <div className="flex flex-wrap items-end gap-2">
                <select
                  className={`${inputClass} max-w-md`}
                  value={billId ?? ""}
                  onChange={(e) => {
                    const id = Number(e.target.value) || null;
                    setBillId(id);
                    const b = open.candidates!.bills.find((x) => x.id === id);
                    setBillAmount(b ? b.available.toFixed(3) : "");
                  }}
                >
                  <option value="" className={optionClass}>
                    {open.candidates.bills.length ? "Add an approved vendor bill…" : "No approved bills left to pay in this currency"}
                  </option>
                  {open.candidates.bills.map((b) => (
                    <option key={b.id} value={b.id} className={optionClass}>
                      {b.label} — {money(b.available, r.currency)} left
                    </option>
                  ))}
                </select>
                <input className={`${inputClass} w-32`} inputMode="decimal" value={billAmount} onChange={(e) => setBillAmount(e.target.value)} placeholder="Amount" />
                <button
                  disabled={busy || !billId}
                  onClick={async () => {
                    if (await send(`/api/payment-runs/${r.id}/items`, "POST", { kind: "vendor_bill", vendorInvoiceId: billId, amount: Number(billAmount) }, "Bill added")) {
                      await load();
                      await openRun(r.id);
                    }
                  }}
                  className="text-xs text-accent hover:underline disabled:opacity-50"
                >
                  Add bill
                </button>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <select className={`${inputClass} max-w-md`} value={investmentId ?? ""} onChange={(e) => setInvestmentId(Number(e.target.value) || null)}>
                  <option value="" className={optionClass}>
                    {open.candidates.investments.length ? "Add an investor payout…" : "No investments in this currency"}
                  </option>
                  {open.candidates.investments.map((i) => (
                    <option key={i.id} value={i.id} className={optionClass}>
                      {i.label}
                    </option>
                  ))}
                </select>
                <input className={`${inputClass} w-32`} inputMode="decimal" value={payoutAmount} onChange={(e) => setPayoutAmount(e.target.value)} placeholder="Amount" />
                <button
                  disabled={busy || !investmentId}
                  onClick={async () => {
                    if (await send(`/api/payment-runs/${r.id}/items`, "POST", { kind: "investor_payout", investmentId, amount: Number(payoutAmount) }, "Payout added")) {
                      await load();
                      await openRun(r.id);
                    }
                  }}
                  className="text-xs text-accent hover:underline disabled:opacity-50"
                >
                  Add payout
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 border-t border-black/5 dark:border-white/10 pt-3">
            {r.status === "draft" && open.roles.canPrepare && (
              <button onClick={() => act("submit")} disabled={busy || open.items.length === 0} className="bg-accent text-ink rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50">
                Submit for release
              </button>
            )}
            {r.status === "submitted" && open.roles.canRelease && (r.created_by !== myId || isSuperAdmin) && (
              <>
                <button onClick={() => act("release")} disabled={busy} className="rounded-lg px-4 py-2 text-sm font-medium bg-green-600 text-white disabled:opacity-50">
                  Release
                </button>
                <input className={`${inputClass} flex-1 min-w-[10rem]`} value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} placeholder="Reason, to return it" />
                <button onClick={() => act("return")} disabled={busy || !comment.trim()} className="text-xs text-accent hover:underline disabled:opacity-50">
                  Return to draft
                </button>
              </>
            )}
            {(r.status === "draft" || r.status === "submitted") && (open.roles.canPrepare || open.roles.canRelease) && (
              <button onClick={() => act("cancel")} disabled={busy} className="text-xs text-red-600 dark:text-red-400 hover:underline disabled:opacity-50">
                Cancel run
              </button>
            )}
          </div>
        </HudFrame>
      )}
    </div>
  );
}
