"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import { HudFrame } from "@/components/hud/HudFrame";
import ConfirmModal from "@/components/ConfirmModal";
import { useAppRouter } from "@/components/useAppRouter";
import CrmPartnerFormModal from "@/components/sales/CrmPartnerFormModal";
import CrmDueDiligenceModal from "@/components/sales/CrmDueDiligenceModal";
import CrmPartnerDecisionModal from "@/components/sales/CrmPartnerDecisionModal";
import type { CrmCommissionRow, CrmPartnerRow } from "@/lib/crmPartners";
import { CRM_ORG_TYPE_LABELS, CRM_STAGE_LABELS } from "@/lib/crmDisplay";
import {
  CRM_COMMISSION_STATUS_BADGE,
  CRM_COMMISSION_STATUS_LABELS,
  CRM_DD_CHECKS,
  CRM_DD_DECISION_BADGE,
  CRM_DD_DECISION_LABELS,
  CRM_PARTNER_KIND_LABELS,
  agreementTiming,
  commissionAmount,
  commissionStatus,
  daysUntil,
  termsLabel,
} from "@/lib/crmPartnersDisplay";
import { formatGroupedAmount } from "@/lib/moneyPrecision";
import { formatDateOnly } from "@/lib/procurementDisplay";
import { formatMuscatDateTime } from "@/lib/time";

const DASH = <span className="text-black/40 dark:text-white/40">—</span>;
const label = "text-xs text-black/40 dark:text-white/40 uppercase tracking-wide";

function Field({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className={label}>{title}</div>
      <div className="text-sm break-words">{children}</div>
    </div>
  );
}

// "Ends in 45 days" (amber within 60), "Ended 3 Jan 2027" (red), "Starts …".
function TimingBadge({ partner, today }: { partner: CrmPartnerRow; today: string }) {
  const t = agreementTiming(partner, today);
  if (t === "ended") {
    return <span className="px-2 py-0.5 rounded-full text-xs bg-red-500/10 text-red-700 dark:text-red-300">Ended {formatDateOnly(partner.ends_on)}</span>;
  }
  if (t === "ending" && partner.ends_on) {
    const d = daysUntil(partner.ends_on, today);
    return (
      <span className="px-2 py-0.5 rounded-full text-xs bg-amber-500/10 text-amber-700 dark:text-amber-300">
        {d === 0 ? "Ends today" : `Ends in ${d} day${d === 1 ? "" : "s"}`}
      </span>
    );
  }
  if (t === "not_started") {
    return <span className="px-2 py-0.5 rounded-full text-xs bg-black/5 dark:bg-white/10">Starts {formatDateOnly(partner.starts_on)}</span>;
  }
  return null;
}

type Modal = "agreement" | "checks" | "decide" | "remove" | null;

// A partner's agreement, its due diligence and the deals it's on (0.5.124,
// Customer Relations item 11), on the customer page of a Partner.
export default function CrmPartnerCard({
  customer,
  partner,
  commissions,
  today,
  canEdit,
  canApprove,
}: {
  customer: { id: number; name: string };
  partner: CrmPartnerRow | null;
  commissions: CrmCommissionRow[];
  today: string;
  canEdit: boolean;
  canApprove: boolean;
}) {
  const router = useAppRouter();
  const [modal, setModal] = useState<Modal>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settled = commissions.filter((c) => c.approved_at).length;

  async function removeAgreement() {
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/accounts/${customer.id}/partner`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't remove the agreement");
        return;
      }
      setModal(null);
      router.refresh("Agreement removed", "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  const ticks = partner ? [partner.dd_background, partner.dd_no_officials, partner.dd_anti_bribery] : [];

  return (
    <HudFrame corners="tl-br" className="mt-4 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide">Partner agreement</h2>
        {canEdit && (
          <div className="flex gap-3">
            {partner && settled === 0 && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setModal("remove");
                }}
                className="text-sm text-red-600 dark:text-red-400 hover:underline"
              >
                Remove
              </button>
            )}
            <button type="button" onClick={() => setModal("agreement")} className="text-sm text-accent dark:text-blue-300 hover:underline">
              {partner ? "Edit" : "+ Set up the agreement"}
            </button>
          </div>
        )}
      </div>

      {!partner ? (
        <p className="text-sm text-black/50 dark:text-white/50">
          No agreement yet. Set one up (kind, territory, commission, dates) and get its due diligence approved before putting this partner on
          deals.
        </p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="lg:col-span-2 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded-full text-xs bg-black/5 dark:bg-white/10">{CRM_PARTNER_KIND_LABELS[partner.kind]}</span>
              <span className={`px-2 py-0.5 rounded-full text-xs ${CRM_DD_DECISION_BADGE[partner.dd_decision]}`}>
                {CRM_DD_DECISION_LABELS[partner.dd_decision]}
              </span>
              {partner.exclusive && <span className="px-2 py-0.5 rounded-full text-xs bg-sky-500/10 text-sky-700 dark:text-sky-300">Exclusive</span>}
              <TimingBadge partner={partner} today={today} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field title="Territory">
                {partner.territories.length === 0 ? (
                  DASH
                ) : (
                  <ul className="flex flex-wrap gap-1.5">
                    {partner.territories.map((t) => (
                      <li key={t} className="rounded-full bg-black/5 dark:bg-white/10 px-2.5 py-0.5 text-xs">
                        {t}
                      </li>
                    ))}
                  </ul>
                )}
              </Field>
              <Field title="Customer types">
                {partner.customer_types.length === 0 ? "Any" : partner.customer_types.map((t) => CRM_ORG_TYPE_LABELS[t]).join(", ")}
              </Field>
              <Field title="Usual commission">
                {partner.commission_basis === "fixed" && partner.commission_amount
                  ? `${formatGroupedAmount(partner.commission_amount, partner.commission_currency)} ${partner.commission_currency} fixed fee`
                  : `${termsLabel({ basis: partner.commission_basis, percent: partner.commission_percent })}, before VAT`}
              </Field>
              <Field title="Agreement">
                {partner.starts_on || partner.ends_on
                  ? `${partner.starts_on ? formatDateOnly(partner.starts_on) : "…"} to ${partner.ends_on ? formatDateOnly(partner.ends_on) : "no end date"}`
                  : DASH}
              </Field>
              <Field title="Agency registration no.">{partner.registration_no || DASH}</Field>
            </div>
            {partner.notes && (
              <Field title="Notes">
                <p className="whitespace-pre-wrap">{partner.notes}</p>
              </Field>
            )}
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-black/60 dark:text-white/60">Due diligence</h3>
              <div className="flex gap-3">
                {canEdit && (
                  <button type="button" onClick={() => setModal("checks")} className="text-xs text-accent dark:text-blue-300 hover:underline">
                    Edit checks
                  </button>
                )}
                {canApprove && (
                  <button type="button" onClick={() => setModal("decide")} className="text-xs text-accent dark:text-blue-300 hover:underline">
                    {partner.dd_decision === "pending" ? "Decide…" : "Change decision…"}
                  </button>
                )}
              </div>
            </div>
            <ul className="space-y-1 text-sm">
              {CRM_DD_CHECKS.map((c, i) => (
                <li key={c.key} className={ticks[i] ? "" : "text-black/50 dark:text-white/50"}>
                  <span aria-hidden>{ticks[i] ? "✓" : "○"}</span> {c.label}
                  <span className="sr-only">{ticks[i] ? " (done)" : " (not done)"}</span>
                </li>
              ))}
            </ul>
            {partner.dd_notes && <p className="text-xs text-black/60 dark:text-white/60 whitespace-pre-wrap">{partner.dd_notes}</p>}
            {partner.dd_decision !== "pending" && (
              <p className="text-xs text-black/50 dark:text-white/50">
                {partner.dd_decision === "approved" ? "Approved" : "Rejected"} by {partner.dd_decided_by_name ?? "a removed account"}
                {partner.dd_decided_at ? `, ${formatMuscatDateTime(new Date(partner.dd_decided_at))}` : ""}
                {partner.dd_decision_note ? `: ${partner.dd_decision_note}` : ""}
              </p>
            )}
            {partner.dd_decision === "pending" && !canApprove && (
              <p className="text-xs text-black/50 dark:text-white/50">Someone who can approve in Sales (Admin-level by default) decides.</p>
            )}
          </section>
        </div>
      )}

      {partner && (
        <div className="border-t border-black/5 dark:border-white/10 mt-5 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-black/60 dark:text-white/60 mb-2">Deals it&apos;s on ({commissions.length})</h3>
          {commissions.length === 0 ? (
            <p className="text-sm text-black/50 dark:text-white/50">None yet. Add it from a deal&apos;s page (Partners and commission).</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                  <tr>
                    <th className="py-2 pr-3">Deal</th>
                    <th className="py-2 px-3">Customer</th>
                    <th className="py-2 px-3">Stage</th>
                    <th className="py-2 px-3">Commission</th>
                    <th className="py-2 pl-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {commissions.map((c) => {
                    const status = commissionStatus(c);
                    const { amount, currency } = commissionAmount(c, { value: c.value, currency: c.deal_currency });
                    return (
                      <tr key={c.id} className="border-t border-black/5 dark:border-white/10 align-top">
                        <td className="py-2 pr-3">
                          <Link href={`/sales/opportunities/${c.opportunity_id}`} className="text-accent dark:text-blue-300 hover:underline">
                            {c.opportunity_name}
                          </Link>
                        </td>
                        <td className="py-2 px-3">{c.customer_name}</td>
                        <td className="py-2 px-3 whitespace-nowrap">{CRM_STAGE_LABELS[c.stage]}</td>
                        <td className="py-2 px-3">
                          <span className={`px-2 py-0.5 rounded-full text-xs whitespace-nowrap ${CRM_COMMISSION_STATUS_BADGE[status]}`}>
                            {CRM_COMMISSION_STATUS_LABELS[status]}
                          </span>
                        </td>
                        <td className="py-2 pl-3 text-right tabular-nums whitespace-nowrap">
                          {status === "lost" ? DASH : `${formatGroupedAmount(amount, currency)} ${currency}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <AnimatePresence>
        {modal === "agreement" && (
          <CrmPartnerFormModal
            customer={customer}
            partner={partner}
            onClose={() => setModal(null)}
            onSaved={() => {
              const wasNew = partner === null;
              setModal(null);
              router.refresh(wasNew ? "Agreement set up" : "Agreement saved");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {modal === "checks" && partner && (
          <CrmDueDiligenceModal
            partner={partner}
            onClose={() => setModal(null)}
            onSaved={(reopened) => {
              setModal(null);
              router.refresh(reopened ? "Checks saved: due diligence back to pending" : "Checks saved");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {modal === "decide" && partner && (
          <CrmPartnerDecisionModal
            partner={partner}
            onClose={() => setModal(null)}
            onSaved={(d) => {
              setModal(null);
              router.refresh(d === "approved" ? "Due diligence approved" : "Due diligence rejected", d === "approved" ? undefined : "neutral");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {modal === "remove" && partner && (
          <ConfirmModal
            title="Remove agreement"
            message={`Remove the partner agreement with ${customer.name}${
              commissions.length > 0
                ? `? It also comes off the ${commissions.length === 1 ? "deal" : `${commissions.length} deals`} it's on, with its commission there`
                : ""
            }? Its due diligence goes too. This can't be undone.`}
            confirmLabel="Remove"
            loading={working}
            error={error}
            onConfirm={removeAgreement}
            onCancel={() => setModal(null)}
          />
        )}
      </AnimatePresence>
    </HudFrame>
  );
}
