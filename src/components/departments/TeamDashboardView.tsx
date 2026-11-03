import Link from "next/link";
import PageHeader from "@/components/hud/PageHeader";
import type { ProjectRow, TeamRow } from "@/lib/projectDisplay";

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide">{label}</div>
      <div className="text-sm">{value || "—"}</div>
    </div>
  );
}

export default function TeamDashboardView({
  team,
  project,
  canOpenProject,
}: {
  team: TeamRow;
  project: ProjectRow;
  // A Team Lead / member can't open the Project above (lib/dashboardAccess.ts).
  canOpenProject: boolean;
}) {
  return (
    <div>
      {canOpenProject && (
        <Link
          href={`/departments/${project.department_id}/projects/${project.id}`}
          className="text-xs text-accent dark:text-blue-300 hover:underline"
        >
          ← Back to {project.name}
        </Link>
      )}
      <PageHeader label={`TEAM · ${project.name.toUpperCase()}`} title={team.name} />

      <div className="rounded-2xl border border-black/5 dark:border-white/10 p-4 mb-6 bg-white dark:bg-neutral-900">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <Field label="Team Lead" value={team.team_lead_username ?? ""} />
          <Field label="Project" value={project.name} />
          <Field label="Department" value={project.department_name} />
        </div>
      </div>

      <h2 className="font-heading font-semibold text-base uppercase tracking-wide mb-2">Members</h2>
      <div className="rounded-xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-4">
        {team.members.length === 0 ? (
          <p className="text-xs text-black/40 dark:text-white/40">No members yet.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {team.members.map((m) => (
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
