import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { deleteInventoryItem, getInventoryItemById, isAssetInBooks, isAssetType, updateInventoryItem } from "@/lib/inventory";
import { getAdminLevelRecipientEmails, sendMailInBackground } from "@/lib/mailer";
import { inventoryItemDeletedEmail, inventoryItemUpdatedEmail } from "@/lib/inventoryEmailTemplates";
import { goneMessage } from "@/lib/notFound";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { equipmentAccountError } from "@/lib/fixedAssets";
import { glActor, withGlPosting } from "@/lib/gl/postings";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can edit items" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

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
  const item = await withGlPosting(glActor(session), () => updateInventoryItem(id, {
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
  }));
  if (!item) return NextResponse.json({ error: goneMessage("inventory item") }, { status: 404 });

  const recipients = await getAdminLevelRecipientEmails("inventory");
  const { subject, html } = inventoryItemUpdatedEmail(item, session.username);
  sendMailInBackground({ to: recipients, subject, html });

  return NextResponse.json({ item });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can delete items" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const existing = await getInventoryItemById(id);
  if (!existing) return NextResponse.json({ error: goneMessage("inventory item") }, { status: 404 });
  if (await isAssetInBooks(id)) {
    return NextResponse.json(
      { error: "This asset is in the ledger's books (its cost and depreciation are posted), so it can't be deleted from inventory." },
      { status: 409 }
    );
  }

  await withGlPosting(glActor(session), () => deleteInventoryItem(id));

  const recipients = await getAdminLevelRecipientEmails("inventory");
  const { subject, html } = inventoryItemDeletedEmail(existing, session.username);
  sendMailInBackground({ to: recipients, subject, html });

  return NextResponse.json({ ok: true });
}
