import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { moduleLevel } from "@/lib/orgModules";
import { atLeast } from "@/lib/orgModulesDisplay";
import { getRound, listRoundEntries } from "@/lib/fundingRounds";
import { roundCapSummary } from "@/lib/capTable";
import { todayMuscat } from "@/lib/time";
import RoundDetailClient from "@/components/relations/RoundDetailClient";

// One funding round (0.5.102), for whoever can see Investor & Government
// Relations.
export default async function FundingRoundPage({ params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const level = await moduleLevel(session, "relations");
  if (!atLeast(level, "view")) redirect("/");
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const round = await getRound(id);
  if (!round) notFound();
  const [entries, capTable] = await Promise.all([listRoundEntries(id), round.round_type === "equity" ? roundCapSummary(id) : null]);
  return <RoundDetailClient round={round} entries={entries} capTable={capTable} canEdit={atLeast(level, "edit")} today={todayMuscat()} />;
}
