"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Banknote,
  BookOpen,
  Boxes,
  Building2,
  Calendar as CalendarIcon,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Contact,
  FileText,
  FolderKanban,
  GitBranch,
  History,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Network,
  Package,
  Radar as RadarIcon,
  Receipt,
  Search,
  Settings as SettingsIcon,
  Store,
  Sun,
  User,
  UserCheck,
  UserCog,
  Users as UsersIcon,
  ShoppingCart,
  Target,
  Wallet,
  X,
} from "lucide-react";
import type { UserRole } from "@/lib/users";
import type { DepartmentRow } from "@/lib/orgDisplay";
import { directorLabel } from "@/lib/orgDisplay";
import { MODULE_KEYS, MODULE_LABELS, type ModuleKey } from "@/lib/orgModulesDisplay";
import { MODULE_EXTRA_PAGES, MODULE_TABS, visibleModuleTabs } from "@/lib/moduleTabs";
import type { ProjectRow, TeamRow } from "@/lib/projectDisplay";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import RadarBackground from "@/components/hud/RadarBackground";
import NavProgress from "@/components/hud/NavProgress";
import Toaster from "@/components/hud/Toaster";
import { NavTransitionContext, useAppRouter } from "@/components/useAppRouter";
import { isStaleWrite } from "@/lib/staleWrite";
import { DURATION, EASE_OUT, POPOVER } from "@/lib/motion";
import type { RadarContact } from "@/lib/radar";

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
//
// Navigation redesign Phase 1 (docs/erp-v4-roadmap.md), revised 2026-10-12
// at the user's explicit request: `inAccountMenu` marks the items that
// render in the top-right AccountMenu dropdown instead of the sidebar.
// Originally only the personal own-account pages (Dashboard/Calendar/
// Plans & Strategy/Settings/Profile); Organization/Audit Log/KPIs moved in
// next, still gated the same as before (adminOnly, or canSeeKpis for KPIs).
// Projects moved in last — Admin-level as before, now ALSO a non-admin
// person with more than one Department (a Director over several), a wider
// audience the static adminOnly flag can't express, so it's filtered
// separately in gatedItems using `hasChoice` (same value the Department
// switcher already uses for "this person has a real choice to make").
const GLOBAL_NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
  { href: "/calendar", label: "Calendar", icon: CalendarIcon, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
  { href: "/organization", label: "Organization", icon: Network, adminOnly: true, superAdminOnly: false, inAccountMenu: true },
  { href: "/audit", label: "Audit Log", icon: History, adminOnly: true, superAdminOnly: false, inAccountMenu: true },
  { href: "/projects", label: "Projects", icon: FolderKanban, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
  { href: "/plans", label: "Plans & Strategy", icon: GitBranch, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
  // Shown only to Admin-level or someone with at least one direct report
  // (src/lib/kpi.ts's hasManagerialRole) — a per-user check the static
  // adminOnly/superAdminOnly flags below can't express, so it's filtered
  // separately in visibleItems using the canSeeKpis prop.
  { href: "/kpis", label: "KPIs", icon: Target, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
  { href: "/settings", label: "Settings", icon: SettingsIcon, adminOnly: false, superAdminOnly: true, inAccountMenu: true },
  { href: "/profile", label: "Profile", icon: User, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
  // The full-screen radar (app/radar) — Super Admin or the CEO, a
  // person-level check the static flags can't express, so it's filtered
  // separately in gatedItems using the canSeeRadar prop.
  { href: "/radar", label: "Radar", icon: RadarIcon, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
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

// Navigation redesign Phase 2 (docs/erp-v4-roadmap.md): lives at the top of
// the sidebar now (both the fixed desktop one and the mobile slide-out
// panel — one component, reused as-is, `renderSidebar()` calls this for
// both). Three modes:
//  - "fixed": exactly one reachable Department and no real choice (and not
//    Admin-level) — a plain label, nothing to click.
//  - "list": a real choice (`hasChoice`) but nothing resolved yet — every
//    reachable Department shown inline as buttons, not hidden behind a
//    closed dropdown someone has to open first (the user's own words: "the
//    sidebar initially shows the list... in the list of buttons"). Skipped
//    when the sidebar is collapsed to its icon rail — there's no room for a
//    list of names in 64px, so collapsed always falls through to "dropdown"
//    instead, even with nothing chosen yet.
//  - "dropdown": a Department is already active, or the sidebar is
//    collapsed — the original compact closed-by-default control (a native
//    <select>'s popup ignores the page's own dark mode via CSS
//    `color-scheme` on Windows/Chrome, so this is hand-built instead).
//
// Sidebar/department-list redesign (2026-10-12, scoped via
// `AskUserQuestion`): every Department now has a `director_position`
// (confirmed against real data — 43/43, not just the CTO's/Head of
// Engineering's), so for Admin-level the list/dropdown panel groups every
// Department under its Director instead of one long flat 43-row list.
// Admin-only (`showTree` below) — a non-admin with a real choice (a
// Director of more than one Department) keeps the old plain flat list,
// too few rows to need grouping or search. A Director group expands
// inline on HOVER to reveal its Departments as sub-rows — not a click —
// and collapses again once the mouse leaves it (or moves onto another
// group, so only one is ever open from hovering); clicking the Director
// heading itself still navigates straight to `/directors/[position]`,
// unaffected by hover, exactly like before. At rest (nothing hovered,
// not searching), only the group containing the active Department stays
// expanded, so the full 43-row list never has to be open at once just to
// show where you are. Typing in the search box (Admin only) overrides
// hover entirely: every group with a matching Department auto-expands,
// everything else is hidden.
function DepartmentSwitcher({
  departments,
  activeDeptId,
  activeDirectorPosition,
  isAdmin,
  openDirectorPositions,
  collapsedView,
  onSwitch,
}: {
  departments: DepartmentRow[];
  activeDeptId: number | null;
  // Org-hierarchy dashboard redesign — set when the current page is a
  // Director's own dashboard (/directors/[position]), independent of any
  // Department being active. Expands and highlights that Director's
  // heading with no Department row highlighted underneath it.
  activeDirectorPosition: string | null;
  isAdmin: boolean;
  // The Director positions whose dashboard this viewer may open
  // (lib/dashboardAccess.ts); any other heading only expands its group.
  openDirectorPositions: Set<string>;
  collapsedView: boolean;
  onSwitch: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [hoveredPosition, setHoveredPosition] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const router = useAppRouter();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Collapsed sidebar only: the floating panel is portaled to <body> (see
  // below) to escape the sidebar's own `overflow-y-auto`, which otherwise
  // clips it invisible — confirmed via the accessibility tree that the
  // panel really was open, just not visually reachable. A portaled panel
  // needs its own ref (it's no longer a DOM descendant of rootRef, so the
  // outside-click check below needs both) and its position computed in
  // screen coordinates.
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelPos, setPanelPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      const target = e.target as Node;
      const insideTrigger = rootRef.current?.contains(target);
      const insidePanel = panelRef.current?.contains(target);
      if (!insideTrigger && !insidePanel) setOpen(false);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open && collapsedView && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      setPanelPos({ top: rect.top, left: rect.right + 8 });
    }
  }, [open, collapsedView]);

  // Every fresh open starts clean — no leftover search text or
  // hover-expanded group from the last time this was opened.
  useEffect(() => {
    if (open) {
      setSearch("");
      setHoveredPosition(null);
    }
  }, [open]);

  // Same for the inline "list" mode: picking a Department swaps the list
  // out for the dropdown before the list's own onMouseLeave can fire, so
  // without this the group hovered on the way to that pick (and any search
  // text) was still there when a default page brought the list back.
  useEffect(() => {
    setSearch("");
    setHoveredPosition(null);
  }, [activeDeptId, activeDirectorPosition]);

  if (departments.length === 0) return null;

  const active = departments.find((d) => d.id === activeDeptId) ?? null;
  const hasChoice = isAdmin || departments.length > 1;
  const showTree = isAdmin;

  // Both styled to match NavLink (the plain sidebar nav buttons) exactly —
  // rounded-lg, border-l-2 accent indicator, px-3 — only used by the
  // always-visible "list" mode below; the "dropdown"'s own floating popover
  // panel (a one-off click-to-open overlay, same pattern as AccountMenu's)
  // keeps its border/shadow, since a floating panel needs a visible edge to
  // read as a popup the way an inline sidebar section doesn't.
  //
  // In `plain` mode, a Director heading is deliberately a touch smaller,
  // bolder and more muted than a Department row (text-xs/semibold/50%
  // opacity vs. text-sm/medium/70%) — the user's own ask: "a small
  // difference between the Department and the directors post on the
  // sidebar." Reads as a group label (Director) vs. an actual clickable
  // destination (Department), same distinction "Select a Department"'s own
  // small muted label above the list already makes.
  const positionButton = (position: string, expanded: boolean, plain: boolean, isDirectlyActive: boolean) => (
    <button
      key={`director-${position}`}
      type="button"
      onMouseEnter={() => setHoveredPosition(position)}
      onClick={() => {
        if (!openDirectorPositions.has(position)) {
          setHoveredPosition(position);
          return;
        }
        setOpen(false);
        router.push(`/directors/${encodeURIComponent(position)}`);
      }}
      className={
        plain
          ? `w-full flex items-center gap-1.5 text-left rounded-lg border-l-2 py-2 px-3 text-xs font-mono font-semibold uppercase tracking-wide transition-colors ${
              isDirectlyActive
                ? "border-accent bg-accent/10 text-accent dark:bg-accent/15"
                : "border-transparent text-black/50 dark:text-white/50 hover:bg-black/[0.03] dark:hover:bg-white/5"
            }`
          : `w-full flex items-center gap-1.5 text-left px-4 py-2 text-sm font-mono uppercase tracking-wide transition-colors ${
              isDirectlyActive
                ? "bg-accent/10 dark:bg-accent/15 text-accent dark:text-blue-300"
                : "text-black/70 dark:text-white/70 hover:bg-black/[0.03] dark:hover:bg-white/5"
            }`
      }
    >
      <ChevronRight
        size={12}
        className={`shrink-0 text-black/30 dark:text-white/30 transition-transform ${expanded ? "rotate-90" : ""}`}
      />
      <span className="truncate">{directorLabel(position)}</span>
    </button>
  );

  const deptButton = (d: DepartmentRow, indented: boolean, plain: boolean) => (
    <button
      key={`dept-${d.id}`}
      type="button"
      onClick={() => {
        setOpen(false);
        onSwitch(d.id);
      }}
      className={
        plain
          ? `w-full text-left rounded-lg border-l-2 py-2 text-sm font-mono font-medium uppercase tracking-wide transition-colors ${
              indented ? "pl-8 pr-3" : "px-3"
            } ${
              d.id === activeDeptId
                ? "border-accent bg-accent/10 text-accent dark:bg-accent/15"
                : "border-transparent text-black/70 dark:text-white/70 hover:bg-black/[0.03] dark:hover:bg-white/5"
            }`
          : `w-full text-left py-2 text-sm font-mono uppercase tracking-wide transition-colors ${
              indented ? "pl-9 pr-4" : "px-4"
            } ${
              d.id === activeDeptId
                ? "bg-accent/10 dark:bg-accent/15 text-accent dark:text-blue-300"
                : "text-black/70 dark:text-white/70 hover:bg-black/[0.03] dark:hover:bg-white/5"
            }`
      }
    >
      {d.name}
    </button>
  );

  // Shared body for both the inline "list" panel and the "dropdown" panel —
  // same content, just different styling/container around it (`plain` for
  // the always-visible inline "list" mode, matching NavLink; bordered
  // panel chrome for the floating "dropdown" popover).
  function panelBody(plain: boolean) {
    if (!showTree) {
      return <>{departments.map((d) => deptButton(d, false, plain))}</>;
    }

    const byPosition = new Map<string, DepartmentRow[]>();
    const noPosition: DepartmentRow[] = [];
    for (const d of departments) {
      if (d.director_position) {
        const list = byPosition.get(d.director_position) ?? [];
        list.push(d);
        byPosition.set(d.director_position, list);
      } else {
        noPosition.push(d);
      }
    }
    const positions = [...byPosition.keys()].sort();
    // Either an active Department's own Director position (unchanged), or
    // the Director position being viewed directly on its own dashboard —
    // never both at once (AppShell's effect clears activeDeptId whenever
    // activeDirectorPosition is set, and vice versa).
    const activePosition = active?.director_position ?? activeDirectorPosition ?? null;
    const query = search.trim().toLowerCase();
    const isSearching = query.length > 0;
    const matchesDept = (d: DepartmentRow) => d.name.toLowerCase().includes(query);
    // A query can also match the Director heading itself (visible text in
    // the same list, e.g. typing "finance" should find the "FINANCE"
    // heading even though its one department is actually named
    // "Accounting") — when it does, that whole group counts as a match and
    // shows every one of its departments, not just the ones whose own name
    // happens to match too.
    const labelMatches = (position: string) => directorLabel(position).toLowerCase().includes(query);
    const positionHasMatch = (position: string) =>
      labelMatches(position) || (byPosition.get(position) ?? []).some(matchesDept);

    const visiblePositions = isSearching ? positions.filter(positionHasMatch) : positions;
    const visibleNoPosition = isSearching ? noPosition.filter(matchesDept) : noPosition;
    const nothingFound = isSearching && visiblePositions.length === 0 && visibleNoPosition.length === 0;

    function isExpanded(position: string): boolean {
      if (isSearching) return positionHasMatch(position);
      if (hoveredPosition !== null) return hoveredPosition === position;
      return activePosition === position;
    }

    return (
      <>
        <div
          className={
            plain
              ? "px-3 pb-2"
              : "sticky top-0 z-10 bg-white dark:bg-neutral-900 px-3 pt-2 pb-2 border-b border-black/5 dark:border-white/10"
          }
        >
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-black/30 dark:text-white/30 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search departments…"
              className="w-full pl-8 pr-2 py-1.5 text-sm bg-black/[0.03] dark:bg-white/5 rounded-lg border border-black/10 dark:border-white/10 outline-none focus:border-accent/50"
            />
          </div>
        </div>
        <div onMouseLeave={() => setHoveredPosition(null)}>
          {visiblePositions.map((position) => {
            const expanded = isExpanded(position);
            return (
              <div key={position} onMouseEnter={() => setHoveredPosition(position)}>
                {positionButton(position, expanded, plain, activeDirectorPosition === position)}
                {/* Fade only, no height animation: these open on hover, and
                    rows that grow/shrink under the pointer would hand the
                    hover to the next group mid-way and set off a chain. */}
                {expanded && (
                  <div className="hud-fade">
                    {(byPosition.get(position) ?? [])
                      .filter((d) => !isSearching || labelMatches(position) || matchesDept(d))
                      .map((d) => deptButton(d, true, plain))}
                  </div>
                )}
              </div>
            );
          })}
          {visibleNoPosition.map((d) => deptButton(d, false, plain))}
          {nothingFound && (
            <div className="px-4 py-3 text-sm text-black/40 dark:text-white/40">No departments match &ldquo;{search}&rdquo;.</div>
          )}
        </div>
      </>
    );
  }

  // "fixed"
  if (!hasChoice) {
    const dept = departments[0];
    if (collapsedView) {
      return (
        <div className="px-3 pb-3 flex justify-center" title={dept.name}>
          <Building2 size={18} className="text-accent" />
        </div>
      );
    }
    return (
      <div className="px-3 pb-3">
        <span className="btn-glow flex w-full">
          <div className="relative flex w-full items-center gap-2 bg-accent text-ink btn-skew pl-4 pr-5 py-2 text-sm font-mono font-semibold uppercase tracking-wide">
            <Building2 size={16} className="text-ink/70 shrink-0" />
            <span className="truncate">{dept.name}</span>
          </div>
        </span>
      </div>
    );
  }

  // "list" — no bordered/boxed container: the department buttons sit
  // directly in the sidebar's own flow, styled identically to the plain
  // NavLink items below them (the user's explicit ask: "should not have a
  // container in sidebar, they should be like other buttons").
  if (!active && !collapsedView) {
    return (
      <div className="px-3 pb-3 space-y-1">
        <div className="px-3 pb-1 text-[10px] font-mono uppercase tracking-wide text-black/30 dark:text-white/30">
          Select a Department
        </div>
        {panelBody(true)}
      </div>
    );
  }

  // "dropdown"
  return (
    <div ref={rootRef} className={`relative ${collapsedView ? "px-3 pb-3 flex justify-center" : "px-3 pb-3"}`}>
      <span className="btn-glow flex w-full" style={collapsedView ? { width: "auto" } : undefined}>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          title={collapsedView ? (active ? active.name : "Select Department") : undefined}
          className={`relative flex items-center gap-2 bg-accent text-ink btn-skew text-sm font-mono font-semibold uppercase tracking-wide ${
            collapsedView ? "justify-center p-2" : "w-full pl-4 pr-5 py-2"
          }`}
        >
          <Building2 size={16} className="text-ink/70 shrink-0" />
          {!collapsedView && <span className="truncate">{active ? active.name : "Select Department…"}</span>}
          {!collapsedView && (
            <ChevronDown size={14} className={`text-ink/70 transition-transform shrink-0 ${open ? "rotate-180" : ""}`} />
          )}
        </button>
      </span>

      <AnimatePresence>
        {open && !collapsedView && (
          <m.div
            ref={panelRef}
            {...POPOVER}
            style={{ transformOrigin: "top left" }}
            className="absolute left-0 top-full mt-2 w-64 max-h-80 overflow-y-auto rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 shadow-lg z-30 py-1"
          >
            {panelBody(false)}
          </m.div>
        )}
      </AnimatePresence>

      {/* AnimatePresence goes inside the portal: it can't track a portal as
          its child. `collapsed` is only read from localStorage after mount,
          so this never renders during hydration. */}
      {collapsedView &&
        typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && panelPos && (
              <m.div
                ref={panelRef}
                {...POPOVER}
                style={{ position: "fixed", top: panelPos.top, left: panelPos.left, transformOrigin: "top left" }}
                className="w-64 max-h-80 overflow-y-auto rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 shadow-lg z-50 py-1"
              >
                {panelBody(false)}
              </m.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}

// Navigation redesign Phase 1: the top-right profile-picture button and its
// dropdown — the `inAccountMenu` nav items, an account-info header
// (avatar/username/role, what used to sit at the sidebar's bottom), and Log
// out. The version moved to its own hover-only corner (VersionCorner.tsx). Same hand-built-dropdown pattern as DepartmentSwitcher, for
// the same dark-mode reason (a native <select>/<details> popup ignores the
// page's own theme on Windows/Chrome).
function AccountMenu({
  session,
  pictureUrl,
  items,
  pathname,
  onLogout,
}: {
  session: { uid: number; username: string; role: UserRole };
  pictureUrl: string | null;
  items: { href: string; label: string; icon: typeof Package }[];
  pathname: string;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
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

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Account menu"
        title={session.username}
        className="rounded-full ring-1 ring-black/10 dark:ring-white/10 hover:ring-accent/40 transition-shadow"
      >
        <SidebarAvatar url={pictureUrl} size={32} />
      </button>

      <AnimatePresence>
        {open && (
          <m.div
            {...POPOVER}
            style={{ transformOrigin: "top right" }}
            className="absolute right-0 top-full mt-2 w-64 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 shadow-lg z-30 overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-black/5 dark:border-white/10 flex items-center gap-2.5">
              <SidebarAvatar url={pictureUrl} size={36} />
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{session.username}</div>
                <span
                  className={`inline-block mt-0.5 text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 ${ROLE_BADGE_CLASS[session.role]}`}
                >
                  {ROLE_LABELS[session.role]}
                </span>
              </div>
            </div>

            <div className="py-1">
              {items.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className={`flex items-center gap-2.5 px-4 py-2 text-sm font-mono uppercase tracking-wide transition-colors ${
                    isActive(pathname, item.href)
                      ? "text-accent dark:text-blue-300 bg-accent/10 dark:bg-accent/15"
                      : "text-black/70 dark:text-white/70 hover:bg-black/[0.03] dark:hover:bg-white/5"
                  }`}
                >
                  <item.icon size={16} />
                  {item.label}
                </Link>
              ))}
            </div>

            <div className="border-t border-black/5 dark:border-white/10 py-1">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onLogout();
                }}
                className="w-full flex items-center gap-2.5 px-4 py-2 text-sm font-mono uppercase tracking-wide text-red-600 dark:text-red-400 hover:bg-black/[0.03] dark:hover:bg-white/5"
              >
                <LogOut size={16} />
                Log out
              </button>
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export type SidebarDashboardAccess = {
  departmentIds: number[];
  directorPositions: string[];
  // Department id -> the Project/Team dashboard to land on when its own
  // dashboard is closed to the viewer.
  fallbackHref: Record<number, string>;
};

// From GET /api/departments/[id]/projects: only what this viewer may open —
// `canOpen` is the Project's own dashboard; `teams` are just the openable ones.
type ProjectWithTeams = ProjectRow & { canOpen: boolean; teams: TeamRow[] };

// One icon per module section shown in the Department sidebar (keys match
// lib/moduleTabs.ts's tab keys / MODULE_EXTRA_PAGES keys).
const MODULE_SECTION_ICONS: Record<ModuleKey, Record<string, typeof Package>> = {
  hr: { users: UsersIcon, leave: CalendarClock, attendance: UserCheck, holidays: CalendarDays },
  accounting: { ledger: BookOpen, payroll: Banknote, capital: Landmark, statements: FileText, invoices: Receipt },
  procurement: { products: Package, vendors: Store, orders: ClipboardList, requisitions: ClipboardCheck },
  sales: { dashboard: ChartColumn, orders: ShoppingCart, customers: Contact },
  inventory: {},
};

// A module's entries in the Department sidebar. The user's ask: the sidebar
// lists the module's own sections directly ("Dashboard, Employees, Leave
// Requests ..."), full-size like every other nav item — not a module
// heading with small links nested under it. So a module with tabs is
// replaced by its separate pages (MODULE_EXTRA_PAGES) then its tabs
// (MODULE_TABS, each linking to `<module href>?tab=<key>`); only a module
// with neither (Inventory) keeps a single link of its own. A tab is
// highlighted while it's the one open (a module page with no `?tab=` is
// showing its first visible tab) or on one of its detail pages (`activeOn`).
function ModuleNavLinks({
  moduleKey,
  pathname,
  isAdmin,
  collapsedView,
  onNavigate,
}: {
  moduleKey: ModuleKey;
  pathname: string;
  isAdmin: boolean;
  collapsedView: boolean;
  onNavigate: () => void;
}) {
  const searchParams = useSearchParams();
  const moduleHref = MODULE_HREF[moduleKey];
  const tabs = visibleModuleTabs(MODULE_TABS[moduleKey], isAdmin);
  const pages = MODULE_EXTRA_PAGES[moduleKey] ?? [];
  const icons = MODULE_SECTION_ICONS[moduleKey];

  if (tabs.length === 0 && pages.length === 0) {
    return (
      <NavLink
        href={moduleHref}
        label={MODULE_LABELS[moduleKey]}
        icon={MODULE_ICONS[moduleKey]}
        active={isActive(pathname, moduleHref)}
        collapsedView={collapsedView}
        onClick={onNavigate}
      />
    );
  }

  const requested = searchParams.get("tab");
  const openTab =
    pathname === moduleHref ? (tabs.find((t) => t.key === requested) ?? tabs[0])?.key ?? null : null;

  return (
    <>
      {pages.map((p) => (
        <NavLink
          key={p.key}
          href={p.href}
          label={p.label}
          icon={icons[p.key] ?? MODULE_ICONS[moduleKey]}
          active={isActive(pathname, p.href)}
          collapsedView={collapsedView}
          onClick={onNavigate}
        />
      ))}
      {tabs.map((t) => (
        <NavLink
          key={t.key}
          href={`${moduleHref}?tab=${t.key}`}
          label={t.label}
          icon={icons[t.key] ?? MODULE_ICONS[moduleKey]}
          active={openTab === t.key || (!!t.activeOn && pathname.startsWith(t.activeOn))}
          collapsedView={collapsedView}
          onClick={onNavigate}
        />
      ))}
    </>
  );
}

// The active Department's own sidebar section: a Dashboard link, its mapped
// modules' own sections (ModuleNavLinks), and
// a Projects/Teams sub-tree fetched on demand (layout.tsx can't
// reactively refetch per-Department data on client-side navigation, so this
// hits a small GET route directly — same pattern as MyTeamCard's per-person
// fetch).
function DepartmentNav({
  department,
  pathname,
  isAdmin,
  canOpenDashboard,
  modules,
  collapsedView,
  onNavigate,
}: {
  department: DepartmentRow;
  pathname: string;
  // Hides admin-only module tabs (HR's Employees) from a department-module
  // viewer, matching what the module page itself shows them.
  isAdmin: boolean;
  // Whether the Department's own Dashboard link shows (lib/dashboardAccess.ts).
  canOpenDashboard: boolean;
  // The Department's modules this viewer can open (departmentModulesFor).
  modules: ModuleKey[];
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

  return (
    <nav className="px-3 space-y-1">
      {!collapsedView && (
        <div className="px-3 pt-3 pb-1 text-[10px] font-mono uppercase tracking-wide text-black/30 dark:text-white/30">
          Department
        </div>
      )}
      {/* Just "Dashboard" — the Department's name is already on the
          switcher right above this section. */}
      {canOpenDashboard && (
        <NavLink
          href={`/departments/${department.id}`}
          label="Dashboard"
          icon={Building2}
          active={isActive(pathname, `/departments/${department.id}`) && !pathname.includes("/projects/")}
          collapsedView={collapsedView}
          onClick={onNavigate}
        />
      )}
      {modules.map((key) => (
        <ModuleNavLinks
          key={key}
          moduleKey={key}
          pathname={pathname}
          isAdmin={isAdmin}
          collapsedView={collapsedView}
          onNavigate={onNavigate}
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
                {p.canOpen && (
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
                )}
                {/* Opens/closes by height — a click toggle, so nothing moves
                    under a resting pointer. initial={false}: a Project
                    already open on load doesn't animate open. */}
                <AnimatePresence initial={false}>
                  {isOpen && p.teams.length > 0 && (
                    <m.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1, transition: { duration: DURATION.base, ease: EASE_OUT } }}
                      exit={{ height: 0, opacity: 0, transition: { duration: DURATION.fast } }}
                      className="overflow-hidden"
                    >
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
                    </m.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      )}
    </nav>
  );
}

const DEPARTMENT_PATH_RE = /^\/departments\/(\d+)/;
// Org-hierarchy dashboard redesign — a Director position isn't a
// Department, so it needs its own "what's active" URL match (see
// activeDirectorPosition below); previously visiting /directors/[position]
// matched neither this nor DEPARTMENT_PATH_RE, so the sidebar fell through
// to whatever Department was last picked, persisted in localStorage — a
// stale, unrelated Department staying highlighted instead of the Director
// actually being viewed.
const DIRECTOR_PATH_RE = /^\/directors\/([^/]+)/;

// The pages that moved into the top-right AccountMenu (Phase 1) — none of
// them are "inside" any Department, so the sidebar's Department picker
// resets to the full list there instead of keeping a stale remembered
// Department active (docs/erp-v4-roadmap.md, caught after Phase 2: a
// returning user with something already picked would otherwise never see
// the list again, anywhere).
const ACCOUNT_MENU_HREFS = GLOBAL_NAV_ITEMS.filter((item) => item.inAccountMenu).map((item) => item.href);

// Pages where the sidebar shows its default state for this person (the
// full Department list, or a plain user's own fixed Department) and the
// last-picked Department is forgotten, not just hidden. Besides the
// AccountMenu pages above, this includes `/ceo` and `/chief-officers/*`:
// `/` redirects the CEO and Chief Officers there (src/app/(app)/page.tsx),
// so for them the AccountMenu's "Dashboard" link lands on one of these.
// Without them here, those people's own dashboard reopened whichever
// Department they'd last picked in the sidebar.
const DEFAULT_SIDEBAR_HREFS = [...ACCOUNT_MENU_HREFS, "/ceo", "/chief-officers"];

// sessionStorage, not localStorage: the remembered Department is only the
// "which Department am I working in" context for this tab (so a module
// page reached from that Department's own nav, or a reload, keeps its
// section open) — not something to bring back in a new tab or next login.
const ACTIVE_DEPARTMENT_KEY = "activeDepartmentId";

// The module (if any) whose page is open, its detail pages included (a
// tab's `activeOn` prefix, e.g. one Purchase Order).
function moduleForPath(pathname: string): ModuleKey | null {
  return (
    MODULE_KEYS.find(
      (k) =>
        isActive(pathname, MODULE_HREF[k]) ||
        MODULE_TABS[k].some((t) => t.activeOn !== undefined && pathname.startsWith(t.activeOn))
    ) ?? null
  );
}

function rememberDepartment(id: number | null) {
  try {
    if (id === null) sessionStorage.removeItem(ACTIVE_DEPARTMENT_KEY);
    else sessionStorage.setItem(ACTIVE_DEPARTMENT_KEY, String(id));
  } catch {}
}

export default function AppShell({
  session,
  pictureUrl = null,
  radarContacts = [],
  moduleKeys = [],
  departments = [],
  dashboardAccess = { departmentIds: [], directorPositions: [], fallbackHref: {} },
  canSeeKpis = false,
  canSeeRadar = false,
  children,
}: {
  session: { uid: number; username: string; role: UserRole };
  pictureUrl?: string | null;
  // The background radar's dots (lib/radar.ts) — empty unless the viewer
  // is Admin-level or the CEO.
  radarContacts?: RadarContact[];
  // Whether the "KPIs" nav item shows: Admin-level, or a plain user with at
  // least one direct report (src/lib/kpi.ts's hasManagerialRole) — computed
  // in layout.tsx since it needs a DB check the static nav list can't do.
  canSeeKpis?: boolean;
  // Whether the "Radar" account-menu item shows: Super Admin or the CEO.
  canSeeRadar?: boolean;
  // Organization structure Phase 4: the modules this person's own
  // Department maps to (empty for Admin-level — they bypass this
  // entirely below via `isAdmin`, and for a plain user with no
  // Department or an unmapped one).
  moduleKeys?: string[];
  // v4 Department-scoped navigation: Admin-level gets every Department
  // (switcher candidates); a plain user gets a 0-or-1-length array
  // containing just their own Department.
  departments?: DepartmentRow[];
  // Which of those Departments' / Director positions' dashboards this
  // viewer may open (layout.tsx, lib/dashboardAccess.ts).
  dashboardAccess?: SidebarDashboardAccess;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  // Every useAppRouter refresh()/push() below this shell runs in this
  // transition, so navPending is what lights NavProgress (useAppRouter.ts).
  const [navPending, startNavTransition] = useTransition();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [activeDeptId, setActiveDeptId] = useState<number | null>(null);
  // Org-hierarchy dashboard redesign — which Director position's sidebar
  // group is active, independent of activeDeptId (a Director position
  // isn't a Department, so it needs its own highlight state; see
  // DIRECTOR_PATH_RE above). Purely a UI highlight, not an access check —
  // the Director page itself already gates who can actually view it.
  const [activeDirectorPosition, setActiveDirectorPosition] = useState<string | null>(null);

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
    try {
      setCollapsed(localStorage.getItem("sidebarCollapsed") === "1");
    } catch {}
  }, []);

  // Every /api/* 401 means "no valid session" (middleware.ts's only use of
  // 401 inside the app — /api/auth/login's own 401 for bad credentials
  // lives outside AppShell, on the login page, so it's never caught here).
  // Without this, a session that expires mid-use (JWT expiry, or a server
  // restart invalidating the cookie) leaves every fetch-based action
  // showing a raw "Unauthorized" error instead of sending the user back to
  // sign in.
  // Likewise a change answered 409/404 (lib/staleWrite.ts): the record moved
  // on since this page loaded — decided, withdrawn or deleted in another tab
  // or by someone else. Reload the page's data so it shows what's really
  // there; the caller still shows the server's message.
  useEffect(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const response = await originalFetch(...args);
      if (response.status === 401) startNavTransition(() => router.push("/login"));
      else if (isStaleWrite(args[0], args[1], response.status, window.location.origin)) {
        startNavTransition(() => router.refresh());
      }
      return response;
    };
    return () => {
      window.fetch = originalFetch;
    };
  }, [router]);

  const isAdmin = session.role !== "user";
  const isSuperAdmin = session.role === "super_admin";
  // A plain user can still face a real choice — a Director directs several
  // Departments without holding any admin-level role — so "has a switcher"
  // is about department count, not admin status. Only someone with exactly
  // one Department has no choice to make at all.
  const hasChoice = isAdmin || departments.length > 1;
  const fixedDept = !hasChoice && departments.length === 1 ? departments[0] : null;

  // Resolve which Department's sidebar section is active. Order: the URL
  // itself names one this viewer can see (remembered as this tab's working
  // Department); else a plain user's own single Department is always active
  // (so their module links stay highlighted from any page, not just
  // /departments/*); else, on a default page (DEFAULT_SIDEBAR_HREFS above)
  // or a Director's dashboard, none — and the remembered one is forgotten,
  // so a link followed from there (e.g. the CEO overview → a module page)
  // doesn't bring a stale Department back; else, on a module page, a
  // Department that owns that module (the remembered one if it does, else
  // the single owner); else whatever this tab is still working in. "None"
  // is what puts the sidebar's Department picker into its full-list mode.
  useEffect(() => {
    const directorMatch = pathname.match(DIRECTOR_PATH_RE);
    if (directorMatch) {
      setActiveDirectorPosition(decodeURIComponent(directorMatch[1]));
      setActiveDeptId(null);
      rememberDepartment(null);
      return;
    }
    setActiveDirectorPosition(null);

    const urlMatch = pathname.match(DEPARTMENT_PATH_RE);
    if (urlMatch) {
      const id = Number(urlMatch[1]);
      if (isAdmin || fixedDept?.id === id || departments.some((d) => d.id === id)) {
        setActiveDeptId(id);
        rememberDepartment(id);
        return;
      }
    }
    if (fixedDept) {
      setActiveDeptId(fixedDept.id);
      return;
    }
    const onDefaultPage = DEFAULT_SIDEBAR_HREFS.some((href) => isActive(pathname, href));
    if (onDefaultPage) {
      rememberDepartment(null);
    } else if (hasChoice) {
      let stored: DepartmentRow | null = null;
      try {
        const storedId = Number(sessionStorage.getItem(ACTIVE_DEPARTMENT_KEY));
        stored = departments.find((d) => d.id === storedId) ?? null;
      } catch {}
      // A module page's sections live only in the sidebar (no in-page tab
      // strip), so on one, the open Department must be one that lists them:
      // keep the remembered one if it owns this module, else open the one
      // Department that does. With no single owner, the module block at the
      // end of renderSidebar() lists them instead.
      const pageModule = moduleForPath(pathname);
      if (pageModule && !stored?.module_keys.includes(pageModule)) {
        const owners = departments.filter((d) => d.module_keys.includes(pageModule));
        if (owners.length === 1) {
          setActiveDeptId(owners[0].id);
          rememberDepartment(owners[0].id);
          return;
        }
      }
      if (stored) {
        setActiveDeptId(stored.id);
        return;
      }
    }
    setActiveDeptId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, isAdmin, hasChoice, fixedDept?.id, departments]);

  const openDepartmentIds = new Set(dashboardAccess.departmentIds);
  const openDirectorPositions = new Set(dashboardAccess.directorPositions);
  // A Department's modules this viewer can open: all of them for
  // Admin-level, else the ones their own access includes (moduleKeys).
  const departmentModulesFor = (d: DepartmentRow): ModuleKey[] =>
    MODULE_KEYS.filter((key) => d.module_keys.includes(key) && (isAdmin || moduleKeys.includes(key)));

  // Picking a Department opens its dashboard — or, if that's closed to
  // them, its first module, else the first Project/Team dashboard in it
  // they may open (else the dashboard anyway, whose page says why not).
  function handleSwitchDepartment(id: number) {
    setActiveDeptId(id);
    rememberDepartment(id);
    const d = departments.find((x) => x.id === id);
    const firstModule = d ? departmentModulesFor(d)[0] : undefined;
    const href =
      openDepartmentIds.has(id)
        ? `/departments/${id}`
        : firstModule
        ? MODULE_HREF[firstModule]
        : dashboardAccess.fallbackHref[id] ?? `/departments/${id}`;
    startNavTransition(() => router.push(href));
  }

  const activeDept = departments.find((d) => d.id === activeDeptId) ?? null;
  const currentModule = moduleForPath(pathname);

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
    startNavTransition(() => {
      router.push("/login");
      router.refresh();
    });
  }

  // Phase 1: the sidebar's own list (visibleItems) and the AccountMenu
  // dropdown's list (accountMenuItems) are two slices of the same gated set,
  // so the mobile header's page title (activeItem) still finds a match
  // whichever group the current route belongs to.
  const gatedItems = GLOBAL_NAV_ITEMS.filter(
    (item) =>
      (!item.adminOnly || isAdmin) &&
      (!item.superAdminOnly || isSuperAdmin) &&
      (item.href !== "/kpis" || canSeeKpis) &&
      (item.href !== "/radar" || canSeeRadar) &&
      (item.href !== "/projects" || hasChoice)
  );
  const visibleItems = gatedItems.filter((item) => !item.inAccountMenu);
  const accountMenuItems = gatedItems.filter((item) => item.inAccountMenu);
  const activeItem = gatedItems.find((item) => isActive(pathname, item.href));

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

        <DepartmentSwitcher
          departments={departments}
          activeDeptId={activeDeptId}
          activeDirectorPosition={activeDirectorPosition}
          isAdmin={isAdmin}
          openDirectorPositions={openDirectorPositions}
          collapsedView={collapsedView}
          onSwitch={(id) => {
            handleSwitchDepartment(id);
            setMobileOpen(false);
          }}
        />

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
              isAdmin={isAdmin}
              canOpenDashboard={openDepartmentIds.has(activeDept.id)}
              modules={departmentModulesFor(activeDept)}
              collapsedView={collapsedView}
              onNavigate={() => setMobileOpen(false)}
            />
          )}

          {/* A module's pages have no in-page tab strip any more — the
              sidebar is the only way between its sections — so on a module
              page they're listed here whenever no open Department is
              already showing them (e.g. an admin on /hr with nothing
              picked, or with another Department open). */}
          {currentModule && !activeDept?.module_keys.includes(currentModule) && (
            <nav className="px-3 space-y-1">
              {!collapsedView && (
                <div className="px-3 pt-3 pb-1 text-[10px] font-mono uppercase tracking-wide text-black/30 dark:text-white/30">
                  {MODULE_LABELS[currentModule]}
                </div>
              )}
              <ModuleNavLinks
                moduleKey={currentModule}
                pathname={pathname}
                isAdmin={isAdmin}
                collapsedView={collapsedView}
                onNavigate={() => setMobileOpen(false)}
              />
            </nav>
          )}
        </div>
      </div>
    );
  }

  return (
    <NavTransitionContext.Provider value={startNavTransition}>
      <div className="min-h-screen sm:flex">
        <RadarBackground contacts={radarContacts} />
        <NavProgress busy={navPending} />
        <Toaster />

        <div className="sm:hidden flex items-center justify-between px-4 py-3 border-b border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 sticky top-0 z-30">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            className="text-black/60 dark:text-white/60"
          >
            <Menu size={22} />
          </button>
          <span className="font-heading font-semibold text-sm uppercase tracking-wide truncate px-2">{activeItem?.label ?? "SG-ERP"}</span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle dark mode"
              title="Toggle dark mode"
              className="rounded-lg p-1.5 text-black/50 dark:text-white/50 hover:bg-black/[0.03] dark:hover:bg-white/5"
            >
              {isDark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <AccountMenu
              session={session}
              pictureUrl={pictureUrl}
              items={accountMenuItems}
              pathname={pathname}
              onLogout={handleLogout}
            />
          </div>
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
          {/* Navigation redesign Phase 2: the Department switcher moved to the
              sidebar's top (renderSidebar, above) — this row is account-level
              controls only now, top-right as asked for. */}
          <div className="hidden sm:flex items-center justify-end gap-3 px-8 py-3 sticky top-0 z-20">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle dark mode"
              title="Toggle dark mode"
              className="rounded-lg border border-black/10 dark:border-white/10 p-2 hover:bg-black/[0.03] dark:hover:bg-white/5"
            >
              {isDark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <AccountMenu
              session={session}
              pictureUrl={pictureUrl}
              items={accountMenuItems}
              pathname={pathname}
              onLogout={handleLogout}
            />
          </div>
          <main className="flex-1 min-w-0 px-4 sm:px-8 py-6">
            {/* hud-page: each page fades/rises in as it arrives (globals.css). */}
            <div className="hud-page max-w-6xl mx-auto">{children}</div>
          </main>
        </div>
      </div>
    </NavTransitionContext.Provider>
  );
}
