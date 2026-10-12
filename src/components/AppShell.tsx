"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Boxes,
  Building2,
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  GitBranch,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Network,
  Package,
  Settings as SettingsIcon,
  Sun,
  User,
  UserCog,
  Users as UsersIcon,
  ShoppingCart,
  Target,
  Wallet,
  X,
} from "lucide-react";
import type { UserRole } from "@/lib/users";
import type { DepartmentRow } from "@/lib/orgDisplay";
import { GROUPED_CHIEF_VALUES, directorLabel } from "@/lib/orgDisplay";
import { MODULE_KEYS, MODULE_LABELS, type ModuleKey } from "@/lib/orgModulesDisplay";
import type { ProjectRow, TeamRow } from "@/lib/projectDisplay";
import RadarBackground from "@/components/hud/RadarBackground";

// Mirrors lib/users.ts's ROLE_LABELS/role badge styling — duplicated here
// (not imported) since that module pulls in `pg` via lib/db.ts and this is
// a client component; same pattern as eventDisplay.ts/procurementDisplay.ts.
const ROLE_LABELS: Record<UserRole, string> = {
  user: "User",
  admin: "Admin",
  super_admin: "Super Admin",
};

const ROLE_BADGE_CLASS: Record<UserRole, string> = {
  super_admin: "bg-violet-500/10 dark:bg-violet-500/20 text-violet-700 dark:text-violet-300",
  admin: "bg-accent/10 dark:bg-accent/20 text-accent dark:text-blue-300",
  user: "bg-black/5 dark:bg-white/10 text-black/60 dark:text-white/60",
};

// v4 Department-scoped navigation: the four gateable modules moved out of
// this flat list into the active Department's own sidebar section (see
// `DepartmentNav` below) — their routes are unchanged, only their nav
// location. Everything left here is cross-cutting/global, reachable
// regardless of which Department (if any) is active.
const GLOBAL_NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, adminOnly: false, superAdminOnly: false },
  { href: "/calendar", label: "Calendar", icon: CalendarIcon, adminOnly: false, superAdminOnly: false },
  { href: "/organization", label: "Organization", icon: Network, adminOnly: true, superAdminOnly: false },
  { href: "/audit", label: "Audit Log", icon: History, adminOnly: true, superAdminOnly: false },
  { href: "/projects", label: "Projects", icon: FolderKanban, adminOnly: true, superAdminOnly: false },
  { href: "/plans", label: "Plans & Strategy", icon: GitBranch, adminOnly: false, superAdminOnly: false },
  // Shown only to Admin-level or someone with at least one direct report
  // (src/lib/kpi.ts's hasManagerialRole) — a per-user check the static
  // adminOnly/superAdminOnly flags below can't express, so it's filtered
  // separately in visibleItems using the canSeeKpis prop.
  { href: "/kpis", label: "KPIs", icon: Target, adminOnly: false, superAdminOnly: false },
  { href: "/settings", label: "Settings", icon: SettingsIcon, adminOnly: false, superAdminOnly: true },
  { href: "/profile", label: "Profile", icon: User, adminOnly: false, superAdminOnly: false },
];

const MODULE_ICONS: Record<ModuleKey, typeof Package> = {
  procurement: Package,
  inventory: Boxes,
  accounting: Wallet,
  hr: UserCog,
  sales: ShoppingCart,
};

const MODULE_HREF: Record<ModuleKey, string> = {
  procurement: "/procurement",
  inventory: "/inventory",
  accounting: "/accounting",
  hr: "/hr",
  sales: "/sales",
};

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function SidebarAvatar({ url, size }: { url: string | null; size: number }) {
  return (
    <div
      className="rounded-full overflow-hidden bg-black/5 dark:bg-white/10 flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="w-full h-full object-cover" />
      ) : (
        <User size={Math.round(size * 0.6)} className="text-black/30 dark:text-white/30" />
      )}
    </div>
  );
}

function NavLink({
  href,
  label,
  icon: Icon,
  active,
  collapsedView,
  onClick,
}: {
  href: string;
  label: string;
  icon: typeof Package;
  active: boolean;
  collapsedView: boolean;
  onClick?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      title={collapsedView ? label : undefined}
      className={`flex items-center gap-3 rounded-lg border-l-2 py-2 text-sm font-mono font-medium uppercase tracking-wide transition-colors ${
        collapsedView ? "justify-center px-2" : "px-3"
      } ${
        active
          ? "border-accent bg-accent/10 text-accent dark:bg-accent/15"
          : "border-transparent text-black/70 dark:text-white/70 hover:bg-black/[0.03] dark:hover:bg-white/5"
      }`}
    >
      <Icon size={18} />
      {!collapsedView && label}
    </Link>
  );
}

// A real dropdown across every Department the viewer can reach (a native
// <select>'s popup is drawn by the OS on Windows/Chrome and ignores the
// page's own dark mode via CSS `color-scheme`, so this is hand-built instead
// — a button that toggles a Tailwind-styled options list, fully themed like
// the rest of the app). Admin-level always gets the full switcher. A plain
// user gets it too if they have more than one Department (a Director
// directing several, even though they hold no admin-level role) — only a
// plain user with *exactly* one gets a static label with no control, since
// their one Department is always active (see the resolution effect in
// AppShell) and there's nothing to switch between. A plain user with none:
// renders nothing (handled by the caller).
function DepartmentSwitcher({
  departments,
  activeDeptId,
  isAdmin,
  onSwitch,
}: {
  departments: DepartmentRow[];
  activeDeptId: number | null;
  isAdmin: boolean;
  onSwitch: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  if (departments.length === 0) return null;

  if (!isAdmin && departments.length === 1) {
    const dept = departments[0];
    return (
      <span className="btn-glow inline-flex">
        <div className="relative inline-flex items-center gap-2 bg-accent text-ink btn-skew pl-4 pr-5 py-2 text-sm font-mono font-semibold uppercase tracking-wide">
          <Building2 size={16} className="text-ink/70" />
          {dept.name}
        </div>
      </span>
    );
  }

  const active = departments.find((d) => d.id === activeDeptId) ?? null;

  // Departments under a Director position (the CTO's and Head of Engineering's)
  // show as one Director entry each, not as their departments. Each entry opens
  // that Director's dashboard. Every other department stays a flat entry.
  const isGrouped = (d: DepartmentRow) =>
    d.director_position !== null && GROUPED_CHIEF_VALUES.includes(d.chief_officer ?? "");
  const positions = [
    ...new Set(departments.filter(isGrouped).map((d) => d.director_position as string)),
  ];
  const flatDepts = departments.filter((d) => !isGrouped(d));

  const deptButton = (d: DepartmentRow) => (
    <button
      key={`dept-${d.id}`}
      type="button"
      onClick={() => {
        setOpen(false);
        onSwitch(d.id);
      }}
      className={`w-full text-left px-4 py-2 text-sm font-mono uppercase tracking-wide transition-colors ${
        d.id === activeDeptId
          ? "bg-accent/10 dark:bg-accent/15 text-accent dark:text-blue-300"
          : "text-black/70 dark:text-white/70 hover:bg-black/[0.03] dark:hover:bg-white/5"
      }`}
    >
      {d.name}
    </button>
  );

  return (
    <div ref={rootRef} className="relative inline-flex">
      <span className="btn-glow inline-flex">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="relative inline-flex items-center gap-2 bg-accent text-ink btn-skew pl-4 pr-5 py-2 text-sm font-mono font-semibold uppercase tracking-wide"
        >
          <Building2 size={16} className="text-ink/70" />
          {active ? active.name : "Select Department…"}
          <ChevronDown size={14} className={`text-ink/70 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </span>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-64 max-h-80 overflow-y-auto rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 shadow-lg z-30 py-1">
          {positions.map((position) => (
            <button
              key={`director-${position}`}
              type="button"
              onClick={() => {
                setOpen(false);
                router.push(`/directors/${encodeURIComponent(position)}`);
              }}
              className="w-full text-left px-4 py-2 text-sm font-mono uppercase tracking-wide text-black/70 dark:text-white/70 hover:bg-black/[0.03] dark:hover:bg-white/5"
            >
              {directorLabel(position)}
            </button>
          ))}
          {flatDepts.map((d) => deptButton(d))}
        </div>
      )}
    </div>
  );
}

type ProjectWithTeams = ProjectRow & { teams: TeamRow[] };

// The active Department's own sidebar section: a Dashboard link, its mapped
// modules, and a Projects/Teams sub-tree fetched on demand (layout.tsx can't
// reactively refetch per-Department data on client-side navigation, so this
// hits a small GET route directly — same pattern as MyTeamCard's per-person
// fetch).
function DepartmentNav({
  department,
  pathname,
  collapsedView,
  onNavigate,
}: {
  department: DepartmentRow;
  pathname: string;
  collapsedView: boolean;
  onNavigate: () => void;
}) {
  const [projects, setProjects] = useState<ProjectWithTeams[] | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  useEffect(() => {
    let cancelled = false;
    setProjects(null);
    fetch(`/api/departments/${department.id}/projects`)
      .then((res) => (res.ok ? res.json() : { projects: [] }))
      .then((data) => {
        if (!cancelled) setProjects(data.projects ?? []);
      })
      .catch(() => {
        if (!cancelled) setProjects([]);
      });
    return () => {
      cancelled = true;
    };
  }, [department.id]);

  const modules = MODULE_KEYS.filter((key) => department.module_keys.includes(key));

  return (
    <nav className="px-3 space-y-1">
      {!collapsedView && (
        <div className="px-3 pt-3 pb-1 text-[10px] font-mono uppercase tracking-wide text-black/30 dark:text-white/30">
          Department
        </div>
      )}
      <NavLink
        href={`/departments/${department.id}`}
        label={`${department.name} Dashboard`}
        icon={Building2}
        active={isActive(pathname, `/departments/${department.id}`) && !pathname.includes("/projects/")}
        collapsedView={collapsedView}
        onClick={onNavigate}
      />
      {modules.map((key) => (
        <NavLink
          key={key}
          href={MODULE_HREF[key]}
          label={MODULE_LABELS[key]}
          icon={MODULE_ICONS[key]}
          active={isActive(pathname, MODULE_HREF[key])}
          collapsedView={collapsedView}
          onClick={onNavigate}
        />
      ))}

      {!collapsedView && projects && projects.length > 0 && (
        <div className="pt-1">
          {projects.map((p) => {
            const isOpen = expanded.has(p.id);
            const projectHref = `/departments/${department.id}/projects/${p.id}`;
            return (
              <div key={p.id}>
                <button
                  type="button"
                  onClick={() =>
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(p.id)) next.delete(p.id);
                      else next.add(p.id);
                      return next;
                    })
                  }
                  className="w-full flex items-center gap-1 px-3 py-1.5 text-xs text-black/50 dark:text-white/50 hover:text-black/80 dark:hover:text-white/80"
                >
                  <ChevronRight
                    size={12}
                    className={`shrink-0 transition-transform ${isOpen ? "rotate-90" : ""}`}
                  />
                  <span className="truncate">{p.name}</span>
                </button>
                <Link
                  href={projectHref}
                  onClick={onNavigate}
                  className={`block ml-6 mb-1 px-2 py-1 rounded text-xs truncate ${
                    isActive(pathname, projectHref)
                      ? "text-accent"
                      : "text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
                  }`}
                >
                  Project dashboard
                </Link>
                {isOpen && p.teams.length > 0 && (
                  <div className="ml-6 space-y-0.5 mb-1">
                    {p.teams.map((t) => {
                      const teamHref = `${projectHref}/teams/${t.id}`;
                      return (
                        <Link
                          key={t.id}
                          href={teamHref}
                          onClick={onNavigate}
                          className={`flex items-center gap-1.5 px-2 py-1 rounded text-xs truncate ${
                            isActive(pathname, teamHref)
                              ? "text-accent"
                              : "text-black/50 dark:text-white/50 hover:text-black/80 dark:hover:text-white/80"
                          }`}
                        >
                          <UsersIcon size={11} className="shrink-0" />
                          {t.name}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </nav>
  );
}

const DEPARTMENT_PATH_RE = /^\/departments\/(\d+)/;

export default function AppShell({
  session,
  pictureUrl = null,
  presentCount = 0,
  appVersion,
  moduleKeys = [],
  departments = [],
  canSeeKpis = false,
  children,
}: {
  session: { uid: number; username: string; role: UserRole };
  pictureUrl?: string | null;
  presentCount?: number;
  appVersion?: string;
  // Whether the "KPIs" nav item shows: Admin-level, or a plain user with at
  // least one direct report (src/lib/kpi.ts's hasManagerialRole) — computed
  // in layout.tsx since it needs a DB check the static nav list can't do.
  canSeeKpis?: boolean;
  // Organization structure Phase 4: the modules this person's own
  // Department maps to (empty for Admin-level — they bypass this
  // entirely below via `isAdmin`, and for a plain user with no
  // Department or an unmapped one).
  moduleKeys?: string[];
  // v4 Department-scoped navigation: Admin-level gets every Department
  // (switcher candidates); a plain user gets a 0-or-1-length array
  // containing just their own Department.
  departments?: DepartmentRow[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [activeDeptId, setActiveDeptId] = useState<number | null>(null);

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
    try {
      setCollapsed(localStorage.getItem("sidebarCollapsed") === "1");
    } catch {}
  }, []);

  const isAdmin = session.role !== "user";
  const isSuperAdmin = session.role === "super_admin";
  // A plain user can still face a real choice — a Director directs several
  // Departments without holding any admin-level role — so "has a switcher"
  // is about department count, not admin status. Only someone with exactly
  // one Department has no choice to make at all.
  const hasChoice = isAdmin || departments.length > 1;
  const fixedDept = !hasChoice && departments.length === 1 ? departments[0] : null;

  // Resolve which Department's sidebar section is active. Order: the URL
  // itself names one this viewer can see; else a plain user's own single
  // Department is always active (so their module links stay highlighted
  // from any page, not just /departments/*); else (anyone with a real
  // choice) whatever was last picked, persisted per-browser; else none.
  useEffect(() => {
    const urlMatch = pathname.match(DEPARTMENT_PATH_RE);
    if (urlMatch) {
      const id = Number(urlMatch[1]);
      if (isAdmin || fixedDept?.id === id || departments.some((d) => d.id === id)) {
        setActiveDeptId(id);
        return;
      }
    }
    if (fixedDept) {
      setActiveDeptId(fixedDept.id);
      return;
    }
    if (hasChoice) {
      try {
        const stored = Number(localStorage.getItem("activeDepartmentId"));
        if (stored && departments.some((d) => d.id === stored)) {
          setActiveDeptId(stored);
          return;
        }
      } catch {}
    }
    setActiveDeptId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, isAdmin, hasChoice, fixedDept?.id, departments]);

  function handleSwitchDepartment(id: number) {
    setActiveDeptId(id);
    try {
      localStorage.setItem("activeDepartmentId", String(id));
    } catch {}
    router.push(`/departments/${id}`);
  }

  const activeDept = departments.find((d) => d.id === activeDeptId) ?? null;

  function toggleTheme() {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("theme", next ? "dark" : "light");
    } catch {}
  }

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem("sidebarCollapsed", next ? "1" : "0");
    } catch {}
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const visibleItems = GLOBAL_NAV_ITEMS.filter(
    (item) =>
      (!item.adminOnly || isAdmin) &&
      (!item.superAdminOnly || isSuperAdmin) &&
      (item.href !== "/kpis" || canSeeKpis)
  );
  const activeItem = visibleItems.find((item) => isActive(pathname, item.href));

  function renderSidebar(collapsedView: boolean) {
    return (
      <div className="flex flex-col h-full">
        <div className={`py-5 flex items-center ${collapsedView ? "justify-center px-3" : "justify-between px-5"}`}>
          {collapsedView ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-square-navy.png" alt="SG-ERP" className="h-7 w-7 dark:hidden" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-square-white.png" alt="SG-ERP" className="h-7 w-7 hidden dark:block" />
            </>
          ) : (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-wide-navy.png" alt="SG-ERP" className="h-7 w-auto dark:hidden" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-wide-white.png" alt="SG-ERP" className="h-7 w-auto hidden dark:block" />
            </>
          )}
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="sm:hidden text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
            aria-label="Close menu"
          >
            <X size={20} />
          </button>
        </div>

        {!collapsedView && (
          <div className="sm:hidden px-5 pb-3">
            <DepartmentSwitcher
              departments={departments}
              activeDeptId={activeDeptId}
              isAdmin={isAdmin}
              onSwitch={(id) => {
                handleSwitchDepartment(id);
                setMobileOpen(false);
              }}
            />
          </div>
        )}

        <div className="flex-1 overflow-y-auto">
          <nav className="px-3 space-y-1">
            {visibleItems.map((item) => (
              <NavLink
                key={item.href}
                href={item.href}
                label={item.label}
                icon={item.icon}
                active={isActive(pathname, item.href)}
                collapsedView={collapsedView}
                onClick={() => setMobileOpen(false)}
              />
            ))}
          </nav>

          {activeDept && (
            <DepartmentNav
              department={activeDept}
              pathname={pathname}
              collapsedView={collapsedView}
              onNavigate={() => setMobileOpen(false)}
            />
          )}
        </div>

        <div className="px-3 py-4 border-t border-black/5 dark:border-white/10 space-y-3">
          {collapsedView ? (
            <>
              <div className="flex justify-center" title={session.username}>
                <SidebarAvatar url={pictureUrl} size={32} />
              </div>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle dark mode"
                title="Toggle dark mode"
                className="w-full flex items-center justify-center rounded-lg border border-black/10 dark:border-white/10 p-2 hover:bg-black/[0.03] dark:hover:bg-white/5"
              >
                {isDark ? <Sun size={16} /> : <Moon size={16} />}
              </button>
            </>
          ) : (
            <div className="flex items-center justify-between px-3">
              <div className="min-w-0 flex items-center gap-2">
                <SidebarAvatar url={pictureUrl} size={36} />
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{session.username}</div>
                  {appVersion && (
                    <div className="text-[10px] font-mono text-black/40 dark:text-white/40">v{appVersion}</div>
                  )}
                  <span
                    className={`inline-block mt-0.5 text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 ${ROLE_BADGE_CLASS[session.role]}`}
                  >
                    {ROLE_LABELS[session.role]}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle dark mode"
                title="Toggle dark mode"
                className="shrink-0 rounded-lg border border-black/10 dark:border-white/10 p-2 hover:bg-black/[0.03] dark:hover:bg-white/5"
              >
                {isDark ? <Sun size={16} /> : <Moon size={16} />}
              </button>
            </div>
          )}
          <span className="btn-glow block w-full">
            <button
              type="button"
              onClick={handleLogout}
              title={collapsedView ? "Log out" : undefined}
              className={`w-full flex items-center btn-skew border border-black/10 dark:border-white/10 px-3 py-2 text-sm hover:bg-black/[0.03] dark:hover:bg-white/5 ${
                collapsedView ? "justify-center" : "gap-2"
              }`}
            >
              <LogOut size={16} />
              {!collapsedView && "Log out"}
            </button>
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen sm:flex">
      <RadarBackground blips={presentCount} />

      <div className="sm:hidden flex items-center justify-between px-4 py-3 border-b border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 sticky top-0 z-30">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Open menu"
          className="text-black/60 dark:text-white/60"
        >
          <Menu size={22} />
        </button>
        <span className="font-heading font-semibold text-sm uppercase tracking-wide">{activeItem?.label ?? "SG-ERP"}</span>
        <span className="w-[22px]" />
      </div>

      {mobileOpen && (
        <div className="sm:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <div className="relative w-64 max-w-[80vw] bg-white dark:bg-neutral-900 h-full shadow-lg">
            {renderSidebar(false)}
          </div>
        </div>
      )}

      <div
        className={`hidden sm:block relative shrink-0 transition-[width] duration-200 ${collapsed ? "w-16" : "w-60"}`}
      >
        <aside className="border-r border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 sticky top-0 h-screen overflow-y-auto">
          {renderSidebar(collapsed)}
        </aside>
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="absolute top-6 -right-3 z-10 flex h-6 w-6 items-center justify-center rounded-full border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 text-black/50 dark:text-white/50 hover:text-accent hover:border-accent/40 card-glow"
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>
      </div>

      <div className="flex-1 min-w-0 flex flex-col">
        {departments.length > 0 && (
          <div className="hidden sm:flex items-center justify-end px-8 py-3 sticky top-0 z-20">
            <DepartmentSwitcher
              departments={departments}
              activeDeptId={activeDeptId}
              isAdmin={isAdmin}
              onSwitch={handleSwitchDepartment}
            />
          </div>
        )}
        <main className="flex-1 min-w-0 px-4 sm:px-8 py-6">
          <div className="max-w-6xl mx-auto">{children}</div>
        </main>
      </div>
    </div>
  );
}
