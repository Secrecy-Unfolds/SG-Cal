import { listTransactionsForReport, redactPayrollTransactionsForViewer, type TransactionType } from "@/lib/accounting";
import { TRANSACTION_STATUS_LABELS, type TransactionStatus } from "@/lib/accountingDisplay";
import { canAccessModule } from "@/lib/orgModules";
import { getDepartmentById } from "@/lib/org";
import { formatMoney } from "@/lib/procurementDisplay";
import {
  addTo,
  dateRangeParams,
  describeRange,
  idParam,
  oneOfParam,
  type ReportDefinition,
} from "@/lib/reports/context";
import type { ReportColumn, ReportRow, ReportTable } from "@/lib/reports/types";
import { formatAmount } from "@/lib/moneyPrecision";

// "Finance: ledger" (first batch, 2026-11-17): the transactions this viewer's
// Ledger lists, for a date range. Same module access, same Team/Project
// narrowing, and a non-admin still sees payroll lines without the employee's
// name (redactPayrollTransactionsForViewer), exactly as on the Ledger tab.
// Totals count approved transactions only; pending and rejected ones are
// listed with their status but aren't money that moved yet.

const TYPES = ["income", "expense"] as const;
const STATUSES = ["approved", "pending", "rejected"] as const;
const TYPE_LABELS: Record<TransactionType, string> = { income: "Income", expense: "Expense" };

function perCurrency(totals: Map<string, number>): string {
  if (totals.size === 0) return "—";
  return Array.from(totals, ([c, v]) => formatMoney(v, c)).join(" · ");
}

const TRANSACTION_COLUMNS: ReportColumn[] = [
  { key: "date", header: "Date", type: "date", width: 1 },
  { key: "type", header: "Type", type: "text", width: 0.8 },
  { key: "category", header: "Category", type: "text", width: 1.2 },
  { key: "description", header: "Description", type: "text", width: 2.6 },
  { key: "amount", header: "Amount", type: "money", currencyKey: "currency", width: 1.3 },
  { key: "currency", header: "Currency", type: "text", width: 0.7 },
  { key: "vat_amount", header: "VAT", type: "money", currencyKey: "currency", width: 1 },
  { key: "status", header: "Status", type: "text", width: 0.9 },
  { key: "account", header: "Account", type: "text", width: 1.1 },
  { key: "department", header: "Department", type: "text", width: 1.3 },
  { key: "project", header: "Project", type: "text", width: 1.1 },
  { key: "team", header: "Team", type: "text", width: 0.9 },
  { key: "created_by", header: "Entered by", type: "text", width: 1 },
];

export const ledgerReport: ReportDefinition = {
  catalog: {
    key: "ledger",
    label: "Ledger",
    group: "Finance",
    description:
      "Income and expense transactions for a date range, with totals per category. Totals count approved transactions only.",
    fields: [
      { key: "from", label: "From", type: "date", required: true, defaultValue: "monthStart" },
      { key: "to", label: "To", type: "date", required: true, defaultValue: "today" },
      {
        key: "type",
        label: "Type",
        type: "select",
        allLabel: "Income and expenses",
        options: TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] })),
      },
      {
        key: "status",
        label: "Status",
        type: "select",
        allLabel: "Any status",
        options: STATUSES.map((s) => ({ value: s, label: TRANSACTION_STATUS_LABELS[s] })),
      },
      { key: "departmentId", label: "Department", type: "source", source: "departments", allLabel: "All departments" },
    ],
  },

  async canRun(ctx) {
    return ctx.isAdmin || canAccessModule(ctx.session, "accounting");
  },

  async build(params, ctx) {
    const { from, to } = dateRangeParams(params, true);
    const type = oneOfParam<TransactionType>(params, "type", "Type", TYPES);
    const status = oneOfParam<TransactionStatus>(params, "status", "Status", STATUSES);
    const departmentId = idParam(params, "departmentId", "Department");

    const [rows, department] = await Promise.all([
      listTransactionsForReport(await ctx.recordScope(), { from: from!, to: to!, type, status, departmentId }),
      departmentId ? getDepartmentById(departmentId) : Promise.resolve(null),
    ]);
    const transactions = redactPayrollTransactionsForViewer(rows, ctx.isAdmin);

    const income = new Map<string, number>();
    const expense = new Map<string, number>();
    const byCategory = new Map<string, { type: TransactionType; category: string; currency: string; count: number; total: number }>();
    let pending = 0;
    for (const t of transactions) {
      if (t.status === "pending") pending += 1;
      if (t.status !== "approved") continue;
      const amount = parseFloat(t.amount);
      addTo(t.type === "income" ? income : expense, t.currency, amount);
      const key = `${t.type}|${t.category}|${t.currency}`;
      const group = byCategory.get(key) ?? { type: t.type, category: t.category, currency: t.currency, count: 0, total: 0 };
      group.count += 1;
      group.total += amount;
      byCategory.set(key, group);
    }
    const net = new Map<string, number>();
    for (const [c, v] of income) addTo(net, c, v);
    for (const [c, v] of expense) addTo(net, c, -v);

    const categoryRows: ReportRow[] = [...byCategory.values()]
      .sort((a, b) => a.type.localeCompare(b.type) || a.category.localeCompare(b.category) || a.currency.localeCompare(b.currency))
      .map((g) => ({
        type: TYPE_LABELS[g.type],
        category: g.category || "(none)",
        count: g.count,
        total: formatAmount(g.total, g.currency),
        currency: g.currency,
      }));

    const transactionsTable: ReportTable = {
      kind: "table",
      title: "Transactions",
      columns: TRANSACTION_COLUMNS,
      rows: transactions.map((t) => ({
        date: t.date,
        type: TYPE_LABELS[t.type],
        category: t.category,
        description: t.description,
        amount: t.amount,
        currency: t.currency,
        vat_amount: t.vat_amount,
        status: TRANSACTION_STATUS_LABELS[t.status],
        account: t.financial_account_name,
        department: t.department_name,
        project: t.project_name,
        team: t.team_name,
        created_by: t.created_by_username,
      })),
      emptyText: "No transactions in this period.",
    };

    return {
      title: "Ledger",
      subtitle: [
        describeRange(from, to, ""),
        `Type: ${type ? TYPE_LABELS[type] : "Income and expenses"}`,
        `Status: ${status ? TRANSACTION_STATUS_LABELS[status] : "Any"}`,
        `Department: ${department?.name ?? "All"}`,
      ].join(" · "),
      filenameBase: `ledger-${from}-to-${to}`,
      landscape: true,
      summary: [
        { label: "Transactions", value: String(transactions.length) },
        { label: "Income (approved)", value: perCurrency(income) },
        { label: "Expenses (approved)", value: perCurrency(expense) },
        { label: "Net (approved)", value: perCurrency(net) },
        { label: "Pending approval", value: String(pending) },
      ],
      sections: [
        {
          kind: "table",
          title: "Totals by category (approved)",
          columns: [
            { key: "type", header: "Type", type: "text" },
            { key: "category", header: "Category", type: "text", width: 2 },
            { key: "count", header: "Transactions", type: "integer" },
            { key: "total", header: "Total", type: "money", currencyKey: "currency", width: 1.5 },
            { key: "currency", header: "Currency", type: "text" },
          ],
          rows: categoryRows,
          emptyText: "No approved transactions in this period.",
        },
        transactionsTable,
      ],
      csv: transactionsTable,
    };
  },
};
