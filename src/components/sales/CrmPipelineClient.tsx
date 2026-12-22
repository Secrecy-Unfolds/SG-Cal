"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { AnimatePresence } from "motion/react";
import PageHeader from "@/components/hud/PageHeader";
import SegmentedToggle from "@/components/plans/SegmentedToggle";
import { useAppRouter } from "@/components/useAppRouter";
import CrmOpportunityFormModal, { type CrmCustomerOption } from "@/components/sales/CrmOpportunityFormModal";
import CrmMoveStage from "@/components/sales/CrmMoveStage";
import type { CrmOpportunityRow, CrmOwnerOption } from "@/lib/crm";
import {
  CRM_BID_DECISION_BADGE,
  CRM_BID_DECISION_LABELS,
  CRM_BOARD_STAGES,
  CRM_SOURCE_LABELS,
  CRM_STAGE_BADGE,
  CRM_STAGE_LABELS,
  stageTotals,
  type StageTotal,
} from "@/lib/crmDisplay";
import { formatAmount } from "@/lib/moneyPrecision";
import { formatDateOnly } from "@/lib/procurementDisplay";
import { formatMuscatDateOnly } from "@/lib/time";

const inputClass =
  "rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

type ListFilter = "open" | "won" | "lost" | "all";

function money(value: number | string, currency: string): string {
  return `${formatAmount(value, currency)} ${currency}`;
}

function Totals({ total }: { total: StageTotal }) {
  const entries = Object.entries(total.byCurrency);
  if (entries.length === 0) return <div className="text-xs text-black/40 dark:text-white/40">—</div>;
  return (
    <div className="space-y-0.5">
      {entries.map(([cur, t]) => (
        <div key={cur} className="text-xs tabular-nums">
          {money(t.value, cur)}
          <span className="text-black/40 dark:text-white/40"> · weighted {formatAmount(t.weighted, cur)}</span>
        </div>
      ))}
    </div>
  );
}

// Sales → Pipeline (0.5.114, Customer Relations part 2): every open
// opportunity by stage (the board), or every opportunity in a list.
export default function CrmPipelineClient({
  opportunities,
  customers,
  owners,
  canEdit,
  myId,
}: {
  opportunities: CrmOpportunityRow[];
  customers: CrmCustomerOption[];
  owners: CrmOwnerOption[];
  canEdit: boolean;
  myId: number;
}) {
  const router = useAppRouter();
  const [view, setView] = useState<"board" | "list">("board");
  const [creating, setCreating] = useState(false);
  const [owner, setOwner] = useState("");
  const [query, setQuery] = useState("");
  const [listFilter, setListFilter] = useState<ListFilter>("open");

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return opportunities.filter(
      (o) =>
        (!owner || String(o.owner_id) === owner) &&
        (!q || o.name.toLowerCase().includes(q) || o.customer_name.toLowerCase().includes(q) || o.offering.toLowerCase().includes(q))
    );
  }, [opportunities, owner, query]);
  const totals = useMemo(() => stageTotals(visible), [visible]);
  const openCount = opportunities.filter((o) => o.stage !== "won" && o.stage !== "lost").length;

  const listRows = visible.filter((o) =>
    listFilter === "all" ? true : listFilter === "open" ? o.stage !== "won" && o.stage !== "lost" : o.stage === listFilter
  );

  function afterSave(message: string) {
    setCreating(false);
    router.refresh(message);
  }

  return (
    <div>
      <PageHeader label="SALES" title={`Pipeline (${openCount} open)`}>
        <Link href="/sales/dashboard" className="text-xs text-accent dark:text-blue-300 hover:underline shrink-0">
          Dashboard →
        </Link>
        {/* 0.5.119: the PDF / CSV for the CEO or a board meeting (Reports). */}
        <Link href="/reports?report=crm_pipeline" className="text-xs text-accent dark:text-blue-300 hover:underline shrink-0">
          Export →
        </Link>
        {canEdit && (
          <span className="btn-glow inline-block shrink-0">
            <button
              onClick={() => setCreating(true)}
              disabled={customers.length === 0}
              title={customers.length === 0 ? "Add a customer first (Sales → Customers)" : undefined}
              className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              + New opportunity
            </button>
          </span>
        )}
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <SegmentedToggle
          value={view}
          onChange={setView}
          options={[
            { value: "board", label: "Board" },
            { value: "list", label: "List" },
          ]}
        />
        <div className="relative flex-1 min-w-[200px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/30 dark:text-white/30" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, customer or what's offered"
            aria-label="Search opportunities"
            className={`${inputClass} w-full pl-9`}
          />
        </div>
        <select className={inputClass} value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Owner">
          <option value="">Any owner</option>
          <option value={String(myId)}>Mine</option>
          {owners
            .filter((o) => o.id !== myId)
            .map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
        </select>
      </div>

      {view === "board" ? (
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-3">
          {CRM_BOARD_STAGES.map((stage) => {
            const cards = visible.filter((o) => o.stage === stage);
            return (
              <section
                key={stage}
                aria-label={CRM_STAGE_LABELS[stage]}
                className="rounded-xl border border-black/5 dark:border-white/10 bg-black/[0.02] dark:bg-white/[0.03] p-3 min-h-[120px]"
              >
                <div className="mb-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-xs ${CRM_STAGE_BADGE[stage]}`}>{CRM_STAGE_LABELS[stage]}</span>
                    <span className="text-xs tabular-nums text-black/50 dark:text-white/50">{totals[stage].count}</span>
                  </div>
                  <div className="mt-1">
                    <Totals total={totals[stage]} />
                  </div>
                </div>
                <div className="space-y-2">
                  {cards.map((o) => (
                    <article
                      key={o.id}
                      className="rounded-lg border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-3 text-sm"
                    >
                      <Link href={`/sales/opportunities/${o.id}`} className="font-medium hover:text-accent">
                        {o.name}
                      </Link>
                      <div className="text-xs">
                        <Link href={`/sales/customers/${o.customer_id}`} className="text-accent dark:text-blue-300 hover:underline">
                          {o.customer_name}
                        </Link>
                      </div>
                      <div className="text-xs text-black/60 dark:text-white/60 mt-1 tabular-nums">
                        {money(o.value, o.currency)} · {o.probability}%
                      </div>
                      <div className="text-xs text-black/50 dark:text-white/50">
                        {o.expected_close_on ? `Close ${formatDateOnly(o.expected_close_on)}` : "No close date"}
                        {o.owner_name ? ` · ${o.owner_name}` : ""}
                      </div>
                      {(o.tender_deadline || o.bid_decision) && (
                        <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
                          {o.tender_deadline && (
                            <span className="rounded-full px-2 py-0.5 bg-black/5 dark:bg-white/10">
                              Tender due {formatMuscatDateOnly(new Date(o.tender_deadline))}
                            </span>
                          )}
                          {o.bid_decision && (
                            <span className={`rounded-full px-2 py-0.5 ${CRM_BID_DECISION_BADGE[o.bid_decision]}`}>
                              {CRM_BID_DECISION_LABELS[o.bid_decision]}
                            </span>
                          )}
                        </div>
                      )}
                      {canEdit && (
                        <div className="mt-2">
                          <CrmMoveStage opportunity={o} />
                        </div>
                      )}
                    </article>
                  ))}
                  {cards.length === 0 && <p className="text-xs text-black/40 dark:text-white/40">None</p>}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 mb-3">
            {(["open", "won", "lost", "all"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setListFilter(f)}
                aria-pressed={listFilter === f}
                className={`px-3 py-1 rounded-full text-xs border transition-colors ${
                  listFilter === f
                    ? "border-accent bg-accent/10 text-accent dark:text-blue-300"
                    : "border-black/10 dark:border-white/10 text-black/60 dark:text-white/60 hover:bg-black/[0.03] dark:hover:bg-white/5"
                }`}
              >
                {f === "open" ? "Open" : f === "won" ? "Won" : f === "lost" ? "Lost" : "All"}
              </button>
            ))}
          </div>
          <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                <tr>
                  <th className="px-4 py-3">Opportunity</th>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3 text-right">Value</th>
                  <th className="px-4 py-3 text-right">Prob.</th>
                  <th className="px-4 py-3">Close</th>
                  <th className="px-4 py-3">Owner</th>
                  <th className="px-4 py-3">Came from</th>
                </tr>
              </thead>
              <tbody>
                {listRows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                      No opportunities here.
                    </td>
                  </tr>
                )}
                {listRows.map((o) => (
                  <tr key={o.id} className="border-t border-black/5 dark:border-white/10 align-top">
                    <td className="px-4 py-3">
                      <Link href={`/sales/opportunities/${o.id}`} className="font-medium text-accent dark:text-blue-300 hover:underline">
                        {o.name}
                      </Link>
                      <div className="text-xs">
                        <Link href={`/sales/customers/${o.customer_id}`} className="text-black/60 dark:text-white/60 hover:underline">
                          {o.customer_name}
                        </Link>
                      </div>
                      {o.stage === "lost" && o.lost_reason && (
                        <div className="text-xs text-red-700/80 dark:text-red-300/80">Lost: {o.lost_reason}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs whitespace-nowrap ${CRM_STAGE_BADGE[o.stage]}`}>
                        {CRM_STAGE_LABELS[o.stage]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{money(o.value, o.currency)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{o.probability}%</td>
                    <td className="px-4 py-3 whitespace-nowrap text-black/60 dark:text-white/60">
                      {o.closed_on
                        ? `${o.stage === "won" ? "Won" : "Lost"} ${formatDateOnly(o.closed_on)}`
                        : o.expected_close_on
                          ? formatDateOnly(o.expected_close_on)
                          : "—"}
                    </td>
                    <td className="px-4 py-3">{o.owner_name ?? <span className="text-black/40 dark:text-white/40">—</span>}</td>
                    <td className="px-4 py-3 text-black/60 dark:text-white/60">{CRM_SOURCE_LABELS[o.source]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <AnimatePresence>
        {creating && (
          <CrmOpportunityFormModal
            customer={null}
            customers={customers}
            owners={owners}
            defaultOwnerId={myId}
            onClose={() => setCreating(false)}
            onSaved={() => afterSave("Opportunity added")}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
