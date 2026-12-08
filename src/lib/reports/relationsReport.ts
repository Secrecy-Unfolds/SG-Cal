import { canModule } from "@/lib/orgModules";
import { listRoundEntries, listRounds, type RoundEntryRow, type RoundRow } from "@/lib/fundingRounds";
import { listRequests } from "@/lib/governmentRequests";
import { listOpenFollowUps } from "@/lib/relationInteractions";
import { listOpenObligations } from "@/lib/relationObligations";
import { countRelationOrgsByStatus, listAllRelationOrgs } from "@/lib/relations";
import {
  OBLIGATION_KIND_LABELS,
  OPEN_REQUEST_STAGES,
  RELATION_KIND_LABELS,
  RELATION_PRIORITY_LABELS,
  RELATION_STATUS_LABELS,
  REQUEST_KIND_LABELS,
  REQUEST_STAGE_LABELS,
  ROUND_STAGE_LABELS,
  ROUND_STATUS_LABELS,
  ROUND_TYPE_LABELS,
  relationTypeLabel,
  roundTotals,
  stakePct,
  type RelationStatus,
} from "@/lib/relationsDisplay";
import { formatMoney } from "@/lib/procurementDisplay";
import { formatAmount } from "@/lib/moneyPrecision";
import { todayMuscat } from "@/lib/time";
import { oneOfParam, type ReportDefinition } from "@/lib/reports/context";
import type { ReportRow, ReportSection, ReportTable } from "@/lib/reports/types";

// Investor & Government Relations pipeline (0.5.109, docs/erp-v6-roadmap.md
// item 11; the user's "2"): the export for the CEO or a board meeting.
// The PDF: the headline figures, each round with its investors, the
// government requests, and what's due in the next 30 days. The CSV holds
// one of: the round places, the requests, or the organizations list.
// Access is the module's own (View on Investor & Government Relations), and
// every download is logged as data access by the Reports route.

const ROUND_SCOPES = ["live", "all"] as const;
type RoundScope = (typeof ROUND_SCOPES)[number];
const CSV_VIEWS = ["rounds", "requests", "organizations"] as const;
type CsvView = (typeof CSV_VIEWS)[number];

const DUE_DAYS = 30;

// "15 Dec 2026" (the PDF font has no arrow, so ranges read "… to …").
const day = (iso: string | null) =>
  iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "not set";

const sum = (c: Partial<Record<RelationStatus, number>>) => Object.values(c).reduce<number>((a, b) => a + (b ?? 0), 0);
const amountCell = (v: string | number | null, currency: string) => (v === null ? null : formatAmount(v, currency));

function roundSection(round: RoundRow, entries: RoundEntryRow[]): ReportSection[] {
  const t = roundTotals(round, entries);
  const target = Number(round.target_amount);
  const fields = [
    { label: "Type", value: ROUND_TYPE_LABELS[round.round_type] },
    { label: "Status", value: ROUND_STATUS_LABELS[round.status] },
    { label: "Target", value: formatMoney(target, round.currency) },
    { label: "Committed", value: `${formatMoney(t.committed, round.currency)} (${target > 0 ? Math.round((t.committed / target) * 100) : 0}% of the target)` },
    { label: "Still in the pipeline (expected)", value: formatMoney(t.pipeline, round.currency) },
    { label: "Opens / target close", value: round.opens_on || round.closes_on ? `${day(round.opens_on)} to ${day(round.closes_on)}` : "Not set" },
  ];
  if (round.round_type === "equity" && round.pre_money_valuation) {
    fields.push({ label: "Pre-money / post-money", value: `${formatMoney(round.pre_money_valuation, round.currency)} / ${formatMoney(t.postMoney, round.currency)}` });
    fields.push({ label: "The target buys", value: `${t.impliedPct?.toFixed(2)}%${round.equity_offered_pct ? ` (offered: ${Number(round.equity_offered_pct)}%)` : ""}` });
  }
  return [
    { kind: "fields", heading: `Round: ${round.name}`, fields },
    {
      kind: "table",
      title: "Investors",
      columns: [
        { key: "investor", header: "Investor", type: "text", width: 2 },
        { key: "stage", header: "Stage", type: "text", width: 1.1 },
        { key: "expected", header: "Expected", type: "money", currencyKey: "currency", width: 1.2, decimals: 3 },
        { key: "committed", header: "Committed", type: "money", currencyKey: "currency", width: 1.2, decimals: 3 },
        { key: "stake", header: "Stake %", type: "number", width: 0.7 },
        { key: "received", header: "Received", type: "text", width: 1.3 },
        { key: "owner", header: "Owner", type: "text", width: 1.3 },
        { key: "next", header: "Next follow-up", type: "date", width: 1 },
      ],
      rows: entries.map((e) => entryRow(round, e, t.postMoney)),
      emptyText: "No investors in this round yet.",
    },
  ];
}

function entryRow(round: RoundRow, e: RoundEntryRow, postMoney: number | null): ReportRow {
  const committed = e.stage === "committed" || e.stage === "invested" ? e.committed_amount : null;
  const stake = round.round_type === "equity" ? stakePct(committed, postMoney) : null;
  return {
    round: round.name,
    investor: e.investor_name,
    stage: ROUND_STAGE_LABELS[e.stage] + (e.stage === "declined" && e.declined_reason ? ` (${e.declined_reason})` : ""),
    expected: amountCell(e.expected_amount, round.currency),
    committed: amountCell(committed, round.currency),
    stake: stake === null ? null : Number(stake.toFixed(2)),
    received: e.investment ? formatMoney(e.investment.amount, e.investment.currency) : "",
    owner: e.owner_name ?? "",
    next: e.next_follow_up_on,
    currency: round.currency,
  };
}

export const relationsPipelineReport: ReportDefinition = {
  catalog: {
    key: "relations_pipeline",
    label: "Investor & government pipeline",
    group: "Investor & Government Relations",
    description:
      "For the CEO or a board meeting: the headline figures, each funding round with its investors and what's committed against the target, the government requests, and what's due in the next 30 days.",
    fields: [
      {
        key: "rounds",
        label: "Rounds",
        type: "select",
        allLabel: "Under way (planned and open)",
        options: [{ value: "all", label: "All rounds, closed and cancelled too" }],
      },
      {
        key: "view",
        label: "CSV contents",
        type: "select",
        allLabel: "Investors in the rounds",
        options: [
          { value: "requests", label: "Government requests" },
          { value: "organizations", label: "All investors and government bodies" },
        ],
      },
    ],
  },

  async canRun(ctx) {
    return canModule(ctx.session, "relations", "view");
  },

  async build(params) {
    const scope: RoundScope = oneOfParam<RoundScope>(params, "rounds", "Rounds", ROUND_SCOPES) ?? "live";
    const view: CsvView = oneOfParam<CsvView>(params, "view", "CSV contents", CSV_VIEWS) ?? "rounds";
    const today = todayMuscat();
    const dueBy = new Date(Date.parse(`${today}T00:00:00Z`) + DUE_DAYS * 86_400_000).toISOString().slice(0, 10);

    const [allRounds, requests, followUps, obligations, investorCounts, governmentCounts] = await Promise.all([
      listRounds(),
      listRequests(),
      listOpenFollowUps(),
      listOpenObligations(),
      countRelationOrgsByStatus("investor"),
      countRelationOrgsByStatus("government"),
    ]);
    const rounds = scope === "all" ? allRounds : allRounds.filter((r) => r.status === "planned" || r.status === "open");
    const entriesByRound = new Map<number, RoundEntryRow[]>(await Promise.all(rounds.map(async (r) => [r.id, await listRoundEntries(r.id)] as const)));

    const openRequests = requests.filter((r) => OPEN_REQUEST_STAGES.includes(r.stage));
    const due = [
      ...followUps.map((f) => ({ date: f.follow_up_on, org: f.org_name, kind: RELATION_KIND_LABELS[f.org_kind], what: `Follow-up: ${f.next_step || f.subject}`, who: f.for_name ?? "" })),
      ...obligations
        .filter((b) => b.due_on !== null)
        .map((b) => ({ date: b.due_on as string, org: b.org_name, kind: RELATION_KIND_LABELS[b.org_kind], what: `${OBLIGATION_KIND_LABELS[b.kind]}: ${b.title}`, who: b.for_name ?? "" })),
    ]
      .filter((d) => d.date <= dueBy)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.org.localeCompare(b.org)));
    const overdue = due.filter((d) => d.date < today).length;

    const sections: ReportSection[] = [];
    for (const r of rounds) sections.push(...roundSection(r, entriesByRound.get(r.id) ?? []));
    if (rounds.length === 0) sections.push({ kind: "fields", heading: "Funding rounds", fields: [{ label: "Rounds", value: scope === "all" ? "None yet." : "None planned or open." }] });

    const requestColumns: ReportTable["columns"] = [
      { key: "body", header: "Government body", type: "text", width: 1.4 },
      { key: "request", header: "Request", type: "text", width: 1.7 },
      { key: "kind", header: "Kind", type: "text", width: 1.1 },
      { key: "stage", header: "Stage", type: "text", width: 0.8 },
      { key: "requested", header: "Requested", type: "money", currencyKey: "currency", width: 1.35, decimals: 3 },
      { key: "approved", header: "Approved", type: "money", currencyKey: "currency", width: 1.35, decimals: 3 },
      { key: "received", header: "Received", type: "text", width: 1.35 },
      { key: "submitted", header: "Submitted", type: "date", width: 0.95 },
      { key: "decided", header: "Decided", type: "date", width: 0.95 },
      { key: "owner", header: "Owner", type: "text", width: 1.3 },
    ];
    const requestRows: ReportRow[] = requests.map((r) => ({
      body: r.org_name,
      request: r.title + (r.reference ? ` (${r.reference})` : ""),
      kind: REQUEST_KIND_LABELS[r.kind],
      stage: REQUEST_STAGE_LABELS[r.stage],
      requested: amountCell(r.amount_requested, r.currency),
      approved: amountCell(r.amount_approved, r.currency),
      received: r.support ? formatMoney(r.support.amount, r.support.currency) : "",
      submitted: r.submitted_on,
      decided: r.decided_on,
      owner: r.owner_name ?? "",
      currency: r.currency,
    }));
    sections.push({ kind: "table", heading: "Government requests", breakBefore: rounds.length > 0, columns: requestColumns, rows: requestRows, emptyText: "No government requests yet." });
    sections.push({
      kind: "table",
      heading: `Due in the next ${DUE_DAYS} days`,
      columns: [
        { key: "date", header: "Due", type: "date", width: 0.9 },
        { key: "org", header: "With", type: "text", width: 1.6 },
        { key: "kind", header: "", type: "text", width: 1 },
        { key: "what", header: "What", type: "text", width: 3 },
        { key: "who", header: "For", type: "text", width: 1 },
      ],
      rows: due,
      emptyText: "Nothing due.",
    });

    const roundCsv: ReportTable = {
      kind: "table",
      columns: [
        { key: "round", header: "Round", type: "text" },
        { key: "investor", header: "Investor", type: "text" },
        { key: "stage", header: "Stage", type: "text" },
        { key: "expected", header: "Expected", type: "money", currencyKey: "currency" },
        { key: "committed", header: "Committed", type: "money", currencyKey: "currency" },
        { key: "stake", header: "Stake %", type: "number" },
        { key: "received", header: "Received", type: "text" },
        { key: "owner", header: "Owner", type: "text" },
        { key: "next", header: "Next follow-up", type: "date" },
        { key: "currency", header: "Currency", type: "text" },
      ],
      rows: rounds.flatMap((r) => {
        const entries = entriesByRound.get(r.id) ?? [];
        const t = roundTotals(r, entries);
        return entries.map((e) => entryRow(r, e, t.postMoney));
      }),
    };
    let csv: ReportTable = roundCsv;
    if (view === "requests") csv = { kind: "table", columns: [...requestColumns, { key: "currency", header: "Currency", type: "text" }], rows: requestRows };
    if (view === "organizations") {
      const orgs = [...(await listAllRelationOrgs("investor")), ...(await listAllRelationOrgs("government"))];
      csv = {
        kind: "table",
        columns: [
          { key: "kind", header: "Investor or government body", type: "text" },
          { key: "name", header: "Name", type: "text" },
          { key: "type", header: "Type", type: "text" },
          { key: "status", header: "Status", type: "text" },
          { key: "priority", header: "Priority", type: "text" },
          { key: "owner", header: "Owner", type: "text" },
          { key: "main_contact", header: "Main contact", type: "text" },
          { key: "location", header: "Location", type: "text" },
          { key: "last_contact", header: "Last contact", type: "date" },
          { key: "next_follow_up", header: "Next follow-up", type: "date" },
          { key: "in_accounting", header: "In Accounting", type: "text" },
        ],
        rows: orgs.map((o) => ({
          kind: RELATION_KIND_LABELS[o.kind],
          name: o.name,
          type: relationTypeLabel(o.kind, o.type),
          status: RELATION_STATUS_LABELS[o.status],
          priority: RELATION_PRIORITY_LABELS[o.priority],
          owner: o.owner_name ?? "",
          main_contact: o.primary_contact ?? "",
          location: o.location,
          last_contact: o.last_contact_at ? new Date(o.last_contact_at).toISOString().slice(0, 10) : null,
          next_follow_up: o.next_follow_up_on,
          in_accounting: o.in_accounting ? "yes" : "no",
        })),
      };
    }

    const committedLine = rounds
      .map((r) => {
        const t = roundTotals(r, entriesByRound.get(r.id) ?? []);
        return `${r.name}: ${formatMoney(t.committed, r.currency)} of ${formatMoney(r.target_amount, r.currency)}`;
      })
      .join(" · ");

    return {
      title: "Investor & government pipeline",
      subtitle: `As at ${today} · ${scope === "all" ? "All rounds" : "Rounds under way"} · Confidential`,
      filenameBase: `relations-pipeline-${today}`,
      landscape: true,
      summary: [
        { label: "Investors", value: `${sum(investorCounts)} (${investorCounts.engaged ?? 0} in talks, ${investorCounts.active ?? 0} active)` },
        { label: "Government bodies", value: `${sum(governmentCounts)} (${governmentCounts.engaged ?? 0} in talks, ${governmentCounts.active ?? 0} active)` },
        { label: "Committed", value: committedLine || "—" },
        { label: "Government requests open", value: String(openRequests.length) },
        { label: `Due in ${DUE_DAYS} days`, value: `${due.length} (${overdue} overdue)` },
      ],
      sections,
      csv,
    };
  },
};
