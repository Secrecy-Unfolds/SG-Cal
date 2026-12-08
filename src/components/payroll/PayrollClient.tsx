"use client";

import { useCallback, useEffect, useState } from "react";
import { HudFrame } from "@/components/hud/HudFrame";
import { HudLoader } from "@/components/hud/Spinner";
import SectionLabel from "@/components/hud/SectionLabel";
import { formatMoney } from "@/lib/procurementDisplay";
import { toMuscatDateInput } from "@/lib/time";
import { ONE_OFF_KINDS, ONE_OFF_LABELS, type OneOffKind } from "@/lib/payrollDisplay";
import type { BankAccountOption } from "@/lib/financialAccounts";
import type { BatchRow, LineRow } from "@/lib/payrollBatches";

// Payroll (0.5.93, phase e part 2; the user's flow: HR prepares the month,
// the accountant verifies, the CEO or the Super Admin releases, which posts
// the salaries and their payment; the transfers are made in the bank).

const inputClass = "rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-2 py-1.5 text-sm";
const optionClass = "bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100";
const cell = "px-2 py-1.5 whitespace-nowrap";

const STATUS_LABELS: Record<string, string> = {
  draft: "Being prepared",
  submitted: "Waiting for the accountant",
  verified: "Waiting for release",
  released: "Released",
  cancelled: "Cancelled",
};

type Roles = { isHr: boolean; isAccountant: boolean; isReleaser: boolean };
type Pay = { basic: number; allowances: number; additions: number; unpaidDeduction: number; gross: number; siEmployee: number; siEmployer: number; advance: number; otherDeductions: number; net: number; employerCost: number };
type Opened = { batch: BatchRow; lines: (LineRow & { pay: Pay })[]; roles: Roles; ratesConfirmed: boolean; uid: number };

export default function PayrollClient({ bankAccounts, isSuperAdmin }: { bankAccounts: BankAccountOption[]; isSuperAdmin: boolean }) {
  const [batches, setBatches] = useState<BatchRow[] | null>(null);
  const [roles, setRoles] = useState<Roles | null>(null);
  const [open, setOpen] = useState<Opened | null>(null);
  const [month, setMonth] = useState(toMuscatDateInput(new Date()).slice(0, 7));
  const [payDate, setPayDate] = useState("");
  const [accountId, setAccountId] = useState<number | null>(bankAccounts[0]?.id ?? null);
  const [comment, setComment] = useState("");
  const [adding, setAdding] = useState<{ lineId: number; kind: OneOffKind; label: string; amount: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/payroll/batches").catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) return setError(data.error ?? "Couldn't load payroll");
    setBatches(data.batches);
    setRoles(data.roles);
  }, []);
  const openBatch = useCallback(async (id: number) => {
    const res = await fetch(`/api/payroll/batches/${id}`).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) return setError(data.error ?? "Couldn't open it");
    setOpen(data);
    setComment("");
    setAdding(null);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function send(url: string, method: string, body: unknown, done: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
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
  const change = async (body: unknown, done: string) => {
    if (open && (await send(`/api/payroll/batches/${open.batch.id}`, "PATCH", body, done))) {
      await openBatch(open.batch.id);
      await load();
    }
  };
  const act = async (action: string, done: string) => {
    if (open && (await send(`/api/payroll/batches/${open.batch.id}/action`, "POST", { action, comment }, done))) {
      await openBatch(open.batch.id);
      await load();
    }
  };

  if (!batches || !roles) return error ? <p className="text-sm text-red-600 dark:text-red-400">{error}</p> : <HudLoader label="Loading payroll" />;

  const b = open?.batch;
  const cur = b?.currency ?? "OMR";
  const m = (n: number) => formatMoney(n, cur);
  const draft = b?.status === "draft" && open?.roles.isHr;
  const own = !!b && b.run_by === open?.uid && !isSuperAdmin;
  const total = (k: keyof Pay) => (open ? open.lines.reduce((s, l) => s + Math.round(l.pay[k] * 1000), 0) / 1000 : 0);

  return (
    <div className="space-y-4">
      {message && <p className="text-sm text-green-700 dark:text-green-400">{message}</p>}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      {roles.isHr && (
        <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4">
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <div className="space-y-1">
              <label className="text-xs font-medium">Month</label>
              <input type="month" className={`${inputClass} dark:[color-scheme:dark]`} value={month} onChange={(e) => setMonth(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Pay date</label>
              <input type="date" className={`${inputClass} dark:[color-scheme:dark]`} value={payDate} onChange={(e) => setPayDate(e.target.value)} />
            </div>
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
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                const res = await fetch("/api/payroll/batches", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month, payDate, financialAccountId: accountId }) }).catch(() => null);
                const data = res ? await res.json().catch(() => ({})) : {};
                setBusy(false);
                if (!res || !res.ok) return setError(data.error ?? "Couldn't prepare it");
                await load();
                await openBatch(data.id);
              }}
              className="bg-accent text-ink rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              Prepare this month
            </button>
          </div>
        </HudFrame>
      )}

      <section>
        <SectionLabel>Payroll by month</SectionLabel>
        {batches.length === 0 ? (
          <p className="text-sm text-black/50 dark:text-white/50">No payroll prepared yet.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {batches.map((x) => (
              <button
                key={x.id}
                onClick={() => openBatch(x.id)}
                className={`text-left border rounded-xl px-3 py-2 text-sm ${open?.batch.id === x.id ? "border-accent" : "border-black/10 dark:border-white/10"}`}
              >
                <div className="font-medium">{x.run_month.slice(0, 7)}</div>
                <div className="text-xs text-black/50 dark:text-white/50">
                  {STATUS_LABELS[x.status]} · {x.people} people
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {open && b && (
        <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4 space-y-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-medium">
              Payroll {b.run_month.slice(0, 7)} · {STATUS_LABELS[b.status]} · prepared by {b.prepared_by_username ?? "—"}
              {b.verified_by_username ? ` · verified by ${b.verified_by_username}` : ""}
              {b.released_by_username ? ` · released by ${b.released_by_username}` : ""}
            </div>
            {b.status === "released" && (
              <a href={`/api/payroll/batches/${b.id}/bank-file`} className="text-xs text-accent hover:underline">
                Bank transfer list (CSV)
              </a>
            )}
          </div>
          {b.return_comment && b.status === "draft" && <p className="text-xs text-amber-700 dark:text-amber-300">Returned: {b.return_comment}</p>}
          {!open.ratesConfirmed && b.status !== "released" && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              The social insurance rates aren&apos;t confirmed yet (Settings → Social insurance); figures use the pre-filled ones.
            </p>
          )}
          {draft ? (
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Pay date</label>
                <input
                  type="date"
                  className={`${inputClass} dark:[color-scheme:dark]`}
                  defaultValue={b.pay_date ?? ""}
                  onBlur={(e) => change({ kind: "details", payDate: e.target.value, financialAccountId: b.financial_account_id }, "Pay date saved")}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Paid from</label>
                <select
                  className={inputClass}
                  value={b.financial_account_id ?? ""}
                  onChange={(e) => change({ kind: "details", payDate: b.pay_date, financialAccountId: Number(e.target.value) || null }, "Account saved")}
                >
                  <option value="" className={optionClass}>
                    Choose…
                  </option>
                  {bankAccounts.map((a) => (
                    <option key={a.id} value={a.id} className={optionClass}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
                </select>
              </div>
              <button onClick={() => change({ kind: "refresh" }, "Refreshed from the HR records")} disabled={busy} className="text-xs text-accent hover:underline">
                Refresh from HR records
              </button>
            </div>
          ) : (
            <p className="text-xs text-black/60 dark:text-white/60">
              Paid {b.pay_date ?? "—"} from {b.financial_account_name ?? "—"}.
            </p>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40">
                  <th className={`${cell} text-left`}>Person</th>
                  <th className={`${cell} text-right`}>Basic</th>
                  <th className={`${cell} text-right`}>Allowances</th>
                  <th className={`${cell} text-right`}>Additions</th>
                  <th className={`${cell} text-right`}>Unpaid days</th>
                  <th className={`${cell} text-center`}>Omani</th>
                  <th className={`${cell} text-right`}>Gross</th>
                  <th className={`${cell} text-right`}>Social ins.</th>
                  <th className={`${cell} text-right`}>Deductions</th>
                  <th className={`${cell} text-right`}>Net</th>
                  <th className={`${cell} text-right`}>Cost to company</th>
                  <th className={cell} />
                </tr>
              </thead>
              <tbody>
                {open.lines.map((l) => (
                  <tr key={l.id} className="border-t border-black/5 dark:border-white/10 align-top">
                    <td className={cell}>
                      <div className="font-medium">{l.username}</div>
                      {l.items.map((i) => (
                        <div key={i.id} className="text-black/50 dark:text-white/50">
                          {ONE_OFF_LABELS[i.kind]}
                          {i.label ? ` (${i.label})` : ""}: {m(Number(i.amount))}
                          {draft && (
                            <button onClick={() => change({ kind: "removeItem", itemId: i.id }, "Removed")} className="ml-1 text-red-600 dark:text-red-400 hover:underline">
                              ×
                            </button>
                          )}
                        </div>
                      ))}
                      {draft &&
                        (adding?.lineId === l.id ? (
                          <div className="flex flex-wrap gap-1 mt-1">
                            <select className={inputClass} value={adding.kind} onChange={(e) => setAdding({ ...adding, kind: e.target.value as OneOffKind })}>
                              {ONE_OFF_KINDS.map((k) => (
                                <option key={k} value={k} className={optionClass}>
                                  {ONE_OFF_LABELS[k]}
                                </option>
                              ))}
                            </select>
                            <input className={`${inputClass} w-24`} placeholder="Note" value={adding.label} onChange={(e) => setAdding({ ...adding, label: e.target.value })} />
                            <input className={`${inputClass} w-20`} placeholder="Amount" inputMode="decimal" value={adding.amount} onChange={(e) => setAdding({ ...adding, amount: e.target.value })} />
                            <button onClick={() => change({ kind: "addItem", lineId: l.id, itemKind: adding.kind, label: adding.label, amount: Number(adding.amount) }, "Added")} className="text-accent hover:underline">
                              Add
                            </button>
                            <button onClick={() => setAdding(null)} className="text-black/40 dark:text-white/40 hover:underline">
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button onClick={() => setAdding({ lineId: l.id, kind: "bonus", label: "", amount: "" })} className="text-accent hover:underline">
                            + one-off
                          </button>
                        ))}
                    </td>
                    <td className={`${cell} text-right tabular-nums`}>{m(l.pay.basic)}</td>
                    <td className={`${cell} text-right tabular-nums`}>{m(l.pay.allowances)}</td>
                    <td className={`${cell} text-right tabular-nums`}>{m(l.pay.additions)}</td>
                    <td className={`${cell} text-right`}>
                      {draft ? (
                        <input
                          className={`${inputClass} w-16 text-right`}
                          defaultValue={l.unpaid_days}
                          onBlur={(e) => Number(e.target.value) !== Number(l.unpaid_days) && change({ kind: "line", lineId: l.id, unpaidDays: Number(e.target.value) }, "Unpaid days saved")}
                        />
                      ) : (
                        Number(l.unpaid_days)
                      )}
                    </td>
                    <td className={`${cell} text-center`}>
                      <input type="checkbox" checked={l.omani} disabled={!draft} onChange={(e) => change({ kind: "line", lineId: l.id, omani: e.target.checked }, "Saved")} />
                    </td>
                    <td className={`${cell} text-right tabular-nums`}>{m(l.pay.gross)}</td>
                    <td className={`${cell} text-right tabular-nums`}>{m(l.pay.siEmployee)}</td>
                    <td className={`${cell} text-right tabular-nums`}>{m(l.pay.advance + l.pay.otherDeductions)}</td>
                    <td className={`${cell} text-right tabular-nums font-medium`}>{m(l.pay.net)}</td>
                    <td className={`${cell} text-right tabular-nums`}>{m(l.pay.employerCost)}</td>
                    <td className={cell}>
                      {draft && (
                        <button onClick={() => change({ kind: "removeLine", lineId: l.id }, `${l.username} left out`)} className="text-red-600 dark:text-red-400 hover:underline">
                          Leave out
                        </button>
                      )}
                      {b.status === "released" && (
                        <a href={`/api/payroll/payslips/${l.id}`} className="text-accent hover:underline">
                          Payslip
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
                <tr className="border-t border-black/20 dark:border-white/20 font-medium">
                  <td className={cell}>Total</td>
                  <td className={`${cell} text-right tabular-nums`}>{m(total("basic"))}</td>
                  <td className={`${cell} text-right tabular-nums`}>{m(total("allowances"))}</td>
                  <td className={`${cell} text-right tabular-nums`}>{m(total("additions"))}</td>
                  <td className={cell} />
                  <td className={cell} />
                  <td className={`${cell} text-right tabular-nums`}>{m(total("gross"))}</td>
                  <td className={`${cell} text-right tabular-nums`}>{m(total("siEmployee"))}</td>
                  <td className={`${cell} text-right tabular-nums`}>{m(total("advance") + total("otherDeductions"))}</td>
                  <td className={`${cell} text-right tabular-nums`}>{m(total("net"))}</td>
                  <td className={`${cell} text-right tabular-nums`}>{m(total("employerCost"))}</td>
                  <td className={cell} />
                </tr>
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-black/5 dark:border-white/10 pt-3">
            {draft && (
              <button onClick={() => act("submit", "Submitted to the accountant")} disabled={busy} className="bg-accent text-ink rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50">
                Submit to the accountant
              </button>
            )}
            {b.status === "submitted" && open.roles.isAccountant && !own && (
              <button onClick={() => act("verify", "Verified; it goes for release")} disabled={busy} className="rounded-lg px-4 py-2 text-sm font-medium bg-green-600 text-white disabled:opacity-50">
                Verify
              </button>
            )}
            {b.status === "verified" && open.roles.isReleaser && !own && (
              <button onClick={() => act("release", "Released and posted. Upload the bank transfer list to the bank.")} disabled={busy} className="rounded-lg px-4 py-2 text-sm font-medium bg-green-600 text-white disabled:opacity-50">
                Release
              </button>
            )}
            {((b.status === "submitted" && open.roles.isAccountant) || (b.status === "verified" && open.roles.isReleaser)) && (
              <>
                <input className={`${inputClass} flex-1 min-w-[10rem]`} value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} placeholder="Reason, to return it" />
                <button onClick={() => act("return", "Returned to HR")} disabled={busy || !comment.trim()} className="text-xs text-accent hover:underline disabled:opacity-50">
                  Return to HR
                </button>
              </>
            )}
            {((b.status === "draft" && (open.roles.isHr || open.roles.isReleaser)) || ((b.status === "submitted" || b.status === "verified") && open.roles.isReleaser)) && (
              <button onClick={() => act("cancel", "Cancelled")} disabled={busy} className="text-xs text-red-600 dark:text-red-400 hover:underline disabled:opacity-50">
                Cancel
              </button>
            )}
          </div>
        </HudFrame>
      )}
    </div>
  );
}
