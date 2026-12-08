import { query } from "@/lib/db";
import { formatJobTitle } from "@/lib/orgDisplay";
import type { DivisionScope } from "@/lib/divisionScope";

// Data for a division's page (/divisions/[slug]), always narrowed to the
// viewer's DivisionScope (lib/divisionScope.ts). Nothing here decides access.

export type DivisionMember = {
  id: number;
  // users.name, or the username when no name is set.
  display_name: string;
  username: string;
  email: string;
  job_title: string;
  department_id: number | null;
  department_name: string | null;
  // Where they sit below the Department: "Project › Team", "Project" (a
  // direct member), "Head of A, B", or "" when they're on no Project.
  placement: string;
};

// Approved expense transactions spent on each Project, per currency (never
// blended). A transaction counts for a Project when it's tagged to it,
// directly or through one of its Teams, or comes from a purchase order or a
// recurring expense tagged that way. The first of those that's set decides
// (COALESCE), so a transaction is never counted for two Projects. Pending and
// rejected expenses don't count, the same as capital budgets' "actual".
export async function getProjectSpend(projectIds: number[]): Promise<Map<number, Map<string, number>>> {
  const spend = new Map<number, Map<string, number>>();
  if (projectIds.length === 0) return spend;
  const res = await query<{ project_id: number; currency: string; total: string }>(
    `WITH attributed AS (
       SELECT t.amount, t.currency,
              COALESCE(t.project_id, tt.project_id, po.project_id, pot.project_id, re.project_id, ret.project_id) AS project_id
       FROM accounting_transactions t
       LEFT JOIN teams tt ON tt.id = t.team_id
       LEFT JOIN purchase_orders po ON po.id = t.purchase_order_id
       LEFT JOIN teams pot ON pot.id = po.team_id
       LEFT JOIN recurring_expenses re ON re.id = t.recurring_expense_id
       LEFT JOIN teams ret ON ret.id = re.team_id
       WHERE t.type = 'expense' AND t.status = 'approved'
     )
     SELECT project_id, currency, SUM(amount) AS total
     FROM attributed
     WHERE project_id = ANY($1::int[])
     GROUP BY project_id, currency`,
    [projectIds]
  );
  for (const r of res.rows) {
    const byCurrency = spend.get(r.project_id) ?? new Map<string, number>();
    byCurrency.set(r.currency, parseFloat(r.total));
    spend.set(r.project_id, byCurrency);
  }
  return spend;
}

// Everyone in a visible Department, plus the people on a visible Project
// (its Head and direct members) or Team (its Lead and members), so a Project
// Head or Team Lead sees their own people even without the Department.
// Salary and personal details are deliberately not selected.
export async function listDivisionMembers(scope: DivisionScope): Promise<DivisionMember[]> {
  const res = await query<{
    id: number;
    username: string;
    name: string;
    email: string;
    title_name: string | null;
    title_qualified: boolean | null;
    department_id: number | null;
    department_name: string | null;
    placement: string;
  }>(
    `WITH visible AS (
       SELECT ed.user_id FROM employee_details ed WHERE ed.department_id = ANY($1::int[])
       UNION SELECT p.project_head_id FROM projects p WHERE p.id = ANY($2::int[]) AND p.project_head_id IS NOT NULL
       UNION SELECT pm.user_id FROM project_members pm WHERE pm.project_id = ANY($2::int[])
       UNION SELECT t.team_lead_id FROM teams t WHERE t.id = ANY($3::int[]) AND t.team_lead_id IS NOT NULL
       UNION SELECT tm.user_id FROM team_members tm WHERE tm.team_id = ANY($3::int[])
     )
     SELECT u.id, u.username, u.name, u.email,
            jt.name AS title_name, jt.qualified_by_department AS title_qualified,
            ed.department_id, d.name AS department_name,
            COALESCE(
              (SELECT p.name || ' › ' || t.name
                 FROM teams t JOIN projects p ON p.id = t.project_id
                 WHERE t.team_lead_id = u.id OR t.id IN (SELECT team_id FROM team_members WHERE user_id = u.id)
                 ORDER BY t.id LIMIT 1),
              (SELECT p.name FROM project_members pm JOIN projects p ON p.id = pm.project_id
                 WHERE pm.user_id = u.id ORDER BY p.id LIMIT 1),
              (SELECT 'Head of ' || string_agg(p.name, ', ' ORDER BY p.name) FROM projects p WHERE p.project_head_id = u.id),
              ''
            ) AS placement
     FROM visible v
     JOIN users u ON u.id = v.user_id
     LEFT JOIN employee_details ed ON ed.user_id = u.id
     LEFT JOIN job_titles jt ON jt.id = ed.job_title_id
     LEFT JOIN departments d ON d.id = ed.department_id
     ORDER BY d.name ASC NULLS LAST, lower(COALESCE(NULLIF(u.name, ''), u.username)) ASC`,
    [scope.departmentIds, scope.projectIds, scope.teamIds]
  );
  return res.rows.map((r) => ({
    id: r.id,
    display_name: r.name.trim() || r.username,
    username: r.username,
    email: r.email,
    job_title: formatJobTitle(
      r.title_name === null ? null : { name: r.title_name, qualified_by_department: r.title_qualified ?? false },
      r.department_name
    ),
    department_id: r.department_id,
    department_name: r.department_name,
    placement: r.placement,
  }));
}
