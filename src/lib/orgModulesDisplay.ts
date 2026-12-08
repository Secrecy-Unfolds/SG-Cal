// Client-safe module-access types/constants — no server-only imports
// (lib/orgModules.ts imports `pg`). Organization structure Phase 4 (module
// slice, confirmed 2026-09-22): a Department maps to zero or more of these;
// a plain user in that Department gets VIEW-only access to the module.
//
// Deliberately only the four "line of business" modules — Organization and
// Projects stay Admin-level-only regardless of department, since they're
// structural/admin surfaces, not something a Department "does".
// 0.5.100: "relations", Investor & Government Relations (docs/erp-v6-roadmap.md).
export const MODULE_KEYS = ["procurement", "inventory", "accounting", "hr", "sales", "relations"] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export const MODULE_LABELS: Record<ModuleKey, string> = {
  procurement: "Procurement",
  inventory: "Inventory",
  accounting: "Accounting",
  hr: "HR",
  sales: "Sales",
  relations: "Investor & Government Relations",
};

export function isModuleKey(value: unknown): value is ModuleKey {
  return MODULE_KEYS.includes(value as ModuleKey);
}

// ---- Permission levels (0.5.87, F1 phase a; the user's answers
// 2026-12-06): none < view < edit < approve, per module. ----

export const MODULE_LEVELS = ["none", "view", "edit", "approve"] as const;
export type ModuleLevel = (typeof MODULE_LEVELS)[number];
// What a Department row or a person's grant can hold ("none" is no row).
export type GrantLevel = Exclude<ModuleLevel, "none">;

export const MODULE_LEVEL_LABELS: Record<ModuleLevel, string> = {
  none: "No access",
  view: "View",
  edit: "Edit",
  approve: "Approve",
};

export function isModuleLevel(value: unknown): value is ModuleLevel {
  return MODULE_LEVELS.includes(value as ModuleLevel);
}
export function isGrantLevel(value: unknown): value is GrantLevel {
  return value === "view" || value === "edit" || value === "approve";
}

export const levelRank = (l: ModuleLevel) => MODULE_LEVELS.indexOf(l);

export function maxLevel(levels: (ModuleLevel | null | undefined)[]): ModuleLevel {
  return levels.reduce<ModuleLevel>((best, l) => (l && levelRank(l) > levelRank(best) ? l : best), "none");
}

// A person's level in one module: Admin-level has full access ("approve");
// anyone else the highest of their Departments' (their own, and any they
// Direct) and their own grant.
export function effectiveLevel(input: { adminLevel: boolean; departmentLevels: ModuleLevel[]; grant: ModuleLevel | null }): ModuleLevel {
  if (input.adminLevel) return "approve";
  return maxLevel([...input.departmentLevels, input.grant]);
}

export const atLeast = (have: ModuleLevel, need: ModuleLevel) => levelRank(have) >= levelRank(need);

// A request's { moduleKey: level } (0.5.87): only known modules and levels.
export function parseModuleLevels(value: unknown): Partial<Record<ModuleKey, GrantLevel>> {
  const out: Partial<Record<ModuleKey, GrantLevel>> = {};
  if (!value || typeof value !== "object") return out;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isModuleKey(k) && isGrantLevel(v)) out[k] = v;
  }
  return out;
}
