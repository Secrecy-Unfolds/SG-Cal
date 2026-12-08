import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// 0.5.37: a plan deliverable's storage address never reaches the browser.
// The deliverable JSON every step and calendar item carries blanks it, a
// step's delete still removes the real files (read straight from the table),
// and the upload reply links through the checked route. Nothing here touches
// a real database or Blob store.

const STORE = "https://abc.public.blob.vercel-storage.com";
const REAL = [`${STORE}/plans/deliverables/3-a.jpg`, `${STORE}/plans/deliverables/3-b.pdf`];
const calls: string[] = [];

vi.mock("@/lib/db", () => ({
  query: vi.fn(async (sql: string) => {
    calls.push(sql);
    // getStepById: the step's JSON, as deliverableDefsJson now gives it.
    if (sql.includes("FROM steps s")) {
      return { rows: [{ id: 5, event_id: 77, deliverable_defs: [{ id: 3, files: [{ id: 9, blob_url: "" }, { id: 8, blob_url: "" }] }] }] };
    }
    if (sql.includes("SELECT f.blob_url FROM step_deliverable_files f")) return { rows: REAL.map((blob_url) => ({ blob_url })) };
    if (sql.includes("SELECT event_id, kind FROM step_deliverable_defs")) return { rows: [{ event_id: 77, kind: "image" }] };
    if (sql.includes("MAX(version_number)")) return { rows: [{ next: 2 }] };
    if (sql.includes("INSERT INTO step_deliverable_files")) return { rows: [{ id: 31 }] };
    return { rows: [], rowCount: 1 };
  }),
  withTransaction: vi.fn(),
}));
const deleted = vi.fn(async (_url: string) => {});
vi.mock("@/lib/privateBlob", () => ({
  deleteStoredFile: (url: string) => deleted(url),
  putSensitiveFile: async (pathname: string) => `${STORE}/${pathname}-x1`,
}));
vi.mock("@/lib/auth", () => ({ getSession: async () => ({ uid: 1, username: "zz_admin", role: "admin" }) }));
vi.mock("@/lib/events", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/events")>()),
  getEventById: async (id: number) => ({ id, type: "task", assignee_id: null, created_by: 1, attendees: [] }),
}));

import { deliverableDefsJson } from "@/lib/planDeliverables";
import { deleteStep } from "@/lib/planSteps";
import * as upload from "@/app/api/events/[id]/deliverables/[defId]/upload/route";

afterEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
  delete process.env.BLOB_READ_WRITE_TOKEN;
});

describe("deliverable JSON", () => {
  it("never selects a file's storage address", () => {
    const sql = deliverableDefsJson("e.id");
    expect(sql).toMatch(/'blob_url',\s*''/);
    expect(sql).not.toMatch(/\w+\.blob_url\b/);
  });
});

describe("deleting a step", () => {
  it("still deletes the real Blob files, read from the table before the delete", async () => {
    await deleteStep(5);
    expect(deleted.mock.calls.map(([url]) => url)).toEqual(REAL);
    const read = calls.findIndex((sql) => sql.includes("SELECT f.blob_url FROM step_deliverable_files f"));
    const removed = calls.findIndex((sql) => sql.includes("DELETE FROM events"));
    expect(read).toBeGreaterThanOrEqual(0);
    expect(read).toBeLessThan(removed);
  });
});

describe("uploading a deliverable", () => {
  it("replies with the checked link, not the storage address", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "zz-test-token";
    const form = new FormData();
    form.append("file", new File([new Uint8Array([0xff, 0xd8, 0xff])], "photo.jpg", { type: "image/jpeg" }));
    const res = await upload.POST(new NextRequest("http://localhost/x", { method: "POST", body: form }), {
      params: { id: "77", defId: "3" },
    });
    expect(res.status).toBe(201);
    const text = await res.text();
    expect(text).not.toContain("blob.vercel-storage.com");
    expect(JSON.parse(text)).toEqual({ id: 31, versionNumber: 2, url: "/api/files/deliverable/31" });
  });
});
