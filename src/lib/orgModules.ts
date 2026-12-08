import { query, withTransaction } from "@/lib/db";
import { isAdminLevel, type UserRole } from "@/lib/users";
import { insertAuditLog } from "@/lib/auditLog";
import {
  MODULE_KEYS,
  atLeast,
  effectiveLevel,
  maxLevel,
  type GrantLevel,
  type ModuleKey,
  type ModuleLevel,
} from "@/lib/orgModulesDisplay";

export { MODULE_KEYS, MODULE_LABELS, isModuleKey, type ModuleKey } from "@/lib/orgModulesDisplay";

export async function listModulesForDepartment(departmentId: number): Promise<ModuleKey[]> {
  const res = await query<{ module_key: ModuleKey }>(
    `SELECT module_key FROM department_modules WHERE department_id = $1`,
    [departmentId]
  );
  return res.rows.map((r) => r.module_key);
}

// Replaces a Department's full module set — delete-then-reinsert, same
// pattern as setStepPrerequisites/setAttendees.
export async function setModulesForDepartment(departmentId: number, moduleKeys: ModuleKey[]): Promise<void> {
  const unique = Array.from(new Set(moduleKeys)).filter((k) => MODULE_KEYS.includes(k));
  await query(`DELETE FROM department_modules WHERE department_id = $1`, [departmentId]);
  if (unique.length > 0) {
    const values = unique.map((_, i) => `($1, $${i + 2})`).join(", ");
    await query(`INSERT INTO department_modules (department_id, module_key) VALUES ${values}`, [
      departmentId,
      ...unique,
    ]);
  }
}

// The module keys a plain user's own Department maps to, unioned with every
// module mapped to a Department they Direct — a Director isn't placed into
// any Department themselves (department_id is unrelated to director_id), so
// without the second half they'd get nothing from the Departments they
// oversee. Empty if neither applies (confirmed default: no extra access,
// just the baseline every user keeps regardless).
// 0.5.87 (F1): a person's own grant gives at least view too.
export async function getModuleKeysForUser(userId: number): Promise<ModuleKey[]> {
  const res = await query<{ module_key: ModuleKey }>(
    `SELECT dm.module_key FROM employee_details ed
     JOIN department_modules dm ON dm.department_id = ed.department_id
     WHERE ed.user_id = $1
     UNION
     SELECT dm.module_key FROM departments d
     JOIN department_modules dm ON dm.department_id = d.id
     WHERE d.director_id = $1
     UNION
     SELECT g.module_key FROM user_module_grants g WHERE g.user_id = $1`,
    [userId]
  );
  return res.rows.map((r) => r.module_key);
}

// ---- Permission levels (0.5.87, F1 phase a) ----

export type UserModuleAccess = { key: ModuleKey; department: ModuleLevel; grant: GrantLevel | null };

// Per module: the highest level a person's Departments give (their own, and
// any they Direct) and their own grant.
export async function getModuleAccessForUser(userId: number): Promise<UserModuleAccess[]> {
  const [dept, grants] = await Promise.all([
    query<{ module_key: ModuleKey; level: ModuleLevel }>(
      `SELECT dm.module_key, dm.level FROM employee_details ed
       JOIN department_modules dm ON dm.department_id = ed.department_id
       WHERE ed.user_id = $1
       UNION ALL
       SELECT dm.module_key, dm.level FROM departments d
       JOIN department_modules dm ON dm.department_id = d.id
       WHERE d.director_id = $1`,
      [userId]
    ),
    query<{ module_key: ModuleKey; level: GrantLevel }>(`SELECT module_key, level FROM user_module_grants WHERE user_id = $1`, [userId]),
  ]);
  return MODULE_KEYS.map((key) => ({
    key,
    department: maxLevel(dept.rows.filter((r) => r.module_key === key).map((r) => r.level)),
    grant: grants.rows.find((g) => g.module_key === key)?.level ?? null,
  }));
}

// A person's level in a module, Admin-level being full access.
export async function moduleLevel(session: { uid: number; role: UserRole }, moduleKey: ModuleKey): Promise<ModuleLevel> {
  if (isAdminLevel(session.role)) return "approve";
  const access = (await getModuleAccessForUser(session.uid)).find((a) => a.key === moduleKey)!;
  return effectiveLevel({ adminLevel: false, departmentLevels: [access.department], grant: access.grant });
}

// The check a module's routes use from phase (c) on: at least `need`.
export async function canModule(session: { uid: number; role: UserRole }, moduleKey: ModuleKey, need: ModuleLevel): Promise<boolean> {
  return atLeast(await moduleLevel(session, moduleKey), need);
}

// Sets a person's own grants (the Super Admin; the route checks): a level
// per module, or null to remove it. Each change is an audit row on the
// person.
export async function setModuleGrants(
  userId: number,
  grants: Partial<Record<ModuleKey, GrantLevel | null>>,
  actor: { id: number; username: string }
): Promise<void> {
  const before = new Map((await getModuleAccessForUser(userId)).map((a) => [a.key, a.grant]));
  const changes: { key: ModuleKey; from: GrantLevel | null; to: GrantLevel | null }[] = [];
  await withTransaction(async (client) => {
    for (const key of MODULE_KEYS) {
      if (!(key in grants)) continue;
      const to = grants[key] ?? null;
      const from = before.get(key) ?? null;
      if (to === from) continue;
      if (to === null) await client.query(`DELETE FROM user_module_grants WHERE user_id = $1 AND module_key = $2`, [userId, key]);
      else
        await client.query(
          `INSERT INTO user_module_grants (user_id, module_key, level, granted_by, granted_at) VALUES ($1, $2, $3, $4, now())
           ON CONFLICT (user_id, module_key) DO UPDATE SET level = EXCLUDED.level, granted_by = EXCLUDED.granted_by, granted_at = now()`,
          [userId, key, to, actor.id]
        );
      changes.push({ key, from, to });
    }
  });
  for (const c of changes) {
    await insertAuditLog({
      entityType: "user",
      entityId: userId,
      field: `module_access_${c.key}`,
      oldValue: c.from,
      newValue: c.to,
      actorId: actor.id,
      actorUsername: actor.username,
    });
  }
}

// The convenience check every module's page.tsx / API route uses: Admin-level
// always passes; otherwise the user's own Department must map to this module.
// VIEW-only — every write route stays a separate, untouched
// `isAdminLevel(session.role)` check, unaffected by this function.
export async function canAccessModule(
  session: { uid: number; role: UserRole },
  moduleKey: ModuleKey
): Promise<boolean> {
  if (isAdminLevel(session.role)) return true;
  const modules = await getModuleKeysForUser(session.uid);
  return modules.includes(moduleKey);
}
