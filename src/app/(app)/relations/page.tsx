import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { moduleLevel } from "@/lib/orgModules";
import { atLeast } from "@/lib/orgModulesDisplay";
import { countRelationOrgsByStatus, listOwnerOptions, listRelationOrgs } from "@/lib/relations";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { listOpenFollowUps } from "@/lib/relationInteractions";
import { listEntryAmounts, listRounds } from "@/lib/fundingRounds";
import { listRequests } from "@/lib/governmentRequests";
import { listOpenObligations } from "@/lib/relationObligations";
import { todayMuscat } from "@/lib/time";
import RelationsClient from "@/components/relations/RelationsClient";

// Investor & Government Relations (0.5.100, docs/erp-v6-roadmap.md): the IGR
// Department (Edit by default), anyone the Super Admin grants it to, and
// Admin-level. Nobody else, Accounting included.
export default async function RelationsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const level = await moduleLevel(session, "relations");
  if (!atLeast(level, "view")) redirect("/");

  const [investors, government, investorCounts, governmentCounts, owners, followUps, rounds, roundEntries, requests, obligations] = await Promise.all([
    listRelationOrgs("investor", {}, 1, DEFAULT_PAGE_SIZE),
    listRelationOrgs("government", {}, 1, DEFAULT_PAGE_SIZE),
    countRelationOrgsByStatus("investor"),
    countRelationOrgsByStatus("government"),
    listOwnerOptions(),
    listOpenFollowUps(),
    listRounds(),
    listEntryAmounts(),
    listRequests(),
    listOpenObligations(),
  ]);

  return (
    <RelationsClient
      investors={investors}
      government={government}
      investorCounts={investorCounts}
      governmentCounts={governmentCounts}
      followUps={followUps}
      rounds={rounds}
      roundEntries={roundEntries}
      requests={requests}
      obligations={obligations}
      today={todayMuscat()}
      owners={owners}
      canEdit={atLeast(level, "edit")}
      myId={session.uid}
    />
  );
}
