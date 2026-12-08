import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import PageHeader from "@/components/hud/PageHeader";
import ApprovalsClient from "@/components/approvals/ApprovalsClient";

// Approvals (0.5.88, F6 phase b): the steps waiting for the signed-in
// person's decision. Anyone signed in; the list is only their own.
export default async function ApprovalsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return (
    <div>
      <PageHeader label="WAITING FOR YOU" title="Approvals" />
      <ApprovalsClient />
    </div>
  );
}
