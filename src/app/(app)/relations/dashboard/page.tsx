import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { moduleLevel } from "@/lib/orgModules";
import { atLeast } from "@/lib/orgModulesDisplay";
import { getRelationsDashboard } from "@/lib/relationsDashboard";
import { todayMuscat } from "@/lib/time";
import RelationsDashboardView from "@/components/relations/RelationsDashboardView";

// Investor & Government Relations dashboard (0.5.104): the same gate as the
// rest of the module.
export default async function RelationsDashboardPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!atLeast(await moduleLevel(session, "relations"), "view")) redirect("/");
  return <RelationsDashboardView data={await getRelationsDashboard()} today={todayMuscat()} />;
}
