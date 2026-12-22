import { describe, expect, it, vi } from "vitest";
import type { CrmCommissionRow, CrmPartnerRow } from "@/lib/crmPartners";

// Reports → Partner commission (0.5.124, Customer Relations item 11): the
// headline figures, the tables by status and the CSV's two contents.
// Made-up data, no database; "today" is 2026-12-21.

const commission = (over: Partial<CrmCommissionRow>): CrmCommissionRow =>
  ({
    id: 1,
    opportunity_id: 100,
    opportunity_name: "ZZ Patrol boats",
    stage: "proposal",
    value: "20000.000",
    deal_currency: "OMR",
    closed_on: null,
    customer_id: 10,
    customer_name: "ZZ Navy",
    partner_id: 50,
    partner_name: "ZZ Agent",
    partner_kind: "agent",
    basis: "percent",
    percent: "5.000",
    fixed_amount: null,
    currency: "OMR",
    customer_paid: false,
    customer_paid_on: null,
    approved_amount: null,
    approved_currency: null,
    approved_by_name: null,
    approved_at: null,
    paid_on: null,
    paid_reference: "",
    paid_by_name: null,
    paid_at: null,
    notes: "",
    created_at: new Date("2026-12-01T00:00:00Z"),
    ...over,
  }) as CrmCommissionRow;

const COMMISSIONS: CrmCommissionRow[] = [
  // Expected: 5% of 20,000 = 1,000 OMR.
  commission({ id: 1 }),
  // Earned, customer paid: a 2,500 USD fixed fee.
  commission({
    id: 2,
    opportunity_name: "ZZ Radar",
    stage: "won",
    closed_on: "2026-12-10",
    value: "90000.00",
    deal_currency: "USD",
    partner_id: 51,
    partner_name: "ZZ Finder",
    partner_kind: "referral",
    basis: "fixed",
    percent: null,
    fixed_amount: "2500.00",
    currency: "USD",
    customer_paid: true,
  }),
  // Approved, to pay.
  commission({
    id: 3,
    opportunity_name: "ZZ Interceptors",
    stage: "won",
    closed_on: "2026-11-01",
    approved_amount: "900.000",
    approved_currency: "OMR",
    approved_by_name: "ZZ Boss",
    approved_at: new Date("2026-11-05T08:00:00Z"),
  }),
  // Paid this year, and one paid long ago.
  commission({
    id: 4,
    opportunity_name: "ZZ RHIBs",
    stage: "won",
    closed_on: "2026-05-01",
    approved_amount: "400.000",
    approved_currency: "OMR",
    approved_at: new Date("2026-05-02T08:00:00Z"),
    paid_on: "2026-06-01",
    paid_reference: "TT-77",
  }),
  commission({
    id: 5,
    opportunity_name: "ZZ Old",
    stage: "won",
    closed_on: "2024-05-01",
    approved_amount: "100.000",
    approved_currency: "OMR",
    approved_at: new Date("2024-05-02T08:00:00Z"),
    paid_on: "2024-06-01",
  }),
  // Lost: nothing owed.
  commission({ id: 6, opportunity_name: "ZZ Lost", stage: "lost" }),
];

const partner = (over: Partial<CrmPartnerRow>): CrmPartnerRow =>
  ({
    customer_id: 50,
    name: "ZZ Agent",
    country: "Kenya",
    owner_id: 1,
    owner_name: "ZZ Ali",
    kind: "agent",
    territories: ["Kenya", "Tanzania"],
    customer_types: ["navy"],
    exclusive: true,
    commission_basis: "percent",
    commission_percent: "5.000",
    commission_amount: null,
    commission_currency: "OMR",
    starts_on: "2026-01-01",
    ends_on: "2027-01-31",
    registration_no: "CA-1",
    notes: "",
    dd_background: true,
    dd_no_officials: true,
    dd_anti_bribery: true,
    dd_notes: "",
    dd_decision: "approved",
    dd_decision_note: "",
    dd_decided_by_name: "ZZ Boss",
    dd_decided_at: new Date(),
    created_at: new Date(),
    updated_at: new Date(),
    ...over,
  }) as CrmPartnerRow;

const PARTNERS = [
  partner({}),
  partner({
    customer_id: 51,
    name: "ZZ Finder",
    kind: "referral",
    territories: [],
    customer_types: [],
    exclusive: false,
    commission_basis: "fixed",
    commission_percent: null,
    commission_amount: "2500.00",
    commission_currency: "USD",
    ends_on: null,
    dd_decision: "pending",
    owner_name: null,
  }),
];

vi.mock("@/lib/crmPartners", () => ({
  listCrmCommissions: vi.fn(async () => COMMISSIONS),
  listCrmPartners: vi.fn(async () => PARTNERS),
}));
vi.mock("@/lib/orgModules", () => ({ canModule: vi.fn(async () => true) }));
vi.mock("@/lib/time", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/time")>()), todayMuscat: () => "2026-12-21" }));

import { crmCommissionReport } from "@/lib/reports/crmCommissionReport";
import { canModule } from "@/lib/orgModules";
import { formatDateOnly } from "@/lib/procurementDisplay";
import { ReportInputError, type ReportContext } from "@/lib/reports/context";
import type { ReportTable } from "@/lib/reports/types";

const ctx = { session: { uid: 7, role: "user" } } as unknown as ReportContext;
const build = (params: Record<string, string> = {}) => crmCommissionReport.build(params, ctx);
const table = (r: Awaited<ReturnType<typeof build>>, heading: string) => r.sections.find((s) => s.heading === heading) as ReportTable | undefined;

describe("the Partner commission report", () => {
  it("is for anyone who can open Sales (View)", async () => {
    await crmCommissionReport.canRun(ctx);
    expect(canModule).toHaveBeenCalledWith(ctx.session, "sales", "view");
  });

  it("leads with what's to approve, to pay, expected and paid, and the agreements", async () => {
    const r = await build();
    expect(r.filenameBase).toBe("partner-commission-2026-12-21");
    expect(r.summary).toEqual([
      { label: "To approve", value: "1: 2,500.00 USD" },
      { label: "Approved, to pay", value: "1: 900.000 OMR" },
      { label: "Expected on open deals", value: "1: 1,000.000 OMR" },
      { label: "Paid, 12 months", value: "1: 400.000 OMR" },
      { label: "Partners with an agreement", value: "2" },
      { label: "Agreements ending within 60 days", value: "1" },
      { label: "Due diligence waiting", value: "1" },
    ]);
  });

  it("puts each commission in its table, with the amount in its own currency", async () => {
    const r = await build();
    expect(table(r, "To approve")!.rows).toEqual([
      expect.objectContaining({ id: 2, partner: "ZZ Finder", kind: "Referral partner", amount: 2500, currency: "USD", customer_paid: "yes", terms: "Fixed fee" }),
    ]);
    expect(table(r, "Approved, to pay")!.rows).toEqual([
      expect.objectContaining({ id: 3, amount: 900, currency: "OMR", approved_by: "ZZ Boss", approved_on: "2026-11-05", terms: "Approved amount" }),
    ]);
    expect(table(r, "Expected on open deals")!.rows).toEqual([
      expect.objectContaining({ id: 1, amount: 1000, currency: "OMR", stage: "Proposal / Tender", terms: "5% of the deal's value" }),
    ]);
    expect(table(r, `Paid since ${formatDateOnly("2025-12-21")}`)!.rows.map((row) => [row.id, row.reference])).toEqual([[4, "TT-77"]]);
  });

  it("lists the paid of the last 12 months by default, all of them, or none", async () => {
    expect(table(await build({ paid: "all" }), "Paid")!.rows.map((row) => row.id)).toEqual([4, 5]);
    const none = await build({ paid: "none" });
    expect(none.sections.some((s) => s.heading?.startsWith("Paid"))).toBe(false);
  });

  it("lists every partner with its terms and due diligence", async () => {
    expect(table(await build(), "Partners and their agreements")!.rows).toEqual([
      expect.objectContaining({ partner: "ZZ Agent", kind: "Commission agent", territory: "Kenya, Tanzania", terms: "5% of the deal's value", due_diligence: "Approved" }),
      expect.objectContaining({ partner: "ZZ Finder", territory: "", terms: "2,500.00 USD fixed fee", due_diligence: "Pending", owner: "" }),
    ]);
  });

  it("puts every commission in the CSV by default, a lost one at 0, else the partners", async () => {
    const r = await build();
    expect(r.csv.rows.map((row) => [row.id, row.status, row.amount])).toEqual([
      [1, "Expected", 1000],
      [2, "Due: customer paid", 2500],
      [3, "Approved, to pay", 900],
      [4, "Paid", 400],
      [5, "Paid", 100],
      [6, "None: deal lost", 0],
    ]);
    const partners = await build({ view: "partners" });
    expect(partners.csv.rows.map((row) => [row.partner, row.customer_types, row.exclusive])).toEqual([
      ["ZZ Agent", "Navy", "yes"],
      ["ZZ Finder", "Any", "no"],
    ]);
  });

  it("refuses an option it doesn't know", async () => {
    await expect(build({ paid: "forever" })).rejects.toBeInstanceOf(ReportInputError);
  });
});
