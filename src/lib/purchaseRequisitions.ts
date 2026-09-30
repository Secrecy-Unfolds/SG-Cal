import { query } from "@/lib/db";
import { createProduct } from "@/lib/procurement";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { scopeWhereClause, type RecordScope } from "@/lib/orgScope";

export type { RequisitionStatus } from "@/lib/purchaseRequisitionsDisplay";
export { isRequisitionStatus } from "@/lib/purchaseRequisitionsDisplay";
import type { RequisitionStatus } from "@/lib/purchaseRequisitionsDisplay";

export type PurchaseRequisitionRow = {
  id: number;
  product_name: string;
  description: string;
  quantity_needed: number;
  quantity_unit: string;
  justification: string;
  status: RequisitionStatus;
  requested_by: number | null;
  requested_by_username: string | null;
  decided_by: number | null;
  decided_by_username: string | null;
  decided_at: Date | null;
  product_id: number | null;
  project_id: number | null;
  project_name: string | null;
  team_id: number | null;
  team_name: string | null;
  created_at: Date;
};

const SELECT = `
  SELECT r.id, r.product_name, r.description, r.quantity_needed, r.quantity_unit, r.justification,
         r.status, r.requested_by, ru.username AS requested_by_username,
         r.decided_by, du.username AS decided_by_username, r.decided_at, r.product_id,
         r.project_id, pr.name AS project_name, r.team_id, tm.name AS team_name, r.created_at
  FROM purchase_requisitions r
  LEFT JOIN users ru ON ru.id = r.requested_by
  LEFT JOIN users du ON du.id = r.decided_by
  LEFT JOIN projects pr ON pr.id = r.project_id
  LEFT JOIN teams tm ON tm.id = r.team_id
`;

// No hidden non-UI consumer found (grep confirmed only the Procurement
// page's own Requisitions table calls this) — converted in place, no
// `...Page` sibling needed. v4 per-record narrowing (lib/orgScope.ts):
// leading `scope` param, matching listPurchaseOrdersPage's exact shape.
export async function listRequisitions(
  scope: RecordScope,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<PurchaseRequisitionRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = SELECT.replace(
    "FROM purchase_requisitions r",
    ", COUNT(*) OVER() AS total_count FROM purchase_requisitions r"
  );
  const scoped = scopeWhereClause(scope, "r", 3);
  const where = scoped ? `WHERE ${scoped.clause}` : "";
  const params = scoped ? [limit, offset, ...scoped.params] : [limit, offset];
  const res = await query<PurchaseRequisitionRow & { total_count: string }>(
    `${selectWithCount} ${where} ORDER BY r.created_at DESC LIMIT $1 OFFSET $2`,
    params
  );
  return fromWindowedRows(res.rows);
}

export async function getRequisitionById(id: number): Promise<PurchaseRequisitionRow | null> {
  const res = await query<PurchaseRequisitionRow>(`${SELECT} WHERE r.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function createRequisition(input: {
  productName: string;
  description: string;
  quantityNeeded: number;
  quantityUnit: string;
  justification: string;
  requestedBy: number;
  // v4 per-record narrowing (lib/orgScope.ts). A requisition only gets a
  // product_id once approved (see decideRequisition below), so there's no
  // Product to default a project from at creation time — just an optional
  // explicit Team/Project from the caller (no picker UI yet, a later
  // phase). Both default to null (untagged, Department-wide visible).
  projectId?: number | null;
  teamId?: number | null;
}): Promise<PurchaseRequisitionRow> {
  const res = await query<{ id: number }>(
    `INSERT INTO purchase_requisitions
       (product_name, description, quantity_needed, quantity_unit, justification, requested_by, project_id, team_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [
      input.productName,
      input.description,
      input.quantityNeeded,
      input.quantityUnit,
      input.justification,
      input.requestedBy,
      input.projectId ?? null,
      input.teamId ?? null,
    ]
  );
  const created = await getRequisitionById(res.rows[0].id);
  if (!created) throw new Error("Failed to load created requisition");
  return created;
}

export async function deleteRequisition(id: number): Promise<void> {
  await query(`DELETE FROM purchase_requisitions WHERE id = $1`, [id]);
}

// Approving is what actually creates the real Planning product — a
// requisition is "a stage before Planning itself," not a parallel record.
// Confirmed: any Admin-level can decide (not Super-Admin-only), matching
// the rest of Procurement's Admin/Super-Admin-equal treatment.
export async function decideRequisition(
  id: number,
  input: { status: "approved" | "rejected"; decidedBy: number }
): Promise<PurchaseRequisitionRow | null> {
  const existing = await getRequisitionById(id);
  if (!existing) return null;

  let productId: number | null = null;
  if (input.status === "approved") {
    const product = await createProduct({
      name: existing.product_name,
      pictureUrl: null,
      description: existing.description,
      requiredFor: "",
      projectId: null,
      requiredBy: null,
      quantityNeeded: existing.quantity_needed,
      quantityUnit: existing.quantity_unit,
      customsNotes: "",
      unitPrice: null,
      shippingCost: null,
      customsCost: null,
      currency: "OMR",
      purchaseDateExpected: null,
      expectedArrival: null,
      status: "planning",
      preferenceRemarks: existing.justification
        ? `From Purchase Requisition #${existing.id}: ${existing.justification}`
        : `From Purchase Requisition #${existing.id}`,
      notificationsMuted: false,
      createdBy: input.decidedBy,
    });
    productId = product.id;
  }

  await query(
    `UPDATE purchase_requisitions SET status = $1, decided_by = $2, decided_at = now(), product_id = $3 WHERE id = $4`,
    [input.status, input.decidedBy, productId, id]
  );
  return getRequisitionById(id);
}
