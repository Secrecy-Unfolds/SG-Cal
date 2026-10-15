import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { getProductById, listVendorsForProduct } from "@/lib/procurement";
import { listDepartments } from "@/lib/org";
import { getEmployeeDetails } from "@/lib/hr";
import ProductDetailClient from "@/components/procurement/ProductDetailClient";

export default async function ProcurementProductPage({ params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const isAdmin = isAdminLevel(session.role);
  if (!isAdmin && !(await canAccessModule(session, "procurement"))) redirect("/");

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const product = await getProductById(id);
  if (!product) notFound();

  const [vendors, departments, myDetails] = await Promise.all([
    listVendorsForProduct(id),
    listDepartments(),
    getEmployeeDetails(session.uid),
  ]);

  return (
    <div className="max-w-3xl">
      <ProductDetailClient
        product={product}
        vendors={vendors}
        isAdmin={isAdmin}
        departments={departments}
        myDepartmentId={myDetails?.department_id ?? null}
      />
    </div>
  );
}
