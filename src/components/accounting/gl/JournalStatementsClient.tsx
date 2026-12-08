"use client";

import { useEffect, useState, type ReactNode } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import FolderTabs from "@/components/hud/FolderTabs";
import TabFade from "@/components/hud/TabFade";
import BusyLabel from "@/components/hud/BusyLabel";
import { HudLoader } from "@/components/hud/Spinner";
import { AccountOptions } from "@/components/accounting/gl/AccountOptions";
import type { DepartmentOption } from "@/components/organization/DepartmentPicker";
import type { ProjectWithTeams } from "@/lib/projects";
import { todayMuscat } from "@/lib/planTiming";
import { formatBase, type GlAccountRow, type TrialBalance } from "@/lib/gl/glDisplay";
import {
  costCenterValue,
  hasAccountLines,
  resetsEachYear,
  yearStart,
  type BalanceSheet,
  type GeneralLedger,
  type ProfitAndLoss,
  type StatementLine,
} from "@/lib/gl/statementsDisplay";

// Accounting → Statements for Admin-level users (0.5.48, docs/erp-v6-roadmap.md
// "F4 build plan", slice 4): profit and loss, balance sheet, trial balance and
// the general ledger by account, all from the journal, each downloadable as
// PDF or CSV (the same files as on the Reports page).

type View = "pl" | "bs" | "tb" | "gl";
type Query = Record<string, string> | null;

const STATEMENT: Record<View, string> = {
  pl: "profit-and-loss",
  bs: "balance-sheet",
  tb: "trial-balance",
  gl: "general-ledger",
};

const FILTER = "rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-1.5 text-sm dark:[color-scheme:dark]";
const CARD = "bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl overflow-x-auto";
const TH = "text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40 text-left";
const MUTED = "text-sm text-black/50 dark:text-white/50";
const ERROR = "text-sm text-red-600 dark:text-red-400";

// One statement's JSON, fetched again whenever its filters change. A null
// query (a date left empty) fetches nothing.
function useStatement<T>(view: View, query: Query) {
  const key = query ? new URLSearchParams(query).toString() : null;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    if (key === null) {
      setData(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetch(`/api/gl/statements/${STATEMENT[view]}?${key}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setData(null);
          setError(body.error ?? "Couldn't load the statement");
          return;
        }
        setData(body as T);
      })
      .catch(() => {
        if (!cancelled) setError("Network error — check your connection and try again.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [view, key]);

  return { data, loading, error };
}

// The server's filename (Content-Disposition), else a fallback.
function filenameFrom(res: Response, fallback: string): string {
  const match = res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/);
  return match?.[1] ?? fallback;
}

function Downloads({ view, query }: { view: View; query: Query }) {
  const [busy, setBusy] = useState<"pdf" | "csv" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function download(format: "pdf" | "csv") {
    if (!query) return;
    setBusy(format);
    setError(null);
    try {
      const res = await fetch(`/api/gl/statements/${STATEMENT[view]}?${new URLSearchParams({ ...query, format })}`);
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.error ?? "Couldn't build the file");
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = filenameFrom(res, `${STATEMENT[view]}.${format}`);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("Couldn't reach the server");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        <span className="btn-glow inline-block">
          <button
            type="button"
            onClick={() => download("pdf")}
            disabled={busy !== null || !query}
            className="inline-flex items-center gap-2 bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-60"
          >
            <BusyLabel busy={busy === "pdf"} label="Building PDF…">
              <FileText size={15} /> Download PDF
            </BusyLabel>
          </button>
        </span>
        <button
          type="button"
          onClick={() => download("csv")}
          disabled={busy !== null || !query}
          className="inline-flex items-center gap-2 rounded-lg border border-black/10 dark:border-white/10 px-4 py-2 text-sm font-medium hover:bg-black/[0.03] dark:hover:bg-white/5 disabled:opacity-60"
        >
          <BusyLabel busy={busy === "csv"} label="Building CSV…">
            <FileSpreadsheet size={15} /> Download CSV
          </BusyLabel>
        </button>
      </div>
      {error && <p className={ERROR}>{error}</p>}
    </div>
  );
}

function Toolbar({ children, view, query }: { children: ReactNode; view: View; query: Query }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
      <div className="flex flex-wrap items-end gap-2 text-xs">{children}</div>
      <Downloads view={view} query={query} />
    </div>
  );
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="space-y-1">
      <span className="block text-black/50 dark:text-white/50">{label}</span>
      <input type="date" className={FILTER} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

// Loading, an error, or nothing chosen yet; else the statement itself.
function Body<T>({ query, state, missing, children }: { query: Query; state: { data: T | null; loading: boolean; error: string | null }; missing: string; children: (data: T) => ReactNode }) {
  if (!query) return <p className={MUTED}>{missing}</p>;
  if (state.error) return <p className={ERROR}>{state.error}</p>;
  if (!state.data) return state.loading ? <HudLoader label="Loading" /> : null;
  return <div className={state.loading ? "opacity-60" : undefined}>{children(state.data)}</div>;
}

// A profit and loss or balance sheet: headings, accounts indented under
// them with their codes, subtotals and totals.
function StatementTable({ lines, currency }: { lines: StatementLine[]; currency: string }) {
  return (
    <div className={CARD}>
      <table className="w-full text-sm">
        <tbody>
          {lines.map((l, i) => {
            if (l.kind === "section") {
              return (
                <tr key={i} className={i > 0 ? "border-t border-black/10 dark:border-white/20" : undefined}>
                  <td colSpan={3} className={`${TH} px-4 pt-4 pb-1`}>
                    {l.label}
                  </td>
                </tr>
              );
            }
            const rule =
              l.kind === "subtotal"
                ? "border-t border-black/5 dark:border-white/10 font-medium"
                : l.kind === "total"
                  ? "border-t border-black/10 dark:border-white/20 font-semibold"
                  : l.kind === "result"
                    ? "border-t-2 border-black/20 dark:border-white/30 font-semibold"
                    : l.kind === "group"
                      ? "font-medium"
                      : "";
            const negative = l.kind === "result" && l.amount !== null && l.amount < 0;
            return (
              <tr key={i} className={rule}>
                <td className="px-4 py-1.5 font-mono text-xs text-black/50 dark:text-white/50 w-20">{l.code ?? ""}</td>
                <td className="py-1.5 pr-4" style={{ paddingLeft: `${l.depth}rem` }}>
                  {l.label}
                </td>
                <td className={`px-4 py-1.5 text-right whitespace-nowrap ${negative ? "text-red-600 dark:text-red-400" : ""}`}>
                  {l.amount === null ? "" : formatBase(l.amount, currency)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ProfitAndLossView({ departments, projects }: { departments: DepartmentOption[]; projects: ProjectWithTeams[] }) {
  const [from, setFrom] = useState(() => yearStart(todayMuscat()));
  const [to, setTo] = useState(() => todayMuscat());
  const [costCenter, setCostCenter] = useState("");
  const query: Query = from && to ? { from, to, ...(costCenter ? { costCenter } : {}) } : null;
  const state = useStatement<ProfitAndLoss>("pl", query);
  const teams = projects.flatMap((p) => p.teams.map((t) => ({ ...t, project: p.name })));

  return (
    <div>
      <Toolbar view="pl" query={query}>
        <DateField label="From" value={from} onChange={setFrom} />
        <DateField label="To" value={to} onChange={setTo} />
        <label className="space-y-1">
          <span className="block text-black/50 dark:text-white/50">Cost center</span>
          <select className={`${FILTER} max-w-[16rem]`} value={costCenter} onChange={(e) => setCostCenter(e.target.value)}>
            <option value="">Whole company</option>
            {departments.length > 0 && (
              <optgroup label="Departments">
                {departments.map((d) => (
                  <option key={d.id} value={costCenterValue({ kind: "department", id: d.id })}>
                    {d.name}
                  </option>
                ))}
              </optgroup>
            )}
            {projects.length > 0 && (
              <optgroup label="Projects">
                {projects.map((p) => (
                  <option key={p.id} value={costCenterValue({ kind: "project", id: p.id })}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            )}
            {teams.length > 0 && (
              <optgroup label="Teams">
                {teams.map((t) => (
                  <option key={t.id} value={costCenterValue({ kind: "team", id: t.id })}>
                    {t.name} ({t.project})
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
      </Toolbar>
      <Body query={query} state={state} missing="Choose both dates.">
        {(pl) =>
          hasAccountLines(pl.lines) ? (
            <StatementTable lines={pl.lines} currency={pl.baseCurrency} />
          ) : (
            <p className={MUTED}>
              Nothing was posted to an income or expense account in this period{pl.costCenter ? ` for ${pl.costCenter}` : ""}.
            </p>
          )
        }
      </Body>
    </div>
  );
}

function BalanceSheetView() {
  const [asOf, setAsOf] = useState(() => todayMuscat());
  const query: Query = asOf ? { asOf } : null;
  const state = useStatement<BalanceSheet>("bs", query);

  return (
    <div>
      <Toolbar view="bs" query={query}>
        <DateField label="As at the end of" value={asOf} onChange={setAsOf} />
      </Toolbar>
      <Body query={query} state={state} missing="Choose a date.">
        {(bs) =>
          hasAccountLines(bs.lines) ? (
            <>
              <p className={`text-sm mb-3 ${bs.balanced ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}>
                {bs.balanced
                  ? "It balances: assets equal liabilities plus equity."
                  : `It doesn't balance: assets differ from liabilities plus equity by ${formatBase(bs.difference, bs.baseCurrency)}.`}
              </p>
              <StatementTable lines={bs.lines} currency={bs.baseCurrency} />
              <p className="text-xs text-black/50 dark:text-white/50 mt-2">
                There is no year-end close yet, so equity shows the profit worked out from the income and expense accounts.
              </p>
            </>
          ) : (
            <p className={MUTED}>Nothing has been posted up to the end of {bs.asOf}.</p>
          )
        }
      </Body>
    </div>
  );
}

function TrialBalanceView() {
  const [asOf, setAsOf] = useState(() => todayMuscat());
  const query: Query = asOf ? { asOf } : null;
  const state = useStatement<TrialBalance>("tb", query);

  return (
    <div>
      <Toolbar view="tb" query={query}>
        <DateField label="As at the end of" value={asOf} onChange={setAsOf} />
      </Toolbar>
      <Body query={query} state={state} missing="Choose a date.">
        {(tb) => {
          if (tb.rows.length === 0) return <p className={MUTED}>No account has a balance at the end of {tb.asOf}.</p>;
          const agree = Math.round(tb.totalDebit * 1000) === Math.round(tb.totalCredit * 1000);
          const money = (n: number) => (n === 0 ? "" : formatBase(n, tb.baseCurrency));
          return (
            <>
              <p className={`text-sm mb-3 ${agree ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}>
                {agree ? "Debits and credits agree" : "Debits and credits differ"}
              </p>
              <div className={CARD}>
                <table className="w-full text-sm">
                  <thead>
                    <tr className={TH}>
                      <th className="px-4 py-2 font-normal w-20">Code</th>
                      <th className="px-4 py-2 font-normal">Account</th>
                      <th className="px-4 py-2 font-normal text-right">Debit</th>
                      <th className="px-4 py-2 font-normal text-right">Credit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tb.rows.map((r) => (
                      <tr key={r.account_id} className="border-t border-black/5 dark:border-white/10">
                        <td className="px-4 py-2 font-mono text-xs">{r.code}</td>
                        <td className="px-4 py-2">{r.name}</td>
                        <td className="px-4 py-2 text-right whitespace-nowrap">{money(r.debit)}</td>
                        <td className="px-4 py-2 text-right whitespace-nowrap">{money(r.credit)}</td>
                      </tr>
                    ))}
                    <tr className="border-t border-black/10 dark:border-white/20 font-semibold">
                      <td className="px-4 py-2" colSpan={2}>
                        Total
                      </td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">{formatBase(tb.totalDebit, tb.baseCurrency)}</td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">{formatBase(tb.totalCredit, tb.baseCurrency)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          );
        }}
      </Body>
    </div>
  );
}

function GeneralLedgerView() {
  const [accounts, setAccounts] = useState<GlAccountRow[] | null>(null);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [accountId, setAccountId] = useState("");
  const [from, setFrom] = useState(() => yearStart(todayMuscat()));
  const [to, setTo] = useState(() => todayMuscat());
  const query: Query = accountId && from && to ? { accountId, from, to } : null;
  const state = useStatement<GeneralLedger>("gl", query);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/gl/accounts")
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) setAccountsError(body.error ?? "Couldn't load the accounts");
        else setAccounts(body.accounts as GlAccountRow[]);
      })
      .catch(() => {
        if (!cancelled) setAccountsError("Network error — check your connection and try again.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const money = (n: number, currency: string) => (n === 0 ? "" : formatBase(n, currency));

  return (
    <div>
      <Toolbar view="gl" query={query}>
        <label className="space-y-1">
          <span className="block text-black/50 dark:text-white/50">Account</span>
          <select
            className={`${FILTER} max-w-[18rem]`}
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            disabled={!accounts}
          >
            <option value="">{accounts ? "Choose an account" : "Loading accounts…"}</option>
            {accounts && <AccountOptions accounts={accounts} includeInactive />}
          </select>
        </label>
        <DateField label="From" value={from} onChange={setFrom} />
        <DateField label="To" value={to} onChange={setTo} />
      </Toolbar>
      {accountsError && <p className={`${ERROR} mb-4`}>{accountsError}</p>}
      <Body query={query} state={state} missing={accountId ? "Choose both dates." : "Choose an account to see its ledger."}>
        {(gl) => {
          const cur = gl.baseCurrency;
          return (
            <>
              <p className="text-xs text-black/50 dark:text-white/50 mb-3 max-w-3xl">
                {gl.account.code} {gl.account.name}. The balance is{" "}
                {gl.normalSide === "debit" ? "debits minus credits" : "credits minus debits"}, this account&apos;s normal side.
                {resetsEachYear(gl.account.account_type) &&
                  " An income or expense account starts each year at zero: earlier years count in equity."}
              </p>
              <div className={CARD}>
                <table className="w-full text-sm">
                  <thead>
                    <tr className={TH}>
                      <th className="px-4 py-2 font-normal">Date</th>
                      <th className="px-4 py-2 font-normal">Entry</th>
                      <th className="px-4 py-2 font-normal">Description</th>
                      <th className="px-4 py-2 font-normal">Posted by</th>
                      <th className="px-4 py-2 font-normal text-right">Debit</th>
                      <th className="px-4 py-2 font-normal text-right">Credit</th>
                      <th className="px-4 py-2 font-normal text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="font-medium">
                      <td className="px-4 py-2 whitespace-nowrap">{gl.from}</td>
                      <td className="px-4 py-2" colSpan={5}>
                        Opening balance
                      </td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">{formatBase(gl.opening, cur)}</td>
                    </tr>
                    {gl.rows.map((r, i) =>
                      r.kind === "year" ? (
                        <tr key={`y${i}`} className="border-t border-black/5 dark:border-white/10 text-black/50 dark:text-white/50">
                          <td className="px-4 py-2 whitespace-nowrap">{r.date}</td>
                          <td className="px-4 py-2 text-xs" colSpan={5}>
                            {r.description}
                          </td>
                          <td className="px-4 py-2 text-right whitespace-nowrap">{formatBase(r.balance, cur)}</td>
                        </tr>
                      ) : (
                        <tr key={`l${i}`} className="border-t border-black/5 dark:border-white/10">
                          <td className="px-4 py-2 whitespace-nowrap">{r.date}</td>
                          <td className="px-4 py-2 font-mono text-xs whitespace-nowrap">{r.entryNumber}</td>
                          <td className="px-4 py-2 min-w-[12rem]">{r.description || "No description"}</td>
                          <td className="px-4 py-2 text-xs text-black/50 dark:text-white/50 whitespace-nowrap">{r.source}</td>
                          <td className="px-4 py-2 text-right whitespace-nowrap">{money(r.debit, cur)}</td>
                          <td className="px-4 py-2 text-right whitespace-nowrap">{money(r.credit, cur)}</td>
                          <td className="px-4 py-2 text-right whitespace-nowrap">{formatBase(r.balance, cur)}</td>
                        </tr>
                      )
                    )}
                    {gl.rows.length === 0 && (
                      <tr className="border-t border-black/5 dark:border-white/10">
                        <td className={`px-4 py-2 ${MUTED}`} colSpan={7}>
                          Nothing was posted to this account in this period.
                        </td>
                      </tr>
                    )}
                    <tr className="border-t border-black/10 dark:border-white/20 font-semibold">
                      <td className="px-4 py-2 whitespace-nowrap">{gl.to}</td>
                      <td className="px-4 py-2" colSpan={3}>
                        Totals and closing balance
                      </td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">{formatBase(gl.totalDebit, cur)}</td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">{formatBase(gl.totalCredit, cur)}</td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">{formatBase(gl.closing, cur)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          );
        }}
      </Body>
    </div>
  );
}

export default function JournalStatementsClient({
  baseCurrency,
  departments,
  projects,
}: {
  baseCurrency: string;
  departments: DepartmentOption[];
  projects: ProjectWithTeams[];
}) {
  const [view, setView] = useState<View>("pl");
  const tabs: { key: View; label: string }[] = [
    { key: "pl", label: "Profit and loss" },
    { key: "bs", label: "Balance sheet" },
    { key: "tb", label: "Trial balance" },
    { key: "gl", label: "General ledger" },
  ];

  return (
    <div>
      <p className="text-xs text-black/50 dark:text-white/50 mb-4 max-w-3xl">
        From the double-entry books (Accounting → General Ledger), in {baseCurrency}. Only entries posted to the journal
        count. The PDF and CSV are the same files as on the Reports page.
      </p>
      <FolderTabs tabs={tabs} active={view} onChange={setView} />
      <TabFade tabKey={view}>
        {view === "pl" && <ProfitAndLossView departments={departments} projects={projects} />}
        {view === "bs" && <BalanceSheetView />}
        {view === "tb" && <TrialBalanceView />}
        {view === "gl" && <GeneralLedgerView />}
      </TabFade>
    </div>
  );
}
