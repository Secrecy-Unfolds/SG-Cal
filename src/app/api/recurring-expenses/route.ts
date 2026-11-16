import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { createRecurringExpense, listRecurringExpenses } from "@/lib/recurringExpenses";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { isRecurringExpenseFrequency } from "@/lib/accountingDisplay";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getRecordScopeForUser, type RecordScope } from "@/lib/orgScope";
import { withSaveKey } from "@/lib/saveKeyServer";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const isAdmin = isAdminLevel(session.role);
  if (!isAdmin && !(await canAccessModule(session, "accounting"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const page = Number(searchParams.get("page")) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;
  // v4 per-record narrowing (lib/orgScope.ts) — Admin-level sees everything;
  // a plain viewer's scope depends on their Team/Project role.
  const scope: RecordScope = isAdmin ? { kind: "all" } : getRecordScopeForUser(await loadOrgSnapshot(), session.uid);
  const { rows, total } = await listRecurringExpenses(scope, page, pageSize);
  return NextResponse.json({ recurring: rows, total });
}

// withSaveKey (0.4.83): a retry from the same form after a lost reply gets the
// first reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("recurring-expense", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can add recurring expenses" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  const category = typeof body?.category === "string" ? body.category.trim() : "";
  const amount = typeof body?.amount === "number" ? body.amount : NaN;
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : "OMR";
  const frequency = isRecurringExpenseFrequency(body?.frequency) ? body.frequency : null;
  const nextRunDate = typeof body?.nextRunDate === "string" && body.nextRunDate ? body.nextRunDate : "";
  const projectId = typeof body?.projectId === "number" ? body.projectId : null;
  const teamId = typeof body?.teamId === "number" ? body.teamId : null;

  if (!frequency) {
    return NextResponse.json({ error: "frequency must be weekly, monthly, quarterly, or yearly" }, { status: 400 });
  }
  if (!nextRunDate) return NextResponse.json({ error: "A first run date is required" }, { status: 400 });
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "A positive amount is required" }, { status: 400 });
  }

  const recurring = await createRecurringExpense({
    description,
    category,
    amount,
    currency,
    frequency,
    nextRunDate,
    createdBy: session.uid,
    projectId,
    teamId,
  });
  return NextResponse.json({ recurring }, { status: 201 });
});
