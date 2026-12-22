import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { moduleLevel } from "@/lib/orgModules";
import { atLeast } from "@/lib/orgModulesDisplay";
import { getCapState, listCapInvestorOptions } from "@/lib/capTable";
import { todayMuscat } from "@/lib/time";
import CapTableClient from "@/components/relations/CapTableClient";

// The cap table (0.5.125, Investor & Government Relations item 12): the
// same gate as the rest of the module (View sees it, Edit changes it).
export default async function CapTablePage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const level = await moduleLevel(session, "relations");
  if (!atLeast(level, "view")) redirect("/");
  const [state, investors] = await Promise.all([getCapState(), listCapInvestorOptions()]);
  return <CapTableClient state={state} investors={investors} canEdit={atLeast(level, "edit")} today={todayMuscat()} />;
}
