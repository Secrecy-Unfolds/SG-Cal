import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { createCapitalBudget, listCapitalBudgetsPage } from "@/lib/capitalBudgets";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "accounting"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const page = Number(searchParams.get("page")) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;
  const { rows, total } = await listCapitalBudgetsPage(page, pageSize);
  return NextResponse.json({ budgets: rows, total });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can add budgets" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const label = typeof body?.label === "string" ? body.label.trim() : "";
  const periodStart = typeof body?.periodStart === "string" && body.periodStart ? body.periodStart : "";
  const periodEnd = typeof body?.periodEnd === "string" && body.periodEnd ? body.periodEnd : "";
  const productId = typeof body?.productId === "number" ? body.productId : null;
  const amount = typeof body?.amount === "number" ? body.amount : NaN;
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : "OMR";

  if (!periodStart || !periodEnd) {
    return NextResponse.json({ error: "A period start and end date are required" }, { status: 400 });
  }
  if (periodEnd < periodStart) {
    return NextResponse.json({ error: "Period end must be on or after period start" }, { status: 400 });
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "A positive amount is required" }, { status: 400 });
  }

  const budget = await createCapitalBudget({
    label,
    periodStart,
    periodEnd,
    productId,
    amount,
    currency,
    createdBy: session.uid,
  });
  return NextResponse.json({ budget }, { status: 201 });
}
