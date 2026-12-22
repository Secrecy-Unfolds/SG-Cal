"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import { Star } from "lucide-react";
import PageHeader from "@/components/hud/PageHeader";
import { HudFrame } from "@/components/hud/HudFrame";
import ConfirmModal from "@/components/ConfirmModal";
import { useAppRouter } from "@/components/useAppRouter";
import CrmAccountFormModal from "@/components/sales/CrmAccountFormModal";
import CrmContactFormModal from "@/components/sales/CrmContactFormModal";
import CrmOpportunitiesCard from "@/components/sales/CrmOpportunitiesCard";
import CrmActivitiesCard from "@/components/sales/CrmActivitiesCard";
import CrmProfileCard from "@/components/sales/CrmProfileCard";
import CrmPartnerCard from "@/components/sales/CrmPartnerCard";
import type { CrmCommissionRow, CrmPartnerRow } from "@/lib/crmPartners";
import type { CrmAssetRow, CrmNeedRow } from "@/lib/crmProfile";
import type { CrmActivityRow } from "@/lib/crmActivities";
import type { CrmAccountRow, CrmContactRow, CrmOpportunityRow, CrmOwnerOption } from "@/lib/crm";
import { CRM_DECISION_ROLE_LABELS, CRM_ORG_TYPE_LABELS, CRM_STATUS_BADGE, CRM_STATUS_LABELS } from "@/lib/crmDisplay";
import { websiteHref } from "@/lib/relationsDisplay";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide">{label}</div>
      <div className="text-sm break-words">{children}</div>
    </div>
  );
}

const DASH = <span className="text-black/40 dark:text-white/40">—</span>;

// " and the 2 people and the 3 opportunities under it", or "".
function deleteAlso(people: number, opportunities: number, activities: number, assets: number, needs: number, partnerDeals: number | null): string {
  const parts = [
    people > 0 ? (people === 1 ? "the person" : `the ${people} people`) : null,
    opportunities > 0 ? (opportunities === 1 ? "the opportunity" : `the ${opportunities} opportunities`) : null,
    activities > 0 ? (activities === 1 ? "the logged entry" : `the ${activities} logged entries`) : null,
    // 0.5.120: its fleet and needs.
    assets > 0 ? (assets === 1 ? "the asset" : `the ${assets} assets`) : null,
    needs > 0 ? (needs === 1 ? "the need" : `the ${needs} needs`) : null,
    // 0.5.124: a partner's agreement, and its place on other customers' deals.
    partnerDeals === null
      ? null
      : partnerDeals > 0
        ? `its partner agreement (it comes off the ${partnerDeals === 1 ? "deal" : `${partnerDeals} deals`} it's on)`
        : "its partner agreement",
  ].filter(Boolean);
  return parts.length > 0 ? ` and ${parts.join(" and ")} under it` : "";
}

// One customer or prospect in Sales (0.5.113, Customer Relations part 1):
// its profile, whether Accounting has it, and the people there.
export default function CrmAccountDetailClient({
  account,
  contacts,
  opportunities,
  activities,
  assets,
  needs,
  partner,
  partnerCommissions,
  today,
  owners,
  canEdit,
  canApprove,
  myId,
}: {
  account: CrmAccountRow;
  contacts: CrmContactRow[];
  // 0.5.114: its opportunities.
  opportunities: CrmOpportunityRow[];
  // 0.5.115: its activities, and Muscat's today ("YYYY-MM-DD").
  activities: CrmActivityRow[];
  // 0.5.120: its fleet and assets, and its mission needs.
  assets: CrmAssetRow[];
  needs: CrmNeedRow[];
  // 0.5.124: a partner's agreement and the deals it's on.
  partner: CrmPartnerRow | null;
  partnerCommissions: CrmCommissionRow[];
  today: string;
  owners: CrmOwnerOption[];
  canEdit: boolean;
  canApprove: boolean;
  myId: number;
}) {
  const router = useAppRouter();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<"accounting" | "delete" | null>(null);
  const [addingContact, setAddingContact] = useState(false);
  const [editingContact, setEditingContact] = useState<CrmContactRow | null>(null);
  const [deletingContact, setDeletingContact] = useState<CrmContactRow | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listHref = "/sales?tab=customers";
  const site = websiteHref(account.website);
  // Sales deletes only a prospect Accounting hasn't got, with no orders or invoices.
  const canDelete = canEdit && !account.in_accounting && account.order_count === 0 && account.invoice_count === 0;

  async function run(url: string, method: "POST" | "DELETE", fallback: string): Promise<boolean> {
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(url, { method });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? fallback);
        return false;
      }
      return true;
    } catch {
      setError("Network error — check your connection and try again.");
      return false;
    } finally {
      setWorking(false);
    }
  }

  async function sendToAccounting() {
    if (await run(`/api/crm/accounts/${account.id}/accounting`, "POST", "Couldn't send it to Accounting")) {
      setConfirm(null);
      router.refresh("Sent to Accounting");
    }
  }

  async function deleteAccount() {
    if (await run(`/api/crm/accounts/${account.id}`, "DELETE", "Couldn't delete this customer")) {
      setConfirm(null);
      router.push(listHref, "Customer deleted", "neutral");
    }
  }

  async function deleteContact() {
    if (!deletingContact) return;
    if (await run(`/api/crm/contacts/${deletingContact.id}`, "DELETE", "Couldn't remove this person")) {
      setDeletingContact(null);
      router.refresh("Person removed", "neutral");
    }
  }

  return (
    <div>
      <Link href={listHref} className="text-xs text-accent dark:text-blue-300 hover:underline">
        ← Customers
      </Link>
      <PageHeader label={CRM_ORG_TYPE_LABELS[account.org_type].toUpperCase()} title={account.name} className="mt-2">
        {canEdit && (
          <div className="flex gap-2 shrink-0">
            {canDelete && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setConfirm("delete");
                }}
                className="px-3 py-2 text-sm text-red-600 dark:text-red-400 hover:underline"
              >
                Delete
              </button>
            )}
            <span className="btn-glow inline-block">
              <button type="button" onClick={() => setEditing(true)} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
                Edit
              </button>
            </span>
          </div>
        )}
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2 mb-5 text-sm">
        <span className={`px-2 py-0.5 rounded-full text-xs ${CRM_STATUS_BADGE[account.status]}`}>{CRM_STATUS_LABELS[account.status]}</span>
        <span className="text-xs text-black/50 dark:text-white/50">
          · {account.owner_name ? `Owner: ${account.owner_name}` : "No owner yet"}
        </span>
        {account.country && <span className="text-xs text-black/50 dark:text-white/50">· {account.country}</span>}
        <span className="text-xs text-black/50 dark:text-white/50">
          · {account.order_count} sales order{account.order_count === 1 ? "" : "s"}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <HudFrame
          corners="tl-br"
          className="lg:col-span-2 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold uppercase tracking-wide">Details</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Website">
              {site ? (
                <a href={site} target="_blank" rel="noopener noreferrer" className="text-accent dark:text-blue-300 hover:underline">
                  {account.website}
                </a>
              ) : (
                account.website || DASH
              )}
            </Field>
            <Field label="Email">
              {account.email ? (
                <a href={`mailto:${account.email}`} className="text-accent dark:text-blue-300 hover:underline">
                  {account.email}
                </a>
              ) : (
                DASH
              )}
            </Field>
            <Field label="Phone">{account.phone || DASH}</Field>
            <Field label="Contact line">{account.contact || DASH}</Field>
            <Field label="Address">{account.address || DASH}</Field>
            <Field label="VAT number">{account.vatin || DASH}</Field>
          </div>
          <Field label="Notes">{account.notes ? <p className="whitespace-pre-wrap">{account.notes}</p> : DASH}</Field>

          <div className="border-t border-black/5 dark:border-white/10 pt-4">
            <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide">Accounting</div>
            {account.in_accounting ? (
              <p className="text-sm mt-1">
                In Accounting: it can be invoiced. Accounting sees the name, contact line, email, address and VAT number only,
                nothing else on this page.
              </p>
            ) : (
              <div className="mt-1 space-y-2">
                <p className="text-sm">
                  Not in Accounting: Accounting staff don&apos;t see it. It goes there when you send it, or when its first sales
                  order is confirmed.
                </p>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setConfirm("accounting");
                    }}
                    className="text-sm text-accent dark:text-blue-300 hover:underline"
                  >
                    Send to Accounting…
                  </button>
                )}
              </div>
            )}
          </div>
        </HudFrame>

        <HudFrame
          corners="tl-br"
          className="lg:col-span-3 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5"
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide">People ({contacts.length})</h2>
            {canEdit && (
              <button type="button" onClick={() => setAddingContact(true)} className="text-sm text-accent dark:text-blue-300 hover:underline">
                + Add a person
              </button>
            )}
          </div>
          {contacts.length === 0 ? (
            <p className="text-sm text-black/50 dark:text-white/50">No one added yet.</p>
          ) : (
            <ul className="divide-y divide-black/5 dark:divide-white/10">
              {contacts.map((c) => (
                <li key={c.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium flex flex-wrap items-center gap-1.5">
                      {c.is_primary && <Star size={13} className="text-amber-500 fill-amber-500 shrink-0" aria-label="Main contact" />}
                      {c.name}
                      {c.title && <span className="font-normal text-black/50 dark:text-white/50">· {c.title}</span>}
                      <span className="text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 bg-black/5 dark:bg-white/10 text-black/60 dark:text-white/60">
                        {CRM_DECISION_ROLE_LABELS[c.decision_role]}
                      </span>
                    </div>
                    <div className="text-xs text-black/60 dark:text-white/60 flex flex-wrap gap-x-3">
                      {c.email && (
                        <a href={`mailto:${c.email}`} className="text-accent dark:text-blue-300 hover:underline">
                          {c.email}
                        </a>
                      )}
                      {c.phone && <span>{c.phone}</span>}
                    </div>
                    {c.notes && <p className="text-xs text-black/50 dark:text-white/50 mt-1 whitespace-pre-wrap">{c.notes}</p>}
                  </div>
                  {canEdit && (
                    <div className="shrink-0 flex gap-3">
                      <button type="button" onClick={() => setEditingContact(c)} className="text-xs text-accent hover:underline">
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setDeletingContact(c);
                        }}
                        className="text-xs text-red-600 dark:text-red-400 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </HudFrame>
      </div>

      {(account.org_type === "partner" || partner) && (
        <CrmPartnerCard
          customer={{ id: account.id, name: account.name }}
          partner={partner}
          commissions={partnerCommissions}
          today={today}
          canEdit={canEdit}
          canApprove={canApprove}
        />
      )}

      <CrmProfileCard account={account} assets={assets} needs={needs} opportunities={opportunities} today={today} canEdit={canEdit} />

      <CrmOpportunitiesCard
        customer={{ id: account.id, name: account.name }}
        opportunities={opportunities}
        owners={owners}
        canEdit={canEdit}
        myId={myId}
      />

      <CrmActivitiesCard
        customer={{ id: account.id, name: account.name }}
        activities={activities}
        contacts={contacts}
        opportunities={opportunities}
        staff={owners}
        myId={myId}
        today={today}
        canEdit={canEdit}
      />

      <AnimatePresence>
        {editing && (
          <CrmAccountFormModal
            account={account}
            owners={owners}
            onClose={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              router.refresh("Customer saved");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {(addingContact || editingContact) && (
          <CrmContactFormModal
            customerId={account.id}
            customerName={account.name}
            contact={editingContact ?? undefined}
            isFirst={contacts.length === 0}
            onClose={() => {
              setAddingContact(false);
              setEditingContact(null);
            }}
            onSaved={() => {
              const wasEdit = editingContact !== null;
              setAddingContact(false);
              setEditingContact(null);
              router.refresh(wasEdit ? "Person saved" : "Person added");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {confirm === "accounting" && (
          <ConfirmModal
            title="Send to Accounting"
            message={`Send "${account.name}" to Accounting? Accounting staff will see its name, contact line, email, address and VAT number, and can invoice it. Its status, people and notes stay here.${
              account.status === "prospect" ? " It becomes a customer here too." : ""
            }`}
            confirmLabel="Send to Accounting"
            danger={false}
            loading={working}
            error={error}
            onConfirm={sendToAccounting}
            onCancel={() => setConfirm(null)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {confirm === "delete" && (
          <ConfirmModal
            title="Delete customer"
            message={`Delete "${account.name}"${deleteAlso(contacts.length, opportunities.length, activities.length, assets.length, needs.length, partner ? partnerCommissions.length : null)}? This can't be undone.`}
            confirmLabel="Delete"
            loading={working}
            error={error}
            onConfirm={deleteAccount}
            onCancel={() => setConfirm(null)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deletingContact && (
          <ConfirmModal
            title="Remove person"
            message={`Remove ${deletingContact.name} from ${account.name}?`}
            confirmLabel="Remove"
            loading={working}
            error={error}
            onConfirm={deleteContact}
            onCancel={() => setDeletingContact(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
