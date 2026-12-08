import { describe, expect, it } from "vitest";
import { DEFAULT_PAY_RATES, computePay, normalizeIban, unpaidDaysInMonth } from "@/lib/payrollDisplay";

// 0.5.92 (payroll, phase e): one person's month.
describe("computePay", () => {
  it("works out an Omani's pay with social insurance, an advance and unpaid leave", () => {
    const r = computePay(
      {
        basicTh: 600_000,
        allowancesTh: 150_000,
        oneOffs: [
          { kind: "overtime", amountTh: 45_000 },
          { kind: "advance_repayment", amountTh: 100_000 },
        ],
        unpaidDays: 2,
        omani: true,
      },
      DEFAULT_PAY_RATES
    );
    expect(r.unpaidDeductionTh).toBe(40_000); // 600 ÷ 30 × 2
    expect(r.grossTh).toBe(755_000); // 600 + 150 + 45 − 40
    expect(r.siWageTh).toBe(750_000);
    expect(r.siEmployeeTh).toBe(60_000); // 8%
    expect(r.siEmployerTh).toBe(108_750); // 14.5%
    expect(r.netTh).toBe(595_000); // 755 − 60 − 100
    expect(r.employerCostTh).toBe(863_750);
  });

  it("caps the social insurance wage, and charges expats only the employer rate", () => {
    const high = computePay({ basicTh: 4_000_000, allowancesTh: 0, oneOffs: [], unpaidDays: 0, omani: true }, DEFAULT_PAY_RATES);
    expect(high.siWageTh).toBe(3_000_000);
    expect(high.siEmployeeTh).toBe(240_000);
    const expat = computePay({ basicTh: 500_000, allowancesTh: 0, oneOffs: [], unpaidDays: 0, omani: false }, { ...DEFAULT_PAY_RATES, expatEmployer: 1 });
    expect(expat.siEmployeeTh).toBe(0);
    expect(expat.siEmployerTh).toBe(5_000);
    expect(expat.netTh).toBe(500_000);
  });

  it("never deducts more than the basic for unpaid leave", () => {
    expect(computePay({ basicTh: 300_000, allowancesTh: 0, oneOffs: [], unpaidDays: 45, omani: false }, DEFAULT_PAY_RATES).unpaidDeductionTh).toBe(300_000);
  });
});

describe("unpaidDaysInMonth and IBANs", () => {
  it("counts the month's calendar days once", () => {
    expect(unpaidDaysInMonth([{ start: "2026-11-29", end: "2026-12-02" }, { start: "2026-12-02", end: "2026-12-03" }], "2026-12")).toBe(3);
    expect(unpaidDaysInMonth([{ start: "2026-12-30", end: "2027-01-04" }], "2026-12")).toBe(2);
    expect(unpaidDaysInMonth([], "2026-12")).toBe(0);
  });
  it("reads an IBAN", () => {
    expect(normalizeIban("om81 0180 0000 0123 4567 890")).toBe("OM810180000001234567890");
    expect(normalizeIban("")).toBe("");
    expect(normalizeIban("12345")).toBeNull();
  });
});

// 0.5.92: sick and unpaid leave don't use the annual allowance.
import { computeLeaveBalance } from "@/lib/hrDisplay";
describe("leave balance by type", () => {
  it("counts only annual leave against the allowance", () => {
    const b = computeLeaveBalance(
      20,
      [
        { start_date: "2027-02-07", end_date: "2027-02-08", status: "approved", leave_type: "annual" },
        { start_date: "2027-02-14", end_date: "2027-02-15", status: "approved", leave_type: "unpaid" },
        { start_date: "2027-02-21", end_date: "2027-02-21", status: "pending", leave_type: "sick" },
        { start_date: "2027-02-22", end_date: "2027-02-22", status: "pending" },
      ],
      [],
      2027
    );
    expect(b).toMatchObject({ used: 2, pending: 1, remaining: 18 });
  });
});

// 0.5.93 (payroll part 2): posting a released batch.
import { payrollPostingLines } from "@/lib/payrollDisplay";
describe("payrollPostingLines", () => {
  const A = { salaries: 61, siExpense: 611, siPayable: 232, staffAdvances: 123, salariesPayable: 231, bank: 111 };
  it("balances, and pays the total net from the bank", () => {
    const pay = computePay(
      { basicTh: 600_000, allowancesTh: 150_000, oneOffs: [{ kind: "advance_repayment", amountTh: 100_000 }, { kind: "other_deduction", amountTh: 5_000 }], unpaidDays: 0, omani: true },
      DEFAULT_PAY_RATES
    );
    const expat = computePay({ basicTh: 400_000, allowancesTh: 0, oneOffs: [{ kind: "bonus", amountTh: 50_000 }], unpaidDays: 0, omani: false }, DEFAULT_PAY_RATES);
    const { accrual, payment } = payrollPostingLines(
      [
        { username: "zz_a", departmentId: 3, pay },
        { username: "zz_b", departmentId: null, pay: expat },
      ],
      A
    );
    const sum = (ls: { debitTh: number; creditTh: number }[]) => ls.reduce((s, l) => s + l.debitTh - l.creditTh, 0);
    expect(sum(accrual)).toBe(0);
    expect(sum(payment)).toBe(0);
    expect(payment[1]).toMatchObject({ accountId: 111, creditTh: pay.netTh + expat.netTh });
    // The expat has no employee share, and no zero lines are posted.
    expect(accrual.filter((l) => l.description === "zz_b").map((l) => l.accountId)).toEqual([61, 231]);
    expect(accrual.find((l) => l.description === "zz_a: deductions")).toMatchObject({ accountId: 61, creditTh: 5_000 });
  });
});
