import { describe, expect, it, vi } from "vitest";
import type { CapEventRow, CapState } from "@/lib/capTable";

// Reports → Cap table (0.5.125, Investor & Government Relations item 12):
// ownership, dilution by round, the SAFEs and notes, the entries, and the
// CSV's three contents. Made-up data, no database; "today" is 2026-12-22.

const line = (id: number, eventId: number, holder: number, units: number, extra: Partial<CapEventRow["lines"][number]> = {}) => ({
  id,
  event_id: eventId,
  holder_id: holder,
  instrument: "shares" as const,
  class_id: 1,
  units: String(units),
  amount: null,
  round_investor_id: null,
  convertible_id: null,
  ...extra,
});

const event = (over: Partial<CapEventRow>): CapEventRow => ({
  id: 1,
  kind: "opening",
  happened_on: "2026-01-01",
  basis: "percent",
  round_id: null,
  round_name: null,
  unit_price: null,
  currency: null,
  note: "",
  created_by_name: "ZZ Admin",
  created_at: new Date("2026-01-01T00:00:00Z"),
  lines: [],
  ...over,
});

// Founders 60/40, a 10% pool, then a seed round: 500,000 OMR at a
// 2,000,000 pre-money (2 per unit, 1,111,111.111111 units before it).
const STATE: CapState = {
  basis: "percent",
  classes: [
    { id: 1, name: "Ordinary", kind: "ordinary", liquidation_multiple: null, participating: false, notes: "", in_use: true },
    { id: 2, name: "Seed preferred", kind: "preferred", liquidation_multiple: "1.00", participating: false, notes: "", in_use: true },
  ],
  holders: [
    { id: 10, name: "ZZ Founder A", kind: "founder", org_id: null, notes: "", in_use: true },
    { id: 11, name: "ZZ Founder B", kind: "founder", org_id: null, notes: "", in_use: true },
    { id: 12, name: "ZZ Fund", kind: "investor", org_id: 5, notes: "", in_use: true },
    { id: 13, name: "Option pool", kind: "pool", org_id: null, notes: "", in_use: true },
  ],
  events: [
    event({ id: 1, lines: [line(1, 1, 10, 600_000), line(2, 1, 11, 400_000)] }),
    event({
      id: 2,
      kind: "pool",
      happened_on: "2026-02-01",
      lines: [line(3, 2, 13, 111_111.111111, { instrument: "pool", class_id: null })],
    }),
    event({
      id: 3,
      kind: "round",
      happened_on: "2026-06-01",
      round_id: 7,
      round_name: "ZZ Seed",
      unit_price: "1.800000000",
      currency: "OMR",
      lines: [line(4, 3, 12, 277_777.777778, { class_id: 2, amount: "500000.000", round_investor_id: 40 })],
    }),
  ],
  convertibles: [
    {
      id: 1,
      holder_id: 12,
      holder_name: "ZZ Fund",
      kind: "safe",
      currency: "OMR",
      amount: "50000.000",
      valuation_cap: "3000000.000",
      discount_pct: "20.000",
      interest_pct: null,
      issued_on: "2026-09-01",
      maturity_on: null,
      cancelled: false,
      notes: "",
      converted_event_id: null,
      converted_on: null,
    },
  ],
  rounds: [],
};

vi.mock("@/lib/capTable", () => ({ getCapState: vi.fn(async () => STATE) }));
vi.mock("@/lib/orgModules", () => ({ canModule: vi.fn(async () => true) }));
vi.mock("@/lib/time", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/time")>()), todayMuscat: () => "2026-12-22" }));

import { capTableReport } from "@/lib/reports/capTableReport";
import { canModule } from "@/lib/orgModules";
import { formatDateOnly } from "@/lib/procurementDisplay";

const build = (view?: string) => capTableReport.build(view ? { view } : {}, {} as never);

describe("cap table report", () => {
  it("is in the Relations group, View on the module", async () => {
    expect(capTableReport.catalog.group).toBe("Investor & Government Relations");
    await capTableReport.canRun({ session: {} } as never);
    expect(canModule).toHaveBeenCalledWith({}, "relations", "view");
  });

  it("shows ownership after the round, largest first", async () => {
    const r = await build();
    expect(r.subtitle).toBe("As at 2026-12-22 · Percent-based · Confidential");
    const ownership = r.sections[0];
    if (ownership.kind !== "table") throw new Error("not a table");
    // 1,388,888.888889 units: A 43.2%, B 28.8%, the fund 20%, the pool 8%
    expect(ownership.rows.map((x) => [x.holder, x.fd_pct])).toEqual([
      ["ZZ Founder A", 43.2],
      ["ZZ Founder B", 28.8],
      ["ZZ Fund", 20],
      ["Option pool", 8],
    ]);
    // issued only: the pool left out
    expect(ownership.rows[0].issued_pct).toBe(46.957);
    expect(ownership.rows[2].holds).toBe("Seed preferred: 20.000%");
    expect(r.summary.find((s) => s.label === "Holders")?.value).toBe("3");
    expect(r.summary.find((s) => s.label === "SAFEs and notes outstanding")?.value).toBe("1");
  });

  it("shows dilution after the opening, the round, and the classes", async () => {
    const r = await build();
    const dilution = r.sections.find((s) => s.heading?.startsWith("Dilution"));
    if (!dilution || dilution.kind !== "table") throw new Error("no dilution");
    expect(dilution.columns.map((c) => c.header)).toEqual(["Holder", `Opening, ${formatDateOnly("2026-01-01")}`, `ZZ Seed, ${formatDateOnly("2026-06-01")}`]);
    expect(dilution.rows[0]).toEqual({ holder: "ZZ Founder A", c0: 60, c1: 43.2 });
    const classes = r.sections.find((s) => s.heading === "Share classes");
    if (!classes || classes.kind !== "table") throw new Error("no classes");
    expect(classes.rows[1]).toMatchObject({ cls: "Seed preferred", preference: "1x non-participating", issued_pct: 21.739, fd_pct: 20 });
  });

  it("lists the entries newest first, with the round's price", async () => {
    const r = await build("entries");
    expect(r.csv.rows[0]).toMatchObject({
      entry: "Funding round: ZZ Seed",
      changed: "ZZ Fund +20.000% Seed preferred for 500,000.000 OMR",
      price: "1.8 OMR per unit",
    });
    expect(r.csv.rows[2]).toMatchObject({ entry: "Opening holdings", changed: "ZZ Founder A +60.000% Ordinary · ZZ Founder B +40.000% Ordinary" });
  });

  it("gives the CSV's three contents and refuses another", async () => {
    expect((await build()).csv.rows).toHaveLength(4);
    expect((await build("dilution")).csv.columns).toHaveLength(3);
    await expect(build("everything")).rejects.toThrow();
  });
});
