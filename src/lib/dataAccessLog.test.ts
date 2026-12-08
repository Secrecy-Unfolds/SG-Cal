import { afterEach, describe, expect, it, vi } from "vitest";

// lib/dataAccessLog.ts (0.5.36): the access log never breaks a download, and
// its list filters and 2-year cleanup ask the database the right thing.

const query = vi.fn();
vi.mock("@/lib/db", () => ({ query: (...a: unknown[]) => query(...a) }));

import { deleteOldDataAccess, listDataAccessPage, recordDataAccess } from "@/lib/dataAccessLog";

afterEach(() => vi.clearAllMocks());

describe("recordDataAccess", () => {
  it("writes who, what and the details", async () => {
    query.mockResolvedValue({ rows: [] });
    await recordDataAccess({ uid: 5, username: "zz_hr" }, { kind: "file", subject: "employee-document", recordId: 12, details: { fileName: "passport.pdf" } });
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain("INSERT INTO data_access_log");
    expect(params).toEqual([5, "zz_hr", "file", "employee-document", 12, true, JSON.stringify({ fileName: "passport.pdf" })]);
  });

  it("records a refused attempt as not allowed", async () => {
    query.mockResolvedValue({ rows: [] });
    await recordDataAccess({ uid: 5, username: "zz_hr" }, { kind: "file", subject: "vendor-document", recordId: 3, allowed: false });
    expect(query.mock.calls[0][1][5]).toBe(false);
  });

  it("never throws, so a logging failure can't break the download", async () => {
    query.mockRejectedValue(new Error("database down"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(recordDataAccess({ uid: 5, username: "zz_hr" }, { kind: "report", subject: "payroll" })).resolves.toBeUndefined();
    errors.mockRestore();
  });
});

describe("listDataAccessPage", () => {
  it("filters by person, kind, dates and refused attempts", async () => {
    query.mockResolvedValue({ rows: [] });
    await listDataAccessPage({ userId: 5, kind: "report", from: "2026-11-01", to: "2026-11-30", refusedOnly: true }, 2, 25);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain("user_id = $1");
    expect(sql).toContain("kind = $2");
    expect(sql).toContain("accessed_at >= $3::date");
    expect(sql).toContain("accessed_at < $4::date + interval '1 day'");
    expect(sql).toContain("allowed = false");
    expect(params).toEqual([5, "report", "2026-11-01", "2026-11-30", 25, 25]);
  });
});

describe("deleteOldDataAccess", () => {
  it("removes rows older than 2 years", async () => {
    query.mockResolvedValue({ rowCount: 4 });
    expect(await deleteOldDataAccess()).toBe(4);
    expect(query.mock.calls[0][1]).toEqual(["730"]);
  });
});
