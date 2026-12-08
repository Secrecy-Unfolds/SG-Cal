import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { moduleLevel } from "@/lib/orgModules";
import { atLeast } from "@/lib/orgModulesDisplay";
import { getRequest } from "@/lib/governmentRequests";
import { listObligationsForRequest } from "@/lib/relationObligations";
import { listOwnerOptions } from "@/lib/relations";
import { todayMuscat } from "@/lib/time";
import RequestDetailClient from "@/components/relations/RequestDetailClient";

// One request to a government body (0.5.103), for whoever can see Investor &
// Government Relations.
export default async function GovernmentRequestPage({ params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const level = await moduleLevel(session, "relations");
  if (!atLeast(level, "view")) redirect("/");
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const request = await getRequest(id);
  if (!request) notFound();
  const [obligations, owners] = await Promise.all([listObligationsForRequest(id), listOwnerOptions()]);
  return <RequestDetailClient request={request} obligations={obligations} owners={owners} canEdit={atLeast(level, "edit")} today={todayMuscat()} />;
}
