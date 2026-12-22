"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import { HudFrame } from "@/components/hud/HudFrame";
import ConfirmModal from "@/components/ConfirmModal";
import { useAppRouter } from "@/components/useAppRouter";
import CrmCommissionFormModal from "@/components/sales/CrmCommissionFormModal";
import CrmCommissionActions from "@/components/sales/CrmCommissionActions";
import type { CrmCommissionRow, CrmPartnerRow } from "@/lib/crmPartners";
import type { CrmOrgType, CrmStage } from "@/lib/crmDisplay";
import {
  CRM_COMMISSION_STATUS_BADGE,
  CRM_COMMISSION_STATUS_LABELS,
  CRM_PARTNER_KIND_LABELS,
  commissionAmount,
  commissionStatus,
  termsLabel,
} from "@/lib/crmPartnersDisplay";
import { formatGroupedAmount } from "@/lib/moneyPrecision";
import { formatDateOnly } from "@/lib/procurementDisplay";
import { formatMuscatDateTime } from "@/lib/time";

// The partners on a deal and their commission (0.5.124, Customer Relations
// item 11), on the opportunity's page.
export default function CrmCommissionsCard({
  deal,
  commissions,
  partners,
  today,
  canEdit,
  canApprove,
}: {
  deal: { id: number; name: string; value: string; currency: string; stage: CrmStage; customerId: number; country: string; orgType: CrmOrgType };
  commissions: CrmCommissionRow[];
  partners: CrmPartnerRow[];
  today: string;
  canEdit: boolean;
  canApprove: boolean;
}) {
  const router = useAppRouter();
  const [form, setForm] = useState<CrmCommissionRow | "new" | null>(null);
  const [removing, setRemoving] = useState<CrmCommissionRow | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (!removing) return;
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/commissions/${removing.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't remove the partner");
        return;
      }
      setRemoving(null);
      router.refresh("Partner taken off the deal", "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5 mt-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide">Partners and commission ({commissions.length})</h2>
        {canEdit && deal.stage !== "lost" && (
          <button type="button" onClick={() => setForm("new")} className="text-sm text-accent dark:text-blue-300 hover:underline">
            + Add a partner
          </button>
        )}
      </div>
      {commissions.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">
          No agent or referral partner on this deal.{" "}
          {deal.stage === "lost" ? "" : "Add one if a partner brought it to us or works it with us."}
        </p>
      ) : (
        <ul className="divide-y divide-black/5 dark:divide-white/10">
          {commissions.map((c) => {
            const status = commissionStatus(c);
            const { amount, currency } = commissionAmount(c, { value: c.value, currency: c.deal_currency });
            return (
              <li key={c.id} className="py-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-sm font-medium flex flex-wrap items-center gap-1.5">
                    <Link href={`/sales/customers/${c.partner_id}`} className="text-accent dark:text-blue-300 hover:underline">
                      {c.partner_name}
                    </Link>
                    <span className="font-normal text-black/50 dark:text-white/50">· {CRM_PARTNER_KIND_LABELS[c.partner_kind]}</span>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-normal ${CRM_COMMISSION_STATUS_BADGE[status]}`}>
                      {CRM_COMMISSION_STATUS_LABELS[status]}
                    </span>
                  </div>
                  <div className="text-sm tabular-nums">
                    {status === "lost" ? (
                      <span className="text-black/50 dark:text-white/50">{termsLabel(c)}: nothing owed</span>
                    ) : (
                      <>
                        {formatGroupedAmount(amount, currency)} {currency}
                        <span className="text-xs text-black/50 dark:text-white/50">
                          {" "}
                          · {c.approved_at ? "approved amount" : termsLabel(c)}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-xs text-black/50 dark:text-white/50 space-y-0.5">
                    {c.customer_paid && <div>Customer paid us{c.customer_paid_on ? ` (ticked ${formatDateOnly(c.customer_paid_on)})` : ""}</div>}
                    {c.approved_at && (
                      <div>
                        Approved by {c.approved_by_name ?? "a removed account"}, {formatMuscatDateTime(new Date(c.approved_at))}
                      </div>
                    )}
                    {c.paid_on && (
                      <div>
                        Paid {formatDateOnly(c.paid_on)}
                        {c.paid_reference ? `, ref. ${c.paid_reference}` : ""} (recorded by {c.paid_by_name ?? "a removed account"})
                      </div>
                    )}
                    {c.notes && <div className="whitespace-pre-wrap">{c.notes}</div>}
                  </div>
                </div>
                <div className="shrink-0 flex flex-col items-end gap-1">
                  {canEdit && !c.approved_at && (
                    <div className="flex gap-3">
                      <button type="button" onClick={() => setForm(c)} className="text-xs text-accent hover:underline">
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setRemoving(c);
                        }}
                        className="text-xs text-red-600 dark:text-red-400 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                  <CrmCommissionActions commission={c} today={today} canEdit={canEdit} canApprove={canApprove} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {commissions.some((c) => commissionStatus(c) === "earned" || commissionStatus(c) === "due") && !canApprove && (
        <p className="text-xs text-black/50 dark:text-white/50 mt-2">Someone who can approve in Sales (Admin-level by default) approves a commission.</p>
      )}

      <AnimatePresence>
        {form && (
          <CrmCommissionFormModal
            deal={{
              id: deal.id,
              name: deal.name,
              value: deal.value,
              currency: deal.currency,
              customerId: deal.customerId,
              country: deal.country,
              orgType: deal.orgType,
            }}
            partners={partners}
            commission={form === "new" ? null : form}
            alreadyOn={commissions.map((c) => c.partner_id)}
            today={today}
            onClose={() => setForm(null)}
            onSaved={() => {
              const wasNew = form === "new";
              setForm(null);
              router.refresh(wasNew ? "Partner added to the deal" : "Commission terms saved");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {removing && (
          <ConfirmModal
            title="Take partner off the deal"
            message={`Take ${removing.partner_name} off "${deal.name}"? Its commission on this deal goes with it.`}
            confirmLabel="Remove"
            loading={working}
            error={error}
            onConfirm={remove}
            onCancel={() => setRemoving(null)}
          />
        )}
      </AnimatePresence>
    </HudFrame>
  );
}
