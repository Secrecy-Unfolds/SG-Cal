import {
  canManageEmployeeKpis,
  createKpi,
  getDirectReportIds,
  getKpiById,
  hasManagerialRole,
  listKpiPeriods,
  listKpisForPeriod,
  updateKpiGoal,
  type KpiPeriodRow,
} from "@/lib/kpi";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getEmailsByIds, isAdminLevel } from "@/lib/users";
import { sendMail } from "@/lib/mailer";
import { importedKpisEmail, type ImportedKpiNotice } from "@/lib/kpiEmailTemplates";
import {
  ImportRowError,
  numberOf,
  textOf,
  userIdByUsername,
  type AppliedRow,
  type ImportDefinition,
  type ImportRow,
  type ImportRunContext,
} from "@/lib/imports/context";
import type { ImportColumn } from "@/lib/imports/types";
import type { ReportRow } from "@/lib/reports/types";

// KPI goals import (0.5.16). The same rules as the KPIs page's goal form
// (POST /api/kpis) and its edit (PUT /api/kpis/[id]):
//   - Admin-level sets goals for anyone; anyone else only for their own
//     direct reports (canManageEmployeeKpis)
//   - only in an open Goals period; title required; weight zero or more
//   - an edit only while the goal is still pending (not scored)
// Scores aren't imported: scoring stays on the page, with its own rules.
// Weights aren't required to add up, the same as the form. Each employee
// gets ONE email listing every goal the import set or changed for them.

const COLUMNS: ImportColumn[] = [
  {
    key: "id",
    header: "ID",
    type: "integer",
    note: "Leave blank for a new goal. Filled in by Download current records; with Update existing records on, finds that goal.",
  },
  { key: "period", header: "Period", type: "text", required: "always", note: "An open Goals period's name, exactly as on the KPIs page." },
  { key: "employee", header: "Employee", type: "username", required: "always" },
  { key: "title", header: "Title", type: "text", required: "new" },
  { key: "description", header: "Description", type: "text" },
  { key: "target", header: "Target", type: "text" },
  { key: "weight", header: "Weight", type: "number", note: "Zero or more. Weights don't have to add up." },
];

const HEADER: Record<string, string> = Object.fromEntries(COLUMNS.map((c) => [c.key, c.header]));

async function periodByName(ctx: ImportRunContext, name: string): Promise<KpiPeriodRow> {
  const periods = await ctx.memo("kpi:periods", () => listKpiPeriods("goals"));
  const matches = periods.filter((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (matches.length === 0) throw new ImportRowError(`There's no Goals period called "${name}"`, HEADER.period);
  if (matches.length > 1) throw new ImportRowError(`More than one Goals period is called "${name}"; rename one first`, HEADER.period);
  if (matches[0].status !== "open") throw new ImportRowError(`The period "${matches[0].name}" is closed`, HEADER.period);
  return matches[0];
}

function employeeIdFor(ctx: ImportRunContext, username: string): Promise<number> {
  return userIdByUsername(ctx, username, HEADER.employee);
}

function checkWeight(weight: number | null) {
  if (weight !== null && weight < 0) throw new ImportRowError("Weight must be zero or more", HEADER.weight);
}

async function addGoal(row: ImportRow, period: KpiPeriodRow, employeeId: number, ctx: ImportRunContext): Promise<AppliedRow> {
  const title = textOf(row, "title");
  if (title === null) throw new ImportRowError("Title is required for a new goal", HEADER.title);
  const weight = numberOf(row, "weight");
  checkWeight(weight);
  if (!(await canManageEmployeeKpis(ctx.session, employeeId))) {
    throw new ImportRowError("You can only set goals for your own direct reports", HEADER.employee);
  }
  const kpi = await createKpi({
    periodId: period.id,
    employeeId,
    title,
    description: textOf(row, "description") ?? "",
    target: textOf(row, "target") ?? "",
    weight,
    setBy: ctx.session.uid,
  });
  ctx.notify(employeeId, { kpi, periodName: period.name, change: "added" } satisfies ImportedKpiNotice);
  return { action: "add", label: `${kpi.employee_username}: ${title} (${period.name})`, changes: [] };
}

async function updateGoal(row: ImportRow, id: number, period: KpiPeriodRow, employeeId: number, ctx: ImportRunContext): Promise<AppliedRow> {
  const existing = await getKpiById(id);
  if (!existing) throw new ImportRowError(`There's no KPI goal with ID ${id}`, HEADER.id);
  if (!ctx.update) {
    throw new ImportRowError(
      `ID ${id} is an existing goal. Turn on "Update existing records" to update it, or clear the ID to add a new one.`,
      HEADER.id
    );
  }
  if (existing.period_id !== period.id) throw new ImportRowError("A goal's period can't be changed by import", HEADER.period);
  if (existing.employee_id !== employeeId) throw new ImportRowError("A goal's employee can't be changed by import", HEADER.employee);

  const next = {
    title: textOf(row, "title") ?? existing.title,
    description: textOf(row, "description") ?? existing.description,
    target: textOf(row, "target") ?? existing.target,
    weight: numberOf(row, "weight") ?? existing.weight,
  };
  const changes = (["title", "description", "target", "weight"] as const).filter((k) => next[k] !== existing[k]).map((k) => HEADER[k]);
  const label = `${existing.employee_username}: ${next.title} (${period.name})`;
  if (changes.length === 0) return { action: "unchanged", label, changes };

  checkWeight(next.weight);
  if (!(await canManageEmployeeKpis(ctx.session, employeeId))) {
    throw new ImportRowError("You can only edit goals for your own direct reports", HEADER.employee);
  }
  if (existing.status !== "pending") throw new ImportRowError("This goal is already scored, so it can't be changed");
  if (!(await updateKpiGoal(id, next))) throw new ImportRowError("Couldn't save: it may have just been scored");
  const kpi = (await getKpiById(id)) ?? existing;
  ctx.notify(employeeId, { kpi, periodName: period.name, change: "updated" } satisfies ImportedKpiNotice);
  return { action: "update", label, changes };
}

export const kpiImport: ImportDefinition = {
  catalog: {
    key: "kpis",
    label: "KPI goals",
    group: "KPIs",
    description:
      "Sets KPI goals in an open Goals period. Each employee gets one email listing every goal set or changed for them. Scores are given on the KPIs page.",
    columns: COLUMNS,
    matchColumn: "id",
    updateNote:
      "A row with an ID updates that goal (Download current records fills IDs in) while it isn't scored yet. Filled-in cells replace the current value; blank cells leave it as it is.",
    canExport: true,
  },

  // The same people who see the KPIs page.
  async canRun(session) {
    return isAdminLevel(session.role) || hasManagerialRole(session.uid);
  },

  async applyRow(row, ctx) {
    const period = await periodByName(ctx, textOf(row, "period")!);
    const employeeId = await employeeIdFor(ctx, textOf(row, "employee")!);
    const id = numberOf(row, "id");
    return id === null ? addGoal(row, period, employeeId, ctx) : updateGoal(row, id, period, employeeId, ctx);
  },

  async afterCommit(ctx) {
    await Promise.all(
      Array.from(ctx.notifications.keys()).map(async (userId) => {
        const [email] = await getEmailsByIds([userId]);
        if (!email) return;
        const { subject, html } = importedKpisEmail(ctx.actor.username, ctx.notifications.get(userId) as ImportedKpiNotice[]);
        await sendMail({ to: [email], subject, html }).catch((err) =>
          console.error(`KPI import: summary email to user ${userId} failed`, err)
        );
      })
    );
  },

  // Goals in open Goals periods that this person manages (Admin-level: all).
  async exportRows(session) {
    const periods = (await listKpiPeriods("goals")).filter((p) => p.status === "open");
    const reports = isAdminLevel(session.role) ? undefined : getDirectReportIds(await loadOrgSnapshot(), session.uid);
    const rows: ReportRow[] = [];
    for (const p of periods) {
      for (const k of await listKpisForPeriod(p.id, reports)) {
        rows.push({
          id: k.id,
          period: p.name,
          employee: k.employee_username,
          title: k.title,
          description: k.description,
          target: k.target,
          weight: k.weight,
        });
      }
    }
    return rows;
  },
};
