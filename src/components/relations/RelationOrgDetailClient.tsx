"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import { Star } from "lucide-react";
import PageHeader from "@/components/hud/PageHeader";
import { HudFrame } from "@/components/hud/HudFrame";
import ConfirmModal from "@/components/ConfirmModal";
import { useAppRouter } from "@/components/useAppRouter";
import RelationOrgFormModal from "@/components/relations/RelationOrgFormModal";
import RelationContactFormModal from "@/components/relations/RelationContactFormModal";
import InteractionsCard, { followUpDateLabel } from "@/components/relations/InteractionsCard";
import type { InteractionRow } from "@/lib/relationInteractions";
import OrgRoundsCard from "@/components/relations/OrgRoundsCard";
import type { RoundEntryRow } from "@/lib/fundingRounds";
import RequestsList from "@/components/relations/RequestsList";
import ObligationsCard from "@/components/relations/ObligationsCard";
import type { RequestRow } from "@/lib/governmentRequests";
import type { ObligationRow } from "@/lib/relationObligations";
import type { OwnerOption, RelationContactRow, RelationOrgRow } from "@/lib/relations";
import {
  RELATION_KIND_LABELS,
  RELATION_KIND_SEGMENT,
  RELATION_PRIORITY_CLASS,
  RELATION_PRIORITY_LABELS,
  RELATION_STATUS_BADGE_CLASS,
  RELATION_STATUS_HINTS,
  RELATION_STATUS_LABELS,
  FOLLOW_UP_STATE_CLASS,
  FOLLOW_UP_STATE_LABELS,
  followUpState,
  relationTypeLabel,
  websiteHref,
} from "@/lib/relationsDisplay";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide">{label}</div>
      <div className="text-sm break-words">{children}</div>
    </div>
  );
}

const DASH = <span className="text-black/40 dark:text-white/40">—</span>;

// " and the 2 people and the 5 logged entries … under it", or "".
function deleteAlso(people: number, entries: number, rounds: number, requests: number, obligations: number): string {
  const parts = [
    requests > 0 ? (requests === 1 ? "the request" : `the ${requests} requests`) : null,
    obligations > 0 ? (obligations === 1 ? "the obligation" : `the ${obligations} obligations`) : null,
    people > 0 ? (people === 1 ? "the person" : `the ${people} people`) : null,
    entries > 0 ? (entries === 1 ? "the logged entry" : `the ${entries} logged entries`) : null,
    rounds > 0 ? (rounds === 1 ? "its place in a funding round" : `its places in ${rounds} funding rounds`) : null,
  ].filter(Boolean);
  return parts.length > 0 ? ` and ${parts.join(" and ")} under it` : "";
}

// One investor or government body in Investor & Government Relations
// (0.5.100): its profile and the people we deal with there.
export default function RelationOrgDetailClient({
  org,
  contacts,
  interactions,
  roundEntries,
  capStake = null,
  requests,
  obligations,
  owners,
  canEdit,
  isAdmin,
  myId,
  today,
}: {
  org: RelationOrgRow;
  contacts: RelationContactRow[];
  interactions: InteractionRow[];
  // 0.5.102: an investor's funding rounds (null for a government body).
  roundEntries: RoundEntryRow[] | null;
  // 0.5.125: an investor's stake on the cap table (null: holds nothing).
  capStake?: { issuedPct: number; fdPct: number } | null;
  // 0.5.103: a government body's requests (null for an investor), and what
  // we owe either kind.
  requests: RequestRow[] | null;
  obligations: ObligationRow[];
  owners: OwnerOption[];
  canEdit: boolean;
  isAdmin: boolean;
  myId: number;
  // Muscat's today, "YYYY-MM-DD", from the server
  today: string;
}) {
  const router = useAppRouter();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<"accounting" | "delete" | null>(null);
  const [addingContact, setAddingContact] = useState(false);
  const [editingContact, setEditingContact] = useState<RelationContactRow | null>(null);
  const [deletingContact, setDeletingContact] = useState<RelationContactRow | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const kindLabel = RELATION_KIND_LABELS[org.kind];
  const thing = kindLabel.toLowerCase();
  const listHref = `/relations?tab=${RELATION_KIND_SEGMENT[org.kind]}`;
  const site = websiteHref(org.website);
  const canDelete = canEdit && (!org.in_accounting || isAdmin);
  const nextState = org.next_follow_up_on ? followUpState(org.next_follow_up_on, false, today) : null;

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
    if (await run(`/api/relations/orgs/${org.id}/accounting`, "POST", "Couldn't send it to Accounting")) {
      setConfirm(null);
      router.refresh("Sent to Accounting");
    }
  }

  async function deleteOrg() {
    if (await run(`/api/relations/orgs/${org.id}`, "DELETE", `Couldn't delete this ${thing}`)) {
      setConfirm(null);
      router.push(listHref, `${kindLabel} deleted`, "neutral");
    }
  }

  async function deleteContact() {
    if (!deletingContact) return;
    if (await run(`/api/relations/contacts/${deletingContact.id}`, "DELETE", "Couldn't remove this person")) {
      setDeletingContact(null);
      router.refresh("Person removed", "neutral");
    }
  }

  return (
    <div>
      <Link href={listHref} className="text-xs text-accent dark:text-blue-300 hover:underline">
        ← {org.kind === "investor" ? "Investors" : "Government bodies"}
      </Link>
      <PageHeader label={kindLabel.toUpperCase()} title={org.name} className="mt-2">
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
        <span
          className={`px-2 py-0.5 rounded-full text-xs ${RELATION_STATUS_BADGE_CLASS[org.status]}`}
          title={RELATION_STATUS_HINTS[org.status]}
        >
          {RELATION_STATUS_LABELS[org.status]}
        </span>
        <span className={`text-xs ${RELATION_PRIORITY_CLASS[org.priority]}`}>{RELATION_PRIORITY_LABELS[org.priority]} priority</span>
        <span className="text-xs text-black/50 dark:text-white/50">
          · {org.owner_name ? `Owner: ${org.owner_name}` : "No owner yet"}
        </span>
        {org.type && <span className="text-xs text-black/50 dark:text-white/50">· {relationTypeLabel(org.kind, org.type)}</span>}
        {org.next_follow_up_on && nextState && (
          <span className={`px-2 py-0.5 rounded-full text-xs ${FOLLOW_UP_STATE_CLASS[nextState]}`}>
            Next follow-up: {FOLLOW_UP_STATE_LABELS[nextState].toLowerCase()} · {followUpDateLabel(org.next_follow_up_on)}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <HudFrame
          corners="tl-br"
          className="lg:col-span-2 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold uppercase tracking-wide">Profile</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Website">
              {site ? (
                <a href={site} target="_blank" rel="noopener noreferrer" className="text-accent dark:text-blue-300 hover:underline">
                  {org.website}
                </a>
              ) : (
                org.website || DASH
              )}
            </Field>
            <Field label="Email">
              {org.email ? (
                <a href={`mailto:${org.email}`} className="text-accent dark:text-blue-300 hover:underline">
                  {org.email}
                </a>
              ) : (
                DASH
              )}
            </Field>
            <Field label="Phone">{org.phone || DASH}</Field>
            <Field label="Location">{org.location || DASH}</Field>
            <Field label="How we met">{org.source || DASH}</Field>
            <Field label="NDA signed on">{org.nda_signed_on ?? <span className="text-black/40 dark:text-white/40">Not signed</span>}</Field>
          </div>
          <Field label="Notes">
            {org.notes ? <p className="whitespace-pre-wrap">{org.notes}</p> : DASH}
          </Field>

          <div className="border-t border-black/5 dark:border-white/10 pt-4">
            <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide">Accounting</div>
            {org.in_accounting ? (
              <p className="text-sm mt-1">
                In Accounting: it can record {org.kind === "investor" ? "investments" : "support"} against this {thing}. It sees
                the name and type only, nothing else on this page.
              </p>
            ) : (
              <div className="mt-1 space-y-2">
                <p className="text-sm">
                  Not in Accounting: Accounting staff don&apos;t see this {thing}. Send it there once there&apos;s money to
                  record.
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
                    <div className="text-sm font-medium flex items-center gap-1.5">
                      {c.is_primary && <Star size={13} className="text-amber-500 fill-amber-500 shrink-0" aria-label="Main contact" />}
                      {c.name}
                      {c.title && <span className="font-normal text-black/50 dark:text-white/50">· {c.title}</span>}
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

      {roundEntries && <OrgRoundsCard entries={roundEntries} capStake={capStake} />}
      {requests && (
        <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5 mt-4">
          <RequestsList requests={requests} owners={owners} canEdit={canEdit} org={{ id: org.id, name: org.name }} embedded />
        </HudFrame>
      )}
      <ObligationsCard
        orgId={org.id}
        obligations={obligations}
        owners={owners}
        canEdit={canEdit}
        today={today}
        tieOptions={[
          ...(requests ?? []).map((r) => ({ value: `r:${r.id}`, label: `Request: ${r.title}` })),
          ...(roundEntries ?? []).map((e) => ({ value: `f:${e.id}`, label: `${e.round_name} round` })),
        ]}
      />

      <InteractionsCard
        orgId={org.id}
        orgName={org.name}
        interactions={interactions}
        contacts={contacts}
        staff={owners}
        myId={myId}
        today={today}
        canEdit={canEdit}
      />

      <AnimatePresence>
        {editing && (
          <RelationOrgFormModal
            kind={org.kind}
            org={org}
            owners={owners}
            onClose={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              router.refresh(`${kindLabel} saved`);
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {(addingContact || editingContact) && (
          <RelationContactFormModal
            orgId={org.id}
            orgName={org.name}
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
            message={`Send "${org.name}" to Accounting? Accounting staff will see its name and type, and can record ${
              org.kind === "investor" ? "investments" : "support"
            } against it. Its status, people and notes stay here, where they can't see them.`}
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
            title={`Delete ${thing}`}
            message={`Delete "${org.name}"${deleteAlso(contacts.length, interactions.length, roundEntries?.length ?? 0, requests?.length ?? 0, obligations.length)}?${org.in_accounting ? " It's in Accounting too: it's deleted there as well, and refused while any money is recorded against it." : ""}`}
            confirmLabel="Delete"
            loading={working}
            error={error}
            onConfirm={deleteOrg}
            onCancel={() => setConfirm(null)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deletingContact && (
          <ConfirmModal
            title="Remove person"
            message={`Remove ${deletingContact.name} from ${org.name}?`}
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
