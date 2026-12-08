import { todayMuscat } from "@/lib/time";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { createInvoice, listInvoices } from "@/lib/invoices";
import type { LineItemInput } from "@/lib/invoices";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getRecordScopeForUser, type RecordScope } from "@/lib/orgScope";
import { goneMessage } from "@/lib/notFound";
import { withSaveKey } from "@/lib/saveKeyServer";
import { glActor, withGlPosting } from "@/lib/gl/postings";
import { checkPostingAccountChoice } from "@/lib/gl/accounts";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { closedPeriodError } from "@/lib/periodClosing";
import { isVatType } from "@/lib/invoicesDisplay";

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
  const { rows, total } = await listInvoices(scope, page, pageSize);
  return NextResponse.json({ invoices: rows, total });
}

function parseLineItems(value: unknown): LineItemInput[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const items: LineItemInput[] = [];
  for (const raw of value) {
    const description = typeof raw?.description === "string" ? raw.description.trim() : "";
    const quantity = typeof raw?.quantity === "number" ? raw.quantity : NaN;
    const unitPrice = typeof raw?.unitPrice === "number" ? raw.unitPrice : NaN;
    // 0.5.73: the line's VAT type (lib/invoicesDisplay.ts). Left out: a
    // vatRate above 0 (0.5.72's form) is standard, else outside scope.
    const vatType = raw?.vatType === undefined ? (typeof raw?.vatRate === "number" && raw.vatRate > 0 ? "standard" : "out_of_scope") : raw.vatType;
    if (!isVatType(vatType)) return null;
    if (!Number.isFinite(quantity) || quantity <= 0) return null;
    if (!Number.isFinite(unitPrice) || unitPrice < 0) return null;
    items.push({ description, quantity, unitPrice, vatType });
  }
  return items;
}

// Any Admin-level can create/send an invoice — confirmed 2026-09-16, no
// extra approval gate on the revenue side (unlike the expense-approval
// threshold, which is specifically about spend).
// withSaveKey: a retry from the same form after a lost reply gets the first
// reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("invoice", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can create invoices" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const customerId = typeof body?.customerId === "number" ? body.customerId : NaN;
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : "OMR";
  const date = typeof body?.date === "string" && body.date ? body.date : todayMuscat();
  const dueDate = typeof body?.dueDate === "string" && body.dueDate ? body.dueDate : null;
  // 0.5.75: the date of supply, when it differs from the invoice date.
  const supplyDate = typeof body?.supplyDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.supplyDate) ? body.supplyDate : null;
  const lineItems = parseLineItems(body?.lineItems);
  const projectId = typeof body?.projectId === "number" ? body.projectId : null;
  const teamId = typeof body?.teamId === "number" ? body.teamId : null;

  if (!Number.isInteger(customerId) || customerId <= 0) {
    return NextResponse.json({ error: "A valid customerId is required" }, { status: 400 });
  }
  if (!lineItems) {
    return NextResponse.json({ error: "At least one valid line item is required" }, { status: 400 });
  }
  const decimalsError = moneyDecimalsError(
    currency,
    Object.fromEntries(lineItems.map((li, i) => [`Line ${i + 1}'s unit price`, li.unitPrice]))
  );
  if (decimalsError) return NextResponse.json({ error: decimalsError }, { status: 400 });
  const periodError = await closedPeriodError(date);
  if (periodError) return NextResponse.json({ error: periodError }, { status: 400 });
  // 0.5.46: the income account its revenue posts to.
  const account = await checkPostingAccountChoice(body?.glAccountId, "income");
  if (!account.ok) return NextResponse.json({ error: account.error }, { status: 400 });

  try {
    const invoice = await withGlPosting(glActor(session), () => createInvoice({
      customerId,
      currency,
      date,
      dueDate,
      supplyDate,
      lineItems,
      createdBy: session.uid,
      projectId,
      teamId,
      glAccountId: account.id,
    }));
    return NextResponse.json({ invoice }, { status: 201 });
  } catch (err: any) {
    if (err?.message === "Customer not found") {
      return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
    }
    throw err;
  }
});
