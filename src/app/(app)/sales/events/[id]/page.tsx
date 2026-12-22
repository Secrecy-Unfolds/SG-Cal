import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { moduleLevel } from "@/lib/orgModules";
import { atLeast } from "@/lib/orgModulesDisplay";
import { listCrmOwnerOptions } from "@/lib/crm";
import { getCrmEvent, listCrmLeads } from "@/lib/crmEvents";
import { listCustomers } from "@/lib/customers";
import { todayMuscat } from "@/lib/time";
import CrmEventDetailClient from "@/components/sales/CrmEventDetailClient";

// One exhibition, conference, demo day or campaign and its leads (0.5.121,
// Customer Relations item 10). The Sales page's gate: View reads, Edit writes.
export default async function CrmEventPage({ params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const level = await moduleLevel(session, "sales");
  if (!atLeast(level, "view")) redirect("/");

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const event = await getCrmEvent(id);
  if (!event) notFound();

  const [leads, staff, customers] = await Promise.all([listCrmLeads(id), listCrmOwnerOptions(), listCustomers("all")]);
  return (
    <CrmEventDetailClient
      event={event}
      leads={leads}
      staff={staff}
      customers={customers.map((c) => ({ id: c.id, name: c.name }))}
      today={todayMuscat()}
      canEdit={atLeast(level, "edit")}
      myId={session.uid}
    />
  );
}
