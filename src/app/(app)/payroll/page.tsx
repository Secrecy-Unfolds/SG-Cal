import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import PageHeader from "@/components/hud/PageHeader";
import PayrollClient from "@/components/payroll/PayrollClient";
import { payrollRoles } from "@/lib/payroll";
import { listBankAccountOptions } from "@/lib/financialAccounts";

// Payroll (0.5.93, phase e part 2): HR prepares the month, the accountant
// verifies, the CEO or the Super Admin releases. Only those three see it.
export default async function PayrollPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const roles = await payrollRoles(session);
  if (!roles.isHr && !roles.isAccountant && !roles.isReleaser) redirect("/");
  return (
    <div>
      <PageHeader label="HR & PAYROLL" title="Payroll" />
      <PayrollClient bankAccounts={await listBankAccountOptions()} isSuperAdmin={session.role === "super_admin"} />
    </div>
  );
}
