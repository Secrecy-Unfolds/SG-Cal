import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule, canModule } from "@/lib/orgModules";
import { getPurchaseOrderById } from "@/lib/purchaseOrders";
import { listGoodsReceiptsForPO } from "@/lib/goodsReceipts";
import { listVendorInvoicesForPO } from "@/lib/vendorInvoices";
import { listPaymentsForInvoice } from "@/lib/vendorPayments";
import { listBankAccountOptions } from "@/lib/financialAccounts";
import PurchaseOrderDetailClient from "@/components/procurement/PurchaseOrderDetailClient";
import { canViewScopedRecord } from "@/lib/recordAccess";

export default async function PurchaseOrderDetailPage({ params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const isAdmin = isAdminLevel(session.role);
  if (!isAdmin && !(await canAccessModule(session, "procurement"))) redirect("/");
  // 0.5.90 (A2): staff with Edit on Procurement log vendor bills (they wait
  // for approval and the accountant's check).
  const canLogBill = !isAdmin && (await canModule(session, "procurement", "edit"));

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const po = await getPurchaseOrderById(id);
  if (!po) notFound();
  // Another team's or project's PO is hidden, the same as in the list (0.5.31).
  if (!(await canViewScopedRecord(session, po))) notFound();

  const [receipts, invoices] = await Promise.all([listGoodsReceiptsForPO(id), listVendorInvoicesForPO(id)]);
  const paymentLists = await Promise.all(invoices.map((inv) => listPaymentsForInvoice(inv.id)));
  const payments = Object.fromEntries(invoices.map((inv, i) => [inv.id, paymentLists[i]]));
  // Only Admin-level users log payments, so only they get the bank list.
  const bankAccounts = isAdmin ? await listBankAccountOptions() : [];

  return (
    <PurchaseOrderDetailClient po={po} receipts={receipts} invoices={invoices} payments={payments} bankAccounts={bankAccounts} isAdmin={isAdmin} canLogBill={canLogBill} isSuperAdmin={session.role === "super_admin"} />
  );
}
