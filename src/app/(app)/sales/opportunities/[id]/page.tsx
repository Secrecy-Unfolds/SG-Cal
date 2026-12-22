import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { moduleLevel } from "@/lib/orgModules";
import { atLeast } from "@/lib/orgModulesDisplay";
import { getCrmAccount, getCrmOpportunity, listCrmOwnerOptions } from "@/lib/crm";
import { listCrmCommissions, listCrmPartners } from "@/lib/crmPartners";
import { getCrmTender } from "@/lib/crmTenders";
import { listCrmActivitiesForOpportunity } from "@/lib/crmActivities";
import CrmOpportunityDetailClient from "@/components/sales/CrmOpportunityDetailClient";
import { listCrmQuoteItemsForOpportunity, listCrmQuotes } from "@/lib/crmQuotes";
import { todayMuscat } from "@/lib/time";

// One opportunity's page (0.5.116, Customer Relations item 4).
export default async function CrmOpportunityPage({ params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const level = await moduleLevel(session, "sales");
  if (!atLeast(level, "view")) redirect("/");

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const opportunity = await getCrmOpportunity(id);
  if (!opportunity) notFound();

  // 0.5.124: its partners and their commission, every agreement for the
  // picker, and the customer's country and type for the coverage warning.
  const [tender, activities, owners, quotes, quoteItems, commissions, partners, customer] = await Promise.all([
    getCrmTender(id),
    listCrmActivitiesForOpportunity(id),
    listCrmOwnerOptions(),
    listCrmQuotes(id),
    listCrmQuoteItemsForOpportunity(id),
    listCrmCommissions({ opportunityId: id }),
    listCrmPartners(),
    getCrmAccount(opportunity.customer_id),
  ]);
  return (
    <CrmOpportunityDetailClient
      opportunity={opportunity}
      tender={tender}
      activities={activities}
      owners={owners}
      quotes={quotes}
      quoteItems={quoteItems}
      commissions={commissions}
      partners={partners}
      customer={{ country: customer?.country ?? "", orgType: customer?.org_type ?? "other" }}
      today={todayMuscat()}
      canEdit={atLeast(level, "edit")}
      canApprove={atLeast(level, "approve")}
    />
  );
}
