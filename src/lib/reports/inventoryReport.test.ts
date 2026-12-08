import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InventoryItemRow } from "@/lib/inventory";

// Reports → Inventory by category (0.5.38): an item with no purchase cost
// used to show "—" in the summary but "0.000 OMR" in the "By category"
// table. Now a sum with nothing recorded is null ("—" in the PDF) in both
// places. A partly costed category adds only its costed items, and its "Not
// recorded" note says how many were left out. Made-up data, no database.

vi.mock("@/lib/inventory", async () => {
  const display = await vi.importActual<typeof import("@/lib/inventoryDisplay")>("@/lib/inventoryDisplay");
  return {
    ASSET_TYPES: display.ASSET_TYPES,
    ASSET_TYPE_LABELS: display.ASSET_TYPE_LABELS,
    listInventoryItemsForReport: vi.fn(async () => [] as InventoryItemRow[]),
  };
});
vi.mock("@/lib/orgModules", () => ({ canAccessModule: vi.fn(async () => true) }));
vi.mock("@/lib/org", () => ({ getDepartmentById: vi.fn(async (id: number) => ({ id, name: "ZZ Operations" })) }));
vi.mock("@/lib/facilities", () => ({ getFacilityById: vi.fn(async (id: number) => ({ id, name: "ZZ Store" })) }));

import { inventoryReport } from "@/lib/reports/inventoryReport";
import { listInventoryItemsForReport } from "@/lib/inventory";
import { toCsv } from "@/lib/reports/csv";
import { formatMoney } from "@/lib/procurementDisplay";
import type { ReportContext } from "@/lib/reports/context";
import type { ReportResult, ReportRow, ReportTable } from "@/lib/reports/types";

// As listInventoryItemsForReport returns it (live depreciation already
// worked out into current_value).
const item = (over: Partial<InventoryItemRow>): InventoryItemRow => ({
  id: 1,
  name: "ZZ Item",
  asset_type: "fixed",
  quantity: 1,
  quantity_unit: "pcs",
  purchase_cost: null,
  currency: "OMR",
  purchase_date: "2026-01-10",
  current_value: null,
  useful_life_months: null,
  location: "",
  facility_id: null,
  facility_name: null,
  notes: "",
  purchase_order_id: null,
  project_id: null,
  project_name: null,
  team_id: null,
  team_name: null,
  department_id: null,
  department_name: null,
  gl_account_id: null,
  gl_account_label: null,
  created_at: new Date("2026-01-10T06:00:00Z"),
  updated_at: new Date("2026-01-10T06:00:00Z"),
  ...over,
});

const ctx = { recordScope: async () => ({ kind: "all" }) } as unknown as ReportContext;

async function run(list: InventoryItemRow[]): Promise<{ r: ReportResult; byCategory: ReportTable }> {
  vi.mocked(listInventoryItemsForReport).mockResolvedValueOnce(list);
  const r = await inventoryReport.build({}, ctx);
  return { r, byCategory: r.sections[0] as ReportTable };
}

const summaryValue = (r: ReportResult, label: string) => r.summary.find((s) => s.label === label)?.value;

// What the "By category" table adds up to, written the way the summary
// writes it: each currency's non-null cells added up, "—" when every cell is
// null (the PDF shows a null cell as "—"). Sorted so the order of currencies
// doesn't matter.
function tableTotal(rows: ReportRow[], key: string): string {
  const sums = new Map<string, number>();
  for (const row of rows) {
    const cell = row[key];
    if (cell === null) continue;
    const currency = String(row.currency);
    sums.set(currency, (sums.get(currency) ?? 0) + Number(cell));
  }
  if (sums.size === 0) return "—";
  return Array.from(sums, ([c, v]) => formatMoney(v, c)).sort().join(" · ");
}
const sorted = (value: string | undefined) => (value ?? "").split(" · ").sort().join(" · ");

function expectSummaryMatchesTable(r: ReportResult, byCategory: ReportTable) {
  expect(sorted(summaryValue(r, "Purchase cost"))).toBe(tableTotal(byCategory.rows, "cost"));
  expect(sorted(summaryValue(r, "Current value"))).toBe(tableTotal(byCategory.rows, "value"));
  expect(sorted(summaryValue(r, "Depreciation so far"))).toBe(tableTotal(byCategory.rows, "depreciation"));
}

// The CSV row for one item, by column header.
function csvRow(r: ReportResult, name: string): Record<string, string> {
  const [header, ...lines] = toCsv(r.csv).replace(/^﻿/, "").trimEnd().split("\r\n");
  const headers = header.split(",");
  const line = lines.find((l) => l.startsWith(`${name},`));
  if (!line) throw new Error(`no CSV row for ${name}`);
  const cells = line.split(",");
  return Object.fromEntries(headers.map((h, i) => [h, cells[i]]));
}

// No cost, no current value: nothing recorded at all.
const NO_COST = [
  item({ id: 1, name: "ZZ Chair", asset_type: "fixed" }),
  item({ id: 2, name: "ZZ Desk", asset_type: "fixed" }),
  item({ id: 3, name: "ZZ Laptop", asset_type: "depreciating", useful_life_months: 36 }),
];

// Some costed, some not, in two currencies, in the order the database sends
// them (asset type, then name).
const PARTLY_COSTED = [
  item({ id: 10, name: "ZZ Paper", asset_type: "consumable", currency: "USD" }),
  item({ id: 11, name: "ZZ Printer", asset_type: "depreciating", purchase_cost: "1200.000", current_value: "1000", useful_life_months: 60 }),
  item({ id: 12, name: "ZZ Scanner", asset_type: "depreciating", useful_life_months: 60 }),
  item({ id: 13, name: "ZZ Cabinet", asset_type: "fixed", purchase_cost: "100.000", current_value: "90.000" }),
  item({ id: 14, name: "ZZ Shelf", asset_type: "fixed" }),
  item({ id: 15, name: "ZZ Table", asset_type: "fixed", currency: "USD", purchase_cost: "50.000", current_value: "40.000" }),
];

describe("the Inventory by category report", () => {
  beforeEach(() => vi.mocked(listInventoryItemsForReport).mockClear());

  it("shows '—', not 0.00, for a category whose items have no cost recorded, in the table and the summary", async () => {
    const { r, byCategory } = await run(NO_COST);
    expect(byCategory.rows).toEqual([
      {
        category: "Fixed asset",
        items: 2,
        cost: null,
        value: null,
        depreciation: null,
        currency: "OMR",
        not_recorded: "Purchase cost: 2 of 2 · Current value: 2 of 2",
      },
      {
        category: "Depreciating asset",
        items: 1,
        cost: null,
        value: null,
        depreciation: null,
        currency: "OMR",
        not_recorded: "Purchase cost: 1 of 1 · Current value: 1 of 1 · Depreciation: 1 of 1",
      },
    ]);
    expect(r.summary).toEqual([
      { label: "Items", value: "3" },
      { label: "Purchase cost", value: "—" },
      { label: "Current value", value: "—" },
      { label: "Depreciation so far", value: "—" },
    ]);
    expectSummaryMatchesTable(r, byCategory);
  });

  it("adds only the costed items of a partly costed category, per currency, and says how many it left out", async () => {
    const { r, byCategory } = await run(PARTLY_COSTED);
    expect(byCategory.rows).toEqual([
      {
        category: "Fixed asset",
        items: 2,
        cost: "100.000",
        value: "90.000",
        depreciation: null,
        currency: "OMR",
        not_recorded: "Purchase cost: 1 of 2 · Current value: 1 of 2",
      },
      { category: "Fixed asset", items: 1, cost: "50.00", value: "40.00", depreciation: null, currency: "USD", not_recorded: null },
      {
        category: "Depreciating asset",
        items: 2,
        cost: "1200.000",
        value: "1000.000",
        depreciation: "200.000",
        currency: "OMR",
        not_recorded: "Purchase cost: 1 of 2 · Current value: 1 of 2 · Depreciation: 1 of 2",
      },
      {
        category: "Consumable",
        items: 1,
        cost: null,
        value: null,
        depreciation: null,
        currency: "USD",
        not_recorded: "Purchase cost: 1 of 1 · Current value: 1 of 1",
      },
    ]);
    expect(r.summary).toEqual([
      { label: "Items", value: "6" },
      { label: "Purchase cost", value: "1,300.000 OMR · 50.00 USD" },
      { label: "Current value", value: "1,090.000 OMR · 40.00 USD" },
      { label: "Depreciation so far", value: "200.000 OMR" },
    ]);
    expectSummaryMatchesTable(r, byCategory);
  });

  it("leaves depreciation out for an item missing either its cost or its current value", async () => {
    const { r, byCategory } = await run([
      item({ id: 20, name: "ZZ Camera", asset_type: "depreciating", purchase_cost: "300.000", current_value: "250", useful_life_months: 24 }),
      // A cost but no useful life yet, so no current value either.
      item({ id: 21, name: "ZZ Drone", asset_type: "depreciating", purchase_cost: "800.000" }),
      // A value typed in by hand, but no cost.
      item({ id: 22, name: "ZZ Tripod", asset_type: "depreciating", current_value: "40" }),
    ]);
    expect(byCategory.rows).toEqual([
      {
        category: "Depreciating asset",
        items: 3,
        cost: "1100.000",
        value: "290.000",
        depreciation: "50.000",
        currency: "OMR",
        not_recorded: "Purchase cost: 1 of 3 · Current value: 1 of 3 · Depreciation: 2 of 3",
      },
    ]);
    expect(summaryValue(r, "Depreciation so far")).toBe("50.000 OMR");
    expectSummaryMatchesTable(r, byCategory);
  });

  it("keeps a cost recorded as 0 as a real 0.00, not '—'", async () => {
    const { r, byCategory } = await run([item({ id: 30, name: "ZZ Donated Bench", purchase_cost: "0.000", current_value: "0.000" })]);
    expect(byCategory.rows).toEqual([
      { category: "Fixed asset", items: 1, cost: "0.000", value: "0.000", depreciation: null, currency: "OMR", not_recorded: null },
    ]);
    expect(summaryValue(r, "Purchase cost")).toBe("0.000 OMR");
    expectSummaryMatchesTable(r, byCategory);
    expect(csvRow(r, "ZZ Donated Bench")["Purchase cost"]).toBe("0.000");
  });

  it("writes no-cost items to the CSV as empty cells (null), never 0", async () => {
    const { r } = await run(PARTLY_COSTED);
    const shelf = r.csv.rows.find((row) => row.name === "ZZ Shelf");
    expect(shelf).toMatchObject({ purchase_cost: null, current_value: null, depreciation: null, currency: "OMR" });
    expect(csvRow(r, "ZZ Shelf")).toMatchObject({ "Purchase cost": "", "Current value": "", Depreciation: "", Currency: "OMR" });
    expect(csvRow(r, "ZZ Scanner")).toMatchObject({ "Purchase cost": "", "Current value": "", Depreciation: "", "Useful life (months)": "60" });
    // A costed item keeps its stored value exactly.
    expect(csvRow(r, "ZZ Printer")).toMatchObject({ "Purchase cost": "1200.000", "Current value": "1000.000", Depreciation: "200.000" });
  });

  it("puts the item rows in the CSV and the category table with its note in the PDF", async () => {
    const { r, byCategory } = await run(PARTLY_COSTED);
    expect(r.csv).toBe(r.sections[1]);
    expect(byCategory.title).toBe("By category");
    expect(byCategory.columns.map((c) => c.key)).toEqual(["category", "items", "cost", "value", "depreciation", "currency", "not_recorded"]);
  });
});
