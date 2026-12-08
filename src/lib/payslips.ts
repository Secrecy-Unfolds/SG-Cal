import { query } from "@/lib/db";
import { payrollRoles } from "@/lib/payroll";
import { ONE_OFF_LABELS, isAddition, type OneOffKind } from "@/lib/payrollDisplay";
import type { ReportResult, ReportTable } from "@/lib/reports/types";
import type { UserRole } from "@/lib/users";
import { formatAmount } from "@/lib/moneyPrecision";

// Payslips and the bank transfer list (0.5.94, payroll phase e part 3; the
// user: a PDF per person once released, each employee seeing their own under
// Profile; the release gives a bank transfer list to upload to the bank).
// From the figures kept at release, never recalculated.

type Session = { uid: number; role: UserRole; username: string };

type SlipLine = {
  id: number;
  run_id: number;
  user_id: number | null;
  username: string;
  department_name: string | null;
  basic: string;
  allowances: string;
  unpaid_days: string;
  omani: boolean;
  gross: string;
  si_employee: string;
  si_employer: string;
  net: string;
  employer_cost: string;
  run_month: string;
  pay_date: string | null;
  currency: string;
};

const SLIP_SELECT = `
  SELECT l.id, l.run_id, l.user_id, l.username, d.name AS department_name, l.basic::text, l.allowances::text, l.unpaid_days::text, l.omani,
         l.gross::text, l.si_employee::text, l.si_employer::text, l.net::text, l.employer_cost::text,
         r.run_month::text, r.pay_date::text, r.currency
  FROM payroll_lines l JOIN payroll_runs r ON r.id = l.run_id
  LEFT JOIN departments d ON d.id = l.department_id
  WHERE r.status = 'released'`;

// The person themselves, HR, the accountant or the releaser.
export async function canSeePayslip(session: Session, line: { user_id: number | null }): Promise<boolean> {
  if (line.user_id === session.uid) return true;
  const roles = await payrollRoles(session);
  return roles.isHr || roles.isAccountant || roles.isReleaser;
}

export async function getPayslipLine(lineId: number): Promise<SlipLine | null> {
  return (await query<SlipLine>(`${SLIP_SELECT} AND l.id = $1`, [lineId])).rows[0] ?? null;
}

export async function listMyPayslips(uid: number): Promise<{ id: number; run_month: string; pay_date: string | null; net: string; currency: string }[]> {
  return (await query<SlipLine>(`${SLIP_SELECT} AND l.user_id = $1 ORDER BY r.run_month DESC`, [uid])).rows.map((l) => ({
    id: l.id,
    run_month: l.run_month,
    pay_date: l.pay_date,
    net: l.net,
    currency: l.currency,
  }));
}

const monthName = (runMonth: string) => new Date(`${runMonth}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

// The payslip as a report (the app's PDF builder): earnings, deductions,
// net, and the employer's social insurance for information. No staff name in
// its stamp beyond the employee's own (it leaves the company with them).
export async function payslipReport(line: SlipLine): Promise<ReportResult> {
  const items = (
    await query<{ kind: OneOffKind; label: string; amount: string }>(`SELECT kind, label, amount::text FROM payroll_line_items WHERE line_id = $1 ORDER BY id`, [line.id])
  ).rows;
  const th = (v: string | number) => Math.round(Number(v) * 1000);
  const unpaidTh = Math.min(th(line.basic), Math.round((th(line.basic) * Number(line.unpaid_days)) / 30));
  const rows: { item: string; earning: number | null; deduction: number | null; currency: string }[] = [
    { item: "Basic salary", earning: Number(line.basic), deduction: null, currency: line.currency },
    ...(th(line.allowances) > 0 ? [{ item: "Allowances", earning: Number(line.allowances), deduction: null, currency: line.currency }] : []),
    ...items
      .filter((i) => isAddition(i.kind))
      .map((i) => ({ item: `${ONE_OFF_LABELS[i.kind]}${i.label ? ` (${i.label})` : ""}`, earning: Number(i.amount), deduction: null, currency: line.currency })),
    ...(unpaidTh > 0 ? [{ item: `Unpaid leave (${Number(line.unpaid_days)} day${Number(line.unpaid_days) === 1 ? "" : "s"})`, earning: null, deduction: unpaidTh / 1000, currency: line.currency }] : []),
    ...(th(line.si_employee) > 0 ? [{ item: "Social insurance (employee share)", earning: null, deduction: Number(line.si_employee), currency: line.currency }] : []),
    ...items
      .filter((i) => !isAddition(i.kind))
      .map((i) => ({ item: `${ONE_OFF_LABELS[i.kind]}${i.label ? ` (${i.label})` : ""}`, earning: null, deduction: Number(i.amount), currency: line.currency })),
  ];
  const table: ReportTable = {
    kind: "table",
    title: "Earnings and deductions",
    columns: [
      { key: "item", header: "Item", type: "text", width: 3 },
      { key: "earning", header: "Earnings", type: "money", currencyKey: "currency", decimals: 3 },
      { key: "deduction", header: "Deductions", type: "money", currencyKey: "currency", decimals: 3 },
    ],
    rows,
  };
  const money = (v: string) => `${Number(v).toFixed(3)} ${line.currency}`;
  const month = monthName(line.run_month);
  return {
    title: `Payslip — ${month}`,
    subtitle: `${line.username}${line.department_name ? ` · ${line.department_name}` : ""}`,
    filenameBase: `payslip-${line.run_month.slice(0, 7)}-${line.username}`,
    summary: [
      { label: "Net pay", value: money(line.net) },
      { label: "Gross pay", value: money(line.gross) },
      { label: "Paid on", value: line.pay_date ?? "—" },
    ],
    sections: [
      table,
      {
        kind: "fields",
        title: "For information",
        fields: [
          { label: "Employer's social insurance", value: money(line.si_employer) },
          { label: "Cost to the company", value: money(line.employer_cost) },
          { label: "Social insurance", value: line.omani ? "Omani (employee and employer shares)" : "Expat (employer share only)" },
        ],
      },
    ],
    csv: table,
  };
}

// The bank transfer list for a released batch: each person's bank, IBAN and
// net pay, with a reference.
export async function bankFileTable(runId: number): Promise<ReportTable | null> {
  const run = (await query<{ run_month: string; status: string; currency: string }>(`SELECT run_month::text, status, currency FROM payroll_runs WHERE id = $1`, [runId])).rows[0];
  if (!run || run.status !== "released") return null;
  const rows = (
    await query<{ username: string; name: string; bank_name: string | null; iban: string | null; net: string }>(
      `SELECT l.username, COALESCE(NULLIF(u.name, ''), l.username) AS name, p.bank_name, p.iban, l.net::text
       FROM payroll_lines l LEFT JOIN users u ON u.id = l.user_id LEFT JOIN employee_pay_details p ON p.user_id = l.user_id
       WHERE l.run_id = $1 ORDER BY l.username`,
      [runId]
    )
  ).rows;
  return {
    kind: "table",
    columns: [
      { key: "name", header: "Name", type: "text" },
      { key: "bank", header: "Bank", type: "text" },
      { key: "iban", header: "IBAN", type: "text" },
      // In the currency's own decimals ("550.000" for the rial), as bank
      // upload files expect.
      { key: "amount", header: "Amount", type: "text" },
      { key: "currency", header: "Currency", type: "text" },
      { key: "reference", header: "Reference", type: "text" },
    ],
    rows: rows.map((r) => ({
      name: r.name,
      bank: r.bank_name ?? "",
      iban: r.iban ?? "",
      amount: formatAmount(r.net, run.currency),
      currency: run.currency,
      reference: `Salary ${run.run_month.slice(0, 7)}`,
    })),
  };
}
