import Link from "next/link";
import { CalendarClock, FileText, HandCoins, Landmark } from "lucide-react";
import PageHeader from "@/components/hud/PageHeader";
import StatTile from "@/components/hud/StatTile";
import { HudFrame } from "@/components/hud/HudFrame";
import { TargetBar } from "@/components/relations/RoundsList";
import type { CurrencyTotal, RelationsDashboardData, StageCount } from "@/lib/relationsDashboard";
import {
  FOLLOW_UP_STATE_CLASS,
  FOLLOW_UP_STATE_LABELS,
  INTERACTION_KIND_LABELS,
  OBLIGATION_KIND_LABELS,
  OPEN_REQUEST_STAGES,
  REQUEST_STAGES,
  REQUEST_STAGE_LABELS,
  ROUND_STAGES,
  ROUND_STAGE_LABELS,
  ROUND_STATUS_BADGE_CLASS,
  ROUND_STATUS_LABELS,
  followUpState,
  groupedAmount,
  relationOrgHref,
  roundTotals,
  type RelationKind,
} from "@/lib/relationsDisplay";
import { formatMuscatDateOnly } from "@/lib/time";

// Several currencies are listed side by side, never added together.
function moneyLine(list: CurrencyTotal[]): string {
  return list.length === 0 ? "—" : list.map((t) => `${groupedAmount(t.total, t.currency)} ${t.currency}`).join(" · ");
}

function dueLabel(iso: string): string {
  return formatMuscatDateOnly(new Date(`${iso}T00:00:00+04:00`));
}

function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide">{title}</h2>
        {action}
      </div>
      {children}
    </HudFrame>
  );
}

// One stage per row, in the stages' own order: a single-hue bar for the
// count (thin, rounded at its end), and the count and amounts in text ink
// beside it, so the bars read as a table too. Hover a row for the same.
function StageBars<S extends string>({
  stages,
  labels,
  counts,
}: {
  stages: readonly S[];
  labels: Record<S, string>;
  counts: StageCount<S>[];
}) {
  const by = new Map(counts.map((c) => [c.stage, c]));
  const max = Math.max(1, ...counts.map((c) => c.count));
  return (
    <ul className="space-y-2" role="list">
      {stages.map((s) => {
        const c = by.get(s);
        const n = c?.count ?? 0;
        const money = c && c.amounts.length > 0 ? moneyLine(c.amounts) : null;
        return (
          <li key={s} className="grid grid-cols-[8.5rem_1fr] items-center gap-3 text-sm" title={`${labels[s]}: ${n}${money ? `, ${money}` : ""}`}>
            <span className="text-black/60 dark:text-white/60 truncate">{labels[s]}</span>
            <span className="flex items-center gap-2 min-w-0">
              <span className="h-2.5 rounded-r-[4px] bg-emerald-500 shrink-0" style={{ width: n === 0 ? 0 : `max(4px, ${(n / max) * 60}%)` }} aria-hidden />
              <span className="tabular-nums whitespace-nowrap">
                {n}
                {money && <span className="text-xs text-black/50 dark:text-white/50"> · {money}</span>}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

type Due = { key: string; due: string; orgId: number; orgKind: RelationKind; orgName: string; tag: string; headline: string };

// Investor & Government Relations dashboard (0.5.104): the overview for the
// team and leadership. Everything links through to where it's worked on.
export default function RelationsDashboardView({ data, today }: { data: RelationsDashboardData; today: string }) {
  const sum = (c: Partial<Record<string, number>>) => Object.values(c).reduce<number>((a, b) => a + (b ?? 0), 0);
  const openRequests = data.requests.filter((r) => OPEN_REQUEST_STAGES.includes(r.stage)).reduce((a, r) => a + r.count, 0);
  const due: Due[] = [
    ...data.followUps.map((f) => ({
      key: `f${f.id}`,
      due: f.follow_up_on,
      orgId: f.org_id,
      orgKind: f.org_kind,
      orgName: f.org_name,
      tag: "Follow-up",
      headline: f.next_step || f.subject,
    })),
    ...data.obligations
      .filter((b) => b.due_on !== null)
      .map((b) => ({ key: `o${b.id}`, due: b.due_on as string, orgId: b.org_id, orgKind: b.org_kind, orgName: b.org_name, tag: OBLIGATION_KIND_LABELS[b.kind], headline: b.title })),
  ].sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  const overdue = due.filter((d) => followUpState(d.due, false, today) === "overdue").length;
  const thisWeek = due.filter((d) => ["overdue", "today", "soon"].includes(followUpState(d.due, false, today)));

  return (
    <div>
      <PageHeader label="INVESTOR & GOVERNMENT RELATIONS" title="Dashboard" />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-3">
        <StatTile
          icon={HandCoins}
          value={sum(data.investorCounts)}
          label={`Investors · ${data.investorCounts.engaged ?? 0} in talks, ${data.investorCounts.active ?? 0} active`}
        />
        <StatTile
          icon={Landmark}
          value={sum(data.governmentCounts)}
          label={`Government · ${data.governmentCounts.engaged ?? 0} in talks, ${data.governmentCounts.active ?? 0} active`}
        />
        <StatTile icon={FileText} value={openRequests} label="Government requests still open" />
        <StatTile icon={CalendarClock} value={thisWeek.length} label={`Due within a week · ${overdue} overdue`} />
      </div>
      <p className="text-xs text-black/60 dark:text-white/60 mb-5">
        Received, as linked here: investment {moneyLine(data.receivedInvestment)} · government support {moneyLine(data.receivedSupport)}
      </p>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-4">
        <Panel
          title={`Rounds under way (${data.rounds.length})`}
          action={
            <Link href="/relations?tab=rounds" className="text-xs text-accent dark:text-blue-300 hover:underline">
              All rounds →
            </Link>
          }
        >
          {data.rounds.length === 0 ? (
            <p className="text-sm text-black/50 dark:text-white/50">No planned or open rounds.</p>
          ) : (
            <ul className="space-y-4">
              {data.rounds.map((r) => {
                const t = roundTotals(r, data.roundEntries.filter((e) => e.round_id === r.id));
                const target = Number(r.target_amount);
                return (
                  <li key={r.id}>
                    <div className="flex items-center justify-between gap-2 mb-1.5 text-sm">
                      <Link href={`/relations/rounds/${r.id}`} className="font-medium text-accent dark:text-blue-300 hover:underline truncate">
                        {r.name}
                      </Link>
                      <span className={`px-2 py-0.5 rounded-full text-xs shrink-0 ${ROUND_STATUS_BADGE_CLASS[r.status]}`}>{ROUND_STATUS_LABELS[r.status]}</span>
                    </div>
                    <TargetBar committed={t.committed} target={target} />
                    <div className="flex flex-wrap justify-between gap-2 text-xs mt-1">
                      <span>
                        <span className="font-semibold tabular-nums">{groupedAmount(t.committed, r.currency)}</span>
                        <span className="text-black/50 dark:text-white/50">
                          {" "}
                          of {groupedAmount(target, r.currency)} {r.currency} committed ({target > 0 ? Math.round((t.committed / target) * 100) : 0}%)
                        </span>
                      </span>
                      <span className="text-black/50 dark:text-white/50">{groupedAmount(t.pipeline, r.currency)} still in the pipeline</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="Investor pipeline (rounds under way)">
          {data.pipeline.length === 0 ? (
            <p className="text-sm text-black/50 dark:text-white/50">No investors in a round under way.</p>
          ) : (
            <StageBars stages={ROUND_STAGES} labels={ROUND_STAGE_LABELS} counts={data.pipeline} />
          )}
        </Panel>

        <Panel
          title="Government requests"
          action={
            <Link href="/relations?tab=requests" className="text-xs text-accent dark:text-blue-300 hover:underline">
              All requests →
            </Link>
          }
        >
          {data.requests.length === 0 ? (
            <p className="text-sm text-black/50 dark:text-white/50">No requests yet.</p>
          ) : (
            <StageBars stages={REQUEST_STAGES} labels={REQUEST_STAGE_LABELS} counts={data.requests} />
          )}
        </Panel>

        <Panel
          title="Due within a week"
          action={
            <Link href="/relations?tab=followups" className="text-xs text-accent dark:text-blue-300 hover:underline">
              All follow-ups →
            </Link>
          }
        >
          {thisWeek.length === 0 ? (
            <p className="text-sm text-black/50 dark:text-white/50">Nothing due within a week.</p>
          ) : (
            <ul className="divide-y divide-black/5 dark:divide-white/10">
              {thisWeek.slice(0, 8).map((d) => {
                const state = followUpState(d.due, false, today);
                return (
                  <li key={d.key} className="py-2 flex items-start gap-3 text-sm">
                    <span className={`px-2 py-0.5 rounded-full text-xs whitespace-nowrap min-w-[6.5rem] text-center ${FOLLOW_UP_STATE_CLASS[state]}`} title={FOLLOW_UP_STATE_LABELS[state]}>
                      {dueLabel(d.due)}
                    </span>
                    <span className="min-w-0">
                      <Link href={relationOrgHref(d.orgKind, d.orgId)} className="font-medium text-accent dark:text-blue-300 hover:underline">
                        {d.orgName}
                      </Link>
                      <span className="block truncate">
                        <span className="text-xs uppercase tracking-wide text-black/40 dark:text-white/40 mr-1.5">{d.tag}</span>
                        {d.headline}
                      </span>
                    </span>
                  </li>
                );
              })}
              {thisWeek.length > 8 && <li className="pt-2 text-xs text-black/50 dark:text-white/50">and {thisWeek.length - 8} more</li>}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Latest contact">
        {data.recent.length === 0 ? (
          <p className="text-sm text-black/50 dark:text-white/50">Nothing logged yet.</p>
        ) : (
          <ul className="divide-y divide-black/5 dark:divide-white/10">
            {data.recent.map((x) => (
              <li key={x.id} className="py-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0">
                  <Link href={relationOrgHref(x.org_kind, x.org_id)} className="font-medium text-accent dark:text-blue-300 hover:underline">
                    {x.org_name}
                  </Link>
                  <span className="text-black/60 dark:text-white/60">
                    {" "}
                    · {INTERACTION_KIND_LABELS[x.kind]}: {x.subject}
                  </span>
                </span>
                <span className="text-xs text-black/40 dark:text-white/40 whitespace-nowrap">
                  {formatMuscatDateOnly(new Date(x.happened_at))}
                  {x.logged_by && ` · ${x.logged_by}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
