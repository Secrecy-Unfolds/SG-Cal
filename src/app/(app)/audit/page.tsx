import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { listAuditLogPage } from "@/lib/auditLog";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import AuditLogClient from "@/components/audit/AuditLogClient";

export default async function AuditLogPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!isAdminLevel(session.role)) redirect("/");

  const initial = await listAuditLogPage({}, 1, DEFAULT_PAGE_SIZE);
  return <AuditLogClient initial={initial} />;
}
