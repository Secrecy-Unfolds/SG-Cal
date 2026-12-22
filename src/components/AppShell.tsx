"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Banknote,
  BookOpen,
  Calendar as CalendarIcon,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  ChartPie,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Contact,
  FileText,
  FileUp,
  FolderKanban,
  HandCoins,
  TrendingUp,
  GitBranch,
  History,
  Landmark,
  LayoutDashboard,
  Stamp,
  Wallet,
  Library,
  LogOut,
  Menu,
  Moon,
  Network,
  Package,
  Radar as RadarIcon,
  Receipt,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  Store,
  Sun,
  User,
  UserCheck,
  Users as UsersIcon,
  ShoppingCart,
  Target,
  X,
} from "lucide-react";
import type { UserRole } from "@/lib/users";
import type { ModuleKey } from "@/lib/orgModulesDisplay";
import { MODULE_EXTRA_PAGES, MODULE_TABS, visibleModuleTabs } from "@/lib/moduleTabs";
import { MODULE_GROUPS, erpModuleForPath, visibleErpModules, type ErpModule } from "@/lib/modules/registry";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import RadarBackground from "@/components/hud/RadarBackground";
import NavProgress from "@/components/hud/NavProgress";
import Toaster from "@/components/hud/Toaster";
import { NavTransitionContext } from "@/components/useAppRouter";
import { isStaleWrite } from "@/lib/staleWrite";
import { POPOVER } from "@/lib/motion";
import type { RadarContact } from "@/lib/radar";
import CheckInBar from "@/components/CheckInBar";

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

// The modules aren't in this list: since 0.5.40 the sidebar lists them by
// group from lib/modules/registry.ts (`ModuleNav` below). Everything here is
// cross-cutting/global, and all of it lives in the account menu.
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
  // 0.5.88 (F6): what's waiting for your approval; anyone can be an approver
  // (a manager below Admin level, the CEO), and the page lists only theirs.
  { href: "/approvals", label: "Approvals", icon: Stamp, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
  // 0.5.93 (payroll): HR prepares, the accountant verifies, the CEO or the
  // Super Admin releases; staff below Admin level with those roles reach it
  // from Approvals.
  { href: "/payroll", label: "Payroll", icon: Wallet, adminOnly: true, superAdminOnly: false, inAccountMenu: true },
  { href: "/organization", label: "Organization", icon: Network, adminOnly: true, superAdminOnly: false, inAccountMenu: true },
  { href: "/audit", label: "Audit Log", icon: History, adminOnly: true, superAdminOnly: false, inAccountMenu: true },
  // Who opened sensitive files or downloaded reports (lib/dataAccessLog.ts):
  // the Super Admin only, so a plain Admin doesn't see it.
  { href: "/data-access", label: "Data access", icon: ShieldCheck, adminOnly: true, superAdminOnly: true, inAccountMenu: true },
  { href: "/projects", label: "Projects", icon: FolderKanban, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
  { href: "/plans", label: "Plans & Strategy", icon: GitBranch, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
  // Shown only to Admin-level or someone with at least one direct report
  // (src/lib/kpi.ts's hasManagerialRole) — a per-user check the static
  // adminOnly/superAdminOnly flags below can't express, so it's filtered
  // separately in visibleItems using the canSeeKpis prop.
  { href: "/kpis", label: "KPIs", icon: Target, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
  // v6 Reports (docs/erp-v6-roadmap.md): open to everyone; the page lists
  // only the reports this person may run (each one's own access rule).
  { href: "/reports", label: "Reports", icon: FileText, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
  // v6 Imports: open to everyone; the page lists only the imports this
  // person may run (each one the same rule as its form).
  { href: "/imports", label: "Imports", icon: FileUp, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
  { href: "/settings", label: "Settings", icon: SettingsIcon, adminOnly: false, superAdminOnly: true, inAccountMenu: true },
  { href: "/profile", label: "Profile", icon: User, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
  // The full-screen radar (app/radar) — Super Admin or the CEO, a
  // person-level check the static flags can't express, so it's filtered
  // separately in gatedItems using the canSeeRadar prop.
  { href: "/radar", label: "Radar", icon: RadarIcon, adminOnly: false, superAdminOnly: false, inAccountMenu: true },
];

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

// One icon per live-module section listed under its module in the sidebar (keys
// match lib/moduleTabs.ts's tab keys / MODULE_EXTRA_PAGES keys).
const MODULE_SECTION_ICONS: Record<ModuleKey, Record<string, typeof Package>> = {
  hr: { users: UsersIcon, leave: CalendarClock, attendance: UserCheck, holidays: CalendarDays },
  accounting: { books: Library, ledger: BookOpen, payroll: Banknote, capital: Landmark, statements: FileText, invoices: Receipt },
  procurement: { products: Package, vendors: Store, orders: ClipboardList, requisitions: ClipboardCheck },
  sales: { dashboard: ChartColumn, orders: ShoppingCart, customers: Contact },
  inventory: {},
  relations: {
    dashboard: ChartColumn,
    captable: ChartPie,
    investors: HandCoins,
    rounds: TrendingUp,
    government: Landmark,
    requests: FileText,
    followups: CalendarClock,
  },
};

// A live module's own sections (its separate pages, then its tabs), listed
// under the module's row while one of its pages is open. Full-size, like
// every other nav item (the user's earlier ask: the sections themselves, not
// small links), just indented under their module. A tab is highlighted while
// it's the one open (a module page with no `?tab=` is showing its first
// visible tab) or on one of its detail pages (`activeOn`).
function ModuleSectionLinks({
  erpModule,
  pathname,
  isAdmin,
  collapsedView,
  onNavigate,
}: {
  erpModule: ErpModule;
  pathname: string;
  isAdmin: boolean;
  collapsedView: boolean;
  onNavigate: () => void;
}) {
  const searchParams = useSearchParams();
  if (!erpModule.liveKey) return null;
  const tabs = visibleModuleTabs(MODULE_TABS[erpModule.liveKey], isAdmin);
  const pages = (MODULE_EXTRA_PAGES[erpModule.liveKey] ?? []).filter((p) => isAdmin || !p.adminOnly);
  const icons = MODULE_SECTION_ICONS[erpModule.liveKey];
  if (tabs.length === 0 && pages.length === 0) return null;

  const requested = searchParams.get("tab");
  const openTab =
    pathname === erpModule.href ? (tabs.find((t) => t.key === requested) ?? tabs[0])?.key ?? null : null;

  return (
    <div className={collapsedView ? "space-y-1" : "ml-4 pl-1 border-l border-black/5 dark:border-white/10 space-y-1"}>
      {pages.map((p) => (
        <NavLink
          key={p.key}
          href={p.href}
          label={p.label}
          icon={icons[p.key] ?? erpModule.icon}
          active={isActive(pathname, p.href)}
          collapsedView={collapsedView}
          onClick={onNavigate}
        />
      ))}
      {tabs.map((t) => (
        <NavLink
          key={t.key}
          href={`${erpModule.href}?tab=${t.key}`}
          label={t.label}
          icon={icons[t.key] ?? erpModule.icon}
          active={openTab === t.key || (!!t.activeOn && pathname.startsWith(t.activeOn))}
          collapsedView={collapsedView}
          onClick={onNavigate}
        />
      ))}
    </div>
  );
}

// One module's row. Long names wrap rather than being cut off. A planned
// module carries a small amber dot ("Planned" on hover and for screen
// readers): it opens its placeholder page
// (components/modules/ModulePlaceholderPage.tsx).
function ModuleRow({ erpModule, active, onClick }: { erpModule: ErpModule; active: boolean; onClick: () => void }) {
  const Icon = erpModule.icon;
  const planned = erpModule.status === "planned";
  return (
    <Link
      href={erpModule.href}
      onClick={onClick}
      title={planned ? `${erpModule.label} (planned)` : undefined}
      className={`flex items-center gap-3 rounded-lg border-l-2 px-3 py-2 text-sm font-mono font-medium uppercase tracking-wide leading-tight transition-colors ${
        active
          ? "border-accent bg-accent/10 text-accent dark:bg-accent/15"
          : "border-transparent text-black/70 dark:text-white/70 hover:bg-black/[0.03] dark:hover:bg-white/5"
      }`}
    >
      <Icon size={18} className="shrink-0" />
      <span className="min-w-0">{erpModule.label}</span>
      {planned && (
        <span className="ml-auto shrink-0 h-1.5 w-1.5 rounded-full bg-amber-500/70" aria-label="Planned" role="img" />
      )}
    </Link>
  );
}

// v6 "ERP modules" step 1 (0.5.40): the module-first sidebar. The modules
// this viewer may open (lib/modules/registry.ts), in their groups. Each
// group heading opens and closes; which ones are open is remembered per
// viewer (localStorage). The group holding the page you're on opens by
// itself. Someone with only a few modules sees every group open. A search box
// finds a module by name, purpose or group. Replaces the Department picker,
// which moved to Organization → Dashboards (the user: "remove and select
// from org").
const OPEN_GROUPS_KEY = "sidebarOpenGroups";
// At or under this many modules, every group starts open: collapsing a
// handful of rows only adds clicks.
const ALL_OPEN_UP_TO = 6;

function readOpenGroups(): Set<string> | null {
  try {
    const raw = localStorage.getItem(OPEN_GROUPS_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === "string")) : null;
  } catch {
    return null;
  }
}

function writeOpenGroups(groups: Set<string>) {
  try {
    localStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify([...groups]));
  } catch {}
}

function ModuleNav({
  modules,
  activeModule,
  pathname,
  isAdmin,
  onNavigate,
}: {
  modules: ErpModule[];
  activeModule: ErpModule | null;
  pathname: string;
  isAdmin: boolean;
  onNavigate: () => void;
}) {
  const [search, setSearch] = useState("");
  const [openGroups, setOpenGroups] = useState<Set<string> | null>(null);
  const activeGroup = activeModule?.group ?? null;
  const allOpenByDefault = modules.length <= ALL_OPEN_UP_TO;

  // Read after mount (localStorage isn't there during the server render).
  // The group of the page being viewed is added, so arriving on a module
  // from a link shows where you are; it can still be closed afterwards.
  useEffect(() => {
    const stored = readOpenGroups() ?? new Set<string>(allOpenByDefault ? MODULE_GROUPS.map((g) => g.key) : []);
    if (activeGroup && !stored.has(activeGroup)) {
      stored.add(activeGroup);
      writeOpenGroups(stored);
    }
    setOpenGroups(stored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGroup]);

  function toggleGroup(key: string) {
    setOpenGroups((prev) => {
      const next = new Set(prev ?? []);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      writeOpenGroups(next);
      return next;
    });
  }

  const query = search.trim().toLowerCase();
  const isSearching = query.length > 0;
  const groupLabel = (key: string) => MODULE_GROUPS.find((g) => g.key === key)?.label ?? "";
  const matches = (m: ErpModule) =>
    !isSearching ||
    m.label.toLowerCase().includes(query) ||
    m.purpose.toLowerCase().includes(query) ||
    groupLabel(m.group).toLowerCase().includes(query);
  const isOpen = (key: string) =>
    isSearching || (openGroups ? openGroups.has(key) : allOpenByDefault || key === activeGroup);

  const groups = MODULE_GROUPS.map((g) => ({ group: g, items: modules.filter((m) => m.group === g.key && matches(m)) })).filter(
    (g) => g.items.length > 0
  );

  return (
    <nav className="px-3 pb-4">
      {modules.length > ALL_OPEN_UP_TO && (
        <div className="relative px-0 pb-2">
          <Search size={13} className="absolute left-2.5 top-[9px] text-black/30 dark:text-white/30 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a module…"
            aria-label="Find a module"
            className="w-full pl-8 pr-2 py-1.5 text-sm bg-black/[0.03] dark:bg-white/5 rounded-lg border border-black/10 dark:border-white/10 outline-none focus:border-accent/50"
          />
        </div>
      )}
      {groups.length === 0 && (
        <div className="px-3 py-2 text-sm text-black/40 dark:text-white/40">
          {search.trim() ? <>No modules match &ldquo;{search}&rdquo;.</> : "No modules yet."}
        </div>
      )}
      {groups.map(({ group, items }) => {
        const open = isOpen(group.key);
        return (
          <div key={group.key}>
            <button
              type="button"
              onClick={() => toggleGroup(group.key)}
              aria-expanded={open}
              className="w-full flex items-center justify-between px-3 pt-3 pb-1 text-[10px] font-mono font-semibold uppercase tracking-wide text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
            >
              <span>{group.label}</span>
              <ChevronRight size={12} className={`transition-transform ${open ? "rotate-90" : ""}`} />
            </button>
            {open && (
              <div className="space-y-1">
                {items.map((m) => (
                  <div key={m.key} className="space-y-1">
                    <ModuleRow erpModule={m} active={activeModule?.key === m.key} onClick={onNavigate} />
                    {activeModule?.key === m.key && (
                      <ModuleSectionLinks
                        erpModule={m}
                        pathname={pathname}
                        isAdmin={isAdmin}
                        collapsedView={false}
                        onNavigate={onNavigate}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

// The collapsed (64px) sidebar: one icon per group. Clicking one opens a
// floating panel with that group's modules, portaled to <body> so the
// sidebar's own scrolling doesn't clip it (the 0.3.30 fix, same pattern).
// The open module's own sections follow as icons below.
function CollapsedModuleRail({
  modules,
  activeModule,
  pathname,
  isAdmin,
}: {
  modules: ErpModule[];
  activeModule: ErpModule | null;
  pathname: string;
  isAdmin: boolean;
}) {
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [panelPos, setPanelPos] = useState<{ top: number; left: number } | null>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpenGroup(null);
  }, [pathname]);

  useEffect(() => {
    if (!openGroup) return;
    function handleOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (!railRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpenGroup(null);
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") setOpenGroup(null);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [openGroup]);

  const groups = MODULE_GROUPS.filter((g) => modules.some((m) => m.group === g.key));
  const panelItems = openGroup ? modules.filter((m) => m.group === openGroup) : [];
  const panelLabel = MODULE_GROUPS.find((g) => g.key === openGroup)?.label ?? "";

  return (
    <div ref={railRef} className="px-3 pb-4 space-y-1">
      {groups.map((g) => {
        const Icon = g.icon;
        const holdsActive = activeModule?.group === g.key;
        return (
          <button
            key={g.key}
            type="button"
            title={g.label}
            aria-label={g.label}
            aria-expanded={openGroup === g.key}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setPanelPos({ top: rect.top, left: rect.right + 8 });
              setOpenGroup((prev) => (prev === g.key ? null : g.key));
            }}
            className={`w-full flex justify-center rounded-lg border-l-2 px-2 py-2 transition-colors ${
              holdsActive || openGroup === g.key
                ? "border-accent bg-accent/10 text-accent dark:bg-accent/15"
                : "border-transparent text-black/70 dark:text-white/70 hover:bg-black/[0.03] dark:hover:bg-white/5"
            }`}
          >
            <Icon size={18} />
          </button>
        );
      })}

      {activeModule && activeModule.status === "live" && (
        <div className="pt-2 mt-2 border-t border-black/5 dark:border-white/10">
          <ModuleSectionLinks
            erpModule={activeModule}
            pathname={pathname}
            isAdmin={isAdmin}
            collapsedView
            onNavigate={() => setOpenGroup(null)}
          />
        </div>
      )}

      {/* AnimatePresence goes inside the portal: it can't track a portal as
          its child. `collapsed` is only read from localStorage after mount,
          so this never renders during hydration. */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {openGroup && panelPos && (
              <m.div
                ref={panelRef}
                {...POPOVER}
                style={{ position: "fixed", top: panelPos.top, left: panelPos.left, transformOrigin: "top left" }}
                className="w-64 max-h-96 overflow-y-auto rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 shadow-lg z-50 p-2 space-y-1"
              >
                <div className="px-3 pt-1 pb-1 text-[10px] font-mono font-semibold uppercase tracking-wide text-black/40 dark:text-white/40">
                  {panelLabel}
                </div>
                {panelItems.map((mod) => (
                  <ModuleRow key={mod.key} erpModule={mod} active={activeModule?.key === mod.key} onClick={() => setOpenGroup(null)} />
                ))}
              </m.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}

export default function AppShell({
  session,
  pictureUrl = null,
  radarContacts = [],
  moduleKeys = [],
  canSeeKpis = false,
  canSeeRadar = false,
  canSeeProjects = false,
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
  // Whether the "Projects" account-menu item shows: Admin-level, or someone
  // with more than one Department in reach (a Director over several) —
  // layout.tsx, the same rule the account menu has used since v4.
  canSeeProjects?: boolean;
  // Organization structure Phase 4: the modules this person's own
  // Department maps to (empty for Admin-level — they bypass this
  // entirely via `isAdmin`, and for a plain user with no Department or an
  // unmapped one). Decides which live modules the sidebar lists.
  moduleKeys?: string[];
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

  // The modules this viewer may open (lib/modules/registry.ts) and the one
  // whose page is open, if any.
  const modules = visibleErpModules({ isAdmin, moduleKeys });
  const pageModule = erpModuleForPath(pathname);
  const activeModule = pageModule && modules.some((mod) => mod.key === pageModule.key) ? pageModule : null;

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
      (item.href !== "/projects" || canSeeProjects)
  );
  const visibleItems = gatedItems.filter((item) => !item.inAccountMenu);
  const accountMenuItems = gatedItems.filter((item) => item.inAccountMenu);
  const activeItem = gatedItems.find((item) => isActive(pathname, item.href));
  const pageTitle = activeItem?.label ?? activeModule?.label ?? "SG-ERP";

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

        <div className="flex-1 overflow-y-auto">
          {visibleItems.length > 0 && (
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
          )}

          {collapsedView ? (
            <CollapsedModuleRail modules={modules} activeModule={activeModule} pathname={pathname} isAdmin={isAdmin} />
          ) : (
            <ModuleNav
              modules={modules}
              activeModule={activeModule}
              pathname={pathname}
              isAdmin={isAdmin}
              onNavigate={() => setMobileOpen(false)}
            />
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
          <span className="font-heading font-semibold text-sm uppercase tracking-wide truncate px-2">{pageTitle}</span>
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
          {/* Navigation redesign Phase 2: account-level controls only,
              top-right as asked for. */}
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
            {/* 0.5.111: Check in, until done (or hidden for the day); also
                reports that the ERP is open, for the automatic check-out. */}
            <div className="max-w-6xl mx-auto">
              <CheckInBar uid={session.uid} />
            </div>
            {/* hud-page: each page fades/rises in as it arrives (globals.css). */}
            <div className="hud-page max-w-6xl mx-auto">{children}</div>
          </main>
        </div>
      </div>
    </NavTransitionContext.Provider>
  );
}
