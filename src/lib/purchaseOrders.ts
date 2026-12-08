import { query } from "@/lib/db";
import { getProductById, listVendorsForProduct } from "@/lib/procurement";
import type { POStatus } from "@/lib/purchaseOrdersDisplay";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { resolveDepartmentId, scopeWhereClause, type RecordScope } from "@/lib/orgScope";
import { goneMessage } from "@/lib/notFound";

export type { POStatus } from "@/lib/purchaseOrdersDisplay";
export { PO_STATUSES, PO_STATUS_LABELS, isPOStatus } from "@/lib/purchaseOrdersDisplay";

export type PurchaseOrderRow = {
  id: number;
  product_id: number | null;
  product_name: string;
  vendor_id: number | null;
  vendor_name: string;
  quantity: number;
  quantity_unit: string;
  unit_price: string | null; // numeric comes back as a string from pg
  shipping_cost: string | null;
  customs_cost: string | null;
  currency: string;
  pricing: string;
  payment_terms: string;
  delivery_period: string;
  warranty: string;
  status: POStatus;
  order_date: string; // "YYYY-MM-DD"
  expected_arrival: string | null;
  received_at: Date | null;
  carrier: string;
  tracking_reference: string;
  quantity_received: number | null;
  close_reason: string | null;
  project_id: number | null;
  project_name: string | null;
  team_id: number | null;
  team_name: string | null;
  // Org-hierarchy dashboard redesign — derived from the Product's own
  // project_id when set (see createPurchaseOrderFromProduct), else from
  // team_id, else the explicit value picked at creation; null means
  // "unattributed" (a record from before this column existed, or created
  // with no Project/Team/explicit Department).
  department_id: number | null;
  department_name: string | null;
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
  updated_at: Date;
};

const PO_SELECT = `
  SELECT po.id, po.product_id, po.product_name, po.vendor_id, po.vendor_name,
         po.quantity, po.quantity_unit, po.unit_price, po.shipping_cost, po.customs_cost, po.currency,
         po.pricing, po.payment_terms, po.delivery_period, po.warranty, po.status,
         po.order_date, po.expected_arrival, po.received_at,
         po.carrier, po.tracking_reference, po.quantity_received, po.close_reason,
         po.project_id, pr.name AS project_name, po.team_id, tm.name AS team_name,
         po.department_id, dept.name AS department_name,
         po.created_by, u.username AS created_by_username, po.created_at, po.updated_at
  FROM purchase_orders po
  LEFT JOIN users u ON u.id = po.created_by
  LEFT JOIN projects pr ON pr.id = po.project_id
  LEFT JOIN teams tm ON tm.id = po.team_id
  LEFT JOIN departments dept ON dept.id = po.department_id
`;

export async function listPurchaseOrders(): Promise<PurchaseOrderRow[]> {
  const res = await query<PurchaseOrderRow>(`${PO_SELECT} ORDER BY po.created_at DESC`);
  return res.rows;
}

// Paginated sibling — used only by the Procurement page's Purchase Orders
// table (via its API route). The Dashboard's open-PO stat tile and
// procurementReports.ts's computeProcurementReport() both need the
// complete unpaginated list, so they keep calling listPurchaseOrders() above
// — deliberately NOT scoped, since "per-record narrowing" (v4, confirmed
// 2026-09-30) applies within an OPENED module's own list, not cross-module
// aggregates. `scope` narrows which POs a plain Officer/Team Lead/Project
// Head sees; omit it (or pass `{kind: "all"}`) for Admin-level/Manager/
// Director, who see everything — see lib/orgScope.ts.
export async function listPurchaseOrdersPage(
  scope: RecordScope,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<PurchaseOrderRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = PO_SELECT.replace(
    "FROM purchase_orders po",
    ", COUNT(*) OVER() AS total_count FROM purchase_orders po"
  );
  const scoped = scopeWhereClause(scope, "po", 3);
  const where = scoped ? `WHERE ${scoped.clause}` : "";
  const params = scoped ? [limit, offset, ...scoped.params] : [limit, offset];
  const res = await query<PurchaseOrderRow & { total_count: string }>(
    `${selectWithCount} ${where} ORDER BY po.created_at DESC LIMIT $1 OFFSET $2`,
    params
  );
  return fromWindowedRows(res.rows);
}

// The POs one person may see (the same v4 Team/Project narrowing as the
// Purchase orders list, lib/orgScope.ts), optionally narrowed further: by
// order date, status and department. Used by the Procurement report
// (0.5.29) and the unpaginated GET /api/purchase-orders, so neither can
// show a PO the person can't see in the list. Oldest first.
export async function listPurchaseOrdersScoped(
  scope: RecordScope,
  filters: { from?: string; to?: string; status?: POStatus | null; departmentId?: number | null } = {}
): Promise<PurchaseOrderRow[]> {
  const params: unknown[] = [];
  const where: string[] = [];
  const add = (clause: (n: number) => string, value: unknown) => {
    params.push(value);
    where.push(clause(params.length));
  };
  const scoped = scopeWhereClause(scope, "po", 1);
  if (scoped) {
    where.push(`(${scoped.clause})`);
    params.push(...scoped.params);
  }
  if (filters.from) add((n) => `po.order_date >= $${n}::date`, filters.from);
  if (filters.to) add((n) => `po.order_date <= $${n}::date`, filters.to);
  if (filters.status) add((n) => `po.status = $${n}`, filters.status);
  if (filters.departmentId) add((n) => `po.department_id = $${n}`, filters.departmentId);
  const res = await query<PurchaseOrderRow>(
    `${PO_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY po.order_date ASC, po.id ASC`,
    params
  );
  return res.rows;
}

export async function getPurchaseOrderById(id: number): Promise<PurchaseOrderRow | null> {
  const res = await query<PurchaseOrderRow>(`${PO_SELECT} WHERE po.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export type CreatePurchaseOrderResult =
  | { ok: true; po: PurchaseOrderRow }
  | { ok: false; error: string };

// Snapshots the Planning product's own numeric cost fields plus the chosen
// preferred vendor's offering (free-text pricing/terms) at this moment —
// both stay correct even if the Planning product or vendor link changes
// later. A product can be sent more than once (confirmed: no one-PO-per-
// product limit), each call creates a separate PO.
export async function createPurchaseOrderFromProduct(
  productId: number,
  actorId: number,
  // Defaults from the Product's own project_id (already-established
  // precedent) when not given; a Team is optional even then — a PO can be
  // project-level with no single Team, per lib/orgScope.ts's design.
  teamId?: number | null,
  // Org-hierarchy dashboard redesign — explicit Department, used only when
  // the Product has no project_id to derive one from (see
  // resolveDepartmentId: a Project's department always wins when present).
  departmentId?: number | null
): Promise<CreatePurchaseOrderResult> {
  const product = await getProductById(productId);
  if (!product) return { ok: false, error: goneMessage("product") };
  if (!product.preferred_vendor_id) {
    return { ok: false, error: "Set a preferred vendor on this product before sending it to Procurement" };
  }

  const vendorLinks = await listVendorsForProduct(productId);
  const offering = vendorLinks.find((v) => v.vendor_id === product.preferred_vendor_id);
  if (!offering) return { ok: false, error: "Preferred vendor's offering not found" };

  const resolvedDepartmentId = await resolveDepartmentId({
    departmentId,
    projectId: product.project_id,
    teamId: teamId ?? null,
  });

  const res = await query<{ id: number }>(
    `INSERT INTO purchase_orders
       (product_id, product_name, vendor_id, vendor_name, quantity, quantity_unit,
        unit_price, shipping_cost, customs_cost, currency, pricing, payment_terms,
        delivery_period, warranty, created_by, project_id, team_id, department_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     RETURNING id`,
    [
      product.id,
      product.name,
      offering.vendor_id,
      offering.name,
      product.quantity_needed,
      product.quantity_unit,
      product.unit_price,
      product.shipping_cost,
      product.customs_cost,
      product.currency,
      offering.pricing,
      offering.payment_terms,
      offering.delivery_period,
      offering.warranty,
      actorId,
      product.project_id,
      teamId ?? null,
      resolvedDepartmentId,
    ]
  );
  const created = await getPurchaseOrderById(res.rows[0].id);
  if (!created) throw new Error("Failed to load created purchase order");
  return { ok: true, po: created };
}

// v2 Procurement workflow Phase 2 (confirmed 2026-09-17): a status change
// to "received" used to directly create the linked Inventory item and post
// the Accounting expense. That's now decoupled — "received" just means the
// shipment physically arrived; a GRN (lib/goodsReceipts.ts) is what
// actually creates the Inventory item ("verified into stock"), and a
// Vendor Invoice (lib/vendorInvoices.ts) is what posts the expense. This
// function only ever touches status/received_at now.
//
// 0.4.55 (the user's call, v5 "Half-done and double-run writes" item 9):
// "closed" and "cancelled" are final — the UPDATE itself refuses to move a
// PO out of either, so a stale page can't set a closed PO (reconciled, or
// force-closed with a reason) back to "received", or a cancelled one to
// "received". Moves between the other statuses stay free, as before.
export type POStatusChange =
  | { ok: true; order: PurchaseOrderRow }
  | { ok: false; reason: "NOT_FOUND" }
  | { ok: false; reason: "FINAL"; status: POStatus };

export async function updatePurchaseOrderStatus(id: number, status: POStatus): Promise<POStatusChange> {
  const res = await query(
    `UPDATE purchase_orders
     SET status = $1, updated_at = now(),
         received_at = CASE WHEN $1 = 'received' AND received_at IS NULL THEN now() ELSE received_at END
     WHERE id = $2 AND status NOT IN ('closed', 'cancelled')`,
    [status, id]
  );
  const order = await getPurchaseOrderById(id);
  if (!order) return { ok: false, reason: "NOT_FOUND" };
  if (res.rowCount === 0) return { ok: false, reason: "FINAL", status: order.status };
  return { ok: true, order };
}

// v2 Procurement workflow Phase 2 — Closure. Normally reachable once a GRN
// exists, an invoice exists, and that invoice is fully paid; otherwise
// only reachable via the explicit force-close path below (confirmed:
// force-close is for write-offs / disputed or abandoned orders that will
// never fully reconcile, not a way to skip the checks routinely).
export type CloseEligibility =
  | { eligible: true }
  | { eligible: false; reason: string };

export async function checkCloseEligibility(id: number): Promise<CloseEligibility> {
  // Imported lazily to avoid a module-load cycle (goodsReceipts.ts and
  // vendorInvoices.ts both import from this file).
  const { listGoodsReceiptsForPO } = await import("@/lib/goodsReceipts");
  const { listVendorInvoicesForPO } = await import("@/lib/vendorInvoices");

  const [receipts, invoices] = await Promise.all([listGoodsReceiptsForPO(id), listVendorInvoicesForPO(id)]);
  if (receipts.length === 0) return { eligible: false, reason: "No GRN logged yet" };
  if (invoices.length === 0) return { eligible: false, reason: "No invoice logged yet" };
  const unpaid = invoices.filter((inv) => inv.outstanding_balance > 0);
  if (unpaid.length > 0) return { eligible: false, reason: "One or more invoices aren't fully paid yet" };
  return { eligible: true };
}

// Both close paths only close a PO that isn't closed yet (0.4.55): before, a
// second close from a stale page re-closed it — a normal close wiped an
// earlier force-close's reason, a force-close overwrote it. null: already
// closed (or gone) — the route tells which.
export async function closePurchaseOrder(id: number): Promise<PurchaseOrderRow | null> {
  const eligibility = await checkCloseEligibility(id);
  if (!eligibility.eligible) throw new Error(eligibility.reason);
  const res = await query(
    `UPDATE purchase_orders SET status = 'closed', close_reason = NULL, updated_at = now() WHERE id = $1 AND status <> 'closed'`,
    [id]
  );
  if (res.rowCount === 0) return null;
  return getPurchaseOrderById(id);
}

// The explicit override — always allowed regardless of eligibility, but
// always requires a reason (surfaced in the UI, kept for audit).
export async function forceClosePurchaseOrder(id: number, reason: string): Promise<PurchaseOrderRow | null> {
  const res = await query(
    `UPDATE purchase_orders SET status = 'closed', close_reason = $1, updated_at = now() WHERE id = $2 AND status <> 'closed'`,
    [reason, id]
  );
  if (res.rowCount === 0) return null;
  return getPurchaseOrderById(id);
}

// Delivery-tracking fields, independent of status transitions — a carrier/
// tracking reference and how much actually arrived vs. was ordered.
// Deliberately doesn't touch status, expected_arrival, or received_at
// (those are updatePurchaseOrderStatus()'s concern) or re-trigger the
// Inventory/Accounting auto-postings.
export async function updatePurchaseOrderDelivery(
  id: number,
  input: { carrier: string; trackingReference: string; quantityReceived: number | null; expectedArrival: string | null }
): Promise<PurchaseOrderRow | null> {
  await query(
    `UPDATE purchase_orders
     SET carrier = $1, tracking_reference = $2, quantity_received = $3, expected_arrival = $4, updated_at = now()
     WHERE id = $5`,
    [input.carrier, input.trackingReference, input.quantityReceived, input.expectedArrival, id]
  );
  return getPurchaseOrderById(id);
}
