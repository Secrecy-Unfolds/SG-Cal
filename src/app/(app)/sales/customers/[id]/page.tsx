import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { moduleLevel } from "@/lib/orgModules";
import { atLeast } from "@/lib/orgModulesDisplay";
import { getCrmAccount, listCrmContacts, listCrmOpportunities, listCrmOwnerOptions } from "@/lib/crm";
import CrmAccountDetailClient from "@/components/sales/CrmAccountDetailClient";
import { listCrmActivities } from "@/lib/crmActivities";
import { listCrmAssets, listCrmNeeds } from "@/lib/crmProfile";
import { getCrmPartner, listCrmCommissions } from "@/lib/crmPartners";
import { todayMuscat } from "@/lib/time";

// One customer or prospect in Sales (0.5.113, Customer Relations part 1).
export default async function CrmAccountPage({ params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const level = await moduleLevel(session, "sales");
  if (!atLeast(level, "view")) redirect("/");

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const account = await getCrmAccount(id);
  if (!account) notFound();

  // 0.5.124: a partner's agreement and the deals it's on.
  const [contacts, owners, opportunities, activities, assets, needs, partner, partnerCommissions] = await Promise.all([
    listCrmContacts(id),
    listCrmOwnerOptions(),
    listCrmOpportunities({ customerId: id }),
    listCrmActivities(id),
    listCrmAssets(id),
    listCrmNeeds(id),
    getCrmPartner(id),
    listCrmCommissions({ partnerId: id }),
  ]);
  return (
    <CrmAccountDetailClient
      account={account}
      contacts={contacts}
      opportunities={opportunities}
      activities={activities}
      assets={assets}
      needs={needs}
      today={todayMuscat()}
      owners={owners}
      partner={partner}
      partnerCommissions={partnerCommissions}
      canEdit={atLeast(level, "edit")}
      canApprove={atLeast(level, "approve")}
      myId={session.uid}
    />
  );
}
