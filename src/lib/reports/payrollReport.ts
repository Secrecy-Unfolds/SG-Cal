import { listPayrollLinesForReport } from "@/lib/accounting";
import { canAccessModule } from "@/lib/orgModules";
import { formatMoney } from "@/lib/procurementDisplay";
import { addTo, dateRangeParams, describeRange, type ReportDefinition } from "@/lib/reports/context";
import type { ReportColumn, ReportRow, ReportTable } from "@/lib/reports/types";
import { formatAmount } from "@/lib/moneyPrecision";

// "Finance: payroll" (first batch, 2026-11-17): a summary per payroll run
// (month, who ran it, people paid, total per currency) for a range of
// months. Who sees whose salary follows the app: Admin-level also gets the
// per-person salary lines; a department accounting viewer gets the run
// totals only, the same as their Ledger, where payroll lines show
// "Payroll (employee detail hidden)" (lib/accounting.ts,
// redactPayrollTransactionsForViewer).

function perCurrency(totals: Map<string, number>): string {
  if (totals.size === 0) return "—";
  return Array.from(totals, ([c, v]) => formatMoney(v, c)).join(" · ");
}

// "2026-11-01" → "Nov 2026".
function monthLabel(runMonth: string): string {
  const d = new Date(`${runMonth.slice(0, 10)}T00:00:00Z`);
  return isNaN(d.getTime()) ? runMonth : d.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}

const RUN_COLUMNS: ReportColumn[] = [
  { key: "month", header: "Month", type: "date", width: 1 },
  { key: "run_by", header: "Run by", type: "text", width: 1.2 },
  { key: "people", header: "People paid", type: "integer", width: 0.9 },
  { key: "total", header: "Total", type: "money", currencyKey: "currency", width: 1.4 },
  { key: "currency", header: "Currency", type: "text", width: 0.8 },
];

const LINE_COLUMNS: ReportColumn[] = [
  { key: "month", header: "Month", type: "date", width: 1 },
  { key: "employee", header: "Employee", type: "text", width: 1.6 },
  { key: "username", header: "Username", type: "text", width: 1.2 },
  { key: "department", header: "Department", type: "text", width: 1.6 },
  { key: "amount", header: "Salary", type: "money", currencyKey: "currency", width: 1.3 },
  { key: "currency", header: "Currency", type: "text", width: 0.8 },
];

export const payrollReport: ReportDefinition = {
  catalog: {
    key: "payroll",
    label: "Payroll summary",
    group: "Finance",
    description:
      "Each payroll run in a range of months: people paid and the total per currency. Admins also get each person's salary line.",
    fields: [
      { key: "from", label: "Months from", type: "date", required: true, defaultValue: "yearStart" },
      { key: "to", label: "Months to", type: "date", required: true, defaultValue: "today" },
    ],
  },

  async canRun(ctx) {
    return ctx.isAdmin || canAccessModule(ctx.session, "accounting");
  },

  async build(params, ctx) {
    const { from, to } = dateRangeParams(params, true, { from: "Months from", to: "Months to" });
    // A run is dated the 1st of its month: widen `from` to its month's 1st
    // so "from 15 Nov" still includes November's run.
    const fromMonth = `${from!.slice(0, 7)}-01`;
    const { runs, lines } = await listPayrollLinesForReport(fromMonth, to!);

    const totals = new Map<string, number>();
    const perRun = new Map<string, { month: string; run_by: string | null; people: number; total: number; currency: string }>();
    for (const r of runs) {
      // A run with no salaries posted still shows, with nobody paid.
      if (!lines.some((l) => l.run_id === r.id)) {
        perRun.set(`${r.id}|`, { month: r.run_month, run_by: r.run_by_username, people: 0, total: 0, currency: "" });
      }
    }
    for (const l of lines) {
      const amount = parseFloat(l.amount);
      addTo(totals, l.currency, amount);
      const key = `${l.run_id}|${l.currency}`;
      const run = perRun.get(key) ?? { month: l.run_month, run_by: l.run_by_username, people: 0, total: 0, currency: l.currency };
      run.people += 1;
      run.total += amount;
      perRun.set(key, run);
    }
    const runRows: ReportRow[] = [...perRun.values()]
      .sort((a, b) => a.month.localeCompare(b.month) || a.currency.localeCompare(b.currency))
      .map((r) => ({
        month: r.month.slice(0, 10),
        run_by: r.run_by,
        people: r.people,
        total: r.currency ? formatAmount(r.total, r.currency) : null,
        currency: r.currency || null,
      }));

    const runsTable: ReportTable = {
      kind: "table",
      title: "Payroll runs",
      columns: RUN_COLUMNS,
      rows: runRows,
      emptyText: "No payroll runs in this range.",
    };
    const linesTable: ReportTable = {
      kind: "table",
      title: "Salaries paid",
      columns: LINE_COLUMNS,
      rows: lines.map((l) => ({
        month: l.run_month.slice(0, 10),
        employee: l.employee_name ?? l.employee_username ?? l.description.replace(/^Salary — /, ""),
        username: l.employee_username,
        department: l.department_name,
        amount: l.amount,
        currency: l.currency,
      })),
      emptyText: "No salaries paid in this range.",
    };

    const months = runs.map((r) => monthLabel(r.run_month));
    return {
      title: "Payroll Summary",
      subtitle: `Runs for ${describeRange(fromMonth, to, "")}${ctx.isAdmin ? "" : " · totals only"}`,
      filenameBase: `payroll-${fromMonth}-to-${to}`,
      summary: [
        { label: "Payroll runs", value: String(runs.length) },
        { label: "Months", value: months.length ? `${months[0]} to ${months[months.length - 1]}` : "—" },
        { label: "Salary lines", value: String(lines.length) },
        { label: "Total paid", value: perCurrency(totals) },
      ],
      // Per-person salaries only for Admin-level (same as the app).
      sections: ctx.isAdmin ? [runsTable, linesTable] : [runsTable],
      csv: ctx.isAdmin ? linesTable : runsTable,
    };
  },
};
