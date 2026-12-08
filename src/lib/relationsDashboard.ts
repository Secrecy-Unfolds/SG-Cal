// Investor & Government Relations, part 5 (0.5.104, docs/erp-v6-roadmap.md,
// item 7): the module's dashboard. Everything it shows is the module's own
// data, under the module's access (lib/relationsRoute.ts), so the page is
// gated the same way as the rest of /relations.
import { query } from "@/lib/db";
import { countRelationOrgsByStatus } from "@/lib/relations";
import { listEntryAmounts, listRounds, type RoundRow } from "@/lib/fundingRounds";
import { listOpenFollowUps, type FollowUpRow } from "@/lib/relationInteractions";
import { listOpenObligations, type ObligationRow } from "@/lib/relationObligations";
import type { InteractionKind, RelationKind, RelationStatus, RequestStage, RoundStage } from "@/lib/relationsDisplay";

// An amount in one currency; several currencies are listed, never added.
export type CurrencyTotal = { currency: string; total: number };

export type StageCount<S extends string> = { stage: S; count: number; amounts: CurrencyTotal[] };

export type RecentContact = {
  id: number;
  org_id: number;
  org_kind: RelationKind;
  org_name: string;
  kind: InteractionKind;
  subject: string;
  happened_at: Date;
  logged_by: string | null;
};

export type RelationsDashboardData = {
  investorCounts: Partial<Record<RelationStatus, number>>;
  governmentCounts: Partial<Record<RelationStatus, number>>;
  // Planned and open rounds, with every entry's amounts for their totals.
  rounds: RoundRow[];
  roundEntries: { round_id: number; stage: RoundStage; expected_amount: string | null; committed_amount: string | null }[];
  // Investors in planned and open rounds, by stage (expected amounts for the
  // stages still being worked, committed for committed and invested).
  pipeline: StageCount<RoundStage>[];
  // Requests by stage (requested amounts while open, approved once approved,
  // received once received).
  requests: StageCount<RequestStage>[];
  // Money the module's links show as received: investments linked to round
  // places, and support records linked to requests.
  receivedInvestment: CurrencyTotal[];
  receivedSupport: CurrencyTotal[];
  followUps: FollowUpRow[];
  obligations: ObligationRow[];
  recent: RecentContact[];
};

function totals(rows: { key: string; currency: string; total: string | number }[]): Map<string, CurrencyTotal[]> {
  const out = new Map<string, CurrencyTotal[]>();
  for (const r of rows) {
    const list = out.get(r.key) ?? [];
    list.push({ currency: r.currency, total: Number(r.total) });
    out.set(r.key, list);
  }
  return out;
}

export async function getRelationsDashboard(): Promise<RelationsDashboardData> {
  const [investorCounts, governmentCounts, allRounds, entries, pipelineRows, pipelineAmounts, requestRows, requestAmounts, invRows, supRows, followUps, obligations, recent] =
    await Promise.all([
      countRelationOrgsByStatus("investor"),
      countRelationOrgsByStatus("government"),
      listRounds(),
      listEntryAmounts(),
      query<{ stage: RoundStage; n: number }>(
        `SELECT ri.stage, COUNT(*)::int AS n FROM round_investors ri JOIN funding_rounds r ON r.id = ri.round_id
         WHERE r.status IN ('planned', 'open') GROUP BY ri.stage`
      ),
      query<{ key: string; currency: string; total: string }>(
        `SELECT ri.stage AS key, r.currency,
                SUM(CASE WHEN ri.stage IN ('committed', 'invested') THEN ri.committed_amount ELSE ri.expected_amount END) AS total
         FROM round_investors ri JOIN funding_rounds r ON r.id = ri.round_id
         WHERE r.status IN ('planned', 'open')
         GROUP BY ri.stage, r.currency
         HAVING SUM(CASE WHEN ri.stage IN ('committed', 'invested') THEN ri.committed_amount ELSE ri.expected_amount END) IS NOT NULL`
      ),
      query<{ stage: RequestStage; n: number }>(`SELECT stage, COUNT(*)::int AS n FROM government_requests GROUP BY stage`),
      query<{ key: string; currency: string; total: string }>(
        `SELECT g.stage AS key, COALESCE(gs.currency, g.currency) AS currency,
                SUM(CASE WHEN g.stage = 'received' THEN gs.amount WHEN g.stage = 'approved' THEN g.amount_approved
                         WHEN g.stage = 'rejected' THEN NULL ELSE g.amount_requested END) AS total
         FROM government_requests g LEFT JOIN government_support gs ON gs.id = g.support_id
         GROUP BY g.stage, COALESCE(gs.currency, g.currency)
         HAVING SUM(CASE WHEN g.stage = 'received' THEN gs.amount WHEN g.stage = 'approved' THEN g.amount_approved
                         WHEN g.stage = 'rejected' THEN NULL ELSE g.amount_requested END) IS NOT NULL`
      ),
      query<{ currency: string; total: string }>(
        `SELECT i.currency, SUM(i.amount) AS total FROM round_investors ri JOIN investments i ON i.id = ri.investment_id GROUP BY i.currency ORDER BY i.currency`
      ),
      query<{ currency: string; total: string }>(
        `SELECT gs.currency, SUM(gs.amount) AS total FROM government_requests g JOIN government_support gs ON gs.id = g.support_id GROUP BY gs.currency ORDER BY gs.currency`
      ),
      listOpenFollowUps(),
      listOpenObligations(),
      query<RecentContact>(
        `SELECT x.id, x.org_id, CASE WHEN o.investor_id IS NOT NULL THEN 'investor' ELSE 'government' END AS org_kind,
                COALESCE(inv.name, s.name) AS org_name, x.kind, x.subject, x.happened_at,
                COALESCE(NULLIF(u.name, ''), u.username) AS logged_by
         FROM relation_interactions x
         JOIN relation_orgs o ON o.id = x.org_id
         LEFT JOIN investors inv ON inv.id = o.investor_id
         LEFT JOIN government_supporters s ON s.id = o.supporter_id
         LEFT JOIN users u ON u.id = x.created_by
         WHERE x.happened_at <= now()
         ORDER BY x.happened_at DESC, x.id DESC LIMIT 8`
      ),
    ]);

  const pAmounts = totals(pipelineAmounts.rows);
  const rAmounts = totals(requestAmounts.rows);
  const live = allRounds.filter((r) => r.status === "planned" || r.status === "open");
  const liveIds = new Set(live.map((r) => r.id));
  return {
    investorCounts,
    governmentCounts,
    rounds: live,
    roundEntries: entries.filter((e) => liveIds.has(e.round_id)),
    pipeline: pipelineRows.rows.map((r) => ({ stage: r.stage, count: r.n, amounts: pAmounts.get(r.stage) ?? [] })),
    requests: requestRows.rows.map((r) => ({ stage: r.stage, count: r.n, amounts: rAmounts.get(r.stage) ?? [] })),
    receivedInvestment: invRows.rows.map((r) => ({ currency: r.currency, total: Number(r.total) })),
    receivedSupport: supRows.rows.map((r) => ({ currency: r.currency, total: Number(r.total) })),
    followUps,
    obligations,
    recent: recent.rows,
  };
}
