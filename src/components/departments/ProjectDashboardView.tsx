import Link from "next/link";
import {
  PROJECT_STATUS_BADGE_CLASS,
  PROJECT_STATUS_LABELS,
  type ProjectDetail,
} from "@/lib/projectDisplay";
import { formatDateOnly, formatMoney } from "@/lib/procurementDisplay";
import PageHeader from "@/components/hud/PageHeader";
import TeamSummaryCard from "@/components/departments/TeamSummaryCard";

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide">{label}</div>
      <div className="text-sm">{value || "—"}</div>
    </div>
  );
}

// Read-only Project dashboard for a Department-scoped viewer — structural
// copy of ProjectDetailClient.tsx's info card with Edit/Delete stripped.
// Budget/currency are Admin-only (confirmed): plain Department viewers do
// not see them, matching the redaction pattern HR uses for salary.
export default function ProjectDashboardView({
  project,
  isAdmin,
  canOpenDepartment,
  openTeamIds,
}: {
  project: ProjectDetail;
  isAdmin: boolean;
  // Whether the viewer may open the Department above / each Team below
  // (lib/dashboardAccess.ts) — links show only where they'd open.
  canOpenDepartment: boolean;
  openTeamIds: number[];
}) {
  return (
    <div>
      {canOpenDepartment && (
        <Link
          href={`/departments/${project.department_id}`}
          className="text-xs text-accent dark:text-blue-300 hover:underline"
        >
          ← Back to {project.department_name}
        </Link>
      )}
      <PageHeader label={`PROJECT · ${project.department_name.toUpperCase()}`} title={project.name} />

      <div className="rounded-2xl border border-black/5 dark:border-white/10 p-4 mb-6 bg-white dark:bg-neutral-900">
        <span
          className={`inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 mb-3 ${PROJECT_STATUS_BADGE_CLASS[project.status]}`}
        >
          {PROJECT_STATUS_LABELS[project.status]}
        </span>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <Field label="Project Head" value={project.project_head_username ?? ""} />
          {isAdmin && (
            <Field
              label="Budget"
              value={project.budget ? formatMoney(project.budget, project.currency) : ""}
            />
          )}
          <Field label="Start date" value={project.start_date ? formatDateOnly(project.start_date) : ""} />
          <Field
            label="Target end date"
            value={project.target_end_date ? formatDateOnly(project.target_end_date) : ""}
          />
          <Field label="People on the project" value={String(project.member_count)} />
        </div>
        {project.description && <p className="text-sm mt-4 whitespace-pre-wrap">{project.description}</p>}
      </div>

      <h2 className="font-heading font-semibold text-base uppercase tracking-wide mb-2">Teams</h2>
      {project.teams.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50 mb-8">No teams yet.</p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mb-8">
          {project.teams.map((t) => (
            <TeamSummaryCard
              key={t.id}
              team={t}
              href={
                openTeamIds.includes(t.id)
                  ? `/departments/${project.department_id}/projects/${project.id}/teams/${t.id}`
                  : undefined
              }
            />
          ))}
        </div>
      )}

      <h2 className="font-heading font-semibold text-base uppercase tracking-wide mb-1">Directly on the project</h2>
      <p className="text-xs text-black/50 dark:text-white/50 mb-3">
        People on this project without a team report to the Project Head.
      </p>
      <div className="rounded-xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-4">
        {project.direct_members.length === 0 ? (
          <p className="text-xs text-black/40 dark:text-white/40">No one is directly on the project.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {project.direct_members.map((m) => (
              <span
                key={m.id}
                className="inline-flex items-center gap-1 rounded-full text-xs px-2.5 py-1 bg-black/5 dark:bg-white/10"
              >
                {m.username}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
