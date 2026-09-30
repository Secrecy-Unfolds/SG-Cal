"use client";

import type { ProjectWithTeams } from "@/lib/projects";

// v4 per-record Team/Project narrowing (docs/erp-v4-roadmap.md's
// "Visibility & access control") — shared across every module's creation
// form. Both fields optional, matching the confirmed "untagged = still
// Department-wide visible" default: leaving Project blank means the
// record isn't scoped to anyone's Team/Project at all; picking a Project
// but leaving Team blank means "this Project as a whole, no specific
// Team" (still visible to every Team in it, plus the Project Head).
// Picking a Team always implies its own Project — changing the Project
// selection clears any previously-chosen Team, since a Team belongs to
// exactly one Project.
export type TeamProjectValue = { projectId: number | null; teamId: number | null };

export default function TeamProjectPicker({
  projects,
  value,
  onChange,
  disabled = false,
}: {
  projects: ProjectWithTeams[];
  value: TeamProjectValue;
  onChange: (value: TeamProjectValue) => void;
  disabled?: boolean;
}) {
  const selectedProject = projects.find((p) => p.id === value.projectId) ?? null;

  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="block">
        <span className="block text-xs text-black/50 dark:text-white/50 mb-1">Project (optional)</span>
        <select
          value={value.projectId ?? ""}
          disabled={disabled}
          onChange={(e) => onChange({ projectId: e.target.value ? Number(e.target.value) : null, teamId: null })}
          className="w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-50"
        >
          <option value="">— No Project (Department-wide) —</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="block text-xs text-black/50 dark:text-white/50 mb-1">Team (optional)</span>
        <select
          value={value.teamId ?? ""}
          disabled={disabled || !selectedProject}
          onChange={(e) => onChange({ ...value, teamId: e.target.value ? Number(e.target.value) : null })}
          className="w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-50"
        >
          <option value="">— Whole Project (no specific Team) —</option>
          {selectedProject?.teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
