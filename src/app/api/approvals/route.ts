import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { approvalQueue } from "@/lib/approvals";
import { paymentRunRoles, runsWaitingForRelease } from "@/lib/paymentRuns";
import { batchesWaitingFor } from "@/lib/payrollBatches";
import { payrollRoles } from "@/lib/payroll";

export const runtime = "nodejs";

// What's waiting for the signed-in person's decision (0.5.88, F6 phase b):
// each document's current step, when it's theirs (its manager, the CEO, or
// the Super Admin). Anyone signed in; the list is only their own.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // 0.5.91 (A3): payment runs waiting for release (the CEO, the Super
  // Admin), and whether this person prepares runs (a link for them).
  // 0.5.93: payroll waiting for this person (the accountant to verify, the
  // CEO or the Super Admin to release), and a Payroll link for its roles.
  const [items, runs, roles, payroll, pRoles] = await Promise.all([
    approvalQueue(session),
    runsWaitingForRelease(session),
    paymentRunRoles(session),
    batchesWaitingFor(session),
    payrollRoles(session),
  ]);
  return NextResponse.json({ items, runs, canPrepareRuns: roles.canPrepare, payroll, hasPayroll: pRoles.isHr || pRoles.isAccountant || pRoles.isReleaser });
}
