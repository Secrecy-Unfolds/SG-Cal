import Link from "next/link";
import { approvalQueue } from "@/lib/approvals";
import { runsWaitingForRelease } from "@/lib/paymentRuns";
import { batchesWaitingFor } from "@/lib/payrollBatches";
import type { UserRole } from "@/lib/users";

// "N expenses are waiting for your approval" (0.5.88, F6 phase b), on the
// home Dashboard and the CEO's and Chief Officers' overviews (they land
// there instead of the home page). Nothing when nothing is waiting. A server
// component: the count is the person's own queue.
export default async function ApprovalsBanner({ session }: { session: { uid: number; role: UserRole; username: string } }) {
  const [items, runs, payroll] = await Promise.all([
    approvalQueue(session).catch(() => []),
    runsWaitingForRelease(session).catch(() => []),
    batchesWaitingFor(session).catch(() => []),
  ]);
  if (items.length === 0 && runs.length === 0 && payroll.length === 0) return null;
  const parts = [
    ...(items.length ? [`${items.length} ${items.length === 1 ? "expense" : "expenses"}`] : []),
    ...(runs.length ? [`${runs.length} payment ${runs.length === 1 ? "run" : "runs"}`] : []),
    ...(payroll.length ? [`${payroll.length} payroll ${payroll.length === 1 ? "month" : "months"}`] : []),
  ];
  return (
    <Link
      href="/approvals"
      className="mb-6 flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200 hover:bg-amber-500/15"
    >
      <span>
        {parts.join(" and ")} waiting for you
      </span>
      <span className="text-xs">Open Approvals →</span>
    </Link>
  );
}
