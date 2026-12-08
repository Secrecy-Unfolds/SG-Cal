import { redirect } from "next/navigation";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Boxes, CalendarCheck, CalendarClock, GitBranch, Package, TriangleAlert, UserCheck, Wallet } from "lucide-react";
import { getSession } from "@/lib/auth";
import { isAdminLevel, listUsers } from "@/lib/users";
import { listEventsForRecipient } from "@/lib/events";
import { eventBadgeClass, eventTypeLabel, formatEventWhen } from "@/lib/eventDisplay";
import { getAttendanceForDate, getEmployeeDetails, listAllAttendance, listAllLeaveRequests, listLeaveRequestsForUser } from "@/lib/hr";
import { CHIEF_OFFICERS } from "@/lib/orgDisplay";
import { listPurchaseOrders } from "@/lib/purchaseOrders";
import { listInventoryItems } from "@/lib/inventory";
import { listTransactions } from "@/lib/accounting";
import { listPlans } from "@/lib/plans";
import { listOpenErrorReports } from "@/lib/errorReports";
import { toMuscatDateInput } from "@/lib/time";
import { formatMoney } from "@/lib/procurementDisplay";
import { getBaseCurrency } from "@/lib/settings";
import { getExchangeRateSnapshot } from "@/lib/exchangeRates";
import { sumBlendedByDate } from "@/lib/currencyDisplay";
import PageHeader from "@/components/hud/PageHeader";
import SectionLabel from "@/components/hud/SectionLabel";
import { HudFrame } from "@/components/hud/HudFrame";
import StatTile from "@/components/hud/StatTile";
import ErrorReportsPanel from "@/components/ErrorReportsPanel";
import DashboardDirectoryPanel from "@/components/organization/DashboardDirectoryPanel";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { listDepartments } from "@/lib/org";
import { listProjects, listTeams } from "@/lib/projects";
import { canViewDashboard, dashboardViewer } from "@/lib/dashboardAccess";
import { buildDashboardDirectory, isEmptyDirectory } from "@/lib/dashboardDirectory";
import ApprovalsBanner from "@/components/approvals/ApprovalsBanner";

type Tile = { icon: LucideIcon; value: string | number; label: string };

export default async function HomePage() {
  const session = await getSession();
  if (!session) redirect("/login");

  // The CEO's and a Chief Officer's "main dashboard when they log in" is
  // their own overview page, not this generic company-wide one — the
  // user's explicit ask. `/` (and so "Dashboard" in the account menu,
  // which always points here) now resolves straight to whichever one
  // applies; both `/ceo` and `/chief-officers/[slug]` still exist and
  // work unchanged for anyone reaching them directly (e.g. Organization
  // page links). Resolved from the real org data (job_title_key/position
  // via employee_details), not a hardcoded username — works for whoever
  // holds the title, not just AlYazin/MUTahir specifically.
  const myDetails = await getEmployeeDetails(session.uid);
  if (myDetails?.job_title_key === "ceo") redirect("/ceo");
  if (myDetails?.job_title_key === "chief_officer") {
    const chief = CHIEF_OFFICERS.find((c) => c.title === myDetails.position);
    if (chief) redirect(`/chief-officers/${chief.slug}`);
  }

  const { uid, role } = session;
  const admin = isAdminLevel(role);
  const isSuperAdmin = role === "super_admin";
  const todayKey = toMuscatDateInput(new Date());
  const sevenDaysOut = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const [agenda, myLeaveRequests, myAttendanceToday, adminData, openErrorReports, orgData] = await Promise.all([
    listEventsForRecipient(new Date(), sevenDaysOut, uid, role),
    listLeaveRequestsForUser(uid),
    getAttendanceForDate(uid, todayKey),
    admin
      ? Promise.all([
          listUsers(),
          listAllLeaveRequests(),
          listAllAttendance(),
          listPurchaseOrders(),
          listInventoryItems(),
          listTransactions(),
          listPlans(),
          getBaseCurrency(),
          getExchangeRateSnapshot(),
        ])
      : Promise.resolve(null),
    isSuperAdmin ? listOpenErrorReports(10) : Promise.resolve([]),
    // 0.5.83: below Admin level, Organization (and its Dashboards tab) is
    // closed, so "My dashboards" here is their way to their Director,
    // Department, Project and Team dashboards (docs/erp-v6-roadmap.md,
    // "Dashboards for leaders who aren't Admin-level", option b).
    admin ? Promise.resolve(null) : Promise.all([loadOrgSnapshot(), listDepartments(), listProjects(), listTeams()]),
  ]);

  // The same list Organization → Dashboards shows, by the same access rule
  // (lib/dashboardAccess.ts), plus the CEO and Chief Officer overviews for
  // anyone who may open one without holding it.
  let myDashboards: { directory: ReturnType<typeof buildDashboardDirectory>; overviews: { href: string; label: string }[] } | null = null;
  if (orgData) {
    const [snapshot, departments, projects, teams] = orgData;
    const viewer = dashboardViewer(session);
    const directory = buildDashboardDirectory(snapshot, viewer, {
      departments,
      projects: projects.map((p) => ({ id: p.id, name: p.name, department_id: p.department_id })),
      teams: teams.map((t) => ({ id: t.id, name: t.name, project_id: t.project_id })),
    });
    const overviews = [
      ...(canViewDashboard(snapshot, viewer, { kind: "ceo" }) ? [{ href: "/ceo", label: "CEO overview" }] : []),
      ...CHIEF_OFFICERS.filter((c) => canViewDashboard(snapshot, viewer, { kind: "chief_officer", position: c.title })).map((c) => ({
        href: `/chief-officers/${c.slug}`,
        label: c.title,
      })),
    ];
    if (!isEmptyDirectory(directory) || overviews.length > 0) myDashboards = { directory, overviews };
  }

  const myPendingLeave = myLeaveRequests.filter((r) => r.status === "pending").length;
  const attendanceLabel = !myAttendanceToday ? "Not in yet" : !myAttendanceToday.check_out_at ? "Checked in" : "Checked out";

  const tiles: Tile[] = [
    { icon: CalendarClock, value: myPendingLeave, label: "My leave pending" },
    { icon: UserCheck, value: attendanceLabel, label: "My attendance today" },
  ];

  if (admin && adminData) {
    const [allUsers, allLeave, allAttendance, purchaseOrders, inventoryItems, transactions, plans, baseCurrency, exchangeRateSnapshot] =
      adminData;

    const openPOs = purchaseOrders.filter((po) => po.status === "ordered" || po.status === "in_transit").length;
    const pendingLeaveOrgWide = allLeave.filter((r) => r.status === "pending").length;
    const checkedInToday = new Set(
      allAttendance.filter((a) => a.work_date === todayKey).map((a) => a.user_id)
    ).size;

    // Per-currency totals stay the source of truth (currency is free text,
    // same convention as Procurement Planning) — the blended tiles below are
    // an *additional* figure on top, converted via Settings' manually-
    // entered exchange rates. See docs/erp-v2-roadmap.md's "Currency
    // blending" section.
    const inventoryByCurrency = new Map<string, number>();
    for (const item of inventoryItems) {
      const value = parseFloat(item.current_value ?? item.purchase_cost ?? "0");
      if (!Number.isFinite(value)) continue;
      inventoryByCurrency.set(item.currency, (inventoryByCurrency.get(item.currency) ?? 0) + value);
    }

    const ledgerByCurrency = new Map<string, { income: number; expense: number }>();
    for (const t of transactions) {
      if (t.status !== "approved") continue; // pending/rejected expenses don't count yet
      const entry = ledgerByCurrency.get(t.currency) ?? { income: 0, expense: 0 };
      entry[t.type] += parseFloat(t.amount);
      ledgerByCurrency.set(t.currency, entry);
    }

    // Only worth a blended tile when there's actually more than one
    // currency in play — with just one, it'd just repeat the per-currency
    // tile's own number. Inventory is a live valuation ("what is this worth
    // right now"), so it blends at today's rate; the ledger is historical
    // transactions, so each one blends at the rate in effect for its own
    // date — same historical resolver as TransactionsListClient.
    const blendedInventory =
      inventoryByCurrency.size > 1
        ? sumBlendedByDate(
            Array.from(inventoryByCurrency, ([currency, amount]) => ({ currency, amount, date: todayKey })),
            baseCurrency,
            exchangeRateSnapshot
          )
        : null;
    const blendedLedger =
      ledgerByCurrency.size > 1
        ? sumBlendedByDate(
            transactions
              .filter((t) => t.status === "approved")
              .map((t) => ({
                currency: t.currency,
                amount: t.type === "income" ? parseFloat(t.amount) : -parseFloat(t.amount),
                date: t.date,
              })),
            baseCurrency,
            exchangeRateSnapshot
          )
        : null;

    tiles.push(
      { icon: Package, value: openPOs, label: "Open purchase orders" },
      { icon: CalendarCheck, value: pendingLeaveOrgWide, label: "Leave requests pending" },
      { icon: UserCheck, value: `${checkedInToday} / ${allUsers.length}`, label: "Checked in today" },
      ...Array.from(inventoryByCurrency.entries()).map(([currency, value]) => ({
        icon: Boxes,
        value: formatMoney(value, currency),
        label: `Inventory value (${currency})`,
      })),
      ...(blendedInventory
        ? [{ icon: Boxes, value: formatMoney(blendedInventory.total, baseCurrency), label: `Inventory value (blended)` }]
        : []),
      ...Array.from(ledgerByCurrency.entries()).map(([currency, { income, expense }]) => ({
        icon: Wallet,
        value: formatMoney(income - expense, currency),
        label: `Ledger net (${currency})`,
      })),
      ...(blendedLedger
        ? [{ icon: Wallet, value: formatMoney(blendedLedger.total, baseCurrency), label: `Ledger net (blended)` }]
        : []),
      { icon: GitBranch, value: plans.length, label: "Plans logged" }
    );
  }

  if (isSuperAdmin) {
    tiles.push({ icon: TriangleAlert, value: openErrorReports.length, label: "Open issue reports" });
  }

  return (
    <div>
      <PageHeader label="OVERVIEW" title="Dashboard" />

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-8">
        {tiles.map((tile, i) => (
          <StatTile key={i} icon={tile.icon} value={tile.value} label={tile.label} />
        ))}
      </div>

      {/* 0.5.88 (F6): what's waiting for this person's approval. */}
      <ApprovalsBanner session={session} />

      {myDashboards && (
        <div className="mb-8">
          <SectionLabel className="mb-2">My dashboards</SectionLabel>
          {myDashboards.overviews.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-4">
              {myDashboards.overviews.map((o) => (
                <Link
                  key={o.href}
                  href={o.href}
                  className="px-3 py-2 rounded-lg border border-black/10 dark:border-white/10 text-sm text-accent dark:text-blue-300 hover:bg-black/[0.03] dark:hover:bg-white/5"
                >
                  {o.label}
                </Link>
              ))}
            </div>
          )}
          {!isEmptyDirectory(myDashboards.directory) && <DashboardDirectoryPanel directory={myDashboards.directory} />}
        </div>
      )}

      <SectionLabel className="mb-2">Upcoming</SectionLabel>
      <HudFrame
        corners="tl-br"
        className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-4"
      >
        {agenda.length === 0 ? (
          <p className="text-sm text-black/40 dark:text-white/40">Nothing on your calendar in the next 7 days.</p>
        ) : (
          <div className="space-y-3">
            {agenda.slice(0, 6).map((ev) => {
              const display = {
                type: ev.type,
                is_tentative: ev.is_tentative,
                start_at: ev.start_at.toISOString(),
                end_at: ev.end_at ? ev.end_at.toISOString() : null,
                status: ev.status,
              };
              return (
                <div key={ev.id} className="text-sm">
                  <span
                    className={`inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 mb-1 ${eventBadgeClass(display)}`}
                  >
                    {eventTypeLabel(display)}
                  </span>
                  <div className="font-medium truncate">{ev.title}</div>
                  <div className="text-xs text-black/50 dark:text-white/50">{formatEventWhen(display)}</div>
                </div>
              );
            })}
          </div>
        )}
        <Link href="/calendar" className="inline-block mt-4 text-xs text-accent hover:underline">
          View full calendar →
        </Link>
      </HudFrame>

      {isSuperAdmin && (
        <>
          <SectionLabel className="mb-2 mt-8">Issue reports</SectionLabel>
          <HudFrame
            corners="tl-br"
            className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-4"
          >
            <ErrorReportsPanel reports={openErrorReports} />
          </HudFrame>
        </>
      )}
    </div>
  );
}
