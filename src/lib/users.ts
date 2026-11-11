import { query } from "@/lib/db";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { insertAuditLog, logFieldDiffs } from "@/lib/auditLog";

export type UserRole = "user" | "admin" | "super_admin";

export function isUserRole(value: unknown): value is UserRole {
  return value === "user" || value === "admin" || value === "super_admin";
}

export const ROLE_LABELS: Record<UserRole, string> = {
  user: "User",
  admin: "Admin",
  super_admin: "Super Admin",
};

// Admin and Super Admin are treated identically everywhere access is gated
// by "Admin-level" (Manage Users, Procurement Planning) — only plain "user"
// is excluded.
export function isAdminLevel(role: UserRole): role is "admin" | "super_admin" {
  return role !== "user";
}

export type UserSummary = {
  id: number;
  username: string;
  email: string;
  role: UserRole;
  created_at: Date;
  name: string;
  phone: string;
  picture_url: string | null;
};

const USER_SUMMARY_SELECT = "id, username, email, role, created_at, name, phone, picture_url";

export async function listUsers(): Promise<UserSummary[]> {
  const res = await query<UserSummary>(
    `SELECT ${USER_SUMMARY_SELECT} FROM users ORDER BY id ASC`
  );
  return res.rows;
}

// Paginated sibling with real server-side search — used only by the HR
// admin's Employees table (via its API route). The Dashboard's
// allUsers.length stat keeps calling listUsers() above, which needs every
// row. Joins employee_details/departments in WHERE only (not SELECT) so
// search also matches position/department without duplicating HR's
// heavier EMPLOYEE_SELECT; columns are qualified `u.*` since the join
// would otherwise make `departments.name` collide with `users.name`.
export async function listUsersPage(
  search?: string,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<UserSummary>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const q = search?.trim();
  const res = await query<UserSummary & { total_count: string }>(
    `SELECT u.id, u.username, u.email, u.role, u.created_at, u.name, u.phone, u.picture_url,
            COUNT(*) OVER() AS total_count
     FROM users u
     LEFT JOIN employee_details ed ON ed.user_id = u.id
     LEFT JOIN departments d ON d.id = ed.department_id
     ${
       q
         ? `WHERE u.name ILIKE '%' || $3 || '%' OR u.username ILIKE '%' || $3 || '%'
             OR u.email ILIKE '%' || $3 || '%' OR ed.position ILIKE '%' || $3 || '%'
             OR d.name ILIKE '%' || $3 || '%'`
         : ""
     }
     ORDER BY u.id ASC
     LIMIT $1 OFFSET $2`,
    q ? [limit, offset, q] : [limit, offset]
  );
  return fromWindowedRows(res.rows);
}

export async function getUserById(id: number): Promise<UserSummary | null> {
  const res = await query<UserSummary>(
    `SELECT ${USER_SUMMARY_SELECT} FROM users WHERE id = $1`,
    [id]
  );
  return res.rows[0] ?? null;
}

// Trimmed, role-unrestricted user list — used for pickers (e.g. meeting
// attendees) that any authenticated user, not just Admin-level, needs to see.
// Deliberately excludes email/role/etc. (that's what `/api/users` + listUsers
// above are for, and that route stays Admin-only).
export type UserBasic = { id: number; username: string };

export async function listUsersBasic(): Promise<UserBasic[]> {
  const res = await query<UserBasic>(`SELECT id, username FROM users ORDER BY username ASC`);
  return res.rows;
}

// 0.4.64 (v5 "Half-done and double-run writes" item 10): the ids in a
// picked list (plan shares, meeting attendees) that no longer have an
// account — checked before the first write, so a picker loaded before
// someone's account was deleted gets a clean 409 instead of a foreign-key
// failure half-way through saving. (The 409 also reloads the page's server
// data via lib/staleWrite.ts, but a picker that fetched its own list won't
// see that — hence the message asks for a reload.)
export async function findMissingUserIds(ids: number[]): Promise<number[]> {
  const unique = Array.from(new Set(ids));
  if (unique.length === 0) return [];
  const res = await query<{ id: number }>(`SELECT id FROM users WHERE id = ANY($1::int[])`, [unique]);
  const found = new Set(res.rows.map((r) => r.id));
  return unique.filter((id) => !found.has(id));
}

export const MISSING_USER_ERROR =
  "Someone you picked no longer has an account — reload the page and pick again.";

export async function getEmailsByIds(ids: number[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const res = await query<{ email: string }>(
    `SELECT email FROM users WHERE id = ANY($1::int[])`,
    [ids]
  );
  return res.rows.map((r) => r.email);
}

// Excludes selfId so a user saving their profile without changing their own
// username doesn't collide with themselves.
export async function usernameExists(username: string, excludeId?: number): Promise<boolean> {
  const res = excludeId
    ? await query<{ id: number }>("SELECT id FROM users WHERE username = $1 AND id != $2", [username, excludeId])
    : await query<{ id: number }>("SELECT id FROM users WHERE username = $1", [username]);
  return res.rows.length > 0;
}

export async function updateProfile(
  id: number,
  input: { name: string; username: string; email: string; phone: string }
): Promise<UserSummary> {
  const res = await query<UserSummary>(
    `UPDATE users SET name = $1, username = $2, email = $3, phone = $4
     WHERE id = $5
     RETURNING ${USER_SUMMARY_SELECT}`,
    [input.name, input.username, input.email, input.phone, id]
  );
  return res.rows[0];
}

// Escalating permissions: a "user" can't add accounts at all; an "admin" can
// only add plain "user" accounts; "super_admin" can additionally grant
// "admin". Super Admin itself is never assignable through this — there can
// only ever be one in the system, set directly in the database.
export async function canAssignRole(actorRole: UserRole, targetRole: UserRole): Promise<string | null> {
  if (targetRole === "super_admin") {
    return "Super Admin can't be assigned here — there can only ever be one";
  }
  if (actorRole === "user") {
    return "Only Admins and Super Admins can add users";
  }
  if (actorRole === "admin" && targetRole !== "user") {
    return "Admins can only add User accounts — ask a Super Admin to add an Admin account";
  }
  return null;
}

export async function createUser(
  input: {
    username: string;
    passwordHash: string;
    email: string;
    role: UserRole;
  },
  actor: { id: number; username: string }
): Promise<UserSummary> {
  const res = await query<UserSummary>(
    `INSERT INTO users (username, password_hash, email, role)
     VALUES ($1, $2, $3, $4)
     RETURNING ${USER_SUMMARY_SELECT}`,
    [input.username, input.passwordHash, input.email, input.role]
  );
  const created = res.rows[0];
  await insertAuditLog({
    entityType: "user",
    entityId: created.id,
    field: "account_created",
    oldValue: null,
    newValue: `username=${created.username}; email=${created.email}; role=${created.role}`,
    actorId: actor.id,
    actorUsername: actor.username,
  });
  return created;
}

export async function updateUserRole(
  id: number,
  role: UserRole,
  actor: { id: number; username: string }
): Promise<UserSummary | null> {
  const before = await query<{ role: UserRole }>("SELECT role FROM users WHERE id = $1", [id]);
  const oldRole = before.rows[0]?.role;
  const res = await query<UserSummary>(
    `UPDATE users SET role = $1 WHERE id = $2 RETURNING ${USER_SUMMARY_SELECT}`,
    [role, id]
  );
  const updated = res.rows[0] ?? null;
  if (updated && oldRole !== undefined) {
    await logFieldDiffs("user", id, { role: oldRole }, { role }, ["role"], actor.id, actor.username);
  }
  return updated;
}

// Whether actorRole can edit a targetRole account's profile details (name,
// username, email, phone) — same escalation shape as canAssignRole, but a
// plain boolean since there's only one rejection reason worth surfacing.
export function canEditUserDetails(actorRole: UserRole, targetRole: UserRole): boolean {
  if (actorRole === "super_admin") return targetRole !== "super_admin";
  if (actorRole === "admin") return targetRole === "user";
  return false;
}
