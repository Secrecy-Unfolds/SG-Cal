import { describe, expect, it, vi } from "vitest";
import type { CrmAccountRow, CrmOpportunityRow } from "@/lib/crm";
import type { CrmFollowUpRow } from "@/lib/crmActivities";

// Reports → Sales pipeline (0.5.119, Customer Relations item 7): the
// headline figures and tables for the CEO or a board meeting, and the CSV's
// three contents. Made-up data, no database; "today" is 2026-12-17.

const opp = (over: Partial<CrmOpportunityRow>): CrmOpportunityRow =>
  ({
    id: 1,
    customer_id: 10,
    customer_name: "ZZ Navy",
    name: "ZZ Patrol boats",
    offering: "Two boats",
    stage: "identified",
    value: "1000.000",
    currency: "OMR",
    probability: 10,
    expected_close_on: null,
    owner_id: null,
    owner_name: null,
    source: "direct",
    lost_reason: "",
    closed_on: null,
    notes: "",
    tender_deadline: null,
    bid_decision: null,
    ...over,
  }) as CrmOpportunityRow;

const OPPORTUNITIES: CrmOpportunityRow[] = [
  opp({ id: 1, expected_close_on: "2026-12-20", owner_id: 1, owner_name: "ZZ Ali" }),
  opp({
    id: 2,
    customer_id: 11,
    customer_name: "ZZ Coast Guard",
    name: "ZZ Radar",
    stage: "negotiation",
    value: "5000.00",
    currency: "USD",
    probability: 75,
    expected_close_on: "2027-02-10",
    owner_id: 2,
    owner_name: "ZZ Sara",
    source: "tender",
    tender_deadline: new Date("2027-01-05T08:00:00Z"),
    bid_decision: "bid",
  }),
  opp({ id: 3, name: "ZZ Paused", stage: "on_hold", value: "300.000", probability: 25 }),
  opp({ id: 4, name: "ZZ Won", stage: "won", value: "2000.000", probability: 100, closed_on: "2026-06-01", owner_id: 1, owner_name: "ZZ Ali" }),
  opp({ id: 5, name: "ZZ Lost", stage: "lost", value: "700.000", probability: 0, closed_on: "2026-11-01", lost_reason: "Price", owner_id: 2, owner_name: "ZZ Sara" }),
  // Won over a year ago: outside the 12 months.
  opp({ id: 6, name: "ZZ Old win", stage: "won", value: "9999.000", probability: 100, closed_on: "2025-01-01", owner_id: 1, owner_name: "ZZ Ali" }),
];

const followUp = (id: number, on: string): CrmFollowUpRow => ({
  id,
  customer_id: 10,
  customer_name: "ZZ Navy",
  opportunity_name: id === 1 ? "ZZ Patrol boats" : null,
  follow_up_on: on,
  next_step: id === 2 ? "" : `Step ${id}`,
  subject: `Subject ${id}`,
  kind: "call",
  happened_at: new Date("2026-12-01T06:00:00Z"),
  for_user_id: 1,
  for_name: "ZZ Ali",
});
const FOLLOW_UPS = [followUp(1, "2026-12-10"), followUp(2, "2026-12-17"), followUp(3, "2027-02-01")];

const account = (over: Partial<CrmAccountRow>) =>
  ({
    id: 10,
    name: "ZZ Navy",
    contact: "",
    email: "ops@zz.example",
    address: "",
    vatin: "",
    in_accounting: false,
    org_type: "navy",
    country: "Oman",
    status: "prospect",
    owner_id: 1,
    owner_name: "ZZ Ali",
    owner_username: "zz_ali",
    website: "",
    phone: "",
    notes: "",
    primary_contact: "ZZ Captain",
    contact_count: 1,
    order_count: 0,
    invoice_count: 0,
    opportunity_count: 5,
    ...over,
  }) as CrmAccountRow & { owner_username: string | null };

vi.mock("@/lib/crm", () => ({
  listCrmOpportunities: vi.fn(async () => OPPORTUNITIES),
  countCrmAccountsByStatus: vi.fn(async () => ({ prospect: 3, active: 1, former: 1 })),
  listAllCrmAccounts: vi.fn(async () => [
    account({}),
    account({ id: 11, name: "ZZ Coast Guard", org_type: "coast_guard", status: "active", in_accounting: true, owner_id: null, owner_name: null, primary_contact: null, opportunity_count: 1 }),
  ]),
}));
vi.mock("@/lib/crmActivities", () => ({ listOpenCrmFollowUps: vi.fn(async () => FOLLOW_UPS) }));
vi.mock("@/lib/orgModules", () => ({ canModule: vi.fn(async () => true) }));
vi.mock("@/lib/time", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/time")>()), todayMuscat: () => "2026-12-17" }));

import { crmPipelineReport } from "@/lib/reports/crmPipelineReport";
import { canModule } from "@/lib/orgModules";
import { formatDateOnly } from "@/lib/procurementDisplay";
import { ReportInputError, type ReportContext } from "@/lib/reports/context";
import type { ReportTable } from "@/lib/reports/types";

const ctx = { session: { uid: 7, role: "user" } } as unknown as ReportContext;
const build = (params: Record<string, string> = {}) => crmPipelineReport.build(params, ctx);
const table = (r: Awaited<ReturnType<typeof build>>, heading: string) =>
  r.sections.find((s) => s.heading === heading) as ReportTable | undefined;

describe("the Sales pipeline report", () => {
  it("is for anyone who can open Sales (View)", async () => {
    await crmPipelineReport.canRun(ctx);
    expect(canModule).toHaveBeenCalledWith(ctx.session, "sales", "view");
  });

  it("leads with the open deals, the weighted forecast, the 12-month win rate and what's due", async () => {
    const r = await build();
    expect(r.landscape).toBe(true);
    expect(r.filenameBase).toBe("sales-pipeline-2026-12-17");
    expect(r.summary).toEqual([
      { label: "Open deals", value: "2: 1,000.000 OMR · 5,000.00 USD" },
      { label: "Weighted forecast", value: "100.000 OMR · 3,750.00 USD" },
      { label: "Win rate, 12 months", value: "50% (1 won, 1 lost)" },
      { label: "Won, 12 months", value: "2,000.000 OMR" },
      { label: "On hold", value: "1" },
      { label: "Customers and prospects", value: "5 (3 prospects, 1 customer)" },
      { label: "Follow-ups due in 30 days", value: "2 (1 overdue)" },
    ]);
  });

  it("shows the pipeline by stage with On hold apart, and the open total without it", async () => {
    const stages = table(await build(), "Pipeline by stage")!;
    expect(stages.rows.map((row) => [row.stage, row.count, row.value])).toEqual([
      ["Identified", "1", "1,000.000 OMR"],
      ["Qualified", "0", "—"],
      ["Proposal / Tender", "0", "—"],
      ["Negotiation", "1", "5,000.00 USD"],
      ["On hold", "1", "300.000 OMR"],
      ["Open (On hold left out)", "2", "1,000.000 OMR · 5,000.00 USD"],
    ]);
  });

  it("lists the open opportunities by expected close, with the tender's due date", async () => {
    const open = table(await build(), "Open opportunities")!;
    expect(open.rows).toEqual([
      expect.objectContaining({ id: 1, stage: "Identified", value: 1000, weighted: 100, probability: 10, owner: "ZZ Ali", currency: "OMR" }),
      expect.objectContaining({ id: 2, stage: "Negotiation", value: 5000, weighted: 3750, tender_due: "2027-01-05", expected_close: "2027-02-10", currency: "USD" }),
    ]);
    expect(table(await build(), "On hold")!.rows.map((row) => row.id)).toEqual([3]);
  });

  it("lists the won and lost of the last 12 months by default, all of them, or none", async () => {
    const since = `Won and lost since ${formatDateOnly("2025-12-17")}`;
    expect(table(await build(), since)!.rows.map((row) => [row.id, row.stage, row.lost_reason])).toEqual([
      [5, "Lost", "Price"],
      [4, "Won", ""],
    ]);
    expect(table(await build({ closed: "all" }), "Won and lost")!.rows.map((row) => row.id)).toEqual([5, 4, 6]);
    const none = await build({ closed: "none" });
    expect(none.sections.some((s) => s.heading?.startsWith("Won and lost"))).toBe(false);
    expect(none.csv.rows.map((row) => row.id)).toEqual([1, 2, 3]);
  });

  it("lists the follow-ups due within 30 days, overdue ones included", async () => {
    const due = table(await build(), "Follow-ups due in the next 30 days")!;
    expect(due.rows).toEqual([
      { date: "2026-12-10", customer: "ZZ Navy", opportunity: "ZZ Patrol boats", what: "Step 1", who: "ZZ Ali" },
      { date: "2026-12-17", customer: "ZZ Navy", opportunity: "", what: "Subject 2", who: "ZZ Ali" },
    ]);
  });

  it("puts the opportunities in the CSV by default, else the customers or every open follow-up", async () => {
    const opportunities = await build();
    expect(opportunities.csv.rows.map((row) => row.id)).toEqual([1, 2, 3, 5, 4]);
    expect(opportunities.csv.columns.map((c) => c.key)).toContain("currency");

    const customers = await build({ view: "customers" });
    expect(customers.csv.rows).toEqual([
      expect.objectContaining({ name: "ZZ Navy", type: "Navy", status: "Prospect", owner: "ZZ Ali", main_contact: "ZZ Captain", open: 1, all: 5, in_accounting: "no" }),
      expect.objectContaining({ name: "ZZ Coast Guard", type: "Coast guard", status: "Customer", owner: "", open: 1, all: 1, in_accounting: "yes" }),
    ]);

    const followUps = await build({ view: "followups" });
    expect(followUps.csv.rows.map((row) => [row.date, row.overdue])).toEqual([
      ["2026-12-10", "yes"],
      ["2026-12-17", "no"],
      ["2027-02-01", "no"],
    ]);

    await expect(build({ view: "everything" })).rejects.toBeInstanceOf(ReportInputError);
    await expect(build({ closed: "forever" })).rejects.toBeInstanceOf(ReportInputError);
  });
});
