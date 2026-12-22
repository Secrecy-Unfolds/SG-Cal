"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/hud/PageHeader";
import SegmentedToggle from "@/components/plans/SegmentedToggle";
import CrmCommissionActions from "@/components/sales/CrmCommissionActions";
import type { CrmCommissionRow, CrmPartnerListRow } from "@/lib/crmPartners";
import { CRM_STAGE_LABELS } from "@/lib/crmDisplay";
import { crmYearBefore } from "@/lib/crmDashboard";
import {
  CRM_COMMISSION_STATUS_BADGE,
  CRM_COMMISSION_STATUS_LABELS,
  CRM_DD_DECISION_BADGE,
  CRM_DD_DECISION_SHORT,
  CRM_PARTNER_KIND_LABELS,
  addTo,
  agreementTiming,
  commissionAmount,
  commissionStatus,
  commissionSummary,
  daysUntil,
  termsLabel,
  type CommissionMoney,
  type CrmCommissionStatus,
} from "@/lib/crmPartnersDisplay";
import { formatGroupedAmount } from "@/lib/moneyPrecision";
import { formatDateOnly } from "@/lib/procurementDisplay";

const DASH = <span className="text-black/40 dark:text-white/40">—</span>;

// OMR first, then the others by code; never added across currencies.
function moneyLines(m: CommissionMoney): string[] {
  return Object.keys(m)
    .sort((a, b) => (a === "OMR" ? -1 : b === "OMR" ? 1 : a.localeCompare(b)))
    .map((c) => `${formatGroupedAmount(m[c], c)} ${c}`);
}

function Lines({ m }: { m: CommissionMoney }) {
  const list = moneyLines(m);
  if (list.length === 0) return DASH;
  return (
    <>
      {list.map((l) => (
        <div key={l}>{l}</div>
      ))}
    </>
  );
}

function agreementText(p: NonNullable<CrmPartnerListRow["partner"]>, today: string): { text: string; tone: string } {
  const t = agreementTiming(p, today);
  if (t === "ended") return { text: `Ended ${formatDateOnly(p.ends_on)}`, tone: "text-red-700 dark:text-red-300" };
  if (t === "ending" && p.ends_on) {
    const d = daysUntil(p.ends_on, today);
    return { text: d === 0 ? "Ends today" : `Ends in ${d} day${d === 1 ? "" : "s"}`, tone: "text-amber-700 dark:text-amber-300" };
  }
  if (t === "not_started") return { text: `Starts ${formatDateOnly(p.starts_on)}`, tone: "" };
  if (t === "open_ended") return { text: "No end date", tone: "text-black/50 dark:text-white/50" };
  return { text: `To ${formatDateOnly(p.ends_on)}`, tone: "" };
}

type View = "partners" | "commission";
type Filter = "to_approve" | "to_pay" | "expected" | "paid" | "all";
const FILTER_STATUSES: Record<Exclude<Filter, "all">, CrmCommissionStatus[]> = {
  to_approve: ["earned", "due"],
  to_pay: ["approved"],
  expected: ["expected"],
  paid: ["paid"],
};

// Sales → Partners (0.5.124, Customer Relations item 11): every partner with
// its agreement and due diligence, and every commission, with what's to
// approve and to pay.
export default function CrmPartnersClient({
  partners,
  commissions,
  today,
  canEdit,
  canApprove,
}: {
  partners: CrmPartnerListRow[];
  commissions: CrmCommissionRow[];
  today: string;
  canEdit: boolean;
  canApprove: boolean;
}) {
  const [view, setView] = useState<View>("partners");
  const since = crmYearBefore(today);
  const summary = useMemo(() => commissionSummary(commissions, since), [commissions, since]);
  const [filter, setFilter] = useState<Filter>(summary.toApprove.count > 0 ? "to_approve" : summary.toPay.count > 0 ? "to_pay" : "all");

  // Per partner: deals open and in all, what's owed (to approve and to
  // pay) and what was paid in the last 12 months.
  const perPartner = useMemo(() => {
    const out = new Map<number, { open: number; all: number; owed: CommissionMoney; paid: CommissionMoney }>();
    for (const c of commissions) {
      const t = out.get(c.partner_id) ?? { open: 0, all: 0, owed: {}, paid: {} };
      t.all += 1;
      if (c.stage !== "won" && c.stage !== "lost") t.open += 1;
      const status = commissionStatus(c);
      const { amount, currency } = commissionAmount(c, { value: c.value, currency: c.deal_currency });
      if (status === "earned" || status === "due" || status === "approved") addTo(t.owed, currency, amount);
      if (status === "paid" && c.paid_on && c.paid_on >= since) addTo(t.paid, currency, amount);
      out.set(c.partner_id, t);
    }
    return out;
  }, [commissions, since]);

  const rows = filter === "all" ? commissions : commissions.filter((c) => FILTER_STATUSES[filter].includes(commissionStatus(c)));
  const count = (f: Exclude<Filter, "all">) => commissions.filter((c) => FILTER_STATUSES[f].includes(commissionStatus(c))).length;
  const withAgreement = partners.filter((p) => p.partner).length;

  return (
    <div>
      <PageHeader label="SALES" title={`Partners (${partners.length})`}>
        <Link href="/reports?report=crm_commission" className="text-xs text-accent dark:text-blue-300 hover:underline shrink-0">
          Export →
        </Link>
      </PageHeader>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        {[
          { label: `To approve (${summary.toApprove.count})`, m: summary.toApprove.money, note: summary.toApprove.due > 0 ? `${summary.toApprove.due} with the customer paid` : "Earned on Won deals" },
          { label: `Approved, to pay (${summary.toPay.count})`, m: summary.toPay.money, note: "Waiting for Accounting" },
          { label: `Expected (${summary.expected.count})`, m: summary.expected.money, note: "On open deals, if won" },
          { label: `Paid, 12 months (${summary.paidSince.count})`, m: summary.paidSince.money, note: `Since ${formatDateOnly(since)}` },
        ].map((t) => (
          <div key={t.label} className="rounded-xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-4">
            <div className="text-xs uppercase tracking-wide text-black/50 dark:text-white/50">{t.label}</div>
            <div className="text-sm font-semibold tabular-nums mt-1">
              <Lines m={t.m} />
            </div>
            <div className="text-xs text-black/40 dark:text-white/40 mt-1">{t.note}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <SegmentedToggle
          value={view}
          onChange={setView}
          options={[
            { value: "partners", label: `Partners (${partners.length})` },
            { value: "commission", label: `Commission (${commissions.length})` },
          ]}
        />
        {view === "commission" && (
          <SegmentedToggle
            value={filter}
            onChange={setFilter}
            options={[
              { value: "to_approve", label: `To approve (${count("to_approve")})` },
              { value: "to_pay", label: `To pay (${count("to_pay")})` },
              { value: "expected", label: `Expected (${count("expected")})` },
              { value: "paid", label: `Paid (${count("paid")})` },
              { value: "all", label: "All" },
            ]}
          />
        )}
      </div>

      {view === "partners" ? (
        <>
          <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                <tr>
                  <th className="px-4 py-3">Partner</th>
                  <th className="px-4 py-3">Territory</th>
                  <th className="px-4 py-3">Usual commission</th>
                  <th className="px-4 py-3">Agreement</th>
                  <th className="px-4 py-3">Due diligence</th>
                  <th className="px-4 py-3 text-right">Deals</th>
                  <th className="px-4 py-3 text-right">Owed</th>
                  <th className="px-4 py-3 text-right">Paid, 12 months</th>
                </tr>
              </thead>
              <tbody>
                {partners.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                      No partners yet. Add a customer of type Partner under Customers, then set up its agreement on its page.
                    </td>
                  </tr>
                )}
                {partners.map((row) => {
                  const p = row.partner;
                  const t = perPartner.get(row.customer_id);
                  const agreement = p ? agreementText(p, today) : null;
                  return (
                    <tr key={row.customer_id} className="border-t border-black/5 dark:border-white/10 align-top">
                      <td className="px-4 py-3">
                        <Link href={`/sales/customers/${row.customer_id}`} className="font-medium text-accent dark:text-blue-300 hover:underline">
                          {row.name}
                        </Link>
                        <div className="text-xs text-black/50 dark:text-white/50">
                          {p ? CRM_PARTNER_KIND_LABELS[p.kind] : "No agreement yet"}
                          {p?.exclusive ? " · Exclusive" : ""}
                          {row.owner_name ? ` · ${row.owner_name}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3">{p && p.territories.length > 0 ? p.territories.join(", ") : row.country || DASH}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {!p
                          ? DASH
                          : p.commission_basis === "fixed" && p.commission_amount
                            ? `${formatGroupedAmount(p.commission_amount, p.commission_currency)} ${p.commission_currency} fee`
                            : termsLabel({ basis: p.commission_basis, percent: p.commission_percent }).replace(" of the deal's value", "")}
                      </td>
                      <td className={`px-4 py-3 whitespace-nowrap ${agreement?.tone ?? ""}`}>{agreement ? agreement.text : DASH}</td>
                      <td className="px-4 py-3">
                        {p ? (
                          <span className={`px-2 py-0.5 rounded-full text-xs whitespace-nowrap ${CRM_DD_DECISION_BADGE[p.dd_decision]}`}>
                            {CRM_DD_DECISION_SHORT[p.dd_decision]}
                          </span>
                        ) : (
                          DASH
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{t ? `${t.open} open · ${t.all}` : "0"}</td>
                      <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                        <Lines m={t?.owed ?? {}} />
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                        <Lines m={t?.paid ?? {}} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {partners.length > withAgreement && (
            <p className="text-xs text-black/50 dark:text-white/50 mt-2">
              {partners.length - withAgreement} without an agreement can&apos;t go on deals until one is set up and its due diligence approved.
            </p>
          )}
        </>
      ) : (
        <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
              <tr>
                <th className="px-4 py-3">Partner</th>
                <th className="px-4 py-3">Deal</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Details</th>
                {(canEdit || canApprove) && <th className="px-4 py-3" />}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={canEdit || canApprove ? 6 : 5} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                    {commissions.length === 0 ? "No partner is on a deal yet. Add one from a deal's page (Partners and commission)." : "None here."}
                  </td>
                </tr>
              )}
              {rows.map((c) => {
                const status = commissionStatus(c);
                const { amount, currency } = commissionAmount(c, { value: c.value, currency: c.deal_currency });
                return (
                  <tr key={c.id} className="border-t border-black/5 dark:border-white/10 align-top">
                    <td className="px-4 py-3">
                      <Link href={`/sales/customers/${c.partner_id}`} className="text-accent dark:text-blue-300 hover:underline">
                        {c.partner_name}
                      </Link>
                      <div className="text-xs text-black/50 dark:text-white/50">{CRM_PARTNER_KIND_LABELS[c.partner_kind]}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/sales/opportunities/${c.opportunity_id}`} className="text-accent dark:text-blue-300 hover:underline">
                        {c.opportunity_name}
                      </Link>
                      <div className="text-xs text-black/50 dark:text-white/50">
                        {c.customer_name} · {CRM_STAGE_LABELS[c.stage]}
                        {c.closed_on && c.stage === "won" ? ` ${formatDateOnly(c.closed_on)}` : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs whitespace-nowrap ${CRM_COMMISSION_STATUS_BADGE[status]}`}>
                        {CRM_COMMISSION_STATUS_LABELS[status]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                      {status === "lost" ? DASH : `${formatGroupedAmount(amount, currency)} ${currency}`}
                      <div className="text-xs text-black/40 dark:text-white/40">{c.approved_at ? "approved" : termsLabel(c).replace(" of the deal's value", "")}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-black/60 dark:text-white/60">
                      {c.customer_paid && <div>Customer paid us</div>}
                      {c.approved_at && <div>Approved by {c.approved_by_name ?? "a removed account"}</div>}
                      {c.paid_on && (
                        <div>
                          Paid {formatDateOnly(c.paid_on)}
                          {c.paid_reference ? `, ref. ${c.paid_reference}` : ""}
                        </div>
                      )}
                    </td>
                    {(canEdit || canApprove) && (
                      <td className="px-4 py-3">
                        <CrmCommissionActions commission={c} today={today} canEdit={canEdit} canApprove={canApprove} />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
