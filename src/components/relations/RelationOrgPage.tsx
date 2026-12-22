import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { moduleLevel } from "@/lib/orgModules";
import { atLeast } from "@/lib/orgModulesDisplay";
import { getRelationOrg, listOwnerOptions, listRelationContacts } from "@/lib/relations";
import { isAdminLevel } from "@/lib/users";
import { listInteractions } from "@/lib/relationInteractions";
import { listEntriesForOrg } from "@/lib/fundingRounds";
import { getCapHolderForOrg } from "@/lib/capTable";
import { holderStake, holdingsOf } from "@/lib/capTableDisplay";
import { listRequests } from "@/lib/governmentRequests";
import { listObligationsForOrg } from "@/lib/relationObligations";
import { todayMuscat } from "@/lib/time";
import type { RelationKind } from "@/lib/relationsDisplay";
import RelationOrgDetailClient from "@/components/relations/RelationOrgDetailClient";

// One investor's or government body's page (0.5.100), the server half shared
// by /relations/investors/[id] and /relations/government/[id]. The id is the
// relationship profile's; one of the other kind is "not found" here.
export default async function RelationOrgPage({ kind, idParam }: { kind: RelationKind; idParam: string }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const level = await moduleLevel(session, "relations");
  if (!atLeast(level, "view")) redirect("/");

  const id = Number(idParam);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const org = await getRelationOrg(id);
  if (!org || org.kind !== kind) notFound();

  const [contacts, interactions, owners, roundEntries, requests, obligations, capHolder] = await Promise.all([
    listRelationContacts(id),
    listInteractions(id),
    listOwnerOptions(),
    kind === "investor" ? listEntriesForOrg(id) : Promise.resolve(null),
    kind === "government" ? listRequests({ orgId: id }) : Promise.resolve(null),
    listObligationsForOrg(id),
    kind === "investor" ? getCapHolderForOrg(id) : Promise.resolve(null),
  ]);
  // 0.5.125: its stake on the cap table, if it holds anything.
  const capStake = capHolder ? holderStake(holdingsOf(capHolder.lines), capHolder.holderId) : null;
  return (
    <RelationOrgDetailClient
      org={org}
      contacts={contacts}
      interactions={interactions}
      roundEntries={roundEntries}
      capStake={capStake ? { issuedPct: capStake.issuedPct, fdPct: capStake.fdPct } : null}
      requests={requests}
      obligations={obligations}
      owners={owners}
      canEdit={atLeast(level, "edit")}
      isAdmin={isAdminLevel(session.role)}
      myId={session.uid}
      today={todayMuscat()}
    />
  );
}
