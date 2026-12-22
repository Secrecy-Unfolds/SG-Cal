import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { listCustomers } from "@/lib/customers";
import { getSalesOrderById } from "@/lib/sales";
import { listDepartments } from "@/lib/org";
import SalesOrderDetailClient from "@/components/sales/SalesOrderDetailClient";

export default async function SalesOrderPage({ params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const isAdmin = isAdminLevel(session.role);
  if (!isAdmin && !(await canAccessModule(session, "sales"))) redirect("/");

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const detail = await getSalesOrderById(id);
  if (!detail) notFound();

  const [customers, departments] = await Promise.all([listCustomers("all"), listDepartments()]);

  return (
    <SalesOrderDetailClient
      order={detail.order}
      items={detail.items}
      customers={customers.map((c) => ({ id: c.id, name: c.name }))}
      departments={departments}
      isAdmin={isAdmin}
    />
  );
}
