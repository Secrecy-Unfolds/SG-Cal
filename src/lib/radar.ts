import { query } from "@/lib/db";
import { loadOrgSnapshot, type OrgSnapshot } from "@/lib/orgHierarchy";
import { formatJobTitle } from "@/lib/orgDisplay";
import { layoutRadar, placementsFromSnapshot, type RadarPoint } from "@/lib/radarLayout";
import { formatMuscat, toMuscatDateInput } from "@/lib/time";

type PresentRow = { user_id: number; check_in_at: Date; check_out_at: Date | null };

// Today's check-ins (Muscat date), the org snapshot, and every person's
// position (lib/radarLayout.ts) — shared by the two loaders below.
async function loadRadar(): Promise<{ snapshot: OrgSnapshot; present: PresentRow[]; points: Map<number, RadarPoint> }> {
  const [snapshot, present] = await Promise.all([
    loadOrgSnapshot(),
    query<PresentRow>(
      `SELECT user_id, check_in_at, check_out_at FROM attendance_records WHERE work_date = $1 ORDER BY user_id`,
      [toMuscatDateInput(new Date())]
    ),
  ]);
  return { snapshot, present: present.rows.filter((r) => snapshot.people.has(r.user_id)), points: layoutRadar(placementsFromSnapshot(snapshot)) };
}

// One dot per person checked in today, placed by hierarchy. Positions only
// — no names — since this feeds the background radar behind every page.
export type RadarContact = { id: number; x: number; y: number };

export async function getRadarContacts(): Promise<RadarContact[]> {
  const { present, points } = await loadRadar();
  return present.map((r) => ({ id: r.user_id, ...points.get(r.user_id)! }));
}

// The Radar page's dots (app/radar): the same positions plus the name shown
// above each one and the hover card's details. Only loaded on that page,
// which is Super Admin / CEO only.
export type RadarPerson = RadarContact & {
  name: string;
  username: string;
  pictureUrl: string | null;
  jobTitle: string;
  department: string | null;
  project: string | null;
  team: string | null;
  checkIn: string; // "08:12 am", Muscat
  checkOut: string | null;
};

const formatClock = (d: Date) => formatMuscat(d, { hour: "2-digit", minute: "2-digit", hour12: true });

export async function getRadarPeople(): Promise<RadarPerson[]> {
  const { snapshot: s, present, points } = await loadRadar();
  if (present.length === 0) return [];
  const [users, departments, projects, teams] = await Promise.all([
    query<{ id: number; name: string; picture_url: string | null }>(
      `SELECT id, name, picture_url FROM users WHERE id = ANY($1::int[])`,
      [present.map((r) => r.user_id)]
    ),
    query<{ id: number; name: string }>(`SELECT id, name FROM departments`),
    query<{ id: number; name: string }>(`SELECT id, name FROM projects`),
    query<{ id: number; name: string }>(`SELECT id, name FROM teams`),
  ]);
  const userOf = new Map(users.rows.map((u) => [u.id, u]));
  const deptName = new Map(departments.rows.map((d) => [d.id, d.name]));
  const projectName = new Map(projects.rows.map((p) => [p.id, p.name]));
  const teamName = new Map(teams.rows.map((t) => [t.id, t.name]));

  return present.map((r) => {
    const person = s.people.get(r.user_id)!;
    const user = userOf.get(r.user_id);
    // Narrowest structure first: the Team they lead or are in, else the
    // Project they head or belong to directly; the Department follows from
    // that, else their own.
    const teamId = s.teamOfLead.get(r.user_id) ?? s.teamOfMember.get(r.user_id) ?? null;
    const headed = s.projectsHeadedBy.get(r.user_id);
    const projectId =
      (teamId !== null ? s.teams.get(teamId)?.projectId : undefined) ??
      (headed ? Math.min(...headed) : undefined) ??
      s.projectOfDirect.get(r.user_id) ??
      null;
    const departmentId =
      (projectId !== null ? s.projects.get(projectId)?.departmentId : undefined) ?? person.departmentId;
    const department = departmentId !== null ? deptName.get(departmentId) ?? null : null;
    return {
      id: r.user_id,
      ...points.get(r.user_id)!,
      name: user?.name.trim() || person.username,
      username: person.username,
      pictureUrl: user?.picture_url ?? null,
      jobTitle: person.titleName
        ? formatJobTitle({ name: person.titleName, qualified_by_department: person.titleQualified }, department)
        : "",
      department,
      project: projectId !== null ? projectName.get(projectId) ?? null : null,
      team: teamId !== null ? teamName.get(teamId) ?? null : null,
      checkIn: formatClock(r.check_in_at),
      checkOut: r.check_out_at ? formatClock(r.check_out_at) : null,
    };
  });
}

// The person holding the CEO job title — the same "person, not just a role"
// check the CEO overview page makes. Gates the radar alongside Admin-level.
export async function isCeo(userId: number): Promise<boolean> {
  const res = await query(
    `SELECT 1 FROM employee_details ed
     JOIN job_titles jt ON jt.id = ed.job_title_id
     WHERE ed.user_id = $1 AND jt.structural_key = 'ceo'`,
    [userId]
  );
  return res.rows.length > 0;
}
