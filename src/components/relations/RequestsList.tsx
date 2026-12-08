"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import PageHeader from "@/components/hud/PageHeader";
import { useAppRouter } from "@/components/useAppRouter";
import RequestFormModal from "@/components/relations/RequestFormModal";
import { dateLabel } from "@/components/relations/RoundsList";
import type { RequestRow } from "@/lib/governmentRequests";
import type { OwnerOption } from "@/lib/relations";
import {
  REQUEST_KIND_LABELS,
  REQUEST_STAGES,
  REQUEST_STAGE_BADGE_CLASS,
  REQUEST_STAGE_LABELS,
  groupedAmount,
  relationOrgHref,
  type RequestStage,
} from "@/lib/relationsDisplay";

// The amount that matters at this stage: received, approved, or requested.
export function requestAmount(r: RequestRow): { label: string; value: string } | null {
  if (r.support) return { label: "received", value: `${groupedAmount(r.support.amount, r.support.currency)} ${r.support.currency}` };
  if (r.amount_approved) return { label: "approved", value: `${groupedAmount(r.amount_approved, r.currency)} ${r.currency}` };
  if (r.amount_requested) return { label: "requested", value: `${groupedAmount(r.amount_requested, r.currency)} ${r.currency}` };
  return null;
}

// Requests to government bodies (0.5.103), by stage.
export default function RequestsList({
  requests,
  owners,
  canEdit,
  org,
  embedded,
}: {
  requests: RequestRow[];
  owners: OwnerOption[];
  canEdit: boolean;
  // On a body's page: only its requests, new ones for it.
  org?: { id: number; name: string };
  embedded?: boolean;
}) {
  const router = useAppRouter();
  const [creating, setCreating] = useState(false);
  const [stage, setStage] = useState<RequestStage | "">("");
  const counts = Object.fromEntries(REQUEST_STAGES.map((s) => [s, requests.filter((r) => r.stage === s).length])) as Record<RequestStage, number>;
  const shown = stage ? requests.filter((r) => r.stage === stage) : requests;

  const addButton = canEdit && (
    <button type="button" onClick={() => setCreating(true)} className={embedded ? "text-sm text-accent dark:text-blue-300 hover:underline" : "bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium"}>
      + New request
    </button>
  );

  return (
    <div>
      {embedded ? (
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide">Requests ({requests.length})</h2>
          {addButton}
        </div>
      ) : (
        <PageHeader label="INVESTOR & GOVERNMENT RELATIONS" title={`Government requests (${requests.length})`}>
          {addButton && <span className="btn-glow inline-block shrink-0">{addButton}</span>}
        </PageHeader>
      )}

      {!embedded && (
        <div className="flex flex-wrap gap-2 mb-4">
          {(["", ...REQUEST_STAGES] as const).map((s) => (
            <button
              key={s || "all"}
              type="button"
              aria-pressed={stage === s}
              onClick={() => setStage(s)}
              className={`px-3 py-1 rounded-full text-xs border ${
                stage === s ? "border-accent bg-accent/10 text-accent dark:text-blue-300" : "border-black/10 dark:border-white/10 text-black/60 dark:text-white/60"
              }`}
            >
              {s ? REQUEST_STAGE_LABELS[s] : "All"} <span className="opacity-70 tabular-nums">{s ? counts[s] : requests.length}</span>
            </button>
          ))}
        </div>
      )}

      {shown.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">{stage ? "None at this stage." : "No requests yet."}</p>
      ) : (
        <div className={embedded ? "" : "rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900"}>
          <table className="w-full text-sm">
            {!embedded && (
              <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                <tr>
                  <th className="px-4 py-3">Request</th>
                  <th className="px-4 py-3">Body</th>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Owner</th>
                </tr>
              </thead>
            )}
            <tbody>
              {shown.map((r) => {
                const amount = requestAmount(r);
                return (
                  <tr key={r.id} className={`align-top ${embedded ? "border-t first:border-t-0" : "border-t"} border-black/5 dark:border-white/10`}>
                    <td className={embedded ? "py-2 pr-3" : "px-4 py-3"}>
                      <Link href={`/relations/requests/${r.id}`} className="font-medium text-accent dark:text-blue-300 hover:underline">
                        {r.title}
                      </Link>
                      <div className="text-xs text-black/40 dark:text-white/40">
                        {REQUEST_KIND_LABELS[r.kind]}
                        {r.reference && ` · ${r.reference}`}
                        {r.submitted_on && ` · submitted ${dateLabel(r.submitted_on)}`}
                      </div>
                    </td>
                    {!embedded && (
                      <td className="px-4 py-3">
                        <Link href={relationOrgHref("government", r.org_id)} className="hover:underline">
                          {r.org_name}
                        </Link>
                      </td>
                    )}
                    <td className={embedded ? "py-2 pr-3" : "px-4 py-3"}>
                      <span className={`px-2 py-0.5 rounded-full text-xs whitespace-nowrap ${REQUEST_STAGE_BADGE_CLASS[r.stage]}`}>{REQUEST_STAGE_LABELS[r.stage]}</span>
                    </td>
                    <td className={`${embedded ? "py-2" : "px-4 py-3"} text-right whitespace-nowrap tabular-nums`}>
                      {amount ? (
                        <>
                          {amount.value}
                          <div className="text-xs text-black/40 dark:text-white/40">{amount.label}</div>
                        </>
                      ) : (
                        <span className="text-black/40 dark:text-white/40">—</span>
                      )}
                    </td>
                    {!embedded && <td className="px-4 py-3 text-black/60 dark:text-white/60">{r.owner_name ?? "—"}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <AnimatePresence>
        {creating && (
          <RequestFormModal
            org={org}
            owners={owners}
            onClose={() => setCreating(false)}
            onSaved={(r) => {
              setCreating(false);
              router.push(`/relations/requests/${r.id}`, "Request added");
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
