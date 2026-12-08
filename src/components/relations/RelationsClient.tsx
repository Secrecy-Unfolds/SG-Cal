"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { AnimatePresence } from "motion/react";
import PageHeader from "@/components/hud/PageHeader";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import { useAppRouter } from "@/components/useAppRouter";
import { useUrlTab } from "@/components/useUrlTab";
import RelationOrgFormModal from "@/components/relations/RelationOrgFormModal";
import ImportButton from "@/components/imports/ImportButton";
import FollowUpsList from "@/components/relations/FollowUpsList";
import RoundsList, { type EntryAmount } from "@/components/relations/RoundsList";
import type { RoundRow } from "@/lib/fundingRounds";
import RequestsList from "@/components/relations/RequestsList";
import type { RequestRow } from "@/lib/governmentRequests";
import type { ObligationRow } from "@/lib/relationObligations";
import { followUpDateLabel } from "@/components/relations/InteractionsCard";
import type { FollowUpRow } from "@/lib/relationInteractions";
import { formatMuscatDateOnly } from "@/lib/time";
import { RELATIONS_TABS } from "@/lib/moduleTabs";
import type { PaginatedResult } from "@/lib/pagination";
import type { OwnerOption, RelationOrgRow } from "@/lib/relations";
import {
  RELATION_PRIORITIES,
  RELATION_PRIORITY_CLASS,
  RELATION_PRIORITY_LABELS,
  RELATION_STATUSES,
  RELATION_STATUS_BADGE_CLASS,
  RELATION_STATUS_LABELS,
  FOLLOW_UP_STATE_CLASS,
  followUpState,
  relationOrgHref,
  relationTypeLabel,
  type RelationKind,
  type RelationStatus,
} from "@/lib/relationsDisplay";

const TAB_KEYS = RELATIONS_TABS.map((t) => t.key);
const TAB_KIND: Record<"investors" | "government", RelationKind> = { investors: "investor", government: "government" };

const inputClass =
  "rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

// Investor & Government Relations (0.5.100): investors and government
// bodies, a tab each (the sidebar's sections), with search and filters.
export default function RelationsClient({
  investors,
  government,
  investorCounts,
  governmentCounts,
  followUps,
  rounds,
  roundEntries,
  requests,
  obligations,
  today,
  owners,
  canEdit,
  myId,
}: {
  investors: PaginatedResult<RelationOrgRow>;
  government: PaginatedResult<RelationOrgRow>;
  investorCounts: Partial<Record<RelationStatus, number>>;
  governmentCounts: Partial<Record<RelationStatus, number>>;
  // 0.5.101: every open follow-up, and Muscat's today ("YYYY-MM-DD").
  followUps: FollowUpRow[];
  // 0.5.102: every funding round, and its entries' amounts for the totals.
  rounds: RoundRow[];
  roundEntries: EntryAmount[];
  // 0.5.103: every government request, and every open obligation.
  requests: RequestRow[];
  obligations: ObligationRow[];
  today: string;
  owners: OwnerOption[];
  canEdit: boolean;
  myId: number;
}) {
  const tab = useUrlTab(TAB_KEYS, "investors");
  if (tab === "followups") return <FollowUpsList followUps={followUps} obligations={obligations} today={today} canEdit={canEdit} myId={myId} />;
  if (tab === "requests") return <RequestsList requests={requests} owners={owners} canEdit={canEdit} />;
  if (tab === "rounds") return <RoundsList rounds={rounds} entries={roundEntries} canEdit={canEdit} />;
  const kind = TAB_KIND[tab];
  return (
    // Keyed by tab, so switching tabs starts with that tab's own filters.
    <OrgList
      key={tab}
      kind={kind}
      initial={kind === "investor" ? investors : government}
      counts={kind === "investor" ? investorCounts : governmentCounts}
      owners={owners}
      canEdit={canEdit}
      myId={myId}
      today={today}
    />
  );
}

function OrgList({
  kind,
  initial,
  counts,
  owners,
  canEdit,
  myId,
  today,
}: {
  kind: RelationKind;
  initial: PaginatedResult<RelationOrgRow>;
  counts: Partial<Record<RelationStatus, number>>;
  owners: OwnerOption[];
  canEdit: boolean;
  myId: number;
  today: string;
}) {
  const router = useAppRouter();
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [owner, setOwner] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const fetchPage = useCallback(
    async (page: number, pageSize: number) => {
      const params = new URLSearchParams({ kind, page: String(page), pageSize: String(pageSize) });
      if (search) params.set("search", search);
      if (status) params.set("status", status);
      if (priority) params.set("priority", priority);
      if (owner) params.set("owner", owner);
      const res = await fetch(`/api/relations/orgs?${params}`);
      if (!res.ok) throw new Error("fetch failed");
      const data = await res.json();
      return { rows: data.orgs as RelationOrgRow[], total: data.total as number };
    },
    [kind, search, status, priority, owner]
  );

  const filterKey = `${search}|${status}|${priority}|${owner}`;
  const { pageItems, page, setPage, totalPages, totalCount, loading, error } = useServerPagination(initial, fetchPage, {
    resetKey: filterKey,
  });
  const filtered = filterKey !== "|||";
  const allCount = RELATION_STATUSES.reduce((sum, s) => sum + (counts[s] ?? 0), 0);

  const title = kind === "investor" ? "Investors" : "Government bodies";
  const thing = kind === "investor" ? "investor" : "government body";

  return (
    <div>
      <PageHeader label="INVESTOR & GOVERNMENT RELATIONS" title={`${title} (${allCount})`}>
        {canEdit && (
          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
            {/* 0.5.105: the lists the team already keeps, in one go (and their people). */}
            <ImportButton type={kind === "investor" ? "relation_investors" : "relation_government"} />
            <ImportButton type="relation_contacts" label="Import people" />
            <span className="btn-glow inline-block">
              <button onClick={() => setCreating(true)} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
                + Add {thing}
              </button>
            </span>
          </div>
        )}
      </PageHeader>

      <div className="flex flex-wrap gap-2 mb-3">
        <StatusChip label="All" count={allCount} active={status === ""} onClick={() => setStatus("")} />
        {RELATION_STATUSES.map((s) => (
          <StatusChip
            key={s}
            label={RELATION_STATUS_LABELS[s]}
            count={counts[s] ?? 0}
            active={status === s}
            onClick={() => setStatus(status === s ? "" : s)}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/30 dark:text-white/30" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, person, location or how we met"
            aria-label={`Search ${title.toLowerCase()}`}
            className={`${inputClass} w-full pl-9`}
          />
        </div>
        <select className={inputClass} value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority">
          <option value="">Any priority</option>
          {RELATION_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {RELATION_PRIORITY_LABELS[p]} priority
            </option>
          ))}
        </select>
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

      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}

      <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Priority</th>
              <th className="px-4 py-3">Owner</th>
              <th className="px-4 py-3">Main contact</th>
              <th className="px-4 py-3">Last contact</th>
              <th className="px-4 py-3">Next follow-up</th>
            </tr>
          </thead>
          <tbody className={loading ? "opacity-60" : ""}>
            {pageItems.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                  {filtered ? "Nothing matches these filters." : `No ${title.toLowerCase()} yet.`}
                </td>
              </tr>
            )}
            {pageItems.map((o) => (
              <tr key={o.id} className="border-t border-black/5 dark:border-white/10 align-top">
                <td className="px-4 py-3">
                  <Link href={relationOrgHref(o.kind, o.id)} className="font-medium text-accent dark:text-blue-300 hover:underline">
                    {o.name}
                  </Link>
                  <div className="text-xs text-black/50 dark:text-white/50">
                    {[relationTypeLabel(o.kind, o.type), o.in_accounting ? "In Accounting" : null].filter(Boolean).join(" · ") || "—"}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs whitespace-nowrap ${RELATION_STATUS_BADGE_CLASS[o.status]}`}>
                    {RELATION_STATUS_LABELS[o.status]}
                  </span>
                </td>
                <td className={`px-4 py-3 ${RELATION_PRIORITY_CLASS[o.priority]}`}>{RELATION_PRIORITY_LABELS[o.priority]}</td>
                <td className="px-4 py-3">{o.owner_name ?? <span className="text-black/40 dark:text-white/40">No owner</span>}</td>
                <td className="px-4 py-3">
                  {o.primary_contact ?? <span className="text-black/40 dark:text-white/40">—</span>}
                  {o.contact_count > 1 && (
                    <span className="text-xs text-black/40 dark:text-white/40"> +{o.contact_count - 1}</span>
                  )}
                </td>
                <td className="px-4 py-3 text-black/60 dark:text-white/60 whitespace-nowrap">
                  {o.last_contact_at ? formatMuscatDateOnly(new Date(o.last_contact_at)) : "—"}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {o.next_follow_up_on ? (
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs ${FOLLOW_UP_STATE_CLASS[followUpState(o.next_follow_up_on, false, today)]}`}
                    >
                      {followUpDateLabel(o.next_follow_up_on)}
                    </span>
                  ) : (
                    <span className="text-black/40 dark:text-white/40">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />
      {filtered && totalCount > 0 && (
        <p className="text-xs text-black/40 dark:text-white/40 mt-2">
          {totalCount} match{totalCount === 1 ? "" : "es"}
        </p>
      )}

      <AnimatePresence>
        {creating && (
          <RelationOrgFormModal
            kind={kind}
            owners={owners}
            defaultOwnerId={myId}
            onClose={() => setCreating(false)}
            onSaved={(org) => {
              setCreating(false);
              // Straight to its page, to add the people we deal with there.
              router.push(relationOrgHref(org.kind, org.id), `${kind === "investor" ? "Investor" : "Government body"} added`);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function StatusChip({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`px-3 py-1 rounded-full text-xs border transition-colors ${
        active
          ? "border-accent bg-accent/10 text-accent dark:text-blue-300"
          : "border-black/10 dark:border-white/10 text-black/60 dark:text-white/60 hover:bg-black/[0.03] dark:hover:bg-white/5"
      }`}
    >
      {label} <span className="tabular-nums opacity-70">{count}</span>
    </button>
  );
}
