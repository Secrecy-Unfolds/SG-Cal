"use client";

import { useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/hud/PageHeader";
import { useAppRouter } from "@/components/useAppRouter";
import { followUpDateLabel } from "@/components/relations/InteractionsCard";
import type { FollowUpRow } from "@/lib/relationInteractions";
import type { ObligationRow } from "@/lib/relationObligations";
import {
  FOLLOW_UP_STATE_CLASS,
  FOLLOW_UP_STATE_LABELS,
  INTERACTION_KIND_LABELS,
  OBLIGATION_KIND_LABELS,
  RELATION_KIND_LABELS,
  followUpState,
  relationOrgHref,
  type FollowUpState,
  type RelationKind,
} from "@/lib/relationsDisplay";
import { formatMuscatDateOnly } from "@/lib/time";

const GROUPS: FollowUpState[] = ["overdue", "today", "soon", "later"];

type DueItem = {
  key: string;
  doneUrl: string;
  due: string;
  orgId: number;
  orgKind: RelationKind;
  orgName: string;
  tag: string;
  headline: string;
  from: string;
  forId: number | null;
  forName: string | null;
};

// Everything due in Investor & Government Relations: follow-ups from logged
// contact (0.5.101) and obligations, the reports, milestones and conditions
// we owe (0.5.103), by when they're due. "Mine": the ones I'm the person for
// (the same person the reminder emails go to).
export default function FollowUpsList({
  followUps,
  obligations,
  today,
  canEdit,
  myId,
}: {
  followUps: FollowUpRow[];
  obligations: ObligationRow[];
  today: string;
  canEdit: boolean;
  myId: number;
}) {
  const router = useAppRouter();
  const items: DueItem[] = [
    ...followUps.map((f) => ({
      key: `f${f.id}`,
      doneUrl: `/api/relations/interactions/${f.id}/follow-up`,
      due: f.follow_up_on,
      orgId: f.org_id,
      orgKind: f.org_kind,
      orgName: f.org_name,
      tag: "Follow-up",
      headline: f.next_step || `Follow up on “${f.subject}”`,
      from: `From: ${INTERACTION_KIND_LABELS[f.kind].toLowerCase()}, ${f.subject}, ${formatMuscatDateOnly(new Date(f.happened_at))}`,
      forId: f.for_user_id,
      forName: f.for_name,
    })),
    ...obligations
      .filter((b) => b.due_on !== null)
      .map((b) => ({
        key: `o${b.id}`,
        doneUrl: `/api/relations/obligations/${b.id}/done`,
        due: b.due_on as string,
        orgId: b.org_id,
        orgKind: b.org_kind,
        orgName: b.org_name,
        tag: OBLIGATION_KIND_LABELS[b.kind],
        headline: b.title,
        from: b.request_title ? `For: ${b.request_title}` : b.round_name ? `For: ${b.round_name} round` : "For the relationship",
        forId: b.for_user_id,
        forName: b.for_name,
      })),
  ].sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.orgName.localeCompare(b.orgName)));

  const mineCount = items.filter((i) => i.forId === myId).length;
  const [mine, setMine] = useState(mineCount > 0);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const shown = mine ? items.filter((i) => i.forId === myId) : items;
  const grouped = GROUPS.map((g) => ({ state: g, rows: shown.filter((i) => followUpState(i.due, false, today) === g) })).filter((g) => g.rows.length > 0);

  async function markDone(item: DueItem) {
    setBusyKey(item.key);
    setError(null);
    try {
      const res = await fetch(item.doneUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: true }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't mark it done");
        return;
      }
      router.refresh(`${item.tag} done`);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div>
      <PageHeader label="INVESTOR & GOVERNMENT RELATIONS" title={`Follow-ups (${shown.length})`}>
        <div className="flex rounded-full border border-black/10 dark:border-white/10 p-0.5 text-xs shrink-0" role="group" aria-label="Whose">
          {[
            { value: true, label: `Mine (${mineCount})` },
            { value: false, label: `Everyone (${items.length})` },
          ].map((o) => (
            <button
              key={o.label}
              type="button"
              aria-pressed={mine === o.value}
              onClick={() => setMine(o.value)}
              className={`px-3 py-1 rounded-full ${mine === o.value ? "bg-accent/15 text-accent dark:text-blue-300" : "text-black/60 dark:text-white/60"}`}
            >
              {o.label}
            </button>
          ))}
        </div>
      </PageHeader>
      <p className="text-xs text-black/50 dark:text-white/50 mb-4">
        Follow-ups from logged contact, and reports, milestones and conditions we owe. Each is for its owner (else the relationship owner),
        who gets an email the morning it&apos;s due (and, for what we owe, a week before).
      </p>
      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}

      {grouped.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">{mine ? "Nothing open for you." : "Nothing open."}</p>
      ) : (
        <div className="space-y-5">
          {grouped.map((g) => (
            <section key={g.state}>
              <h2 className="text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-2">
                {FOLLOW_UP_STATE_LABELS[g.state]} ({g.rows.length})
              </h2>
              <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
                <table className="w-full text-sm">
                  <tbody>
                    {g.rows.map((i) => (
                      <tr key={i.key} className="border-t first:border-t-0 border-black/5 dark:border-white/10 align-top">
                        <td className="px-4 py-3 whitespace-nowrap w-0">
                          <span className={`px-2 py-0.5 rounded-full text-xs ${FOLLOW_UP_STATE_CLASS[g.state]}`}>{followUpDateLabel(i.due)}</span>
                        </td>
                        <td className="px-4 py-3">
                          <Link href={relationOrgHref(i.orgKind, i.orgId)} className="font-medium text-accent dark:text-blue-300 hover:underline">
                            {i.orgName}
                          </Link>
                          <span className="text-xs text-black/40 dark:text-white/40"> · {RELATION_KIND_LABELS[i.orgKind]}</span>
                          <div>
                            <span className="text-xs uppercase tracking-wide text-black/40 dark:text-white/40 mr-1.5">{i.tag}</span>
                            {i.headline}
                          </div>
                          <div className="text-xs text-black/40 dark:text-white/40">{i.from}</div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-black/60 dark:text-white/60">{i.forName ?? "No one"}</td>
                        {canEdit && (
                          <td className="px-4 py-3 text-right w-0">
                            <button
                              type="button"
                              disabled={busyKey === i.key}
                              onClick={() => markDone(i)}
                              className="text-xs text-accent dark:text-blue-300 hover:underline disabled:opacity-50 whitespace-nowrap"
                            >
                              Mark done
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
