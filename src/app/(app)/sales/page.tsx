import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { listCustomers } from "@/lib/customers";
import { listSalesOrdersPage } from "@/lib/sales";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { listDepartments } from "@/lib/org";
import { getEmployeeDetails } from "@/lib/hr";
import SalesClient from "@/components/sales/SalesClient";

// Sales module (Department-mapped, view-only for plain members like the other
// modules). Customers come from Accounting; sales orders live here.
export default async function SalesPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const isAdmin = isAdminLevel(session.role);
  if (!isAdmin && !(await canAccessModule(session, "sales"))) redirect("/");

  const [orders, customers, departments, myDetails] = await Promise.all([
    listSalesOrdersPage(1, DEFAULT_PAGE_SIZE),
    listCustomers(),
    listDepartments(),
    getEmployeeDetails(session.uid),
  ]);

  return (
    <SalesClient
      orders={orders.rows}
      total={orders.total}
      customers={customers.map((c) => ({ id: c.id, name: c.name, contact: c.contact, email: c.email }))}
      departments={departments}
      myDepartmentId={myDetails?.department_id ?? null}
      isAdmin={isAdmin}
    />
  );
}
