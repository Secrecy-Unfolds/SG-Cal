import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { moduleLevel } from "@/lib/orgModules";
import { atLeast } from "@/lib/orgModulesDisplay";
import { getSalesDashboard } from "@/lib/sales";
import { listCrmOpportunities } from "@/lib/crm";
import { listOpenCrmFollowUps } from "@/lib/crmActivities";
import { crmDashboardFigures, crmYearBefore } from "@/lib/crmDashboard";
import { listCrmCommissions, listCrmPartners } from "@/lib/crmPartners";
import { partnerDashboardFigures } from "@/lib/crmPartnersDisplay";
import { listCrmOfferAgenda } from "@/lib/crmProfile";
import { todayMuscat } from "@/lib/time";
import SalesDashboardView from "@/components/sales/SalesDashboardView";

// The same gate as the Sales page (View on Sales; Admin-level has it).
// Customer Relations' figures (0.5.118) come first, then the orders'.
// 0.5.120: with what to offer and when, from the customers' profiles.
// 0.5.124: and the partners' commission.
export default async function SalesDashboardPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!atLeast(await moduleLevel(session, "sales"), "view")) redirect("/");

  const today = todayMuscat();
  const [data, opportunities, followUps, agenda, partners, commissions] = await Promise.all([
    getSalesDashboard(),
    listCrmOpportunities(),
    listOpenCrmFollowUps(),
    listCrmOfferAgenda(today),
    listCrmPartners(),
    listCrmCommissions(),
  ]);
  return (
    <SalesDashboardView
      data={data}
      crm={crmDashboardFigures(opportunities, followUps, today)}
      agenda={agenda}
      partners={partnerDashboardFigures(partners, commissions, today, crmYearBefore(today))}
    />
  );
}
