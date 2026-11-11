import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import type { AssetType } from "@/lib/inventoryDisplay";
import { computeDepreciatedValue } from "@/lib/inventoryDisplay";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { resolveDepartmentId, scopeWhereClause, type RecordScope } from "@/lib/orgScope";

export type { AssetType } from "@/lib/inventoryDisplay";
export { ASSET_TYPES, ASSET_TYPE_LABELS, isAssetType } from "@/lib/inventoryDisplay";

export type InventoryItemRow = {
  id: number;
  name: string;
  asset_type: AssetType;
  quantity: number;
  quantity_unit: string;
  purchase_cost: string | null; // numeric comes back as a string from pg
  currency: string;
  purchase_date: string | null; // "YYYY-MM-DD"
  current_value: string | null;
  useful_life_months: number | null;
  location: string;
  // Optional reference alongside `location` (confirmed 2026-10-12, Facilities
  // scoping) — never a replacement; `location` stays free text, untouched.
  facility_id: number | null;
  facility_name: string | null;
  notes: string;
  purchase_order_id: number | null;
  project_id: number | null;
  project_name: string | null;
  team_id: number | null;
  team_name: string | null;
  // Org-hierarchy dashboard redesign — derived from project/team when
  // either is set, else the explicit value picked at creation; null means
  // "unattributed" (created before this column existed, never tagged).
  department_id: number | null;
  department_name: string | null;
  created_at: Date;
  updated_at: Date;
};

const ITEM_SELECT = `
  SELECT i.id, i.name, i.asset_type, i.quantity, i.quantity_unit, i.purchase_cost, i.currency,
         i.purchase_date, i.current_value, i.useful_life_months, i.location, i.notes,
         i.facility_id, f.name AS facility_name,
         i.purchase_order_id, i.project_id, pr.name AS project_name, i.team_id, tm.name AS team_name,
         i.department_id, dept.name AS department_name,
         i.created_at, i.updated_at
  FROM inventory_items i
  LEFT JOIN projects pr ON pr.id = i.project_id
  LEFT JOIN teams tm ON tm.id = i.team_id
  LEFT JOIN facilities f ON f.id = i.facility_id
  LEFT JOIN departments dept ON dept.id = i.department_id
`;

// For asset_type = "depreciating", current_value is computed live from
// purchase_cost/purchase_date/useful_life_months instead of trusting the
// stored column (which is never updated for these rows — see the schema
// comment). Falls back to the stored value when there isn't enough data yet
// (useful_life_months not set) rather than showing 0/null.
function withLiveDepreciation(row: InventoryItemRow): InventoryItemRow {
  if (row.asset_type !== "depreciating" || !row.purchase_cost || !row.purchase_date || !row.useful_life_months) {
    return row;
  }
  const computed = computeDepreciatedValue(
    parseFloat(row.purchase_cost),
    row.purchase_date,
    row.useful_life_months
  );
  return computed === null ? row : { ...row, current_value: String(computed) };
}

// Unscoped — the Dashboard's per-currency current_value stat tiles and
// financialStatements.ts's computeBalanceSummary() both need the complete
// unpaginated list (Group A: "per-record narrowing within an opened
// module" doesn't apply to cross-module aggregates). Stays exactly as-is.
export async function listInventoryItems(): Promise<InventoryItemRow[]> {
  const res = await query<InventoryItemRow>(`${ITEM_SELECT} ORDER BY i.created_at DESC`);
  return res.rows.map(withLiveDepreciation);
}

// Paginated sibling — used only by the Inventory page's table (via its API
// route). v4 per-record narrowing (lib/orgScope.ts): leading `scope` param,
// matching listPurchaseOrdersPage's exact shape. withLiveDepreciation is
// applied to .rows after fromWindowedRows strips the window-function
// bookkeeping column, not before.
export async function listInventoryItemsPage(
  scope: RecordScope,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<InventoryItemRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = ITEM_SELECT.replace(
    "FROM inventory_items i",
    ", COUNT(*) OVER() AS total_count FROM inventory_items i"
  );
  const scoped = scopeWhereClause(scope, "i", 3);
  const where = scoped ? `WHERE ${scoped.clause}` : "";
  const params = scoped ? [limit, offset, ...scoped.params] : [limit, offset];
  const res = await query<InventoryItemRow & { total_count: string }>(
    `${selectWithCount} ${where} ORDER BY i.created_at DESC LIMIT $1 OFFSET $2`,
    params
  );
  const { rows, total } = fromWindowedRows(res.rows);
  return { rows: rows.map(withLiveDepreciation), total };
}

export async function getInventoryItemById(id: number): Promise<InventoryItemRow | null> {
  const res = await query<InventoryItemRow>(`${ITEM_SELECT} WHERE i.id = $1`, [id]);
  const row = res.rows[0];
  return row ? withLiveDepreciation(row) : null;
}

export type InventoryItemInput = {
  name: string;
  assetType: AssetType;
  quantity: number;
  quantityUnit: string;
  purchaseCost: number | null;
  currency: string;
  purchaseDate: string | null;
  currentValue: number | null;
  usefulLifeMonths: number | null;
  location: string;
  facilityId: number | null;
  notes: string;
  // v4 per-record narrowing (lib/orgScope.ts) — optional. Only used on
  // create; updateInventoryItem below doesn't re-tag an existing row.
  projectId?: number | null;
  teamId?: number | null;
  // Org-hierarchy dashboard redesign — explicit department, used only when
  // projectId/teamId don't already determine it (see resolveDepartmentId).
  departmentId?: number | null;
};

export async function createInventoryItem(input: InventoryItemInput): Promise<InventoryItemRow> {
  const id = await withTransaction((client) => insertInventoryItem(client, input));
  const created = await getInventoryItemById(id);
  if (!created) throw new Error("Failed to load created inventory item");
  return created;
}

// The INSERT alone, on a caller's transaction client (0.4.63, v5 "Half-done
// and double-run writes" item 8) — shared by createInventoryItem() and
// createGoodsReceipt() (lib/goodsReceipts.ts), which creates the item, its
// PO link (`purchaseOrderId`, now set in the same INSERT) and the GRN in one
// transaction. Returns the id only: a pooled read can't see the row before
// the caller commits.
export async function insertInventoryItem(
  client: PoolClient,
  input: InventoryItemInput,
  link: { purchaseOrderId?: number | null } = {}
): Promise<number> {
  const departmentId = await resolveDepartmentId(input);
  const res = await client.query<{ id: number }>(
    `INSERT INTO inventory_items
       (name, asset_type, quantity, quantity_unit, purchase_cost, currency, purchase_date, current_value, useful_life_months, location, facility_id, notes, project_id, team_id, department_id, purchase_order_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
    [
      input.name,
      input.assetType,
      input.quantity,
      input.quantityUnit,
      input.purchaseCost,
      input.currency,
      input.purchaseDate,
      input.currentValue,
      input.usefulLifeMonths,
      input.location,
      input.facilityId ?? null,
      input.notes,
      input.projectId ?? null,
      input.teamId ?? null,
      departmentId,
      link.purchaseOrderId ?? null,
    ]
  );
  return res.rows[0].id;
}

export async function updateInventoryItem(id: number, input: InventoryItemInput): Promise<InventoryItemRow | null> {
  await query(
    `UPDATE inventory_items
     SET name = $1, asset_type = $2, quantity = $3, quantity_unit = $4, purchase_cost = $5,
         currency = $6, purchase_date = $7, current_value = $8, useful_life_months = $9,
         location = $10, facility_id = $11, notes = $12, updated_at = now()
     WHERE id = $13`,
    [
      input.name,
      input.assetType,
      input.quantity,
      input.quantityUnit,
      input.purchaseCost,
      input.currency,
      input.purchaseDate,
      input.currentValue,
      input.usefulLifeMonths,
      input.location,
      input.facilityId ?? null,
      input.notes,
      id,
    ]
  );
  return getInventoryItemById(id);
}

export async function deleteInventoryItem(id: number): Promise<void> {
  await query(`DELETE FROM inventory_items WHERE id = $1`, [id]);
}
