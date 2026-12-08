import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { createProduct, isProcurementStatus, listProducts, listProductsPage } from "@/lib/procurement";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { getAdminLevelRecipientEmails, sendMailInBackground } from "@/lib/mailer";
import { productCreatedEmail } from "@/lib/procurementEmailTemplates";
import { withSaveKey } from "@/lib/saveKeyServer";
import { moneyDecimalsError } from "@/lib/moneyPrecision";

export const runtime = "nodejs";

function parseProductBody(body: any) {
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const pictureUrl = typeof body?.pictureUrl === "string" && body.pictureUrl.trim() ? body.pictureUrl.trim() : null;
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  const requiredFor = typeof body?.requiredFor === "string" ? body.requiredFor.trim() : "";
  const projectId = typeof body?.projectId === "number" ? body.projectId : null;
  const requiredBy = typeof body?.requiredBy === "string" && body.requiredBy ? body.requiredBy : null;
  const quantityNeeded = Number.isFinite(body?.quantityNeeded) && body.quantityNeeded > 0 ? Math.floor(body.quantityNeeded) : 1;
  const quantityUnit = typeof body?.quantityUnit === "string" && body.quantityUnit.trim() ? body.quantityUnit.trim() : "pcs";
  const customsNotes = typeof body?.customsNotes === "string" ? body.customsNotes.trim() : "";
  const unitPrice = Number.isFinite(body?.unitPrice) ? body.unitPrice : null;
  const shippingCost = Number.isFinite(body?.shippingCost) ? body.shippingCost : null;
  const customsCost = Number.isFinite(body?.customsCost) ? body.customsCost : null;
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : "OMR";
  const purchaseDateExpected =
    typeof body?.purchaseDateExpected === "string" && body.purchaseDateExpected ? body.purchaseDateExpected : null;
  const expectedArrival =
    typeof body?.expectedArrival === "string" && body.expectedArrival ? body.expectedArrival : null;
  const status = isProcurementStatus(body?.status) ? body.status : "planning";
  const preferenceRemarks = typeof body?.preferenceRemarks === "string" ? body.preferenceRemarks.trim() : "";
  const notificationsMuted = typeof body?.notificationsMuted === "boolean" ? body.notificationsMuted : false;

  return {
    name,
    pictureUrl,
    description,
    requiredFor,
    projectId,
    requiredBy,
    quantityNeeded,
    quantityUnit,
    customsNotes,
    unitPrice,
    shippingCost,
    customsCost,
    currency,
    purchaseDateExpected,
    expectedArrival,
    status,
    preferenceRemarks,
    notificationsMuted,
  };
}

// Dual-purpose, mirroring GET /api/projects: no `page` param returns the
// full unpaginated array (accounting/page.tsx's Capital Budgets product
// picker calls listProducts() directly via a server component, not this
// route, but this route is kept dual-purpose for consistency/future-proofing
// with the other Group A list routes); `page`/`pageSize` backs the
// Procurement page's paginated Products table.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "procurement"))) {
    return NextResponse.json({ error: "Only Admin-level accounts can view procurement planning" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const pageParam = searchParams.get("page");
  if (pageParam === null) {
    return NextResponse.json({ products: await listProducts() });
  }
  const page = Number(pageParam) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;
  const { rows, total } = await listProductsPage(page, pageSize);
  return NextResponse.json({ products: rows, total });
}

// withSaveKey (0.4.83): a retry from the same form after a lost reply gets the
// first reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("product", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admin-level accounts can add products" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const input = parseProductBody(body);
  if (!input.name) {
    return NextResponse.json({ error: "Product name is required" }, { status: 400 });
  }
  const decimalsError = moneyDecimalsError(input.currency, {
    "Unit price": input.unitPrice,
    "Shipping cost": input.shippingCost,
    "Customs cost": input.customsCost,
  });
  if (decimalsError) return NextResponse.json({ error: decimalsError }, { status: 400 });

  const product = await createProduct({ ...input, createdBy: session.uid });

  if (!product.notifications_muted) {
    const recipients = await getAdminLevelRecipientEmails("procurement");
    const { subject, html } = productCreatedEmail(product, session.username);
    sendMailInBackground({ to: recipients, subject, html });
  }

  return NextResponse.json({ product }, { status: 201 });
});
