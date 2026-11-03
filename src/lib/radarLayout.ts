import type { OrgSnapshot } from "@/lib/orgHierarchy";

// Where each person's dot sits on the radar (docs/erp-v5-roadmap.md, "Radar
// — the plan", Part 2). Pure — no DB — so it's unit-tested directly.
//
// People cluster by the structure they sit in: a group tree of Chief
// Officer -> Director -> Department -> Project -> Team. Every group gets a
// slice of the circle sized by its headcount, shrunk a little inside its
// parent's slice so sibling groups separate visibly at every level. A
// group's leader sits at the middle of its slice; its members spread across
// it. Distance from the centre is rank: the CEO at the centre, members on
// the outer ring. Laid out over the whole company, not only who's checked
// in, so a person's dot is always in the same place.

export type RadarRank =
  | "ceo"
  | "chief_officer"
  | "director"
  | "manager"
  | "project_head"
  | "team_lead"
  | "member";

// Fraction of the scope's radius.
export const RANK_RADIUS: Record<RadarRank, number> = {
  ceo: 0,
  chief_officer: 0.2,
  director: 0.36,
  manager: 0.52,
  project_head: 0.64,
  team_lead: 0.76,
  member: 0.88,
};

// Neighbouring members alternate this far in and out of their ring, so
// names above adjacent dots don't sit on one line.
const MEMBER_STAGGER = 0.035;
// Members of one group sit this far apart along their ring (as a fraction
// of the radius), bunched at the middle of the group's slice rather than
// spread across all of it — so a group reads as a tight cluster and the
// rest of its slice becomes the gap to the next. Squeezed closer when the
// slice is too narrow for that.
const MEMBER_SPACING = 0.09;
// Each group keeps this fraction of its slice free on either side.
const GROUP_PAD = 0.08;

// `path` = the person's group keys from the top, e.g. ["co:2", "dir:120",
// "dept:5", "proj:3", "team:7"] — any level may be missing. Keys only need
// to be the same for everyone in the same group.
export type RadarPlacement = { id: number; rank: RadarRank; path: string[] };

// Unit disc, centre (0, 0): x to the right, y downwards (CSS-style).
export type RadarPoint = { x: number; y: number };

type GroupNode = {
  key: string;
  children: Map<string, GroupNode>;
  leaders: RadarPlacement[];
  members: RadarPlacement[];
  weight: number;
};

function newGroup(key: string): GroupNode {
  return { key, children: new Map(), leaders: [], members: [], weight: 0 };
}

function weigh(node: GroupNode): number {
  let w = node.leaders.length + node.members.length;
  for (const child of node.children.values()) w += weigh(child);
  node.weight = w;
  return w;
}

// Clockwise from 12 o'clock, the way the sweep turns.
function polar(angleDeg: number, radius: number): RadarPoint {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: radius * Math.sin(rad), y: -radius * Math.cos(rad) };
}

export function layoutRadar(people: RadarPlacement[]): Map<number, RadarPoint> {
  const root = newGroup("");
  for (const p of people) {
    let node = root;
    for (const key of p.path) {
      let next = node.children.get(key);
      if (!next) {
        next = newGroup(key);
        node.children.set(key, next);
      }
      node = next;
    }
    if (p.rank === "member") node.members.push(p);
    else node.leaders.push(p);
  }
  weigh(root);

  const out = new Map<number, RadarPoint>();
  const place = (node: GroupNode, a0: number, a1: number) => {
    // Normally one leader per group; if there are more, they share the slice.
    node.leaders.forEach((p, i) => {
      const angle = a0 + ((i + 0.5) * (a1 - a0)) / node.leaders.length;
      out.set(p.id, polar(angle, RANK_RADIUS[p.rank]));
    });

    const children = [...node.children.values()].sort((a, b) => a.key.localeCompare(b.key));
    const total = children.reduce((sum, c) => sum + c.weight, 0) + node.members.length;
    if (total === 0) return;
    let cursor = a0;
    for (const child of children) {
      const span = ((a1 - a0) * child.weight) / total;
      const pad = span * GROUP_PAD;
      place(child, cursor + pad, cursor + span - pad);
      cursor += span;
    }
    // This group's own members (no narrower group) take the rest of its
    // slice, bunched at its middle.
    const k = node.members.length;
    const maxStep = (MEMBER_SPACING / RANK_RADIUS.member) * (180 / Math.PI);
    const step = Math.min(maxStep, (a1 - cursor) / k);
    const mid = (cursor + a1) / 2;
    node.members.forEach((p, i) => {
      const angle = mid + (i - (k - 1) / 2) * step;
      const stagger = k > 1 ? (i % 2 === 0 ? -MEMBER_STAGGER : MEMBER_STAGGER) : 0;
      out.set(p.id, polar(angle, RANK_RADIUS.member + stagger));
    });
  };
  place(root, 0, 360);
  return out;
}

// Everyone in the org snapshot, with their rank and group path. Rank follows
// the same precedence as loadOrgSnapshot()'s reporting chain (a Team Lead
// who's also in a Project is placed as the Lead, and so on). Anyone with no
// title and no Department lands in one shared "unassigned" group.
export function placementsFromSnapshot(s: OrgSnapshot): RadarPlacement[] {
  const coKey = (id: number | null): string[] =>
    id !== null && s.people.get(id)?.titleKey === "chief_officer" ? [`co:${id}`] : [];
  // A Director's boss is their Chief Officer (lib/orgHierarchy.ts derives it).
  const directorPath = (id: number): string[] => [...coKey(s.boss.get(id) ?? null), `dir:${id}`];
  const deptPath = (id: number): string[] => {
    const d = s.departments.get(id);
    if (!d) return [];
    return [...(d.directorId !== null ? directorPath(d.directorId) : []), `dept:${id}`];
  };
  const projectPath = (id: number): string[] => {
    const p = s.projects.get(id);
    return p ? [...deptPath(p.departmentId), `proj:${id}`] : [];
  };
  const teamPath = (id: number): string[] => {
    const t = s.teams.get(id);
    return t ? [...projectPath(t.projectId), `team:${id}`] : [];
  };
  const managedDept = new Map<number, number>();
  for (const d of s.departments.values()) if (d.managerId !== null) managedDept.set(d.managerId, d.id);

  const unassigned: RadarPlacement = { id: 0, rank: "member", path: ["unassigned"] };
  const result: RadarPlacement[] = [];
  for (const p of s.people.values()) {
    let placed: Omit<RadarPlacement, "id"> | null = null;
    if (p.titleKey === "ceo") placed = { rank: "ceo", path: [] };
    else if (p.titleKey === "chief_officer") placed = { rank: "chief_officer", path: [`co:${p.id}`] };
    else if (p.titleKey === "director") placed = { rank: "director", path: directorPath(p.id) };
    else if (managedDept.has(p.id)) placed = { rank: "manager", path: deptPath(managedDept.get(p.id)!) };
    else if (s.teamOfLead.has(p.id)) placed = { rank: "team_lead", path: teamPath(s.teamOfLead.get(p.id)!) };
    else if (s.projectsHeadedBy.has(p.id))
      placed = { rank: "project_head", path: projectPath(Math.min(...s.projectsHeadedBy.get(p.id)!)) };
    else if (s.teamOfMember.has(p.id)) placed = { rank: "member", path: teamPath(s.teamOfMember.get(p.id)!) };
    else if (s.projectOfDirect.has(p.id)) placed = { rank: "member", path: projectPath(s.projectOfDirect.get(p.id)!) };
    else if (p.departmentId !== null) placed = { rank: "member", path: deptPath(p.departmentId) };
    // A path that resolved to nothing (a Department/Project that no longer
    // exists) is treated the same as having none.
    if (!placed || (placed.rank !== "ceo" && placed.path.length === 0)) placed = unassigned;
    result.push({ ...placed, id: p.id });
  }
  return result;
}
