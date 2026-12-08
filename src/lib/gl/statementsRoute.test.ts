import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// /api/gl/statements/<statement> (0.5.48): Admin-level only, like the rest
// of the ledger; JSON for Accounting → Statements, PDF and CSV logged as a
// report download; bad input answers 400 with a plain message. The
// statements themselves are mocked: no database.

const state = vi.hoisted(() => ({ session: { uid: 7, username: "zz_admin", role: "admin" } as { uid: number; username: string; role: string } | null }));
vi.mock("@/lib/auth", () => ({ getSession: async () => state.session }));
const recorded = vi.fn();
vi.mock("@/lib/dataAccessLog", () => ({ recordDataAccess: (...a: unknown[]) => recorded(...a) }));
vi.mock("@/lib/pdf/reportPdf", () => ({ renderReportPdf: async () => Buffer.from("%PDF-") }));
vi.mock("@/lib/pdf/stamp", () => ({ pdfStamp: async () => ({ by: "ZZ Admin", at: new Date() }) }));
const tb = { asOf: "2026-11-30", baseCurrency: "OMR", rows: [], totalDebit: 0, totalCredit: 0 };
vi.mock("@/lib/gl/journal", () => ({ trialBalance: vi.fn(async () => tb) }));
vi.mock("@/lib/gl/statements", () => ({ profitAndLoss: vi.fn(), balanceSheet: vi.fn(), generalLedger: vi.fn() }));

import { GET } from "@/app/api/gl/statements/[statement]/route";

const get = (statement: string, query: string) =>
  GET(new NextRequest(`http://localhost/api/gl/statements/${statement}?${query}`), { params: { statement } });

describe("the journal statements route", () => {
  beforeEach(() => {
    state.session = { uid: 7, username: "zz_admin", role: "admin" };
    recorded.mockClear();
  });

  it("is refused to anyone below Admin, and to no session", async () => {
    state.session = { uid: 8, username: "zz_viewer", role: "user" };
    expect((await get("trial-balance", "asOf=2026-11-30")).status).toBe(403);
    state.session = null;
    expect((await get("trial-balance", "asOf=2026-11-30")).status).toBe(401);
  });

  it("answers JSON by default", async () => {
    const res = await get("trial-balance", "asOf=2026-11-30");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(tb);
    expect(recorded).not.toHaveBeenCalled();
  });

  it("answers 400 with a plain message on bad input, and 404 for an unknown statement", async () => {
    const bad = await get("trial-balance", "asOf=2026-13-01");
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe("As at must be a valid date (YYYY-MM-DD)");
    expect((await get("trial-balance", "asOf=2026-11-30&format=xlsx")).status).toBe(400);
    expect((await get("cash-flow", "asOf=2026-11-30")).status).toBe(404);
    expect((await get("constructor", "")).status).toBe(404);
  });

  it("downloads a CSV or PDF and logs it like a report download", async () => {
    const csv = await get("trial-balance", "asOf=2026-11-30&format=csv");
    expect(csv.status).toBe(200);
    expect(csv.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(csv.headers.get("Content-Disposition")).toBe('attachment; filename="trial-balance-2026-11-30.csv"');
    expect(recorded).toHaveBeenCalledWith(state.session, {
      kind: "report",
      subject: "gl-trial-balance",
      details: { format: "csv", filters: { asOf: "2026-11-30" }, rows: 0, fileName: "trial-balance-2026-11-30.csv", from: "Accounting → Statements" },
    });
    const pdf = await get("trial-balance", "asOf=2026-11-30&format=pdf");
    expect(pdf.headers.get("Content-Type")).toBe("application/pdf");
    expect(recorded).toHaveBeenCalledTimes(2);
  });
});
