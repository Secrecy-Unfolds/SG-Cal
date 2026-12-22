"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import PageHeader from "@/components/hud/PageHeader";
import { HudFrame } from "@/components/hud/HudFrame";
import { useAppRouter } from "@/components/useAppRouter";
import CrmOpportunityFormModal from "@/components/sales/CrmOpportunityFormModal";
import CrmMoveStage from "@/components/sales/CrmMoveStage";
import CrmTenderFormModal from "@/components/sales/CrmTenderFormModal";
import CrmBidDecisionModal from "@/components/sales/CrmBidDecisionModal";
import CrmQuotesCard from "@/components/sales/CrmQuotesCard";
import CrmCommissionsCard from "@/components/sales/CrmCommissionsCard";
import type { CrmCommissionRow, CrmPartnerRow } from "@/lib/crmPartners";
import type { CrmQuoteItemRow, CrmQuoteRow } from "@/lib/crmQuotes";
import type { CrmOpportunityRow, CrmOwnerOption } from "@/lib/crm";
import type { CrmTenderRow } from "@/lib/crmTenders";
import type { CrmActivityRow } from "@/lib/crmActivities";
import {
  CRM_ACTIVITY_KIND_LABELS,
  CRM_BID_DECISION_BADGE,
  CRM_BID_DECISION_LABELS,
  CRM_SOURCE_LABELS,
  CRM_STAGE_BADGE,
  CRM_STAGE_LABELS,
  bidScoreSummary,
  weightedValue,
  type CrmOrgType,
} from "@/lib/crmDisplay";
import { formatAmount } from "@/lib/moneyPrecision";
import { formatDateOnly } from "@/lib/procurementDisplay";
import { formatMuscatDateTime } from "@/lib/time";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide">{label}</div>
      <div className="text-sm break-words">{children}</div>
    </div>
  );
}

const DASH = <span className="text-black/40 dark:text-white/40">—</span>;

// One opportunity's page (0.5.116): its details, a tender's details and the
// bid / no-bid decision, its quotations (0.5.117), its partners and their
// commission (0.5.124), and the activities about it.
export default function CrmOpportunityDetailClient({
  opportunity,
  tender,
  activities,
  owners,
  quotes,
  quoteItems,
  commissions,
  partners,
  customer,
  today,
  canEdit,
  canApprove,
}: {
  opportunity: CrmOpportunityRow;
  tender: CrmTenderRow | null;
  activities: CrmActivityRow[];
  owners: CrmOwnerOption[];
  quotes: CrmQuoteRow[];
  quoteItems: CrmQuoteItemRow[];
  commissions: CrmCommissionRow[];
  partners: CrmPartnerRow[];
  customer: { country: string; orgType: CrmOrgType };
  today: string;
  canEdit: boolean;
  canApprove: boolean;
}) {
  const router = useAppRouter();
  const [editing, setEditing] = useState(false);
  const [editingTender, setEditingTender] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const o = opportunity;
  const customerHref = `/sales/customers/${o.customer_id}`;
  const isOpen = o.stage !== "won" && o.stage !== "lost";
  const showTender = tender !== null || o.source === "tender";
  const summary = tender
    ? bidScoreSummary({ fit: tender.score_fit, competition: tender.score_competition, cost: tender.score_cost, strategic: tender.score_strategic })
    : null;

  return (
    <div>
      <Link href={customerHref} className="text-xs text-accent dark:text-blue-300 hover:underline">
        ← {o.customer_name}
      </Link>
      <PageHeader label="OPPORTUNITY" title={o.name} className="mt-2">
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="w-44">
              <CrmMoveStage opportunity={o} />
            </div>
            <span className="btn-glow inline-block">
              <button type="button" onClick={() => setEditing(true)} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
                Edit
              </button>
            </span>
          </div>
        )}
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2 mb-5 text-sm">
        <span className={`px-2 py-0.5 rounded-full text-xs ${CRM_STAGE_BADGE[o.stage]}`}>{CRM_STAGE_LABELS[o.stage]}</span>
        <span className="text-xs tabular-nums">
          {formatAmount(o.value, o.currency)} {o.currency} · {o.probability}% · weighted{" "}
          {formatAmount(weightedValue(Number(o.value), o.probability), o.currency)}
        </span>
        <span className="text-xs text-black/50 dark:text-white/50">· {o.owner_name ? `Owner: ${o.owner_name}` : "No owner"}</span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <HudFrame
          corners="tl-br"
          className="lg:col-span-2 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold uppercase tracking-wide">Details</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Customer">
              <Link href={customerHref} className="text-accent dark:text-blue-300 hover:underline">
                {o.customer_name}
              </Link>
            </Field>
            <Field label="Came from">
              {CRM_SOURCE_LABELS[o.source]}
              {/* 0.5.121: the exhibition or campaign it came from. */}
              {o.event_id !== null && o.event_name && (
                <>
                  {": "}
                  <Link href={`/sales/events/${o.event_id}`} className="text-accent dark:text-blue-300 hover:underline">
                    {o.event_name}
                  </Link>
                </>
              )}
            </Field>
            <Field label={o.closed_on ? (o.stage === "won" ? "Won on" : "Lost on") : "Expected close"}>
              {o.closed_on ? formatDateOnly(o.closed_on) : o.expected_close_on ? formatDateOnly(o.expected_close_on) : DASH}
            </Field>
            <Field label="Owner">{o.owner_name ?? DASH}</Field>
          </div>
          <Field label="What we're offering">{o.offering || DASH}</Field>
          {o.stage === "lost" && <Field label="Why it was lost">{o.lost_reason || DASH}</Field>}
          <Field label="Notes">{o.notes ? <p className="whitespace-pre-wrap">{o.notes}</p> : DASH}</Field>
        </HudFrame>

        <HudFrame
          corners="tl-br"
          className="lg:col-span-3 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide">Tender</h2>
            {canEdit && (
              <button type="button" onClick={() => setEditingTender(true)} className="text-sm text-accent dark:text-blue-300 hover:underline">
                {tender ? "Edit details" : "+ Add tender details"}
              </button>
            )}
          </div>
          {!showTender ? (
            <p className="text-sm text-black/50 dark:text-white/50">Not a tender. Add tender details if it becomes one.</p>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Reference">{tender?.reference || DASH}</Field>
                <Field label="Issued by">{tender?.issuing_body || DASH}</Field>
                <Field label="Submission deadline">
                  {tender?.submission_deadline ? formatMuscatDateTime(new Date(tender.submission_deadline)) : DASH}
                </Field>
                <Field label="Questions due by">{tender?.clarification_deadline ? formatDateOnly(tender.clarification_deadline) : DASH}</Field>
                <Field label="Bid bond">
                  {tender?.bid_bond_required
                    ? tender.bid_bond_amount
                      ? `${formatAmount(tender.bid_bond_amount, tender.bid_bond_currency)} ${tender.bid_bond_currency}`
                      : "Required (amount not set)"
                    : "Not required"}
                </Field>
              </div>
              {tender?.notes && <Field label="Notes">{<p className="whitespace-pre-wrap">{tender.notes}</p>}</Field>}

              <div className="border-t border-black/5 dark:border-white/10 pt-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide">Bid or no bid</div>
                  {canApprove && (
                    <button type="button" onClick={() => setDeciding(true)} className="text-sm text-accent dark:text-blue-300 hover:underline">
                      {tender && tender.decision !== "pending" ? "Change decision…" : "Decide…"}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className={`px-2 py-0.5 rounded-full text-xs ${CRM_BID_DECISION_BADGE[tender?.decision ?? "pending"]}`}>
                    {CRM_BID_DECISION_LABELS[tender?.decision ?? "pending"]}
                  </span>
                  {summary && (
                    <span className="text-xs tabular-nums">
                      Score {summary.total} / 20 · {summary.suggestion}
                    </span>
                  )}
                </div>
                {tender && tender.decision !== "pending" && (
                  <p className="text-xs text-black/50 dark:text-white/50">
                    By {tender.decided_by_name ?? "a removed account"}
                    {tender.decided_at ? `, ${formatMuscatDateTime(new Date(tender.decided_at))}` : ""}
                    {tender.decision_note ? `: ${tender.decision_note}` : ""}
                  </p>
                )}
                {!canApprove && (tender?.decision ?? "pending") === "pending" && (
                  <p className="text-xs text-black/50 dark:text-white/50">
                    Someone who can approve in Sales (Admin-level by default) makes this decision.
                  </p>
                )}
              </div>
            </>
          )}
        </HudFrame>
      </div>

      <CrmQuotesCard
        opportunity={{ id: o.id, name: o.name, currency: o.currency, stage: o.stage }}
        quotes={quotes}
        items={quoteItems}
        today={today}
        canEdit={canEdit}
      />

      <CrmCommissionsCard
        deal={{
          id: o.id,
          name: o.name,
          value: o.value,
          currency: o.currency,
          stage: o.stage,
          customerId: o.customer_id,
          country: customer.country,
          orgType: customer.orgType,
        }}
        commissions={commissions}
        partners={partners}
        today={today}
        canEdit={canEdit}
        canApprove={canApprove}
      />

      <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5 mt-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide">Activities about it ({activities.length})</h2>
          <Link href={customerHref} className="text-sm text-accent dark:text-blue-300 hover:underline">
            Log one on the customer&apos;s page →
          </Link>
        </div>
        {activities.length === 0 ? (
          <p className="text-sm text-black/50 dark:text-white/50">None logged about this opportunity yet.</p>
        ) : (
          <ul className="divide-y divide-black/5 dark:divide-white/10">
            {activities.map((a) => (
              <li key={a.id} className="py-2 text-sm">
                <span className="text-xs font-semibold uppercase tracking-wide text-black/60 dark:text-white/60">
                  {CRM_ACTIVITY_KIND_LABELS[a.kind]}
                </span>{" "}
                <span className="text-xs text-black/50 dark:text-white/50">· {formatMuscatDateTime(new Date(a.happened_at))}</span>
                <div>{a.subject}</div>
                {a.next_step && <div className="text-xs text-black/60 dark:text-white/60">Next step: {a.next_step}</div>}
              </li>
            ))}
          </ul>
        )}
      </HudFrame>

      <AnimatePresence>
        {editing && (
          <CrmOpportunityFormModal
            opportunity={o}
            customer={{ id: o.customer_id, name: o.customer_name }}
            owners={owners}
            onClose={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              router.refresh("Opportunity saved");
            }}
            onDeleted={() => router.push(customerHref, "Opportunity deleted", "neutral")}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {editingTender && (
          <CrmTenderFormModal
            opportunityId={o.id}
            tender={tender}
            onClose={() => setEditingTender(false)}
            onSaved={() => {
              setEditingTender(false);
              router.refresh("Tender details saved");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deciding && (
          <CrmBidDecisionModal
            opportunityId={o.id}
            opportunityName={o.name}
            isOpen={isOpen}
            tender={tender}
            onClose={() => setDeciding(false)}
            onSaved={(d) => {
              setDeciding(false);
              router.refresh(d === "no_bid" ? "No bid: opportunity closed as Lost" : "Decision saved");
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
