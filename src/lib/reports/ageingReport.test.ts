import { describe, expect, it, vi } from "vitest";

// 0.5.70 (A4 part 3): the Money owed report, from fixed open documents.
vi.mock("@/lib/ageing", async () => {
  const { buildAgeing } = await vi.importActual<typeof import("@/lib/ageingDisplay")>("@/lib/ageingDisplay");
  const today = "2026-12-05";
  return {
    loadAgeing: vi.fn(async () => ({
      today,
      receivables: buildAgeing(
        [
          { id: 1, number: "INV-1", party: "ZZ Port", currency: "OMR", date: "2026-10-01", dueDate: "2026-10-15", outstanding: 250.5 },
          { id: 2, number: "INV-2", party: "ZZ Port", currency: "OMR", date: "2026-12-01", dueDate: "2026-12-31", outstanding: 12.345 },
        ],
        today
      ),
      payables: buildAgeing(
        [{ id: 9, number: "V-9", party: "ZZ Supply", currency: "USD", date: "2026-08-01", dueDate: null, outstanding: 80 }],
        today
      ),
    })),
  };
});

import { ageingReport } from "@/lib/reports/ageingReport";
import type { ReportContext } from "@/lib/reports/context";
import type { ReportTable } from "@/lib/reports/types";

const admin = { isAdmin: true } as ReportContext;

describe("the Money owed report", () => {
  it("is Admin-level", async () => {
    expect(await ageingReport.canRun(admin)).toBe(true);
    expect(await ageingReport.canRun({ isAdmin: false } as ReportContext)).toBe(false);
  });

  it("has a table per side, each party's groups to the baisa, and a total per currency", async () => {
    const r = await ageingReport.build({}, admin);
    expect(r.subtitle).toBe("As of 2026-12-05 · Customers and vendors");
    const [customers, vendors] = r.sections as ReportTable[];
    expect(customers.title).toBe("Customers owe us");
    expect(customers.rows[0]).toMatchObject({ party: "ZZ Port", documents: 2, current: "12.345", d31_60: "250.500", total: "262.845" });
    expect(customers.rows[1]).toMatchObject({ party: "Total OMR", total: "262.845" });
    expect(vendors.rows[0]).toMatchObject({ party: "ZZ Supply", currency: "USD", d90_plus: "80.00", total: "80.00" });
    expect(r.summary).toContainEqual({ label: "We owe vendors (USD)", value: "80.00 USD" });
    expect(r.summary).toContainEqual({ label: "Over 90 days (USD)", value: "80.00 USD" });
  });

  it("puts every open document in the CSV, most overdue first, with its days late", async () => {
    const r = await ageingReport.build({}, admin);
    expect(r.csv.rows.map((x) => [x.number, x.days_late, x.age, x.outstanding])).toEqual([
      ["INV-1", 51, "31–60 days", "250.500"],
      ["INV-2", 0, "Not due yet", "12.345"],
      ["V-9", 126, "Over 90 days", "80.00"],
    ]);
  });

  it("shows one side when asked, and refuses an unknown one", async () => {
    const r = await ageingReport.build({ side: "payables" }, admin);
    expect(r.sections).toHaveLength(1);
    expect((r.sections[0] as ReportTable).title).toBe("We owe vendors");
    await expect(ageingReport.build({ side: "everything" }, admin)).rejects.toThrow(/Show is not valid/);
  });
});
