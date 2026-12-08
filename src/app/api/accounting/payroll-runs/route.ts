import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { listPayrollRunsPage } from "@/lib/accounting";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { canAccessModule } from "@/lib/orgModules";

export const runtime = "nodejs";

// Organization structure Phase 4: a department-module "accounting" viewer
// can see the run list too (no per-employee salary in this row shape) — but
// running payroll (POST, below) stays Admin-level-only, untouched.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "accounting"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const page = Number(searchParams.get("page")) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;
  const { rows, total } = await listPayrollRunsPage(page, pageSize);
  return NextResponse.json({ runs: rows, total });
}

// 0.5.93 (payroll phase e; the user's flow): the one-click run is retired.
// Payroll is prepared by HR, verified by the accountant and released by the
// CEO or the Super Admin on the Payroll page (/payroll, lib/payrollBatches.ts).
export async function POST() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(
    { error: "Payroll is now prepared by HR, verified by the accountant and released by the CEO or the Super Admin (the Payroll page)." },
    { status: 410 }
  );
}
