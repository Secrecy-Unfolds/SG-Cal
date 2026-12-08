import { afterEach, describe, expect, it, vi } from "vitest";

// /api/files/<kind>/<id> (lib/fileAccess.ts, 0.5.31): each kind's permission
// rule, "not found" for both missing and not allowed, only the app's own
// Blob store fetched, and only PDFs and pictures opened in the browser.

const STORE = "https://abc.public.blob.vercel-storage.com";
const rows: Record<string, unknown[]> = {};

vi.mock("@/lib/db", () => ({
  query: vi.fn(async (sql: string) => {
    if (sql.includes("FROM employee_documents")) return { rows: rows.employee ?? [] };
    if (sql.includes("FROM procurement_vendor_documents")) return { rows: rows.vendor ?? [] };
    if (sql.includes("FROM step_deliverable_files")) return { rows: rows.deliverable ?? [] };
    return { rows: [] };
  }),
}));
const viewer = vi.fn();
vi.mock("@/lib/hr", () => ({ getEmployeeDetailsForViewer: (...a: unknown[]) => viewer(...a) }));
const moduleAccess = vi.fn();
vi.mock("@/lib/orgModules", () => ({ canAccessModule: (...a: unknown[]) => moduleAccess(...a) }));
const transaction = vi.fn();
vi.mock("@/lib/accounting", () => ({ getTransactionById: (...a: unknown[]) => transaction(...a) }));
const scoped = vi.fn();
vi.mock("@/lib/recordAccess", () => ({ canViewScopedRecord: (...a: unknown[]) => scoped(...a) }));
const visible = vi.fn();
vi.mock("@/lib/events", () => ({
  getEventById: async (id: number) => ({ id }),
  isEventVisibleToViewer: (...a: unknown[]) => visible(...a),
}));
vi.mock("@/lib/itemStatusServer", () => ({ subordinateIdsFor: async () => new Set<number>() }));
const recorded = vi.fn();
vi.mock("@/lib/dataAccessLog", () => ({ recordDataAccess: (...a: unknown[]) => recorded(...a) }));

import { serveStoredFile } from "@/lib/fileAccess";

const user = { uid: 5, username: "zz_user", role: "user" as const };
const admin = { uid: 1, username: "zz_admin", role: "admin" as const };
const fetchSpy = vi.spyOn(globalThis, "fetch");
const fileReply = (type: string) => new Response(Buffer.from("%PDF-1.4 sample"), { status: 200, headers: { "content-type": type } });

afterEach(() => {
  for (const k of Object.keys(rows)) delete rows[k];
  vi.clearAllMocks();
});

describe("employee documents", () => {
  it("open for someone allowed to view that employee, inline for a PDF", async () => {
    rows.employee = [{ user_id: 42, blob_url: `${STORE}/hr/passport.pdf`, file_name: "passport.pdf", mime_type: "application/pdf" }];
    viewer.mockResolvedValue({ ok: true });
    fetchSpy.mockResolvedValueOnce(fileReply("application/pdf"));
    const res = await serveStoredFile("employee-document", 1, user);
    expect(res.status).toBe(200);
    expect(viewer).toHaveBeenCalledWith(42, 5, "user");
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toMatch(/^inline; filename="passport.pdf"/);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("look missing to anyone else, without fetching the file", async () => {
    rows.employee = [{ user_id: 42, blob_url: `${STORE}/hr/passport.pdf`, file_name: "passport.pdf", mime_type: "application/pdf" }];
    viewer.mockResolvedValue({ ok: false, reason: "forbidden" });
    const res = await serveStoredFile("employee-document", 1, user);
    expect(res.status).toBe(404);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect((await serveStoredFile("employee-document", 999, user)).status).toBe(404);
  });
});

describe("vendor documents", () => {
  it("need the Procurement module", async () => {
    rows.vendor = [{ blob_url: `${STORE}/v/terms.docx`, file_name: "terms.docx", mime_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }];
    moduleAccess.mockResolvedValue(false);
    expect((await serveStoredFile("vendor-document", 3, user)).status).toBe(404);
    moduleAccess.mockResolvedValue(true);
    fetchSpy.mockResolvedValueOnce(fileReply("application/octet-stream"));
    const res = await serveStoredFile("vendor-document", 3, user);
    expect(res.status).toBe(200);
    // A Word file is downloaded, never shown in the page.
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment;/);
  });
});

describe("transaction receipts", () => {
  const t = { id: 9, attachment_url: `${STORE}/accounting/receipt.png`, payroll_run_id: null, project_id: 3, team_id: 20 };

  it("need Accounting and the transaction's own team", async () => {
    transaction.mockResolvedValue(t);
    moduleAccess.mockResolvedValue(true);
    scoped.mockResolvedValue(false);
    expect((await serveStoredFile("transaction-receipt", 9, user)).status).toBe(404);
    scoped.mockResolvedValue(true);
    fetchSpy.mockResolvedValueOnce(fileReply("image/png"));
    expect((await serveStoredFile("transaction-receipt", 9, user)).status).toBe(200);
  });

  it("keep a payroll entry's receipt to Admin-level", async () => {
    transaction.mockResolvedValue({ ...t, payroll_run_id: 4 });
    moduleAccess.mockResolvedValue(true);
    scoped.mockResolvedValue(true);
    expect((await serveStoredFile("transaction-receipt", 9, user)).status).toBe(404);
    fetchSpy.mockResolvedValueOnce(fileReply("image/png"));
    expect((await serveStoredFile("transaction-receipt", 9, admin)).status).toBe(200);
  });
});

describe("plan deliverables", () => {
  it("follow who the calendar shows the item to", async () => {
    rows.deliverable = [{ event_id: 77, blob_url: `${STORE}/plans/photo.jpg`, file_name: "photo.jpg", mime_type: "image/jpeg" }];
    visible.mockReturnValue(false);
    expect((await serveStoredFile("deliverable", 2, user)).status).toBe(404);
    visible.mockReturnValue(true);
    fetchSpy.mockResolvedValueOnce(fileReply("image/jpeg"));
    expect((await serveStoredFile("deliverable", 2, user)).status).toBe(200);
  });
});

describe("the access log (0.5.36)", () => {
  it("records who opened which file", async () => {
    rows.employee = [{ user_id: 42, blob_url: `${STORE}/hr/passport.pdf`, file_name: "passport.pdf", mime_type: "application/pdf" }];
    viewer.mockResolvedValue({ ok: true });
    fetchSpy.mockResolvedValueOnce(fileReply("application/pdf"));
    await serveStoredFile("employee-document", 1, user);
    expect(recorded).toHaveBeenCalledWith(user, { kind: "file", subject: "employee-document", recordId: 1, details: { fileName: "passport.pdf" } });
  });

  it("records a refused attempt on a file that exists, but not a missing file", async () => {
    rows.employee = [{ user_id: 42, blob_url: `${STORE}/hr/passport.pdf`, file_name: "passport.pdf", mime_type: "application/pdf" }];
    viewer.mockResolvedValue({ ok: false, reason: "forbidden" });
    await serveStoredFile("employee-document", 1, user);
    expect(recorded).toHaveBeenCalledWith(user, expect.objectContaining({ subject: "employee-document", recordId: 1, allowed: false }));
    recorded.mockClear();
    delete rows.employee;
    await serveStoredFile("employee-document", 999, user);
    expect(recorded).not.toHaveBeenCalled();
  });
});

describe("safety", () => {
  it("never fetches a file outside the app's Blob store", async () => {
    rows.employee = [{ user_id: 42, blob_url: "https://evil.example.test/x.pdf", file_name: "x.pdf", mime_type: "application/pdf" }];
    viewer.mockResolvedValue({ ok: true });
    expect((await serveStoredFile("employee-document", 1, user)).status).toBe(404);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("downloads an SVG or HTML upload instead of showing it on the app's address", async () => {
    rows.employee = [{ user_id: 42, blob_url: `${STORE}/hr/x.svg`, file_name: "x.svg", mime_type: "image/svg+xml" }];
    viewer.mockResolvedValue({ ok: true });
    fetchSpy.mockResolvedValueOnce(fileReply("image/svg+xml"));
    const res = await serveStoredFile("employee-document", 1, user);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
