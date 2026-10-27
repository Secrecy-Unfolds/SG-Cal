import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getRadarPeople, isCeo } from "@/lib/radar";
import RadarScreen from "@/components/hud/RadarScreen";

// The full-screen radar (docs/erp-v5-roadmap.md, "Radar — the plan"),
// outside the (app) group so the app shell's sidebar/header don't render —
// nothing but the scope. Super Admin or the CEO only, the same audience as
// its account-menu item; anyone else is sent to the Dashboard.
export default async function RadarPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.mcp) redirect("/change-password");
  if (session.role !== "super_admin" && !(await isCeo(session.uid))) redirect("/");

  return <RadarScreen people={await getRadarPeople()} />;
}
