import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { moduleLevel } from "@/lib/orgModules";
import { atLeast } from "@/lib/orgModulesDisplay";
import { countCrmAccountsByStatus, listCrmAccounts, listCrmOpportunities, listCrmOwnerOptions } from "@/lib/crm";
import { listOpenCrmFollowUps } from "@/lib/crmActivities";
import { listCrmEvents } from "@/lib/crmEvents";
import { listCrmCommissions, listCrmPartnerAccounts } from "@/lib/crmPartners";
import { todayMuscat } from "@/lib/time";
import { listCustomers } from "@/lib/customers";
import { listSalesOrdersPage } from "@/lib/sales";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { listDepartments } from "@/lib/org";
import { getEmployeeDetails } from "@/lib/hr";
import SalesClient from "@/components/sales/SalesClient";

// Sales module (Department-mapped, view-only for plain members like the other
// modules). Customers come from Accounting; sales orders live here.
export default async function SalesPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const isAdmin = isAdminLevel(session.role);
  const level = await moduleLevel(session, "sales");
  if (!atLeast(level, "view")) redirect("/");

  const [orders, customers, departments, myDetails, crmAccounts, crmCounts, owners, opportunities, followUps, events, partners, commissions] =
    await Promise.all([
      listSalesOrdersPage(1, DEFAULT_PAGE_SIZE),
      listCustomers("all"),
      listDepartments(),
      getEmployeeDetails(session.uid),
      listCrmAccounts({}, 1, DEFAULT_PAGE_SIZE),
      countCrmAccountsByStatus(),
      listCrmOwnerOptions(),
      listCrmOpportunities(),
      listOpenCrmFollowUps(),
      listCrmEvents(),
      // 0.5.124: the Partners tab.
      listCrmPartnerAccounts(),
      listCrmCommissions(),
    ]);

  return (
    <SalesClient
      orders={orders.rows}
      total={orders.total}
      customers={customers.map((c) => ({ id: c.id, name: c.name, contact: c.contact, email: c.email }))}
      departments={departments}
      myDepartmentId={myDetails?.department_id ?? null}
      isAdmin={isAdmin}
      crmAccounts={crmAccounts}
      crmCounts={crmCounts}
      owners={owners}
      canEditCrm={atLeast(level, "edit")}
      opportunities={opportunities}
      followUps={followUps}
      events={events}
      partners={partners}
      commissions={commissions}
      canApproveCrm={atLeast(level, "approve")}
      today={todayMuscat()}
      myId={session.uid}
    />
  );
}
