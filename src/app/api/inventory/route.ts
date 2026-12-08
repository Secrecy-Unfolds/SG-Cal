import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { createInventoryItem, isAssetType, listInventoryItems, listInventoryItemsPage } from "@/lib/inventory";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getRecordScopeForUser, isRecordInScope, type RecordScope } from "@/lib/orgScope";
import { getAdminLevelRecipientEmails, sendMailInBackground } from "@/lib/mailer";
import { inventoryItemCreatedEmail } from "@/lib/inventoryEmailTemplates";
import { withSaveKey } from "@/lib/saveKeyServer";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { equipmentAccountError } from "@/lib/fixedAssets";
import { glActor, withGlPosting } from "@/lib/gl/postings";

export const runtime = "nodejs";

// Dual-purpose, mirroring GET /api/projects: no `page` param (today no
// known caller, but kept future-proof/consistent with the other Group A
// list routes) returns the full unpaginated array, narrowed to the viewer's scope like
// the paginated form (0.5.31); `page`/`pageSize` backs the Inventory
// page's own paginated table and IS scoped (v4 per-record narrowing,
// lib/orgScope.ts).
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "inventory"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const pageParam = searchParams.get("page");
  // v4 per-record narrowing for both forms (0.5.31: the full list used to
  // skip it, so anyone with the module could fetch every team's items).
  const scope: RecordScope = isAdminLevel(session.role)
    ? { kind: "all" }
    : getRecordScopeForUser(await loadOrgSnapshot(), session.uid);
  if (pageParam === null) {
    return NextResponse.json({ items: (await listInventoryItems()).filter((i) => isRecordInScope(scope, i)) });
  }
  const page = Number(pageParam) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;
  const { rows, total } = await listInventoryItemsPage(scope, page, pageSize);
  return NextResponse.json({ items: rows, total });
}

// withSaveKey (0.4.83): a retry from the same form after a lost reply gets the
// first reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("inventory-item", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can add items" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const assetType = isAssetType(body?.assetType) ? body.assetType : "consumable";
  const quantity = typeof body?.quantity === "number" ? body.quantity : 1;
  const quantityUnit = typeof body?.quantityUnit === "string" && body.quantityUnit.trim() ? body.quantityUnit.trim() : "pcs";
  const purchaseCost = typeof body?.purchaseCost === "number" ? body.purchaseCost : null;
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : "OMR";
  const purchaseDate = typeof body?.purchaseDate === "string" && body.purchaseDate ? body.purchaseDate : null;
  const currentValue = typeof body?.currentValue === "number" ? body.currentValue : null;
  const usefulLifeMonths = typeof body?.usefulLifeMonths === "number" ? body.usefulLifeMonths : null;
  const location = typeof body?.location === "string" ? body.location.trim() : "";
  const facilityId = Number.isFinite(body?.facilityId) ? Number(body.facilityId) : null;
  const notes = typeof body?.notes === "string" ? body.notes.trim() : "";
  // 0.5.84 (A7): a depreciating asset's equipment account; left out, kept.
  const equipmentAccountId =
    body?.equipmentAccountId === undefined ? undefined : Number.isInteger(body.equipmentAccountId) && body.equipmentAccountId > 0 ? (body.equipmentAccountId as number) : null;
  // v4 per-record narrowing (lib/orgScope.ts) — optional, no picker UI yet
  // (a later phase); a future picker has something to call.
  const projectId = Number.isFinite(body?.projectId) ? Number(body.projectId) : null;
  const teamId = Number.isFinite(body?.teamId) ? Number(body.teamId) : null;
  const departmentId = Number.isFinite(body?.departmentId) ? Number(body.departmentId) : null;

  if (!name) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }
  const decimalsError = moneyDecimalsError(currency, { "Purchase cost": purchaseCost, "Current value": currentValue });
  if (decimalsError) return NextResponse.json({ error: decimalsError }, { status: 400 });
  if (assetType === "depreciating" && equipmentAccountId) {
    const accountError = await equipmentAccountError(equipmentAccountId);
    if (accountError) return NextResponse.json({ error: accountError }, { status: 400 });
  }

  // 0.5.84 (A7): an item on a purchase order decides where that purchase's
  // cost posts (lib/gl/postingRules.ts purchaseDebits); post the change now.
  const item = await withGlPosting(glActor(session), () => createInventoryItem({
    name,
    assetType,
    quantity,
    quantityUnit,
    purchaseCost,
    currency,
    purchaseDate,
    currentValue,
    usefulLifeMonths,
    location,
    facilityId,
    notes,
    equipmentAccountId,
    projectId,
    teamId,
    departmentId,
  }));

  const recipients = await getAdminLevelRecipientEmails("inventory");
  const { subject, html } = inventoryItemCreatedEmail(item, session.username);
  sendMailInBackground({ to: recipients, subject, html });

  return NextResponse.json({ item }, { status: 201 });
});
