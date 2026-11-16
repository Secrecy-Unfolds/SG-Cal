import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { createRequisition, listRequisitions } from "@/lib/purchaseRequisitions";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getRecordScopeForUser, type RecordScope } from "@/lib/orgScope";
import { getAdminLevelRecipientEmails, sendMailInBackground } from "@/lib/mailer";
import { requisitionSubmittedEmail } from "@/lib/procurementEmailTemplates";
import { withSaveKey } from "@/lib/saveKeyServer";

export const runtime = "nodejs";

// No hidden picker consumer found (grep confirmed) — always paginated now,
// same as GET /api/accounting/transactions.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "procurement"))) {
    return NextResponse.json({ error: "Only Admin-level accounts can view requisitions" }, { status: 403 });
  }

  // v4 per-record narrowing (lib/orgScope.ts) — same computation as the
  // Procurement server component and GET /api/purchase-orders.
  const scope: RecordScope = isAdminLevel(session.role)
    ? { kind: "all" }
    : getRecordScopeForUser(await loadOrgSnapshot(), session.uid);

  const { searchParams } = new URL(req.url);
  const page = Number(searchParams.get("page")) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;
  const { rows, total } = await listRequisitions(scope, page, pageSize);
  return NextResponse.json({ requisitions: rows, total });
}

// withSaveKey: a retry from the same form after a lost reply gets the first
// reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("requisition", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admin-level accounts can submit a requisition" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const productName = typeof body?.productName === "string" ? body.productName.trim() : "";
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  const quantityNeeded = Number.isFinite(body?.quantityNeeded) && body.quantityNeeded > 0 ? Math.floor(body.quantityNeeded) : 1;
  const quantityUnit = typeof body?.quantityUnit === "string" && body.quantityUnit.trim() ? body.quantityUnit.trim() : "pcs";
  const justification = typeof body?.justification === "string" ? body.justification.trim() : "";
  // v4 per-record narrowing (lib/orgScope.ts) — optional, no picker UI yet
  // (a later phase); a future picker has something to call.
  const projectId = Number.isFinite(body?.projectId) ? Number(body.projectId) : null;
  const teamId = Number.isFinite(body?.teamId) ? Number(body.teamId) : null;

  if (!productName) {
    return NextResponse.json({ error: "Product name is required" }, { status: 400 });
  }

  const requisition = await createRequisition({
    productName,
    description,
    quantityNeeded,
    quantityUnit,
    justification,
    requestedBy: session.uid,
    projectId,
    teamId,
  });

  const recipients = await getAdminLevelRecipientEmails("procurement");
  const { subject, html } = requisitionSubmittedEmail(requisition, session.username);
  sendMailInBackground({ to: recipients, subject, html });

  return NextResponse.json({ requisition }, { status: 201 });
});
