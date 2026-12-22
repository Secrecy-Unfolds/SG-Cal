"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import { HudFrame } from "@/components/hud/HudFrame";
import ConfirmModal from "@/components/ConfirmModal";
import { useAppRouter } from "@/components/useAppRouter";
import CrmProfileFormModal from "@/components/sales/CrmProfileFormModal";
import CrmAssetFormModal from "@/components/sales/CrmAssetFormModal";
import CrmNeedFormModal from "@/components/sales/CrmNeedFormModal";
import type { CrmAccountRow, CrmOpportunityRow } from "@/lib/crm";
import type { CrmAssetRow, CrmNeedRow } from "@/lib/crmProfile";
import { CRM_STAGE_LABELS } from "@/lib/crmDisplay";
import {
  CRM_ASSET_TYPE_LABELS,
  CRM_NEED_PRIORITY_BADGE,
  CRM_NEED_PRIORITY_LABELS,
  CRM_REPLACEMENT_YEARS,
  monthName,
  monthYearLabel,
  needToChase,
  nextBudgetWindow,
} from "@/lib/crmProfileDisplay";

const DASH = <span className="text-black/40 dark:text-white/40">—</span>;
const label = "text-xs text-black/40 dark:text-white/40 uppercase tracking-wide";

function SubHeading({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 mb-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-black/60 dark:text-white/60">{title}</h3>
      {action}
    </div>
  );
}

// "in 74 days", "tomorrow", "being prepared now".
function windowLine(prepMonth: number, today: string): string {
  const w = nextBudgetWindow(prepMonth, today);
  if (w.inProgress) return `Being prepared now (${monthYearLabel(w.start)})`;
  return `Next: ${monthYearLabel(w.start)}, in ${w.daysUntil} day${w.daysUntil === 1 ? "" : "s"}`;
}

type Deleting = { kind: "asset"; row: CrmAssetRow } | { kind: "need"; row: CrmNeedRow };

// The customer's profile, what to offer and when (0.5.120, Customer
// Relations item 8): their budget cycle and operating areas, their fleet and
// assets, and their mission needs.
export default function CrmProfileCard({
  account,
  assets,
  needs,
  opportunities,
  today,
  canEdit,
}: {
  account: CrmAccountRow;
  assets: CrmAssetRow[];
  needs: CrmNeedRow[];
  opportunities: CrmOpportunityRow[];
  today: string;
  canEdit: boolean;
}) {
  const router = useAppRouter();
  const [editingProfile, setEditingProfile] = useState(false);
  const [assetForm, setAssetForm] = useState<CrmAssetRow | "new" | null>(null);
  const [needForm, setNeedForm] = useState<CrmNeedRow | "new" | null>(null);
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const thisYear = Number(today.slice(0, 4));
  const customer = { id: account.id, name: account.name };

  async function remove() {
    if (!deleting) return;
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(deleting.kind === "asset" ? `/api/crm/assets/${deleting.row.id}` : `/api/crm/needs/${deleting.row.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't remove it");
        return;
      }
      const what = deleting.kind === "asset" ? "Asset removed" : "Need removed";
      setDeleting(null);
      router.refresh(what, "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  const action = (text: string, onClick: () => void) =>
    canEdit ? (
      <button type="button" onClick={onClick} className="text-sm text-accent dark:text-blue-300 hover:underline">
        {text}
      </button>
    ) : undefined;

  const rowButtons = (onEdit: () => void, onRemove: () => void) =>
    canEdit ? (
      <div className="flex gap-3 justify-end">
        <button type="button" onClick={onEdit} className="text-xs text-accent hover:underline">
          Edit
        </button>
        <button
          type="button"
          onClick={() => {
            setError(null);
            onRemove();
          }}
          className="text-xs text-red-600 dark:text-red-400 hover:underline"
        >
          Remove
        </button>
      </div>
    ) : null;

  return (
    <HudFrame corners="tl-br" className="mt-4 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide mb-4">Profile: what to offer and when</h2>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="space-y-3">
          <SubHeading title="Budget cycle and areas" action={action("Edit", () => setEditingProfile(true))} />
          <div className="grid grid-cols-3 gap-3">
            <div>
              <div className={label}>Fiscal year</div>
              <div className="text-sm">{monthName(account.fiscal_year_start_month) || DASH}</div>
            </div>
            <div>
              <div className={label}>Prepared</div>
              <div className="text-sm">{monthName(account.budget_prep_month) || DASH}</div>
            </div>
            <div>
              <div className={label}>Approved</div>
              <div className="text-sm">{monthName(account.budget_approval_month) || DASH}</div>
            </div>
          </div>
          {account.budget_prep_month !== null ? (
            <p className="text-sm">
              {windowLine(account.budget_prep_month, today)}
              <span className="block text-xs text-black/50 dark:text-white/50">
                {account.owner_name
                  ? `${account.owner_name} is emailed 8 weeks before it each year.`
                  : "No account owner, so no reminder is sent."}
              </span>
            </p>
          ) : (
            <p className="text-xs text-black/50 dark:text-white/50">Set the month they prepare their budget to be reminded in time.</p>
          )}
          {account.budget_notes && <p className="text-sm whitespace-pre-wrap">{account.budget_notes}</p>}
          <div>
            <div className={label}>Operating areas</div>
            {account.operating_areas.length === 0 ? (
              <div className="text-sm">{DASH}</div>
            ) : (
              <ul className="flex flex-wrap gap-1.5 mt-1">
                {account.operating_areas.map((a) => (
                  <li key={a} className="rounded-full bg-black/5 dark:bg-white/10 px-2.5 py-0.5 text-xs">
                    {a}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="lg:col-span-2 min-w-0">
          <SubHeading title={`Fleet and assets (${assets.length})`} action={action("+ Add an asset", () => setAssetForm("new"))} />
          {assets.length === 0 ? (
            <p className="text-sm text-black/50 dark:text-white/50">Nothing recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40 border-b border-black/5 dark:border-white/10">
                    <th className="py-2 pr-3 font-medium">Type</th>
                    <th className="py-2 pr-3 font-medium text-right">How many</th>
                    <th className="py-2 pr-3 font-medium">Maker</th>
                    <th className="py-2 pr-3 font-medium text-right">In service</th>
                    <th className="py-2 pr-3 font-medium text-right">Replace by</th>
                    {canEdit && <th className="py-2 font-medium sr-only">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/5 dark:divide-white/10">
                  {assets.map((a) => {
                    const due = a.replacement_year;
                    const overdue = due !== null && due < thisYear;
                    const soon = due !== null && !overdue && due <= thisYear + CRM_REPLACEMENT_YEARS;
                    return (
                      <tr key={a.id} className="align-top">
                        <td className="py-2 pr-3">
                          <div className="font-medium">{CRM_ASSET_TYPE_LABELS[a.asset_type]}</div>
                          {a.model && <div className="text-xs text-black/60 dark:text-white/60">{a.model}</div>}
                          {a.notes && <div className="text-xs text-black/50 dark:text-white/50 whitespace-pre-wrap">{a.notes}</div>}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">{a.quantity}</td>
                        <td className="py-2 pr-3">
                          {a.maker || (a.is_ours ? "" : DASH)}
                          {a.is_ours && (
                            <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 bg-green-500/15 text-green-700 dark:text-green-300">
                              Ours
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">{a.in_service_year ?? DASH}</td>
                        <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">
                          {due === null ? (
                            DASH
                          ) : (
                            <span className={overdue ? "text-red-600 dark:text-red-400 font-medium" : soon ? "text-amber-700 dark:text-amber-300 font-medium" : ""}>
                              {due}
                              {overdue ? " (overdue)" : soon ? " (soon)" : ""}
                            </span>
                          )}
                        </td>
                        {canEdit && (
                          <td className="py-2">
                            {rowButtons(
                              () => setAssetForm(a),
                              () => setDeleting({ kind: "asset", row: a })
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="mt-6 border-t border-black/5 dark:border-white/10 pt-4">
        <SubHeading title={`Mission needs (${needs.length})`} action={action("+ Add a need", () => setNeedForm("new"))} />
        {needs.length === 0 ? (
          <p className="text-sm text-black/50 dark:text-white/50">None recorded yet.</p>
        ) : (
          <ul className="divide-y divide-black/5 dark:divide-white/10">
            {needs.map((n) => (
              <li key={n.id} className="py-2.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium flex flex-wrap items-center gap-1.5">
                    <span className={`text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 ${CRM_NEED_PRIORITY_BADGE[n.priority]}`}>
                      {CRM_NEED_PRIORITY_LABELS[n.priority]}
                    </span>
                    {n.need}
                  </div>
                  <div className="text-xs mt-0.5">
                    {n.opportunity_id !== null && n.opportunity_name ? (
                      <>
                        <span className="text-black/50 dark:text-white/50">Answered by </span>
                        <Link href={`/sales/opportunities/${n.opportunity_id}`} className="text-accent dark:text-blue-300 hover:underline">
                          {n.opportunity_name}
                        </Link>
                        <span className="text-black/50 dark:text-white/50"> ({n.opportunity_stage ? CRM_STAGE_LABELS[n.opportunity_stage] : ""})</span>
                      </>
                    ) : null}
                    {needToChase(n) && (
                      <span className="text-red-600 dark:text-red-400 font-medium">
                        {n.opportunity_id !== null ? " · lost, nothing answers it now: to chase" : "No opportunity yet: to chase"}
                      </span>
                    )}
                  </div>
                  {n.notes && <p className="text-xs text-black/50 dark:text-white/50 mt-1 whitespace-pre-wrap">{n.notes}</p>}
                </div>
                <div className="shrink-0">
                  {rowButtons(
                    () => setNeedForm(n),
                    () => setDeleting({ kind: "need", row: n })
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AnimatePresence>
        {editingProfile && (
          <CrmProfileFormModal
            account={account}
            onClose={() => setEditingProfile(false)}
            onSaved={() => {
              setEditingProfile(false);
              router.refresh("Profile saved");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {assetForm && (
          <CrmAssetFormModal
            customerId={customer.id}
            customerName={customer.name}
            asset={assetForm === "new" ? undefined : assetForm}
            onClose={() => setAssetForm(null)}
            onSaved={() => {
              const wasEdit = assetForm !== "new";
              setAssetForm(null);
              router.refresh(wasEdit ? "Asset saved" : "Asset added");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {needForm && (
          <CrmNeedFormModal
            customerId={customer.id}
            customerName={customer.name}
            need={needForm === "new" ? undefined : needForm}
            opportunities={opportunities}
            onClose={() => setNeedForm(null)}
            onSaved={() => {
              const wasEdit = needForm !== "new";
              setNeedForm(null);
              router.refresh(wasEdit ? "Need saved" : "Need added");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deleting && (
          <ConfirmModal
            title={deleting.kind === "asset" ? "Remove asset" : "Remove need"}
            message={
              deleting.kind === "asset"
                ? `Remove ${CRM_ASSET_TYPE_LABELS[deleting.row.asset_type]}${deleting.row.model ? ` "${deleting.row.model}"` : ""} from ${customer.name}'s fleet?`
                : `Remove the need "${deleting.row.need}"?`
            }
            confirmLabel="Remove"
            loading={working}
            error={error}
            onConfirm={remove}
            onCancel={() => setDeleting(null)}
          />
        )}
      </AnimatePresence>
    </HudFrame>
  );
}
