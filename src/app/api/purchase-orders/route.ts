import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { createPurchaseOrderFromProduct, listPurchaseOrdersPage, listPurchaseOrdersScoped } from "@/lib/purchaseOrders";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { sendMailInBackground, getAdminLevelRecipientEmails } from "@/lib/mailer";
import { purchaseOrderCreatedEmail } from "@/lib/purchaseOrderEmailTemplates";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getRecordScopeForUser, type RecordScope } from "@/lib/orgScope";
import { withSaveKey } from "@/lib/saveKeyServer";

export const runtime = "nodejs";

// Dual-purpose, mirroring GET /api/projects: no `page` param (today no
// known caller, but kept future-proof/consistent with the other Group A
// list routes) returns the full unpaginated array; `page`/`pageSize`
// backs the Procurement page's paginated Purchase Orders table.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "procurement"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const pageParam = searchParams.get("page");
  // v4 per-record narrowing (lib/orgScope.ts) — Admin-level sees
  // everything; a plain viewer's scope depends on their Team/Project role.
  // Both forms apply it (0.5.29: the full list used to skip it).
  const scope: RecordScope = isAdminLevel(session.role)
    ? { kind: "all" }
    : getRecordScopeForUser(await loadOrgSnapshot(), session.uid);
  if (pageParam === null) {
    return NextResponse.json({ orders: await listPurchaseOrdersScoped(scope) });
  }
  const page = Number(pageParam) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;
  const { rows, total } = await listPurchaseOrdersPage(scope, page, pageSize);
  return NextResponse.json({ orders: rows, total });
}

// withSaveKey: a retry from the same form after a lost reply gets the first
// reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("purchase-order", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can send products to Procurement" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const productId = typeof body?.productId === "number" ? body.productId : null;
  if (!productId) {
    return NextResponse.json({ error: "productId is required" }, { status: 400 });
  }
  const teamId = typeof body?.teamId === "number" ? body.teamId : null;
  const departmentId = typeof body?.departmentId === "number" ? body.departmentId : null;

  const result = await createPurchaseOrderFromProduct(productId, session.uid, teamId, departmentId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  const recipients = await getAdminLevelRecipientEmails("procurement");
  const { subject, html } = purchaseOrderCreatedEmail(result.po);
  sendMailInBackground({ to: recipients, subject, html });

  return NextResponse.json({ order: result.po }, { status: 201 });
});
