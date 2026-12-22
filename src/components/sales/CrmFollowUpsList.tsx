"use client";

import { useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/hud/PageHeader";
import SegmentedToggle from "@/components/plans/SegmentedToggle";
import { useAppRouter } from "@/components/useAppRouter";
import { crmFollowUpDateLabel } from "@/components/sales/CrmActivitiesCard";
import type { CrmFollowUpRow } from "@/lib/crmActivities";
import { CRM_ACTIVITY_KIND_LABELS } from "@/lib/crmDisplay";
import { FOLLOW_UP_STATE_CLASS, FOLLOW_UP_STATE_LABELS, followUpState } from "@/lib/relationsDisplay";

// Sales → Follow-ups (0.5.115, Customer Relations part 3): every open
// customer follow-up, soonest first; Mine by default.
export default function CrmFollowUpsList({
  followUps,
  today,
  canEdit,
  myId,
}: {
  followUps: CrmFollowUpRow[];
  today: string;
  canEdit: boolean;
  myId: number;
}) {
  const router = useAppRouter();
  const [whose, setWhose] = useState<"mine" | "all">("mine");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows = whose === "mine" ? followUps.filter((f) => f.for_user_id === myId) : followUps;
  const mineCount = followUps.filter((f) => f.for_user_id === myId).length;

  async function markDone(f: CrmFollowUpRow) {
    setBusyId(f.id);
    setError(null);
    try {
      const res = await fetch(`/api/crm/activities/${f.id}/follow-up`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: true }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't mark it done");
        return;
      }
      router.refresh("Follow-up done");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      <PageHeader label="SALES" title={`Follow-ups (${followUps.length})`}>
        <Link href="/sales/dashboard" className="text-xs text-accent dark:text-blue-300 hover:underline shrink-0">
          Dashboard →
        </Link>
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <SegmentedToggle
          value={whose}
          onChange={setWhose}
          options={[
            { value: "mine", label: `Mine (${mineCount})` },
            { value: "all", label: `Everyone's (${followUps.length})` },
          ]}
        />
      </div>

      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}

      <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
            <tr>
              <th className="px-4 py-3">Due</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Next step</th>
              <th className="px-4 py-3">For</th>
              {canEdit && <th className="px-4 py-3" />}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={canEdit ? 5 : 4} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                  {whose === "mine" ? "Nothing to follow up on. Switch to Everyone's to see the rest." : "No open follow-ups."}
                </td>
              </tr>
            )}
            {rows.map((f) => {
              const state = followUpState(f.follow_up_on, false, today);
              return (
                <tr key={f.id} className="border-t border-black/5 dark:border-white/10 align-top">
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={`px-2 py-0.5 rounded-full text-xs ${FOLLOW_UP_STATE_CLASS[state]}`}>
                      {FOLLOW_UP_STATE_LABELS[state]} · {crmFollowUpDateLabel(f.follow_up_on)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/sales/customers/${f.customer_id}`} className="font-medium text-accent dark:text-blue-300 hover:underline">
                      {f.customer_name}
                    </Link>
                    {f.opportunity_name && <div className="text-xs text-black/50 dark:text-white/50">{f.opportunity_name}</div>}
                  </td>
                  <td className="px-4 py-3">
                    {f.next_step || <span className="text-black/50 dark:text-white/50">Follow up on &quot;{f.subject}&quot;</span>}
                    <div className="text-xs text-black/40 dark:text-white/40">
                      After: {CRM_ACTIVITY_KIND_LABELS[f.kind].toLowerCase()} · {f.subject}
                    </div>
                  </td>
                  <td className="px-4 py-3">{f.for_name ?? <span className="text-black/40 dark:text-white/40">—</span>}</td>
                  {canEdit && (
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={busyId === f.id}
                        onClick={() => markDone(f)}
                        className="text-xs text-accent dark:text-blue-300 hover:underline disabled:opacity-50 whitespace-nowrap"
                      >
                        Mark done
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
