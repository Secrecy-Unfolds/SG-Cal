import { todayMuscat } from "@/lib/time";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { deleteInvoice, getInvoiceById, listLineItemsForInvoice, updateInvoice } from "@/lib/invoices";
import type { LineItemInput } from "@/lib/invoices";
import { goneMessage } from "@/lib/notFound";
import { canViewScopedRecord, outsideYourTeams } from "@/lib/recordAccess";
import { glActor, withGlPosting } from "@/lib/gl/postings";
import { checkPostingAccountChoice } from "@/lib/gl/accounts";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { closedPeriodError } from "@/lib/periodClosing";
import { isVatType } from "@/lib/invoicesDisplay";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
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

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "accounting"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const invoice = await getInvoiceById(id);
  if (!invoice) return NextResponse.json({ error: goneMessage("invoice") }, { status: 404 });
  if (!(await canViewScopedRecord(session, invoice))) return outsideYourTeams("invoice");
  const lineItems = await listLineItemsForInvoice(id);
  return NextResponse.json({ invoice, lineItems });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can edit invoices" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const body = await req.json().catch(() => null);
  const customerId = typeof body?.customerId === "number" ? body.customerId : NaN;
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : "OMR";
  const date = typeof body?.date === "string" && body.date ? body.date : todayMuscat();
  const dueDate = typeof body?.dueDate === "string" && body.dueDate ? body.dueDate : null;
  // 0.5.75: the date of supply, when it differs from the invoice date.
  const supplyDate = typeof body?.supplyDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.supplyDate) ? body.supplyDate : null;
  const lineItems = parseLineItems(body?.lineItems);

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
  const account = await checkPostingAccountChoice(body?.glAccountId, "income");
  if (!account.ok) return NextResponse.json({ error: account.error }, { status: 400 });

  try {
    const invoice = await withGlPosting(glActor(session), () => updateInvoice(id, { customerId, currency, date, dueDate, supplyDate, lineItems, glAccountId: account.id }));
    if (!invoice) return NextResponse.json({ error: goneMessage("invoice") }, { status: 404 });
    return NextResponse.json({ invoice });
  } catch (err: any) {
    if (err?.message === "INVOICE_PAID") {
      return NextResponse.json({ error: "A paid invoice can't be edited" }, { status: 409 });
    }
    if (err?.message === "INVOICE_HAS_PAYMENTS") {
      return NextResponse.json({ error: "An invoice with payments recorded can't be edited" }, { status: 409 });
    }
    throw err;
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can delete invoices" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  try {
    await withGlPosting(glActor(session), () => deleteInvoice(id));
  } catch (err: any) {
    if (err?.message === "INVOICE_PAID") {
      return NextResponse.json({ error: "A paid invoice can't be deleted" }, { status: 409 });
    }
    if (err?.message === "INVOICE_HAS_PAYMENTS") {
      return NextResponse.json({ error: "An invoice with payments recorded can't be deleted" }, { status: 409 });
    }
    throw err;
  }
  return NextResponse.json({ ok: true });
}
