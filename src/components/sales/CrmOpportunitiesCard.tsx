"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import { HudFrame } from "@/components/hud/HudFrame";
import { useAppRouter } from "@/components/useAppRouter";
import CrmOpportunityFormModal from "@/components/sales/CrmOpportunityFormModal";
import type { CrmOpportunityRow, CrmOwnerOption } from "@/lib/crm";
import { CRM_STAGE_BADGE, CRM_STAGE_LABELS } from "@/lib/crmDisplay";
import { formatAmount } from "@/lib/moneyPrecision";
import { formatDateOnly } from "@/lib/procurementDisplay";

// A customer's opportunities on its page (0.5.114, Customer Relations part 2).
export default function CrmOpportunitiesCard({
  customer,
  opportunities,
  owners,
  canEdit,
  myId,
}: {
  customer: { id: number; name: string };
  opportunities: CrmOpportunityRow[];
  owners: CrmOwnerOption[];
  canEdit: boolean;
  myId: number;
}) {
  const router = useAppRouter();
  const [creating, setCreating] = useState(false);

  function afterSave(message: string) {
    setCreating(false);
    router.refresh(message);
  }

  return (
    <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5 mt-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide">Opportunities ({opportunities.length})</h2>
        {canEdit && (
          <button type="button" onClick={() => setCreating(true)} className="text-sm text-accent dark:text-blue-300 hover:underline">
            + New opportunity
          </button>
        )}
      </div>
      {opportunities.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">None yet.</p>
      ) : (
        <ul className="divide-y divide-black/5 dark:divide-white/10">
          {opportunities.map((o) => (
            <li key={o.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <Link href={`/sales/opportunities/${o.id}`} className="text-sm font-medium text-accent dark:text-blue-300 hover:underline">
                  {o.name}
                </Link>
                {o.offering && <div className="text-xs text-black/50 dark:text-white/50">{o.offering}</div>}
                {o.stage === "lost" && o.lost_reason && (
                  <div className="text-xs text-red-700/80 dark:text-red-300/80">Lost: {o.lost_reason}</div>
                )}
              </div>
              <div className="flex items-center gap-3 text-xs shrink-0">
                <span className={`px-2 py-0.5 rounded-full ${CRM_STAGE_BADGE[o.stage]}`}>{CRM_STAGE_LABELS[o.stage]}</span>
                <span className="tabular-nums">
                  {formatAmount(o.value, o.currency)} {o.currency} · {o.probability}%
                </span>
                <span className="text-black/50 dark:text-white/50">
                  {o.closed_on ? formatDateOnly(o.closed_on) : o.expected_close_on ? `Close ${formatDateOnly(o.expected_close_on)}` : "No date"}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}

      <AnimatePresence>
        {creating && (
          <CrmOpportunityFormModal
            customer={customer}
            owners={owners}
            defaultOwnerId={myId}
            onClose={() => setCreating(false)}
            onSaved={() => afterSave("Opportunity added")}
          />
        )}
      </AnimatePresence>
    </HudFrame>
  );
}
