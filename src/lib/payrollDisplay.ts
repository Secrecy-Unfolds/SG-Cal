// Payroll (0.5.92+, phase e; the user's answers 2026-12-06 "1 1 1 1 1"):
// one person's pay for a month, worked out the same way on the screen and
// on the server. Client-safe and pure; all in thousandths.

// The Social Protection Fund rates (percent) and the monthly wage cap, from
// Settings. Pre-filled with the most consistent published figures for the
// user to confirm (2026-12-06: Omani employer 14.5%, employee 8%, on basic
// plus allowances up to OMR 3,000); expats' employer rate is 0 until set.
export type PayRates = { omaniEmployee: number; omaniEmployer: number; expatEmployer: number; wageCap: number | null };
export const DEFAULT_PAY_RATES: PayRates = { omaniEmployee: 8, omaniEmployer: 14.5, expatEmployer: 0, wageCap: 3000 };

export const ONE_OFF_KINDS = ["bonus", "overtime", "other_addition", "advance_repayment", "other_deduction"] as const;
export type OneOffKind = (typeof ONE_OFF_KINDS)[number];
export const ONE_OFF_LABELS: Record<OneOffKind, string> = {
  bonus: "Bonus",
  overtime: "Overtime",
  other_addition: "Other addition",
  advance_repayment: "Advance repayment",
  other_deduction: "Other deduction",
};
export const isAddition = (k: OneOffKind) => k === "bonus" || k === "overtime" || k === "other_addition";

export type PayInput = {
  basicTh: number;
  allowancesTh: number; // the fixed monthly allowances
  oneOffs: { kind: OneOffKind; amountTh: number }[];
  unpaidDays: number;
  omani: boolean;
};

export type PayResult = {
  basicTh: number;
  allowancesTh: number;
  additionsTh: number; // bonus, overtime, other
  unpaidDeductionTh: number; // basic ÷ 30 per unpaid day
  grossTh: number; // basic + allowances + additions − unpaid leave
  siWageTh: number; // basic + allowances, up to the cap
  siEmployeeTh: number;
  siEmployerTh: number;
  advanceRepaymentTh: number;
  otherDeductionsTh: number;
  netTh: number; // gross − employee social insurance − advance − other deductions
  employerCostTh: number; // gross + employer social insurance
};

const pct = (th: number, rate: number) => Math.round((th * rate) / 100);

export function computePay(i: PayInput, r: PayRates): PayResult {
  const sum = (k: (o: { kind: OneOffKind }) => boolean) => i.oneOffs.filter(k).reduce((s, o) => s + Math.max(0, o.amountTh), 0);
  const additionsTh = sum((o) => isAddition(o.kind));
  const advanceRepaymentTh = sum((o) => o.kind === "advance_repayment");
  const otherDeductionsTh = sum((o) => o.kind === "other_deduction");
  const unpaidDeductionTh = Math.min(i.basicTh, Math.round((i.basicTh * Math.max(0, i.unpaidDays)) / 30));
  const grossTh = i.basicTh + i.allowancesTh + additionsTh - unpaidDeductionTh;
  const capTh = r.wageCap === null ? Infinity : Math.round(r.wageCap * 1000);
  const siWageTh = Math.min(i.basicTh + i.allowancesTh, capTh);
  const siEmployeeTh = i.omani ? pct(siWageTh, r.omaniEmployee) : 0;
  const siEmployerTh = pct(siWageTh, i.omani ? r.omaniEmployer : r.expatEmployer);
  return {
    basicTh: i.basicTh,
    allowancesTh: i.allowancesTh,
    additionsTh,
    unpaidDeductionTh,
    grossTh,
    siWageTh,
    siEmployeeTh,
    siEmployerTh,
    advanceRepaymentTh,
    otherDeductionsTh,
    netTh: grossTh - siEmployeeTh - advanceRepaymentTh - otherDeductionsTh,
    employerCostTh: grossTh + siEmployerTh,
  };
}

// Calendar days of approved unpaid leave inside a month ("YYYY-MM"),
// overlapping requests counted once.
export function unpaidDaysInMonth(leaves: { start: string; end: string }[], month: string): number {
  const [y, m] = month.split("-").map(Number);
  const first = `${month}-01`;
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const days = new Set<string>();
  for (const l of leaves) {
    let d = l.start > first ? l.start : first;
    const end = l.end < last ? l.end : last;
    while (d <= end) {
      days.add(d);
      d = new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    }
  }
  return days.size;
}

// Leave types (0.5.92): only unpaid is deducted; only annual counts against
// the annual allowance.
export const LEAVE_TYPES = ["annual", "sick", "unpaid"] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];
export const LEAVE_TYPE_LABELS: Record<LeaveType, string> = { annual: "Annual", sick: "Sick", unpaid: "Unpaid" };
export const isLeaveType = (v: unknown): v is LeaveType => LEAVE_TYPES.includes(v as LeaveType);

// An IBAN as typed: letters and digits, spaces dropped, upper-cased; null if
// it isn't one (2 letters, 2 digits, then 11–30 letters or digits).
export function normalizeIban(value: string): string | null {
  const v = value.replace(/\s+/g, "").toUpperCase();
  if (v === "") return "";
  return /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(v) ? v : null;
}

// ---- Posting a released batch (0.5.93, part 2) ----

export type PayrollAccounts = {
  salaries: number; // 6100 Salaries and wages
  siExpense: number; // 6110 Employer social insurance
  siPayable: number; // 2320 Social insurance payable
  staffAdvances: number; // 1230 Staff advances
  salariesPayable: number; // 2310 Salaries payable
  bank: number; // the batch's bank or cash account
};

export type PostLine = { accountId: number; description: string; debitTh: number; creditTh: number; departmentId: number | null };

// The month's salaries (accrual) and their payment, per person so each
// line carries the person's Department:
// - accrual: Dr salaries (gross), Dr employer social insurance; Cr social
//   insurance payable (both shares), Cr staff advances (repaid), Cr salaries
//   (other deductions reduce the cost), Cr salaries payable (net);
// - payment: Dr salaries payable, Cr the bank (the total net).
export function payrollPostingLines(
  people: { username: string; departmentId: number | null; pay: PayResult }[],
  a: PayrollAccounts
): { accrual: PostLine[]; payment: PostLine[] } {
  const accrual: PostLine[] = [];
  const add = (accountId: number, description: string, debitTh: number, creditTh: number, departmentId: number | null) => {
    if (debitTh > 0 || creditTh > 0) accrual.push({ accountId, description, debitTh, creditTh, departmentId });
  };
  let netTotal = 0;
  for (const p of people) {
    const d = p.departmentId;
    add(a.salaries, p.username, p.pay.grossTh, 0, d);
    add(a.siExpense, p.username, p.pay.siEmployerTh, 0, d);
    add(a.siPayable, p.username, 0, p.pay.siEmployeeTh + p.pay.siEmployerTh, d);
    add(a.staffAdvances, p.username, 0, p.pay.advanceRepaymentTh, d);
    add(a.salaries, `${p.username}: deductions`, 0, p.pay.otherDeductionsTh, d);
    add(a.salariesPayable, p.username, 0, p.pay.netTh, d);
    netTotal += p.pay.netTh;
  }
  const payment: PostLine[] =
    netTotal > 0
      ? [
          { accountId: a.salariesPayable, description: "Salaries paid", debitTh: netTotal, creditTh: 0, departmentId: null },
          { accountId: a.bank, description: "Salaries paid", debitTh: 0, creditTh: netTotal, departmentId: null },
        ]
      : [];
  return { accrual, payment };
}
