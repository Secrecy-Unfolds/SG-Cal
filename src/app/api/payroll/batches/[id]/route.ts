import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getPayRates, payrollRoles } from "@/lib/payroll";
import { changeDraft, getBatch, payOfLine } from "@/lib/payrollBatches";
import { isAddition, type OneOffKind } from "@/lib/payrollDisplay";
import { payrollErrorResponse } from "../_errors";

export const runtime = "nodejs";

// One batch with its people and their pay at the current rates (as
// released, once released).
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const roles = await payrollRoles(session);
  if (!roles.isHr && !roles.isAccountant && !roles.isReleaser) return NextResponse.json({ error: "Only HR, the accountant or the releaser sees payroll" }, { status: 403 });
  const found = await getBatch(Number(params.id));
  if (!found) return NextResponse.json({ error: "That payroll no longer exists" }, { status: 404 });
  const rates = await getPayRates();
  const lines = found.lines.map((l) => {
    const p = payOfLine(l, rates);
    const t = (n: number) => n / 1000;
    return {
      ...l,
      pay: {
        basic: t(p.basicTh), allowances: t(p.allowancesTh), additions: t(p.additionsTh), unpaidDeduction: t(p.unpaidDeductionTh), gross: t(p.grossTh),
        siEmployee: t(p.siEmployeeTh), siEmployer: t(p.siEmployerTh), advance: t(p.advanceRepaymentTh), otherDeductions: t(p.otherDeductionsTh), net: t(p.netTh), employerCost: t(p.employerCostTh),
      },
    };
  });
  return NextResponse.json({ batch: found.batch, lines, roles, ratesConfirmed: rates.confirmed, uid: session.uid, isAddition: Object.fromEntries((["bonus", "overtime", "other_addition", "advance_repayment", "other_deduction"] as OneOffKind[]).map((k) => [k, isAddition(k)])) });
}

// A change to a batch being prepared (HR): { kind: "details" | "line" |
// "addItem" | "removeItem" | "removeLine" | "refresh", ... }.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await payrollRoles(session)).isHr) return NextResponse.json({ error: "Only HR prepares payroll" }, { status: 403 });
  const id = Number(params.id);
  const b = await req.json().catch(() => null);
  const num = (v: unknown) => (typeof v === "number" ? v : Number(v));
  try {
    switch (b?.kind) {
      case "details":
        await changeDraft(id, { kind: "details", payDate: typeof b.payDate === "string" && b.payDate ? b.payDate : null, financialAccountId: Number.isInteger(b.financialAccountId) ? b.financialAccountId : null });
        break;
      case "line":
        await changeDraft(id, { kind: "line", lineId: num(b.lineId), unpaidDays: b.unpaidDays === undefined ? undefined : num(b.unpaidDays), omani: typeof b.omani === "boolean" ? b.omani : undefined });
        break;
      case "addItem":
        await changeDraft(id, { kind: "addItem", lineId: num(b.lineId), itemKind: b.itemKind, label: typeof b.label === "string" ? b.label : "", amount: num(b.amount) });
        break;
      case "removeItem":
        await changeDraft(id, { kind: "removeItem", itemId: num(b.itemId) });
        break;
      case "removeLine":
        await changeDraft(id, { kind: "removeLine", lineId: num(b.lineId) });
        break;
      case "refresh":
        await changeDraft(id, { kind: "refresh" });
        break;
      default:
        return NextResponse.json({ error: "Unknown change" }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return payrollErrorResponse(err);
  }
}
