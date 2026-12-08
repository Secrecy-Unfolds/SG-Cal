// Client-safe Organization-structure types/helpers — no server-only imports
// (same split as hrDisplay.ts / eventDisplay.ts: lib/org.ts imports `pg`).

export type StructuralKey = "ceo" | "chief_officer" | "director" | "manager" | "project_head" | "team_lead";

// Titles that mirror a real role in the structure: a Department's Manager or
// Director, a Project's Head, a Team's Lead. They're assigned THROUGH that
// structure (which sets the person's title automatically) and can't be picked
// by hand on an employee — that's what keeps title and structure from
// disagreeing. CEO and Chief Officer have no structural counterpart, so they
// are picked by hand.
export const STRUCTURE_CONTROLLED_KEYS: StructuralKey[] = ["manager", "director", "project_head", "team_lead"];

export function isStructureControlled(key: StructuralKey | null): boolean {
  return key !== null && STRUCTURE_CONTROLLED_KEYS.includes(key);
}

export type JobTitleRow = {
  id: number;
  name: string;
  level: number; // 1 = top of the hierarchy
  qualified_by_department: boolean;
  structural_key: StructuralKey | null;
  member_count: number;
};

export const FACILITY_TYPES = ["office", "warehouse", "vessel"] as const;
export type FacilityType = (typeof FACILITY_TYPES)[number];
export const FACILITY_TYPE_LABELS: Record<FacilityType, string> = {
  office: "Office",
  warehouse: "Warehouse",
  vessel: "Vessel",
};
export function isFacilityType(value: string): value is FacilityType {
  return (FACILITY_TYPES as readonly string[]).includes(value);
}

export type FacilityRow = {
  id: number;
  name: string;
  address: string;
  facility_type: FacilityType;
  // How many Inventory items, Attendance check-ins, and employees (via
  // usual_facility_id) currently reference this Facility — shown in the
  // delete confirmation, same pattern as JobTitleRow.member_count.
  usage_count: number;
  created_at: Date;
  updated_at: Date;
};

export type DepartmentRow = {
  id: number;
  name: string;
  description: string;
  manager_id: number | null;
  manager_username: string | null;
  director_id: number | null;
  director_username: string | null;
  // The hierarchy's Director position this Department sits under (e.g.
  // "Director of AI & Data"), or null. The department switcher groups the
  // departments that have one under a single entry per position.
  director_position: string | null;
  // The chief officer this Department reports up to (see CHIEF_OFFICERS).
  chief_officer: string | null;
  member_count: number;
  // Organization structure Phase 4 — the ERP modules this Department's
  // plain (non-Admin-level) members get VIEW-only access to.
  module_keys: import("@/lib/orgModulesDisplay").ModuleKey[];
  // 0.5.87 (F1): each of those modules' level for its members (view / edit
  // / approve).
  module_levels: Partial<Record<import("@/lib/orgModulesDisplay").ModuleKey, import("@/lib/orgModulesDisplay").GrantLevel>>;
};

// "HR Manager" / "IT Officer" for a department-qualified title held by
// someone in a department; otherwise just the title ("Director", "Intern").
export function formatJobTitle(
  title: { name: string; qualified_by_department: boolean } | null,
  departmentName: string | null
): string {
  if (!title) return "";
  return title.qualified_by_department && departmentName ? `${departmentName} ${title.name}` : title.name;
}

export type OrgChartNode = {
  id: number;
  username: string;
  label: string; // formatted title, possibly empty
  department: string;
  children: OrgChartNode[];
};

// The four chief officer positions — the only ones there are, written out in
// full (0.4.33; the short codes CTO/COO/CFO were migrated in db/schema.sql).
// A Chief Officer's employee_details.position is exactly one `title`, held by
// one person, and departments.chief_officer is the `title` of the position a
// Department reports up to. `slug` is the URL segment for
// /chief-officers/[slug].
export const CHIEF_OFFICERS = [
  { title: "Chief Technology Officer", slug: "cto" },
  { title: "Head of Engineering", slug: "head-of-engineering" },
  { title: "Chief Operating Officer", slug: "coo" },
  { title: "Chief Financial Officer", slug: "cfo" },
] as const;

export function chiefOfficerBySlug(slug: string) {
  return CHIEF_OFFICERS.find((c) => c.slug === slug) ?? null;
}

export function isChiefOfficerPosition(position: string): boolean {
  return CHIEF_OFFICERS.some((c) => c.title === position);
}

// The two "divisions" (docs/erp-v6-roadmap.md, "Sidebar: Engineering and
// Software & AI as one entry each"): every Department under one of these
// Chief Officer positions shows in the sidebar as ONE entry, which opens one
// page (/divisions/[slug]) with that division's people, inventory and
// projects, instead of 27 Department rows and 7 Director groups. Matched by
// `departments.chief_officer`, never by name, so a renamed Department stays
// in its division. The Departments themselves, their Managers, Directors and
// pages are unchanged.
export const DIVISIONS = [
  { slug: "engineering", label: "Engineering", chiefOfficer: "Head of Engineering" },
  { slug: "software-ai", label: "Software & AI", chiefOfficer: "Chief Technology Officer" },
] as const;

export type Division = (typeof DIVISIONS)[number];
export type DivisionSlug = Division["slug"];

export function divisionBySlug(slug: string): Division | null {
  return DIVISIONS.find((d) => d.slug === slug) ?? null;
}

// The division a Department belongs to (by its chief_officer), or null.
export function divisionForChiefOfficer(chiefOfficer: string | null): Division | null {
  return chiefOfficer === null ? null : DIVISIONS.find((d) => d.chiefOfficer === chiefOfficer) ?? null;
}

// The CEO's position — the one option for that job title.
export const CEO_POSITION = "Chief Executive Officer";

// A Director position as shown in the department switcher and on the Director
// dashboard, without the word "Director": "Director of AI & Data" → "AI & Data",
// "Director, Engineering & R&D" → "Engineering & R&D".
export function directorLabel(position: string): string {
  return position.replace(/^Director(,| of)?\s*/, "");
}
