import { describe, expect, it } from "vitest";
import { buildAgeing, bucketFor, daysPastDue, type OpenDocument } from "@/lib/ageingDisplay";

// 0.5.70 (A4 part 2): what's owed, by days past the due date.
describe("daysPastDue and bucketFor", () => {
  it("counts from the due date, else the document's own date", () => {
    expect(daysPastDue("2026-11-01", "2026-12-01", "2026-12-05")).toBe(4);
    expect(daysPastDue("2026-11-01", null, "2026-12-05")).toBe(34);
    expect(daysPastDue("2026-11-01", "2026-12-10", "2026-12-05")).toBe(-5);
  });

  it("puts each age in its group, with the due day itself not yet late", () => {
    expect(bucketFor(-3)).toBe("current");
    expect(bucketFor(0)).toBe("current");
    expect(bucketFor(1)).toBe("d1_30");
    expect(bucketFor(30)).toBe("d1_30");
    expect(bucketFor(31)).toBe("d31_60");
    expect(bucketFor(60)).toBe("d31_60");
    expect(bucketFor(61)).toBe("d61_90");
    expect(bucketFor(90)).toBe("d61_90");
    expect(bucketFor(91)).toBe("d90_plus");
  });
});

describe("buildAgeing", () => {
  const doc = (over: Partial<OpenDocument>): OpenDocument => ({
    id: 1,
    number: "INV-1",
    party: "ZZ Port",
    currency: "OMR",
    date: "2026-12-01",
    dueDate: null,
    outstanding: 100,
    ...over,
  });
  const today = "2026-12-05";

  it("adds up each party's documents per currency and group, to the baisa", () => {
    const out = buildAgeing(
      [
        doc({ id: 1, outstanding: 12.345, dueDate: "2026-12-10" }), // not due
        doc({ id: 2, outstanding: 0.655, dueDate: "2026-11-20" }), // 15 days
        doc({ id: 3, outstanding: 50, dueDate: "2026-08-01" }), // 126 days
        doc({ id: 4, party: "ZZ Port", currency: "USD", outstanding: 10.5, dueDate: "2026-11-20" }),
      ],
      today
    );
    const omr = out.rows.find((r) => r.currency === "OMR")!;
    expect(omr.buckets).toEqual({ current: 12.345, d1_30: 0.655, d31_60: 0, d61_90: 0, d90_plus: 50 });
    expect(omr.total).toBe(63);
    expect(omr.documents.map((d) => d.id)).toEqual([3, 2, 1]);
    expect(out.totals).toEqual([
      { currency: "OMR", buckets: { current: 12.345, d1_30: 0.655, d31_60: 0, d61_90: 0, d90_plus: 50 }, total: 63, documents: 3 },
      { currency: "USD", buckets: { current: 0, d1_30: 10.5, d31_60: 0, d61_90: 0, d90_plus: 0 }, total: 10.5, documents: 1 },
    ]);
  });

  it("lists the most overdue money first, and leaves out what's settled", () => {
    const out = buildAgeing(
      [
        doc({ id: 1, party: "ZZ Fresh", outstanding: 900, dueDate: "2026-12-04" }),
        doc({ id: 2, party: "ZZ Old", outstanding: 5, dueDate: "2026-06-01" }),
        doc({ id: 3, party: "ZZ Paid", outstanding: 0 }),
      ],
      today
    );
    expect(out.rows.map((r) => r.party)).toEqual(["ZZ Old", "ZZ Fresh"]);
    expect(buildAgeing([], today)).toEqual({ rows: [], totals: [] });
  });
});
