import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { getSalesDashboard } from "@/lib/sales";
import SalesDashboardView from "@/components/sales/SalesDashboardView";

// Same gate as the Sales page: Admin-level, or a member of a Department that
// maps to the sales module (view-only).
export default async function SalesDashboardPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const isAdmin = isAdminLevel(session.role);
  if (!isAdmin && !(await canAccessModule(session, "sales"))) redirect("/");

  const data = await getSalesDashboard();
  return <SalesDashboardView data={data} />;
}
