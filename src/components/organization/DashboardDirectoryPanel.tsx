"use client";

import { useState } from "react";
import Link from "next/link";
import { Building2, ChevronRight, FolderKanban, Search, Users as UsersIcon } from "lucide-react";
import { HudFrame } from "@/components/hud/HudFrame";
import SectionLabel from "@/components/hud/SectionLabel";
import type { DashboardDirectory, DirectoryDepartment } from "@/lib/dashboardDirectory";

// Organization → Dashboards (0.5.40): the dashboards this viewer may open,
// grouped the way the sidebar's Department picker grouped them (divisions,
// then each Director with their Departments), plus each Department's
// Projects and Teams. Everything listed here was already filtered on the
// server (lib/dashboardDirectory.ts); a name shown without a link is a
// heading for something inside it that does open.

const CARD = "bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-4";
const LINK = "text-accent dark:text-blue-300 hover:underline";

function DepartmentBlock({ d }: { d: DirectoryDepartment }) {
  return (
    <div className="py-1.5">
      <div className="flex items-center gap-1.5 text-sm font-medium">
        <Building2 size={14} className="shrink-0 text-black/40 dark:text-white/40" />
        {d.canOpen ? (
          <Link href={`/departments/${d.id}`} className={LINK}>
            {d.name}
          </Link>
        ) : (
          <span className="text-black/70 dark:text-white/70">{d.name}</span>
        )}
      </div>
      {d.projects.length > 0 && (
        <ul className="ml-5 mt-1 space-y-1">
          {d.projects.map((p) => {
            const projectHref = `/departments/${d.id}/projects/${p.id}`;
            return (
              <li key={p.id} className="text-xs">
                <div className="flex items-center gap-1.5">
                  <FolderKanban size={12} className="shrink-0 text-black/30 dark:text-white/30" />
                  {p.canOpen ? (
                    <Link href={projectHref} className={LINK}>
                      {p.name}
                    </Link>
                  ) : (
                    <span className="text-black/60 dark:text-white/60">{p.name}</span>
                  )}
                </div>
                {p.teams.length > 0 && (
                  <ul className="ml-5 mt-0.5 space-y-0.5">
                    {p.teams.map((t) => (
                      <li key={t.id} className="flex items-center gap-1.5">
                        <UsersIcon size={11} className="shrink-0 text-black/30 dark:text-white/30" />
                        <Link href={`${projectHref}/teams/${t.id}`} className={LINK}>
                          {t.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function DashboardDirectoryPanel({ directory }: { directory: DashboardDirectory }) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const matches = (text: string) => query === "" || text.toLowerCase().includes(query);
  // A Department matches on its own name, or any of its Projects / Teams.
  const departmentMatches = (d: DirectoryDepartment) =>
    matches(d.name) || d.projects.some((p) => matches(p.name) || p.teams.some((t) => matches(t.name)));

  const divisions = directory.divisions.filter((v) => matches(v.label));
  const directors = directory.directors
    .map((g) => ({ ...g, departments: matches(g.label) ? g.departments : g.departments.filter(departmentMatches) }))
    .filter((g) => matches(g.label) || g.departments.length > 0);
  const others = directory.departments.filter(departmentMatches);

  const nothingAtAll =
    directory.divisions.length === 0 && directory.directors.length === 0 && directory.departments.length === 0;
  if (nothingAtAll) {
    return (
      <p className="text-sm text-black/50 dark:text-white/50">
        No Department, Director, Project or Team dashboard is open to you.
      </p>
    );
  }
  const nothingFound = divisions.length === 0 && directors.length === 0 && others.length === 0;

  return (
    <div className="space-y-6">
      <div className="relative max-w-sm">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/30 dark:text-white/30 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search dashboards…"
          className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-neutral-900 rounded-lg border border-black/10 dark:border-white/10 outline-none focus:border-accent/50"
        />
      </div>

      {nothingFound && <p className="text-sm text-black/50 dark:text-white/50">No dashboards match &ldquo;{search}&rdquo;.</p>}

      {divisions.length > 0 && (
        <div>
          <SectionLabel className="mb-2">Divisions</SectionLabel>
          <div className="flex flex-wrap gap-2">
            {divisions.map((v) => (
              <Link
                key={v.slug}
                href={`/divisions/${v.slug}`}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-black/10 dark:border-white/10 text-sm font-mono uppercase tracking-wide text-accent dark:text-blue-300 hover:bg-black/[0.03] dark:hover:bg-white/5"
              >
                {v.label}
                <ChevronRight size={14} />
              </Link>
            ))}
          </div>
        </div>
      )}

      {directors.length > 0 && (
        <div>
          <SectionLabel className="mb-2">Directors and their Departments</SectionLabel>
          <div className="grid gap-3 sm:grid-cols-2">
            {directors.map((g) => (
              <HudFrame key={g.position} corners="tl-br" className={CARD}>
                <div className="text-xs font-mono font-semibold uppercase tracking-wide mb-1">
                  {g.canOpen ? (
                    <Link href={`/directors/${encodeURIComponent(g.position)}`} className={LINK}>
                      {g.label}
                    </Link>
                  ) : (
                    <span className="text-black/50 dark:text-white/50">{g.label}</span>
                  )}
                </div>
                {g.departments.map((d) => (
                  <DepartmentBlock key={d.id} d={d} />
                ))}
              </HudFrame>
            ))}
          </div>
        </div>
      )}

      {others.length > 0 && (
        <div>
          <SectionLabel className="mb-2">Departments without a Director</SectionLabel>
          <HudFrame corners="tl-br" className={CARD}>
            {others.map((d) => (
              <DepartmentBlock key={d.id} d={d} />
            ))}
          </HudFrame>
        </div>
      )}
    </div>
  );
}
