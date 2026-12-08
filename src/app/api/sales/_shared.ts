import { NextResponse } from "next/server";
import type { SalesOrderItemInput } from "@/lib/sales";
import { goneMessage } from "@/lib/notFound";
import { moneyDecimalsError } from "@/lib/moneyPrecision";

// Shared body parsing for the sales order routes. Returns an error message
// (for a 400) or the cleaned fields.
export function parseOrderBody(body: unknown):
  | { error: string }
  | {
      customerId: number;
      currency: string;
      orderDate: string;
      notes: string;
      items: SalesOrderItemInput[];
      departmentId: number | null;
    } {
  const b = (body ?? {}) as Record<string, unknown>;
  const customerId = Number(b.customerId);
  if (!Number.isInteger(customerId) || customerId <= 0) return { error: "Pick a customer" };
  const currency = typeof b.currency === "string" && b.currency.trim() ? b.currency.trim() : "OMR";
  const orderDate = typeof b.orderDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.orderDate) ? b.orderDate : "";
  if (!orderDate) return { error: "Order date is required" };
  const notes = typeof b.notes === "string" ? b.notes.trim() : "";
  // Org-hierarchy dashboard redesign — Sales has no Project/Team concept,
  // so this is always the explicit value, never derived.
  const departmentId = Number.isInteger(b.departmentId) ? (b.departmentId as number) : null;
  const rawItems = Array.isArray(b.items) ? b.items : [];
  const items: SalesOrderItemInput[] = [];
  for (const raw of rawItems) {
    const it = raw as Record<string, unknown>;
    const description = typeof it.description === "string" ? it.description.trim() : "";
    const quantity = Number(it.quantity);
    const unitPrice = Number(it.unitPrice);
    if (!description) return { error: "Every line needs a description" };
    if (!Number.isFinite(quantity) || quantity <= 0) return { error: "Quantity must be more than zero" };
    if (!Number.isFinite(unitPrice) || unitPrice < 0) return { error: "Unit price can't be negative" };
    items.push({ description, quantity, unitPrice });
  }
  const decimalsError = moneyDecimalsError(
    currency,
    Object.fromEntries(items.map((it, i) => [`Line ${i + 1}'s unit price`, it.unitPrice]))
  );
  if (decimalsError) return { error: decimalsError };
  return { customerId, currency, orderDate, notes, items, departmentId };
}

// Maps the lib's error codes to HTTP responses.
export function orderErrorResponse(err: unknown): NextResponse {
  const code = err instanceof Error ? err.message : "";
  const messages: Record<string, [number, string]> = {
    NOT_FOUND: [404, goneMessage("sales order")],
    NOT_DRAFT: [409, "Only a draft order can be edited"],
    BAD_STATUS: [409, "That step doesn't apply to this order's current status"],
    NO_ITEMS: [400, "Add at least one line before confirming"],
    "Customer not found": [400, goneMessage("customer")],
  };
  const hit = messages[code];
  if (hit) return NextResponse.json({ error: hit[1] }, { status: hit[0] });
  console.error("sales order error:", err);
  return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
}
