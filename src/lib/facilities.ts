import { query } from "@/lib/db";
import type { FacilityRow, FacilityType } from "@/lib/orgDisplay";
import { goneMessage } from "@/lib/notFound";

export type { FacilityRow, FacilityType } from "@/lib/orgDisplay";
export { FACILITY_TYPES, FACILITY_TYPE_LABELS, isFacilityType } from "@/lib/orgDisplay";

// Own module (not lib/org.ts) because Facilities are referenced by three
// other modules — Organization's own admin list, Inventory, and HR
// Attendance — so none of those three should have to import org.ts itself.

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

const FACILITY_SELECT = `
  SELECT f.id, f.name, f.address, f.facility_type, f.created_at, f.updated_at,
         (SELECT COUNT(*)::int FROM inventory_items i WHERE i.facility_id = f.id)
         + (SELECT COUNT(*)::int FROM attendance_records a WHERE a.facility_id = f.id)
         + (SELECT COUNT(*)::int FROM employee_details e WHERE e.usual_facility_id = f.id) AS usage_count
  FROM facilities f
`;

export async function listFacilities(): Promise<FacilityRow[]> {
  const res = await query<FacilityRow>(`${FACILITY_SELECT} ORDER BY f.name ASC`);
  return res.rows;
}

export async function getFacilityById(id: number): Promise<FacilityRow | null> {
  const res = await query<FacilityRow>(`${FACILITY_SELECT} WHERE f.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export type FacilityInput = { name: string; address: string; facilityType: FacilityType };

export async function createFacility(
  input: FacilityInput
): Promise<{ ok: true; facility: FacilityRow } | { ok: false; error: string }> {
  try {
    const res = await query<{ id: number }>(
      `INSERT INTO facilities (name, address, facility_type) VALUES ($1, $2, $3) RETURNING id`,
      [input.name, input.address, input.facilityType]
    );
    const facility = await getFacilityById(res.rows[0].id);
    return facility ? { ok: true, facility } : { ok: false, error: "Failed to load the new facility" };
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, error: "A facility with that name already exists" };
    throw err;
  }
}

export async function updateFacility(
  id: number,
  input: FacilityInput
): Promise<{ ok: true; facility: FacilityRow } | { ok: false; error: string; notFound?: boolean }> {
  try {
    const res = await query(
      `UPDATE facilities SET name = $1, address = $2, facility_type = $3, updated_at = now() WHERE id = $4`,
      [input.name, input.address, input.facilityType, id]
    );
    if ((res.rowCount ?? 0) === 0) return { ok: false, error: goneMessage("facility"), notFound: true };
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, error: "A facility with that name already exists" };
    throw err;
  }
  const facility = await getFacilityById(id);
  return facility ? { ok: true, facility } : { ok: false, error: goneMessage("facility"), notFound: true };
}

// Safe unconditionally — every reference (Inventory items, Attendance
// records, an employee's usual Facility) is ON DELETE SET NULL, so deleting
// a Facility never breaks a row, just clears the reference.
export async function deleteFacility(id: number): Promise<void> {
  await query(`DELETE FROM facilities WHERE id = $1`, [id]);
}
