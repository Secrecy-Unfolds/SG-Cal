import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// 0.5.36: every report download is recorded in the access log, with the
// report, the format, the filters (not the format itself), the rows and any
// attached documents. A refused or bad request isn't recorded as a download.

const session = { uid: 5, username: "zz_hr", role: "admin" };
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));
const recorded = vi.fn();
vi.mock("@/lib/dataAccessLog", () => ({ recordDataAccess: (...a: unknown[]) => recorded(...a) }));
vi.mock("@/lib/pdf/reportPdf", () => ({ renderReportPdf: async () => Buffer.from("%PDF-") }));
vi.mock("@/lib/pdf/stamp", () => ({ pdfStamp: async () => ({ by: "ZZ HR", at: new Date() }) }));
vi.mock("@/lib/reports/registry", () => ({
  reportByKey: (key: string) =>
    key === "payroll"
      ? {
          canRun: async () => true,
          build: async () => ({
            title: "Payroll",
            subtitle: "",
            filenameBase: "payroll-2026",
            summary: [],
            sections: [],
            csv: { kind: "table", columns: [{ key: "a", header: "A", type: "text" }], rows: [{ a: "1" }, { a: "2" }, { a: "3" }] },
          }),
        }
      : null,
}));

import { GET } from "@/app/api/reports/[key]/route";

const get = (key: string, query: string) => GET(new NextRequest(`http://localhost/api/reports/${key}?${query}`), { params: { key } });

describe("report downloads", () => {
  it("are recorded with the report, format, filters and rows", async () => {
    recorded.mockClear();
    expect((await get("payroll", "format=pdf&from=2026-01-01&to=2026-11-30")).status).toBe(200);
    expect(recorded).toHaveBeenCalledWith(session, {
      kind: "report",
      subject: "payroll",
      details: { format: "pdf", filters: { from: "2026-01-01", to: "2026-11-30" }, rows: 3, attachments: 0, fileName: "payroll-2026.pdf" },
    });
    recorded.mockClear();
    expect((await get("payroll", "format=csv")).status).toBe(200);
    expect(recorded).toHaveBeenCalledWith(session, expect.objectContaining({ subject: "payroll", details: expect.objectContaining({ format: "csv", rows: 3 }) }));
  });

  it("aren't recorded when nothing was downloaded", async () => {
    recorded.mockClear();
    expect((await get("nope", "format=pdf")).status).toBe(404);
    expect((await get("payroll", "format=xlsx")).status).toBe(400);
    expect(recorded).not.toHaveBeenCalled();
  });
});
